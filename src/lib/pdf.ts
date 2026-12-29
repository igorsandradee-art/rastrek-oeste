// Geração de PDFs no navegador (sem custo de servidor). Nunca inclui custos ou margens.
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Silhouette, normalizeKind, kindPhoto } from '@/components/vehicle/VehicleArt';
import { fmtBRL } from '@/shared/money';
import { fmtDoc, fmtPhone } from '@/shared/validators';
import type { Proposal, PublicConfig, Benefit, Company } from './types';

const GOLD: [number, number, number] = [253, 184, 19];
const INK: [number, number, number] = [17, 17, 19];
const GRAY: [number, number, number] = [110, 112, 120];
const W = 210, M = 14;
/** Marca obrigatória de todo documento gerado sem contratação real. */
export const DEMO_MARK = 'DEMONSTRAÇÃO — SEM VALIDADE CONTRATUAL';

async function toPng(src: string, w = 600): Promise<{ data: string; ratio: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const ratio = img.naturalHeight / img.naturalWidth || 0.5;
        const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * ratio);
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
        resolve({ data: c.toDataURL('image/png'), ratio });
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}
const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
async function vehiclePng(url: string | null, kind: string) {
  if (url) { const r = await toPng(url); if (r) return { ...r, generic: false }; }
  const photo = kindPhoto(normalizeKind(kind));
  if (photo) { const r = await toPng(photo, 480); if (r) return { ...r, generic: true }; }
  const svg = renderToStaticMarkup(createElement(Silhouette, { kind: normalizeKind(kind) })).replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="200"');
  const r = await toPng(svgUrl(svg), 480);
  return r ? { ...r, generic: true } : null;
}

async function header(doc: jsPDF, company: Company, title: string, subtitle?: string) {
  doc.setFillColor(...INK); doc.rect(0, 0, W, 38, 'F');
  doc.setFillColor(...GOLD); doc.rect(0, 38, W, 1.2, 'F');
  const logo = company.logo_light_url || company.logo_url;
  const emblem = await toPng(logo || '/brand/rastrek-emblem-light.svg', 400);
  if (emblem) {
    let h = 22, w = h / Math.max(emblem.ratio, 0.01);
    if (w > 60) { w = 60; h = w * emblem.ratio; }
    doc.addImage(emblem.data, 'PNG', M, 8 + (22 - h) / 2, w, h);
  }
  const x = logo ? M + 64 : M + 34;
  if (!logo) {
    doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bolditalic'); doc.setFontSize(17); doc.text('Rastrek', M + 34, 18);
    doc.setTextColor(...GOLD); doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.text('O E S T E', M + 34, 23.5);
  }
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(13);
  doc.text(title, W - M, 17, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(200, 200, 205);
  if (subtitle) doc.text(subtitle, W - M, 23, { align: 'right' });
  doc.setTextColor(...GOLD); doc.setFontSize(8.5); doc.text(company.slogan || 'Onde você for, a Rastrek vai com você', logo ? W - M : x, 31, { align: logo ? 'right' : 'left' });
}

function footer(doc: jsPDF, company: Company) {
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(230, 230, 232); doc.line(M, 284, W - M, 284);
    doc.setFontSize(7.5); doc.setTextColor(...GRAY); doc.setFont('helvetica', 'normal');
    const contact = [company.name, company.whatsapp && `WhatsApp ${fmtPhone(company.whatsapp.replace(/^55/, ''))}`, company.email, company.website].filter(Boolean).join('  •  ');
    doc.text(contact, M, 289);
    doc.text(`${i}/${pages}`, W - M, 289, { align: 'right' });
  }
}

