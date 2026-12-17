import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import console from 'node:console';

const trackedFiles = execSync('git ls-files', { encoding: 'utf8' })
  .split(/\r?\n/)
  .map((f) => f.trim())
  .filter(Boolean);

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

const findings = [];
for (const file of trackedFiles) {
  if (file === 'scripts/scan-secrets.mjs' || /\.(png|jpg|jpeg|svg|ico|woff2?)$/i.test(file)) {
    continue;
  }
  let content;
  try {
    content = readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  const lines = content.split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const rule of patterns) {
      if (rule.regex.test(line)) {
        findings.push({ file, line: index + 1, rule: rule.name });
      }
    }
  });
}

if (findings.length > 0) {
  console.error('Secret scan detected prohibited patterns:');
  for (const f of findings) {
    console.error(` - ${f.file}:${f.line} (${f.rule})`);
  }
  process.exit(1);
}

console.log(`Secret scan passed (${trackedFiles.length} tracked files checked, 0 findings).`);
