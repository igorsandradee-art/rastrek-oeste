import { describe, it, expect } from 'vitest';
import { priceQuote, toPublic, unitContractResult, fixedRecurring, applyBp } from '../src/shared/pricing';
import { makeCfg, CAT } from './fixtures';

const one = (category_id: string, quantity = 1) => [{ key: 'a', category_id, quantity }];

describe('tabela inicial', () => {
  it('carro convencional 12m: adesão 129,90 / mensal 44,90', () => {
    const r = priceQuote(makeCfg(), { items: one(CAT.carro), channel: 'conventional', term: 12 });
    expect(r.tiers.essencial.adhesion).toBe(12990);
    expect(r.tiers.essencial.monthly).toBe(4490);
    expect(r.tiers.essencial.contractTotal).toBe(12990 + 4490 * 11);
    expect(r.tiers.essencial.available).toBe(true);
  });
  it('moto XGS 24m e premium XGS 12m/24m', () => {
    const r24 = priceQuote(makeCfg(), { items: one(CAT.moto), channel: 'xgs', term: 24 });
    expect(r24.tiers.essencial.monthly).toBe(2990);
    expect(r24.tiers.premium.monthly).toBe(5490);
    expect(r24.tiers.premium.adhesion).toBe(13990);
    const r12 = priceQuote(makeCfg(), { items: one(CAT.moto), channel: 'xgs', term: 12 });
    expect(r12.tiers.premium.monthly).toBe(6190);
  });
  it('carro premium convencional 149,90 / 69,90 e economia XGS', () => {
    const conv = priceQuote(makeCfg(), { items: one(CAT.carro), channel: 'conventional', term: 24 });
    expect(conv.tiers.premium.adhesion).toBe(14990);
    expect(conv.tiers.premium.monthly).toBe(6990);
    const xgs = priceQuote(makeCfg(), { items: one(CAT.carro), channel: 'xgs', term: 24 });
    expect(xgs.tiers.premium.monthlySavings).toBe(6990 - 5990);
    expect(xgs.tiers.premium.contractSavings).toBe((6990 - 5990) * 23);
  });
  it('premium indisponível para caminhão', () => {
    const r = priceQuote(makeCfg(), { items: one(CAT.cam), channel: 'conventional', term: 12 });
    expect(r.tiers.premium.available).toBe(false);
    expect(r.tiers.premium.reason).toBe('premium_unavailable');
    expect(r.tiers.essencial.monthly).toBe(5990);
  });
});

describe('resultado contratual e margem', () => {
  it('fórmula: adesão + mensal×(m−1) − equipamento − instalação − recorrente×m', () => {
    const cfg = makeCfg();
    const r = unitContractResult(cfg, CAT.carro, 'essencial', 12990, 3490, 24);
    expect(r.result).toBe(12990 + 3490 * 23 - 20000 - 10000 - 1500 * 24);
    expect(r.result).toBe(27260);
  });
  it('premium não duplica guincho quando incluso no custo operacional', () => {
    const cfg = makeCfg();
    expect(unitContractResult(cfg, CAT.moto, 'premium', 13990, 6190, 12).recurring).toBe(3500);
    const cfg2 = makeCfg({ costs: { ...cfg.costs, premium_op_includes_tow: false } });
    expect(unitContractResult(cfg2, CAT.moto, 'premium', 13990, 6190, 12).recurring).toBe(5500);
  });
  it('impostos/comissões/reservas reduzem o resultado', () => {
    const cfg = makeCfg();
    const cfgT = makeCfg({ costs: { ...cfg.costs, tax_bp: 600, commission_bp: 500, reserve_bp: 200 } });
    const a = unitContractResult(cfg, CAT.carro, 'essencial', 12990, 4490, 12);
    const b = unitContractResult(cfgT, CAT.carro, 'essencial', 12990, 4490, 12);
    expect(a.result - b.result).toBe(Math.round(a.revenue * 0.13));
  });
  it('bloqueia oferta abaixo da margem mínima e sugere prazo alternativo', () => {
    const cfg = makeCfg({ discountsEnabled: true });
    // 10 motos XGS 12m com 10% → abaixo de R$30 por veículo
    const r = priceQuote(cfg, { items: one(CAT.moto, 10), channel: 'xgs', term: 12 });
    expect(r.tiers.essencial.available).toBe(false);
    expect(r.tiers.essencial.reason).toBe('below_margin');
    expect(r.alternativeTerms).toContain(24);
  });
  it('bloqueia oferta deficitária com margem mínima alta', () => {
    const r = priceQuote(makeCfg({ minMarginCents: 1_000_00 }), { items: one(CAT.moto), channel: 'xgs', term: 12 });
    expect(r.tiers.essencial.available).toBe(false);
    expect(toPublic(r).tiers.essencial.reason).toBe('unavailable');
  });
  it('payback calculado em meses', () => {
    const r = priceQuote(makeCfg(), { items: one(CAT.carro), channel: 'conventional', term: 24 });
    expect(r.tiers.essencial.internal.paybackMonths).toBeGreaterThan(1);
    expect(r.tiers.essencial.internal.paybackMonths).toBeLessThanOrEqual(24);
  });
  it('custo recorrente conhecido: R$509,40 e R$11,07/unidade', () => {
    const f = fixedRecurring(makeCfg().costs);
    expect(f.total).toBe(50940);
    expect(f.perUnit).toBe(1107);
  });
});

