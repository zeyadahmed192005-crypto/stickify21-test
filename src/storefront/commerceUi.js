import { CONFIG } from '../config/config.js';
import { getLanguage, t, translateGovernorate } from '../i18n/index.js';
import { escapeHtml } from '../utils/escape.js';
import { checkoutQuote } from '../domain/commerce.js';
import { moneyToMinor } from '../domain/pricing.js';
import { artwork, catalogMoney } from './cards.js';
import { cutLabel, finishLabel, moneyMinor, option, paymentLabel, pickPrompt, sizeLabel, studioHeader } from './studioUi.js';

const text = escapeHtml;
const orderLabels={pending:'buyStatusPending',confirmed:'buyStatusConfirmed',preparing:'buyStatusPreparing',
  shipped:'buyStatusShipped',delivered:'buyStatusDelivered',cancelled:'buyStatusCancelled'};
const payLabels={pending:'buyPaymentPending',awaiting_proof:'buyPaymentProof',under_review:'buyPaymentReview',not_confirmed:'buyPaymentNotConfirmed',
  paid:'buyPaymentPaid',refunded:'buyPaymentRefunded',rejected:'buyPaymentRejected',uncollected:'buyPaymentUncollected'};

export function lineName(item) {
  if (item.autoPack) return t('studioPackName',{target:item.packSize});
  const name=getLanguage()==='ar' ? item.nameAr||item.nameEn||item.name : item.nameEn||item.name||item.nameAr;
  return text(name || item.sku || t('storeSticker'));
}

export function deliveryOptions(value,settings) {
  const groups=new Map();
  for (const governorate of CONFIG.GOVERNORATES) {
    const rule=settings.deliveryRules?.[governorate.id];
    const group=rule?.group || '';
    const label=translateGovernorate(governorate.nameAr) + (rule?.available===false ? ' · '+t('storeUnavailable'):'');
    const options=groups.get(group) || [];
    options.push(option(governorate.id,label,value,typeof settings.acceptingOrders==='boolean' && rule?.available===false));
    groups.set(group,options);
  }
  return pickPrompt()+[...groups].map(([group,rows])=>group?'<optgroup label="'+text(group)+'">'+rows.join('')+'</optgroup>':rows.join('')).join('');
}

export function deliveryRateList(settings) {
  const {threshold}=checkoutQuote({items:[],settings});
  const rows=CONFIG.GOVERNORATES.map(({id,nameAr})=>{
    const quote=checkoutQuote({items:[],settings,destination:id});
    const rate=quote.shippingReason?t(quote.shippingReason):moneyMinor(quote.shipping);
    const exception=!quote.shippingReason && !quote.freeShippingAllowed?' · '+t('buyFreeUnavailable'):'';
    return '<div class="flex justify-between gap-3"><dt>'+text(translateGovernorate(nameAr))+'</dt><dd class="text-end"><bdi>'+text(rate+exception)+'</bdi></dd></div>';
  });
  return '<p>'+t('buyRateRule',{threshold:moneyMinor(threshold)})+'</p><dl class="space-y-2">'+rows.join('')+'</dl>';
}

function variants(item) {
  if (item.type==='bookmark') return '<bdi>15 × 5 cm</bdi> · '+t('finishMatte');
  if (item.type==='custom_print' && item.custom) {
    const job=item.custom;
    return '<bdi>'+text(job.width)+' × '+text(job.height)+' cm</bdi> · '+text(job.printQuantity)+' · '+text(job.material)+' · '+cutLabel(job.cut)+' · '+finishLabel(job.finish);
  }
  if (!item.sizeKey || !item.finish) return '';
  return '<bdi>'+sizeLabel(item.sizeKey).replace('cm',' cm')+'</bdi> · '+finishLabel(item.finish);
}

function orderReviewLine(item,price) {
  const contents=item.type==='pack' && Array.isArray(item.items) && item.items.length
    ? '<details><summary>'+t('buyBundleContents')+'</summary><ul class="buy-bundle-contents">'
      +item.items.map(part=>'<li>'+lineName(part)+' · '+variants(part)+'</li>').join('')+'</ul></details>'
    : variants(item);
  return '<li><div><span>'+lineName(item)+' × '+text(item.quantity)+'</span>'
    +(contents?'<div class="studio-note">'+contents+'</div>':'')+'</div><bdi>'+price+'</bdi></li>';
}

