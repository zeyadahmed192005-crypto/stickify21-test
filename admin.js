import { mountDemoAssetExport } from './src/admin/demoAssetExport.js';
import { mountPolicyEditor } from './src/admin/policyEditor.js';
import { mountGalleryEditor } from './src/admin/galleryEditor.js';
import { openOverlay, closeOverlay, closeAllOverlays } from './src/core/overlay.js';
import { validateEgyptianPhone } from './src/domain/validation.js';
import { stripEmoji } from './src/utils/emoji.js';
/**
 * STICKIFY 21 - Admin Portal Controller
 * Powered by unified StorageService & PBKDF2 Web Crypto Authentication
 */

import { CONFIG } from './src/config/config.js';
import { GOV_EN_MAP } from './src/i18n/en.js';
import { validatePrintConfig } from './src/domain/studios.js';
import { escapeHtml, sanitizeUrl, sanitizeSvg } from './src/utils/escape.js';
import { parseOrderCode } from './src/utils/ids.js';
import { ORDER_STATUSES, applyStatusTransition, isValidStatusTransition, normalizeOrderLines, formatPayment, getPaymentMethod } from './src/domain/orders.js';
import { 
  verifyAdminPasscode, 
  verifyAdminSession,
  isAdminAuthenticated, 
  adminLogout, 
  getRateLimitStatus,
  changeAdminPasscode,
  setupAuthSync
} from './src/domain/auth.js';
import { storage } from './src/data/storage.js';
import { mountDeliverySettings } from './src/admin/deliverySettings.js';
import { mountPrintSettings } from './src/admin/printSettings.js';
import { catalogPriceFields, mountCatalogPricing, productPricePreview, readCatalogPrices } from './src/admin/catalogPricing.js';
import { getProductPriceForSize } from './src/domain/pricing.js';
import { checkProductStock } from './src/domain/inventory.js';
import { couponAvailability } from './src/domain/commerce.js';
import { COLLECTIONS, finishesFor, sizesFor, startingPrice } from './src/storefront/catalog.js';
import { AR } from './src/i18n/ar.js';
import { EN } from './src/i18n/en.js';
import {
  validateFile,
  UPLOAD_POLICIES,
  DEFAULT_CUSTOM_UPLOAD_POLICY,
  detectPngAlpha
} from './src/utils/fileValidation.js';

let pendingOpaquePngFile = null;
const adminText=(en,ar)=>document.documentElement.lang==='ar'?ar:en;
const adminTabs=['dashboard','orders','products','categories','pricing','coupons','showcase','policies','settings'];

// Admin State
let adminState = {
  authenticated: false,
  currentTab: 'dashboard',
  orders: [],
  products: [],
  categories: [],
  coupons: [],
  showcase: [],
  customRequests: [],
  settings: {},
  productSearch: '',
  productCategoryFilter: 'all',
  orderFilters: {
    search: '',
    status: 'all',
    governorate: 'all',
    date: 'all'
  },
  selectedOrderIds: new Set(),
  activeDetailOrderId: null,
  orderQuickFilter: 'all',
  ordersPage: 1,
  ordersPageSize: 25
};

// ==========================================
// INITIALIZATION & AUTH
// ==========================================
export async function initAdmin() {
  const language=new URLSearchParams(location.search).get('lang') || localStorage.getItem('stickify21_admin_lang');
  document.documentElement.lang=language==='ar'?'ar':'en';
  document.documentElement.dir=language==='ar'?'rtl':'ltr';
  document.title=adminText('STICKIFY 21 | Admin','STICKIFY 21 | الإدارة');
  if (language==='ar') {
    document.querySelectorAll('[data-admin-ar]').forEach(el=>{el.textContent=el.dataset.adminAr;});
  }
  mountDemoAssetExport(document.getElementById('export-demo-assets'), verifyAdminSession);
  document.querySelectorAll('[data-admin-language]').forEach(button=>{
    button.lang=adminText('ar','en');
    button.addEventListener('click',()=>{
      const url=new URL(location.href);
      localStorage.setItem('stickify21_admin_lang',button.lang);
      url.searchParams.set('lang',button.lang);
      location.href=url.href;
    });
  });
  const menu=document.getElementById('admin-menu-toggle');
  menu.addEventListener('click',()=>{
    const opened=document.getElementById('admin-navigation').toggleAttribute('data-open');
    menu.setAttribute('aria-expanded',String(opened));
  });
  document.getElementById('admin-navigation').addEventListener('keydown',event=>{
    if (event.key==='Escape' && menu.offsetWidth) {menu.click();menu.focus();}
  });
  window.addEventListener('hashchange',()=>{
    if (!adminState.authenticated) return;
    const tab=location.hash.slice(1);
    switchTab(adminTabs.includes(tab)?tab:'dashboard',true);
  });
  document.querySelectorAll('[data-settings-link]').forEach(link=>link.addEventListener('click',event=>{
    event.preventDefault();
    const target=document.querySelector(link.hash);
    target?.scrollIntoView({block:'start'});
    (target?.matches('input')?target:target?.querySelector('input,select,button'))?.focus({preventScroll:true});
  }));
  renderAdminShowcase=mountGalleryEditor(document.getElementById('tab-showcase'),()=>adminState.showcase,async transform=>{
    if (!await verifyAdminSession()) throw Error('Demo session expired');
    const update=async()=>{
      const rows=transform(await storage.getShowcase());
      await storage.saveShowcase(rows);
      adminState.showcase=rows;
    };
    if (navigator.locks?.request) await navigator.locks.request('stickify21-owner-gallery',update);
    else await update();
  },()=>{renderAdminShowcase();updateBadges();});
  initAdminTheme();
  checkBackupReminder();
  try { await storage.init(); }
  catch {
    const notice=document.getElementById('lockout-warning-message');
    notice.textContent=adminText('Local records could not be opened. Restore a verified backup before signing in.',
      'تعذّر فتح البيانات المحلية. استعد نسخة احتياطية مؤكدة قبل تسجيل الدخول.');
    notice.classList.remove('hidden');
    document.getElementById('admin-login-btn').disabled=true;
    return;
  }

  // Cryptographically verify HMAC-signed session against non-extractable IndexedDB CryptoKey (P1-1)
  if (await verifyAdminSession()) {
    await unlockDashboard();
  } else {
    showLockScreen();
  }

  setupInactivityMonitor();
  setupCrossTabSync();
}

function showLockScreen() {
  closeAllOverlays();
  dismissStatusUndoToast();
  document.body.append(document.getElementById('status-undo-toast'));
  const lock = document.getElementById('admin-lock-screen');
  const dash = document.getElementById('admin-dashboard-app');
  if (dash) dash.classList.add('hidden');
  if (lock) lock.classList.remove('hidden');
  document.querySelectorAll('dialog[open]').forEach(dialog=>dialog.close());
  adminState.activeDetailOrderId=null;

  const status = getRateLimitStatus();
  const warningEl = document.getElementById('lockout-warning-message');
  const pinInput = document.getElementById('admin-pin-input');
  const loginBtn = document.getElementById('admin-login-btn');

  if (status.isLocked) {
    const mins = Math.ceil(status.remainingMs / 60000);
    if (warningEl) {
      warningEl.textContent = adminText(`Too many attempts. Try again in ${mins} min.`,`محاولات كتير. جرّب تاني بعد ${mins} دقيقة.`);
      warningEl.classList.remove('hidden');
    }
    if (pinInput) pinInput.disabled = true;
    if (loginBtn) loginBtn.disabled = true;
  } else {
    if (warningEl) warningEl.classList.add('hidden');
    if (pinInput) {
      pinInput.disabled = false;
      pinInput.value = '';
    }
    if (loginBtn) loginBtn.disabled = false;
  }
}

export async function verifyAdminPin(e) {
  if (e) e.preventDefault();
  const pinInput = document.getElementById('admin-pin-input');
  const loginBtn = document.getElementById('admin-login-btn');
  if (!pinInput || loginBtn.disabled) return;

  const enteredPin = pinInput.value.trim();
  if (!enteredPin) {
    showAdminToast(adminText('Enter the demo passcode.','اكتب رمز الدخول التجريبي.'), 'error');
    return;
  }

  loginBtn.disabled=true;
  pinInput.readOnly=true;
  let result;
  try {
    result=await verifyAdminPasscode(enteredPin);
  } catch {
    result={success:false};
  } finally {
    pinInput.readOnly=false;
    loginBtn.disabled=getRateLimitStatus().isLocked;
  }

  if (result.success) {
    await unlockDashboard();
  } else {
    showAdminToast(adminText('The passcode could not be verified.','تعذّر التحقق من رمز الدخول.'), 'error');
    const warningEl = document.getElementById('lockout-warning-message');
    const status = getRateLimitStatus();
    if (warningEl && status.isLocked) {
      const mins = Math.ceil(status.remainingMs / 60000);
      warningEl.textContent = adminText(`Try again in ${mins} min.`,`جرّب تاني بعد ${mins} دقيقة.`);
      warningEl.classList.remove('hidden');
      pinInput.disabled = true;
      loginBtn.disabled = true;
    }
    pinInput.value = '';
    pinInput.focus();
  }
}

export async function unlockDashboard() {
  adminState.authenticated = true;
  const lock = document.getElementById('admin-lock-screen');
  const dash = document.getElementById('admin-dashboard-app');
  if (lock) lock.classList.add('hidden');
  if (dash) dash.classList.remove('hidden');

  await loadData();
  const tab=location.hash.slice(1);
  switchTab(adminTabs.includes(tab)?tab:adminState.currentTab,true);
}

export function lockAdmin() {
  adminLogout();
  adminState.authenticated = false;
  showLockScreen();
}

function setupInactivityMonitor() {
  let lastCheckedAt = 0;
  const checkSession = async () => {
    if (!adminState.authenticated) return;
    const now = Date.now();
    if (now - lastCheckedAt < 5000) return;
    lastCheckedAt = now;
    const ok = await verifyAdminSession();
    if (!ok) {
      lockAdmin();
      showAdminToast('تم إنهاء الجلسة تلقائياً أو انتهت صلاحية التوقيع', 'warning');
    }
  };

  const events = ['mousedown', 'keydown', 'scroll', 'touchstart'];
  events.forEach(evt => {
    window.addEventListener(evt, checkSession, { passive: true });
  });

  setInterval(async () => {
    if (adminState.authenticated) {
      const ok = await verifyAdminSession();
      if (!ok) {
        lockAdmin();
        showAdminToast('تم إنهاء الجلسة تلقائياً بسبب انتهاء الصلاحية', 'warning');
      }
    }
  }, 60000);
}

function setupCrossTabSync() {
  setupAuthSync(() => {
    if (adminState.authenticated) {
      adminState.authenticated = false;
      showLockScreen();
      showAdminToast('تم تسجيل الخروج من جلسة الإدارة في علامة تبويب أخرى', 'warning');
    }
  });

  window.addEventListener('storage', async (e) => {
    if (e.key && e.key.startsWith('stickify21_')) {
      if (adminState.authenticated) {
        await loadData();
      }
    }
  });
}

// ==========================================
// DATA LOADING
// ==========================================
export async function loadData() {
  adminState.orders = await storage.getOrders();
  adminState.products = await storage.getProducts();
  adminState.categories = await storage.getCategories();
  adminState.categories.push(...COLLECTIONS.filter(entry=>!adminState.categories.some(category=>category.id===entry.id))
    .map(({id,key})=>({id,nameEn:EN[key],nameAr:AR[key],storefrontCollection:true})));
  const collectionOrder=new Map(COLLECTIONS.map((entry,index)=>[entry.id,index+100]));
  const categoryOrder=category=>category.storefrontOrder??collectionOrder.get(category.id)??200;
  adminState.categories.sort((a,b)=>categoryOrder(a)-categoryOrder(b));
  adminState.coupons = await storage.getCoupons();
  adminState.settings = await storage.getSettings();
  adminState.showcase = await storage.getShowcase();
  adminState.customRequests = await storage.getCustomPrintRequests();

  renderAll();
}

function renderAll() {
  renderOrders();
  renderCustomRequests();
  renderProducts();
  renderCategories();
  renderCoupons();
  mountCatalogPricing(document.getElementById('catalog-pricing-settings'),{
    settings:adminState.settings,
    products:adminState.products,
    categories:adminState.categories,
    save:async catalogPricing=>{
      await saveOwnerSettings(latest=>({...latest,catalogPricing}));
      renderProducts();
    },
  });
  renderAdminShowcase();
  renderSettings();
  renderDashboardAnalytics();
  renderStockAlerts();
  renderStorageUsageMeter();
  checkBackupReminder();
  updateBadges();
}

// Tab Switching
export function switchTab(tabName,replaceHistory=false) {
  if (tabName === 'catalog') tabName = 'products';
  if (!adminTabs.includes(tabName)) return;
  adminState.currentTab = tabName;
  adminTabs.forEach(t => {
    const section = document.getElementById(`tab-${t}`);
    const btn = document.getElementById(`tab-btn-${t}`) || (t === 'products' ? document.getElementById('tab-btn-catalog') : null);
    if (section && btn) {
      section.classList.toggle('hidden', t !== tabName);
      btn.classList.toggle('active', t === tabName);
      btn.classList.toggle('text-zinc-600', t !== tabName);
      if (t===tabName) btn.setAttribute('aria-current','page');
      else btn.removeAttribute('aria-current');
    }
  });
  const title=document.getElementById('admin-workspace-title');
  title.textContent=document.querySelector('#tab-btn-'+tabName+' [data-admin-ar]').textContent;
  const nav=document.getElementById('admin-navigation');
  if (nav.hasAttribute('data-open')) {
    nav.removeAttribute('data-open');
    document.getElementById('admin-menu-toggle').setAttribute('aria-expanded','false');
    title.focus({preventScroll:true});
  }
  if (location.hash!=='#'+tabName) {
    if (replaceHistory) history.replaceState(null,'','#'+tabName);
    else history.pushState(null,'','#'+tabName);
  }
  if (tabName==='policies') mountPolicyEditor(document.getElementById('policy-editor'),()=>adminState.settings,saveOwnerSettings);
  if (tabName === 'dashboard') {
    renderDashboardAnalytics();
    renderStockAlerts();
  }
}

function updateBadges() {
  const oBadge = document.getElementById('orders-count-badge');
  const pBadge = document.getElementById('products-count-badge');
  const catBadge = document.getElementById('categories-count-badge');
  const cBadge = document.getElementById('coupons-count-badge');
  const catAdminBadge = document.getElementById('categories-admin-badge');
  const couponsActiveCount = document.getElementById('coupons-active-count');
  const scBadge = document.getElementById('showcase-count-badge');
  
  if (oBadge) oBadge.innerText = adminState.orders.length;
  if (pBadge) pBadge.innerText = adminState.products.length;
  if (catBadge) catBadge.innerText = adminState.categories.length;
  if (cBadge) cBadge.innerText = adminState.coupons.length;
  if (scBadge && adminState.showcase) scBadge.innerText = adminState.showcase.length;
  if (catAdminBadge) catAdminBadge.innerText = `${adminState.categories.length} أقسام`;
  if (couponsActiveCount) couponsActiveCount.innerText =
    `${adminState.coupons.filter(c=>couponAvailability(c,adminState.orders).status==='active').length} active`;
}

// ==========================================
// ORDERS CONTROLLER
// ==========================================
function orderLang() {
  return document.documentElement.lang === 'ar' ? 'ar' : 'en';
}
const orderText = (english, arabic) => orderLang() === 'ar' ? arabic : english;
const orderLocale = () => orderText('en-EG', 'ar-EG');
const orderMoney = value => new Intl.NumberFormat(orderLocale(), { style: 'currency', currency: 'EGP' }).format(Number(value) || 0);
const orderDate = order => new Date(order.date || order.createdAt || '');
const orderPhone = value => String(value ?? '').replace(/[٠-٩۰-۹]/g, digit => /[٠-٩]/.test(digit) ? digit.charCodeAt(0) - 1632 : digit.charCodeAt(0) - 1776).replace(/\D/g, '');
const orderArg = value => escapeHtml(JSON.stringify(String(value)));
const statusEnglish = { pending: 'Pending', awaiting_confirmation: 'Awaiting confirmation', confirmed: 'Confirmed', preparing: 'In preparation', ready: 'Ready to dispatch', shipped: 'Shipped', completed: 'Delivered', cancelled: 'Cancelled' };
const statusLabel = key => orderText(statusEnglish[key] || key, ORDER_STATUSES[key]?.labelAr || key);
const snapshotName = line => orderText(line.nameEn, line.nameAr) || line.name || line.nameEn || line.nameAr || line.sku || '—';
const finishName = finish => ({ matte: orderText('Matte', 'مطفي'), glossy: orderText('Glossy', 'لامع') })[finish] || finish;
const sizeName = key => {
  const size = CONFIG.STICKER_SIZES.find(size => size.key === key);
  return size ? orderText(size.labelEn, size.labelAr) || key : key;
};

function localizeOrderMarkup() {
  if (orderLang() === 'ar') return;
  document.querySelectorAll('[data-order-en]').forEach(el => { el.textContent = el.dataset.orderEn; });
  for (const attribute of ['placeholder', 'aria-label', 'alt', 'title']) {
    document.querySelectorAll(`[data-order-${attribute}]`).forEach(el => el.setAttribute(attribute, el.getAttribute(`data-order-${attribute}`)));
  }
}

function paymentStatus(order) {
  const status = order.payment?.status || order.paymentDetails?.status || order.paymentStatus;
  if (['rejected', 'failed'].includes(status)) return 'rejected';
  if (order.paymentVerified || order.payment?.verified || order.paymentDetails?.verified || ['verified', 'paid'].includes(status)) return 'verified';
  if (getPaymentMethod(order) === 'cod' || ['unpaid', 'uncollected'].includes(status)) return 'unpaid';
  if (['proof_received', 'under_review'].includes(status) || (!status && (order.paymentProof || order.payment?.proofDataUrl || order.payment?.proof))) return 'proof_received';
  return 'pending_proof';
}

