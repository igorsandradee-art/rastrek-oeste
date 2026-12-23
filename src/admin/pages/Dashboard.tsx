import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Handshake, BadgeCheck, Wallet, Wrench, Car, TrendingUp, PiggyBank, Clock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Card, Spinner, Segmented, Notice } from '@/components/ui';
import { fmtBRL, fmtPct } from '@/shared/money';
import { PageHeader, Stat } from '../components';
import { useAdmin, useData } from '../ctx';

/** Barras verticais de uma série (sem legenda), com tooltip ao passar o mouse. */
function DailyBars({ data }: { data: { label: string; value: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const W = 720, H = 180, pad = 24, bw = (W - pad) / data.length;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H + 22}`} className="w-full" role="img" aria-label="Orçamentos por dia">
        {[0.5, 1].map((g) => <line key={g} x1={pad} x2={W} y1={H - H * g * 0.92} y2={H - H * g * 0.92} stroke="rgba(255,255,255,0.06)" />)}
        <text x={0} y={H - H * 0.92 + 4} fontSize="10" fill="#6b6f78">{max}</text>
        <line x1={pad} x2={W} y1={H} y2={H} stroke="rgba(255,255,255,0.15)" />
        {data.map((d, i) => {
          const h = (d.value / max) * H * 0.92; const x = pad + i * bw + 1; const w = Math.max(2, bw - 2);
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={pad + i * bw} y={0} width={bw} height={H} fill="transparent" />
              {d.value > 0 && <path d={`M${x},${H} V${H - h + Math.min(4, h)} Q${x},${H - h} ${x + Math.min(4, w / 2)},${H - h} H${x + w - Math.min(4, w / 2)} Q${x + w},${H - h} ${x + w},${H - h + Math.min(4, h)} V${H} Z`} fill={hover === i ? '#ffd56b' : '#fdb813'} />}
              {i % Math.ceil(data.length / 8) === 0 && <text x={pad + i * bw + bw / 2} y={H + 15} fontSize="10" textAnchor="middle" fill="#6b6f78">{d.label}</text>}
            </g>
          );
        })}
      </svg>
      {hover != null && (
        <div className="pointer-events-none absolute -top-2 rounded-lg border border-white/10 bg-ink-850 px-2.5 py-1.5 text-xs shadow-xl" style={{ left: `${((24 + (hover + 0.5) * ((720 - 24) / data.length)) / 720) * 100}%`, transform: 'translateX(-50%)' }}>
          <p className="text-ink-300">{data[hover].label}</p><p className="font-semibold text-white">{data[hover].value} orçamento(s)</p>
        </div>
      )}
    </div>
  );
}

function Funnel({ steps }: { steps: { label: string; value: number }[] }) {
  const max = Math.max(1, steps[0]?.value ?? 1);
  return (
    <div className="space-y-2.5">
      {steps.map((s, i) => (
        <div key={s.label} title={`${s.label}: ${s.value}`}>
          <div className="mb-1 flex justify-between text-xs"><span className="text-ink-200">{s.label}</span><span className="text-ink-300">{s.value}{i > 0 && steps[0].value ? ` · ${fmtPct(Math.round((s.value / steps[0].value) * 10000))}` : ''}</span></div>
          <div className="h-2.5 rounded-full bg-white/5"><div className="h-full rounded-full bg-gold-500" style={{ width: `${Math.max(s.value ? 2 : 0, (s.value / max) * 100)}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const { tenant, can } = useAdmin();
  const [range, setRange] = useState<30 | 90 | 365>(30);
  const since = new Date(Date.now() - range * 86400000).toISOString();
  const quotes = useData(() => supabase.from('quotes').select('id,created_at,quote_status,pipeline_stage,partner_status,contract_status,payment_status,installation_status,client_status,monthly_total_cents,selected_tier').eq('tenant_id', tenant!.id).gte('created_at', since).limit(10000), [tenant?.id, range]);
  const totals = useData(async () => {
    const t = tenant!.id;
    const [active, pv, proofs, inst, pays, actQ] = await Promise.all([
      supabase.from('vehicles').select('id', { count: 'exact', head: true }).eq('tenant_id', t).eq('status', 'active'),
      supabase.from('partner_validations').select('id', { count: 'exact', head: true }).eq('tenant_id', t).eq('status', 'pending'),
      supabase.from('payments').select('id', { count: 'exact', head: true }).eq('tenant_id', t).in('status', ['proof_received', 'in_review']),
      supabase.from('installations').select('id,status').eq('tenant_id', t).in('status', ['to_schedule', 'scheduled']),
      supabase.from('payments').select('amount_cents,status,approved_at,due_date').eq('tenant_id', t).limit(20000),
      supabase.from('quotes').select('id,monthly_total_cents,selected_tier').eq('tenant_id', t).eq('client_status', 'active').limit(10000),
    ]);
    let investment = 0, result = 0, capitalAvail = 0, unitInvest = 0;
    if (can('owner', 'financial')) {
      const c = (await supabase.from('tenant_costs').select('capital_available_cents,equipment_cents,installation_cents,other_per_vehicle_cents').eq('tenant_id', t).maybeSingle()).data as any;
      if (c) { capitalAvail = Number(c.capital_available_cents ?? 0); unitInvest = Number(c.equipment_cents) + Number(c.installation_cents) + Number(c.other_per_vehicle_cents ?? 0); }
    }
    if (can('owner', 'financial') && actQ.data?.length) {
      const fin = await supabase.from('quote_financials').select('quote_id,snapshot').in('quote_id', actQ.data.map((q: any) => q.id));
      for (const f of fin.data ?? []) { const q: any = actQ.data.find((x: any) => x.id === f.quote_id); const tr = (f as any).snapshot?.result?.tiers?.[q?.selected_tier ?? 'essencial']; investment += tr?.internal?.investment ?? 0; result += tr?.internal?.result ?? 0; }
    }
    const p = (pays.data ?? []) as any[];
    const today = new Date().toISOString().slice(0, 10), in7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const open = p.filter((x) => ['awaiting', 'rejected'].includes(x.status));
    const overdue = open.filter((x) => x.due_date && x.due_date < today);
    const pendingInst = (inst.data ?? []).length;
    return { data: {
      overdueCount: overdue.length, overdueAmount: overdue.reduce((s, x) => s + Number(x.amount_cents), 0),
      dueSoon: open.filter((x) => x.due_date && x.due_date >= today && x.due_date <= in7).length,
      defaultRateBp: p.length ? Math.round((overdue.length / Math.max(1, p.filter((x) => x.due_date && x.due_date < today).length)) * 10000) : 0,
      capitalNeeded: pendingInst * unitInvest, capitalAvail,
      activeVehicles: active.count ?? 0, pendingValidations: pv.count ?? 0, proofs: proofs.count ?? 0,
      toSchedule: (inst.data ?? []).filter((i: any) => i.status === 'to_schedule').length, scheduled: (inst.data ?? []).filter((i: any) => i.status === 'scheduled').length,
      received: p.filter((x) => x.status === 'approved').reduce((s, x) => s + Number(x.amount_cents), 0),
      expected: p.filter((x) => ['awaiting', 'proof_received', 'in_review', 'rejected'].includes(x.status)).reduce((s, x) => s + Number(x.amount_cents), 0),
      mrr: (actQ.data ?? []).reduce((s: number, q: any) => s + Number(q.monthly_total_cents ?? 0), 0), activeClients: actQ.data?.length ?? 0, investment, result,
    }, error: null };
  }, [tenant?.id]);

  const q = (quotes.data as any[]) ?? [];
  const daily = useMemo(() => {
    const days = range <= 30 ? range : range <= 90 ? 90 : 365; const step = days > 90 ? 7 : 1;
    const buckets: { label: string; value: number }[] = [];
    for (let i = days - 1; i >= 0; i -= step) {
      const d0 = new Date(Date.now() - i * 86400000); d0.setHours(0, 0, 0, 0); const d1 = new Date(d0.getTime() + step * 86400000);
      buckets.push({ label: d0.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }), value: q.filter((x) => { const c = new Date(x.created_at); return c >= d0 && c < d1; }).length });
    }
    return buckets;
  }, [q, range]);
  const t = totals.data as any;
  const won = q.filter((x) => ['won'].includes(x.quote_status) || x.client_status === 'active').length;
  const negotiating = q.filter((x) => ['contato', 'negociacao', 'contratacao'].includes(x.pipeline_stage)).length;
  const contracts = q.filter((x) => x.contract_status === 'accepted').length;

  return (
    <div>
      <PageHeader title="Visão geral" subtitle="Indicadores comerciais e financeiros. Receita prevista e recebimentos reais são separados."
        actions={<Segmented value={range} onChange={setRange} options={[{ value: 30, label: '30 dias' }, { value: 90, label: '90 dias' }, { value: 365, label: '12 meses' }]} />} />
      {quotes.loading || !t ? <div className="flex justify-center p-20"><Spinner /></div> : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Leads / orçamentos" value={q.length} hint={`no período`} icon={<FileText className="size-4" />} />
            <Stat label="Em negociação" value={negotiating} icon={<Handshake className="size-4" />} />
            <Stat label="Conversão" value={q.length ? fmtPct(Math.round((won / q.length) * 10000)) : '—'} hint={`${won} fechados · ${contracts} contratos aceitos`} icon={<TrendingUp className="size-4" />} tone="gold" />
            <Stat label="Pendências" value={t.pendingValidations + t.proofs + t.toSchedule} hint={<span className="space-x-2"><Link className="hover:text-white" to="/admin/validacoes">{t.pendingValidations} validações</Link><Link className="hover:text-white" to="/admin/pagamentos">{t.proofs} comprovantes</Link><Link className="hover:text-white" to="/admin/instalacoes">{t.toSchedule} a agendar</Link></span>} icon={<Clock className="size-4" />} tone="amber" />
            <Stat label="Clientes ativos" value={t.activeClients} hint={`${t.activeVehicles} veículos rastreados`} icon={<Car className="size-4" />} tone="green" />
            <Stat label="MRR (receita recorrente)" value={fmtBRL(t.mrr)} hint="mensalidades de clientes ativos" icon={<TrendingUp className="size-4" />} tone="gold" />
            <Stat label="Recebido (confirmado)" value={fmtBRL(t.received)} hint={`Previsto em aberto: ${fmtBRL(t.expected)}`} icon={<Wallet className="size-4" />} tone="green" />
            <Stat label="Instalações agendadas" value={t.scheduled} icon={<Wrench className="size-4" />} />
            {can('owner', 'financial') && <>
              <Stat label="Investimento em equipamentos/instalação" value={fmtBRL(t.investment)} hint="clientes ativos" icon={<PiggyBank className="size-4" />} />
              <Stat label="Resultado contratual estimado" value={fmtBRL(t.result)} hint="soma dos contratos ativos" icon={<BadgeCheck className="size-4" />} tone="green" />
            </>}
          </div>
          {can('owner', 'financial') && (() => {
            const al: string[] = [];
            if (t.overdueCount) al.push(`${t.overdueCount} pagamento(s) vencido(s): ${fmtBRL(t.overdueAmount)} (inadimplência ${fmtPct(t.defaultRateBp)} dos vencidos).`);
            if (t.dueSoon) al.push(`${t.dueSoon} pagamento(s) vencem nos próximos 7 dias.`);
            if (t.capitalAvail > 0 && t.capitalNeeded > t.capitalAvail) al.push(`Capital insuficiente: instalações pendentes exigem ${fmtBRL(t.capitalNeeded)}, disponível ${fmtBRL(t.capitalAvail)}.`);
            return al.length ? <Notice tone="warn" title="Alertas financeiros" className="mb-6">{al.map((a) => <p key={a}>{a}</p>)}</Notice> : null;
          })()}
          <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
            <Card className="p-5"><p className="mb-4 font-semibold">Orçamentos {range > 90 ? 'por semana' : 'por dia'}</p><DailyBars data={daily} /></Card>
            <Card className="p-5">
              <p className="mb-4 font-semibold">Funil do período</p>
              <Funnel steps={[
                { label: 'Orçamentos', value: q.length },
                { label: 'Pediram contratação', value: q.filter((x) => x.selected_tier).length },
                { label: 'Contrato aceito', value: contracts },
                { label: 'Pagamento confirmado', value: q.filter((x) => x.payment_status === 'approved').length },
                { label: 'Instalados / ativos', value: q.filter((x) => x.installation_status === 'done').length },
              ]} />
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
