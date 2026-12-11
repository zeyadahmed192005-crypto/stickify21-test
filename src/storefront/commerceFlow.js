import { renderImage } from './images.js';
import { browserStorage } from '../core/browserStorage.js';
import { goToRoute } from './routing.js';
﻿import { storage } from '../data/storage.js';
import { isLiveStore, submitLiveOrder, trackLiveOrder } from '../data/liveStore.js';
import { getLanguage, t } from '../i18n/index.js';
import { escapeHtml } from '../utils/escape.js';
import { generateOrderId, generateIdempotencyKey } from '../utils/ids.js';
import { validateFile, UPLOAD_POLICIES } from '../utils/fileValidation.js';
import { validateEgyptianPhone } from '../domain/validation.js';
import { cartWarnings, checkoutQuote, matchGuestOrder, orderSnapshot, paymentOptions, safeTrackingView, validateGuest } from '../domain/commerce.js';
import { formatOrderWhatsAppMessage } from '../domain/orders.js';
import { publicCatalogProducts } from '../domain/pricing.js';
import { autoPackLine, bundleNotice, buyHeading, cartLine, deliveryOptions, paymentRadioId, publicOrder, summary } from './commerceUi.js';
import { moneyMinor, paymentLabel } from './studioUi.js';
import { supportNumber } from './publicContent.js';

const localStore = browserStorage('localStorage').storage;

const sessionStore = browserStorage('sessionStorage').storage;

const text=escapeHtml;
const confirmationKey='stickify21_demo_confirmation';
const attemptKey='stickify21_demo_checkout_attempt';
const preferenceKey='stickify21_checkout_preferences';
const getSession=key=>{
  try {return JSON.parse(sessionStore.getItem(key));} catch {return null;}
};
const setSession=(key,value)=>{
  try {sessionStore.setItem(key,JSON.stringify(value));} catch {}
};
const cartIdentity=items=>JSON.stringify(items);
const field=(name,label,value,type='text',extras='')=>`<label for="buy-${name}">${t(label)}
  <input id="buy-${name}" name="${name}" type="${type}" value="${text(value)}" aria-describedby="buy-error-${name}" ${extras}>
  <span id="buy-error-${name}" class="buy-error"></span>
</label>`;

