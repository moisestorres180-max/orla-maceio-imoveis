(() => {
  'use strict';

  const STORAGE_KEYS = {
    favorites: 'orla_maceio_favs_v1',
    compare: 'orla_maceio_compare_v1',
    cookies: 'orla_maceio_cookies_v1',
  };

  const state = {
    config: {
      nomeMarca: 'Orla Maceió',
      slogan: 'Aluguel mensal, venda e lançamentos em Maceió e Alagoas',
      whatsapp: '5582999990000',
      whatsappFormatado: '(82) 99999-0000',
      email: 'contato@orlamaceio.com.br',
      creci: '',
      instagram: '@orlamaceio',
      cidadePadrao: 'Maceió',
    },
    today: '',
    allImoveis: [],
    filteredImoveis: [],
    publicacoes: [],
    view: 'catalog', // 'catalog' | 'detail' | 'guias'
    currentDetail: null,
    currentRelated: [],
    page: 1,
    perPage: 6,
    mapExpanded: false,
    postFilter: 'todos',
    postQuery: '',
    filters: {
      finalidade: 'todos',
      cidade: 'todas',
      regiao: 'todas',
      bairro: 'todos',
      tipo: '',
      estagio: '',
      quartos: 0,
      suites: 0,
      vagas: 0,
      valorMin: 0,
      valorMax: 0,
      areaMin: 0,
      areaMax: 0,
      diferenciais: [],
      q: '',
      ordenar: 'recentes',
    },
    favorites: loadJson(STORAGE_KEYS.favorites, []),
    compare: loadJson(STORAGE_KEYS.compare, []),
    carouselIdx: {},
    lightboxPhotos: [],
    lightboxIndex: 0,
  };

  let catalogMap = null;
  let catalogMarkers = [];
  let detailMap = null;
  let toastTimer = null;

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // ignore storage quota errors
    }
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBRL(value) {
    const num = Number(value || 0);
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
      maximumFractionDigits: 0,
    }).format(num);
  }

  function formatShortPrice(item) {
    const val = Number(item.valor || 0);
    if (item.finalidade === 'aluguel') {
      return val >= 1000 ? `R$ ${(val / 1000).toFixed(1).replace('.0', '')}k/mês` : `R$ ${val}/mês`;
    }
    if (val >= 1000000) return `R$ ${(val / 1000000).toFixed(2).replace(/\.?0+$/, '')}M`;
    if (val >= 1000) return `R$ ${Math.round(val / 1000)}k`;
    return `R$ ${val}`;
  }

  function finalidadeLabel(fin) {
    if (fin === 'aluguel') return 'Aluguel mensal';
    if (fin === 'lancamento') return 'Lançamento';
    return 'Venda';
  }

  function buildWhatsappUrl(message) {
    const digits = String(state.config.whatsapp || '5582999990000').replace(/\D/g, '');
    return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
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

  // ==================== API LOADING ====================
  async function apiJson(url, options) {
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Erro ao comunicar com o servidor.');
    }
    return data;
  }

  async function bootstrap() {
    try {
      const [cfgData, imoveisData, postsData] = await Promise.all([
        apiJson('/api/config'),
        apiJson('/api/imoveis'),
        apiJson('/api/publicacoes'),
      ]);

      if (cfgData.config) {
        state.config = { ...state.config, ...cfgData.config };
        state.today = cfgData.today || '';
        applySiteConfig();
      }
      state.allImoveis = Array.isArray(imoveisData.imoveis) ? imoveisData.imoveis : [];
      state.publicacoes = Array.isArray(postsData.publicacoes) ? postsData.publicacoes : [];

      populateBairrosSelect();
      renderHojeTeaser();
      updateBadges();
      applyFiltersAndRender();
      initCookieBar();
      handleInitialRoute();
    } catch (err) {
      console.error(err);
      document.getElementById('listingsContainer').innerHTML = `
        <div class="empty-state">
          <h3>Não foi possível carregar os imóveis agora</h3>
          <p>${esc(err.message)}</p>
          <button type="button" class="btn-ocean-cta" id="btnRetryLoad">Tentar novamente</button>
        </div>`;
      document.getElementById('btnRetryLoad')?.addEventListener('click', bootstrap);
    }
  }

  function applySiteConfig() {
    const c = state.config;
    document.title = `${c.nomeMarca} — Imóveis em Maceió e Alagoas`;
    document.getElementById('brandName').textContent = c.nomeMarca;
    document.getElementById('footerBrandName').textContent = c.nomeMarca;
    document.getElementById('footerSlogan').textContent = c.slogan;
    const metaParts = [c.creci, c.whatsappFormatado, c.email, c.instagram].filter(Boolean);
    document.getElementById('footerContactMeta').textContent = metaParts.join(' · ');
  }

  function populateBairrosSelect() {
    const select = document.getElementById('filterBairro');
    const current = state.filters.bairro;
    const selectedCidade = state.filters.cidade;
    const bairros = new Set();
    for (const item of state.allImoveis) {
      if (selectedCidade === 'todas' || item.cidade === selectedCidade) {
        if (item.bairro) bairros.add(item.bairro);
      }
    }
    const sorted = Array.from(bairros).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    select.innerHTML = `<option value="todos">Todos os bairros</option>` +
      sorted.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join('');
    if (sorted.includes(current)) {
      select.value = current;
    } else {
      state.filters.bairro = 'todos';
      select.value = 'todos';
    }
  }

  function renderHojeTeaser() {
    const hojePosts = state.publicacoes.filter((p) => p.isHoje);
    const box = document.getElementById('hojeTeaser');
    if (hojePosts.length === 0) {
      box.hidden = true;
      return;
    }
    document.getElementById('hojeTeaserTitle').textContent =
      hojePosts.length === 1
        ? `${hojePosts[0].titulo} (${hojePosts[0].horario || hojePosts[0].bairro})`
        : `${hojePosts.length} eventos em destaque hoje em Maceió — ${hojePosts[0].titulo}`;
    box.hidden = false;
  }

  // ==================== FILTERING & SORTING ====================
  function applyFiltersAndRender(resetPage = true) {
    if (resetPage) state.page = 1;
    const f = state.filters;
    let list = [...state.allImoveis];

    if (f.finalidade && f.finalidade !== 'todos') {
      list = list.filter((i) => i.finalidade === f.finalidade);
    }
    if (f.cidade && f.cidade !== 'todas') {
      list = list.filter((i) => i.cidade === f.cidade);
    }
    if (f.regiao && f.regiao !== 'todas') {
      list = list.filter((i) => i.regiao === f.regiao);
    }
    if (f.bairro && f.bairro !== 'todos') {
      list = list.filter((i) => i.bairro === f.bairro);
    }
    if (f.tipo) {
      list = list.filter((i) => i.tipo === f.tipo);
    }
    if (f.estagio) {
      list = list.filter((i) => i.estagio === f.estagio);
    }
    if (f.quartos > 0) list = list.filter((i) => Number(i.quartos || 0) >= f.quartos);
    if (f.suites > 0) list = list.filter((i) => Number(i.suites || 0) >= f.suites);
    if (f.vagas > 0) list = list.filter((i) => Number(i.vagas || 0) >= f.vagas);
    if (f.valorMin > 0) list = list.filter((i) => Number(i.valor || 0) >= f.valorMin);
    if (f.valorMax > 0) list = list.filter((i) => Number(i.valor || 0) <= f.valorMax);
    if (f.areaMin > 0) list = list.filter((i) => Number(i.area || 0) >= f.areaMin);
    if (f.areaMax > 0) list = list.filter((i) => Number(i.area || 0) <= f.areaMax);

    if (f.diferenciais.length > 0) {
      list = list.filter((i) => {
        const difs = Array.isArray(i.diferenciais) ? i.diferenciais : [];
        return f.diferenciais.every((d) => difs.includes(d));
      });
    }

    if (f.q) {
      const needle = f.q.toLowerCase();
      list = list.filter((i) =>
        [i.codigo, i.titulo, i.bairro, i.cidade, i.regiao, i.tipo, i.estagio]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(needle)
      );
    }

    list.sort((a, b) => {
      if (f.ordenar === 'menor_valor') return Number(a.valor || 0) - Number(b.valor || 0);
      if (f.ordenar === 'maior_valor') return Number(b.valor || 0) - Number(a.valor || 0);
      if (f.ordenar === 'maior_area') return Number(b.area || 0) - Number(a.area || 0);
      if (f.finalidade === 'todos') {
        const aRent = a.finalidade === 'aluguel' ? 1 : 0;
        const bRent = b.finalidade === 'aluguel' ? 1 : 0;
        if (aRent !== bRent) return bRent - aRent;
      }
      if (Boolean(a.destaque) !== Boolean(b.destaque)) return a.destaque ? -1 : 1;
      return String(b.criadoEm || '').localeCompare(String(a.criadoEm || ''));
    });

    state.filteredImoveis = list;
    updateCatalogHeading();
    renderActiveChips();
    renderListings();
    renderCatalogMap();
  }

  function updateCatalogHeading() {
    const f = state.filters;
    const place =
      f.bairro !== 'todos'
        ? f.bairro
        : f.cidade !== 'todas'
          ? f.cidade
          : f.regiao !== 'todas'
            ? f.regiao
            : 'Alagoas';
    const prefix =
      f.finalidade === 'aluguel'
        ? 'Aluguel mensal em '
        : f.finalidade === 'venda'
          ? 'Imóveis à venda em '
          : f.finalidade === 'lancamento'
            ? 'Lançamentos em '
            : 'Imóveis em ';
    document.getElementById('catalogTitle').innerHTML = `${esc(prefix)}<em>${esc(place)}</em>`;
    const total = state.filteredImoveis.length;
    document.getElementById('resultsCount').textContent = `${total} ${total === 1 ? 'imóvel' : 'imóveis'}`;
  }

  function renderActiveChips() {
    const f = state.filters;
    const chips = [];
    if (f.finalidade !== 'todos') chips.push({ key: 'finalidade', label: finalidadeLabel(f.finalidade) });
    if (f.cidade !== 'todas') chips.push({ key: 'cidade', label: f.cidade });
    if (f.regiao !== 'todas') chips.push({ key: 'regiao', label: f.regiao });
    if (f.bairro !== 'todos') chips.push({ key: 'bairro', label: f.bairro });
    if (f.tipo) chips.push({ key: 'tipo', label: f.tipo });
    if (f.estagio) chips.push({ key: 'estagio', label: f.estagio });
    if (f.quartos) chips.push({ key: 'quartos', label: `${f.quartos}+ quartos` });
    if (f.suites) chips.push({ key: 'suites', label: `${f.suites}+ suítes` });
    if (f.vagas) chips.push({ key: 'vagas', label: `${f.vagas}+ vagas` });
    if (f.valorMin) chips.push({ key: 'valorMin', label: `A partir de ${formatBRL(f.valorMin)}` });
    if (f.valorMax) chips.push({ key: 'valorMax', label: `Até ${formatBRL(f.valorMax)}` });
    if (f.areaMin) chips.push({ key: 'areaMin', label: `Mín. ${f.areaMin} m²` });
    if (f.areaMax) chips.push({ key: 'areaMax', label: `Máx. ${f.areaMax} m²` });
    if (f.q) chips.push({ key: 'q', label: `"${f.q}"` });
    f.diferenciais.forEach((d) => chips.push({ key: `dif:${d}`, label: d }));

    const container = document.getElementById('activeChips');
    if (chips.length === 0) {
      container.hidden = true;
      container.innerHTML = '';
      return;
    }
    container.hidden = false;
    container.innerHTML = chips
      .map(
        (c) => `
      <span class="active-chip">
        ${esc(c.label)}
        <button type="button" data-remove-chip="${esc(c.key)}" aria-label="Remover filtro ${esc(c.label)}">&times;</button>
      </span>`
      )
      .join('');
  }

  function renderPropertyCard(item) {
    const photos = Array.isArray(item.fotos) && item.fotos.length ? item.fotos : ['/images/ponta-verde-apt.jpg'];
    const idx = state.carouselIdx[item.id] || 0;
    const safeIdx = ((idx % photos.length) + photos.length) % photos.length;
    const isFav = state.favorites.includes(item.id);
    const isCmp = state.compare.includes(item.id);
    const isRent = item.finalidade === 'aluguel';
    const totalMensal = Number(item.valor || 0) + Number(item.condominio || 0) + Number(item.iptu || 0);

    const extrasHtml = isRent
      ? [
          item.condominio ? `Cond. ${formatBRL(item.condominio)}` : '',
          item.iptu ? `IPTU ${formatBRL(item.iptu)}` : '',
          item.condominio || item.iptu ? `Total ${formatBRL(totalMensal)}` : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : item.condominio
        ? `Condomínio ${formatBRL(item.condominio)}`
        : `Cód. ${esc(item.codigo)}`;

    return `
      <article class="prop-card" data-prop-id="${esc(item.id)}">
        <div class="card-media">
          <img src="${esc(photos[safeIdx])}" alt="${esc(item.titulo)}" loading="lazy" data-open-detail="${esc(item.id)}">
          <div class="card-badges">
            <span class="badge badge-${esc(item.finalidade)}">${esc(finalidadeLabel(item.finalidade))}</span>
            <span class="badge badge-estagio">${esc(item.estagio || 'Disponível')}</span>
          </div>
          <div class="card-top-actions">
            <button type="button" class="circle-icon-btn ${isCmp ? 'active-cmp' : ''}" data-toggle-compare="${esc(item.id)}" title="Comparar imóvel" aria-label="Comparar imóvel">
              <svg viewBox="0 0 20 20" width="15" height="15" fill="none">
                <path d="M4 6h12M12.5 3L16 6l-3.5 3M16 14H4M7.5 11L4 14l3.5 3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </button>
            <button type="button" class="circle-icon-btn ${isFav ? 'active-fav' : ''}" data-toggle-fav="${esc(item.id)}" title="Favoritar imóvel" aria-label="Favoritar imóvel">
              <svg viewBox="0 0 20 20" width="15" height="15" fill="${isFav ? 'currentColor' : 'none'}">
                <path d="M10 17s-6.5-4.1-6.5-9.1A3.7 3.7 0 0 1 10 5.4a3.7 3.7 0 0 1 6.5 2.5C16.5 12.9 10 17 10 17Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
              </svg>
            </button>
          </div>
          ${
            photos.length > 1
              ? `
            <button type="button" class="carousel-btn prev" data-carousel-prev="${esc(item.id)}" aria-label="Foto anterior">&#10094;</button>
            <button type="button" class="carousel-btn next" data-carousel-next="${esc(item.id)}" aria-label="Próxima foto">&#10095;</button>
            <div class="carousel-dots">
              ${photos
                .slice(0, 5)
                .map((_, i) => `<span class="carousel-dot ${i === safeIdx ? 'active' : ''}"></span>`)
                .join('')}
            </div>`
              : ''
          }
        </div>

        <div class="card-body">
          <div class="card-location">
            <svg viewBox="0 0 20 20" width="13" height="13" fill="none" aria-hidden="true">
              <path d="M10 18s5.5-5.2 5.5-9.5a5.5 5.5 0 1 0-11 0C4.5 12.8 10 18 10 18Z" stroke="currentColor" stroke-width="1.7"/>
              <circle cx="10" cy="8.5" r="2" fill="currentColor"/>
            </svg>
            <span>${esc(item.bairro)} · ${esc(item.cidade)}</span>
          </div>

          <h2 class="card-title" data-open-detail="${esc(item.id)}">${esc(item.titulo)}</h2>

          <div class="card-specs">
            ${esc(item.area)} m² · ${esc(item.quartos)} ${Number(item.quartos) === 1 ? 'quarto' : 'quartos'}${
              item.suites ? ` (${esc(item.suites)} ${Number(item.suites) === 1 ? 'suíte' : 'suítes'})` : ''
            } · ${esc(item.vagas || 0)} ${Number(item.vagas) === 1 ? 'vaga' : 'vagas'}
          </div>

          <div class="card-price-block">
            ${item.precoAPartirDe ? '<span class="card-price-prefix">a partir de</span>' : ''}
            <div class="card-price">${formatBRL(item.valor)}${isRent ? ' <span>/mês</span>' : ''}</div>
            <div class="card-extras">${extrasHtml}</div>
          </div>

          <div class="card-actions">
            <button type="button" class="btn-card-view" data-open-detail="${esc(item.id)}">Ver imóvel</button>
            <button type="button" class="btn-card-interest" data-open-interest="${esc(item.id)}">Tenho interesse</button>
          </div>
        </div>
      </article>
    `;
  }

  function renderInlineAlertBanner() {
    return `
      <div class="inline-alert-card">
        <h3>Quer receber <em>novidades</em> assim?</h3>
        <p>Salve esta busca e avisaremos pelo WhatsApp assim que entrar um imóvel com esse perfil em Alagoas.</p>
        <form class="inline-alert-form" id="inlineAlertForm">
          <input type="text" id="inlineAlertNome" placeholder="Seu nome" required maxlength="120">
          <input type="tel" id="inlineAlertWhatsapp" placeholder="Seu WhatsApp (com DDD)" required maxlength="30">
          <button type="submit" class="btn-ocean-cta">Criar alerta</button>
          <label class="inline-alert-consent">
            <input type="checkbox" id="inlineAlertConsent" checked required>
            <span>Quero receber novidades de imóveis compatíveis com esta busca.</span>
          </label>
        </form>
      </div>
    `;
  }

  function renderListings() {
    const container = document.getElementById('listingsContainer');
    const total = state.filteredImoveis.length;
    const totalPages = Math.max(1, Math.ceil(total / state.perPage));
    if (state.page > totalPages) state.page = totalPages;

    const start = (state.page - 1) * state.perPage;
    const slice = state.filteredImoveis.slice(start, start + state.perPage);

    if (slice.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>Nenhum imóvel encontrado com esses filtros</h3>
          <p>Tente ampliar a faixa de valor, escolher outro bairro de Maceió ou limpar os filtros ativos.</p>
          <button type="button" class="btn-coral-cta" id="btnResetEmpty">Limpar filtros</button>
        </div>`;
      document.getElementById('btnResetEmpty')?.addEventListener('click', clearAllFilters);
      document.getElementById('paginationBar').hidden = true;
      return;
    }

    const htmlParts = [];
    slice.forEach((item, index) => {
      htmlParts.push(renderPropertyCard(item));
      if (index === Math.min(3, slice.length - 1)) {
        htmlParts.push(renderInlineAlertBanner());
      }
    });
    container.innerHTML = htmlParts.join('');

    const pagBar = document.getElementById('paginationBar');
    pagBar.hidden = totalPages <= 1;
    document.getElementById('pageInfo').textContent = `${state.page} de ${totalPages}`;
    document.getElementById('btnPrevPage').disabled = state.page <= 1;
    document.getElementById('btnNextPage').disabled = state.page >= totalPages;

    document.getElementById('inlineAlertForm')?.addEventListener('submit', handleInlineAlertSubmit);
  }

  // ==================== INTERACTIVE MAP (LEAFLET) ====================
  function renderCatalogMap() {
    const mapEl = document.getElementById('catalogMap');
    if (!mapEl || typeof L === 'undefined') return;

    if (!catalogMap) {
      catalogMap = L.map(mapEl, { zoomControl: true }).setView([-9.655, -35.715], 12);
      attachBaseTileLayer(catalogMap);
    }

    catalogMarkers.forEach((m) => m.remove());
    catalogMarkers = [];

    const bounds = [];
    for (const item of state.filteredImoveis) {
      if (typeof item.latitude !== 'number' || typeof item.longitude !== 'number') continue;
      const icon = L.divIcon({
        className: 'custom-pin-wrapper',
        html: `<div class="price-pin ${item.finalidade === 'aluguel' ? 'aluguel' : ''}">${esc(formatShortPrice(item))}</div>`,
        iconSize: [0, 0],
      });
      const photo = Array.isArray(item.fotos) && item.fotos[0] ? item.fotos[0] : '/images/ponta-verde-apt.jpg';
      const marker = L.marker([item.latitude, item.longitude], { icon }).addTo(catalogMap);
      marker.bindPopup(`
        <div class="map-popup-card">
          <img src="${esc(photo)}" alt="${esc(item.titulo)}">
          <strong>${formatBRL(item.valor)}${item.finalidade === 'aluguel' ? '/mês' : ''}</strong>
          <p>${esc(item.bairro)} · ${esc(item.cidade)}<br>${esc(item.area)} m² · ${esc(item.quartos)} qts</p>
          <button type="button" class="map-popup-btn" data-open-detail="${esc(item.id)}">Ver imóvel</button>
        </div>
      `);
      catalogMarkers.push(marker);
      bounds.push([item.latitude, item.longitude]);
    }

    if (bounds.length > 0) {
      catalogMap.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
    } else {
      catalogMap.setView([-9.655, -35.715], 12);
    }
    setTimeout(() => catalogMap?.invalidateSize(), 120);
  }

  // ==================== PROPERTY DETAIL VIEW ====================
  async function openPropertyDetail(id, pushUrl = true) {
    try {
      const data = await apiJson(`/api/imoveis/${encodeURIComponent(id)}`);
      state.currentDetail = data.imovel;
      state.currentRelated = data.relacionados || [];
      switchView('detail');
      if (pushUrl) {
        history.pushState({ view: 'detail', id }, '', `/imovel/${encodeURIComponent(id)}`);
      }
      renderDetailView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      showToast(err.message || 'Não foi possível abrir este imóvel.');
    }
  }

  function renderDetailView() {
    const item = state.currentDetail;
    if (!item) return;

    const photos = Array.isArray(item.fotos) && item.fotos.length ? item.fotos : ['/images/ponta-verde-apt.jpg'];
    const sidePhotos = [1, 2, 3, 4].map((i) => photos[i] || photos[i % photos.length]);
    const isFav = state.favorites.includes(item.id);
    const isCmp = state.compare.includes(item.id);
    const isRent = item.finalidade === 'aluguel';
    const totalMensal = Number(item.valor || 0) + Number(item.condominio || 0) + Number(item.iptu || 0);
    const waMsg = `Olá! Vi o imóvel [${item.codigo}] ${item.titulo} (${item.bairro}, ${item.cidade}) no site ${state.config.nomeMarca} e gostaria de mais informações.`;

    const costBreakdownHtml =
      isRent && (item.condominio > 0 || item.iptu > 0)
        ? `
          <div class="cost-breakdown">
            <div class="cost-row"><span>Aluguel mensal</span><strong>${formatBRL(item.valor)}</strong></div>
            ${item.condominio > 0 ? `<div class="cost-row"><span>Condomínio</span><span>${formatBRL(item.condominio)}</span></div>` : ''}
            ${item.iptu > 0 ? `<div class="cost-row"><span>IPTU (mensal)</span><span>${formatBRL(item.iptu)}</span></div>` : ''}
            <div class="cost-row total"><span>Total estimado / mês</span><span>${formatBRL(totalMensal)}</span></div>
          </div>`
        : !isRent && item.condominio > 0
          ? `
          <div class="cost-breakdown">
            <div class="cost-row"><span>Condomínio mensal</span><span>${formatBRL(item.condominio)}</span></div>
            ${item.iptu > 0 ? `<div class="cost-row"><span>IPTU (mensal)</span><span>${formatBRL(item.iptu)}</span></div>` : ''}
          </div>`
          : '';

    const difs = Array.isArray(item.diferenciais) ? item.diferenciais : [];
    const initials = String(state.config.nomeMarca || 'OM')
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');

    document.getElementById('detailContent').innerHTML = `
      <div class="detail-breadcrumb">
        <div>
          Imóveis &rsaquo; ${esc(item.cidade)} &rsaquo; ${esc(item.bairro)} &rsaquo; <strong>Cód. ${esc(item.codigo)}</strong>
        </div>
        <button type="button" class="btn-back-link" id="btnBackToSearch">&larr; Voltar à busca</button>
      </div>

      <div class="detail-mosaic">
        <div class="mosaic-main" data-open-lightbox="0">
          <img src="${esc(photos[0])}" alt="${esc(item.titulo)}">
        </div>
        <div class="mosaic-side">
          ${sidePhotos
            .map(
              (src, i) => `
            <div class="mosaic-tile" data-open-lightbox="${Math.min(i + 1, photos.length - 1)}">
              <img src="${esc(src)}" alt="${esc(item.titulo)} - foto ${i + 2}">
              ${i === 3 ? `<button type="button" class="mosaic-more-btn" data-open-lightbox="0">+ ${photos.length} fotos</button>` : ''}
            </div>`
            )
            .join('')}
        </div>
      </div>

      <div class="detail-grid">
        <div class="detail-main">
          <div class="detail-head-row">
            <div class="card-location">
              <svg viewBox="0 0 20 20" width="14" height="14" fill="none">
                <path d="M10 18s5.5-5.2 5.5-9.5a5.5 5.5 0 1 0-11 0C4.5 12.8 10 18 10 18Z" stroke="currentColor" stroke-width="1.7"/>
                <circle cx="10" cy="8.5" r="2" fill="currentColor"/>
              </svg>
              <span>${esc(item.bairro)} · ${esc(item.cidade)}</span>
            </div>
            <div class="detail-action-pills">
              <button type="button" class="detail-action-pill ${isFav ? 'active' : ''}" id="detailFavBtn" data-toggle-fav="${esc(item.id)}">
                ${isFav ? '&#9829; Salvo' : '&#9825; Salvar'}
              </button>
              <button type="button" class="detail-action-pill" id="detailShareBtn">Compartilhar</button>
              <button type="button" class="detail-action-pill ${isCmp ? 'active' : ''}" id="detailCmpBtn" data-toggle-compare="${esc(item.id)}">
                ${isCmp ? 'Comparando' : 'Comparar'}
              </button>
            </div>
          </div>

          <h1 class="detail-title">${esc(item.titulo)}</h1>

          <div class="metrics-strip">
            <div class="metric-box"><span>Área</span><strong>${esc(item.area)} m²</strong></div>
            <div class="metric-box"><span>Quartos</span><strong>${esc(item.quartos)}</strong></div>
            <div class="metric-box"><span>Suítes</span><strong>${esc(item.suites || 0)}</strong></div>
            <div class="metric-box"><span>Banheiros</span><strong>${esc(item.banheiros || 1)}</strong></div>
            <div class="metric-box"><span>Vagas</span><strong>${esc(item.vagas || 0)}</strong></div>
            <div class="metric-box"><span>Estágio</span><strong>${esc(item.estagio || 'Pronto')}</strong></div>
          </div>

          <section class="detail-section">
            <h2>Sobre o <em>imóvel</em></h2>
            <div class="detail-description clamped" id="detailDescBox">${esc(item.descricao)}${
              item.configuracaoTexto ? `\n\nConfiguração do imóvel:\n${esc(item.configuracaoTexto)}` : ''
            }</div>
            <button type="button" class="btn-back-link" id="btnToggleDesc" style="margin-top:8px">Ver mais</button>
          </section>

          <section class="detail-section">
            <h2>Ficha <em>técnica</em></h2>
            <div class="ficha-grid">
              <div class="ficha-item"><span>Finalidade</span><strong>${esc(finalidadeLabel(item.finalidade))}</strong></div>
              <div class="ficha-item"><span>Tipo</span><strong>${esc(item.tipo)}</strong></div>
              <div class="ficha-item"><span>Área privativa</span><strong>${esc(item.area)} m²</strong></div>
              <div class="ficha-item"><span>Quartos</span><strong>${esc(item.quartos)}</strong></div>
              <div class="ficha-item"><span>Suítes</span><strong>${esc(item.suites || 0)}</strong></div>
              <div class="ficha-item"><span>Banheiros</span><strong>${esc(item.banheiros || 1)}</strong></div>
              <div class="ficha-item"><span>Vagas de garagem</span><strong>${esc(item.vagas || 0)}</strong></div>
              <div class="ficha-item"><span>Estágio</span><strong>${esc(item.estagio || 'Pronto para morar')}</strong></div>
              <div class="ficha-item"><span>Localização</span><strong>${esc(item.bairro)}, ${esc(item.cidade)} - AL</strong></div>
              <div class="ficha-item"><span>Código</span><strong>${esc(item.codigo)}</strong></div>
            </div>
          </section>

          ${
            difs.length
              ? `
            <section class="detail-section">
              <h2>Diferenciais do <em>imóvel</em></h2>
              <div class="dif-grid">
                ${difs.map((d) => `<div class="dif-item"><span class="dif-check">&#10003;</span><span>${esc(d)}</span></div>`).join('')}
              </div>
            </section>`
              : ''
          }

          <section class="detail-section">
            <h2>Localização <em>aproximada</em></h2>
            <div id="detailMapCanvas" class="detail-map-wrap"></div>
            <p class="map-privacy-note">Localização aproximada no bairro ${esc(item.bairro)} para preservar o endereço exato do proprietário.</p>
          </section>

          <section class="detail-section">
            <h2>Anunciado por <em>${esc(state.config.nomeMarca)}</em></h2>
            <div class="publisher-card">
              <div class="publisher-info">
                <div class="publisher-avatar">${esc(initials)}</div>
                <div>
                  <strong>${esc(state.config.nomeMarca)}</strong>
                  <div style="font-size:0.84rem;color:var(--muted)">${esc(state.config.creci || state.config.slogan)}</div>
                </div>
              </div>
              <button type="button" class="btn-outline-sm" id="btnPublisherAll">Ver todos os imóveis</button>
            </div>
          </section>
        </div>

        <!-- SIMPLIFIED STICKY SIDEBAR: ONLY WHATSAPP + TENHO INTERESSE -->
        <aside class="detail-sticky-card">
          <span class="sticky-price-label">${esc(finalidadeLabel(item.finalidade))}</span>
          <div class="sticky-price-value">
            ${item.precoAPartirDe ? '<small style="display:block;font-size:0.8rem">a partir de</small>' : ''}
            ${formatBRL(item.valor)}${isRent ? '<small> /mês</small>' : ''}
          </div>
          ${costBreakdownHtml}
          <a class="btn-whatsapp full-width" href="${buildWhatsappUrl(waMsg)}" target="_blank" rel="noopener noreferrer">
            Falar no WhatsApp
          </a>
          <button type="button" class="btn-coral-cta full-width" data-open-interest="${esc(item.id)}">
            Tenho interesse
          </button>
          <p class="sticky-note">Valores sujeitos a alteração sem aviso prévio. Atendimento sem precisar criar conta.</p>
        </aside>
      </div>

      ${
        state.currentRelated.length
          ? `
        <section class="detail-section">
          <h2>Imóveis <em>parecidos</em></h2>
          <div class="related-grid">
            ${state.currentRelated.map((rel) => renderPropertyCard(rel)).join('')}
          </div>
        </section>`
          : ''
      }
    `;

    document.getElementById('btnBackToSearch')?.addEventListener('click', () => goHomeCatalog());
    document.getElementById('btnPublisherAll')?.addEventListener('click', () => goHomeCatalog());
    document.getElementById('btnToggleDesc')?.addEventListener('click', (e) => {
      const box = document.getElementById('detailDescBox');
      const clamped = box.classList.toggle('clamped');
      e.target.textContent = clamped ? 'Ver mais' : 'Ver menos';
    });
    document.getElementById('detailShareBtn')?.addEventListener('click', async () => {
      const url = window.location.href;
      try {
        if (navigator.share) {
          await navigator.share({ title: item.titulo, url });
        } else {
          await navigator.clipboard.writeText(url);
          showToast('Link do imóvel copiado!');
        }
      } catch {
        showToast('Copie o endereço na barra do navegador.');
      }
    });

    renderDetailMap(item);
  }

  function attachBaseTileLayer(mapInstance) {
    let switched = false;
    const primary = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 19,
        attribution: 'Tiles &copy; Esri',
      }
    );
    primary.on('tileerror', () => {
      if (switched) return;
      switched = true;
      mapInstance.removeLayer(primary);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors',
      }).addTo(mapInstance);
    });
    primary.addTo(mapInstance);
  }

  function renderDetailMap(item) {
    const el = document.getElementById('detailMapCanvas');
    if (!el || typeof L === 'undefined') return;
    if (detailMap) {
      detailMap.remove();
      detailMap = null;
    }
    const lat = typeof item.latitude === 'number' ? item.latitude : -9.6626;
    const lng = typeof item.longitude === 'number' ? item.longitude : -35.7007;
    detailMap = L.map(el, { scrollWheelZoom: false }).setView([lat, lng], 14);
    attachBaseTileLayer(detailMap);
    L.circle([lat, lng], {
      radius: 360,
      color: '#0B6E8C',
      fillColor: '#0B6E8C',
      fillOpacity: 0.16,
      weight: 2,
    }).addTo(detailMap);
    L.circleMarker([lat, lng], {
      radius: 8,
      color: '#ffffff',
      fillColor: '#F25C43',
      fillOpacity: 1,
      weight: 2,
    }).addTo(detailMap);
  }

  // ==================== GUIAS, ARTIGOS E EVENTOS ====================
  function openGuiasView(filter = 'todos', pushUrl = true) {
    state.postFilter = filter;
    switchView('guias');
    if (pushUrl) history.pushState({ view: 'guias', filter }, '', '/guias');
    document.querySelectorAll('.guia-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.postFilter === filter);
    });
    renderPublicacoes();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderPublicacoes() {
    const grid = document.getElementById('guiasGrid');
    let posts = [...state.publicacoes];

    if (state.postFilter === 'hoje') {
      posts = posts.filter((p) => p.isHoje);
    } else if (state.postFilter !== 'todos') {
      posts = posts.filter((p) => p.tag === state.postFilter);
    }

    if (state.postQuery) {
      const q = state.postQuery.toLowerCase();
      posts = posts.filter((p) =>
        [p.titulo, p.resumo, p.bairro, p.cidade, p.local, p.tag]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q)
      );
    }

    if (posts.length === 0) {
      grid.innerHTML = `
        <div class="empty-state">
          <h3>Nenhuma publicação encontrada nessa categoria</h3>
          <p>Novos eventos, guias de bairros e artigos podem ser adicionados diretamente na coleção publicacoes.</p>
          <button type="button" class="btn-ocean-cta" id="btnShowAllPosts">Ver todas as publicações</button>
        </div>`;
      document.getElementById('btnShowAllPosts')?.addEventListener('click', () => openGuiasView('todos', false));
      return;
    }

    grid.innerHTML = posts
      .map(
        (p) => `
      <article class="post-card" data-open-post="${esc(p.id)}">
        <div class="post-cover">
          <img src="${esc(p.capa || '/images/orla-eventos.jpg')}" alt="${esc(p.titulo)}" loading="lazy">
          <div class="post-tags">
            ${p.isHoje ? '<span class="badge badge-aluguel">Hoje em Maceió</span>' : ''}
            <span class="badge badge-venda">${esc(p.tag || 'Guia')}</span>
          </div>
        </div>
        <div class="post-body">
          <div class="post-meta">${esc(p.bairro || 'Maceió')} · ${esc(p.cidade || 'Alagoas')}</div>
          <h3>${esc(p.titulo)}</h3>
          <p>${esc(p.resumo)}</p>
          ${
            p.tag === 'Evento' && (p.horario || p.local)
              ? `<div class="post-event-strip">${esc([p.horario, p.local].filter(Boolean).join(' · '))}</div>`
              : ''
          }
          <span class="btn-link-arrow">Ler completo &rarr;</span>
        </div>
      </article>`
      )
      .join('');
  }

  function openPostReader(id) {
    const post = state.publicacoes.find((p) => p.id === id);
    if (!post) return;
    document.getElementById('postModalBody').innerHTML = `
      <img class="post-reader-cover" src="${esc(post.capa || '/images/orla-eventos.jpg')}" alt="${esc(post.titulo)}">
      <div class="post-reader-content">
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px">
          ${post.isHoje ? '<span class="badge badge-aluguel">Hoje em Maceió</span>' : ''}
          <span class="badge badge-venda">${esc(post.tag || 'Guia')}</span>
          <span style="font-size:0.84rem;color:var(--muted);font-weight:600">${esc(post.bairro || '')} · ${esc(post.cidade || 'Maceió')}</span>
        </div>
        <h2 id="postModalTitle">${esc(post.titulo)}</h2>
        ${
          post.tag === 'Evento' && (post.horario || post.local || post.dataEvento)
            ? `<div class="post-event-strip" style="margin-bottom:16px">
                ${post.dataEvento ? `Data: ${esc(post.dataEvento)} · ` : ''}${esc([post.horario, post.local].filter(Boolean).join(' · '))}
              </div>`
            : ''
        }
        <div class="post-reader-text">${esc(post.conteudo)}</div>
        ${
          post.linkExterno
            ? `<div style="margin-top:18px"><a class="btn-ocean-cta" href="${esc(post.linkExterno)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;text-decoration:none">Mais informações do evento</a></div>`
            : ''
        }
      </div>
    `;
    openModal('postModal');
  }

  // ==================== FAVORITES & COMPARE ====================
  function updateBadges() {
    document.getElementById('favCount').textContent = state.favorites.length;
    document.getElementById('compareCount').textContent = state.compare.length;
    document.getElementById('mobileFavCount').textContent = state.favorites.length;
    document.getElementById('mobileCompareCount').textContent = state.compare.length;
  }

  function toggleFavorite(id) {
    const idx = state.favorites.indexOf(id);
    if (idx >= 0) {
      state.favorites.splice(idx, 1);
      showToast('Removido dos favoritos.');
    } else {
      state.favorites.push(id);
      showToast('Imóvel salvo nos seus favoritos!');
    }
    saveJson(STORAGE_KEYS.favorites, state.favorites);
    updateBadges();
    if (state.view === 'catalog') renderListings();
    if (state.view === 'detail') renderDetailView();
  }

  function toggleCompare(id) {
    const idx = state.compare.indexOf(id);
    if (idx >= 0) {
      state.compare.splice(idx, 1);
      showToast('Removido da comparação.');
    } else {
      if (state.compare.length >= 4) {
        showToast('Você pode comparar até 4 imóveis por vez.');
        return;
      }
      state.compare.push(id);
      showToast('Adicionado para comparar!');
    }
    saveJson(STORAGE_KEYS.compare, state.compare);
    updateBadges();
    if (state.view === 'catalog') renderListings();
    if (state.view === 'detail') renderDetailView();
  }

  function openCompareModal() {
    const items = state.compare
      .map((id) => state.allImoveis.find((i) => i.id === id))
      .filter(Boolean);
    const body = document.getElementById('compareModalBody');
    if (items.length === 0) {
      body.innerHTML = `<p style="color:var(--muted)">Selecione o ícone de comparação nos cards de até 4 imóveis para ver as diferenças lado a lado.</p>`;
    } else {
      body.innerHTML = `
        <table class="compare-table">
          <thead>
            <tr>
              <th>Imóvel</th>
              ${items
                .map(
                  (i) => `
                <td>
                  <img class="compare-thumb" src="${esc(i.fotos?.[0] || '/images/ponta-verde-apt.jpg')}" alt="${esc(i.titulo)}">
                  <strong>${esc(i.bairro)} · ${esc(i.cidade)}</strong>
                  <div style="font-size:0.8rem;color:var(--muted);margin:4px 0 8px">${esc(i.titulo)}</div>
                  <div style="display:flex;gap:6px">
                    <button type="button" class="btn-outline-sm" data-open-detail="${esc(i.id)}" data-close-modal="compareModal">Ver</button>
                    <button type="button" class="btn-outline-sm" data-remove-compare="${esc(i.id)}">Remover</button>
                  </div>
                </td>`
                )
                .join('')}
            </tr>
          </thead>
          <tbody>
            <tr><th>Finalidade</th>${items.map((i) => `<td>${esc(finalidadeLabel(i.finalidade))}</td>`).join('')}</tr>
            <tr><th>Valor</th>${items.map((i) => `<td><strong>${formatBRL(i.valor)}${i.finalidade === 'aluguel' ? '/mês' : ''}</strong></td>`).join('')}</tr>
            <tr><th>Condomínio</th>${items.map((i) => `<td>${i.condominio ? formatBRL(i.condominio) : '—'}</td>`).join('')}</tr>
            <tr><th>Área</th>${items.map((i) => `<td>${esc(i.area)} m²</td>`).join('')}</tr>
            <tr><th>Quartos / Suítes</th>${items.map((i) => `<td>${esc(i.quartos)} qts (${esc(i.suites || 0)} suítes)</td>`).join('')}</tr>
            <tr><th>Vagas</th>${items.map((i) => `<td>${esc(i.vagas || 0)}</td>`).join('')}</tr>
            <tr><th>Diferenciais</th>${items.map((i) => `<td>${esc((i.diferenciais || []).join(', ') || '—')}</td>`).join('')}</tr>
          </tbody>
        </table>`;
    }
    openModal('compareModal');
  }

  function openFavDrawer() {
    const items = state.favorites
      .map((id) => state.allImoveis.find((i) => i.id === id))
      .filter(Boolean);
    const body = document.getElementById('favDrawerBody');
    if (items.length === 0) {
      body.innerHTML = `<p style="color:var(--muted)">Você ainda não favoritou nenhum imóvel. Toque no coração nos cards para salvar seus preferidos.</p>`;
    } else {
      body.innerHTML = items
        .map(
          (i) => `
        <div class="fav-item">
          <img src="${esc(i.fotos?.[0] || '/images/ponta-verde-apt.jpg')}" alt="${esc(i.titulo)}">
          <div>
            <div style="font-size:0.78rem;color:var(--ocean);font-weight:700">${esc(i.bairro)} · ${esc(finalidadeLabel(i.finalidade))}</div>
            <strong style="font-size:0.9rem;display:block;margin:2px 0">${formatBRL(i.valor)}${i.finalidade === 'aluguel' ? '/mês' : ''}</strong>
            <div style="font-size:0.8rem;color:var(--muted);margin-bottom:8px">${esc(i.area)} m² · ${esc(i.quartos)} qts</div>
            <div style="display:flex;gap:6px">
              <button type="button" class="btn-outline-sm" data-open-detail="${esc(i.id)}" data-close-modal="favDrawer">Ver imóvel</button>
              <button type="button" class="btn-outline-sm" data-remove-fav="${esc(i.id)}">Remover</button>
            </div>
          </div>
        </div>`
        )
        .join('');
    }
    openModal('favDrawer');
  }

  // ==================== MODALS & FORMS (FIRESTORE WRITES) ====================
  function openModal(id) {
    document.getElementById(id).hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeModal(id) {
    document.getElementById(id).hidden = true;
    const anyOpen = Array.from(document.querySelectorAll('.modal-backdrop, .lightbox-backdrop')).some(
      (el) => !el.hidden
    );
    if (!anyOpen) document.body.style.overflow = '';
  }

  function openLeadModal(imovel = null) {
    const form = document.getElementById('leadForm');
    form.reset();
    form.hidden = false;
    document.getElementById('leadSuccess').hidden = true;
    document.getElementById('leadError').hidden = true;

    const pill = document.getElementById('leadPropertyPill');
    if (imovel) {
      document.getElementById('leadModalEyebrow').textContent = 'Interesse no imóvel';
      document.getElementById('leadModalTitle').textContent = 'Tenho interesse';
      document.getElementById('leadOrigem').value = 'tenho_interesse';
      document.getElementById('leadImovelId').value = imovel.id;
      document.getElementById('leadImovelCodigo').value = imovel.codigo || '';
      document.getElementById('leadImovelTitulo').value = imovel.titulo || '';
      pill.textContent = `[${imovel.codigo}] ${imovel.bairro} — ${formatBRL(imovel.valor)}${imovel.finalidade === 'aluguel' ? '/mês' : ''}`;
      pill.hidden = false;
    } else {
      document.getElementById('leadModalEyebrow').textContent = 'Atendimento em Maceió e Alagoas';
      document.getElementById('leadModalTitle').textContent = 'Fale com a gente';
      document.getElementById('leadOrigem').value = 'fale_conosco';
      document.getElementById('leadImovelId').value = '';
      document.getElementById('leadImovelCodigo').value = '';
      document.getElementById('leadImovelTitulo').value = '';
      pill.hidden = true;
    }
    openModal('leadModal');
  }

  function openAnunciarModal() {
    const form = document.getElementById('anunciarForm');
    form.reset();
    form.hidden = false;
    document.getElementById('anunCidade').value = 'Maceió';
    document.getElementById('anunSuccess').hidden = true;
    document.getElementById('anunError').hidden = true;
    openModal('anunciarModal');
  }

  function openSalvarBuscaModal() {
    document.getElementById('alertaModalForm').reset();
    document.getElementById('alertaModalError').hidden = true;
    const f = state.filters;
    const resumo = [
      f.finalidade !== 'todos' ? finalidadeLabel(f.finalidade) : 'Todas as modalidades',
      f.cidade !== 'todas' ? f.cidade : 'Alagoas',
      f.bairro !== 'todos' ? f.bairro : '',
      f.tipo || '',
      f.quartos ? `${f.quartos}+ quartos` : '',
      f.valorMax ? `até ${formatBRL(f.valorMax)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    document.getElementById('alertaFiltersSummary').textContent = `Busca ativa: ${resumo}`;
    openModal('alertaModal');
  }

  async function handleLeadSubmit(e) {
    e.preventDefault();
    const errEl = document.getElementById('leadError');
    const btn = document.getElementById('leadSubmitBtn');
    errEl.hidden = true;
    btn.disabled = true;
    btn.textContent = 'Enviando...';

    try {
      const payload = {
        nome: document.getElementById('leadNome').value,
        whatsapp: document.getElementById('leadWhatsapp').value,
        email: document.getElementById('leadEmail').value,
        mensagem: document.getElementById('leadMensagem').value,
        origem: document.getElementById('leadOrigem').value,
        imovelId: document.getElementById('leadImovelId').value,
        imovelCodigo: document.getElementById('leadImovelCodigo').value,
        imovelTitulo: document.getElementById('leadImovelTitulo').value,
      };
      const result = await apiJson('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      document.getElementById('leadForm').hidden = true;
      document.getElementById('leadWhatsappLink').href = result.whatsappUrl;
      document.getElementById('leadSuccess').hidden = false;
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Enviar interesse';
    }
  }

  async function handleAnunciarSubmit(e) {
    e.preventDefault();
    const errEl = document.getElementById('anunError');
    const btn = document.getElementById('anunSubmitBtn');
    errEl.hidden = true;
    btn.disabled = true;
    btn.textContent = 'Enviando...';

    try {
      const payload = {
        nome: document.getElementById('anunNome').value,
        whatsapp: document.getElementById('anunWhatsapp').value,
        finalidade: document.getElementById('anunFinalidade').value,
        tipo: document.getElementById('anunTipo').value,
        cidade: document.getElementById('anunCidade').value,
        bairro: document.getElementById('anunBairro').value,
        valorPretendido: Number(document.getElementById('anunValor').value || 0),
        quartos: Number(document.getElementById('anunQuartos').value || 0),
        area: Number(document.getElementById('anunArea').value || 0),
        descricao: document.getElementById('anunDescricao').value,
      };
      const result = await apiJson('/api/anuncios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      document.getElementById('anunciarForm').hidden = true;
      document.getElementById('anunWhatsappLink').href = result.whatsappUrl;
      document.getElementById('anunSuccess').hidden = false;
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Enviar imóvel para avaliação';
    }
  }

  async function saveAlertRequest(nome, whatsapp, aceitaNovidades) {
    return apiJson('/api/alertas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nome,
        whatsapp,
        aceitaNovidades,
        filtros: {
          finalidade: state.filters.finalidade,
          cidade: state.filters.cidade,
          bairro: state.filters.bairro,
          tipo: state.filters.tipo,
          estagio: state.filters.estagio,
          quartos: state.filters.quartos,
          valorMin: state.filters.valorMin,
          valorMax: state.filters.valorMax,
          termo: state.filters.q,
        },
      }),
    });
  }

  async function handleInlineAlertSubmit(e) {
    e.preventDefault();
    try {
      await saveAlertRequest(
        document.getElementById('inlineAlertNome').value,
        document.getElementById('inlineAlertWhatsapp').value,
        document.getElementById('inlineAlertConsent').checked
      );
      e.target.reset();
      showToast('Alerta criado! Avisaremos quando surgirem novidades.');
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleModalAlertSubmit(e) {
    e.preventDefault();
    const errEl = document.getElementById('alertaModalError');
    errEl.hidden = true;
    try {
      await saveAlertRequest(
        document.getElementById('alertaModalNome').value,
        document.getElementById('alertaModalWhatsapp').value,
        document.getElementById('alertaModalConsent').checked
      );
      closeModal('alertaModal');
      showToast('Busca salva! Você receberá alertas no WhatsApp.');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.hidden = false;
    }
  }

  // ==================== LIGHTBOX ====================
  function openLightbox(index) {
    const item = state.currentDetail;
    if (!item) return;
    state.lightboxPhotos = Array.isArray(item.fotos) && item.fotos.length ? item.fotos : ['/images/ponta-verde-apt.jpg'];
    state.lightboxIndex = index || 0;
    updateLightbox();
    openModal('lightboxModal');
  }

  function updateLightbox() {
    const len = state.lightboxPhotos.length;
    state.lightboxIndex = ((state.lightboxIndex % len) + len) % len;
    document.getElementById('lightboxImg').src = state.lightboxPhotos[state.lightboxIndex];
    document.getElementById('lightboxCounter').textContent = `${state.lightboxIndex + 1} / ${len}`;
  }

  // ==================== VIEW NAVIGATION ====================
  function switchView(target) {
    state.view = target;
    document.getElementById('catalogView').hidden = target !== 'catalog';
    document.getElementById('detailView').hidden = target !== 'detail';
    document.getElementById('guiasView').hidden = target !== 'guias';

    document.querySelectorAll('.header-nav .nav-link').forEach((btn) => btn.classList.remove('active'));
    if (target === 'guias') {
      document.getElementById('navGuias').classList.add('active');
    } else if (state.filters.finalidade === 'aluguel') {
      document.getElementById('navAluguel').classList.add('active');
    } else {
      document.getElementById('navBuscarImoveis').classList.add('active');
    }

    if (target === 'catalog') {
      setTimeout(() => catalogMap?.invalidateSize(), 120);
    }
  }

  function goHomeCatalog(finalidade = null, pushUrl = true) {
    if (finalidade) {
      state.filters.finalidade = finalidade;
      syncFilterControlsUI();
      applyFiltersAndRender();
    }
    switchView('catalog');
    if (pushUrl) history.pushState({ view: 'catalog' }, '', '/');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function clearAllFilters() {
    state.filters = {
      finalidade: 'todos',
      cidade: 'todas',
      regiao: 'todas',
      bairro: 'todos',
      tipo: '',
      estagio: '',
      quartos: 0,
      suites: 0,
      vagas: 0,
      valorMin: 0,
      valorMax: 0,
      areaMin: 0,
      areaMax: 0,
      diferenciais: [],
      q: '',
      ordenar: 'recentes',
    };
    populateBairrosSelect();
    syncFilterControlsUI();
    applyFiltersAndRender();
  }

  function syncFilterControlsUI() {
    const f = state.filters;
    document.getElementById('globalSearchInput').value = f.q;
    document.getElementById('filterCidade').value = f.cidade;
    document.getElementById('filterBairro').value = f.bairro;
    document.getElementById('filterValorMin').value = f.valorMin || '';
    document.getElementById('filterValorMax').value = f.valorMax || '';
    document.getElementById('filterAreaMin').value = f.areaMin || '';
    document.getElementById('filterAreaMax').value = f.areaMax || '';
    document.getElementById('sortSelect').value = f.ordenar;

    document.querySelectorAll('.fin-tab').forEach((btn) => {
      const active = btn.dataset.finalidade === f.finalidade;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('#filterTipoGroup .filter-pill').forEach((b) =>
      b.classList.toggle('active', b.dataset.tipo === f.tipo)
    );
    document.querySelectorAll('#filterEstagioGroup .filter-pill').forEach((b) =>
      b.classList.toggle('active', b.dataset.estagio === f.estagio)
    );
    document.querySelectorAll('#filterQuartosGroup .filter-pill').forEach((b) =>
      b.classList.toggle('active', Number(b.dataset.quartos) === f.quartos)
    );
    document.querySelectorAll('#filterSuitesGroup .filter-pill').forEach((b) =>
      b.classList.toggle('active', Number(b.dataset.suites) === f.suites)
    );
    document.querySelectorAll('#filterVagasGroup .filter-pill').forEach((b) =>
      b.classList.toggle('active', Number(b.dataset.vagas) === f.vagas)
    );
    document.querySelectorAll('#filterDiferenciaisGroup .filter-pill').forEach((b) =>
      b.classList.toggle('active', f.diferenciais.includes(b.dataset.dif))
    );
  }

  function initCookieBar() {
    if (!localStorage.getItem(STORAGE_KEYS.cookies)) {
      document.getElementById('cookieBar').hidden = false;
    }
  }

  function handleInitialRoute() {
    const p = window.location.pathname;
    if (p.startsWith('/imovel/')) {
      const id = decodeURIComponent(p.replace('/imovel/', '').split('/')[0]);
      if (id) openPropertyDetail(id, false);
    } else if (p.startsWith('/guias')) {
      openGuiasView('todos', false);
    }
  }

  // ==================== EVENT LISTENERS ====================
  function bindEvents() {
    document.getElementById('brandHomeBtn').addEventListener('click', () => goHomeCatalog('todos'));
    document.getElementById('navBuscarImoveis').addEventListener('click', () => goHomeCatalog('todos'));
    document.getElementById('navAluguel').addEventListener('click', () => goHomeCatalog('aluguel'));
    document.getElementById('navGuias').addEventListener('click', () => openGuiasView('todos'));
    document.getElementById('navAnunciar').addEventListener('click', openAnunciarModal);
    document.getElementById('navComparar').addEventListener('click', openCompareModal);
    document.getElementById('navFavoritos').addEventListener('click', openFavDrawer);
    document.getElementById('navFaleConosco').addEventListener('click', () => openLeadModal(null));
    document.getElementById('btnAbrirHojeMaceio').addEventListener('click', () => openGuiasView('hoje'));
    document.getElementById('btnGuiasVoltar').addEventListener('click', () => goHomeCatalog());

    // Mobile drawer
    const mobileDrawer = document.getElementById('mobileNavDrawer');
    document.getElementById('mobileMenuBtn').addEventListener('click', (e) => {
      const isHidden = mobileDrawer.hidden;
      mobileDrawer.hidden = !isHidden;
      e.currentTarget.setAttribute('aria-expanded', String(isHidden));
    });
    mobileDrawer.addEventListener('click', (e) => {
      const nav = e.target.closest('[data-mobile-nav]')?.dataset.mobileNav;
      if (!nav) return;
      mobileDrawer.hidden = true;
      if (nav === 'catalog') goHomeCatalog('todos');
      if (nav === 'aluguel') goHomeCatalog('aluguel');
      if (nav === 'guias') openGuiasView('todos');
      if (nav === 'anunciar') openAnunciarModal();
    });
    document.getElementById('mobileCompareBtn').addEventListener('click', () => {
      mobileDrawer.hidden = true;
      openCompareModal();
    });
    document.getElementById('mobileFavBtn').addEventListener('click', () => {
      mobileDrawer.hidden = true;
      openFavDrawer();
    });
    document.getElementById('mobileFaleBtn').addEventListener('click', () => {
      mobileDrawer.hidden = true;
      openLeadModal(null);
    });

    // Global search
    document.getElementById('headerSearchForm').addEventListener('submit', (e) => {
      e.preventDefault();
      state.filters.q = document.getElementById('globalSearchInput').value.trim();
      switchView('catalog');
      applyFiltersAndRender();
    });
    document.getElementById('globalSearchInput').addEventListener('input', (e) => {
      state.filters.q = e.target.value.trim();
      if (state.view === 'catalog') applyFiltersAndRender();
    });

    // Finalidade tabs
    document.querySelectorAll('.fin-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filters.finalidade = btn.dataset.finalidade;
        syncFilterControlsUI();
        applyFiltersAndRender();
      });
    });

    // Toolbar
    document.getElementById('btnSalvarBusca').addEventListener('click', openSalvarBuscaModal);
    document.getElementById('sortSelect').addEventListener('change', (e) => {
      state.filters.ordenar = e.target.value;
      applyFiltersAndRender(false);
    });

    const layout = document.getElementById('catalogLayout');
    function setMapMode(expanded) {
      state.mapExpanded = expanded;
      layout.classList.toggle('map-expanded', expanded);
      document.getElementById('viewSplitBtn').classList.toggle('active', !expanded);
      document.getElementById('viewMapBtn').classList.toggle('active', expanded);
      setTimeout(() => catalogMap?.invalidateSize(), 150);
    }
    document.getElementById('viewSplitBtn').addEventListener('click', () => setMapMode(false));
    document.getElementById('viewMapBtn').addEventListener('click', () => setMapMode(true));
    document.getElementById('btnExpandMap').addEventListener('click', () => setMapMode(!state.mapExpanded));

    // Mobile filter drawer
    const sidebar = document.getElementById('filtersSidebar');
    document.getElementById('mobileFilterToggle').addEventListener('click', () => sidebar.classList.add('open-mobile'));
    document.getElementById('closeMobileFilters').addEventListener('click', () => sidebar.classList.remove('open-mobile'));

    // Sidebar filters
    document.getElementById('filterCidade').addEventListener('change', (e) => {
      state.filters.cidade = e.target.value;
      state.filters.regiao = 'todas';
      populateBairrosSelect();
      applyFiltersAndRender();
    });
    document.getElementById('filterBairro').addEventListener('change', (e) => {
      state.filters.bairro = e.target.value;
      applyFiltersAndRender();
    });

    document.getElementById('filterTipoGroup').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tipo]');
      if (!btn) return;
      state.filters.tipo = state.filters.tipo === btn.dataset.tipo ? '' : btn.dataset.tipo;
      syncFilterControlsUI();
      applyFiltersAndRender();
    });
    document.getElementById('filterEstagioGroup').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-estagio]');
      if (!btn) return;
      state.filters.estagio = state.filters.estagio === btn.dataset.estagio ? '' : btn.dataset.estagio;
      syncFilterControlsUI();
      applyFiltersAndRender();
    });
    document.getElementById('filterQuartosGroup').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-quartos]');
      if (!btn) return;
      const val = Number(btn.dataset.quartos);
      state.filters.quartos = state.filters.quartos === val ? 0 : val;
      syncFilterControlsUI();
      applyFiltersAndRender();
    });
    document.getElementById('filterSuitesGroup').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-suites]');
      if (!btn) return;
      const val = Number(btn.dataset.suites);
      state.filters.suites = state.filters.suites === val ? 0 : val;
      syncFilterControlsUI();
      applyFiltersAndRender();
    });
    document.getElementById('filterVagasGroup').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-vagas]');
      if (!btn) return;
      const val = Number(btn.dataset.vagas);
      state.filters.vagas = state.filters.vagas === val ? 0 : val;
      syncFilterControlsUI();
      applyFiltersAndRender();
    });
    document.getElementById('filterDiferenciaisGroup').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-dif]');
      if (!btn) return;
      const d = btn.dataset.dif;
      const idx = state.filters.diferenciais.indexOf(d);
      if (idx >= 0) state.filters.diferenciais.splice(idx, 1);
      else state.filters.diferenciais.push(d);
      syncFilterControlsUI();
      applyFiltersAndRender();
    });

    ['filterValorMin', 'filterValorMax', 'filterAreaMin', 'filterAreaMax'].forEach((id) => {
      document.getElementById(id).addEventListener('input', () => {
        state.filters.valorMin = Number(document.getElementById('filterValorMin').value || 0);
        state.filters.valorMax = Number(document.getElementById('filterValorMax').value || 0);
        state.filters.areaMin = Number(document.getElementById('filterAreaMin').value || 0);
        state.filters.areaMax = Number(document.getElementById('filterAreaMax').value || 0);
        applyFiltersAndRender();
      });
    });

    document.getElementById('btnClearFilters').addEventListener('click', clearAllFilters);

    // Pagination
    document.getElementById('btnPrevPage').addEventListener('click', () => {
      if (state.page > 1) {
        state.page -= 1;
        renderListings();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    });
    document.getElementById('btnNextPage').addEventListener('click', () => {
      state.page += 1;
      renderListings();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // Guias filters
    document.querySelectorAll('.guia-tab').forEach((btn) => {
      btn.addEventListener('click', () => openGuiasView(btn.dataset.postFilter, false));
    });
    document.getElementById('guiasSearchInput').addEventListener('input', (e) => {
      state.postQuery = e.target.value.trim();
      renderPublicacoes();
    });

    // Footer links
    document.getElementById('footerAnunciarBtn').addEventListener('click', openAnunciarModal);
    document.getElementById('footerFaleBtn').addEventListener('click', () => openLeadModal(null));

    // Cookies
    document.getElementById('btnCookieAccept').addEventListener('click', () => {
      localStorage.setItem(STORAGE_KEYS.cookies, 'accepted');
      document.getElementById('cookieBar').hidden = true;
    });
    document.getElementById('btnCookieDecline').addEventListener('click', () => {
      localStorage.setItem(STORAGE_KEYS.cookies, 'declined');
      document.getElementById('cookieBar').hidden = true;
    });

    // Forms
    document.getElementById('leadForm').addEventListener('submit', handleLeadSubmit);
    document.getElementById('anunciarForm').addEventListener('submit', handleAnunciarSubmit);
    document.getElementById('alertaModalForm').addEventListener('submit', handleModalAlertSubmit);

    // Lightbox controls
    document.getElementById('lightboxClose').addEventListener('click', () => closeModal('lightboxModal'));
    document.getElementById('lightboxPrev').addEventListener('click', () => {
      state.lightboxIndex -= 1;
      updateLightbox();
    });
    document.getElementById('lightboxNext').addEventListener('click', () => {
      state.lightboxIndex += 1;
      updateLightbox();
    });

    // Global delegated clicks (cards, popups, modals, quick filters)
    document.addEventListener('click', (e) => {
      const closeId = e.target.closest('[data-close-modal]')?.dataset.closeModal;
      if (closeId) closeModal(closeId);

      if (e.target.classList.contains('modal-backdrop') && e.target.id) {
        closeModal(e.target.id);
        return;
      }

      const detailId = e.target.closest('[data-open-detail]')?.dataset.openDetail;
      if (detailId) {
        openPropertyDetail(detailId);
        return;
      }

      const interestId = e.target.closest('[data-open-interest]')?.dataset.openInterest;
      if (interestId) {
        const item =
          state.allImoveis.find((i) => i.id === interestId) ||
          (state.currentDetail?.id === interestId ? state.currentDetail : null);
        openLeadModal(item);
        return;
      }

      const favId = e.target.closest('[data-toggle-fav]')?.dataset.toggleFav;
      if (favId) {
        toggleFavorite(favId);
        return;
      }

      const cmpId = e.target.closest('[data-toggle-compare]')?.dataset.toggleCompare;
      if (cmpId) {
        toggleCompare(cmpId);
        return;
      }

      const rmFav = e.target.closest('[data-remove-fav]')?.dataset.removeFav;
      if (rmFav) {
        toggleFavorite(rmFav);
        openFavDrawer();
        return;
      }

      const rmCmp = e.target.closest('[data-remove-compare]')?.dataset.removeCompare;
      if (rmCmp) {
        toggleCompare(rmCmp);
        openCompareModal();
        return;
      }

      const prevCar = e.target.closest('[data-carousel-prev]')?.dataset.carouselPrev;
      if (prevCar) {
        state.carouselIdx[prevCar] = (state.carouselIdx[prevCar] || 0) - 1;
        renderListings();
        return;
      }

      const nextCar = e.target.closest('[data-carousel-next]')?.dataset.carouselNext;
      if (nextCar) {
        state.carouselIdx[nextCar] = (state.carouselIdx[nextCar] || 0) + 1;
        renderListings();
        return;
      }

      const lbIdx = e.target.closest('[data-open-lightbox]')?.dataset.openLightbox;
      if (lbIdx !== undefined) {
        openLightbox(Number(lbIdx));
        return;
      }

      const postId = e.target.closest('[data-open-post]')?.dataset.openPost;
      if (postId) {
        openPostReader(postId);
        return;
      }

      const chipKey = e.target.closest('[data-remove-chip]')?.dataset.removeChip;
      if (chipKey) {
        if (chipKey.startsWith('dif:')) {
          state.filters.diferenciais = state.filters.diferenciais.filter((d) => d !== chipKey.slice(4));
        } else if (chipKey === 'finalidade') state.filters.finalidade = 'todos';
        else if (chipKey === 'cidade') {
          state.filters.cidade = 'todas';
          populateBairrosSelect();
        } else if (chipKey === 'regiao') state.filters.regiao = 'todas';
        else if (chipKey === 'bairro') state.filters.bairro = 'todos';
        else if (['quartos', 'suites', 'vagas', 'valorMin', 'valorMax', 'areaMin', 'areaMax'].includes(chipKey)) {
          state.filters[chipKey] = 0;
        } else {
          state.filters[chipKey] = '';
        }
        syncFilterControlsUI();
        applyFiltersAndRender();
        return;
      }

      const quickFilter = e.target.closest('[data-quick-filter]')?.dataset.quickFilter;
      if (quickFilter) {
        const [k, v] = quickFilter.split(':');
        clearAllFilters();
        if (k === 'finalidade') state.filters.finalidade = v;
        if (k === 'estagio') state.filters.estagio = v;
        if (k === 'regiao') state.filters.regiao = v;
        if (k === 'bairro') state.filters.bairro = v;
        syncFilterControlsUI();
        applyFiltersAndRender();
        switchView('catalog');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      const openGuiasFilter = e.target.closest('[data-open-guias]')?.dataset.openGuias;
      if (openGuiasFilter) {
        openGuiasView(openGuiasFilter);
      }
    });

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop, .lightbox-backdrop').forEach((el) => {
          if (!el.hidden) closeModal(el.id);
        });
      }
      if (!document.getElementById('lightboxModal').hidden) {
        if (e.key === 'ArrowLeft') {
          state.lightboxIndex -= 1;
          updateLightbox();
        }
        if (e.key === 'ArrowRight') {
          state.lightboxIndex += 1;
          updateLightbox();
        }
      }
    });

    window.addEventListener('popstate', () => {
      const p = window.location.pathname;
      if (p.startsWith('/imovel/')) {
        const id = decodeURIComponent(p.replace('/imovel/', '').split('/')[0]);
        if (id) openPropertyDetail(id, false);
      } else if (p.startsWith('/guias')) {
        openGuiasView('todos', false);
      } else {
        switchView('catalog');
      }
    });
  }

  bindEvents();
  bootstrap();
})();
