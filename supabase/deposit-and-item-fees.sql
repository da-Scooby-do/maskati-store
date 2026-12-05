-- 1. Delivery deposit: when the owner turns it on (site setting cod_deposit = {"enabled": true}), a cash-on-delivery
--    order asks for its delivery fee first by InstaPay. orders.deposit holds that amount. The order waits until the
--    owner marks it paid (payment_status = 'paid'), then goes to Bosta, and Bosta collects only total - deposit.
-- 2. Delivery fee by number of pieces (site setting delivery_per_items = {"included": 3, "every": 2, "extra": 25}):
--    the zone price covers up to `included` pieces; every `every` pieces after that add `extra` EGP.
--    A routine counts as the number of products inside it.

alter table public.orders add column if not exists deposit numeric(10,2) not null default 0 check (deposit >= 0);

-- physical pieces in an order: products, and each routine as the products inside it
create or replace function public._order_pieces(p_order uuid)
returns integer language sql stable security definer set search_path to ''
as $$
  select coalesce(sum(case when i.bundle_id is not null then i.quantity * greatest(1, coalesce(cardinality(b.product_ids), 1)) else i.quantity end), 0)::int
  from public.order_items i left join public.bundles b on b.id = i.bundle_id
  where i.order_id = p_order;
$$;

-- the extra delivery charge for a number of pieces (0 while the setting is off)
create or replace function public._items_fee(p_pieces integer)
returns numeric language sql stable security definer set search_path to ''
as $$
  select case
    when coalesce((s.value->>'included')::int, 0) > 0 and coalesce((s.value->>'every')::int, 0) > 0
         and coalesce((s.value->>'extra')::numeric, 0) > 0 and p_pieces > (s.value->>'included')::int
    then ceil((p_pieces - (s.value->>'included')::int)::numeric / (s.value->>'every')::int) * (s.value->>'extra')::numeric
    else 0 end
  from (select (select value from public.site_settings where key = 'delivery_per_items') as value) s;
$$;

-- an order is ready for Bosta when it is confirmed, has an area, and is either plain cash on delivery or paid
-- (for a cash order with a deposit, "paid" means the deposit came in)
create or replace function public._bosta_ready(o public.orders)
returns boolean language sql immutable set search_path to ''
as $$
  select o.status = 'confirmed' and o.bosta_tracking_number is null and o.district_id is not null
     and ((o.payment_method = 'cod' and coalesce(o.deposit, 0) = 0) or o.payment_status = 'paid');
$$;

