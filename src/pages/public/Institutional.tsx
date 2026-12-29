import { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Download, ArrowRight, Share2 } from 'lucide-react';
import { useConfig } from '@/lib/config';
import { PublicHeader, PublicFooter, WhatsAppFab, BenefitIcon, PartnerMark } from '@/components/brand';
import { Button, Spinner, useToast } from '@/components/ui';
import { VehicleImage, normalizeKind } from '@/components/vehicle/VehicleArt';

export default function Institutional() {
  const { config: cfg } = useConfig();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!cfg) return <div className="flex min-h-screen items-center justify-center"><Spinner className="size-7" /></div>;
  const download = async () => {
    setBusy(true);
    try { const { portfolioPdf, shareOrDownload } = await import('@/lib/pdf'); await shareOrDownload(await portfolioPdf(cfg), 'Rastrek-Oeste-Apresentacao.pdf'); }
    catch { toast('error', 'Não foi possível gerar o PDF.'); } finally { setBusy(false); }
  };
  const share = async () => {
    const url = location.href;
    if (navigator.share) { try { await navigator.share({ title: cfg.company.name, url }); return; } catch { /* cancelado */ } }
    await navigator.clipboard.writeText(url); toast('success', 'Link copiado!');
  };
  return (
    <div className="min-h-screen bg-ink-950">
      <PublicHeader whatsapp={cfg.company.whatsapp} logoUrl={cfg.company.logo_light_url} />
      <main className="mx-auto max-w-5xl px-4 pb-24 pt-28 sm:px-6">
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-sm font-semibold uppercase tracking-[0.25em] text-gold-500">Apresentação institucional</motion.p>
        <motion.h1 initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="mt-3 text-4xl font-bold tracking-tight sm:text-6xl">{cfg.company.name}</motion.h1>
        <p className="mt-3 text-xl text-gradient-gold">{cfg.company.slogan}</p>
        {cfg.company.about && <p className="mt-6 max-w-3xl text-lg text-ink-300">{cfg.company.about}</p>}
        <div className="mt-8 flex flex-wrap gap-3">
          <Button size="lg" loading={busy} onClick={download} icon={<Download className="size-5" />}>Baixar apresentação (PDF)</Button>
          <Button size="lg" variant="outline" onClick={share} icon={<Share2 className="size-5" />}>Compartilhar</Button>
        </div>

        <section className="mt-20">
          <h2 className="text-2xl font-bold">Serviços</h2>
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {(['essencial', 'premium'] as const).map((t) => (
              <div key={t} className="rounded-3xl border border-white/[0.07] bg-ink-900 p-7">
                <p className="text-sm font-semibold uppercase tracking-[0.2em] text-gold-400">Rastreamento {t === 'premium' ? 'Premium' : 'Essencial'}</p>
                <ul className="mt-4 space-y-2.5 text-sm">{cfg.benefits.filter((b) => b.scope === t).map((b) => <li key={b.title} className="flex gap-2.5"><BenefitIcon name={b.icon} className="mt-0.5 size-4 text-gold-400" />{b.title}</li>)}</ul>
              </div>
            ))}
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {cfg.categories.slice(0, 8).map((c) => (
              <div key={c.id} className="rounded-2xl bg-ink-900 p-4 text-center"><VehicleImage src={c.generic_image_url} kind={normalizeKind(c.kind)} alt={c.name} className="mx-auto h-20 w-full" showTag={false} /><p className="mt-2 text-sm">{c.name}</p></div>
            ))}
          </div>
          <p className="mt-2 text-right text-[10px] uppercase tracking-wide text-ink-300">Imagens ilustrativas</p>
        </section>

        <section className="mt-16">
          <h2 className="text-2xl font-bold">Diferenciais</h2>
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {cfg.benefits.filter((b) => b.scope === 'general' || b.scope === 'campaign').map((b) => (
              <div key={b.title} className="rounded-2xl border border-white/[0.07] bg-ink-900 p-5"><BenefitIcon name={b.icon} className="size-5 text-gold-400" /><p className="mt-3 font-semibold">{b.title}</p><p className="mt-1 text-sm text-ink-300">{b.description}</p></div>
            ))}
          </div>
        </section>

        {cfg.partners.length > 0 && (
          <section className="mt-16">
            <h2 className="text-2xl font-bold">Parceiros</h2>
            <div className="mt-6 grid gap-4 md:grid-cols-2">
              {cfg.partners.map((pt) => (
                <div key={pt.id} className="rounded-3xl border border-white/[0.07] bg-ink-900 p-7">
                  <PartnerMark name={pt.name} logoUrl={pt.logo_url} />
                  <p className="mt-3 text-sm text-ink-300">{pt.description}</p>
                  {pt.offers.length > 0 && <p className="mt-3 text-sm text-ink-200">{pt.offers.map((o) => o.name).join(' • ')}</p>}
                </div>
              ))}
            </div>
          </section>
        )}
        <div className="mt-16 text-center">
          <Link to="/simular" className="focus-ring inline-flex h-14 items-center gap-2 rounded-2xl bg-gold-500 px-8 font-semibold text-black transition hover:bg-gold-400">Simular meu orçamento <ArrowRight className="size-5" /></Link>
        </div>
      </main>
      <PublicFooter company={cfg.company} />
      <WhatsAppFab phone={cfg.company.whatsapp} text="Olá! Vi a apresentação da Rastrek Oeste." />
    </div>
  );
}
