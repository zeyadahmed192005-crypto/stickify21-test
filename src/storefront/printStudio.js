import { renderImage } from './images.js';
import { t, getLanguage } from '../i18n/index.js';
import { escapeHtml } from '../utils/escape.js';
import { generateIdempotencyKey } from '../utils/ids.js';
import { DEFAULT_CUSTOM_UPLOAD_POLICY, validateFile } from '../utils/fileValidation.js';
import { storage } from '../data/storage.js';
import { quotePrint, validatePrintConfig } from '../domain/studios.js';
import { cutLabel, finishLabel, moneyMinor, option, paymentLabel, pickPrompt, studioHeader } from './studioUi.js';

const RASTER_EXTENSIONS = ['png','jpg','jpeg','webp'];

function uploadPolicy(settings) {
  const policy = settings?.customUpload || {};
  const limits = [policy.maxFileSizeMb,policy.maxTotalSizeMb].filter(limit=>Number(limit)>0).map(Number);
  const allowed = policy.allowedExtensions?.length ? policy.allowedExtensions.map(value=>value.toLowerCase()) : RASTER_EXTENSIONS;
  return {
    requireImageDecode:true,
    allowedExtensions:RASTER_EXTENSIONS.filter(ext=>allowed.includes(ext)),
    allowedKinds:['png','jpg','webp'],
    maxBytes:Math.min(DEFAULT_CUSTOM_UPLOAD_POLICY.maxFileSizeMb,...limits) * 1024 * 1024,
  };
}

