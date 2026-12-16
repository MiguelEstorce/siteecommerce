/* ============================================================
   BOMBANET — SCRIPT PRINCIPAL
   ============================================================ */


/* ============================================================
   GOOGLE ANALYTICS
   ============================================================ */

function analyticsEvent(eventName, parameters = {}) {
  if (typeof gtag === "function") {
    gtag("event", eventName, parameters);
  }
}


/* ============================================================
   FUNÇÕES AUXILIARES
   ============================================================ */

/* Nome das lojas (marketplaces) */
const MARKETPLACES = {
  shopee: "Shopee",
  mercado_livre: "Mercado Livre",
  amazon: "Amazon"
};

function getMarketplaceLabel(origin) {
  return MARKETPLACES[origin] || "";
}

function getStoreName(link) {
  try {
    return new URL(link).hostname.replace(/^www\./, "");
  } catch {
    return "Loja não identificada";
  }
}

/* Evita que textos do JSON quebrem o HTML do card */
function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

/* Só aceita links http/https */
function safeLink(link) {
  return /^https?:\/\//i.test(String(link || "")) ? link : "#";
}

/* Normaliza texto (sem acento, minúsculo) para a busca */
function normalizeText(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function formatNumber(number) {
  return Number(number).toLocaleString("pt-BR");
}

/* Converte "R$ 1.299,90" ou "29.90" em número */
function parsePrice(value) {
  if (typeof value === "number") return value;

  const text = String(value || "").replace(/[^\d.,]/g, "");
  if (!text) return NaN;

  if (text.includes(",")) {
    return parseFloat(text.replace(/\./g, "").replace(",", "."));
  }

  const parts = text.split(".");
  if (parts.length > 1 && parts[parts.length - 1].length === 3) {
    return parseFloat(text.replace(/\./g, ""));
  }

  return parseFloat(text);
}


/* ============================================================
   ELEMENTOS E ESTADO
   ============================================================ */

const grid = document.getElementById("productGrid");
const emptyState = document.getElementById("emptyState");
const pagination = document.getElementById("pagination");
const searchInput = document.getElementById("searchInput");
const resultsCount = document.getElementById("resultsCount");
const clearFiltersButton = document.getElementById("clearFilters");
const sortSelect = document.getElementById("sortSelect");

/* Quantidade de produtos por página */
const PRODUCTS_PER_PAGE = 25;

let PRODUCTS = [];
let currentProducts = [];
let currentPage = 1;

let activeCategory = "todos";
let activeMarketplace = "todos";
let activeSort = "relevance";
let productsLoaded = false;


/* ============================================================
   NOMES AMIGÁVEIS DAS CATEGORIAS
   (lidos do próprio menu, para o card mostrar "Feminino · Roupas"
   em vez de "roupas-feminino")
   ============================================================ */

const categoryLabels = {};

function buildCategoryLabels() {
  document.querySelectorAll("#catRow [data-filter]").forEach((button) => {
    const slug = button.dataset.filter;

    if (!slug || slug === "todos" || categoryLabels[slug]) return;

    const menu = button.closest(".category-menu");
    const parent = menu?.querySelector(".category-label")?.textContent.trim() || "";
    let label = button.textContent.trim();

    if (label === "Todos") {
      categoryLabels[slug] = { label: parent, parent: "" };
    } else {
      categoryLabels[slug] = { label, parent };
    }
  });
}

function prettifySlug(slug) {
  const text = String(slug || "").replace(/[-_]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/* separator: " · " nos cards, " › " nos resultados */
function getCategoryLabel(slug, separator = " · ") {
  const item = categoryLabels[slug];

  if (!item) return prettifySlug(slug);
  if (!item.parent || item.parent === item.label) return item.label;

  return `${item.parent}${separator}${item.label}`;
}

function getCategories(product) {
  if (Array.isArray(product.categories)) return product.categories;
  if (product.category) return [product.category];
  return [];
}


/* ============================================================
   CARREGAMENTO DOS PRODUTOS
   ============================================================ */

function mapProduct(produto) {
  const categories = Array.isArray(produto.categorias) ? produto.categorias : [];
  const discount = Number(String(produto.desconto ?? "").replace(/[^\d.]/g, "")) || 0;

  const product = {
    name: produto.nome || "",
    image: produto.imagem || "",
    price: produto.precoComDesconto || "",
    oldPrice: produto.precoSemDesconto || "",
    link: produto.link || "#",
    categories,
    categoryLabel: categories[0] || "",
    tag: discount ? `${discount}% OFF` : "",
    origin: produto.origem || "shopee",

    /* usados na ordenação */
    discountValue: discount,
    priceValue: parsePrice(produto.precoComDesconto)
  };

  /* texto pesquisável, calculado uma única vez */
  product.searchText = normalizeText([
    product.name,
    product.tag,
    getMarketplaceLabel(product.origin),
    categories.join(" "),
    categories.map((slug) => getCategoryLabel(slug)).join(" ")
  ].join(" "));

  return product;
}

async function carregarProdutos() {
  renderSkeleton();

  try {
    const resposta = await fetch("./automacao/produtos.json");

    if (!resposta.ok) {
      throw new Error(`Erro ao carregar produtos.json: ${resposta.status}`);
    }

    const produtosShopee = await resposta.json();

    PRODUCTS = produtosShopee.map(mapProduct);
    productsLoaded = true;

    console.log("Produtos carregados:", PRODUCTS.length);

    document.querySelectorAll("[data-product-count]").forEach((element) => {
      element.textContent = formatNumber(PRODUCTS.length);
    });

    applyFilters();

  } catch (erro) {
    console.error("Erro ao carregar produtos:", erro);

    PRODUCTS = [];
    productsLoaded = true;
    currentProducts = [];

    renderCurrentPage();
    updateResultsInfo();

    emptyState.hidden = false;
    emptyState.textContent =
      "Não foi possível carregar os produtos agora. Atualize a página em alguns instantes.";
  }
}


/* ============================================================
   CARREGANDO (skeleton)
   ============================================================ */

function renderSkeleton(count = 10) {
  grid.setAttribute("aria-busy", "true");

  grid.innerHTML = Array.from({ length: count }, () => `
    <div class="product-card is-skeleton" aria-hidden="true">
      <div class="product-media"></div>
      <div class="product-body">
        <span class="skeleton-line w-40"></span>
        <span class="skeleton-line"></span>
        <span class="skeleton-line w-70"></span>
        <span class="skeleton-line tall"></span>
      </div>
    </div>
  `).join("");

  pagination.style.display = "none";
  emptyState.hidden = true;
  resultsCount.textContent = "Carregando produtos…";
}


/* ============================================================
   CRIAÇÃO DOS CARDS
   ============================================================ */

function createProductCard(p) {
  const categories = getCategories(p);
  const storeLabel = getMarketplaceLabel(p.origin);
  const categoryText = p.categoryLabel ? getCategoryLabel(p.categoryLabel) : "";

  const card = document.createElement("a");

  card.href = safeLink(p.link);
  card.target = "_blank";
  card.rel = "sponsored nofollow noopener";
  card.className = "product-card";

  /* Todas as categorias do produto */
  card.dataset.category = categories.join(" ");

  card.innerHTML = `
    <div class="product-media">
      <img
        src="${escapeHTML(p.image)}"
        alt="${escapeHTML(p.name)}"
        loading="lazy"
        decoding="async"
      >
      ${p.tag ? `<span class="product-tag">${escapeHTML(p.tag)}</span>` : ""}
      ${storeLabel ? `<span class="product-store" data-store="${escapeHTML(p.origin)}">${escapeHTML(storeLabel)}</span>` : ""}
    </div>

    <div class="product-body">
      ${categoryText ? `<span class="product-cat">${escapeHTML(categoryText)}</span>` : ""}

      <h3 class="product-name" title="${escapeHTML(p.name)}">${escapeHTML(p.name)}</h3>

      <div class="product-price-row">
        <span class="product-price">${escapeHTML(p.price)}</span>
        ${p.oldPrice ? `<span class="product-old">${escapeHTML(p.oldPrice)}</span>` : ""}
      </div>

      <span class="product-cta">
        <span class="cta-long">${storeLabel ? `Ver na ${escapeHTML(storeLabel)}` : "Ver oferta"}</span>
        <span class="cta-short">Ver oferta</span>
        <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="M4 10 10 4M5 4h5v5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </span>
    </div>
  `;

  /* Imagem que não carregou */
  const image = card.querySelector("img");
  image.addEventListener("error", () => {
    image.remove();
    card.querySelector(".product-media").classList.add("is-broken");
  });

  /* Google Analytics — clique no produto */
  card.addEventListener("click", () => {
    analyticsEvent("product_click", {
      product_name: p.name,
      product_category: categoryText || categories.join(", "),
      store: getStoreName(p.link),
      product_url: p.link
    });
  });

  return card;
}


/* ============================================================
   PAGINAÇÃO
   (mostra: 1 … 4 5 6 … 50, em vez de todos os números)
   ============================================================ */

function getPageItems(current, total) {
  const pages = [];

  for (let page = 1; page <= total; page++) {
    if (page === 1 || page === total || Math.abs(page - current) <= 1) {
      pages.push(page);
    }
  }

  const items = [];
  let previous = 0;

  pages.forEach((page) => {
    if (previous) {
      if (page - previous === 2) {
        items.push(previous + 1);
      } else if (page - previous > 2) {
        items.push("…");
      }
    }

    items.push(page);
    previous = page;
  });

  return items;
}

function goToPage(page) {
  currentPage = page;
  renderCurrentPage();
  scrollToProducts();
}

function renderPagination() {
  pagination.innerHTML = "";

  const totalPages = Math.ceil(currentProducts.length / PRODUCTS_PER_PAGE);

  /* Só uma página: não mostra paginação */
  if (totalPages <= 1) {
    pagination.style.display = "none";
    return;
  }

  pagination.style.display = "flex";

  /* ANTERIOR */
  const previousButton = document.createElement("button");
  previousButton.type = "button";
  previousButton.className = "pagination-button pagination-prev";
  previousButton.setAttribute("aria-label", "Página anterior");
  previousButton.innerHTML = `← <span class="pagination-text">Anterior</span>`;
  previousButton.disabled = currentPage === 1;
  previousButton.addEventListener("click", () => {
    if (currentPage > 1) goToPage(currentPage - 1);
  });
  pagination.appendChild(previousButton);

  /* NÚMEROS */
  getPageItems(currentPage, totalPages).forEach((item) => {
    if (item === "…") {
      const dots = document.createElement("span");
      dots.className = "pagination-ellipsis";
      dots.setAttribute("aria-hidden", "true");
      dots.textContent = "…";
      pagination.appendChild(dots);
      return;
    }

    const pageButton = document.createElement("button");
    pageButton.type = "button";
    pageButton.className = "pagination-button pagination-number";
    pageButton.textContent = item;
    pageButton.setAttribute("aria-label", `Página ${item}`);

    if (item === currentPage) {
      pageButton.classList.add("is-active");
      pageButton.setAttribute("aria-current", "page");
    }

    pageButton.addEventListener("click", () => goToPage(item));
    pagination.appendChild(pageButton);
  });

  /* PRÓXIMA */
  const nextButton = document.createElement("button");
  nextButton.type = "button";
  nextButton.className = "pagination-button pagination-next";
  nextButton.setAttribute("aria-label", "Próxima página");
  nextButton.innerHTML = `<span class="pagination-text">Próxima</span> →`;
  nextButton.disabled = currentPage === totalPages;
  nextButton.addEventListener("click", () => {
    if (currentPage < totalPages) goToPage(currentPage + 1);
  });
  pagination.appendChild(nextButton);
}


/* ============================================================
   RENDERIZA A PÁGINA ATUAL
   ============================================================ */

function renderCurrentPage() {
  grid.innerHTML = "";
  grid.removeAttribute("aria-busy");

  /* Nenhum produto */
  if (currentProducts.length === 0) {
    emptyState.hidden = false;
    pagination.innerHTML = "";
    pagination.style.display = "none";
    return;
  }

  emptyState.hidden = true;

  const startIndex = (currentPage - 1) * PRODUCTS_PER_PAGE;
  const pageProducts = currentProducts.slice(startIndex, startIndex + PRODUCTS_PER_PAGE);

  const fragment = document.createDocumentFragment();
  pageProducts.forEach((p) => fragment.appendChild(createProductCard(p)));
  grid.appendChild(fragment);

  renderPagination();
}

function renderProducts(list) {
  currentProducts = list;
  renderCurrentPage();
  updateResultsInfo();
}


/* ============================================================
   RESULTADOS (contador + limpar filtros)
   ============================================================ */

function hasActiveFilters() {
  return (
    activeCategory !== "todos" ||
    activeMarketplace !== "todos" ||
    normalizeText(searchInput.value) !== ""
  );
}

function updateResultsInfo() {
  if (!productsLoaded) return;

  const total = currentProducts.length;
  const term = searchInput.value.trim();

  let html = total === 1
    ? "<strong>1</strong> produto"
    : `<strong>${formatNumber(total)}</strong> produtos`;

  if (activeCategory !== "todos") {
    html += ` em <strong>${escapeHTML(getCategoryLabel(activeCategory, " › "))}</strong>`;
  }

  if (activeMarketplace !== "todos") {
    html += ` na <strong>${escapeHTML(getMarketplaceLabel(activeMarketplace))}</strong>`;
  }

  if (term) {
    html += ` para “${escapeHTML(term)}”`;
  }

  resultsCount.innerHTML = html;
  clearFiltersButton.hidden = !hasActiveFilters();
}

function updateEmptyMessage() {
  const term = searchInput.value.trim();

  if (term) {
    emptyState.textContent = `Nenhum produto encontrado para "${term}". Tente outra palavra ou limpe os filtros.`;
  } else {
    emptyState.textContent = "Nenhum produto encontrado nessa categoria ou loja.";
  }
}


/* ============================================================
   ORDENAÇÃO
   ============================================================ */

function sortProducts(list) {
  if (activeSort === "relevance") return list;

  const sorted = [...list];

  /* produtos sem preço válido vão sempre para o final */
  const byPrice = (a, b, direction) => {
    const aValid = Number.isFinite(a.priceValue);
    const bValid = Number.isFinite(b.priceValue);

    if (!aValid && !bValid) return 0;
    if (!aValid) return 1;
    if (!bValid) return -1;

    return direction * (a.priceValue - b.priceValue);
  };

  if (activeSort === "discount") {
    sorted.sort((a, b) => b.discountValue - a.discountValue);
  } else if (activeSort === "price-asc") {
    sorted.sort((a, b) => byPrice(a, b, 1));
  } else if (activeSort === "price-desc") {
    sorted.sort((a, b) => byPrice(a, b, -1));
  }

  return sorted;
}


/* ============================================================
   FILTROS (categoria + loja + busca + ordenação)
   ============================================================ */

function applyFilters() {
  const words = normalizeText(searchInput.value).split(/\s+/).filter(Boolean);

  let filtered = PRODUCTS.filter((p) => {
    const matchesCategory =
      activeCategory === "todos" || p.categories.includes(activeCategory);

    const matchesMarketplace =
      activeMarketplace === "todos" || p.origin === activeMarketplace;

    /* todas as palavras digitadas precisam aparecer */
    const matchesSearch = words.every((word) => p.searchText.includes(word));

    return matchesCategory && matchesMarketplace && matchesSearch;
  });

  filtered = sortProducts(filtered);

  /* Sempre volta para a página 1 quando o filtro muda */
  currentPage = 1;

  updateEmptyMessage();
  renderProducts(filtered);
}

function clearFilters() {
  activeCategory = "todos";
  activeMarketplace = "todos";
  searchInput.value = "";

  document.querySelectorAll(".cat-chip, .subcategory-button").forEach((item) => {
    item.classList.remove("is-active");
  });
  document.querySelectorAll(".category-menu").forEach((menu) => {
    menu.classList.remove("has-active");
  });
  document.querySelector('#catRow .cat-chip[data-filter="todos"]')?.classList.add("is-active");

  document.querySelectorAll("#marketplaceFilter .marketplace-button").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.marketplace === "todos");
  });

  applyFilters();
}

