# Rastrek Oeste — Auditoria completa, simplificação e automação
# + Alteração definitiva do modelo de pagamento (adesão independente e cartão parcelado)

Data: 29/12/2026 · Ramo: `claude/tender-johnson-ncrdp2`

**Ambiente:** banco de teste local, recriado do zero antes da rodada final. Empresa de demonstração `auditoria-teste` (marcada como demonstração). Contas fictícias `@example.com`.

**O que não foi tocado:**
- Nada foi publicado.
- O Supabase e o Netlify de produção não foram alterados.
- Nenhuma cobrança, mensagem, boleto ou e-mail real foi feito.
- O Banco Efí não foi integrado.
- A contratação real continua bloqueada.
- O contrato V3 não foi aprovado juridicamente: os PDFs são demonstrações.

> Todos os números abaixo vêm da rodada final automatizada pela interface (navegador real, cliques reais). Os dados brutos estão em `dados/*.json`. Nada foi estimado.

---

## 0. Novo modelo de pagamento (alteração definitiva)

Substitui a regra anterior de cartão recorrente. Tudo abaixo foi feito e testado **somente na empresa de demonstração**, com valores e cartões fictícios.

### 0.1 Como ficou

**Fluxo:** Orçamento → Cadastro → Escolha das formas de pagamento → Conferência e aceite → Pagamento da adesão → Confirmação → Autorização do parcelado (só se escolheu cartão nas mensalidades) → Instalação → Ativação.

| Parte | Formas | Como funciona |
|---|---|---|
| **Adesão** (cobrança independente) | PIX · Boleto bancário · Cartão de crédito à vista | Gerada sozinha após o aceite. A confirmação vem do aviso do banco (servidor), nunca da tela. Pode ser de forma diferente das mensalidades. |
| **Mensalidades no cartão** | Cartão de crédito parcelado | Uma única compra parcelada: **total = mensalidade × (prazo − 1)**. A adesão e a 1ª mensalidade (grátis) ficam fora. Contrato de 24 m = **23x**; de 12 m = **11x**. O limite do cartão é comprometido pelo total e o cliente paga só a parcela mensal na fatura. **Nenhuma cobrança recorrente** é feita depois. |
| **Mensalidades no boleto** | Boleto bancário | Automático, emitido 5 dias antes. **Só aqui o cliente escolhe o dia de vencimento.** |
| **Mensalidades no PIX** | PIX | Automático, no dia da ativação de cada veículo. |

- **Antes de autorizar**, a tela mostra o número de parcelas, o valor de cada uma e o **limite necessário no cartão** (captura `05` na escolha e `09` na autorização).
- **Pré-autorização temporária não é usada** como garantia do contrato: a operação é uma compra parcelada aprovada.
- **Sem limite ou cartão recusado:** o cliente pode tentar outro cartão ou passar as mensalidades para boleto ou PIX na mesma tela (capturas `09b`, `20-limite-insuficiente`). Esse caso fica registrado como **aditivo pendente de revisão jurídica**, porque muda a forma aceita no contrato.
- **Instalação** só é liberada depois de autorizado o parcelado (ou depois da troca para boleto/PIX).
- **Cancelamento de um veículo:** as parcelas futuras daquele veículo deixam de valer e o sistema calcula o **estorno no cartão** (mensalidade do veículo × parcelas restantes). O financeiro processa uma única vez (capturas `70`, `71`). Uma 2ª tentativa é recusada ("Nenhum estorno pendente").
- **Preços:** nenhum preço aprovado mudou. A diferença por forma continua configurável (boleto +R$ 5,00 por veículo, aprovada em 29/12/2026).
- **Cartão:** só token, bandeira e 4 últimos dígitos. Ninguém do painel consegue ler o token (permissão por coluna; teste na seção 6).
- **Duplicidade:** só 1 parcelado ativo por contrato (índice único no banco). Uma 2ª autorização é recusada (409). Um aviso do banco repetido não gera receita em dobro.

### 0.2 Painel financeiro (*Formas de pagamento*)

Separado em: **adesões recebidas**, **mensalidades recebidas** (boleto/PIX e repasse do cartão), **autorizado no cartão** (com o aviso "não é caixa"), **parcelas** (quantidade e valor), **repasse previsto do cartão** (próxima data e valor), **taxas financeiras**, **recebido × a receber**, **receita líquida** e **estornos e cancelamentos**. O valor autorizado **nunca** entra como recebido: entra só o repasse de cada parcela, na data prevista (capturas `70` e `73`).

