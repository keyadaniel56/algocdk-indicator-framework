# Algocdk Platform Indicator Examples

These are real indicator/bot files copied from `/home/cdk/algocdk/indicators`.

They use the **native Algocdk platform contract** (plain JS object, usually as an object literal) and can be loaded by Algocdk's custom-indicator loader:

- required: `name`, `calculate(data, params)`
- optional: `defaultParams`, `paramLabels`, `paramMeta`, `draw`, `getSignalAt`, `onTradeResult`, `init`, `window`, `color`, `lineWidth`

Notes:
- Some files are pure visual indicators (overlay/pane).
- Some are signal/bot-style indicators that also expose `getSignalAt(...)` for backtesting/scanning.
- These are kept as platform-reference examples; for new framework-authored projects prefer the template in `templates/js/indicator.js` or the SDK style in `examples/`.
