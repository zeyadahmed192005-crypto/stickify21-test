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
    get:async key=>Array.isArray(key)?new Map(key.filter(item=>rows.has(item)).map(item=>[item,rows.get(item)])):rows.get(key),
    put:async (key,value)=>typeof key==='string'?rows.set(key,value):Object.entries(key).forEach(([k,v])=>rows.set(k,v)),
    list:async ({prefix,end,reverse,limit})=>{
      const keys=[...rows.keys()].filter(key=>key.startsWith(prefix)&&(!end||key<end)).sort();
      if (reverse) keys.reverse();
      return new Map(keys.slice(0,limit).map(key=>[key,rows.get(key)]));
    },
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
  const seed=(index,fields={})=>{
    const id='S21-'+index.toString(16).toUpperCase().padStart(20,'0');
    const date=new Date(Date.UTC(2026,11,10,0,index)).toISOString();
    rows.set('order:'+id,{id,date,status:'pending',paymentMethod:'cod',...fields});
    rows.set('list:'+date+':'+id,id);
    return id;
  };
  return {shop,owner,json,checkout,seed};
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
    const shipment={courier:'Test Courier',trackingNumber:'TEST-TRACKING'};
    for (const status of ['preparing','ready','shipped']) {
      assert.equal((await owner('/orders/'+transfer.id,json('PATCH',{status,...shipment}))).status,200);
    }
    const track=async()=> (await shop('/track',json('POST',{id:transfer.id,phone:customer.phone}))).json();
    assert.equal((await track()).trackingNumber,shipment.trackingNumber);
    assert.equal((await owner('/orders/'+transfer.id,json('PATCH',{status:'cancelled'}))).status,200);
    const cancelled=await track();
    assert.equal(cancelled.status,'cancelled');
    assert.equal(cancelled.paymentStatus,'paid');
    assert.equal(cancelled.trackingNumber,undefined);
    assert.equal(cancelled.courier,undefined);
  }
  const data=await (await owner('/orders')).json();
  assert.equal(data.orders.length,3);
  assert.ok(data.orders.every(row=>row.customer.phone===customer.phone && !row.demoCheckout));
  assert.ok(data.orders.filter(row=>row.paymentMethod!=='cod').every(row=>row.trackingNumber==='TEST-TRACKING' && row.paymentVerified));
});

test('manual refunds can only be recorded for cancelled orders with a verified payment',async()=>{
  const {shop,owner,json,checkout}=fixture();
  await owner('/settings',json('PUT',{enabled:true,cod:true,shipping:{cairo:50},instapay:'stickify@instapay'}));
  const proof=Uint8Array.of(137,80,78,71,13,10,26,10,1);
  const create=async()=> (await checkout(crypto.randomUUID(),'instapay',{},proof)).json();
  const order=await create();
  const update=(data,id=order.id)=>owner('/orders/'+id,json('PATCH',data));
  const refund={date:'2026-12-10',reference:'MANUAL-REF-EXAMPLE'};
  assert.equal((await update({refund})).status,409);
  assert.deepEqual((await (await owner('/orders?filter=review')).json()).orders.map(row=>row.id),[order.id]);
  assert.equal((await update({status:'confirmed',payment:'verified'})).status,200);
  assert.equal((await update({refund})).status,409);
  assert.equal((await update({status:'cancelled'})).status,200);
  assert.deepEqual((await (await owner('/orders?filter=refund_due')).json()).orders.map(row=>row.id),[order.id]);
  for (const fields of [{date:'2026-02-30'},{date:'2999-01-01'},{reference:'   '},{reference:'X'.repeat(101)}]) {
    assert.equal((await update({refund:{...refund,...fields}})).status,400);
  }
  const unpaid=await create();
  assert.equal((await update({status:'cancelled'},unpaid.id)).status,200);
  assert.equal((await update({refund},unpaid.id)).status,409);
  const recorded=await update({refund});
  assert.equal(recorded.status,200);
  assert.deepEqual((await recorded.json()).refund,refund);
  assert.deepEqual((await (await owner('/orders?filter=refund_due')).json()).orders,[]);
  assert.deepEqual((await (await owner('/orders?filter=refunded')).json()).orders.map(row=>row.id),[order.id]);
  assert.equal((await update({refund})).status,200);
  assert.equal((await update({refund:{...refund,reference:'DIFFERENT'}})).status,409);
  const orders=(await (await owner('/orders')).json()).orders;
  assert.deepEqual(orders.find(row=>row.id===order.id).refund,refund);
  const tracked=await (await shop('/track',json('POST',{id:order.id,phone:customer.phone}))).json();
  assert.equal(tracked.status,'cancelled');
  assert.equal(tracked.paymentStatus,'refunded');
  assert.equal(tracked.refund,undefined);
  assert.ok(!JSON.stringify(tracked).includes(refund.reference));
});