function section(doc: jsPDF, y: number, label: string) {
  doc.setFillColor(...GOLD); doc.rect(M, y - 3.6, 1.4, 4.6, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.setTextColor(...INK);
  doc.text(label.toUpperCase(), M + 4, y);
  return y + 5;
}
function ensure(doc: jsPDF, y: number, need: number) { if (y + need > 278) { doc.addPage(); return 20; } return y; }

const tierName = (t: string) => (t === 'premium' ? 'Premium' : t === 'mixed' ? 'Plano escolhido por veículo' : 'Essencial');
const benefitsFor = (all: Benefit[], tier: 'essencial' | 'premium') =>
  all.filter((b) => b.scope === tier || b.scope === 'general' || b.scope === 'campaign');

export async function proposalPdf(p: Proposal, mode: 'compare' | 'essencial' | 'premium' | 'mixed') {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const q = p.quote; const corp = q.customer_type !== 'pf';
  const T = p.pricing.tiers as Record<string, any>;
  const tiers = (mode === 'compare' ? ['essencial', 'premium'] : [mode]).filter((t) => T[t]?.available) as ('essencial' | 'premium' | 'mixed')[];
  await header(doc, p.company, corp ? 'PROPOSTA CORPORATIVA' : 'PROPOSTA COMERCIAL', `Nº ${q.code}`);
  let y = 50;
  // Destinatário + dados
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...GRAY);
  doc.text('DESTINATÁRIO', M, y); doc.text('PROPOSTA', 128, y);
  doc.setFontSize(11); doc.setTextColor(...INK); doc.setFont('helvetica', 'bold');
  doc.text(q.company_name || q.contact_name, M, y + 6);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  const dest = [q.trade_name && `Nome fantasia: ${q.trade_name}`, corp && `Contato: ${q.contact_name}`, q.responsible_name && `Responsável: ${q.responsible_name}`, q.city && `Cidade: ${q.city}`].filter(Boolean) as string[];
  dest.forEach((l, i) => doc.text(l, M, y + 11.5 + i * 4.6));
  const info = [`Código: ${q.code}`, `Emissão: ${new Date(q.created_at).toLocaleDateString('pt-BR')}`, `Validade: ${new Date(q.valid_until).toLocaleDateString('pt-BR')}`, `Prazo contratual: ${q.term_months} meses`,
    q.partner_link !== 'none' ? `Parceria: ${{ xgs: 'XGS Telecom', marte: 'Marte Track', combo: 'XGS + Marte Track' }[q.partner_link] ?? ''}${q.partner_offer_label ? ` (${q.partner_offer_label})` : ''}` : null].filter(Boolean) as string[];
  info.forEach((l, i) => doc.text(l, 128, y + 6 + i * 4.6));
  y += 14 + Math.max(dest.length, info.length) * 4.6;

  // Veículos com imagens
  y = section(doc, y + 2, corp ? 'Composição da frota' : 'Seu veículo');
  const thumbs = p.items.slice(0, 8);
  const cols = Math.min(4, thumbs.length) || 1; const cw = (W - 2 * M - (cols - 1) * 4) / cols; const ch = 26;
  let anyGeneric = false;
  for (let i = 0; i < thumbs.length; i++) {
    const it = thumbs[i]; const cx0 = M + (i % cols) * (cw + 4); const cy0 = y + Math.floor(i / cols) * (ch + 12);
    doc.setFillColor(246, 246, 247); doc.roundedRect(cx0, cy0, cw, ch + 9, 2, 2, 'F');
    const img = await vehiclePng(it.image_url, it.kind);
    if (img) { anyGeneric ||= img.generic; const iw = Math.min(cw - 6, (ch - 4) / img.ratio); const ih = iw * img.ratio; doc.addImage(img.data, 'PNG', cx0 + (cw - iw) / 2, cy0 + 2 + (ch - 4 - ih) / 2, iw, ih); }
    doc.setFontSize(7.5); doc.setTextColor(...INK); doc.setFont('helvetica', 'bold');
    const nm = [it.brand_name, it.model_name].filter(Boolean).join(' ') || it.category_name;
    doc.text(doc.splitTextToSize(`${nm}${it.year ? ` ${it.year}` : ''}`, cw - 14)[0], cx0 + 2.5, cy0 + ch + 5);
    doc.setFillColor(...GOLD); doc.roundedRect(cx0 + cw - 11, cy0 + ch + 1.6, 9, 5, 1.5, 1.5, 'F'); doc.setTextColor(0, 0, 0); doc.text(`x${it.quantity}`, cx0 + cw - 6.5, cy0 + ch + 5, { align: 'center' });
  }
  y += Math.ceil(thumbs.length / cols) * (ch + 12) + 1;
  if (p.items.length > thumbs.length) { doc.setFontSize(8); doc.setTextColor(...GRAY); doc.text(`+ ${p.items.length - thumbs.length} item(ns) detalhado(s) na tabela abaixo.`, M, y); y += 4; }
  if (anyGeneric) { doc.setFontSize(7); doc.setTextColor(...GRAY); doc.text('Imagens identificadas sem foto do modelo são ilustrativas.', M, y); y += 4; }

  // Comparativo / resumo financeiro
  y = section(doc, ensure(doc, y + 4, 60), tiers.length > 1 ? 'Comparativo de planos' : `Plano ${tierName(tiers[0] ?? 'essencial')}`);
  if (!tiers.length) {
    doc.setFontSize(10); doc.setTextColor(...INK); doc.text('Esta proposta requer análise personalizada. Nossa equipe enviará as condições.', M, y + 4); y += 10;
  } else {
    const row = (label: string, f: (t: (typeof p.pricing.tiers)['essencial']) => string) => [label, ...tiers.map((t) => f(T[t]))];
    const hasDisc = tiers.some((t) => T[t].monthlySavings > 0);
    const body = [
      row('Adesão única', (t) => fmtBRL(t.adhesion)),
      ...(hasDisc ? [row('Mensalidade convencional', (t) => fmtBRL(t.convMonthly))] : []),
      row('Mensalidade', (t) => fmtBRL(t.monthly)),
      ...(hasDisc ? [row('Economia mensal', (t) => fmtBRL(t.monthlySavings))] : []),
      row('1ª mensalidade', () => 'Grátis (campanha)'),
      row('Prazo', () => `${q.term_months} meses`),
    ];
    autoTable(doc, {
      startY: y, head: [['', ...tiers.map(tierName)]], body, theme: 'grid', margin: { left: M, right: M },
      styles: { fontSize: 9.5, cellPadding: 2.6, lineColor: [230, 230, 232], textColor: INK },
      headStyles: { fillColor: INK, textColor: [255, 255, 255], halign: 'center', fontStyle: 'bold' },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 70 }, 1: { halign: 'center' }, 2: { halign: 'center' } },
      didParseCell: (d) => { if (d.section === 'body' && /^Mensalidade$/.test(String(d.row.raw && (d.row.raw as string[])[0]))) { d.cell.styles.fillColor = [255, 246, 214]; d.cell.styles.fontStyle = 'bold'; } },
      didDrawCell: (d) => {
        if (d.section === 'body' && d.column.index > 0 && String((d.row.raw as string[])[0]) === 'Mensalidade convencional') {
          doc.setDrawColor(...GRAY); const tw = doc.getTextWidth(String(d.cell.raw)); const cxm = d.cell.x + d.cell.width / 2; doc.line(cxm - tw / 2, d.cell.y + d.cell.height / 2, cxm + tw / 2, d.cell.y + d.cell.height / 2);
        }
      },
    });
    y = (doc as any).lastAutoTable.finalY + 6;

    // Detalhamento por veículo (sempre para empresa/frota; para PF quando >1 item)
    if (corp || p.items.length > 1) {
      y = section(doc, ensure(doc, y, 30), 'Detalhamento por veículo');
      const rows: string[][] = [];
      for (const [idx, it] of p.items.entries()) for (const t of tiers) {
        const ls: any[] = t === 'mixed' ? T.mixed.lines.filter((x: any) => x.key === (it.pricing?.key ?? `i${idx}`)) : [it.pricing?.[t]].filter(Boolean);
        for (const l of ls) {
        rows.push([[it.brand_name, it.model_name].filter(Boolean).join(' ') || '—', it.category_name, String(it.quantity), tierName(l.appliedTier) + (l.premiumFallback ? '*' : ''),
          fmtBRL(l.unitAdhesion), l.unitConvMonthly > l.unitMonthly ? `${fmtBRL(l.unitMonthly)} (de ${fmtBRL(l.unitConvMonthly)})` : fmtBRL(l.unitMonthly), fmtBRL(l.monthly)]);
        if (t === 'mixed') rows[rows.length - 1][2] = String(l.quantity);
        }
      }
      autoTable(doc, {
        startY: y, head: [['Veículo', 'Categoria', 'Qtd', 'Plano', 'Adesão un.', 'Mensal un.', 'Mensal total']], body: rows, theme: 'striped', margin: { left: M, right: M },
        styles: { fontSize: 8, cellPadding: 2 }, headStyles: { fillColor: [40, 41, 46] }, columnStyles: { 2: { halign: 'center' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' } },
      });
      y = (doc as any).lastAutoTable.finalY + 3;
      if (rows.some((r) => r[3].endsWith('*'))) { doc.setFontSize(7); doc.setTextColor(...GRAY); doc.text('* Assistência de guincho não disponível para esta categoria; aplicado o plano Essencial.', M, y + 2); y += 4; }
      y += 3;
    }
  }

  // Benefícios
  const bTiers = tiers.includes('mixed') ? (T.mixed.premiumUnits > 0 ? ['essencial', 'premium'] : ['essencial']) as ('essencial' | 'premium')[] : (tiers.length ? tiers : ['essencial']) as ('essencial' | 'premium')[];
  for (const t of bTiers) {
    const bs = benefitsFor(p.benefits, t);
    y = section(doc, ensure(doc, y + 2, 20 + bs.length * 5), `Benefícios — ${tierName(t)}${tiers.includes('mixed') && t === 'premium' ? ' (veículos no Premium)' : ''}`);
    doc.setFontSize(9); doc.setFont('helvetica', 'normal');
    for (const b of bs) {
      y = ensure(doc, y, 6);
      doc.setTextColor(...GOLD); doc.text('•', M + 1, y + 1); doc.setTextColor(...INK);
      const txt = doc.splitTextToSize(`${b.title}${b.conditional && b.condition_note ? ` (${b.condition_note})` : ''}${b.description ? ` — ${b.description}` : ''}`, W - 2 * M - 6);
      doc.text(txt, M + 5, y + 1); y += txt.length * 4.2 + 0.8;
    }
  }

  // Condições
  y = section(doc, ensure(doc, y + 4, 40), 'Condições');
  const conds = [
    `Proposta válida até ${new Date(q.valid_until).toLocaleDateString('pt-BR')}. Após esse prazo os valores podem ser atualizados.`,
    'Adesão única paga por PIX. Equipamento cedido em comodato durante o contrato. Sem taxa anual de renovação.',
    `Contrato de ${q.term_months} meses. A primeira mensalidade do rastreamento é gratuita na campanha vigente.`,
    'Instalação agendada após a confirmação do pagamento da adesão. Recursos sujeitos à compatibilidade técnica do veículo.',
    ...(q.partner_link !== 'none' ? ['Condição de parceiro sujeita à confirmação do vínculo pela nossa equipe.'] : []),
    'As condições contratuais definitivas constam no contrato apresentado para aceite.',
  ];
  doc.setFontSize(8.5); doc.setTextColor(...INK);
  for (const c of conds) { const t = doc.splitTextToSize(`• ${c}`, W - 2 * M); y = ensure(doc, y, t.length * 4); doc.text(t, M, y + 1); y += t.length * 4 + 0.6; }

  // Apresentação institucional resumida
  if (p.company.about) {
    y = section(doc, ensure(doc, y + 4, 24), `Sobre a ${p.company.name}`);
    doc.setFontSize(9); const t = doc.splitTextToSize(p.company.about, W - 2 * M); doc.text(t, M, y + 1); y += t.length * 4.3;
  }
  footer(doc, p.company);
  return doc;
}

