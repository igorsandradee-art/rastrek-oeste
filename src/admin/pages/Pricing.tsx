import { useEffect, useMemo, useState } from 'react';
import { Save } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Card, Button, Segmented, Notice, Spinner, Input, useToast, cx } from '@/components/ui';
import { fmtBRL, fmtPct, parseBRL, centsToInput } from '@/shared/money';
import { priceQuote, fixedRecurring, type Tier, type Channel } from '@/shared/pricing';
import { PageHeader, FieldInput, type FieldDef } from '../components';
import { loadPricingCfg } from '../pricingCfg';
import { useAdmin } from '../ctx';
import { VolumeTiersEditor, ProfitSimulator, STATUS_BADGE, type TierRow } from './PricingExtras';

// Marte Track e combo desativados (2026-12): regras antigas permanecem no banco, inativas.
const CHANNELS: [Channel, string][] = [['conventional', 'Convencional'], ['xgs', 'XGS']];
const COST_FIELDS: FieldDef[] = [
  { key: 'equipment_cents', label: 'Rastreador (por veículo)', type: 'money' }, { key: 'installation_cents', label: 'Instalação (por veículo)', type: 'money' },
  { key: 'freight_cents', label: 'Frete (por veículo) — fora do cálculo atual', type: 'money' }, { key: 'blocker_cents', label: 'Bloqueador (por veículo) — fora do cálculo atual', type: 'money' },
  { key: 'other_per_vehicle_cents', label: 'Outros custos iniciais por veículo', type: 'money' },
  { key: 'op_monthly_essencial_cents', label: 'Custo operacional mensal — Essencial', type: 'money', hint: 'Inclui chip/franquia (não duplicar).' },
  { key: 'op_monthly_premium_cents', label: 'Custo operacional mensal — Premium', type: 'money' },
  { key: 'tow_monthly_cents', label: 'Guincho por placa/mês', type: 'money' }, { key: 'premium_op_includes_tow', label: 'Custo Premium já inclui guincho', type: 'bool' },
  { key: 'tax_bp', label: 'Impostos sobre receita', type: 'percent' }, { key: 'commission_bp', label: 'Comissões sobre receita — fora do cálculo atual', type: 'percent' }, { key: 'reserve_bp', label: 'Reservas sobre receita', type: 'percent' },
  { key: 'franchise_monthly_cents', label: 'Franquia mensal', type: 'money' }, { key: 'chip_unit_monthly_cents', label: 'Chip (unidade/mês)', type: 'money' }, { key: 'chip_count', label: 'Quantidade de chips', type: 'number' },
  { key: 'other_fixed_monthly_cents', label: 'Imposto do CNPJ / fixos mensais', type: 'money' },
  { key: 'franchise_included_chips', label: 'Franquia progressiva: chips inclusos', type: 'number', hint: '0 = franquia fixa.' },
  { key: 'franchise_extra_chip_cents', label: 'Franquia progressiva: valor por chip excedente', type: 'money' },
  { key: 'extra_fixed_monthly_cents', label: 'Despesas adicionais fixas mensais', type: 'money' },
  { key: 'maintenance_monthly_cents', label: 'Manutenção por veículo/mês', type: 'money' },
  { key: 'default_bp', label: 'Inadimplência prevista', type: 'percent' },
  { key: 'capital_available_cents', label: 'Capital disponível para novas instalações', type: 'money', hint: 'Usado no alerta de insuficiência de capital.' },
  { key: 'pending_notes', label: 'Pendências de custo (anotações)', type: 'textarea' },
];

