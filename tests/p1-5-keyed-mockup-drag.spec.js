import { test, expect } from '@playwright/test';

test('preview keeps the placed element stable while position, rotation and scale change',async({page})=>{
  await page.goto('/#/preview');
  await page.locator('[data-preview-product=stk-anm-15]').click();
  const sticker=page.locator('#studio-placed-sticker');
  await sticker.scrollIntoViewIfNeeded();
  await sticker.evaluate(node=>window.previewFixtureNode=node);
  const initial=await sticker.evaluate(node=>({
    x:node.style.getPropertyValue('--x'), transform:getComputedStyle(node).transform
  }));
  const box=await sticker.boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width/2+30,box.y+box.height/2+18,{steps:5});
  await page.mouse.up();
  await expect.poll(()=>sticker.evaluate(node=>node.style.getPropertyValue('--x'))).not.toBe(initial.x);
  await page.locator('#studio-preview-rotate').press('ArrowRight');
  await page.locator('#studio-preview-scale').press('ArrowRight');
  const current=await sticker.evaluate(node=>({
    same:node===window.previewFixtureNode,transform:getComputedStyle(node).transform
  }));
  expect(current.same).toBe(true);
  expect(current.transform).not.toBe(initial.transform);
});
