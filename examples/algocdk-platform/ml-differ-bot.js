/**
 * ML Differ Bot — Online Learning Perceptron
 * ───────────────────────────────────────────
 * Trains a multi-class perceptron in real-time on digit history.
 * For each of the 10 possible digits, it maintains a weight vector
 * over input features extracted from recent ticks. On each tick it
 * predicts which digit is LEAST likely to appear next, then trades
 * Differ against it.
 *
 * The model updates its weights after every tick using the perceptron
 * learning rule — so it continuously adapts to the market.
 *
 * Compatible with bot backtesting.
 */

const name        = 'ML Differ Bot';
const version     = '1.0.0';
const description = 'Online-learning perceptron that predicts the least-likely next digit and trades Differ. Adapts tick by tick.';

const config = {
  learningRate: 0.01,
  featureWindow: 10,   // how many past digits to use as features
  minHistory:   11,    // need featureWindow + 1 before first trade
};

// ── Model ──────────────────────────────────────────────────────────────────
// 10 weight vectors (one per digit class), each of length = featureWindow * 10 + 10
// Features: one-hot encoding of last N digits + digit frequency counts (normalised)
const FEAT_SIZE = config.featureWindow * 10 + 10;

// weights[d] = weight vector for "digit d will appear next"
const weights = Array.from({ length: 10 }, () => new Float64Array(FEAT_SIZE));
const bias    = new Float64Array(10);

// ── Feature extraction ─────────────────────────────────────────────────────
function extractFeatures(digits) {
  const feat = new Float64Array(FEAT_SIZE);
  const window = digits.slice(-config.featureWindow);

  // Part 1: one-hot of each digit in the window (featureWindow * 10 values)
  for (let i = 0; i < window.length; i++) {
    feat[i * 10 + window[i]] = 1;
  }

  // Part 2: frequency of each digit 0-9 in the window (normalised)
  const offset = config.featureWindow * 10;
  const counts = new Array(10).fill(0);
  window.forEach(d => counts[d]++);
  for (let d = 0; d < 10; d++) {
    feat[offset + d] = counts[d] / window.length;
  }

  return feat;
}

// ── Dot product ────────────────────────────────────────────────────────────
function dot(w, x) {
  let s = 0;
  for (let i = 0; i < w.length; i++) s += w[i] * x[i];
  return s;
}

// ── Softmax scores → probabilities ────────────────────────────────────────
function softmax(scores) {
  const max = Math.max(...scores);
  const exps = scores.map(s => Math.exp(s - max));
  const sum  = exps.reduce((a, b) => a + b, 0);
  return exps.map(e => e / sum);
}

// ── Perceptron update (one-vs-all) ─────────────────────────────────────────
function updateWeights(features, trueDigit) {
  const scores = weights.map((w, d) => dot(w, features) + bias[d]);
  const probs  = softmax(scores);

  for (let d = 0; d < 10; d++) {
    const target = d === trueDigit ? 1 : 0;
    const error  = target - probs[d];
    for (let i = 0; i < FEAT_SIZE; i++) {
      weights[d][i] += config.learningRate * error * features[i];
    }
    bias[d] += config.learningRate * error;
  }
}

// ── Main bot function ──────────────────────────────────────────────────────
function mlDifferBot(ctx) {
  const digits = ctx.digits;

  if (!digits || digits.length < config.minHistory) {
    return { trade: null, reason: 'warming up' };
  }

  // Features from history BEFORE current tick (digits up to but not including current)
  const history  = digits.slice(0, -1);
  const features = extractFeatures(history);

  // Update weights using the actual outcome (current digit = ground truth)
  updateWeights(features, ctx.digit);

  // Now predict for the NEXT tick using features including current digit
  const nextFeatures = extractFeatures(digits);
  const scores = weights.map((w, d) => dot(w, nextFeatures) + bias[d]);
  const probs  = softmax(scores);

  // Find the digit with the lowest predicted probability — trade Differ against it
  let minProb = Infinity, differDigit = 0;
  for (let d = 0; d < 10; d++) {
    if (probs[d] < minProb) { minProb = probs[d]; differDigit = d; }
  }

  const maxProb = Math.max(...probs);
  const confidence = maxProb - minProb;

  // Only trade when the model has meaningful confidence
  if (confidence < 0.05) {
    return { trade: null, reason: 'low confidence' };
  }

  return {
    trade:  'differ',
    digit:  differDigit,
    stake:  ctx.stake,
    reason: `avoid ${differDigit} (p=${(minProb * 100).toFixed(1)}%, conf=${(confidence * 100).toFixed(1)}%)`,
  };
}
