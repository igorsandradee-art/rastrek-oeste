// Planos individuais por veículo: combinação exata, limites, troca de prazo e desempenho em frotas grandes.
import { describe, it, expect } from 'vitest';
import { priceQuote, toPublic, composeTier, normalizeSelection, selectionPlan } from '../src/shared/pricing';
import { cfg } from './helpers/fleetCfg';

const items = [
  { key: 'i0', category_id: 'moto', quantity: 1 }, { key: 'i1', category_id: 'carro', quantity: 1 },
  { key: 'i2', category_id: 'caminhonete-suv', quantity: 1 }, { key: 'i3', category_id: 'caminhao', quantity: 1 },
];
const unit = (pr: any, tier: string, key: string) => pr.tiers[tier].lines.find((l: any) => l.key === key);

describe('planos por veículo', () => {
  for (const term of [12, 24]) it(`moto Essencial + carro Premium + SUV Premium + caminhão Essencial (${term} meses)`, () => {
    const pr = priceQuote(cfg(), { items, channel: 'conventional', term });
    const sel = normalizeSelection(pr.tiers.essencial, pr.tiers.premium, { i0: 0, i1: 1, i2: 1, i3: 1 });
    expect(sel).toEqual({ i0: 0, i1: 1, i2: 1, i3: 0 }); // caminhão não tem Premium: limite aplicado
    const m = composeTier(pr.tiers.essencial, pr.tiers.premium, sel, term);
    const exp = { a: unit(pr, 'essencial', 'i0').unitAdhesion + unit(pr, 'premium', 'i1').unitAdhesion + unit(pr, 'premium', 'i2').unitAdhesion + unit(pr, 'essencial', 'i3').unitAdhesion,
      m: unit(pr, 'essencial', 'i0').unitMonthly + unit(pr, 'premium', 'i1').unitMonthly + unit(pr, 'premium', 'i2').unitMonthly + unit(pr, 'essencial', 'i3').unitMonthly };
    expect([m.adhesion, m.monthly, m.contractTotal]).toEqual([exp.a, exp.m, exp.a + exp.m * (term - 1)]);
    expect(m.plan).toBe('mixed'); expect(m.premiumUnits).toBe(2);
    expect(m.lines.map((l) => `${l.key}:${l.appliedTier}`)).toEqual(['i0:essencial', 'i1:premium', 'i2:premium', 'i3:essencial']);
    // margem/custos somados linha a linha
    const res = m.lines.reduce((s, l) => s + l.internal.result, 0);
    expect(m.internal!.result).toBe(res);
    // composição pública (navegador) = composição interna (servidor)
    const pub = toPublic(pr);
    const mp = composeTier(pub.tiers.essencial as any, pub.tiers.premium as any, sel, term);
    expect([mp.adhesion, mp.monthly, mp.contractTotal, mp.available]).toEqual([m.adhesion, m.monthly, m.contractTotal, m.available]);
    expect(JSON.stringify(mp)).not.toMatch(/unitCostUpfront|marginBp|unitResult/);
  });

  it('seleção vazia = Essencial; seleção completa = Premium (mesmos totais dos planos únicos)', () => {
    const pr = priceQuote(cfg(), { items, channel: 'conventional', term: 24 });
    const e = composeTier(pr.tiers.essencial, pr.tiers.premium, normalizeSelection(pr.tiers.essencial, pr.tiers.premium, {}), 24);
    const all = normalizeSelection(pr.tiers.essencial, pr.tiers.premium, null, 'premium');
    const p = composeTier(pr.tiers.essencial, pr.tiers.premium, all, 24);
    expect([e.monthly, e.adhesion, e.plan]).toEqual([pr.tiers.essencial.monthly, pr.tiers.essencial.adhesion, 'essencial']);
    expect([p.monthly, p.adhesion, p.plan]).toEqual([pr.tiers.premium.monthly, pr.tiers.premium.adhesion, 'premium']);
    expect(selectionPlan(pr.tiers.essencial, pr.tiers.premium, { i0: 1 })).toBe('mixed');
  });

  it('grupo: 10 carros com 4 no Premium; seleção preservada ao trocar de prazo; valores negativos/excessivos limitados', () => {
    const it10 = [{ key: 'i0', category_id: 'carro', quantity: 10 }];
    for (const term of [12, 24]) {
      const pr = priceQuote(cfg(), { items: it10, channel: 'conventional', term });
      const sel = normalizeSelection(pr.tiers.essencial, pr.tiers.premium, { i0: 4 });
      const m = composeTier(pr.tiers.essencial, pr.tiers.premium, sel, term);
      expect(m.monthly).toBe(unit(pr, 'essencial', 'i0').unitMonthly * 6 + unit(pr, 'premium', 'i0').unitMonthly * 4);
      expect(normalizeSelection(pr.tiers.essencial, pr.tiers.premium, { i0: -3 })).toEqual({ i0: 0 });
      expect(normalizeSelection(pr.tiers.essencial, pr.tiers.premium, { i0: 999 })).toEqual({ i0: 10 });
      expect(normalizeSelection(pr.tiers.essencial, pr.tiers.premium, { i0: 'x' as any })).toEqual({ i0: 0 });
    }
  });

  it('caminhões em faixa de volume: a faixa considera a frota inteira da categoria', () => {
    const pr = priceQuote(cfg(), { items: [{ key: 'i0', category_id: 'caminhao', quantity: 10 }, { key: 'i1', category_id: 'carro', quantity: 3 }], channel: 'conventional', term: 24 });
    const m = composeTier(pr.tiers.essencial, pr.tiers.premium, { i0: 0, i1: 2 }, 24);
    expect(m.lines.find((l) => l.key === 'i0')!.unitMonthly).toBe(7590); // faixa 10–19 (24 meses)
    expect(m.monthly).toBe(7590 * 10 + unit(pr, 'essencial', 'i1').unitMonthly + unit(pr, 'premium', 'i1').unitMonthly * 2);
  });

  it('desempenho: 300 veículos em 4 categorias, combinação recalculada < 5 ms', () => {
    const big = [{ key: 'i0', category_id: 'moto', quantity: 80 }, { key: 'i1', category_id: 'carro', quantity: 120 }, { key: 'i2', category_id: 'caminhonete-suv', quantity: 60 }, { key: 'i3', category_id: 'caminhao', quantity: 40 }];
    const c = cfg({ maxVehiclesAuto: 1000 });
    const pr = priceQuote(c, { items: big, channel: 'conventional', term: 24 });
    const t0 = performance.now(); let m: any;
    for (let k = 0; k < 100; k++) m = composeTier(pr.tiers.essencial, pr.tiers.premium, { i0: k % 80, i1: 60, i2: 60, i3: 40 }, 24);
    const per = (performance.now() - t0) / 100;
    expect(per).toBeLessThan(5);
    expect(m.lines.reduce((s: number, l: any) => s + l.quantity, 0)).toBe(300);
  });
});
