import { normalizeParams } from '../sdk/params.mjs';
import { alignSeries } from '../utils/math.mjs';
import { ta } from '../sdk/ta.mjs';

function normalizeResult(result, length) {
  if (Array.isArray(result)) return alignSeries(result, length, null);
  if (result && typeof result === 'object') {
    if (Array.isArray(result.values)) return alignSeries(result.values, length, null);
    if (Array.isArray(result.main)) return alignSeries(result.main, length, null);
    if (result.series && Array.isArray(result.series.main)) return alignSeries(result.series.main, length, null);
    for (const v of Object.values(result)) {
      if (Array.isArray(v)) return alignSeries(v, length, null);
      if (v && Array.isArray(v.values)) return alignSeries(v.values, length, null);
    }
  }
  return Array(length).fill(null);
}

function callCalculate(def, candles, params) {
  const ctx = { candles, data: candles, params, lib: ta, ta, helpers: { close: ta.closes(candles), ohlcv: ta.ohlcv(candles) } };
  // Native Algocdk style: calculate(data, params)
  if (def.calculate.length >= 2) return def.calculate(candles, params);
  const src = Function.prototype.toString.call(def.calculate);
  const looksNative = /^\s*(function\s*)?\(/.test(src) && !src.includes('{') && def.calculate.length === 1;
  if (looksNative) return def.calculate(candles, params);
  return def.calculate(ctx, params, candles); // SDK style: calculate({candles,params,lib})
}

export function toAlgocdkIndicator(def) {
  const indicator = {
    name: def.name,
    description: def.description || '',
    version: def.version || '0.1.0',
    window: def.window ?? 1,
    color: def.color || '#00FF88',
    lineWidth: def.lineWidth ?? 2,
    defaultParams: { ...(def.defaultParams || {}) },
    paramLabels: { ...(def.paramLabels || {}) },
    paramMeta: { ...(def.paramMeta || {}) },
    calculate(data, params = {}) {
      const candles = Array.isArray(data) ? data : [];
      const merged = normalizeParams(def.params || [], { ...(def.defaultParams || {}), ...(params || {}) }).params;
      const result = callCalculate(def, candles, merged);
      return normalizeResult(result, candles.length);
    },
  };
  if (typeof def.draw === 'function') indicator.draw = def.draw;
  if (typeof def.getSignalAt === 'function') indicator.getSignalAt = def.getSignalAt;
  if (typeof def.onTradeResult === 'function') indicator.onTradeResult = def.onTradeResult;
  return indicator;
}

function fnSource(fn) {
  let src = fn.toString().trim();
  if (src.startsWith('function') || src.startsWith('async function') || src.startsWith('(')) return src;
  const m = src.match(/^(async\s+)?[A-Za-z0-9_$]+\s*\(/);
  if (m) return (m[1] || '') + 'function ' + src.replace(/^(async\s+)?[A-Za-z0-9_$]+\s*/, '');
  if (src.startsWith('async ')) return 'async function ' + src.slice(6);
  return 'function ' + src;
}

export function toWorkerSource(def) {
  const alg = toAlgocdkIndicator(def);
  const meta = JSON.stringify({
    name: alg.name, description: alg.description, version: alg.version, window: alg.window,
    color: alg.color, lineWidth: alg.lineWidth, defaultParams: alg.defaultParams,
    paramLabels: alg.paramLabels, paramMeta: alg.paramMeta,
  });
  const paramDefs = JSON.stringify(def.params || []);
  const calcSrc = fnSource(def.calculate);
  const drawSrc = typeof def.draw === 'function' ? fnSource(def.draw) : null;
  const sigSrc = typeof def.getSignalAt === 'function' ? fnSource(def.getSignalAt) : null;
  const onTradeSrc = typeof def.onTradeResult === 'function' ? fnSource(def.onTradeResult) : null;

  return `(function(){
  const META = ${meta};
  const PARAM_DEFS = ${paramDefs};
  const toNumber = (v,f=0)=>{const n=Number(v); return Number.isFinite(n)?n:f; };
  const alignSeries = (values,length,fill=null)=>{const out=Array(length).fill(fill); if(!Array.isArray(values)) return out; for(let i=0;i<length;i++) out[i]=i<values.length?(values[i]??fill):fill; return out;};
  function normalizeParams(defs,input){const out={}; for(const def of defs){const has=Object.prototype.hasOwnProperty.call(input,def.key); let value=has?input[def.key]:def.default; if(def.type==='number'){value=toNumber(value,toNumber(def.default,0)); if(typeof def.min==='number'&&value<def.min) value=def.min; if(typeof def.max==='number'&&value>def.max) value=def.max; if(def.integer) value=Math.round(value);} else if(def.type==='boolean'){value=Boolean(value);} else if(def.type==='enum'){const opts=def.options||[]; if(opts.length&&!opts.includes(value)) value=def.default??opts[0];} else if(def.type==='color'){value=String(value??def.default??'#00ff00');} else {value=value??def.default;} out[def.key]=value;} for(const [k,v] of Object.entries(input||{})){ if(!Object.prototype.hasOwnProperty.call(out,k)) out[k]=v; } return {params:out,errors:[]}; }
  const ta = {
    closes:(candles)=>candles.map(c=>+c.close),
    ohlcv:(candles)=>({open:candles.map(c=>+c.open),high:candles.map(c=>+c.high),low:candles.map(c=>+c.low),close:candles.map(c=>+c.close),volume:candles.map(c=>+(c.volume??0)),time:candles.map(c=>+c.time)}),
    sma(values,period){const p=Math.max(1,period|0);const out=Array(values.length).fill(null);let sum=0;for(let i=0;i<values.length;i++){sum+=+values[i]; if(i>=p) sum-=+values[i-p]; if(i>=p-1) out[i]=sum/p;} return out;},
    ema(values,period){const p=Math.max(1,period|0);const out=Array(values.length).fill(null); if(!values.length) return out; const k=2/(p+1); let prev=+values[0]; for(let i=0;i<values.length;i++){const v=+values[i]; prev=i===0?v:(v-prev)*k+prev; if(i>=p-1) out[i]=prev;} return out;},
    stddev(values,period){const p=Math.max(1,period|0);const out=Array(values.length).fill(null); for(let i=p-1;i<values.length;i++){let sum=0; for(let j=i-p+1;j<=i;j++) sum+=+values[j]; const mean=sum/p; let v=0; for(let j=i-p+1;j<=i;j++){const d=+values[j]-mean; v+=d*d;} out[i]=Math.sqrt(v/p);} return out;},
    rsi(values,period=14){const p=Math.max(1,period|0);const out=Array(values.length).fill(null); if(values.length<=p) return out; let gain=0,loss=0; for(let i=1;i<=p;i++){const d=+values[i]-+values[i-1]; gain+=Math.max(d,0); loss+=Math.max(-d,0);} let ag=gain/p,al=loss/p; out[p]=al===0?100:100-(100/(1+ag/al)); for(let i=p+1;i<values.length;i++){const d=+values[i]-+values[i-1]; ag=((ag*(p-1))+Math.max(d,0))/p; al=((al*(p-1))+Math.max(-d,0))/p; out[i]=al===0?100:100-(100/(1+ag/al)); } return out;},
  };
  const _calc = (${calcSrc});
  function normalizeResult(result,length){ if(Array.isArray(result)) return alignSeries(result,length,null); if(result&&typeof result==='object'){ if(Array.isArray(result.data)) return alignSeries(result.data,length,null); if(Array.isArray(result.values)) return alignSeries(result.values,length,null); if(Array.isArray(result.main)) return alignSeries(result.main,length,null); if(result.series&&Array.isArray(result.series.main)) return alignSeries(result.series.main,length,null); for(const v of Object.values(result)){ if(Array.isArray(v)) return alignSeries(v,length,null); if(v&&Array.isArray(v.values)) return alignSeries(v.values,length,null);} } return Array(length).fill(null); }
  const indicator = Object.assign({}, META, {
    calculate(data, params={}) {
      const candles = Array.isArray(data)?data:[];
      const merged = normalizeParams(PARAM_DEFS, Object.assign({}, META.defaultParams, params||{})).params;
      const ctx = { candles, data:candles, params: merged, lib: ta, ta, helpers:{ close: ta.closes(candles), ohlcv: ta.ohlcv(candles) } };
      // Native Algocdk contract: calculate(data, params). SDK-style: calculate(ctx).
      let result;
      if (_calc.length >= 2) result = _calc(candles, merged);
      else {
        const src = Function.prototype.toString.call(_calc).trim();
        const looksNative = (src.startsWith('function') || src.startsWith('(')) && !src.includes('{') && _calc.length === 1;
        result = looksNative ? _calc(candles, merged) : _calc(ctx, merged, candles);
      }
      return normalizeResult(result, candles.length);
    }
  });
  ${drawSrc ? `indicator.draw = (${drawSrc});` : ''}
  ${sigSrc ? `indicator.getSignalAt = (${sigSrc});` : ''}
  ${onTradeSrc ? `indicator.onTradeResult = (${onTradeSrc});` : ''}
  return indicator;
})()`;
}