const paymentLabel = status => ({
  unpaid: orderText('Unpaid', 'غير مدفوع'), pending_proof: orderText('Awaiting receipt', 'بانتظار الإشعار'),
  proof_received: orderText('Receipt under review', 'إيصال قيد المراجعة'), verified: orderText('Payment received', 'تم استلام الدفعة'),
  rejected: orderText('Rejected', 'مرفوض')
})[status];
const needsReceiptReview = order => !['cancelled', 'completed'].includes(normalizeStatusKey(order.status)) && paymentStatus(order) === 'proof_received';

function statusOptions(current) {
  return Object.keys(ORDER_STATUSES).map(key => `<option value="${key}" ${key === current ? 'selected' : ''} ${!isValidStatusTransition(current, key) ? 'disabled' : ''}>${escapeHtml(statusLabel(key))}</option>`).join('');
}

let visibleOrderIds = [];

export function renderOrders() {
  const container = document.getElementById('orders-list-container');
  if (!container) return;
  localizeOrderMarkup();
  populateGovernorateFilter();
  const now = new Date();
  const quick = {
    all: () => true,
    today: order => orderDate(order).toDateString() === now.toDateString(),
    needs_preparing: order => normalizeStatusKey(order.status) === 'confirmed',
    needs_shipping: order => normalizeStatusKey(order.status) === 'ready',
    unverified_payment: needsReceiptReview
  };
  for (const [key, matches] of Object.entries(quick)) {
    const count = document.getElementById(`qf-count-${key}`);
    if (count) count.textContent = adminState.orders.filter(matches).length;
  }
  const { search, status, governorate, date, sort } = adminState.orderFilters;
  const query = search.toLocaleLowerCase();
  const digits = orderPhone(search);
  const searchByPhone = digits && /^[+\d٠-٩۰-۹\s().-]+$/.test(search);
  const filters = {
    today: quick.today,
    last7: order => now - orderDate(order) >= 0 && now - orderDate(order) <= 7 * 86400000,
    month: order => orderDate(order).getMonth() === now.getMonth() && orderDate(order).getFullYear() === now.getFullYear()
  };
  const sorters = {
    oldest: (a, b) => (orderDate(a).getTime() || 0) - (orderDate(b).getTime() || 0),
    'total-desc': (a, b) => (Number(b.total) || 0) - (Number(a.total) || 0),
    'total-asc': (a, b) => (Number(a.total) || 0) - (Number(b.total) || 0),
    newest: (a, b) => (orderDate(b).getTime() || 0) - (orderDate(a).getTime() || 0)
  };
  const filtered = adminState.orders.filter(quick[adminState.orderQuickFilter] || quick.all).filter(order => {
    const customer = order.customer || {};
    return (!search || [order.id, order.trackingNumber, customer.name, customer.phone].some(value => String(value ?? '').toLocaleLowerCase().includes(query))
      || (searchByPhone && orderPhone(customer.phone).includes(digits)))
      && (status === 'all' || normalizeStatusKey(order.status) === status)
      && (governorate === 'all' || governorateKey(customer) === governorate)
      && (!filters[date] || filters[date](order));
  }).sort(sorters[sort] || sorters.newest);
  visibleOrderIds = filtered.map(order => order.id);
  updateBulkBarState();

  const pagination = document.getElementById('orders-pagination-container');
  if (!filtered.length) {
    const message = adminState.orders.length ? orderText('No orders match these filters.', 'لا توجد طلبات تطابق الفلاتر.') : orderText('Orders will appear here after a demo checkout or import.', 'تظهر الطلبات هنا بعد إتمام عملية دفع تجريبية أو استيراد طلب.');
    container.innerHTML = `<p class="text-center py-10 bg-zinc-50 rounded-2xl border border-zinc-200 text-sm text-zinc-600">${message}</p>`;
    if (pagination) pagination.innerHTML = '';
    return;
  }

  const pageSize = adminState.ordersPageSize;
  const totalPages = Math.ceil(filtered.length / pageSize);
  const page = adminState.ordersPage = Math.min(Math.max(1, adminState.ordersPage), totalPages);
  const start = (page - 1) * pageSize;
  container.innerHTML = filtered.slice(start, start + pageSize).map(order => {
    const id = orderArg(order.id);
    const status = normalizeStatusKey(order.status);
    const statusStyle = ORDER_STATUSES[status]?.badgeClass || '';
    const next = getNextLogicalStep(status);
    const customer = order.customer || {};
    const bundleLines = normalizeOrderLines(order).filter(line => line.type === 'pack');
    const checked = adminState.selectedOrderIds.has(order.id);
    return `
      <div class="bg-zinc-50 rounded-2xl border border-zinc-200 p-4 grid gap-3 ${checked ? 'ring-2 ring-[#FF5000]' : ''}">
        <div class="flex flex-wrap items-center gap-2">
          <input type="checkbox" ${checked ? 'checked' : ''} aria-label="${orderText('Select order', 'تحديد الطلب')} ${escapeHtml(order.id)}" onchange="toggleOrderSelect(${id}, this.checked)">
          <bdi class="font-mono font-black">#${escapeHtml(order.id)}</bdi>
          <span class="px-2 py-1 text-[11px] font-bold rounded-full border ${statusStyle}">${escapeHtml(statusLabel(status))}</span>
          <span class="text-xs text-zinc-600">${escapeHtml(orderDate(order).toLocaleString(orderLocale()))}</span>
          <strong class="ms-auto text-sm font-mono text-[#FF5000]">${orderMoney(order.total)}</strong>
        </div>
        <div class="text-xs text-zinc-600 flex flex-wrap gap-x-3 gap-y-1">
          <strong class="text-zinc-900">${escapeHtml(customer.name || '—')}</strong>
          <bdi>${escapeHtml(customer.phone || '—')}</bdi>
          <span>${escapeHtml(governorateName(customer))}</span>
          <span>${escapeHtml(formatPayment(order, orderLang()))} · ${escapeHtml(paymentLabel(paymentStatus(order)))}</span>
          ${order.couponCode ? `<bdi>${orderText('Coupon', 'كوبون')} ${escapeHtml(order.couponCode)}</bdi>` : ''}
        </div>
        ${bundleLines.length ? `<details class="text-xs"><summary class="cursor-pointer font-bold text-zinc-700">${orderText('Bundle contents', 'محتويات الباقة')}</summary><ul class="ps-4 pt-1 list-disc">${bundleLines.flatMap(line => line.items || []).map(item => `<li>${escapeHtml(snapshotName(item))} · ${escapeHtml(item.sku || '—')} · ${escapeHtml(sizeName(item.sizeKey) || '—')}</li>`).join('')}</ul></details>` : ''}
        <div class="flex flex-wrap gap-2 items-center text-xs">
          <button type="button" onclick="openOrderDetailModal(${id})" class="px-3 py-2 rounded-xl bg-zinc-900 text-white font-bold">${orderText('View details', 'عرض التفاصيل')}</button>
          ${next ? `<button type="button" onclick="handleQuickNextStep(${id}, '${next.target}')" class="quick-next-step-btn px-3 py-2 rounded-xl font-bold ${next.btnClass}">${next.label}</button>` : ''}
          <a href="packing-slip.html?id=${encodeURIComponent(order.id)}&amp;lang=${orderLang()}" target="_blank" rel="noopener" class="px-3 py-2 rounded-xl bg-white border border-zinc-200 font-bold">${orderText('Packing slip', 'إذن التجهيز')}</a>
          <select id="status-select-${escapeHtml(order.id)}" aria-label="${orderText('Update status', 'تحديث الحالة')}" onchange="handleOrderStatusChange(${id}, this.value)" class="px-3 py-2 rounded-xl bg-white border border-zinc-200">${statusOptions(status)}</select>
        </div>
      </div>`;
  }).join('');

  if (pagination) pagination.innerHTML = totalPages > 1 ? `
    <div id="orders-pagination-bar" class="flex flex-wrap justify-between items-center gap-2 text-xs">
      <span>${orderText('Showing', 'عرض')} ${start + 1}–${Math.min(start + pageSize, filtered.length)} / ${filtered.length}</span>
      <div class="flex items-center gap-2">
        <button type="button" id="orders-prev-page-btn" onclick="goToOrdersPage(${page - 1})" class="px-3 py-2 border border-zinc-200 rounded-xl disabled:opacity-50" ${page <= 1 ? 'disabled' : ''}>${orderText('Previous', 'السابق')}</button>
        <span>${page} / ${totalPages}</span>
        <button type="button" id="orders-next-page-btn" onclick="goToOrdersPage(${page + 1})" class="px-3 py-2 border border-zinc-200 rounded-xl disabled:opacity-50" ${page >= totalPages ? 'disabled' : ''}>${orderText('Next', 'التالي')}</button>
      </div>
    </div>` : '';
}

export function goToOrdersPage(pageNum) {
  adminState.ordersPage = Math.max(1, parseInt(pageNum, 10) || 1);
  renderOrders();
}

function normalizeStatusKey(status) {
  if (status === 'new') return 'pending';
  if (status === 'delivered') return 'completed';
  return Object.keys(ORDER_STATUSES).find(key => ORDER_STATUSES[key].labelAr === status) || String(status || 'pending');
}

function governorateRecord(customer) {
  const value = customer.destination || customer.governorateId || customer.governorate || customer.city;
  return CONFIG.GOVERNORATES.find(gov => [gov.id, gov.key, gov.nameAr, GOV_EN_MAP[gov.nameAr]].includes(value) && value);
}

function governorateKey(customer) {
  return governorateRecord(customer)?.nameAr || customer.governorate || customer.city || customer.governorateId || '';
}

function governorateName(customer) {
  const record = governorateRecord(customer);
  return (record && orderText(GOV_EN_MAP[record.nameAr], record.nameAr)) || customer.governorate || customer.city || customer.governorateId || '—';
}

function populateGovernorateFilter() {
  const select = document.getElementById('order-filter-gov');
  if (!select) return;
  const entries = new Map(CONFIG.GOVERNORATES.map(record => [record.nameAr, orderText(GOV_EN_MAP[record.nameAr], record.nameAr)]));
  for (const order of adminState.orders) {
    const customer = order.customer || {};
    const key = governorateKey(customer);
    if (key) entries.set(key, governorateName(customer));
  }
  select.replaceChildren(select.options[0], ...Array.from(entries, ([key, name]) => new Option(name || key, key)));
  select.value = adminState.orderFilters.governorate;
}

export function handleOrderFilterChange() {
  adminState.orderFilters = {
    search: document.getElementById('order-search-input').value.trim(),
    status: document.getElementById('order-filter-status').value,
    governorate: document.getElementById('order-filter-gov').value,
    date: document.getElementById('order-filter-date').value,
    sort: document.getElementById('order-sort').value
  };
  adminState.ordersPage = 1;
  renderOrders();
}

export function resetOrderFilters() {
  for (const [id, value] of Object.entries({ 'order-search-input': '', 'order-filter-status': 'all', 'order-filter-gov': 'all', 'order-filter-date': 'all', 'order-sort': 'newest' })) {
    document.getElementById(id).value = value;
  }
  setOrdersQuickFilter('all', false);
  handleOrderFilterChange();
}

export function setOrdersQuickFilter(filterKey, render = true) {
  adminState.orderQuickFilter = filterKey;
  adminState.ordersPage = 1;
  document.querySelectorAll('#orders-quick-filter-tabs button').forEach(button => {
    const selected = button.dataset.quickFilter === filterKey;
    button.setAttribute('aria-pressed', String(selected));
    for (const cls of ['active', 'bg-zinc-900', 'text-white']) button.classList.toggle(cls, selected);
    for (const cls of ['bg-zinc-100', 'text-zinc-700']) button.classList.toggle(cls, !selected);
  });
  if (render) renderOrders();
}

export function toggleOrderSelect(orderId, checked) {
  if (checked) adminState.selectedOrderIds.add(orderId);
  else adminState.selectedOrderIds.delete(orderId);
  updateBulkBarState();
}

export function toggleSelectAllOrders(checked) {
  if (checked) visibleOrderIds.forEach(id => adminState.selectedOrderIds.add(id));
  else adminState.selectedOrderIds.clear();
  renderOrders();
}

function updateBulkBarState() {
  const count = adminState.selectedOrderIds.size;
  const selectedVisible = visibleOrderIds.filter(id => adminState.selectedOrderIds.has(id)).length;
  const selectAll = document.getElementById('orders-select-all');
  document.getElementById('orders-bulk-bar').classList.toggle('hidden', count === 0);
  document.getElementById('bulk-selected-count').textContent = orderText(`${count} selected`, `${count} محدد`);
  selectAll.checked = selectedVisible > 0 && selectedVisible === visibleOrderIds.length;
  selectAll.indeterminate = count > 0 && !selectAll.checked;
}

// Bulk Actions
export function exportOrdersCsv(ordersToExport = null) {
  const orders = ordersToExport && ordersToExport.length > 0 ? ordersToExport : adminState.orders;
  if (!orders || orders.length === 0) {
    showAdminToast(orderText('No orders to export.', 'لا توجد طلبات لتصديرها.'), 'warning');
    return;
  }

  const headers = orderText(['Order ID', 'Date', 'Customer', 'Phone', 'Governorate', 'Address', 'Order status', 'Payment method', 'Order total (EGP)', 'Coupon', 'Line count', 'Customer notes'], [
    'رقم الطلب',
    'التاريخ',
    'اسم العميل',
    'رقم الهاتف',
    'المحافظة',
    'العنوان التفصيلي',
    'حالة الطلب',
    'طريقة الدفع',
    'إجمالي الطلب (ج.م)',
    'كود الخصم',
    'عدد العناصر',
    'ملاحظات العميل'
  ]);

  function formatCsvCell(str) {
    if (str === null || str === undefined) return '""';
    let s = String(str);
    // F-03: Neutralize CSV formula injection (DDE / spreadsheet formulas) across ALL columns
    if (/^[=+\-@\t\r]/.test(s)) {
      s = `'${s}`;
    }
    const clean = s.replace(/"/g, '""');
    return `"${clean}"`;
  }

  const rows = orders.map(o => {
    const currentKey = normalizeStatusKey(o.status);
    return [
      formatCsvCell(o.id),
      formatCsvCell(o.date || new Date().toISOString().slice(0, 10)),
      formatCsvCell(o.customer?.name || ''),
      formatCsvCell(o.customer?.phone || ''),
      formatCsvCell(o.customer?.governorate || o.customer?.city || ''),
      formatCsvCell(o.customer?.address || ''),
      formatCsvCell(statusLabel(currentKey)),
      formatCsvCell(formatPayment(o, orderLang())),
      formatCsvCell(o.total || 0),
      formatCsvCell(o.couponCode || ''),
      formatCsvCell(normalizeOrderLines(o).length),
      formatCsvCell(o.customer?.notes || '')
    ].join(',');
  });

  const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
  window.__lastExportedCsv = csvContent;

  if (!navigator.webdriver) {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `stickify21_orders_${dateStr}.csv`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      } catch (e) {}
    }, 1000);
  }
  showAdminToast(orderText(`Exported ${orders.length} orders as CSV.`, `تم تصدير ${orders.length} طلب إلى ملف CSV.`));
}

export function exportSelectedOrdersCsv() {
  const selected = adminState.orders.filter(o => adminState.selectedOrderIds.has(o.id));
  if (selected.length === 0) {
    showAdminToast(orderText('Select at least one order to export.', 'حدد طلباً واحداً على الأقل للتصدير.'), 'warning');
    return;
  }
  exportOrdersCsv(selected);
}

export async function bulkUpdateOrderStatus(newStatus) {
  if (newStatus !== 'confirmed') return;
  const selected = adminState.orders.filter(order => adminState.selectedOrderIds.has(order.id));
  const eligible = selected.filter(order => ['pending', 'awaiting_confirmation'].includes(normalizeStatusKey(order.status)));
  if (!eligible.length) {
    showAdminToast(orderText('Select orders awaiting confirmation.', 'حدد الطلبات التي تنتظر التأكيد.'), 'warning');
    return;
  }
  if (!confirm(orderText(`Confirm ${eligible.length} selected orders?`, `هل تريد تأكيد ${eligible.length} من الطلبات المحددة؟`))) return;
  let updated = 0;
  for (const order of eligible) {
    try {
      await storage.editOrder(order.id, saved => nextOrderState(saved, normalizeStatusKey(order.status), 'confirmed',
        orderText('Confirmed through bulk action.', 'تم تأكيد الطلب ضمن إجراء جماعي.')));
      updated++;
    } catch (error) {
      console.warn('Could not confirm order', error);
    }
  }
  adminState.selectedOrderIds.clear();
  await loadData();
  showAdminToast(orderText(`${updated} confirmed. ${selected.length - updated} skipped.`, `تم تأكيد ${updated} وتخطي ${selected.length - updated}.`));
}

export function batchPrintSelectedSlips() {
  const selectedIds = Array.from(adminState.selectedOrderIds);
  if (selectedIds.length === 0) {
    showAdminToast(orderText('Select at least one order to print.', 'حدد طلباً واحداً على الأقل للطباعة.'), 'warning');
    return;
  }
  const url = `packing-slip.html?ids=${encodeURIComponent(selectedIds.join(','))}&lang=${orderLang()}`;
  window.open(url, '_blank');
}

function nextOrderState(order, from, target, note) {
  const current = normalizeStatusKey(order.status);
  if (current !== from || current === target || !isValidStatusTransition(current, target)) {
    throw Error(orderText('The status changed. Refresh the order and try again.', 'تغيرت حالة الطلب. حدّث الطلب وأعد المحاولة.'));
  }
  return applyStatusTransition({ ...order, status: current }, target, note);
}

