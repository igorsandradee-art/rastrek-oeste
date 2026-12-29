// Apresentação institucional opcional (tela cheia, animada). Conteúdo baseado no contrato oficial —
// sem histórico, números, garantias ou funcionalidades não confirmadas.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X, ArrowRight, ArrowLeft, Satellite, RadioTower, Smartphone, MapPin, Wrench, PackageCheck, ShieldAlert, Wifi, Lock, Building2, Cpu, Signal } from 'lucide-react';
import { Logo, BenefitIcon, PartnerMark } from '@/components/brand';
import { VehicleImage } from '@/components/vehicle/VehicleArt';
import { Badge } from '@/components/ui';
import { useConfig } from '@/lib/config';
import type { PublicConfig } from '@/lib/types';

const Item = ({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) => (
  <motion.li variants={{ hidden: { opacity: 0, y: 16 }, show: { opacity: 1, y: 0 } }} className="flex gap-4 rounded-2xl border border-white/[0.07] bg-ink-900/70 p-4">
    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gold-500/10 text-gold-400">{icon}</span>
    <span><span className="block font-semibold text-white">{title}</span><span className="mt-1 block text-sm text-ink-300">{children}</span></span>
  </motion.li>
);
const List = ({ children }: { children: ReactNode }) => (
  <motion.ul initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.12, delayChildren: 0.25 } } }} className="mt-8 grid gap-3 sm:grid-cols-2">{children}</motion.ul>
);

