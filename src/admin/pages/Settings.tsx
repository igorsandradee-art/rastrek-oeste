import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Save } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Button, Card, Segmented, Spinner, Notice, Checkbox, Field, Input, useToast } from '@/components/ui';
import { buildPixPayload, normalizePixKey } from '@/shared/pix';
import { onlyDigits } from '@/shared/validators';
import { PageHeader, FieldInput, type FieldDef } from '../components';
import { useAdmin } from '../ctx';

const SECTIONS: Record<string, { title: string; fields: FieldDef[] }> = {
  brand: { title: 'Identidade', fields: [
    { key: 'brand_name', label: 'Nome da marca', type: 'text', required: true }, { key: 'slogan', label: 'Slogan', type: 'text' },
    { key: 'about_text', label: 'Apresentação institucional', type: 'textarea' },
    { key: 'logo_light_url', label: 'Logo para fundo escuro (site/propostas)', type: 'image', bucket: 'branding', hint: 'Sem logo, usamos o emblema oficial extraído do arquivo .cdr.' },
    { key: 'logo_url', label: 'Logo para fundo claro', type: 'image', bucket: 'branding' },
    { key: 'tow_image_url', label: 'Foto do guincho (plano Premium)', type: 'image', bucket: 'branding', hint: 'Use somente foto própria ou licenciada. Sem foto, o site mostra a ilustração do guincho.' },
    { key: 'tow_image_credit', label: 'Origem/licença da foto do guincho', type: 'text' }] },
  contact: { title: 'Contato', fields: [
    { key: 'whatsapp', label: 'WhatsApp comercial (com DDD)', type: 'text', hint: 'Somente números, ex.: 77999990000' }, { key: 'phone', label: 'Telefone', type: 'text' },
    { key: 'email', label: 'E-mail comercial', type: 'text' }, { key: 'instagram', label: 'Instagram', type: 'text' }, { key: 'website', label: 'Site', type: 'text' },
    { key: 'address', label: 'Endereço', type: 'text' }, { key: 'city', label: 'Cidade', type: 'text' }, { key: 'state', label: 'UF', type: 'text' }] },
  rules: { title: 'Regras comerciais', fields: [
    { key: 'proposal_validity_days', label: 'Validade da proposta (dias)', type: 'number' }, { key: 'link_expiry_days', label: 'Expiração do link individual (dias)', type: 'number' },
    { key: 'partner_validation_hours', label: 'Prazo de validação de parceiro (horas)', type: 'number' }, { key: 'default_term', label: 'Prazo padrão (meses)', type: 'number' },
    { key: 'max_vehicles_auto', label: 'Máx. de veículos com preço automático', type: 'number', hint: 'Acima disso, análise personalizada.' },
    { key: 'large_fleet_threshold', label: 'Frota que exige aprovação comercial (a partir de)', type: 'number', hint: 'Confere margem e estoque antes do contrato.' },
    { key: 'due_days_text', label: 'Dias de vencimento permitidos', type: 'text', hint: 'Separados por vírgula. Padrão: 1, 5, 10, 15, 20, 25, 30.' }] },
  pix: { title: 'PIX', fields: [
    { key: 'pix_key_type', label: 'Tipo de chave', type: 'select', options: [{ value: 'cnpj', label: 'CNPJ' }, { value: 'cpf', label: 'CPF' }, { value: 'email', label: 'E-mail' }, { value: 'phone', label: 'Telefone' }, { value: 'random', label: 'Aleatória' }] },
    { key: 'pix_key', label: 'Chave PIX comercial', type: 'text' }, { key: 'pix_beneficiary', label: 'Nome do beneficiário (até 25)', type: 'text' }, { key: 'pix_city', label: 'Cidade do beneficiário (até 15)', type: 'text' },
    { key: 'pix_instructions', label: 'Instruções ao cliente', type: 'textarea' }] },
  lgpd: { title: 'LGPD', fields: [
    { key: 'consent_text', label: 'Texto de consentimento do simulador', type: 'textarea' }, { key: 'consent_version', label: 'Versão do consentimento', type: 'text', hint: 'Altere ao mudar o texto; cada orçamento registra a versão aceita.' },
    { key: 'privacy_text', label: 'Política de privacidade (página pública)', type: 'textarea' }] },
};

