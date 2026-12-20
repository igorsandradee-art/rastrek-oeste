-- Atualização Rastrek Oeste (dados empresariais, PIX, custos, saída da Marte Track, contrato oficial).
-- NÃO DESTRUTIVA: só preenche campos vazios, desativa (não apaga) a Marte Track e cria um NOVO modelo contratual em rascunho.
-- Registros históricos (orçamentos/contratos Marte ou combo) são preservados.

do $upd$
declare t uuid;
begin
  select id into t from public.tenants where slug = 'rastrek-oeste';
  if t is null then raise notice 'tenant rastrek-oeste não encontrado; nada a atualizar'; return; end if;

  -- Dados empresariais (somente se ainda não preenchidos no painel)
  update public.tenants set legal_name = coalesce(nullif(legal_name, ''), '60.164.077 I S ANDRADE'),
    document = coalesce(nullif(document, ''), '60164077000129') where id = t;
  update public.tenant_settings set
    whatsapp = coalesce(nullif(whatsapp, ''), '5562999729028'),
    email = coalesce(nullif(email, ''), 'rastrekoeste@gmail.com'),
    instagram = coalesce(nullif(instagram, ''), 'rastrek_oeste'),
    address = coalesce(nullif(address, ''), 'Rua Otávio Mangabeira, 1060, São Francisco'),
    city = coalesce(nullif(city, ''), 'Ibotirama'), state = coalesce(nullif(state, ''), 'BA'),
    pix_key = coalesce(nullif(pix_key, ''), '60164077000129'),
    pix_key_type = coalesce(pix_key_type, 'cnpj'),
    pix_beneficiary = coalesce(nullif(pix_beneficiary, ''), '60.164.077 I S ANDRADE'),
    pix_city = coalesce(nullif(pix_city, ''), 'Ibotirama'),
    pix_instructions = coalesce(nullif(pix_instructions, ''), 'Conta PJ Efí Empresas. Pague o valor exato e envie o comprovante; a confirmação é feita manualmente pela nossa equipe.'),
    updated_at = now()
  where tenant_id = t;

  -- Custos (editáveis no painel). Frete, bloqueador e comissões retirados do cálculo atual.
  update public.tenant_costs set
    equipment_cents = 20000, installation_cents = 10000, chip_unit_monthly_cents = 890, chip_count = 46,
    franchise_monthly_cents = 10000, tow_monthly_cents = 2000,
    other_fixed_monthly_cents = case when other_fixed_monthly_cents = 0 then 9000 else other_fixed_monthly_cents end, -- DAS-MEI ≈ R$ 90/mês
    op_monthly_essencial_cents = 1500, op_monthly_premium_cents = 3500, premium_op_includes_tow = true, -- referência conservadora R$ 15/rastreador (+ guincho R$ 20)
    freight_cents = 0, blocker_cents = 0, commission_bp = 0,
    pending_notes = 'Rastreador R$ 200 (estimado). Referência conservadora de R$ 15/mês por rastreador (chip R$ 8,90 + rateio de franquia R$ 100 e DAS-MEI ≈ R$ 90 sobre a base de 46 chips). Premium: + guincho R$ 20/placa. Frete, bloqueador e comissões fora do cálculo atual.',
    updated_at = now()
  where tenant_id = t;

  -- Marte Track: desativada para novas contratações (histórico preservado)
  update public.partners set active = false where tenant_id = t and slug = 'marte';
  update public.partner_offers set active = false where tenant_id = t and partner_id in (select id from public.partners where tenant_id = t and slug = 'marte');
  update public.price_rules set active = false where tenant_id = t and channel in ('marte', 'combo');
  update public.referral_links set active = false where tenant_id = t and code = 'marte';
  update public.discount_rules set active = false where tenant_id = t and channel in ('marte', 'combo');

  -- Logo oficial XGS (arquivo estático do site), se nenhum foi enviado pelo painel
  update public.partners set logo_url = '/brand/partners/xgs-telecom.webp'
  where tenant_id = t and slug = 'xgs' and (logo_url is null or logo_url = '');

  -- Contrato oficial como NOVO rascunho (aprovação bloqueada enquanto houver marcações [PENDENTE])
  if not exists (select 1 from public.contract_templates where tenant_id = t and name = 'Contrato oficial Rastrek — revisão 2026-12') then
    insert into public.contract_templates(tenant_id, name, version, body, status)
    values (t, 'Contrato oficial Rastrek — revisão 2026-12',
      coalesce((select max(version) from public.contract_templates where tenant_id = t), 0) + 1,
      $ctr$Contrato de monitoramento e rastreamento de veículos Rastrek e comodato de equipamentos.

Contrato de Monitoramento e Rastreamento de Veículos

Pelo presente instrumento particular, em que são partes, de um lado RASTREK OESTE, pessoa jurídica de direito privado, inscrita no CNPJ sob nº. 60.164.077/0001-29, sediada à Rua Otávio Mangabeira, 1060, Loja próxima a distribuidora Haus, São Francisco, Ibotirama, BA, doravante denominada CONTRATADA e de outro, CONTRATANTE devidamente qualificado neste contrato, tem entre si, justo e avençado o presente contrato de monitoramento, rastreamento e bloqueio remoto via sistema de localização GPS e comunicação via telefonia celular móvel, bem como o comodato dos equipamentos listados no termo, doravante denominado apenas Rastreamento Veicular, mediante adesão às cláusulas e condições estabelecidas neste Contrato que reger-se-á pelas seguintes cláusulas e condições abaixo descritas:

Dados do Contratante:

Nome: {nome}

Pessoa: {pessoa}

Endereço: {endereco}

{tipoPessoa}: {documento}

Cláusula 1 - DO OBJETO

1.1 – O presente instrumento tem por objeto o monitoramento, rastreamento e bloqueio remoto, quando contratado, via sistema com tecnologia de localização GPS e comunicação via telefonia celular móvel pela CONTRATADA ao CONTRATANTE, na área de cobertura da operadora de telefonia celular definida neste instrumento, além da cessão de direitos ao CONTRATANTE para a utilização do software de Rastreamento Veicular via Internet.

1.2 - Fica convencionado que os serviços de monitoramento, rastreamento e bloqueio veicular serão prestados com a tecnologia GPS e comunicação via telefonia celular móvel.

1.3 – Para realização dos serviços haverá o COMODATO de equipamentos devendo o contratante na oportunidade da contratação disponibilizar o veículo objeto do monitoramento, para instalação de rastreador de propriedade da CONTRATADA entregue ao CONTRATANTE na condição de comodato.

1.4 - O serviço de monitoramento consiste em: atualização do posicional do veículo através de coordenadas de GPS em tempos pré programados identificados através de login e senha disponibilizada ao CONTRATANTE que por esse expediente efetivará o acesso aos posicionais do veículo através do site.

Cláusula 2 - DO SISTEMA DE RASTREAMENTO

2.1 – O sistema permite o monitoramento e rastreamento remoto de um veículo através do envio de dados sistêmicos em períodos programados, com a utilização de telefonia celular móvel, a partir da informação obtida pelo sinal GPS.

2.2 - O CONTRATANTE receberá da CONTRATADA o equipamento contratado, codificado com um número intransferível e em perfeito estado de funcionamento, por ocasião da instalação no veículo a ser indicado neste instrumento.

2.3 - A prestação dos serviços terá início a partir da instalação e ativação do equipamento no veículo a ser monitorado, ficando o CONTRATANTE responsável pelos efeitos do contrato em relação ao veículo descritos neste contrato, ainda que a titularidade esteja em nome de terceiros.

Cláusula 3 - DOS SERVIÇOS E RESPONSABILIDADES

3.1 - Uma vez instalado o equipamento no veículo do CONTRATANTE, a CONTRATADA fica autorizada, de forma expressa e sem ressalvas, a monitorar e rastrear o veículo, para o fim expresso neste contrato.

3.2 - Qualquer intervenção no veículo do CONTRATANTE, uma vez provocada e solicitada, será avaliada pela CONTRATADA para operar o sistema no melhor momento, sem prejuízo de eventual bloqueio automático, quando contratado. Estas intervenções serão aceitas mediante solicitação do CONTRATANTE ou das pessoas autorizadas e determinadas no contrato pelo cliente, ou solicitação através da Central de Operações da CONTRATADA.

3.3 - Nos casos em que a CONTRATANTE venha a operar o sistema por si ou por intermédio de empresa terceirizada, a intervenção ficará a seu critério, bem como as providências e responsabilidades inerentes à operação.

3.4 - O presente instrumento contratual não constitui apólice de seguro, sendo que a prestação dos serviços de rastreamento e monitoramento da CONTRATADA visa minimizar e tentar frustrar a possibilidade de sucesso na ocorrência de roubos e furtos veiculares e não substitui qualquer outro equipamento antifurto instalado no veículo do CONTRATANTE.

3.5 - O CONTRATANTE está ciente de que o equipamento opera por sistema de telefonia celular móvel, estando desta forma sujeito às condições de recepção de sinais da rede de telefonia celular móvel por parte da operadora, o qual pode sofrer interferência que impeça seu funcionamento regular, não se caracterizando desta forma, responsabilidade da CONTRATADA por prejuízos sofridos pelo CONTRATANTE, quando da ocorrência dessas anomalias, durante o curso deste contrato.

3.6 - O CONTRATANTE reconhece que os serviços prestados, rastreamento, bloqueio a CONTRATADA não garantem que o veículo do cliente seja 100% recuperado. Os serviços ora propostos visam dificultar a ação dos infratores e frustrar a tentativa de furto e/ou roubo.

3.7 - O CONTRATANTE reconhece e assume todas as responsabilidades decorrentes de uma ação de intervenção da CONTRATADA nas suas solicitações, com referência ao bloqueio de veículo em movimento, o que levará o respectivo veículo a parar em poucos minutos, podendo sofrer avarias e provocar danos a terceiros, mesmo que o CONTRATANTE ou condutor autorizado não esteja na posse do veículo na hora da intervenção da CONTRATADA.

3.8 – Na hipótese de intervenção do CONTRATANTE ou empresa terceirizada para este fim, o sistema será operado diretamente pelos interessados, sem que a CONTRATADA tenha participação no evento.

3.9 - O CONTRATANTE se compromete e se responsabiliza pelo comunicado aos órgãos competentes do poder público, na eventualidade de roubo e furto, bem como, caso o veículo esteja segurado, comunicar também a empresa seguradora responsável, assumindo também eventuais danos que venham ocorrer em razão do não cumprimento das obrigações aqui estipuladas.

3.10 - O CONTRATANTE não poderá responsabilizar a CONTRATADA por problemas na operação do equipamento, ocorridos por falhas na rede de telecomunicações, em virtude de sombras, indisponibilidade momentânea ou definitiva de sinais, ou ainda impossibilidade de comunicação com o equipamento em áreas sem cobertura, bem como na ocorrência de caso fortuito ou de força maior.

3.11 - As instalações e desinstalações do equipamento pela CONTRATADA serão realizadas observando-se o preço de tabela fornecido pela CONTRATADA.
[PENDENTE – REVISÃO: a campanha vigente oferece instalação inclusa na adesão. Ajustar esta cláusula para não cobrar a instalação inicial (manter a tabela apenas para desinstalação/transferência?).]

3.12 - A CONTRATADA não se responsabiliza pela eventual perda de garantia de fábrica do veículo, em função da instalação do equipamento objeto deste contrato, sendo de total conhecimento do CONTRATANTE que a instalação de tais equipamentos pode ensejar a perda de garantia dos fabricantes.

3.13 – A CONTRATADA está na responsabilidade de auxiliar o CONTRATANTE junto aos órgãos competentes do poder público, na eventualidade de roubo ou furto, através da sua central de monitoramento, não sendo obrigada a acompanhar o CONTRATANTE na busca e apreensão do veículo.

Cláusula 4 - DO PRAZO

4.1 – O presente contrato tem validade de 12 (doze) meses, sendo que, após este período, será automaticamente renovado por iguais períodos e, caso o CONTRATANTE não intencione renovar o contrato, deverá comunicar à CONTRATADA por escrito, com antecedência mínima de 30 (trinta) dias anteriormente ao término deste contrato.
[PENDENTE – REVISÃO: o contrato fixa 12 meses; a plataforma vende prazos de 12 e 24 meses. Sugestão: usar o campo «prazoMeses». Confirmar a regra de renovação automática.]

4.2 - A inadimplência do CONTRATANTE por 10 (dez) dias ensejará na suspensão do funcionamento do sistema de Rastreamento Veicular até a completa regularização da pendência financeira do CONTRATANTE, sem que essa liberalidade represente qualquer novação ou gere direitos às tolerâncias futuras em casos de reincidências. E uma inadimplência por um prazo superior a 45 (quarenta e cinco) dias ensejará na extinção do contrato pela a CONTRATADA.
[PENDENTE – REVISÃO: prazos de inadimplência divergentes entre as cláusulas 4.2 (suspensão em 10 dias, extinção em 45), 5.4 (cancelamento 15 dias após a suspensão), 6.5 e 6.7 (60 dias). Unificar com o jurídico.]

Cláusula 5 - DO PAGAMENTO E CONDIÇÕES DE USO

5.1 - Pela consecução integral deste Contrato, o CONTRATANTE pagará à CONTRATADA os valores descritos no ANEXO I neste instrumento, referente à habilitação, instalação, aquisição do sistema de Rastreamento Veicular, no importe de R$ {valorAdesao} e mensalidades de locação e prestação de serviços de monitoramento de acordo com as condições descritas.
[PENDENTE – REVISÃO: o texto menciona "aquisição do sistema", mas o equipamento é cedido em comodato (cláusulas 1.3 e 6.1). Confirmar a redação.]

5.2 - A primeira parcela de pagamento deverá ser paga por ocasião da instalação, sendo calculada na forma de pro rata die, contado a partir da data de instalação do sistema de Rastreamento Veicular até o dia 30 (trinta) do mês da instalação, sendo os vencimentos das parcelas pactuados no Termo de Adesão respectivo (ANEXO I).
[PENDENTE – REVISÃO: a campanha vigente concede a 1ª mensalidade grátis; o texto prevê cobrança pro rata na instalação. A plataforma gera a 1ª mensalidade como isenta e as demais no dia de vencimento escolhido (campo «dataVencimento»).]

5.3 - O CONTRATANTE fica ciente que o valor de locação e demais serviços serão atualizados monetariamente, a cada 12 (doze) meses a contar do primeiro pagamento, pelo IGPM (Índice Geral de Preços do Mercado).

5.4 – Sem prejuízo do direito de cobrança da multa estabelecida neste contrato, em caso de falta de pagamento pelo CONTRATANTE de qualquer das mensalidades, a CONTRATADA se reserva no direito de suspender temporariamente a prestação dos serviços transcorridos 15 (quinze) dias, desde a suspensão dos serviços sem que o cliente tenha quitado os valores em atraso, a CONTRATADA poderá cancelar os serviços definitivamente, dando por rescindido a contratação dos serviços, por culpa do cliente, e inscrever o nome do contratante perante os serviços de proteção ao crédito e congêneres, incidindo ainda a clausula penal prevista neste contrato.

5.5 - O CONTRATANTE autoriza a CONTRATADA a emitir duplicatas de prestação de serviços para cobrança dos valores decorrentes do presente contrato, podendo proceder ao apontamento desses títulos ao protesto por falta de pagamento, independentemente do aceite, o qual é suprido por esta contratação.

5.6 - Declara o CONTRATANTE ter sido devidamente instruído quanto ao funcionamento do sistema CONTRATADA, referente ao correto funcionamento do equipamento cedido, recebendo neste ato o CONTRATANTE, o seu login e senha para acessar o sistema de monitoramento de Frota, bem como instruções de funcionamento, podendo o CONTRATANTE recorrer à área técnica da CONTRATADA para esclarecimentos de quaisquer dúvidas.

Cláusula 6 - CONDIÇÕES ESPECÍFICAS DE COMODATO E PRESTAÇAO DE SERVIÇOS

6.1 - O CONTRATANTE compromete-se a devolver à CONTRATADA o equipamento cedido na hipótese de rescisão contratual, seja qual for o motivo, independentemente de notificação, estando o mesmo ciente e desde já renunciando a alegação de desconhecimento, sendo que o descumprimento desta obrigação contratual caracterizará o crime de apropriação indébita, previsto no artigo 168 do Código Penal, sem prejuízo de indenização por perdas e danos.

6.2 - Durante a vigência da locação, a CONTRATADA oferece manutenção do módulo principal e periféricos, não estando cobertos defeitos causados por manuseio deficiente, alimentação de energia fora das especificações do fabricante, descarga atmosféricas, armazenagem em condições inadequadas, sobrecarga elétrica aplicada aos equipamentos, ou ainda se forem feitos ajustes e consertos de peças por pessoas não habilitadas e/ou autorizadas para intervir nos equipamentos.

6.3 - O prazo de vigência do comodato será renovado automaticamente a contar da data da instalação do equipamento e, caso o CONTRATANTE não intencione renovar o contrato, deverá comunicar à CONTRATADA por escrito, com antecedência mínima de 30 (trinta) dias anteriormente ao término deste contrato.

6.4 - A impontualidade dos pagamentos implicará multa moratória de 10% (dez por cento) sobre o valor de locação mensal do equipamento em aberto, sem prejuízo de atualização monetária pelo IGPM até a data do efetivo pagamento, além de juros na proporção de 1% ao mês de atraso.
[PENDENTE – REVISÃO: multa de 10%: em relações de consumo (CDC, art. 52, §1º) a multa moratória é limitada a 2%. Revisão jurídica obrigatória.]

6.5 - Caso a inadimplência do CONTRATANTE seja superior a 60 (sessenta) dias, a CONTRATADA poderá dar o contrato por rescindido mediante comunicação por escrito, ocasião em que o CONTRATANTE será notificado pela CONTRATADA para que efetue os pagamentos devidos, incluindo-se as parcelas vincendas até a efetiva devolução do equipamento.

6.6 - Em havendo a extinção deste contrato, o CONTRATANTE obrigasse a disponibilizar o veículo para a desinstalação do equipamento à CONTRATADA até 5 (cinco) dias úteis, seguintes ao término da avença, sendo que após esse prazo o CONTRATANTE ficará sujeito à multa moratória de 20% (vinte por cento) sobre o valor das parcelas vigentes à época do monitoramento, por dia de atraso no cumprimento desta obrigação, ensejando também a reintegração de posse liminar na hipótese de não devolução do equipamento e multa compensatória descrita nas condições gerais do contrato.
[PENDENTE – REVISÃO: multa de 20% por dia de atraso na devolução pode ser considerada abusiva. Revisão jurídica obrigatória.]

6.7 – Passando-se o período de 60 (sessenta) dias, e o CONTRATANTE não quitou as parcelas em atraso e não devolveu o equipamento em comodato, ficará passivo de negativação por parte da CONTRATADA junto aos órgãos de proteção de crédito vigentes.

Cláusula 7 - INSTALAÇÃO - ASSISTÊNCIA TÉCNICA E TRANSFERÊNCIA

7.1 – A instalação e a assistência técnica serão prestadas nos postos de atendimentos técnicos da CONTRATADA.

7.2 - Fica estabelecido que somente os técnicos da CONTRATADA, próprios ou nomeados, terão direito de efetuar qualquer correção/reparos nos equipamentos cedidos em comodato pela CONTRATADA. O cliente, desde já, é responsável pelo equipamento instalado no seu veículo, não permitindo qualquer intervenção técnica no mesmo por pessoas não autorizadas pela CONTRATADA.

7.3 - A instalação e a assistência técnica serão realizadas pela CONTRATADA através de técnicos treinados, qualificados e devidamente identificados, de segunda-feira a sábado, em horário comercial, nos postos de atendimento técnico da CONTRATADA ou em local indicado pela CONTRATADA.
[PENDENTE – REVISÃO: confirmar se a instalação também pode ocorrer no local do cliente (a plataforma agenda o endereço de instalação).]

7.4 - O CONTRATANTE tem todo o direito de transferir o equipamento para outro veículo. Para tanto é necessário entrar em contato com a CONTRATADA, informando os dados do novo veículo a ser instalado aditando assim o contrato originário. A retirada e reinstalação serão efetuadas por técnicos credenciados da CONTRATADA.

Cláusula 8 - DISPOSIÇÕES GERAIS

8.1 – A utilização do Software CONTRATADA através da internet pelo CONTRATANTE somente poderá ser feita através de LOGIN e SENHA específicos que serão de seu conhecimento exclusivo. Compete ao mesmo seu zelo, guarda e atualização da senha de acesso, sendo que a CONTRATADA não se responsabiliza pela utilização deste Login/Senha por terceiros não autorizados no Termo de Adesão.

8.2 – A solicitação via central de qualquer ativação do sistema de Rastreamento Veicular, seja Bloqueio, Desbloqueio ou Rastreamento, somente poderá ser efetuado pelo CONTRATANTE e pessoas indicadas no Termo de Adesão, ficando a CONTRATADA desde já autorizada pelo CONTRATANTE negar-se a atender qualquer pedido de terceiros desconhecidos.

8.3 - O CONTRATANTE expressamente autoriza o necessário, por si e seus nomeados descritos no Termo de Adesão, parte integrante deste instrumento, para o fim de que a CONTRATADA proceda à gravação de todas as comunicações e/ou solicitações do CONTRATANTE, com vistas ao controle das operações e serviços.

8.4 – Haverá a possibilidade de que a CONTRATANTE ou empresa terceirizada por conta de gerenciamento de risco venha a operar diretamente o sistema de rastreamento e bloqueio dos veículos, a partir da cessão de direitos de uso e instalação de software no cliente, que passará a assumir as atividades e responsabilidades decorrentes da operação do sistema.

Parágrafo Único – Fica expressamente esclarecido que a cessão de direitos de uso do software não implica transferência de titularidade sobre o sistema, devendo ser interrompido e devolvido imediatamente em caso de rescisão do contrato.

Parágrafo Primeiro - Fica o CONTRATANTE ciente que o serviço de bloqueio será efetuado sem custo adicional, desde que haja cobertura de comunicação celular móvel no local, ficando excetuada a hipótese na qual a CONTRATANTE ou empresa terceirizada venha a operar diretamente o sistema por conta de gerenciamento de risco.
[PENDENTE – REVISÃO: o texto diz que o bloqueio é sem custo adicional; a comunicação comercial oferece bloqueio somente quando contratado e confirmado tecnicamente. Alinhar. Também: a numeração pula de 8.4 para 8.6 e há "Parágrafo Único" antes de "Parágrafo Primeiro".]

8.6 – Qualquer alteração da legislação tributária ou pacote governamental que implique alteração do equilíbrio econômico do contrato ensejará a renegociação das disposições contratuais afetadas.

8.7 – O não exercício de direitos não implicará para qualquer das partes renúncia ou novação, tampouco aceitação tácita dos atos irregulares ou omitidos pela parte faltante.

8.8 – O CONTRATANTE obriga-se a comunicar a CONTRATADA tudo o que se refira ao funcionamento e as instalações dos equipamentos, bem como quaisquer dúvidas referentes aos pagamentos e vencimentos das mensalidades, cabendo também ao contratante comunicar eventuais mudanças de dados especificados neste instrumento, enquanto isso não aconteça se terá como valido os lançados neste contrato.

8.9 - A eventual anulação de um dos itens do presente instrumento não invalidará as demais regras deste Contrato.

8.10 – A central de monitoramento da CONTRATADA ficará na responsabilidade de avisar o CONTRATANTE caso seja detectado algum defeito no equipamento em comodato, sendo possível a aquisição de material que comprove o contato com o CONTRATANTE. Caso haja alguma eventualidade de roubo ou furto do veículo, ou alguma perda que venha ser de obrigação contratual da CONTRATADA, no período após o aviso de defeito e o CONTRATANTE não se disponibilizou para sanar o problema, será de inteira responsabilidade do CONTRATANTE.

Parágrafo Único – O CONTRATANTE se responsabiliza em manter seus dados cadastrais, que possam por ventura impossibilitar a comunicação entre ambos, atualizados, senão qualquer problema ocasionado no veículo será de responsabilidade do CONTRATANTE.

Cláusula 9 - SERVIÇOS DE ATENDIMENTO AO CLIENTE EM CASO DE ROUBO OU FURTO

9.1 - Os serviços de atendimento ao cliente serão prestados pela CONTRATADA através de seu Call Center informado ao cliente e pelo e-mail: contato@rastrek.com.br
[PENDENTE – REVISÃO: o e-mail do contrato (contato@rastrek.com.br) difere do e-mail comercial informado (rastrekoeste@gmail.com). Confirmar qual usar e informar o telefone do Call Center.]

Cláusula 10 - DA IRRETRATABILIDADE

10.1 - O presente instrumento é celebrado em caráter irrevogável e irretratável, obrigando as partes e sucessores nas obrigações ora pactuadas.
[PENDENTE – REVISÃO: na contratação pela internet o consumidor tem direito de arrependimento em 7 dias (CDC, art. 49). Revisar o caráter "irrevogável e irretratável".]

Cláusula 11 - DO FORO DE ELEIÇÃO

11.1 - Fica eleito o Foro de Foz Do Iguacu - Estado do Paraná, com exclusão de qualquer outro por mais privilegiado que seja, para dirimir dúvidas de interpretação ou execução decorrentes do presente contrato.
E, por estarem justas e contratadas, assinam o presente instrumento em duas vias, na presença de testemunhas, para que surta os regulares efeitos legais.
[PENDENTE – REVISÃO: o foro de Foz do Iguaçu-PR diverge da sede (Ibotirama-BA); em relação de consumo prevalece o domicílio do consumidor. Revisão jurídica obrigatória.]

Conceitos Técnicos:

• Equipamento - É o equipamento eletrônico composto de sistema GPS, processador e modem de comunicação para a prestação de serviço do sistema da CONTRATADA.
• GSM/GPRS - São sistemas de transmissão de dados via telefonia celular que operam nas condições, limitações e ÁREA DE COBERTURA definidas pelas operadoras de telefonia móvel.
• Área de Cobertura - A área de cobertura compreende todas as regiões do país onde estejam disponíveis sinais de GPS e de GPRS sendo que a atualização da área de cobertura fica sob responsabilidade da operadora de telefonia móvel contratada.
• Bloqueio - Comando enviado pela central ou pelo contratante através de login e senha ao EQUIPAMENTO ou disparado automaticamente através de programação que visa impossibilitar o funcionamento do motor do VEÍCULO.
[PENDENTE – REVISÃO: o plano Premium inclui assistência de guincho (até 100 km, motos e carros) e não há cláusula sobre esse benefício. Incluir anexo com as condições oficiais do guincho. Não há cláusula de proteção de dados (LGPD).]

{cidade} - {uf}, {dataExtenso}.

_____________________________________

RASTREK OESTE

_____________________________________

{nome}

Testemunhas

_____________________________________

Nome

_____________________________________

CPF

_____________________________________

Nome

_____________________________________

CPF

Anexo

Termo de Adesão

{nomeUpper}, portador do {tipoPessoa} nº. {documento}, situado no endereço {enderecoUpper}, oficializa junto a Sua Empresa a adesão ao comodato de equipamento rastreador veicular e ao sistema de monitoramento.

Dados Complementares:

Telefone Fixo: {telefone}

Celular: {celular}

E-mail: {email}

OBS.: É de inteira responsabilidade do contratante manter atualizados seus dados cadastrais junto a RASTREK, principalmente dados para contato.

────────────────────────────

Veículos autorizados para Instalação do Equipamento de Rastreamento

{bens}

────────────────────────────

Pessoas autorizadas a utilizarem o Sistema de Monitoramento

Nome: _____________________________

CPF: _____________________________

RG: _______________________________

Telefone: __________________________

Nome: _____________________________

CPF: _____________________________

RG: _______________________________

Telefone: __________________________

────────────────────────────

Dados para geração das cobranças

Data Vencimento: {dataVencimento}

Valor da Adesão: R$ {valorAdesao}

Valor da Mensalidade: R$ {valorMensalidade}

_______________________, ___/___/____

Local e Data

____________________________

Assinatura do Responsável
[PENDENTE – REVISÃO: a contratação na plataforma é por aceite eletrônico (registro de data, IP e versão do texto). Confirmar se as linhas de assinatura e testemunhas permanecem ou se será incluída uma cláusula de aceite eletrônico.]
$ctr$, 'draft');
  end if;
