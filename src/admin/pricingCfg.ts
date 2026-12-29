import { supabase } from '@/lib/supabase';
import type { PricingConfig } from '@/shared/pricing';
import { normalizePaymentSettings } from '@/shared/payments';

export function paymentPricing(raw: any) {
  const ps = normalizePaymentSettings(raw);
  return { paymentRules: ps.rules.filter((r) => ps.methods[r.method].enabled), preferredMethod: ps.preferred };
}

/** Monta a configuração de precificação (somente perfis com acesso a custos: proprietário/financeiro). */
export async function loadPricingCfg(tenantId: string): Promise<{ cfg: PricingConfig; settings: any; costs: any; categories: any[]; volumeTiers: any[] } | null> {
  const [s, cats, prices, costs, cc, disc, vt] = await Promise.all([
    supabase.from('tenant_settings').select('*').eq('tenant_id', tenantId).single(),
    supabase.from('vehicle_categories').select('*').eq('tenant_id', tenantId).order('sort'),
    supabase.from('price_rules').select('*').eq('tenant_id', tenantId),
    supabase.from('tenant_costs').select('*').eq('tenant_id', tenantId).maybeSingle(),
    supabase.from('category_costs').select('*').eq('tenant_id', tenantId),
    supabase.from('discount_rules').select('*').eq('tenant_id', tenantId),
    supabase.from('volume_price_tiers').select('*').eq('tenant_id', tenantId).order('min_qty'),
  ]);
  if (!s.data || !costs.data) return null;
  const st: any = s.data; const c: any = costs.data;
  const n = (v: any) => (v == null ? null : Number(v));
  const cfg: PricingConfig = {
    categories: (cats.data ?? []).filter((x: any) => x.active),
    prices: (prices.data ?? []).map((p: any) => ({ ...p, adhesion_cents: Number(p.adhesion_cents), monthly_cents: Number(p.monthly_cents) })),
    costs: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, /cents$|_bp$|count$/.test(k) ? Number(v) : v])) as any,
    categoryCosts: (cc.data ?? []).map((x: any) => ({ category_id: x.category_id, equipment_cents: n(x.equipment_cents), installation_cents: n(x.installation_cents), op_monthly_essencial_cents: n(x.op_monthly_essencial_cents), op_monthly_premium_cents: n(x.op_monthly_premium_cents) })),
    discounts: disc.data ?? [], discountsEnabled: st.discounts_enabled, discountStacking: st.discount_stacking, maxDiscountBp: st.max_discount_bp,
    minMarginCents: Number(st.min_margin_cents), maxVehiclesAuto: st.max_vehicles_auto, allowedTerms: st.allowed_terms,
    volumeTiers: (vt.data ?? []).map((v: any) => ({ ...v, adhesion_cents: Number(v.adhesion_cents), monthly_cents: Number(v.monthly_cents), monthly_24_cents: v.monthly_24_cents == null ? null : Number(v.monthly_24_cents) })),
    conventionalTerms: st.conventional_terms ?? undefined, marginHealthyBp: st.margin_healthy_bp ?? undefined, marginMinBp: st.margin_min_bp ?? undefined,
    ...paymentPricing(st.payment_settings),
    ageSurcharges: Array.isArray(st.age_surcharges) ? st.age_surcharges.map((a: any) => ({ max_age: Number(a.max_age), monthly_cents: Number(a.monthly_cents) })) : undefined,
  };
  return { cfg, settings: st, costs: c, categories: cats.data ?? [], volumeTiers: vt.data ?? [] };
}