/** Texto contratual (markdown simples) em PDF, com certificado de integridade/aceite e marca d'água opcional. */
export async function contractTextPdf(o: { company: Company; title: string; subtitle?: string; body: string; certificate: string[]; watermark?: string }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  await header(doc, o.company, o.title, o.subtitle);
  let y = 50; const TW = W - 2 * M;
  for (const raw of o.body.split('\n')) {
    const line = raw.replace(/\*\*/g, '').trimEnd();
    if (/^-{3,}$/.test(line.trim())) { y = ensure(doc, y + 2, 6); doc.setDrawColor(210, 210, 214); doc.line(M, y, W - M, y); y += 5; continue; }
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) {
      const size = h[1].length === 1 ? 12.5 : 11;
      y = ensure(doc, y + 2, 12); doc.setFont('times', 'bold'); doc.setFontSize(size); doc.setTextColor(...INK);
      for (const l of doc.splitTextToSize(h[2], TW)) { doc.text(l, h[1].length === 1 ? W / 2 : M, y, { align: h[1].length === 1 ? 'center' : 'left' }); y += size * 0.5; }
      y += 1.5; continue;
    }
    doc.setFont('times', /^\*\*.*\*\*$/.test(raw.trim()) ? 'bold' : 'normal'); doc.setFontSize(10.5); doc.setTextColor(...INK);
    const lines = line.trim() ? doc.splitTextToSize(line, TW) : [''];
    for (const l of lines) { y = ensure(doc, y, 5); doc.text(l, M, y); y += line.trim() ? 4.9 : 2.2; }
  }
  const ch = 8 + o.certificate.length * 4.6;
  y = ensure(doc, y + 6, ch + 4);
  doc.setFillColor(246, 246, 247); doc.roundedRect(M, y, TW, ch, 2, 2, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(...INK); doc.text('Certificado de integridade e aceite eletrônico', M + 4, y + 6);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7.6); doc.setTextColor(...GRAY);
  o.certificate.forEach((t, i) => doc.text(doc.splitTextToSize(t, TW - 8)[0], M + 4, y + 11 + i * 4.6));
  if (o.watermark) {
    for (let i = 1; i <= doc.getNumberOfPages(); i++) {
      doc.setPage(i); doc.setTextColor(220, 60, 60); doc.setFont('helvetica', 'bold'); doc.setFontSize(24);
      doc.saveGraphicsState(); doc.setGState(new (doc as any).GState({ opacity: 0.14 })); doc.text(o.watermark, W / 2, 160, { align: 'center', angle: 35 }); doc.restoreGraphicsState();
    }
  }
  footer(doc, o.company);
  return doc;
}

