/**
 * ╔══════════════════════════════════════════════════════════════════╗
 * ║   DIGIT SMART BOT — Statistical Pattern Analyzer                ║
 * ║                                                                  ║
 * ║  HOW TO USE:                                                     ║
 * ║   1. Open the chart Strategy Lab / bot backtest area             ║
 * ║   2. Paste this entire file into the code editor                 ║
 * ║   3. Click "Apply Strategy"                                      ║
 * ║                                                                  ║
 * ║  ctx object provided by the platform:                            ║
 * ║   ctx.digit      — last digit (0–9)                              ║
 * ║   ctx.digits     — array of recent digits                        ║
 * ║   ctx.evenPct    — % of even digits in last 20 ticks             ║
 * ║   ctx.overPct    — % of digits over threshold in last 20 ticks   ║
 * ║   ctx.streak     — current streak length                         ║
 * ║   ctx.streakType — 'even' or 'odd'                               ║
 * ║   ctx.hotDigit   — most frequent digit                           ║
 * ║   ctx.coldDigit  — least frequent digit                          ║
 * ║   ctx.stake      — configured stake                              ║
 * ║   ctx.threshold  — configured over/under threshold               ║
 * ║   ctx.balance    — current balance                               ║
 * ║                                                                  ║
 * ║  Return: { trade, digit?, threshold?, stake?, reason? }          ║
 * ║   trade: 'even'|'odd'|'over'|'under'|'match'|'differ'|null      ║
 * ╚══════════════════════════════════════════════════════════════════╝
 */

// ── Config ────────────────────────────────────────────────────────
const CONFIG = {
  minBias:         0.60,  // minimum even/odd dominance to trade
  streakLimit:     4,     // skip if same parity streak >= this
  cooldownTicks:   2,     // skip N ticks after a loss
  overUnderThresh: 4,     // default over/under threshold
  useMartingale:   false, // double stake after loss
  maxMartingale:   3,     // max consecutive martingale steps
  minPayout:       0.50,  // minimum profit ratio per $1 stake (skip low-value trades)
};

// Deriv payout table (profit per $1 stake)
const PAYOUTS = {
  even: 0.95, odd: 0.95, match: 8.50, differ: 0.04,
  over:  { 0:0.09, 1:0.23, 2:0.45, 3:0.83, 4:1.51, 5:2.87, 6:6.00, 7:15.56, 8:70.65 },
  under: { 1:70.65, 2:15.56, 3:6.00, 4:2.87, 5:1.51, 6:0.83, 7:0.45, 8:0.23, 9:0.09 },
};

function _payout(trade, thresh) {
  if (trade === 'over')  return PAYOUTS.over[thresh]  ?? 0;
  if (trade === 'under') return PAYOUTS.under[thresh] ?? 0;
  return PAYOUTS[trade] ?? 0;
}

// ── State (persists across ticks) ────────────────────────────────
let _cooldown   = 0;
let _lastWon    = true;
let _lossStreak = 0;

// ── onResult hook — called after each trade resolves ─────────────
function onResult(won) {
  if (won) {
    _lastWon    = true;
    _lossStreak = 0;
    _cooldown   = 0;
  } else {
    _lastWon    = false;
    _lossStreak++;
    _cooldown   = CONFIG.cooldownTicks;
  }
}