describe('descontos e frotas', () => {
  it('descontos desativados por padrão', () => {
    const r = priceQuote(makeCfg(), { items: one(CAT.carro, 3), channel: 'conventional', term: 24 });
    expect(r.tiers.essencial.lines[0].discountBp).toBe(0);
  });
  it('desconto por quantidade aplicado à mensalidade com preço convencional de referência', () => {
    const r = priceQuote(makeCfg({ discountsEnabled: true }), { items: one(CAT.carro, 3), channel: 'conventional', term: 24 });
    const l = r.tiers.essencial.lines[0];
    expect(l.discountBp).toBe(500);
    expect(l.unitMonthly).toBe(applyBp(4490, 500));
    expect(l.unitMonthly).toBe(4266);
    expect(r.tiers.essencial.monthly).toBe(4266 * 3);
    expect(r.tiers.essencial.monthlySavings).toBe((4490 - 4266) * 3);
  });
  it('quantidade considera todos os veículos (carro + moto)', () => {
    const r = priceQuote(makeCfg({ discountsEnabled: true }), {
      items: [{ key: 'a', category_id: CAT.carro, quantity: 3 }, { key: 'b', category_id: CAT.moto, quantity: 3 }], channel: 'conventional', term: 24 });
    expect(r.tiers.essencial.lines.every((l) => l.discountBp === 800)).toBe(true);
  });
  it('50+ veículos exige negociação personalizada', () => {
    const r = priceQuote(makeCfg({ discountsEnabled: true }), { items: one(CAT.cam, 50), channel: 'conventional', term: 24 });
    expect(r.tiers.essencial.reason).toBe('fleet_custom');
  });
  it('categoria personalizada fica sob consulta', () => {
    const r = priceQuote(makeCfg(), { items: [{ key: 't', category_id: CAT.trator, quantity: 1 }], channel: 'conventional', term: 12 });
    expect(r.customItemKeys).toEqual(['t']);
    expect(r.tiers.essencial.reason).toBe('custom_only');
  });
  it('premium em frota mista usa Essencial nas categorias sem Premium', () => {
    const r = priceQuote(makeCfg(), { items: [{ key: 'a', category_id: CAT.carro, quantity: 1 }, { key: 'b', category_id: CAT.cam, quantity: 1 }], channel: 'conventional', term: 24 });
    const p = r.tiers.premium;
    expect(p.available).toBe(true);
    expect(p.lines.find((l) => l.key === 'b')!.premiumFallback).toBe(true);
    expect(p.monthly).toBe(6990 + 5990);
  });
  it('acúmulo respeita teto máximo de desconto', () => {
    const cfg = makeCfg({ discountsEnabled: true, discountStacking: true, maxDiscountBp: 1200 });
    cfg.discounts.push({ id: 'x', name: 'Campanha', kind: 'campaign', min_qty: null, max_qty: null, category_id: null, channel: null, term_months: null, percent_bp: 1000, applies_to: 'monthly', stackable: true, requires_custom: false, starts_at: null, ends_at: null, active: true });
    const r = priceQuote(cfg, { items: one(CAT.carro, 3), channel: 'conventional', term: 24 });
    expect(r.tiers.essencial.lines[0].discountBp).toBe(1200);
  });
  it('regra fora da validade é ignorada', () => {
    const cfg = makeCfg({ discountsEnabled: true });
    cfg.discounts[0].ends_at = '2020-01-01T00:00:00Z';
    const r = priceQuote(cfg, { items: one(CAT.carro, 3), channel: 'conventional', term: 24 });
    expect(r.tiers.essencial.lines[0].discountBp).toBe(0);
  });
  it('dados públicos nunca contêm custos/margens', () => {
    const r = toPublic(priceQuote(makeCfg(), { items: one(CAT.carro), channel: 'xgs', term: 24 }));
    const json = JSON.stringify(r);
    expect(json).not.toMatch(/internal|result|margin|payback|investment|Cost/i);
  });
  it('prazo não permitido é recusado', () => {
    const r = priceQuote(makeCfg(), { items: one(CAT.carro), channel: 'conventional', term: 36 });
    expect(r.tiers.essencial.available).toBe(false);
  });
});

