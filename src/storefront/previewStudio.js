import { CONFIG } from '../config/config.js';
import { t } from '../i18n/index.js';
import { escapeHtml } from '../utils/escape.js';
import { clampSticker } from '../domain/studios.js';
import { filterCatalog, isBookmark } from './catalog.js';
import { artwork, productName } from './cards.js';
import { option, studioHeader } from './studioUi.js';

const surfaces = {laptop:'studioLaptop',phone:'studioPhone',bottle:'studioBottle',notebook:'studioNotebook',book:'studioBook'};
const centered = {x:.5,y:.5,scale:.25,rotation:0};

export function createPreviewStudio(root, getProducts, openPurchase) {
  let current={productId:null,surface:'laptop',...centered};
  let history=[];
  let drag;
  let query='';
  let limit=10;
  let paintedId;

  function remember() {
    history.push({...current});
    if (history.length>40) history.shift();
  }

  function show() {
    paintedId=undefined;
    root.innerHTML=studioHeader('studioPreviewTitle','studioPreviewIntro','<a class="foundation-button" href="#/size-guide">'+t('studioGuideTitle')+'</a>')+`
      <div class="preview-studio-layout">
        <section class="studio-panel preview-library">
          <h2>${t('studioStickerLibrary')}</h2>
          <label>${t('storeSearchLabel')}<input id="studio-preview-search" type="search" value="${escapeHtml(query)}"></label>
          <div id="studio-preview-library"></div>
          <button type="button" class="foundation-button" data-preview-action="more" hidden>${t('editorialMore')}</button>
        </section>
        <section class="studio-panel preview-workbench">
          <label>${t('studioSurface')}<select id="studio-preview-surface">
            ${Object.entries(surfaces).map(([surface,label])=>option(surface,t(label),current.surface)).join('')}</select></label>
          <button type="button" class="foundation-button" data-preview-action="library" data-empty-preview>${t('studioChooseArtwork')}</button>
          <div id="studio-preview-board" class="preview-board">
            <div class="preview-device">
              <button type="button" id="studio-placed-sticker" class="preview-sticker" hidden></button>
            </div>
          </div>
          <p class="studio-note">${t('studioApproximate')}</p>
        </section>
        <section class="studio-panel preview-controls">
          <h2>${t('studioTransform')}</h2>
          <label>${t('studioScale')}<input id="studio-preview-scale" type="range" min="10" max="55" step="1" aria-describedby="studio-scale-value"><output id="studio-scale-value"></output></label>
          <label>${t('studioRotation')}<input id="studio-preview-rotate" type="range" min="0" max="359" step="1" aria-describedby="studio-rotation-value"><output id="studio-rotation-value"></output></label>
          <div class="preview-position" role="group" aria-label="${t('studioPosition')}">
            ${[['up','↑','studioUp'],['left','←','studioLeft'],['right','→','studioRight'],['down','↓','studioDown']].map(([dir,icon,label])=>`
              <button type="button" class="foundation-button" data-preview-action="${dir}" aria-label="${t(label)}"><span aria-hidden="true">${icon}</span></button>`).join('')}
          </div>
          <div class="preview-history">
            <button type="button" class="foundation-button" data-preview-action="undo">${t('studioUndo')}</button>
            <button type="button" class="foundation-button" data-preview-action="reset">${t('studioResetPreview')}</button>
          </div>
          <button type="button" class="foundation-button primary" data-preview-action="purchase">${t('studioPurchaseOptions')}</button>
          <p class="studio-note" id="studio-preview-status" role="status"></p>
        </section>
      </div>`;
    library();
    paint();
  }

  function library() {
    const products=filterCatalog(getProducts().filter(item=>!isBookmark(item)),{query});
    const results=root.querySelector('#studio-preview-library');
    results.innerHTML=products.slice(0,limit).map(product=>`
      <button type="button" class="preview-library-item" data-preview-product="${escapeHtml(product.id)}" aria-pressed="${product.id===current.productId}">
        <span class="preview-library-art">${artwork(product)}</span><span>${escapeHtml(productName(product))}</span>
      </button>`).join('') || '<p>'+t('editorialEmpty')+'</p>';
    root.querySelector('[data-preview-action=more]').hidden=products.length<=limit;
  }

  function paint() {
    const board=root.querySelector('#studio-preview-board');
    const sticker=root.querySelector('#studio-placed-sticker');
    board.dataset.surface=current.surface;
    const product=getProducts().find(item=>item.id===current.productId);
    if (paintedId!==current.productId) {
      sticker.innerHTML=product?artwork(product,{eager:true}):'';
      sticker.setAttribute('aria-label',product?t('studioMoveArtwork',{name:productName(product)}):'');
      paintedId=current.productId;
    }
    sticker.hidden=!product;
    root.querySelector('[data-empty-preview]').hidden=Boolean(product);
    sticker.style.setProperty('--x',current.x*100+'%');
    sticker.style.setProperty('--y',current.y*100+'%');
    sticker.style.setProperty('--scale',current.scale*100+'%');
    sticker.style.setProperty('--rotate',current.rotation+'deg');
    root.querySelector('#studio-preview-surface').value=current.surface;
    root.querySelector('#studio-preview-scale').value=Math.round(current.scale*100);
    root.querySelector('#studio-preview-rotate').value=current.rotation;
    root.querySelector('#studio-scale-value').value=Math.round(current.scale*100)+'%';
    root.querySelector('#studio-rotation-value').value=current.rotation+'°';
    root.querySelector('[data-preview-action=undo]').disabled=!history.length;
    root.querySelectorAll('[data-preview-action]:not([data-preview-action=undo]):not([data-preview-action=more]):not([data-preview-action=library]),input[type=range]').forEach(item=>{item.disabled=!product;});
    root.querySelectorAll('[data-preview-product]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.previewProduct===current.productId)));
    root.querySelector('#studio-preview-status').textContent=product?productName(product):t('studioSelectSticker');
  }

  function move(direction) {
    const movement={left:[-.05,0],right:[.05,0],up:[0,-.05],down:[0,.05]}[direction];
    if (!movement || !current.productId) return;
    remember();
    current={...current,...clampSticker({...current,x:current.x+movement[0],y:current.y+movement[1]})};
    paint();
  }

  root.addEventListener('input',event=>{
    if(event.target.id==='studio-preview-search') {query=event.target.value.trim();limit=10;library();return;}
    if (!event.target.matches('input[type=range]')) return;
    if (!event.target.dataset.actionOpen) {remember();event.target.dataset.actionOpen='true';}
    const value=Number(event.target.value);
    const next=event.target.id==='studio-preview-scale'?{scale:value/100}:{rotation:value};
    current={...current,...clampSticker({...current,...next})};
    paint();
  });
  root.addEventListener('change',event=>{
    if (event.target.id==='studio-preview-surface') {
      remember();
      current.surface=event.target.value;
      paint();
    }
    if (event.target.matches('input[type=range]')) delete event.target.dataset.actionOpen;
  });
  root.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if (!button) return;
    if (button.dataset.previewProduct) {
      remember();
      current.productId=button.dataset.previewProduct;
      paint();
      return;
    }
    switch (button.dataset.previewAction) {
      case 'more':limit+=10;library();break;
      case 'undo':if(history.length){current=history.pop();paint();}break;
      case 'reset':remember();current={...current,...centered};paint();break;
      case 'purchase':openPurchase({...current});break;
      case 'library':root.querySelector('#studio-preview-search').focus();break;
      default:move(button.dataset.previewAction);
    }
  });
  root.addEventListener('keydown',event=>{
    if(event.target.id!=='studio-placed-sticker' || !event.key.startsWith('Arrow')) return;
    event.preventDefault();
    move(event.key.slice(5).toLowerCase());
  });
  root.addEventListener('pointerdown',event=>{
    const sticker=event.target.closest('#studio-placed-sticker');
    if (!sticker || event.button!==0 || drag) return;
    const bounds=sticker.parentElement.getBoundingClientRect();
    drag={pointer:event.pointerId, startX:event.clientX,startY:event.clientY,x:current.x,y:current.y,bounds,moved:false};
    sticker.setPointerCapture(event.pointerId);
  });
  root.addEventListener('pointermove',event=>{
    if (!drag || event.pointerId!==drag.pointer) return;
    const dx=event.clientX-drag.startX;
    const dy=event.clientY-drag.startY;
    if (!drag.moved && Math.hypot(dx,dy)<3) return;
    if (!drag.moved) { remember(); drag.moved=true; }
    current={...current,...clampSticker({...current,x:drag.x+dx/drag.bounds.width,y:drag.y+dy/drag.bounds.height})};
    paint();
  });
  const end=event=>{if(drag?.pointer===event.pointerId)drag=null;};
  root.addEventListener('pointerup',end);
  root.addEventListener('pointercancel',end);
  root.addEventListener('lostpointercapture',end);

  return {
    show,
    select(productId) {
      if (current.productId!==productId) {remember();current.productId=productId;}
    },
  };
}

