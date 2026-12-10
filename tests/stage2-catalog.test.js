import test from 'node:test';
import assert from 'node:assert/strict';
import { categoryMatches, filterCatalog, hasCatalogPrice, parseCatalogRoute } from '../src/storefront/catalog.js';

const sticker = { id:'s', nameEn:'Escape key', nameAr:'زر الهروب', sku:'TEC-03', category:'tech', price:35, finishes:['matte','glossy'], inStock:true };
const bookmark = { id:'b', nameEn:'Fantasy', sku:'BOK-01', category:'bookmarks', type:'bookmark', price:25 };
const legacy = { id:'u', nameEn:'Legacy', category:'movies', price:null, inStock:false };
const products = [sticker, bookmark, legacy];

test('supports bilingual search, price, variants and availability without hiding legacy rows from all results',()=>{
  assert.deepEqual(filterCatalog(products,{}),products);
  assert.deepEqual(filterCatalog(products,{query:'eSCaPe',finish:'glossy',size:'small',min:20,max:30,availability:'available'}),[sticker]);
  assert.deepEqual(filterCatalog(products,{query:'الهروب'}),[sticker]);
  assert.deepEqual(filterCatalog(products,{query:'Programming'}),[sticker]);
  assert.deepEqual(filterCatalog(products,{query:'prinTer'}),[]);
  assert.deepEqual(filterCatalog(products,{category:'bookmarks',finish:'glossy',size:'large'}),[bookmark]);
  assert.deepEqual(filterCatalog(products,{availability:'unavailable'}),[legacy]);
  assert.deepEqual(filterCatalog(products,{sort:'price-high'}),[sticker,bookmark,legacy]);
  assert.equal(hasCatalogPrice({price:null}),false);
});
test('public category aliases preserve access to uncategorized legacy records and give safe deep links',()=>{
  assert.ok(categoryMatches({category:'sports',sku:'SPT-03'},'gaming'));
  assert.ok(!categoryMatches({category:'sports',sku:'SPT-03'},'gym'));
  assert.ok(categoryMatches({category:'memes',subCategory:'Arabic Quotes / Memes'},'arabic'));
  assert.ok(!categoryMatches({category:'memes',subCategory:'Laptop / Memes'},'arabic'));
  assert.deepEqual(parseCatalogRoute('#/catalog?category=tech&q=Git+Push'),{category:'tech',query:'Git Push'});
  assert.deepEqual(parseCatalogRoute('#catalog-products-area'),{category:'all',query:''});
  assert.equal(parseCatalogRoute('#/track'),null);
});
