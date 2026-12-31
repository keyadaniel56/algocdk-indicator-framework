/**
 * ╔══════════════════════════════════════════════════════════════════════╗
 * ║   PATTERNPULSE — ML RISE/FALL TRADER                                ║
 * ║   Online machine-learning bot that trades Rise (CALL) and Fall      ║
 * ║   (PUT) contracts on Deriv with a 5-minute duration, and draws a    ║
 * ║   live "Market Flow" indicator on the chart.                        ║
 * ╚══════════════════════════════════════════════════════════════════════╝
 *
 * MACHINE LEARNING (runs fully in-browser, no server):
 *  - A logistic-regression classifier is trained ONLINE on the market's
 *    own history. For every past candle the bot extracts 13 features:
 *      ret1/ret3/ret5/ret24   returns over several lookbacks (%)
 *      emaSlope              slope of EMA(9) (%)
 *      macdHist              MACD(12,26) histogram vs signal(9), scaled
 *      rsiDev                RSI(14) deviation from 50
 *      body / upperWick / lowerWick   candle-shape pattern features
 *      rangePos              where the close sits inside the 5-candle range
 *      vol                   recent volatility (std of returns)
 *      pat                   bullish/bearish engulfing pattern
 *  - The LABEL is the actual outcome: did the price close ABOVE or BELOW
 *    `lookaheadPeriods` candles later? (Default 5 candles ≈ the 5-minute
 *    contract on a 1-minute chart.) So the model learns which of the above
 *    patterns tend to precede an up move vs a down move over the trade's
 *    lifetime.
 *  - Training is SGD (stochastic gradient descent) with L2 regularization,
 *    refit from scratch every `trainEvery` candles over the last
 *    `mlLookback` samples (bounded fitting keeps predictions responsive
 *    instead of drifting into saturation). The most recent `evalSamples`
 *    are held OUT of training behind an embargo gap of `lookaheadPeriods`
 *    candles and used to measure a real out-of-sample win rate.
 *  - LIVE FEEDBACK: every settled trade's features + outcome are pushed
 *    back into the training set, so the model keeps learning from its own
 *    real trades (measured separately, so feedback can't flatter the gate).
 *
 * WIN-RATE GATE + TREND RIDING (selective, but never stuck):
 *  - The bot trades when the predicted probability is beyond
 *    `winProbThreshold` (55%) in one direction and either the model's
 *    recent out-of-sample win rate clears `minModelWinRate`, or a clear
 *    EMA trend / pattern confluence confirms the move — so one noisy
 *    win-rate reading can never freeze the bot in WAIT.
 *  - The out-of-sample eval set is split with an embargo gap of
 *    `lookaheadPeriods` candles, so its labels can never overlap the
 *    training labels and the measured win rate stays honest (no fake
 *    90% readings from shared forward windows).
 *  - `useTrendFilter` blends the EMA(9)/EMA(21) trend regime into the
 *    entry probability (`trendWeight`): in a clean uptrend the bot keeps
 *    buying Rise, in a clean downtrend it keeps selling Fall — it rides
 *    the move instead of fighting it.
 *  - LIVE FEEDBACK stores each settled trade's REAL market outcome (a won
 *    Fall is recorded as "price went down"), so online learning stays honest.
 *  - ADAPTIVE DURATION: with autoDuration ON the bot learns which contract
 *    length the market rewards — scanning recent history for the horizon
 *    where trends follow through best and weighting in the durations that
 *    have actually been winning — instead of a fixed guess.
 *  - Take-profit / stop-loss pause trading once session profit/loss reaches
 *    the target (both opt-in, 0 = off). With `autoResume` ON the pause is
 *    temporary: after `resumeAfterMin` minutes the session counter resets
 *    and the bot continues (stake back to base), so a single losing cluster
 *    can never silence it forever. Optional martingale doubles the stake
 *    after a loss (capped at `martingaleMaxStep` doublings) and resets to
 *    the base stake on a win.
 *  - WATCHDOG: every signal carries a stale-lock timer, and settlements
 *    release the lock — if a contract result ever goes missing the bot
 *    unlocks itself instead of waiting forever.
 *
 * SIGNAL LIFECYCLE (fresh signals only, one trade per event):
 *  - An entry needs an "armed" FRESH event: an actionable pattern on the
 *    last closed / forming candle, price just entering a zone / breaking
 *    out, or the ML direction just crossing into a new side.
 *  - Arms expire after `signalMaxAge` candles and are consumed by the
 *    trade that used them — the bot never fires a setup whose moment
 *    already passed, and never re-trades the same event twice.
 *  - After each trade (plus `relearnTicks` re-learn pause) it waits for
 *    something NEW to happen before trading again — the dashboard shows
 *    exactly which state it is in: WAITING FOR NEW SETUP / ARMED /
 *    re-learning / paused.
 *
 * MARKET STRUCTURE ENGINE (the bot trades what it draws):
 *  - SUPPORT/RESISTANCE: when price tests a drawn zone the bot has an
 *    explicit plan — near support it leans Rise (bounce), near resistance
 *    it leans Fall (rejection), and when a candle CLOSES beyond a zone
 *    with momentum it follows the breakout instead of fading it. Zone
 *    strength scales how much the read matters.
 *  - CANDLE PLAYBOOK: every pattern it draws also has an action.
 *    Reversal candles (hammer, pin bar, engulfing, stars...) act as Rise/
 *    Fall triggers when they print AT a matching zone; continuation
 *    candles (marubozu, three soldiers/crows, flags) extend the move;
 *    indecision candles (doji, spinning top, inside bar) put entries on
 *    hold until a real signal prints.
 *  - SMART MONEY: retests of bullish order blocks / unfilled bullish FVGs
 *    add a Rise lean; bearish ones a Fall lean.
 *  - VETO: if the ML says "Rise" but the structure + fresh candles scream
 *    rejection (e.g. bearish engulfing right off strong resistance), the
 *    trade is skipped. Structure can also TRIGGER an entry on its own when
 *    zone + candle + trend all agree even while the model sits neutral.
 *
 * THE INDICATOR ("Market Flow"):
 *  - A smooth flow line that wiggles up when the model predicts an UP move
 *    and down when it predicts a DOWN move, with a heat ribbon showing the
 *    strength of the current lean under each candle, and ▲/▼ entry markers
 *    where trades were signalled. The dashboard panel shows the live model
 *    read, confidence, out-of-sample win rate and session P&L.
 *
 * PATTERN OVERLAY (NEXUS-style):
 *  - On top of the flow it draws chart patterns (head & shoulders, double
 *    top/bottom, triangles, wedges, cup & handle), candlestick patterns
 *    (hammer, engulfing, doji, pin bars, stars...), support/resistance
 *    zones, and smart-money concepts (order blocks + fair value gaps), each
 *    toggleable from the indicator settings.
 *
 * HOW TO USE:
 *  This file lives in the /indicators folder, so it is listed in the Bot
 *  Store and served at /api/indicators/file/ml-rise-fall-bot.js. On the
 *  /app chart, load it like any custom indicator, then turn ON "Live
 *  trading" for it in its settings and connect a Deriv account. It trades
 *  only when "Live trading" is ON.
 *
 * DISCLAIMER:
 *  Deriv synthetic indices are generated by a certified RNG; the model is a
 *  statistical lean over recent history, not a guarantee. The win-rate gate,
 *  take-profit, stop-loss and capped martingale are risk controls, not a
 *  promise of profit. Trade only what you can afford to lose.
 */

