({
    name: "NOVA — Predictive Probability Engine",
    window: 1,
    color: "#ff6b35",
    defaultParams: {
        lookback: 60,
        rsiLen: 14,
        stochLen: 14,
        bbLen: 20,
        bbMult: 2,
        volSpikeLen: 20,
        predictionHorizon: 5,   // bars ahead the call is "for"
        showPredictionPanel: true,
        showProbabilityCloud: true,
        showSignalArrows: true,
        showVolatilityBands: true,
        showDivergence: true,
    },

    // ---------------------------------------------------------------
    // Pure math helpers (kept separate from indicator math on purpose)
    // ---------------------------------------------------------------
    _math: {
        mean(arr) { return arr.reduce((a, b) => a + b, 0) / (arr.length || 1); },
        stdev(arr) {
            const m = this.mean(arr);
            return Math.sqrt(this.mean(arr.map(v => (v - m) ** 2)));
        },
        zScore(val, arr) {
            const sd = this.stdev(arr);
            return sd === 0 ? 0 : (val - this.mean(arr)) / sd;
        },
        clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); },
        linregSlope(series) {
            const n = series.length;
            if (n < 2) return 0;
            const xs = Array.from({ length: n }, (_, i) => i);
            const mx = this.mean(xs), my = this.mean(series);
            let num = 0, den = 0;
            for (let i = 0; i < n; i++) { num += (xs[i] - mx) * (series[i] - my); den += (xs[i] - mx) ** 2; }
            return den === 0 ? 0 : num / den;
        },
        sigmoid(x) { return 1 / (1 + Math.exp(-x)); },
        localMax(arr, i, span) {
            const s = Math.max(0, i - span), e = Math.min(arr.length, i + span + 1);
            return Math.max(...arr.slice(s, e));
        },
        localMin(arr, i, span) {
            const s = Math.max(0, i - span), e = Math.min(arr.length, i + span + 1);
            return Math.min(...arr.slice(s, e));
        }
    },

    // ---------------------------------------------------------------
    // Indicator math — independent implementations, not shared with
    // any other script
    // ---------------------------------------------------------------
    _calc: {
        rsi(closes, len) {
            const out = new Array(closes.length).fill(null);
            let g = 0, l = 0;
            for (let i = 1; i <= len; i++) {
                const d = closes[i] - closes[i - 1];
                d >= 0 ? g += d : l -= d;
            }
            g /= len; l /= len;
            out[len] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
            for (let i = len + 1; i < closes.length; i++) {
                const d = closes[i] - closes[i - 1];
                g = (g * (len - 1) + Math.max(d, 0)) / len;
                l = (l * (len - 1) + Math.max(-d, 0)) / len;
                out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
            }
            return out;
        },
        stochastic(data, len) {
            const k = new Array(data.length).fill(null);
            for (let i = len - 1; i < data.length; i++) {
                const window = data.slice(i - len + 1, i + 1);
                const hi = Math.max(...window.map(c => c.high));
                const lo = Math.min(...window.map(c => c.low));
                k[i] = hi === lo ? 50 : ((data[i].close - lo) / (hi - lo)) * 100;
            }
            const d = new Array(data.length).fill(null);
            for (let i = len + 2; i < data.length; i++) {
                const vals = [k[i], k[i - 1], k[i - 2]].filter(v => v != null);
                d[i] = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
            }
            return { k, d };
        },
        bollinger(closes, len, mult) {
            const mid = new Array(closes.length).fill(null);
            const up = new Array(closes.length).fill(null);
            const lo = new Array(closes.length).fill(null);
            for (let i = len - 1; i < closes.length; i++) {
                const win = closes.slice(i - len + 1, i + 1);
                const m = win.reduce((a, b) => a + b, 0) / len;
                const sd = Math.sqrt(win.reduce((a, b) => a + (b - m) ** 2, 0) / len);
                mid[i] = m; up[i] = m + sd * mult; lo[i] = m - sd * mult;
            }
            return { mid, up, lo };
        },
        obv(data) {
            const out = new Array(data.length).fill(0);
            for (let i = 1; i < data.length; i++) {
                const vol = data[i].volume || 0;
                out[i] = out[i - 1] + (data[i].close > data[i - 1].close ? vol : data[i].close < data[i - 1].close ? -vol : 0);
            }
            return out;
        },
        ema(values, period) {
            const k = 2 / (period + 1);
            const out = new Array(values.length).fill(null);
            let v = values[0];
            out[0] = v;
            for (let i = 1; i < values.length; i++) { v = values[i] * k + v * (1 - k); out[i] = v; }
            return out;
        },
        atr(data, period) {
            const tr = data.map((c, i) => i === 0 ? c.high - c.low :
                Math.max(c.high - c.low, Math.abs(c.high - data[i - 1].close), Math.abs(c.low - data[i - 1].close)));
            const out = new Array(data.length).fill(null);
            let v = tr.slice(0, period).reduce((a, b) => a + b, 0) / period;
            out[period - 1] = v;
            for (let i = period; i < data.length; i++) { v = (v * (period - 1) + tr[i]) / period; out[i] = v; }
            return out;
        }
    },

    calculate: function (data, params) {
        if (!data || data.length < Math.max(60, params.bbLen * 2)) return data.map(() => null);
        const m = this._math, calc = this._calc;
        const closes = data.map(c => c.close);
        const volumes = data.map(c => c.volume || 0);

        const rsi = calc.rsi(closes, params.rsiLen);
        const stoch = calc.stochastic(data, params.stochLen);
        const bb = calc.bollinger(closes, params.bbLen, params.bbMult);
        const obv = calc.obv(data);
        const obvEma = calc.ema(obv, 20);
        const atr = calc.atr(data, 14);
        const ema9 = calc.ema(closes, 9);
        const ema21 = calc.ema(closes, 21);

        const divergence = this._detectDivergence(data, rsi, m);
        const volSpikes = this._detectVolumeSpikes(volumes, params.volSpikeLen, m);
        const prediction = this._buildPrediction(data, { rsi, stoch, bb, obv, obvEma, atr, ema9, ema21, divergence, volSpikes }, params, m);

        this._computed = { rsi, stoch, bb, obv, obvEma, atr, ema9, ema21, divergence, volSpikes, prediction, allData: data };
        return ema9;
    },

    // ---------------------------------------------------------------
    // Divergence: compares price swing direction vs RSI swing direction
    // ---------------------------------------------------------------
    _detectDivergence(data, rsi, m) {
        const events = [];
        const span = 4;
        for (let i = span * 2; i < data.length - span; i++) {
            const priceNow = data[i].close, priceThen = data[i - span].close;
            const rsiNow = rsi[i], rsiThen = rsi[i - span];
            if (rsiNow == null || rsiThen == null) continue;
            if (priceNow > priceThen && rsiNow < rsiThen && rsiNow < 65)
                events.push({ idx: i, type: "Bearish Divergence", bias: "bearish" });
            if (priceNow < priceThen && rsiNow > rsiThen && rsiNow > 35)
                events.push({ idx: i, type: "Bullish Divergence", bias: "bullish" });
        }
        return events.slice(-15);
    },

    // ---------------------------------------------------------------
    // Volume spikes: z-score of volume vs rolling window
    // ---------------------------------------------------------------
    _detectVolumeSpikes(volumes, len, m) {
        const spikes = [];
        for (let i = len; i < volumes.length; i++) {
            const window = volumes.slice(i - len, i);
            const z = m.zScore(volumes[i], window);
            if (z > 2) spikes.push({ idx: i, z: z.toFixed(2) });
        }
        return spikes.slice(-15);
    },

    // ---------------------------------------------------------------
    // Prediction engine: blends momentum, mean-reversion, breakout
    // probability, and volume confirmation into one weighted score.
    // This is a heuristic — not a guarantee of future price action.
    // ---------------------------------------------------------------
    _buildPrediction(data, ind, params, m) {
        const i = data.length - 1;
        const { rsi, stoch, bb, obv, obvEma, atr, ema9, ema21, divergence, volSpikes } = ind;

        // 1) Momentum component: EMA spread + RSI position
        const emaSpread = (ema9[i] - ema21[i]) / (atr[i] || 1);
        const momentumScore = m.clamp(emaSpread, -3, 3) / 3; // -1..1

        // 2) Mean-reversion component: distance from Bollinger mid, inverted
        const bbWidth = (bb.up[i] - bb.lo[i]) || 1;
        const bbPos = (data[i].close - bb.mid[i]) / (bbWidth / 2); // -1 (lower band) .. +1 (upper band)
        const reversionScore = -m.clamp(bbPos, -1.5, 1.5) / 1.5; // pulls opposite of extension

        // 3) Breakout probability: volatility compression -> expansion likelihood
        const recentAtr = atr.slice(Math.max(0, i - 20), i + 1).filter(Boolean);
        const atrZ = m.zScore(atr[i], recentAtr);
        const squeeze = bbWidth < m.mean(recentAtr) * 2.2; // tight bands
        const breakoutBias = squeeze ? (momentumScore >= 0 ? 1 : -1) * 0.4 : 0;

        // 4) Volume confirmation: OBV trend direction
        const obvSlope = m.linregSlope(obv.slice(Math.max(0, i - 15), i + 1));
        const volumeScore = m.clamp(obvSlope / (m.stdev(obv.slice(Math.max(0, i - 30), i + 1)) || 1), -1, 1);

        // 5) Stochastic extreme fade
        const kVal = stoch.k[i] ?? 50;
        const stochScore = kVal > 80 ? -0.3 : kVal < 20 ? 0.3 : 0;

        // 6) Divergence override (strong signal, weighted heavier, recency-decayed)
        let divScore = 0;
        const recentDiv = divergence.filter(d => i - d.idx <= 6).pop();
        if (recentDiv) divScore = recentDiv.bias === "bullish" ? 0.6 : -0.6;

        const weighted =
            momentumScore * 0.30 +
            reversionScore * 0.15 +
            breakoutBias * 0.15 +
            volumeScore * 0.20 +
            stochScore * 0.10 +
            divScore * 0.10;

        const probUp = m.sigmoid(weighted * 3); // squash to 0..1
        const direction = probUp >= 0.5 ? "Rise" : "Fall";
        const confidence = Math.round(Math.abs(probUp - 0.5) * 200); // 0-100

        return {
            direction,
            probUp: +(probUp * 100).toFixed(1),
            confidence,
            horizon: params.predictionHorizon,
            components: {
                momentum: +momentumScore.toFixed(2),
                reversion: +reversionScore.toFixed(2),
                breakout: +breakoutBias.toFixed(2),
                volume: +volumeScore.toFixed(2),
                stochastic: +stochScore.toFixed(2),
                divergence: +divScore.toFixed(2),
            }
        };
    },

    // ---------------------------------------------------------------
    // Drawing
    // ---------------------------------------------------------------
    draw: function (ctx, values, pad, spacing, yFunc, params, visibleStartIdx) {
        if (!this._computed) return;
        const c = this._computed;
        const start = visibleStartIdx || 0;
        const end = start + values.length;
        const ix = gi => pad + (gi - start) * spacing + spacing / 2;
        const isVis = idx => idx >= start && idx < end;

        ctx.save();
        if (params.showVolatilityBands) this._drawBands(ctx, c.bb, ix, yFunc, start, end);
        this._drawEMAPair(ctx, c.ema9, c.ema21, ix, yFunc, start, end);
        if (params.showDivergence) this._drawDivergence(ctx, c.divergence, ix, yFunc, isVis, c.allData);
        if (params.showSignalArrows) this._drawVolumeSpikes(ctx, c.volSpikes, ix, yFunc, isVis, c.allData);
        if (params.showProbabilityCloud) this._drawProbabilityCloud(ctx, c.prediction, pad, spacing, values.length, yFunc, c.allData);
        if (params.showPredictionPanel) this._drawPredictionPanel(ctx, c.prediction);
        ctx.restore();
    },

    _drawBands(ctx, bb, ix, yFunc, start, end) {
        ctx.strokeStyle = "rgba(255,107,53,0.35)"; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
        [bb.up, bb.lo].forEach(arr => {
            ctx.beginPath(); let started = false;
            for (let i = start; i < end; i++) {
                if (arr[i] == null) continue;
                const x = ix(i), y = yFunc(arr[i]);
                started ? ctx.lineTo(x, y) : ctx.moveTo(x, y); started = true;
            }
            ctx.stroke();
        });
        ctx.setLineDash([]);
    },

    _drawEMAPair(ctx, fast, slow, ix, yFunc, start, end) {
        const drawLine = (arr, color, width) => {
            ctx.strokeStyle = color; ctx.lineWidth = width;
            ctx.beginPath(); let started = false;
            for (let i = start; i < end; i++) {
                if (arr[i] == null) continue;
                const x = ix(i), y = yFunc(arr[i]);
                started ? ctx.lineTo(x, y) : ctx.moveTo(x, y); started = true;
            }
            ctx.stroke();
        };
        drawLine(slow, "#5c6bc0", 1.6);
        drawLine(fast, "#ff6b35", 2.0);
    },

    _drawDivergence(ctx, divs, ix, yFunc, isVis, allData) {
        divs.forEach(d => {
            if (!isVis(d.idx)) return;
            const candle = allData[d.idx];
            const bull = d.bias === "bullish";
            const x = ix(d.idx), y = bull ? yFunc(candle.low) + 14 : yFunc(candle.high) - 14;
            ctx.fillStyle = bull ? "#00e5a0" : "#ff4d6d";
            ctx.font = "bold 9px monospace";
            ctx.fillText(bull ? "⟁ BULL DIV" : "⟁ BEAR DIV", x - 22, y);
        });
    },

    _drawVolumeSpikes(ctx, spikes, ix, yFunc, isVis, allData) {
        spikes.forEach(s => {
            if (!isVis(s.idx)) return;
            const candle = allData[s.idx];
            const x = ix(s.idx), y = yFunc(candle.high) - 4;
            ctx.fillStyle = "rgba(255,235,59,0.85)";
            ctx.font = "8px monospace";
            ctx.fillText(`Vol z${s.z}`, x - 14, y - 10);
            ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
        });
    },

    _drawProbabilityCloud(ctx, pred, pad, spacing, visLen, yFunc, allData) {
        const lastClose = allData[allData.length - 1].close;
        const x0 = pad + (visLen - 1) * spacing;
        const x1 = x0 + spacing * 10;
        const up = pred.direction === "Rise";
        const col = up ? "rgba(0,229,160,0.18)" : "rgba(255,77,109,0.18)";
        const yC = yFunc(lastClose);
        const spread = 30 * (pred.confidence / 100 + 0.3);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(x0, yC);
        ctx.lineTo(x1, yC - spread);
        ctx.lineTo(x1, yC + spread);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = up ? "rgba(0,229,160,0.7)" : "rgba(255,77,109,0.7)";
        ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x0, yC); ctx.lineTo(x1, yC); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = up ? "#00e5a0" : "#ff4d6d";
        ctx.font = "bold 10px monospace";
        ctx.fillText(`${pred.direction.toUpperCase()} ${pred.confidence}%`, x0 + 4, yC - spread - 4);
    },

    _drawPredictionPanel(ctx, p) {
        const pw = 250, ph = 200, px = 15, py = 15;
        ctx.fillStyle = "rgba(10,8,18,0.96)";
        ctx.strokeStyle = "#ff6b35"; ctx.lineWidth = 1.5;
        this._roundRect(ctx, px, py, pw, ph, 12); ctx.fill(); ctx.stroke();

        ctx.fillStyle = "#ff6b35"; ctx.font = "bold 12px monospace";
        ctx.fillText("☄ NOVA PREDICTION", px + 14, py + 22);
        ctx.strokeStyle = "rgba(255,107,53,0.25)"; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(px + 10, py + 30); ctx.lineTo(px + pw - 10, py + 30); ctx.stroke();

        const up = p.direction === "Rise";
        ctx.fillStyle = up ? "#00e5a0" : "#ff4d6d";
        ctx.font = "bold 22px monospace";
        ctx.fillText(`${up ? "▲" : "▼"} ${p.direction}`, px + 14, py + 58);
        ctx.fillStyle = "#cfd8dc"; ctx.font = "10px monospace";
        ctx.fillText(`next ${p.horizon} bars · confidence ${p.confidence}%`, px + 14, py + 74);

        // probability bar
        const bx = px + 14, by = py + 86, bw = pw - 28, bh = 12;
        ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fillRect(bx, by, bw, bh);
        const grad = ctx.createLinearGradient(bx, by, bx + bw, by);
        grad.addColorStop(0, "#ff4d6d"); grad.addColorStop(0.5, "#ffd54f"); grad.addColorStop(1, "#00e5a0");
        ctx.fillStyle = grad; ctx.fillRect(bx, by, bw * (p.probUp / 100), bh);
        ctx.fillStyle = "#fff";
        ctx.beginPath(); ctx.arc(bx + bw * (p.probUp / 100), by + bh / 2, 5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#90a4ae"; ctx.font = "8px monospace";
        ctx.fillText("FALL", bx, by + bh + 10);
        ctx.fillText("RISE", bx + bw - 18, by + bh + 10);
        ctx.fillStyle = "#eceff1"; ctx.font = "bold 9px monospace";
        ctx.fillText(`${p.probUp}% up-probability`, bx, by + bh + 24);

        // component breakdown
        const rows = [
            ["Momentum", p.components.momentum],
            ["Reversion", p.components.reversion],
            ["Breakout", p.components.breakout],
            ["Volume", p.components.volume],
            ["Stochastic", p.components.stochastic],
            ["Divergence", p.components.divergence],
        ];
        rows.forEach(([label, val], idx) => {
            const yy = py + 140 + idx * 11;
            ctx.fillStyle = "#78909c"; ctx.font = "8px monospace";
            ctx.fillText(label, px + 14, yy);
            ctx.fillStyle = val > 0 ? "#00e5a0" : val < 0 ? "#ff4d6d" : "#b0bec5";
            ctx.fillText((val > 0 ? "+" : "") + val, px + 130, yy);
        });
    },

    _roundRect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
    },
})