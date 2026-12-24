-- Pré-lançamento: catálogo só com categorias precificadas e parceria XGS fora da divulgação pública.
-- Nada é apagado: cadastros, preços XGS e propostas ficam preservados e podem ser reativados pelo painel.
do $pl$
declare t record;
begin
  for t in select id from public.tenants where slug in ('rastrek-oeste', 'auditoria-teste') loop
    -- 1) Categorias sem preço definido ficam inativas (ocultas do site, simulador, API e novas propostas).
    update public.vehicle_categories set active = false
    where tenant_id = t.id and slug in ('trator', 'maquina-agricola', 'embarcacao', 'jet-ski', 'tag');
    -- 2) XGS fora do público até autorização (reativar em Parceiros). Preços XGS preservados.
    update public.partners set active = false where tenant_id = t.id and slug = 'xgs';
    update public.faqs set active = false where tenant_id = t.id and question ilike '%cliente XGS%';
    update public.faqs set answer = 'Contratos de 12 ou 24 meses. No prazo de 24 meses a mensalidade é menor.'
      where tenant_id = t.id and question = 'Quais prazos de contrato estão disponíveis?';
    update public.benefits set description = 'Escolha o prazo que melhor se encaixa no seu orçamento: em 24 meses a mensalidade é menor.'
      where tenant_id = t.id and title = 'Contratos de 12 ou 24 meses';
  end loop;
end
$pl$;
