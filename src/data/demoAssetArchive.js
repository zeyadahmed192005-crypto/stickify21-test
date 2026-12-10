import { isDemoAssetSource } from './demoAssetSource.js';

const format = 'STICKIFY 21 demo assets v1';
const headerLimit = 2 * 1024 * 1024;
const invalid = () => new Error('Invalid STICKIFY 21 demo asset archive.');

export function createDemoAssetArchive(files, source) {
  if (!isDemoAssetSource(source)) throw invalid();
  const entries = files.map(({ name, blob, gallery }) => ({ name, type: blob.type, size: blob.size, gallery }));
  const header = new TextEncoder().encode(JSON.stringify({ format, source, entries }));
  if (header.length > headerLimit) throw new Error('This demo asset archive has too many entries.');
  const prefix = new DataView(new ArrayBuffer(4));
  prefix.setUint32(0, header.length);
  return new Blob([prefix.buffer, header, ...files.map(({ blob }) => blob)]);
}

export async function readDemoAssetArchive(file) {
  if (file.size < 4) throw invalid();
  const length = new DataView(await file.slice(0, 4).arrayBuffer()).getUint32(0);
  if (!length || length > headerLimit || length + 4 > file.size) throw invalid();
  let header;
  try { header = JSON.parse(await file.slice(4, length + 4).text()); }
  catch { throw invalid(); }
  if (header?.format !== format || !isDemoAssetSource(header.source) || !Array.isArray(header.entries)) throw invalid();
  let offset = length + 4;
  const files = header.entries.map(entry => {
    if (!entry || typeof entry.name !== 'string' || entry.name.length > 180 || typeof entry.type !== 'string'
      || !Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > file.size - offset) throw invalid();
    const blob = file.slice(offset, offset + entry.size, entry.type);
    offset += entry.size;
    const gallery = entry.gallery && galleryMetadata(entry.gallery);
    if (entry.gallery && !gallery) throw invalid();
    return { name: entry.name, blob, gallery };
  });
  if (offset !== file.size) throw invalid();
  return files;
}

export function galleryMetadata(row) {
  if (typeof row.id !== 'string' || !row.id.trim() || row.id.length > 180) return null;
  const text = (value, max = 500) => typeof value === 'string' ? value.slice(0, max) : '';
  return {
    id: row.id, captionEn: text(row.captionEn), captionAr: text(row.captionAr), deviceTag: text(row.deviceTag, 40),
    consent: row.consent === true, active: row.active === true,
    status: ['approved', 'rejected'].includes(row.status) ? row.status : 'pending',
    consentAt: text(row.consentAt, 40) || null,
  };
}
