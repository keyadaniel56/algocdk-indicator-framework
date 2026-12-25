# Algocdk Indicator SDK (Pure JavaScript)

Build Algocdk custom indicators in **pure JavaScript** (no TypeScript).  
Includes VS Code autocomplete and a build command that outputs an Algocdk-compatible JS bundle.

## Install (one time)

### Option A: install globally from this folder
```bash
cd /path/to/algocdk/tools/algocdk-indicator
npm install -g .
```

### Option B: install globally from Git (when hosted)
```bash
npm install -g git+https://github.com/Algocdk/algocdk.git#main
```
(If published as a package/folder, install that folder/package instead.)

Check:
```bash
algocdk --help
```

> No global install? Use `node /path/to/algocdk-indicator/bin/algocdk.mjs ...`

## Create an indicator project
```bash
algocdk create my-sma --dir ./my-sma
cd my-sma
code .
```

## VS Code autocomplete
Works automatically when you open the created project folder.
- `algocdk.d.ts` provides types
- `jsconfig.json` enables JS IntelliSense
- `src/indicator.js` includes JSDoc

Try typing `data[0].` or `params.` in `src/indicator.js`.

## Edit (pure JS)
`src/indicator.js`:
```js
export default {
  name: "My SMA",
  window: 1, // 1 = main chart, 2 = separate pane
  color: "#00E5FF",
  defaultParams: { period: 14 },
  calculate(data, params) {
    const period = Math.max(1, Number(params.period || 14));
    const out = new Array(data.length).fill(null);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      sum += Number(data[i].close);
      if (i >= period) sum -= Number(data[i - period].close);
      if (i >= period - 1) out[i] = sum / period;
    }
    return out; // same length as data
  }
};
```

## Build
```bash
algocdk validate ./src/indicator.js
algocdk build ./src/indicator.js --out ./dist
```
Output: `dist/*.algocdk.js` (pure JavaScript, Algocdk-compatible).

## Load into Algocdk
1. Open Algocdk chart
2. Open Custom / My Indicators
3. Import or paste `dist/*.algocdk.js`
4. Apply

## Contract
Algocdk runtime expects:
- `calculate(data, params)` 
- `data` = candles `[{time,open,high,low,close,volume?}]`
- return = array aligned to `data.length` (`null` for warmup)

## Docs
- [INSTALL.md](./INSTALL.md)
- [QUICKSTART.md](./QUICKSTART.md)
- [docs/indicator-framework/PHASE1_ARCHITECTURE.md](../../docs/indicator-framework/PHASE1_ARCHITECTURE.md)