export async function handleOrderStatusChange(orderId, targetKey, quick = false) {
  const order = adminState.orders.find(row => row.id === orderId);
  if (!order) return;
  const current = normalizeStatusKey(order.status);
  const select = document.getElementById(`status-select-${orderId}`);
  if (select) select.value = current;
  if (current === targetKey) return;
  if (!isValidStatusTransition(current, targetKey)) {
    showAdminToast(orderText('This status change is unavailable.', 'تغيير الحالة هذا غير متاح.'), 'error');
    return;
  }
  if (targetKey === 'cancelled') return promptCancelOrder(orderId);
  if (targetKey === 'shipped') return openShippingDispatchModal(orderId);
  if (targetKey === 'confirmed' && !confirm(orderText(`Confirm order #${orderId}?`, `هل تريد تأكيد الطلب #${orderId}؟`))) return;
  if (targetKey === 'completed' && !confirm(orderText(`Mark #${orderId} as delivered?`, `هل تريد تسجيل تسليم الطلب #${orderId}؟`))) return;
  try {
    const updated = await storage.editOrder(orderId, saved => nextOrderState(saved, current, targetKey,
      orderText(`Changed status to ${statusLabel(targetKey)}.`, `تغيير الحالة إلى ${statusLabel(targetKey)}.`)));
    await loadData();
    if (quick) startStatusUndoToast(order, updated);
    else showAdminToast(orderText(`Order #${orderId} updated.`, `تم تحديث الطلب #${orderId}.`));
  } catch (error) {
    showAdminToast(error.message || orderText('Could not update the order.', 'تعذر تحديث الطلب.'), 'error');
  }
}

export async function promptCancelOrder(orderId) {
  const order = adminState.orders.find(row => row.id === orderId);
  const current = normalizeStatusKey(order?.status);
  if (!order || current === 'cancelled' || !isValidStatusTransition(current, 'cancelled')) return;
  const reason = prompt(orderText(`Cancel order #${orderId}? Enter a reason to confirm.`, `هل تريد إلغاء الطلب #${orderId}؟ اكتب السبب للتأكيد.`));
  if (reason === null) return;
  if (!reason.trim()) {
    showAdminToast(orderText('Enter a cancellation reason.', 'أدخل سبب الإلغاء.'), 'warning');
    return;
  }
  try {
    await storage.editOrder(orderId, saved => nextOrderState(saved, current, 'cancelled', reason.trim().slice(0, 500)));
    await loadData();
    showAdminToast(orderText(`Order #${orderId} cancelled.`, `تم إلغاء الطلب #${orderId}.`));
  } catch (error) {
    showAdminToast(error.message || orderText('Could not cancel the order.', 'تعذر إلغاء الطلب.'), 'error');
  }
}

let undoState = null;
let currentShippingOrderId = null;

export function getNextLogicalStep(status) {
  const next = {
    pending: ['confirmed', orderText('Confirm order', 'تأكيد الطلب'), 'bg-blue-600 hover:bg-blue-700 text-white'],
    awaiting_confirmation: ['confirmed', orderText('Confirm order', 'تأكيد الطلب'), 'bg-blue-600 hover:bg-blue-700 text-white'],
    confirmed: ['preparing', orderText('Start preparation', 'بدء التجهيز'), 'bg-purple-600 hover:bg-purple-700 text-white'],
    preparing: ['ready', orderText('Mark ready', 'تم التجهيز'), 'bg-teal-600 hover:bg-teal-700 text-white'],
    ready: ['shipped', orderText('Dispatch order', 'شحن الطلب'), 'bg-indigo-600 hover:bg-indigo-700 text-white'],
    shipped: ['completed', orderText('Mark delivered', 'تم التسليم'), 'bg-emerald-600 hover:bg-emerald-700 text-white']
  }[normalizeStatusKey(status)];
  return next ? { target: next[0], label: next[1], btnClass: next[2] } : null;
}

export function startStatusUndoToast(previous, updated) {
  dismissStatusUndoToast();
  const toast = document.getElementById('status-undo-toast');
  const timer = document.getElementById('status-undo-timer');
  document.getElementById('status-undo-text').textContent = orderText(`Status updated to ${statusLabel(updated.status)}.`, `تم تحديث الحالة إلى ${statusLabel(updated.status)}.`);
  let seconds = 10;
  timer.textContent = seconds;
  toast.classList.remove('hidden');
  const interval = setInterval(() => {
    timer.textContent = --seconds;
    if (!seconds) dismissStatusUndoToast();
  }, 1000);
  undoState = { previous, updated, interval };
}

export function dismissStatusUndoToast() {
  clearInterval(undoState?.interval);
  undoState = null;
  const toast = document.getElementById('status-undo-toast');
  const focused = toast.contains(document.activeElement);
  toast.classList.add('hidden');
  if (focused) {
    const dialog = toast.closest('[role="dialog"]');
    (dialog?.querySelector('button') || document.getElementById('admin-workspace-title')).focus();
  }
}

export async function handleUndoStatusChange() {
  if (!undoState) return;
  const { previous, updated } = undoState;
  dismissStatusUndoToast();
  try {
    await storage.editOrder(updated.id, saved => {
      if (saved.updatedAt !== updated.updatedAt || saved.status !== updated.status) throw Error(orderText('The order has changed since this update.', 'تغير الطلب بعد هذا التحديث.'));
      const status = normalizeStatusKey(previous.status);
      const timestamp = new Date().toISOString();
      return { ...saved, status, updatedAt: timestamp, courier: previous.courier, trackingNumber: previous.trackingNumber,
        statusHistory: [...saved.statusHistory, { status, timestamp, note: orderText('Admin undid the status change.', 'تراجعت الإدارة عن تغيير الحالة.') }] };
    });
    await loadData();
    if (currentShippingOrderId === updated.id) closeShippingDispatchModal();
    if (adminState.activeDetailOrderId === updated.id) openOrderDetailModal(updated.id);
    showAdminToast(orderText('Status change undone.', 'تم التراجع عن تغيير الحالة.'));
  } catch (error) {
    showAdminToast(error.message || orderText('Could not undo the change.', 'تعذر التراجع عن التحديث.'), 'error');
  }
}

export async function handleQuickNextStep(orderId, targetStatus) {
  await handleOrderStatusChange(orderId, targetStatus, true);
  if (targetStatus !== 'shipped' && adminState.activeDetailOrderId === orderId) openOrderDetailModal(orderId);
}

export function openShippingDispatchModal(orderId) {
  const order = adminState.orders.find(row => row.id === orderId);
  if (!order || normalizeStatusKey(order.status) !== 'ready') return;
  currentShippingOrderId = orderId;
  const select = document.getElementById('ship-courier-select');
  const custom = document.getElementById('ship-courier-custom');
  const match = [...select.options].find(option => option.value === order.courier || option.textContent === order.courier);
  select.value = match?.value || (order.courier ? 'other' : select.options[0].value);
  custom.value = select.value === 'other' ? order.courier : '';
  custom.classList.toggle('hidden', select.value !== 'other');
  document.getElementById('ship-modal-order-subtitle').textContent = `${order.id} · ${order.customer?.name || ''}`;
  document.getElementById('ship-tracking-input').value = order.trackingNumber || '';
  document.getElementById('confirm-ship-btn').disabled = false;
  document.getElementById('ship-whatsapp-link').classList.add('hidden');
  if (adminState.activeDetailOrderId === orderId) closeOrderDetailModal();
  openAdminOverlay('shipping-dispatch-modal', closeShippingDispatchModal, select);
}

export function closeShippingDispatchModal() {
  currentShippingOrderId = null;
  closeAdminOrderOverlay('shipping-dispatch-modal');
}

export function toggleCustomCourierInput(value) {
  const input = document.getElementById('ship-courier-custom');
  input.classList.toggle('hidden', value !== 'other');
  if (value === 'other') input.focus();
}

export async function confirmShippingDispatch() {
  const order = adminState.orders.find(row => row.id === currentShippingOrderId);
  if (!order || normalizeStatusKey(order.status) !== 'ready') return;
  const select = document.getElementById('ship-courier-select');
  const custom = document.getElementById('ship-courier-custom');
  const courier = select.value === 'other' ? custom.value.trim() : select.selectedOptions[0]?.textContent;
  const trackingNumber = document.getElementById('ship-tracking-input').value.trim();
  if (!courier) {
    showAdminToast(orderText('Enter a courier name.', 'أدخل اسم شركة الشحن.'), 'warning');
    custom.focus();
    return;
  }
  if (getPaymentMethod(order) !== 'cod' && paymentStatus(order) !== 'verified'
    && !confirm(orderText('The transfer is unverified. Dispatch anyway?', 'لم يتم التحقق من التحويل. هل تريد الشحن؟'))) return;
  const button = document.getElementById('confirm-ship-btn');
  button.disabled = true;
  try {
    const updated = await storage.editOrder(order.id, saved => nextOrderState({ ...saved, courier, trackingNumber }, 'ready', 'shipped',
      orderText(`Dispatched via ${courier}.`, `تم الشحن عبر ${courier}.`)));
    await loadData();
    if (currentShippingOrderId === order.id) renderDispatchDraft(updated);
    startStatusUndoToast(order, updated);
  } catch (error) {
    button.disabled = false;
    showAdminToast(error.message || orderText('Could not record dispatch.', 'تعذر تسجيل الشحن.'), 'error');
  }
}

function renderDispatchDraft(order) {
  const phone = orderPhone(order.customer?.phone);
  if (!phone) return;
  const number = phone.startsWith('0') ? `2${phone}` : phone.startsWith('20') ? phone : `20${phone}`;
  const url = new URL(`index.html#/track/${encodeURIComponent(order.id)}`, window.location.href).href;
  const { courier, trackingNumber } = order;
  const arabic = (order.customerLanguage || order.lang || orderLang()) === 'ar';
  const message = arabic
    ? `تم شحن طلبك ${order.id} من STICKIFY 21 عبر ${courier}.${trackingNumber ? `\nرقم التتبع ${trackingNumber}` : ''}\n${url}`
    : `Your STICKIFY 21 order ${order.id} has shipped via ${courier}.${trackingNumber ? `\nTracking number ${trackingNumber}` : ''}\n${url}`;
  const link = document.getElementById('ship-whatsapp-link');
  link.href = `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
  link.classList.remove('hidden');
}

// ==========================================
// PACK CONTENTS EXPAND & PASSCODE (R1, R11)
// ==========================================
export function toggleOrderPacksExpand(orderId) {
  const expandEl = document.getElementById(`order-packs-expand-${orderId}`);
  const arrowEl = document.getElementById(`pack-arrow-${orderId}`);
  if (!expandEl) return;
  if (expandEl.classList.contains('hidden')) {
    expandEl.classList.remove('hidden');
    if (arrowEl) arrowEl.classList.add('rotate-180');
  } else {
    expandEl.classList.add('hidden');
    if (arrowEl) arrowEl.classList.remove('rotate-180');
  }
}

export async function handleChangePasscode(e) {
  if (e) e.preventDefault();
  const oldInput = document.getElementById('change-old-passcode');
  const newInput = document.getElementById('change-new-passcode');
  if (!oldInput || !newInput) return;

  const oldPass = oldInput.value.trim();
  const newPass = newInput.value.trim();

  if (!oldPass || !newPass) {
    showAdminToast('يرجى ملء جميع الحقول المطلوبة', 'error');
    return;
  }
  if (newPass.length < 4) {
    showAdminToast('رمز الدخول الجديد يجب ألا يقل عن 4 أحرف/أرقام', 'error');
    return;
  }

  const res = await changeAdminPasscode(oldPass, newPass);
  if (res.success) {
    showAdminToast('تم تغيير رمز الدخول بنجاح! احفظ الرمز الجديد');
    oldInput.value = '';
    newInput.value = '';
  } else {
    showAdminToast(res.error || 'فشل تغيير رمز الدخول', 'error');
  }
}

// ==========================================
// ORDER DETAILS MODAL / DRAWER
// ==========================================
function renderInternalOrderNotes(order) {
  const container = document.getElementById('modal-internal-notes');
  const notes = Array.isArray(order.internalNotes) ? order.internalNotes : [];
  container.innerHTML = notes.map(entry => `<li class="bg-white rounded-lg p-2 border border-zinc-200">
    <time class="text-zinc-500">${escapeHtml(new Date(entry.timestamp).toLocaleString(orderLocale()))}</time>
    <p class="whitespace-pre-wrap break-words">${escapeHtml(entry.text)}</p>
  </li>`).join('');
}

export async function saveInternalOrderNote(event) {
  event.preventDefault();
  const orderId = adminState.activeDetailOrderId;
  const input = document.getElementById('modal-internal-note-input');
  const button = document.getElementById('modal-internal-note-save');
  const text = input.value.trim();
  if (!orderId || !text || button.disabled) return;
  button.disabled = true;
  try {
    const updated = await storage.editOrder(orderId, order => ({ ...order,
      internalNotes: [...(Array.isArray(order.internalNotes) ? order.internalNotes : []), { text: text.slice(0, 2000), timestamp: new Date().toISOString() }]
    }));
    await loadData();
    if (adminState.activeDetailOrderId === orderId) {
      input.value = '';
      renderInternalOrderNotes(updated);
    }
  } catch {
    showAdminToast(orderText('Could not save the note.', 'تعذر حفظ الملاحظة.'), 'error');
  } finally {
    button.disabled = false;
  }
}

function orderVariant(line) {
  return [sizeName(line.sizeKey || line.size), finishName(line.finish)].filter(Boolean).join(' · ');
}

function orderItemDetails(order, lines) {
  const renderItem = line => {
    const image = sanitizeUrl(line.image);
    const quantity = line.quantity ?? line.qty ?? 1;
    return `<div class="flex gap-2 items-start min-w-0">
      ${image ? `<img src="${escapeHtml(image)}" alt="" class="w-10 h-10 rounded object-contain">` : ''}
      <div class="min-w-0 break-words">
        <h5 class="font-bold text-zinc-900">${escapeHtml(snapshotName(line))}</h5>
        <span class="text-zinc-600"><bdi>${escapeHtml(line.sku || '—')}</bdi>${orderVariant(line) ? ` · ${escapeHtml(orderVariant(line))}` : ''} · ×${escapeHtml(quantity)}</span>
      </div>
    </div>`;
  };
  return lines.map(line => {
    if (line.type === 'pack') {
      const discount = Number(line.discountRate) || 0;
      return `<article class="bg-zinc-50 border border-zinc-200 rounded-2xl p-3 space-y-2">
        <div class="flex flex-wrap justify-between gap-2 font-bold">
          <span>${orderText('Sticker bundle', 'باقة استيكرات')} · ${escapeHtml(line.size || line.items?.length || '—')} · ${Math.round(discount > 1 ? discount : discount * 100)}% ${orderText('off', 'خصم')}</span>
          <span>${orderMoney(line.total ?? line.packPrice)}</span>
        </div>
        ${(line.items || []).map(sub => `<div class="pack-sub-item bg-white border border-zinc-200 rounded-xl p-2" data-pack-item>${renderItem(sub)}</div>`).join('')}
      </article>`;
    }
    const specification = line.type === 'custom_print' ? line.custom : null;
    const total = line.total ?? (Number(line.unitPrice ?? line.price) || 0) * (line.quantity ?? line.qty ?? 1);
    return `<article class="bg-white border border-zinc-200 rounded-2xl p-3 space-y-2">
      <div class="flex items-start justify-between gap-3">${renderItem(line)}<strong class="shrink-0">${orderMoney(total)}</strong></div>
      ${specification ? `<dl class="grid grid-cols-2 sm:grid-cols-3 gap-2 bg-zinc-50 rounded-xl p-3">
        ${[
          [orderText('Dimensions', 'الأبعاد'), `${specification.width ?? '—'} × ${specification.height ?? '—'} ${orderText('cm', 'سم')}`],
          [orderText('Print quantity', 'كمية الطباعة'), specification.printQuantity ?? specification.quantity],
          [orderText('Material', 'الخامة'), specification.material],
          [orderText('Cut type', 'نوع القص'), specification.cut],
          [orderText('Finish', 'التشطيب'), finishName(specification.finish)],
          [orderText('Unit price', 'سعر القطعة'), orderMoney(specification.unitPrice)],
          [orderText('Setup fee', 'رسوم الإعداد'), orderMoney(specification.setup)],
          [orderText('Minimum adjustment', 'الفرق للحد الأدنى'), orderMoney(specification.minimumAdjustment)],
          [orderText('Artwork file', 'ملف التصميم'), specification.artworkName]
        ].map(([label, value]) => `<div><dt class="text-zinc-600">${label}</dt><dd class="font-bold break-words">${escapeHtml(value ?? '—')}</dd></div>`).join('')}
      </dl>${specification.artworkId ? `<button type="button" onclick="downloadOrderArtwork(${orderArg(order.id)}, ${orderArg(specification.artworkId)})" class="px-3 py-2 rounded-xl bg-zinc-900 text-white font-bold">${orderText('Download original artwork', 'تنزيل التصميم الأصلي')}</button>` : ''}` : ''}
    </article>`;
  }).join('');
}

export async function downloadOrderArtwork(orderId, assetId) {
  const order = adminState.orders.find(row => row.id === orderId);
  const artwork = normalizeOrderLines(order).find(line => line.custom?.artworkId === assetId)?.custom;
  if (!artwork) return;
  const blob = await storage.getAssetBlob(assetId).catch(() => null);
  if (!blob) {
    showAdminToast(orderText('The original artwork is unavailable in this browser.', 'التصميم الأصلي غير متوفر في هذا المتصفح.'), 'error');
    return;
  }
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = artwork.artworkName || 'print-artwork';
  link.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export function openOrderDetailModal(orderId) {
  const order = adminState.orders.find(row => row.id === orderId);
  if (!order) return;
  if (adminState.activeDetailOrderId !== orderId) document.getElementById('modal-internal-note-input').value = '';
  adminState.activeDetailOrderId = orderId;
  const customer = order.customer || {};
  const setText = (id, value) => { document.getElementById(id).textContent = value; };
  setText('modal-order-id', `#${order.id}`);
  setText('modal-order-date', orderDate(order).toLocaleString(orderLocale()));
  const current = normalizeStatusKey(order.status);
  const badge = document.getElementById('modal-order-status-badge');
  badge.textContent = statusLabel(current);
  badge.className = `px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${ORDER_STATUSES[current]?.badgeClass || ''}`;
  setText('modal-customer-name', customer.name || '—');
  const phone = orderPhone(customer.phone);
  const phoneLink = document.getElementById('modal-customer-phone');
  phoneLink.textContent = customer.phone || '—';
  if (phone) phoneLink.href = `tel:+${phone.startsWith('0') ? `2${phone}` : phone}`;
  else phoneLink.removeAttribute('href');
  setText('modal-customer-gov', governorateName(customer));
  setText('modal-customer-address', [customer.city !== customer.governorate ? customer.city : '', customer.address, customer.landmark].filter(Boolean).join(' · ') || '—');
  setText('modal-customer-notes', customer.notes || '');
  document.getElementById('modal-customer-notes-box').classList.toggle('hidden', !customer.notes);
  setText('modal-shipping-details', [
    order.courier && orderText(`Courier ${order.courier}`, `شركة الشحن ${order.courier}`),
    order.trackingNumber && orderText(`Tracking ${order.trackingNumber}`, `رقم التتبع ${order.trackingNumber}`)
  ].filter(Boolean).join(' · ') || orderText('Dispatch details are pending.', 'تفاصيل الشحن قيد الانتظار.'));
  renderInternalOrderNotes(order);

  const pay = paymentStatus(order);
  const proofContainer = document.getElementById('modal-payment-proof-container');
  const image = document.getElementById('modal-payment-proof-thumb');
  const proofUrl = sanitizeUrl(order.paymentProof || order.payment?.proofDataUrl || order.payment?.proof);
  const proofId = order.paymentDetails?.proofAssetId;
  proofContainer.classList.add('hidden');
  image.removeAttribute('src');
  if (proofUrl) {
    image.src = proofUrl;
    proofContainer.classList.remove('hidden');
  } else if (proofId) {
    storage.getAssetBlob(proofId).then(blob => {
      if (!blob || adminState.activeDetailOrderId !== orderId) return;
      const url = URL.createObjectURL(blob);
      image.onload = image.onerror = () => URL.revokeObjectURL(url);
      image.src = url;
      proofContainer.classList.remove('hidden');
    }).catch(() => {});
  }
  setText('modal-payment-method-badge', formatPayment(order, orderLang()));
  setText('modal-payment-status-badge', paymentLabel(pay));
  const reference = order.paymentDetails?.reference || order.payment?.reference;
  setText('modal-payment-reference', reference ? orderText(`Transfer reference ${reference}`, `مرجع التحويل ${reference}`) : '');
  document.getElementById('modal-payment-status-select').value = pay;
  document.getElementById('verify-payment-btn').classList.toggle('hidden', pay === 'verified');
  document.getElementById('modal-unverified-payment-warning').classList.toggle('hidden', getPaymentMethod(order) === 'cod' || !['pending_proof', 'proof_received'].includes(pay));

  const lines = normalizeOrderLines(order);
  setText('modal-items-count', lines.length);
  document.getElementById('modal-items-container').innerHTML = orderItemDetails(order, lines);
  const subtotal = order.subtotal ?? lines.reduce((sum, line) => sum + (Number(line.subtotal ?? line.total ?? line.packPrice ?? (line.unitPrice * (line.quantity ?? 1))) || 0), 0);
  const total = order.total ?? subtotal;
  const discount = Number(order.discount) || 0;
  const shipping = order.shippingCost ?? order.shipping ?? Math.max(0, total - subtotal + discount);
  setText('modal-subtotal', orderMoney(subtotal));
  setText('modal-shipping', orderMoney(shipping));
  setText('modal-discount', orderMoney(-discount));
  setText('modal-total', orderMoney(total));
  document.getElementById('modal-discount-row').classList.toggle('hidden', !discount);

  const changes = [...(order.statusHistory || [{ status: current, timestamp: order.date || order.createdAt }]),
    ...(order.paymentHistory || []).map(entry => ({ ...entry, payment: true }))].sort((first, second) => new Date(first.timestamp) - new Date(second.timestamp));
  document.getElementById('modal-status-timeline').innerHTML = changes.map(entry => `
    <div class="relative ps-4 pb-2 space-y-1">
      <span class="absolute -start-[7px] top-1 w-3 h-3 rounded-full bg-[#FF5000] border-2 border-white"></span>
      <strong>${escapeHtml(entry.payment ? paymentLabel(entry.status) : statusLabel(normalizeStatusKey(entry.status)))}</strong>
      <time class="text-zinc-500 font-mono ms-1">${escapeHtml(new Date(entry.timestamp).toLocaleString(orderLocale()))}</time>
      ${entry.note ? `<p class="text-zinc-600 break-words">${escapeHtml(entry.note)}</p>` : ''}
    </div>`).join('');
  document.getElementById('modal-status-select').innerHTML = statusOptions(current);
  const step = getNextLogicalStep(current);
  document.getElementById('modal-quick-step-container').innerHTML = step ? `<button type="button" onclick="handleQuickNextStep(${orderArg(order.id)}, '${step.target}')" class="px-3 py-2 rounded-xl font-bold ${step.btnClass}">${step.label}</button>` : '';
  document.getElementById('modal-cancel-order-btn').hidden = current === 'cancelled' || !isValidStatusTransition(current, 'cancelled');
  document.getElementById('modal-print-slip-link').href = `packing-slip.html?id=${encodeURIComponent(order.id)}&lang=${orderLang()}`;
  openAdminOverlay('order-detail-modal', closeOrderDetailModal);
}

