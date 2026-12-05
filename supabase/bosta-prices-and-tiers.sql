-- 1. Delivery prices from Bosta. The bosta function (?action=prices, a dashboard button and a daily job) asks Bosta what
--    it charges to deliver to each governorate and stores it in shipping_zones.bosta_fee (VAT included).
--    With site setting delivery_pricing = {"source": "bosta", "margin": 0, "round_to": 5} the customer pays
--    Bosta's price + margin, rounded up to round_to. A governorate Bosta gave no price for keeps its zone price.
-- 2. Delivery fee by number of pieces, in ranges (site setting delivery_tiers = [{"from":1,"to":3,"extra":0},{"from":4,"to":6,"extra":25}]):
--    an order whose pieces fall in a range pays the delivery price + that range's extra. Above the last range,
--    the last range's extra. A routine counts as the products inside it (public._order_pieces).
-- Replaces the earlier delivery_per_items rule.

alter table public.shipping_zones add column if not exists bosta_fee numeric(10,2);
alter table public.shipping_zones add column if not exists bosta_fee_at timestamptz;

create or replace function public._delivery_fee(p_zone_id integer)
returns numeric language plpgsql stable security definer set search_path to ''
as $$
declare
  v_cfg jsonb := (select value from public.site_settings where key = 'delivery_pricing');
  v_bosta numeric; v_round numeric;
begin
  if v_cfg->>'source' = 'bosta' then
    select bosta_fee into v_bosta from public.shipping_zones where id = p_zone_id;
    if v_bosta is not null then
      v_round := greatest(1, coalesce((v_cfg->>'round_to')::numeric, 5));
      return ceil((v_bosta + greatest(0, coalesce((v_cfg->>'margin')::numeric, 0))) / v_round) * v_round;
    end if;
  end if;
  return coalesce(
    (select dz.fee from public.shipping_zones g join public.delivery_zones dz on dz.id = g.delivery_zone_id where g.id = p_zone_id),
    (select (value #>> '{}')::numeric from public.site_settings where key = 'flat_shipping_fee'),
    0);
end; $$;

create or replace function public._items_fee(p_pieces integer)
returns numeric language plpgsql stable security definer set search_path to ''
as $$
declare
  v_tiers jsonb := (select value from public.site_settings where key = 'delivery_tiers');
  v_extra numeric;
begin
  if v_tiers is null or jsonb_typeof(v_tiers) <> 'array' or jsonb_array_length(v_tiers) = 0 then return 0; end if;
  -- the range the order falls in
  select (t->>'extra')::numeric into v_extra from jsonb_array_elements(v_tiers) t
   where p_pieces between (t->>'from')::int and (t->>'to')::int
   order by (t->>'from')::int limit 1;
  if v_extra is null then
    -- more pieces than the last range: the last range's extra
    select (t->>'extra')::numeric into v_extra from jsonb_array_elements(v_tiers) t
     where p_pieces > (t->>'to')::int order by (t->>'to')::int desc limit 1;
  end if;
  return greatest(0, coalesce(v_extra, 0));
end; $$;

revoke all on function public._items_fee(integer) from public, anon, authenticated;

-- every night at 03:00 UTC: refresh Bosta's prices
select cron.schedule('bosta-prices', '0 3 * * *', $$select public._bosta_call('prices')$$);

delete from public.site_settings where key = 'delivery_per_items';

-- one row per Bosta city: its name and how many delivery areas it has (the areas table is too big to read whole)
create or replace function public.bosta_cities()
returns table (city_id text, city_name text, areas bigint)
language sql stable set search_path to ''
as $$
  select d.city_id, max(d.city_name), count(*) filter (where d.dropoff)
  from public.bosta_districts d group by d.city_id;
$$;
grant execute on function public.bosta_cities() to anon, authenticated, service_role;
