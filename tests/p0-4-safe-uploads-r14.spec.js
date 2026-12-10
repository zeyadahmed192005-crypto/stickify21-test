import { test, expect } from '@playwright/test';
import zlib from 'zlib';
import { openTransferCheckout } from './stage6-fixtures.js';

// Helper: build a real minimal valid PNG buffer (supports RGBA transparency or opaque RGB)
function createPngBuffer(width = 16, height = 16, transparent = true) {
  const signature = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
  function crc32(buf) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) {
      crc ^= buf[i];
      for (let j = 0; j < 8; j++) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0);
      }
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = transparent ? 6 : 2; // 6 = RGBA, 2 = RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const bpp = transparent ? 4 : 3;
  const raw = Buffer.alloc((width * bpp + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * bpp + 1);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * bpp;
      raw[px] = 255;     // R
      raw[px + 1] = 80;  // G
      raw[px + 2] = 0;   // B
      if (transparent) {
        // Top-left corner transparent (alpha=0), rest opaque
        raw[px + 3] = (x === 0 && y === 0) ? 0 : 255;
      }
    }
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// Helper: minimal valid JPEG bytes (1x1)
const VALID_JPG = Buffer.from([
  0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
  0xFF, 0xDB, 0x00, 0x43, 0x00,
  ...Array(64).fill(0x01),
  0xFF, 0xC0, 0x00, 0x0B, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00,
  0xFF, 0xC4, 0x00, 0x14, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x09,
  0xFF, 0xC4, 0x00, 0x14, 0x10, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0xFF, 0xDA, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3F, 0x00, 0xD2, 0xCF, 0x20,
  0xFF, 0xD9
]);

const WRONG_SIGNATURE = Buffer.from('Plain text fixture');

test.describe('Receipt, catalog artwork and custom printing uploads', () => {
  test('transfer receipt rejects incorrect or empty files and accepts a decoded PNG',async({page})=>{
    await openTransferCheckout(page);
    await page.locator('#pay-instapay').check();
    const input=page.locator('#checkout-receipt');
    const error=page.locator('#buy-error-receipt');
    await input.setInputFiles({name:'receipt.jpg',mimeType:'image/jpeg',buffer:WRONG_SIGNATURE});
    await expect(error).toContainText(/file|format|image/i);
    await expect(page.locator('#buy-receipt-preview img')).toHaveCount(0);
    await input.setInputFiles({name:'empty.png',mimeType:'image/png',buffer:Buffer.alloc(0)});
    await expect(error).toContainText(/empty/i);
    await input.setInputFiles({name:'receipt.png',mimeType:'image/png',buffer:createPngBuffer(64,64,false)});
    await expect(error).toBeHidden();
    await expect(page.locator('#buy-receipt-preview img')).toBeVisible();
  });

  test('R14 Admin product upload: strict PNG magic bytes, alpha warning for opaque, lossless PNG storage & non-PNG filter', async ({ page }) => {
    await page.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
    await page.goto('/admin.html', { waitUntil: 'domcontentloaded' });
    await page.fill('#admin-pin-input', '2121');
    await page.click('#admin-login-btn');
    await page.waitForSelector('#admin-dashboard-app:not(.hidden)');

    // Open Products tab and check "صور غير PNG" filter
    await page.click('#tab-btn-products');
    await page.waitForSelector('#admin-product-category-filter');
    const hasNonPngOpt = await page.locator('#admin-product-category-filter option[value="non_png"]').count();
    expect(hasNonPngOpt).toBe(1);
    await page.selectOption('#admin-product-category-filter', 'non_png');
    await expect(page.locator('#admin-product-category-filter')).toHaveValue('non_png');

    // Open Add Product Modal
    await page.click('button[onclick*="openProductModal()"]');
    await page.waitForSelector('#product-modal:not(.hidden)');

    // 1. Reject real JPG
    await page.setInputFiles('#prod-file-input', {
      name: 'photo.jpg',
      mimeType: 'image/jpeg',
      buffer: VALID_JPG
    });
    await expect(page.locator('#prod-file-error')).toBeVisible();
    await expect(page.locator('#prod-file-error')).toContainText(/PNG/i);

    // 2. Reject JPG disguised as .png (magic bytes check!)
    await page.setInputFiles('#prod-file-input', {
      name: 'disguised.png',
      mimeType: 'image/png',
      buffer: VALID_JPG
    });
    await expect(page.locator('#prod-file-error')).toBeVisible();
    await expect(page.locator('#prod-file-error')).toContainText(/PNG/i);

    // 3. Reject text with a .png extension
    await page.setInputFiles('#prod-file-input', {
      name: 'wrong-format.png',
      mimeType: 'image/png',
      buffer: WRONG_SIGNATURE
    });
    await expect(page.locator('#prod-file-error')).toBeVisible();

    // 4. Opaque PNG triggers alpha warning banner
    await page.setInputFiles('#prod-file-input', {
      name: 'opaque.png',
      mimeType: 'image/png',
      buffer: createPngBuffer(32, 32, false)
    });
    await expect(page.locator('#prod-alpha-warning')).toBeVisible();

    // 5. Transparent PNG succeeds, preserves alpha pixel, stores image/png (NEVER WebP)
    await page.setInputFiles('#prod-file-input', {
      name: 'transparent-sticker.png',
      mimeType: 'image/png',
      buffer: createPngBuffer(40, 40, true)
    });
    await expect(page.locator('#prod-file-error')).toBeHidden();
    await expect(page.locator('#prod-alpha-warning')).toBeHidden();
    await expect.poll(async () => await page.inputValue('#prod-image')).toMatch(/^data:image\/png;base64,/);

    // Verify stored image preserves alpha pixel (0,0 has alpha === 0) and is NOT WebP
    const alphaCheck = await page.evaluate(async () => {
      const src = document.getElementById('prod-image').value;
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = src; });
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const tl = ctx.getImageData(0, 0, 1, 1).data;
      const center = ctx.getImageData(Math.floor(img.width / 2), Math.floor(img.height / 2), 1, 1).data;
      return { startsWithPng: src.startsWith('data:image/png'), topLeftAlpha: tl[3], centerAlpha: center[3] };
    });
    expect(alphaCheck.startsWithPng).toBe(true);
    expect(alphaCheck.topLeftAlpha).toBe(0);
    expect(alphaCheck.centerAlpha).toBe(255);
  });

  test('custom printing accepts one supported raster and reports oversize or unsupported artwork',async({page})=>{
    await page.goto('/#/custom-print');
    const input=page.locator('#studio-artwork');
    const error=page.locator('#studio-print-error');
    await input.setInputFiles({name:'file.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg/>')});
    await expect(error).toContainText(/allowed|format|extension/i);
    await input.setInputFiles({name:'large.png',mimeType:'image/png',buffer:Buffer.alloc(16*1024*1024)});
    await expect(error).toContainText(/size|large|limit|MB/i);
    const artwork=createPngBuffer(160,100,true);
    await input.setInputFiles({name:'design.png',mimeType:'image/png',buffer:artwork});
    await expect(page.locator('#studio-artwork-preview img')).toBeVisible();
    await expect(page.locator('#studio-print-add')).toBeDisabled();
    await expect(page.locator('#studio-artwork')).toHaveAttribute('accept',/\.png/);
  });
});
