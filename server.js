'use strict';

const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const compression = require('compression');
const helmet = require('helmet');
const { initializeApp, applicationDefault, getApps } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');

const configPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

const projectId = process.env.GOOGLE_CLOUD_PROJECT || firebaseConfig.projectId;
const databaseId = process.env.FIRESTORE_DATABASE_ID || firebaseConfig.firestoreDatabaseId;
const PRIMARY_ADMIN_EMAIL = 'moises.torres180@gmail.com';

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({
      credential: applicationDefault(),
      projectId,
    });

const db = getFirestore(adminApp, databaseId);
const adminAuth = getAuth(adminApp);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(
  helmet({
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          'https://unpkg.com',
          'https://www.gstatic.com',
          'https://apis.google.com',
        ],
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
          'https://identitytoolkit.googleapis.com',
          'https://securetoken.googleapis.com',
          'https://www.googleapis.com',
          'https://www.gstatic.com',
        ],
        frameSrc: [
          "'self'",
          `https://${firebaseConfig.authDomain}`,
          'https://accounts.google.com',
        ],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  })
);
app.use(compression());
app.use(express.json({ limit: '250kb' }));

// Simple in-memory per-IP rate limiter for public write endpoints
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

function cleanCoord(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) return fallback;
  return num;
}

function digitsOnly(value, maxLen = 20) {
  return cleanStr(value, maxLen * 2).replace(/\D/g, '').slice(0, maxLen);
}

function cleanStringArray(value, maxItems = 25, maxItemLen = 500) {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => cleanStr(String(v ?? ''), maxItemLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function validateStrongPassword(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
    return 'A senha deve ter entre 10 e 128 caracteres.';
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return 'A senha forte precisa incluir letra maiúscula, minúscula, número e símbolo (ex.: !@#$%&*?).';
  }
  return null;
}

function isValidEmailFormat(email) {
  return typeof email === 'string' && email.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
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
  creci: 'CRECI-AL (configurar no painel)',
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

// ==================== STAFF AUTH MIDDLEWARE (FIREBASE AUTH + RBAC) ====================
async function requireStaff(req, res, next) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');

  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Autenticação necessária.' });
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    return res.status(401).json({ error: 'Token de autenticação ausente.' });
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const uid = decoded.uid;
    const email = cleanStr(decoded.email || '', 120).toLowerCase();

    let memberDoc = await db.collection('equipe').doc(uid).get();
    let member = memberDoc.exists ? memberDoc.data() : null;

    // Fallback lookup by normalized email (handles Google Sign-In or pre-invited staff email)
    if (!member && email) {
      const byEmail = await db.collection('equipe').where('email', '==', email).limit(1).get();
      if (!byEmail.empty) {
        const existingDoc = byEmail.docs[0];
        member = existingDoc.data();
        if (existingDoc.id !== uid && member.ativo === true) {
          await db.collection('equipe').doc(uid).set({ ...member, uid }, { merge: true });
        }
      } else if (email === PRIMARY_ADMIN_EMAIL) {
        member = {
          uid,
          email,
          nome: decoded.name || 'Administrador',
          papel: 'admin',
          ativo: true,
          criadoEm: new Date().toISOString(),
          criadoPor: 'sistema',
        };
        await db.collection('equipe').doc(uid).set(member, { merge: true });
      }
    }

    if (!member || member.ativo !== true) {
      return res.status(403).json({ error: 'Acesso negado. Sua conta não está autorizada na equipe de gestão.' });
    }

    req.staff = {
      uid,
      email: email || member.email,
      nome: member.nome || decoded.name || email,
      papel: member.papel === 'admin' ? 'admin' : 'moderador',
    };
    return next();
  } catch (err) {
    console.error('Falha na verificação de token Firebase:', err.code || err.message);
    return res.status(401).json({ error: 'Sessão expirada ou inválida. Faça login novamente.' });
  }
}

