# Publicação passo a passo (sem precisar programar)

Tempo estimado: 30–40 minutos. Tudo no plano gratuito.

## 0. Antes de tudo: backup e ambiente de teste
1. No Supabase atual (versão 2.0), abra **Database → Backups** e baixe o backup mais recente (ou peça para eu gerar o `pg_dump`).
2. Crie um **projeto Supabase novo só para teste** (gratuito). Faça tudo primeiro nele. Só depois repita no projeto de produção.

> As migrações não apagam nada (`create ... if not exists`). Mesmo assim, se a versão 2.0 tiver tabelas com os mesmos nomes (ex.: `quotes`, `customers`), envie o ZIP da 2.0 antes de rodar em produção para eu ajustar o mapeamento e migrar os dados.

## 1. Banco de dados (Supabase)
1. Acesse supabase.com → seu projeto → **SQL Editor → New query**.
2. Abra cada arquivo da pasta `supabase/migrations/` **na ordem do nome** (0100, 0200, 0300, 0400, 0500), copie todo o conteúdo, cole e clique **Run**. Deve aparecer “Success”.
3. Em **Authentication → Users → Add user**, crie seu usuário (e-mail e senha forte).
4. Copie o **User UID** criado e rode no SQL Editor (troque o UID):
   ```sql
   insert into public.platform_admins(user_id) values ('SEU-UID');
   insert into public.tenant_members(tenant_id, user_id, role, email)
   select id, 'SEU-UID', 'owner', 'seu@email.com' from public.tenants where slug = 'rastrek-oeste';
   ```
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
3. **Deploys → Trigger deploy**. Ao terminar, abra o site e o `/admin`.

## 3. Primeira configuração no painel (/admin)
1. **Configurações**: WhatsApp comercial, e-mail, razão social e CNPJ (aparecem no contrato), chave PIX, beneficiário e cidade. Leia o QR de teste com o app do banco.
2. **Contratos → Modelos**: cole o contrato oficial, revise na pré-visualização e clique **Aprovar**. Sem isso, o aceite fica bloqueado (por segurança).
3. **Parceiros**: envie os logos oficiais da XGS e da Marte Track.
4. **Catálogo**: envie imagens laterais com fundo transparente (WebP/PNG) dos modelos mais vendidos.
5. **Preços e custos → Validação de margem**: confira se todas as ofertas estão “OK”.
6. **Usuários**: convide comercial, financeiro e instaladores.

## Limites gratuitos e custos futuros
| Serviço | Grátis | Quando pagar |
|---|---|---|
| Supabase Free | 500 MB banco, 1 GB arquivos, 50 mil usuários; projeto pausa após 7 dias sem uso | Plano Pro (≈ US$ 25/mês) ao entrar em produção com clientes reais: evita pausa e inclui backups diários |
| Netlify Free | 100 GB tráfego/mês, 125 mil execuções de função/mês | Pro (≈ US$ 19/mês) só se ultrapassar |
| Domínio .com.br | — | ≈ R$ 40/ano no Registro.br |
Nenhum serviço pago foi contratado.
