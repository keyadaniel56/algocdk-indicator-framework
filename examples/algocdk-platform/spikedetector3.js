({
  name: "SPIKE DETECTOR PRO v2",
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

    // ─── PREDICTION PARAMS ───────────────────────────────────────────────────
    // How many bars ahead to predict
    predictBars: 3,

    // Minimum prediction confidence % to show a warning (0–100)
    predMinConfidence: 55,

    // How many pre-spike bars to analyse for build-up patterns
    predBuildupWindow: 5,

    // ─── SOUND PARAMS ────────────────────────────────────────────────────────
    soundEnabled: true,
    soundVolume: 0.4,      // 0.0 – 1.0
    soundOnSpike: true,    // play on confirmed spike
    soundOnPredict: true,  // play on high-confidence prediction

    // Arrow display
    arrowSize: 11,
    arrowLength: 35,
    showLabels: true,
    showStrength: true,
    showPredictions: true,
  },

  // ─── AUDIO ENGINE ─────────────────────────────────────────────────────────
  _audio: {
    _ctx: null,
    _gainNode: null,
    _lastPlayed: {},   // throttle: type → timestamp

    _init() {
      if (this._ctx) return;
      try {
        this._ctx = new (window.AudioContext || window.webkitAudioContext)();
        this._gainNode = this._ctx.createGain();
        this._gainNode.connect(this._ctx.destination);
      } catch (e) {
        console.warn("Web Audio not available:", e);
      }
    },

    _throttled(key, ms = 1500) {
      const now = Date.now();
      if (this._lastPlayed[key] && now - this._lastPlayed[key] < ms) return true;
      this._lastPlayed[key] = now;
      return false;
    },

    // Plays a tone with frequency sweep + optional pulse
    _tone({ freq = 440, endFreq = freq, duration = 0.35, type = "sine",
            volume = 0.4, pulses = 1, pulseGap = 0.08 }) {
      if (!this._ctx) return;
      if (this._ctx.state === "suspended") this._ctx.resume();

      for (let p = 0; p < pulses; p++) {
        const start = this._ctx.currentTime + p * (duration + pulseGap);
        const osc = this._ctx.createOscillator();
        const env = this._ctx.createGain();

        osc.type = type;
        osc.frequency.setValueAtTime(freq, start);
        osc.frequency.exponentialRampToValueAtTime(endFreq, start + duration);

        env.gain.setValueAtTime(0, start);
        env.gain.linearRampToValueAtTime(volume, start + 0.02);
        env.gain.exponentialRampToValueAtTime(0.001, start + duration);

        osc.connect(env);
        env.connect(this._gainNode);
        osc.start(start);
        osc.stop(start + duration + 0.02);
      }
    },

    bullishSpike(vol) {
      if (this._throttled("bull")) return;
      // Rising heroic sweep
      this._tone({ freq: 330, endFreq: 660, duration: 0.25, type: "triangle", volume: vol });
      this._tone({ freq: 440, endFreq: 880, duration: 0.20, type: "sine", volume: vol * 0.6 });
    },

    bearishSpike(vol) {
      if (this._throttled("bear")) return;
      // Falling warning sweep
      this._tone({ freq: 660, endFreq: 220, duration: 0.30, type: "sawtooth", volume: vol * 0.5 });
      this._tone({ freq: 440, endFreq: 200, duration: 0.25, type: "triangle", volume: vol * 0.4 });
    },

    neutralSpike(vol) {
      if (this._throttled("neutral")) return;
      this._tone({ freq: 500, endFreq: 500, duration: 0.20, type: "sine", volume: vol, pulses: 2, pulseGap: 0.06 });
    },

    predictionAlert(vol) {
      if (this._throttled("pred", 3000)) return;
      // Soft pulsing radar ping
      this._tone({ freq: 880, endFreq: 880, duration: 0.12, type: "sine", volume: vol * 0.5, pulses: 3, pulseGap: 0.10 });
    },

    setVolume(v) {
      if (this._gainNode) this._gainNode.gain.value = v;
    },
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
    linReg(arr) {
      // Returns slope of a linear regression over arr
      const n = arr.length;
      if (n < 2) return 0;
      let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
      for (let i = 0; i < n; i++) {
        sumX += i; sumY += arr[i];
        sumXY += i * arr[i]; sumX2 += i * i;
      }
      const denom = n * sumX2 - sumX * sumX;
      return denom === 0 ? 0 : (n * sumXY - sumX * sumY) / denom;
    },
  },

  // ─── INDICATORS ──────────────────────────────────────────────────────────────
  _ind: {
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

    // Init audio
    this._audio._init();
    this._audio.setVolume(params.soundVolume);

    const { tr, atr } = this._ind.atr(data, params.atrPeriod);
    const rsi = this._ind.rsi(data, params.rsiPeriod);
    const vwm = this._ind.vwm(data, params.rsiPeriod);

    const spikes = this._detectSpikes(data, { tr, atr, rsi, vwm }, params);
    const predictions = this._predictSpikes(data, { tr, atr, rsi, vwm }, params, spikes);

    // Play sounds for the most recent confirmed spike (last bar)
    if (params.soundEnabled && params.soundOnSpike) {
      const lastBar = data.length - 1;
      const recentSpike = spikes.find(s => s.idx === lastBar || s.idx === lastBar - 1);
      if (recentSpike) {
        if (recentSpike.bias === "bullish") this._audio.bullishSpike(params.soundVolume);
        else if (recentSpike.bias === "bearish") this._audio.bearishSpike(params.soundVolume);
        else this._audio.neutralSpike(params.soundVolume);
      }
    }

    // Play sound for high-confidence prediction at current bar
    if (params.soundEnabled && params.soundOnPredict) {
      const freshPred = predictions.find(
        p => p.idx === data.length - 1 && p.confidence >= params.predMinConfidence + 15
      );
      if (freshPred) this._audio.predictionAlert(params.soundVolume);
    }

    this._computed = { spikes, predictions, allData: data };
    return data.map(() => null);
  },

  // ─── SPIKE DETECTION ENGINE ──────────────────────────────────────────────────
  _detectSpikes(data, ind, params) {
    const u = this._u;
    const lb = params.lookback;
    const rawSpikes = [];
    const sens = params.sensitivity;

    for (let i = lb + params.atrPeriod; i < data.length; i++) {
      const c = data[i];
      const p = data[i - 1];
      if (!c || !p) continue;

      const candleRange = c.high - c.low;
      const body = Math.abs(c.close - c.open);
      const upperWick = c.high - Math.max(c.open, c.close);
      const lowerWick = Math.min(c.open, c.close) - c.low;
      const isBull = c.close >= c.open;

      const window = data.slice(i - lb, i);
      const volumes = window.map((d) => d.volume || 0).filter((v) => v > 0);
      const bodies = window.map((d) => Math.abs(d.close - d.open));
      const ranges = window.map((d) => d.high - d.low);

      const avgVol = u.avg(volumes);
      const avgRange = u.avg(ranges);
      const currentATR = ind.atr[i];
      const currentTR = ind.tr[i];

      const signals = [];
      let bullishScore = 0;
      let bearishScore = 0;

      // SIGNAL 1 — VOLUME SPIKE
      if (volumes.length >= 10 && c.volume > 0) {
        const volZ = u.zScore(c.volume, volumes);
        const volThresh = params.volumeZScore * (sens / 3);
        if (volZ >= volThresh) {
          const score = u.clamp(volZ / volThresh, 1, 3);
          signals.push({ type: "VOLUME", score, info: `Vol ${(c.volume / avgVol).toFixed(1)}x avg` });
          if (isBull) bullishScore += score; else bearishScore += score;
        }
      }

      // SIGNAL 2 — ATR SPIKE
      if (currentATR && currentATR > 0) {
        const atrMult = currentTR / currentATR;
        const atrThresh = params.atrMultiplier * (sens / 3);
        if (atrMult >= atrThresh) {
          const score = u.clamp(atrMult / atrThresh, 1, 3);
          signals.push({ type: "ATR", score, info: `Range ${atrMult.toFixed(1)}x ATR` });
          if (isBull) bullishScore += score; else bearishScore += score;
        }
      }

      // SIGNAL 3 — PRICE SPIKE
      const priceMove = Math.abs(u.pct(p.close, c.close));
      const bodyZ = u.zScore(body, bodies);
      const priceThresh = params.minPriceMove * (sens / 3);
      if (priceMove >= priceThresh && bodyZ >= 1.5) {
        const score = u.clamp((priceMove / priceThresh) * 0.8, 1, 3);
        const pct = u.pct(p.close, c.close);
        signals.push({ type: "PRICE", score, info: `${pct > 0 ? "+" : ""}${pct.toFixed(2)}%` });
        if (isBull) bullishScore += score; else bearishScore += score;
      }

      // SIGNAL 4 — WICK SPIKE
      if (body > 0) {
        const upperRatio = upperWick / body;
        const lowerRatio = lowerWick / body;
        const wickThresh = params.wickRatio * (sens / 3);
        if (upperRatio >= wickThresh && upperWick > avgRange * 0.5) {
          const score = u.clamp(upperRatio / wickThresh, 1, 3);
          signals.push({ type: "WICK", score, info: `Upper wick ${upperRatio.toFixed(1)}x body` });
          bearishScore += score * 0.8;
        }
        if (lowerRatio >= wickThresh && lowerWick > avgRange * 0.5) {
          const score = u.clamp(lowerRatio / wickThresh, 1, 3);
          signals.push({ type: "WICK", score, info: `Lower wick ${lowerRatio.toFixed(1)}x body` });
          bullishScore += score * 0.8;
        }
      }

      // SIGNAL 5 — RSI EXTREME
      const rsiVal = ind.rsi[i];
      const rsiPrev = ind.rsi[i - 1];
      if (rsiVal !== null && rsiPrev !== null) {
        const rsiDelta = Math.abs(rsiVal - rsiPrev);
        const rsiThresh = params.rsiSpikeLevel * (sens / 3);
        if (rsiDelta >= rsiThresh) {
          const score = u.clamp(rsiDelta / rsiThresh, 1, 2);
          signals.push({ type: "RSI", score, info: `RSI Δ${rsiDelta.toFixed(0)} → ${rsiVal.toFixed(0)}` });
          if (rsiVal > 70) bearishScore += score * 0.7;
          if (rsiVal < 30) bullishScore += score * 0.7;
        }
      }

      // SIGNAL 6 — VWM MOMENTUM BURST
      const vwmVal = ind.vwm[i];
      const vwmPrev = ind.vwm[i - 1];
      if (vwmVal !== 0 && vwmPrev !== 0) {
        const vwmWindow = data.slice(i - lb, i).map((_, k) => ind.vwm[i - lb + k]);
        const vwmZ = u.zScore(Math.abs(vwmVal), vwmWindow.map(Math.abs));
        if (vwmZ > 2.0) {
          const score = u.clamp(vwmZ / 2.0, 1, 2);
          signals.push({ type: "MOMENTUM", score, info: `Momentum burst` });
          if (vwmVal > 0) bullishScore += score * 0.6;
          else bearishScore += score * 0.6;
        }
      }

      if (signals.length < 2) continue;
      const totalScore = bullishScore + bearishScore;
      const minScore = 2.0 * (sens / 3);
      if (totalScore < minScore) continue;

      const bias =
        bullishScore > bearishScore * 1.2 ? "bullish"
        : bearishScore > bullishScore * 1.2 ? "bearish"
        : "neutral";

      const strength = u.clamp(Math.round(totalScore / 1.5), 1, 5);
      const primary = signals.sort((a, b) => b.score - a.score)[0];
      const types = [...new Set(signals.map((s) => s.type))].join("+");

      rawSpikes.push({ idx: i, bias, strength, type: types, info: primary.info, score: totalScore, signals });
    }

    const deduped = [];
    for (const spike of rawSpikes) {
      const nearby = deduped.find((s) => Math.abs(s.idx - spike.idx) <= 3);
      if (nearby) {
        if (spike.score > nearby.score) deduped.splice(deduped.indexOf(nearby), 1, spike);
      } else {
        deduped.push(spike);
      }
    }
    return deduped;
  },

  // ─── PREDICTIVE ENGINE ───────────────────────────────────────────────────────
  // Analyses build-up patterns BEFORE a spike forms and forecasts likelihood
  _predictSpikes(data, ind, params, confirmedSpikes) {
    const u = this._u;
    const lb = params.lookback;
    const bw = params.predBuildupWindow;  // how many bars of build-up to examine
    const minConf = params.predMinConfidence;
    const confirmedIdxs = new Set(confirmedSpikes.map(s => s.idx));
    const predictions = [];

    for (let i = lb + params.atrPeriod + bw; i < data.length; i++) {
      // Skip if this bar is already a confirmed spike
      if (confirmedIdxs.has(i)) continue;

      // Skip if a spike is within the next predictBars (already too close)
      let tooClose = false;
      for (let j = 1; j <= params.predictBars; j++) {
        if (confirmedIdxs.has(i + j)) { tooClose = true; break; }
      }
      // We still want to show the prediction even if a spike follows — that's the point

      const window = data.slice(i - lb, i);
      const buildupWindow = data.slice(i - bw, i + 1);

      const volumes = window.map(d => d.volume || 0).filter(v => v > 0);
      const avgVol = u.avg(volumes);
      const stdVol = u.std(volumes);

      let confidence = 0;
      let bullSignals = 0;
      let bearSignals = 0;
      const reasons = [];

      // ── PRE-SPIKE PATTERN 1: Gradual Volume Build-up ─────────────────────
      // Volume rising consistently over buildup window = coiling spring
      const bVols = buildupWindow.map(d => d.volume || 0);
      const volSlope = u.linReg(bVols);
      const avgBVol = u.avg(bVols);
      if (volSlope > 0 && avgBVol > avgVol * 0.8) {
        const pct = u.clamp((volSlope / (avgVol * 0.1)) * 15, 0, 25);
        confidence += pct;
        reasons.push(`Vol↑ build`);
        // Direction from last candle
        if (buildupWindow[buildupWindow.length - 1].close >= buildupWindow[buildupWindow.length - 1].open) bullSignals++;
        else bearSignals++;
      }

      // ── PRE-SPIKE PATTERN 2: ATR Expansion ───────────────────────────────
      // True range expanding over buildup bars (volatility waking up)
      const bTRs = buildupWindow.map((_, k) => ind.tr[i - bw + k]).filter(v => v != null);
      const trSlope = u.linReg(bTRs);
      const currentATR = ind.atr[i];
      if (trSlope > 0 && currentATR) {
        const trAccel = trSlope / (currentATR * 0.05);
        const pct = u.clamp(trAccel * 10, 0, 20);
        confidence += pct;
        reasons.push(`ATR expand`);
      }

      // ── PRE-SPIKE PATTERN 3: RSI Divergence Building ─────────────────────
      // RSI trending toward extreme while price consolidates
      const bRSI = buildupWindow.map((_, k) => ind.rsi[i - bw + k]).filter(v => v != null);
      if (bRSI.length >= 3) {
        const rsiSlope = u.linReg(bRSI);
        const lastRSI = bRSI[bRSI.length - 1];
        if (Math.abs(rsiSlope) > 1.5) {
          const pct = u.clamp(Math.abs(rsiSlope) * 3, 0, 20);
          confidence += pct;
          if (lastRSI > 60 && rsiSlope > 0) {
            reasons.push(`RSI→OB`);
            bearSignals++;
          } else if (lastRSI < 40 && rsiSlope < 0) {
            reasons.push(`RSI→OS`);
            bullSignals++;
          } else {
            reasons.push(`RSI accel`);
          }
        }
      }

      // ── PRE-SPIKE PATTERN 4: Price Coiling (shrinking range) ─────────────
      // Tight candles = compression before explosion
      const bRanges = buildupWindow.map(d => d.high - d.low);
      const rangeSlope = u.linReg(bRanges);
      const avgRange = u.avg(window.map(d => d.high - d.low));
      const lastRange = bRanges[bRanges.length - 1];
      if (rangeSlope < 0 && lastRange < avgRange * 0.6) {
        const compression = u.clamp((1 - lastRange / avgRange) * 40, 0, 25);
        confidence += compression;
        reasons.push(`Coiling`);
      }

      // ── PRE-SPIKE PATTERN 5: VWM Momentum Acceleration ───────────────────
      const bVWM = buildupWindow.map((_, k) => ind.vwm[i - bw + k]);
      const vwmSlope = u.linReg(bVWM.map(Math.abs));
      if (vwmSlope > 0) {
        const pct = u.clamp(vwmSlope * 5, 0, 15);
        confidence += pct;
        const lastVWM = bVWM[bVWM.length - 1];
        if (lastVWM > 0) bullSignals++; else bearSignals++;
        reasons.push(`Mom↑`);
      }

      // ── PRE-SPIKE PATTERN 6: Volume Spike on a Small Candle ──────────────
      // High volume + tight body = institutional accumulation / distribution
      const c = data[i];
      const body = Math.abs(c.close - c.open);
      const bodyAvg = u.avg(window.map(d => Math.abs(d.close - d.open)));
      if (c.volume > avgVol + stdVol && body < bodyAvg * 0.5) {
        confidence += 18;
        reasons.push(`Hidden vol`);
        if (c.close >= c.open) bullSignals++; else bearSignals++;
      }

      if (confidence < minConf) continue;
      confidence = u.clamp(confidence, 0, 99);

      const bias =
        bullSignals > bearSignals ? "bullish"
        : bearSignals > bullSignals ? "bearish"
        : "neutral";

      predictions.push({
        idx: i,
        confidence: Math.round(confidence),
        bias,
        reasons: reasons.slice(0, 3).join(" · "),
        barsAhead: params.predictBars,
      });
    }

    // Deduplicate: keep strongest confidence within 4 bars
    const deduped = [];
    for (const pred of predictions) {
      const nearby = deduped.find(p => Math.abs(p.idx - pred.idx) <= 4);
      if (nearby) {
        if (pred.confidence > nearby.confidence) deduped.splice(deduped.indexOf(nearby), 1, pred);
      } else {
        deduped.push(pred);
      }
    }

    return deduped;
  },

  // ─── DRAW ────────────────────────────────────────────────────────────────────
  draw: function (ctx, values, pad, spacing, yFunc, params, visibleStartIdx) {
    if (!this._computed) return;
    const { spikes, predictions, allData } = this._computed;
    const start = visibleStartIdx || 0;
    const end = start + values.length;
    const ix = (gi) => pad + (gi - start) * spacing + spacing / 2;
    const isVis = (idx) => idx >= start && idx < end;

    const S = params.arrowSize || 11;
    const L = params.arrowLength || 35;
    const GAP = 10;

    ctx.save();

    // ── Draw confirmed spikes ─────────────────────────────────────────────────
    spikes.forEach((spike) => {
      if (!isVis(spike.idx)) return;
      const candle = allData[spike.idx];
      if (!candle) return;

      const x = ix(spike.idx);
      const color =
        spike.bias === "bullish" ? "#00ff88"
        : spike.bias === "bearish" ? "#ff4444"
        : "#ffaa00";
      const isBull = spike.bias !== "bearish";

      const wickPoint = isBull ? yFunc(candle.high) : yFunc(candle.low);
      const tipY = isBull ? wickPoint - GAP : wickPoint + GAP;
      const headBaseY = isBull ? tipY + S * 1.8 : tipY - S * 1.8;
      const stemBaseY = isBull ? tipY + L : tipY - L;

      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 18;
      ctx.globalAlpha = 0.95;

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

      // Strength dots
      if (params.showStrength) {
        for (let d = 0; d < spike.strength; d++) {
          ctx.fillStyle = color;
          ctx.globalAlpha = 0.9;
          ctx.beginPath();
          ctx.arc(
            x - ((spike.strength - 1) * 5) / 2 + d * 5,
            isBull ? stemBaseY + 8 : stemBaseY - 8,
            2.5, 0, Math.PI * 2
          );
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // Labels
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

    // ── Draw predictions ──────────────────────────────────────────────────────
    if (params.showPredictions) {
      const now = Date.now();
      predictions.forEach((pred) => {
        if (!isVis(pred.idx)) return;
        const candle = allData[pred.idx];
        if (!candle) return;

        const x = ix(pred.idx);
        const isBull = pred.bias !== "bearish";

        // Confidence-based colour intensity
        const alpha = 0.4 + (pred.confidence / 100) * 0.5;
        const baseColor =
          pred.bias === "bullish" ? `rgba(0,220,140,${alpha})`
          : pred.bias === "bearish" ? `rgba(255,80,80,${alpha})`
          : `rgba(255,180,0,${alpha})`;

        // Dashed warning zone line (vertical)
        ctx.save();
        ctx.setLineDash([3, 4]);
        ctx.strokeStyle = baseColor;
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = alpha;
        const topY = yFunc(candle.high) - 60;
        const botY = yFunc(candle.low) + 60;
        ctx.beginPath();
        ctx.moveTo(x, topY);
        ctx.lineTo(x, botY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Diamond warning marker
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.shadowColor = baseColor;
        ctx.shadowBlur = 12;
        const markerY = isBull ? yFunc(candle.low) + 55 : yFunc(candle.high) - 55;
        const ds = 6; // diamond half-size
        ctx.fillStyle = baseColor;
        ctx.beginPath();
        ctx.moveTo(x, markerY - ds);
        ctx.lineTo(x + ds, markerY);
        ctx.lineTo(x, markerY + ds);
        ctx.lineTo(x - ds, markerY);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // Confidence label
        ctx.save();
        ctx.globalAlpha = 0.85;
        ctx.font = "bold 8px Arial";
        ctx.textAlign = "center";
        ctx.fillStyle = baseColor;
        const labelY = isBull ? markerY + 14 : markerY - 14;
        ctx.fillText(`⚡ ${pred.confidence}%`, x, labelY);
        ctx.font = "7px Arial";
        ctx.fillStyle = "#aaaaaa";
        ctx.fillText(pred.reasons, x, isBull ? labelY + 11 : labelY - 11);
        ctx.restore();

        // Arrow toward predicted direction (dotted future arrow)
        ctx.save();
        ctx.setLineDash([2, 3]);
        ctx.globalAlpha = alpha * 0.7;
        ctx.strokeStyle = baseColor;
        ctx.lineWidth = 1.2;
        const futureX = x + pred.barsAhead * spacing;
        const midY = (yFunc(candle.high) + yFunc(candle.low)) / 2;
        const endY = isBull ? midY - 20 : midY + 20;
        ctx.beginPath();
        ctx.moveTo(x, midY);
        ctx.lineTo(futureX, endY);
        ctx.stroke();
        ctx.setLineDash([]);

        // Arrowhead at end of prediction line
        const angle = Math.atan2(endY - midY, futureX - x);
        const as = 5;
        ctx.fillStyle = baseColor;
        ctx.globalAlpha = alpha * 0.9;
        ctx.beginPath();
        ctx.moveTo(futureX, endY);
        ctx.lineTo(futureX - as * Math.cos(angle - 0.5), endY - as * Math.sin(angle - 0.5));
        ctx.lineTo(futureX - as * Math.cos(angle + 0.5), endY - as * Math.sin(angle + 0.5));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      });
    }

    // ── Info panel ─────────────────────────────────────────────────────────────
    const vis = spikes.filter((s) => isVis(s.idx));
    const visPreds = predictions.filter((p) => isVis(p.idx));
    const bull = vis.filter((s) => s.bias === "bullish").length;
    const bear = vis.filter((s) => s.bias === "bearish").length;
    const predBull = visPreds.filter(p => p.bias === "bullish").length;
    const predBear = visPreds.filter(p => p.bias === "bearish").length;
    const avgConf = visPreds.length
      ? Math.round(visPreds.reduce((a, p) => a + p.confidence, 0) / visPreds.length)
      : 0;

    ctx.font = "bold 11px Arial";
    ctx.fillStyle = "#ff6b35";
    ctx.textAlign = "left";
    ctx.fillText("SPIKE DETECTOR PRO v2", pad + 10, 18);

    ctx.font = "9px Arial";
    ctx.fillStyle = "#aaaaaa";
    ctx.fillText(`Spikes: ${vis.length}  ▲${bull}  ▼${bear}`, pad + 10, 30);

    ctx.fillStyle = "#ffdd55";
    ctx.fillText(
      `Predictions: ${visPreds.length}  ▲${predBull}  ▼${predBear}${avgConf ? `  avg ${avgConf}%` : ""}`,
      pad + 10, 41
    );

    ctx.fillStyle = params.soundEnabled ? "#00ff88" : "#888888";
    ctx.fillText(`🔊 Sound: ${params.soundEnabled ? "ON" : "OFF"}`, pad + 10, 52);

    ctx.font = "8px Arial";
    const legend = [
      { color: "#00ff88", text: "▲ Bullish spike" },
      { color: "#ff4444", text: "▼ Bearish spike" },
      { color: "#ffaa00", text: "◆ Neutral/mixed" },
      { color: "#ffdd55", text: "⚡ Predicted spike (% confidence)" },
    ];
    let ly = 64;
    legend.forEach((l) => {
      ctx.fillStyle = l.color;
      ctx.fillText(l.text, pad + 10, ly);
      ly += 11;
    });

    ctx.restore();
  },
})