Na rodada final (posição simulada em 29/04/2027): recebido R$ 4.595,70 · a receber R$ 7.101,60 · autorizado no cartão R$ 7.118,50 (2 contratos, 46 parcelas, **não é caixa**) · repasse previsto R$ 5.008,80 · estornos e cancelamentos R$ 939,60.

### 0.3 ⚠️ Bloqueio para sua decisão: a gratuidade na data da 1ª cobrança

Você pediu: *"Garantir que a gratuidade inicial seja respeitada também na data da primeira cobrança… Se não for tecnicamente possível, apresentar o bloqueio ao proprietário antes de implementar uma alternativa."*

**O problema.** Numa compra parcelada comum, a 1ª parcela cai na **próxima fatura do cartão** depois da autorização (na simulação, cerca de 30 dias). Como a autorização acontece **antes** da instalação, se a instalação atrasar, a 1ª parcela pode cair na fatura **antes de terminar o mês grátis**.
- Exemplo da rodada: autorização em 29/12/2026, 1ª parcela estimada em 28/01/2027, instalação em 31/12/2026, fim do mês grátis em 31/01/2027.
- Em valor, o cliente não paga a mais (são 23 parcelas para 23 mensalidades). Mas **a data** da 1ª parcela não respeita o mês grátis.

**O que resolveria** depende do Banco Efí, e **nada disso foi confirmado**:
1. **Carência na 1ª parcela** (a 1ª parcela só depois de X dias), se o banco oferecer.
2. **Autorizar só na ativação** (depois da instalação). O risco é o cliente não ter limite depois que o técnico já instalou.
3. **Pré-autorização com captura na ativação.** Você proibiu usá-la como garantia permanente, e a validade costuma ser curta: só como ponte de poucos dias, se o banco permitir.

**Nenhuma alternativa foi implementada.** Hoje o sistema mostra ao cliente: *"A data da 1ª parcela na fatura segue as regras do seu cartão"*. 

**Decisão do dono (29/12/2026), registrada e aguardando a etapa de integração bancária:**
1. **Prioridade:** parcelamento integral das mensalidades no cartão **antes da instalação**, com **carência na 1ª parcela**, condicionado à disponibilidade no Banco Efí.
2. **Adesão:** pagamento independente e **obrigatório antes** das demais etapas financeiras (já é assim no sistema).
3. **Gratuidade:** os primeiros 30 dias são gratuitos **a partir da ativação individual de cada veículo** (já é assim nas mensalidades por veículo).
4. **Instalação por cartão:** só depois da adesão confirmada **e** do parcelado autorizado (já é assim; testado).
5. **Se o Efí não permitir carência ou 11x/23x:** **nenhuma alternativa será implementada automaticamente**. Serão apresentadas as possibilidades, taxas, riscos e impactos financeiros para aprovação do dono.
6. **Boleto e PIX** continuam como alternativas.
7. Banco não integrado, nenhuma cobrança real, contratação real bloqueada.

Nada foi alterado no código por esta decisão: o sistema já segue os itens 2, 3, 4, 6 e 7, e os itens 1 e 5 dependem da resposta do banco. O cartão parcelado continua indisponível para a empresa real até lá.

**Ponto de atenção para a resposta do banco (impacto da carência):** o parcelado é **um por contrato**, mas a gratuidade conta **por veículo**. Com vários veículos instalados em datas diferentes, uma única carência só alinha a 1ª parcela com uma das ativações. Se o banco oferecer carência, a opção será apresentada com esta escolha: carência contada a partir da última instalação prevista (nenhum veículo paga antes do fim do seu mês grátis), ou um parcelado por veículo (mais autorizações no cartão do cliente).

**Mensagem do dono para o Banco Efí** (a enviar por ele, pelo canal comercial do banco; nada foi enviado daqui):