clearFiltersButton.addEventListener("click", () => {
  analyticsEvent("clear_filters");
  clearFilters();
});

/* ---- Ordenação ---- */

sortSelect.addEventListener("change", () => {
  activeSort = sortSelect.value;

  analyticsEvent("sort_change", { sort: activeSort });

  applyFilters();
});

/* ---- Filtro por loja (marketplace) ---- */

const marketplaceFilter = document.getElementById("marketplaceFilter");

if (marketplaceFilter) {
  marketplaceFilter.addEventListener("click", (e) => {
    const button = e.target.closest(".marketplace-button");
    if (!button) return;

    marketplaceFilter.querySelectorAll(".marketplace-button").forEach((item) => {
      item.classList.remove("is-active");
    });

    button.classList.add("is-active");
    activeMarketplace = button.dataset.marketplace;

    analyticsEvent("marketplace_click", { marketplace: activeMarketplace });

    applyFilters();
  });
}


/* ============================================================
   CATEGORIAS
   ============================================================ */

function closeCategoryMenus(except = null) {
  document.querySelectorAll(".category-menu.is-open").forEach((menu) => {
    if (menu === except) return;

    menu.classList.remove("is-open");
    menu.querySelector(".category-toggle")?.setAttribute("aria-expanded", "false");
  });
}

