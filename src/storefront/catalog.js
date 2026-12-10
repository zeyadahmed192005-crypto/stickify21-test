import { CONFIG } from '../config/config.js';
import { getProductPriceForSize } from '../domain/pricing.js';
import { checkProductStock } from '../domain/inventory.js';
import { normalizeArabic } from '../utils/arabic.js';

export const COLLECTIONS = [
  { id:'bookmarks', key:'collectionBookmarks', image:'BOK-01' },
  { id:'tech', key:'collectionProgramming', image:'TEC-03' },
  { id:'arabic', key:'collectionArabic', image:'MEM-02' },
  { id:'faculties', key:'collectionColleges', image:'STD-19' },
  { id:'anime', key:'collectionAnime', image:'ANM-15' },
  { id:'gaming', key:'collectionGaming', image:'SPT-03' },
  { id:'gym', key:'collectionGym', image:'SPT-05' },
  { id:'brand', key:'collectionBrand', image:'LOG-01' },
];

export const FEATURED_SKUS = ['ANM-15','TEC-03','BOK-01','MEM-29'];
export function storefrontCollections(categories) {
  const configured = new Map(categories.map(category=>[category.id,category]));
  const additions = categories.filter(category=>category.storefrontCollection
    && !COLLECTIONS.some(entry=>entry.id===category.id));
  return [...COLLECTIONS,...additions].map((entry,index)=>({
    ...entry, category:configured.get(entry.id), defaultOrder:index,
  })).filter(entry=>entry.category?.visible!==false && entry.category?.storefrontCollection!==false)
    .sort((a,b)=>(a.category?.storefrontOrder??100+a.defaultOrder)-(b.category?.storefrontOrder??100+b.defaultOrder));
}

export const isBookmark = product => product.type === 'bookmark' || product.category === 'bookmarks';
export const hasCatalogPrice = product => startingPrice(product) !== null;

export function categoryMatches(product, category) {
  const { sku, subCategory = '' } = product;
  const gaming = ['GAM-01','SPT-01','SPT-03'].includes(sku) || /\bgaming\b/i.test(subCategory);
  if (category === 'all') return true;
  if (category === 'bookmarks') return isBookmark(product);
  if (category === 'gaming') return gaming || product.category === category;
  if (category === 'gym') return product.category === category || ['GYM-01','SPT-05'].includes(sku)
    || /\b(gym|fitness)\b/i.test(subCategory);
  if (category === 'arabic') return product.category === category || /^ARB-/.test(sku ?? '')
    || /\barabic quotes\b/i.test(subCategory);
  return product.category === category && !(category === 'anime' && gaming);
}

export function sizesFor(product) {
  if (isBookmark(product)) return ['standard'];
  return CONFIG.STICKER_SIZES.map(size=>size.key)
    .filter(size=>!Array.isArray(product.sizes) || product.sizes.includes(size));
}

export function finishesFor(product) {
  return isBookmark(product) ? ['matte'] : ['matte','glossy']
    .filter(finish=>!Array.isArray(product.finishes) || product.finishes.includes(finish));
}

export function startingPrice(product, size, finish) {
  const sizes = sizesFor(product);
  const choices = size && size !== 'all' && !isBookmark(product) ? sizes.filter(key=>key === size) : sizes;
  const finishes = finishesFor(product).filter(key=>isBookmark(product) || !finish || finish === 'all' || key === finish);
  const prices = choices.flatMap(key=>finishes.map(value=>getProductPriceForSize(product,key,value)))
    .filter(value=>value!==null);
  return prices.length ? Math.min(...prices) : null;
}

export function filterCatalog(products, filters, favorites = []) {
  const { category='all', query='', tag='all', finish='all', size='all', availability='all', min=null, max=null, sort='featured' } = filters;
  const normalize = value => normalizeArabic(String(value ?? '')).toLowerCase();
  const search = normalize(query.trim());
  const rows = products.filter(product=>{
    if (category === 'wishlist' ? !favorites.includes(product.id) : !categoryMatches(product,category)) return false;
    if (tag !== 'all' && !product.tags?.some(value=>normalize(value) === normalize(tag))) return false;
    if (!isBookmark(product) && ((finish !== 'all' && !finishesFor(product).includes(finish))
      || (size !== 'all' && !sizesFor(product).includes(size)))) return false;
    if (isBookmark(product) && category !== 'bookmarks' && (finish !== 'all' || size !== 'all')) return false;
    const available = checkProductStock(product).available;
    if (availability !== 'all' && available !== (availability === 'available')) return false;
    const price = startingPrice(product,size,finish);
    if ((min !== null || max !== null) && (price === null || (min !== null && price < min) || (max !== null && price > max))) return false;
    if (!search) return true;
    const labels = COLLECTIONS.filter(item=>categoryMatches(product,item.id)).map(item=>item.key.replace(/^collection/,''));
    return [product.name,product.nameAr,product.nameEn,product.category,product.subCategory,product.sku,
      product.desc,product.descAr,product.descEn,...(product.tags ?? []),...labels]
      .some(value=>normalize(value).includes(search));
  });
  if (sort === 'featured') {
    const rank = sku => { const index = FEATURED_SKUS.indexOf(sku); return index === -1 ? FEATURED_SKUS.length : index; };
    return rows.sort((a,b)=>rank(a.sku)-rank(b.sku));
  }
  if (sort === 'newest') return rows.sort((a,b)=>(new Date(b.dateAdded).getTime() || 0)-(new Date(a.dateAdded).getTime() || 0));
  if (sort === 'price-low' || sort === 'price-high') return rows.sort((a,b)=>{
    const x = startingPrice(a,size,finish);
    const y = startingPrice(b,size,finish);
    if (x === null) return y === null ? 0 : 1;
    if (y === null) return -1;
    return sort === 'price-low' ? x-y : y-x;
  });
  return rows;
}

export function parseCatalogRoute(hash) {
  if (hash === '#catalog-products-area') return { category:'all', query:'' };
  const [path, search] = hash.split('?');
  if (path !== '#/catalog') return null;
  const params = new URLSearchParams(search);
  return { category: params.get('category') || 'all', query: params.get('q') || '' };
}

export function catalogHref(category='all', query='') {
  const params = new URLSearchParams();
  if (category !== 'all') params.set('category',category);
  if (query) params.set('q',query);
  return '#/catalog' + (params.size ? '?' + params : '');
}
