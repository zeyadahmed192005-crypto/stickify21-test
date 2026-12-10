import test from 'node:test';
import assert from 'node:assert/strict';
import { getProductPriceForSize, publicCatalogProducts } from '../src/domain/pricing.js';
import { startingPrice } from '../src/storefront/catalog.js';
import { cartWarnings, couponAvailability } from '../src/domain/commerce.js';

const stock={id:'one',category:'tech',price:35};
const priceConfig={sticker:{'medium:matte':4500,'medium:glossy':5200},bookmark:{'standard:matte':3200},
  categories:{tech:{'medium:matte':4800}}};
const publish=(products,categories=[])=>
  publicCatalogProducts(products,categories,priceConfig);

test('the exact variant resolves from product, category, global, then the unchanged legacy item',()=>{
  const [row]=publish([{...stock,priceOverrides:{'medium:glossy':5999}}]);
  assert.equal(getProductPriceForSize(row,'medium','glossy'),59.99);
  assert.equal(getProductPriceForSize(row,'medium','matte'),48);
  assert.equal(getProductPriceForSize(row,'small','matte'),25);
  const [global]=publish([{id:'new',category:'anime',price:null}]);
  assert.equal(getProductPriceForSize(global,'medium','glossy'),52);
  assert.equal(getProductPriceForSize(global,'small','matte'),null);
  assert.equal(startingPrice(global),45);
  const [bookmark]=publish([{id:'bookmark',type:'bookmark'}]);
  assert.equal(getProductPriceForSize(bookmark,'standard','matte'),32);
});

test('archived products and hidden categories are excluded without changing catalog records',()=>{
  const original=[stock,{id:'two',category:'anime',archived:true},{id:'three',category:'movies'}];
  assert.deepEqual(publish(original,[{id:'tech',visible:false}]).map(row=>row.id),['three']);
  assert.equal(original[0].price,35);
  assert.equal(original[1].archived,true);
});

test('the current variant price marks stale or missing cart pricing for review',()=>{
  const products=publish([{...stock,price:null}]);
  const line={productId:'one',quantity:1,type:'sticker',sizeKey:'medium',finish:'glossy',price:35};
  assert.deepEqual(cartWarnings([line,{...line,sizeKey:'small'}],products,{}),[
    {reason:'buyCartPriceChanged',price:52},{reason:'buyCartUnavailable'}
  ]);
});

test('coupon availability distinguishes expiry, usage limits and invalid discounts',()=>{
  const coupon={code:'SAVE',type:'percentage',discountPercent:15,expiryDate:'2026-12-09',usageLimit:1};
  const date=new Date('2026-12-09T12:00:00Z');
  assert.equal(couponAvailability(coupon,[],date).status,'active');
  assert.equal(couponAvailability(coupon,[{demoCheckout:true,couponCode:'save'}],date).status,'unavailable');
  assert.equal(couponAvailability({...coupon,expiryDate:'2000-01-01'},[],date).status,'expired');
  assert.equal(couponAvailability({...coupon,discountPercent:101},[],date).status,'invalid');
});
