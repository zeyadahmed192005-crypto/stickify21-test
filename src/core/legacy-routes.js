(async () => {
  const base = document.documentElement.dataset.siteBase;
  if (!base) return;

  // The rendered language control is clickable before the storefront module loads.
  document.addEventListener('click', event => {
    if (!event.target.closest?.('#lang-toggle-btn') || typeof window.toggleStoreLanguage==='function') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const current = new URL(location.href);
    const next = document.documentElement.lang==='ar' ? 'en' : 'ar';
    const path = current.pathname.slice(base.length).replace(/^(ar|en)(?:\/|$)/,'');
    current.pathname = base+next+'/'+path;
    current.searchParams.delete('lang');
    location.assign(current.href);
  },true);
  const path = location.pathname.slice(base.length);
  const parts = /^(?:(ar|en)\/)?(.*)$/.exec(path);
  const params = new URLSearchParams(location.search);
  const requested = params.get('lang');
  const explicit = parts[1] || (/^(ar|en)$/.test(parts[2]) ? parts[2] : '');
  let saved;
  try { saved = localStorage.getItem('stickify21_lang'); } catch {}
  const lang = explicit || (requested==='en' || requested==='ar' ? requested : saved==='en'?'en':'ar');

  let route = location.hash.startsWith('#/') ? location.hash.slice(1) : '/' + parts[2];
  if (explicit && explicit === parts[2] && !location.hash.startsWith('#/')) route='/';
  const isLegacy=location.hash.startsWith('#/');
  const needsLanguage=!explicit && (requested==='ar' || requested==='en');
  if (!isLegacy && !needsLanguage && !/^\/track\/[^/]+\/?$/.test(route) &&
      !(/^\/product\/[^/]+\/?$/.test(route) && !document.querySelector('link[rel="canonical"]'))) return;
  if (!/^\/(?:[a-z0-9-]+(?:\/[a-z0-9%_.-]+)*\/?)?(?:\?[^#]*)?$/i.test(route)) return;

  const url = new URL(route,location.origin);
  if (url.origin!==location.origin) return;
  const product=/^\/product\/([^/]+)\/?$/.exec(url.pathname);
  if (product) {
    try {
      const {default:ids} = await import('./product-route-ids.js');
      const sku = ids[decodeURIComponent(product[1])];
      if (sku) url.pathname='/product/'+sku;
      else if (!isLegacy && !needsLanguage) return;
    } catch { if (!isLegacy && !needsLanguage) return; }
  }
  const track=/^\/track\/([^/]+)\/?$/.exec(url.pathname);
  if (track) {
    url.pathname='/track';
    url.searchParams.set('order',decodeURIComponent(track[1]));
  }
  params.delete('lang');
  for (const [key,value] of params) if (!url.searchParams.has(key)) url.searchParams.set(key,value);
  const target=base+lang+url.pathname+url.search+(isLegacy?'':location.hash);
  if (target!==location.pathname+location.search+location.hash) location.replace(target);
})().catch(()=>{});
