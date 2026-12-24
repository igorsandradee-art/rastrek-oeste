-- Testes de isolamento multi-tenant, perfis e máquina de estados.
\set QUIET on
create schema if not exists test;
grant usage on schema test to anon, authenticated;
create or replace function test.expect_error(p_sql text, p_label text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then raise notice 'ok  - % (%)', p_label, sqlerrm; return; end;
  raise exception 'FALHOU - % : comando deveria ter sido bloqueado', p_label;
end $$;
create or replace function test.expect_count(p_sql text, p_expected int, p_label text) returns void language plpgsql as $$
declare n int;
begin
  execute 'select count(*) from (' || p_sql || ') s' into n;
  if n <> p_expected then raise exception 'FALHOU - % : esperado %, obtido %', p_label, p_expected, n; end if;
  raise notice 'ok  - %', p_label;
end $$;
grant execute on all functions in schema test to anon, authenticated;

-- Usuários e tenants
insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-0000000000a1','owner.a@test'),('00000000-0000-0000-0000-0000000000a2','com.a@test'),
 ('00000000-0000-0000-0000-0000000000a3','fin.a@test'),('00000000-0000-0000-0000-0000000000a4','inst.a@test'),
 ('00000000-0000-0000-0000-0000000000a5','inst2.a@test'),('00000000-0000-0000-0000-0000000000b1','owner.b@test');
insert into public.tenants(id, slug, name, code_prefix) values ('00000000-0000-0000-0000-00000000000b','tenant-b','Franqueado B','FB');
insert into public.tenant_settings(tenant_id) values ('00000000-0000-0000-0000-00000000000b');
insert into public.tenant_costs(tenant_id) values ('00000000-0000-0000-0000-00000000000b');
select id as ta from public.tenants where slug = 'rastrek-oeste' \gset
insert into public.tenant_members(tenant_id, user_id, role) values
 (:'ta','00000000-0000-0000-0000-0000000000a1','owner'),(:'ta','00000000-0000-0000-0000-0000000000a2','commercial'),
 (:'ta','00000000-0000-0000-0000-0000000000a3','financial'),(:'ta','00000000-0000-0000-0000-0000000000a4','installer'),
 (:'ta','00000000-0000-0000-0000-0000000000a5','installer'),
 ('00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-0000000000b1','owner');

-- Quote do tenant A (criada pelo backend/service role)
insert into public.customers(id, tenant_id, person_type, name, document, address_street, address_number, address_district, address_city, address_state)
values ('00000000-0000-0000-0000-0000000000c1', :'ta', 'pf', 'Cliente Teste', '52998224725', 'Rua A', '10', 'Centro', 'Ibotirama', 'BA');
insert into public.quotes(id, tenant_id, code, token_hash, link_expires_at, valid_until, customer_type, contact_name, whatsapp, term_months,
  pricing, selected_tier, adhesion_total_cents, monthly_total_cents, contract_status, customer_id)
values ('00000000-0000-0000-0000-0000000000d1', :'ta', 'RO-TEST1', 'hash1', now() + interval '90 days', now() + interval '7 days', 'pf',
  'Cliente Teste', '77999999999', 12, '{}'::jsonb, 'essencial', 12990, 4490, 'accepted', '00000000-0000-0000-0000-0000000000c1');
insert into public.quote_financials(quote_id, tenant_id, snapshot, margin_ok) values ('00000000-0000-0000-0000-0000000000d1', :'ta', '{"x":1}', true);
insert into public.vehicles(id, tenant_id, customer_id, quote_id, brand_name, model_name, plate)
values ('00000000-0000-0000-0000-0000000000e1', :'ta', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', 'Volkswagen', 'Voyage', 'ABC1D23');
insert into public.payments(id, tenant_id, quote_id, customer_id, kind, amount_cents, status)
values ('00000000-0000-0000-0000-0000000000f1', :'ta', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1', 'adhesion', 12990, 'proof_received');
update public.quotes set payment_status = 'proof_received' where id = '00000000-0000-0000-0000-0000000000d1';

-- ===== ANÔNIMO =====
-- Operação (tickets, estoque, e-mails)
insert into public.tickets(tenant_id, title, created_by) values ((select id from public.tenants where slug='rastrek-oeste'), 'Teste de suporte', null);
insert into public.equipment_stock(tenant_id, kind, identifier) values ((select id from public.tenants where slug='rastrek-oeste'), 'tracker', '359000000000001');
insert into public.email_outbox(tenant_id, to_email, subject, body) values ((select id from public.tenants where slug='rastrek-oeste'), 'cliente@exemplo.com', 'Assunto', 'Corpo');
select test.expect_count($$select * from public.tickets where protocol ~ '^TK[0-9]{8}$'$$, 1, 'ticket recebe protocolo automático');
set role anon;
select test.expect_error('select * from public.quotes', 'anon não lê orçamentos');
select test.expect_error('select * from public.tenant_costs', 'anon não lê custos');
select test.expect_error('select * from public.price_rules', 'anon não lê tabela de preços diretamente');
select test.expect_error('select * from public.volume_price_tiers', 'anon não lê faixas por quantidade');
select test.expect_error('select public.rate_limit_hit(''x'',1,1)', 'anon não usa rate_limit');
select test.expect_error('select * from public.tickets', 'anon não lê tickets');
select test.expect_error('select * from public.equipment_stock', 'anon não lê estoque');
select test.expect_error('select * from public.email_outbox', 'anon não lê e-mails');
reset role;

-- ===== OWNER B (outro tenant) =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select test.expect_count('select * from public.quotes', 0, 'owner B não vê orçamentos do tenant A');
select test.expect_error($$select public.bill_vehicle(gen_random_uuid())$$, 'usuário não chama a geração de cobrança diretamente');
select test.expect_error($$select public.staff_approve_margin((select id from public.quotes limit 1), 'mixed')$$, 'owner B não aprova margem de outro tenant');
select test.expect_count('select * from public.customers', 0, 'owner B não vê clientes do tenant A');
select test.expect_count('select * from public.tenant_costs', 1, 'owner B vê somente os próprios custos');
select test.expect_count('select * from public.price_rules', 0, 'owner B não vê preços do tenant A');
select test.expect_count('select * from public.tenant_settings where pix_key is not null or true', 1, 'owner B vê somente a própria configuração');
select test.expect_error($$select public.staff_review_payment('00000000-0000-0000-0000-0000000000f1','approved',true,null)$$, 'owner B não aprova pagamento do tenant A');
select test.expect_error($$insert into public.tenant_members(tenant_id,user_id,role) values ((select id from public.tenants where slug='rastrek-oeste'),'00000000-0000-0000-0000-0000000000b1','owner')$$, 'owner B não se adiciona ao tenant A');
update public.price_rules set monthly_cents = 1 where true;
update public.volume_price_tiers set monthly_cents = 1 where true;
select test.expect_count('select * from public.volume_price_tiers', 0, 'owner B não vê faixas do tenant A');
select test.expect_count('select * from public.tickets', 0, 'owner B não vê tickets do tenant A');
select test.expect_count('select * from public.equipment_stock', 0, 'owner B não vê estoque do tenant A');
select test.expect_count('select * from public.email_outbox', 0, 'owner B não vê e-mails do tenant A');
update public.tickets set status = 'fechado' where true;
reset role;
select test.expect_count('select * from public.volume_price_tiers where monthly_cents = 1', 0, 'update cross-tenant em faixas não teve efeito');
select test.expect_count('select * from public.price_rules where monthly_cents = 1', 0, 'update cross-tenant em preços não teve efeito');

-- ===== COMERCIAL A =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
select test.expect_count('select * from public.quotes', 1, 'comercial vê orçamentos do próprio tenant');
select test.expect_count('select * from public.tenant_costs', 0, 'comercial não vê custos internos');
update public.volume_price_tiers set monthly_cents = 1 where true;
select test.expect_count('select * from public.volume_price_tiers where monthly_cents = 1', 0, 'comercial não altera faixas (somente proprietário)');
select test.expect_error($$select public.staff_approve_margin((select id from public.quotes where code = 'RO-TEST1'), 'essencial')$$, 'comercial não aprova margem');
select test.expect_count('select * from public.quote_financials', 0, 'comercial não vê margens');
select test.expect_count('select * from public.partner_offers', 0, 'comercial não vê preços de parceiros');
select test.expect_error($$update public.quotes set monthly_total_cents = 100 where code = 'RO-TEST1'$$, 'comercial não altera condições aceitas');
select test.expect_error($$select public.staff_review_payment('00000000-0000-0000-0000-0000000000f1','approved',true,null)$$, 'comercial não aprova pagamento');
update public.price_rules set monthly_cents = 2 where true;
select test.expect_error($$select public.staff_approve_template((select id from public.contract_templates limit 1), 'Advogada Ficticia', 'OAB-BA 00000', current_date, true)$$, 'comercial não aprova contrato');
select test.expect_count($$select * from public.tickets where status = 'aberto'$$, 1, 'comercial vê tickets; update cross-tenant não teve efeito');
update public.email_outbox set status = 'cancelled' where true;
select test.expect_count($$select * from public.email_outbox where status = 'cancelled'$$, 0, 'comercial não altera fila de e-mails');
update public.tickets set status = 'em_andamento' where true;
select test.expect_count($$select * from public.ticket_events where message like 'Status: aberto%'$$, 1, 'mudança de status gera histórico do ticket');
reset role;
select test.expect_count('select * from public.price_rules where monthly_cents = 2', 0, 'comercial não altera preços');

-- ===== FINANCEIRO A =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select test.expect_count('select * from public.quote_financials', 1, 'financeiro vê margens');
select test.expect_error($$select public.staff_review_payment('00000000-0000-0000-0000-0000000000f1','approved',false,null)$$, 'aprovação exige confirmação bancária');
select test.expect_error($$select public.staff_review_payment('00000000-0000-0000-0000-0000000000f1','rejected',false,'')$$, 'rejeição exige motivo');
select public.staff_review_payment('00000000-0000-0000-0000-0000000000f1','approved',true,'Conferido no extrato');
select test.expect_error($$select public.staff_review_payment('00000000-0000-0000-0000-0000000000f1','rejected',false,'x')$$, 'pagamento aprovado é imutável');
select test.expect_error($$update public.payments set status = 'approved' where id = '00000000-0000-0000-0000-0000000000f1'$$, 'financeiro não aprova pagamento por edição direta');
select test.expect_error($$update public.payments set amount_cents = 1 where id = '00000000-0000-0000-0000-0000000000f1'$$, 'financeiro não altera valor por edição direta');
update public.payments set notes = 'Cobrança enviada', method = 'pix' where id = '00000000-0000-0000-0000-0000000000f1';
select test.expect_count($$select * from public.payments where notes = 'Cobrança enviada'$$, 1, 'financeiro registra observação/método da cobrança');
reset role;
select test.expect_count($$select * from public.installations where quote_id = '00000000-0000-0000-0000-0000000000d1' and status = 'to_schedule'$$, 1, 'aprovação libera instalação');
select test.expect_count($$select * from public.quotes where id = '00000000-0000-0000-0000-0000000000d1' and payment_status = 'approved' and installation_status = 'to_schedule'$$, 1, 'status do orçamento atualizado');

-- ===== INSTALADOR =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a4';
select test.expect_count('select * from public.installations', 0, 'instalador não vê instalação não atribuída');
select test.expect_count('select * from public.customers', 0, 'instalador não vê cadastro de clientes');
select test.expect_error($$select public.staff_schedule_installation('00000000-0000-0000-0000-0000000000d1', current_date, '09:00', '00000000-0000-0000-0000-0000000000a4', null, null)$$, 'instalador não agenda');
select test.expect_count('select * from public.equipment_stock', 1, 'instalador vê estoque');
select test.expect_count('select * from public.tickets', 0, 'instalador não vê tickets não atribuídos');
delete from public.equipment_stock;
select test.expect_count('select * from public.equipment_stock', 1, 'instalador não exclui estoque');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
select public.staff_schedule_installation('00000000-0000-0000-0000-0000000000d1', current_date, '09:00', '00000000-0000-0000-0000-0000000000a4', null, 'Levar chicote');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a5';
select test.expect_count('select * from public.installations', 0, 'outro instalador não vê a instalação');
select test.expect_error($$select public.staff_complete_installation('00000000-0000-0000-0000-0000000000d1', '[]', null)$$, 'outro instalador não conclui');
reset role;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a4';
select test.expect_count('select * from public.installations', 1, 'instalador vê a instalação atribuída');
select test.expect_count('select * from public.vehicles', 1, 'instalador vê veículos da instalação');
select test.expect_error($$select public.staff_complete_installation('00000000-0000-0000-0000-0000000000d1', '[{"id":"00000000-0000-0000-0000-0000000000e1","imei":""}]', null)$$, 'conclusão exige IMEI');
select public.staff_complete_installation('00000000-0000-0000-0000-0000000000d1', '[{"id":"00000000-0000-0000-0000-0000000000e1","imei":"864000000000001","iccid":"8955000000000000001"}]', 'ok');
reset role;
select test.expect_count($$select * from public.payments where quote_id = '00000000-0000-0000-0000-0000000000d1' and kind = 'monthly' and status = 'awaiting' and amount_cents = 4490$$, 11, 'mensalidades 2..12 geradas');
select test.expect_count($$select * from public.payments where quote_id = '00000000-0000-0000-0000-0000000000d1' and kind = 'monthly' and status = 'waived' and amount_cents = 0$$, 1, '1ª mensalidade grátis');
select test.expect_count($$select * from public.quotes where id = '00000000-0000-0000-0000-0000000000d1' and client_status = 'active'$$, 1, 'cliente ativado após instalação');

-- ===== OWNER A =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select test.expect_error($$update public.quotes set plan_selection = '{"i0":1}' where true$$, 'equipe não altera diretamente a seleção de planos do cliente');
select test.expect_error($$update public.vehicles set monthly_cents = 1 where true$$, 'equipe não altera diretamente a mensalidade do veículo');
select test.expect_error($$select public.staff_approve_template((select id from public.contract_templates where version = 3 limit 1), 'Advogada Ficticia', 'OAB-BA 00000', current_date, true)$$, 'minuta v3 com PENDENTE DE REVISÃO não pode ser aprovada');
select test.expect_error($$select public.staff_approve_template((select id from public.contract_templates limit 1), 'Advogada Ficticia', 'OAB-BA 00000', current_date, true)$$, 'modelo com [PENDENTE] não pode ser aprovado');
select test.expect_error($$select public.staff_delete_lead('00000000-0000-0000-0000-0000000000d1')$$, 'orçamento com pagamento não pode ser excluído');
update public.tenant_members set role = 'installer' where user_id = '00000000-0000-0000-0000-0000000000a1';
select test.expect_count('select * from public.audit_log', (select count(*)::int from public.audit_log where tenant_id = (select id from public.tenants where slug='rastrek-oeste')), 'auditoria restrita ao tenant');
reset role;
select test.expect_count($$select * from public.tenant_members where user_id = '00000000-0000-0000-0000-0000000000a1' and role = 'owner'$$, 1, 'papel do dono preservado');

-- Rate limit
select test.expect_count($$select 1 where public.rate_limit_hit('k',2,60) and public.rate_limit_hit('k',2,60) and not public.rate_limit_hit('k',2,60)$$, 1, 'rate limit bloqueia após o limite');

-- ===== Endurecimento =====
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select test.expect_error($$update public.payments set status = 'approved' where true$$, 'equipe não altera pagamento diretamente');
select test.expect_error($$update public.tenants set slug = 'outro' where slug = 'rastrek-oeste'$$, 'proprietário não altera identificador do tenant');
update public.tenants set legal_name = 'Rastrek Oeste LTDA' where slug = 'rastrek-oeste';
select test.expect_error($$insert into public.visits(tenant_id) values ((select id from public.tenants where slug='rastrek-oeste'))$$, 'equipe não insere visitas');
insert into public.contract_templates(tenant_id, name, body, status) values ((select id from public.tenants where slug='rastrek-oeste'), 'T2', 'Contrato oficial {{contratante.nome}}', 'approved');
select test.expect_count($$select * from public.contract_templates where name = 'T2' and status = 'draft'$$, 1, 'modelo inserido sempre como rascunho');
select test.expect_error($$update public.contract_templates set status = 'approved' where name = 'T2'$$, 'aprovação direta (sem revisão jurídica) é bloqueada');
select test.expect_error($$select public.staff_approve_template((select id from public.contract_templates where name = 'T2'), 'Ana', '', current_date, true)$$, 'aprovação exige responsável e OAB');
select test.expect_error($$select public.staff_approve_template((select id from public.contract_templates where name = 'T2'), 'Advogada Ficticia', 'OAB-BA 00000', current_date, false)$$, 'aprovação exige confirmação expressa');
select public.staff_approve_template((select id from public.contract_templates where name = 'T2'), 'Advogada Ficticia', 'OAB-BA 00000', current_date, true);
select test.expect_count($$select * from public.contract_templates where name = 'T2' and legal_review->>'registration' = 'OAB-BA 00000' and legal_review ? 'body_sha256'$$, 1, 'revisão jurídica registrada com hash do texto');
select test.expect_error($$delete from public.contract_templates where name = 'T2'$$, 'versão aprovada não é excluída');
select test.expect_error($$update public.contract_templates set legal_review = '{}' where name = 'T2'$$, 'registro de revisão não é adulterado');
select test.expect_error($$update public.contract_templates set body = 'alterado' where name = 'T2'$$, 'modelo aprovado é imutável');
reset role;
-- contrato aceito é imutável inclusive para o backend
insert into public.contracts(tenant_id, quote_id, rendered_body, body_sha256, status, accepted_at, validation_code)
  select tenant_id, id, 'texto aceito', 'h', 'accepted', now(), 'TEST-0000-0001' from public.quotes where code = 'RO-TEST1' and not exists (select 1 from public.contracts c where c.quote_id = quotes.id);
select test.expect_error($$update public.contracts set rendered_body = 'adulterado' where validation_code = 'TEST-0000-0001'$$, 'texto de contrato aceito é imutável');
select test.expect_error($$update public.contracts set validation_code = 'X' where validation_code = 'TEST-0000-0001'$$, 'código de validação imutável');
select test.expect_error($$delete from public.contracts where validation_code = 'TEST-0000-0001'$$, 'contrato aceito não é excluído');
update public.contracts set status = 'cancelled' where validation_code = 'TEST-0000-0001';
select test.expect_count($$select * from public.contracts where validation_code = 'TEST-0000-0001' and rendered_body = 'texto aceito' and status = 'cancelled'$$, 1, 'cancelamento preserva o texto');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
reset role;
select test.expect_count($$select * from public.tenants where legal_name = 'Rastrek Oeste LTDA'$$, 1, 'proprietário edita razão social');

-- ===== Proprietário automático: somente rastrekoeste@gmail.com, com e-mail confirmado =====
insert into auth.users(id, email, email_confirmed_at) values ('00000000-0000-0000-0000-0000000000f1', 'intruso@test', now());
select test.expect_count($$select * from public.tenant_members where user_id = '00000000-0000-0000-0000-0000000000f1'$$, 0, 'outro e-mail confirmado não vira membro');
select test.expect_count($$select * from public.platform_admins where user_id = '00000000-0000-0000-0000-0000000000f1'$$, 0, 'outro e-mail confirmado não vira superadmin');
insert into auth.users(id, email) values ('00000000-0000-0000-0000-0000000000f2', 'RastrekOeste@Gmail.com');
select test.expect_count($$select * from public.tenant_members where user_id = '00000000-0000-0000-0000-0000000000f2'$$, 0, 'convite pendente (e-mail não confirmado) ainda não dá acesso');
update auth.users set email_confirmed_at = now() where id = '00000000-0000-0000-0000-0000000000f2';
select test.expect_count($$select * from public.tenant_members where user_id = '00000000-0000-0000-0000-0000000000f2' and role = 'owner' and active$$, 1, 'e-mail oficial confirmado vira proprietário');
select test.expect_count($$select * from public.platform_admins where user_id = '00000000-0000-0000-0000-0000000000f2'$$, 1, 'e-mail oficial confirmado vira superadmin');

-- ===== Troca obrigatória de senha =====
reset role;
update auth.users set encrypted_password = 'hash-provisorio' where id = '00000000-0000-0000-0000-0000000000a1';
insert into private.password_change_required(user_id, temp_hash) values ('00000000-0000-0000-0000-0000000000a1', 'hash-provisorio') on conflict (user_id) do update set temp_hash = excluded.temp_hash;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select test.expect_count($$select 1 where public.my_password_change_required()$$, 1, 'senha provisória exige troca');
select test.expect_count('select * from public.quotes', 0, 'com senha provisória, nenhum dado da empresa é visível');
select test.expect_error($$select * from private.password_change_required$$, 'tabela da exigência é privada');
select test.expect_error($$select public.password_change_pending_for('00000000-0000-0000-0000-0000000000a1')$$, 'função interna não é chamada pelo cliente');
reset role;
update auth.users set encrypted_password = 'hash-novo' where id = '00000000-0000-0000-0000-0000000000a1';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select test.expect_count($$select 1 where not public.my_password_change_required()$$, 1, 'após trocar a senha a exigência cai sozinha');
select test.expect_count($$select 1 where public.has_role((select id from public.tenants where slug='rastrek-oeste'), '{owner}')$$, 1, 'acesso restabelecido após a troca');
reset role;
