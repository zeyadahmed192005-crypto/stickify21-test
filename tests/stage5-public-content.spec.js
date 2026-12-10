import {test,expect} from '@playwright/test';

test('about, contact, and FAQs are standalone bilingual pages',async({page})=>{
  await page.goto('/#/about');
  const content=page.locator('#public-content');
  await expect(content.getByRole('heading',{level:1})).toHaveText('About STICKIFY 21');
  await expect(content.getByRole('img').first()).toBeVisible();
  await expect(page.locator('#store-home')).toBeHidden();

  await page.locator('footer a[href="#/contact"]').click();
  await expect(content.getByRole('heading',{level:1})).toHaveText('Contact');
  const chat=content.getByRole('link',{name:'Order help',exact:true});
  expect(new URL(await chat.getAttribute('href')).pathname).toBe('/201043546503');
  expect(new URL(await chat.getAttribute('href')).searchParams.get('text')).toBe('Hi STICKIFY 21, I have a question about an order.');

  await page.locator('footer a[href="#/faq"]').click();
  await expect(content.getByRole('heading',{level:1})).toBeFocused();
  await expect(content.getByRole('heading',{level:2})).toHaveCount(5);
  const question=content.locator('summary').first();
  await question.focus();
  await question.press('Enter');
  await expect(content.locator('details').first()).toHaveAttribute('open','');
  await page.locator('#lang-toggle-btn').click();
  await expect(page.locator('html')).toHaveAttribute('dir','rtl');
  await expect(content.getByRole('heading',{level:1})).toHaveText('الأسئلة الشائعة');
});

test('policy pages isolate owner drafts and legacy text from published versions',async({page})=>{
  await page.goto('/#/policies');
  const content=page.locator('#public-content');
  await expect(content.getByRole('heading',{level:1})).toHaveText('Store policies');
  await expect(content.locator('a[href^="#/policies/"]')).toHaveCount(7);
  await content.getByRole('link',{name:'Returns and exchanges'}).click();
  await expect(content).toContainText('Awaiting owner approval');
  const owner=await page.context().newPage();
  await owner.goto('/#/policies');
  await owner.evaluate(()=>{
    const storageKey='stickify21_settings';
    const settings=JSON.parse(localStorage.getItem(storageKey)||'{}');
    const draft={titleEn:'Draft returns title',contentEn:'Private draft text',titleAr:'عنوان مسودة',contentAr:'مسودة خاصة'};
    const published={titleEn:'Approved return information',contentEn:'Approved customer copy.\n\n<strong>Plain text only</strong>',titleAr:'معلومات الإرجاع المعتمدة',contentAr:'نص الإرجاع المعتمد',updatedAt:'2026-12-08T12:00:00.000Z'};
    settings.policies={...settings.policies,returns:{...draft,contentEn:'Legacy unapproved text'}};
    settings.policyPages={returns:{draft,published},terms:{draft,published:null}};
    localStorage.setItem(storageKey,JSON.stringify(settings));
  });
  await expect(content.getByRole('heading',{level:1})).toHaveText('Approved return information');
  await expect(content).toContainText('<strong>Plain text only</strong>');
  await expect(content.locator('.public-policy-copy strong')).toHaveCount(0);
  await expect(content).not.toContainText('Private draft text');
  await expect(content).not.toContainText('Legacy unapproved text');
  await page.locator('#lang-toggle-btn').click();
  await expect(content.getByRole('heading',{level:1})).toHaveText('معلومات الإرجاع المعتمدة');
  await page.goto('/?lang=en#/terms');
  await expect(content.getByRole('heading',{level:1})).toHaveText('Terms of service');
  await expect(content).toContainText('Awaiting owner approval');
  await page.goto('/#/shipping-returns');
  await expect(content.locator('#policy-modal-body dt')).toHaveCount(27);
  await owner.close();
});

test('gallery and home show only active approved photos with consent',async({page})=>{
  await page.goto('/#/gallery');
  const content=page.locator('#public-content');
  await expect(content).toContainText('No customer photos have been published yet.');
  await expect(content.locator('img')).toHaveCount(0);
  await page.evaluate(()=>{
    const item={image:'catalog/MEM-02.png',active:true,consent:true,status:'approved',captionAr:'استيكر على كشكول',order:2};
    localStorage.setItem('stickify21_showcase',JSON.stringify([
      {...item,id:'approved',captionEn:'Sticker on a notebook'},
      {...item,id:'draft',status:'draft',captionEn:'Draft photo'},
      {...item,id:'no-consent',consent:false,captionEn:'Private photo'},
      {...item,id:'inactive',active:false,captionEn:'Hidden photo'},
      {...item,id:'legacy',active:undefined,captionEn:'Unreviewed photo'}
    ]));
  });
  await page.reload();
  await expect(content.locator('img')).toHaveCount(1);
  await expect(content.getByRole('img',{name:'Sticker on a notebook'})).toBeVisible();
  await page.locator('#lang-toggle-btn').click();
  await expect(content.getByRole('img',{name:'استيكر على كشكول'})).toBeVisible();
  await page.goto('/#/');
  await expect(page.locator('#showcase-track img')).toHaveCount(1);
});

test('owner branding updates a new storefront session and respects saved visitor theme',async({page})=>{
  await page.goto('/#/contact');
  await expect(page.locator('#public-page-heading')).toHaveText('Contact');
  await page.evaluate(()=>{
    const key='stickify21_settings';
    const settings=JSON.parse(localStorage.getItem(key)||'{}');
    localStorage.setItem(key,JSON.stringify({...settings,logoPath:'assets/editorial/TEC-03.webp',defaultTheme:'dark',whatsappNumber:'+20 100 000 0001'}));
  });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await expect(page.locator('.store-brand img')).toHaveAttribute('src','assets/editorial/TEC-03.webp');
  await expect(page.locator('#footer-whatsapp-number')).toHaveText('01000000001');
  await expect(page.locator('.public-contact a').first()).toHaveAttribute('href','https://wa.me/201000000001');
  await page.locator('[data-theme-toggle]').click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');
});
