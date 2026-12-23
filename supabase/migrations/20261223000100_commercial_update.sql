-- Atualização comercial e financeira (2026-12-23).
-- Estrutura: faixas progressivas por quantidade (caminhões), prazos do convencional, faixas de margem
-- e custos adicionais editáveis. Dados: nova tabela de preços e custos da Rastrek Oeste.
-- Propostas e contratos guardam o próprio snapshot de preços: nada aqui altera valores históricos.

-- ---------- Estrutura ----------
create table if not exists public.volume_price_tiers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  category_id uuid not null references public.vehicle_categories(id) on delete cascade,
  min_qty int not null check (min_qty >= 1),
  max_qty int check (max_qty is null or max_qty >= min_qty),
  adhesion_cents int not null check (adhesion_cents >= 0),
  monthly_cents int not null check (monthly_cents > 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, category_id, min_qty)
);
alter table public.volume_price_tiers enable row level security;
alter table public.volume_price_tiers force row level security;
revoke all on public.volume_price_tiers from anon;
drop policy if exists ro_volume_price_tiers_sel on public.volume_price_tiers;
drop policy if exists ro_volume_price_tiers_ins on public.volume_price_tiers;
drop policy if exists ro_volume_price_tiers_upd on public.volume_price_tiers;
drop policy if exists ro_volume_price_tiers_del on public.volume_price_tiers;
create policy ro_volume_price_tiers_sel on public.volume_price_tiers for select to authenticated using (public.has_role(tenant_id, '{owner,commercial,financial}'));
create policy ro_volume_price_tiers_ins on public.volume_price_tiers for insert to authenticated with check (public.has_role(tenant_id, '{owner}'));
create policy ro_volume_price_tiers_upd on public.volume_price_tiers for update to authenticated using (public.has_role(tenant_id, '{owner}')) with check (public.has_role(tenant_id, '{owner}'));
create policy ro_volume_price_tiers_del on public.volume_price_tiers for delete to authenticated using (public.has_role(tenant_id, '{owner}'));
drop trigger if exists trg_touch on public.volume_price_tiers;
create trigger trg_touch before update on public.volume_price_tiers for each row execute function public.touch_updated_at();
drop trigger if exists trg_audit on public.volume_price_tiers;
create trigger trg_audit after insert or update or delete on public.volume_price_tiers for each row execute function public.audit_row();

alter table public.tenant_settings
  add column if not exists conventional_terms int[] not null default '{12}',
  add column if not exists margin_healthy_bp int not null default 2000,
  add column if not exists margin_min_bp int not null default 1000;

alter table public.tenant_costs
  add column if not exists maintenance_monthly_cents int not null default 0,
  add column if not exists default_bp int not null default 0,
  add column if not exists franchise_included_chips int not null default 0,
  add column if not exists franchise_extra_chip_cents int not null default 0,
  add column if not exists extra_fixed_monthly_cents int not null default 0,
  add column if not exists capital_available_cents bigint not null default 0;

-- ---------- Dados da Rastrek Oeste ----------
do $upd$
declare
  t uuid; c_moto uuid; c_carro uuid; c_suv uuid; c_cam uuid;
  r record;
