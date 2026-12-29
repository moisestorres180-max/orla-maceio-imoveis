import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import {
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';

// Normalize 127.0.0.1 to localhost so Firebase Auth authorized domains match locally
const standaloneUrl = new URL(window.location.href);
if (standaloneUrl.hostname === '127.0.0.1') {
  standaloneUrl.hostname = 'localhost';
  window.location.replace(standaloneUrl.toString());
}

let auth = null;
const state = {
  staff: null,
  today: '',
  tab: 'imoveis',
  inboxTab: 'leads',
  imoveis: [],
  publicacoes: [],
  inbox: { leads: [], anuncios: [], alertas: [] },
  config: null,
  equipe: [],
};

let toastTimer = null;

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBRL(val) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    maximumFractionDigits: 0,
  }).format(Number(val || 0));
}

function formatDateBr(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  } catch {
    return iso;
  }
}

function generateStrongPassword(len = 16) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*?';
  const all = upper + lower + digits + symbols;
  const randInt = (max) => {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] % max;
  };
  const pick = (s) => s[randInt(s.length)];
  const chars = [pick(upper), pick(upper), pick(lower), pick(lower), pick(digits), pick(digits), pick(symbols), pick(symbols)];
  while (chars.length < len) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

function evaluatePasswordStrength(pwd) {
  const okLen = pwd.length >= 10;
  const hasU = /[A-Z]/.test(pwd);
  const hasL = /[a-z]/.test(pwd);
  const hasN = /[0-9]/.test(pwd);
  const hasS = /[^A-Za-z0-9]/.test(pwd);
  const valid = okLen && hasU && hasL && hasN && hasS;
  if (!pwd) return { valid: false, text: 'Use maiúscula, minúscula, número e símbolo (mín. 10).' };
  if (valid) return { valid: true, text: 'Senha forte aprovada!' };
  const missing = [];
  if (!okLen) missing.push('10+ caracteres');
  if (!hasU) missing.push('maiúscula');
  if (!hasL) missing.push('minúscula');
  if (!hasN) missing.push('número');
  if (!hasS) missing.push('símbolo');
  return { valid: false, text: `Falta: ${missing.join(', ')}.` };
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 3200);
}

function openModal(id) {
  document.getElementById(id).hidden = false;
}

function closeModal(id) {
  document.getElementById(id).hidden = true;
}

async function adminApi(url, options = {}) {
  const user = auth?.currentUser;
  if (!user) throw new Error('Sessão encerrada. Faça login novamente.');
  const token = await user.getIdToken();
  const res = await fetch(url, {
    ...options,
    headers: {
      ...(options.headers || {}),
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Erro ao comunicar com o servidor.');
  }
  return data;
}

function showLoginError(msg) {
  const el = document.getElementById('loginError');
  el.textContent = msg;
  el.hidden = !msg;
}

function translateAuthError(err) {
  const code = err?.code || '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'E-mail ou senha incorretos.';
  }
  if (code === 'auth/user-disabled') return 'Esta conta foi desativada pelo administrador.';
  if (code === 'auth/too-many-requests') return 'Muitas tentativas. Aguarde alguns minutos e tente novamente.';
  if (code === 'auth/popup-blocked' || code === 'auth/popup-closed-by-user' || code === 'auth/unauthorized-domain') {
    document.getElementById('iframeFallbackBox').hidden = false;
    document.getElementById('openStandaloneLink').href = window.location.href;
    return 'Não foi possível abrir o login do Google nesta janela. Tente entrar com e-mail e senha ou abra em nova aba.';
  }
  return err?.message || 'Não foi possível fazer login agora.';
}

// ==================== INITIALIZATION ====================
async function initFirebase() {
  if (window.self !== window.top) {
    document.getElementById('iframeFallbackBox').hidden = false;
    document.getElementById('openStandaloneLink').href = window.location.href;
  }

  const res = await fetch('/api/auth-config');
  const firebaseConfig = await res.json();
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      state.staff = null;
      document.getElementById('adminShell').hidden = true;
      document.getElementById('loginScreen').hidden = false;
      return;
    }

    try {
      const me = await adminApi('/api/admin/me');
      state.staff = me.staff;
      state.today = me.today || '';
      enterAdminPanel();
    } catch (err) {
      await signOut(auth);
      showLoginError(err.message);
    }
  });
}

async function enterAdminPanel() {
  document.getElementById('loginScreen').hidden = true;
  document.getElementById('adminShell').hidden = false;
  showLoginError('');

  const isAdmin = state.staff.papel === 'admin';
  const badge = document.getElementById('staffRoleBadge');
  badge.textContent = isAdmin ? 'Administrador' : 'Moderador';
  badge.classList.toggle('mod', !isAdmin);
  document.getElementById('staffIdentity').textContent = `${state.staff.nome} (${state.staff.email})`;

  document.querySelectorAll('.admin-only').forEach((el) => {
    el.hidden = !isAdmin;
  });

  await loadAllData();
}

