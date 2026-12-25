# My SMA

Pure-JavaScript Algocdk indicator project (no TypeScript).

## 1. Install the Algocdk Indicator Framework (one time)
You need Node.js 18+ and VS Code.

```bash
# install from the Algocdk framework folder
npm install -g /path/to/algocdk-indicator-sdk
# or if you have the Algocdk repo:
npm install -g /path/to/algocdk/tools/algocdk-indicator
```

After install, the `algocdk` command is available.

## 2. Open in VS Code (autocomplete enabled)
```bash
code .
```
Autocomplete works automatically from `algocdk.d.ts` + `jsconfig.json`.
In `src/indicator.js` type `data[0].` or `params.` to see suggestions.

## 3. Edit
- `src/indicator.js` — your indicator (pure JS).

## 4. Build (produces pure JS for Algocdk)
```bash
npm run validate
npm run build
```
Or directly:
```bash
algocdk validate ./src/indicator.js
algocdk build ./src/indicator.js --out ./dist
```

Output: `dist/*.algocdk.js` (pure JavaScript).

## 5. Load into Algocdk
1. Open Algocdk chart -> Custom/My Indicators.
2. Import/paste `dist/*.algocdk.js`.
3. Set params and apply.

The built file matches Algocdk runtime contract:
`{ name, window, color, defaultParams, calculate(data, params) }`.
