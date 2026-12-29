// Ilustrações vetoriais ORIGINAIS por categoria (sem marcas/logos de fabricantes) — sempre identificadas como ilustrativas.
import { useState, useId } from 'react';
import { cx } from '../ui';

export type Kind = 'moto' | 'car' | 'suv' | 'truck' | 'tractor' | 'machine' | 'boat' | 'jetski' | 'tag' | 'other';

const Wheel = ({ cx: x, cy, r }: { cx: number; cy: number; r: number }) => (
  <g>
    <circle cx={x} cy={cy} r={r} fill="#0b0b0c" />
    <circle cx={x} cy={cy} r={r * 0.62} fill="#2a2c31" stroke="#5a5e66" strokeWidth={1.2} />
    <circle cx={x} cy={cy} r={r * 0.18} fill="#fdb813" />
  </g>
);

function Body({ kind, id }: { kind: Kind; id: string }) {
  const paint = `url(#paint-${id})`, glass = `url(#glass-${id})`;
  switch (kind) {
    case 'moto': // street 160 cc (estilo urbano) — ilustração original
      return (
        <g>
          <path d="M40 46 H72" stroke="#6b6f78" strokeWidth={3} strokeLinecap="round" />
          <path d="M58 76 L112 70" stroke="#3a3d44" strokeWidth={6} strokeLinecap="round" />
          <path d="M80 54 L68 74" stroke="#fdb813" strokeWidth={4} strokeLinecap="round" />
          <rect x="34" y="64" width="78" height="7" rx="3.5" fill="#a7abb3" />
          <rect x="98" y="56" width="42" height="20" rx="4" fill="#2a2c31" stroke="#4a4d55" />
          <path d="M104 60 V72 M110 60 V72 M116 60 V72 M122 60 V72" stroke="#4a4d55" strokeWidth={1.4} />
          <path d="M56 52 L110 54 L102 64 L70 61 Z" fill={paint} />
          <path d="M60 45 L116 43 L119 52 L66 54 Q57 52 60 45 Z" fill="#141518" />
          <path d="M112 45 Q128 33 156 37 L160 52 L117 54 Z" fill={paint} />
          <path d="M120 44 Q134 38 152 40" stroke="#fdb813" strokeWidth={1.6} fill="none" />
          <rect x="42" y="47" width="12" height="5" rx="2" fill="#b91c1c" />
          <path d="M182 76 L165 32" stroke="#a7abb3" strokeWidth={5} strokeLinecap="round" />
          <path d="M156 30 L178 25" stroke="#1d1e22" strokeWidth={4} strokeLinecap="round" />
          <path d="M166 62 Q182 52 198 62" stroke="#34363c" strokeWidth={5} fill="none" strokeLinecap="round" />
          <circle cx="176" cy="41" r="8" fill="#1d1e22" /><circle cx="178" cy="41" r="5" fill="#fdb813" />
          <Wheel cx={58} cy={76} r={18} /><Wheel cx={182} cy={76} r={18} />
        </g>
      );
    case 'suv': // picape cabine dupla (estilo média) — ilustração original
      return (
        <g>
          <path d="M10 78 L10 52 L86 49 L95 26 Q97 22 104 22 L158 22 Q166 22 170 28 L184 44 L224 49 Q234 51 235 62 L235 78 Z" fill={paint} />
          <path d="M102 44 L107 28 L135 28 L135 44 Z M140 28 L157 28 Q162 28 165 32 L175 44 L140 44 Z" fill={glass} />
          <path d="M88 50 V74 M137 28 V74" stroke="#1c1d21" strokeWidth={1.4} />
          <path d="M10 56 H86" stroke="#6b6f78" strokeWidth={1.2} />
          <path d="M14 62 H232" stroke="#fdb813" strokeOpacity={0.5} strokeWidth={1.2} />
          <rect x="124" y="48" width="8" height="2.5" rx="1" fill="#9a9ea8" /><rect x="168" y="48" width="8" height="2.5" rx="1" fill="#9a9ea8" />
          <path d="M176 44 L182 40 L184 46 Z" fill="#1c1d21" />
          <path d="M222 52 L234 55 L234 60 L224 59 Z" fill="#fdb813" /><rect x="10" y="52" width="6" height="8" rx="1.5" fill="#b91c1c" />
          <path d="M34 78 A22 22 0 0 1 78 78 M172 78 A22 22 0 0 1 216 78" fill="#141518" />
          <Wheel cx={56} cy={79} r={18} /><Wheel cx={194} cy={79} r={18} />
        </g>
      );
    case 'truck': // cavalo mecânico cabine avançada (estilo pesado) — ilustração original
      return (
        <g>
          <rect x="28" y="66" width="206" height="8" rx="2" fill="#1d1e22" />
          <rect x="62" y="58" width="46" height="7" rx="2" fill="#5a5e66" />
          <path d="M140 72 L140 16 Q140 9 148 9 L216 9 Q226 9 228 18 L232 40 L235 72 Z" fill={paint} />
          <path d="M146 9 L160 2 L212 2 L218 9 Z" fill="#2a2c31" />
          <path d="M196 17 L222 17 Q225 17 226 21 L229 38 L196 38 Z" fill={glass} />
          <path d="M192 14 V70" stroke="#1c1d21" strokeWidth={1.4} />
          <path d="M140 46 H234" stroke="#fdb813" strokeWidth={2} />
          <rect x="198" y="44" width="10" height="2.5" rx="1" fill="#9a9ea8" />
          <path d="M230 22 L238 20 L238 34 L232 34" stroke="#1d1e22" strokeWidth={2.5} fill="none" />
          <rect x="152" y="62" width="30" height="10" rx="3" fill="#a7abb3" />
          <rect x="226" y="62" width="9" height="6" rx="2" fill="#fdb813" />
          <Wheel cx={68} cy={80} r={15} /><Wheel cx={102} cy={80} r={15} /><Wheel cx={206} cy={80} r={15} />
        </g>
      );
    case 'tractor':
    case 'machine':
      return (
        <g>
          <path d="M60 70 L60 40 L110 40 L110 14 L160 14 L166 40 L210 44 L214 70 Z" fill={paint} />
          <path d="M118 20 L154 20 L158 38 L118 38 Z" fill={glass} />
          <Wheel cx={190} cy={76} r={16} /><Wheel cx={90} cy={70} r={26} />
        </g>
      );
    case 'boat':
    case 'jetski':
      return (
        <g>
          <path d="M20 58 L226 58 Q214 84 180 86 L48 86 Q30 80 20 58 Z" fill={paint} />
          <path d="M90 58 L104 34 L150 34 L164 58 Z" fill={glass} />
          <path d="M10 92 Q40 86 70 92 T130 92 T190 92 T250 92" stroke="#3b82f6" strokeOpacity={0.5} strokeWidth={2} fill="none" />
        </g>
      );
    case 'tag':
      return (
        <g>
          <rect x="90" y="26" width="60" height="60" rx="16" fill={paint} />
          <circle cx="120" cy="56" r="12" fill="#0b0b0c" stroke="#fdb813" strokeWidth={3} />
        </g>
      );
    default: // sedã compacto 3 volumes (estilo popular) — ilustração original
      return (
        <g>
          <path d="M13 78 L11 64 Q12 56 18 54 L54 50 L80 32 Q84 30 92 30 L148 30 Q156 30 162 35 L184 48 L220 53 Q231 55 233 64 L232 78 Z" fill={paint} />
          <path d="M84 48 L97 35 L130 34 L130 48 Z M135 34 L148 34 Q154 34 158 38 L170 48 L135 48 Z" fill={glass} />
          <path d="M132 34 V76 M86 49 L84 74" stroke="#1c1d21" strokeWidth={1.4} />
          <path d="M16 62 H230" stroke="#fdb813" strokeOpacity={0.55} strokeWidth={1.2} />
          <rect x="116" y="53" width="8" height="2.5" rx="1" fill="#9a9ea8" /><rect x="160" y="53" width="8" height="2.5" rx="1" fill="#9a9ea8" />
          <path d="M172 48 L178 44 L180 50 Z" fill="#1c1d21" />
          <path d="M218 56 L232 59 L232 63 L220 62 Z" fill="#fdb813" /><path d="M11 58 L22 57 L22 63 L11 64 Z" fill="#b91c1c" />
          <path d="M42 78 A20 20 0 0 1 82 78 M166 78 A20 20 0 0 1 206 78" fill="#141518" />
          <Wheel cx={62} cy={80} r={15.5} /><Wheel cx={186} cy={80} r={15.5} />
        </g>
      );
  }
}