> Olá! Estou desenvolvendo um sistema de contratação online de rastreamento veicular para minha empresa, Rastrek Oeste, e pretendo utilizar a API do Banco Efí para automatizar os pagamentos. Trabalhamos com contratos de 12 e 24 meses, adesão paga separadamente e primeira mensalidade gratuita. Preciso esclarecer algumas dúvidas:
> 1. É possível realizar vendas no cartão em 11x e 23x, comprometendo o limite integral do cliente?
> 2. É possível programar a primeira parcela para depois de 30 dias da instalação?
> 3. Quais são as taxas de cartão por quantidade de parcelas?
> 4. O recebimento ocorre integralmente ou mensalmente? Existe antecipação de recebíveis e quais são suas taxas?
> 5. É possível realizar estorno parcial de uma venda parcelada?
> 6. A API permite tokenização segura do cartão?
> 7. A API disponibiliza webhooks para confirmação automática de pagamentos, recusas e estornos?
> 8. É possível automatizar a emissão mensal de boletos e cobranças PIX, incluindo PIX Automático?
> 9. Existe ambiente de homologação gratuito para testar todas essas funcionalidades antes de iniciar operações reais?
>
> Gostaria também de receber a tabela de taxas comerciais, informações sobre eventuais mensalidades e a documentação técnica para integração. Obrigado!

Versão revisada da mensagem, pronta para copiar: `mensagem-banco-efi.md`. Acrescenta o detalhe dos 30 dias **por veículo**, uma venda parcelada por veículo, a parcela mínima, as contestações (chargeback) e a tarifa de cada forma.

Quando as respostas chegarem: preencher *Máximo de parcelas* e taxas em *Formas de pagamento* e seguir para a etapa de integração bancária, que só será feita com autorização do dono.

### 0.4 Capacidades do Banco Efí pendentes de confirmação (nada foi presumido)

| Capacidade | Situação |
|---|---|
| Parcelamento em 11x (contrato de 12 m) e 23x (contrato de 24 m) | **não confirmado** |
| Máximo de parcelas aceito | **não confirmado**. Campo "Máximo de parcelas" no painel. Se ficar abaixo do necessário, o cartão fica indisponível para aquele prazo (testado: máximo 12 bloqueia o de 24 m). |
| Carência na 1ª parcela | **não confirmado** (ver 0.3) |
| Autorização prolongada / pré-autorização | **não utilizada** |
| Taxas do parcelado, prazo de repasse, parcela mínima | **não confirmados**. Taxas em R$ 0; repasse estimado parcela a parcela. |
| Estorno parcial de compra parcelada | **não confirmado**. Na simulação, o estorno parcial reduz as últimas parcelas. |

Enquanto o banco real não estiver confirmado, **o cartão parcelado aparece como indisponível para a empresa real** ("Parcelamento ainda não confirmado com o banco") e o cliente vê boleto e PIX nas mensalidades. A contratação real continua bloqueada.

### 0.5 Simulações do novo modelo pela interface

| Cenário | Adesão | Mensalidades | Prazo | Resultado |
|---|---|---|---|---|
| PF carro + moto, planos mistos | **Cartão à vista** (1 recusa, depois aprovado) | Cartão parcelado | 24 m | Na tela: 23x R$ 115,80, limite R$ 2.663,40. Outro cartão **sem limite** → recusado com orientação; cartão **recusado** → recusado; **mesmo cartão da adesão** → autorizado em 0,17 s. Depois, cancelamento da moto → estorno de R$ 871,70 (23 × R$ 37,90) processado 1 vez. |
| PF caminhonete | **Boleto** | Boleto (dia 15) | **12 m** | Dia de vencimento pedido; boleto da adesão em PDF; baixa pelo aviso do banco em 0,7 s. |
| PF moto Premium | **PIX** | Cartão parcelado → **sem limite** → trocou para **PIX** | 24 m | Limite insuficiente para R$ 1.561,70; a troca para PIX liberou a instalação. O aditivo ficou registrado para revisão jurídica. |
| PF 3 veículos, planos mistos | **Boleto** | Cartão parcelado | 24 m | 23x R$ 193,70 = R$ 4.455,10 autorizados. Instalações em **datas diferentes** por veículo. |
| PJ frota 15 caminhões | **PIX** | Boleto (dia 10) | 24 m | Aprovação comercial antes do contrato; adesão R$ 2.248,50 por PIX. |

O contrato de **12 m no cartão (11x)** e as regras de máximo de parcelas, parcela mínima, duplicidade, estorno único e repasse foram cobertos nos **testes automatizados** (seção 13). Pela interface, o 12 m foi feito no boleto.

**Rotina de cobrança com o tempo passando:** 7 datas simuladas entre 24/01 e 29/04/2027. Em todas: *"Cartão: parcelado, nada a cobrar"*. **0 cobranças** no cartão; 92 parcelas marcadas "No parcelado do cartão". Boletos e PIX seguiram automáticos, com baixa, duplicidade, estorno e régua de inadimplência (seção 5).

---

## 1. Resumo

