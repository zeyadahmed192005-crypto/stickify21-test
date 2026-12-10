import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFileSync } from 'child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

test.describe('P0-1: dist/styles.css Freshness, Safelist & Visual CSS Integrity', () => {
  test('Committed dist/styles.css matches fresh Tailwind CLI build and contains zero holographic rules', async () => {
    const tmpOut = path.join(os.tmpdir(), `stickify21_css_check_${Date.now()}.css`);
    try {
      execFileSync(process.execPath,[require.resolve('tailwindcss/lib/cli.js'),'-i','./styles.css','-o',tmpOut,'--minify'],{
        cwd: process.cwd(),
        stdio: 'pipe'
      });
      const freshCss = fs.readFileSync(tmpOut, 'utf8').trim();
      const committedCss = fs.readFileSync(path.resolve('dist/styles.css'), 'utf8').trim();

      expect(committedCss, 'dist/styles.css is stale compared to fresh Tailwind CLI build').toBe(freshCss);
      expect(committedCss).not.toMatch(/hologram|subtleSheen/i);
      expect(fs.readFileSync(path.resolve('studios.css'), 'utf8')).toContain('.preview-device');
      expect(committedCss).toContain('.dark');
    } finally {
      if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
    }
  });

  test('bottle and notebook preview surfaces render as vertical devices', async ({page})=>{
    await page.goto('/#/preview');
    const device=page.locator('#studio-preview-board .preview-device');
    const surface=page.locator('#studio-preview-surface');
    for(const name of ['bottle','notebook']){
      await surface.selectOption(name);
      const box=await device.boundingBox();
      expect(box.width).toBeGreaterThan(50);
      expect(box.height).toBeGreaterThan(box.width);
    }
  });

  test('Admin Dark Mode visibly applies dark background color', async ({ page }) => {
    await page.goto('/admin.html', { waitUntil: 'domcontentloaded' });
    if (await page.locator('#admin-lock-screen').isVisible()) {
      await page.fill('#admin-pin-input', '2121');
      await page.click('#admin-login-btn');
    }
    await page.waitForSelector('#admin-dashboard-app:not(.hidden)');

    const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.click('#admin-theme-toggle');
    await page.waitForTimeout(150);
    const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);

    expect(darkBg).not.toBe(lightBg);
    await expect(page.locator('html')).toHaveAttribute('data-theme','dark');

    // Toggle back to light
    await page.click('#admin-theme-toggle');
  });
});
