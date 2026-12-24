import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ShieldCheck, ShieldX } from 'lucide-react';
import { useConfig } from '@/lib/config';
import { api } from '@/lib/api';
import { PublicHeader, PublicFooter } from '@/components/brand';
import { Button, Input } from '@/components/ui';

const ST: Record<string, string> = { accepted: 'Aceito eletronicamente', awaiting_acceptance: 'Emitido, aguardando aceite', cancelled: 'Cancelado' };

export default function Validate() {
  const { config: cfg } = useConfig(); const c = cfg?.company;
  const params = useParams(); const [code, setCode] = useState(params.code ?? ''); const [r, setR] = useState<any>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const check = async (v = code) => {
    setBusy(true); setErr(''); setR(null);
    try { setR(await api(`validar?codigo=${encodeURIComponent(v.trim())}`)); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  useEffect(() => { if (params.code) void check(params.code); }, [params.code]); // eslint-disable-line react-hooks/exhaustive-deps
  const when = (d?: string) => (d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Bahia' }) : '—');
  return (
    <div className="min-h-screen bg-ink-950">
      <PublicHeader whatsapp={c?.whatsapp} logoUrl={c?.logo_light_url} />
      <main className="mx-auto max-w-xl px-4 pb-24 pt-28 text-ink-200 sm:px-6">
        <h1 className="text-3xl font-bold text-white">Validar contrato</h1>
        <p className="mt-2 text-sm text-ink-400">Informe o código de validação impresso no contrato para confirmar a autenticidade. Nenhum dado pessoal é exibido.</p>
        <form className="mt-6 flex gap-2" onSubmit={(e) => { e.preventDefault(); void check(); }}>
          <Input aria-label="Código de validação" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="XXXX-XXXX-XXXX" className="font-mono" />
          <Button loading={busy} type="submit">Validar</Button>
        </form>
        {err && <p className="mt-4 text-sm text-red-300">{err}</p>}
        {r && !r.found && <div className="mt-6 flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/5 p-4 text-sm"><ShieldX className="size-6 text-red-300" />Código não encontrado.</div>}
        {r?.found && (
          <div className="mt-6 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-5 text-sm">
            <p className="flex items-center gap-2 text-base font-semibold text-white"><ShieldCheck className="size-6 text-emerald-300" />{ST[r.status] ?? r.status}</p>
            <dl className="mt-4 grid gap-2">
              <div><dt className="text-ink-400">Código</dt><dd className="font-mono">{r.code}</dd></div>
              <div><dt className="text-ink-400">Proposta</dt><dd className="font-mono">{r.proposal ?? '—'}</dd></div>
              <div><dt className="text-ink-400">Versão do modelo</dt><dd>v{r.template_version}</dd></div>
              <div><dt className="text-ink-400">Emitido em</dt><dd>{when(r.issued_at)}</dd></div>
              <div><dt className="text-ink-400">Aceite</dt><dd>{r.accepted_at ? `${when(r.accepted_at)}${r.signer_initials ? ` — ${r.signer_initials}` : ''}` : 'Pendente'}</dd></div>
              <div><dt className="text-ink-400">SHA-256 do texto</dt><dd className="break-all font-mono text-xs">{r.body_sha256}</dd></div>
              {r.evidence_sha256 && <div><dt className="text-ink-400">SHA-256 das evidências</dt><dd className="break-all font-mono text-xs">{r.evidence_sha256}</dd></div>}
            </dl>
            <p className="mt-4 text-xs text-ink-400">Compare o SHA-256 acima com o impresso no PDF: se forem iguais, o texto não foi alterado.</p>
          </div>
        )}
      </main>
      <PublicFooter company={c} />
    </div>
  );
}