({
  name: "PatternPulse — ML Rise/Fall Trader",
  window: 1, // overlay on main chart
  color: "#8B7CFF",
  lineWidth: 1.6,

  defaultParams: {
    // ── Contract ──────────────────────────────────────────────
    stake: 1, // base stake ($) — martingale resets to this after a win
    duration: 5, // manual contract duration (used only when autoDuration is off)
    duration_unit: 'm', // 'm' = minutes, 't' = ticks, 's' = seconds
    autoDuration: true, // bot picks contract duration from market conditions
    learnDuration: true, // learn which contract length the market actually rewards
    minDuration: 5, // shortest duration the bot may choose (minutes)
    maxDuration: 15, // longest duration the bot may choose (minutes)
    takeProfit: 0, // pause trading once session profit reaches this (0 = off)
    stopLoss: 20, // pause trading once session loss reaches this (0 = off)
    autoResume: true, // after TP/SL pause, reset the session and keep trading
    resumeAfterMin: 10, // minutes to stay paused after TP/SL before resuming

    // ── Risk / money management ───────────────────────────────
    martingale: true, // double the stake after a loss until a win
    martingaleMultiplier: 2, // stake multiplier after a loss (classic 2x)
    martingaleMaxStep: 3, // max doublings before the sequence restarts

    // ── Machine learning ──────────────────────────────────────
    mlLookback: 120, // how many historical samples the model trains on
    lookaheadPeriods: 5, // candles of forward return that define "up"/"down"
    evalSamples: 24, // held-out samples used to measure out-of-sample win rate
    trainEvery: 3, // re-train every N new ticks
    epochs: 4, // SGD passes over the training set per retrain
    learningRate: 0.05, // SGD step size
    l2: 0.01, // L2 regularization strength (prevents overfitting)

    // ── Entry rules ───────────────────────────────────────────
    winProbThreshold: 0.55, // min P(up) to trade Rise (P(up) <= 1-threshold for Fall)
    minModelWinRate: 0.51, // soft gate — a clear confirming trend can trade through a mild dip
    trendOverride: true, // trade through a mild win-rate dip when probability + patterns + trend all agree
    useTrendFilter: true, // blend the EMA(9)/EMA(21) trend regime into the entry probability
    trendWeight: 0.35, // how strongly the trend shifts the entry probability
    relearnTicks: 3, // ticks to pause after each trade while the model re-learns
    signalMaxAge: 1, // candles a fresh signal stays actionable before it expires
    useConfluence: true, // let detected patterns adjust the entry probability
    confluenceWeight: 0.5, // how strongly pattern bias moves the probability

    // ── Display ───────────────────────────────────────────────
    showFlow: true, // draw the Market Flow line + heat ribbon
    showMarkers: true, // draw entry markers on the chart
    showPanel: true, // draw the dashboard panel
    panelCorner: "tl", // "tl" | "tr" | "bl" | "br"

    // ── Pattern overlay (NEXUS-style) ─────────────────────────
    showCandlePatterns: true, // candlestick patterns (Doji, Hammer, engulfing...)
    showChartPatterns: true, // chart patterns (H&S, triangles, double top...)
    showSRZones: true, // support / resistance zones
    showSMC: true, // order blocks + fair value gaps
    sensitivity: 2, // pattern detection sensitivity (1 tight, 3 loose)
  },

  // Editable-input metadata for the chart page's indicator edit panel.
  paramLabels: {
    stake: "Base stake ($)",
    duration: "Contract duration",
    duration_unit: "Duration unit",
    autoDuration: "Auto contract duration",
    learnDuration: "Learn best duration",
    minDuration: "Min duration (min)",
    maxDuration: "Max duration (min)",
    takeProfit: "Take profit ($, 0=off)",
    stopLoss: "Stop loss ($, 0=off)",
    autoResume: "Auto-resume after TP/SL",
    resumeAfterMin: "Resume delay (min)",
    martingale: "Martingale (double on loss)",
    martingaleMultiplier: "Martingale multiplier",
    martingaleMaxStep: "Max martingale steps",
    mlLookback: "ML training samples",
    lookaheadPeriods: "Forward candles (label)",
    evalSamples: "Out-of-sample eval samples",
    trainEvery: "Retrain every N ticks",
    epochs: "SGD epochs",
    learningRate: "Learning rate",
    l2: "L2 regularization",
    winProbThreshold: "Min win probability %",
    minModelWinRate: "Min model win rate %",
    trendOverride: "Sure-trend override",
    useTrendFilter: "Trade with EMA trend",
    trendWeight: "Trend weight",
    relearnTicks: "Re-learn pause (ticks)",
    signalMaxAge: "Signal valid (candles)",
    useConfluence: "Pattern confluence",
    confluenceWeight: "Confluence weight",
    showFlow: "Market Flow line",
    showMarkers: "Entry markers",
    showPanel: "Dashboard panel",
    panelCorner: "Panel corner",
    showCandlePatterns: "Candlestick patterns",
    showChartPatterns: "Chart patterns",
    showSRZones: "Support/resistance zones",
    showSMC: "Smart money (OB / FVG)",
    sensitivity: "Pattern sensitivity",
  },
  inputOptions: {
    duration_unit: ["m", "t", "s"],
    panelCorner: ["tl", "tr", "bl", "br"],
  },
  paramMeta: {
    stake: { min: 0.35, max: 100, step: 0.1, tip: "Amount ($) wagered on each trade. Martingale resets to this after a win." },
    duration: { min: 1, max: 120, step: 1, tip: "Contract length used only when Auto duration is off." },
    minDuration: { min: 1, max: 60, step: 1, tip: "Shortest contract duration the bot may auto-pick (minutes)." },
    maxDuration: { min: 2, max: 120, step: 1, tip: "Longest contract duration the bot may auto-pick (minutes)." },
    learnDuration: { tip: "With Auto duration ON: scan recent history for the horizon where trends follow through best, and weight in the contract lengths that have actually been winning." },
    takeProfit: { min: 0, max: 1000, step: 0.5, tip: "Pause trading once session profit reaches this amount. 0 = never pause." },
    stopLoss: { min: 0, max: 1000, step: 0.5, tip: "Pause trading once session loss reaches this amount. 0 = never pause." },
    autoResume: { tip: "When a take-profit or stop-loss pause triggers, wait out the resume delay, reset the session counter and keep trading instead of staying stopped until manual restart." },
    resumeAfterMin: { min: 1, max: 120, step: 1, tip: "How long to stay paused after TP/SL before auto-resuming (with Auto-resume ON)." },
    martingaleMultiplier: { min: 1.1, max: 5, step: 0.1, tip: "How much the stake grows after each loss (classic martingale = 2)." },
    martingaleMaxStep: { min: 1, max: 10, step: 1, tip: "How many losses in a row before the stake resets and the run restarts. Higher = riskier." },
    mlLookback: { min: 40, max: 500, step: 5, tip: "How many recent samples the model trains on. Higher is more stable but slower." },
    lookaheadPeriods: { min: 1, max: 30, step: 1, tip: "How many candles ahead define an 'up' vs 'down' outcome. Leave default." },
    evalSamples: { min: 4, max: 60, step: 1, tip: "Samples held out to measure the model's true win rate. Leave default." },
    trainEvery: { min: 1, max: 30, step: 1, tip: "Re-train the model after every N new ticks. Lower = more responsive." },
    epochs: { min: 1, max: 20, step: 1, tip: "Training passes per retrain. Higher is slower, not always better." },
    learningRate: { min: 0.005, max: 0.5, step: 0.005, tip: "SGD step size. Too high can destabilize the model." },
    l2: { min: 0, max: 0.5, step: 0.005, tip: "Regularization strength that fights overfitting. Leave default." },
    winProbThreshold: { min: 0.5, max: 0.8, step: 0.01, tip: "Minimum model confidence to place a trade. Higher = fewer, safer trades." },
    minModelWinRate: { min: 0.5, max: 0.8, step: 0.01, tip: "Soft gate: below this win rate the bot only trades when a clear trend/pattern confirms the signal." },
    trendWeight: { min: 0, max: 1, step: 0.05, tip: "How strongly the EMA(9)/EMA(21) trend regime shifts the ML probability. Higher = follows trends harder." },
    relearnTicks: { min: 0, max: 60, step: 1, tip: "Ticks to pause after each trade while the model re-learns the outcome." },
    signalMaxAge: { min: 1, max: 5, step: 1, tip: "How many candles a fresh signal stays actionable. After that the setup is stale and the bot waits for a new one." },
    confluenceWeight: { min: 0, max: 1, step: 0.05, tip: "How strongly the detected pattern bias shifts the ML probability before trading. 0 = patterns only drawn, never used for entries." },
    sensitivity: { min: 1, max: 3, step: 1, tip: "Pattern detection sensitivity: 1 = tight (fewer, cleaner patterns), 3 = loose (more, noisy patterns)." },
  },

  // One-click setups. Applying one fills the params above and autosaves, so a
  // user can be trading in seconds without touching the advanced settings.
  presets: [
    {
      label: "Gentle",
      tip: "Small stakes, tight profit target, quick stop loss, high confidence filter. Lowest risk.",
      values: {
        stake: 0.5, autoDuration: true, takeProfit: 4, stopLoss: 8,
        martingale: true, martingaleMaxStep: 2,
        winProbThreshold: 0.58, minModelWinRate: 0.53,
        useTrendFilter: true, trendWeight: 0.3,
      },
    },
    {
      label: "Balanced",
      tip: "Moderate stake with a sensible profit target and stop loss. Good all-round starting point.",
      values: {
        stake: 1, autoDuration: true, takeProfit: 8, stopLoss: 15,
        martingale: true, martingaleMaxStep: 3,
        winProbThreshold: 0.55, minModelWinRate: 0.51,
        useTrendFilter: true, trendWeight: 0.35,
      },
    },
    {
      label: "Aggressive",
      tip: "Larger stake, deeper martingale, loose profit target and stop loss. Higher risk, bigger swings.",
      values: {
        stake: 2, autoDuration: true, takeProfit: 25, stopLoss: 40,
        martingale: true, martingaleMaxStep: 5,
        winProbThreshold: 0.53, minModelWinRate: 0.5,
        useTrendFilter: true, trendWeight: 0.45,
      },
    },
  ],

  // Arranges the setup form into short, labeled sections. Anything under a
  // "collapsed" section hides behind a disclosure so the panel stays compact.
  paramSections: [
    {
      title: "Trade setup",
      keys: ["stake", "autoDuration", "takeProfit", "stopLoss", "autoResume", "resumeAfterMin"],
    },
    {
      title: "Risk controls",
      keys: ["martingale", "martingaleMaxStep", "winProbThreshold", "minModelWinRate", "useTrendFilter", "useConfluence"],
    },
    {
      title: "More settings",
      collapsed: true,
      keys: [
        "duration", "duration_unit", "minDuration", "maxDuration", "learnDuration",
        "martingaleMultiplier", "mlLookback", "lookaheadPeriods", "evalSamples",
        "trainEvery", "epochs", "learningRate", "l2", "relearnTicks", "signalMaxAge", "trendWeight",
        "showFlow", "showMarkers", "showPanel", "panelCorner",
        "showCandlePatterns", "showChartPatterns", "showSRZones", "showSMC", "sensitivity",
      ],
    },
  ],

  // ─────────────────────────────────────────────────────────────
  //  UTILITY HELPERS
  // ─────────────────────────────────────────────────────────────
  _u: {
    pct(n, d) { return d === 0 || !isFinite(n) ? 0 : (n / d) * 100; },
    clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); },
    sigmoid(z) { return 1 / (1 + Math.exp(-z)); },
    std(xs) {
      if (!xs.length) return 0;
      const m = xs.reduce((a, b) => a + b, 0) / xs.length;
      const v = xs.reduce((a, b) => a + (b - m) * (b - m), 0) / xs.length;
      return Math.sqrt(v);
    },
    lerpColor(a, b, t) {
      const pa = [parseInt(a.slice(1, 3), 16), parseInt(a.slice(3, 5), 16), parseInt(a.slice(5, 7), 16)];
      const pb = [parseInt(b.slice(1, 3), 16), parseInt(b.slice(3, 5), 16), parseInt(b.slice(5, 7), 16)];
      const r = Math.round(pa[0] + (pb[0] - pa[0]) * t);
      const g = Math.round(pa[1] + (pb[1] - pa[1]) * t);
      const bl = Math.round(pa[2] + (pb[2] - pa[2]) * t);
      return 'rgb(' + r + ',' + g + ',' + bl + ')';
    },
    pulse(ms) { return (Math.sin((Date.now() / ms) * Math.PI * 2) + 1) / 2; },

    // ── pattern helpers (NEXUS-style) ──
    avg(arr) { return arr.reduce((a, b) => a + b, 0) / arr.length; },
    max(arr) { return Math.max(...arr); },
    min(arr) { return Math.min(...arr); },
    stdDev(arr) {
      const m = this.avg(arr);
      return Math.sqrt(arr.reduce((s, v) => s + (v - m) ** 2, 0) / arr.length);
    },
    bodySize(c) { return Math.abs(c.close - c.open); },
    wickTop(c) { return c.high - Math.max(c.open, c.close); },
    wickBottom(c) { return Math.min(c.open, c.close) - c.low; },
    isBullish(c) { return c.close > c.open; },
    isBearish(c) { return c.close < c.open; },
    isDoji(c, threshold = 0.1) {
      const body = this.bodySize(c);
      const range = c.high - c.low;
      return range > 0 && body / range < threshold;
    },
    pivotHighs(data, n = 5) {
      const pivots = [];
      for (let i = n; i < data.length - n; i++) {
        const win = data.slice(i - n, i + n + 1);
        if (data[i].high === Math.max(...win.map((c) => c.high))) {
          pivots.push({ idx: i, price: data[i].high });
        }
      }
      return pivots;
    },
    pivotLows(data, n = 5) {
      const pivots = [];
      for (let i = n; i < data.length - n; i++) {
        const win = data.slice(i - n, i + n + 1);
        if (data[i].low === Math.min(...win.map((c) => c.low))) {
          pivots.push({ idx: i, price: data[i].low });
        }
      }
      return pivots;
    },
    slope(arr, n) {
      const pts = arr.slice(-n);
      const xs = pts.map((_, i) => i);
      const mx = this.avg(xs);
      const my = this.avg(pts);
      const num = xs.reduce((s, x, i) => s + (x - mx) * (pts[i] - my), 0);
      const den = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
      return den === 0 ? 0 : num / den;
    },
    similar(a, b, pct) {
      return Math.abs(a - b) / ((Math.abs(a) + Math.abs(b)) / 2 + 1e-10) < pct;
    },
  },

  // ─────────────────────────────────────────────────────────────
  //  EMA / RSI / MACD SERIES
  // ─────────────────────────────────────────────────────────────
  _series: {
    ema(values, period) {
      const out = new Array(values.length);
      if (!values.length) return out;
      const k = 2 / (period + 1);
      let e = values[0];
      out[0] = e;
      for (let i = 1; i < values.length; i++) { e = (values[i] - e) * k + e; out[i] = e; }
      return out;
    },
    rsi(closes, period) {
      const out = new Array(closes.length);
      out[0] = 50;
      let gain = 0, loss = 0;
      for (let i = 1; i < closes.length; i++) {
        const d = closes[i] - closes[i - 1];
        gain += Math.max(d, 0);
        loss += Math.max(-d, 0);
        if (i < period) { out[i] = 50; continue; }
        if (i === period) { gain /= period; loss /= period; }
        else { gain = ((period - 1) * gain + Math.max(d, 0)) / period; loss = ((period - 1) * loss + Math.max(-d, 0)) / period; }
        out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
      }
      return out;
    },
    macd(closes) {
      const e12 = this.ema(closes, 12);
      const e26 = this.ema(closes, 26);
      const line = closes.map((_, i) => e12[i] - e26[i]);
      const signal = this.ema(line, 9);
      return { line, signal };
    },
  },

  // ─────────────────────────────────────────────────────────────
  //  CANDLESTICK PATTERN DETECTOR (NEXUS-style)
  // ─────────────────────────────────────────────────────────────
  _candlePatterns: {
    detect(data, u) {
      const patterns = [];
      for (let i = 2; i < data.length; i++) {
        const c = data[i], p = data[i - 1], pp = data[i - 2];
        const atr = (c.high - c.low + p.high - p.low + pp.high - pp.low) / 3;

        if (u.isDoji(c)) {
          patterns.push({ idx: i, type: "Doji", bias: "neutral", strength: 1 });
        }
        if (u.wickBottom(c) > u.bodySize(c) * 2 && u.wickTop(c) < u.bodySize(c) * 0.5 && u.bodySize(c) < atr * 0.6) {
          patterns.push({ idx: i, type: "Hammer", bias: "bullish", strength: 2 });
        }
        if (u.wickTop(c) > u.bodySize(c) * 2 && u.wickBottom(c) < u.bodySize(c) * 0.5 && u.bodySize(c) < atr * 0.6) {
          patterns.push({ idx: i, type: "Shooting Star", bias: "bearish", strength: 2 });
        }
        const totalRange = c.high - c.low;
        if (u.wickBottom(c) > totalRange * 0.6 && u.bodySize(c) < totalRange * 0.25) {
          patterns.push({ idx: i, type: "Bullish Pin Bar", bias: "bullish", strength: 3 });
        }
        if (u.wickTop(c) > totalRange * 0.6 && u.bodySize(c) < totalRange * 0.25) {
          patterns.push({ idx: i, type: "Bearish Pin Bar", bias: "bearish", strength: 3 });
        }
        if (u.isBearish(p) && u.isBullish(c) && c.open < p.close && c.close > p.open && u.bodySize(c) > u.bodySize(p)) {
          patterns.push({ idx: i, type: "Bullish Engulfing", bias: "bullish", strength: 3 });
        }
        if (u.isBullish(p) && u.isBearish(c) && c.open > p.close && c.close < p.open && u.bodySize(c) > u.bodySize(p)) {
          patterns.push({ idx: i, type: "Bearish Engulfing", bias: "bearish", strength: 3 });
        }
        if (u.isBearish(pp) && u.bodySize(pp) > atr * 0.5 && u.bodySize(p) < atr * 0.3 && u.isBullish(c) && c.close > pp.open + (pp.close - pp.open) * 0.5) {
          patterns.push({ idx: i, type: "Morning Star", bias: "bullish", strength: 4 });
        }
        if (u.isBullish(pp) && u.bodySize(pp) > atr * 0.5 && u.bodySize(p) < atr * 0.3 && u.isBearish(c) && c.close < pp.open + (pp.close - pp.open) * 0.5) {
          patterns.push({ idx: i, type: "Evening Star", bias: "bearish", strength: 4 });
        }
        if (u.isBearish(p) && u.isBullish(c) && c.open > p.close && c.close < p.open && u.bodySize(c) < u.bodySize(p) * 0.5) {
          patterns.push({ idx: i, type: "Bullish Harami", bias: "bullish", strength: 2 });
        }
        if (u.isBullish(p) && u.isBearish(c) && c.open < p.close && c.close > p.open && u.bodySize(c) < u.bodySize(p) * 0.5) {
          patterns.push({ idx: i, type: "Bearish Harami", bias: "bearish", strength: 2 });
        }
        if (u.isBullish(pp) && u.isBullish(p) && u.isBullish(c) && p.open > pp.open && c.open > p.open && u.bodySize(pp) > atr * 0.4 && u.bodySize(p) > atr * 0.4 && u.bodySize(c) > atr * 0.4) {
          patterns.push({ idx: i, type: "Three White Soldiers", bias: "bullish", strength: 4 });
        }
        if (u.isBearish(pp) && u.isBearish(p) && u.isBearish(c) && p.open < pp.open && c.open < p.open && u.bodySize(pp) > atr * 0.4 && u.bodySize(p) > atr * 0.4 && u.bodySize(c) > atr * 0.4) {
          patterns.push({ idx: i, type: "Three Black Crows", bias: "bearish", strength: 4 });
        }

        // ── SPINNING TOP (indecision) ──
        const rng = c.high - c.low;
        if (rng > 0 && u.bodySize(c) < rng * 0.3 && u.wickTop(c) > u.bodySize(c) && u.wickBottom(c) > u.bodySize(c)) {
          patterns.push({ idx: i, type: "Spinning Top", bias: "neutral", strength: 1 });
        }

        // ── MARUBOZU (strong body, no wicks) ──
        if (rng > 0 && u.bodySize(c) > rng * 0.6 && u.wickTop(c) < rng * 0.05 && u.wickBottom(c) < rng * 0.05) {
          patterns.push({ idx: i, type: u.isBullish(c) ? "Bullish Marubozu" : "Bearish Marubozu", bias: u.isBullish(c) ? "bullish" : "bearish", strength: 3 });
        }

        // ── DRAGONFLY / GRAVESTONE DOJI ──
        if (u.isDoji(c) && rng > 0) {
          if (u.wickBottom(c) > rng * 0.6 && u.wickTop(c) < rng * 0.1) {
            patterns.push({ idx: i, type: "Dragonfly Doji", bias: "bullish", strength: 2 });
          }
          if (u.wickTop(c) > rng * 0.6 && u.wickBottom(c) < rng * 0.1) {
            patterns.push({ idx: i, type: "Gravestone Doji", bias: "bearish", strength: 2 });
          }
        }

        // ── TWEEZER TOP / BOTTOM ──
        if (u.similar(c.high, p.high, 0.001) && u.isBearish(c) && u.isBullish(p) && c.close < p.open) {
          patterns.push({ idx: i, type: "Tweezer Top", bias: "bearish", strength: 3 });
        }
        if (u.similar(c.low, p.low, 0.001) && u.isBullish(c) && u.isBearish(p) && c.close > p.open) {
          patterns.push({ idx: i, type: "Tweezer Bottom", bias: "bullish", strength: 3 });
        }

        // ── INSIDE BAR (compression) ──
        if (p.high >= c.high && p.low <= c.low) {
          patterns.push({ idx: i, type: "Inside Bar", bias: "neutral", strength: 1 });
        }

        // ── BELT HOLD (kick-off candle) ──
        if (u.isBullish(c) && u.bodySize(c) > atr * 0.5 && Math.abs(c.open - c.low) < u.bodySize(c) * 0.1) {
          patterns.push({ idx: i, type: "Bullish Belt Hold", bias: "bullish", strength: 3 });
        }
        if (u.isBearish(c) && u.bodySize(c) > atr * 0.5 && Math.abs(c.high - c.open) < u.bodySize(c) * 0.1) {
          patterns.push({ idx: i, type: "Bearish Belt Hold", bias: "bearish", strength: 3 });
        }
      }
      return patterns;
    },
  },

  // ─────────────────────────────────────────────────────────────
  //  CHART PATTERN DETECTOR (NEXUS-style)
  // ─────────────────────────────────────────────────────────────
  _chartPatterns: {
    detect(data, params, u) {
      const patterns = [];
      const n = params.sensitivity * 3 + 2;
      const highs = u.pivotHighs(data, n);
      const lows = u.pivotLows(data, n);
      const sim = 0.03 * params.sensitivity;

      for (let i = 0; i + 2 < highs.length; i++) {
        const L = highs[i], H = highs[i + 1], R = highs[i + 2];
        if (H.price > L.price * 1.02 && H.price > R.price * 1.02 && u.similar(L.price, R.price, sim * 2) && H.idx > L.idx && R.idx > H.idx) {
          const neckL = lows.find((lw) => lw.idx > L.idx && lw.idx < H.idx);
          const neckR = lows.find((lw) => lw.idx > H.idx && lw.idx < R.idx);
          if (neckL && neckR) {
            const neckline = (neckL.price + neckR.price) / 2;
            patterns.push({ type: "Head & Shoulders", bias: "bearish", strength: 5, points: [L, H, R], neckline, target: neckline - (H.price - neckline), startIdx: L.idx, endIdx: R.idx });
          }
        }
      }
      for (let i = 0; i + 2 < lows.length; i++) {
        const L = lows[i], H = lows[i + 1], R = lows[i + 2];
        if (H.price < L.price * 0.98 && H.price < R.price * 0.98 && u.similar(L.price, R.price, sim * 2) && H.idx > L.idx && R.idx > H.idx) {
          const neckL = highs.find((hw) => hw.idx > L.idx && hw.idx < H.idx);
          const neckR = highs.find((hw) => hw.idx > H.idx && hw.idx < R.idx);
          if (neckL && neckR) {
            const neckline = (neckL.price + neckR.price) / 2;
            patterns.push({ type: "Inv. Head & Shoulders", bias: "bullish", strength: 5, points: [L, H, R], neckline, target: neckline + (neckline - H.price), startIdx: L.idx, endIdx: R.idx });
          }
        }
      }
      for (let i = 0; i + 1 < highs.length; i++) {
        const A = highs[i], B = highs[i + 1];
        if (u.similar(A.price, B.price, sim) && B.idx - A.idx > 5) {
          const valley = lows.find((lw) => lw.idx > A.idx && lw.idx < B.idx);
          if (valley) {
            patterns.push({ type: "Double Top", bias: "bearish", strength: 4, points: [A, B], neckline: valley.price, target: valley.price - (A.price - valley.price), startIdx: A.idx, endIdx: B.idx });
          }
        }
      }
      for (let i = 0; i + 1 < lows.length; i++) {
        const A = lows[i], B = lows[i + 1];
        if (u.similar(A.price, B.price, sim) && B.idx - A.idx > 5) {
          const peak = highs.find((hw) => hw.idx > A.idx && hw.idx < B.idx);
          if (peak) {
            patterns.push({ type: "Double Bottom", bias: "bullish", strength: 4, points: [A, B], neckline: peak.price, target: peak.price + (peak.price - A.price), startIdx: A.idx, endIdx: B.idx });
          }
        }
      }
      for (let i = 0; i + 2 < lows.length; i++) {
        const L1 = lows[i], L2 = lows[i + 1], L3 = lows[i + 2];
        if (L2.price > L1.price && L3.price > L2.price) {
          const inRange = highs.filter((h) => h.idx >= L1.idx && h.idx <= L3.idx);
          if (inRange.length >= 2) {
            const resLevel = u.avg(inRange.map((h) => h.price));
            if (inRange.every((h) => u.similar(h.price, resLevel, sim * 2))) {
              patterns.push({ type: "Ascending Triangle", bias: "bullish", strength: 4, resistance: resLevel, target: resLevel + (resLevel - L1.price), startIdx: L1.idx, endIdx: L3.idx });
            }
          }
        }
      }
      for (let i = 0; i + 2 < highs.length; i++) {
        const H1 = highs[i], H2 = highs[i + 1], H3 = highs[i + 2];
        if (H2.price < H1.price && H3.price < H2.price) {
          const inRange = lows.filter((l) => l.idx >= H1.idx && l.idx <= H3.idx);
          if (inRange.length >= 2) {
            const supLevel = u.avg(inRange.map((l) => l.price));
            if (inRange.every((l) => u.similar(l.price, supLevel, sim * 2))) {
              patterns.push({ type: "Descending Triangle", bias: "bearish", strength: 4, support: supLevel, target: supLevel - (H1.price - supLevel), startIdx: H1.idx, endIdx: H3.idx });
            }
          }
        }
      }
      for (let i = 0; i + 1 < highs.length && i + 1 < lows.length; i++) {
        const H1 = highs[i], H2 = highs[i + 1];
        const L1 = lows[i], L2 = lows[i + 1];
        if (H2.price < H1.price && L2.price > L1.price && H1.idx < H2.idx && L1.idx < L2.idx) {
          patterns.push({ type: "Symmetrical Triangle", bias: "neutral", strength: 3, upperSlope: (H2.price - H1.price) / (H2.idx - H1.idx), lowerSlope: (L2.price - L1.price) / (L2.idx - L1.idx), startIdx: Math.min(H1.idx, L1.idx), endIdx: Math.max(H2.idx, L2.idx) });
        }
      }
      if (lows.length >= 3) {
        for (let i = 0; i + 2 < lows.length; i++) {
          const rim1 = highs[i] || null;
          const bottom = lows[i + 1];
          const rim2 = lows[i + 2];
          if (rim1 && bottom && rim2 && rim1.idx < bottom.idx && bottom.idx < rim2.idx && bottom.price < rim1.price * 0.95 && u.similar(rim1.price, rim2.price * 0.98, sim * 3)) {
            patterns.push({ type: "Cup & Handle", bias: "bullish", strength: 4, startIdx: rim1.idx, endIdx: rim2.idx, target: rim1.price + (rim1.price - bottom.price) });
          }
        }
      }
      for (let i = 0; i + 1 < highs.length && i + 1 < lows.length; i++) {
        const H1 = highs[i], H2 = highs[i + 1];
        const L1 = lows[i], L2 = lows[i + 1];
        if (H2.price > H1.price && L2.price > L1.price && (L2.price - L1.price) / (L2.idx - L1.idx) > (H2.price - H1.price) / (H2.idx - H1.idx + 0.01)) {
          patterns.push({ type: "Rising Wedge", bias: "bearish", strength: 3, startIdx: Math.min(H1.idx, L1.idx), endIdx: Math.max(H2.idx, L2.idx) });
        }
      }
      for (let i = 0; i + 1 < highs.length && i + 1 < lows.length; i++) {
        const H1 = highs[i], H2 = highs[i + 1];
        const L1 = lows[i], L2 = lows[i + 1];
        if (H2.price < H1.price && L2.price < L1.price && Math.abs((H2.price - H1.price) / (H2.idx - H1.idx)) < Math.abs((L2.price - L1.price) / (L2.idx - L1.idx + 0.01))) {
          patterns.push({ type: "Falling Wedge", bias: "bullish", strength: 3, startIdx: Math.min(H1.idx, L1.idx), endIdx: Math.max(H2.idx, L2.idx) });
        }
      }

      // ── TRIPLE TOP / BOTTOM ──
      for (let i = 0; i + 2 < highs.length; i++) {
        const A = highs[i], B = highs[i + 1], C = highs[i + 2];
        if (u.similar(A.price, B.price, sim) && u.similar(B.price, C.price, sim) && A.idx < B.idx && B.idx < C.idx) {
          const valley = lows.find((lw) => lw.idx > A.idx && lw.idx < C.idx);
          if (valley) {
            patterns.push({ type: "Triple Top", bias: "bearish", strength: 5, points: [A, B, C], neckline: valley.price, target: valley.price - (A.price - valley.price) * 1.5, startIdx: A.idx, endIdx: C.idx });
          }
        }
      }
      for (let i = 0; i + 2 < lows.length; i++) {
        const A = lows[i], B = lows[i + 1], C = lows[i + 2];
        if (u.similar(A.price, B.price, sim) && u.similar(B.price, C.price, sim) && A.idx < B.idx && B.idx < C.idx) {
          const peak = highs.find((hw) => hw.idx > A.idx && hw.idx < C.idx);
          if (peak) {
            patterns.push({ type: "Triple Bottom", bias: "bullish", strength: 5, points: [A, B, C], neckline: peak.price, target: peak.price + (peak.price - A.price) * 1.5, startIdx: A.idx, endIdx: C.idx });
          }
        }
      }

      // ── RECTANGLE (horizontal range) ──
      for (let i = 0; i + 3 < highs.length && i + 3 < lows.length; i++) {
        const H1 = highs[i], H2 = highs[i + 1];
        const L1 = lows[i], L2 = lows[i + 1];
        if (u.similar(H1.price, H2.price, sim) && u.similar(L1.price, L2.price, sim) && H1.idx < H2.idx && L1.idx < L2.idx) {
          patterns.push({ type: "Rectangle", bias: "neutral", strength: 3, resistance: H1.price, support: L1.price, startIdx: Math.min(H1.idx, L1.idx), endIdx: Math.max(H2.idx, L2.idx) });
        }
      }

      // ── BULLISH FLAG / PENNANT (continuation after a strong up-pole) ──
      for (let i = 10; i < data.length - 4; i++) {
        const pole = data[i - 10], top = data[i];
        const polePct = (top.close - pole.close) / pole.close;
        if (polePct < 0.01) continue;
        const flag = data.slice(i + 1, i + 4);
        if (flag.length < 3) continue;
        const fh = Math.max(...flag.map((c) => c.high));
        const fl = Math.min(...flag.map((c) => c.low));
        const poleRange = top.high - pole.low;
        if (poleRange <= 0) continue;
        const retrace = (top.high - fl) / poleRange;
        if (retrace > 0.5 || retrace < 0.05) continue;
        if ((fh - fl) < poleRange * 0.5 && fl > pole.close) {
          patterns.push({ type: "Bullish Flag", bias: "bullish", strength: 3, startIdx: i - 10, endIdx: i + 3, target: top.high + poleRange });
        }
      }

      // ── BEARISH FLAG / PENNANT (continuation after a strong down-pole) ──
      for (let i = 10; i < data.length - 4; i++) {
        const pole = data[i - 10], bottom = data[i];
        const polePct = (bottom.close - pole.close) / pole.close;
        if (polePct > -0.01) continue;
        const flag = data.slice(i + 1, i + 4);
        if (flag.length < 3) continue;
        const fh = Math.max(...flag.map((c) => c.high));
        const fl = Math.min(...flag.map((c) => c.low));
        const poleRange = pole.high - bottom.low;
        if (poleRange <= 0) continue;
        const retrace = (fh - bottom.low) / poleRange;
        if (retrace > 0.5 || retrace < 0.05) continue;
        if ((fh - fl) < poleRange * 0.5 && fh < pole.close) {
          patterns.push({ type: "Bearish Flag", bias: "bearish", strength: 3, startIdx: i - 10, endIdx: i + 3, target: bottom.low - poleRange });
        }
      }

      return patterns;
    },
  },

  // ─────────────────────────────────────────────────────────────
  //  SUPPORT / RESISTANCE ZONE DETECTOR (NEXUS-style)
  // ─────────────────────────────────────────────────────────────
  _srZones: {
    detect(data, params, u) {
      const zones = [];
      const n = params.sensitivity * 2 + 3;
      const highs = u.pivotHighs(data, n);
      const lows = u.pivotLows(data, n);
      const merge = 0.015 * params.sensitivity;

      const addZone = (price, type) => {
        const existing = zones.find((z) => z.type === type && u.similar(z.price, price, merge));
        if (existing) {
          existing.strength++;
          existing.price = (existing.price + price) / 2;
        } else {
          zones.push({ price, type, strength: 1 });
        }
      };

      highs.forEach((h) => addZone(h.price, "resistance"));
      lows.forEach((l) => addZone(l.price, "support"));

      return zones.sort((a, b) => b.strength - a.strength).slice(0, 10);
    },
  },

  // ─────────────────────────────────────────────────────────────
  //  SMART MONEY CONCEPTS (SMC) DETECTOR (NEXUS-style)
  // ─────────────────────────────────────────────────────────────
  _smc: {
    detect(data, u) {
      const concepts = [];

      for (let i = 3; i < data.length; i++) {
        const range = data.slice(i, Math.min(i + 5, data.length));
        const drop = range[0].close - range[range.length - 1].close;
        const atr = data[i].high - data[i].low;
        if (drop > atr * 2 && u.isBullish(data[i - 1])) {
          concepts.push({ type: "Bearish OB", idx: i - 1, high: data[i - 1].high, low: data[i - 1].low, bias: "bearish" });
        }
        const rise = range[range.length - 1].close - range[0].close;
        if (rise > atr * 2 && u.isBearish(data[i - 1])) {
          concepts.push({ type: "Bullish OB", idx: i - 1, high: data[i - 1].high, low: data[i - 1].low, bias: "bullish" });
        }
      }

      for (let i = 1; i < data.length - 1; i++) {
        const prev = data[i - 1], curr = data[i], next = data[i + 1];
        if (next.low > prev.high) {
          concepts.push({ type: "Bullish FVG", idx: i, top: next.low, bottom: prev.high, bias: "bullish" });
        }
        if (next.high < prev.low) {
          concepts.push({ type: "Bearish FVG", idx: i, top: prev.low, bottom: next.high, bias: "bearish" });
        }
      }

      return concepts.slice(-20);
    },
  },

  // ─────────────────────────────────────────────────────────────
  //  PATTERN CONFLUENCE ("wisdom" read)
  //  Scores every chart/candle/SMC/S-R signal that touches the
  //  most recent candles and returns a net bias in [-1, 1]. The
  //  bot nudges its entry probability by this bias so it only
  //  leans into setups the detected patterns agree with.
  // ─────────────────────────────────────────────────────────────
  _recentPatternRead: function (data, candlePatterns, chartPatterns, srZones, smcConcepts, u) {
    const last = data.length - 1;
    const lookback = Math.min(10, last);
    let score = 0;
    const signals = [];
    const push = (label, s) => { score += s; signals.push(label); };

    candlePatterns.forEach((cp) => {
      if (cp.idx >= last - lookback) {
        push(cp.type, cp.bias === "bullish" ? cp.strength : cp.bias === "bearish" ? -cp.strength : 0);
      }
    });
    chartPatterns.forEach((pat) => {
      const end = pat.endIdx || pat.startIdx;
      if (pat.startIdx <= last && end >= last - lookback) {
        push(pat.type, pat.bias === "bullish" ? pat.strength : pat.bias === "bearish" ? -pat.strength : 0);
      }
    });
    smcConcepts.forEach((smc) => {
      if (smc.idx >= last - lookback) {
        push(smc.type, smc.bias === "bullish" ? 2 : smc.bias === "bearish" ? -2 : 0);
      }
    });

    // price sitting right on a strong zone matters too
    const close = data[last].close;
    srZones.forEach((z) => {
      if (Math.abs(z.price - close) / close < 0.0012) {
        const s = z.type === "support" ? 2 : -2;
        push((z.type === "support" ? "At support" : "At resistance") + "(" + z.strength + ")", s * (0.5 + z.strength * 0.25));
      }
    });

    return {
      score: u.clamp(score / 6, -1, 1),
      raw: score,
      signals: [...new Set(signals)].slice(0, 4),
    };
  },

  // ─────────────────────────────────────────────────────────────
  //  MARKET STRUCTURE READ — what the drawn S/R zones, order blocks
  //  and FVGs mean for the candle that just printed.
  //  Returns the nearest zones around price plus an explicit plan:
  //    at_support    → lean Rise (bounce expected)
  //    at_resistance → lean Fall (rejection expected)
  //    breakout_up   → a close above resistance: follow it up
  //    breakdown     → a close below support: follow it down
  //    mid           → no zone in play
  // ─────────────────────────────────────────────────────────────
  _structureRead: function (data, srZones, smcConcepts, u) {
    const N = data.length;
    if (!N) return null;
    const last = data[N - 1];
    const close = last.close;

    // adaptive touch band: half an average candle range, floored at 0.12%
    let avgRange = 0;
    for (let i = Math.max(0, N - 5); i < N; i++) avgRange += data[i].high - data[i].low;
    avgRange /= Math.min(5, N);
    const band = Math.max(close * 0.0012, avgRange * 0.5);

    // nearest relevant support / resistance: the closest zone to price on
    // each side, still visible a little beyond a fresh break (so zones the
    // price JUST moved through remain available for breakout/breakdown reads)
    let sup = null, res = null;
    (srZones || []).forEach((z) => {
      const dist = close - z.price; // + zone below price, − zone above
      const rel = Math.abs(dist);
      if (z.type === "support") {
        if (dist <= band && dist >= -band * 1.8 && (!sup || rel < Math.abs(close - sup.price))) {
          sup = { price: z.price, strength: z.strength, dist };
        }
      } else {
        const d = z.price - close; // + zone above price
        if (d <= band && d >= -band * 1.8 && (!res || rel < Math.abs(res.price - close))) {
          res = { price: z.price, strength: z.strength, dist: d };
        }
      }
    });

    // classify position vs structure
    let position = 'mid', zoneBias = 0;
    if (sup && close < sup.price - band * 0.2 && close > sup.price - band * 1.6) {
      // closed below a support but not far: breakdown in progress
      position = 'breakdown';
      zoneBias = -(0.8 + sup.strength * 0.35);
    } else if (res && close > res.price + band * 0.2 && close < res.price + band * 1.6) {
      position = 'breakout_up';
      zoneBias = 0.8 + res.strength * 0.35;
    } else if (sup && Math.abs(sup.dist) <= band) {
      position = 'at_support';
      // bounce lean scales with zone strength and how deep into the band we are
      zoneBias = (sup.dist >= 0 ? 1 : 0.4) * (0.7 + sup.strength * 0.3);
    } else if (res && Math.abs(res.dist) <= band) {
      position = 'at_resistance';
      zoneBias = -(res.dist >= 0 ? 1 : 0.4) * (0.7 + res.strength * 0.3);
    }

    // momentum check for breakouts: only follow when the closing candle agrees
    const bodyDir = Math.sign(last.close - last.open);
    const range = last.high - last.low || 1e-9;
    const conviction = Math.abs(last.close - last.open) / range; // 0..1
    if ((position === 'breakout_up' && bodyDir < 0) || (position === 'breakdown' && bodyDir > 0)) {
      // candle closed back inside / against the break — treat as failed break
      position = position === 'breakout_up' ? 'at_resistance' : 'at_support';
      zoneBias = position === 'at_resistance' ? -(0.6 + (res ? res.strength : 1) * 0.3) : (0.6 + (sup ? sup.strength : 1) * 0.3);
    }
    if (position === 'breakout_up' || position === 'breakdown') {
      zoneBias *= (0.5 + conviction * 0.8); // weak-body breaks count less
    }

    // smart money: is price retesting a recent order block or sitting in an FVG?
    let obBias = 0, fvgBias = 0;
    const notes = [];
    (smcConcepts || []).slice(-12).forEach((c) => {
      const inZone = close <= c.high + band * 0.3 && close >= c.low - band * 0.3;
      if (c.type.includes("OB") && inZone) {
        obBias += c.bias === "bullish" ? 1 : -1;
        notes.push(c.type + " retest");
      }
      if (c.type.includes("FVG")) {
        // price trading back into an unfilled gap leans toward filling it
        if (close <= c.top && close >= c.bottom) {
          fvgBias += c.bias === "bullish" ? 1 : -1;
          notes.push(c.type + " fill");
        }
      }
    });
    obBias = u.clamp(obBias, -2, 2);
    fvgBias = u.clamp(fvgBias, -2, 2);

    return {
      position,
      zoneBias,
      obBias,
      fvgBias,
      support: sup,
      resistance: res,
      band,
      notes: notes.slice(0, 3),
    };
  },

  // ─────────────────────────────────────────────────────────────
  //  CANDLE PLAYBOOK — explicit instructions for every pattern type
  //  the bot draws. Reversal candles only fire with context (they must
  //  appear after a move in the opposite direction), continuation
  //  candles need the trend behind them, and indecision candles put
  //  entries ON HOLD until something decisive prints.
  // ─────────────────────────────────────────────────────────────
  _candlePlaybook: function (data, candlePatterns, chartPatterns, structure, u) {
    const N = data.length;
    const out = { action: 'NONE', bias: 0, holdEntries: false, reasons: [], anchorIdx: null };
    if (N < 5) return out;

    // Only the last CLOSED candle (N-2) and the forming candle (N-1) may act:
    // anything older already had its move — trading it is chasing.
    // Forming-candle patterns get a 0.7 discount (they can still repaint).
    const recW = (idx) => (idx >= N - 1 ? 0.7 : 1);
    let anchorIdx = null;
    const fresh = (candlePatterns || []).filter((p) => p.idx >= N - 2)
      .sort((a, b) => b.idx - a.idx || b.strength - a.strength);
    const freshCharts = (chartPatterns || []).filter((p) => (p.endIdx || p.startIdx) >= N - 2);

    // was there a move to reverse? (for reversal patterns)
    const swingMove = (idx, lookback) => {
      const a = data[Math.max(0, idx - lookback)].close, b = data[idx].close;
      return b - a;
    };
    // extended move guard: don't chase continuations that already ran far
    const runUp = swingMove(N - 1, 4) / (data[N - 1].close * 0.01); // % of price

    let score = 0;
    const reasons = [];
    const addScore = (w, p) => {
      score += w;
      if (anchorIdx == null || p.idx > anchorIdx) anchorIdx = p.idx;
    };

    fresh.forEach((p) => {
      const rw = recW(p.idx);
      const afterDown = swingMove(p.idx, 3) < 0;
      const afterUp = swingMove(p.idx, 3) > 0;
      switch (p.type) {
        // ── bullish reversals ──
        case 'Hammer': case 'Bullish Pin Bar': case 'Dragonfly Doji':
        case 'Tweezer Bottom': case 'Bullish Engulfing': case 'Morning Star':
        case 'Bullish Harami': case 'Bullish Belt Hold':
          if (afterDown) {
            let w = p.strength * rw;
            // printed AT support or on a bullish OB → textbook bounce entry
            if (structure && structure.position === 'at_support') { w *= 1.6; reasons.push(p.type + '@support'); }
            else reasons.push(p.type);
            addScore(w, p);
          }
          break;
        // ── bearish reversals ──
        case 'Shooting Star': case 'Bearish Pin Bar': case 'Gravestone Doji':
        case 'Tweezer Top': case 'Bearish Engulfing': case 'Evening Star':
        case 'Bearish Harami': case 'Bearish Belt Hold':
          if (afterUp) {
            let w = p.strength * rw;
            if (structure && structure.position === 'at_resistance') { w *= 1.6; reasons.push(p.type + '@resistance'); }
            else reasons.push(p.type);
            addScore(-w, p);
          }
          break;
        // ── continuation ──
        case 'Three White Soldiers': case 'Bullish Marubozu':
          // chase only while the run isn't exhausted
          if (runUp < 1.2) { addScore(p.strength * rw, p); reasons.push(p.type); }
          else reasons.push(p.type + ' extended');
          break;
        case 'Three Black Crows': case 'Bearish Marubozu':
          if (runUp > -1.2) { addScore(-p.strength * rw, p); reasons.push(p.type); }
          else reasons.push(p.type + ' extended');
          break;
        // ── indecision: stand aside until a real signal prints ──
        case 'Doji': case 'Spinning Top': case 'Inside Bar':
          out.holdEntries = true;
          reasons.push(p.type + ' — wait');
          break;
      }
    });

    freshCharts.forEach((p) => {
      if (p.bias === 'bullish') { score += p.strength * 0.8; reasons.push(p.type); }
      else if (p.bias === 'bearish') { score -= p.strength * 0.8; reasons.push(p.type); }
    });

    out.bias = u.clamp(score / 5, -1, 1);
    out.reasons = [...new Set(reasons)].slice(0, 4);
    out.anchorIdx = anchorIdx;
    if (score >= 1.5) out.action = 'RISE';
    else if (score <= -1.5) out.action = 'FALL';
    return out;
  },


  // ─────────────────────────────────────────────────────────────
  //  FEATURE EXTRACTION — 13 pattern/momentum features per candle
  // ─────────────────────────────────────────────────────────────
  _feat: {
    build(i, s) {
      const c = s.closes[i];
      if (i < 24 || !isFinite(c)) return null;
      const o = s.opens[i], h = s.highs[i], l = s.lows[i];
      const range = h - l;
      const body = range > 0 ? (c - o) / range : 0;
      const upperWick = range > 0 ? (h - Math.max(o, c)) / range : 0;
      const lowerWick = range > 0 ? (Math.min(o, c) - l) / range : 0;

      const hi5 = Math.max(s.highs[i - 4], s.highs[i - 3], s.highs[i - 2], s.highs[i - 1], s.highs[i]);
      const lo5 = Math.min(s.lows[i - 4], s.lows[i - 3], s.lows[i - 2], s.lows[i - 1], s.lows[i]);
      const rangePos = (c - lo5) / (hi5 - lo5 + 1e-12);

      let vol = 0;
      if (i >= 5) {
        const rs = [];
        for (let j = i - 4; j <= i; j++) rs.push(s.closes[j] / s.closes[j - 1] - 1);
        vol = this._std(rs);
      }

      // bullish / bearish engulfing pattern feature
      let pat = 0;
      if (i >= 1) {
        const pc = s.closes[i - 1], po = s.opens[i - 1];
        if (c > o && o <= pc && c >= po) pat = 1;
        else if (c < o && o >= pc && c <= po) pat = -1;
      }

      return [
        this._lret(c, s.closes[i - 1]),       // ret1  (log return %)
        this._lret(c, s.closes[i - 3]),       // ret3
        this._lret(c, s.closes[i - 5]),       // ret5
        this._lret(c, s.closes[i - 24]),      // ret24
        this._lret(s.ema9[i], s.ema9[i - 1]), // emaSlope
        ((s.macd.line[i] - s.macd.signal[i]) / c) * 100, // macdHist
        s.rsi[i] - 50,                       // rsiDev
        body,
        upperWick,
        lowerWick,
        rangePos,
        vol * 100,                           // vol (%)
        pat,
      ];
    },
    // normalize with stored mean/std
    normalize(x, st) {
      const out = new Array(x.length);
      for (let j = 0; j < x.length; j++) {
        const m = st.means[j], sd = st.stds[j];
        out[j] = sd > 1e-9 ? (x[j] - m) / sd : 0;
      }
      return out;
    },
    _pct(n, d) { return d === 0 || !isFinite(n) ? 0 : (n / d) * 100; },
    // log return in % — symmetric, scale-free, and centred on 0 (unlike a
    // price ratio ×100 which sits at ~100 and turns microscopic moves into
    // huge normalized z-scores after standardization)
    _lret(n, d) { return d > 0 && isFinite(n) && isFinite(d) ? Math.log(n / d) * 100 : 0; },
    _std(xs) {
      if (!xs.length) return 0;
      const m = xs.reduce((a, b) => a + b, 0) / xs.length;
      const v = xs.reduce((a, b) => a + (b - m) * (b - m), 0) / xs.length;
      return Math.sqrt(v);
    },
  },

  // ─────────────────────────────────────────────────────────────
  //  ONLINE LOGISTIC-REGRESSION LEARNER
  // ─────────────────────────────────────────────────────────────
  _learner: {
    // keep logits bounded so probabilities never saturate at 0%/100%
    ZCLIP: 6,
    WMAX: 8, // max ||w|| — warm-started SGD can drift to extremes otherwise
    _clipZ(z) { return Math.max(-this.ZCLIP, Math.min(this.ZCLIP, z)); },
    _capNorm(w) {
      let s = 0;
      for (let j = 0; j < w.length; j++) s += w[j] * w[j];
      const n = Math.sqrt(s);
      if (n > this.WMAX) { const f = this.WMAX / n; for (let j = 0; j < w.length; j++) w[j] *= f; }
    },
    // Train on samples [{x, y}] with y in {0,1}.
    // REFIT-FROM-SCRATCH: every retrain starts weights at zero and runs a
    // bounded number of SGD epochs over the current window. Warm-starting
    // sounded nice but lets weights accumulate forever as the window slides
    // (thousands of implicit epochs), driving logits into saturation where
    // predictions pin at 0%/100% and stop responding to new information.
    // A bounded periodic refit keeps probabilities live and honest.
    train(samples, params) {
      const lr = parseFloat(params.learningRate) || 0.05;
      const l2 = parseFloat(params.l2) || 0.01;
      const epochs = Math.max(1, parseInt(params.epochs) || 4);
      const nFeat = samples[0].x.length;
      const w = new Array(nFeat).fill(0);
      let b = 0;

      for (let e = 0; e < epochs; e++) {
        // light shuffle (Fisher-Yates) for stable SGD
        for (let i = samples.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const t = samples[i]; samples[i] = samples[j]; samples[j] = t;
        }
        for (let n = 0; n < samples.length; n++) {
          const smp = samples[n];
          let z = b;
          for (let j = 0; j < nFeat; j++) z += w[j] * smp.x[j];
          const p = 1 / (1 + Math.exp(-this._clipZ(z)));
          const err = p - smp.y;
          for (let j = 0; j < nFeat; j++) w[j] -= lr * (err * smp.x[j] + l2 * w[j]);
          b -= lr * err;
        }
        this._capNorm(w);
        if (!isFinite(b)) b = 0;
      }
      return { w, b };
    },
    predict(w, b, x) {
      if (!w) return 0.5;
      let z = b;
      for (let j = 0; j < x.length; j++) z += w[j] * x[j];
      return 1 / (1 + Math.exp(-this._clipZ(z)));
    },
  },

  // ─────────────────────────────────────────────────────────────
  //  CALCULATE  (runs on all ticks/candles)
  //  Builds features, re-trains the model every `trainEvery` ticks,
  //  measures the out-of-sample win rate, and stores the prediction
  //  series + entry read in _computed for getSignalAt() and draw().
  // ─────────────────────────────────────────────────────────────
  calculate: function (data, params) {
    if (!data || data.length < 30) return data.map(() => null);
    if (!this._computed) this._computed = {};

    const closes = data.map(c => c.close);
    const opens = data.map(c => c.open);
    const highs = data.map(c => c.high);
    const lows = data.map(c => c.low);

    const ema9 = this._series.ema(closes, 9);
    const ema21 = this._series.ema(closes, 21);
    const macd = this._series.macd(closes);
    const rsi = this._series.rsi(closes, 14);

    const s = { closes, opens, highs, lows, ema9, macd, rsi };
    const N = data.length;
    const warmup = 30;
    const lookahead = Math.max(1, parseInt(params.lookaheadPeriods) || 5);

    // Collect training samples (past candles whose forward outcome is known)
    const trainable = [];
    for (let i = warmup; i <= N - 1 - lookahead; i++) {
      const fx = this._feat.build(i, s);
      if (!fx) continue;
      const diff = closes[i + lookahead] - closes[i];
      if (Math.abs(diff) < 1e-12) continue; // skip flat outcomes
      trainable.push({ i, x: fx, y: diff > 0 ? 1 : 0 });
    }

    const evalCount0 = Math.max(1, parseInt(params.evalSamples) || 16);
    // respect mlLookback: train only on the most recent `mlLookback` samples
    const lookback = Math.max(60, parseInt(params.mlLookback) || 120);
    const windowed = trainable.slice(-lookback);
    // EMBARGO: leave a full lookahead gap between the last training sample
    // and the first eval sample. Without it, neighbouring samples share
    // their forward windows (the label horizon), the "out-of-sample" win
    // rate reads ~80-90% on a coin flip, and the entry gate never protects.
    let evalCount = evalCount0;
    let trainSet = windowed.slice(0, windowed.length - evalCount - lookahead);
    let evalSet = windowed.slice(windowed.length - evalCount);
    while (trainSet.length < 30 && evalCount > 6 && windowed.length - evalCount - lookahead >= 20) {
      evalCount -= 3; // shrink the eval set before giving up on an honest split
      trainSet = windowed.slice(0, windowed.length - evalCount - lookahead);
      evalSet = windowed.slice(windowed.length - evalCount);
    }

    const paramsKey = JSON.stringify([
      params.mlLookback, params.lookaheadPeriods, params.learningRate,
      params.l2, params.epochs, params.trainEvery,
    ]);

    const newTick = N !== this._lastN;
    const liveCount = this._liveSamples ? this._liveSamples.length : 0;
    const shouldRetrain =
      (this._w == null) ||
      (params.learnDuration !== false && !this._horizonBest) ||
      paramsKey !== this._paramsKey ||
      (newTick && (this._ticksSinceTrain == null || this._ticksSinceTrain >= (parseInt(params.trainEvery) || 3))) ||
      this._liveCount !== liveCount;

    if (shouldRetrain && trainSet.length >= 30) {
      const st = this._standardize(trainSet);
      const norm = (t) => ({ x: this._feat.normalize(t.x, st), y: t.y });

      // Stage 1 — HONEST MEASUREMENT: fit WITHOUT the live feedback samples
      // and score the held-out eval set with that fit. Live samples originate
      // from recent candles whose label windows overlap the eval window, so
      // fitting them first would leak their outcomes into the "out-of-sample"
      // win rate and the gate would read ~80% on a coin flip again.
      const histOnly = trainSet.map(norm);
      const measured = this._learner.train(histOnly, params);
      let correct = 0;
      for (const t of evalSet) {
        const xn = this._feat.normalize(t.x, st);
        const p = this._learner.predict(measured.w, measured.b, xn);
        if ((p >= 0.5) === (t.y === 1)) correct++;
      }
      this._model = {
        winRate: evalSet.length ? correct / evalSet.length : 0,
        evalN: evalSet.length,
        trainN: trainSet.length,
        liveN: liveCount,
      };

      // Stage 2 — DEPLOYED FIT: refit including the bot's own settled trades
      // so online learning stays part of the weights actually used.
      const samples = histOnly.slice();
      (this._liveSamples || []).slice(-80).forEach(ls => {
        samples.push({ x: this._feat.normalize(ls.x, st), y: ls.y });
      });
      const trained = this._learner.train(samples, params);
      this._w = trained.w;
      this._b = trained.b;
      this._standard = st;

      // Learn which contract horizon the market currently rewards: scan the
      // recent candles for the forward window where EMA trends follow
      // through most reliably. Re-measured on every retrain so it adapts
      // as the regime changes.
      if (params.learnDuration !== false) {
        this._horizonBest = this._scanBestHorizon(data, ema9, ema21, params);
      }
      this._paramsKey = paramsKey;
      this._ticksSinceTrain = 0;
    } else if (newTick) {
      this._ticksSinceTrain = (this._ticksSinceTrain || 0) + 1;
    }
    this._lastN = N;
    this._liveCount = liveCount;

    // Cooldown countdown (once per new tick)
    if (newTick && this._cooldownLeft > 0) this._cooldownLeft--;

    // Prediction series over the whole history + current entry read
    const st = this._standard;
    const pSeries = new Array(N);
    for (let i = 0; i < N; i++) {
      if (i < warmup || !st) { pSeries[i] = 0.5; continue; }
      const fx = this._feat.build(i, s);
      if (!fx) { pSeries[i] = 0.5; continue; }
      pSeries[i] = this._learner.predict(this._w, this._b, this._feat.normalize(fx, st));
    }
    this._lastFeatures = null;
    for (let i = N - 1; i >= N - 1; i--) {
      const fx = this._feat.build(i, s);
      if (fx) { this._lastFeatures = fx; break; }
    }

    // NEXUS-style pattern detection
    const candlePatterns = this._candlePatterns.detect(data, this._u);
    const chartPatterns = this._chartPatterns.detect(data, params, this._u);
    const srZones = this._srZones.detect(data, params, this._u);
    const smcConcepts = this._smc.detect(data, this._u);

    // Trend regime per candle: fast EMA vs slow EMA.
    //  +1 = uptrend (fast above slow), -1 = downtrend, 0 = flat/crossing.
    const trend = new Array(N);
    for (let i = 0; i < N; i++) {
      if (i < 21) { trend[i] = 0; continue; }
      const gap = (ema9[i] - ema21[i]) / ema21[i];
      trend[i] = gap > 0.0004 ? 1 : gap < -0.0004 ? -1 : 0;
    }

    // Trend strength score in [-1, 1]: signed EMA gap scaled by how long the
    // fast EMA has held the same side of the slow one (persistence adds
    // conviction). This is what lets the bot SEE a clear trend and ride it.
    let persist = 0;
    for (let i = N - 1; i >= 20 && i > N - 11; i--) {
      if (trend[i] !== 0 && trend[i] === trend[N - 1]) persist++;
      else break;
    }
    const gapNow = ema21[N - 1] ? (ema9[N - 1] - ema21[N - 1]) / ema21[N - 1] : 0;
    const trendScore = this._u.clamp(gapNow * 800 * (0.5 + persist / 10), -1, 1);

    const pUp = pSeries[N - 1] || 0.5;
    const patternRead = this._recentPatternRead(data, candlePatterns, chartPatterns, srZones, smcConcepts, this._u);
    const useConf = params.useConfluence !== false;
    const confW = parseFloat(params.confluenceWeight) || 0.5;
    const useTrend = params.useTrendFilter !== false;
    const trendW = isFinite(parseFloat(params.trendWeight)) ? parseFloat(params.trendWeight) : 0.35;
    const u = this._u;
    const modelReady = !!(this._model && this._model.trainN >= 30);
    const thr = parseFloat(params.winProbThreshold) || 0.55;

    // ── MARKET STRUCTURE + CANDLE PLAYBOOK (what the drawings mean) ──
    const structure = this._structureRead(data, srZones, smcConcepts, this._u);
    const playbook = this._candlePlaybook(data, candlePatterns, chartPatterns, structure, this._u);

    // Entry probability = ML read nudged by the structure engine AND the
    // trend regime. Zones/OBs/FVGs and the candle playbook each get a real
    // say (bounces, rejections, breakouts, reversals at zones), instead of
    // the old cosmetic ±0.15 nudge the threshold could always ignore.
    const structScore = structure ? structure.zoneBias * 0.5 + structure.obBias * 0.3 + structure.fvgBias * 0.2 : 0;
    const structAdj = u.clamp(structScore * confW * 0.16, -0.32, 0.32);
    const playAdj = useConf ? u.clamp(playbook.bias * confW * 0.22, -0.28, 0.28) : 0;
    const pUpAdj = u.clamp(
      pUp +
      (useConf ? patternRead.score * confW * 0.25 : 0) +
      structAdj + playAdj +
      (useTrend ? trendScore * trendW : 0),
      0, 1);

    // Indecision candles (doji / spinning top / inside bar) hold entries:
    // no fresh trades while the freshest candles say "no edge yet".
    let dirRaw = pUpAdj >= thr ? 'RISE' : pUpAdj <= 1 - thr ? 'FALL' : 'WAIT';
    if (useConf && playbook.holdEntries && dirRaw !== 'WAIT') {
      // only a strong zone+playbook agreement may trade through indecision
      const aligned = (dirRaw === 'RISE' && structScore > 0.8 && Math.abs(playAdj) > 0.05 && playbook.bias > 0)
        || (dirRaw === 'FALL' && structScore < -0.8 && playbook.bias < 0);
      if (!aligned) dirRaw = 'WAIT';
    }

    // VETO: fresh reversal candles pointing against the raw ML direction
    // (e.g. bearish engulfing right off resistance while ML says Rise) kill
    // the trade even when the probability clears the threshold.
    if (dirRaw === 'RISE' && playbook.action === 'FALL' && Math.abs(playbook.bias) >= 0.35) dirRaw = 'WAIT';
    if (dirRaw === 'FALL' && playbook.action === 'RISE' && Math.abs(playbook.bias) >= 0.35) dirRaw = 'WAIT';

    // TRIGGER: structure can open a trade on its own when zone + candle +
    // trend all agree even though the model sits neutral — e.g. hammer at
    // support in an uptrend. Gated behind `useConfluence`.
    if (useConf && dirRaw === 'WAIT' && modelReady && !playbook.holdEntries) {
      const nearSup = structure && structure.position === 'at_support';
      const nearRes = structure && structure.position === 'at_resistance';
      const trendOkUp = !useTrend || trend[N - 1] >= 0;
      const trendOkDn = !useTrend || trend[N - 1] <= 0;
      if (nearSup && playbook.action === 'RISE' && trendOkUp && pUp > 0.42) dirRaw = 'RISE';
      else if (nearRes && playbook.action === 'FALL' && trendOkDn && pUp < 0.58) dirRaw = 'FALL';
    }

    const gateCtx = { patternRead, currentTrend: trend[N - 1] || 0, trendScore, structure, playbook };
    const dir = modelReady && dirRaw !== 'WAIT' &&
      this._gateOpen(gateCtx, this._model, pUpAdj, dirRaw === 'RISE' ? 'buy' : 'sell', params)
      ? dirRaw
      : 'WAIT';

    // signal lifecycle: only fresh events may arm an entry (see _updateArm)
    this._updateArm(dirRaw, playbook, structure, params, N);

    this._computed = {
      allData: data,
      pSeries,
      emaFast: ema9,
      emaSlow: ema21,
      trend,
      currentTrend: trend[N - 1] || 0,
      trendScore,
      model: this._model || { winRate: 0, evalN: evalSet.length, trainN: trainSet.length, liveN: liveCount },
      entry: {
        dir,
        pUp: pUpAdj,
        rawPUp: pUp,
        patternAdj: pUpAdj - pUp,
        confidence: Math.abs(pUpAdj - 0.5) * 2,
        trendScore,
        cooldown: this._cooldownLeft || 0,
        sessionPnl: (this._sessionPnl || 0) - (this._pnlBase || 0),
        armed: this._armedEvent
          ? { side: this._armedEvent.side, why: this._armedEvent.why }
          : null,
      },
      candlePatterns,
      chartPatterns,
      srZones,
      smcConcepts,
      patternRead,
      structure,
      playbook,
    };

    return closes;
  },

  _standardize: function (items) {
    const nFeat = items.length ? items[0].x.length : 0;
    const means = new Array(nFeat).fill(0);
    const stds = new Array(nFeat).fill(0);
    for (const it of items) for (let j = 0; j < nFeat; j++) means[j] += it.x[j];
    for (let j = 0; j < nFeat; j++) means[j] /= Math.max(1, items.length);
    for (const it of items) for (let j = 0; j < nFeat; j++) { const d = it.x[j] - means[j]; stds[j] += d * d; }
    for (let j = 0; j < nFeat; j++) stds[j] = Math.sqrt(stds[j] / Math.max(1, items.length));
    return { means, stds };
  },

  // ─────────────────────────────────────────────────────────────
  //  ENTRY GATE — decides whether a direction is tradable.
  //  Normally the model's out-of-sample win rate must clear
  //  `minModelWinRate`. A mild dip never freezes the bot: when ML
  //  conviction is high AND pattern confluence + EMA trend confirm the
  //  direction — or the trend itself is strong and aligned — the trade
  //  goes through so the bot keeps riding clear market moves instead of
  //  stranding itself in WAIT after a noisy win-rate reading.
  //  Structure evidence counts too: a textbook bounce at support or a
  //  rejection off resistance (zone + fresh reversal candle) can carry a
  //  marginal model through the gate.
  // ─────────────────────────────────────────────────────────────
  _gateOpen: function (c, model, pUp, dir, params) {
    if (!model || model.trainN < 30) return false;
    const minWR = parseFloat(params.minModelWinRate) || 0.51;
    if (model.winRate >= minWR) return true;
    if (params.trendOverride === false) return false;
    if (model.winRate < minWR - 0.08) return false;

    const conf = Math.abs(pUp - 0.5) * 2;                      // 0..1 model conviction
    const ps = (c.patternRead && c.patternRead.score) || 0;    // +1 bullish .. -1 bearish
    const ts = (typeof c.trendScore === 'number') ? c.trendScore : 0;
    const psAlign = (dir === 'buy') ? ps > 0 : ps < 0;
    const trendAgree = (dir === 'buy') ? (c.currentTrend >= 0) : (c.currentTrend <= 0);
    const trendStrong = (dir === 'buy') ? ts >= 0.18 : ts <= -0.18;

    // structure + playbook agreement (bounce/reject/breakout/reversal)
    let structAgree = 0;
    if (c.structure && c.playbook) {
      const posBull = ['at_support', 'breakout_up'].includes(c.structure.position) ||
        (c.structure.zoneBias > 0.5) || c.structure.obBias > 0 || c.structure.fvgBias > 0;
      const posBear = ['at_resistance', 'breakdown'].includes(c.structure.position) ||
        (c.structure.zoneBias < -0.5) || c.structure.obBias < 0 || c.structure.fvgBias < 0;
      if ((dir === 'buy' && posBull && c.playbook.bias >= 0) ||
          (dir === 'sell' && posBear && c.playbook.bias <= 0)) {
        structAgree = 1 + Math.abs(c.playbook.bias); // 1..2 strength of agreement
      }
    }

    // full confluence: conviction + patterns + trend all point the same way
    if (conf >= 0.4 && Math.abs(ps) >= 0.4 && psAlign && trendAgree) return true;
    // clear trend ride: decent conviction + strong aligned trend
    if (params.useTrendFilter !== false && conf >= 0.2 && trendStrong) return true;
    // textbook structure setup carries a mild model dip
    if (params.useConfluence !== false && conf >= 0.06 && structAgree >= 1.3) return true;
    return false;
  },

  // ─────────────────────────────────────────────────────────────
  //  SIGNAL LIFECYCLE — a trade may only fire on a FRESH event.
  //  An entry needs an "armed" signal: (1) an actionable pattern printed
  //  on the last closed / forming candle, (2) price just entered a zone /
  //  just broke out, or (3) the ML direction just crossed into a new side.
  //  Arms expire after `signalMaxAge` candles, are consumed by the trade
  //  that used them, and can never re-arm on the same event — so stale
  //  setups never fire and every trade requires something NEW to happen.
  // ─────────────────────────────────────────────────────────────
  _updateArm: function (dirRaw, playbook, structure, params, N) {
    const maxAge = Math.max(1, parseInt(params.signalMaxAge) || 1);
    if (!this._usedArms) this._usedArms = {};
    for (const k in this._usedArms) if (N - this._usedArms[k] > 30) delete this._usedArms[k];

    // expire a live arm (N shrinking = chart reload → drop it too)
    if (this._armedEvent) {
      const age = N - this._armedEvent.bornN;
      if (!(age >= 0 && age <= maxAge)) this._armedEvent = null;
    }

    // candidate events, strongest first: fresh pattern > zone event > ML cross
    let ev = null;
    if (playbook && playbook.action !== 'NONE' &&
        playbook.anchorIdx != null && playbook.anchorIdx >= N - 2) {
      ev = {
        side: playbook.action === 'RISE' ? 'buy' : 'sell',
        key: 'pat:' + ((playbook.reasons && playbook.reasons[0]) || playbook.action) + ':' + playbook.anchorIdx,
        why: ((playbook.reasons && playbook.reasons[0]) || playbook.action.toLowerCase()),
      };
    }
    if (!ev && structure && structure.position !== 'mid' && this._prevStructPos !== structure.position) {
      const sideMap = { at_support: 'buy', breakout_up: 'buy', at_resistance: 'sell', breakdown: 'sell' };
      const side = sideMap[structure.position];
      if (side) ev = { side, key: 'struct:' + structure.position + ':' + N, why: structure.position.replace('_', ' ') };
    }
    if (!ev && dirRaw !== 'WAIT' && this._prevDirRaw != null && this._prevDirRaw !== dirRaw) {
      // WAIT→RISE crossing or a RISE↔FALL regime flip: one fresh trade each
      ev = {
        side: dirRaw === 'RISE' ? 'buy' : 'sell',
        key: 'cross:' + dirRaw + ':' + N,
        why: dirRaw.toLowerCase() + ' cross',
      };
    }

    this._prevDirRaw = dirRaw;   // null on the very first calculate → no arm
    this._prevStructPos = structure ? structure.position : null;

    if (ev && !this._usedArms[ev.key] &&
        (!this._armedEvent || this._armedEvent.key !== ev.key)) {
      this._armedEvent = { side: ev.side, key: ev.key, why: ev.why, bornN: N };
    }
  },

  // ─────────────────────────────────────────────────────────────
  //  GET SIGNAL  (live auto-trading)
  //  Called by /app each tick after calculate(). Returns a Rise
  //  (CALL) or Fall (PUT) trade when the model is ready, beats the
  //  win-rate gate, and leans strongly in one direction. Otherwise
  //  null. One trade per signal + `relearnTicks` cooldown.
  //  A stale-lock watchdog self-releases the signal lock if a trade
  //  result never arrives (missed settlement / rejected proposal), so
  //  one lost message can never silence the bot forever.
  // ─────────────────────────────────────────────────────────────
  getSignalAt: function (candles, index, params) {
    const c = this._computed;
    if (!c || !c.entry) return null;
    this._liveParams = params;

    // ── stale-lock watchdog ──
    if (this._signalLocked && this._signalLockedAt) {
      const durMs = Math.max(30e3, (this._pendingDuration || parseInt(params.duration) || 5) *
        (params.duration_unit === 't' ? 2000 : params.duration_unit === 's' ? 1000 : 60000));
      if (Date.now() - this._signalLockedAt > durMs * 2 + 15000) {
        this._signalLocked = false; // settlement went missing — keep trading
      }
    }
    if (this._signalLocked) return null;       // a trade is already in flight

    // ── take-profit / stop-loss pause (+ auto-resume countdown) ──
    if (this._tpHit || this._slHit) {
      if (params.autoResume !== false) {
        const delay = Math.max(1, parseInt(params.resumeAfterMin) || 10) * 60000;
        if (Date.now() - (this._pausedAt || 0) >= delay) {
          this._tpHit = false;
          this._slHit = false;
          this._sessionPnl = 0;      // fresh session counter
          this._pnlBase = 0;
          this._martingaleStep = 0;  // back to base stake
        } else {
          return null;               // still cooling off
        }
      } else {
        return null;                 // classic behaviour: stay stopped
      }
    }

    if (this._cooldownLeft > 0) return null;       // re-learn pause

    const model = c.model || {};
    if (model.trainN < 30) return null;            // not enough history

    // Honor the engine's final direction (threshold + veto + indecision
    // hold + structure trigger already applied in calculate) instead of
    // re-deriving it from the probability alone.
    const pUp = c.entry.pUp;
    let dir = c.entry.dir === 'RISE' ? 'buy' : c.entry.dir === 'FALL' ? 'sell' : null;
    if (!dir) return null;

    // The entry must be backed by a FRESH, unconsumed event (new pattern,
    // new zone touch/break, or a fresh ML direction crossing). This is what
    // stops the bot from firing on setups whose moment already passed, and
    // what makes it wait for something NEW after each closed trade.
    const arm = this._armedEvent;
    if (!arm || arm.side !== dir) return null;

    // Win-rate gate with trend/confluence override (see _gateOpen): one
    // noisy win-rate reading never strands the bot in WAIT while the
    // market is clearly trending its way.
    if (!this._gateOpen(c, model, pUp, dir, params)) return null;

    // one signal per candle
    const candle = candles[index];
    const candleKey = candle ? (candle.time != null ? candle.time : 'i' + index) : null;
    if (candleKey != null && this._lastSignalCandle === candleKey) return null;
    if (candleKey != null) this._lastSignalCandle = candleKey;

    this._signalLocked = true;
    this._signalLockedAt = Date.now();
    this._pendingSide = dir;

    // consume the armed event — this trade used it up; the next trade
    // needs a NEW event (see _updateArm)
    if (arm) {
      if (!this._usedArms) this._usedArms = {};
      this._usedArms[arm.key] = candles.length;
      this._armedEvent = null;
    }

    // record marker for the chart overlay
    if (!this._signals) this._signals = [];
    this._signals.push({ index, side: dir });
    if (this._signals.length > 200) this._signals = this._signals.slice(-200);


    // capture features for live outcome learning
    if (this._lastFeatures && this._lastFeatures.length) {
      this._pendingFeatures = this._lastFeatures.slice();
    }

    const stake = this._nextStake(params);
    const rl = parseInt(params.relearnTicks);
    if (rl > 0) this._cooldownLeft = Math.max(this._cooldownLeft || 0, rl);

    // auto-duration: let the bot pick how long the contract should run
    let duration = parseInt(params.duration) || 5;
    let duration_unit = params.duration_unit || 'm';
    if (params.autoDuration !== false) {
      duration = this._autoDuration(candles.slice(0, index + 1), c.entry, params);
      duration_unit = 'm';
    }
    this._pendingDuration = duration; // remembered so onTradeResult can learn from it

    // confluence notes for the trade label — show WHAT triggered it
    const pr = c.patternRead;
    const pb = c.playbook;
    const st = c.structure;
    const notes = [];
    if (pb && pb.reasons && pb.reasons.length) notes.push(pb.reasons[0]);
    else if (pr && pr.signals && pr.signals.length) notes.push(pr.signals[0]);
    if (st && st.notes && st.notes.length) notes.push(st.notes[0]);
    const confNote = notes.length ? ' · ' + notes.join('+') : '';
    const triggerTag = (pb && pb.action && pb.action !== 'NONE' && dir === (pb.action === 'RISE' ? 'buy' : 'sell'))
      ? 'pat' : (params.useConfluence !== false ? 'ML+pat' : 'ML');

    return {
      signal: dir,
      contract_type: dir === 'buy' ? 'CALL' : 'PUT',
      stake,
      duration,
      duration_unit,
      label: (dir === 'buy' ? 'Rise ' : 'Fall ') + Math.round(pUp * 100) + '% ' + triggerTag + confNote,
      reason: 'model ' + (model.winRate * 100).toFixed(0) + '% win rate · confluence ' +
        (pr ? Math.round(pr.score * 100) : 0) + '%' +
        (st ? ' · ' + st.position.replace('_', ' ') : ''),
    };
  },

  // Martingale stake: base × multiplier^step (rounded to 2 decimals)
  _nextStake: function (params) {
    const base = parseFloat(params.stake) || 1;
    const mult = parseFloat(params.martingaleMultiplier) || 2;
    const step = this._martingaleStep || 0;
    let s = base * Math.pow(mult, step);
    if (!isFinite(s) || s > 1e9) s = base;
    return Math.round(s * 100) / 100;
  },

  // Picks the contract duration (in minutes) for the next trade instead of
  // relying on a fixed user value. Three signals are blended:
  //   1. MARKET SCAN — the horizon (within min/max) where EMA trends have
  //      most reliably followed through on recent candles (_scanBestHorizon).
  //   2. SELF-LEARNING — the duration bucket that has actually been winning
  //      this session, tracked as an EWMA win rate per bucket in onTradeResult.
  //   3. HEURISTIC — confident + trending markets lean longer, choppy leans
  //      shorter.
  // Clamped between minDuration and maxDuration.
  _autoDuration: function (candles, entry, params) {
    const min = Math.max(1, parseInt(params.minDuration) || 5);
    const max = Math.max(min + 1, parseInt(params.maxDuration) || 15);
    const lastClose = candles.length ? candles[candles.length - 1].close : 1;

    // recent volatility: average candle range as a fraction of open price
    const nb = Math.min(14, candles.length);
    let vol = 0;
    for (let i = candles.length - nb; i < candles.length; i++) {
      const cc = candles[i];
      if (cc && cc.high && cc.low) vol += (cc.high - cc.low) / (cc.open || lastClose);
    }
    vol /= nb;

    // trend strength from the EMA cloud
    let trend = 0;
    if (this._computed && this._computed.emaFast && this._computed.emaSlow) {
      const f = this._computed.emaFast[this._computed.emaFast.length - 1];
      const s = this._computed.emaSlow[this._computed.emaSlow.length - 1];
      if (f && s) trend = Math.abs(f - s) / Math.abs(s);
    }

    // model confidence: 1 = dead certain, 0 = coin flip
    const conf = this._u.clamp(Math.abs(entry.pUp - 0.5) * 2, 0, 1);

    let score = 0.5
      + 0.4 * (conf - 0.5)
      + Math.min(0.4, trend * 400)
      - Math.min(0.3, vol * 200);
    score = this._u.clamp(score, 0, 1);
    const heur = min + score * (max - min);

    // blend with what the market and our own settled trades have taught us
    const parts = [[heur, 1]];
    if (params.learnDuration !== false) {
      if (this._horizonBest && this._horizonBest.h >= min && this._horizonBest.h <= max) {
        parts.push([this._horizonBest.h, 1.4]); // market evidence weighs most
      }
      const selfD = this._bestLearnedDuration(min, max);
      if (selfD) parts.push([selfD, 1]);
    }
    let acc = 0, wsum = 0;
    for (const [v, w] of parts) { acc += v * w; wsum += w; }
    let dur = Math.round(acc / wsum);

    // fresh volatility spike shortens contracts regardless of what worked before
    if (vol > 0.002) dur -= 1;

    return Math.max(min, Math.min(max, dur));
  },

  // Scans recent history for the forward horizon (in candles) where the EMA
  // trend direction most reliably predicted the move — i.e. the contract
  // length this market regime is currently rewarding. Returns {h, rate}.
  _scanBestHorizon: function (data, ema9, ema21, params) {
    const minH = Math.max(2, parseInt(params.minDuration) || 5);
    const maxH = Math.max(minH + 1, parseInt(params.maxDuration) || 15);
    const N = data.length;
    const scan = Math.min(150, N - maxH - 21);
    if (scan < 30) return null;
    let best = null;
    for (let h = minH; h <= maxH; h++) {
      let match = 0, tot = 0;
      for (let i = N - maxH - scan; i < N - h; i++) {
        if (!data[i + h]) continue;
        const tr = ema9[i] - ema21[i];
        if (Math.abs(tr) / ema21[i] < 0.0004) continue; // flat candle, skip
        tot++;
        if (Math.sign(data[i + h].close - data[i].close) === Math.sign(tr)) match++;
      }
      if (tot >= 20 && (!best || match / tot > best.rate)) best = { h, rate: match / tot };
    }
    return best;
  },

  // Duration buckets for self-learning (minutes): 5-6 / 7-9 / 10-12 / 13+
  _durBucket: function (d) { return d <= 6 ? 'a' : d <= 9 ? 'b' : d <= 12 ? 'c' : 'd'; },

  // The duration whose bucket has been winning this session (EWMA win rate,
  // updated on every settlement). Only speaks up with enough evidence AND a
  // genuine edge over coin-flip; otherwise defers to the other signals.
  _bestLearnedDuration: function (min, max) {
    const centers = { a: 5, b: 8, c: 11, d: 14 };
    let best = null;
    const stats = this._durStats || {};
    for (const k of Object.keys(centers)) {
      const st = stats[k];
      if (!st || st.cnt < 4 || st.rate == null) continue;
      if (!best || st.rate > best.rate) best = { d: centers[k], rate: st.rate };
    }
    if (!best || best.rate <= 0.52) return null;
    return Math.max(min, Math.min(max, best.d));
  },

  // ─────────────────────────────────────────────────────────────
  //  ON TRADE RESULT  (called by /app when a bot trade settles)
  //  Releases the signal lock, applies the martingale sequence,
  //  updates session P&L + take-profit/stop-loss, and pushes the
  //  trade's features + real outcome back into the training set so
  //  the model learns from its own trades.
  // ─────────────────────────────────────────────────────────────
  onTradeResult: function (result) {
    this._signalLocked = false;
    this._signalLockedAt = 0;

    const p = this._liveParams || this.defaultParams || {};
    const won = result ? !!result.won : false;
    if (result && typeof result.profit === 'number' && isFinite(result.profit)) {
      this._sessionPnl = (this._sessionPnl || 0) + result.profit;
    }

    // live learning: store this trade's features + the REAL market outcome.
    // Training labels mean "price closed UP over the lookahead horizon"
    // (y=1) vs down (y=0) — NOT whether the contract paid out. A winning
    // Fall trade means price went DOWN and must be stored as y=0; recording
    // `won` directly inverted every Fall label and poisoned the model until
    // its measured win rate collapsed below the entry gate (the bot then
    // sat in WAIT forever after its first trade).
    if (this._pendingFeatures && this._pendingFeatures.length) {
      if (this._pendingSide) {
        const upMove = this._pendingSide === 'sell' ? !won : !!won;
        if (!this._liveSamples) this._liveSamples = [];
        this._liveSamples.push({ x: this._pendingFeatures.slice(), y: upMove ? 1 : 0 });
        if (this._liveSamples.length > 120) this._liveSamples = this._liveSamples.slice(-120);
        this._liveCount = this._liveSamples.length;
      }
      this._pendingFeatures = null;
    }

    // duration learning: remember how this contract length performed so
    // _autoDuration can favor the buckets that actually win
    if (this._pendingDuration) {
      const k = this._durBucket(this._pendingDuration);
      if (!this._durStats) this._durStats = {};
      const st = this._durStats[k] || (this._durStats[k] = { rate: null, cnt: 0 });
      st.cnt++;
      st.rate = st.rate == null ? (won ? 1 : 0) : st.rate * 0.75 + (won ? 1 : 0) * 0.25;
      this._pendingDuration = null;
    }

    // martingale
    if (p.martingale !== false) {
      const maxStep = Math.max(1, parseInt(p.martingaleMaxStep) || 3);
      if (won) this._martingaleStep = 0;
      else {
        if ((this._martingaleStep || 0) >= maxStep) this._martingaleStep = 0;
        else this._martingaleStep = (this._martingaleStep || 0) + 1;
      }
    } else {
      this._martingaleStep = 0;
    }

    // re-learn pause after settlement
    const rl = parseInt(p.relearnTicks);
    if (rl > 0) this._cooldownLeft = Math.max(this._cooldownLeft || 0, rl);

    // take profit / stop loss — pause, then auto-resume if enabled
    const tp = parseFloat(p.takeProfit);
    if (tp > 0 && (this._sessionPnl || 0) >= tp) { this._tpHit = true; this._pausedAt = Date.now(); this._cooldownLeft = 0; }
    const sl = parseFloat(p.stopLoss);
    if (sl > 0 && (this._sessionPnl || 0) <= -sl) { this._slHit = true; this._pausedAt = Date.now(); this._cooldownLeft = 0; }
  },

  // Session reset on every live-trading start/restart
  onStart: function () {
    this._tpHit = false;
    this._slHit = false;
    this._pausedAt = 0;
    this._sessionPnl = 0;
    this._pnlBase = 0;
    this._martingaleStep = 0;
    this._signalLocked = false;
    this._signalLockedAt = 0;
    this._cooldownLeft = 0;
    this._lastSignalCandle = -1;
    this._armedEvent = null;    // no stale signal survives a restart
    this._prevDirRaw = null;    // first observation never counts as an event
    this._prevStructPos = null;
    this._usedArms = {};
    this._pendingSide = null;
    this._pendingFeatures = null;
    this._pendingDuration = null;
    this._durStats = {};
    this._horizonBest = null; // re-learned from fresh market data on start
    this._liveSamples = [];
    this._liveCount = 0;
  },

  onStop: function () {
    this._signalLocked = false;
    this._pendingFeatures = null;
    this._armedEvent = null;
  },

  // ─────────────────────────────────────────────────────────────
  //  DRAW — clear market-trend overlay, plotted directly on price.
  //  1. TREND CLOUD: the area between the fast EMA (9) and the slow
  //     EMA (21) is filled teal when the market is trending UP and
  //     coral when trending DOWN. Cloud thickness = trend strength.
  //  2. TREND LINE: the fast EMA drawn as a solid bright line on top
  //     of the candles, with the slow EMA as a faint dashed line, so
  //     the price's position relative to the trend is obvious.
  //  3. CHEVRONS: ▲/▼ direction markers sitting on the trend line
  //     every few candles so the eye follows the current direction.
  //  4. LIVE CALL: a pulsing RISE / FALL / WAIT arrow on the current
  //     candle showing what the ML model predicts for the next move.
  //  5. Entry markers where live trades were signalled.
  //  6. Dashboard panel with the live model read.
  // ─────────────────────────────────────────────────────────────
  draw: function (ctx, values, pad, spacing, yFunc, params, visibleStartIdx) {
    if (!this._computed || !this._computed.pSeries) return;
    const u = this._u;
    const {
      allData, emaFast, emaSlow, trend, model, entry, currentTrend,
      candlePatterns, chartPatterns, srZones, smcConcepts, patternRead,
      structure, playbook,
    } = this._computed;
    const startIdx = visibleStartIdx || 0;
    const visLen = values.length;

    const ix = (globalIdx) => pad + (globalIdx - startIdx) * spacing + spacing / 2;
    const yP = (v) => (v == null || !isFinite(v)) ? null : yFunc(v);

    ctx.save();

    // ── 1. trend cloud (fast vs slow EMA) ──
    if (params.showFlow !== false) {
      for (let i = startIdx; i < startIdx + visLen; i++) {
        if (i < 21 || !emaFast[i] || !emaSlow[i]) continue;
        const yf = yP(emaFast[i]), ys = yP(emaSlow[i]);
        if (yf == null || ys == null) continue;
        const x = ix(i);
        const w = Math.max(2, spacing * 0.85);
        const up = trend[i] >= 0 ? 1 : 0; // fill UP side (incl. flat) teal
        // alpha scales with cloud thickness so a strong trend glows more
        const thick = Math.abs(yf - ys);
        const a = u.clamp(0.10 + thick / 80, 0.12, 0.5);
        ctx.fillStyle = up ? 'rgba(0,200,81,' + a.toFixed(2) + ')' : 'rgba(255,84,110,' + a.toFixed(2) + ')';
        ctx.fillRect(x - w / 2, Math.min(yf, ys), w, Math.max(1, Math.abs(yf - ys)));
      }
    }

    // ── 2. trend lines over the candles ──
    if (params.showFlow !== false) {
      // slow EMA — faint dashed reference
      ctx.strokeStyle = 'rgba(160,170,190,0.45)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      let started = false;
      for (let i = startIdx; i < startIdx + visLen; i++) {
        const y = yP(emaSlow[i]);
        if (y == null) continue;
        const x = ix(i);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // fast EMA — bright trend line, colored by current direction
      ctx.lineWidth = 1.8;
      for (let i = startIdx; i < startIdx + visLen - 1; i++) {
        const y0 = yP(emaFast[i]), y1 = yP(emaFast[i + 1]);
        if (y0 == null || y1 == null) continue;
        const up = (trend[i] || 0) >= 0;
        ctx.strokeStyle = up ? 'rgba(0,230,118,0.95)' : 'rgba(255,90,116,0.95)';
        ctx.beginPath();
        ctx.moveTo(ix(i), y0);
        ctx.lineTo(ix(i + 1), y1);
        ctx.stroke();
      }
    }

    // ── 3. trend chevrons on the fast EMA ──
    if (params.showFlow !== false) {
      const step = Math.max(4, Math.floor(spacing < 4 ? 12 : spacing < 8 ? 9 : 6));
      for (let i = startIdx + step; i < startIdx + visLen; i += step) {
        const t = trend[i];
        if (!t || !emaFast[i]) continue;
        const x = ix(i), y = yP(emaFast[i]);
        if (y == null) continue;
        const sz = Math.max(4, spacing * 0.5);
        ctx.fillStyle = t > 0 ? 'rgba(0,230,118,0.95)' : 'rgba(255,90,116,0.95)';
        ctx.beginPath();
        if (t > 0) {
          ctx.moveTo(x - sz, y - sz);
          ctx.lineTo(x + sz, y - sz);
          ctx.lineTo(x, y + sz);
        } else {
          ctx.moveTo(x - sz, y + sz);
          ctx.lineTo(x + sz, y + sz);
          ctx.lineTo(x, y - sz);
        }
        ctx.closePath();
        ctx.fill();
      }
    }

    // ── 3b. NEXUS-style pattern overlays ──
    const visIdx0 = startIdx;
    const visIdx1 = startIdx + visLen;
    const isVisible = (g) => g >= visIdx0 && g < visIdx1;

    // S/R zones
    if (params.showSRZones !== false && srZones && srZones.length) {
      srZones.forEach((zone) => {
        const y = yFunc(zone.price);
        const alpha = Math.min(0.15 + zone.strength * 0.07, 0.5);
        ctx.fillStyle = zone.type === "resistance" ? 'rgba(255,80,80,' + alpha + ')' : 'rgba(80,220,80,' + alpha + ')';
        ctx.fillRect(pad, y - 2, (visLen - 1) * spacing, 4);
        ctx.strokeStyle = zone.type === "resistance" ? "rgba(255,80,80,0.7)" : "rgba(80,220,80,0.7)";
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(pad, y);
        ctx.lineTo(pad + (visLen - 1) * spacing, y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = zone.type === "resistance" ? "rgba(255,100,100,0.9)" : "rgba(80,220,80,0.9)";
        ctx.font = "9px monospace";
        ctx.fillText((zone.type === "resistance" ? "R" : "S") + "(" + zone.strength + ") " + zone.price.toFixed(4), pad + 4, y - 3);
      });
    }

    // Smart money: order blocks + FVG
    if (params.showSMC !== false && smcConcepts && smcConcepts.length) {
      smcConcepts.forEach((smc) => {
        if (!isVisible(smc.idx)) return;
        const x = ix(smc.idx);
        if (smc.type.includes("OB")) {
          const y1 = yFunc(smc.high);
          const y2 = yFunc(smc.low);
          ctx.fillStyle = smc.bias === "bullish" ? "rgba(80,220,80,0.15)" : "rgba(255,80,80,0.15)";
          ctx.strokeStyle = smc.bias === "bullish" ? "rgba(80,220,80,0.7)" : "rgba(255,80,80,0.7)";
          ctx.lineWidth = 1;
          const w = spacing * 3;
          ctx.fillRect(x - spacing / 2, y1, w, y2 - y1);
          ctx.strokeRect(x - spacing / 2, y1, w, y2 - y1);
          ctx.fillStyle = smc.bias === "bullish" ? "rgba(80,220,80,0.9)" : "rgba(255,80,80,0.9)";
          ctx.font = "bold 8px monospace";
          ctx.fillText(smc.type, x, y1 - 3);
        }
        if (smc.type.includes("FVG")) {
          const y1 = yFunc(smc.top);
          const y2 = yFunc(smc.bottom);
          ctx.fillStyle = smc.bias === "bullish" ? "rgba(80,220,150,0.12)" : "rgba(255,80,80,0.12)";
          const w = spacing * 5;
          ctx.fillRect(x - spacing / 2, y1, w, y2 - y1);
          ctx.font = "8px monospace";
          ctx.fillStyle = smc.bias === "bullish" ? "rgba(80,220,150,0.7)" : "rgba(255,80,80,0.7)";
          ctx.fillText("FVG", x, (y1 + y2) / 2);
        }
      });
    }

    // Chart patterns (H&S, triangles, double top/bottom, wedges...)
    if (params.showChartPatterns !== false && chartPatterns && chartPatterns.length) {
      chartPatterns.forEach((pat) => {
        if (!isVisible(pat.startIdx) && !isVisible(pat.endIdx)) return;
        const x1 = ix(Math.max(pat.startIdx, startIdx));
        const x2 = ix(Math.min(pat.endIdx || pat.startIdx + 10, startIdx + visLen - 1));
        const col = pat.bias === "bullish"
          ? "rgba(0,245,150,0.8)"
          : pat.bias === "bearish"
          ? "rgba(255,80,80,0.8)"
          : "rgba(220,220,80,0.8)";

        let yTop = 20, yBot = 40;
        if (pat.neckline) {
          const targetY = yFunc(pat.target || pat.neckline);
          const neckY = yFunc(pat.neckline);
          yTop = Math.min(targetY, neckY);
          yBot = Math.max(targetY, neckY);
        } else if (allData[pat.startIdx]) {
          const slice = allData.slice(pat.startIdx, Math.min(pat.endIdx + 1, allData.length));
          const maxP = Math.max(...slice.map((c) => c.high));
          const minP = Math.min(...slice.map((c) => c.low));
          yTop = yFunc(maxP);
          yBot = yFunc(minP);
        }

        ctx.strokeStyle = col;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 3]);
        ctx.strokeRect(x1, yTop, x2 - x1, yBot - yTop);
        ctx.setLineDash([]);

        if (pat.neckline) {
          const ny = yFunc(pat.neckline);
          ctx.strokeStyle = col;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(x1, ny);
          ctx.lineTo(x2 + spacing * 5, ny);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        if (pat.target) {
          const ty = yFunc(pat.target);
          ctx.strokeStyle = "rgba(255,215,0,0.7)";
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 4]);
          ctx.beginPath();
          ctx.moveTo(x2, ty);
          ctx.lineTo(x2 + spacing * 8, ty);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = "rgba(255,215,0,0.85)";
          ctx.font = "8px monospace";
          ctx.fillText("⬛ " + (pat.target || 0).toFixed(4), x2 + spacing * 8 + 2, ty + 3);
        }

        const emoji = pat.bias === "bullish" ? "▲" : pat.bias === "bearish" ? "▼" : "◆";
        ctx.fillStyle = col;
        ctx.font = "bold 10px monospace";
        ctx.fillText(emoji + " " + pat.type, x1 + 3, yTop - 5);
      });
    }

    // Candlestick patterns
    if (params.showCandlePatterns !== false && candlePatterns && candlePatterns.length) {
      const byIdx = {};
      candlePatterns.forEach((cp) => {
        if (!isVisible(cp.idx)) return;
        if (!byIdx[cp.idx]) byIdx[cp.idx] = [];
        byIdx[cp.idx].push(cp);
      });

      Object.entries(byIdx).forEach(([idx, pats]) => {
        const i = Number(idx);
        const candle = allData[i];
        if (!candle) return;
        const x = ix(i);
        const strongest = pats.sort((a, b) => b.strength - a.strength)[0];
        const isBull = strongest.bias === "bullish";
        const isNeutral = strongest.bias === "neutral";

        const col = isNeutral
          ? "rgba(220,220,80,0.9)"
          : isBull
          ? "rgba(0,245,150,0.9)"
          : "rgba(255,80,80,0.9)";

        const label = strongest.type;
        const yPos = isBull ? yFunc(candle.low) + 16 : yFunc(candle.high) - 6;

        ctx.fillStyle = col;
        ctx.font = "12px sans-serif";
        ctx.fillText(isBull ? "▲" : isNeutral ? "◆" : "▼", x - 5, yPos + (isBull ? 6 : -6));

        ctx.font = "bold 9px monospace";
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = "rgba(15,15,25,0.75)";
        ctx.fillRect(x - tw / 2 - 2, yPos + (isBull ? 10 : -22), tw + 4, 13);

        ctx.fillStyle = col;
        ctx.fillText(label, x - tw / 2, yPos + (isBull ? 21 : -12));
      });
    }

    // ── 4. live prediction callout on the current candle ──
    if (params.showMarkers !== false) {
      const last = Math.min(startIdx + visLen - 1, allData.length - 1);
      if (last >= 0 && allData[last]) {
        const c = allData[last];
        const x = ix(last);
        const isRise = entry.dir === 'RISE';
        const isFall = entry.dir === 'FALL';
        const pulse = (isRise || isFall) ? 0.5 + u.pulse(700) * 0.5 : 0.5;
        const sz = Math.max(8, spacing * 1.1);
        if (isRise) {
          const yArrow = yFunc(c.high) - sz - 6;
          ctx.save();
          ctx.shadowColor = '#00C851';
          ctx.shadowBlur = 6 + pulse * 8;
          ctx.fillStyle = '#00C851';
          ctx.beginPath();
          ctx.moveTo(x, yArrow - sz);
          ctx.lineTo(x + sz / 2, yArrow);
          ctx.lineTo(x - sz / 2, yArrow);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
          ctx.fillStyle = '#00E876';
          ctx.font = 'bold 9px monospace';
          ctx.textAlign = 'center';
          ctx.fillText('RISE ' + Math.round(entry.pUp * 100) + '%', x, yArrow - sz - 4);
          ctx.textAlign = 'left';
        } else if (isFall) {
          const yArrow = yFunc(c.low) + sz + 6;
          ctx.save();
          ctx.shadowColor = '#FF5470';
          ctx.shadowBlur = 6 + pulse * 8;
          ctx.fillStyle = '#FF5470';
          ctx.beginPath();
          ctx.moveTo(x, yArrow + sz);
          ctx.lineTo(x + sz / 2, yArrow);
          ctx.lineTo(x - sz / 2, yArrow);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
          ctx.fillStyle = '#FF6B7A';
          ctx.font = 'bold 9px monospace';
          ctx.textAlign = 'center';
          ctx.fillText('FALL ' + Math.round((1 - entry.pUp) * 100) + '%', x, yArrow + sz + 12);
          ctx.textAlign = 'left';
        } else if (entry.dir === 'WAIT') {
          ctx.fillStyle = 'rgba(160,170,190,0.9)';
          ctx.font = 'bold 8px monospace';
          ctx.textAlign = 'center';
          const wy = yFunc(c.low) + sz + 8;
          ctx.fillText('WAIT — no clear edge', x, wy);
          ctx.textAlign = 'left';
        }
      }
    }

    // ── 5. entry markers where trades were signalled ──
    if (params.showMarkers !== false && this._signals) {
      for (const sig of this._signals) {
        const i = sig.index;
        if (i < startIdx || i >= startIdx + visLen || !allData[i]) continue;
        const x = ix(i);
        const c = allData[i];
        const sz = Math.max(spacing * 0.9, 8);
        if (sig.side === 'buy') {
          const yBase = yFunc(c.low) + sz + 2;
          ctx.fillStyle = '#00C851';
          ctx.beginPath();
          ctx.moveTo(x, yBase - sz);
          ctx.lineTo(x + sz / 2, yBase);
          ctx.lineTo(x - sz / 2, yBase);
          ctx.closePath();
          ctx.fill();
        } else {
          const yBase = yFunc(c.high) - sz - 2;
          ctx.fillStyle = '#FF6B7A';
          ctx.beginPath();
          ctx.moveTo(x, yBase + sz);
          ctx.lineTo(x + sz / 2, yBase);
          ctx.lineTo(x - sz / 2, yBase);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // ── 6. dashboard panel ──
    if (params.showPanel !== false) {
      this._drawDashboard(ctx, model, entry, params, u, currentTrend, patternRead, structure, playbook);
    }

    ctx.restore();
  },

  _roundedPanel: function (ctx, x, y, w, h, r, fill, stroke, lineWidth) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth || 1; ctx.stroke(); }
  },

  _drawDashboard: function (ctx, model, entry, params, u, currentTrend, patternRead, structure, playbook) {
    const pw = 250, ph = 196;
    const corner = params.panelCorner || 'tl';
    const px = corner.includes('l') ? 10 : ctx.canvas.width - pw - 10;
    const py = corner.includes('t') ? 10 : ctx.canvas.height - ph - 10;

    const isRise = entry.dir === 'RISE';
    const isFall = entry.dir === 'FALL';
    const accent = isRise ? '#00C851' : isFall ? '#FF6B7A' : 'rgba(139,124,255,0.8)';
    const pulse = (isRise || isFall) ? u.pulse(800) : 0;

    const trendLabel = currentTrend > 0 ? 'TREND UP ▲' : currentTrend < 0 ? 'TREND DOWN ▼' : 'TREND FLAT —';
    const trendColor = currentTrend > 0 ? '#00E876' : currentTrend < 0 ? '#FF5470' : 'rgba(160,170,190,0.8)';

    ctx.save();
    ctx.globalAlpha = 0.95;
    this._roundedPanel(ctx, px, py, pw, ph, 10, 'rgba(9,12,20,0.97)', accent, 1);
    ctx.globalAlpha = 1;

    // header
    this._roundedPanel(ctx, px, py, pw, 28, 10, 'rgba(139,124,255,0.10)', null);
    ctx.fillStyle = '#0A0E17';
    ctx.fillRect(px + 1, py + 18, pw - 2, 9);
    const dot = u.pulse(1200);
    ctx.fillStyle = 'rgba(139,124,255,' + (0.55 + dot * 0.45).toFixed(2) + ')';
    ctx.beginPath();
    ctx.arc(px + 13, py + 14, 3 + dot * 1.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#E7ECF5';
    ctx.font = 'bold 11px monospace';
    ctx.fillText('PATTERNPULSE', px + 22, py + 18);
    ctx.fillStyle = trendColor;
    ctx.font = 'bold 8px monospace';
    ctx.fillText(trendLabel, px + pw - 104, py + 18);


    // direction callout
    const callout = entry.dir === 'WAIT' ? 'WAIT' : (isRise ? 'RISE ▲' : 'FALL ▼');
    ctx.fillStyle = accent;
    ctx.font = 'bold 15px monospace';
    ctx.fillText(callout, px + 12, py + 50);
    ctx.fillStyle = 'rgba(200,212,226,0.9)';
    ctx.font = 'bold 10px monospace';
    ctx.fillText('P(up) ' + (entry.pUp * 100).toFixed(0) + '%', px + 12, py + 68);

    // confidence bar
    const barX = px + 12, barY = py + 78, barW = pw - 24, barH = 6;
    ctx.fillStyle = 'rgba(30,35,50,0.9)';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = accent;
    ctx.fillRect(barX, barY, barW * u.clamp(entry.confidence, 0, 1), barH);

    // model stats
    ctx.fillStyle = 'rgba(150,165,185,0.85)';
    ctx.font = '7.5px monospace';
    const win = model.winRate ? (model.winRate * 100).toFixed(0) + '%' : '—';
    ctx.fillText('model win ' + win + ' · trained ' + model.trainN + ' · live ' + (model.liveN || 0), px + 12, py + 96);

    // pattern confluence read
    const pr = patternRead || { score: 0, signals: [] };
    const pbias = pr.score || 0;
    const pbColor = pbias > 0.2 ? '#00E876' : pbias < -0.2 ? '#FF5470' : 'rgba(160,170,190,0.8)';
    ctx.fillStyle = pbColor;
    ctx.font = 'bold 7.5px monospace';
    ctx.fillText('pattern ' + (pbias > 0 ? '+' : '') + Math.round(pbias * 100) + '%', px + 12, py + 108);
    ctx.fillStyle = 'rgba(150,165,185,0.7)';
    ctx.font = '7px monospace';
    const sigTxt = (pr.signals && pr.signals.length ? pr.signals.join(' · ') : 'no edge').slice(0, 30);
    ctx.fillText(sigTxt, px + 66, py + 108);
    if (Math.abs(entry.patternAdj || 0) > 0.001) {
      const adj = entry.patternAdj * 100;
      ctx.fillStyle = adj > 0 ? 'rgba(0,232,118,0.85)' : 'rgba(255,84,112,0.85)';
      ctx.fillText('ML ' + Math.round((entry.rawPUp || entry.pUp) * 100) + '% → ' + Math.round(entry.pUp * 100) + '%' +
        (adj > 0 ? ' (+' : ' (') + Math.round(adj) + ')', px + 12, py + 120);
    }

    // trend readout — how hard the market is trending and whether we ride it
    const ts = (typeof entry.trendScore === 'number') ? entry.trendScore : 0;
    ctx.fillStyle = ts > 0.05 ? '#00E876' : ts < -0.05 ? '#FF5470' : 'rgba(150,165,185,0.85)';
    ctx.font = 'bold 7.5px monospace';
    ctx.fillText('trend ' + (ts > 0 ? '+' : '') + Math.round(ts * 100) + '%' +
      (Math.abs(ts) >= 0.18 ? ' — riding' : ' — flat'), px + 12, py + 134);

    // structure readout — what the drawn zones/smc say right now
    if (structure) {
      const posMap = {
        at_support: ['AT SUPPORT — bounce watch', '#50DC50'],
        at_resistance: ['AT RESISTANCE — reject watch', '#FF5470'],
        breakout_up: ['BREAKOUT ↑ — following', '#00E876'],
        breakdown: ['BREAKDOWN ↓ — following', '#FF5470'],
        mid: ['mid-range — no zone in play', 'rgba(150,165,185,0.85)'],
      };
      const [posTxt, posCol] = posMap[structure.position] || posMap.mid;
      ctx.fillStyle = posCol;
      ctx.font = 'bold 7.5px monospace';
      ctx.fillText(posTxt, px + 12, py + 148);
    }

    // candle playbook readout — the action for the freshest candles
    if (playbook) {
      const pb = playbook;
      const actTxt = pb.action === 'RISE' ? '→ RISE'
        : pb.action === 'FALL' ? '→ FALL'
        : pb.holdEntries ? '→ HOLD (indecision)'
        : '→ no setup';
      const actCol = pb.action === 'RISE' ? '#00E876' : pb.action === 'FALL' ? '#FF5470'
        : pb.holdEntries ? 'rgba(245,166,35,0.9)' : 'rgba(150,165,185,0.85)';
      ctx.fillStyle = actCol;
      ctx.font = 'bold 7.5px monospace';
      const reason = (pb.reasons && pb.reasons.length ? pb.reasons[0] : '').slice(0, 22);
      ctx.fillText('candles ' + actTxt + (reason ? ' · ' + reason : ''), px + 12, py + 160);
    }

    // session footer
    const sPnl = entry.sessionPnl || 0;
    ctx.font = '8px monospace';
    if ((this._tpHit || this._slHit) && params.autoResume !== false && this._pausedAt) {
      const leftMs = Math.max(1, parseInt(params.resumeAfterMin) || 10) * 60000 - (Date.now() - this._pausedAt);
      const leftMin = Math.max(0, Math.ceil(leftMs / 60000));
      ctx.fillStyle = '#FFB84D';
      ctx.fillText((this._tpHit ? 'TAKE PROFIT HIT' : 'STOP LOSS HIT') + ' — $' + sPnl.toFixed(2) +
        ' · resuming in ' + leftMin + 'm', px + 12, py + ph - 10);
    } else if (this._tpHit) {
      ctx.fillStyle = '#FFB84D';
      ctx.fillText('TAKE PROFIT HIT — $' + sPnl.toFixed(2) + ' (restart to resume)', px + 12, py + ph - 10);
    } else if (this._slHit) {
      ctx.fillStyle = '#FF6B7A';
      ctx.fillText('STOP LOSS HIT — $' + sPnl.toFixed(2) + ' (restart to resume)', px + 12, py + ph - 10);
    } else {
      ctx.fillStyle = sPnl >= 0 ? 'rgba(0,200,81,0.9)' : 'rgba(255,107,122,0.9)';
      ctx.fillText('session ' + (sPnl >= 0 ? '+' : '') + '$' + sPnl.toFixed(2) +
        ' · mg step ' + (this._martingaleStep || 0), px + 12, py + ph - 10);
    }

    // lifecycle status — what the bot is doing right now
    const arm = entry.armed;
    ctx.font = 'bold 7.5px monospace';
    if (entry.cooldown > 0) {
      ctx.fillStyle = 'rgba(245,166,35,0.9)';
      ctx.fillText('re-learning… ' + entry.cooldown, px + 12, py + 32);
    } else if (arm) {
      ctx.fillStyle = 'rgba(0,232,118,' + (0.65 + 0.35 * u.pulse(900)).toFixed(2) + ')';
      ctx.fillText('ARMED · ' + String(arm.why).slice(0, 26) + ' → ready', px + 12, py + 32);
    } else {
      ctx.fillStyle = 'rgba(150,165,185,0.85)';
      ctx.fillText('WAITING FOR NEW SETUP', px + 12, py + 32);
    }

    ctx.restore();
  },
})

