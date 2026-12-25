# Examples (pure JavaScript)

- `sma-overlay.indicator.mjs` — SDK-style `calculate({ candles, params, lib })`
- `native-sma.indicator.mjs` — native Algocdk style `calculate(data, params)` (recommended for Algocdk users)

Build either example to a pure-JS Algocdk bundle:

```bash
cd tools/algocdk-indicator
node ./bin/algocdk.mjs validate ./examples/native-sma.indicator.mjs
node ./bin/algocdk.mjs build ./examples/native-sma.indicator.mjs --out ./dist
```

The built `dist/*.algocdk.js` is pure JavaScript and can be loaded by Algocdk's existing custom indicator runtime.
