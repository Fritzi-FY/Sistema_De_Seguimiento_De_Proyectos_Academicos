import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import process from 'node:process';

const script = resolve('scripts/qa-artifact.mjs');

test('fingerprint is stable and detects changes to deployed assets', () => {
  const temporary = mkdtempSync(join(tmpdir(), 'is488-artifact-test-'));
  const normalized = resolve(temporary);
  if (
    !normalized.startsWith(resolve(tmpdir()) + sep) ||
    !normalized.split(sep).at(-1).startsWith('is488-artifact-test-')
  ) {
    throw new Error('Unsafe temporary directory');
  }
  let failure;
  try {
    mkdirSync(join(temporary, '.qa-build'), { recursive: true });
    mkdirSync(join(temporary, 'apps/api'), { recursive: true });
    mkdirSync(join(temporary, 'apps/web/dist'), { recursive: true });
    writeFileSync(join(temporary, '.qa-build/index.js'), 'worker');
    writeFileSync(join(temporary, 'apps/api/wrangler.qa.jsonc'), '{}');
    writeFileSync(join(temporary, 'apps/web/dist/index.html'), 'asset');
    const run = (operation) =>
      spawnSync(process.execPath, [script, operation], { cwd: temporary, encoding: 'utf8' });
    const created = run('create');
    assert.equal(created.status, 0);
    const manifest = JSON.parse(
      readFileSync(join(temporary, '.qa-build/artifact-manifest.json'), 'utf8'),
    );
    assert.match(created.stdout.trim(), /^[0-9a-f]{64}$/);
    assert.equal(manifest.files.length, 3);
    const verified = run('verify');
    assert.equal(verified.status, 0);
    assert.equal(verified.stdout, created.stdout);
    writeFileSync(join(temporary, 'apps/web/dist/index.html'), 'modified');
    assert.notEqual(run('verify').status, 0);
  } catch (error) {
    failure = error;
  } finally {
    try {
      rmSync(normalized, { recursive: true, force: true });
    } catch (error) {
      failure ??= error;
    }
  }
  if (failure) throw failure;
});