function requireAdminOnly(req, res, next) {
  if (!req.staff || req.staff.papel !== 'admin') {
    return res.status(403).json({ error: 'Ação restrita a administradores principais.' });
  }
  return next();
}

// ==================== PUBLIC ROUTES ====================
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timezone: 'America/Maceio', today: getTodayMaceioISO() });
});

app.get('/api/auth-config', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    apiKey: firebaseConfig.apiKey,
    authDomain: firebaseConfig.authDomain,
    projectId: firebaseConfig.projectId,
    appId: firebaseConfig.appId,
  });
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
    if (quartosMin > 0) items = items.filter((i) => Number(i.quartos || 0) >= quartosMin);
    if (suitesMin > 0) items = items.filter((i) => Number(i.suites || 0) >= suitesMin);
    if (vagasMin > 0) items = items.filter((i) => Number(i.vagas || 0) >= vagasMin);
    if (valorMin > 0) items = items.filter((i) => Number(i.valor || 0) >= valorMin);
    if (valorMax > 0) items = items.filter((i) => Number(i.valor || 0) <= valorMax);
    if (areaMin > 0) items = items.filter((i) => Number(i.area || 0) >= areaMin);
    if (areaMax > 0) items = items.filter((i) => Number(i.area || 0) <= areaMax);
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
        const haystack = [i.codigo, i.titulo, i.bairro, i.cidade, i.regiao, i.tipo, i.estagio, i.descricao]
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

// ==================== PROTECTED ADMIN / MODERATOR ROUTES (/api/admin/*) ====================
app.get('/api/admin/me', requireStaff, (req, res) => {
  res.json({ staff: req.staff, today: getTodayMaceioISO() });
});

app.post('/api/admin/me/password', requireStaff, async (req, res) => {
  try {
    const newPassword = req.body?.newPassword;
    const pwdErr = validateStrongPassword(newPassword);
    if (pwdErr) return res.status(400).json({ error: pwdErr });

    await adminAuth.updateUser(req.staff.uid, { password: newPassword });
    return res.json({ ok: true, message: 'Senha atualizada com sucesso.' });
  } catch (err) {
    console.error('Erro ao alterar própria senha:', err);
    return res.status(500).json({ error: 'Não foi possível alterar a senha agora.' });
  }
});

// --- Imóveis CRUD (Admin & Moderador) ---
function sanitizeImovelPayload(body, existingCriadoEm) {
  const finalidadeRaw = cleanStr(body?.finalidade, 20).toLowerCase();
  const finalidade = ['aluguel', 'venda', 'lancamento'].includes(finalidadeRaw) ? finalidadeRaw : 'aluguel';
  const codigo = cleanStr(body?.codigo, 24).toUpperCase().replace(/[^A-Z0-9-]/g, '') || `OM-${Date.now().toString().slice(-4)}`;
  const titulo = cleanStr(body?.titulo, 160);
  const bairro = cleanStr(body?.bairro, 80);
  const cidade = cleanStr(body?.cidade, 60) || 'Maceió';

  if (titulo.length < 4 || bairro.length < 2) {
    return { error: 'Informe um título (mín. 4 caracteres) e o bairro do imóvel.' };
  }

  const fotos = cleanStringArray(body?.fotos, 20, 500);
  return {
    data: {
      codigo,
      titulo,
      finalidade,
      tipo: cleanStr(body?.tipo, 40) || 'Apartamento',
      estagio: cleanStr(body?.estagio, 40) || 'Pronto para morar',
      cidade,
      regiao: cleanStr(body?.regiao, 40) || (cidade === 'Maceió' ? 'Maceió' : 'Litoral Sul'),
      bairro,
      valor: cleanNum(body?.valor, 0, 500000000),
      condominio: cleanNum(body?.condominio, 0, 1000000),
      iptu: cleanNum(body?.iptu, 0, 1000000),
      precoAPartirDe: Boolean(body?.precoAPartirDe),
      area: cleanNum(body?.area, 1, 100000),
      quartos: cleanNum(body?.quartos, 0, 30),
      suites: cleanNum(body?.suites, 0, 30),
      banheiros: cleanNum(body?.banheiros, 0, 30),
      vagas: cleanNum(body?.vagas, 0, 30),
      diferenciais: cleanStringArray(body?.diferenciais, 20, 60),
      descricao: cleanStr(body?.descricao, 3000),
      configuracaoTexto: cleanStr(body?.configuracaoTexto, 1200),
      fotos: fotos.length ? fotos : ['/images/ponta-verde-apt.jpg'],
      latitude: cleanCoord(body?.latitude, -11.0, -8.5, -9.6626),
      longitude: cleanCoord(body?.longitude, -38.5, -34.8, -35.7007),
      ativo: body?.ativo !== false,
      destaque: Boolean(body?.destaque),
      criadoEm: existingCriadoEm || new Date().toISOString(),
    },
  };
}

