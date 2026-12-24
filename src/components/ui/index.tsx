import { forwardRef, useId, useEffect, useState, createContext, useContext, useCallback, type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Loader2, X, CheckCircle2, AlertTriangle, Info } from 'lucide-react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variant = 'gold' | 'dark' | 'ghost' | 'outline' | 'danger' | 'success';
const variants: Record<Variant, string> = {
  gold: 'bg-gold-500 text-black hover:bg-gold-400 shadow-[0_8px_30px_-8px_rgba(253,184,19,0.55)]',
  dark: 'bg-ink-800 text-white hover:bg-ink-700 border border-white/5',
  ghost: 'bg-transparent text-ink-200 hover:bg-white/5 hover:text-white',
  outline: 'border border-white/15 text-white hover:border-gold-500/70 hover:text-gold-300 bg-white/[0.02]',
  danger: 'bg-red-500/90 text-white hover:bg-red-500',
  success: 'bg-emerald-500 text-black hover:bg-emerald-400',
};
interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean; icon?: ReactNode }
export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button({ variant = 'gold', size = 'md', loading, icon, className, children, disabled, ...p }, ref) {
  const sz = size === 'sm' ? 'h-9 px-3 text-sm rounded-lg gap-1.5' : size === 'lg' ? 'h-14 px-7 text-base rounded-2xl gap-2.5' : 'h-11 px-5 text-sm rounded-xl gap-2';
  return (
    <button ref={ref} disabled={disabled || loading} {...p}
      className={cx('focus-ring inline-flex items-center justify-center font-semibold transition-all duration-200 active:scale-[0.97] disabled:opacity-50 disabled:pointer-events-none select-none whitespace-nowrap', sz, variants[variant], className)}>
      {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
});

export function Field({ label, hint, error, children, className }: { label?: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      {label && <span className="mb-1.5 block text-[13px] font-medium text-ink-200">{label}</span>}
      {children}
      {error ? <span className="mt-1 block text-xs text-red-400">{error}</span> : hint ? <span className="mt-1 block text-xs text-ink-400">{hint}</span> : null}
    </label>
  );
}
const inputCls = 'focus-ring w-full rounded-xl border border-white/10 bg-ink-850 px-3.5 text-[15px] text-white placeholder:text-ink-400 transition-colors hover:border-white/20 focus:border-gold-500/70 disabled:opacity-60';
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} {...p} className={cx(inputCls, 'h-12', className)} />;
});
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...p }, ref) {
  return <select ref={ref} {...p} className={cx(inputCls, 'h-12 appearance-none bg-[url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2712%27 height=%2712%27 fill=%27none%27 stroke=%27%239a9ea8%27 stroke-width=%272%27%3E%3Cpath d=%27M2 4l4 4 4-4%27/%3E%3C/svg%3E")] bg-[right_14px_center] bg-no-repeat pr-9', className)}>{children}</select>;
});
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} {...p} className={cx(inputCls, 'min-h-24 py-3', className)} />;
});