export function contractCertificate(c: { body_sha256: string; validation_code?: string | null; template_version?: number | null; accepted_at?: string | null; accepted_name?: string | null; accepted_document?: string | null; evidence_sha256?: string | null }, origin = typeof location !== 'undefined' ? location.origin : '') {
  return [
    c.accepted_at ? `Aceite eletrônico em ${new Date(c.accepted_at).toLocaleString('pt-BR', { timeZone: 'America/Bahia' })} (horário de Brasília/BA) por ${c.accepted_name ?? ''} — ${fmtDoc(c.accepted_document)}.` : 'Contrato pendente de aceite eletrônico.',
    `Impressão digital SHA-256 do texto: ${c.body_sha256}`,
    c.evidence_sha256 ? `SHA-256 das evidências do aceite: ${c.evidence_sha256}` : 'Evidências do aceite: registradas no momento da aceitação.',
    `Versão do modelo: v${c.template_version ?? '—'}${c.validation_code ? `  •  Código de validação: ${c.validation_code}` : ''}`,
    c.validation_code ? `Confira a autenticidade em ${origin}/validar/${c.validation_code}` : '',
  ].filter(Boolean);
}

export async function contractPdf(p: Proposal, watermark?: string) {
  const c = p.sensitive?.contract; if (!c) throw new Error('Contrato indisponível');
  return contractTextPdf({ company: p.company, title: 'CONTRATO', subtitle: `Proposta ${p.quote.code} • versão ${c.template_version}`, body: c.rendered_body, certificate: contractCertificate(c as any), watermark });
}