/* Se o menu sair da tela à direita, abre alinhado pela direita */
function positionDropdown(menu) {
  const dropdown = menu.querySelector(".category-dropdown");
  if (!dropdown) return;

  dropdown.classList.remove("align-right");

  if (window.innerWidth > 720) {
    const box = dropdown.getBoundingClientRect();

    if (box.right > window.innerWidth - 12) {
      dropdown.classList.add("align-right");
    }
  }
}

/* Clique em "Todos" ou em uma subcategoria */
document.getElementById("catRow").addEventListener("click", (e) => {
  /* Os botões principais apenas abrem/fecham o submenu */
  if (e.target.closest(".category-toggle")) return;

  const chip = e.target.closest(".cat-chip, .subcategory-button");
  if (!chip) return;

  document.querySelectorAll(".cat-chip, .subcategory-button").forEach((item) => {
    item.classList.remove("is-active");
  });
  document.querySelectorAll(".category-menu").forEach((menu) => {
    menu.classList.remove("has-active");
  });

  chip.classList.add("is-active");

  /* destaca também o botão principal da categoria escolhida */
  chip.closest(".category-menu")?.classList.add("has-active");

  activeCategory = chip.dataset.filter;

  analyticsEvent("category_click", {
    category: chip.dataset.filter,
    category_name: chip.textContent.trim()
  });

  closeCategoryMenus();
  applyFilters();
});