test('owner order filters use payment and refund status across pages of existing orders',async()=>{
  const {owner,shop,seed}=fixture();
  const review={paymentMethod:'instapay',paymentDetails:{status:'under_review'}};
  const reviewIds=Array.from({length:52},(_,index)=>seed(index+1,review));
  const refundDue=seed(53,{status:'cancelled',paymentMethod:'instapay',paymentVerified:true});
  const refunded=seed(54,{status:'cancelled',paymentMethod:'vodafone_cash',paymentVerified:true,
    refund:{date:'2026-12-11',reference:'QA-TRACK-REFUND'}});
  seed(55,{...review,status:'cancelled'});
  seed(56,{...review,paymentDetails:{status:'rejected'}});
  seed(57,{...review,paymentVerified:true});
  for (let index=58;index<=310;index++) seed(index);

  const list=async(filter,before)=>{
    const params=new URLSearchParams({filter});
    if (before) params.set('before',before);
    return (await owner('/orders?'+params)).json();
  };
  const initial=await list('review');
  assert.deepEqual(initial.orders,[]);
  assert.ok(initial.before);
  const first=await list('review',initial.before);
  const last=await list('review',first.before);
  assert.equal(first.orders.length,50);
  assert.deepEqual([...first.orders,...last.orders].map(order=>order.id),reviewIds.reverse());
  assert.equal(last.before,null);
  for (const [filter,id] of [['refund_due',refundDue],['refunded',refunded]]) {
    const page=await list(filter);
    const older=await list(filter,page.before);
    assert.deepEqual(older.orders.map(order=>order.id),[id]);
    assert.equal(older.before,null);
  }
  assert.equal((await owner('/orders?filter=unknown')).status,400);
  assert.equal((await shop('/orders?filter=review')).status,404);
});

test('only the owner can mark test orders, which are hidden by default in every list',async()=>{
  const {owner,shop,json,checkout,seed}=fixture();
  await owner('/settings',json('PUT',{enabled:true,cod:true,shipping:{cairo:50}}));
  const response=await checkout(crypto.randomUUID(),'cod',{testOrder:true});
  assert.equal(response.status,201);
  const realOrder=await response.json();
  const targets=[
    ['review',seed(1,{paymentMethod:'instapay',paymentDetails:{status:'under_review'}})],
    ['refund_due',seed(2,{status:'cancelled',paymentVerified:true})],
    ['refunded',seed(3,{status:'cancelled',paymentVerified:true,refund:{date:'2026-12-11',reference:'TEST'}})],
  ];
  const list=async(query='')=>(await (await owner('/orders'+query)).json()).orders;
  assert.equal((await list()).length,4);
  const mark=(id,testOrder)=>owner('/orders/'+id,json('PATCH',{testOrder}));
  for (const [filter,id] of targets) {
    assert.equal((await mark(id,'true')).status,400);
    assert.equal((await shop('/orders/'+id,json('PATCH',{testOrder:true}))).status,404);
    const marked=await (await mark(id,true)).json();
    assert.equal(marked.testOrder,true);
    assert.deepEqual(await list('?filter='+filter),[]);
    assert.deepEqual((await list('?filter='+filter+'&include_test=1')).map(row=>row.id),[id]);
  }
  assert.deepEqual((await list()).map(row=>row.id),[realOrder.id]);
  assert.equal((await list('?include_test=1')).length,4);

  const markedReal=await (await mark(realOrder.id,true)).json();
  const tracked=await (await shop('/track',json('POST',{id:realOrder.id,phone:customer.phone}))).json();
  assert.equal(tracked.status,markedReal.status);
  assert.equal(tracked.testOrder,undefined);
  assert.deepEqual(await list(),[]);
  assert.equal((await mark(realOrder.id,false)).status,200);
  assert.deepEqual((await list()).map(row=>row.id),[realOrder.id]);
});

