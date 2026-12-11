import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const image = {name:'sample.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAMgAAABkCAYAAADDhn8LAAABHUlEQVR4nO3VMRHAMBDEwHcQhj8Zh4AjE9gtr9fc2u/sAY6e8wwIBC48CASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCASBQBAIBIFAEAgEgUAQCMy/D7tFAxZCpG96AAAAAElFTkSuQmCC','base64')};
const cart = page => page.evaluate(()=>JSON.parse(localStorage.getItem('stickify21_cart') || '[]'));

test('Bundle keeps independent variants, rejects coupon stacking and edits one cart line',async({page})=>{
  await page.goto('/#/bundle');
  const card=page.locator('[data-bundle-product="stk-anm-15"]');
  const summary=page.locator('#studio-bundle-summary');
  await expect(summary.getByRole('button',{name:'Add bundle to cart'})).toBeDisabled();
  await card.locator('[name=size]').selectOption('large');
  await card.locator('[name=finish]').selectOption('glossy');
  await card.getByRole('button',{name:'Add sticker'}).click();
  await card.locator('[name=size]').selectOption('small');
  await card.locator('[name=finish]').selectOption('matte');
  for(let i=0;i<4;i++) await card.getByRole('button',{name:'Add sticker'}).click();
  await expect(card.getByRole('button',{name:'Add sticker'})).toBeDisabled();
  await expect(summary).toContainText('EGP 120');
  await summary.getByRole('button',{name:'Add bundle to cart'}).click();
  const original=(await cart(page))[0];
  expect(original.items).toHaveLength(5);
  expect(original.items[0]).toMatchObject({sizeKey:'large',finish:'glossy'});
  expect(original.price).toBe(120);
  await page.locator('#coupon-input').fill('STICKIFY10');
  await page.locator('#cart-modal').getByRole('button',{name:'Apply',exact:true}).click();
  await expect(page.locator('#toast-container')).toContainText('Coupons cannot be applied');
  await page.locator('#cart-modal').getByRole('button',{name:'Edit bundle'}).click();
  await summary.locator('[name=rowSize]').first().selectOption('medium');
  await summary.getByRole('button',{name:'Save bundle changes'}).click();
  const saved=await cart(page);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({id:original.id,price:108});
});

test('10-unit bundle preserves drafts and confirms narrowing a selection with six units',async({page})=>{
  await page.goto('/#/bundle');
  const card=page.locator('[data-bundle-product="stk-anm-15"]');
  const summary=page.locator('#studio-bundle-summary');
  await summary.locator('[name=bundleTarget]').selectOption('10');
  await card.locator('[name=size]').selectOption('small');
  await card.locator('[name=finish]').selectOption('matte');
  for(let i=0;i<6;i++) await card.getByRole('button',{name:'Add sticker'}).click();
  page.once('dialog',d=>d.dismiss());
  await summary.locator('[name=bundleTarget]').selectOption('5');
  await expect(summary).toContainText('6 of 10 stickers selected');
  for(let i=0;i<4;i++) await card.getByRole('button',{name:'Add sticker'}).click();
  await expect(summary).toContainText('EGP 175');
  await summary.getByRole('button',{name:'Add bundle to cart'}).click();
  expect((await cart(page))[0]).toMatchObject({packSize:10,price:175,discountRate:.3});
});

test('Custom artwork rejects invalid files, locks proportions and requires configured pricing',async({page})=>{
  await page.goto('/#/custom-print');
  const field=page.locator('#studio-artwork');
  await field.setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.from('not an image')});
  await expect(page.locator('#studio-print-error')).toContainText(/invalid|file content|format/i);
  await field.setInputFiles({name:'art.gif',mimeType:'image/gif',buffer:Buffer.from('GIF89a')});
  await expect(page.locator('#studio-print-error')).toContainText(/extension|supported/i);
  await field.setInputFiles({name:'oversize.png',mimeType:'image/png',buffer:Buffer.alloc(16*1024*1024,1)});
  await expect(page.locator('#studio-print-error')).toContainText(/maximum allowed size/i);
  await field.setInputFiles(image);
  await expect(page.locator('#studio-artwork-preview img')).toBeVisible();
  await page.locator('[name=width]').fill('8');
  await expect(page.locator('[name=height]')).toHaveValue('4.000');
  await page.locator('[name=locked]').uncheck();
  await page.locator('[name=height]').fill('6');
  await expect(page.locator('[name=width]')).toHaveValue('8');
  await expect(page.locator('#studio-print-quote')).toContainText('A price is unavailable');
  await expect(page.locator('#studio-print-add')).toBeDisabled();
  await page.locator('[data-print-remove]').click();
  await expect(page.locator('#studio-artwork-preview img')).toHaveCount(0);
});

