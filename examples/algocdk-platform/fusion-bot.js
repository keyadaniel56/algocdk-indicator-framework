/**
 * ╔══════════════════════════════════════════════════════════════════╗
 * ║   FUSION BOT — MACD + Stochastic + MA + Bollinger Band          ║
 * ║                                                                  ║
 * ║  Window 1: BB bands + MA14 + MA50                               ║
 * ║  Window 2: MACD histogram + Stochastic + MA of oscillator       ║
 * ║  Config panel: live settings editable on the chart              ║
 * ╚══════════════════════════════════════════════════════════════════╝
 *
 * Signal logic (all must align):
 *  BUY  — price above MA50, MA14 > MA50, BB lower touch/bounce,
 *          MACD hist turning positive, Stoch < 80 and rising
 *  SELL — price below MA50, MA14 < MA50, BB upper touch/bounce,
 *          MACD hist turning negative, Stoch > 20 and falling
 *
 * Config panel: click the ⚙ button on the chart to open settings.
 */
({
  name: "FUSION BOT — MACD + Stoch + BB + MA",
  version: "1.0.0",
  window: 1,
  color: "#38bdf8",

  defaultParams: {
    ma14Period:  14,
    ma50Period:  50,
    maType:      "EMA",   // "EMA" or "SMA"
    bbPeriod:    20,
    bbStd:       2.0,
    macdFast:    12,
    macdSlow:    26,
    macdSignal:  9,
    stochK:      14,
    stochD:      3,
    stochOB:     80,
    stochOS:     20,
    minScore:    3,
    tpDollar:    2,
    lot:         100,
  },

  // Editable-input metadata for the /app bot setup panel.
  paramLabels: {
    ma14Period: "MA14 period",
    ma50Period: "MA50 period",
    maType:     "MA type",
    bbPeriod:   "Bollinger period",
    bbStd:      "Bollinger std dev",
    macdFast:   "MACD fast EMA",
    macdSlow:   "MACD slow EMA",
    macdSignal: "MACD signal line",
    stochK:     "Stochastic %K",
    stochD:     "Stochastic %D",
    stochOB:    "Stoch overbought",
    stochOS:    "Stoch oversold",
    minScore:   "Min confluence score",
    tpDollar:   "Take profit ($)",
    lot:        "Lot size",
  },
  inputOptions: {
    maType: ["EMA", "SMA"],
  },
  paramMeta: {
    ma14Period: { min: 3, max: 100, step: 1 },
    ma50Period: { min: 10, max: 200, step: 1 },
    bbPeriod:   { min: 5, max: 100, step: 1 },
    bbStd:      { min: 0.5, max: 4, step: 0.1 },
    macdFast:   { min: 2, max: 100, step: 1 },
    macdSlow:   { min: 2, max: 200, step: 1 },
    macdSignal: { min: 2, max: 50, step: 1 },
    stochK:     { min: 2, max: 50, step: 1 },
    stochD:     { min: 2, max: 20, step: 1 },
    stochOB:    { min: 50, max: 100, step: 1 },
    stochOS:    { min: 0, max: 50, step: 1 },
    minScore:   { min: 1, max: 5, step: 1 },
    tpDollar:   { min: 0, max: 1000, step: 1 },
    lot:        { min: 1, max: 100000, step: 10 },
  },
  paramSections: [
    { title: "Trade setup", keys: ["minScore", "tpDollar", "lot", "maType"] },
    { title: "More settings", collapsed: true, keys: ["ma14Period", "ma50Period", "bbPeriod", "bbStd", "macdFast", "macdSlow", "macdSignal", "stochK", "stochD", "stochOB", "stochOS"] },
  ],

  // ── Indicator library ────────────────────────────────────────────
  _ind: {
    sma(c, n) {
      const o = new Array(c.length).fill(null);
      for (let i = n-1; i < c.length; i++) o[i] = c.slice(i-n+1,i+1).reduce((a,b)=>a+b,0)/n;
      return o;
    },
    ema(c, n) {
      const k=2/(n+1), o=new Array(c.length).fill(null);
      let v=c[0]; o[0]=v;
      for (let i=1;i<c.length;i++){v=c[i]*k+v*(1-k);o[i]=v;}
      return o;
    },
    ma(c, n, type) { return type==='SMA' ? this.sma(c,n) : this.ema(c,n); },
    bb(c, n, std) {
      const mid = this.sma(c, n);
      const upper = new Array(c.length).fill(null);
      const lower = new Array(c.length).fill(null);
      for (let i=n-1;i<c.length;i++){
        const m=mid[i], sd=Math.sqrt(c.slice(i-n+1,i+1).reduce((s,v)=>s+(v-m)**2,0)/n);
        upper[i]=m+std*sd; lower[i]=m-std*sd;
      }
      return {mid, upper, lower};
    },
    macd(c, fast, slow, sig) {
      const ef=this.ema(c,fast), es=this.ema(c,slow);
      const line=ef.map((v,i)=>v!=null&&es[i]!=null?v-es[i]:null);
      const k=2/(sig+1); let sv=0; let started=false;
      const signal=new Array(c.length).fill(null);
      for(let i=0;i<c.length;i++){
        if(line[i]==null) continue;
        if(!started){sv=line[i];started=true;}else sv=line[i]*k+sv*(1-k);
        signal[i]=sv;
      }
      const hist=line.map((v,i)=>v!=null&&signal[i]!=null?v-signal[i]:null);
      return {line, signal, hist};
    },
    stoch(data, k, d) {
      const kArr=new Array(data.length).fill(null);
      for(let i=k-1;i<data.length;i++){
        const sl=data.slice(i-k+1,i+1);
        const lo=Math.min(...sl.map(c=>c.low)), hi=Math.max(...sl.map(c=>c.high));
        kArr[i]=hi===lo?50:(data[i].close-lo)/(hi-lo)*100;
      }
      const dArr=this.sma(kArr.map(v=>v||0),d);
      return {k:kArr, d:dArr};
    },
  },

  // ── Precompute ───────────────────────────────────────────────────
  _precompute(data, params) {
    const key=data.length+'_'+(data[data.length-1]?.close||0)+'_'+JSON.stringify(params).slice(0,40);
    if(this._cache?.key===key) return this._cache;
    const h=this._ind, p=params||{};
    const closes=data.map(c=>c.close);
    const ma14  = h.ma(closes, p.ma14Period||14, p.maType||'EMA');
    const ma50  = h.ma(closes, p.ma50Period||50, p.maType||'EMA');
    const bb    = h.bb(closes, p.bbPeriod||20, p.bbStd||2.0);
    const macdD = h.macd(closes, p.macdFast||12, p.macdSlow||26, p.macdSignal||9);
    const stochD= h.stoch(data, p.stochK||14, p.stochD||3);
    // MA of MACD histogram for window 2
    const macdHistMa = h.ema(macdD.hist.map(v=>v||0), 9);
    this._cache={key,ma14,ma50,bb,macdD,stochD,macdHistMa,closes,data};
    return this._cache;
  },

  // ── Signal ───────────────────────────────────────────────────────
  getSignalAt(data, i, params) {
    if (i < 60) return null;
    const p = params||{};
    const cache = this._precompute(data, p);
    const {ma14,ma50,bb,macdD,stochD,closes} = cache;
    const price=closes[i], m14=ma14[i], m50=ma50[i];
    const bbu=bb.upper[i], bbl=bb.lower[i], bbm=bb.mid[i];
    const hist=macdD.hist[i]||0, histP=macdD.hist[i-1]||0;
    const sk=stochD.k[i]||50, skP=stochD.k[i-1]||50;
    const ob=p.stochOB||80, os=p.stochOS||20;
    const minScore=p.minScore||3;
    if(!m14||!m50||!bbu||!bbl) return null;

    let buyScore=0, sellScore=0;

    // MA alignment
    if(m14>m50) buyScore+=1; else sellScore+=1;
    // Price vs MA50
    if(price>m50) buyScore+=1; else sellScore+=1;
    // BB touch
    if(price<=bbl*1.001) buyScore+=2;
    if(price>=bbu*0.999) sellScore+=2;
    // MACD histogram turning
    if(hist>0&&hist>histP) buyScore+=2;
    if(hist<0&&hist<histP) sellScore+=2;
    // Stochastic
    if(sk<ob&&sk>skP&&sk>os) buyScore+=1;
    if(sk>os&&sk<skP&&sk<ob) sellScore+=1;
    // Stoch oversold/overbought
    if(sk<os) buyScore+=1;
    if(sk>ob) sellScore+=1;

    const results=[];
    if(buyScore>=minScore)  results.push({signal:'buy',  score:buyScore,  reason:'FUSION BUY  score:'+buyScore});
    if(sellScore>=minScore) results.push({signal:'sell', score:sellScore, reason:'FUSION SELL score:'+sellScore});
    if(results.length===0) return null;
    if(results.length===1) return results[0];
    return results;
  },

  // ── calculate ────────────────────────────────────────────────────
  calculate(data, params) {
    if(!data||data.length<60) return data.map(()=>null);
    const cache=this._precompute(data, params||{});
    this._cacheSignals(data, params||{});
    // Return MACD histogram for window 2 routing (not used directly — we draw manually)
    return cache.macdD.hist;
  },

  // ── draw ─────────────────────────────────────────────────────────
  draw(ctx, values, pad, spacing, yFunc, params, visibleStartIdx) {
    if(!this._cache) return;
    const {ma14,ma50,bb,macdD,stochD,macdHistMa,data} = this._cache;
    const start=visibleStartIdx||0, visLen=values.length;
    const ix=g=>pad+(g-start)*spacing+spacing/2;
    const isVis=g=>g>=start&&g<start+visLen;

    ctx.save();

    // ── Window 1: BB ─────────────────────────────────────────────
    const drawLine=(arr,col,w,dash)=>{
      ctx.strokeStyle=col;ctx.lineWidth=w;ctx.setLineDash(dash||[]);
      ctx.beginPath();let s=false;
      for(let i=start;i<start+visLen;i++){
        if(arr[i]==null)continue;
        const x=ix(i),y=yFunc(arr[i]);
        if(!s){ctx.moveTo(x,y);s=true;}else ctx.lineTo(x,y);
      }
      ctx.stroke();ctx.setLineDash([]);
    };
    drawLine(bb.upper,'rgba(56,189,248,0.8)',1.5,[4,3]);
    drawLine(bb.lower,'rgba(56,189,248,0.8)',1.5,[4,3]);
    drawLine(bb.mid,  'rgba(56,189,248,0.3)',1,[2,4]);
    // BB fill
    ctx.beginPath();let first=true;
    for(let i=start;i<start+visLen;i++){
      if(bb.upper[i]==null)continue;
      if(first){ctx.moveTo(ix(i),yFunc(bb.upper[i]));first=false;}
      else ctx.lineTo(ix(i),yFunc(bb.upper[i]));
    }
    for(let i=start+visLen-1;i>=start;i--){
      if(bb.lower[i]==null)continue;ctx.lineTo(ix(i),yFunc(bb.lower[i]));
    }
    ctx.closePath();ctx.fillStyle='rgba(56,189,248,0.04)';ctx.fill();

    // ── MA14 + MA50 ───────────────────────────────────────────────
    drawLine(ma14,'rgba(251,191,36,0.9)',1.5);
    drawLine(ma50,'rgba(167,139,250,0.9)',1.5);
    // Labels
    const labelMA=(arr,col,lbl)=>{
      for(let i=start+visLen-1;i>=start;i--){
        if(arr[i]!=null){
          ctx.fillStyle=col;ctx.font='bold 9px monospace';ctx.textAlign='left';
          ctx.fillText(lbl,ix(i)+4,yFunc(arr[i])-4);break;
        }
      }
    };
    labelMA(ma14,'rgba(251,191,36,0.9)','MA'+((params?.ma14Period)||14));
    labelMA(ma50,'rgba(167,139,250,0.9)','MA'+((params?.ma50Period)||50));

    // ── Signal dots ───────────────────────────────────────────────
    if(this._lastSignals){
      this._lastSignals.forEach(sig=>{
        if(!isVis(sig.idx))return;
        const candle=data[sig.idx];if(!candle)return;
        const isBuy=sig.signal==='buy';
        const x=ix(sig.idx),y=yFunc(isBuy?candle.low*0.9997:candle.high*1.0003);
        ctx.beginPath();ctx.arc(x,y,5,0,Math.PI*2);
        ctx.fillStyle=isBuy?'#00c176':'#ff4d4f';ctx.fill();
        ctx.strokeStyle='#fff';ctx.lineWidth=1.5;ctx.stroke();
        ctx.fillStyle=isBuy?'#00c176':'#ff4d4f';ctx.font='bold 8px monospace';ctx.textAlign='center';
        ctx.fillText(isBuy?'B':'S',x,y+(isBuy?14:-8));
      });
    }

    // ── Window 2: MACD + Stoch + MA ──────────────────────────────
    this._drawWindow2(ctx, values, pad, spacing, start, visLen, params, macdD, stochD, macdHistMa);

    // ── Config panel ──────────────────────────────────────────────
    this._drawConfigPanel(ctx, params, pad);

    ctx.restore();
  },

  _drawWindow2(ctx, values, pad, spacing, startIdx, visLen, params, macdD, stochD, macdHistMa) {
    const canvas=ctx.canvas;
    const oscH=(window.window2Height)||(canvas.width<600?100:180);
    const handleH=8;
    const mainH=window.mainChartHeight||(canvas.height-pad*2-oscH-handleH);
    const oscY=pad+mainH+handleH;
    const oscW=canvas.width-pad*2;
    const ob=params?.stochOB||80, os=params?.stochOS||20;

    // Background with depth gradient
    const bg=ctx.createLinearGradient(0,oscY,0,oscY+oscH);
    bg.addColorStop(0,'#0d1117');bg.addColorStop(0.5,'#0a0e17');bg.addColorStop(1,'#060a12');
    ctx.fillStyle=bg;ctx.fillRect(pad,oscY,oscW,oscH);
    // Top accent separator
    const sepG=ctx.createLinearGradient(pad,oscY,pad+oscW,oscY);
    sepG.addColorStop(0,'transparent');sepG.addColorStop(0.2,'#1e2d45');sepG.addColorStop(0.8,'#1e2d45');sepG.addColorStop(1,'transparent');
    ctx.strokeStyle=sepG;ctx.lineWidth=1;
    ctx.beginPath();ctx.moveTo(pad,oscY);ctx.lineTo(pad+oscW,oscY);ctx.stroke();
    ctx.strokeStyle='#1a2035';ctx.lineWidth=1;ctx.strokeRect(pad,oscY,oscW,oscH);
    window.window2Bounds={x:pad,y:oscY,width:oscW,height:oscH};
    // Resize handle
    const hw=40,hx=pad+oscW/2-20;
    ctx.fillStyle='rgba(255,255,255,0.07)';
    ctx.beginPath();ctx.roundRect(hx,oscY+2,hw,4,2);ctx.fill();

    // Split: top 55% = MACD, bottom 45% = Stoch
    const macdH=Math.floor(oscH*0.55), stochH=oscH-macdH;
    const stochY=oscY+macdH;

    // ── MACD section ──────────────────────────────────────────────
    const hist=macdD.hist;
    const visHist=hist.slice(startIdx,startIdx+visLen).filter(v=>v!=null);
    const maxH=Math.max(...visHist.map(Math.abs),0.0001);
    const macdMidY=oscY+macdH/2;

    // Zero line
    ctx.strokeStyle='rgba(56,189,248,0.3)';ctx.lineWidth=1;ctx.setLineDash([3,3]);
    ctx.beginPath();ctx.moveTo(pad,macdMidY);ctx.lineTo(canvas.width-pad,macdMidY);ctx.stroke();
    ctx.setLineDash([]);

    // Histogram bars with gradient
    for(let i=0;i<visLen;i++){
      const v=hist[startIdx+i];if(v==null)continue;
      const x=pad+i*spacing;
      const bw=Math.max(spacing-1,1);
      const bh=Math.abs(v)/maxH*(macdH/2-2);
      const isPos=v>=0;
      const barTop=isPos?macdMidY-bh:macdMidY;
      const barGrad=ctx.createLinearGradient(0,barTop,0,barTop+bh);
      if(isPos){barGrad.addColorStop(0,'rgba(0,193,118,0.9)');barGrad.addColorStop(1,'rgba(0,193,118,0.2)');}
      else{barGrad.addColorStop(0,'rgba(255,77,79,0.2)');barGrad.addColorStop(1,'rgba(255,77,79,0.9)');}
      ctx.fillStyle=barGrad;ctx.fillRect(x,barTop,bw,bh);
    }

    // MACD line
    ctx.beginPath();let ms=false;
    for(let i=0;i<visLen;i++){
      const v=macdD.line[startIdx+i];if(v==null)continue;
      const x=pad+i*spacing+spacing/2;
      const y=macdMidY-(v/maxH)*(macdH/2-2);
      if(!ms){ctx.moveTo(x,y);ms=true;}else ctx.lineTo(x,y);
    }
    ctx.strokeStyle='rgba(56,189,248,0.9)';ctx.lineWidth=1.5;ctx.stroke();

    // Signal line
    ctx.beginPath();let ss=false;
    for(let i=0;i<visLen;i++){
      const v=macdD.signal[startIdx+i];if(v==null)continue;
      const x=pad+i*spacing+spacing/2;
      const y=macdMidY-(v/maxH)*(macdH/2-2);
      if(!ss){ctx.moveTo(x,y);ss=true;}else ctx.lineTo(x,y);
    }
    ctx.strokeStyle='rgba(251,191,36,0.8)';ctx.lineWidth=1;ctx.stroke();

    // MA of MACD hist
    ctx.beginPath();let mms=false;
    for(let i=0;i<visLen;i++){
      const v=macdHistMa[startIdx+i];if(v==null)continue;
      const x=pad+i*spacing+spacing/2;
      const y=macdMidY-(v/maxH)*(macdH/2-2);
      if(!mms){ctx.moveTo(x,y);mms=true;}else ctx.lineTo(x,y);
    }
    ctx.strokeStyle='rgba(167,139,250,0.7)';ctx.lineWidth=1;ctx.setLineDash([2,3]);ctx.stroke();ctx.setLineDash([]);

    // MACD label badge
    ctx.fillStyle='rgba(0,0,0,0.5)';ctx.beginPath();ctx.roundRect(pad+4,oscY+4,52,14,3);ctx.fill();
    ctx.fillStyle='rgba(56,189,248,0.9)';ctx.font='bold 9px monospace';ctx.textAlign='left';
    ctx.fillText('MACD',pad+8,oscY+14);

    // Divider
    ctx.strokeStyle='#1a2035';ctx.lineWidth=1;
    ctx.beginPath();ctx.moveTo(pad,stochY);ctx.lineTo(canvas.width-pad,stochY);ctx.stroke();

    // ── Stochastic section ────────────────────────────────────────
    const stochScale=v=>stochY+stochH-(v/100)*stochH;

    // OB/OS zone shading
    ctx.fillStyle='rgba(255,77,79,0.04)';
    ctx.fillRect(pad,stochY,oscW,stochScale(ob)-stochY);
    ctx.fillStyle='rgba(0,193,118,0.04)';
    ctx.fillRect(pad,stochScale(os),oscW,stochY+stochH-stochScale(os));

    // OB/OS lines
    [ob,os,50].forEach(lv=>{
      const y=stochScale(lv);
      ctx.strokeStyle=lv===50?'rgba(100,100,100,0.2)':lv===ob?'rgba(255,77,79,0.3)':'rgba(0,193,118,0.3)';
      ctx.lineWidth=1;ctx.setLineDash(lv===50?[2,4]:[3,3]);
      ctx.beginPath();ctx.moveTo(pad,y);ctx.lineTo(canvas.width-pad,y);ctx.stroke();
      ctx.setLineDash([]);
      if(lv!==50){
        ctx.fillStyle=lv===ob?'rgba(255,77,79,0.5)':'rgba(0,193,118,0.5)';
        ctx.font='9px monospace';ctx.textAlign='right';
        ctx.fillText(lv,canvas.width-pad-4,y-3);
      }
    });

    // %K line
    ctx.beginPath();let ks=false;
    for(let i=0;i<visLen;i++){
      const v=stochD.k[startIdx+i];if(v==null)continue;
      const x=pad+i*spacing+spacing/2,y=stochScale(v);
      if(!ks){ctx.moveTo(x,y);ks=true;}else ctx.lineTo(x,y);
    }
    ctx.strokeStyle='rgba(56,189,248,0.9)';ctx.lineWidth=1.5;ctx.stroke();

    // %D line
    ctx.beginPath();let ds=false;
    for(let i=0;i<visLen;i++){
      const v=stochD.d[startIdx+i];if(v==null)continue;
      const x=pad+i*spacing+spacing/2,y=stochScale(v);
      if(!ds){ctx.moveTo(x,y);ds=true;}else ctx.lineTo(x,y);
    }
    ctx.strokeStyle='rgba(251,191,36,0.8)';ctx.lineWidth=1;ctx.stroke();

    // Stoch label badge
    ctx.fillStyle='rgba(0,0,0,0.5)';ctx.beginPath();ctx.roundRect(pad+4,stochY+4,52,14,3);ctx.fill();
    ctx.fillStyle='rgba(56,189,248,0.9)';ctx.font='bold 9px monospace';ctx.textAlign='left';
    ctx.fillText('STOCH',pad+8,stochY+14);

    // Current value badges
    const lastK=[...Array(visLen).keys()].reverse().map(i=>stochD.k[startIdx+i]).find(v=>v!=null);
    if(lastK!=null){
      const bY=stochScale(lastK);
      const isOB=lastK>ob,isOS=lastK<os;
      const bc=isOB?'#ff4d4f':isOS?'#00c176':'rgba(56,189,248,0.9)';
      ctx.fillStyle=bc;ctx.globalAlpha=0.9;
      ctx.beginPath();ctx.roundRect(canvas.width-pad-36,bY-8,36,16,3);ctx.fill();
      ctx.globalAlpha=1;ctx.fillStyle='#fff';ctx.font='bold 9px monospace';ctx.textAlign='right';
      ctx.fillText(lastK.toFixed(1),canvas.width-pad-4,bY+4);
    }
  },

  // ── Config panel (drawn on chart, click ⚙ to open modal) ────────
  _drawConfigPanel(ctx, params, pad) {
    const p=params||{};
    const px=10,py=40,pw=210,ph=30,r=6;
    // Small pill button
    ctx.save();
    ctx.fillStyle='rgba(8,10,20,0.92)';
    ctx.strokeStyle='rgba(56,189,248,0.5)';
    ctx.lineWidth=1;
    ctx.beginPath();
    ctx.moveTo(px+r,py);ctx.lineTo(px+pw-r,py);ctx.quadraticCurveTo(px+pw,py,px+pw,py+r);
    ctx.lineTo(px+pw,py+ph-r);ctx.quadraticCurveTo(px+pw,py+ph,px+pw-r,py+ph);
    ctx.lineTo(px+r,py+ph);ctx.quadraticCurveTo(px,py+ph,px,py+ph-r);
    ctx.lineTo(px,py+r);ctx.quadraticCurveTo(px,py,px+r,py);
    ctx.closePath();ctx.fill();ctx.stroke();

    ctx.fillStyle='#38bdf8';ctx.font='bold 10px monospace';ctx.textAlign='left';
    ctx.fillText('⬡ FUSION BOT',px+8,py+19);
    ctx.fillStyle='rgba(56,189,248,0.6)';ctx.font='9px monospace';
    const maLabel=p.maType||'EMA';
    ctx.fillText(maLabel+(p.ma14Period||14)+'/'+maLabel+(p.ma50Period||50)+
      '  BB'+(p.bbPeriod||20)+'  MACD'+(p.macdFast||12)+'/'+(p.macdSlow||26),px+8,py+29+8);

    // ⚙ button
    ctx.fillStyle='rgba(56,189,248,0.15)';
    ctx.strokeStyle='rgba(56,189,248,0.5)';
    ctx.beginPath();ctx.roundRect(px+pw+4,py,24,ph,4);ctx.fill();ctx.stroke();
    ctx.fillStyle='#38bdf8';ctx.font='14px monospace';ctx.textAlign='center';
    ctx.fillText('⚙',px+pw+16,py+ph/2+5);

    ctx.restore();

    // Store gear button bounds for click detection
    this._gearBounds={x:px+pw+4,y:py,w:24,h:ph};
  },

  // ── Click handler — called by chart if registered ────────────────
  onChartClick(x, y, params) {
    const b=this._gearBounds;
    if(!b) return false;
    if(x>=b.x&&x<=b.x+b.w&&y>=b.y&&y<=b.y+b.h){
      this._openConfigModal(params);
      return true; // consumed
    }
    return false;
  },

  _openConfigModal(params) {
    const existing=document.getElementById('fusionConfigModal');
    if(existing){existing.remove();return;}
    const p=params||{};
    const modal=document.createElement('div');
    modal.id='fusionConfigModal';
    modal.style.cssText='position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:99998;background:#0a0e17;border:1px solid rgba(56,189,248,0.4);border-radius:14px;padding:20px;width:320px;font-family:monospace;box-shadow:0 8px 40px rgba(0,0,0,0.8);';

    const field=(id,label,val,type,min,max,step)=>`
      <div style="margin-bottom:10px;">
        <div style="font-size:9px;color:#4a6080;font-weight:700;text-transform:uppercase;letter-spacing:0.8px;margin-bottom:4px;">${label}</div>
        <input id="fc_${id}" type="${type||'number'}" value="${val}" ${min!==undefined?'min='+min:''} ${max!==undefined?'max='+max:''} ${step?'step='+step:''}
          style="width:100%;background:#161b22;border:1px solid #2b2f3a;color:#e6edf3;padding:7px 10px;border-radius:7px;font-size:13px;font-weight:700;outline:none;font-family:monospace;">
      </div>`;

    modal.innerHTML=`
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;">
        <div style="font-size:14px;font-weight:800;color:#38bdf8;">⚙ FUSION BOT Config</div>
        <button onclick="document.getElementById('fusionConfigModal').remove()" style="background:#1a2035;border:1px solid #2b3a50;color:#8b949e;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:12px;">✕</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:0 12px;">
        ${field('ma14Period','MA Fast Period',p.ma14Period||14,'number',2,200)}
        ${field('ma50Period','MA Slow Period',p.ma50Period||50,'number',2,500)}
        <div style="margin-bottom:10px;grid-column:span 2;">
          <div style="font-size:9px;color:#4a6080;font-weight:700;text-transform:uppercase;letter-spacing:0.8px;margin-bottom:4px;">MA Type</div>
          <select id="fc_maType" style="width:100%;background:#161b22;border:1px solid #2b2f3a;color:#e6edf3;padding:7px 10px;border-radius:7px;font-size:13px;font-weight:700;outline:none;font-family:monospace;">
            <option value="EMA" ${(p.maType||'EMA')==='EMA'?'selected':''}>EMA</option>
            <option value="SMA" ${p.maType==='SMA'?'selected':''}>SMA</option>
          </select>
        </div>
        ${field('bbPeriod','BB Period',p.bbPeriod||20,'number',5,100)}
        ${field('bbStd','BB Std Dev',p.bbStd||2.0,'number',0.5,4,0.1)}
        ${field('macdFast','MACD Fast',p.macdFast||12,'number',2,50)}
        ${field('macdSlow','MACD Slow',p.macdSlow||26,'number',5,100)}
        ${field('macdSignal','MACD Signal',p.macdSignal||9,'number',2,30)}
        ${field('stochK','Stoch %K',p.stochK||14,'number',2,50)}
        ${field('stochD','Stoch %D',p.stochD||3,'number',1,20)}
        ${field('stochOB','Stoch OB',p.stochOB||80,'number',51,99)}
        ${field('stochOS','Stoch OS',p.stochOS||20,'number',1,49)}
        ${field('minScore','Min Score',p.minScore||3,'number',1,10)}
        ${field('tpDollar','Take Profit ($)',p.tpDollar||2,'number',0.1,1000,0.1)}
        ${field('lot','Lot Size ($)',p.lot||100,'number',1,100000)}
      </div>
      <button onclick="window._fusionApplyConfig()" style="width:100%;margin-top:8px;padding:10px;background:linear-gradient(135deg,#0ea5e9,#38bdf8);color:#fff;border:none;border-radius:8px;font-size:13px;font-weight:800;cursor:pointer;">✓ Apply & Redraw</button>`;

    document.body.appendChild(modal);

    // Apply handler
    const self=this;
    const applyFn=function(){
      const g=id=>document.getElementById('fc_'+id);
      const gn=(id,def)=>parseFloat(g(id)?.value)||def;
      const gs=(id,def)=>g(id)?.value||def;
      Object.assign(params,{
        ma14Period: gn('ma14Period',14), ma50Period: gn('ma50Period',50),
        maType:     gs('maType','EMA'),
        bbPeriod:   gn('bbPeriod',20),  bbStd:      gn('bbStd',2.0),
        macdFast:   gn('macdFast',12),  macdSlow:   gn('macdSlow',26), macdSignal: gn('macdSignal',9),
        stochK:     gn('stochK',14),    stochD:     gn('stochD',3),
        stochOB:    gn('stochOB',80),   stochOS:    gn('stochOS',20),
        minScore:   gn('minScore',3),   tpDollar:   gn('tpDollar',2), lot: gn('lot',100),
      });
      self._cache=null;
      modal.remove();
      if(typeof draw==='function') draw();
      if(typeof activeLabStrategy!=='undefined'&&activeLabStrategy){
        activeLabStrategy.params=Object.assign(activeLabStrategy.params||{},params);
      }
    };
    window._fusionApplyConfig=applyFn;
  },

  _cacheSignals(data, params) {
    this._cache.data=data;
    const sigs=[];
    for(let i=60;i<data.length;i++){
      const r=this.getSignalAt(data,i,params);
      if(!r) continue;
      const arr=Array.isArray(r)?r:[r];
      arr.forEach(s=>sigs.push({idx:i,...s}));
    }
    this._lastSignals=sigs.slice(-300);
  },
})
