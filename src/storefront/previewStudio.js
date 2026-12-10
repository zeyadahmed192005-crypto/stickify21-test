import { CONFIG } from '../config/config.js';
import { t } from '../i18n/index.js';
import { escapeHtml } from '../utils/escape.js';
import { filterCatalog, isBookmark } from './catalog.js';
import { artwork, productName } from './cards.js';
import { option, studioHeader } from './studioUi.js';

const surfaces = {laptop:'studioLaptop',phone:'studioPhone',bottle:'studioBottle',notebook:'studioNotebook',book:'studioBook'};
const MAX_STICKERS = 8;
const largestSize = Math.max(...CONFIG.STICKER_SIZES.map(size=>size.sizeCm));
const STAGGER = [[0,0],[.13,-.1],[-.13,.1],[.13,.12],[-.13,-.12],[0,.18],[0,-.18],[.2,0]];
// Real product photos. Regions are fractions of the photo where a sticker may sit.
const photos = {
  laptop:{src:'assets/mockups/laptop.webp',w:735,h:526,region:[.03,.04,.97,.95],perCm:0.032,defaultCm:8,start:{x:.36,y:.55}},
  phone:{src:'assets/mockups/phone.webp',w:736,h:920,region:[.32,.38,.69,.82],perCm:0.056,defaultCm:6,start:{x:.5,y:.6}},
  bottle:{src:'assets/mockups/bottle.webp',w:736,h:1104,region:[.33,.29,.67,.86],perCm:0.038,defaultCm:8,start:{x:.5,y:.58},curve:{cx:.5,r:.18}},
  notebook:{src:'assets/mockups/notebook.webp',w:736,h:1308,region:[.11,.16,.76,.78],perCm:0.056,defaultCm:8,start:{x:.42,y:.46}},
  book:{src:'assets/mockups/book.webp',w:640,h:640,region:[.23,.08,.65,.80],perCm:0.043,defaultCm:8,start:{x:.44,y:.42}}
};
const ratio = surface => photos[surface].w/photos[surface].h;

