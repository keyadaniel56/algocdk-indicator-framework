# Quick Start

## 1. Install

```bash
git clone https://github.com/keyadaniel56/algocdk-indicator-framework.git
cd algocdk-indicator-framework
npm install -g .
algocdk --help
```

If npm blocks `git+https://` installs (`EALLOWGIT`), use the clone method above.

## 2. Create a new indicator

```bash
algocdk create my-sma --dir ./my-sma
cd my-sma
code .
```

## 3. Edit `src/indicator.js`

Write your indicator in pure JavaScript.  
VS Code autocomplete works automatically (from `algocdk.d.ts` + `jsconfig.json`).

## 4. Build

```bash
algocdk validate ./src/indicator.js
algocdk build ./src/indicator.js --out ./dist
```

## 5. Load in Algocdk

Import `dist/my-sma.algocdk.js` in Algocdk **Custom / My Indicators**.

---

### Indicator template (minimal)

```js
export default {
  name: "My SMA",
  window: 1,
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
    return out;
  }
};
```
