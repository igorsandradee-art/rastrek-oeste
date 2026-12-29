# Rastrek Oeste — Auditoria completa, simplificação e automação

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

## 1. Resumo

| Área | Resultado |
|---|---|
| Jornada do cliente (cartão, boleto, PIX, multiveículo misto, frota PJ) | **Aprovada pela interface**, sem erros na página, do simulador à confirmação do pagamento e ao encaminhamento para instalação |
| Painel por perfil (dono, comercial, financeiro, instalador) | **Aprovado**: cada perfil só vê e só faz o que pode; telas fora do perfil mostram "Área não disponível para o seu perfil" |
| Permissões no servidor (API + banco com RLS) | **Aprovadas**: matriz na seção 6 |
| Cobrança automática com o tempo simulado | **Aprovada**, após 1 falha encontrada e corrigida (troca de cartão depois de 3 recusas) |
| Testes automatizados | Banco: OK · Vitest: **133/133** · e2e: **27/27** · TypeScript: sem erros · Build: OK |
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
- **Cartão.**
  - A adesão é cobrada na hora e a 1ª mensalidade é grátis.
  - Nada do valor do contrato é comprometido antecipadamente.
  - O cliente pode trocar o cartão e cancelar a recorrência (passa para PIX) na própria página.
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

| Cenário | Veículos | Adesão | Dia de vencimento pedido? | Confirmação | Cliques |
|---|---|---|---|---|---|
| PF cartão, planos mistos, 24 m | Fiat Argo 2026 Premium + Honda CG 160 2015 Essencial | R$ 289,80 | Não | 1,9 s (inclui 1 recusa e nova tentativa) | 57 |
| PF boleto, 24 m (padrão da tela; o roteiro previa 12 m, que foi coberto na seção 7) | Toyota Hilux 2020 Essencial | R$ 149,90 | **Sim** (dia 15) | 0,7 s após o aviso do banco | 39 |
| PF PIX, 24 m | Honda CG 160 2022 Premium | R$ 149,90 | Não | 2,8 s (página avança sozinha) | 39 |
| PF multiveículo, planos mistos, PIX | VW Gol 2024 + Toyota Hilux 2021 + Honda CG 160 2019 | R$ 459,70 | Não | 2,3 s | 58 |
| PJ frota 15 caminhões Volvo FH 2019, boleto | 15 veículos | R$ 2.248,50 | Sim (dia 10) | 0,7 s, depois da aprovação comercial | 25 (depois da aprovação) |

**Na mesma rodada também funcionou:**
- escolha de marca, modelo e ano;
- compartilhamento por WhatsApp (link capturado, nada enviado);
- recusa do cartão e nova tentativa;
- frota aguardando aprovação comercial antes do contrato.

**Tempos medidos (cartão):** carregar o simulador 0,73 s · gerar a proposta 0,10 s · cadastro até o contrato 0,84 s · aceite 1,74 s · confirmação do cartão 1,89 s.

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
  - Novo cliente, Usuários e Promoções estão bloqueados.
  - Capturas `70`–`73`.

## 5. Simulações financeiras (datas simuladas, sem mudar o relógio)

Na tela, o financeiro escolhe a data e clica em "Executar cobrança do dia". Datas usadas: 24/01, 29/01, 23/02, 28/02, 01/03, 03/03, 06/03, 15/03 e 29/04/2027.

- **1ª mensalidade grátis por veículo:** a parcela 1 de cada veículo aparece como "isenta". As cobranças começam no mês seguinte à ativação.
- **Cartão:**
  - mês 2 aprovado;
  - no mês 3 a cliente trocou para um cartão que recusa: 3 tentativas com 3 dias de intervalo, depois a assinatura ficou "em atraso" e o cliente e a equipe foram avisados;
  - a cliente trocou o cartão de novo, e **a parcela em atraso foi aprovada na rotina seguinte**.
- **PIX e boleto:**
  - gerados 5 dias antes do vencimento;
  - baixa automática pelo aviso do banco assinado;
  - parcelas não pagas seguiram a régua: aviso, suspensão (15 dias) e rescisão (60 dias), 13 marcações, sem repetir etapa e **sem bloquear veículo**.
- **Duplicidade:** um 2º aviso de pagamento para a mesma cobrança foi registrado como `duplicate_payment`, sem receita em dobro.
- **Estorno:** registrado como `refunded`.
- **Segurança do aviso do banco:** assinatura inválida recusada (**401**); evento repetido é ignorado (teste automatizado).
- **Indicadores:**
  - O *Início* separa **Receita no período** (recebida) de **Recorrente** (prevista). Na rodada final: R$ 3.984,70 recebidos · R$ 430,30/mês recorrente.
  - Também mostra 4 clientes e 7 veículos ativos, despesas estimadas R$ 162,30, lucro estimado R$ 268,00 e pendências de instalação e cadastro.
  - Atenção: os indicadores do mês usam a **data real**. As parcelas vencidas nas datas simuladas de 2027 não aparecem como atraso no painel de hoje. Isso está correto, não é falha.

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
| Sem login: ler pagamentos | — | — | — | **403** |

¹ Respondeu 409 "Cobrança não está em aberto" porque o identificador usado era fictício. A permissão passou.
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
| `contrato-01-PF-cartao-planos-mistos.pdf` | 5 | anexo de pagamento: cartão, vencimento no dia da ativação |
| `contrato-02-PF-boleto.pdf` | 5 | boleto, adesão R$ 149,90, mensalidade R$ 52,90, todo dia 15 |
| `contrato-03-PF-pix.pdf` | 5 | PIX, adesão R$ 149,90, mensalidade R$ 67,90, dia da ativação |
| `contrato-04-PF-multiplos-veiculos-planos-mistos.pdf` | 5 | 3 veículos, planos mistos, PIX |
| `contrato-05-PJ-frota-15-caminhoes.pdf` | 6 | PJ, 15 caminhões, boleto |
| `boleto-adesao-*.pdf` | 1 | código de barras, linha digitável, faixa "NÃO PAGUE" |
| `comprovante-adesao-*.pdf` | 1 | comprovantes fictícios |

- Nenhum campo ficou sem preencher (`{{…}}`: 0).
- Os pontos da minuta que aguardam revisão jurídica aparecem como "[DEMONSTRAÇÃO] Ponto da minuta aguardando revisão jurídica", sem cláusulas inventadas.

## 10. Erros encontrados e corrigidos nesta auditoria

1. **Troca de cartão depois de 3 recusas não voltava a cobrar a parcela em atraso.**
   - Agora o cartão novo devolve o ciclo completo de tentativas.
   - Confirmado na interface e com teste automatizado novo.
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
| **Pela interface (navegador)** | 5 jornadas do cliente; 4 perfis do painel; cobrança com tempo simulado; troca de cartão; cancelamento e devolução; adicionar veículos; regras de apresentação |
| **Por código (testes automatizados)** | 133 testes Vitest (inclui 27 e2e de ponta a ponta com API e banco) + testes de banco com RLS; permissões no servidor; cenários comerciais pela API |
| **Não testado** | Convite de usuário (enviaria e-mail real); Banco Efí (não integrado, por decisão); publicação no Netlify (bloqueado); lint (não configurado); celular real (só telas de computador nesta rodada) |

## 14. Pendências e bloqueios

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
