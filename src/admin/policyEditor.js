import { POLICY_FIELDS, POLICY_KEYS, publishedPolicy } from '../domain/editorial.js';
import { DEFAULT_POLICIES } from '../data/policies.js';

const drafts = {
  shipping:['Shipping','الشحن','Check the delivery rate and availability for your governorate before placing an order.','راجع سعر الشحن وإتاحة التوصيل لمحافظتك قبل إرسال الطلب.'],
  returns:['Returns and exchanges','الاسترجاع والاستبدال','Contact STICKIFY 21 with your order number to discuss a return, exchange or product issue.','تواصل مع STICKIFY 21 برقم الطلب لمناقشة الاسترجاع أو الاستبدال أو أي مشكلة في المنتج.'],
  cancellation:['Order cancellation','إلغاء الطلب','Contact STICKIFY 21 as soon as possible with your order number and request. The team will check the current order status.','تواصل مع STICKIFY 21 في أسرع وقت برقم الطلب وطلب الإلغاء. هيراجع الفريق حالة الطلب.'],
  'custom-printing':['Custom printing','الطباعة المخصصة','We review the uploaded artwork and order specifications before production. Keep your original artwork and contact us about corrections.','بنراجع التصميم المرفوع ومواصفات الطلب قبل الإنتاج. احتفظ بتصميمك الأصلي وتواصل معانا بشأن أي تعديل.'],
  payments:['Payments','الدفع','Checkout lists available methods. A transfer receipt is reviewed manually. Cash on delivery remains uncollected until payment is recorded.','طرق الدفع المتاحة بتظهر عند إتمام الطلب. إيصال التحويل بيتراجع يدويًا. الدفع عند الاستلام يظل غير محصّل لحد تسجيل الدفع.'],
  privacy:['Privacy','الخصوصية','The local demo stores order data in the browser. This draft needs a review of data use, retention, access and customer requests before publication.','النسخة التجريبية بتخزن بيانات الطلب في المتصفح. المسودة محتاجة مراجعة استخدام البيانات ومدة الاحتفاظ بيها والوصول ليها وطلبات العملاء قبل النشر.'],
  terms:['Terms and conditions','الشروط والأحكام','Review your product options, delivery details and total before submitting. Contact STICKIFY 21 about any order issue.','راجع اختيار المنتجات وبيانات التوصيل والإجمالي قبل إرسال الطلب. تواصل مع STICKIFY 21 بخصوص أي مشكلة في الطلب.'],
};

