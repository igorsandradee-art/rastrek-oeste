# RASTREK OESTE — Reestruturação da experiência do cliente e do administrador

Data: 24/12/2026 · Branch `claude/tender-johnson-ncrdp2` · Commits `9c65e2f` e `588ac33`

## 1. O que mudou

**Painel**
- Menu em 6 grupos que abrem e fecham: Início · Clientes e veículos · Orçamentos e contratos · Financeiro · Operacional · Configurações.
- O grupo da tela atual abre sozinho.
- Botão "Novo cliente" fixo no topo.

**Início**
- 4 ações rápidas, conforme a função do usuário: Novo cliente · Novo orçamento · Gerar contrato · Registrar pagamento.
- Resumo com 6 números:
  - clientes ativos;
  - veículos ativos;
  - receita;
  - inadimplência;
  - despesas/mês;
  - lucro mensal.
  - Despesas e lucro aparecem só para proprietário e financeiro.
- "Pendências prioritárias" mostra somente o que tem número maior que zero.
- Os indicadores detalhados ficam recolhidos em "Ver indicadores detalhados".

**Novo cliente (fluxo guiado em 7 etapas)**
1. Cliente (PF ou PJ).
2. Veículos.
3. Planos e prazo: plano por veículo, 12 ou 24 meses, valores calculados na hora.
4. Vencimento.
5. Orçamento e contrato: PDF, link do cliente, WhatsApp.
6. Pagamento: registro com conferência bancária obrigatória.
7. Instalação: agendamento.

Comportamento:
- O rascunho fica salvo no aparelho e é retomado pelo link `/admin/novo-cliente?q=…`.
- Se a margem ou a frota exigir aprovação do proprietário, o assistente mostra o motivo, mantém o rascunho e oferece "Continuar contratação" depois da aprovação. A proteção financeira não foi afrouxada.

**Ficha do cliente**
- Nova aba "Contratos": situação, código de validação, pagamento, instalação e atalho para o fluxo guiado.

**Ficha do veículo**
- A equipe agora pode informar a placa.
- Com placa (ou chassi), marca e modelo, o veículo passa para "Aguardando instalação".
- Antes, só o cliente pelo link conseguia, o que travava clientes cadastrados no balcão.

**Jornada do cliente**
- Barra de progresso única: Veículos → Planos → Orçamento → Cadastro → Contrato → Pagamento → Instalação ("Etapa X de 7").
- O simulador começa pelos veículos.
- Atalho para retomar o orçamento salvo (30 dias).
- O celular do orçamento já vem preenchido no cadastro, depois da confirmação dos 4 dígitos.

**Catálogo**
- Campo "Geração / anos".
- A imagem é escolhida por marca, modelo e faixa de anos, com a imagem genérica da categoria como alternativa.
- Selo de origem da imagem: Autorizada, Informe a origem, ou Genérica da categoria.

**Guincho**
- Nova opção em Configurações › Empresa e regras › Identidade para cadastrar uma foto real do guincho, com crédito.
- Com a foto cadastrada, a proposta mostra a foto no lugar do desenho, somente para veículos Premium.

## 2. Simulações realizadas

Todas foram feitas no ambiente isolado de demonstração: empresa `auditoria-teste`, preços copiados da Rastrek Oeste e PIX fictício.

### Jornada 1 — cliente pelo link público (celular), proposta AT-2612-9FKPZ

| Etapa | Resultado |
|---|---|
| Simulador: Moto, Carro, SUV, Caminhão | ok, sem erros |
| Planos mistos, 24 meses (Carro e SUV no Premium) | R$ 318,60/mês · adesão R$ 659,60 |
| Verificação pelos 4 dígitos e cadastro PF | ok. Faltava o celular pré-preenchido: **corrigido** |
| Contrato (modelo de demonstração v4) e aceite eletrônico | código de validação e hash de evidências gravados |
| Comprovante PIX fictício | "Comprovante recebido" |
| Aprovação no painel (demonstração) | pagamento aprovado, instalação liberada |
| Cadastro dos 4 veículos pelo cliente | 4 × "Aguardando instalação" |
| Agendamento, instalação e ativação | cliente ativo, 4 veículos ativos |
| 1ª mensalidade | **isenta (R$ 0,00)** nos 4 veículos |
| 2ª mensalidade | R$ 318,60 (= mensalidade contratada) · 96 parcelas (24 × 4) |

### Jornada 2 — administrador cadastra empresa (PJ, computador), proposta AT-2612-KTKV2

