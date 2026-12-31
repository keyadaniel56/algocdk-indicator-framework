({
  name: "MACD + 3MA Rise/Fall Bot",
  version: "1.0.0",
  description: "Rise/Fall bot using MACD histogram crossover confirmed by 3 EMAs (fast/mid/slow). Enters CALL when all three MAs align bullish and MACD crosses up; PUT when bearish.",

  // Tell the chart to allocate a window-2 panel for MACD
  hasWindow2: true,

  // ── User-configurable parameters ─────────────────────────────────────────
  defaultParams: {
    // Moving averages
    fastMA:   8,      // Fast EMA period
    midMA:    21,     // Mid EMA period
    slowMA:   55,     // Slow EMA period

    // MACD
    macdFast:   12,   // MACD fast EMA
    macdSlow:   26,   // MACD slow EMA
    macdSignal: 9,    // MACD signal line

    // Trade settings
    stake:        1,    // Stake per trade ($)
    duration:     5,    // Contract duration (ticks)
    payoutRatio:  0.95, // Expected payout ratio (95% = 0.95)

    // Filter: minimum MACD histogram strength to enter
    minHistStrength: 0.00005,

    // Cooldown: skip N candles after a trade to avoid overtrading
    cooldownCandles: 2,
  },

  // Editable-input metadata for the /app bot setup panel.
  paramLabels: {
    fastMA:          "Fast EMA period",
    midMA:           "Mid EMA period",
    slowMA:          "Slow EMA period",
    macdFast:        "MACD fast EMA",
    macdSlow:        "MACD slow EMA",
    macdSignal:      "MACD signal line",
    stake:           "Stake ($)",
    duration:        "Contract duration (ticks)",
    payoutRatio:     "Expected payout ratio",
    minHistStrength: "Min MACD histogram strength",
    cooldownCandles: "Cooldown (candles)",
  },
  paramMeta: {
    fastMA:          { min: 2, max: 50, step: 1 },
    midMA:           { min: 5, max: 100, step: 1 },
    slowMA:          { min: 10, max: 200, step: 1 },
    macdFast:        { min: 2, max: 100, step: 1 },
    macdSlow:        { min: 2, max: 200, step: 1 },
    macdSignal:      { min: 2, max: 50, step: 1 },
    stake:           { min: 0.35, max: 100, step: 0.5 },
    duration:        { min: 1, max: 120, step: 1 },
    payoutRatio:     { min: 0.5, max: 1, step: 0.01 },
    minHistStrength: { min: 0, max: 0.001, step: 0.00001 },
    cooldownCandles: { min: 0, max: 30, step: 1 },
  },
  paramSections: [
    { title: "Trade setup", keys: ["stake", "duration", "payoutRatio", "cooldownCandles"] },
    { title: "More settings", collapsed: true, keys: ["fastMA", "midMA", "slowMA", "macdFast", "macdSlow", "macdSignal", "minHistStrength"] },
  ],

  // ── Internal state ────────────────────────────────────────────────────────
  _computed: null,
  _lastDataLen: null,
  _lastParamsKey: null,
  _cooldownRemaining: 0,

  // ── Indicator helpers ─────────────────────────────────────────────────────
  _ema(closes, period) {
    const k = 2 / (period + 1);
    const out = new Array(closes.length).fill(null);
    let val = closes[0];
    out[0] = val;
    for (let i = 1; i < closes.length; i++) {
      val = closes[i] * k + val * (1 - k);
      out[i] = val;
    }
    return out;
  },

  _macd(closes, fast, slow, signal) {
    const emaFast = this._ema(closes, fast);
    const emaSlow = this._ema(closes, slow);
    const macdLine = emaFast.map((v, i) =>
      v !== null && emaSlow[i] !== null ? v - emaSlow[i] : null
    );
    // Signal line = EMA of macdLine (skip nulls)
    const k = 2 / (signal + 1);
    const sigLine = new Array(closes.length).fill(null);
    let started = false, sigVal = 0;
    for (let i = 0; i < macdLine.length; i++) {
      if (macdLine[i] === null) continue;
      if (!started) { sigVal = macdLine[i]; started = true; sigLine[i] = sigVal; continue; }
      sigVal = macdLine[i] * k + sigVal * (1 - k);
      sigLine[i] = sigVal;
    }
    const hist = macdLine.map((v, i) =>
      v !== null && sigLine[i] !== null ? v - sigLine[i] : null
    );
    return { macdLine, sigLine, hist };
  },

  // ── Pre-compute all indicators ────────────────────────────────────────────
  calculate(data, params) {
    const p = { ...this.defaultParams, ...params };
    const closes = data.map(c => c.close);

    const emaFast = this._ema(closes, p.fastMA);
    const emaMid  = this._ema(closes, p.midMA);
    const emaSlow = this._ema(closes, p.slowMA);
    const macd    = this._macd(closes, p.macdFast, p.macdSlow, p.macdSignal);

    this._computed = { emaFast, emaMid, emaSlow, macd, closes };
    this._lastDataLen   = data.length;
    this._lastParamsKey = JSON.stringify(p);
  },

  // ── Signal logic ──────────────────────────────────────────────────────────
  getSignalAt(data, i, params) {
    const p = { ...this.defaultParams, ...params };

    // Ensure computed is fresh
    if (!this._computed ||
        this._lastDataLen !== data.length ||
        this._lastParamsKey !== JSON.stringify(p)) {
      this.calculate(data, p);
    }

    const minIdx = Math.max(p.slowMA, p.macdSlow + p.macdSignal) + 2;
    if (i < minIdx) return null;

    const { emaFast, emaMid, emaSlow, macd } = this._computed;

    const f  = emaFast[i],   f1 = emaFast[i - 1];
    const m  = emaMid[i],    m1 = emaMid[i - 1];
    const s  = emaSlow[i];
    const h  = macd.hist[i], h1 = macd.hist[i - 1];

    if (f === null || m === null || s === null || h === null || h1 === null) return null;

    // ── Bullish: fast > mid > slow AND MACD hist crosses above zero ──────────
    const maBullish = f > m && m > s;
    const macdCrossUp = h > 0 && h1 <= 0 && Math.abs(h) >= p.minHistStrength;

    // ── Bearish: fast < mid < slow AND MACD hist crosses below zero ──────────
    const maBearish = f < m && m < s;
    const macdCrossDown = h < 0 && h1 >= 0 && Math.abs(h) >= p.minHistStrength;

    if (maBullish && macdCrossUp) {
      return {
        signal: 'buy',
        contract_type: 'CALL',
        stake: p.stake,
        duration: p.duration,
        duration_unit: 't',
        payoutRatio: p.payoutRatio,
        label: `RISE | F>${p.fastMA} M>${p.midMA} S>${p.slowMA} MACD↑`,
      };
    }

    if (maBearish && macdCrossDown) {
      return {
        signal: 'sell',
        contract_type: 'PUT',
        stake: p.stake,
        duration: p.duration,
        duration_unit: 't',
        payoutRatio: p.payoutRatio,
        label: `FALL | F<${p.fastMA} M<${p.midMA} S<${p.slowMA} MACD↓`,
      };
    }

    return null;
  },

  // ── Chart overlay ─────────────────────────────────────────────────────────
  draw(ctx, values, pad, spacing, yFunc, params, startIdx) {
    if (!this._computed) return;
    const p = { ...this.defaultParams, ...params };
    const { emaFast, emaMid, emaSlow, macd } = this._computed;
    const n = values.length;

    // ── Window 1: draw the 3 EMAs on the main chart ───────────────────────
    const drawMA = (arr, color, dash = []) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.setLineDash(dash);
      ctx.beginPath();
      let started = false;
      for (let vi = 0; vi < n; vi++) {
        const di = startIdx + vi;
        const v = arr[di];
        if (v === null || v === undefined) { started = false; continue; }
        const x = pad + vi * spacing + spacing / 2;
        const y = yFunc(v);
        if (!started) { ctx.moveTo(x, y); started = true; }
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    };

    drawMA(emaFast, '#3b82f6');          // blue  — fast
    drawMA(emaMid,  '#f59e0b');          // amber — mid
    drawMA(emaSlow, '#ef4444', [4, 3]);  // red dashed — slow

    // MA labels at right edge
    const lastVi = n - 1;
    const lastDi = startIdx + lastVi;
    const labelX = pad + lastVi * spacing + spacing + 4;
    ctx.save();
    ctx.font = 'bold 9px Arial';
    ctx.textAlign = 'left';
    [
      [emaFast, '#3b82f6', `EMA${p.fastMA}`],
      [emaMid,  '#f59e0b', `EMA${p.midMA}`],
      [emaSlow, '#ef4444', `EMA${p.slowMA}`],
    ].forEach(([arr, color, lbl]) => {
      const v = arr[lastDi];
      if (v == null) return;
      ctx.fillStyle = color;
      ctx.fillText(lbl, labelX, yFunc(v));
    });
    ctx.restore();

    // ── Window 2: draw MACD via the chart's exposed drawMACD helper ───────
    if (typeof window !== 'undefined' && typeof window.drawMACD === 'function') {
      window.drawMACD(
        { macd: macd.macdLine, signal: macd.sigLine, hist: macd.hist },
        startIdx,
        n,
        spacing,
        pad,
        n,
        // Fake indicator descriptor — id -97 so it doesn't clash with real indicators
        { id: -97, type: 'macd', color: '#00e5ff',
          params: { fast: p.macdFast, slow: p.macdSlow, signal: p.macdSignal } }
      );
    }
  },

  // ── Called by live trading engine after each trade settles ────────────────
  onTradeResult(result, params) {
    // Nothing to update — stateless strategy
  },
})
