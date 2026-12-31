# Algocdk Indicator Authoring Skill (for AI)

Use this skill when creating or editing indicators for the **Algocdk platform** and/or the **algocdk-indicator-framework** in this workspace.

## 0) Make the AI follow this (important)

For a newly created project (`algocdk create`), the project folder already contains **`AGENTS.md`** and **`SKILL.md`** — tell the AI: "Read AGENTS.md and SKILL.md before editing."

For an **existing** indicator folder (user already has code), run:
```bash
algocdk init /path/to/indicator-folder
```
This adds `AGENTS.md`, `SKILL.md`, `algocdk.d.ts`, and `jsconfig.json` (without overwriting existing files). Then tell the AI to read `AGENTS.md`.

If `algocdk` is not installed, copy `SKILL.md` (and `algocdk.d.ts`) from this repo into the indicator folder and instruct the AI to follow it.

## 1) Where things live (source of truth)

- Platform app (loads/runs indicators): `/home/cdk/algocdk`
  - Indicator examples (real): `/home/cdk/algocdk/indicators/*.js`
  - Worker runner (how `calculate` is executed): `/home/cdk/algocdk/cf-assets/indicator-worker.js`
  - Chart loader/activator (how indicators are parsed/attached/backtested): `/home/cdk/algocdk/cf-assets/marketchart-functions.js`
  - Market scanner (uses `getSignalAt`): `/home/cdk/algocdk/cf-assets/market-scanner.js`
- Framework/SDK (authoring toolchain): `/home/cdk/algocdk-indicator-framework`
  - Pure-JS template: `templates/js/indicator.js`
  - SDK-style example: `examples/sma-overlay.indicator.mjs`
  - Platform-format examples: `examples/algocdk-platform/*.js`
  - Adapter/contract: `src/adapter/algocdk.mjs`, `src/sdk/defineIndicator.mjs`

## 2) Platform runtime contract (MUST follow)

Algocdk loads a custom indicator by evaluating the file as JS and expecting an indicator object.

### Required
- Export/return an object with:
  - `name: string`
  - `calculate(data, params): Array<number|null> | {data|values|main|series.main}`
- `calculate` signature (platform-native): `calculate(data, params)`
  - `data`: array of candles `{ time, open, high, low, close, volume? }` (ascending time)
  - `params`: merged params (defaults + user overrides)
- Return MUST be an array of **same length as `data`**. Use `null` for warmup/unknown.
- `window`: `1` = overlay on main chart, `2` = separate pane (oscillator). Default to `1` unless it's an oscillator.

### Optional (supported by platform)
- `defaultParams`: object of defaults (drives UI + backtest params)
- `paramLabels`: `{ key: "Label" }`
- `paramMeta`: `{ key: { min, max, step, options, type } }`
- `color`, `lineWidth`, `version`, `description`
- `draw(ctx, values, pad, spacing, yFunc, params, visibleStartIdx)` custom canvas rendering
- `getSignalAt(candles, index, params)` returns `'buy'|'sell'|null` or a trade-spec object (enables backtest/scanner)
- `onTradeResult(result, params)` state update hook for walk-forward backtests/live-like sim
- `init(params)` optional initializer

### Execution constraints
- `calculate` runs in a Web Worker (`new Function` eval). It MUST be deterministic and MUST NOT use:
  - `fetch`, network, DOM (`window/document/localStorage`), timers, random side effects
- `draw` runs on main thread (canvas). Keep it defensive (null checks, visible range only).
- Do not throw on bad input; return null-filled array when data is insufficient.

## 3) Recommended indicator shapes

