import { test, expect } from '@playwright/test';

const line={id:'qa-line',productId:'stk-anm-15',sku:'ANM-15',type:'sticker',category:'anime',
  name:'QA dinosaur',nameEn:'QA dinosaur',price:25,sizeKey:'small',finish:'matte',quantity:1};
const proof={name:'demo-receipt.png',mimeType:'image/png',
  buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAMgAAABkCAYAAADDhn8LAAABHUlEQVR4nO3VMRHAMBDEwHcQhj8Zh4AjE9gtr9fc2u/sAY6e8wwIBC48CASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCMy/D7tFAxZCpG96AAAAAElFTkSuQmCC','base64')};

async function seed(page,changes={},settings={}) {
  await page.goto('/');
  await page.locator('#featured-grid article').first().waitFor();
  await page.evaluate(({item,settings})=>{
    localStorage.setItem('stickify21_cart',JSON.stringify([item]));
    localStorage.setItem('stickify21_settings',JSON.stringify({...JSON.parse(localStorage.getItem('stickify21_settings')||'{}'),...settings}));
  },{item:{...line,...changes},settings});
  await page.reload();
}
const orders=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('stickify21_orders')||'[]'));
const savedCart=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('stickify21_cart')||'[]'));
async function delivery(page) {
  await page.locator('#buy-name').fill('Demo Guest');
  await page.locator('#buy-phone').fill('+20 1000000001');
  await page.locator('#buy-destination').selectOption('cairo');
  await page.locator('#buy-city').fill('Demo City');
  await page.locator('#buy-address').fill('42 Private Demo Lane');
}

test('cart persists and free shipping starts one piastre above the threshold',async({page})=>{
  await seed(page,{quantity:8,preview:{surface:'laptop',x:.5,y:.5}});
  await page.goto('/#/cart');
  await page.locator('#cart-destination').selectOption('cairo');
  await expect(page.locator('.buy-summary')).toContainText('EGP 0.01');
  await expect(page.locator('.buy-summary')).toContainText('EGP 235');
  await page.getByRole('button',{name:'Increase quantity'}).click();
  await expect(page.locator('.buy-summary')).toContainText('Free shipping');
  await expect(page.locator('.buy-summary')).toContainText('EGP 225');
  await page.reload();
  await expect(page.locator('.buy-quantity output')).toHaveText('9');
});

test('guest COD checkout validates, saves once, and tracks only with matching phone',async({page})=>{
  await seed(page);
  await page.goto('/#/checkout');
  await expect(page.locator('#pay-cod')).toBeChecked();
  await expect(page.locator('#pay-instapay')).toBeDisabled();
  await page.locator('#checkout-submit-btn').click();
  await expect(page.locator('#buy-error-phone')).toContainText('valid Egyptian mobile');
  await delivery(page);
  await expect(page.locator('#buy-checkout-summary')).toContainText('EGP 60');
  await page.locator('#guest-checkout').evaluate(form=>{form.requestSubmit();form.requestSubmit();});
  await expect(page.locator('#order-confirmation-modal h1')).toHaveText('Demo order received');
  expect(await savedCart(page)).toEqual([]);
  const [order]=await orders(page);
  expect(await orders(page)).toHaveLength(1);
  expect(order).toMatchObject({total:60,subtotal:25,shippingCost:35,status:'pending',customer:{phone:'01000000001'},
    paymentMethod:'cod',paymentVerified:false,paymentDetails:{status:'uncollected'}});
  await expect(page.locator('#order-confirmation-modal')).toContainText(order.id);
  await page.reload();
  await expect(page.locator('#order-confirmation-modal')).toContainText(order.id);
  await page.getByRole('link',{name:'Track order',exact:true}).click();
  await expect(page.locator('#buy-tracking-id')).toHaveValue(order.id);
  await expect(page.locator('#buy-track-result')).toBeEmpty();
  await page.locator('#buy-tracking-phone').fill('01000000002');
  await page.getByRole('button',{name:'Track order',exact:true}).click();
  await expect(page.locator('#buy-track-error')).toContainText('No order matches');
  await expect(page.locator('#buy-track-result')).toBeEmpty();
  await page.locator('#buy-tracking-phone').fill('00201000000001');
  await page.getByRole('button',{name:'Track order',exact:true}).click();
  await expect(page.locator('#buy-track-result')).toContainText('Uncollected on delivery');
  await expect(page.locator('#buy-track-result')).not.toContainText('Private Demo Lane');
  await expect(page.locator('#buy-track-result')).not.toContainText('01000000001');
});

