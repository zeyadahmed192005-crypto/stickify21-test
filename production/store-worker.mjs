import { WorkerEntrypoint } from 'cloudflare:workers';
import { imageSource } from '../src/storefront/images.js';
import { CONFIG } from '../src/config/config.js';
import { LiveStoreRecords } from './records.mjs';
import ownerPage from './owner.html';

export { LiveStoreRecords };
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'};
const fail=(error,status)=>Response.json({error},{status,headers});
const records=env=>env.LIVE_ORDERS.getByName('stickify21-live-orders');

function forward(request,pathname) {
  const url=new URL(request.url);
  url.pathname=pathname;
  return new Request(url,request);
}

export class StoreOwner extends WorkerEntrypoint {
  async fetch(request) {
    const {pathname}=new URL(request.url);
    if (pathname==='/store-admin' && request.method==='GET') {
      return new Response(ownerPage,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
    }
    if (!pathname.startsWith('/store-admin/api/')) return fail('Not found.',404);
    const response=await records(this.env).fetch(forward(request,'/private/'+pathname.slice('/store-admin/api/'.length)));
    if (pathname==='/store-admin/api/settings' && request.method==='GET' && response.ok) {
      return Response.json({...await response.json(),governorates:CONFIG.GOVERNORATES,transitions:CONFIG.ORDER_TRANSITIONS},{headers});
    }
    return response;
  }
}

export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    const {pathname}=url;
    if (url.origin!==env.APP_ORIGIN) return fail('Not found.',404);
    if (pathname.startsWith('/api/store/')) {
      const config=pathname==='/api/store/config' && request.method==='GET';
      const write=['/api/store/checkout','/api/store/track'].includes(pathname) && request.method==='POST';
      if (!config && !write) return fail('Not found.',404);
      if (write) {
        if (request.headers.get('Origin')!==url.origin) return fail('buySaveError',403);
        const key=pathname+':'+(request.headers.get('CF-Connecting-IP')||'local');
        if (!(await env.ORDER_RATES.limit({key})).success) return fail('buyLiveRateLimited',429);
      }
      try {return await records(env).fetch(forward(request,'/public'+pathname.slice('/api/store'.length)));}
      catch {return fail('buySaveError',503);}
    }
    if (!['GET','HEAD'].includes(request.method) || /^\/src\/(?:admin(?:\/|$)|domain\/auth\.js$|core\/designPreview\.js$)/i.test(pathname)) return fail('Not found.',404);
    const oldArtwork=/^\/catalog\/([a-z0-9-]+)\.png$/i.exec(pathname)?.[1];
    if (oldArtwork || pathname==='/logo.jpg') {
      const image=imageSource({imageKey:oldArtwork?.toUpperCase() || 'logo'},oldArtwork?800:128);
      if(image) return Response.redirect(new URL('/'+image,url),302);
    }
    const trackingLink=/^(\/(?:ar|en))?\/track\/([a-z0-9-]+)\/?$/i.exec(pathname);
    if (trackingLink) {
      const destination=new URL((trackingLink[1] || '/ar')+'/track',url);
      destination.searchParams.set('order',trackingLink[2]);
      return Response.redirect(destination,302);
    }
    const pagePath=pathname.replace(/\/$/,'');

    const documentRoute=/^(?:\/(?:ar|en))?(?:\/(?:catalog|bundle|custom-print|track|contact|gallery|size-guide|preview|shipping|faq|about|cart|checkout|confirmation|recently-viewed|policies(?:\/[a-z-]+)?|product\/[a-z0-9-]+))?$/i;
    if (documentRoute.test(pagePath) || pathname==='/index.html' || pathname==='/404.html') {
      const htmlPath=pathname.endsWith('.html')?pathname:pagePath+'/index.html';
      let response=await env.ASSETS.fetch(forward(request,htmlPath));
      if (response.status===404 && htmlPath!=='/404.html') {
        const fallback=await env.ASSETS.fetch(forward(request,'/404.html'));
        if (fallback.ok) response=new Response(fallback.body,{headers:fallback.headers,status:404});
      }
      if (request.method==='HEAD' || !response.headers.get('content-type')?.includes('text/html')) return response;
      const output=new Response(response.body,response);
      for (const [name,value] of Object.entries(headers)) output.headers.set(name,value);
      return new HTMLRewriter()
        .on('head',{element(el){el.prepend('<meta name="stickify21-live-store" content="enabled">',{html:true});}})
        .transform(output);
    }
    if (!/^(?:\/(?:robots\.txt|sitemap\.xml)|\/(?:foundation|storefront|studios|commerce|public-content)\.css|\/app\.js|\/dist\/styles\.css|\/logo\.jpg|\/(?:assets|catalog)\/[a-z0-9_./-]+\.(?:webp|png|jpg|jpeg|avif|gif|svg|woff2|css)|\/src\/[a-z0-9_./-]+\.js)$/i.test(pathname)) {
      if (/^\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\/?$/i.test(pathname)) {
        const fallback=await env.ASSETS.fetch(forward(request,'/404.html'));
        if (fallback.ok) return new Response(fallback.body,{headers:fallback.headers,status:404});
      }
      return fail('Not found.',404);
    }
    const asset=await env.ASSETS.fetch(request);
    if (!asset.ok || !pathname.startsWith('/assets/')) return asset;
    const response=new Response(asset.body,asset);
    response.headers.set('Cache-Control',(/^\/assets\/build\/store-[a-f0-9]{12}\.css$/.test(pathname)||pathname.startsWith('/assets/optimized/'))
      ? 'public, max-age=31536000, immutable' : 'public, max-age=86400');
    return response;
  },
};