// ── Main strategy function ────────────────────────────────────────
function digitSmartBot(ctx) {
  // Cooldown after loss
  if (_cooldown > 0) {
    _cooldown--;
    return { trade: null, reason: 'cooldown' };
  }

  const { evenPct, overPct, streak, streakType, hotDigit, coldDigit, threshold, stake, digits } = ctx;
  const oddPct = 1 - evenPct;

  // ── Skip if streak is too long (mean reversion risk) ─────────
  if (streak >= CONFIG.streakLimit) {
    return { trade: null, reason: 'streak too long (' + streak + ')' };
  }

  // ── Martingale stake ──────────────────────────────────────────
  let tradeStake = stake;
  if (CONFIG.useMartingale && !_lastWon && _lossStreak <= CONFIG.maxMartingale) {
    tradeStake = stake * Math.pow(2, _lossStreak);
  }

  // ── Even/Odd bias ─────────────────────────────────────────────
  if (evenPct >= CONFIG.minBias) {
    // Even dominant → trade Even (trend) or Odd (reversal)
    // We trade Even when it's dominant (momentum strategy)
    return { trade: 'even', stake: tradeStake, reason: 'even dominant ' + (evenPct * 100).toFixed(0) + '%' };
  }
  if (oddPct >= CONFIG.minBias) {
    return { trade: 'odd', stake: tradeStake, reason: 'odd dominant ' + (oddPct * 100).toFixed(0) + '%' };
  }

  // ── Over/Under — pick best threshold dynamically ─────────────
  if (digits && digits.length >= 20) {
    const recent = digits.slice(-20);
    let bestOverThresh = -1, bestOverScore = 0;
    let bestUnderThresh = -1, bestUnderScore = 0;
    for (let t = 1; t <= 8; t++) {
      const ov = recent.filter(d => d > t).length / recent.length;
      const un = recent.filter(d => d < t).length / recent.length;
      const ovPayout = _payout('over', t);
      const unPayout = _payout('under', t);
      // Score = bias * payout — rewards both high probability AND good payout
      // Also enforce minimum payout to avoid low-value trades
      if (ov >= CONFIG.minBias && ovPayout >= CONFIG.minPayout) {
        const score = ov * ovPayout;
        if (score > bestOverScore) { bestOverScore = score; bestOverThresh = t; }
      }
      if (un >= CONFIG.minBias && unPayout >= CONFIG.minPayout) {
        const score = un * unPayout;
        if (score > bestUnderScore) { bestUnderScore = score; bestUnderThresh = t; }
      }
    }
    if (bestOverThresh >= 0) {
      const pct = (recent.filter(d => d > bestOverThresh).length / recent.length * 100).toFixed(0);
      return { trade: 'over', threshold: bestOverThresh, stake: tradeStake,
               reason: 'over ' + bestOverThresh + ' dominant ' + pct + '% payout:' + _payout('over',bestOverThresh).toFixed(2) };
    }
    if (bestUnderThresh >= 0) {
      const pct = (recent.filter(d => d < bestUnderThresh).length / recent.length * 100).toFixed(0);
      return { trade: 'under', threshold: bestUnderThresh, stake: tradeStake,
               reason: 'under ' + bestUnderThresh + ' dominant ' + pct + '% payout:' + _payout('under',bestUnderThresh).toFixed(2) };
    }
  } else {
    const thresh = threshold || CONFIG.overUnderThresh;
    if (_payout('over', thresh) >= CONFIG.minPayout && overPct >= CONFIG.minBias) {
      return { trade: 'over', threshold: thresh, stake: tradeStake,
               reason: 'over ' + thresh + ' dominant ' + (overPct*100).toFixed(0) + '%' };
    }
    if (_payout('under', thresh) >= CONFIG.minPayout && (1 - overPct) >= CONFIG.minBias) {
      return { trade: 'under', threshold: thresh, stake: tradeStake,
               reason: 'under ' + thresh + ' dominant ' + ((1-overPct)*100).toFixed(0) + '%' };
    }
  }

  // ── Cold digit match (statistical due) ───────────────────────
  if (digits && digits.length >= 30) {
    const counts = Array(10).fill(0);
    digits.slice(-30).forEach(d => counts[d]++);
    const minCount = Math.min(...counts);
    const dueDigit = counts.indexOf(minCount);
    const expected = 3; // 30 ticks / 10 digits
    if (minCount <= expected - 2) {
      return { trade: 'match', digit: dueDigit, stake: tradeStake, reason: 'cold digit ' + dueDigit + ' (' + minCount + ' hits)' };
    }
  }

  // ── No clear signal — skip ────────────────────────────────────
  return { trade: null, reason: 'no edge' };
}
