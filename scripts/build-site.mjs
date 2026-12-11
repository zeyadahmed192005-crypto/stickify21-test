import { renderImage, preloadImage, socialImages, imageSource } from '../src/storefront/images.js';
import { minify } from 'terser';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises';
import { resolve, dirname, sep } from 'node:path';
import { SITE_URL } from '../src/config/site-config.js';
import { SEED_CATEGORIES, SEED_PRODUCTS, SEED_SHOWCASE } from '../src/data/seed.js';
import { publicCatalogProducts } from '../src/domain/pricing.js';
import { POLICY_KEYS } from '../src/domain/editorial.js';
import { escapeHtml as h } from '../src/utils/escape.js';
import { setLanguage, t } from '../src/i18n/index.js';
import { card, productName, catalogMoney, artwork } from '../src/storefront/cards.js';
import { FEATURED_SKUS, filterCatalog, isBookmark, startingPrice } from '../src/storefront/catalog.js';
import { bundleExample, collectionsHtml, reviewsHtml, trustHtml } from '../src/storefront/homeContent.js';
import { faqSections, galleryPhotos, policyTitle, publicRoute, renderPublicContent, supportNumber } from '../src/storefront/publicContent.js';
import { renderPrintQuote } from '../src/storefront/printQuote.js';

const options = Object.fromEntries(process.argv.slice(2).map(value=>value.replace(/^--/,'').split('=')));
const output = resolve(options.out || 'site-build');
const base = options.base || '/';
if (!/^\/(?:[\w-]+\/)*$/.test(base)) throw Error('Use a slash-delimited deployment base, such as /stickify21-test/.');
const within=(path,base)=>path===base || path.startsWith(base+sep);
if (within(resolve('.'),output) || ['src','assets'].some(folder=>within(output,resolve(folder)))) throw Error('Choose a separate build directory.');
const template = await readFile('index.html','utf8');
await mkdir(output,{recursive:true});
for (const legacy of ['catalog','assets/_originals','assets/editorial','assets/mockups','assets/responsive','assets/og']){
  const target=resolve(output,legacy);
  if(!within(target,output)||target===output) throw Error('Invalid generated asset directory.');
  await rm(target,{force:true,recursive:true});
}
for (const legacy of ['logo.jpg','src/data/images.generated.js']) {
  await unlink(resolve(output,legacy)).catch(error=>{if(error.code!=='ENOENT') throw error;});
}
for (const item of ['assets','src','app.js']) {
  await cp(item,resolve(output,item),{recursive:true,filter:path=>{
    const file=resolve(path).replaceAll('\\','/');
    if (/\/assets\/(?:_originals|editorial|mockups)(?:\/|$)/.test(file)) return false;
    return !/\/src\/(?:admin(?:\/|$)|domain\/auth\.js$|core\/designPreview\.js$)/.test(file);
  }});
}
const privateAdmin=resolve(output,'src','admin');
if (!privateAdmin.startsWith(output+sep)) throw Error('Invalid generated admin asset directory.');
await rm(privateAdmin,{recursive:true,force:true});
for (const path of ['src/domain/auth.js','src/core/designPreview.js']) {
  await unlink(resolve(output,path)).catch(error=>{if (error.code!=='ENOENT') throw error;});
}
const modules=(await readdir(resolve(output,'src'),{recursive:true,withFileTypes:true}))
  .filter(entry=>entry.isFile() && entry.name.endsWith('.js'))
  .map(entry=>resolve(entry.path,entry.name));
