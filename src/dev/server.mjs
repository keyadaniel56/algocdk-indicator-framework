import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { toWorkerSource, toAlgocdkIndicator } from '../adapter/algocdk.mjs';
import { banner } from '../cli/logo.mjs';

function sampleCandles(n = 240) {
  const out = [];
  let price = 100;
  for (let i = 0; i < n; i++) {
    const open = price;
    const drift = Math.sin(i / 9) * 0.6 + Math.cos(i / 4) * 0.15;
    const close = open + drift + ((i % 7) - 3) * 0.03;
    const high = Math.max(open, close) + 0.35 + (i % 5) * 0.02;
    const low = Math.min(open, close) - 0.35 - (i % 4) * 0.02;
    const volume = 100 + (i % 20) * 7;
    out.push({ time: 1700000000 + i * 60, open, high, low, close, volume });
    price = close;
  }
  return out;
}

function loadCandlesFile(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const parsed = JSON.parse(raw);
  const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.candles) ? parsed.candles : null);
  if (!arr) throw new Error('Candles JSON must be an array or { candles: [...] }');
  return arr.map((c, i) => ({
    time: Number(c.time ?? c.t ?? (1700000000 + i * 60)),
    open: Number(c.open ?? c.o),
    high: Number(c.high ?? c.h),
    low: Number(c.low ?? c.l),
    close: Number(c.close ?? c.c),
    volume: Number(c.volume ?? c.v ?? 0),
  }));
}

async function loadIndicator(file) {
  const full = path.resolve(process.cwd(), file);
  const mod = await import(pathToFileURL(full).href + `?t=${Date.now()}`);
  const def = mod.default || mod.indicator || mod;
  if (!def || typeof def.calculate !== 'function' || !def.name) {
    throw new Error('Indicator module must export default indicator object (with name + calculate)');
  }
  return { def, full };
}

