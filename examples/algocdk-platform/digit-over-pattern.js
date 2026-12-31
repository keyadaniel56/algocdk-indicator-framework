({
  name: "Digit Over Pattern Bot",
  window: 1,
  color: "#4CAF50",
  version: "1.0",
  description: "Tracks 7-digit history and trades DIGITOVER 3 when 4+ of the last 7 digits are below 4 and the latest digit is above 4. Classic capped 2x martingale for loss recovery.",
  author: "AlgoCDK",

  defaultParams: {
    baseStake: 0.35,
    prediction: 3,
    duration: 5,
    expectedProfit: 3,
    martingaleMultiplier: 2,
    maxStakePct: 10,
    maxConsecutiveLosses: 3,
    showTape: true,
    showPanel: true,
  },

  paramLabels: {
    baseStake: "Base stake ($)",
    prediction: "Prediction (digit)",
    duration: "Duration (ticks)",
    expectedProfit: "Expected profit ($)",
    martingaleMultiplier: "Martingale multiplier",
    maxStakePct: "Max stake (% of balance)",
    maxConsecutiveLosses: "Stop after N losses",
    showTape: "Digit tape",
    showPanel: "Dashboard panel",
  },

  paramMeta: {
    baseStake: { min: 0.35, max: 100, step: 0.05 },
    prediction: { min: 0, max: 9, step: 1 },
    duration: { min: 1, max: 100, step: 1 },
    expectedProfit: { min: 0, max: 1000, step: 0.5 },
    martingaleMultiplier: { min: 1.1, max: 5, step: 0.1 },
    maxStakePct: { min: 1, max: 30, step: 1 },
    maxConsecutiveLosses: { min: 1, max: 20, step: 1 },
  },

  paramSections: [
    { title: "Trade setup", keys: ["baseStake", "prediction", "duration"] },
    { title: "Risk management", keys: ["expectedProfit", "martingaleMultiplier", "maxStakePct", "maxConsecutiveLosses"] },
    { title: "Display", keys: ["showTape", "showPanel"] },
  ],

  calculate: function (data, params) {
    var dp = params.decimalPlaces != null ? params.decimalPlaces : 2;
    var scale = Math.pow(10, dp);

    var allDigits = [];
    var allCounts = [];
    var hist = [null, null, null, null, null, null, null];

    for (var i = 0; i < data.length; i++) {
      var c = data[i];
      if (c && c.close != null) {
        var scaled = Math.round(c.close * scale);
        var digit = Math.abs(scaled % 10);
        allDigits.push(digit);

        hist[6] = hist[5]; hist[5] = hist[4]; hist[4] = hist[3];
        hist[3] = hist[2]; hist[2] = hist[1]; hist[1] = hist[0];
        hist[0] = digit;

        var count = 0;
        for (var j = 0; j < 7; j++) {
          if (hist[j] != null && hist[j] < 4) count++;
        }
        allCounts.push(count);
      } else {
        allDigits.push(null);
        allCounts.push(null);
      }
    }

    this._computed = {
      allData: data,
      digits: allDigits,
      counts: allCounts,
    };

    return allCounts;
  },

  getSignalAt: function (candles, index, params) {
    var p = Object.assign({}, this.defaultParams, params || {});

    if (this._tpHit) return null;
    if (this._lostAll) return null;

    if (this._signalLocked) {
      var maxMs = ((p.duration || 5) * 2000) + 10000;
      if (Date.now() - (this._signalLockedAt || 0) > maxMs) this._signalLocked = false;
      else return null;
    }

    if (!candles || index < 6) return null;

    var dp = p.decimalPlaces != null ? p.decimalPlaces : 2;
    var scale = Math.pow(10, dp);
    var last7 = [];
    for (var i = index - 6; i <= index; i++) {
      if (!candles[i] || candles[i].close == null) return null;
      var scaled = Math.round(candles[i].close * scale);
      last7.push(Math.abs(scaled % 10));
    }

    var countBelow4 = 0;
    for (var j = 0; j < 7; j++) {
      if (last7[j] < 4) countBelow4++;
    }

    var lastDigit = last7[6];

    if (countBelow4 > 3 && lastDigit > 4) {
      var stake = this._getStake(p);
      this._signalLocked = true;
      this._signalLockedAt = Date.now();
      return {
        trade: "over",
        threshold: p.prediction,
        stake: stake,
        duration: p.duration,
        label: "OVER " + p.prediction + " \u00b7 $" + stake.toFixed(2) + " \u00b7 (" + countBelow4 + "/7 below)",
      };
    }
    return null;
  },

  onTradeResult: function (result, params) {
    this._signalLocked = false;
    this._signalLockedAt = 0;

    var p = Object.assign({}, this.defaultParams, params || {});

    if (this._sessionPnl === undefined) this._sessionPnl = 0;
    if (this._martingaleStep === undefined) this._martingaleStep = 0;

    var won = result ? !!result.won : false;
    var profit = result && typeof result.profit === "number" ? result.profit : 0;
    this._sessionPnl += profit;

    if (won) {
      this._lossStreak = 0;
      this._martingaleStep = 0;
    } else {
      this._lossStreak = (this._lossStreak || 0) + 1;
      var maxStep = Math.max(1, parseInt(p.maxConsecutiveLosses) || 3);
      this._martingaleStep = Math.min(this._martingaleStep + 1, maxStep);
      if (this._lossStreak >= maxStep) {
        this._lostAll = true;
      }
    }

    if (p.expectedProfit > 0 && this._sessionPnl >= p.expectedProfit) {
      this._tpHit = true;
    }
  },

  onStart: function () {
    this._sessionPnl = 0;
    this._martingaleStep = 0;
    this._tpHit = false;
    this._signalLocked = false;
    this._signalLockedAt = 0;
    this._history = [null, null, null, null, null, null, null];
    this._balance = 0;
    this._computed = null;
    this._lossStreak = 0;
    this._lostAll = false;
  },

  _getStake: function (p) {
    var bal = (typeof this._balance === "number" && this._balance > 0) ? this._balance : 0;

    // Classic martingale: base × multiplier^step
    var base = parseFloat(p.baseStake) || 0.35;
    var mult = parseFloat(p.martingaleMultiplier) || 2;
    var step = this._martingaleStep || 0;
    var s = base * Math.pow(mult, step);
    if (!isFinite(s) || s > 1e9) s = base;

    // Hard cap: never exceed maxStakePct % of the live balance.
    // Fall back to maxStakeRatio (balance/ratio) if present, else maxStakePct.
    var cap = 0;
    if (bal > 0) {
      var pct = parseFloat(p.maxStakePct);
      if (isNaN(pct) || pct <= 0) pct = parseFloat(p.maxStakeRatio && p.maxStakeRatio > 0 ? 100 / p.maxStakeRatio : 10);
      cap = bal * (pct / 100);
      if (s > cap) s = cap;
    }

    return Math.round(s * 100) / 100;
  },

  onBalance: function (balance) {
    this._balance = balance;
  },

  _roundedPanel: function (ctx, x, y, w, h, r, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
  },

  draw: function (ctx, values, pad, spacing, yFunc, params, visibleStartIdx) {
    if (!this._computed) return;
    var c = this._computed;
    var allData = c.allData || [];
    var digits = c.digits || [];
    var counts = c.counts || [];
    var p = Object.assign({}, this.defaultParams, params || {});

    var startIdx = visibleStartIdx || 0;
    var visLen = values ? values.length : 0;

    var ix = function (globalIdx) {
      var localIdx = globalIdx - startIdx;
      return pad + localIdx * spacing + spacing / 2;
    };

    ctx.save();

    if (p.showTape !== false) {
      for (var i = startIdx; i < startIdx + visLen && i < digits.length; i++) {
        if (!allData[i] || digits[i] == null) continue;
        var d = digits[i];
        var x = ix(i);
        var y = yFunc(allData[i].low) + 14;
        var tw = Math.min(spacing - 2, 18);

        ctx.fillStyle = d > 3 ? "rgba(76,175,80,0.92)" : "rgba(244,67,54,0.92)";
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x - tw / 2, y, tw, 14, 3);
        else ctx.rect(x - tw / 2, y, tw, 14);
        ctx.fill();

        ctx.fillStyle = "#0A0E17";
        ctx.font = "bold 9px monospace";
        ctx.textAlign = "center";
        ctx.fillText(String(d), x, y + 10.5);
        ctx.textAlign = "left";
      }
    }

    if (p.showPanel !== false) {
      this._drawDashboard(ctx, digits, counts, allData, p);
    }

    ctx.restore();
  },

  _drawDashboard: function (ctx, digits, counts, allData, p) {
    var pw = 240, ph = 200;
    var px = 10, py = 10;

    ctx.save();
    ctx.globalAlpha = 0.94;
    this._roundedPanel(ctx, px, py, pw, ph, 10, "rgba(9,12,20,0.97)", "rgba(76,175,80,0.35)");
    ctx.globalAlpha = 1;

    this._roundedPanel(ctx, px, py, pw, 30, 10, "rgba(76,175,80,0.08)", null);
    ctx.fillStyle = "#0A0E17";
    ctx.fillRect(px + 1, py + 20, pw - 2, 9);

    var pulse = (Math.sin(Date.now() / 1200 * Math.PI * 2) + 1) / 2;
    ctx.fillStyle = "rgba(76,175,80," + (0.55 + pulse * 0.45) + ")";
    ctx.beginPath();
    ctx.arc(px + 14, py + 15, 3.2 + pulse * 1.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#E7ECF5";
    ctx.font = "bold 11px monospace";
    ctx.fillText("DIGIT OVER PATTERN", px + 24, py + 19);

    var y = py + 44;

    var last7 = [];
    for (var k = digits.length - 7; k < digits.length; k++) {
      last7.push(digits[k] != null ? digits[k] : "-");
    }
    var countBelow = 0;
    for (var j = 0; j < last7.length; j++) {
      if (typeof last7[j] === "number" && last7[j] < 4) countBelow++;
    }
    var lastDigit = last7[last7.length - 1];
    var signalActive = countBelow > 3 && typeof lastDigit === "number" && lastDigit > 4;

    ctx.fillStyle = "#E7ECF5";
    ctx.font = "bold 10px monospace";
    ctx.fillText("Last 7 digits:", px + 12, y);
    y += 18;

    for (var i = 0; i < last7.length; i++) {
      var dx = px + 12 + i * 30;
      var dv = last7[i];
      var isBelow = typeof dv === "number" && dv < 4;
      ctx.fillStyle = isBelow ? "rgba(76,175,80,0.9)" : "rgba(244,67,54,0.9)";
      ctx.fillRect(dx, y - 12, 24, 18);
      ctx.fillStyle = "#0A0E17";
      ctx.font = "bold 11px monospace";
      ctx.textAlign = "center";
      ctx.fillText(String(dv), dx + 12, y + 1);
      ctx.textAlign = "left";
    }
    y += 26;

    ctx.fillStyle = "rgba(160,180,200,0.85)";
    ctx.font = "9px monospace";
    ctx.fillText("Below 4: " + countBelow + " / 7", px + 12, y);
    y += 16;

    if (this._lostAll) {
      ctx.fillStyle = "rgba(244,67,54,1)";
      ctx.font = "bold 10px monospace";
      ctx.fillText("\u26a0 STOPPED: " + (this._lossStreak || 0) + " losses", px + 12, y);
    } else if (signalActive) {
      ctx.fillStyle = "rgba(76,175,80,1)";
      ctx.font = "bold 10px monospace";
      ctx.fillText("\u25b6 SIGNAL: OVER " + p.prediction, px + 12, y);
    } else {
      ctx.fillStyle = "rgba(244,67,54,0.8)";
      ctx.font = "bold 10px monospace";
      ctx.fillText("\u25a0 WAIT", px + 12, y);
    }
    y += 20;

    ctx.fillStyle = "#E7ECF5";
    ctx.font = "9px monospace";
    var pnl = this._sessionPnl || 0;
    ctx.fillText("Profit: $" + pnl.toFixed(2), px + 12, y);
    y += 14;

    var stake = this._getStake(p);
    ctx.fillText("Stake: $" + stake.toFixed(2) + " (MG×" + (this._martingaleStep || 0) + ")", px + 12, y);
    y += 14;

    ctx.fillStyle = "rgba(124,138,163,0.85)";
    ctx.font = "7.5px monospace";
    ctx.fillText("Losses: " + (this._lossStreak || 0) + "/" + (p.maxConsecutiveLosses || 3) + " (restart to resume)", px + 12, y);

    ctx.restore();
  },
})