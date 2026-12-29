'use strict';

const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const compression = require('compression');
const helmet = require('helmet');
const { initializeApp, applicationDefault, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

const configPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const projectId = process.env.GOOGLE_CLOUD_PROJECT || firebaseConfig.projectId;
const databaseId = process.env.FIRESTORE_DATABASE_ID || firebaseConfig.firestoreDatabaseId;

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({
      credential: applicationDefault(),
      projectId,
    });

const db = getFirestore(adminApp, databaseId);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(
  helmet({
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", 'https://unpkg.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://unpkg.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: [
          "'self'",
          'data:',
          'blob:',
          'https://tile.openstreetmap.org',
          'https://*.tile.openstreetmap.org',
          'https://server.arcgisonline.com',
          'https://unpkg.com',
          'https://images.unsplash.com',
          'https://firebasestorage.googleapis.com',
          'https://storage.googleapis.com',
          'https:',
        ],
        connectSrc: [
          "'self'",
          'https://tile.openstreetmap.org',
          'https://*.tile.openstreetmap.org',
          'https://server.arcgisonline.com',
        ],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);
app.use(compression());
app.use(express.json({ limit: '100kb' }));

// Simple in-memory per-IP rate limiter for public write endpoints (protects Firestore quota)
const writeBuckets = new Map();
function rateLimitWrites(req, res, next) {
  const ip = req.ip || 'unknown';
  const now = Date.now();
  const windowMs = 60 * 1000;
  const maxRequests = 15;
  const entry = writeBuckets.get(ip) || { count: 0, resetAt: now + windowMs };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + windowMs;
  }
  entry.count += 1;
  writeBuckets.set(ip, entry);
  if (writeBuckets.size > 2000) {
    for (const [k, v] of writeBuckets) {
      if (now > v.resetAt) writeBuckets.delete(k);
    }
  }
  if (entry.count > maxRequests) {
    return res.status(429).json({ error: 'Muitas solicitações em pouco tempo. Aguarde um minuto e tente novamente.' });
  }
  return next();
}

function cleanStr(value, maxLen = 200) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function cleanNum(value, min = 0, max = 999999999) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(min, Math.min(max, num));
}

function digitsOnly(value, maxLen = 20) {
  return cleanStr(value, maxLen * 2).replace(/\D/g, '').slice(0, maxLen);
}

function getTodayMaceioISO() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Maceio',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

const DEFAULT_SITE_CONFIG = {
  nomeMarca: 'Orla Maceió',
  slogan: 'Aluguel mensal, venda e lançamentos em Maceió e Alagoas',
  whatsapp: '5582999990000',
  whatsappFormatado: '(82) 99999-0000',
  email: 'contato@orlamaceio.com.br',
  creci: 'CRECI-AL (configurar no Firestore)',
  instagram: '@orlamaceio',
  cidadePadrao: 'Maceió',
};

async function getSiteConfig() {
  const snap = await db.collection('configuracoes').doc('site').get();
  if (!snap.exists) return { ...DEFAULT_SITE_CONFIG };
  return { ...DEFAULT_SITE_CONFIG, ...snap.data() };
}

function buildWhatsappUrl(phone, text) {
  const cleanPhone = digitsOnly(phone || DEFAULT_SITE_CONFIG.whatsapp, 15) || DEFAULT_SITE_CONFIG.whatsapp;
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timezone: 'America/Maceio', today: getTodayMaceioISO() });
});

app.get('/api/config', async (_req, res) => {
  try {
    const config = await getSiteConfig();
    res.json({ config, today: getTodayMaceioISO() });
  } catch (err) {
    console.error('Erro ao ler configuracoes/site:', err);
    res.status(500).json({ error: 'Não foi possível carregar as configurações do site.' });
  }
});

