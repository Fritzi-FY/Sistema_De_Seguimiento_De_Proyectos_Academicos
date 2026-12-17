import { execSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import console from 'node:console';
import { pathToFileURL } from 'node:url';

const patterns = [
  { name: 'OpenRouter API key', regex: /sk-or-v1-[a-zA-Z0-9]{20,}/ },
  { name: 'Google API key', regex: /AIza[0-9A-Za-z\-_]{35}/ },
  { name: 'Private key block', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'GitHub PAT', regex: /ghp_[A-Za-z0-9]{36}/ },
  { name: 'Cloudflare API token', regex: /cfut_[A-Za-z0-9]{20,}/ },
  {
    name: 'PostgreSQL URI with non-synthetic password',
    regex:
      /postgres(?:ql)?:\/\/[^:\s]+:(?!ci-only|example|placeholder)[^@\s]{8,}@(?!127\.0\.0\.1|localhost)/i,
  },
];

export function scanContent(file, input) {
  let content = input;
  if (file.endsWith('.map')) {
    try {
      const map = JSON.parse(content);
      if (Array.isArray(map.sources) && Array.isArray(map.sourcesContent)) {
        const source = '../node_modules/jose/dist/webapi/key/import.js';
        const marker = '-----BEGIN ' + 'PRIVATE KEY-----';
        const literal = `pkcs8.indexOf("${marker}")`;
        map.sourcesContent = map.sourcesContent.map((item, index) =>
          map.sources[index] === source && typeof item === 'string'
            ? item.replaceAll(literal, 'pkcs8.indexOf([known PEM header literal])')
            : item,
        );
        content = JSON.stringify(map);
      }
    } catch {
      // Non-JSON files and malformed maps are still scanned unchanged.
    }
  }
  const findings = [];
  content.split(/\r?\n/).forEach((line, index) => {
    for (const rule of patterns) {
      if (rule.regex.test(line)) findings.push({ file, line: index + 1, rule: rule.name });
    }
  });
  return findings;
}

function run() {
  const files = execSync('git ls-files --cached --others --exclude-standard -z', {
    encoding: 'utf8',
  })
    .split('\0')
    .map((f) => f.trim())
    .filter(Boolean);
  function includeBuild(directory) {
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = join(directory, entry.name).replaceAll('\\', '/');
      if (entry.isSymbolicLink()) throw new Error(`Symlink in build directory: ${file}`);
      if (entry.isDirectory()) includeBuild(file);
      else if (!files.includes(file)) files.push(file);
    }
  }
  includeBuild('.qa-build');
  includeBuild('apps/web/dist');
  const findings = [];
  for (const file of files) {
    if (file === 'scripts/scan-secrets.mjs' || /\.(png|jpg|jpeg|svg|ico|woff2?|zip)$/i.test(file)) {
      continue;
    }
    let content;
    try {
      content = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    findings.push(...scanContent(file, content));
  }

  if (findings.length > 0) {
    console.error('Secret scan detected prohibited patterns:');
    for (const f of findings) {
      console.error(` - ${f.file}:${f.line} (${f.rule})`);
    }
    process.exit(1);
  }

  console.log(
    `Secret scan passed (${files.length} tracked and untracked paths considered, 0 findings; binary images and archives excluded).`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run();
