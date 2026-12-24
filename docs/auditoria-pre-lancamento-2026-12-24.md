# RASTREK OESTE 3.0 — Auditoria final de pré-lançamento (24/12/2026)

- **Versão publicada:** commit `96bb1c7` (branch `claude/tender-johnson-ncrdp2`), com base no `17c9de8`.
- **Links:** https://rastrek-oeste-3.netlify.app · /simular · /admin
- **Modo:** demonstração. Contratação e pagamentos reais seguem bloqueados no servidor (testado: 403).

## Parecer

| Pergunta | Parecer |
|---|---|
| Divulgação pública do site e do simulador | **APTO, com as ressalvas abaixo** |
| Liberação de contratação e pagamentos | **NÃO APTO** (bloqueado por decisão; painel interno ainda não testado com login) |

## Categorias

| Situação | Categorias |
|---|---|
| Ativas (com preço) | Moto, Carro, Caminhonete/SUV, Caminhão |
| Inativas (cadastro preservado, reativação pelo painel em Catálogo) | Trator, Máquina agrícola, Embarcação, Jet ski, TAG/rastreador portátil |

As categorias inativas somem do site, do simulador e da API pública, junto com seus modelos. Uma nova proposta com uma delas é recusada com 422.

O parceiro **XGS foi desativado do público**: o site não o menciona e a etapa "Parcerias" do simulador é pulada. Uma proposta XGS nova é recusada com 422. Os preços XGS estão preservados no banco, e a reativação é feita pelo painel, em Parceiros, quando a parceria for autorizada.

## Testes executados

| Módulo | Cenário | Esperado | Obtido | Status |
|---|---|---|---|---|
| Testes automatizados (local) | Unitários, integração e E2E (93) | Passar | 93/93 | Aprovado |
| Banco / RLS (local) | Permissões, isolamento entre empresas e papéis (60 verificações) | Passar | Passou | Aprovado |
| TypeScript e build | `tsc -b` estrito e `vite build` | Sem erros | Sem erros | Aprovado |
| Lint | — | — | Projeto não tem ESLint; o TS estrito (noUnused) faz esse papel | N/A |
| Catálogo | Categorias inativas fora da API, do site e de novas propostas | Ocultas e recusadas | Ocultas; 422 | Corrigido e retestado |
| XGS | Sem menção pública; proposta XGS recusada | Ausente; 422 | Ausente; 422 | Corrigido e retestado |
| Preços | "A partir de" sem preço XGS | R$ 37,90 (moto 24m) | R$ 37,90 (antes R$ 34,90 vinha do XGS) | Corrigido e retestado |
| Financeiro | Varredura de 4 categorias × 2 planos × 2 canais × 2 prazos × 1–60 unidades (>600 cálculos) | Total cresce com a quantidade; 24m ≤ 12m; sem desconto acumulado; nunca bloqueado sem análise | Conforme | Aprovado |
| Financeiro | Frota mista, 50+ veículos, caminhão por faixa em 12 e 24 meses, 1º mês grátis, fórmula do total | Conforme a tabela | Conforme | Aprovado |
| API em produção (empresa de teste isolada) | 21 cenários: cálculos, validações, antispam, bloqueios, segurança | Passar | 21/21 | Aprovado |
| Jornada (produção, celular) | Empresa → dados → 1 carro + 6 caminhões → 24 meses → proposta | R$ 546,30/mês, adesão R$ 1.099,30, total R$ 13.664,20 | Idêntico | Aprovado |
| Visual / acessibilidade | 7 páginas × 5 ambientes (desktop, iOS, Android, WhatsApp e Instagram internos) = 35 | 0 erros, 0 estouro lateral, 0 falhas de acessibilidade (axe WCAG A/AA), 0 imagens quebradas | 35/35 | Aprovado |
| Visual | Cartão "Localização" cobria o carro no celular | Sem sobreposição | Corrigido | Corrigido e retestado |
| Visual | Selo "Demonstração" cobria botões (Voltar, PDF, WhatsApp) | Sem sobreposição | Selo curto no celular, acima das barras e abaixo das janelas | Corrigido e retestado |
| Visual | Botão do WhatsApp sob o selo "Powered by Netlify" | Visível | Botão elevado | Corrigido e retestado |
| Visual | Espaços excessivos no celular; buraco na grade de benefícios; botões dos planos desalinhados | Ajustado | Ajustado | Corrigido e retestado |
| Clareza comercial | Card do plano mostra 24 e 12 meses | "a partir de R$ 42,90 · R$ 49,90 em 12 meses" | Conforme | Corrigido e retestado |
| SEO | Título e descrição por página, Open Graph/WhatsApp com imagem 1200×630, ícones, manifest, robots, sitemap; proposta e painel com noindex | Presentes | Presentes (200, tipos corretos) | Corrigido e retestado |
| Segurança (produção) | RLS anônima: leitura bloqueada e escrita negada | Bloqueado | Bloqueado | Aprovado |
| Segurança (produção) | Cadastro público desativado; senha errada recusada; storage privado | Bloqueado | Bloqueado | Aprovado |
| Segurança (produção) | Rotas do painel sem sessão (401); token de proposta falso (404) | Bloqueado | Bloqueado | Aprovado |
| Segurança (produção) | Contratação e pagamento (403); cabeçalhos CSP/HSTS/XFO | Bloqueado / presentes | Conforme | Aprovado |
| Recuperação de senha | Endpoint com e-mail inexistente (sem envio real) | 200 | 200 | Aprovado (envio real não testado) |
| Painel administrativo | Dashboard, CRM, orçamentos, clientes, contratos, pagamentos, instalações, catálogo, preços, custos, benefícios, promoções, relatórios, configurações, logout, "Aprovar margem" | Testar com login | Sem conta de teste: a criação foi barrada pela proteção automática; a senha real não é pedida | **Bloqueado** |
| PDF e WhatsApp | Gerar PDF; abrir conversa | — | Botões presentes; não acionados nesta rodada (abrem apps externos ou enviam) | Não testado |

