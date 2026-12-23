import { useMemo, useState } from 'react';
import { Plus, Trash2, AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { Card, Button, Input, Select, Badge, Field, Notice, cx } from '@/components/ui';
import { fmtBRL, fmtPct, parseBRL, centsToInput } from '@/shared/money';
import { priceQuote, realUnitMonthly, fixedRecurring, type PricingConfig, type Tier, type Channel, type MarginStatus, type VolumeTier } from '@/shared/pricing';

export const STATUS_BADGE: Record<MarginStatus, JSX.Element> = {
  healthy: <Badge tone="green"><CheckCircle2 className="size-3" /> Saudável</Badge>,
  approval: <Badge tone="amber"><AlertTriangle className="size-3" /> Aprovação</Badge>,
  blocked: <Badge tone="red"><XCircle className="size-3" /> Bloqueado</Badge>,
};

export type TierRow = Omit<VolumeTier, 'category_id'> & { id?: string; category_id: string; _new?: boolean; _del?: boolean };

/** Editor visual da tabela progressiva por quantidade (ex.: caminhões). */
export function VolumeTiersEditor({ categories, rows, setRows, disabled }: { categories: any[]; rows: TierRow[]; setRows: (r: TierRow[]) => void; disabled?: boolean }) {
  const [cat, setCat] = useState<string>(() => rows[0]?.category_id ?? categories[0]?.id ?? '');
  const list = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.category_id === cat && !r._del).sort((a, b) => a.r.min_qty - b.r.min_qty);
  const upd = (i: number, patch: Partial<TierRow>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  // Checagens: faixas contínuas, sem sobreposição e total do contrato nunca menor ao aumentar a quantidade.
  const issues = useMemo(() => {
    const out: string[] = []; const L = list.map((x) => x.r);
    L.forEach((r, k) => {
      if (k === 0 && r.min_qty !== 1) out.push('A primeira faixa deve começar em 1.');
      const nx = L[k + 1];
      if (nx && (r.max_qty == null || r.max_qty + 1 !== nx.min_qty)) out.push(`Faixa ${r.min_qty}–${r.max_qty ?? '+'} não encosta na próxima (${nx.min_qty}).`);
      if (nx) {
        for (const term of [12, 24]) {
          const m = (x: TierRow) => (term >= 24 && x.monthly_24_cents ? x.monthly_24_cents : x.monthly_cents);
          const tot = (x: TierRow, q: number) => (x.adhesion_cents + m(x) * (term - 1)) * q;
          if (tot(nx, nx.min_qty) < tot(r, nx.min_qty - 1)) out.push(`${term} meses: total de ${nx.min_qty} veículos fica menor que o de ${nx.min_qty - 1}; a proposta irá para análise manual.`);
        }
      }
    });
    return out;
  }, [list]);
  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Categoria"><Select value={cat} onChange={(e) => setCat(e.target.value)} className="h-10 w-56 text-sm">{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        {!disabled && <Button variant="outline" size="sm" icon={<Plus className="size-4" />} onClick={() => { const last = list[list.length - 1]?.r; const min = last ? (last.max_qty ?? last.min_qty) + 1 : 1; setRows([...rows, { category_id: cat, min_qty: min, max_qty: null, adhesion_cents: last?.adhesion_cents ?? 0, monthly_cents: last?.monthly_cents ?? 0, active: true, _new: true }]); }}>Adicionar faixa</Button>}
      </div>
      <p className="mb-3 text-sm text-ink-300">Valores unitários da condição convencional. Parceiros (XGS) recebem automaticamente a melhor condição elegível entre a faixa e o preço do parceiro, sem acumular descontos.</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] text-sm">
          <thead><tr className="text-left text-xs text-ink-400"><th className="py-1">De</th><th>Até</th><th>Mensalidade 12 meses</th><th>Mensalidade 24 meses</th><th>Adesão unitária</th><th>Ativa</th><th /></tr></thead>
          <tbody>
            {list.map(({ r, i }) => (
              <tr key={(r.id ?? 'n') + i} className="border-t border-white/5">
                <td className="py-1.5 pr-2"><Input disabled={disabled} type="number" min={1} value={r.min_qty} onChange={(e) => upd(i, { min_qty: Math.max(1, Number(e.target.value) || 1) })} className="h-9 w-20" /></td>
                <td className="pr-2"><Input disabled={disabled} type="number" min={1} placeholder="sem limite" value={r.max_qty ?? ''} onChange={(e) => upd(i, { max_qty: e.target.value === '' ? null : Number(e.target.value) })} className="h-9 w-24" /></td>
                <td className="pr-2"><Input disabled={disabled} inputMode="decimal" key={'m' + r.monthly_cents} defaultValue={centsToInput(r.monthly_cents)} onBlur={(e) => upd(i, { monthly_cents: parseBRL(e.target.value) })} className="h-9 w-28 text-right" /></td>
                <td className="pr-2"><Input disabled={disabled} inputMode="decimal" placeholder="igual 12m" key={'m24' + r.monthly_24_cents} defaultValue={r.monthly_24_cents ? centsToInput(r.monthly_24_cents) : ''} onBlur={(e) => upd(i, { monthly_24_cents: e.target.value ? parseBRL(e.target.value) : null })} className="h-9 w-28 text-right" /></td>
                <td className="pr-2"><Input disabled={disabled} inputMode="decimal" key={'a' + r.adhesion_cents} defaultValue={centsToInput(r.adhesion_cents)} onBlur={(e) => upd(i, { adhesion_cents: parseBRL(e.target.value) })} className="h-9 w-28 text-right" /></td>
                <td><input type="checkbox" disabled={disabled} checked={r.active} onChange={(e) => upd(i, { active: e.target.checked })} aria-label="Faixa ativa" className="size-4 accent-[#d4a017]" /></td>
                <td>{!disabled && <button className="rounded-lg p-2 text-ink-300 hover:bg-white/5" aria-label="Remover faixa" onClick={() => upd(i, { _del: true })}><Trash2 className="size-4" /></button>}</td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan={7} className="py-4 text-center text-ink-300">Sem faixas: a categoria usa a tabela de preços normal.</td></tr>}
          </tbody>
        </table>
      </div>
      {issues.length > 0 && <Notice tone="warn" className="mt-4" title="Verifique as faixas">{issues.map((x) => <p key={x}>{x}</p>)}</Notice>}
    </Card>
  );
}

/** Simulador interno de rentabilidade e fluxo de caixa (nunca exibido ao cliente). */
export function ProfitSimulator({ cfg, categories }: { cfg: PricingConfig; categories: any[] }) {
  const autoCats = categories.filter((c) => c.active && c.pricing_mode === 'auto');
  const [cat, setCat] = useState(autoCats[0]?.id ?? '');
  const [tier, setTier] = useState<Tier>('essencial');
  const [channel, setChannel] = useState<Channel>('conventional');
  const [term, setTerm] = useState<number>(12);
  const [qty, setQty] = useState(1);
  const [disc, setDisc] = useState(0);
  const r = useMemo(() => priceQuote({ ...cfg, discountsEnabled: false }, { items: [{ key: 's', category_id: cat, quantity: qty }], channel, term, manualDiscountBp: disc * 100 }), [cfg, cat, qty, channel, term, disc]);
  const tr = r.tiers[tier]; const l = tr.lines[0];
  const c = cfg.costs; const fr = fixedRecurring(c); const real = realUnitMonthly(c);
  const defaultBp = c.default_bp ?? 0;
  // Fluxo de caixa mensal: mês 1 = adesão − custos iniciais − custo do mês gratuito; demais = mensalidade recebida (líquida de inadimplência) − custos.
  const flow = useMemo(() => {
    if (!l) return [];
    const rows: { m: number; prev: number; rec: number; cost: number; acc: number }[] = []; let acc = 0;
    const pct = c.tax_bp + c.commission_bp + c.reserve_bp;
    for (let m = 1; m <= term; m++) {
      const prev = m === 1 ? tr.adhesion : tr.monthly;
      const rec = Math.round(prev * (10000 - (m === 1 ? 0 : defaultBp)) / 10000);
      const cost = (m === 1 ? l.internal.unitCostUpfront * l.quantity : 0) + l.internal.unitRecurringMonthly * l.quantity + Math.round(prev * pct / 10000);
      acc += rec - cost; rows.push({ m, prev, rec, cost, acc });
    }
    return rows;
  }, [l, tr, term, c, defaultBp]);
  const breakEven = l && l.internal.unitRecurringMonthly < tr.monthly / Math.max(1, qty)
    ? Math.ceil(fr.total / Math.max(1, tr.monthly / Math.max(1, qty) - l.internal.unitRecurringMonthly)) : null;
  const capitalAvail = Number(c.capital_available_cents ?? 0);
  const alerts: string[] = [];
  if (l && tr.internal.status === 'blocked') alerts.push('Margem abaixo da mínima ou com prejuízo: contratação automática bloqueada.');
  if (l && tr.internal.status === 'approval') alerts.push('Margem entre a mínima e a saudável: exige aprovação administrativa.');
  if (capitalAvail > 0 && l && tr.internal.capital > capitalAvail) alerts.push(`Capital necessário (${fmtBRL(tr.internal.capital)}) maior que o capital disponível (${fmtBRL(capitalAvail)}).`);
  if (real > Number(c.op_monthly_essencial_cents)) alerts.push(`Custo real por veículo (${fmtBRL(real)}/mês) acima da provisão Essencial: a provisão foi recalculada automaticamente.`);
  if (defaultBp >= 500) alerts.push(`Inadimplência configurada elevada (${fmtPct(defaultBp)}).`);
  const terms = cfg.allowedTerms;
  return (
    <div className="space-y-6">
      <Card className="grid gap-4 p-5 sm:grid-cols-3 lg:grid-cols-6">
        <Field label="Categoria"><Select value={cat} onChange={(e) => setCat(e.target.value)} className="h-10 text-sm">{autoCats.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
        <Field label="Plano"><Select value={tier} onChange={(e) => setTier(e.target.value as Tier)} className="h-10 text-sm"><option value="essencial">Essencial</option><option value="premium">Premium</option></Select></Field>
        <Field label="Modalidade"><Select value={channel} onChange={(e) => setChannel(e.target.value as Channel)} className="h-10 text-sm"><option value="conventional">Convencional</option><option value="xgs">XGS</option></Select></Field>
        <Field label="Prazo"><Select value={term} onChange={(e) => setTerm(Number(e.target.value))} className="h-10 text-sm">{terms.map((t) => <option key={t} value={t}>{t} meses</option>)}</Select></Field>
        <Field label="Quantidade"><Input type="number" min={1} max={500} value={qty} onChange={(e) => setQty(Math.min(500, Math.max(1, Number(e.target.value) || 1)))} className="h-10" /></Field>
        <Field label="Prévia de desconto (%)" hint="Somente simulação."><Input type="number" min={0} max={30} value={disc} onChange={(e) => setDisc(Math.min(30, Math.max(0, Number(e.target.value) || 0)))} className="h-10" /></Field>
      </Card>
      {!l ? <Notice tone="warn">Sem preço automático para esta combinação ({tr.reason === 'invalid_term' ? 'prazo não permitido nesta modalidade' : tr.reason === 'fleet_custom' ? 'orçamento personalizado' : 'sem regra de preço'}).</Notice> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['Receita contratual', fmtBRL(tr.contractTotal), `adesão ${fmtBRL(tr.adhesion)} + ${fmtBRL(tr.monthly)} × ${term - 1}`],
              ['Investimento inicial', fmtBRL(tr.internal.investment), 'equipamento + instalação'],
              ['Capital necessário', fmtBRL(tr.internal.capital), 'inclui o 1º mês gratuito'],
              ['Resultado estimado', fmtBRL(tr.internal.result), `margem ${fmtPct(tr.internal.marginBp)}`],
              ['Payback', tr.internal.paybackMonths ? `${tr.internal.paybackMonths}º mês` : 'Não recupera', 'considerando custos e percentuais'],
              ['Custo mensal por veículo', fmtBRL(l.internal.unitRecurringMonthly), `custo real ${fmtBRL(real)}`],
              ['Ponto de equilíbrio', breakEven != null ? `${breakEven} veículos` : '—', `para cobrir ${fmtBRL(fr.total)}/mês de fixos`],
              ['Status', '', ''],
            ].map(([k, v, h]) => (
              <Card key={k} className="p-4"><p className="text-xs text-ink-300">{k}</p>{k === 'Status' ? <div className="mt-2">{STATUS_BADGE[tr.internal.status]}</div> : <p className="mt-1 text-xl font-bold">{v}</p>}<p className="text-xs text-ink-300">{h}</p></Card>
            ))}
          </div>
          {alerts.length > 0 && <Notice tone="warn" title="Alertas financeiros">{alerts.map((a) => <p key={a}>{a}</p>)}</Notice>}
          <Card className="overflow-x-auto p-5">
            <p className="mb-1 font-semibold">Fluxo de caixa previsto × recebido</p>
            <p className="mb-3 text-xs text-ink-300">Recebido considera inadimplência de {fmtPct(defaultBp)} a partir do 2º mês. Propostas não entram como venda: este fluxo é uma simulação.</p>
            <table className="w-full min-w-[560px] text-sm">
              <thead><tr className="text-left text-xs text-ink-400"><th className="py-1">Mês</th><th className="text-right">Faturamento previsto</th><th className="text-right">Recebimento</th><th className="text-right">Despesas</th><th className="text-right">Saldo acumulado</th></tr></thead>
              <tbody>{flow.map((f) => (
                <tr key={f.m} className="border-t border-white/5"><td className="py-1.5">{f.m}º{f.m === 1 ? ' (mensalidade grátis)' : ''}</td><td className="text-right">{fmtBRL(f.prev)}</td><td className="text-right">{fmtBRL(f.rec)}</td><td className="text-right">{fmtBRL(f.cost)}</td><td className={cx('text-right font-semibold', f.acc >= 0 ? 'text-emerald-300' : 'text-red-300')}>{fmtBRL(f.acc)}</td></tr>
              ))}</tbody>
            </table>
          </Card>
        </>
      )}
    </div>
  );
}
