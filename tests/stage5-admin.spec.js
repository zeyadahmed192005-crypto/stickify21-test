import {expect,test} from '@playwright/test';

async function admin(page) {
  await page.goto('/admin.html');
  await page.locator('#admin-pin-input').fill('2121');
  await page.locator('#admin-login-btn').click();
  await expect(page.locator('#admin-dashboard-app')).toBeVisible();
}

test('bilingual policy drafts require explicit publication and preserve the live edition during revision', async ({page})=>{
  await admin(page);
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await page.getByRole('button',{name:'Policies',exact:true}).click();
  await page.locator('#policy-editor select').selectOption('cancellation');
  await page.locator('#policy-editor [name=contentEn]').fill('Owner-reviewed example cancellation text.');
  await page.getByRole('button',{name:'Save draft'}).click();
  await expect(page.locator('#policy-editor [role=status]')).toContainText('Draft saved');
  const policies=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('stickify21_settings')).policyPages);
  expect((await policies()).cancellation.published).toBeNull();
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Publish policy',exact:true}).click();
  await expect(page.locator('#policy-editor [role=status]')).toContainText('Published');
  await page.locator('#policy-editor [name=contentEn]').fill('Unpublished revision.');
  await page.getByRole('button',{name:'Save draft'}).click();
  await expect(page.locator('#policy-editor [role=status]')).toContainText('Draft saved');
  const result=(await policies()).cancellation;
  expect(result.published.contentEn).toBe('Owner-reviewed example cancellation text.');
  expect(result.draft.contentEn).toBe('Unpublished revision.');
  const viewer=await page.context().newPage();
  await viewer.goto('/#/policies/cancellation');
  await expect(viewer.getByText('Owner-reviewed example cancellation text.')).toBeVisible();
  await expect(viewer.getByText('Unpublished revision.')).toHaveCount(0);
  await page.evaluate(()=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key==='stickify21_settings') throw new DOMException('Fixture write failure','QuotaExceededError');
      return original.call(this,key,value);
    };
  });
  await page.locator('#policy-editor [name=contentEn]').fill('Keep this unsaved revision.');
  await page.getByRole('button',{name:'Save draft'}).click();
  await expect(page.locator('#policy-editor [role=status]')).toContainText('Could not save');
  await expect(page.locator('#policy-editor [name=contentEn]')).toHaveValue('Keep this unsaved revision.');
});

test('gallery requires consent and approval before publication and supports unpublishing',async({page})=>{
  await admin(page);
  await page.locator('#tab-btn-showcase').click();
  await page.getByRole('button',{name:'Register photo'}).click();
  const modal=page.locator('#showcase-item-modal');
  await modal.locator('[name=captionEn]').fill('Studio workflow fixture');
  await modal.locator('[type=file]').setInputFiles('assets/_originals/catalog/ANM-15.png');
  await expect(modal.locator('img')).toBeVisible();
  await modal.getByRole('button',{name:'Save submission'}).click();
  const row=page.locator('#showcase-admin-list article').filter({hasText:'Studio workflow fixture'});
  await expect(row).toContainText('Pending review');
  await expect(row.getByRole('button',{name:'Approve and publish'})).toBeDisabled();
  await row.getByRole('button',{name:'Review'}).click();
  await modal.getByRole('checkbox',{name:'Customer consent recorded'}).check();
  await modal.getByRole('button',{name:'Save submission'}).click();
  page.once('dialog',dialog=>dialog.accept());
  await row.getByRole('button',{name:'Approve and publish'}).click();
  await expect(row).toContainText('Published');
  const viewer=await page.context().newPage();
  await viewer.goto('/#/gallery');
  await expect(viewer.getByLabel('Customer gallery').getByText('Studio workflow fixture')).toBeVisible();
  await row.getByRole('button',{name:'Unpublish'}).click();
  await expect(row).toContainText('Approved');
  await expect(row).not.toContainText('Published');
  await expect(viewer.getByText('Studio workflow fixture')).toHaveCount(0);
  page.once('dialog',dialog=>dialog.accept());
  await row.getByRole('button',{name:'Delete photo'}).click();
  await expect(row).toHaveCount(0);
});

test('store settings validate identity and allow an owner default theme',async({page})=>{
  await admin(page);
  await page.locator('#tab-btn-settings').click();
  const form=page.locator('form[onsubmit*=handleSaveStoreSettings]');
  await form.locator('#setting-whatsapp-number').fill('1234');
  await form.locator('#save-settings-btn').click();
  await expect(form.locator('[role=status]')).toContainText('Enter a valid Egyptian mobile');
  await form.locator('#setting-whatsapp-number').fill('01043546503');
  await form.locator('#setting-default-theme').selectOption('dark');
  await form.locator('#save-settings-btn').click();
  await expect(form.locator('[role=status]')).toHaveText('Store settings saved.');
  const viewer=await page.context().newPage();
  await viewer.goto('/');
  await expect(viewer.locator('html')).toHaveAttribute('lang','en');
  await expect(viewer.locator('html')).toHaveAttribute('data-theme','dark');
});

test('a failed local restore rolls back previous record writes',async({page})=>{
  await admin(page);
  const result=await page.evaluate(async()=>{
    const {storage}=await import('/src/data/storage.js');
    const original=await storage.exportData();
    const attempted={...original,products:original.products.slice(1),settings:{...original.settings,defaultTheme:'dark'}};
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key==='stickify21_settings') throw new DOMException('fixture write failure','QuotaExceededError');
      return write.call(this,key,value);
    };
    let rejected=false;
    try { await storage.importData(JSON.stringify(attempted)); }
    catch { rejected=true; }
    finally { Storage.prototype.setItem=write; }
    const actual=await storage.exportData();
    return {rejected,products:JSON.stringify(original.products)===JSON.stringify(actual.products),
      settings:JSON.stringify(original.settings)===JSON.stringify(actual.settings)};
  });
  expect(result).toEqual({rejected:true,products:true,settings:true});
  const malformed=await page.evaluate(async()=>{
    const {storage}=await import('/src/data/storage.js');
    const backup=await storage.exportData();
    backup.settings.catalogPricing={categories:'invalid'};
    try {await storage.importData(JSON.stringify(backup));}
    catch(error) {return error.message;}
    return '';
  });
  expect(malformed).toContain('Invalid pricing');
});
