/**
 * MA Crossover + MACD Confirmation Bot
 * ─────────────────────────────────────
 * Trades Rise/Fall (buy/sell) on the marketchart page.
 *
 * Signal logic:
 *   BUY  when fast EMA crosses ABOVE slow EMA  AND  MACD line crosses ABOVE signal line
 *   SELL when fast EMA crosses BELOW slow EMA  AND  MACD line crosses BELOW signal line
 *
 * Both conditions must align — the MA crossover sets direction,
 * MACD confirmation filters out weak/false crossovers.
 *
 * Upload this file on the marketchart page via the bot file loader.
 * Compatible with the strategy object format (getSignalAt).
 */

({
  name:        'MA + MACD Bot',
  version:     '1.0.0',
  description: 'EMA crossover with MACD confirmation. Trades Rise/Fall.',

  defaultParams: {
    fastEMA:    12,   // fast EMA period
    slowEMA:    26,   // slow EMA period
    macdFast:   12,   // MACD fast EMA
    macdSlow:   26,   // MACD slow EMA
    macdSignal: 9,    // MACD signal line EMA
    slPct:      1.0,  // stop loss %
    tpPct:      2.0,  // take profit %
    lot:        100,  // trade size
  },

  // Editable-input metadata for the /app bot setup panel.
  paramLabels: {
    fastEMA:    "Fast EMA period",
    slowEMA:    "Slow EMA period",
    macdFast:   "MACD fast EMA",
    macdSlow:   "MACD slow EMA",
    macdSignal: "MACD signal line",
    slPct:      "Stop loss %",
    tpPct:      "Take profit %",
    lot:        "Lot size",
  },
  paramMeta: {
    fastEMA:    { min: 2, max: 100, step: 1 },
    slowEMA:    { min: 2, max: 200, step: 1 },
    macdFast:   { min: 2, max: 100, step: 1 },
    macdSlow:   { min: 2, max: 200, step: 1 },
    macdSignal: { min: 2, max: 50, step: 1 },
    slPct:      { min: 0.1, max: 10, step: 0.1 },
    tpPct:      { min: 0.1, max: 20, step: 0.1 },
    lot:        { min: 1, max: 100000, step: 10 },
  },
  paramSections: [
    { title: "Signals", keys: ["fastEMA", "slowEMA", "macdFast", "macdSlow", "macdSignal"] },
    { title: "Trade setup", keys: ["slPct", "tpPct", "lot"] },
  ],

  // ── EMA helper ────────────────────────────────────────────────────────────
  _ema(closes, period) {
    const k = 2 / (period + 1);
    const result = [];
    let val = closes[0];
    for (let i = 0; i < closes.length; i++) {
      val = i === 0 ? closes[0] : closes[i] * k + val * (1 - k);
      result.push(val);
    }
    return result;
  },

  // ── Pre-compute all indicators once per data load ─────────────────────────
  calculate(data, params) {
    const p      = { ...this.defaultParams, ...params };
    const closes = data.map(c => c.close);

    const fastEMA = this._ema(closes, p.fastEMA);
    const slowEMA = this._ema(closes, p.slowEMA);

    // MACD line = fast EMA - slow EMA
    const macdLine   = fastEMA.map((v, i) => v - slowEMA[i]);
    const signalLine = this._ema(macdLine, p.macdSignal);
    const histogram  = macdLine.map((v, i) => v - signalLine[i]);

    this._computed = { fastEMA, slowEMA, macdLine, signalLine, histogram };
  },

  // ── Signal on each candle ─────────────────────────────────────────────────
  getSignalAt(data, i, params) {
    const p = { ...this.defaultParams, ...params };

    // Recompute if data changed
    if (!this._computed || this._computed.fastEMA.length !== data.length) {
      this.calculate(data, p);
    }

    const minPeriod = Math.max(p.slowEMA, p.macdSlow + p.macdSignal);
    if (i < minPeriod + 1) return null;

    const { fastEMA, slowEMA, macdLine, signalLine } = this._computed;

    // Current and previous values
    const fastNow  = fastEMA[i],   fastPrev  = fastEMA[i - 1];
    const slowNow  = slowEMA[i],   slowPrev  = slowEMA[i - 1];
    const macdNow  = macdLine[i],  macdPrev  = macdLine[i - 1];
    const sigNow   = signalLine[i],sigPrev   = signalLine[i - 1];

    // MA crossover
    const maBullCross = fastPrev <= slowPrev && fastNow > slowNow;
    const maBearCross = fastPrev >= slowPrev && fastNow < slowNow;

    // MACD crossover confirmation
    const macdBullCross = macdPrev <= sigPrev && macdNow > sigNow;
    const macdBearCross = macdPrev >= sigPrev && macdNow < sigNow;

    if (maBullCross && macdBullCross) return { signal: 'buy',  score: macdNow - sigNow };
    if (maBearCross && macdBearCross) return { signal: 'sell', score: sigNow - macdNow };

    return null;
  },
})