/** Satélite → veículo → rede celular → celular do cliente. */
function FlowDiagram() {
  const node = 'flex size-14 items-center justify-center rounded-2xl border border-white/10 bg-ink-900 text-gold-400 sm:size-16';
  const steps = [
    { icon: <Satellite className="size-7" />, label: 'Sinal GPS' },
    { icon: <Cpu className="size-7" />, label: 'Rastreador no veículo' },
    { icon: <RadioTower className="size-7" />, label: 'Rede celular' },
    { icon: <Smartphone className="size-7" />, label: 'Você acompanha' },
  ];
  return (
    <div className="mt-10 flex items-start justify-between gap-1">
      {steps.map((s, i) => (
        <div key={s.label} className={i < steps.length - 1 ? 'flex flex-1 items-start' : 'flex items-start'}>
          <motion.div className="flex flex-col items-center text-center" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.3 + i * 0.35, type: 'spring' }}>
            <div className={node}>{s.icon}</div>
            <p className="mt-2 max-w-[6.5rem] text-xs text-ink-300 sm:text-sm">{s.label}</p>
          </motion.div>
          {i < steps.length - 1 && (
            <div className="relative mt-7 h-px flex-1 overflow-hidden bg-white/10 sm:mt-8">
              <motion.span className="absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-gold-500 to-transparent"
                initial={{ x: '-100%' }} animate={{ x: '300%' }} transition={{ delay: 0.5 + i * 0.35, duration: 1.4, repeat: Infinity, repeatDelay: 0.8 }} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

type Slide = { id: string; eyebrow: string; title: ReactNode; body: ReactNode };

function slides(cfg: PublicConfig | null): Slide[] {
  const xgs = cfg?.partners.find((p) => p.slug === 'xgs');
  const campaign = cfg?.benefits.filter((b) => b.scope === 'campaign') ?? [];
  const general = cfg?.benefits.filter((b) => b.scope === 'general') ?? [];
  const c = cfg?.company;
  const out: Slide[] = [
    {
      id: 'quem', eyebrow: 'Quem somos',
      title: <>Rastrek Oeste. <span className="text-gradient-gold">Onde você for, a Rastrek vai com você.</span></>,
      body: (
        <>
          <p className="mt-6 max-w-2xl text-lg text-ink-300">Rastreamento e monitoramento de veículos com atendimento local{c?.city ? ` em ${c.city}${c.state ? `-${c.state}` : ''}` : ''}, para motos, carros, caminhonetes, caminhões e frotas.</p>
          {c?.address && <p className="mt-4 flex items-center gap-2 text-sm text-ink-400"><Building2 className="size-4 text-gold-400" />{c.address}{c.city ? ` — ${c.city}/${c.state ?? ''}` : ''}</p>}
          <motion.div className="mx-auto mt-10 w-full max-w-md" initial={{ x: -300, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 50, damping: 14, delay: 0.3 }}>
            <VehicleImage kind="car" alt="Carro protegido pela Rastrek Oeste" className="aspect-[2/1] w-full" showTag={false} />
          </motion.div>
        </>
      ),
    },
    {
      id: 'como', eyebrow: 'Como funciona',
      title: 'Localização por GPS, comunicação pela rede celular.',
      body: (
        <>
          <FlowDiagram />
          <List>
            <Item icon={<MapPin className="size-5" />} title="Posição do veículo">O rastreador obtém a posição pelo GPS e a envia em intervalos programados.</Item>
            <Item icon={<Smartphone className="size-5" />} title="Acompanhamento remoto">Você consulta a localização pela internet, com login e senha exclusivos.</Item>
          </List>
        </>
      ),
    },
    {
      id: 'tec', eyebrow: 'Tecnologia',
      title: 'Equipamento com GPS, processador e modem de comunicação.',
      body: (
        <List>
          <Item icon={<Cpu className="size-5" />} title="Rastreador">Equipamento eletrônico instalado no veículo e codificado com número próprio.</Item>
          <Item icon={<Signal className="size-5" />} title="Cobertura">Funciona onde houver sinal de GPS e da rede celular da operadora.</Item>
          <Item icon={<Lock className="size-5" />} title="Bloqueio remoto">Comando que impede o funcionamento do motor, somente quando contratado e confirmado tecnicamente.</Item>
          <Item icon={<RadioTower className="size-5" />} title="Central de monitoramento">Avisa o cliente caso seja detectado defeito no equipamento.</Item>
        </List>
      ),
    },
    {
      id: 'comodato', eyebrow: 'Comodato e assistência técnica',
      title: 'O rastreador é cedido em comodato e cuidado pela nossa equipe.',
      body: (
        <List>
          <Item icon={<PackageCheck className="size-5" />} title="Comodato">O equipamento é cedido em comodato durante o contrato e devolvido ao final.</Item>
          <Item icon={<Wrench className="size-5" />} title="Instalação e assistência">Feitas por técnicos treinados e identificados, de segunda a sábado, em horário comercial.</Item>
          <Item icon={<Wrench className="size-5" />} title="Manutenção">Manutenção do módulo e dos periféricos durante a vigência, exceto danos por mau uso.</Item>
          <Item icon={<ArrowRight className="size-5" />} title="Troca de veículo">O equipamento pode ser transferido para outro veículo, com retirada e reinstalação pela nossa equipe.</Item>
        </List>
      ),
    },
    {
      id: 'roubo', eyebrow: 'Em caso de roubo ou furto',
      title: 'Auxílio da nossa central quando você mais precisa.',
      body: (
        <>
          <List>
            <Item icon={<RadioTower className="size-5" />} title="Auxílio da central">A central de monitoramento auxilia você junto aos órgãos competentes.</Item>
            <Item icon={<ShieldAlert className="size-5" />} title="Comunique as autoridades">Registre a ocorrência na polícia e, se houver, avise sua seguradora.</Item>
          </List>
          <p className="mt-6 rounded-2xl border border-amber-500/20 bg-amber-500/5 p-4 text-sm text-amber-200/90">
            Rastreamento não é seguro e não garante a recuperação do veículo. O serviço busca dificultar a ação de criminosos e depende dos sinais de GPS e da rede celular.
          </p>
        </>
      ),
    },
  ];
  if (campaign.length || general.length) out.push({
    id: 'beneficios', eyebrow: 'Benefícios',
    title: cfg?.campaign ? <>{cfg.campaign.name}: <span className="text-gradient-gold">{cfg.campaign.headline ?? 'vantagens na contratação'}</span></> : 'Vantagens na contratação',
    body: (
      <List>
        {[...campaign, ...general].slice(0, 6).map((b) => (
          <Item key={b.title} icon={<BenefitIcon name={b.icon} className="size-5" />} title={b.title}>{b.description}{b.conditional && b.condition_note ? ` (${b.condition_note})` : ''}</Item>
        ))}
      </List>
    ),
  });
  if (xgs) out.push({
    id: 'xgs', eyebrow: 'Parceria',
    title: <>Cliente {xgs.name} paga menos no rastreamento.</>,
    body: (
      <div className="mt-8 grid items-center gap-8 sm:grid-cols-[180px_1fr]">
        <motion.div initial={{ scale: 0.7, opacity: 0, rotate: -8 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} transition={{ type: 'spring', delay: 0.2 }} className="mx-auto w-40 sm:w-full">
          {xgs.logo_url ? <img src={xgs.logo_url} alt={xgs.name} className="h-auto w-full" /> : <PartnerMark name={xgs.name} />}
        </motion.div>
        <div>
          <p className="text-ink-300">{xgs.description}</p>
          {xgs.offers.length > 0 && <div className="mt-4 flex flex-wrap items-center gap-2"><Wifi className="size-4 text-gold-400" />{xgs.offers.map((o) => <Badge key={o.id}>{o.name}</Badge>)}</div>}
          <p className="mt-4 text-sm text-ink-400">Desconto somente no rastreamento, liberado após a confirmação do vínculo pela nossa equipe.</p>
        </div>
      </div>
    ),
  });
  return out;
}

export function Presentation({ onClose }: { onClose?: () => void }) {
  const { config } = useConfig();
  const nav = useNavigate();
  const list = slides(config);
  const [[i, dir], setI] = useState<[number, number]>([0, 1]);
  const last = i === list.length - 1;
  const go = useCallback((d: number) => setI(([x]) => [Math.min(Math.max(x + d, 0), list.length - 1), d]), [list.length]);
  const close = useCallback(() => (onClose ? onClose() : nav('/')), [onClose, nav]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1); if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', k);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = prev; };
  }, [go, close]);

  const s = list[i];
  return (
    <motion.div role="dialog" aria-modal="true" aria-label="Apresentação Rastrek Oeste" className="fixed inset-0 z-[60] flex flex-col bg-ink-950"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[480px] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(253,184,19,0.14),transparent)]" />
      <header className="relative flex items-center justify-between gap-3 px-4 py-4 sm:px-8">
        <Logo className="h-8" />
        <div className="flex items-center gap-2">
          <Link to="/simular" className="focus-ring inline-flex h-10 items-center gap-1.5 rounded-xl bg-gold-500 px-4 text-sm font-semibold text-black hover:bg-gold-400 whitespace-nowrap"><span className="sm:hidden">Pular</span><span className="hidden sm:inline">Pular para a simulação</span> <ArrowRight className="size-4" /></Link>
          <button type="button" onClick={close} aria-label="Fechar apresentação" className="focus-ring flex size-10 items-center justify-center rounded-xl border border-white/10 text-ink-300 hover:text-white"><X className="size-5" /></button>
        </div>
      </header>
      <div className="relative flex gap-1.5 px-4 sm:px-8" aria-hidden>
        {list.map((x, k) => <span key={x.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/10"><motion.span className="block h-full bg-gold-500" initial={false} animate={{ width: k <= i ? '100%' : '0%' }} transition={{ duration: 0.4 }} /></span>)}
      </div>
      <main className="relative flex-1 overflow-y-auto" tabIndex={0} aria-label="Apresentação">
        <AnimatePresence mode="wait" custom={dir}>
          <motion.section key={s.id} custom={dir} className="mx-auto max-w-4xl px-5 py-10 sm:px-8 sm:py-16"
            drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={0.15} onDragEnd={(_, info) => { if (info.offset.x < -80) go(1); else if (info.offset.x > 80) go(-1); }}
            variants={{ enter: (d: number) => ({ x: d * 60, opacity: 0 }), center: { x: 0, opacity: 1 }, exit: (d: number) => ({ x: d * -60, opacity: 0 }) }}
            initial="enter" animate="center" exit="exit" transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}>
            <p className="text-sm font-semibold uppercase tracking-[0.25em] text-gold-500">{s.eyebrow}</p>
            <h1 className="mt-3 text-3xl font-bold leading-tight tracking-tight sm:text-5xl">{s.title}</h1>
            {s.body}
          </motion.section>
        </AnimatePresence>
      </main>
      <footer className="relative flex items-center justify-between gap-3 border-t border-white/5 px-4 py-4 sm:px-8">
        <button type="button" onClick={() => go(-1)} disabled={i === 0} className="focus-ring inline-flex h-12 items-center gap-2 rounded-xl px-4 text-ink-300 hover:text-white disabled:opacity-30"><ArrowLeft className="size-4" />Voltar</button>
        <span className="text-sm text-ink-500">{i + 1} / {list.length}</span>
        {last ? (
          <Link to="/simular" className="focus-ring inline-flex h-12 items-center gap-2 rounded-xl bg-gold-500 px-6 font-semibold text-black hover:bg-gold-400">Simular meu orçamento <ArrowRight className="size-4" /></Link>
        ) : (
          <button type="button" onClick={() => go(1)} className="focus-ring inline-flex h-12 items-center gap-2 rounded-xl border border-white/15 px-6 font-semibold hover:border-gold-500/60">Avançar <ArrowRight className="size-4" /></button>
        )}
      </footer>
    </motion.div>
  );
}

export default function PresentationPage() {
  return <Presentation />;
}
