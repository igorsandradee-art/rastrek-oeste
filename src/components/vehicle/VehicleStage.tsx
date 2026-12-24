import { motion, useReducedMotion } from 'framer-motion';
import { MapPin } from 'lucide-react';
import { VehicleImage, normalizeKind, Silhouette } from './VehicleArt';
import { cx } from '../ui';

export interface StageVehicle { image_url: string | null; kind: string; name: string; quantity?: number; illustrative?: boolean; badge?: string; premium?: boolean }

function Road({ moving }: { moving: boolean }) {
  return (
    <div className="absolute inset-x-0 bottom-3 h-8 overflow-hidden">
      <div className="absolute inset-x-0 bottom-3 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent" />
      <motion.div className="absolute bottom-[10px] flex gap-6" style={{ left: 0, width: '200%' }}
        animate={moving ? { x: ['0%', '-50%'] } : undefined} transition={{ duration: 2.4, ease: 'linear', repeat: Infinity }}>
        {Array.from({ length: 40 }).map((_, i) => <span key={i} className="h-[3px] w-8 shrink-0 rounded-full bg-gold-500/40" />)}
      </motion.div>
    </div>
  );
}

function TowTruck() {
  return (
    <svg viewBox="0 0 420 120" className="h-full w-full" aria-hidden>
      <defs>
        <linearGradient id="tow-cab" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffd56b" /><stop offset="1" stopColor="#d99a00" /></linearGradient>
      </defs>
      <ellipse cx="210" cy="114" rx="200" ry="5" fill="#000" opacity="0.5" />
      {/* plataforma */}
      <path d="M10 82 L300 82 L300 92 L22 92 Z" fill="#34363c" />
      <path d="M10 82 L30 72 L300 72 L300 82 Z" fill="#4a4d55" />
      <rect x="40" y="92" width="260" height="8" fill="#1c1d21" />
      {/* cabine */}
      <path d="M300 100 L300 40 Q300 30 312 30 L360 30 Q372 30 378 42 L404 74 Q412 78 412 88 L412 100 Z" fill="url(#tow-cab)" />
      <path d="M318 38 L356 38 Q364 38 368 46 L384 70 L318 70 Z" fill="#1b2633" opacity="0.85" />
      <rect x="330" y="22" width="34" height="8" rx="3" fill="#f97316" />
      <rect x="402" y="82" width="10" height="6" rx="2" fill="#fff7d6" />
      {[70, 110, 360].map((x) => (
        <g key={x}><circle cx={x} cy={102} r={15} fill="#0b0b0c" /><circle cx={x} cy={102} r={8} fill="#2a2c31" stroke="#5a5e66" /><circle cx={x} cy={102} r={2.5} fill="#fdb813" /></g>
      ))}
    </svg>
  );
}

/** Essencial: o veículo entra suavemente. Premium: guincho transportando o mesmo modelo. */
export function VehicleStage({ vehicle, mode, className, towImage }: { vehicle: StageVehicle; mode: 'essencial' | 'premium'; className?: string; towImage?: string | null }) {
  const reduce = useReducedMotion();
  const kind = normalizeKind(vehicle.kind);
  return (
    <div className={cx('relative h-44 overflow-hidden rounded-2xl bg-[radial-gradient(ellipse_at_50%_100%,rgba(253,184,19,0.12),transparent_60%)] sm:h-52', className)}>
      <Road moving={!reduce} />
      {mode === 'essencial' ? (
        <motion.div key={`e-${vehicle.name}`} className="absolute bottom-6 left-1/2 h-[68%] w-[70%] max-w-[340px]"
          initial={{ x: '-140%', opacity: 0 }} animate={{ x: '-50%', opacity: 1 }} transition={{ type: 'spring', stiffness: 60, damping: 16, mass: 1.1 }}>
          <VehicleImage src={vehicle.image_url} kind={kind} alt={vehicle.name} className="h-full w-full" showTag={false} />
          <motion.div className="absolute -top-7 left-1/2 -ml-[18px]" initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 1.1, type: 'spring' }}>
            <span className="relative flex size-9 items-center justify-center rounded-full bg-gold-500 text-black shadow-lg">
              <MapPin className="size-5" />
              <span className="absolute inset-0 animate-ping rounded-full bg-gold-500/50" />
            </span>
          </motion.div>
        </motion.div>
      ) : (
        <motion.div key={`p-${vehicle.name}`} className="absolute bottom-3 left-1/2 h-[86%] w-[96%] max-w-[480px]"
          initial={{ x: '-160%', opacity: 0 }} animate={{ x: '-50%', opacity: 1 }} transition={{ type: 'spring', stiffness: 45, damping: 15, mass: 1.3 }}>
          {towImage ? (
            <img src={towImage} alt="Guincho do plano Premium (imagem ilustrativa)" className="h-full w-full object-contain" loading="lazy" />
          ) : (<>
            <div className="absolute inset-0"><TowTruck /></div>
            {/* mesmo veículo sobre a plataforma */}
            <div className="absolute bottom-[30%] left-[4%] h-[52%] w-[62%]">
              <VehicleImage src={vehicle.image_url} kind={kind} alt={`${vehicle.name} no guincho`} className="h-full w-full" showTag={false} />
            </div>
          </>)}
        </motion.div>
      )}
      {!vehicle.image_url && <span className="absolute right-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-ink-300">Imagem ilustrativa</span>}
    </div>
  );
}

/** Composição visual de frota: cada veículo com quantidade. */
export function FleetComposition({ items, active, onPick }: { items: StageVehicle[]; active?: number; onPick?: (i: number) => void }) {
  return (
    <div>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {items.map((v, i) => (
        <motion.button type="button" key={i} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 * i }} onClick={() => onPick?.(i)}
          aria-pressed={active === i} disabled={!onPick}
          className={cx('focus-ring relative rounded-2xl border bg-ink-850 p-3 text-left transition', active === i ? 'border-gold-500/70' : 'border-white/5', onPick && 'hover:border-gold-500/40')}>
          {v.badge && <span className={cx('absolute left-2 top-2 z-10 rounded-full px-2 py-0.5 text-[10px] font-semibold', v.premium ? 'bg-gold-500 text-black' : 'bg-black/70 text-ink-200')}>{v.badge}</span>}
          <VehicleImage src={v.image_url} illustrative={v.illustrative} showTag={false} kind={normalizeKind(v.kind)} alt={v.name} className="h-20 w-full" />
          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="truncate text-xs text-ink-200">{v.name}</p>
            <span className="rounded-full bg-gold-500 px-2 py-0.5 text-xs font-bold text-black">×{v.quantity ?? 1}</span>
          </div>
        </motion.button>
      ))}
    </div>
    {items.some((v) => v.illustrative !== false) && <p className="mt-2 text-[11px] text-ink-400">Imagens ilustrativas da categoria{onPick ? ' · toque em um veículo para ver a animação do plano' : ''}.</p>}
    </div>
  );
}
export { Silhouette };