async function loadAllData() {
  try {
    const reqs = [
      adminApi('/api/admin/imoveis'),
      adminApi('/api/admin/publicacoes'),
      adminApi('/api/admin/inbox'),
      adminApi('/api/admin/config'),
    ];
    if (state.staff.papel === 'admin') {
      reqs.push(adminApi('/api/admin/equipe'));
    }
    const [imvRes, pubRes, inbRes, cfgRes, eqRes] = await Promise.all(reqs);

    state.imoveis = imvRes.imoveis || [];
    state.publicacoes = pubRes.publicacoes || [];
    state.inbox = {
      leads: inbRes.leads || [],
      anuncios: inbRes.anuncios || [],
      alertas: inbRes.alertas || [],
    };
    state.config = cfgRes.config || null;
    if (eqRes) state.equipe = eqRes.membros || [];

    updateCounts();
    renderImoveis();
    renderPosts();
    renderInbox();
    if (state.config) populateConfigForm();
    if (state.staff.papel === 'admin') renderEquipe();
  } catch (err) {
    showToast(err.message);
  }
}

function updateCounts() {
  document.getElementById('countImoveis').textContent = state.imoveis.length;
  document.getElementById('countPublicacoes').textContent = state.publicacoes.length;
  const totalInbox = state.inbox.leads.length + state.inbox.anuncios.length + state.inbox.alertas.length;
  document.getElementById('countInbox').textContent = totalInbox;
  document.getElementById('subCountLeads').textContent = state.inbox.leads.length;
  document.getElementById('subCountAnuncios').textContent = state.inbox.anuncios.length;
  document.getElementById('subCountAlertas').textContent = state.inbox.alertas.length;
  document.getElementById('countEquipe').textContent = state.equipe.length;
}

// ==================== RENDER: IMÓVEIS ====================
function renderImoveis() {
  const q = document.getElementById('searchImoveis').value.trim().toLowerCase();
  const fin = document.getElementById('filterFinImoveis').value;
  let items = [...state.imoveis];
  if (fin !== 'todos') items = items.filter((i) => i.finalidade === fin);
  if (q) {
    items = items.filter((i) =>
      [i.codigo, i.titulo, i.bairro, i.cidade, i.tipo].filter(Boolean).join(' ').toLowerCase().includes(q)
    );
  }

  const container = document.getElementById('imoveisAdminList');
  if (!items.length) {
    container.innerHTML = `<div class="empty-box">Nenhum imóvel encontrado. Clique em <strong>+ Novo imóvel</strong> para cadastrar.</div>`;
    return;
  }

  container.innerHTML = items
    .map((item) => {
      const thumb = item.fotos?.[0] || '/images/ponta-verde-apt.jpg';
      const finLabel = item.finalidade === 'aluguel' ? 'Aluguel' : item.finalidade === 'lancamento' ? 'Lançamento' : 'Venda';
      return `
      <article class="record-card ${item.ativo === false ? 'inactive' : ''}">
        <div class="record-head">
          <img class="record-thumb" src="${esc(thumb)}" alt="${esc(item.titulo)}">
          <div>
            <div class="record-badges">
              <span class="pill ${item.finalidade === 'aluguel' ? 'pill-coral' : 'pill-ocean'}">${esc(finLabel)}</span>
              <span class="pill pill-sand">${esc(item.codigo)}</span>
              ${item.ativo === false ? '<span class="pill pill-off">Oculto</span>' : ''}
            </div>
            <h3 class="record-title">${esc(item.titulo)}</h3>
            <div class="record-meta">${esc(item.bairro)} · ${esc(item.cidade)} · ${esc(item.area)} m² · ${esc(item.quartos)} qts</div>
            <strong style="font-size:0.95rem">${formatBRL(item.valor)}${item.finalidade === 'aluguel' ? '/mês' : ''}</strong>
          </div>
        </div>
        <div class="record-actions">
          <button type="button" class="btn-outline-xs" data-edit-imv="${esc(item.id)}">Editar</button>
          <button type="button" class="btn-outline-xs" data-dup-imv="${esc(item.id)}">Duplicar</button>
          <button type="button" class="btn-outline-xs" data-toggle-imv="${esc(item.id)}">${item.ativo === false ? 'Ativar' : 'Ocultar'}</button>
          <button type="button" class="btn-outline-xs" style="color:var(--danger)" data-del-imv="${esc(item.id)}">Excluir</button>
        </div>
      </article>`;
    })
    .join('');
}

