/**
 * STICKIFY 21 - Storefront Controller
 * Minimalist Sticker & Bookmark Studio
 * WhatsApp: 01043546503 (201043546503)
 */

import { CONFIG } from './src/config/config.js';
import { escapeHtml, sanitizeUrl, sanitizeSvg } from './src/utils/escape.js';
import { getProductPriceForSize, generateCartLineKey, publicCatalogProducts } from './src/domain/pricing.js';
import { storage } from './src/data/storage.js';
import { generateIdempotencyKey } from './src/utils/ids.js';
import { createCommerce } from './src/storefront/commerceFlow.js';
import { openOverlay, closeOverlay } from './src/core/overlay.js';
import { galleryPhotos, publicRoute, renderPublicContent, supportNumber } from './src/storefront/publicContent.js';
import { applyDefaultTheme } from './src/core/theme.js';
import { checkProductStock } from './src/domain/inventory.js';
import { analytics } from './src/utils/analytics.js';
import { initI18n, getLanguage, setLanguage, t, formatCurrency, applyI18nToDom, translateTag, translateGovernorate } from './src/i18n/index.js';
import { stripEmoji } from './src/utils/emoji.js';
import { getIcon } from './src/utils/icons.js';
import { FEATURED_SKUS, catalogHref, filterCatalog, finishesFor, hasCatalogPrice, parseCatalogRoute, sizesFor, startingPrice, storefrontCollections } from './src/storefront/catalog.js';
import { artwork, card, catalogMoney, productName } from './src/storefront/cards.js';
import { createBundleStudio } from './src/storefront/bundleStudio.js';
import { createPrintStudio } from './src/storefront/printStudio.js';
import { createPreviewStudio, showSizeGuide } from './src/storefront/previewStudio.js';
import { cutLabel, paymentLabel } from './src/storefront/studioUi.js';

// Safe JSON parser with fallback and corrupted snapshot
function safeJsonParse(jsonString, fallback, storageKey = 'unknown') {
  if (!jsonString) return fallback;
  try {
    const parsed = JSON.parse(jsonString);
    if (Array.isArray(fallback)) {
      return Array.isArray(parsed) ? parsed : fallback;
    }
    return parsed;
  } catch (err) {
    console.error(`[STICKIFY 21] Error parsing JSON for key "${storageKey}":`, err);
    try {
      localStorage.setItem(`${storageKey}_corrupt_${Date.now()}`, jsonString);
    } catch (saveErr) {}
    return fallback;
  }
}

// App State

// Global exposures for Phase C
if (typeof window !== 'undefined') {
  window.stripEmoji = stripEmoji;
  window.t = t;
  window.formatCurrency = formatCurrency;
  window.getLanguage = getLanguage;
  window.__openedUrls = window.__openedUrls || [];
}

const state = {
  settings: null,
  categories: [],
  products: [],
  showcase: [],
  activePublicRoute: null,
  cart: safeJsonParse(localStorage.getItem('stickify21_cart'), [], 'stickify21_cart'),
  wishlist: safeJsonParse(localStorage.getItem('stickify21_wishlist'), [], 'stickify21_wishlist'),
  recentlyViewed: safeJsonParse(localStorage.getItem('stickify21_recently_viewed'), [], 'stickify21_recently_viewed'),
  selectedSizes: {}, // { [productId]: 'small' | 'medium' | 'large' }
  selectedCategory: 'all',
  selectedSubCategory: 'all',
  activeTag: 'all',
  sortBy: 'featured',
  searchQuery: '',
  activeFinish: 'all',
  catalogFilters: { size:'all', min:null, max:null, availability:'all' },
  catalogLimit: 24,
  productReturnHash: '#/',
  productOpener: null,
  productDetail: {
    productId: null,
    selectedSize: 'medium',
    selectedFinish: 'matte',
    quantity: 1
  },
  previewPurchase: null,
};

// Sync background page scroll lock when modals or drawers are open
export function syncBodyScrollLock() {
  if (typeof document === 'undefined') return;
  const modal = document.getElementById('product-detail-modal');
  const isAnyModalOpen = modal && !modal.classList.contains('hidden');
  if (isAnyModalOpen) {
    document.body.classList.add('overflow-hidden');
  } else {
    document.body.classList.remove('overflow-hidden');
  }
}

// ==========================================
// INITIALIZATION
// ==========================================

export function toggleStoreLanguage() {
  const current = getLanguage();
  const next = current === 'ar' ? 'en' : 'ar';
  setLanguage(next);
  updateLanguageToggle(next);
  applyStaticTranslations(next);
  renderAppForLanguage();
}
window.toggleStoreLanguage = toggleStoreLanguage;

function updateLanguageToggle(language) {
  const label = document.getElementById('lang-toggle-label');
  label.textContent = language === 'ar' ? 'English' : 'عربي';
  label.lang = language === 'ar' ? 'en' : 'ar';
}

export function renderAppForLanguage() {
  renderCategories();
  renderTagChips();
  renderProducts();
  renderFeatured();
  renderShowcase();
  updatePublicPage();
  renderRecentlyViewed();
  renderCart();
  const feature=document.querySelector("[data-store-feature]:not([hidden])");
  if (feature) renderStudio("#"+feature.id);
  updateCartBadge();
  updateWishlistBadge();
}

export function applyStaticTranslations(lang = getLanguage()) {
  const isEn = lang === 'en';
  const curr = isEn ? 'EGP' : 'ج.م';

  // Apply declarative data-i18n* attributes & document.title
  applyI18nToDom(lang);

  // Translate governorate <select id="order-city"> options while preserving Arabic values
  const citySelect = document.getElementById('order-city');
  if (citySelect) {
    Array.from(citySelect.options).forEach(opt => {
      if (!opt.value) {
        opt.textContent = isEn ? '-- Select Governorate --' : '-- اختر المحافظة --';
        return;
      }
      const rate = CONFIG.SHIPPING_RATES[opt.value] ?? CONFIG.DEFAULT_SHIPPING;
      const govLabel = translateGovernorate(opt.value, lang);
      opt.textContent = `${govLabel} (${rate} ${curr})`;
    });
  }

  // Brand slogan stays universal
  document.querySelectorAll('.brand-slogan').forEach(el => {
    el.textContent = 'STICK YOUR VIBE';
  });
}


