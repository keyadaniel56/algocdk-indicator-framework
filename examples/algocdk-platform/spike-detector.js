({
  name: "SPIKE DETECTOR — Market Spike Identifier",
  window: 1,
  color: "#ff6b35",
  defaultParams: {
    sensitivity: 3,
    volumeThreshold: 2.0,
    priceThreshold: 1.5,
    atrPeriod: 14,
    lookback: 20,
    showLabels: true,
  },

  _utils: {
    avg(arr) {
      if (!arr || arr.length === 0) return 0;
      return arr.reduce((a, b) => a + b, 0) / arr.length;
    },
    stdDev(arr) {
      if (!arr || arr.length === 0) return 0;
      const m = this.avg(arr);
      return Math.sqrt(arr.reduce((s, v) => s + (v - m) ** 2, 0) / arr.length);
    },
    percentChange(from, to) {
      return ((to - from) / from) * 100;
    },
  },

  _indicators: {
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
  },

  calculate: function(data, params) {
    if (!data || data.length < params.lookback + params.atrPeriod) {
      return data.map(() => null);
    }

    const u = this._utils;
    const ind = this._indicators;
    const atrArr = ind.atr(data, params.atrPeriod);
    const spikes = this._detectSpikes(data, atrArr, params, u);

    this._computed = {
      spikes,
      allData: data,
    };

    return data.map(() => null);
  },

  draw: function(ctx, values, pad, spacing, yFunc, params, visibleStartIdx) {
    if (!this._computed) return;
    
    const { spikes, allData } = this._computed;
    const start = visibleStartIdx || 0;
    const end = start + values.length;
    const ix = gi => pad + (gi - start) * spacing + spacing / 2;
    const isVis = idx => idx >= start && idx < end;

    ctx.save();

    // Draw spikes
    spikes.forEach(spike => {
      if (!isVis(spike.idx)) return;
      const candle = allData[spike.idx];
      if (!candle) return;

      const x = ix(spike.idx);
      const color = spike.bias === "bullish" ? "#00ff88" : spike.bias === "bearish" ? "#ff4444" : "#ffaa00";
      const candleHigh = yFunc(candle.high);

      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 2;

      // Draw connecting line
      ctx.beginPath();
      ctx.moveTo(x, candleHigh);
      ctx.lineTo(x, candleHigh - 10);
      ctx.stroke();

      // Draw spike marker
      ctx.beginPath();
      ctx.arc(x, candleHigh - 15, 5, 0, Math.PI * 2);
      ctx.fill();

      // Draw strength bars
      for (let i = 0; i < spike.strength && i < 5; i++) {
        ctx.fillRect(x - 8 + i * 4, candleHigh - 25, 2, 6);
      }

      // Draw label
      if (params.showLabels) {
        ctx.font = "bold 10px Arial";
        ctx.fillStyle = color;
        ctx.textAlign = "center";
        ctx.fillText(spike.type, x, candleHigh - 30);
        
        ctx.font = "9px Arial";
        ctx.fillStyle = "#ffffff";
        ctx.fillText(spike.info, x, candleHigh - 42);
      }
    });

    // Draw info panel
    const visibleSpikes = spikes.filter(s => isVis(s.idx));
    
    ctx.font = "bold 12px Arial";
    ctx.fillStyle = "#ff6b35";
    ctx.textAlign = "left";
    ctx.fillText("SPIKE DETECTOR", pad + 10, 20);
    
    ctx.font = "10px Arial";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(`Spikes: ${visibleSpikes.length}`, pad + 10, 35);
    
    // Legend
    ctx.font = "9px Arial";
    const legend = [
      { color: "#00ff88", text: "↑ Bullish" },
      { color: "#ff4444", text: "↓ Bearish" },
      { color: "#ffaa00", text: "⚡ Volatility" },
    ];
    
    let y = 50;
    legend.forEach(item => {
      ctx.fillStyle = item.color;
      ctx.fillText("●", pad + 10, y);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(item.text, pad + 20, y);
      y += 12;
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
        const recentVolumes = data.slice(i - lookback, i).map(c => c.volume || 0);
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
              strength: Math.min(5, Math.floor(volumeRatio)),
              info: `${volumeRatio.toFixed(1)}x`,
              price: current.close,
            });
          }
        }
      }
      
      // PRICE SPIKE
      const totalChange = u.percentChange(prev.close, current.close);
      const threshold = params.priceThreshold * (params.sensitivity * 0.4);
      
      if (Math.abs(totalChange) > threshold) {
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
            strength: Math.min(5, Math.floor(Math.abs(totalChange) / threshold)),
            info: `${totalChange > 0 ? '+' : ''}${totalChange.toFixed(2)}%`,
            price: current.close,
          });
        }
      }
      
      // VOLATILITY SPIKE
      const currentATR = atrArr[i];
      if (currentATR) {
        const recentATRs = atrArr.slice(i - lookback, i).filter(v => v !== null);
        const avgATR = u.avg(recentATRs);
        
        if (avgATR > 0) {
          const atrRatio = currentATR / avgATR;
          const volThreshold = 1.8 / (params.sensitivity * 0.4);
          
          if (atrRatio > volThreshold) {
            const priceChange = u.percentChange(current.open, current.close);
            spikes.push({
              idx: i,
              type: "Volatility",
              bias: priceChange > 0 ? "bullish" : "bearish",
              strength: Math.min(5, Math.floor(atrRatio)),
              info: `ATR ${atrRatio.toFixed(1)}x`,
              price: current.close,
            });
          }
        }
      }
    }
    
    return spikes;
  },
})