export function closeOrderDetailModal() {
  closeAdminOrderOverlay('order-detail-modal');
  adminState.activeDetailOrderId = null;
}

export async function handleModalStatusChange(newStatus) {
  const id = adminState.activeDetailOrderId;
  await handleOrderStatusChange(id, newStatus);
  if (id && adminState.activeDetailOrderId === id) openOrderDetailModal(id);
}

export async function promptCancelCurrentOrder() {
  const id = adminState.activeDetailOrderId;
  await promptCancelOrder(id);
  if (id && adminState.activeDetailOrderId === id) openOrderDetailModal(id);
}

export function verifyCurrentOrderPayment() {
  return handleModalPaymentStatusChange('verified');
}

export async function handleModalPaymentStatusChange(status) {
  const id = adminState.activeDetailOrderId;
  const order = adminState.orders.find(row => row.id === id);
  if (!order || !['unpaid', 'pending_proof', 'proof_received', 'verified', 'rejected'].includes(status)) return;
  const previous = paymentStatus(order);
  document.getElementById('modal-payment-status-select').value = previous;
  if (status === previous || !confirm(orderText(`Set payment for #${id} to ${paymentLabel(status)}?`, `هل تريد تغيير حالة الدفع للطلب #${id} إلى ${paymentLabel(status)}؟`))) return;
  try {
    await storage.editOrder(id, saved => {
      if (paymentStatus(saved) !== previous) throw new Error(orderText('Payment status has changed. Reopen the order before updating it.', 'تغيرت حالة الدفع. أعد فتح الطلب قبل التحديث.'));
      const method = getPaymentMethod(saved);
      const verified = status === 'verified';
      const detailsStatus = { unpaid: 'uncollected', pending_proof: 'awaiting_proof', proof_received: 'under_review' }[status] || status;
      const timestamp = new Date().toISOString();
      return { ...saved, paymentVerified: verified, paymentStatus: status,
        payment: { ...(typeof saved.payment === 'object' ? saved.payment : { label: saved.payment }), method, verified, status },
        paymentDetails: { ...saved.paymentDetails, method, verified, status: detailsStatus },
        paymentHistory: [...(saved.paymentHistory || []), { status, timestamp }] };
    });
    await loadData();
    showAdminToast(orderText('Payment status saved.', 'تم حفظ حالة الدفع.'));
  } catch (error) {
    showAdminToast(error.message || orderText('Could not save the payment status.', 'تعذر حفظ حالة الدفع.'), 'error');
  }
  if (adminState.activeDetailOrderId === id) openOrderDetailModal(id);
}

export async function openFullProofImageModal() {
  const order = adminState.orders.find(o => o.id === adminState.activeDetailOrderId);
  const legacy = sanitizeUrl(order?.paymentProof || order?.payment?.proofDataUrl || order?.payment?.proof);
  const assetId = order?.paymentDetails?.proofAssetId;
  if (!legacy && !assetId) return;
  const page = window.open('');
  if (!page) return;
  page.opener = null;
  page.document.title = orderText('Transfer receipt', 'إيصال التحويل') + ' · ' + order.id;
  const blob = !legacy && assetId ? await storage.getAssetBlob(assetId).catch(()=>null) : null;
  if (page.closed) return;
  if (!legacy && !blob) {
    page.document.body.textContent = orderText('This receipt is unavailable in this browser.', 'هذا الإيصال غير متوفر في هذا المتصفح.');
    return;
  }
  const url = blob ? URL.createObjectURL(blob) : legacy;
  const img = page.document.createElement('img');
  img.alt = orderText('Transfer receipt', 'إيصال التحويل');
  img.style.cssText = 'max-width:100%;height:auto;display:block;margin:20px auto';
  if (blob) img.onload = img.onerror = () => URL.revokeObjectURL(url);
  img.src = url;
  page.document.body.append(img);
}

// ==========================================
// WHATSAPP ORDER IMPORT (DEMO BRIDGE)
// ==========================================
export function openWhatsAppImportModal() {
  const input = document.getElementById('whatsapp-import-input');
  if (input) input.value = '';
  openAdminOverlay('whatsapp-import-modal', closeWhatsAppImportModal, input);
}

export function closeWhatsAppImportModal() {
  const modal = document.getElementById('whatsapp-import-modal');
  closeOverlay(modal);
}

export async function submitWhatsAppImport() {
  const input = document.getElementById('whatsapp-import-input');
  if (!input) return;
  const rawText = input.value.trim();

  if (!rawText) {
    showAdminToast(orderText('Paste a WhatsApp message or order code.', 'الصق رسالة واتساب أو كود الطلب.'), 'error');
    return;
  }

  try {
    const importedOrder = parseOrderCode(rawText);
    const method = getPaymentMethod(importedOrder);
    const saved = await storage.createOrder({ ...importedOrder, paymentMethod: method,
      paymentVerified: false, payment: { method, status: method === 'cod' ? 'uncollected' : 'awaiting_proof' }
    }, { preserveExisting: true });
    if (!saved) {
      showAdminToast(orderText('This order already exists in the order log.', 'هذا الطلب موجود بالفعل في سجل الطلبات.'), 'warning');
      return;
    }
    closeWhatsAppImportModal();
    await loadData();
    showAdminToast(orderText(`Imported order #${importedOrder.id}.`, `تم استيراد الطلب #${importedOrder.id}.`));
  } catch (err) {
    console.error('WhatsApp import error:', err);
    showAdminToast(orderText('Could not import this order. Check the code and try again.', 'تعذر استيراد الطلب. راجع الكود وأعد المحاولة.'), 'error');
  }
}