export async function initApp() {
  const activeLang = initI18n();
  try { await storage.init(); }
  catch {
    const notice=document.createElement('p');
    notice.className='studio-panel';
    notice.setAttribute('role','alert');
    notice.textContent=t('localDataUnavailable');
    document.querySelector('main').prepend(notice);
    return;
  }

  // Load store settings
  try {
    const settings = await storage.getSettings();
    if (settings) {
      state.settings = settings;
      if (settings.freeShippingThreshold !== undefined) CONFIG.FREE_SHIPPING_THRESHOLD = settings.freeShippingThreshold;
      if (settings.defaultShipping !== undefined) CONFIG.DEFAULT_SHIPPING = settings.defaultShipping;
      if (settings.shippingRates) CONFIG.SHIPPING_RATES = { ...CONFIG.SHIPPING_RATES, ...settings.shippingRates };
    }
  } catch(e) {}

  applyStoreAppearance();

  // Initialize i18n
  updateLanguageToggle(activeLang);
  applyStaticTranslations(activeLang);

  // Load from unified storage interface
  state.categories = await storage.getCategories();
  state.products = publicCatalogProducts(await storage.getProducts(),state.categories,state.settings?.catalogPricing);
  state.showcase = await storage.getShowcase();
  setupCatalogEvents();

  updateProductJsonLd(state.products);
  renderCategories();
  renderTagChips();
  renderProducts();
  renderFeatured();
  renderShowcase();
  renderRecentlyViewed();
  renderCart();
  setupStudios();
  setupEventListeners();
  updateCartBadge();
  updateWishlistBadge();
  initHashRouter();

  // Cross-tab sync
  window.addEventListener('storage', async (e) => {
    if (e.key === 'stickify21_settings') {
      state.settings = await storage.getSettings();
      applyStoreAppearance();
      if (['policies','contact'].includes(state.activePublicRoute?.page)) updatePublicPage();
      if (!document.getElementById('custom-order').hidden) renderStudio('#custom-order');
    }
    if (['stickify21_categories','stickify21_products','stickify21_settings'].includes(e.key)) {
      state.categories = await storage.getCategories();
      state.products = publicCatalogProducts(await storage.getProducts(),state.categories,state.settings?.catalogPricing);
      renderCategories();
      updateProductJsonLd(state.products);
      renderTagChips();
      renderProducts();
      renderFeatured();
      renderRecentlyViewed();
      const detail=state.products.find(product=>product.id===state.productDetail.productId);
      if (!document.getElementById('product-detail-modal').classList.contains('hidden')) {
        if (detail) renderProductDetailModal(detail);
        else closeProductDetailModal();
      }
      if (!document.getElementById('pack-builder-section').hidden) renderStudio('#pack-builder-section');
    }
    if (e.key === 'stickify21_showcase') {
      state.showcase = await storage.getShowcase();
      renderShowcase();
      if (state.activePublicRoute?.page === 'gallery') updatePublicPage();
    }
    if (e.key === 'stickify21_cart') {
      state.cart = safeJsonParse(e.newValue, [], 'stickify21_cart');
      renderCart();
      updateCartBadge();
    }
    if (e.key === 'stickify21_wishlist') {
      state.wishlist = safeJsonParse(e.newValue, [], 'stickify21_wishlist');
      updateWishlistBadge();
      renderProducts();
      renderFeatured();
      renderRecentlyViewed();
    }
  });
}

// ==========================================
// CATALOG & PRODUCTS
// ==========================================
export function getFilteredProducts() {
  if (state.categories.some(category=>category.id===state.selectedCategory && category.visible===false)) return [];
  return filterCatalog(state.products, {
    ...state.catalogFilters,
    category:state.selectedCategory, query:state.searchQuery, tag:state.activeTag,
    finish:state.activeFinish, sort:state.sortBy,
  }, state.wishlist);
}

function renderFeatured() {
  const section = document.getElementById('featured-section');
  const productsBySku = new Map(state.products.map(product=>[product.sku,product]));
  const items = FEATURED_SKUS.map(sku=>productsBySku.get(sku)).filter(Boolean);
  section.hidden = items.length === 0;
  document.getElementById('featured-grid').innerHTML = items.map(product=>card(product,state.wishlist,null,{featured:true})).join('');
}

export function renderProducts() {
  const container = document.getElementById('products-grid');
  if (!container) return;
  const products = getFilteredProducts();
  const subset = products.slice(0,state.catalogLimit);
  document.getElementById('products-count').textContent = t('editorialCount',{count:products.length});
  document.getElementById('catalog-empty-state').classList.toggle('hidden',products.length !== 0);
  document.getElementById('catalog-more').hidden = products.length <= subset.length;
  document.getElementById('catalog-sticker-filters').hidden = state.selectedCategory === 'bookmarks';
  const { min, max, size, availability } = state.catalogFilters;
  const labels = [
    state.searchQuery && t('editorialResultsFor',{query:state.searchQuery}),
    state.activeTag !== 'all' && translateTag(state.activeTag),
    size !== 'all' && CONFIG.STICKER_SIZES.find(item=>item.key === size)?.cm,
    state.activeFinish !== 'all' && t(state.activeFinish === 'matte' ? 'finishMatte' : 'finishGlossy'),
    min !== null && t('editorialMin') + ' ' + catalogMoney(min),
    max !== null && t('editorialMax') + ' ' + catalogMoney(max),
    availability !== 'all' && t(availability === 'available' ? 'editorialAvailable' : 'storeUnavailable'),
  ];
  document.getElementById('catalog-active').innerHTML = labels.filter(Boolean).map(label=>'<span>' + escapeHtml(label) + '</span>').join('');
  container.innerHTML = subset.map(product=>card(product,state.wishlist,size,{finish:state.activeFinish})).join('');
}

export function selectCardSize(productId, sizeKey, e) {
  if (e) e.stopPropagation();
  state.selectedSizes[productId] = sizeKey;

  const product = state.products.find(p => p.id === productId);
  if (!product) return;

  const price = getProductPriceForSize(product, sizeKey);
  const sizeObj = CONFIG.STICKER_SIZES.find(s => s.key === sizeKey) || CONFIG.STICKER_SIZES[1];

  const priceElem = document.getElementById(`card-price-${productId}`);
  if (priceElem) priceElem.innerText = price;

  const labelElem = document.getElementById(`selected-size-label-${productId}`);
  if (labelElem) labelElem.innerText = getLanguage() === 'en' ? sizeObj.labelEn : sizeObj.labelAr;

  ['small', 'medium', 'large'].forEach(sk => {
    const btn = document.getElementById(`size-btn-${productId}-${sk}`);
    if (btn) {
      const active = sk === sizeKey;
      btn.className = `size-pill-btn py-1 rounded-md transition ${active ? 'bg-zinc-900 text-white shadow-sm' : 'text-zinc-600 hover:text-black hover:bg-white'}`;
    }
  });

  const graphicElem = document.getElementById(`graphic-wrapper-${productId}`);
  if (graphicElem) {
    if (sizeKey === 'small') {
      graphicElem.className = 'w-24 h-24 sticker-diecut-minimal flex items-center justify-center transition-all duration-200';
    } else if (sizeKey === 'large') {
      graphicElem.className = 'w-36 h-36 sticker-diecut-minimal flex items-center justify-center transition-all duration-200';
    } else {
      graphicElem.className = 'w-28 h-28 sticker-diecut-minimal flex items-center justify-center transition-all duration-200';
    }
  }
}

// ==========================================
// SHOWCASE STRIP (R8)
// ==========================================
export function renderShowcase() {
  const section = document.getElementById('showcase-section');
  const track = document.getElementById('showcase-track');
  const photos = galleryPhotos(state.showcase);
  section.classList.toggle('hidden',!photos);
  track.innerHTML = photos;
}