export function createPrintStudio(root, getSettings, commit) {
  let artwork;
  let pending = false;
  let saving = false;
  let revision = 0;
  let step = 0;
  let issue = '';
  let draft = {width:'',height:'',quantity:'10',finish:'',material:'',cut:'',locked:true};

  function show() {
    const policy=uploadPolicy(getSettings());
    const config=getSettings()?.customPricing;
    const rules=validatePrintConfig(config)?config.rules:[];
    const materials=[...new Set(rules.map(rule=>rule.material))];
    const cuts=[...new Set(rules.map(rule=>rule.cut))];
    const finishes=[...new Set(rules.map(rule=>rule.finish))];
    root.innerHTML=studioHeader('studioPrintTitle','studioPrintIntro')+(rules.length?'':'<p class="studio-panel studio-note print-unconfigured">'+t('studioPrintSetupRequired')+'</p>')+`
      <form id="print-studio-form" class="studio-layout print-layout" novalidate>
        <div class="studio-library print-spec">
          <section class="studio-panel print-step" data-print-step="0">
            <h2>${t('studioArtwork')}</h2>
            <label class="studio-drop" id="print-drop"><span>${t('studioUploadArtwork')}</span>
              <input type="file" id="studio-artwork" ${policy.allowedExtensions.length ? 'accept="'+policy.allowedExtensions.map(ext=>'.'+ext).join(',')+'"' : 'disabled'}>
              <small>${t('studioUploadHint',{formats:policy.allowedExtensions.join(', ').toUpperCase(),max:policy.maxBytes/(1024*1024)})}</small>
            </label>
            <div id="studio-artwork-preview"></div>
          </section>
          <section class="studio-panel print-step" data-print-step="1">
            <h2>${t('studioDimensions')}</h2>
            <div class="print-fields">
              <label>${t('studioWidth')}<input name="width" type="number" min=".01" step="any" inputmode="decimal" value="${escapeHtml(draft.width)}"></label>
              <label>${t('studioHeight')}<input name="height" type="number" min=".01" step="any" inputmode="decimal" value="${escapeHtml(draft.height)}"></label>
            </div>
            <label class="studio-checkbox"><input type="checkbox" name="locked" ${draft.locked?'checked':''}> ${t('studioRatioLock')}</label>
            ${rules.length?`<p class="studio-note">${t('studioBounds',{minWidth:config.minWidth,maxWidth:config.maxWidth,minHeight:config.minHeight,maxHeight:config.maxHeight})}</p>`:''}
            <div class="print-fields">
              <label>${t('studioMaterial')}<select name="material">${pickPrompt()+materials.map(value=>option(value,value,draft.material)).join('')}</select></label>
              <label>${t('studioCut')}<select name="cut">${pickPrompt()+cuts.map(value=>option(value,cutLabel(value),draft.cut)).join('')}</select></label>
              <label>${t('editorialFinish')}<select name="finish">${pickPrompt()+finishes.map(value=>option(value,finishLabel(value),draft.finish)).join('')}</select></label>
            </div>
          </section>
          <section class="studio-panel print-step" data-print-step="2">
            <h2>${t('studioQuantity')}</h2>
            <label>${t('studioQuantity')}<input name="quantity" type="number" min="10" step="1" inputmode="numeric" value="${escapeHtml(draft.quantity)}"></label>
            <p class="studio-note">${t('studioQuantityError')}</p>
          </section>
        </div>
        <aside class="studio-summary print-step" data-print-step="3">
          <div id="studio-print-quote"></div>
          <button type="submit" class="foundation-button primary" id="studio-print-add">${t('studioAddPrint')}</button>
        </aside>
        <div class="print-navigation">
          <button type="button" class="foundation-button" data-print-back>${t('studioBack')}</button>
          <span id="studio-print-step" role="status"></span>
          <button type="button" class="foundation-button" data-print-next>${t('studioNext')}</button>
        </div>
        <p class="studio-note studio-print-feedback" id="studio-print-error" role="status" aria-live="polite"></p>
      </form>`;
    updateArt();
    updateStep();
    updateQuote();
  }

  function readDraft() {
    const form=root.querySelector('#print-studio-form');
    const {width,height,quantity,locked,material,cut,finish}=form.elements;
    draft={width:width.value,height:height.value,quantity:quantity.value,locked:locked.checked,
      material:material.value,cut:cut.value,finish:finish.value};
  }

  function job() {
    return {...draft,width:Number(draft.width),height:Number(draft.height),quantity:Number(draft.quantity)};
  }

  function updateArt() {
    root.querySelector('#studio-artwork-preview').innerHTML=artwork?`
      <div class="print-artwork">
        ${renderImage({record:{image:artwork.url},alt:'',width:320,height:144})}
        <div><strong>${escapeHtml(artwork.name)}</strong><p><bdi>${artwork.kind.toUpperCase()} · ${(artwork.file.size/1024).toFixed(1)} KB · ${artwork.width} × ${artwork.height} px</bdi></p>
          <button type="button" class="foundation-button" data-print-remove>${t('studioRemove')}</button></div>
      </div>`:'';
  }

  function updateQuote() {
    const config=getSettings()?.customPricing;
    const quote=quotePrint(job(),config);
    const area = root.querySelector('#studio-print-quote');
    const configured=validatePrintConfig(config);
    const dpi = artwork && Number(draft.width)>0 && Number(draft.height)>0
      ? Math.floor(Math.min(artwork.width*2.54/Number(draft.width),artwork.height*2.54/Number(draft.height))) : null;
    area.innerHTML='<h2>'+t('studioPrintReview')+'</h2>'
      + (configured?'<p class="studio-note">'+t('studioPayments')+': '+config.paymentMethods.map(paymentLabel).join(', ')+'</p>':'')
      + (artwork?'<p>'+escapeHtml(artwork.name)+'</p>':'')
      + (quote.ok?`<dl class="studio-price">
        <dt>${t('studioUnit')}</dt><dd>${moneyMinor(quote.unit)}</dd>
        <dt>${t('studioQuantity')}</dt><dd>${Number(draft.quantity)}</dd>
        <dt>${t('studioSetup')}</dt><dd>${moneyMinor(quote.setup)}</dd>
        ${quote.minimumAdjustment ? '<dt>'+t('studioMinimumAdjustment')+'</dt><dd>'+moneyMinor(quote.minimumAdjustment)+'</dd>':''}
        <dt>${t('studioTotal')}</dt><dd>${moneyMinor(quote.total)}</dd>
      </dl>`:'<p class="studio-note">'+t(quote.reason)+'</p>')
      + (dpi!==null && dpi<300?'<p class="studio-note">'+t('studioLowDpi',{dpi})+'</p>':'');
    root.querySelector('#studio-print-add').disabled=pending || saving || !artwork || !quote.ok;
    root.querySelector('#studio-print-error').textContent=issue || (pending?t('studioCheckingArtwork'):'');
  }

  function updateStep() {
    root.querySelectorAll('[data-print-step]').forEach(section=>section.classList.toggle('is-current',Number(section.dataset.printStep)===step));
    root.querySelector('[data-print-back]').disabled=step===0;
    root.querySelector('[data-print-next]').hidden=step===3;
    root.querySelector('#studio-print-step').textContent=t('studioStep',{step:step+1});
  }

  function fitRatio(changed) {
    if (!artwork || !draft.locked) return;
    const ratio=artwork.width/artwork.height;
    const form=root.querySelector('#print-studio-form');
    if (changed==='height' && Number(draft.height)>0) form.elements.width.value=(Number(draft.height)*ratio).toFixed(3);
    else if (Number(draft.width)>0) form.elements.height.value=(Number(draft.width)/ratio).toFixed(3);
    readDraft();
  }

  function dropArtwork() {
    revision++;
    pending=false;
    if (artwork) URL.revokeObjectURL(artwork.url);
    artwork=null;
  }

  async function selectArtwork(file) {
    if (!file || saving) return;
    const ticket=++revision;
    pending=true;
    issue='';
    updateQuote();
    try {
      const policy=uploadPolicy(getSettings());
      const result=policy.allowedExtensions.length ? await validateFile(file,policy,getLanguage()) : {valid:false,reason:t('studioUnsupported')};
      if (ticket!==revision) return;
      const extension=result.cleanName?.split('.').at(-1)?.toLowerCase();
      const expected=extension==='jpeg'?'jpg':extension;
      if (!result.valid || result.kind!==expected || !result.dimensions) {
        issue=result.reason || t('studioUnsupported');
        return;
      }
      if (artwork) URL.revokeObjectURL(artwork.url);
      artwork={file,url:URL.createObjectURL(file),name:result.cleanName,kind:result.kind,...result.dimensions};
      fitRatio('width');
      updateArt();
    } catch {
      if (ticket===revision) issue=t('studioUnsupported');
    } finally {
      if (ticket===revision) { pending=false; updateQuote(); }
    }
  }

  root.addEventListener('input',event=>{
    if (!root.querySelector('#print-studio-form')) return;
    readDraft();
    if (['width','height','locked'].includes(event.target.name)) fitRatio(event.target.name);
    issue='';
    updateQuote();
  });
  root.addEventListener('change',event=>{
    if (event.target.id==='studio-artwork') {
      const file=event.target.files[0];
      event.target.value='';
      selectArtwork(file);
    }
  });
  root.addEventListener('dragover',event=>{if(event.target.closest('#print-drop'))event.preventDefault();});
  root.addEventListener('drop',event=>{
    if (!event.target.closest('#print-drop')) return;
    event.preventDefault();
    if (event.dataTransfer.files.length!==1) { issue=t('studioOneFile'); updateQuote(); return; }
    selectArtwork(event.dataTransfer.files[0]);
  });
  root.addEventListener('click',event=>{
    if (event.target.closest('[data-print-remove]') && !saving) { dropArtwork(); issue=''; updateArt(); updateQuote(); }
    if (event.target.closest('[data-print-back]')) { step=Math.max(0,step-1); updateStep(); }
    if (event.target.closest('[data-print-next]')) {
      if (step===0 && !artwork) { issue=t('studioArtworkRequired'); updateQuote(); return; }
      if (step===1 && (!(Number(draft.width)>0) || !(Number(draft.height)>0))) { issue=t('studioDimensionsError'); updateQuote(); return; }
      if (step===2 && (!Number.isSafeInteger(Number(draft.quantity)) || Number(draft.quantity)<10)) { issue=t('studioQuantityError'); updateQuote(); return; }
      step=Math.min(3,step+1);
      issue='';
      updateStep();
      updateQuote();
    }
  });
  root.addEventListener('submit',async event=>{
    event.preventDefault();
    if (pending || saving || !artwork) return;
    saving=true;
    issue='';
    updateQuote();
    const selected=artwork;
    const request=job();
    try {
      const settings=await storage.getSettings();
      const config=settings.customPricing;
      const quote=quotePrint(request,config);
      if (!quote.ok) { issue=t(quote.reason); return; }
      selected.assetId ||= (await storage.storeOriginalAsset(selected.file,{name:selected.name,type:selected.kind,purpose:'custom-print-studio'})).id;
      const saved=await storage.getAssetBlob(selected.assetId);
      if (!saved || saved.size!==selected.file.size) { issue=t('studioSaveError'); selected.assetId=null; return; }
      const details={width:request.width,height:request.height,material:request.material,cut:request.cut,finish:request.finish,
        printQuantity:request.quantity,artworkId:selected.assetId,artworkName:selected.name,unitPrice:quote.unit/100,
        setup:quote.setup/100,minimumAdjustment:quote.minimumAdjustment/100};
      if (!commit({id:'print:'+generateIdempotencyKey(),type:'custom_print',sku:'CUSTOM-PRINT',
        name:'Custom sticker print',nameEn:'Custom sticker print',nameAr:'طباعة استيكرات مخصصة',
        price:quote.total/100,quantity:1,custom:details,allowedPayments:[...config.paymentMethods]})) {
        issue=t('studioSaveError'); return;
      }
      dropArtwork();
      step=0;
      draft={...draft,width:'',height:''};
      show();
    } catch { issue=t('studioSaveError'); }
    finally { saving=false; updateQuote(); }
  });

  window.addEventListener('pagehide',event=>{if (!event.persisted && artwork) URL.revokeObjectURL(artwork.url);});
  return { show };
}
