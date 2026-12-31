({
  name: "Over 4 Bot",
  window: 1,
  color: "#FF9800",

  defaultParams: {
    stake: 0.5,
    threshold: 4,
    duration: 1,
    martingale: true,
    martingaleMultiplier: 2,
    takeProfit: 10,
    stopLoss: 50,
  },

  paramLabels: {
    stake: "Base stake ($)",
    threshold: "Digit threshold",
    duration: "Duration (ticks)",
    martingale: "Martingale on loss",
    martingaleMultiplier: "Martingale multiplier",
    takeProfit: "Take profit ($)",
    stopLoss: "Stop loss ($)",
  },

  paramMeta: {
    stake: { min: 0.35, max: 100, step: 0.05 },
    threshold: { min: 0, max: 9, step: 1 },
    duration: { min: 1, max: 100, step: 1 },
    martingaleMultiplier: { min: 1.1, max: 10, step: 0.1 },
    takeProfit: { min: 0, max: 1000, step: 1 },
    stopLoss: { min: 0, max: 1000, step: 1 },
  },

  paramSections: [
    { title: "Trade setup", keys: ["stake", "threshold", "duration"] },
    { title: "Risk management", keys: ["martingale", "martingaleMultiplier", "takeProfit", "stopLoss"] },
  ],

  calculate: function (data, params) {
    return data.map(function (c) { return c.close; });
  },

  getSignalAt: function (candles, index, params) {
    var p = Object.assign({}, this.defaultParams, params || {});

    if (this._tpHit || this._slHit) return null;

    if (this._signalLocked) {
      var maxMs = ((p.duration || 1) * 2000) + 10000;
      if (Date.now() - (this._signalLockedAt || 0) > maxMs) this._signalLocked = false;
      else return null;
    }

    var stake = this._currentStake(p);

    return {
      trade: "over",
      threshold: p.threshold,
      stake: stake,
      duration: p.duration,
      label: "OVER " + p.threshold + " · $" + stake.toFixed(2),
    };
  },

  onTradeResult: function (result, params) {
    this._signalLocked = false;
    this._signalLockedAt = 0;

    var p = Object.assign({}, this.defaultParams, this._liveParams || {}, params || {});
    this._liveParams = p;

    var won = result ? !!result.won : false;
    var profit = result && typeof result.profit === "number" ? result.profit : 0;
    this._sessionPnl = (this._sessionPnl || 0) + profit;

    if (won) {
      this._lossStreak = 0;
    } else {
      this._lossStreak = (this._lossStreak || 0) + 1;
    }

    if (p.takeProfit > 0 && this._sessionPnl >= p.takeProfit) {
      this._tpHit = true;
    }
    if (p.stopLoss > 0 && this._sessionPnl <= -p.stopLoss) {
      this._slHit = true;
    }
  },

  onStart: function () {
    this._tpHit = false;
    this._slHit = false;
    this._sessionPnl = 0;
    this._lossStreak = 0;
    this._signalLocked = false;
    this._signalLockedAt = 0;
    this._liveParams = null;
  },

  _currentStake: function (p) {
    var base = parseFloat(p.stake) || 0.5;
    if (!p.martingale) return base;
    var step = this._lossStreak || 0;
    var mult = parseFloat(p.martingaleMultiplier) || 2;
    var s = base * Math.pow(mult, step);
    if (!isFinite(s) || s > 1e9) s = base;
    return Math.round(s * 100) / 100;
  },
})
