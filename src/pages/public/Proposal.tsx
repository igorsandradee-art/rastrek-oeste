import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Download, Share2, MessageCircle, Check, Clock, RefreshCw, Sparkles, ChevronDown, PartyPopper, ArrowRight } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { waLink } from '@/lib/config';
import { Logo, BenefitIcon } from '@/components/brand';
import { Button, Card, Badge, Notice, Spinner, Skeleton, Segmented, Checkbox, useToast, cx } from '@/components/ui';
import { VehicleStage, FleetComposition } from '@/components/vehicle/VehicleStage';
import { fmtBRL } from '@/shared/money';
const DEMO = import.meta.env.VITE_DEMO_MODE === 'true';
import type { Proposal } from '@/lib/types';
import type { PublicTier } from '@/shared/pricing';
import { VerifyGate, ContractDataForm, ContractAccept, PixPayment, InstallationStatus, VehicleRegistration, PreContractSummary, verifyKey } from './proposal/Steps';

const TIMELINE = [
  { k: 'proposal', l: 'Proposta' }, { k: 'contract', l: 'Contrato' }, { k: 'payment', l: 'Pagamento' }, { k: 'installation', l: 'Instalação' }, { k: 'active', l: 'Ativo' },
];
const stageIndex = (s: string) => ({ proposal: 0, custom: 0, expired: 0, lost: 0, partner_pending: 1, partner_rejected: 1, contract_data: 1, awaiting_template: 1, contract_accept: 1, payment: 2, payment_review: 2, installation: 3, active: 4 }[s] ?? 0);
const tierLabel = { essencial: 'Essencial', premium: 'Premium' } as const;

