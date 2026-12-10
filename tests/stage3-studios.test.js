import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quoteBundle, quotePrint, intersectPayments, clampSticker } from '../src/domain/studios.js';
import { calculateCart } from '../src/domain/pricing.js';

const product = {id:'one',sku:'ONE',type:'sticker',price:35,finishes:['matte','glossy']};
const pick = {productId:'one',sizeKey:'small',finish:'matte'};
const pricing = {minWidth:1,maxWidth:20,minHeight:1,maxHeight:20,minCharge:4000,setup:500,
  paymentMethods:['instapay'],rules:[{material:'vinyl',cut:'die-cut',finish:'matte',tiers:[{min:10,unit:600,area:5},{min:50,unit:400,area:3}]}]};
const job = {width:4,height:5,material:'vinyl',cut:'die-cut',finish:'matte',quantity:10};

test('bundle validates exact counts, explicit variants and duplicates across both discount tiers',()=>{
  const five = Array.from({length:5},()=>pick);
  five[0]={...pick,sizeKey:'large',finish:'glossy'};
  assert.deepEqual(quoteBundle(five,5,[product]).totals,{base:15000,discount:3000,total:12000});
  assert.equal(quoteBundle(Array.from({length:10},()=>pick),10,[product]).totals.total,17500);
  assert.equal(quoteBundle(five.slice(1),5,[product]).ok,false);
  assert.equal(quoteBundle([...five,pick],5,[product]).ok,false);
  assert.equal(quoteBundle(five,5,[{...product,price:null}]).reason,'studioVariantUnavailable');
  assert.equal(quoteBundle(five,5,[{...product,inStock:false}]).ok,false);
  assert.equal(quoteBundle(five,5,[{...product,finishes:['matte']}]).ok,false);
  assert.equal(quoteBundle(five,5,[{...product,type:'bookmark'}]).ok,false);
});

test('custom pricing requires explicit owner configuration, validates dimensions and resolves quantity tiers',()=>{
  assert.equal(quotePrint(job,null).reason,'studioPrintUnconfigured');
  assert.equal(quotePrint({...job,quantity:9},pricing).reason,'studioQuantityError');
  assert.equal(quotePrint({...job,width:22},pricing).reason,'studioDimensionsError');
  assert.equal(quotePrint({...job,finish:'glossy'},pricing).reason,'studioPrintUnconfigured');
  assert.deepEqual(quotePrint(job,pricing),{ok:true,unit:700,setup:500,minimumAdjustment:0,total:7500});
  assert.equal(quotePrint({...job,quantity:50},pricing).unit,460);
  assert.equal(quotePrint(job,{...pricing,minCharge:10000}).minimumAdjustment,2500);
});

test('restricted payment intersection and coupon isolation for mixed carts',()=>{
  assert.deepEqual(intersectPayments(['cod','instapay','vodafone_cash'],[
    {type:'sticker'},{allowedPayments:['instapay','cod']},{allowedPayments:['instapay']}
  ]),['instapay']);
  assert.deepEqual(intersectPayments(['cod','instapay'],[{allowedPayments:['cod']},{allowedPayments:['instapay']}]),[]);
  const bundle = {type:'pack',price:100.5,quantity:1};
  const item = {type:'bookmark',price:50.5,quantity:1};
  const coupon={discountPercent:10};
  assert.equal(calculateCart({items:[bundle],coupon}).discount,0);
  assert.equal(calculateCart({items:[bundle,item],coupon}).discount,5.05);
  assert.equal(calculateCart({items:[bundle,item],coupon}).subtotal,151);
  const preview={surface:'phone',x:.6,y:.4,scale:.3,rotation:15};
  const kept=calculateCart({items:[{type:'sticker',price:25,quantity:5,preview}]});
  assert.equal(kept.groupedLines.length,1);
  assert.deepEqual(kept.groupedLines[0].preview,preview);
  assert.equal(kept.subtotal,125);
});

test('preview transformations remain inside the editable surface',()=>{
  assert.deepEqual(clampSticker({x:-1,y:2,scale:2,rotation:370}),{x:.275,y:.725,scale:.55,rotation:10});
});
