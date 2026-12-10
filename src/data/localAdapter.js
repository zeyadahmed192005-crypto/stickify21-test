/**
 * STICKIFY 21 - Local Storage & IndexedDB Adapter
 */
import { CONFIG } from '../config/config.js';
import { compareSchemaVersions, CURRENT_SCHEMA_VERSION, migrateStorageBundle } from './migrations.js';
import { prepareLegacySnapshot } from './migrationPreview.js';
import { validCatalogPricing } from '../domain/pricing.js';
import { SEED_PRODUCTS, SEED_CATEGORIES, SEED_COUPONS, SEED_SHOWCASE } from './seed.js';
import { DEFAULT_POLICIES } from './policies.js';
import { stripEmoji } from '../utils/emoji.js';

const STORAGE_KEYS = {
  SCHEMA: 'stickify21_schema_version',
  PRODUCTS: 'stickify21_products',
  ORDERS: 'stickify21_orders',
  CATEGORIES: 'stickify21_categories',
  COUPONS: 'stickify21_coupons',
  SETTINGS: 'stickify21_settings',
  CART: 'stickify21_cart',
  SHOWCASE: 'stickify21_showcase',
  CUSTOM_REQUESTS: 'stickify21_custom_requests'
};

const recordKeys = {
  products:STORAGE_KEYS.PRODUCTS,orders:STORAGE_KEYS.ORDERS,categories:STORAGE_KEYS.CATEGORIES,
  coupons:STORAGE_KEYS.COUPONS,showcase:STORAGE_KEYS.SHOWCASE,customRequests:STORAGE_KEYS.CUSTOM_REQUESTS,
  settings:STORAGE_KEYS.SETTINGS,schemaVersion:STORAGE_KEYS.SCHEMA,
};

function readRecords() {
  const records = {};
  for (const [field,key] of Object.entries(recordKeys)) {
    const raw=localStorage.getItem(key);
    if (raw!==null) records[field]=field==='schemaVersion' ? raw.replace(/^"|"$/g,'') : JSON.parse(raw);
  }
  return records;
}

function validateSettings(settings) {
  if (settings===undefined) return;
  if (!settings || typeof settings!=='object' || Array.isArray(settings)) {
    throw new TypeError('Invalid STICKIFY 21 settings.');
  }
  if ((settings.catalogPricing!=null && !validCatalogPricing(settings.catalogPricing))
    || (settings.paymentAccounts!=null && (!Array.isArray(settings.paymentAccounts)
    || settings.paymentAccounts.some(account=>!account || typeof account!=='object' || Array.isArray(account))))) {
    throw new TypeError('Invalid pricing or payment settings in the backup.');
  }
}

function writeRecords(records) {
  const updates=Object.entries(recordKeys).filter(([field])=>Object.hasOwn(records,field))
    .map(([field,key])=>({key,before:localStorage.getItem(key),after:JSON.stringify(records[field])}));
  const written=[];
  try {
    for (const entry of updates) {
      localStorage.setItem(entry.key,entry.after);
      written.push(entry);
    }
  } catch(error) {
    // Free the written slots first to avoid failing rollback on the same quota limit.
    for (const {key} of written) localStorage.removeItem(key);
    for (const {key,before} of written) if (before!==null) localStorage.setItem(key,before);
    throw error;
  }
}

function withOrderStoreLock(action) {
  return globalThis.navigator?.locks?.request
    ? navigator.locks.request('stickify21-demo-order-write',action)
    : action();
}

