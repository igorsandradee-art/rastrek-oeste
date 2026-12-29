# Mensagem para o Banco Efí (para você enviar)

Olá! Estou desenvolvendo um sistema de contratação online de rastreamento veicular para minha empresa, Rastrek Oeste, e pretendo utilizar a API do Banco Efí para automatizar os pagamentos.

Trabalhamos com contratos de 12 e 24 meses, adesão paga separadamente e primeira mensalidade gratuita (30 dias a partir da instalação de cada veículo). A ideia é parcelar no cartão o total das mensalidades pagas: 11x nos contratos de 12 meses e 23x nos de 24 meses.

Preciso esclarecer algumas dúvidas:

1. É possível realizar vendas no cartão em 11x e 23x (parcelado lojista), comprometendo o limite integral do cliente? Qual é o número máximo de parcelas, e ele varia por bandeira ou emissor? Existe valor mínimo por parcela?
2. É possível programar a primeira parcela para depois de 30 dias da instalação (carência), mesmo com a venda autorizada antes da instalação? Se o cliente tiver vários veículos instalados em datas diferentes, é possível fazer uma venda parcelada por veículo, cada uma com a sua própria carência?
3. Quais são as taxas de cartão por quantidade de parcelas (MDR) e a tarifa fixa por transação, se houver?
4. O recebimento ocorre integralmente ou mensalmente? Existe antecipação de recebíveis e quais são as taxas?
5. É possível realizar estorno parcial de uma venda parcelada (por exemplo, ao cancelar um veículo)? Como isso aparece na fatura do cliente?
6. A API permite tokenização segura do cartão, sem que eu armazene o número completo nem o código de segurança?
7. A API disponibiliza webhooks assinados para confirmação automática de pagamentos, recusas, estornos e contestações (chargeback)?
8. É possível automatizar a emissão mensal de boletos e cobranças PIX, incluindo PIX Automático? Quais as tarifas de cada um?
9. Existe ambiente de homologação gratuito para testar todas essas funcionalidades antes de iniciar operações reais?

Gostaria também de receber a tabela de taxas comerciais, informações sobre eventuais mensalidades da conta e a documentação técnica para integração.

Obrigado!
