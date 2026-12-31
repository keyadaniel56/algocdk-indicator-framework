(function () {
  'use strict';

  const AIE = {
    meta: {
      id: 'apex-intelligence-engine',
      name: 'Apex Intelligence Engine (AIE)',
      version: '1.0.0',
      description: 'Proprietary market intelligence and trade-entry decision engine for Deriv Rise/Fall and Higher/Lower contracts. Quality-first, no-trade biased.'
    },

    defaultParams: {
      // Structure
      swingLookback: 2,
      structureLookback: 120,
      minStructureBars: 30,
      // Breakout/Retest
      breakoutLookback: 20,
      breakoutAtrMult: 0.35,
      retestToleranceAtr: 0.35,
      retestWindowBars: 12,
      // Zones
      zoneLookback: 160,
      zoneMergeAtr: 0.4,
      maxZones: 8,
      // Momentum/Volatility
      emaFast: 21,
      emaSlow: 55,
      rsiPeriod: 14,
      atrPeriod: 14,
      atrAvgPeriod: 40,
      rocPeriod: 8,
      // Scoring / gating
      minScore: 68,
      strongScore: 82,
      minConfirmations: 3,
      maxConflictPenalty: 28,
      cooldownBars: 4,
      signalExpiryBars: 3,
      // Contract
      contractPreference: 'auto', // auto | rise_fall | higher_lower
      allowHigherLower: true,
      allowRiseFall: true,
      payoutAssumption: 0.85, // used only for expectancy labeling
      // Duration (seconds baseline for 1m; engine adapts)
      minDurationSec: 15,
      maxDurationSec: 900,
      // UI
      showDashboard: true,
      showZones: true,
      showSignals: true,
      showStructure: true,
      showReasons: true,
      historySize: 8,
      // Signal behavior
      signalOnCloseOnly: true, // recommended: confirm on candle close to avoid disappearing/flipping signals
      // MTF factors (multiples of current timeframe candles)
      mtfFactors: [5, 15]
    },

    // ----------------------------- utils -----------------------------
    U: {
      clamp(v, a, b) { return Math.max(a, Math.min(b, v)); },
      n(v, d = 0) { return Number.isFinite(v) ? v : d; },
      avg(arr) { return arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : 0; },
      sum(arr) { return arr.reduce((s, v) => s + v, 0); },
      stdev(arr) {
        if (arr.length < 2) return 0;
        const m = this.avg(arr);
        return Math.sqrt(arr.reduce((s, v) => s + (v - m) * (v - m), 0) / arr.length);
      },
      ema(values, period) {
        const out = new Array(values.length).fill(null);
        if (!values.length || period < 1) return out;
        const k = 2 / (period + 1);
        let prev = values[0];
        for (let i = 0; i < values.length; i++) {
          const v = values[i];
          prev = i === 0 ? v : (v * k + prev * (1 - k));
          out[i] = prev;
        }
        return out;
      },
      sma(values, period) {
        const out = new Array(values.length).fill(null);
        let sum = 0;
        for (let i = 0; i < values.length; i++) {
          sum += values[i];
          if (i >= period) sum -= values[i - period];
          if (i >= period - 1) out[i] = sum / period;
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
          const tr = i === 0 ? (c.high - c.low) : Math.max(
            c.high - c.low,
            Math.abs(c.high - prevClose),
            Math.abs(c.low - prevClose)
          );
          trs.push(tr);
          prevClose = c.close;
        }
        let prev = null;
        const k = 1 / period;
        for (let i = 0; i < trs.length; i++) {
          if (i < period - 1) continue;
          if (i === period - 1) prev = this.avg(trs.slice(0, period));
          else prev = (trs[i] - prev) * k + prev;
          out[i] = prev;
        }
        for (let i = 0; i < out.length; i++) if (out[i] == null) out[i] = out.find(v => v != null) || 0;
        return out;
      },
      rsi(closes, period) {
        const out = new Array(closes.length).fill(null);
        if (closes.length < period + 1) return out.fill(50);
        let gains = 0, losses = 0;
        for (let i = 1; i <= period; i++) {
          const d = closes[i] - closes[i - 1];
          if (d >= 0) gains += d; else losses -= d;
        }
        let avgGain = gains / period, avgLoss = losses / period;
        out[period] = avgLoss === 0 ? 100 : 100 - (100 / (1 + avgGain / avgLoss));
        for (let i = period + 1; i < closes.length; i++) {
          const d = closes[i] - closes[i - 1];
          avgGain = ((avgGain * (period - 1)) + Math.max(d, 0)) / period;
          avgLoss = ((avgLoss * (period - 1)) + Math.max(-d, 0)) / period;
          out[i] = avgLoss === 0 ? 100 : 100 - (100 / (1 + avgGain / avgLoss));
        }
        for (let i = 0; i < out.length; i++) if (out[i] == null) out[i] = out[period] ?? 50;
        return out;
      },
      roc(values, period) {
        const out = new Array(values.length).fill(0);
        for (let i = period; i < values.length; i++) {
          const base = values[i - period];
          out[i] = base ? ((values[i] - base) / base) * 100 : 0;
        }
        return out;
      },
      pct(a, b) { return b ? ((a - b) / Math.abs(b)) * 100 : 0; },
      body(c) { return Math.abs(c.close - c.open); },
      range(c) { return Math.max(1e-9, c.high - c.low); },
      upperWick(c) { return c.high - Math.max(c.open, c.close); },
      lowerWick(c) { return Math.min(c.open, c.close) - c.low; },
      isBull(c) { return c.close > c.open; },
      isBear(c) { return c.close < c.open; },
      tfSec(candles) {
        if (!candles || candles.length < 2) return 60;
        const d = candles[candles.length - 1].time - candles[candles.length - 2].time;
        return d > 0 ? d : 60;
      },
      fmtDur(sec) {
        if (sec < 60) return { value: Math.max(5, Math.round(sec)), unit: 'seconds', label: `${Math.max(5, Math.round(sec))} seconds` };
        if (sec % 60 === 0) {
          const m = sec / 60;
          return { value: m, unit: 'minutes', label: `${m} minute${m === 1 ? '' : 's'}` };
        }
        const m = Math.round(sec / 60);
        return { value: m, unit: 'minutes', label: `${m} minutes` };
      },
      fmtPrice(p) {
        const abs = Math.abs(p);
        const digits = abs >= 1000 ? 2 : abs >= 1 ? 4 : 5;
        return Number(p).toFixed(digits);
      }
    },

    // -------------------------- data/cache ---------------------------
    buildCache(candles, params) {
      const U = this.U;
      const closes = candles.map(c => c.close);
      const highs = candles.map(c => c.high);
      const lows = candles.map(c => c.low);
      const opens = candles.map(c => c.open);
      const atr = U.atr(candles, params.atrPeriod);
      const atrAvg = U.sma(atr.map(v => v ?? 0), params.atrAvgPeriod).map((v, i) => v ?? atr[i] ?? 0);
      const emaFast = U.ema(closes, params.emaFast);
      const emaSlow = U.ema(closes, params.emaSlow);
      const rsi = U.rsi(closes, params.rsiPeriod);
      const roc = U.roc(closes, params.rocPeriod);
      const bodyAvg = U.sma(candles.map(c => U.body(c)), 20).map((v, i) => v ?? U.body(candles[i]));
      const rangeAvg = U.sma(candles.map(c => U.range(c)), 20).map((v, i) => v ?? U.range(candles[i]));
      return { candles, closes, highs, lows, opens, atr, atrAvg, emaFast, emaSlow, rsi, roc, bodyAvg, rangeAvg };
    },

    // -------------------------- structure ----------------------------
    findSwings(candles, lookback) {
      const swings = [];
      const lb = Math.max(1, lookback);
      for (let i = lb; i < candles.length - lb; i++) {
        const c = candles[i];
        let isHigh = true, isLow = true;
        for (let j = i - lb; j <= i + lb; j++) {
          if (j === i) continue;
          if (candles[j].high >= c.high) isHigh = false;
          if (candles[j].low <= c.low) isLow = false;
          if (!isHigh && !isLow) break;
        }
        if (isHigh) swings.push({ idx: i, type: 'H', price: c.high, time: c.time });
        if (isLow) swings.push({ idx: i, type: 'L', price: c.low, time: c.time });
      }
      swings.sort((a, b) => a.idx - b.idx);
      return swings;
    },

    analyzeStructure(cache, params, i) {
      const U = this.U;
      const candles = cache.candles;
      const look = Math.max(5, params.swingLookback);
      const start = Math.max(0, i - params.structureLookback);
      const slice = candles.slice(start, i + 1);
      const swings = this.findSwings(slice, look).map(s => ({ ...s, idx: s.idx + start }));
      const highs = swings.filter(s => s.type === 'H').slice(-5);
      const lows = swings.filter(s => s.type === 'L').slice(-5);
      const lastHigh = highs[highs.length - 1];
      const prevHigh = highs[highs.length - 2];
      const lastLow = lows[lows.length - 1];
      const prevLow = lows[lows.length - 2];
      const atr = cache.atr[i] || 1e-9;
      const tol = atr * 0.1;

      let hh = false, hl = false, lh = false, ll = false;
      if (lastHigh && prevHigh) { hh = lastHigh.price > prevHigh.price + tol; lh = lastHigh.price < prevHigh.price - tol; }
      if (lastLow && prevLow) { hl = lastLow.price > prevLow.price + tol; ll = lastLow.price < prevLow.price - tol; }

      let trend = 'range';
      if ((hh && hl) || (hh && !ll) || (hl && !lh)) trend = 'bullish';
      if ((lh && ll) || (ll && !hh) || (lh && !hl)) trend = 'bearish';
      if (hh && hl) trend = 'bullish';
      if (lh && ll) trend = 'bearish';
      if ((hh && ll) || (!hh && !hl && !lh && !ll)) trend = 'range';

      const close = candles[i].close;
      const prevClose = candles[i - 1] ? candles[i - 1].close : close;
      let bos = null, choch = null, mss = null;
      if (lastHigh && prevClose <= lastHigh.price && close > lastHigh.price + atr * 0.05) {
        bos = { dir: 'bullish', level: lastHigh.price, idx: i };
        if (trend === 'bearish' || lh || ll) choch = { dir: 'bullish', level: lastHigh.price, idx: i };
      }
      if (lastLow && prevClose >= lastLow.price && close < lastLow.price - atr * 0.05) {
        bos = { dir: 'bearish', level: lastLow.price, idx: i };
        if (trend === 'bullish' || hh || hl) choch = { dir: 'bearish', level: lastLow.price, idx: i };
      }
      if (choch) mss = { dir: choch.dir, level: choch.level, idx: i };

      return { trend, hh, hl, lh, ll, swings, lastHigh, prevHigh, lastLow, prevLow, bos, choch, mss };
    },

    // --------------------------- zones -------------------------------
    buildZones(cache, params, i) {
      const U = this.U;
      const candles = cache.candles;
      const atr = cache.atr[i] || 1;
      const mergeDist = atr * params.zoneMergeAtr;
      const start = Math.max(1, i - params.zoneLookback);
      const raw = [];
      for (let j = start; j <= i; j++) {
        const c = candles[j];
        const body = U.body(c); const range = U.range(c);
        if (range <= 0) continue;
        const bodyRatio = body / range;
        const prev = candles[j - 1];
        const impulseUp = prev && c.close > prev.high && bodyRatio > 0.55;
        const impulseDown = prev && c.close < prev.low && bodyRatio > 0.55;
        if (impulseUp) raw.push({ type: 'demand', low: Math.min(prev.low, c.low), high: Math.min(prev.open, prev.close, c.open), idx: j, strength: 1 });
        if (impulseDown) raw.push({ type: 'supply', low: Math.max(prev.open, prev.close, c.open), high: Math.max(prev.high, c.high), idx: j, strength: 1 });
        // pivot levels as S/R
        if (j >= 2 && j < i) {
          const p2 = candles[j - 2], p1 = candles[j - 1], n1 = candles[j + 1];
          if (p1 && n1) {
            if (c.high >= p2.high && c.high >= p1.high && c.high >= n1.high) raw.push({ type: 'resistance', low: c.high - mergeDist * 0.2, high: c.high + mergeDist * 0.2, idx: j, strength: 1.2 });
            if (c.low <= p2.low && c.low <= p1.low && c.low <= n1.low) raw.push({ type: 'support', low: c.low - mergeDist * 0.2, high: c.low + mergeDist * 0.2, idx: j, strength: 1.2 });
          }
        }
      }
      raw.sort((a, b) => ((a.low + a.high) / 2) - ((b.low + b.high) / 2));
      const merged = [];
      for (const z of raw) {
        const last = merged[merged.length - 1];
        if (last && last.type === z.type && Math.abs(((z.low + z.high) / 2) - ((last.low + last.high) / 2)) <= mergeDist) {
          last.low = Math.min(last.low, z.low); last.high = Math.max(last.high, z.high);
          last.strength += z.strength; last.idx = Math.max(last.idx, z.idx);
          last.touches = (last.touches || 1) + 1;
        } else {
          merged.push({ ...z, touches: z.touches || 1 });
        }
      }
      // score and keep relevant
      const price = candles[i].close;
      for (const z of merged) {
        const mid = (z.low + z.high) / 2;
        const distAtr = Math.abs(price - mid) / atr;
        const recency = 1 - Math.min(1, (i - z.idx) / Math.max(1, params.zoneLookback));
        z.score = z.strength * 18 + z.touches * 8 + recency * 20 - distAtr * 6;
      }
      merged.sort((a, b) => b.score - a.score);
      return merged.slice(0, params.maxZones).sort((a, b) => (a.low + a.high) - (b.low + b.high));
    },

    // ------------------------- candle intelligence -------------------
    analyzeCandles(cache, i) {
      const U = this.U;
      const c = cache.candles[i];
      const p1 = cache.candles[i - 1];
      const p2 = cache.candles[i - 2];
      if (!c) return { scoreBull: 0, scoreBear: 0, patterns: [], indecision: false };
      const patterns = [];
      let scoreBull = 0, scoreBear = 0;
      const range = U.range(c), body = U.body(c), uw = U.upperWick(c), lw = U.lowerWick(c);
      const bodyRatio = body / range;
      const avgBody = cache.bodyAvg[i] || body;

      if (p1) {
        // Engulfing
        if (U.isBull(c) && U.isBear(p1) && c.close >= Math.max(p1.open, p1.close) && c.open <= Math.min(p1.open, p1.close)) {
          patterns.push('Bullish Engulfing'); scoreBull += 12;
        }
        if (U.isBear(c) && U.isBull(p1) && c.close <= Math.min(p1.open, p1.close) && c.open >= Math.max(p1.open, p1.close)) {
          patterns.push('Bearish Engulfing'); scoreBear += 12;
        }
        // Inside bar
        if (c.high <= p1.high && c.low >= p1.low) patterns.push('Inside Bar');
      }
      // Pin/Hammer/Shooting star
      if (lw > body * 2 && uw < body * 0.8 && bodyRatio < 0.45) { patterns.push('Bullish Pin Bar'); scoreBull += 10; }
      if (uw > body * 2 && lw < body * 0.8 && bodyRatio < 0.45) { patterns.push('Bearish Pin Bar'); scoreBear += 10; }
      if (lw > range * 0.55 && bodyRatio < 0.35 && c.close > c.open) { patterns.push('Hammer'); scoreBull += 8; }
      if (uw > range * 0.55 && bodyRatio < 0.35 && c.close < c.open) { patterns.push('Shooting Star'); scoreBear += 8; }
      // Doji / indecision
      const indecision = bodyRatio < 0.12;
      if (indecision) patterns.push('Doji/Indecision');
      // Momentum candle
      if (body > avgBody * 1.5 && bodyRatio > 0.62) {
        if (U.isBull(c)) { patterns.push('Strong Bull Momentum Candle'); scoreBull += 8; }
        if (U.isBear(c)) { patterns.push('Strong Bear Momentum Candle'); scoreBear += 8; }
      }
      // Rejection candle (wick against move)
      if (uw > range * 0.45 && c.close < c.open) { patterns.push('Upper Rejection'); scoreBear += 6; }
      if (lw > range * 0.45 && c.close > c.open) { patterns.push('Lower Rejection'); scoreBull += 6; }
      // Morning/Evening star (simple 3-candle)
      if (p1 && p2) {
        const p1BodyR = U.body(p1) / U.range(p1);
        if (U.isBear(p2) && p1BodyR < 0.3 && U.isBull(c) && c.close > (p2.open + p2.close) / 2) {
          patterns.push('Morning Star'); scoreBull += 12;
        }
        if (U.isBull(p2) && p1BodyR < 0.3 && U.isBear(c) && c.close < (p2.open + p2.close) / 2) {
          patterns.push('Evening Star'); scoreBear += 12;
        }
      }
      return { scoreBull, scoreBear, patterns, indecision };
    },

    // ---------------------- momentum & volatility --------------------
    analyzeMomentum(cache, params, i) {
      const U = this.U;
      const closes = cache.closes;
      const rsi = cache.rsi[i];
      const prevRsi = cache.rsi[i - 1] ?? rsi;
      const roc = cache.roc[i];
      const prevRoc = cache.roc[i - 1] ?? roc;
      const emaFast = cache.emaFast[i], emaSlow = cache.emaSlow[i];
      const emaGapPct = (emaFast && emaSlow) ? ((emaFast - emaSlow) / Math.abs(emaSlow || 1)) * 100 : 0;
      const accelBull = roc > prevRoc && roc > 0;
      const accelBear = roc < prevRoc && roc < 0;
      const decel = Math.abs(roc) < Math.abs(prevRoc);

      // Simple divergence over recent window
      let bullDiv = false, bearDiv = false;
      const lb = 14;
      if (i > lb + 2) {
        const pSlice = closes.slice(i - lb, i + 1);
        const rSlice = cache.rsi.slice(i - lb, i + 1);
        const pMinIdx = pSlice.indexOf(Math.min(...pSlice));
        const pMaxIdx = pSlice.indexOf(Math.max(...pSlice));
        const pNow = pSlice[pSlice.length - 1];
        const rNow = rSlice[rSlice.length - 1];
        if (pNow <= pSlice[pMinIdx] * 1.001 && rNow > rSlice[pMinIdx] + 2) bullDiv = true;
        if (pNow >= pSlice[pMaxIdx] * 0.999 && rNow < rSlice[pMaxIdx] - 2) bearDiv = true;
      }

      let bull = 0, bear = 0;
      const notes = [];
      if (emaFast > emaSlow) { bull += 10; notes.push('EMA fast above slow'); } else if (emaFast < emaSlow) { bear += 10; notes.push('EMA fast below slow'); }
      if (rsi > 55 && rsi < 72) { bull += 8; notes.push('RSI bullish momentum'); }
      if (rsi < 45 && rsi > 28) { bear += 8; notes.push('RSI bearish momentum'); }
      if (rsi >= 72) { bull += 3; bear += 4; notes.push('RSI overextended up'); }
      if (rsi <= 28) { bear += 3; bull += 4; notes.push('RSI overextended down'); }
      if (accelBull) { bull += 8; notes.push('Momentum accelerating up'); }
      if (accelBear) { bear += 8; notes.push('Momentum accelerating down'); }
      if (decel) notes.push('Momentum decelerating');
      if (bullDiv) { bull += 10; notes.push('Bullish RSI divergence'); }
      if (bearDiv) { bear += 10; notes.push('Bearish RSI divergence'); }
      if (Math.abs(emaGapPct) > 0.35) notes.push('Trend separation strong');

      return { bull, bear, rsi, roc, prevRoc, emaGapPct, accelBull, accelBear, decel, bullDiv, bearDiv, notes };
    },

    analyzeVolatility(cache, params, i) {
      const U = this.U;
      const atr = cache.atr[i] || 0;
      const atrAvg = cache.atrAvg[i] || atr || 1e-9;
      const ratio = atr / atrAvg;
      const range = U.range(cache.candles[i]);
      const rangeAvg = cache.rangeAvg[i] || range || 1e-9;
      const rangeRatio = range / rangeAvg;
      let regime = 'normal';
      if (ratio < 0.75 && rangeRatio < 0.8) regime = 'compressed';
      else if (ratio > 1.35 || rangeRatio > 1.5) regime = 'expanded';
      else if (ratio > 1.8 || rangeRatio > 2.2) regime = 'extreme';
      const suitable = regime !== 'extreme';
      return { atr, atrAvg, ratio, rangeRatio, regime, suitable };
    },

    // ----------------------- breakout / retest -----------------------
    analyzeBreakoutRetest(cache, params, i, structure, zones) {
      const U = this.U;
      const c = cache.candles[i];
      const prev = cache.candles[i - 1] || c;
      const atr = cache.atr[i] || 1e-9;
      const close = c.close;
      const look = Math.max(5, params.breakoutLookback);
      const start = Math.max(0, i - look);
      const recent = cache.candles.slice(start, i);
      const recentHigh = Math.max(...recent.map(x => x.high));
      const recentLow = Math.min(...recent.map(x => x.low));
      const tol = atr * params.breakoutAtrMult;
      const bodyRatio = U.body(c) / U.range(c);

      let breakout = null;
      if (close > recentHigh + tol) {
        const strength = (close - recentHigh) / atr + bodyRatio;
        breakout = { dir: 'bullish', level: recentHigh, strength, confirmed: c.close > recentHigh && bodyRatio > 0.45 };
      } else if (close < recentLow - tol) {
        const strength = (recentLow - close) / atr + bodyRatio;
        breakout = { dir: 'bearish', level: recentLow, strength, confirmed: c.close < recentLow && bodyRatio > 0.45 };
      }
      // Exhaustion / weak breakout
      if (breakout) {
        breakout.exhaustion = (breakout.dir === 'bullish' && U.upperWick(c) > U.body(c) * 1.2) ||
                              (breakout.dir === 'bearish' && U.lowerWick(c) > U.body(c) * 1.2);
        breakout.falseRisk = breakout.exhaustion || bodyRatio < 0.35;
      }

      // Retest: recent BOS/breakout level revisited and rejected
      let retest = null;
      const levels = [];
      if (structure.lastHigh) levels.push({ dir: 'bullish', level: structure.lastHigh.price, kind: 'swing-high' });
      if (structure.lastLow) levels.push({ dir: 'bearish', level: structure.lastLow.price, kind: 'swing-low' });
      for (const z of zones) {
        if (z.type === 'resistance' || z.type === 'supply') levels.push({ dir: 'bullish', level: z.low, kind: z.type });
        if (z.type === 'support' || z.type === 'demand') levels.push({ dir: 'bearish', level: z.high, kind: z.type });
      }
      const rTol = atr * params.retestToleranceAtr;
      for (const lv of levels) {
        if (lv.dir === 'bullish') {
          const touched = c.low <= lv.level + rTol && c.high >= lv.level - rTol;
          const held = close >= lv.level - rTol * 0.5;
          const rejected = U.lowerWick(c) > U.body(c) * 0.8;
          if (touched && held) {
            retest = { dir: 'bullish', level: lv.level, kind: lv.kind, success: held && rejected, quality: (rejected ? 20 : 8) + (held ? 10 : 0) };
          }
        } else {
          const touched = c.high >= lv.level - rTol && c.low <= lv.level + rTol;
          const held = close <= lv.level + rTol * 0.5;
          const rejected = U.upperWick(c) > U.body(c) * 0.8;
          if (touched && held) {
            retest = { dir: 'bearish', level: lv.level, kind: lv.kind, success: held && rejected, quality: (rejected ? 20 : 8) + (held ? 10 : 0) };
          }
        }
      }

      // False breakout / liquidity grab heuristic
      let liquidityGrab = null;
      if (prev.high >= recentHigh && close < recentHigh) liquidityGrab = { dir: 'bearish', level: recentHigh };
      if (prev.low <= recentLow && close > recentLow) liquidityGrab = { dir: 'bullish', level: recentLow };

      return { breakout, retest, liquidityGrab, recentHigh, recentLow };
    },

    // ----------------------------- MTF -------------------------------
    aggregateMTF(candles, i, factor) {
      const U = this.U;
      const group = Math.max(2, Math.round(factor));
      const end = i + 1;
      const start = Math.max(0, end - group * 30);
      const slice = candles.slice(start, end);
      if (slice.length < group * 5) return null;
      const agg = [];
      for (let j = 0; j < slice.length; j += group) {
        const chunk = slice.slice(j, j + group);
        if (!chunk.length) continue;
        agg.push({
          time: chunk[chunk.length - 1].time,
          open: chunk[0].open,
          high: Math.max(...chunk.map(c => c.high)),
          low: Math.min(...chunk.map(c => c.low)),
          close: chunk[chunk.length - 1].close
        });
      }
      if (agg.length < 20) return null;
      const closes = agg.map(c => c.close);
      const emaF = U.ema(closes, 10); const emaS = U.ema(closes, 30);
      const last = agg.length - 1;
      const trend = emaF[last] > emaS[last] ? 'bullish' : emaF[last] < emaS[last] ? 'bearish' : 'range';
      // simple swing trend
      const highs = agg.slice(-6).map(c => c.high);
      const lows = agg.slice(-6).map(c => c.low);
      const hh = highs[highs.length - 1] > highs[0];
      const ll = lows[lows.length - 1] < lows[0];
      const struct = hh && !ll ? 'bullish' : ll && !hh ? 'bearish' : 'range';
      return { trend, struct, factor };
    },

    // ----------------------- contract & duration ---------------------
    getContractSpec(params) {
      const p = (params.contractPreference || 'auto').toLowerCase();
      const allowRF = !!params.allowRiseFall;
      const allowHL = !!params.allowHigherLower;
      return { pref: p, allowRF, allowHL };
    },

    recommendContract(direction, structure, breakoutRetest, momentum, vol, params) {
      const spec = this.getContractSpec(params);
      let contract = 'Rise/Fall';
      let reason = 'Defaulted to Rise/Fall for direct directional continuation.';
      const br = breakoutRetest;
      const aligned = (direction === 'RISE' && structure.trend !== 'bearish') || (direction === 'FALL' && structure.trend !== 'bullish');
      const cleanBreak = br.breakout && br.breakout.confirmed && !br.breakout.falseRisk;
      const retestOk = br.retest && br.retest.dir === (direction === 'RISE' ? 'bullish' : 'bearish') && br.retest.success;
      const volOk = vol.regime !== 'extreme';
      const hlPossible = spec.allowHL && aligned && volOk && (cleanBreak || retestOk) && Math.abs(momentum.roc) > 0.02;

      if (spec.pref === 'higher_lower' && spec.allowHL) {
        contract = 'Higher/Lower'; reason = 'User preference: Higher/Lower.';
      } else if (spec.pref === 'rise_fall' && spec.allowRF) {
        contract = 'Rise/Fall'; reason = 'User preference: Rise/Fall.';
      } else if (spec.pref === 'auto') {
        if (hlPossible) { contract = 'Higher/Lower'; reason = 'Clean directional setup with level context suitable for Higher/Lower.'; }
        else if (spec.allowRF) { contract = 'Rise/Fall'; reason = 'Rise/Fall selected for simpler directional exposure under current conditions.'; }
        else if (spec.allowHL) { contract = 'Higher/Lower'; reason = 'Higher/Lower selected as allowed fallback.'; }
      }

      if (contract === 'Higher/Lower' && !spec.allowHL) contract = spec.allowRF ? 'Rise/Fall' : 'No Trade';
      if (contract === 'Rise/Fall' && !spec.allowRF) contract = spec.allowHL ? 'Higher/Lower' : 'No Trade';
      return { contract, reason, hlPossible };
    },

    recommendDuration(cache, params, i, direction, structure, breakoutRetest, momentum, vol, zones) {
      const U = this.U;
      const tfSec = U.tfSec(cache.candles);
      const atr = cache.atr[i] || 0;
      const price = cache.candles[i].close;
      const atrPct = price ? (atr / price) * 100 : 0;
      const momentumStrength = Math.min(1.5, Math.abs(momentum.roc) * 40 + (momentum.accelBull || momentum.accelBear ? 0.3 : 0));
      const stableTrend = (direction === 'RISE' && structure.trend === 'bullish') || (direction === 'FALL' && structure.trend === 'bearish');
      const br = breakoutRetest;
      const retestConfirm = br.retest && br.retest.success && br.retest.dir === (direction === 'RISE' ? 'bullish' : 'bearish');

      // distance to opposing zone/level
      let opposingDist = atr * 4;
      if (direction === 'RISE') {
        const opp = zones.filter(z => (z.type === 'supply' || z.type === 'resistance') && z.low > price).sort((a, b) => a.low - b.low)[0];
        if (opp) opposingDist = Math.max(atr * 0.5, opp.low - price);
      } else {
        const opp = zones.filter(z => (z.type === 'demand' || z.type === 'support') && z.high < price).sort((a, b) => b.high - a.high)[0];
        if (opp) opposingDist = Math.max(atr * 0.5, price - opp.high);
      }
      const distAtr = opposingDist / (atr || 1e-9);

      // Base duration in bars: quality-first, short when uncertain/volatile
      let bars = 3;
      if (stableTrend) bars += 1.5;
      if (retestConfirm) bars += 1;
      if (br.breakout && br.breakout.confirmed && !br.breakout.falseRisk) bars += 0.5;
      bars += Math.min(2, momentumStrength);
      bars += Math.min(2, Math.max(0, distAtr - 1) * 0.5);
      if (vol.regime === 'expanded') bars -= 0.8;
      if (vol.regime === 'extreme') bars -= 1.8;
      if (vol.regime === 'compressed') bars -= 0.5;
      if (momentum.decel) bars -= 0.7;
      if (br.breakout && br.breakout.exhaustion) bars -= 1.2;
      bars = U.clamp(bars, 1, 8);

      let sec = bars * tfSec;
      // Snap to sensible contracts
      if (tfSec <= 5) sec = Math.round(sec / 5) * 5;
      else if (tfSec <= 60) sec = Math.round(sec / 15) * 15;
      else sec = Math.round(sec / 60) * 60;
      sec = U.clamp(sec, params.minDurationSec, params.maxDurationSec);

      // Prefer tick-style display for very short horizons on tick-like charts
      let rec;
      if (tfSec <= 2 && sec <= 30) {
        const ticks = Math.max(5, Math.round(sec / Math.max(1, tfSec)));
        rec = { value: ticks, unit: 'ticks', label: `${ticks} ticks`, seconds: sec };
      } else {
        const d = U.fmtDur(sec);
        rec = { ...d, seconds: sec };
      }

      const rationale = [];
      rationale.push(`TF ${tfSec}s`);
      rationale.push(`ATR ${atrPct.toFixed(2)}%`);
      rationale.push(stableTrend ? 'trend stable' : 'trend not fully stable');
      if (retestConfirm) rationale.push('retest confirmed');
      if (br.breakout?.confirmed) rationale.push('breakout confirmed');
      rationale.push(`vol ${vol.regime}`);
      rationale.push(`next opposing ~${distAtr.toFixed(1)} ATR`);
      if (momentum.decel) rationale.push('momentum decelerating');
      return { ...rec, bars: +bars.toFixed(2), rationale };
    },

    // --------------------------- decision ----------------------------
    evaluateAt(cache, params, i) {
      const U = this.U;
      const c = cache.candles[i];
      if (!c || i < params.minStructureBars) {
        return this.noTrade('Insufficient data for reliable analysis.', i, c?.close, cache);
      }

      const structure = this.analyzeStructure(cache, params, i);
      const zones = this.buildZones(cache, params, i);
      const candlesInfo = this.analyzeCandles(cache, i);
      const momentum = this.analyzeMomentum(cache, params, i);
      const vol = this.analyzeVolatility(cache, params, i);
      const br = this.analyzeBreakoutRetest(cache, params, i, structure, zones);
      const mtf1 = this.aggregateMTF(cache.candles, i, params.mtfFactors[0] || 5);
      const mtf2 = this.aggregateMTF(cache.candles, i, params.mtfFactors[1] || 15);

      const bull = { score: 0, confirmations: 0, reasons: [], penalties: [] };
      const bear = { score: 0, confirmations: 0, reasons: [], penalties: [] };

      function add(side, pts, reason, confirm = false) {
        const t = side === 'bull' ? bull : bear;
        t.score += pts;
        if (reason) t.reasons.push(reason);
        if (confirm) t.confirmations += 1;
      }
      function penalize(side, pts, reason) {
        const t = side === 'bull' ? bull : bear;
        t.score -= pts;
        if (reason) t.penalties.push(reason);
      }

      // Structure
      if (structure.trend === 'bullish') add('bull', 18, 'Bullish market structure (HH/HL bias)', true);
      if (structure.trend === 'bearish') add('bear', 18, 'Bearish market structure (LH/LL bias)', true);
      if (structure.bos?.dir === 'bullish') add('bull', 10, 'Bullish Break of Structure', true);
      if (structure.bos?.dir === 'bearish') add('bear', 10, 'Bearish Break of Structure', true);
      if (structure.choch?.dir === 'bullish') add('bull', 10, 'Bullish CHoCH / MSS', true);
      if (structure.choch?.dir === 'bearish') add('bear', 10, 'Bearish CHoCH / MSS', true);

      // Zones / S&R
      const price = c.close; const atr = cache.atr[i] || 1e-9;
      const nearDemand = zones.find(z => (z.type === 'demand' || z.type === 'support') && Math.abs(price - ((z.low + z.high) / 2)) <= atr * 1.2);
      const nearSupply = zones.find(z => (z.type === 'supply' || z.type === 'resistance') && Math.abs(price - ((z.low + z.high) / 2)) <= atr * 1.2);
      if (nearDemand) add('bull', 10, `Near demand/support zone (${nearDemand.type})`, true);
      if (nearSupply) add('bear', 10, `Near supply/resistance zone (${nearSupply.type})`, true);

      // Breakout / retest
      if (br.breakout?.dir === 'bullish') {
        add('bull', br.breakout.confirmed ? 12 : 5, br.breakout.confirmed ? 'Bullish breakout confirmed' : 'Bullish breakout unconfirmed', br.breakout.confirmed);
        if (br.breakout.exhaustion) penalize('bull', 10, 'Breakout exhaustion risk');
        if (br.breakout.falseRisk) penalize('bull', 8, 'False breakout risk');
      }
      if (br.breakout?.dir === 'bearish') {
        add('bear', br.breakout.confirmed ? 12 : 5, br.breakout.confirmed ? 'Bearish breakout confirmed' : 'Bearish breakout unconfirmed', br.breakout.confirmed);
        if (br.breakout.exhaustion) penalize('bear', 10, 'Breakout exhaustion risk');
        if (br.breakout.falseRisk) penalize('bear', 8, 'False breakout risk');
      }
      if (br.retest?.dir === 'bullish') {
        add('bull', br.retest.success ? 14 : 5, br.retest.success ? `Bullish retest successful (${br.retest.kind})` : 'Bullish retest weak', br.retest.success);
      }
      if (br.retest?.dir === 'bearish') {
        add('bear', br.retest.success ? 14 : 5, br.retest.success ? `Bearish retest successful (${br.retest.kind})` : 'Bearish retest weak', br.retest.success);
      }
      if (br.liquidityGrab?.dir === 'bullish') { add('bull', 8, 'Possible bearish liquidity grab/reclaim'); penalize('bear', 8, 'Liquidity grab against bears'); }
      if (br.liquidityGrab?.dir === 'bearish') { add('bear', 8, 'Possible bullish liquidity grab/rejection'); penalize('bull', 8, 'Liquidity grab against bulls'); }

      // Candle intelligence (context-weighted, never standalone)
      const contextBull = structure.trend !== 'bearish' || nearDemand || br.retest?.dir === 'bullish';
      const contextBear = structure.trend !== 'bullish' || nearSupply || br.retest?.dir === 'bearish';
      add('bull', contextBull ? candlesInfo.scoreBull : Math.round(candlesInfo.scoreBull * 0.4), candlesInfo.scoreBull ? `Candle confirmation: ${candlesInfo.patterns.join(', ')}` : '', candlesInfo.scoreBull >= 10 && contextBull);
      add('bear', contextBear ? candlesInfo.scoreBear : Math.round(candlesInfo.scoreBear * 0.4), candlesInfo.scoreBear ? `Candle confirmation: ${candlesInfo.patterns.join(', ')}` : '', candlesInfo.scoreBear >= 10 && contextBear);
      if (candlesInfo.indecision) { penalize('bull', 4, 'Indecision candle'); penalize('bear', 4, 'Indecision candle'); }

      // Momentum / volatility
      add('bull', momentum.bull, momentum.bull ? `Momentum bullish: ${momentum.notes.filter(n=>/bull|up/i.test(n)).join('; ')}` : '', momentum.bull >= 12);
      add('bear', momentum.bear, momentum.bear ? `Momentum bearish: ${momentum.notes.filter(n=>/bear|down/i.test(n)).join('; ')}` : '', momentum.bear >= 12);
      if (momentum.bullDiv) add('bull', 4, 'Bullish divergence', true);
      if (momentum.bearDiv) add('bear', 4, 'Bearish divergence', true);
      if (!vol.suitable) { penalize('bull', 15, `Volatility extreme (${vol.regime})`); penalize('bear', 15, `Volatility extreme (${vol.regime})`); }
      if (vol.regime === 'compressed') { penalize('bull', 6, 'Volatility compressed'); penalize('bear', 6, 'Volatility compressed'); }
      if (vol.suitable && vol.regime === 'normal') { add('bull', 3, 'Volatility suitable', false); add('bear', 3, 'Volatility suitable', false); }
      if (vol.suitable && vol.regime === 'expanded') { add('bull', 2, 'Volatility expanding', false); add('bear', 2, 'Volatility expanding', false); }

      // MTF alignment
      const mtfs = [mtf1, mtf2].filter(Boolean);
      let mtfBull=0, mtfBear=0;
      for (const m of mtfs) {
        if (m.trend === 'bullish') { add('bull', 8, `MTF x${m.factor} bullish`, mtfBull===0); mtfBull++; }
        if (m.trend === 'bearish') { add('bear', 8, `MTF x${m.factor} bearish`, mtfBear===0); mtfBear++; }
      }
      if (mtf1 && mtf2 && mtf1.trend !== 'range' && mtf2.trend !== 'range' && mtf1.trend !== mtf2.trend) {
        penalize('bull', 10, 'MTF conflict'); penalize('bear', 10, 'MTF conflict');
      }

      // Opposing context penalties
      if (nearSupply) penalize('bull', 8, 'Supply/resistance overhead');
      if (nearDemand) penalize('bear', 8, 'Demand/support below');
      if (structure.trend === 'bullish' && structure.bos?.dir === 'bearish') penalize('bull', 8, 'Bearish BOS against bullish bias');
      if (structure.trend === 'bearish' && structure.bos?.dir === 'bullish') penalize('bear', 8, 'Bullish BOS against bearish bias');

      // Normalize
      bull.score = U.clamp(Math.round(bull.score), 0, 100);
      bear.score = U.clamp(Math.round(bear.score), 0, 100);
      const bullNet = U.clamp(bull.score - Math.min(params.maxConflictPenalty, bull.penalties.length * 3), 0, 100);
      const bearNet = U.clamp(bear.score - Math.min(params.maxConflictPenalty, bear.penalties.length * 3), 0, 100);

      const top = bullNet >= bearNet ? { side: 'RISE', data: bull, net: bullNet, opp: bearNet } : { side: 'FALL', data: bear, net: bearNet, opp: bullNet };
      const spread = top.net - top.opp;
      const confirmations = top.data.confirmations;
      const score = top.net;

      let signalClass = 'NO TRADE';
      if (score >= params.strongScore && confirmations >= params.minConfirmations + 1 && spread >= 12) signalClass = top.side === 'RISE' ? 'STRONG RISE' : 'STRONG FALL';
      else if (score >= params.minScore && confirmations >= params.minConfirmations && spread >= 8) signalClass = top.side === 'RISE' ? 'MODERATE RISE' : 'MODERATE FALL';

      // Hard no-trade gates
      const noTradeReasons = [];
      if (vol.regime === 'extreme') noTradeReasons.push('Extreme volatility regime');
      if (structure.trend === 'range' && !br.breakout?.confirmed && !br.retest?.success) noTradeReasons.push('Ranging/unclear structure without confirmed breakout or retest');
      if (score < params.minScore) noTradeReasons.push(`Quality score below threshold (${score}/${params.minScore})`);
      if (confirmations < params.minConfirmations) noTradeReasons.push(`Insufficient confirmations (${confirmations}/${params.minConfirmations})`);
      if (spread < 8) noTradeReasons.push(`Bull/bear edge too weak (${spread})`);
      if (candlesInfo.indecision && confirmations < params.minConfirmations + 1) noTradeReasons.push('Indecision candle at decision point');
      if (br.breakout && br.breakout.falseRisk) noTradeReasons.push('False-breakout/exhaustion risk elevated');
      if (mtf1 && mtf2 && mtf1.trend !== mtf2.trend && mtf1.trend !== 'range' && mtf2.trend !== 'range') noTradeReasons.push('Higher timeframe conflict');

      let decision = 'NO_TRADE';
      if (signalClass !== 'NO TRADE' && noTradeReasons.length === 0) decision = top.side;

      const contractRec = decision === 'NO_TRADE' ? { contract: 'None', reason: 'No-trade gate active.' } : this.recommendContract(decision, structure, br, momentum, vol, params);
      if (contractRec.contract === 'No Trade') { decision = 'NO_TRADE'; noTradeReasons.push('Contract constraints not satisfied'); }

      const duration = decision === 'NO_TRADE' ? null : this.recommendDuration(cache, params, i, decision, structure, br, momentum, vol, zones);
      const quality = decision === 'NO_TRADE' ? Math.max(bullNet, bearNet) : score;
      const confidence = U.clamp(Math.round((quality * 0.65) + (spread * 1.2) + (confirmations * 3)), 0, 99);

      const reasons = [];
      if (decision !== 'NO_TRADE') {
        reasons.push(...top.data.reasons.slice(0, 5));
        reasons.push(`Confirmations: ${confirmations}`);
        reasons.push(`Bull ${bullNet} / Bear ${bearNet} (spread ${spread})`);
        reasons.push(contractRec.reason);
      } else {
        reasons.push(...noTradeReasons.slice(0, 5));
      }

      return {
        idx: i,
        time: c.time,
        price: c.close,
        decision,
        signalClass: decision === 'NO_TRADE' ? 'NO TRADE' : signalClass,
        contract: contractRec.contract,
        contractReason: contractRec.reason,
        duration,
        qualityScore: Math.round(quality),
        confidence,
        bullScore: bullNet,
        bearScore: bearNet,
        spread,
        confirmations,
        noTradeReasons,
        reasons,
        structure,
        zones,
        candles: candlesInfo,
        momentum,
        volatility: vol,
        breakoutRetest: br,
        mtf: { mtf1, mtf2 },
        expiryBars: params.signalExpiryBars,
        regime: vol.regime,
        trend: structure.trend
      };
    },

    noTrade(reason, i, price, cache) {
      return {
        idx: i, time: cache?.candles?.[i]?.time, price: price ?? null,
        decision: 'NO_TRADE', signalClass: 'NO TRADE', contract: 'None', contractReason: reason,
        duration: null, qualityScore: 0, confidence: 0, bullScore: 0, bearScore: 0, spread: 0, confirmations: 0,
        noTradeReasons: [reason], reasons: [reason], structure: null, zones: [], candles: { patterns: [] },
        momentum: null, volatility: null, breakoutRetest: null, mtf: null, expiryBars: 0, regime: 'unknown', trend: 'unknown'
      };
    },

    // --------------------------- stateful run ------------------------
    _state: null,
    _confirmedSignals: {}, // keyed by candle time, persists across rebuilds to prevent disappearing signals
    _ensureState(candles, params) {
      const lastTime = candles[candles.length - 1]?.time;
      const key = [
        candles.length,
        candles[0]?.time,
        lastTime,
        candles[candles.length - 1]?.close,
        params.swingLookback, params.emaFast, params.emaSlow, params.rsiPeriod, params.atrPeriod,
        params.minScore, params.strongScore, params.minConfirmations, params.contractPreference,
        params.signalOnCloseOnly ? 1 : 0
      ].join('|');
      if (this._state && this._state.key === key) return this._state;

      const cache = this.buildCache(candles, params);
      const evals = new Array(candles.length).fill(null);
      const signals = [];
      const confirmed = this._confirmedSignals || (this._confirmedSignals = {});
      const times = new Set(candles.map(c => c.time));

      // Prune confirmed signals that are no longer in history window
      for (const t of Object.keys(confirmed)) {
        const tn = Number(t);
        if (!times.has(tn)) delete confirmed[t];
      }

      let lastSignalIdx = -9999;
      for (let i = 0; i < candles.length; i++) {
        const c = candles[i];
        const isLast = i === candles.length - 1;
        const closedBar = !isLast;
        const prevConfirmed = confirmed[c.time];
        const e = this.evaluateAt(cache, params, i);

        // Preserve a previously confirmed signal for this candle time.
        // This prevents flip-flopping/disappearing signals once generated.
        if (prevConfirmed) {
          // Keep the original confirmed decision, but refresh dynamic metadata/expiry.
          const locked = { ...e, ...prevConfirmed.locked, idx: i, time: c.time, price: c.close };
          // Recompute expiry remaining from original signal index/time if present
          locked.expiryBars = Math.max(0, (prevConfirmed.locked.expiryBars ?? params.signalExpiryBars) - Math.max(0, i - prevConfirmed.idx));
          locked.isConfirmed = true;
          locked.locked = true;
          evals[i] = locked;
          if (locked.decision !== 'NO_TRADE') {
            lastSignalIdx = i;
            signals.push(locked);
          }
          continue;
        }

        // Cooldown / no-trade-first
        if (e.decision !== 'NO_TRADE') {
          if (i - lastSignalIdx < params.cooldownBars) {
            e.decision = 'NO_TRADE';
            e.signalClass = 'NO TRADE';
            e.contract = 'None';
            e.duration = null;
            e.noTradeReasons.unshift(`Cooldown active (${params.cooldownBars} bars)`);
            e.reasons = e.noTradeReasons.slice(0, 5);
          } else if (isLast && params.signalOnCloseOnly) {
            e.decision = 'NO_TRADE';
            e.signalClass = 'NO TRADE';
            e.contract = 'None';
            e.duration = null;
            e.pendingSignal = true;
            e.noTradeReasons = ['Waiting for candle close confirmation'];
            e.reasons = e.noTradeReasons;
          } else {
            // Lock signal once generated on a closed bar (or explicitly allowed forming bar).
            e.isConfirmed = closedBar;
            e.locked = !!closedBar || !params.signalOnCloseOnly;
            e.generatedAtTime = c.time;
            e.generatedAtIdx = i;
            if (e.locked) confirmed[c.time] = { idx: i, locked: { ...e } };
            lastSignalIdx = i;
            signals.push(e);
          }
        }
        evals[i] = e;
      }
      this._state = { key, cache, evals, signals, params };
      return this._state;
    },

    // --------------------------- public API --------------------------
    calculate(candles, params) {
      const p = { ...this.defaultParams, ...(params || {}) };
      const data = Array.isArray(candles) ? candles : [];
      if (!data.length) { this._state = null; return []; }
      const st = this._ensureState(data, p);
      this._last = { st, p, candles: data };
      // return close series for chart compatibility
      return data.map(c => c.close);
    },

    getSignalAt(data, i, params) {
      const p = { ...this.defaultParams, ...(params || {}) };
      const candles = Array.isArray(data) ? data : [];
      if (!candles.length || i < 0 || i >= candles.length) return null;
      const st = this._ensureState(candles, p);
      const e = st.evals[i];
      if (!e) return null;
      if (e.decision === 'NO_TRADE') {
        // For backtest/strategy compatibility, return null on no-trade to avoid forced trades.
        return null;
      }
      const contractType = e.contract === 'Higher/Lower'
        ? (e.decision === 'RISE' ? 'CALLE' : 'PUTE')
        : (e.decision === 'RISE' ? 'CALL' : 'PUT');
      const durationUnit = e.duration?.unit === 'ticks' ? 't' : e.duration?.unit === 'seconds' ? 's' : e.duration?.unit === 'minutes' ? 'm' : 'm';
      return {
        signal: e.decision === 'RISE' ? 'buy' : 'sell',
        direction: e.decision,
        contract: e.contract,
        contractType,
        contract_type: contractType,
        duration: e.duration?.value,
        durationUnit,
        duration_unit: durationUnit,
        durationSeconds: e.duration?.seconds,
        durationLabel: e.duration?.label,
        score: e.qualityScore,
        confidence: e.confidence,
        entry: e.price,
        entryPrice: e.price,
        expiresAfterBars: e.expiryBars,
        expiryBars: e.expiryBars,
        reason: e.reasons.slice(0, 4).join(' | '),
        reasons: e.reasons,
        noTradeReasons: e.noTradeReasons,
        regime: e.regime,
        structure: e.structure,
        trend: e.trend,
        signalClass: e.signalClass,
        locked: e.locked
      };
    },

    getDashboard(data, params) {
      const p = { ...this.defaultParams, ...(params || {}) };
      const candles = Array.isArray(data) ? data : [];
      if (!candles.length) return null;
      const st = this._ensureState(candles, p);
      const e = st.evals[Math.max(0, candles.length - 1)];
      if (!e) return null;
      const rows = [
        { label: 'Direction', value: (e.trend || 'N/A').toUpperCase(), color: e.trend === 'bullish' ? '#00c176' : e.trend === 'bearish' ? '#ff4d4f' : '#e2e8f0' },
        { label: 'Market Score', value: `${Math.round(Math.max(e.bullScore, e.bearScore))}/100` },
        { label: 'Signal', value: e.signalClass, color: e.decision === 'RISE' ? '#00c176' : e.decision === 'FALL' ? '#ff4d4f' : '#f59e0b' },
        { label: 'Contract', value: e.contract || '—' },
        { label: 'Duration', value: e.duration?.label || '—' },
        { label: 'Validity', value: e.decision === 'NO_TRADE' ? '—' : `${e.expiryBars} bars` },
        { label: 'Regime', value: e.regime || 'n/a', color: '#94a3b8' },
      ];
      if (e.decision !== 'NO_TRADE') rows.push({ label: 'Status', value: e.locked ? 'LOCKED/CONFIRMED' : 'PENDING', color: e.locked ? '#22c55e' : '#f59e0b' });
      const reasonTitle = e.decision === 'NO_TRADE' ? 'NO TRADE' : 'REASONS';
      const reasonList = (e.decision === 'NO_TRADE' ? e.noTradeReasons : e.reasons).slice(0, 5);
      return {
        title: 'MARKET INTELLIGENCE',
        subtitle: AIE.meta.name,
        rows,
        reasonTitle,
        reasons: reasonList,
        accent: e.decision === 'RISE' ? '#00c176' : e.decision === 'FALL' ? '#ff4d4f' : '#f59e0b'
      };
    },

    // ----------------------------- draw ------------------------------
    draw(ctx, values, pad, spacing, yFunc, params, visibleStartIdx) {
      const p = { ...this.defaultParams, ...(params || {}) };
      const st = this._last?.st;
      const candles = this._last?.candles || [];
      if (!ctx || !st || !candles.length) return;
      const start = Math.max(0, visibleStartIdx || 0);
      const end = Math.min(candles.length, start + (values?.length || 0));
      const W = (ctx.canvas?.clientWidth || ctx.canvas?.width || 800);
      const H = (ctx.canvas?.clientHeight || ctx.canvas?.height || 600);

      // Zones
      if (p.showZones) {
        const latestIdx = Math.min(candles.length - 1, end - 1);
        const zones = st.evals[latestIdx]?.zones || [];
        ctx.save();
        for (const z of zones) {
          const y1 = yFunc(z.high), y2 = yFunc(z.low);
          const top = Math.min(y1, y2), h = Math.max(2, Math.abs(y2 - y1));
          const isBull = z.type === 'demand' || z.type === 'support';
          ctx.fillStyle = isBull ? 'rgba(0,200,120,0.08)' : 'rgba(255,80,80,0.08)';
          ctx.strokeStyle = isBull ? 'rgba(0,200,120,0.35)' : 'rgba(255,80,80,0.35)';
          ctx.lineWidth = 1;
          ctx.fillRect(pad, top, W - pad * 2, h);
          ctx.strokeRect(pad, top, W - pad * 2, h);
        }
        ctx.restore();
      }

      // Structure markers (BOS/CHoCH) and signals
      ctx.save();
      ctx.font = '11px Inter, Arial, sans-serif';
      ctx.textAlign = 'center';
      for (let i = start; i < end; i++) {
        const e = st.evals[i]; if (!e) continue;
        const x = pad + (i - start) * spacing + spacing / 2;
        const c = candles[i];
        if (p.showStructure && e.structure?.bos && e.structure.bos.idx === i) {
          const bull = e.structure.bos.dir === 'bullish';
          ctx.fillStyle = bull ? '#00c176' : '#ff4d4f';
          ctx.fillText(bull ? 'BOS↑' : 'BOS↓', x, bull ? yFunc(c.low) + 28 : yFunc(c.high) - 18);
        }
        if (p.showStructure && e.structure?.choch && e.structure.choch.idx === i) {
          const bull = e.structure.choch.dir === 'bullish';
          ctx.fillStyle = bull ? '#22d3ee' : '#fb7185';
          ctx.fillText(bull ? 'CHoCH↑' : 'CHoCH↓', x, bull ? yFunc(c.low) + 40 : yFunc(c.high) - 30);
        }
        if (p.showSignals && e.decision !== 'NO_TRADE' && st.signals.includes(e)) {
          const bull = e.decision === 'RISE';
          ctx.fillStyle = bull ? '#00c176' : '#ff4d4f';
          ctx.strokeStyle = ctx.fillStyle;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          if (bull) {
            const y = yFunc(c.low) + 14;
            ctx.moveTo(x, y - 8); ctx.lineTo(x - 5, y); ctx.lineTo(x + 5, y); ctx.closePath();
          } else {
            const y = yFunc(c.high) - 14;
            ctx.moveTo(x, y + 8); ctx.lineTo(x - 5, y); ctx.lineTo(x + 5, y); ctx.closePath();
          }
          ctx.fill();
          if (p.showReasons) {
            ctx.fillStyle = '#cbd5e1';
            ctx.fillText(`${e.contract === 'Higher/Lower' ? 'H/L' : 'R/F'} ${e.duration?.label || ''}`, x, bull ? yFunc(c.low) + 54 : yFunc(c.high) - 42);
          }
        }
      }
      ctx.restore();

      if (p.showDashboard) this.drawDashboard(ctx, st, p, end - 1);
    },

    drawDashboard(ctx, st, p, idx) {
      const e = st.evals[Math.max(0, Math.min(idx, st.evals.length - 1))];
      if (!e) return;
      const W = (ctx.canvas?.clientWidth || ctx.canvas?.width || 800);
      const panelW = Math.min(360, Math.max(280, W * 0.28));
      const x = 12, y = 12, pad = 12;
      const lines = [];
      lines.push(['MARKET INTELLIGENCE', '#94a3b8']);
      lines.push([`Direction: ${e.trend?.toUpperCase() || 'N/A'}`, e.trend === 'bullish' ? '#00c176' : e.trend === 'bearish' ? '#ff4d4f' : '#e2e8f0']);
      lines.push([`Market Score: ${Math.round(Math.max(e.bullScore, e.bearScore))}/100`, '#e2e8f0']);
      lines.push([`Signal: ${e.signalClass}`, e.decision === 'RISE' ? '#00c176' : e.decision === 'FALL' ? '#ff4d4f' : '#f59e0b']);
      lines.push([`Contract: ${e.contract}`, '#e2e8f0']);
      lines.push([`Duration: ${e.duration?.label || '—'}`, '#e2e8f0']);
      lines.push([`Validity: ${e.decision === 'NO_TRADE' ? '—' : `${e.expiryBars} bars`}`, '#e2e8f0']);
      lines.push([`Regime: ${e.regime || 'n/a'}`, '#94a3b8']);
      if (e.decision !== 'NO_TRADE') lines.push([`Status: ${e.locked ? 'LOCKED/CONFIRMED' : 'PENDING'}`, e.locked ? '#22c55e' : '#f59e0b']);
      const reasonTitle = e.decision === 'NO_TRADE' ? 'NO TRADE:' : 'REASONS:';
      lines.push([reasonTitle, e.decision === 'NO_TRADE' ? '#f59e0b' : '#94a3b8']);
      const reasonList = (e.decision === 'NO_TRADE' ? e.noTradeReasons : e.reasons).slice(0, 4);
      for (const r of reasonList) lines.push([`• ${String(r).slice(0, 52)}`, '#cbd5e1']);

      const lineH = 16;
      const h = pad * 2 + lines.length * lineH + 8;
      ctx.save();
      ctx.fillStyle = 'rgba(10,14,26,0.82)';
      ctx.strokeStyle = 'rgba(255,69,0,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const r = 10;
      ctx.moveTo(x + r, y); ctx.arcTo(x + panelW, y, x + panelW, y + h, r); ctx.arcTo(x + panelW, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + panelW, y, r); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.font = '12px Inter, Arial, sans-serif';
      ctx.textAlign = 'left';
      let yy = y + pad + 12;
      for (let i = 0; i < lines.length; i++) {
        const [txt, col] = lines[i];
        ctx.fillStyle = col;
        ctx.font = i === 0 ? 'bold 12px Inter, Arial, sans-serif' : '12px Inter, Arial, sans-serif';
        ctx.fillText(txt, x + pad, yy);
        yy += lineH;
      }
      ctx.restore();
    }
  };

  // Export for chart loaders that expect an object literal/indicator
  const indicator = {
    name: 'Apex Intelligence Engine (AIE)',
    description: AIE.meta.description,
    defaultParams: AIE.defaultParams,
    calculate: (candles, params) => AIE.calculate(candles, params),
    draw: (ctx, values, pad, spacing, yFunc, params, visibleStartIdx) => AIE.draw(ctx, values, pad, spacing, yFunc, params, visibleStartIdx),
    getSignalAt: (data, i, params) => AIE.getSignalAt(data, i, params),
    getDashboard: (data, params) => AIE.getDashboard(data, params),
    // expose for debugging in console; no marketplace publishing logic
    _AIE: AIE
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = indicator;
  if (typeof window !== 'undefined') window.ApexIntelligenceEngine = indicator;
  return indicator;
})()