end $upd$;

-- Vencimento das mensalidades no dia escolhido pelo cliente (dados do contrato).
create or replace function public.staff_complete_installation(p_quote uuid, p_vehicles jsonb, p_notes text)
returns void language plpgsql security definer set search_path = public as $$
declare v public.installations; q public.quotes; el jsonb; i int; v_monthly bigint; v_day date := current_date; v_due int; v_date date;
begin
  select * into v from public.installations where quote_id = p_quote for update;
  if not found then raise exception 'Instalação não encontrada'; end if;
  if not (public.has_role(v.tenant_id, '{owner,commercial}') or (v.installer_user_id = auth.uid() and public.has_role(v.tenant_id, '{installer}'))) then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  if v.status = 'done' then raise exception 'Instalação já concluída'; end if;
  select * into q from public.quotes where id = p_quote;
  if q.payment_status <> 'approved' then raise exception 'Pagamento da adesão não aprovado'; end if;

  for el in select * from jsonb_array_elements(coalesce(p_vehicles, '[]'::jsonb)) loop
    if coalesce(trim(el->>'imei'), '') = '' then raise exception 'Informe o IMEI/identificação do equipamento de todos os veículos'; end if;
    update public.vehicles set equipment_imei = el->>'imei', chip_iccid = el->>'iccid', chip_line = el->>'line',
      status = 'active', installed_at = now()
    where id = (el->>'id')::uuid and quote_id = p_quote;
  end loop;
  if exists (select 1 from public.vehicles where quote_id = p_quote and status <> 'active') then
    raise exception 'Todos os veículos do contrato precisam de equipamento registrado';
  end if;

  update public.installations set status = 'done', completed_at = now(), completed_by = auth.uid(),
    notes = coalesce(p_notes, notes) where id = v.id;
  update public.customers set status = 'active' where id = q.customer_id;
  perform set_config('app.bypass', 'on', true);
  update public.quotes set installation_status = 'done', client_status = 'active', pipeline_stage = 'ativo' where id = p_quote;
  perform set_config('app.bypass', 'off', true);

  -- Vencimentos: 1ª mensalidade grátis (rastreamento); demais mensais a partir da instalação
  v_monthly := coalesce(q.monthly_total_cents, 0);
  -- Dia de vencimento escolhido pelo cliente (1–28); sem ele, mantém o aniversário da instalação.
  v_due := nullif(q.contract_data->>'due_day', '')::int;
  if v_due is not null and (v_due < 1 or v_due > 28) then v_due := null; end if;
  insert into public.payments(tenant_id, quote_id, customer_id, kind, installment, amount_cents, due_date, status, notes)
  values (q.tenant_id, q.id, q.customer_id, 'monthly', 1, 0, v_day, 'waived', 'Primeira mensalidade grátis (campanha)')
  on conflict do nothing;
  for i in 2..q.term_months loop
    v_date := case when v_due is null then (v_day + make_interval(months => i - 1))::date
                   else (date_trunc('month', v_day + make_interval(months => i - 1)) + make_interval(days => v_due - 1))::date end;
    insert into public.payments(tenant_id, quote_id, customer_id, kind, installment, amount_cents, due_date, txid)
    values (q.tenant_id, q.id, q.customer_id, 'monthly', i, v_monthly, v_date,
            left(regexp_replace(q.code, '[^A-Za-z0-9]', '', 'g') || 'M' || i, 25))
    on conflict do nothing;
  end loop;
  perform public.log_event(p_quote, 'installation_done', 'Instalação concluída e cliente ativado', null);
end $$;
