import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { LocalAdapter } from '../src/data/localAdapter.js';
import { CURRENT_SCHEMA_VERSION } from '../src/data/migrations.js';

const recordKeys=['products','orders','categories','coupons','showcase','settings','custom_requests'];
const recordKey=field=>'stickify21_'+field;
const versionKey='stickify21_schema_version';
const product={id:'owner-product',sku:'OWNER-1',category:'owner-category',name:'Previously saved',extension:{keep:true}};
const category={id:'owner-category',nameEn:'Owner category',visible:false};
const order={id:'owner-order',total:87.37,items:[{productId:product.id,name:product.name,quantity:2}],metadata:{keep:true}};

function useStorage(version,fail=()=>false){
  const rows=new Map(Object.entries({[versionKey]:version,[recordKey('products')]:JSON.stringify([product]),
    [recordKey('categories')]:JSON.stringify([category]),[recordKey('orders')]:JSON.stringify([order])}));
  globalThis.localStorage={
    getItem:key=>rows.get(key) ?? null,
    removeItem:key=>rows.delete(key),
    setItem(key,value){
      if(fail(key)) throw Error('Fixture write failure');
      rows.set(key,String(value));
    }
  };
  return rows;
}

afterEach(()=>{delete globalThis.localStorage;});

test('a current small catalog keeps its saved products and categories byte for byte',async()=>{
  const rows=useStorage(CURRENT_SCHEMA_VERSION);
  await LocalAdapter.init();
  assert.equal((await LocalAdapter.getProducts()).length,1);
  assert.equal((await LocalAdapter.getCategories()).length,1);
  assert.equal(rows.get(recordKey('products')),JSON.stringify([product]));
  assert.equal(rows.get(recordKey('categories')),JSON.stringify([category]));
});

test('an old catalog migration keeps unknown fields, exact totals, and missing prices',async()=>{
  const rows=useStorage('1.0.0');
  await LocalAdapter.init();
  const products=JSON.parse(rows.get(recordKey('products')));
  const orders=JSON.parse(rows.get(recordKey('orders')));
  assert.equal(products.length,1);
  assert.deepEqual(products[0].extension,{keep:true});
  assert.equal(orders[0].total,87.37);
  assert.equal(orders[0].lines[0].unitPrice,null);
  assert.deepEqual(orders[0].metadata,{keep:true});
  const written=Object.fromEntries(rows);
  await LocalAdapter.init();
  assert.deepEqual(Object.fromEntries(rows),written);
});

test('failed migration keeps original values and version, and refuses ambiguous live data',async()=>{
  const rows=useStorage('1.0.0',key=>key===recordKey('orders'));
  await assert.rejects(LocalAdapter.init(),/Fixture write failure/);
  assert.equal(rows.get(versionKey),'1.0.0');
  assert.equal(rows.get(recordKey('products')),JSON.stringify([product]));
  assert.equal(rows.get(recordKey('orders')),JSON.stringify([order]));
  const damaged=useStorage('1.0.0');
  damaged.set(recordKey('products'),'{');
  await assert.rejects(LocalAdapter.init());
  assert.equal(damaged.get(recordKey('products')),'{');
  const current=useStorage(CURRENT_SCHEMA_VERSION);
  current.set(recordKey('products'),'{');
  await assert.rejects(LocalAdapter.init());
  assert.equal(current.get(recordKey('products')),'{');
});

test('current backup and restore preserve small catalog, order and owner settings',async()=>{
  const rows=useStorage(CURRENT_SCHEMA_VERSION);
  rows.set(recordKey('settings'),JSON.stringify({ownerFlag:true}));
  const exported=await LocalAdapter.exportData();
  assert.deepEqual(exported.products,[product]);
  assert.deepEqual(exported.orders,[order]);
  assert.deepEqual(exported.categories,[category]);
  await LocalAdapter.importData(JSON.stringify(exported));
  await LocalAdapter.init();
  assert.deepEqual(JSON.parse(rows.get(recordKey('products'))),[product]);
  assert.equal(JSON.parse(rows.get(recordKey('settings'))).ownerFlag,true);
  assert.ok(recordKeys.every(field=>rows.has(recordKey(field))));
});
