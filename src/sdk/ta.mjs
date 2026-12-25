import { alignSeries } from '../utils/math.mjs';

const toCloses = (candles) => candles.map(c => +c.close);

export function sma(values, period) {
  const p = Math.max(1, period | 0); const out = Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += +values[i];
    if (i >= p) sum -= +values[i - p];
    if (i >= p - 1) out[i] = sum / p;
  }
  return out;
}

export function ema(values, period) {
  const p = Math.max(1, period | 0); const out = Array(values.length).fill(null);
  if (!values.length) return out;
  const k = 2 / (p + 1);
  let prev = +values[0];
  for (let i = 0; i < values.length; i++) {
    const v = +values[i];
    prev = i === 0 ? v : (v - prev) * k + prev;
    if (i >= p - 1) out[i] = prev;
  }
  return out;
}

export function stddev(values, period) {
  const p = Math.max(1, period | 0); const out = Array(values.length).fill(null);
  for (let i = p - 1; i < values.length; i++) {
    let sum = 0; for (let j = i - p + 1; j <= i; j++) sum += +values[j];
    const mean = sum / p; let v = 0;
    for (let j = i - p + 1; j <= i; j++) { const d = +values[j] - mean; v += d * d; }
    out[i] = Math.sqrt(v / p);
  }
  return out;
}

export function rsi(values, period = 14) {
  const p = Math.max(1, period | 0); const out = Array(values.length).fill(null);
  if (values.length <= p) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= p; i++) { const d = +values[i] - +values[i - 1]; gain += Math.max(d, 0); loss += Math.max(-d, 0); }
  let ag = gain / p, al = loss / p;
  out[p] = al === 0 ? 100 : 100 - (100 / (1 + ag / al));
  for (let i = p + 1; i < values.length; i++) {
    const d = +values[i] - +values[i - 1];
    ag = ((ag * (p - 1)) + Math.max(d, 0)) / p;
    al = ((al * (p - 1)) + Math.max(-d, 0)) / p;
    out[i] = al === 0 ? 100 : 100 - (100 / (1 + ag / al));
  }
  return out;
}

export function macd(values, fast = 12, slow = 26, signal = 9) {
  const fastE = ema(values, fast);
  const slowE = ema(values, slow);
  const macdLine = values.map((_, i) => (fastE[i] == null || slowE[i] == null) ? null : fastE[i] - slowE[i]);
  const signalLine = ema(macdLine.map(v => v == null ? 0 : v), signal).map((v, i) => macdLine[i] == null ? null : v);
  const hist = macdLine.map((v, i) => (v == null || signalLine[i] == null) ? null : v - signalLine[i]);
  return { macd: macdLine, signal: signalLine, histogram: hist };
}

export function atr(candles, period = 14) {
  const p = Math.max(1, period | 0); const out = Array(candles.length).fill(null);
  if (!candles.length) return out;
  const trs = candles.map((c, i) => {
    if (i === 0) return +c.high - +c.low;
    const prevClose = +candles[i - 1].close;
    return Math.max(+c.high - +c.low, Math.abs(+c.high - prevClose), Math.abs(+c.low - prevClose));
  });
  let sum = 0;
  for (let i = 0; i < trs.length; i++) {
    sum += trs[i];
    if (i === p - 1) { out[i] = sum / p; }
    else if (i >= p) { out[i] = ((out[i - 1] * (p - 1)) + trs[i]) / p; }
  }
  return out;
}

export function bollinger(values, period = 20, mult = 2) {
  const mid = sma(values, period); const sd = stddev(values, period);
  return {
    middle: mid,
    upper: mid.map((v, i) => v == null || sd[i] == null ? null : v + mult * sd[i]),
    lower: mid.map((v, i) => v == null || sd[i] == null ? null : v - mult * sd[i]),
  };
}

export function highest(values, period) {
  const p = Math.max(1, period | 0); const out = Array(values.length).fill(null);
  for (let i = p - 1; i < values.length; i++) { let m = -Infinity; for (let j = i - p + 1; j <= i; j++) m = Math.max(m, +values[j]); out[i] = m; }
  return out;
}
export function lowest(values, period) {
  const p = Math.max(1, period | 0); const out = Array(values.length).fill(null);
  for (let i = p - 1; i < values.length; i++) { let m = Infinity; for (let j = i - p + 1; j <= i; j++) m = Math.min(m, +values[j]); out[i] = m; }
  return out;
}

export function closes(candles) { return toCloses(candles); }
export function ohlcv(candles) {
  return {
    open: candles.map(c => +c.open),
    high: candles.map(c => +c.high),
    low: candles.map(c => +c.low),
    close: candles.map(c => +c.close),
    volume: candles.map(c => +(c.volume ?? 0)),
    time: candles.map(c => +c.time),
  };
}

export function crossover(a, b) { // a crosses above b
  const out = Array(Math.min(a.length, b.length)).fill(false);
  for (let i = 1; i < out.length; i++) {
    const a0=a[i-1], a1=a[i], b0=b[i-1], b1=b[i];
    out[i] = [a0,a1,b0,b1].every(v => v != null && Number.isFinite(v)) && a0 <= b0 && a1 > b1;
  }
  return out;
}
export function crossunder(a, b) { return crossover(b, a); }

export const ta = { sma, ema, stddev, rsi, macd, atr, bollinger, highest, lowest, closes, ohlcv, crossover, crossunder, alignSeries };
export default ta;
