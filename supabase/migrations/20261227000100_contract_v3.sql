-- Etapa 4: minuta contratual v3 (rascunho), aprovação somente com revisão jurídica registrada,
-- código de validação, evidências do aceite e imutabilidade de contratos aceitos.

alter table public.contract_templates add column if not exists legal_review jsonb;
alter table public.contracts add column if not exists validation_code text;
alter table public.contracts add column if not exists evidence_sha256 text;
create unique index if not exists contracts_validation_code_uniq on public.contracts(validation_code) where validation_code is not null;

-- Marcações que impedem a aprovação (antigas "[PENDENTE" e as da minuta v3).
create or replace function public.template_has_pending(p_body text) returns boolean language sql immutable as $$
  select p_body ~* '(\[PENDENTE|PENDENTE DE REVIS|MINUTA NÃO APROVADA|NÃO UTILIZAR PARA CONTRATA)';
$$;

drop function if exists public.staff_approve_template(uuid);
create or replace function public.staff_approve_template(p_template uuid, p_reviewer text, p_registration text, p_review_date date, p_confirm boolean)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v public.contract_templates;
begin
  select * into v from public.contract_templates where id = p_template for update;
  if not found then raise exception 'Modelo não encontrado'; end if;
  perform public.require_role(v.tenant_id, '{owner}');
  if v.status <> 'draft' then raise exception 'Somente rascunhos podem ser aprovados'; end if;
  if public.template_has_pending(v.body) then
    raise exception 'O modelo ainda contém trechos pendentes de revisão (PENDENTE / MINUTA NÃO APROVADA). Conclua a revisão jurídica antes de aprovar.';
  end if;
  if coalesce(p_confirm, false) is not true then raise exception 'Confirme que o texto foi revisado juridicamente'; end if;
  if length(trim(coalesce(p_reviewer, ''))) < 5 or length(trim(coalesce(p_registration, ''))) < 3 or p_review_date is null or p_review_date > current_date then
    raise exception 'Informe o responsável pela revisão jurídica, o registro profissional (OAB) e a data da revisão';
  end if;
  perform set_config('app.template_approval', 'on', true);
  update public.contract_templates set status = 'archived' where tenant_id = v.tenant_id and status = 'approved' and id <> v.id;
  update public.contract_templates set status = 'approved', approved_by = auth.uid(), approved_at = now(),
    legal_review = jsonb_build_object('reviewer', trim(p_reviewer), 'registration', trim(p_registration), 'review_date', p_review_date,
      'confirmed_by', auth.uid(), 'confirmed_at', now(), 'body_sha256', encode(digest(convert_to(v.body, 'UTF8'), 'sha256'), 'hex'))
  where id = v.id;
  perform set_config('app.template_approval', 'off', true);
end $$;
revoke all on function public.staff_approve_template(uuid, text, text, date, boolean) from public, anon;
grant execute on function public.staff_approve_template(uuid, text, text, date, boolean) to authenticated;

create or replace function public.protect_template() returns trigger language plpgsql as $$
begin
  if old.status in ('approved','archived') and (new.body is distinct from old.body or new.version is distinct from old.version
     or new.tenant_id is distinct from old.tenant_id or new.name is distinct from old.name or new.legal_review is distinct from old.legal_review) then
    raise exception 'Modelo aprovado/arquivado não pode ser alterado. Crie uma nova versão.' using errcode = '42501';
  end if;
  if old.status = 'archived' and new.status <> 'archived' then raise exception 'Modelo arquivado não volta a vigorar. Crie uma nova versão.' using errcode = '42501'; end if;
  if new.status = 'approved' and old.status <> 'approved' then
    if public.template_has_pending(new.body) then raise exception 'Modelo contém trechos pendentes de revisão' using errcode = '42501'; end if;
    if auth.uid() is not null and coalesce(current_setting('app.template_approval', true), '') <> 'on' then
      raise exception 'Aprovação somente pelo proprietário, com revisão jurídica registrada' using errcode = '42501';
    end if;
  end if;
  if new.legal_review is distinct from old.legal_review and auth.uid() is not null and coalesce(current_setting('app.template_approval', true), '') <> 'on' then
    raise exception 'Registro de revisão jurídica só é gravado na aprovação' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.template_insert_draft() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null then new.status := 'draft'; new.approved_by := null; new.approved_at := null; new.legal_review := null; end if;
  return new;
end $$;

-- Versões aprovadas, arquivadas ou já usadas em contratos não são excluídas.
create or replace function public.protect_template_delete() returns trigger language plpgsql as $$
begin
  if old.status <> 'draft' or exists (select 1 from public.contracts where template_id = old.id) then
    raise exception 'Versões aprovadas, arquivadas ou usadas em contratos são preservadas' using errcode = '42501';
  end if;
  return old;
