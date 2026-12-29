import { Check } from 'lucide-react';
import { cx } from './ui';

/** Jornada única de contratação, igual no simulador e no link da proposta. */
export const JOURNEY = ['Veículos', 'Planos', 'Orçamento', 'Cadastro', 'Forma de pagamento', 'Contrato', 'Pagamento', 'Instalação'] as const;

export function JourneyProgress({ current, done = false }: { current: number; done?: boolean }) {
  return (
    <nav aria-label="Etapas da contratação" className="w-full">
      <ol className="flex items-center gap-1">
        {JOURNEY.map((s, i) => {
          const ok = done || i < current; const now = !done && i === current;
          return (
            <li key={s} className="flex min-w-0 flex-1 flex-col items-center gap-1" aria-current={now ? 'step' : undefined}>
              <span className={cx('h-1.5 w-full rounded-full transition-colors', ok ? 'bg-gold-500' : now ? 'bg-white' : 'bg-white/10')} />
              <span className={cx('hidden truncate text-[11px] sm:block', now ? 'font-semibold text-white' : ok ? 'text-gold-300' : 'text-ink-500')}>{ok && <Check className="mr-0.5 inline size-3" />}{s}</span>
            </li>
          );
        })}
      </ol>
      <p className="mt-1.5 text-xs text-ink-300 sm:hidden">Etapa {Math.min(current + 1, JOURNEY.length)} de {JOURNEY.length}: <b className="text-white">{done ? 'Concluído' : JOURNEY[current]}</b></p>
    </nav>
  );
}
