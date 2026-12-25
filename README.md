# Algocdk Indicator SDK

Build custom Algocdk indicators in **pure JavaScript** (no TypeScript required).

This toolkit gives you:
- a simple indicator project generator
- VS Code autocomplete (IntelliSense) for indicator code
- a build command that outputs an Algocdk-compatible JavaScript bundle

> Algocdk custom indicators run as JavaScript (`calculate(data, params)`), so the framework is designed around pure JS.

## Requirements

- **Node.js 18+** (check with `node -v`)
- **npm** (comes with Node.js)
- **VS Code** (recommended for autocomplete)

## Install (one time)

### Option A — clone and install (recommended)

```bash
git clone https://github.com/keyadaniel56/algocdk-indicator-framework.git
cd algocdk-indicator-framework
npm install -g .
```

Verify installation:

```bash
algocdk --help
```

### Option B — install from GitHub tarball

```bash
npm install -g https://github.com/keyadaniel56/algocdk-indicator-framework/archive/refs/heads/main.tar.gz
```

### Option C — no global install

```bash
git clone https://github.com/keyadaniel56/algocdk-indicator-framework.git
cd algocdk-indicator-framework
node ./bin/algocdk.mjs --help
```

> If you see `npm error EALLOWGIT` / "Fetching packages of type \"git\" have been disabled", use **Option A** or **Option B** (do not use `npm install -g git+https://...`).

## Quick start

### 1. Create a new indicator project

```bash
algocdk create my-sma --dir ./my-sma
cd my-sma
```

### 2. Open in VS Code

```bash
code .
```

Open `src/indicator.js`.

### 3. Edit your indicator (pure JS)

```js
/** @type {import('../algocdk').AlgocdkIndicator} */
const indicator = {
  name: "My SMA",
  description: "Simple Moving Average overlay",
  version: "1.0.0",
  window: 1, // 1 = main chart, 2 = separate pane
  color: "#00E5FF",
  lineWidth: 2,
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

    return out; // must be same length as data
  }
};

export default indicator;
```

### 4. Validate and build

```bash
algocdk validate ./src/indicator.js
algocdk build ./src/indicator.js --out ./dist
```

Build output:

```text
dist/my-sma.algocdk.js
dist/my-sma.manifest.json
```

### 5. Load into Algocdk

1. Open Algocdk chart.
2. Open **Custom / My Indicators**.
3. Import or paste `dist/my-sma.algocdk.js`.
4. Apply the indicator.

## VS Code autocomplete

Autocomplete works automatically when you open the generated project folder in VS Code (no extension needed).

The project includes:
- `algocdk.d.ts` — indicator type definitions
- `jsconfig.json` — VS Code JavaScript IntelliSense config
- JSDoc comments in `src/indicator.js`

Try typing:
- `data[0].` → `time`, `open`, `high`, `low`, `close`, `volume`
- `params.` → your parameter names
- `window:` → indicator placement (`1` or `2`)

## Indicator contract

Your indicator must export a default object with this shape:

```js
export default {
  name: "My Indicator",
  window: 1,                 // 1 = main chart overlay, 2 = separate pane
  color: "#00E5FF",
  defaultParams: { period: 14 },

  calculate(data, params) {
    // data: [{ time, open, high, low, close, volume? }, ...]
    // return: Array<number|null> with same length as data
    return data.map((candle) => candle.close);
  }
};
```

### Rules
- `calculate` must return an array with the **same length** as `data`
- use `null` for warmup bars (not enough history yet)
- keep calculation deterministic (same input => same output)
- do not use network/browser APIs inside `calculate` (`fetch`, `window`, `localStorage`, etc.)

## CLI commands

```bash
algocdk create <name> --dir <folder>      # create a new indicator project
algocdk validate <indicator.js>            # validate indicator contract
algocdk test-smoke <indicator.js>          # run a quick sample calculation
algocdk build <indicator.js> --out <dir>  # build pure-JS Algocdk bundle
algocdk info <indicator.js>                # print indicator metadata
```

## Project structure (generated)

```text
my-sma/
  algocdk.d.ts
  algocdk.indicator.json
  jsconfig.json
  package.json
  README.md
  src/
    indicator.js
  tests/
    indicator.test.mjs
```

## Troubleshooting

- **`EALLOWGIT` / git packages disabled**: use `git clone ... && npm install -g .` (Option A) or the tarball URL (Option B).
- **`algocdk: command not found`**: reinstall globally, then restart terminal.
- **Autocomplete not showing**: make sure you opened the project folder in VS Code (the folder containing `jsconfig.json` and `algocdk.d.ts`).
- **Indicator not showing in Algocdk**: confirm you imported the built file from `dist/*.algocdk.js` (not `src/indicator.js`).
- **Build fails validation**: ensure `calculate` returns an array with the same length as `data`.

## Demo

A ready-to-open demo project is included in [`demo-my-sma/`](./demo-my-sma/).

## Documentation

- [INSTALL.md](./INSTALL.md) — installation options
- [QUICKSTART.md](./QUICKSTART.md) — quick user flow
- [docs/PHASE1_ARCHITECTURE.md](./docs/PHASE1_ARCHITECTURE.md) — compatibility/architecture notes

## License

UNLICENSED (project license can be updated by repository owner).
