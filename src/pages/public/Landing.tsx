import { lazy, Suspense, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, MapPin, Smartphone, ShieldCheck, ChevronDown, Building2, Truck, FileText, Wifi, Sparkles, PlayCircle, CalendarCheck, QrCode, ClipboardCheck } from 'lucide-react';
import { useConfig, waLink } from '@/lib/config';
import { PublicHeader, PublicFooter, WhatsAppFab, BenefitIcon, PartnerMark } from '@/components/brand';
import { Silhouette } from '@/components/vehicle/VehicleArt';
import { Badge, Button, Skeleton, cx } from '@/components/ui';
import { fmtBRL } from '@/shared/money';
import type { PublicConfig } from '@/lib/types';

const Presentation = lazy(() => import('./Presentation').then((m) => ({ default: m.Presentation })));

const fade = { initial: { opacity: 0, y: 24 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: '-60px' }, transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] } } as const;

function HeroVisual() {
  return (
    <div className="relative mx-auto aspect-[4/3] w-full max-w-xl">
      <div className="bg-grid absolute inset-0 rounded-[2rem] border border-white/5 [mask-image:radial-gradient(ellipse_at_center,black_45%,transparent_75%)]" />
      <svg viewBox="0 0 400 300" className="absolute inset-0 h-full w-full" aria-hidden>
        <motion.path d="M30 250 C 90 240, 80 160, 150 150 S 230 190, 270 120 S 340 60, 370 50" fill="none" stroke="#fdb813" strokeWidth="3" strokeLinecap="round" strokeDasharray="1 0"
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 2.4, ease: 'easeInOut', delay: 0.4 }} />
        <motion.path d="M30 250 C 90 240, 80 160, 150 150 S 230 190, 270 120 S 340 60, 370 50" fill="none" stroke="#fdb813" strokeOpacity="0.25" strokeWidth="14" strokeLinecap="round"
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 2.4, ease: 'easeInOut', delay: 0.4 }} />
        <circle cx="30" cy="250" r="6" fill="#fff" />
      </svg>
      <motion.div className="absolute right-[4%] top-[6%]" initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 2.6, type: 'spring' }}>
        <span className="relative flex size-12 items-center justify-center rounded-full bg-gold-500 text-black shadow-[0_0_40px_rgba(253,184,19,0.6)]">
          <MapPin className="size-6" /><span className="absolute inset-0 animate-ping rounded-full bg-gold-500/40" />
        </span>
      </motion.div>
      <motion.div className="absolute bottom-[6%] left-[8%] w-[72%]" initial={{ x: -260, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 50, damping: 15, delay: 0.2 }}>
        <Silhouette kind="car" className="w-full" />
      </motion.div>
      <motion.div className="glass absolute left-[46%] top-[34%] rounded-2xl border border-white/10 px-4 py-3 shadow-2xl" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.4 }}>
        <p className="flex items-center gap-2 text-xs text-ink-300"><span className="size-2 rounded-full bg-emerald-400" /> Localização em tempo real</p>
        <p className="mt-1 text-sm font-semibold">Acompanhe pelo celular</p>
      </motion.div>
    </div>
  );
}