export async function portfolioPdf(cfg: PublicConfig) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  await header(doc, cfg.company, 'APRESENTAÇÃO INSTITUCIONAL', cfg.company.city ? `${cfg.company.city}${cfg.company.state ? ' — ' + cfg.company.state : ''}` : undefined);
  let y = 54;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.setTextColor(...INK);
  doc.text(doc.splitTextToSize('Rastreamento veicular em tempo real, com atendimento local.', W - 2 * M), M, y); y += 18;
  if (cfg.company.about) { doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); const t = doc.splitTextToSize(cfg.company.about, W - 2 * M); doc.text(t, M, y); y += t.length * 5 + 4; }
  y = section(doc, y + 2, 'Serviços');
  const svcs = [['Rastreamento Essencial', cfg.benefits.filter((b) => b.scope === 'essencial').map((b) => b.title).join(' • ')], ['Rastreamento Premium', cfg.benefits.filter((b) => b.scope === 'premium').map((b) => b.title).join(' • ')],
    ['Empresas e frotas', 'Proposta corporativa detalhada por veículo e categoria'], ['Categorias atendidas', cfg.categories.map((c) => c.name).join(', ')]];
  autoTable(doc, { startY: y, body: svcs, theme: 'plain', margin: { left: M, right: M }, styles: { fontSize: 9.5, cellPadding: 2.4 }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 55 } } });
  y = (doc as any).lastAutoTable.finalY + 6;
  y = section(doc, y, 'Diferenciais');
  doc.setFontSize(9.5); doc.setFont('helvetica', 'normal');
  for (const b of cfg.benefits.filter((b) => b.scope === 'general' || b.scope === 'campaign')) {
    const t = doc.splitTextToSize(`• ${b.title}${b.description ? ` — ${b.description}` : ''}${b.conditional && b.condition_note ? ` (${b.condition_note})` : ''}`, W - 2 * M);
    y = ensure(doc, y, t.length * 4.5); doc.text(t, M, y + 1); y += t.length * 4.5 + 0.6;
  }
  if (cfg.partners.length) {
    y = section(doc, ensure(doc, y + 4, 30), 'Parceiros');
    for (const pt of cfg.partners) {
      y = ensure(doc, y, 14);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(pt.name, M, y + 1);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
      const t = doc.splitTextToSize([pt.description, pt.offers.length ? `Planos: ${pt.offers.map((o) => o.name).join(', ')}` : null, pt.website].filter(Boolean).join(' — '), W - 2 * M);
      doc.text(t, M, y + 5.5); y += 6 + t.length * 4.3;
    }
  }
  y = section(doc, ensure(doc, y + 4, 24), 'Fale conosco');
  doc.setFontSize(10);
  [cfg.company.whatsapp && `WhatsApp: ${fmtPhone(cfg.company.whatsapp.replace(/^55/, ''))}`, cfg.company.email && `E-mail: ${cfg.company.email}`, cfg.company.instagram && `Instagram: ${cfg.company.instagram}`,
    cfg.company.website && `Site: ${cfg.company.website}`, `Simule online: ${location.origin}/simular`].filter(Boolean).forEach((l, i) => doc.text(l as string, M, y + 1 + i * 5.2));
  footer(doc, cfg.company);
  return doc;
}

