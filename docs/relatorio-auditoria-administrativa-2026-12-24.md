# RASTREK OESTE — Auditoria administrativa e ajustes finais

Data: 24/12/2026 · Produção: https://rastrek-oeste-3.netlify.app · Painel: https://rastrek-oeste-3.netlify.app/admin
Branch `claude/tender-johnson-ncrdp2` · commits `4b080b6`, `9ecac81`, `2101269` e o commit deste relatório.

## Veredito

| Finalidade | Resultado |
|---|---|
| Divulgação do site e do simulador (modo demonstração) | **APTO** |
| Contratação e cobrança reais | **NÃO APTO**: faltam o contrato oficial revisado, a integração bancária (Efí) e o provedor de e-mail. O bloqueio continua ativo. |

## 1. O que foi entregue

1. **Plano individual por veículo.**
   - Cada veículo, ou grupo de veículos iguais, escolhe Essencial ou Premium com guincho. Grupos podem ser divididos (ex.: 10 carros, sendo 4 Premium).
   - Botões em lote: "Todos no Essencial" e "Todos no Premium".
   - Categorias sem Premium (ex.: caminhão) mostram apenas o Essencial e o aviso "Guincho indisponível".
   - Adesão, mensalidade, descontos, guincho, custos, margem e total são recalculados automaticamente. O servidor sempre refaz o cálculo; o navegador nunca define o preço.
   - A escolha é mantida ao trocar entre 12 e 24 meses.
   - Os mesmos valores aparecem em todo o fluxo:
     - na tela da proposta;
     - no PDF "Meu plano (como na tela)";
     - no contrato, com o plano e a mensalidade de cada veículo;
     - no cadastro dos veículos (plano e mensalidade gravados por veículo);
     - na cobrança;
     - no painel ("Por veículo (cliente)").
   - Proteções no banco:
     - a seleção e o preço do veículo não podem ser alterados por acesso direto;
     - qualquer mudança de prazo ou plano anula a aprovação de margem ou de frota já concedida.
2. **Desempenho.** A troca de prazo e de plano é instantânea na tela, e o servidor confirma em segundo plano. Uma resposta antiga nunca sobrescreve a mais nova, e nenhuma proposta duplicada é criada.
3. **Visual.**
   - O guincho aparece apenas na imagem dos veículos com Premium.
   - A composição da frota é clicável e mostra o plano de cada veículo.
   - Foi corrigido o transbordo lateral no celular.
   - As abas agora rolam no celular, em vez de ultrapassar a largura da tela.
   - No painel, o selo "Demonstração" passou para a direita, porque ficava cortado atrás do menu lateral.
4. **Visão geral (dashboard).** Indicadores separados em quatro grupos e um quadro de Pendências:
   - **Comercial:** propostas, conversão, contratos e clientes ativos.
   - **Financeiro:** recebido, receita recorrente, a receber e inadimplência.
   - **Resultado (estimado):** despesas, lucro mensal, resultado contratual e investimento. Visível só para proprietário e financeiro.
   - **Operação e estoque:** rastreadores, instalações, veículos aguardando e tickets.
5. **Cobrança por veículo ativado.**
   - A 1ª mensalidade de cada veículo é grátis. A cobrança desse veículo começa no vencimento escolhido após a data em que ele foi instalado.
   - Veículos ainda não instalados não geram cobrança, o que evita prejuízo em instalações parciais.
   - Uma condição comercial aprovada ("início da cobrança") tem prioridade sobre essa regra.
   - Gerar a cobrança de novo não duplica parcelas.

## 2. Testes

### Automatizados (local, banco PostgreSQL de teste)

| Conjunto | Resultado |
|---|---|
| Vitest: cálculos, planos mistos, frota de 300, importação, PDF, fluxo completo | **115 de 115 aprovados** |
| Segurança do banco (RLS, isolamento entre empresas, funções protegidas) | **aprovado** |
| TypeScript estrito e build de produção | **sem erros** |

Testes novos desta etapa:
- moto Essencial, carro Premium, SUV Premium e caminhão nos prazos de 12 e 24 meses;
- grupo de 10 veículos com 4 Premium;
- 300 veículos compostos em menos de 5 ms;
- jornada completa com plano misto (troca de prazo, contratação, plano e mensalidade gravados por veículo, contrato com os dois planos);
- cobrança escalonada por veículo, sem cobrar veículos não instalados e sem duplicar;
- bloqueios de segurança: outra empresa não aprova margem nem gera cobrança, e o proprietário não altera seleção ou preço diretamente.

### Produção: permissões com login (4 contas fictícias, empresa isolada "auditoria-teste")

**27 de 27 aprovados.**
- Senha errada é recusada, e cada perfil vê só a própria empresa. Nenhum perfil fictício viu orçamentos reais (RO-).
- O comercial não vê custos nem altera preços. O instalador não apaga estoque. O financeiro não aprova pagamento sem conferência.
- Um ticket de outra empresa é recusado. Acesso anônimo é recusado. A função interna de cobrança é bloqueada.

### Produção: painel com login (proprietário fictício)