test('Admin configured print pricing drives checkout restrictions without changing default owner data',async({page})=>{
  await page.goto('/admin.html');
  await page.locator('#admin-pin-input').fill('2121');
  await page.locator('#admin-login-btn').click();
  await page.locator('#tab-btn-settings').click();
  const settings=page.locator('#print-owner-form');
  for(const [name,value] of Object.entries({minWidth:1,maxWidth:20,minHeight:1,maxHeight:20,tierMaterial:'Vinyl',tierMinimum:10,tierUnit:6,tierArea:.05,setup:5})) {
    await settings.locator('[name='+name+']').fill(String(value));
  }
  await settings.locator('[name=tierCut]').selectOption('die-cut');
  await settings.locator('[name=tierFinish]').selectOption('matte');
  await settings.locator('[value=instapay]').check();
  await settings.getByRole('button',{name:'Save custom pricing'}).click();
  await expect(settings.getByRole('status')).toHaveText('Custom printing settings saved.');
  await page.locator('#pay-acc-instapay-handle').fill('demo-studio@sample');
  await page.locator('#pay-acc-instapay-active').check();
  await page.locator('button[onclick*=savePaymentAccountsSettings]').click();
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('stickify21_settings')).electronicPaymentsConfigured)).toBe(true);
  await page.goto('/#/custom-print');
  await page.locator('#studio-artwork').setInputFiles(image);
  await expect(page.locator('#studio-artwork-preview img')).toBeVisible();
  await page.locator('[name=width]').fill('8');
  await page.locator('[name=material]').selectOption('Vinyl');
  await page.locator('[name=cut]').selectOption('die-cut');
  await page.locator('#print-studio-form [name=finish]').selectOption('matte');
  await page.locator('#print-studio-form [name=quantity]').fill('9');
  await expect(page.locator('#studio-print-add')).toBeDisabled();
  await page.locator('#print-studio-form [name=quantity]').fill('10');
  await expect(page.locator('#studio-print-quote')).toContainText('EGP 81');
  await page.locator('#studio-print-add').click();
  await expect(page.locator('#cart-modal')).toBeVisible();
  expect((await cart(page))[0]).toMatchObject({price:81,type:'custom_print',allowedPayments:['instapay'],custom:{width:8,height:4,printQuantity:10}});
  await page.evaluate(()=>window.openCheckoutModal());
  await expect(page.locator('#checkout-modal')).toBeVisible();
  await expect(page.locator('#pay-instapay')).toBeChecked();
  await expect(page.locator('#pay-cod')).toBeDisabled();
  await expect(page.locator('#pay-vodafone')).toBeDisabled();
});

