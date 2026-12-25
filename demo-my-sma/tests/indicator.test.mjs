import test from 'node:test';
import assert from 'node:assert/strict';
import indicator from '../src/indicator.js';

function makeCandles(n = 40) {
  return Array.from({ length: n }, (_, i) => ({ time: 1700000000 + i * 60, open: i + 1, high: i + 2, low: i, close: i + 1, volume: 1 }));
}

test("My SMA has required fields", () => {
  assert.equal(typeof indicator.name, 'string');
  assert.equal(typeof indicator.calculate, 'function');
  assert.ok(indicator.window === 1 || indicator.window === 2);
});

test("My SMA calculate() returns aligned array", () => {
  const candles = makeCandles();
  const out = indicator.calculate(candles, { ...(indicator.defaultParams || {}), period: 5 });
  assert.equal(out.length, candles.length);
  assert.equal(out[3], null);
  assert.equal(out[4], 3);
});