export function createPreviewStudio(root, getProducts, openPurchase) {
  let surface='laptop';
  let layers={laptop:[],phone:[],bottle:[],notebook:[],book:[]};
  let selectedId=null;
  let history=[];
  let drag;
  let query='';
  let limit=10;
  let counter=0;
  let notice='';
  let listHtml='';

  const items=()=>layers[surface];
  const selected=()=>items().find(item=>item.id===selectedId) || null;
  function scaleOf(item) {
    const photo=photos[surface];
    const [x0,y0,x1,y1]=photo.region;
    // Leave room for the largest square sticker at any rotation.
    const fitPerCm=Math.min(x1-x0,(y1-y0)/ratio(surface))/(largestSize*Math.SQRT2);
    return item.cm*Math.min(photo.perCm,fitPerCm);
  }

  function remember() {
    history.push(JSON.stringify({layers,selectedId,surface}));
    if (history.length>40) history.shift();
  }

  // Keep a sticker on the usable part of the photo and on a valid angle.
  function place(item) {
    const photo=photos[surface];
    const [x0,y0,x1,y1]=photo.region;
    item.rotation=((Math.round(item.rotation)%360)+360)%360;
    const angle=item.rotation*Math.PI/180;
    const halfW=scaleOf(item)*(Math.abs(Math.cos(angle))+Math.abs(Math.sin(angle)))/2;
    const halfH=halfW*ratio(surface);
    item.x=Math.min(x1-halfW,Math.max(x0+halfW,item.x));
    item.y=Math.min(y1-halfH,Math.max(y0+halfH,item.y));
  }

  function add(productId) {
    if (items().length>=MAX_STICKERS) {
      notice=t('studioMaxStickers',{max:MAX_STICKERS});
      paint();
      return;
    }
    remember();
    const photo=photos[surface];
    const [dx,dy]=STAGGER[items().length%STAGGER.length];
    const item={id:'s'+(++counter)+'-'+Date.now().toString(36),productId,cm:photo.defaultCm,rotation:0,
      x:photo.start.x+dx,y:photo.start.y+dy};
    place(item);
    items().push(item);
    selectedId=item.id;
    notice='';
    paint();
  }

  function show() {
    listHtml='';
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
            ${Object.entries(surfaces).map(([key,label])=>option(key,t(label),surface)).join('')}</select></label>
          <button type="button" class="foundation-button" data-preview-action="library" data-empty-preview>${t('studioChooseArtwork')}</button>
          <div id="studio-preview-board" class="preview-board">
            <div class="preview-device">
              <img class="preview-photo" id="studio-preview-photo" alt="" decoding="async">
            </div>
          </div>
          <p class="studio-note">${t('studioApproximate')}</p>
        </section>
        <section class="studio-panel preview-controls">
          <h2>${t('studioTransform')}</h2>
          <div role="group" aria-labelledby="studio-size-label">
            <p id="studio-size-label" class="preview-label">${t('studioStickerSize')}</p>
            <div class="preview-sizes">
              ${CONFIG.STICKER_SIZES.map(size=>`<button type="button" class="foundation-button preview-size" data-preview-size="${size.sizeCm}" aria-pressed="false"><bdi>${size.sizeCm} cm</bdi></button>`).join('')}
            </div>
          </div>
          <label>${t('studioRotation')}<input id="studio-preview-rotate" type="range" min="0" max="359" step="1" aria-describedby="studio-rotation-value"><output id="studio-rotation-value"></output></label>
          <div class="preview-position" role="group" aria-label="${t('studioPosition')}">
            ${[['up','↑','studioUp'],['left','←','studioLeft'],['right','→','studioRight'],['down','↓','studioDown']].map(([dir,icon,label])=>`
              <button type="button" class="foundation-button" data-preview-action="${dir}" aria-label="${t(label)}"><span aria-hidden="true">${icon}</span></button>`).join('')}
          </div>
          <div class="preview-history">
            <button type="button" class="foundation-button" data-preview-action="undo">${t('studioUndo')}</button>
            <button type="button" class="foundation-button" data-preview-action="reset">${t('studioResetPreview')}</button>
            <button type="button" class="foundation-button" data-preview-action="remove">${t('studioRemoveSelected')}</button>
            <button type="button" class="foundation-button" data-preview-action="clear">${t('studioClearAll')}</button>
          </div>
          <div id="studio-placed-list" class="preview-placed" role="group" aria-label="${t('studioPlaced')}"></div>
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
      <button type="button" class="preview-library-item" data-preview-product="${escapeHtml(product.id)}">
        <span class="preview-library-art">${artwork(product)}</span><span>${escapeHtml(productName(product))}</span>
      </button>`).join('') || '<p>'+t('editorialEmpty')+'</p>';
    root.querySelector('[data-preview-action=more]').hidden=products.length<=limit;
  }

  function paint() {
    const products=getProducts();
    const photo=photos[surface];
    const image=root.querySelector('#studio-preview-photo');
    if (!image) return;
    const device=image.parentElement;
    if (image.getAttribute('src')!==photo.src) image.setAttribute('src',photo.src);
    image.alt=t(surfaces[surface]);
    device.style.setProperty('--ratio',ratio(surface));
    root.querySelector('#studio-preview-board').dataset.surface=surface;
    root.querySelector('#studio-preview-surface').value=surface;

    const stale=new Map([...device.querySelectorAll('.preview-sticker')].map(el=>[el.dataset.stickerId,el]));
    items().forEach(item=>{
      const product=products.find(entry=>entry.id===item.productId);
      if (!product) return;
      let el=stale.get(item.id);
      stale.delete(item.id);
      if (!el) {
        el=document.createElement('button');
        el.type='button';
        el.className='preview-sticker';
        el.dataset.stickerId=item.id;
        device.appendChild(el);
      }
      if (el.dataset.productId!==item.productId) {
        el.dataset.productId=item.productId;
        el.innerHTML=artwork(product,{eager:true});
        el.setAttribute('aria-label',t('studioMoveArtwork',{name:productName(product)}));
      }
      let shownX=item.x, squeeze=1;
      if (photo.curve) {
        const angle=Math.max(-1.2,Math.min(1.2,(item.x-photo.curve.cx)/photo.curve.r));
        shownX=photo.curve.cx+photo.curve.r*Math.sin(angle);
        squeeze=Math.max(.35,Math.cos(angle));
      }
      const isSelected=item.id===selectedId;
      el.id=isSelected?'studio-placed-sticker':'';
      el.classList.toggle('is-selected',isSelected);
      el.setAttribute('aria-pressed',String(isSelected));
      el.style.zIndex=isSelected?4:2;
      el.style.setProperty('--squeeze',squeeze);
      el.style.setProperty('--x',shownX*100+'%');
      el.style.setProperty('--y',item.y*100+'%');
      el.style.setProperty('--scale',scaleOf(item)*100+'%');
      el.style.setProperty('--rotate',item.rotation+'deg');
    });
    stale.forEach(el=>el.remove());

    const current=selected();
    const product=current && products.find(entry=>entry.id===current.productId);
    root.querySelector('[data-empty-preview]').hidden=items().length>0;
    root.querySelectorAll('[data-preview-size]').forEach(button=>{
      button.setAttribute('aria-pressed',String(Boolean(current) && Number(button.dataset.previewSize)===current.cm));
      button.disabled=!current;
    });
    const rotate=root.querySelector('#studio-preview-rotate');
    rotate.value=current?current.rotation:0;
    rotate.disabled=!current;
    root.querySelector('#studio-rotation-value').value=(current?current.rotation:0)+'°';
    root.querySelectorAll('[data-preview-action=up],[data-preview-action=left],[data-preview-action=right],[data-preview-action=down],[data-preview-action=reset],[data-preview-action=remove],[data-preview-action=purchase]').forEach(button=>{button.disabled=!current;});
    root.querySelector('[data-preview-action=clear]').disabled=!items().length;
    root.querySelector('[data-preview-action=undo]').disabled=!history.length;

    const html=items().map((item,index)=>{
      const entry=products.find(p=>p.id===item.productId);
      return entry?`<button type="button" class="preview-placed-item" data-placed-id="${escapeHtml(item.id)}" aria-pressed="${item.id===selectedId}"><span>${index+1}.</span> <span>${escapeHtml(productName(entry))}</span> <bdi>${item.cm} cm</bdi></button>`:'';
    }).join('');
    const list=root.querySelector('#studio-placed-list');
    list.hidden=!html;
    if (html!==listHtml) {list.innerHTML=html;listHtml=html;}
    list.querySelectorAll('[data-placed-id]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.placedId===selectedId)));
    root.querySelector('#studio-preview-status').textContent=notice || (product?productName(product):t('studioSelectSticker'));
  }

  function move(direction) {
    const sticker=selected();
    const movement={left:[-.04,0],right:[.04,0],up:[0,-.04],down:[0,.04]}[direction];
    if (!sticker || !movement) return;
    remember();
    sticker.x+=movement[0];
    sticker.y+=movement[1];
    place(sticker);
    paint();
  }

  root.addEventListener('input',event=>{
    if (event.target.id==='studio-preview-search') {query=event.target.value.trim();limit=10;library();return;}
    if (event.target.id!=='studio-preview-rotate' || !selected()) return;
    if (!event.target.dataset.actionOpen) {remember();event.target.dataset.actionOpen='true';}
    const sticker=selected();
    sticker.rotation=Number(event.target.value);
    place(sticker);
    paint();
  });
  root.addEventListener('change',event=>{
    if (event.target.id==='studio-preview-surface') {
      remember();
      surface=event.target.value;
      selectedId=items().length?items()[items().length-1].id:null;
      notice='';
      paint();
    }
    if (event.target.matches('input[type=range]')) delete event.target.dataset.actionOpen;
  });
  root.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if (!button) return;
    if (button.dataset.previewProduct) {add(button.dataset.previewProduct);return;}
    if (button.dataset.previewSize) {
      const sticker=selected();
      if (!sticker) return;
      remember();
      sticker.cm=Number(button.dataset.previewSize);
      place(sticker);
      paint();
      return;
    }
    if (button.dataset.placedId) {selectedId=button.dataset.placedId;paint();return;}
    if (button.dataset.stickerId) {selectedId=button.dataset.stickerId;paint();return;}
    switch (button.dataset.previewAction) {
      case 'more':limit+=10;library();break;
      case 'undo':
        if (history.length) {({layers,selectedId,surface}=JSON.parse(history.pop()));notice='';paint();}
        break;
      case 'reset': {
        const sticker=selected();
        if (!sticker) break;
        remember();
        Object.assign(sticker,{x:photos[surface].start.x,y:photos[surface].start.y,rotation:0});
        place(sticker);
        paint();
        break;
      }
      case 'remove':
        if (selected()) {
          remember();
          layers[surface]=items().filter(item=>item.id!==selectedId);
          notice='';
          selectedId=items().length?items()[items().length-1].id:null;
          paint();
        }
        break;
      case 'clear':
        if (items().length) {remember();layers[surface]=[];selectedId=null;notice='';paint();}
        break;
      case 'purchase': {
        const sticker=selected();
        if (sticker) openPurchase({productId:sticker.productId,surface,x:sticker.x,y:sticker.y,rotation:sticker.rotation,sizeCm:sticker.cm,scale:scaleOf(sticker)});
        break;
      }
      case 'library':root.querySelector('#studio-preview-search').focus();break;
      default:move(button.dataset.previewAction);
    }
  });
  root.addEventListener('keydown',event=>{
    const sticker=event.target.closest?.('.preview-sticker');
    if (!sticker || !event.key.startsWith('Arrow')) return;
    event.preventDefault();
    selectedId=sticker.dataset.stickerId;
    move(event.key.slice(5).toLowerCase());
  });
  root.addEventListener('pointerdown',event=>{
    const el=event.target.closest('.preview-sticker');
    if (!el || event.button!==0 || drag) return;
    const item=items().find(entry=>entry.id===el.dataset.stickerId);
    if (!item) return;
    if (selectedId!==item.id) {selectedId=item.id;paint();}
    drag={pointer:event.pointerId,item,startX:event.clientX,startY:event.clientY,x:item.x,y:item.y,bounds:el.parentElement.getBoundingClientRect(),moved:false};
    el.setPointerCapture(event.pointerId);
  });
  root.addEventListener('pointermove',event=>{
    if (!drag || event.pointerId!==drag.pointer) return;
    const dx=event.clientX-drag.startX;
    const dy=event.clientY-drag.startY;
    if (!drag.moved && Math.hypot(dx,dy)<3) return;
    if (!drag.moved) {remember();drag.moved=true;}
    drag.item.x=drag.x+dx/drag.bounds.width;
    drag.item.y=drag.y+dy/drag.bounds.height;
    place(drag.item);
    paint();
  });
  const end=event=>{if(drag?.pointer===event.pointerId)drag=null;};
  root.addEventListener('pointerup',end);
  root.addEventListener('pointercancel',end);
  root.addEventListener('lostpointercapture',end);

  return {
    show,
    select(productId) {
      if (!productId) return;
      const existing=items().find(item=>item.productId===productId);
      if (!existing) {add(productId);return;}
      selectedId=existing.id;
      paint();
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
