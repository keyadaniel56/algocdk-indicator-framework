/**
 * ╔══════════════════════════════════════════════════════════════════════╗
 * ║   HMM DIGIT DIFFER BOT — Hidden Markov Model Strategy               ║
 * ║                                                                      ║
 * ║  Uses a 2-state Hidden Markov Model to predict digit patterns       ║
 * ║  and trade DIFFERS on digits with lowest predicted probability      ║
 * ║                                                                      ║
 * ║  States: LOW (0-4 bias) and HIGH (5-9 bias)                         ║
 * ║  Strategy: Trade DIFFER on digit least likely to appear next        ║
 * ╚══════════════════════════════════════════════════════════════════════╝
 */

const name = 'HMM Digit Differ Bot';
const version = '1.0.0';
const description = 'Uses Hidden Markov Model to predict digit patterns and trade differs on least probable digits';

const config = {
  minHistory: 30,        // minimum ticks before trading
  lookback: 100,         // rolling window for HMM training
  hmmIterations: 5,      // Baum-Welch EM iterations
  minEdge: 0.03,         // minimum edge below base rate (10%)
  minStateCertainty: 0.4 // minimum state confidence
};

// HMM state
let hmm = null;

/**
 * Initialize HMM with sensible priors
 * State 0 = LOW regime (digits 0-4 more likely)
 * State 1 = HIGH regime (digits 5-9 more likely)
 */
function initHMM() {
  return {
    pi: [0.5, 0.5], // initial state probabilities
    A: [
      [0.85, 0.15], // LOW -> LOW, LOW -> HIGH
      [0.15, 0.85]  // HIGH -> LOW, HIGH -> HIGH
    ],
    B: [
      // State 0 (LOW): digits 0-4 more likely
      [0.14, 0.13, 0.12, 0.11, 0.10, 0.09, 0.09, 0.09, 0.09, 0.04],
      // State 1 (HIGH): digits 5-9 more likely
      [0.04, 0.09, 0.09, 0.09, 0.09, 0.10, 0.11, 0.12, 0.13, 0.14]
    ]
  };
}

/**
 * Forward algorithm - returns alpha[t][s] and scaling factors
 */
function forward(obs, m) {
  const T = obs.length;
  const alpha = [];
  const scale = [];

  // t=0
  let a0 = [
    m.pi[0] * m.B[0][obs[0]],
    m.pi[1] * m.B[1][obs[0]]
  ];
  let c0 = a0[0] + a0[1] || 1e-300;
  scale.push(c0);
  alpha.push([a0[0] / c0, a0[1] / c0]);

  // t=1..T-1
  for (let t = 1; t < T; t++) {
    const prev = alpha[t - 1];
    const a = [0, 0];
    for (let j = 0; j < 2; j++) {
      a[j] = (prev[0] * m.A[0][j] + prev[1] * m.A[1][j]) * m.B[j][obs[t]];
    }
    const c = a[0] + a[1] || 1e-300;
    scale.push(c);
    alpha.push([a[0] / c, a[1] / c]);
  }

  return { alpha, scale };
}

/**
 * Backward algorithm - returns beta[t][s]
 */
function backward(obs, m, scale) {
  const T = obs.length;
  const beta = new Array(T);
  beta[T - 1] = [1 / scale[T - 1], 1 / scale[T - 1]];

  for (let t = T - 2; t >= 0; t--) {
    const b = [0, 0];
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        b[i] += m.A[i][j] * m.B[j][obs[t + 1]] * beta[t + 1][j];
      }
      b[i] /= scale[t];
    }
    beta[t] = b;
  }

  return beta;
}

/**
 * Baum-Welch EM algorithm - trains HMM on observation sequence
 */
