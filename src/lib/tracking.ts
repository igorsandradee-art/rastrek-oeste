import { api } from './api';
const KEY = 'rk_attr';
export interface Attribution { ref?: string; utm_source?: string; utm_medium?: string; utm_campaign?: string }

/** Captura ?ref= e UTMs (primeiro toque, 30 dias) e registra a visita. */
export function captureAttribution() {
  const p = new URLSearchParams(location.search);
  const a: Attribution = {
    ref: p.get('ref') ?? undefined, utm_source: p.get('utm_source') ?? undefined,
    utm_medium: p.get('utm_medium') ?? undefined, utm_campaign: p.get('utm_campaign') ?? undefined,
  };
  const has = Object.values(a).some(Boolean);
  if (has) localStorage.setItem(KEY, JSON.stringify({ ...a, at: Date.now() }));
  if (!sessionStorage.getItem('rk_visit')) {
    sessionStorage.setItem('rk_visit', '1');
    const cur = getAttribution();
    api('visit', { body: { ...cur, path: location.pathname } }).catch(() => {});
  }
}
export function getAttribution(): Attribution {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && Date.now() - v.at < 30 * 86400000) { const { at: _a, ...rest } = v; return rest; }
  } catch { /* ignora */ }
  return {};
}