function applyStoreAppearance() {
  const logo = sanitizeUrl(state.settings?.logoPath) || 'logo.jpg';
  document.querySelectorAll('[data-store-logo]').forEach(image=>{ image.src=logo; });
  applyDefaultTheme(state.settings?.defaultTheme);
  const {href,display,number} = supportNumber(state.settings);
  CONFIG.WHATSAPP_NUMBER = number;
  const link = document.getElementById('footer-whatsapp-number');
  link.href = href;
  link.textContent = display;
}

function updatePublicPage() {
  if (!state.activePublicRoute) return;
  const page = document.getElementById('public-content');
  renderPublicContent(page,state.activePublicRoute,state.settings,state.showcase);
}

export function renderCategories() {
  const grid = document.getElementById('categories-cards-grid');
  const pills = document.getElementById('category-pills-container');
  const visible = storefrontCollections(state.categories);
  const collections = [{id:'all',key:'editorialAll'},...visible,{id:'wishlist',key:'navWishlist'}];
  const label = ({key,category}) => {
    if (!key || category?.storefrontLabel) {
      const name=getLanguage()==='ar' ? category?.nameAr || category?.nameEn : category?.nameEn || category?.nameAr;
      if (name) return name;
    }
    return key ? t(key) : '';
  };
  grid.innerHTML = visible.map(entry=>{
    const {id,image,category}=entry;
    const approvedArt=sanitizeUrl(category?.image);
    return `
    <a class="collection-tile" href="${escapeHtml(catalogHref(id))}">
      ${approvedArt ? '<img src="'+escapeHtml(approvedArt)+'" alt="" loading="lazy" width="88" height="88">'
        : state.products.some(product=>product.sku===image && product.image==='catalog/'+image+'.png')
        ? '<img src="assets/editorial/'+image+'.webp" alt="" loading="lazy" width="88" height="88">' : ''}
      <span>${escapeHtml(label(entry))}</span>
    </a>`;
  }).join('');
  pills.innerHTML = collections.map(entry=>
    '<a href="' + escapeHtml(catalogHref(entry.id,state.searchQuery)) + '"'
    + (state.selectedCategory === entry.id ? ' aria-current="page"' : '') + '>' + escapeHtml(label(entry)) + '</a>'
  ).join('');
  const selected = collections.find(item=>item.id===state.selectedCategory);
  document.getElementById('catalog-heading').textContent = selected && selected.id!=='all' ? label(selected) : t('editorialCatalogTitle');
}

export function selectCategoryByCard(category) {
  const hash = catalogHref(category,state.searchQuery);
  if (location.hash !== hash) location.hash = hash;
}

function formFilter(name) {
  return document.getElementById('catalog-filters').elements.namedItem(name);
}

function resetVariantFilters() {
  state.catalogFilters.size = 'all';
  state.activeFinish = 'all';
  formFilter('size').value = formFilter('finish').value = 'all';
}

export function resetFilters() {
  state.activeTag = 'all';
  state.catalogFilters = { size:'all', min:null, max:null, availability:'all' };
  state.activeFinish = 'all';
  state.searchQuery = '';
  state.selectedCategory = 'all';
  state.sortBy = 'featured';
  state.catalogLimit = 24;
  document.getElementById('catalog-filters').reset();
  formFilter('max').setCustomValidity('');
  document.getElementById('search-input').value = '';
  document.getElementById('sort-select').value = 'featured';
  syncCatalog();
  if (location.hash !== catalogHref()) location.hash = catalogHref();
}

function syncCatalog() {
  renderCategories();
  renderTagChips();
  renderProducts();
}

function setupCatalogEvents() {
  const filterForm = document.getElementById('catalog-filters');
  const dialog = document.getElementById('catalog-filter-dialog');
  const opener = document.getElementById('show-catalog-filters');
  const narrow = matchMedia('(max-width:47.99rem)');
  function placeFilters() {
    if (!narrow.matches && dialog.open) dialog.close();
    document.getElementById(narrow.matches ? 'catalog-filter-sheet' : 'catalog-filter-sidebar').append(filterForm);
  }
  placeFilters();
  narrow.addEventListener('change',placeFilters);
  opener.addEventListener('click',()=>{ dialog.showModal(); document.body.classList.add('catalog-dialog-open'); });
  dialog.addEventListener('close',()=>{ document.body.classList.remove('catalog-dialog-open'); if(narrow.matches) opener.focus(); });
  formFilter('min').addEventListener('input',()=>formFilter('max').setCustomValidity(''));
  formFilter('max').addEventListener('input',()=>formFilter('max').setCustomValidity(''));
  filterForm.addEventListener('submit',event=>{
    event.preventDefault();
    const fields = new FormData(filterForm);
    const number = key => fields.get(key) === '' ? null : Number(fields.get(key));
    const min = number('min');
    const max = number('max');
    if (min !== null && max !== null && min > max) {
      formFilter('max').setCustomValidity(t('storePriceRangeError'));
      formFilter('max').reportValidity();
      return;
    }
    state.catalogFilters = { min,max,size:fields.get('size'),availability:fields.get('availability') };
    state.activeFinish = fields.get('finish');
    if (state.selectedCategory === 'bookmarks') resetVariantFilters();
    state.catalogLimit = 24;
    renderProducts();
    if (dialog.open) dialog.close();
  });
  document.getElementById('catalog-more').addEventListener('click',()=>{
    const offset = state.catalogLimit;
    state.catalogLimit += 24;
    renderProducts();
    document.querySelectorAll('#products-grid .card-art-link')[offset]?.focus();
  });
  document.addEventListener('click',event=>{
    if (event.target.closest('[data-reset-catalog]')) {
      resetFilters();
      if (dialog.open) dialog.close();
    }
    const favorite = event.target.closest('[data-favorite]');
    if (favorite) {
      const id = favorite.dataset.favorite;
      const scope = favorite.closest('section')?.id;
      toggleWishlist(id);
      if (favorite.isConnected) {
        const pressed = state.wishlist.includes(id);
        favorite.setAttribute('aria-pressed',String(pressed));
        favorite.querySelector('svg').setAttribute('fill',pressed?'currentColor':'none');
      }
      const buttons = document.getElementById(scope)?.querySelectorAll('[data-favorite]');
      [...(buttons || [])].find(button=>button.dataset.favorite===id)?.focus();
    }
    const link = event.target.closest('a[href^="#/product/"]');
    if (link && !link.closest('#product-detail-modal')) state.productOpener = link;
  });
  document.addEventListener('error',event=>{
    if (event.target.matches?.('[data-catalog-artwork]')) {
      event.target.hidden = true;
      event.target.nextElementSibling.hidden = false;
    }
  },true);
}

// ==========================================
// CART & PRICING
// ==========================================
function recordCartCreation() {
  try {
    const cur = parseInt(localStorage.getItem('stickify21_cart_creations') || '0', 10);
    localStorage.setItem('stickify21_cart_creations', String(cur + 1));
  } catch(e) {}
}

