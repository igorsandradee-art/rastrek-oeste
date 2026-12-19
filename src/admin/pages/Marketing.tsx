import { useEffect, useMemo, useState } from 'react';
import { Copy } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Card, Segmented, Button, Field, Input, Select, Notice, useToast } from '@/components/ui';
import { fmtBRL, fmtPct } from '@/shared/money';
import { priceQuote, type Channel } from '@/shared/pricing';
import { CrudPage, DataTable, PageHeader, Stat, type Col } from '../components';
import { useAdmin, useData } from '../ctx';
import { loadPricingCfg } from '../pricingCfg';

function Performance() {
  const { tenant } = useAdmin();
  const [days, setDays] = useState(90);
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const { data, loading } = useData(async () => {
    const [v, q] = await Promise.all([
      supabase.from('visits').select('ref_code,utm_source').eq('tenant_id', tenant!.id).gte('created_at', since).limit(50000),
      supabase.from('quotes').select('ref_code,utm_source,contract_status,payment_status,installation_status,monthly_total_cents,adhesion_total_cents').eq('tenant_id', tenant!.id).gte('created_at', since).limit(20000),
    ]);
    const key = (r: any) => r.ref_code || r.utm_source || 'direto';
    const m = new Map<string, any>();
    const get = (k: string) => m.get(k) ?? m.set(k, { id: k, channel: k, visits: 0, quotes: 0, contracts: 0, paid: 0, installs: 0, mrr: 0, adhesion: 0 }).get(k);
    (v.data ?? []).forEach((r) => get(key(r)).visits++);
    (q.data ?? []).forEach((r: any) => { const g = get(key(r)); g.quotes++; if (r.contract_status === 'accepted') g.contracts++; if (r.payment_status === 'approved') { g.paid++; g.adhesion += Number(r.adhesion_total_cents ?? 0); } if (r.installation_status === 'done') { g.installs++; g.mrr += Number(r.monthly_total_cents ?? 0); } });
    return { data: [...m.values()].sort((a, b) => b.quotes - a.quotes), error: null };
  }, [tenant?.id, days]);
  const cols: Col<any>[] = [
    { key: 'channel', label: 'Canal / ref' }, { key: 'visits', label: 'Visitas' }, { key: 'quotes', label: 'Orçamentos' },
    { key: 'conv', label: 'Visita→orçamento', value: (r) => (r.visits ? fmtPct(Math.round((r.quotes / r.visits) * 10000)) : '—') },
    { key: 'contracts', label: 'Contratos' }, { key: 'installs', label: 'Instalações' },
    { key: 'conv2', label: 'Orçamento→instalação', value: (r) => (r.quotes ? fmtPct(Math.round((r.installs / r.quotes) * 10000)) : '—') },
    { key: 'adhesion', label: 'Adesões recebidas', value: (r) => r.adhesion, render: (r) => fmtBRL(r.adhesion) }, { key: 'mrr', label: 'MRR gerado', value: (r) => r.mrr, render: (r) => fmtBRL(r.mrr) },
  ];
  return <div className="space-y-4"><Segmented value={days} onChange={setDays} options={[{ value: 30, label: '30 dias' }, { value: 90, label: '90 dias' }, { value: 365, label: '12 meses' }]} /><DataTable rows={data as any[]} loading={loading} cols={cols} exportName="desempenho-canais" /></div>;
}

