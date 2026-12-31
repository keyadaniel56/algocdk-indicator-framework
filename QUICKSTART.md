# Quick Start

## 1. Install

```bash
curl -L -O https://github.com/keyadaniel56/algocdk-indicator-framework/releases/download/v0.1.4/algocdk-indicator-sdk-0.1.4.tgz
npm install -g ./algocdk-indicator-sdk-0.1.4.tgz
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
