-- Acréscimo mensal por idade do veículo (autorizado pelo proprietário em 29/12/2026):
-- até 2 anos de uso: +R$ 10,00/mês; de 3 a 5 anos: +R$ 5,00/mês; acima de 5 anos: sem acréscimo.
-- Vale para Essencial e Premium, em todas as categorias. Editável em Preços e custos.
alter table public.tenant_settings add column if not exists age_surcharges jsonb not null
  default '[{"max_age":2,"monthly_cents":1000},{"max_age":5,"monthly_cents":500}]'::jsonb;
