// Entrega da fila de e-mails (email_outbox). Sem provedor configurado (RESEND_API_KEY + EMAIL_FROM no servidor),
// nada é enviado: os itens ficam como "not_configured" e podem ser reenviados depois. Nenhuma comunicação real sem configuração.
import { db } from './core';

export async function deliverOutbox(tenantId: string, fetcher: typeof fetch = fetch) {
  const key = process.env.RESEND_API_KEY; const from = process.env.EMAIL_FROM;
  const q = await db().from('email_outbox').select('id,to_email,subject,body,attempts').eq('tenant_id', tenantId)
    .in('status', ['queued', 'failed', 'not_configured']).lt('attempts', 5).order('created_at').limit(50);
  const items = (q.data ?? []) as any[];
  const out = { sent: 0, failed: 0, not_configured: 0 };
  for (const m of items) {
    if (!key || !from) {
      await db().from('email_outbox').update({ status: 'not_configured', last_error: 'Provedor de e-mail não configurado' }).eq('id', m.id);
      out.not_configured++; continue;
    }
    try {
      const r = await fetcher('https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from, to: [m.to_email], subject: m.subject, text: m.body }) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      await db().from('email_outbox').update({ status: 'sent', sent_at: new Date().toISOString(), attempts: m.attempts + 1, last_error: null }).eq('id', m.id);
      out.sent++;
    } catch (e: any) {
      await db().from('email_outbox').update({ status: 'failed', attempts: m.attempts + 1, last_error: String(e?.message ?? e).slice(0, 300) }).eq('id', m.id);
      out.failed++;
    }
  }
  return out;
}
