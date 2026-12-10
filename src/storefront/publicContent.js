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
      <h1 id="public-page-heading" tabindex="-1">${local('About','عن')} <bdi>STICKIFY 21</bdi></h1>
      <p>${local('STICKIFY 21 is an independent Egyptian brand making vinyl stickers and bookmarks for the things you use every day.', 'STICKIFY 21 براند مصري مستقل يصنع استيكرات فينيل وفواصل كتب للأشياء التي تستخدمها كل يوم.')}</p>
      <div class="public-actions">
        ${link('#/catalog',local('Browse the catalog','تصفح الكتالوج'),'foundation-button primary')}
        ${link('#/custom-print',t('navCustomPrint'),'foundation-button')}
      </div>
    </div>
    <figure class="public-about-art">
      <img src="assets/editorial/TEC-03.webp" alt="${local('Vinyl sticker from the tech collection','استيكر فينيل من مجموعة التقنية')}">
      <img src="assets/editorial/BOK-01.webp" alt="${local('Printed bookmark from the fantasy books collection','فاصل مطبوع من مجموعة روايات الخيال')}">
    </figure>
  </div>
  <div class="public-card-grid">
    <section class="public-panel">
      <h2>${local('Vinyl stickers','استيكرات الفينيل')}</h2>
      <p>${local('Choose from 6, 8, and 10 cm die-cut vinyl stickers in matte or glossy finishes.','اختر من استيكرات الفينيل المقصوصة بمقاسات 6 و8 و10 سم، بتشطيب مطفي أو لامع.')}</p>
    </section>
    <section class="public-panel">
      <h2>${local('Bookmarks','فواصل الكتب')}</h2>
      <p>${local('Our <bdi>15 × 5 cm</bdi> bookmarks are printed on 350 gsm cardstock with a matte finish.','فواصل كتب بمقاس <bdi>15 × 5</bdi> سم، مطبوعة على ورق مقوى بوزن 350 جم/م² وبتشطيب مطفي.')}</p>
    </section>
    <section class="public-panel">
      <h2>${local('Custom printing','الطباعة المخصصة')}</h2>
      <p>${local('Print your own artwork for a gift, a club, a university society, or a business.','اطبع تصميمك الخاص لهدية أو لنادٍ أو لنشاط جامعي أو لشركة.')}</p>
    </section>
  </div>`;
}

export function supportNumber(settings) {
  const display = validateEgyptianPhone(settings?.whatsappNumber).value || CONFIG.WHATSAPP_DISPLAY;
  const number = '20'+display.slice(1);
  return {href:'https://wa.me/'+number, display, number};
}

function contact(settings) {
  const {href,display} = supportNumber(settings);
  const topics = [
    [local('Order help','المساعدة بشأن طلب'),local('Hi STICKIFY 21, I have a question about an order.','أهلًا STICKIFY 21، لدي سؤال بخصوص طلب.')],
    [local('Product question','سؤال عن منتج'),local('Hi STICKIFY 21, I have a question about a product.','أهلًا STICKIFY 21، لدي سؤال عن أحد المنتجات.')],
    [local('Custom printing','الطباعة المخصصة'),local('Hi STICKIFY 21, I have a question about custom printing.','أهلًا STICKIFY 21، لدي سؤال عن الطباعة المخصصة.')],
    [local('Shipping question','سؤال عن الشحن'),local('Hi STICKIFY 21, I have a question about shipping.','أهلًا STICKIFY 21، لدي سؤال عن الشحن.')]
  ];
  return `${heading(local('Contact','تواصل معنا'))}
    <p class="public-lead">${local('Chat with STICKIFY 21 on WhatsApp. Choose a topic to start a message.','تواصل مع STICKIFY 21 على واتساب. اختر موضوعًا لبدء المحادثة.')}</p>
    <div class="public-panel public-contact">
      <a href="${href}" target="_blank" rel="noopener noreferrer" class="foundation-button primary">WhatsApp <bdi>${display}</bdi></a>
      <div class="public-actions">
        ${topics.map(([label,message])=>`<a class="foundation-button" href="${href}?text=${text(encodeURIComponent(message))}" target="_blank" rel="noopener noreferrer">${text(label)}</a>`).join('')}
      </div>
    </div>
    <div class="public-actions">
      ${link('#/track',t('navTrack'),'public-text-link')}
      ${link('#/faq',local('Frequently asked questions','الأسئلة الشائعة'),'public-text-link')}
    </div>`;
}

function faq() {
  const sections = [
    [local('Products','المنتجات'),[
      [local('What sticker sizes and finishes are available?','ما مقاسات وتشطيبات الاستيكرات المتاحة؟'),
        local('Catalog stickers come in 6, 8, and 10 cm sizes with matte or glossy finishes. Open a design to see its available options.','تتوفر استيكرات الكتالوج بمقاسات 6 و8 و10 سم، بتشطيب مطفي أو لامع. افتح صفحة التصميم لمشاهدة الخيارات المتاحة.'),
        ['#/size-guide',t('studioGuideTitle')]],
      [local('What size are the bookmarks?','ما مقاس فواصل الكتب؟'),
        local('Bookmarks measure 15 × 5 cm. They are printed on 350 gsm cardstock with a matte finish.','مقاس فواصل الكتب 15 × 5 سم. تُطبع على ورق مقوى بوزن 350 جم/م² وبتشطيب مطفي.')]
    ]],
    [local('Orders','الطلبات'),[
      [local('How do I track my order?','كيف أتابع طلبي؟'),
        local('Open Track order and enter your order number and the mobile number you used at checkout.','افتح صفحة تتبع الطلب وأدخل رقم الطلب ورقم الموبايل الذي استخدمته عند إتمام الطلب.'),
        ['#/track',t('navTrack')]],
      [local('Who can help with an existing order?','كيف أحصل على مساعدة بشأن طلب قائم؟'),
        local('Open Contact and choose Order help to start a conversation with the store.','افتح صفحة التواصل واختر المساعدة بشأن طلب لبدء المحادثة مع المتجر.'),
        ['#/contact',local('Contact','تواصل معنا')]]
    ]],
    [local('Custom printing','الطباعة المخصصة'),[
      [local('Can I print my own design?','هل يمكنني طباعة تصميمي الخاص؟'),
        local('Use Custom Print to upload your artwork and choose the finish, dimensions, and quantity. The studio shows the available options.','استخدم صفحة الطباعة المخصصة لرفع تصميمك واختيار التشطيب والمقاس والكمية. يعرض الاستوديو الخيارات المتاحة.'),
        ['#/custom-print',t('navCustomPrint')]]
    ]],
    [local('Payments','الدفع'),[
      [local('Where can I see my payment options?','أين أجد خيارات الدفع؟'),
        local('Checkout shows the payment methods available for your order and any instructions for the method you select.','تعرض صفحة إتمام الطلب طرق الدفع المتاحة لطلبك وتعليمات طريقة الدفع التي تختارها.'),
        ['#/policies/payments',local('Payment policy','سياسة الدفع')]]
    ]],
    [local('Shipping','الشحن'),[
      [local('How much does shipping cost?','كم تبلغ تكلفة الشحن؟'),
        local('Shipping depends on your governorate. View the current rates or select your governorate in the cart to see the cost for your order.','تختلف تكلفة الشحن حسب المحافظة. راجع الأسعار الحالية أو اختر محافظتك في السلة لتعرف تكلفة الشحن لطلبك.'),
        ['#/policies/shipping',t('footerShippingRates')]]
    ]]
  ];
  return heading(t('publicFaq'))+'<div class="public-faq">'+
    sections.map(([category,questions])=>`<section><h2>${text(category)}</h2>${questions.map(([question,answer,action])=>
      `<details><summary>${text(question)}</summary><div><p>${text(answer)}</p>${action ? link(...action,'public-text-link') : ''}</div></details>`
    ).join('')}</section>`).join('')+'</div>';
}

function policyTitle(key) {
  return {
    shipping:local('Shipping and delivery','الشحن والتوصيل'),
    returns:local('Returns and exchanges','الاسترجاع والاستبدال'),
    cancellation:local('Order cancellation','إلغاء الطلبات'),
    'custom-printing':local('Custom printing','الطباعة المخصصة'),
    payments:local('Payments','الدفع'),
    privacy:local('Privacy policy','سياسة الخصوصية'),
    terms:local('Terms of service','الشروط والأحكام')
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

function policies(key,settings) {
  const indexTitle = t('publicPolicies');
  if (!key) {
    return heading(indexTitle)+'<ul class="public-policy-list">'+POLICY_KEYS.map(slug=>
      '<li>'+link('#/policies/'+slug,approvedText(settings,slug)?.title || policyTitle(slug),'foundation-button')+'</li>'
    ).join('')+'</ul>';
  }

  const approved = approvedText(settings,key);
  const body = approved ? '<div class="public-policy-copy">'+policyCopy(approved.body)+'</div>' : `
    <div class="public-panel">
      <h2>${local('Awaiting owner approval','بانتظار اعتماد صاحب المتجر')}</h2>
      <p>${local('Contact the store if you have a question about this policy.','تواصل مع المتجر إذا كان لديك سؤال بشأن هذه السياسة.')}</p>
      ${link('#/contact',local('Contact','تواصل معنا'),'public-text-link')}
    </div>`;
  return `${link('#/policies',indexTitle,'home-crumb')}
    ${heading(approved?.title || policyTitle(key))}
    <div id="policy-modal-body" class="public-policy-body">
      ${body}
      ${key === 'shipping' ? `<section class="public-panel public-rates"><h2>${t('footerShippingRates')}</h2>${deliveryRateList(settings || {})}</section>` : ''}
    </div>`;
}

export function galleryPhotos(records) {
  return (Array.isArray(records) ? records : [])
    .filter(isPublicGalleryItem)
    .map(item=>({item,image:sanitizeUrl(item.image)}))
    .filter(({image})=>image && !/^data:image\/svg/i.test(image))
    .sort((a,b)=>(Number(a.item.order) || 0)-(Number(b.item.order) || 0))
    .map(({item,image})=>{
      const caption = local(item.captionEn || item.captionAr,item.captionAr || item.captionEn);
      const alt = caption || local('Customer photo','صورة من أحد العملاء');
      return `<figure class="public-photo showcase-item">
        <img src="${text(image)}" alt="${text(alt)}" loading="lazy">
        ${caption ? '<figcaption>'+text(caption)+'</figcaption>' : ''}
      </figure>`;
    }).join('');
}

function gallery(records) {
  const photos = galleryPhotos(records);
  return heading(t('publicGallery')) + (photos ? '<div class="gallery-grid">'+photos+'</div>' : `
    <div class="public-panel public-gallery-empty">
      <p>${local('No customer photos have been published yet.','لم تُنشر صور من العملاء بعد.')}</p>
      ${link('#/catalog',local('Browse the catalog','تصفح الكتالوج'),'foundation-button')}
    </div>`);
}

export function renderPublicContent(container,route,settings,records) {
  const content = {
    about, contact:()=>contact(settings), faq, policies:()=>policies(route.policy,settings), gallery:()=>gallery(records)
  };
  container.innerHTML = link('#/',t('navHomeFoundation'),'home-crumb')+content[route.page]();
}
