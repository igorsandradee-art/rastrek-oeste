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
        <motion.div key={`p-${vehicle.name}`} className="absolute bottom-3 left-1/2 h-[86%] w-[96%] max-w-[370px] sm:max-w-[440px]"
          initial={{ x: '-160%', opacity: 0 }} animate={{ x: '-50%', opacity: 1 }} transition={{ type: 'spring', stiffness: 45, damping: 15, mass: 1.3 }}>
          {/* Guincho em foto (padrão da marca ou foto cadastrada pela empresa) com o mesmo veículo sobre a plataforma. */}
          <div className="absolute bottom-0 left-0 aspect-[5/2] w-full">
            <img src={towImage || '/brand/guincho.webp'} alt="Guincho do plano Premium" className="absolute inset-0 h-full w-full object-contain" loading="lazy" decoding="async" />
            <div className="absolute bottom-[45%] left-[14%] h-[40%] w-[39%]">
              <VehicleImage src={vehicle.image_url} kind={kind} alt={`${vehicle.name} no guincho`} className="h-full w-full" showTag={false} />
            </div>
          </div>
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
