({
  name: "NEURAL SIGNAL AI v2",
  window: 1,
  color: "#00d4ff",
  
  defaultParams: {
    sensitivity: 3,
    minConfidence: 50,  // Lowered for testing
    lookback: 30,       // Reduced for earlier signals
    
    // Buy parameters
    bullishRSIThreshold: 40,
    bullishVolumeSpike: 1.5,
    bullishWickRatio: 2.0,
    
    // Sell parameters
    bearishRSIThreshold: 60,
    bearishVolumeSpike: 1.5,
    bearishWickRatio: 2.0,
    
    showReasons: true,
    soundEnabled: false,
    signalSize: 10,
  },
  
  // Simple utility functions
  _util: {
    avg(arr) {
      if (!arr || arr.length === 0) return 0;
      return arr.reduce((a,b) => a + b, 0) / arr.length;
    },
    
    std(arr) {
      if (!arr || arr.length < 2) return 0;
      const m = this.avg(arr);
      return Math.sqrt(arr.reduce((s,v) => s + Math.pow(v - m, 2), 0) / arr.length);
    },
    
    rsi(closes, period) {
      const changes = [];
      for (let i = 1; i < closes.length; i++) {
        changes.push(closes[i] - closes[i-1]);
      }
      
      const rsi = new Array(closes.length).fill(50);
      let gains = 0, losses = 0;
      
      // First period
      for (let i = 0; i < period && i < changes.length; i++) {
        if (changes[i] >= 0) gains += changes[i];
        else losses -= changes[i];
      }
      
      let avgGain = gains / period;
      let avgLoss = losses / period;
      rsi[period] = avgLoss === 0 ? 100 : 100 - (100 / (1 + avgGain/avgLoss));
      
      // Subsequent periods
      for (let i = period + 1; i < closes.length; i++) {
        const change = changes[i-1];
        avgGain = (avgGain * (period-1) + Math.max(change, 0)) / period;
        avgLoss = (avgLoss * (period-1) + Math.max(-change, 0)) / period;
        rsi[i] = avgLoss === 0 ? 100 : 100 - (100 / (1 + avgGain/avgLoss));
      }
      
      return rsi;
    },
    
    ema(values, period) {
      const k = 2 / (period + 1);
      const ema = [values[0]];
      for (let i = 1; i < values.length; i++) {
        ema.push(values[i] * k + ema[i-1] * (1 - k));
      }
      return ema;
    }
  },
  
  calculate: function(data, params) {
    console.log("AI Indicator calculating...", data ? data.length : 0);
    
    if (!data || data.length < 20) {
      console.log("Not enough data");
      return data.map(() => null);
    }
    
    const closes = data.map(d => d.close);
    const highs = data.map(d => d.high);
    const lows = data.map(d => d.low);
    const volumes = data.map(d => d.volume || 0);
    
    // Calculate indicators
    const rsi = this._util.rsi(closes, 14);
    const ema20 = this._util.ema(closes, 20);
    const ema50 = this._util.ema(closes, 50);
    
    // Calculate volume average and std
    const volumeWindow = 20;
    const signals = [];
    
    // Scan for signals
    for (let i = Math.max(20, params.lookback); i < data.length; i++) {
      const candle = data[i];
      const prevCandle = data[i-1];
      
      if (!candle || !prevCandle) continue;
      
      let buyScore = 0;
      let sellScore = 0;
      let buyReasons = [];
      let sellReasons = [];
      
      // 1. RSI Signal
      if (rsi[i] && rsi[i-1]) {
        if (rsi[i] <= params.bullishRSIThreshold && rsi[i] > rsi[i-1]) {
          const score = (params.bullishRSIThreshold - rsi[i]) * 2;
          buyScore += Math.min(score, 30);
          buyReasons.push(`RSI ${rsi[i].toFixed(0)}`);
        }
        if (rsi[i] >= params.bearishRSIThreshold && rsi[i] < rsi[i-1]) {
          const score = (rsi[i] - params.bearishRSIThreshold) * 2;
          sellScore += Math.min(score, 30);
          sellReasons.push(`RSI ${rsi[i].toFixed(0)}`);
        }
      }
      
      // 2. Volume Spike
      if (i >= volumeWindow) {
        const volSlice = volumes.slice(i - volumeWindow, i);
        const avgVol = this._util.avg(volSlice);
        const volRatio = candle.volume / avgVol;
        
        if (volRatio >= params.bullishVolumeSpike && candle.close > candle.open) {
          buyScore += Math.min(volRatio * 15, 35);
          buyReasons.push(`VOL ${volRatio.toFixed(1)}x`);
        }
        if (volRatio >= params.bearishVolumeSpike && candle.close < candle.open) {
          sellScore += Math.min(volRatio * 15, 35);
          sellReasons.push(`VOL ${volRatio.toFixed(1)}x`);
        }
      }
      
      // 3. Wick Signals (rejection)
      const body = Math.abs(candle.close - candle.open);
      const upperWick = candle.high - Math.max(candle.open, candle.close);
      const lowerWick = Math.min(candle.open, candle.close) - candle.low;
      const range = candle.high - candle.low;
      
      if (body > 0 && range > 0) {
        // Long lower wick (bullish rejection)
        if (lowerWick / body >= params.bullishWickRatio && lowerWick > range * 0.3) {
          buyScore += 25;
          buyReasons.push(`WICK ↓`);
        }
        // Long upper wick (bearish rejection)
        if (upperWick / body >= params.bearishWickRatio && upperWick > range * 0.3) {
          sellScore += 25;
          sellReasons.push(`WICK ↑`);
        }
      }
      
      // 4. EMA Crossover
      if (i >= 20) {
        if (ema20[i-1] <= ema50[i-1] && ema20[i] > ema50[i]) {
          buyScore += 30;
          buyReasons.push(`GOLD CROSS`);
        }
        if (ema20[i-1] >= ema50[i-1] && ema20[i] < ema50[i]) {
          sellScore += 30;
          sellReasons.push(`DEATH CROSS`);
        }
      }
      
      // 5. Price Action - Engulfing Pattern
      const isBullEngulf = candle.close > candle.open &&
                          prevCandle.close < prevCandle.open &&
                          candle.close > prevCandle.open &&
                          candle.open < prevCandle.close;
      const isBearEngulf = candle.close < candle.open &&
                          prevCandle.close > prevCandle.open &&
                          candle.close < prevCandle.open &&
                          candle.open > prevCandle.close;
      
      if (isBullEngulf) {
        buyScore += 25;
        buyReasons.push(`ENGULF ↑`);
      }
      if (isBearEngulf) {
        sellScore += 25;
        sellReasons.push(`ENGULF ↓`);
      }
      
      // 6. Momentum
      if (i >= 5) {
        const momentum = ((candle.close - closes[i-5]) / closes[i-5]) * 100;
        if (momentum > 2 && candle.close > candle.open) {
          buyScore += Math.min(momentum * 3, 20);
          buyReasons.push(`MOM +${momentum.toFixed(1)}%`);
        }
        if (momentum < -2 && candle.close < candle.open) {
          sellScore += Math.min(Math.abs(momentum) * 3, 20);
          sellReasons.push(`MOM ${momentum.toFixed(1)}%`);
        }
      }
      
      // Apply sensitivity
      const sensFactor = 3 / params.sensitivity;
      buyScore *= sensFactor;
      sellScore *= sensFactor;
      
      // Determine signal
      const minScore = params.minConfidence;
      let signal = null;
      let confidence = 0;
      let reasons = "";
      
      if (buyScore > sellScore && buyScore >= minScore) {
        signal = "BUY";
        confidence = Math.min(Math.round(buyScore), 99);
        reasons = buyReasons.slice(0, 2).join(" · ");
        console.log(`BUY signal at ${i}: score=${buyScore}, reasons=${reasons}`);
      } 
      else if (sellScore > buyScore && sellScore >= minScore) {
        signal = "SELL";
        confidence = Math.min(Math.round(sellScore), 99);
        reasons = sellReasons.slice(0, 2).join(" · ");
        console.log(`SELL signal at ${i}: score=${sellScore}, reasons=${reasons}`);
      }
      
      if (signal) {
        signals.push({
          idx: i,
          type: signal,
          confidence: confidence,
          reasons: reasons,
          price: candle.close
        });
      }
    }
    
    // Remove duplicates within 3 bars
    const unique = [];
    for (const sig of signals) {
      let duplicate = false;
      for (let j = 0; j < unique.length; j++) {
        if (Math.abs(unique[j].idx - sig.idx) <= 3) {
          if (sig.confidence > unique[j].confidence) {
            unique[j] = sig;
          }
          duplicate = true;
          break;
        }
      }
      if (!duplicate) unique.push(sig);
    }
    
    console.log(`Total signals detected: ${unique.length}`);
    this._signals = unique;
    this._data = data;
    
    return data.map(() => null);
  },
  
  draw: function(ctx, values, pad, spacing, yFunc, params, visibleStartIdx) {
    console.log("Drawing indicator, signals:", this._signals ? this._signals.length : 0);
    
    if (!this._signals || this._signals.length === 0) {
      // Draw "no signals" message
      ctx.save();
      ctx.font = "11px Arial";
      ctx.fillStyle = "#888888";
      ctx.textAlign = "center";
      ctx.fillText("🤖 AI READY - Waiting for signals...", pad + 200, 30);
      ctx.restore();
      return;
    }
    
    const start = visibleStartIdx || 0;
    const end = start + values.length;
    const getX = (index) => pad + (index - start) * spacing + spacing/2;
    const isVisible = (idx) => idx >= start && idx <= end;
    
    ctx.save();
    
    // Draw each signal
    for (const signal of this._signals) {
      if (!isVisible(signal.idx)) continue;
      
      const candle = this._data[signal.idx];
      if (!candle) continue;
      
      const x = getX(signal.idx);
      const isBuy = signal.type === "BUY";
      const isSell = signal.type === "SELL";
      
      // Colors based on confidence
      const confidenceAlpha = 0.5 + (signal.confidence / 200);
      const mainColor = isBuy ? "#00ff88" : "#ff3355";
      const glowColor = isBuy ? "rgba(0, 255, 136, 0.5)" : "rgba(255, 51, 85, 0.5)";
      
      // Position the signal (below for buy, above for sell)
      const signalY = isBuy ? yFunc(candle.low) - 20 : yFunc(candle.high) + 20;
      const size = params.signalSize || 10;
      
      // Glow effect
      ctx.save();
      ctx.shadowBlur = 15;
      ctx.shadowColor = glowColor;
      
      // Draw circle background
      ctx.beginPath();
      ctx.arc(x, signalY, size * 0.8, 0, Math.PI * 2);
      ctx.fillStyle = mainColor;
      ctx.fill();
      
      // Inner white dot
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.arc(x, signalY, size * 0.4, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      
      // Signal arrow/text
      ctx.font = `bold ${Math.floor(size * 0.9)}px Arial`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = isBuy ? "#00aa66" : "#aa2255";
      ctx.fillText(isBuy ? "▲" : "▼", x, signalY);
      ctx.restore();
      
      // Confidence ring
      ctx.beginPath();
      ctx.arc(x, signalY, size * 1.1, 0, (signal.confidence / 100) * Math.PI * 2 - Math.PI/2);
      ctx.strokeStyle = mainColor;
      ctx.lineWidth = 2;
      ctx.stroke();
      
      // Confidence text
      ctx.font = `bold ${Math.floor(size * 0.5)}px monospace`;
      ctx.fillStyle = mainColor;
      ctx.shadowBlur = 0;
      ctx.fillText(`${signal.confidence}%`, x, signalY);
      
      // Signal label
      ctx.font = `bold ${Math.floor(size * 0.6)}px Arial`;
      ctx.fillStyle = mainColor;
      const labelY = isBuy ? signalY + size + 5 : signalY - size - 5;
      ctx.fillText(isBuy ? "BUY" : "SELL", x, labelY);
      
      // AI reasons tooltip
      if (params.showReasons && signal.reasons) {
        ctx.font = `italic 7px monospace`;
        ctx.fillStyle = "#aaaaff";
        const reasonY = isBuy ? labelY + 12 : labelY - 12;
        ctx.fillText(signal.reasons, x, reasonY);
      }
      
      // Connection to candle (dashed line)
      ctx.beginPath();
      ctx.setLineDash([2, 3]);
      ctx.moveTo(x, isBuy ? yFunc(candle.high) : yFunc(candle.low));
      ctx.lineTo(x, isBuy ? signalY + size/2 : signalY - size/2);
      ctx.strokeStyle = mainColor;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    
    // Draw HUD panel
    const visibleSignals = this._signals.filter(s => isVisible(s.idx));
    const buys = visibleSignals.filter(s => s.type === "BUY").length;
    const sells = visibleSignals.filter(s => s.type === "SELL").length;
    const avgConf = visibleSignals.length 
      ? Math.round(visibleSignals.reduce((a,b) => a + b.confidence, 0) / visibleSignals.length)
      : 0;
    
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(0, 0, 0, 0.7)";
    ctx.fillRect(pad + 5, 10, 180, 55);
    ctx.strokeStyle = "#00d4ff";
    ctx.lineWidth = 1;
    ctx.strokeRect(pad + 5, 10, 180, 55);
    
    ctx.font = "bold 9px monospace";
    ctx.fillStyle = "#00d4ff";
    ctx.textAlign = "left";
    ctx.fillText("🤖 NEURAL SIGNAL AI", pad + 12, 23);
    
    ctx.font = "8px monospace";
    ctx.fillStyle = "#00ff88";
    ctx.fillText(`▲ BUY: ${buys}`, pad + 12, 36);
    ctx.fillStyle = "#ff3355";
    ctx.fillText(`▼ SELL: ${sells}`, pad + 70, 36);
    ctx.fillStyle = "#ffaa44";
    ctx.fillText(`⚡ ${avgConf}%`, pad + 130, 36);
    
    ctx.font = "7px monospace";
    ctx.fillStyle = "#888888";
    ctx.fillText(`Sensitivity: ${params.sensitivity} | Min: ${params.minConfidence}%`, pad + 12, 50);
    ctx.restore();
    
    ctx.restore();
  }
})