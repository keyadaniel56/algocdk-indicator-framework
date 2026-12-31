(function(){
  'use strict';

  var ROOT;
  var indicator = ({
    name: "ALGocdk Aether-MIE Quantum Intelligence (Rise/Reset)",
    description: "Modern fusion of ALGocdk Market Intelligence Engine + Aether Quantum Market Intelligence. Trades Rise/Fall, Reset Call, and Reset Put with structure, liquidity, momentum, volatility, regime, MTF, pattern, and SMC confluence.",
    window: 1,
    color: "#00e5ff",
    hasWindow2: true,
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
    showZones: false,
    showLiquidity: true,
    showFVG: false,
    showEMAs: true,
    showSignals: true,
    showDashboard: true,
    showBacktest: true,
    showExplanations: true,
    showDuration: true,
    // Aether visuals
    showCandlestickPatterns: true,
    showChartPatterns: true,
    showSRZones: true,
    showSMC: true,
    showTrendLines: true,
    showBehaviorPanel: true,
    showMarketStructure: true,
    showDirectionPane: true,
    sensitivity: 2,
    confirmCandles: 2,
    lookback: 80,
    volumeMALength: 20,
    // Contract selection (Rise/Fall/Reset only)
    contractPreference: "auto", // auto | rise_fall | reset_call | reset_put
    allowRiseFall: true,
    allowResetCall: true,
    allowResetPut: true,
    payoutAssumption: 0.85,
    // Duration model (heuristic, not guaranteed)
    durationMode: "both", // candles | time | both
    minDurationBars: 1,
    maxDurationBars: 5,
    // Quality / risk gates
    minConfidence: 45,
    minBacktestWinRate: 0,
    requireMTFAligned: false,
    onlyBestSetup: false,
    oneSignalAtATime: true,
    maxSignalsPerSession: 50,
    sessionStartHourUTC: 0,
    sessionEndHourUTC: 23,
    cooldownAfterLossBars: 0,
    blockNewsWindow: false,
    enableAlerts: false,
    alertSound: false,
    showTradeOverlay: true,
    showPerfPanel: true,
    // Reset visuals
    showResetZones: true,
    // Dashboard/backtest
    dashboardWidth: 340,
    backtestLookback: 500,
  },

  _last: null,
  _state: { confirmed: {}, lastSignalIdx: -999, confirmedSignals: {} },

  // ────────────────────────────────────────────────────────────────────────────
  // Internal namespace
  // ────────────────────────────────────────────────────────────────────────────

  AETHER: ({
  name: "AETHER — Quantum Market Intelligence",
  window: 1,
  color: "#00f5ff",
  defaultParams: {
    sensitivity: 2,
    confirmCandles: 2,
    lookback: 80,
    showCandlestickPatterns: true,
    showChartPatterns: true,
    showSRZones: true,
    showSMC: true,
    showTrendLines: true,
    showBehaviorPanel: true,
    showMarketStructure: true,
    rsiPeriod: 14,
    atrPeriod: 14,
    volumeMALength: 20,
  },

  _utils: {
    avg(arr) { return arr.reduce((a, b) => a + b, 0) / arr.length; },
    min(arr) { return Math.min(...arr); },
    max(arr) { return Math.max(...arr); },
    body(c) { return Math.abs(c.close - c.open); },
    range(c) { return c.high - c.low; },
    upperWick(c) { return c.high - Math.max(c.open, c.close); },
    lowerWick(c) { return Math.min(c.open, c.close) - c.low; },
    isBullish(c) { return c.close > c.open; },
    isBearish(c) { return c.close < c.open; },
    isDoji(c, thresh = 0.12) {
      return this.range(c) > 0 && this.body(c) / this.range(c) < thresh;
    },
    pivotHighs(data, left = 5, right = 5) {
      const pivots = [];
      for (let i = left; i < data.length - right; i++) {
        let ok = true;
        for (let j = i - left; j <= i + right; j++) {
          if (j !== i && data[j].high >= data[i].high) { ok = false; break; }
        }
        if (ok) pivots.push({ idx: i, price: data[i].high });
      }
      return pivots;
    },
    pivotLows(data, left = 5, right = 5) {
      const pivots = [];
      for (let i = left; i < data.length - right; i++) {
        let ok = true;
        for (let j = i - left; j <= i + right; j++) {
          if (j !== i && data[j].low <= data[i].low) { ok = false; break; }
        }
        if (ok) pivots.push({ idx: i, price: data[i].low });
      }
      return pivots;
    },
    similar(a, b, tol = 0.015) {
      return Math.abs(a - b) / ((a + b) / 2) < tol;
    },
    slope(prices, period = 20) {
      if (prices.length < period) return 0;
      const x = Array.from({ length: period }, (_, i) => i);
      const y = prices.slice(-period);
      const mx = this.avg(x), my = this.avg(y);
      let num = 0, den = 0;
      for (let i = 0; i < period; i++) {
        num += (x[i] - mx) * (y[i] - my);
        den += (x[i] - mx) ** 2;
      }
      return den === 0 ? 0 : num / den;
    }
  },

  _indicators: {
    rsi(data, period) {
      let gains = 0, losses = 0;
      const result = new Array(data.length).fill(null);
      for (let i = 1; i <= period; i++) {
        const d = data[i].close - data[i-1].close;
        d > 0 ? gains += d : losses -= d;
      }
      let ag = gains / period, al = losses / period;
      result[period] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
      for (let i = period + 1; i < data.length; i++) {
        const d = data[i].close - data[i-1].close;
        ag = (ag * (period - 1) + Math.max(0, d)) / period;
        al = (al * (period - 1) + Math.max(0, -d)) / period;
        result[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
      }
      return result;
    },
    ema(data, period, key = "close") {
      const k = 2 / (period + 1);
      const result = new Array(data.length).fill(null);
      let val = data[0][key];
      result[0] = val;
      for (let i = 1; i < data.length; i++) {
        val = data[i][key] * k + val * (1 - k);
        result[i] = val;
      }
      return result;
    },
    atr(data, period) {
      const tr = data.map((c, i) => i === 0 ? c.high - c.low :
        Math.max(c.high - c.low, Math.abs(c.high - data[i-1].close), Math.abs(c.low - data[i-1].close)));
      const result = new Array(data.length).fill(null);
      let val = tr.slice(0, period).reduce((a, b) => a + b, 0) / period;
      result[period - 1] = val;
      for (let i = period; i < data.length; i++) {
        val = (val * (period - 1) + tr[i]) / period;
        result[i] = val;
      }
      return result;
    },
    macd(data) {
      const e12 = this.ema(data, 12), e26 = this.ema(data, 26);
      const line = e12.map((v, i) => v && e26[i] ? v - e26[i] : null);
      const sig = new Array(data.length).fill(null);
      let s = line.find(v => v !== null) || 0;
      const k = 2 / 10;
      for (let i = 0; i < data.length; i++) {
        if (line[i] === null) continue;
        s = line[i] * k + s * (1 - k);
        sig[i] = s;
      }
      const hist = line.map((v, i) => v !== null && sig[i] !== null ? v - sig[i] : null);
      return { macd: line, signal: sig, hist };
    },
    adx(data, period = 14) {
      const result = new Array(data.length).fill(null);
      const pDM = [], mDM = [], tr = [];
      for (let i = 1; i < data.length; i++) {
        const up = data[i].high - data[i-1].high;
        const dn = data[i-1].low - data[i].low;
        pDM.push(up > dn && up > 0 ? up : 0);
        mDM.push(dn > up && dn > 0 ? dn : 0);
        tr.push(Math.max(data[i].high - data[i].low,
          Math.abs(data[i].high - data[i-1].close),
          Math.abs(data[i].low - data[i-1].close)));
      }
      const smooth = arr => {
        let s = arr.slice(0, period).reduce((a, b) => a + b, 0);
        const res = [s];
        for (let i = period; i < arr.length; i++) { s = s - s / period + arr[i]; res.push(s); }
        return res;
      };
      const sTR = smooth(tr), sPDM = smooth(pDM), sMDM = smooth(mDM);
      const dx = sTR.map((t, i) => {
        const pdi = (sPDM[i] / t) * 100, mdi = (sMDM[i] / t) * 100;
        return (Math.abs(pdi - mdi) / ((pdi + mdi) || 1)) * 100;
      });
      let adxVal = dx.slice(0, period).reduce((a, b) => a + b, 0) / period;
      const adxArr = [adxVal];
      for (let i = period; i < dx.length; i++) {
        adxVal = (adxVal * (period - 1) + dx[i]) / period;
        adxArr.push(adxVal);
      }
      for (let i = 0; i < adxArr.length; i++) result[i + period * 2] = adxArr[i];
      return result;
    }
  },

  calculate: function(data, params) {
    if (!data || data.length < 50) return data.map(() => null);
    const u = this._utils;
    const ind = this._indicators;
    const rsi    = ind.rsi(data, params.rsiPeriod);
    const atr    = ind.atr(data, params.atrPeriod);
    const macd   = ind.macd(data);
    const adxArr = ind.adx(data);
    const ema20  = ind.ema(data, 20);
    const ema50  = ind.ema(data, 50);
    const ema200 = ind.ema(data, 200);
    const candlePatterns  = this._detectCandlestickPatterns(data, u, atr);
    const chartPatterns   = this._detectChartPatterns(data, params, u);
    const srZones         = this._detectSRZones(data, params, u);
    const smc             = this._detectSMC(data, u, atr);
    const marketStructure = this._detectMarketStructure(data, u);
    const behavior        = this._analyzeBehavior(data, rsi, adxArr, macd, atr, u);
    this._computed = {
      rsi, atr, macd, adxArr, ema20, ema50, ema200,
      candlePatterns, chartPatterns, srZones, smc, marketStructure, behavior,
      allData: data
    };
    return ema20;
  },

  draw: function(ctx, values, pad, spacing, yFunc, params, visibleStartIdx) {
    if (!this._computed) return;
    const c = this._computed;
    const start = visibleStartIdx || 0;
    const end   = start + values.length;
    const ix    = gi => pad + (gi - start) * spacing + spacing / 2;
    const isVis = idx => idx >= start && idx < end;
    ctx.save();
    if (params.showTrendLines) {
      this._drawEMA(ctx, c.ema200, "#ff9800", 1.8, "EMA200", ix, yFunc, start, end);
      this._drawEMA(ctx, c.ema50,  "#64b5f6", 1.6, "EMA50",  ix, yFunc, start, end);
      this._drawEMA(ctx, c.ema20,  "#00f5ff", 2.0, "EMA20",  ix, yFunc, start, end);
    }
    if (params.showSRZones)            this._drawSRZones(ctx, c.srZones, yFunc, pad, spacing, values.length);
    if (params.showSMC)                this._drawSMC(ctx, c.smc, ix, yFunc, isVis, spacing);
    if (params.showChartPatterns)      this._drawChartPatterns(ctx, c.chartPatterns, ix, yFunc, isVis, spacing, c.allData, start, end);
    if (params.showCandlestickPatterns)this._drawCandlestickPatterns(ctx, c.candlePatterns, ix, yFunc, isVis, c.allData);
    if (params.showBehaviorPanel)      this._drawBehaviorPanel(ctx, c.behavior, pad);
    ctx.restore();
  },

  _drawEMA(ctx, arr, color, width, label, ix, yFunc, start, end) {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash([]);
    ctx.beginPath();
    let started = false;
    for (let i = start; i < end; i++) {
      if (arr[i] == null) continue;
      const x = ix(i), y = yFunc(arr[i]);
      started ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      started = true;
    }
    ctx.stroke();
    for (let i = end - 1; i >= start; i--) {
      if (arr[i] != null) {
        ctx.fillStyle = color; ctx.font = "bold 10px monospace";
        ctx.fillText(label, ix(i) + 6, yFunc(arr[i]) - 6);
        break;
      }
    }
  },

  _drawSRZones(ctx, zones, yFunc, pad, spacing, visLen) {
    zones.forEach(z => {
      const y = yFunc(z.price);
      const a = Math.min(0.12 + z.strength * 0.06, 0.45);
      ctx.fillStyle = z.type === "resistance" ? `rgba(255,61,110,${a})` : `rgba(0,255,157,${a})`;
      ctx.fillRect(pad, y - 2, (visLen - 1) * spacing, 4);
      ctx.strokeStyle = z.type === "resistance" ? "rgba(255,61,110,0.7)" : "rgba(0,255,157,0.7)";
      ctx.lineWidth = 1; ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(pad + (visLen - 1) * spacing, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = z.type === "resistance" ? "rgba(255,100,130,0.9)" : "rgba(0,255,157,0.9)";
      ctx.font = "9px monospace";
      ctx.fillText(`${z.type === "resistance" ? "R" : "S"}(${z.strength}) ${z.price.toFixed(4)}`, pad + 4, y - 3);
    });
  },

  _drawSMC(ctx, concepts, ix, yFunc, isVis, spacing) {
    concepts.forEach(s => {
      if (!isVis(s.idx)) return;
      const x = ix(s.idx), bull = s.bias === "bullish";
      if (s.type.includes("OB")) {
        const y1 = yFunc(s.high), y2 = yFunc(s.low);
        ctx.fillStyle   = bull ? "rgba(0,255,157,0.12)" : "rgba(255,61,110,0.12)";
        ctx.strokeStyle = bull ? "rgba(0,255,157,0.6)"  : "rgba(255,61,110,0.6)";
        ctx.lineWidth = 1;
        ctx.fillRect(x - spacing/2, y1, spacing * 3, y2 - y1);
        ctx.strokeRect(x - spacing/2, y1, spacing * 3, y2 - y1);
        ctx.fillStyle = bull ? "rgba(0,255,157,0.9)" : "rgba(255,61,110,0.9)";
        ctx.font = "bold 8px monospace"; ctx.fillText(s.type, x, y1 - 3);
      }
      if (s.type.includes("FVG")) {
        const y1 = yFunc(s.top), y2 = yFunc(s.bottom);
        ctx.fillStyle = bull ? "rgba(0,255,157,0.1)" : "rgba(255,61,110,0.1)";
        ctx.fillRect(x - spacing/2, y1, spacing * 5, y2 - y1);
        ctx.fillStyle = bull ? "rgba(0,255,157,0.7)" : "rgba(255,61,110,0.7)";
        ctx.font = "8px monospace"; ctx.fillText("FVG", x, (y1 + y2) / 2);
      }
    });
  },

  _drawChartPatterns(ctx, patterns, ix, yFunc, isVis, spacing, allData, start, end) {
    patterns.forEach(pat => {
      if (!isVis(pat.startIdx) && !isVis(pat.endIdx)) return;
      const x1 = ix(Math.max(pat.startIdx, start));
      const x2 = ix(Math.min(pat.endIdx || pat.startIdx + 10, end - 1));
      const col = pat.bias === "bullish" ? "rgba(0,255,157,0.8)" :
                  pat.bias === "bearish" ? "rgba(255,61,110,0.8)" : "rgba(255,235,59,0.8)";
      const isDouble = /Double Top|Double Bottom/.test(pat.type || '');
      const c1 = allData[pat.startIdx];
      const c2 = allData[pat.endIdx];
      if (isDouble && c1 && c2) {
        const p1 = pat.type === 'Double Top' ? c1.high : c1.low;
        const p2 = pat.type === 'Double Top' ? c2.high : c2.low;
        const y1 = yFunc(p1), y2 = yFunc(p2), yMid = yFunc((p1+p2)/2);
        // connect the two peaks/troughs
        ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.setLineDash([5,3]);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]);
        // markers
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(x1, y1, 3, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(x2, y2, 3, 0, Math.PI*2); ctx.fill();
        // neckline
        if (pat.neckline != null) {
          const ny = yFunc(pat.neckline);
          ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.setLineDash([3,3]);
          ctx.beginPath(); ctx.moveTo(Math.min(x1,x2)-spacing*2, ny); ctx.lineTo(Math.max(x1,x2)+spacing*6, ny); ctx.stroke(); ctx.setLineDash([]);
          ctx.fillStyle = col; ctx.font = '8px monospace'; ctx.fillText('Neckline ' + pat.neckline.toFixed(4), Math.max(x1,x2)+spacing*6+2, ny+3);
        }
        // target
        if (pat.target != null) {
          const ty = yFunc(pat.target);
          ctx.strokeStyle = "rgba(255,215,0,0.75)"; ctx.lineWidth = 1; ctx.setLineDash([2,4]);
          ctx.beginPath(); ctx.moveTo(x2, ty); ctx.lineTo(x2 + spacing*8, ty); ctx.stroke(); ctx.setLineDash([]);
          ctx.fillStyle = "rgba(255,215,0,0.95)"; ctx.font = "8px monospace";
          ctx.fillText(`T ${pat.target.toFixed(4)}`, x2 + spacing*8 + 2, ty + 3);
        }
        const emoji = pat.bias === "bullish" ? "▲" : "▼";
        ctx.fillStyle = col; ctx.font = "bold 10px monospace";
        ctx.fillText(`${emoji} ${pat.type}`, x1 + 3, Math.min(y1,y2) - 8);
        return;
      }

      let yTop = 20, yBot = 60;
      if (pat.neckline) {
        yTop = Math.min(yFunc(pat.target || pat.neckline), yFunc(pat.neckline));
        yBot = Math.max(yFunc(pat.target || pat.neckline), yFunc(pat.neckline));
      } else if (allData[pat.startIdx]) {
        const sl = allData.slice(pat.startIdx, Math.min((pat.endIdx || pat.startIdx) + 1, allData.length));
        yTop = yFunc(Math.max(...sl.map(c => c.high)));
        yBot = yFunc(Math.min(...sl.map(c => c.low)));
      }
      ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.setLineDash([6, 3]);
      ctx.strokeRect(x1, yTop, x2 - x1, yBot - yTop); ctx.setLineDash([]);
      if (pat.neckline) {
        const ny = yFunc(pat.neckline);
        ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(x1, ny); ctx.lineTo(x2 + spacing * 5, ny); ctx.stroke();
        ctx.setLineDash([]);
      }
      if (pat.target) {
        const ty = yFunc(pat.target);
        ctx.strokeStyle = "rgba(255,215,0,0.7)"; ctx.lineWidth = 1; ctx.setLineDash([2, 4]);
        ctx.beginPath(); ctx.moveTo(x2, ty); ctx.lineTo(x2 + spacing * 8, ty); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(255,215,0,0.9)"; ctx.font = "8px monospace";
        ctx.fillText(`⬛ ${pat.target.toFixed(4)}`, x2 + spacing * 8 + 2, ty + 3);
      }
      const emoji = pat.bias === "bullish" ? "▲" : pat.bias === "bearish" ? "▼" : "◆";
      ctx.fillStyle = col; ctx.font = "bold 10px monospace";
      ctx.fillText(`${emoji} ${pat.type}`, x1 + 3, yTop - 5);
    });
  },

  _drawCandlestickPatterns(ctx, patterns, ix, yFunc, isVis, allData) {
    const byIdx = {};
    patterns.forEach(cp => {
      if (!isVis(cp.idx)) return;
      if (!byIdx[cp.idx]) byIdx[cp.idx] = [];
      byIdx[cp.idx].push(cp);
    });
    Object.entries(byIdx).forEach(([idx, pats]) => {
      const i = Number(idx), candle = allData[i];
      if (!candle) return;
      const x = ix(i);
      const best = pats.sort((a, b) => b.strength - a.strength)[0];
      const bull = best.bias === "bullish", neutral = best.bias === "neutral";
      const col = neutral ? "rgba(255,235,59,0.9)" : bull ? "rgba(0,255,157,0.9)" : "rgba(255,61,110,0.9)";
      const yPos = bull ? yFunc(candle.low) + 16 : yFunc(candle.high) - 6;
      ctx.fillStyle = col; ctx.font = "12px sans-serif";
      ctx.fillText(bull ? "▲" : neutral ? "◆" : "▼", x - 5, yPos + (bull ? 6 : -6));
      ctx.font = "bold 9px monospace";
      const tw = ctx.measureText(best.type).width;
      ctx.fillStyle = "rgba(8,10,22,0.8)";
      ctx.fillRect(x - tw/2 - 2, yPos + (bull ? 10 : -22), tw + 4, 13);
      ctx.fillStyle = col;
      ctx.fillText(best.type, x - tw/2, yPos + (bull ? 21 : -12));
    });
  },

  _drawBehaviorPanel(ctx, b, chartPad = 12) {
    const canvasW = ctx.canvas?.clientWidth || ctx.canvas?.width || 1400;
    const canvasH = ctx.canvas?.clientHeight || ctx.canvas?.height || 900;
    const compact = canvasW < 1100;
    const pw = compact ? 190 : 220;
    const ph = compact ? 168 : 190;
    const rightPad = canvasW < 768 ? 64 : 88;
    const px = Math.max(12, canvasW - pw - rightPad);
    const py = Math.max(12, (chartPad || 12) + 8);
    if (canvasH < ph + py + 40 || canvasW < pw + 120) return;

    ctx.save();
    ctx.globalAlpha = 0.96;
    ctx.fillStyle = "rgba(8,10,22,0.94)";
    ctx.strokeStyle = "#00f5ff";
    ctx.lineWidth = 1.2;
    this._roundRect(ctx, px, py, pw, ph, 10); ctx.fill(); ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.fillStyle = "#00f5ff"; ctx.font = `bold ${compact ? 11 : 12}px monospace`;
    ctx.fillText("AETHER", px + 12, py + 20);
    ctx.strokeStyle = "rgba(0,245,255,0.2)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(px + 10, py + 28); ctx.lineTo(px + pw - 10, py + 28); ctx.stroke();

    const rows = [
      ["BIAS", b.bias, b.bias.includes("Bull") ? "#00ff9d" : b.bias.includes("Bear") ? "#ff3d6e" : "#ffeb3b"],
      ["TREND", b.trend, b.trend === "Uptrend" ? "#00ff9d" : b.trend === "Downtrend" ? "#ff3d6e" : "#ffeb3b"],
      ["STR", `${b.trendStrength} (${b.adx})`, "#80deea"],
      ["MOM", b.momentum, "#ba68c8"],
      ["VOL", b.volatility, "#ffd54f"],
      ["PHASE", b.phase, "#4fc3f7"],
    ];
    const rowH = compact ? 20 : 22;
    const valueX = px + (compact ? 98 : 118);
    rows.forEach(([label, value, color], i) => {
      const y = py + 46 + i * rowH;
      ctx.fillStyle = "#78909c"; ctx.font = `${compact ? 8 : 9}px monospace`;
      ctx.fillText(label, px + 12, y);
      ctx.fillStyle = color; ctx.font = `bold ${compact ? 9 : 10}px monospace`;
      ctx.fillText(String(value), valueX, y);
    });

    const score = b.bias.includes("Strong Bull") ? 1 : b.bias.includes("Bull") ? 0.72 :
                  b.bias.includes("Strong Bear") ? 0 : b.bias.includes("Bear") ? 0.28 : 0.5;
    const bx = px + 12, by = py + ph - 28, bw = pw - 24, bh = 8;
    ctx.fillStyle = "rgba(20,25,40,0.9)"; ctx.fillRect(bx, by, bw, bh);
    const grad = ctx.createLinearGradient(bx, by, bx + bw, by);
    grad.addColorStop(0, "#ff3d6e"); grad.addColorStop(0.5, "#ffeb3b"); grad.addColorStop(1, "#00ff9d");
    ctx.fillStyle = grad; ctx.fillRect(bx, by, bw * score, bh);
    ctx.fillStyle = "#fff"; ctx.beginPath();
    ctx.arc(bx + bw * score, by + bh / 2, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(100,120,140,0.7)"; ctx.font = "8px monospace";
    ctx.fillText("BEAR", bx, by + bh + 10);
    ctx.fillText("BULL", bx + bw - 18, by + bh + 10);
    ctx.restore();
  },

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x+r, y); ctx.lineTo(x+w-r, y); ctx.quadraticCurveTo(x+w, y, x+w, y+r);
    ctx.lineTo(x+w, y+h-r); ctx.quadraticCurveTo(x+w, y+h, x+w-r, y+h);
    ctx.lineTo(x+r, y+h); ctx.quadraticCurveTo(x, y+h, x, y+h-r);
    ctx.lineTo(x, y+r); ctx.quadraticCurveTo(x, y, x+r, y);
    ctx.closePath();
  },

  _detectCandlestickPatterns(data, u, atr) {
    const patterns = [];
    for (let i = 2; i < data.length; i++) {
      const c = data[i], p = data[i-1], pp = data[i-2];
      const avgAtr = atr[i] || 0.001;
      if (u.isDoji(c))
        patterns.push({ idx: i, type: "Doji", bias: "neutral", strength: 1 });
      if (u.lowerWick(c) > u.body(c)*2 && u.upperWick(c) < u.body(c)*0.5 && u.body(c) < avgAtr*0.6)
        patterns.push({ idx: i, type: "Hammer", bias: "bullish", strength: 2 });
      if (u.upperWick(c) > u.body(c)*2 && u.lowerWick(c) < u.body(c)*0.5 && u.body(c) < avgAtr*0.6)
        patterns.push({ idx: i, type: "Shooting Star", bias: "bearish", strength: 2 });
      const tr = u.range(c);
      if (u.lowerWick(c) > tr*0.6 && u.body(c) < tr*0.25)
        patterns.push({ idx: i, type: "Bullish Pin Bar", bias: "bullish", strength: 3 });
      if (u.upperWick(c) > tr*0.6 && u.body(c) < tr*0.25)
        patterns.push({ idx: i, type: "Bearish Pin Bar", bias: "bearish", strength: 3 });
      if (u.isBearish(p) && u.isBullish(c) && c.open < p.close && c.close > p.open && u.body(c) > u.body(p))
        patterns.push({ idx: i, type: "Bullish Engulfing", bias: "bullish", strength: 3 });
      if (u.isBullish(p) && u.isBearish(c) && c.open > p.close && c.close < p.open && u.body(c) > u.body(p))
        patterns.push({ idx: i, type: "Bearish Engulfing", bias: "bearish", strength: 3 });
      if (u.isBearish(pp) && u.body(pp) > avgAtr*0.5 && u.body(p) < avgAtr*0.3 && u.isBullish(c) && c.close > (pp.open+pp.close)/2)
        patterns.push({ idx: i, type: "Morning Star", bias: "bullish", strength: 4 });
      if (u.isBullish(pp) && u.body(pp) > avgAtr*0.5 && u.body(p) < avgAtr*0.3 && u.isBearish(c) && c.close < (pp.open+pp.close)/2)
        patterns.push({ idx: i, type: "Evening Star", bias: "bearish", strength: 4 });
      if (u.isBullish(pp) && u.isBullish(p) && u.isBullish(c) && p.open > pp.open && c.open > p.open && u.body(pp) > avgAtr*0.4 && u.body(p) > avgAtr*0.4 && u.body(c) > avgAtr*0.4)
        patterns.push({ idx: i, type: "Three White Soldiers", bias: "bullish", strength: 4 });
      if (u.isBearish(pp) && u.isBearish(p) && u.isBearish(c) && p.open < pp.open && c.open < p.open && u.body(pp) > avgAtr*0.4 && u.body(p) > avgAtr*0.4 && u.body(c) > avgAtr*0.4)
        patterns.push({ idx: i, type: "Three Black Crows", bias: "bearish", strength: 4 });
    }
    return patterns;
  },

  _detectChartPatterns(data, params, u) {
    const patterns = [];
    const n = params.sensitivity * 3 + 2;
    const sim = 0.025 * params.sensitivity;
    const highs = u.pivotHighs(data, n, n);
    const lows  = u.pivotLows(data, n, n);
    // Double Top
    for (let i = 0; i+1 < highs.length; i++) {
      const A = highs[i], B = highs[i+1];
      if (u.similar(A.price, B.price, sim) && B.idx - A.idx > 5) {
        const v = lows.find(l => l.idx > A.idx && l.idx < B.idx);
        if (v) patterns.push({ type:"Double Top", bias:"bearish", strength:4, neckline:v.price, target:v.price-(A.price-v.price), startIdx:A.idx, endIdx:B.idx });
      }
    }
    // Double Bottom
    for (let i = 0; i+1 < lows.length; i++) {
      const A = lows[i], B = lows[i+1];
      if (u.similar(A.price, B.price, sim) && B.idx - A.idx > 5) {
        const pk = highs.find(h => h.idx > A.idx && h.idx < B.idx);
        if (pk) patterns.push({ type:"Double Bottom", bias:"bullish", strength:4, neckline:pk.price, target:pk.price+(pk.price-A.price), startIdx:A.idx, endIdx:B.idx });
      }
    }
    // Head & Shoulders
    for (let i = 0; i+2 < highs.length; i++) {
      const L = highs[i], H = highs[i+1], R = highs[i+2];
      if (H.price > L.price*1.02 && H.price > R.price*1.02 && u.similar(L.price, R.price, sim*2) && H.idx > L.idx && R.idx > H.idx) {
        const nL = lows.find(l => l.idx > L.idx && l.idx < H.idx);
        const nR = lows.find(l => l.idx > H.idx && l.idx < R.idx);
        if (nL && nR) {
          const neck = (nL.price + nR.price) / 2;
          patterns.push({ type:"Head & Shoulders", bias:"bearish", strength:5, neckline:neck, target:neck-(H.price-neck), startIdx:L.idx, endIdx:R.idx });
        }
      }
    }
    // Inverse Head & Shoulders
    for (let i = 0; i+2 < lows.length; i++) {
      const L = lows[i], H = lows[i+1], R = lows[i+2];
      if (H.price < L.price*0.98 && H.price < R.price*0.98 && u.similar(L.price, R.price, sim*2) && H.idx > L.idx && R.idx > H.idx) {
        const nL = highs.find(h => h.idx > L.idx && h.idx < H.idx);
        const nR = highs.find(h => h.idx > H.idx && h.idx < R.idx);
        if (nL && nR) {
          const neck = (nL.price + nR.price) / 2;
          patterns.push({ type:"Inv H&S", bias:"bullish", strength:5, neckline:neck, target:neck+(neck-H.price), startIdx:L.idx, endIdx:R.idx });
        }
      }
    }
    // Ascending Triangle
    for (let i = 0; i+2 < lows.length; i++) {
      const L1=lows[i], L2=lows[i+1], L3=lows[i+2];
      if (L2.price > L1.price && L3.price > L2.price) {
        const inR = highs.filter(h => h.idx >= L1.idx && h.idx <= L3.idx);
        if (inR.length >= 2) {
          const res = u.avg(inR.map(h => h.price));
          if (inR.every(h => u.similar(h.price, res, sim*2)))
            patterns.push({ type:"Ascending Triangle", bias:"bullish", strength:4, startIdx:L1.idx, endIdx:L3.idx, target:res+(res-L1.price) });
        }
      }
    }
    // Descending Triangle
    for (let i = 0; i+2 < highs.length; i++) {
      const H1=highs[i], H2=highs[i+1], H3=highs[i+2];
      if (H2.price < H1.price && H3.price < H2.price) {
        const inR = lows.filter(l => l.idx >= H1.idx && l.idx <= H3.idx);
        if (inR.length >= 2) {
          const sup = u.avg(inR.map(l => l.price));
          if (inR.every(l => u.similar(l.price, sup, sim*2)))
            patterns.push({ type:"Descending Triangle", bias:"bearish", strength:4, startIdx:H1.idx, endIdx:H3.idx, target:sup-(H1.price-sup) });
        }
      }
    }
    // Rising Wedge
    for (let i = 0; i+1 < highs.length && i+1 < lows.length; i++) {
      const H1=highs[i], H2=highs[i+1], L1=lows[i], L2=lows[i+1];
      if (H2.price > H1.price && L2.price > L1.price && (L2.price-L1.price)/(L2.idx-L1.idx) > (H2.price-H1.price)/(H2.idx-H1.idx+0.01))
        patterns.push({ type:"Rising Wedge", bias:"bearish", strength:3, startIdx:Math.min(H1.idx,L1.idx), endIdx:Math.max(H2.idx,L2.idx) });
    }
    // Falling Wedge
    for (let i = 0; i+1 < highs.length && i+1 < lows.length; i++) {
      const H1=highs[i], H2=highs[i+1], L1=lows[i], L2=lows[i+1];
      if (H2.price < H1.price && L2.price < L1.price && Math.abs((H2.price-H1.price)/(H2.idx-H1.idx)) < Math.abs((L2.price-L1.price)/(L2.idx-L1.idx+0.01)))
        patterns.push({ type:"Falling Wedge", bias:"bullish", strength:3, startIdx:Math.min(H1.idx,L1.idx), endIdx:Math.max(H2.idx,L2.idx) });
    }
    return patterns;
  },

  _detectSRZones(data, params, u) {
    const zones = [];
    const n = params.sensitivity * 2 + 3;
    const merge = 0.015 * params.sensitivity;
    const add = (price, type) => {
      const ex = zones.find(z => z.type === type && u.similar(z.price, price, merge));
      if (ex) { ex.strength++; ex.price = (ex.price + price) / 2; }
      else zones.push({ price, type, strength: 1 });
    };
    u.pivotHighs(data, n, n).forEach(h => add(h.price, "resistance"));
    u.pivotLows(data, n, n).forEach(l => add(l.price, "support"));
    return zones.sort((a, b) => b.strength - a.strength).slice(0, 10);
  },

  _detectSMC(data, u, atr) {
    const concepts = [];
    for (let i = 3; i < data.length; i++) {
      const range = data.slice(i, Math.min(i+5, data.length));
      const drop = range[0].close - range[range.length-1].close;
      const rise = range[range.length-1].close - range[0].close;
      const a = atr[i] || 0.001;
      if (drop > a*2 && u.isBullish(data[i-1]))
        concepts.push({ type:"Bearish OB", idx:i-1, high:data[i-1].high, low:data[i-1].low, bias:"bearish" });
      if (rise > a*2 && u.isBearish(data[i-1]))
        concepts.push({ type:"Bullish OB", idx:i-1, high:data[i-1].high, low:data[i-1].low, bias:"bullish" });
    }
    for (let i = 1; i < data.length-1; i++) {
      const prev=data[i-1], next=data[i+1];
      if (next.low > prev.high)
        concepts.push({ type:"Bullish FVG", idx:i, top:next.low, bottom:prev.high, bias:"bullish" });
      if (next.high < prev.low)
        concepts.push({ type:"Bearish FVG", idx:i, top:prev.low, bottom:next.high, bias:"bearish" });
    }
    return concepts.slice(-20);
  },

  _detectMarketStructure(data, u) {
    const structure = [];
    const highs = u.pivotHighs(data, 3, 3);
    const lows  = u.pivotLows(data, 3, 3);
    for (let i = 1; i < highs.length; i++) {
      if (highs[i].price > highs[i-1].price)
        structure.push({ type:"BOS", bias:"bullish", idx:highs[i].idx, price:highs[i].price });
      else if (highs[i].price < highs[i-1].price)
        structure.push({ type:"CHOCH", bias:"bearish", idx:highs[i].idx, price:highs[i].price });
    }
    for (let i = 1; i < lows.length; i++) {
      if (lows[i].price < lows[i-1].price)
        structure.push({ type:"BOS", bias:"bearish", idx:lows[i].idx, price:lows[i].price });
      else if (lows[i].price > lows[i-1].price)
        structure.push({ type:"CHOCH", bias:"bullish", idx:lows[i].idx, price:lows[i].price });
    }
    return structure.slice(-10);
  },

  _analyzeBehavior(data, rsi, adxArr, macd, atr, u) {
    const last = data.length - 1;
    const closes = data.map(c => c.close);
    const sl20 = u.slope(closes, 20), sl5 = u.slope(closes, 5);
    let trend = sl20 > 0 && sl5 > 0 ? "Uptrend" : sl20 < 0 && sl5 < 0 ? "Downtrend" : "Sideways";
    const adxVal = adxArr[last] || 20;
    const trendStrength = adxVal > 40 ? "Very Strong" : adxVal > 25 ? "Strong" : adxVal > 20 ? "Moderate" : "Weak";
    const rsiVal = rsi[last] || 50;
    const momentum = rsiVal > 70 ? "Overbought" : rsiVal > 55 ? "Bullish" : rsiVal < 30 ? "Oversold" : rsiVal < 45 ? "Bearish" : "Neutral";
    const atrVal = atr[last] || 0;
    const avgAtr = u.avg(atr.filter(Boolean).slice(-20));
    const volatility = atrVal > avgAtr*1.5 ? "High" : atrVal > avgAtr*1.2 ? "Elevated" : atrVal < avgAtr*0.7 ? "Low" : "Normal";
    const pc50 = (closes[last] - closes[Math.max(0, last-50)]) / (closes[Math.max(0, last-50)] || 1);
    let phase = "Consolidation";
    if (trend === "Uptrend" && adxVal > 25 && rsiVal > 50) phase = "Markup";
    else if (trend === "Downtrend" && adxVal > 25 && rsiVal < 50) phase = "Markdown";
    else if (pc50 < 0.02 && volatility === "Low") phase = "Accumulation";
    else if (pc50 > -0.02 && volatility === "Low" && rsiVal > 60) phase = "Distribution";
    let score = 0;
    if (trend === "Uptrend") score += 2; if (trend === "Downtrend") score -= 2;
    if (rsiVal > 55) score++; if (rsiVal < 45) score--;
    const mh = macd.hist[last] || 0;
    if (mh > 0) score++; if (mh < 0) score--;
    const bias = score >= 3 ? "Strong Bullish" : score >= 1 ? "Bullish" : score <= -3 ? "Strong Bearish" : score <= -1 ? "Bearish" : "Neutral";
    return { trend, trendStrength, momentum, volatility, phase, bias, adx: adxVal.toFixed(1), rsi: rsiVal.toFixed(1) };
  },
}),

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
        const U = ROOT.utils;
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
        const U = ROOT.utils;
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
        const U = ROOT.utils;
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
        const U = ROOT.utils;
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
        const U = ROOT.utils;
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
        const U = ROOT.utils;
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
        const U = ROOT.utils;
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
        const U = ROOT.utils;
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
        const U = ROOT.utils;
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
        const U = ROOT.utils;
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
        const U = ROOT.utils;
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
        const U = ROOT.utils;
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
        const U = ROOT.utils;
        const scoring = ROOT.scoringEngine.score(mods, params);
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

        let state = candidate === 'WAIT' ? 'WAIT' : (setup.confirmed ? 'ENTRY_CONFIRMED' : 'SETUP_DEVELOPING');
        let finalDecision = (state === 'ENTRY_CONFIRMED') ? (candidate === 'RISE' ? 'RISE ENTRY' : 'FALL ENTRY') : 'WAIT';
        const invalidation = this.invalidationLevel(mods, candidate, close, atrNow);
        const entryTiming = this.entryTiming(state, setup, candidate, score, blockers);
        const duration = this.suggestDuration(mods, candidate, state, score, setup, atrNow);
        const plannedDuration = (candidate !== 'WAIT') ? this.suggestDuration(mods, candidate, 'ENTRY_CONFIRMED', score, setup, atrNow) : null;

        if (duration && duration.primary) reasons.push(`Suggested duration: ${duration.primary.label} (${duration.reason})`);
        if (!duration?.primary && plannedDuration?.primary) reasons.push(`Duration if confirmed: ${plannedDuration.primary.label}`);

        let contract = this.recommendContract(candidate, mods, setup, mods.volatility, blockers, state, params);
        if (candidate !== 'WAIT' && (!contract || contract.contract === 'No Trade')) {
          candidate = 'WAIT';
          finalDecision = 'WAIT';
          state = 'WAIT';
          blockers.push('No allowed contract type (Rise/Fall/Reset) matches this setup');
          contract = { contract: 'No Trade', contractType: null, reason: 'No allowed contract type matches this setup.' };
        }

        // Confidence / quality gates
        var agreeCount = Math.max(agreeBull, agreeBear);
        var conf = Math.max(0, Math.min(100, Math.round((score * 0.55) + (agreeCount * 5) + (setup.confirmed ? 10 : 0) + ((mods.mtf && mods.mtf.aligned) ? 8 : 0) + (regime === 'Trend' ? 6 : regime === 'Range' ? 3 : -6))));
        if (candidate !== 'WAIT' && conf < (params.minConfidence || 0)) blockers.push('Confidence ' + conf + '% below min ' + (params.minConfidence || 0) + '%');
        if (candidate !== 'WAIT' && params.requireMTFAligned && mods.mtf && mods.mtf.available && !mods.mtf.aligned) blockers.push('MTF not aligned');
        if (candidate !== 'WAIT' && params.onlyBestSetup && (!setup.confirmed || score < ((candidate==='RISE'?params.minScoreRise:params.minScoreFall)+5))) blockers.push('Only-best-setup filter');
        // Session/news filter (UTC hour from candle time if ms epoch)
        try {
          var t = c.time;
          var hour = null;
          if (typeof t === 'number' && t > 1000000000) { var ms = t > 1000000000000 ? t : t * 1000; hour = new Date(ms).getUTCHours(); }
          if (hour != null) {
            var sh = Number(params.sessionStartHourUTC||0), eh = Number(params.sessionEndHourUTC||23);
            var inSession = sh <= eh ? (hour >= sh && hour <= eh) : (hour >= sh || hour <= eh);
            if (!inSession) blockers.push('Outside session window (UTC ' + sh + '-' + eh + ')');
          }
        } catch(e) {}
        if (params.blockNewsWindow) blockers.push('Manual news/risk window block active');

        // Backtest quality gate (uses previous computed backtest if available)
        var prevBt = (ROOT && ROOT._lastBacktest) ? ROOT._lastBacktest : null;
        if (candidate !== 'WAIT' && prevBt && params.minBacktestWinRate > 0 && prevBt.winRate1 < params.minBacktestWinRate) {
          blockers.push('Backtest winrate ' + prevBt.winRate1.toFixed(1) + '% below min ' + params.minBacktestWinRate + '%');
        }

        if (candidate !== 'WAIT' && blockers.some(function(b){ return /Confidence|MTF not aligned|Only-best-setup|Outside session|Manual news|Backtest winrate/.test(b); })) {
          candidate = 'WAIT'; finalDecision = 'WAIT'; state = 'WAIT';
        }

        return {
          decision: finalDecision,
          rawDirection: candidate,
          state, score, confidence: conf, scoring, setup, regime, reasons, blockers,
          agreement: { bullish: agreeBull, bearish: agreeBear },
          entryPrice: state === 'ENTRY_CONFIRMED' ? close : null,
          invalidation,
          entryTiming,
          duration,
          plannedDuration,
          contract: contract,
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
      recommendContract: function(direction, mods, setup, volatility, blockers, state, params) {
        var allowRF = params.allowRiseFall !== false;
        var allowRC = params.allowResetCall !== false;
        var allowRP = params.allowResetPut !== false;
        var pref = String(params.contractPreference || 'auto').toLowerCase();
        if (direction !== 'RISE' && direction !== 'FALL') return { contract: 'None', contractType: null, reason: 'No directional edge.' };

        function allowed(ct){ if (ct==='Rise/Fall') return allowRF; if (ct==='Reset Call') return allowRC; if (ct==='Reset Put') return allowRP; return false; }
        var hard = (blockers || []).some(function(b){
          return /Volatility unsuitable|Abnormal volatility|Higher timeframe conflicts|regime is erratic/i.test(b);
        });
        if (hard) return { contract: 'No Trade', contractType: null, reason: 'Blocked by regime/volatility/MTF safety gate.' };

        var vol = mods.volatility || {};
        var mom = mods.momentum || {};
        var br = mods.breakout || {};
        var st = mods.structure || {};
        var decel = mom.exhaustion === 'bullish_deceleration' || mom.exhaustion === 'bearish_deceleration' || mom.exhaustion === 'bullish_exhaustion' || mom.exhaustion === 'bearish_exhaustion';
        var cleanBreak = (br.setups || []).some(function(s){ return s.confirmed && /breakout/i.test(s.type||''); }) && vol.riseFallSuitability !== 'poor';
        var retest = (br.setups || []).some(function(s){ return s.confirmed && /retest/i.test(s.type||''); });
        var resetFriendly = (vol.state === 'expansion' || vol.state === 'normal') && (decel || retest || (setup && /retest|reversal/i.test(setup.type||'')) || (vol.bbRatio && vol.bbRatio > 1.05));
        var riseFallFavored = !hard && (cleanBreak || (st.trend === 'bullish' && direction==='RISE') || (st.trend === 'bearish' && direction==='FALL'));

        var desired = null, reason = '';
        if (pref === 'rise_fall') { desired='Rise/Fall'; reason='User preference: Rise/Fall.'; }
        else if (pref === 'reset_call') { desired='Reset Call'; reason='User preference: Reset Call.'; }
        else if (pref === 'reset_put') { desired='Reset Put'; reason='User preference: Reset Put.'; }
        else if (direction === 'RISE') {
          if (allowRC && resetFriendly && (!riseFallFavored || decel || vol.state === 'expansion')) { desired='Reset Call'; reason='Bullish setup with reset-friendly pullback/volatility; Reset Call selected.'; }
          else { desired='Rise/Fall'; reason='Bullish continuation favors Rise/Fall.'; }
        } else {
          if (allowRP && resetFriendly && (!riseFallFavored || decel || vol.state === 'expansion')) { desired='Reset Put'; reason='Bearish setup with reset-friendly pullback/volatility; Reset Put selected.'; }
          else { desired='Rise/Fall'; reason='Bearish continuation favors Rise/Fall (PUT direction).'; }
        }

        if (desired === 'Reset Call' && direction !== 'RISE') desired = allowRF ? 'Rise/Fall' : (allowRP ? 'Reset Put' : 'No Trade');
        if (desired === 'Reset Put' && direction !== 'FALL') desired = allowRF ? 'Rise/Fall' : (allowRC ? 'Reset Call' : 'No Trade');
        if (!allowed(desired)) {
          var fallbacks = direction === 'RISE' ? ['Rise/Fall','Reset Call'] : ['Rise/Fall','Reset Put'];
          desired = null;
          for (var i=0;i<fallbacks.length;i++) if (allowed(fallbacks[i])) { desired=fallbacks[i]; break; }
          if (!desired) return { contract:'No Trade', contractType:null, reason:'No allowed contract type for this direction.' };
          reason = 'Fallback to ' + desired + ' based on allowed contracts.';
        }
        var contractType = desired === 'Reset Call' ? 'RESETCALL' : desired === 'Reset Put' ? 'RESETPUT' : (direction === 'RISE' ? 'CALL' : 'PUT');
        return { contract: desired, contractType: contractType, reason: reason };
      },

      suggestDuration(mods, dir, state, score, setup, atrNow) {
        if (dir === 'WAIT' || state !== 'ENTRY_CONFIRMED') {
          return { primary: null, alternatives: [], reason: 'No confirmed entry; duration suggestion withheld.' };
        }
        const vol = mods.volatility || {};
        const regime = (mods.regime?.regime || '').toLowerCase();
        const trendScore = mods.trend?.score || 0;
        const momScore = mods.momentum?.score || 0;
        const atrRatio = vol.atrRatio || 1;
        const isTrend = regime.includes('trend');
        const isRange = regime.includes('rang') || regime.includes('consolidat');
        const isReversal = regime.includes('reversal');
        const isExpansion = vol.state === 'expansion';
        const strong = score >= 78 && trendScore >= 60 && momScore >= 55;

        // Sensible minute-based duration (heuristic, not guaranteed)
        let minutes = 2;
        let confidence = 'medium';
        let reason = 'Moderate conditions: 2 minutes is a balanced duration';
        if (isReversal || vol.state === 'abnormal') {
          minutes = 1; confidence = 'medium'; reason = 'Reversal/unstable volatility: use a short 1-minute duration';
        } else if (isExpansion && atrRatio > 1.4) {
          minutes = 1; confidence = 'medium'; reason = 'Fast expansion: 1 minute to avoid giving back move';
        } else if (isRange) {
          minutes = 1; confidence = 'medium'; reason = 'Range/consolidation: 1 minute is safer';
        } else if (isTrend && strong && atrRatio <= 1.5) {
          minutes = 3; confidence = 'medium-high'; reason = 'Strong trend alignment: 3 minutes gives the move room';
        } else if (isTrend && strong) {
          minutes = 2; confidence = 'medium'; reason = 'Strong trend but elevated volatility: 2 minutes';
        } else if (isTrend) {
          minutes = 2; confidence = 'medium'; reason = 'Trend continuation: 2 minutes';
        }

        const primary = { key: 'm' + minutes, label: minutes + ' min', seconds: minutes * 60, bars: minutes, minutes: minutes };
        const altSet = [1,2,3,5].filter(m => m !== minutes).slice(0,3);
        const alts = altSet.map(m => ({ label: m + ' min', type: 'minutes', minutes: m }));

        return {
          primary,
          alternatives: alts,
          confidence,
          reason,
          disclaimer: 'Duration is a heuristic based on current volatility/regime, not a guaranteed outcome.'
        };
      }
    },

    // ──────────────────────────────────────────────────────────────────────────
    // Explanation Engine
    // ──────────────────────────────────────────────────────────────────────────
    explanationEngine: {
      build(mods, decision) {
        const U = ROOT.utils;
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
        const U = ROOT.utils;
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
    aetherEngine: {
      detectCandlestickPatterns: function(data, atr) {
        var U = ROOT.utils;
        var patterns = [];
        function isDoji(c){ return U.range(c)>0 && U.body(c)/U.range(c) < 0.12; }
        for (var i = 2; i < data.length; i++) {
          var c=data[i], p=data[i-1], pp=data[i-2];
          var avgAtr = atr[i] || 0.001;
          var tr = U.range(c) || 0.0000001;
          if (isDoji(c)) patterns.push({ idx:i, type:"Doji", bias:"neutral", strength:1 });
          if (U.lowerWick(c) > U.body(c)*2 && U.upperWick(c) < U.body(c)*0.5 && U.body(c) < avgAtr*0.6) patterns.push({ idx:i, type:"Hammer", bias:"bullish", strength:2 });
          if (U.upperWick(c) > U.body(c)*2 && U.lowerWick(c) < U.body(c)*0.5 && U.body(c) < avgAtr*0.6) patterns.push({ idx:i, type:"Shooting Star", bias:"bearish", strength:2 });
          if (U.lowerWick(c) > tr*0.6 && U.body(c) < tr*0.25) patterns.push({ idx:i, type:"Bullish Pin Bar", bias:"bullish", strength:3 });
          if (U.upperWick(c) > tr*0.6 && U.body(c) < tr*0.25) patterns.push({ idx:i, type:"Bearish Pin Bar", bias:"bearish", strength:3 });
          if (U.isBear(p) && U.isBull(c) && c.open < p.close && c.close > p.open && U.body(c) > U.body(p)) patterns.push({ idx:i, type:"Bullish Engulfing", bias:"bullish", strength:3 });
          if (U.isBull(p) && U.isBear(c) && c.open > p.close && c.close < p.open && U.body(c) > U.body(p)) patterns.push({ idx:i, type:"Bearish Engulfing", bias:"bearish", strength:3 });
          if (U.isBear(pp) && U.body(pp) > avgAtr*0.5 && U.body(p) < avgAtr*0.3 && U.isBull(c) && c.close > (pp.open+pp.close)/2) patterns.push({ idx:i, type:"Morning Star", bias:"bullish", strength:4 });
          if (U.isBull(pp) && U.body(pp) > avgAtr*0.5 && U.body(p) < avgAtr*0.3 && U.isBear(c) && c.close < (pp.open+pp.close)/2) patterns.push({ idx:i, type:"Evening Star", bias:"bearish", strength:4 });
          // Three soldiers / crows
          if (i>=2 && U.isBull(pp) && U.isBull(p) && U.isBull(c) && c.close>p.close && p.close>pp.close && U.body(c)>avgAtr*0.3 && U.body(p)>avgAtr*0.3) patterns.push({ idx:i, type:"Three White Soldiers", bias:"bullish", strength:4 });
          if (i>=2 && U.isBear(pp) && U.isBear(p) && U.isBear(c) && c.close<p.close && p.close<pp.close && U.body(c)>avgAtr*0.3 && U.body(p)>avgAtr*0.3) patterns.push({ idx:i, type:"Three Black Crows", bias:"bearish", strength:4 });
          // Tweezer
          if (Math.abs(c.low-p.low)/((c.low+p.low)/2||1) < 0.0008 && U.isBear(p) && U.isBull(c)) patterns.push({ idx:i, type:"Tweezer Bottom", bias:"bullish", strength:2 });
          if (Math.abs(c.high-p.high)/((c.high+p.high)/2||1) < 0.0008 && U.isBull(p) && U.isBear(c)) patterns.push({ idx:i, type:"Tweezer Top", bias:"bearish", strength:2 });
          // Marubozu
          if (U.body(c) > tr*0.85 && tr > avgAtr*0.5) patterns.push({ idx:i, type: U.isBull(c)?"Bull Marubozu":"Bear Marubozu", bias: U.isBull(c)?"bullish":"bearish", strength:2 });
          // Inside bar / outside bar
          if (c.high <= p.high && c.low >= p.low) patterns.push({ idx:i, type:"Inside Bar", bias:"neutral", strength:1 });
          if (c.high >= p.high && c.low <= p.low && U.body(c) > U.body(p)) patterns.push({ idx:i, type:"Outside Bar", bias: U.isBull(c)?"bullish":"bearish", strength:2 });
        }
        return patterns.slice(-120);
      },
      detectChartPatterns: function(data, params) {
        var U = ROOT.utils;
        var patterns = [];
        var n = ((params && params.sensitivity) || 2) * 3 + 2;
        var sim = 0.025 * ((params && params.sensitivity) || 2);
        var highs = U.pivotHighs(data, n);
        var lows = U.pivotLows(data, n);
        function similar(a,b,tol){ return Math.abs(a-b)/(((a+b)/2)||1) < tol; }
        for (var i=0;i+1<highs.length;i++){ var A=highs[i],B=highs[i+1]; if (similar(A.price,B.price,sim) && B.idx-A.idx>5){ var v=lows.find(function(l){return l.idx>A.idx&&l.idx<B.idx;}); if(v) patterns.push({ type:"Double Top", bias:"bearish", strength:4, neckline:v.price, target:v.price-(A.price-v.price), startIdx:A.idx, endIdx:B.idx }); }}
        for (var j=0;j+1<lows.length;j++){ var A2=lows[j],B2=lows[j+1]; if (similar(A2.price,B2.price,sim) && B2.idx-A2.idx>5){ var pk=highs.find(function(h){return h.idx>A2.idx&&h.idx<B2.idx;}); if(pk) patterns.push({ type:"Double Bottom", bias:"bullish", strength:4, neckline:pk.price, target:pk.price+(pk.price-A2.price), startIdx:A2.idx, endIdx:B2.idx }); }}
        for (var k=0;k+2<highs.length;k++){ var L=highs[k],H=highs[k+1],R=highs[k+2]; if(H.price>L.price*1.02 && H.price>R.price*1.02 && similar(L.price,R.price,sim*2) && H.idx>L.idx && R.idx>H.idx){ var nL=lows.find(function(l){return l.idx>L.idx&&l.idx<H.idx;}); var nR=lows.find(function(l){return l.idx>H.idx&&l.idx<R.idx;}); if(nL&&nR){ var neck=(nL.price+nR.price)/2; patterns.push({ type:"Head & Shoulders", bias:"bearish", strength:5, neckline:neck, target:neck-(H.price-neck), startIdx:L.idx, endIdx:R.idx }); } }}
        for (var m=0;m+2<lows.length;m++){ var L2=lows[m],H2=lows[m+1],R2=lows[m+2]; if(H2.price<L2.price*0.98 && H2.price<R2.price*0.98 && similar(L2.price,R2.price,sim*2) && H2.idx>L2.idx && R2.idx>H2.idx){ var nL2=highs.find(function(h){return h.idx>L2.idx&&h.idx<H2.idx;}); var nR2=highs.find(function(h){return h.idx>H2.idx&&h.idx<R2.idx;}); if(nL2&&nR2){ var neck2=(nL2.price+nR2.price)/2; patterns.push({ type:"Inv H&S", bias:"bullish", strength:5, neckline:neck2, target:neck2+(neck2-H2.price), startIdx:L2.idx, endIdx:R2.idx }); } }}
        // Ascending / Descending triangles
        for (var t=0;t+2<lows.length;t++){ var l1=lows[t],l2=lows[t+1],l3=lows[t+2]; if(l2.price>l1.price && l3.price>l2.price){ var inR=highs.filter(function(h){return h.idx>=l1.idx&&h.idx<=l3.idx;}); if(inR.length>=2){ var res=U.avg(inR.map(function(h){return h.price;})); if(inR.every(function(h){return similar(h.price,res,sim*2);})){ patterns.push({ type:"Ascending Triangle", bias:"bullish", strength:4, startIdx:l1.idx, endIdx:l3.idx, target:res+(res-l1.price), neckline:res }); } } } }
        for (var t2=0;t2+2<highs.length;t2++){ var h1=highs[t2],h2=highs[t2+1],h3=highs[t2+2]; if(h2.price<h1.price && h3.price<h2.price){ var inR2=lows.filter(function(l){return l.idx>=h1.idx&&l.idx<=h3.idx;}); if(inR2.length>=2){ var sup=U.avg(inR2.map(function(l){return l.price;})); if(inR2.every(function(l){return similar(l.price,sup,sim*2);})){ patterns.push({ type:"Descending Triangle", bias:"bearish", strength:4, startIdx:h1.idx, endIdx:h3.idx, target:sup-(h1.price-sup), neckline:sup }); } } } }
        // Rising / Falling wedges
        for (var w=0; w+1<highs.length && w+1<lows.length; w++){ var H1=highs[w],H2=highs[w+1],L1=lows[w],L2=lows[w+1]; if(H2.price>H1.price && L2.price>L1.price && (L2.price-L1.price)/(L2.idx-L1.idx||1) > (H2.price-H1.price)/(H2.idx-H1.idx+0.01)) patterns.push({ type:"Rising Wedge", bias:"bearish", strength:3, startIdx:Math.min(H1.idx,L1.idx), endIdx:Math.max(H2.idx,L2.idx) }); }
        for (var w2=0; w2+1<highs.length && w2+1<lows.length; w2++){ var HH1=highs[w2],HH2=highs[w2+1],LL1=lows[w2],LL2=lows[w2+1]; if(HH2.price<HH1.price && LL2.price<LL1.price && Math.abs((HH2.price-HH1.price)/(HH2.idx-HH1.idx||1)) < Math.abs((LL2.price-LL1.price)/(LL2.idx-LL1.idx+0.01))) patterns.push({ type:"Falling Wedge", bias:"bullish", strength:3, startIdx:Math.min(HH1.idx,LL1.idx), endIdx:Math.max(HH2.idx,LL2.idx) }); }
        return patterns.slice(-12);
      },
      detectSRZones: function(data, params) {
        var U = ROOT.utils;
        var zones = [];
        var sens = ((params && params.sensitivity) || 2);
        var n = sens * 2 + 3;
        var merge = 0.015 * sens;
        function add(price, type) {
          var ex = zones.find(function(z){ return z.type === type && Math.abs(z.price-price)/(((z.price+price)/2)||1) < merge; });
          if (ex) { ex.strength++; ex.price = (ex.price + price) / 2; }
          else zones.push({ price: price, type: type, strength: 1 });
        }
        U.pivotHighs(data, n).forEach(function(h){ add(h.price, "resistance"); });
        U.pivotLows(data, n).forEach(function(l){ add(l.price, "support"); });
        return zones.sort(function(a,b){ return b.strength - a.strength; }).slice(0, 10);
      },
      detectSMC: function(data, atr) {
        var U = ROOT.utils; var concepts = [];
        for (var i=3;i<data.length;i++){ var rng=data.slice(i,Math.min(i+5,data.length)); var drop=rng[0].close-rng[rng.length-1].close; var rise=rng[rng.length-1].close-rng[0].close; var a=atr[i]||0.001; if(drop>a*2 && U.isBull(data[i-1])) concepts.push({ type:"Bearish OB", idx:i-1, high:data[i-1].high, low:data[i-1].low, bias:"bearish" }); if(rise>a*2 && U.isBear(data[i-1])) concepts.push({ type:"Bullish OB", idx:i-1, high:data[i-1].high, low:data[i-1].low, bias:"bullish" }); }
        for (var j=1;j<data.length-1;j++){ var prev=data[j-1], next=data[j+1]; if(next.low>prev.high) concepts.push({ type:"Bullish FVG", idx:j, top:next.low, bottom:prev.high, bias:"bullish" }); if(next.high<prev.low) concepts.push({ type:"Bearish FVG", idx:j, top:prev.low, bottom:next.high, bias:"bearish" }); }
        return concepts.slice(-30);
      },
      detectMarketStructure: function(data) {
        var U=ROOT.utils; var structure=[]; var highs=U.pivotHighs(data,3); var lows=U.pivotLows(data,3);
        for (var i=1;i<highs.length;i++){ if(highs[i].price>highs[i-1].price) structure.push({ type:"BOS", bias:"bullish", idx:highs[i].idx, price:highs[i].price }); else if(highs[i].price<highs[i-1].price) structure.push({ type:"CHOCH", bias:"bearish", idx:highs[i].idx, price:highs[i].price }); }
        for (var j=1;j<lows.length;j++){ if(lows[j].price<lows[j-1].price) structure.push({ type:"BOS", bias:"bearish", idx:lows[j].idx, price:lows[j].price }); else if(lows[j].price>lows[j-1].price) structure.push({ type:"CHOCH", bias:"bullish", idx:lows[j].idx, price:lows[j].price }); }
        return structure.slice(-16);
      },
      behavior: function(data, rsiArr, atrArr) {
        var U=ROOT.utils; var last=data.length-1; var closes=data.map(function(c){return c.close;});
        function slope(period){ if(closes.length<period) return 0; var x=[],y=closes.slice(-period); for(var i=0;i<period;i++) x.push(i); var mx=U.avg(x), my=U.avg(y), num=0,den=0; for(var j=0;j<period;j++){ num+=(x[j]-mx)*(y[j]-my); den+=(x[j]-mx)*(x[j]-mx);} return den===0?0:num/den; }
        var sl20=slope(20), sl5=slope(5); var trend = sl20>0&&sl5>0?"Uptrend":(sl20<0&&sl5<0?"Downtrend":"Sideways");
        var atrVal=atrArr[last]||0; var atrSlice=atrArr.filter(Boolean).slice(-20); var avgAtr=U.avg(atrSlice)||atrVal||1;
        var adxProxy = Math.min(60, Math.max(10, Math.abs(sl20)/(avgAtr||1)*5000));
        var trendStrength = adxProxy>40?"Very Strong":adxProxy>25?"Strong":adxProxy>20?"Moderate":"Weak";
        var rsiVal=rsiArr[last]||50; var momentum=rsiVal>70?"Overbought":rsiVal>55?"Bullish":rsiVal<30?"Oversold":rsiVal<45?"Bearish":"Neutral";
        var volatility = atrVal>avgAtr*1.5?"High":atrVal>avgAtr*1.2?"Elevated":atrVal<avgAtr*0.7?"Low":"Normal";
        var prev = closes[Math.max(0,last-50)] || closes[0] || 1;
        var pc50=(closes[last]-prev)/prev;
        var phase="Consolidation"; if(trend==="Uptrend"&&adxProxy>25&&rsiVal>50) phase="Markup"; else if(trend==="Downtrend"&&adxProxy>25&&rsiVal<50) phase="Markdown"; else if(Math.abs(pc50)<0.02&&volatility==="Low") phase="Accumulation"; else if(Math.abs(pc50)<0.02&&volatility==="Low"&&rsiVal>60) phase="Distribution";
        var score=0; if(trend==="Uptrend") score+=2; if(trend==="Downtrend") score-=2; if(rsiVal>55) score++; if(rsiVal<45) score--; var bias=score>=3?"Strong Bullish":score>=1?"Bullish":score<=-3?"Strong Bearish":score<=-1?"Bearish":"Neutral";
        return { trend:trend, trendStrength:trendStrength, momentum:momentum, volatility:volatility, phase:phase, bias:bias, adx:adxProxy.toFixed(1), rsi:rsiVal.toFixed(1) };
      }
    },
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
        if (!params.showEMAs && !params.showTrendLines) return;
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
          const tag = d.contract?.contract === 'Reset Call' ? 'RESET CALL' : d.contract?.contract === 'Reset Put' ? 'RESET PUT' : (isRise ? 'RISE' : 'FALL');
          const durObj = (d.duration && d.duration.primary) ? d.duration : d.plannedDuration;
          const durTxt = (durObj && durObj.primary && durObj.primary.label) ? durObj.primary.label : '';
          ctx.fillText(tag, x - 18, isRise ? y + 12 : y - 12);
          if (durTxt) { ctx.font = '9px Arial'; ctx.fillStyle = '#dbe7ff'; ctx.fillText('Duration: ' + durTxt, x - 24, isRise ? y + 24 : y - 24); }
        }
      },
      drawTradeOverlay: function(ctx, S, pad, spacing, yFunc, start, end, p) {
        var decisions = S.decisions || []; var candles = S.candles || [];
        // show recent confirmed trades as overlays
        var shown = 0;
        for (var i = Math.min(end-1, decisions.length-1); i >= Math.max(start, 55) && shown < 4; i--) {
          var d = decisions[i]; if (!d || d.state !== 'ENTRY_CONFIRMED') continue;
          var c = candles[i]; if (!c) continue; shown++;
          var x = pad + (i-start)*spacing + spacing/2;
          var isRise = d.decision === 'RISE ENTRY';
          var entry = d.entryPrice != null ? d.entryPrice : c.close;
          var inv = d.invalidation;
          var durBars = (d.duration && d.duration.primary && d.duration.primary.bars) ? d.duration.primary.bars : 3;
          var x2 = pad + (Math.min(end-1, i + durBars) - start)*spacing + spacing/2;
          var yEntry = yFunc(entry);
          // duration box
          ctx.save();
          ctx.fillStyle = isRise ? 'rgba(0,200,81,0.06)' : 'rgba(255,77,79,0.06)';
          ctx.strokeStyle = isRise ? 'rgba(0,200,81,0.35)' : 'rgba(255,77,79,0.35)';
          ctx.lineWidth = 1;
          var top = yFunc(Math.max(entry, inv!=null?inv:entry));
          var bot = yFunc(Math.min(entry, inv!=null?inv:entry));
          if (Math.abs(bot-top) < 8) { top = yEntry-10; bot = yEntry+10; }
          ctx.fillRect(x, Math.min(top,bot), Math.max(10,x2-x), Math.abs(bot-top));
          ctx.strokeRect(x, Math.min(top,bot), Math.max(10,x2-x), Math.abs(bot-top));
          // entry line
          ctx.strokeStyle = isRise ? '#00c851' : '#ff4d4f'; ctx.setLineDash([4,3]);
          ctx.beginPath(); ctx.moveTo(x, yEntry); ctx.lineTo(x2, yEntry); ctx.stroke(); ctx.setLineDash([]);
          ctx.fillStyle = isRise ? '#00c851' : '#ff4d4f'; ctx.font='9px monospace'; ctx.textAlign='left';
          ctx.fillText('ENTRY '+Number(entry).toFixed(5), x+4, yEntry-3);
          // invalidation
          if (inv != null) {
            var yInv = yFunc(inv);
            ctx.strokeStyle = '#f59e0b'; ctx.setLineDash([3,3]);
            ctx.beginPath(); ctx.moveTo(x, yInv); ctx.lineTo(x2, yInv); ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = '#f59e0b'; ctx.fillText('INV '+Number(inv).toFixed(5), x+4, yInv+10);
          }
          // reset marker
          var ct = (d.contract && d.contract.contractType) || '';
          if (p.showResetZones && (ct === 'RESETCALL' || ct === 'RESETPUT')) {
            ctx.fillStyle = '#22d3ee'; ctx.font='bold 9px monospace';
            ctx.fillText('RESET WINDOW', x+4, Math.min(top,bot)+12);
          }
          // duration label
          ctx.fillStyle = '#cbd5e1';
          ctx.fillText((d.duration&&d.duration.primary&&d.duration.primary.label)||(''+durBars+' candles'), x2+4, yEntry+3);
          ctx.restore();
        }
      },
      drawAetherOverlays: function(ctx, S, pad, spacing, yFunc, start, end, p) {
        var candles = S.candles || [];
        function xAt(i){ return pad + (i-start)*spacing + spacing/2; }
        if (p.showSRZones && S.aetherSRZones) {
          ctx.save();
          var xR = pad + (end-start)*spacing;
          for (var z=0; z<S.aetherSRZones.length; z++) {
            var zone=S.aetherSRZones[z]; var y=yFunc(zone.price);
            var isSup = zone.type==='support';
            ctx.strokeStyle = isSup ? 'rgba(0,255,157,0.35)' : 'rgba(255,61,110,0.35)';
            ctx.lineWidth = Math.min(2.5, 0.8 + (zone.strength||1)*0.3);
            ctx.setLineDash([4,4]); ctx.beginPath(); ctx.moveTo(pad,y); ctx.lineTo(xR,y); ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = isSup ? 'rgba(0,255,157,0.7)' : 'rgba(255,61,110,0.7)';
            ctx.font='8px monospace'; ctx.textAlign='right';
            ctx.fillText((isSup?'S ':'R ')+Number(zone.price).toFixed(4)+' ('+(zone.strength||1)+')', xR-4, y-3);
          }
          ctx.restore();
        }
        if (p.showCandlestickPatterns && S.aetherPatterns) {
          ctx.save(); ctx.font='9px Inter, Arial, sans-serif'; ctx.textAlign='center';
          // group by index, show strongest
          var byIdx={};
          for (var i=0;i<S.aetherPatterns.length;i++){ var pat=S.aetherPatterns[i]; if(pat.idx<start||pat.idx>=end) continue; (byIdx[pat.idx]=byIdx[pat.idx]||[]).push(pat); }
          Object.keys(byIdx).forEach(function(k){
            var idx=+k; var c=candles[idx]; if(!c) return; var list=byIdx[k].sort(function(a,b){return (b.strength||0)-(a.strength||0);});
            var best=list[0]; var x=xAt(idx); var bull=best.bias==='bullish'; var neutral=best.bias==='neutral';
            var y=bull?yFunc(c.low)+16:yFunc(c.high)-8;
            ctx.fillStyle=neutral?'#fbbf24':(bull?'#00c176':'#ff4d4f');
            ctx.fillText((bull?'▲ ':neutral?'◆ ':'▼ ')+best.type, x, y);
          });
          ctx.restore();
        }
        if (p.showChartPatterns && S.aetherChartPatterns) {
          ctx.save();
          for (var j=0;j<S.aetherChartPatterns.length;j++) {
            var cp=S.aetherChartPatterns[j]; if (cp.endIdx<start||cp.startIdx>=(end+20)) continue;
            var x1=xAt(Math.max(start,cp.startIdx)); var x2=xAt(Math.min(end-1,cp.endIdx||cp.startIdx+10));
            var col = cp.bias==='bullish'?'rgba(0,255,157,0.8)':cp.bias==='bearish'?'rgba(255,61,110,0.8)':'rgba(255,235,59,0.8)';
            var top=20,bottom=60;
            if (cp.neckline!=null) {
              var tY = cp.target!=null ? yFunc(cp.target) : yFunc(cp.neckline);
              var nY = yFunc(cp.neckline);
              top=Math.min(tY,nY)-6; bottom=Math.max(tY,nY)+6;
            } else if (candles[cp.startIdx]) {
              var sl=candles.slice(Math.max(0,cp.startIdx), Math.min(candles.length,(cp.endIdx||cp.startIdx)+1));
              if (sl.length){ top=yFunc(Math.max.apply(null,sl.map(function(c){return c.high;}))); bottom=yFunc(Math.min.apply(null,sl.map(function(c){return c.low;}))); }
            }
            ctx.strokeStyle=col; ctx.lineWidth=1.2; ctx.setLineDash([6,3]); ctx.strokeRect(x1, top, Math.max(10,x2-x1), Math.max(10,bottom-top)); ctx.setLineDash([]);
            if (cp.neckline!=null) {
              var ny=yFunc(cp.neckline); ctx.strokeStyle=col; ctx.lineWidth=1; ctx.setLineDash([3,3]); ctx.beginPath(); ctx.moveTo(x1,ny); ctx.lineTo(x2+spacing*5,ny); ctx.stroke(); ctx.setLineDash([]);
            }
            if (cp.target!=null) {
              var ty=yFunc(cp.target); ctx.strokeStyle='rgba(255,215,0,0.75)'; ctx.lineWidth=1; ctx.setLineDash([2,4]); ctx.beginPath(); ctx.moveTo(x2,ty); ctx.lineTo(x2+spacing*8,ty); ctx.stroke(); ctx.setLineDash([]);
              ctx.fillStyle='rgba(255,215,0,0.95)'; ctx.font='8px monospace'; ctx.textAlign='left'; ctx.fillText('T '+Number(cp.target).toFixed(4), x2+spacing*8+2, ty+3);
            }
            ctx.fillStyle=col; ctx.font='bold 10px monospace'; ctx.textAlign='left'; ctx.fillText((cp.bias==='bullish'?'▲ ':cp.bias==='bearish'?'▼ ':'◆ ')+cp.type, x1+3, top-5);
          }
          ctx.restore();
        }
        if (p.showSMC && S.aetherSMC) {
          ctx.save();
          for (var k=0;k<S.aetherSMC.length;k++) {
            var sm=S.aetherSMC[k]; if (sm.idx==null || sm.idx<start-5||sm.idx>=end+5) continue;
            var x=xAt(Math.max(start, Math.min(end-1, sm.idx)));
            if ((sm.type==='Bullish OB'||sm.type==='Bearish OB') && sm.high!=null && sm.low!=null) {
              var y1=yFunc(sm.high), y2=yFunc(sm.low);
              ctx.fillStyle=sm.bias==='bullish'?'rgba(0,193,118,0.10)':'rgba(255,77,79,0.10)';
              ctx.fillRect(x-spacing*2, Math.min(y1,y2), spacing*4, Math.abs(y2-y1)||2);
              ctx.strokeStyle=sm.bias==='bullish'?'rgba(0,193,118,0.35)':'rgba(255,77,79,0.35)'; ctx.strokeRect(x-spacing*2, Math.min(y1,y2), spacing*4, Math.abs(y2-y1)||2);
              ctx.fillStyle=sm.bias==='bullish'?'#00c176':'#ff4d4f'; ctx.font='8px monospace'; ctx.textAlign='left'; ctx.fillText(sm.type, x+spacing*2+2, Math.min(y1,y2)+10);
            } else if ((sm.type==='Bullish FVG'||sm.type==='Bearish FVG') && sm.top!=null && sm.bottom!=null) {
              var yy1=yFunc(sm.top), yy2=yFunc(sm.bottom);
              ctx.fillStyle=sm.bias==='bullish'?'rgba(34,211,238,0.08)':'rgba(251,146,60,0.08)';
              ctx.fillRect(x-spacing*1.5, Math.min(yy1,yy2), spacing*10, Math.abs(yy2-yy1)||2);
              ctx.fillStyle=sm.bias==='bullish'?'rgba(34,211,238,0.8)':'rgba(251,146,60,0.8)'; ctx.font='8px monospace'; ctx.textAlign='left'; ctx.fillText('FVG', x+2, Math.min(yy1,yy2)+9);
            } else if ((sm.type==='BOS'||sm.type==='CHOCH') && sm.price!=null && sm.idx>=start && sm.idx<end) {
              var yms=yFunc(sm.price); ctx.fillStyle=sm.bias==='bullish'?'#00c176':'#ff4d4f'; ctx.font='bold 8px monospace'; ctx.textAlign='center'; ctx.fillText(sm.type, x, sm.bias==='bullish'?yms-8:yms+14);
            }
          }
          ctx.restore();
        }
        if (p.showMarketStructure && S.aetherMS) {
          ctx.save(); ctx.font='9px Inter, Arial, sans-serif'; ctx.textAlign='center';
          for (var m=0;m<S.aetherMS.length;m++) {
            var ms=S.aetherMS[m]; if (ms.idx<start||ms.idx>=end) continue;
            var xm=xAt(ms.idx); var ym=yFunc(ms.price);
            ctx.fillStyle=ms.bias==='bullish'?'#00c176':'#ff4d4f';
            ctx.fillText(ms.type, xm, ms.bias==='bullish'?ym-10:ym+14);
          }
          ctx.restore();
        }
        if (p.showBehaviorPanel && S.aetherBehavior) {
          this.drawBehaviorPanel(ctx, S.aetherBehavior, pad);
        }
      },
      drawBehaviorPanel: function(ctx, b, chartPad) {
        var canvasW = (ctx.canvas && (ctx.canvas.clientWidth || ctx.canvas.width)) || 1200;
        var compact = canvasW < 1100;
        var pw = compact ? 190 : 220, ph = compact ? 168 : 190;
        var rightPad = canvasW < 768 ? 64 : 88;
        var px = Math.max(12, canvasW - pw - rightPad);
        var py = Math.max(12, (chartPad || 12) + 8);
        ctx.save();
        ctx.fillStyle='rgba(8,10,24,0.9)'; ctx.strokeStyle='rgba(0,245,255,0.25)'; ctx.lineWidth=1;
        this.roundRect(ctx, px, py, pw, ph, 8); ctx.fill(); ctx.stroke();
        ctx.fillStyle='#00f5ff'; ctx.font='bold 9px monospace'; ctx.textAlign='left';
        ctx.fillText('◈ AETHER MARKET BEHAVIOR', px+8, py+14);
        var rows=[['Trend',b.trend],['Strength',b.trendStrength],['Momentum',b.momentum],['Volatility',b.volatility],['Phase',b.phase],['Bias',b.bias],['ADX~',b.adx],['RSI',b.rsi]];
        var rowH = compact ? 16 : 18;
        rows.forEach(function(row,idx){
          var y=py+28+idx*rowH;
          ctx.fillStyle='rgba(255,255,255,0.45)'; ctx.font='8px monospace'; ctx.fillText(row[0], px+8, y);
          var val=String(row[1]);
          var col = /Bullish|Uptrend|Strong|Very Strong|Markup|Accumulation/.test(val)?'#00ff9d':/Bearish|Downtrend|Weak|Markdown|Distribution|High|Overbought/.test(val)?'#ff3d6e':'#fbbf24';
          ctx.fillStyle=col; ctx.font='bold 8px monospace'; ctx.fillText(val, px+90, y);
        });
        ctx.restore();
      },
      drawDirectionPane: function(ctx, S, p, start, end, pad, spacing, w2) {
        var cache = S.cache || {};
        var closes = cache.closes || [];
        var emaFast = cache.emaFast || [];
        var emaSlow = cache.emaSlow || [];
        var rsi = cache.rsi || [];
        var atr = cache.atr || [];
        var roc = cache.roc || [];
        var flow = new Array(closes.length).fill(null);
        for (var i=0;i<closes.length;i++) {
          var ef=emaFast[i], es=emaSlow[i], a=atr[i]||1e-9, price=closes[i];
          if (ef==null||es==null||price==null) continue;
          var spread=((ef-es)/a)*18;
          var slope = i>0 && emaFast[i-1]!=null && emaSlow[i-1]!=null ? (((ef-es)-(emaFast[i-1]-emaSlow[i-1]))/a)*55 : 0;
          var pb=((price-ef)/a)*10;
          var r=((rsi[i]!=null?rsi[i]:50)-50)*0.9;
          var ro=Math.max(-25, Math.min(25, (roc[i]||0)*10));
          flow[i]=Math.max(-100, Math.min(100, spread+slope+pb+r+ro));
        }
        var sig=[]; var k=2/14; var prev=null;
        for (var j=0;j<flow.length;j++){ var v=flow[j]==null?prev:flow[j]; if(v==null){sig.push(null);continue;} prev = prev==null?v:(v*k+prev*(1-k)); sig.push(prev); }
        var xL=w2.x, xR=w2.x+w2.width, yT=w2.y, yB=w2.y+w2.height;
        var vals=[]; for (var vi=start;vi<end;vi++){ if(flow[vi]!=null) vals.push(flow[vi]); if(sig[vi]!=null) vals.push(sig[vi]); }
        var lo=-60, hi=60; if(vals.length){ lo=Math.min.apply(null,vals); hi=Math.max.apply(null,vals); var pv=Math.max(12,(hi-lo)*0.18); lo=Math.min(-30,lo-pv); hi=Math.max(30,hi+pv);} var range=(hi-lo)||1;
        function yMap(v){ return yT + (hi-v)/range*w2.height; }
        function xAt(i){ return pad + (i-start)*spacing + spacing/2; }
        var midY=yMap(0);
        ctx.save();
        ctx.fillStyle='rgba(0,193,118,0.06)'; ctx.fillRect(xL,yT,w2.width,Math.max(0,midY-yT));
        ctx.fillStyle='rgba(255,77,79,0.06)'; ctx.fillRect(xL,midY,w2.width,Math.max(0,yB-midY));
        ctx.strokeStyle='rgba(255,255,255,0.08)'; ctx.lineWidth=1; ctx.setLineDash([4,4]);
        [60,30,0,-30,-60].forEach(function(level){ if(level<lo||level>hi) return; var y=yMap(level); ctx.beginPath(); ctx.moveTo(xL,y); ctx.lineTo(xR,y); ctx.stroke(); ctx.fillStyle='rgba(148,163,184,0.55)'; ctx.font='9px Inter, Arial, sans-serif'; ctx.textAlign='right'; ctx.fillText(String(level), xR-4, y-2); });
        ctx.setLineDash([]);
        ctx.strokeStyle='rgba(251,191,36,0.55)'; ctx.beginPath(); ctx.moveTo(xL,midY); ctx.lineTo(xR,midY); ctx.stroke();
        // hist
        for (var h=start; h<end; h++){ var fv=flow[h], sv=sig[h]; if(fv==null||sv==null) continue; var hv=fv-sv; var x=xAt(h), y0=yMap(0), yv=yMap(hv); ctx.fillStyle=hv>=0?'rgba(0,193,118,0.45)':'rgba(255,77,79,0.45)'; var bw=Math.max(2, spacing*0.6); ctx.fillRect(x-bw/2, Math.min(y0,yv), bw, Math.abs(yv-y0)||1); }
        // signal
        ctx.strokeStyle='#a78bfa'; ctx.lineWidth=1.4; ctx.beginPath(); var started=false; for (var sidx=start;sidx<end;sidx++){ var sv2=sig[sidx]; if(sv2==null) continue; var xs=xAt(sidx), ys=yMap(sv2); if(!started){ctx.moveTo(xs,ys); started=true;} else ctx.lineTo(xs,ys);} ctx.stroke();
        // flow
        ctx.strokeStyle='#22d3ee'; ctx.lineWidth=2; ctx.beginPath(); started=false; for (var fidx=start;fidx<end;fidx++){ var fv2=flow[fidx]; if(fv2==null) continue; var xf=xAt(fidx), yf=yMap(fv2); if(!started){ctx.moveTo(xf,yf); started=true;} else ctx.lineTo(xf,yf);} ctx.stroke();
        var last = end-1; while(last>=start && flow[last]==null) last--; var lv=flow[last]||0, ls=sig[last]||0; var dir=(lv>8 && lv>=ls)?'BULLISH':(lv<-8 && lv<=ls)?'BEARISH':'NEUTRAL'; var col=dir==='BULLISH'?'#00c176':dir==='BEARISH'?'#ff4d4f':'#fbbf24';
        ctx.fillStyle='#9fb0c7'; ctx.font='bold 11px Inter, Arial, sans-serif'; ctx.textAlign='left'; ctx.fillText('AETHER-MIE DIRECTION FLOW (W2)', xL+8, yT+14);
        ctx.textAlign='right'; ctx.fillStyle=col; ctx.font='bold 12px Inter, Arial, sans-serif'; ctx.fillText(dir+'  '+lv.toFixed(1), xR-8, yT+14);
        ctx.textAlign='left'; ctx.font='10px Inter, Arial, sans-serif'; ctx.fillStyle='#22d3ee'; ctx.fillText('Flow', xL+8, yB-8); ctx.fillStyle='#a78bfa'; ctx.fillText('Signal', xL+44, yB-8); ctx.fillStyle='#94a3b8'; ctx.fillText('Hist = momentum shift', xL+90, yB-8);
        ctx.restore();
      },
      drawDashboard(ctx, pad, spacing, end, start, params, decision, mods, backtest) {
        if (!params.showDashboard || !decision) return;
        const W = params.dashboardWidth || 340;
        const H = 430;
        const x = pad + 10, y = 10;
        ctx.save();
        ctx.fillStyle = 'rgba(8,14,24,0.88)';
        ctx.strokeStyle = 'rgba(255,69,0,0.35)';
        ctx.lineWidth = 1;
        this.roundRect(ctx, x, y, W, H, 10); ctx.fill(); ctx.stroke();

        const line = (txt, yy, color='#dbe7ff', font='11px Arial') => { ctx.fillStyle=color; ctx.font=font; ctx.fillText(txt, x+10, yy); };
        line('ALGocdk Aether-MIE (Rise/Reset)', y+18, '#FF4500', 'bold 13px Arial');
        line(`Decision: ${decision.decision}`, y+36, decision.decision==='RISE ENTRY'?'#00c851':decision.decision==='FALL ENTRY'?'#ff4d4f':'#ffd166', 'bold 12px Arial');
        line(`State: ${decision.state} | Score: ${decision.score}/100 | Conf: ${decision.confidence ?? '-'}%`, y+52, '#9fb3c8');
        line(`Regime: ${mods.regime?.regime || '-'}`, y+68);
        line(`Trend: ${mods.trend?.trend || '-'}`, y+84);
        line(`Structure: ${mods.structure?.bias || '-'}  Vol: ${mods.volatility?.state || '-'}`, y+100);
        line(`RSI: ${ROOT.utils.fmt(mods.momentum?.rsi,1)}  MACD: ${ROOT.utils.fmt(mods.momentum?.macd?.h,5)}`, y+116);
        line(`MTF: ${mods.mtf?.available ? mods.mtf.alignment : 'unavailable'}`, y+132);
        line(`Setup: ${decision.setup?.type || 'none'} ${decision.setup?.confirmed?'(confirmed)':'(developing)'}`, y+148);
        line(`Contract: ${(decision.contract && decision.contract.contract) || 'None'}${decision.contract && decision.contract.contractType ? ' ['+decision.contract.contractType+']' : ''}`, y+164, '#7dd3fc');
        line(`Entry timing: ${decision.entryTiming?.label || '-'}`, y+180, decision.entryTiming?.status==='ENTER_NOW'?'#b9f6ca':'#ffd166');
        if (decision.entryPrice != null) line(`Entry: ${ROOT.utils.fmt(decision.entryPrice)}  Inv: ${ROOT.utils.fmt(decision.invalidation)}`, y+196, '#b9f6ca');
        else line(`Invalidation ref: ${ROOT.utils.fmt(decision.invalidation)}`, y+196, '#9fb3c8');
        const durObj = decision.duration?.primary ? decision.duration : decision.plannedDuration;
        const dur = durObj?.primary?.label || 'WAIT - no duration';
        const alts = (durObj?.alternatives||[]).map(a=>a.label).join(', ');
        line(`Suggested duration: ${dur}${decision.duration?.primary ? '' : (durObj?.primary ? ' (if confirmed)' : '')}`, y+212, durObj?.primary ? '#00e5ff' : '#9fb3c8');
        if (alts) line(`Alternatives: ${alts}`, y+228, '#9fb3c8');
        const ns = mods.zones?.nearestSupply, nd = mods.zones?.nearestDemand;
        line(`Supply: ${ns ? ROOT.utils.fmt(ns.bottom)+'-'+ROOT.utils.fmt(ns.top) : '-'}`, y+244, '#ff9999');
        line(`Demand: ${nd ? ROOT.utils.fmt(nd.bottom)+'-'+ROOT.utils.fmt(nd.top) : '-'}`, y+260, '#99ffcc');
        const beh = mods.behavior || {};
        line(`Aether: ${beh.bias || '-'} | Phase ${beh.phase || '-'} | ADX ${beh.adx || '-'}`, y+276, '#c4b5fd');
        line(`Gates: conf>=${params.minConfidence||0}% mtf=${params.requireMTFAligned?'required':'off'} best=${params.onlyBestSetup?'on':'off'}`, y+292, '#9fb3c8');
        line(`Session UTC ${params.sessionStartHourUTC ?? 0}-${params.sessionEndHourUTC ?? 23} | 1-signal=${params.oneSignalAtATime?'on':'off'}`, y+308, '#9fb3c8');
        if (params.showBacktest && backtest) {
          line(`Backtest (${backtest.total}): 1b ${backtest.winRate1.toFixed(1)}% | 2b ${backtest.winRate2.toFixed(1)}% | R${backtest.rise}/F${backtest.fall}`, y+328, '#ffd166');
        }
        if (params.showExplanations) {
          ctx.fillStyle = '#c7d7ee'; ctx.font = '10px Arial';
          const txt = (decision.explanation || '').slice(0, 320);
          this.wrapText(ctx, txt, x+10, y+348, W-20, 14);
        }
        ctx.fillStyle = '#94a3b8'; ctx.font = '9px Arial';
        ctx.fillText('Heuristic only. Confirm on your platform before trading.', x+10, y+H-8);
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
    var MIE = this.MIE;
    ROOT = MIE;
    const U = ROOT.utils;
    const p = { ...this.defaultParams, ...(params || {}) };
    const candles = ROOT.dataManager.normalize(data);
    const n = candles.length;
    const out = new Array(n).fill(null);
    if (n < 60) {
      this._mie = { candles, cache: { closes: candles.map(c=>c.close), emaFast:[],emaMid:[],emaSlow:[],rsi:[],atr:[],macd:{macd:[],signal:[],hist:[]},bb:null,roc:[],swingsH:[],swingsL:[] }, decisions: out.map(()=>null), analysisByIdx: [], backtest: null, params: p, lastDecision: null, structureEvents:[], swingHighs:[], swingLows:[], aetherPatterns:[], aetherChartPatterns:[], aetherSMC:[], aetherMS:[] };
      this._last = { decisions: [], analysisByIdx: [], params: p, candlesLen: n };
      return out;
    }

    const cache = ROOT.dataManager.buildCache(candles, p);
    const decisions = new Array(n).fill(null);
    const analysisByIdx = new Array(n).fill(null);
    let lastConfirmedIdx = -999;
    let confirmedCount = 0;
    let cooldownUntil = -1;

    // analyze each bar; for performance, do full module work every bar but zones use lookback windows.
    for (let i = 55; i < n; i++) {
      const structure = ROOT.structureEngine.analyze(cache, p, i);
      const zones = ROOT.zoneEngine.analyze(cache, p, i);
      const inDemand = !!(zones.nearestDemand && candles[i].low <= zones.nearestDemand.top && candles[i].high >= zones.nearestDemand.bottom);
      const inSupply = !!(zones.nearestSupply && candles[i].low <= zones.nearestSupply.top && candles[i].high >= zones.nearestSupply.bottom);
      const liquidity = ROOT.liquidityEngine.analyze(cache, p, i, zones);
      const pa = ROOT.priceActionEngine.analyze(cache, p, i, { inDemand, inSupply });
      const trend = ROOT.trendEngine.analyze(cache, p, i);
      const momentum = ROOT.momentumEngine.analyze(cache, p, i);
      const volatility = ROOT.volatilityEngine.analyze(cache, p, i);
      const breakout = ROOT.breakoutReversalEngine.analyze(cache, p, i, structure, zones, momentum, pa);
      const regime = ROOT.regimeClassifier.classify(cache, p, i, trend, volatility, structure, momentum);
      const mtf = ROOT.mtfEngine.analyze(cache, p, i);

      // Aether behavior context (modern fusion)
      const behavior = MIE.aetherEngine ? MIE.aetherEngine.behavior(candles.slice(0, i+1), cache.rsi.slice(0,i+1), cache.atr.slice(0,i+1)) : null;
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
        mtf: { ...mtf, bias: mtf.alignment === 'bullish_aligned' ? 'bullish' : mtf.alignment === 'bearish_aligned' ? 'bearish' : 'neutral', score: mtf.available ? 70 : 20 },
        behavior
      };

      let decision = ROOT.decisionEngine.decide(cache, p, i, mods);
      // cooldown for confirmed entries
      var _sigKeyNow = (candles[i] && candles[i].time != null) ? ('t:' + String(candles[i].time)) : ('i:' + String(i));
      var _persistedNow = !!(this._state.confirmedSignals[_sigKeyNow] && this._state.confirmedSignals[_sigKeyNow].persisted && !this._state.confirmedSignals[_sigKeyNow].live);
      if (decision.state === 'ENTRY_CONFIRMED' && (i - lastConfirmedIdx) < p.signalCooldownBars && !_persistedNow) {
        decision = { ...decision, decision: 'WAIT', state: 'SETUP_DEVELOPING', blockers: [...(decision.blockers||[]), `Cooldown active (${p.signalCooldownBars} bars)`] };
      }
      if (decision.state === 'ENTRY_CONFIRMED' && i < cooldownUntil && !_persistedNow) {
        decision = { ...decision, decision: 'WAIT', state: 'SETUP_DEVELOPING', blockers: [...(decision.blockers||[]), `Loss cooldown active (${cooldownUntil-i} bars left)`] };
      }
      if (decision.state === 'ENTRY_CONFIRMED' && p.oneSignalAtATime && lastConfirmedIdx >= 0 && (i - lastConfirmedIdx) < ((decision.duration&&decision.duration.primary&&decision.duration.primary.bars)||p.minDurationBars||1) && !_persistedNow) {
        decision = { ...decision, decision: 'WAIT', state: 'SETUP_DEVELOPING', blockers: [...(decision.blockers||[]), 'One-signal-at-a-time: prior trade window active'] };
      }
      if (decision.state === 'ENTRY_CONFIRMED' && confirmedCount >= (p.maxSignalsPerSession||9999) && !_persistedNow) {
        decision = { ...decision, decision: 'WAIT', state: 'SETUP_DEVELOPING', blockers: [...(decision.blockers||[]), 'Max signals per session reached'] };
      }
      if (decision.state === 'ENTRY_CONFIRMED') { lastConfirmedIdx = i; confirmedCount++; }

      // developing vs confirmed: only confirm on closed bars for clear/stable analysis
      var isLastBar = (i === n - 1);
      var sigKey = (candles[i] && candles[i].time != null) ? ('t:' + String(candles[i].time)) : ('i:' + String(i));
      var prevPersisted = this._state.confirmedSignals[sigKey];
      if (isLastBar && decision.state === 'ENTRY_CONFIRMED' && !(prevPersisted && prevPersisted.persisted && !prevPersisted.live)) {
        decision = { ...decision, decision: 'WAIT', state: 'SETUP_DEVELOPING', blockers: [...(decision.blockers||[]), 'Live candle developing - waiting for close confirmation'] };
      }

      decision.explanation = ROOT.explanationEngine.build(mods, decision);
      // Persist confirmed signals so they don't disappear on recalculation/repaint
      if (decision.state === 'ENTRY_CONFIRMED') {
        this._state.confirmedSignals[sigKey] = Object.assign({}, prevPersisted || {}, decision, { idx: i, persisted: true, barTime: candles[i] ? candles[i].time : null, live: isLastBar });
      }
      // keep confirmed closed-bar signals visible permanently for this session
      if (prevPersisted && prevPersisted.persisted && prevPersisted.state === 'ENTRY_CONFIRMED' && !prevPersisted.live) {
        var kept = prevPersisted;
        decision = Object.assign({}, decision, {
          decision: kept.decision,
          state: 'ENTRY_CONFIRMED',
          rawDirection: kept.rawDirection || decision.rawDirection,
          contract: kept.contract || decision.contract,
          duration: kept.duration || decision.duration,
          plannedDuration: kept.plannedDuration || decision.plannedDuration,
          entryPrice: (kept.entryPrice != null ? kept.entryPrice : (decision.entryPrice != null ? decision.entryPrice : (candles[i] ? candles[i].close : null))),
          invalidation: (kept.invalidation != null ? kept.invalidation : decision.invalidation),
          confidence: kept.confidence != null ? kept.confidence : decision.confidence,
          score: kept.score != null ? kept.score : decision.score,
          persisted: true,
          live: false,
          blockers: []
        });
      }
      decisions[i] = decision;
      analysisByIdx[i] = { idx: i, ...mods, decision };

      // encode minimal signal for potential consumers; draw uses decisions.
      if (decision.state === 'ENTRY_CONFIRMED') out[i] = decision.decision === 'RISE ENTRY' ? 1 : -1;
      else out[i] = null;
    }

    const backtest = ROOT.backtestEngine.run(cache, p, decisions);
    ROOT._lastBacktest = backtest;
    // collect structure events and swings for visible draw
    const structureEvents = [];
    const swingHighs = cache.swingsH;
    const swingLows = cache.swingsL;
    for (let i = 55; i < n; i++) { const ev = analysisByIdx[i]?.structure?.events || []; for (const e of ev) structureEvents.push(e); }

    // Performance summary (confirmed signals only)
    const perf = { total:0, rise:0, fall:0, resetCall:0, resetPut:0, byContract:{}, recent:[] };
    for (let i = 0; i < n; i++) {
      const d = decisions[i]; if (!d || d.state !== 'ENTRY_CONFIRMED') continue;
      perf.total++;
      const ct = (d.contract && d.contract.contractType) || (d.decision==='RISE ENTRY'?'CALL':'PUT');
      perf.byContract[ct] = (perf.byContract[ct]||0) + 1;
      if (ct==='CALL' || ct==='PUT') { if (d.decision==='RISE ENTRY') perf.rise++; else perf.fall++; }
      if (ct==='RESETCALL') perf.resetCall++;
      if (ct==='RESETPUT') perf.resetPut++;
      perf.recent.push({ idx:i, decision:d.decision, ct, score:d.score, conf:d.confidence });
    }
    perf.recent = perf.recent.slice(-8);

    // Alert on newest confirmed signal (closed bar only)
    try {
      if (p.enableAlerts && typeof window !== 'undefined') {
        const lastSig = perf.recent.length ? perf.recent[perf.recent.length-1] : null;
        const key = lastSig ? (lastSig.idx + ':' + lastSig.ct + ':' + lastSig.decision) : null;
        if (key && this._state.lastAlertKey !== key && lastSig.idx < n-1) {
          this._state.lastAlertKey = key;
          const msg = `[Aether-MIE] ${lastSig.decision} ${lastSig.ct} score=${lastSig.score} conf=${lastSig.conf}`;
          try { console.info(msg); } catch(e) {}
          if (p.alertSound && window.AudioContext) {
            const ac = new (window.AudioContext || window.webkitAudioContext)();
            const o = ac.createOscillator(); const g = ac.createGain(); o.connect(g); g.connect(ac.destination);
            o.frequency.value = lastSig.decision==='RISE ENTRY'?880:440; g.gain.value=0.03; o.start(); setTimeout(()=>{ try{o.stop(); ac.close();}catch(e){} }, 180);
          }
        }
      }
    } catch(e) {}

    // Aether original full computation (whole Aether code)
    var aetherBehavior = null;
    try {
      if (this.AETHER && typeof this.AETHER.calculate === 'function') {
        var ap = Object.assign({}, this.AETHER.defaultParams || {}, p || {});
        this.AETHER.calculate(candles, ap);
        aetherBehavior = (this.AETHER._computed && this.AETHER._computed.behavior) || null;
      }
    } catch(e) { console.error('AetherMIE AETHER.calculate', e); }

    // Lightweight behavior fallback
    try { if (!aetherBehavior) aetherBehavior = MIE.aetherEngine.behavior(candles, cache.rsi, cache.atr); } catch(e) {}

    this._mie = {
      candles, cache, decisions, analysisByIdx, backtest, perf, params: p,
      lastDecision: decisions[n - 1] || decisions[n - 2] || null,
      structureEvents, swingHighs, swingLows,
      aetherPatterns: (this.AETHER && this.AETHER._computed && this.AETHER._computed.candlePatterns) || [],
      aetherChartPatterns: (this.AETHER && this.AETHER._computed && this.AETHER._computed.chartPatterns) || [],
      aetherSMC: (this.AETHER && this.AETHER._computed && this.AETHER._computed.smc) || [],
      aetherMS: (this.AETHER && this.AETHER._computed && this.AETHER._computed.marketStructure) || [],
      aetherSRZones: (this.AETHER && this.AETHER._computed && this.AETHER._computed.srZones) || [],
      aetherBehavior: aetherBehavior
    };
    this._last = { decisions, analysisByIdx, params: p, candlesLen: n };
    return out;
  },

  _durationForSignal: function(d) {
    var dur = (d && d.duration && d.duration.primary) ? d.duration.primary : (d && d.plannedDuration && d.plannedDuration.primary ? d.plannedDuration.primary : null);
    if (!dur) return { duration: 2, duration_unit: 'm' };
    if (dur.minutes) return { duration: Math.max(1, dur.minutes), duration_unit: 'm' };
    if (dur.seconds) return { duration: Math.max(1, Math.round(dur.seconds / 60)), duration_unit: 'm' };
    if (dur.bars) return { duration: Math.max(1, Math.min(5, dur.bars)), duration_unit: 'm' };
    return { duration: 2, duration_unit: 'm' };
  },

  getSignalAt: function(candlesOrIndex, indexMaybe, paramsMaybe) {
    var index = indexMaybe;
    var params = paramsMaybe;
    if (Array.isArray(candlesOrIndex)) {
      // Signature: getSignalAt(candles, index, params)
      try { this.calculate(candlesOrIndex, params || this._last?.params || this.defaultParams); } catch(e) {}
      index = indexMaybe;
    } else {
      index = candlesOrIndex;
      params = indexMaybe || params;
    }
    var S = this._last; if (!S || !S.decisions || index == null || !S.decisions[index]) return null;
    var d = S.decisions[index];
    if (!d || d.state !== 'ENTRY_CONFIRMED') return null;
    var isRise = d.decision === 'RISE ENTRY';
    var isFall = d.decision === 'FALL ENTRY';
    if (!isRise && !isFall) return null;
    var contract = d.contract || {};
    var contractType = contract.contractType || (isRise ? 'CALL' : 'PUT');
    // Restrict to allowed trade families only
    if (!/^(CALL|PUT|RESETCALL|RESETPUT)$/.test(contractType)) return null;
    if ((contractType === 'CALL' || contractType === 'PUT') && S.params && S.params.allowRiseFall === false) return null;
    if (contractType === 'RESETCALL' && S.params && S.params.allowResetCall === false) return null;
    if (contractType === 'RESETPUT' && S.params && S.params.allowResetPut === false) return null;
    var name = contractType === 'RESETCALL' ? 'Reset Call' : contractType === 'RESETPUT' ? 'Reset Put' : (isRise ? 'Rise' : 'Fall');
    var dir = isRise ? 'rise' : 'fall';
    var du = this._durationForSignal(d);
    var signal = isRise ? 'buy' : 'sell';
    return { signal: signal, trade: signal, direction: dir, contractType: contractType, contract_type: contractType, contract: contractType, name: name, reason: (contract.reason || d.setup?.type || 'Aether-MIE confluence'), duration: du.duration, duration_unit: du.duration_unit, durationUnit: du.duration_unit, suggestedDuration: (d.duration && d.duration.primary) ? d.duration.primary.label : null, quoteDuration: du.duration + (du.duration_unit === 't' ? 't' : du.duration_unit) };
  },

  getSignal: function(candles, params) {
    if (candles && candles.length) this.calculate(candles, params || this.defaultParams);
    var S = this._last; if (!S || !S.decisions || !S.decisions.length) return { signal: 'neutral', direction: 'neutral', contractType: null, name: 'No Trade', reason: 'No data' };
    // find latest confirmed signal near end (ignore last developing index)
    for (var i = S.decisions.length - 2; i >= Math.max(0, S.decisions.length - 30); i--) {
      var s = this.getSignalAt(i);
      if (s) return s;
    }
    var last = S.decisions[S.decisions.length - 1] || S.decisions[S.decisions.length - 2];
    if (last && last.contract && last.contract.contract && last.contract.contract !== 'No Trade') {
      // expose planned contract context even if not confirmed
      var isRise = last.decision === 'RISE ENTRY' || last.rawDirection === 'RISE';
      var du = this._durationForSignal(last);
      return { signal: 'neutral', direction: isRise ? 'rise' : 'fall', contractType: last.contract.contractType || null, contract_type: last.contract.contractType || null, name: last.contract.contract, reason: last.contract.reason || 'Setup developing', duration: du.duration, duration_unit: du.duration_unit, durationUnit: du.duration_unit };
    }
    return { signal: 'neutral', direction: 'neutral', contractType: null, name: 'No Trade', reason: 'No confirmed Rise/Reset signal' };
  },

  shouldAutoTrade: function() {
    var s = this.getSignal();
    if (!s || s.signal === 'neutral' || !s.contractType) return false;
    return { direction: s.direction, contractType: s.contractType, name: s.name, reason: s.reason };
  },

  draw: function(ctx, values, pad, spacing, yFunc, params, visibleStartIdx) {
    var MIE = this.MIE;
    ROOT = MIE;
    const V = ROOT.visualization;
    const S = this._mie;
    if (!S || !S.candles || !S.candles.length) return;
    const p = { ...this.defaultParams, ...(params || {}), ...(S.params || {}) };
    const start = Math.max(0, visibleStartIdx || 0);
    const end = Math.min(S.candles.length, start + (values ? values.length : 0));
    const lastIdx = Math.min(S.candles.length - 1, end - 1);
    const lastAnalysis = S.analysisByIdx[lastIdx] || S.analysisByIdx[S.candles.length - 1];
    const decision = lastAnalysis?.decision || S.lastDecision;
    var w2 = (typeof window !== 'undefined' && window.window2Bounds) ? window.window2Bounds : null;
    var inW2 = !!(w2 && yFunc && (function(){ var y0=yFunc(0); return y0 >= (w2.y - 10) && y0 <= (w2.y + w2.height + 10); })());

    if (inW2 && w2 && p.showDirectionPane !== false) {
      try { V.drawDirectionPane(ctx, S, p, start, end, pad, spacing, w2); } catch(e) { console.error('AetherMIE drawDirectionPane', e); }
      return;
    }

    // Aether original visuals (whole Aether code draw path)
    try {
      if (this.AETHER && typeof this.AETHER.draw === 'function' && this.AETHER._computed) {
        var ap = Object.assign({}, this.AETHER.defaultParams || {}, p || {});
        // Ensure Aether defaults for its own toggles stay on unless explicitly disabled
        if (p.showTrendLines === undefined) ap.showTrendLines = true;
        this.AETHER.draw(ctx, values, pad, spacing, yFunc, ap, visibleStartIdx);
      } else {
        V.drawAetherOverlays(ctx, S, pad, spacing, yFunc, start, end, p);
      }
    } catch(e) { console.error('AetherMIE AETHER.draw', e); try { V.drawAetherOverlays(ctx, S, pad, spacing, yFunc, start, end, p); } catch(_){} }

    try { V.drawSignals(ctx, S.decisions, S.candles, pad, spacing, yFunc, start, end, p); } catch(e) { console.error('MIE drawSignals', e); }
    try { if (p.showTradeOverlay !== false) V.drawTradeOverlay(ctx, S, pad, spacing, yFunc, start, end, p); } catch(e) { console.error('AetherMIE drawTradeOverlay', e); }

    // Dashboard uses visible canvas coordinates; place in top-left of chart area.
    try { V.drawDashboard(ctx, pad, spacing, end, start, p, decision, lastAnalysis || {}, S.backtest, S.perf); } catch(e) { console.error('MIE drawDashboard', e); }
  }
});
return indicator;
})()