/* Abrir / fechar subcategorias */
document.querySelectorAll(".category-toggle").forEach((button) => {
  button.addEventListener("click", (e) => {
    e.stopPropagation();

    const menu = button.closest(".category-menu");

    closeCategoryMenus(menu);

    const isOpen = menu.classList.toggle("is-open");
    button.setAttribute("aria-expanded", String(isOpen));

    if (isOpen) positionDropdown(menu);
  });
});

/* Fecha ao clicar fora (ou no fundo escuro, no celular) */
document.addEventListener("click", (e) => {
  const insideMenu = e.target.closest(".category-menu");

  if (!insideMenu || e.target.classList.contains("category-menu")) {
    closeCategoryMenus();
  }
});


/* ============================================================
   PESQUISA
   ============================================================ */

searchInput.addEventListener("input", applyFilters);

/* Enter (ou lupa) leva até os resultados */
document.getElementById("searchForm")?.addEventListener("submit", (e) => {
  e.preventDefault();
  searchInput.blur();
  scrollToProducts();
});

/* Google Analytics — pesquisa */
let searchTimer = null;
let lastTrackedSearch = "";

searchInput.addEventListener("input", () => {
  clearTimeout(searchTimer);

  searchTimer = setTimeout(() => {
    const originalTerm = searchInput.value.trim();
    const term = normalizeText(originalTerm);

    if (term.length < 2) return;
    if (term === lastTrackedSearch) return;

    lastTrackedSearch = term;

    analyticsEvent("search", { search_term: originalTerm });
  }, 800);
});


