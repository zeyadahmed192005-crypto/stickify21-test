export function isDemoAssetSource(origin) {
  try {
    const url = new URL(origin);
    if (url.origin !== origin) return false;
    if (['http:', 'https:'].includes(url.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return true;
    return url.protocol === 'https:' && url.hostname.endsWith('.app.github.dev');
  } catch { return false; }
}

export function isCurrentDemoAssetSource() {
  return isDemoAssetSource(location.origin)
    && (!location.hostname.endsWith('.app.github.dev')
      || document.querySelector('meta[name="stickify21-demo-origin"]')?.content === location.origin);
}
