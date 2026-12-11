import { getLanguage, t } from '../i18n/index.js';
import { checkProductStock } from '../domain/inventory.js';
import { escapeHtml, sanitizeSvg, sanitizeUrl } from '../utils/escape.js';
import { isBookmark, startingPrice } from './catalog.js';

export function productName(product) {
  const name = getLanguage() === 'ar'
    ? product.nameAr || product.name || product.nameEn
    : product.nameEn || product.name || product.nameAr;
  const skuSuffix = ' - ' + product.sku;
  return name?.endsWith(skuSuffix) ? name.slice(0,-skuSuffix.length) : name || product.sku;
}

export function productUrl(product) {
  return '#/product/' + encodeURIComponent(typeof document!=='undefined' && document.documentElement.dataset.siteBase ? product.sku : product.id);
}

export function artwork(product, { eager = false } = {}) {
  const url = sanitizeUrl(product.image);
  const svg = url ? '' : sanitizeSvg(product.svg);
  const svgImage = svg && 'data:image/svg+xml,' + encodeURIComponent(svg);
  const source = url || svgImage;
  const responsive = (product.publicResponsiveImage || (typeof document!=='undefined' && document.documentElement.dataset.siteBase))
    && url==='catalog/'+product.sku+'.png';
  const variants = responsive ? ' srcset="assets/responsive/'+escapeHtml(product.sku)+'-240.webp 240w, assets/responsive/'+
    escapeHtml(product.sku)+'-480.webp 480w" sizes="(max-width: 520px) 45vw, (max-width: 950px) 25vw, 320px"' : '';
  const unavailable = '<span class="artwork-missing"' + (source ? ' hidden' : '') + '>' + t('artworkUnavailable') + '</span>';
  return source
    ? '<img alt="' + escapeHtml(productName(product)) + '" src="' + escapeHtml(source) + '" width="320" height="320"' + (eager ? ' fetchpriority="high"' : '') + variants + ' loading="' + (eager ? 'eager' : 'lazy') + '" decoding="async" data-catalog-artwork>' + unavailable
    : unavailable;
}

export function catalogMoney(price) {
  return new Intl.NumberFormat(getLanguage()==='ar'?'ar-EG':'en-EG',{
    style:'currency',currency:'EGP',maximumFractionDigits:2,minimumFractionDigits:0,
  }).format(price);
}

export function card(product, favorites, size, { featured = false, recent = false, finish, eager = false } = {}) {
  const id = escapeHtml(product.id);
  const href = escapeHtml(productUrl(product));
  const name = escapeHtml(productName(product));
  const selected = favorites.includes(product.id);
  const stock = checkProductStock(product).available;
  const price = startingPrice(product,size,finish);
  const cost = price === null ? t('storePriceMissing') : (isBookmark(product) || (size && size !== 'all') ? '' : t('storePriceFrom') + ' ')
    + catalogMoney(price);
  return `<article class="editorial-card ${featured || recent ? '' : 'sticker-card'} ${recent ? 'recently-viewed-card' : ''}" data-product-id="${id}">
    <div class="card-plate">
      <a href="${href}" class="card-art-link" aria-label="${name}">${artwork(product,{eager})}</a>
      <button type="button" class="editorial-heart wishlist-toggle-btn" data-favorite="${id}" aria-label="${escapeHtml(t('storeFavorite',{product:productName(product)}))}" aria-pressed="${selected}">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="${selected?'currentColor':'none'}" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20.8 8.6c0 4.5-8.8 9.4-8.8 9.4s-8.8-4.9-8.8-9.4A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8.8 1.6Z"/></svg>
      </button>
    </div>
    <div class="card-copy">
      <p class="card-type">${t(isBookmark(product)?'storeBookmark':'storeSticker')}${!stock?' · '+t('storeUnavailable'):''}</p>
      <h3><a href="${href}">${name}</a></h3>
      <p class="card-price" dir="auto">${escapeHtml(cost)}</p>
    </div>
  </article>`;
}
