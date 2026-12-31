({
  name: "Higher/Lower Glass Bot",
  version: "1.0.0",
  description: "Trades Deriv HIGHER/LOWER contracts (contract_type CALLE = Higher, PUTE = Lower). The glass is the barrier fixed at the price at the moment of purchase, and the exit spot is compared against that glass when the contract expires — this is NOT Rise/Fall (CALL = Rise, PUT = Fall), which compares the exit spot against the entry spot, so the two are never mixed. The bot enters Higher when the fast EMA holds above the slow EMA, RSI sits above the midline but below the overbought ceiling, the candle confirms and the market is actually trending (Kaufman efficiency ratio), and enters Lower on the mirrored read. Barrier offset is optional: off = at-the-money glass (the default on synthetic indices); on = a configurable distance (e.g. +0.37) the barrier is set away from the purchase price using a relative barrier. Includes cooldown ticks, one-signal-per-candle guard, a stale-lock watchdog, optional martingale with a hard stake cap, a max-consecutive-losses stop, and session take-profit / stop-loss pause with auto-resume. Live trading only fires while the bot is enabled in the chart's live-trading settings. Start on a demo account and only trade money you can afford to lose.",
  window: 1,
  color: "#FF9F0A",

  defaultParams: {
    // Trade setup
    stake: 1,
    duration: 5,
    duration_unit: "t",
    cooldownTicks: 5,

    // Glass / barrier (Higher/Lower reference price)
    useBarrier: false,
    barrierOffset: 0,
    barrierDecimals: 4,

    // Strategy
    emaFast: 8,
    emaSlow: 21,
    rsiPeriod: 14,
    rsiFloor: 30,
    rsiCeil: 70,
    rsiNeutral: 3,
    minTrendAge: 2,
    requireSlope: true,
    erLookback: 20,
    minEr: 0.3,

    // Risk / money management
    martingale: false,
    recoveryMultiplier: 2,
    maxRecoverySteps: 3,
    maxStake: 50,
    takeProfit: 0,
    stopLoss: 0,
    autoResume: true,
    resumeAfterMin: 10,
    maxConsecutiveLosses: 5,

    // Display
    showMarkers: true,
    showPanel: true,
    panelCorner: "tl",
  },

  paramLabels: {
    stake: "Stake ($)",
    duration: "Duration",
    duration_unit: "Duration unit",
    cooldownTicks: "Cooldown (ticks)",
    useBarrier: "Barrier offset (glass distance)",
    barrierOffset: "Glass offset from start",
    barrierDecimals: "Glass decimals",
    emaFast: "Fast EMA period",
    emaSlow: "Slow EMA period",
    rsiPeriod: "RSI period",
    rsiFloor: "RSI floor (Lower)",
    rsiCeil: "RSI ceiling (Higher)",
    rsiNeutral: "RSI neutral buffer",
    minTrendAge: "Min trend age (bars)",
    requireSlope: "Require slow-EMA slope",
    erLookback: "Trend window (bars)",
    minEr: "Min efficiency ratio",
    martingale: "Martingale (double after loss)",
    recoveryMultiplier: "Martingale multiplier",
    maxRecoverySteps: "Max martingale steps",
    maxStake: "Max stake ($)",
    takeProfit: "Take profit ($, 0=off)",
    stopLoss: "Stop loss ($, 0=off)",
    autoResume: "Auto-resume after pause",
    resumeAfterMin: "Resume delay (min)",
    maxConsecutiveLosses: "Max consecutive losses",
    showMarkers: "Show entry markers",
    showPanel: "Show dashboard panel",
    panelCorner: "Panel corner",
  },

  inputOptions: {
    duration_unit: ["t", "s", "m"],
    panelCorner: ["tl", "tr", "bl", "br"],
  },

  paramMeta: {
    stake: { min: 0.35, max: 100, step: 0.05 },
    duration: { min: 1, max: 60, step: 1 },
    cooldownTicks: { min: 0, max: 30, step: 1, tip: "Ticks to wait between trades." },
    useBarrier: { tip: "OFF = the glass is set at the money: the exit spot must beat the purchase price. ON = the glass is placed a configurable distance away from the purchase price using a relative barrier (e.g. +0.37). Leave OFF for synthetic indices, which expose no configurable barrier for Higher/Lower." },
    barrierOffset: { min: 0, max: 5, step: 0.01, tip: "Distance of the glass from the purchase price when 'Barrier offset' is ON. 0 = the glass equals the price at purchase. Positive raises the Higher barrier; Lower is mirrored around the purchase price." },
    barrierDecimals: { min: 0, max: 8, step: 1, tip: "Decimal places of the relative barrier string sent to the API." },
    emaFast: { min: 2, max: 50, step: 1 },
    emaSlow: { min: 5, max: 200, step: 1 },
    rsiPeriod: { min: 2, max: 50, step: 1 },
    rsiFloor: { min: 5, max: 45, step: 1, tip: "Lower entries are refused once RSI is below this (oversold exhaustion)." },
    rsiCeil: { min: 55, max: 95, step: 1, tip: "Higher entries are refused once RSI is above this (overbought exhaustion)." },
    rsiNeutral: { min: 0, max: 15, step: 1, tip: "How far RSI must sit beyond 50 before momentum counts." },
    minTrendAge: { min: 1, max: 8, step: 1, tip: "Consecutive candles the EMA gap must stay on one side before an entry is allowed." },
    requireSlope: { tip: "ON: the slow EMA must also slope in the trade direction, not just sit on the right side of the fast EMA." },
    erLookback: { min: 5, max: 60, step: 1, tip: "Candles measured for the Kaufman efficiency ratio." },
    minEr: { min: 0.05, max: 0.9, step: 0.01, tip: "Approx 1 = clean directional travel, ~0 = noise. Entries need this trend quality minimum." },
    martingale: { tip: "ON: escalate the stake after each loss until a win resets it. Escalation changes the equity-curve shape, it cannot create edge." },
    recoveryMultiplier: { min: 1.1, max: 5, step: 0.1, tip: "Stake multiplier per loss (2.0 = classic double)." },
    maxRecoverySteps: { min: 1, max: 12, step: 1, tip: "Maximum escalations before the stake is capped." },
    maxStake: { min: 1, max: 10000, step: 1, tip: "Hard ceiling for a single trade, even mid-martingale." },
    takeProfit: { min: 0, max: 1000, step: 0.5, tip: "Pause trading once the session profit reaches this. 0 = off." },
    stopLoss: { min: 0, max: 1000, step: 0.5, tip: "Pause trading once the session loss reaches this. 0 = off." },
    autoResume: { tip: "After a take-profit, stop-loss or consecutive-loss pause, resume after the delay with counters reset." },
    resumeAfterMin: { min: 1, max: 120, step: 1, tip: "Minutes to stay paused before auto-resuming." },
    maxConsecutiveLosses: { min: 3, max: 30, step: 1, tip: "Hard brake: stop trading entirely after this many losses in a row (until resume)." },
    showMarkers: { tip: "Draw ▲ Higher / ▼ Lower entry markers on the chart." },
    showPanel: { tip: "Draw the live session dashboard (P&L, win/loss, stake and state)." },
  },

  paramSections: [
    { title: "Trade setup", keys: ["stake", "duration", "duration_unit", "cooldownTicks"] },
    { title: "Glass / barrier", keys: ["useBarrier", "barrierOffset", "barrierDecimals"] },
    { title: "Strategy", keys: ["emaFast", "emaSlow", "rsiPeriod", "rsiFloor", "rsiCeil", "rsiNeutral", "minTrendAge", "requireSlope", "erLookback", "minEr"] },
    { title: "Risk controls", collapsed: true, keys: ["martingale", "recoveryMultiplier", "maxRecoverySteps", "maxStake", "takeProfit", "stopLoss", "autoResume", "resumeAfterMin", "maxConsecutiveLosses"] },
    { title: "Display", collapsed: true, keys: ["showMarkers", "showPanel", "panelCorner"] },
  ],

  presets: [
    {
      label: "Gentle",
      tip: "Small stake, high trend quality bar, quick stop. Lowest risk profile.",
      values: { stake: 0.5, minEr: 0.4, minTrendAge: 3, takeProfit: 4, stopLoss: 8, martingale: false },
    },
    {
      label: "Balanced",
      tip: "Moderate stake with capped recovery and sensible session limits.",
      values: { stake: 1, minEr: 0.3, takeProfit: 8, stopLoss: 15, martingale: true, maxRecoverySteps: 3 },
    },
    {
      label: "Aggressive",
      tip: "Larger stake, deeper martingale, loose session limits. Higher swings.",
      values: { stake: 2, minEr: 0.25, takeProfit: 25, stopLoss: 40, martingale: true, maxRecoverySteps: 5 },
    },
  ],

  _ema(closes, period) {
    const k = 2 / (period + 1);
    const out = new Array(closes.length).fill(null);
    if (!closes.length) return out;
    let val = closes[0];
    out[0] = val;
    for (let i = 1; i < closes.length; i++) {
      val = closes[i] * k + val * (1 - k);
      out[i] = val;
    }
    return out;
  },

  _rsi(closes, period) {
    const out = new Array(closes.length).fill(null);
    if (closes.length <= period) return out;
    let gain = 0, loss = 0;
    for (let i = 1; i <= period; i++) {
      const d = closes[i] - closes[i - 1];
      if (d >= 0) gain += d; else loss -= d;
    }
    let avgG = gain / period, avgL = loss / period;
    out[period] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
    for (let i = period + 1; i < closes.length; i++) {
      const d = closes[i] - closes[i - 1];
      const g = d > 0 ? d : 0, l = d < 0 ? -d : 0;
      avgG = (avgG * (period - 1) + g) / period;
      avgL = (avgL * (period - 1) + l) / period;
      out[i] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
    }
    return out;
  },

  _er(closes, lookback, i) {
    const from = Math.max(1, i - lookback);
    if (i - from <= 0) return 0;
    const net = Math.abs(closes[i] - closes[from]);
    let path = 0;
    for (let k = from + 1; k <= i; k++) path += Math.abs(closes[k] - closes[k - 1]);
    return path === 0 ? 1 : net / path;
  },

  calculate(data, params) {
    const p = params || this.defaultParams || {};
    const closes = data.map((c) => c.close);
    this._computed = {
      closes,
      emaFast: this._ema(closes, p.emaFast || 8),
      emaSlow: this._ema(closes, p.emaSlow || 21),
      rsi: this._rsi(closes, p.rsiPeriod || 14),
      allData: data,
    };
  },

  getSignalAt(data, i, params) {
    const p = { ...(this.defaultParams || {}), ...(params || {}) };
    if (!this._computed || this._computed.allData !== data || this._computed.closes.length !== data.length) {
      this.calculate(data, p);
    }
    const c = this._computed;

    if (this._inTrade || this._tpLocked || this._slLocked || this._maxLossLocked) return null;
    if (this._inTradeSince && Date.now() > this._inTradeSince + (this._watchdogMs || 0) + 30000) {
      this._inTrade = false;
      this._inTradeSince = null;
    }
    if (this._inTrade) return null;
    if (this._lastSignalIndex === i) return null;
    if (this._cooldownLeft > 0) {
      this._cooldownLeft--;
      return null;
    }

    const warm = Math.max(
      (p.emaSlow || 21) + 2,
      (p.rsiPeriod || 14) + 2,
      (p.erLookback || 20) + 2,
      (p.minTrendAge || 2) + 2
    );
    if (i < warm) return null;

    const f = c.emaFast[i], s = c.emaSlow[i], r = c.rsi[i];
    if (f == null || s == null || r == null) return null;

    const age = Math.max(1, parseInt(p.minTrendAge) || 2);
    let upBars = 0, dnBars = 0;
    for (let k = 0; k < age; k++) {
      const ff = c.emaFast[i - k], ss = c.emaSlow[i - k];
      if (ff == null || ss == null) return null;
      if (ff > ss) upBars++;
      else if (ff < ss) dnBars++;
    }
    const trendingUp = upBars === age && dnBars === 0;
    const trendingDn = dnBars === age && upBars === 0;
    if (!trendingUp && !trendingDn) return null;

    const prevS = c.emaSlow[i - age];
    const er = this._er(c.closes, p.erLookback || 20, i);
    let higher = null;

    if (trendingUp) {
      if (p.requireSlope && (prevS == null || s <= prevS)) return null;
      if (r < 50 + (p.rsiNeutral || 3) || r > (p.rsiCeil || 70)) return null;
      if (data[i].close <= data[i].open) return null;
      if (er < (p.minEr || 0.3)) return null;
      higher = true;
    } else {
      if (p.requireSlope && (prevS == null || s >= prevS)) return null;
      if (r > 50 - (p.rsiNeutral || 3) || r < (p.rsiFloor || 30)) return null;
      if (data[i].close >= data[i].open) return null;
      if (er < (p.minEr || 0.3)) return null;
      higher = false;
    }

    const stake = this._nextStake(p);
    const decimals = Math.max(0, parseInt(p.barrierDecimals) || 4);
    const offset = parseFloat(p.barrierOffset) || 0;
    const glassLabel = p.useBarrier
      ? "glass " + (offset > 0 ? "+" : "") + offset.toFixed(decimals)
      : "glass@start";
    const signal = {
      signal: higher ? "buy" : "sell",
      contract_type: higher ? "CALLE" : "PUTE",
      stake: stake,
      duration: p.duration,
      duration_unit: p.duration_unit,
      label: (higher ? "HIGHER" : "LOWER") + " | $" + stake.toFixed(2) +
        " · " + p.duration + p.duration_unit + " · " + glassLabel,
      reason: (higher ? "EMA fast>slow" : "EMA fast<slow") +
        " · RSI " + r.toFixed(1) + " · ER " + er.toFixed(2),
    };
    if (p.useBarrier) {
      signal.barrier = (offset > 0 ? "+" : "") + offset.toFixed(decimals);
    }

    this._inTrade = true;
    this._inTradeSince = Date.now();
    const durMs = (parseInt(p.duration) || 5) *
      (p.duration_unit === "t" ? 2000 : p.duration_unit === "s" ? 1000 : 60000);
    this._watchdogMs = durMs;
    this._lastSignalIndex = i;
    this._cooldownLeft = Math.max(0, parseInt(p.cooldownTicks) || 0);
    this._state = { dir: higher ? "up" : "down", reason: signal.reason, stake, contract_type: signal.contract_type };
    this._markers = this._markers || [];
    this._markers.push({ di: i, side: higher ? "up" : "down" });
    if (this._markers.length > 80) this._markers.shift();

    return signal;
  },

  _nextStake(p) {
    if (!p.martingale || !this._step) return +(+p.stake).toFixed(2);
    const mult = Math.pow(p.recoveryMultiplier || 2, Math.min(this._step, p.maxRecoverySteps || 3));
    return Math.min(+((+p.stake) * mult).toFixed(2), p.maxStake || 50);
  },

  onTradeOpened(info) {
    info = info || {};
    this._inTrade = true;
    this._inTradeSince = Date.now();
    if (info.contractId != null) this._openCid = String(info.contractId);
  },

  onTradeResult(result, params) {
    result = result || {};
    const p = { ...(this.defaultParams || {}), ...(params || {}) };
    const profit = parseFloat(result.profit) || 0;
    const won = !!result.won;
    this._inTrade = false;
    this._inTradeSince = null;

    this._wins = (this._wins || 0) + (won ? 1 : 0);
    this._losses = (this._losses || 0) + (won ? 0 : 1);
    this._sessionPnl = (this._sessionPnl || 0) + profit;

    if (won) {
      this._step = 0;
      this._consecLosses = 0;
    } else {
      this._step = Math.min((this._step || 0) + 1, p.maxRecoverySteps || 3);
      this._consecLosses = (this._consecLosses || 0) + 1;
      if (this._consecLosses >= (p.maxConsecutiveLosses || 5)) this._maxLossLocked = true;
    }

    const tp = parseFloat(p.takeProfit) || 0;
    const sl = parseFloat(p.stopLoss) || 0;
    if (tp > 0 && this._sessionPnl >= tp) this._tpLocked = true;
    if (sl > 0 && this._sessionPnl <= -sl) this._slLocked = true;

    if (p.autoResume && (this._tpLocked || this._slLocked || this._maxLossLocked)) {
      setTimeout(() => {
        this._tpLocked = false;
        this._slLocked = false;
        this._maxLossLocked = false;
        this._step = 0;
        this._consecLosses = 0;
        this._sessionPnl = 0;
      }, (parseFloat(p.resumeAfterMin) || 10) * 60000);
    }
  },

  draw(ctx, values, pad, spacing, yFunc, params, startIdx) {
    const p = { ...(this.defaultParams || {}), ...(params || {}) };
    const n = values ? values.length : 0;
    const c = this._computed;

    if (p.showMarkers && this._markers && c && c.closes) {
      ctx.save();
      for (const m of this._markers) {
        const vi = m.di - startIdx;
        if (vi < 0 || vi >= n) continue;
        const close = c.closes[m.di];
        if (close == null) continue;
        const x = pad + vi * spacing + spacing / 2;
        const y = yFunc(close);
        const up = m.side === "up";
        ctx.fillStyle = up ? "rgba(0,200,81,0.92)" : "rgba(255,68,68,0.92)";
        ctx.beginPath();
        if (up) {
          ctx.moveTo(x, y - 6);
          ctx.lineTo(x - 6, y + 4);
          ctx.lineTo(x + 6, y + 4);
        } else {
          ctx.moveTo(x, y + 6);
          ctx.lineTo(x - 6, y - 4);
          ctx.lineTo(x + 6, y - 4);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    if (p.showPanel) this._drawPanel(ctx, p);
  },

  _drawPanel(ctx, p) {
    const wins = this._wins || 0, losses = this._losses || 0;
    const pnl = this._sessionPnl || 0;
    const step = this._step || 0;
    const stake = (this._state && this._state.stake) || (+p.stake || 0);
    const status = this._maxLossLocked ? "STOPPED·CONSECUTIVE LOSSES"
      : this._tpLocked ? "PAUSED·TAKE PROFIT"
        : this._slLocked ? "PAUSED·STOP LOSS"
          : this._inTrade ? "HIGHER/LOWER RUNNING" : "READY";
    const dirTag = this._state && this._state.dir
      ? (this._state.dir === "up" ? "▲ HIGHER" : "▼ LOWER") : "";
    const lines = [
      "H/L GLASS BOT" + (dirTag ? " " + dirTag : ""),
      "Trades " + (wins + losses) + " · W/L " + wins + "/" + losses,
      (pnl >= 0 ? "+" : "-") + "$" + Math.abs(pnl).toFixed(2) + " P&L",
      "Stake $" + stake.toFixed(2) + (step ? " · step " + step : ""),
      status,
    ];
    const cw = ctx.canvas ? ctx.canvas.width : 800;
    const ch = ctx.canvas ? ctx.canvas.height : 400;
    ctx.save();
    ctx.font = "bold 10px Inter, Arial, sans-serif";
    let w = 0;
    for (const l of lines) w = Math.max(w, ctx.measureText(l).width);
    w += 24;
    const h = lines.length * 15 + 14;
    const corner = p.panelCorner || "tl";
    const x = corner.indexOf("r") >= 0 ? Math.max(pad, cw - w - 8) : pad;
    const y = corner.indexOf("b") >= 0 ? ch - h - 8 : 8;
    ctx.fillStyle = "rgba(13,17,32,0.85)";
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, 8);
    else ctx.rect(x, y, w, h);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,159,10,0.5)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillStyle = "#FF9F0A";
    ctx.font = "bold 10px Inter, Arial, sans-serif";
    ctx.fillText(lines[0], x + 10, y + 8);
    ctx.font = "10px Inter, Arial, sans-serif";
    ctx.fillStyle = "#cbd5e1";
    for (let li = 1; li < lines.length - 1; li++) {
      ctx.fillText(lines[li], x + 10, y + 8 + li * 15);
    }
    ctx.font = "bold 11px Inter, Arial, sans-serif";
    ctx.fillStyle = status === "READY" ? "#22c55e"
      : status.indexOf("RUNNING") >= 0 ? "#fbbf24" : "#ef4444";
    ctx.fillText(lines[lines.length - 1], x + 10, y + 8 + (lines.length - 1) * 15);
    ctx.restore();
  },
})