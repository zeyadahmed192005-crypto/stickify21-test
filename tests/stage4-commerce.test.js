import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkoutQuote, matchGuestOrder, paymentOptions, validateGuest, orderSnapshot, safeTrackingView } from '../src/domain/commerce.js';

const settings={freeShippingThreshold:200,shippingRates:{'القاهرة':35},deliveryRules:{},electronicPaymentsConfigured:true,
  paymentAccounts:[{id:'one',type:'instapay',active:true,handle:'demo@sample'}]};
const row=(price,type='sticker',more={})=>({id:'line',productId:'product',category:'anime',nameEn:'Sample',price,type,quantity:1,...more});
const quote=(price,change={})=>checkoutQuote({items:[row(price)],destination:'cairo',settings,...change});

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

test('order prices and variant metadata are detached and payment is initially uncollected or under review',()=>{
  const item=row(50,'sticker',{sizeKey:'large',finish:'matte',preview:{surface:'book',scale:.3}});
  const pricing=checkoutQuote({items:[item],destination:'cairo',settings});
  const order=orderSnapshot({
    id:'S21-ABC',key:'draft',customer:{name:'Demo',phone:'01000000001',governorate:'القاهرة'},items:[item],quote:pricing,
    payment:{id:'instapay',receiptId:'receipt-test',reference:'demo'},now:'2026-12-08T00:00:00Z',
  });
  item.price=2; item.preview.scale=9;
  assert.equal(order.lines[0].unitPrice,50);
  assert.equal(order.lines[0].preview.scale,.3);
  assert.equal(order.paymentDetails.status,'under_review');
  assert.equal(order.paymentVerified,false);
  assert.equal(order.total,85);
});
