# RASTREK OESTE 3.0

Plataforma SaaS de comercialização, contratação e gestão de rastreamento veicular.
*Onde você for, a Rastrek vai com você.*

## O que está pronto

| Área | Funcionalidades |
|---|---|
| Site público | Landing page, apresentação institucional animada e opcional (`/apresentacao`, com “Pular para a simulação”), planos “a partir de”, Triplo Benefício, parceria XGS (velocidades, sem preços de internet), FAQ, institucional em PDF, privacidade, WhatsApp |
| Simulador | PF / empresa / frota, parceria XGS (velocidades, sem preços), catálogo pesquisável de marcas e modelos, vários veículos e quantidades, prazo, consentimento LGPD, antispam |
| Proposta | Código único, link individual seguro (token aleatório, só o hash fica no banco, expira), animação do veículo (Essencial: entra em cena; Premium: guincho com o mesmo modelo), composição de frota, comparação de planos com preço convencional riscado e economia, troca de prazo, PDF comparativo ou de um plano (corporativo detalhado para PJ/frota), compartilhar, WhatsApp |
| Contratação | Validação manual XGS (prazo configurável), dia de vencimento escolhido pelo cliente, aceite de valores convencionais em caso de reprovação, dados do contratante e veículos (verificação de identidade pelos 4 últimos dígitos do WhatsApp), contrato oficial com campos dinâmicos (`{nome}`, `{bens}`…) a partir do modelo aprovado, aceite eletrônico com hash SHA‑256 e evidências, PDF do contrato |
| Pagamento | PIX estático BR Code (QR + copia e cola) com valor exato e identificador, upload de comprovante para armazenamento privado (tipo verificado pelo conteúdo, até 5 MB, duplicidade bloqueada), aprovação somente com confirmação bancária |
| Instalação | Liberada após pagamento, agendamento, instalador, IMEI/ICCID por veículo, ativação do cliente e geração das mensalidades (1ª grátis) |
| Admin | Visão geral (KPIs, MRR, previsto × recebido, funil), CRM Kanban, orçamentos, proposta manual, clientes PF/PJ, veículos, validações, contratos + editor de modelos com campos dinâmicos, pagamentos, instalações, catálogo com imagens, preços e custos com matriz de validação de margem, benefícios/FAQ/campanhas, descontos, parceiros, divulgação (links ref/UTM, desempenho por canal, simulador de crescimento), relatórios (CSV/Excel/PDF), usuários e perfis, configurações (identidade, PIX, regras, LGPD), notificações internas |
| SaaS | Multi-tenant por `tenant_id` com RLS testada; perfis proprietário/comercial/financeiro/instalador; superadmin da plataforma; domínios por empresa |

## Regras críticas (no servidor)

- Preço, desconto e margem calculados no backend (`src/shared/pricing.ts`, usado pela Netlify Function).
- Resultado contratual = adesão + mensalidade × (meses − 1) − equipamento − instalação − demais custos iniciais − custo recorrente × meses − impostos/comissões/reservas.
- Oferta abaixo da margem mínima (padrão R$ 30/veículo) é bloqueada e o cliente vê o prazo alternativo válido ou análise personalizada.
- Custos/margens nunca saem para o cliente (teste automatizado garante).
- Condições aceitas ficam congeladas no orçamento (trigger impede alteração direta).
- Pagamento, contrato aceito e modelos aprovados são imutáveis para a equipe.

## Estrutura

```
src/shared/        motor de preços, PIX, validações, contrato, máquina de estados (testados)
src/pages/public/  landing, simulador, proposta (fluxo completo), institucional
src/admin/         painel administrativo
netlify/functions/ API (config pública, orçamentos, proposta, ações, admin)
supabase/migrations/ esquema, RLS, RPCs, storage, dados iniciais (não destrutivo)
supabase/tests/    testes de RLS/isolamento em Postgres
tests/             testes unitários e de integração ponta a ponta
docs/              publicação passo a passo e pendências
```

## Testes

```bash
npm test                      # unitários (preços, PIX, validações, fluxo)
npm run test:db               # migrações + RLS/isolamento (requer Postgres local)
E2E_DATABASE_URL=postgres://... npx vitest run tests/e2e.flow.test.ts   # jornada completa
```

Marte Track foi desativada (2026-12): não aparece no site nem em novas propostas; registros antigos são preservados.

Publicação: veja [docs/PUBLICACAO.md](docs/PUBLICACAO.md). Pendências: [docs/PENDENCIAS.md](docs/PENDENCIAS.md). Revisão contratual: [docs/CONTRATO_REVISAO.md](docs/CONTRATO_REVISAO.md).
