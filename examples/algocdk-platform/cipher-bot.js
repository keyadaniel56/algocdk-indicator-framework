/**
 * ╔══════════════════════════════════════════════════════════════════╗
 * ║   CIPHER BOT — Volatility Breakout + RSI Divergence Engine      ║
 * ║                                                                  ║
 * ║  Strategy: Keltner Channel breakout confirmed by RSI divergence  ║
 * ║   • Regular divergence  → reversal signal                        ║
 * ║   • Hidden divergence   → trend continuation signal              ║
 * ║   • Squeeze filter      → only trade when volatility expands     ║
 * ║                                                                  ║
 * ║  Window 1: Keltner Channel + EMA + divergence lines + dots       ║
 * ║  Window 2: Cipher oscillator (divergence strength + squeeze)     ║
 * ╚══════════════════════════════════════════════════════════════════╝
 */
({
  name: "CIPHER BOT — Volatility Breakout & Divergence",
  version: "1.0.0",
  window: 1,
  color: "#f59e0b",

  defaultParams: {
    kcPeriod:    20,
    kcMult:      1.5,
    rsiPeriod:   14,
    divLookback: 30,
    minScore:    2,
    tpDollar:    2,
    lot:         100,
  },

  // Editable-input metadata for the /app bot setup panel.
  paramLabels: {
    kcPeriod:    "Keltner period",
    kcMult:      "Keltner multiplier",
    rsiPeriod:   "RSI period",
    divLookback: "Divergence lookback",
    minScore:    "Min confluence score",
    tpDollar:    "Take profit ($)",
    lot:         "Lot size",
  },
  paramMeta: {
    kcPeriod:    { min: 5, max: 100, step: 1 },
    kcMult:      { min: 0.5, max: 4, step: 0.1 },
    rsiPeriod:   { min: 2, max: 100, step: 1 },
    divLookback: { min: 10, max: 100, step: 1 },
    minScore:    { min: 1, max: 5, step: 1 },
    tpDollar:    { min: 0, max: 1000, step: 1 },
    lot:         { min: 1, max: 100000, step: 10 },
  },
  paramSections: [
    { title: "Trade setup", keys: ["minScore", "tpDollar", "lot"] },
    { title: "More settings", collapsed: true, keys: ["kcPeriod", "kcMult", "rsiPeriod", "divLookback"] },
  ],

  // ── Indicator library ────────────────────────────────────────────
  _ind: {
    ema(closes, n) {
      const k = 2/(n+1), out = new Array(closes.length).fill(null);
      let v = closes[0]; out[0] = v;
      for (let i = 1; i < closes.length; i++) { v = closes[i]*k + v*(1-k); out[i] = v; }
      return out;
    },
    atr(data, n) {
      const out = new Array(data.length).fill(null);
      const trs = data.map((c,i) => i===0 ? c.high-c.low :
        Math.max(c.high-c.low, Math.abs(c.high-data[i-1].close), Math.abs(c.low-data[i-1].close)));
      let v = trs.slice(0,n).reduce((a,b)=>a+b,0)/n; out[n-1]=v;
      for (let i=n; i<data.length; i++) { v=(v*(n-1)+trs[i])/n; out[i]=v; }
      return out;
    },
    rsi(data, n) {
      let g=0,l=0; const out=new Array(data.length).fill(null);
      for(let i=1;i<=n;i++){const d=data[i].close-data[i-1].close;if(d>0)g+=d;else l-=d;}
      let ag=g/n,al=l/n; out[n]=100-100/(1+(al===0?1e9:ag/al));
      for(let i=n+1;i<data.length;i++){
        const d=data[i].close-data[i-1].close;
        ag=(ag*(n-1)+Math.max(0,d))/n; al=(al*(n-1)+Math.max(0,-d))/n;
        out[i]=100-100/(1+(al===0?1e9:ag/al));
      }
      return out;
    },
    // Keltner Channel: EMA ± mult*ATR
    keltner(data, n, mult) {
      const closes = data.map(c=>c.close);
      const mid = this.ema(closes, n);
      const atr = this.atr(data, n);
      const upper = mid.map((v,i) => v!=null&&atr[i]!=null ? v+mult*atr[i] : null);
      const lower = mid.map((v,i) => v!=null&&atr[i]!=null ? v-mult*atr[i] : null);
      return { mid, upper, lower };
    },
    // Bollinger Band width for squeeze detection
    bbWidth(closes, n) {
      const out = new Array(closes.length).fill(null);
      const sma = new Array(closes.length).fill(null);
      for(let i=n-1;i<closes.length;i++) sma[i]=closes.slice(i-n+1,i+1).reduce((a,b)=>a+b,0)/n;
      for(let i=n-1;i<closes.length;i++){
        const m=sma[i], sd=Math.sqrt(closes.slice(i-n+1,i+1).reduce((s,v)=>s+(v-m)**2,0)/n);
        out[i]=sd*2/(m||1)*100; // BB width as % of price
      }
      return out;
    },
    // Stochastic RSI for divergence oscillator
    stochRsi(rsiArr, n) {
      const out = new Array(rsiArr.length).fill(null);
      for(let i=n-1;i<rsiArr.length;i++){
        const slice=rsiArr.slice(i-n+1,i+1).filter(v=>v!=null);
        if(slice.length<n) continue;
        const lo=Math.min(...slice), hi=Math.max(...slice);
        out[i]=hi===lo ? 50 : (rsiArr[i]-lo)/(hi-lo)*100;
      }
      return out;
    },
  },

  // ── Precompute all indicators once ───────────────────────────────
  _precompute(data, params) {
    const key = data.length+'_'+(data[data.length-1]?.close||0);
    if (this._cache?.key===key) return this._cache;
    const h=this._ind, p=params||{};
    const closes=data.map(c=>c.close);
    const kc     = h.keltner(data, p.kcPeriod||20, p.kcMult||1.5);
    const rsi    = h.rsi(data, p.rsiPeriod||14);
    const atr    = h.atr(data, p.kcPeriod||20);
    const bbw    = h.bbWidth(closes, p.kcPeriod||20);
    const srsi   = h.stochRsi(rsi, 14);
    const ema50  = h.ema(closes, 50);

    // Divergence score array: positive=bullish, negative=bearish
    const divScore = new Array(data.length).fill(0);
    const lb = p.divLookback || 30;
    for (let i = lb; i < data.length; i++) {
      if (rsi[i]==null) continue;
      // Look for swing lows/highs in the lookback window
      const priceSlice = closes.slice(i-lb, i+1);
      const rsiSlice   = rsi.slice(i-lb, i+1);
      const priceMin = Math.min(...priceSlice), priceMax = Math.max(...priceSlice);
      const rsiMin   = Math.min(...rsiSlice.filter(v=>v!=null));
      const rsiMax   = Math.max(...rsiSlice.filter(v=>v!=null));
      const priceRange = priceMax-priceMin||1, rsiRange=rsiMax-rsiMin||1;
      // Normalised slopes
      const pSlope = (closes[i]-priceSlice[0])/priceRange;
      const rSlope = (rsi[i]-rsiSlice[0])/rsiRange;
      // Regular bullish divergence: price lower low, RSI higher low
      if (pSlope < -0.3 && rSlope > 0.2) divScore[i] = 2;
      // Regular bearish divergence: price higher high, RSI lower high
      else if (pSlope > 0.3 && rSlope < -0.2) divScore[i] = -2;
      // Hidden bullish: price higher low, RSI lower low (trend continuation up)
      else if (pSlope > 0.1 && rSlope < -0.1) divScore[i] = 1;
      // Hidden bearish: price lower high, RSI higher high (trend continuation down)
      else if (pSlope < -0.1 && rSlope > 0.1) divScore[i] = -1;
    }

    // Squeeze: BB width below its 20-bar average = squeeze ON
    const bbwEma = h.ema(bbw.map(v=>v||0), 20);
    const squeeze = bbw.map((v,i) => v!=null && bbwEma[i]!=null ? v < bbwEma[i] : false);

    // Cipher oscillator: stochRSI mapped to -100..+100 centred at 0
    const cipherOsc = srsi.map((v,i) => {
      if (v==null) return null;
      const centred = (v-50)*2; // -100 to +100
      return centred + (divScore[i]||0)*10; // boost by divergence
    });

    this._cache = { key, kc, rsi, atr, bbw, srsi, ema50, divScore, squeeze, cipherOsc, closes, data };
    return this._cache;
  },

  // ── Signal generator ─────────────────────────────────────────────
  getSignalAt(data, i, params) {
    if (i < 55) return null;
    const p = params||{};
    const cache = this._precompute(data, p);
    const { kc, rsi, divScore, squeeze, closes, ema50 } = cache;
    const minScore = p.minScore||2;

    const price = closes[i];
    const upper = kc.upper[i], lower = kc.lower[i], mid = kc.mid[i];
    const r = rsi[i]||50, rPrev = rsi[i-1]||50;
    const div = divScore[i]||0;
    const sqz = squeeze[i];
    const e50 = ema50[i];

    if (!upper||!lower||!mid) return null;

    // Only trade when squeeze is releasing (was squeezed, now expanding)
    const wasSqueezing = squeeze[i-1]||false;
    const squeezeRelease = wasSqueezing && !sqz;

    let score = 0;
    const signals = [];

    // ── BULLISH conditions ──────────────────────────────────────────
    // 1. Price breaks above upper Keltner Channel
    if (price > upper) score += 2;
    // 2. Bullish divergence
    if (div > 0) score += div;
    // 3. RSI recovering from oversold
    if (r > 30 && r > rPrev && r < 60) score += 1;
    // 4. Price above EMA50
    if (e50 && price > e50) score += 1;
    // 5. Squeeze release bonus
    if (squeezeRelease) score += 1;

    if (score >= minScore) {
      signals.push({ signal: 'buy', score, reason: 'CIPHER BUY | KC break + div:'+div+' RSI:'+r.toFixed(1) });
    }

    // Reset score for bearish
    score = 0;

    // ── BEARISH conditions ──────────────────────────────────────────
    if (price < lower) score += 2;
    if (div < 0) score += Math.abs(div);
    if (r < 70 && r < rPrev && r > 40) score += 1;
    if (e50 && price < e50) score += 1;
    if (squeezeRelease) score += 1;

    if (score >= minScore) {
      signals.push({ signal: 'sell', score, reason: 'CIPHER SELL | KC break + div:'+div+' RSI:'+r.toFixed(1) });
    }

    if (signals.length === 0) return null;
    if (signals.length === 1) return signals[0];
    return signals; // both buy and sell — bot opens both
  },

  // ── calculate — returns cipher oscillator for window 2 ───────────
  calculate(data, params) {
    if (!data||data.length<50) return data.map(()=>null);
    const cache = this._precompute(data, params||{});
    this._cacheSignals(data, params||{});
    return cache.cipherOsc;
  },

  // ── draw — window 1 overlays + window 2 oscillator ───────────────
  draw(ctx, values, pad, spacing, yFunc, params, visibleStartIdx) {
    if (!this._cache) return;
    const { kc, rsi, divScore, squeeze, cipherOsc, ema50, data } = this._cache;
    const start  = visibleStartIdx||0;
    const visLen = values.length;
    const ix = g => pad + (g-start)*spacing + spacing/2;
    const isVis = g => g>=start && g<start+visLen;

    ctx.save();

    // ── EMA50 ─────────────────────────────────────────────────────
    ctx.strokeStyle='rgba(245,158,11,0.5)'; ctx.lineWidth=1; ctx.setLineDash([3,3]);
    ctx.beginPath(); let s=false;
    for(let i=start;i<start+visLen;i++){
      if(!ema50[i]) continue;
      const x=ix(i),y=yFunc(ema50[i]);
      if(!s){ctx.moveTo(x,y);s=true;}else ctx.lineTo(x,y);
    }
    ctx.stroke(); ctx.setLineDash([]);

    // ── Keltner Channel ───────────────────────────────────────────
    const drawKC = (arr, col) => {
      ctx.strokeStyle=col; ctx.lineWidth=1.5; ctx.setLineDash([]);
      ctx.beginPath(); let started=false;
      for(let i=start;i<start+visLen;i++){
        if(arr[i]==null) continue;
        const x=ix(i),y=yFunc(arr[i]);
        if(!started){ctx.moveTo(x,y);started=true;}else ctx.lineTo(x,y);
      }
      ctx.stroke();
    };
    drawKC(kc.upper,'rgba(245,158,11,0.8)');
    drawKC(kc.lower,'rgba(245,158,11,0.8)');
    drawKC(kc.mid,  'rgba(245,158,11,0.35)');

    // KC fill
    ctx.beginPath(); let first=true;
    for(let i=start;i<start+visLen;i++){
      if(kc.upper[i]==null) continue;
      if(first){ctx.moveTo(ix(i),yFunc(kc.upper[i]));first=false;}
      else ctx.lineTo(ix(i),yFunc(kc.upper[i]));
    }
    for(let i=start+visLen-1;i>=start;i--){
      if(kc.lower[i]==null) continue; ctx.lineTo(ix(i),yFunc(kc.lower[i]));
    }
    ctx.closePath(); ctx.fillStyle='rgba(245,158,11,0.05)'; ctx.fill();

    // ── Squeeze dots on KC midline ────────────────────────────────
    for(let i=start;i<start+visLen;i++){
      if(!kc.mid[i]) continue;
      const x=ix(i), y=yFunc(kc.mid[i]);
      ctx.beginPath(); ctx.arc(x,y,2,0,Math.PI*2);
      ctx.fillStyle = squeeze[i] ? 'rgba(245,158,11,0.9)' : 'rgba(100,100,100,0.4)';
      ctx.fill();
    }

    // ── Divergence lines ──────────────────────────────────────────
    for(let i=start+1;i<start+visLen;i++){
      const div=divScore[i]||0, prevDiv=divScore[i-1]||0;
      if(div===0||div===prevDiv) continue;
      const x=ix(i), y=yFunc(data[i]?.close||0);
      if(!data[i]) continue;
      const col = div>0 ? 'rgba(0,193,118,0.7)' : 'rgba(255,77,79,0.7)';
      ctx.strokeStyle=col; ctx.lineWidth=1.5; ctx.setLineDash([2,3]);
      ctx.beginPath(); ctx.moveTo(x,yFunc(data[i].low-Math.abs(div)*0.0002)); ctx.lineTo(x,yFunc(data[i].high+Math.abs(div)*0.0002)); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle=col; ctx.font='bold 8px monospace'; ctx.textAlign='center';
      ctx.fillText(div>0?'▲DIV':'▼DIV', x, div>0?yFunc(data[i].low)+14:yFunc(data[i].high)-6);
    }

    // ── Signal dots ───────────────────────────────────────────────
    if(this._lastSignals){
      this._lastSignals.forEach(sig=>{
        if(!isVis(sig.idx)) return;
        const candle=data[sig.idx]; if(!candle) return;
        const isBuy=sig.signal==='buy';
        const x=ix(sig.idx), y=yFunc(isBuy?candle.low*0.9997:candle.high*1.0003);
        ctx.beginPath(); ctx.arc(x,y,5,0,Math.PI*2);
        ctx.fillStyle=isBuy?'#00c176':'#ff4d4f'; ctx.fill();
        ctx.strokeStyle='#fff'; ctx.lineWidth=1.5; ctx.stroke();
        ctx.fillStyle=isBuy?'#00c176':'#ff4d4f'; ctx.font='bold 8px monospace'; ctx.textAlign='center';
        ctx.fillText(isBuy?'B':'S', x, y+(isBuy?14:-8));
      });
    }

    // ── Info panel ────────────────────────────────────────────────
    this._drawPanel(ctx, params, start, visLen);

    // ── Window 2: Cipher oscillator ───────────────────────────────
    this._drawOscillator(ctx, values, pad, spacing, start, visLen, params);

    ctx.restore();
  },

  _drawOscillator(ctx, osc, pad, spacing, startIdx, visLen, params) {
    const canvas = ctx.canvas;
    // Don't draw if built-in oscillators (RSI/MACD/Stoch/ATR) are already using window 2
    if (typeof indicators !== 'undefined' &&
        indicators.some(ind => ['rsi','macd','stoch','atr'].includes(ind.type))) {
      return;
    }
    const oscH = (window.window2Height)||(canvas.width<600?100:180);
    const handleH = 8;
    const mainH = window.mainChartHeight||(canvas.height-pad*2-oscH-handleH);
    const oscY = pad+mainH+handleH;

    // Background
    const bg=ctx.createLinearGradient(0,oscY,0,oscY+oscH);
    bg.addColorStop(0,'#0e1117'); bg.addColorStop(1,'#161b22');
    ctx.fillStyle=bg; ctx.fillRect(pad,oscY,canvas.width-pad*2,oscH);
    ctx.strokeStyle='#30363d'; ctx.lineWidth=1;
    ctx.strokeRect(pad,oscY,canvas.width-pad*2,oscH);
    window.window2Bounds={x:pad,y:oscY,width:canvas.width-pad*2,height:oscH};

    // Zero line + grid
    const midY=oscY+oscH/2;
    ctx.strokeStyle='rgba(245,158,11,0.3)'; ctx.lineWidth=1; ctx.setLineDash([4,4]);
    ctx.beginPath(); ctx.moveTo(pad,midY); ctx.lineTo(canvas.width-pad,midY); ctx.stroke();
    ctx.setLineDash([]);
    [-50,50].forEach(lv=>{
      const y=oscY+oscH/2-(lv/100)*oscH/2;
      ctx.strokeStyle='#21262d'; ctx.lineWidth=1;
      ctx.beginPath(); ctx.moveTo(pad,y); ctx.lineTo(canvas.width-pad,y); ctx.stroke();
    });

    // Bars coloured by value
    osc.forEach((val,i)=>{
      if(val==null) return;
      const x=pad+i*spacing;
      const barH=Math.abs(val)/100*(oscH/2);
      const y=val>=0?midY-barH:midY;
      const col=val>=0?'rgba(0,193,118,0.7)':'rgba(255,77,79,0.7)';
      ctx.fillStyle=col; ctx.fillRect(x,y,Math.max(spacing-1,1),barH);
    });

    // Squeeze dots at bottom of oscillator
    if(this._cache?.squeeze){
      const sq=this._cache.squeeze;
      for(let i=0;i<visLen;i++){
        const gi=startIdx+i;
        if(gi>=sq.length) break;
        const x=pad+i*spacing+spacing/2;
        ctx.beginPath(); ctx.arc(x,oscY+oscH-4,2,0,Math.PI*2);
        ctx.fillStyle=sq[gi]?'#f59e0b':'rgba(100,100,100,0.3)'; ctx.fill();
      }
    }

    // Line overlay
    ctx.beginPath(); let ls=false;
    osc.forEach((val,i)=>{
      if(val==null) return;
      const x=pad+i*spacing+spacing/2, y=midY-(val/100)*(oscH/2);
      if(!ls){ctx.moveTo(x,y);ls=true;}else ctx.lineTo(x,y);
    });
    ctx.strokeStyle='#f59e0b'; ctx.lineWidth=1.5; ctx.globalAlpha=0.8; ctx.stroke();
    ctx.globalAlpha=1;

    // Labels
    ctx.fillStyle='#f59e0b'; ctx.font='bold 10px monospace'; ctx.textAlign='left';
    ctx.fillText('CIPHER',pad+6,oscY+14);
    ctx.fillStyle='rgba(245,158,11,0.5)'; ctx.font='8px monospace';
    ctx.fillText('● squeeze',pad+70,oscY+oscH-2);
  },

  _drawPanel(ctx, params, start, visLen) {
    if(!this._cache) return;
    const {rsi,divScore,squeeze,kc,closes}=this._cache;
    const last=start+visLen-1;
    const r=rsi[last]||50, div=divScore[last]||0, sqz=squeeze[last]||false;
    const price=closes[last]||0, upper=kc.upper[last], lower=kc.lower[last];
    const sig=this._lastSignals?.[this._lastSignals.length-1];
    const pw=200,ph=150,px=10,py=40,r8=8;

    ctx.save(); ctx.globalAlpha=0.93;
    ctx.fillStyle='rgba(8,10,20,0.96)'; ctx.strokeStyle='rgba(245,158,11,0.5)'; ctx.lineWidth=1;
    ctx.beginPath();
    ctx.moveTo(px+r8,py); ctx.lineTo(px+pw-r8,py); ctx.quadraticCurveTo(px+pw,py,px+pw,py+r8);
    ctx.lineTo(px+pw,py+ph-r8); ctx.quadraticCurveTo(px+pw,py+ph,px+pw-r8,py+ph);
    ctx.lineTo(px+r8,py+ph); ctx.quadraticCurveTo(px,py+ph,px,py+ph-r8);
    ctx.lineTo(px,py+r8); ctx.quadraticCurveTo(px,py,px+r8,py); ctx.closePath();
    ctx.fill(); ctx.stroke(); ctx.globalAlpha=1;

    ctx.fillStyle='#f59e0b'; ctx.font='bold 11px monospace';
    ctx.fillText('⬡ CIPHER BOT',px+10,py+18);
    ctx.strokeStyle='rgba(245,158,11,0.2)'; ctx.beginPath(); ctx.moveTo(px+8,py+24); ctx.lineTo(px+pw-8,py+24); ctx.stroke();

    const row=(lbl,val,col,y)=>{
      ctx.fillStyle='rgba(160,180,200,0.8)'; ctx.font='9px monospace'; ctx.fillText(lbl,px+10,py+y);
      ctx.fillStyle=col; ctx.font='bold 10px monospace'; ctx.fillText(val,px+100,py+y);
    };
    const divLabel = div>1?'Bull Regular':div===1?'Bull Hidden':div<-1?'Bear Regular':div===-1?'Bear Hidden':'None';
    const divCol   = div>0?'#00c176':div<0?'#ff4d4f':'#5a7090';
    row('RSI',       r.toFixed(1),                          r>60?'#ff4d4f':r<40?'#00c176':'#ffa500', 38);
    row('DIVERGENCE',divLabel,                              divCol, 52);
    row('SQUEEZE',   sqz?'ON — wait':'OFF — trade',         sqz?'#f59e0b':'#00c176', 66);
    row('KC BREAK',  upper&&price>upper?'ABOVE':lower&&price<lower?'BELOW':'INSIDE', upper&&price>upper?'#00c176':lower&&price<lower?'#ff4d4f':'#5a7090', 80);
    if(sig){
      row('SIGNAL',sig.signal.toUpperCase(),sig.signal==='buy'?'#00c176':'#ff4d4f',96);
      row('SCORE', String(sig.score),'#e6edf3',110);
    }else{
      row('SIGNAL','NONE','#5a7090',96);
    }
    ctx.restore();
  },

  _cacheSignals(data, params) {
    this._cache.data=data;
    const sigs=[];
    for(let i=55;i<data.length;i++){
      const r=this.getSignalAt(data,i,params);
      if(!r) continue;
      const arr=Array.isArray(r)?r:[r];
      arr.forEach(s=>sigs.push({idx:i,...s}));
    }
    this._lastSignals=sigs.slice(-300);
  },
})
