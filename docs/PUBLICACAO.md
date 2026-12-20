# Publicação passo a passo (sem precisar programar)

Tempo estimado: 30–40 minutos. Tudo no plano gratuito.

## 0. Antes de tudo: backup e ambiente de teste

1. No Supabase atual (versão 2.0), abra **Database → Backups** e baixe o backup mais recente (ou peça para eu gerar o `pg_dump`).
2. Crie um **projeto Supabase novo só para teste** (gratuito). Faça tudo primeiro nele. Só depois repita no projeto de produção.

> Sistema novo e independente: um projeto Supabase novo, sem relação com o sistema anterior.

## Atalho automático
Com os tokens do Supabase e do Netlify salvos como *Network secrets* do ambiente `rastrek-oeste` (hosts `api.supabase.com` e `api.netlify.com`), uma sessão do Claude roda `scripts/publicar.sh`, que faz os passos 1 e 2 sozinho. Depois faça apenas o passo 1.3 (criar seu usuário).

## 1. Banco de dados (Supabase)
1. Acesse supabase.com → seu projeto → **SQL Editor → New query**.
2. Abra cada arquivo da pasta `supabase/migrations/` **na ordem do nome** (20261219…0100 a 0500 e depois 20261220…0100), copie todo o conteúdo, cole e clique **Run**. Deve aparecer “Success”. O arquivo 20261220…0100 preenche CNPJ, PIX, contatos e custos, desativa a Marte Track e cadastra o contrato oficial em rascunho; o 0200 prepara o primeiro acesso do proprietário.
3. Em **Authentication → Users → Add user → Create new user**, informe seu e-mail e uma senha forte e marque **Auto Confirm User**. **O primeiro usuário criado vira automaticamente o proprietário** (acesso total ao painel). Isso vale uma única vez.
4. Em **Authentication → Sign In / Providers**, desligue **Allow new users to sign up**. A equipe entra só por convite feito no painel.
5. Em **Authentication → URL Configuration**, coloque o endereço do site em *Site URL* e adicione `https://SEU-SITE/admin/definir-senha` em *Redirect URLs*.
6. Em **Project Settings → API**, anote: *Project URL*, *anon public key* e *service_role key* (secreta).

## 2. Site (Netlify)
1. Envie esta pasta para um repositório GitHub (posso fazer isso para você) e, no Netlify, **Add new site → Import from Git**, escolhendo o repositório. As configurações de build já estão em `netlify.toml`.
   - Para manter o endereço atual: use o **mesmo site** da 2.0 no Netlify (Site configuration → Build & deploy → Link repository).
2. Em **Site configuration → Environment variables**, crie:
   | Nome | Valor |
   |---|---|
   | `VITE_SUPABASE_URL` | Project URL |
   | `VITE_SUPABASE_ANON_KEY` | anon public key |
   | `VITE_TENANT_SLUG` | `rastrek-oeste` |
   | `SUPABASE_URL` | Project URL |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role key (**nunca** compartilhe) |
   | `RATE_LIMIT_SALT` | qualquer texto longo aleatório |
   | `DEFAULT_TENANT_SLUG` | `rastrek-oeste` |
   | `VITE_DEMO_MODE` | `true` (exibe o selo de demonstração) |
3. **Deploys → Trigger deploy**. Ao terminar, abra o site e o `/admin`.

## 3. Primeira configuração no painel (/admin)
1. **Configurações**: confira os dados já preenchidos (CNPJ, contatos e PIX CNPJ 60164077000129, Efí). Gere uma proposta de teste e leia o QR com o app do banco **sem pagar**: confirme o beneficiário e o valor.
2. **Contratos → Modelos**: abra "Contrato oficial Rastrek — revisão 2026-12", resolva cada `[PENDENTE – REVISÃO]` (veja docs/CONTRATO_REVISAO.md), apague as marcações e clique **Aprovar**. Até lá, o aceite fica bloqueado.
3. **Catálogo** (opcional): envie fotos autorizadas por categoria; sem elas, aparecem as ilustrações originais.
4. **Preços e custos → Validação de margem**: confira se todas as ofertas estão “OK”.
5. **Usuários**: convide comercial, financeiro e instaladores.

## Limites gratuitos e custos futuros
| Serviço | Grátis | Quando pagar |
|---|---|---|
| Supabase Free | 500 MB banco, 1 GB arquivos, 50 mil usuários; projeto pausa após 7 dias sem uso | Plano Pro (≈ US$ 25/mês) ao entrar em produção com clientes reais: evita pausa e inclui backups diários |
| Netlify Free | 100 GB tráfego/mês, 125 mil execuções de função/mês | Pro (≈ US$ 19/mês) só se ultrapassar |
| Domínio .com.br | — | ≈ R$ 40/ano no Registro.br |
Nenhum serviço pago foi contratado.
