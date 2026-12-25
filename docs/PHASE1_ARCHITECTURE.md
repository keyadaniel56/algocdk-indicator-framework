# Algocdk Indicator Development Framework — Phase 1 Architecture / Compatibility Contract

Status: draft (Phase 1)  
Scope: define a standalone SDK/CLI/framework that produces indicators compatible with Algocdk's existing chart rendering/execution contract without modifying Algocdk frontend source.

## 1. Existing Algocdk Indicator Contract (observed)

### Runtime integration points
- `frontend/indicator-worker.js`: executes custom indicator code off main thread.
  - Input message: `{ id, code, data, params }`
  - Code evaluation: `new Function('"use strict"; return (' + code + ')')()` then `indicator.calculate(data, params)`
  - Output: `{ id, result }` or `{ id, error }`
- `frontend/app.html` (main chart): loads/runs indicators in-page and also supports worker-style calculation paths.
  - Custom indicators stored in `customIndicators` Map (`id -> indicator object`).
  - IDs are prefixed (`custom_`, `user_`, `mkt_`, `file_`); `isUserIndicatorType()` gates custom handling.
  - Indicator code is parsed by `_parseIndicatorCode()`/`_safeEval()`; supports object-literal indicators and legacy `calculateIndicator` function; also auto-wraps digit-bot `(ctx)` scripts into indicator objects.
  - Rendering: window 1 = overlay on main price pane; window 2 = separate oscillator pane. `params.window` selects pane.
  - For custom indicators: calls `calculate(data, mergedParams)`; for window-2 scales values; for drawing uses `indicator.draw(ctx, visibleResult, leftPad, candleSpacing, yFn, mergedParams, start)` when present, else falls back to `drawLine(...)`.
  - Signals/trading hooks exist on some indicators: `getSignalAt(candles, index, params)`, `onTradeResult(...)`.
- `frontend/indicator-renderer.js`: standalone overlay renderer (legacy/helper) expects `setChartData`, `drawLine/drawHistogram`, window 1/2 bounds.
- `frontend/indicator-loader.js`: loads user indicators from `/api/user/indicators` and displays code (legacy marketchart helper).
- `frontend/indicator-catalog.js`: builtin indicator metadata/defaults/sections (`id,name,pane,color,defaults`).
- `frontend/shared-indicators.js`: math primitives exposed on `window.Indicators` (`calcSMA/EMA/RSI/MACD/BB/ATR...`) using candle arrays / numeric arrays.
- `frontend/algocdk-indicators.js`: convenience namespace `window.AlgoCDK.Indicators` wrapping shared math.
- Templates/examples: `frontend/indicator-template.html` uses legacy `function calculateIndicator(candles, params) { return {name,type,data,color,lineWidth}; }` preview shape; real chart path primarily consumes indicator objects with `calculate()` returning numeric arrays (or draw-compatible series).

### Canonical data shapes
- Candle (chart): `{ time, open, high, low, close, volume? }` (seconds epoch for time in chart code).
- Calculate input: `data = candles[]`, `params = merged defaults + user params + runtime flags`.
- Calculate output (compat): numeric array aligned to `data.length` (`null` for warmup). This is the safest contract for current app/worker/renderer.
- Optional draw hook (compat): `draw(ctx, values, leftPad, candleSpacing, yScaleFn, params, startIndex)`.
- Optional signal hook (existing bot/strategy integration): `getSignalAt(candles, index, params) -> signal|null`.

### Config/lifecycle currently used
- Common fields observed: `name`, `description`, `version`, `window` (1|2), `color`, `lineWidth`, `defaultParams`, `paramLabels`, `paramMeta`, `calculate`, `draw`, `getSignalAt`, `onTradeResult`.
- No formal lifecycle API; indicators are evaluated/recreated as code objects. Worker has no init/dispose contract.

## 2. Compatibility Target (must preserve)

The framework must emit artifacts that work with existing Algocdk without Algocdk source changes:

1. **Indicator object contract (primary)**
```js
({
  name: string,
  description?: string,
  version?: string,
  window?: 1 | 2,
  color?: string,
  lineWidth?: number,
  defaultParams?: Record<string, any>,
  paramLabels?: Record<string, string>,
  paramMeta?: Record<string, {min?:number,max?:number,step?:number,options?:any[]}>,
  calculate(data: Candle[], params: Record<string, any>): Array<number|null> | SeriesResult,
  draw?(ctx, values, leftPad, candleSpacing, yFn, params, startIndex): void,
  getSignalAt?(candles: Candle[], index: number, params: Record<string, any>): Signal|null,
  onTradeResult?(result, params): void
})
```

2. **Legacy function contract (secondary)**
```js
function calculateIndicator(candles, params) { return { name, type, data, color, lineWidth }; }
```
SDK should support wrapping/producing this only for template-preview compatibility; primary output is object contract.