for (const name of [resolve(output,'app.js'),...modules]) {
  const source=await readFile(name,'utf8');
  const result=await minify(source,{module:!name.endsWith('legacy-routes.js'),format:{comments:/^!/}});
  await writeFile(name,result.code+'\n');
}
const styles=['dist/styles.css','foundation.css','storefront.css','studios.css','commerce.css','public-content.css'];
const css=[];
for(const name of styles){
  const content=(await readFile(name,'utf8')).replace(/^\uFEFF/,'');
  css.push(content.replace(/^@import\s+url\([^)]*fonts\.googleapis\.com[^)]*\)\s*;\s*/m,''));
}
const combined=css.join('\n');
const stylesheet='assets/build/store-'+createHash('sha256').update(combined).digest('hex').slice(0,12)+'.css';
await save(stylesheet,combined);
const critical='body{margin:0;background:#fafafa;color:#0e0e10}.store-wrap{width:min(100% - 2rem,85rem);margin-inline:auto}[hidden]{display:none!important}.hero-art img{max-width:100%;height:auto}';
const fontFamilies=[
  ['@fontsource/ibm-plex-sans-arabic','IBM Plex Sans Arabic','ibm-plex-sans-arabic-arabic',[400,600,700]],
  ['@fontsource-variable/space-grotesk','Space Grotesk','space-grotesk-latin',['wght']],
];
const fontCss=[];
for(const [pkg,family,name,weights] of fontFamilies){
  for(const weight of weights){
    const file=name+'-'+weight+'-normal.woff2';
    await cp('node_modules/'+pkg+'/files/'+file,resolve(output,'assets/build',file));
    fontCss.push('@font-face{font-family:"'+family+'";src:url("'+file+'") format("woff2");font-style:normal;font-weight:'+
      (weight==='wght'?'300 700':weight)+';font-display:swap}');
  }
  await cp('node_modules/'+pkg+'/LICENSE',resolve(output,'assets/build',name+'-LICENSE.txt'));
}
await save('assets/build/fonts.css',fontCss.join(''));

