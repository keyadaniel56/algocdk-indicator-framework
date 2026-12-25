# Quickstart (End User)

## 1. Install
```bash
cd /path/to/algocdk/tools/algocdk-indicator
npm install -g .
```
Verify: `algocdk --help`

## 2. Create project
```bash
algocdk create my-sma --dir ./my-sma
cd my-sma
code .
```

## 3. Edit
Open `src/indicator.js`. VS Code autocomplete is built in (no extension).
- `data[0].close` / `open` / `high` / `low` / `time`
- `params.period`
- indicator fields (`name`, `window`, `calculate`, ...)

## 4. Build pure JS for Algocdk
```bash
algocdk validate ./src/indicator.js
algocdk build ./src/indicator.js --out ./dist
```

## 5. Load in Algocdk
Import/paste `dist/*.algocdk.js` into Algocdk Custom/My Indicators.

That file is pure JavaScript and uses Algocdk's native contract:
`calculate(data, params) -> array`.
