/* global window */
import assert from 'node:assert/strict';
import process from 'node:process';
import console from 'node:console';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const diagramsDir = resolve(root, 'docs/architecture-diagrams');
const outDir = join(diagramsDir, 'rendered');
mkdirSync(outDir, { recursive: true });

const playwrightModule =
  process.env.IS488_PLAYWRIGHT_MODULE ??
  'C:/Users/fritz/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
function resolveChromiumExecutable() {
  if (process.env.IS488_CHROMIUM_EXECUTABLE) return process.env.IS488_CHROMIUM_EXECUTABLE;
  const localAppData = process.env.LOCALAPPDATA;
  const candidates = [
    localAppData ? join(localAppData, 'ms-playwright/chromium-1228/chrome-win64/chrome.exe') : null,
    localAppData
      ? join(
          localAppData,
          'ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-win64/chrome-headless-shell.exe',
        )
      : null,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p));
}
const chromiumExecutable = resolveChromiumExecutable();

const { chromium } = await import(pathToFileURL(playwrightModule).href);
const files = readdirSync(diagramsDir)
  .filter((f) => f.endsWith('.mmd'))
  .sort();
assert.ok(files.length > 0, 'No .mmd files found');

let browser;
try {
  browser = await chromium.launch({
    headless: true,
    ...(chromiumExecutable ? { executablePath: chromiumExecutable } : {}),
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  await page.setContent(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  body { margin: 0; padding: 24px; background: #ffffff; font-family: system-ui, sans-serif; }
  #canvas { display: block; width: 1400px; background: #ffffff; }
  #canvas svg { width: 100%; height: auto; }
</style>
<script type="module">
  import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
  mermaid.initialize({ startOnLoad: false, theme: 'default', securityLevel: 'loose', flowchart: { useMaxWidth: false }, sequence: { useMaxWidth: false }, er: { useMaxWidth: false } });
  window.renderDiagram = async (id, code) => {
    const { svg } = await mermaid.render(id, code);
    const el = document.getElementById('canvas');
    el.innerHTML = svg;
    const svgEl = el.querySelector('svg');
    if (svgEl) {
      svgEl.style.maxWidth = 'none';
      const vb = svgEl.getAttribute('viewBox');
      if (vb) {
        const parts = vb.trim().split(new RegExp('[\\s,]+')).map(Number);
        if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
          const targetW = Math.max(1000, Math.min(1800, Math.ceil(parts[2] * 1.4)));
          const targetH = Math.ceil((parts[3] / parts[2]) * targetW);
          el.style.width = targetW + 'px';
          svgEl.setAttribute('width', String(targetW));
          svgEl.setAttribute('height', String(targetH));
        }
      }
    }
    return el.innerHTML;
  };
</script>
</head>
<body><div id="canvas"></div></body>
</html>`);

  await page.waitForFunction(() => typeof window.renderDiagram === 'function', null, {
    timeout: 20000,
  });

  const manifest = [];
  for (const file of files) {
    const name = file.replace(/\.mmd$/, '');
    const code = readFileSync(join(diagramsDir, file), 'utf8');
    const svg = await page.evaluate(async ({ id, source }) => window.renderDiagram(id, source), {
      id: 'diag_' + name.replace(/[^a-z0-9]/gi, '_'),
      source: code,
    });
    assert.ok(svg.includes('<svg'), `SVG invalid for ${file}`);

    const svgPath = join(outDir, `${name}.svg`);
    const pngPath = join(outDir, `${name}.png`);
    writeFileSync(svgPath, svg, 'utf8');

    const box = await page.locator('#canvas svg').boundingBox();
    assert.ok(box && box.width > 50 && box.height > 50, `Invalid boundingBox for ${file}`);
    await page.setViewportSize({
      width: Math.max(1200, Math.ceil(box.width + 64)),
      height: Math.max(800, Math.ceil(box.height + 64)),
    });
    await page.locator('#canvas').screenshot({ path: pngPath });

    manifest.push({
      source: `docs/architecture-diagrams/${file}`,
      svg: `docs/architecture-diagrams/rendered/${name}.svg`,
      png: `docs/architecture-diagrams/rendered/${name}.png`,
      width: Math.round(box.width),
      height: Math.round(box.height),
    });
    console.log(`Rendered ${name} (${Math.round(box.width)}x${Math.round(box.height)})`);
  }

  writeFileSync(
    join(outDir, 'manifest.json'),
    JSON.stringify({ at: new Date().toISOString(), diagrams: manifest }, null, 2) + '\n',
  );
} finally {
  if (browser) await browser.close();
}
