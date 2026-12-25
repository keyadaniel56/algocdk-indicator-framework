import { defineIndicator, numberParam, ta } from '../src/index.mjs';

export default defineIndicator({
  name: 'SMA Overlay',
  description: 'Simple moving average overlay compatible with Algocdk window 1.',
  version: '1.0.0',
  window: 1,
  color: '#00E5FF',
  lineWidth: 2,
  params: [
    numberParam({ key: 'period', label: 'Period', default: 20, min: 1, max: 500, integer: true }),
  ],
  calculate({ candles, params }) {
    return ta.sma(ta.closes(candles), params.period);
  },
});