export async function shareOrDownload(doc: jsPDF, filename: string) {
  const blob = doc.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
  if (nav.canShare?.({ files: [file] }) && /Android|iPhone|iPad/i.test(navigator.userAgent)) {
    try { await navigator.share({ files: [file], title: filename }); return; } catch { /* cancelado: faz download */ }
  }
  doc.save(filename);
}

// ===================== Boleto e comprovante (demonstração) =====================
const ITF = ['nnwwn', 'wnnnw', 'nwnnw', 'wwnnn', 'nnwnw', 'wnwnn', 'nwwnn', 'nnnww', 'wnnwn', 'nwnwn'];
/** Código de barras Intercalado 2 de 5 (padrão FEBRABAN, 44 dígitos). */
function drawItf(doc: jsPDF, digits: string, x: number, y: number, h: number, narrow = 0.26) {
  const wide = narrow * 3; const bar = (on: boolean, w: number) => { if (on) doc.rect(x, y, w, h, 'F'); x += w; };
  doc.setFillColor(0, 0, 0);
  [true, false, true, false].forEach((b) => bar(b, narrow));
  for (let i = 0; i + 1 < digits.length; i += 2) {
    const a = ITF[Number(digits[i])], b = ITF[Number(digits[i + 1])];
    for (let k = 0; k < 5; k++) { bar(true, a[k] === 'w' ? wide : narrow); bar(false, b[k] === 'w' ? wide : narrow); }
  }
  bar(true, wide); bar(false, narrow); bar(true, narrow);
}
/** Linha digitável (47) → código de barras (44). */
export const boletoBarcode = (line: string) => { const l = line.replace(/\D/g, ''); return l.length === 47 ? l.slice(0, 4) + l[32] + l.slice(33, 47) + l.slice(4, 9) + l.slice(10, 20) + l.slice(21, 31) : ''; };