export function bundleNotice({nudge,packSavings}) {
  if (!nudge) return '';
  const {completeKey,nextKey,progress,target,neededCount}=nudge;
  const stickers=t(neededCount===1?'buyAutoOneSticker':'buyAutoManyStickers',{count:neededCount});
  const progressLabel=t('buyAutoProgress',{progress,target});
  return `<aside class="buy-auto-notice studio-panel">
    <div role="status" aria-atomic="true">
      ${completeKey?'<strong>'+t(completeKey)+'</strong>':''}
      ${nextKey?'<p>'+t(nextKey,{stickers})+'</p>':''}
      <p>${t('buyAutoSaved',{amount:moneyMinor(packSavings)})}</p>
    </div>
    <label>${progressLabel}<progress value="${progress}" max="${target}"></progress></label>
    <a class="foundation-button" href="#/catalog">${t('buyAutoAdd')}</a>
  </aside>`;
}

export function autoPackLine(item,actions) {
  return `<article class="studio-panel buy-auto-pack">
    <h2>${t('studioPackName',{target:item.packSize})}</h2>
    <p><del><bdi>${catalogMoney(item.rawTotal)}</bdi></del> <strong><bdi>${catalogMoney(item.price)}</bdi></strong>
      · ${t('buyAutoPercent',{percent:Math.round(item.discountRate*100)})} · ${t('buyAutoSaved',{amount:catalogMoney(item.savings)})}</p>
    <details data-auto-pack-id="${text(item.id)}"><summary>${t('buyBundleContents')}</summary>
      <ul class="buy-bundle-contents">${item.items.map(part=>'<li>'+lineName(part)+' · '+variants(part)+'</li>').join('')}</ul>
      ${actions}
    </details>
  </article>`;
}

export function cartLine(item,index,warning,cartQuantity=item.quantity) {
  const bundle=item.type==='pack';
  const print=item.type==='custom_print';
  const unitPrice=moneyToMinor(item.price);
  const linePrice=unitPrice===null?t('storePriceMissing'):moneyMinor(unitPrice*item.quantity);
  const art=bundle ? (item.items ?? []).slice(0,4).map(part=>artwork(part,{sizes:'48px',fallbackWidth:240,decorative:true})).join('') : print?'':artwork(item,{sizes:'96px',fallbackWidth:240});
  return `<article class="buy-cart-item studio-panel" data-buy-index="${index}">
    <div class="buy-cart-art ${bundle?'buy-pack-art':''}">${art || '<span>'+t('studioArtwork')+'</span>'}</div>
    <div class="buy-cart-copy">
      <p class="studio-note">${t(bundle?'studioYourBundle':print?'studioPrintTitle':item.type==='bookmark'?'storeBookmark':'storeSticker')}</p>
      <h2>${lineName(item)}</h2>
      ${bundle ? '<p>'+t('studioSelected',{current:item.items?.length ?? 0,target:item.packSize || item.size})+'</p>' : '<p>'+variants(item)+'</p>'}
      ${print && item.custom ? '<p class="studio-note">'+text(item.custom.artworkName)+'</p>' : ''}
      ${warning?'<p class="buy-error">'+t(warning.reason)+(warning.price!==undefined?' '+catalogMoney(warning.price):'')+'</p>':''}
      <div class="buy-item-actions">
        ${!bundle && !print ? `<div class="buy-quantity">
          <button type="button" class="foundation-button" data-buy-qty="-1" aria-label="${t('buyLess')}" ${cartQuantity<=1?'disabled':''}>−</button>
          <output>${text(cartQuantity)}</output>
          <button type="button" class="foundation-button" data-buy-qty="1" aria-label="${t('buyMore')}" ${cartQuantity>=99?'disabled':''}>+</button>
        </div>` : ''}
        ${bundle ? '<button type="button" class="foundation-button" data-edit-studio-bundle="'+text(item.id)+'">'+t('studioEditBundle')+'</button>'
          : print ? '<a class="foundation-button" href="#/custom-print">'+t('buyEditPrint')+'</a>'
          : '<button type="button" class="foundation-button" data-buy-edit>'+t('buyEdit')+'</button>'}
        ${warning?.price!==undefined?'<button type="button" class="foundation-button" data-buy-price>'+t('buyUpdatePrice')+'</button>':''}
        <button type="button" class="foundation-button" data-buy-remove>${t('studioRemove')}</button>
      </div>
    </div>
    <strong class="buy-line-price">${linePrice}${cartQuantity!==item.quantity?' <small>'+t('buyAutoLoose',{count:item.quantity})+'</small>':''}</strong>
  </article>`;
}