| Módulo | Resultado |
|---|---|
| 19 telas do painel, sem quebra de layout (computador e celular) | aprovado |
| Visão geral com as 4 seções e as pendências | aprovado (após correção do teste) |
| Orçamento mostrando a escolha "por veículo" do cliente | aprovado |
| Pagamento simulado: exige confirmação bancária, libera a instalação e põe o e-mail na fila (sem envio real) | aprovado |
| Contestação de pagamento | aprovado |
| Instalação parcial (1 de 4 veículos): gerou parcelas só desse veículo e baixou o estoque | aprovado |
| Conclusão bloqueada sem checklist, depois concluída com os 4 veículos cobrados; a soma da parcela 2 bateu com a mensalidade | aprovado |
| Estoque: inclusão manual e importação CSV (21 itens, duplicado ignorado) | aprovado |
| Tickets com protocolo e histórico | aprovado |
| Ficha do veículo (alertas) e ficha do cliente | aprovado |
| Importação de frota Excel com 300 veículos | **reprovado → corrigido → aprovado** (prévia em 1,1 s, gravação em 1,4 s) |
| Exportar CSV, Excel e PDF | **reprovado → corrigido no teste → aprovado** |
| Veículos com plano individual (1 Premium + 3 Essencial = mensalidade da proposta) | aprovado |
| Configurações: dias de vencimento e limite de frota | aprovado |
| Fila de e-mails | aprovado |

### Produção: site público

| Verificação | Resultado |
|---|---|
| Testes da API pública (cálculo, bloqueios, dados internos ocultos) | **21 de 21 aprovados** |
| 35 combinações de página e tamanho de tela: sem erro, sem transbordo, acessibilidade básica, imagens carregando | **35 de 35 aprovadas** |
| Jornada no celular até "Contratar serviço": o servidor recusa (403) e a tela mostra o aviso de demonstração | aprovado (o bloqueio funciona) |
| XGS ausente da página pública; parceiros XGS e Marte Track inativos | confirmado |

### Bloqueados ou não executados

- **Escalonamento de privilégio na empresa real.** A ferramenta de segurança barrou o teste que inseria a conta fictícia na empresa real. A mesma proteção foi testada no banco local e aprovada.
- **Rotas administrativas do servidor** (reenvio de e-mail, exclusões): só respondem ao e-mail do proprietário real. Com a conta fictícia, o resultado foi 403, como esperado. A execução com sucesso não foi testada.
- **Envio real de e-mail, PIX real e assinatura real:** não executados, por instrução.

## 3. Erros encontrados e corrigidos

1. **Importação de frota marcava "categoria inválida" em todas as linhas** quando o arquivo era escolhido antes de as categorias carregarem. A validação agora é refeita quando as categorias chegam, e o botão aguarda o carregamento. A mensagem também ficou mais clara: "categoria não atendida: Trator".
2. **Coluna "Plano" vazia** nos veículos importados. Agora mostra Essencial, Premium ou "A definir".
3. **Aviso de instalação parcial** dizia que a cobrança só começaria com todos os veículos instalados. O texto foi corrigido para a regra individual.
4. **Abas maiores que a tela no celular** (Pagamentos). Agora rolam na horizontal.
5. **Selo "Demonstração" cortado** atrás do menu do painel. Foi movido para a direita.
6. **Etapas anteriores desta auditoria:**
   - transbordo lateral da proposta no celular;
   - animação compartilhada entre seletores diferentes;
   - proteção do banco reforçada para a seleção de planos e o preço por veículo.

## 4. Desempenho (troca 12/24 meses e de plano)

| Medida | Antes | Depois |
|---|---|---|
| Resposta visual na tela | 3,6 a 5,6 s (esperava o servidor) | **0,04 a 0,07 s** (medido no Chromium, celular e computador) |
| Confirmação do servidor (segundo plano) | 2,8 a 4,1 s, mais 0,8 a 1,6 s de recarga | **0,8 a 1,3 s** (medido em produção) |

## 5. Limpeza

Foi removido da empresa "auditoria-teste":
- 4 contas fictícias e seus acessos;
- 14 orçamentos e itens;
- 304 veículos;
- 97 parcelas;
- 1 cliente;
- 1 instalação;
- 28 itens de estoque;
- 2 tickets;
- 15 notificações;
- 1 e-mail na fila;
- 8 visitas;
- os registros de auditoria.

Conferido depois da limpeza:
- os 5 orçamentos reais continuam intactos (RO-2612-AXPTN, BBLGE, BUPKW, P8ZQS e QHT3Z);
- 1 membro real;
- XGS e Marte Track inativos;
- categorias inativas inalteradas (Embarcação, Jet ski, Máquina agrícola, TAG e Trator).

A empresa "auditoria-teste" continua existindo, vazia, para auditorias futuras.

## 6. Pendências (para contratação real)

1. Modelo de contrato oficial: ainda há trechos `[PENDENTE – REVISÃO]` que precisam de revisão jurídica.
2. Banco Efí: a estrutura está pronta, mas não está conectada (por instrução).
3. Provedor de e-mail: os e-mails ficam na fila e não são enviados (por instrução).
4. Bloqueador: só deve ser garantido depois de confirmados custo e compatibilidade.
5. Orçamentos manuais (condição especial) não permitem ao cliente trocar prazo ou plano. Isso é intencional: o ajuste é feito pelo painel.
6. Em Pagamentos, as mensalidades agora aparecem uma linha por veículo (consequência da cobrança individual).
