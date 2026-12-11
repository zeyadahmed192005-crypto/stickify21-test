const resolved = new Map();

function memoryStorage() {
  const items = new Map();
  return {
    get length() { return items.size; },
    key: index => [...items.keys()][index] ?? null,
    getItem: key => items.get(String(key)) ?? null,
    setItem: (key,value) => { items.set(String(key),String(value)); },
    removeItem: key => { items.delete(String(key)); },
    clear: () => items.clear(),
  };
}

function resolveStorage(kind) {
  let candidate;
  try { candidate=globalThis[kind]; } catch {}
  const cached=resolved.get(kind);
  if (cached?.candidate===candidate && cached) return cached;
  let backing=candidate;
  try {
    backing.getItem('stickify21_storage_probe');
    if (backing.length===0) {
      backing.setItem('stickify21_storage_probe','');
      backing.removeItem('stickify21_storage_probe');
    }
  } catch (error) {
    if (error?.name!=='QuotaExceededError' || !backing?.length) backing=null;
  }
  const result={candidate,backing:backing || memoryStorage(),temporary:!backing};
  resolved.set(kind,result);
  return result;
}

// Expose a stable facade while resolving the actual storage on use.
export function browserStorage(kind='localStorage') {
  const backing=()=>resolveStorage(kind).backing;
  return {
    get temporary() { return resolveStorage(kind).temporary; },
    storage:{
      get length() { return backing().length; },
      key: index => backing().key(index),
      getItem: key => backing().getItem(key),
      setItem: (key,value) => backing().setItem(key,value),
      removeItem: key => backing().removeItem(key),
      clear: () => backing().clear(),
    },
  };
}