| Área | Resultado |
|---|---|
| Jornada do cliente (cartão, boleto, PIX, multiveículo misto, frota PJ) | **Aprovada pela interface**, sem erros na página, do simulador à confirmação do pagamento e ao encaminhamento para instalação |
| Painel por perfil (dono, comercial, financeiro, instalador) | **Aprovado**: cada perfil só vê e só faz o que pode; telas fora do perfil mostram "Área não disponível para o seu perfil" |
| Permissões no servidor (API + banco com RLS) | **Aprovadas**: matriz na seção 6 |
| Novo modelo de pagamento (adesão independente + cartão parcelado) | **Aprovado na simulação** (seção 0). **Bloqueio para sua decisão:** data da 1ª parcela × mês grátis (0.3). Capacidades do Efí pendentes (0.4). |
| Cobrança automática com o tempo simulado | **Aprovada**: boleto/PIX automáticos; nenhuma cobrança recorrente no cartão |
| Testes automatizados | Banco: OK · Vitest: **134/134** · e2e: **27/27** · TypeScript: sem erros · Build: OK |
| Lint | **Não configurado** no projeto (sem ESLint instalado): não executado |

## 2. O que mudou (simplificação e automação)

**Cliente**
- **Dia de vencimento só no boleto.**
  - No cartão e no PIX o vencimento é automático, no dia da ativação de cada veículo.
  - Opcionalmente pode ser um dia fixo, configurável em *Formas de pagamento*.
  - Isso economiza 1 escolha por contratação no cartão e no PIX.
- **PIX automático.**
  - Após o aceite, a cobrança da adesão é gerada sozinha (QR Code + Copia e Cola).
  - A confirmação chega pelo aviso do banco, e a página avança sozinha.
  - Quando a cobrança vem do banco, a página não pede mais comprovante. Enquanto o banco não estiver integrado, continua o modo atual com comprovante.
  - Não é débito automático, e o texto diz isso.
- **Boleto automático.**
  - Após o aceite, a adesão gera boleto com PDF, código de barras e linha digitável.
  - As mensalidades seguintes saem 5 dias antes de cada vencimento.
  - A 2ª via fica no link da proposta.
- **Cartão:** substituído pelo modelo da seção 0 (adesão à vista + mensalidades em compra parcelada). A recorrência no cartão, a troca de cartão e as novas tentativas foram desativadas.
- **"Minhas cobranças"** reúne próxima cobrança, pagas, pendentes, em atraso, 2ª via, PIX e comprovantes.
- **Troca de forma de pagamento** só é permitida quando o valor não muda. Se mudar, o sistema orienta: "Fale com a equipe".
- **Contrato:** quando o modelo não traz os campos de pagamento, entra automaticamente o anexo "Forma de pagamento escolhida", com forma, adesão, mensalidade, vencimento e condições.

**Painel (centrado em "Novo cliente" e na ficha do cliente)**
- **Ficha do cliente com abas:** Resumo, Contratos, Veículos, Financeiro e Histórico. Pela ficha dá para:
  - editar o cadastro e adicionar veículos a cliente existente (abre o *Novo cliente* já preenchido);
  - ativar o veículo escolhendo rastreador e chip do estoque;
  - cancelar o serviço (só cancela mensalidades futuras em aberto) e registrar a devolução do equipamento em comodato;
  - simular pagamento (somente na empresa de demonstração).
- **Proteção de rota por perfil**, além do menu: comercial não vê mais Pagamentos nem Relatórios.
- **Formas de pagamento:**
  - vencimento do cartão e do PIX e prazos de suspensão e rescisão;
  - aba "Boletos e PIX em aberto";
  - a rotina do dia informa os PIX gerados e os avisos de inadimplência.
- **Agenda do instalador:** passou a mostrar **nome, telefone e código** do cliente. Antes mostrava só o endereço.
  - Os dados vêm de uma função restrita, que devolve somente as instalações atribuídas a ele, sem acesso ao cadastro completo.

**Servidor e banco** (migração `20261230000100`, **ainda não aplicada em produção**)
- **Aviso do banco autenticado:**
  - assinatura HMAC-SHA256 com comparação em tempo constante;
  - evento repetido é ignorado; valor divergente gera alerta;
  - pagamento duplicado é registrado como duplicidade; estorno é tratado.
- **Régua de inadimplência pela minuta (cláusula 6):**
  - aviso no dia seguinte ao vencimento, suspensão possível após 15 dias e rescisão possível após 60;
  - cada etapa acontece uma vez só;
  - **nunca bloqueia o veículo**, conforme a cláusula 6.5.
