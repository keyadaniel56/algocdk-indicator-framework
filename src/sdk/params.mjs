import { assert, isFiniteNumber, toNumber } from '../utils/math.mjs';

export function numberParam(def) {
  assert(def && typeof def.key === 'string', 'param.key is required');
  return { type: 'number', ...def };
}
export function boolParam(def) { assert(def && typeof def.key === 'string', 'param.key is required'); return { type: 'boolean', ...def }; }
export function enumParam(def) { assert(def && typeof def.key === 'string', 'param.key is required'); return { type: 'enum', ...def }; }
export function colorParam(def) { assert(def && typeof def.key === 'string', 'param.key is required'); return { type: 'color', ...def }; }

export function normalizeParams(paramDefs = [], input = {}) {
  const out = {};
  const errors = [];
  for (const def of paramDefs) {
    const has = Object.prototype.hasOwnProperty.call(input, def.key);
    let value = has ? input[def.key] : def.default;
    if (def.type === 'number') {
      value = toNumber(value, toNumber(def.default, 0));
      if (isFiniteNumber(def.min) && value < def.min) { errors.push(`${def.key} < min ${def.min}`); value = def.min; }
      if (isFiniteNumber(def.max) && value > def.max) { errors.push(`${def.key} > max ${def.max}`); value = def.max; }
      if (def.integer) value = Math.round(value);
    } else if (def.type === 'boolean') {
      value = Boolean(value);
    } else if (def.type === 'enum') {
      const opts = def.options || [];
      if (opts.length && !opts.includes(value)) {
        errors.push(`${def.key} must be one of ${opts.join(', ')}`);
        value = def.default ?? opts[0];
      }
    } else if (def.type === 'color') {
      value = String(value ?? def.default ?? '#00ff00');
    } else {
      value = value ?? def.default;
    }
    out[def.key] = value;
  }
  // Preserve unknown params for forward compat, but don't validate them.
  for (const [k, v] of Object.entries(input || {})) {
    if (!Object.prototype.hasOwnProperty.call(out, k)) out[k] = v;
  }
  return { params: out, errors };
}
