import { CONFIG } from '../src/config/config.js';
import { SEED_CATEGORIES, SEED_COUPONS, SEED_PRODUCTS } from '../src/data/seed.js';
import { cartWarnings, checkoutQuote, matchGuestOrder, orderSnapshot, paymentOptions, safeTrackingView, validateGuest } from '../src/domain/commerce.js';
import { applyStatusTransition, isValidStatusTransition } from '../src/domain/orders.js';
import { getProductPriceForSize, publicCatalogProducts } from '../src/domain/pricing.js';
import { quoteBundle } from '../src/domain/studios.js';
import { isBookmark } from '../src/storefront/catalog.js';
import { detectMagicKind } from '../src/utils/fileValidation.js';
import { validateEgyptianPhone } from '../src/domain/validation.js';

const catalog=publicCatalogProducts(SEED_PRODUCTS,SEED_CATEGORIES);
const products=new Map(catalog.map(product=>[product.id,product]));
const provinces=new Set(CONFIG.GOVERNORATES.map(({id})=>id));
const defaultSettings={enabled:false,cod:true,shipping:{},instapay:'',vodafone:'',revision:0};
const maxReceipt=5*1024*1024;
const chunkSize=512*1024;
const orderCode=/^S21-[A-F0-9]{20}$/;
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const cache={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const json=(body,status=200)=>Response.json(body,{status,headers:cache});
const fail=(error,status=400)=>json({error},status);
const record=value=>value && typeof value==='object' && !Array.isArray(value);
const clean=(value,maximum)=>typeof value==='string'?value.trim().slice(0,maximum):'';
const itemQuantity=value=>Number.isSafeInteger(value) && value>=1 && value<=99;

const couponUsageKey=code=>'coupon-usage:'+code;
const activeCoupons=async storage=>Promise.all(SEED_COUPONS.map(async coupon=>({
  ...coupon,usageCount:(await storage.get(couponUsageKey(coupon.code)))??coupon.usageCount,
})));

function settingsForCheckout(settings) {
  return {
    acceptingOrders:settings.enabled,
    cashOnDeliveryEnabled:settings.enabled && settings.cod,
    electronicPaymentsConfigured:settings.enabled && Boolean(settings.instapay || settings.vodafone),
    paymentAccounts:settings.enabled?[
      {type:'instapay',active:Boolean(settings.instapay),handle:settings.instapay,holder:settings.instapayHolder},
      {type:'vodafone_cash',active:Boolean(settings.vodafone),number:settings.vodafone,holder:settings.vodafoneHolder},
    ]:[],
    deliveryRules:Object.fromEntries([...provinces].map(id=>[id,{
      available:settings.enabled && Object.hasOwn(settings.shipping,id),rate:settings.shipping[id]??null,freeShipping:false,
    }])),
  };
}

function parseSettings(input) {
  if (!record(input) || typeof input.enabled!=='boolean' || typeof input.cod!=='boolean' || !record(input.shipping)) return null;
  const shippingEntries=Object.entries(input.shipping);
  if (shippingEntries.some(([id,rate])=>!provinces.has(id) || typeof rate!=='number' || !Number.isFinite(rate)
    || rate<0 || rate>10000 || Math.abs(rate*100-Math.round(rate*100))>.00001)) return null;
  const instapay=clean(input.instapay,90);
  if (instapay&&!/^[a-z0-9._-]{2,75}@instapay$/i.test(instapay) && !validateEgyptianPhone(instapay).valid) return null;
  const vodafone=clean(input.vodafone,30);
  if (vodafone&&!validateEgyptianPhone(vodafone).valid) return null;
  if (input.enabled && (!shippingEntries.length || !(input.cod||instapay||vodafone))) return null;
  return {enabled:input.enabled,cod:input.cod,shipping:Object.fromEntries(shippingEntries),instapay,
    vodafone:vodafone?validateEgyptianPhone(vodafone).value:'',
    instapayHolder:clean(input.instapayHolder,100),vodafoneHolder:clean(input.vodafoneHolder,100)};
}

function reprice(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length>30) return null;
  const items=[];
  for (const row of rows) {
    if (!record(row) || !itemQuantity(row.quantity)) return null;
    if (row.type==='pack') {
      if (![5,10].includes(row.packSize) || !Array.isArray(row.items) || row.items.length!==row.packSize) return null;
      const parts=row.items.map(part=>({
        productId:part?.productId,sizeKey:part?.sizeKey,finish:part?.finish,quantity:1,
      }));
      const bundle=quoteBundle(parts,row.packSize,catalog);
      if (!bundle.ok) return null;
      items.push({type:'pack',packSize:row.packSize,nameEn:'Sticker bundle',nameAr:'باقة استيكرات',
        price:bundle.totals.total/100,rawTotal:bundle.totals.base/100,savings:bundle.totals.discount/100,
        discountRate:CONFIG.PACK_CONFIG[row.packSize].discountRate,quantity:row.quantity,items:bundle.items});
      continue;
    }
    if (row.type && !['sticker','bookmark'].includes(row.type)) return null;
    const product=products.get(row.productId);
    const price=getProductPriceForSize(product,row.sizeKey,row.finish);
    if (!product || price===null || typeof row.sizeKey!=='string' || typeof row.finish!=='string') return null;
    items.push({productId:product.id,sku:product.sku,name:product.name,nameEn:product.nameEn,nameAr:product.nameAr,
      category:product.category,type:isBookmark(product)?'bookmark':'sticker',image:product.image,
      sizeKey:row.sizeKey,finish:row.finish,quantity:row.quantity,price,previewPlaced:row.previewPlaced===true});
  }
  return items;
}