export function createCommerce({getCart,replaceCart,getProducts,getSettings,editStandard,notify}) {
  const live=isLiveStore();
  const label=(demo,production)=>live?production:demo;
  const message=key=>t(live && key==='buySaveError'?'buyLiveSaveError':key);
  const roots={
    cart:document.getElementById('cart-modal'),checkout:document.getElementById('checkout-modal'),
    confirmation:document.getElementById('order-confirmation-modal'),track:document.getElementById('order-tracking-modal'),
  };
  let active=null;
  let generation=0;
  let settings=getSettings() || {};
  let products=getProducts();
  let coupons=[];
  let orders=[];
  const remembered=getSession(preferenceKey);
  let code=remembered?.code || '';
  let destination=remembered?.destination || '';
  const rememberQuote=()=>setSession(preferenceKey,{code,destination});
  let draft={name:'',phone:'',city:'',address:'',landmark:'',notes:'',reference:''};
  let method='cod';
  let receipt;
  let receiptRevision=0;
  let checkingReceipt=false;
  let submitting=false;
  let shownOrder;
  let shownSnapshot;
  let confirmed;
  let notice='';
  let couponNotice='';
  let attempt;

  const quote=()=>checkoutQuote({items:getCart(),code,coupons,orders,settings,destination});
  const warnings=()=>{
    const items=getCart();
    return cartWarnings(items,products,settings).map((warning,index)=>
      items[index].type==='custom_print'?{reason:'buyCartPrintReview'}:warning);
  };
  const methods=()=>live && !settings.acceptingOrders?[]:paymentOptions(settings,getCart());

  async function refresh() {
    const [nextSettings,catalog,nextCoupons,nextOrders,categories]=await Promise.all([
      storage.getSettings(),storage.getProducts(),storage.getCoupons(),storage.getOrders(),storage.getCategories()
    ]);
    settings=nextSettings;
    products=publicCatalogProducts(catalog,categories,settings.catalogPricing);
    coupons=live?(settings.coupons ?? []):nextCoupons;
    orders=nextOrders;
  }

  function renderCart() {
    const items=getCart();
    const q=quote();
    const issues=warnings();
    const expanded=new Set([...roots.cart.querySelectorAll('[data-auto-pack-id][open]')].map(node=>node.dataset.autoPackId));
    const controlled=new Set(q.lines.filter(({item})=>!item.autoPack).map(({item})=>item.originalIndex));
    const lines=q.lines.map(({item})=>{
      if (!item.autoPack) {
        const index=item.originalIndex;
        return cartLine(item,index,issues[index],items[index].quantity);
      }
      const editors=[];
      for (const {originalIndex:index} of item.items) {
        if (controlled.has(index)) continue;
        controlled.add(index);
        editors.push(cartLine(items[index],index,issues[index]));
      }
      return autoPackLine(item,editors.join(''));
    }).join('');
    roots.cart.innerHTML=buyHeading('buyCart','buyCartIntro','<a class="foundation-button" href="#/catalog">'+t('buyBrowse')+'</a>')
      + (!items.length?`<div class="studio-panel buy-empty"><h2>${t('buyEmpty')}</h2><p>${t('buyEmptyHelp')}</p><a class="foundation-button primary" href="#/catalog">${t('buyBrowse')}</a></div>`:`
      <div class="studio-layout buy-layout">
        <div class="buy-cart-list">${bundleNotice(q)}${lines}</div>
        <aside class="studio-summary buy-summary">
          <label for="cart-destination">${t('buyGovernorate')}
            <select id="cart-destination">${deliveryOptions(destination,settings)}</select>
          </label>
          <form id="buy-coupon-form">
            <label for="coupon-input">${t('buyCoupon')}</label>
            <div class="buy-coupon-row">
              <input id="coupon-input" type="text" dir="ltr" value="${text(code)}" maxlength="40" autocomplete="off">
              <button type="submit" class="foundation-button">${t('buyApply')}</button>
              ${code?'<button type="button" class="foundation-button" data-buy-remove-code>'+t('studioRemove')+'</button>':''}
            </div>
          </form>
          <p class="studio-note" id="buy-coupon-feedback" role="status">${couponNotice?t(couponNotice):''}</p>
          ${summary(q)}
          ${issues.some(Boolean)?'<p class="buy-error">'+t('buyCartChanged')+'</p>':''}
          ${issues.some(issue=>issue?.price!==undefined)?'<button type="button" class="foundation-button" data-buy-all-prices>'+t('buyAcceptAllPrices')+'</button>':''}
          <a class="foundation-button primary" href="#/checkout">${t('buyCheckout')}</a>
        </aside>
      </div>`);
    roots.cart.querySelectorAll('[data-auto-pack-id]').forEach(node=>{node.open=expanded.has(node.dataset.autoPackId);});
  }

  function renderCheckout() {
    const pay=methods();
    if (!pay.some(item=>item.id===method)) method=pay[0]?.id || '';
    roots.checkout.innerHTML=buyHeading('buyCheckout',label('buyCheckoutIntro','buyLiveCheckoutIntro'),'<a class="foundation-button" href="#/cart">'+t('buyBackCart')+'</a>')
      + `<form id="guest-checkout" class="studio-layout buy-layout" novalidate>
      <div class="buy-checkout-fields">
        <section class="studio-panel">
          <h2>${t('buyDelivery')}</h2>
          <div class="buy-fields-grid">
            ${field('name','buyName',draft.name,'text','autocomplete="name" maxlength="120" required')}
            ${field('phone','buyPhone',draft.phone,'tel','autocomplete="tel" inputmode="tel" dir="ltr" required')}
            <label for="buy-destination">${t('buyGovernorate')}
              <select id="buy-destination" name="destination" autocomplete="address-level1" required aria-describedby="buy-error-destination">${deliveryOptions(destination,settings)}</select>
              <span id="buy-error-destination" class="buy-error"></span>
            </label>
            ${field('city','buyCity',draft.city,'text','autocomplete="address-level2" maxlength="120" required')}
            <label class="buy-field-wide" for="buy-address">${t('buyAddress')}
              <textarea id="buy-address" name="address" autocomplete="street-address" maxlength="350" required aria-describedby="buy-error-address">${text(draft.address)}</textarea>
              <span id="buy-error-address" class="buy-error"></span>
            </label>
            ${field('landmark','buyLandmark',draft.landmark,'text','maxlength="150"')}
            ${field('notes','buyNotes',draft.notes,'text','maxlength="500"')}
          </div>
        </section>
        <section class="studio-panel">
          <h2>${t('buyPayment')}</h2>
          <div class="buy-methods" role="group" aria-label="${t('buyPayment')}">
            ${['cod','instapay','vodafone_cash'].map(id=>{
              const allowed=pay.some(item=>item.id===id);
              return `<label><input type="radio" name="payment_method" id="${paymentRadioId(id)}" value="${id}" ${method===id?'checked':''} ${allowed?'':'disabled'}>
                <span>${paymentLabel(id)}${allowed?'':'<small>'+t('buyPaymentUnavailable')+'</small>'}</span>
              </label>`;
            }).join('')}
          </div>
          <p id="buy-error-payment" class="buy-error"></p>
          <div id="buy-transfer" hidden></div>
          <div id="buy-receipt-fields" hidden>
            <label for="checkout-receipt">${t('buyReceipt')}<input id="checkout-receipt" type="file" accept=".png,.jpg,.jpeg,.webp" aria-describedby="buy-receipt-help buy-error-receipt"></label>
            <p id="buy-receipt-help" class="studio-note">${t('buyReceiptHelp')}</p>
            <div id="buy-receipt-preview"></div>
            <span id="buy-error-receipt" class="buy-error" role="status"></span>
            ${field('reference','buyTransferReference',draft.reference,'text','maxlength="80"')}
          </div>
        </section>
      </div>
      <aside class="studio-summary buy-summary">
        <div id="buy-checkout-summary" tabindex="-1"></div>
        <section id="buy-checkout-coupon" class="buy-checkout-coupon" hidden aria-labelledby="buy-checkout-coupon-label">
          <p id="buy-checkout-coupon-label"><strong>${t('buyCoupon')}</strong> <bdi data-checkout-coupon-code></bdi></p>
          <p id="buy-checkout-coupon-error" class="buy-error" role="status"></p>
          <div class="buy-coupon-row">
            <button type="button" class="foundation-button" data-checkout-edit-coupon>${t('buyCouponEdit')}</button>
            <button type="button" class="foundation-button" data-checkout-remove-coupon>${t('studioRemove')}</button>
          </div>
          <div data-checkout-coupon-editor hidden>
            <label for="checkout-coupon-input">${t('buyCoupon')}</label>
            <div class="buy-coupon-row">
              <input id="checkout-coupon-input" type="text" dir="ltr" maxlength="40" autocomplete="off" aria-describedby="buy-checkout-coupon-error">
              <button type="button" class="foundation-button" data-checkout-apply-coupon>${t('buyApply')}</button>
            </div>
          </div>
        </section>
        <p id="buy-checkout-notice" class="buy-error" role="status">${notice?message(notice):''}</p>
        <button type="submit" id="checkout-submit-btn" class="foundation-button primary">${t(label('buySubmit','buyLiveSubmit'))}</button>
      </aside></form>`;
    refreshCheckout();
  }

  function refreshCheckout() {
    const section=roots.checkout;
    if (!section.querySelector('#guest-checkout')) return;
    const q=quote();
    section.querySelector('#buy-checkout-summary').innerHTML=summary(q,true);
    const coupon=section.querySelector('#buy-checkout-coupon');
    coupon.hidden=!q.couponReason;
    coupon.querySelector('[data-checkout-coupon-code]').textContent=code;
    coupon.querySelector('#buy-checkout-coupon-error').textContent=q.couponReason?t(q.couponReason):'';
    const account=methods().find(item=>item.id===method);
    const transfer=section.querySelector('#buy-transfer');
    const receiptFields=section.querySelector('#buy-receipt-fields');
    const electronic=Boolean(account && method!=='cod');
    transfer.hidden=receiptFields.hidden=!electronic;
    transfer.innerHTML=electronic?`
      <dl class="studio-price">
      <dt>${t('buyTransferAccount')}</dt><dd><bdi>${text(account.destination)}</bdi></dd>
      ${account.holder?'<dt>'+t('buyTransferHolder')+'</dt><dd>'+text(account.holder)+'</dd>':''}
      <dt>${t('buyTransferDue')}</dt><dd><bdi>${q.total===null?t('buyPendingAmount'):moneyMinor(q.total)}</bdi></dd>
      </dl><p class="studio-note">${text(getLanguage()==='ar'?account.instructionsAr:account.instructionsEn)}</p>`:'';
    section.querySelector('#buy-receipt-preview').innerHTML=receipt?`
      <div class="buy-proof">${renderImage({record:{image:receipt.url},alt:'',width:80,height:64})}<span>${text(receipt.name)}</span>
      <button class="foundation-button" type="button" data-buy-remove-receipt>${t('studioRemove')}</button></div>`:'';
    section.querySelector('#buy-error-payment').textContent=account?'':t('studioPaymentConflict');
    const reason=live && !settings.acceptingOrders?'buyLiveClosed':!getCart().length?'buyEmpty':warnings().some(Boolean)?'buyCartChanged':notice;
    section.querySelector('#buy-checkout-notice').textContent=reason?message(reason):'';
    const button=section.querySelector('#checkout-submit-btn');
    button.disabled=submitting||checkingReceipt||!getCart().length||q.missingPrice||Boolean(q.couponReason)||warnings().some(Boolean)||!account;
    button.textContent=submitting?t(label('buySaving','buyLiveSaving')):t(label('buySubmit','buyLiveSubmit'));
  }

  function renderConfirmation() {
    const pointer=confirmed || getSession(confirmationKey);
    const order=pointer && orders.find(entry=>entry.demoCheckout && entry.id===pointer.id && entry.idempotencyKey===pointer.key);
    shownSnapshot=order;
    shownOrder=live?pointer?.order:order?safeTrackingView(order):null;
    roots.confirmation.innerHTML=shownOrder ? buyHeading(label('buyConfirmation','buyLiveConfirmation'),label('buyOrderIntro','buyLiveOrderIntro'))
      + '<div class="studio-layout buy-result">'+publicOrder(shownOrder,{confirmation:true})+'</div>'
      + `<div class="buy-next-links"><a class="foundation-button primary" href="#/track/${encodeURIComponent(shownOrder.id)}">${t('buyTrackButton')}</a>
        <a class="foundation-button" href="#/catalog">${t('buyBrowse')}</a>
        ${order?'<button type="button" class="foundation-button" data-buy-copy-whatsapp>'+t('buyCopyWhatsApp')+'</button>':''}</div>`
      : buyHeading('buyConfirmationTitle',label('buyConfirmationUnavailable','buyLiveConfirmationUnavailable'),'<a class="foundation-button" href="#/track">'+t('buyTrackButton')+'</a>');
  }

  function renderTrack(hash) {
    let id='';
    try { id=decodeURIComponent(hash.split('/')[2] || '').slice(0,80); } catch {}
    roots.track.innerHTML=buyHeading('buyTracking','buyTrackingIntro')+`
      <form id="buy-track-form" class="studio-panel buy-track-form" novalidate>
        ${field('tracking-id','buyOrderNumber',id,'text','required maxlength="80" autocapitalize="characters" dir="ltr"')}
        ${field('tracking-phone','buyPhone','','tel','required inputmode="tel" autocomplete="tel" dir="ltr"')}
        <button type="submit" class="foundation-button primary">${t('buyTrackButton')}</button>
        <p id="buy-track-error" class="buy-error" role="status"></p>
      </form>
      <div id="buy-track-result" class="studio-layout buy-result" aria-live="polite"></div>`;
  }

  function render() {
    if (active==='cart') renderCart();
    if (active==='checkout') renderCheckout();
    if (active==='confirmation') renderConfirmation();
  }

  async function show(view,hash='') {
    const stamp=++generation;
    active=view;
    if (!view) return;
    if (view==='track') {renderTrack(hash);return;}
    settings=getSettings() || settings;
    // Mount checkout once, after refreshing the payment methods and coupons.
    if (view==='checkout') roots.checkout.replaceChildren();
    else render();
    try {await refresh();} catch {notice='buySaveError';}
    if (generation!==stamp) return;
    const saved=getSession(attemptKey);
    const previous=view==='checkout' && saved?.identity===cartIdentity(getCart())
      && orders.find(order=>order.demoCheckout && order.idempotencyKey===saved.key);
    if (previous) {
      confirmed={id:previous.id,key:saved.key};
      setSession(confirmationKey,confirmed);
      if (replaceCart([])) setSession(attemptKey,null);
      code='';
      rememberQuote();
      goToRoute('#/confirmation');
      return;
    }
    render();
  }

  function clearReceipt() {
    receiptRevision++;
    checkingReceipt=false;
    if (receipt) URL.revokeObjectURL(receipt.url);
    receipt=null;
  }

  async function chooseReceipt(file) {
    if (!file || submitting || !method || method==='cod') return;
    const stamp=++receiptRevision;
    checkingReceipt=true;
    refreshCheckout();
    const error=roots.checkout.querySelector('#buy-error-receipt');
    error.textContent=t('buyReceiptChecking');
    try {
      const result=await validateFile(file,UPLOAD_POLICIES.paymentProof,getLanguage());
      if (stamp!==receiptRevision) return;
      if (!result.valid || !result.dimensions) {
        error.textContent=result.reason||t('buyReceiptRequired');
        return;
      }
      clearReceipt();
      receipt={file,name:result.cleanName,url:URL.createObjectURL(file)};
      error.textContent='';
    } catch {if(stamp===receiptRevision) error.textContent=t('buyReceiptRequired');}
    finally {
      if (stamp===receiptRevision || !checkingReceipt) {
        checkingReceipt=false;
        refreshCheckout();
      }
    }
  }

  function setErrors(errors) {
    const form=roots.checkout.querySelector('#guest-checkout');
    for (const name of ['name','phone','destination','city','address','landmark','notes','receipt','payment','reference']) {
      const message=form.querySelector('#buy-error-'+name);
      const input=name==='receipt'?form.querySelector('#checkout-receipt'):form.elements.namedItem(name);
      if (message) message.textContent=errors[name]?t(errors[name]):'';
      if (input instanceof HTMLElement) {
        if (errors[name]) input.setAttribute('aria-invalid','true'); else input.removeAttribute('aria-invalid');
      }
    }
    const first=form.querySelector('[aria-invalid=true]');
    if (first) first.focus();
  }

  async function submitCheckout() {
    if (submitting || checkingReceipt || (live && !settings.acceptingOrders)) return;
    const guest=validateGuest({...draft,destination});
    const before=quote();
    const selected=methods().find(entry=>entry.id===method);
    const errors={...guest.errors};
    if (before.shippingReason && destination) errors.destination=before.shippingReason;
    if (!selected) errors.payment='studioPaymentInvalid';
    else if (method!=='cod' && !receipt) errors.receipt='buyReceiptRequired';
    setErrors(errors);
    if (Object.keys(errors).length || before.couponReason || before.missingPrice || warnings().some(Boolean) || !getCart().length) {
      notice='buyCheckFields';
      refreshCheckout();
      return;
    }
    const items=structuredClone(getCart());
    const identity=cartIdentity(items);
    const savedAttempt=getSession(attemptKey);
    const key=(savedAttempt?.identity===identity?savedAttempt.key:null)
      || (attempt?.identity===identity?attempt.key:null) || generateIdempotencyKey();
    attempt={identity,key};
    setSession(attemptKey,attempt);
    submitting=true;
    notice='buySaving';
    refreshCheckout();
    const submittedMethod=method;
    const submittedCode=code;
    const submittedDestination=destination;
    const submittedReceipt=receipt;
    const submittedReference=draft.reference.trim();
    try {
      await refresh();
      const revised=checkoutQuote({items,code:submittedCode,coupons,orders,settings,destination:submittedDestination});
      const nextMethods=paymentOptions(settings,items);
      if (cartIdentity(getCart())!==identity || cartWarnings(items,products,settings).some(Boolean)) throw Error('buyCartChanged');
      if (revised.couponReason || revised.shippingReason || revised.total!==before.total || revised.discount!==before.discount
        || revised.shipping!==before.shipping || !nextMethods.some(entry=>entry.id===submittedMethod && entry.destination===selected.destination)) throw Error('buyReviewChanged');
      for (const item of items.filter(line=>line.type==='custom_print')) {
        if (!await storage.getAssetBlob(item.custom?.artworkId)) throw Error('buyCartPrintReview');
      }
      if (!live && submittedMethod!=='cod') {
        submittedReceipt.id ||= (await storage.storeOriginalAsset(submittedReceipt.file,{name:submittedReceipt.name,purpose:'demo-receipt'})).id;
        const stored=await storage.getAssetBlob(submittedReceipt.id);
        if (!stored || stored.size!==submittedReceipt.file.size) throw Error('buyReceiptRequired');
      }
      const order=live?await submitLiveOrder({key,customer:guest.customer,items,total:revised.total,payment:submittedMethod,
        couponCode:revised.couponCode,reference:submittedReference},submittedReceipt?.file):await storage.createCheckoutOrder(key,currentOrders=>{
        let latestCart;
        try {latestCart=JSON.parse(localStore.getItem('stickify21_cart') || '[]');} catch {throw Error('buyCartChanged');}
        if (cartIdentity(latestCart)!==identity) throw Error('buyCartChanged');
        const finalQuote=checkoutQuote({items,code:submittedCode,coupons,orders:currentOrders,settings,destination:submittedDestination});
        if (finalQuote.couponReason || finalQuote.shippingReason || finalQuote.total!==before.total) throw Error('buyReviewChanged');
        return orderSnapshot({id:generateOrderId(currentOrders.map(entry=>entry.id)),key,customer:guest.customer,
          quote:finalQuote,payment:{id:submittedMethod,
            receiptId:submittedMethod==='cod'?null:submittedReceipt?.id,
            reference:submittedMethod==='cod'?'':submittedReference}});
      });
      confirmed=live?{order}:{id:order.id,key};
      setSession(confirmationKey,confirmed);
      orders=[order,...orders.filter(item=>item.id!==order.id)];
      let latest;
      try {latest=JSON.parse(localStore.getItem('stickify21_cart') || '[]');} catch {}
      if (latest && cartIdentity(latest)===identity && replaceCart([])) setSession(attemptKey,null);
      draft={name:'',phone:'',city:'',address:'',landmark:'',notes:'',reference:''};
      clearReceipt();
      code='';
      rememberQuote();
      couponNotice='';
      notice='';
      goToRoute('#/confirmation');
    } catch(error) {
      const problems=['buyCartChanged','buyReviewChanged','buyCartPrintReview','buyReceiptRequired','buyLiveClosed','buyLiveRateLimited','studioPaymentInvalid'];
      notice=problems.includes(error.message)?error.message:'buySaveError';
    } finally {
      submitting=false;
      if (active==='checkout') refreshCheckout();
    }
  }

  roots.cart.addEventListener('change',event=>{
    if (event.target.id==='cart-destination') {destination=event.target.value;rememberQuote();renderCart();}
  });
  roots.cart.addEventListener('submit',async event=>{
    if (event.target.id!=='buy-coupon-form') return;
    event.preventDefault();
    const next=roots.cart.querySelector('#coupon-input').value.trim();
    try {await refresh();} catch {couponNotice='buySaveError';renderCart();return;}
    code=next;
    rememberQuote();
    const result=quote();
    couponNotice=result.couponReason||(code?'buyCouponApplied':'buyCouponRemoved');
    if (result.couponReason==='buyCouponIneligible' && getCart().every(item=>item.type==='pack')) notify(t('studioNoCouponItems'),'warning');
    if (active==='cart') renderCart();
  });
  roots.cart.addEventListener('click',event=>{
    if (event.target.closest('[data-buy-remove-code]')) {code='';rememberQuote();couponNotice='buyCouponRemoved';renderCart();return;}
    const button=event.target.closest('button');
    const row=button?.closest('[data-buy-index]');
    if (!button) return;
    const index=Number(row?.dataset.buyIndex);
    const items=getCart();
    const allPrices=button.hasAttribute('data-buy-all-prices');
    if (allPrices || button.hasAttribute('data-buy-price')) {
      const issues=warnings();
      const next=items.map((line,i)=>{
        const issue=issues[i];
        return (allPrices || i===index) && issue?.price!==undefined
          ? {...line,...issue.bundlePricing,price:issue.price} : line;
      });
      if (replaceCart(next)) {
        if (code) couponNotice=quote().couponReason || 'buyCouponApplied';
        renderCart();
        if (allPrices) roots.cart.querySelector('.buy-summary a[href="#/checkout"], .buy-summary a[data-store-route="#/checkout"]')?.focus();
      } else notify(t('buySaveError'),'error');
      return;
    }
    const item=items[index];
    if (!item) return;
    if (button.hasAttribute('data-buy-edit')) {editStandard(item);return;}
    const delta=Number(button.dataset.buyQty);
    let next;
    if (button.hasAttribute('data-buy-remove')) next=items.filter((_,i)=>i!==index);
    if (Number.isInteger(delta) && Math.abs(delta)===1) next=items.map((line,i)=>i===index?{...line,quantity:Math.max(1,Math.min(99,line.quantity+delta))}:line);
    if (next && replaceCart(next)) {
      renderCart();
      if (delta) {
        const control=roots.cart.querySelector('[data-buy-index="'+index+'"] [data-buy-qty="'+delta+'"]');
        const pack=control?.closest('details');
        if (pack) pack.open=true;
        control?.focus();
      }
    }
  });
  roots.checkout.addEventListener('input',event=>{
    const name=event.target.name;
    if (Object.hasOwn(draft,name)) draft[name]=event.target.value;
  });
  roots.checkout.addEventListener('change',event=>{
    if (event.target.name==='destination') {destination=event.target.value;rememberQuote();notice='';refreshCheckout();}
    if (event.target.name==='payment_method') {
      method=event.target.value;
      clearReceipt();
      draft.reference='';
      roots.checkout.querySelector('#checkout-receipt').value='';
      roots.checkout.querySelector('#buy-reference').value='';
      refreshCheckout();
    }
    if (event.target.id==='checkout-receipt') {
      const file=event.target.files[0];
      event.target.value='';
      chooseReceipt(file);
    }
  });
  function updateCheckoutCoupon(nextCode) {
    code=nextCode.trim();
    rememberQuote();
    notice='';
    couponNotice=code?quote().couponReason || 'buyCouponApplied':'buyCouponRemoved';
    refreshCheckout();
    const panel=roots.checkout.querySelector('#buy-checkout-coupon');
    if (panel.hidden) {
      panel.querySelector('[data-checkout-coupon-editor]').hidden=true;
      roots.checkout.querySelector('#buy-checkout-summary').focus();
    } else {
      panel.querySelector('input').focus();
    }
  }

  roots.checkout.addEventListener('keydown',event=>{
    if (event.key==='Enter' && !event.isComposing && event.target.id==='checkout-coupon-input') {
      event.preventDefault();
      updateCheckoutCoupon(event.target.value);
    }
  });
  roots.checkout.addEventListener('click',event=>{
    if (event.target.closest('[data-checkout-edit-coupon]')) {
      const editor=roots.checkout.querySelector('[data-checkout-coupon-editor]');
      editor.hidden=false;
      const input=editor.querySelector('input');
      input.value=code;
      input.focus();
      input.select();
    }
    if (event.target.closest('[data-checkout-remove-coupon]')) updateCheckoutCoupon('');
    if (event.target.closest('[data-checkout-apply-coupon]')) {
      updateCheckoutCoupon(roots.checkout.querySelector('#checkout-coupon-input').value);
    }
    if (event.target.closest('[data-buy-remove-receipt]') && !submitting) {clearReceipt();refreshCheckout();}
  });
  roots.checkout.addEventListener('submit',event=>{event.preventDefault();submitCheckout();});
  roots.confirmation.addEventListener('click',async event=>{
    const whatsapp=event.target.closest('[data-buy-copy-whatsapp]');
    if ((!whatsapp && !event.target.closest('[data-buy-copy]')) || !shownOrder) return;
    const message=roots.confirmation.querySelector('#buy-copy-feedback');
    try {
      await navigator.clipboard.writeText(whatsapp?formatOrderWhatsAppMessage(shownSnapshot):shownOrder.id);
      message.textContent=t(whatsapp?'buyWhatsAppCopied':'buyCopied');
    }
    catch {message.textContent=t('buyCopyManual');}
  });
  roots.track.addEventListener('submit',async event=>{
    event.preventDefault();
    const form=event.target;
    const data=new FormData(form);
    const result=roots.track.querySelector('#buy-track-result');
    const error=roots.track.querySelector('#buy-track-error');
    result.innerHTML='';
    error.textContent='';
    if (!String(data.get('tracking-id')??'').trim() || !validateEgyptianPhone(data.get('tracking-phone')).valid) {
      error.textContent=t('buyTrackRequired');
      return;
    }
    let order;
    try {order=live?await trackLiveOrder(data.get('tracking-id'),data.get('tracking-phone')):
      matchGuestOrder(await storage.getOrders(),data.get('tracking-id'),data.get('tracking-phone'));}
    catch {}
    if (!form.isConnected) return;
    if (!order) {error.textContent=t('buyTrackFailure');return;}
    result.innerHTML=publicOrder(live?order:safeTrackingView(order))
      +'<a class="foundation-button" href="'+supportNumber(getSettings()).href+'" target="_blank" rel="noopener noreferrer">'+t('buyHelp')+'</a>';
  });

  window.addEventListener('pagehide',event=>{if(!event.persisted) clearReceipt();});
  return {show,updateCart(){if(active==='cart')renderCart();else if(active==='checkout')refreshCheckout();}};
}
