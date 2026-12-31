#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { toAlgocdkIndicator, toWorkerSource } from '../src/adapter/algocdk.mjs';
import { runHistorical } from '../src/engine/index.mjs';
import { banner } from '../src/cli/logo.mjs';

const PKG_REPO = 'keyadaniel56/algocdk-indicator-framework';
const PKG_NAME = '@algocdk/indicator-sdk';

function pkgMeta() {
  const p = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../package.json');
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function usage() {
  console.log(banner());
  console.log(`Usage: algocdk <command> [args]

Commands:
  create <name> [--dir <dir>]      Scaffold a pure-JS indicator project (includes AGENTS.md/SKILL.md)
  init [dir]                       Add AGENTS.md/SKILL.md/algocdk.d.ts to an existing indicator folder
  dev <indicator.js|.mjs> [--port 4173]  Local browser preview + hot reload
  info <indicator.js|.mjs>         Show indicator metadata
  validate <indicator.js|.mjs>     Validate Algocdk compatibility
  build <indicator.js|.mjs> --out <dir>  Build pure-JS Algocdk bundle
  test-smoke <indicator.js|.mjs>   Run deterministic smoke calculation
  update [--check]                 Update algocdk CLI to the latest release
  version                          Print installed version
  logo [--compact]                 Show Algocdk logo

Examples:
  algocdk create my-sma --dir ./my-sma
  algocdk init ./my-existing-indicator
  algocdk dev ./my-sma/src/indicator.js
  algocdk validate ./my-sma/src/indicator.js
  algocdk build ./my-sma/src/indicator.js --out ./my-sma/dist
  algocdk update`);
}

function arg(name, fallback = null) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] ?? fallback : fallback;
}

function ensureDir(p) { fs.mkdirSync(p, { recursive: true }); }

async function loadIndicator(file) {
  const full = path.resolve(process.cwd(), file);
  const mod = await import(pathToFileURL(full).href);
  const def = mod.default || mod.indicator || mod;
  if (!def || typeof def.calculate !== 'function' || !def.name) {
    throw new Error('Indicator module must export default indicator object (with name + calculate)');
  }
  return { def, full };
}

function sampleCandles(n = 120) {
  const out = [];
  let price = 100;
  for (let i = 0; i < n; i++) {
    const open = price;
    const close = price + Math.sin(i / 5) * 0.8 + (i % 3 === 0 ? 0.2 : -0.1);
    const high = Math.max(open, close) + 0.3;
    const low = Math.min(open, close) - 0.3;
    out.push({ time: 1700000000 + i * 60, open, high, low, close, volume: 100 + i });
    price = close;
  }
  return out;
}

function write(file, content) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, content);
  console.log(file);
}

function templateIndicator(name) {
  const safe = name.replace(/[^a-zA-Z0-9 _-]/g, '').trim() || 'My Indicator';
  return `/**
 * Pure JavaScript Algocdk indicator (no TypeScript).
 * VS Code autocomplete: types come from ../algocdk.d.ts + jsconfig.json.
 */

/** @type {import('../algocdk').AlgocdkIndicator} */
const indicator = {
  name: ${JSON.stringify(safe)},
  description: 'Custom indicator built for Algocdk.',
  version: '1.0.0',
  window: 1, // 1 = main chart overlay, 2 = separate pane
  color: '#00E5FF',
  lineWidth: 2,
  defaultParams: { period: 14 },

  /**
   * @param {import('../algocdk').Candle[]} data
   * @param {import('../algocdk').IndicatorParams} params
   * @returns {(number|null)[]}
   */
  calculate(data, params) {
    const period = Math.max(1, Number(params.period || 14));
    const out = new Array(data.length).fill(null);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      sum += Number(data[i].close);
      if (i >= period) sum -= Number(data[i - period].close);
      if (i >= period - 1) out[i] = sum / period;
    }
    return out;
  }
};

export default indicator;
`;
}

