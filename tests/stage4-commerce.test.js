import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkoutQuote, matchGuestOrder, paymentOptions, validateGuest, orderSnapshot, safeTrackingView } from '../src/domain/commerce.js';
import { publicOrder } from '../src/storefront/commerceUi.js';
import { groupCartItemsIntoPacks } from '../src/domain/pricing.js';
import { formatOrderWhatsAppMessage } from '../src/domain/orders.js';

const settings={freeShippingThreshold:200,shippingRates:{'القاهرة':35},deliveryRules:{},electronicPaymentsConfigured:true,
  paymentAccounts:[{id:'one',type:'instapay',active:true,handle:'demo@sample'}]};
const row=(price,type='sticker',more={})=>({id:'line',productId:'product',category:'anime',nameEn:'Sample',price,type,quantity:1,...more});
const quote=(price,change={})=>checkoutQuote({items:[row(price)],destination:'cairo',settings,...change});

test('automatic packs prioritize tens, count units, and track the next tier',()=>{
  for (const [quantity,packs,left,needed] of [
    [4,[],4,1],[5,[5],0,5],[9,[5],4,1],[10,[10],0,0],[11,[10],1,4],
    [14,[10],4,1],[15,[10,5],0,5],[19,[10,5],4,1],[20,[10,10],0,0],
  ]) {
    const result=groupCartItemsIntoPacks([row(25,'sticker',{quantity})]);
    assert.deepEqual(result.groupedLines.filter(line=>line.autoPack).map(line=>line.packSize),packs);
    assert.equal(result.groupedLines.filter(line=>!line.autoPack).reduce((sum,line)=>sum+line.quantity,0),left);
    assert.equal(result.nudge.neededCount,needed);
  }
  const items=Array.from({length:10},(_,i)=>row(25+i/100,'sticker',{
    productId:'sticker-'+i,sizeKey:i%2?'small':'large',finish:i%2?'glossy':'matte',
  }));
  const grouped=groupCartItemsIntoPacks(items);
  assert.deepEqual(grouped.groupedLines[0].items.map(({productId,sizeKey,finish})=>({productId,sizeKey,finish})),
    items.map(({productId,sizeKey,finish})=>({productId,sizeKey,finish})));
  assert.equal(grouped.groupedLines[0].price,175.32);
  const five=groupCartItemsIntoPacks(items.slice(0,5)).groupedLines[0];
  assert.equal(five.price,100.08);
  assert.equal(groupCartItemsIntoPacks(items.slice(0,4)).packSavings,0);
  assert.equal(groupCartItemsIntoPacks(items.slice(0,5)).groupedLines[0].price,five.price);
});

test('automatic packs exclude other items, disallow coupon stacking, and save original prices',()=>{
  const items=[row(25,'sticker',{quantity:6,sku:'AUTO',sizeKey:'small',finish:'glossy'}),
    row(20,'bookmark'),row(30,'custom_print'),row(25,'sticker',{preview:{x:.5}}),
    row(80,'pack',{packSize:5,items:[]})];
  const coupons=[{code:'SAVE',type:'percent',value:10}];
  const result=checkoutQuote({items,code:'SAVE',coupons,settings,destination:'cairo'});
  assert.equal(result.lines.filter(line=>line.item.type==='pack').length,2);
  assert.equal(result.discount,1000);
  assert.equal(result.nudge.neededCount,4);
  const snapshot=orderSnapshot({id:'test',quote:result,payment:{id:'cod'}});
  assert.equal(snapshot.lines[0].rawTotal,125);
  assert.equal(snapshot.lines[0].savings,25);
  assert.equal(snapshot.lines[0].packPrice,100);
  assert.equal(snapshot.lines[0].items[0].unitPrice,25);
  assert.match(formatOrderWhatsAppMessage(snapshot),/AUTO.*small, glossy/);
  assert.match(publicOrder(safeTrackingView(snapshot)),/Bundle contents/);
  const missing=checkoutQuote({items:[row(null,'sticker',{quantity:5})],settings,destination:'cairo'});
  assert.equal(missing.total,null);
  assert.equal(missing.subtotal,null);
  assert.equal(missing.lines[0].subtotal,null);
  assert.equal(missing.lines.some(line=>line.item.autoPack),false);
});

test('free shipping compares the exact amount after pack and coupon discounts',()=>{
  for (const [price,shipping] of [[109.99,3500],[110,3500],[110.01,0]]) {
    const items=[row(25,'sticker',{quantity:5}),row(price,'bookmark')];
    const result=checkoutQuote({items,code:'FIX',coupons:[{code:'FIX',type:'fixed',value:10}],settings,destination:'cairo'});
    assert.equal(result.shipping,shipping);
  }
});

test('shipping is strict above 200 EGP after discount, in integer piastres',()=>{
  assert.equal(quote(199.99).shipping,3500);
  assert.equal(quote(200).remaining,1);
  assert.equal(quote(200).shipping,3500);
  assert.equal(quote(200.01).shipping,0);
  for(const [price,fee] of [[209.99,3500],[210,3500],[210.01,0]]) {
    const result=quote(price,{code:'FIX',coupons:[{code:'FIX',type:'fixed',value:10}]});
    assert.equal(result.shipping,fee);
  }
  assert.equal(quote(400,{destination:'luxor'}).shippingReason,'buyShippingMissing');
  assert.equal(quote(400,{settings:{...settings,deliveryRules:{cairo:{available:false}}}}).shippingReason,'buyDeliveryUnavailable');
  assert.equal(quote(201,{settings:{...settings,deliveryRules:{cairo:{freeShipping:false,rate:35}}}}).shipping,3500);
  assert.equal(quote(201,{settings:{...settings,deliveryRules:{cairo:{rate:null}}}}).total,null);
});

