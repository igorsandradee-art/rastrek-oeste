import type { PublicQuote } from '@/shared/pricing';
export interface Category { id: string; slug: string; name: string; kind: string; pricing_mode: 'auto' | 'custom'; premium_enabled: boolean; generic_image_url: string | null; sort: number }
export interface Brand { id: string; name: string; logo_url: string | null }
export interface Model { id: string; brand_id: string; category_id: string; name: string; generation?: string | null; year_from: number | null; year_to: number | null; image_url: string | null }
export interface Benefit { scope: 'essencial' | 'premium' | 'campaign' | 'general'; title: string; description: string | null; conditional: boolean; condition_note: string | null; icon: string | null; sort: number }
export interface Partner { id: string; slug: string; name: string; description: string | null; website: string | null; logo_url: string | null; channel: string | null; offers: { id: string; name: string }[] }
export interface Company { name: string; slogan: string | null; about: string | null; whatsapp: string | null; email: string | null; phone: string | null; address?: string | null; city: string | null; state: string | null; instagram: string | null; website: string | null; logo_url: string | null; logo_light_url: string | null; legal_name?: string | null; document?: string | null; tow_image_url?: string | null; tow_image_credit?: string | null }
export interface PublicConfig {
  tenant: { slug: string; name: string };
  company: Company;
  rules: { allowed_terms: number[]; conventional_terms?: number[]; default_term: number; partner_validation_hours: number; proposal_validity_days: number; consent_text: string; consent_version: string; privacy_text: string | null };
  categories: Category[]; brands: Brand[]; models: Model[];
  fromPrices: { category_id: string; tier: 'essencial' | 'premium'; monthly: number; conventional_monthly: number | null; adhesion: number; conventional_by_term?: Record<string, number> }[];
  benefits: Benefit[]; campaign: { name: string; headline: string | null; description: string | null } | null;
  faqs: { question: string; answer: string }[]; partners: Partner[];
}
export interface ProposalItem { id: string; category_id: string; category_slug: string; category_name: string; brand_name: string | null; model_name: string | null; year: number | null; quantity: number; image_url: string | null; is_generic_image: boolean; kind: string; pricing: any }
export interface Proposal { contracting?: 'real' | 'demo' | 'blocked';
  quote: {
    code: string; created_at: string; valid_until: string; customer_type: 'pf' | 'pj' | 'frota'; contact_name: string; company_name: string | null; trade_name: string | null;
    responsible_name: string | null; city: string | null; partner_link: string; partner_offer_label: string | null; channel: string; requested_channel: string;
    term_months: number; selected_tier: 'essencial' | 'premium' | 'mixed' | null; is_special?: boolean; has_custom_items: boolean; quote_status: string; partner_status: string; contract_status: string;
    payment_status: string; installation_status: string; client_status: string; stage: string;
  };
  items: ProposalItem[]; pricing: PublicQuote; benefits: Benefit[]; campaign: PublicConfig['campaign'];
  partnerValidation: { status: string; due_at: string } | null;
  company: Company & { partner_validation_hours: number; allowed_terms: number[] };
  verified: boolean;
  sensitive: null | {
    due_day?: number | null;
    customer: any; contract: { rendered_body: string; body_sha256: string; status: string; accepted_at: string | null; template_version: number; validation_code?: string | null; evidence_sha256?: string | null; accepted_name?: string | null; accepted_document?: string | null } | null;
    payments: { id: string; kind: string; installment: number; amount_cents: number; due_date: string | null; status: string; txid: string | null; rejection_reason: string | null;
      method?: string; boleto_line?: string | null; pix_payload?: string | null; dunning_stage?: string | null; approved_at?: string | null; provider_ref?: string | null; attempts?: number; last_attempt_status?: string | null; last_attempt_reason?: string | null; next_retry_at?: string | null; vehicle_id?: string | null }[];
    payment?: { selected: import('@/shared/payments').PayMethod | null; online: boolean; retry: { max_attempts: number; interval_days: number }; can_switch_pix?: boolean; can_switch_card?: boolean;
      options: { method: import('@/shared/payments').PayMethod; label: string; preferred: boolean; monthly: number | null; adhesion: number | null; plan: import('@/shared/payments').CardPlanQuote | null }[];
      adhesion_method: import('@/shared/payments').PayMethod | null;
      adhesion_options: { method: import('@/shared/payments').PayMethod; label: string }[];
      provider: { name: string; confirmed: boolean; note: string; first_installment_days: number | null } | null;
      card_plan: { status: string; installments: number; installment_cents: number; total_cents: number; first_installment_days: number | null; card_brand: string; card_last4: string; authorized_at: string; refunded_cents: number; simulated: boolean } | null;
      card_plan_last: { status: string; reason: string | null; last4: string } | null;
      card_plan_offer: import('@/shared/payments').CardPlanQuote | null;
      needs_card_plan: boolean;
      card: { status: string; brand: string; last4: string; exp: string; failed: number } | null };
    installation: { status: string; scheduled_date: string | null; scheduled_time: string | null; address: string | null } | null;
    vehicles: any[]; quote_phone?: string; pix: { key: string; key_type: string | null; beneficiary: string | null; city: string | null; instructions: string | null } | null;
  };
}
