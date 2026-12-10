import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemoAssetArchive, readDemoAssetArchive } from '../src/data/demoAssetArchive.js';

test('a demo archive preserves exact file bytes and gallery metadata', async () => {
  const content = Uint8Array.of(0, 255, 137, 42);
  const source = new Blob([content], { type: 'image/png' });
  const file = createDemoAssetArchive([
    { name: 'test.png', blob: source, gallery: { id: 'sc-1', captionEn: 'Demo image' } },
    { name: 'test.pdf', blob: new Blob(['%PDF-1.4']) },
  ], 'http://localhost:3000');
  const [photo, pdf] = await readDemoAssetArchive(file);
  assert.deepEqual(new Uint8Array(await photo.blob.arrayBuffer()), content);
  assert.equal(photo.blob.type, 'image/png');
  assert.equal(photo.gallery.captionEn, 'Demo image');
  assert.equal(pdf.name, 'test.pdf');
  assert.equal(await pdf.blob.text(), '%PDF-1.4');
  await assert.rejects(readDemoAssetArchive(file.slice(0, file.size - 1)), /Invalid/);
  await assert.rejects(readDemoAssetArchive(new Blob([file, 'extra'])), /Invalid/);
  await assert.rejects(readDemoAssetArchive(new Blob(['{"app":"STICKIFY 21"}'])), /Invalid/);
});

