# Rastrek Oeste — Simplificação comercial e pagamentos recorrentes (30/12/2026)

## Situação
- O código está salvo no GitHub (branch `claude/tender-johnson-ncrdp2`). **Nada foi publicado**: o Netlify segue bloqueado por créditos e o banco de produção não foi alterado nesta etapa.
- O Banco Efí **não foi integrado**. Toda cobrança online só funciona como **simulação** na empresa de demonstração (`tenants.is_demo`). A empresa real não pode ser marcada como demonstração, porque o banco impede.
- Contratação real, assinatura definitiva e pagamentos reais continuam bloqueados.

## 1. Acréscimo por ano do veículo
- A lista de anos mostra só o ano (2027, 2026…). No site oficial ela já era assim; na prévia HTML o texto foi removido.
- As regras continuam valendo e o acréscimo entra no preço final.
- A composição (base + ano + forma de pagamento) aparece **somente no painel**, na ficha da proposta. Ela foi retirada da proposta pública e dos dados enviados ao navegador do cliente.

## 2. Total do contrato
- Saiu do PDF comercial da proposta (incluindo a "economia no contrato") e da prévia HTML: simulador e janela da proposta gerada. A proposta pública já não mostrava o total.
- Continua no painel, no resumo pré-contratual (antes da assinatura) e no contrato. Os cálculos não mudaram.

## 3–4. Cartão recorrente, boleto e PIX
**Cliente**
- A contratação segue: Cadastro → **Forma de pagamento** → Conferência e assinatura → Pagamento → Instalação.
- Cada forma mostra o preço final, e os valores mudam ao trocar de forma.

**Cartão**
- O cartão é cadastrado no pagamento.
- Os dados do cartão viram um *token* no próprio aparelho. O servidor recusa qualquer número de cartão e guarda só o token, a bandeira e os 4 últimos dígitos. O painel não consegue ler o token.
- Só a adesão é cobrada no cartão. As mensalidades são cobradas uma por vez no vencimento de cada veículo ativado, com a 1ª grátis. Nada é cobrado antecipadamente.
- Quando o cartão é recusado, há nova tentativa a cada 3 dias, até 3 vezes; os dois valores são configuráveis. Esgotadas as tentativas, a assinatura fica "em atraso" e a equipe é avisada.
- O cliente pode trocar o cartão pelo link da proposta, e as recusas vencidas são cobradas de novo na hora.

**Boleto**
- O boleto da adesão é emitido no aceite. O boleto mensal sai X dias antes do vencimento (5 por padrão).
- A 2ª via é gerada pelo link.
- A confirmação do pagamento é automática pelo provedor; nesta etapa, só simulada.

**Diferença de preço do boleto**
- Pode ser configurada por modalidade, categoria e plano, em valor fixo ou percentual.
- O padrão é **R$ 5,00/mês por veículo** no boleto, como *parâmetro de demonstração*, marcado no painel como "aguardando sua aprovação".
- Exemplos: carro Essencial em 24 meses fica R$ 42,90 no cartão e R$ 47,90 no boleto; a frota de 12 carros fica R$ 614,80 no cartão e R$ 674,80 no boleto.

**PIX**
- O PIX continua como estava: comprovante e conferência manual.

## 5. Painel: Financeiro → Formas de pagamento
- Liga e desliga cada modalidade e define a preferencial (cartão).
- Taxas: em branco (0) até você conferir o contrato com o Banco Efí. **Nenhuma taxa foi inventada.**
- Regras de preço por modalidade, com uma tabela de prévia da mensalidade final em cada forma.
- Dias de vencimento, antecedência do boleto, tentativas e intervalo.
- Resultado do mês: receita bruta, taxas, custos (operação dos veículos ativos + impostos/comissões), receita líquida e margem.
- Acompanhamento: assinaturas ativas, aprovados, recusados, vencidos e boletos em aberto.
- Na empresa de demonstração há um botão para rodar a cobrança do dia e para simular o pagamento de um boleto.
- O assistente **Novo cliente** também pede a forma de pagamento.

