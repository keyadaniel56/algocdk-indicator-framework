# Quick Start

## 1. Install

```bash
curl -L -O https://github.com/keyadaniel56/algocdk-indicator-framework/releases/download/v0.1.5/algocdk-indicator-sdk-0.1.5.tgz
npm install -g ./algocdk-indicator-sdk-0.1.5.tgz
algocdk --help
```

## Update later

```bash
algocdk update
```

## 2. Create a new indicator

```bash
algocdk create my-sma --dir ./my-sma
cd my-sma
code .
```

Already have an indicator folder? Run `algocdk init ./my-existing-indicator` to add `AGENTS.md`/`SKILL.md` so your AI follows the Algocdk rules.

## 3. Edit `src/indicator.js`

Write your indicator in pure JavaScript.  
VS Code autocomplete works automatically (from `algocdk.d.ts` + `jsconfig.json`).

## 4. Preview locally (dev mode)

```bash
algocdk dev ./src/indicator.js
```
Open the printed URL (default `http://127.0.0.1:4173`) to view the indicator on sample candles. It auto-reloads on save.

## 5. Build

```bash
algocdk validate ./src/indicator.js
algocdk build ./src/indicator.js --out ./dist
```

## 6. Load in Algocdk

Import `dist/my-sma.algocdk.js` in Algocdk **Custom / My Indicators**.