export function saveCart() {
  try {
    localStorage.setItem('stickify21_cart', JSON.stringify(state.cart));
  } catch(e) {}
}

export function addToCart(productId) {
  const product = state.products.find(p => p.id === productId);
  if (!product) return;

  const stockCheck = checkProductStock(product);
  if (!stockCheck.available) {
    showToast(stockCheck.reason || 'هذا المنتج نفد من المخزون حالياً', 'warning');
    return;
  }

  const isBookmark = product.category === 'bookmarks' || product.type === 'bookmark';
  const sizeOptions=sizesFor(product);
  const preferredSize=state.selectedSizes[productId] || 'medium';
  const sizeKey=sizeOptions.includes(preferredSize)?preferredSize:sizeOptions[0];
  const finishKey=finishesFor(product)[0];
  if (!sizeKey || !finishKey) { showToast(t('storeUnavailable'),'warning'); return; }
  const sizeObj = CONFIG.STICKER_SIZES.find(s => s.key === sizeKey);
  const sizeLabel = isBookmark ? 'فاصل كتب (15×5 سم)' : (sizeObj ? sizeObj.labelAr : '8 سم (Medium)');
  const price = getProductPriceForSize(product, sizeKey, finishKey);

  // Deterministic cart line key (Fixes Bug 10)
  if (price === null) { showToast(t('storePriceMissing'),'warning'); return; }
  const baseKey = generateCartLineKey({ productId: product.id, sizeKey })+':'+finishKey;
  const last = state.cart.at(-1);
  const existingIndex = last && !last.preview && last.productId===productId
    && last.sizeKey===sizeKey && last.finish===finishKey ? state.cart.length-1 : -1;
  const lineKey = state.cart.some(item=>item.id===baseKey)?baseKey+':'+generateIdempotencyKey():baseKey;

  if (existingIndex > -1) {
    state.cart[existingIndex].quantity += 1;
  } else {
    if (state.cart.length === 0) recordCartCreation();
    state.cart.push({
      id: lineKey,
      productId: product.id,
      sku: product.sku,
      name: product.name,
      nameAr: product.nameAr,
      nameEn: product.nameEn || product.name,
      category: product.category,
      type: product.type || (isBookmark ? 'bookmark' : 'sticker'),
      size: sizeLabel,
      sizeKey: sizeKey,
      finish: finishKey,
      price: price,
      image: product.image,
      svg: product.svg,
      quantity: 1
    });
  }

  saveCart();
  renderCart();
  updateCartBadge();
  analytics.trackAddToCart({ sku: product.sku, productId: product.id, nameAr: product.nameAr, name: product.name, price: price, quantity: 1 });
  const isAr = getLanguage() === 'ar';
  const toastSize = isBookmark
    ? (isAr ? 'فاصل كتب (15×5 سم)' : 'Bookmark (15×5 cm)')
    : (sizeObj ? (isAr ? sizeObj.labelAr : sizeObj.labelEn) : (isAr ? '8 سم (Medium)' : '8 cm (Medium)'));
  showToast(isAr
    ? `تمت إضافة [${escapeHtml(product.sku)}] (${escapeHtml(toastSize)}) إلى السلة بنجاح`
    : `Added [${escapeHtml(product.sku)}] (${escapeHtml(toastSize)}) to cart`);
}

export function updateCartQuantity(index, delta) {
  if (!state.cart[index]) return;
  state.cart[index].quantity += delta;
  if (state.cart[index].quantity <= 0) {
    state.cart.splice(index, 1);
  }
  saveCart();
  renderCart();
  updateCartBadge();
}

export function removeCartItem(index) {
  state.cart.splice(index, 1);
  saveCart();
  renderCart();
  updateCartBadge();
}

export function updateCartBadge() {
  const totalCount = state.cart.reduce((sum, item) => sum + (item.quantity || 1), 0);
  const badge = document.getElementById('cart-badge');
  if (badge) {
    badge.innerText = totalCount;
    badge.classList.toggle('hidden', totalCount === 0);
    badge.parentElement.setAttribute('aria-label', totalCount ? t('cart') + ' ' + totalCount : t('cart'));
  }
}

let commerce;
let editCartItem=null;
export function renderCart() { commerce?.updateCart(); }

function replaceCart(next) {
  try {localStorage.setItem('stickify21_cart',JSON.stringify(next));}
  catch {return false;}
  if (state.cart.length===0 && next.length) recordCartCreation();
  state.cart=next;
  updateCartBadge();
  return true;
}

// DEDICATED PRODUCT WORKSPACES
// ==========================================
let bundleStudio;
let printStudio;
let previewStudio;

function commitStudioCart(line, editingId) {
  if (editingId && !state.cart.some(item=>item.id===editingId)) return false;
  const next=editingId ? state.cart.map(item=>item.id===editingId?line:item) : [...state.cart,line];
  if (!replaceCart(next)) return false;
  renderCart();
  showToast(t('studioCartSaved'));
  toggleCartModal(true);
  return true;
}

function setupStudios() {
  commerce=createCommerce({getCart:()=>state.cart,replaceCart,getProducts:()=>state.products,getSettings:()=>state.settings,
    editStandard(line) { editCartItem=line; state.productOpener=document.activeElement; location.hash='#/product/'+encodeURIComponent(line.productId); },
    notify:showToast,
  });
  bundleStudio=createBundleStudio(document.getElementById('pack-builder-section'),()=>state.products,commitStudioCart);
  printStudio=createPrintStudio(document.getElementById('custom-order'),()=>state.settings,commitStudioCart);
  previewStudio=createPreviewStudio(document.getElementById('mockup-studio-section'),()=>state.products,placement=>{
    state.previewPurchase=placement;
    state.productOpener=document.querySelector('[data-preview-action=purchase]');
    location.hash='#/product/'+encodeURIComponent(placement.productId);
  });
  document.getElementById('cart-modal').addEventListener('click',event=>{
    const button=event.target.closest('[data-edit-studio-bundle]');
    const line=button && state.cart.find(item=>item.id===button.dataset.editStudioBundle);
    if (!line?.studioBundle) return;
    bundleStudio.edit(line);
    toggleCartModal(false);
    if (location.hash==='#/bundle') bundleStudio.show();
    else location.hash='#/bundle';
  });
}

function renderStudio(feature) {
  if (feature==='#pack-builder-section') bundleStudio.show();
  if (feature==='#custom-order') printStudio.show();
  if (feature==='#mockup-studio-section') previewStudio.show();
  if (feature==='#size-guide-page') showSizeGuide(document.getElementById('size-guide-page'),state.products);
}

export function openSizeGuideModal() { location.hash='#/size-guide'; }

// ==========================================
// MODALS & CHECKOUT FLOW
// ==========================================
export function toggleCartModal(open=true) {
  if (open) {
    if (location.hash==='#/cart') renderCart();
    else location.hash='#/cart';
  } else if (location.hash==='#/cart') location.hash='#/catalog';
}

