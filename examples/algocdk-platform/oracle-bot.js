/**
 * ORACLE BOT — Adaptive Regime Strategy v2
 * Precomputes all indicators once. Ranging=BB mean reversion, Trending=pullback.
 */
({
  name: "ORACLE BOT — Adaptive Regime Engine",
  version: "2.0.0",
  window: 1,
  color: "#a78bfa",
  defaultParams: { bbPeriod:20, bbStd:2.0, rsiPeriod:14, adxPeriod:14, regimeThresh:25, slPct:1.0, tpPct:2.0, lot:100 },

  // Editable-input metadata for the /app bot setup panel.
  paramLabels: {
    bbPeriod:     "Bollinger period",
    bbStd:        "Bollinger std dev",
    rsiPeriod:    "RSI period",
    adxPeriod:    "ADX period",
    regimeThresh: "Trend regime ADX",
    slPct:        "Stop loss %",
    tpPct:        "Take profit %",
    lot:          "Lot size",
  },
  paramMeta: {
    bbPeriod:     { min: 5, max: 100, step: 1 },
    bbStd:        { min: 0.5, max: 4, step: 0.1 },
    rsiPeriod:    { min: 2, max: 100, step: 1 },
    adxPeriod:    { min: 5, max: 100, step: 1 },
    regimeThresh: { min: 10, max: 50, step: 1 },
    slPct:        { min: 0.1, max: 10, step: 0.1 },
    tpPct:        { min: 0.1, max: 20, step: 0.1 },
    lot:          { min: 1, max: 100000, step: 10 },
  },
  paramSections: [
    { title: "Trade setup", keys: ["regimeThresh", "slPct", "tpPct", "lot"] },
    { title: "More settings", collapsed: true, keys: ["bbPeriod", "bbStd", "rsiPeriod", "adxPeriod"] },
  ],

  _ind: {
    sma(c,n){const o=new Array(c.length).fill(null);for(let i=n-1;i<c.length;i++)o[i]=c.slice(i-n+1,i+1).reduce((a,b)=>a+b,0)/n;return o;},
    stdDev(c,n,s){const o=new Array(c.length).fill(null);for(let i=n-1;i<c.length;i++){const m=s[i],v=c.slice(i-n+1,i+1).reduce((a,x)=>a+(x-m)**2,0)/n;o[i]=Math.sqrt(v);}return o;},
    rsi(data,n){let g=0,l=0;const o=new Array(data.length).fill(null);for(let i=1;i<=n;i++){const d=data[i].close-data[i-1].close;if(d>0)g+=d;else l-=d;}let ag=g/n,al=l/n;o[n]=100-100/(1+(al===0?1e9:ag/al));for(let i=n+1;i<data.length;i++){const d=data[i].close-data[i-1].close;ag=(ag*(n-1)+Math.max(0,d))/n;al=(al*(n-1)+Math.max(0,-d))/n;o[i]=100-100/(1+(al===0?1e9:ag/al));}return o;},
    adx(data,n){const o=new Array(data.length).fill(null),pDM=[],mDM=[],tr=[];for(let i=1;i<data.length;i++){const up=data[i].high-data[i-1].high,dn=data[i-1].low-data[i].low;pDM.push(up>dn&&up>0?up:0);mDM.push(dn>up&&dn>0?dn:0);tr.push(Math.max(data[i].high-data[i].low,Math.abs(data[i].high-data[i-1].close),Math.abs(data[i].low-data[i-1].close)));}const sm=a=>{let s=a.slice(0,n).reduce((x,y)=>x+y,0);const r=[s];for(let i=n;i<a.length;i++){s=s-s/n+a[i];r.push(s);}return r;};const sTR=sm(tr),sPDM=sm(pDM),sMDM=sm(mDM);const dx=sTR.map((t,i)=>{const p=(sPDM[i]/(t||1))*100,m=(sMDM[i]/(t||1))*100;return(Math.abs(p-m)/((p+m)||1))*100;});let av=dx.slice(0,n).reduce((a,b)=>a+b,0)/n;const arr=[av];for(let i=n;i<dx.length;i++){av=(av*(n-1)+dx[i])/n;arr.push(av);}for(let i=0;i<arr.length;i++)o[i+n*2]=arr[i];return o;},
    ema(c,n){const k=2/(n+1),o=new Array(c.length).fill(null);let v=c[0];o[0]=v;for(let i=1;i<c.length;i++){v=c[i]*k+v*(1-k);o[i]=v;}return o;},
    slope(c,n){if(c.length<n)return 0;const pts=c.slice(-n),mx=(n-1)/2,my=pts.reduce((a,b)=>a+b,0)/n;let num=0,den=0;pts.forEach((v,i)=>{num+=(i-mx)*(v-my);den+=(i-mx)**2;});return den===0?0:num/den;},
  },

  _precompute(data,params){
    const key=data.length+'_'+(data[data.length-1]?.close||0);
    if(this._cache?.key===key)return this._cache;
    const h=this._ind,p=params||{};
    const closes=data.map(c=>c.close);
    const sma=h.sma(closes,p.bbPeriod||20);
    const sd=h.stdDev(closes,p.bbPeriod||20,sma);
    const std=p.bbStd||2.0;
    const upper=sma.map((v,i)=>v!=null&&sd[i]!=null?v+std*sd[i]:null);
    const lower=sma.map((v,i)=>v!=null&&sd[i]!=null?v-std*sd[i]:null);
    const rsi=h.rsi(data,p.rsiPeriod||14);
    const adxArr=h.adx(data,p.adxPeriod||14);
    const ema20=h.ema(closes,20);
    const thresh=p.regimeThresh||25;
    const composite=data.map((_,i)=>{
      const adx=adxArr[i],r=rsi[i];
      if(adx==null||r==null)return null;
      const u=upper[i],l=lower[i];
      if(adx>thresh)return r;
      if(u==null||l==null)return null;
      const range=u-l;return range>0?(closes[i]-l)/range*100:50;
    });
    this._cache={key,sma,upper,lower,rsi,adxArr,ema20,composite,closes,data};
    return this._cache;
  },

  getSignalAt(data,i,params){
    if(i<55)return null;
    const p=params||{},thresh=p.regimeThresh||25;
    const cache=this._precompute(data,p);
    const{sma,upper,lower,rsi,adxArr,ema20,closes}=cache;
    const adx=adxArr[i]||0,r=rsi[i]||50,rP=rsi[i-1]||50;
    const u=upper[i],l=lower[i],m=sma[i],price=closes[i],e20=ema20[i];
    const trending=adx>thresh;
    if(!u||!l||!m)return null;
    const slope=this._ind.slope(closes.slice(0,i+1),20);
    if(!trending){
      if(price<=l*1.002&&r<38&&r>rP){return{signal:'buy',score:parseFloat((1.5+(38-r)/10).toFixed(2)),reason:'Range BUY RSI:'+r.toFixed(1)};}
      if(price>=u*0.998&&r>62&&r<rP){return{signal:'sell',score:parseFloat((1.5+(r-62)/10).toFixed(2)),reason:'Range SELL RSI:'+r.toFixed(1)};}
    }else{
      if(slope>0&&price<=m*1.003&&price>=l&&r>40&&r>rP&&e20&&price>e20*0.998){return{signal:'buy',score:parseFloat((1.5+adx/50).toFixed(2)),reason:'Trend BUY ADX:'+adx.toFixed(1)};}
      if(slope<0&&price>=m*0.997&&price<=u&&r<60&&r<rP&&e20&&price<e20*1.002){return{signal:'sell',score:parseFloat((1.5+adx/50).toFixed(2)),reason:'Trend SELL ADX:'+adx.toFixed(1)};}
    }
    return null;
  },

  calculate(data,params){
    if(!data||data.length<50)return data.map(()=>null);
    const cache=this._precompute(data,params||{});
    this._cacheSignals(data,params||{});
    return cache.composite;
  },

  draw(ctx,values,pad,spacing,yFunc,params,visibleStartIdx){
    if(!this._cache)return;
    const{sma,upper,lower,adxArr,data}=this._cache;
    const start=visibleStartIdx||0,visLen=values.length;
    const ix=g=>pad+(g-start)*spacing+spacing/2;
    const isVis=g=>g>=start&&g<start+visLen;
    ctx.save();
    const band=(arr,col,dash)=>{ctx.strokeStyle=col;ctx.lineWidth=1;ctx.setLineDash(dash||[]);ctx.beginPath();let s=false;for(let i=start;i<start+visLen;i++){if(arr[i]==null)continue;const x=ix(i),y=yFunc(arr[i]);if(!s){ctx.moveTo(x,y);s=true;}else ctx.lineTo(x,y);}ctx.stroke();ctx.setLineDash([]);};
    band(upper,'rgba(167,139,250,0.7)',[4,3]);
    band(lower,'rgba(167,139,250,0.7)',[4,3]);
    band(sma,'rgba(167,139,250,0.3)',[2,4]);
    ctx.beginPath();let first=true;
    for(let i=start;i<start+visLen;i++){if(upper[i]==null)continue;if(first){ctx.moveTo(ix(i),yFunc(upper[i]));first=false;}else ctx.lineTo(ix(i),yFunc(upper[i]));}
    for(let i=start+visLen-1;i>=start;i--){if(lower[i]==null)continue;ctx.lineTo(ix(i),yFunc(lower[i]));}
    ctx.closePath();ctx.fillStyle='rgba(167,139,250,0.04)';ctx.fill();
    if(this._lastSignals){this._lastSignals.forEach(sig=>{if(!isVis(sig.idx))return;const candle=data[sig.idx];if(!candle)return;const isBuy=sig.signal==='buy';const x=ix(sig.idx),y=yFunc(isBuy?candle.low*0.9997:candle.high*1.0003);ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fillStyle=isBuy?'#00c176':'#ff4d4f';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=1;ctx.stroke();});}
    this._drawPanel(ctx,params,start,visLen);
    this._drawOscillator(ctx,values,pad,spacing,adxArr,start,visLen,params);
    ctx.restore();
  },

  _drawOscillator(ctx,composite,pad,spacing,adxArr,startIdx,visLen,params){
    if(typeof indicators!=='undefined'&&indicators.some(ind=>['rsi','macd','stoch','atr'].includes(ind.type)))return;
    const canvas=ctx.canvas,oscH=(window.window2Height)||(canvas.width<600?100:180),handleH=8;
    const mainH=window.mainChartHeight||(canvas.height-pad*2-oscH-handleH),oscY=pad+mainH+handleH;
    const thresh=params?.regimeThresh||25;
    const bg=ctx.createLinearGradient(0,oscY,0,oscY+oscH);bg.addColorStop(0,'#0e1117');bg.addColorStop(1,'#161b22');
    ctx.fillStyle=bg;ctx.fillRect(pad,oscY,canvas.width-pad*2,oscH);
    ctx.strokeStyle='#30363d';ctx.lineWidth=1;ctx.strokeRect(pad,oscY,canvas.width-pad*2,oscH);
    window.window2Bounds={x:pad,y:oscY,width:canvas.width-pad*2,height:oscH};
    ctx.strokeStyle='#21262d';ctx.lineWidth=1;
    [0,25,50,75,100].forEach(lv=>{const y=oscY+oscH-(lv/100)*oscH;ctx.beginPath();ctx.moveTo(pad,y);ctx.lineTo(canvas.width-pad,y);ctx.stroke();ctx.fillStyle='#4a5568';ctx.font='9px monospace';ctx.textAlign='right';ctx.fillText(lv,canvas.width-pad-4,y-2);});
    const ty=oscY+oscH-(thresh/100)*oscH;ctx.strokeStyle='rgba(255,165,0,0.4)';ctx.lineWidth=1;ctx.setLineDash([4,4]);ctx.beginPath();ctx.moveTo(pad,ty);ctx.lineTo(canvas.width-pad,ty);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='rgba(255,165,0,0.7)';ctx.font='9px monospace';ctx.textAlign='left';ctx.fillText('Regime',pad+4,ty-3);
    composite.forEach((val,i)=>{if(val==null)return;const x=pad+i*spacing,bH=(val/100)*oscH,y=oscY+oscH-bH;const adxVal=adxArr[startIdx+i]||0,trending=adxVal>thresh;let col;if(trending)col=val>50?'rgba(0,193,118,0.6)':'rgba(255,77,79,0.6)';else col=val<35?'rgba(0,193,118,0.5)':val>65?'rgba(255,77,79,0.5)':'rgba(167,139,250,0.3)';ctx.fillStyle=col;ctx.fillRect(x,y,Math.max(spacing-1,1),bH);});
    ctx.beginPath();let ls=false;composite.forEach((val,i)=>{if(val==null)return;const x=pad+i*spacing+spacing/2,y=oscY+oscH-(val/100)*oscH;if(!ls){ctx.moveTo(x,y);ls=true;}else ctx.lineTo(x,y);});ctx.strokeStyle='#a78bfa';ctx.lineWidth=1.5;ctx.globalAlpha=0.8;ctx.stroke();ctx.globalAlpha=1;
    ctx.fillStyle='#a78bfa';ctx.font='bold 10px monospace';ctx.textAlign='left';ctx.fillText('ORACLE',pad+6,oscY+14);
  },

  _drawPanel(ctx,params,start,visLen){
    if(!this._cache)return;
    const{rsi,adxArr}=this._cache,last=start+visLen-1;
    const r=rsi[last]||50,adx=adxArr[last]||0,thresh=params?.regimeThresh||25,trending=adx>thresh;
    const sig=this._lastSignals?.[this._lastSignals.length-1];
    const pw=195,ph=140,px=10,py=40,r8=8;
    ctx.save();ctx.globalAlpha=0.93;ctx.fillStyle='rgba(8,10,20,0.96)';ctx.strokeStyle='rgba(167,139,250,0.5)';ctx.lineWidth=1;
    ctx.beginPath();ctx.moveTo(px+r8,py);ctx.lineTo(px+pw-r8,py);ctx.quadraticCurveTo(px+pw,py,px+pw,py+r8);ctx.lineTo(px+pw,py+ph-r8);ctx.quadraticCurveTo(px+pw,py+ph,px+pw-r8,py+ph);ctx.lineTo(px+r8,py+ph);ctx.quadraticCurveTo(px,py+ph,px,py+ph-r8);ctx.lineTo(px,py+r8);ctx.quadraticCurveTo(px,py,px+r8,py);ctx.closePath();ctx.fill();ctx.stroke();ctx.globalAlpha=1;
    ctx.fillStyle='#a78bfa';ctx.font='bold 11px monospace';ctx.fillText('ORACLE BOT',px+10,py+18);
    ctx.strokeStyle='rgba(167,139,250,0.2)';ctx.beginPath();ctx.moveTo(px+8,py+24);ctx.lineTo(px+pw-8,py+24);ctx.stroke();
    const row=(lbl,val,col,y)=>{ctx.fillStyle='rgba(160,180,200,0.8)';ctx.font='9px monospace';ctx.fillText(lbl,px+10,py+y);ctx.fillStyle=col;ctx.font='bold 10px monospace';ctx.fillText(val,px+100,py+y);};
    row('REGIME',trending?'TRENDING':'RANGING',trending?'#ffa500':'#40c4ff',38);
    row('ADX',adx.toFixed(1),adx>25?'#ffa500':'#5a7090',52);
    row('STRATEGY',trending?'Pullback':'MeanRev','#e6edf3',66);
    row('RSI',r.toFixed(1),r>60?'#ff4d4f':r<40?'#00c176':'#ffa500',80);
    if(sig){row('SIGNAL',sig.signal.toUpperCase(),sig.signal==='buy'?'#00c176':'#ff4d4f',96);row('SCORE',String(sig.score),'#e6edf3',110);}else{row('SIGNAL','NONE','#5a7090',96);}
    ctx.restore();
  },

  _cacheSignals(data,params){
    this._cache.data=data;const sigs=[];
    for(let i=55;i<data.length;i++){const r=this.getSignalAt(data,i,params);if(r)sigs.push({idx:i,...r});}
    this._lastSignals=sigs.slice(-300);
  },
})
