import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import console from 'node:console';

const root = process.cwd();
const evidence = join('evidence', `epic-010-final-d-local-${Date.now()}`);
if (existsSync(evidence)) throw new Error('Evidence destination already exists');
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const result = spawnSync(process.execPath, ['tests/e2e/critical-flows.e2e.mjs'], {
  cwd: root,
  env: {
    ...process.env,
    IS488_PLAYWRIGHT_MODULE: join(root, 'node_modules/playwright/index.mjs'),
    IS488_E2E_EVIDENCE_DIR: evidence,
    ...(existsSync(edge) ? { IS488_CHROMIUM_EXECUTABLE: edge } : {}),
  },
  stdio: 'inherit',
});
console.log(`Evidence: ${evidence}`);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
