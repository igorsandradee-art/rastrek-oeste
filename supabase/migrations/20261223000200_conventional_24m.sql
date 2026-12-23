-- Convencional volta a oferecer 12 ou 24 meses (mesmos valores de adesão e mensalidade da tabela de 12 meses).
do $c24$
declare t uuid;
begin
  select id into t from public.tenants where slug = 'rastrek-oeste';
  if t is null then return; end if;
  update public.tenant_settings set conventional_terms = '{12,24}', updated_at = now() where tenant_id = t;
  update public.price_rules p24 set adhesion_cents = p12.adhesion_cents, monthly_cents = p12.monthly_cents, active = p12.active
  from public.price_rules p12
  where p24.tenant_id = t and p12.tenant_id = t and p24.channel = 'conventional' and p12.channel = 'conventional'
    and p24.term_months = 24 and p12.term_months = 12 and p24.category_id = p12.category_id and p24.tier = p12.tier;
  update public.benefits set title = 'Contratos de 12 ou 24 meses', description = 'Escolha o prazo que melhor se encaixa no seu orçamento. Clientes XGS com mensalidade menor, mediante validação.'
  where tenant_id = t and title = 'Contratos de 12 meses (XGS: 12 ou 24)';
  update public.faqs set answer = 'Contratos de 12 ou 24 meses. Clientes XGS Telecom têm mensalidade menor, mediante validação do vínculo.'
  where tenant_id = t and question = 'Quais prazos de contrato estão disponíveis?';
end
$c24$;