// ==========================================
// BACKUP & RESTORE (EXPORT / IMPORT JSON)
// ==========================================
export async function exportAllDataJson() {
  try {
    const data = await storage.exportData();
    const jsonStr = JSON.stringify(data, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
    a.href = url;
    a.download = `stickify21_backup_${dateStr}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showAdminToast('تم تصدير ملف النسخة الاحتياطية بنجاح');
  } catch (err) {
    console.error(err);
    showAdminToast('حدث خطأ أثناء تصدير البيانات', 'error');
  }
}

export async function importDataJson(e) {
  const file = e.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (evt) => {
    try {
      const content = evt.target.result;
      const parsed = JSON.parse(content);
      
      const pCount = parsed.products?.length || 0;
      const oCount = parsed.orders?.length || 0;
      const cCount = parsed.coupons?.length || 0;
      
      const confirmMsg = `ملخص ملف الاستيراد:\n- المنتجات: ${pCount}\n- الطلبات: ${oCount}\n- الكوبونات: ${cCount}\n\nتحذير: سيتم استبدال البيانات الحالية (مع حفظ لقطة أمان تلقائية للبيانات الحالية قبل الاستبدال). هل تريد المتابعة؟`;
      
      if (!confirm(confirmMsg)) {
        e.target.value = '';
        return;
      }

      await storage.importData(content);
      await loadData();
      showAdminToast('تم استيراد وترقية البيانات بنجاح!');
    } catch (err) {
      console.error(err);
      showAdminToast(err.message || 'فشل استيراد ملف البيانات', 'error');
    } finally {
      e.target.value = '';
    }
  };
  reader.readAsText(file);
}

export async function handleResetDemoData() {
  await handleResetDemoDataWithPrompt();
}

export async function handleResetDemoDataWithPrompt() {
  const confirmedText = prompt('تحذير: سيتم إرجاع جميع المنتجات والطلبات لحالة الديمو الأصلية.\n\nللتأكيد النهائي، اكتب كلمة "RESET" بالأحرف الإنجليزية الكبيرة:');
  if (confirmedText !== 'RESET') {
    if (confirmedText !== null) {
      showAdminToast('تم إلغاء عملية إعادة الضبط (لم يتم كتابة كلمة RESET بشكل صحيح)', 'warning');
    }
    return;
  }

  try {
    await storage.resetDemoData();
    await loadData();
    showAdminToast('تمت استعادة بيانات المصنع والديمو بنجاح!');
  } catch (err) {
    console.error(err);
    showAdminToast('فشل إعادة ضبط البيانات', 'error');
  }
}

// ==========================================
// CATEGORIES CONTROLLER (CRUD + REORDER)
// ==========================================
export function renderCategories() {
  const container = document.getElementById('categories-list-container');
  if (!container) return;

  container.innerHTML = adminState.categories.map((cat, index) => {
    const count = adminState.products.filter(p => p.category === cat.id).length;
    const safeImage = sanitizeUrl(cat.image);

    return `
      <div class="bg-zinc-50 hover:bg-white p-4 rounded-2xl border border-zinc-200 shadow-sm flex items-center justify-between gap-3 group transition">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-12 h-12 rounded-xl bg-white border border-zinc-200 flex items-center justify-center text-2xl shadow-sm flex-shrink-0 overflow-hidden p-1">
            ${safeImage ? `<img src="${escapeHtml(safeImage)}" class="w-full h-full object-contain" alt="">` : `<span class="text-xs text-zinc-400">No artwork</span>`}
          </div>
          <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <h4 class="font-bold text-xs text-zinc-900 truncate">${escapeHtml(cat.nameEn || cat.nameAr)}</h4>
              ${cat.badge ? `<span class="text-[9px] font-bold px-1.5 py-0.2 rounded bg-[#FF5000]/10 text-[#FF5000]">${escapeHtml(cat.badge)}</span>` : ''}
              <span class="text-[10px] text-zinc-500 font-mono font-bold">(${count} products)</span>
              <span class="text-[10px] font-semibold">${cat.visible===false?'Hidden':'Visible'}</span>
            </div>
            <div class="text-[11px] text-zinc-500 font-mono mt-0.5 truncate">
              <span>${escapeHtml(cat.nameAr || '')}</span> <span class="text-zinc-300" aria-hidden="true">|</span> <span class="text-[#FF5000]">id: ${escapeHtml(cat.id)}</span>
            </div>
          </div>
        </div>

        <div class="flex items-center gap-1 flex-shrink-0">
          <!-- Reorder buttons -->
          <div class="flex flex-col gap-0.5">
            <button onclick="reorderCategory(${index}, -1)" ${index === 0 ? 'disabled' : ''} class="p-1 rounded hover:bg-zinc-200 text-zinc-600" title="Move up" aria-label="Move up"><svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M4.5 15.75l7.5-7.5 7.5 7.5"/></svg></button>
            <button onclick="reorderCategory(${index}, 1)" ${index === adminState.categories.length - 1 ? 'disabled' : ''} class="p-1 rounded hover:bg-zinc-200 text-zinc-600" title="Move down" aria-label="Move down"><svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5"/></svg></button>
          </div>

          <button onclick="editCategory(${index})" class="px-2.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-800 font-bold text-xs transition flex items-center gap-1">
            <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            <span>Edit</span>
          </button>
          <button onclick="deleteCategory(${index})" class="px-2 py-1 text-zinc-600 rounded-lg hover:bg-zinc-100 transition">${cat.visible===false?'Show':'Hide'}</button>
        </div>
      </div>
    `;
  }).join('');
}

export async function reorderCategory(index, direction) {
  const newIndex = index + direction;
  if (newIndex < 0 || newIndex >= adminState.categories.length) return;

  const ordered=adminState.categories.slice();
  [ordered[index],ordered[newIndex]]=[ordered[newIndex],ordered[index]];
  if (!await storage.reorderCategories(ordered)) {
    showAdminToast('Could not save the category order.', 'error');
    return;
  }
  cancelEditCategory();
  await loadData();
  showAdminToast('Category order saved.');
}

export async function handleCategoryFileUpload(e) {
  const file = e.target.files?.[0];
  const errEl = document.getElementById('cat-file-error');
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
  if (!file) return;

  const check = await validateFile(file, UPLOAD_POLICIES.productPng, document.documentElement.lang);
  if (!check.valid) {
    if (errEl) {
      errEl.textContent = check.reason;
      errEl.classList.remove('hidden');
    }
    showAdminToast(check.reason, 'error');
    e.target.value = '';
    return;
  }

  try {
    const asset = await storage.uploadProductPng(file);
    const input = document.getElementById('cat-image-url');
    if (input) input.value = asset.dataUrl;
    updateCategoryPreview();
    showAdminToast(adminText('Category artwork ready to save.','صورة القسم جاهزة للحفظ.'));
  } catch (err) {
    showAdminToast('تعذر معالجة صورة PNG، يرجى المحاولة بصورة أخرى.', 'error');
  }
}

export function updateCategoryPreview() {
  const previewBox = document.getElementById('cat-preview-box');
  const imgUrl = document.getElementById('cat-image-url')?.value.trim();
  const icon = document.getElementById('cat-icon-input')?.value.trim();
  if (!previewBox) return;

  const safeUrl = sanitizeUrl(imgUrl);
  if (safeUrl) {
    previewBox.innerHTML = `<img src="${escapeHtml(safeUrl)}" class="w-full h-full object-contain" alt="Category artwork preview">`;
  } else if (icon) {
    previewBox.innerHTML = `<span class="text-3xl">${escapeHtml(icon)}</span>`;
  } else {
    previewBox.innerHTML = `<span class="text-xs text-zinc-400 font-bold">No artwork</span>`;
  }
}

export function editCategory(index) {
  const cat = adminState.categories[index];
  if (!cat) return;

  document.getElementById('cat-edit-index').value = index;
  document.getElementById('cat-name-ar').value = cat.nameAr || '';
  document.getElementById('cat-name-en').value = cat.nameEn || '';
  document.getElementById('cat-id-input').value = cat.id || '';
  document.getElementById('cat-id-input').readOnly = true;
  document.getElementById('cat-badge-input').value = cat.badge || '';
  document.getElementById('cat-icon-input').value = cat.iconKey || '';
  document.getElementById('cat-image-url').value = cat.image || '';
  document.getElementById('cat-visible').checked=cat.visible!==false;
  document.getElementById('cat-collection').checked=cat.storefrontCollection ?? COLLECTIONS.some(collection=>collection.id===cat.id);

  document.getElementById('cat-form-title').innerText = `Edit ${cat.nameEn || cat.nameAr}`;
  document.getElementById('cat-form-desc').innerText = 'Manage category labels, artwork and visibility.';
  document.getElementById('cat-submit-btn').textContent = 'Save category';
  document.getElementById('cat-cancel-edit-btn').classList.remove('hidden');

  updateCategoryPreview();

  const container = document.getElementById('category-form-container');
  if (container) {
    container.scrollIntoView({ behavior: 'smooth' });
    container.classList.add('ring-2', 'ring-[#FF5000]');
    setTimeout(() => container.classList.remove('ring-2', 'ring-[#FF5000]'), 1500);
  }
}

export function cancelEditCategory() {
  document.getElementById('cat-edit-index').value = '';
  document.getElementById('category-form').reset();
  document.getElementById('cat-id-input').readOnly = false;
  document.getElementById('cat-image-url').value = '';
  document.getElementById('cat-form-title').innerText = 'Add a category';
  document.getElementById('cat-form-desc').innerText = 'Manage category labels, artwork and visibility.';
  document.getElementById('cat-submit-btn').textContent = 'Save category';
  document.getElementById('cat-cancel-edit-btn').classList.add('hidden');
  updateCategoryPreview();
}

export async function handleSaveCategory(e) {
  e.preventDefault();

  const nameAr = document.getElementById('cat-name-ar').value.trim();
  const nameEn = document.getElementById('cat-name-en').value.trim();
  const id = document.getElementById('cat-id-input').value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const badge = document.getElementById('cat-badge-input').value.trim();
  const icon = document.getElementById('cat-icon-input').value.trim() || 'tag';
  const image = document.getElementById('cat-image-url').value.trim();
  const editing = document.getElementById('cat-edit-index').value;
  const previous = editing==='' ? null : adminState.categories[Number(editing)];

  if (!nameAr || !id || ['all','wishlist'].includes(id) || adminState.categories.some(cat=>cat.id===id && cat!==previous)) {
    showAdminToast('Enter an Arabic label and a unique category ID.', 'error');
    return;
  }

  const catObj = {
    ...previous,
    id: id,
    nameAr: nameAr,
    nameEn: nameEn,
    iconKey: icon,
    image: sanitizeUrl(image) || null,
    badge: badge || null,
    visible:document.getElementById('cat-visible').checked,
    storefrontCollection:document.getElementById('cat-collection').checked,
    storefrontLabel:previous?.storefrontLabel || !previous || previous.nameAr!==nameAr || previous.nameEn!==nameEn,
  };

  if (!await storage.saveCategory(catObj)) {
    showAdminToast('Could not save the category.', 'error');
    return;
  }
  showAdminToast(adminText('Category saved.','تم حفظ القسم.'));

  cancelEditCategory();
  await loadData();
}

export async function deleteCategory(index) {
  const cat = adminState.categories[index];
  if (!cat) return;
  if (!await storage.saveCategory({...cat,visible:cat.visible===false})) {
    showAdminToast('Could not change category visibility.', 'error');
    return;
  }
  cancelEditCategory();
  await loadData();
  showAdminToast(cat.visible===false?'Category visible.':'Category hidden.');
}

// ==========================================
// PRODUCTS CONTROLLER (CRUD + IN-STOCK TOGGLE)
// ==========================================
export function handleAdminProductSearch(query) {
  adminState.productSearch = query.trim().toLowerCase();
  renderProducts();
}

export function handleAdminProductCategoryFilter(catId) {
  adminState.productCategoryFilter = catId;
  renderProducts();
}

function isPngImageSource(src) {
  if (!src || typeof src !== 'string') return false;
  const trimmed = src.trim().toLowerCase();
  return trimmed.startsWith('data:image/png') || /\.png(\?.*)?$/i.test(trimmed);
}

export function renderProducts() {
  const container = document.getElementById('admin-products-table');
  if (!container) return;

  // Populate Category Filter dropdown
  const catFilterSelect = document.getElementById('admin-product-category-filter');
  if (catFilterSelect) {
    catFilterSelect.querySelectorAll('option[data-cat-opt="1"]').forEach(option=>option.remove());
    adminState.categories.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.dataset.catOpt = '1';
      opt.textContent = c.nameEn || c.nameAr;
      catFilterSelect.appendChild(opt);
    });
    catFilterSelect.value=adminState.productCategoryFilter;
  }

  let list = adminState.products;

  // Search filter
  if (adminState.productSearch) {
    const q = adminState.productSearch;
    list = list.filter(p => 
      (p.sku && p.sku.toLowerCase().includes(q)) ||
      (p.nameAr && p.nameAr.includes(q)) ||
      (p.name && p.name.toLowerCase().includes(q)) ||
      (p.nameEn && p.nameEn.toLowerCase().includes(q)) ||
      (p.category && p.category.toLowerCase().includes(q))
    );
  }

  // Category / Migration filter (including R14 non_png)
  if (adminState.productCategoryFilter === 'archived') {
    list = list.filter(p=>p.archived);
  } else if (adminState.productCategoryFilter === 'missing_en') {
    list = list.filter(p => !p.nameEn || p.nameEn.trim() === '' || p.nameEn === p.nameAr);
  } else if (adminState.productCategoryFilter === 'non_png') {
    list = list.filter(p => Boolean(p.image && p.image.trim() !== '' && !isPngImageSource(p.image)));
  } else if (adminState.productCategoryFilter && adminState.productCategoryFilter !== 'all') {
    list = list.filter(p => p.category === adminState.productCategoryFilter);
  }

  if (list.length === 0) {
    container.innerHTML = `
      <div class="col-span-full py-12 text-center text-zinc-400 bg-white rounded-2xl border border-zinc-200">
        <div class="w-8 h-8 mx-auto mb-1 text-zinc-400"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg></div>
        <p class="text-xs font-bold text-zinc-700">لا توجد منتجات مطابقة للبحث أو الفلتر</p>
      </div>
    `;
    const tbody=document.getElementById('products-table-body');
    if (tbody) tbody.innerHTML='<tr><td colspan="8" class="p-8 text-center text-zinc-500">No products match the selected filters.</td></tr>';
    return;
  }

  container.innerHTML = list.map((p) => {
    const realIndex = adminState.products.findIndex(prod => prod.id === p.id);
    const isBookmark = p.category === 'bookmarks' || p.type === 'bookmark';
    const safeImage = sanitizeUrl(p.image);
    const safeSvg = safeImage ? '' : sanitizeSvg(p.svg);
    const inStock = checkProductStock(p).available && !p.archived;

    return `
      <div class="bg-white rounded-2xl border border-zinc-200 p-4 shadow-sm flex flex-col justify-between group hover:border-zinc-900 transition ${!inStock ? 'opacity-75 bg-zinc-50' : ''}">
        
        <div>
          <div class="flex items-center justify-between mb-3">
            <span class="font-mono text-xs font-black text-zinc-700 bg-zinc-100 px-2 py-0.5 rounded">
              #${escapeHtml(p.sku || 'SKU')}
            </span>
            <span class="text-[10px] text-zinc-400 font-bold uppercase">
              ${escapeHtml(p.category)}
            </span>
          </div>

          <div class="w-full aspect-square bg-zinc-50 rounded-xl border border-zinc-100 p-3 mb-3 flex items-center justify-center overflow-hidden relative">
            ${!inStock ? '<div class="absolute inset-0 bg-black/40 backdrop-blur-[1px] flex items-center justify-center text-white text-xs font-bold z-10">غير متوفر بالمخزون</div>' : ''}
            <div class="${isBookmark ? 'w-20 h-32' : 'w-24 h-24'} flex items-center justify-center">
              ${safeImage ? `<img src="${escapeHtml(safeImage)}" class="w-full h-full object-contain" alt="${escapeHtml(p.nameAr)}">` : safeSvg}
            </div>
          </div>

          <div class="space-y-1 mb-3">
            <h4 class="font-bold text-xs text-zinc-900 truncate">${escapeHtml(p.nameAr)}</h4>
            <div class="flex items-center justify-between">
              <span class="text-[11px] text-zinc-500">${escapeHtml(p.finish || 'glossy')}</span>
              <div class="flex items-center gap-1">
                <input type="number" value="${getProductPriceForSize(p,'medium','matte',adminState.settings?.catalogPricing)??''}" min=".01" step=".01" onchange="quickUpdatePrice(${realIndex}, this.value)" class="w-16 font-mono font-black text-xs text-center bg-zinc-50 border border-zinc-200 rounded px-1 py-0.5 focus:border-[#FF5000]">
                <span class="text-[10px] text-zinc-500 font-bold">${CONFIG.CURRENCY}</span>
              </div>
            </div>
          </div>
        </div>

        <div>
          <!-- In-Stock Toggle Switch -->
          <div class="flex items-center justify-between py-2 border-t border-zinc-100 text-xs">
            <span class="text-[11px] text-zinc-600 font-bold">حالة التوفر:</span>
            <button onclick="toggleProductInStock(${orderArg(p.id)})" class="px-2.5 py-1 rounded-full text-[10px] font-bold border transition ${inStock ? 'bg-emerald-50 text-emerald-700 border-emerald-300' : 'bg-red-50 text-red-700 border-red-300'}">
              ${inStock ? 'متوفر للطلب' : 'غير متوفر'}
            </button>
          </div>

          <div class="grid grid-cols-2 gap-2 pt-2 border-t border-zinc-100 text-xs">
            <button onclick="openProductModal(${realIndex})" class="py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-800 font-bold transition flex items-center justify-center gap-1">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
              <span>تعديل</span>
            </button>
            <button onclick="deleteProduct(${realIndex})" class="py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 font-bold transition">
              ${p.archived ? 'Restore' : 'Archive'}
            </button>
          </div>
        </div>

      </div>
    `;
  }).join('');

  // Also render into products-table-body (A5)
  const tbody = document.getElementById('products-table-body');
  if (tbody) {
    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" class="p-8 text-center text-zinc-400 font-bold">لا توجد منتجات مطابقة للبحث أو الفلتر</td></tr>`;
    } else {
      tbody.innerHTML = list.map(p => {
        const realIndex = adminState.products.findIndex(prod => prod.id === p.id);
        const safeImage = sanitizeUrl(p.image);
        const safeSvg = safeImage ? '' : sanitizeSvg(p.svg);
        const inStock = checkProductStock(p).available && !p.archived;
        const price = startingPrice({...p,catalogPricing:adminState.settings?.catalogPricing});
        const isChecked = selectedProductIds.has(p.id);

        return `
          <tr class="hover:bg-zinc-50/80 transition ${!inStock ? 'opacity-60 bg-zinc-50/50' : ''}">
            <td class="p-3 text-center">
              <input type="checkbox" aria-label="${escapeHtml(adminText('Select', 'تحديد') + ' ' + (p.nameEn || p.nameAr || p.name || p.sku) + ' (' + p.sku + ')')}" class="product-select-chk rounded border-zinc-300 text-[#FF5000]" data-product-id="${escapeHtml(p.id)}" ${isChecked ? 'checked' : ''} onchange="toggleProductSelect(${orderArg(p.id)}, this.checked)">
            </td>
            <td class="p-3">
              <div class="w-10 h-10 rounded-lg bg-zinc-100 border border-zinc-200 overflow-hidden flex items-center justify-center p-1">
                ${safeImage ? `<img src="${escapeHtml(safeImage)}" class="w-full h-full object-contain" alt="">` : safeSvg}
              </div>
            </td>
            <td class="p-3">
              <div class="product-name-cell font-bold text-zinc-900">${escapeHtml(p.nameEn || p.nameAr || p.name)}</div>
              <div class="text-[10px] text-zinc-500">${escapeHtml(p.nameAr || '')}</div>
            </td>
            <td class="p-3 font-mono font-bold text-zinc-700">#${escapeHtml(p.sku || '')}</td>
            <td class="p-3"><span class="px-2 py-0.5 rounded bg-zinc-100 text-zinc-600 font-bold">${escapeHtml(p.category)}</span></td>
            <td class="p-3 font-mono font-extrabold text-zinc-900">${price===null?'Price missing':price+' EGP'}</td>
            <td class="p-3">
              <button ${p.archived?'disabled':''} onclick="toggleProductInStock(${orderArg(p.id)})" class="px-2 py-0.5 rounded-full text-[10px] font-bold border transition ${inStock ? 'bg-emerald-50 text-emerald-700 border-emerald-300' : 'bg-red-50 text-red-700 border-red-300'}">
                ${p.archived?'Archived':inStock?'Available':'Out of stock'}
              </button>
            </td>
            <td class="p-3 text-center">
              <div class="flex items-center justify-center gap-1.5">
                <button data-action="duplicate" onclick="duplicateProduct(${orderArg(p.id)})" class="px-2.5 py-1 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-800 text-[11px] font-bold transition">
                  Duplicate
                </button>
                <button onclick="openProductModal(${realIndex})" class="px-2.5 py-1 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-zinc-800 text-[11px] font-bold transition">
                  Edit
                </button>
                <button onclick="deleteProduct(${realIndex})" class="px-2 py-1 rounded-lg hover:bg-red-50 text-zinc-600 transition">${p.archived?'Restore':'Archive'}</button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }
  }
}

// ==========================================
// A5: PRODUCT DUPLICATION & BULK ACTIONS
// ==========================================
let productUndoState = {
  active: false,
  previousProducts: null,
  countdownInterval: null,
  secondsLeft: 10
};

export async function duplicateProduct(productId) {
  const prod = adminState.products.find(p => p.id === productId);
  if (!prod) return;

  const newId = 'stk-copy-' + Date.now().toString(36);
  const baseSku = (prod.sku || 'SKU') + '-CP';
  let newSku = baseSku;
  let copy=2;
  while (adminState.products.some(product=>product.sku===newSku)) newSku=baseSku+'-'+copy++;
  const newProd = {
    ...prod,
    id: newId,
    sku: newSku,
    name: `${prod.name || prod.nameAr} (نسخة)`,
    nameAr: `${prod.nameAr || prod.name} (نسخة)`,
    nameEn: prod.nameEn ? `${prod.nameEn} (Copy)` : `${prod.name || prod.nameAr} (Copy)`,
    dateAdded: Date.now()
  };

  await storage.saveProduct(newProd);
  await loadData();
  showAdminToast(`تم نسخ المنتج بنجاح: ${newProd.nameAr}`);
}

const selectedProductIds = new Set();

export function toggleProductSelect(productId, checked) {
  if (checked) {
    selectedProductIds.add(productId);
  } else {
    selectedProductIds.delete(productId);
  }
  updateProductBulkBar();
}

export function toggleSelectAllProducts(checked) {
  const checkboxes = document.querySelectorAll('.product-select-chk');
  checkboxes.forEach(chk => {
    chk.checked = checked;
    const id = chk.getAttribute('data-product-id');
    if (id) {
      if (checked) selectedProductIds.add(id);
      else selectedProductIds.delete(id);
    }
  });
  updateProductBulkBar();
}

export function updateProductBulkBar() {
  const bar = document.getElementById('bulk-actions-bar');
  const countSpan = document.getElementById('product-bulk-selected-count') || document.getElementById('bulk-selected-count');
  const count = selectedProductIds.size;
  if (!bar) return;

  if (count > 0) {
    bar.classList.remove('hidden');
    if (countSpan) countSpan.textContent = `تم تحديد ${count}`;
  } else {
    bar.classList.add('hidden');
  }

  const catSelect = document.getElementById('bulk-category-select');
  if (catSelect && catSelect.children.length <= 1) {
    adminState.categories.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.nameAr;
      catSelect.appendChild(opt);
    });
  }
}

export async function applyBulkToggleActive() {
  if (selectedProductIds.size === 0) return;
  startProductUndo();

  for (const p of adminState.products) {
    if (selectedProductIds.has(p.id)) {
      p.inStock = p.inStock === false ? true : false;
      await storage.saveProduct(p);
    }
  }
  selectedProductIds.clear();
  updateProductBulkBar();
  await loadData();
  showBulkUndoToast('تم تحديث حالة التوفر للمنتجات المحددة');
}

export async function applyBulkPricePercent() {
  const input = document.getElementById('bulk-price-percent-input');
  const percent = parseFloat(input ? input.value : 0);
  if (!percent || !Number.isFinite(percent) || percent<=-100 || percent>1000) {
    showAdminToast('Enter a price adjustment between -99% and 1000%.', 'warning');
    return;
  }
  if (selectedProductIds.size === 0) return;

  startProductUndo();

  for (const p of adminState.products) {
    if (selectedProductIds.has(p.id)) {
      const priceOverrides={...p.priceOverrides};
      for (const size of sizesFor(p)) {
        for (const finish of finishesFor(p)) {
          const price=getProductPriceForSize(p,size,finish,adminState.settings?.catalogPricing);
          if (price!==null) priceOverrides[size+':'+finish]=Math.max(1,Math.round(price*(100+percent)));
        }
      }
      await storage.saveProduct({...p,priceOverrides});
    }
  }
  selectedProductIds.clear();
  updateProductBulkBar();
  await loadData();
  showBulkUndoToast(`تم تعديل أسعار المنتجات المحددة بنسبة ${percent}%`);
}

export async function applyBulkCategoryMove(catId) {
  if (!catId || selectedProductIds.size === 0) return;
  startProductUndo();

  for (const p of adminState.products) {
    if (selectedProductIds.has(p.id)) {
      p.category = catId;
      await storage.saveProduct(p);
    }
  }
  selectedProductIds.clear();
  updateProductBulkBar();
  await loadData();
  showBulkUndoToast('تم نقل المنتجات المحددة إلى القسم الجديد');
}

function startProductUndo() {
  productUndoState.previousProducts = JSON.parse(JSON.stringify(adminState.products));
}

function showBulkUndoToast(message) {
  dismissBulkUndoToast();
  productUndoState.active = true;
  productUndoState.secondsLeft = 10;

  const toast = document.getElementById('bulk-undo-toast');
  const text = document.getElementById('bulk-undo-text');
  const timer = document.getElementById('bulk-undo-timer');
  if (toast) {
    if (text) text.textContent = message;
    if (timer) timer.textContent = '10s';
    toast.classList.remove('hidden');

    productUndoState.countdownInterval = setInterval(() => {
      productUndoState.secondsLeft--;
      if (timer) timer.textContent = `${productUndoState.secondsLeft}s`;
      if (productUndoState.secondsLeft <= 0) {
        dismissBulkUndoToast();
      }
    }, 1000);
  }
}

export function dismissBulkUndoToast() {
  if (productUndoState.countdownInterval) {
    clearInterval(productUndoState.countdownInterval);
    productUndoState.countdownInterval = null;
  }
  productUndoState.active = false;
  const toast = document.getElementById('bulk-undo-toast');
  if (toast) toast.classList.add('hidden');
}

export async function handleBulkUndo() {
  if (!productUndoState.previousProducts) return;
  dismissBulkUndoToast();

  const prev = productUndoState.previousProducts;
  productUndoState.previousProducts = null;

  for (const p of prev) {
    await storage.saveProduct(p);
  }
  await loadData();
  showAdminToast('تم التراجع عن الإجراء الجماعي بنجاح');
}

// ==========================================
// A1: BACKUP REMINDER & DOWNLOAD
// ==========================================
export function checkBackupReminder() {
  const banner = document.getElementById('backup-reminder-banner');
  const textEl = document.getElementById('backup-reminder-text');
  if (!banner) return;

  const lastBackupStr = localStorage.getItem('stickify21_last_backup_date');
  if (!lastBackupStr) {
    if (textEl) textEl.textContent = adminText('Create a backup of this browser’s demo records.','احفظ نسخة احتياطية من البيانات التجريبية في المتصفح ده.');
    banner.classList.remove('hidden');
    return;
  }

  const lastBackupDate = new Date(lastBackupStr);
  const diffDays = Math.floor((Date.now() - lastBackupDate.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays >= 3) {
    if (textEl) textEl.textContent = adminText(`Last backup was ${diffDays} days ago.`,`آخر نسخة احتياطية كانت من ${diffDays} أيام.`);
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }
}

export async function downloadFullBackupNow() {
  try {
    const data = await storage.exportData();
    const jsonStr = JSON.stringify(data, null, 2);
    const dateStr = new Date().toISOString().slice(0, 10);
    const filename = `stickify21-backup-${dateStr}.json`;

    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    localStorage.setItem('stickify21_last_backup_date', new Date().toISOString());
    const banner = document.getElementById('backup-reminder-banner');
    if (banner) banner.classList.add('hidden');
    showAdminToast('تم تنزيل النسخة الاحتياطية بنجاح!');
  } catch (err) {
    console.error('Backup download failed', err);
    showAdminToast('حدث خطأ أثناء تنزيل النسخة الاحتياطية', 'error');
  }
}

// ==========================================
// A8 & A9: DASHBOARD ANALYTICS & STOCK ALERTS
// ==========================================
export function renderDashboardAnalytics() {
  const range = document.getElementById('dashboard-date-range');
  if (!range) return;
  localizeOrderMarkup();
  const now = new Date();
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const from = { today, week: new Date(now.getTime() - 7 * 86400000), month: new Date(now.getTime() - 30 * 86400000) }[range.value];
  const orders = adminState.orders.filter(order => order.demoCheckout === true && (!from || (orderDate(order) >= from && orderDate(order) <= now)));
  const count = (...statuses) => orders.filter(order => statuses.includes(normalizeStatusKey(order.status))).length;
  const sum = filter => orders.filter(filter).reduce((cents, order) => cents + (Math.round(Number(order.total) * 100) || 0), 0) / 100;
  const values = {
    'total-orders': orders.length,
    pending: count('pending', 'awaiting_confirmation'),
    confirmed: count('confirmed'),
    preparing: count('preparing'),
    'pending-payments': orders.filter(needsReceiptReview).length,
    delivered: count('completed'),
    'order-value': orderMoney(sum(order => normalizeStatusKey(order.status) !== 'cancelled')),
    'total-revenue': orderMoney(sum(order => paymentStatus(order) === 'verified'))
  };
  for (const [key, value] of Object.entries(values)) document.getElementById(`metric-${key}`).textContent = value;
}

export function renderStockAlerts() {
  const products = adminState.products.filter(product => !product.archived && adminState.categories.find(category => category.id === product.category)?.visible !== false);
  const unavailable = [];
  const missing = [];
  for (const product of products) {
    const name = snapshotName(product);
    const sizes = sizesFor(product);
    const finishes = finishesFor(product);
    if (!checkProductStock(product).available || !sizes.length || !finishes.length) {
      unavailable.push(`${name} · ${product.sku || '—'}`);
    }
    const variants = sizes.flatMap(size => finishes.map(finish => ({ size, finish })));
    const unpriced = variants.filter(({ size, finish }) => !(getProductPriceForSize(product, size, finish, adminState.settings.catalogPricing) > 0));
    if (unpriced.length) missing.push(`${name} · ${product.sku || '—'} (${unpriced.length}/${variants.length})`);
  }
  if (!validatePrintConfig(adminState.settings.customPricing)) missing.push(orderText('Custom printing pricing', 'تسعير الطباعة المخصصة'));
  const renderAlerts = (id, countId, rows, empty) => {
    document.getElementById(countId).textContent = rows.length;
    document.getElementById(id).innerHTML = rows.length
      ? rows.map(text => `<li class="p-2 bg-zinc-50 rounded-lg border border-zinc-200">${escapeHtml(text)}</li>`).join('')
      : `<li class="text-zinc-600">${empty}</li>`;
  };
  renderAlerts('low-stock-items-list', 'low-stock-count-badge', unavailable, orderText('No catalog availability alerts.', 'لا توجد تنبيهات للتوافر.'));
  renderAlerts('missing-prices-list', 'missing-prices-count', missing, orderText('Configured for all published variants and custom printing.', 'تم إعداد أسعار كل الخيارات المنشورة والطباعة المخصصة.'));
}

// ==========================================
// A13: STORAGE METER
// ==========================================
export async function renderStorageUsageMeter() {
  const usage = await storage.getStorageUsage();
  const textEl = document.getElementById('storage-meter-text');
  const barEl = document.getElementById('storage-meter-bar');
  if (textEl) {
    textEl.textContent = `${usage.totalKb} KB / 5 MB (${usage.percent}%)`;
  }
  if (barEl) {
    barEl.style.width = `${usage.percent}%`;
    if (usage.percent > 80) barEl.className = 'h-full bg-red-500 rounded-full transition-all duration-500';
    else if (usage.percent > 50) barEl.className = 'h-full bg-amber-500 rounded-full transition-all duration-500';
    else barEl.className = 'h-full bg-[#FF5000] rounded-full transition-all duration-500';
  }
}

// ==========================================
// A15: PRODUCTION AGGREGATE SUMMARY
// ==========================================
export function openProductionSummaryModal() {
  const content = document.getElementById('production-summary-content');
  const orders = adminState.orders.filter(order => ['confirmed', 'preparing'].includes(normalizeStatusKey(order.status)));
  const rows = new Map();
  for (const order of orders) {
    const lines=normalizeOrderLines(order).flatMap(line=>{
      if (line.type!=='pack') return [line];
      return (line.items || []).map(item=>({...item,quantity:(item.quantity ?? 1)*(line.quantity ?? 1)}));
    });
    for (const line of lines) {
      const specification = line.custom;
      const variant = specification
        ? [order.id, `${specification.width} × ${specification.height} ${orderText('cm', 'سم')}`, specification.material, specification.cut, finishName(specification.finish), specification.artworkName].filter(Boolean).join(' · ')
        : orderVariant(line);
      const sku = line.sku || '—';
      const name = snapshotName(line);
      const key = JSON.stringify([sku, name, variant]);
      const row = rows.get(key) || { sku, name, variant, quantity: 0 };
      row.quantity += Number(specification?.printQuantity ?? line.quantity ?? 1) || 0;
      rows.set(key, row);
    }
  }
  content.innerHTML = rows.size ? `
    <table class="text-start w-full border-collapse">
      <thead><tr class="bg-zinc-100 text-start">
        <th scope="col" class="text-start p-2">${orderText('Design', 'التصميم')}</th>
        <th scope="col" class="text-start p-2">${orderText('Variant', 'المواصفات')}</th>
        <th scope="col" class="text-end p-2">${orderText('Quantity', 'الكمية')}</th>
      </tr></thead>
      <tbody>${Array.from(rows.values(), row => `<tr class="border-b border-zinc-200">
        <td class="p-2"><bdi>${escapeHtml(row.sku)}</bdi> · ${escapeHtml(row.name)}</td>
        <td class="p-2">${escapeHtml(row.variant || '—')}</td>
        <td class="p-2 text-end font-mono font-bold">${row.quantity}</td>
      </tr>`).join('')}</tbody>
    </table>` : `<p class="text-zinc-600">${orderText('No confirmed orders are awaiting production.', 'لا توجد طلبات مؤكدة تنتظر الإنتاج.')}</p>`;
  openAdminOverlay('production-summary-modal', closeProductionSummaryModal);
}

export function closeProductionSummaryModal() {
  const modal = document.getElementById('production-summary-modal');
  closeOverlay(modal);
}

// ==========================================
// A17: ADMIN THEME TOGGLE
// ==========================================
export function toggleAdminTheme() {
  const isDark = document.documentElement.classList.toggle('dark');
  document.body.classList.toggle('dark', isDark);
  localStorage.setItem('stickify21_admin_theme', isDark ? 'dark' : 'light');
  document.documentElement.dataset.theme=isDark?'dark':'light';
  document.getElementById('admin-theme-toggle').setAttribute('aria-pressed',String(isDark));
}

export function initAdminTheme() {
  const saved = localStorage.getItem('stickify21_admin_theme');
  if (saved === 'dark') {
    document.documentElement.classList.add('dark');
    document.body.classList.add('dark');
  }
  document.documentElement.dataset.theme=saved==='dark'?'dark':'light';
  document.getElementById('admin-theme-toggle').setAttribute('aria-pressed',String(saved==='dark'));
}

export async function toggleProductInStock(productId) {
  const prod = adminState.products.find(p => p.id === productId);
  if (!prod) return;
  prod.inStock = prod.inStock === false ? true : false;
  await storage.saveProduct(prod);
  renderProducts();
  showAdminToast(`تم تحديث توفر [${prod.sku}] إلى: ${prod.inStock ? 'متوفر' : 'غير متوفر'}`);
}

export async function quickUpdatePrice(index, newPrice) {
  const priceNum = Number(newPrice);
  if (!Number.isFinite(priceNum) || priceNum <= 0 || priceNum > 1000000) return;
  const prod = adminState.products[index];
  if (!prod) return;
  const size=prod.type==='bookmark'||prod.category==='bookmarks'?'standard':'medium';
  prod.priceOverrides={...prod.priceOverrides,[size+':matte']:Math.round(priceNum*100)};
  await storage.saveProduct(prod);
  renderProducts();
  showAdminToast(`Updated price for ${prod.sku} to ${priceNum} EGP.`);
}

async function commitProductPngFile(file) {
  showAdminToast('جارٍ حفظ الصورة بصيغة PNG بدون فقدان مع الحفاظ على الشفافية...', 'warning');
  const asset = await storage.uploadProductPng(file);
  const input = document.getElementById('prod-image');
  if (input) input.value = asset.dataUrl;
  updateProductPreview();
  showAdminToast(`تم حفظ الصورة بصيغة PNG (${asset.width}×${asset.height}px) بنجاح!`);
}

export async function confirmOpaqueProductPng() {
  const warnEl = document.getElementById('prod-alpha-warning');
  if (warnEl) warnEl.classList.add('hidden');
  if (!pendingOpaquePngFile) return;
  const f = pendingOpaquePngFile;
  pendingOpaquePngFile = null;
  try {
    await commitProductPngFile(f);
  } catch (err) {
    showAdminToast('تعذر حفظ الصورة بصيغة PNG.', 'error');
  }
}

export function cancelOpaqueProductPng() {
  pendingOpaquePngFile = null;
  const warnEl = document.getElementById('prod-alpha-warning');
  if (warnEl) warnEl.classList.add('hidden');
  const fileInput = document.getElementById('prod-file-input');
  if (fileInput) fileInput.value = '';
}

export async function handleProductFileUpload(e) {
  const file = e.target.files?.[0];
  const errEl = document.getElementById('prod-file-error');
  const warnEl = document.getElementById('prod-alpha-warning');
  pendingOpaquePngFile = null;

  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
  if (warnEl) warnEl.classList.add('hidden');
  if (!file) return;

  // R14: Strict PNG-only validation via magic bytes
  const check = await validateFile(file, UPLOAD_POLICIES.productPng, document.documentElement.lang);
  if (!check.valid) {
    const msg = check.reason || 'ارفع الصورة بصيغة PNG بخلفية شفافة';
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
    }
    showAdminToast(msg, 'error');
    e.target.value = '';
    return;
  }

  // R14: Alpha channel transparency check
  try {
    const alphaInfo = await detectPngAlpha(file);
    if (!alphaInfo.hasAlpha) {
      pendingOpaquePngFile = file;
      if (warnEl) warnEl.classList.remove('hidden');
      showAdminToast('تنبيه: الصورة لا تحتوي على خلفية شفافة (PNG مصمتة).', 'warning');
      return;
    }
    await commitProductPngFile(file);
  } catch (err) {
    const msg = 'ارفع الصورة بصيغة PNG بخلفية شفافة';
    if (errEl) {
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
    }
    showAdminToast(msg, 'error');
    e.target.value = '';
  }
}

export function updateProductPreview() {
  const previewBox = document.getElementById('prod-preview-box');
  const imgVal = document.getElementById('prod-image')?.value.trim();
  const svgVal = document.getElementById('prod-svg-input')?.value.trim();
  const editId = document.getElementById('prod-edit-id')?.value;
  if (!previewBox) return;

  const safeUrl = sanitizeUrl(imgVal);
  if (safeUrl) {
    previewBox.innerHTML = `<img src="${escapeHtml(safeUrl)}" class="w-full h-full object-contain" alt="Product artwork preview">`;
  } else if (svgVal) {
    previewBox.innerHTML = sanitizeSvg(svgVal);
  } else if (editId !== '' && adminState.products[parseInt(editId, 10)]?.svg) {
    previewBox.innerHTML = sanitizeSvg(adminState.products[parseInt(editId, 10)].svg);
  } else {
    previewBox.innerHTML = `<span class="text-zinc-500 text-xs">No artwork</span>`;
  }
}

export function suggestSkuForCurrentCategory() {
  const cat = document.getElementById('prod-category')?.value || 'tech';
  const type = document.getElementById('prod-type')?.value || 'sticker';
  
  let prefix = 'STK';
  if (type === 'bookmark') {
    prefix = 'BM';
  } else if (cat === 'tech' || cat === 'coding') {
    prefix = 'DEV';
  } else if (cat === 'anime') {
    prefix = 'ANM';
  } else if (cat === 'quotes' || cat === 'memes') {
    prefix = 'MEM';
  } else if (cat === 'movies') {
    prefix = 'MOV';
  } else if (cat === 'faculties') {
    prefix = 'STD';
  } else if (cat === 'sports' || cat === 'gym') {
    prefix = 'SPT';
  } else if (cat === 'aesthetic' || cat === 'vintage' || cat === 'retro') {
    prefix = 'AST';
  } else if (cat === 'brand') {
    prefix = 'LOG';
  } else {
    prefix = cat.slice(0, 3).toUpperCase();
  }

  const existingSkus = adminState.products.map(p => p.sku || '');
  let counter = 1;
  let candidate = `${prefix}-01`;
  while (existingSkus.includes(candidate) && counter < 99) {
    counter++;
    candidate = `${prefix}-${counter < 10 ? '0' + counter : counter}`;
  }
  
  const skuInput = document.getElementById('prod-sku');
  if (skuInput) skuInput.value = candidate;
}

export function handleProductTypeChange(type) {
  const catSelect = document.getElementById('prod-category');
  if (type === 'bookmark' && catSelect) {
    catSelect.value = 'bookmarks';
  } else if (catSelect?.value === 'bookmarks') {
    catSelect.value = adminState.categories.find(category=>category.id!=='bookmarks')?.id ?? '';
  }
  if (document.getElementById('prod-edit-id').value==='') suggestSkuForCurrentCategory();
  applyProductVariantFields();
  updateProductOfferPreview();
}

function applyProductVariantFields(overrides) {
  const root=document.getElementById('prod-variant-prices');
  const type=document.getElementById('prod-type').value;
  const bookmark=type==='bookmark' || document.getElementById('prod-category').value==='bookmarks';
  const allPrices=overrides ?? readCatalogPrices(root);
  root.innerHTML=catalogPriceFields(allPrices,bookmark?'bookmark':'sticker');
  document.getElementById('prod-sticker-variants').hidden=bookmark;
}

function productOffer() {
  const byId=id=>document.getElementById(id);
  const base=byId('prod-price');
  return {
    type:byId('prod-type').value,
    category:byId('prod-category').value,
    priceOverride:base.value!=='' && base.validity.valid ? Number(base.value) : null,
    priceOverrides:readCatalogPrices(byId('prod-variant-prices')),
    sizes:[...document.querySelectorAll('[name="prod-size"]:checked')].map(input=>input.value),
    finishes:[...document.querySelectorAll('[name="prod-finish-option"]:checked')].map(input=>input.value),
    inStock:byId('prod-in-stock').checked,
    stockQuantity:byId('prod-stock-quantity').value===''?null:Number(byId('prod-stock-quantity').value),
  };
}

export function updateProductOfferPreview() {
  const index=document.getElementById('prod-edit-id').value;
  const existing=index===''?null:adminState.products[Number(index)];
  const offer={...existing,...productOffer()};
  const hiddenCategory=adminState.categories.find(category=>category.id===offer.category)?.visible===false;
  const available=checkProductStock(offer).available;
  document.getElementById('prod-publish-preview').textContent=offer.archived?'Archived'
    : hiddenCategory?'Hidden category'
    : available?'Available when priced':'Out of stock';
  document.getElementById('prod-price-preview').innerHTML=productPricePreview(offer,adminState.settings?.catalogPricing);
}

export function openProductModal(index = null) {
  const modal = document.getElementById('product-modal');
  const title = document.getElementById('product-modal-title');
  const submitText = document.getElementById('prod-submit-btn-text');
  const catSelect = document.getElementById('prod-category');
  const form = modal.querySelector('form');
  form.reset();

  catSelect.innerHTML = adminState.categories.map(c => `
    <option value="${escapeHtml(c.id)}">${escapeHtml(c.nameEn || c.nameAr)}</option>
  `).join('');

  if (index !== null) {
    const p = adminState.products[index];
    title.innerText = `Edit ${p.nameEn || p.nameAr} (#${p.sku})`;
    if (submitText) submitText.innerText = 'Save product';
    document.getElementById('prod-edit-id').value = index;
    document.getElementById('prod-sku').value = p.sku || '';
    document.getElementById('prod-type').value = p.type || (p.category === 'bookmarks' ? 'bookmark' : 'sticker');
    document.getElementById('prod-name-ar').value = p.nameAr || '';
    document.getElementById('prod-name-en').value = p.nameEn || p.name || '';
    if (document.getElementById('prod-badge-en')) document.getElementById('prod-badge-en').value = p.badgeEn || '';
    if (document.getElementById('prod-desc-en')) document.getElementById('prod-desc-en').value = p.descEn || '';
    document.getElementById('prod-price').value = p.priceOverride ?? '';
    if (p.category && !adminState.categories.some(category=>category.id===p.category)) {
      catSelect.add(new Option(p.category,p.category));
    }
    catSelect.value = p.category || 'tech';
    document.getElementById('prod-finish').value = p.finish || 'glossy';
    document.getElementById('prod-badge').value = p.badge || '';
    document.getElementById('prod-image').value = p.image || '';
    document.getElementById('prod-svg-input').value = p.svg || '';
    document.getElementById('prod-desc').value = p.descAr || p.desc || '';
    document.getElementById('prod-stock-quantity').value = p.stockQuantity ?? '';
    document.getElementById('prod-in-stock').checked = p.inStock !== false;
    document.querySelectorAll('[name="prod-size"]').forEach(input=>{input.checked=!Array.isArray(p.sizes)||p.sizes.includes(input.value);});
    document.querySelectorAll('[name="prod-finish-option"]').forEach(input=>{input.checked=!Array.isArray(p.finishes)||p.finishes.includes(input.value);});
    applyProductVariantFields(p.priceOverrides ?? {});
  } else {
    title.innerText = 'Add a product';
    if (submitText) submitText.innerText = 'Save product';
    document.getElementById('prod-edit-id').value = '';
    document.getElementById('prod-image').value = '';
    document.getElementById('prod-svg-input').value = '';
    document.getElementById('prod-in-stock').checked = true;
    applyProductVariantFields({});
    suggestSkuForCurrentCategory();
  }

  updateProductPreview();
  updateProductOfferPreview();
  openAdminOverlay('product-modal', closeProductModal);
}

export function closeProductModal() {
  closeOverlay(document.getElementById('product-modal'));
}

function openAdminOverlay(id, onClose, initialFocus) {
  const dialog = document.getElementById(id);
  if (id === 'order-detail-modal' || id === 'shipping-dispatch-modal') {
    const toast = document.getElementById('status-undo-toast');
    if (toast.parentElement !== dialog) dialog.append(toast);
  }
  openOverlay(dialog, onClose, {
    initialFocus, fallbackFocus: () => document.getElementById('admin-workspace-title')
  });
}

function closeAdminOrderOverlay(id) {
  const dialog = document.getElementById(id);
  closeOverlay(dialog);
  const toast = dialog.querySelector('#status-undo-toast');
  if (toast) document.body.append(toast);
}

export async function handleSaveProduct(e) {
  e.preventDefault();

  const editIndexStr = document.getElementById('prod-edit-id').value;
  const existing = editIndexStr==='' ? null : adminState.products[Number(editIndexStr)];
  const offer = productOffer();
  const sku = document.getElementById('prod-sku').value.trim().toUpperCase();
  const type = document.getElementById('prod-type').value;
  const nameAr = stripEmoji(document.getElementById('prod-name-ar').value.trim());
  const nameEn = stripEmoji(document.getElementById('prod-name-en').value.trim());
  const category = document.getElementById('prod-category').value;
  const finish = document.getElementById('prod-finish').value;
  const badgeAr = stripEmoji(document.getElementById('prod-badge').value.trim()) || (type === 'bookmark' ? 'بوك مارك' : 'استيكر');
  const badgeEn = stripEmoji(document.getElementById('prod-badge-en')?.value?.trim() || '') || (type === 'bookmark' ? 'Bookmark' : 'Sticker');
  const image = document.getElementById('prod-image').value.trim();
  const svgInput = document.getElementById('prod-svg-input').value.trim();
  const descAr = stripEmoji(document.getElementById('prod-desc').value.trim());
  const descEn = stripEmoji(document.getElementById('prod-desc-en')?.value?.trim() || '');
  if (!sku || !category || adminState.products.some(product=>product.id!==existing?.id && product.sku?.toUpperCase()===sku)) {
    showAdminToast('Enter a unique SKU and choose a category.','error');
    return;
  }
  if (type!=='bookmark' && category!=='bookmarks' && (!offer.sizes.length || !offer.finishes.length)) {
    showAdminToast('Choose at least one size and finish.','error');
    return;
  }

  const productObj = {
    ...existing,
    ...offer,
    id: existing?.id ?? ('stk-' + crypto.randomUUID()),
    sku: sku,
    name: nameAr,
    nameAr: nameAr,
    nameEn: nameEn,
    category: category,
    subCategory: existing?.subCategory ?? category + '-sub',
    type: type,
    finish: finish,
    badge: badgeAr,
    badgeAr: badgeAr,
    badgeEn: badgeEn,
    desc: descAr,
    descAr: descAr,
    descEn: descEn,
    image: sanitizeUrl(image) || null,
    svg: svgInput ? sanitizeSvg(svgInput) : null,
    dateAdded: existing?.dateAdded ?? Date.now()
  };

  if (!await storage.saveProduct(productObj)) {
    showAdminToast('Could not save the product.', 'error');
    return;
  }
  showAdminToast(adminText(`Saved ${sku}.`,`تم حفظ ${sku}.`));

  await loadData();
  closeProductModal();
}

export async function deleteProduct(index) {
  const p = adminState.products[index];
  if (!p) return;
  if (!await storage.saveProduct({...p,archived:!p.archived})) {
    showAdminToast('Could not change the product archive status.', 'error');
    return;
  }
  await loadData();
  showAdminToast(p.archived?`Restored ${p.sku}.`:`Archived ${p.sku}.`);
}

// ==========================================
// COUPONS CONTROLLER
// ==========================================
export function toggleCouponValueLabel(type) {
  const lbl = document.getElementById('coupon-value-label');
  const input = document.getElementById('coupon-percent-input');
  input.max = type==='fixed'?'1000000':'100';
  if (lbl) {
    lbl.innerText = type === 'fixed' ? 'Amount (EGP)' : 'Discount (%)';
  }
}

export function renderCoupons() {
  const container = document.getElementById('coupons-list-container');
  if (!container) return;
  const count=document.getElementById('coupons-active-count');
  if (count) count.textContent=adminState.coupons.filter(c=>couponAvailability(c,adminState.orders).status==='active').length+' active';

  if (adminState.coupons.length === 0) {
    container.innerHTML = `
      <div class="text-xs text-zinc-500 py-8 text-center bg-zinc-50 rounded-2xl border border-zinc-200">No coupons yet.</div>
    `;
    return;
  }

  container.innerHTML = adminState.coupons.map((c, index) => {
    const {status,reason,fixed,value}=couponAvailability(c,adminState.orders);
    const label=status[0].toUpperCase()+status.slice(1);
    const hint=reason==='buyCouponUsed'?'Usage limit reached':c.active===false?'Disabled':'';
    const active = c.active !== false;

    return `
      <div class="p-3.5 rounded-2xl bg-zinc-50 hover:bg-white border border-zinc-200 shadow-sm flex items-center justify-between gap-3 flex-wrap ${!active ? 'opacity-60' : ''}">
        <div class="flex items-center gap-3">
          <span class="font-mono font-black text-sm bg-zinc-200 px-2.5 py-1 rounded text-zinc-900">${escapeHtml(c.code)}</span>
          <div class="text-xs">
            <span class="font-bold text-zinc-700">${Number.isFinite(value)?(fixed ? value+' EGP off' : value+'% off'):'Discount missing'}</span>
            ${c.minSubtotal || c.minOrder ? `<span class="text-[11px] text-zinc-500 font-mono block">Minimum ${escapeHtml(c.minOrder ?? c.minSubtotal)} EGP</span>` : ''}
            ${c.expiryDate || c.expiresAt ? `<span class="text-[11px] text-zinc-500 block">Expires ${escapeHtml(c.expiryDate || c.expiresAt)}</span>` : ''}
          </div>
        </div>

        <div class="flex items-center gap-2">
          <span class="px-2.5 py-1 rounded-full text-[11px] font-bold border ${status==='active'?'bg-emerald-50 text-emerald-700 border-emerald-300':'bg-zinc-100 text-zinc-600 border-zinc-300'}">${label}${hint?' · '+hint:''}</span>
          <button onclick="editCoupon(${index})" class="px-2.5 py-1 rounded-lg text-xs font-bold border">Edit</button>
          <button onclick="toggleCouponActive(${index})" class="px-2.5 py-1 rounded-lg text-xs font-bold border">
            ${active ? 'Disable' : 'Enable'}
          </button>
          <button onclick="deleteCoupon(${index})" class="p-1.5 text-zinc-400 hover:text-red-500 rounded-lg hover:bg-red-50 transition" aria-label="Delete coupon">
            <svg class="w-4 h-4 text-zinc-400 hover:text-red-500 inline" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
          </button>
        </div>
      </div>
    `;
  }).join('');
}

let editingCouponCode=null;
export function resetCouponForm() {
  editingCouponCode=null;
  document.getElementById('coupon-form').reset();
  document.getElementById('coupon-code-input').readOnly=false;
  document.getElementById('coupon-cancel-edit').classList.add('hidden');
  toggleCouponValueLabel('percentage');
}

export function editCoupon(index) {
  const coupon=adminState.coupons[index];
  if (!coupon) return;
  const {value,fixed}=couponAvailability(coupon,adminState.orders);
  const set=(id,value)=>{document.getElementById(id).value=value??'';};
  resetCouponForm();
  editingCouponCode=coupon.code;
  set('coupon-code-input',coupon.code);
  document.getElementById('coupon-code-input').readOnly=true;
  set('coupon-type-input',fixed?'fixed':'percentage');
  toggleCouponValueLabel(fixed?'fixed':'percentage');
  set('coupon-percent-input',Number.isFinite(value)?value:'');
  set('coupon-min-order-input',coupon.minOrder??coupon.minSubtotal);
  set('coupon-max-discount-input',coupon.maxDiscount);
  set('coupon-max-uses-input',coupon.usageLimit??coupon.maxUses);
  set('coupon-expires-input',String(coupon.expiryDate||coupon.expiresAt||'').slice(0,10));
  set('coupon-product-scope',coupon.validProductIds?.join(', '));
  set('coupon-category-scope',coupon.validCategories?.join(', '));
  document.querySelectorAll('[name=coupon-item-scope]').forEach(field=>{field.checked=Boolean(coupon.validItemTypes?.includes(field.value));});
  document.getElementById('coupon-active-input').checked=coupon.active!==false;
  document.getElementById('coupon-cancel-edit').classList.remove('hidden');
  document.getElementById('coupon-form').scrollIntoView({block:'nearest'});
}

export async function toggleCouponActive(index) {
  const c = adminState.coupons[index];
  if (!c) return;
  if (!await storage.saveCoupon({...c,active:c.active===false})) {
    showAdminToast('Could not change the coupon status.', 'error');
    return;
  }
  if (editingCouponCode===c.code) resetCouponForm();
  await loadData();
  showAdminToast(c.active===false?`Enabled ${c.code}.`:`Disabled ${c.code}.`);
}

export async function handleCreateCoupon(e) {
  e.preventDefault();
  const code = document.getElementById('coupon-code-input').value.trim().toUpperCase();
  const type = document.getElementById('coupon-type-input').value;
  const val = Number(document.getElementById('coupon-percent-input').value);
  const minSubtotal = Number(document.getElementById('coupon-min-order-input').value) || 0;
  const maxDiscountInput=document.getElementById('coupon-max-discount-input').value;
  const maxDiscount = maxDiscountInput===''?null:Number(maxDiscountInput);
  const maxUses = Number(document.getElementById('coupon-max-uses-input').value)||null;
  const expiresAt = document.getElementById('coupon-expires-input').value || null;

  if (!/^[A-Z0-9_-]{1,40}$/.test(code) || !Number.isFinite(val) || val<=0 || (type==='percentage' && val>100)) {
    showAdminToast('Enter a valid discount. A percentage cannot exceed 100.','error');
    return;
  }
  const scope=id=>(document.getElementById(id)?.value || '').split(',').map(value=>value.trim()).filter(Boolean);

  const productIds=scope('coupon-product-scope').map(value=>adminState.products.find(product=>product.sku?.toUpperCase()===value.toUpperCase())?.id||value);
  const categories=scope('coupon-category-scope');
  if (productIds.some(id=>!adminState.products.some(product=>product.id===id)) ||
    categories.some(id=>!adminState.categories.some(category=>category.id===id))) {
    showAdminToast('Enter valid product SKUs or IDs and category IDs.','error');
    return;
  }
  const exists = adminState.coupons.find(c => c.code.trim().toUpperCase() === code);
  if (exists && exists.code!==editingCouponCode) {
    showAdminToast('This coupon code exists.', 'error');
    return;
  }

  const newCoupon = {
    ...exists,
    code: code,
    type: type,
    discountPercent: type === 'percentage' ? val : null,
    discountFixed: type === 'fixed' ? val : null,
    value: val,
    minSubtotal: minSubtotal,
    minOrder: minSubtotal,
    maxDiscount: maxDiscount,
    maxUses: maxUses,
    usageLimit: maxUses,
    usageCount: exists?.usageCount ?? 0,
    expiresAt: expiresAt,
    expiryDate: expiresAt,
    validProductIds:[...new Set(productIds)],
    validCategories:[...new Set(categories)],
    validItemTypes:[...document.querySelectorAll('[name=coupon-item-scope]:checked')].map(field=>field.value),
    active: document.getElementById('coupon-active-input').checked,
    desc: type === 'fixed' ? `خصم ثابت ${val} ج.م` : `خصم ${val}%`
  };

  if (!await storage.saveCoupon(newCoupon)) {
    showAdminToast('Could not save the coupon.', 'error');
    return;
  }
  
  resetCouponForm();

  await loadData();
  showAdminToast(`Saved ${code}.`);
}

export async function deleteCoupon(index) {
  const c = adminState.coupons[index];
  if (!confirm(`هل أنت متأكد من حذف كود الخصم "${c.code}"؟`)) return;
  const filtered = adminState.coupons.filter((_, i) => i !== index);
  try {
    localStorage.setItem('stickify21_coupons', JSON.stringify(filtered));
  } catch(err) {}
  await loadData();
  showAdminToast(`تم حذف كود الخصم "${c.code}"`);
}

// ==========================================
// SHOWCASE CONTROLLER (R8)
// ==========================================
let renderAdminShowcase = ()=>{};

async function saveOwnerSettings(transform) {
  if (!await verifyAdminSession()) throw Error('Demo session expired');
  const update=async()=>{
    const next=transform(await storage.getSettings());
    await storage.saveSettings(next);
    adminState.settings=next;
  };
  if (navigator.locks?.request) await navigator.locks.request('stickify21-owner-settings',update);
  else await update();
}

// ==========================================
// SETTINGS & BACKUP CONTROLLER
// ==========================================
export async function renderSettings() {
  const settings = adminState.settings || await storage.getSettings();
  adminState.settings = settings;
  const deliverySettings=document.getElementById('delivery-owner-settings');
  if (deliverySettings) mountDeliverySettings(deliverySettings,settings,delivery=>saveOwnerSettings(latest=>({...latest,...delivery})));
  const printSettings=document.getElementById('print-owner-settings');
  if (printSettings) mountPrintSettings(printSettings,settings.customPricing,customPricing=>saveOwnerSettings(latest=>({...latest,customPricing})));

  const waInput = document.getElementById('setting-whatsapp-number');
  if (waInput) waInput.value = settings.whatsappNumber || CONFIG.WHATSAPP_NUMBER;
  document.getElementById('setting-logo-path').value=settings.logoPath || 'logo.jpg';
  document.getElementById('setting-default-theme').value=settings.defaultTheme==='dark'?'dark':'light';

  // Populate Custom Print Upload Settings (R14)
  const cu = settings.customUpload || DEFAULT_CUSTOM_UPLOAD_POLICY;
  const maxMbEl = document.getElementById('setting-custom-max-mb');
  const maxFilesEl = document.getElementById('setting-custom-max-files');
  const extsEl = document.getElementById('setting-custom-exts');
  if (maxMbEl) maxMbEl.value = cu.maxFileSizeMb || DEFAULT_CUSTOM_UPLOAD_POLICY.maxFileSizeMb;
  if (maxFilesEl) maxFilesEl.value = cu.maxFiles || DEFAULT_CUSTOM_UPLOAD_POLICY.maxFiles;
  if (extsEl) extsEl.value = (cu.allowedExtensions || DEFAULT_CUSTOM_UPLOAD_POLICY.allowedExtensions).join(',');

  document.getElementById('pay-acc-cod-active').checked=settings.cashOnDeliveryEnabled!==false;
  const configured=settings.electronicPaymentsConfigured===true?settings.paymentAccounts || []:[];
  for (const [provider,prefix,target] of [['instapay','instapay','handle'],['vodafone_cash','vodafone','number']]) {
    const account=configured.find(entry=>entry.type===provider) || {};
    const input=field=>document.getElementById('pay-acc-'+prefix+'-'+field);
    input('active').checked=account.active===true;
    input(target).value=account[target] || '';
    input('holder').value=account.holder || '';
    input('instructions').value=account.instructionsEn || '';
    input('instructions-ar').value=account.instructionsAr || '';
  }

  // Populate WhatsApp Templates (A7)
  const templates = settings.whatsappTemplates || CONFIG.WHATSAPP_TEMPLATES || {};
  const readyTpl = document.getElementById('wa-template-ready');
  const shippedTpl = document.getElementById('wa-template-shipped');
  if (readyTpl) readyTpl.value = templates.ready || CONFIG.WHATSAPP_TEMPLATES.ready;
  if (shippedTpl) shippedTpl.value = templates.shipped || CONFIG.WHATSAPP_TEMPLATES.shipped;

}

export async function savePaymentAccountsSettings() {
  const input=id=>document.getElementById('pay-acc-'+id);
  const account=(type,prefix,target)=>{
    const field=key=>input(prefix+'-'+key);
    return {type,active:field('active').checked,[target]:field(target).value.trim(),holder:field('holder').value.trim(),
      instructionsEn:field('instructions').value.trim(),instructionsAr:field('instructions-ar').value.trim()};
  };
  const insta=account('instapay','instapay','handle');
  const vodafone=account('vodafone_cash','vodafone','number');
  const wallet=validateEgyptianPhone(vodafone.number);
  const cashOnDeliveryEnabled=input('cod-active').checked;
  const status=document.getElementById('payment-settings-status');
  if ((insta.active && !/^[A-Za-z0-9_.-]+@[A-Za-z0-9_.-]+$/.test(insta.handle)) || (vodafone.active && !wallet.valid)) {
    status.textContent=adminText('Enter a valid address or mobile number for each enabled account.','اكتب عنوان أو رقم موبايل صحيح لكل حساب مفعّل.');
    return;
  }
  if (wallet.valid) vodafone.number=wallet.value;
  try {
    await saveOwnerSettings(current=>({...current,cashOnDeliveryEnabled,electronicPaymentsConfigured:true,
      paymentAccounts:[insta,vodafone,...(current.paymentAccounts || []).filter(entry=>!['instapay','vodafone_cash'].includes(entry.type))]}));
    status.textContent=adminText('Payment methods saved.','تم حفظ طرق الدفع.');
  } catch {status.textContent=adminText('Could not save payment methods.','تعذّر حفظ طرق الدفع.');}
}

export async function saveWhatsAppTemplatesSettings() {
  const readyVal = document.getElementById('wa-template-ready')?.value.trim() || CONFIG.WHATSAPP_TEMPLATES.ready;
  const shippedVal = document.getElementById('wa-template-shipped')?.value.trim() || CONFIG.WHATSAPP_TEMPLATES.shipped;
  try {
    await saveOwnerSettings(current=>({...current,whatsappTemplates:{...current.whatsappTemplates,ready:readyVal,shipped:shippedVal}}));
    showAdminToast(adminText('WhatsApp templates saved.','تم حفظ قوالب رسائل واتساب.'));
  } catch {showAdminToast(adminText('Could not save templates.','تعذّر حفظ القوالب.'),'error');}
}

export function resetWhatsAppTemplates() {
  const readyTpl = document.getElementById('wa-template-ready');
  const shippedTpl = document.getElementById('wa-template-shipped');
  if (readyTpl) readyTpl.value = CONFIG.WHATSAPP_TEMPLATES.ready;
  if (shippedTpl) shippedTpl.value = CONFIG.WHATSAPP_TEMPLATES.shipped;
  showAdminToast('تمت استعادة قوالب الواتساب الافتراضية');
}

export async function handleSaveStoreSettings(e) {
  e.preventDefault();
  const form=e.currentTarget;
  const feedback=form.querySelector('[role=status]');
  const phone=validateEgyptianPhone(document.getElementById('setting-whatsapp-number').value);
  const logoPath=document.getElementById('setting-logo-path').value.trim();
  const defaultTheme=document.getElementById('setting-default-theme').value;
  if (!phone.valid || !/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:png|jpe?g|webp|svg)$/i.test(logoPath)) {
    feedback.textContent=adminText('Enter a valid Egyptian mobile number and a relative image path.','اكتب رقم موبايل مصري صحيح ومسار صورة داخل المشروع.');
    return;
  }
  const submit=form.querySelector('[type=submit]');
  submit.disabled=true;
  try {
    const preview=new Image();
    preview.src=logoPath;
    await preview.decode();
    await saveOwnerSettings(current=>({...current,brandName:'STICKIFY 21',defaultLanguage:'en',
      whatsappNumber:'2'+phone.value,logoPath,defaultTheme:defaultTheme==='dark'?'dark':'light'}));
    feedback.textContent=adminText('Store settings saved.','تم حفظ إعدادات المتجر.');
  } catch {
    feedback.textContent=adminText('Could not save settings. Check that the logo file opens.','تعذّر حفظ الإعدادات. تأكد إن ملف اللوجو بيفتح.');
  } finally {submit.disabled=false;}
}

export function showAdminToast(message, type = 'success') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  const bg = type === 'error' ? 'bg-red-600 text-white' : (type === 'warning' ? 'bg-amber-500 text-zinc-950' : 'bg-zinc-900 text-white');
  toast.className = `px-4 py-3 rounded-xl text-xs font-bold shadow-xl flex items-center gap-2 transform transition-all duration-200 translate-y-3 opacity-0 ${bg}`;
  
  const icon = document.createElement('span');
  icon.textContent = '';
  const text = document.createElement('span');
  text.textContent = message;

  toast.appendChild(icon);
  toast.appendChild(text);
  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.remove('translate-y-3', 'opacity-0');
  }, 10);

  setTimeout(() => {
    toast.classList.add('translate-y-3', 'opacity-0');
    setTimeout(() => toast.remove(), 250);
  }, 3000);
}