end $$;
drop trigger if exists trg_protect_template_del on public.contract_templates;
create trigger trg_protect_template_del before delete on public.contract_templates for each row execute function public.protect_template_delete();

-- Contrato aceito é imutável (texto, hash, versão, evidências); só pode mudar para cancelado.
create or replace function public.protect_contract() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'accepted' then raise exception 'Contrato aceito não pode ser excluído' using errcode = '42501'; end if;
    return old;
  end if;
  if old.status = 'accepted' and (new.rendered_body is distinct from old.rendered_body or new.body_sha256 is distinct from old.body_sha256
     or new.template_id is distinct from old.template_id or new.template_version is distinct from old.template_version
     or new.accepted_at is distinct from old.accepted_at or new.accepted_name is distinct from old.accepted_name
     or new.accepted_document is distinct from old.accepted_document or new.accepted_ip_hash is distinct from old.accepted_ip_hash
     or new.accepted_user_agent is distinct from old.accepted_user_agent or new.evidence is distinct from old.evidence
     or new.evidence_sha256 is distinct from old.evidence_sha256 or new.validation_code is distinct from old.validation_code
     or new.quote_id is distinct from old.quote_id or new.tenant_id is distinct from old.tenant_id or new.customer_id is distinct from old.customer_id
     or new.status not in ('accepted','cancelled')) then
    raise exception 'Contrato aceito é imutável' using errcode = '42501';
  end if;
  if old.status = 'cancelled' and new.status <> 'cancelled' then raise exception 'Contrato cancelado não é reativado' using errcode = '42501'; end if;
  if old.validation_code is not null and new.validation_code is distinct from old.validation_code then
    raise exception 'Código de validação não pode ser alterado' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_contract on public.contracts;
create trigger trg_protect_contract before update or delete on public.contracts for each row execute function public.protect_contract();