test('the default order list can reach real orders older than a full page of hidden test orders',async()=>{
  const {owner,seed}=fixture();
  const real=seed(1);
  for (let index=2;index<=70;index++) seed(index,{testOrder:true});
  const {orders,before}=await (await owner('/orders')).json();
  assert.deepEqual(orders.map(row=>row.id),[real]);
  assert.equal(before,null);
});

test('test orders only combines with each status filter and reaches older test orders',async()=>{
  const {owner,seed}=fixture();
  const statuses=[
    ['review',{paymentMethod:'instapay',paymentDetails:{status:'under_review'}}],
    ['refund_due',{status:'cancelled',paymentVerified:true}],
    ['refunded',{status:'cancelled',paymentVerified:true,refund:{date:'2026-12-11',reference:'TEST'}}],
  ];
  const expected=new Map(statuses.map(([filter,fields],index)=>{
    seed(index+4,fields);
    return [filter,seed(index+1,{...fields,testOrder:true})];
  }));
  for (let index=7;index<=70;index++) seed(index);
  const list=async(query)=>(await (await owner('/orders?include_test=only'+query)).json()).orders.map(row=>row.id);
  assert.deepEqual(await list(''),[...expected.values()].reverse());
  for (const [filter,id] of expected) assert.deepEqual(await list('&filter='+filter),[id]);
});

test('filter counts include older orders and reflect visibility and saved labels',async()=>{
  const {owner,shop,json,seed}=fixture();
  const statuses=[{paymentMethod:'instapay',paymentDetails:{status:'under_review'}},
    {status:'cancelled',paymentVerified:true},
    {status:'cancelled',paymentVerified:true,refund:{date:'2026-12-11',reference:'TEST'}}];
  for (const [index,fields] of statuses.entries()) {
    seed(index+1,fields);
    seed(index+4,{...fields,testOrder:true});
  }
  for (let index=7;index<=275;index++) seed(index);
  const tally=async(mode)=>{
    let before;
    let pages=0;
    const counts={all:0,review:0,refund_due:0,refunded:0};
    do {
      const params=new URLSearchParams({include_test:mode});
      if (before) params.set('before',before);
      const response=await owner('/order-counts?'+params);
      assert.equal(response.status,200);
      const batch=await response.json();
      for (const key of Object.keys(counts)) counts[key]+=batch.counts[key];
      before=batch.before;
      assert.ok(++pages<=3);
    } while (before);
    assert.ok(pages>1);
    return counts;
  };
  assert.deepEqual(await tally(''),{all:272,review:1,refund_due:1,refunded:1});
  assert.deepEqual(await tally('1'),{all:275,review:2,refund_due:2,refunded:2});
  assert.deepEqual(await tally('only'),{all:3,review:1,refund_due:1,refunded:1});
  const id='S21-'+'6'.padStart(20,'0');
  assert.equal((await owner('/orders/'+id,json('PATCH',{testOrder:false}))).status,200);
  assert.deepEqual(await tally('only'),{all:2,review:1,refund_due:1,refunded:0});
  assert.equal((await shop('/order-counts')).status,404);
});