### A. Simple overlay/pane indicator (preferred starting point)
```js
({
  name: "My SMA",
  window: 1,
  color: "#00E5FF",
  lineWidth: 2,
  defaultParams: { period: 14 },
  paramLabels: { period: "Period" },
  paramMeta: { period: { min: 1, max: 500, step: 1, type: "number" } },
  calculate(data, params) {
    const period = Math.max(1, Number(params.period || 14));
    const out = new Array(data.length).fill(null);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const c = Number(data[i].close);
      if (!Number.isFinite(c)) continue;
      sum += c;
      if (i >= period) sum -= Number(data[i - period].close);
      if (i >= period - 1) out[i] = sum / period;
    }
    return out; // SAME LENGTH as data
  }
})
```

### B. Drawable signal indicator (chart markers)
- Compute signals in `calculate`, cache on `this._computed = { ... }`
- Return a neutral array (`data.map(()=>null)`) if it's a pure marker overlay, OR return a plottable series.
- In `draw`, read `this._computed`, guard for missing data, and only draw visible bars.

### C. Backtestable/signal indicator
- Implement `getSignalAt(candles, index, params)` (and usually `calculate`).
- Return `null` when no signal. For simple signals return `'buy'`/`'sell'`.
- For advanced backtests return a spec object (platform supports):
  `{ direction:'buy'|'sell', contractType:'CALL'|'PUT'|'RISE'|'FALL'|..., stake, duration, durationUnit, payout, barrier, slPct, tpPct }`
- Keep `getSignalAt` consistent with `calculate` (same logic/params). Avoid looking ahead.
- If stateful (ML/martingale), store state on `this`, reset/recompute deterministically; implement `onTradeResult` for walk-forward sim.

## 4) Framework workflow (when building via SDK)

Framework supports TWO styles; both are valid:

1. **Platform-native plain JS (recommended for compatibility/copy-paste)**
   - File: `src/indicator.js` exporting default object with `calculate(data, params)`.
   - Build: `algocdk validate ./src/indicator.js && algocdk build ./src/indicator.js --out ./dist`
   - Load the built `dist/*.algocdk.js` into Algocdk.

2. **SDK style (defineIndicator)**
   - Uses `defineIndicator({ params, calculate({ candles, params, ta }) { ... } })`
   - Good for reuse/helpers; adapter converts to Algocdk-native `calculate(data, params)`.
   - Build/validate the same way.



## 4.1) Local preview (dev mode) — required for UX

When a user is developing an indicator, give them a live local preview (do not make them upload to Algocdk just to see it):

```bash
algocdk dev ./src/indicator.js
# optional: --port 4173 --candles ./candles.json
```

- Serves a local browser page (default `http://127.0.0.1:4173`) that plots candles + the indicator output.
- Auto-rebuilds/reloads on file save (watches the indicator file/dir).
- Uses the real adapter bundle (`toWorkerSource`/same `calculate(data, params)` contract) so behavior matches platform.
- `draw()` is called if present; `getSignalAt()` support is surfaced. This is a preview (synthetic/sample candles) — final truth is still Algocdk chart load.
## 5) Checklist before finishing

- [ ] `name` set; `window` correct (1 overlay / 2 pane)
- [ ] `defaultParams` + `paramMeta/paramLabels` match actual keys used
- [ ] `calculate` returns same-length array; uses `null` warmup
- [ ] Handles short input (`if (!data || data.length < N) return data.map(()=>null)`)
- [ ] No `fetch/window/document/localStorage` in calculate
- [ ] `draw` (if any) null-guards and respects visible range
- [ ] `getSignalAt` (if any) returns only on valid index, no lookahead
- [ ] Validates/builds: `algocdk validate ...` / `algocdk build ...`

## 6) Common pitfalls (seen in real indicators)

- Returning objects/values of wrong length -> chart misalignment (platform normalizes, but don't rely on it).
- Using `this` state but never initializing/resetting -> stale signals across symbol/timeframe changes.
- Reading future candles in `getSignalAt` -> fake backtest wins.
- Heavy work in `draw` over full history -> lag; only draw visible bars.
- Non-deterministic/random logic without seeded/state control -> inconsistent worker/backtest results.