-- Minuta v3 como novo rascunho (versões anteriores preservadas). Nunca aprovada automaticamente.
do $mig$
declare t record;
begin
  for t in select id from public.tenants where slug in ('rastrek-oeste','auditoria-teste') loop
    if not exists (select 1 from public.contract_templates where tenant_id = t.id and name = 'Contrato Rastrek Oeste — minuta 2026-12 (v3)') then
      insert into public.contract_templates(tenant_id, name, version, body, status)
      values (t.id, 'Contrato Rastrek Oeste — minuta 2026-12 (v3)',
        coalesce((select max(version) from public.contract_templates where tenant_id = t.id), 0) + 1,
        trim(both E'\n' from $minuta$
# CONTRATO DE PRESTAÇÃO DE SERVIÇOS DE RASTREAMENTO VEICULAR E COMODATO DE EQUIPAMENTOS

**RASTREK OESTE**

Contrato nº {numeroContrato}

**CONTRATADA:** RASTREK OESTE, inscrita no CNPJ nº 60.164.077/0001-29, situada na Rua Otávio Mangabeira, nº 1060, bairro São Francisco, Ibotirama–BA.

**CONTRATANTE:**

Nome/Razão social: {nome}

Pessoa: {pessoa}

{tipoPessoa}: {documento}

Endereço: {endereco}

Telefone: {telefone}

Celular: {celular}

E-mail: {email}

As partes celebram o presente contrato mediante as seguintes condições.

### CLÁUSULA 1 — OBJETO

1.1. Prestação de serviços de monitoramento e rastreamento veicular mediante tecnologia de localização GPS e comunicação por rede móvel, incluindo acesso à plataforma de rastreamento.

1.2. Os equipamentos necessários à prestação dos serviços serão disponibilizados em regime de comodato, permanecendo de propriedade da CONTRATADA.

1.3. Os serviços e benefícios contratados serão individualizados por veículo, conforme o Termo de Adesão.

### CLÁUSULA 2 — PLANOS E BENEFÍCIOS

2.1. O plano Essencial contempla os serviços de rastreamento e monitoramento previstos na proposta comercial aceita.

2.2. O plano Premium contempla os benefícios do plano Essencial, acrescidos de assistência com guincho de até 100 km, exclusivamente para as categorias elegíveis: motocicletas, carros, caminhonetes e SUVs.

2.3. A assistência estará sujeita às condições, limites, disponibilidade e regras de acionamento informadas previamente ao CONTRATANTE.

2.4. O bloqueio remoto, quando disponibilizado e tecnicamente compatível, não terá custo adicional e deverá respeitar as condições de segurança operacional.

2.5. Cada veículo poderá possuir plano distinto, conforme especificado no Termo de Adesão.

### CLÁUSULA 3 — INSTALAÇÃO E ATIVAÇÃO

3.1. A instalação inicial está inclusa no valor da adesão.

3.2. As instalações serão realizadas mediante agendamento nos postos de atendimento autorizados pela CONTRATADA.

3.3. A prestação dos serviços terá início individualmente após a instalação e ativação do equipamento de cada veículo.

3.4. Manutenções, transferências, retiradas e reinstalações deverão ser realizadas exclusivamente por técnicos autorizados.

3.5. Eventuais serviços adicionais sujeitos à cobrança deverão ser previamente informados e autorizados pelo CONTRATANTE.

### CLÁUSULA 4 — VIGÊNCIA E RENOVAÇÃO

4.1. O prazo inicial será de {prazoContrato} meses, conforme a modalidade escolhida pelo CONTRATANTE.

4.2. A contagem do período mínimo de permanência será individualizada a partir da ativação de cada veículo.

4.3. Após o cumprimento do prazo inicial, os serviços poderão continuar por prazo indeterminado, sem imposição automática de novo período de fidelidade.

4.4. A contratação por novo período de fidelidade dependerá de manifestação expressa do CONTRATANTE.

### CLÁUSULA 5 — VALORES E PAGAMENTOS

5.1. O CONTRATANTE pagará os valores estabelecidos no Termo de Adesão, conforme os veículos, planos, prazos e descontos contratados.

5.2. O valor da adesão será de R$ {valorAdesao}.

5.3. O valor total mensal contratado será de R$ {valorTotalMensalidade}, observadas as datas individuais de ativação e início de cobrança.

5.4. A primeira mensalidade de cada veículo será gratuita, correspondente ao primeiro período mensal de serviço após sua ativação.

5.5. Veículos ainda não instalados e ativados não gerarão cobrança de mensalidade.

5.6. O vencimento será estabelecido conforme a opção escolhida pelo CONTRATANTE e discriminado no Termo de Adesão.

5.7. Eventuais reajustes deverão respeitar a periodicidade mínima legal, o índice expressamente contratado e a comunicação prévia aplicável.

**PENDENTE DE REVISÃO:** definição do índice de reajuste e da regra de alinhamento do primeiro vencimento após o período gratuito.

### CLÁUSULA 6 — INADIMPLÊNCIA

6.1. O atraso no pagamento poderá acarretar multa moratória de 2% sobre a parcela vencida e juros de 1% ao mês, calculados proporcionalmente ao período de atraso.

6.2. Após 15 dias de inadimplência, os serviços poderão ser suspensos, mediante comunicação prévia ao CONTRATANTE e observância da legislação aplicável.

6.3. Após 60 dias de inadimplência, a CONTRATADA poderá promover a rescisão contratual, mediante notificação.

6.4. A cobrança de valores em aberto e eventual comunicação aos órgãos de proteção ao crédito observarão os requisitos legais aplicáveis.

6.5. A inadimplência não autoriza o bloqueio do funcionamento do veículo como instrumento de cobrança.

### CLÁUSULA 7 — COMODATO DOS EQUIPAMENTOS

7.1. Os equipamentos disponibilizados permanecem de propriedade da CONTRATADA.

7.2. O CONTRATANTE deverá conservar os equipamentos e comunicar eventuais defeitos ou danos.

7.3. Encerrado o contrato, o CONTRATANTE deverá disponibilizar o veículo para retirada do equipamento, mediante agendamento, preferencialmente em até cinco dias úteis.

7.4. A não devolução, perda ou dano comprovadamente imputável ao CONTRATANTE poderá ensejar ressarcimento proporcional, observadas as condições contratuais e a legislação aplicável.

7.5. O desgaste decorrente da utilização regular do equipamento não será considerado dano imputável ao CONTRATANTE.

### CLÁUSULA 8 — RESPONSABILIDADES E LIMITAÇÕES

8.1. O serviço de rastreamento não constitui seguro veicular e não garante a recuperação integral do veículo em caso de roubo ou furto.

8.2. O funcionamento depende da disponibilidade dos sinais de localização, comunicação móvel e condições técnicas dos equipamentos.

8.3. A CONTRATADA deverá prestar os serviços com diligência, sem prejuízo das responsabilidades estabelecidas pela legislação.

8.4. O CONTRATANTE deverá manter seus dados atualizados e preservar a confidencialidade das credenciais de acesso.

8.5. Em caso de roubo ou furto, o CONTRATANTE deverá comunicar as autoridades competentes e, quando aplicável, sua seguradora.

8.6. A CONTRATADA prestará suporte por meio de sua central de atendimento, não estando obrigada a realizar operações presenciais de recuperação do veículo.

8.7. O bloqueio remoto somente poderá ocorrer em condições tecnicamente seguras, sem intervenções que comprometam a integridade do condutor, passageiros ou terceiros.

### CLÁUSULA 9 — ASSISTÊNCIA E ATENDIMENTO

9.1. Os canais oficiais de atendimento são:

Central: (62) 99972-9028

E-mail: rastrekoeste@gmail.com

9.2. A assistência com guincho será disponibilizada exclusivamente aos veículos elegíveis vinculados ao plano Premium, conforme regulamento apresentado ao CONTRATANTE.

**PENDENTE DE REVISÃO:** anexar o regulamento oficial da assistência, incluindo limites de utilização, abrangência, exclusões, horários e critérios de quilometragem.

### CLÁUSULA 10 — CANCELAMENTO E DIREITO DE ARREPENDIMENTO

10.1. Nas contratações realizadas fora do estabelecimento comercial, será respeitado o direito de arrependimento previsto na legislação aplicável, inclusive o prazo legal de sete dias nas relações de consumo.

10.2. O CONTRATANTE poderá solicitar o cancelamento pelos canais oficiais de atendimento.

10.3. Durante o período mínimo contratado, eventual multa por cancelamento antecipado deverá ser previamente informada, proporcional e compatível com a legislação.

10.4. Após o cumprimento do período mínimo, não será aplicada multa de fidelidade.

10.5. O encerramento dos serviços não extingue a obrigação de devolução dos equipamentos em comodato nem débitos legitimamente constituídos.

**PENDENTE DE REVISÃO:** definir eventual fórmula de multa rescisória e suas hipóteses de isenção.

### CLÁUSULA 11 — PROTEÇÃO DE DADOS

11.1. Os dados pessoais, cadastrais e de localização serão tratados para finalidades legítimas relacionadas à execução contratual, prestação dos serviços, segurança, atendimento e cumprimento de obrigações legais.

11.2. A CONTRATADA adotará medidas técnicas e administrativas adequadas à proteção dos dados pessoais.

11.3. O compartilhamento de informações será limitado às finalidades legítimas e necessárias à prestação dos serviços e ao cumprimento da legislação.

11.4. O CONTRATANTE poderá solicitar informações e exercer os direitos previstos na Lei Geral de Proteção de Dados por meio dos canais oficiais.

11.5. A Política de Privacidade deverá complementar as disposições desta cláusula.

### CLÁUSULA 12 — CONTRATAÇÃO ELETRÔNICA

12.1. A contratação poderá ser formalizada eletronicamente, mediante identificação do CONTRATANTE e manifestação expressa de aceite.

12.2. Serão registradas evidências de autoria, integridade, data, horário e versão do documento aceito.

12.3. Uma cópia integral do contrato e do Termo de Adesão será disponibilizada ao CONTRATANTE.

12.4. Alterações posteriores das condições contratadas deverão ser formalizadas e registradas.

### CLÁUSULA 13 — FORO

13.1. Fica indicado o foro de Ibotirama–BA para resolução de controvérsias, quando legalmente admissível, preservados os direitos do consumidor e as regras de competência previstas na legislação.

---

# ANEXO I — TERMO DE ADESÃO

**Contrato:** {numeroContrato}

**Contratante:** {nomeUpper}

**Documento:** {documento}

**Endereço:** {enderecoUpper}

**Prazo inicial:** {prazoContrato} meses.

### Veículos e planos contratados

{bens}

### Condições financeiras

Valor total da adesão: R$ {valorAdesao}

Valor total mensal: R$ {valorTotalMensalidade}

Descontos concedidos: R$ {valorTotalDesconto}

Dia de vencimento: {dataVencimento}

Primeiro vencimento: {primeiroVencimento}

Valor total do período contratado: R$ {valorTotalContrato}

Instalação inicial: inclusa na adesão.

Primeira mensalidade: gratuita por veículo ativado.

Equipamentos: comodato.

Assistência contratada: {condicoesGuincho}

### Formalização eletrônica

{cidade} – {uf}, {dataExtenso}.

RASTREK OESTE — CONTRATADA

{nome} — CONTRATANTE

{assinaturaEletronica}

Versão contratual: {versaoContrato}

Código de validação: {codigoValidacao}

---

**MINUTA NÃO APROVADA — DOCUMENTO SUJEITO À REVISÃO JURÍDICA. NÃO UTILIZAR PARA CONTRATAÇÃO REAL.**
$minuta$), 'draft');
    end if;
  end loop;
end $mig$;
