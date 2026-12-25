import { assert } from '../utils/math.mjs';
import { normalizeParams } from './params.mjs';

const NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9 _.-]{1,63}$/;

export function defineIndicator(def) {
  assert(def && typeof def === 'object', 'indicator definition must be an object');
  assert(typeof def.name === 'string' && NAME_RE.test(def.name), 'indicator.name is required (2-64 chars)');
  assert(typeof def.calculate === 'function', 'indicator.calculate(ctx) is required');
  assert(def.window == null || def.window === 1 || def.window === 2, 'indicator.window must be 1 or 2');

  const paramDefs = Array.isArray(def.params) ? def.params : [];
  const defaultParams = { ...(def.defaultParams || {}) };
  for (const p of paramDefs) if (!(p.key in defaultParams) && 'default' in p) defaultParams[p.key] = p.default;

  const normalized = {
    apiVersion: 1,
    name: def.name,
    description: def.description || '',
    version: def.version || '0.1.0',
    window: def.window ?? 1,
    color: def.color || '#00FF88',
    lineWidth: def.lineWidth ?? 2,
    params: paramDefs,
    defaultParams,
    paramLabels: def.paramLabels || Object.fromEntries(paramDefs.filter(p => p.label).map(p => [p.key, p.label])),
    paramMeta: def.paramMeta || Object.fromEntries(paramDefs.map(p => [p.key, { min: p.min, max: p.max, step: p.step, options: p.options, type: p.type }])),
    plots: def.plots || { main: { type: 'line', color: def.color || '#00FF88', lineWidth: def.lineWidth ?? 2 } },
    calculate: def.calculate,
    draw: def.draw,
    getSignalAt: def.getSignalAt,
    onTradeResult: def.onTradeResult,
  };

  return Object.freeze({
    ...normalized,
    validateParams(input = {}) {
      return normalizeParams(normalized.params, { ...normalized.defaultParams, ...(input || {}) });
    },
  });
}
