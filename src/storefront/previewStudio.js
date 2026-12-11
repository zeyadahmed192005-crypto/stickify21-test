import { imageSource, renderImage } from './images.js';
import { CONFIG } from '../config/config.js';
import { t } from '../i18n/index.js';
import { escapeHtml } from '../utils/escape.js';
import { filterCatalog, isBookmark } from './catalog.js';
import { artwork, productName } from './cards.js';
import { option, studioHeader } from './studioUi.js';

const surfaces = {laptop:'studioLaptop',phone:'studioPhone',bottle:'studioBottle',notebook:'studioNotebook',book:'studioBook'};
const MAX_STICKERS = 8;
const STAGGER = [[0,0],[.13,-.1],[-.13,.1],[.13,.12],[-.13,-.12],[0,.18],[0,-.18],[.2,0]];
// Measure a visible edge in each photo and give it a representative length in cm.
// Regions describe usable placement areas, independent of the size calibration.
const photos = {
  laptop:{src:'assets/mockups/laptop.webp',w:735,h:526,region:[.03,.04,.97,.95],pxPerCm:720/30.5,defaultCm:8,start:{x:.36,y:.55}},
  phone:{src:'assets/mockups/phone.webp',w:736,h:920,region:[.32,.38,.69,.82],pxPerCm:.414*736/6.5,defaultCm:6,start:{x:.5,y:.6}},
  bottle:{src:'assets/mockups/bottle.webp',w:736,h:1104,region:[.33,.33,.67,.86],pxPerCm:270/7.8,defaultCm:6,start:{x:.5,y:.59},curve:{cx:.5,r:135/736}},
  notebook:{src:'assets/mockups/notebook.webp',w:736,h:1308,region:[.11,.16,.76,.78],pxPerCm:843/21,defaultCm:8,start:{x:.42,y:.46}},
  book:{src:'assets/mockups/book.webp',w:640,h:640,region:[.23,.08,.65,.80],pxPerCm:496/20,defaultCm:8,start:{x:.44,y:.42}}
};
const ratio = surface => photos[surface].w/photos[surface].h;

// Measure the visible design without modifying the catalog image.
function artworkBounds(image) {
  const scale=Math.min(1,256/Math.max(image.naturalWidth,image.naturalHeight));
  const canvas=document.createElement('canvas');
  const width=canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
  const height=canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
  let left=width,top=height,right=0,bottom=0;
  try {
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,0,0,width,height);
    const pixels=ctx.getImageData(0,0,width,height).data;
    for (let y=0;y<height;y++) {
      for (let x=0;x<width;x++) {
        if (pixels[(y*width+x)*4+3]<16) continue;
        left=Math.min(left,x);
        top=Math.min(top,y);
        right=Math.max(right,x+1);
        bottom=Math.max(bottom,y+1);
      }
    }
  } catch {
    // Cross-origin artwork still uses its natural aspect ratio.
  }
  if (left>=right || top>=bottom) {left=top=0;right=width;bottom=height;}
  const visibleWidth=(right-left)/width;
  const visibleHeight=(bottom-top)/height;
  const artWidth=visibleWidth*image.naturalWidth;
  const artHeight=visibleHeight*image.naturalHeight;
  const longSide=Math.max(artWidth,artHeight);
  return {
    w:artWidth/longSide,h:artHeight/longSide,
    left:-left/(right-left)*100,top:-top/(bottom-top)*100,
    imageWidth:100/visibleWidth,imageHeight:100/visibleHeight,
  };
}

async function imageForPng(element) {
  if (!element) throw new Error('Missing mockup image');
  const source=new URL(element.src,document.baseURI);
  const image=new Image();
  if (source.origin!==location.origin && ['https:','http:'].includes(source.protocol)) {
    image.crossOrigin='anonymous';
  }
  image.src=source.href;
  await image.decode();
  return image;
}

