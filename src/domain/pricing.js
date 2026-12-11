/**
 * STICKIFY 21 - Domain Pricing & Cart Calculation Engine
 * Single Source of Truth for all prices, discounts, thresholds, and totals.
 */

import { CONFIG } from '../config/config.js';
import { couponAllowsItem } from './coupons.js';

const positivePrice = value => (
  (typeof value === 'number' || typeof value === 'string') &&
  Number.isFinite(Number(value)) && Number(value) > 0
);

export function validCatalogPricing(pricing) {
  const map = value => value && typeof value==='object' && !Array.isArray(value);
  const priceMap = value => map(value) && Object.values(value).every(price=>Number.isSafeInteger(price) && price>0);
  return Boolean(map(pricing)
    && [pricing.sticker,pricing.bookmark].every(value=>value===undefined || priceMap(value))
    && (pricing.categories===undefined || (map(pricing.categories) && Object.values(pricing.categories).every(priceMap))));
}

export function publicCatalogProducts(products, categories, pricing) {
  const hidden = new Set(categories.filter(category => category.visible === false).map(category => category.id));
  return products.filter(product => !product.archived && !hidden.has(product.category))
    .map(product => ({ ...product, catalogPricing: pricing }));
}

/**
 * Calculates unit price for a given product and size.
 * @param {object} product
 * @param {string} sizeKey - 'small' | 'medium' | 'large' | 'standard'
 * @param {string} finish - 'glossy' | 'matte'
 * @returns {number} Integer price in EGP
 */
export function getProductPriceForSize(product, sizeKey = 'medium', finish = 'matte', pricing = product?.catalogPricing) {
  if (!product) return null;
  const bookmark = product.category === 'bookmarks' || product.type === 'bookmark';
  const variant = bookmark ? 'standard:matte' : sizeKey + ':' + finish;
  const override = product.priceOverrides?.[variant];
  if (Number.isSafeInteger(override) && override > 0) return override / 100;
  const offset = bookmark ? 0 : (CONFIG.STICKER_SIZES.find(size => size.key === sizeKey)?.priceOffset ?? 0);
  const sizedBase = (value,min) => bookmark ? Math.round(Number(value) * 100) / 100
    : Math.max(min, Math.round(Number(value) * 100) + offset * 100) / 100;
  if (positivePrice(product.priceOverride)) return sizedBase(product.priceOverride,1);
  const category = pricing?.categories?.[product.category]?.[variant];
  const global = pricing?.[bookmark ? 'bookmark' : 'sticker']?.[variant];
  const configured = [category, global].find(value => Number.isSafeInteger(value) && value > 0);
  if (configured !== undefined) return configured / 100;
  if (!positivePrice(product.price)) return null;
  return bookmark ? CONFIG.BOOKMARK_SPECS.defaultPrice : CONFIG.STICKER_PRICES[sizeKey] ?? null;
}

/**
 * Calculates tiered pricing breakdown for custom print orders (min 10 pcs).
 * @param {number} quantity - Quantity of custom prints (min 10)
 * @param {string} sizeKey - '6cm' | '8cm' | '10cm' | 'custom'
 * @param {string} finish - 'glossy' | 'matte'
 * @returns {object} Tier calculation details
 */
export function calculateCustomPrintSummary(quantity = 10, sizeKey = '8cm', finish = 'glossy') {
  const qty = Math.max(CONFIG.CUSTOM_PRINT.MIN_QUANTITY, parseInt(quantity, 10) || 10);
  const tier = CONFIG.CUSTOM_PRINT.TIERS.find(t => qty >= t.min && qty <= t.max) || CONFIG.CUSTOM_PRINT.TIERS[0];

  const finishExtra = CONFIG.CUSTOM_PRINT.FINISH_EXTRAS[finish] || 0;
  const sizeExtra = CONFIG.CUSTOM_PRINT.SIZE_EXTRAS[sizeKey] || 0;

  const unitPrice = tier.unitBase + finishExtra + sizeExtra;
  const baseUnitPrice = 20 + finishExtra + sizeExtra;
  const standardTotal = baseUnitPrice * qty;
  const total = unitPrice * qty;
  const savings = Math.max(0, standardTotal - total);

  return {
    quantity: qty,
    unitPrice,
    total,
    standardTotal,
    savings,
    tierLabel: tier.labelAr,
    tierLabelEn: tier.labelEn || tier.labelAr,
    discountPercent: tier.discountPercent
  };
}