function stockCounts(items) {
  const counts=new Map();
  for (const item of items) {
    for (const part of item.type==='pack'?item.items:[item]) {
      if (Number.isFinite(products.get(part.productId)?.stockQuantity)) {
        counts.set(part.productId,(counts.get(part.productId)||0)+item.quantity);
      }
    }
  }
  return counts;
}

async function adjustStock(tx, counts, sign) {
  const changes={};
  for (const [id,count] of counts) {
    const key='stock:'+id;
    const next=(await tx.get(key)??0)+count*sign;
    if (next<0 || next>products.get(id).stockQuantity) return false;
    changes[key]=next;
  }
  if (counts.size) await tx.put(changes);
  return true;
}

async function boundedBody(request,limit) {
  if (Number(request.headers.get('Content-Length'))>limit || !request.body) return null;
  const reader=request.body.getReader();
  const parts=[];
  let size=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if (done) break;
      size+=value.byteLength;
      if (size>limit) {await reader.cancel();return null;}
      parts.push(value);
    }
  } finally {reader.releaseLock();}
  return new Blob(parts);
}

async function readJson(request) {
  const bytes=await boundedBody(request,64*1024);
  if (!bytes) return null;
  try {return JSON.parse(await bytes.text());} catch {return null;}
}

async function readReceipt(file) {
  if (!(file instanceof Blob) || file.size<8 || file.size>maxReceipt) return null;
  const bytes=new Uint8Array(await file.arrayBuffer());
  const kind=detectMagicKind(bytes.subarray(0,4096));
  if (!['jpg','png','webp'].includes(kind)) return null;
  return {kind,bytes};
}

