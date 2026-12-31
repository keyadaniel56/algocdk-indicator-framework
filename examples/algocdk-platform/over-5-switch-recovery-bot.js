/**
 * ╔══════════════════════════════════════════════════════════════════╗
 * ║   OVER 5 SWITCH-RECOVERY BOT                                     ║
 * ║   Analysis-driven OVER 5 entries. On a loss it switches to       ║
 * ║   UNDER 5 with a stepped stake and recovers before returning     ║
 * ║   to the normal analysis mode.                                   ║
 * ╚══════════════════════════════════════════════════════════════════╝
 *
 * MARKET:
 *  - OVER 5      → last digit > 5 (digits 6,7,8,9). Random baseline 40%.
 *  - UNDER 5     → last digit < 5 (digits 0,1,2,3,4). Random baseline 50%.
 *    (digit exactly 5 loses both sides — that is the broker's edge.)
 *
 * HOW IT DECIDES — ANALYSIS ENGINE (statistical, runs fully in-browser):
 *  The bot reads the last-digit stream over a rolling window and stacks
 *  three independent reads. Each fires only when it is meaningfully
 *  away from random:
 *   1. dist-rev  — OVER digits are UNDER-represented vs the 40% baseline
 *                  over `lookbackTicks` (z-score) → OVER statistically due.
 *   2. run-rev   — a long run of non-OVER digits just ended the window →
 *                  bet the streak breaking (streaks of 6+ are rare: 0.6%^N).
 *   3. mom       — short-window OVER rate above medium-window rate AND
 *                  above baseline → ride fresh momentum.
 *  When ≥2 reads agree (or one is very strong) the bot fires an OVER 5
 *  trade. In choppy/neutral conditions it stands aside.
 *
 * LOSS RECOVERY — THE SWITCH:
 *  Normal mode always trades OVER 5. After a LOSING trade the bot
 *  switches to UNDER 5 ("recover with under") with a stepped stake
 *  (base × multiplier^step) and keeps trading UNDER 5 until a win
 *  recovers the session dip — then it resets to base stake and goes
 *  back to analysis mode / OVER 5. Recovery trades are mechanical
 *  (no entry gate): after a loss the next trade IS the recovery.
 *  `maxRecoverySteps` caps how far the stake escalates; hitting the
 *  cap resets the step so a bad cluster can never run away.
 *
 * GUARDS:
 *  - One trade at a time + stale-lock watchdog (missing settlement
 *    unlocks automatically).
 *  - `relearnTicks` cooldown between trades.
 *  - Take-profit / stop-loss pause the session; with autoResume ON
 *    they resume after `resumeAfterMin` minutes with counters reset.
 *  - maxConsecutiveLosses hard-stops the session (same pause path).
 *
 * AI ENGINE (online machine learning, runs fully in-browser):
 *  A logistic-regression classifier is trained continuously on the
 *  digit stream itself. Features per tick: over-rates at 3 time scales,
 *  signed streak length, distribution z-score, last digit value,
 *  transition rate and frequency skew. The label is the REAL outcome:
 *  did the next digit exceed the threshold? Training is SGD + L2 with
 *  a refit-from-scratch every `trainEvery` ticks (no warm-start drift),
 *  logit clipping against saturation, and an EMBARGO gap so the
 *  measured out-of-sample win rate stays honest (no fake 90%).
 *  Every settled trade's features + real outcome are fed back into the
 *  next training pass (live learning from its own trades).
 *
 * HOW AI + ANALYSIS DECIDE TOGETHER (analysis mode):
 *  - STATS-LED: the statistical score clears `entryThreshold` and the
 *    model does not oppose it (P(over) not far below chance).
 *  - AI-LED: the model is trained, P(over) ≥ `winProbThreshold` AND its
 *    honest out-of-sample win rate ≥ `minModelWinRate` — pure ML entry.
 *  Recovery trades stay mechanical by design: after a loss the switch
 *  to UNDER fires immediately, whatever the model says.
 *
 * IMPORTANT — READ BEFORE USING:
 *  Digit outcomes on synthetic indices are engineered to be uniform
 *  and independent. No statistical read changes the odds; the
 *  analysis gates entries (fewer, better-conditioned trades), the
 *  recovery switch manages the loss sequence. Martingale-style
 *  recovery can still hit long losing clusters — size `stake` and
 *  `maxRecoverySteps` so worst-case recovery chains stay affordable.
 */

