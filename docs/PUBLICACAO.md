# Publicação passo a passo (sem precisar programar)

Tempo estimado: 30–40 minutos. Tudo no plano gratuito.

## Atalho automático
Com os tokens do Supabase e do Netlify salvos como *Network secrets* do ambiente (hosts `api.supabase.com` e `api.netlify.com`), uma sessão do Claude roda `scripts/publicar.sh`, que faz os passos 1 e 2 sozinho em infraestrutura **nova** (projeto Supabase e site Netlify chamados `rastrek-oeste-3`; projetos/sites anteriores não são reutilizados nem alterados).

**Permissões necessárias no token do Supabase** (token com permissões específicas): leitura de organizações e projetos, execução de SQL (`database_write`), **`api_gateway_keys_read`** (ler as chaves *anon* e *service_role* do projeto para configurar o Netlify) e **`auth_config_read` / `auth_config_write`** (desativar cadastro público e cadastrar o endereço do painel). Um *Personal access token* comum (Account → Access Tokens) já tem todas.

### Painel exclusivo do proprietário
- Somente `rastrekoeste@gmail.com` entra no `/admin` (verificado no navegador **e** na API do servidor — variável `ADMIN_EMAIL`).
- Tela de login com **Esqueci minha senha** e botão **Sair** (topo da tela e menu lateral).
- Contratação e pagamentos ficam **bloqueados no servidor** (`BLOCK_CONTRACTING=true`, padrão) e o site mostra o selo de demonstração (`VITE_DEMO_MODE=true`).

### Cadastrar a senha do proprietário (recomendado)
O e-mail padrão do Supabase gratuito **só entrega mensagens para membros da equipe da organização no Supabase**. Por isso, a forma garantida é:
1. Supabase → projeto `rastrek-oeste-3` → **Authentication → Users → Add user → Create new user**.
2. E-mail `rastrekoeste@gmail.com`, digite a sua senha (mínimo 10 caracteres) e marque **Auto Confirm User** → **Create user**.
3. Abra `https://SEU-SITE/admin` e entre com esse e-mail e senha. O acesso de proprietário é liberado automaticamente.

Para o **Esqueci minha senha** funcionar depois, adicione `rastrekoeste@gmail.com` como membro da organização no Supabase (**Organization → Team → Invite**, gratuito) ou configure um SMTP próprio em **Authentication → Emails → SMTP Settings**.

## 1. Banco de dados (Supabase)
1. Acesse supabase.com → seu projeto → **SQL Editor → New query**.
2. Abra cada arquivo da pasta `supabase/migrations/` **na ordem do nome** (20261219…0100 a 0500 e depois 20261220…0100), copie todo o conteúdo, cole e clique **Run**. Deve aparecer “Success”. O arquivo 20261220…0100 preenche CNPJ, PIX, contatos e custos, desativa a Marte Track e cadastra o contrato oficial em rascunho; o 0200 prepara o acesso automático do proprietário (somente `rastrekoeste@gmail.com`).
3. Acesso do proprietário (se não usou o passo acima) — **somente o e-mail `rastrekoeste@gmail.com` vira proprietário e superadmin automaticamente**, e só depois de o e-mail estar confirmado. Qualquer outro usuário criado no Supabase fica sem acesso até ser convidado no painel (**Usuários**). Duas formas:
   - **Convite (recomendado):** em **Authentication → Users → Add user → Send invitation**, informe `rastrekoeste@gmail.com`. Abra o e-mail “You have been invited”, clique no link: ele abre `https://SEU-SITE/admin/definir-senha`, onde você cria a senha (mínimo 10 caracteres). Pronto: o acesso de proprietário é liberado.
   - **Sem e-mail:** se o convite não chegar (o SMTP padrão do plano gratuito tem limite baixo de envios por hora e pode cair no spam), use **Add user → Create new user**, informe `rastrekoeste@gmail.com`, digite você mesmo uma senha forte e marque **Auto Confirm User**.
   Para trocar a senha depois, use **Esqueci minha senha** na tela de login do `/admin`.
4. Em **Authentication → Sign In / Providers**, desligue **Allow new users to sign up**. A equipe entra só por convite feito no painel.
5. Em **Authentication → URL Configuration**, coloque o endereço do site em *Site URL* e adicione `https://SEU-SITE/admin/definir-senha` em *Redirect URLs*.
6. Em **Project Settings → API**, anote: *Project URL*, *anon public key* e *service_role key* (secreta).

## 2. Site (Netlify)
1. No Netlify, **Add new site → Import an existing project → GitHub**, autorize e escolha `igorsandradee-art/rastrek-oeste`. As configurações de build já estão em `netlify.toml`.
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