test('configured electronic transfer needs a valid receipt and remains under manual review',async({page})=>{
  await seed(page,{}, {electronicPaymentsConfigured:true,paymentAccounts:[{type:'instapay',active:true,handle:'demo-receipt@sample',instructionsEn:'Synthetic quote only.'}]});
  await page.goto('/#/checkout');
  await delivery(page);
  await page.locator('#pay-instapay').check();
  await expect(page.locator('#buy-transfer')).toContainText('demo-receipt@sample');
  await expect(page.locator('#buy-transfer')).toContainText('EGP 60');
  await page.locator('#checkout-submit-btn').click();
  await expect(page.locator('#buy-error-receipt')).toContainText('Attach a valid transfer receipt');
  await page.locator('#checkout-receipt').setInputFiles({name:'broken.png',mimeType:'image/png',buffer:Buffer.from('not an image')});
  await expect(page.locator('#buy-error-receipt')).toContainText(/invalid|unsupported|valid image/i);
  await page.locator('#checkout-receipt').setInputFiles(proof);
  await expect(page.locator('#buy-receipt-preview img')).toBeVisible();
  await page.locator('#buy-reference').fill('DEMO-REFERENCE');
  await page.locator('#checkout-submit-btn').click();
  await expect(page.locator('#order-confirmation-modal')).toContainText('Under manual review');
  const [order]=await orders(page);
  expect(order.paymentVerified).toBe(false);
  expect(order.paymentDetails).toMatchObject({proofAttached:true,reference:'DEMO-REFERENCE',status:'under_review'});
  const receiptSize=await page.evaluate(async asset=>{
    const {storage}=await import('/src/data/storage.js');
    return (await storage.getAssetBlob(asset)).size;
  },order.paymentDetails.proofAssetId);
  expect(receiptSize).toBe(proof.buffer.length);
  await page.goto('/admin.html');
  await page.locator('#admin-pin-input').fill('2121');
  await page.locator('#admin-login-btn').click();
  await page.locator('#tab-btn-orders').click();
  await page.locator('button[onclick^="openOrderDetailModal"]').first().click();
  const thumbnail=page.locator('#modal-payment-proof-thumb');
  await expect(thumbnail).toBeVisible();
  await expect.poll(()=>thumbnail.evaluate(img=>img.naturalWidth)).toBe(200);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#verify-payment-btn').click();
  await expect.poll(async()=> (await orders(page))[0].paymentVerified).toBe(true);
  await page.locator('#order-detail-modal button[onclick="closeOrderDetailModal()"]').click();
  const action = page.locator('.quick-next-step-btn');
  for (const status of ['confirmed', 'preparing', 'ready']) {
    if (status === 'confirmed') page.once('dialog', dialog => dialog.accept());
    await action.click();
    await expect.poll(async () => (await orders(page))[0].status).toBe(status);
  }
  await action.click();
  await page.locator('#ship-courier-select').selectOption('other');
  await page.locator('#ship-courier-custom').fill('Demo courier');
  await page.locator('#ship-tracking-input').fill('DEMO-PARCEL-21');
  await page.locator('#confirm-ship-btn').click();
  await expect.poll(async()=> (await orders(page))[0].status).toBe('shipped');
  await page.goto('/#/track/'+order.id);
  await page.locator('#buy-tracking-phone').fill('01000000001');
  await page.getByRole('button',{name:'Track order',exact:true}).click();
  const result=page.locator('#buy-track-result');
  await expect(result).toContainText('Paid');
  await expect(result).toContainText('Demo courier');
  await expect(result).toContainText('DEMO-PARCEL-21');
  await expect(result.locator('.buy-timeline')).toContainText('Shipped');
});