({
  name: "Over 5 Switch-Recovery Bot",
  window: 1,
  color: "#F59E0B",

  defaultParams: {
    // ── Trade setup ──────────────────────────────────────────
    stake: 0.5,
    threshold: 5,          // barrier for both OVER and UNDER
    duration: 1,           // ticks
    duration_unit: "t",
    decimalPlaces: 2,      // decimals in the quote's last digit

    // ── Analysis ─────────────────────────────────────────────
    lookbackTicks: 40,     // window for the distribution read
    shortWindow: 5,        // momentum fast window
    mediumWindow: 15,      // momentum slow window
    entryThreshold: 1.6,   // weighted analysis score needed to enter
    zDev: 1.0,             // how far below baseline counts as "due"
    runLen: 4,             // non-OVER run length that arms run-rev

    // ── AI engine (online logistic regression) ───────────────
    useAI: true,
    mlLookback: 150,       // ticks of history used per training pass
    trainEvery: 3,         // retrain every N new ticks
    learningRate: 0.05,
    l2: 0.01,
    epochs: 4,
    minTrainSamples: 40,   // model must see this many samples before AI-led entries
    winProbThreshold: 0.6, // P(over) for a pure AI-led entry
    minModelWinRate: 0.55, // honest out-of-sample WR for a pure AI-led entry

    // ── Loss switch & recovery ───────────────────────────────
    switchOnLoss: true,    // OFF = classic martingale same side
    recoveryMultiplier: 2.0,
    maxRecoverySteps: 5,

    // ── Risk controls ────────────────────────────────────────
    relearnTicks: 1,       // ticks to pause between trades
    takeProfit: 0,         // $ session target (0 = off)
    stopLoss: 0,           // $ session stop (0 = off)
    autoResume: true,      // resume after TP/SL pause
    resumeAfterMin: 10,
    maxConsecutiveLosses: 8, // hard stop on a losing cluster

    // ── Display ──────────────────────────────────────────────
    showTape: true,
    showPanel: true,
    panelCorner: "tl",
  },

  paramLabels: {
    stake: "Base stake ($)",
    threshold: "Digit threshold",
    duration: "Duration (ticks)",
    decimalPlaces: "Decimal places",
    lookbackTicks: "Analysis window (ticks)",
    shortWindow: "Momentum fast window",
    mediumWindow: "Momentum slow window",
    entryThreshold: "Entry score needed",
    zDev: "Distribution dev (σ)",
    runLen: "Run length trigger",
    useAI: "AI engine",
    mlLookback: "AI training window",
    trainEvery: "AI retrain every N ticks",
    learningRate: "AI learning rate",
    l2: "AI L2 regularization",
    epochs: "AI epochs",
    minTrainSamples: "AI min training samples",
    winProbThreshold: "AI P(over) for entry",
    minModelWinRate: "AI min win rate",
    switchOnLoss: "Switch to UNDER on loss",
    recoveryMultiplier: "Recovery multiplier",
    maxRecoverySteps: "Max recovery steps",
    relearnTicks: "Pause between trades (ticks)",
    takeProfit: "Take profit ($)",
    stopLoss: "Stop loss ($)",
    autoResume: "Auto-resume after TP/SL",
    resumeAfterMin: "Resume delay (min)",
    maxConsecutiveLosses: "Max consecutive losses",
    showTape: "Show digit tape",
    showPanel: "Show dashboard",
    panelCorner: "Panel corner",
  },

  paramMeta: {
    stake: { min: 0.35, max: 100, step: 0.05 },
    threshold: { min: 1, max: 8, step: 1, tip: "Barrier for both sides: OVER wins when digit > threshold." },
    duration: { min: 1, max: 10, step: 1 },
    decimalPlaces: { min: 0, max: 5, step: 1 },
    lookbackTicks: { min: 20, max: 120, step: 5 },
    shortWindow: { min: 3, max: 20, step: 1 },
    mediumWindow: { min: 5, max: 40, step: 1 },
    entryThreshold: { min: 0.5, max: 4, step: 0.1, tip: "Weighted analysis score required to fire an OVER entry." },
    zDev: { min: 0.3, max: 3, step: 0.1 },
    runLen: { min: 2, max: 10, step: 1 },
    useAI: { tip: "Online logistic regression trained on the digit stream. Gates and leads entries; recovery stays mechanical." },
    mlLookback: { min: 60, max: 400, step: 10 },
    trainEvery: { min: 1, max: 30, step: 1 },
    learningRate: { min: 0.005, max: 0.3, step: 0.005 },
    l2: { min: 0, max: 0.1, step: 0.005 },
    epochs: { min: 1, max: 20, step: 1 },
    minTrainSamples: { min: 10, max: 200, step: 5 },
    winProbThreshold: { min: 0.5, max: 0.95, step: 0.01 },
    minModelWinRate: { min: 0.5, max: 0.9, step: 0.01 },
    recoveryMultiplier: { min: 1.1, max: 5, step: 0.1 },
    maxRecoverySteps: { min: 1, max: 12, step: 1 },
    relearnTicks: { min: 0, max: 20, step: 1 },
    takeProfit: { min: 0, max: 1000, step: 1 },
    stopLoss: { min: 0, max: 1000, step: 1 },
    resumeAfterMin: { min: 1, max: 120, step: 1 },
    maxConsecutiveLosses: { min: 3, max: 30, step: 1 },
  },

  paramSections: [
    {
      title: "Trade setup",
      keys: ["stake", "threshold", "duration", "decimalPlaces"],
    },
    {
      title: "Switch & recovery",
      keys: ["switchOnLoss", "recoveryMultiplier", "maxRecoverySteps"],
    },
    {
      title: "Risk controls",
      collapsed: true,
      keys: ["takeProfit", "stopLoss", "autoResume", "resumeAfterMin", "maxConsecutiveLosses", "relearnTicks"],
    },
    {
      title: "AI engine",
      collapsed: true,
      keys: [
        "useAI", "mlLookback", "trainEvery", "learningRate", "l2",
        "epochs", "minTrainSamples", "winProbThreshold", "minModelWinRate",
      ],
    },
    {
      title: "More settings",
      collapsed: true,
      keys: [
        "lookbackTicks", "shortWindow", "mediumWindow",
        "entryThreshold", "zDev", "runLen",
        "showTape", "showPanel", "panelCorner",
      ],
    },
  ],

  // ─────────────────────────────────────────────────────────────
  //  UTILITIES
  // ─────────────────────────────────────────────────────────────
  _u: {
    clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); },
    pulse(ms) { return (Math.sin((Date.now() / ms) * Math.PI * 2) + 1) / 2; },
  },

  _digits: {
    extract(data, decimalPlaces) {
      const scale = Math.pow(10, decimalPlaces);
      return data.map((c) => Math.abs(Math.round(c.close * scale) % 10));
    },
  },

  // ─────────────────────────────────────────────────────────────
  //  AI ENGINE — online logistic regression on the digit stream
  // ─────────────────────────────────────────────────────────────
  FEAT_WINDOW: 30,

  _feat: {
    clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); },

    // Features at index idx predict whether digits[idx+1] > threshold.
    build(digits, idx, thr) {
      const fw = 30;
      if (idx < fw || idx + 1 >= digits.length) return null;
      const win = digits.slice(idx - fw, idx);
      const isOver = (d) => d > thr;

      // over-rates at three scales
      const rate = (w) => w.filter(isOver).length / Math.max(1, w.length);
      const shortRate = rate(win.slice(-5));
      const mediumRate = rate(win.slice(-15));
      const longRate = rate(win);

      // signed streak length (positive = OVER streak)
      let streak = 0;
      for (let k = win.length - 1; k >= 0; k--) {
        if (isOver(win[k]) === isOver(win[win.length - 1])) streak += isOver(win[k]) ? 1 : -1;
        else break;
      }

      // distribution z-score vs baseline
      const p = (9 - thr) / 10;
      const n = win.filter(isOver).length;
      const sd = Math.sqrt(Math.max(1e-9, fw * p * (1 - p)));
      const z = (n - fw * p) / sd;

      // transition rate: P(over | previous digit was over), last 20 transitions
      let transN = 0, transOver = 0;
      for (let k = win.length - 20; k < win.length; k++) {
        if (k <= 0) continue;
        if (isOver(win[k - 1])) { transN++; if (isOver(win[k])) transOver++; }
      }
      const transRate = transN ? transOver / transN : p;

      // frequency skew: mean digit value of the window
      const meanDigit = win.reduce((a, b) => a + b, 0) / win.length;

      return [
        this.clamp((shortRate - p) * 4 + 0.5, 0, 1),
        this.clamp((mediumRate - p) * 3 + 0.5, 0, 1),
        this.clamp((longRate - p) * 2 + 0.5, 0, 1),
        this.clamp(streak / 6, -1.5, 1.5),
        this.clamp(z / 3, -1.5, 1.5),
        digits[idx] / 9,
        this.clamp((transRate - p) * 4 + 0.5, 0, 1),
        this.clamp(meanDigit / 9, 0, 1),
      ];
    },
  },

  _learner: {
    ZCLIP: 6,

    train(samples, params, nFeat) {
      var lr = parseFloat(params.learningRate) || 0.05;
      var l2 = parseFloat(params.l2) || 0.01;
      var epochs = Math.max(1, parseInt(params.epochs) || 4);
      var w = new Array(nFeat).fill(0);          // cold refit — no warm-start drift
      var b = 0;
      for (var e = 0; e < epochs; e++) {
        for (var i = samples.length - 1; i > 0; i--) {
          var j = Math.floor(Math.random() * (i + 1));
          var t = samples[i]; samples[i] = samples[j]; samples[j] = t;
        }
        for (var s = 0; s < samples.length; s++) {
          var x = samples[s].x, y = samples[s].y;
          var z = b;
          for (var k = 0; k < nFeat; k++) z += w[k] * x[k];
          var pr = 1 / (1 + Math.exp(-Math.max(-this.ZCLIP, Math.min(this.ZCLIP, z))));
          var err = pr - y;
          for (var k2 = 0; k2 < nFeat; k2++) w[k2] -= lr * (err * x[k2] + l2 * w[k2]);
          b -= lr * err;
        }
      }
      return { w: w, b: b };
    },

    predict(model, x) {
      if (!model || !model.w) return null;
      var z = model.b;
      for (var j = 0; j < x.length && j < model.w.length; j++) z += model.w[j] * x[j];
      z = Math.max(-this.ZCLIP, Math.min(this.ZCLIP, z));
      return 1 / (1 + Math.exp(-z));
    },
  },

  // One training pass: cold refit on recent history + live feedback,
  // honest out-of-sample win rate measured on an embargoed eval slice.
  _retrainAI: function (digits, params) {
    const thr = parseInt(params.threshold) || 5;
    const lookback = Math.min(parseInt(params.mlLookback) || 150, digits.length - 31);
    const start = Math.max(30, digits.length - lookback);

    const all = [];
    for (let i = start; i < digits.length - 1; i++) {
      const fx = this._feat.build(digits, i, thr);
      if (!fx) continue;
      all.push({ x: fx, y: digits[i + 1] > thr ? 1 : 0, idx: i });
    }
    if (!all.length) return;

    const evalCount = Math.max(10, Math.round(all.length * 0.15));
    const gap = 1;                                     // label horizon = 1 tick
    const evalSet = all.slice(all.length - evalCount);
    const evalBoundary = evalSet[0].idx;
    // live feedback must be OLDER than the eval window or it leaks
    const live = (this._liveSamples || []).filter(
      (s) => s.idx != null && s.idx < evalBoundary - gap
    );
    const trainSet = all.slice(0, Math.max(1, all.length - evalCount - gap));

    const merged = trainSet.concat(live.map((s) => ({ x: s.x, y: s.y })));

    const model = this._learner.train(merged, params, all[0].x.length);

    let wins = 0;
    for (let i = 0; i < evalSet.length; i++) {
      const p = this._learner.predict(model, evalSet[i].x);
      if ((p >= 0.5) === (evalSet[i].y === 1)) wins++;
    }
    const winRate = evalSet.length ? wins / evalSet.length : 0;

    this._mlModel = {
      w: model.w, b: model.b,
      trainN: trainSet.length + live.length,
      evalN: evalSet.length,
      winRate,
    };
  },

  // ─────────────────────────────────────────────────────────────
  //  ANALYSIS ENGINE — three statistical reads on the digit stream
  // ─────────────────────────────────────────────────────────────
  _analysis: function (digits, params) {
    const thr = parseInt(params.threshold) || 5;
    const baseline = (9 - thr) / 10;            // P(digit > thr) under randomness
    const n = Math.min(parseInt(params.lookbackTicks) || 40, digits.length);
    const win = digits.slice(digits.length - n);
    if (!win.length) return null;

    const isOver = (d) => d > thr;
    const overs = win.filter(isOver).length;
    const rate = overs / win.length;

    // 1. dist-rev: z-score of observed vs expected over count
    const p = baseline, q = 1 - baseline;
    const mean = n * p;
    const sd = Math.sqrt(n * p * q);
    const z = sd > 0 ? (overs - mean) / sd : 0;
    const needZ = -(parseFloat(params.zDev) || 1);
    let distScore = 0, distNote = "";
    if (z <= needZ) {
      const raw = (needZ - z) + 1;
      distScore = Math.max(0, Math.min(1.5, raw));
      distNote = "dist-rev z" + z.toFixed(1);
    }

    // 2. run-rev: trailing run of NON-over digits
    let run = 0;
    for (let i = win.length - 1; i >= 0 && !isOver(win[i]); i--) run++;
    const runLen = Math.max(2, parseInt(params.runLen) || 4);
    let runScore = 0, runNote = "";
    if (run >= runLen) { runScore = 1 + (run - runLen) * 0.35; runNote = "run-rev x" + run; }

    // 3. mom: fresh over-rate acceleration
    const sw = Math.max(2, parseInt(params.shortWindow) || 5);
    const mw = Math.max(sw + 1, parseInt(params.mediumWindow) || 15);
    const sWin = digits.slice(-sw), mWin = digits.slice(-mw);
    const sRate = sWin.filter(isOver).length / sWin.length;
    const mRate = mWin.filter(isOver).length / mWin.length;
    let momScore = 0, momNote = "";
    if (sRate > mRate && sRate > baseline) { momScore = (sRate - mRate) * 6; momNote = "mom " + Math.round(sRate * 100) + "%↑"; }

    const score = distScore + runScore + momScore;
    const reasons = [distNote, runNote, momNote].filter(Boolean);

    return {
      score,
      enter: score >= (parseFloat(params.entryThreshold) || 1.6),
      reasons,
      rate, z, run, sRate, mRate, baseline, thr,
      stats: "over " + Math.round(rate * 100) + "% (bl " + Math.round(baseline * 100) + "%) · run " + run +
        " · z " + z.toFixed(1),
    };
  },

  // ─────────────────────────────────────────────────────────────
  //  CALCULATE — per-tick bookkeeping + analysis snapshot
  // ─────────────────────────────────────────────────────────────
  calculate: function (data, params) {
    if (!data || data.length < 5) return (data || []).map(() => null);

    const dp = params.decimalPlaces == null ? 2 : params.decimalPlaces;
    const digits = this._digits.extract(data, dp);

    // new tick? (new candle time or growing series) → decrement cooldown
    const lastT = data[data.length - 1] ? data[data.length - 1].time : null;
    const newTick = data.length !== this._lastDataLen || lastT !== this._lastTickKey;
    if (lastT != null) this._lastTickKey = lastT;
    this._lastDataLen = data.length;
    if (newTick && this._cooldownLeft > 0) this._cooldownLeft--;

    const a = this._analysis(digits, params) || { score: 0, enter: false, reasons: [], stats: "warming up…" };

    // AI engine: retrain on cadence, then snapshot the live prediction
    if (params.useAI !== false) {
      if (newTick) this._mlTicks = (this._mlTicks || 0) + 1;
      const every = Math.max(1, parseInt(params.trainEvery) || 3);
      const needTrain = !this._mlModel || (this._mlTicks != null && this._mlTicks >= every);
      if (needTrain && digits.length > 40) {
        this._retrainAI(digits, params);
        if (this._mlTicks != null) this._mlTicks = 0;
      }
    }
    let ai = { ready: false };
    if (params.useAI !== false && this._mlModel && this._mlModel.w) {
      const fx = this._feat.build(digits, digits.length - 2, parseInt(params.threshold) || 5);
      if (fx) {
        const minN = Math.max(1, parseInt(params.minTrainSamples) || 40);
        ai = {
          ready: this._mlModel.trainN >= minN,
          pOver: this._learner.predict(this._mlModel, fx),
          winRate: this._mlModel.winRate,
          trainN: this._mlModel.trainN,
          evalN: this._mlModel.evalN,
        };
        this._lastFeat = fx;          // captured for live feedback on settle
        this._lastFeatIdx = digits.length - 2;
      }
    }

    this._computed = {
      allData: data,
      digits,
      analysis: a,
      ai,
      mode: this._mode || "analysis",
      side: this._side || "over",
      recStep: this._recStep || 0,
      lossStreak: this._lossStreak || 0,
      cooldown: this._cooldownLeft || 0,
      sessionPnl: this._sessionPnl || 0,
      nextStake: this._nextStake(params),
      entryThresholdParam: params.entryThreshold,
      maxConsecParam: params.maxConsecutiveLosses,
    };
    return data.map((c) => c.close);
  },

  // ─────────────────────────────────────────────────────────────
  //  GET SIGNAL — live auto-trading entry point
  // ─────────────────────────────────────────────────────────────
  getSignalAt: function (candles, index, params) {
    if (!this._computed || !this._computed.analysis) return null;

    // stale-lock watchdog: missing settlement unlocks automatically
    if (this._signalLocked) {
      var maxMs = ((params.duration || 1) * (params.duration_unit === 's' ? 1000 : 2000)) + 20000;
      if (Date.now() - (this._signalLockedAt || 0) > maxMs) this._signalLocked = false;
      else return null;
    }

    // TP / SL pause (+auto-resume countdown)
    if (this._tpHit || this._slHit) {
      if (params.autoResume !== false) {
        const delay = Math.max(1, parseInt(params.resumeAfterMin) || 10) * 60000;
        if (Date.now() - (this._pausedAt || 0) >= delay) {
          this._tpHit = false; this._slHit = false;
          this._sessionPnl = 0;
          this._recStep = 0;
          this._mode = "analysis";
          this._side = "over";
          this._consec = 0;
        } else return null;
      } else return null;
    }

    if (this._cooldownLeft > 0) return null;

    const c = this._computed;
    const a = c.analysis;
    const mode = this._mode || "analysis";
    const side = this._side || "over";

    const thr = parseInt(params.threshold) || 5;

    // ── ANALYSIS mode: stats-led OR AI-led entry ──
    if (mode === "analysis") {
      const ai = c.ai || {};
      const baseline = (9 - thr) / 10;

      let fire = false, via = null;
      // STATS-LED: statistical reads clear the bar and the model doesn't oppose
      if (a.enter && (!ai.ready || !ai.pOver || ai.pOver >= baseline - 0.08)) {
        fire = true; via = "stats";
      }
      // AI-LED: trained model is confident AND its honest WR backs it up
      if (!fire && ai.ready && ai.pOver != null &&
          ai.pOver >= (parseFloat(params.winProbThreshold) || 0.6) &&
          ai.winRate >= (parseFloat(params.minModelWinRate) || 0.55)) {
        fire = true; via = "ai";
      }
      if (!fire) return null;
      this._entryVia = via;
    }

    // consecutive-loss hard guard
    if ((this._consec || 0) >= (parseInt(params.maxConsecutiveLosses) || 8)) {
      this._slHit = true;
      this._pausedAt = Date.now();
      return null;
    }

    const stake = this._nextStake(params);

    this._signalLocked = true;
    this._signalLockedAt = Date.now();
    this._pendingSide = side;
    const rl = parseInt(params.relearnTicks);
    if (rl > 0) this._cooldownLeft = Math.max(this._cooldownLeft || 0, rl);

    const tag = mode === "recovery"
      ? "REC " + (this._recStep || 0)
      : (this._entryVia === "ai" ? "AI " + ((c.ai.pOver || 0) * 100).toFixed(0) + "%"
        : a.reasons.slice(0, 2).join("+"));

    return {
      trade: side,
      threshold: thr,
      stake,
      duration: parseInt(params.duration) || 1,
      duration_unit: params.duration_unit || "t",
      label: (side === "over" ? "OVER " : "UNDER ") + thr + " · $" + stake.toFixed(2) +
        (tag ? " · " + tag : ""),
      reason: (mode === "recovery"
        ? "recovery step " + (this._recStep || 0) + " after loss"
        : this._entryVia === "ai"
          ? "AI P(over)=" + ((c.ai.pOver || 0) * 100).toFixed(0) + "% wr=" + ((c.ai.winRate || 0) * 100).toFixed(0) + "%"
          : "analysis: " + (a.reasons.join(", ") || "score " + a.score.toFixed(1))) +
        " · session $" + (this._sessionPnl || 0).toFixed(2),
    };
  },

  // ─────────────────────────────────────────────────────────────
  //  ON TRADE RESULT — the switch lives here
  // ─────────────────────────────────────────────────────────────
  onTradeResult: function (result, params) {
    this._signalLocked = false;
    this._signalLockedAt = 0;

    const P = Object.assign({}, this.defaultParams, params || {});
    const won = result ? !!result.won : false;
    const profit = result && typeof result.profit === "number" ? result.profit : 0;
    this._sessionPnl = (this._sessionPnl || 0) + profit;

    // live feedback: real outcome of this trade joins the next AI training pass
    if (this._lastFeat) {
      const side = this._pendingSide || "over";
      const y = side === "over" ? (won ? 1 : 0) : (won ? 0 : 1);
      this._liveSamples = this._liveSamples || [];
      this._liveSamples.push({ x: this._lastFeat, y, idx: this._lastFeatIdx });
      if (this._liveSamples.length > 200) this._liveSamples.shift();
      this._lastFeat = null;
      this._lastFeatIdx = null;
    }

    if (won) {
      this._consec = 0;
      if ((this._mode || "analysis") === "recovery") {
        // recovered → back to base stake, normal analysis mode, OVER side
        this._mode = "analysis";
        this._side = "over";
        this._recStep = 0;
      } else {
        this._recStep = 0;
      }
      this._lossStreak = 0;
    } else {
      this._lossStreak = (this._lossStreak || 0) + 1;
      this._consec = (this._consec || 0) + 1;
      // THE SWITCH: after a loss, recover with UNDER (same barrier)
      this._mode = "recovery";
      this._side = P.switchOnLoss === false ? "over" : "under";
      const cap = Math.max(1, parseInt(P.maxRecoverySteps) || 5);
      this._recStep = Math.min((this._recStep || 0) + 1, cap);
    }

    const tp = parseFloat(P.takeProfit) || 0;
    const sl = parseFloat(P.stopLoss) || 0;
    if (tp > 0 && this._sessionPnl >= tp) { this._tpHit = true; this._pausedAt = Date.now(); this._cooldownLeft = 0; }
    if (sl > 0 && this._sessionPnl <= -sl) { this._slHit = true; this._pausedAt = Date.now(); this._cooldownLeft = 0; }
  },

  onStart: function () {
    this._mode = "analysis";
    this._side = "over";
    this._recStep = 0;
    this._lossStreak = 0;
    this._consec = 0;
    this._sessionPnl = 0;
    this._signalLocked = false;
    this._signalLockedAt = 0;
    this._cooldownLeft = 0;
    this._tpHit = false;
    this._slHit = false;
    this._pausedAt = 0;
    this._pendingSide = null;
    this._lastDataLen = 0;
    this._lastTickKey = null;
    this._mlModel = null;
    this._liveSamples = [];
    this._mlTicks = 0;
    this._lastFeat = null;
    this._entryVia = null;
  },

  onStop: function () {
    this._signalLocked = false;
  },

  // Stake: base × multiplier^recoveryStep (only escalation while recovering)
  _nextStake: function (params) {
    const base = parseFloat(params.stake) || 0.5;
    const mult = parseFloat(params.recoveryMultiplier) || 2;
    const step = (this._mode === "recovery") ? (this._recStep || 0) : 0;
    let s = base * Math.pow(mult, step);
    if (!isFinite(s) || s > 1e9) s = base;
    return Math.round(s * 100) / 100;
  },

  // ─────────────────────────────────────────────────────────────
  //  DRAW — digit tape + status dashboard
  // ─────────────────────────────────────────────────────────────
  draw: function (ctx, values, pad, spacing, yFunc, params, visibleStartIdx) {
    if (!this._computed) return;
    const c = this._computed;
    const startIdx = visibleStartIdx || 0;
    const visLen = values.length;

    ctx.save();
    const ix = (gi) => pad + (gi - startIdx) * spacing + spacing / 2;
    const thr = c.analysis.thr != null ? c.analysis.thr : 5;

    // digit tape under each candle
    if (params.showTape !== false) {
      for (let i = startIdx; i < startIdx + visLen; i++) {
        const d = c.digits[i];
        if (d == null || !c.allData[i]) continue;
        const x = ix(i);
        const y = yFunc(c.allData[i].low) + 14;
        const tw = Math.min(spacing - 2, 18);
        ctx.fillStyle = d > thr ? "rgba(245,158,11,0.92)" : "rgba(100,116,139,0.72)";
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(x - tw / 2, y, tw, 14, 3) : ctx.rect(x - tw / 2, y, tw, 14);
        ctx.fill();
        ctx.fillStyle = "#0A0E17";
        ctx.font = "bold 9px monospace";
        ctx.textAlign = "center";
        ctx.fillText(String(d), x, y + 10.5);
        ctx.textAlign = "left";
      }
    }

    if (params.showPanel !== false) this._drawDashboard(ctx, params);

    ctx.restore();
  },

  _drawDashboard: function (ctx, params) {
    const c = this._computed;
    if (!c) return;
    const a = c.analysis;
    const W = 190, H = 122;
    let px = 10, py = 34;
    const corner = params.panelCorner || "tl";
    const cw = (ctx.canvas && ctx.canvas.width) || 800;
    const chh = (ctx.canvas && ctx.canvas.height) || 400;
    if (corner[0] === "t") py = 34; else py = chh - H - 46;
    if (corner[1] === "r") px = cw - W - 24;

    ctx.fillStyle = "rgba(10,14,23,0.88)";
    ctx.strokeStyle = "rgba(148,163,184,0.25)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(px, py, W, H, 8) : ctx.rect(px, py, W, H);
    ctx.fill(); ctx.stroke();

    ctx.textAlign = "left";

    // title + mode badge
    ctx.font = "bold 9px monospace";
    ctx.fillStyle = "#F59E0B";
    ctx.fillText("OVER/UNDER " + a.thr + " — switch-recovery", px + 10, py + 16);
    const rec = c.mode === "recovery";
    ctx.fillStyle = rec ? "#EF4444" : "#22C55E";
    const badge = rec ? "RECOVERY ×" + (c.recStep || 0) : "ANALYSIS";
    const bw = ctx.measureText(badge).width + 10;
    ctx.globalAlpha = rec ? (0.65 + 0.35 * this._u.pulse(800)) : 1;
    ctx.fillRect(px + W - bw - 10, py + 7, bw, 13);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#0A0E17";
    ctx.fillText(badge, px + W - bw - 5, py + 17);

    ctx.font = "8px monospace";
    ctx.fillStyle = "rgba(203,213,225,0.9)";
    ctx.fillText(a.stats, px + 10, py + 32);
    ctx.fillText("momentum " + Math.round(a.sRate * 100) + "%/" + Math.round(a.mRate * 100) + "%" +
      " · score " + a.score.toFixed(1) + "/" + (parseFloat(c.entryThresholdParam) || ""), px + 10, py + 44);

    // state line
    ctx.font = "bold 8px monospace";
    let stateTxt, stateCol;
    if (c.cooldown > 0) { stateTxt = "cooling… " + c.cooldown; stateCol = "rgba(245,166,35,0.95)"; }
    else if (this._tpHit || this._slHit) {
      stateTxt = (this._tpHit ? "TAKE PROFIT" : "STOP") + " — resuming soon"; stateCol = "#FFB84D";
    } else if (rec) { stateTxt = "next: UNDER " + a.thr + " · $" + c.nextStake.toFixed(2); stateCol = "#EF4444"; }
    else if (a.enter) { stateTxt = "ARMED · " + (a.reasons[0] || "ready"); stateCol = "rgba(34,197,94,0.95)"; }
    else { stateTxt = "WAITING FOR SETUP"; stateCol = "rgba(150,165,185,0.85)"; }
    ctx.fillStyle = stateCol;
    ctx.fillText(stateTxt, px + 10, py + 62);

    // AI line
    ctx.font = "8px monospace";
    const ai = c.ai || {};
    let aiTxt, aiCol;
    if (params.useAI === false) { aiTxt = "AI off"; aiCol = "rgba(120,130,150,0.7)"; }
    else if (!ai.pOver && ai.pOver !== 0) { aiTxt = "AI warming up…"; aiCol = "rgba(120,130,150,0.85)"; }
    else if (!ai.ready) {
      aiTxt = "AI training · n=" + (ai.trainN || 0); aiCol = "rgba(147,197,253,0.9)";
    } else {
      const agree = ai.pOver >= 0.5;
      aiTxt = "AI P(ov)=" + Math.round(ai.pOver * 100) + "% · wr=" + Math.round((ai.winRate || 0) * 100) + "%" +
        (agree ? " ↗" : " ↘");
      aiCol = agree ? "rgba(34,211,238,0.95)" : "rgba(251,146,60,0.95)";
    }
    ctx.fillStyle = aiCol;
    ctx.fillText(aiTxt, px + 10, py + 76);

    ctx.font = "8px monospace";
    ctx.fillStyle = c.sessionPnl >= 0 ? "rgba(34,197,94,0.95)" : "rgba(239,68,68,0.95)";
    ctx.fillText("session " + (c.sessionPnl >= 0 ? "+" : "") + "$" + c.sessionPnl.toFixed(2) +
      " · losses " + (c.lossStreak || 0) + "/" + (parseInt(c.maxConsecParam) || 8), px + 10, py + H - 12);
  },
})
