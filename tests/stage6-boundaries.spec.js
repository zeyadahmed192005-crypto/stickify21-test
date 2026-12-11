import { expect, test } from '@playwright/test';
import { matchGuestOrder, safeTrackingView } from '../src/domain/commerce.js';

test('local server serves app routes but keeps project files private', async ({ request }) => {
  for (const path of ['/', '/admin.html', '/packing-slip.html', '/src/utils/escape.js', '/logo.jpg']) {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    expect(response.headers()['x-content-type-options']).toBe('nosniff');
    expect(response.headers()['referrer-policy']).toBe('no-referrer');
  }
  for (const path of ['/src/', '/catalog/', '/docs/LIMITATIONS.md', '/package.json']) {
    expect((await request.get(path)).status()).toBe(404);
  }
  const response = await request.get('/', { headers: { Host: 'demo.example.invalid' } });
  expect(response.status()).toBe(403);
});

test('published admin links lead to private GitHub sign-in while localhost keeps its demo', async ({ page, request }) => {
  const live='https://zeyadahmed192005-crypto.github.io';
  const prefix='/stickify21-test/';
  const privateAdmin='https://stickify21-admin.stickify21.workers.dev/';
  await page.route(live+prefix+'**',async route=>{
    const {pathname,search}=new URL(route.request().url());
    const response=await request.get('/'+pathname.slice(prefix.length)+search);
    await route.fulfill({response});
  });
  await page.route(privateAdmin,route=>route.fulfill({contentType:'text/html',body:'<title>Private admin sign-in</title>'}));
  await page.goto(live+prefix);
  const link=page.getByRole('link',{name:'Admin Portal (Demo)'});
  await expect(link).toHaveAttribute('href',privateAdmin);
  await link.click();
  await expect(page).toHaveURL(privateAdmin);
  await page.goto(live+prefix+'admin.html');
  await expect(page).toHaveURL(privateAdmin);

  await page.goto('/');
  await expect(link).toHaveAttribute('href','admin.html');
  await link.click();
  await expect(page.locator('#admin-pin-input')).toBeVisible();
});

test('media URLs accept local artwork and reject network and non-image paths', async ({ page }) => {
  await page.goto('/design-preview.html');
  const results = await page.evaluate(async () => {
    const { sanitizeUrl } = await import('/src/utils/escape.js');
    return [
      '/catalog/TEC-03.png',
      './assets/editorial/TEC-03.webp',
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=',
      'https://demo.example.invalid/artwork.png',
      '/docs/LIMITATIONS.md',
      'data:image/png;base64,not base64',
    ].map(sanitizeUrl);
  });
  expect(results.slice(0, 3)).toEqual([
    '/catalog/TEC-03.png',
    './assets/editorial/TEC-03.webp',
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=',
  ]);
  expect(results.slice(3)).toEqual(['', '', '']);
});

test('inline and legacy SVG artwork retains static content and drops unsupported markup', async ({ page }) => {
  await page.goto('/design-preview.html');
  const result = await page.evaluate(async () => {
    const { sanitizeSvg, sanitizeUrl } = await import('/src/utils/escape.js');
    const { sanitizeUploadedSvg } = await import('/src/utils/fileValidation.js');
    const svg = '<svg viewBox="0 0 20 20"><title>Sample</title><metadata>Sample artist</metadata><circle cx="5" cy="5" r="2" data-note="sample"/></svg>';
    return {
      inline: sanitizeSvg(svg),
      uploaded: sanitizeUploadedSvg(svg),
      wrapped: sanitizeUploadedSvg('<document>' + svg + '</document>'),
      legacy: sanitizeUrl('data:image/svg+xml;utf8,' + encodeURIComponent(svg)),
    };
  });
  expect(result.inline).toContain('<circle cx="5" cy="5" r="2"/>');
  expect(result.inline).toContain('<title>Sample</title>');
  expect(result.inline).not.toContain('metadata');
  expect(result.inline).not.toContain('data-note');
  expect(result.uploaded).toBe(result.inline);
  expect(result.wrapped).toBe('');
  expect(result.legacy).toBe('data:image/svg+xml,' + encodeURIComponent(result.inline));
});

test('demo auth stays disabled on a synthetic non-loopback origin', async ({ page, request }) => {
  await page.route('https://demo.example.invalid/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: '<title>Demo fixture</title>' });
    const source = await request.get(path);
    await route.fulfill({ contentType: 'text/javascript', body: await source.text() });
  });
  await page.goto('https://demo.example.invalid/');
  const result = await page.evaluate(async () => {
    const auth = await import('/src/domain/auth.js');
    return {
      login: (await auth.verifyAdminPasscode('2121')).success,
      session: await auth.verifyAdminSession(),
      storedKeys: Object.keys(localStorage),
    };
  });
  expect(result).toEqual({ login: false, session: false, storedKeys: [] });
});

test('guest tracking matches phone and order number and exposes only tracking fields', () => {
  const order = {
    id: 'ORDER-SAMPLE', status: 'confirmed', total: 42,
    customer: { name: 'Sample name', phone: '01000000001', address: 'Sample address' },
    paymentDetails: { method: 'instapay', reference: 'Sample transfer', proofAssetId: 'sample-receipt' },
    lines: [{ nameEn: 'Sample sticker', quantity: 1, total: 42, privateNotes: 'Sample item note' }],
    statusHistory: [{ status: 'confirmed', timestamp: 123, staff: 'Sample employee' }],
  };
  expect(matchGuestOrder([order], order.id, '01000000002')).toBeNull();
  expect(matchGuestOrder([order], order.id, '+20 100 000 0001')).toBe(order);
  const view = safeTrackingView(order);
  expect(view).toMatchObject({ id: 'ORDER-SAMPLE', status: 'confirmed', total: 42 });
  expect(JSON.stringify(view)).not.toMatch(/Sample name|Sample address|01000000001|Sample transfer|sample-receipt|Sample item note|Sample employee/);
});

test('catalog actions accept apostrophes in display tags and imported product IDs', async ({ page, context }) => {
  await page.goto('/admin.html');
  await page.locator('#admin-pin-input').fill('2121');
  await page.locator('#admin-login-btn').click();
  await page.locator('#tab-btn-products').click();
  const fixture = { tag: "Artist's Picks", id: "artist's-sticker" };
  await page.evaluate(({ tag, id }) => {
    const key = 'stickify21_products';
    const products = JSON.parse(localStorage.getItem(key));
    products.slice(0, 100).forEach(product => { product.tags = [tag]; });
    products.find(product => product.sku === 'ANM-15').id = id;
    localStorage.setItem(key, JSON.stringify(products));
  }, fixture);
  await page.reload();
  await page.locator('#tab-btn-products').click();
  await page.locator('#admin-product-search').fill('ANM-15');
  const row = page.locator('#products-table-body tr').filter({ hasText: '#ANM-15' });
  await row.getByRole('checkbox').check();
  await expect(row.getByRole('checkbox')).toBeChecked();
  await row.getByRole('button', { name: 'Available', exact: true }).click({ timeout: 5000 });
  await expect(row.getByRole('button', { name: 'Out of stock', exact: true })).toBeVisible({ timeout: 5000 });

  const storefront = await context.newPage();
  await storefront.goto('/#/catalog');
  const chip = storefront.locator('#tag-filter-chips button').filter({ hasText: fixture.tag });
  await chip.click();
  await expect(chip).toHaveClass(/\bactive\b/, { timeout: 5000 });
});