const products = publicCatalogProducts(SEED_PRODUCTS,SEED_CATEGORIES).filter(p=>/^[a-z0-9-]+$/i.test(p.sku));
const ids = Object.fromEntries(products.map(p=>[p.id,p.sku]));
const languagePaths = (lang,path) => '/'+lang+(path==='/'?'/':path);
const absolute = path => new URL(path,SITE_URL).href;
const descriptions = {
  '/':['Waterproof vinyl stickers, bookmarks and custom printing from STICKIFY 21 in Egypt.','استيكرات فينيل مقاومة للماء وفواصل كتب وطباعة مخصصة من STICKIFY 21 في مصر.'],
  '/catalog':['Browse vinyl sticker designs, bookmarks, sizes, finishes and prices.','تصفح تصميمات استيكرات الفينيل وفواصل الكتب والمقاسات والتشطيبات والأسعار.'],
  '/bundle':['Choose designs and finishes for a five- or ten-sticker bundle.','اختر التصميمات والتشطيبات لباقة من خمسة أو عشرة استيكرات.'],
  '/custom-print':['Request a quote for printing your artwork with STICKIFY 21.','اطلب عرض سعر لطباعة تصميمك مع STICKIFY 21.'],
  '/track':['Check your STICKIFY 21 order using your order number and mobile number.','تابع طلبك من STICKIFY 21 باستخدام رقم الطلب ورقم الموبايل.'],
  '/contact':['Contact STICKIFY 21 for help with products, orders, shipping or printing.','تواصل مع STICKIFY 21 للمساعدة في المنتجات والطلبات والشحن والطباعة.'],
  '/gallery':['See customer photos published by STICKIFY 21.','شاهد صور العملاء المنشورة لدى STICKIFY 21.'],
  '/size-guide':['Compare the dimensions of stickers and bookmarks before ordering.','قارن مقاسات الاستيكرات وفواصل الكتب قبل الطلب.'],
  '/preview':['Preview sticker placement and size on everyday objects.','عاين مكان الاستيكر وحجمه على الأشياء التي تستخدمها يوميًا.'],
  '/shipping':['Read about store delivery and how to check the current shipping rate.','اقرأ عن التوصيل وكيفية معرفة سعر الشحن الحالي.'],
  '/faq':['Find answers about sticker sizes, payments, shipping and order tracking.','اعثر على إجابات عن مقاسات الاستيكرات والدفع والشحن وتتبع الطلب.'],
  '/about':['Get to know the Egyptian sticker and bookmark brand STICKIFY 21.','تعرّف على STICKIFY 21، علامة مصرية للاستـيكرات وفواصل الكتب.'],
  '/policies':['Browse STICKIFY 21 store policies and contacts for policy questions.','تصفح سياسات متجر STICKIFY 21 وطرق التواصل للاستفسار عنها.'],
  '/policies/returns':['Find the returns and exchanges policy and how to contact the store.','تعرّف على صفحة سياسة الاسترجاع والاستبدال وطرق التواصل مع المتجر.'],
};
const titleKeys = {
  '/':'pageTitle','/catalog':'navCatalog','/bundle':'navBundleShort','/custom-print':'studioPrintTitle',
  '/track':'navTrack','/contact':'publicCopyContactTitle','/gallery':'publicGallery','/size-guide':'studioGuideTitle',
  '/preview':'studioPreviewTitle','/shipping':'footerShippingRates','/faq':'publicFaq','/about':'footerAboutStory',
  '/policies':'publicPolicies','/policies/returns':'publicReturnsLink','/cart':'buyCart','/checkout':'buyCheckout',
  '/confirmation':'buyConfirmationTitle','/recently-viewed':'recentlyViewedTitle',
};
const fullRoutes = [...Object.keys(titleKeys),...POLICY_KEYS.filter(k=>k!=='returns').map(k=>'/policies/'+k)];
const unlisted = new Set(['/cart','/checkout','/confirmation','/recently-viewed']);
const sitemap = [];
const schema = (type, props) => ({'@context':'https://schema.org','@type':type,...props});
const json = value => JSON.stringify(value).replace(/</g,'\\u003c');
const meta = (key,value,attr='name') => '<meta '+attr+'="'+key+'" content="'+h(value)+'">';
const link = (rel,href,attrs='') => '<link rel="'+rel+'" href="'+h(href)+'" '+attrs+'>';
const markup = (id,value) => '<div id="'+id+'">'+value+'</div>';
const replaceEmpty = (source,id,value) => source.replace(new RegExp('(<([a-z0-9]+)\\b[^>]*\\bid="'+id+'"[^>]*>)(</\\2>)'),'$1'+value.replace(/\$/g,'$$$$')+'$3');
const labelCollection = ({key,category}) => t(key) || (category?.nameEn || category?.nameAr || '');
const prefix = (path,lang) => base.slice(0,-1)+languagePaths(lang,path);
const routeHref = (hash,lang) => {
  if (hash==='#categories-section') return prefix('/',lang)+hash;
  if (!hash.startsWith('#/')) return hash;
  const track=/^#\/track\/([^/]+)$/.exec(hash);
  if (track) return prefix('/track?order='+track[1],lang);
  const path = hash.slice(1).replace(/^\/product\/([^?/#]+)$/,(_,id)=>'/product/'+(ids[id] || id));
  return prefix(path,lang);
};

function translate(source,lang) {
  source=source.replace(/<([a-z][\w-]*)([^<>]*\bdata-i18n="([^"]+)"[^<>]*)>[^<]*(?:<br>[^<]*)?<\/\1>/gi,
    (_,tag,attrs,key)=>'<'+tag+attrs+'>'+h(t(key,{},lang))+'</'+tag+'>');
  return source.replace(/<[a-z][\w-]*\b[^<>]*>/gi, tag=>{
    for (const [suffix,attr] of [['aria','aria-label'],['placeholder','placeholder'],['title','title']]) {
      const key=new RegExp('data-i18n-'+suffix+'="([^"]+)"').exec(tag)?.[1];
      if (key) {
        tag=tag.replace(new RegExp(' '+attr+'="[^"]*"'),'');
        tag=tag.slice(0,-1)+' '+attr+'="'+h(t(key,{},lang))+'">';
      }
    }
    return tag;
  });
}

function metadata(path,lang,product) {
  const pathUrl=languagePaths(lang,path);
  const page=product ? productName(product) : path.startsWith('/policies/') ? policyTitle(path.split('/')[2]) : t(titleKeys[path] || 'publicPolicies');
  const productKind=lang==='ar' ? (isBookmark(product || {})?'فاصل كتب':'ستيكر فينيل مقاوم للماء')
    : (isBookmark(product || {})?'Bookmark':'Waterproof Vinyl Sticker');
  const title=product ? page+' · '+productKind+' | STICKIFY 21' : path==='/' ? page : page+' | STICKIFY 21';
  const productCopy=lang==='ar'?product?.descAr:product?.descEn;
  const description=product ? ((productCopy || page)+' · '+productKind+' · STICKIFY 21').slice(0,165)
    : (descriptions[path] || descriptions['/policies'])[lang==='ar'?1:0];
  const image=absolute('/'+(socialImages[product?.sku]||socialImages.default));
  const url=absolute(pathUrl);
  const tags=[
    '<title>'+h(title)+'</title>',meta('description',description),
    link('canonical',url),...['ar-EG','en','x-default'].map(locale=>link('alternate',absolute(languagePaths(locale==='en'?'en':'ar',path)),'hreflang="'+locale+'"')),
    meta('og:type',product?'product':'website','property'),meta('og:title',title,'property'),meta('og:description',description,'property'),
    meta('og:url',url,'property'),meta('og:site_name','STICKIFY 21','property'),meta('og:locale',lang==='ar'?'ar_EG':'en_US','property'),
    meta('og:image',image,'property'),meta('og:image:width','1200','property'),meta('og:image:height','630','property'),meta('og:image:alt',page,'property'),
    meta('twitter:card','summary_large_image'),meta('twitter:title',title),meta('twitter:description',description),
    meta('twitter:image',image),meta('twitter:image:alt',page),
  ];
  const structured=path==='/' ? [
    schema('Organization',{name:'STICKIFY 21',url:absolute('/'),logo:absolute('/'+imageSource({imageKey:'logo'},128)),telephone:'+'+supportNumber().number}),
    schema('WebSite',{name:'STICKIFY 21',url:absolute('/'),inLanguage:['ar-EG','en']}),
  ] : [schema('BreadcrumbList',{itemListElement:[
    {'@type':'ListItem',position:1,name:t('navHomeFoundation'),item:absolute(languagePaths(lang,'/'))},
    {'@type':'ListItem',position:2,name:page,item:url},
  ]})];
  if(product){
    const price=startingPrice(product);
    structured.push(schema('Product',{name:page,sku:product.sku,description,image,
      ...(price!==null?{offers:{'@type':'Offer',price,priceCurrency:'EGP',url}}:{})}));
  }
  if(path==='/faq') structured.push(schema('FAQPage',{mainEntity:faqSections().flatMap(([,items])=>items.map(([name,answer])=>
    ({'@type':'Question',name,acceptedAnswer:{'@type':'Answer',text:answer}})))}));
  return tags.concat(structured.map(item=>'<script type="application/ld+json">'+json(item)+'</script>')).join('\n');
}

function pageBody(html,lang,path,product,category) {
  const trust=trustHtml(lang,supportNumber());
  html=replaceEmpty(html,'store-business-location',trust.location);
  html=replaceEmpty(html,'store-mobile-support',trust.mobile);
  if(path==='/'){
    html=replaceEmpty(html,'store-trust',trust.strip);
    html=replaceEmpty(html,'store-bundle-example',h(bundleExample()));
    html=replaceEmpty(html,'categories-cards-grid',collectionsHtml(SEED_CATEGORIES,products,labelCollection));
    const featured=FEATURED_SKUS.map(sku=>products.find(p=>p.sku===sku)).filter(Boolean);
    html=replaceEmpty(html,'featured-grid',featured.map(p=>card(p,[],null,{featured:true})).join('')).replace(/(id="featured-section"[^>]*) hidden/,'$1');
    const reviews=reviewsHtml(lang);
    if (reviews) html=replaceEmpty(html,'store-reviews',reviews).replace('id="store-reviews" class="editorial-section" hidden','id="store-reviews" class="editorial-section"');
    const gallery=galleryPhotos(SEED_SHOWCASE);
    if(gallery) html=replaceEmpty(html,'showcase-track',gallery).replace('id="showcase-section" class="editorial-section hidden"','id="showcase-section" class="editorial-section"');
    return html;
  }
  html=html.replace('id="store-home"','id="store-home" hidden');
  if(path==='/catalog'){
    const cards=filterCatalog(products,{category}).map(p=>card(p,[])).join('');
    return replaceEmpty(html,'products-grid',cards)
      .replace('id="catalog-products-area" class="store-wrap store-catalog" hidden','id="catalog-products-area" class="store-wrap store-catalog"');
  }
  const container={innerHTML:''};
  const route=publicRoute('#'+path);
  if (route) renderPublicContent(container,route,undefined,SEED_SHOWCASE,{showDeliveryRates:options.live!=='true'});
  if (path==='/custom-print') renderPrintQuote(container);
  if (product) {
    const price=startingPrice(product);
    const description=(lang==='ar' ? product.descAr : product.descEn) || '';
    container.innerHTML='<div class="public-about product-page-fallback"><div class="card-plate">'+
      artwork(product,{eager:true,sizes:'(max-width: 767px) calc(100vw - 34px), 50vw'})+
      '</div><div><h1>'+h(productName(product))+'</h1><p>'+h(description)+'</p>'+
      (price!==null?'<p>'+h(t('storePriceFrom')+' '+catalogMoney(price))+'</p>':'')+
      '<a href="#/catalog">'+h(t('navCatalog'))+'</a></div></div>';
  }
  if (!container.innerHTML) {
    const title=t(titleKeys[path] || 'storeNotFound');
    const copy=(descriptions[path] || [title,title])[lang==='ar'?1:0];
    container.innerHTML='<h1>'+h(title)+'</h1><p>'+h(copy)+'</p>';
  }
  return html.replace('<main id="main-content" tabindex="-1">','<main id="main-content" tabindex="-1">\n'+
    '<section id="prerendered-route" class="store-wrap public-page">'+container.innerHTML+'</section>');
}

const legacy = '<script src="'+base+'src/core/legacy-routes.js"></script>';
function render(path,lang,product,category='all') {
  setLanguage(lang);
  let html=template.replace(/<html[^>]+>/,'<html lang="'+lang+'" dir="'+(lang==='ar'?'rtl':'ltr')+'" data-site-base="'+base+'">')
    .replace(/<title>[\s\S]*?(?=<!-- Favicon)/, '<base href="'+base+'">\n'+metadata(path,lang,product)+'\n<meta name="theme-color" content="#FF5000">\n'+legacy+'\n  ')
    .replace(/<!-- Structured Data:[\s\S]*?(?=<!-- Google Fonts)/,'')
    .replace('<body class="storefront','<body class="font-'+lang+' storefront');
  html=html.replace(/<!-- Google Fonts:[\s\S]*?(?=<script type="module" src="src\/core\/storeFoundation)/,
    '<style>'+critical+'</style>\n'+link('stylesheet',base+stylesheet)+
    link('stylesheet',base+'assets/build/fonts.css')+(lang==='ar'?
      link('preload',base+'assets/build/ibm-plex-sans-arabic-arabic-400-normal.woff2','as="font" type="font/woff2" crossorigin'):'')+'\n');
  html=translate(pageBody(html,lang,path,product,category),lang);
  const heroSizes='(max-width: 767px) 39vw, (max-width: 1440px) 20vw, 300px';
  const heroKeys=['ANM-15','TEC-03','MEM-29'];
  const heroDescriptions=heroKeys.map(sku=>products.find(item=>item.sku===sku)).map(product=>product&&productName(product));
  if (path==='/') html=html.replace('</head>',preloadImage('hero-ANM-15',heroSizes)+'\n</head>');
  html=html.replace(/<img class="(hero-cut [^"]+)" src="assets\/editorial\/([A-Z0-9-]+)\.webp"[^>]*>/g,(_,className,sku)=>
    renderImage({key:'hero-'+sku,alt:heroDescriptions[heroKeys.indexOf(sku)],sizes:heroSizes,
      fallbackWidth:480,className,eager:path==='/' && sku==='ANM-15',priority:path==='/' && sku==='ANM-15'}));
  html=html.replace('class="hero-art" aria-hidden="true"','class="hero-art"');
  html=html.replace(/<img src="logo\.jpg" data-store-logo[^>]*>/g,tag=>renderImage({
    key:'logo',alt:'STICKIFY 21',sizes:tag.includes('width="44"')?'44px':'36px',fallbackWidth:64,
    className:tag.includes('width="44"')?'':'h-8 w-auto object-contain',attributes:'data-store-logo',
  }).replace(/width="\d+" height="\d+"/,tag.includes('width="44"')?'width="44" height="44"':'width="36" height="36"'));
  html=html.replaceAll('href="logo.jpg"','href="'+imageSource({imageKey:'logo'},64)+'"').replace('type="image/jpeg" rel="apple-touch-icon"','rel="apple-touch-icon"').replace('type="image/jpeg" href="assets/optimized/logo-','type="image/webp" href="assets/optimized/logo-');
  html=html.replace('href="#main-content"','href="'+prefix(path,lang)+'#main-content"');
  return html.replace(/<a\b[^>]*\bhref="(#\/[^"]*|#categories-section)"[^>]*>/g,(tag,hash)=>{
    const attr='href="'+h(routeHref(hash,lang))+'"';
    const active=hash==='#'+path && /data-i18n="nav/.test(tag)?' aria-current="page"':'';
    return tag.replace('href="'+hash+'"',attr+(hash.startsWith('#/')?' data-store-route="'+hash+'"'+active:''));
  });
}