test('owner search intersects order numbers, phones, and phone suffixes with filters and counts',async()=>{
  const {owner,shop,json,seed}=fixture();
  const refunded={status:'cancelled',paymentVerified:true,refund:{date:'2026-12-11',reference:'TEST'}};
  const customer={phone:'01000000000'};
  const real=seed(1,{...refunded,customer});
  const testOrder=seed(2,{...refunded,customer,testOrder:true});
  seed(3,{customer:{phone:'01000000001'},...refunded});
  const otherPhone=seed(4,{...refunded,customer:{phone:'01234560000'}});
  const review=seed(5,{customer:{phone:'01112340000'},paymentMethod:'instapay',paymentDetails:{status:'under_review'}});
  const find=async(query,filter='',visibility='')=>{
    const params=new URLSearchParams({q:query,filter,include_test:visibility});
    const list=await (await owner('/orders?'+params)).json();
    const tally=await (await owner('/order-counts?'+params)).json();
    return {ids:list.orders.map(row=>row.id),count:tally.counts[filter||'all']};
  };
  assert.deepEqual(await find(' '+real.toLowerCase()+' ','refunded'),{ids:[real],count:1});
  assert.deepEqual(await find(testOrder,'refunded'),{ids:[],count:0});
  assert.deepEqual(await find(testOrder,'review','only'),{ids:[],count:0});
  assert.deepEqual(await find('+20 (100) 000-0000','refunded'),{ids:[real],count:1});
  assert.deepEqual(await find('٠١٠٠٠٠٠٠٠٠٠','refunded','only'),{ids:[testOrder],count:1});
  assert.deepEqual(await find('01000000000','refunded','1'),{ids:[testOrder,real],count:2});
  assert.deepEqual(await find('0000','refunded'),{ids:[otherPhone,real],count:2});
  assert.deepEqual(await find('0000','review'),{ids:[review],count:1});
  assert.deepEqual(await find(' ٠٠٠٠ ','refunded','only'),{ids:[testOrder],count:1});
  assert.deepEqual(await find('0000','refunded','1'),{ids:[otherPhone,testOrder,real],count:3});
  assert.deepEqual(await find('3456','refunded','1'),{ids:[],count:0});
  assert.equal((await owner('/orders?q=000')).status,400);
  assert.equal((await owner('/orders?q=01000')).status,400);
  assert.equal((await shop('/orders?q='+real)).status,404);
  assert.equal((await shop('/track',json('POST',{id:real,phone:'0000'}))).status,404);
});

test('live checkout prices automatic bundles and applies coupons to eligible singles only',async()=>{
  const {shop,owner,json,checkout}=fixture();
  await owner('/settings',json('PUT',{enabled:true,cod:true,shipping:{cairo:50}}));
  const medium=quantity=>({productId:product.id,quantity,sizeKey:'medium',finish:'matte'});
  const couponCode='STICKIFY10';
  const currentUse=async()=> (await (await shop('/config')).json()).coupons.find(coupon=>coupon.code===couponCode).usageCount;
  assert.equal(await currentUse(),0);
  for (const [quantity,packSize,subtotal] of [[5,5,100],[10,10,175]]) {
    const reply=await checkout(crypto.randomUUID(),'cod',{items:[medium(quantity)],total:(subtotal+50)*100});
    assert.equal(reply.status,201);
    const saved=await reply.json();
    assert.equal(saved.subtotal,subtotal);
    assert.equal(saved.shipping,50);
    assert.equal(saved.summary[0].items.length,packSize);
  }
  const belowMinimum=await checkout(crypto.randomUUID(),'cod',{items:[medium(13)],couponCode,total:29250});
  assert.equal(belowMinimum.status,409);
  assert.equal(await currentUse(),0);
  const key=crypto.randomUUID();
  const input={items:[medium(14)],couponCode,total:31500};
  const reply=await checkout(key,'cod',input);
  assert.equal(reply.status,201);
  const order=await reply.json();
  assert.equal(order.subtotal,275);
  assert.equal(order.discount,10);
  assert.equal(order.total,315);
  assert.equal(order.summary[0].total,175);
  assert.equal(order.summary[1].quantity,4);
  assert.equal(await currentUse(),1);
  const replay=await checkout(key,'cod',input);
  assert.equal(replay.status,200);
  assert.equal((await replay.json()).id,order.id);
  assert.equal(await currentUse(),1);

  const placed=await checkout(crypto.randomUUID(),'cod',{
    items:[medium(9),{...medium(1),previewPlaced:true}],total:27500,
  });
  assert.equal(placed.status,201);
  assert.deepEqual((await placed.json()).summary.map(line=>[line.type,line.quantity]),[['pack',1],['single',4],['single',1]]);
});