export function showSizeGuide(root, products) {
  const sample=products.find(product=>product.sku==='ANM-15');
  const bookmark=products.find(product=>product.sku==='BOK-01');
  root.innerHTML=studioHeader('studioGuideTitle','studioGuideIntro',
    '<a class="foundation-button" href="#/preview">'+t('studioPreviewTitle')+'</a>')+`
    <div class="size-guide-layout">
      <section class="studio-panel">
        <h2>${t('studioStickerSizes')}</h2>
        <div class="guide-stickers" aria-label="${t('studioProportional')}">
          ${CONFIG.STICKER_SIZES.map(item=>`<figure>
            <div class="guide-size-plate" style="--measure:${item.sizeCm}">
              ${sample?artwork(sample):''}
            </div><figcaption><bdi>${item.cm.replace('cm',' cm')}</bdi></figcaption>
          </figure>`).join('')}
        </div>
        <p class="studio-note">${t('studioMeasureSticker')}</p>
      </section>
      <section class="studio-panel">
        <h2>${t('collectionBookmarks')}</h2>
        <figure class="guide-bookmark"><span aria-hidden="true">${bookmark?artwork(bookmark):''}</span><figcaption><bdi>15 × 5 cm</bdi></figcaption></figure>
        <p class="studio-note">${t('studioGuideBookmark')}</p>
      </section>
    </div>
    <p class="studio-note guide-caption">${t('studioGuideDisclaimer')}</p>`;
}
