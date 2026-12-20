#!/usr/bin/env bash
# Publicação automática: novo projeto Supabase (gratuito) + site Netlify (gratuito), em modo demonstração.
# Requer as credenciais salvas como "Network secrets" do ambiente (api.supabase.com e api.netlify.com).
# Nenhuma chave é impressa: valores trafegam apenas entre as APIs dentro deste script.
set -euo pipefail
umask 077
AUTH_PENDING=
cd "$(dirname "$0")/.."
# Nome NOVO e independente: nunca reutiliza projetos/sites anteriores (ex.: "rastrek-oeste").
NAME="${SITE_NAME:-rastrek-oeste-3}"; REGION="${SB_REGION:-sa-east-1}"
OWNER_EMAIL="rastrekoeste@gmail.com"
SB=https://api.supabase.com/v1; NF=https://api.netlify.com/api/v1
# Tokens: variáveis SUPABASE_ACCESS_TOKEN / NETLIFY_AUTH_TOKEN, ou "Network secrets" (o proxy substitui o placeholder).
SBH=(-H "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN:-placeholder}" -H "Content-Type: application/json")
H=(-H "Authorization: Bearer ${NETLIFY_AUTH_TOKEN:-placeholder}" -H "Content-Type: application/json")
sb() { curl -fsS "${SBH[@]}" "$@"; }

echo "1/7 Supabase: organização"
ORG=$(sb "$SB/organizations" | jq -r '.[0].id')
# Reutiliza apenas um projeto com este nome exato E na região escolhida (reexecução deste script).
REF=$(sb "$SB/organizations/$ORG/projects" | jq -r --arg n "$NAME" --arg r "$REGION" '.projects[] | select(.name==$n and .region==$r) | .ref' | head -1)
if [ -z "$REF" ]; then
  echo "2/7 Supabase: criando projeto $NAME ($REGION)"
  REF=$(jq -n --arg n "$NAME" --arg o "$ORG" --arg r "$REGION" --arg p "$(openssl rand -base64 32 | tr -d '/+=')" \
    '{name:$n, organization_id:$o, region:$r, db_pass:$p}' | sb -X POST "$SB/projects" -d @- | jq -r .id)
fi
[ -n "$REF" ] && [ "$REF" != null ] || { echo "Falha ao criar o projeto Supabase"; exit 1; }
status() { sb "$SB/organizations/$ORG/projects" | jq -r --arg r "$REF" '.projects[] | select(.ref==$r) | .status'; }
until [ "$(status)" = "ACTIVE_HEALTHY" ]; do sleep 10; done
until sb -X POST "$SB/projects/$REF/database/query" -d '{"query":"select 1"}' >/dev/null 2>&1; do sleep 10; done
URL="https://$REF.supabase.co"