async function saveMockupPng(backdrop, layers, surface) {
  const canvas=document.createElement('canvas');
  const width=canvas.width=backdrop.naturalWidth;
  const height=canvas.height=backdrop.naturalHeight;
  const context=canvas.getContext('2d');
  context.imageSmoothingQuality='high';
  context.drawImage(backdrop,0,0);
  for (const {image,bounds,layout} of layers) {
    const cropWidth=image.naturalWidth*100/bounds.imageWidth;
    const cropHeight=image.naturalHeight*100/bounds.imageHeight;
    const artWidth=width*layout.width;
    const artHeight=height*layout.height;
    context.save();
    context.translate(layout.x*width,layout.y*height);
    context.scale(layout.squeeze,1);
    context.rotate(layout.rotation*Math.PI/180);
    context.drawImage(image,-bounds.left*cropWidth/100,-bounds.top*cropHeight/100,cropWidth,cropHeight,
      -artWidth/2,-artHeight/2,artWidth,artHeight);
    context.restore();
  }
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if (!blob) throw new Error('PNG encoding failed');
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;
  link.download='stickify21-mockup-'+surface+'.png';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function createPreviewStudio(root, getProducts, openPurchase) {
  let surface='laptop';
  let layers=[];
  let selectedId=null;
  let history=[];
  let drag;
  let query='';
  let limit=10;
  let counter=0;
  let notice='';
  let listHtml='';
  let exporting=false;

  const items=()=>layers;
  const selected=()=>items().find(item=>item.id===selectedId) || null;
  const artBounds=new Map();
  const scaleOf=(item,photo=photos[surface])=>item.cm*photo.pxPerCm/photo.w;

  function projectedWidth(width,photo=photos[surface]) {
    const {curve}=photo;
    if (!curve) return width;
    const diameter=curve.r*2;
    // A flat length becomes an arc. Only its front-facing chord is visible.
    return diameter*Math.sin(Math.min(Math.PI/2,width/diameter));
  }

  function footprint(item,photo,bounds) {
    const {w,h}=bounds ?? {w:1,h:1};
    const angle=item.rotation*Math.PI/180;
    const cos=Math.abs(Math.cos(angle));
    const sin=Math.abs(Math.sin(angle));
    const scale=scaleOf(item,photo);
    return {w:scale*(w*cos+h*sin),h:scale*(w*sin+h*cos)*photo.w/photo.h};
  }

  function remember() {
    history.push(JSON.stringify({layers,selectedId,surface}));
    if (history.length>40) history.shift();
  }

  // Keep a sticker on the usable part of the photo and on a valid angle.
  function place(item,photo=photos[surface],bounds=artBounds.get(item.productId)) {
    const [x0,y0,x1,y1]=photo.region;
    item.rotation=((Math.round(item.rotation)%360)+360)%360;
    const {w,h}=footprint(item,photo,bounds);
    const halfWidth=projectedWidth(w,photo)/2;
    const pin=(value,low,high)=>low>high?(low+high)/2:Math.min(high,Math.max(low,value));
    item.x=pin(item.x,x0+halfWidth,x1-halfWidth);
    item.y=pin(item.y,y0+h/2,y1-h/2);
  }

  function fits(item) {
    const photo=photos[surface];
    const [x0,y0,x1,y1]=photo.region;
    const {w,h}=footprint(item,photo,artBounds.get(item.productId));
    return projectedWidth(w)<=x1-x0 && h<=y1-y0;
  }

  function stickerLayout(item,photo,bounds) {
    const scale=scaleOf(item,photo);
    const layout={x:item.x,y:item.y,rotation:item.rotation,squeeze:1,
      width:scale*(bounds?.w ?? 1),height:scale*(bounds?.h ?? 1)*photo.w/photo.h};
    const {curve}=photo;
    if (curve) {
      const angle=Math.max(-1.2,Math.min(1.2,(item.x-curve.cx)/curve.r));
      const {w}=footprint(item,photo,bounds);
      layout.x=curve.cx+curve.r*Math.sin(angle);
      layout.squeeze=projectedWidth(w,photo)/w*Math.cos(angle);
    }
    return layout;
  }

  async function exportPng() {
    if (exporting || !items().length) return;
    const surfaceKey=surface;
    const photo=photos[surfaceKey];
    const backdrop=root.querySelector('#studio-preview-photo');
    const placed=new Map(items().map(item=>[item.id,{...item}]));
    // Equal layers follow DOM order, with the selected sticker on top.
    const active=selectedId;
    const snapshot=[...root.querySelectorAll('.preview-device .preview-sticker')].map(node=>{
      const item=placed.get(node.dataset.stickerId);
      return {item,art:node.querySelector('img'),measured:artBounds.get(item.productId)};
    }).sort((a,b)=>Number(a.item.id===active)-Number(b.item.id===active));
    exporting=true;
    paint();
    try {
      if (snapshot.length!==placed.size) throw new Error('Missing sticker');
      const [background,...layers]=await Promise.all([imageForPng(backdrop),...snapshot.map(async ({item,art,measured})=>{
        const image=await imageForPng(art);
        const bounds=measured ?? artBounds.get(item.productId) ?? artworkBounds(image);
        if (!measured) place(item,photo,bounds);
        return {image,bounds,layout:stickerLayout(item,photo,bounds)};
      })]);
      await saveMockupPng(background,layers,surfaceKey);
      notice='';
    } catch {
      notice=t('studioPngFailed');
    } finally {
      exporting=false;
      paint();
    }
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
              ${renderImage({record:{image:imageSource({imageKey:'mockup-'+surface},800)||photos[surface].src},width:photos[surface].w,height:photos[surface].h,alt:t(surfaces[surface]),className:'preview-photo',attributes:'id="studio-preview-photo"'})}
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
          <button type="button" class="foundation-button" data-preview-action="download">${t('studioDownloadPng')}</button>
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
        <span class="preview-library-art">${artwork(product,{sizes:'72px',fallbackWidth:240,decorative:true})}</span><span>${escapeHtml(productName(product))}</span>
      </button>`).join('') || '<p>'+t('editorialEmpty')+'</p>';
    root.querySelector('[data-preview-action=more]').hidden=products.length<=limit;
  }

  function paint() {
    const products=getProducts();
    const photo=photos[surface];
    const image=root.querySelector('#studio-preview-photo');
    if (!image) return;
    const device=image.parentElement;
    const source=imageSource({imageKey:'mockup-'+surface},800)||photo.src;
    if (image.getAttribute('src')!==source) image.setAttribute('src',source);
    image.alt=t(surfaces[surface]);
    image.width=photo.w;
    image.height=photo.h;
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
        el.innerHTML='<span class="preview-sticker-art"><span class="preview-sticker-crop">'+artwork(product,{eager:true,sizes:'160px',fallbackWidth:800,decorative:true})+'</span></span>';
        const art=el.querySelector('img');
        if (art && !artBounds.has(product.id)) {
          art.decode().then(()=>{
            if (!artBounds.has(product.id)) artBounds.set(product.id,artworkBounds(art));
            if (el.isConnected) {
              items().filter(sticker=>sticker.productId===product.id).forEach(sticker=>place(sticker));
              paint();
            }
          }).catch(()=>{});
        }
        el.setAttribute('aria-label',t('studioMoveArtwork',{name:productName(product)}));
      }
      const bounds=artBounds.get(item.productId);
      const layout=stickerLayout(item,photo,bounds);
      const isSelected=item.id===selectedId;
      el.id=isSelected?'studio-placed-sticker':'';
      el.setAttribute('aria-pressed',String(isSelected));
      el.style.zIndex=isSelected?4:2;
      el.style.setProperty('--squeeze',layout.squeeze);
      el.style.setProperty('--x',layout.x*100+'%');
      el.style.setProperty('--y',layout.y*100+'%');
      el.style.setProperty('--sticker-width',layout.width*100+'%');
      el.style.setProperty('--sticker-height',layout.height*100+'%');
      const art=el.querySelector('img');
      if (art && bounds) {
        art.style.left=bounds.left+'%';
        art.style.top=bounds.top+'%';
        art.style.width=bounds.imageWidth+'%';
        art.style.height=bounds.imageHeight+'%';
      }
      el.style.setProperty('--rotate',layout.rotation+'deg');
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
    root.querySelector('[data-preview-action=download]').disabled=exporting || !items().length;
    root.querySelector('[data-preview-action=undo]').disabled=!history.length;

    const html=items().map((item,index)=>{
      const entry=products.find(p=>p.id===item.productId);
      return entry?`<button type="button" class="preview-placed-item" data-placed-id="${escapeHtml(item.id)}" aria-pressed="${item.id===selectedId}"><span>${index+1}.</span> <span>${escapeHtml(productName(entry))}</span> <bdi>${item.cm} cm</bdi></button>`:'';
    }).join('');
    const list=root.querySelector('#studio-placed-list');
    list.hidden=!html;
    if (html!==listHtml) {list.innerHTML=html;listHtml=html;}
    list.querySelectorAll('[data-placed-id]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.placedId===selectedId)));
    root.querySelector('#studio-preview-status').textContent=(exporting ? t('studioPreparingPng') : notice) || (current && !fits(current) ? t('studioStickerDoesNotFit') : product?productName(product):t('studioSelectSticker'));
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
    if (event.target.id==='studio-preview-surface' && event.target.value!==surface) {
      remember();
      const [oldLeft,oldTop,oldRight,oldBottom]=photos[surface].region;
      surface=event.target.value;
      const [left,top,right,bottom]=photos[surface].region;
      for (const sticker of layers) {
        sticker.x=left+(sticker.x-oldLeft)/(oldRight-oldLeft)*(right-left);
        sticker.y=top+(sticker.y-oldTop)/(oldBottom-oldTop)*(bottom-top);
        place(sticker);
      }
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
          layers=items().filter(item=>item.id!==selectedId);
          notice='';
          selectedId=items().length?items()[items().length-1].id:null;
          paint();
        }
        break;
      case 'clear':
        if (items().length) {remember();layers=[];selectedId=null;notice='';paint();}
        break;
      case 'download': exportPng();break;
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
