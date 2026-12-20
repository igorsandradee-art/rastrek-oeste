#!/usr/bin/env bash
# Publicação automática: novo projeto Supabase (gratuito) + site Netlify (gratuito), em modo demonstração.
# Requer as credenciais salvas como "Network secrets" do ambiente (api.supabase.com e api.netlify.com).
# Nenhuma chave é impressa: valores trafegam apenas entre as APIs dentro deste script.
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="${SITE_NAME:-rastrek-oeste}"; REGION="${SB_REGION:-sa-east-1}"
SB=https://api.supabase.com/v1; NF=https://api.netlify.com/api/v1
# Tokens: variáveis SUPABASE_ACCESS_TOKEN / NETLIFY_AUTH_TOKEN, ou "Network secrets" (o proxy substitui o placeholder).
SBH=(-H "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN:-placeholder}" -H "Content-Type: application/json")
H=(-H "Authorization: Bearer ${NETLIFY_AUTH_TOKEN:-placeholder}" -H "Content-Type: application/json")
sb() { curl -fsS "${SBH[@]}" "$@"; }

echo "1/7 Supabase: organização"
ORG=$(sb "$SB/organizations" | jq -r '.[0].id')
REF=$(sb "$SB/projects" | jq -r --arg n "$NAME" '.[] | select(.name==$n) | .id' | head -1)
if [ -z "$REF" ]; then
  echo "2/7 Supabase: criando projeto $NAME ($REGION)"
  REF=$(jq -n --arg n "$NAME" --arg o "$ORG" --arg r "$REGION" --arg p "$(openssl rand -base64 32 | tr -d '/+=')" \
    '{name:$n, organization_id:$o, region:$r, db_pass:$p}' | sb -X POST "$SB/projects" -d @- | jq -r .id)
fi
until [ "$(sb "$SB/projects/$REF" | jq -r .status)" = "ACTIVE_HEALTHY" ]; do sleep 10; done
URL="https://$REF.supabase.co"

echo "3/7 Supabase: migrações"
for f in supabase/migrations/*.sql; do
  echo "   $f"; jq -Rs '{query: .}' "$f" | sb -X POST "$SB/projects/$REF/database/query" -d @- >/dev/null
done

echo "4/7 Netlify: site"
SITE=$(curl -fsS "${H[@]}" "$NF/sites?name=$NAME" | jq -c --arg n "$NAME" '[.[] | select(.name==$n)][0] // empty')
[ -z "$SITE" ] && SITE=$(jq -n --arg n "$NAME" '{name:$n}' | curl -fsS "${H[@]}" -X POST "$NF/sites" -d @-)
SITE_ID=$(jq -r .id <<<"$SITE"); ACC=$(jq -r .account_slug <<<"$SITE"); SITE_URL=$(jq -r '.ssl_url // .url' <<<"$SITE")

echo "5/7 Supabase: autenticação (cadastro público desativado, redirect do painel)"
jq -n --arg s "$SITE_URL" '{disable_signup:true, site_url:$s, uri_allow_list:($s+"/admin/definir-senha")}' | sb -X PATCH "$SB/projects/$REF/config/auth" -d @- >/dev/null

echo "6/7 Netlify: variáveis de ambiente"
KEYS=$(sb "$SB/projects/$REF/api-keys?reveal=true")
ANON=$(jq -r '.[] | select(.name=="anon") | .api_key' <<<"$KEYS"); SERVICE=$(jq -r '.[] | select(.name=="service_role") | .api_key' <<<"$KEYS")
jq -n --arg url "$URL" --arg anon "$ANON" --arg svc "$SERVICE" --arg salt "$(openssl rand -hex 32)" '[
  {key:"SUPABASE_URL", value:$url}, {key:"SUPABASE_SERVICE_ROLE_KEY", value:$svc, secret:true}, {key:"RATE_LIMIT_SALT", value:$salt, secret:true},
  {key:"DEFAULT_TENANT_SLUG", value:"rastrek-oeste"}, {key:"VITE_SUPABASE_URL", value:$url}, {key:"VITE_SUPABASE_ANON_KEY", value:$anon},
  {key:"VITE_TENANT_SLUG", value:"rastrek-oeste"}, {key:"VITE_DEMO_MODE", value:"true"}
] | map({key, is_secret:(.secret // false), scopes:(if .secret then ["functions","runtime"] else ["builds","functions","runtime"] end), values:[{value, context:"all"}]})' \
  | curl -fsS "${H[@]}" -X POST "$NF/accounts/$ACC/env?site_id=$SITE_ID" -d @- >/dev/null || echo "   (variáveis já existiam; mantidas)"
unset SERVICE KEYS

echo "7/7 Build e deploy"
VITE_SUPABASE_URL="$URL" VITE_SUPABASE_ANON_KEY="$ANON" VITE_TENANT_SLUG=rastrek-oeste VITE_DEMO_MODE=true npm run build >/dev/null
NETLIFY_AUTH_TOKEN="${NETLIFY_AUTH_TOKEN:-placeholder}" NETLIFY_SITE_ID="$SITE_ID" npx -y netlify-cli deploy --prod --no-build --dir dist --functions netlify/functions >/dev/null
echo "Publicado: $SITE_URL  (painel: $SITE_URL/admin)  Supabase: https://supabase.com/dashboard/project/$REF"
