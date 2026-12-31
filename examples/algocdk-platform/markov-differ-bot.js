/**
 * Markov Chain Digit Differ Bot
 * ─────────────────────────────
 * Builds a 10x10 transition matrix from observed digit history.
 * On each tick, looks up which digit is LEAST likely to follow the
 * current digit (lowest transition probability) and trades Differ
 * against that digit.
 *
 * Compatible with bot backtesting.
 */

const name        = 'Markov Differ Bot';
const version     = '1.0.0';
const description = 'Trades Digit Differ using a Markov chain transition matrix. Avoids the most probable next digit.';

const config = {
  minHistory: 2,     // minimum ticks before trading
  window:     200,   // rolling window for transition counts
};

// 10x10 transition count matrix  [from][to]
const matrix = Array.from({ length: 10 }, () => new Array(10).fill(0));

let lastDigit = null;

function markovDifferBot(ctx) {
  const digits = ctx.digits;

  // Need enough history
  if (!digits || digits.length < config.minHistory) {
    return { trade: null, reason: 'warming up' };
  }

  // Use a rolling window to keep the matrix current
  const window = digits.slice(-config.window);

  // Rebuild matrix from window
  for (let i = 0; i < 10; i++) matrix[i].fill(0);
  for (let i = 0; i < window.length - 1; i++) {
    matrix[window[i]][window[i + 1]]++;
  }

  const current = ctx.digit;

  // Row for current digit — transition counts to each next digit
  const row = matrix[current];
  const total = row.reduce((s, v) => s + v, 0);

  // Not enough transitions observed for this digit yet
  if (total < 1) return { trade: null, reason: 'insufficient transitions' };

  // Convert counts to probabilities
  const probs = row.map(c => c / total);

  // Find the digit with the LOWEST probability of following current digit
  // That's the safest "differ" target — least likely to appear, so differ wins
  let minProb = Infinity, differDigit = 0;
  for (let d = 0; d < 10; d++) {
    if (probs[d] < minProb) {
      minProb = probs[d];
      differDigit = d;
    }
  }

  // Skip if distribution is completely flat (no edge at all)
  const maxProb = Math.max(...probs);
  const edge = maxProb - minProb;
  if (edge < 0.01) return { trade: null, reason: 'no edge (flat distribution)' };

  return {
    trade:  'differ',
    digit:  differDigit,
    stake:  ctx.stake,
    reason: `avoid ${differDigit} (p=${(probs[differDigit] * 100).toFixed(1)}%, edge=${(edge * 100).toFixed(1)}%)`,
  };
}