echo "3/7 Supabase: migrações"
for f in supabase/migrations/*.sql; do
  echo "   $f"; jq -Rs '{query: .}' "$f" | sb -X POST "$SB/projects/$REF/database/query" -d @- >/dev/null
done

echo "4/7 Netlify: site"
SITE=$(curl -fsS "${H[@]}" "$NF/sites?name=$NAME&per_page=100" | jq -c --arg n "$NAME" '[.[] | select(.name==$n)][0] // empty')
if [ -z "$SITE" ]; then
  SITE=$(jq -n --arg n "$NAME" '{name:$n}' | curl -fsS "${H[@]}" -X POST "$NF/sites" -d @-) \
    || SITE=$(jq -n --arg n "$NAME-$(openssl rand -hex 2)" '{name:$n}' | curl -fsS "${H[@]}" -X POST "$NF/sites" -d @-)
fi
SITE_ID=$(jq -r .id <<<"$SITE"); ACC=$(jq -r .account_slug <<<"$SITE"); SITE_URL=$(jq -r '.ssl_url // .url' <<<"$SITE")

echo "5/7 Supabase: autenticação (cadastro público desativado, redirect do painel)"
jq -n --arg s "$SITE_URL" '{disable_signup:true, external_email_enabled:true, mailer_autoconfirm:false, password_min_length:10,
  site_url:$s, uri_allow_list:($s+"/admin/definir-senha,"+$s+"/admin/**")}' | sb -X PATCH "$SB/projects/$REF/config/auth" -d @- >/dev/null \
  || { AUTH_PENDING=1; echo "   AVISO: o token do Supabase não tem a permissão auth_config_write; configure a autenticação depois (veja docs/PUBLICACAO.md)."; }

echo "6/7 Netlify: variáveis de ambiente"
TMPENV=$(mktemp); chmod 600 "$TMPENV"; trap 'rm -f "$TMPENV"' EXIT
KEYS=$(sb "$SB/projects/$REF/api-keys?reveal=true")
ANON=$(jq -r '.[] | select(.name=="anon") | .api_key' <<<"$KEYS"); SERVICE=$(jq -r '.[] | select(.name=="service_role") | .api_key' <<<"$KEYS")
jq -n --arg url "$URL" --arg anon "$ANON" --arg svc "$SERVICE" --arg salt "$(openssl rand -hex 32)" --arg owner "$OWNER_EMAIL" '[
  {key:"SUPABASE_URL", value:$url}, {key:"SUPABASE_SERVICE_ROLE_KEY", value:$svc, secret:true}, {key:"RATE_LIMIT_SALT", value:$salt, secret:true},
  {key:"DEFAULT_TENANT_SLUG", value:"rastrek-oeste"}, {key:"VITE_SUPABASE_URL", value:$url}, {key:"VITE_SUPABASE_ANON_KEY", value:$anon},
  {key:"VITE_TENANT_SLUG", value:"rastrek-oeste"}, {key:"VITE_DEMO_MODE", value:"true"},
  {key:"VITE_ADMIN_EMAIL", value:$owner}, {key:"ADMIN_EMAIL", value:$owner}, {key:"BLOCK_CONTRACTING", value:"true"}
] | map({key, is_secret:(.secret // false), values:[{value, context:"all"}]})' \
  > "$TMPENV"
# Cria apenas as variáveis que ainda não existem (as já existentes são mantidas).
EXIST=$(curl -fsS "${H[@]}" "$NF/accounts/$ACC/env?site_id=$SITE_ID" | jq -c '[.[].key]')
jq --argjson e "$EXIST" '[.[] | select(.key as $k | $e | index($k) | not)]' "$TMPENV" > "$TMPENV.new" && mv "$TMPENV.new" "$TMPENV"
if [ "$(jq length "$TMPENV")" != "0" ]; then
  curl -fsS "${H[@]}" -X POST "$NF/accounts/$ACC/env?site_id=$SITE_ID" -d @"$TMPENV" >/dev/null
fi
rm -f "$TMPENV"
unset SERVICE KEYS

echo "7/7 Build e deploy"
# Proteção "Netlify team login" vem ligada em sites novos: desligada só neste site.
curl -fsS "${H[@]}" -X PATCH "$NF/sites/$SITE_ID" -d '{"sso_login":false}' >/dev/null
VITE_SUPABASE_URL="$URL" VITE_SUPABASE_ANON_KEY="$ANON" VITE_TENANT_SLUG=rastrek-oeste VITE_DEMO_MODE=true VITE_ADMIN_EMAIL="$OWNER_EMAIL" npm run build >/dev/null
NODE_USE_ENV_PROXY=1 NETLIFY_AUTH_TOKEN="${NETLIFY_AUTH_TOKEN:-placeholder}" npx -y netlify-cli deploy --prod --no-build --site "$(jq -r .name <<<"$SITE")" --dir dist --functions netlify/functions >/dev/null
[ -n "${AUTH_PENDING:-}" ] && echo "PENDENTE: configuração de autenticação do Supabase (permissão auth_config_write)."
echo "Proprietário automático: somente $OWNER_EMAIL (após confirmar o e-mail)."
echo "Publicado: $SITE_URL  (painel: $SITE_URL/admin)  Supabase: https://supabase.com/dashboard/project/$REF"