export function mountPolicyEditor(root,getSettings,save) {
  const lang=document.documentElement.lang;
  const l=(en,ar)=>lang==='ar'?ar:en;
  const labels={
    titleEn:l('English title','العنوان بالإنجليزي'),titleAr:l('Arabic title','العنوان بالعربي'),
    contentEn:l('English text','النص الإنجليزي'),contentAr:l('Arabic text','النص العربي'),
  };
  root.innerHTML=`<div class="admin-panel">
    <p>${l('Review both languages before publication. Saving a draft keeps the current published edition visible.','راجع اللغتين قبل النشر. حفظ المسودة بيخلّي النسخة المنشورة الحالية معروضة.')}</p>
    <form class="editorial-form">
      <label>${l('Policy','السياسة')}<select name="policy">${POLICY_KEYS.map(key=>`<option value="${key}">${l(...drafts[key].slice(0,2))}</option>`).join('')}</select></label>
      <p data-policy-state></p>
      <div class="admin-field-grid">${POLICY_FIELDS.map(field=>{
        const dir=field.endsWith('Ar')?'rtl':'ltr';
        return '<label>'+labels[field]+(field.startsWith('title')
          ?`<input name="${field}" dir="${dir}" maxlength="120" required>`
          :`<textarea name="${field}" dir="${dir}" maxlength="12000" rows="8" required></textarea>`)+'</label>';
      }).join('')}</div>
      <div class="admin-actions">
        <button type="submit" value="draft">${l('Save draft','احفظ المسودة')}</button>
        <button type="submit" value="publish" class="admin-primary">${l('Publish policy','انشر السياسة')}</button>
        <button type="submit" value="unpublish" formnovalidate>${l('Unpublish policy','ألغِ النشر')}</button>
      </div>
      <p role="status"></p>
    </form>
    <details>
      <summary>${l('References for owner review','مراجع لمراجعة المالك')}</summary>
      <ul>
        <li><a href="https://www.wipo.int/wipolex/ar/legislation/details/19866" target="_blank" rel="noopener">${l('Egyptian Consumer Protection Law · WIPO Lex','قانون حماية المستهلك المصري · ويبو لكس')}</a></li>
        <li><a href="https://cpa.gov.eg/en-US/FAQ" target="_blank" rel="noopener">${l('Consumer Protection Agency','جهاز حماية المستهلك')}</a></li>
        <li><a href="https://www.ilo.org/dyn/natlex/natlex4.detail?p_classification=01&p_count=7&p_isn=111246&p_lang=en" target="_blank" rel="noopener">${l('Egyptian Personal Data Protection Law · ILO NATLEX','قانون حماية البيانات الشخصية المصري · منظمة العمل الدولية')}</a></li>
      </ul>
    </details>
  </div>`;
  const form=root.querySelector('form');
  const status=form.querySelector('[role=status]');
  const currentKey=()=>form.elements.policy.value;
  const render=()=>{
    const key=currentKey();
    const settings=getSettings();
    const record=settings.policyPages?.[key];
    const fallback=Object.fromEntries(POLICY_FIELDS.map((field,index)=>[field,drafts[key][index]]));
    const old=settings.policies?.[key];
    const legacy=old && POLICY_FIELDS.some(field=>old[field]!==DEFAULT_POLICIES[key]?.[field]) ? old : null;
    const draft={...fallback,...legacy,...record?.draft};
    for(const field of POLICY_FIELDS) form.elements[field].value=draft[field] || '';
    const live=publishedPolicy(settings,key);
    const date=timestamp=>new Date(timestamp).toLocaleDateString(lang==='ar'?'ar-EG':'en-EG',{timeZone:'Africa/Cairo'});
    form.querySelector('[data-policy-state]').textContent=live
      ? l('Published · ','منشورة · ')+date(live.updatedAt)
      : l('Draft · awaiting approval','مسودة · في انتظار الاعتماد');
    if(record?.draft?.updatedAt && Number.isFinite(Date.parse(record.draft.updatedAt))) {
      form.querySelector('[data-policy-state]').textContent+=' · '+l('Draft updated ','تحديث المسودة ')+date(record.draft.updatedAt);
    }
    form.querySelector('[value=unpublish]').disabled=!live;
  };
  form.elements.policy.addEventListener('change',()=>{status.textContent='';render();});
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const key=currentKey();
    const action=event.submitter?.value || 'draft';
    if (action==='publish' && !confirm(l('Publish this policy in both languages to the storefront?','تنشر السياسة باللغتين في المتجر؟'))) return;
    if (action==='unpublish' && !confirm(l('Remove the published edition from the storefront?','تشيل النسخة المنشورة من المتجر؟'))) return;
    const draft=Object.fromEntries(POLICY_FIELDS.map(field=>[field,form.elements[field].value.trim()]));
    if (action!=='unpublish' && POLICY_FIELDS.some(field=>!draft[field])) {
      status.textContent=l('Enter the title and text in both languages.','اكتب العنوان والنص باللغتين.');
      return;
    }
    const updatedAt=new Date().toISOString();
    const controls=[...form.querySelectorAll('button,select')];
    const disabled=controls.map(control=>control.disabled);
    controls.forEach(control=>control.disabled=true);
    try {
      await save(settings=>{
        const policyPages=settings.policyPages || {};
        const published=action==='publish'?{...draft,updatedAt}:action==='unpublish'?null:publishedPolicy(settings,key);
        const savedDraft=action==='unpublish' ? policyPages[key]?.draft || draft : {...draft,updatedAt};
        return {...settings,policyPages:{...policyPages,[key]:{draft:savedDraft,published}}};
      });
      render();
      status.textContent=action==='publish'?l('Published.','تم النشر.'):action==='unpublish'?l('Unpublished.','تم إلغاء النشر.'):l('Draft saved.','تم حفظ المسودة.');
    } catch { status.textContent=l('Could not save the policy.','تعذّر حفظ السياسة.'); }
    finally {
      controls.forEach((control,index)=>{control.disabled=disabled[index];});
      form.querySelector('[value=unpublish]').disabled=!publishedPolicy(getSettings(),key);
    }
  });
  render();
}