test('coupons use explicit eligible lines, local usage, expiry and fixed caps',()=>{
  const items=[row(100,'pack'),row(25,'bookmark',{productId:'b'}),row(80,'sticker',{productId:'s'})];
  const coupons=[{code:'READ',type:'fixed',value:50,validProductIds:['b'],validItemTypes:['bookmark'],usageLimit:1}];
  const run=(extra={})=>checkoutQuote({items,code:'read',destination:'cairo',settings,coupons,...extra});
  assert.equal(run().discount,2500);
  assert.equal(run().lines[0].discount,0);
  assert.equal(run({orders:[{demoCheckout:true,couponCode:'READ'}]}).couponReason,'buyCouponUsed');
  assert.equal(run({coupons:[{...coupons[0],expiryDate:'2000-01-01'}]}).couponReason,'buyCouponExpired');
  assert.equal(run({items:[items[0]]}).couponReason,'buyCouponIneligible');
  assert.equal(run({coupons:[{...coupons[0],minOrder:26}]}).couponReason,'buyCouponMinimum');
});

test('tracking requires the normalized matching phone and projects only public fields',()=>{
  const order={id:'S21-ABC',customer:{phone:'01000000001',name:'Demo',address:'Private'},date:'2026-12-08',status:'shipped',
    statusHistory:[{status:'shipped',timestamp:'2026-12-08',note:'Staff note'}],paymentMethod:'instapay',paymentVerified:false,
    paymentDetails:{status:'under_review',reference:'Private ref'},courier:'Courier',trackingNumber:'TRACK',total:40};
  assert.equal(matchGuestOrder([order],'S21-ABC',''),null);
  assert.equal(matchGuestOrder([order],'S21-ABC','01000000002'),null);
  const matched=matchGuestOrder([order],'s21-abc','+20 1000000001');
  const view=safeTrackingView(matched);
  assert.equal(view.status,'shipped');
  assert.equal(view.paymentStatus,'under_review');
  assert.equal(view.trackingNumber,'TRACK');
  assert.ok(!JSON.stringify(view).includes('Private'));
  assert.ok(!JSON.stringify(view).includes('Staff note'));
});

test('payment configuration and guest form validate without inventing transfer accounts',()=>{
  assert.deepEqual(paymentOptions({...settings,electronicPaymentsConfigured:false},[]).map(x=>x.id),['cod']);
  assert.deepEqual(paymentOptions(settings,[{allowedPayments:['instapay']}]).map(x=>x.id),['instapay']);
  assert.deepEqual(paymentOptions(settings,[{allowedPayments:['instapay']},{allowedPayments:['cod']}]),[]);
  assert.ok(validateGuest({name:'Demo Guest',phone:'00201000000001',destination:'cairo',city:'Nasr City',address:'Demo Street 123'}).ok);
  assert.equal(validateGuest({name:'Demo Guest',phone:'123',destination:'cairo',city:'',address:'Demo Street 123'}).errors.city,'buyCityRequired');
});

test('tracking explains a cancelled verified payment and distinguishes unconfirmed transfers from active reviews',()=>{
  const order={id:'S21-ABC',date:'2026-12-08',status:'cancelled',paymentMethod:'instapay',total:95,
    trackingNumber:'TEST-TRACKING',paymentDetails:{status:'verified'}};
  assert.match(publicOrder(safeTrackingView(order)),/Payment confirmed · No refund recorded/);
  assert.doesNotMatch(publicOrder(safeTrackingView(order)),/TEST-TRACKING/);
  order.refund={date:'2026-12-10',reference:'PRIVATE-REFUND-REFERENCE'};
  const refunded=publicOrder(safeTrackingView(order));
  assert.match(refunded,/>Refunded</);
  assert.doesNotMatch(refunded,/PRIVATE-REFUND-REFERENCE|TEST-TRACKING/);
  delete order.refund;
  order.paymentDetails={status:'under_review'};
  for (const method of ['instapay','vodafone_cash']) {
    const transfer={...order,paymentMethod:method};
    assert.equal(safeTrackingView(transfer).paymentStatus,'not_confirmed');
    assert.match(publicOrder(safeTrackingView(transfer)),/Payment was not confirmed/);
    assert.match(publicOrder(safeTrackingView({...transfer,status:'pending'})),/Under manual review/);
  }
  assert.equal(safeTrackingView({...order,paymentMethod:'cod'}).paymentStatus,'uncollected');
  order.status='shipped';
  order.paymentDetails={status:'verified'};
  const shipped=publicOrder(safeTrackingView(order));
  assert.match(shipped,/>Paid</);
  assert.match(shipped,/TEST-TRACKING/);
});

test('order prices and variant metadata are detached and payment is initially uncollected or under review',()=>{
  const item=row(50,'sticker',{sizeKey:'large',finish:'matte',preview:{surface:'book',scale:.3}});
  const pricing=checkoutQuote({items:[item],destination:'cairo',settings});
  const order=orderSnapshot({
    id:'S21-ABC',key:'draft',customer:{name:'Demo',phone:'01000000001',governorate:'القاهرة'},quote:pricing,
    payment:{id:'instapay',receiptId:'receipt-test',reference:'demo'},now:'2026-12-08T00:00:00Z',
  });
  item.price=2; item.preview.scale=9;
  assert.equal(order.lines[0].unitPrice,50);
  assert.equal(order.lines[0].preview.scale,.3);
  assert.equal(order.paymentDetails.status,'under_review');
  assert.equal(order.paymentVerified,false);
  assert.equal(order.total,85);
});
