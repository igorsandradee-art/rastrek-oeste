-- Convencional 24 meses com mensalidade própria (menor que a de 12 meses), mantendo margem saudável (>= 20%).
-- Motos, carros e SUVs: R$ 7,00 a menos que 12 meses (mesma diferença da tabela XGS). Adesão igual.
-- Caminhões: coluna de mensalidade para 24 meses em cada faixa (cerca de 7% a menos, arredondado em ,90).
alter table public.volume_price_tiers add column if not exists monthly_24_cents int check (monthly_24_cents is null or monthly_24_cents > 0);

do $p24$
declare t uuid; c_cam uuid;
begin
  select id into t from public.tenants where slug = 'rastrek-oeste';
  if t is null then return; end if;
  update public.price_rules p24 set monthly_cents = p12.monthly_cents - 700, adhesion_cents = p12.adhesion_cents, active = p12.active
  from public.price_rules p12, public.vehicle_categories c
  where c.id = p24.category_id and c.slug in ('moto','carro','caminhonete-suv')
    and p24.tenant_id = t and p12.tenant_id = t and p24.channel = 'conventional' and p12.channel = 'conventional'
    and p24.term_months = 24 and p12.term_months = 12 and p24.category_id = p12.category_id and p24.tier = p12.tier;
  select id into c_cam from public.vehicle_categories where tenant_id = t and slug = 'caminhao';
  update public.volume_price_tiers v set monthly_24_cents = x.m24
  from (values (1, 13990), (2, 12090), (3, 10190), (5, 8390), (10, 7590), (20, 7290), (25, 6990)) x(min_qty, m24)
  where v.tenant_id = t and v.category_id = c_cam and v.min_qty = x.min_qty;
  -- Caminhão individual convencional 24 meses = faixa de 1 veículo.
  update public.price_rules set monthly_cents = 13990, adhesion_cents = 19990
  where tenant_id = t and category_id = c_cam and tier = 'essencial' and channel = 'conventional' and term_months = 24;
end
$p24$;
