import { waLink } from '@/lib/config';
import { fmtBRL } from '@/shared/money';

export type WaTemplate = 'link' | 'followup' | 'partner_ok' | 'partner_no' | 'contract' | 'payment' | 'payment_ok' | 'payment_no' | 'schedule' | 'active';
export const WA_LABEL: Record<WaTemplate, string> = {
  link: 'Enviar link da proposta', followup: 'Acompanhamento', partner_ok: 'Parceria confirmada', partner_no: 'Parceria não confirmada', contract: 'Contrato disponível',
  payment: 'Lembrete de pagamento', payment_ok: 'Pagamento confirmado', payment_no: 'Comprovante rejeitado', schedule: 'Instalação agendada', active: 'Boas-vindas',
};
export function waMessage(t: WaTemplate, q: any, brand: string, link?: string | null, extra?: { date?: string; time?: string; reason?: string }) {
  const nome = (q.contact_name ?? '').split(' ')[0];
  const l = link ? `\n${link}` : '';
  const m: Record<WaTemplate, string> = {
    link: `Olá, ${nome}! Aqui está sua proposta ${q.code} da ${brand}:${l}\nPor ela você compara os planos, baixa o PDF e contrata online.`,
    followup: `Olá, ${nome}! Tudo bem? Ficou alguma dúvida sobre a proposta ${q.code} da ${brand}? Estou à disposição.${l}`,
    partner_ok: `Olá, ${nome}! Confirmamos seu vínculo com o parceiro. Sua condição especial na proposta ${q.code} foi liberada — é só continuar pelo link:${l}`,
    partner_no: `Olá, ${nome}. Não conseguimos confirmar o vínculo com o parceiro para a proposta ${q.code}. Você pode seguir com os valores convencionais pelo link:${l}`,
    contract: `Olá, ${nome}! O contrato da proposta ${q.code} está disponível para leitura e aceite:${l}`,
    payment: `Olá, ${nome}! Para seguirmos com a instalação, falta o pagamento da adesão${q.adhesion_total_cents ? ` (${fmtBRL(q.adhesion_total_cents)})` : ''} via PIX. Os dados estão no link:${l}`,
    payment_ok: `Olá, ${nome}! Pagamento da proposta ${q.code} confirmado. Vamos agendar a instalação. Qual o melhor dia e horário?`,
    payment_no: `Olá, ${nome}. Não identificamos o pagamento referente ao comprovante enviado (${extra?.reason ?? ''}). Pode verificar e enviar novamente pelo link?${l}`,
    schedule: `Olá, ${nome}! Instalação agendada para ${extra?.date ?? ''} ${extra?.time ?? ''}. Qualquer imprevisto, nos avise por aqui.`,
    active: `Olá, ${nome}! Seu rastreamento ${brand} está ativo. Onde você for, a Rastrek vai com você!`,
  };
  return m[t];
}
export const waTo = (phone: string, text: string) => waLink(phone, text);
