({
  name: "SPIKE DETECTOR PRO",
  window: 1,
  color: "#ff6b35",
  defaultParams: {
    // Detection sensitivity (1=loose, 5=strict)
    sensitivity: 3,

    // Volume spike: how many std devs above average volume
    volumeZScore: 2.5,

    // Price spike: minimum % move in a single candle
    minPriceMove: 0.8,

    // Wick spike: wick must be X times the candle body
    wickRatio: 3.0,

    // Momentum spike: RSI divergence threshold
    rsiPeriod: 14,
    rsiSpikeLevel: 20,

    // Lookback window for baseline calculations
    lookback: 50,

    // ATR period for normalising moves
    atrPeriod: 14,

    // Minimum ATR multiplier for a move to be a spike
    atrMultiplier: 2.0,

    // Arrow display
    arrowSize: 11,
    arrowLength: 35,
    showLabels: true,
    showStrength: true,
  },

  // ─── UTILITY ─────────────────────────────────────────────────────────────────
  _u: {
    avg(arr) {
      if (!arr?.length) return 0;
      return arr.reduce((a, b) => a + b, 0) / arr.length;
    },
    std(arr) {
      if (!arr?.length) return 0;
      const m = this.avg(arr);
      return Math.sqrt(arr.reduce((s, v) => s + (v - m) ** 2, 0) / arr.length);
    },
    zScore(val, arr) {
      const m = this.avg(arr);
      const s = this.std(arr);
      return s === 0 ? 0 : (val - m) / s;
    },
    pct(from, to) {
      return from === 0 ? 0 : ((to - from) / Math.abs(from)) * 100;
    },
    clamp(v, min, max) {
      return Math.min(max, Math.max(min, v));
    },
  },

  // ─── INDICATORS ──────────────────────────────────────────────────────────────
  _ind: {
    // True Range & ATR (Wilder smoothing)
    atr(data, period) {
      const tr = data.map((c, i) =>
        i === 0
          ? c.high - c.low
          : Math.max(
              c.high - c.low,
              Math.abs(c.high - data[i - 1].close),
              Math.abs(c.low - data[i - 1].close)
            )
      );
      const out = new Array(data.length).fill(null);
      let val = tr.slice(0, period).reduce((a, b) => a + b, 0) / period;
      out[period - 1] = val;
      for (let i = period; i < data.length; i++) {
        val = (val * (period - 1) + tr[i]) / period;
        out[i] = val;
      }
      return { tr, atr: out };
    },

    // RSI
    rsi(data, period) {
      const out = new Array(data.length).fill(null);
      let gains = 0, losses = 0;
      for (let i = 1; i <= period; i++) {
        const d = data[i].close - data[i - 1].close;
        if (d >= 0) gains += d; else losses -= d;
      }
      let ag = gains / period, al = losses / period;
      out[period] = 100 - 100 / (1 + (al === 0 ? Infinity : ag / al));
      for (let i = period + 1; i < data.length; i++) {
        const d = data[i].close - data[i - 1].close;
        ag = (ag * (period - 1) + Math.max(d, 0)) / period;
        al = (al * (period - 1) + Math.max(-d, 0)) / period;
        out[i] = 100 - 100 / (1 + (al === 0 ? Infinity : ag / al));
      }
      return out;
    },

    // Volume-weighted momentum
    vwm(data, period) {
      const out = new Array(data.length).fill(0);
      for (let i = period; i < data.length; i++) {
        let sumVP = 0, sumV = 0;
        for (let j = i - period; j <= i; j++) {
          const vol = data[j].volume || 1;
          sumVP += (data[j].close - data[j].open) * vol;
          sumV += vol;
        }
        out[i] = sumV === 0 ? 0 : sumVP / sumV;
      }
      return out;
    },
  },

  // ─── CALCULATE ───────────────────────────────────────────────────────────────
  calculate: function (data, params) {
    const minLen = params.lookback + params.atrPeriod + params.rsiPeriod + 5;
    if (!data || data.length < minLen) return data.map(() => null);

    const { tr, atr } = this._ind.atr(data, params.atrPeriod);
    const rsi = this._ind.rsi(data, params.rsiPeriod);
    const vwm = this._ind.vwm(data, params.rsiPeriod);

    this._computed = {
      spikes: this._detectSpikes(data, { tr, atr, rsi, vwm }, params),
      allData: data,
    };

    return data.map(() => null);
  },

  // ─── SPIKE DETECTION ENGINE ──────────────────────────────────────────────────
  _detectSpikes(data, ind, params) {
    const u = this._u;
    const lb = params.lookback;
    const rawSpikes = [];

    // Sensitivity scales thresholds: higher = stricter
    const sens = params.sensitivity; // 1–5

    for (let i = lb + params.atrPeriod; i < data.length; i++) {
      const c = data[i];       // current candle
      const p = data[i - 1];   // previous candle
      if (!c || !p) continue;

      const candleRange = c.high - c.low;
      const body = Math.abs(c.close - c.open);
      const upperWick = c.high - Math.max(c.open, c.close);
      const lowerWick = Math.min(c.open, c.close) - c.low;
      const isBull = c.close >= c.open;

      // ── Baseline windows ──────────────────────────────────────────────────
      const window = data.slice(i - lb, i);
      const volumes = window.map((d) => d.volume || 0).filter((v) => v > 0);
      const bodies = window.map((d) => Math.abs(d.close - d.open));
      const ranges = window.map((d) => d.high - d.low);
      const closes = window.map((d) => d.close);

      const avgVol = u.avg(volumes);
      const avgBody = u.avg(bodies);
      const avgRange = u.avg(ranges);
      const currentATR = ind.atr[i];
      const currentTR = ind.tr[i];

      const signals = [];
      let bullishScore = 0;
      let bearishScore = 0;

      // ═══════════════════════════════════════════════════════════════════════
      // SIGNAL 1 — VOLUME SPIKE
      // Fires when volume is statistically anomalous vs recent baseline
      // ═══════════════════════════════════════════════════════════════════════
      if (volumes.length >= 10 && c.volume > 0) {
        const volZ = u.zScore(c.volume, volumes);
        const volThresh = params.volumeZScore * (sens / 3);
        if (volZ >= volThresh) {
          const score = u.clamp(volZ / volThresh, 1, 3);
          signals.push({
            type: "VOLUME",
            score,
            info: `Vol ${(c.volume / avgVol).toFixed(1)}x avg`,
          });
          if (isBull) bullishScore += score;
          else bearishScore += score;
        }
      }

      // ═══════════════════════════════════════════════════════════════════════
      // SIGNAL 2 — PRICE / ATR SPIKE
      // Fires when the candle's true range is a multiple of ATR
      // This catches explosive moves regardless of direction
      // ═══════════════════════════════════════════════════════════════════════
      if (currentATR && currentATR > 0) {
        const atrMult = currentTR / currentATR;
        const atrThresh = params.atrMultiplier * (sens / 3);
        if (atrMult >= atrThresh) {
          const score = u.clamp(atrMult / atrThresh, 1, 3);
          signals.push({
            type: "ATR",
            score,
            info: `Range ${atrMult.toFixed(1)}x ATR`,
          });
          if (isBull) bullishScore += score;
          else bearishScore += score;
        }
      }

      // ═══════════════════════════════════════════════════════════════════════
      // SIGNAL 3 — MOMENTUM / PRICE MOVE SPIKE
      // Fires when close-to-close move is extreme vs recent avg body
      // ═══════════════════════════════════════════════════════════════════════
      const priceMove = Math.abs(u.pct(p.close, c.close));
      const bodyZ = u.zScore(body, bodies);
      const priceThresh = params.minPriceMove * (sens / 3);

      if (priceMove >= priceThresh && bodyZ >= 1.5) {
        const score = u.clamp((priceMove / priceThresh) * 0.8, 1, 3);
        const pct = u.pct(p.close, c.close);
        signals.push({
          type: "PRICE",
          score,
          info: `${pct > 0 ? "+" : ""}${pct.toFixed(2)}%`,
        });
        if (isBull) bullishScore += score;
        else bearishScore += score;
      }

      // ═══════════════════════════════════════════════════════════════════════
      // SIGNAL 4 — WICK SPIKE
      // A long wick = rejection / liquidity grab = real market spike
      // ═══════════════════════════════════════════════════════════════════════
      if (body > 0) {
        const upperRatio = upperWick / body;
        const lowerRatio = lowerWick / body;
        const wickThresh = params.wickRatio * (sens / 3);

        if (upperRatio >= wickThresh && upperWick > avgRange * 0.5) {
          const score = u.clamp(upperRatio / wickThresh, 1, 3);
          signals.push({
            type: "WICK",
            score,
            info: `Upper wick ${upperRatio.toFixed(1)}x body`,
          });
          // Upper wick = bearish rejection from high
          bearishScore += score * 0.8;
        }

        if (lowerRatio >= wickThresh && lowerWick > avgRange * 0.5) {
          const score = u.clamp(lowerRatio / wickThresh, 1, 3);
          signals.push({
            type: "WICK",
            score,
            info: `Lower wick ${lowerRatio.toFixed(1)}x body`,
          });
          // Lower wick = bullish rejection from low
          bullishScore += score * 0.8;
        }
      }

      // ═══════════════════════════════════════════════════════════════════════
      // SIGNAL 5 — RSI EXTREME SPIKE
      // Overbought/oversold at extreme speed = momentum spike confirmation
      // ═══════════════════════════════════════════════════════════════════════
      const rsiVal = ind.rsi[i];
      const rsiPrev = ind.rsi[i - 1];
      if (rsiVal !== null && rsiPrev !== null) {
        const rsiDelta = Math.abs(rsiVal - rsiPrev);
        const rsiThresh = params.rsiSpikeLevel * (sens / 3);

        if (rsiDelta >= rsiThresh) {
          const score = u.clamp(rsiDelta / rsiThresh, 1, 2);
          signals.push({
            type: "RSI",
            score,
            info: `RSI Δ${rsiDelta.toFixed(0)} → ${rsiVal.toFixed(0)}`,
          });
          if (rsiVal > 70) bearishScore += score * 0.7;
          if (rsiVal < 30) bullishScore += score * 0.7;
        }
      }

      // ═══════════════════════════════════════════════════════════════════════
      // SIGNAL 6 — VWM MOMENTUM BURST
      // Volume-weighted momentum sudden reversal or surge
      // ═══════════════════════════════════════════════════════════════════════
      const vwmVal = ind.vwm[i];
      const vwmPrev = ind.vwm[i - 1];
      if (vwmVal !== 0 && vwmPrev !== 0) {
        const vwmWindow = data
          .slice(i - lb, i)
          .map((_, k) => ind.vwm[i - lb + k]);
        const vwmZ = u.zScore(Math.abs(vwmVal), vwmWindow.map(Math.abs));
        if (vwmZ > 2.0) {
          const score = u.clamp(vwmZ / 2.0, 1, 2);
          signals.push({
            type: "MOMENTUM",
            score,
            info: `Momentum burst`,
          });
          if (vwmVal > 0) bullishScore += score * 0.6;
          else bearishScore += score * 0.6;
        }
      }

      // ═══════════════════════════════════════════════════════════════════════
      // VERDICT — need at least 2 confirming signals to call it a spike
      // ═══════════════════════════════════════════════════════════════════════
      if (signals.length < 2) continue;

      const totalScore = bullishScore + bearishScore;
      const minScore = 2.0 * (sens / 3);
      if (totalScore < minScore) continue;

      const bias =
        bullishScore > bearishScore * 1.2
          ? "bullish"
          : bearishScore > bullishScore * 1.2
          ? "bearish"
          : "neutral";

      // Strength 1–5 stars
      const strength = u.clamp(Math.round(totalScore / 1.5), 1, 5);

      // Primary label = highest-scoring signal type
      const primary = signals.sort((a, b) => b.score - a.score)[0];
      const types = [...new Set(signals.map((s) => s.type))].join("+");

      rawSpikes.push({
        idx: i,
        bias,
        strength,
        type: types,
        info: primary.info,
        score: totalScore,
        signals,
      });
    }

    // Deduplicate: if two spikes are within 3 bars, keep only the stronger
    const deduped = [];
    for (const spike of rawSpikes) {
      const nearby = deduped.find((s) => Math.abs(s.idx - spike.idx) <= 3);
      if (nearby) {
        if (spike.score > nearby.score) {
          deduped.splice(deduped.indexOf(nearby), 1, spike);
        }
      } else {
        deduped.push(spike);
      }
    }

    return deduped;
  },

  // ─── DRAW ────────────────────────────────────────────────────────────────────
  draw: function (ctx, values, pad, spacing, yFunc, params, visibleStartIdx) {
    if (!this._computed) return;
    const { spikes, allData } = this._computed;
    const start = visibleStartIdx || 0;
    const end = start + values.length;
    const ix = (gi) => pad + (gi - start) * spacing + spacing / 2;
    const isVis = (idx) => idx >= start && idx < end;

    const S = params.arrowSize || 11;
    const L = params.arrowLength || 35;
    const GAP = 10;

    ctx.save();

    spikes.forEach((spike) => {
      if (!isVis(spike.idx)) return;
      const candle = allData[spike.idx];
      if (!candle) return;

      const x = ix(spike.idx);

      const color =
        spike.bias === "bullish"
          ? "#00ff88"
          : spike.bias === "bearish"
          ? "#ff4444"
          : "#ffaa00";

      const isBull = spike.bias !== "bearish";

      // ── Arrow geometry ──────────────────────────────────────────────────
      const wickPoint = isBull ? yFunc(candle.high) : yFunc(candle.low);
      const tipY = isBull ? wickPoint - GAP : wickPoint + GAP;
      const headBaseY = isBull ? tipY + S * 1.8 : tipY - S * 1.8;
      const stemBaseY = isBull ? tipY + L : tipY - L;

      // ── Glow halo ───────────────────────────────────────────────────────
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 16;
      ctx.globalAlpha = 0.9;

      // Stem
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x, stemBaseY);
      ctx.lineTo(x, headBaseY);
      ctx.stroke();

      // Arrowhead
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x, tipY);
      ctx.lineTo(x - S, headBaseY);
      ctx.lineTo(x + S, headBaseY);
      ctx.closePath();
      ctx.fill();

      ctx.restore();

      // ── Strength dots ───────────────────────────────────────────────────
      if (params.showStrength) {
        for (let d = 0; d < spike.strength; d++) {
          ctx.fillStyle = color;
          ctx.globalAlpha = 0.9;
          ctx.beginPath();
          ctx.arc(
            x - ((spike.strength - 1) * 5) / 2 + d * 5,
            isBull ? stemBaseY + 8 : stemBaseY - 8,
            2.5,
            0,
            Math.PI * 2
          );
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // ── Labels ──────────────────────────────────────────────────────────
      if (params.showLabels) {
        const labelY = isBull ? stemBaseY + 20 : stemBaseY - 20;
        const infoY = isBull ? stemBaseY + 31 : stemBaseY - 31;

        ctx.font = "bold 9px Arial";
        ctx.textAlign = "center";
        ctx.fillStyle = color;
        ctx.fillText(spike.type, x, labelY);

        ctx.font = "8px Arial";
        ctx.fillStyle = "#cccccc";
        ctx.fillText(spike.info, x, infoY);
      }
    });

    // ── Info panel ─────────────────────────────────────────────────────────
    const vis = spikes.filter((s) => isVis(s.idx));
    const bull = vis.filter((s) => s.bias === "bullish").length;
    const bear = vis.filter((s) => s.bias === "bearish").length;

    ctx.font = "bold 11px Arial";
    ctx.fillStyle = "#ff6b35";
    ctx.textAlign = "left";
    ctx.fillText("SPIKE DETECTOR PRO", pad + 10, 18);

    ctx.font = "9px Arial";
    ctx.fillStyle = "#aaaaaa";
    ctx.fillText(`Spikes: ${vis.length}  ▲${bull}  ▼${bear}`, pad + 10, 30);

    ctx.font = "8px Arial";
    const legend = [
      { color: "#00ff88", text: "▲ Bullish spike" },
      { color: "#ff4444", text: "▼ Bearish spike" },
      { color: "#ffaa00", text: "◆ Neutral/mixed" },
    ];
    let ly = 42;
    legend.forEach((l) => {
      ctx.fillStyle = l.color;
      ctx.fillText(l.text, pad + 10, ly);
      ly += 11;
    });

    ctx.restore();
  },
})