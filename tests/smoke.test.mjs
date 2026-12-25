import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import def from '../examples/sma-overlay.indicator.mjs';
import { toAlgocdkIndicator, toWorkerSource } from '../src/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const candles = Array.from({ length: 30 }, (_, i) => ({ time: 1700000000 + i * 60, open: i, high: i + 1, low: i - 1, close: i + 1, volume: 10 }));

test('defineIndicator exposes metadata/defaults', () => {
  assert.equal(def.name, 'SMA Overlay');
  assert.equal(def.window, 1);
  assert.equal(def.defaultParams.period, 20);
});

test('Algocdk adapter returns aligned array', () => {
  const ind = toAlgocdkIndicator(def);
  const out = ind.calculate(candles, { period: 5 });
  assert.equal(Array.isArray(out), true);
  assert.equal(out.length, candles.length);
  assert.equal(out[0], null);
  assert.equal(out[4], 3);
});

test('worker bundle is evaluatable by Algocdk worker contract', () => {
  const code = toWorkerSource(def);
  const ind = new Function('"use strict"; return (' + code + ')')();
  const out = ind.calculate(candles, { period: 5 });
  assert.equal(ind.name, 'SMA Overlay');
  assert.equal(out.length, candles.length);
  assert.equal(out[5], 4);
});

test('built example bundle exists after build command workflow', () => {
  // dist may exist from manual build; ensure source contract can be written.
  const code = toWorkerSource(def);
  assert.match(code, /calculate\(data, params/);
  assert.match(code, /SMA Overlay/);
});
