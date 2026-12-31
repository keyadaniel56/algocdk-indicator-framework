/**
 * ╔══════════════════════════════════════════════════════════════════════╗
 * ║          DIGIT ANALYZER BOT v5.0 — AlgoCDK                          ║
 * ║                                                                      ║
 * ║  True Hidden Markov Model engine:                                    ║
 * ║   • 2 hidden states: HIGH-REGIME (digits 5–9) / LOW-REGIME (0–4)    ║
 * ║   • Baum-Welch EM to learn transition & emission probs from data     ║
 * ║   • Forward algorithm for real-time state posterior P(state|obs)     ║
 * ║   • Viterbi path for most-likely regime sequence                     ║
 * ║   • All trade decisions driven by HMM state posteriors               ║
 * ║   • Payout-aware Over/Under threshold selection                      ║
 * ║   • Martingale + cooldown + stop-loss / take-profit                  ║
 * ╚══════════════════════════════════════════════════════════════════════╝
 */
({
  name: 'Digit Analyzer Bot',
  version: '5.0',
  author: 'AlgoCDK',
  description: 'True HMM (Baum-Welch + Forward) digit regime detection — Over/Under, Differs, Matches, Even/Odd',
  hasWindow2: true,

  defaultParams: {
    lookback:      150,
    minConfidence: 60,
    stake:         1,
    duration:      1,
    duration_unit: 't',
    tradeType:     'auto',   // 'auto'|'over_under'|'differs'|'matches'|'even_odd'
    ouThreshold:   4,        // manual threshold (used when adaptive=false)
    digit:         -1,       // -1 = auto for differs/matches
    adaptive:      true,
    minPayout:     0.4,
    martingale:    2.0,
    maxStake:      50,
    stopLoss:      0,
    takeProfit:    0,
    cooldown:      1,
    hmmIterations: 8,        // Baum-Welch EM iterations (more = slower but better)
  },

  // Editable-input metadata for the /app bot setup panel.
  paramLabels: {
    lookback:      "HMM lookback ticks",
    minConfidence: "Min confidence %",
    stake:         "Stake ($)",
    duration:      "Contract duration",
    duration_unit: "Duration unit",
    tradeType:     "Trade type",
    ouThreshold:   "Over/Under threshold",
    digit:         "Target digit (-1=auto)",
    adaptive:      "Adaptive threshold",
    minPayout:     "Min payout ratio",
    martingale:    "Martingale multiplier",
    maxStake:      "Max stake ($)",
    stopLoss:      "Stop loss ($, 0=off)",
    takeProfit:    "Take profit ($, 0=off)",
    cooldown:      "Cooldown (ticks)",
    hmmIterations: "HMM training iterations",
  },
  inputOptions: {
    duration_unit: ["t", "m", "s"],
    tradeType: [
      { value: "auto", label: "Auto (pick best)" },
      { value: "over_under", label: "Over/Under" },
      { value: "differs", label: "Differs" },
      { value: "matches", label: "Matches" },
      { value: "even_odd", label: "Even/Odd" },
    ],
  },
  paramMeta: {
    lookback:      { min: 30, max: 500, step: 5 },
    minConfidence: { min: 50, max: 90, step: 1 },
    stake:         { min: 0.35, max: 100, step: 0.5 },
    duration:      { min: 1, max: 100, step: 1 },
    ouThreshold:   { min: 0, max: 9, step: 1 },
    digit:         { min: -1, max: 9, step: 1 },
    minPayout:     { min: 0.1, max: 1, step: 0.05 },
    martingale:    { min: 1, max: 10, step: 0.1 },
    maxStake:      { min: 1, max: 1000, step: 1 },
    stopLoss:      { min: 0, max: 1000, step: 1 },
    takeProfit:    { min: 0, max: 1000, step: 1 },
    cooldown:      { min: 0, max: 60, step: 1 },
    hmmIterations: { min: 1, max: 30, step: 1 },
  },
  paramSections: [
    { title: "Trade setup", keys: ["stake", "duration", "duration_unit", "martingale"] },
    { title: "Risk controls", keys: ["maxStake", "stopLoss", "takeProfit", "cooldown"] },
    { title: "More settings", collapsed: true, keys: ["lookback", "minConfidence", "tradeType", "ouThreshold", "digit", "adaptive", "minPayout", "hmmIterations"] },
  ],

  // ─── Deriv payout table (profit per $1 stake) ─────────────────────────
  PAYOUTS: {
    even: 0.95, odd: 0.95,
    match: 8.50, differ: 0.04,
    over:  { 2:6.00, 3:2.87, 4:1.51, 5:0.83, 6:0.45, 7:0.23 },
    under: { 3:6.00, 4:2.87, 5:1.51, 6:0.83, 7:0.45, 8:0.23 },
  },

  // ─── State ────────────────────────────────────────────────────────────
  _digits:       [],
  _hmm:          null,   // trained HMM model
  _analysis:     null,
  _signal:       null,
  _currentStake: null,
  _wins:         0,
  _losses:       0,
  _totalPnl:     0,
  _cooldownLeft: 0,

  // ─── Helpers ──────────────────────────────────────────────────────────
  _lastDigit(price) {
    const s = String(price);
    return parseInt(s[s.length - 1]);
  },

  _payout(trade, thresh) {
    if (trade === 'over')  return this.PAYOUTS.over[thresh]  ?? 0;
    if (trade === 'under') return this.PAYOUTS.under[thresh] ?? 0;
    return this.PAYOUTS[trade] ?? 0;
  },

  // ─── TRUE HMM ENGINE ──────────────────────────────────────────────────
  // 2 hidden states:
  //   State 0 = LOW-REGIME  (bias toward digits 0–4)
  //   State 1 = HIGH-REGIME (bias toward digits 5–9)
  //
  // Observations: digits 0–9
  // Parameters:
  //   pi[s]       — initial state probability
  //   A[s][s']    — transition probability P(s'|s)
  //   B[s][d]     — emission probability P(digit d | state s)

  // Initialise HMM parameters with a sensible prior
  _hmmInit() {
    return {
      pi: [0.5, 0.5],
      A:  [[0.85, 0.15], [0.15, 0.85]],   // states are sticky
      B:  [
        // State 0: LOW — digits 0-4 more likely
        [0.14, 0.13, 0.12, 0.11, 0.10, 0.09, 0.09, 0.09, 0.09, 0.04],
        // State 1: HIGH — digits 5-9 more likely
        [0.04, 0.09, 0.09, 0.09, 0.09, 0.10, 0.11, 0.12, 0.13, 0.14],
      ],
    };
  },

  // Forward algorithm — returns alpha[t][s] and scaling factors
  _forward(obs, m) {
    const T = obs.length, S = 2;
    const alpha = [];
    const scale = [];

    // t=0
    let a0 = [m.pi[0] * m.B[0][obs[0]], m.pi[1] * m.B[1][obs[0]]];
    let c0 = a0[0] + a0[1] || 1e-300;
    scale.push(c0);
    alpha.push([a0[0] / c0, a0[1] / c0]);

    for (let t = 1; t < T; t++) {
      const prev = alpha[t - 1];
      const a = [0, 0];
      for (let j = 0; j < S; j++) {
        a[j] = (prev[0] * m.A[0][j] + prev[1] * m.A[1][j]) * m.B[j][obs[t]];
      }
      const c = a[0] + a[1] || 1e-300;
      scale.push(c);
      alpha.push([a[0] / c, a[1] / c]);
    }
    return { alpha, scale };
  },

  // Backward algorithm — returns beta[t][s]
  _backward(obs, m, scale) {
    const T = obs.length, S = 2;
    const beta = new Array(T);
    beta[T - 1] = [1 / scale[T - 1], 1 / scale[T - 1]];

    for (let t = T - 2; t >= 0; t--) {
      const b = [0, 0];
      for (let i = 0; i < S; i++) {
        for (let j = 0; j < S; j++) {
          b[i] += m.A[i][j] * m.B[j][obs[t + 1]] * beta[t + 1][j];
        }
        b[i] /= scale[t];
      }
      beta[t] = b;
    }
    return beta;
  },

  // Baum-Welch EM — trains HMM on digit sequence, returns updated model
  _baumWelch(obs, iterations) {
    const T = obs.length;
    if (T < 15) return this._hmmInit();
    let m = this._hmmInit();

    for (let iter = 0; iter < iterations; iter++) {
      const { alpha, scale } = this._forward(obs, m);
      const beta = this._backward(obs, m, scale);

      // gamma[t][s] = P(state s at t | obs, model)
      const gamma = alpha.map((a, t) => {
        const sum = a[0] * beta[t][0] + a[1] * beta[t][1] || 1e-300;
        return [a[0] * beta[t][0] / sum, a[1] * beta[t][1] / sum];
      });

      // xi[t][i][j] = P(state i at t, state j at t+1 | obs, model)
      const newA = [[0, 0], [0, 0]];
      const gammaSum = [0, 0];
      for (let t = 0; t < T - 1; t++) {
        const denom = (
          alpha[t][0] * (m.A[0][0] * m.B[0][obs[t+1]] * beta[t+1][0] + m.A[0][1] * m.B[1][obs[t+1]] * beta[t+1][1]) +
          alpha[t][1] * (m.A[1][0] * m.B[0][obs[t+1]] * beta[t+1][0] + m.A[1][1] * m.B[1][obs[t+1]] * beta[t+1][1])
        ) || 1e-300;
        for (let i = 0; i < 2; i++) {
          for (let j = 0; j < 2; j++) {
            newA[i][j] += alpha[t][i] * m.A[i][j] * m.B[j][obs[t+1]] * beta[t+1][j] / denom;
          }
          gammaSum[i] += gamma[t][i];
        }
      }

      // Re-estimate A
      for (let i = 0; i < 2; i++) {
        const rowSum = newA[i][0] + newA[i][1] || 1e-300;
        m.A[i] = [newA[i][0] / rowSum, newA[i][1] / rowSum];
      }

      // Re-estimate B
      const newB = [[...new Array(10).fill(0)], [...new Array(10).fill(0)]];
      for (let t = 0; t < T; t++) {
        for (let s = 0; s < 2; s++) {
          newB[s][obs[t]] += gamma[t][s];
        }
      }
      for (let s = 0; s < 2; s++) {
        const rowSum = newB[s].reduce((a, b) => a + b, 0) || 1e-300;
        m.B[s] = newB[s].map(v => Math.max(v / rowSum, 1e-6));
      }

      // Re-estimate pi
      m.pi = [gamma[0][0], gamma[0][1]];
    }

    return m;
  },

  // Base rate for Over/Under T under uniform distribution
  _baseRate(dir, t) {
    if (dir === 'over')  return (9 - t) / 10;   // digits t+1..9
    if (dir === 'under') return t / 10;           // digits 0..t-1
    return 0.1;                                   // single digit
  },

  // Edge = how much HMM probability exceeds the base rate (0 = no edge)
  _edge(hmmProb, baseRate) {
    return Math.max(0, hmmProb - baseRate);
  },

  // Predict next-digit distribution using current state posterior
  // Returns { statePost, nextDigitProb, regime, stateCertainty, overProb, underProb, overEdge, underEdge }
  _hmmPredict(obs, m) {
    if (!obs.length) return null;
    const { alpha } = this._forward(obs, m);
    const last = alpha[alpha.length - 1];

    // Predict next state distribution
    const nextState = [
      last[0] * m.A[0][0] + last[1] * m.A[1][0],
      last[0] * m.A[0][1] + last[1] * m.A[1][1],
    ];

    // Predict next digit distribution
    const nextDigitProb = new Array(10).fill(0);
    for (let d = 0; d < 10; d++) {
      nextDigitProb[d] = nextState[0] * m.B[0][d] + nextState[1] * m.B[1][d];
    }

    // How certain is the HMM about the current state (0=uncertain, 1=certain)
    const stateCertainty = Math.abs(last[0] - last[1]); // 0 when 50/50, 1 when fully committed

    const regime = last[1] > 0.65 ? 'HIGH' : last[0] > 0.65 ? 'LOW' : 'MIXED';

    // Raw probabilities and edges above base rate for each threshold
    const overProb  = {}, underProb  = {};
    const overEdge  = {}, underEdge  = {};
    for (let t = 2; t <= 7; t++) {
      overProb[t]  = nextDigitProb.slice(t + 1).reduce((a, b) => a + b, 0);
      underProb[t] = nextDigitProb.slice(0, t).reduce((a, b) => a + b, 0);
      overEdge[t]  = this._edge(overProb[t],  this._baseRate('over',  t));
      underEdge[t] = this._edge(underProb[t], this._baseRate('under', t));
    }

    return { statePost: last, nextState, nextDigitProb, regime, stateCertainty, overProb, underProb, overEdge, underEdge };
  },


  // ─── Core analysis (uses HMM) ─────────────────────────────────────────
  _analyze(digits, params) {
    if (digits.length < 20) return null;
    const n = digits.length;

    // Basic frequency stats
    const freq = new Array(10).fill(0);
    digits.forEach(d => freq[d]++);
    const pct = freq.map(f => (f / n) * 100);
    const hotDigit  = freq.indexOf(Math.max(...freq));
    const coldDigit = freq.indexOf(Math.min(...freq));

    const evenCount = digits.filter(d => d % 2 === 0).length;
    const oddCount  = n - evenCount;
    const evenPct   = evenCount / n;
    const oddPct    = oddCount  / n;

    // Train HMM on observed digits
    const iters = Math.max(3, Math.min(params.hmmIterations || 8, 20));
    const model = this._baumWelch(digits, iters);
    const pred  = this._hmmPredict(digits, model);

    // Best Over/Under threshold — pick the one with highest edge × payout
    // Edge = HMM probability ABOVE the natural base rate for that threshold
    const minPayout = params.minPayout ?? 0.4;
    let bestThreshold = params.ouThreshold ?? 4;
    let bestScore = 0;
    let bestDirection = 'over';

    if (params.adaptive !== false && pred) {
      for (let t = 2; t <= 7; t++) {
        const ovPay = this._payout('over', t);
        const unPay = this._payout('under', t);
        // Skip thresholds where base rate > 65% — structurally biased, not informative
        const ovBase = this._baseRate('over', t);
        const unBase = this._baseRate('under', t);
        if (ovPay >= minPayout && pred.overEdge[t] > 0.04 && ovBase < 0.65) {
          const score = pred.overEdge[t] * ovPay;
          if (score > bestScore) { bestScore = score; bestThreshold = t; bestDirection = 'over'; }
        }
        if (unPay >= minPayout && pred.underEdge[t] > 0.04 && unBase < 0.65) {
          const score = pred.underEdge[t] * unPay;
          if (score > bestScore) { bestScore = score; bestThreshold = t; bestDirection = 'under'; }
        }
      }
      // If no edge found, fall back to manual threshold
      if (bestScore === 0) bestThreshold = Math.max(2, Math.min(7, params.ouThreshold ?? 4));
    } else {
      bestThreshold = Math.max(2, Math.min(7, params.ouThreshold ?? 4));
    }

    const threshold  = bestThreshold;
    const overCount  = digits.filter(d => d > threshold).length;
    const underCount = digits.filter(d => d < threshold).length;
    const overPct    = overCount  / n;
    const underPct   = underCount / n;

    // Streak
    let streak = 1;
    const streakDigit = digits[n - 1];
    for (let i = n - 2; i >= 0; i--) {
      if (digits[i] === streakDigit) streak++; else break;
    }
    let ouStreak = 1;
    const lastOu = digits[n - 1] > threshold ? 'over' : digits[n - 1] < threshold ? 'under' : 'equal';
    for (let i = n - 2; i >= 0; i--) {
      const ou = digits[i] > threshold ? 'over' : digits[i] < threshold ? 'under' : 'equal';
      if (ou === lastOu) ouStreak++; else break;
    }

    const entropy = -pct.reduce((s, p) => {
      const pp = p / 100;
      return s + (pp > 0 ? pp * Math.log2(pp) : 0);
    }, 0);
    const predictability = Math.max(0, (1 - entropy / Math.log2(10)) * 100);

    return {
      freq, pct, n,
      hotDigit, coldDigit,
      hotPct: pct[hotDigit], coldPct: pct[coldDigit],
      evenCount, oddCount, evenPct, oddPct,
      overCount, underCount, overPct, underPct,
      threshold, bestDirection, bestScore,
      streak, streakDigit, ouStreak, lastOu,
      recent: digits.slice(-10),
      predictability,
      hmm: pred,   // full HMM prediction object
      model,
    };
  },

  // ─── Signal generation — all decisions from HMM edge above base rate ─
  _generateSignal(a, params) {
    if (!a || !a.hmm) return null;
    // Require enough data for HMM to be meaningful
    if (a.n < 40) return null;

    const minConf   = params.minConfidence ?? 60;
    const tradeType = params.tradeType || 'auto';
    const minPayout = params.minPayout ?? 0.4;
    const hmm       = a.hmm;
    const signals   = [];

    // ── Over/Under — only signal when HMM edge is meaningful ──
    if (tradeType === 'auto' || tradeType === 'over_under') {
      const t   = a.threshold;
      const dir = a.bestDirection;
      const pay = this._payout(dir, t);
      const edge = dir === 'over' ? hmm.overEdge[t] : hmm.underEdge[t];
      const hmmProb = dir === 'over' ? hmm.overProb[t] : hmm.underProb[t];
      const base = this._baseRate(dir, t);

      // Require: meaningful edge + state certainty + minimum payout
      // ALSO require observed frequency to confirm the HMM direction
      // (prevents HMM overfitting to noise)
      const minEdge = Math.max(0.10, 0.30 / (pay + 0.1));
      const obsRate  = dir === 'over' ? a.overPct : a.underPct;
      const baseRate = this._baseRate(dir, t);
      // Observed frequency must exceed base rate by at least 10%
      const obsConfirms = obsRate > baseRate + 0.10;

      if (pay >= minPayout && edge >= minEdge && hmm.stateCertainty > 0.40 && obsConfirms) {
        // Confidence = edge strength × state certainty × payout attractiveness
        // Anchored at 50 (no edge) and scaled by actual statistical advantage
        const edgeScore    = Math.min(edge / base, 1.0);   // edge as fraction of base rate
        const conf = Math.min(
          50 + edgeScore * 30 + hmm.stateCertainty * 20 + a.predictability * 0.05,
          92
        );
        signals.push({
          type: 'over_under',
          contractType: dir === 'over' ? 'DIGITOVER' : 'DIGITUNDER',
          barrier: String(t),
          label: `${dir === 'over' ? 'Over' : 'Under'} ${t}`,
          reason: `HMM ${hmm.regime} · edge +${(edge*100).toFixed(1)}% above base ${(base*100).toFixed(0)}% · pay ${pay.toFixed(2)}x`,
          confidence: conf,
          payout: pay,
        });
      }

      // Streak reversal — only when HMM regime supports the reversal direction
      if (a.ouStreak >= 6) {
        const revDir  = a.lastOu === 'over' ? 'under' : 'over';
        const revPay  = this._payout(revDir, t);
        const revEdge = revDir === 'over' ? hmm.overEdge[t] : hmm.underEdge[t];
        const regimeSupports = (revDir === 'over'  && hmm.statePost[1] > 0.55) ||
                               (revDir === 'under' && hmm.statePost[0] > 0.55);
        if (revPay >= minPayout && revEdge > 0.04 && regimeSupports) {
          const conf = Math.min(52 + a.ouStreak * 3 + hmm.stateCertainty * 15, 88);
          signals.push({
            type: 'over_under',
            contractType: revDir === 'over' ? 'DIGITOVER' : 'DIGITUNDER',
            barrier: String(t),
            label: `${revDir === 'over' ? 'Over' : 'Under'} ${t} (reversal)`,
            reason: `${a.ouStreak}× ${a.lastOu} streak · HMM ${hmm.regime} supports reversal · pay ${revPay.toFixed(2)}x`,
            confidence: conf,
            payout: revPay,
          });
        }
      }
    }

    // ── Differs — HMM must assign meaningfully LESS than base rate (0.1) ──
    if (tradeType === 'auto' || tradeType === 'differs') {
      const targetDigit  = params.digit >= 0 ? params.digit : a.hotDigit;
      const hmmP         = hmm.nextDigitProb[targetDigit];
      const base         = 0.1;
      // Edge for differs = how far below base rate (lower = better for differs)
      const differsEdge  = Math.max(0, base - hmmP);
      if (differsEdge > 0.04 && a.pct[targetDigit] > 12 && hmm.stateCertainty > 0.45) {
        const conf = Math.min(50 + differsEdge * 200 + hmm.stateCertainty * 15, 85);
        signals.push({
          type: 'differs',
          contractType: 'DIGITDIFF',
          barrier: String(targetDigit),
          label: `Differs ${targetDigit}`,
          reason: `HMM P(${targetDigit})=${(hmmP*100).toFixed(1)}% vs base 10% · edge -${(differsEdge*100).toFixed(1)}% · pay ${this.PAYOUTS.differ.toFixed(2)}x`,
          confidence: conf,
          payout: this.PAYOUTS.differ,
        });
      }
    }

    // ── Matches — HMM must assign meaningfully MORE than base rate (0.1) ──
    if (tradeType === 'auto' || tradeType === 'matches') {
      const targetDigit = params.digit >= 0 ? params.digit : a.coldDigit;
      const hmmP        = hmm.nextDigitProb[targetDigit];
      const matchEdge   = Math.max(0, hmmP - 0.1);
      if (matchEdge > 0.05 && a.n >= 60 && hmm.stateCertainty > 0.45) {
        const conf = Math.min(50 + matchEdge * 200 + hmm.stateCertainty * 15, 82);
        signals.push({
          type: 'matches',
          contractType: 'DIGITMATCH',
          barrier: String(targetDigit),
          label: `Match ${targetDigit}`,
          reason: `HMM P(${targetDigit})=${(hmmP*100).toFixed(1)}% vs base 10% · edge +${(matchEdge*100).toFixed(1)}% · pay ${this.PAYOUTS.match.toFixed(2)}x`,
          confidence: conf,
          payout: this.PAYOUTS.match,
        });
      }
    }

    // ── Even/Odd — only when explicitly requested (HMM HIGH/LOW states are
    // orthogonal to even/odd, so auto-mode produces too many false signals)
    if (tradeType === 'even_odd') {
      const hmmEvenProb = hmm.nextDigitProb.reduce((s, p, d) => s + (d % 2 === 0 ? p : 0), 0);
      const hmmOddProb  = 1 - hmmEvenProb;
      const eoEdge      = Math.abs(hmmEvenProb - 0.5);
      const obsEoEdge   = Math.abs(a.evenPct - 0.5);
      if (eoEdge > 0.12 && obsEoEdge > 0.08 && hmm.stateCertainty > 0.45) {
        const dir  = hmmOddProb > hmmEvenProb ? 'DIGITODD' : 'DIGITEVEN';
        const conf = Math.min(50 + eoEdge * 120 + hmm.stateCertainty * 15, 85);
        signals.push({
          type: 'even_odd',
          contractType: dir,
          barrier: null,
          label: hmmOddProb > hmmEvenProb ? 'Odd' : 'Even',
          reason: `HMM P(odd)=${(hmmOddProb*100).toFixed(0)}% P(even)=${(hmmEvenProb*100).toFixed(0)}% · edge ${(eoEdge*100).toFixed(0)}% · pay ${this.PAYOUTS.even.toFixed(2)}x`,
          confidence: conf,
          payout: this.PAYOUTS.even,
        });
      }
    }

    if (!signals.length) return null;
    // Rank by expected value = confidence × payout
    signals.sort((a, b) => b.confidence * b.payout - a.confidence * a.payout);
    const best = signals[0];
    if (best.confidence < minConf) return null;
    return { ...best, allSignals: signals };
  },


  // ─── calculate() ──────────────────────────────────────────────────────
  calculate(data, params) {
    this._digits   = data.slice(-(params.lookback || 150)).map(c => this._lastDigit(c.close));
    this._analysis = this._analyze(this._digits, params);
    this._signal   = this._generateSignal(this._analysis, params);
  },

  // ─── getSignalAt() ────────────────────────────────────────────────────
  getSignalAt(candles, index, params) {
    if (candles.length < 20) return null;
    if (this._cooldownLeft > 0) { this._cooldownLeft--; return null; }
    if (params.stopLoss  > 0 && this._totalPnl <= -params.stopLoss)  return null;
    if (params.takeProfit > 0 && this._totalPnl >= params.takeProfit) return null;

    this.calculate(candles.slice(0, index + 1), params);
    if (!this._signal) return null;

    if (!this._currentStake) this._currentStake = params.stake || 1;
    const s = this._signal;

    return {
      signal:        'buy',
      contract_type: s.contractType,
      barrier:       s.barrier,
      confidence:    s.confidence,
      label:         s.label,
      reason:        s.reason,
      stake:         Math.min(this._currentStake, params.maxStake || 50),
    };
  },

  // ─── onTradeResult() ──────────────────────────────────────────────────
  onTradeResult(result, params) {
    if (result.profit > 0) {
      this._wins++;
      this._totalPnl    += result.profit;
      this._currentStake = params.stake || 1;
      this._cooldownLeft = 0;
    } else {
      this._losses++;
      this._totalPnl    += result.profit;
      const m = params.martingale || 1;
      this._currentStake = Math.min(
        (this._currentStake || params.stake) * m,
        params.maxStake || 50
      );
      this._cooldownLeft = params.cooldown || 1;
    }
  },

  // ─── draw() — HMM analysis panel ──────────────────────────────────────
  draw(ctx, _vs, pad, _cs, _yf, params, _si) {
    const a   = this._analysis;
    const sig = this._signal;
    if (!a) return;

    const w2Y    = (window.window2Bounds?.y) ?? (window.mainChartHeight + 10);
    const w2H    = window.window2Height ?? 210;
    const cW     = ctx.canvas.width;
    const chartW = cW - pad * 2;

    // Background
    ctx.fillStyle = 'rgba(10,14,26,0.97)';
    ctx.fillRect(pad, w2Y, chartW, w2H);

    // Title bar
    ctx.fillStyle = 'rgba(255,69,0,0.18)';
    ctx.fillRect(pad, w2Y, chartW, 22);
    ctx.fillStyle = '#FF4500';
    ctx.font = 'bold 11px Inter,sans-serif';
    ctx.textAlign = 'left';
    const regime = a.hmm?.regime ?? '—';
    ctx.fillText(
      `DIGIT ANALYZER v5.0 — HMM · Regime: ${regime} · Threshold: ${a.threshold} · Mode: ${params.tradeType || 'auto'}`,
      pad + 8, w2Y + 14
    );

    // Session stats
    const total = this._wins + this._losses;
    const wr = total > 0 ? (this._wins / total * 100).toFixed(0) + '%' : '--';
    ctx.fillStyle = this._totalPnl >= 0 ? '#00C851' : '#ef4444';
    ctx.font = '10px Inter,sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(
      `W:${this._wins} L:${this._losses} WR:${wr} PnL:${this._totalPnl >= 0 ? '+' : ''}${this._totalPnl.toFixed(2)}`,
      cW - pad - 6, w2Y + 14
    );

    // ── Frequency bar chart ──
    const bX = pad + 8, bY = w2Y + 28;
    const bW = Math.min(chartW * 0.52, 270);
    const bH = w2H - 90;
    const barW = (bW - 8) / 10;
    const maxPct = Math.max(...a.pct, 20);

    // Expected 10% line
    const expY = bY + bH - (10 / maxPct) * bH;
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(bX, expY); ctx.lineTo(bX + bW, expY); ctx.stroke();
    ctx.setLineDash([]);

    for (let d = 0; d <= 9; d++) {
      const x  = bX + d * barW + 1;
      const bh = Math.max((a.pct[d] / maxPct) * bH, 2);
      const by = bY + bH - bh;

      if (d === a.threshold) {
        ctx.strokeStyle = 'rgba(255,187,51,0.4)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x + barW - 1, bY - 2); ctx.lineTo(x + barW - 1, bY + bH + 12); ctx.stroke();
      }

      let color = '#334155';
      if (d === a.hotDigit)  color = '#FF4500';
      if (d === a.coldDigit) color = '#3b82f6';
      if (sig?.barrier === String(d)) color = '#00C851';

      ctx.fillStyle = color;
      ctx.fillRect(x, by, barW - 2, bh);

      if (a.pct[d] > 13) {
        ctx.fillStyle = '#e2e8f0'; ctx.font = '8px Inter,sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(a.pct[d].toFixed(0) + '%', x + (barW - 2) / 2, by - 2);
      }
      ctx.fillStyle = d === a.hotDigit ? '#FF4500' : d === a.coldDigit ? '#60a5fa' : '#64748b';
      ctx.font = '9px Inter,sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(String(d), x + (barW - 2) / 2, bY + bH + 10);
    }

    // ── HMM next-digit probability bars (below frequency chart) ──
    if (a.hmm) {
      const hY = bY + bH + 18;
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(bX, hY, bW, 16);
      ctx.fillStyle = '#475569'; ctx.font = '8px Inter,sans-serif'; ctx.textAlign = 'left';
      ctx.fillText('HMM next:', bX, hY + 11);
      const maxP = Math.max(...a.hmm.nextDigitProb);
      for (let d = 0; d < 10; d++) {
        const x  = bX + d * barW + 1;
        const bh = Math.max((a.hmm.nextDigitProb[d] / maxP) * 14, 1);
        ctx.fillStyle = d > a.threshold ? '#00C851' : '#3b82f6';
        ctx.fillRect(x, hY + 16 - bh, barW - 2, bh);
      }
    }

    // ── Stats panel ──
    const sX = bX + bW + 12;
    const sW = chartW - bW - 20;
    let sy = bY + 2;
    const lh = 13;

    const stat = (label, value, color) => {
      ctx.fillStyle = '#64748b'; ctx.font = '9px Inter,sans-serif'; ctx.textAlign = 'left';
      ctx.fillText(label, sX, sy);
      ctx.fillStyle = color || '#e2e8f0'; ctx.font = 'bold 9px Inter,sans-serif'; ctx.textAlign = 'right';
      ctx.fillText(value, sX + sW - 4, sy);
      sy += lh;
    };

    stat('Hot digit',  `${a.hotDigit} (${a.hotPct.toFixed(1)}%)`, '#FF4500');
    stat('Cold digit', `${a.coldDigit} (${a.coldPct.toFixed(1)}%)`, '#60a5fa');
    stat('Even / Odd', `${(a.evenPct*100).toFixed(0)}% / ${(a.oddPct*100).toFixed(0)}%`, '#94a3b8');
    stat(`Over ${a.threshold}`,  `${(a.overPct*100).toFixed(1)}%  pay:${this._payout('over',a.threshold).toFixed(2)}x`,  a.overPct  >= 0.55 ? '#00C851' : '#94a3b8');
    stat(`Under ${a.threshold}`, `${(a.underPct*100).toFixed(1)}%  pay:${this._payout('under',a.threshold).toFixed(2)}x`, a.underPct >= 0.55 ? '#00C851' : '#94a3b8');
    stat('OU streak',    `${a.ouStreak}× ${a.lastOu}`, a.ouStreak >= 5 ? '#FFBB33' : '#94a3b8');
    stat('Predictability', `${a.predictability.toFixed(0)}%`, a.predictability > 20 ? '#00C851' : '#94a3b8');

    if (a.hmm) {
      sy += 2;
      const regColor = a.hmm.regime === 'HIGH' ? '#00C851' : a.hmm.regime === 'LOW' ? '#3b82f6' : '#FFBB33';
      stat('HMM Regime',   a.hmm.regime, regColor);
      stat('P(LOW state)',  `${(a.hmm.statePost[0]*100).toFixed(0)}%`, '#3b82f6');
      stat('P(HIGH state)', `${(a.hmm.statePost[1]*100).toFixed(0)}%`, '#00C851');
      const bestD = a.hmm.nextDigitProb.indexOf(Math.max(...a.hmm.nextDigitProb));
      stat('HMM next digit', `${bestD} (${(a.hmm.nextDigitProb[bestD]*100).toFixed(0)}%)`, '#FFBB33');
      if (a.hmm.overProb[a.threshold] !== undefined) {
        const oe = (a.hmm.overEdge[a.threshold]*100).toFixed(1);
        const ue = (a.hmm.underEdge[a.threshold]*100).toFixed(1);
        stat(`HMM P(over ${a.threshold})`,  `${(a.hmm.overProb[a.threshold]*100).toFixed(0)}% edge:+${oe}%`,  a.hmm.overEdge[a.threshold]  > 0.06 ? '#00C851' : '#94a3b8');
        stat(`HMM P(under ${a.threshold})`, `${(a.hmm.underProb[a.threshold]*100).toFixed(0)}% edge:+${ue}%`, a.hmm.underEdge[a.threshold] > 0.06 ? '#00C851' : '#94a3b8');
      }
    }
    stat('Samples', `${a.n}`, '#64748b');

    // ── Signal box ──
    const sigY = w2Y + w2H - 32;
    if (sig) {
      const isStrong = sig.confidence > 75;
      ctx.fillStyle   = isStrong ? 'rgba(0,200,81,0.15)' : 'rgba(255,187,51,0.12)';
      ctx.strokeStyle = isStrong ? '#00C851' : '#FFBB33';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(pad + 6, sigY, chartW - 12, 26, 4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle; ctx.font = 'bold 10px Inter,sans-serif'; ctx.textAlign = 'left';
      ctx.fillText(`▶ ${sig.label}`, pad + 12, sigY + 16);
      ctx.fillStyle = '#94a3b8'; ctx.font = '9px Inter,sans-serif';
      ctx.fillText(sig.reason, pad + 130, sigY + 16);
      ctx.fillStyle = ctx.strokeStyle; ctx.font = 'bold 11px Inter,sans-serif'; ctx.textAlign = 'right';
      ctx.fillText(`${sig.confidence.toFixed(0)}%`, cW - pad - 8, sigY + 16);
    } else {
      ctx.fillStyle = '#334155'; ctx.font = '10px Inter,sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('HMM analyzing… no confident signal', pad + chartW / 2, sigY + 16);
    }

    // ── Recent 10 digits strip ──
    const stripY = w2Y + w2H - 56;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(pad + 6, stripY, chartW - 12, 18);
    ctx.fillStyle = '#475569'; ctx.font = '8px Inter,sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('Last 10:', pad + 10, stripY + 12);
    a.recent.forEach((d, i) => {
      const rx = pad + 60 + i * 22;
      ctx.fillStyle = d === a.hotDigit ? '#FF4500' : d === a.coldDigit ? '#3b82f6' : d > a.threshold ? '#00C851' : '#94a3b8';
      ctx.font = 'bold 10px Inter,sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(String(d), rx, stripY + 12);
    });

    window.window2Bounds = { y: w2Y, height: w2H };
  },
})