app.get('/api/imoveis', async (req, res) => {
  try {
    const snap = await db.collection('imoveis').where('ativo', '==', true).get();
    let items = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));

    const finalidade = cleanStr(req.query.finalidade, 30).toLowerCase();
    const cidade = cleanStr(req.query.cidade, 80).toLowerCase();
    const regiao = cleanStr(req.query.regiao, 50).toLowerCase();
    const bairro = cleanStr(req.query.bairro, 80).toLowerCase();
    const tipo = cleanStr(req.query.tipo, 60).toLowerCase();
    const estagio = cleanStr(req.query.estagio, 60).toLowerCase();
    const termo = cleanStr(req.query.q, 120).toLowerCase();
    const quartosMin = cleanNum(req.query.quartos, 0, 20);
    const suitesMin = cleanNum(req.query.suites, 0, 20);
    const vagasMin = cleanNum(req.query.vagas, 0, 20);
    const valorMin = cleanNum(req.query.valorMin, 0, 999999999);
    const valorMax = cleanNum(req.query.valorMax, 0, 999999999);
    const areaMin = cleanNum(req.query.areaMin, 0, 100000);
    const areaMax = cleanNum(req.query.areaMax, 0, 100000);
    const ordenar = cleanStr(req.query.ordenar, 30) || 'recentes';
    const diferenciaisParam = cleanStr(req.query.diferenciais, 300);
    const diferenciaisReq = diferenciaisParam
      ? diferenciaisParam.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
      : [];

    if (finalidade && finalidade !== 'todos') {
      if (finalidade === 'comprar') {
        items = items.filter((i) => i.finalidade === 'venda' || i.finalidade === 'lancamento');
      } else {
        items = items.filter((i) => String(i.finalidade || '').toLowerCase() === finalidade);
      }
    }
    if (cidade && cidade !== 'todas') {
      items = items.filter((i) => String(i.cidade || '').toLowerCase() === cidade);
    }
    if (regiao && regiao !== 'todas') {
      items = items.filter((i) => String(i.regiao || '').toLowerCase() === regiao);
    }
    if (bairro && bairro !== 'todos') {
      items = items.filter((i) => String(i.bairro || '').toLowerCase() === bairro);
    }
    if (tipo) {
      items = items.filter((i) => String(i.tipo || '').toLowerCase() === tipo);
    }
    if (estagio) {
      items = items.filter((i) => String(i.estagio || '').toLowerCase() === estagio);
    }
    if (quartosMin > 0) {
      items = items.filter((i) => Number(i.quartos || 0) >= quartosMin);
    }
    if (suitesMin > 0) {
      items = items.filter((i) => Number(i.suites || 0) >= suitesMin);
    }
    if (vagasMin > 0) {
      items = items.filter((i) => Number(i.vagas || 0) >= vagasMin);
    }
    if (valorMin > 0) {
      items = items.filter((i) => Number(i.valor || 0) >= valorMin);
    }
    if (valorMax > 0) {
      items = items.filter((i) => Number(i.valor || 0) <= valorMax);
    }
    if (areaMin > 0) {
      items = items.filter((i) => Number(i.area || 0) >= areaMin);
    }
    if (areaMax > 0) {
      items = items.filter((i) => Number(i.area || 0) <= areaMax);
    }
    if (diferenciaisReq.length > 0) {
      items = items.filter((i) => {
        const list = Array.isArray(i.diferenciais)
          ? i.diferenciais.map((d) => String(d).toLowerCase())
          : [];
        return diferenciaisReq.every((reqDif) => list.includes(reqDif));
      });
    }
    if (termo) {
      items = items.filter((i) => {
        const haystack = [
          i.codigo,
          i.titulo,
          i.bairro,
          i.cidade,
          i.regiao,
          i.tipo,
          i.estagio,
          i.descricao,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(termo);
      });
    }

    items.sort((a, b) => {
      if (ordenar === 'menor_valor') return Number(a.valor || 0) - Number(b.valor || 0);
      if (ordenar === 'maior_valor') return Number(b.valor || 0) - Number(a.valor || 0);
      if (ordenar === 'maior_area') return Number(b.area || 0) - Number(a.area || 0);
      // default: aluguéis em destaque e mais recentes primeiro
      const aAluguel = a.finalidade === 'aluguel' ? 1 : 0;
      const bAluguel = b.finalidade === 'aluguel' ? 1 : 0;
      if (finalidade === '' || finalidade === 'todos') {
        if (aAluguel !== bAluguel) return bAluguel - aAluguel;
      }
      if (Boolean(a.destaque) !== Boolean(b.destaque)) return a.destaque ? -1 : 1;
      return String(b.criadoEm || '').localeCompare(String(a.criadoEm || ''));
    });

    res.json({ total: items.length, imoveis: items });
  } catch (err) {
    console.error('Erro ao listar imoveis:', err);
    res.status(500).json({ error: 'Não foi possível carregar os imóveis no momento.' });
  }
});

