# My SMA (Demo)

This is a ready-to-open demo project for the Algocdk Indicator SDK.

## 1. Open in VS Code

```bash
code .
```

## 2. Autocomplete

Autocomplete works automatically from `algocdk.d.ts` + `jsconfig.json`.
Open `src/indicator.js` and try typing `data[0].` or `params.`.

## 3. Build (pure JS for Algocdk)

```bash
npm run validate
npm run build
```

This generates:
- `dist/my-sma.algocdk.js`
- `dist/my-sma.manifest.json`

## 4. Load in Algocdk

Import `dist/my-sma.algocdk.js` in Algocdk **Custom / My Indicators**.
