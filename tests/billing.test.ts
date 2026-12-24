import { describe, it, expect } from 'vitest';
import { DUE_DAYS, dueIn, addMonths, firstChargeDate, billingSchedule } from '../src/shared/billing';

describe('vencimentos', () => {
  it('dias permitidos', () => expect([...DUE_DAYS]).toEqual([1, 5, 10, 15, 20, 25, 30]));
  it('meses curtos: dia 30 vira o último dia (fev 28/29)', () => {
    expect(dueIn(2027, 1, 30)).toBe('2027-02-28'); expect(dueIn(2028, 1, 30)).toBe('2028-02-29'); expect(dueIn(2027, 3, 30)).toBe('2027-04-30');
  });
  it('soma de meses igual ao Postgres', () => { expect(addMonths('2027-01-31', 1)).toBe('2027-02-28'); expect(addMonths('2026-12-15', 1)).toBe('2027-01-15'); });
  it('1ª cobrança respeita a mensalidade grátis (≥ 1 mês após a ativação)', () => {
    expect(firstChargeDate('2027-01-10', 10)).toBe('2027-02-10');
    expect(firstChargeDate('2027-01-10', 5)).toBe('2027-03-05');
    expect(firstChargeDate('2027-01-10', 15)).toBe('2027-02-15');
    expect(firstChargeDate('2027-01-31', 30)).toBe('2027-02-28');
    expect(firstChargeDate('2027-01-30', 1)).toBe('2027-03-01');
    expect(firstChargeDate('2026-12-20', 1)).toBe('2027-02-01');
  });
  it.each([12, 24])('cronograma de %i meses: 1 grátis + (prazo−1) cobranças mensais consecutivas', (term) => {
    const s = billingSchedule('2027-01-31', 30, term, 4990);
    expect(s).toHaveLength(term); expect(s[0]).toEqual({ installment: 1, due_date: '2027-01-31', amount: 0, waived: true });
    expect(s.slice(1).every((x) => x.amount === 4990)).toBe(true);
    expect(s[1].due_date).toBe('2027-02-28'); expect(s[2].due_date).toBe('2027-03-30');
    for (let i = 2; i < s.length; i++) expect(s[i].due_date > s[i - 1].due_date).toBe(true);
  });
});
