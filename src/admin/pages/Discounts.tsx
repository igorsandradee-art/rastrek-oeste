import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Card, Switch, Notice, Button, useToast } from '@/components/ui';
import { CrudPage, FieldInput, fmtDate } from '../components';
import { fmtPct } from '@/shared/money';
import { useAdmin } from '../ctx';

const KIND = [{ value: 'quantity', label: 'Quantidade' }, { value: 'category', label: 'Categoria' }, { value: 'partner', label: 'Parceiro' }, { value: 'term', label: 'Prazo' }, { value: 'campaign', label: 'Campanha' }];
const CH = [{ value: 'conventional', label: 'Convencional' }, { value: 'xgs', label: 'XGS' }, { value: 'marte', label: 'Marte' }, { value: 'combo', label: 'Combo' }];

export default function Discounts() {
  const { tenant } = useAdmin(); const toast = useToast();
  const [s, setS] = useState<any>(null); const [cats, setCats] = useState<any[]>([]);
  useEffect(() => {
    if (!tenant) return;
    supabase.from('tenant_settings').select('tenant_id,discounts_enabled,discount_stacking,max_discount_bp,min_margin_cents').eq('tenant_id', tenant.id).single().then((r) => setS(r.data));
    supabase.from('vehicle_categories').select('id,name').eq('tenant_id', tenant.id).then((r) => setCats(r.data ?? []));
  }, [tenant?.id]);
  const save = async () => {
    const r = await supabase.from('tenant_settings').update({ discounts_enabled: s.discounts_enabled, discount_stacking: s.discount_stacking, max_discount_bp: s.max_discount_bp }).eq('tenant_id', tenant!.id);
    toast(r.error ? 'error' : 'success', r.error?.message ?? 'Regras gerais salvas. Valem para novas propostas.');
  };
  const catOpts = cats.map((c) => ({ value: c.id, label: c.name }));
  return (
    <div className="space-y-8">
      {s && (
        <Card className="p-5">
          <p className="font-semibold">Regras gerais de desconto</p>
          <div className="mt-4 grid items-end gap-4 sm:grid-cols-4">
            <Switch checked={s.discounts_enabled} onChange={(v) => setS({ ...s, discounts_enabled: v })} label="Descontos ativados" />
            <Switch checked={s.discount_stacking} onChange={(v) => setS({ ...s, discount_stacking: v })} label="Permitir acumulação" />
            <FieldInput f={{ key: 'm', label: 'Desconto máximo total', type: 'percent' }} value={s.max_discount_bp} onChange={(v) => setS({ ...s, max_discount_bp: v })} />
            <Button onClick={save}>Salvar</Button>
          </div>
          <Notice className="mt-4" tone="warn">Toda oferta é validada contra a margem mínima por veículo. Descontos que gerem resultado abaixo do mínimo bloqueiam a oferta automática e o cliente é direcionado a outro prazo ou à análise personalizada.</Notice>
        </Card>
      )}
      <CrudPage table="discount_rules" title="Regras de desconto" defaults={{ active: false, kind: 'quantity', applies_to: 'monthly', percent_bp: 0, sort: 10 }}
        subtitle="Descontos progressivos sugeridos começam desativados até sua aprovação."
        fields={[{ key: 'name', label: 'Nome', type: 'text', required: true }, { key: 'kind', label: 'Tipo', type: 'select', options: KIND, required: true },
          { key: 'percent_bp', label: 'Percentual', type: 'percent' }, { key: 'applies_to', label: 'Aplica-se a', type: 'select', options: [{ value: 'monthly', label: 'Mensalidade' }, { value: 'adhesion', label: 'Adesão' }, { value: 'both', label: 'Ambos' }], required: true },
          { key: 'min_qty', label: 'Qtd. mínima de veículos', type: 'number' }, { key: 'max_qty', label: 'Qtd. máxima', type: 'number' },
          { key: 'category_id', label: 'Somente categoria', type: 'select', options: catOpts }, { key: 'channel', label: 'Somente parceria', type: 'select', options: CH },
          { key: 'term_months', label: 'Somente prazo (meses)', type: 'number' }, { key: 'starts_at', label: 'Início', type: 'datetime' }, { key: 'ends_at', label: 'Fim', type: 'datetime' },
          { key: 'budget_cents', label: 'Limite financeiro da campanha', type: 'money', nullable: true },
          { key: 'stackable', label: 'Acumulável', type: 'bool' }, { key: 'requires_custom', label: 'Encaminhar para negociação personalizada', type: 'bool' }, { key: 'active', label: 'Ativa', type: 'bool' }]}
        cols={[{ key: 'name', label: 'Regra' }, { key: 'kind', label: 'Tipo', value: (r: any) => KIND.find((k) => k.value === r.kind)?.label ?? '' },
          { key: 'percent_bp', label: '%', value: (r: any) => (r.requires_custom ? 'Negociação' : fmtPct(r.percent_bp)) },
          { key: 'range', label: 'Faixa', value: (r: any) => (r.min_qty || r.max_qty ? `${r.min_qty ?? 1}–${r.max_qty ?? '∞'}` : '—') },
          { key: 'ends_at', label: 'Validade', value: (r: any) => (r.ends_at ? fmtDate(r.ends_at) : '—') }, { key: 'active', label: 'Status', value: (r: any) => (r.active ? 'Ativa' : 'Inativa') }]} />
    </div>
  );
}