export function openCheckoutModal() { location.hash='#/checkout'; }
export function closeCheckoutModal() { if (location.hash==='#/checkout') location.hash='#/cart'; }

// ==========================================
// PRODUCT DETAIL MODAL & HASH ROUTING
// ==========================================
export async function openProductDetailModal(productId, updateHash = true) {
  let product = state.products.find(p => p.id === productId);
  if (!product) {
    product = await storage.getProduct(productId);
  }
  if (!product) {
    showToast(t('storeProductMissing'), 'error');
    if (window.location.hash.startsWith('#/product')) {
      window.location.hash = '';
    }
    return;
  }

  const isBookmark = product.category === 'bookmarks' || product.type === 'bookmark';
  state.productDetail = {
    productId: product.id,
    selectedSize: isBookmark ? 'standard' : editCartItem?.productId===product.id ? editCartItem.sizeKey : null,
    selectedFinish: isBookmark ? 'matte' : editCartItem?.productId===product.id ? editCartItem.finish : null,
    quantity: editCartItem?.productId===product.id ? editCartItem.quantity : 1
  };

  renderProductDetailModal(product);
  analytics.trackViewItem(product);
  recordRecentlyViewed(product.id);

  const modal = document.getElementById('product-detail-modal');
  if (modal) {
    openOverlay(modal, closeProductDetailModal, { fallbackFocus: () => {
      const catalog = document.getElementById('catalog-heading');
      return catalog.getClientRects().length ? catalog : document.getElementById('main-content');
    } });
  }
  syncBodyScrollLock();

  if (updateHash && window.location.hash !== `#/product/${product.id}`) {
    window.location.hash = `#/product/${product.id}`;
  }
}

export function closeProductDetailModal() {
  const modal = document.getElementById('product-detail-modal');
  if (modal) closeOverlay(modal);
  syncBodyScrollLock();
  if (window.location.hash.startsWith('#/product')) {
    history.replaceState(null,'',state.productReturnHash);
    state.previewPurchase=null;
    editCartItem=null;
    if (state.productOpener?.isConnected) state.productOpener.focus();
    state.productOpener = null;
  }
}

export function selectProductDetailSize(sizeKey) {
  state.productDetail.selectedSize = sizeKey;
  const product = state.products.find(p => p.id === state.productDetail.productId);
  if (product) {
    renderProductDetailModal(product);
    document.querySelector('[data-detail-size="' + sizeKey + '"]')?.focus();
  }
}

export function selectProductDetailFinish(finishKey) {
  state.productDetail.selectedFinish = finishKey;
  const product = state.products.find(p => p.id === state.productDetail.productId);
  if (product) {
    renderProductDetailModal(product);
    document.querySelector('[data-detail-finish="' + finishKey + '"]')?.focus();
  }
}

export function updateProductDetailQty(delta) {
  const current = state.productDetail.quantity || 1;
  const next = Math.max(1, Math.min(99, current + delta));
  state.productDetail.quantity = next;
  const qtyEl = document.getElementById('product-detail-qty-val');
  if (qtyEl) qtyEl.textContent = next;

  const product = state.products.find(p => p.id === state.productDetail.productId);
  if (product) {
    const unitPrice = getProductPriceForSize(product, state.productDetail.selectedSize, state.productDetail.selectedFinish);
    const totalPriceEl = document.getElementById('product-detail-total-price');
    if (totalPriceEl && unitPrice !== null && state.productDetail.selectedSize) {
      totalPriceEl.textContent = catalogMoney(unitPrice * next);
    }
  }
}

export function addProductDetailToCart() {
  const product = state.products.find(p => p.id === state.productDetail.productId);
  if (!product) return;

  const stockCheck = checkProductStock(product,state.productDetail.quantity);
  if (!stockCheck.available) {
    showToast(t('storeUnavailable'), 'error');
    return;
  }

  const isBookmark = product.category === 'bookmarks' || product.type === 'bookmark';
  const sizeKey = isBookmark ? 'standard' : state.productDetail.selectedSize;
  const finishKey = state.productDetail.selectedFinish;
  if (!hasCatalogPrice(product) || !sizesFor(product).includes(sizeKey) || !finishesFor(product).includes(finishKey)) return;
  const unitPrice = getProductPriceForSize(product, sizeKey, finishKey);
  if (unitPrice === null) { showToast(t('storePriceMissing'),'warning'); return; }
  const qty = state.productDetail.quantity || 1;

  const sizeLabel = isBookmark
    ? CONFIG.BOOKMARK_SPECS.dimensions
    : (sizeKey === 'small' ? '6 سم (Small)' : (sizeKey === 'large' ? '10 سم (Large)' : '8 سم (Medium)'));

  const finishLabel = finishKey === 'glossy' ? 'لامع' : 'مطفي';

  const existingEdit=editCartItem?.productId===product.id ? editCartItem : null;
  const baseKey=generateCartLineKey({productId:product.id,sizeKey});
  const preview=existingEdit?.preview || (state.previewPurchase?.productId===product.id?state.previewPurchase:null);
  const variantKey=baseKey+':'+finishKey;
  const lineKey=existingEdit?.id || (preview?baseKey+':preview:'+generateIdempotencyKey()
    :state.cart.some(item=>item.id===variantKey)?variantKey+':'+generateIdempotencyKey():variantKey);
  const last=state.cart.at(-1);
  const existingIndex=existingEdit ? state.cart.findIndex(item=>item.id===existingEdit.id)
    : !preview && last && !last.preview && last.productId===product.id && last.sizeKey===sizeKey && last.finish===finishKey
      ? state.cart.length-1 : -1;
  if (existingEdit && existingIndex<0) {showToast(t('buyCartChanged'),'warning');return;}
  const finalQuantity=existingEdit||existingIndex<0 ? qty : state.cart[existingIndex].quantity+qty;
  if (!checkProductStock(product,finalQuantity).available || finalQuantity>99) {showToast(t('buyCartUnavailable'),'warning');return;}
  const line={id:existingIndex>=0?state.cart[existingIndex].id:lineKey,productId:product.id,category:product.category,sku:product.sku || 'S21',
    nameAr:product.nameAr,nameEn:product.nameEn||product.name,name:product.name,type:isBookmark?'bookmark':'sticker',
    size:`${sizeLabel} (${finishLabel})`,sizeKey,finish:finishKey,price:unitPrice,quantity:finalQuantity,
    image:product.image,svg:product.svg,...(preview?{preview}:{})};
  const next=existingIndex<0 ? [...state.cart,line] : state.cart.map((item,index)=>index===existingIndex?line:item);
  if (!replaceCart(next)) {showToast(t('buySaveError'),'error');return;}
  closeProductDetailModal();
  state.previewPurchase=null;
  const isArToast = getLanguage() === 'ar';
  showToast(isArToast
    ? `تمت إضافة ${qty} قطعة من "${product.nameAr}" إلى السلة`
    : `Added ${qty}x "${product.nameEn || product.name}" to cart`);
  toggleCartModal(true);
}