export default function Pricing() {
  const { tenant, can } = useAdmin(); const toast = useToast();
  const owner = can('owner');
  const [tab, setTab] = useState<'prices' | 'tiers' | 'costs' | 'matrix' | 'profit'>('prices');
  const [tiers, setTiers] = useState<TierRow[]>([]);
  const [rules, setRules] = useState<{ conventional_terms: number[]; margin_healthy_bp: number; margin_min_bp: number; age_surcharges: { max_age: number; monthly_cents: number }[] }>({ conventional_terms: [12], margin_healthy_bp: 2000, margin_min_bp: 1000, age_surcharges: [] });
  const [data, setData] = useState<Awaited<ReturnType<typeof loadPricingCfg>>>(null);
  const [edits, setEdits] = useState<Record<string, { adhesion_cents?: number; monthly_cents?: number }>>({});
  const [costs, setCosts] = useState<any>(null);
  const [minMargin, setMinMargin] = useState<number>(0);
  const [saving, setSaving] = useState(false);
  const load = async () => {
    const d = await loadPricingCfg(tenant!.id); setData(d); setCosts(d?.costs ?? null); setMinMargin(Number(d?.settings.min_margin_cents ?? 0)); setEdits({});
    setTiers((d?.volumeTiers ?? []).map((v: any) => ({ ...v, adhesion_cents: Number(v.adhesion_cents), monthly_cents: Number(v.monthly_cents), monthly_24_cents: v.monthly_24_cents == null ? null : Number(v.monthly_24_cents) })));
    if (d) setRules({ conventional_terms: d.settings.conventional_terms ?? d.settings.allowed_terms, margin_healthy_bp: d.settings.margin_healthy_bp ?? 2000, margin_min_bp: d.settings.margin_min_bp ?? 1000,
      age_surcharges: [2, 5].map((max_age) => ({ max_age, monthly_cents: Number((d.settings.age_surcharges ?? []).find((a: any) => Number(a.max_age) === max_age)?.monthly_cents ?? 0) })) });
  };
  useEffect(() => { if (tenant) load(); }, [tenant?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const preview = useMemo(() => {
    if (!data) return null;
    const prices = data.cfg.prices.map((p) => { const e = edits[`${p.category_id}|${p.tier}|${p.channel}|${p.term_months}`]; return e ? { ...p, ...e } : p; });
    for (const [k, e] of Object.entries(edits)) {
      const [category_id, tier, channel, term] = k.split('|');
      if (!prices.find((p) => `${p.category_id}|${p.tier}|${p.channel}|${p.term_months}` === k) && e.adhesion_cents != null && e.monthly_cents != null)
        prices.push({ category_id, tier: tier as Tier, channel: channel as Channel, term_months: Number(term), adhesion_cents: e.adhesion_cents, monthly_cents: e.monthly_cents, active: true });
    }
    return { ...data.cfg, prices, costs: { ...data.cfg.costs, ...Object.fromEntries(Object.entries(costs ?? {}).map(([k, v]) => [k, /cents$|_bp$|count$|_chips$/.test(k) ? Number(v) : v])) }, minMarginCents: minMargin,
      volumeTiers: tiers.filter((t) => !t._del), conventionalTerms: rules.conventional_terms, marginHealthyBp: rules.margin_healthy_bp, marginMinBp: rules.margin_min_bp, ageSurcharges: rules.age_surcharges };
  }, [data, edits, costs, minMargin, tiers, rules]);

  if (!data || !preview) return <div className="flex justify-center p-20"><Spinner /></div>;
  const autoCats = data.categories.filter((c: any) => c.active && c.pricing_mode === 'auto');
  const terms = data.settings.allowed_terms as number[];
  const price = (cat: string, tier: Tier, ch: Channel, term: number) => preview.prices.find((p) => p.category_id === cat && p.tier === tier && p.channel === ch && p.term_months === term);
  const setPrice = (cat: string, tier: Tier, ch: Channel, term: number, field: 'adhesion_cents' | 'monthly_cents', v: number) => {
    const k = `${cat}|${tier}|${ch}|${term}`; const cur = price(cat, tier, ch, term);
    setEdits((e) => ({ ...e, [k]: { adhesion_cents: cur?.adhesion_cents, monthly_cents: cur?.monthly_cents, ...e[k], [field]: v } }));
  };
  const savePrices = async () => {
    setSaving(true);
    const rows = Object.entries(edits).map(([k, e]) => { const [category_id, tier, channel, term] = k.split('|'); return { tenant_id: tenant!.id, category_id, tier, channel, term_months: Number(term), adhesion_cents: e.adhesion_cents ?? 0, monthly_cents: e.monthly_cents ?? 0, active: true }; });
    const r = await supabase.from('price_rules').upsert(rows, { onConflict: 'tenant_id,category_id,tier,channel,term_months' });
    setSaving(false);
    if (r.error) toast('error', r.error.message); else { toast('success', 'Preços salvos. Valem para novas propostas; condições já aceitas são preservadas.'); load(); }
  };
  const saveCosts = async () => {
    setSaving(true);
    const { tenant_id: _t, updated_at: _u, ...rest } = costs;
    if (rules.margin_min_bp > rules.margin_healthy_bp) { setSaving(false); return toast('error', 'A margem mínima não pode ser maior que a saudável.'); }
    if (!rules.conventional_terms.length) { setSaving(false); return toast('error', 'Selecione ao menos um prazo para o convencional.'); }
    const [a, b] = await Promise.all([supabase.from('tenant_costs').update(rest).eq('tenant_id', tenant!.id), supabase.from('tenant_settings').update({ min_margin_cents: minMargin, ...rules }).eq('tenant_id', tenant!.id)]);
    setSaving(false);
    const err = a.error ?? b.error; toast(err ? 'error' : 'success', err?.message ?? 'Custos salvos.'); if (!err) load();
  };
  const saveTiers = async () => {
    setSaving(true);
    const del = tiers.filter((t) => t._del && t.id).map((t) => t.id!);
    const keep = tiers.filter((t) => !t._del).map(({ _new: _n, _del: _d, ...t }) => ({ ...t, tenant_id: tenant!.id }));
    const bad = keep.find((t) => t.monthly_cents <= 0 || (t.max_qty != null && t.max_qty < t.min_qty));
    if (bad) { setSaving(false); return toast('error', `Faixa ${bad.min_qty}: verifique mensalidade e limites.`); }
    const d = del.length ? await supabase.from('volume_price_tiers').delete().in('id', del) : { error: null };
    const u = !d.error && keep.length ? await supabase.from('volume_price_tiers').upsert(keep.map(({ id, ...t }) => (id ? { id, ...t } : t)), { onConflict: 'tenant_id,category_id,min_qty' }) : { error: null };
    setSaving(false);
    const err = d.error ?? u.error; toast(err ? 'error' : 'success', err?.message ?? 'Faixas salvas. Valem para novas propostas.'); if (!err) load();
  };
  const fr = fixedRecurring(preview.costs);
  const dirty = Object.keys(edits).length > 0;

  return (
    <div>
      <PageHeader title="Preços e custos" subtitle="Valores internos — nunca exibidos ao cliente. Alterações afetam apenas novas propostas."
        actions={tab === 'prices' && owner ? <Button disabled={!dirty} loading={saving} onClick={savePrices} icon={<Save className="size-4" />}>Salvar preços</Button> : tab === 'costs' && owner ? <Button loading={saving} onClick={saveCosts} icon={<Save className="size-4" />}>Salvar custos e regras</Button> : tab === 'tiers' && owner ? <Button loading={saving} onClick={saveTiers} icon={<Save className="size-4" />}>Salvar faixas</Button> : null} />
      <Segmented className="mb-6" value={tab} onChange={setTab} options={[{ value: 'prices', label: 'Tabela de preços' }, { value: 'tiers', label: 'Faixas por quantidade' }, { value: 'costs', label: 'Custos e regras' }, { value: 'matrix', label: 'Validação de margem' }, { value: 'profit', label: 'Rentabilidade' }]} />

      {tab === 'tiers' && <VolumeTiersEditor categories={autoCats} rows={tiers} setRows={setTiers} disabled={!owner} />}
      {tab === 'profit' && <ProfitSimulator cfg={preview} categories={data.categories} />}

      {tab === 'prices' && (
        <div className="space-y-6">
          {autoCats.map((c: any) => (
            <Card key={c.id} className="overflow-x-auto p-5">
              <p className="mb-3 font-semibold">{c.name}</p>
              {(['essencial', ...(c.premium_enabled ? ['premium'] : [])] as Tier[]).map((tier) => (
                <div key={tier} className="mb-4">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-gold-400">{tier}</p>
                  <table className="w-full min-w-[640px] text-sm">
                    <thead><tr className="text-left text-xs text-ink-400"><th className="py-1 pr-3 font-medium">Modalidade</th>{terms.map((t) => <th key={t} className="px-2 py-1 font-medium" colSpan={2}>{t} meses — adesão / mensal</th>)}</tr></thead>
                    <tbody>
                      {CHANNELS.map(([ch, label]) => (
                        <tr key={ch} className="border-t border-white/5">
                          <td className="py-2 pr-3 text-ink-200">{label}</td>
                          {terms.map((t) => { const p = price(c.id, tier, ch, t); const k = `${c.id}|${tier}|${ch}|${t}`; return ['adhesion_cents', 'monthly_cents'].map((f) => (
                            <td key={t + f} className="px-1 py-1.5">
                              <Input disabled={!owner} key={k + f + (p as any)?.[f]} defaultValue={p ? centsToInput((p as any)[f]) : ''} placeholder="—" inputMode="decimal"
                                onBlur={(e) => e.target.value && setPrice(c.id, tier, ch, t, f as any, parseBRL(e.target.value))} className={cx('h-9 w-24 text-right text-sm', edits[k] && 'border-gold-500/60')} />
                            </td>)); })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </Card>
          ))}
          <Notice tone="info">Para Premium em outras categorias, ative “Premium disponível” na categoria (Catálogo) e preencha os preços aqui.</Notice>
        </div>
      )}

      {tab === 'costs' && costs && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <Card className="p-5"><p className="text-sm text-ink-300">Custo recorrente fixo conhecido</p><p className="mt-1 text-2xl font-bold">{fmtBRL(fr.total)}/mês</p><p className="text-xs text-ink-400">franquia + chips + fixos</p></Card>
            <Card className="p-5"><p className="text-sm text-ink-300">Por unidade na base atual</p><p className="mt-1 text-2xl font-bold">{fmtBRL(fr.perUnit)}</p><p className="text-xs text-ink-400">{costs.chip_count} chips</p></Card>
            <Card className="p-5"><p className="text-sm text-ink-300">Investimento inicial por veículo</p><p className="mt-1 text-2xl font-bold">{fmtBRL(Number(costs.equipment_cents) + Number(costs.installation_cents) + Number(costs.freight_cents) + Number(costs.blocker_cents) + Number(costs.other_per_vehicle_cents))}</p></Card>
          </div>
          <Card className="p-5">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <FieldInput f={{ key: 'min', label: 'Resultado mínimo por veículo/contrato', type: 'money', hint: 'Ofertas abaixo disso são bloqueadas automaticamente.' }} value={minMargin} onChange={setMinMargin} />
              <FieldInput f={{ key: 'mh', label: 'Margem saudável (a partir de)', type: 'percent', hint: 'Acima disso, contratação automática.' }} value={rules.margin_healthy_bp} onChange={(v) => setRules({ ...rules, margin_healthy_bp: Number(v) || 0 })} />
              <FieldInput f={{ key: 'mm', label: 'Margem mínima (aprovação administrativa)', type: 'percent', hint: 'Abaixo disso, contratação automática bloqueada.' }} value={rules.margin_min_bp} onChange={(v) => setRules({ ...rules, margin_min_bp: Number(v) || 0 })} />
              {rules.age_surcharges.map((a, i) => (
                <FieldInput key={a.max_age} f={{ key: `age${a.max_age}`, label: a.max_age === 2 ? 'Acréscimo mensal — veículo com até 2 anos de uso' : 'Acréscimo mensal — veículo de 3 a 5 anos de uso', type: 'money', hint: 'Somado à mensalidade no Essencial e no Premium, em todas as categorias. Zero desliga.' }}
                  value={a.monthly_cents} onChange={(v) => setRules({ ...rules, age_surcharges: rules.age_surcharges.map((x, j) => (j === i ? { ...x, monthly_cents: Math.max(0, Number(v) || 0) } : x)) })} />))}
              <div><p className="mb-2 text-sm font-medium text-ink-200">Prazos do convencional</p><div className="flex gap-3">{terms.map((t) => (
                <label key={t} className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[#d4a017]" disabled={!owner} checked={rules.conventional_terms.includes(t)}
                  onChange={(e) => setRules({ ...rules, conventional_terms: e.target.checked ? [...rules.conventional_terms, t].sort((a, b) => a - b) : rules.conventional_terms.filter((x) => x !== t) })} />{t} meses</label>))}</div>
                <p className="mt-1 text-xs text-ink-300">XGS usa todos os prazos ({terms.join('/')} meses), mediante validação.</p></div>
              {COST_FIELDS.map((f) => <div key={f.key} className={f.type === 'textarea' ? 'sm:col-span-2 lg:col-span-3' : ''}><FieldInput f={f} value={costs[f.key]} onChange={(v) => setCosts({ ...costs, [f.key]: v })} /></div>)}
            </div>
          </Card>
        </div>
      )}

      {tab === 'matrix' && (
        <Card className="overflow-x-auto p-5">
          <p className="mb-1 font-semibold">Resultado contratual por veículo</p>
          <p className="mb-4 text-sm text-ink-300">Adesão + mensalidade × (prazo − 1) − equipamento − instalação − demais custos iniciais − custo recorrente × prazo − percentuais. Inclui alterações ainda não salvas.</p>
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-ink-400"><th className="py-2">Categoria</th><th>Plano</th><th>Modalidade</th><th>Prazo</th><th className="text-right">Mensal</th><th className="text-right">Resultado</th><th className="text-right">Margem</th><th className="text-right">Payback</th><th className="text-right">Status</th></tr></thead>
            <tbody>
              {autoCats.flatMap((c: any) => (['essencial', ...(c.premium_enabled ? ['premium'] : [])] as Tier[]).flatMap((tier) => CHANNELS.flatMap(([ch, chl]) => terms.map((t) => {
                const r = priceQuote({ ...preview, discountsEnabled: false }, { items: [{ key: 'x', category_id: c.id, quantity: 1 }], channel: ch, term: t });
                const l = r.tiers[tier].lines[0]; if (!l || l.appliedTier !== tier || r.tiers[tier].reason === 'invalid_term') return null;
                return (
                  <tr key={`${c.id}${tier}${ch}${t}`} className="border-t border-white/5">
                    <td className="py-2">{c.name}</td><td className="capitalize">{tier}</td><td>{chl}</td><td>{t}m</td>
                    <td className="text-right">{fmtBRL(l.unitMonthly)}</td>
                    <td className={cx('text-right font-semibold', l.internal.status === 'healthy' ? 'text-emerald-300' : l.internal.status === 'approval' ? 'text-amber-300' : 'text-red-300')}>{fmtBRL(l.internal.unitResult)}</td>
                    <td className="text-right">{fmtPct(l.internal.marginBp)}</td>
                    <td className="text-right">{l.internal.paybackMonths ? `${l.internal.paybackMonths}º mês` : '—'}</td>
                    <td className="text-right">{STATUS_BADGE[l.internal.status]}</td>
                  </tr>
                );
              }))))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