## Preços e margens conferidos (por veículo; margem e payback calculados pelo motor do sistema)

| Categoria / plano | Adesão | Conv. 12m | Margem | Conv. 24m | Margem |
|---|---|---|---|---|---|
| Moto Essencial | 129,90 | 44,90 | 17,3% ⚠ aprovação | 37,90 | 26,9% |
| Moto Premium | 149,90 | 69,90 | 17,7% ⚠ aprovação | 62,90 | 24,1% |
| Carro Essencial | 139,90 | 49,90 | 25,1% | 42,90 | 35,0% |
| Carro Premium | 159,90 | 74,90 | 23,2% | 67,90 | 29,6% |
| Caminhonete/SUV Essencial | 149,90 | 54,90 | 31,6% | 47,90 | 41,5% |
| Caminhonete/SUV Premium | 169,90 | 79,90 | 27,9% | 72,90 | 34,4% |
| Caminhão (1 / 25+) | 199,90 / 149,90 | 150,00 / 74,99 | 72,1% / 47,1% | 139,90 / 69,90 | 78,6% / 58,4% |

- **XGS (preservado, fora do público):** moto Essencial 12m fica com 12,7% de margem, abaixo dos 20%, e exige aprovação. Os demais preços XGS ficam com margem saudável.
- Nenhuma combinação fica abaixo da margem mínima de 10%.
- O 1º mês grátis e a instalação estão incluídos no capital e no payback.

## Pendências e riscos

1. **Painel administrativo sem teste com login.** Para testar, autorize a criação de uma conta fictícia limitada à empresa de teste, ou faça o roteiro manual com sua conta.
2. **Moto em 12 meses (convencional) fica com margem de 17%.** Toda proposta desse tipo pede "Aprovar margem" antes da contratação. Os preços não foram alterados, porque a alteração depende da sua autorização.
3. **Selo "Powered by Netlify".** O plano gratuito não permite removê-lo (a API recusou). O botão do WhatsApp foi elevado para não ficar coberto.
4. **iOS e navegadores internos foram emulados** no Chromium, com tamanho de tela e identificação do WhatsApp e do Instagram. Recomenda-se abrir o link uma vez no seu iPhone ou Android.
5. **Envio real de e-mail de recuperação** não foi testado (sem comunicação real). O SMTP gratuito do Supabase tem limite baixo.
6. **Pendências comerciais em aberto:**
   - Cobertura do guincho para SUV a confirmar com o fornecedor.
   - Bloqueador continua "sob consulta".
   - Autorizar a divulgação do XGS.
7. **Empresa de teste `auditoria-teste`:** sem nenhuma proposta. Fica só a configuração, porque a exclusão foi barrada pela proteção automática.

## Dados

- **Reais preservados:** 4 propostas: RO-2612-AXPTN, RO-2612-BBLGE, RO-2612-BUPKW e RO-2612-P8ZQS.
- **Fictícios removidos:** 8 propostas e 8 notificações, todas da empresa de teste.
