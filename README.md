<p align="center">
  <img src="./assets/logo.svg" alt="Algocdk Indicator SDK" width="720" />
</p>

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

Download the release package and install it:

```bash
curl -L -O https://github.com/keyadaniel56/algocdk-indicator-framework/releases/download/v0.1.5/algocdk-indicator-sdk-0.1.5.tgz
npm install -g ./algocdk-indicator-sdk-0.1.5.tgz
```

Verify installation:

```bash
algocdk --help
```

## Update

```bash
algocdk update
```

This checks the latest GitHub release and installs it. To only check:

```bash
algocdk update --check
```

> If your npm blocks remote/git installs (`EALLOWREMOTE` / `EALLOWGIT`), this local `.tgz` install works.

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

> Existing indicator folder? Run `algocdk init ./your-indicator-folder` to add `AGENTS.md`, `SKILL.md`, and `algocdk.d.ts` so AI assistants follow the Algocdk contract.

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

### 4. Preview locally (dev mode)

```bash
algocdk dev ./src/indicator.js
```

Open the printed URL (default `http://127.0.0.1:4173`) to see your indicator plotted on sample candles in the browser. It auto-reloads when you save `src/indicator.js`. Optional: `--port 4173 --candles ./candles.json`.

### 5. Build / use

The project is created with a ready-to-load bundle in `dist/` (the default SMA works out of the box).
After you edit `src/indicator.js`, rebuild:

```bash
algocdk validate ./src/indicator.js
algocdk build ./src/indicator.js --out ./dist
```

Build output:

```text
dist/my-sma.algocdk.js
dist/my-sma.manifest.json
```

### 6. Load into Algocdk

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
algocdk create <name> --dir <folder>      # create a new indicator project (includes AGENTS.md/SKILL.md)
algocdk init [dir]                         # add AGENTS.md/SKILL.md/algocdk.d.ts to an existing folder
algocdk dev <indicator.js> [--port 4173]   # local browser preview + auto-reload
algocdk validate <indicator.js>            # validate indicator contract
algocdk test-smoke <indicator.js>          # run a quick sample calculation
algocdk build <indicator.js> --out <dir>  # build pure-JS Algocdk bundle
algocdk info <indicator.js>                # print indicator metadata
algocdk update [--check]                   # update CLI to latest release
algocdk version                            # print installed version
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

- **`algocdk: command not found`**: reinstall, then restart terminal.
- **Autocomplete not showing**: make sure you opened the project folder in VS Code (the folder containing `jsconfig.json` and `algocdk.d.ts`).
- **Indicator not showing in Algocdk**: confirm you imported the built file from `dist/*.algocdk.js` (not `src/indicator.js`).
- **Build fails validation**: ensure `calculate` returns an array with the same length as `data`.

## Documentation

- [SKILL.md](./SKILL.md) — **AI authoring skill / rules for creating Algocdk-compatible indicators**
- [INSTALL.md](./INSTALL.md) — installation options
- [QUICKSTART.md](./QUICKSTART.md) — quick user flow
- [docs/PHASE1_ARCHITECTURE.md](./docs/PHASE1_ARCHITECTURE.md) — compatibility/architecture notes
- [examples/algocdk-platform/](./examples/algocdk-platform/) — real Algocdk indicator examples copied from the platform

## License

UNLICENSED.
