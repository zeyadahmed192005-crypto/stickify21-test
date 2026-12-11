import { renderImage } from './images.js';
import { PUBLIC_SITE } from '../config/site-config.js';
import { trustHtml } from './homeContent.js';
import {CONFIG} from '../config/config.js';
import {isPublicGalleryItem, POLICY_KEYS, publishedPolicy} from '../domain/editorial.js';
import {validateEgyptianPhone} from '../domain/validation.js';
import {getLanguage, t} from '../i18n/index.js';
import {escapeHtml as text, sanitizeUrl} from '../utils/escape.js';
import {deliveryRateList} from './commerceUi.js';

const aliases = {
  '#/shipping':'#/policies/shipping',
  '#/shipping-returns':'#/policies/shipping',
  '#/returns':'#/policies/returns',
  '#/terms':'#/policies/terms',
  '#/privacy':'#/policies/privacy',
  '#showcase-section':'#/gallery'
};

export function publicRoute(hash) {
  const [,page,policy,extra] = (aliases[hash] || hash).split('/');
  if (extra === undefined && page === 'policies' && (!policy || POLICY_KEYS.includes(policy))) return {page,policy};
  if (policy === undefined && ['about','contact','faq','gallery'].includes(page)) return {page};
  return null;
}

function local(en, ar) {
  return getLanguage() === 'ar' ? ar : en;
}

function heading(title) {
  return '<h1 id="public-page-heading" tabindex="-1">'+text(title)+'</h1>';
}

function link(href, title, classes = '') {
  return '<a class="'+classes+'" href="'+href+'">'+text(title)+'</a>';
}

function about() {
  return `<div class="public-about">
    <div class="public-about-story">
      <h1 id="public-page-heading" tabindex="-1">${t('publicCopyAboutPrefix')} <bdi>STICKIFY 21</bdi></h1>
      <p>${t('publicCopyAboutLead')}</p>
      <div class="public-actions">
        ${link('#/catalog',t('publicCopyBrowseCatalog'),'foundation-button primary')}
        ${link('#/custom-print',t('navCustomPrint'),'foundation-button')}
      </div>
    </div>
    <figure class="public-about-art">
      ${renderImage({key:'TEC-03',alt:t('publicCopyTechStickerAlt'),sizes:'(max-width:600px) 40vw, 280px'})}
      ${renderImage({key:'BOK-01',alt:t('publicCopyBookmarkAlt'),sizes:'(max-width:600px) 40vw, 280px'})}
    </figure>
  </div>
  <div class="public-card-grid">
    <section class="public-panel">
      <h2>${t('publicCopyVinylStickers')}</h2>
      <p>${t('publicCopyAboutStickerSpecs')}</p>
    </section>
    <section class="public-panel">
      <h2>${t('publicCopyAboutBookmarkName')}</h2>
      <p>${t('publicCopyAboutBookmarkSpecs')}</p>
    </section>
    <section class="public-panel">
      <h2>${t('publicCopyCustomPrinting')}</h2>
      <p>${t('publicCopyAboutCustomCopy')}</p>
    </section>
  </div>`;
}

export function supportNumber(settings) {
  const display = validateEgyptianPhone(settings?.whatsappNumber).value || CONFIG.WHATSAPP_DISPLAY;
  const number = '20'+display.slice(1);
  return {href:'https://wa.me/'+number, display, number};
}

function contact(settings) {
  const phone = supportNumber(settings);
  const {href} = phone;
  const {contact:channels} = trustHtml(getLanguage(),phone);
  const topics = [
    [t('publicCopyOrderHelp'),t('publicCopyOrderHelpMessage')],
    [t('publicCopyProductQuestion'),t('publicCopyProductQuestionMessage')],
    [t('publicCopyCustomPrinting'),t('publicCopyPrintQuestionMessage')],
    [t('publicCopyShippingQuestion'),t('publicCopyShippingQuestionMessage')]
  ];
  return `${heading(t('publicCopyContactTitle'))}
    <p class="public-lead">${t('publicCopyContactLead')}</p>
    <div class="public-panel public-contact">
      <a href="${href}?text=${text(encodeURIComponent(t('publicWhatsAppMessage')))}" target="_blank" rel="noopener noreferrer" class="foundation-button primary">${t('publicWhatsAppName')}</a>
      <div class="public-actions public-contact-channels">${channels}</div>
      <div class="public-actions">
        ${topics.map(([label,message])=>`<a class="foundation-button" href="${href}?text=${text(encodeURIComponent(message))}" target="_blank" rel="noopener noreferrer">${text(label)}</a>`).join('')}
      </div>
    </div>
    <div class="public-actions">
      ${link('#/track',t('navTrack'),'public-text-link')}
      ${link('#/faq',t('publicCopyFaqLabel'),'public-text-link')}
    </div>`;
}