export default function SettingsPage() {
  const { tenant, refreshTenants } = useAdmin(); const toast = useToast();
  const [tab, setTab] = useState('brand'); const [s, setS] = useState<any>(null); const [t, setT] = useState<any>(null); const [busy, setBusy] = useState(false); const [qr, setQr] = useState<string | null>(null);
  useEffect(() => { if (!tenant) return; supabase.from('tenant_settings').select('*').eq('tenant_id', tenant.id).single().then((r) => setS(r.data ? { ...r.data, due_days_text: (r.data.due_days ?? []).join(', ') } : r.data)); supabase.from('tenants').select('*').eq('id', tenant.id).single().then((r) => setT(r.data)); }, [tenant?.id]);
  const payload = useMemo(() => { try { return s?.pix_key ? buildPixPayload({ key: normalizePixKey(s.pix_key, s.pix_key_type), name: s.pix_beneficiary || s.brand_name, city: s.pix_city || s.city || '', amountCents: 100, txid: 'TESTE' }) : null; } catch { return null; } }, [s]);
  useEffect(() => { if (payload) QRCode.toDataURL(payload, { width: 220, margin: 1 }).then(setQr); else setQr(null); }, [payload]);
  if (!s || !t) return <div className="flex justify-center p-20"><Spinner /></div>;
  const save = async () => {
    setBusy(true);
    const { tenant_id: _a, updated_at: _b, due_days_text: dd, ...rest } = s;
    const days = [...new Set(String(dd ?? '').split(/[^\d]+/).filter(Boolean).map(Number))].filter((d) => d >= 1 && d <= 31).sort((x, y) => x - y);
    if (!days.length) { setBusy(false); return toast('error', 'Informe ao menos um dia de vencimento (1 a 31)'); }
    rest.due_days = days;
    if (rest.whatsapp) rest.whatsapp = onlyDigits(rest.whatsapp);
    const [a, b] = await Promise.all([supabase.from('tenant_settings').update(rest).eq('tenant_id', tenant!.id), supabase.from('tenants').update({ name: t.name, legal_name: t.legal_name, document: onlyDigits(t.document) || null }).eq('id', tenant!.id)]);
    setBusy(false); const err = a.error ?? b.error; toast(err ? 'error' : 'success', err?.message ?? 'Configurações salvas.'); if (!err) refreshTenants();
  };
  const sec = SECTIONS[tab];
  return (
    <div>
      <PageHeader title="Configurações" actions={<Button loading={busy} onClick={save} icon={<Save className="size-4" />}>Salvar</Button>} />
      <Segmented className="mb-6" value={tab} onChange={setTab} options={[...Object.entries(SECTIONS).map(([value, v]) => ({ value, label: v.title })), { value: 'company', label: 'Empresa' }]} />
      <Card className="p-5">
        {tab === 'company' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome da empresa (exibição)"><Input value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} /></Field>
            <Field label="Razão social (contrato)"><Input value={t.legal_name ?? ''} onChange={(e) => setT({ ...t, legal_name: e.target.value })} /></Field>
            <Field label="CNPJ (contrato)"><Input value={t.document ?? ''} onChange={(e) => setT({ ...t, document: e.target.value })} /></Field>
            <Field label="Identificador / prefixo dos códigos" hint="Alterável somente pelo administrador da plataforma."><Input disabled value={`${t.slug} · ${t.code_prefix}`} /></Field>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {sec.fields.map((f) => <div key={f.key} className={f.type === 'textarea' || f.type === 'image' ? 'sm:col-span-2' : ''}><FieldInput f={f} value={s[f.key]} onChange={(v) => setS({ ...s, [f.key]: v })} /></div>)}
            {tab === 'rules' && (
              <Field label="Prazos de contrato disponíveis" className="sm:col-span-2">
                <div className="flex gap-6 pt-1">{[12, 24, 36].map((m) => <Checkbox key={m} checked={s.allowed_terms.includes(m)} onChange={(v) => setS({ ...s, allowed_terms: v ? [...s.allowed_terms, m].sort((a: number, b: number) => a - b) : s.allowed_terms.filter((x: number) => x !== m) })}>{m} meses</Checkbox>)}</div>
                <p className="mt-1 text-xs text-ink-400">Para habilitar 36 meses, cadastre também os preços desse prazo.</p>
              </Field>
            )}
            {tab === 'pix' && (
              <div className="sm:col-span-2">
                <Notice tone="info">O QR Code estático é gerado com o valor exato de cada adesão. Sem integração bancária: confirme cada entrada no extrato antes de aprovar.</Notice>
                {qr && <div className="mt-4 flex items-center gap-4"><img src={qr} alt="QR de teste" className="w-36 rounded-xl bg-white p-2" /><p className="text-sm text-ink-300">QR de teste (R$ 1,00). Leia com o app do banco para conferir nome e chave antes de divulgar.</p></div>}
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
