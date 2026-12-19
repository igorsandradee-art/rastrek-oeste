// Máquina de estados da jornada pública (o backend aplica; o front apenas exibe).
export interface QuoteFlowState {
  quote_status: string; partner_status: string; contract_status: string; payment_status: string;
  installation_status: string; client_status: string; selected_tier: string | null; has_custom_items: boolean;
  valid_until: string; partner_link: string; channel: string;
}
export type Stage = 'proposal' | 'custom' | 'expired' | 'partner_pending' | 'partner_rejected' | 'contract_data' | 'awaiting_template'
  | 'contract_accept' | 'payment' | 'payment_review' | 'installation' | 'active' | 'lost';

export function isExpired(q: Pick<QuoteFlowState, 'valid_until' | 'contract_status'>, now = new Date()) {
  return q.contract_status === 'not_started' && new Date(q.valid_until) < now;
}

export function stageOf(q: QuoteFlowState, now = new Date()): Stage {
  if (q.client_status === 'active' || q.installation_status === 'done') return 'active';
  if (q.quote_status === 'lost') return 'lost';
  if (q.payment_status === 'approved') return 'installation';
  if (q.contract_status === 'accepted') return ['proof_received', 'in_review'].includes(q.payment_status) ? 'payment_review' : 'payment';
  if (q.contract_status === 'awaiting_acceptance') return 'contract_accept';
  if (q.contract_status === 'awaiting_template') return 'awaiting_template';
  if (q.partner_status === 'pending') return 'partner_pending';
  if (q.partner_status === 'rejected' && q.channel !== 'conventional') return 'partner_rejected';
  if (q.contract_status === 'data_pending') return 'contract_data';
  if (q.has_custom_items || q.quote_status === 'custom_analysis') return 'custom';
  if (isExpired(q, now)) return 'expired';
  return 'proposal';
}

/** Desconto de parceiro exige validação manual antes da contratação. */
export const needsPartnerValidation = (channel: string) => channel !== 'conventional';
