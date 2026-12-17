import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scanContent } from './scan-secrets.mjs';

const header = '-----BEGIN ' + 'PRIVATE KEY-----';
const footer = '-----END ' + 'PRIVATE KEY-----';
const literal = `if (pkcs8.indexOf("${header}") !== 0) throw new TypeError();`;
const source = '../node_modules/jose/dist/webapi/key/import.js';
const sourceMap = (name, content) => JSON.stringify({ sources: [name], sourcesContent: [content] });

test('allows only the confirmed jose header expression in its source map', () => {
  assert.deepEqual(scanContent('worker.js.map', sourceMap(source, literal)), []);
  assert.equal(scanContent('worker.js.map', sourceMap('../other.js', literal)).length, 1);
  assert.equal(scanContent('source.js', literal).length, 1);
});

test('rejects private key material even alongside the allowed literal', () => {
  const privateKey = `${header}\n${'A'.repeat(64)}\n${footer}`;
  assert.equal(
    scanContent('worker.js.map', sourceMap(source, `${literal}\n${privateKey}`)).length,
    1,
  );
  assert.equal(scanContent('secret.txt', privateKey).length, 1);
});

test('continues detecting other credentials in source maps', () => {
  const token = 'sk-or-' + 'v1-' + 'x'.repeat(40);
  assert.equal(scanContent('worker.js.map', sourceMap(source, `${literal}\n${token}`)).length, 1);
});
