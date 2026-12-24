// Vencimentos das mensalidades — mesma regra das funções SQL due_date_in / first_charge_date.
export const DUE_DAYS = [1, 5, 10, 15, 20, 25, 30] as const;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (s: string) => new Date(s + 'T00:00:00Z');
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
/** Dia de vencimento dentro do mês (meses curtos: último dia). m = 0..11 */
export const dueIn = (y: number, m: number, day: number) => iso(new Date(Date.UTC(y, m, Math.min(day, lastDay(y, m)))));
/** Soma meses como o Postgres (date + interval 'n month'): fixa no último dia quando o mês é mais curto. */
export function addMonths(date: string, n: number) {
  const d = utc(date); const y = d.getUTCFullYear(), m = d.getUTCMonth() + n;
  const ty = y + Math.floor(m / 12), tm = ((m % 12) + 12) % 12;
  return iso(new Date(Date.UTC(ty, tm, Math.min(d.getUTCDate(), lastDay(ty, tm)))));
}
/** 1ª cobrança: primeiro vencimento no dia escolhido a partir de 1 mês após a ativação (1ª mensalidade grátis). */
export function firstChargeDate(activation: string, day: number) {
  const base = addMonths(activation, 1); const b = utc(base);
  let d = dueIn(b.getUTCFullYear(), b.getUTCMonth(), day);
  if (d < base) { const n = utc(addMonths(base, 1)); d = dueIn(n.getUTCFullYear(), n.getUTCMonth(), day); }
  return d;
}
export interface Installment { installment: number; due_date: string; amount: number; waived: boolean }
/** Cronograma completo: parcela 1 grátis na ativação; parcelas 2..prazo mensais no dia escolhido. */
export function billingSchedule(activation: string, day: number, term: number, monthly: number): Installment[] {
  const first = utc(firstChargeDate(activation, day));
  const out: Installment[] = [{ installment: 1, due_date: activation, amount: 0, waived: true }];
  for (let i = 2; i <= term; i++) {
    const t = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + (i - 2), 1));
    out.push({ installment: i, due_date: dueIn(t.getUTCFullYear(), t.getUTCMonth(), day), amount: monthly, waived: false });
  }
  return out;
}
