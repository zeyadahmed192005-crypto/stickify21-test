import { compareSchemaVersions, CURRENT_SCHEMA_VERSION } from './migrations.js';

const collections = [
  'products', 'orders', 'categories', 'coupons', 'showcase', 'customRequests',
  'cart', 'assets',
];

/**
 * Validate and clone the input for a dry run. The legacy version and every
 * field remain intact until an explicit, versioned migration is approved.
 */
export function prepareLegacySnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.products)) {
    throw new TypeError('Snapshot products must be an array');
  }

  if (compareSchemaVersions(snapshot.schemaVersion ?? '0.0.0', CURRENT_SCHEMA_VERSION) > 0) {
    throw new RangeError('Snapshot version is newer than this application');
  }

  const counts = {};
  for (const key of collections) {
    if (!Object.hasOwn(snapshot, key)) continue;
    const records = snapshot[key];
    if (!Array.isArray(records) || records.some(record => !record || typeof record !== 'object' || Array.isArray(record))) {
      throw new TypeError('Invalid records in ' + key);
    }
    counts[key] = records.length;
    // Cart IDs can repeat for distinct variants. They are not record identities.
    if (key === 'cart') continue;
    const fields = key === 'products' ? ['id', 'sku'] : ['id'];
    for (const field of fields) {
      const values = records.map(record => record[field]).filter(value => value !== undefined && value !== '');
      if (values.length !== new Set(values).size) throw new TypeError('Duplicate ' + field + ' in ' + key);
    }
  }

  return { candidate: structuredClone(snapshot), counts };
}
