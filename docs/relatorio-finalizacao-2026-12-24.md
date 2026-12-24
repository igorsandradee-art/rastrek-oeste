# RASTREK OESTE 3.0 — Finalização comercial, operacional e auditoria geral

Data: 24/12/2026 · Site: https://rastrek-oeste-3.netlify.app · Commit publicado: `0379fe5` (branch `claude/tender-johnson-ncrdp2`)

## Veredito

| Uso | Veredito | Motivo |
|---|---|---|
| **Divulgação** (site, simulador, propostas) | **APTO** | 35/35 verificações de página sem erro, jornada no celular aprovada, preços e regras preservados, XGS oculta. |
| **Contratação e pagamento reais** | **NÃO APTO (bloqueado de propósito)** | O modo demonstração continua ligado. Para liberar faltam três coisas: (1) o modelo de contrato oficial revisado, porque o texto ainda tem marcas `[PENDENTE – REVISÃO]` e nenhuma cláusula foi inventada; (2) a chave PIX e os dados bancários confirmados; (3) a sua autorização. |

## O que foi entregue

1. **Orçamento**
   - O simulador pede só nome, WhatsApp e cidade.
   - Os cards mostram plano, mensalidade, adesão, prazo de 12/24 meses, desconto e benefícios, sem "Total do contrato".
   - Novo botão **Contratar serviço**.
   - O total do contrato aparece só no resumo pré-contrato e no painel.
2. **Fluxo de contratação**
   - Etapas: proposta → plano → cadastro PF/PJ → dia de vencimento → resumo → contrato/aceite → PIX → comprovante → aprovação no painel → cadastro dos veículos → instalação → ativação.
   - O progresso fica salvo no aparelho e o cliente retoma pelo link individual seguro.
3. **Cadastro do cliente**
   - PF ou PJ; nascimento obrigatório para PF, com idade de 18 a 120 anos; gênero opcional; celular, telefone fixo, país e e-mail.
   - O CEP preenche o endereço automaticamente.
   - O sistema impede cadastro duplicado.
4. **Cobrança**
   - Vencimentos nos dias 1, 5, 10, 15, 20, 25 e 30, editáveis em Configurações.
   - A primeira mensalidade é grátis. Em meses mais curtos, o vencimento vai para o último dia do mês (por exemplo, 30 vira 28/02).
   - No painel: método de pagamento, contestação, vencimento, observações, data de envio e botão **Enviar cobrança (WhatsApp)** com o PIX copia e cola.
   - Os campos financeiros sensíveis (status e valor) só mudam pela aprovação formal.
5. **Pagamento**
   - PIX manual, com comprovante privado e aprovação ou rejeição com motivo.
   - A aprovação libera o cadastro dos veículos e coloca um e-mail na fila.
   - **Banco Efí:** nada foi conectado e nenhuma credencial foi pedida. A integração futura entra no mesmo ponto de aprovação que hoje é manual.
6. **Veículos**
   - Ficha individual com apelido, filial, chassi, motorização, rastreador, IMEI, chip, operadora, empresa do chip, hodômetro, FIPE, fuso, consumo, tolerância, alertas configuráveis e observações técnicas.
   - Placa, chassi e IMEI não podem se repetir.
   - Documentos privados de até 10 MB (PDF, JPG, PNG ou WEBP).
   - Botão **Copiar para a plataforma**, para o cadastro manual na franquia.
7. **Frotas**
   - Importação por Excel ou CSV com modelo de planilha, prévia e validação linha a linha, em lotes. Testado com 300 linhas.
   - Filiais, filtros e paginação.
   - Frotas a partir de 10 veículos exigem **aprovação comercial**, que só passa com margem e estoque de rastreadores suficientes, antes do contrato e do pagamento.
8. **Instalação**
   - Agenda, responsável, checklist, fotos e instalação parcial por veículo.
   - Integração com o estoque (o rastreador passa a "instalado").
   - Ativação e geração das mensalidades só quando todos os veículos estão instalados.
   - Exportação CSV para a plataforma da franquia.
