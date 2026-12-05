-- The owner's own delivery price per governorate (Dashboard → Delivery). When set, it wins over Bosta's price and the
-- zone price; empty means automatic (Bosta's price + margin when that is switched on, else the zone price).
alter table public.shipping_zones add column if not exists custom_fee numeric(10,2) check (custom_fee is null or custom_fee >= 0);

create or replace function public._delivery_fee(p_zone_id integer)
returns numeric language plpgsql stable security definer set search_path to ''
as $$
declare
  v_cfg jsonb := (select value from public.site_settings where key = 'delivery_pricing');
  v_gov public.shipping_zones; v_round numeric;
begin
  select * into v_gov from public.shipping_zones where id = p_zone_id;
  -- 1. the owner's own price for this governorate
  if v_gov.custom_fee is not null then return v_gov.custom_fee; end if;
  -- 2. Bosta's price + margin, rounded up
  if v_cfg->>'source' = 'bosta' and v_gov.bosta_fee is not null then
    v_round := greatest(1, coalesce((v_cfg->>'round_to')::numeric, 5));
    return ceil((v_gov.bosta_fee + greatest(0, coalesce((v_cfg->>'margin')::numeric, 0))) / v_round) * v_round;
  end if;
  -- 3. the zone price, else the flat rate
  return coalesce(
    (select dz.fee from public.delivery_zones dz where dz.id = v_gov.delivery_zone_id),
    (select (value #>> '{}')::numeric from public.site_settings where key = 'flat_shipping_fee'),
    0);
end; $$;
