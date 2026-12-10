import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

test('snapshot transport preserves large numeric JSON text and rejects truncation or weaker isolation', async () => {
  // Parsing a row as a JS object would round the identifier and lose decimal scale.
  const { decodeCapture, fingerprint, validateSnapshot } = await import('../scripts/public-snapshot.mjs');
  const text = '{"id":9007199254740993,"amount":12345678901234567890.1200}';
  const md5 = createHash('md5').update(text).digest('hex');
  const snapshot = {
    format: 'patchwork-public-v1',
    read_only: 'on', isolation: 'repeatable read', role: 'postgres',
    tables: [{ name: 'precision_probe', count: '1', md5, rows: [text] }],
    unsupported: [],
  };
  const decoded = decodeCapture(JSON.stringify({ rows: [{ snapshot_text: JSON.stringify(snapshot) }], boundary: 'fixture', warning: 'fixture' }));
  assert.equal(decoded.tables[0].rows[0], text);
  assert.equal(fingerprint([text]), md5);
  assert.doesNotThrow(() => validateSnapshot(decoded));
  assert.throws(() => validateSnapshot({ ...decoded, tables: [{ ...decoded.tables[0], count: '2' }] }), /count/i);
  assert.throws(() => validateSnapshot({ ...decoded, tables: [{ ...decoded.tables[0], rows: [text.replace('0993', '0992')] }] }), /fingerprint/i);
  assert.throws(() => validateSnapshot({ ...decoded, isolation: 'read committed' }), /isolation/i);
  assert.throws(() => validateSnapshot({ ...decoded, unsupported: ['materialized view'] }), /unsupported/i);
  assert.throws(() => decodeCapture('{"rows":[]}' ), /envelope/i);
  assert.throws(() => decodeCapture('{"rows":[{"snapshot_text":{}}]}' ), /text/i);
  assert.notEqual(fingerprint([text, text]), md5, 'duplicate rows must contribute to fingerprint');
  assert.equal(fingerprint(['é', 'z']), fingerprint(['z', 'é']), 'row order must not affect fingerprint');
});
