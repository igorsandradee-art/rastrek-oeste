const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const fmtBRL = (cents: number | null | undefined) => brl.format((cents ?? 0) / 100);
export const fmtPct = (bp: number) => `${(bp / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
/** Converte "1.234,56" / "1234.56" / "129,90" em centavos inteiros, sem erro de ponto flutuante. */
export function parseBRL(input: string | number): number {
  if (typeof input === 'number') return Math.round(input * 100);
  const s = input.replace(/[^\d,.-]/g, '');
  if (!s) return 0;
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.');
  const decSep = lastComma > lastDot ? ',' : lastDot > -1 && s.length - lastDot - 1 <= 2 ? '.' : null;
  let intPart = s, dec = '';
  if (decSep) { const i = s.lastIndexOf(decSep); intPart = s.slice(0, i); dec = s.slice(i + 1); }
  intPart = intPart.replace(/[.,]/g, '');
  const neg = intPart.startsWith('-'); intPart = intPart.replace('-', '');
  const cents = parseInt(intPart || '0', 10) * 100 + parseInt((dec + '00').slice(0, 2), 10);
  return neg ? -cents : cents;
}
export const centsToInput = (c: number | null | undefined) => ((c ?? 0) / 100).toFixed(2).replace('.', ',');
