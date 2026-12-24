// Regras comerciais e financeiras aprovadas em 2026-12-23 (tabela Rastrek Oeste 3.0).
import { describe, it, expect } from 'vitest';
import pg from 'pg';
import { priceQuote, realUnitMonthly, type PricingConfig, type PriceRule, type Tier, type VolumeTier } from '../src/shared/pricing';

const C = { moto: 'moto', carro: 'carro', suv: 'caminhonete-suv', cam: 'caminhao', trator: 'trator' };
// [categoria, plano, adesão, convencional 12m, XGS 12m, XGS 24m]
const TABLE: [string, Tier, number, number, number, number][] = [
  [C.moto, 'essencial', 12990, 4490, 4190, 3490], [C.moto, 'premium', 14990, 6990, 6690, 5990],
  [C.carro, 'essencial', 13990, 4990, 4690, 3990], [C.carro, 'premium', 15990, 7490, 7190, 6490],
  [C.suv, 'essencial', 14990, 5490, 5190, 4490], [C.suv, 'premium', 16990, 7990, 7690, 6990],
  [C.cam, 'essencial', 19990, 15000, 13990, 12990],
];
const TRUCK: [number, number | null, number, number][] = [ // de, até, mensal, adesão
  [1, 1, 15000, 19990], [2, 2, 12990, 17990], [3, 4, 10990, 16990], [5, 9, 8990, 15990], [10, 19, 8190, 14990], [20, 24, 7790, 14990], [25, null, 7499, 14990],
];
const TRUCK24 = [13990, 12090, 10190, 8390, 7590, 7290, 6990]; // mensalidade 24 meses por faixa
const prices: PriceRule[] = TABLE.flatMap(([c, tier, adh, conv, x12, x24]) => [
  { category_id: c, tier, channel: 'conventional', term_months: 12, adhesion_cents: adh, monthly_cents: conv, active: true },
  { category_id: c, tier, channel: 'conventional', term_months: 24, adhesion_cents: adh, monthly_cents: c === C.cam ? 13990 : conv - 700, active: true },
  { category_id: c, tier, channel: 'xgs', term_months: 12, adhesion_cents: adh, monthly_cents: x12, active: true },
  { category_id: c, tier, channel: 'xgs', term_months: 24, adhesion_cents: adh, monthly_cents: x24, active: true },
]);
const volumeTiers: VolumeTier[] = TRUCK.map(([min, max, m, a], i) => ({ category_id: C.cam, min_qty: min, max_qty: max, monthly_cents: m, monthly_24_cents: TRUCK24[i], adhesion_cents: a, active: true }));
const cat = (id: string, kind: string, premium: boolean, mode: 'auto' | 'custom' = 'auto') => ({ id, slug: id, name: id, kind, pricing_mode: mode, premium_enabled: premium, active: true });
const cfg = (over: Partial<PricingConfig> = {}): PricingConfig => ({
  categories: [cat(C.moto, 'moto', true), cat(C.carro, 'car', true), cat(C.suv, 'suv', true), cat(C.cam, 'truck', false), cat(C.trator, 'tractor', false, 'custom')],
  prices, volumeTiers,
  costs: { equipment_cents: 20000, installation_cents: 10000, freight_cents: 0, blocker_cents: 0, other_per_vehicle_cents: 0,
    tow_monthly_cents: 2000, premium_op_includes_tow: true, op_monthly_essencial_cents: 1800, op_monthly_premium_cents: 3800,
    tax_bp: 0, commission_bp: 0, reserve_bp: 0, franchise_monthly_cents: 10000, chip_unit_monthly_cents: 890, chip_count: 46, other_fixed_monthly_cents: 10000 },
  categoryCosts: [], discounts: [], discountsEnabled: false, discountStacking: false, maxDiscountBp: 3000, minMarginCents: 3000,
  maxVehiclesAuto: 49, allowedTerms: [12, 24], conventionalTerms: [12, 24], marginHealthyBp: 2000, marginMinBp: 1000, ...over,
});
const q = (items: [string, number][], channel: 'conventional' | 'xgs', term: number, c = cfg(), manualDiscountBp = 0) =>
  priceQuote(c, { items: items.map(([category_id, quantity], i) => ({ key: `k${i}`, category_id, quantity })), channel, term, manualDiscountBp });