function openImovelEditor(item = null, isDuplicate = false) {
  document.getElementById('imovelForm').reset();
  document.getElementById('imvError').hidden = true;
  document.getElementById('imvId').value = item && !isDuplicate ? item.id : '';
  document.getElementById('imovelModalTitle').textContent =
    item && !isDuplicate ? `Editar imóvel ${item.codigo}` : isDuplicate ? 'Duplicar imóvel' : 'Novo imóvel';

  document.getElementById('imvCodigo').value = item
    ? isDuplicate
      ? `${item.codigo}-COPIA`
      : item.codigo
    : `OM-${Math.floor(110 + Math.random() * 880)}`;
  document.getElementById('imvFinalidade').value = item?.finalidade || 'aluguel';
  document.getElementById('imvTipo').value = item?.tipo || 'Apartamento';
  document.getElementById('imvTitulo').value = item?.titulo || '';
  document.getElementById('imvCidade').value = item?.cidade || 'Maceió';
  document.getElementById('imvRegiao').value = item?.regiao || 'Maceió';
  document.getElementById('imvBairro').value = item?.bairro || 'Ponta Verde';
  document.getElementById('imvEstagio').value = item?.estagio || 'Pronto para morar';
  document.getElementById('imvValor').value = item?.valor ?? '';
  document.getElementById('imvCondominio').value = item?.condominio ?? 0;
  document.getElementById('imvIptu').value = item?.iptu ?? 0;
  document.getElementById('imvArea').value = item?.area ?? 70;
  document.getElementById('imvQuartos').value = item?.quartos ?? 2;
  document.getElementById('imvSuites').value = item?.suites ?? 1;
  document.getElementById('imvBanheiros').value = item?.banheiros ?? 2;
  document.getElementById('imvVagas').value = item?.vagas ?? 1;
  document.getElementById('imvFotos').value = (item?.fotos || ['/images/ponta-verde-apt.jpg']).join('\n');
  document.getElementById('imvLat').value = item?.latitude ?? -9.6626;
  document.getElementById('imvLng').value = item?.longitude ?? -35.7007;
  document.getElementById('imvDescricao').value = item?.descricao || '';
  document.getElementById('imvConfig').value = item?.configuracaoTexto || '';
  document.getElementById('imvAtivo').checked = item ? item.ativo !== false : true;
  document.getElementById('imvDestaque').checked = Boolean(item?.destaque);
  document.getElementById('imvAPartir').checked = Boolean(item?.precoAPartirDe);

  const difs = Array.isArray(item?.diferenciais) ? item.diferenciais : [];
  document.querySelectorAll('#imvDiferenciaisWrap input[type="checkbox"]').forEach((cb) => {
    cb.checked = difs.includes(cb.value);
  });

  renderFotosPreview();
  openModal('imovelModal');
}

function renderFotosPreview() {
  const urls = document
    .getElementById('imvFotos')
    .value.split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 8);
  document.getElementById('imvFotosPreview').innerHTML = urls
    .map((u) => `<img src="${esc(u)}" alt="Prévia">`)
    .join('');
}

