export function assert(condition, message) {
  if (!condition) throw new Error(message);
}

export function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

export function toNumber(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

export function alignSeries(values, length, fill = null) {
  const out = Array(length).fill(fill);
  if (!Array.isArray(values)) return out;
  for (let i = 0; i < length; i++) out[i] = i < values.length ? (values[i] ?? fill) : fill;
  return out;
}