export function moneyToMinor(value) {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return null;
  const minor = Math.round(Number(value) * 100);
  return Number.isSafeInteger(minor) && Number(value) >= 0 ? minor : null;
}

export function calculatePackSummary(items, targetSize = 5) {
  const {discountRate}=CONFIG.PACK_CONFIG[targetSize===10?10:5];
  const prices=items.map(item=>moneyToMinor(item.price));
  if (prices.some(price=>price===null)) return null;
  const base=prices.reduce((sum,price)=>sum+price,0);
  const total=Math.round(base*(100-Math.round(discountRate*100))/100);
  return {rawTotal:base/100,discountedTotal:total/100,savings:(base-total)/100,discountRate};
}

export function groupCartItemsIntoPacks(items = [], strategy = CONFIG.AUTO_PACK_STRATEGY) {
  const units=[];
  const other=[];
  const lines=items.map((item,originalIndex)=>({...item,originalIndex}));
  if (lines.some(item=>moneyToMinor(item.price)===null)) {
    return {groupedLines:lines,nudge:null,packSavings:0,looseStickerCount:0,missingPrice:true};
  }
  for (const item of lines) {
    const standard=(!item.type || item.type==='sticker') && item.category!=='bookmarks'
      && !/^(?:BM|BOK)-/i.test(item.sku??'') && !item.preview && !item.previewPlaced;
    if (!standard || !Number.isInteger(item.quantity) || item.quantity<1 || item.quantity>99) {
      other.push(item);
      continue;
    }
    for (let index=0;index<item.quantity;index++) units.push({...item,quantity:1});
  }
  if (strategy==='lowest_price' || strategy==='highest_price') {
    const direction=strategy==='lowest_price'?1:-1;
    units.sort((a,b)=>direction*(moneyToMinor(a.price)-moneyToMinor(b.price)));
  }
  const looseStickerCount=units.length;
  const tens=Math.floor(looseStickerCount/10);
  const remainder=looseStickerCount%10;
  const hasFive=remainder>=5;
  const packs=[];
  let savingsMinor=0;
  function pack(size) {
    const contents=units.splice(0,size);
    const totals=calculatePackSummary(contents,size);
    savingsMinor+=moneyToMinor(totals.savings);
    packs.push({
      id:'auto-pack-'+packs.length,type:'pack',autoPack:true,packSize:size,size,quantity:1,
      price:totals.discountedTotal,packPrice:totals.discountedTotal,rawTotal:totals.rawTotal,
      savings:totals.savings,discountRate:totals.discountRate,items:contents,
    });
  }
  for (let index=0;index<tens;index++) pack(10);
  if (hasFive) pack(5);
  const leftovers=new Map();
  for (const unit of units) {
    const existing=leftovers.get(unit.originalIndex);
    if (existing) existing.quantity++;
    else leftovers.set(unit.originalIndex,unit);
  }
  const target=remainder>0?(hasFive?10:5):10;
  const progress=remainder||10;
  const nudge=looseStickerCount?{
    neededCount:target-progress,target,progress,
    completeKey:tens?(hasFive?'buyAutoMixedApplied':'buyAutoTenApplied'):hasFive?'buyAutoFiveApplied':null,
    nextKey:remainder?(hasFive?(tens?'buyAutoExtraUpgrade':'buyAutoUpgrade'):(tens?'buyAutoExtraFive':'buyAutoUnlock')):null,
  }:null;
  return {groupedLines:[...packs,...leftovers.values(),...other],nudge,packSavings:savingsMinor/100,looseStickerCount};
}

/**
 * Calculates comprehensive cart figures.
 * Free shipping is strictly evaluated on the post-discount subtotal.
 * @param {object} params
 * @param {Array<object>} params.items - Cart items
 * @param {object|null} params.coupon - Active coupon { code, discountPercent, discountFixed, type, minOrder }
 * @param {string|null} params.governorate - Selected Egyptian governorate
 * @param {string|null} [params.strategy] - Pack strategy
 * @returns {object} Cart calculation breakdown
 */