describe('tabela de preços 3.0', () => {
  for (const [c, tier, adh, conv, x12, x24] of TABLE) {
    it(`${c} ${tier}: convencional 12m e XGS 12/24m com adesão convencional`, () => {
      const t = (ch: 'conventional' | 'xgs', term: number) => q([[c, 1]], ch, term).tiers[tier];
      expect([t('conventional', 12).adhesion, t('conventional', 12).monthly]).toEqual([adh, conv]);
      expect([t('xgs', 12).adhesion, t('xgs', 12).monthly]).toEqual([adh, x12]);
      expect([t('xgs', 24).adhesion, t('xgs', 24).monthly]).toEqual([adh, x24]);
      // economia XGS sobre o convencional do mesmo prazo
      expect(t('xgs', 12).monthlySavings).toBe(conv - x12);
      expect(t('xgs', 24).monthlySavings).toBe((c === C.cam ? 13990 : conv - 700) - x24);
    });
  }
  it('convencional 24 meses: mensalidade menor, mesma adesão, margem saudável e acima do XGS 24m', () => {
    for (const [c, tier, adh, conv, , x24] of TABLE) {
      const t = q([[c, 1]], 'conventional', 24).tiers[tier];
      const m24 = c === C.cam ? 13990 : conv - 700;
      expect([t.adhesion, t.monthly, t.available]).toEqual([adh, m24, true]);
      expect(t.contractTotal).toBe(adh + m24 * 23); expect(t.internal.status).toBe('healthy');
      expect(m24).toBeLessThan(conv); expect(m24).toBeGreaterThan(x24);
    }
  });
  it('prazo restrito por modalidade (quando configurado) é recusado e sugere alternativa', () => {
    const r = q([[C.carro, 1]], 'conventional', 24, cfg({ conventionalTerms: [12] }));
    expect(r.tiers.essencial.available).toBe(false); expect(r.tiers.essencial.reason).toBe('invalid_term');
    expect(r.alternativeTerms).toEqual([12]);
  });
  it('receita contratual = adesão + mensalidade × (prazo − 1) (1ª mensalidade grátis)', () => {
    const t = q([[C.carro, 1]], 'xgs', 24).tiers.essencial;
    expect(t.contractTotal).toBe(13990 + 3990 * 23);
  });
  it('Premium (guincho) para SUV; caminhão só Essencial; categorias especiais sob consulta', () => {
    expect(q([[C.suv, 1]], 'conventional', 12).tiers.premium.monthly).toBe(7990);
    const cam = q([[C.cam, 1]], 'conventional', 12);
    expect(cam.tiers.premium.available).toBe(false); expect(cam.tiers.premium.reason).toBe('premium_unavailable');
    const tr = q([[C.trator, 1]], 'conventional', 12);
    expect(tr.customItemKeys).toEqual(['k0']); expect(tr.tiers.essencial.reason).toBe('custom_only');
  });
});

describe('caminhões: tabela progressiva', () => {
  const unit = (n: number, ch: 'conventional' | 'xgs' = 'conventional', term = 12) => q([[C.cam, n]], ch, term).tiers.essencial;
  it.each(TRUCK.flatMap(([min, max, m, a]) => [[min, m, a], [max ?? 40, m, a]]))('%i caminhão(ões): mensal %i, adesão %i (unitários)', (n, m, a) => {
    const t = unit(n);
    expect(t.lines[0].unitMonthly).toBe(m); expect(t.lines[0].unitAdhesion).toBe(a);
    expect(t.monthly).toBe(m * n); expect(t.available).toBe(true);
  });
  it('total do contrato nunca diminui ao aumentar a quantidade (1 a 49), em 12 e 24 meses', () => {
    for (const term of [12, 24]) {
      let prev = 0;
      for (let n = 1; n <= 49; n++) { const t = unit(n, 'conventional', term); expect(t.reason).toBeUndefined(); expect(t.contractTotal).toBeGreaterThan(prev); prev = t.contractTotal; }
    }
  });
  it.each(TRUCK.map(([min], i) => [min, TRUCK24[i]]))('24 meses: %i caminhão(ões) a %i por veículo', (n, m24) => {
    const t = unit(n, 'conventional', 24);
    expect(t.lines[0].unitMonthly).toBe(m24); expect(t.internal.status).toBe('healthy');
    expect(m24).toBeLessThan(unit(n, 'conventional', 12).lines[0].unitMonthly);
  });
  it('XGS: melhor condição elegível, sem acumular (individual XGS; frota pela faixa)', () => {
    expect(unit(1, 'xgs', 12).lines[0].unitMonthly).toBe(13990);
    expect(unit(1, 'xgs', 24).lines[0].unitMonthly).toBe(12990);
    expect(unit(1, 'xgs', 24).lines[0].unitAdhesion).toBe(19990);
    expect(unit(2, 'xgs', 12).lines[0].unitMonthly).toBe(12990); // faixa (129,90) < XGS 12m (139,90)
    expect(unit(5, 'xgs', 24).lines[0].unitMonthly).toBe(8390); // faixa 24m (83,90) < XGS 24m (129,90)
    expect(unit(5, 'xgs', 12).lines[0].unitMonthly).toBe(8990);
    expect(unit(5, 'xgs', 24).lines[0].unitAdhesion).toBe(15990);
    expect(unit(5, 'xgs', 24).lines[0].discountBp).toBe(0);
  });
  it('conflito na tabela (total menor ao aumentar) preserva a tabela e encaminha para análise manual', () => {
    const bad = volumeTiers.map((v) => (v.min_qty === 5 ? { ...v, monthly_cents: 5000, adhesion_cents: 5000 } : v));
    const t = q([[C.cam, 5]], 'conventional', 12, cfg({ volumeTiers: bad })).tiers.essencial;
    expect(t.available).toBe(false); expect(t.reason).toBe('fleet_custom');
    expect(t.lines[0].unitMonthly).toBe(5000); // tabela preservada
  });
  it('50+ veículos: orçamento personalizado', () => {
    expect(q([[C.cam, 50]], 'conventional', 12).tiers.essencial.reason).toBe('fleet_custom');
  });
  it('faixa conta só caminhões; frota mista mantém preços das demais categorias', () => {
    const r = q([[C.cam, 3], [C.carro, 2]], 'conventional', 12).tiers.essencial;
    expect(r.lines.find((l) => l.category_id === C.cam)!.unitMonthly).toBe(10990);
    expect(r.lines.find((l) => l.category_id === C.carro)!.unitMonthly).toBe(4990);
  });
});