9. **Painel**
   - Novas páginas: **Estoque**, **Tickets** e **E-mails**.
   - Ficha unificada do cliente: propostas, contratos aceitos, receita contratual, valor recebido, atrasos, lucro, capital, margem e histórico.
   - Botão **Aprovar frota** no orçamento.
10. **Tickets e notificações**
    - Protocolo automático (TKAAMM0001), categoria, prioridade, responsável, prazo, status, histórico automático e anexos.
    - Fila de e-mails com registro de falhas e reenvio.
    - **Sem provedor de e-mail configurado, nada é enviado**: os e-mails ficam como "Sem provedor".

## Testes executados (resultados reais)

| Conjunto | Resultado |
|---|---|
| Vitest: unitários, comerciais (mais de 600 combinações), cobrança, importação de 300 linhas, E2E do servidor | **107/107** |
| Banco com RLS: isolamento entre empresas, funções, anon e proteção financeira | **aprovado** |
| TypeScript estrito, que faz o papel do lint (o projeto não tem ESLint) | **sem erros** |
| Build de produção | **ok** |
| API em produção (orçamentos, limites, bloqueio de demonstração, sem vazamento de custos) | **21/21** |
| Páginas: 7 rotas × 5 ambientes (desktop, iPhone, Android, navegador do WhatsApp e do Instagram), com acessibilidade WCAG AA, largura e links | **35/35 sem problema** |
| Jornada no celular em produção: simulador → proposta → Contratar serviço | **ok**; a contratação foi bloqueada como esperado (403 em modo demonstração) |
| Telas novas (cadastro, resumo, cadastro de veículos) no celular e no desktop | **renderizam sem erro**, sem estouro de largura |

**Cenários cobertos no E2E:**
- PF com 2 carros sem dados de veículo: dia 28 recusado, menor de idade recusado, cadastro de veículo bloqueado antes do pagamento, PDF com prova do aceite.
- Aprovação financeira e e-mail na fila.
- Placa duplicada recusada; veículo sem placa aceito com chassi; documento acima de 10 MB recusado.
- Instalação parcial, IMEI duplicado recusado, conclusão com mensalidades iguais ao cálculo do site.
- Frota de 12 veículos: bloqueada até haver estoque e aprovação.
- Fila de e-mails: sem provedor, com provedor simulado, com falha e reenvio.
- Rota administrativa exige login.

**Desempenho de frota:** o cálculo de preço para 1, 10, 50 e 300 veículos e a leitura e validação da planilha de 300 linhas rodam em milissegundos no teste. As inserções são feitas em lotes de 250 a 500.

## Itens bloqueados ou pendentes (sem invenção)

- **Painel com login não foi testado na tela.** Não existe conta de teste, e criar usuários exige a sua autorização. As páginas novas compilam, e as regras de banco e o servidor por trás delas foram testados. Peça a revisão visual quando quiser autorizar uma conta de teste.
- **Contrato oficial:** o modelo continua com trechos pendentes de revisão jurídica.
- **E-mail real:** precisa de um provedor gratuito, como o Resend, configurado no servidor. Até lá, o aviso ao cliente é feito pelo WhatsApp.
- **Banco Efí:** só a arquitetura está prevista; nada foi conectado.
- **Indicadores da Visão geral:** o painel inicial não foi reformulado. A separação entre proposta, contrato e recebido está na ficha do cliente e em Pagamentos.

## Dados

- Os registros de teste foram removidos: 8 orçamentos e 8 notificações na empresa isolada `auditoria-teste`.
- As 4 propostas reais foram conferidas e estão intactas: RO-2612-AXPTN, BBLGE, BUPKW e P8ZQS.
- Preços, adesões, descontos e margens não foram alterados.
- A XGS continua oculta, e as categorias sem preço continuam inativas.
- A migração `20261225000100_operations.sql` foi aplicada em produção. Ela só acrescenta estruturas e não apaga nenhum dado.