app.get('/api/imoveis/:id', async (req, res) => {
  try {
    const id = cleanStr(req.params.id, 80);
    if (!id) return res.status(400).json({ error: 'Identificador inválido.' });
    const doc = await db.collection('imoveis').doc(id).get();
    if (!doc.exists || doc.data()?.ativo === false) {
      return res.status(404).json({ error: 'Imóvel não encontrado.' });
    }
    const imovel = { id: doc.id, ...doc.data() };

    const allSnap = await db.collection('imoveis').where('ativo', '==', true).get();
    const relacionados = allSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((item) => item.id !== imovel.id)
      .sort((a, b) => {
        const aScore =
          (a.finalidade === imovel.finalidade ? 3 : 0) +
          (a.cidade === imovel.cidade ? 2 : 0) +
          (a.bairro === imovel.bairro ? 2 : 0);
        const bScore =
          (b.finalidade === imovel.finalidade ? 3 : 0) +
          (b.cidade === imovel.cidade ? 2 : 0) +
          (b.bairro === imovel.bairro ? 2 : 0);
        return bScore - aScore;
      })
      .slice(0, 4);

    return res.json({ imovel, relacionados });
  } catch (err) {
    console.error('Erro ao buscar detalhe do imóvel:', err);
    return res.status(500).json({ error: 'Não foi possível carregar os detalhes do imóvel.' });
  }
});

