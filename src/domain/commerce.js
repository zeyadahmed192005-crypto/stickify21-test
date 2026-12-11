import { t } from '../i18n/index.js';
﻿import { CONFIG } from '../config/config.js';
import { validateEgyptianPhone } from './validation.js';
import { getProductPriceForSize, groupCartItemsIntoPacks, moneyToMinor as amount } from './pricing.js';
import { checkProductStock } from './inventory.js';
import { couponAllowsItem } from './coupons.js';
import { intersectPayments, PRINT_PAYMENTS, quoteBundle, quotePrint } from './studios.js';
import { finishesFor, hasCatalogPrice, isBookmark, sizesFor } from '../storefront/catalog.js';

const normalizedCode = value => String(value ?? '').trim().toUpperCase();
const listed = (values, value) => !Array.isArray(values) || !values.length || values.includes(value);
const itemType = item => isBookmark(item) ? 'bookmark' : item.type || 'sticker';

export function couponAvailability(coupon, orders = [], now = new Date()) {
  const code = normalizedCode(coupon?.code);
  const fixed = coupon?.type === 'fixed' || Number(coupon?.discountFixed) > 0;
  const value = Number(fixed ? coupon.discountFixed ?? coupon.value
    : coupon?.discountPercent ?? coupon?.discountRate ?? coupon?.value);
  const expiry = coupon?.expiryDate || coupon?.expiresAt;
  const expiryTime = typeof expiry === 'string' ? Date.parse(expiry) : NaN;
  const unavailable = (status, reason) => ({ status, reason, fixed, value });
  if (!code || !Number.isFinite(value) || value <= 0 || (!fixed && value > 100)
    || (expiry && !Number.isFinite(expiryTime))) return unavailable('invalid','buyCouponInvalid');
  if (coupon.active === false) return unavailable('unavailable','buyCouponInvalid');
  if (expiry) {
    const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
    if (expiry.length === 10 ? today > expiry : now.getTime() > expiryTime) return unavailable('expired','buyCouponExpired');
  }
  const used = orders.filter(order=>order.demoCheckout && normalizedCode(order.couponCode)===code).length
    + (Number(coupon.usageCount) || 0);
  const limit = Number(coupon.usageLimit ?? coupon.maxUses);
  if (limit > 0 && used >= limit) return unavailable('unavailable','buyCouponUsed');
  return {status:'active',reason:null,fixed,value};
}