const seedStore=()=>{
  const hostedDemo=globalThis.document?.querySelector('meta[name="stickify21-demo-origin"]')?.content === globalThis.location?.origin
    && globalThis.location?.hostname.endsWith('.app.github.dev');
  const sampleOrder={
    id:'S21-DEMO-0001', demoCheckout:true, status:'pending', paymentMethod:'cod', total:75,
    date:new Date().toISOString(), customer:{name:'Demo Customer', city:'Demo City', address:'42 Sample Street'},
    lines:[{type:'sticker',sku:'DEMO-STICKER',nameEn:'Sample vinyl sticker',quantity:3,price:25,total:75}],
  };
  const settings={
    brandName:CONFIG.BRAND_NAME,whatsappNumber:hostedDemo?'0':CONFIG.WHATSAPP_NUMBER,
    freeShippingThreshold:CONFIG.FREE_SHIPPING_THRESHOLD,
  };
  if (hostedDemo) settings.paymentAccounts=[];
  return {
    products:SEED_PRODUCTS,categories:SEED_CATEGORIES,coupons:SEED_COUPONS,showcase:SEED_SHOWCASE,
    orders:hostedDemo?[sampleOrder]:[],customRequests:[],settings,schemaVersion:CURRENT_SCHEMA_VERSION,
  };
};

const DB_NAME = 'stickify21_assets_db';
const DB_VERSION = 1;
const ASSETS_STORE = 'custom_assets';

/**
 * Open IndexedDB for large binary image assets
 */
function openAssetsDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      return reject(new Error('IndexedDB not supported in this environment'));
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(ASSETS_STORE)) {
        db.createObjectStore(ASSETS_STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Save image asset to IndexedDB
 * @param {string} id - Asset ID
 * @param {Blob|string} blob - Image blob or data URL
 * @param {Object} metadata
 */
export async function saveAssetToIndexedDb(id, blob, metadata = {}) {
  try {
    const db = await openAssetsDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(ASSETS_STORE, 'readwrite');
      const store = tx.objectStore(ASSETS_STORE);
      const record = { id, blob, metadata, createdAt: new Date().toISOString() };
      const req = store.put(record);
      req.onsuccess = () => resolve(id);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('[STICKIFY 21] IndexedDB write failed, falling back to in-memory/localStorage', err);
    return id;
  }
}

/**
 * Retrieve image asset from IndexedDB
 * @param {string} id
 */
export async function getAssetFromIndexedDb(id) {
  try {
    const db = await openAssetsDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(ASSETS_STORE, 'readonly');
      const store = tx.objectStore(ASSETS_STORE);
      const req = store.get(id);
      req.onsuccess = () => resolve(req.result ? req.result.blob : null);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('[STICKIFY 21] IndexedDB read failed', err);
    return null;
  }
}

export async function listLocalAssets() {
  const db = await openAssetsDb();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(ASSETS_STORE, 'readonly').objectStore(ASSETS_STORE).getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

/**
 * Compress image client-side to max 1000px WebP
 * @param {File|Blob} file
 * @param {number} maxDimension
 * @param {number} quality
 * @returns {Promise<Blob>}
 */
export async function compressImageToWebP(file, maxDimension = 1000, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let width = img.width;
      let height = img.height;

      if (width > maxDimension || height > maxDimension) {
        if (width > height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Canvas WebP export failed'));
      }, 'image/webp', quality);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

/**
 * Safe JSON parser with corruption snapshotting
 */
function safeLoad(key, fallback) {
  if (typeof localStorage === 'undefined') return fallback;
  const raw = localStorage.getItem(key);
  if (!raw) return fallback;

  try {
    return JSON.parse(raw);
  } catch (err) {
    console.error(`[STICKIFY 21 Storage] Corrupted JSON in "${key}":`, err);
    try {
      localStorage.setItem(`${key}_corrupt_${Date.now()}`, raw);
    } catch (saveErr) {}
    return fallback;
  }
}

function safeSave(key, value) {
  if (typeof localStorage === 'undefined') return false;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.error(`[STICKIFY 21 Storage] Failed to save key "${key}":`, err);
    return false;
  }
}

function editOrderStore(update) {
  const persist = () => {
    const orders = JSON.parse(localStorage.getItem(STORAGE_KEYS.ORDERS) ?? '[]');
    if (!Array.isArray(orders)) throw new TypeError('Invalid local order store');
    return update(orders);
  };
  return withOrderStoreLock(persist);
}

export const LocalAdapter = {
  /**
   * Initialize and seed storage on first run
   */
  async init() {
    return withOrderStoreLock(()=>{
      const current=readRecords();
      if (!Object.keys(current).length) {
        writeRecords(seedStore());
        return;
      }
      const {candidate}=prepareLegacySnapshot({products:[],...current});
      validateSettings(candidate.settings);
      if (current.schemaVersion && compareSchemaVersions(current.schemaVersion,CURRENT_SCHEMA_VERSION) === 0) return;
      const migrated=migrateStorageBundle(candidate);
      prepareLegacySnapshot(migrated);
      const stamp=Date.now();
      localStorage.setItem(`stickify21_migration_snapshot_${CURRENT_SCHEMA_VERSION}_${stamp}`,JSON.stringify(current));
      writeRecords(migrated);
      safeSave('stickify21_last_migration_report',migrated.migrationReport);
    });
  },

  // Products
  async getProducts() {
    const products=safeLoad(STORAGE_KEYS.PRODUCTS,[]);
    return Array.isArray(products) ? products.filter(p=>p && typeof p==='object').map(p=>{
      let updated = false;
      let finish = p.finish;
      let finishes = p.finishes;
      if (finish === 'holographic') {
        finish = 'glossy';
        updated = true;
      }
      if (Array.isArray(finishes) && finishes.includes('holographic')) {
        finishes = finishes.filter(f => f !== 'holographic');
        if (!finishes.includes('glossy')) finishes.push('glossy');
        updated = true;
      }

      // Strip any emojis from product strings
      const cleanNameAr = stripEmoji(p.nameAr || p.name);
      const cleanDescAr = stripEmoji(p.descAr || p.desc);
      const cleanBadgeAr = stripEmoji(p.badgeAr || p.badge);
      const cleanNameEn = stripEmoji(p.nameEn || p.name);
      const cleanDescEn = stripEmoji(p.descEn || p.desc);
      const cleanBadgeEn = stripEmoji(p.badgeEn || p.badge);
      const tags = Array.isArray(p.tags) ? p.tags : (p.category ? [p.category] : []);

      if (cleanNameAr !== p.nameAr || cleanDescAr !== p.descAr || cleanBadgeAr !== p.badgeAr || !p.nameEn || !p.tags) {
        updated = true;
      }

      if (updated) {
        return {
          ...p,
          finish,
          finishes,
          tags,
          name: cleanNameAr,
          nameAr: cleanNameAr,
          desc: cleanDescAr,
          descAr: cleanDescAr,
          badge: cleanBadgeAr,
          badgeAr: cleanBadgeAr,
          nameEn: cleanNameEn || cleanNameAr,
          descEn: cleanDescEn || cleanDescAr,
          badgeEn: cleanBadgeEn || cleanBadgeAr
        };
      }
      return p;
    }) : [];
  },
  async saveProduct(product) {
    const cleanProduct = {
      ...product,
      name: stripEmoji(product.nameAr || product.name),
      nameAr: stripEmoji(product.nameAr || product.name),
      desc: stripEmoji(product.descAr || product.desc),
      descAr: stripEmoji(product.descAr || product.desc),
      badge: stripEmoji(product.badgeAr || product.badge),
      badgeAr: stripEmoji(product.badgeAr || product.badge),
      nameEn: stripEmoji(product.nameEn || product.name),
      descEn: stripEmoji(product.descEn || product.desc),
      badgeEn: stripEmoji(product.badgeEn || product.badge)
    };
    const products = await this.getProducts();
    const idx = products.findIndex(p => p.id === cleanProduct.id);
    if (idx !== -1) {
      products[idx] = { ...products[idx], ...cleanProduct };
    } else {
      products.unshift(cleanProduct);
    }
    return safeSave(STORAGE_KEYS.PRODUCTS, products)?cleanProduct:null;
  },
  async deleteProduct(productId) {
    const products = await this.getProducts();
    const filtered = products.filter(p => p.id !== productId);
    safeSave(STORAGE_KEYS.PRODUCTS, filtered);
    return true;
  },

  // Orders
  async getOrders() {
    return safeLoad(STORAGE_KEYS.ORDERS, []);
  },
  async getOrderById(orderId) {
    const orders = await this.getOrders();
    return orders.find(o => o.id === orderId) || null;
  },
  async createCheckoutOrder(key, create) {
    return editOrderStore(orders => {
      const existing = orders.find(order=>order.demoCheckout && order.idempotencyKey===key);
      if (existing) return existing;
      const order = create(orders);
      if (!order || orders.some(saved=>saved.id===order.id)) throw new Error('Order identity conflict');
      localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify([order,...orders]));
      return order;
    });
  },
  async createOrder(order, { preserveExisting = false } = {}) {
    if (preserveExisting) {
      return editOrderStore(orders => {
        if (orders.some(saved => saved.id === order.id)) return null;
        localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify([order, ...orders]));
        return order;
      });
    }
    const orders = await this.getOrders();
    const existingIdx = orders.findIndex(o => o.id === order.id);
    if (existingIdx !== -1) {
      orders[existingIdx] = { ...orders[existingIdx], ...order };
    } else {
      orders.unshift(order);
    }
    safeSave(STORAGE_KEYS.ORDERS, orders);
    return order;
  },
  async updateOrder(order) {
    return this.createOrder(order);
  },
  async editOrder(orderId, update) {
    return editOrderStore(orders => {
      const index = orders.findIndex(order => order.id === orderId);
      if (index < 0) throw new Error('Order record is unavailable.');
      const order = update(orders[index]);
      orders[index] = order;
      localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(orders));
      return order;
    });
  },
  async updateOrderStatus(orderId, newStatus, note = '') {
    const orders = await this.getOrders();
    const idx = orders.findIndex(o => o.id === orderId);
    if (idx === -1) {
      throw new Error(`الطلب رقم [${orderId}] غير موجود.`);
    }

    const order = orders[idx];
    const history = Array.isArray(order.statusHistory) ? [...order.statusHistory] : [];
    history.push({
      status: newStatus,
      timestamp: new Date().toISOString(),
      note: note || `تحديث الحالة إلى ${newStatus}`
    });

    order.status = newStatus;
    order.statusHistory = history;
    order.updatedAt = new Date().toISOString();

    orders[idx] = order;
    safeSave(STORAGE_KEYS.ORDERS, orders);
    return order;
  },

  // Categories
  async getCategories() {
    const categories=safeLoad(STORAGE_KEYS.CATEGORIES,[]);
    const iconMap = { '🔖': 'bookmark', '💻': 'code', '⚡': 'quote', '📐': 'faculty', '🍖': 'anime', '🎮': 'gaming', '💪': 'fitness', '🍊': 'brand' };
    return Array.isArray(categories) ? categories.filter(category=>category && typeof category==='object').map(c=>{
      let iconKey = c.iconKey || iconMap[c.icon] || 'tag';
      let nameAr = stripEmoji(c.nameAr || c.name);
      let badge = stripEmoji(c.badge || '');
      if (c.iconKey !== iconKey || c.nameAr !== nameAr || c.icon || c.badge !== badge) {
        const copy = { ...c, iconKey, nameAr, badge };
        delete copy.icon;
        return copy;
      }
      return c;
    }) : [];
  },
  async saveCategory(cat) {
    const categories = await this.getCategories();
    const idx = categories.findIndex(c => c.id === cat.id);
    if (idx !== -1) {
      categories[idx] = { ...categories[idx], ...cat };
    } else {
      categories.push(cat);
    }
    return safeSave(STORAGE_KEYS.CATEGORIES, categories)?cat:null;
  },
  async reorderCategories(ordered) {
    const list = await this.getCategories();
    const latest = new Map(list.map(category=>[category.id,category]));
    const reordered = ordered.map((category,index)=>{
      const current=latest.get(category.id) ?? category;
      latest.delete(category.id);
      return {...current,storefrontOrder:index};
    });
    return safeSave(STORAGE_KEYS.CATEGORIES,[...reordered,...latest.values()]);
  },

  // Coupons
  async getCoupons() {
    return safeLoad(STORAGE_KEYS.COUPONS, SEED_COUPONS);
  },
  async saveCoupon(coupon) {
    const coupons = await this.getCoupons();
    const idx = coupons.findIndex(c => c.code.toUpperCase() === coupon.code.toUpperCase());
    if (idx !== -1) {
      coupons[idx] = { ...coupons[idx], ...coupon };
    } else {
      coupons.push(coupon);
    }
    return safeSave(STORAGE_KEYS.COUPONS, coupons)?coupon:null;
  },
  async incrementCouponUsage(code) {
    const coupons = await this.getCoupons();
    const coupon = coupons.find(c => c.code.toUpperCase() === code.toUpperCase());
    if (coupon) {
      coupon.usageCount = (coupon.usageCount || 0) + 1;
      safeSave(STORAGE_KEYS.COUPONS, coupons);
    }
  },

  // Settings
  async getSettings() {
    const defaultSettings = {
      brandName: CONFIG.BRAND_NAME,
      whatsappNumber: CONFIG.WHATSAPP_NUMBER,
      freeShippingThreshold: CONFIG.FREE_SHIPPING_THRESHOLD,
      defaultShipping: CONFIG.DEFAULT_SHIPPING,
      shippingRates: { ...CONFIG.SHIPPING_RATES },
      governorates: CONFIG.GOVERNORATES.map(g => ({ ...g })),
      paymentAccounts: (CONFIG.PAYMENT_ACCOUNTS || []).map(a => ({ ...a })),
      whatsappTemplates: { ...(CONFIG.WHATSAPP_TEMPLATES || {}) },
      policies: JSON.parse(JSON.stringify(DEFAULT_POLICIES))
    };
    const loaded = safeLoad(STORAGE_KEYS.SETTINGS, defaultSettings);
    return {
      ...defaultSettings,
      ...loaded,
      paymentAccounts: loaded.paymentAccounts || defaultSettings.paymentAccounts,
      whatsappTemplates: { ...defaultSettings.whatsappTemplates, ...(loaded.whatsappTemplates || {}) },
      policies: { ...defaultSettings.policies, ...(loaded.policies || {}) }
    };
  },
  async saveSettings(settings) {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
    return settings;
  },

  // Showcase
  async getShowcase() {
    return safeLoad(STORAGE_KEYS.SHOWCASE, SEED_SHOWCASE);
  },
  async saveShowcase(items) {
    localStorage.setItem(STORAGE_KEYS.SHOWCASE, JSON.stringify(items));
    return items;
  },
  async saveShowcaseItem(item) {
    const list = await this.getShowcase();
    const cleanItem = {
      id: item.id || 'sc-' + Date.now(),
      image: item.image || '',
      captionAr: stripEmoji(item.captionAr || item.caption || ''),
      captionEn: stripEmoji(item.captionEn || item.caption || ''),
      deviceTag: item.deviceTag || 'other',
      productId: item.productId || '',
      active: item.active !== false,
      order: item.order !== undefined ? item.order : list.length + 1
    };
    const idx = list.findIndex(x => x.id === cleanItem.id);
    if (idx !== -1) {
      list[idx] = cleanItem;
    } else {
      list.push(cleanItem);
    }
    safeSave(STORAGE_KEYS.SHOWCASE, list);
    return cleanItem;
  },
  async deleteShowcaseItem(id) {
    const list = await this.getShowcase();
    const filtered = list.filter(x => x.id !== id);
    safeSave(STORAGE_KEYS.SHOWCASE, filtered);
    return true;
  },

  // Export / Import
  async exportData() {
    const live=readRecords();
    return {
      app:'STICKIFY 21',exportedAt:new Date().toISOString(),
      products:[],orders:[],categories:[],coupons:[],showcase:[],customRequests:[],settings:{},
      ...live,schemaVersion:live.schemaVersion || CURRENT_SCHEMA_VERSION,
    };
  },
  async importData(jsonString) {
    const {candidate}=prepareLegacySnapshot(JSON.parse(jsonString));
    if (candidate.app!=='STICKIFY 21') throw new TypeError('Invalid STICKIFY 21 backup.');
    validateSettings(candidate.settings);
    const updated=candidate.schemaVersion===CURRENT_SCHEMA_VERSION?candidate:migrateStorageBundle(candidate);
    prepareLegacySnapshot(updated);
    return withOrderStoreLock(async()=>{
      const snapshot=await this.exportData();
      localStorage.setItem(`stickify21_pre_import_snapshot_${Date.now()}`,JSON.stringify(snapshot));
      writeRecords(updated);
      return true;
    });
  },

  // Reset existing demo records only after saving a recovery snapshot.
  async resetDemoData() {
    return withOrderStoreLock(async()=>{
      const snapshot=await this.exportData();
      localStorage.setItem(`stickify21_pre_reset_snapshot_${Date.now()}`,JSON.stringify(snapshot));
      writeRecords(seedStore());
      return true;
    });
  },

  // Storage Meter Calculator (A13)
  async getStorageUsage() {
    let localBytes = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        const val = localStorage.getItem(key);
        localBytes += (key.length + (val ? val.length : 0)) * 2; // UTF-16
      }
    } catch (e) {}

    let idbBytes = 0;
    try {
      const db = await openAssetsDb();
      const tx = db.transaction(ASSETS_STORE, 'readonly');
      const store = tx.objectStore(ASSETS_STORE);
      const all = await new Promise((res, rej) => {
        const req = store.getAll();
        req.onsuccess = () => res(req.result || []);
        req.onerror = () => rej(req.error);
      });
      for (const item of all) {
        if (item.blob) idbBytes += item.blob.size || 0;
      }
    } catch (e) {}

    const totalBytes = localBytes + idbBytes;
    const totalKb = Math.max(1, Math.round(totalBytes / 1024));
    const totalMb = (totalBytes / (1024 * 1024)).toFixed(2);
    // Reference 5MB quota
    const budgetBytes = 5 * 1024 * 1024;
    const percent = Math.min(100, Math.max(1, Math.round((totalBytes / budgetBytes) * 100)));

    return {
      localBytes,
      idbBytes,
      totalBytes,
      totalKb,
      totalMb,
      percent
    };
  },

  // Custom Print Requests (R14)
  async getCustomPrintRequests() {
    const list = safeLoad(STORAGE_KEYS.CUSTOM_REQUESTS, []);
    return Array.isArray(list) ? list : [];
  },

  async saveCustomPrintRequest(request) {
    const list = await this.getCustomPrintRequests();
    const idx = list.findIndex(r => r.id === request.id);
    if (idx > -1) {
      list[idx] = { ...list[idx], ...request };
    } else {
      list.unshift(request);
    }
    safeSave(STORAGE_KEYS.CUSTOM_REQUESTS, list);
    return request;
  },

  async updateCustomPrintRequest(requestId, updates) {
    const list = await this.getCustomPrintRequests();
    const idx = list.findIndex(r => r.id === requestId);
    if (idx === -1) return null;
    list[idx] = { ...list[idx], ...updates };
    safeSave(STORAGE_KEYS.CUSTOM_REQUESTS, list);
    return list[idx];
  }
};
