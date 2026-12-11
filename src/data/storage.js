/**
 * STICKIFY 21 - Unified Async Storage Interface
 * All UI and domain operations interact with this interface.
 * UI never touches localStorage or IndexedDB directly.
 */
import { LocalAdapter } from './localAdapter.js';
import { isLiveStore, liveStoreSettings } from './liveStore.js';
import { SEED_CATEGORIES, SEED_PRODUCTS } from './seed.js';

/**
 * Storage Interface Specification
 * Currently backed by LocalAdapter (localStorage + IndexedDB).
 * Switchable to RemoteAdapter when backend is ready.
 */
class StorageService {
  constructor(adapter = LocalAdapter) {
    this.adapter = adapter;
    this._initialization = null;
  }

  async init() {
    this._initialization ??= this.adapter.init().catch(error=>{
      this._initialization=null;
      throw error;
    });
    return this._initialization;
  }

  // Products
  async getProducts() {
    if (isLiveStore()) return structuredClone(SEED_PRODUCTS);
    await this.init();
    return this.adapter.getProducts();
  }
  async getProduct(productId) {
    await this.init();
    const products = await this.getProducts();
    return products.find(p => p.id === productId) || null;
  }
  async saveProduct(product) {
    await this.init();
    return this.adapter.saveProduct(product);
  }
  async deleteProduct(productId) {
    await this.init();
    return this.adapter.deleteProduct(productId);
  }

  // Orders
  async getOrders() {
    if (isLiveStore()) return [];
    await this.init();
    return this.adapter.getOrders();
  }
  async getOrderById(orderId) {
    await this.init();
    return this.adapter.getOrderById(orderId);
  }
  async createCheckoutOrder(key, create) {
    await this.init();
    return this.adapter.createCheckoutOrder(key, create);
  }
  async createOrder(order, options) {
    await this.init();
    return this.adapter.createOrder(order, options);
  }
  async updateOrder(order) {
    await this.init();
    return this.adapter.updateOrder(order);
  }
  async editOrder(orderId, update) {
    await this.init();
    return this.adapter.editOrder(orderId, update);
  }
  async updateOrderStatus(orderId, newStatus, note) {
    await this.init();
    return this.adapter.updateOrderStatus(orderId, newStatus, note);
  }

  // Categories
  async getCategories() {
    if (isLiveStore()) return structuredClone(SEED_CATEGORIES);
    await this.init();
    return this.adapter.getCategories();
  }
  async saveCategory(category) {
    await this.init();
    return this.adapter.saveCategory(category);
  }
  async reorderCategories(categories) {
    await this.init();
    return this.adapter.reorderCategories(categories);
  }

  // Coupons
  async getCoupons() {
    if (isLiveStore()) return [];
    await this.init();
    return this.adapter.getCoupons();
  }
  async saveCoupon(coupon) {
    await this.init();
    return this.adapter.saveCoupon(coupon);
  }
  async incrementCouponUsage(code) {
    await this.init();
    return this.adapter.incrementCouponUsage(code);
  }

  // Settings
  async getSettings() {
    if (isLiveStore()) return liveStoreSettings();
    await this.init();
    return this.adapter.getSettings();
  }
  async saveSettings(settings) {
    await this.init();
    return this.adapter.saveSettings(settings);
  }

  // Assets & Uploads (IndexedDB)
  async uploadImage(file) {
    await this.init();
    const { compressImageToWebP, saveAssetToIndexedDb } = await import('./localAdapter.js');
    const compressed = await compressImageToWebP(file);
    const assetId = 'asset-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    await saveAssetToIndexedDb(assetId, compressed, { name: file.name, type: 'image/webp' });
    return {
      id: assetId,
      name: file.name,
      size: file.size,
      type: 'image/webp',
      previewUrl: URL.createObjectURL(compressed)
    };
  }