app.get('/api/publicacoes', async (req, res) => {
  try {
    const snap = await db.collection('publicacoes').where('publicado', '==', true).get();
    const today = getTodayMaceioISO();
    let posts = snap.docs.map((doc) => {
      const data = doc.data();
      const isHoje =
        String(data.tag || '').toLowerCase() === 'evento' &&
        (data.dataEvento === today || Boolean(data.destaqueHoje));
      return { id: doc.id, ...data, isHoje };
    });

    const tag = cleanStr(req.query.tag, 30).toLowerCase();
    const hojeOnly = req.query.hoje === '1' || req.query.hoje === 'true';
    const q = cleanStr(req.query.q, 120).toLowerCase();

    if (hojeOnly) {
      posts = posts.filter((p) => p.isHoje);
    } else if (tag && tag !== 'todos') {
      posts = posts.filter((p) => String(p.tag || '').toLowerCase() === tag);
    }

    if (q) {
      posts = posts.filter((p) => {
        const hay = [p.titulo, p.resumo, p.bairro, p.cidade, p.local, p.tag]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
    }

    posts.sort((a, b) => {
      if (a.isHoje !== b.isHoje) return a.isHoje ? -1 : 1;
      return String(b.criadoEm || '').localeCompare(String(a.criadoEm || ''));
    });

    res.json({ total: posts.length, today, publicacoes: posts });
  } catch (err) {
    console.error('Erro ao listar publicacoes:', err);
    res.status(500).json({ error: 'Não foi possível carregar guias, artigos e eventos.' });
  }
});

app.post('/api/leads', rateLimitWrites, async (req, res) => {
  try {
    const nome = cleanStr(req.body?.nome, 120);
    const whatsapp = cleanStr(req.body?.whatsapp, 30);
    const email = cleanStr(req.body?.email, 120);
    const mensagem = cleanStr(req.body?.mensagem, 1000);
    const origemRaw = cleanStr(req.body?.origem, 30);
    const origem = origemRaw === 'fale_conosco' ? 'fale_conosco' : 'tenho_interesse';
    const imovelId = cleanStr(req.body?.imovelId, 80);
    const imovelCodigo = cleanStr(req.body?.imovelCodigo, 30);
    const imovelTitulo = cleanStr(req.body?.imovelTitulo, 180);

    if (nome.length < 2 || digitsOnly(whatsapp, 20).length < 8) {
      return res.status(400).json({ error: 'Informe seu nome e um WhatsApp válido com DDD.' });
    }

    const docData = {
      nome,
      whatsapp,
      email,
      mensagem,
      origem,
      imovelId,
      imovelCodigo,
      imovelTitulo,
      criadoEm: new Date().toISOString(),
    };

    const ref = await db.collection('leads').add(docData);
    const config = await getSiteConfig();
    const waText = imovelTitulo
      ? `Olá! Sou ${nome} e tenho interesse no imóvel ${imovelCodigo ? `[${imovelCodigo}] ` : ''}${imovelTitulo}.${mensagem ? ` Mensagem: ${mensagem}` : ''}`
      : `Olá! Sou ${nome} e vim pelo site ${config.nomeMarca}.${mensagem ? ` ${mensagem}` : ' Gostaria de falar com um consultor.'}`;

    return res.status(201).json({
      id: ref.id,
      ok: true,
      whatsappUrl: buildWhatsappUrl(config.whatsapp, waText),
    });
  } catch (err) {
    console.error('Erro ao salvar lead:', err);
    return res.status(500).json({ error: 'Não foi possível enviar seu contato agora.' });
  }
});

app.post('/api/anuncios', rateLimitWrites, async (req, res) => {
  try {
    const nome = cleanStr(req.body?.nome, 120);
    const whatsapp = cleanStr(req.body?.whatsapp, 30);
    const finalidadeRaw = cleanStr(req.body?.finalidade, 20).toLowerCase();
    const finalidade = ['aluguel', 'venda', 'ambos'].includes(finalidadeRaw) ? finalidadeRaw : 'aluguel';
    const tipo = cleanStr(req.body?.tipo, 40) || 'Apartamento';
    const cidade = cleanStr(req.body?.cidade, 60) || 'Maceió';
    const bairro = cleanStr(req.body?.bairro, 80);
    const valorPretendido = cleanNum(req.body?.valorPretendido, 0, 100000000);
    const quartos = cleanNum(req.body?.quartos, 0, 30);
    const area = cleanNum(req.body?.area, 0, 50000);
    const descricao = cleanStr(req.body?.descricao, 1500);

    if (nome.length < 2 || digitsOnly(whatsapp, 20).length < 8 || bairro.length < 2) {
      return res.status(400).json({ error: 'Preencha seu nome, WhatsApp com DDD e o bairro do imóvel.' });
    }

    const docData = {
      nome,
      whatsapp,
      finalidade,
      tipo,
      cidade,
      bairro,
      valorPretendido,
      quartos,
      area,
      descricao,
      status: 'novo',
      criadoEm: new Date().toISOString(),
    };

    const ref = await db.collection('anuncios').add(docData);
    const config = await getSiteConfig();
    const waText = `Olá! Sou ${nome} e quero anunciar meu imóvel (${tipo} para ${finalidade}) no bairro ${bairro}, ${cidade}.`;

    return res.status(201).json({
      id: ref.id,
      ok: true,
      whatsappUrl: buildWhatsappUrl(config.whatsapp, waText),
    });
  } catch (err) {
    console.error('Erro ao salvar solicitação de anúncio:', err);
    return res.status(500).json({ error: 'Não foi possível enviar sua solicitação de anúncio.' });
  }
});

app.post('/api/alertas', rateLimitWrites, async (req, res) => {
  try {
    const nome = cleanStr(req.body?.nome, 120);
    const whatsapp = cleanStr(req.body?.whatsapp, 30);
    const aceitaNovidades = Boolean(req.body?.aceitaNovidades);
    const rawFiltros = req.body?.filtros && typeof req.body.filtros === 'object' ? req.body.filtros : {};

    if (nome.length < 2 || digitsOnly(whatsapp, 20).length < 8) {
      return res.status(400).json({ error: 'Informe seu nome e WhatsApp com DDD para criar o alerta.' });
    }

    const filtros = {
      finalidade: cleanStr(rawFiltros.finalidade, 30),
      cidade: cleanStr(rawFiltros.cidade, 60),
      bairro: cleanStr(rawFiltros.bairro, 80),
      tipo: cleanStr(rawFiltros.tipo, 40),
      estagio: cleanStr(rawFiltros.estagio, 40),
      quartos: cleanNum(rawFiltros.quartos, 0, 20),
      valorMin: cleanNum(rawFiltros.valorMin, 0, 999999999),
      valorMax: cleanNum(rawFiltros.valorMax, 0, 999999999),
      termo: cleanStr(rawFiltros.termo, 120),
    };

    const ref = await db.collection('alertas').add({
      nome,
      whatsapp,
      aceitaNovidades,
      filtros,
      criadoEm: new Date().toISOString(),
    });

    return res.status(201).json({ id: ref.id, ok: true });
  } catch (err) {
    console.error('Erro ao salvar alerta:', err);
    return res.status(500).json({ error: 'Não foi possível salvar seu alerta agora.' });
  }
});

app.use(
  express.static(path.join(__dirname, 'public'), {
    setHeaders(res, filePath) {
      if (/\.(html|css|js)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=86400');
      }
    },
  })
);

app.get('*', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(port, host, () => {
  console.log(`Portal imobiliário rodando em http://localhost:${port}`);
});