export function checkoutQuote({items,code='',coupons=[],orders=[],settings={},destination='',now=new Date()}) {
  const {groupedLines,nudge,packSavings,missingPrice}=groupCartItemsIntoPacks(items);
  const lines=groupedLines.map(item=>{
    const unitPrice=amount(item.price);
    const quantity=Number.isInteger(item.quantity) && item.quantity>0?item.quantity:0;
    return {item,subtotal:unitPrice===null?null:unitPrice*quantity,discount:0};
  });
  const subtotal=missingPrice?null:lines.reduce((sum,line)=>sum+line.subtotal,0);
  const couponCode=normalizedCode(code);
  const coupon=couponCode ? coupons.find(value=>normalizedCode(value.code)===couponCode) : null;
  let couponReason=null;
  let discount=0;
  if (couponCode) {
    const eligible=lines.filter(({item,subtotal})=>subtotal>0 && couponAllowsItem(coupon,item)
      && listed(coupon?.validProductIds,item.productId) && listed(coupon?.validItemTypes,itemType(item)));
    const eligibleTotal=eligible.reduce((sum,line)=>sum+line.subtotal,0);
    const {reason,fixed,value}=couponAvailability(coupon,orders,now);
    if (reason) couponReason=reason;
    else if (!eligibleTotal) couponReason='buyCouponIneligible';
    else if (eligibleTotal<(amount(coupon.minOrder??coupon.minSubtotal)??0)) couponReason='buyCouponMinimum';
    else {
      discount=Math.min(eligibleTotal,amount(coupon.maxDiscount)??Infinity,fixed?Math.round(value*100):Math.round(eligibleTotal*value/100));
      let remaining=discount;
      let remainingValue=eligibleTotal;
      for (const line of eligible) {
        line.discount=Math.floor(remaining*line.subtotal/remainingValue);
        remaining-=line.discount;
        remainingValue-=line.subtotal;
      }
    }
  }
  const qualifying=lines.reduce((sum,line)=>sum+(line.item.freeShippingEligible===false?0:line.subtotal-line.discount),0);
  const threshold=amount(settings.freeShippingThreshold)??20000;
  const governorate=CONFIG.GOVERNORATES.find(g=>g.id===destination);
  const rule=governorate ? settings.deliveryRules?.[governorate.id] : null;
  const rate=governorate ? amount(rule && Object.hasOwn(rule,'rate') ? rule.rate : settings.shippingRates?.[governorate.nameAr]) : null;
  const shippingReason=!governorate?'buyShippingPending':rule?.available===false?'buyDeliveryUnavailable':rate===null?'buyShippingMissing':null;
  const freeShippingAllowed=rule?.freeShipping!==false;
  const freeShipping=!missingPrice && shippingReason===null && freeShippingAllowed && qualifying>threshold;
  const shipping=shippingReason===null?(freeShipping?0:rate):null;
  return {
    lines,nudge,packSavings:amount(packSavings),missingPrice,subtotal,discount,couponCode:couponReason?null:couponCode||null,couponReason,qualifying,threshold,
    remaining:Math.max(0,threshold+1-qualifying),freeShipping,freeShippingAllowed,shipping,shippingReason,
    total:shipping===null||missingPrice?null:subtotal-discount+shipping,
  };
}

export function paymentOptions(settings,items) {
  const allowed=intersectPayments(PRINT_PAYMENTS,items);
  const custom=items.some(item=>item.type==='custom_print');
  return allowed.flatMap(id=>{
    if (custom && !settings.customPricing?.paymentMethods?.includes(id)) return [];
    if (id==='cod') return settings.cashOnDeliveryEnabled===false ? [] : [{id}];
    if (settings.electronicPaymentsConfigured!==true) return [];
    const account=settings.paymentAccounts?.find(entry=>entry.type===id && entry.active===true
      && String(id==='instapay'?entry.handle??'':entry.number??'').trim());
    if (!account) return [];
    return [{id,destination:id==='instapay'?account.handle:account.number,holder:account.holder,
      instructionsAr:account.instructionsAr,instructionsEn:account.instructionsEn}];
  });
}

export function validateGuest(values) {
  const fields=Object.fromEntries(['name','phone','destination','city','address','landmark','notes']
    .map(field=>[field,String(values[field]??'').trim()]));
  const errors={};
  if (fields.name.length<3 || fields.name.length>120 || !/\p{L}/u.test(fields.name)) errors.name='buyNameRequired';
  const phone=validateEgyptianPhone(fields.phone);
  if (!phone.valid) errors.phone='buyPhoneRequired';
  const governorate=CONFIG.GOVERNORATES.find(row=>row.id===fields.destination);
  if (!governorate) errors.destination='buyGovernorateRequired';
  if (fields.city.length<2 || fields.city.length>120) errors.city='buyCityRequired';
  if (fields.address.length<5 || fields.address.length>350) errors.address='buyAddressRequired';
  if (fields.landmark.length>150) errors.landmark='buyLandmarkLimit';
  if (fields.notes.length>500) errors.notes='buyNotesLimit';
  return {ok:!Object.keys(errors).length,errors,customer:{...fields,governorate:governorate?.nameAr,phone:phone.value}};
}

