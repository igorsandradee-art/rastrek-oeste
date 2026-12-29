import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Download, Share2, MessageCircle, Clock, RefreshCw, Sparkles, ChevronDown, PartyPopper, ArrowRight, Minus, Plus } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { waLink } from '@/lib/config';
import { JourneyProgress } from '@/components/JourneyProgress';
import { Logo, BenefitIcon } from '@/components/brand';
import { Button, Card, Badge, Notice, Spinner, Skeleton, Segmented, Checkbox, useToast, cx } from '@/components/ui';
import { VehicleStage, FleetComposition } from '@/components/vehicle/VehicleStage';
import { fmtBRL } from '@/shared/money';
const DEMO = import.meta.env.VITE_DEMO_MODE === 'true';
import type { Proposal } from '@/lib/types';
import { composeTier, normalizeSelection, type PublicTier, type Selection } from '@/shared/pricing';
import { VehicleImage, normalizeKind } from '@/components/vehicle/VehicleArt';
import { CardPayment, BoletoPayment, BillingCenter, CardPlanAuthorize } from './proposal/PaymentSteps';
import { VerifyGate, ContractDataForm, ContractAccept, PixPayment, InstallationStatus, VehicleRegistration, PreContractSummary, verifyKey } from './proposal/Steps';

const journeyIndex = (s: string) => ({ proposal: 1, custom: 2, expired: 2, lost: 2, partner_pending: 3, partner_rejected: 3, contract_data: 3, awaiting_template: 5, contract_accept: 5, payment: 6, payment_review: 6, installation: 7, active: 7 }[s] ?? 1);
type Tiers = { essencial: PublicTier; premium: PublicTier; alternativeTerms: number[] };
const allPremium = (tt: Tiers): Selection => Object.fromEntries(tt.premium.lines.map((l) => [l.key, l.appliedTier === 'premium' ? l.quantity : 0]));

