export class ApiError extends Error { constructor(public status: number, message: string, public code?: string) { super(message); } }
const TENANT = (import.meta.env.VITE_TENANT_SLUG as string | undefined) || '';

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; headers?: Record<string, string>; auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...(opts.headers ?? {}) };
  if (TENANT) headers['x-tenant'] = TENANT;
  if (opts.auth) {
    const { supabase } = await import('./supabase');
    const { data } = await supabase.auth.getSession();
    if (data.session) headers.authorization = `Bearer ${data.session.access_token}`;
  }
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, { method: opts.method ?? (opts.body ? 'POST' : 'GET'), headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  } catch {
    throw new ApiError(0, 'Sem conexão. Verifique sua internet e tente novamente.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || 'Não foi possível concluir. Tente novamente.', data.code);
  return data as T;
}