export function cartWarnings(cart,products,settings) {
  const byId=new Map(products.map(product=>[product.id,product]));
  const counts=new Map();
  for (const item of cart) {
    if (item.type==='pack') {
      for (const part of item.items ?? []) {
        const id=part.productId || part.id;
        counts.set(id,(counts.get(id)||0)+(Number(item.quantity)||1)*(Number(part.quantity)||1));
      }
    } else if (item.type!=='custom_print') {
      counts.set(item.productId,(counts.get(item.productId)||0)+Number(item.quantity));
    }
  }
  return cart.map(item=>{
    if (!Number.isInteger(item.quantity) || item.quantity<1 || item.quantity>99) return {reason:'buyCartUnavailable'};
    if (item.type==='pack') {
      const target=Number(item.packSize || item.size);
      const parts=Array.isArray(item.items)?item.items.map(part=>({...part,productId:part.productId||part.id})):[];
      const quote=quoteBundle(parts,target,products);
      if (!quote.ok || parts.some(part=>!checkProductStock(byId.get(part.productId),counts.get(part.productId)).available)) return {reason:'buyCartBundleReview'};
      const {base,discount,total}=quote.totals;
      if (total!==amount(item.price) || parts.some((part,index)=>amount(part.price)!==amount(quote.items[index].price))) {
        return {reason:'buyCartPriceChanged',price:total/100,bundlePricing:{
          rawTotal:base/100,savings:discount/100,discountRate:CONFIG.PACK_CONFIG[target].discountRate,
          items:item.items.map((part,index)=>({...part,price:quote.items[index].price})),
        }};
      }
      return null;
    }
    if (item.type==='custom_print') {
      const quote=quotePrint({...item.custom,quantity:item.custom?.printQuantity},settings.customPricing);
      if (item.quantity!==1 || !item.custom?.artworkId || !quote.ok || quote.total!==amount(item.price)) return {reason:'buyCartPrintReview'};
      return null;
    }
    const product=byId.get(item.productId);
    if (!product || !hasCatalogPrice(product) || !checkProductStock(product,counts.get(item.productId)).available) return {reason:'buyCartUnavailable'};
    if (!sizesFor(product).includes(item.sizeKey) || !finishesFor(product).includes(item.finish)) return {reason:'buyCartVariantReview'};
    const expected=getProductPriceForSize(product,item.sizeKey,item.finish);
    if (expected===null) return {reason:'buyCartUnavailable'};
    return amount(expected)===amount(item.price)?null:{reason:'buyCartPriceChanged',price:expected};
  });
}

export function matchGuestOrder(orders,orderId,phone) {
  const id=normalizedCode(orderId);
  const normalized=validateEgyptianPhone(phone);
  if (!id || !normalized.valid) return null;
  return orders.find(order=>normalizedCode(order.id)===id
    && validateEgyptianPhone(order.customer?.phone).value===normalized.value) ?? null;
}

const statusNames={new:'pending',awaiting_confirmation:'pending',pending:'pending',confirmed:'confirmed',ready:'preparing',
  preparing:'preparing',shipped:'shipped',completed:'delivered',delivered:'delivered',cancelled:'cancelled'};
