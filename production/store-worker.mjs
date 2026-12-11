import { WorkerEntrypoint } from 'cloudflare:workers';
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
    if (!['GET','HEAD'].includes(request.method)) return fail('Not found.',404);
    if (pathname==='/'||pathname==='/index.html') {
      const response=await env.ASSETS.fetch(forward(request,'/index.html'));
      if (!response.ok || request.method==='HEAD') return response;
      const output=new Response(response.body,response);
      for (const [name,value] of Object.entries(headers)) output.headers.set(name,value);
      return new HTMLRewriter()
        .on('head',{element(el){el.prepend('<meta name="stickify21-live-store" content="enabled">',{html:true});}})
        .on('[data-local-admin-link]',{element(el){el.setAttribute('href',env.STORE_ADMIN_URL);el.removeAttribute('data-local-admin-link');}})
        .on('[data-i18n=footerAdminDemo]',{element(el){el.setAttribute('data-i18n','footerLiveAdmin');el.setInnerContent('Store administration');}})
        .transform(output);
    }
    if (!/^(?:\/(?:foundation|storefront|studios|commerce|public-content)\.css|\/app\.js|\/dist\/styles\.css|\/logo\.jpg|\/(?:assets|catalog)\/[a-z0-9_./-]+\.(?:webp|png|jpg|jpeg|avif|gif|svg)|\/src\/[a-z0-9_./-]+\.js)$/i.test(pathname)) {
      return fail('Not found.',404);
    }
    return env.ASSETS.fetch(request);
  },
};