async function handleSaveImovel(e) {
  e.preventDefault();
  const errEl = document.getElementById('imvError');
  const btn = document.getElementById('btnSaveImovel');
  errEl.hidden = true;
  btn.disabled = true;

  const id = document.getElementById('imvId').value;
  const diferenciais = Array.from(
    document.querySelectorAll('#imvDiferenciaisWrap input[type="checkbox"]:checked')
  ).map((cb) => cb.value);
  const fotos = document
    .getElementById('imvFotos')
    .value.split('\n')
    .map((s) => s.trim())
    .filter(Boolean);

  const payload = {
    codigo: document.getElementById('imvCodigo').value,
    finalidade: document.getElementById('imvFinalidade').value,
    tipo: document.getElementById('imvTipo').value,
    titulo: document.getElementById('imvTitulo').value,
    cidade: document.getElementById('imvCidade').value,
    regiao: document.getElementById('imvRegiao').value,
    bairro: document.getElementById('imvBairro').value,
    estagio: document.getElementById('imvEstagio').value,
    valor: Number(document.getElementById('imvValor').value || 0),
    condominio: Number(document.getElementById('imvCondominio').value || 0),
    iptu: Number(document.getElementById('imvIptu').value || 0),
    area: Number(document.getElementById('imvArea').value || 1),
    quartos: Number(document.getElementById('imvQuartos').value || 0),
    suites: Number(document.getElementById('imvSuites').value || 0),
    banheiros: Number(document.getElementById('imvBanheiros').value || 0),
    vagas: Number(document.getElementById('imvVagas').value || 0),
    diferenciais,
    fotos,
    latitude: Number(document.getElementById('imvLat').value),
    longitude: Number(document.getElementById('imvLng').value),
    descricao: document.getElementById('imvDescricao').value,
    configuracaoTexto: document.getElementById('imvConfig').value,
    ativo: document.getElementById('imvAtivo').checked,
    destaque: document.getElementById('imvDestaque').checked,
    precoAPartirDe: document.getElementById('imvAPartir').checked,
  };

  try {
    if (id) {
      await adminApi(`/api/admin/imoveis/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      showToast('Imóvel atualizado!');
    } else {
      await adminApi('/api/admin/imoveis', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showToast('Novo imóvel cadastrado no site!');
    }
    closeModal('imovelModal');
    await loadAllData();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  } finally {
    btn.disabled = false;
  }
}

// ==================== RENDER: PUBLICAÇÕES ====================
function renderPosts() {
  const q = document.getElementById('searchPosts').value.trim().toLowerCase();
  const tag = document.getElementById('filterTagPosts').value;
  let posts = [...state.publicacoes];
  if (tag === 'hoje') posts = posts.filter((p) => p.isHoje);
  else if (tag !== 'todos') posts = posts.filter((p) => p.tag === tag);
  if (q) {
    posts = posts.filter((p) =>
      [p.titulo, p.resumo, p.bairro, p.local, p.tag].filter(Boolean).join(' ').toLowerCase().includes(q)
    );
  }

  const container = document.getElementById('postsAdminList');
  if (!posts.length) {
    container.innerHTML = `<div class="empty-box">Nenhuma publicação encontrada. Clique em <strong>+ Evento hoje em Maceió</strong> ou <strong>+ Novo artigo / guia</strong>.</div>`;
    return;
  }

  container.innerHTML = posts
    .map(
      (p) => `
      <article class="record-card ${p.publicado === false ? 'inactive' : ''}">
        <div class="record-head">
          <img class="record-thumb" src="${esc(p.capa || '/images/orla-eventos.jpg')}" alt="${esc(p.titulo)}">
          <div>
            <div class="record-badges">
              ${p.isHoje ? '<span class="pill pill-coral">Hoje em Maceió</span>' : ''}
              <span class="pill pill-ocean">${esc(p.tag || 'Artigo')}</span>
              ${p.publicado === false ? '<span class="pill pill-off">Rascunho</span>' : ''}
            </div>
            <h3 class="record-title">${esc(p.titulo)}</h3>
            <div class="record-meta">${esc(p.bairro || 'Maceió')}${p.dataEvento ? ` · ${esc(p.dataEvento)}` : ''}${p.horario ? ` · ${esc(p.horario)}` : ''}</div>
          </div>
        </div>
        <div class="record-actions">
          <button type="button" class="btn-outline-xs" data-edit-post="${esc(p.id)}">Editar</button>
          <button type="button" class="btn-outline-xs" data-toggle-post="${esc(p.id)}">${p.publicado === false ? 'Publicar' : 'Ocultar'}</button>
          <button type="button" class="btn-outline-xs" style="color:var(--danger)" data-del-post="${esc(p.id)}">Excluir</button>
        </div>
      </article>`
    )
    .join('');
}

function toggleEventFieldsVisibility() {
  const isEvent = document.getElementById('postTag').value === 'Evento';
  document.getElementById('eventExtraFields').hidden = !isEvent;
}

function openPostEditor(post = null, presetEventHoje = false) {
  document.getElementById('postForm').reset();
  document.getElementById('postError').hidden = true;
  document.getElementById('postId').value = post ? post.id : '';
  document.getElementById('postModalTitle').textContent = post
    ? 'Editar publicação'
    : presetEventHoje
      ? 'Novo evento hoje em Maceió'
      : 'Novo artigo ou guia';

  document.getElementById('postTag').value = post ? post.tag : presetEventHoje ? 'Evento' : 'Artigo';
  document.getElementById('postBairro').value = post?.bairro || 'Ponta Verde';
  document.getElementById('postCidade').value = post?.cidade || 'Maceió';
  document.getElementById('postTitulo').value = post?.titulo || '';
  document.getElementById('postDataEvento').value = post?.dataEvento || (presetEventHoje ? state.today : '');
  document.getElementById('postHorario').value = post?.horario || '';
  document.getElementById('postLocal').value = post?.local || '';
  document.getElementById('postLink').value = post?.linkExterno || '';
  document.getElementById('postDestaqueHoje').checked = post ? Boolean(post.destaqueHoje) : presetEventHoje;
  document.getElementById('postCapa').value = post?.capa || '/images/orla-eventos.jpg';
  document.getElementById('postResumo').value = post?.resumo || '';
  document.getElementById('postConteudo').value = post?.conteudo || '';
  document.getElementById('postPublicado').checked = post ? post.publicado !== false : true;

  toggleEventFieldsVisibility();
  openModal('postModal');
}

async function handleSavePost(e) {
  e.preventDefault();
  const errEl = document.getElementById('postError');
  const btn = document.getElementById('btnSavePost');
  errEl.hidden = true;
  btn.disabled = true;

  const id = document.getElementById('postId').value;
  const payload = {
    tag: document.getElementById('postTag').value,
    bairro: document.getElementById('postBairro').value,
    cidade: document.getElementById('postCidade').value,
    titulo: document.getElementById('postTitulo').value,
    dataEvento: document.getElementById('postDataEvento').value,
    horario: document.getElementById('postHorario').value,
    local: document.getElementById('postLocal').value,
    linkExterno: document.getElementById('postLink').value,
    destaqueHoje: document.getElementById('postDestaqueHoje').checked,
    capa: document.getElementById('postCapa').value,
    resumo: document.getElementById('postResumo').value,
    conteudo: document.getElementById('postConteudo').value,
    publicado: document.getElementById('postPublicado').checked,
  };

  try {
    if (id) {
      await adminApi(`/api/admin/publicacoes/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      showToast('Publicação atualizada!');
    } else {
      await adminApi('/api/admin/publicacoes', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      showToast('Publicação salva e já disponível no site!');
    }
    closeModal('postModal');
    await loadAllData();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  } finally {
    btn.disabled = false;
  }
}

// ==================== RENDER: INBOX ====================
function whatsappReplyLink(rawPhone, text) {
  let digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length >= 10 && digits.length <= 11) digits = `55${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

function renderInbox() {
  const container = document.getElementById('inboxList');
  const col = state.inboxTab;
  const items = state.inbox[col] || [];
  if (!items.length) {
    container.innerHTML = `<div class="empty-box">Nenhum registro recebido nesta aba ainda.</div>`;
    return;
  }

  container.innerHTML = items
    .map((item) => {
      let detailHtml = '';
      let replyText = `Olá ${item.nome || ''}! Recebemos seu contato pelo site.`;
      if (col === 'leads') {
        detailHtml = `
          <div><strong>${esc(item.nome)}</strong> · ${esc(item.whatsapp)} ${item.email ? `· ${esc(item.email)}` : ''}</div>
          <div class="record-meta">${item.imovelTitulo ? `Imóvel: [${esc(item.imovelCodigo)}] ${esc(item.imovelTitulo)}` : 'Contato geral'} · ${esc(formatDateBr(item.criadoEm))}</div>
          ${item.mensagem ? `<p style="margin:6px 0 0;font-size:0.88rem">${esc(item.mensagem)}</p>` : ''}`;
        if (item.imovelTitulo) replyText = `Olá ${item.nome}! Vi seu interesse no imóvel [${item.imovelCodigo}] ${item.imovelTitulo}. Como posso ajudar?`;
      } else if (col === 'anuncios') {
        detailHtml = `
          <div><strong>${esc(item.nome)}</strong> · ${esc(item.whatsapp)}</div>
          <div class="record-meta">${esc(item.tipo)} (${esc(item.finalidade)}) em ${esc(item.bairro)}, ${esc(item.cidade)} · ${item.valorPretendido ? formatBRL(item.valorPretendido) : 'Valor a combinar'} · ${esc(formatDateBr(item.criadoEm))}</div>
          ${item.descricao ? `<p style="margin:6px 0 0;font-size:0.88rem">${esc(item.descricao)}</p>` : ''}`;
        replyText = `Olá ${item.nome}! Recebemos os dados do seu imóvel em ${item.bairro}. Vamos conversar sobre o anúncio?`;
      } else {
        const f = item.filtros || {};
        const resumo = [f.finalidade, f.cidade, f.bairro, f.tipo, f.quartos ? `${f.quartos}+ qts` : '', f.valorMax ? `até ${formatBRL(f.valorMax)}` : ''].filter(Boolean).join(' · ');
        detailHtml = `
          <div><strong>${esc(item.nome)}</strong> · ${esc(item.whatsapp)}</div>
          <div class="record-meta">Filtros: ${esc(resumo || 'Geral')} · ${esc(formatDateBr(item.criadoEm))}</div>`;
        replyText = `Olá ${item.nome}! Temos imóveis com o perfil que você salvou no site.`;
      }

      return `
        <div class="inbox-card">
          <div>${detailHtml}</div>
          <div class="inbox-actions">
            <a class="btn-wa" href="${whatsappReplyLink(item.whatsapp, replyText)}" target="_blank" rel="noopener noreferrer">Responder no WhatsApp</a>
            <button type="button" class="btn-outline-xs" style="color:var(--danger)" data-del-inbox="${esc(col)}:${esc(item.id)}">Excluir</button>
          </div>
        </div>`;
    })
    .join('');
}

// ==================== CONFIG ====================
function populateConfigForm() {
  const c = state.config;
  document.getElementById('cfgNomeMarca').value = c.nomeMarca || '';
  document.getElementById('cfgCreci').value = c.creci || '';
  document.getElementById('cfgSlogan').value = c.slogan || '';
  document.getElementById('cfgWhatsapp').value = c.whatsapp || '';
  document.getElementById('cfgWhatsappFmt').value = c.whatsappFormatado || '';
  document.getElementById('cfgEmail').value = c.email || '';
  document.getElementById('cfgInstagram').value = c.instagram || '';
  document.getElementById('cfgCidadePadrao').value = c.cidadePadrao || 'Maceió';
}

async function handleSaveConfig(e) {
  e.preventDefault();
  const btn = document.getElementById('btnSaveConfig');
  btn.disabled = true;
  try {
    await adminApi('/api/admin/config', {
      method: 'PUT',
      body: JSON.stringify({
        nomeMarca: document.getElementById('cfgNomeMarca').value,
        creci: document.getElementById('cfgCreci').value,
        slogan: document.getElementById('cfgSlogan').value,
        whatsapp: document.getElementById('cfgWhatsapp').value,
        whatsappFormatado: document.getElementById('cfgWhatsappFmt').value,
        email: document.getElementById('cfgEmail').value,
        instagram: document.getElementById('cfgInstagram').value,
        cidadePadrao: document.getElementById('cfgCidadePadrao').value,
      }),
    });
    showToast('Configurações da marca salvas!');
    await loadAllData();
  } catch (err) {
    showToast(err.message);
  } finally {
    btn.disabled = false;
  }
}

// ==================== EQUIPE & MODERADORES ====================
function renderEquipe() {
  const container = document.getElementById('equipeList');
  if (!state.equipe.length) {
    container.innerHTML = `<div class="empty-box">Nenhum membro cadastrado.</div>`;
    return;
  }

  container.innerHTML = state.equipe
    .map((m) => {
      const isSelf = m.uid === state.staff.uid || m.email === state.staff.email;
      return `
      <div class="team-row">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <strong>${esc(m.nome)}</strong>
            <span class="role-badge ${m.papel === 'admin' ? '' : 'mod'}">${m.papel === 'admin' ? 'Admin' : 'Moderador'}</span>
            ${m.ativo === false ? '<span class="pill pill-off">Desativado</span>' : ''}
            ${isSelf ? '<span class="pill pill-sand">Você</span>' : ''}
          </div>
          <div class="record-meta">${esc(m.email)}</div>
        </div>
        <div class="inbox-actions">
          <button type="button" class="btn-outline-xs" data-reset-email="${esc(m.email)}">Enviar link de senha</button>
          ${
            !isSelf
              ? `
            <button type="button" class="btn-outline-xs" data-toggle-role="${esc(m.uid)}">Tornar ${m.papel === 'admin' ? 'Moderador' : 'Admin'}</button>
            <button type="button" class="btn-outline-xs" data-toggle-active="${esc(m.uid)}">${m.ativo === false ? 'Ativar' : 'Desativar'}</button>
            <button type="button" class="btn-outline-xs" style="color:var(--danger)" data-del-member="${esc(m.uid)}">Remover</button>`
              : ''
          }
        </div>
      </div>`;
    })
    .join('');
}

async function handleCreateMember(e) {
  e.preventDefault();
  const errEl = document.getElementById('memError');
  const btn = document.getElementById('btnCreateMember');
  errEl.hidden = true;
  btn.disabled = true;

  const nome = document.getElementById('memNome').value.trim();
  const email = document.getElementById('memEmail').value.trim().toLowerCase();
  const papel = document.getElementById('memPapel').value;
  const password = document.getElementById('memPassword').value;

  try {
    const res = await adminApi('/api/admin/equipe', {
      method: 'POST',
      body: JSON.stringify({ nome, email, papel, password }),
    });
    const credsText = res.alreadyExisted
      ? `Painel: ${window.location.origin}/gestao-imob\nLogin: ${email}\n(Este e-mail já tinha conta cadastrada — use a senha existente, Entrar com Google ou clique em "Enviar link de senha")\nPerfil: ${papel === 'admin' ? 'Administrador' : 'Moderador'}`
      : `Painel: ${window.location.origin}/gestao-imob\nLogin: ${email}\nSenha inicial: ${password}\nPerfil: ${papel === 'admin' ? 'Administrador' : 'Moderador'}`;
    document.getElementById('createdCredsText').textContent = credsText;
    document.getElementById('createdCredsBox').hidden = false;
    document.getElementById('newMemberForm').reset();
    document.getElementById('memPassword').value = generateStrongPassword();
    showToast(res.alreadyExisted ? 'Acesso liberado para a conta existente!' : 'Acesso criado com sucesso!');
    await loadAllData();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  } finally {
    btn.disabled = false;
  }
}

// ==================== PASSWORD CHANGE (NATIVE FIREBASE AUTH) ====================
async function handleChangeMyPassword(e) {
  e.preventDefault();
  const errEl = document.getElementById('myPwdError');
  const btn = document.getElementById('btnSaveMyPwd');
  errEl.hidden = true;

  const currentPwd = document.getElementById('myCurrentPwd').value;
  const pwd = document.getElementById('myNewPwd').value;
  const confirmPwd = document.getElementById('myConfirmPwd').value;
  const check = evaluatePasswordStrength(pwd);
  if (!check.valid) {
    errEl.textContent = check.text;
    errEl.hidden = false;
    return;
  }
  if (pwd !== confirmPwd) {
    errEl.textContent = 'As senhas digitadas não coincidem.';
    errEl.hidden = false;
    return;
  }

  btn.disabled = true;
  try {
    const user = auth.currentUser;
    if (!user) throw new Error('Faça login novamente.');

    if (currentPwd && user.email) {
      const cred = EmailAuthProvider.credential(user.email, currentPwd);
      await reauthenticateWithCredential(user, cred);
    }

    await updatePassword(user, pwd);
    closeModal('myPwdModal');
    document.getElementById('myPwdForm').reset();
    showToast('Sua senha foi alterada com sucesso!');
  } catch (err) {
    if (err?.code === 'auth/requires-recent-login') {
      errEl.textContent = 'Por segurança, informe sua senha atual acima (ou saia e entre novamente) para trocar a senha.';
    } else if (err?.code === 'auth/wrong-password' || err?.code === 'auth/invalid-credential') {
      errEl.textContent = 'A senha atual informada está incorreta.';
    } else {
      errEl.textContent = err?.message || 'Não foi possível alterar a senha agora.';
    }
    errEl.hidden = false;
  } finally {
    btn.disabled = false;
  }
}

// ==================== EVENT BINDING ====================
function bindEvents() {
  // Login form
  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    showLoginError('');
    const btn = document.getElementById('loginSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'Entrando...';
    try {
      await signInWithEmailAndPassword(
        auth,
        document.getElementById('loginEmail').value.trim(),
        document.getElementById('loginPassword').value
      );
    } catch (err) {
      showLoginError(translateAuthError(err));
    } finally {
      btn.disabled = false;
      btn.textContent = 'Entrar no painel';
    }
  });

  document.getElementById('btnGoogleLogin').addEventListener('click', async () => {
    showLoginError('');
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (err) {
      showLoginError(translateAuthError(err));
    }
  });

  document.getElementById('btnLogout').addEventListener('click', () => signOut(auth));

  // Password visibility toggle
  document.querySelectorAll('[data-toggle-pwd]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const inp = document.getElementById(btn.dataset.togglePwd);
      const isPwd = inp.type === 'password';
      inp.type = isPwd ? 'text' : 'password';
      btn.textContent = isPwd ? 'Ocultar' : 'Ver';
    });
  });

  // Main tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      state.tab = tab;
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
      document.querySelectorAll('.tab-panel').forEach((p) => {
        p.hidden = p.id !== `tab-${tab}`;
      });
    });
  });

  // Inbox subtabs
  document.querySelectorAll('.subtab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.inboxTab = btn.dataset.inbox;
      document.querySelectorAll('.subtab-btn').forEach((b) => b.classList.toggle('active', b.dataset.inbox === state.inboxTab));
      renderInbox();
    });
  });

  // Filters
  document.getElementById('searchImoveis').addEventListener('input', renderImoveis);
  document.getElementById('filterFinImoveis').addEventListener('change', renderImoveis);
  document.getElementById('searchPosts').addEventListener('input', renderPosts);
  document.getElementById('filterTagPosts').addEventListener('change', renderPosts);

  // Open editors
  document.getElementById('btnNewImovel').addEventListener('click', () => openImovelEditor(null));
  document.getElementById('btnNewPost').addEventListener('click', () => openPostEditor(null, false));
  document.getElementById('btnQuickEventoHoje').addEventListener('click', () => openPostEditor(null, true));

  // Imovel presets & preview
  document.querySelectorAll('.preset-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [cidade, regiao, bairro, lat, lng] = btn.dataset.loc.split('|');
      document.getElementById('imvCidade').value = cidade;
      document.getElementById('imvRegiao').value = regiao;
      document.getElementById('imvBairro').value = bairro;
      document.getElementById('imvLat').value = lat;
      document.getElementById('imvLng').value = lng;
    });
  });
  document.getElementById('imvFotos').addEventListener('input', renderFotosPreview);

  // Post editor dynamic fields
  document.getElementById('postTag').addEventListener('change', toggleEventFieldsVisibility);
  document.getElementById('btnSetTodayDate').addEventListener('click', () => {
    document.getElementById('postDataEvento').value = state.today;
    document.getElementById('postDestaqueHoje').checked = true;
  });

  // Forms
  document.getElementById('imovelForm').addEventListener('submit', handleSaveImovel);
  document.getElementById('postForm').addEventListener('submit', handleSavePost);
  document.getElementById('configForm').addEventListener('submit', handleSaveConfig);
  document.getElementById('newMemberForm').addEventListener('submit', handleCreateMember);
  document.getElementById('myPwdForm').addEventListener('submit', handleChangeMyPassword);

  document.getElementById('btnForgotPwd').addEventListener('click', async () => {
    const email = document.getElementById('loginEmail').value.trim();
    if (!email) {
      showLoginError('Digite seu e-mail acima primeiro para receber o link de redefinição.');
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email);
      showLoginError('');
      showToast(`Link de redefinição enviado para ${email}!`);
    } catch (err) {
      showLoginError(translateAuthError(err));
    }
  });

  // Password generators & strength meter
  document.getElementById('memPassword').value = generateStrongPassword();
  document.getElementById('btnGenMemPwd').addEventListener('click', () => {
    document.getElementById('memPassword').value = generateStrongPassword();
  });
  document.getElementById('btnCopyCreds').addEventListener('click', async () => {
    await navigator.clipboard.writeText(document.getElementById('createdCredsText').textContent);
    showToast('Login e senha copiados!');
  });

  document.getElementById('btnOpenChangeMyPwd').addEventListener('click', () => {
    document.getElementById('myPwdForm').reset();
    document.getElementById('myPwdError').hidden = true;
    const meter = document.getElementById('myPwdStrength');
    meter.textContent = 'Use maiúscula, minúscula, número e símbolo (mín. 10).';
    meter.className = 'pwd-strength';
    openModal('myPwdModal');
  });
  document.getElementById('btnGenMyPwd').addEventListener('click', () => {
    const pwd = generateStrongPassword();
    document.getElementById('myNewPwd').value = pwd;
    document.getElementById('myConfirmPwd').value = pwd;
    document.getElementById('myNewPwd').dispatchEvent(new Event('input'));
  });
  document.getElementById('myNewPwd').addEventListener('input', (e) => {
    const res = evaluatePasswordStrength(e.target.value);
    const meter = document.getElementById('myPwdStrength');
    meter.textContent = res.text;
    meter.className = `pwd-strength ${res.valid ? 'ok' : 'warn'}`;
  });

  // Delegated actions
  document.addEventListener('click', async (e) => {
    const closeId = e.target.closest('[data-close-modal]')?.dataset.closeModal;
    if (closeId) {
      closeModal(closeId);
      return;
    }

    const editImv = e.target.closest('[data-edit-imv]')?.dataset.editImv;
    if (editImv) {
      const item = state.imoveis.find((i) => i.id === editImv);
      if (item) openImovelEditor(item, false);
      return;
    }

    const dupImv = e.target.closest('[data-dup-imv]')?.dataset.dupImv;
    if (dupImv) {
      const item = state.imoveis.find((i) => i.id === dupImv);
      if (item) openImovelEditor(item, true);
      return;
    }

    const toggleImv = e.target.closest('[data-toggle-imv]')?.dataset.toggleImv;
    if (toggleImv) {
      const item = state.imoveis.find((i) => i.id === toggleImv);
      if (!item) return;
      try {
        await adminApi(`/api/admin/imoveis/${encodeURIComponent(item.id)}`, {
          method: 'PUT',
          body: JSON.stringify({ ...item, ativo: item.ativo === false }),
        });
        showToast(item.ativo === false ? 'Imóvel ativado no site!' : 'Imóvel ocultado do site.');
        await loadAllData();
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const delImv = e.target.closest('[data-del-imv]')?.dataset.delImv;
    if (delImv) {
      if (!confirm('Deseja excluir permanentemente este imóvel?')) return;
      try {
        await adminApi(`/api/admin/imoveis/${encodeURIComponent(delImv)}`, { method: 'DELETE' });
        showToast('Imóvel excluído.');
        await loadAllData();
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const editPost = e.target.closest('[data-edit-post]')?.dataset.editPost;
    if (editPost) {
      const post = state.publicacoes.find((p) => p.id === editPost);
      if (post) openPostEditor(post, false);
      return;
    }

    const togglePost = e.target.closest('[data-toggle-post]')?.dataset.togglePost;
    if (togglePost) {
      const post = state.publicacoes.find((p) => p.id === togglePost);
      if (!post) return;
      try {
        await adminApi(`/api/admin/publicacoes/${encodeURIComponent(post.id)}`, {
          method: 'PUT',
          body: JSON.stringify({ ...post, publicado: post.publicado === false }),
        });
        showToast(post.publicado === false ? 'Publicação ativada!' : 'Publicação movida para rascunho.');
        await loadAllData();
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const delPost = e.target.closest('[data-del-post]')?.dataset.delPost;
    if (delPost) {
      if (!confirm('Deseja excluir permanentemente esta publicação?')) return;
      try {
        await adminApi(`/api/admin/publicacoes/${encodeURIComponent(delPost)}`, { method: 'DELETE' });
        showToast('Publicação excluída.');
        await loadAllData();
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const delInbox = e.target.closest('[data-del-inbox]')?.dataset.delInbox;
    if (delInbox) {
      const [col, id] = delInbox.split(':');
      if (!confirm('Excluir este registro?')) return;
      try {
        await adminApi(`/api/admin/inbox/${encodeURIComponent(col)}/${encodeURIComponent(id)}`, { method: 'DELETE' });
        showToast('Registro excluído.');
        await loadAllData();
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const resetEmail = e.target.closest('[data-reset-email]')?.dataset.resetEmail;
    if (resetEmail) {
      try {
        await sendPasswordResetEmail(auth, resetEmail);
        showToast(`Link oficial de redefinição enviado para ${resetEmail}!`);
      } catch (err) {
        showToast(translateAuthError(err));
      }
      return;
    }

    const toggleRoleUid = e.target.closest('[data-toggle-role]')?.dataset.toggleRole;
    if (toggleRoleUid) {
      const m = state.equipe.find((x) => x.uid === toggleRoleUid);
      if (!m) return;
      const novoPapel = m.papel === 'admin' ? 'moderador' : 'admin';
      try {
        await adminApi(`/api/admin/equipe/${encodeURIComponent(m.uid)}`, {
          method: 'PATCH',
          body: JSON.stringify({ papel: novoPapel }),
        });
        showToast(`Perfil de ${m.nome} alterado para ${novoPapel}.`);
        await loadAllData();
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const toggleActiveUid = e.target.closest('[data-toggle-active]')?.dataset.toggleActive;
    if (toggleActiveUid) {
      const m = state.equipe.find((x) => x.uid === toggleActiveUid);
      if (!m) return;
      try {
        await adminApi(`/api/admin/equipe/${encodeURIComponent(m.uid)}`, {
          method: 'PATCH',
          body: JSON.stringify({ ativo: m.ativo === false }),
        });
        showToast(m.ativo === false ? `Acesso de ${m.nome} reativado.` : `Acesso de ${m.nome} desativado.`);
        await loadAllData();
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const delMemberUid = e.target.closest('[data-del-member]')?.dataset.delMember;
    if (delMemberUid) {
      const m = state.equipe.find((x) => x.uid === delMemberUid);
      if (!m || !confirm(`Remover permanentemente o acesso de ${m.nome} (${m.email})?`)) return;
      try {
        await adminApi(`/api/admin/equipe/${encodeURIComponent(m.uid)}`, { method: 'DELETE' });
        showToast('Membro removido da equipe.');
        await loadAllData();
      } catch (err) {
        showToast(err.message);
      }
    }
  });
}

bindEvents();
initFirebase().catch((err) => {
  console.error(err);
  showLoginError('Não foi possível inicializar a autenticação. Recarregue a página.');
});
