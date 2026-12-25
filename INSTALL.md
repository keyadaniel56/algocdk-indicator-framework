# Install & Use (for end users)

This framework is for Algocdk users who want to build custom indicators in **pure JavaScript** (no TypeScript).

## Requirements
- Node.js 18+ (`node -v`)
- VS Code (recommended, for autocomplete)

## Install (one time)

### Option A — install from a local copy/folder (recommended for now)
```bash
npm install -g ./tools/algocdk-indicator
```
Or if you received the framework folder:
```bash
npm install -g /path/to/algocdk-indicator
```

Verify:
```bash
algocdk --help
```

### Option B — no global install (works immediately)
Use Node directly:
```bash
node /path/to/algocdk-indicator/bin/algocdk.mjs --help
```

## Create your first indicator
```bash
algocdk create my-sma --dir ./my-sma
cd my-sma
code .
```

What you get:
- `src/indicator.js` — pure JS indicator (edit this)
- `algocdk.d.ts` + `jsconfig.json` — VS Code autocomplete/intellisense
- `README.md`

## Autocomplete in VS Code
No extension required. Open the project folder in VS Code and edit `src/indicator.js`.
You get suggestions for:
- candle fields: `data[0].open/high/low/close/time/volume`
- params/defaultParams
- indicator shape: `name/window/color/calculate(...)`

## Build pure JS for Algocdk
```bash
algocdk validate ./src/indicator.js
algocdk build ./src/indicator.js --out ./dist
```
Output: `dist/*.algocdk.js` (pure JavaScript IIFE).

## Load into Algocdk
1. Open Algocdk chart.
2. Open Custom/My Indicators.
3. Import/paste `dist/*.algocdk.js`.
4. Apply indicator.

The bundle matches Algocdk runtime contract: `calculate(data, params)`.

## If `algocdk` command not found
Use `npx`/node directly:
```bash
node /path/to/algocdk-indicator/bin/algocdk.mjs create my-sma --dir ./my-sma
```
Or re-open terminal after `npm install -g`.
