import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { MessageCircle, Wrench, Gift, Lock, Package, BadgeCheck, Calendar, MapPin, Smartphone, Signal, Shield, Check, Truck, Star, type LucideIcon } from 'lucide-react';
import { cx } from '../ui';
import { waLink } from '@/lib/config';

/** Emblema oficial Rastrek (vetor extraído do arquivo .cdr fornecido) + identificação "Oeste". */
export function Logo({ className, light = true, logoUrl, compact }: { className?: string; light?: boolean; logoUrl?: string | null; compact?: boolean }) {
  if (logoUrl) return <img src={logoUrl} alt="Rastrek Oeste" className={cx('h-9 w-auto', className)} />;
  return (
    <span className={cx('inline-flex items-center gap-2.5', className)}>
      <img src={light ? '/brand/rastrek-emblem-light.svg' : '/brand/rastrek-emblem.svg'} alt="" className="h-9 w-auto" />
      {!compact && (
        <span className="flex flex-col leading-none">
          <span className={cx('text-[19px] font-bold italic tracking-tight', light ? 'text-white' : 'text-[#58595b]')}>Rastrek</span>
          <span className="text-[10px] font-semibold uppercase tracking-[0.32em] text-gold-500">Oeste</span>
        </span>
      )}
    </span>
  );
}

export const ICONS: Record<string, LucideIcon> = {
  wrench: Wrench, gift: Gift, lock: Lock, package: Package, 'badge-check': BadgeCheck, calendar: Calendar, 'map-pin': MapPin,
  smartphone: Smartphone, signal: Signal, shield: Shield, check: Check, truck: Truck, star: Star,
};
export const BenefitIcon = ({ name, className }: { name: string | null; className?: string }) => {
  const I = ICONS[name ?? ''] ?? Check;
  return <I className={className} />;
};

export function WhatsAppFab({ phone, text }: { phone?: string | null; text: string }) {
  if (!phone) return null;
  return (
    <motion.a href={waLink(phone, text)} target="_blank" rel="noopener noreferrer" aria-label="Falar no WhatsApp"
      initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 1, type: 'spring' }} whileHover={{ scale: 1.06 }} whileTap={{ scale: 0.94 }}
      className="fixed bottom-16 right-4 z-40 flex size-14 sm:right-5 items-center justify-center rounded-full bg-[#25D366] text-white shadow-[0_10px_30px_-5px_rgba(37,211,102,0.6)]">
      <MessageCircle className="size-7" />
    </motion.a>
  );
}

export function PartnerMark({ name, logoUrl, className }: { name: string; logoUrl?: string | null; className?: string }) {
  if (logoUrl) return <img src={logoUrl} alt={name} className={cx('h-10 w-auto object-contain', className)} loading="lazy" />;
  return <span className={cx('text-lg font-bold tracking-tight text-white', className)}>{name}</span>;
}

export function PublicHeader({ whatsapp, logoUrl, showPartners }: { whatsapp?: string | null; logoUrl?: string | null; showPartners?: boolean }) {
  return (
    <header className="glass fixed inset-x-0 top-0 z-40 border-b border-white/5">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link to="/" className="focus-ring rounded-lg"><Logo logoUrl={logoUrl} /></Link>
        <nav className="hidden items-center gap-7 text-sm text-ink-200 md:flex">
          <a href="/#planos" className="hover:text-white">Planos</a>
          <a href="/#beneficios" className="hover:text-white">Benefícios</a>
          {showPartners && <a href="/#parceiros" className="hover:text-white">Parceiros</a>}
          <a href="/#faq" className="hover:text-white">Dúvidas</a>
          <Link to="/institucional" className="hover:text-white">Institucional</Link>
        </nav>
        <div className="flex items-center gap-2">
          {whatsapp && <a href={waLink(whatsapp, 'Olá! Quero saber mais sobre o rastreamento Rastrek.')} target="_blank" rel="noopener noreferrer" className="hidden text-sm text-ink-200 hover:text-white sm:block">WhatsApp</a>}
          <Link to="/simular" className="focus-ring inline-flex h-10 items-center rounded-xl bg-gold-500 px-4 text-sm font-semibold text-black transition hover:bg-gold-400 active:scale-95">Simular</Link>
        </div>
      </div>
    </header>
  );
}

export function PublicFooter({ company }: { company?: { name: string; slogan: string | null; whatsapp: string | null; email: string | null; city: string | null; state: string | null; instagram: string | null; address?: string | null; legal_name?: string | null; document?: string | null } | null }) {
  return (
    <footer className="border-t border-white/5 bg-ink-950">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-3">
        <div className="space-y-3">
          <Logo />
          <p className="text-sm text-ink-300">{company?.slogan ?? 'Onde você for, a Rastrek vai com você'}</p>
        </div>
        <div className="space-y-2 text-sm text-ink-300">
          <p className="font-semibold text-white">Contato</p>
          {company?.whatsapp && <a className="block hover:text-white" href={waLink(company.whatsapp, 'Olá!')} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
          {company?.email && <a className="block hover:text-white" href={`mailto:${company.email}`}>{company.email}</a>}
          {company?.instagram && <a className="block hover:text-white" href={`https://instagram.com/${company.instagram.replace('@', '')}`} target="_blank" rel="noopener noreferrer">Instagram @{company.instagram.replace('@', '')}</a>}
          {company?.city && <p>{company.address ? `${company.address} — ` : ''}{company.city}{company.state ? `-${company.state}` : ''}</p>}
          {company?.document && <p className="text-xs text-ink-300">{company.legal_name ? `${company.legal_name} · ` : ''}CNPJ {company.document.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')}</p>}
        </div>
        <div className="space-y-2 text-sm text-ink-300">
          <p className="font-semibold text-white">Links</p>
          <Link to="/simular" className="block hover:text-white">Simular orçamento</Link>
          <Link to="/apresentacao" className="block hover:text-white">Conheça a Rastrek</Link>
          <Link to="/institucional" className="block hover:text-white">Apresentação institucional (PDF)</Link>
          <Link to="/privacidade" className="block hover:text-white">Privacidade e LGPD</Link>
          <Link to="/admin" className="block hover:text-white">Área administrativa</Link>
        </div>
      </div>
      <p className="pb-8 text-center text-xs text-ink-300">© {new Date().getFullYear()} {company?.name ?? 'Rastrek Oeste'}. Todos os direitos reservados.</p>
    </footer>
  );
}