begin
  select id into t from public.tenants where slug = 'rastrek-oeste';
  if t is null then return; end if;
  select id into c_moto from public.vehicle_categories where tenant_id = t and slug = 'moto';
  select id into c_carro from public.vehicle_categories where tenant_id = t and slug = 'carro';
  select id into c_suv from public.vehicle_categories where tenant_id = t and slug = 'caminhonete-suv';
  select id into c_cam from public.vehicle_categories where tenant_id = t and slug = 'caminhao';

  -- Premium (guincho até 100 km) para motos, carros e SUVs/caminhonetes; caminhão apenas Essencial.
  update public.vehicle_categories set premium_enabled = true where id in (c_moto, c_carro, c_suv);
  update public.vehicle_categories set premium_enabled = false where id = c_cam;

  -- Convencional: somente 12 meses (regras de 24 meses ficam inativas). XGS: 12/24 meses, adesão convencional.
  for r in select * from (values
      (c_moto,'essencial',12990,4490,4190,3490), (c_moto,'premium',14990,6990,6690,5990),
      (c_carro,'essencial',13990,4990,4690,3990), (c_carro,'premium',15990,7490,7190,6490),
      (c_suv,'essencial',14990,5490,5190,4490), (c_suv,'premium',16990,7990,7690,6990),
      (c_cam,'essencial',19990,15000,13990,12990)
    ) v(cat, tier, adh, conv, x12, x24) loop
    insert into public.price_rules(tenant_id, category_id, tier, channel, term_months, adhesion_cents, monthly_cents, active) values
      (t, r.cat, r.tier, 'conventional', 12, r.adh, r.conv, true),
      (t, r.cat, r.tier, 'conventional', 24, r.adh, r.conv, false),
      (t, r.cat, r.tier, 'xgs', 12, r.adh, r.x12, true),
      (t, r.cat, r.tier, 'xgs', 24, r.adh, r.x24, true)
    on conflict (tenant_id, category_id, tier, channel, term_months)
      do update set adhesion_cents = excluded.adhesion_cents, monthly_cents = excluded.monthly_cents, active = excluded.active;
  end loop;
  -- Caminhão Premium não é oferecido.
  update public.price_rules set active = false where tenant_id = t and category_id = c_cam and tier = 'premium';

  -- Caminhões: tabela progressiva por quantidade (mensalidade e adesão unitárias, convencional).
  delete from public.volume_price_tiers where tenant_id = t and category_id = c_cam;
  insert into public.volume_price_tiers(tenant_id, category_id, min_qty, max_qty, monthly_cents, adhesion_cents) values
    (t, c_cam, 1, 1, 15000, 19990), (t, c_cam, 2, 2, 12990, 17990), (t, c_cam, 3, 4, 10990, 16990),
    (t, c_cam, 5, 9, 8990, 15990), (t, c_cam, 10, 19, 8190, 14990), (t, c_cam, 20, 24, 7790, 14990),
    (t, c_cam, 25, null, 7499, 14990);

  update public.tenant_settings set allowed_terms = '{12,24}', conventional_terms = '{12}',
    margin_healthy_bp = 2000, margin_min_bp = 1000, discounts_enabled = false, updated_at = now()
  where tenant_id = t;

  -- Custos: provisões por veículo já incluem chip e rateios (não somar de novo); fixos usados no fluxo de caixa.
  update public.tenant_costs set
    equipment_cents = 20000, installation_cents = 10000, freight_cents = 0, blocker_cents = 0, other_per_vehicle_cents = 0,
    chip_unit_monthly_cents = 890, chip_count = 46, franchise_monthly_cents = 10000,
    other_fixed_monthly_cents = 10000, tow_monthly_cents = 2000, premium_op_includes_tow = true,
    op_monthly_essencial_cents = 1800, op_monthly_premium_cents = 3800,
    pending_notes = 'Rastreador R$ 200 e instalação R$ 100 por veículo. Chip R$ 8,90/mês (46 chips), franquia R$ 100/mês e imposto do CNPJ R$ 100/mês (fixos). Provisão por veículo: Essencial R$ 18/mês; Premium R$ 38/mês (inclui guincho R$ 20/placa — cobertura para SUVs sujeita a confirmação). Bloqueador fora do cálculo até confirmação de custo e compatibilidade.',
    updated_at = now()
  where tenant_id = t;

  -- Bloqueador não é garantido enquanto custo e compatibilidade não forem confirmados; prazos por modalidade.
  update public.benefits set title = 'Bloqueador sob consulta', description = 'Disponível somente após confirmação de custo e compatibilidade com o veículo.',
    conditional = true, condition_note = 'Sujeito a confirmação técnica e comercial'
  where tenant_id = t and title = 'Bloqueador incluso';
  update public.benefits set title = 'Contratos de 12 meses (XGS: 12 ou 24)', description = 'Convencional em 12 meses; clientes XGS escolhem 12 ou 24 meses, mediante validação.'
  where tenant_id = t and title = 'Contratos de 12 ou 24 meses';
  update public.faqs set answer = 'Convencional: 12 meses. Clientes XGS Telecom: 12 ou 24 meses, mediante validação do vínculo.'
  where tenant_id = t and question = 'Quais prazos de contrato estão disponíveis?';
  -- Fotos ilustrativas por categoria (WebP otimizado, fundo transparente, servidas pelo próprio site).
  update public.vehicle_categories set generic_image_url = '/brand/vehicles/' || slug || '.webp'
  where tenant_id = t and slug in ('moto','carro','caminhonete-suv','caminhao')
    and (generic_image_url is null or generic_image_url like '/brand/vehicles/%');
  -- Benefícios: guincho conforme cobertura confirmada.
  update public.benefits set condition_note = 'Conforme cobertura confirmada', conditional = true
  where tenant_id = t and title ilike '%guincho%';
end
$upd$;

-- Aprovação administrativa de margem (faixa entre a mínima e a saudável). Só o proprietário aprova;
-- condições com prejuízo ou abaixo da mínima nunca são liberadas por aqui.
create or replace function public.staff_approve_margin(p_quote uuid, p_tier text)
returns void language plpgsql security definer set search_path = public as $$
declare v_tenant uuid; v_status text;
begin
  select q.tenant_id, f.snapshot->'result'->'tiers'->p_tier->'internal'->>'status' into v_tenant, v_status
  from public.quotes q left join public.quote_financials f on f.quote_id = q.id where q.id = p_quote;
  if v_tenant is null then raise exception 'Orçamento não encontrado'; end if;
  perform public.require_role(v_tenant, '{owner}');
  if p_tier not in ('essencial','premium') then raise exception 'Plano inválido'; end if;
  if coalesce(v_status, '') <> 'approval' then raise exception 'Este plano não está aguardando aprovação de margem'; end if;
  update public.quotes set margin_override = true where id = p_quote;
  perform public.log_event(p_quote, 'margin_approved', 'Margem aprovada pelo proprietário (plano ' || p_tier || ')', jsonb_build_object('tier', p_tier));
end $$;
revoke all on function public.staff_approve_margin(uuid, text) from public, anon;
grant execute on function public.staff_approve_margin(uuid, text) to authenticated;
