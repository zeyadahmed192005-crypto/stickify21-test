import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { openAdmin } from './phase-historical-fixtures.js';

test.describe('Round 2 - Phase D: Visual Mockups & Showcase (R5, R6, R7, R8, A4)', () => {

  test('R5: The playground offers exactly five approved surfaces', async ({ page }) => {
    await page.goto('/#/preview');
    const options = await page.locator('#studio-preview-surface option').evaluateAll(options=>options.map(option=>option.value));
    expect(options).toEqual(['laptop','phone','bottle','notebook','book']);
  });

  test('R6 & R7: Preview stickers retain size and rotation when switching surfaces', async ({ page }) => {
    await page.goto('/#/preview');
    await page.locator('[data-preview-product=stk-anm-15]').click();
    const artwork = page.locator('#studio-placed-sticker');
    await expect(artwork.locator('img')).toBeVisible();
    await expect(page.locator('[data-preview-size="8"]')).toHaveAttribute('aria-pressed','true');
    await page.locator('[data-preview-size="10"]').click();
    await page.locator('#studio-preview-rotate').press('ArrowRight');
    await page.locator('#studio-preview-surface').selectOption('bottle');
    await expect(page.locator('#studio-preview-board')).toHaveAttribute('data-surface','bottle');
    await expect(artwork.locator('img')).toBeVisible();
    await expect(page.locator('[data-preview-size="10"]')).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('#studio-rotation-value')).toHaveText('1°');
    await page.locator('[data-preview-action=undo]').click();
    await expect(page.locator('#studio-preview-board')).toHaveAttribute('data-surface','laptop');
    await expect(page.locator('#studio-rotation-value')).toHaveText('1°');
    await page.locator('[data-preview-action=reset]').click();
    await expect(page.locator('[data-preview-size="10"]')).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('#studio-rotation-value')).toHaveText('0°');
  });

  test('R8: Only owner-published, consented photos appear in the gallery and on the homepage', async ({ page }) => {
    const viewer = await page.context().newPage();
    await viewer.goto('/');
    await expect(viewer.locator('#showcase-section')).toBeHidden();
    await openAdmin(page,'showcase');
    await page.getByRole('button',{name:'Register photo'}).click();
    const editor = page.locator('#showcase-item-modal');
    await editor.locator('[name=captionEn]').fill('Synthetic showcase fixture');
    await editor.locator('[name=captionAr]').fill('صورة عرض تجريبية');
    await editor.locator('[type=file]').setInputFiles(fileURLToPath(new URL('../assets/_originals/catalog/ANM-15.png',import.meta.url)));
    await expect(editor.locator('img')).toBeVisible();
    await editor.getByRole('button',{name:'Save submission'}).click();
    const photo = page.locator('#showcase-admin-list article').filter({hasText:'Synthetic showcase fixture'});
    await expect(photo.getByRole('button',{name:'Approve and publish'})).toBeDisabled();
    await expect(viewer.locator('#showcase-section')).toBeHidden();
    await photo.getByRole('button',{name:'Review'}).click();
    await editor.getByRole('checkbox',{name:'Customer consent recorded'}).check();
    await editor.getByRole('button',{name:'Save submission'}).click();
    await expect(editor).toBeHidden();
    await expect(photo).toContainText('Consent recorded');
    await expect(photo.getByRole('button',{name:'Approve and publish'})).toBeEnabled();
    page.once('dialog', dialog=>dialog.accept());
    await photo.getByRole('button',{name:'Approve and publish'}).click();
    await expect(photo).toContainText('Published');
    await viewer.reload();
    await expect(viewer.locator('#showcase-track')).toContainText('Synthetic showcase fixture');
    await viewer.goto('/#/gallery');
    await expect(viewer.locator('#public-content img')).toHaveCount(1);
    await viewer.locator('#lang-toggle-btn').click();
    await expect(viewer.locator('#public-content')).toContainText('صورة عرض تجريبية');
  });

  test('A4: The linked size guide labels three proportional sticker sizes and the bookmark', async ({ page }) => {
    await page.goto('/#/preview');
    await page.locator('a[href="#/size-guide"]:visible').first().click();
    await expect(page.locator('.guide-stickers figcaption')).toHaveText(['6 cm','8 cm','10 cm']);
    await expect(page.locator('.guide-bookmark figcaption')).toHaveText('15 × 5 cm');
    await expect(page.locator('.guide-caption')).toContainText('proportions');
    await page.goBack();
    await expect(page.locator('#studio-preview-board')).toBeVisible();
  });

});
