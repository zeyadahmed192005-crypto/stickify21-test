import { escapeHtml as text, sanitizeUrl } from '../utils/escape.js';
import { validateFile, UPLOAD_POLICIES } from '../utils/fileValidation.js';
import { isPublicGalleryItem } from '../domain/editorial.js';

export function mountGalleryEditor(root,getRows,save,onChange) {
  const lang=document.documentElement.lang;
  const l=(en,ar)=>lang==='ar'?ar:en;
  const list=root.querySelector('#showcase-admin-list');
  const status=root.querySelector('[role=status]');
  const dialog=document.querySelector('#showcase-item-modal');
  const form=dialog.querySelector('form');
  const preview=form.querySelector('#showcase-preview-box');
  let id=null;
  let image='';
  let revision=0;
  let processing=false;
  let saving=false;

  const ordered=rows=>[...rows].sort((a,b)=>(a.order??0)-(b.order??0));
  const imageTag=url=>{
    const safe=sanitizeUrl(url);
    return safe?'<img src="'+text(safe)+'" alt="">':'';
  };
  const caption=row=>l(row.captionEn || row.captionAr,row.captionAr || row.captionEn);
  const label=row=>isPublicGalleryItem(row)?l('Published','منشورة')
    :row.status==='approved'?l('Approved','معتمدة'):row.status==='rejected'?l('Rejected','مرفوضة'):l('Pending review','في انتظار المراجعة');
  const button=(action,caption,disabled=false)=>'<button type="button" data-action="'+action+'"'+(disabled?' disabled':'')+'>'+caption+'</button>';

  function render() {
    const rows=ordered(getRows());
    list.innerHTML=rows.map((row,index)=>`<article data-id="${text(row.id)}" class="gallery-admin-row">
      <div class="gallery-admin-image">${imageTag(row.image)}</div>
      <div>
        <h2>${text(caption(row) || l('Untitled photo','صورة بدون عنوان'))}</h2>
        <p>${label(row)} · ${row.consent===true?l('Consent recorded','الموافقة متسجلة'):l('Consent needed','الموافقة مطلوبة')}</p>
      </div>
      <div class="admin-actions">
        ${button('edit',l('Review','راجع'))}
        ${isPublicGalleryItem(row)?button('unpublish',l('Unpublish','ألغِ النشر')):button('approve',l('Approve and publish','اعتمد وانشر'),row.consent!==true || !sanitizeUrl(row.image))}
        ${button('reject',l('Reject','ارفض'),row.status==='rejected')}
        ${button('up',l('Move up','حرّك لفوق'),index===0)}
        ${button('down',l('Move down','حرّك لتحت'),index===rows.length-1)}
        ${button('delete',l('Delete photo','احذف الصورة'))}
      </div>
    </article>`).join('') || '<p>'+l('No customer photos have been registered.','لسه مفيش صور عملاء متسجلة.')+'</p>';
  }

  function open(row) {
    if (saving) return;
    revision++;
    form.reset();
    processing=false;
    form.querySelector('[type=submit]').disabled=false;
    id=row?.id || null;
    image=row?.image || '';
    form.elements.captionEn.value=row?.captionEn || '';
    form.elements.captionAr.value=row?.captionAr || '';
    form.elements.consent.checked=row?.consent===true;
    form.elements.deviceTag.value=row?.deviceTag || 'other';
    preview.innerHTML=imageTag(image);
    form.querySelector('[role=status]').textContent='';
    dialog.showModal();
  }

  form.elements.photo.addEventListener('change',async event=>{
    const stamp=++revision;
    const file=event.target.files[0];
    const feedback=form.querySelector('[role=status]');
    const submit=form.querySelector('[type=submit]');
    processing=Boolean(file);
    submit.disabled=processing;
    if (!file) return;
    feedback.textContent=l('Checking image…','جاري فحص الصورة…');
    try {
      const result=await validateFile(file,UPLOAD_POLICIES.showcasePhoto,lang);
      if (stamp!==revision) return;
      if (!result.valid) throw Error(result.reason);
      const bitmap=await createImageBitmap(file);
      try {
        if (stamp!==revision) return;
        const scale=Math.min(1,1200/Math.max(bitmap.width,bitmap.height));
        const canvas=document.createElement('canvas');
        canvas.width=Math.max(1,Math.round(bitmap.width*scale));
        canvas.height=Math.max(1,Math.round(bitmap.height*scale));
        canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
        image=canvas.toDataURL('image/webp',0.8);
        preview.innerHTML=imageTag(image);
        form.elements.consent.checked=false;
        feedback.textContent='';
      } finally {bitmap.close();}
    } catch(error) {
      if (stamp===revision) {
        event.target.value='';
        feedback.textContent=error.message || l('The image could not be read.','تعذّرت قراءة الصورة.');
      }
    } finally {
      if (stamp===revision) {processing=false;submit.disabled=false;}
    }
  });

  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if (processing || saving) return;
    const fields=new FormData(form);
    const captionEn=String(fields.get('captionEn')).trim();
    const captionAr=String(fields.get('captionAr')).trim();
    const feedback=form.querySelector('[role=status]');
    if ((!captionEn && !captionAr) || !sanitizeUrl(image)) {
      feedback.textContent=l('Add a photo and a caption.','أضف صورة ووصف.');
      return;
    }
    saving=true;
    const submit=form.querySelector('[type=submit]');
    submit.disabled=true;
    const consent=fields.has('consent');
    const now=new Date().toISOString();
    try {
      await save(rows=>{
        const existing=rows.find(row=>row.id===id);
        if (id && !existing) throw Error('Submission unavailable');
        const samePhoto=existing?.image===image;
        const item={
          ...existing,id:id || 'sc-'+crypto.randomUUID(),image,captionEn,captionAr,consent,
          consentAt:consent?(samePhoto && existing?.consentAt || now):null,
          deviceTag:fields.get('deviceTag'),status:samePhoto?existing.status || 'pending':'pending',
          active:Boolean(samePhoto && consent && existing.active),
          order:existing?.order ?? Math.max(0,...rows.map(row=>Number(row.order)||0))+1,
          updatedAt:now,
        };
        return existing?rows.map(row=>row.id===id?item:row):[...rows,item];
      });
      dialog.close();
      onChange();
      status.textContent=l('Submission saved.','تم حفظ الصورة للمراجعة.');
    } catch {feedback.textContent=l('Could not save the submission. Check available browser storage.','تعذّر حفظ الصورة. راجع مساحة تخزين المتصفح.');}
    finally {saving=false;submit.disabled=false;}
  });
  dialog.querySelector('[data-gallery-close]').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>revision++);
  root.querySelector('#open-add-showcase-btn').addEventListener('click',()=>open());
  list.addEventListener('click',async event=>{
    const control=event.target.closest('button[data-action]');
    if (!control || saving) return;
    const itemId=control.closest('[data-id]').dataset.id;
    const action=control.dataset.action;
    if (action==='edit') {
      const row=getRows().find(row=>row.id===itemId);
      if (row) open(row);
      return;
    }
    if (action==='approve' && !confirm(l('Publish this genuine customer photo with consent?','تنشر صورة العميل الحقيقية بعد تسجيل موافقته؟'))) return;
    if (action==='reject' && !confirm(l('Reject this submission and remove it from the storefront?','ترفض الصورة وتشيلها من المتجر؟'))) return;
    if (action==='delete' && !confirm(l('Delete this submission and photo from the gallery permanently?','تحذف الصورة وتسجيلها من المعرض نهائيًا؟'))) return;
    saving=true;
    try {
      await save(rows=>{
        const sorted=ordered(rows);
        const index=sorted.findIndex(row=>row.id===itemId);
        if (index<0) throw Error('Submission unavailable');
        if (action==='delete') return rows.filter(row=>row.id!==itemId);
        const row=sorted[index];
        if (action==='up' || action==='down') {
          const other=index+(action==='up'?-1:1);
          if (other<0 || other>=sorted.length) return rows;
          [sorted[index],sorted[other]]=[sorted[other],sorted[index]];
          return sorted.map((value,order)=>({...value,order}));
        }
        if (action==='approve' && (row.consent!==true || !sanitizeUrl(row.image))) throw Error('Consent and photo required');
        const next={...row,active:action==='approve',reviewedAt:new Date().toISOString(),
          status:action==='approve'?'approved':action==='reject'?'rejected':row.status};
        return rows.map(value=>value.id===itemId?next:value);
      });
      onChange();
      status.textContent=l('Gallery updated.','تم تحديث المعرض.');
      list.querySelectorAll('[data-id]').forEach(row=>{
        if (row.dataset.id===itemId) row.querySelector('button').focus();
      });
    } catch {status.textContent=l('Could not update the gallery.','تعذّر تحديث المعرض.');}
    finally {saving=false;}
  });
  return render;
}
