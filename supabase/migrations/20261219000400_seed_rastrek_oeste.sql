-- Dados iniciais REAIS informados pelo proprietário (sem dados demonstrativos).
-- Idempotente: só cria o que ainda não existe.
do $seed$
declare
  t uuid;
  c_moto uuid; c_carro uuid; c_suv uuid; c_cam uuid;
  p_xgs uuid; p_marte uuid;
  r record; b uuid; cat uuid; ch text; term int;
begin
  select id into t from public.tenants where slug = 'rastrek-oeste';
  if t is null then
    insert into public.tenants(slug, name, code_prefix) values ('rastrek-oeste', 'Rastrek Oeste', 'RO') returning id into t;
  end if;

  insert into public.tenant_settings(tenant_id, brand_name, city, state, about_text)
  values (t, 'Rastrek Oeste', 'Ibotirama', 'BA',
    'A Rastrek Oeste leva rastreamento veicular para Ibotirama e região, com acompanhamento em tempo real pelo celular e atendimento local.')
  on conflict (tenant_id) do nothing;

  -- Categorias
  insert into public.vehicle_categories(tenant_id, slug, name, kind, pricing_mode, premium_enabled, sort) values
    (t,'moto','Moto','moto','auto',true,1),
    (t,'carro','Carro','car','auto',true,2),
    (t,'caminhonete-suv','Caminhonete/SUV','suv','auto',false,3),
    (t,'caminhao','Caminhão','truck','auto',false,4),
    (t,'trator','Trator','tractor','custom',false,5),
    (t,'maquina-agricola','Máquina agrícola','machine','custom',false,6),
    (t,'embarcacao','Embarcação','boat','custom',false,7),
    (t,'jet-ski','Jet ski','jetski','custom',false,8),
    (t,'tag','TAG / rastreador portátil','tag','custom',false,9)
  on conflict (tenant_id, slug) do nothing;
  select id into c_moto from public.vehicle_categories where tenant_id = t and slug = 'moto';
  select id into c_carro from public.vehicle_categories where tenant_id = t and slug = 'carro';
  select id into c_suv from public.vehicle_categories where tenant_id = t and slug = 'caminhonete-suv';
  select id into c_cam from public.vehicle_categories where tenant_id = t and slug = 'caminhao';

  -- Preços: (categoria, tier, adesão, conv, xgs12, xgs24). Marte = convencional; combo = XGS (editáveis).
  for r in select * from (values
      (c_moto,'essencial',11990,3990,3690,2990),
      (c_carro,'essencial',12990,4490,3990,3490),
      (c_suv,'essencial',13990,4990,4990,4990),
      (c_cam,'essencial',14990,5990,5990,5990),
      (c_moto,'premium',13990,6490,6190,5490),
      (c_carro,'premium',14990,6990,6490,5990)
    ) as v(cat, tier, adh, conv, x12, x24) loop
    foreach term in array array[12,24] loop
      insert into public.price_rules(tenant_id, category_id, tier, channel, term_months, adhesion_cents, monthly_cents) values
        (t, r.cat, r.tier, 'conventional', term, r.adh, r.conv),
        (t, r.cat, r.tier, 'marte', term, r.adh, r.conv),
        (t, r.cat, r.tier, 'xgs', term, r.adh, case when term = 12 then r.x12 else r.x24 end),
        (t, r.cat, r.tier, 'combo', term, r.adh, case when term = 12 then r.x12 else r.x24 end)
      on conflict do nothing;
    end loop;
  end loop;

  -- Custos internos (nunca expostos ao cliente)
  insert into public.tenant_costs(tenant_id, franchise_monthly_cents, chip_unit_monthly_cents, chip_count, equipment_cents, installation_cents,
    freight_cents, blocker_cents, tow_monthly_cents, premium_op_includes_tow, op_monthly_essencial_cents, op_monthly_premium_cents, pending_notes)
  values (t, 10000, 890, 46, 20000, 10000, 0, 0, 2000, true, 1500, 3500,
    'Pendentes de confirmação: frete (possivelmente gratuito), custo do bloqueador, aluguel. Franquia pode aumentar conforme a quantidade.')
  on conflict (tenant_id) do nothing;

  -- Descontos progressivos sugeridos — INATIVOS até aprovação
  if not exists (select 1 from public.discount_rules where tenant_id = t and kind = 'quantity') then
    insert into public.discount_rules(tenant_id, name, kind, min_qty, max_qty, percent_bp, applies_to, requires_custom, active, sort) values
      (t,'Frota 2–4 veículos','quantity',2,4,500,'monthly',false,false,1),
      (t,'Frota 5–9 veículos','quantity',5,9,800,'monthly',false,false,2),
      (t,'Frota 10–19 veículos','quantity',10,19,1000,'monthly',false,false,3),
      (t,'Frota 20–49 veículos','quantity',20,49,1200,'monthly',false,false,4),
      (t,'Frota 50+ veículos (negociação)','quantity',50,null,0,'monthly',true,true,5);
  end if;

  -- Campanha e benefícios
  if not exists (select 1 from public.campaigns where tenant_id = t) then
    insert into public.campaigns(tenant_id, name, headline, description, active)
    values (t, 'TRIPLO BENEFÍCIO', 'Contratou, ganhou',
      'Instalação inclusa, primeira mensalidade grátis e bloqueador incluso após confirmação técnica e comercial.', true);
  end if;
  if not exists (select 1 from public.benefits where tenant_id = t) then
    insert into public.benefits(tenant_id, scope, title, description, conditional, condition_note, icon, sort) values
      (t,'campaign','Instalação inclusa','Sem custo de instalação na contratação.',false,null,'wrench',1),
      (t,'campaign','1ª mensalidade grátis','A primeira mensalidade do rastreamento é por nossa conta.',false,null,'gift',2),
      (t,'campaign','Bloqueador incluso','Incluso após confirmação técnica e comercial de compatibilidade.',true,'Após confirmação técnica/comercial',  'lock',3),
      (t,'general','Equipamento em comodato','O rastreador é cedido em comodato durante o contrato.',false,null,'package',1),
      (t,'general','Sem taxa anual de renovação','Apenas a adesão única e as mensalidades do plano.',false,null,'badge-check',2),
      (t,'general','Contratos de 12 ou 24 meses','Escolha o prazo que melhor se encaixa no seu orçamento.',false,null,'calendar',3),
      (t,'essencial','Rastreamento em tempo real','Veja onde seu veículo está, a qualquer momento.',false,null,'map-pin',1),
      (t,'essencial','Acesso pelo celular 24h','Acompanhe pelo aplicativo quando quiser.',false,null,'smartphone',2),
      (t,'essencial','Chip multioperadora','Conexão que busca o melhor sinal disponível.',false,null,'signal',3),
      (t,'essencial','Bloqueio remoto seguro','Disponível quando confirmada a compatibilidade técnica.',true,'Quando confirmado tecnicamente','shield',4),
      (t,'premium','Tudo do Essencial','Todos os recursos do plano Essencial.',false,null,'check',1),
      (t,'premium','Guincho até 100 km','Assistência de guincho para motos e carros, conforme condições contratuais.',true,'Conforme condições contratuais','truck',2);
  end if;

  if not exists (select 1 from public.faqs where tenant_id = t) then
    insert into public.faqs(tenant_id, question, answer, sort) values
      (t,'Preciso pagar instalação?','Não. Na campanha Triplo Benefício a instalação está inclusa. Você paga apenas a adesão única.',1),
      (t,'Existe taxa anual de renovação?','Não. Há somente a adesão única e as mensalidades do plano contratado.',2),
      (t,'Quais prazos de contrato estão disponíveis?','Contratos de 12 ou 24 meses.',3),
      (t,'O rastreador é meu?','O equipamento é cedido em comodato durante a vigência do contrato.',4),
      (t,'Sou cliente XGS Telecom. Tenho condição especial?','Sim. Clientes XGS têm mensalidades reduzidas no rastreamento, após confirmação do vínculo pela nossa equipe.',5),
      (t,'Como funciona o pagamento?','A adesão é paga por PIX. Após a confirmação do pagamento, agendamos a instalação.',6),
      (t,'Atendem empresas e frotas?','Sim. Atendemos pessoas físicas, empresas e frotas, com proposta corporativa detalhada.',7),
      (t,'O plano Premium inclui guincho?','Sim, o Premium inclui assistência de guincho até 100 km para motos e carros, conforme condições contratuais.',8);
  end if;

  -- Parceiros
  insert into public.partners(tenant_id, slug, name, description, website, channel) values
    (t,'xgs','XGS Telecom','Internet fibra óptica. Clientes XGS têm condição especial no rastreamento.','https://www.xgstelecom.com.br','xgs'),
    (t,'marte','Marte Track Segurança Privada','Monitoramento por câmeras e segurança privada.',null,'marte')
  on conflict (tenant_id, slug) do nothing;
  select id into p_xgs from public.partners where tenant_id = t and slug = 'xgs';
  select id into p_marte from public.partners where tenant_id = t and slug = 'marte';
  if not exists (select 1 from public.partner_offers where partner_id = p_xgs) then
    insert into public.partner_offers(tenant_id, partner_id, name, price_cents, sort) values
      (t,p_xgs,'110 Mega',6500,1),(t,p_xgs,'310 Mega',8500,2),(t,p_xgs,'510 Mega',11000,3),(t,p_xgs,'710 Mega',15000,4);
  end if;
  if not exists (select 1 from public.partner_offers where partner_id = p_marte) then
    insert into public.partner_offers(tenant_id, partner_id, name, price_cents, sort) values
      (t,p_marte,'Monitoramento por câmeras',15000,1);
  end if;

  -- Links de divulgação (sem comissões definidas)
  insert into public.referral_links(tenant_id, code, name, channel, utm_source, utm_medium) values
    (t,'junior','Júnior','vendedor','junior','referral'),
    (t,'xgs','XGS Telecom','parceiro','xgs','partner'),
    (t,'marte','Marte Track','parceiro','marte','partner'),
    (t,'instagram','Instagram','social','instagram','social'),
    (t,'whatsapp','WhatsApp','mensagem','whatsapp','message')
  on conflict (tenant_id, code) do nothing;

  -- Modelo contratual: RASCUNHO estrutural. Cláusulas oficiais pendentes (bloqueia aprovação).
  if not exists (select 1 from public.contract_templates where tenant_id = t) then
    insert into public.contract_templates(tenant_id, name, version, body) values (t, 'Contrato de prestação de serviços de rastreamento', 1,
'CONTRATO DE PRESTAÇÃO DE SERVIÇOS DE RASTREAMENTO VEICULAR

CONTRATADA: {{empresa.nome}} — {{empresa.documento}}
CONTRATANTE: {{contratante.nome}} — {{contratante.documento}}
Responsável: {{contratante.responsavel}}
Endereço: {{contratante.endereco}}
Telefone: {{contratante.telefone}} — E-mail: {{contratante.email}}

PLANO: {{plano.nome}} — prazo de {{plano.prazo}} meses
Adesão única: {{plano.adesao}}
Mensalidade: {{plano.mensalidade}}

VEÍCULOS:
{{veiculos.lista}}

BENEFÍCIOS:
{{beneficios}}

[PENDENTE: inserir aqui as cláusulas do contrato oficial fornecido pelo proprietário]

Proposta {{proposta.codigo}} — {{data}}');
  end if;

  -- Catálogo automotivo inicial (marcas/modelos reais; imagens cadastráveis pelo admin)
  for r in select * from (values
    ('Honda','moto','CG 160'),('Honda','moto','Biz 125'),('Honda','moto','Pop 110i'),('Honda','moto','NXR 160 Bros'),('Honda','moto','XRE 300'),('Honda','moto','CB 300F Twister'),('Honda','moto','PCX 160'),('Honda','moto','Elite 125'),
    ('Yamaha','moto','Factor 150'),('Yamaha','moto','Fazer FZ15'),('Yamaha','moto','Crosser 150'),('Yamaha','moto','Lander 250'),('Yamaha','moto','NMax 160'),('Yamaha','moto','Fluo 125'),
    ('Suzuki','moto','Intruder 125'),('Suzuki','moto','DK 150'),('Mottu','moto','Sport 110i'),('Shineray','moto','Jet 50'),('Shineray','moto','Worker 125'),('Haojue','moto','DK 150'),('Haojue','moto','NK 150'),
    ('Volkswagen','carro','Voyage'),('Volkswagen','carro','Gol'),('Volkswagen','carro','Polo'),('Volkswagen','carro','Virtus'),('Volkswagen','carro','Fox'),('Volkswagen','carro','Up!'),
    ('Fiat','carro','Mobi'),('Fiat','carro','Argo'),('Fiat','carro','Cronos'),('Fiat','carro','Uno'),('Fiat','carro','Palio'),('Fiat','carro','Siena'),
    ('Chevrolet','carro','Onix'),('Chevrolet','carro','Onix Plus'),('Chevrolet','carro','Prisma'),('Chevrolet','carro','Celta'),('Chevrolet','carro','Cobalt'),('Chevrolet','carro','Spin'),
    ('Hyundai','carro','HB20'),('Hyundai','carro','HB20S'),('Toyota','carro','Etios'),('Toyota','carro','Yaris'),('Toyota','carro','Corolla'),
    ('Renault','carro','Kwid'),('Renault','carro','Sandero'),('Renault','carro','Logan'),('Ford','carro','Ka'),('Ford','carro','Fiesta'),('Nissan','carro','Versa'),('Nissan','carro','March'),
    ('Honda','carro','City'),('Honda','carro','Civic'),('Honda','carro','Fit'),('Peugeot','carro','208'),('Citroën','carro','C3'),
    ('Fiat','caminhonete-suv','Strada'),('Fiat','caminhonete-suv','Toro'),('Fiat','caminhonete-suv','Pulse'),('Fiat','caminhonete-suv','Fastback'),
    ('Volkswagen','caminhonete-suv','Saveiro'),('Volkswagen','caminhonete-suv','Amarok'),('Volkswagen','caminhonete-suv','T-Cross'),('Volkswagen','caminhonete-suv','Nivus'),
    ('Chevrolet','caminhonete-suv','S10'),('Chevrolet','caminhonete-suv','Montana'),('Chevrolet','caminhonete-suv','Tracker'),
    ('Toyota','caminhonete-suv','Hilux'),('Toyota','caminhonete-suv','SW4'),('Toyota','caminhonete-suv','Corolla Cross'),
    ('Ford','caminhonete-suv','Ranger'),('Ford','caminhonete-suv','EcoSport'),('Mitsubishi','caminhonete-suv','L200 Triton'),('Mitsubishi','caminhonete-suv','Pajero'),
    ('Nissan','caminhonete-suv','Frontier'),('Nissan','caminhonete-suv','Kicks'),('Hyundai','caminhonete-suv','Creta'),('Jeep','caminhonete-suv','Renegade'),('Jeep','caminhonete-suv','Compass'),
    ('Renault','caminhonete-suv','Duster'),('Renault','caminhonete-suv','Oroch'),('Honda','caminhonete-suv','HR-V'),
    ('Mercedes-Benz','caminhao','Accelo'),('Mercedes-Benz','caminhao','Atego'),('Mercedes-Benz','caminhao','Axor'),('Mercedes-Benz','caminhao','Actros'),
    ('Volkswagen','caminhao','Delivery'),('Volkswagen','caminhao','Constellation'),('Volkswagen','caminhao','Meteor'),
    ('Volvo','caminhao','FH'),('Volvo','caminhao','VM'),('Scania','caminhao','Série R'),('Scania','caminhao','Série P'),
    ('Iveco','caminhao','Daily'),('Iveco','caminhao','Tector'),('Ford','caminhao','Cargo'),('DAF','caminhao','XF'),('Hyundai','caminhao','HR')
  ) as v(brand, cat, model) loop
    insert into public.vehicle_brands(tenant_id, name) values (t, r.brand) on conflict do nothing;
    select id into b from public.vehicle_brands where tenant_id = t and lower(name) = lower(r.brand);
    select id into cat from public.vehicle_categories where tenant_id = t and slug = r.cat;
    insert into public.vehicle_models(tenant_id, brand_id, category_id, name) values (t, b, cat, r.model) on conflict do nothing;
  end loop;
end
$seed$;