// Window exposures
window.verifyAdminPin = verifyAdminPin;
window.unlockDashboard = unlockDashboard;
window.lockAdmin = lockAdmin;
window.switchTab = switchTab;
window.handleOrderStatusChange = handleOrderStatusChange;
window.promptCancelOrder = promptCancelOrder;
window.handleOrderFilterChange = handleOrderFilterChange;
window.resetOrderFilters = resetOrderFilters;
window.toggleOrderSelect = toggleOrderSelect;
window.toggleSelectAllOrders = toggleSelectAllOrders;
window.exportOrdersCsv = exportOrdersCsv;
window.exportSelectedOrdersCsv = exportSelectedOrdersCsv;
window.bulkUpdateOrderStatus = bulkUpdateOrderStatus;
window.batchPrintSelectedSlips = batchPrintSelectedSlips;
window.openOrderDetailModal = openOrderDetailModal;
window.closeOrderDetailModal = closeOrderDetailModal;
window.handleModalStatusChange = handleModalStatusChange;
window.promptCancelCurrentOrder = promptCancelCurrentOrder;
window.openWhatsAppImportModal = openWhatsAppImportModal;
window.closeWhatsAppImportModal = closeWhatsAppImportModal;
window.submitWhatsAppImport = submitWhatsAppImport;
window.exportAllDataJson = exportAllDataJson;
window.importDataJson = importDataJson;
window.handleResetDemoData = handleResetDemoData;
window.handleResetDemoDataWithPrompt = handleResetDemoDataWithPrompt;
window.editCategory = editCategory;
window.cancelEditCategory = cancelEditCategory;
window.deleteCategory = deleteCategory;
window.reorderCategory = reorderCategory;
window.handleCategoryFileUpload = handleCategoryFileUpload;
window.updateCategoryPreview = updateCategoryPreview;
window.handleSaveCategory = handleSaveCategory;
window.handleAdminProductSearch = handleAdminProductSearch;
window.handleAdminProductCategoryFilter = handleAdminProductCategoryFilter;
window.toggleProductInStock = toggleProductInStock;
window.suggestSkuForCurrentCategory = suggestSkuForCurrentCategory;
window.handleProductTypeChange = handleProductTypeChange;
window.updateProductOfferPreview = updateProductOfferPreview;
window.refreshProductCategoryPreview = () => {
  applyProductVariantFields();
  updateProductOfferPreview();
};
window.quickUpdatePrice = quickUpdatePrice;
window.openProductModal = openProductModal;
window.closeProductModal = closeProductModal;
window.handleProductFileUpload = handleProductFileUpload;
window.updateProductPreview = updateProductPreview;
window.handleSaveProduct = handleSaveProduct;
window.deleteProduct = deleteProduct;
window.toggleCouponValueLabel = toggleCouponValueLabel;
window.editCoupon = editCoupon;
window.resetCouponForm = resetCouponForm;
window.renderCoupons = renderCoupons;
window.toggleCouponActive = toggleCouponActive;
window.handleCreateCoupon = handleCreateCoupon;
window.deleteCoupon = deleteCoupon;
window.renderSettings = renderSettings;
window.handleSaveStoreSettings = handleSaveStoreSettings;
window.getNextLogicalStep = getNextLogicalStep;
window.handleQuickNextStep = handleQuickNextStep;
window.handleUndoStatusChange = handleUndoStatusChange;
window.dismissStatusUndoToast = dismissStatusUndoToast;
window.openShippingDispatchModal = openShippingDispatchModal;
window.closeShippingDispatchModal = closeShippingDispatchModal;
window.toggleCustomCourierInput = toggleCustomCourierInput;
window.confirmShippingDispatch = confirmShippingDispatch;
window.toggleOrderPacksExpand = toggleOrderPacksExpand;
window.handleChangePasscode = handleChangePasscode;
window.setOrdersQuickFilter = setOrdersQuickFilter;
window.verifyCurrentOrderPayment = verifyCurrentOrderPayment;
window.saveInternalOrderNote = saveInternalOrderNote;
window.downloadOrderArtwork = downloadOrderArtwork;
window.handleModalPaymentStatusChange = handleModalPaymentStatusChange;
window.openFullProofImageModal = openFullProofImageModal;
window.savePaymentAccountsSettings = savePaymentAccountsSettings;
window.saveWhatsAppTemplatesSettings = saveWhatsAppTemplatesSettings;
window.resetWhatsAppTemplates = resetWhatsAppTemplates;
window.checkBackupReminder = checkBackupReminder;
window.downloadFullBackupNow = downloadFullBackupNow;
window.duplicateProduct = duplicateProduct;
window.toggleProductSelect = toggleProductSelect;
window.toggleSelectAllProducts = toggleSelectAllProducts;
window.updateProductBulkBar = updateProductBulkBar;
window.applyBulkToggleActive = applyBulkToggleActive;
window.applyBulkPricePercent = applyBulkPricePercent;
window.applyBulkCategoryMove = applyBulkCategoryMove;
window.handleBulkUndo = handleBulkUndo;
window.dismissBulkUndoToast = dismissBulkUndoToast;
window.renderDashboardAnalytics = renderDashboardAnalytics;
window.renderStockAlerts = renderStockAlerts;
window.renderStorageUsageMeter = renderStorageUsageMeter;
window.openProductionSummaryModal = openProductionSummaryModal;
window.closeProductionSummaryModal = closeProductionSummaryModal;
// ==========================================
// R14: CUSTOM PRINT REQUESTS & UPLOAD POLICY SETTINGS
// ==========================================
export function renderCustomRequests() {
  const listEl = document.getElementById('admin-custom-requests-list');
  const badgeEl = document.getElementById('custom-requests-count-badge');
  const reqs = adminState.customRequests || [];
  if (badgeEl) badgeEl.textContent = String(reqs.length);
  if (!listEl) return;

  if (reqs.length === 0) {
    listEl.innerHTML = `<div class="p-4 rounded-2xl bg-zinc-50 border border-zinc-200 text-center text-xs text-zinc-400 font-semibold">${orderText('No legacy custom print requests are stored in this browser.', 'لا توجد طلبات طباعة مخصصة مسجلة محلياً حتى الآن.')}</div>`;
    return;
  }

  listEl.innerHTML = reqs.map(req => {
    const filesHtml = (req.files || []).map(f => {
      const sizeKb = Math.max(1, Math.round((f.size || 0) / 1024));
      const dims = f.dimensions ? `${f.dimensions.width}×${f.dimensions.height}px` : '';
      const dpiBadge = f.dpi ? `<span class="px-1.5 py-0.5 rounded font-mono text-[10px] ${f.isLowRes ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}">${f.dpi} DPI</span>` : '';
      return `
        <div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-zinc-50 border border-zinc-200 text-[11px]">
          <div class="flex items-center gap-2 min-w-0">
            <span class="px-1.5 py-0.5 rounded bg-zinc-900 text-white font-mono text-[10px] uppercase">${escapeHtml(f.kind || 'FILE')}</span>
            <span class="font-bold text-zinc-900 truncate">${escapeHtml(f.name || 'file')}</span>
            <span class="text-zinc-500 font-mono">${sizeKb} KB ${dims ? `| ${dims}` : ''}</span>
            ${dpiBadge}
          </div>
          ${f.assetId ? `<button type="button" onclick="downloadCustomRequestAsset(${orderArg(f.assetId)}, ${orderArg(f.name || 'file')})" class="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-black text-white font-bold text-[10px] whitespace-nowrap">${orderText('Download original', 'تحميل الأصلي')}</button>` : ''}
        </div>
      `;
    }).join('');

    return `
      <div class="p-4 rounded-2xl bg-white border border-zinc-200 space-y-2.5 text-xs">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <div class="flex items-center gap-2">
            <span class="font-mono font-black text-[#FF5000]">#${escapeHtml(req.id)}</span>
            <span class="font-bold text-zinc-900">${escapeHtml(req.name || '')}</span>
            <span class="font-mono text-zinc-500">${escapeHtml(req.phone || '')}</span>
          </div>
          <label class="flex items-center gap-2 cursor-pointer select-none px-3 py-1 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold text-[11px]">
            <input type="checkbox" ${req.receivedOnWhatsApp ? 'checked' : ''} onchange="toggleCustomRequestWhatsAppReceived(${orderArg(req.id)}, this.checked)" class="rounded text-emerald-600">
            <span>${orderText('Received on WhatsApp', 'تم الاستلام على واتساب')}</span>
          </label>
        </div>
        <div class="text-[11px] text-zinc-600 flex flex-wrap gap-3 font-mono">
          <span>${orderText('Quantity', 'الكمية:')} <strong>${req.quantity || 10}</strong></span>
          <span>${orderText('Size', 'المقاس:')} <strong>${escapeHtml(req.sizeLabel || req.size || '8 سم')}</strong></span>
          <span>${orderText('Estimated total', 'الإجمالي التقديري:')} <strong class="text-[#FF5000]">${req.total || 0} ${CONFIG.CURRENCY}</strong></span>
        </div>
        ${filesHtml ? `<div class="space-y-1.5 pt-1">${filesHtml}</div>` : ''}
      </div>
    `;
  }).join('');
}

