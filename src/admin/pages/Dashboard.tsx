import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Handshake, BadgeCheck, Wallet, Wrench, Car, TrendingUp, PiggyBank, Clock, AlertTriangle, Receipt, Boxes, LifeBuoy, UserPlus, FilePlus2, FileSignature } from 'lucide-react';
import { franchiseTotal } from '@/shared/pricing';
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

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section aria-label={title}><h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-ink-400">{title}</h2><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{children}</div></section>;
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
    const [veh, pv, proofs, inst, pays, actQ, stock, tickets, fleetQ, accepted] = await Promise.all([
      supabase.from('vehicles').select('status,monthly_cents').eq('tenant_id', t).limit(50000),
      supabase.from('partner_validations').select('id', { count: 'exact', head: true }).eq('tenant_id', t).eq('status', 'pending'),
      supabase.from('payments').select('id', { count: 'exact', head: true }).eq('tenant_id', t).in('status', ['proof_received', 'in_review']),
      supabase.from('installations').select('id,status').eq('tenant_id', t).in('status', ['to_schedule', 'scheduled']),
      supabase.from('payments').select('amount_cents,status,approved_at,due_date,kind').eq('tenant_id', t).limit(50000),
      supabase.from('quotes').select('id,monthly_total_cents,selected_tier').eq('tenant_id', t).eq('client_status', 'active').limit(10000),
      supabase.from('equipment_stock').select('kind,status').eq('tenant_id', t).limit(50000),
      supabase.from('tickets').select('status,priority,due_at').eq('tenant_id', t).in('status', ['aberto', 'em_andamento', 'aguardando_cliente']).limit(5000),
      supabase.from('quotes').select('id,pricing,fleet_approved_at,contract_status,quote_status').eq('tenant_id', t).is('fleet_approved_at', null).eq('contract_status', 'not_started').neq('quote_status', 'lost').limit(2000),
      supabase.from('quotes').select('contract_total_cents,monthly_total_cents').eq('tenant_id', t).eq('contract_status', 'accepted').limit(10000),
    ]);
    let investment = 0, result = 0, capitalAvail = 0, unitInvest = 0, fixedMonthly = 0, unitRecurring = 0;
    if (can('owner', 'financial')) {
      const c = (await supabase.from('tenant_costs').select('*').eq('tenant_id', t).maybeSingle()).data as any;
      if (c) {
        capitalAvail = Number(c.capital_available_cents ?? 0); unitInvest = Number(c.equipment_cents) + Number(c.installation_cents) + Number(c.other_per_vehicle_cents ?? 0);
        fixedMonthly = franchiseTotal(c) + Number(c.other_fixed_monthly_cents ?? 0) + Number(c.extra_fixed_monthly_cents ?? 0);
        unitRecurring = Number(c.chip_unit_monthly_cents ?? 0) + Number(c.maintenance_monthly_cents ?? 0);
      }
    }
    if (can('owner', 'financial') && actQ.data?.length) {
      const fin = await supabase.from('quote_financials').select('quote_id,snapshot').in('quote_id', actQ.data.map((q: any) => q.id));
      for (const f of fin.data ?? []) { const q: any = actQ.data.find((x: any) => x.id === f.quote_id); const tr = (f as any).snapshot?.result?.tiers?.[q?.selected_tier ?? 'essencial']; investment += tr?.internal?.investment ?? 0; result += tr?.internal?.result ?? 0; }
    }
    const p = (pays.data ?? []) as any[]; const vs = (veh.data ?? []) as any[]; const st = (stock.data ?? []) as any[];
    const today = new Date().toISOString().slice(0, 10), in7 = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const open = p.filter((x) => ['awaiting', 'rejected'].includes(x.status));
    const overdue = open.filter((x) => x.due_date && x.due_date < today);
    const dueBefore = p.filter((x) => x.due_date && x.due_date < today && x.status !== 'waived' && x.status !== 'cancelled');
    const active = vs.filter((v) => v.status === 'active');
    // Receita recorrente: mensalidade de cada veículo ativo (cobrança individual); fallback para contratos antigos.
    const mrrVehicles = active.reduce((s, v) => s + Number(v.monthly_cents ?? 0), 0);
    const mrr = mrrVehicles || (actQ.data ?? []).reduce((s: number, q: any) => s + Number(q.monthly_total_cents ?? 0), 0);
    const expenses = fixedMonthly + unitRecurring * active.length;
    const fleetPending = ((fleetQ.data ?? []) as any[]).filter((q) => (q.pricing?.totalVehicles ?? 0) >= 10).length;
    return { data: {
      overdueCount: overdue.length, overdueAmount: overdue.reduce((s, x) => s + Number(x.amount_cents), 0),
      dueSoon: open.filter((x) => x.due_date && x.due_date >= today && x.due_date <= in7).length,
      defaultRateBp: dueBefore.length ? Math.round((overdue.length / dueBefore.length) * 10000) : 0,
      capitalNeeded: (inst.data ?? []).length * unitInvest, capitalAvail,
      activeVehicles: active.length, pendingData: vs.filter((v) => v.status === 'pending_data').length, pendingInstall: vs.filter((v) => v.status === 'pending_install').length,
      pendingValidations: pv.count ?? 0, proofs: proofs.count ?? 0, fleetPending,
      toSchedule: (inst.data ?? []).filter((i: any) => i.status === 'to_schedule').length, scheduled: (inst.data ?? []).filter((i: any) => i.status === 'scheduled').length,
      receivedAll: p.filter((x) => x.status === 'approved').reduce((s, x) => s + Number(x.amount_cents), 0),
      receivedPeriod: p.filter((x) => x.status === 'approved' && x.approved_at && x.approved_at >= since).reduce((s, x) => s + Number(x.amount_cents), 0),
      expected: p.filter((x) => ['awaiting', 'proof_received', 'in_review', 'rejected'].includes(x.status)).reduce((s, x) => s + Number(x.amount_cents), 0),
      contractsValue: ((accepted.data ?? []) as any[]).reduce((s, q) => s + Number(q.contract_total_cents ?? 0), 0), contractsCount: accepted.data?.length ?? 0,
      mrr, activeClients: actQ.data?.length ?? 0, investment, result, expenses, profitMonthly: mrr - expenses,
      trackersFree: st.filter((x) => x.kind === 'tracker' && x.status === 'in_stock').length, chipsFree: st.filter((x) => x.kind === 'chip' && x.status === 'in_stock').length,
      defective: st.filter((x) => x.status === 'defective').length,
      ticketsOpen: (tickets.data ?? []).length, ticketsLate: ((tickets.data ?? []) as any[]).filter((x) => x.due_at && x.due_at < new Date().toISOString()).length,
    }, error: null };
  }, [tenant?.id, range]);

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
      <PageHeader title="Início" actions={<Segmented value={range} onChange={setRange} options={[{ value: 30, label: '30 dias' }, { value: 90, label: '90 dias' }, { value: 365, label: '12 meses' }]} />} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([['Novo cliente', '/admin/novo-cliente', UserPlus, ['owner', 'commercial']], ['Novo orçamento', '/admin/orcamentos/novo', FilePlus2, ['owner', 'commercial']],
          ['Gerar contrato', '/admin/contratos', FileSignature, ['owner', 'commercial', 'financial']], ['Registrar pagamento', '/admin/pagamentos', Wallet, ['owner', 'financial']]] as const)
          .filter(([, , , r]) => can(...(r as any))).map(([l, to, I], i) => (
            <Link key={l} to={to} className={`focus-ring flex items-center gap-3 rounded-2xl border p-4 font-semibold transition hover:-translate-y-0.5 ${i === 0 ? 'border-gold-500/60 bg-gold-500 text-black' : 'border-white/10 bg-ink-900 hover:border-gold-500/50'}`}>
              <I className="size-5 shrink-0" /><span className="text-sm sm:text-base">{l}</span>
            </Link>
          ))}
      </div>
      {quotes.loading || !t ? <div className="flex justify-center p-20"><Spinner /></div> : (
        <div className="space-y-6">
          <Section title="Resumo">
            <Stat label="Clientes ativos" value={t.activeClients} icon={<Car className="size-4" />} tone="green" />
            <Stat label="Veículos ativos" value={t.activeVehicles} hint={t.pendingInstall + t.pendingData ? `${t.pendingInstall + t.pendingData} aguardando` : undefined} icon={<Car className="size-4" />} />
            <Stat label="Receita no período" value={fmtBRL(t.receivedPeriod)} hint={`Recorrente: ${fmtBRL(t.mrr)}/mês`} icon={<Wallet className="size-4" />} tone="gold" />
            <Stat label="Inadimplência" value={fmtBRL(t.overdueAmount)} hint={`${t.overdueCount} vencido(s)`} icon={<AlertTriangle className="size-4" />} tone={t.overdueCount ? 'amber' : undefined} />
            {can('owner', 'financial') && <Stat label="Despesas/mês" value={fmtBRL(t.expenses)} hint="estimado" icon={<Receipt className="size-4" />} />}
            {can('owner', 'financial') && <Stat label="Lucro mensal" value={fmtBRL(t.profitMonthly)} hint="estimado" icon={<BadgeCheck className="size-4" />} tone={t.profitMonthly >= 0 ? 'green' : 'amber'} />}
          </Section>
          {(() => {
            const pend = ([[['Comprovante a conferir', 'Comprovantes a conferir'], t.proofs, '/admin/pagamentos'], [['Validação de parceiro', 'Validações de parceiro'], t.pendingValidations, '/admin/validacoes'],
              [['Frota aguardando aprovação', 'Frotas aguardando aprovação'], t.fleetPending, '/admin/orcamentos'], [['Instalação a agendar', 'Instalações a agendar'], t.toSchedule, '/admin/instalacoes'],
              [['Veículo sem cadastro', 'Veículos sem cadastro'], t.pendingData, '/admin/veiculos'], [['Atendimento em aberto', 'Atendimentos em aberto'], t.ticketsOpen, '/admin/tickets']] as const)
              .filter(([, n]) => n > 0).map(([w, n, to]) => [n === 1 ? w[0] : w[1], n, to] as const);
            return (
              <Card className="p-5">
                <p className="mb-3 font-semibold">Pendências prioritárias</p>
                {pend.length ? <div className="flex flex-wrap gap-2 text-sm">{pend.map(([l, n, to]) => (
                  <Link key={l} to={to} className="focus-ring inline-flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-amber-100 transition hover:border-gold-500/50"><span className="font-semibold">{n}</span>{l}</Link>
                ))}</div> : <p className="text-sm text-ink-400">Nenhuma pendência no momento.</p>}
              </Card>
            );
          })()}
          <details className="group">
            <summary className="cursor-pointer list-none text-sm font-semibold text-ink-300 hover:text-white"><span className="group-open:hidden">Ver indicadores detalhados ›</span><span className="hidden group-open:inline">Ocultar indicadores detalhados</span></summary>
            <div className="mt-6 space-y-6">
          <Section title="Comercial">
            <Stat label="Propostas no período" value={q.length} hint={`${negotiating} em negociação`} icon={<FileText className="size-4" />} />
            <Stat label="Conversão" value={q.length ? fmtPct(Math.round((won / q.length) * 10000)) : '—'} hint={`${won} fechadas no período`} icon={<TrendingUp className="size-4" />} tone="gold" />
            <Stat label="Contratos aceitos" value={t.contractsCount} hint={`Valor contratado: ${fmtBRL(t.contractsValue)}`} icon={<Handshake className="size-4" />} />
            <Stat label="Clientes ativos" value={t.activeClients} hint={`${t.activeVehicles} veículos rastreados`} icon={<Car className="size-4" />} tone="green" />
          </Section>
          <Section title="Financeiro">
            <Stat label="Recebido no período" value={fmtBRL(t.receivedPeriod)} hint={`Total confirmado: ${fmtBRL(t.receivedAll)}`} icon={<Wallet className="size-4" />} tone="green" />
            <Stat label="Receita recorrente (MRR)" value={fmtBRL(t.mrr)} hint="mensalidades dos veículos ativos" icon={<TrendingUp className="size-4" />} tone="gold" />
            <Stat label="A receber (em aberto)" value={fmtBRL(t.expected)} hint={`${t.dueSoon} vencem em 7 dias`} icon={<Clock className="size-4" />} />
            <Stat label="Inadimplência" value={fmtBRL(t.overdueAmount)} hint={`${t.overdueCount} vencido(s) · ${fmtPct(t.defaultRateBp)} dos vencimentos`} icon={<AlertTriangle className="size-4" />} tone={t.overdueCount ? 'amber' : undefined} />
          </Section>
          {can('owner', 'financial') && <Section title="Resultado (estimado)">
            <Stat label="Despesas recorrentes/mês" value={fmtBRL(t.expenses)} hint="franquia, fixos e chips dos veículos ativos" icon={<Receipt className="size-4" />} />
            <Stat label="Lucro mensal estimado" value={fmtBRL(t.profitMonthly)} hint="MRR − despesas recorrentes" icon={<BadgeCheck className="size-4" />} tone={t.profitMonthly >= 0 ? 'green' : 'amber'} />
            <Stat label="Resultado contratual" value={fmtBRL(t.result)} hint="soma dos contratos ativos" icon={<BadgeCheck className="size-4" />} />
            <Stat label="Investimento" value={fmtBRL(t.investment)} hint={t.capitalAvail ? `Capital disponível: ${fmtBRL(t.capitalAvail)}` : 'equipamentos e instalação'} icon={<PiggyBank className="size-4" />} />
          </Section>}
          <Section title="Operação e estoque">
            <Stat label="Rastreadores disponíveis" value={t.trackersFree} hint={`${t.chipsFree} chips · ${t.defective} com defeito`} icon={<Boxes className="size-4" />} tone={t.trackersFree < t.pendingInstall + t.pendingData ? 'amber' : undefined} />
            <Stat label="Instalações" value={t.scheduled} hint={`agendadas · ${t.toSchedule} a agendar`} icon={<Wrench className="size-4" />} />
            <Stat label="Veículos aguardando" value={t.pendingInstall + t.pendingData} hint={`${t.pendingData} sem cadastro · ${t.pendingInstall} a instalar`} icon={<Car className="size-4" />} />
            <Stat label="Tickets abertos" value={t.ticketsOpen} hint={t.ticketsLate ? `${t.ticketsLate} com prazo vencido` : 'nenhum atrasado'} icon={<LifeBuoy className="size-4" />} tone={t.ticketsLate ? 'amber' : undefined} />
          </Section>
          {can('owner', 'financial') && (() => {
            const al: string[] = [];
            if (t.capitalAvail > 0 && t.capitalNeeded > t.capitalAvail) al.push(`Capital insuficiente: instalações pendentes exigem ${fmtBRL(t.capitalNeeded)}, disponível ${fmtBRL(t.capitalAvail)}.`);
            return al.length ? <Notice tone="warn" title="Alerta financeiro">{al.map((a) => <p key={a}>{a}</p>)}</Notice> : null;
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
          </details>
        </div>
      )}
    </div>
  );
}