export function faqSections() {
  return [
    [t('publicCopyProductsLabel'),[
      [t('publicCopyFaqStickerSizes'),
        t('publicCopyFaqStickerSizesAnswer'),
        ['#/size-guide',t('studioGuideTitle')]],
      [t('publicCopyFaqBookmarkSize'),
        t('publicCopyFaqBookmarkSizeAnswer')]
    ]],
    [t('navTrack'),[
      [t('publicCopyFaqTracking'),
        t('publicCopyFaqTrackingAnswer'),
        ['#/track',t('navTrack')]],
      [t('publicCopyFaqOrderHelp'),
        t('publicCopyFaqOrderHelpAnswer'),
        ['#/contact',t('publicCopyContactTitle')]]
    ]],
    [t('publicCopyCustomPrinting'),[
      [t('publicCopyFaqCustomPrint'),
        t('publicCopyFaqCustomPrintAnswer'),
        ['#/custom-print',t('navCustomPrint')]]
    ]],
    [t('publicCopyPaymentsLabel'),[
      [t('publicCopyFaqPayments'),
        t('publicCopyFaqPaymentsAnswer'),
        ['#/policies/payments',t('publicCopyPaymentPolicy')]]
    ]],
    [t('publicCopyShippingLabel'),[
      [t('publicCopyFaqShipping'),
        t('publicCopyFaqShippingAnswer'),
        ['#/policies/shipping',t('footerShippingRates')]]
    ]]
  ];
}

function faq() {
  return heading(t('publicFaq'))+'<div class="public-faq">'+
    faqSections().map(([category,questions])=>`<section><h2>${text(category)}</h2>${questions.map(([question,answer,action])=>
      `<details><summary>${text(question)}</summary><div><p>${text(answer)}</p>${action ? link(...action,'public-text-link') : ''}</div></details>`
    ).join('')}</section>`).join('')+'</div>';
}

export function policyTitle(key) {
  return {
    shipping:t('publicCopyShippingTitle'),
    returns:t('publicCopyReturnsTitle'),
    cancellation:t('publicCopyCancellationTitle'),
    'custom-printing':t('publicCopyCustomPrinting'),
    payments:t('publicCopyPaymentsLabel'),
    privacy:t('publicCopyPrivacyTitle'),
    terms:t('publicCopyTermsTitle')
  }[key];
}

function approvedText(settings,key) {
  const record = publishedPolicy(settings,key);
  return record ? {
    title:local(record.titleEn,record.titleAr),
    body:local(record.contentEn,record.contentAr)
  } : null;
}

function policyCopy(body) {
  return body.split(/\r?\n[ \t]*\r?\n/).map(part=>'<p>'+text(part)+'</p>').join('');
}

function policies(key,settings,showDeliveryRates) {
  const indexTitle = t('publicPolicies');
  if (!key) {
    return heading(indexTitle)+'<ul class="public-policy-list">'+POLICY_KEYS.map(slug=>
      '<li>'+link('#/policies/'+slug,approvedText(settings,slug)?.title || policyTitle(slug),'foundation-button')+'</li>'
    ).join('')+'</ul>';
  }

  const approved = approvedText(settings,key);
  const body = approved ? '<div class="public-policy-copy">'+policyCopy(approved.body)+'</div>' : `
    <div class="public-panel">
      <h2>${t('publicCopyPendingPolicy')}</h2>
      <p>${t('publicCopyPendingPolicyHelp')}</p>
      ${link('#/contact',t('publicCopyContactTitle'),'public-text-link')}
    </div>`;
  return `${link('#/policies',indexTitle,'home-crumb')}
    ${heading(approved?.title || policyTitle(key))}
    <div id="policy-modal-body" class="public-policy-body">
      ${body}
      ${key === 'shipping' && showDeliveryRates ? `<section class="public-panel public-rates"><h2>${t('footerShippingRates')}</h2>${deliveryRateList(settings || {})}</section>` : ''}
    </div>`;
}

export function galleryPhotos(records) {
  return [...PUBLIC_SITE.gallery,...(Array.isArray(records) ? records : [])]
    .filter(isPublicGalleryItem)
    .map(item=>({item,image:sanitizeUrl(item.image)}))
    .filter(({image})=>image && !/^data:image\/svg/i.test(image))
    .sort((a,b)=>(Number(a.item.order) || 0)-(Number(b.item.order) || 0))
    .map(({item,image})=>{
      const caption = local(item.captionEn || item.captionAr,item.captionAr || item.captionEn);
      const alt = caption || t('publicCopyCustomerPhoto');
      return `<figure class="public-photo showcase-item">
        ${renderImage({record:{image},alt,sizes:'(max-width:600px) 46vw, 320px'})}
        ${caption ? '<figcaption>'+text(caption)+'</figcaption>' : ''}
      </figure>`;
    }).join('');
}

function gallery(records) {
  const photos = galleryPhotos(records);
  return heading(t('publicGallery')) + (photos ? '<div class="gallery-grid">'+photos+'</div>' : `
    <div class="public-panel public-gallery-empty">
      <p>${t('publicCopyGalleryEmpty')}</p>
      ${link('#/catalog',t('publicCopyBrowseCatalog'),'foundation-button')}
    </div>`);
}

export function renderPublicContent(container,route,settings,records,{showDeliveryRates=true}={}) {
  const content = {
    about, contact:()=>contact(settings), faq, policies:()=>policies(route.policy,settings,showDeliveryRates), gallery:()=>gallery(records)
  };
  container.innerHTML = link('#/',t('navHomeFoundation'),'home-crumb')+content[route.page]();
}