export function Silhouette({ kind, className }: { kind: Kind; className?: string }) {
  const id = kind + useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 240 100" className={className} role="img" aria-label="Imagem ilustrativa do veículo">
      <defs>
        <linearGradient id={`paint-${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5c6068" /><stop offset="0.55" stopColor="#34363c" /><stop offset="1" stopColor="#1c1d21" /></linearGradient>
        <linearGradient id={`glass-${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#9fb4c8" stopOpacity="0.55" /><stop offset="1" stopColor="#1b2633" stopOpacity="0.9" /></linearGradient>
      </defs>
      <ellipse cx="122" cy="94" rx="110" ry="5" fill="#000" opacity="0.45" />
      <Body kind={kind} id={id} />
    </svg>
  );
}

export function normalizeKind(k: string | undefined | null): Kind {
  const v = (k ?? 'car') as Kind;
  return ['moto', 'car', 'suv', 'truck', 'tractor', 'machine', 'boat', 'jetski', 'tag', 'other'].includes(v) ? v : 'car';
}

/** Imagem cadastrada (WebP/PNG transparente) ou silhueta identificada como ilustrativa. */
/** Foto padrão da categoria (marca Rastrek). Sem foto para o tipo, usa a silhueta. */
const KIND_PHOTO: Partial<Record<Kind, string>> = { car: '/brand/vehicles/carro.webp', suv: '/brand/vehicles/caminhonete-suv.webp', truck: '/brand/vehicles/caminhao.webp', moto: '/brand/vehicles/moto.webp' };
export const kindPhoto = (k: Kind) => KIND_PHOTO[k] ?? null;

export function VehicleImage({ src, kind, alt, className, showTag = true, illustrative = false }: { src?: string | null; kind: Kind; alt: string; className?: string; showTag?: boolean; illustrative?: boolean }) {
  const [failed, setFailed] = useState(0);
  const fallback = kindPhoto(kind);
  const url = failed === 0 ? src || fallback : failed === 1 && src && fallback && src !== fallback ? fallback : null;
  const generic = !url;
  return (
    <div className={cx('relative', className)}>
      {generic ? <Silhouette kind={kind} className="h-full w-full" /> :
        <img src={url!} alt={alt} loading="lazy" decoding="async" onError={() => setFailed((n) => n + 1)} className="h-full w-full object-contain drop-shadow-[0_18px_18px_rgba(0,0,0,0.55)]" />}
      {(generic || illustrative || !src) && showTag && <span className="absolute bottom-0 right-0 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-ink-300">Imagem ilustrativa</span>}
    </div>
  );
}