describe('acréscimo por ano do veículo', () => {
  const now = new Date('2026-12-29T12:00:00Z');
  const ages = [{ max_age: 2, monthly_cents: 1000 }, { max_age: 5, monthly_cents: 500 }];
  it('faixas: até 2 anos +10, de 3 a 5 anos +5, acima de 5 anos sem acréscimo, sem ano sem acréscimo', () => {
    const cfg = { ...makeCfg(), ageSurcharges: ages };
    const run = (year?: number) => priceQuote(cfg, { items: [{ key: 'a', category_id: CAT.carro, quantity: 1, year }], channel: 'conventional', term: 12, now });
    const base = run();
    for (const [year, add] of [[2027, 1000], [2024, 1000], [2023, 500], [2021, 500], [2020, 0], [2005, 0]] as const) {
      const r = run(year);
      for (const t of ['essencial', 'premium'] as const) {
        expect(r.tiers[t].lines[0].unitMonthly - base.tiers[t].lines[0].unitMonthly).toBe(add);
        expect(r.tiers[t].lines[0].ageSurcharge).toBe(add);
        expect(r.tiers[t].lines[0].unitAdhesion).toBe(base.tiers[t].lines[0].unitAdhesion);
      }
    }
  });
  it('sem configuração não altera preço', () => {
    const cfg = makeCfg();
    const a = priceQuote(cfg, { items: [{ key: 'a', category_id: CAT.carro, quantity: 1, year: 2026 }], channel: 'conventional', term: 12, now });
    const b = priceQuote(cfg, { items: [{ key: 'a', category_id: CAT.carro, quantity: 1 }], channel: 'conventional', term: 12, now });
    expect(a.tiers.essencial.monthly).toBe(b.tiers.essencial.monthly);
  });
  it('vale por linha: frota com anos diferentes soma o acréscimo de cada linha × quantidade', () => {
    const cfg = { ...makeCfg(), ageSurcharges: ages };
    const r = priceQuote(cfg, { items: [{ key: 'a', category_id: CAT.carro, quantity: 2, year: 2025 }, { key: 'b', category_id: CAT.carro, quantity: 3, year: 2010 }], channel: 'conventional', term: 12, now });
    const s = priceQuote(cfg, { items: [{ key: 'a', category_id: CAT.carro, quantity: 2 }, { key: 'b', category_id: CAT.carro, quantity: 3 }], channel: 'conventional', term: 12, now });
    expect(r.tiers.essencial.monthly - s.tiers.essencial.monthly).toBe(2 * 1000);
  });
});
