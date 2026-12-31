(function () {
  var U = {
    clamp: function (v, a, b) { return Math.max(a, Math.min(b, v)); },
    ema: function (values, period) {
      var out = new Array(values.length).fill(null);
      var k = 2 / (period + 1);
      var prev = null;
      for (var i = 0; i < values.length; i++) {
        var v = values[i];
        if (v == null || !isFinite(v)) { out[i] = prev; continue; }
        prev = prev == null ? v : (v * k + prev * (1 - k));
        out[i] = prev;
      }
      return out;
    },
    sma: function (values, period) {
      var out = new Array(values.length).fill(null);
      var sum = 0, cnt = 0;
      for (var i = 0; i < values.length; i++) {
        var v = values[i];
        if (v == null || !isFinite(v)) { out[i] = i >= period - 1 && cnt ? sum / cnt : null; continue; }
        sum += v; cnt++;
        if (i >= period) {
          var old = values[i - period];
          if (old != null && isFinite(old)) { sum -= old; cnt--; }
        }
        if (i >= period - 1 && cnt > 0) out[i] = sum / Math.min(cnt, period);
      }
      return out;
    },
    atr: function (data, period) {
      var out = new Array(data.length).fill(null);
      if (!data.length) return out;
      var trs = [];
      var prevClose = data[0].close;
      for (var i = 0; i < data.length; i++) {
        var c = data[i];
        var tr = i === 0 ? (c.high - c.low) : Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
        trs.push(tr);
        prevClose = c.close;
      }
      var atr = 0;
      for (var j = 0; j < trs.length; j++) {
        if (j < period) {
          atr += trs[j];
          if (j === period - 1) { atr /= period; out[j] = atr; }
        } else {
          atr = (atr * (period - 1) + trs[j]) / period;
          out[j] = atr;
        }
      }
      return out;
    }
  };

  function computeTIB(data, p) {
    var n = data.length;
    var signed = new Array(n).fill(0);
    var closes = new Array(n).fill(null);
    for (var i = 0; i < n; i++) closes[i] = data[i].close;
    for (var k = 1; k < n; k++) {
      var d = closes[k] - closes[k - 1];
      signed[k] = d > 0 ? 1 : (d < 0 ? -1 : 0);
    }

    var bars = [];
    var cur = null;
    var expectedTicks = Math.max(5, p.expectedTicks || 10);
    var expectedImb = Math.max(1, p.initialImbalance || 3);
    var alpha = U.clamp(p.adaptation || 0.15, 0.01, 0.5);
    var imbThresholdMult = Math.max(0.5, p.imbalanceMultiplier || 1.0);

    function newBar(startIdx) {
      return {
        start: startIdx,
        end: startIdx,
        open: closes[startIdx],
        high: data[startIdx].high,
        low: data[startIdx].low,
        close: closes[startIdx],
        tickCount: 1,
        imbalance: signed[startIdx],
        buyTicks: signed[startIdx] > 0 ? 1 : 0,
        sellTicks: signed[startIdx] < 0 ? 1 : 0,
        direction: signed[startIdx] >= 0 ? 1 : -1,
        closed: false
      };
    }

    for (var i = 1; i < n; i++) {
      if (!cur) {
        cur = newBar(i - 1);
      }
      var b = signed[i];
      cur.end = i;
      cur.close = closes[i];
      cur.high = Math.max(cur.high, data[i].high);
      cur.low = Math.min(cur.low, data[i].low);
      cur.tickCount++;
      cur.imbalance += b;
      if (b > 0) cur.buyTicks++;
      if (b < 0) cur.sellTicks++;

      var pBuy = cur.tickCount > 0 ? cur.buyTicks / cur.tickCount : 0.5;
      var pSell = cur.tickCount > 0 ? cur.sellTicks / cur.tickCount : 0.5;
      var imbalanceEdge = Math.abs(pBuy - pSell);
      var dynamicExpectedImb = Math.max(1, expectedTicks * Math.max(0.05, imbalanceEdge));
      var threshold = Math.max(1, dynamicExpectedImb * imbThresholdMult, expectedImb * imbThresholdMult);
      var reached = Math.abs(cur.imbalance) >= threshold && cur.tickCount >= Math.max(2, Math.floor(expectedTicks * 0.4));

      if (reached) {
        cur.closed = true;
        cur.direction = cur.imbalance >= 0 ? 1 : -1;
        cur.closePrice = closes[i];
        bars.push(cur);
        expectedTicks = expectedTicks * (1 - alpha) + cur.tickCount * alpha;
        expectedImb = expectedImb * (1 - alpha) + Math.abs(cur.imbalance) * alpha;
        cur = newBar(i);
      }
    }
    if (cur) {
      cur.closed = false;
      cur.direction = cur.imbalance >= 0 ? 1 : (cur.imbalance < 0 ? -1 : 0);
      bars.push(cur);
    }

    var barByIndex = new Array(n).fill(null);
    for (var bi = 0; bi < bars.length; bi++) {
      for (var j = bars[bi].start; j <= bars[bi].end && j < n; j++) barByIndex[j] = bi;
    }
    return { bars: bars, barByIndex: barByIndex, signed: signed, closes: closes };
  }

  return {
    name: "Tick Imbalance Bars Strategy",
    description: "Forms tick imbalance bars from price ticks/candle closes and trades Rise/Fall when imbalance bars align with momentum and EMA filter.",
    window: 1,
    color: "#00d4ff",
    defaultParams: {
      expectedTicks: 10,
      initialImbalance: 3,
      imbalanceMultiplier: 1.0,
      adaptation: 0.15,
      emaPeriod: 21,
      minBarsForSignal: 2,
      confirmWithEma: true,
      stake: 1,
      duration: 5,
      duration_unit: "t"
    },
    paramLabels: {
      expectedTicks: "Expected ticks/bar",
      initialImbalance: "Initial imbalance threshold",
      imbalanceMultiplier: "Imbalance threshold multiplier",
      adaptation: "Adaptive smoothing (0-1)",
      emaPeriod: "EMA filter period",
      minBarsForSignal: "Consecutive bars for signal",
      confirmWithEma: "Confirm with EMA trend",
      stake: "Stake ($)",
      duration: "Duration",
      duration_unit: "Duration unit (t/s/m/h/d)"
    },
    paramMeta: {
      expectedTicks: { min: 3, max: 100, step: 1 },
      initialImbalance: { min: 1, max: 50, step: 0.5 },
      imbalanceMultiplier: { min: 0.5, max: 5, step: 0.1 },
      adaptation: { min: 0.01, max: 0.5, step: 0.01 },
      emaPeriod: { min: 5, max: 200, step: 1 },
      minBarsForSignal: { min: 1, max: 5, step: 1 },
      stake: { min: 0.35, max: 1000, step: 0.01 },
      duration: { min: 1, max: 3600, step: 1 }
    },
    inputOptions: {
      confirmWithEma: [true, false],
      duration_unit: ["t", "s", "m", "h", "d"]
    },

    _state: null,
    _lastKey: null,

    calculate: function (data, params) {
      var p = Object.assign({}, this.defaultParams, params || {});
      var last = data && data.length ? data[data.length - 1] : null;
      var key = (data ? data.length : 0) + ":" + (last ? last.time : 0) + ":" + (last ? last.close : 0) + ":" + JSON.stringify(p);
      if (this._lastKey !== key) {
        var tib = computeTIB(data || [], p);
        var ema = U.ema(tib.closes, Math.max(2, p.emaPeriod | 0));
        this._state = { tib: tib, ema: ema, params: p };
        this._lastKey = key;
      }
      return (data || []).map(function (c) { return c.close; });
    },

    getSignalAt: function (candles, index, params) {
      var data = candles || [];
      if (!data.length) return null;
      this.calculate(data, params);
      var st = this._state;
      if (!st || !st.tib || !st.tib.bars.length) return null;
      var p = st.params;
      var i = typeof index === "number" ? index : data.length - 1;
      if (i < 2) return null;

      var bi = st.tib.barByIndex[i];
      if (bi == null) return null;
      var bar = st.tib.bars[bi];
      if (!bar) return null;

      // Signal on closed imbalance bars; allow latest closed bar at/just before index.
      var signalBar = bar.closed ? bar : (bi > 0 ? st.tib.bars[bi - 1] : null);
      if (!signalBar || !signalBar.closed) return null;
      if (i !== signalBar.end && i !== data.length - 1) return null;

      var need = Math.max(1, p.minBarsForSignal | 0);
      var dir = signalBar.direction;
      if (dir === 0) return null;
      var count = 0;
      for (var j = st.tib.bars.indexOf(signalBar); j >= 0 && count < need; j--) {
        var bj = st.tib.bars[j];
        if (!bj.closed) continue;
        if (bj.direction === dir) count++;
        else break;
      }
      if (count < need) return null;

      var close = data[i].close;
      var ema = st.ema[i];
      if (p.confirmWithEma && ema != null && isFinite(ema)) {
        if (dir > 0 && close < ema) return null;
        if (dir < 0 && close > ema) return null;
      }

      var stake = parseFloat(p.stake);
      if (!isFinite(stake) || stake <= 0) stake = 1;
      var duration = parseInt(p.duration, 10);
      if (!isFinite(duration) || duration <= 0) duration = 5;
      var unit = String(p.duration_unit || "t").toLowerCase();

      return {
        signal: dir > 0 ? "buy" : "sell",
        contract_type: dir > 0 ? "CALL" : "PUT",
        stake: stake,
        duration: duration,
        duration_unit: unit,
        label: "TIB " + (dir > 0 ? "RISE" : "FALL") + " (" + count + " bars)"
      };
    },

    draw: function (ctx, values, pad, spacing, yFunc, params, visibleStartIdx) {
      var st = this._state;
      if (!st || !st.tib) return;
      var bars = st.tib.bars || [];
      var start = visibleStartIdx || 0;
      var end = Math.min(values.length, start + Math.ceil((ctx.canvas.width - pad * 2) / Math.max(1, spacing)) + 2);

      ctx.save();
      // EMA filter line
      ctx.beginPath();
      ctx.strokeStyle = "rgba(255, 214, 10, 0.9)";
      ctx.lineWidth = 1.5;
      var started = false;
      for (var i = start; i < end; i++) {
        var v = st.ema[i];
        if (v == null || !isFinite(v)) continue;
        var x = pad + (i - start) * spacing + spacing / 2;
        var y = yFunc(v);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      if (started) ctx.stroke();

      // Imbalance bar boundaries and direction markers
      for (var b = 0; b < bars.length; b++) {
        var bar = bars[b];
        if (bar.end < start || bar.start > end) continue;
        var xEnd = pad + (bar.end - start) * spacing + spacing / 2;
        var xStart = pad + (bar.start - start) * spacing + spacing / 2;
        var color = bar.direction > 0 ? "rgba(0, 200, 81, 0.18)" : (bar.direction < 0 ? "rgba(255, 68, 68, 0.18)" : "rgba(148,163,184,0.12)");
        var stroke = bar.direction > 0 ? "rgba(0,200,81,0.65)" : (bar.direction < 0 ? "rgba(255,68,68,0.65)" : "rgba(148,163,184,0.45)");

        // shade bar region
        var left = Math.max(pad, xStart - spacing / 2);
        var right = Math.min(ctx.canvas.width - pad, xEnd + spacing / 2);
        ctx.fillStyle = color;
        ctx.fillRect(left, pad, Math.max(1, right - left), ctx.canvas.height - pad * 2);

        // boundary line at close of completed imbalance bar
        if (bar.closed) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(xEnd + spacing / 2, pad);
          ctx.lineTo(xEnd + spacing / 2, ctx.canvas.height - pad);
          ctx.stroke();

          // imbalance label
          ctx.fillStyle = stroke;
          ctx.font = "10px Inter, Arial, sans-serif";
          ctx.textAlign = "center";
          var labelY = bar.direction > 0 ? pad + 14 : ctx.canvas.height - pad - 8;
          ctx.fillText((bar.direction > 0 ? "▲" : "▼") + Math.abs(bar.imbalance), xEnd, labelY);
        }
      }

      // HUD
      var lastBar = bars[bars.length - 1];
      if (lastBar) {
        var hud = "TIB " + (lastBar.closed ? "closed" : "forming") +
          " | imb " + lastBar.imbalance +
          " | ticks " + lastBar.tickCount +
          " | bars " + bars.filter(function (x) { return x.closed; }).length;
        ctx.fillStyle = "rgba(10,14,26,0.7)";
        ctx.fillRect(pad + 8, pad + 8, ctx.measureText(hud).width + 14, 22);
        ctx.strokeStyle = "rgba(0,212,255,0.6)";
        ctx.strokeRect(pad + 8, pad + 8, ctx.measureText(hud).width + 14, 22);
        ctx.fillStyle = "#dbeafe";
        ctx.font = "11px Inter, Arial, sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(hud, pad + 15, pad + 23);
      }
      ctx.restore();
    }
  };
})();
