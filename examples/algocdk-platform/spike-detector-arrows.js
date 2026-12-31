({
  name: "SPIKE ARROWS — Market Spike Identifier",
  window: 1,
  color: "#ff6b35",
  defaultParams: {
    sensitivity: 3,
    volumeThreshold: 2.0,
    priceThreshold: 1.5,
    atrPeriod: 14,
    lookback: 20,
    showLabels: true,
    arrowSize: 10,
    arrowLength: 30,
  },

  _utils: {
    avg(arr) {
      if (!arr || arr.length === 0) return 0;
      return arr.reduce((a, b) => a + b, 0) / arr.length;
    },
    percentChange(from, to) {
      return ((to - from) / from) * 100;
    },
  },

  _indicators: {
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
      const result = new Array(data.length).fill(null);
      let val = tr.slice(0, period).reduce((a, b) => a + b, 0) / period;
      result[period - 1] = val;
      for (let i = period; i < data.length; i++) {
        val = (val * (period - 1) + tr[i]) / period;
        result[i] = val;
      }
      return result;
    },
  },

  calculate: function (data, params) {
    if (!data || data.length < params.lookback + params.atrPeriod) {
      return data.map(() => null);
    }
    const atrArr = this._indicators.atr(data, params.atrPeriod);
    this._computed = {
      spikes: this._detectSpikes(data, atrArr, params, this._utils),
      allData: data,
    };
    return data.map(() => null);
  },

  draw: function (ctx, values, pad, spacing, yFunc, params, visibleStartIdx) {
    if (!this._computed) return;
    const { spikes, allData } = this._computed;
    const start = visibleStartIdx || 0;
    const end = start + values.length;
    const ix = (gi) => pad + (gi - start) * spacing + spacing / 2;
    const isVis = (idx) => idx >= start && idx < end;

    const S = params.arrowSize || 10;       // arrowhead half-width
    const L = params.arrowLength || 30;     // total arrow stem length
    const GAP = 8;                          // gap between arrow tip and candle wick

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

      const glowColor =
        spike.bias === "bullish"
          ? "rgba(0,255,136,0.25)"
          : spike.bias === "bearish"
          ? "rgba(255,68,68,0.25)"
          : "rgba(255,170,0,0.25)";

      if (spike.bias === "bullish" || spike.type === "Volatility") {
        // Arrow ABOVE candle, pointing UP
        const tipY = yFunc(candle.high) - GAP;
        const stemBaseY = tipY + L;               // stem starts here
        const headBaseY = tipY + S * 1.8;         // arrowhead base

        // Glow effect behind arrow
        ctx.save();
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;

        // Stem (thick)
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x, stemBaseY);
        ctx.lineTo(x, headBaseY);
        ctx.stroke();

        // Arrowhead (filled triangle)
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x, tipY);
        ctx.lineTo(x - S, headBaseY);
        ctx.lineTo(x + S, headBaseY);
        ctx.closePath();
        ctx.fill();

        // Arrowhead outline for crispness
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.restore();

        // Labels
        if (params.showLabels) {
          ctx.font = "bold 10px Arial";
          ctx.textAlign = "center";
          ctx.fillStyle = color;
          ctx.fillText(spike.type, x, stemBaseY + 14);
          ctx.font = "9px Arial";
          ctx.fillStyle = "#dddddd";
          ctx.fillText(spike.info, x, stemBaseY + 25);
        }

      } else {
        // Arrow BELOW candle, pointing DOWN
        const tipY = yFunc(candle.low) + GAP;
        const stemBaseY = tipY - L;
        const headBaseY = tipY - S * 1.8;

        // Glow
        ctx.save();
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;

        // Stem
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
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

        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.restore();

        // Labels
        if (params.showLabels) {
          ctx.font = "bold 10px Arial";
          ctx.textAlign = "center";
          ctx.fillStyle = color;
          ctx.fillText(spike.type, x, stemBaseY - 6);
          ctx.font = "9px Arial";
          ctx.fillStyle = "#dddddd";
          ctx.fillText(spike.info, x, stemBaseY - 17);
        }
      }
    });

    // Info panel
    const visibleSpikes = spikes.filter((s) => isVis(s.idx));
    ctx.font = "bold 11px Arial";
    ctx.fillStyle = "#ff6b35";
    ctx.textAlign = "left";
    ctx.fillText("SPIKE ARROWS", pad + 10, 20);
    ctx.font = "9px Arial";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(`Spikes: ${visibleSpikes.length}`, pad + 10, 32);

    const legend = [
      { color: "#00ff88", text: "▲ Bullish" },
      { color: "#ff4444", text: "▼ Bearish" },
      { color: "#ffaa00", text: "▲ Volatility" },
    ];
    let ly = 44;
    legend.forEach((item) => {
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, pad + 10, ly);
      ly += 11;
    });

    ctx.restore();
  },

  _detectSpikes(data, atrArr, params, u) {
    const spikes = [];
    const lookback = params.lookback;

    for (let i = lookback + params.atrPeriod; i < data.length; i++) {
      const current = data[i];
      const prev = data[i - 1];

      // VOLUME SPIKE
      if (current.volume) {
        const recentVolumes = data.slice(i - lookback, i).map((c) => c.volume || 0);
        const avgVolume = u.avg(recentVolumes);
        if (avgVolume > 0) {
          const volumeRatio = current.volume / avgVolume;
          const threshold = params.volumeThreshold / (params.sensitivity * 0.5);
          if (volumeRatio > threshold) {
            const priceChange = u.percentChange(current.open, current.close);
            spikes.push({
              idx: i,
              type: priceChange > 0 ? "Vol ↑" : "Vol ↓",
              bias: priceChange > 0 ? "bullish" : "bearish",
              info: `${volumeRatio.toFixed(1)}x`,
            });
          }
        }
      }

      // PRICE SPIKE
      const totalChange = u.percentChange(prev.close, current.close);
      const priceThresh = params.priceThreshold * (params.sensitivity * 0.4);
      if (Math.abs(totalChange) > priceThresh) {
        const recentChanges = [];
        for (let j = i - lookback; j < i; j++) {
          recentChanges.push(Math.abs(u.percentChange(data[j].open, data[j].close)));
        }
        const avgChange = u.avg(recentChanges);
        if (Math.abs(totalChange) > avgChange * 2) {
          spikes.push({
            idx: i,
            type: totalChange > 0 ? "Price ↑" : "Price ↓",
            bias: totalChange > 0 ? "bullish" : "bearish",
            info: `${totalChange > 0 ? "+" : ""}${totalChange.toFixed(2)}%`,
          });
        }
      }

      // VOLATILITY SPIKE
      const currentATR = atrArr[i];
      if (currentATR) {
        const recentATRs = atrArr.slice(i - lookback, i).filter((v) => v !== null);
        const avgATR = u.avg(recentATRs);
        if (avgATR > 0) {
          const atrRatio = currentATR / avgATR;
          const volThresh = 1.8 / (params.sensitivity * 0.4);
          if (atrRatio > volThresh) {
            const priceChange = u.percentChange(current.open, current.close);
            spikes.push({
              idx: i,
              type: "Volatility",
              bias: priceChange > 0 ? "bullish" : "bearish",
              info: `ATR ${atrRatio.toFixed(1)}x`,
            });
          }
        }
      }
    }

    return spikes;
  },
})