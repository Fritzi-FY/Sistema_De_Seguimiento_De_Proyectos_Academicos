import { createHash } from 'node:crypto';
import process from 'node:process';
import console from 'node:console';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve, relative, join } from 'node:path';

const root = process.cwd();
const manifestPath = resolve(root, '.qa-build/artifact-manifest.json');
const hash = (data) => createHash('sha256').update(data).digest('hex');

async function filesUnder(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error('Symlinks are not allowed in deployment assets');
      return entry.isDirectory() ? filesUnder(path) : [path];
    }),
  );
  return nested.flat();
}

async function manifest() {
  const paths = [
    resolve(root, '.qa-build/index.js'),
    resolve(root, 'apps/api/wrangler.qa.jsonc'),
    ...(await filesUnder(resolve(root, 'apps/web/dist'))),
  ];
  const entries = await Promise.all(
    paths.map(async (path) => ({
      path: relative(root, path).replaceAll('\\', '/'),
      sha256: hash(await readFile(path)),
    })),
  );
  entries.sort((a, b) => a.path.localeCompare(b.path, 'en'));
  const digest = hash(JSON.stringify(entries));
  return { sha256: digest, files: entries };
}

const actual = await manifest();
if (process.argv[2] === 'create') {
  await writeFile(manifestPath, JSON.stringify(actual, null, 2) + '\n');
} else if (process.argv[2] === 'verify') {
  const expected = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new Error('QA artifact fingerprint changed');
} else throw new Error('Expected create or verify');
console.log(actual.sha256);