describe('proteção financeira', () => {
  const ess = (c: string, ch: 'conventional' | 'xgs', term: number, conf = cfg()) => q([[c, 1]], ch, term, conf).tiers.essencial;
  it('resultado = receita − equipamento − instalação − custos recorrentes de todos os meses; margem = resultado/receita', () => {
    const t = ess(C.carro, 'conventional', 12);
    const revenue = 13990 + 4990 * 11; const result = revenue - 20000 - 10000 - 1800 * 12;
    expect(t.internal.result).toBe(result);
    expect(t.internal.marginBp).toBe(Math.round((result / revenue) * 10000));
  });
  it('capital necessário inclui o mês gratuito; investimento inicial = equipamento + instalação', () => {
    const t = ess(C.moto, 'conventional', 12);
    expect(t.internal.investment).toBe(30000); expect(t.internal.capital).toBe(30000 + 1800);
  });
  it('faixas de margem: ≥20% saudável, 10–20% aprovação, <10% bloqueado', () => {
    expect(ess(C.carro, 'conventional', 12).internal.status).toBe('healthy'); // 25%
    const moto = ess(C.moto, 'conventional', 12); // 17,3%
    expect(moto.internal.status).toBe('approval'); expect(moto.internal.approvalRequired).toBe(true); expect(moto.available).toBe(true);
    const low = ess(C.moto, 'conventional', 12, cfg({ marginMinBp: 2000, marginHealthyBp: 3000 }));
    expect(low.internal.status).toBe('blocked'); expect(low.available).toBe(false); expect(low.reason).toBe('below_margin');
  });
  it('desconto que gera prejuízo é bloqueado', () => {
    const t = q([[C.moto, 1]], 'conventional', 12, cfg({ maxDiscountBp: 9000 }), 9000).tiers.essencial;
    expect(t.internal.result).toBeLessThan(0); expect(t.available).toBe(false);
  });
  it('sem descontos automáticos adicionais', () => {
    expect(q([[C.carro, 10]], 'conventional', 12).tiers.essencial.lines[0].discountBp).toBe(0);
  });
  it('provisão recalculada quando o custo real ultrapassa o configurado', () => {
    const c = cfg().costs; expect(realUnitMonthly(c)).toBe(890 + Math.round(20000 / 46)); // 13,25 < 18 → usa 18
    expect(ess(C.carro, 'conventional', 12).lines[0].internal.unitRecurringMonthly).toBe(1800);
    const pricey = cfg({ costs: { ...c, chip_count: 5 } }); // rateio sobe: 8,90 + 200/5 = 48,90
    expect(ess(C.carro, 'conventional', 12, pricey).lines[0].internal.unitRecurringMonthly).toBe(4890);
    const prem = q([[C.carro, 1]], 'conventional', 12, pricey).tiers.premium.lines[0];
    expect(prem.internal.unitRecurringMonthly).toBe(4890 + 2000); // guincho somado ao custo real
  });
  it('franquia progressiva e inadimplência entram no cálculo', () => {
    const c = cfg().costs;
    expect(realUnitMonthly({ ...c, franchise_included_chips: 40, franchise_extra_chip_cents: 500 })).toBe(890 + Math.round((10000 + 3000 + 10000) / 46));
    const base = ess(C.carro, 'conventional', 12).internal.result;
    expect(ess(C.carro, 'conventional', 12, cfg({ costs: { ...c, default_bp: 500 } })).internal.result).toBeLessThan(base);
  });
});