create or replace function public.place_order(payload jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_zone public.shipping_zones;
  v_district public.bosta_districts;
  v_order_id uuid; v_order_number bigint; v_history_id bigint;
  v_subtotal numeric(10,2) := 0; v_ship numeric(10,2); v_discount numeric(10,2) := 0; v_deposit numeric(10,2) := 0;
  v_item jsonb; v_qty int; v_prod public.products; v_bundle public.bundles; v_pieces int;
  v_free_over numeric; v_name text; v_phone text; v_whatsapp text; v_promo record; v_code text;
  v_parts jsonb; v_address text;
begin
  if v_uid is null then raise exception 'sign_in_required'; end if;
  if exists (select 1 from public.orders where user_id = v_uid and created_at > now() - interval '25 seconds') then
    raise exception 'too_fast'; end if;
  if (select count(*) from public.orders where user_id = v_uid and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'too_many'; end if;

  v_name := trim(coalesce(payload->>'customer_name',''));
  v_phone := regexp_replace(coalesce(payload->>'phone',''), '[^0-9+]', '', 'g');
  v_whatsapp := public._normalize_whatsapp(payload->>'whatsapp');
  if char_length(v_name) < 2 or char_length(v_name) > 80 then raise exception 'invalid_name'; end if;
  if v_phone !~ '^(\+?20|0)?1[0125][0-9]{8}$' then raise exception 'invalid_phone'; end if;
  if v_whatsapp is null then raise exception 'invalid_whatsapp'; end if;

  v_parts := public._address_parts(payload->'address_parts');
  if v_parts is not null then
    if char_length(coalesce(v_parts->>'street','')) < 2 then raise exception 'invalid_street'; end if;
    if coalesce(v_parts->>'building','') = '' then raise exception 'invalid_building'; end if;
    if char_length(coalesce(v_parts->>'area','')) < 2 then raise exception 'invalid_area'; end if;
    if coalesce(v_parts->>'apartment','') = '' then raise exception 'invalid_apartment'; end if;
    if char_length(coalesce(v_parts->>'landmark','')) < 2 then raise exception 'invalid_landmark'; end if;
    v_address := left(public._address_line(v_parts), 300);
  else
    v_address := left(trim(coalesce(payload->>'address','')), 300);
  end if;
  if char_length(v_address) < 6 then raise exception 'invalid_address'; end if;

  if coalesce(payload->>'payment_method','') not in ('cod','instapay','vodafone_cash') then raise exception 'invalid_payment'; end if;
  if jsonb_typeof(payload->'items') <> 'array' or jsonb_array_length(payload->'items') = 0
     or jsonb_array_length(payload->'items') > 30 then raise exception 'empty_cart'; end if;

  select * into v_zone from public.shipping_zones where id = (payload->>'shipping_zone_id')::int and is_active;
  if not found then raise exception 'invalid_zone'; end if;
  if exists (select 1 from public.bosta_districts where city_id = v_zone.bosta_city_id) then
    select * into v_district from public.bosta_districts
     where district_id = payload->>'district_id' and city_id = v_zone.bosta_city_id and dropoff;
    if not found then raise exception 'invalid_district'; end if;
  end if;

  insert into public.orders (user_id, customer_name, phone, whatsapp, email, shipping_zone_id, governorate, district_id, district_name,
     city, address, address_parts, notes, payment_method, subtotal, shipping_fee, total, lang, status, source)
  values (v_uid, v_name, v_phone, v_whatsapp, coalesce(nullif(trim(payload->>'email'),''), (select email from public.profiles where id = v_uid)),
     v_zone.id, v_zone.name_ar, v_district.district_id, coalesce(v_district.name_ar, v_district.name_en),
     left(coalesce(nullif(trim(payload->>'city'),''), v_district.name_en, v_zone.name_en), 80),
     v_address, v_parts, left(nullif(trim(payload->>'notes'),''),500),
     payload->>'payment_method', 0, 0, 0, case when payload->>'lang' = 'en' then 'en' else 'ar' end, 'confirmed', 'website')
  returning id, order_number into v_order_id, v_order_number;

  for v_item in select * from jsonb_array_elements(payload->'items') loop
    v_qty := greatest(1, least(20, coalesce((v_item->>'quantity')::int, 1)));
    if v_item->>'type' = 'bundle' then
      select * into v_bundle from public.bundles where id = (v_item->>'id')::uuid and is_visible;
      if not found then raise exception 'item_unavailable'; end if;
      insert into public.order_items (order_id, bundle_id, name, unit_price, quantity, line_total)
      values (v_order_id, v_bundle.id, v_bundle.name_ar || ' / ' || v_bundle.name_en, v_bundle.price, v_qty, v_bundle.price * v_qty);
      v_subtotal := v_subtotal + v_bundle.price * v_qty;
    else
      select * into v_prod from public.products where id = (v_item->>'id')::uuid and is_visible;
      if not found then raise exception 'item_unavailable'; end if;
      insert into public.order_items (order_id, product_id, name, unit_price, quantity, line_total)
      values (v_order_id, v_prod.id, v_prod.name_ar || ' / ' || v_prod.name_en, v_prod.price, v_qty, v_prod.price * v_qty);
      v_subtotal := v_subtotal + v_prod.price * v_qty;
    end if;
  end loop;
  perform public._order_stock(v_order_id, -1);

  -- zone price, plus the extra charge for many pieces
  v_pieces := public._order_pieces(v_order_id);
  v_ship := public._delivery_fee(v_zone.id) + public._items_fee(v_pieces);
  select (value #>> '{}')::numeric into v_free_over from public.site_settings where key = 'free_shipping_over';
  if v_free_over is not null and v_free_over > 0 and v_subtotal >= v_free_over then v_ship := 0; end if;

  v_code := nullif(upper(trim(coalesce(payload->>'promo_code',''))), '');
  if v_code is not null then
    select * into v_promo from public._promo_eval(v_code, v_uid, v_subtotal);
    if v_promo.error is not null then raise exception 'promo_%', v_promo.error; end if;
    v_discount := v_promo.discount;
    if v_promo.free_shipping then v_ship := 0; end if;
    update public.promo_codes set used_count = used_count + 1 where id = v_promo.promo_id;
    insert into public.promo_redemptions (promo_id, user_id, order_id) values (v_promo.promo_id, v_uid, v_order_id);
  end if;

  -- cash on delivery with the deposit switched on: the delivery fee is paid first
  if payload->>'payment_method' = 'cod' and v_ship > 0
     and coalesce((select (value->>'enabled')::boolean from public.site_settings where key = 'cod_deposit'), false) then
    v_deposit := v_ship;
  end if;

  update public.orders set subtotal = v_subtotal, shipping_fee = v_ship, discount = v_discount, deposit = v_deposit,
    total = v_subtotal - v_discount + v_ship, promo_code = v_code
   where id = v_order_id;

  insert into public.order_status_history (order_id, status, email_status) values (v_order_id, 'confirmed', 'pending')
  returning id into v_history_id;

  update public.profiles set full_name = v_name, phone = v_phone, whatsapp = v_whatsapp, shipping_zone_id = v_zone.id,
    city = left(coalesce(nullif(trim(payload->>'city'),''), city), 80), address = v_address,
    address_parts = coalesce(v_parts, address_parts)
   where id = v_uid;

  return jsonb_build_object('order_id', v_order_id, 'order_number', v_order_number, 'history_id', v_history_id,
    'subtotal', v_subtotal, 'discount', v_discount, 'shipping_fee', v_ship, 'deposit', v_deposit, 'pieces', v_pieces,
    'total', v_subtotal - v_discount + v_ship);
end; $function$;

revoke all on function public._order_pieces(uuid) from public, anon, authenticated;
revoke all on function public._items_fee(integer) from public, anon, authenticated;
