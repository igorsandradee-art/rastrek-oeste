import { normalizePaymentSettings } from '../../../src/shared/payments';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import type { PricingConfig } from '../../../src/shared/pricing';

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

let _db: SupabaseClient | null = null;
/** Somente para testes de integração. */
export const __setDb = (c: unknown) => { _db = c as SupabaseClient; };
export function db(): SupabaseClient {
  if (_db) return _db;
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new HttpError(500, 'Servidor não configurado (variáveis SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).');
  _db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return _db;
}

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });

export const sha256 = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const randomCode = (n: number) => Array.from({ length: n }, () => ALPHA[randomInt(ALPHA.length)]).join('');

export function clientIp(req: Request, ctxIp?: string) {
  return ctxIp || req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '0.0.0.0';
}
export const ipHash = (ip: string) => sha256((process.env.RATE_LIMIT_SALT || 'rastrek') + ':' + ip);

export async function rateLimit(key: string, limit: number, windowSeconds: number) {
  const { data, error } = await db().rpc('rate_limit_hit', { p_key: key, p_limit: limit, p_window_seconds: windowSeconds });
  if (error) throw error;
  if (!data) throw new HttpError(429, 'Muitas tentativas. Aguarde alguns minutos e tente novamente.');
}

export function must<T>(r: { data: T | null; error: { message: string } | null }, msg = 'Erro de banco de dados'): T {
  if (r.error) { console.error(msg, r.error); throw new HttpError(500, msg); }
  return r.data as T;
}

export async function resolveTenant(req: Request): Promise<{ id: string; slug: string; name: string; code_prefix: string }> {
  const url = new URL(req.url);
  const slug = url.searchParams.get('tenant') || req.headers.get('x-tenant');
  const host = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '').split(':')[0].toLowerCase();
  const sb = db();
  if (!slug && host) {
    const d = await sb.from('tenant_domains').select('tenant_id').eq('domain', host).maybeSingle();
    if (d.data) {
      const t = await sb.from('tenants').select('id,slug,name,code_prefix,status,legal_name,document').eq('id', d.data.tenant_id).single();
      if (t.data && t.data.status === 'active') return t.data;
    }
  }
  const s = slug || process.env.DEFAULT_TENANT_SLUG || 'rastrek-oeste';
  const t = await sb.from('tenants').select('id,slug,name,code_prefix,status,legal_name,document').eq('slug', s).maybeSingle();
  if (!t.data || t.data.status !== 'active') throw new HttpError(404, 'Empresa não encontrada');
  return t.data;
}

const num = (v: unknown) => (v == null ? null : Number(v));

/** Regras de preço por forma de pagamento (somente modalidades habilitadas) e modalidade preferencial. */
export function paymentPricing(raw: any) {
  const ps = normalizePaymentSettings(raw);
  return { paymentRules: ps.rules.filter((r) => ps.methods[r.method].enabled), preferredMethod: ps.preferred };
}

export async function loadPricingConfig(tenantId: string): Promise<PricingConfig & { settings: any }> {
  const sb = db();
  const [settings, cats, prices, costs, ccosts, discounts, tiers] = await Promise.all([
    sb.from('tenant_settings').select('*').eq('tenant_id', tenantId).single(),
    sb.from('vehicle_categories').select('id,slug,name,kind,pricing_mode,premium_enabled,active').eq('tenant_id', tenantId),
    sb.from('price_rules').select('category_id,tier,channel,term_months,adhesion_cents,monthly_cents,active').eq('tenant_id', tenantId),
    sb.from('tenant_costs').select('*').eq('tenant_id', tenantId).single(),
    sb.from('category_costs').select('*').eq('tenant_id', tenantId),
    sb.from('discount_rules').select('*').eq('tenant_id', tenantId),
    sb.from('volume_price_tiers').select('category_id,min_qty,max_qty,adhesion_cents,monthly_cents,monthly_24_cents,active').eq('tenant_id', tenantId),
  ]);
  const s = must(settings, 'Configuração não encontrada') as any;
  const c = must(costs, 'Custos não configurados') as any;
  return {
    settings: s,
    categories: (must(cats) as any[]).filter((x) => x.active),
    prices: (must(prices) as any[]).map((p) => ({ ...p, adhesion_cents: Number(p.adhesion_cents), monthly_cents: Number(p.monthly_cents) })),
    costs: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, typeof v === 'string' && /cents$|_bp$|count$/.test(k) ? Number(v) : v])) as any,
    categoryCosts: (must(ccosts) as any[]).map((x) => ({ category_id: x.category_id, equipment_cents: num(x.equipment_cents), installation_cents: num(x.installation_cents),
      op_monthly_essencial_cents: num(x.op_monthly_essencial_cents), op_monthly_premium_cents: num(x.op_monthly_premium_cents) })),
    discounts: must(discounts) as any[],
    discountsEnabled: s.discounts_enabled, discountStacking: s.discount_stacking, maxDiscountBp: s.max_discount_bp,
    minMarginCents: Number(s.min_margin_cents), maxVehiclesAuto: s.max_vehicles_auto, allowedTerms: s.allowed_terms,
    volumeTiers: ((tiers.data ?? []) as any[]).map((v) => ({ ...v, adhesion_cents: Number(v.adhesion_cents), monthly_cents: Number(v.monthly_cents), monthly_24_cents: v.monthly_24_cents == null ? null : Number(v.monthly_24_cents) })),
    conventionalTerms: s.conventional_terms ?? undefined, marginHealthyBp: s.margin_healthy_bp ?? undefined, marginMinBp: s.margin_min_bp ?? undefined,
    ...paymentPricing(s.payment_settings),
    ageSurcharges: Array.isArray(s.age_surcharges) ? s.age_surcharges.map((a: any) => ({ max_age: Number(a.max_age), monthly_cents: Number(a.monthly_cents) })) : undefined,
  };
}

export async function readJson<T = any>(req: Request, maxBytes = 200_000): Promise<T> {
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, 'Requisição muito grande');
  try { return JSON.parse(text || '{}'); } catch { throw new HttpError(400, 'JSON inválido'); }
}

export const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const optStr = (v: unknown, max = 200) => { const s = str(v, max); return s || null; };

export async function logEvent(tenant_id: string, quote_id: string, type: string, message: string, data?: unknown, actor: 'client' | 'staff' | 'system' = 'client', actor_user_id?: string) {
  await db().from('quote_events').insert({ tenant_id, quote_id, type, message, data: data ?? null, actor, actor_user_id: actor_user_id ?? null });
}
export async function notify(tenant_id: string, type: string, title: string, body: string, link: string) {
  await db().from('notifications').insert({ tenant_id, type, title, body, link });
}
