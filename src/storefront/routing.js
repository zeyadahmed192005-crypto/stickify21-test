const root = () => document.documentElement.dataset.siteBase;
const routed = () => Boolean(root());

export function siteLanguage(pathname = location.pathname) {
  const path = routed() ? pathname.slice(root().length) : pathname.replace(/^\//, '');
  return /^(ar|en)(?:\/|$)/.exec(path)?.[1] || '';
}

function asRoute(url) {
  const path = url.pathname.slice(root().length).replace(/^(ar|en)(?:\/|$)/, '').replace(/\/$/, '');
  if (url.hash.startsWith('#/') || (!path && url.hash)) return url.hash;
  const order = url.searchParams.get('order');
  if (path==='track' && order) return '#/track/'+encodeURIComponent(order);
  const params = new URLSearchParams(url.search);
  params.delete('lang');
  return '#/' + path + (params.size ? '?'+params : '');
}

export function currentRoute() {
  return routed() ? asRoute(new URL(location.href)) : location.hash;
}

export function routeHref(hash, lang = siteLanguage() || document.documentElement.lang) {
  if (!routed()) return hash;
  hash ||= '#/';
  const base = root() + (lang === 'en' ? 'en' : 'ar');
  const tracking=/^#\/track\/([^/]+)$/.exec(hash);
  if (tracking) return base+'/track?order='+tracking[1];
  return hash.startsWith('#/') ? base + hash.slice(1) : base + '/' + hash;
}

export function goToRoute(hash, {replace=false}={}) {
  if (!routed()) { location.hash = hash; return; }
  const oldURL = location.href;
  const route = routeHref(hash);
  if (new URL(route, oldURL).href === oldURL) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', route);
  const newURL = location.href;
  dispatchEvent(new HashChangeEvent('store-route-change', {oldURL, newURL}));
}

export function routeFromUrl(url) {
  return routed() ? asRoute(new URL(url)) : new URL(url).hash;
}

export function listenForRoutes(handle) {
  if (!routed()) { addEventListener('hashchange', handle); return; }
  let previous = location.href;
  const notify = event => {
    const oldURL = event.oldURL || previous;
    previous = location.href;
    handle({oldURL});
  };
  addEventListener('store-route-change', notify);
  addEventListener('popstate', notify);
  addEventListener('hashchange', notify);

  const updateLinks = () => {
    document.querySelectorAll('a[href^="#/"]').forEach(link => {
      const hash = link.getAttribute('href');
      link.dataset.storeRoute = hash;
      link.href = routeHref(hash);
    });
    const current = currentRoute().split('?')[0].replace(/^#(?!\/).*$/,'#/');
    document.querySelectorAll('nav a[data-store-route]').forEach(link => {
      if (link.dataset.storeRoute === current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  };
  document.addEventListener('click', event => {
    const link = event.target.closest('a[data-store-route]');
    if (!link || link.dataset.storeRoute.startsWith('#/product/') || event.defaultPrevented || event.button !== 0 || event.ctrlKey ||
        event.metaKey || event.shiftKey || event.altKey || link.target) return;
    event.preventDefault();
    goToRoute(link.dataset.storeRoute);
  });
  const observer = new MutationObserver(updateLinks);
  observer.observe(document.body, {childList:true, subtree:true});
  addEventListener('store-route-change', updateLinks);
  addEventListener('popstate', updateLinks);
  updateLinks();
}
