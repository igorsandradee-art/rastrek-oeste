// Silhuetas vetoriais genéricas (ilustrativas) por tipo de veículo — leves, sem APIs externas.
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
    case 'moto':
      return (
        <g>
          <path d="M70 62 L98 40 L128 40 L140 52 L160 50 L176 60 L150 64 L120 66 L100 70 Z" fill={paint} />
          <path d="M96 40 L104 30 L120 30 L126 40 Z" fill="#1d1e22" />
          <path d="M150 50 L162 34 L172 34" stroke="#9a9ea8" strokeWidth={3} fill="none" strokeLinecap="round" />
          <path d="M60 78 L92 56 M178 78 L160 52" stroke="#6b6f78" strokeWidth={4} strokeLinecap="round" />
          <rect x="166" y="54" width="10" height="5" rx="2" fill="#fdb813" />
          <Wheel cx={60} cy={78} r={18} /><Wheel cx={180} cy={78} r={18} />
        </g>
      );
    case 'suv':
      return (
        <g>
          <path d="M14 76 L14 52 Q16 44 30 42 L62 40 L84 22 Q90 18 100 18 L168 18 Q178 18 182 26 L190 40 L222 46 Q232 48 232 60 L232 76 Z" fill={paint} />
          <path d="M70 40 L88 24 L122 24 L122 40 Z M128 24 L164 24 Q172 24 176 30 L182 40 L128 40 Z" fill={glass} />
          <rect x="222" y="50" width="10" height="6" rx="2" fill="#fdb813" /><rect x="14" y="50" width="6" height="6" rx="2" fill="#b91c1c" />
          <Wheel cx={60} cy={78} r={17} /><Wheel cx={190} cy={78} r={17} />
        </g>
      );
    case 'truck':
      return (
        <g>
          <rect x="8" y="14" width="150" height="58" rx="4" fill="#2a2c31" stroke="#4a4d55" />
          <path d="M8 66 H158" stroke="#fdb813" strokeWidth={2} />
          <path d="M162 72 L162 22 Q162 16 170 16 L204 16 Q214 16 218 26 L230 48 L232 72 Z" fill={paint} />
          <path d="M176 22 L204 22 Q210 22 213 28 L222 46 L176 46 Z" fill={glass} />
          <rect x="224" y="56" width="8" height="6" rx="2" fill="#fdb813" />
          <Wheel cx={40} cy={80} r={14} /><Wheel cx={72} cy={80} r={14} /><Wheel cx={200} cy={80} r={14} />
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
    default: // car / sedan
      return (
        <g>
          <path d="M12 74 L12 60 Q14 52 28 50 L66 46 Q84 28 104 26 L150 26 Q164 27 178 42 L216 48 Q230 51 232 62 L232 74 Z" fill={paint} />
          <path d="M76 46 Q90 32 106 31 L128 31 L128 46 Z M134 31 L150 31 Q160 32 170 44 L170 46 L134 46 Z" fill={glass} />
          <path d="M20 60 H226" stroke="#fdb813" strokeOpacity={0.55} strokeWidth={1.2} />
          <rect x="222" y="54" width="10" height="5" rx="2" fill="#fdb813" /><rect x="12" y="54" width="6" height="5" rx="2" fill="#b91c1c" />
          <Wheel cx={60} cy={76} r={16} /><Wheel cx={188} cy={76} r={16} />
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
export function VehicleImage({ src, kind, alt, className, showTag = true }: { src?: string | null; kind: Kind; alt: string; className?: string; showTag?: boolean }) {
  const [failed, setFailed] = useState(false);
  const generic = !src || failed;
  return (
    <div className={cx('relative', className)}>
      {generic ? <Silhouette kind={kind} className="h-full w-full" /> :
        <img src={src!} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-contain drop-shadow-[0_18px_18px_rgba(0,0,0,0.55)]" />}
      {generic && showTag && <span className="absolute bottom-0 right-0 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-ink-300">Imagem ilustrativa</span>}
    </div>
  );
}