/** Linha de um item da proposta: plano individual (1 unidade) ou por grupo (várias unidades). */
function PlanRow({ item, idx, tt, count, onChange, editable }: { item: Proposal['items'][number]; idx: number; tt: Tiers; count: number; onChange: (n: number) => void; editable: boolean }) {
  const key = item.pricing?.key ?? `i${idx}`;
  const e = tt.essencial.lines.find((l) => l.key === key); const pl = tt.premium.lines.find((l) => l.key === key && l.appliedTier === 'premium');
  const name = [item.brand_name, item.model_name].filter(Boolean).join(' ') || item.category_name;
  const qty = item.quantity;
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-ink-900 p-4">
      <div className="flex items-center gap-3">
        <div className="h-12 w-16 shrink-0"><VehicleImage src={item.image_url} kind={normalizeKind(item.kind)} alt={name} className="h-full w-full" showTag={false} /></div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{name}{qty > 1 && <span className="ml-1.5 text-gold-400">×{qty}</span>}</p>
          <p className="truncate text-xs text-ink-400">{item.category_name}{e && ` · Essencial ${fmtBRL(e.unitMonthly)}`}{pl && ` · Premium ${fmtBRL(pl.unitMonthly)}`}/mês por veículo</p>
        </div>
      </div>
      <div className="mt-3">
        {!pl ? (
          <p className="flex items-center gap-2 text-xs text-ink-300"><Badge tone="gray">Essencial</Badge> Guincho indisponível para esta categoria.</p>
        ) : qty === 1 ? (
          <Segmented className="w-full" value={count > 0 ? 'premium' : 'essencial'} onChange={(v) => editable && onChange(v === 'premium' ? 1 : 0)}
            options={[{ value: 'essencial', label: 'Essencial' }, { value: 'premium', label: 'Premium + guincho' }]} />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Segmented value={count === 0 ? 'essencial' : count === qty ? 'premium' : 'mix'} onChange={(v) => editable && v !== 'mix' && onChange(v === 'premium' ? qty : 0)}
              options={[{ value: 'essencial', label: 'Todos Essencial' }, { value: 'premium', label: 'Todos Premium' }, ...(count > 0 && count < qty ? [{ value: 'mix', label: 'Dividido' }] : [])]} />
            <div className="ml-auto flex items-center gap-2 text-sm" role="group" aria-label={`Veículos no Premium: ${name}`}>
              <span className="text-ink-300">Premium</span>
              <button type="button" disabled={!editable || count === 0} onClick={() => onChange(count - 1)} className="focus-ring flex size-9 items-center justify-center rounded-lg border border-white/10 disabled:opacity-40" aria-label="Menos um no Premium"><Minus className="size-4" /></button>
              <input type="number" inputMode="numeric" min={0} max={qty} value={count} disabled={!editable} aria-label="Quantidade no Premium"
                onChange={(ev) => onChange(Math.max(0, Math.min(qty, Math.trunc(Number(ev.target.value) || 0))))}
                className="h-9 w-14 rounded-lg border border-white/10 bg-ink-850 text-center font-semibold" />
              <button type="button" disabled={!editable || count === qty} onClick={() => onChange(count + 1)} className="focus-ring flex size-9 items-center justify-center rounded-lg border border-white/10 disabled:opacity-40" aria-label="Mais um no Premium"><Plus className="size-4" /></button>
              <span className="text-ink-400">de {qty}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Summary({ t, term, benefits, canContract, onContract, busy, saving }: { t: ReturnType<typeof composeTier<PublicTier>>; term: number; benefits: Proposal['benefits']; canContract: boolean; onContract: () => void; busy: boolean; saving: string }) {
  const disc = t.monthlySavings > 0;
  const ess = benefits.filter((b) => b.scope === 'essencial'); const prem = benefits.filter((b) => b.scope === 'premium');
  const units = t.lines.reduce((s, l) => s + l.quantity, 0);
  return (
    <motion.div layout className="relative flex flex-col rounded-3xl border border-gold-500/40 bg-gradient-to-b from-gold-500/[0.08] to-ink-900 p-6">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-gold-400">Seu plano</p>
        <span className="text-xs text-ink-400" aria-live="polite">{saving === 'saving' ? 'Atualizando…' : saving === 'saved' ? 'Valores confirmados' : ''}</span>
      </div>
      {!t.available ? <p className="mt-4 text-sm text-ink-300">Combinação indisponível nas condições atuais. Escolha outro plano ou prazo, ou fale com a nossa equipe.</p> : (
        <>
          <div className="mt-3">
            {disc && <p className="text-sm text-ink-400 line-through">{fmtBRL(t.convMonthly)}/mês</p>}
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.p key={t.monthly + ':' + term} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }} className="flex items-end gap-1">
                <span className="text-4xl font-bold tracking-tight">{fmtBRL(t.monthly)}</span><span className="pb-1 text-ink-300">/mês</span>
              </motion.p>
            </AnimatePresence>
            {disc && <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">Você economiza {fmtBRL(t.monthlySavings)}/mês</p>}
          </div>
          <dl className="mt-5 space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-ink-300">Adesão única</dt><dd className="font-semibold">{fmtBRL(t.adhesion)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-300">1ª mensalidade</dt><dd className="font-semibold text-emerald-300">Grátis</dd></div>
            <div className="flex justify-between"><dt className="text-ink-300">Prazo</dt><dd className="font-semibold">{term} meses</dd></div>
            <div className="flex justify-between"><dt className="text-ink-300">Veículos</dt><dd className="font-semibold">{units - t.premiumUnits} Essencial{t.premiumUnits > 0 && ` · ${t.premiumUnits} Premium`}</dd></div>
            {t.lines.some((l) => l.discountNames?.length) && <div className="flex justify-between gap-3"><dt className="text-ink-300">Desconto aplicado</dt><dd className="text-right font-semibold text-emerald-300">{[...new Set(t.lines.flatMap((l) => l.discountNames ?? []))].join(', ')}</dd></div>}
          </dl>
          <ul className="mt-5 space-y-2.5 text-sm">
            {ess.map((b) => <li key={b.title} className="flex gap-2.5"><BenefitIcon name={b.icon} className="mt-0.5 size-4 shrink-0 text-gold-400" /><span>{b.title}{b.conditional && b.condition_note && <span className="block text-xs text-ink-400">{b.condition_note}</span>}</span></li>)}
            {t.premiumUnits > 0 && prem.map((b) => <li key={b.title} className="flex gap-2.5"><BenefitIcon name={b.icon} className="mt-0.5 size-4 shrink-0 text-gold-400" /><span>{b.title} <span className="text-gold-300">— {t.premiumUnits === units ? 'todos os veículos' : `${t.premiumUnits} veículo${t.premiumUnits > 1 ? 's' : ''} Premium`}</span>{b.conditional && b.condition_note && <span className="block text-xs text-ink-400">{b.condition_note}</span>}</span></li>)}
          </ul>
          {canContract && <Button className="mt-6 w-full" size="lg" loading={busy} onClick={onContract} icon={<ArrowRight className="size-4" />}>Contratar serviço</Button>}
        </>
      )}
    </motion.div>
  );
}

export default function ProposalPage() {
  const { token = '' } = useParams();
  const [params] = useSearchParams();
  const toast = useToast();
  const [p, setP] = useState<Proposal | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [focus, setFocus] = useState(0);
  const [sel, setSel] = useState<Selection>({}); const [term, setTerm] = useState(12);
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const reqId = useRef(0); const timer = useRef<number | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [pdfMenu, setPdfMenu] = useState(false);
  const [acceptConv, setAcceptConv] = useState(false);
  const [phase, setPhase] = useState<'dados' | 'pagamento'>('dados');
  const verify = sessionStorage.getItem(verifyKey(token)) ?? '';

  const load = useCallback(async () => {
    try {
      const r = await api<Proposal>(`proposal/${token}`, { headers: verify ? { 'x-verify': verify } : {} });
      setP(r); setErr(null); setTerm(r.quote.term_months);
      const t0 = r.pricing.tiers;
      setSel(r.pricing.selection ?? (r.quote.selected_tier === 'premium' ? Object.fromEntries(t0.premium.lines.map((l) => [l.key, l.appliedTier === 'premium' ? l.quantity : 0])) : {}));
    } catch (e: any) { setErr(e instanceof ApiError ? e.message : 'Não foi possível carregar a proposta.'); }
  }, [token, verify]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (params.get('novo')) toast('success', 'Proposta gerada! Salve este link para acompanhar.'); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const items = p?.items ?? [];
  const mainVehicle = useMemo(() => {
    const it = items[0];
    return it ? { image_url: it.image_url, kind: it.kind, name: [it.brand_name, it.model_name].filter(Boolean).join(' ') || it.category_name } : null;
  }, [items]);

  // Preços de cada prazo já vêm calculados pelo servidor: a troca de prazo/plano é instantânea na tela
  // e o servidor confirma em segundo plano (validação definitiva antes de gravar ou contratar).
  const tt: Tiers | null = useMemo(() => {
    if (!p) return null;
    const pr0 = p.pricing;
    return pr0.byTerm?.[String(term)] ?? (term === p.quote.term_months ? { essencial: pr0.tiers.essencial, premium: pr0.tiers.premium, alternativeTerms: pr0.alternativeTerms } : null);
  }, [p, term]);
  const mixed = useMemo(() => (tt ? composeTier(tt.essencial, tt.premium, normalizeSelection(tt.essencial, tt.premium, sel), term) : null), [tt, sel, term]);

  if (err) return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 p-6 text-center">
      <Logo />
      <Notice tone="error" title="Proposta indisponível">{err}</Notice>
      <Link to="/simular"><Button>Fazer nova simulação</Button></Link>
    </div>
  );
  if (!p) return <div className="mx-auto max-w-5xl space-y-4 p-6 pt-24"><Skeleton className="h-10 w-64" /><Skeleton className="h-56" /><div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-96" /><Skeleton className="h-96" /></div></div>;

  const q = p.quote; const pr = p.pricing; const stage = q.stage;
  const corp = q.customer_type !== 'pf';
  const totalVehicles = items.reduce((s, i) => s + i.quantity, 0);
  // Em demonstração o botão aparece, mas a contratação é bloqueada (aviso + servidor responde 403).
  const canContract = stage === 'proposal' && !q.has_custom_items;
  const premiumAvail = pr.tiers.premium.available || pr.tiers.premium.lines.some((l) => l.appliedTier === 'premium');
  const editable = stage === 'proposal' && !q.is_special;
  // Depois do pedido de contratação, mostra a escolha gravada (somente leitura).
  const shown: Tiers = tt ?? { essencial: pr.tiers.essencial, premium: pr.tiers.premium, alternativeTerms: pr.alternativeTerms };
  const shownSel: Selection = editable ? sel : (pr.selection ?? (q.selected_tier === 'premium' ? allPremium(shown) : {}));
  const shownMixed = editable && mixed ? mixed : composeTier(shown.essencial, shown.premium, normalizeSelection(shown.essencial, shown.premium, shownSel), q.term_months);
  const persist = (nTerm: number, nSel: Selection) => {
    window.clearTimeout(timer.current); setSaving('saving'); const id = ++reqId.current;
    timer.current = window.setTimeout(async () => {
      try {
        const r = await api<{ pricing: Proposal['pricing']; term: number }>(`proposal/${token}`, { body: { action: 'set_plan', term: nTerm, selection: nSel } });
        if (id !== reqId.current) return;
        setP((prev) => (prev ? { ...prev, pricing: r.pricing, quote: { ...prev.quote, term_months: r.term } } : prev)); setSaving('saved');
      } catch (e: any) {
        if (id !== reqId.current) return;
        setSaving('error'); toast('error', e.message); setTerm(q.term_months); setSel(pr.selection ?? {});
      }
    }, pr.byTerm ? 450 : 0);
  };
  const changeSel = (key: string, n: number) => { const next = { ...sel, [key]: n }; setSel(next); persist(term, next); };
  const applyAll = (prem: boolean) => { const next = prem ? allPremium(shown) : {}; setSel(next); persist(term, next); };
  const changeTerm = (t: number) => { if (t === term) return; setTerm(t); persist(t, sel); };
  const contract = async () => {
    window.clearTimeout(timer.current); reqId.current++;
    setBusy('request_contract');
    try { await api(`proposal/${token}`, { body: { action: 'request_contract', verify, term, selection: sel } }); await load(); }
    catch (e: any) { toast('error', e.message); await load(); } finally { setBusy(null); }
  };
  const allEss = composeTier(shown.essencial, shown.premium, {}, editable ? term : q.term_months);
  const allPrem = composeTier(shown.essencial, shown.premium, allPremium(shown), editable ? term : q.term_months);
  const keyOf = (i: number) => items[i]?.pricing?.key ?? `i${i}`;
  const focusPremium = (shownSel[keyOf(focus)] ?? 0) > 0;
  const msg = `Olá! Tenho a proposta ${q.code} da Rastrek Oeste e gostaria de falar com a equipe.`;
  const link = `${location.origin}/p/${token}`;

  const act = async (action: string, body: Record<string, unknown> = {}, ok?: string) => {
    setBusy(body.tier ? `${action}:${body.tier}` : action);
    try { await api(`proposal/${token}`, { body: { action, verify, ...body } }); if (ok) toast('success', ok); await load(); }
    catch (e: any) { toast('error', e.message); } finally { setBusy(null); }
  };
  const pdf = async (mode: 'compare' | 'essencial' | 'premium' | 'mixed') => {
    setPdfMenu(false); setBusy('pdf');
    // O PDF reflete exatamente o que está na tela (prazo e planos escolhidos).
    const curTerm = editable ? term : q.term_months;
    const pp = { ...p, quote: { ...p.quote, term_months: curTerm }, pricing: { ...pr, tiers: { essencial: shown.essencial, premium: shown.premium, mixed: shownMixed } } } as Proposal;
    try { const { proposalPdf, shareOrDownload } = await import('@/lib/pdf'); await shareOrDownload(await proposalPdf(pp, mode), `Proposta-${q.code}.pdf`); }
    catch { toast('error', 'Não foi possível gerar o PDF.'); } finally { setBusy(null); }
  };
  const contractPdf = async () => {
    try { const { contractPdf, shareOrDownload } = await import('@/lib/pdf'); await shareOrDownload(await contractPdf(p, DEMO || p.contracting !== 'real' ? 'DEMONSTRAÇÃO — SEM VALIDADE CONTRATUAL' : undefined), `Contrato-${q.code}.pdf`); }
    catch { toast('error', 'Não foi possível gerar o PDF do contrato.'); }
  };
  const share = async () => {
    const data = { title: `Proposta ${q.code} — ${p.company.name}`, text: 'Minha proposta de rastreamento Rastrek', url: link };
    if (navigator.share) { try { await navigator.share(data); return; } catch { /* cancelado */ } }
    await navigator.clipboard.writeText(link); toast('success', 'Link copiado. Ele dá acesso à sua proposta — compartilhe somente com quem confia.');
  };
  const needsVerify = ['contract_data', 'contract_accept', 'payment', 'payment_review', 'installation', 'active'].includes(stage) && !p.verified;
  const cardPlanPending = !!p.sensitive?.payment?.needs_card_plan;

  return (
    <div className="min-h-screen bg-ink-950 pb-24">
      <header className="glass sticky top-0 z-30 border-b border-white/5">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4">
          <Link to="/" className="focus-ring rounded-lg"><Logo logoUrl={p.company.logo_light_url} compact /></Link>
          <div className="text-right"><p className="text-xs text-ink-400">Proposta</p><p className="font-mono text-sm font-semibold">{q.code}</p></div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-8">
        <div className="mb-8"><JourneyProgress current={stage === 'contract_data' && phase === 'pagamento' ? 4 : journeyIndex(stage)} done={stage === 'active'} /></div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm text-ink-300">{corp ? 'Proposta corporativa para' : 'Proposta para'}</p>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{q.company_name || q.contact_name}</h1>
            <p className="mt-1 text-sm text-ink-400">{totalVehicles} veículo{totalVehicles > 1 ? 's' : ''} · {q.term_months} meses · válida até {new Date(q.valid_until).toLocaleDateString('pt-BR')}{q.partner_link !== 'none' && ` · ${{ xgs: 'Cliente XGS', marte: 'Cliente Marte Track', combo: 'XGS + Marte Track' }[q.partner_link]}`}</p>
          </div>
          {p.campaign && <Badge tone="gold" className="self-start sm:self-auto"><Sparkles className="size-3.5" /> {p.campaign.name}</Badge>}
        </div>

        {/* Apresentação animada */}
        <Card className="mt-6 overflow-hidden p-4 sm:p-6">
          {mainVehicle && (() => {
            const it = items[focus] ?? items[0];
            const v = { image_url: it.image_url, kind: it.kind, name: [it.brand_name, it.model_name].filter(Boolean).join(' ') || it.category_name };
            return <>
              <VehicleStage key={`${focus}-${focusPremium}-${v.name}`} vehicle={v} mode={focusPremium ? 'premium' : 'essencial'} towImage={p.company.tow_image_url} />
              <p className="mt-2 text-center text-xs text-ink-300">{v.name}: {focusPremium ? 'Premium com assistência de guincho' : 'Essencial — rastreamento e bloqueio'}</p>
            </>;
          })()}
          {items.length > 1 || totalVehicles > 1 ? (
            <div className="mt-5"><FleetComposition active={focus} onPick={setFocus} items={items.map((i, idx) => {
              const n = shownSel[keyOf(idx)] ?? 0;
              return { image_url: i.image_url, kind: i.kind, name: [i.brand_name, i.model_name].filter(Boolean).join(' ') || i.category_name, quantity: i.quantity, illustrative: (i as any).is_generic_image !== false,
                premium: n > 0, badge: n === 0 ? 'Essencial' : n === i.quantity ? 'Premium' : `${n} Premium` };
            })} /></div>
          ) : null}
        </Card>

        {/* Estados especiais */}
        <div className="mt-6 space-y-4">
          {stage === 'custom' && <Notice tone="info" title="Orçamento personalizado">Alguns itens desta proposta exigem análise da nossa equipe (categoria especial ou frota de grande porte). Entraremos em contato pelo WhatsApp com as condições.</Notice>}
          {stage === 'expired' && (
            <Notice tone="warn" title="Proposta expirada">
              A validade desta proposta terminou. Atualize para consultar as condições vigentes.
              <div className="mt-3"><Button size="sm" loading={busy === 'renew'} onClick={() => act('renew', {}, 'Proposta atualizada!')} icon={<RefreshCw className="size-4" />}>Atualizar proposta</Button></div>
            </Notice>
          )}
          {stage === 'partner_pending' && (
            <Notice tone="info" title="Validando sua condição de parceiro">
              Recebemos seu pedido de contratação. Nossa equipe vai confirmar seu vínculo{p.partnerValidation ? ` até ${new Date(p.partnerValidation.due_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ` em até ${p.company.partner_validation_hours}h`}. Você será avisado e poderá continuar por este mesmo link.
            </Notice>
          )}
          {stage === 'partner_rejected' && (
            <Notice tone="warn" title="Não conseguimos confirmar o vínculo com o parceiro">
              Você pode seguir com os valores convencionais. Ao aceitar, a proposta será recalculada.
              <Checkbox className="mt-3" checked={acceptConv} onChange={setAcceptConv}>Aceito seguir com os valores convencionais.</Checkbox>
              <div className="mt-3"><Button size="sm" disabled={!acceptConv} loading={busy === 'accept_conventional'} onClick={() => act('accept_conventional', { accept: true }, 'Valores atualizados.')}>Continuar com valores convencionais</Button></div>
            </Notice>
          )}
          {shown.alternativeTerms.length > 0 && editable && (
            <Notice tone="info" title="Condição disponível em outro prazo">
              Alguns planos só estão disponíveis no prazo de {shown.alternativeTerms.join(' ou ')} meses.
              <div className="mt-3 flex gap-2">{shown.alternativeTerms.map((t) => <Button key={t} size="sm" variant="outline" onClick={() => changeTerm(t)}>Ver {t} meses</Button>)}</div>
            </Notice>
          )}
        </div>

        {/* Planos */}
        {!q.has_custom_items && (
          <>
            <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-bold">{editable ? 'Escolha o plano de cada veículo' : 'Planos escolhidos'}</h2>
                {editable && <p className="mt-1 text-sm text-ink-300">Combine Essencial e Premium na mesma proposta. O guincho vale só para os veículos no Premium.</p>}
                {q.is_special && stage === 'proposal' && <p className="mt-1 text-sm text-ink-300">Condição especial preparada pela nossa equipe. Para alterar prazo ou planos, fale conosco.</p>}
              </div>
              {editable && p.company.allowed_terms.length > 1 && (
                <Segmented value={term} onChange={changeTerm} options={p.company.allowed_terms.map((t) => ({ value: t, label: `${t} meses` }))} />
              )}
            </div>
            {editable && premiumAvail && totalVehicles > 1 && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2" role="group" aria-label="Aplicar o mesmo plano a todos os veículos">
                {([['Todos no Essencial', allEss, false], ['Todos no Premium + guincho', allPrem, true]] as const).map(([label, t, prem]) => {
                  const on = prem ? mixed?.premiumUnits === allPrem.premiumUnits : mixed?.premiumUnits === 0;
                  return (
                    <button key={label} type="button" onClick={() => applyAll(prem)} aria-pressed={on}
                      className={cx('focus-ring flex items-center justify-between rounded-2xl border px-4 py-3 text-left transition', on ? 'border-gold-500 bg-gold-500/10' : 'border-white/10 bg-ink-900 hover:border-gold-500/40')}>
                      <span className="text-sm font-semibold">{label}</span>
                      <span className="text-sm text-ink-200">{t.available ? `${fmtBRL(t.monthly)}/mês` : 'Indisponível'}</span>
                    </button>
                  );
                })}
              </div>
            )}
            <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
              <div className="min-w-0 space-y-3">
                {items.map((it, idx) => (
                  <PlanRow key={it.id} item={it} idx={idx} tt={shown} count={shownSel[keyOf(idx)] ?? 0} editable={editable} onChange={(n) => { changeSel(keyOf(idx), n); setFocus(idx); }} />
                ))}
              </div>
              <div className={cx('lg:sticky lg:top-20 transition-opacity', editable && !tt && 'pointer-events-none opacity-50')} aria-busy={editable && !tt}>
                <Summary t={shownMixed} term={editable ? term : q.term_months} benefits={p.benefits} canContract={canContract} onContract={contract} busy={busy === 'request_contract'} saving={saving} />
              </div>
            </div>
            {(p.contracting ? p.contracting === 'blocked' : DEMO) && <div className="mt-5"><Notice tone="warn" title="Versão de demonstração">A contratação e os pagamentos online estão bloqueados. Fale com a equipe pelo WhatsApp para contratar.</Notice></div>}
            {p.benefits.some((b) => b.scope === 'campaign' || b.scope === 'general') && (
              <div className="mt-6 grid gap-3 sm:grid-cols-3">
                {p.benefits.filter((b) => b.scope === 'campaign' || b.scope === 'general').map((b) => (
                  <div key={b.title} className="flex items-start gap-3 rounded-2xl border border-white/5 bg-ink-900 p-4 text-sm">
                    <BenefitIcon name={b.icon} className="mt-0.5 size-4 shrink-0 text-gold-400" />
                    <span><b>{b.title}</b>{b.conditional && b.condition_note && <span className="block text-xs text-ink-400">{b.condition_note}</span>}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* Fluxo de contratação */}
        <AnimatePresence mode="wait">
          <motion.div key={stage + String(p.verified)} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-8 space-y-4">
            {['contract_data', 'contract_accept', 'payment', 'payment_review', 'awaiting_template'].includes(stage) && <h2 className="text-xl font-bold">Contratação</h2>}
            {needsVerify && <VerifyGate token={token} onVerified={() => location.reload()} />}
            {!needsVerify && stage === 'contract_data' && <ContractDataForm p={p} token={token} verify={verify} onDone={load} onPhase={setPhase} />}
            {stage === 'awaiting_template' && <Notice tone="info" title="Contrato em preparação">Recebemos seus dados. O contrato está sendo preparado pela nossa equipe e ficará disponível neste link para aceite. Avisaremos pelo WhatsApp.</Notice>}
            {!needsVerify && stage === 'contract_accept' && <PreContractSummary p={p} />}
            {!needsVerify && stage === 'contract_accept' && p.sensitive?.contract && <ContractAccept p={p} token={token} verify={verify} onDone={load} onPdf={contractPdf} />}
            {!needsVerify && stage === 'payment' && ((p.sensitive?.payment?.adhesion_method ?? p.sensitive?.payment?.selected) === 'cartao' ? <CardPayment p={p} token={token} verify={verify} onDone={load} />
              : (p.sensitive?.payment?.adhesion_method ?? p.sensitive?.payment?.selected) === 'boleto' ? <BoletoPayment p={p} token={token} verify={verify} onDone={load} /> : <PixPayment p={p} token={token} verify={verify} onDone={load} />)}
            {!needsVerify && stage === 'installation' && cardPlanPending && <CardPlanAuthorize p={p} token={token} verify={verify} onDone={load} />}
            {stage === 'payment_review' && <Notice tone="info" title="Pagamento em conferência"><span className="flex items-center gap-2"><Clock className="size-4" /> Estamos conferindo a entrada do valor em nossa conta. Você será avisado assim que for confirmado.</span></Notice>}
            {!needsVerify && !cardPlanPending && (stage === 'installation' || stage === 'active') && <InstallationStatus p={p} />}
            {!needsVerify && !cardPlanPending && stage === 'installation' && <VehicleRegistration p={p} token={token} verify={verify} onDone={load} />}
            {!needsVerify && !cardPlanPending && (stage === 'installation' || stage === 'active') && <BillingCenter p={p} token={token} verify={verify} onDone={load} />}
            {stage === 'active' && <p className="flex items-center justify-center gap-2 text-sm text-gold-300"><PartyPopper className="size-4" /> Obrigado por escolher a {p.company.name}!</p>}
            {!needsVerify && p.sensitive?.contract?.status === 'accepted' && <Button variant="outline" onClick={contractPdf} icon={<Download className="size-4" />}>Baixar cópia do contrato</Button>}
            {stage === 'lost' && <Notice tone="warn" title="Proposta encerrada">Fale com a nossa equipe para uma nova proposta.</Notice>}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Barra de ações */}
      <div className="glass fixed inset-x-0 bottom-0 z-30 border-t border-white/5 pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-5xl items-center gap-2 px-4 py-3">
          <div className="relative">
            <Button variant="dark" loading={busy === 'pdf'} onClick={() => setPdfMenu(!pdfMenu)} icon={<Download className="size-4" />}><span className="hidden sm:inline">Baixar proposta em PDF</span><span className="sm:hidden">PDF</span><ChevronDown className="size-3.5" /></Button>
            <AnimatePresence>
              {pdfMenu && (
                <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} className="absolute bottom-14 left-0 w-60 overflow-hidden rounded-2xl border border-white/10 bg-ink-850 shadow-2xl">
                  {shownMixed.available && <button onClick={() => pdf('mixed')} className="block w-full px-4 py-3 text-left text-sm hover:bg-white/5">Meu plano (como na tela)</button>}
                  {premiumAvail && <button onClick={() => pdf('compare')} className="block w-full px-4 py-3 text-left text-sm hover:bg-white/5">Comparativo Essencial × Premium</button>}
                  {!shownMixed.available && !premiumAvail && <button onClick={() => pdf('compare')} className="block w-full px-4 py-3 text-left text-sm hover:bg-white/5">Resumo da proposta</button>}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <Button variant="dark" onClick={share} icon={<Share2 className="size-4" />}><span className="hidden sm:inline">Compartilhar proposta</span></Button>
          <a href={waLink(p.company.whatsapp, msg)} target="_blank" rel="noopener noreferrer" className="focus-ring ml-auto inline-flex h-11 items-center gap-2 rounded-xl bg-[#25D366] px-4 text-sm font-semibold text-black transition hover:brightness-110 active:scale-95">
            <MessageCircle className="size-4" /> WhatsApp
          </a>
        </div>
      </div>
      {busy && busy !== 'pdf' && <div className="fixed right-4 top-20 z-40"><Spinner /></div>}
    </div>
  );
}
