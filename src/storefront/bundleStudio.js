import { t, getLanguage } from '../i18n/index.js';
import { escapeHtml } from '../utils/escape.js';
import { generateIdempotencyKey } from '../utils/ids.js';
import { checkProductStock } from '../domain/inventory.js';
import { BUNDLE_RATES, quoteBundle } from '../domain/studios.js';
import { COLLECTIONS, filterCatalog, hasCatalogPrice, isBookmark } from './catalog.js';
import { artwork, productName } from './cards.js';
import { finishOptions, moneyMinor, option, sizeOptions, studioHeader } from './studioUi.js';

export function createBundleStudio(root, getProducts, commit) {
  let target = 5;
  let selection = [];
  let editingId = null;
  let priorityId = null;
  let query = '';
  let category = 'all';
  let limit = 12;
  let issue = '';
  let variantDrafts = new Map();
  let reviewOpen=false;
  const narrow=matchMedia('(max-width:47.99rem)');

  function show() {
    root.innerHTML = studioHeader('studioBundleTitle','studioBundleIntro') + `
      <div class="studio-layout bundle-layout">
        <div class="studio-library">
          <div class="studio-filters">
            <label>${t('storeSearchLabel')}<input id="studio-bundle-search" type="search" value="${escapeHtml(query)}"></label>
            <label>${t('editorialCollections')}<select id="studio-bundle-category">
              ${option('all',t('editorialAll'),category)}${COLLECTIONS.filter(item=>item.id!=='bookmarks').map(item=>option(item.id,t(item.key),category)).join('')}
            </select></label>
          </div>
          <div id="studio-bundle-grid" class="studio-library-grid"></div>
          <button type="button" class="foundation-button" data-bundle-more hidden>${t('editorialMore')}</button>
        </div>
        <aside class="studio-summary" id="studio-bundle-summary"></aside>
      </div>`;
    library();
    summary();
  }

  function library() {
    const products = filterCatalog(getProducts().filter(product=>!isBookmark(product)),{query,category});
    if (priorityId && !query && category==='all') products.sort((a,b)=>Number(b.id===priorityId)-Number(a.id===priorityId));
    const grid = root.querySelector('#studio-bundle-grid');
    grid.innerHTML = products.slice(0,limit).map(product=>{
      const id = escapeHtml(product.id);
      const usable = hasCatalogPrice(product) && checkProductStock(product).available;
      const draft = variantDrafts.get(product.id) || {};
      return `<article class="studio-product" data-bundle-product="${id}">
        <div class="studio-product-art">${artwork(product)}</div>
        <h2>${escapeHtml(productName(product))}</h2>
        ${usable ? `<form>
          <label>${t('editorialSize')}<select name="size" required>${sizeOptions(product,draft.size)}</select></label>
          <label>${t('editorialFinish')}<select name="finish" required>${finishOptions(product,draft.finish)}</select></label>
          <button class="foundation-button" type="submit" ${selection.length>=target?'disabled':''}>${t('studioAddSticker')}</button>
        </form>` : '<p>'+t('studioVariantUnavailable')+'</p>'}
      </article>`;
    }).join('') || '<p>'+t('editorialEmpty')+'</p>';
    root.querySelector('[data-bundle-more]').hidden = products.length <= limit;
  }

  function syncAddControls() {
    root.querySelectorAll('[data-bundle-product] button').forEach(button=>{button.disabled=selection.length>=target;});
  }

  function summary() {
    const products = getProducts();
    const byId = new Map(products.map(product=>[product.id,product]));
    const quote = quoteBundle(selection,target,products);
    const totals = quote.totals;
    root.querySelector('#studio-bundle-summary').innerHTML = `
      <h2>${editingId?t('studioEditBundle'):t('studioYourBundle')}</h2>
      <label>${t('studioBundleSize')}<select name="bundleTarget">
        ${[5,10].map(size=>option(size,t('studioSizeDiscount',{size,percent:BUNDLE_RATES[size]}),target)).join('')}
      </select></label>
      <label class="studio-progress-label" for="studio-bundle-progress">${t('studioSelected',{current:selection.length,target})}</label>
      <progress id="studio-bundle-progress" max="${target}" value="${selection.length}"></progress>
      <details class="bundle-review" ${!narrow.matches || reviewOpen?'open':''}>
      <summary>${t('studioReviewBundle')}${selection.length&&totals?' · '+moneyMinor(totals.total):''}</summary>
      <ol class="bundle-lines">${selection.map((pick,index)=>{
        const product = byId.get(pick.productId);
        if (!product) return `<li>${t('studioVariantUnavailable')} <button type="button" class="foundation-button" data-bundle-remove="${index}">${t('studioRemove')}</button></li>`;
        return `<li data-bundle-row="${index}">
          <span>${escapeHtml(productName(product))}</span>
          <div class="bundle-line-controls">
            <select name="rowSize" aria-label="${t('editorialSize')}">${sizeOptions(product,pick.sizeKey)}</select>
            <select name="rowFinish" aria-label="${t('editorialFinish')}">${finishOptions(product,pick.finish)}</select>
            <button type="button" class="foundation-button" data-bundle-remove="${index}">${t('studioRemove')}</button>
          </div>
        </li>`;
      }).join('')}</ol>
      ${totals ? `<dl class="studio-price">
        <dt>${t('studioOriginal')}</dt><dd>${moneyMinor(totals.base)}</dd>
        <dt>${t('studioSavings')}</dt><dd>${moneyMinor(totals.discount)}</dd>
        <dt>${t('studioTotal')}</dt><dd>${moneyMinor(totals.total)}</dd>
      </dl>` : ''}
      <p class="studio-note" role="status">${issue?t(issue):quote.ok?'':t(quote.reason,{target})}</p>
      </details>
      <button type="button" class="foundation-button primary" data-bundle-commit ${!quote.ok?'disabled':''}>${t(editingId?'studioSaveBundle':'studioAddBundle')}</button>
      ${editingId?'<button type="button" class="foundation-button" data-bundle-cancel>'+t('studioCancelEdit')+'</button>':''}
    `;
  }

  root.addEventListener('toggle',event=>{
    if (narrow.matches && event.target.matches('.bundle-review') && event.target.isConnected) reviewOpen=event.target.open;
  },true);
  narrow.addEventListener('change',()=>{if (root.querySelector('#studio-bundle-summary')) summary();});

  function updateSelection(candidate) {
    const quote = quoteBundle(candidate,target,getProducts());
    if (quote.items) { selection=candidate; issue=''; }
    else { issue=quote.reason; }
    summary();
    syncAddControls();
  }

  root.addEventListener('input',event=>{
    if (event.target.id==='studio-bundle-search') {
      query=event.target.value.trim();
      limit=12;
      library();
    }
  });
  root.addEventListener('change',event=>{
    const element=event.target;
    if (element.id==='studio-bundle-category') {
      category=element.value;
      limit=12;
      library();
      return;
    }
    if (element.name==='bundleTarget') {
      const value=Number(element.value);
      if (selection.length>value && !confirm(t('studioDiscardBundle'))) { element.value=target; return; }
      target=value;
      selection=selection.slice(0,target);
      issue='';
      summary();
      syncAddControls();
      root.querySelector('[name=bundleTarget]').focus();
      return;
    }
    const product=element.closest('[data-bundle-product]');
    if (product) {
      const draft=new FormData(element.form);
      variantDrafts.set(product.dataset.bundleProduct,{size:draft.get('size'),finish:draft.get('finish')});
    }
    const row=element.closest('[data-bundle-row]');
    if (row) {
      const index=Number(row.dataset.bundleRow);
      const next=selection.map((pick,i)=>i!==index?pick:{...pick,
        sizeKey:row.querySelector('[name=rowSize]').value,finish:row.querySelector('[name=rowFinish]').value});
      updateSelection(next);
      root.querySelectorAll('[data-bundle-row]')[index]?.querySelector('[name='+element.name+']')?.focus();
    }
  });
  root.addEventListener('submit',event=>{
    const tile=event.target.closest('[data-bundle-product]');
    if (!tile) return;
    event.preventDefault();
    const data=new FormData(event.target);
    updateSelection([...selection,{productId:tile.dataset.bundleProduct,sizeKey:data.get('size'),finish:data.get('finish')}]);
  });
  root.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-bundle-more')) { limit+=12; library(); }
    if (button.hasAttribute('data-bundle-remove')) {
      const index=Number(button.dataset.bundleRemove);
      selection=selection.filter((_,i)=>i!==index);
      issue='';
      summary();
      syncAddControls();
      (root.querySelectorAll('[data-bundle-remove]')[Math.max(0,index-1)] || root.querySelector('[name=bundleTarget]'))?.focus();
    }
    if (button.hasAttribute('data-bundle-commit')) {
      const quote=quoteBundle(selection,target,getProducts());
      if (!quote.ok) { issue=quote.reason; summary(); return; }
      const localName = t('studioPackName',{target});
      const saved=commit({
        id:editingId || 'bundle:'+generateIdempotencyKey(), type:'pack', studioBundle:true, sku:'BUNDLE-'+target,
        packSize:target, size:target, discountRate:BUNDLE_RATES[target]/100, name:localName,
        nameEn:target+'-sticker bundle', nameAr:'باقة '+target+' استيكرات', quantity:1,
        price:quote.totals.total/100, rawTotal:quote.totals.base/100, savings:quote.totals.discount/100, items:quote.items,
      },editingId);
      if (!saved) { issue='studioSaveError'; summary(); return; }
      clearDraft();
      show();
    }
    if (button.hasAttribute('data-bundle-cancel')) { clearDraft(); show(); }
  });

  function clearDraft() { selection=[]; editingId=null; issue=''; priorityId=null; variantDrafts=new Map(); }

  return {
    show,
    focusProduct(id,pick) { priorityId=id; query=''; category='all'; if (pick) variantDrafts.set(id,pick); },
    edit(line) {
      editingId=line.id;
      reviewOpen=true;
      target=line.packSize || 5;
      selection=line.items.map(item=>({productId:item.productId||item.id,sizeKey:item.sizeKey,finish:item.finish}));
      issue='';
    },
  };
}