  // R14: Lossless PNG-only Product Art upload preserving alpha channel (<=1200px PNG + 256px PNG thumb)
  async uploadProductPng(file) {
    await this.init();
    const { saveAssetToIndexedDb } = await import('./localAdapter.js');
    const { resizePngKeepingAlpha, sanitizeFilename } = await import('../utils/fileValidation.js');
    const { main, thumb, origWidth, origHeight } = await resizePngKeepingAlpha(file, 1200, 256);
    const baseId = 'png-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    const mainId = baseId;
    const thumbId = baseId + '-thumb';
    const safeName = sanitizeFilename(file.name);
    await saveAssetToIndexedDb(mainId, main.blob, {
      name: safeName,
      mimeType: 'image/png',
      width: main.width,
      height: main.height,
      origWidth,
      origHeight
    });
    await saveAssetToIndexedDb(thumbId, thumb.blob, {
      name: safeName,
      mimeType: 'image/png',
      width: thumb.width,
      height: thumb.height,
      isThumb: true
    });
    return {
      id: mainId,
      thumbId,
      name: safeName,
      mimeType: 'image/png',
      thumbMimeType: 'image/png',
      width: main.width,
      height: main.height,
      size: main.blob.size,
      dataUrl: main.dataUrl,
      thumbDataUrl: thumb.dataUrl
    };
  }

  // R14: Store exact original bytes for customer custom print uploads (no re-encoding)
  async storeOriginalAsset(fileOrBlob, metadata = {}) {
    await this.init();
    const { saveAssetToIndexedDb } = await import('./localAdapter.js');
    const assetId = 'orig-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    await saveAssetToIndexedDb(assetId, fileOrBlob, {
      ...metadata,
      originalPreserved: true
    });
    return {
      id: assetId,
      size: fileOrBlob.size,
      ...metadata
    };
  }

  async getAssetBlob(assetId) {
    await this.init();
    const { getAssetFromIndexedDb } = await import('./localAdapter.js');
    return getAssetFromIndexedDb(assetId);
  }

  // Custom Print Requests (R14)
  async getCustomPrintRequests() {
    if (isLiveStore()) return [];
    await this.init();
    return this.adapter.getCustomPrintRequests();
  }
  async saveCustomPrintRequest(req) {
    await this.init();
    return this.adapter.saveCustomPrintRequest(req);
  }
  async updateCustomPrintRequest(id, updates) {
    await this.init();
    return this.adapter.updateCustomPrintRequest(id, updates);
  }

  // Showcase
  async getShowcase() {
    if (isLiveStore()) return [];
    await this.init();
    return this.adapter.getShowcase();
  }
  async saveShowcase(items) {
    await this.init();
    return this.adapter.saveShowcase(items);
  }
  async saveShowcaseItem(item) {
    await this.init();
    return this.adapter.saveShowcaseItem(item);
  }
  async deleteShowcaseItem(id) {
    await this.init();
    return this.adapter.deleteShowcaseItem(id);
  }

  // Backup & Restore
  async exportData() {
    await this.init();
    return this.adapter.exportData();
  }
  async importData(jsonString) {
    await this.init();
    return this.adapter.importData(jsonString);
  }
  async resetDemoData() {
    await this.init();
    return this.adapter.resetDemoData();
  }
  async getStorageUsage() {
    await this.init();
    return this.adapter.getStorageUsage();
  }
}

/**
 * RemoteAdapter (STUB)
 * Documents the REST API shape for future cloud migration.
 */
export class RemoteAdapter {
  constructor(baseUrl = '/api') {
    this.baseUrl = baseUrl;
  }
  // GET /api/products
  async getProducts() { throw new Error('RemoteAdapter is a stub: backend not deployed.'); }
  // POST /api/products
  async saveProduct(p) { throw new Error('RemoteAdapter is a stub.'); }
  // DELETE /api/products/:id
  async deleteProduct(id) { throw new Error('RemoteAdapter is a stub.'); }
  // GET /api/orders
  async getOrders() { throw new Error('RemoteAdapter is a stub.'); }
  // POST /api/orders
  async createOrder(o) { throw new Error('RemoteAdapter is a stub.'); }
  // PATCH /api/orders/:id/status
  async updateOrderStatus(id, status, note) { throw new Error('RemoteAdapter is a stub.'); }
  // GET /api/categories
  async getCategories() { throw new Error('RemoteAdapter is a stub.'); }
  // GET /api/coupons
  async getCoupons() { throw new Error('RemoteAdapter is a stub.'); }
  // GET /api/settings
  async getSettings() { throw new Error('RemoteAdapter is a stub.'); }
}

// Export single singleton instance
export const storage = new StorageService(LocalAdapter);
