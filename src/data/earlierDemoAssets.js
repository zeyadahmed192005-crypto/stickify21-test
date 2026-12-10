import { galleryMetadata } from './demoAssetArchive.js';
import { listLocalAssets, LocalAdapter } from './localAdapter.js';
import { normalizeOrderLines } from '../domain/orders.js';
import { sanitizeFilename } from '../utils/fileValidation.js';

const raster = /^data:(image\/(?:png|jpeg|webp));base64,/i;
const legacyAsset = /^(?:asset|orig|png)-\d+-[a-z0-9]+(?:-thumb)?$/;
const rows = value => Array.isArray(value) ? value : [];

function imageBlob(value) {
  const match = value.match(raster);
  const bytes = Uint8Array.from(atob(value.slice(match[0].length)), char => char.charCodeAt(0));
  return new Blob([bytes], { type: match[1].toLowerCase() });
}

export async function collectEarlierDemoAssets() {
  const [local, assets] = await Promise.all([LocalAdapter.exportData(), listLocalAssets()]);
  const files = [];
  const included = new Set();
  let skipped = 0;

  function add(name, source, gallery) {
    try {
      const blob = source instanceof Blob ? source : imageBlob(source);
      files.push({ name: sanitizeFilename(name || blob.name || 'Earlier demo file'), blob, gallery });
    } catch { skipped++; }
  }

  for (const row of rows(local.showcase)) {
    if (!raster.test(row?.image)) continue;
    const gallery = galleryMetadata(row);
    if (gallery) add(row.captionEn || row.id, row.image, gallery);
  }
  const otherImages = [...rows(local.products), ...rows(local.categories)]
    .map(row => [row?.image, row?.nameEn || row?.id]);
  const excluded = new Set();
  for (const order of rows(local.orders)) {
    if (!order || typeof order !== 'object') continue;
    if (order.demoCheckout === true) {
      otherImages.push([
        order.paymentProof || order.payment?.proofDataUrl || order.payment?.proof,
        'Demo payment receipt ' + order.id,
      ]);
    } else {
      excluded.add(order.paymentDetails?.proofAssetId);
      for (const line of normalizeOrderLines(order)) excluded.add(line.custom?.artworkId);
    }
  }
  for (const asset of assets) {
    if (legacyAsset.test(asset.id) && !excluded.has(asset.id)) add(asset.metadata?.name, asset.blob);
  }
  for (const [image, name] of otherImages) {
    if (!raster.test(image) || included.has(image)) continue;
    included.add(image);
    add(name, image);
  }
  return { files, skipped };
}
