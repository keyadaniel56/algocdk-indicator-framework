/**
 * MA14/MA50 + Bollinger Bands + Stochastic + MACD Bot
 * ─────────────────────────────────────────────────────
 * Main chart:  MA(14), MA(50), Bollinger Bands(20, 2.0)
 * Window 2:    Stochastic(%K=5, %D=3, Slowing=3, High/Low, Simple)
 *              levels 20/80/10/90
 *              MA(10) of %K
 *              MACD(12,26,9) with histogram
 *
 * Signal logic:
 *   BUY  — price touches/crosses below lower BB  AND  Stoch %K < 20  AND  MACD histogram turns positive
 *   SELL — price touches/crosses above upper BB  AND  Stoch %K > 80  AND  MACD histogram turns negative
 *
 * All parameters are editable via defaultParams.
 * Upload on the marketchart page via the bot file loader.
 */

({
  name:        'MA+BB+Stoch+MACD Bot',
  version:     '1.0.0',
  description: 'MA14/50 + Bollinger Bands on main chart. Stochastic + MA10 + MACD histogram in window 2.',
  hasWindow2:  true,   // tells the chart engine to reserve window 2 panel space

  defaultParams: {
    // Main chart
    ma1Period:    14,
    ma2Period:    50,
    bbPeriod:     20,
    bbDev:        2.0,

    // Stochastic
    stochK:       5,
    stochD:       3,
    stochSlowing: 3,

    // MACD
    macdFast:     12,
    macdSlow:     26,
    macdSignal:   9,

    // Stoch MA overlay
    stochMAPeriod: 10,

    // Stoch levels
    levelOB:      80,
    levelOS:      20,
    levelOB2:     90,
    levelOS2:     10,

    // Trade management
    slPct:        1.0,
    tpPct:        2.0,
    lot:          100,
  },

  // Editable-input metadata for the /app bot setup panel.
  paramLabels: {
    ma1Period:     "MA1 period",
    ma2Period:     "MA2 period",
    bbPeriod:      "Bollinger period",
    bbDev:         "Bollinger std dev",
    stochK:        "Stochastic %K",
    stochD:        "Stochastic %D",
    stochSlowing:  "Stochastic slowing",
    macdFast:      "MACD fast EMA",
    macdSlow:      "MACD slow EMA",
    macdSignal:    "MACD signal line",
    stochMAPeriod: "Stoch MA period",
    levelOB:       "Overbought level",
    levelOS:       "Oversold level",
    levelOB2:      "Overbought level 2",
    levelOS2:      "Oversold level 2",
    slPct:         "Stop loss %",
    tpPct:         "Take profit %",
    lot:           "Lot size",
  },
  paramMeta: {
    ma1Period:     { min: 3, max: 100, step: 1 },
    ma2Period:     { min: 10, max: 200, step: 1 },
    bbPeriod:      { min: 5, max: 100, step: 1 },
    bbDev:         { min: 0.5, max: 4, step: 0.1 },
    stochK:        { min: 2, max: 50, step: 1 },
    stochD:        { min: 2, max: 20, step: 1 },
    stochSlowing:  { min: 1, max: 20, step: 1 },
    macdFast:      { min: 2, max: 100, step: 1 },
    macdSlow:      { min: 2, max: 200, step: 1 },
    macdSignal:    { min: 2, max: 50, step: 1 },
    stochMAPeriod: { min: 1, max: 50, step: 1 },
    levelOB:       { min: 50, max: 100, step: 1 },
    levelOS:       { min: 0, max: 50, step: 1 },
    levelOB2:      { min: 50, max: 100, step: 1 },
    levelOS2:      { min: 0, max: 50, step: 1 },
    slPct:         { min: 0.1, max: 10, step: 0.1 },
    tpPct:         { min: 0.1, max: 20, step: 0.1 },
    lot:           { min: 1, max: 100000, step: 10 },
  },
  paramSections: [
    { title: "Trade setup", keys: ["slPct", "tpPct", "lot"] },
    { title: "More settings", collapsed: true, keys: ["ma1Period", "ma2Period", "bbPeriod", "bbDev", "stochK", "stochD", "stochSlowing", "macdFast", "macdSlow", "macdSignal", "stochMAPeriod", "levelOB", "levelOS", "levelOB2", "levelOS2"] },
  ],

  // ── Helpers ───────────────────────────────────────────────────────────────
  _sma(arr, period) {
    return arr.map((_, i) => {
      if (i < period - 1) return null;
      return arr.slice(i - period + 1, i + 1).reduce((s, v) => s + v, 0) / period;
    });
  },

  _ema(arr, period) {
    const k = 2 / (period + 1);
    const out = [];
    let val = null;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] == null) { out.push(null); continue; }
      val = val === null ? arr[i] : arr[i] * k + val * (1 - k);
      out.push(val);
    }
    return out;
  },

  _bb(closes, period, dev) {
    return closes.map((_, i) => {
      if (i < period - 1) return { mid: null, upper: null, lower: null };
      const slice = closes.slice(i - period + 1, i + 1);
      const mid   = slice.reduce((s, v) => s + v, 0) / period;
      const std   = Math.sqrt(slice.reduce((s, v) => s + (v - mid) ** 2, 0) / period);
      return { mid, upper: mid + dev * std, lower: mid - dev * std };
    });
  },

  // Stochastic with slowing (simple MA of raw %K, then %D = MA of smoothed %K)
  _stoch(data, kPeriod, dPeriod, slowing) {
    const rawK = data.map((_, i) => {
      if (i < kPeriod - 1) return null;
      const slice = data.slice(i - kPeriod + 1, i + 1);
      const high  = Math.max(...slice.map(c => c.high));
      const low   = Math.min(...slice.map(c => c.low));
      return high === low ? 50 : ((data[i].close - low) / (high - low)) * 100;
    });
    // Slowing = SMA of rawK
    const smoothK = this._sma(rawK.filter(v => v !== null), slowing);
    // Pad back to full length
    const kPad = rawK.length - smoothK.length;
    const fullK = [...new Array(kPad).fill(null), ...smoothK];
    const fullD = this._sma(fullK.filter(v => v !== null), dPeriod);
    const dPad  = fullK.length - fullD.length;
    const fullDPadded = [...new Array(dPad).fill(null), ...fullD];
    return { k: fullK, d: fullDPadded };
  },

  // ── Pre-compute all indicators ────────────────────────────────────────────
  calculate(data, params) {
    const p      = { ...this.defaultParams, ...params };
    const closes = data.map(c => c.close);

    const ma1  = this._sma(closes, p.ma1Period);
    const ma2  = this._sma(closes, p.ma2Period);
    const bb   = this._bb(closes, p.bbPeriod, p.bbDev);

    const stoch = this._stoch(data, p.stochK, p.stochD, p.stochSlowing);
    const stochMA = this._sma(stoch.k.filter(v => v !== null), p.stochMAPeriod);
    const stochMAPad = stoch.k.length - stochMA.length;
    const stochMAFull = [...new Array(stochMAPad).fill(null), ...stochMA];

    const macdFastEMA = this._ema(closes, p.macdFast);
    const macdSlowEMA = this._ema(closes, p.macdSlow);
    const macdLine    = macdFastEMA.map((v, i) => v == null || macdSlowEMA[i] == null ? null : v - macdSlowEMA[i]);
    const macdSig     = this._ema(macdLine.filter(v => v !== null), p.macdSignal);
    const macdSigPad  = macdLine.length - macdSig.length;
    const macdSigFull = [...new Array(macdSigPad).fill(null), ...macdSig];
    const macdHist    = macdLine.map((v, i) => v == null || macdSigFull[i] == null ? null : v - macdSigFull[i]);

    this._computed = { ma1, ma2, bb, stoch, stochMAFull, macdLine, macdSigFull, macdHist };
  },

  // ── Draw on chart ─────────────────────────────────────────────────────────
  draw(ctx, visibleSlice, pad, candleSpacing, yFn, params, start) {
    if (!this._computed) return;
    const p = { ...this.defaultParams, ...params };
    const { ma1, ma2, bb, stoch, stochMAFull, macdLine, macdSigFull, macdHist } = this._computed;
    const n = visibleSlice.length;

    // ── Helper: draw a line series ──────────────────────────────────────────
    const drawSeries = (arr, color, lineWidth, dash) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth   = lineWidth || 1.5;
      if (dash) ctx.setLineDash(dash);
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < n; i++) {
        const v = arr[start + i];
        if (v == null) { started = false; continue; }
        const x = pad + i * candleSpacing + candleSpacing / 2;
        const y = yFn(v);
        started ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        started = true;
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    };

    // ── Main chart: MA14 (cyan), MA50 (orange) ──────────────────────────────
    drawSeries(ma1, '#00e5ff', 1.5);
    drawSeries(ma2, '#ff9800', 1.5);

    // Labels
    const labelAt = (arr, label, color) => {
      for (let i = n - 1; i >= 0; i--) {
        if (arr[start + i] != null) {
          ctx.fillStyle = color; ctx.font = 'bold 9px monospace'; ctx.textAlign = 'left';
          ctx.fillText(label, pad + i * candleSpacing + candleSpacing + 2, yFn(arr[start + i]) - 4);
          break;
        }
      }
    };
    labelAt(ma1, 'MA' + p.ma1Period, '#00e5ff');
    labelAt(ma2, 'MA' + p.ma2Period, '#ff9800');

    // ── Main chart: Bollinger Bands ─────────────────────────────────────────
    const bbMid   = bb.map(b => b.mid);
    const bbUpper = bb.map(b => b.upper);
    const bbLower = bb.map(b => b.lower);

    drawSeries(bbMid,   'rgba(255,235,59,0.7)',  1, [4, 3]);
    drawSeries(bbUpper, 'rgba(100,181,246,0.85)', 1);
    drawSeries(bbLower, 'rgba(100,181,246,0.85)', 1);

    // BB fill between upper and lower
    ctx.save();
    ctx.beginPath();
    let firstUpper = true;
    for (let i = 0; i < n; i++) {
      const v = bbUpper[start + i];
      if (v == null) { firstUpper = true; continue; }
      const x = pad + i * candleSpacing + candleSpacing / 2;
      firstUpper ? ctx.moveTo(x, yFn(v)) : ctx.lineTo(x, yFn(v));
      firstUpper = false;
    }
    for (let i = n - 1; i >= 0; i--) {
      const v = bbLower[start + i];
      if (v == null) continue;
      ctx.lineTo(pad + i * candleSpacing + candleSpacing / 2, yFn(v));
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(100,181,246,0.04)';
    ctx.fill();
    ctx.restore();

    // ── Window 2: Stochastic + MACD ────────────────────────────────────────
    const _drawOsc  = window.drawOscillator;
    const _drawMACD = window.drawMACD;

    if (typeof _drawOsc === 'function') {
      const stochInd = { id: -201, type: 'stoch', color: '#4fc3f7', params: { k: p.stochK, d: p.stochD } };
      _drawOsc(
        stoch.k.slice(start, start + n),
        candleSpacing, pad, n, stochInd,
        'Stoch(%K=' + p.stochK + ',%D=' + p.stochD + ')',
        stoch.d.slice(start, start + n)
      );
    }

    if (typeof _drawMACD === 'function') {
      const macdInd = { id: -202, type: 'macd', color: '#ffeb3b', params: { fast: p.macdFast, slow: p.macdSlow, signal: p.macdSignal } };
      _drawMACD(
        { macd: macdLine, signal: macdSigFull, hist: macdHist },
        start, n, candleSpacing, pad, n, macdInd
      );
    }
  },

  // ── Signal generation ─────────────────────────────────────────────────────
  getSignalAt(data, i, params) {
    const p = { ...this.defaultParams, ...params };

    if (!this._computed || this._computed.ma1.length !== data.length) {
      this.calculate(data, p);
    }

    const minPeriod = Math.max(p.ma2Period, p.bbPeriod, p.macdSlow + p.macdSignal, p.stochK + p.stochSlowing + p.stochD) + 2;
    if (i < minPeriod) return null;

    const { bb, stoch, macdHist } = this._computed;

    const price     = data[i].close;
    const bbLower   = bb[i].lower;
    const bbUpper   = bb[i].upper;
    const stochK    = stoch.k[i];
    const histNow   = macdHist[i];
    const histPrev  = macdHist[i - 1];

    if (bbLower == null || stochK == null || histNow == null || histPrev == null) return null;

    // BUY: price at/below lower BB + stoch oversold + MACD hist turning positive
    if (price <= bbLower && stochK < p.levelOS && histNow > 0 && histPrev <= 0) {
      return { signal: 'buy', score: Math.abs(histNow) };
    }

    // SELL: price at/above upper BB + stoch overbought + MACD hist turning negative
    if (price >= bbUpper && stochK > p.levelOB && histNow < 0 && histPrev >= 0) {
      return { signal: 'sell', score: Math.abs(histNow) };
    }

    return null;
  },
})