test('Product details open the preview and keep the composition across mockups',async({page})=>{
  await page.goto('/#/product/stk-anm-15');
  await page.locator('#product-detail-modal').getByRole('button',{name:'Preview on Device'}).click();
  await expect(page).toHaveURL(/#\/preview$/);
  const board=page.locator('#studio-preview-board');
  const layers=board.locator('.preview-sticker');
  await expect(layers).toHaveCount(1);
  await expect(layers.first()).toHaveAttribute('data-product-id','stk-anm-15');
  await page.locator('[data-preview-product="stk-anm-15"]').click();
  await expect(layers).toHaveCount(2);
  const selected=board.locator('#studio-placed-sticker');
  const selectedId=await selected.getAttribute('data-sticker-id');
  await page.locator('[data-preview-size="10"]').click();
  await page.locator('#studio-preview-rotate').fill('45');
  await page.locator('#studio-preview-surface').selectOption('phone');
  await expect(layers).toHaveCount(2);
  await expect(selected).toHaveAttribute('data-sticker-id',selectedId);
  await expect(page.locator('[data-preview-size="10"]')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#studio-preview-rotate')).toHaveValue('45');
  await expect(page.locator('#studio-preview-status')).toContainText('extends beyond this surface');
  await page.locator('#studio-preview-rotate').fill('0');
  const phoneSticker=board.locator('#studio-placed-sticker');
  await expect.poll(()=>phoneSticker.locator('img').evaluate(img=>parseFloat(img.style.width))).toBeGreaterThan(110);
  const physicalScale=()=>phoneSticker.evaluate(node=>{
    const box=node.getBoundingClientRect();
    return Math.max(box.width,box.height)/node.parentElement.getBoundingClientRect().width;
  });
  const phoneCoverage=await phoneSticker.evaluate(node=>
    node.getBoundingClientRect().height/(node.parentElement.getBoundingClientRect().height*.69));
  expect(phoneCoverage).toBeGreaterThan(.70);
  expect(await physicalScale()).toBeCloseTo(.414*10/6.5,2);
  await page.locator('[data-preview-size="6"]').click();
  expect(await physicalScale()).toBeCloseTo(.414*6/6.5,2);
  await expect(phoneSticker).toHaveCSS('outline-style','none');
  await phoneSticker.focus();
  await phoneSticker.press('ArrowLeft');
  await expect(phoneSticker).toHaveCSS('outline-style','solid');
  await page.locator('[data-preview-size="10"]').click();
  await page.locator('#studio-preview-surface').selectOption('laptop');
  await expect(layers).toHaveCount(2);
  await page.locator('[data-preview-action=remove]').click();
  await expect(layers).toHaveCount(1);
  await page.locator('[data-preview-action=undo]').click();
  await expect(layers).toHaveCount(2);
  await page.locator('[data-preview-action=clear]').click();
  await expect(layers).toHaveCount(0);
  await page.locator('#studio-preview-surface').selectOption('phone');
  await expect(layers).toHaveCount(0);
  await page.locator('[data-preview-action=undo]').click();
  await expect(board).toHaveAttribute('data-surface','laptop');
  await page.locator('[data-preview-action=undo]').click();
  await expect(layers).toHaveCount(2);
  await expect(page.locator('[data-preview-size="10"]')).toHaveAttribute('aria-pressed','true');
});

test('Sticker sizes follow each mockup reference and wrap on the bottle',async({page})=>{
  await page.goto('/#/preview');
  const board=page.locator('#studio-preview-board');
  const sticker=board.locator('#studio-placed-sticker');
  await page.locator('[data-preview-product="stk-anm-15"]').click();
  const calibration={laptop:720/30.5/735,bottle:270/7.8/736,notebook:843/21/736,book:496/20/640};
  for (const [surface,cmScale] of Object.entries(calibration)) {
    await page.locator('#studio-preview-surface').selectOption(surface);
    await page.locator('[data-preview-action=reset]').click();
    await expect.poll(()=>sticker.locator('img').evaluate(img=>parseFloat(img.style.width))).toBeGreaterThan(110);
    for (const size of [6,8,10]) {
      await page.locator('[data-preview-size="'+size+'"]').click();
      const measure=await sticker.evaluate(node=>{
        const photo=node.parentElement.getBoundingClientRect();
        const visual=node.getBoundingClientRect();
        return {height:visual.height/photo.width,width:visual.width/photo.width,
          flatWidth:parseFloat(node.style.getPropertyValue('--sticker-width'))/100};
      });
      expect(measure.height).toBeCloseTo(cmScale*size,2);
      if (surface==='bottle') {
        const bottleSpan=270/736;
        const projected=bottleSpan*Math.sin(Math.min(Math.PI/2,measure.flatWidth/bottleSpan));
        expect(measure.width).toBeCloseTo(projected,2);
      } else {
        expect(measure.width).toBeCloseTo(measure.flatWidth,2);
      }
    }
  }
});

test('Preview supports all surfaces, drag, keyboard placement, undo, reset and separate purchase options',async({page})=>{
  await page.goto('/#/preview');
  await page.locator('[data-preview-product=stk-anm-15]').click();
  const sticker=page.locator('#studio-placed-sticker');
  await expect(sticker).toBeVisible();
  const initialPosition=await sticker.evaluate(node=>node.style.getPropertyValue('--x'));
  for(const surface of ['phone','bottle','notebook','book','laptop']){
    await page.locator('#studio-preview-surface').selectOption(surface);
    await expect(page.locator('#studio-preview-board')).toHaveAttribute('data-surface',surface);
    const photo=page.locator('#studio-preview-photo');
    await expect(photo).toHaveAttribute('src','assets/mockups/'+surface+'.webp');
    await expect.poll(()=>photo.evaluate(image=>image.naturalWidth)).toBeGreaterThan(0);
    await expect(sticker).toBeVisible();
  }
  const start=await sticker.evaluate(node=>node.style.getPropertyValue('--x'));
  const rect=await sticker.boundingBox();
  await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);
  await page.mouse.down();
  await page.mouse.move(rect.x+rect.width/2+28,rect.y+rect.height/2+12,{steps:5});
  await page.mouse.up();
  const shifted=await sticker.evaluate(node=>node.style.getPropertyValue('--x'));
  expect(shifted).not.toBe(start);
  await sticker.press('ArrowLeft');
  expect(await sticker.evaluate(node=>node.style.getPropertyValue('--x'))).not.toBe(shifted);
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  expect(await sticker.evaluate(node=>node.style.getPropertyValue('--x'))).toBe(shifted);
  await page.getByRole('button',{name:'Reset placement'}).click();
  expect(await sticker.evaluate(node=>node.style.getPropertyValue('--x'))).toBe(initialPosition);
  await expect(page.locator('[data-preview-size="8"]')).toHaveAttribute('aria-pressed','true');
  await page.locator('[data-preview-size="10"]').click();
  await page.locator('#studio-preview-rotate').press('ArrowRight');
  await page.getByRole('button',{name:'Choose purchase options'}).click();
  const detail=page.locator('#product-detail-modal');
  await expect(detail.getByRole('button',{name:'Add to Cart'})).toBeDisabled();
  await detail.locator('[data-detail-size=large]').click();
  await detail.locator('[data-detail-finish=glossy]').click();
  await detail.getByRole('button',{name:'Add to Cart'}).click();
  expect((await cart(page))[0]).toMatchObject({sizeKey:'large',finish:'glossy',preview:{surface:'laptop',sizeCm:10,rotation:1}});
  await page.keyboard.press('Escape');
  await page.goto('/#/size-guide');
  await expect(page.locator('.guide-stickers figure')).toHaveCount(3);
  await expect(page.locator('.guide-bookmark')).toContainText('15 × 5 cm');
});


test('PNG download contains the photo and all sticker placements without controls or an outline',async({page})=>{
  await page.goto('/#/preview');
  const button=page.getByRole('button',{name:'Download PNG'});
  await expect(button).toBeDisabled();
  const artwork=page.locator('[data-preview-product="stk-anm-15"]');
  await artwork.click();
  await page.locator('[data-preview-size="6"]').click();
  await artwork.click();
  await page.locator('[data-preview-size="10"]').click();
  for(let i=0;i<7;i++) await page.getByRole('button',{name:'Move right'}).click();
  for(let i=0;i<4;i++) await page.getByRole('button',{name:'Move down'}).click();
  await page.locator('#studio-preview-rotate').fill('25');
  await expect.poll(()=>page.locator('#studio-placed-sticker img').evaluate(img=>parseFloat(img.style.width))).toBeGreaterThan(110);
  const [download]=await Promise.all([page.waitForEvent('download'),button.click()]);
  expect(download.suggestedFilename()).toBe('stickify21-mockup-laptop.png');
  const bytes=await readFile(await download.path());
  expect(bytes.subarray(0,8)).toEqual(Buffer.from([137,80,78,71,13,10,26,10]));
  const result=await page.evaluate(async data=>{
    const exported=new Image();
    exported.src='data:image/png;base64,'+data;
    await exported.decode();
    const photo=document.querySelector('#studio-preview-photo');
    const canvas=document.createElement('canvas');
    canvas.width=exported.width;
    canvas.height=exported.height;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(photo,0,0);
    const original=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    ctx.drawImage(exported,0,0);
    const png=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    const stage=photo.getBoundingClientRect();
    const areas=[...document.querySelectorAll('.preview-device .preview-sticker')].map(sticker=>{
      const box=sticker.getBoundingClientRect();
      return {
        x0:(box.left-stage.left)/stage.width*canvas.width, x1:(box.right-stage.left)/stage.width*canvas.width,
        y0:(box.top-stage.top)/stage.height*canvas.height, y1:(box.bottom-stage.top)/stage.height*canvas.height,
      };
    });
    const changes=areas.map(()=>0);
    let outside=0;
    for(let y=0;y<canvas.height;y++){
      for(let x=0;x<canvas.width;x++){
        const i=(y*canvas.width+x)*4;
        if(Math.max(...[0,1,2].map(c=>Math.abs(original[i+c]-png[i+c])))<12) continue;
        const area=areas.findIndex(({x0,x1,y0,y1})=>x>=x0-1&&x<=x1+1&&y>=y0-1&&y<=y1+1);
        if(area<0) outside++;
        else changes[area]++;
      }
    }
    return {width:canvas.width,height:canvas.height,changes,outside};
  },bytes.toString('base64'));
  expect(result).toMatchObject({width:735,height:526,outside:0});
  expect(result.changes[0]).toBeGreaterThan(2500);
  expect(result.changes[1]).toBeGreaterThan(result.changes[0]*1.7);
});
