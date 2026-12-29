// Adaptador mínimo que emula a API do supabase-js (subconjunto usado pelo backend) sobre Postgres local.
import pg from 'pg';

type Filter = { col: string; op: string; val: any };
const ident = (s: string) => `"${s.replace(/"/g, '')}"`;

class Query implements PromiseLike<any> {
  private filters: Filter[] = []; private _order: string[] = []; private _limit?: number; private mode: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private cols = '*'; private payload: any; private _single: 'one' | 'maybe' | null = null; private onConflict?: string; private head = false;
  constructor(private pool: pg.Pool, private table: string) {}
  select(cols = '*', opts?: { count?: string; head?: boolean }) { if (this.mode === 'select') this.cols = cols; if (opts?.head) this.head = true; return this; }
  insert(v: any) { this.mode = 'insert'; this.payload = v; return this; }
  update(v: any) { this.mode = 'update'; this.payload = v; return this; }
  upsert(v: any, o?: { onConflict?: string }) { this.mode = 'upsert'; this.payload = v; this.onConflict = o?.onConflict; return this; }
  delete() { this.mode = 'delete'; return this; }
  eq(col: string, val: any) { this.filters.push({ col, op: '=', val }); return this; }
  neq(col: string, val: any) { this.filters.push({ col, op: '<>', val }); return this; }
  in(col: string, val: any[]) { this.filters.push({ col, op: 'in', val }); return this; }
  gte(col: string, val: any) { this.filters.push({ col, op: '>=', val }); return this; }
  lte(col: string, val: any) { this.filters.push({ col, op: '<=', val }); return this; }
  lt(col: string, val: any) { this.filters.push({ col, op: '<', val }); return this; }
  order(col: string, o?: { ascending?: boolean }) { this._order.push(`${ident(col)} ${o?.ascending === false ? 'desc' : 'asc'}`); return this; }
  limit(n: number) { this._limit = n; return this; }
  maybeSingle() { this._single = 'maybe'; return this; }
  single() { this._single = 'one'; return this; }
  private where(params: any[]) {
    if (!this.filters.length) return '';
    return ' where ' + this.filters.map((f) => { params.push(f.val); return f.op === 'in' ? `${ident(f.col)} = any($${params.length})` : `${ident(f.col)} ${f.op} $${params.length}`; }).join(' and ');
  }
  private colList() { return this.cols.trim() === '*' ? '*' : this.cols.split(',').map((c) => ident(c.trim())).join(','); }
  async exec() {
    const params: any[] = []; let sql = '';
    const rows = Array.isArray(this.payload) ? this.payload : this.payload ? [this.payload] : [];
    const val = (v: any) => (v !== null && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v) ? JSON.stringify(v) : Array.isArray(v) && v.length && typeof v[0] === 'object' ? JSON.stringify(v) : v);
    if (this.mode === 'select') sql = `select ${this.head ? 'count(*)::int as c' : this.colList()} from public.${ident(this.table)}${this.where(params)}${!this.head && this._order.length ? ' order by ' + this._order.join(',') : ''}${this._limit ? ` limit ${this._limit}` : ''}`;
    else if (this.mode === 'insert' || this.mode === 'upsert') {
      if (!rows.length) return { data: [], error: null };
      const keys = Object.keys(rows[0]);
      const values = rows.map((r: any) => '(' + keys.map((k) => { params.push(val(r[k])); return `$${params.length}`; }).join(',') + ')').join(',');
      sql = `insert into public.${ident(this.table)} (${keys.map(ident).join(',')}) values ${values}`;
      if (this.mode === 'upsert') { const oc = this.onConflict ?? (this.table === 'quote_financials' ? 'quote_id' : 'id'); sql += ` on conflict (${oc.split(',').map(ident).join(',')}) do update set ${keys.map((k) => `${ident(k)} = excluded.${ident(k)}`).join(',')}`; }
      sql += ' returning *';
    } else if (this.mode === 'update') {
      const keys = Object.keys(this.payload);
      sql = `update public.${ident(this.table)} set ${keys.map((k) => { params.push(val(this.payload[k])); return `${ident(k)} = $${params.length}`; }).join(',')}${this.where(params)} returning *`;
    } else sql = `delete from public.${ident(this.table)}${this.where(params)} returning *`;
    try {
      const r = await this.pool.query(sql, params);
      if (this.head) return { data: null, count: r.rows[0].c, error: null };
      let data: any = r.rows.map(normalize);
      if (this._single) {
        if (data.length > 1 || (this._single === 'one' && !data.length)) return { data: null, error: { message: 'single row expected', code: 'PGRST116' } };
        data = data[0] ?? null;
      }
      return { data, error: null };
    } catch (e: any) { return { data: null, error: { message: e.message, code: e.code } }; }
  }
  then<A, B>(ok?: ((v: any) => A | PromiseLike<A>) | null, ko?: ((e: any) => B | PromiseLike<B>) | null) { return this.exec().then(ok, ko); }
}
function normalize(row: any) {
  const o: any = {};
  for (const [k, v] of Object.entries(row)) o[k] = v instanceof Date ? v.toISOString() : typeof v === 'string' && /^\d+$/.test(v) && /cents|_bp|count|hits/.test(k) ? Number(v) : v;
  return o;
}

export function pgSupabase(connectionString: string) {
  const pool = new pg.Pool({ connectionString });
  pg.types.setTypeParser(20, (v) => Number(v)); // bigint → number
  const files = new Map<string, Buffer>();
  return {
    pool, files,
    from: (t: string) => new Query(pool, t),
    rpc: async (fn: string, args: Record<string, any>) => {
      const keys = Object.keys(args);
      try { const r = await pool.query(`select public.${ident(fn)}(${keys.map((k, i) => `${k} => $${i + 1}`).join(',')}) as v`, keys.map((k) => args[k])); return { data: r.rows[0].v, error: null }; }
      catch (e: any) { return { data: null, error: { message: e.message } }; }
    },
    // Sessões do intermediário local (tests/helpers/localGateway.ts): token = JWT sem assinatura com sub/email.
    auth: { getUser: async (token: string) => {
      try { const c = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString());
        const u = (await pool.query('select id, email from auth.users where id = $1', [c.sub])).rows[0];
        return u ? { data: { user: { id: u.id, email: u.email } }, error: null } : { data: { user: null }, error: { message: 'invalid' } };
      } catch { return { data: { user: null }, error: { message: 'invalid' } }; } } },
    storage: { from: (_b: string) => ({
      createSignedUploadUrl: async (path: string) => ({ data: { token: 'tok', signedUrl: `memory://${path}`, path }, error: null }),
      download: async (path: string) => { const b = files.get(path); return b ? { data: new Blob([new Uint8Array(b)]), error: null } : { data: null, error: { message: 'not found' } }; },
      remove: async (paths: string[]) => { paths.forEach((p) => files.delete(p)); return { data: null, error: null }; },
    }) },
  };
}