async function save(path,body) {
  const file=resolve(output,path);
  await mkdir(dirname(file),{recursive:true});
  await writeFile(file,body);
}
for(const lang of ['ar','en']){
  for(const path of fullRoutes){
    const html=render(path,lang);
    await save((languagePaths(lang,path).slice(1).replace(/\/$/,''))+'/index.html',html);
    if(lang==='ar') await save(path==='/'?'index.html':path.slice(1)+'/index.html',html);
    if(!unlisted.has(path)) sitemap.push({lang,path});
  }
  for(const product of products){
    const path='/product/'+product.sku;
    const html=render(path,lang,product);
    await save(languagePaths(lang,path).slice(1)+'/index.html',html);
    if(lang==='ar') await save(path.slice(1)+'/index.html',html);
    sitemap.push({lang,path});
  }
}
const xml='<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">'+
  sitemap.map(({lang,path})=>'<url><loc>'+h(absolute(languagePaths(lang,path)))+'</loc>'+
    ['ar-EG','en','x-default'].map(locale=>'<xhtml:link rel="alternate" hreflang="'+locale+'" href="'+h(absolute(languagePaths(locale==='en'?'en':'ar',path)))+'"/>').join('')+'</url>').join('\n')+'</urlset>';
await save('sitemap.xml','<?xml version="1.0" encoding="UTF-8"?>\n'+xml+'\n');
await save('robots.txt','User-agent: *\nAllow: /\nSitemap: '+absolute('/sitemap.xml')+'\n');
await save('.nojekyll','');
await save('404.html','<!doctype html><html lang="ar" dir="rtl" data-site-base="'+base+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><script src="'+base+'src/core/legacy-routes.js"></script><title>الصفحة غير موجودة | STICKIFY 21</title><main><h1>الصفحة غير موجودة</h1><p lang="en">Page not found</p><a href="'+base+'ar/">الصفحة الرئيسية</a> · <a lang="en" href="'+base+'en/">English home</a></main></html>');
await save('src/core/product-route-ids.js','export default '+json(ids)+';\n');
const redirects=products.filter(product=>product.imageKey).map(({imageKey})=>
  '/catalog/'+imageKey+'.png /'+imageSource({imageKey},800)+' 302');
redirects.push('/logo.jpg /'+imageSource({imageKey:'logo'},128)+' 302');
await save('_redirects',redirects.join('\n')+'\n');
await save('assets/og/og-default.jpg',await readFile(socialImages.default));
await save('_headers','/assets/optimized/*\n  Cache-Control: public, max-age=31536000, immutable\n/assets/build/store-*\n  Cache-Control: public, max-age=31536000, immutable\n/*.html\n  Cache-Control: public, max-age=300\n');
console.log('Generated '+sitemap.length+' localized indexable pages in '+output);