function templateTest(name) {
  return `import test from 'node:test';
import assert from 'node:assert/strict';
import indicator from '../src/indicator.js';

function makeCandles(n = 40) {
  return Array.from({ length: n }, (_, i) => ({ time: 1700000000 + i * 60, open: i + 1, high: i + 2, low: i, close: i + 1, volume: 1 }));
}

test(${JSON.stringify(name + ' has required fields')}, () => {
  assert.equal(typeof indicator.name, 'string');
  assert.equal(typeof indicator.calculate, 'function');
  assert.ok(indicator.window === 1 || indicator.window === 2);
});

test(${JSON.stringify(name + ' calculate() returns aligned array')}, () => {
  const candles = makeCandles();
  const out = indicator.calculate(candles, { ...(indicator.defaultParams || {}), period: 5 });
  assert.equal(out.length, candles.length);
  assert.equal(out[3], null);
  assert.equal(out[4], 3);
});
`;
}

function templateAgents() {
  return `# AGENTS.md — Algocdk Indicator Project

This folder is an **Algocdk custom indicator** project. Before editing any indicator code, read and follow **\`SKILL.md\`** in this folder.

## Non-negotiable rules
- Indicator must export a default object with \`name\` and \`calculate(data, params)\`.
- \`calculate(data, params)\` receives candle array \`[{time,open,high,low,close,volume?}]\` and must return an array of the **same length** as \`data\` (use \`null\` for warmup).
- \`window\`: \`1\` = main chart overlay, \`2\` = separate pane (oscillator).
- \`calculate\` runs in a Web Worker: **no** \`fetch\`, \`window\`, \`document\`, \`localStorage\`, timers, or non-deterministic side effects.
- Optional hooks: \`draw(ctx, values, pad, spacing, yFunc, params, visibleStartIdx)\`, \`getSignalAt(candles, index, params)\`, \`onTradeResult(result, params)\`.
- Keep logic deterministic; do not look ahead into future candles.

## Dev workflow
- Preview locally: \`algocdk dev ./src/indicator.js\` (opens browser, auto-reloads on save)
- Validate: \`algocdk validate ./src/indicator.js\`
- Build: \`algocdk build ./src/indicator.js --out ./dist\`

See **SKILL.md** for full contract, examples, and checklist.
`;
}

function templateReadme(name) {
  return `# ${name}

Pure-JavaScript Algocdk indicator project (no TypeScript).

## For AI / code assistants
Read **\`AGENTS.md\`** (and \`SKILL.md\`) before editing. They define the Algocdk indicator contract (\`calculate(data, params)\`, same-length output, worker constraints).

## 1. Open in VS Code
\`\`\`bash
code .
\`\`\`

## 2. Preview in browser (dev mode)
\`\`\`bash
algocdk dev ./src/indicator.js
# or: npm run dev
\`\`\`
Then open the printed local URL (default: http://127.0.0.1:4173). Edits to \`src/indicator.js\` auto-reload.

## 3. Edit
Edit \`src/indicator.js\`. Autocomplete works automatically via \`algocdk.d.ts\` + \`jsconfig.json\`.

## 4. Validate and build
\`\`\`bash
algocdk validate ./src/indicator.js
algocdk build ./src/indicator.js --out ./dist
\`\`\`

## 5. Load in Algocdk
Import \`dist/*.algocdk.js\` in Algocdk **Custom / My Indicators**.

## Notes
- Runtime format is pure JavaScript.
- \`calculate(data, params)\` must return an array with the same length as \`data\`.
- Use \`null\` for warmup bars.
`;
}

function parseVersion(v) {
  const m = String(v || '').trim().replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return m.slice(1).map(Number);
}

function cmpVersion(a, b) {
  const pa = parseVersion(a); const pb = parseVersion(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) { if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1; }
  return 0;
}

