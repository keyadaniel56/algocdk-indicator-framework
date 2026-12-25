import { toAlgocdkIndicator } from '../adapter/algocdk.mjs';

export function runHistorical(def, candles, params = {}) {
  const ind = toAlgocdkIndicator(def);
  const output = ind.calculate(candles, params);
  return { indicator: { name: ind.name, version: ind.version }, candles: candles.length, output };
}

export function runStreaming(def, candles, params = {}) {
  // Deterministic streaming simulation: feed bars incrementally and emit last value.
  const ind = toAlgocdkIndicator(def);
  const states = [];
  for (let i = 0; i < candles.length; i++) {
    const slice = candles.slice(0, i + 1);
    const out = ind.calculate(slice, params);
    states.push(out[out.length - 1] ?? null);
  }
  return { indicator: { name: ind.name, version: ind.version }, candles: candles.length, output: states };
}
