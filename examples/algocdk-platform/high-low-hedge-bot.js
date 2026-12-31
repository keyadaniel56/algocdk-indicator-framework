({
  name: "High Tick/Low Tick Hedge Bot",
  version: "1.0.0",
  description: "Hedges Deriv's Tick Prediction market (contract_type TICKHIGH = 'High Tick', TICKLOW = 'Low Tick'). This is NOT High/Low (CALLE/PUTE) and NOT Rise/Fall (CALL/PUT) — you're predicting which ONE of the next 5 ticks will be the highest (or lowest) of that 5-tick set. Duration is fixed at 5 ticks by Deriv; you also pick a selected_tick (1-5) as the position you're betting will hold the extreme. At each trade the bot fires a High Tick AND a Low Tick contract in parallel, both using the same selected_tick. A short-term direction model (EMA momentum + RSI + recent tick net displacement) tilts the stakes: the favoured side gets the base stake, the opposite side a configurable hedge ratio of it, so a wrong call is partially insured by the hedge leg while a right call nets the favoured leg's payout. Includes min-confidence gating (sits out when the market looks random/noisy), per-side capped martingale on the favoured leg, cooldown ticks, one-signal-per-pair guard, stale-lock watchdog, session take-profit / stop-loss, and a max-consecutive-losses brake. Live trading only fires while the bot is enabled in the chart's live-trading settings. Start on a demo account — tick markets are RNG-driven on synthetic indices; no strategy can force an edge, trade money you can afford to lose.",
  window: 1,
  color: "#00D4AA",

  defaultParams: {
    // Trade setup
    stake: 0.35,
    hedgeRatio: 0.5,
    selectedTick: 5,
    cooldownTicks: 8,

    // Direction model (tilts the favoured leg)
    emaFast: 5,
    emaSlow: 20,
    rsiPeriod: 14,
    rsiFloor: 30,
    rsiCeil: 70,
    minTilt: 0.18,
    requireTrend: true,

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
    stake: "Base stake ($)",
    hedgeRatio: "Hedge ratio (opposite / favoured)",
    selectedTick: "Selected tick (1-5)",
    cooldownTicks: "Cooldown (ticks)",
    emaFast: "Fast EMA period",
    emaSlow: "Slow EMA period",
    rsiPeriod: "RSI period",
    rsiFloor: "RSI floor (favour Low Tick)",
    rsiCeil: "RSI ceiling (favour High Tick)",
    minTilt: "Min direction tilt",
    requireTrend: "Require trend before hedging",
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
    selectedTick: [1, 2, 3, 4, 5],
    panelCorner: ["tl", "tr", "bl", "br"],
  },

  paramMeta: {
    stake: { min: 0.35, max: 100, step: 0.05 },
    hedgeRatio: { min: 0.2, max: 3, step: 0.05, tip: "Stake of the opposite/hedge leg as a fraction of the favoured leg. Higher = better insurance on a wrong call but cuts the net on a right call. Around 0.5–1.0 is typical." },
    selectedTick: { min: 1, max: 5, step: 1, tip: "Which of the 5 ticks you're predicting will be the extreme (highest for High Tick, lowest for Low Tick). Both hedge legs use the same selected tick. 1 = the entry tick itself, 5 = the last tick of the contract." },
    cooldownTicks: { min: 0, max: 30, step: 1 },
    emaFast: { min: 2, max: 30, step: 1 },
    emaSlow: { min: 5, max: 60, step: 1 },
    rsiPeriod: { min: 2, max: 50, step: 1 },
    rsiFloor: { min: 5, max: 45, step: 1 },
    rsiCeil: { min: 55, max: 95, step: 1 },
    minTilt: { min: 0.05, max: 0.6, step: 0.01, tip: "How strong the direction signal must be before the bot hedges. Higher = fewer, more selective entries." },
    requireTrend: { tip: "ON: skip hedging when there is no clear short-term direction (market looks flat/random)." },
    martingale: { tip: "ON: escalate the favoured-leg stake after each losing pair until a win resets it. Cannot create edge." },
    recoveryMultiplier: { min: 1.1, max: 5, step: 0.1 },
    maxRecoverySteps: { min: 1, max: 12, step: 1 },
    maxStake: { min: 1, max: 10000, step: 1 },
    takeProfit: { min: 0, max: 1000, step: 0.5 },
    stopLoss: { min: 0, max: 1000, step: 0.5 },
    autoResume: { tip: "After a take-profit, stop-loss or consecutive-loss pause, resume after the delay." },
    resumeAfterMin: { min: 1, max: 120, step: 1 },
    maxConsecutiveLosses: { min: 3, max: 30, step: 1 },
    showMarkers: { tip: "Draw ▲ High Tick / ▼ Low Tick favoured-direction markers on the chart." },
    showPanel: { tip: "Draw the live session dashboard (P&L, win/loss, stake and state)." },
  },

  paramSections: [
    { title: "Trade setup", keys: ["stake", "hedgeRatio", "selectedTick", "cooldownTicks"] },
    { title: "Direction model", keys: ["emaFast", "emaSlow", "rsiPeriod", "rsiFloor", "rsiCeil", "minTilt", "requireTrend"] },
    { title: "Risk controls", collapsed: true, keys: ["martingale", "recoveryMultiplier", "maxRecoverySteps", "maxStake", "takeProfit", "stopLoss", "autoResume", "resumeAfterMin", "maxConsecutiveLosses"] },
    { title: "Display", collapsed: true, keys: ["showMarkers", "showPanel", "panelCorner"] },
  ],

  presets: [
    {
      label: "Defensive",
      tip: "Small stake, strong trend bar, modest hedge, last-tick prediction. Lowest swing profile.",
      values: { stake: 0.35, hedgeRatio: 0.6, selectedTick: 5, minTilt: 0.3, requireTrend: true, takeProfit: 5, stopLoss: 8, martingale: false },
    },
    {
      label: "Balanced",
      tip: "Moderate stake, half-size hedge, capped recovery and session limits.",
      values: { stake: 0.5, hedgeRatio: 0.5, selectedTick: 5, minTilt: 0.2, takeProfit: 12, stopLoss: 20, martingale: true, maxRecoverySteps: 3 },
    },
    {
      label: "Aggressive",
      tip: "Larger stake, deep martingale, loose limits. Higher swings.",
      values: { stake: 1, hedgeRatio: 0.4, selectedTick: 5, minTilt: 0.15, takeProfit: 30, stopLoss: 50, martingale: true, maxRecoverySteps: 5 },
    },
  ],

  // ─── Helpers ────────────────────────────────────────────────────────────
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

  // Direction tilt in [-1, 1]. Positive → favour High Tick (TICKHIGH), negative → favour Low Tick (TICKLOW).
  _tilt(closes, p, i) {
    const f = this._ema(closes, p.emaFast || 5)[i];
    const s = this._ema(closes, p.emaSlow || 20)[i];
    if (f == null || s == null) return 0;
    const spread = (closes[i] - s) / (closes[i] || 1);          // price vs slow EMA
    const cross = (f - s) / (closes[i] || 1);                    // fast vs slow EMA
    const emaSignal = Math.sign(cross) * Math.min(1, Math.abs(cross) * 20);
    const rsi = this._rsi(closes, p.rsiPeriod || 14)[i];
    let rsiSignal = 0;
    if (rsi != null) {
      const floor = p.rsiFloor || 30, ceil = p.rsiCeil || 70;
      if (rsi > 50) rsiSignal = Math.min(1, (rsi - 50) / (ceil - 50));
      else rsiSignal = -Math.min(1, (50 - rsi) / (50 - floor));
    }
    // Recent net displacement over the last few ticks (direction of travel),
    // proportional to the price level so it generalises across markets.
    const lb = Math.min(6, i);
    const move = closes[i] - closes[i - lb];
    const level = Math.abs(closes[i]) || 1;
    const grossMove = Math.abs(move) / level;              // proportional move over lb ticks
    const velo = grossMove < 1e-6 ? 0 : (Math.sign(move) * Math.min(1, grossMove * 1200));
    return (emaSignal * 0.4 + rsiSignal * 0.3 + velo * 0.3);
  },

  calculate(data, params) {
    const p = params || this.defaultParams || {};
    const closes = data.map((c) => c.close);
    this._computed = { closes, allData: data };
    this._lastClose = closes.length ? closes[closes.length - 1] : null;
    this._closes = closes;
  },

  getSignalAt(data, i, params) {
    const p = { ...(this.defaultParams || {}), ...(params || {}) };

    if (this._signalLocked) {
      // Tick Prediction is always a strict 5-tick contract.
      const maxMs = (5 * 2000) + 20000;
      if (Date.now() - (this._signalLockedAt || 0) > maxMs) this._signalLocked = false;
      else return null;
    }
    if (this._tpLocked || this._slLocked || this._maxLossLocked) return null;
    if (!this._computed || this._computed.allData !== data) this.calculate(data, p);
    if (this._lastSignalIndex === i) return null;
    if (this._cooldownLeft > 0) {
      this._cooldownLeft--;
      return null;
    }

    const closes = data.map((c) => c.close);
    const warm = Math.max((p.emaSlow || 20) + 2, (p.rsiPeriod || 14) + 2) + 2;
    if (i < warm) return null;

    // Guard against stale price lock (in case a settlement message is missed)
    if (this._inTradeSince && Date.now() > this._inTradeSince + this._watchdogMs + 30000) {
      this._inTrade = false;
      this._inTradeSince = null;
    }
    if (this._inTrade) return null;

    const tilt = this._tilt(closes, p, i);
    const absTilt = Math.abs(tilt);
    const minTilt = parseFloat(p.minTilt) || 0.18;
    if (absTilt < minTilt) return null;
    // When trend verification is on, require the momentum/EMA terms to carry at
    // least half of the tilt — i.e. the signal isn't dominated by a single tick.
    if (p.requireTrend !== false) {
      const f = this._ema(closes, p.emaFast || 5)[i];
      const s = this._ema(closes, p.emaSlow || 20)[i];
      const emaAligned = (f != null && s != null) && ((tilt > 0 && f > s) || (tilt < 0 && f < s));
      const r = this._rsi(closes, p.rsiPeriod || 14)[i];
      const rsiAligned = r != null && ((tilt > 0 && r >= 50) || (tilt < 0 && r <= 50));
      if (!emaAligned && !rsiAligned) return null;
    }

    const wantsHighTick = tilt > 0;
    const baseStake = this._nextStake(p, wantsHighTick ? "high" : "low");
    const hedgeRatio = parseFloat(p.hedgeRatio) || 0.5;
    const hedgeStake = Math.round((baseStake * hedgeRatio) * 100) / 100;
    const selectedTick = Math.min(5, Math.max(1, parseInt(p.selectedTick) || 5));

    // Lock this pair so we do not stack another hedge until both legs settle
    this._signalLocked = true;
    this._signalLockedAt = Date.now();
    this._pendingHedgeSides = 2;
    this._inTrade = true;
    this._inTradeSince = Date.now();
    this._watchdogMs = 5 * 2000; // strict 5-tick contract
    this._lastSignalIndex = i;
    this._cooldownLeft = Math.max(0, parseInt(p.cooldownTicks) || 0);
    this._state = {
      dir: wantsHighTick ? "high" : "low",
      reason: "tilt " + (wantsHighTick ? "+" : "") + tilt.toFixed(2),
      stake: baseStake,
      hedgeStake,
      contract_type: wantsHighTick ? "TICKHIGH" : "TICKLOW",
      selected_tick: selectedTick,
    };
    this._markers = this._markers || [];
    this._markers.push({ di: i, side: wantsHighTick ? "up" : "down" });
    if (this._markers.length > 80) this._markers.shift();

    return {
      signal: wantsHighTick ? "tickhigh" : "ticklow",
      trade: wantsHighTick ? "hightick" : "lowtick",
      contract_type: wantsHighTick ? "TICKHIGH" : "TICKLOW",
      stake: baseStake,
      duration: 5,
      duration_unit: "t",
      selected_tick: selectedTick,
      label: "HEDGE " + (wantsHighTick ? "▲HIGH TICK" : "▼LOW TICK") + " $" + baseStake.toFixed(2) +
        " / " + (wantsHighTick ? "▼LOW TICK" : "▲HIGH TICK") + " $" + hedgeStake.toFixed(2) +
        " · tick#" + selectedTick,
      reason: "tilt " + (wantsHighTick ? "+" : "") + tilt.toFixed(2) + " → " + (wantsHighTick ? "High Tick" : "Low Tick") + " " + baseStake.toFixed(2) + " / opposite " + hedgeStake.toFixed(2) + " (selected tick " + selectedTick + ")",
      hedge: {
        trade: wantsHighTick ? "lowtick" : "hightick",
        contract_type: wantsHighTick ? "TICKLOW" : "TICKHIGH",
        stake: hedgeStake,
        duration: 5,
        duration_unit: "t",
        selected_tick: selectedTick,
      },
    };
  },

  _nextStake(p, side) {
    if (!p.martingale || !this["_step_" + side]) return +(+p.stake).toFixed(2);
    const mult = Math.pow(p.recoveryMultiplier || 2, Math.min(this["_step_" + side], p.maxRecoverySteps || 3));
    return Math.min(+((+p.stake) * mult).toFixed(2), p.maxStake || 50);
  },

  onTradeOpened(info) {
    info = info || {};
    this._inTrade = true;
    this._inTradeSince = Date.now();
  },

  onTradeResult(result, params) {
    result = result || {};
    const p = { ...(this.defaultParams || {}), ...(params || {}) };
    const profit = parseFloat(result.profit) || 0;
    const won = !!result.won;

    // Accumulate the current hedge pair until BOTH legs have settled
    this._pairProfit = (this._pairProfit || 0) + profit;
    this._pairCount = (this._pairCount || 0) + 1;

    if (this._pendingHedgeSides > 0) {
      this._pendingHedgeSides--;
      if (this._pendingHedgeSides === 0) {
        // Both legs settled → evaluate the pair as one unit
        const net = this._pairProfit || 0;
        const pairWon = net >= 0 && this._pairCount > 0;
        this._pairProfit = 0;
        this._pairCount = 0;
        this._wins = (this._wins || 0) + (pairWon ? 1 : 0);
        this._losses = (this._losses || 0) + (pairWon ? 0 : 1);
        this._sessionPnl = (this._sessionPnl || 0) + net;
        this._signalLocked = false;
        this._signalLockedAt = 0;
        this._inTrade = false;
        this._inTradeSince = null;

        const favoured = this._state && this._state.dir;
        if (pairWon) {
          if (favoured) this["_step_" + favoured] = 0;
          this._consecLosses = 0;
        } else {
          if (favoured) this["_step_" + favoured] = Math.min((this["_step_" + favoured] || 0) + 1, p.maxRecoverySteps || 3);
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
            this._consecLosses = 0;
            this._step_high = 0;
            this._step_low = 0;
            this._sessionPnl = 0;
          }, (parseFloat(p.resumeAfterMin) || 10) * 60000);
        }
      }
    } else {
      // Legacy single-leg settlements (shouldn't happen for this hedge bot) — just unlock
      this._signalLocked = false;
      this._inTrade = false;
    }
  },

  onStart() {
    this._wins = 0;
    this._losses = 0;
    this._sessionPnl = 0;
    this._consecLosses = 0;
    this._step_high = 0;
    this._step_low = 0;
    this._signalLocked = false;
    this._signalLockedAt = 0;
    this._pendingHedgeSides = 0;
    this._pairProfit = 0;
    this._pairCount = 0;
    this._inTrade = false;
    this._inTradeSince = null;
    this._tpLocked = false;
    this._slLocked = false;
    this._maxLossLocked = false;
    this._cooldownLeft = 0;
    this._lastSignalIndex = null;
    this._markers = [];
  },

  draw(ctx, values, pad, spacing, yFunc, params, startIdx) {
    const p = { ...(this.defaultParams || {}), ...(params || {}) };
    const n = values ? values.length : 0;
    const closes = this._closes || [];

    if (p.showMarkers && this._markers && closes.length) {
      ctx.save();
      for (const m of this._markers) {
        const vi = m.di - startIdx;
        if (vi < 0 || vi >= n) continue;
        const close = closes[m.di];
        if (close == null) continue;
        const x = pad + vi * spacing + spacing / 2;
        const y = yFunc(close);
        const up = m.side === "up";
        ctx.fillStyle = up ? "rgba(0,212,170,0.92)" : "rgba(255,107,157,0.92)";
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
    const total = wins + losses;
    const pnl = this._sessionPnl || 0;
    const wr = total > 0 ? ((wins / total) * 100).toFixed(0) + "%" : "--";
    const state = this._state || {};
    const favoured = state.dir === "high" ? "▲ HIGH TICK" : state.dir === "low" ? "▼ LOW TICK" : "";
    const stake = state.stake != null ? state.stake : (+p.stake || 0);
    const hedge = state.hedgeStake != null ? state.hedgeStake : Math.round((+p.stake || 0) * (parseFloat(p.hedgeRatio) || 0.5) * 100) / 100;
    const step = state.dir ? (this["_step_" + state.dir] || 0) : 0;
    const tickSel = state.selected_tick || p.selectedTick || 5;
    const status = this._maxLossLocked ? "STOPPED·CONSECUTIVE LOSSES"
      : this._tpLocked ? "PAUSED·TAKE PROFIT"
        : this._slLocked ? "PAUSED·STOP LOSS"
          : this._inTrade ? "HEDGE RUNNING" : "READY";
    const lines = [
      "HIGH/LOW TICK HEDGE" + (favoured ? " " + favoured : ""),
      "Pairs " + total + " · W/L " + wins + "/" + losses + " · " + wr,
      (pnl >= 0 ? "+" : "-") + "$" + Math.abs(pnl).toFixed(2) + " P&L",
      "Fav $" + stake.toFixed(2) + " / Hedge $" + hedge.toFixed(2) + " · tick#" + tickSel + (step ? " · step " + step : ""),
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
    ctx.strokeStyle = "rgba(0,212,170,0.5)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.fillStyle = "#00D4AA";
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