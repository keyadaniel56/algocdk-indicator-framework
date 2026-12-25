# Installation Guide

This guide explains how to install and use the Algocdk Indicator SDK on your computer.

## Requirements

- **Node.js 18 or newer**  
  Check: `node -v`
- **npm** (installed with Node.js)  
  Check: `npm -v`
- **VS Code** (recommended for autocomplete)

## Option A — Clone and install globally (recommended)

```bash
git clone https://github.com/keyadaniel56/algocdk-indicator-framework.git
cd algocdk-indicator-framework
npm install -g .
```

Verify:

```bash
algocdk --help
```

If the command is not found, restart your terminal and try again.

## Option B — Install from GitHub tarball

```bash
npm install -g https://github.com/keyadaniel56/algocdk-indicator-framework/archive/refs/heads/main.tar.gz
```

Verify:

```bash
algocdk --help
```

## Option C — No global install

You can run the CLI directly with Node:

```bash
git clone https://github.com/keyadaniel56/algocdk-indicator-framework.git
cd algocdk-indicator-framework
node ./bin/algocdk.mjs --help
```

Example:

```bash
node ./bin/algocdk.mjs create my-sma --dir ../my-sma
```

## Why not `npm install -g git+https://...`?

Some npm setups disable Git package installs (`EALLOWGIT`).  
Use Option A or B instead.

## Create your first indicator

```bash
algocdk create my-sma --dir ./my-sma
cd my-sma
code .
```

This creates a project with:
- `src/indicator.js` — your indicator code (pure JavaScript)
- `algocdk.d.ts` — type definitions for autocomplete
- `jsconfig.json` — VS Code IntelliSense settings
- `README.md` — project instructions

## VS Code autocomplete

No extension is required.

1. Open the generated project folder in VS Code (`code .`)
2. Open `src/indicator.js`
3. Start typing

You should get suggestions for:
- candle fields (`open`, `high`, `low`, `close`, `time`, `volume`)
- params (`params.period`, etc.)
- indicator fields (`name`, `window`, `calculate`, ...)

## Build a pure-JS bundle for Algocdk

From your indicator project folder:

```bash
algocdk validate ./src/indicator.js
algocdk build ./src/indicator.js --out ./dist
```

Output:
- `dist/*.algocdk.js` (pure JavaScript bundle for Algocdk)
- `dist/*.manifest.json`

## Load into Algocdk

1. Open Algocdk chart.
2. Open **Custom / My Indicators**.
3. Import or paste `dist/*.algocdk.js`.
4. Apply the indicator.

## Troubleshooting

### `algocdk: command not found`
- Run the install command again
- Restart terminal
- Confirm Node/npm are installed (`node -v`, `npm -v`)
- Use Option C (run with `node .../bin/algocdk.mjs`)

### `EALLOWGIT` / Git packages disabled
- Use Option A (`git clone` + `npm install -g .`) or Option B (tarball URL)

### Autocomplete does not appear in VS Code
- Make sure you opened the **project folder** (not just the file)
- Confirm `jsconfig.json` and `algocdk.d.ts` exist in the project
- Make sure the file is `src/indicator.js`

### Build works but indicator does not load in Algocdk
- Import the built file from `dist/*.algocdk.js` (not `src/indicator.js`)
- Make sure `calculate(data, params)` returns an array with the same length as `data`
- Use `null` for warmup values
