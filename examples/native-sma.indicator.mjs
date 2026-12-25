// Pure JavaScript indicator in native Algocdk contract (no TypeScript).
// This is the same shape Algocdk loads for custom indicators.
export default {
  name: 'Native SMA (pure JS)',
  description: 'Example using Algocdk native calculate(data, params) signature.',
  version: '1.0.0',
  window: 1,
  color: '#FFB020',
  lineWidth: 2,
  defaultParams: { period: 20 },
  calculate(data, params) {
    const period = Math.max(1, Number(params.period) || 20);
    return data.map((candle, i) => {
      if (i < period - 1) return null;
      let sum = 0;
      for (let j = i - period + 1; j <= i; j++) sum += Number(data[j].close);
      return sum / period;
    });
  }
};
