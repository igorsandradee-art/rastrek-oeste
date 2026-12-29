// Intermediário local mínimo do Supabase (somente para a prévia e os testes pela interface, nunca em produção):
// login de contas fictícias, leitura/escrita e funções (RPC) executadas como o papel "authenticated" com o usuário da sessão,
// ou seja, sob as mesmas regras de acesso (RLS) do banco real.
import type http from 'node:http';
import pg from 'pg';

const ident = (s: string) => { if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw new Error(`identificador inválido: ${s}`); return `"${s}"`; };
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const localToken = (sub: string, email: string) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub, email, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 36000 })}.local`;
const claims = (h?: string) => { try { return JSON.parse(Buffer.from(String(h ?? '').replace(/^Bearer /, '').split('.')[1], 'base64url').toString()); } catch { return null; } };

function splitTop(s: string) { const out: string[] = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { out.push(cur); cur = ''; } else cur += ch; } if (cur) out.push(cur); return out.map((x) => x.trim()).filter(Boolean); }
interface Spec { cols: { name: string; alias: string }[]; embeds: { alias: string; table: string; hint?: string; spec: Spec; inner: boolean }[]; star: boolean }
function parseSelect(sel: string): Spec {
  const spec: Spec = { cols: [], embeds: [], star: false };
  for (const c of splitTop(sel || '*')) {
    const m = c.match(/^(?:(\w+):)?(\w+)(?:!(\w+))?\((.*)\)$/s);
    if (m) { const hint = m[3] && m[3] !== 'inner' ? m[3] : undefined; spec.embeds.push({ alias: m[1] ?? m[2], table: m[2], hint, spec: parseSelect(m[4]), inner: m[3] === 'inner' }); continue; }
    if (c === '*') { spec.star = true; continue; }
    const [a, b] = c.includes(':') ? c.split(':') : [c, c]; spec.cols.push({ alias: a, name: (b ?? a).replace(/::\w+$/, '') });
  }
  if (!spec.cols.length && !spec.embeds.length) spec.star = true;
  return spec;
}
const OPS: Record<string, string> = { eq: '=', neq: '<>', lt: '<', lte: '<=', gt: '>', gte: '>=', like: 'like', ilike: 'ilike' };
function cond(col: string, expr: string, vals: unknown[]): string {
  const neg = expr.startsWith('not.'); if (neg) expr = expr.slice(4);
  const i = expr.indexOf('.'); const op = expr.slice(0, i); let v = expr.slice(i + 1);
  let sql: string;
  if (op === 'in') { vals.push(v.replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, ''))); sql = `${ident(col)}::text = any($${vals.length})`; }
  else if (op === 'is') sql = `${ident(col)} is ${v === 'null' ? 'null' : v === 'true' ? 'true' : 'false'}`;
  else if (OPS[op]) { if (op === 'like' || op === 'ilike') v = v.replace(/\*/g, '%'); vals.push(v); sql = `${ident(col)}::text ${OPS[op]} $${vals.length}`; }
  else throw new Error(`filtro não suportado: ${op}`);
  return neg ? `not (${sql})` : sql;
}
function where(params: URLSearchParams, vals: unknown[]) {
  const w: string[] = [];
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k) || k.includes('.')) continue;
    if (k === 'or') { w.push(`(${splitTop(v.replace(/^\(|\)$/g, '')).map((x) => { const j = x.indexOf('.'); return cond(x.slice(0, j), x.slice(j + 1), vals); }).join(' or ')})`); continue; }
    w.push(cond(k, v, vals));
  }
  return w.length ? ` where ${w.join(' and ')}` : '';
}
type Q = pg.PoolClient;
const fkCache = new Map<string, any[]>();
async function fks(c: Q) {
  if (!fkCache.has('x')) fkCache.set('x', (await c.query(`select con.conname, src.relname src, a.attname col, dst.relname dst from pg_constraint con
    join pg_class src on src.oid = con.conrelid join pg_class dst on dst.oid = con.confrelid join pg_namespace n on n.oid = src.relnamespace
    join pg_attribute a on a.attrelid = con.conrelid and a.attnum = con.conkey[1] where con.contype = 'f' and n.nspname = 'public'`)).rows);
  return fkCache.get('x')!;
}
async function fetchRows(c: Q, table: string, spec: Spec, extraWhere = '', vals: unknown[] = [], tail = ''): Promise<any[]> {
  const all = await fks(c);
  // muitos-para-um: coluna desta tabela aponta para a embutida
  const m2oOf = (e: Spec['embeds'][number]) => all.find((f) => f.src === table && f.dst === e.table && (e.hint ? f.conname === e.hint || f.col === e.hint : f.col === `${e.alias}_id` || f.col === `${e.table.replace(/s$/, '')}_id`))
    ?? (!e.hint ? all.filter((f) => f.src === table && f.dst === e.table).length === 1 && all.find((f) => f.src === table && f.dst === e.table) : null);
  // Como o PostgREST: lê só as colunas pedidas (respeita permissões por coluna, ex.: token do cartão nunca legível).
  const need = new Set(spec.cols.map((x) => x.name));
  for (const e of spec.embeds) { const m = m2oOf(e); need.add(m ? m.col : 'id'); }
  const colsSql = spec.star ? '*' : [...need].map(ident).join(', ');
  const rows = (await c.query(`select ${colsSql} from public.${ident(table)}${extraWhere}${tail}`, vals)).rows;
  for (const e of spec.embeds) {
    const m2o = m2oOf(e);
    if (m2o) {
      const ids = [...new Set(rows.map((r) => r[m2o.col]).filter(Boolean))];
      const sub = ids.length ? await fetchRows(c, e.table, { ...e.spec, cols: e.spec.star ? e.spec.cols : [...e.spec.cols, { name: 'id', alias: '__id' }] }, ` where id = any($1)`, [ids]) : [];
      for (const r of rows) { const hit = sub.find((s) => (s.__id ?? s.id) === r[m2o.col]); r[e.alias] = hit ? (({ __id, ...x }) => x)(hit) : null; }
      continue;
    }
    const o2m = all.find((f) => f.src === e.table && f.dst === table && (!e.hint || f.conname === e.hint || f.col === e.hint));
    if (!o2m) throw new Error(`relação não encontrada: ${table} → ${e.table}`);
    const ids = rows.map((r) => r.id);
    const sub = ids.length ? await fetchRows(c, e.table, { ...e.spec, cols: e.spec.cols.length && !e.spec.star ? [...e.spec.cols, { name: o2m.col, alias: '__fk' }] : e.spec.cols }, ` where ${ident(o2m.col)} = any($1)`, [ids]) : [];
    for (const r of rows) r[e.alias] = sub.filter((s) => (s.__fk ?? s[o2m.col]) === r.id).map(({ __fk, ...x }) => x);
  }
  if (spec.star) return spec.cols.length ? rows.map((r) => ({ ...r, ...Object.fromEntries(spec.cols.map((x) => [x.alias, r[x.name]])) })) : rows;
  return rows.map((r) => Object.fromEntries([...spec.cols.map((x) => [x.alias, r[x.name]]), ...spec.embeds.map((e) => [e.alias, r[e.alias]]), ...(r.__fk !== undefined ? [['__fk', r.__fk]] : []), ...(spec.cols.some((x) => x.alias === '__id') ? [['__id', r.id]] : [])]));
}
const orderBy = (o: string | null) => (o ? ` order by ${o.split(',').filter(Boolean).map((x) => { const [c, d, nl] = x.split('.'); return `${ident(c)} ${d === 'desc' ? 'desc' : 'asc'}${nl === 'nullslast' ? ' nulls last' : nl === 'nullsfirst' ? ' nulls first' : ''}`; }).join(', ')}` : '');

async function rpc(c: Q, fn: string, args: Record<string, any>) {
  const p = (await c.query(`select p.proretset, p.proargnames, array(select format_type(t, null) from unnest(p.proargtypes) t) types, format_type(p.prorettype, null) ret
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = $1 order by p.pronargs desc limit 1`, [fn])).rows[0];
  if (!p) throw Object.assign(new Error(`função não encontrada: ${fn}`), { code: 'PGRST202' });
  const names: string[] = (p.proargnames ?? []).slice(0, p.types.length);
  const used = names.map((n, i) => [n, p.types[i]] as const).filter(([n]) => n in args);
  const vals = used.map(([n, t]) => { const v = args[n]; return v == null ? null : /json/.test(t) || typeof v === 'object' ? JSON.stringify(v) : String(v); });
  const call = `public.${ident(fn)}(${used.map(([n, t], i) => `${ident(n)} => $${i + 1}::${t}`).join(', ')})`;
  if (p.proretset) return (await c.query(`select * from ${call}`, vals)).rows;
  return (await c.query(`select ${call} as v`, vals)).rows[0].v;
}

export function localGateway(connectionString: string, opts: { password: string }) {
  const pool = new pg.Pool({ connectionString });
  pg.types.setTypeParser(20, (v) => Number(v));
  return async (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => {
    const p = url.pathname.replace(/^\/sb/, ''); const method = req.method ?? 'GET';
    const chunks: Buffer[] = []; for await (const ch of req) chunks.push(ch as Buffer);
    const raw = Buffer.concat(chunks).toString(); const body = raw ? JSON.parse(raw) : null;
    const send = (status: number, data: unknown, headers: Record<string, string> = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(data === undefined ? '' : JSON.stringify(data)); };
    const user = claims(req.headers.authorization);
    try {
      if (p.startsWith('/auth/v1/token')) {
        const g = url.searchParams.get('grant_type');
        const u = g === 'password' ? (await pool.query('select id, email from auth.users where lower(email) = lower($1)', [body?.email])).rows[0] : (() => { const c = claims('x ' + body?.refresh_token); return c ? { id: c.sub, email: c.email } : null; })();
        // Somente contas fictícias (@example.com) com a senha local da prévia.
        if (!u || (g === 'password' && (body?.password !== opts.password || !/@example\.com$/i.test(u.email)))) return send(400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' });
        const t = localToken(u.id, u.email); const now = Math.floor(Date.now() / 1000);
        return send(200, { access_token: t, token_type: 'bearer', expires_in: 36000, expires_at: now + 36000, refresh_token: t, user: { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } });
      }
      if (p.startsWith('/auth/v1/user')) return user ? send(200, { id: user.sub, aud: 'authenticated', role: 'authenticated', email: user.email, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }) : send(401, { msg: 'no session' });
      if (p.startsWith('/auth/v1/')) return send(200, {});
      if (p.startsWith('/storage/v1/')) return send(200, { signedURL: null, signedUrl: null });
      if (!p.startsWith('/rest/v1/')) return send(404, { message: 'not found' });
      const c = await pool.connect();
      try {
        await c.query('begin');
        await c.query(`set local role ${user ? 'authenticated' : 'anon'}`);
        if (user) await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [user.sub]);
        const rest = p.slice(9); const prefer = String(req.headers.prefer ?? ''); const accept = String(req.headers.accept ?? '');
        let out: any; let headers: Record<string, string> = {};
        if (rest.startsWith('rpc/')) out = await rpc(c, rest.slice(4), body ?? Object.fromEntries(url.searchParams));
        else {
          const table = rest; ident(table);
          const spec = parseSelect(url.searchParams.get('select') ?? '*'); const vals: unknown[] = [];
          if (method === 'GET' || method === 'HEAD') {
            const w = where(url.searchParams, vals);
            const lim = url.searchParams.get('limit'); const off = url.searchParams.get('offset');
            const total = prefer.includes('count=') ? Number((await c.query(`select count(*) n from public.${ident(table)}${w}`, vals)).rows[0].n) : null;
            out = await fetchRows(c, table, spec, w, vals, `${orderBy(url.searchParams.get('order'))}${lim ? ` limit ${Number(lim)}` : ''}${off ? ` offset ${Number(off)}` : ''}`);
            headers['content-range'] = `0-${Math.max(out.length - 1, 0)}/${total ?? '*'}`;
            if (method === 'HEAD') { await c.query('commit'); res.writeHead(200, headers); return res.end(); }
          } else {
            let sql: string;
            if (method === 'POST') {
              const list = Array.isArray(body) ? body : [body]; const cols = [...new Set(list.flatMap((r: any) => Object.keys(r)))]; cols.forEach(ident);
              const conflict = url.searchParams.get('on_conflict'); const merge = prefer.includes('merge-duplicates');
              vals.push(JSON.stringify(list));
              sql = `insert into public.${ident(table)} (${cols.map(ident).join(',')}) select ${cols.map(ident).join(',')} from json_populate_recordset(null::public.${ident(table)}, $1::json)`
                + (conflict ? ` on conflict (${conflict.split(',').map(ident).join(',')}) ${merge ? `do update set ${cols.map((k) => `${ident(k)} = excluded.${ident(k)}`).join(',')}` : 'do nothing'}` : prefer.includes('ignore-duplicates') ? ' on conflict do nothing' : '');
            } else if (method === 'PATCH') {
              const cols = Object.keys(body ?? {}); cols.forEach(ident); vals.push(JSON.stringify(body));
              sql = `update public.${ident(table)} set (${cols.map(ident).join(',')}) = (select ${cols.map(ident).join(',')} from json_populate_record(null::public.${ident(table)}, $1::json))${where(url.searchParams, vals)}`;
              if (cols.length === 1) sql = sql.replace(`set (${ident(cols[0])}) = (select`, `set ${ident(cols[0])} = (select`);
            } else if (method === 'DELETE') sql = `delete from public.${ident(table)}${where(url.searchParams, vals)}`;
            else throw new Error('método não suportado');
            const r = await c.query(`${sql} returning id`, vals);
            out = prefer.includes('return=representation') && r.rows.length ? await fetchRows(c, table, spec, ' where id = any($1)', [r.rows.map((x: any) => x.id)]) : prefer.includes('return=representation') ? [] : undefined;
          }
        }
        await c.query('commit');
        if (accept.includes('vnd.pgrst.object')) {
          if (!Array.isArray(out)) return send(200, out ?? null, headers);
          if (out.length !== 1) return send(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${out.length} rows` });
          return send(200, out[0], headers);
        }
        return out === undefined ? send(204, undefined, headers) : send(200, out, headers);
      } catch (e: any) {
        await c.query('rollback').catch(() => {});
        return send(e.code === '42501' ? 403 : 400, { message: e.message, code: e.code ?? 'LOCAL', details: null, hint: null });
      } finally { c.release(); }
    } catch (e: any) { return send(500, { message: e.message }); }
  };
}
