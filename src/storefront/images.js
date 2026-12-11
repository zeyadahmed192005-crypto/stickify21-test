import manifest from '../data/images-generated.js';
import {escapeHtml as text,sanitizeSvg,sanitizeUrl} from '../utils/escape.js';

export const socialImages=manifest.social;
const placeholder='data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20viewBox=%220%200%2044%2044%22%3E%3Crect%20width=%2244%22%20height=%2244%22%20rx=%226%22%20fill=%22%23eee%22/%3E%3C/svg%3E';
const warned=new Set();

export function imageKeyFor({sku,image,imageKey}={}){
  const saved=String(image||'').replace(/^\.\//,'');
  const legacy=/^\/?catalog\/([\w-]+)\.[a-z]+$/i.exec(saved)?.[1];
  if(legacy) return legacy;
  const previous=/^\/?assets\/optimized\/([\w-]+)-[a-f0-9]{12}-\d+\.(?:avif|webp)$/i.exec(saved)?.[1];
  if(previous && manifest.images[previous]) return previous;
  if(saved==='logo.jpg'||saved==='/logo.jpg') return 'logo';
  const key=imageKey || sku;
  if(!saved || manifest.images[key]?.some(entry=>entry.file===saved)) return key;
  return '';
}

function candidates(key,format){
  const seen=new Set();
  return (manifest.images[key]||[]).filter(item=>{
    if(item.format!==format||seen.has(item.width)) return false;
    seen.add(item.width);
    return true;
  }).sort((a,b)=>a.width-b.width);
}

function fallbackFor(key,width){
  const webp=candidates(key,'webp');
  return webp.find(entry=>entry.requested>=width)||webp.at(-1);
}

function imageCopy({image,svg}){
  // Receipts and custom artwork use local object URLs created by the browser.
  if (typeof image==='string' && image.startsWith('blob:') && globalThis.location) {
    try {
      if (new URL(image).origin===location.origin) return image;
    } catch {}
  }
  const clean=sanitizeUrl(image);
  if(clean && !/^\/?(?:\.\/)?catalog\//i.test(clean) && !/\.(?:png|jpe?g)$/i.test(clean)) return clean;
  const art=sanitizeSvg(svg);
  return art?'data:image/svg+xml,'+encodeURIComponent(art):'';
}

export function imageSource(record,width=400){
  return fallbackFor(imageKeyFor(record),width)?.file || imageCopy(record);
}

function sources(key,format,sizes){
  const choices=candidates(key,format);
  if(!choices.length) return '';
  const srcset=choices.map(({file,width})=>file+' '+width+'w').join(', ');
  return '<source type="image/'+format+'" srcset="'+text(srcset)+'" sizes="'+text(sizes)+'">';
}

export function preloadImage(key,sizes){
  const choices=candidates(key,'avif');
  if(!choices.length) return '';
  const srcset=choices.map(({file,width})=>file+' '+width+'w').join(', ');
  return '<link rel="preload" as="image" type="image/avif" imagesrcset="'+text(srcset)+'" imagesizes="'+text(sizes)+'" fetchpriority="high">';
}

export function renderImage({key,record={},alt='',sizes='100vw',fallbackWidth=400,width=320,height=320,
  eager=false,priority=false,className='',attributes='',placeholderOnMissing=true}={}){
  key ||= imageKeyFor(record);
  const fallback=fallbackFor(key,fallbackWidth);
  const source=fallback?.file || imageCopy(record);
  if(!source && !placeholderOnMissing) return '';
  if(!source && key && !warned.has(key) && ['localhost','127.0.0.1'].includes(globalThis.location?.hostname)){
    console.warn('Optimized image is unavailable for',key);
    warned.add(key);
  }
  const image='<img src="'+text(source||placeholder)+'" width="'+(fallback?.width||width)+'" height="'+(fallback?.height||height)+
    '" alt="'+text(source?alt:'')+'" loading="'+(eager?'eager':'lazy')+'" decoding="async"'+
    (priority?' fetchpriority="high"':'')+(className?' class="'+text(className)+'"':'')+
    (attributes?' '+attributes:'')+(!source?' aria-hidden="true"':'')+'>';
  return fallback?'<picture class="responsive-image">'+sources(key,'avif',sizes)+sources(key,'webp',sizes)+image+'</picture>':image;
}