function PlanCard({ t, term, selected, highlight, canContract, onContract, benefits, busy }: { t: PublicTier; term: number; selected: boolean; highlight?: boolean; canContract: boolean; onContract: () => void; benefits: Proposal['benefits']; busy: boolean }) {
  const disc = t.monthlySavings > 0;
  return (
    <motion.div layout initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
      className={cx('relative flex flex-col rounded-3xl border p-6', selected ? 'border-gold-500 bg-gold-500/[0.08]' : highlight ? 'border-gold-500/40 bg-gradient-to-b from-gold-500/[0.07] to-ink-900' : 'border-white/[0.08] bg-ink-900')}>
      {selected && <Badge tone="gold" className="absolute -top-3 left-6 bg-ink-950">Plano escolhido</Badge>}
      <p className="text-sm font-semibold uppercase tracking-[0.2em] text-gold-400">{tierLabel[t.tier]}</p>
      {!t.available ? (
        <p className="mt-4 text-sm text-ink-300">{t.reason === 'premium_unavailable' ? 'Assistência de guincho disponível para motos, carros e caminhonetes/SUV.' : 'Indisponível nas condições atuais.'}</p>
      ) : (
        <>
          <div className="mt-4">
            {disc && <p className="text-sm text-ink-400 line-through">{fmtBRL(t.convMonthly)}/mês</p>}
            <p className="flex items-end gap-1"><span className="text-4xl font-bold tracking-tight">{fmtBRL(t.monthly)}</span><span className="pb-1 text-ink-300">/mês</span></p>
            {disc && <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">Você economiza {fmtBRL(t.monthlySavings)}/mês</p>}
          </div>
          <dl className="mt-5 space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-ink-300">Adesão única</dt><dd className="font-semibold">{fmtBRL(t.adhesion)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-300">1ª mensalidade</dt><dd className="font-semibold text-emerald-300">Grátis</dd></div>
            <div className="flex justify-between"><dt className="text-ink-300">Prazo</dt><dd className="font-semibold">{term} meses</dd></div>
            {t.lines.some((l: any) => l.discountNames?.length) && <div className="flex justify-between"><dt className="text-ink-300">Desconto aplicado</dt><dd className="font-semibold text-emerald-300">{[...new Set(t.lines.flatMap((l: any) => l.discountNames ?? []))].join(', ')}</dd></div>}
          </dl>
          <ul className="mt-5 space-y-2.5 text-sm">
            {benefits.map((b) => (
              <li key={b.title} className="flex gap-2.5"><BenefitIcon name={b.icon} className="mt-0.5 size-4 shrink-0 text-gold-400" /><span>{b.title}{b.conditional && b.condition_note && <span className="block text-xs text-ink-400">{b.condition_note}</span>}</span></li>
            ))}
          </ul>
          {t.lines.some((l) => l.premiumFallback) && <p className="mt-3 text-xs text-ink-400">Guincho não disponível para algumas categorias da frota; nelas aplica-se o Essencial.</p>}
          {canContract && <Button className="mt-6 w-full" size="lg" variant={highlight ? 'gold' : 'outline'} loading={busy} onClick={onContract} icon={<ArrowRight className="size-4" />}>Contratar serviço</Button>}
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
  const [view, setView] = useState<'essencial' | 'premium'>('essencial');
  const [busy, setBusy] = useState<string | null>(null);
  const [pdfMenu, setPdfMenu] = useState(false);
  const [acceptConv, setAcceptConv] = useState(false);
  const verify = sessionStorage.getItem(verifyKey(token)) ?? '';

  const load = useCallback(async () => {
    try {
      const r = await api<Proposal>(`proposal/${token}`, { headers: verify ? { 'x-verify': verify } : {} });
      setP(r); setErr(null);
      if (r.quote.selected_tier) setView(r.quote.selected_tier);
    } catch (e: any) { setErr(e instanceof ApiError ? e.message : 'Não foi possível carregar a proposta.'); }
  }, [token, verify]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (params.get('novo')) toast('success', 'Proposta gerada! Salve este link para acompanhar.'); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const items = p?.items ?? [];
  const mainVehicle = useMemo(() => {
    const it = items[0];
    return it ? { image_url: it.image_url, kind: it.kind, name: [it.brand_name, it.model_name].filter(Boolean).join(' ') || it.category_name } : null;
  }, [items]);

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
  const premiumAvail = pr.tiers.premium.available;
  const benefitsFor = (t: 'essencial' | 'premium') => p.benefits.filter((b) => b.scope === t);
  const msg = `Olá! Tenho a proposta ${q.code} da Rastrek Oeste e gostaria de falar com a equipe.`;
  const link = `${location.origin}/p/${token}`;

  const act = async (action: string, body: Record<string, unknown> = {}, ok?: string) => {
    setBusy(body.tier ? `${action}:${body.tier}` : action);
    try { await api(`proposal/${token}`, { body: { action, verify, ...body } }); if (ok) toast('success', ok); await load(); }
    catch (e: any) { toast('error', e.message); } finally { setBusy(null); }
  };
  const pdf = async (mode: 'compare' | 'essencial' | 'premium') => {
    setPdfMenu(false); setBusy('pdf');
    try { const { proposalPdf, shareOrDownload } = await import('@/lib/pdf'); await shareOrDownload(await proposalPdf(p, mode), `Proposta-${q.code}.pdf`); }
    catch { toast('error', 'Não foi possível gerar o PDF.'); } finally { setBusy(null); }
  };
  const contractPdf = async () => {
    try { const { contractPdf, shareOrDownload } = await import('@/lib/pdf'); await shareOrDownload(await contractPdf(p), `Contrato-${q.code}.pdf`); }
    catch { toast('error', 'Não foi possível gerar o PDF do contrato.'); }
  };
  const share = async () => {
    const data = { title: `Proposta ${q.code} — ${p.company.name}`, text: 'Minha proposta de rastreamento Rastrek', url: link };
    if (navigator.share) { try { await navigator.share(data); return; } catch { /* cancelado */ } }
    await navigator.clipboard.writeText(link); toast('success', 'Link copiado. Ele dá acesso à sua proposta — compartilhe somente com quem confia.');
  };
  const needsVerify = ['contract_data', 'contract_accept', 'payment', 'payment_review', 'installation', 'active'].includes(stage) && !p.verified;

  return (
    <div className="min-h-screen bg-ink-950 pb-24">
      <header className="glass sticky top-0 z-30 border-b border-white/5">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4">
          <Link to="/" className="focus-ring rounded-lg"><Logo logoUrl={p.company.logo_light_url} compact /></Link>
          <div className="text-right"><p className="text-xs text-ink-400">Proposta</p><p className="font-mono text-sm font-semibold">{q.code}</p></div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-8">
        {/* Linha do tempo */}
        <div className="no-scrollbar -mx-4 mb-8 flex overflow-x-auto px-4">
          {TIMELINE.map((s, i) => {
            const cur = stageIndex(stage); const done = i < cur || stage === 'active'; const now = i === cur && stage !== 'active';
            return (
              <div key={s.k} className="flex min-w-[96px] flex-1 items-center">
                <div className="flex flex-col items-center gap-1.5">
                  <span className={cx('flex size-8 items-center justify-center rounded-full text-xs font-bold transition', done ? 'bg-gold-500 text-black' : now ? 'bg-white text-black ring-4 ring-gold-500/30' : 'bg-ink-800 text-ink-400')}>{done ? <Check className="size-4" /> : i + 1}</span>
                  <span className={cx('text-xs', done || now ? 'text-white' : 'text-ink-400')}>{s.l}</span>
                </div>
                {i < TIMELINE.length - 1 && <div className={cx('mx-1 mb-5 h-0.5 flex-1 rounded', done ? 'bg-gold-500' : 'bg-ink-800')} />}
              </div>
            );
          })}
        </div>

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
          {premiumAvail && (
            <div className="mb-4 flex justify-center">
              <Segmented value={view} onChange={setView} options={[{ value: 'essencial', label: 'Essencial' }, { value: 'premium', label: 'Premium + guincho' }]} />
            </div>
          )}
          {mainVehicle && <VehicleStage key={view + mainVehicle.name} vehicle={mainVehicle} mode={view} />}
          {items.length > 1 || totalVehicles > 1 ? (
            <div className="mt-5"><FleetComposition items={items.map((i) => ({ image_url: i.image_url, kind: i.kind, name: [i.brand_name, i.model_name].filter(Boolean).join(' ') || i.category_name, quantity: i.quantity, illustrative: (i as any).is_generic_image !== false }))} /></div>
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
          {pr.alternativeTerms.length > 0 && stage === 'proposal' && (
            <Notice tone="info" title="Condição disponível em outro prazo">
              Alguns planos só estão disponíveis no prazo de {pr.alternativeTerms.join(' ou ')} meses.
              <div className="mt-3 flex gap-2">{pr.alternativeTerms.map((t) => <Button key={t} size="sm" variant="outline" loading={busy === 'change_term'} onClick={() => act('change_term', { term: t }, `Proposta recalculada para ${t} meses.`)}>Ver {t} meses</Button>)}</div>
            </Notice>
          )}
        </div>

        {/* Planos */}
        {!q.has_custom_items && (
          <>
            {stage === 'proposal' && p.company.allowed_terms.length > 1 && (
              <div className="mt-8 flex items-center justify-between gap-4">
                <h2 className="text-xl font-bold">Compare os planos</h2>
                <Segmented value={q.term_months} onChange={(t) => t !== q.term_months && act('change_term', { term: t })} options={p.company.allowed_terms.map((t) => ({ value: t, label: `${t} meses` }))} />
              </div>
            )}
            <div className={cx('mt-6 grid gap-5', premiumAvail || pr.tiers.premium.reason !== 'premium_unavailable' ? 'md:grid-cols-2' : 'mx-auto max-w-md')}>
              <PlanCard t={pr.tiers.essencial} term={q.term_months} selected={q.selected_tier === 'essencial'} canContract={canContract} busy={busy === 'request_contract:essencial'}
                onContract={() => act('request_contract', { tier: 'essencial' })} benefits={benefitsFor('essencial')} />
              {(premiumAvail || pr.tiers.premium.reason !== 'premium_unavailable') && (
                <PlanCard t={pr.tiers.premium} term={q.term_months} selected={q.selected_tier === 'premium'} highlight canContract={canContract} busy={busy === 'request_contract:premium'}
                  onContract={() => act('request_contract', { tier: 'premium' })} benefits={benefitsFor('premium')} />
              )}
            </div>
            {DEMO && <div className="mt-5"><Notice tone="warn" title="Versão de demonstração">A contratação e os pagamentos online estão bloqueados. Fale com a equipe pelo WhatsApp para contratar.</Notice></div>}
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
            {!needsVerify && stage === 'contract_data' && <ContractDataForm p={p} token={token} verify={verify} onDone={load} />}
            {stage === 'awaiting_template' && <Notice tone="info" title="Contrato em preparação">Recebemos seus dados. O contrato está sendo preparado pela nossa equipe e ficará disponível neste link para aceite. Avisaremos pelo WhatsApp.</Notice>}
            {!needsVerify && stage === 'contract_accept' && <PreContractSummary p={p} />}
            {!needsVerify && stage === 'contract_accept' && p.sensitive?.contract && <ContractAccept p={p} token={token} verify={verify} onDone={load} onPdf={contractPdf} />}
            {!needsVerify && stage === 'payment' && <PixPayment p={p} token={token} verify={verify} onDone={load} />}
            {stage === 'payment_review' && <Notice tone="info" title="Comprovante em conferência"><span className="flex items-center gap-2"><Clock className="size-4" /> Estamos conferindo a entrada do valor em nossa conta. Você será avisado assim que for confirmado.</span></Notice>}
            {!needsVerify && (stage === 'installation' || stage === 'active') && <InstallationStatus p={p} />}
            {!needsVerify && stage === 'installation' && <VehicleRegistration p={p} token={token} verify={verify} onDone={load} />}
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
                  {premiumAvail && <button onClick={() => pdf('compare')} className="block w-full px-4 py-3 text-left text-sm hover:bg-white/5">Comparativo Essencial × Premium</button>}
                  {pr.tiers.essencial.available && <button onClick={() => pdf('essencial')} className="block w-full px-4 py-3 text-left text-sm hover:bg-white/5">Somente Essencial</button>}
                  {premiumAvail && <button onClick={() => pdf('premium')} className="block w-full px-4 py-3 text-left text-sm hover:bg-white/5">Somente Premium</button>}
                  {!pr.tiers.essencial.available && !premiumAvail && <button onClick={() => pdf('compare')} className="block w-full px-4 py-3 text-left text-sm hover:bg-white/5">Resumo da proposta</button>}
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
