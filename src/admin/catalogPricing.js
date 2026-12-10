import { CONFIG } from '../config/config.js';
import { getProductPriceForSize, validCatalogPricing } from '../domain/pricing.js';
import { validatePrintConfig } from '../domain/studios.js';
import { escapeHtml } from '../utils/escape.js';
import { finishesFor, sizesFor } from '../storefront/catalog.js';

const variants = CONFIG.STICKER_SIZES.flatMap(size=>['matte','glossy'].map(finish=>[
  size.key+':'+finish,size.labelEn+' · '+(finish==='matte'?'Matte':'Glossy')
]));
const bookmarkVariant = ['standard:matte','Standard bookmark'];
const currency = new Intl.NumberFormat('en-EG',{style:'currency',currency:'EGP'});
const text = escapeHtml;
const input = 'w-full bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2 text-xs';
const availableVariants = product => {
  const sizes=sizesFor(product), finishes=finishesFor(product);
  return [...variants,bookmarkVariant].filter(([key])=>{
    const [size,finish]=key.split(':');
    return sizes.includes(size) && finishes.includes(finish);
  });
};

export function catalogPriceFields(values={},type='sticker') {
  const rows=type==='bookmark'?[bookmarkVariant]:variants;
  return rows.map(([key,label])=>`<label class="block text-xs font-semibold">${text(label)}
    <input class="${input}" data-catalog-price="${key}" type="number" inputmode="decimal"
      min=".01" max="1000000" step=".01" value="${Number.isSafeInteger(values?.[key])?values[key]/100:''}" placeholder="Inherit">
  </label>`).join('');
}

export function readCatalogPrices(root) {
  return Object.fromEntries([...root.querySelectorAll('[data-catalog-price]')]
    .filter(field=>field.value!=='' && field.validity.valid)
    .map(field=>[field.dataset.catalogPrice,Math.round(Number(field.value)*100)]));
}

export function productPricePreview(product,pricing) {
  const rows=availableVariants(product);
  return `<dl class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">${rows.map(([key,label])=>{
    const [size,finish]=key.split(':');
    const price=getProductPriceForSize(product,size,finish,pricing);
    return `<div class="flex gap-2 justify-between"><dt>${text(label)}</dt><dd class="font-bold">${price===null?'Price missing':currency.format(price)}</dd></div>`;
  }).join('')}</dl>`;
}

export function mountCatalogPricing(root,{settings,categories,products,save}) {
  if (!root) return;
  const draft=validCatalogPricing(settings.catalogPricing)?structuredClone(settings.catalogPricing):{};
  draft.categories ||= {};
  const options=rows=>rows.map(({value,label})=>`<option value="${text(value)}">${text(label)}</option>`).join('');
  const sample=products.filter(product=>!product.archived).slice().sort((a,b)=>String(a.sku).localeCompare(String(b.sku)));
  root.innerHTML=`
    <form class="grid gap-5" data-catalog-pricing-form>
      <div>
        <h2 class="font-bold text-base">Catalog pricing</h2>
        <p class="text-sm text-zinc-600">Product overrides take priority, followed by category prices, global prices, and the product’s existing catalog price.</p>
      </div>
      <label class="block text-xs font-semibold">Price scope
        <select data-catalog-price-scope class="${input}">
          ${options([{value:'sticker',label:'Global stickers'},{value:'bookmark',label:'Global bookmarks'},
            ...categories.map(category=>({value:'category:'+category.id,label:category.nameEn||category.nameAr}))])}
        </select>
      </label>
      <div data-catalog-price-fields class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3"></div>
      <p class="text-xs text-zinc-600">Leave a field blank to inherit the next configured price.</p>
      <p class="text-xs text-zinc-600" data-catalog-default-warning></p>
      <div class="p-4 border rounded-xl grid gap-3">
        <label class="block text-xs font-semibold">Preview a product
          <select class="${input}" data-catalog-price-sample>
            ${options(sample.map(product=>({value:product.id,label:product.sku+' · '+(product.nameEn||product.nameAr)})))}
          </select>
        </label>
        <div data-catalog-price-preview></div>
        <p class="text-xs font-semibold" data-catalog-price-warning role="status"></p>
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <button class="px-4 py-2 rounded-xl bg-zinc-900 text-white font-bold text-xs" type="submit">Save prices</button>
        <output class="text-sm" data-catalog-price-status></output>
      </div>
    </form>
    <div class="border-t mt-5 pt-4">
      <h3 class="font-bold">Custom printing prices</h3>
      <p class="text-sm text-zinc-600 mt-1">${validatePrintConfig(settings.customPricing)
        ? 'Custom printing rates are configured.' : 'Custom printing is unavailable until valid price tiers are configured.'}</p>
      <button class="underline text-sm mt-2" onclick="switchTab('settings');document.getElementById('print-owner-settings')?.scrollIntoView()">Configure custom printing</button>
    </div>`;
  const form=root.querySelector('form');
  const select=form.querySelector('[data-catalog-price-scope]');
  const samples=form.querySelector('[data-catalog-price-sample]');
  const fields=form.querySelector('[data-catalog-price-fields]');
  const status=form.querySelector('[data-catalog-price-status]');
  let scope=select.value;
  function updateDraft() {
    const prices=readCatalogPrices(fields);
    if (scope.startsWith('category:')) draft.categories[scope.slice(9)]=prices;
    else draft[scope]=prices;
  }
  function preview() {
    const chosen=sample.find(product=>product.id===samples.value);
    form.querySelector('[data-catalog-price-preview]').innerHTML=chosen?productPricePreview(chosen,draft):'Add a product to preview prices.';
    const missing=sample.filter(product=>availableVariants(product).some(([key])=>{
      const [size,finish]=key.split(':');
      return getProductPriceForSize(product,size,finish,draft)===null;
    })).length;
    form.querySelector('[data-catalog-price-warning]').textContent=missing
      ? missing+' product'+(missing===1?' has':'s have')+' variants without a price.' : 'All listed variants have a price.';
    const globalMissing=variants.filter(([key])=>!draft.sticker?.[key]).length
      + (draft.bookmark?.[bookmarkVariant[0]]?0:1);
    form.querySelector('[data-catalog-default-warning]').textContent=globalMissing
      ? `${globalMissing} global prices are blank. Existing product prices still apply where configured.` : '';
  }
  function renderScope() {
    const category=scope.startsWith('category:') ? scope.slice(9) : null;
    const values=category ? draft.categories[category] : draft[scope];
    fields.innerHTML=catalogPriceFields(values,scope==='bookmark'||category==='bookmarks'?'bookmark':'sticker');
    if (category) {
      const matching=sample.find(product=>product.category===category);
      if (matching) samples.value=matching.id;
    } else {
      const matching=sample.find(product=>(product.type==='bookmark'||product.category==='bookmarks')===(scope==='bookmark'));
      if (matching) samples.value=matching.id;
    }
    preview();
  }
  select.addEventListener('change',()=>{
    updateDraft();
    scope=select.value;
    renderScope();
  });
  fields.addEventListener('input',()=>{
    updateDraft();
    preview();
    status.textContent='';
  });
  samples.addEventListener('change',preview);
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    updateDraft();
    const button=form.querySelector('button[type=submit]');
    button.disabled=true;
    try {
      await save(draft);
      status.textContent='Prices saved.';
    } catch {
      status.textContent='Could not save prices. Try again.';
    } finally {
      button.disabled=false;
    }
  });
  renderScope();
}
