import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareLegacySnapshot } from '../src/data/migrationPreview.js';

test('prepares a detached legacy candidate without altering records or inventing prices', () => {
  const source = {
    schemaVersion: '2.1.0',
    products: [{ id: 'one', sku: 'A', finish: 'holographic', artwork: 'custom-1' }],
    orders: [{ id: 'order-1', total: 49.99, status: 'ready', extra: true }],
    customRequests: [{ id: 'request-1' }],
    categories: [{ id: 'legacy' }],
    futureField: { owner: true },
  };
  const { candidate, counts } = prepareLegacySnapshot(source);
  assert.deepEqual(candidate, source);
  assert.deepEqual(prepareLegacySnapshot(candidate), { candidate, counts });
  assert.equal(counts.products, 1);
  candidate.products[0].finish = 'glossy';
  assert.equal(source.products[0].finish, 'holographic');
  assert.ok(!('price' in source.products[0]));
});

test('accepts unversioned input and rejects ambiguous, malformed or newer snapshots', () => {
  assert.equal(prepareLegacySnapshot({ products: [] }).counts.products, 0);
  const valid = { id: 'original', sku: 'A' };
  assert.throws(() => prepareLegacySnapshot({ schemaVersion: '10.0.0', products: [] }), /version/i);
  assert.throws(() => prepareLegacySnapshot({ schemaVersion: 'v2', products: [] }), /version/i);
  assert.throws(() => prepareLegacySnapshot({ products: [valid, { id: 'two', sku: 'A' }] }), /duplicate/i);
  assert.throws(() => prepareLegacySnapshot({ products: [], orders: {} }), /orders/i);
  assert.throws(() => prepareLegacySnapshot({ products: [null] }), /products/i);
});