async function createOrder(request,storage) {
  if (!request.headers.get('Content-Type')?.startsWith('multipart/form-data;')) return fail('buyCheckFields',415);
  const bytes=await boundedBody(request,maxReceipt+128*1024);
  if (!bytes) return fail('buyReceiptRequired',413);
  let form,input;
  try {
    form=await new Response(bytes,{headers:{'Content-Type':request.headers.get('Content-Type')}}).formData();
    const line=form.get('order');
    if (typeof line!=='string' || line.length>65536) return fail('buyCheckFields');
    input=JSON.parse(line);
  } catch {return fail('buyCheckFields');}
  if (!record(input) || typeof input.key!=='string' || !uuid.test(input.key) || !record(input.customer)
    || !Number.isSafeInteger(input.total)||input.total<1) return fail('buyCheckFields');
  const guest=validateGuest(input.customer);
  if (!guest.ok) return fail('buyCheckFields');
  if (!['cod','instapay','vodafone_cash'].includes(input.payment)) return fail('studioPaymentInvalid');
  const items=reprice(input.items);
  if (!items) return fail('buyCartChanged',409);
  const couponCode=clean(input.couponCode,40).toUpperCase();
  const identityData=[guest.customer,input.payment,input.total,items.map(row=>[
    row.productId,row.sizeKey,row.finish,row.quantity,row.packSize,row.items?.map(part=>[part.productId,part.sizeKey,part.finish]),
  ])];
  const placed=items.map(row=>row.previewPlaced===true);
  if (couponCode || placed.some(Boolean)) identityData.push(couponCode,placed);
  const identity=JSON.stringify(identityData);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(identity));
  const signature=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  const receipt=input.payment==='cod'?null:await readReceipt(form.get('receipt'));

  return storage.transaction(async tx=>{
    const previous=await tx.get('attempt:'+input.key);
    if (previous) {
      if (previous.signature!==signature) return fail('buyReviewChanged',409);
      return json(safeTrackingView(await tx.get('order:'+previous.id)));
    }
    const settings=settingsForCheckout(await tx.get('settings')??defaultSettings);
    if (!settings.acceptingOrders) return fail('buyLiveClosed',503);
    if (!paymentOptions(settings,items).some(method=>method.id===input.payment)) return fail('studioPaymentInvalid');
    if (input.payment!=='cod'&&!receipt) return fail('buyReceiptRequired');
    if (cartWarnings(items,catalog,settings).some(Boolean)) return fail('buyCartChanged',409);
    const coupons=couponCode?await activeCoupons(tx):[];
    const quote=checkoutQuote({items,code:couponCode,coupons,settings,destination:guest.customer.destination});
    if (quote.couponReason || quote.shippingReason || quote.total!==input.total) return fail('buyReviewChanged',409);
    if (!await adjustStock(tx,stockCounts(items),1)) return fail('buyCartChanged',409);
    const id='S21-'+crypto.randomUUID().replaceAll('-','').slice(0,20).toUpperCase();
    if (quote.couponCode) {
      const coupon=coupons.find(entry=>entry.code===quote.couponCode);
      await tx.put(couponUsageKey(coupon.code),coupon.usageCount+1);
    }
    const order=orderSnapshot({id,key:input.key,customer:guest.customer,quote,
      payment:{id:input.payment,receiptId:receipt?id:null,reference:receipt?clean(input.reference,80):''}});
    delete order.demoCheckout;
    delete order.idempotencyKey;
    if (receipt) {
      const parts=[];
      for (let offset=0;offset<receipt.bytes.length;offset+=chunkSize) parts.push('proof:'+id+':'+parts.length);
      for (const [i,part] of parts.entries()) await tx.put(part,receipt.bytes.slice(i*chunkSize,(i+1)*chunkSize));
      await tx.put('proof:'+id,{kind:receipt.kind,parts});
    }
    const listing='list:'+order.date+':'+id;
    await tx.put({['order:'+id]:order,['attempt:'+input.key]:{id,signature},[listing]:id});
    return json(safeTrackingView(order),201);
  });
}

async function recordRefund(tx,id,order,input) {
  if (order.status!=='cancelled' || !order.paymentVerified) {
    return fail('Only cancelled orders with a verified payment can have a refund recorded.',409);
  }
  const date=input?.date;
  const reference=typeof input?.reference==='string'?input.reference.trim():'';
  if (typeof date!=='string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date) || !reference || reference.length>100) {
    return fail('Enter a valid refund date and a reference of up to 100 characters.');
  }
  const day=new Date(date+'T00:00:00Z');
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Africa/Cairo'}).format(new Date());
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0,10)!==date || date>today) {
    return fail('Enter a valid refund date on or before today.');
  }
  if (order.refund) {
    return order.refund.date===date && order.refund.reference===reference
      ? json(order) : fail('A refund has already been recorded for this order.',409);
  }
  const next={...order,refund:{date,reference}};
  await tx.put('order:'+id,next);
  return json(next);
}