function baumWelch(obs, iterations) {
  const T = obs.length;
  if (T < 15) return initHMM();

  let m = initHMM();

  for (let iter = 0; iter < iterations; iter++) {
    const { alpha, scale } = forward(obs, m);
    const beta = backward(obs, m, scale);

    // Compute gamma[t][s] = P(state s at t | obs)
    const gamma = alpha.map((a, t) => {
      const sum = a[0] * beta[t][0] + a[1] * beta[t][1] || 1e-300;
      return [
        a[0] * beta[t][0] / sum,
        a[1] * beta[t][1] / sum
      ];
    });

    // Re-estimate transition matrix A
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

    for (let i = 0; i < 2; i++) {
      const rowSum = newA[i][0] + newA[i][1] || 1e-300;
      m.A[i] = [newA[i][0] / rowSum, newA[i][1] / rowSum];
    }

    // Re-estimate emission matrix B
    const newB = [
      new Array(10).fill(0),
      new Array(10).fill(0)
    ];

    for (let t = 0; t < T; t++) {
      for (let s = 0; s < 2; s++) {
        newB[s][obs[t]] += gamma[t][s];
      }
    }

    for (let s = 0; s < 2; s++) {
      const rowSum = newB[s].reduce((a, b) => a + b, 0) || 1e-300;
      m.B[s] = newB[s].map(v => Math.max(v / rowSum, 1e-6));
    }

    // Re-estimate initial state probabilities
    m.pi = [gamma[0][0], gamma[0][1]];
  }

  return m;
}

/**
 * Predict next digit probabilities using HMM
 */
function hmmPredict(obs, m) {
  if (!obs.length) return null;

  const { alpha } = forward(obs, m);
  const last = alpha[alpha.length - 1];

  // Predict next state distribution
  const nextState = [
    last[0] * m.A[0][0] + last[1] * m.A[1][0],
    last[0] * m.A[0][1] + last[1] * m.A[1][1]
  ];

  // Predict next digit distribution
  const nextDigitProb = new Array(10).fill(0);
  for (let d = 0; d < 10; d++) {
    nextDigitProb[d] = nextState[0] * m.B[0][d] + nextState[1] * m.B[1][d];
  }

  // State certainty (how confident is HMM about current state)
  const stateCertainty = Math.abs(last[0] - last[1]);

  const regime = last[1] > 0.65 ? 'HIGH' : last[0] > 0.65 ? 'LOW' : 'MIXED';

  return {
    statePost: last,
    nextState,
    nextDigitProb,
    regime,
    stateCertainty
  };
}

/**
 * Main bot function - called on each tick
 */
function hmmDigitDifferBot(ctx) {
  const digits = ctx.digits;

  // Need enough history
  if (!digits || digits.length < config.minHistory) {
    return { trade: null, reason: 'warming up (need ' + config.minHistory + ' ticks)' };
  }

  // Use rolling window
  const window = digits.slice(-config.lookback);

  // Train HMM on window
  hmm = baumWelch(window, config.hmmIterations);

  // Get prediction
  const pred = hmmPredict(window, hmm);
  if (!pred) {
    return { trade: null, reason: 'HMM prediction failed' };
  }

  // Check state certainty
  if (pred.stateCertainty < config.minStateCertainty) {
    return {
      trade: null,
      reason: 'low state certainty (' + (pred.stateCertainty * 100).toFixed(0) + '%)'
    };
  }

  // Find digit with LOWEST probability (best for DIFFER)
  let minProb = Infinity;
  let differDigit = 0;
  for (let d = 0; d < 10; d++) {
    if (pred.nextDigitProb[d] < minProb) {
      minProb = pred.nextDigitProb[d];
      differDigit = d;
    }
  }

  // Base rate for any single digit is 10%
  const baseRate = 0.1;
  const edge = baseRate - minProb; // how far below base rate

  // Need meaningful edge
  if (edge < config.minEdge) {
    return {
      trade: null,
      reason: 'insufficient edge (edge: ' + (edge * 100).toFixed(1) + '%)'
    };
  }

  // Also check observed frequency to confirm
  const freq = new Array(10).fill(0);
  window.forEach(d => freq[d]++);
  const observedRate = freq[differDigit] / window.length;

  // If digit appears too frequently in history, skip
  if (observedRate > 0.12) {
    return {
      trade: null,
      reason: 'digit ' + differDigit + ' too frequent (' + (observedRate * 100).toFixed(0) + '%)'
    };
  }

  return {
    trade: 'differ',
    digit: differDigit,
    stake: ctx.stake,
    reason: 'HMM ' + pred.regime + ' · P(' + differDigit + ')=' + (minProb * 100).toFixed(1) + '% vs base 10% · edge -' + (edge * 100).toFixed(1) + '%'
  };
}