function PlansSection({ cfg }: { cfg: PublicConfig }) {
  const autoCats = cfg.categories.filter((c) => c.pricing_mode === 'auto');
  const [catId, setCatId] = useState<string | null>(null);
  const active = autoCats.find((c) => c.id === catId) ?? autoCats[1] ?? autoCats[0];
  if (!active) return null;
  const p = (tier: 'essencial' | 'premium') => cfg.fromPrices.find((f) => f.category_id === active.id && f.tier === tier);
  const ess = p('essencial'), prem = active.premium_enabled ? p('premium') : undefined;
  const essBenefits = cfg.benefits.filter((b) => b.scope === 'essencial');
  const premBenefits = cfg.benefits.filter((b) => b.scope === 'premium');
  const customCats = cfg.categories.filter((c) => c.pricing_mode === 'custom');
  const volume = (cfg.volumeOffers ?? []).filter((v) => v.category_id === active.id);
  const Card = ({ title, tier, data, benefits, highlight }: { title: string; tier: string; data?: typeof ess; benefits: typeof essBenefits; highlight?: boolean }) => (
    <motion.div layout {...fade} className={cx('relative flex flex-col rounded-3xl border p-6 sm:p-8', highlight ? 'border-gold-500/50 bg-gradient-to-b from-gold-500/[0.09] to-ink-900' : 'border-white/[0.07] bg-ink-900')}>
      {highlight && <Badge tone="gold" className="absolute -top-3 left-6 bg-ink-950">Com guincho</Badge>}
      <p className="text-sm font-semibold uppercase tracking-[0.2em] text-gold-400">{title}</p>
      {data ? (
        <>
          <AnimatePresence mode="wait">
            <motion.div key={`${active.id}-${tier}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.25 }}>
              <div className="mt-4 flex items-end gap-1">
                <span className="text-4xl font-bold tracking-tight">{fmtBRL(data.conventional_monthly ?? data.monthly)}</span>
                <span className="pb-1 text-ink-300">/mês</span>
              </div>
              <p className="mt-1 text-sm text-ink-300">Adesão única {fmtBRL(data.adhesion)} · contrato de 12 meses</p>
              {data.conventional_monthly != null && data.monthly < data.conventional_monthly && (
                <div className="mt-3 rounded-xl border border-gold-500/25 bg-gold-500/[0.06] p-3 text-sm">
                  <p className="text-ink-200">Clientes XGS: <s className="text-ink-300">{fmtBRL(data.conventional_monthly)}</s> <span className="font-semibold text-gold-300">a partir de {fmtBRL(data.monthly)}/mês</span></p>
                  <p className="text-xs text-ink-300">Economia de até {fmtBRL(data.conventional_monthly - data.monthly)}/mês · 12 ou 24 meses, mediante validação</p>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 font-medium text-emerald-300 ring-1 ring-emerald-500/25">Instalação inclusa</span>
            <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 font-medium text-emerald-300 ring-1 ring-emerald-500/25">1ª mensalidade grátis</span>
          </div>
        </>
      ) : <p className="mt-4 text-ink-300">Sob consulta</p>}
      <ul className="mt-6 space-y-3 text-sm">
        {benefits.map((b) => (
          <li key={b.title} className="flex gap-3"><BenefitIcon name={b.icon} className="mt-0.5 size-4 shrink-0 text-gold-400" />
            <span><span className="text-white">{b.title}</span>{b.conditional && b.condition_note && <span className="block text-xs text-ink-400">{b.condition_note}</span>}</span></li>
        ))}
      </ul>
      <Link to={`/simular?categoria=${active.slug}&plano=${tier}`} className={cx('focus-ring mt-8 inline-flex h-12 items-center justify-center gap-2 rounded-xl font-semibold transition active:scale-95', highlight ? 'bg-gold-500 text-black hover:bg-gold-400' : 'border border-white/15 hover:border-gold-500/60')}>
        Simular meu orçamento <ArrowRight className="size-4" />
      </Link>
    </motion.div>
  );
  return (
    <section id="planos" className="mx-auto max-w-6xl px-4 py-24 sm:px-6">
      <motion.div {...fade} className="text-center">
        <p className="text-sm font-semibold uppercase tracking-[0.25em] text-gold-500">Planos</p>
        <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-5xl">Proteção sob medida, preço justo.</h2>
        <p className="mx-auto mt-4 max-w-2xl text-ink-300">Escolha o tipo de veículo e veja as condições. Convencional em 12 meses; clientes XGS em 12 ou 24 meses. Equipamento em comodato, adesão única e sem taxa anual de renovação.</p>
      </motion.div>
      <div className="mt-10 flex flex-wrap justify-center gap-2" role="tablist" aria-label="Tipo de veículo">
        {autoCats.map((c) => (
          <button key={c.id} role="tab" aria-selected={active.id === c.id} onClick={() => setCatId(c.id)} className={cx('focus-ring relative rounded-full px-4 py-2.5 text-sm font-medium transition sm:px-5', active.id === c.id ? 'text-black' : 'text-ink-200 hover:text-white bg-white/[0.03]')}>
            {active.id === c.id && <motion.span layoutId="plan-tab" className="absolute inset-0 -z-0 rounded-full bg-gold-500" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />}
            <span className="relative">{c.name}</span>
          </button>
        ))}
      </div>
      <div className={cx('mx-auto mt-10 grid gap-6', prem ? 'max-w-4xl md:grid-cols-2' : 'max-w-md')}>
        <Card title="Essencial" tier="essencial" data={ess} benefits={essBenefits} />
        {prem && <Card title="Premium" tier="premium" data={prem} benefits={[...premBenefits]} highlight />}
      </div>
      {volume.length > 1 && (
        <motion.div {...fade} className="mx-auto mt-8 max-w-4xl overflow-hidden rounded-3xl border border-gold-500/25 bg-ink-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 px-6 py-4">
            <p className="font-semibold">Frotas de {active.name.toLowerCase()}: quanto mais veículos, menor a mensalidade</p>
            <span className="text-xs text-ink-300">valores por veículo · contrato de 12 meses</span>
          </div>
          <div className="grid grid-cols-2 gap-px bg-white/5 sm:grid-cols-4 lg:grid-cols-7">
            {volume.map((v) => (
              <div key={v.min_qty} className="bg-ink-900 px-4 py-3 text-center">
                <p className="text-xs text-ink-300">{v.max_qty == null ? `${v.min_qty} ou mais` : v.min_qty === v.max_qty ? `${v.min_qty} veículo${v.min_qty > 1 ? 's' : ''}` : `${v.min_qty} a ${v.max_qty}`}</p>
                <p className="mt-1 font-bold text-gold-300">{fmtBRL(v.monthly)}<span className="text-xs font-normal text-ink-300">/mês</span></p>
                <p className="text-[11px] text-ink-300">adesão {fmtBRL(v.adhesion)}</p>
              </div>
            ))}
          </div>
        </motion.div>
      )}
      {customCats.length > 0 && (
        <p className="mt-8 text-center text-sm text-ink-300">
          {customCats.map((c) => c.name).join(', ')}: <Link to="/simular" className="text-gold-400 underline underline-offset-4">orçamento personalizado</Link>.
        </p>
      )}
    </section>
  );
}

function Faq({ items }: { items: { question: string; answer: string }[] }) {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="divide-y divide-white/5 rounded-3xl border border-white/[0.07] bg-ink-900">
      {items.map((f, i) => (
        <div key={i}>
          <button onClick={() => setOpen(open === i ? null : i)} className="focus-ring flex w-full items-center justify-between gap-4 px-6 py-5 text-left" aria-expanded={open === i}>
            <span className="font-medium">{f.question}</span>
            <ChevronDown className={cx('size-5 shrink-0 text-ink-300 transition-transform', open === i && 'rotate-180 text-gold-400')} />
          </button>
          <AnimatePresence initial={false}>
            {open === i && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                <p className="px-6 pb-5 text-ink-300">{f.answer}</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ))}
    </div>
  );
}

export default function Landing() {
  const { config: cfg, error } = useConfig();
  const minMonthly = useMemo(() => cfg?.fromPrices.length ? Math.min(...cfg.fromPrices.map((f) => f.monthly)) : null, [cfg]);
  const campaignBenefits = cfg?.benefits.filter((b) => b.scope === 'campaign') ?? [];
  const general = cfg?.benefits.filter((b) => b.scope === 'general') ?? [];
  const xgs = cfg?.partners.find((p) => p.slug === 'xgs');
  const [intro, setIntro] = useState(false);

  return (
    <div className="min-h-screen overflow-x-hidden bg-ink-950">
      <PublicHeader whatsapp={cfg?.company.whatsapp} logoUrl={cfg?.company.logo_light_url} />

      {/* HERO */}
      <section className="relative pt-28 sm:pt-32">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[600px] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(253,184,19,0.16),transparent)]" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 pb-16 sm:px-6 lg:grid-cols-2">
          <div>
            {cfg?.campaign && (
              <motion.a href="#triplo" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="inline-flex items-center gap-2 rounded-full border border-gold-500/30 bg-gold-500/10 px-3 py-1.5 text-xs font-semibold text-gold-300">
                <Sparkles className="size-3.5" /> {cfg.campaign.name}{cfg.campaign.headline ? ` — ${cfg.campaign.headline}` : ''}
              </motion.a>
            )}
            <motion.h1 initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1, duration: 0.7 }} className="mt-6 text-[2.6rem] font-bold leading-[1.05] tracking-tight sm:text-6xl">
              Onde você for, <span className="text-gradient-gold">a Rastrek vai com você.</span>
            </motion.h1>
            <motion.p initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2, duration: 0.7 }} className="mt-6 max-w-lg text-lg text-ink-300">
              Rastreamento veicular em tempo real para motos, carros, caminhonetes, caminhões e frotas{cfg?.company.city ? ` em ${cfg.company.city} e região` : ''}. Acompanhe tudo pelo celular.
            </motion.p>
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap [&>*]:whitespace-nowrap">
              <Link to="/simular" className="focus-ring group inline-flex h-14 items-center justify-center gap-2 rounded-2xl bg-gold-500 px-7 text-base font-semibold text-black shadow-[0_10px_40px_-10px_rgba(253,184,19,0.7)] transition hover:bg-gold-400 active:scale-95">
                Simular meu orçamento <ArrowRight className="size-5 transition group-hover:translate-x-1" />
              </Link>
              <button type="button" onClick={() => setIntro(true)} className="focus-ring inline-flex h-14 items-center justify-center gap-2 rounded-2xl border border-white/15 px-6 font-semibold transition hover:border-gold-500/60">
                <PlayCircle className="size-5 text-gold-400" /> Conheça a Rastrek
              </button>
              {cfg?.company.whatsapp && (
                <a href={waLink(cfg.company.whatsapp, 'Olá! Quero saber mais sobre o rastreamento Rastrek.')} target="_blank" rel="noopener noreferrer" className="focus-ring inline-flex h-14 items-center justify-center rounded-2xl border border-white/15 px-7 font-semibold transition hover:border-white/40">Falar no WhatsApp</a>
              )}
            </motion.div>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-ink-300">
              {minMonthly != null ? <span>A partir de <b className="text-white">{fmtBRL(minMonthly)}/mês</b>*</span> : !error && <Skeleton className="h-5 w-40" />}
              <span className="flex items-center gap-1.5"><ShieldCheck className="size-4 text-gold-400" /> Sem taxa anual</span>
              <span className="flex items-center gap-1.5"><Smartphone className="size-4 text-gold-400" /> App 24h</span>
            </div>
            {minMonthly != null && <p className="mt-2 text-xs text-ink-300">*Menor mensalidade da tabela vigente, conforme categoria, parceria e prazo. Simule para ver o seu valor.</p>}
          </div>
          <HeroVisual />
        </div>
      </section>

      {/* TRIPLO BENEFÍCIO */}
      {cfg?.campaign && campaignBenefits.length > 0 && (
        <section id="triplo" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <motion.div {...fade} className="relative overflow-hidden rounded-[2rem] border border-gold-500/25 bg-gradient-to-br from-gold-500/[0.12] via-ink-900 to-ink-900 p-8 sm:p-12">
            <div className="absolute -right-24 -top-24 size-72 rounded-full bg-gold-500/20 blur-3xl" />
            <p className="text-sm font-semibold uppercase tracking-[0.25em] text-gold-400">{cfg.campaign.headline ?? 'Campanha'}</p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-5xl">{cfg.campaign.name}</h2>
            <div className="relative mt-10 grid gap-4 sm:grid-cols-3">
              {campaignBenefits.map((b, i) => (
                <motion.div key={b.title} initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.12 }}
                  className="rounded-2xl border border-white/10 bg-ink-950/60 p-6">
                  <span className="flex size-11 items-center justify-center rounded-xl bg-gold-500 text-black"><BenefitIcon name={b.icon} className="size-5" /></span>
                  <p className="mt-4 text-lg font-semibold">{b.title}</p>
                  <p className="mt-1 text-sm text-ink-300">{b.description}</p>
                </motion.div>
              ))}
            </div>
          </motion.div>
        </section>
      )}

      {/* COMO FUNCIONA */}
      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <motion.h2 {...fade} className="text-center text-3xl font-bold tracking-tight sm:text-4xl">Do orçamento à instalação, sem burocracia</motion.h2>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { i: ClipboardCheck, t: 'Simule online', d: 'Informe seus veículos e receba a proposta na hora, sem cadastro.' },
            { i: FileText, t: 'Escolha o plano', d: 'Compare Essencial e Premium e baixe a proposta em PDF.' },
            { i: QrCode, t: 'Contrate e pague', d: 'Aceite o contrato online e pague a adesão por PIX.' },
            { i: CalendarCheck, t: 'Instalação', d: 'Agendamos a instalação e seu veículo passa a ser rastreado.' },
          ].map((s, n) => (
            <motion.div key={s.t} {...fade} transition={{ ...fade.transition, delay: n * 0.08 }} className="rounded-3xl border border-white/[0.07] bg-ink-900 p-6">
              <div className="flex items-center justify-between"><s.i className="size-6 text-gold-400" /><span className="text-sm font-bold text-ink-500">0{n + 1}</span></div>
              <p className="mt-5 font-semibold">{s.t}</p><p className="mt-1 text-sm text-ink-300">{s.d}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {cfg ? <PlansSection cfg={cfg} /> : !error && <div className="mx-auto max-w-4xl px-4 py-24"><Skeleton className="h-96" /></div>}

      {/* BENEFÍCIOS */}
      {general.length > 0 && (
        <section id="beneficios" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
            <motion.div {...fade}>
              <p className="text-sm font-semibold uppercase tracking-[0.25em] text-gold-500">Benefícios</p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">Transparência do início ao fim.</h2>
              <p className="mt-4 text-ink-300">Adesão única, mensalidade fixa durante o contrato e equipamento em comodato.</p>
            </motion.div>
            <div className="grid gap-3 sm:grid-cols-2">
              {general.map((b) => (
                <motion.div key={b.title} {...fade} className="rounded-2xl border border-white/[0.07] bg-ink-900 p-5">
                  <BenefitIcon name={b.icon} className="size-5 text-gold-400" />
                  <p className="mt-3 font-semibold">{b.title}</p><p className="mt-1 text-sm text-ink-300">{b.description}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* EMPRESAS */}
      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <motion.div {...fade} className="grid gap-8 rounded-[2rem] border border-white/[0.07] bg-gradient-to-br from-ink-850 to-ink-900 p-8 sm:p-12 lg:grid-cols-[1.2fr_1fr] lg:items-center">
          <div>
            <Badge tone="gold"><Building2 className="size-3.5" /> Empresas e frotas</Badge>
            <h2 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">Gestão de frota com proposta corporativa.</h2>
            <p className="mt-4 text-ink-300">Transportadoras, prestadores de serviço e frotas mistas — carros, motos, caminhonetes e caminhões numa única proposta detalhada por veículo, pronta para o setor de compras.</p>
            {(() => { const v = (cfg?.volumeOffers ?? []).slice().sort((x, y) => x.monthly - y.monthly)[0]; const c = v && cfg?.categories.find((x) => x.id === v.category_id);
              return v && c ? <p className="mt-4 rounded-xl border border-gold-500/25 bg-gold-500/[0.06] px-4 py-3 text-sm text-ink-200">{c.name} em frota a partir de <b className="text-gold-300">{fmtBRL(v.monthly)}/mês</b> por veículo ({v.min_qty}+). Clientes XGS recebem a melhor condição elegível, sem acumular descontos.</p> : null; })()}
            <Link to="/simular?tipo=frota" className="focus-ring mt-8 inline-flex h-12 items-center gap-2 rounded-xl bg-white px-6 font-semibold text-black transition hover:bg-ink-100 active:scale-95">Simular para minha frota <ArrowRight className="size-4" /></Link>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {(['truck', 'suv', 'car', 'moto'] as const).map((k, i) => (
              <motion.div key={k} initial={{ opacity: 0, scale: 0.9 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }} transition={{ delay: i * 0.1 }} className="rounded-2xl bg-ink-950/70 p-4">
                <img src={`/brand/vehicles/${({ truck: 'caminhao', suv: 'caminhonete-suv', car: 'carro', moto: 'moto' } as const)[k]}.webp`} alt="" loading="lazy" decoding="async" width={640} height={420} className="aspect-[3/2] w-full object-contain drop-shadow-[0_14px_14px_rgba(0,0,0,0.5)]" />
              </motion.div>
            ))}
            <p className="col-span-2 text-right text-[10px] uppercase tracking-wide text-ink-300">Imagens ilustrativas</p>
          </div>
        </motion.div>
      </section>

      {/* PARCEIRO XGS */}
      {xgs && (
        <section id="parceiros" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <motion.div {...fade} className="grid items-center gap-10 overflow-hidden rounded-[2rem] border border-white/[0.07] bg-gradient-to-br from-ink-900 to-ink-950 p-8 sm:p-12 md:grid-cols-[220px_1fr]">
            <div className="mx-auto w-44 sm:w-52">{xgs.logo_url ? <img src={xgs.logo_url} alt={xgs.name} className="h-auto w-full" loading="lazy" /> : <PartnerMark name={xgs.name} />}</div>
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.25em] text-gold-500">Parceria</p>
              <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">Cliente {xgs.name} paga menos no rastreamento.</h2>
              <p className="mt-4 text-ink-300">{xgs.description}</p>
              {xgs.offers.length > 0 && <div className="mt-5 flex flex-wrap gap-2"><span className="flex items-center gap-1.5 text-sm text-ink-400"><Wifi className="size-4" />Velocidades:</span>{xgs.offers.map((o) => <Badge key={o.id}>{o.name}</Badge>)}</div>}
              <p className="mt-5 text-sm text-ink-400">O desconto vale somente para o rastreamento e é liberado após a confirmação do vínculo pela nossa equipe.</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link to="/simular"><Button icon={<ArrowRight className="size-4" />}>Simular com desconto XGS</Button></Link>
                {xgs.website && <a href={xgs.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center text-sm text-ink-300 underline-offset-4 hover:text-white hover:underline">Conheça a {xgs.name}</a>}
              </div>
            </div>
          </motion.div>
        </section>
      )}

      {cfg && cfg.faqs.length > 0 && (
        <section id="faq" className="mx-auto max-w-3xl px-4 py-20 sm:px-6">
          <motion.h2 {...fade} className="mb-10 text-center text-3xl font-bold tracking-tight sm:text-4xl">Dúvidas frequentes</motion.h2>
          <Faq items={cfg.faqs} />
        </section>
      )}

      <section className="px-4 pb-24 pt-8 sm:px-6">
        <motion.div {...fade} className="relative mx-auto max-w-4xl overflow-hidden rounded-[2rem] bg-gold-500 p-10 text-center text-black sm:p-14">
          <Truck className="absolute -left-6 -bottom-6 size-40 opacity-10" />
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Pronto para proteger seu veículo?</h2>
          <p className="mx-auto mt-3 max-w-xl text-black/70">Simule agora, sem cadastro. Receba sua proposta com código, PDF e condições na hora.</p>
          <Link to="/simular" className="focus-ring mt-8 inline-flex h-14 items-center gap-2 rounded-2xl bg-black px-8 font-semibold text-white transition hover:bg-ink-800 active:scale-95">Simular meu orçamento <ArrowRight className="size-5" /></Link>
        </motion.div>
      </section>

      {error && <p className="pb-8 text-center text-sm text-red-400">Não foi possível carregar as condições: {error}</p>}
      <PublicFooter company={cfg?.company} />
      <WhatsAppFab phone={cfg?.company.whatsapp} text="Olá! Vim pelo site e quero saber mais sobre o rastreamento." />
      <AnimatePresence>{intro && <Suspense fallback={null}><Presentation onClose={() => setIntro(false)} /></Suspense>}</AnimatePresence>
    </div>
  );
}