export function summary(quote,includeLines=false) {
  return `
    ${includeLines?bundleNotice(quote):''}
    <h2>${t('buyReview')}</h2>
    ${includeLines ? '<ul class="buy-review-lines">'+quote.lines.map(({item,subtotal})=>orderReviewLine(item,moneyToMinor(item.price)===null?t('storePriceMissing'):moneyMinor(subtotal))).join('')+'</ul>':''}
    <dl class="studio-price buy-totals">
      <dt>${t('buySubtotal')}</dt><dd><bdi>${quote.missingPrice?t('buyPendingAmount'):moneyMinor(quote.subtotal)}</bdi></dd>
      <dt>${t('buyDiscount')}</dt><dd><bdi>${quote.discount? '− '+moneyMinor(quote.discount):moneyMinor(0)}</bdi></dd>
      <dt>${t('buyShipping')}</dt><dd><bdi>${quote.shipping===null?t('buyPendingAmount'):quote.freeShipping?t('buyFreeShipping'):moneyMinor(quote.shipping)}</bdi></dd>
      <dt>${t('buyTotal')}</dt><dd><bdi>${quote.total===null?t('buyPendingAmount'):moneyMinor(quote.total)}</bdi></dd>
    </dl>
    <p class="studio-note">${quote.missingPrice?t('storePriceMissing'):quote.shippingReason?t(quote.shippingReason):!quote.freeShippingAllowed?t('buyFreeUnavailable')
      :quote.freeShipping?t('buyFreeShipping'):t('buyFreeRemaining',{amount:moneyMinor(quote.remaining)})}</p>
    ${!quote.missingPrice && quote.freeShippingAllowed && !quote.shippingReason ? '<progress class="buy-shipping-progress" aria-label="'+t('buyFreeShipping')+'" value="'+Math.min(quote.qualifying,quote.threshold+1)+'" max="'+(quote.threshold+1)+'"></progress>':''}
    ${!includeLines && quote.couponReason ? '<p class="buy-error">'+t(quote.couponReason)+'</p>':''}`;
}

const dateLabel = value => {
  const date=new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(getLanguage()==='ar'?'ar-EG':'en-EG',{dateStyle:'medium'}).format(date) : '—';
};

export function publicOrder(view,{confirmation=false}={}) {
  const paymentStatus=view.status==='cancelled' && view.paymentStatus==='paid'
    ? 'buyPaymentNoRefundRecorded' : payLabels[view.paymentStatus];
  return `<article class="studio-panel buy-order-overview">
      <div class="buy-order-id">
        <div><span class="studio-note">${t('buyOrderNumber')}</span><strong><bdi>${text(view.id)}</bdi></strong></div>
        ${confirmation?'<button type="button" class="foundation-button" data-buy-copy>'+t('buyCopy')+'</button>':''}
      </div>
      <dl class="studio-price">
        <dt>${t('buyOrderDate')}</dt><dd>${text(dateLabel(view.date))}</dd>
        <dt>${t('buyOrderStatus')}</dt><dd>${t(orderLabels[view.status])}</dd>
        <dt>${t('buyPayment')}</dt><dd>${text(paymentLabel(view.paymentMethod)||view.paymentMethod)}</dd>
        <dt>${t('buyPaymentStatus')}</dt><dd>${t(paymentStatus)}</dd>
        ${view.courier?'<dt>'+t('buyCourier')+'</dt><dd>'+text(view.courier)+'</dd>':''}
        ${view.trackingNumber?'<dt>'+t('buyTrackingNumber')+'</dt><dd><bdi>'+text(view.trackingNumber)+'</bdi></dd>':''}
        ${view.subtotal!=null?'<dt>'+t('buySubtotal')+'</dt><dd>'+catalogMoney(view.subtotal)+'</dd>':''}
        ${view.discount>0?'<dt>'+t('buyDiscount')+'</dt><dd>− '+catalogMoney(view.discount)+'</dd>':''}
        ${view.shipping!=null?'<dt>'+t('buyShipping')+'</dt><dd>'+catalogMoney(view.shipping)+'</dd>':''}
        <dt>${t('buyTotal')}</dt><dd><bdi>${catalogMoney(Number(view.total)||0)}</bdi></dd>
      </dl>
      ${view.summary.some(line=>line.type==='custom_print')?'<p class="studio-note">'+t('buyArtworkReview')+'</p>':''}
      <p id="buy-copy-feedback" role="status"></p>
    </article>
    <article class="studio-panel">
      <h2>${t('buyReview')}</h2>
      <ul class="buy-review-lines">${view.summary.map(line=>orderReviewLine(line,catalogMoney(Number(line.total)||0))).join('')}</ul>
      ${!confirmation&&view.timeline.length?'<h2>'+t('buyTimeline')+'</h2><ol class="buy-timeline">'+view.timeline.map(entry=>'<li><strong>'+t(orderLabels[entry.status])+'</strong><span>'+text(dateLabel(entry.timestamp))+'</span></li>').join('')+'</ol>':''}
    </article>`;
}

export function buyHeading(title,intro,action='') {
  return studioHeader(title,intro,action);
}

export const paymentRadioId = id => id==='vodafone_cash'?'pay-vodafone':'pay-'+id;