async function updateOrder(request,storage,id) {
  const input=await readJson(request);
  if (!record(input) || !['verified','rejected',undefined].includes(input.payment)) return fail('Invalid order update.');
  return storage.transaction(async tx=>{
    const order=await tx.get('order:'+id);
    if (!order) return fail('Order not found.',404);
    if (Object.hasOwn(input,'testOrder')) {
      if (typeof input.testOrder!=='boolean') return fail('Invalid test order flag.');
      const next={...order,testOrder:input.testOrder};
      await tx.put('order:'+id,next);
      return json(next);
    }
    if (Object.hasOwn(input,'refund')) return recordRefund(tx,id,order,input.refund);
    const status=input.status??order.status;
    if (typeof status!=='string'||!isValidStatusTransition(order.status,status)) return fail('This status change is not allowed.',409);
    const info=order.paymentDetails;
    if (input.payment && (info.verified || (order.paymentMethod==='cod' && (input.payment!=='verified'||status!=='completed')))) {
      return fail('This payment change is not allowed.',409);
    }
    const verified=input.payment==='verified'||info.verified;
    if (order.paymentMethod!=='cod' && !verified && !['pending','awaiting_confirmation','cancelled'].includes(status)) {
      return fail('Verify the actual transfer before confirming the order.',409);
    }
    const next=status===order.status?{...order}:applyStatusTransition(order,status);
    if (status==='cancelled'&&status!==order.status) await adjustStock(tx,stockCounts(order.lines),-1);
    const paymentStatus=input.payment??info.status;
    next.paymentVerified=verified;
    next.paymentDetails={...info,status:paymentStatus,verified};
    if (input.payment) next.paymentReviewedAt=new Date().toISOString();
    next.courier=typeof input.courier==='string'?clean(input.courier,80):order.courier;
    next.trackingNumber=typeof input.trackingNumber==='string'?clean(input.trackingNumber,100):order.trackingNumber;
    await tx.put('order:'+id,next);
    return json(next);
  });
}

const orderFilters=new Map([
  ['review',order=>['instapay','vodafone_cash'].includes(order.paymentMethod) && !order.paymentVerified
    && ['pending','awaiting_confirmation'].includes(order.status) && order.paymentDetails?.status==='under_review'],
  ['refund_due',order=>order.status==='cancelled' && order.paymentVerified && !order.refund],
  ['refunded',order=>order.status==='cancelled' && order.paymentVerified && Boolean(order.refund)],
]);

const validOrderCursor=before=>!before || /^list:\d{4}-\d{2}-\d{2}T[\d:.Z-]+:S21-[A-F0-9]{20}$/.test(before);
const orderMatchesVisibility=(order,visibility)=>visibility==='1' || (order.testOrder===true)===(visibility==='only');
const invalidOrderSearch='Enter a complete order number, a valid Egyptian mobile number, or its last 4 digits.';