export function Checkbox({ checked, onChange, children, className }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; className?: string }) {
  return (
    <label className={cx('flex cursor-pointer items-start gap-3 text-sm text-ink-200', className)}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-5 shrink-0 cursor-pointer accent-[#fdb813]" />
      <span>{children}</span>
    </label>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="focus-ring inline-flex items-center gap-3 rounded-full text-sm text-ink-200">
      <span className={cx('relative h-6 w-11 rounded-full transition-colors', checked ? 'bg-gold-500' : 'bg-ink-600')}>
        <motion.span layout transition={{ type: 'spring', stiffness: 500, damping: 30 }} className={cx('absolute top-0.5 size-5 rounded-full bg-white shadow', checked ? 'left-[22px]' : 'left-0.5')} />
      </span>
      {label}
    </button>
  );
}

export function Card({ className, children, ...p }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return <div {...p} className={cx('rounded-2xl border border-white/[0.07] bg-ink-900/80', className)}>{children}</div>;
}

const badgeTones = {
  gold: 'bg-gold-500/15 text-gold-300 ring-gold-500/30', gray: 'bg-white/5 text-ink-200 ring-white/10', green: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30',
  red: 'bg-red-500/15 text-red-300 ring-red-500/30', blue: 'bg-sky-500/15 text-sky-300 ring-sky-500/30', amber: 'bg-amber-500/15 text-amber-300 ring-amber-500/30',
};
export function Badge({ tone = 'gray', children, className }: { tone?: keyof typeof badgeTones; children: ReactNode; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap', badgeTones[tone], className)}>{children}</span>;
}

export const Spinner = ({ className }: { className?: string }) => <Loader2 className={cx('size-5 animate-spin text-gold-500', className)} />;
export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-shimmer rounded-xl bg-[linear-gradient(90deg,rgba(255,255,255,0.03),rgba(255,255,255,0.08),rgba(255,255,255,0.03))] bg-[length:200%_100%]', className)} />;
}

export function Modal({ open, onClose, title, children, wide, footer }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h); document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', h); document.body.style.overflow = ''; };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
          <motion.div role="dialog" aria-modal="true" initial={{ y: 40, opacity: 0, scale: 0.98 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 30, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
            className={cx('relative flex max-h-[92vh] w-full flex-col rounded-t-3xl border border-white/10 bg-ink-900 shadow-2xl sm:rounded-3xl', wide ? 'sm:max-w-4xl' : 'sm:max-w-lg')}>
            <div className="flex items-center justify-between gap-4 border-b border-white/5 px-5 py-4">
              <h3 className="text-base font-semibold">{title}</h3>
              <button onClick={onClose} className="focus-ring rounded-lg p-1.5 text-ink-300 hover:bg-white/5 hover:text-white" aria-label="Fechar"><X className="size-5" /></button>
            </div>
            <div className="overflow-y-auto px-5 py-5">{children}</div>
            {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-white/5 px-5 py-4">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ---------- Toasts ----------
type Toast = { id: number; tone: 'success' | 'error' | 'info'; text: string };
const ToastCtx = createContext<(tone: Toast['tone'], text: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((tone: Toast['tone'], text: string) => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s, { id, tone, text }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), 4800);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-4 z-[60] flex flex-col items-center gap-2 px-4 sm:top-auto sm:bottom-24 sm:right-6 sm:left-auto sm:items-end" aria-live="polite">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div key={t.id} initial={{ opacity: 0, y: 16, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8 }}
              className="glass pointer-events-auto flex max-w-sm items-start gap-3 rounded-2xl border border-white/10 px-4 py-3 text-sm shadow-xl">
              {t.tone === 'success' ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-400" /> : t.tone === 'error' ? <AlertTriangle className="mt-0.5 size-5 shrink-0 text-red-400" /> : <Info className="mt-0.5 size-5 shrink-0 text-gold-400" />}
              <span>{t.text}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

export function Segmented<T extends string | number>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; className?: string }) {
  const id = useId();
  return (
    <div className={cx('no-scrollbar relative inline-flex max-w-full overflow-x-auto rounded-xl border border-white/10 bg-ink-850 p-1', className)}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={cx('focus-ring relative z-10 shrink-0 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition-colors', value === o.value ? 'text-black' : 'text-ink-200 hover:text-white')}>
          {value === o.value && <motion.span layoutId={`seg-${id}`} className="absolute inset-0 -z-10 rounded-lg bg-gold-500" transition={{ type: 'spring', stiffness: 500, damping: 35 }} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      {icon && <div className="rounded-2xl bg-white/5 p-3 text-ink-300">{icon}</div>}
      <p className="font-medium">{title}</p>
      {text && <p className="max-w-sm text-sm text-ink-300">{text}</p>}
      {action}
    </div>
  );
}

export function Notice({ tone = 'info', title, children, className }: { tone?: 'info' | 'warn' | 'success' | 'error'; title?: ReactNode; children?: ReactNode; className?: string }) {
  const map = { info: 'border-sky-500/25 bg-sky-500/[0.06] text-sky-100', warn: 'border-amber-500/30 bg-amber-500/[0.07] text-amber-100', success: 'border-emerald-500/30 bg-emerald-500/[0.07] text-emerald-100', error: 'border-red-500/30 bg-red-500/[0.07] text-red-100' };
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'info' ? Info : AlertTriangle;
  return (
    <div className={cx('flex gap-3 rounded-2xl border p-4 text-sm', map[tone], className)}>
      <Icon className="mt-0.5 size-5 shrink-0 opacity-80" />
      <div className="space-y-1">{title && <p className="font-semibold">{title}</p>}{children && <div className="opacity-90">{children}</div>}</div>
    </div>
  );
}
