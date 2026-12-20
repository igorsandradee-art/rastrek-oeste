# Contrato oficial: divergências para revisão

Fonte: contrato oficial enviado pelo proprietário (sem dados de clientes). Ele foi cadastrado como **novo modelo em rascunho** ("Contrato oficial Rastrek — revisão 2026-12"), com o texto original preservado e os campos dinâmicos `{nome}`, `{documento}`, `{bens}` etc. ligados aos dados da plataforma.

Cada ponto abaixo aparece no texto como `[PENDENTE – REVISÃO: …]`. **Enquanto houver uma marcação, o modelo não pode ser aprovado** e a contratação automática fica bloqueada. Depois da revisão, edite as cláusulas no painel (Contratos → Modelos), apague as marcações e clique em **Aprovar**.

| Cláusula | Divergência | Tipo |
|---|---|---|
| 3.11 | Cobra instalação por tabela; a campanha oferece **instalação inclusa** | Comercial |
| 4.1 | Prazo fixo de 12 meses; a plataforma vende **12 e 24 meses** (use o campo `{prazoMeses}`). Confirmar renovação automática | Comercial |
| 4.2 / 5.4 / 6.5 / 6.7 | Prazos de inadimplência conflitantes (10/45, 15 e 60 dias) | **Jurídico** |
| 5.1 | Fala em "aquisição do sistema", mas o equipamento é comodato | Redação |
| 5.2 | 1ª parcela pro rata na instalação; a campanha dá a **1ª mensalidade grátis** | Comercial |
| 6.4 | Multa de 10% (o CDC, art. 52, §1º, limita a 2% para consumidor) | **Jurídico** |
| 6.6 | Multa de 20% por dia de atraso na devolução | **Jurídico** |
| 7.1 / 7.3 | Instalação "nos postos" da contratada; a plataforma agenda endereço | Operacional |
| 8.4 (Parágrafo Primeiro) | Bloqueio "sem custo adicional" × "bloqueio somente quando contratado e confirmado". Numeração pula 8.5; "Parágrafo Único" antes do "Primeiro" | Comercial/redação |
| 9.1 | E-mail contato@rastrek.com.br × rastrekoeste@gmail.com; telefone do Call Center não informado | Dado |
| 10.1 | "Irrevogável e irretratável" × direito de arrependimento de 7 dias em contratação online (CDC, art. 49) | **Jurídico** |
| 11.1 | Foro de Foz do Iguaçu-PR (sede em Ibotirama-BA; o CDC favorece o domicílio do consumidor) | **Jurídico** |
| Anexos | Sem cláusula sobre o **guincho do Premium** (até 100 km) e sem cláusula de **LGPD** | Comercial/jurídico |
| Assinatura | Linhas de assinatura e testemunhas × aceite eletrônico com registro de data, IP e versão | Jurídico |

## Campos dinâmicos disponíveis
Os metadados do sistema anterior funcionam sem alteração: `{nome}` `{nomeUpper}` `{pessoa}` `{tipoPessoa}` `{documento}` `{endereco}` `{enderecoUpper}` `{cidade}` `{uf}` `{telefone}` `{celular}` `{email}` `{valorAdesao}` `{valorMensalidade}` `{valorTotalMensalidade}` `{dataVencimento}` `{dataExtenso}` `{bens}`. Também foram incluídos `{prazoMeses}` e `{plano}`, além dos campos `{{...}}` da plataforma.

- `{valorMensalidade}` e `{valorTotalMensalidade}` = mensalidade total do contrato (soma dos veículos).
- `{dataVencimento}` = "Todo dia N", com o dia escolhido pelo cliente.
- `{bens}` = total de rastreadores + placa, marca, modelo, plano e valor por veículo.
- O cliente agora informa telefone e celular num único campo; os dois metadados recebem o mesmo número.