app.get('/api/admin/imoveis', requireStaff, async (_req, res) => {
  try {
    const snap = await db.collection('imoveis').get();
    const items = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));
    res.json({ imoveis: items });
  } catch (err) {
    console.error('Erro admin listar imóveis:', err);
    res.status(500).json({ error: 'Erro ao listar imóveis.' });
  }
});

app.post('/api/admin/imoveis', requireStaff, async (req, res) => {
  try {
    const parsed = sanitizeImovelPayload(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const ref = await db.collection('imoveis').add(parsed.data);
    return res.status(201).json({ id: ref.id, imovel: { id: ref.id, ...parsed.data } });
  } catch (err) {
    console.error('Erro admin criar imóvel:', err);
    return res.status(500).json({ error: 'Erro ao salvar imóvel.' });
  }
});

app.put('/api/admin/imoveis/:id', requireStaff, async (req, res) => {
  try {
    const id = cleanStr(req.params.id, 80);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const docRef = db.collection('imoveis').doc(id);
    const existing = await docRef.get();
    if (!existing.exists) return res.status(404).json({ error: 'Imóvel não encontrado.' });

    const parsed = sanitizeImovelPayload(req.body, existing.data()?.criadoEm);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    await docRef.set(parsed.data);
    return res.json({ id, imovel: { id, ...parsed.data } });
  } catch (err) {
    console.error('Erro admin atualizar imóvel:', err);
    return res.status(500).json({ error: 'Erro ao atualizar imóvel.' });
  }
});

app.delete('/api/admin/imoveis/:id', requireStaff, async (req, res) => {
  try {
    const id = cleanStr(req.params.id, 80);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    await db.collection('imoveis').doc(id).delete();
    return res.json({ ok: true });
  } catch (err) {
    console.error('Erro admin excluir imóvel:', err);
    return res.status(500).json({ error: 'Erro ao excluir imóvel.' });
  }
});

// --- Publicações CRUD (Guias, Artigos e Eventos — Admin & Moderador) ---
function sanitizePublicacaoPayload(body, existingCriadoEm) {
  const tagRaw = cleanStr(body?.tag, 20);
  const tag = ['Evento', 'Guia', 'Artigo'].includes(tagRaw) ? tagRaw : 'Artigo';
  const titulo = cleanStr(body?.titulo, 180);
  const resumo = cleanStr(body?.resumo, 360);
  const conteudo = cleanStr(body?.conteudo, 8000);

  if (titulo.length < 4 || resumo.length < 4 || conteudo.length < 10) {
    return { error: 'Preencha título, resumo e conteúdo completo da publicação.' };
  }

  return {
    data: {
      titulo,
      tag,
      resumo,
      conteudo,
      capa: cleanStr(body?.capa, 500) || '/images/orla-eventos.jpg',
      bairro: cleanStr(body?.bairro, 80) || 'Maceió',
      cidade: cleanStr(body?.cidade, 60) || 'Maceió',
      dataEvento: tag === 'Evento' ? cleanStr(body?.dataEvento, 20) : '',
      horario: tag === 'Evento' ? cleanStr(body?.horario, 60) : '',
      local: tag === 'Evento' ? cleanStr(body?.local, 160) : '',
      destaqueHoje: tag === 'Evento' ? Boolean(body?.destaqueHoje) : false,
      linkExterno: cleanStr(body?.linkExterno, 500),
      publicado: body?.publicado !== false,
      criadoEm: existingCriadoEm || new Date().toISOString(),
    },
  };
}

app.get('/api/admin/publicacoes', requireStaff, async (_req, res) => {
  try {
    const snap = await db.collection('publicacoes').get();
    const today = getTodayMaceioISO();
    const posts = snap.docs
      .map((d) => {
        const data = d.data();
        const isHoje = data.tag === 'Evento' && (data.dataEvento === today || Boolean(data.destaqueHoje));
        return { id: d.id, ...data, isHoje };
      })
      .sort((a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));
    res.json({ publicacoes: posts, today });
  } catch (err) {
    console.error('Erro admin listar publicações:', err);
    res.status(500).json({ error: 'Erro ao listar publicações.' });
  }
});

app.post('/api/admin/publicacoes', requireStaff, async (req, res) => {
  try {
    const parsed = sanitizePublicacaoPayload(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const ref = await db.collection('publicacoes').add(parsed.data);
    return res.status(201).json({ id: ref.id, publicacao: { id: ref.id, ...parsed.data } });
  } catch (err) {
    console.error('Erro admin criar publicação:', err);
    return res.status(500).json({ error: 'Erro ao salvar publicação.' });
  }
});

app.put('/api/admin/publicacoes/:id', requireStaff, async (req, res) => {
  try {
    const id = cleanStr(req.params.id, 80);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    const docRef = db.collection('publicacoes').doc(id);
    const existing = await docRef.get();
    if (!existing.exists) return res.status(404).json({ error: 'Publicação não encontrada.' });

    const parsed = sanitizePublicacaoPayload(req.body, existing.data()?.criadoEm);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    await docRef.set(parsed.data);
    return res.json({ id, publicacao: { id, ...parsed.data } });
  } catch (err) {
    console.error('Erro admin atualizar publicação:', err);
    return res.status(500).json({ error: 'Erro ao atualizar publicação.' });
  }
});

app.delete('/api/admin/publicacoes/:id', requireStaff, async (req, res) => {
  try {
    const id = cleanStr(req.params.id, 80);
    if (!id) return res.status(400).json({ error: 'ID inválido.' });
    await db.collection('publicacoes').doc(id).delete();
    return res.json({ ok: true });
  } catch (err) {
    console.error('Erro admin excluir publicação:', err);
    return res.status(500).json({ error: 'Erro ao excluir publicação.' });
  }
});

// --- Inbox: Leads, Anúncios e Alertas (Admin & Moderador) ---
app.get('/api/admin/inbox', requireStaff, async (_req, res) => {
  try {
    const [leadsSnap, anunciosSnap, alertasSnap] = await Promise.all([
      db.collection('leads').get(),
      db.collection('anuncios').get(),
      db.collection('alertas').get(),
    ]);
    const sortDesc = (a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || ''));
    res.json({
      leads: leadsSnap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(sortDesc),
      anuncios: anunciosSnap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(sortDesc),
      alertas: alertasSnap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(sortDesc),
    });
  } catch (err) {
    console.error('Erro admin inbox:', err);
    res.status(500).json({ error: 'Erro ao carregar contatos recebidos.' });
  }
});

app.delete('/api/admin/inbox/:collection/:id', requireStaff, async (req, res) => {
  try {
    const col = req.params.collection;
    const id = cleanStr(req.params.id, 80);
    if (!['leads', 'anuncios', 'alertas'].includes(col) || !id) {
      return res.status(400).json({ error: 'Parâmetros inválidos.' });
    }
    await db.collection(col).doc(id).delete();
    return res.json({ ok: true });
  } catch (err) {
    console.error('Erro excluir item inbox:', err);
    return res.status(500).json({ error: 'Erro ao excluir registro.' });
  }
});

// --- Configurações do Site (Leitura para staff, escrita somente Admin) ---
app.get('/api/admin/config', requireStaff, async (_req, res) => {
  try {
    const config = await getSiteConfig();
    res.json({ config });
  } catch (err) {
    console.error('Erro admin ler config:', err);
    res.status(500).json({ error: 'Erro ao carregar configurações.' });
  }
});

app.put('/api/admin/config', requireStaff, requireAdminOnly, async (req, res) => {
  try {
    const nomeMarca = cleanStr(req.body?.nomeMarca, 80);
    const whatsapp = digitsOnly(req.body?.whatsapp, 15);
    if (nomeMarca.length < 2 || whatsapp.length < 10) {
      return res.status(400).json({ error: 'Informe o nome da marca e o WhatsApp com DDI + DDD (ex.: 5582999990000).' });
    }
    const configData = {
      nomeMarca,
      slogan: cleanStr(req.body?.slogan, 160),
      whatsapp,
      whatsappFormatado: cleanStr(req.body?.whatsappFormatado, 25),
      email: cleanStr(req.body?.email, 120),
      creci: cleanStr(req.body?.creci, 40),
      instagram: cleanStr(req.body?.instagram, 80),
      cidadePadrao: cleanStr(req.body?.cidadePadrao, 60) || 'Maceió',
    };
    await db.collection('configuracoes').doc('site').set(configData, { merge: true });
    return res.json({ ok: true, config: configData });
  } catch (err) {
    console.error('Erro salvar config:', err);
    return res.status(500).json({ error: 'Erro ao salvar configurações.' });
  }
});

// --- Gestão de Equipe e Moderadores (Somente Admin) ---
app.get('/api/admin/equipe', requireStaff, requireAdminOnly, async (_req, res) => {
  try {
    const snap = await db.collection('equipe').get();
    const seen = new Map();
    for (const d of snap.docs) {
      const data = { id: d.id, ...d.data() };
      const key = String(data.email || d.id).toLowerCase();
      if (!seen.has(key) || data.uid === d.id) {
        seen.set(key, data);
      }
    }
    const membros = Array.from(seen.values()).sort((a, b) =>
      String(a.criadoEm || '').localeCompare(String(b.criadoEm || ''))
    );
    res.json({ membros });
  } catch (err) {
    console.error('Erro listar equipe:', err);
    res.status(500).json({ error: 'Erro ao listar equipe.' });
  }
});

app.post('/api/admin/equipe', requireStaff, requireAdminOnly, async (req, res) => {
  try {
    const nome = cleanStr(req.body?.nome, 100);
    const email = cleanStr(req.body?.email, 120).toLowerCase();
    const password = req.body?.password;
    const papel = req.body?.papel === 'admin' ? 'admin' : 'moderador';

    if (nome.length < 2) return res.status(400).json({ error: 'Informe o nome do membro.' });
    if (!isValidEmailFormat(email)) return res.status(400).json({ error: 'Informe um e-mail válido.' });
    const pwdErr = validateStrongPassword(password);
    if (pwdErr) return res.status(400).json({ error: pwdErr });

    let uid = '';
    let alreadyExisted = false;

    const signUpRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: false }),
      }
    );
    const signUpData = await signUpRes.json().catch(() => ({}));

    if (signUpRes.ok && signUpData.localId) {
      uid = signUpData.localId;
    } else if (signUpData?.error?.message === 'EMAIL_EXISTS') {
      alreadyExisted = true;
      const existingByEmail = await db.collection('equipe').where('email', '==', email).limit(1).get();
      uid = existingByEmail.empty ? `email_${Buffer.from(email).toString('base64url').slice(0, 48)}` : existingByEmail.docs[0].id;
    } else {
      console.error('Erro Firebase Auth signUp:', signUpData);
      return res.status(400).json({ error: 'Não foi possível criar a conta no Firebase Auth. Verifique o e-mail e tente novamente.' });
    }

    const memberData = {
      uid,
      email,
      nome,
      papel,
      ativo: true,
      criadoEm: new Date().toISOString(),
      criadoPor: req.staff.email,
    };
    await db.collection('equipe').doc(uid).set(memberData, { merge: true });
    return res.status(201).json({ membro: memberData, alreadyExisted });
  } catch (err) {
    console.error('Erro cadastrar moderador:', err);
    return res.status(500).json({ error: 'Não foi possível cadastrar o moderador.' });
  }
});