| Etapa | Resultado |
|---|---|
| Cadastro PJ, 3 Carros (2 Premium), 2 Caminhões, 1 Moto, 12 meses | R$ 529,40/mês · adesão R$ 969,40 · total R$ 6.792,80 |
| Gerar orçamento e contrato | margem pedia aprovação: o assistente escondia o motivo e perdia o rascunho. **Corrigido**. Depois: "Aprovar margem" e "Continuar contratação" |
| Aceite pelo representante, pelo link | ok |
| Registrar pagamento no assistente | ok, com conferência bancária obrigatória |
| Agendar instalação no assistente | ok |
| Concluir instalação | recusada sem placa (proteção correta). A equipe não tinha onde informar a placa: **corrigido**. Depois: 6 veículos ativos |
| Mensalidades | 1ª isenta · 2ª R$ 529,40 · 72 parcelas (12 × 6) |

### Importação de frota de 300 veículos
- 300 válidas e 0 com erro na prévia.
- Cadastro concluído em cerca de 11 s.
- Um veículo sem placa e com chassi foi aceito corretamente.

### Responsividade
Nenhuma rolagem horizontal nas telas verificadas:
- site, simulador e proposta no computador;
- Início, Novo cliente, Clientes, Orçamentos, Pagamentos, Instalações, Veículos e Contratos no celular.

### Testes automatizados
- 118/118 testes de ponta a ponta.
- Testes de banco e RLS: OK.
- Verificação de tipos sem erros.

## 3. Entregáveis (pasta `entregas/`, não versionada)
- Contratos de demonstração em PDF, com marca d'água, dados fictícios, preços reais e planos mistos:
  - `contrato-demonstracao-PF-aceito.pdf` e `contrato-demonstracao-cliente-publico-PF.pdf` (antes do aceite);
  - `contrato-demonstracao-PJ-aceito.pdf` e `contrato-demonstracao-empresa-PJ-aguardando-aceite.pdf`.
- `capturas/`: telas das duas jornadas no celular e no computador.

## 4. Limpeza
**Removido da empresa de demonstração:**
- propostas, clientes, veículos (incluindo os 300), contratos, pagamentos, instalações, notificações, e-mails na fila, rastreadores DEMOIMEI e visitas de hoje;
- a conta fictícia `demo.owner@example.com`.

**Desativado ou mantido:**
- O modelo de demonstração v4 foi **arquivado**.
- O registro de auditoria foi mantido; as próprias exclusões ficaram registradas.

**Verificado na Rastrek Oeste (empresa real):**
- 7 propostas reais intactas, 0 contratos;
- XGS e Marte Track inativos;
- modelos v1 a v3 em rascunho;
- 5 categorias inativas;
- tabela de preços inalterada (soma de conferência idêntica);
- nenhuma conta `example.com`.

## 5. Pendências e limites
1. **Deploy bloqueado pelo Netlify:** "Account credit usage exceeded — new deploys are blocked until credits are added". Os créditos gratuitos do mês acabaram.
   - **No ar:** commit `9c65e2f` e a correção do assistente "Novo cliente" com o celular pré-preenchido.
   - **Aguardando o próximo deploy** (commit `588ac33`): campo Placa na ficha do veículo e plural correto nas pendências.
   - Não contratei créditos (sem serviços pagos). O próximo deploy pode ser feito quando os créditos renovarem.
2. A variável `DEMO_TENANTS` já foi removida do Netlify, mas as funções no ar só deixam de usá-la no próximo deploy. Até lá a empresa de demonstração continua inofensiva:
   - ela não tem usuário nem modelo aprovado;
   - a empresa real nunca é tratada como demonstração; isso está no código e foi testado.
3. Um arquivo de comprovante fictício (imagem em branco com o texto "COMPROVANTE FICTÍCIO") ficou no bucket `payment-proofs`. O banco não permite exclusão direta, e a exclusão pela API de Storage não foi autorizada nesta sessão.
   - Para apagar no Supabase: Storage › payment-proofs › pasta da empresa auditoria-teste.
4. Guincho fotorrealista: não incluí foto sem autorização de uso. O recurso está pronto; basta cadastrar uma foto própria ou licenciada em Configurações › Identidade.
5. O contrato V3 **não foi aprovado juridicamente**.
   - A cópia de demonstração (v4) existiu só na empresa isolada e foi arquivada.
   - Contratação e pagamentos reais continuam bloqueados.
   - Banco Efí e e-mail não foram integrados.