// Confere se a migração gravou exatamente esta tabela (quando há banco de teste).
const DB = process.env.E2E_DATABASE_URL;
(DB ? describe : describe.skip)('migração aplicada no banco', () => {
  it('preços, faixas e custos da Rastrek Oeste', async () => {
    const c = new pg.Client({ connectionString: DB }); await c.connect();
    try {
      const r = await c.query(`select c.slug, p.tier, p.channel, p.term_months, p.adhesion_cents, p.monthly_cents from price_rules p
        join vehicle_categories c on c.id = p.category_id join tenants t on t.id = p.tenant_id where t.slug = 'rastrek-oeste' and p.active and p.channel in ('conventional','xgs')`);
      const got = r.rows.map((x) => `${x.slug}|${x.tier}|${x.channel}|${x.term_months}|${x.adhesion_cents}|${x.monthly_cents}`).sort();
      const want = prices.filter((p) => p.active).map((p) => `${p.category_id}|${p.tier}|${p.channel}|${p.term_months}|${p.adhesion_cents}|${p.monthly_cents}`).sort();
      expect(got).toEqual(want);
      const v = await c.query(`select min_qty, max_qty, monthly_cents, adhesion_cents, monthly_24_cents from volume_price_tiers v join tenants t on t.id = v.tenant_id where t.slug = 'rastrek-oeste' order by min_qty`);
      expect(v.rows.map((x) => [x.min_qty, x.max_qty, x.monthly_cents, x.adhesion_cents])).toEqual(TRUCK);
      expect(v.rows.map((x) => x.monthly_24_cents)).toEqual(TRUCK24);
      const k = (await c.query(`select tc.* from tenant_costs tc join tenants t on t.id = tc.tenant_id where t.slug = 'rastrek-oeste'`)).rows[0];
      expect([k.equipment_cents, k.installation_cents, k.chip_unit_monthly_cents, k.chip_count, k.franchise_monthly_cents, k.other_fixed_monthly_cents, k.tow_monthly_cents, k.op_monthly_essencial_cents, k.op_monthly_premium_cents].map(Number))
        .toEqual([20000, 10000, 890, 46, 10000, 10000, 2000, 1800, 3800]);
      const s = (await c.query(`select conventional_terms, margin_healthy_bp, margin_min_bp, discounts_enabled from tenant_settings ts join tenants t on t.id = ts.tenant_id where t.slug = 'rastrek-oeste'`)).rows[0];
      expect(s).toEqual({ conventional_terms: [12, 24], margin_healthy_bp: 2000, margin_min_bp: 1000, discounts_enabled: false });
    } finally { await c.end(); }
  });
});

describe('varredura de combinações (pré-lançamento)', () => {
  const cats = [C.moto, C.carro, C.suv, C.cam];
  it('todas as categorias × planos × canais × prazos × 1–60 unidades: total cresce com a quantidade, 24m ≤ 12m por veículo, margem nunca bloqueada sem análise', () => {
    let checked = 0;
    for (const c of cats) for (const ch of ['conventional', 'xgs'] as const) for (const tier of ['essencial', 'premium'] as const) {
      let prev: Record<number, number> = { 12: 0, 24: 0 };
      for (let n = 1; n <= 60; n++) {
        const r12 = q([[c, n]], ch, 12).tiers[tier], r24 = q([[c, n]], ch, 24).tiers[tier];
        if (!r12.available) { expect(`${c}|${tier}|${ch}|${n}|${r12.reason}`).toMatch(/^caminhao\|premium|\|fleet_custom$/); continue; }
        for (const [term, r] of [[12, r12], [24, r24]] as const) {
          if (r.reason) { expect(r.reason).toBe('fleet_custom'); continue; } // acima do automático: análise manual
          expect(r.contractTotal).toBeGreaterThan(prev[term]); prev[term] = r.contractTotal;
          expect(r.internal.status).not.toBe('blocked');
          expect(r.lines.every((l: any) => l.discountBp === 0 && l.discountNames.length === 0)).toBe(true); // nenhum desconto automático acumulado
          checked++;
        }
        if (!r12.reason && !r24.reason) expect(r24.lines[0].unitMonthly).toBeLessThanOrEqual(r12.lines[0].unitMonthly);
      }
    }
    expect(checked).toBeGreaterThan(600);
  });
  it('frota mista com todas as categorias soma as linhas e mantém primeira mensalidade grátis', () => {
    const t = q([[C.moto, 2], [C.carro, 3], [C.suv, 1], [C.cam, 6]], 'conventional', 24).tiers.essencial;
    const sum = t.lines.reduce((s: number, l: any) => s + (l.unitAdhesion + l.unitMonthly * 23) * l.quantity, 0);
    expect(t.contractTotal).toBe(sum);
  });
});