app.patch('/api/admin/equipe/:uid', requireStaff, requireAdminOnly, async (req, res) => {
  try {
    const targetUid = cleanStr(req.params.uid, 128);
    if (!targetUid) return res.status(400).json({ error: 'UID inválido.' });
    const docRef = db.collection('equipe').doc(targetUid);
    const snap = await docRef.get();
    if (!snap.exists) return res.status(404).json({ error: 'Membro não encontrado.' });

    const current = snap.data();
    const isSelf = targetUid === req.staff.uid || current.email === req.staff.email;
    if (isSelf && (req.body?.ativo === false || req.body?.papel === 'moderador')) {
      return res.status(400).json({ error: 'Você não pode desativar ou rebaixar a sua própria conta administradora.' });
    }

    const updates = {};
    if (typeof req.body?.nome === 'string' && cleanStr(req.body.nome, 100).length >= 2) {
      updates.nome = cleanStr(req.body.nome, 100);
    }
    if (req.body?.papel === 'admin' || req.body?.papel === 'moderador') {
      updates.papel = req.body.papel;
    }
    if (typeof req.body?.ativo === 'boolean') {
      updates.ativo = req.body.ativo;
    }

    if (Object.keys(updates).length > 0) {
      await docRef.set(updates, { merge: true });
      // Keep any duplicate email docs in sync
      if (current.email) {
        const sameEmail = await db.collection('equipe').where('email', '==', current.email).get();
        await Promise.all(sameEmail.docs.map((d) => d.ref.set(updates, { merge: true })));
      }
    }

    return res.json({ ok: true, membro: { ...current, ...updates } });
  } catch (err) {
    console.error('Erro atualizar membro:', err);
    return res.status(500).json({ error: 'Não foi possível atualizar este membro.' });
  }
});

app.delete('/api/admin/equipe/:uid', requireStaff, requireAdminOnly, async (req, res) => {
  try {
    const targetUid = cleanStr(req.params.uid, 128);
    if (!targetUid) return res.status(400).json({ error: 'UID inválido.' });
    const snap = await db.collection('equipe').doc(targetUid).get();
    const current = snap.exists ? snap.data() : null;
    if (targetUid === req.staff.uid || (current && current.email === req.staff.email)) {
      return res.status(400).json({ error: 'Você não pode remover a própria conta administradora.' });
    }
    await db.collection('equipe').doc(targetUid).delete();
    if (current?.email) {
      const sameEmail = await db.collection('equipe').where('email', '==', current.email).get();
      await Promise.all(sameEmail.docs.map((d) => d.ref.delete()));
    }
    return res.json({ ok: true });
  } catch (err) {
    console.error('Erro remover membro:', err);
    return res.status(500).json({ error: 'Não foi possível remover este membro.' });
  }
});

// ==================== HIDDEN ADMIN ROUTE & STATIC FILES ====================
app.get(['/gestao-imob', '/gestao-imob/*'], (_req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(path.join(__dirname, 'public', 'gestao-imob.html'));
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