export function addDetailProductToMockup() {
  const { productId } = state.productDetail;
  if (!productId) return;
  closeProductDetailModal();
  previewStudio.select(productId);
  if (location.hash==='#/preview') previewStudio.show();
  else location.hash='#/preview';
}

export function addDetailProductToPack() {
  const { productId, selectedSize, selectedFinish }=state.productDetail;
  if (!productId) return;
  closeProductDetailModal();
  bundleStudio.focusProduct(productId,{size:selectedSize,finish:selectedFinish});
  if (location.hash==='#/bundle') bundleStudio.show();
  else location.hash='#/bundle';
}

export function renderProductDetailModal(product) {
  const container = document.getElementById('product-detail-content');
  const isAr = getLanguage()==='ar';
  const bookmark = sizesFor(product).includes('standard');
  const sizes = sizesFor(product);
  const finishes = finishesFor(product);
  const { selectedSize, selectedFinish, quantity } = state.productDetail;
  const priced = hasCatalogPrice(product);
  const available = checkProductStock(product).available && sizes.length && finishes.length;
  const ready = sizes.includes(selectedSize) && finishes.includes(selectedFinish);
  const name = escapeHtml(productName(product));
  const description = isAr ? product.descAr || product.desc : product.descEn || product.desc || product.descAr;
  const unitPrice = selectedSize && priced ? getProductPriceForSize(product,selectedSize,selectedFinish) : null;
  const related = state.products.filter(item=>item.id!==product.id && item.category===product.category).slice(0,3);
  container.innerHTML = `
    <div class="editorial-detail">
      <div class="product-detail-art">${artwork(product,{eager:true})}</div>
      <div class="product-detail-copy">
        <span class="card-type">${t(bookmark?'storeBookmark':'storeSticker')} · <bdi>${escapeHtml(product.sku)}</bdi></span>
        <h2 id="store-product-title">${name}</h2>
        <p id="product-detail-total-price" aria-live="polite">${!priced || (ready && unitPrice===null) ? t('storePriceMissing') : unitPrice===null ? t('storeSelectSize') : catalogMoney(unitPrice*quantity)}</p>
        <p>${escapeHtml(description)}</p>
        ${bookmark ? '<p class="detail-spec">' + (isAr ? '15 × 5 سم · كرتون 350 جم · تغليف مطفي' : '15 × 5 cm · 350gsm cardstock · Matte lamination') + '</p>' : `
          <fieldset class="product-option"><legend>${t('editorialSize')}</legend><div>
          ${CONFIG.STICKER_SIZES.map(size=>`<button class="foundation-button" type="button" data-detail-size="${size.key}" onclick="selectProductDetailSize('${size.key}')" aria-pressed="${selectedSize===size.key}" ${!sizes.includes(size.key)?'disabled':''}>${isAr?size.labelAr:size.labelEn}</button>`).join('')}
          </div></fieldset>
          <fieldset id="modal-finish-options" class="product-option"><legend>${t('editorialFinish')}</legend><div>
          ${['matte','glossy'].map(finish=>`<button class="foundation-button" type="button" data-detail-finish="${finish}" onclick="selectProductDetailFinish('${finish}')" aria-pressed="${selectedFinish===finish}" ${!finishes.includes(finish)?'disabled':''}>${t(finish==='matte'?'finishMatte':'finishGlossy')}</button>`).join('')}
          </div></fieldset>`}
        <div class="detail-quantity"><span>${isAr?'الكمية':'Quantity'}</span>
          <button type="button" aria-label="${isAr?'تقليل الكمية':'Decrease quantity'}" class="foundation-button" onclick="updateProductDetailQty(-1)">−</button>
          <output id="product-detail-qty-val" aria-live="polite">${quantity}</output>
          <button type="button" aria-label="${isAr?'زيادة الكمية':'Increase quantity'}" class="foundation-button" onclick="updateProductDetailQty(1)">+</button>
        </div>
        <button type="button" class="foundation-button" onclick="addDetailProductToMockup()">${isAr?'تجربة على الأجهزة':'Preview on Device'}</button>
        <a class="foundation-button" href="#/size-guide">${t('studioGuideTitle')}</a>
        ${!bookmark && priced && available ? '<button type="button" class="foundation-button" onclick="addDetailProductToPack()">' + t('studioYourBundle') + '</button>' : ''}
        <button type="button" class="foundation-button primary" ${available && ready && unitPrice!==null ? 'onclick="addProductDetailToCart()"' : 'disabled aria-describedby="detail-purchase-state"'}>${editCartItem?.productId===product.id?t('buySaveOptions'):isAr?'إضافة إلى سلة المشتريات':'Add to Cart'}</button>
        <p id="detail-purchase-state" class="card-type">${!available?t('storeUnavailable'):!priced || (ready && unitPrice===null)?t('storePriceMissing'):!ready?t('storeSelectVariant'):''}</p>
      </div>
    </div>
    ${related.length ? '<section class="detail-related"><h3>' + (isAr?'تصميمات مشابهة':'Related designs') + '</h3><div class="merch-grid">' + related.map(item=>card(item,state.wishlist,null,{featured:true})).join('') + '</div></section>' : ''}
  `;
}

