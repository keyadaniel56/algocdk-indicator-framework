# Examples (Pure JavaScript)

- `native-sma.indicator.mjs` — native Algocdk format (`calculate(data, params)`) **recommended**
- `sma-overlay.indicator.mjs` — SDK-style format (`calculate({ candles, params, lib })`)

## Validate/build examples

```bash
node ./bin/algocdk.mjs validate ./examples/native-sma.indicator.mjs
node ./bin/algocdk.mjs build ./examples/native-sma.indicator.mjs --out ./dist
```

The built `dist/*.algocdk.js` file is pure JavaScript and can be loaded into Algocdk.
- `algocdk-platform/` - Real platform-native indicator examples copied from Algocdk (object-literal `calculate(data, params)` style).