interface PayDoc { kind: string; installment: number; amount_cents: number; due_date: string | null; boleto_line?: string | null; txid?: string | null; method?: string; status?: string }
const brDate = (d: string | null | undefined) => (d ? new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString('pt-BR') : '—');
const what = (p: PayDoc) => (p.kind === 'adhesion' ? 'Adesão' : `Mensalidade ${p.installment}`);
function demoBand(doc: jsPDF) {
  doc.setFillColor(220, 60, 60); doc.rect(0, 0, W, 9, 'F'); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(9);
  doc.text(`${DEMO_MARK} — NÃO PAGUE ESTE DOCUMENTO`, W / 2, 6, { align: 'center' });
}

export async function boletoPdf(company: Company, p: PayDoc, payer: { name: string; document?: string | null }, quoteCode: string) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }); demoBand(doc);
  let y = 20; doc.setTextColor(...INK);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text(`${company.name} — Boleto ${what(p).toLowerCase()}`, M, y);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...GRAY); doc.text(`Contrato ${quoteCode} • banco 000 (fictício, sem compensação)`, M, (y += 6));
  y += 6;
  autoTable(doc, { startY: y, theme: 'grid', styles: { fontSize: 9.5, cellPadding: 2.4 }, headStyles: { fillColor: INK }, margin: { left: M, right: M },
    body: [['Beneficiário', company.name], ['Pagador', `${payer.name}${payer.document ? ` — ${fmtDoc(payer.document)}` : ''}`], ['Referente a', what(p)], ['Vencimento', brDate(p.due_date)], ['Valor', fmtBRL(p.amount_cents)]],
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 40 } } });
  y = (doc as any).lastAutoTable.finalY + 10;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...INK); doc.text('Linha digitável', M, y);
  doc.setFont('courier', 'bold'); doc.setFontSize(11.5); doc.text(p.boleto_line ?? '—', M, (y += 6));
  const bc = boletoBarcode(p.boleto_line ?? '');
  if (bc) { drawItf(doc, bc, M, y + 6, 13); doc.setFont('courier', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...GRAY); doc.text(bc, M, y + 23); }
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...GRAY);
  doc.text(doc.splitTextToSize('Documento gerado no ambiente de demonstração, sem banco emissor real. Na integração bancária, o boleto oficial será emitido pelo banco e a baixa será automática pelo aviso do banco.', W - 2 * M), M, y + 32);
  return doc;
}

export async function receiptPdf(company: Company, p: PayDoc & { approved_at?: string | null; provider_ref?: string | null }, payer: { name: string; document?: string | null }, quoteCode: string) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' }); demoBand(doc);
  doc.setTextColor(...INK); doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text('Comprovante de pagamento', M, 22);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...GRAY); doc.text(`${company.name} • contrato ${quoteCode}`, M, 28);
  const label: Record<string, string> = { cartao: 'Cartão de crédito recorrente', boleto: 'Boleto bancário', pix: 'PIX' };
  autoTable(doc, { startY: 34, theme: 'grid', styles: { fontSize: 10, cellPadding: 2.6 }, margin: { left: M, right: M }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 50 } },
    body: [['Pagador', `${payer.name}${payer.document ? ` — ${fmtDoc(payer.document)}` : ''}`], ['Referente a', what(p)], ['Forma de pagamento', label[p.method ?? ''] ?? '—'], ['Valor', fmtBRL(p.amount_cents)],
      ['Vencimento', brDate(p.due_date)], ['Confirmado em', p.approved_at ? new Date(p.approved_at).toLocaleString('pt-BR', { timeZone: 'America/Bahia' }) : '—'], ['Situação', p.status === 'approved' ? 'Pago (simulação)' : p.status ?? '—'], ['Identificador', p.provider_ref ?? p.txid ?? '—']] });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...GRAY);
  doc.text(doc.splitTextToSize('Pagamento confirmado por simulação do provedor no ambiente de demonstração. Não representa recebimento real.', W - 2 * M), M, (doc as any).lastAutoTable.finalY + 8);
  return doc;
}
