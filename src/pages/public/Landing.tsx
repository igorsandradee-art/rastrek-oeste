import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, MapPin, Smartphone, ShieldCheck, ChevronDown, Building2, Truck, FileText, Wifi, Camera, Sparkles, CalendarCheck, QrCode, ClipboardCheck } from 'lucide-react';
import { useConfig, waLink } from '@/lib/config';
import { PublicHeader, PublicFooter, WhatsAppFab, BenefitIcon, PartnerMark } from '@/components/brand';
import { Silhouette } from '@/components/vehicle/VehicleArt';
import { Badge, Skeleton, cx } from '@/components/ui';
import { fmtBRL } from '@/shared/money';
import type { PublicConfig } from '@/lib/types';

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
  const Card = ({ title, tier, data, benefits, highlight }: { title: string; tier: string; data?: typeof ess; benefits: typeof essBenefits; highlight?: boolean }) => (
    <motion.div layout {...fade} className={cx('relative flex flex-col rounded-3xl border p-6 sm:p-8', highlight ? 'border-gold-500/50 bg-gradient-to-b from-gold-500/[0.09] to-ink-900' : 'border-white/[0.07] bg-ink-900')}>
      {highlight && <Badge tone="gold" className="absolute -top-3 left-6 bg-ink-950">Com guincho</Badge>}
      <p className="text-sm font-semibold uppercase tracking-[0.2em] text-gold-400">{title}</p>
      {data ? (
        <>
          <div className="mt-4 flex items-end gap-1">
            <span className="text-4xl font-bold tracking-tight">{fmtBRL(data.conventional_monthly ?? data.monthly)}</span>
            <span className="pb-1 text-ink-300">/mês</span>
          </div>
          {data.conventional_monthly != null && data.monthly < data.conventional_monthly && (
            <p className="mt-1 text-sm text-ink-300">Clientes parceiros XGS a partir de <span className="font-semibold text-gold-300">{fmtBRL(data.monthly)}/mês</span></p>
          )}
          <p className="mt-1 text-sm text-ink-400">Adesão única {fmtBRL(data.adhesion)}</p>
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
        <p className="mx-auto mt-4 max-w-2xl text-ink-300">Escolha o tipo de veículo e veja as condições. Contratos de 12 ou 24 meses, sem taxa anual de renovação.</p>
      </motion.div>
      <div className="no-scrollbar mt-10 flex justify-start gap-2 overflow-x-auto pb-2 sm:justify-center">
        {autoCats.map((c) => (
          <button key={c.id} onClick={() => setCatId(c.id)} className={cx('focus-ring relative shrink-0 rounded-full px-5 py-2.5 text-sm font-medium transition', active.id === c.id ? 'text-black' : 'text-ink-200 hover:text-white bg-white/[0.03]')}>
            {active.id === c.id && <motion.span layoutId="plan-tab" className="absolute inset-0 -z-0 rounded-full bg-gold-500" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />}
            <span className="relative">{c.name}</span>
          </button>
        ))}
      </div>
      <div className={cx('mx-auto mt-10 grid gap-6', prem ? 'max-w-4xl md:grid-cols-2' : 'max-w-md')}>
        <Card title="Essencial" tier="essencial" data={ess} benefits={essBenefits} />
        {prem && <Card title="Premium" tier="premium" data={prem} benefits={[...premBenefits]} highlight />}
      </div>
      {customCats.length > 0 && (
        <p className="mt-8 text-center text-sm text-ink-300">
          {customCats.map((c) => c.name).join(', ')}: <Link to="/simular" className="text-gold-400 underline-offset-4 hover:underline">orçamento personalizado</Link>.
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
  const marte = cfg?.partners.find((p) => p.slug === 'marte');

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
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link to="/simular" className="focus-ring group inline-flex h-14 items-center justify-center gap-2 rounded-2xl bg-gold-500 px-7 text-base font-semibold text-black shadow-[0_10px_40px_-10px_rgba(253,184,19,0.7)] transition hover:bg-gold-400 active:scale-95">
                Simular meu orçamento <ArrowRight className="size-5 transition group-hover:translate-x-1" />
              </Link>
              {cfg?.company.whatsapp && (
                <a href={waLink(cfg.company.whatsapp, 'Olá! Quero saber mais sobre o rastreamento Rastrek.')} target="_blank" rel="noopener noreferrer" className="focus-ring inline-flex h-14 items-center justify-center rounded-2xl border border-white/15 px-7 font-semibold transition hover:border-white/40">Falar no WhatsApp</a>
              )}
            </motion.div>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-ink-300">
              {minMonthly != null ? <span>A partir de <b className="text-white">{fmtBRL(minMonthly)}/mês</b>*</span> : !error && <Skeleton className="h-5 w-40" />}
              <span className="flex items-center gap-1.5"><ShieldCheck className="size-4 text-gold-400" /> Sem taxa anual</span>
              <span className="flex items-center gap-1.5"><Smartphone className="size-4 text-gold-400" /> App 24h</span>
            </div>
            {minMonthly != null && <p className="mt-2 text-xs text-ink-500">*Menor mensalidade da tabela vigente, conforme categoria, parceria e prazo. Simule para ver o seu valor.</p>}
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
            <Link to="/simular?tipo=frota" className="focus-ring mt-8 inline-flex h-12 items-center gap-2 rounded-xl bg-white px-6 font-semibold text-black transition hover:bg-ink-100 active:scale-95">Simular para minha frota <ArrowRight className="size-4" /></Link>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {(['truck', 'suv', 'car', 'moto'] as const).map((k, i) => (
              <motion.div key={k} initial={{ opacity: 0, scale: 0.9 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }} transition={{ delay: i * 0.1 }} className="rounded-2xl bg-ink-950/70 p-4">
                <Silhouette kind={k} className="w-full" />
              </motion.div>
            ))}
            <p className="col-span-2 text-right text-[10px] uppercase tracking-wide text-ink-500">Imagens ilustrativas</p>
          </div>
        </motion.div>
      </section>

      {/* PARCEIROS */}
      {(xgs || marte) && (
        <section id="parceiros" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <motion.div {...fade} className="text-center">
            <p className="text-sm font-semibold uppercase tracking-[0.25em] text-gold-500">Parceiros</p>
            <h2 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">Mais vantagens juntos.</h2>
            <p className="mx-auto mt-4 max-w-2xl text-ink-300">Contrate a Rastrek individualmente ou em conjunto com nossos parceiros. Benefícios sujeitos à confirmação do vínculo.</p>
          </motion.div>
          <div className="mt-12 grid gap-6 md:grid-cols-2">
            {xgs && (
              <motion.div {...fade} className="rounded-3xl border border-white/[0.07] bg-ink-900 p-8">
                <div className="flex items-center justify-between gap-4"><PartnerMark name={xgs.name} logoUrl={xgs.logo_url} /><Wifi className="size-6 text-gold-400" /></div>
                <p className="mt-4 text-ink-300">{xgs.description}</p>
                {xgs.offers.length > 0 && <div className="mt-5 flex flex-wrap gap-2">{xgs.offers.map((o) => <Badge key={o.id}>{o.name}</Badge>)}</div>}
                <p className="mt-5 text-sm text-gold-300">Cliente XGS paga menos no rastreamento.</p>
                {xgs.website && <a href={xgs.website} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block text-sm text-ink-300 underline-offset-4 hover:text-white hover:underline">Conheça a XGS Telecom</a>}
              </motion.div>
            )}
            {marte && (
              <motion.div {...fade} className="rounded-3xl border border-white/[0.07] bg-ink-900 p-8">
                <div className="flex items-center justify-between gap-4"><PartnerMark name={marte.name} logoUrl={marte.logo_url} /><Camera className="size-6 text-gold-400" /></div>
                <p className="mt-4 text-ink-300">{marte.description}</p>
                {marte.offers.length > 0 && <div className="mt-5 flex flex-wrap gap-2">{marte.offers.map((o) => <Badge key={o.id}>{o.name}</Badge>)}</div>}
                {marte.website && <a href={marte.website} target="_blank" rel="noopener noreferrer" className="mt-4 inline-block text-sm text-ink-300 underline-offset-4 hover:text-white hover:underline">Conheça a Marte Track</a>}
              </motion.div>
            )}
          </div>
          <div className="mt-6 grid gap-3 text-center text-sm sm:grid-cols-4">
            {['Rastrek individual', 'XGS + Rastrek', 'Marte Track + Rastrek', 'Combo completo'].map((m) => <div key={m} className="rounded-2xl border border-white/5 bg-ink-900/60 px-4 py-3 text-ink-200">{m}</div>)}
          </div>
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
    </div>
  );
}