async function fetchLatestRelease() {
  const url = `https://api.github.com/repos/${PKG_REPO}/releases/latest`;
  const headers = { 'User-Agent': 'algocdk-cli', 'Accept': 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    let detail = '';
    try { const j = await res.json(); if (j && j.message) detail = `: ${j.message}`; } catch {}
    throw new Error(`Failed to check latest release (${res.status}${detail})`);
  }
  const rel = await res.json();
  const tag = rel.tag_name || rel.name || '';
  const version = String(tag).replace(/^v/, '');
  const asset = (rel.assets || []).find(a => typeof a.name === 'string' && a.name.endsWith('.tgz') && a.name.includes('algocdk-indicator-sdk'));
  if (!version) throw new Error('Latest release has no version tag');
  if (!asset?.browser_download_url) throw new Error(`Latest release ${tag} has no .tgz asset`);
  return { version, tag, assetName: asset.name, assetUrl: asset.browser_download_url };
}

function runNpmInstall(target, { ignoreScripts = false } = {}) {
  const npmExec = process.env.npm_execpath;
  const cmd = npmExec ? process.execPath : 'npm';
  const base = npmExec ? [npmExec, 'install', '-g'] : ['install', '-g'];
  if (ignoreScripts) base.push('--ignore-scripts');
  const args = [...base, target];
  const r = spawnSync(cmd, args, { stdio: 'inherit' });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`npm install failed (exit ${r.status})`);
}

async function downloadToTemp(url, filename) {
  const headers = { 'User-Agent': 'algocdk-cli' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`Failed to download release asset (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  const dest = path.join(os.tmpdir(), filename);
  fs.writeFileSync(dest, buf);
  return dest;
}

async function cmdUpdate() {
  const checkOnly = process.argv.includes('--check');
  const local = pkgMeta();
  let latest;
  try {
    latest = await fetchLatestRelease();
  } catch (e) {
    console.error(`Could not check for updates: ${e.message || e}`);
    console.error('You can update manually:');
    console.error(`  curl -L -O https://github.com/${PKG_REPO}/releases/latest/download/algocdk-indicator-sdk-<version>.tgz`);
    console.error('  npm install -g ./algocdk-indicator-sdk-<version>.tgz');
    process.exit(1);
  }
  const cmp = cmpVersion(local.version, latest.version);
  if (cmp === 0) {
    console.log(`algocdk is up to date (v${local.version}).`);
    return;
  }
  if (cmp > 0) {
    console.log(`Installed version (v${local.version}) is newer than latest release (v${latest.version}).`);
    return;
  }
  console.log(`Update available: v${local.version} -> v${latest.version}`);
  if (checkOnly) {
    console.log('Run: algocdk update');
    return;
  }
  console.log(`Downloading ${latest.assetName}...`);
  const tarball = await downloadToTemp(latest.assetUrl, latest.assetName);
  try {
    console.log(`Installing ${PKG_NAME}@${latest.version}...`);
    runNpmInstall(tarball, { ignoreScripts: true });
  } finally {
    try { fs.unlinkSync(tarball); } catch {}
  }
  console.log(`Updated algocdk to v${latest.version}.`);
  console.log(banner());
}