- **Cartão:** guardamos só o token, a bandeira e os 4 últimos dígitos. **Número completo e CVV não são armazenados.**
- **Confirmação de pagamento** só pelo servidor (aviso do banco ou simulação da empresa de demonstração), nunca pela tela do cliente.

## 3. Jornadas do cliente pela interface

Passos: veículos, planos, prazo, orçamento, cadastro, forma de pagamento, conferência pré-contratual, contrato V3 (demonstração), aceite, pagamento da adesão, confirmação, instalação, ativação e mensalidades.

| Cenário | Veículos | Adesão | Mensalidades | Dia de vencimento pedido? | Confirmação da adesão | Cliques |
|---|---|---|---|---|---|---|
| PF planos mistos, 24 m | Fiat Argo 2026 Premium + Honda CG 160 2015 Essencial | R$ 289,80 · cartão à vista | cartão parcelado 23x | Não | 1,9 s (inclui 1 recusa) | 70 (inclui sem limite e recusa no parcelado) |
| PF, **12 m** | Toyota Hilux 2020 Essencial | R$ 149,90 · boleto | boleto | **Sim** (dia 15) | 0,7 s após o aviso do banco | 41 |
| PF, 24 m | Honda CG 160 2022 Premium | R$ 149,90 · PIX | cartão sem limite → PIX | Não | 2,3 s (página avança sozinha) | 47 |
| PF multiveículo, planos mistos, 24 m | VW Gol 2024 + Toyota Hilux 2021 + Honda CG 160 2019 | R$ 459,70 · boleto | cartão parcelado 23x | Não | 0,7 s | 65 |
| PJ frota 15 caminhões Volvo FH 2019, 24 m | 15 veículos | R$ 2.248,50 · PIX | boleto | Sim (dia 10) | 2,8 s, depois da aprovação comercial | 25 (depois da aprovação) |

**Na mesma rodada também funcionou:**
- escolha de marca, modelo e ano;
- compartilhamento por WhatsApp (link capturado, nada enviado);
- recusa do cartão na adesão e nova tentativa;
- limite insuficiente e recusa no parcelado, com troca de cartão ou para PIX;
- frota aguardando aprovação comercial antes do contrato.

**Tempos medidos (cartão):** carregar o simulador 0,69 s · gerar a proposta 0,10 s · cadastro até o contrato 0,86 s · aceite 0,84 s · confirmação da adesão no cartão 1,90 s · autorização do parcelado 0,17 s.

Capturas `01`–`10` (cartão), `10-*` (boleto), `20-*` (PIX), `25-*` (multiveículo) e `30-*` (frota).

## 4. Painel por perfil (interface)

- **Dono:**
  - aprovou a frota e agendou 4 instalações com o instalador (21 cliques);
  - na ficha: cancelou o serviço da moto da cliente do cartão e registrou a devolução do equipamento;
  - abriu "Adicionar veículos" para o cliente existente (11 cliques).
  - Capturas `40`, `41` e `80`–`87`.
- **Comercial:**
  - fez *Novo cliente* do zero até "Contrato gerado — aguardando aceite do cliente" em **21 cliques / 11,9 s**, com o link de WhatsApp pronto;
  - o PIX não pede dia de vencimento e o boleto pede;
  - Formas de pagamento, Pagamentos, Preços e Usuários estão bloqueados.
  - Capturas `50`–`53`.
- **Instalador:**
  - com o checklist, IMEI e ICCID do estoque, concluiu e ativou **4 de 4** instalações (7 veículos) em 46 cliques;
  - Clientes, Orçamentos, Preços, Usuários e Formas de pagamento estão bloqueados.
  - Capturas `60`–`63`.
- **Financeiro:**
  - fez a simulação de cobrança com o tempo passando (seção 5);
  - processou o estorno parcial do parcelado depois do cancelamento da moto; a repetição foi recusada;
  - Novo cliente, Usuários e Promoções estão bloqueados.
  - Capturas `70`–`73`.

## 5. Simulações financeiras (datas simuladas, sem mudar o relógio)

Na tela, o financeiro escolhe a data e clica em "Executar cobrança do dia". Datas usadas: 24/01, 29/01, 18/02, 23/02, 01/03, 15/03 e 29/04/2027.

