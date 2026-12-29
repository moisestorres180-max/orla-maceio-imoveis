'use strict';

/**
 * Popula o Cloud Firestore (orla-maceio-db) com configurações iniciais,
 * imóveis reais de referência em Maceió e Alagoas (com destaque em aluguéis mensais)
 * e publicações de Guias, Artigos e Eventos Hoje em Maceió.
 *
 * Uso local:
 *   node scripts/seed.js
 */

const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const configPath = path.join(__dirname, '..', 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const projectId = firebaseConfig.projectId;
const databaseId = firebaseConfig.firestoreDatabaseId;
const accessToken = execSync('gcloud auth print-access-token --quiet', { encoding: 'utf8' }).trim();

const todayMaceio = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Maceio',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFirestoreValue) } };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function upsertDoc(collection, docId, data) {
  const fields = {};
  for (const [k, v] of Object.entries(data)) {
    fields[k] = toFirestoreValue(v);
  }
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/${encodeURIComponent(collection)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'X-Goog-User-Project': projectId,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Falha em ${collection}/${docId} (${res.status}): ${errText}`);
  }
}

const SITE_CONFIG = {
  nomeMarca: 'Orla Maceió',
  slogan: 'Aluguel mensal, venda e lançamentos em Maceió e Alagoas',
  whatsapp: '5582999990000',
  whatsappFormatado: '(82) 99999-0000',
  email: 'contato@orlamaceio.com.br',
  creci: 'CRECI-AL (edite em configuracoes/site)',
  instagram: '@orlamaceio',
  cidadePadrao: 'Maceió',
};

const IMOVEIS = [
  {
    id: 'om-aluguel-ponta-verde-01',
    codigo: 'OM-101',
    titulo: 'Apartamento com 98 m² e 3 quartos vista mar para aluguel na Ponta Verde',
    finalidade: 'aluguel',
    tipo: 'Apartamento',
    estagio: 'Pronto para morar',
    cidade: 'Maceió',
    regiao: 'Maceió',
    bairro: 'Ponta Verde',
    valor: 4800,
    condominio: 820,
    iptu: 195,
    precoAPartirDe: false,
    area: 98,
    quartos: 3,
    suites: 2,
    banheiros: 3,
    vagas: 2,
    diferenciais: ['Vista mar', 'Varanda', 'Lazer', 'Mobiliado', 'Aceita pet'],
    descricao:
      'Apartamento nascente e super ventilado na quadra da praia da Ponta Verde, a poucos passos do Marco dos Corais e da ciclovia da orla. Sala ampla integrada à varanda com brisa constante do mar, cozinha equipada com armários planejados e área de lazer completa na cobertura.',
    configuracaoTexto:
      'Área privativa: 98 m²\n3 quartos (sendo 2 suítes com ar-condicionado split)\nVaranda panorâmica vista mar\nSala de estar e jantar integradas\nCozinha planejada e área de serviço\n2 vagas de garagem cobertas',
    fotos: [
      '/images/ponta-verde-apt.jpg',
      '/images/pajucara-varanda.jpg',
      '/images/suite-mar.jpg',
      '/images/jatiuca-studio.jpg',
      '/images/cobertura-piscina.jpg',
    ],
    latitude: -9.6626,
    longitude: -35.7007,
    ativo: true,
    destaque: true,
    criadoEm: '2026-12-28T10:00:00.000Z',
  },
  {
    id: 'om-aluguel-jatiuca-02',
    codigo: 'OM-102',
    titulo: 'Apartamento moderno com 68 m² e 2 quartos para aluguel mensal em Jatiúca',
    finalidade: 'aluguel',
    tipo: 'Apartamento',
    estagio: 'Pronto para morar',
    cidade: 'Maceió',
    regiao: 'Maceió',
    bairro: 'Jatiúca',
    valor: 3450,
    condominio: 590,
    iptu: 140,
    precoAPartirDe: false,
    area: 68,
    quartos: 2,
    suites: 1,
    banheiros: 2,
    vagas: 1,
    diferenciais: ['Varanda', 'Lazer', 'Mobiliado', 'Aceita pet'],
    descricao:
      'Localizado no coração gastronômico da Jatiúca, próximo a supermercados, academias e a 300 metros da praia. Planta inteligente com cozinha americana com ilha, marcenaria clara e varanda confortável para trabalhar ou relaxar no fim da tarde.',
    configuracaoTexto:
      'Área privativa: 68 m²\n2 quartos (1 suíte)\nCozinha americana com ilha e bancada\nSala climatizada integrada à varanda\n1 vaga de garagem\nPrédio com piscina, academia e coworking',
    fotos: [
      '/images/jatiuca-studio.jpg',
      '/images/suite-mar.jpg',
      '/images/ponta-verde-apt.jpg',
      '/images/pajucara-varanda.jpg',
    ],
    latitude: -9.6508,
    longitude: -35.7024,
    ativo: true,
    destaque: true,
    criadoEm: '2026-12-27T14:00:00.000Z',
  },
  {
    id: 'om-aluguel-pajucara-03',
    codigo: 'OM-103',
    titulo: 'Apartamento amplo com 118 m² e varanda gourmet na Pajuçara',
    finalidade: 'aluguel',
    tipo: 'Apartamento',
    estagio: 'Pronto para morar',
    cidade: 'Maceió',
    regiao: 'Maceió',
    bairro: 'Pajuçara',
    valor: 5600,
    condominio: 940,
    iptu: 230,
    precoAPartirDe: false,
    area: 118,
    quartos: 3,
    suites: 3,
    banheiros: 4,
    vagas: 2,
    diferenciais: ['Vista mar', 'Pé na areia', 'Varanda', 'Lazer', 'Alto padrão'],
    descricao:
      'Morar frente mar na Pajuçara com vista direta para as piscinas naturais e as jangadas. Varanda gourmet espaçosa com churrasqueira, acabamento em madeira natural e três suítes confortáveis para famílias que buscam qualidade de vida na orla de Maceió.',
    configuracaoTexto:
      'Área privativa: 118 m²\n3 suítes plenas + lavabo\nVaranda gourmet ampla vista piscinas naturais\n2 vagas de garagem\nPortaria 24h e lazer completo',
    fotos: [
      '/images/pajucara-varanda.jpg',
      '/images/ponta-verde-apt.jpg',
      '/images/suite-mar.jpg',
      '/images/cobertura-piscina.jpg',
      '/images/jatiuca-studio.jpg',
    ],
    latitude: -9.6695,
    longitude: -35.7138,
    ativo: true,
    destaque: true,
    criadoEm: '2026-12-26T16:30:00.000Z',
  },
  {
    id: 'om-aluguel-cruz-almas-04',
    codigo: 'OM-104',
    titulo: 'Studio mobiliado com 42 m² e lazer rooftop em Cruz das Almas',
    finalidade: 'aluguel',
    tipo: 'Studio',
    estagio: 'Pronto para morar',
    cidade: 'Maceió',
    regiao: 'Maceió',
    bairro: 'Cruz das Almas',
    valor: 2400,
    condominio: 420,
    iptu: 85,
    precoAPartirDe: false,
    area: 42,
    quartos: 1,
    suites: 1,
    banheiros: 1,
    vagas: 1,
    diferenciais: ['Vista mar', 'Mobiliado', 'Lazer', 'Varanda'],
    descricao:
      'Prático, iluminado e pronto para entrar com as malas. A poucos minutos do Parque Shopping Maceió e da praia de Cruz das Almas. Condomínio com lavanderia compartilhada, coworking vista mar e piscina no rooftop.',
    configuracaoTexto:
      'Área privativa: 42 m²\n1 suíte integrada com varanda\nCozinha compacta completa\nFechadura eletrônica e ar-condicionado\n1 vaga rotativa',
    fotos: [
      '/images/suite-mar.jpg',
      '/images/jatiuca-studio.jpg',
      '/images/cobertura-piscina.jpg',
      '/images/ponta-verde-apt.jpg',
    ],
    latitude: -9.6345,
    longitude: -35.7019,
    ativo: true,
    destaque: false,
    criadoEm: '2026-12-25T11:00:00.000Z',
  },
  {
    id: 'om-aluguel-mangabeiras-05',
    codigo: 'OM-105',
    titulo: 'Apartamento 2 quartos (1 suíte) com 64 m² próximo ao shopping em Mangabeiras',
    finalidade: 'aluguel',
    tipo: 'Apartamento',
    estagio: 'Pronto para morar',
    cidade: 'Maceió',
    regiao: 'Maceió',
    bairro: 'Mangabeiras',
    valor: 2650,
    condominio: 480,
    iptu: 95,
    precoAPartirDe: false,
    area: 64,
    quartos: 2,
    suites: 1,
    banheiros: 2,
    vagas: 1,
    diferenciais: ['Varanda', 'Lazer', 'Aceita pet'],
    descricao:
      'Excelente custo-benefício em Mangabeiras, com acesso rápido à Av. Gustavo Paiva, Maceió Shopping e às praias da Jatiúca e Ponta Verde. Apartamento claro, posição nascente e condomínio clube com piscina adulto e infantil.',
    configuracaoTexto:
      'Área privativa: 64 m²\n2 quartos (1 suíte)\nSala para dois ambientes com varanda\nCozinha com armários e área de serviço\n1 vaga coberta',
    fotos: [
      '/images/jatiuca-studio.jpg',
      '/images/ponta-verde-apt.jpg',
      '/images/suite-mar.jpg',
    ],
    latitude: -9.6472,
    longitude: -35.7165,
    ativo: true,
    destaque: false,
    criadoEm: '2026-12-24T09:15:00.000Z',
  },
  {
    id: 'om-aluguel-frances-06',
    codigo: 'OM-106',
    titulo: 'Casa em condomínio com 145 m² e piscina na Praia do Francês',
    finalidade: 'aluguel',
    tipo: 'Casa em condomínio',
    estagio: 'Pronto para morar',
    cidade: 'Marechal Deodoro',
    regiao: 'Litoral Sul',
    bairro: 'Praia do Francês',
    valor: 4900,
    condominio: 650,
    iptu: 180,
    precoAPartirDe: false,
    area: 145,
    quartos: 3,
    suites: 2,
    banheiros: 3,
    vagas: 2,
    diferenciais: ['Lazer', 'Varanda', 'Aceita pet', 'Alto padrão'],
    descricao:
      'Viva com tranquilidade a 20 minutos do centro de Maceió em condomínio fechado de alto padrão na Praia do Francês. Casa com deck de madeira, área gourmet sombreada, jardim tropical e piscina privativa.',
    configuracaoTexto:
      'Área construída: 145 m²\n3 quartos (2 suítes)\nPiscina privativa com deck e pergolado\nSala ampla integrada ao jardim\nCondomínio com segurança 24h',
    fotos: [
      '/images/barra-casa.jpg',
      '/images/pajucara-varanda.jpg',
      '/images/suite-mar.jpg',
      '/images/jatiuca-studio.jpg',
    ],
    latitude: -9.7689,
    longitude: -35.8404,
    ativo: true,
    destaque: false,
    criadoEm: '2026-12-23T15:00:00.000Z',
  },
  {
    id: 'om-lancamento-cruz-almas-07',
    codigo: 'OM-201',
    titulo: 'Brisa Mar Residence — Lançamento beira-mar em Cruz das Almas',
    finalidade: 'lancamento',
    tipo: 'Apartamento',
    estagio: 'Lançamento',
    cidade: 'Maceió',
    regiao: 'Maceió',
    bairro: 'Cruz das Almas',
    valor: 589000,
    condominio: 0,
    iptu: 0,
    precoAPartirDe: true,
    area: 62,
    quartos: 2,
    suites: 1,
    banheiros: 2,
    vagas: 1,
    diferenciais: ['Vista mar', 'Pé na areia', 'Lazer', 'Aceita financiamento', 'Alto padrão'],
    descricao:
      'Novo projeto arquitetônico na orla de Cruz das Almas com varandas escalonadas em vidro e brises de madeira. Plantas de 62 m² a 112 m² (2 e 3 quartos), rooftop panorâmico com piscina de borda infinita e fluxo facilitado direto com a construtora.',
    configuracaoTexto:
      'Plantas de 62 m² a 112 m²\nOpções de 2 ou 3 quartos com suíte\nRooftop lazer frente mar\nEspaço wellness, coworking e beach point\nPrevisão de entrega: 2028',
    fotos: [
      '/images/lancamento-fachada.jpg',
      '/images/cobertura-piscina.jpg',
      '/images/ponta-verde-apt.jpg',
      '/images/pajucara-varanda.jpg',
      '/images/suite-mar.jpg',
    ],
    latitude: -9.6311,
    longitude: -35.6996,
    ativo: true,
    destaque: true,
    criadoEm: '2026-12-22T12:00:00.000Z',
  },
  {
    id: 'om-venda-ponta-verde-08',
    codigo: 'OM-301',
    titulo: 'Cobertura duplex com 188 m² e piscina privativa na Ponta Verde',
    finalidade: 'venda',
    tipo: 'Cobertura',
    estagio: 'Pronto para morar',
    cidade: 'Maceió',
    regiao: 'Maceió',
    bairro: 'Ponta Verde',
    valor: 2150000,
    condominio: 1380,
    iptu: 390,
    precoAPartirDe: false,
    area: 188,
    quartos: 3,
    suites: 3,
    banheiros: 4,
    vagas: 3,
    diferenciais: ['Vista mar', 'Varanda', 'Lazer', 'Aceita financiamento', 'Alto padrão'],
    descricao:
      'Cobertura exclusiva com vista panorâmica para toda a enseada da Ponta Verde. Terraço solar com piscina privativa, espaço gourmet completo, 3 suítes amplas e acabamento contemporâneo em madeira e pedra natural.',
    configuracaoTexto:
      'Área privativa: 188 m²\n3 suítes plenas + dependência\nTerraço aberto com piscina privativa e lounge\n3 vagas soltas na garagem\nDocumentação pronta para financiamento',
    fotos: [
      '/images/cobertura-piscina.jpg',
      '/images/ponta-verde-apt.jpg',
      '/images/pajucara-varanda.jpg',
      '/images/suite-mar.jpg',
      '/images/jatiuca-studio.jpg',
    ],
    latitude: -9.6654,
    longitude: -35.6989,
    ativo: true,
    destaque: true,
    criadoEm: '2026-12-21T17:00:00.000Z',
  },
  {
    id: 'om-venda-barra-09',
    codigo: 'OM-302',
    titulo: 'Casa contemporânea com 240 m² e 4 suítes na Barra de São Miguel',
    finalidade: 'venda',
    tipo: 'Casa em condomínio',
    estagio: 'Pronto para morar',
    cidade: 'Barra de São Miguel',
    regiao: 'Litoral Sul',
    bairro: 'Barra de São Miguel',
    valor: 1680000,
    condominio: 890,
    iptu: 290,
    precoAPartirDe: false,
    area: 240,
    quartos: 4,
    suites: 4,
    banheiros: 5,
    vagas: 3,
    diferenciais: ['Pé na areia', 'Lazer', 'Varanda', 'Aceita financiamento', 'Alto padrão'],
    descricao:
      'Residência tropical assinada em condomínio fechado na Barra de São Miguel, um dos endereços mais desejados do Litoral Sul de Alagoas. Integração total entre sala, pergolado em madeira cumaru e piscina em pedra natural.',
    configuracaoTexto:
      'Área construída: 240 m²\n4 suítes espaçosas (1 no térreo)\nPiscina aquecida com prainha e deck\nCozinha gourmet integrada ao lazer\nCondomínio com acesso exclusivo à praia',
    fotos: [
      '/images/barra-casa.jpg',
      '/images/pajucara-varanda.jpg',
      '/images/suite-mar.jpg',
      '/images/cobertura-piscina.jpg',
      '/images/jatiuca-studio.jpg',
    ],
    latitude: -9.8397,
    longitude: -35.9061,
    ativo: true,
    destaque: false,
    criadoEm: '2026-12-20T13:00:00.000Z',
  },
  {
    id: 'om-lancamento-milagres-10',
    codigo: 'OM-202',
    titulo: 'Vila dos Corais — Casas e flats em construção na Praia do Marceneiro',
    finalidade: 'lancamento',
    tipo: 'Flat',
    estagio: 'Em construção',
    cidade: 'Passo de Camaragibe',
    regiao: 'Litoral Norte',
    bairro: 'Praia do Marceneiro',
    valor: 745000,
    condominio: 0,
    iptu: 0,
    precoAPartirDe: true,
    area: 74,
    quartos: 2,
    suites: 2,
    banheiros: 2,
    vagas: 1,
    diferenciais: ['Pé na areia', 'Lazer', 'Varanda', 'Alto padrão'],
    descricao:
      'Empreendimento boutique na Rota Ecológica dos Milagres, cercado por coqueirais e águas mornas da Praia do Marceneiro. Ideal para moradia de refúgio ou patrimônio no Litoral Norte alagoano.',
    configuracaoTexto:
      'Unidades de 74 m² a 134 m²\n2 suítes com varanda privativa\nBeach club exclusivo e piscina raia\nArquitetura biofílica com materiais naturais',
    fotos: [
      '/images/pajucara-varanda.jpg',
      '/images/barra-casa.jpg',
      '/images/lancamento-fachada.jpg',
      '/images/suite-mar.jpg',
    ],
    latitude: -9.3189,
    longitude: -35.4254,
    ativo: true,
    destaque: false,
    criadoEm: '2026-12-19T10:30:00.000Z',
  },
];

const PUBLICACOES = [
  {
    id: 'evento-orla-pajucara-hoje',
    titulo: 'Pôr do Sol Musical & Feirinha Criativa na Orla da Pajuçara',
    tag: 'Evento',
    resumo:
      'Música instrumental alagoana ao vivo, gastronomia regional e artesanato autoral na Praça Multieventos com entrada gratuita.',
    conteudo:
      'A orla da Pajuçara recebe hoje uma programação especial ao ar livre reunindo músicos locais, barracas de tapioca artesanal, cafés especiais de Alagoas e expositores de renda filé.\n\nA programação começa no fim da tarde com vista para as jangadas e o farol da Ponta Verde — ótimo passeio para quem está conhecendo o bairro ou já mora na região.\n\nDica: chegue por volta das 16h30 para aproveitar a brisa do mar e garantir um bom lugar próximo ao palco acústico. O evento é pet-friendly e tem acesso fácil pela ciclovia da orla.',
    capa: '/images/orla-eventos.jpg',
    bairro: 'Pajuçara',
    cidade: 'Maceió',
    dataEvento: todayMaceio,
    horario: '16h30 às 21h00',
    local: 'Praça Multieventos — Av. Dr. Antônio Gouveia, Pajuçara',
    destaqueHoje: true,
    linkExterno: '',
    publicado: true,
    criadoEm: '2026-12-28T09:00:00.000Z',
  },
  {
    id: 'evento-marco-corais-hoje',
    titulo: 'Treinão Funcional & Yoga na Areia no Marco dos Corais',
    tag: 'Evento',
    resumo:
      'Encontro aberto para moradores e visitantes na Ponta Verde com alongamento, corrida leve na orla e água de coco gelada.',
    conteudo:
      'O calçadão da Ponta Verde ganha ritmo logo cedo e no fim de tarde com o encontro aberto de bem-estar no Marco dos Corais.\n\nA atividade inclui aquecimento funcional leve na faixa de areia, corrida guiada de 3 km ou 5 km pela ciclovia e sessão de respiração olhando o mar turquesa.\n\nNão é necessário fazer inscrição prévia — basta levar garrafa de água, protetor solar e disposição para curtir o estilo de vida ao ar livre de Maceió.',
    capa: '/images/ponta-verde-apt.jpg',
    bairro: 'Ponta Verde',
    cidade: 'Maceió',
    dataEvento: todayMaceio,
    horario: '17h00 às 19h00',
    local: 'Marco dos Corais — Ponta Verde',
    destaqueHoje: true,
    linkExterno: '',
    publicado: true,
    criadoEm: '2026-12-28T08:00:00.000Z',
  },
  {
    id: 'guia-bairros-alugar-maceio',
    titulo: 'Guia completo: onde alugar em Maceió — Ponta Verde, Jatiúca ou Pajuçara?',
    tag: 'Guia',
    resumo:
      'Compare perfil das ruas, faixa de aluguel mensal, mobilidade, gastronomia e proximidade da praia nos 3 bairros mais procurados.',
    conteudo:
      'Escolher o bairro ideal para alugar em Maceió depende da sua rotina. Reunimos os principais pontos dos três queridinhos da orla:\n\n1. Ponta Verde: ruas planas, arborizadas e infraestrutura completa a pé (supermercados, escolas, cafeterias e o Marco dos Corais). Ideal para famílias e quem prioriza caminhar até a praia todos os dias.\n\n2. Jatiúca: polo gastronômico vibrante, excelente oferta de apartamentos modernos de 2 quartos e studios, além de fácil conexão para o trabalho remoto e restaurantes.\n\n3. Pajuçara: charme tradicional, vista para as piscinas naturais e ótima mobilidade para o Centro e Jaraguá. Ótima pedida para quem busca plantas amplas com varanda ventilada.\n\nAntes de fechar contrato, observe sempre a posição solar (nascente faz toda diferença no conforto térmico de Alagoas) e o valor somado de aluguel + condomínio + IPTU.',
    capa: '/images/pajucara-varanda.jpg',
    bairro: 'Ponta Verde / Jatiúca / Pajuçara',
    cidade: 'Maceió',
    dataEvento: '',
    horario: '',
    local: '',
    destaqueHoje: false,
    linkExterno: '',
    publicado: true,
    criadoEm: '2026-12-26T12:00:00.000Z',
  },
  {
    id: 'artigo-checklist-aluguel-maceio',
    titulo: 'Checklist do aluguel mensal em Maceió: o que conferir antes de assinar',
    tag: 'Artigo',
    resumo:
      'Posição nascente, maresia, taxa de condomínio, vistoria de ar-condicionado e garantias locatícias explicadas sem complicação.',
    conteudo:
      'Alugar um imóvel perto do mar tem particularidades importantes que evitam surpresas no dia a dia:\n\n• Ventilação e posição solar: prefira unidades nascentes ou com ventilação cruzada — reduzem drasticamente o uso de ar-condicionado.\n• Composição do pacote mensal: confirme sempre o valor exato do condomínio, o que está incluso (água/gás) e a parcela mensal do IPTU.\n• Vistoria detalhada: teste esquadrias, telas de proteção, vedação contra chuva e funcionamento dos aparelhos de ar-condicionado antes da entrega das chaves.\n• Garantia locatícia: avalie qual modalidade cabe melhor no seu planejamento (caução, seguro-fiança ou fiador).',
    capa: '/images/jatiuca-studio.jpg',
    bairro: 'Maceió',
    cidade: 'Maceió',
    dataEvento: '',
    horario: '',
    local: '',
    destaqueHoje: false,
    linkExterno: '',
    publicado: true,
    criadoEm: '2026-12-24T15:00:00.000Z',
  },
  {
    id: 'guia-litoral-sul-norte-alagoas',
    titulo: 'Morar fora da capital: Praia do Francês, Barra de São Miguel e Litoral Norte',
    tag: 'Guia',
    resumo:
      'Descubra como é a rotina a 20–40 minutos de Maceió para quem busca casa com piscina, condomínio fechado e contato com a natureza.',
    conteudo:
      'Com a duplicação das rodovias litorâneas e o trabalho híbrido, muitos moradores de Maceió passaram a considerar o Litoral Sul (Praia do Francês e Barra de São Miguel) e o Litoral Norte (Guaxuma, Ipioca e Rota Ecológica dos Milagres).\n\nNo Litoral Sul, você encontra condomínios horizontais estruturados a cerca de 20 a 35 minutos da capital. Já no Litoral Norte, o crescimento de empreendimentos boutique e a tranquilidade das praias de recifes atraem tanto moradores quanto investidores de longo prazo.',
    capa: '/images/barra-casa.jpg',
    bairro: 'Litoral Sul e Norte',
    cidade: 'Alagoas',
    dataEvento: '',
    horario: '',
    local: '',
    destaqueHoje: false,
    linkExterno: '',
    publicado: true,
    criadoEm: '2026-12-22T11:00:00.000Z',
  },
];

async function seed() {
  console.log(`Populando Cloud Firestore (${projectId} / ${databaseId})...`);
  await upsertDoc('configuracoes', 'site', SITE_CONFIG);
  console.log('✓ configuracoes/site salvo');

  for (const item of IMOVEIS) {
    const { id, ...data } = item;
    await upsertDoc('imoveis', id, data);
  }
  console.log(`✓ ${IMOVEIS.length} imóveis salvos em imoveis/`);

  for (const post of PUBLICACOES) {
    const { id, ...data } = post;
    await upsertDoc('publicacoes', id, data);
  }
  console.log(`✓ ${PUBLICACOES.length} publicações salvas em publicacoes/`);

  console.log('Concluído com sucesso!');
}

seed().catch((err) => {
  console.error('Erro ao popular Firestore:', err);
  process.exit(1);
});
