import { CONFIG } from '../config/config.js';
import { escapeHtml } from '../utils/escape.js';
import { translateGovernorate } from '../i18n/index.js';

export function mountDeliverySettings(root,settings,save) {
  const lang=document.documentElement.lang;
  const l=(en,ar)=>lang==='ar'?ar:en;
  const defaults=settings.shippingRates || {};
  root.innerHTML=`<form id="delivery-owner-form">
    <h3>${l('Checkout delivery settings','إعدادات التوصيل')}</h3>
    <p>${l('A blank rate blocks checkout for that governorate. Set zero only for explicitly free delivery.','لو السعر فاضي، الطلب للمحافظة دي مش هيتسجل. استخدم صفر لو التوصيل مجاني.')}</p>
    <label>${l('Free shipping threshold (EGP)','حد الشحن المجاني (ج.م.)')}
      <input name="threshold" type="number" required min="0" step=".01" value="${escapeHtml(settings.freeShippingThreshold ?? CONFIG.FREE_SHIPPING_THRESHOLD)}">
    </label>
    <div class="delivery-owner-rows">${CONFIG.GOVERNORATES.map(gov=>{
      const rule=settings.deliveryRules?.[gov.id];
      const rate=rule && Object.hasOwn(rule,'rate') ? rule.rate : defaults[gov.nameAr];
      return `<fieldset data-delivery-id="${gov.id}">
        <legend>${escapeHtml(translateGovernorate(gov.nameAr,lang))}</legend>
        ${rate===null || rate===undefined || rate===''?`<p>${l('Rate required','السعر مطلوب')}</p>`:''}
        <label>${l('Rate (EGP)','السعر (ج.م.)')}<input data-delivery-rate type="number" min="0" step=".01" value="${escapeHtml(rate)}"></label>
        <label>${l('Region group','مجموعة المنطقة')}<input type="text" data-delivery-group maxlength="60" value="${escapeHtml(rule?.group)}"></label>
        <label><input type="checkbox" data-delivery-enabled ${rule?.available===false?'':'checked'}> ${l('Delivery available','التوصيل متاح')}</label>
        <label><input type="checkbox" data-delivery-free ${rule?.freeShipping===false?'':'checked'}> ${l('Eligible for free shipping','ينطبق الشحن المجاني')}</label>
      </fieldset>`;
    }).join('')}</div>
    <div class="print-owner-actions"><button type="submit">${l('Save delivery settings','احفظ إعدادات التوصيل')}</button></div>
    <p role="status"></p>
  </form>`;
  const form=root.querySelector('form');
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const status=form.querySelector('[role=status]');
    const button=form.querySelector('[type=submit]');
    button.disabled=true;
    const deliveryRules=Object.fromEntries([...form.querySelectorAll('[data-delivery-id]')].map(row=>{
      const rate=row.querySelector('[data-delivery-rate]').value;
      return [row.dataset.deliveryId,{rate:rate===''?null:Number(rate),group:row.querySelector('[data-delivery-group]').value.trim(),
        available:row.querySelector('[data-delivery-enabled]').checked,freeShipping:row.querySelector('[data-delivery-free]').checked}];
    }));
    try {
      await save({deliveryRules,freeShippingThreshold:Number(form.elements.threshold.value)});
      status.textContent=l('Delivery settings saved.','تم حفظ إعدادات التوصيل.');
    } catch {status.textContent=l('Could not save delivery settings.','تعذّر حفظ إعدادات التوصيل.');}
    finally {button.disabled=false;}
  });
}