export function openOrderTrackingModal(orderId='') {
  location.hash='#/track'+(orderId?'/'+encodeURIComponent(orderId):'');
}
export function closeOrderTrackingModal() { if (/^#\/track(?:\/|$)/.test(location.hash)) location.hash='#/'; }

// ==========================================
// DYNAMIC PRODUCT JSON-LD SCHEMA GENERATOR
// ==========================================
export function updateProductJsonLd(products) {
  let scriptEl = document.getElementById('jsonld-products-schema');
  if (!scriptEl) {
    scriptEl = document.createElement('script');
    scriptEl.id = 'jsonld-products-schema';
    scriptEl.type = 'application/ld+json';
    document.head.appendChild(scriptEl);
  }

  const baseUrl = (typeof window !== 'undefined' && window.location.href) ? window.location.href : CONFIG.SITE_URL;
  const items = (products || []).map((p, index) => {
    const price = startingPrice(p);
    const prodImg = p.image ? (p.image.startsWith('data:') ? p.image : new URL(p.image, baseUrl).href) : new URL('logo.jpg', baseUrl).href;
    return {
      '@type': 'Product',
      'position': index + 1,
      'name': p.nameAr || p.name,
      'description': p.desc || 'استيكر فينيل عالي الجودة ومقاوم للماء من STICKIFY 21',
      'sku': p.sku || `S21-${p.id}`,
      'image': prodImg,
      ...(price===null ? {} : {'offers': {
        '@type': 'Offer',
        'priceCurrency': 'EGP',
        'price': price,
        'availability': checkProductStock(p).available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        'url': new URL(`#/product/${p.id}`, baseUrl).href,
        'seller': {
          '@type': 'Organization',
          'name': 'STICKIFY 21'
        }
      }})
    };
  });

  const schema = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    'name': 'كتالوج منتجات STICKIFY 21',
    'numberOfItems': items.length,
    'itemListElement': items
  };

  scriptEl.textContent = JSON.stringify(schema, null, 2);
}

// ==========================================
// HASH ROUTER
// ==========================================
export function initHashRouter() {
  function handleRoute(event) {
    const hash = window.location.hash || '';
    const content = document.getElementById('public-content');
    const overlay = hash.startsWith('#/product/');
    if (!overlay) {
      closeOverlay(document.getElementById('product-detail-modal'), hash === state.productReturnHash);
      state.productOpener = null;
      syncBodyScrollLock();
    }
    const checkoutView=hash==='#/cart'?'cart':hash==='#/checkout'?'checkout':hash==='#/confirmation'?'confirmation':/^#\/track(?:\/|$)/.test(hash)?'track':null;
    if (checkoutView) {
      document.getElementById('store-home').hidden=true;
      document.getElementById('catalog-products-area').hidden=true;
      document.getElementById('recently-viewed-section').hidden=true;
      document.querySelectorAll('[data-store-feature]').forEach(section=>{section.hidden=true;});
      document.querySelectorAll('[data-commerce-view]').forEach(section=>{section.hidden=section.dataset.commerceView!==checkoutView;});
      state.activePublicRoute=null;
      content.hidden=true;
      editCartItem=null;
      state.previewPurchase=null;
      syncBodyScrollLock();
      window.scrollTo(0,0);
      commerce.show(checkoutView,hash).then(()=>{
        if (event && location.hash===hash) document.querySelector('[data-commerce-view]:not([hidden]) h1')?.focus({preventScroll:true});
      });
      return;
    }
    const route = parseCatalogRoute(hash);
    const recent=hash==='#/recently-viewed';
    const routeFeatures = {'#/bundle':'#pack-builder-section','#/preview':'#mockup-studio-section',
      '#/custom-print':'#custom-order','#/size-guide':'#size-guide-page'};
    const feature = routeFeatures[hash] || (Object.values(routeFeatures).includes(hash) ? hash : null);
    if (!overlay) {
      document.querySelectorAll('[data-commerce-view]').forEach(section=>{section.hidden=true;});
      commerce.show(null);
      state.previewPurchase=null;
      if (feature) renderStudio(feature);
      state.activePublicRoute = publicRoute(hash);
      content.hidden = !state.activePublicRoute;
      updatePublicPage();
      document.getElementById('store-home').hidden = Boolean(route || feature || recent || state.activePublicRoute);
      document.getElementById('catalog-products-area').hidden = !route;
      const recentSection=document.getElementById('recently-viewed-section');
      recentSection.toggleAttribute('data-dedicated',recent);
      recentSection.toggleAttribute('hidden',Boolean(route || feature || state.activePublicRoute));
      renderRecentlyViewed();
      document.querySelectorAll('[data-store-feature]').forEach(section=>{ section.hidden = '#' + section.id !== feature; });
      if (route) {
        if (state.selectedCategory !== route.category) {
          state.activeTag = 'all';
          resetVariantFilters();
        }
        state.selectedCategory = route.category;
        state.searchQuery = route.query;
        state.catalogLimit = 24;
        document.getElementById('search-input').value = route.query;
        syncCatalog();
        window.scrollTo(0,0);
        if (event && document.activeElement?.id!=='search-input') document.getElementById('catalog-heading').focus();
      } else if (recent) {
        window.scrollTo(0,0);
        if (event) document.getElementById('recently-viewed-heading').focus({preventScroll:true});
      } else if (state.activePublicRoute) {
        window.scrollTo(0,0);
        if (event) document.getElementById('public-page-heading').focus({preventScroll:true});
      } else if (feature || hash==='#categories-section' || hash==='#main-content') {
        if (feature) {
          window.scrollTo(0,0);
          if (event) document.querySelector(feature+' h1')?.focus({preventScroll:true});
        } else document.getElementById(hash.slice(1))?.scrollIntoView();
      } else if (hash==='#/' || !hash) {
        window.scrollTo(0,0);
      } else if (hash.startsWith('#/')) {
        showToast(t('storeNotFound'),'warning');
      }
    }
    if (hash.startsWith('#/product/')) {
      const previous = event ? new URL(event.oldURL).hash : '';
      if (!previous.startsWith('#/product/')) state.productReturnHash = previous || '#/';
      const encoded = hash.slice('#/product/'.length);
      try {
        const prodId = decodeURIComponent(encoded);
        if (document.getElementById('product-detail-modal').classList.contains('hidden') || state.productDetail.productId!==prodId) {
          openProductDetailModal(prodId,false);
        }
      } catch {
        showToast(t('storeProductMissing'),'error');
      }
    } else if (hash === '#custom-order' || hash === '#/custom-print') {
      scrollToSection(document.getElementById('custom-order'));
    }
  }

  window.addEventListener('hashchange', handleRoute);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.getElementById('catalog-filter-dialog').open) {
      if (location.hash==='#/checkout') closeCheckoutModal();
      else if (location.hash==='#/cart') toggleCartModal(false);
    }
  });

  handleRoute();
}

// ==========================================
// TOAST NOTIFICATIONS (XSS Safe)
// ==========================================
export function showToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  const bg = type === 'error' ? 'bg-red-600 text-white' : (type === 'warning' ? 'bg-amber-500 text-zinc-950' : 'bg-zinc-900 text-white');
  toast.className = `px-4 py-3 rounded-xl text-xs font-semibold shadow-lg flex items-center gap-2 transform transition-all duration-200 translate-y-3 opacity-0 ${bg}`;
  
  const iconSpan = document.createElement('span');
  iconSpan.textContent = '';

  const textSpan = document.createElement('span');
  textSpan.textContent = message;

  toast.appendChild(iconSpan);
  toast.appendChild(textSpan);
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.remove('translate-y-3', 'opacity-0');
  }, 10);

  setTimeout(() => {
    toast.classList.add('translate-y-3', 'opacity-0');
    setTimeout(() => toast.remove(), 250);
  }, 3000);
}

// ==========================================
// EVENT LISTENERS & GLOBAL EXPOSURE
// ==========================================
function setupEventListeners() {
  document.getElementById('skip-store-navigation').addEventListener('click', event => {
    event.preventDefault();
    const main = document.getElementById('main-content');
    main.scrollIntoView();
    main.focus({preventScroll:true});
  });
  document.getElementById('sort-select').addEventListener('change',event=>{
    state.sortBy = event.target.value;
    state.catalogLimit = 24;
    renderProducts();
  });
  const search = document.getElementById('search-input');
  let searchTimer;
  search.addEventListener('input',()=>{
    clearTimeout(searchTimer);
    searchTimer = setTimeout(()=>{
      const hash = catalogHref(state.selectedCategory, search.value.trim());
      if (parseCatalogRoute(location.hash)) {
        history.replaceState(null,'',hash);
        state.searchQuery = search.value.trim();
        state.catalogLimit = 24;
        syncCatalog();
      } else {
        location.hash = hash;
      }
    },150);
  });

  const orderCitySelect = document.getElementById('order-city');
  if (orderCitySelect) {
    orderCitySelect.addEventListener('change', (e) => {
      handleCheckoutCityChange(e.target.value);
    });
  }


}

