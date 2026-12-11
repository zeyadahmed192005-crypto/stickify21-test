import { CONFIG } from '../config/config.js';
import { PUBLIC_SITE } from '../config/site-config.js';
import { t } from '../i18n/index.js';
import { escapeHtml as text, sanitizeUrl } from '../utils/escape.js';
import { categoryMatches, startingPrice, storefrontCollections } from './catalog.js';
import { catalogMoney } from './cards.js';

export function collectionsHtml(categories, products, label, responsive = Boolean(globalThis.document?.documentElement.dataset.siteBase)) {
  return storefrontCollections(categories).map(entry => {
    const {id,image,category} = entry;
    const source = sanitizeUrl(category?.image) || (image ? (responsive?'assets/responsive/collection-':'assets/editorial/')+image+'.webp' : '');
    const prices = products.filter(product => categoryMatches(product,id)).map(product => startingPrice(product)).filter(price => price !== null);
    const art = source ? '<img src="'+text(source)+'" alt="" loading="lazy" decoding="async" width="88" height="88">' : '';
    const cost = prices.length ? '<small>'+text(t('storePriceFrom')+' '+catalogMoney(Math.min(...prices)))+'</small>' : '';
    return '<a class="collection-tile" href="#/catalog?category='+encodeURIComponent(id)+'">'+art+'<span>'+text(label(entry))+'</span>'+cost+'</a>';
  }).join('');
}

export function trustHtml(lang, wa) {
  const phone = PUBLIC_SITE.telephone || ('+'+wa.number);
  const waLink = wa.href+'?text='+encodeURIComponent(t('publicWhatsAppMessage'));
  const link = (href,label,extra='') => '<a href="'+text(href)+'" '+extra+'>'+text(label)+'</a>';
  const items = [
    text(PUBLIC_SITE.delivery?.[lang]),
    link('#/shipping',t('footerShippingRates')),
    text(PUBLIC_SITE.paymentMethods?.[lang]),
    link('#/policies/returns',t('publicReturnsLink')),
    link(waLink,t('footerWhatsappSupport')),
  ].filter(Boolean);
  const profile = (value,label) => /^https:\/\//i.test(value) ? link(value,label) : '';
  const profiles = [
    profile(PUBLIC_SITE.instagram,'Instagram'),
    profile(PUBLIC_SITE.facebook,'Facebook'),
    PUBLIC_SITE.email && link('mailto:'+PUBLIC_SITE.email,PUBLIC_SITE.email),
  ].filter(Boolean);
  return {
    strip: '<ul>'+items.map(item=>'<li>'+item+'</li>').join('')+'</ul>',
    mobile: link(waLink,t('publicWhatsAppName'),'class="mobile-whatsapp"'),
    contact: link('tel:'+phone,PUBLIC_SITE.telephone || wa.display,'dir="ltr"')+profiles.join(''),
    location: text(PUBLIC_SITE.location?.[lang] || ''),
  };
}

export function bundleExample() {
  const unit = CONFIG.STICKER_PRICES.small;
  const totals = [5,10].map(count=>catalogMoney(Math.round(unit*count*(1-CONFIG.PACK_CONFIG[count].discountRate)*100)/100));
  return t('publicBundleExample',{unit:catalogMoney(unit), five:totals[0], ten:totals[1]});
}

export function reviewsHtml(lang) {
  const reviews=PUBLIC_SITE.reviews.filter(review=>review.approved===true && review.consent===true && review.copy?.[lang]?.trim());
  if (!reviews.length) return '';
  return '<h2>'+text(t('publicReviews'))+'</h2><div class="public-card-grid">'+reviews.map(review=>
    '<figure class="public-panel"><blockquote>'+text(review.copy[lang])+'</blockquote>'+
      (review.author?'<figcaption>'+text(review.author)+'</figcaption>':'')+'</figure>'
  ).join('')+'</div>';
}