- **1ª mensalidade grátis por veículo:** a parcela 1 de cada veículo aparece como "isenta". As cobranças começam no mês seguinte à ativação.
- **Cartão parcelado:** nenhuma cobrança feita pela rotina (0 tentativas). As 92 mensalidades dos 2 contratos no cartão ficaram "No parcelado do cartão". O dinheiro entra pelo repasse previsto de cada parcela.
- **PIX e boleto:**
  - gerados 5 dias antes do vencimento;
  - baixa automática pelo aviso do banco assinado;
  - o mês 2 foi pago; os meses 3 e 4 não pagos seguiram a régua: aviso, suspensão (15 dias) e rescisão (60 dias), sem repetir etapa e **sem bloquear veículo** (0 veículos bloqueados).
- **Duplicidade:** um 2º aviso de pagamento para a mesma cobrança foi registrado como `duplicate_payment`, sem receita em dobro.
- **Estorno:** registrado como `refunded`.
- **Segurança do aviso do banco:** assinatura inválida recusada (**401**); evento repetido é ignorado (teste automatizado).
- **Indicadores:**
  - O *Início* separa **Receita no período** (recebida) de **Recorrente** (prevista). Na rodada final: R$ 3.297,80 recebidos · R$ 437,30/mês recorrente.
  - Também mostra 4 clientes e 7 veículos ativos, despesas estimadas R$ 162,30, lucro estimado R$ 275,00 e pendências de instalação e cadastro.
  - Atenção: o *Início* usa a **data real**, então as parcelas vencidas nas datas simuladas de 2027 não aparecem lá como atraso. Isso está correto. Em *Formas de pagamento*, a posição e a aba "Vencidos" seguem a data escolhida na simulação (corrigido nesta rodada; antes a aba usava a data real).

## 6. Permissões no servidor (sem a interface)

| Ação | Dono | Comercial | Financeiro | Instalador |
|---|---|---|---|---|
| Rodar a cobrança (API) | permitido | **403** | permitido | **403** |
| Simular baixa de boleto (API) | permitido¹ | **403** | permitido¹ | **403** |
| Convidar usuário (API) | ² | **403** | **403** | **403** |
| Ver custos e margens | 6 linhas | **0 linhas** | 6 linhas | **0 linhas** |
| Ver clientes / pagamentos | sim | sim | sim | **0 linhas** |
| Alterar a tabela de preços | alterou | **nada alterado** (RLS) | **nada alterado** | **nada alterado** |
| Cancelar o serviço de um veículo | (teste automatizado) | permitido | **negado** | **negado** |
| Estornar parcelado no cartão (API) | permitido³ | **403** | permitido³ | **403** |
| Ver parcelados no cartão | sim | **0 linhas** | sim | **0 linhas** |
| Ler o token do cartão | **negado** | **negado** | **negado** | **negado** |
| Sem login: ler pagamentos | — | — | — | **403** |

¹ Respondeu 409 "Cobrança não está em aberto" porque o identificador usado era fictício. A permissão passou.
³ Respondeu 409 "Parcelamento sem estorno disponível" porque o identificador era fictício. A permissão passou.
² Deu 500 só neste ambiente local: o emulador não tem o serviço de convite do Supabase. Não foi testado, porque em produção enviaria um e-mail real.

Observação, já existente antes desta auditoria e de baixa gravidade: "agendar instalação" responde "pagamento ainda não aprovado" **antes** de checar o perfil. Não permite nada, mas revela que a proposta ainda não foi paga. A correção exige uma nova migração; fica como pendência.

## 7. Cenários comerciais (mesmo cálculo do simulador, tabela real copiada para a empresa de demonstração)

Valores por mês. Boleto = cartão/PIX + R$ 5,00 por veículo (regra **aprovada pelo dono em 29/12/2026**).

| Cenário | Prazo | Essencial: adesão · cartão/PIX · boleto | Premium: adesão · cartão/PIX · boleto |
|---|---|---|---|
| Moto 2015 PF | 12 / 24 | 129,90 · 44,90 / 37,90 · 49,90 / 42,90 | 149,90 · 69,90 / 62,90 · 74,90 / 67,90 |
| Carro 2026 PF | 12 / 24 | 139,90 · 59,90 / 52,90 · 64,90 / 57,90 | 159,90 · 84,90 / 77,90 · 89,90 / 82,90 |
| Caminhonete 2021 PF | 12 / 24 | 149,90 · 59,90 / 52,90 · 64,90 / 57,90 | 169,90 · 84,90 / 77,90 · 89,90 / 82,90 |
| SUV 2014 PF | 12 / 24 | 149,90 · 54,90 / 47,90 · 59,90 / 52,90 | 169,90 · 79,90 / 72,90 · 84,90 / 77,90 |
| Caminhão 2018 PJ | 12 / 24 | 199,90 · 150,00 / 139,90 · 155,00 / 144,90 | indisponível (Premium não oferecido para caminhão) |
| Carro 2019 + moto 2023 PF | 12 / 24 | 269,80 · 99,80 / 85,80 · 109,80 / 95,80 | 309,80 · 149,80 / 135,80 · 159,80 / 145,80 |
| Frota 15 caminhões 2019 PJ | 12 / 24 | 2.248,50 · 1.228,50 / 1.138,50 · 1.303,50 / 1.213,50 | indisponível |
| Frota 300 veículos (200 carros, 80 motos, 20 caminhões) PJ | 12 / 24 | **sob consulta** (sistema encaminha para proposta personalizada) | sob consulta |