function Growth() {
  const { tenant, can } = useAdmin();
  const [d, setD] = useState<Awaited<ReturnType<typeof loadPricingCfg>>>(null);
  const [p, setP] = useState({ base: 3500, conv: 3, perClient: 1.2, moto: 40, carro: 45, suv: 10, cam: 5, premium: 20, term: 24, channel: 'xgs' as Channel, months: 12 });
  useEffect(() => { if (tenant && can('owner', 'financial')) loadPricingCfg(tenant.id).then(setD); }, [tenant?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const out = useMemo(() => {
    if (!d) return null;
    const vehicles = Math.round(p.base * (p.conv / 100) * p.perClient);
    const slugs: [string, number][] = [['moto', p.moto], ['carro', p.carro], ['caminhonete-suv', p.suv], ['caminhao', p.cam]];
    let adhesion = 0, mrr = 0, invest = 0, result = 0, recurring = 0;
    for (const [slug, pct] of slugs) {
      const cat = d.categories.find((c: any) => c.slug === slug); if (!cat) continue;
      const qty = Math.round(vehicles * pct / 100); if (!qty) continue;
      for (const [tier, share] of [['essencial', 100 - (cat.premium_enabled ? p.premium : 0)], ['premium', cat.premium_enabled ? p.premium : 0]] as const) {
        const n = Math.round(qty * share / 100); if (!n) continue;
        const r = priceQuote({ ...d.cfg, discountsEnabled: false }, { items: [{ key: 'x', category_id: cat.id, quantity: n }], channel: p.channel, term: p.term });
        const t = r.tiers[tier]; if (!t.lines.length) continue;
        adhesion += t.adhesion; mrr += t.monthly; invest += t.internal.investment; result += t.internal.result; recurring += t.lines[0].internal.unitRecurringMonthly * n;
      }
    }
    const netMonthly = mrr - recurring;
    const payback = netMonthly > 0 ? Math.max(1, Math.ceil((invest - adhesion) / netMonthly) + 1) : null;
    return { vehicles, adhesion, mrr, invest, result, netMonthly, payback, capital: Math.max(0, invest - adhesion) };
  }, [d, p]);
  if (!can('owner', 'financial')) return <Notice tone="info">O simulador de crescimento usa custos internos e está disponível para proprietário e financeiro.</Notice>;
  const num = (k: keyof typeof p, label: string, suffix = '') => <Field label={label}><div className="relative"><Input type="number" value={p[k] as number} onChange={(e) => setP({ ...p, [k]: Number(e.target.value) })} />{suffix && <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-sm text-ink-400">{suffix}</span>}</div></Field>;
  return (
    <div className="space-y-6">
      <Card className="p-5">
        <p className="mb-4 font-semibold">Premissas — base XGS de 3.000 a 4.000 clientes</p>
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {num('base', 'Base de clientes')}{num('conv', 'Conversão', '%')}{num('perClient', 'Veículos por cliente')}
          <Field label="Prazo"><Select value={p.term} onChange={(e) => setP({ ...p, term: Number(e.target.value) })}>{(d?.cfg.allowedTerms ?? [12, 24]).map((t) => <option key={t} value={t}>{t} meses</option>)}</Select></Field>
          <Field label="Modalidade"><Select value={p.channel} onChange={(e) => setP({ ...p, channel: e.target.value as Channel })}><option value="xgs">XGS</option><option value="conventional">Convencional</option><option value="combo">Combo</option><option value="marte">Marte</option></Select></Field>
          {num('premium', 'Adesão ao Premium', '%')}
          {num('moto', 'Mix motos', '%')}{num('carro', 'Mix carros', '%')}{num('suv', 'Mix SUV/caminhonete', '%')}{num('cam', 'Mix caminhões', '%')}
        </div>
        {p.moto + p.carro + p.suv + p.cam !== 100 && <p className="mt-2 text-xs text-amber-300">O mix soma {p.moto + p.carro + p.suv + p.cam}% (ideal: 100%).</p>}
      </Card>
      {out && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Veículos" value={out.vehicles} /><Stat label="Investimento inicial" value={fmtBRL(out.invest)} hint="equipamento + instalação + demais" />
          <Stat label="Adesões a receber" value={fmtBRL(out.adhesion)} /><Stat label="Capital a recuperar" value={fmtBRL(out.capital)} tone="amber" />
          <Stat label="MRR" value={fmtBRL(out.mrr)} tone="gold" /><Stat label="Margem mensal (após recorrentes)" value={fmtBRL(out.netMonthly)} hint={out.mrr ? fmtPct(Math.round((out.netMonthly / out.mrr) * 10000)) : ''} tone="green" />
          <Stat label="Payback estimado" value={out.payback ? `${out.payback} meses` : '—'} hint="1ª mensalidade grátis considerada" /><Stat label="Resultado no contrato" value={fmtBRL(out.result)} tone="green" />
        </div>
      )}
      <p className="text-xs text-ink-400">Projeção baseada na tabela e custos vigentes, sem descontos. Custos fixos (franquia) podem variar com o volume.</p>
    </div>
  );
}

export default function Marketing() {
  const toast = useToast();
  const [tab, setTab] = useState<'links' | 'perf' | 'growth'>('links');
  const base = `${location.origin}/`;
  const linkOf = (r: any) => `${base}?ref=${r.code}${r.utm_source ? `&utm_source=${encodeURIComponent(r.utm_source)}` : ''}${r.utm_medium ? `&utm_medium=${encodeURIComponent(r.utm_medium)}` : ''}${r.utm_campaign ? `&utm_campaign=${encodeURIComponent(r.utm_campaign)}` : ''}`;
  return (
    <div>
      {tab !== 'links' && <PageHeader title="Divulgação" />}
      <Segmented className="mb-6" value={tab} onChange={setTab} options={[{ value: 'links', label: 'Links de divulgação' }, { value: 'perf', label: 'Desempenho por canal' }, { value: 'growth', label: 'Simulador de crescimento' }]} />
      {tab === 'links' && <CrudPage table="referral_links" title="Links de divulgação" order="created_at" editRoles={['owner', 'commercial']} defaults={{ active: true, commission_type: 'none', channel: 'vendedor' }}
        subtitle="Cada divulgador recebe um link exclusivo. Visitas, orçamentos, contratos e instalações são atribuídos automaticamente (primeiro clique, 30 dias)."
        beforeSave={(r) => (/^[a-z0-9_-]{2,40}$/.test(r.code ?? '') ? null : 'Código: 2–40 caracteres minúsculos, números, - ou _')}
        fields={[{ key: 'name', label: 'Divulgador / canal', type: 'text', required: true }, { key: 'code', label: 'Código do link (ref)', type: 'text', required: true },
          { key: 'channel', label: 'Tipo', type: 'select', options: ['vendedor', 'parceiro', 'blogueiro', 'social', 'mensagem', 'outro'].map((v) => ({ value: v, label: v })) },
          { key: 'utm_source', label: 'utm_source', type: 'text' }, { key: 'utm_medium', label: 'utm_medium', type: 'text' }, { key: 'utm_campaign', label: 'utm_campaign', type: 'text' },
          { key: 'commission_type', label: 'Comissão', type: 'select', options: [{ value: 'none', label: 'A definir' }, { value: 'percent', label: 'Percentual (em pontos-base)' }, { value: 'fixed', label: 'Valor fixo (centavos)' }], hint: 'Sem percentuais pré-definidos.' },
          { key: 'commission_value', label: 'Valor da comissão', type: 'number' }, { key: 'notes', label: 'Observações', type: 'textarea' }, { key: 'active', label: 'Ativo', type: 'bool' }]}
        cols={[{ key: 'name', label: 'Divulgador' }, { key: 'code', label: 'Ref' }, { key: 'channel', label: 'Tipo' },
          { key: 'link', label: 'Link', sortable: false, value: linkOf, render: (r: any) => <Button size="sm" variant="dark" onClick={(e) => { e.stopPropagation(); navigator.clipboard.writeText(linkOf(r)); toast('success', 'Link copiado'); }} icon={<Copy className="size-3.5" />}>Copiar link</Button> },
          { key: 'active', label: 'Status', value: (r: any) => (r.active ? 'Ativo' : 'Inativo') }]} />}
      {tab === 'perf' && <Performance />}
      {tab === 'growth' && <Growth />}
    </div>
  );
}