// Window exposures for HTML event handlers
// ==========================================
// PHASE E: WISHLIST, TAGS & RECENTLY VIEWED (A10, A12)
// ==========================================
export function toggleWishlist(productId) {
  const idx = state.wishlist.indexOf(productId);
  const isAr = getLanguage() === 'ar';
  if (idx >= 0) {
    state.wishlist.splice(idx, 1);
    showToast(isAr ? 'تمت الإزالة من المفضلة' : 'Removed from Wishlist', 'info');
  } else {
    state.wishlist.push(productId);
    showToast(isAr ? 'تمت الإضافة إلى المفضلة' : 'Added to Wishlist', 'success');
  }
  try {
    localStorage.setItem('stickify21_wishlist', JSON.stringify(state.wishlist));
  } catch (e) {}
  updateWishlistBadge();
  renderCategories();
  renderProducts();
  renderFeatured();
  renderRecentlyViewed();
}

export function updateWishlistBadge() {
  const badge = document.getElementById('wishlist-badge');
  if (badge) {
    badge.textContent = String(state.wishlist.length);
    badge.parentElement.setAttribute('aria-label', t('navWishlist') + ' ' + badge.textContent);
  }
}

export function toggleWishlistFilter() {
  if (parseCatalogRoute(location.hash)?.category === 'wishlist') {
    selectCategoryByCard('all');
  } else {
    selectCategoryByCard('wishlist');
  }
  const el = document.getElementById('catalog-products-area');
  scrollToSection(el);
}

function scrollToSection(el) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el?.scrollIntoView({ behavior: reduced ? 'instant' : 'smooth' });
}

export function renderTagChips() {
  const container = document.getElementById('tag-filter-chips');
  if (!container) return;
  const focusedTag = container.contains(document.activeElement) ? document.activeElement.dataset.tag : undefined;
  const isAr = getLanguage() === 'ar';
  const tagCounts = new Map();
  state.products.forEach(p => {
    if (Array.isArray(p.tags)) {
      p.tags.forEach(tg => {
        const trimmed = String(tg || '').trim();
        if (trimmed) tagCounts.set(trimmed, (tagCounts.get(trimmed) || 0) + 1);
      });
    }
  });
  const topTags = Array.from(tagCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([tName]) => tName);

  if (topTags.length === 0) {
    container.innerHTML = '';
    return;
  }

  const isAll = state.activeTag === 'all';
  let html = `
    <button type="button" data-tag="all" aria-pressed="${isAll}" onclick="filterByTag('all')" class="tag-chip px-3 py-1 rounded-full whitespace-nowrap transition font-semibold border ${isAll ? 'active bg-zinc-900 text-white border-zinc-900' : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-900 hover:text-black'}">
      ${isAr ? 'كل الوسوم' : 'All Tags'}
    </button>
  `;
  html += topTags.map(tg => {
    const isActive = state.activeTag === tg;
    const tagDisplay = translateTag(tg, getLanguage());
    if (!tagDisplay) return '';
    return `
      <button type="button" data-tag="${escapeHtml(tg)}" aria-pressed="${isActive}" onclick="filterByTag(${escapeHtml(JSON.stringify(tg))})" class="tag-chip px-3 py-1 rounded-full whitespace-nowrap transition font-medium border ${isActive ? 'active bg-[#FF5000] text-white border-[#FF5000]' : 'bg-white text-zinc-600 border-zinc-200 hover:border-[#FF5000] hover:text-[#FF5000]'}">
        #${escapeHtml(tagDisplay)}
      </button>
    `;
  }).join('');
  container.innerHTML = html;
  if (focusedTag !== undefined) {
    [...container.querySelectorAll('[data-tag]')].find(button => button.dataset.tag === focusedTag)?.focus();
  }
}

export function filterByTag(tag) {
  state.activeTag = state.activeTag === tag ? 'all' : tag;
  state.catalogLimit = 24;
  renderTagChips();
  renderProducts();
}

export function recordRecentlyViewed(productId) {
  if (!productId) return;
  const list = Array.isArray(state.recentlyViewed) ? [...state.recentlyViewed] : [];
  const existingIdx = list.indexOf(productId);
  if (existingIdx >= 0) list.splice(existingIdx, 1);
  list.unshift(productId);
  state.recentlyViewed = list.slice(0, 6);
  try {
    localStorage.setItem('stickify21_recently_viewed', JSON.stringify(state.recentlyViewed));
  } catch (e) {}
  renderRecentlyViewed();
}

export function renderRecentlyViewed() {
  const section = document.getElementById('recently-viewed-section');
  const track = document.getElementById('recently-viewed-track');
  if (!section || !track) return;

  const items = state.recentlyViewed.map(id=>state.products.find(product=>product.id===id)).filter(Boolean);
  const dedicated=section.hasAttribute('data-dedicated');
  section.classList.toggle('hidden',!dedicated && items.length===0);
  section.querySelector('h1').hidden=!dedicated;
  section.querySelector('h2').hidden=dedicated;
  section.querySelector('[data-recent-empty]').hidden=items.length>0;
  section.querySelector('[data-recent-clear]').hidden=!items.length;
  track.innerHTML = items.map(product=>card(product,state.wishlist,null,{recent:true})).join('');
}

export function clearRecentlyViewed() {
  state.recentlyViewed = [];
  try {
    localStorage.removeItem('stickify21_recently_viewed');
  } catch (e) {}
  renderRecentlyViewed();
}

window.toggleWishlist = toggleWishlist;
window.toggleWishlistFilter = toggleWishlistFilter;
window.filterByTag = filterByTag;
window.clearRecentlyViewed = clearRecentlyViewed;
window.selectCategoryByCard = selectCategoryByCard;
window.resetFilters = resetFilters;
window.addToCart = addToCart;
window.selectCardSize = selectCardSize;
window.toggleCartModal = toggleCartModal;
window.openCheckoutModal = openCheckoutModal;
window.closeCheckoutModal = closeCheckoutModal;
window.updateCartQuantity = updateCartQuantity;
window.removeCartItem = removeCartItem;
window.openProductDetailModal = openProductDetailModal;
window.closeProductDetailModal = closeProductDetailModal;
window.selectProductDetailSize = selectProductDetailSize;
window.selectProductDetailFinish = selectProductDetailFinish;
window.updateProductDetailQty = updateProductDetailQty;
window.addProductDetailToCart = addProductDetailToCart;
window.addDetailProductToMockup = addDetailProductToMockup;
window.addDetailProductToPack = addDetailProductToPack;
window.openOrderTrackingModal = openOrderTrackingModal;
window.closeOrderTrackingModal = closeOrderTrackingModal;
window.openSizeGuideModal = openSizeGuideModal;
window.renderShowcase = renderShowcase;
window.renderCart = renderCart;
window.analytics = analytics;

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