- **Margens:** a margem da frota de 15 caminhões em 24 meses é 65,18%. As margens aparecem só no painel do dono e do financeiro.
- **Taxas:** as taxas financeiras estão em R$ 0 até o banco ser contratado.

## 8. Regras de apresentação comercial (verificadas na tela)

| Regra | Simulador | Proposta |
|---|---|---|
| Total acumulado do contrato | não aparece | não aparece |
| Acréscimo por ano do veículo detalhado | não aparece | não aparece |
| Custos e margens | não aparecem | não aparecem |
| 1º mês grátis | (1ª tela do simulador) | aparece |

O preço final de cada forma de pagamento aparece na escolha da forma. O total do contrato continua no painel, na conferência pré-contratual e no contrato.

## 9. Documentos de demonstração (marcados "DEMONSTRAÇÃO — SEM VALIDADE CONTRATUAL")

| Arquivo | Páginas | Conteúdo conferido |
|---|---|---|
| `contrato-01-PF-adesao-cartao-avista-mensal-cartao-parcelado-24m.pdf` | 5 | "Adesão: Cartão de crédito à vista. Mensalidades: Cartão de crédito parcelado" · "Parcelamento no cartão: 23x de R$ 115,80 — valor total autorizado no cartão R$ 2.663,40" |
| `contrato-02-PF-adesao-boleto-mensal-boleto-12m.pdf` | 5 | adesão e mensalidades no boleto, 12 m, todo dia 15 |
| `contrato-03-PF-adesao-pix-cartao-sem-limite-trocou-para-pix.pdf` | 5 | contrato aceito com adesão PIX e cartão parcelado 23x de R$ 67,90. A troca posterior para PIX **não altera o contrato aceito**: fica registrada como aditivo pendente de revisão jurídica. |
| `contrato-04-PF-multiplos-veiculos-planos-mistos.pdf` | 5 | 3 veículos, planos mistos, adesão boleto, parcelado 23x de R$ 193,70 |
| `contrato-05-PJ-frota-15-caminhoes.pdf` | 6 | PJ, 15 caminhões, adesão PIX, mensalidades no boleto |
| `boleto-adesao-*.pdf` | 1 | código de barras, linha digitável, faixa "NÃO PAGUE" |
| `comprovante-adesao-*.pdf` | 1 | comprovantes fictícios |

- Nenhum campo ficou sem preencher (`{{…}}`: 0).
- Os pontos da minuta que aguardam revisão jurídica aparecem como "[DEMONSTRAÇÃO] Ponto da minuta aguardando revisão jurídica", sem cláusulas inventadas.

## 10. Erros encontrados e corrigidos nesta auditoria

0. **Nesta alteração do modelo:**
   - a confirmação da adesão no cartão ativava a assinatura das mensalidades: agora só mensalidades mexem na assinatura;
   - a aba "Vencidos" usava a data real em vez da data simulada;
   - o emulador local lia todas as colunas da tabela (o token do cartão ficava bloqueado até para quem pode ver o parcelado): agora lê só as colunas pedidas, como o Supabase real.
1. **Troca de cartão depois de 3 recusas** (modelo antigo, corrigido na rodada anterior): deixou de existir, porque não há mais cobrança recorrente no cartão.
2. **A agenda do instalador não mostrava quem atender** (só o endereço).
   - Agora mostra nome, telefone e código, por uma função restrita.
3. **Veículo com serviço cancelado aparecia de novo na tela de instalação.**
   - Agora fica fora da tela.
4. **Selo de inadimplência continuava em parcela já paga**, na ficha do cliente.
   - Agora aparece só nas parcelas em aberto.
