import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from './api';
import type { PublicConfig } from './types';

const Ctx = createContext<{ config: PublicConfig | null; error: string | null }>({ config: null, error: null });
let cache: PublicConfig | null = null;

export function ConfigProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<PublicConfig | null>(cache);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (cache) return;
    api<PublicConfig>('config').then((c) => { cache = c; setConfig(c); }).catch((e) => setError(e.message));
  }, []);
  return <Ctx.Provider value={{ config, error }}>{children}</Ctx.Provider>;
}
export const useConfig = () => useContext(Ctx);
export const waLink = (phone: string | null | undefined, text: string) => {
  const d = (phone ?? '').replace(/\D/g, '');
  const n = d.length <= 11 ? `55${d}` : d;
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
};