export function safeTrackingView(order) {
  const method=order.paymentMethod || order.paymentDetails?.method || (typeof order.payment==='object' && order.payment?.method) || 'cod';
  const status=order.payment?.status || order.paymentDetails?.status;
  const rejected=['rejected','failed'].includes(status);
  const paid=!rejected && (order.paymentVerified===true || order.payment?.verified===true || status==='paid' || status==='verified');
  const cancelledTransfer=order.status==='cancelled' && ['instapay','vodafone_cash'].includes(method);
  const paymentStatus=paid?'paid':rejected?'rejected':method==='cod'?'uncollected'
    : cancelledTransfer?'not_confirmed'
    : ['under_review','proof_received'].includes(status) || order.paymentDetails?.proofAttached?'under_review'
    : status==='pending'?'pending':'awaiting_proof';
  const refunded=order.status==='cancelled' && paid && Boolean(order.refund);
  const source=Array.isArray(order.lines)&&order.lines.length ? order.lines : order.items ?? [];
  const summary=source.map(line=>({
    name:line.nameEn||line.name, nameAr:line.nameAr||line.name, sku:line.sku,quantity:line.quantity??1,
    total:line.total??line.packPrice??(Number(line.unitPrice??line.price)||0)*(line.quantity??1),
    type:line.type,sizeKey:line.sizeKey,finish:line.finish,size:line.size,discountRate:line.discountRate,
    ...(line.type==='pack' && Array.isArray(line.items)?{items:line.items.map(part=>({
      name:part.nameEn||part.name,nameAr:part.nameAr,sku:part.sku,sizeKey:part.sizeKey,finish:part.finish,
    }))}:{}),
    ...(line.type==='custom_print' && line.custom?{custom:{
      width:line.custom.width,height:line.custom.height,printQuantity:line.custom.printQuantity,
      material:line.custom.material,cut:line.custom.cut,finish:line.custom.finish,
    }}:{}),
  }));
  return {
    id:order.id,date:order.date,status:statusNames[order.status]||'pending',paymentMethod:method,
    paymentStatus:refunded?'refunded':paymentStatus,
    ...(order.status==='cancelled'?{}:{courier:order.courier,trackingNumber:order.trackingNumber}),
    total:order.total,summary,
    subtotal:order.subtotal,discount:order.discount,shipping:order.shippingCost,
    timeline:(order.statusHistory??[]).map(entry=>({status:statusNames[entry.status]||'pending',timestamp:entry.timestamp})),
  };
}

function productSnapshot(item) {
  const nameEn=item.autoPack?t('studioPackName',{target:item.packSize},'en'):item.nameEn || item.name;
  const nameAr=item.autoPack?t('studioPackName',{target:item.packSize},'ar'):item.nameAr;
  return {
    productId:item.productId || item.id,name:nameEn || nameAr,
    nameEn,nameAr,sku:item.sku,sizeKey:item.sizeKey,finish:item.finish,
    image:item.image,quantity:item.quantity,unitPrice:item.price,category:item.category,
    ...(item.preview?{preview:{...item.preview}}:{}),
  };
}

export function orderSnapshot({id,key,customer,quote,payment,now=new Date().toISOString()}) {
  if (quote.total===null) throw new Error('Cannot save an order without a complete price.');
  const method=payment.id;
  const status=method==='cod'?'uncollected':payment.receiptId?'under_review':'awaiting_proof';
  return {
    id,idempotencyKey:key,demoCheckout:true,date:now,status:'pending',customer:{...customer},
    subtotal:quote.subtotal/100,discount:quote.discount/100,shippingCost:quote.shipping/100,total:quote.total/100,
    couponCode:quote.couponCode,paymentMethod:method,paymentVerified:false,
    payment:method,paymentDetails:{method,status,verified:false,proofAttached:Boolean(payment.receiptId),
      proofAssetId:payment.receiptId||null,reference:payment.reference||null},
    courier:null,trackingNumber:null,statusHistory:[{status:'pending',timestamp:now}],
    lines:quote.lines.map(line=>{
      const item=line.item;
      const totals={subtotal:line.subtotal/100,discount:line.discount/100,total:(line.subtotal-line.discount)/100};
      if (item.type==='pack') return {...productSnapshot(item),...totals,type:'pack',
        size:item.packSize||item.size,discountRate:item.discountRate,packPrice:totals.total,rawTotal:item.rawTotal,
        savings:item.savings,autoPack:item.autoPack,items:item.items.map(productSnapshot)};
      if (item.type==='custom_print') return {...productSnapshot(item),...totals,type:'custom_print',custom:{...item.custom}};
      return {...productSnapshot(item),...totals,type:item.type==='bookmark'?'bookmark':'single'};
    }),
    items:quote.lines.map(({item})=>({...productSnapshot(item),id:item.id,type:item.type,price:item.price,
      ...(item.items?{items:item.items.map(productSnapshot),packSize:item.packSize,discountRate:item.discountRate,
        rawTotal:item.rawTotal,savings:item.savings,autoPack:item.autoPack}:{}),
      ...(item.custom?{custom:{...item.custom}}:{})})),
  };
}