function htmlPage() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Algocdk Indicator Dev Preview</title>
  <style>
    :root { --bg:#0b0f14; --panel:#121923; --muted:#8aa0b6; --text:#e6eef7; --line:#223042; --accent:#00e5ff; --good:#00ff88; --bad:#ff6b6b; }
    * { box-sizing: border-box; }
    body { margin:0; font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background:var(--bg); color:var(--text); }
    header { padding:14px 18px; border-bottom:1px solid var(--line); display:flex; gap:16px; align-items:center; justify-content:space-between; flex-wrap:wrap; }
    .title { font-weight:700; font-size:16px; }
    .sub { color:var(--muted); font-size:12px; }
    .status { font-size:12px; padding:4px 10px; border-radius:999px; background:#16202b; border:1px solid var(--line); }
    .status.ok { color:var(--good); } .status.err { color:var(--bad); }
    main { padding:14px 18px; display:grid; grid-template-columns: 320px 1fr; gap:14px; }
    @media (max-width: 900px) { main { grid-template-columns: 1fr; } }
    .card { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:12px; }
    .card h3 { margin:0 0 10px 0; font-size:13px; color:#cfe3f7; }
    label { display:block; font-size:12px; color:var(--muted); margin:8px 0 4px; }
    input, select { width:100%; padding:7px 8px; border-radius:6px; border:1px solid #2a3a50; background:#0e151d; color:var(--text); }
    button { margin-top:10px; padding:8px 10px; border-radius:6px; border:1px solid #2a3a50; background:#162334; color:var(--text); cursor:pointer; }
    button:hover { border-color:#3a5575; }
    .meta { font-size:12px; color:var(--muted); line-height:1.7; }
    .meta b { color:#d7e7f7; }
    canvas { width:100%; height:520px; display:block; background:#0a0f15; border-radius:8px; border:1px solid var(--line); }
    #err { white-space:pre-wrap; color:#ff9b9b; font-size:12px; margin-top:8px; display:none; }
    .row { display:flex; gap:8px; align-items:center; }
    .row > * { flex:1; }
    .pill { font-size:11px; color:var(--muted); }
  </style>
</head>
<body>
  <header>
    <div>
      <div class="title">Algocdk Indicator Dev Preview</div>
      <div class="sub">Local browser preview (auto-reloads on save). Uses the same <code>calculate(data, params)</code> contract as Algocdk.</div>
    </div>
    <div class="row" style="flex:0 0 auto; gap:10px;">
      <span id="status" class="status">connecting...</span>
      <span id="file" class="pill"></span>
    </div>
  </header>
  <main>
    <section class="card">
      <h3>Indicator</h3>
      <div class="meta" id="meta">Loading...</div>
      <h3 style="margin-top:14px;">Params</h3>
      <div id="params"></div>
      <div class="row">
        <button id="apply">Apply params</button>
        <button id="reset">Reset</button>
      </div>
      <div id="err"></div>
      <p class="meta" style="margin-top:12px;">Tip: edit your indicator file and save; preview updates automatically.</p>
    </section>
    <section class="card">
      <div class="row" style="margin-bottom:8px;">
        <h3 style="margin:0;">Chart Preview</h3>
        <span class="pill" id="info"></span>
      </div>
      <canvas id="c" width="1400" height="520"></canvas>
      <div class="meta" style="margin-top:8px;">Candles: synthetic OHLC sample (or --candles JSON). Line = indicator output. <span id="drawNote"></span></div>
    </section>
  </main>
<script>
(() => {
  const $ = (id) => document.getElementById(id);
  const statusEl = $('status'), metaEl = $('meta'), paramsEl = $('params'), errEl = $('err');
  const infoEl = $('info'), drawNote = $('drawNote'), fileEl = $('file');
  const canvas = $('c');
  const ctx = canvas.getContext('2d');
  let state = { meta: null, candles: [], indicator: null, params: {} };

  function setStatus(ok, msg) { statusEl.className = 'status ' + (ok ? 'ok' : 'err'); statusEl.textContent = msg; }
  function showErr(e) { errEl.style.display = e ? 'block' : 'none'; errEl.textContent = e || ''; }
  function esc(s){ return String(s).replace(/[&<>\"]/g, m=>({ '&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;' }[m])); }

  function renderMeta(meta) {
    fileEl.textContent = meta.file || '';
    metaEl.innerHTML = '<div><b>Name:</b> ' + esc(meta.name) + '</div>'
      + '<div><b>Window:</b> ' + esc(meta.window) + ' ' + (Number(meta.window)===2?'(separate pane)':'(main chart overlay)') + '</div>'
      + '<div><b>Version:</b> ' + esc(meta.version || 'n/a') + '</div>'
      + '<div><b>Color:</b> <span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:' + esc(meta.color||'#0f0') + ';vertical-align:middle"></span> ' + esc(meta.color || '') + '</div>'
      + '<div><b>calculate:</b> calculate(data, params) → same-length array</div>'
      + '<div><b>draw():</b> ' + (meta.hasDraw ? 'yes (called on preview canvas)' : 'no') + '</div>'
      + '<div><b>getSignalAt():</b> ' + (meta.hasSignal ? 'yes' : 'no') + '</div>';
  }

  function buildParams(meta) {
    paramsEl.innerHTML = '';
    const defs = Array.isArray(meta.params) ? meta.params.slice() : [];
    const defaults = meta.defaultParams || {};
    if (!defs.length && Object.keys(defaults).length) {
      for (const [k,v] of Object.entries(defaults)) defs.push({ key:k, type: typeof v === 'number' ? 'number':'string', default:v });
    }
    if (!defs.length) { paramsEl.innerHTML = '<div class="meta">No params.</div>'; return; }
    for (const def of defs) {
      const key = def.key;
      const label = document.createElement('label');
      label.textContent = (def.label || key) + ' (' + key + ')';
      let input;
      if (def.type === 'boolean') {
        input = document.createElement('select');
        input.innerHTML = '<option value="true">true</option><option value="false">false</option>';
        input.value = String(defaults[key] ?? def.default ?? false);
      } else if (def.type === 'enum' && Array.isArray(def.options)) {
        input = document.createElement('select');
        for (const opt of def.options) { const o = document.createElement('option'); o.value = String(opt); o.textContent = String(opt); input.appendChild(o); }
        input.value = String(defaults[key] ?? def.default ?? def.options[0] ?? '');
      } else {
        input = document.createElement('input');
        if (def.type === 'number' || typeof (defaults[key] ?? def.default) === 'number') {
          input.type = 'number';
          if (def.min != null) input.min = String(def.min);
          if (def.max != null) input.max = String(def.max);
          if (def.step != null) input.step = String(def.step);
          input.value = String(defaults[key] ?? def.default ?? 0);
        } else {
          input.type = 'text';
          input.value = String(defaults[key] ?? def.default ?? '');
        }
      }
      input.dataset.key = key;
      input.dataset.type = def.type || (typeof (defaults[key] ?? def.default));
      paramsEl.appendChild(label);
      paramsEl.appendChild(input);
    }
  }

  function readParams(meta) {
    const out = { ...(meta.defaultParams || {}) };
    paramsEl.querySelectorAll('[data-key]').forEach(el => {
      const k = el.dataset.key; const t = el.dataset.type; const v = el.value;
      if (t === 'number') out[k] = Number(v);
      else if (t === 'boolean') out[k] = v === 'true';
      else out[k] = v;
    });
    for (const [k,v] of Object.entries(meta.defaultParams||{})) { if (typeof v === 'number' && out[k] !== undefined) out[k] = Number(out[k]); }
    return out;
  }

  function yScale(min, max, top, bottom) {
    if (!(max > min)) { max = min + 1; }
    return (v) => bottom - ((v - min) / (max - min)) * (bottom - top);
  }

  function drawChart() {
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0,0,W,H);
    ctx.fillStyle = '#0a0f15'; ctx.fillRect(0,0,W,H);
    const candles = state.candles;
    if (!candles.length) return;
    const padL = 55, padR = 15, padT = 15, padB = 25;
    const n = candles.length;
    const spacing = (W - padL - padR) / Math.max(1, n);
    const cw = Math.max(1, spacing * 0.6);

    let values = [];
    let err = null;
    try {
      values = state.indicator.calculate(candles, { ...(state.params || {}) });
      if (!Array.isArray(values)) throw new Error('calculate() did not return an array');
    } catch (e) { err = e && e.message ? e.message : String(e); values = []; }
    showErr(err);
    if (err) setStatus(false, 'calc error');

    const windowMode = Number(state.meta.window || 1);
    let priceMin = Infinity, priceMax = -Infinity;
    for (const c of candles) { priceMin = Math.min(priceMin, c.low); priceMax = Math.max(priceMax, c.high); }
    let indMin = Infinity, indMax = -Infinity;
    for (const v of values) { if (v == null || !Number.isFinite(Number(v))) continue; const nv=Number(v); indMin=Math.min(indMin,nv); indMax=Math.max(indMax,nv); }

    const mainTop = padT, mainBottom = windowMode === 2 ? H * 0.62 : H - padB;
    const paneTop = H * 0.68, paneBottom = H - padB;
    const yPrice = yScale(priceMin, priceMax, mainTop, mainBottom);

    ctx.strokeStyle = '#16202b'; ctx.lineWidth = 1;
    for (let g=0; g<=4; g++) { const y = mainTop + (g/4)*(mainBottom-mainTop); ctx.beginPath(); ctx.moveTo(padL,y); ctx.lineTo(W-padR,y); ctx.stroke(); }

    for (let i=0;i<n;i++) {
      const c = candles[i]; const x = padL + i*spacing + spacing/2;
      const up = c.close >= c.open;
      ctx.strokeStyle = up ? '#3fb950' : '#f85149';
      ctx.fillStyle = up ? '#3fb950' : '#f85149';
      ctx.beginPath(); ctx.moveTo(x, yPrice(c.high)); ctx.lineTo(x, yPrice(c.low)); ctx.stroke();
      const y1 = yPrice(c.open), y2 = yPrice(c.close);
      const top = Math.min(y1,y2), bh = Math.max(1, Math.abs(y2-y1));
      ctx.fillRect(x - cw/2, top, cw, bh);
    }

    const color = (state.meta && state.meta.color) || '#00E5FF';
    if (windowMode !== 2) {
      const outOfRange = Number.isFinite(indMin) && Number.isFinite(indMax) && (indMax < priceMin*0.2 || indMin > priceMax*5);
      const yInd = outOfRange ? yScale(indMin, indMax, mainTop + 10, mainTop + (mainBottom-mainTop)*0.35) : yPrice;
      if (outOfRange) { ctx.fillStyle='#8aa0b6'; ctx.fillText('(indicator scaled to inset)', padL+6, mainTop+12); }
      ctx.strokeStyle = color; ctx.lineWidth = Number(state.meta.lineWidth||2); ctx.beginPath();
      let started=false;
      for (let i=0;i<n;i++){ const v=values[i]; if(v==null||!Number.isFinite(Number(v))){started=false; continue;} const x=padL+i*spacing+spacing/2; const y=yInd(Number(v)); if(!started){ctx.moveTo(x,y); started=true;} else ctx.lineTo(x,y); }
      ctx.stroke();
    } else {
      ctx.strokeStyle='#223042'; ctx.beginPath(); ctx.moveTo(padL,paneTop-6); ctx.lineTo(W-padR,paneTop-6); ctx.stroke();
      const pmin = Number.isFinite(indMin) ? indMin : 0;
      const pmax = Number.isFinite(indMax) ? indMax : 1;
      const yInd = yScale(pmin, pmax, paneTop, paneBottom);
      ctx.fillStyle='#8aa0b6'; ctx.font='11px sans-serif';
      ctx.fillText(pmax.toFixed(2), 4, paneTop+10); ctx.fillText(pmin.toFixed(2), 4, paneBottom);
      ctx.strokeStyle = color; ctx.lineWidth = Number(state.meta.lineWidth||2); ctx.beginPath();
      let started=false;
      for (let i=0;i<n;i++){ const v=values[i]; if(v==null||!Number.isFinite(Number(v))){started=false; continue;} const x=padL+i*spacing+spacing/2; const y=yInd(Number(v)); if(!started){ctx.moveTo(x,y); started=true;} else ctx.lineTo(x,y); }
      ctx.stroke();
    }

    ctx.fillStyle = '#8aa0b6'; ctx.font = '11px sans-serif';
    for (let g=0; g<=4; g++) { const v = priceMax - (g/4)*(priceMax-priceMin); const y = mainTop + (g/4)*(mainBottom-mainTop); ctx.fillText(v.toFixed(2), 4, y+4); }

    drawNote.textContent = '';
    if (state.indicator && typeof state.indicator.draw === 'function') {
      try {
        ctx.save();
        const yFn = (v) => yPrice(Number(v));
        state.indicator.draw(ctx, values, padL, spacing, yFn, { ...(state.params||{}) }, 0);
        ctx.restore();
        drawNote.textContent = 'Custom draw() rendered.';
      } catch (e) {
        ctx.restore();
        drawNote.textContent = 'draw() error: ' + (e && e.message ? e.message : String(e));
      }
    }

    const last = [...values].reverse().find(v => v != null && Number.isFinite(Number(v)));
    infoEl.textContent = 'bars: ' + n + ' | last value: ' + (last == null ? 'null' : Number(last).toFixed(6));
  }

  async function loadBundle() {
    const r = await fetch('/api/bundle?t=' + Date.now(), { cache: 'no-store' });
    const src = await r.text();
    if (!r.ok) throw new Error(src || ('HTTP ' + r.status));
    const factory = new Function(src + '; return (typeof indicator !== "undefined" ? indicator : null);');
    const ind = factory();
    if (!ind || typeof ind.calculate !== 'function') throw new Error('Bundle did not produce an indicator with calculate()');
    state.indicator = ind;
    return ind;
  }

  async function loadMetaAndData() {
    const r = await fetch('/api/meta?t=' + Date.now(), { cache: 'no-store' });
    const meta = await r.json();
    if (!r.ok) throw new Error(meta.error || 'Failed to load meta');
    state.meta = meta;
    state.candles = meta.candles || [];
    renderMeta(meta);
    const prev = { ...(state.params || {}) };
    buildParams(meta);
    paramsEl.querySelectorAll('[data-key]').forEach(el => { if (prev[el.dataset.key] !== undefined) el.value = String(prev[el.dataset.key]); });
    state.params = readParams(meta);
  }

  async function reloadAll() {
    try {
      setStatus(true, 'reloading...');
      await loadMetaAndData();
      await loadBundle();
      state.params = readParams(state.meta);
      drawChart();
      setStatus(true, 'ready');
      showErr('');
    } catch (e) {
      setStatus(false, 'error');
      showErr(e && e.message ? e.message : String(e));
    }
  }

  $('apply').addEventListener('click', () => { state.params = readParams(state.meta); drawChart(); });
  $('reset').addEventListener('click', () => { buildParams(state.meta); state.params = readParams(state.meta); drawChart(); });

  function connectEvents() {
    const es = new EventSource('/events');
    es.onopen = () => setStatus(true, 'ready (watching)');
    es.onmessage = (ev) => { if (ev.data === 'reload') reloadAll(); };
    es.onerror = () => { setStatus(false, 'disconnected (retrying)'); };
  }

  reloadAll().then(connectEvents);
})();
</script>
</body>
</html>`;
}

function safeJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

export async function startDevServer({ file, port = 4173, candlesFile = null }) {
  const full = path.resolve(process.cwd(), file);
  if (!fs.existsSync(full)) throw new Error(`Indicator file not found: ${full}`);

  const candles = candlesFile ? loadCandlesFile(path.resolve(process.cwd(), candlesFile)) : sampleCandles(260);
  let lastGood = null;
  const clients = new Set();

  async function build() {
    const { def } = await loadIndicator(full);
    const alg = toAlgocdkIndicator(def);
    const bundle = toWorkerSource(def);
    const meta = {
      name: alg.name,
      description: alg.description || '',
      version: alg.version || '',
      window: alg.window ?? 1,
      color: alg.color || '#00FF88',
      lineWidth: alg.lineWidth ?? 2,
      defaultParams: alg.defaultParams || {},
      paramLabels: alg.paramLabels || {},
      paramMeta: alg.paramMeta || {},
      params: def.params || [],
      hasDraw: typeof def.draw === 'function',
      hasSignal: typeof def.getSignalAt === 'function',
      file: path.relative(process.cwd(), full) || path.basename(full),
      candles,
    };
    lastGood = { def, meta, bundle };
    return lastGood;
  }

  async function getGood() {
    try { return await build(); }
    catch (e) {
      if (lastGood) return { ...lastGood, error: e.message || String(e) };
      throw e;
    }
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://127.0.0.1:${port}`);
      if (url.pathname === '/' || url.pathname === '/index.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(htmlPage());
        return;
      }
      if (url.pathname === '/api/meta') {
        const g = await getGood();
        safeJson(res, 200, { ...g.meta, error: g.error || null });
        return;
      }
      if (url.pathname === '/api/bundle') {
        try {
          const g = await build();
          res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(g.bundle);
        } catch (e) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(String(e && e.stack || e));
        }
        return;
      }
      if (url.pathname === '/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive' });
        res.write('\n');
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }
      if (url.pathname === '/health') { safeJson(res, 200, { ok: true }); return; }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    } catch (e) {
      safeJson(res, 500, { error: e.message || String(e) });
    }
  });

  function notifyReload() {
    for (const c of clients) { try { c.write('data: reload\n\n'); } catch {} }
  }

  try { await build(); } catch (e) { console.error('[dev] initial build error:', e.message || e); }

  const watchTargets = new Set([full, path.dirname(full)]);
  let timer = null;
  for (const t of watchTargets) {
    try {
      fs.watch(t, { persistent: true }, (_ev, filename) => {
        if (filename && !String(filename).match(/\.(mjs|js|cjs|json)$/)) return;
        clearTimeout(timer);
        timer = setTimeout(async () => {
          try { await build(); console.log('[dev] rebuilt:', path.basename(full)); notifyReload(); }
          catch (e) { console.error('[dev] build error:', e.message || e); notifyReload(); }
        }, 80);
      });
    } catch {}
  }

  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  const url = `http://127.0.0.1:${port}/`;
  console.log(banner({ compact: true }));
  console.log(`Dev preview running for ${path.relative(process.cwd(), full)}`);
  console.log(`Open: ${url}`);
  console.log('Watching for changes... (Ctrl+C to stop)');
  return { server, url };
}
