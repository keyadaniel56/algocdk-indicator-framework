(function(){
var MIE_ROOT;
var indicator = ({
  name: "ALGocdk Market Intelligence Engine (MIE)",
  window: 1,
  color: "#00e5ff",
  defaultParams: {
    // Structure
    swingLookback: 3,
    structureDepth: 80,
    minStructureATR: 0.25,
    // Zones
    zoneLookback: 180,
    zoneMergeATR: 0.35,
    maxZones: 8,
    // Trend / momentum
    emaFast: 20,
    emaMid: 50,
    emaSlow: 200,
    rsiPeriod: 14,
    macdFast: 12,
    macdSlow: 26,
    macdSignal: 9,
    rocPeriod: 9,
    // Volatility
    atrPeriod: 14,
    bbPeriod: 20,
    bbStd: 2,
    // Decision
    minScoreRise: 68,
    minScoreFall: 68,
    minModuleAgreement: 3,
    signalCooldownBars: 5,
    // MTF aggregation factors (in candles of current chart). 0 disables.
    mtfMidFactor: 5,
    mtfHighFactor: 15,
    // Visual toggles
    showStructure: true,
    showZones: true,
    showLiquidity: true,
    showFVG: true,
    showEMAs: true,
    showSignals: true,
    showDashboard: true,
    showBacktest: true,
    showExplanations: true,
    showDuration: true,
    // Duration model (heuristic, not guaranteed)
    durationMode: "candles", // candles | time | both
    minDurationBars: 1,
    maxDurationBars: 5,
    // Dashboard/backtest
    dashboardWidth: 340,
    backtestLookback: 500,
  },

  // ────────────────────────────────────────────────────────────────────────────
  // Internal namespace
  // ────────────────────────────────────────────────────────────────────────────
  MIE: {
    utils: {
      clamp(v, a, b) { return Math.max(a, Math.min(b, v)); },
      n(v, d = 0) { return (v == null || !isFinite(v)) ? d : v; },
      avg(arr) { return arr && arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : 0; },
      sum(arr) { return arr && arr.length ? arr.reduce((s, v) => s + v, 0) : 0; },
      std(arr) {
        if (!arr || arr.length < 2) return 0;
        const m = this.avg(arr);
        return Math.sqrt(arr.reduce((s, v) => s + (v - m) * (v - m), 0) / arr.length);
      },
      ema(values, period) {
        const out = new Array(values.length).fill(null);
        if (!values.length) return out;
        const k = 2 / (period + 1);
        let prev = null;
        for (let i = 0; i < values.length; i++) {
          const v = values[i];
          if (v == null || !isFinite(v)) { out[i] = prev; continue; }
          prev = prev == null ? v : (v * k + prev * (1 - k));
          out[i] = prev;
        }
        return out;
      },
      sma(values, period) {
        const out = new Array(values.length).fill(null);
        let sum = 0, cnt = 0;
        for (let i = 0; i < values.length; i++) {
          const v = values[i];
          if (v == null || !isFinite(v)) { out[i] = i >= period - 1 ? (cnt ? sum / cnt : null) : null; continue; }
          sum += v; cnt++;
          if (i >= period) {
            const old = values[i - period];
            if (old != null && isFinite(old)) { sum -= old; cnt--; }
          }
          if (i >= period - 1 && cnt > 0) out[i] = sum / Math.min(cnt, period);
        }
        return out;
      },
      atr(candles, period) {
        const out = new Array(candles.length).fill(null);
        if (!candles.length) return out;
        let prevClose = candles[0].close;
        const trs = [];
        for (let i = 0; i < candles.length; i++) {
          const c = candles[i];
          const tr = i === 0 ? (c.high - c.low) :
            Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
          trs.push(tr);
          prevClose = c.close;
        }
        let atr = 0;
        for (let i = 0; i < trs.length; i++) {
          if (i < period) {
            atr += trs[i];
            if (i === period - 1) { atr /= period; out[i] = atr; }
          } else {
            atr = (atr * (period - 1) + trs[i]) / period;
            out[i] = atr;
          }
        }
        // fill early with simple avg for usability
        if (period - 2 >= 0 && out[period - 1] != null) {
          for (let i = 0; i < period - 1; i++) out[i] = out[period - 1];
        }
        return out;
      },
      rsi(closes, period) {
        const out = new Array(closes.length).fill(null);
        if (closes.length < period + 1) return out;
        let gains = 0, losses = 0;
        for (let i = 1; i <= period; i++) {
          const d = closes[i] - closes[i - 1];
          if (d >= 0) gains += d; else losses -= d;
        }
        let ag = gains / period, al = losses / period;
        out[period] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
        for (let i = period + 1; i < closes.length; i++) {
          const d = closes[i] - closes[i - 1];
          ag = (ag * (period - 1) + Math.max(d, 0)) / period;
          al = (al * (period - 1) + Math.max(0, -d)) / period;
          out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
        }
        for (let i = 0; i < period; i++) out[i] = out[period];
        return out;
      },
      macd(closes, fast, slow, signal) {
        const emaF = this.ema(closes, fast);
        const emaS = this.ema(closes, slow);
        const macd = closes.map((_, i) => (emaF[i] == null || emaS[i] == null) ? null : emaF[i] - emaS[i]);
        const sigVals = this.ema(macd.map(v => v == null ? 0 : v), signal);
        // realign signal nulls where macd is null
        const sig = macd.map((v, i) => v == null ? null : sigVals[i]);
        const hist = macd.map((v, i) => (v == null || sig[i] == null) ? null : v - sig[i]);
        return { macd, signal: sig, hist };
      },
      roc(closes, period) {
        return closes.map((c, i) => i < period ? null : ((c - closes[i - period]) / (Math.abs(closes[i - period]) || 1)) * 100);
      },
      bb(closes, period, mult) {
        const mid = this.sma(closes, period);
        return closes.map((_, i) => {
          if (i < period - 1 || mid[i] == null) return null;
          const slice = closes.slice(i - period + 1, i + 1);
          const mean = mid[i];
          const variance = slice.reduce((s, v) => s + (v - mean) * (v - mean), 0) / period;
          const sd = Math.sqrt(variance);
          return { upper: mean + mult * sd, mid: mean, lower: mean - mult * sd, width: mean !== 0 ? ((2 * mult * sd) / Math.abs(mean)) * 100 : 0 };
        });
      },
      slope(values, lookback, idx) {
        const start = Math.max(0, idx - lookback + 1);
        const seg = [];
        for (let i = start; i <= idx; i++) if (values[i] != null) seg.push({ x: i - start, y: values[i] });
        if (seg.length < 3) return 0;
        const mx = this.avg(seg.map(p => p.x)), my = this.avg(seg.map(p => p.y));
        let num = 0, den = 0;
        for (const p of seg) { num += (p.x - mx) * (p.y - my); den += (p.x - mx) * (p.x - mx); }
        return den === 0 ? 0 : num / den;
      },
      pct(a, b) { return b === 0 ? 0 : ((a - b) / Math.abs(b)) * 100; },
      body(c) { return Math.abs(c.close - c.open); },
      range(c) { return Math.max(1e-9, c.high - c.low); },
      upperWick(c) { return c.high - Math.max(c.open, c.close); },
      lowerWick(c) { return Math.min(c.open, c.close) - c.low; },
      isBull(c) { return c.close > c.open; },
      isBear(c) { return c.close < c.open; },
      pivotHighs(candles, lb = 3) {
        const out = [];
        for (let i = lb; i < candles.length - lb; i++) {
          let ok = true;
          for (let j = i - lb; j <= i + lb; j++) { if (j !== i && candles[j].high >= candles[i].high) { ok = false; break; } }
          if (ok) out.push({ idx: i, price: candles[i].high, time: candles[i].time });
        }
        return out;
      },
      pivotLows(candles, lb = 3) {
        const out = [];
        for (let i = lb; i < candles.length - lb; i++) {
          let ok = true;
          for (let j = i - lb; j <= i + lb; j++) { if (j !== i && candles[j].low <= candles[i].low) { ok = false; break; } }
          if (ok) out.push({ idx: i, price: candles[i].low, time: candles[i].time });
        }
        return out;
      },
      mergeLevels(levels, tol) {
        if (!levels.length) return [];
        const sorted = [...levels].sort((a, b) => a.price - b.price);
        const merged = [];
        for (const lv of sorted) {
          const last = merged[merged.length - 1];
          if (last && Math.abs(lv.price - last.price) <= tol) {
            last.price = (last.price * last.count + lv.price) / (last.count + 1);
            last.count += lv.count || 1;
            last.touches = (last.touches || 0) + (lv.touches || 1);
            last.lastIdx = Math.max(last.lastIdx || 0, lv.idx || 0);
            last.firstIdx = Math.min(last.firstIdx ?? lv.idx ?? 0, lv.idx ?? 0);
            last.type = last.type || lv.type;
            last.sources = (last.sources || []).concat(lv.sources || []);
          } else {
            merged.push({ ...lv, count: lv.count || 1, touches: lv.touches || 1, lastIdx: lv.idx || 0, firstIdx: lv.idx || 0, sources: lv.sources ? [...lv.sources] : [] });
          }
        }
        return merged;
      },
      fmt(n, d = 5) { return (n == null || !isFinite(n)) ? '-' : Number(n).toFixed(d); },
      timeLabel(ts) {
        try { const d = new Date(ts * 1000); return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
      }
    },

    // ──────────────────────────────────────────────────────────────────────────
    // Market Data Manager
    // ──────────────────────────────────────────────────────────────────────────
    dataManager: {
      normalize(raw) {
        const out = [];
        for (let i = 0; i < (raw || []).length; i++) {
          const c = raw[i];
          if (!c) continue;
          const o = +c.open, h = +c.high, l = +c.low, cl = +c.close;
          const t = +c.time || i;
          if ([o,h,l,cl,t].some(v => !isFinite(v))) continue;
          out.push({
            time: t,
            open: o,
            high: Math.max(h, o, cl),
            low: Math.min(l, o, cl),
            close: cl,
            volume: isFinite(+c.volume) ? +c.volume : null
          });
        }
        return out;
      },
      aggregate(candles, factor) {
        if (!factor || factor <= 1) return candles;
        const out = [];
        for (let i = 0; i < candles.length; i += factor) {
          const chunk = candles.slice(i, i + factor);
          if (!chunk.length) continue;
          out.push({
            time: chunk[0].time,
            open: chunk[0].open,
            high: Math.max(...chunk.map(c => c.high)),
            low: Math.min(...chunk.map(c => c.low)),
            close: chunk[chunk.length - 1].close,
            volume: chunk.every(c => c.volume == null) ? null : chunk.reduce((s, c) => s + (c.volume || 0), 0),
            _srcStart: i,
            _srcEnd: i + chunk.length - 1
          });
        }
        return out;
      },
      buildCache(data, params) {
        const U = MIE_ROOT.utils;
        const candles = this.normalize(data);
        const closes = candles.map(c => c.close);
        const highs = candles.map(c => c.high);
        const lows = candles.map(c => c.low);
        const atr = U.atr(candles, params.atrPeriod);
        const rsi = U.rsi(closes, params.rsiPeriod);
        const macd = U.macd(closes, params.macdFast, params.macdSlow, params.macdSignal);
        const roc = U.roc(closes, params.rocPeriod);
        const bb = U.bb(closes, params.bbPeriod, params.bbStd);
        const emaFast = U.ema(closes, params.emaFast);
        const emaMid = U.ema(closes, params.emaMid);
        const emaSlow = U.ema(closes, params.emaSlow);
        const swingsH = U.pivotHighs(candles, params.swingLookback);
        const swingsL = U.pivotLows(candles, params.swingLookback);
        const bodyAvg = candles.map((_, i) => {
          const s = Math.max(0, i - 19);
          return U.avg(candles.slice(s, i + 1).map(c => U.body(c)));
        });
        const rangeAvg = candles.map((_, i) => {
          const s = Math.max(0, i - 19);
          return U.avg(candles.slice(s, i + 1).map(c => U.range(c)));
        });
        const midAgg = params.mtfMidFactor > 1 ? this.aggregate(candles, params.mtfMidFactor) : null;
        const highAgg = params.mtfHighFactor > 1 ? this.aggregate(candles, params.mtfHighFactor) : null;
        return {
          candles, closes, highs, lows, atr, rsi, macd, roc, bb,
          emaFast, emaMid, emaSlow, swingsH, swingsL, bodyAvg, rangeAvg,
          mtf: { mid: midAgg, high: highAgg }
        };
      }
    },

    // ──────────────────────────────────────────────────────────────────────────
    // Market Structure Engine
    // ──────────────────────────────────────────────────────────────────────────
    structureEngine: {
      analyze(cache, params, idx) {
        const U = MIE_ROOT.utils;
        const { candles, swingsH, swingsL, atr } = cache;
        if (idx < 5) return { bias: 'neutral', score: 0, events: [], lastSwingHigh: null, lastSwingLow: null, trend: 'unknown' };
        const atrNow = atr[idx] || U.avg(atr.filter(Boolean)) || 1e-9;
        const tol = atrNow * 0.15;
        const sh = swingsH.filter(s => s.idx <= idx).slice(-6);
        const sl = swingsL.filter(s => s.idx <= idx).slice(-6);
        const lastH = sh[sh.length - 1] || null;
        const lastL = sl[sl.length - 1] || null;
        const prevH = sh[sh.length - 2] || null;
        const prevL = sl[sl.length - 2] || null;

        let hh=false, hl=false, lh=false, ll=false;
        if (lastH && prevH) { if (lastH.price > prevH.price + tol) hh = true; if (lastH.price < prevH.price - tol) lh = true; }
        if (lastL && prevL) { if (lastL.price > prevL.price + tol) hl = true; if (lastL.price < prevL.price - tol) ll = true; }

        const close = candles[idx].close;
        const events = [];
        let bias = 'neutral', score = 0;
        let bosBull = false, bosBear = false, chochBull = false, chochBear = false;

        // BOS/CHoCH from recent confirmed swings
        const prevBullHigh = prevH;
        const prevBearLow = prevL;
        const lookbackStart = Math.max(0, idx - 3);
        for (let i = lookbackStart; i <= idx; i++) {
          const c = candles[i];
          if (prevBullHigh && c.close > prevBullHigh.price + atrNow * params.minStructureATR) {
            bosBull = i === idx;
          }
          if (prevBearLow && c.close < prevBearLow.price - atrNow * params.minStructureATR) {
            bosBear = i === idx;
          }
        }

        const structUp = hh && hl;
        const structDown = lh && ll;
        if (structUp) { bias = 'bullish'; score += 35; }
        else if (structDown) { bias = 'bearish'; score += 35; }
        else if (hh || hl) { bias = 'bullish'; score += 18; }
        else if (lh || ll) { bias = 'bearish'; score += 18; }

        // CHoCH: break against prior structural bias
        if (bosBull && (structDown || lh || ll)) { chochBull = true; events.push({ type: 'CHoCH', dir: 'bullish', idx, price: close }); }
        else if (bosBull) { events.push({ type: 'BOS', dir: 'bullish', idx, price: close }); }
        if (bosBear && (structUp || hh || hl)) { chochBear = true; events.push({ type: 'CHoCH', dir: 'bearish', idx, price: close }); }
        else if (bosBear) { events.push({ type: 'BOS', dir: 'bearish', idx, price: close }); }

        if (chochBull) { bias = 'bullish'; score += 20; }
        if (chochBear) { bias = 'bearish'; score += 20; }
        if (bosBull && !chochBull) score += 10;
        if (bosBear && !chochBear) score += 10;

        // Exhaustion: extended move with weakening close location vs recent swing
        let exhaustion = null;
        if (structUp && lastH && close < lastH.price - atrNow * 0.2 && candles[idx].close < candles[idx].open) {
          exhaustion = 'bullish_exhaustion';
          score -= 10;
        }
        if (structDown && lastL && close > lastL.price + atrNow * 0.2 && candles[idx].close > candles[idx].open) {
          exhaustion = 'bearish_exhaustion';
          score -= 10;
        }

        const trend = structUp ? 'up' : structDown ? 'down' : (bias === 'bullish' ? 'up_weak' : bias === 'bearish' ? 'down_weak' : 'range');
        return {
          bias, score: U.clamp(Math.round(score), 0, 100),
          hh, hl, lh, ll, trend, exhaustion,
          lastSwingHigh: lastH, lastSwingLow: lastL, prevSwingHigh: prevH, prevSwingLow: prevL,
          events, bosBull, bosBear, chochBull, chochBear
        };
      }
    },

    // ──────────────────────────────────────────────────────────────────────────
    // Zone / Supply-Demand / S-R / FVG Engine
    // ──────────────────────────────────────────────────────────────────────────
    zoneEngine: {
      analyze(cache, params, idx) {
        const U = MIE_ROOT.utils;
        const { candles, atr } = cache;
        const atrNow = atr[idx] || 1;
        const tol = atrNow * params.zoneMergeATR;
        const lookback = Math.min(params.zoneLookback, idx + 1);
        const start = Math.max(1, idx - lookback + 1);
        const zones = [];
        const fvgs = [];

        // Supply/demand from displacement bases (order-block-like heuristic, not real order flow)
        for (let i = start; i < idx; i++) {
          const c = candles[i];
          const body = U.body(c);
          const range = U.range(c);
          const dispUp = i < idx && candles[i + 1] && candles[i + 1].close > c.high && U.body(candles[i + 1]) > atrNow * 0.7;
          const dispDown = i < idx && candles[i + 1] && candles[i + 1].close < c.low && U.body(candles[i + 1]) > atrNow * 0.7;
          if (dispUp && c.close <= c.open) {
            zones.push({ type: 'demand', top: c.high, bottom: c.low, idx: i, strength: 1, sources: ['displacement-base'] });
          }
          if (dispDown && c.close >= c.open) {
            zones.push({ type: 'supply', top: c.high, bottom: c.low, idx: i, strength: 1, sources: ['displacement-base'] });
          }
          // rejection zones from long wicks
          if (U.lowerWick(c) > body * 2 && U.lowerWick(c) > range * 0.45) {
            zones.push({ type: 'demand', top: Math.max(c.open, c.close), bottom: c.low, idx: i, strength: 0.8, sources: ['rejection'] });
          }
          if (U.upperWick(c) > body * 2 && U.upperWick(c) > range * 0.45) {
            zones.push({ type: 'supply', top: c.high, bottom: Math.min(c.open, c.close), idx: i, strength: 0.8, sources: ['rejection'] });
          }
        }

        // S/R from pivot clusters
        const pivH = U.pivotHighs(candles.slice(0, idx + 1), params.swingLookback).slice(-20);
        const pivL = U.pivotLows(candles.slice(0, idx + 1), params.swingLookback).slice(-20);
        for (const p of pivH) zones.push({ type: 'resistance', top: p.price + tol * 0.2, bottom: p.price - tol * 0.2, idx: p.idx, strength: 0.9, sources: ['swing-high'] });
        for (const p of pivL) zones.push({ type: 'support', top: p.price + tol * 0.2, bottom: p.price - tol * 0.2, idx: p.idx, strength: 0.9, sources: ['swing-low'] });

        // FVG detection (3-candle imbalance)
        for (let i = Math.max(2, start); i <= idx; i++) {
          const a = candles[i - 2], b = candles[i - 1], c = candles[i];
          if (a.high < c.low) fvgs.push({ type: 'bullish_fvg', top: c.low, bottom: a.high, idx: i - 1, filled: false });
          if (a.low > c.high) fvgs.push({ type: 'bearish_fvg', top: a.low, bottom: c.high, idx: i - 1, filled: false });
        }
        // mark FVG fill status
        for (const f of fvgs) {
          for (let i = f.idx + 1; i <= idx; i++) {
            const c = candles[i];
            if (f.type === 'bullish_fvg' && c.low <= f.bottom) { f.filled = true; break; }
            if (f.type === 'bearish_fvg' && c.high >= f.top) { f.filled = true; break; }
          }
        }

        // Merge zones and score
        const merged = [];
        const sorted = zones.sort((a, b) => ((a.top + a.bottom) / 2) - ((b.top + b.bottom) / 2));
        for (const z of sorted) {
          const mid = (z.top + z.bottom) / 2;
          const last = merged[merged.length - 1];
          const lastMid = last ? (last.top + last.bottom) / 2 : null;
          if (last && Math.abs(mid - lastMid) <= tol && (last.type === z.type || (['supply','resistance'].includes(last.type) && ['supply','resistance'].includes(z.type)) || (['demand','support'].includes(last.type) && ['demand','support'].includes(z.type)))) {
            last.top = Math.max(last.top, z.top);
            last.bottom = Math.min(last.bottom, z.bottom);
            last.strength += z.strength;
            last.touches = (last.touches || 1) + 1;
            last.lastIdx = Math.max(last.lastIdx, z.idx);
            last.sources = Array.from(new Set([...(last.sources||[]), ...(z.sources||[])]));
            if (z.type === 'supply' || z.type === 'demand') last.type = z.type;
          } else {
            merged.push({ ...z, touches: 1, lastIdx: z.idx });
          }
        }

        const price = candles[idx].close;
        for (const z of merged) {
          const mid = (z.top + z.bottom) / 2;
          const dist = Math.abs(price - mid);
          const recency = 1 - Math.min(1, (idx - z.lastIdx) / Math.max(20, lookback));
          const prox = 1 - Math.min(1, dist / (atrNow * 6));
          z.score = Math.round(U.clamp((z.strength * 18) + (z.touches * 10) + (recency * 20) + (prox * 20), 0, 100));
        }

        const strong = merged.filter(z => z.score >= 35).sort((a, b) => b.score - a.score).slice(0, params.maxZones);
        const nearestSupply = strong.filter(z => ['supply','resistance'].includes(z.type) && (z.bottom >= price - atrNow*0.2)).sort((a,b)=>Math.abs((a.top+a.bottom)/2-price)-Math.abs((b.top+b.bottom)/2-price))[0] || null;
        const nearestDemand = strong.filter(z => ['demand','support'].includes(z.type) && (z.top <= price + atrNow*0.2)).sort((a,b)=>Math.abs((a.top+a.bottom)/2-price)-Math.abs((b.top+b.bottom)/2-price))[0] || null;
        const activeFVGs = fvgs.filter(f => !f.filled).slice(-6);

        return { zones: strong, fvgs: activeFVGs, nearestSupply, nearestDemand };
      }
    },

    // ──────────────────────────────────────────────────────────────────────────
    // Liquidity / Sweep / Equal Highs-Lows Engine
    // ──────────────────────────────────────────────────────────────────────────
    liquidityEngine: {
      analyze(cache, params, idx, zones) {
        const U = MIE_ROOT.utils;
        const { candles, atr, swingsH, swingsL } = cache;
        const atrNow = atr[idx] || 1;
        const c = candles[idx];
        const prev = candles[idx - 1] || c;
        const recentH = swingsH.filter(s => s.idx < idx).slice(-8);
        const recentL = swingsL.filter(s => s.idx < idx).slice(-8);
        const tol = atrNow * 0.2;
        const eqHighs = [], eqLows = [];
        for (let i = 0; i < recentH.length; i++) for (let j = i + 1; j < recentH.length; j++) {
          if (Math.abs(recentH[i].price - recentH[j].price) <= tol) eqHighs.push({ price: (recentH[i].price + recentH[j].price)/2, a: recentH[i], b: recentH[j] });
        }
        for (let i = 0; i < recentL.length; i++) for (let j = i + 1; j < recentL.length; j++) {
          if (Math.abs(recentL[i].price - recentL[j].price) <= tol) eqLows.push({ price: (recentL[i].price + recentL[j].price)/2, a: recentL[i], b: recentL[j] });
        }

        let sweepHigh = null, sweepLow = null;
        for (const h of recentH.slice(-5)) {
          if (c.high > h.price + tol * 0.2 && c.close < h.price) {
            sweepHigh = { level: h.price, idx, strength: Math.min(100, Math.round(((c.high - h.price)/atrNow)*40 + 40)) };
          }
        }
        for (const l of recentL.slice(-5)) {
          if (c.low < l.price - tol * 0.2 && c.close > l.price) {
            sweepLow = { level: l.price, idx, strength: Math.min(100, Math.round(((l.price - c.low)/atrNow)*40 + 40)) };
          }
        }

        // Stop-hunt-like behavior heuristic: wick beyond level + close back inside + rejection body
        const stopHuntBear = sweepHigh && U.upperWick(c) > U.body(c) * 1.2;
        const stopHuntBull = sweepLow && U.lowerWick(c) > U.body(c) * 1.2;

        let bias = 'neutral', score = 0;
        const events = [];
        if (sweepHigh) { events.push({ type: 'liquidity_sweep_high', ...sweepHigh }); bias = 'bearish'; score += 20; }
        if (sweepLow) { events.push({ type: 'liquidity_sweep_low', ...sweepLow }); bias = bias === 'bearish' ? 'neutral' : 'bullish'; score += 20; }
        if (stopHuntBear) { events.push({ type: 'stop_hunt_like_high', idx }); score += 15; bias = 'bearish'; }
        if (stopHuntBull) { events.push({ type: 'stop_hunt_like_low', idx }); score += 15; bias = bias === 'bearish' ? 'neutral' : 'bullish'; }

        // Rejection from nearby zone
        let zoneRejection = null;
        if (zones?.nearestSupply && c.high >= zones.nearestSupply.bottom && c.close <= zones.nearestSupply.top) zoneRejection = 'supply_rejection';
        if (zones?.nearestDemand && c.low <= zones.nearestDemand.top && c.close >= zones.nearestDemand.bottom) zoneRejection = zoneRejection ? 'both' : 'demand_rejection';

        return { bias, score: U.clamp(score, 0, 100), eqHighs: eqHighs.slice(-5), eqLows: eqLows.slice(-5), sweepHigh, sweepLow, stopHuntBear, stopHuntBull, zoneRejection, events };
      }
    },

    // ──────────────────────────────────────────────────────────────────────────
    // Price Action Engine
    // ──────────────────────────────────────────────────────────────────────────
    priceActionEngine: {
      analyze(cache, params, idx, context = {}) {
        const U = MIE_ROOT.utils;
        const { candles, atr, bodyAvg, rangeAvg } = cache;
        const c = candles[idx];
        if (!c) return { bias: 'neutral', score: 0, patterns: [], confidenceAdj: 0 };
        const prev = candles[idx - 1];
        const prev2 = candles[idx - 2];
        const atrNow = atr[idx] || U.range(c);
        const body = U.body(c), range = U.range(c);
        const avgBody = bodyAvg[idx] || body || 1;
        const avgRange = rangeAvg[idx] || range || 1;
        const patterns = [];
        let bull = 0, bear = 0;

        const push = (name, dir, w, reason) => { patterns.push({ name, dir, weight: w, reason }); if (dir === 'bullish') bull += w; if (dir === 'bearish') bear += w; };

        if (prev) {
          // Engulfing
          if (U.isBull(c) && U.isBear(prev) && c.open <= prev.close && c.close >= prev.open) push('Bullish Engulfing', 'bullish', 18, 'Bull candle engulfs prior bear candle');
          if (U.isBear(c) && U.isBull(prev) && c.open >= prev.close && c.close <= prev.open) push('Bearish Engulfing', 'bearish', 18, 'Bear candle engulfs prior bull candle');
          // Inside / Outside
          if (c.high <= prev.high && c.low >= prev.low) push('Inside Bar', 'neutral', 5, 'Compression/indecision');
          if (c.high > prev.high && c.low < prev.low) push('Outside Bar', 'neutral', 6, 'Volatility expansion/indecision');
        }
        // Pin bar / hammer / shooting star
        if (U.lowerWick(c) >= body * 2 && U.upperWick(c) <= body * 0.8 && body / range < 0.45) push('Hammer/Pin Bar', 'bullish', 14, 'Long lower rejection wick');
        if (U.upperWick(c) >= body * 2 && U.lowerWick(c) <= body * 0.8 && body / range < 0.45) push('Shooting Star/Pin Bar', 'bearish', 14, 'Long upper rejection wick');
        // Doji / indecision
        if (body / range <= 0.12) push('Doji/Indecision', 'neutral', 4, 'Small body relative to range');
        // Strong momentum candle
        if (body > avgBody * 1.6 && body / range > 0.65) push(U.isBull(c) ? 'Strong Bull Momentum' : 'Strong Bear Momentum', U.isBull(c) ? 'bullish' : 'bearish', 12, 'Large body with close near extreme');
        // Rejection candle
        if (U.upperWick(c) > range * 0.55) push('Upper Rejection', 'bearish', 10, 'Upper wick rejection');
        if (U.lowerWick(c) > range * 0.55) push('Lower Rejection', 'bullish', 10, 'Lower wick rejection');
        // Exhaustion candle: large range after directional run, close away from extreme
        const prevDir = prev ? (prev.close - prev.open) : 0;
        if (range > avgRange * 1.8 && prevDir > 0 && U.upperWick(c) > body) push('Possible Bull Exhaustion', 'bearish', 8, 'Large candle with upper rejection after push');
        if (range > avgRange * 1.8 && prevDir < 0 && U.lowerWick(c) > body) push('Possible Bear Exhaustion', 'bullish', 8, 'Large candle with lower rejection after push');
        // Consecutive candles
        let bullStreak = 0, bearStreak = 0;
        for (let i = idx; i >= Math.max(0, idx - 4); i--) { if (U.isBull(candles[i])) bullStreak++; else break; }
        for (let i = idx; i >= Math.max(0, idx - 4); i--) { if (U.isBear(candles[i])) bearStreak++; else break; }
        if (bullStreak >= 3) push('Consecutive Bull Candles', 'bullish', 8, `${bullStreak} bullish candles`);
        if (bearStreak >= 3) push('Consecutive Bear Candles', 'bearish', 8, `${bearStreak} bearish candles`);

        // Context adjustment
        let confidenceAdj = 0;
        const inDemand = context.inDemand, inSupply = context.inSupply;
        for (const p of patterns) {
          if (p.dir === 'bullish' && inDemand) { p.weight += 4; bull += 4; confidenceAdj += 2; }
          if (p.dir === 'bearish' && inSupply) { p.weight += 4; bear += 4; confidenceAdj += 2; }
          if (p.dir === 'bullish' && inSupply) { p.weight -= 3; bull -= 3; confidenceAdj -= 3; }
          if (p.dir === 'bearish' && inDemand) { p.weight -= 3; bear -= 3; confidenceAdj -= 3; }
        }

        const score = Math.max(bull, bear);
        const bias = bull > bear + 5 ? 'bullish' : bear > bull + 5 ? 'bearish' : 'neutral';
        return { bias, score: U.clamp(Math.round(score), 0, 100), patterns, bull, bear, confidenceAdj };
      }
    },

    // ──────────────────────────────────────────────────────────────────────────
    // Trend Intelligence Engine
    // ──────────────────────────────────────────────────────────────────────────
    trendEngine: {
      analyze(cache, params, idx) {
        const U = MIE_ROOT.utils;
        const { candles, closes, emaFast, emaMid, emaSlow, atr } = cache;
        const c = candles[idx]; if (!c) return { bias: 'neutral', score: 0, trend: 'unknown' };
        const ef = emaFast[idx], em = emaMid[idx], es = emaSlow[idx];
        const atrNow = atr[idx] || 1;
        let bull = 0, bear = 0;
        const reasons = [];

        if (ef != null && em != null) {
          if (ef > em) { bull += 15; reasons.push('EMA fast above mid'); } else if (ef < em) { bear += 15; reasons.push('EMA fast below mid'); }
        }
        if (em != null && es != null) {
          if (em > es) { bull += 15; reasons.push('EMA mid above slow'); } else if (em < es) { bear += 15; reasons.push('EMA mid below slow'); }
        }
        if (ef != null) {
          if (c.close > ef) { bull += 10; reasons.push('Price above EMA fast'); } else { bear += 10; reasons.push('Price below EMA fast'); }
        }
        // slopes
        const sf = U.slope(emaFast, 10, idx), sm = U.slope(emaMid, 15, idx), ss = U.slope(emaSlow, 20, idx);
        const slopeScale = atrNow * 0.05 || 1e-9;
        if (sf > slopeScale) { bull += 10; reasons.push('EMA fast slope up'); }
        if (sf < -slopeScale) { bear += 10; reasons.push('EMA fast slope down'); }
        if (sm > slopeScale * 0.7) bull += 8;
        if (sm < -slopeScale * 0.7) bear += 8;
        if (ss > slopeScale * 0.5) bull += 7;
        if (ss < -slopeScale * 0.5) bear += 7;

        // trend consistency: recent closes vs EMA mid
        let above = 0, below = 0;
        for (let i = Math.max(0, idx - 10); i <= idx; i++) {
          if (emaMid[i] == null) continue;
          if (closes[i] >= emaMid[i]) above++; else below++;
        }
        if (above >= 8) { bull += 10; reasons.push('Consistent closes above EMA mid'); }
        if (below >= 8) { bear += 10; reasons.push('Consistent closes below EMA mid'); }

        const score = Math.max(bull, bear);
        const bias = bull > bear + 8 ? 'bullish' : bear > bull + 8 ? 'bearish' : 'neutral';
        let trend = 'Sideways market';
        if (bias === 'bullish' && score >= 55) trend = 'Strong bullish trend';
        else if (bias === 'bullish') trend = 'Weak bullish trend';
        else if (bias === 'bearish' && score >= 55) trend = 'Strong bearish trend';
        else if (bias === 'bearish') trend = 'Weak bearish trend';
        else {
          // range/consolidation heuristics
          const hi = Math.max(...closes.slice(Math.max(0, idx - 30), idx + 1));
          const lo = Math.min(...closes.slice(Math.max(0, idx - 30), idx + 1));
          const widthPct = ((hi - lo) / (lo || 1)) * 100;
          trend = widthPct < 0.35 ? 'Consolidation' : 'Sideways market';
        }
        return { bias, score: U.clamp(Math.round(score), 0, 100), trend, reasons, ema: { ef, em, es }, slopes: { sf, sm, ss } };
      }
    },

    // ──────────────────────────────────────────────────────────────────────────
    // Momentum Intelligence Engine
    // ──────────────────────────────────────────────────────────────────────────
    momentumEngine: {
      analyze(cache, params, idx) {
        const U = MIE_ROOT.utils;
        const { candles, closes, rsi, macd, roc } = cache;
        const c = candles[idx]; if (!c) return { bias: 'neutral', score: 0 };
        const r = rsi[idx], rm = macd.macd[idx], rs = macd.signal[idx], rh = macd.hist[idx];
        const rPrev = rsi[idx - 1], hPrev = macd.hist[idx - 1], hPrev2 = macd.hist[idx - 2];
        const rocNow = roc[idx];
        let bull = 0, bear = 0;
        const reasons = [];

        if (r != null) {
          if (r > 55) { bull += 12; reasons.push(`RSI bullish (${r.toFixed(1)})`); }
          else if (r < 45) { bear += 12; reasons.push(`RSI bearish (${r.toFixed(1)})`); }
          if (r > 70) { bull += 4; reasons.push('RSI strong'); }
          if (r < 30) { bear += 4; reasons.push('RSI weak'); }
        }
        if (rm != null && rs != null) {
          if (rm > rs) { bull += 12; reasons.push('MACD above signal'); }
          else if (rm < rs) { bear += 12; reasons.push('MACD below signal'); }
        }
        if (rh != null && hPrev != null) {
          if (rh > hPrev) { bull += 8; reasons.push('MACD histogram rising'); }
          else if (rh < hPrev) { bear += 8; reasons.push('MACD histogram falling'); }
        }
        if (rocNow != null) {
          if (rocNow > 0.05) { bull += 8; reasons.push('ROC positive'); }
          if (rocNow < -0.05) { bear += 8; reasons.push('ROC negative'); }
        }
        // candle body momentum
        const bodyRatio = U.body(c) / U.range(c);
        if (bodyRatio > 0.6 && U.isBull(c)) { bull += 8; reasons.push('Strong bullish candle body'); }
        if (bodyRatio > 0.6 && U.isBear(c)) { bear += 8; reasons.push('Strong bearish candle body'); }

        // Divergence (simple swing-based over recent window)
        let bullDiv = false, bearDiv = false;
        const lb = 30;
        const start = Math.max(2, idx - lb);
        // find recent price lows/highs
        let pLow1=null,pLow2=null,rLow1=null,rLow2=null,pHigh1=null,pHigh2=null,rHigh1=null,rHigh2=null;
        for (let i = idx - 2; i >= start + 2; i--) {
          const isLow = candles[i].low <= candles[i-1].low && candles[i].low <= candles[i-2].low && candles[i].low <= candles[i+1]?.low && candles[i].low <= candles[i+2]?.low;
          const isHigh = candles[i].high >= candles[i-1].high && candles[i].high >= candles[i-2].high && candles[i].high >= candles[i+1]?.high && candles[i].high >= candles[i+2]?.high;
          if (isLow && rsi[i] != null) { if (!pLow1) { pLow1=candles[i].low; rLow1=rsi[i]; } else if (!pLow2) { pLow2=candles[i].low; rLow2=rsi[i]; } }
          if (isHigh && rsi[i] != null) { if (!pHigh1) { pHigh1=candles[i].high; rHigh1=rsi[i]; } else if (!pHigh2) { pHigh2=candles[i].high; rHigh2=rsi[i]; } }
          if (pLow2 && pHigh2) break;
        }
        if (pLow1!=null && pLow2!=null && rLow1!=null && rLow2!=null) {
          if (pLow1 < pLow2 && rLow1 > rLow2) { bullDiv = true; bull += 15; reasons.push('Bullish RSI divergence'); }
        }
        if (pHigh1!=null && pHigh2!=null && rHigh1!=null && rHigh2!=null) {
          if (pHigh1 > pHigh2 && rHigh1 < rHigh2) { bearDiv = true; bear += 15; reasons.push('Bearish RSI divergence'); }
        }

        // Exhaustion / deceleration
        let exhaustion = null;
        if (hPrev != null && hPrev2 != null && rh != null) {
          if (rh > 0 && rh < hPrev && hPrev < hPrev2) { exhaustion = 'bullish_deceleration'; bear += 4; reasons.push('Bull momentum decelerating'); }
          if (rh < 0 && rh > hPrev && hPrev > hPrev2) { exhaustion = 'bearish_deceleration'; bull += 4; reasons.push('Bear momentum decelerating'); }
        }
        if (r != null && rPrev != null) {
          if (r > 70 && r < rPrev) { exhaustion = 'bullish_exhaustion'; bear += 5; }
          if (r < 30 && r > rPrev) { exhaustion = 'bearish_exhaustion'; bull += 5; }
        }

        const score = Math.max(bull, bear);
        const bias = bull > bear + 8 ? 'bullish' : bear > bull + 8 ? 'bearish' : 'neutral';
        return { bias, score: U.clamp(Math.round(score), 0, 100), rsi: r, macd: { m: rm, s: rs, h: rh }, roc: rocNow, bullDiv, bearDiv, exhaustion, reasons };
      }
    },

    // ──────────────────────────────────────────────────────────────────────────
    // Volatility Intelligence Engine
    // ──────────────────────────────────────────────────────────────────────────
    volatilityEngine: {
      analyze(cache, params, idx) {
        const U = MIE_ROOT.utils;
        const { candles, atr, bb } = cache;
        const c = candles[idx]; if (!c) return { bias: 'neutral', score: 0, state: 'unknown' };
        const atrNow = atr[idx] || 0;
        const atrAvg = U.avg(atr.slice(Math.max(0, idx - 50), idx + 1).filter(Boolean)) || atrNow || 1;
        const atrRatio = atrNow / (atrAvg || 1);
        const bbNow = bb[idx];
        const bbWidths = bb.slice(Math.max(0, idx - 50), idx + 1).filter(Boolean).map(b => b.width);
        const bbAvg = U.avg(bbWidths) || (bbNow ? bbNow.width : 0);
        const bbRatio = bbNow && bbAvg ? bbNow.width / bbAvg : 1;
        const body = U.body(c), range = U.range(c);
        const largeCandle = body > (atrAvg * 1.5);
        const abnormal = atrRatio > 1.8 || bbRatio > 1.8;

        let state = 'normal';
        if (bbRatio < 0.75 && atrRatio < 0.85) state = 'contraction';
        else if (bbRatio > 1.3 || atrRatio > 1.3) state = 'expansion';
        if (abnormal) state = 'abnormal';

        let score = 50;
        const reasons = [];
        if (state === 'contraction') { score = 45; reasons.push('Volatility contraction/consolidation'); }
        if (state === 'expansion') { score = 65; reasons.push('Volatility expansion'); }
        if (state === 'abnormal') { score = 25; reasons.push('Abnormal volatility spike'); }
        if (largeCandle) { reasons.push('Large candle detected'); score -= 5; }

        // suitability for Rise/Fall: moderate is best; extreme is bad; very low is wait-for-breakout
        let riseFallSuitability = 'moderate';
        if (state === 'abnormal') riseFallSuitability = 'poor';
        else if (state === 'contraction') riseFallSuitability = 'low_wait_for_breakout';
        else if (state === 'expansion' && atrRatio < 1.7) riseFallSuitability = 'good';
        else if (state === 'expansion') riseFallSuitability = 'caution';

        return {
          score: U.clamp(Math.round(score), 0, 100),
          state, atrNow, atrRatio, bbWidth: bbNow?.width || null, bbRatio, largeCandle, abnormal,
          riseFallSuitability, reasons
        };
      }
    },

    // ──────────────────────────────────────────────────────────────────────────
    // Breakout / Reversal Engine
    // ──────────────────────────────────────────────────────────────────────────
    breakoutReversalEngine: {
      analyze(cache, params, idx, structure, zones, momentum, pa) {
        const U = MIE_ROOT.utils;
        const { candles, atr } = cache;
        const c = candles[idx], prev = candles[idx - 1] || c;
        const atrNow = atr[idx] || 1;
        const setups = [];
        let bias = 'neutral', score = 0;

        const srUp = structure.lastSwingHigh;
        const srDn = structure.lastSwingLow;

        // Breakout checks (close-based, not just wick)
        if (srUp && prev.close <= srUp.price && c.close > srUp.price) {
          const disp = (c.close - srUp.price) / atrNow;
          const confirmed = disp >= 0.15 && U.body(c) > U.range(c) * 0.45;
          setups.push({ type: 'breakout_up', confirmed, level: srUp.price, strength: U.clamp(disp * 30 + 40, 0, 100) });
          if (confirmed) { bias = 'bullish'; score += 25; }
        }
        if (srDn && prev.close >= srDn.price && c.close < srDn.price) {
          const disp = (srDn.price - c.close) / atrNow;
          const confirmed = disp >= 0.15 && U.body(c) > U.range(c) * 0.45;
          setups.push({ type: 'breakout_down', confirmed, level: srDn.price, strength: U.clamp(disp * 30 + 40, 0, 100) });
          if (confirmed) { bias = 'bearish'; score += 25; }
        }

        // Failed breakout / fakeout
        if (srUp && c.high > srUp.price && c.close < srUp.price) {
          setups.push({ type: 'failed_breakout_up', confirmed: true, level: srUp.price, strength: 65 });
          bias = 'bearish'; score += 20;
        }
        if (srDn && c.low < srDn.price && c.close > srDn.price) {
          setups.push({ type: 'failed_breakout_down', confirmed: true, level: srDn.price, strength: 65 });
          bias = 'bullish'; score += 20;
        }

        // Retest: after breakout in recent bars, price revisits level and rejects
        for (let j = Math.max(1, idx - 8); j < idx; j++) {
          const bj = candles[j], pj = candles[j - 1];
          if (srUp && pj.close <= srUp.price && bj.close > srUp.price) {
            if (c.low <= srUp.price + atrNow * 0.2 && c.close > srUp.price && U.isBull(c)) {
              setups.push({ type: 'retest_up', confirmed: true, level: srUp.price, strength: 70 });
              bias = 'bullish'; score += 22;
            }
          }
          if (srDn && pj.close >= srDn.price && bj.close < srDn.price) {
            if (c.high >= srDn.price - atrNow * 0.2 && c.close < srDn.price && U.isBear(c)) {
              setups.push({ type: 'retest_down', confirmed: true, level: srDn.price, strength: 70 });
              bias = 'bearish'; score += 22;
            }
          }
        }

        // Reversal setups: structure shift + PA + momentum/divergence
        if ((structure.chochBull || momentum.bullDiv) && pa.bias === 'bullish') {
          setups.push({ type: 'reversal_up', confirmed: structure.chochBull, strength: 60 + (momentum.bullDiv ? 15 : 0) });
          if (structure.chochBull) { bias = 'bullish'; score += 20; }
        }
        if ((structure.chochBear || momentum.bearDiv) && pa.bias === 'bearish') {
          setups.push({ type: 'reversal_down', confirmed: structure.chochBear, strength: 60 + (momentum.bearDiv ? 15 : 0) });
          if (structure.chochBear) { bias = 'bearish'; score += 20; }
        }

        return { bias, score: U.clamp(Math.round(score), 0, 100), setups };
      }
    },

    // ──────────────────────────────────────────────────────────────────────────
    // Market Regime Classifier
    // ──────────────────────────────────────────────────────────────────────────
    regimeClassifier: {
      classify(cache, params, idx, trend, volatility, structure, momentum) {
        const U = MIE_ROOT.utils;
        const { closes, atr } = cache;
        const atrNow = atr[idx] || 1;
        const start = Math.max(0, idx - 30);
        const seg = closes.slice(start, idx + 1);
        if (seg.length < 10) return { regime: 'unknown', confidence: 0 };
        const hi = Math.max(...seg), lo = Math.min(...seg);
        const rangePct = ((hi - lo) / (lo || 1)) * 100;
        const slope = U.slope(closes, 20, idx);
        const slopeN = slope / (atrNow * 0.1 || 1);
        const dirConsistency = (() => {
          let up=0, down=0;
          for (let i = start + 1; i <= idx; i++) { if (closes[i] > closes[i-1]) up++; else if (closes[i] < closes[i-1]) down++; }
          const total = Math.max(1, up + down); return { up: up/total, down: down/total };
        })();

        let regime = 'Ranging';
        let confidence = 50;
        if (volatility.state === 'abnormal') { regime = 'Erratic / abnormal volatility'; confidence = 80; }
        else if (structure.chochBull || structure.chochBear || momentum.bullDiv || momentum.bearDiv) {
          regime = 'Possible reversal'; confidence = 65;
        } else if (trend.bias === 'bullish' && trend.score >= 55 && slopeN > 0.4 && dirConsistency.up > 0.55) {
          regime = 'Trending upward'; confidence = 70 + Math.min(20, trend.score / 5);
        } else if (trend.bias === 'bearish' && trend.score >= 55 && slopeN < -0.4 && dirConsistency.down > 0.55) {
          regime = 'Trending downward'; confidence = 70 + Math.min(20, trend.score / 5);
        } else if (volatility.state === 'contraction' && rangePct < 0.45) {
          regime = 'Consolidating'; confidence = 68;
        } else if (volatility.state === 'expansion' && rangePct > 0.6) {
          regime = 'Volatility expansion'; confidence = 62;
        } else if (rangePct < 0.7) {
          regime = 'Ranging'; confidence = 60;
        } else {
          regime = 'Mixed / transitioning'; confidence = 45;
        }

        return { regime, confidence: Math.round(U.clamp(confidence, 0, 100)), rangePct, slopeN, dirConsistency };
      }
    },

    // ──────────────────────────────────────────────────────────────────────────
    // Multi-Timeframe Engine (aggregated from current data when no HTF feed)
    // ──────────────────────────────────────────────────────────────────────────
    mtfEngine: {
      analyze(cache, params, idx) {
        const U = MIE_ROOT.utils;
        const res = { available: false, mid: null, high: null, alignment: 'unavailable', notes: [] };
        const mapIdx = (agg, srcIdx) => {
          if (!agg || !agg.length) return -1;
          // find last agg candle whose srcEnd <= srcIdx
          let found = -1;
          for (let i = 0; i < agg.length; i++) { if (agg[i]._srcEnd <= srcIdx) found = i; else break; }
          return found;
        };
        const analyzeAgg = (candles, label) => {
          if (!candles || candles.length < 30) return null;
          const aIdx = mapIdx(candles, idx);
          if (aIdx < 20) return null;
          const closes = candles.map(c => c.close);
          const emaF = U.ema(closes, Math.max(5, Math.floor(params.emaFast / 2)));
          const emaS = U.ema(closes, Math.max(10, Math.floor(params.emaMid / 2)));
          const atr = U.atr(candles, Math.max(7, Math.floor(params.atrPeriod / 2)));
          const last = candles[aIdx];
          const ef = emaF[aIdx], es = emaS[aIdx];
          let bias = 'neutral', score = 40;
          if (ef != null && es != null) {
            if (last.close > ef && ef > es) { bias = 'bullish'; score = 75; }
            else if (last.close < ef && ef < es) { bias = 'bearish'; score = 75; }
            else if (last.close > es) { bias = 'bullish'; score = 58; }
            else if (last.close < es) { bias = 'bearish'; score = 58; }
          }
          // simple structure from aggregated swings
          const sh = U.pivotHighs(candles.slice(0, aIdx + 1), 2).slice(-3);
          const sl = U.pivotLows(candles.slice(0, aIdx + 1), 2).slice(-3);
          const hh = sh.length>=2 && sh[sh.length-1].price > sh[sh.length-2].price;
          const hl = sl.length>=2 && sl[sl.length-1].price > sl[sl.length-2].price;
          const lh = sh.length>=2 && sh[sh.length-1].price < sh[sh.length-2].price;
          const ll = sl.length>=2 && sl[sl.length-1].price < sl[sl.length-2].price;
          if (hh && hl) { bias = 'bullish'; score = Math.max(score, 72); }
          if (lh && ll) { bias = 'bearish'; score = Math.max(score, 72); }
          return { label, bias, score, close: last.close, emaFast: ef, emaSlow: es, atr: atr[aIdx], structure: hh&&hl?'up':lh&&ll?'down':'mixed' };
        };

        if (cache.mtf.mid) res.mid = analyzeAgg(cache.mtf.mid, `x${params.mtfMidFactor}`);
        if (cache.mtf.high) res.high = analyzeAgg(cache.mtf.high, `x${params.mtfHighFactor}`);
        res.available = !!(res.mid || res.high);
        if (!res.available) {
          res.notes.push('Higher-timeframe feed unavailable; aggregated MTF confirmation unavailable.');
          res.alignment = 'unavailable';
          return res;
        }
        const biases = [res.mid?.bias, res.high?.bias].filter(Boolean);
        if (biases.length === 0) res.alignment = 'unavailable';
        else if (biases.every(b => b === 'bullish')) res.alignment = 'bullish_aligned';
        else if (biases.every(b => b === 'bearish')) res.alignment = 'bearish_aligned';
        else if (biases.includes('neutral')) res.alignment = 'mixed';
        else res.alignment = 'conflicting';
        if (res.alignment === 'conflicting') res.notes.push('Entry timeframe conflicts with higher timeframe.');
        return res;
      }
    },

    // ──────────────────────────────────────────────────────────────────────────
    // Scoring + Decision Engine
    // ──────────────────────────────────────────────────────────────────────────
    scoringEngine: {
      score(mods, params) {
        const U = MIE_ROOT.utils;
        // Weighted contributions (transparent). Each module contributes 0-100 scaled by weight.
        const weights = {
          structure: 0.20,
          trend: 0.15,
          momentum: 0.15,
          pa: 0.10,
          zone: 0.10,
          liquidity: 0.08,
          breakout: 0.10,
          volatility: 0.07,
          mtf: 0.05
        };
        const dirScore = (m, dir) => {
          if (!m) return 0;
          const b = m.bias || 'neutral';
          const s = U.clamp(m.score || 0, 0, 100);
          if (b === dir) return s;
          if (b === 'neutral') return s * 0.35;
          return -s * 0.6; // opposing evidence penalty
        };
        const compute = (dir) => {
          let total = 0;
          const parts = {};
          for (const [k, w] of Object.entries(weights)) {
            const val = dirScore(mods[k], dir);
            parts[k] = { weight: w, raw: mods[k]?.score ?? 0, bias: mods[k]?.bias ?? 'neutral', contribution: +(val * w).toFixed(2) };
            total += val * w;
          }
          // Normalize to 0-100
          const norm = U.clamp(Math.round(((total + 40) / 80) * 100), 0, 100);
          return { score: norm, parts };
        };
        const rise = compute('bullish');
        const fall = compute('bearish');

        // hard rejections
        const hardRejects = [];
        if (mods.regime?.regime?.toLowerCase().includes('erratic')) hardRejects.push('Market regime is erratic/abnormal');
        if (mods.volatility?.riseFallSuitability === 'poor') hardRejects.push('Volatility unsuitable for Rise/Fall');
        if (mods.mtf?.alignment === 'conflicting') hardRejects.push('Higher timeframe conflicts with entry timeframe');
        if (mods.regime?.regime === 'Ranging' && mods.breakout?.score < 20) hardRejects.push('Ranging market without confirmed boundary setup');
        if (mods.volatility?.state === 'contraction' && mods.breakout?.score < 25) hardRejects.push('Consolidation without confirmed breakout/retest');

        return { rise, fall, hardRejects, weights };
      }
    },

    decisionEngine: {
      decide(cache, params, idx, mods) {
        const U = MIE_ROOT.utils;
        const scoring = MIE_ROOT.scoringEngine.score(mods, params);
        const c = cache.candles[idx];
        const atrNow = cache.atr[idx] || 1;
        const close = c.close;
        const reasons = [];
        const blockers = [...scoring.hardRejects];

        // Stage A context
        const regime = mods.regime?.regime || 'Unknown';
        const dominant = mods.trend?.bias || 'neutral';
        // Stage B setup identification
        const setup = this.identifySetup(mods);
        // Stage C validation
        const nearOppSupply = mods.zones?.nearestSupply && Math.abs(mods.zones.nearestSupply.bottom - close) < atrNow * 0.8;
        const nearOppDemand = mods.zones?.nearestDemand && Math.abs(close - mods.zones.nearestDemand.top) < atrNow * 0.8;
        if (nearOppSupply) blockers.push('Price too close to overhead supply/resistance');
        if (nearOppDemand) blockers.push('Price too close to nearby demand/support');

        const agreeBull = this.countAgreement(mods, 'bullish');
        const agreeBear = this.countAgreement(mods, 'bearish');
        if (agreeBull < params.minModuleAgreement && agreeBear < params.minModuleAgreement) blockers.push('Insufficient module agreement');

        // Too-late/extended check
        const lastSwing = dominant === 'bullish' ? mods.structure?.lastSwingLow : mods.structure?.lastSwingHigh;
        if (lastSwing) {
          const move = Math.abs(close - lastSwing.price);
          if (move > atrNow * 4.5) blockers.push('Move appears extended; entry may be too late');
        }

        // No clear setup
        if (!setup.type) blockers.push('No confirmed setup (continuation/reversal/breakout/retest)');

        // Determine direction candidate
        let candidate = 'WAIT';
        let score = 0;
        if (scoring.rise.score >= scoring.fall.score + 5) { candidate = 'RISE'; score = scoring.rise.score; }
        else if (scoring.fall.score >= scoring.rise.score + 5) { candidate = 'FALL'; score = scoring.fall.score; }
        else { candidate = 'WAIT'; score = Math.max(scoring.rise.score, scoring.fall.score); }

        // Apply thresholds and hard blockers
        const minScore = candidate === 'RISE' ? params.minScoreRise : params.minScoreFall;
        const hasHardBlocker = blockers.some(b => ['Market regime is erratic/abnormal','Volatility unsuitable for Rise/Fall','Higher timeframe conflicts with entry timeframe'].includes(b));
        if (candidate === 'RISE' && (score < minScore || agreeBull < params.minModuleAgreement)) candidate = 'WAIT';
        if (candidate === 'FALL' && (score < minScore || agreeBear < params.minModuleAgreement)) candidate = 'WAIT';
        if (hasHardBlocker) candidate = 'WAIT';

        // Direction-specific blockers
        if (candidate === 'RISE' && nearOppSupply) candidate = 'WAIT';
        if (candidate === 'FALL' && nearOppDemand) candidate = 'WAIT';

        // Build reasons
        reasons.push(`Regime: ${regime}`);
        reasons.push(`Trend: ${mods.trend?.trend || 'unknown'}`);
        reasons.push(`Structure bias: ${mods.structure?.bias || 'neutral'}`);
        reasons.push(`Momentum: ${mods.momentum?.bias || 'neutral'} (RSI ${U.fmt(mods.momentum?.rsi,1)})`);
        reasons.push(`Volatility: ${mods.volatility?.state || 'unknown'} (${mods.volatility?.riseFallSuitability || 'n/a'})`);
        if (mods.mtf?.available) reasons.push(`MTF alignment: ${mods.mtf.alignment}`);
        else reasons.push('MTF confirmation unavailable');
        if (setup.type) reasons.push(`Setup: ${setup.type}${setup.confirmed ? ' (confirmed)' : ' (developing)'}`);
        if (mods.zones?.nearestDemand) reasons.push(`Nearest demand/support: ${U.fmt(mods.zones.nearestDemand.bottom)}-${U.fmt(mods.zones.nearestDemand.top)}`);
        if (mods.zones?.nearestSupply) reasons.push(`Nearest supply/resistance: ${U.fmt(mods.zones.nearestSupply.bottom)}-${U.fmt(mods.zones.nearestSupply.top)}`);
        for (const b of blockers.slice(0, 4)) reasons.push(`Blocker: ${b}`);

        const state = candidate === 'WAIT' ? 'WAIT' : (setup.confirmed ? 'ENTRY_CONFIRMED' : 'SETUP_DEVELOPING');
        const finalDecision = (state === 'ENTRY_CONFIRMED') ? (candidate === 'RISE' ? 'RISE ENTRY' : 'FALL ENTRY') : 'WAIT';
        const invalidation = this.invalidationLevel(mods, candidate, close, atrNow);
        const entryTiming = this.entryTiming(state, setup, candidate, score, blockers);
        const duration = this.suggestDuration(mods, candidate, state, score, setup, atrNow);
        const plannedDuration = (candidate !== 'WAIT') ? this.suggestDuration(mods, candidate, 'ENTRY_CONFIRMED', score, setup, atrNow) : null;

        if (duration && duration.primary) reasons.push(`Suggested duration: ${duration.primary.label} (${duration.reason})`);
        if (!duration?.primary && plannedDuration?.primary) reasons.push(`Duration if confirmed: ${plannedDuration.primary.label}`);

        return {
          decision: finalDecision,
          rawDirection: candidate,
          state, score, scoring, setup, regime, reasons, blockers,
          agreement: { bullish: agreeBull, bearish: agreeBear },
          entryPrice: state === 'ENTRY_CONFIRMED' ? close : null,
          invalidation,
          entryTiming,
          duration,
          plannedDuration,
          timestamp: c.time
        };
      },
      countAgreement(mods, dir) {
        const keys = ['structure','trend','momentum','pa','breakout','liquidity','mtf'];
        let n = 0;
        for (const k of keys) { if (mods[k]?.bias === dir && (mods[k]?.score || 0) >= 20) n++; }
        // MTF: alignment counts
        if (dir === 'bullish' && mods.mtf?.alignment === 'bullish_aligned') n++;
        if (dir === 'bearish' && mods.mtf?.alignment === 'bearish_aligned') n++;
        return n;
      },
      identifySetup(mods) {
        const setups = mods.breakout?.setups || [];
        const confirmed = setups.filter(s => s.confirmed).sort((a,b)=>b.strength-a.strength)[0];
        if (confirmed) return { type: confirmed.type, confirmed: true, strength: confirmed.strength, level: confirmed.level };
        const developing = setups.sort((a,b)=>b.strength-a.strength)[0];
        if (developing) return { type: developing.type, confirmed: false, strength: developing.strength, level: developing.level };
        // fallback: continuation/reversal hints
        if (mods.structure?.chochBull || mods.structure?.chochBear) return { type: mods.structure.chochBull ? 'reversal_up' : 'reversal_down', confirmed: false, strength: 55 };
        if (mods.trend?.bias === 'bullish' && mods.pa?.bias === 'bullish') return { type: 'continuation_up', confirmed: false, strength: 45 };
        if (mods.trend?.bias === 'bearish' && mods.pa?.bias === 'bearish') return { type: 'continuation_down', confirmed: false, strength: 45 };
        return { type: null, confirmed: false, strength: 0 };
      },
      invalidationLevel(mods, dir, close, atrNow) {
        if (dir === 'RISE') {
          const sl = mods.structure?.lastSwingLow?.price;
          if (sl != null) return sl - atrNow * 0.1;
          const dz = mods.zones?.nearestDemand?.bottom;
          if (dz != null) return dz - atrNow * 0.1;
          return close - atrNow * 1.2;
        }
        if (dir === 'FALL') {
          const sh = mods.structure?.lastSwingHigh?.price;
          if (sh != null) return sh + atrNow * 0.1;
          const sz = mods.zones?.nearestSupply?.top;
          if (sz != null) return sz + atrNow * 0.1;
          return close + atrNow * 1.2;
        }
        return null;
      },
      entryTiming(state, setup, candidate, score, blockers) {
        if (state === 'ENTRY_CONFIRMED') return { status: 'ENTER_NOW', label: 'Enter now (confirmed close)', reason: 'Setup confirmed on closed candle with acceptable confluence.' };
        if (candidate !== 'WAIT' && setup?.type) return { status: 'WAIT_CONFIRMATION', label: 'Wait for candle close confirmation', reason: 'Directional setup is developing but not yet confirmed.' };
        if (blockers && blockers.length) return { status: 'WAIT', label: 'Wait - conditions incomplete', reason: blockers[0] };
        return { status: 'NO_TRADE', label: 'No trade', reason: 'No valid edge detected.' };
      },
      suggestDuration(mods, dir, state, score, setup, atrNow) {
        if (dir === 'WAIT' || state !== 'ENTRY_CONFIRMED') {
          return { primary: null, alternatives: [], reason: 'No confirmed entry; duration suggestion withheld.' };
        }
        const U = MIE_ROOT.utils;
        const vol = mods.volatility || {};
        const regime = (mods.regime?.regime || '').toLowerCase();
        const trendScore = mods.trend?.score || 0;
        const momScore = mods.momentum?.score || 0;
        const atrRatio = vol.atrRatio || 1;
        const isTrend = regime.includes('trending');
        const isRange = regime.includes('rang') || regime.includes('consolidat');
        const isReversal = regime.includes('reversal');
        const isExpansion = vol.state === 'expansion';
        const strong = score >= 78 && trendScore >= 60 && momScore >= 55;
        const moderate = score >= 68;

        // Heuristic duration model (not statistically validated). Uses analysis timeframe bars as base.
        let bars = 3;
        let confidence = 'medium';
        let reason = 'Moderate momentum and volatility';
        if (isReversal) { bars = 2; confidence = 'low-medium'; reason = 'Reversal setups can fail quickly; use shorter expiry'; }
        else if (isExpansion && atrRatio > 1.4) { bars = 2; confidence = 'medium'; reason = 'Fast volatility expansion favors short expiry'; }
        else if (isRange) { bars = 2; confidence = 'medium'; reason = 'Range conditions favor quicker exits'; }
        else if (isTrend && strong) { bars = 5; confidence = 'medium-high'; reason = 'Strong trend alignment supports a slightly longer expiry'; }
        else if (isTrend && moderate) { bars = 3; confidence = 'medium'; reason = 'Trend continuation with moderate strength'; }

        // Map bar-count suggestion to common Rise/Fall durations
        const options = [
          { key: 's15', label: '15s', seconds: 15, bars: 1 },
          { key: 's30', label: '30s', seconds: 30, bars: 2 },
          { key: 'm1',  label: '1m',  seconds: 60, bars: 3 },
          { key: 'm2',  label: '2m',  seconds: 120, bars: 5 },
          { key: 'm5',  label: '5m',  seconds: 300, bars: 8 },
          { key: 't1',  label: '1 candle', seconds: null, bars: 1 },
          { key: 't3',  label: '3 candles', seconds: null, bars: 3 },
          { key: 't5',  label: '5 candles', seconds: null, bars: 5 }
        ];
        const pick = (target) => options.filter(o => o.bars === target);
        let primary = pick(bars)[0] || options[2];
        // prefer candle-based suggestion for chart-agnostic use, include time alternatives
        if (bars <= 2) primary = { key:'t2', label:'2 candles', seconds:null, bars:2 };
        if (bars === 3) primary = { key:'t3', label:'3 candles', seconds:null, bars:3 };
        if (bars >= 5) primary = { key:'t5', label:'5 candles', seconds:null, bars:5 };

        const alts = [];
        if (primary.bars <= 2) { alts.push({label:'15s', type:'time'}, {label:'30s', type:'time'}, {label:'1 candle', type:'candles'}); }
        else if (primary.bars === 3) { alts.push({label:'1m', type:'time'}, {label:'2m', type:'time'}, {label:'5 candles', type:'candles'}); }
        else { alts.push({label:'2m', type:'time'}, {label:'5m', type:'time'}, {label:'3 candles', type:'candles'}); }

        return {
          primary,
          alternatives: alts,
          confidence,
          reason,
          disclaimer: 'Duration is a heuristic based on current volatility/regime, not a guaranteed outcome. Validate per symbol/timeframe.'
        };
      }
    },

    // ──────────────────────────────────────────────────────────────────────────
    // Explanation Engine
    // ──────────────────────────────────────────────────────────────────────────
    explanationEngine: {
      build(mods, decision) {
        const U = MIE_ROOT.utils;
        const parts = [];
        const regime = mods.regime?.regime || 'unknown regime';
        const trend = mods.trend?.trend || 'unknown trend';
        parts.push(`Market is in ${regime.toLowerCase()} with ${trend.toLowerCase()}.`);

        if (mods.structure?.bias === 'bullish') parts.push('Structure shows bullish behavior (HH/HL or bullish break).');
        else if (mods.structure?.bias === 'bearish') parts.push('Structure shows bearish behavior (LH/LL or bearish break).');
        else parts.push('Structure is mixed or unclear.');

        if (mods.zones?.nearestDemand && decision.rawDirection !== 'FALL') parts.push(`Price is interacting near demand/support ${U.fmt(mods.zones.nearestDemand.bottom)}-${U.fmt(mods.zones.nearestDemand.top)}.`);
        if (mods.zones?.nearestSupply && decision.rawDirection !== 'RISE') parts.push(`Price is near supply/resistance ${U.fmt(mods.zones.nearestSupply.bottom)}-${U.fmt(mods.zones.nearestSupply.top)}.`);

        if (mods.pa?.patterns?.length) {
          const top = mods.pa.patterns.slice().sort((a,b)=>b.weight-a.weight)[0];
          if (top && top.dir !== 'neutral') parts.push(`${top.name} detected (${top.dir}).`);
        }
        if (mods.momentum?.bias === 'bullish') parts.push('Momentum is recovering/supportive for bullish moves.');
        if (mods.momentum?.bias === 'bearish') parts.push('Momentum is supportive for bearish moves.');
        if (mods.momentum?.bullDiv) parts.push('Bullish RSI divergence is present.');
        if (mods.momentum?.bearDiv) parts.push('Bearish RSI divergence is present.');

        if (mods.volatility?.riseFallSuitability === 'poor') parts.push('Volatility is unfavorable; avoid forcing entries.');
        else if (mods.volatility?.state === 'contraction') parts.push('Volatility is contracted; wait for confirmed breakout.');
        else if (mods.volatility?.state === 'expansion') parts.push('Volatility is expanding; confirmation is important.');

        if (mods.mtf?.available) parts.push(`Higher-timeframe context is ${mods.mtf.alignment.replace(/_/g,' ')}.`);
        else parts.push('Higher-timeframe confirmation is unavailable from current chart data.');

        if (decision.decision === 'RISE ENTRY') parts.push('Conditions align for a confirmed RISE entry, but risk remains.');
        else if (decision.decision === 'FALL ENTRY') parts.push('Conditions align for a confirmed FALL entry, but risk remains.');
        else parts.push('No high-quality entry is confirmed. WAIT.');
        if (decision.entryTiming?.label) parts.push(`Entry timing: ${decision.entryTiming.label}.`);
        if (decision.duration?.primary?.label) parts.push(`Suggested duration: ${decision.duration.primary.label} (${decision.duration.reason}).`);

        return parts.join(' ');
      }
    },

    // ──────────────────────────────────────────────────────────────────────────
    // Backtest Engine (closed-candle, non-repainting)
    // ──────────────────────────────────────────────────────────────────────────
    backtestEngine: {
      run(cache, params, decisions) {
        const U = MIE_ROOT.utils;
        const candles = cache.candles;
        const lookback = Math.min(params.backtestLookback, candles.length);
        const start = Math.max(0, candles.length - lookback);
        const trades = [];
        let lastSignalIdx = -999;
        for (let i = start; i < candles.length - 2; i++) {
          const d = decisions[i];
          if (!d || d.state !== 'ENTRY_CONFIRMED') continue;
          if (i - lastSignalIdx < params.signalCooldownBars) continue;
          lastSignalIdx = i;
          const dir = d.decision === 'RISE ENTRY' ? 'RISE' : d.decision === 'FALL ENTRY' ? 'FALL' : null;
          if (!dir) continue;
          const entry = candles[i].close;
          const next = candles[i + 1]; // next closed candle outcome (simple 1-bar evaluation)
          const next2 = candles[i + 2];
          const outcome1 = dir === 'RISE' ? (next.close > entry) : (next.close < entry);
          const outcome2 = dir === 'RISE' ? (next2.close > entry) : (next2.close < entry);
          const mfe1 = dir === 'RISE' ? (next.high - entry) : (entry - next.low);
          const mae1 = dir === 'RISE' ? (entry - next.low) : (next.high - entry);
          trades.push({ idx: i, dir, entry, outcome1, outcome2, mfe1, mae1, regime: d.regime });
        }
        const total = trades.length;
        const wins1 = trades.filter(t => t.outcome1).length;
        const wins2 = trades.filter(t => t.outcome2).length;
        const rise = trades.filter(t => t.dir === 'RISE');
        const fall = trades.filter(t => t.dir === 'FALL');
        const byRegime = {};
        for (const t of trades) {
          const k = t.regime || 'Unknown';
          byRegime[k] = byRegime[k] || { total: 0, wins1: 0 };
          byRegime[k].total++; if (t.outcome1) byRegime[k].wins1++;
        }
        return {
          total, wins1, wins2,
          winRate1: total ? (wins1 / total) * 100 : 0,
          winRate2: total ? (wins2 / total) * 100 : 0,
          rise: rise.length, fall: fall.length,
          avgMFE: U.avg(trades.map(t => t.mfe1)),
          avgMAE: U.avg(trades.map(t => t.mae1)),
          byRegime
        };
      }
    },

    // ──────────────────────────────────────────────────────────────────────────
    // Visualization
    // ──────────────────────────────────────────────────────────────────────────
    visualization: {
      roundRect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
        ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r); ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath();
      },
      drawZones(ctx, analysis, pad, spacing, yFunc, start, end, params) {
        if (!params.showZones) return;
        for (const z of analysis.zones || []) {
          const yTop = yFunc(z.top), yBot = yFunc(z.bottom);
          const x0 = pad, x1 = pad + (end - start) * spacing;
          const isSupply = z.type === 'supply' || z.type === 'resistance';
          ctx.fillStyle = isSupply ? 'rgba(255,77,79,0.10)' : 'rgba(0,200,81,0.10)';
          ctx.strokeStyle = isSupply ? 'rgba(255,77,79,0.35)' : 'rgba(0,200,81,0.35)';
          ctx.lineWidth = 1;
          ctx.fillRect(x0, Math.min(yTop,yBot), x1-x0, Math.max(2, Math.abs(yBot-yTop)));
          ctx.strokeRect(x0, Math.min(yTop,yBot), x1-x0, Math.max(2, Math.abs(yBot-yTop)));
          ctx.fillStyle = isSupply ? '#ff8a8a' : '#7dffb2';
          ctx.font = '10px Arial';
          ctx.fillText(`${z.type} ${z.score}`, x0 + 6, Math.min(yTop,yBot) + 12);
        }
        if (params.showFVG) {
          for (const f of analysis.fvgs || []) {
            const yTop = yFunc(f.top), yBot = yFunc(f.bottom);
            ctx.fillStyle = f.type === 'bullish_fvg' ? 'rgba(0,229,255,0.08)' : 'rgba(255,165,0,0.08)';
            ctx.fillRect(pad, Math.min(yTop,yBot), (end-start)*spacing, Math.max(1, Math.abs(yBot-yTop)));
          }
        }
      },
      drawStructure(ctx, analysis, candles, pad, spacing, yFunc, start, end, params) {
        if (!params.showStructure) return;
        const vis = candles.slice(start, end);
        // swing points
        ctx.font = '10px Arial';
        for (const p of (analysis.swingHighs || [])) {
          if (p.idx < start || p.idx >= end) continue;
          const x = pad + (p.idx - start) * spacing + spacing/2;
          const y = yFunc(p.price) - 8;
          ctx.fillStyle = '#ff6b6b'; ctx.fillText('SH', x - 6, y);
        }
        for (const p of (analysis.swingLows || [])) {
          if (p.idx < start || p.idx >= end) continue;
          const x = pad + (p.idx - start) * spacing + spacing/2;
          const y = yFunc(p.price) + 14;
          ctx.fillStyle = '#00c851'; ctx.fillText('SL', x - 6, y);
        }
        // BOS/CHoCH labels
        for (const e of (analysis.structureEvents || [])) {
          if (e.idx < start || e.idx >= end) continue;
          const x = pad + (e.idx - start) * spacing + spacing/2;
          const y = yFunc(e.price) + (e.dir === 'bullish' ? -18 : 18);
          ctx.fillStyle = e.type === 'CHoCH' ? '#ffd166' : (e.dir === 'bullish' ? '#00e676' : '#ff5252');
          ctx.font = 'bold 10px Arial';
          ctx.fillText(`${e.type}`, x - 14, y);
        }
      },
      drawEMAs(ctx, cache, pad, spacing, yFunc, start, end, params) {
        if (!params.showEMAs) return;
        const lines = [
          { arr: cache.emaFast, color: '#00e5ff', w: 1.2 },
          { arr: cache.emaMid, color: '#ffa726', w: 1.2 },
          { arr: cache.emaSlow, color: '#b388ff', w: 1.1 },
        ];
        for (const L of lines) {
          ctx.strokeStyle = L.color; ctx.lineWidth = L.w; ctx.beginPath();
          let started = false;
          for (let i = start; i < end; i++) {
            const v = L.arr[i]; if (v == null || !isFinite(v)) { started = false; continue; }
            const x = pad + (i - start) * spacing + spacing/2;
            const y = yFunc(v);
            if (!started) { ctx.moveTo(x,y); started = true; } else ctx.lineTo(x,y);
          }
          ctx.stroke();
        }
      },
      drawSignals(ctx, decisions, candles, pad, spacing, yFunc, start, end, params) {
        if (!params.showSignals) return;
        for (let i = start; i < end; i++) {
          const d = decisions[i]; if (!d) continue;
          if (d.state !== 'ENTRY_CONFIRMED') continue;
          const c = candles[i]; if (!c) continue;
          const x = pad + (i - start) * spacing + spacing/2;
          const isRise = d.decision === 'RISE ENTRY';
          const y = isRise ? yFunc(c.low) + 18 : yFunc(c.high) - 18;
          ctx.fillStyle = isRise ? '#00c851' : '#ff4d4f';
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 1;
          ctx.beginPath();
          if (isRise) { ctx.moveTo(x, y-10); ctx.lineTo(x-6, y); ctx.lineTo(x+6, y); }
          else { ctx.moveTo(x, y+10); ctx.lineTo(x-6, y); ctx.lineTo(x+6, y); }
          ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.font = 'bold 10px Arial'; ctx.fillStyle = isRise ? '#00c851' : '#ff4d4f';
          ctx.fillText(isRise ? 'RISE' : 'FALL', x - 14, isRise ? y + 12 : y - 12);
        }
      },
      drawDashboard(ctx, pad, spacing, end, start, params, decision, mods, backtest) {
        if (!params.showDashboard || !decision) return;
        const W = params.dashboardWidth || 340;
        const H = 360;
        const x = pad + 10, y = 10;
        ctx.save();
        ctx.fillStyle = 'rgba(8,14,24,0.88)';
        ctx.strokeStyle = 'rgba(255,69,0,0.35)';
        ctx.lineWidth = 1;
        this.roundRect(ctx, x, y, W, H, 10); ctx.fill(); ctx.stroke();

        const line = (txt, yy, color='#dbe7ff', font='11px Arial') => { ctx.fillStyle=color; ctx.font=font; ctx.fillText(txt, x+10, yy); };
        line('ALGocdk MIE', y+18, '#FF4500', 'bold 13px Arial');
        line(`Decision: ${decision.decision}`, y+36, decision.decision==='RISE ENTRY'?'#00c851':decision.decision==='FALL ENTRY'?'#ff4d4f':'#ffd166', 'bold 12px Arial');
        line(`State: ${decision.state} | Score: ${decision.score}/100`, y+52, '#9fb3c8');
        line(`Regime: ${mods.regime?.regime || '-'}`, y+68);
        line(`Trend: ${mods.trend?.trend || '-'}`, y+84);
        line(`Structure: ${mods.structure?.bias || '-'}  Vol: ${mods.volatility?.state || '-'}`, y+100);
        line(`RSI: ${MIE_ROOT.utils.fmt(mods.momentum?.rsi,1)}  MACD: ${MIE_ROOT.utils.fmt(mods.momentum?.macd?.h,5)}`, y+116);
        line(`MTF: ${mods.mtf?.available ? mods.mtf.alignment : 'unavailable'}`, y+132);
        line(`Setup: ${decision.setup?.type || 'none'} ${decision.setup?.confirmed?'(confirmed)':'(developing)'}`, y+148);
        line(`Entry timing: ${decision.entryTiming?.label || '-'}`, y+164, decision.entryTiming?.status==='ENTER_NOW'?'#b9f6ca':'#ffd166');
        if (decision.entryPrice != null) line(`Entry: ${MIE_ROOT.utils.fmt(decision.entryPrice)}  Inv: ${MIE_ROOT.utils.fmt(decision.invalidation)}`, y+180, '#b9f6ca');
        else line(`Invalidation ref: ${MIE_ROOT.utils.fmt(decision.invalidation)}`, y+180, '#9fb3c8');
        const durObj = decision.duration?.primary ? decision.duration : decision.plannedDuration;
        const dur = durObj?.primary?.label || 'WAIT - no duration';
        const alts = (durObj?.alternatives||[]).map(a=>a.label).join(', ');
        line(`Suggested duration: ${dur}${decision.duration?.primary ? '' : (durObj?.primary ? ' (if confirmed)' : '')}`, y+196, durObj?.primary ? '#00e5ff' : '#9fb3c8');
        if (alts) line(`Alternatives: ${alts}`, y+212, '#9fb3c8');
        const ns = mods.zones?.nearestSupply, nd = mods.zones?.nearestDemand;
        line(`Supply: ${ns ? MIE_ROOT.utils.fmt(ns.bottom)+'-'+MIE_ROOT.utils.fmt(ns.top) : '-'}`, y+228, '#ff9999');
        line(`Demand: ${nd ? MIE_ROOT.utils.fmt(nd.bottom)+'-'+MIE_ROOT.utils.fmt(nd.top) : '-'}`, y+244, '#99ffcc');
        if (params.showBacktest && backtest) {
          line(`Backtest (${backtest.total}): 1-bar ${backtest.winRate1.toFixed(1)}% | 2-bar ${backtest.winRate2.toFixed(1)}%`, y+264, '#ffd166');
          line(`RISE ${backtest.rise} / FALL ${backtest.fall}  AvgMFE ${MIE_ROOT.utils.fmt(backtest.avgMFE,5)} MAE ${MIE_ROOT.utils.fmt(backtest.avgMAE,5)}`, y+280, '#9fb3c8');
        }
        if (params.showExplanations) {
          ctx.fillStyle = '#c7d7ee'; ctx.font = '10px Arial';
          const txt = (decision.explanation || '').slice(0, 260);
          this.wrapText(ctx, txt, x+10, y+300, W-20, 14);
        }
        // disclaimer
        ctx.fillStyle = '#94a3b8'; ctx.font = '9px Arial';
        ctx.fillText('Score/duration are analysis heuristics, not guaranteed outcomes.', x+10, y+H-8);
        ctx.restore();
      },
      wrapText(ctx, text, x, y, maxWidth, lineHeight) {
        const words = (text || '').split(/\s+/); let line = ''; let yy = y;
        for (let n = 0; n < words.length; n++) {
          const test = line + words[n] + ' ';
          if (ctx.measureText(test).width > maxWidth && n > 0) { ctx.fillText(line, x, yy); line = words[n] + ' '; yy += lineHeight; }
          else line = test;
        }
        ctx.fillText(line, x, yy);
      }
    }
  },

  // ────────────────────────────────────────────────────────────────────────────
  // Algocdk indicator API
  // ────────────────────────────────────────────────────────────────────────────
  calculate: function(data, params) {
    const MIE = this.MIE;
    MIE_ROOT = MIE;
    const U = MIE_ROOT.utils;
    const p = { ...this.defaultParams, ...(params || {}) };
    const candles = MIE_ROOT.dataManager.normalize(data);
    const n = candles.length;
    const out = new Array(n).fill(null);
    if (n < 60) {
      this._mie = { candles, decisions: out.map(()=>null), analysisByIdx: [], backtest: null, params: p, lastDecision: null };
      return out;
    }

    const cache = MIE_ROOT.dataManager.buildCache(candles, p);
    const decisions = new Array(n).fill(null);
    const analysisByIdx = new Array(n).fill(null);
    let lastConfirmedIdx = -999;

    // analyze each bar; for performance, do full module work every bar but zones use lookback windows.
    for (let i = 55; i < n; i++) {
      const structure = MIE_ROOT.structureEngine.analyze(cache, p, i);
      const zones = MIE_ROOT.zoneEngine.analyze(cache, p, i);
      const inDemand = !!(zones.nearestDemand && candles[i].low <= zones.nearestDemand.top && candles[i].high >= zones.nearestDemand.bottom);
      const inSupply = !!(zones.nearestSupply && candles[i].low <= zones.nearestSupply.top && candles[i].high >= zones.nearestSupply.bottom);
      const liquidity = MIE_ROOT.liquidityEngine.analyze(cache, p, i, zones);
      const pa = MIE_ROOT.priceActionEngine.analyze(cache, p, i, { inDemand, inSupply });
      const trend = MIE_ROOT.trendEngine.analyze(cache, p, i);
      const momentum = MIE_ROOT.momentumEngine.analyze(cache, p, i);
      const volatility = MIE_ROOT.volatilityEngine.analyze(cache, p, i);
      const breakout = MIE_ROOT.breakoutReversalEngine.analyze(cache, p, i, structure, zones, momentum, pa);
      const regime = MIE_ROOT.regimeClassifier.classify(cache, p, i, trend, volatility, structure, momentum);
      const mtf = MIE_ROOT.mtfEngine.analyze(cache, p, i);

      // module biases for scoring/decision
      const zoneBias = inDemand ? 'bullish' : inSupply ? 'bearish' : 'neutral';
      const zoneScore = inDemand ? (zones.nearestDemand?.score || 40) : inSupply ? (zones.nearestSupply?.score || 40) : 20;
      const mods = {
        structure,
        trend,
        momentum,
        pa,
        zones: { ...zones, bias: zoneBias, score: zoneScore },
        liquidity,
        volatility: { ...volatility, bias: 'neutral', score: volatility.score },
        breakout,
        regime,
        mtf: { ...mtf, bias: mtf.alignment === 'bullish_aligned' ? 'bullish' : mtf.alignment === 'bearish_aligned' ? 'bearish' : 'neutral', score: mtf.available ? 70 : 20 }
      };

      let decision = MIE_ROOT.decisionEngine.decide(cache, p, i, mods);
      // cooldown for confirmed entries
      if (decision.state === 'ENTRY_CONFIRMED' && (i - lastConfirmedIdx) < p.signalCooldownBars) {
        decision = { ...decision, decision: 'WAIT', state: 'SETUP_DEVELOPING', blockers: [...decision.blockers, `Cooldown active (${p.signalCooldownBars} bars)`] };
      }
      if (decision.state === 'ENTRY_CONFIRMED') lastConfirmedIdx = i;

      // developing vs confirmed: last candle is developing unless explicitly historical closed? In live chart last is current; mark as developing.
      if (i === n - 1 && decision.state === 'ENTRY_CONFIRMED') {
        decision = { ...decision, decision: 'WAIT', state: 'SETUP_DEVELOPING', blockers: [...decision.blockers, 'Live candle developing - waiting for close confirmation'] };
      }

      decision.explanation = MIE_ROOT.explanationEngine.build(mods, decision);
      decisions[i] = decision;
      analysisByIdx[i] = { idx: i, ...mods, decision };

      // encode minimal signal for potential consumers; draw uses decisions.
      if (decision.state === 'ENTRY_CONFIRMED') out[i] = decision.decision === 'RISE ENTRY' ? 1 : -1;
      else out[i] = null;
    }

    const backtest = MIE_ROOT.backtestEngine.run(cache, p, decisions);
    // collect structure events and swings for visible draw
    const structureEvents = [];
    const swingHighs = cache.swingsH;
    const swingLows = cache.swingsL;
    for (let i = 55; i < n; i++) { const ev = analysisByIdx[i]?.structure?.events || []; for (const e of ev) structureEvents.push(e); }

    this._mie = {
      candles, cache, decisions, analysisByIdx, backtest, params: p,
      lastDecision: decisions[n - 1] || decisions[n - 2] || null,
      structureEvents, swingHighs, swingLows
    };
    return out;
  },

  draw: function(ctx, values, pad, spacing, yFunc, params, visibleStartIdx) {
    const MIE = this.MIE;
    MIE_ROOT = MIE;
    const V = MIE_ROOT.visualization;
    const S = this._mie;
    if (!S || !S.candles || !S.candles.length) return;
    const p = { ...this.defaultParams, ...(params || {}), ...(S.params || {}) };
    const start = Math.max(0, visibleStartIdx || 0);
    const end = Math.min(S.candles.length, start + (values ? values.length : 0));
    const lastIdx = Math.min(S.candles.length - 1, end - 1);
    const lastAnalysis = S.analysisByIdx[lastIdx] || S.analysisByIdx[S.candles.length - 1];
    const decision = lastAnalysis?.decision || S.lastDecision;

    // Draw EMAs, zones, structure, signals
    try { V.drawEMAs(ctx, S.cache, pad, spacing, yFunc, start, end, p); } catch(e) { console.error('MIE drawEMAs', e); }
    try { V.drawZones(ctx, { zones: lastAnalysis?.zones?.zones || [], fvgs: lastAnalysis?.zones?.fvgs || [] }, pad, spacing, yFunc, start, end, p); } catch(e) { console.error('MIE drawZones', e); }
    try {
      V.drawStructure(ctx, {
        swingHighs: S.swingHighs || [],
        swingLows: S.swingLows || [],
        structureEvents: (S.structureEvents || []).filter(e => e.idx >= start - 50 && e.idx <= end)
      }, S.candles, pad, spacing, yFunc, start, end, p);
    } catch(e) { console.error('MIE drawStructure', e); }
    try { V.drawSignals(ctx, S.decisions, S.candles, pad, spacing, yFunc, start, end, p); } catch(e) { console.error('MIE drawSignals', e); }

    // Dashboard uses visible canvas coordinates; place in top-left of chart area.
    try { V.drawDashboard(ctx, pad, spacing, end, start, p, decision, lastAnalysis || {}, S.backtest); } catch(e) { console.error('MIE drawDashboard', e); }
  }
});
return indicator;
})()