export function calculateCart({ items = [], coupon = null, governorate = null, strategy = null }) {
  const { groupedLines, nudge, packSavings, looseStickerCount, missingPrice } = groupCartItemsIntoPacks(items, strategy ?? CONFIG.AUTO_PACK_STRATEGY);

  const lineAmounts = groupedLines.map(item=>(moneyToMinor(item.price) ?? 0)
    * Math.max(1,parseInt(item.quantity,10) || 1));
  const subtotalMinor = lineAmounts.reduce((sum,value)=>sum+value,0);
  const eligibleMinor = groupedLines.reduce((sum,item,index)=>couponAllowsItem(coupon,item) ? sum+lineAmounts[index] : sum,0);
  const subtotal = subtotalMinor / 100;
  let discountMinor = 0;
  let couponWarning = null;
  if (coupon && eligibleMinor > 0) {
    if (eligibleMinor < Math.round((Number(coupon.minOrder) || 0) * 100)) {
      couponWarning = 'Coupon minimum is not met by eligible items.';
    } else if (coupon.type === 'fixed' || coupon.discountFixed) {
      discountMinor = Math.round((Number(coupon.discountFixed || coupon.value) || 0) * 100);
    } else {
      const pct = Math.min(100,Math.max(0,Number(coupon.discountPercent || coupon.value) || 0));
      discountMinor = Math.round(eligibleMinor * pct / 100);
    }
  }
  discountMinor = Math.min(eligibleMinor,Math.max(0,discountMinor));
  const discount = discountMinor / 100;
  const postDiscountSubtotal = (subtotalMinor - discountMinor) / 100;

  // Free shipping rule: evaluated on post-discount subtotal
  let threshold = CONFIG.FREE_SHIPPING_THRESHOLD;
  let ratesMap = { ...CONFIG.SHIPPING_RATES };
  let defaultShipping = CONFIG.DEFAULT_SHIPPING;

  try {
    if (typeof localStorage !== 'undefined') {
      const rawSettings = localStorage.getItem('stickify21_settings');
      if (rawSettings) {
        const parsed = JSON.parse(rawSettings);
        if (parsed.freeShippingThreshold !== undefined) {
          threshold = Number(parsed.freeShippingThreshold);
        }
        if (parsed.shippingRates) {
          ratesMap = { ...ratesMap, ...parsed.shippingRates };
        }
        if (parsed.defaultShipping !== undefined) {
          defaultShipping = Number(parsed.defaultShipping);
        }
      }
    }
  } catch (e) {}

  const isFreeShipping = subtotal > 0 && Math.round(postDiscountSubtotal*100) > Math.round(threshold*100);
  const freeShippingRemaining = isFreeShipping ? 0 : Math.max(0, (Math.round(threshold*100)+1-(subtotalMinor-discountMinor))/100);
  const freeShippingProgress = threshold > 0 ? Math.min(100, Math.round((postDiscountSubtotal / threshold) * 100)) : 100;

  // Shipping rate lookup
  let shippingRate = defaultShipping;
  if (governorate) {
    // Lookup by exact name or in ratesMap or CONFIG.GOVERNORATES
    if (ratesMap[governorate] !== undefined) {
      shippingRate = ratesMap[governorate];
    } else {
      const govObj = CONFIG.GOVERNORATES.find(g => g.nameAr === governorate || g.id === governorate);
      if (govObj) {
        shippingRate = ratesMap[govObj.nameAr] !== undefined ? ratesMap[govObj.nameAr] : govObj.rate;
      }
    }
  }

  const shipping = subtotal === 0 ? 0 : (isFreeShipping ? 0 : shippingRate);
  const total = missingPrice ? null : postDiscountSubtotal + shipping;

  return {
    subtotal,
    eligibleSubtotal: eligibleMinor / 100,
    discount,
    postDiscountSubtotal,
    shipping,
    total,
    isFreeShipping,
    freeShippingRemaining,
    freeShippingProgress,
    couponWarning,
    itemCount: items.reduce((sum, item) => sum + (parseInt(item.quantity, 10) || 1), 0),
    groupedLines,
    nudge,
    packSavings,
    looseStickerCount
  };
}

/**
 * Generates a deterministic unique line key for merging cart items.
 * @param {object} item
 * @returns {string} Unique identifier for line merge
 */
export function generateCartLineKey(item) {
  if (item.type === 'pack') {
    const sortedIds = (item.itemIds || []).slice().sort().join(':');
    return `pack:${item.packSize || 5}:${item.sizeKey || 'medium'}:${sortedIds}`;
  }
  return `item:${item.productId}:${item.sizeKey || 'medium'}`;
}