5. **Correções anteriores desta mesma auditoria:**
   - vencimento pedido no cartão e no PIX;
   - comprovante manual no PIX;
   - menu do comercial com Pagamentos e Relatórios;
   - falta de proteção de rota por perfil;
   - linha "Premium indisponível" confusa no orçamento.

## 11. Antes × depois (cliques)

- **Não foi medido** com a versão anterior rodando lado a lado: não invento números.
- **Removido por contratação:**
  - 1 escolha de dia de vencimento no cartão e no PIX;
  - no PIX, o envio de comprovante (abrir arquivo + enviar) e a conferência manual pela equipe, substituídos pela baixa automática.
- **Painel:**
  - cancelar serviço, registrar devolução, ativar veículo, adicionar veículos e editar cadastro agora ficam na ficha do cliente, sem trocar de tela;
  - medido depois: 11 cliques para percorrer a ficha inteira com essas ações.

## 12. Segurança

- Webhook assinado (HMAC-SHA256); sem segredo configurado, a rota fica fechada (503); o Efí responde 503 até ser integrado.
- Pagamento de demonstração só confirma na empresa de demonstração; fora dela, **403/503**.
- Contratação real continua bloqueada (`BLOCK_CONTRACTING` bloqueado por padrão).
- Varredura do código alterado: nenhuma senha, chave ou token gravado.
- Cartão: só token, bandeira e 4 últimos dígitos.
- `npm audit`: **2 alertas em dependências** (react-router: 1 alto, 1 moderado). A correção exige atualização com mudança de versão, que não foi feita para não quebrar o site. Fica como pendência.

## 13. O que foi testado e como

| Tipo | Itens |
|---|---|
| **Pela interface (navegador)** | 5 jornadas do cliente (adesão por PIX, boleto e cartão; parcelado autorizado, sem limite, recusado; troca para PIX; 12 e 24 m; múltiplos veículos); 4 perfis do painel; cobrança com tempo simulado; cancelamento com estorno do parcelado; devolução; adicionar veículos; regras de apresentação |
| **Por código (testes automatizados)** | 134 testes Vitest (novos: cálculo do parcelado 11x/23x, máximo de parcelas, parcela mínima, repasse, cartão sem limite; e2e: adesão separada, empresa real sem parcelado, recusa, sem limite, duplicidade 409, índice único, 0 cobranças no cartão, estorno único, troca para PIX/boleto, máximo 12 bloqueia 24 m) (inclui 27 e2e de ponta a ponta com API e banco) + testes de banco com RLS; permissões no servidor; cenários comerciais pela API |
| **Não testado** | Convite de usuário (enviaria e-mail real); Banco Efí (não integrado, por decisão); publicação no Netlify (bloqueado); lint (não configurado); celular real (só telas de computador nesta rodada) |

## 14. Pendências e bloqueios

0. **Aguardando a resposta do Banco Efí** à mensagem da seção 0.3 (decisão do dono em 29/12/2026: parcelado integral antes da instalação, com carência na 1ª parcela; sem alternativa automática se o banco não permitir).
0b. **Revisão jurídica:** a cláusula de parcelamento no cartão (anexo) e o aditivo de troca de forma depois do aceite.
1. **Migração `20261230000100` não aplicada em produção.** Precisa da sua autorização, junto com a publicação.
2. **Netlify bloqueado:** nada publicado.
3. **Contrato V3:** precisa de revisão jurídica e do campo de forma de pagamento no modelo oficial. Até lá, entra o anexo automático.
4. **Regra de +R$ 5,00 no boleto:** aprovada pelo dono em 29/12/2026. Fica registrada na migração `20261230000100` e passa a valer em produção quando a migração for aplicada.
5. **Login da equipe:** em produção, o painel continua só para o dono até você autorizar (`VITE_STAFF_LOGIN`).
6. **Banco Efí:** taxas em R$ 0 e cobranças reais desligadas até a integração.
7. **Atualizar react-router** (alerta de segurança): fazer com teste completo.
8. **Ordem das checagens em "agendar instalação":** nova migração (seção 6).
9. **Sobras de testes antigos na empresa de demonstração de produção:** 2 orçamentos "TESTE VISUAL Guincho" e 1 comprovante fictício.
10. **Pontos de uso anotados, não alterados:**
    - na proposta, o botão "WhatsApp" abre conversa com a empresa (compartilhar é "Compartilhar proposta");
    - frotas feitas pelo simulador ficam como PF até o cadastro.
