import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LiveStoreRecords } from '../production/records.mjs';
import { getProductPriceForSize } from '../src/domain/pricing.js';
import { SEED_PRODUCTS } from '../src/data/seed.js';

const customer={name:'Sample Buyer',phone:'01001234567',destination:'cairo',city:'Cairo',address:'Sample Street 17'};
const product=SEED_PRODUCTS.find(row=>row.id==='stk-anm-15');
const total=Math.round((getProductPriceForSize(product,'medium','matte')+50)*100);
function fixture() {
  const rows=new Map();
  const storage={
    get:async key=>rows.get(key),
    put:async (key,value)=>typeof key==='string'?rows.set(key,value):Object.entries(key).forEach(([k,v])=>rows.set(k,v)),
    list:async ({prefix})=>new Map([...rows].filter(([key])=>key.startsWith(prefix))),
    transaction:async operation=>operation(storage),
  };
  const records=new LiveStoreRecords({storage});
  const shop=(path,init)=>records.fetch(new Request('https://store.test/public'+path,init));
  const owner=(path,init)=>records.fetch(new Request('https://store.test/private'+path,init));
  const json=(method,data)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const checkout=(key,payment='cod',extra={},proof)=> {
    const body=new FormData();
    body.set('order',JSON.stringify({key,customer,payment,total,items:[{productId:product.id,quantity:1,sizeKey:'medium',finish:'matte',price:0}],...extra}));
    if(proof)body.set('receipt',new Blob([proof],{type:'image/png'}),'receipt.png');
    return shop('/checkout',{method:'POST',body});
  };
  return {shop,owner,json,checkout};
}

test('production orders use owner shipping and prices, require review for transfers, and never appear in public listings',async()=>{
  const {shop,owner,json,checkout}=fixture();
  assert.equal((await checkout(crypto.randomUUID())).status,503);
  const settings={enabled:true,cod:true,shipping:{cairo:50},instapay:'stickify@instapay',vodafone:'01001234567'};
  assert.equal((await owner('/settings',json('PUT',settings))).status,200);
  assert.equal((await checkout(crypto.randomUUID(),'cod',{total:1})).status,409);
  const key=crypto.randomUUID();
  const response=await checkout(key);
  assert.equal(response.status,201);
  const order=await response.json();
  assert.equal(order.total,total/100);
  assert.equal(order.customer,undefined);
  assert.equal((await (await checkout(key)).json()).id,order.id);
  assert.equal((await shop('/orders')).status,404);
  assert.equal((await shop('/track',json('POST',{id:order.id,phone:'01234567890'}))).status,404);
  assert.equal((await shop('/track',json('POST',{id:order.id,phone:customer.phone}))).status,200);
  assert.equal((await checkout(crypto.randomUUID(),'instapay')).status,400);
  const proof=Uint8Array.of(137,80,78,71,13,10,26,10,1);
  for (const method of ['instapay','vodafone_cash']) {
    const transferred=await checkout(crypto.randomUUID(),method,{},proof);
    assert.equal(transferred.status,201);
    const transfer=await transferred.json();
    assert.equal(transfer.paymentStatus,'under_review');
    assert.equal((await shop('/receipt/'+transfer.id)).status,404);
    assert.deepEqual(new Uint8Array(await (await owner('/receipt/'+transfer.id)).arrayBuffer()),proof);
    assert.equal((await owner('/orders/'+transfer.id,json('PATCH',{status:'confirmed'}))).status,409);
    assert.equal((await owner('/orders/'+transfer.id,json('PATCH',{status:'confirmed',payment:'verified'}))).status,200);
  }
  const data=await (await owner('/orders')).json();
  assert.equal(data.orders.length,3);
  assert.ok(data.orders.every(row=>row.customer.phone===customer.phone && !row.demoCheckout));
});