function orderSearch(params) {
  const query=params.get('q')?.trim();
  if (!query) return {};
  if (query.length>50) return null;
  const id=query.toUpperCase();
  if (orderCode.test(id)) return {id};
  const digits=query.replace(/[٠-٩۰-۹]/g,digit=>String('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)%10));
  if (/^\d{4}$/.test(digits)) return {lastFour:digits};
  const phone=validateEgyptianPhone(query);
  return phone.valid?{phone:phone.value}:null;
}

function matchesOrderPhone(order,{phone,lastFour}) {
  const customerPhone=order.customer?.phone;
  if (phone) return customerPhone===phone;
  if (lastFour) return typeof customerPhone==='string' && customerPhone.endsWith(lastFour);
  return true;
}

function filterCounts(orders,visibility,search) {
  const counts={all:0,review:0,refund_due:0,refunded:0};
  for (const order of orders) {
    if (!order || !orderMatchesVisibility(order,visibility) || !matchesOrderPhone(order,search)) continue;
    counts.all++;
    for (const [key,matches] of orderFilters) if (matches(order)) counts[key]++;
  }
  return counts;
}

async function countOrders(storage,params) {
  const before=params.get('before')||undefined;
  if (!validOrderCursor(before)) return fail('Invalid page.');
  const visibility=params.get('include_test');
  const search=orderSearch(params);
  if (!search) return fail(invalidOrderSearch);
  if (search.id) {
    const order=await storage.get('order:'+search.id);
    return json({counts:filterCounts([order],visibility,search),before:null});
  }
  const batchSize=100;
  const rows=[...await storage.list({prefix:'list:',end:before,reverse:true,limit:batchSize+1})];
  const batch=rows.slice(0,batchSize);
  const orders=batch.length?(await storage.get(batch.map(([,id])=>'order:'+id))).values():[];
  const counts=filterCounts(orders,visibility,search);
  return json({counts,before:rows.length>batchSize?batch.at(-1)[0]:null});
}

async function listOrders(storage,params) {
  const filter=params.get('filter');
  const testVisibility=params.get('include_test');
  let before=params.get('before')||undefined;
  if (!validOrderCursor(before)) return fail('Invalid page.');
  if (filter && !orderFilters.has(filter)) return fail('Invalid order filter.');
  const matches=orderFilters.get(filter);
  const search=orderSearch(params);
  if (!search) return fail(invalidOrderSearch);
  if (search.id) {
    const order=await storage.get('order:'+search.id);
    return json({orders:order && orderMatchesVisibility(order,testVisibility) && (!matches || matches(order))?[order]:[],before:null});
  }
  const orders=[];
  const pageSize=50;
  // Cap filtered reads per request and continue from the last examined order.
  const scanPages=matches||search.phone||search.lastFour||testVisibility!=='1'?5:1;
  for (let page=0;page<scanPages;page++) {
    const rows=[...await storage.list({prefix:'list:',end:before,reverse:true,limit:pageSize+1})];
    const pageRows=rows.slice(0,pageSize);
    if (!pageRows.length) return json({orders,before:null});
    const records=await storage.get(pageRows.map(([,id])=>'order:'+id));
    for (const [index,[key,id]] of pageRows.entries()) {
      const order=records.get('order:'+id);
      if (!order || !matchesOrderPhone(order,search)) continue;
      if (orderMatchesVisibility(order,testVisibility) && (!matches || matches(order))) orders.push(order);
      if (orders.length===pageSize) return json({orders,before:index+1<rows.length?key:null});
    }
    if (rows.length<=pageSize) return json({orders,before:null});
    before=pageRows.at(-1)[0];
  }
  return json({orders,before});
}

export class LiveStoreRecords {
  constructor(ctx) { this.storage=ctx.storage; }

  async fetch(request) {
    const storage=this.storage;
    const url=new URL(request.url);
    const path=url.pathname;
    if (path==='/public/config' && request.method==='GET') {
      return json({...settingsForCheckout(await storage.get('settings')??defaultSettings),coupons:await activeCoupons(storage)});
    }
    if (path==='/public/checkout' && request.method==='POST') return createOrder(request,storage);
    if (path==='/public/track' && request.method==='POST') {
      const data=await readJson(request);
      if (!record(data)||typeof data.id!=='string'||!orderCode.test(data.id.toUpperCase())) return fail('buyTrackFailure',404);
      const order=await storage.get('order:'+data.id.toUpperCase());
      if (!order||!matchGuestOrder([order],data.id,data.phone)) return fail('buyTrackFailure',404);
      return json(safeTrackingView(order));
    }
    if (path==='/private/settings') {
      if (request.method==='GET') return json(await storage.get('settings')??defaultSettings);
      if (request.method==='PUT') {
        const input=await readJson(request);
        const settings=parseSettings(input);
        if (!settings) return fail('Enter valid shipping prices and payment details.');
        return storage.transaction(async tx=>{
          const revision=(await tx.get('settings'))?.revision??0;
          if ((input.revision??0)!==revision) return fail('Settings changed. Reload before saving.',409);
          const next={...settings,revision:revision+1};
          await tx.put('settings',next);
          return json(next);
        });
      }
    }
    if (path==='/private/orders'&&request.method==='GET') {
      return listOrders(storage,url.searchParams);
    }
    if (path==='/private/order-counts'&&request.method==='GET') return countOrders(storage,url.searchParams);
    const match=path.match(/^\/private\/(orders|receipt)\/(S21-[A-F0-9]{20})$/);
    if (match) {
      const [,kind,id]=match;
      if (kind==='orders'&&request.method==='PATCH') return updateOrder(request,storage,id);
      if (kind==='receipt'&&request.method==='GET') {
        const proof=await storage.get('proof:'+id);
        if (!proof) return fail('Receipt not found.',404);
        const parts=await Promise.all(proof.parts.map(part=>storage.get(part)));
        if (parts.some(part=>!part)) return fail('Receipt unavailable.',500);
        return new Response(new Blob(parts),{headers:{...cache,'Content-Type':'application/octet-stream',
          'Content-Disposition':'attachment; filename="'+id+'-receipt.'+proof.kind+'"'}});
      }
    }
    return fail('Not found.',404);
  }
}