/* ============================================================
   SCROLL PARA PRODUTOS
   ============================================================ */

function scrollToProducts() {
  const productsSection = document.getElementById("produtos");

  if (!productsSection) return;

  productsSection.scrollIntoView({ behavior: "smooth", block: "start" });
}


/* ============================================================
   MENU MOBILE
   ============================================================ */

const menuToggle = document.getElementById("menuToggle");
const mainNav = document.getElementById("mainNav");

function closeMobileMenu() {
  mainNav.classList.remove("is-open");
  menuToggle.setAttribute("aria-expanded", "false");
}

menuToggle.addEventListener("click", () => {
  const isOpen = mainNav.classList.toggle("is-open");
  menuToggle.setAttribute("aria-expanded", String(isOpen));
});

mainNav.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", closeMobileMenu);
});

/* ESC fecha menus abertos */
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeCategoryMenus();
    closeMobileMenu();
  }
});

/* Clique no logo volta ao topo */
const backToTop = document.getElementById("backToTop");

if (backToTop) {
  backToTop.addEventListener("click", (e) => {
    e.preventDefault();
    window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
  });
}


/* ============================================================
   FORMULÁRIOS
   ============================================================

   Os formulários são enviados diretamente
   para o Web3Forms pelo HTML.

   NÃO usar e.preventDefault() aqui.

   ============================================================ */


/* ============================================================
   INICIALIZAÇÃO
   ============================================================ */

buildCategoryLabels();
carregarProdutos();