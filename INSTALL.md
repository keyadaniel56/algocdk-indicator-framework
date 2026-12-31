# Installation Guide

## Requirements

- **Node.js 18+** (`node -v`)
- **npm** (`npm -v`)
- **VS Code** (recommended for autocomplete)

## Install (recommended)

Download the release package, then install it locally:

```bash
curl -L -O https://github.com/keyadaniel56/algocdk-indicator-framework/releases/download/v0.1.4/algocdk-indicator-sdk-0.1.4.tgz
npm install -g ./algocdk-indicator-sdk-0.1.4.tgz
```

Verify:

```bash
algocdk --help
```

## Update

```bash
algocdk update
```

Use `algocdk update --check` to see if a newer release is available without installing.

> This avoids `git+https://` and remote-URL npm installs, which are blocked on some systems (`EALLOWGIT` / `EALLOWREMOTE`).

## Create your first indicator

```bash
algocdk create my-sma --dir ./my-sma
cd my-sma
code .
```

This creates:
- `src/indicator.js` — your indicator code (pure JavaScript)
- `algocdk.d.ts` — type definitions for autocomplete
- `jsconfig.json` — VS Code IntelliSense settings
- `README.md` — project instructions

## VS Code autocomplete

No extension required.

1. Open the generated project folder in VS Code (`code .`)
2. Open `src/indicator.js`
3. Start typing (`data[0].`, `params.`, etc.)

## Build for Algocdk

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
3. Import/paste `dist/*.algocdk.js`.
4. Apply.

## Troubleshooting

- **`EALLOWGIT` / `EALLOWREMOTE`**: download the `.tgz` with `curl` and run `npm install -g ./algocdk-indicator-sdk-0.1.0.tgz`.
- **`algocdk: command not found`**: reinstall, then restart terminal.
- **No autocomplete**: open the project folder (not just the file) and confirm `jsconfig.json` + `algocdk.d.ts` exist.
- **Indicator not loading**: import the built `dist/*.algocdk.js` (not `src/indicator.js`).