export async function toggleCustomRequestWhatsAppReceived(reqId, checked) {
  await storage.updateCustomPrintRequest(reqId, { receivedOnWhatsApp: Boolean(checked) });
  adminState.customRequests = await storage.getCustomPrintRequests();
  showAdminToast(checked ? orderText('Marked as received on WhatsApp.', 'تم تسجيل الاستلام على واتساب.') : orderText('Receipt marker cleared.', 'تم إلغاء علامة الاستلام.'));
}

export async function downloadCustomRequestAsset(assetId, filename) {
  const blob = await storage.getAssetBlob(assetId);
  if (!blob) {
    showAdminToast(orderText('The file is unavailable in this browser.', 'الملف غير متوفر في هذا المتصفح.'), 'warning');
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'custom-design';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function saveCustomUploadSettings() {
  const maxMb = Math.max(1, Math.min(50, parseInt(document.getElementById('setting-custom-max-mb')?.value || '15', 10) || 15));
  const maxFiles = Math.max(1, Math.min(20, parseInt(document.getElementById('setting-custom-max-files')?.value || '5', 10) || 5));
  const rawExts = (document.getElementById('setting-custom-exts')?.value || '').split(',').map(s => s.trim().toLowerCase().replace(/^\./, '')).filter(Boolean);
  const allowedExtensions = rawExts.length > 0 ? rawExts : DEFAULT_CUSTOM_UPLOAD_POLICY.allowedExtensions;

  const customUpload = {
    allowedExtensions,
    maxFileSizeMb: maxMb,
    maxFiles,
    maxTotalSizeMb: Math.max(maxMb, maxMb * 3)
  };
  try {
    await saveOwnerSettings(current=>({...current,customUpload}));
    showAdminToast(adminText('Upload limits saved.','تم حفظ حدود وصيغ ملفات الطباعة المخصصة.'));
  } catch {showAdminToast(adminText('Could not save upload limits.','تعذّر حفظ حدود الرفع.'),'error');}
}

window.confirmOpaqueProductPng = confirmOpaqueProductPng;
window.cancelOpaqueProductPng = cancelOpaqueProductPng;
window.toggleCustomRequestWhatsAppReceived = toggleCustomRequestWhatsAppReceived;
window.downloadCustomRequestAsset = downloadCustomRequestAsset;
window.saveCustomUploadSettings = saveCustomUploadSettings;
window.renderOrders = renderOrders;
window.goToOrdersPage = goToOrdersPage;
window.toggleAdminTheme = toggleAdminTheme;

document.addEventListener('DOMContentLoaded', initAdmin);