## 7. Contrato e cobrança
- A forma escolhida, a mensalidade e a adesão finais, o vencimento, a 1ª grátis e as condições de recorrência ficam gravados na proposta (`contract_data.payment_terms`) e na **evidência do aceite**, que é protegida por hash.
- **Atenção:** o modelo de contrato V3 não tem campo para a forma de pagamento, e nenhuma cláusula foi inventada. Os campos `{{pagamento.forma}}` e `{{pagamento.condicoes}}` (também `{formaPagamento}` e `{condicoesPagamento}`) estão disponíveis para a revisão jurídica inserir no texto.
- Contratos existentes não mudam. A cobrança continua individual por veículo ativado, e as mensalidades herdam a forma escolhida.

## 8. Simulações executadas
Rodaram em ambiente local isolado: o banco de teste com as migrações reais e o mesmo código da API. Os clientes são fictícios.

| Caso | Resultado |
|---|---|
| Cartão, planos mistos (carro novo Premium + moto Essencial, 24 m) | Cartão R$ 115,80/mês; boleto R$ 125,80; adesão R$ 289,80 nas duas formas |
| Pagamento recusado (cartão final 0002) | Adesão não paga, mensagem ao cliente, tentativa registrada |
| Confirmação simulada | Adesão aprovada no cartão final 1111; a proposta seguiu para a instalação |
| 1ª mensalidade grátis | Parcela 1 de cada veículo isenta (R$ 0) |
| Cobrança mensal seguinte | Na véspera do vencimento (09/02/2027) nada foi cobrado; no dia (10/02/2027) as 2 mensalidades foram aprovadas |
| Recusa na mensalidade | Em 10/03/2027 o cartão foi recusado e a nova tentativa ficou para 13/03/2027 (aviso no painel e no link do cliente) |
| Boleto (carro Essencial, 24 m) | Boleto da adesão (linha fictícia, banco 000) emitido no aceite, 2ª via gerada, pagamento confirmado por simulação, boleto do mês emitido 5 dias antes |
| Frota 12 carros (4 Premium + 8 Essencial), boleto | Aprovação comercial e estoque conferidos; R$ 614,80 no cartão → R$ 674,80 no boleto (+12 × R$ 5,00) |

Nas rotinas de cobrança do dia, os totais também contam outros contratos fictícios do banco de teste. Os resultados de cada cliente simulado estão na tabela.

**Testes automatizados:** 132 aprovados, testes de banco/RLS aprovados e tipagem sem erros. São 10 novos testes de regras e um teste ponta a ponta com as duas formas de pagamento. Eles cobrem:
- o bloqueio na empresa real;
- a recusa de número de cartão;
- as novas tentativas;
- o esgotamento das tentativas;
- a troca do cartão;
- a 2ª via;
- a impossibilidade de confirmar duas vezes.

## Entregas (`entregas/pagamentos-2026-12-30/`)
- `01`/`02`: escolha da forma (cartão × boleto, valores atualizados).
- `03`: conferência e assinatura.
- `04`/`05`: pagamento no cartão e recusa.
- `06`: instalação e minhas cobranças.
- `07`: boleto.
- `08`/`09`: cobrança recusada e troca de cartão.
- `10`/`11`: painel Formas de pagamento.
- `contrato-demonstracao-cartao.pdf`: contrato fictício, marcado "DEMONSTRAÇÃO — SEM VALOR".

As capturas do painel usam uma leitura local simplificada do banco de teste; o painel real lê o Supabase com as mesmas consultas.

## Outros
- Nova imagem do guincho, com o veículo reposicionado na plataforma (site, proposta e prévia HTML).
- Correção de segurança: documentos de uma empresa de demonstração sempre saem marcados como demonstração, mesmo com a contratação liberada.

## Para publicar (quando houver créditos no Netlify e autorização)
1. Aplicar no banco, em ordem: `20261229000100_age_surcharge.sql` (já aplicada) e `20261230000100_payment_methods.sql`.
2. Fazer o build e a publicação no Netlify.
3. Conferir no site publicado.
4. Antes de cobrar de verdade:
   - aprovar a regra do boleto;
   - cadastrar as taxas;
   - fazer a revisão jurídica do contrato com a forma de pagamento;
   - assinar o contrato com o Banco Efí e conferir a compatibilidade: assinatura no cartão com token gerado no navegador, boleto com 2ª via, aviso de pagamento;
   - ligar a integração, que hoje está bloqueada no servidor e no banco.
