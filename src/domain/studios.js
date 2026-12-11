import { CONFIG } from '../config/config.js';
import { calculatePackSummary, getProductPriceForSize, moneyToMinor } from './pricing.js';
import { checkProductStock } from './inventory.js';
import { finishesFor, hasCatalogPrice, isBookmark, sizesFor } from '../storefront/catalog.js';

export const PRINT_PAYMENTS = ['cod','instapay','vodafone_cash'];
export const BUNDLE_RATES = Object.fromEntries(Object.entries(CONFIG.PACK_CONFIG)
  .map(([size,{discountRate}])=>[size,Math.round(discountRate*100)]));

export function quoteBundle(selection, target, products) {
  const percent = BUNDLE_RATES[target];
  if (!percent || selection.length > target) return {ok:false,reason:'studioBundleFull'};
  const productsById = new Map(products.map(product=>[product.id,product]));
  const counts = new Map();
  const items = [];
  for (const pick of selection) {
    const product = productsById.get(pick.productId);
    const count = (counts.get(pick.productId) || 0) + 1;
    counts.set(pick.productId,count);
    if (!product || isBookmark(product) || !hasCatalogPrice(product) || !checkProductStock(product,count).available
      || !sizesFor(product).includes(pick.sizeKey) || !finishesFor(product).includes(pick.finish)) {
      return {ok:false,reason:'studioVariantUnavailable'};
    }
    const price = getProductPriceForSize(product,pick.sizeKey,pick.finish);
    if (price === null) return {ok:false,reason:'studioVariantUnavailable'};
    items.push({ id:product.id, productId:product.id, sku:product.sku, name:product.name,
      nameEn:product.nameEn, nameAr:product.nameAr, image:product.image, svg:product.svg,
      sizeKey:pick.sizeKey, finish:pick.finish, quantity:1, price });
  }
  const totals=calculatePackSummary(items,Number(target));
  const complete = items.length === Number(target);
  return {ok:complete,reason:complete?null:'studioBundleIncomplete',items,
    totals:{base:moneyToMinor(totals.rawTotal),discount:moneyToMinor(totals.savings),total:moneyToMinor(totals.discountedTotal)}};
}

const nonNegativeInteger = value => Number.isSafeInteger(value) && value >= 0;
const validDimension = value => Number.isFinite(value) && value > 0;
const ruleKey = ({material,cut,finish}) => JSON.stringify([material,cut,finish]);

export function validatePrintConfig(config) {
  if (!config || !['minWidth','maxWidth','minHeight','maxHeight'].every(key=>validDimension(config[key]))
    || config.maxWidth < config.minWidth || config.maxHeight < config.minHeight
    || !nonNegativeInteger(config.setup ?? 0) || !nonNegativeInteger(config.minCharge ?? 0)
    || !Array.isArray(config.paymentMethods) || !config.paymentMethods.length
    || !config.paymentMethods.every(method=>PRINT_PAYMENTS.includes(method))
    || !Array.isArray(config.rules) || !config.rules.length) return false;
  const seen = new Set();
  for (const rule of config.rules) {
    if (!rule || typeof rule.material !== 'string' || !rule.material.trim()
      || !['die-cut','kiss-cut'].includes(rule.cut) || !['matte','glossy'].includes(rule.finish)
      || !Array.isArray(rule.tiers) || !rule.tiers.length || seen.has(ruleKey(rule))) return false;
    seen.add(ruleKey(rule));
    const minimums = new Set();
    for (const tier of rule.tiers) {
      if (!tier || !nonNegativeInteger(tier.min) || tier.min < 10 || minimums.has(tier.min)
        || !nonNegativeInteger(tier.unit ?? 0) || !nonNegativeInteger(tier.area ?? 0)
        || (tier.unit ?? 0) + (tier.area ?? 0) <= 0) return false;
      minimums.add(tier.min);
    }
  }
  return true;
}

export function quotePrint(job, config) {
  if (!validatePrintConfig(config)) return {ok:false,reason:'studioPrintUnconfigured'};
  const {quantity,width,height} = job;
  if (!nonNegativeInteger(quantity) || quantity < 10) return {ok:false,reason:'studioQuantityError'};
  if (!validDimension(width) || !validDimension(height) || width < config.minWidth || width > config.maxWidth
    || height < config.minHeight || height > config.maxHeight) return {ok:false,reason:'studioDimensionsError'};
  const rule = config.rules.find(candidate=>ruleKey(candidate)===ruleKey(job));
  const tier = rule?.tiers.filter(entry=>entry.min<=quantity).sort((a,b)=>b.min-a.min)[0];
  if (!tier) return {ok:false,reason:'studioPrintUnconfigured'};
  const unit = (tier.unit ?? 0) + Math.round(width * height * (tier.area ?? 0));
  const setup = config.setup ?? 0;
  const calculated = unit * quantity + setup;
  const total = Math.max(calculated,config.minCharge ?? 0);
  if (!nonNegativeInteger(total) || unit <= 0) return {ok:false,reason:'studioPrintUnconfigured'};
  return {ok:true,unit,setup,minimumAdjustment:total-calculated,total};
}

export function intersectPayments(methods, items) {
  return methods.filter(method=>items.every(({allowedPayments})=>!Array.isArray(allowedPayments) || allowedPayments.includes(method)));
}

export function clampSticker({x,y,scale,rotation}) {
  const limitedScale = Math.min(.55,Math.max(.10,scale));
  const inset = limitedScale / 2;
  const clamp = value=>Math.min(1-inset,Math.max(inset,value));
  return {x:clamp(x),y:clamp(y),scale:limitedScale,rotation:((rotation % 360) + 360) % 360};
}
