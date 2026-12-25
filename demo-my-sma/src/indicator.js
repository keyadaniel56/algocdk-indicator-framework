/**
 * Pure JavaScript Algocdk indicator (no TypeScript).
 * VS Code autocomplete: types come from ../algocdk.d.ts + jsconfig.json.
 */

/** @type {import('../algocdk').AlgocdkIndicator} */
const indicator = {
  name: "My SMA",
  description: 'Custom indicator built for Algocdk.',
  version: '1.0.0',
  window: 1, // 1 = main chart overlay, 2 = separate pane
  color: '#00E5FF',
  lineWidth: 2,
  defaultParams: { period: 14 },

  /**
   * @param {import('../algocdk').Candle[]} data
   * @param {import('../algocdk').IndicatorParams} params
   * @returns {(number|null)[]}
   */
  calculate(data, params) {
    const period = Math.max(1, Number(params.period || 14));
    const out = new Array(data.length).fill(null);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      sum += Number(data[i].close);
      if (i >= period) sum -= Number(data[i - period].close);
      if (i >= period - 1) out[i] = sum / period;
    }
    return out;
  }
};

export default indicator;
