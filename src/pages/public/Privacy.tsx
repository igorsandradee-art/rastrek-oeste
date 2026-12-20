import { useConfig } from '@/lib/config';
import { PublicHeader, PublicFooter } from '@/components/brand';

export default function Privacy() {
  const { config: cfg } = useConfig();
  const c = cfg?.company;
  return (
    <div className="min-h-screen bg-ink-950">
      <PublicHeader whatsapp={c?.whatsapp} logoUrl={c?.logo_light_url} />
      <main className="mx-auto max-w-3xl px-4 pb-24 pt-28 text-ink-200 sm:px-6">
        <h1 className="text-3xl font-bold text-white">Privacidade e proteção de dados</h1>
        {cfg?.rules.privacy_text ? <div className="mt-6 whitespace-pre-wrap leading-relaxed">{cfg.rules.privacy_text}</div> : (
          <div className="mt-6 space-y-4 leading-relaxed">
            <p>Os dados informados no simulador (nome, empresa, WhatsApp, cidade, e-mail opcional e informações dos veículos) são utilizados para elaborar a proposta, entrar em contato sobre ela e, em caso de contratação, para emissão do contrato, pagamento e instalação.</p>
            <p>O acesso à proposta é feito por link individual. Dados sensíveis da contratação exigem confirmação de identidade. Comprovantes de pagamento ficam em armazenamento privado.</p>
            <p>Você pode solicitar acesso, correção ou exclusão dos seus dados, observadas as obrigações legais de guarda de registros contratuais e financeiros{c?.email ? <>, pelo e-mail <a className="text-gold-400 underline" href={`mailto:${c.email}`}>{c.email}</a></> : ''}{c?.whatsapp ? ' ou pelo WhatsApp' : ''}.</p>
          </div>
        )}
      </main>
      <PublicFooter company={c} />
    </div>
  );
}