3. **Worker contract**
- Bundle must be evaluatable in existing worker style and expose `calculate(data, params)`.
- Deterministic, no DOM/network dependency.

4. **Pane semantics**
- `window: 1` => main pane overlay (price-aligned).
- `window: 2` => separate pane (own y-scale).

## 3. Proposed Framework Architecture

### Packages/modules (standalone repo layout)
```
/algocdk-indicator-sdk        # TS-first SDK (JS compatible build)
/algocdk-indicator-cli        # algocdk CLI
/algocdk-indicator-adapter    # adapters for Algocdk worker/app object contracts
/examples                     # sample indicators
/docs
/templates/js                 # create-project JS template
/templates/ts                 # create-project TS template
```

Can start as a single package with internal modules (`src/sdk`, `src/cli`, `src/adapter`) to minimize deps, then split later.

### SDK API (v1)
- `defineIndicator(def)` — validates metadata/params and returns normalized indicator definition.
- `createSeries(values, style)` / plot helpers (`line`, `histogram`, `dots`) with Algocdk-compatible lowering.
- `param.*` helpers (`number`, `bool`, `enum`, `color`) with defaults/validation.
- `ctx` passed to calculate: `{ candles, ohlcv, close/open/high/low/volume, params, barIndex, series, lib }`.
- `lib` TA utils: SMA/EMA/WMA/HMA/DEMA/TEMA/RSI/MACD/BB/ATR/Stoch/CCI/ROC/MFI/OBV/VWAP/StdDev/crossovers/highest/lowest.
- Lifecycle hooks (SDK-level): `init?(state)`, `next?(state, bar)`, `dispose?(state)`. Adapter lowers to stateless `calculate()` for Algocdk compat; dev engine can use incremental hooks.

### Adapter (Algocdk compatibility layer)
- `toAlgocdkIndicator(def)` => object with `name/window/color/defaultParams/calculate/draw`.
- `toWorkerBundle(def)` => single JS string/file exporting/evaluating to object with `calculate`.
- `toLegacyTemplate(def)` => optional `calculateIndicator` wrapper for preview template.
- Ensures output arrays align to candle length and use `null` warmup.

### Independent calculation engine
- `runHistorical(indicator, candles, params)` — deterministic full run.
- `runStreaming(indicator, candles, params)` — incremental bar updates (new bar / last-bar update) with state isolation.
- No access to DOM/network/globals by default; pure data in/out.
- Future sandbox: run untrusted indicator bundles in worker/process with timeout/memory guards.

### CLI
`algocdk create|dev|test|build|validate|package|preview|info`
- `create`: scaffold JS/TS project with sample indicator + tests + config.
- `dev`: watch + rebuild + run local preview server/canvas.
- `test`: run deterministic unit/snapshot tests (Node built-in test runner to avoid deps).
- `build`: emit Algocdk-compatible bundle (`dist/<name>.algocdk.js` + manifest JSON).
- `validate`: schema/static checks (required fields, calculate determinism smoke, param bounds, no banned APIs).
- `package`: versioned zip/tar + manifest for marketplace/import.
- `preview`: local chart preview using sample OHLCV; independent from Algocdk frontend.

## 4. Security / Isolation Rules
- Untrusted indicator code must not execute in Algocdk main app context (existing worker path is baseline).
- SDK dev engine: no `fetch`, `WebSocket`, `localStorage`, `document`, `window` access in indicator compute path by default.
- Add validation bans for obvious network/global escape patterns in package/validate.
- Time/memory limits in runner (worker timeout / max bars / max series points).
- No secrets/env access in indicator runtime.

## 5. Phased Implementation Plan

### Phase 1 (this doc)
- Architecture + compatibility contract mapped to current code.

### Phase 2
- SDK core: types, `defineIndicator`, param schema, plot model, validation, metadata.

### Phase 3
- Algocdk adapter + worker/app bundle output + legacy wrapper.

### Phase 4
- CLI (`create/build/validate/info/package`) with JS/TS templates.

### Phase 5
- Calc engine (historical + streaming incremental) + TA utils.

### Phase 6
- `dev` + local preview (standalone mini chart renderer using same contract).

### Phase 7
- Test harness, fixtures, snapshots, sample indicators.

### Phase 8
- Docs, packaging polish, marketplace manifest, security hardening.

## 6. Immediate next implementation (Phase 2 starter)
- Create `tools/algocdk-indicator/` standalone package in this repo (no Algocdk frontend dependency).
- Implement TS-first source compiled/emit-able as plain JS (Node-compatible, no heavy deps).
- Add first sample indicator compiled to Algocdk object contract.
- Add smoke test: sample calculate() returns aligned array and passes validation.