test('owner delivery rates and free shipping exclusions drive the cart',async({page})=>{
  await seed(page,{quantity:12});
  await page.goto('/admin.html');
  await page.locator('#admin-pin-input').fill('2121');
  await page.locator('#admin-login-btn').click();
  await page.locator('#tab-btn-settings').click();
  const form=page.locator('#delivery-owner-form');
  await expect(form.locator('fieldset')).toHaveCount(27);
  const cairo=form.locator('[data-delivery-id=cairo]');
  await cairo.locator('[data-delivery-rate]').fill('42.75');
  await cairo.locator('[data-delivery-group]').fill('Demo metro');
  await cairo.locator('[data-delivery-free]').uncheck();
  await form.getByRole('button',{name:'Save delivery settings'}).click();
  await expect(form.getByRole('status')).toHaveText('Delivery settings saved.');
  await page.goto('/#/cart');
  await page.locator('#cart-destination').selectOption('cairo');
  await expect(page.locator('#cart-destination optgroup')).toHaveAttribute('label','Demo metro');
  await expect(page.locator('.buy-summary')).toContainText('EGP 42.75');
  await expect(page.locator('.buy-summary')).toContainText('EGP 267.75');
  await page.getByRole('link',{name:'Governorate Shipping Rates'}).click();
  const policy=page.locator('#policy-modal-body');
  await expect(policy.locator('dt')).toHaveCount(27);
  await expect(policy).toContainText('EGP 42.75');
  await expect(policy).not.toContainText('business days');
});

test('undefined shipping and order-write failure keep the cart and valid address',async({page})=>{
  await seed(page,{}, {deliveryRules:{cairo:{available:true,rate:null}}});
  await page.goto('/#/checkout');
  await delivery(page);
  await page.locator('#checkout-submit-btn').click();
  await expect(page.locator('#buy-error-destination')).toContainText('Shipping is not configured');
  expect(await orders(page)).toEqual([]);
  await page.evaluate(()=>{
    const key='stickify21_settings';
    const next=JSON.parse(localStorage.getItem(key));
    next.deliveryRules.cairo.rate=35;
    localStorage.setItem(key,JSON.stringify(next));
  });
  await page.reload();
  await delivery(page);
  await page.evaluate(()=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value) {
      if(key==='stickify21_orders') throw new DOMException('Demo write failure','QuotaExceededError');
      return original.call(this,key,value);
    };
  });
  await page.locator('#checkout-submit-btn').click();
  await expect(page.locator('#buy-checkout-notice')).toContainText('Your cart is still available');
  await expect(page.locator('#buy-address')).toHaveValue('42 Private Demo Lane');
  expect(await savedCart(page)).toHaveLength(1);
  expect(await orders(page)).toEqual([]);
});

test('checkout preserves a cart variant updated at the same price in another tab',async({page})=>{
  await seed(page);
  await page.goto('/#/checkout');
  await delivery(page);
  await page.evaluate(()=>{
    const key='stickify21_cart';
    const items=JSON.parse(localStorage.getItem(key));
    items[0].finish='glossy';
    localStorage.setItem(key,JSON.stringify(items));
  });
  await page.locator('#checkout-submit-btn').click();
  await expect(page.locator('#buy-checkout-notice')).toContainText(/cart.*changed/i);
  expect((await savedCart(page))[0].finish).toBe('glossy');
  expect(await orders(page)).toEqual([]);
});