async function main() {
  const [,, cmd, nameOrFile] = process.argv;
  if (!cmd || cmd === '-h' || cmd === '--help') return usage();
  if (cmd === 'version' || cmd === '--version' || cmd === '-v') {
    console.log(pkgMeta().version);
    return;
  }
  if (cmd === 'logo') {
    console.log(banner({ compact: process.argv.includes('--compact'), columns: Number(arg('--cols', process.stdout.columns || 80)) }));
    return;
  }
  if (cmd === 'update') {
    await cmdUpdate();
    return;
  }

  if (cmd === 'init') {
    console.log(banner());
    const dir = path.resolve(process.cwd(), nameOrFile || '.');
    const sdkDts = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../algocdk.d.ts');
    const sdkSkill = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../SKILL.md');
    ensureDir(dir);
    if (!fs.existsSync(path.join(dir, 'AGENTS.md'))) write(path.join(dir, 'AGENTS.md'), templateAgents());
    else console.log('exists: ' + path.join(dir, 'AGENTS.md'));
    if (fs.existsSync(sdkSkill) && !fs.existsSync(path.join(dir, 'SKILL.md'))) fs.copyFileSync(sdkSkill, path.join(dir, 'SKILL.md'));
    if (fs.existsSync(sdkSkill)) console.log(path.join(dir, 'SKILL.md'));
    if (fs.existsSync(sdkDts) && !fs.existsSync(path.join(dir, 'algocdk.d.ts'))) fs.copyFileSync(sdkDts, path.join(dir, 'algocdk.d.ts'));
    if (fs.existsSync(sdkDts)) console.log(path.join(dir, 'algocdk.d.ts'));
    const jsconfigPath = path.join(dir, 'jsconfig.json');
    if (!fs.existsSync(jsconfigPath)) write(jsconfigPath, JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ES2022', moduleResolution: 'Bundler', checkJs: false, allowJs: true }, include: ['src/**/*.js', '*.js', 'algocdk.d.ts'] }, null, 2) + '\n');
    else console.log('exists: ' + jsconfigPath);
    console.log('Initialized Algocdk indicator AI/config files in ' + dir);
    console.log('Tip: tell your AI "Read AGENTS.md and SKILL.md before editing indicator code."');
    return;
  }

  if (cmd === 'create') {
    console.log(banner());
    const name = nameOrFile;
    if (!name) { console.error('Missing indicator name'); process.exit(2); }
    const dir = path.resolve(process.cwd(), arg('--dir', name.toLowerCase().replace(/[^a-z0-9]+/g, '-')));
    const sdkDts = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../algocdk.d.ts');
    const sdkSkill = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../SKILL.md');
    write(path.join(dir, 'src/indicator.js'), templateIndicator(name));
    write(path.join(dir, 'tests/indicator.test.mjs'), templateTest(name));
    write(path.join(dir, 'README.md'), templateReadme(name));
    write(path.join(dir, 'AGENTS.md'), templateAgents());
    write(path.join(dir, 'package.json'), JSON.stringify({
      name: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      version: '1.0.0',
      private: true,
      type: 'module',
      scripts: {
        dev: 'algocdk dev ./src/indicator.js',
        validate: 'algocdk validate ./src/indicator.js',
        'test:smoke': 'algocdk test-smoke ./src/indicator.js',
        build: 'algocdk build ./src/indicator.js --out ./dist',
        info: 'algocdk info ./src/indicator.js'
      }
    }, null, 2) + '\n');
    write(path.join(dir, 'algocdk.indicator.json'), JSON.stringify({ name, version: '1.0.0', entry: './src/indicator.js', engine: 'algocdk-indicator-sdk', runtime: 'pure-js' }, null, 2) + '\n');
    write(path.join(dir, 'jsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ES2022', moduleResolution: 'Bundler', checkJs: false, allowJs: true }, include: ['src/**/*.js', 'algocdk.d.ts'] }, null, 2) + '\n');
    try {
      if (fs.existsSync(sdkDts)) fs.copyFileSync(sdkDts, path.join(dir, 'algocdk.d.ts'));
    } catch {}
    try {
      if (fs.existsSync(sdkSkill)) fs.copyFileSync(sdkSkill, path.join(dir, 'SKILL.md'));
    } catch {}
    // Build a ready-to-load Algocdk bundle so the default indicator works immediately.
    try {
      const def = (await import(pathToFileURL(path.join(dir, 'src/indicator.js')).href)).default;
      const outDir = path.join(dir, 'dist');
      ensureDir(outDir);
      const base = (def.name || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'indicator';
      fs.writeFileSync(path.join(outDir, `${base}.algocdk.js`), toWorkerSource(def) + '\n');
      fs.writeFileSync(path.join(outDir, `${base}.manifest.json`), JSON.stringify({ name: def.name, version: def.version, window: def.window, defaultParams: def.defaultParams, source: 'src/indicator.js', format: 'algocdk-indicator-object-v1', runtime: 'pure-js' }, null, 2) + '\n');
      console.log(path.join(outDir, `${base}.algocdk.js`));
      console.log(path.join(outDir, `${base}.manifest.json`));
    } catch (e) {
      console.error('Warning: could not prebuild dist bundle:', e.message || e);
    }
    console.log(`Created ${name} in ${dir}`);
    return;
  }

  if (!nameOrFile) { usage(); process.exit(2); }
  const file = nameOrFile;

  if (cmd === 'dev') {
    const { startDevServer } = await import('../src/dev/server.mjs');
    const port = Number(arg('--port', process.env.PORT || 4173)) || 4173;
    const candles = arg('--candles', null);
    const { server } = await startDevServer({ file, port, candlesFile: candles });
    const shutdown = () => { try { server.close(() => process.exit(0)); } catch { process.exit(0); } };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    await new Promise(() => {});
  }

  if (cmd === 'info') {
    const { def } = await loadIndicator(file);
    console.log(JSON.stringify({ name: def.name, version: def.version, window: def.window, defaultParams: def.defaultParams, params: def.params?.map(p => ({ key: p.key, type: p.type, default: p.default })) }, null, 2));
    return;
  }

  if (cmd === 'validate') {
    const { def } = await loadIndicator(file);
    const errors = [];
    if (!def.name) errors.push('name missing');
    if (typeof def.calculate !== 'function') errors.push('calculate missing');
    if (!(def.window === 1 || def.window === 2)) errors.push('window must be 1 or 2');
    if (def.defaultParams && typeof def.defaultParams !== 'object') errors.push('defaultParams must be object');
    const candles = sampleCandles();
    const ind = toAlgocdkIndicator(def);
    const out = ind.calculate(candles, def.defaultParams || {});
    if (!Array.isArray(out)) errors.push('calculate output must be array');
    if (Array.isArray(out) && out.length !== candles.length) errors.push(`output length ${out.length} != candles length ${candles.length}`);
    const src = def.calculate.toString();
    for (const bad of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'localStorage', 'document.', 'window.', 'process.env']) {
      if (src.includes(bad)) errors.push(`calculate() contains disallowed API reference: ${bad}`);
    }
    if (errors.length) { console.error('INVALID'); for (const e of errors) console.error('- ' + e); process.exit(1); }
    console.log('OK');
    return;
  }

  if (cmd === 'build') {
    const { def, full } = await loadIndicator(file);
    const outDir = path.resolve(process.cwd(), arg('--out', 'dist'));
    ensureDir(outDir);
    const base = def.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'indicator';
    const bundle = toWorkerSource(def);
    const jsPath = path.join(outDir, `${base}.algocdk.js`);
    const metaPath = path.join(outDir, `${base}.manifest.json`);
    fs.writeFileSync(jsPath, bundle + '\n');
    fs.writeFileSync(metaPath, JSON.stringify({ name: def.name, version: def.version, window: def.window, defaultParams: def.defaultParams, paramLabels: def.paramLabels || {}, paramMeta: def.paramMeta || {}, source: path.basename(full), format: 'algocdk-indicator-object-v1', runtime: 'pure-js' }, null, 2) + '\n');
    console.log(jsPath);
    console.log(metaPath);
    return;
  }

  if (cmd === 'test-smoke') {
    const { def } = await loadIndicator(file);
    const candles = sampleCandles();
    const res = runHistorical(def, candles, def.defaultParams || {});
    const arr = res.output;
    const nonNull = arr.filter(v => v !== null).length;
    console.log(JSON.stringify({ name: res.indicator.name, bars: arr.length, nonNull, firstNonNull: arr.find(v => v !== null) ?? null, last: arr[arr.length - 1] ?? null }));
    return;
  }

  usage();
  process.exit(2);
}

main().catch(err => { console.error(err.message || err); process.exit(1); });
