/**
 * ╔══════════════════════════════════════════════════════════════════╗
 * ║   HIGHER/LOWER MOMENTUM BOT                                      ║
 * ║   Trades Higher (CALLE) / Lower (PUTE) on aligned trend,        ║
 * ║   momentum and candle confirmation.                              ║
 * ╚══════════════════════════════════════════════════════════════════╝
 *
 * HOW IT DECIDES — three independent reads must agree before a trade:
 *   1. TREND     — fast EMA above/below slow EMA. With `requireSlope`
 *                  ON, the slow EMA must also be rising/falling so
 *                  dead-flat chop is skipped.
 *   2. MOMENTUM  — RSI on the right side of 50 (with a small neutral
 *                  buffer to avoid whipsaw around the midline), but NOT
 *                  stretched into overbought/oversold — entering a
 *                  Higher trade when RSI is already 85 is chasing.
 *   3. CANDLE    — the current candle closes bullish for a Higher
 *                  entry, bearish for a Lower entry. No agreement,
 *                  no trade.
 *
 * STRUCTURE — WHERE to enter, and what to avoid:
 *   The triple agreement above only says WHICH side. `useZones` adds a
 *   second question — is price at a GOOD PLACE for it? Every candidate
 *   entry gets an entry-quality score (0-100) and must clear
 *   `minEntryQuality` before firing.
 *     ENTER BONUSES: pullback near the fast EMA (+25), sitting on a
 *       support/resistance zone in our favor (+20), riding the slow EMA
 *       as dynamic trend support/resistance (+15), closing beyond the
 *       20-candle high/low (+15), open runway to the exit target (+10).
 *     AVOID PENALTIES: chasing — stretched far beyond this market's own
 *       typical pull from the fast EMA (−30), opposing zone/wall too
 *       close ahead (−35), EMA cloud flatter than the noise floor = chop
 *       (−25), giant spike candle = chasing (−15). Any avoid reason is
 *       shown on the dashboard.
 *   The market map used for scoring: swing-pivot S/R zones from the last
 *   `srLookback` candles (merged within ~0.6 ATR; more touches =
 *   stronger), the recent 20-candle range edges, and the EMAs as
 *   dynamic structure. `showZones` / `showRange` draw them on the chart.
 *
 * SMART MONEY CONCEPTS (`useSmc`) — institutional footprints on the map:
 *   - ORDER BLOCKS: the last opposite candle before an impulsive move
 *     that breaks structure. Retesting a bullish OB in an uptrend (or a
 *     bearish OB in a downtrend) scores +20 ("OB RETEST") — these are
 *     the spots big players defended before.
 *   - FAIR VALUE GAPS: 3-candle imbalances price often comes back to
 *     fill. Trading with a fresh unfilled gap behind you adds +10.
 *   - BOS / CHoCH: breaks of swing structure. A break continuing the
 *     trend is BOS (healthy); a flip against it is CHoCH — trading the
 *     old direction within 8 candles of a CHoCH is blocked (−25).
 *   All of them are drawn: OBs as green/red boxes, FVGs as fainter
 *   shaded boxes, BOS/CHoCH as labels at the breaking candle.
 *
 * ENTRY ZONES — where it WANTS to enter, drawn before any trade:
 *   While armed (trend + momentum + candle aligned), the bot highlights
 *   its ideal entry band — the fast-EMA pullback zone merged with the
 *   nearest supporting order block or S/R zone when close — as a cyan
 *   box labelled "ENTRY ZONE ▲/▼". When price is inside that box and
 *   quality clears the gate, the trade fires; the frozen plan
 *   (ENTRY/TARGET/CUT lines) then tracks the live position.
 *
 * REGIME FILTER (`useRegime`) — market state before signals:
 *   A crossover in a dead market is noise. Two checks gate every
 *   entry: (a) Kaufman efficiency ratio over 20 candles must clear
 *   `chopEr` (0.15) — below it price is consolidating and the state
 *   reads "AVOID · RANGING MARKET"; (b) fast/slow EMA must be at
 *   least `minEmaGapAtr` × ATR apart before a cross counts as trend.
 *   Entries are also hard-capped at `maxExtAtr` × ATR beyond the
 *   fast EMA ("EXTENDED" veto) so it enters pullbacks near value,
 *   never the top of a push.
 *
 * VOLATILITY-SPIKE GUARD (`useVolSpike`) — is it even safe to trade?
 *   Before anything else, ATR is compared to its own median over
 *   `volSpikeLookback` candles. When volatility suddenly explodes to
 *   `volSpikeMult` × that baseline the market is in spike/news chaos:
 *   direction is a coin flip, so every entry is refused with
 *   "AVOID · UNSAFE MARKET — VOLATILITY SPIKE" until it calms down.
 *
 * LOSS AUTOPSY (`lossRelearnBars`) — it remembers why it lost:
 *   When a trade settles red, onTradeResult diagnoses the cause from
 *   live evidence — SPIKE (volatility exploded), REVERSAL (CHoCH
 *   against the side), RANGED (consolidating at settle), CHASED
 *   (entry chased beyond the market's normal pull) or FADED (momentum
 *   ran out). The losing side is then blocked for `lossRelearnBars`
 *   bars unless price reclaims the slow EMA on that side first — hard
 *   proof the failure was absorbed — so it never repeats the same
 *   losing entry. The dashboard shows "learned: ▲ loss = CHASED".
 *
 * CONSOLIDATION COMPOSITE — no trades in a dead market:
 *   One weak reading can be noise; when several agree the market is
 *   a box, every entry is refused with "AVOID · CONSOLIDATION MARKET
 *   (RANGING + EMAS TANGLED + WEAK ADX + WHIPSAW)". Runs before the
 *   individual gates so the dashboard states exactly why.
 *
 * CLEAR-TREND GATES — consolidation & counter-trend protection:
 *   Fast-over-slow alone is not a trend: a pullback bounce inside a
 *   downtrend crosses the pair too. Six extra gates run on every
 *   entry (all ON by default):
 *     1. VOLATILITY SPIKE — see above.
 *     2. WHIPSAW GUARD — counts fast/slow EMA-gap sign flips over
 *        `whipsawLookback` candles; more than `maxWhipsaws` means the
 *        averages are knotting around each other in a box → "AVOID ·
 *        CONSOLIDATION".
 *     3. CONSOLIDATION COMPOSITE — when two or more of {ranging ER,
 *        tangled EMAs, weak ADX, whipsaw} agree the market is a box
 *        → "AVOID · CONSOLIDATION MARKET (…)".
 *     4. ADX STRENGTH — Wilder ADX(`adxPeriod`) must clear `minAdx`;
 *        below it there is no directional conviction worth buying →
 *        "AVOID · NO CLEAR TREND (ADX …)".
 *     5. MACRO ALIGNMENT (`useTrendAlign`) — Higher trades only when
 *        price holds above the `trendEma` anchor AND that anchor
 *        slopes up over `trendSlopeBars`; Lower only below a sloping-
 *        down anchor → "AVOID ▲ · AGAINST MACRO TREND". This is what
 *        stops it buying bounces in a downtrend / selling pops in an
 *        uptrend.
 *     6. TREND AGE — the EMA gap must have held its sign for
 *        `minTrendAge` consecutive bars before a crossover is trusted
 *        ("WAITING TREND AGE n/N").
 *
 * LEVEL REQUIREMENT (`requireLevel`) — no dead-space entries:
 *   Every trade must stand on structure: an S/R zone beside price,
 *   the slow EMA acting as dynamic support/resistance, a fresh range
 *   breakout, or an SMC level (order block / fair-value gap). When
 *   nothing is under the trade the state reads "AVOID ▲ · NO LEVEL
 *   HERE" and it stays out.
 *
 * MARKET PRESSURE (`usePressure`) — who is winning the auction:
 *   Every candle votes by where it closes inside its own range
 *   (body-size weighted), averaged over `pressWindow` candles →
 *   −100% (all sellers) .. +100% (all buyers). Trading against
 *   strong pressure costs 20 quality ("BEAR/BULL PRESSURE");
 *   aligned pressure adds 12 ("PRESSURE+"). Live reading sits on
 *   the dashboard market row as `P▲62%`.
 *
 * MARKET STRUCTURE & RETRACEMENT (`showStructure` / `showRetrace`):
 *   Swing pivots are chained with HH/HL/LH/LL tags — the trend's
 *   skeleton. Every completed pullback leg is additionally shaded
 *   with its 38.2–61.8% fib retracement band of the impulse that
 *   preceded it, labelled "RT nn%" — a visible map of where the
 *   market has actually been buying dips and selling rips.
 *
 * MINI BACKTEST (`showBacktest`) — proof on the chart:
 *   The bot replays its own entry rules over the last `btLookback`
 *   closed candles (identical scoring to live trading) and marks
 *   every historical signal ✓ W or ✗ L depending on whether its
 *   target was hit before its cut within `btHorizon` candles. The
 *   dashboard tallies it: "BT 150 bars: 12W/7L (63%)".
 *
 * REJECTION MAP (`useRejections`) — where the market said "no":
 *   Candles whose wick is `rejectWickFactor` × their body mark
 *   failed probes — tall upper wick = supply wall at that high,
 *   tall lower wick = demand floor at that low. Repeats cluster
 *   into walls (⚡ REJ ×N, drawn when `showRejections`) that join
 *   the S/R pool: bounce scoring, target capping, CLEARED RUN and
 *   the level requirement all treat them as support/resistance.
 *
 * TREND ENGINE (`showTrendPane`, window 2) — two fused verdicts:
 *   A custom sub-pane split into two layers:
 *   TOP — MOMENTUM VORTEX CONFLUENCE (MVC): a proprietary indicator
 *     that fuses three independent reads into one 0-100 line:
 *       (a) Directional Vortex — decaying bullish vs bearish ATR-
 *           normalised price flow (exponential decay 0.85) so recent
 *           candles carry more weight while old noise fades.
 *       (b) RSI Alignment — fast RSI(7) vs slow RSI(21) normalised
 *           to ±1, measuring whether short-term momentum agrees with
 *           the broader picture.
 *       (c) Pressure Divergence Index — weighted close-in-range
 *           position over 6 candles (body-size weighted) so strong
 *           closes dominate, acting as a momentum filter.
 *     The MVC signal line (EMA-7 of MVC) generates confirmed crossover
 *     arrows (▲/▼ MVC) when the main line crosses the signal with a
 *     volatility-strength filter — the move must be meaningful relative
 *     to current ATR before it prints. Bias zones (green up / red down)
 *     shade behind the line when MVC holds 50+buffer on one side.
 *   BOTTOM — the original EMA gap histogram: fast−slow EMA in ATRs
 *     with conviction line. Green bars above zero = uptrend, red below;
 *     brightness follows conviction (0-100 blending gap separation,
 *     ADX, path efficiency and trend age). Chop bars are veiled red,
 *     volatility spikes amber, and confirmed flips print ▲/▼ markers.
 *   The live verdict sits top-right: "▲ UP · TRADEABLE 74%" or
 *   "⛔ AVOID · CHOP". All drawing uses high-pixel-weight strokes
 *   with glow effects and larger labels for maximum visibility.
 *
 * TREND RIBBON & NO-TRADE ZONES (`showRibbon` / `showNoTrade`):
 *   On the main chart the band between the EMAs fills as a glowing
 *   ribbon — green up / red down, brightness following conviction,
 *   dissolving to nothing on unsafe bars. Every chop/spike span is
 *   additionally veiled with translucent red and tagged "⛔ AVOID",
 *   and confirmed engine flips print "▲/▼ TREND" chips on price.
 *
 * CHART PATTERNS & CANDLES (`usePatterns`) — formations that vote:
 *   Swing-pivot engine detects double tops/bottoms, head & shoulders
 *   (+ inverse), ascending/descending triangles and wedges. A recent
 *   opposing formation hard-vetoes the entry ("PATTERN: DOUBLE TOP");
 *   a favouring one adds +12 confluence. Wedges draw but never veto.
 *   Every bar is classified (hammer, shooting star, engulfing,
 *   marubozu, doji, pin bar…): conviction candles add +6 at the
 *   trigger, indecision ones cost −5. All of it is drawn: swing
 *   structure with HH/HL/LH/LL tags (`showStructure`), pattern boxes
 *   with necklines (`showPatterns`), candle-type labels
 *   (`showCandles`) and a live "market:" dashboard row.
 *
 * REVERSAL GUARDS (`hardVetos`) — areas where it will NEVER enter:
 *   Quality alone can't save an entry if the market is actively
 *   reversing against it. Eight conditions hard-veto the trade no
 *   matter how good the location scores:
 *     1. CHoCH FLIP     — structure broke against the trade in the
 *                         last 12 candles (trend just flipped).
 *     2. BEAR/BULL DIV  — a higher price extreme on weaker RSI (or
 *                         lower low on stronger RSI) between the
 *                         recent push and the prior one.
 *     3. SELL/BUY REJECTION — long opposing wick on the previous
 *                         or current candle that closed back in its
 *                         own third.
 *     4. BEAR/BULL ENGULF — previous candle fully swallowed the one
 *                         before it against the trade direction.
 *     5. SWEEP ABOVE/BELOW — liquidity sweep: price wicked beyond the
 *                         range extreme but closed back under the mid
 *                         (failed breakout, stops already hunted).
 *     6. FALLEN KNIFE / ROCKET CHASE — a violent adverse candle inside
 *                         the last 8 bars vs the pre-shock ATR: the
 *                         market just reversed too hard to trust the
 *                         bounce yet.
 *     7. EXTENDED — price more than `maxExtAtr` × ATR beyond the fast
 *                         EMA: that is chasing the top/bottom of a
 *                         push instead of entering at value.
 *     8. TOP/BOTTOM OF RUN (`useExhaustionGuard`) — exhaustion guard:
 *                         close pinned in the top/bottom slice of the
 *                         recent range while the move is already a
 *                         vertical run (`exhMaxRun` consecutive same-
 *                         colour candles) or chasing far beyond this
 *                         market's own typical pull distance. The fuel
 *                         is spent; buying that top is how accounts
 *                         bleed.
 *   The dashboard shows exactly which veto fired: "AVOID ▲ · REVERSAL:
 *   CHoCH FLIP". Buying late in the premium zone / selling deep in the
 *   discount also scores −15 unless it is a genuine range breakout.
 *
 * TRADE PLAN — where it enters, targets and cuts:
 *   When a trade fires, the bot projects its full map onto the chart:
 *     ENTRY  — the price the contract is struck at,
 *     TARGET — the projected favorable move (`targetAtrMult` × ATR,
 *              capped just before the nearest opposing zone),
 *     CUT    — the invalidation level (`cutAtrMult` × ATR, tightened
 *              to sit just past the supporting zone when one is close).
 *   Lines stay on the chart while the trade runs so you can see exactly
 *   what the bot expects. Toggle with `showPlan`.
 *
 * DURATION — fixed or AI-learned:
 *   - Default: every trade uses the fixed `duration` + `duration_unit`.
 *   - AI mode (`autoDuration` ON): each trade gets a duration picked
 *     inside [minDuration, maxDuration] by blending three signals:
 *       1. MARKET SCAN — the horizon where EMA trends have followed
 *          through most reliably on recent candles.
 *       2. SELF-LEARNING — an EWMA win rate per duration bucket built
 *          from this session's actual settlements.
 *       3. HEURISTIC — trending + confident markets lean longer,
 *          choppy/volatile markets lean shorter.
 *     Re-evaluated on every entry so it adapts as the regime changes.
 *
 * STAKING — flat or classic martingale:
 *   - Flat staking by default (`martingale` OFF).
 *   - `martingale` ON = loss-chasing: after each loss the next stake is
 *     base × `recoveryMultiplier`^step (2.0 = classic double), capped at
 *     `maxRecoverySteps` escalations and never above `maxStake`; resets
 *     to base after any win. Martingale cannot create edge — it only
 *     changes the shape of the equity curve. Size stake/steps so the
 *     worst-case chain (maxRecoverySteps losses in a row) stays
 *     affordable, and keep `maxConsecutiveLosses` as the hard brake.
 *
 * SMALL-ACCOUNT / GROWTH MODE (`accountBalance` > 0) — built for the
 * "grow a small account to a target" goal. Three protections kick in:
 *   1. EQUITY-BACKED CHAIN CAP — the worst-case martingale chain (any
 *      run up to `maxRecoverySteps` losing trades, however it continues)
 *      may never expose more than `maxRiskPct` × current estimated
 *      equity. Set `accountBalance` to your starting balance and a 10%
 *      cap means a cold streak of any length can statistically never burn
 *      more than a tenth of the account — the per-step budget spreads the
 *      cap across the allowed recovery steps and sizes escalated stakes
 *      down instead of doubling into oblivion.
 *   2. RISK-OF-RUIN STOP — when equity drops to `riskOfRuinStop` × the
 *      starting balance, trading halts for the session ("RISK OF RUIN ·
 *      STOP"). A small account is never ground to zero during a losing
 *      cluster.
 *   3. TARGET DE-RISKING — as equity approaches `targetBalance` (the
 *      growth goal, e.g. 1000) the stake is halved within the last 25%,
 *      and once at/above the goal it drops to 20% — so the hard-won
 *      result is protected instead of risked away chasing a multiplier.
 *   All three show live on the dashboard ("EQ $x / $1000 · risk≤10% ·
 *   ruin≤-$N"). Set `accountBalance: 0` to disable balance awareness
 *   entirely (legacy behaviour).
 *
 * GUARDS:
 *   - One trade at a time + stale-lock watchdog (missing settlement
 *     unlocks automatically).
 *   - `cooldownTicks` pause between trades (counts real new candles).
 *
 * LOSS RECOVERY — relearn then strike:
 *   - After a loss the bot does NOT re-enter immediately: it stands down
 *     for `postLossWaitTicks`, watching the market, and only resumes once
 *     the EMA gap has held one direction for `postLossConfirmBars` bars.
 *     The (possibly escalated) martingale stake then trades the FRESH trend.
 *   - While a trade is open, `cutLosses` watches for hopelessness: if the
 *     trend runs against the position for `cutAdverseBars` bars and price
 *     sits beyond the slow EMA by `cutDistAtr` × ATR on the wrong side,
 *     the contract is sold early at market. The realized loss still feeds
 *     martingale + relearn, so the next trade opens at the recovery stake.
 *   - NO-HOPE EXIT (`noHopeExit`) — a second, smarter judge. While a trade
 *     is open it counts independent signals that the market will NOT
 *     retrace back in our favour: macro-trend flip (anchor EMA on the
 *     wrong side AND sloping against), momentum flip (RSI committed to
 *     the other side of 50), a CHoCH structure break against the
 *     position, a run of adverse closes, price closing beyond the plan's
 *     own CUT line, and auction pressure locked against us. When
 *     `noHopeMinSignals` (default 3) fire together, the contract is sold
 *     immediately — no single indicator can trigger it alone, so normal
 *     pullbacks are never mistaken for hopelessness.
 *   - Take-profit / stop-loss pause the session; with autoResume ON
 *     they resume after `resumeAfterMin` minutes with counters reset.
 *   - `maxConsecutiveLosses` hard-stops the session (same pause path).
 *
 * IMPORTANT — READ BEFORE USING:
 *   Higher/Lower on short durations is close to a coin flip minus the
 *   payout spread. The filters reduce bad-condition entries; they do
 *   not create edge on random feeds. Synthetic indices are RNG-driven
 *   and every tick is statistically independent. Trade at your own
 *   risk and start on demo.
 */

({
  name: "Higher/Lower Momentum Bot",
  version: "2.6.0",
  description: "Higher (CALLE) / Lower (PUTE) auto-trader. Reads the full market map — regime, S/R zones, range edges, EMA structure and Smart Money Concepts — and refuses unsafe markets outright: volatility spikes, consolidation composites, ranging filters, ADX strength, whipsaw count, macro-trend alignment and trend age gate every entry; CHoCH flips, RSI divergence, rejection wicks, engulfings, stop-hunts, over-extension and vertical-run exhaustion (no buying tops) block entries too. Autopsies every loss — spike/reversal/ranged/chased/faded — and blocks repeating the same losing side until the market proves itself. Enters only WITH the dominant trend, pullbacks at value, never the top of a push. Open trades are watched by a multi-signal no-hope scorer that sells early when the market has irreversibly turned against the position. Draws the MOMENTUM VORTEX CONFLUENCE pane (vortex + RSI + pressure divergence with signal arrows) on window 2, an EMA trend ribbon with no-trade zones, retracement fib bands, chart patterns, structure tags, S/R levels, a replayed backtest of its own signals (W/L markers) plus its live entry→target→cut plan. All chart drawings use high-pixel-weight strokes, glow effects, and larger labels for maximum visibility.",
  window: 1,
  hasWindow2: true,       // reserve + draw the window-2 trend pane
  color: "#22D3EE",

  defaultParams: {
    // ── Trade setup ──────────────────────────────────────────
    stake: 1,
    duration: 5,
    duration_unit: "t",
    autoDuration: false,  // AI mode: learn & pick the best duration per trade
    minDuration: 5,       // AI-mode lower bound (same unit as duration_unit)
    maxDuration: 15,      // AI-mode upper bound
    cooldownTicks: 5,

    // ── Strategy ─────────────────────────────────────────────
    emaFast: 9,
    emaSlow: 21,
    rsiPeriod: 14,
    rsiNeutral: 4,        // required distance of RSI beyond 50 (54/46)
    overbought: 68,       // no Higher entries at/above this RSI (tighter to avoid top-buying)
    oversold: 32,         // no Lower entries at/below this RSI (tighter to avoid bottom-selling)
    requireSlope: true,   // slow EMA must confirm the trend direction

    // ── Clear-trend gates (consolidation & counter-trend) ────
    useTrendAlign: true,  // entries must agree with the dominant trend
    trendEma: 100,        // dominant-trend anchor EMA period
    trendSlopeBars: 5,    // bars over which the anchor's slope is judged
    useAdx: true,         // require real directional strength before entry
    adxPeriod: 14,        // Wilder ADX period
    minAdx: 18,           // ADX below this = no clear trend, stand aside
    whipsawLookback: 30,  // candles scanned for EMA-gap sign flips
    maxWhipsaws: 4,       // more flips than this = consolidation, avoid
    minTrendAge: 2,       // EMA gap must hold this many bars before entry

    // ── Structure & zones (where to enter / what to avoid) ──
    useZones: true,         // score WHERE price sits before entering
    showZones: true,        // draw S/R zones on the chart
    showRejections: true,   // draw ⚡ rejection walls on the chart
    minEntryQuality: 70,    // entry-quality gate (0-100) — pick only the best signals
    srLookback: 80,         // candles scanned for swing pivots
    srSwing: 3,             // candles each side for a valid pivot
    zoneTouchAtr: 0.6,      // "at the zone" proximity, in ATRs
    chaseFactor: 1.5,       // pull > this × typical = chasing, avoid (tighter)
    chopMinAtr: 0.15,       // EMA gap below this × ATR = chop, avoid
    targetAtrMult: 1.5,     // exit target distance from entry, in ATRs
    cutAtrMult: 1.0,        // invalidation distance fallback, in ATRs

    // ── Smart Money Concepts (order blocks, FVGs, BOS/CHoCH) ──
    useSmc: true,           // score SMC confluence before entering
    smcLookback: 150,       // candles scanned for SMC structures
    hardVetos: true,        // never fire into active reversals (CHoCH,
                            // divergence, rejection wicks, sweeps)
    requireLevel: true,     // entries must stand on a level (zone/EMA/
                            // breakout/OB/FVG) — no dead-space trades
    usePressure: true,      // read who is winning the auction (close
                            // position inside range, body-weighted)
    pressWindow: 14,        // candles averaged into the pressure score
    useRejections: true,    // map wick-rejection walls as S/R levels
    rejectWickFactor: 1.6,  // wick must be this × body to count

    // ── Regime filter (trade trends, skip dead markets) ──
    useRegime: true,        // require a real market state before arming
    chopEr: 0.18,           // efficiency ratio below this = ranging, no trades
    minEmaGapAtr: 0.25,     // EMA gap below this × ATR = crossover noise
    lossRelearnBars: 8,     // bars a side is blocked after losing on it
    maxExtAtr: 1.2,         // entry refused beyond this × ATR from value (tighter)
    useVolSpike: true,      // stand aside when volatility explodes vs baseline
    volSpikeMult: 1.7,      // ATR above this × its recent median = unsafe chaos
    volSpikeLookback: 50,   // candles forming the ATR baseline

    // ── Exhaustion guard (never buy the very top / sell the bottom) ──
    useExhaustionGuard: true, // refuse entries into a spent vertical run
    exhRangePos: 0.8,         // close beyond this fraction of the range counts (tighter: 80%)
    exhMaxRun: 3,             // consecutive same-colour candles = vertical run (tighter: 3)

    // ── Chart patterns & candle types ──
    usePatterns: true,      // score double tops, H&S, triangles before entering
    patternLookback: 150,   // candles scanned for chart patterns
    showPatterns: true,     // draw detected formations + necklines
    showCandles: true,      // label candle types (hammer, star, engulf…)
    showStructure: true,    // draw swing structure path (HH/HL/LH/LL)

    // ── Martingale (optional) ─────────────────────────────────
    martingale: false,        // OFF = flat staking. ON = escalate after losses
    recoveryMultiplier: 2.0,  // stake multiplier per loss (2.0 = classic double)
    maxRecoverySteps: 4,      // max escalations before it stays flat at the cap
    maxStake: 50,             // hard ceiling per trade ($)

    // ── Growth / risk-of-ruin protection (small-account mode) ─
    accountBalance: 0,        // starting equity ($). 0 = Off (balance-blind).
                              // Set to your balance to enable balance-aware
                              // sizing, drawdown stop and target de-risking.
    targetBalance: 1000,      // growth goal ($). Used to de-risk as equity
                              // nears it and to cap session risk as a %.
    maxRiskPct: 0.10,         // worst-case open chain may never risk more than
                              // this fraction of estimated equity (1.0 = 100%).
    riskOfRuinStop: 0.50,     // hard stop when equity drops below this ×
                              // accountBalance — protects the "survive to grow"
                              // goal. 0 = off.

    // ── Loss recovery: relearn & cut ──────────────────────────
    postLossWaitTicks: 10,    // ticks to stand down and watch after a loss
    postLossConfirmBars: 3,   // EMA gap must hold one sign this many bars to resume
    cutLosses: true,          // auto-close an open trade when trend turns hard against it
    cutAdverseBars: 3,        // adverse-trend bars in a row before cutting
    cutDistAtr: 0.5,          // close beyond the slow EMA (× ATR) that seals "no hope"
    noHopeExit: true,         // multi-signal "no hope of retracing" scorer → exit early
    noHopeMinSignals: 3,      // independent no-hope signals that must agree to close
    noHopeAdverseBars: 3,     // consecutive adverse closes counting as one signal

    // ── Risk controls ────────────────────────────────────────
    takeProfit: 0,        // $ session target (0 = off)
    stopLoss: 0,          // $ session stop (0 = off)
    autoResume: true,
    resumeAfterMin: 10,
    maxConsecutiveLosses: 5,

    // ── Display ──────────────────────────────────────────────
    showMarkers: true,
    showTrendPane: true,  // draw window-2 EMA-gap trend pane
    showZones: true,
    showRejections: true, // draw ⚡ rejection walls
    showRange: true,      // draw recent range high/low
    showSmc: true,        // draw order blocks / FVGs / BOS-CHoCH
    showRetrace: true,    // shade retracement legs + their 38-62% fib band
    showBacktest: true,   // mark historical signals with their outcome (W/L)
    btLookback: 150,      // candles the mini-backtest re-plays
    btHorizon: 10,        // candles given to reach target before cut
    showRibbon: true,     // trend ribbon band between the EMAs (window 1)
    showNoTrade: true,    // red "AVOID" veils over chop/spike spans (window 1)
    showPlan: true,       // draw entry → target → cut plan
    showPanel: true,
    panelCorner: "tl",
  },

  paramLabels: {
    stake: "Stake ($)",
    duration: "Duration",
    duration_unit: "Duration unit",
    autoDuration: "AI duration (learn best)",
    minDuration: "AI min duration",
    maxDuration: "AI max duration",
    cooldownTicks: "Cooldown between trades (ticks)",
    emaFast: "Fast EMA period",
    emaSlow: "Slow EMA period",
    rsiPeriod: "RSI period",
    rsiNeutral: "RSI neutral buffer",
    overbought: "Overbought ceiling",
    oversold: "Oversold floor",
    requireSlope: "Require slow-EMA slope",
    useZones: "Structure-aware entries",
    showZones: "Draw S/R zones",
    showRejections: "Draw rejection walls",
    minEntryQuality: "Min entry quality (0-100)",
    srLookback: "Zone lookback (candles)",
    srSwing: "Pivot strength (candles)",
    zoneTouchAtr: "At-zone distance (ATR)",
    chaseFactor: "Chase limit (× typical pull)",
    chopMinAtr: "Chop threshold (EMA gap/ATR)",
    targetAtrMult: "Exit target distance (ATR)",
    cutAtrMult: "Cut level distance (ATR)",
    useSmc: "Smart Money Concepts",
    smcLookback: "SMC lookback (candles)",
    hardVetos: "Block reversals (hard veto)",
    requireLevel: "Require entry at a level",
    usePressure: "Read market pressure",
    pressWindow: "Pressure window",
    useRejections: "Map rejection walls",
    rejectWickFactor: "Rejection wick × body",
    useRegime: "Regime filter",
    chopEr: "Ranging threshold (efficiency)",
    minEmaGapAtr: "Min EMA gap (ATR)",
    lossRelearnBars: "Loss relearn bars",
    maxExtAtr: "Max entry extension (ATR)",
    useVolSpike: "Volatility-spike safety gate",
    volSpikeMult: "Spike threshold (× median ATR)",
    volSpikeLookback: "Volatility baseline (candles)",
    useExhaustionGuard: "Exhaustion guard (no top/bottom buys)",
    exhRangePos: "Exhaustion range position",
    exhMaxRun: "Vertical run length (candles)",
    useTrendAlign: "Trade only with dominant trend",
    trendEma: "Dominant-trend EMA period",
    trendSlopeBars: "Trend anchor slope bars",
    useAdx: "ADX strength gate",
    adxPeriod: "ADX period",
    minAdx: "Min ADX for entries",
    whipsawLookback: "Whipsaw scan window",
    maxWhipsaws: "Max EMA flips in window",
    minTrendAge: "Min trend age (bars)",
    usePatterns: "Chart patterns",
    patternLookback: "Pattern lookback (candles)",
    showPatterns: "Draw chart patterns",
    showCandles: "Label candle types",
    showStructure: "Draw swing structure",
    martingale: "Martingale (double after loss)",
    recoveryMultiplier: "Martingale multiplier",
    maxRecoverySteps: "Max martingale steps",
    maxStake: "Max stake ($)",
    accountBalance: "Account balance ($)",
    targetBalance: "Target balance ($)",
    maxRiskPct: "Max open-chain risk (× equity)",
    riskOfRuinStop: "Risk-of-ruin stop (× balance)",
    postLossWaitTicks: "Relearn pause after loss (ticks)",
    postLossConfirmBars: "Trend confirm bars to resume",
    cutLosses: "Cut losing trades early",
    cutAdverseBars: "Adverse bars before cut",
    cutDistAtr: "Cut distance beyond EMA (× ATR)",
    noHopeExit: "No-hope auto-exit (trend against)",
    noHopeMinSignals: "No-hope signals required to exit",
    noHopeAdverseBars: "No-hope adverse run (candles)",
    takeProfit: "Take profit ($)",
    stopLoss: "Stop loss ($)",
    autoResume: "Auto-resume after TP/SL",
    resumeAfterMin: "Resume delay (min)",
    maxConsecutiveLosses: "Max consecutive losses",
    showMarkers: "Show trade markers",
    showTrendPane: "Window 2: Momentum Vortex + Trend Engine",
    showZones: "Draw S/R zones",
    showRange: "Draw range high/low",
    showRetrace: "Draw retracement zones",
    showBacktest: "Draw backtest W/L markers",
    btLookback: "Backtest replay (candles)",
    btHorizon: "Backtest horizon (candles)",
    showRibbon: "Draw trend ribbon",
    showNoTrade: "Draw no-trade zones",
    showSmc: "Draw SMC (OB/FVG/BOS)",
    showPlan: "Draw entry/target/cut plan",
    showPanel: "Show dashboard",
    panelCorner: "Panel corner",
  },

  paramMeta: {
    stake: { min: 0.35, max: 100, step: 0.05 },
    duration: { min: 1, max: 60, step: 1 },
    minDuration: { min: 1, max: 60, step: 1, tip: "AI mode: shortest contract it may pick." },
    maxDuration: { min: 2, max: 120, step: 1, tip: "AI mode: longest contract it may pick." },
    cooldownTicks: { min: 0, max: 30, step: 1 },
    emaFast: { min: 2, max: 50, step: 1 },
    emaSlow: { min: 5, max: 200, step: 1 },
    rsiPeriod: { min: 2, max: 50, step: 1 },
    rsiNeutral: { min: 0, max: 15, step: 1, tip: "How far RSI must sit beyond 50 before momentum counts." },
    overbought: { min: 55, max: 95, step: 1 },
    oversold: { min: 5, max: 45, step: 1 },
    minEntryQuality: { min: 0, max: 90, step: 1, tip: "Entries must score at least this. Higher = pickier; only textbook pullbacks/bounces/breakouts pass." },
    srLookback: { min: 30, max: 300, step: 5 },
    srSwing: { min: 2, max: 10, step: 1, tip: "Candles on each side that must be lower/higher for a swing pivot." },
    zoneTouchAtr: { min: 0.2, max: 2, step: 0.05 },
    chaseFactor: { min: 1.1, max: 4, step: 0.05, tip: "Price farther than this × the market's typical pull from the fast EMA is treated as chasing." },
    chopMinAtr: { min: 0, max: 1, step: 0.01, tip: "If the EMA cloud is thinner than this × ATR the market is chopping — no entries." },
    targetAtrMult: { min: 0.5, max: 5, step: 0.1, tip: "Projected favorable move for the exit target, in ATRs. Capped just before the nearest opposing zone." },
    cutAtrMult: { min: 0.3, max: 4, step: 0.1, tip: "Invalidation distance from entry, in ATRs — tightened to just past the supporting zone when one is close." },
    useSmc: { tip: "Adds Smart Money Concepts to the entry score: order-block retests and fresh FVGs in your favor score up, recent CHoCH against the trade blocks it." },
    smcLookback: { min: 50, max: 400, step: 10 },
    hardVetos: { tip: "ON: entries are refused outright when the market is actively reversing — a CHoCH against the trade (last 12 candles), RSI divergence, opposing rejection wick or engulfing candle, or a failed-breakout liquidity sweep. These vetoes ignore the quality score." },
    showTrendPane: { tip: "Draw the MOMENTUM VORTEX CONFLUENCE pane on window 2: a unique indicator that fuses a directional vortex (bullish vs bearish ATR-normalised flow), fast/slow RSI alignment and a Pressure Divergence Index into one line (0-100) with its own signal line (EMA-7). MVC ▲/▼ arrows fire on confirmed crossovers with a volatility-strength filter. Below it sits the trend gap histogram (fast−slow EMA in ATRs) with a conviction overlay. Both sub-panes use high-pixel-weight strokes, glow effects and bias-coloured backgrounds for instant readability." },
    requireLevel: { tip: "ON: entries must stand on structure — an S/R zone beside price, the slow EMA as dynamic support, a fresh range breakout, or an SMC order block / fair-value gap. Trades floating in dead space between levels are refused." },
    usePressure: { tip: "ON: scores who is winning the auction — where each candle closes inside its range, body-size weighted, averaged over `pressWindow` candles (−100% all sellers .. +100% all buyers). Trading against strong pressure is penalised; with it, rewarded. Shown live as `P▲62%` on the market row." },
    pressWindow: { tip: "How many recent candles feed the pressure score." },
    useRejections: { tip: "ON: candles whose wick is `rejectWickFactor` × their body mark failed probes — tall upper wick = supply wall at that high, tall lower wick = demand floor at that low. Repeated rejections cluster into walls (drawn ⚡ REJ) that join the S/R pool for bounce scoring and target capping." },
    rejectWickFactor: { tip: "Minimum wick-to-body ratio for a candle to count as a rejection." },
    useRegime: { tip: "ON: entries need a real market state. Efficiency ratio below the ranging threshold means consolidation — crossovers there are noise and no trades are taken." },
    chopEr: { min: 0.02, max: 0.6, step: 0.01, tip: "Kaufman efficiency ratio floor: |net move| ÷ path length over 20 candles. Below this the market is going sideways — stand down." },
    minEmaGapAtr: { min: 0, max: 1, step: 0.01, tip: "Fast/slow EMA must be separated by at least this × ATR before a crossover counts as trend." },
    lossRelearnBars: { min: 0, max: 40, step: 1, tip: "After a loss the bot autopsies WHY it lost (reversal / ranged / chased / spike / faded). The losing side is then blocked for this many bars unless price first reclaims the slow EMA on that side — proof the failure was absorbed — so it never repeats the identical losing entry." },
    maxExtAtr: { min: 0.5, max: 5, step: 0.1, tip: "Entries refused when price is farther than this × ATR beyond the fast EMA — no buying tops or selling bottoms." },
    useVolSpike: { tip: "ON: when ATR suddenly explodes versus its own recent median (news event, spike candle) the market is chaotic and direction is a coin flip — every entry is refused with 'UNSAFE MARKET' until volatility normalises." },
    volSpikeMult: { min: 1.1, max: 4, step: 0.1, tip: "ATR must reach this multiple of its recent median before entries are refused as a spike. Lower = more cautious around volatility bursts." },
    volSpikeLookback: { min: 20, max: 150, step: 10, tip: "How many candles form the median-ATR baseline the current volatility is compared against." },
    useExhaustionGuard: { tip: "ON: refuses to buy when price closes in the top slice of the recent range after a vertical run of same-colour candles or a chase far beyond this market's own typical pull distance (mirrored for sells) — that is buying the very top / selling the very bottom, where mean reversion bites." },
    exhRangePos: { min: 0.6, max: 0.99, step: 0.01, tip: "How deep into the range extreme the close must sit for exhaustion to count. 0.9 = top 10% of the range for buys, bottom 10% for sells." },
    exhMaxRun: { min: 2, max: 12, step: 1, tip: "Consecutive same-colour candles that count as a vertical run into the extreme." },
    useTrendAlign: { tip: "ON: Higher trades only fire while price holds above the dominant-trend EMA and that anchor slopes up; Lower only below a sloping-down anchor. This is what stops the bot buying bounces inside a downtrend or selling pops inside an uptrend." },
    trendEma: { min: 30, max: 300, step: 5, tip: "Period of the dominant-trend anchor. Price above a rising anchor = uptrend regime, below a falling one = downtrend; entries against it are refused." },
    trendSlopeBars: { min: 2, max: 20, step: 1, tip: "How many bars back the anchor's slope is measured over — the anchor must point the same way as the trade, not just sit on the right side of price." },
    useAdx: { tip: "ON: entries need proven directional strength — Wilder ADX must clear the minimum. Low ADX means the market is drifting in a box no matter what the EMAs say." },
    adxPeriod: { min: 7, max: 30, step: 1 },
    minAdx: { min: 5, max: 45, step: 1, tip: "ADX floor for entries. 18-25 is the classic 'trending vs ranging' line — raise it to trade only powerful trends." },
    whipsawLookback: { min: 10, max: 100, step: 5, tip: "Window scanned for fast/slow EMA-gap sign flips." },
    maxWhipsaws: { min: 1, max: 15, step: 1, tip: "If the EMA gap flips direction more than this many times inside the window, the averages are knotting around each other — classic consolidation — and entries are refused." },
    minTrendAge: { min: 0, max: 10, step: 1, tip: "The EMA gap must hold its direction this many consecutive bars before a fresh crossover is trusted — filters one-bar crossover noise at the turn." },
    usePatterns: { tip: "ON: classic formations vote on entries — a recent double top / head & shoulders / descending triangle against the trade vetoes it; favouring ones add confluence. Wedges are drawn but never veto." },
    patternLookback: { min: 50, max: 400, step: 10 },
    showPatterns: { tip: "Boxes recent formations with their neckline (✓ = confirmed)." },
    showCandles: { tip: "Labels notable candle types under/over their bars — hammers, shooting stars, engulfings, marubozu, doji." },
    showStructure: { tip: "Chains swing highs and lows with HH/HL/LH/LL tags so the trend structure is visible at a glance." },
    showRetrace: { tip: "ON: shades every completed pullback leg and its 38.2–61.8% fib retracement band with the retraced percentage — where the market has been buying dips / selling rips." },
    showBacktest: { tip: "ON: replays this bot's own entry rules over recent history (btLookback candles) and marks every signal that would have fired with ✓ W or ✗ L based on whether its target was hit before its cut — visual proof of how the strategy behaves on this symbol." },
    btLookback: { min: 50, max: 400, step: 10, tip: "How many historical candles the mini-backtest re-plays." },
    btHorizon: { min: 3, max: 30, step: 1, tip: "Candles a backtested signal gets to reach its target before hitting its cut; undecided trades are not marked." },
    showRibbon: { tip: "ON: fills the band between the fast and slow EMA as a glowing trend ribbon — green up / red down, brightness following the engine's conviction score. The ribbon dissolves to nothing on chop and spike bars." },
    showNoTrade: { tip: "ON: shades a red veil over every span where the TREND ENGINE flags chop or a volatility spike, labelled ⛔ AVOID — instant visual answer to 'should I be trading right now?'" },
    martingale: { tip: "ON: after each loss the next stake is base × multiplier^step, resetting on any win. OFF: every trade stakes the base amount." },
    recoveryMultiplier: { min: 1.1, max: 5, step: 0.1, tip: "How hard the stake escalates per loss. 2.0 = classic double-or-nothing martingale." },
    maxRecoverySteps: { min: 1, max: 12, step: 1, tip: "Stops escalation after this many consecutive losses — stake holds at that level until a win resets it." },
    maxStake: { min: 1, max: 10000, step: 1, tip: "Hard ceiling for a single trade, even mid-martingale chain." },
    accountBalance: { min: 0, max: 100000, step: 1, tip: "Starting/current equity. Set > 0 to enable balance-aware stake sizing (risk capped at maxRiskPct of equity), a risk-of-ruin hard stop (riskOfRuinStop), and automatic de-risking as equity approaches the targetBalance growth goal." },
    targetBalance: { min: 0, max: 1000000, step: 10, tip: "The growth goal, e.g. 1000. Once equity reaches it the bot sizes down the stake to a small fraction to protect the result." },
    maxRiskPct: { min: 0.01, max: 1, step: 0.01, tip: "The worst-case martingale chain (sum of all escalated stakes) may never risk more than this fraction of current estimated equity. Keeps a small account alive through a losing run. 0.10 = a 5-loss chain can expose at most 10% of the balance." },
    riskOfRuinStop: { min: 0, max: 1, step: 0.05, tip: "Hard stop trading when equity falls below this fraction of the starting balance. 0.50 = stop at a 50% drawdown to protect the account. 0 = off." },
    postLossWaitTicks: { min: 0, max: 100, step: 1, tip: "After a loss the bot stands down for this many ticks and just watches the market re-form a trend before it is allowed to fire again." },
    postLossConfirmBars: { min: 0, max: 20, step: 1, tip: "Once the pause is over, the EMA gap must have held the same direction for this many consecutive bars — proof the trend actually learned — before entries resume." },
    cutLosses: { tip: "ON: while a trade is open, if the trend flips hard against it and stays there, the bot sells the contract early at market to bank the loss instead of riding it to expiry. The settled loss still feeds martingale." },
    cutAdverseBars: { min: 1, max: 20, step: 1, tip: "How many consecutive bars of opposing EMA-gap trend count as 'gone against us'." },
    cutDistAtr: { min: 0, max: 3, step: 0.1, tip: "Extra confirmation: price must sit this far beyond the slow EMA (× ATR) on the wrong side before the cut fires. 0 = adverse bars alone are enough." },
    noHopeExit: { tip: "ON: while a trade is open the bot scores independent signals that the market will NOT retrace back in its favour — macro-trend flip (anchor on the wrong side AND sloping against), momentum flip (RSI committed to the other side of 50), a CHoCH structure break against the position, a run of adverse closes, price closing beyond the plan's CUT line, and auction pressure locked against it. When enough signals agree the contract is sold at market instead of riding to expiry." },
    noHopeMinSignals: { min: 1, max: 4, step: 1, tip: "How many no-hope signals must fire together before the exit triggers. 3 = three independent proofs the trend is against us; raise it to only bail on overwhelming evidence. When the trend engine confirms the trade direction, an extra signal is required." },
    noHopeAdverseBars: { min: 1, max: 10, step: 1, tip: "Consecutive candles that must close against the position (with real bodies) for the ADVERSE RUN signal." },
    takeProfit: { min: 0, max: 1000, step: 1 },
    stopLoss: { min: 0, max: 1000, step: 1 },
    resumeAfterMin: { min: 1, max: 120, step: 1 },
    maxConsecutiveLosses: { min: 3, max: 30, step: 1 },
  },

  // Dropdown choices for the /app bot setup panel
  inputOptions: {
    duration_unit: ["t", "s", "m"],
  },

  paramSections: [
    {
      title: "Trade setup",
      keys: ["stake", "duration", "duration_unit", "autoDuration", "minDuration", "maxDuration", "cooldownTicks"],
    },
    {
      title: "Strategy",
      keys: ["emaFast", "emaSlow", "rsiPeriod", "rsiNeutral", "overbought", "oversold", "requireSlope"],
    },
    {
      title: "Structure & zones",
      collapsed: true,
      keys: ["useZones", "minEntryQuality", "srLookback", "srSwing", "zoneTouchAtr", "chaseFactor", "chopMinAtr", "targetAtrMult", "cutAtrMult", "useSmc", "smcLookback", "hardVetos", "requireLevel", "usePressure", "pressWindow", "useRejections", "rejectWickFactor"],
    },
    {
      title: "Regime filter",
      collapsed: true,
      keys: ["useRegime", "chopEr", "minEmaGapAtr", "lossRelearnBars", "maxExtAtr", "useVolSpike", "volSpikeMult", "volSpikeLookback", "useExhaustionGuard", "exhRangePos", "exhMaxRun", "useTrendAlign", "trendEma", "trendSlopeBars", "useAdx", "adxPeriod", "minAdx", "whipsawLookback", "maxWhipsaws", "minTrendAge"],
    },
    {
      title: "Patterns & candles",
      collapsed: true,
      keys: ["usePatterns", "patternLookback", "showPatterns", "showCandles", "showStructure"],
    },
    {
      title: "Martingale & risk",
      collapsed: true,
      keys: ["martingale", "recoveryMultiplier", "maxRecoverySteps", "maxStake", "accountBalance", "targetBalance", "maxRiskPct", "riskOfRuinStop", "postLossWaitTicks", "postLossConfirmBars", "cutLosses", "cutAdverseBars", "cutDistAtr", "noHopeExit", "noHopeMinSignals", "noHopeAdverseBars", "takeProfit", "stopLoss", "autoResume", "resumeAfterMin", "maxConsecutiveLosses"],
    },
    {
      title: "Display",
      collapsed: true,
      keys: ["showMarkers", "showTrendPane", "showZones", "showRejections", "showRange", "showRetrace", "showBacktest", "btLookback", "btHorizon", "showRibbon", "showNoTrade", "showSmc", "showPlan", "showPanel", "panelCorner"],
    },
  ],

  // ─────────────────────────────────────────────────────────────
  //  INDICATOR HELPERS
  // ─────────────────────────────────────────────────────────────
  _ema(closes, period) {
    const k = 2 / (period + 1);
    const out = new Array(closes.length).fill(null);
    let val = closes[0];
    out[0] = val;
    for (let i = 1; i < closes.length; i++) {
      val = closes[i] * k + val * (1 - k);
      out[i] = val;
    }
    return out;
  },

  _rsi(closes, period) {
    const out = new Array(closes.length).fill(null);
    if (closes.length <= period) return out;
    let gain = 0, loss = 0;
    for (let i = 1; i <= period; i++) {
      const d = closes[i] - closes[i - 1];
      if (d >= 0) gain += d; else loss -= d;
    }
    let avgG = gain / period, avgL = loss / period;
    out[period] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
    for (let i = period + 1; i < closes.length; i++) {
      const d = closes[i] - closes[i - 1];
      const g = d > 0 ? d : 0, l = d < 0 ? -d : 0;
      avgG = (avgG * (period - 1) + g) / period;
      avgL = (avgL * (period - 1) + l) / period;
      out[i] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
    }
    return out;
  },

  _atr(data, period) {
    const out = new Array(data.length).fill(null);
    if (data.length < 2) return out;
    let prevClose = data[0].close, atr = data[0].high - data[0].low;
    out[1] = atr;
    for (let i = 2; i < data.length; i++) {
      const tr = Math.max(
        data[i].high - data[i].low,
        Math.abs(data[i].high - prevClose),
        Math.abs(data[i].low - prevClose)
      );
      atr = (atr * (period - 1) + tr) / period;
      out[i] = atr;
      prevClose = data[i].close;
    }
    return out;
  },

  // Kaufman efficiency ratio: |net travel| ÷ path length over N bars.
  // ~1 = clean directional travel, ~0 = noise / consolidation. This is
  // the "is the market even going anywhere" regime measure.
  _er(closes, period) {
    const out = new Array(closes.length).fill(null);
    for (let i = period; i < closes.length; i++) {
      let path = 0;
      for (let j = i - period + 1; j <= i; j++)
        path += Math.abs(closes[j] - closes[j - 1]);
      out[i] = path > 0 ? Math.abs(closes[i] - closes[i - period]) / path : 0;
    }
    return out;
  },

  // Wilder DMI: +DI / −DI say which side owns the direction, ADX says
  // whether there is real conviction at all. Low ADX = consolidation /
  // drift; high ADX with −DI > +DI = bearish conviction (and vice
  // versa). Seeded from smoothed TR/+DM/−DM sums then Wilder-smoothed
  // per bar.
  _dmi(data, period) {
    const len = data.length;
    const out = { plus: new Array(len).fill(null), minus: new Array(len).fill(null), adx: new Array(len).fill(null) };
    if (!data || len < period * 2 + 1) return out;
    let trS = 0, pS = 0, mS = 0;
    for (let i = 1; i <= period; i++) {
      const up = data[i].high - data[i - 1].high;
      const dn = data[i - 1].low - data[i].low;
      trS += Math.max(data[i].high - data[i].low,
        Math.abs(data[i].high - data[i - 1].close),
        Math.abs(data[i].low - data[i - 1].close));
      pS += up > dn && up > 0 ? up : 0;
      mS += dn > up && dn > 0 ? dn : 0;
    }
    let adx = null;
    const dxs = [];
    for (let i = period + 1; i < len; i++) {
      const up = data[i].high - data[i - 1].high;
      const dn = data[i - 1].low - data[i].low;
      const plusDM = up > dn && up > 0 ? up : 0;
      const minusDM = dn > up && dn > 0 ? dn : 0;
      const tr = Math.max(data[i].high - data[i].low,
        Math.abs(data[i].high - data[i - 1].close),
        Math.abs(data[i].low - data[i - 1].close));
      trS = trS - trS / period + tr;
      pS = pS - pS / period + plusDM;
      mS = mS - mS / period + minusDM;
      out.plus[i] = trS > 0 ? 100 * pS / trS : 0;
      out.minus[i] = trS > 0 ? 100 * mS / trS : 0;
      dxs.push(out.plus[i] + out.minus[i] > 0
        ? 100 * Math.abs(out.plus[i] - out.minus[i]) / (out.plus[i] + out.minus[i])
        : 0);
      if (dxs.length === period) {
        adx = dxs.reduce((a, b) => a + b, 0) / period;
        out.adx[i] = adx;
      } else if (dxs.length > period && adx != null) {
        adx = (adx * (period - 1) + dxs[dxs.length - 1]) / period;
        out.adx[i] = adx;
      }
    }
    return out;
  },

  // MACD — fast EMA − slow EMA, signal line, histogram.
  _macd(closes, fastP, slowP, sigP) {
    const kF = 2 / (fastP + 1), kS = 2 / (slowP + 1), kSig = 2 / (sigP + 1);
    const n = closes.length;
    const macd = new Array(n).fill(null);
    let ef = closes[0], es = closes[0];
    for (let i = 1; i < n; i++) {
      ef = closes[i] * kF + ef * (1 - kF);
      es = closes[i] * kS + es * (1 - kS);
      macd[i] = ef - es;
    }
    const sig = new Array(n).fill(null);
    let started = false;
    for (let i = slowP; i < n; i++) {
      if (!started) { sig[i] = macd[i]; started = true; }
      else sig[i] = macd[i] * kSig + sig[i - 1] * (1 - kSig);
    }
    const hist = macd.map((v, i) => (v != null && sig[i] != null) ? v - sig[i] : null);
    return { macd, signal: sig, histogram: hist };
  },

  // CANDLE TAXONOMY — what kind of bar just printed, and whose story
  // does it tell? Used for scoring the trigger bar and for chart tags.
  _candleType(cd, pv, atr) {
    const body = Math.abs(cd.close - cd.open);
    const rng = cd.high - cd.low;
    if (rng <= 0) return { type: "FLAT", bias: "neutral" };
    const up = cd.close >= cd.open;
    const upW = cd.high - Math.max(cd.open, cd.close);
    const dnW = Math.min(cd.open, cd.close) - cd.low;
    const a = atr || rng;
    if (pv) {
      const pBody = Math.abs(pv.close - pv.open);
      const pUp = pv.close > pv.open;
      if (!pUp && up && cd.open <= pv.close && cd.close >= pv.open && body > pBody)
        return { type: "BULL ENGULF", bias: "bullish" };
      if (pUp && !up && cd.open >= pv.close && cd.close <= pv.open && body > pBody)
        return { type: "BEAR ENGULF", bias: "bearish" };
    }
    // wick-dominated shapes first — a hammer/star body is often so
    // small that a naive doji check would swallow it
    if (dnW >= body * 2 && upW <= rng * 0.15 && body <= a * 0.6)
      return { type: "HAMMER", bias: "bullish" };
    if (upW >= body * 2 && dnW <= rng * 0.15 && body <= a * 0.6)
      return { type: "SHOOTING STAR", bias: "bearish" };
    if (body <= rng * 0.1) return { type: "DOJI", bias: "neutral" };
    if (dnW >= rng * 0.6 && body <= rng * 0.3)
      return { type: "PIN BAR ▲", bias: "bullish" };
    if (upW >= rng * 0.6 && body <= rng * 0.3)
      return { type: "PIN BAR ▼", bias: "bearish" };
    if (body <= rng * 0.3 && dnW >= rng * 0.25 && upW >= rng * 0.25)
      return { type: "SPINNING TOP", bias: "neutral" };
    if (body >= rng * 0.9)
      return { type: up ? "MARUBOZU ▲" : "MARUBOZU ▼", bias: up ? "bullish" : "bearish" };
    return { type: up ? "BULL" : "BEAR", bias: up ? "bullish" : "bearish" };
  },

  // CHART PATTERNS — classic swing formations built from confirmed
  // pivots: double tops/bottoms, head & shoulders (and inverse),
  // triangles and wedges. `logic:true` patterns feed entries; wedges
  // are drawn but never veto (healthy trends print them constantly).
  _buildPatterns(data, atrArr, params) {
    const p = Object.assign({}, this.defaultParams, params || {});
    const out = [];
    const k = Math.max(2, parseInt(p.srSwing) || 3);
    const from = Math.max(k, data.length - (parseInt(p.patternLookback) || 150));
    const hi = [], lo = [];
    for (let t = from; t < data.length - k; t++) {
      let isH = true, isL = true;
      for (let j = t - k; j <= t + k; j++) {
        if (j === t) continue;
        if (data[j].high > data[t].high) isH = false;
        if (data[j].low < data[t].low) isL = false;
      }
      if (isH) hi.push({ gi: t, price: data[t].high });
      if (isL) lo.push({ gi: t, price: data[t].low });
    }
    const at = (g) => atrArr[g] || atrArr[atrArr.length - 1] || 0;
    const statusAfter = (gi, level, dirDown) => {
      for (let t = gi + 1; t < data.length; t++) {
        if (dirDown ? data[t].close < level : data[t].close > level)
          return "CONFIRMED";
      }
      return "FORMING";
    };
    const push = (pt) => {
      pt.status = statusAfter(pt.gi1, pt.level, pt.bias === "bearish");
      out.push(pt);
    };

    // double tops / bottoms — twin extremes around one neck
    for (let n = 0; n + 1 < hi.length; n++) {
      const A = hi[n], B = hi[n + 1];
      const tol = (at(A.gi) + at(B.gi)) / 2;
      if (tol > 0 && B.gi - A.gi >= 5 && Math.abs(A.price - B.price) <= tol * 0.5) {
        const mids = lo.filter(l => l.gi > A.gi && l.gi < B.gi);
        if (mids.length)
          push({ type: "DOUBLE TOP", bias: "bearish", logic: true, gi0: A.gi, gi1: B.gi,
            level: Math.max(...mids.map(m => m.price)), target: null });
      }
    }
    for (let n = 0; n + 1 < lo.length; n++) {
      const A = lo[n], B = lo[n + 1];
      const tol = (at(A.gi) + at(B.gi)) / 2;
      if (tol > 0 && B.gi - A.gi >= 5 && Math.abs(A.price - B.price) <= tol * 0.5) {
        const mids = hi.filter(h => h.gi > A.gi && h.gi < B.gi);
        if (mids.length)
          push({ type: "DOUBLE BOTTOM", bias: "bullish", logic: true, gi0: A.gi, gi1: B.gi,
            level: Math.min(...mids.map(m => m.price)), target: null });
      }
    }

    // head & shoulders + inverse — three pivots, head beyond both
    for (let n = 0; n + 2 < hi.length; n++) {
      const L = hi[n], M = hi[n + 1], R = hi[n + 2];
      const tol = (at(L.gi) + at(R.gi)) / 2;
      if (M.price - Math.max(L.price, R.price) >= tol * 0.4 &&
          Math.abs(L.price - R.price) <= tol * 0.7 && R.gi - L.gi >= 8) {
        const nLs = lo.filter(l => l.gi > L.gi && l.gi < M.gi);
        const nRs = lo.filter(l => l.gi > M.gi && l.gi < R.gi);
        if (nLs.length && nRs.length)
          push({ type: "HEAD & SHOULDERS", bias: "bearish", logic: true, gi0: L.gi, gi1: R.gi,
            level: (Math.max(...nLs.map(m => m.price)) + Math.max(...nRs.map(m => m.price))) / 2,
            target: null });
      }
    }
    for (let n = 0; n + 2 < lo.length; n++) {
      const L = lo[n], M = lo[n + 1], R = lo[n + 2];
      const tol = (at(L.gi) + at(R.gi)) / 2;
      if (Math.min(L.price, R.price) - M.price >= tol * 0.4 &&
          Math.abs(L.price - R.price) <= tol * 0.7 && R.gi - L.gi >= 8) {
        const nLs = hi.filter(h => h.gi > L.gi && h.gi < M.gi);
        const nRs = hi.filter(h => h.gi > M.gi && h.gi < R.gi);
        if (nLs.length && nRs.length)
          push({ type: "INV HEAD & SHOULDERS", bias: "bullish", logic: true, gi0: L.gi, gi1: R.gi,
            level: (Math.min(...nLs.map(m => m.price)) + Math.min(...nRs.map(m => m.price))) / 2,
            target: null });
      }
    }

    // triangles — flat side against rising/falling side
    for (let n = 0; n + 1 < lo.length; n++) {
      const L1 = lo[n], L2 = lo[n + 1];
      if (L2.price > L1.price + (at(L1.gi)) * 0.2 && L2.gi - L1.gi >= 4) {
        const caps = hi.filter(h => h.gi > L1.gi && h.gi <= L2.gi);
        if (caps.length >= 2) {
          const top = Math.max(...caps.map(h => h.price));
          const bot = Math.min(...caps.map(h => h.price));
          if (top - bot <= at(L1.gi) * 0.5)
            push({ type: "ASCENDING TRIANGLE", bias: "bullish", logic: true,
              gi0: L1.gi, gi1: L2.gi, level: top, target: null });
        }
      }
    }
    for (let n = 0; n + 1 < hi.length; n++) {
      const H1 = hi[n], H2 = hi[n + 1];
      if (H2.price < H1.price - (at(H1.gi)) * 0.2 && H2.gi - H1.gi >= 4) {
        const floors = lo.filter(l => l.gi > H1.gi && l.gi <= H2.gi);
        if (floors.length >= 2) {
          const top = Math.max(...floors.map(l => l.price));
          const bot = Math.min(...floors.map(l => l.price));
          if (top - bot <= at(H1.gi) * 0.5)
            push({ type: "DESCENDING TRIANGLE", bias: "bearish", logic: true,
              gi0: H1.gi, gi1: H2.gi, level: bot, target: null });
        }
      }
    }

    // wedges — drawn as context, excluded from entry logic
    for (let n = 0; n + 1 < hi.length && n + 1 < lo.length; n++) {
      const H1 = hi[n], H2 = hi[n + 1], L1 = lo[n], L2 = lo[n + 1];
      if (H2.price > H1.price && L2.price > L1.price &&
          (L2.price - L1.price) > (H2.price - H1.price))
        push({ type: "RISING WEDGE", bias: "bearish", logic: false,
          gi0: Math.min(H1.gi, L1.gi), gi1: Math.max(H2.gi, L2.gi), level: H2.price });
      if (H2.price < H1.price && L2.price < L1.price &&
          (L1.price - L2.price) > (H1.price - H2.price))
        push({ type: "FALLING WEDGE", bias: "bullish", logic: false,
          gi0: Math.min(H1.gi, L1.gi), gi1: Math.max(H2.gi, L2.gi), level: L2.price });
    }

    // newest first; drop same-type overlaps (keep the most recent)
    out.sort((a, b) => b.gi1 - a.gi1);
    const dedup = [];
    for (const pt of out) {
      if (dedup.some(d => d.type === pt.type && Math.abs(d.gi0 - pt.gi0) < 5)) continue;
      dedup.push(pt);
    }
    return dedup;
  },

  // ─────────────────────────────────────────────────────────────
  //  STRUCTURE — S/R zones from clustered swing pivots. These are the
  //  "where to enter" (bounce off a zone in your favor) and "areas to
  //  avoid" (wall directly ahead) reference levels.
  // ─────────────────────────────────────────────────────────────
  _buildZones(data, atrArr, params) {
    const p = Object.assign({}, this.defaultParams, params || {});
    const k = Math.max(2, parseInt(p.srSwing) || 3);
    const lookback = Math.min(parseInt(p.srLookback) || 80, data.length);
    if (lookback < k * 4 + 10) return [];
    const start = data.length - lookback;
    let atrNow = null;
    for (let i = atrArr.length - 1; i >= 0; i--) { if (atrArr[i] != null) { atrNow = atrArr[i]; break; } }
    if (!atrNow || atrNow <= 0) return [];
    const tol = atrNow * 0.6;

    const pivots = [];
    for (let i = start + k; i < data.length - k; i++) {
      let isH = true, isL = true;
      const hi = data[i].high, lo = data[i].low;
      // strict inequalities so ties (plateau tops / equal lows on adjacent
      // candles) still count as pivots — zone merging handles duplicates
      for (let j = i - k; j <= i + k && (isH || isL); j++) {
        if (j === i) continue;
        if (data[j].high > hi) isH = false;
        if (data[j].low < lo) isL = false;
      }
      if (isH) pivots.push(hi);
      if (isL) pivots.push(lo);
    }

    // merge nearby pivots into zones; more touches = stronger level
    pivots.sort((a, b) => a - b);
    const zones = [];
    for (const price of pivots) {
      const near = zones.find((z) => Math.abs(z.level - price) <= tol);
      if (near) {
        near.level = (near.level * near.hits + price) / (near.hits + 1);
        near.hits++;
      } else {
        zones.push({ level: price, hits: 1 });
      }
    }
    return zones;
  },

  // ─────────────────────────────────────────────────────────────
  //  REJECTION MAP — levels the market already said "no" to.
  //  A candle whose wick is `rejectWickFactor`× its body (and ≥40%
  //  of its range) marks a failed probe: tall upper wick = supply
  //  wall at that high, tall lower wick = demand floor at that low.
  //  Clustered like zones (hit count = repeated rejections) and
  //  merged into the S/R pool, so bounce scoring, target capping,
  //  CLEARED RUN and the level requirement all see them.
  // ─────────────────────────────────────────────────────────────
  _buildRejections(data, atrArr, params) {
    const p = Object.assign({}, this.defaultParams, params || {});
    const lookback = Math.min(parseInt(p.srLookback) || 80, data.length);
    if (lookback < 20) return [];
    let atrNow = null;
    for (let i2 = atrArr.length - 1; i2 >= 0; i2--) { if (atrArr[i2] != null) { atrNow = atrArr[i2]; break; } }
    if (!atrNow || atrNow <= 0) return [];
    const tol = atrNow * 0.6;
    const wickF = parseFloat(p.rejectWickFactor) || 1.6;
    const raw = [];
    for (let i2 = data.length - lookback; i2 < data.length; i2++) {
      const d = data[i2];
      const body = Math.abs(d.close - d.open);
      const range = d.high - d.low;
      if (!(range > 0)) continue;
      const upper = d.high - Math.max(d.open, d.close);
      const lower = Math.min(d.open, d.close) - d.low;
      if (upper >= body * wickF && upper >= range * 0.4) raw.push(d.high);
      if (lower >= body * wickF && lower >= range * 0.4) raw.push(d.low);
    }
    raw.sort((a, b) => a - b);
    const rej = [];
    for (const price of raw) {
      const near = rej.find((r) => Math.abs(r.level - price) <= tol);
      if (near) {
        near.level = (near.level * near.hits + price) / (near.hits + 1);
        near.hits++;
      } else {
        rej.push({ level: price, hits: 1, src: "REJ" });
      }
    }
    return rej;
  },

  // ─────────────────────────────────────────────────────────────
  //  MARKET PRESSURE — who is winning the auction right now.
  //  Every candle votes by where it CLOSES inside its own range:
  //  close at the high = buyers absorbed everything sellers offered
  //  (vote +1), at the low = sellers won (vote −1); body size weighs
  //  the vote. Averaged over `pressWindow` candles → −1 .. +1.
  // ─────────────────────────────────────────────────────────────
  _pressure(data, i, p) {
    const win = Math.max(5, parseInt(p.pressWindow) || 14);
    let sum = 0, n = 0;
    for (let t = Math.max(0, i - win + 1); t <= i; t++) {
      const d = data[t];
      const rng = d.high - d.low;
      if (!(rng > 0)) continue;                       // flat bar: no vote
      const closePos = (d.close - d.low) / rng;       // 0..1
      const body = Math.min(1, Math.abs(d.close - d.open) / rng);
      sum += (closePos * 2 - 1) * (0.55 + 0.45 * body);
      n++;
    }
    return n ? sum / n : null;
  },

  // ─────────────────────────────────────────────────────────────
  //  SMART MONEY CONCEPTS — institutional footprints on the map.
  //    BOS/CHoCH : breaks of confirmed swing structure. A break that
  //                continues the current direction is a BOS (healthy
  //                trend); one that flips it is a CHoCH (warning).
  //    ORDER BLOCKS : the last opposite-colour candle before the move
  //                that broke structure. Bull OBs defended price before
  //                → retests in an uptrend are high-quality entries.
  //    FAIR VALUE GAPS : 3-candle imbalances price tends to revisit;
  //                fresh unfilled gaps behind a trade add confluence.
  // ─────────────────────────────────────────────────────────────
  _buildSmc(data, atrArr, params) {
    const p = Object.assign({}, this.defaultParams, params || {});
    const k = Math.max(2, parseInt(p.srSwing) || 3);
    const maxLook = data.length - k * 2 - 4;
    const lookback = Math.min(parseInt(p.smcLookback) || 150, Math.max(0, maxLook));
    if (lookback < k * 4 + 10) return { obs: [], fvgs: [], events: [] };
    const start = data.length - lookback;

    // swing pivots (same strict-tie rule as zone building)
    const ph = [], pl = [];
    for (let i = start + k; i < data.length - k; i++) {
      let isH = true, isL = true;
      const hi = data[i].high, lo = data[i].low;
      for (let j = i - k; j <= i + k && (isH || isL); j++) {
        if (j === i) continue;
        if (data[j].high > hi) isH = false;
        if (data[j].low < lo) isL = false;
      }
      if (isH) ph.push({ gi: i, level: hi });
      if (isL) pl.push({ gi: i, level: lo });
    }

    const events = [], obs = [], fvgs = [];
    let trend = 0;                       // last structural direction
    let hiIdx = 0, loIdx = 0;
    let curH = null, curL = null;        // latest CONFIRMED swing levels
    let brokenHGi = -1, brokenLGi = -1;  // each swing breaks only once
    // One-directional legs never form opposite pivots (a pure ramp has
    // no swing lows!) — seed structure with running extremes so violent
    // reversals still register instead of slipping through unseen.
    let runHi = -Infinity, runLo = Infinity;
    let provHiFired = false, provLoFired = false;

    for (let i = start + k + 1; i < data.length; i++) {
      const hadH = !!curH, hadL = !!curL;
      while (hiIdx < ph.length && ph[hiIdx].gi + k <= i) curH = ph[hiIdx++];
      while (loIdx < pl.length && pl[loIdx].gi + k <= i) curL = pl[loIdx++];
      if (!hadH && curH) { brokenHGi = -1; provHiFired = false; }
      if (!hadL && curL) { brokenLGi = -1; provLoFired = false; }

      // confirmed pivot if we have one, else the running extreme
      const effH = curH || (isFinite(runHi) ? { gi: -1, level: runHi } : null);
      const effL = curL || (isFinite(runLo) ? { gi: -1, level: runLo } : null);
      const hFresh = effH ? (effH.gi === -1 ? !provHiFired : effH.gi !== brokenHGi) : false;
      const lFresh = effL ? (effL.gi === -1 ? !provLoFired : effL.gi !== brokenLGi) : false;

      // bullish structure break → BOS if continuing, CHoCH if flipping
      if (effH && hFresh && data[i].close > effH.level) {
        if (effH.gi === -1) provHiFired = true; else brokenHGi = effH.gi;
        provLoFired = false;
        runLo = Infinity;   // new up-leg: collect lows afresh
        events.push({ gi: i, type: trend === 1 ? "BOS" : "CHoCH", dir: "up", level: effH.level });
        trend = 1;
        // bullish order block = last bearish candle before this leg
        for (let j = i - 1; j >= Math.max(start, i - 20); j--) {
          if (data[j].close < data[j].open) {
            obs.push({ side: "bull", gi: j,
              top: Math.max(data[j].open, data[j].close),
              bottom: data[j].low });
            break;
          }
        }
      }
      if (effL && lFresh && data[i].close < effL.level) {
        if (effL.gi === -1) provLoFired = true; else brokenLGi = effL.gi;
        provHiFired = false;
        runHi = -Infinity;   // new down-leg: collect highs afresh
        events.push({ gi: i, type: trend === -1 ? "BOS" : "CHoCH", dir: "down", level: effL.level });
        trend = -1;
        // bearish order block = last bullish candle before this leg
        for (let j = i - 1; j >= Math.max(start, i - 20); j--) {
          if (data[j].close > data[j].open) {
            obs.push({ side: "bear", gi: j,
              top: data[j].high,
              bottom: Math.min(data[j].open, data[j].close) });
            break;
          }
        }
      }

      // fair value gap completing at candle i (imbalance i−2 ↔ i)
      if (i >= start + 2) {
        const a = data[i - 2], b = data[i];
        if (b.low > a.high) fvgs.push({ side: "bull", gi: i - 1, top: b.low, bottom: a.high });
        else if (b.high < a.low) fvgs.push({ side: "bear", gi: i - 1, top: a.low, bottom: b.high });
      }

      // extend the provisional structure with this candle
      if (data[i].high > runHi) runHi = data[i].high;
      if (data[i].low < runLo) runLo = data[i].low;
    }

    // dedupe repeated OBs picked up by consecutive breaks
    const seen = new Set(), obsU = [];
    for (const ob of obs) {
      const key = ob.side + ":" + ob.gi;
      if (!seen.has(key)) { seen.add(key); obsU.push(ob); }
    }

    // mitigation: OBs die when closed through, mark first touch too;
    // FVGs count as filled once price reaches the gap's midpoint (CE)
    for (const ob of obsU) {
      for (let j = ob.gi + 2; j < data.length; j++) {
        if (ob.side === "bull" ? data[j].close < ob.bottom : data[j].close > ob.top) {
          ob.invalidated = true; ob.invGi = j; break;
        }
        if (!(ob.touched) &&
            (ob.side === "bull" ? data[j].low <= ob.top : data[j].high >= ob.bottom)) {
          ob.touched = true; ob.touchGi = j;
        }
      }
    }
    for (const g of fvgs) {
      const mid = (g.top + g.bottom) / 2;
      for (let j = g.gi + 2; j < data.length; j++) {
        if (g.side === "bull" ? data[j].low <= mid : data[j].high >= mid) {
          g.filled = true; g.fillGi = j; break;
        }
      }
    }

    return {
      obs: obsU.slice(-14),       // keep recent history bounded
      fvgs: fvgs.slice(-12),
      events: events.slice(-30),
    };
  },

  // ─────────────────────────────────────────────────────────────
  //  AI DURATION LEARNING — picks & learns the best contract length
  //  One tick candle ≈ 2s on synthetic feeds (same assumption the
  //  stale-lock watchdog uses). Durations are handled in the user's
  //  selected unit (t / s / m); horizons are scanned in candles and
  //  converted back.
  // ─────────────────────────────────────────────────────────────
  _candlesPerUnit(unit) {
    return unit === "m" ? 30 : unit === "s" ? 0.5 : 1;
  },

  _durBounds(params) {
    const p = Object.assign({}, this.defaultParams, params || {});
    const min = Math.max(1, parseInt(p.minDuration) || 5);
    const max = Math.max(min + 1, parseInt(p.maxDuration) || 15);
    return { min, max };
  },

  // Scans recent history for the forward horizon where the EMA trend
  // direction most reliably predicted the move — i.e. the contract length
  // this market regime is currently rewarding. Returns { d, rate } in the
  // selected unit, or null when history is too short.
  _scanBestHorizon(data, params) {
    const p = Object.assign({}, this.defaultParams, params || {});
    if (!this._computed || !this._computed.emaFast || !this._computed.emaSlow) return null;
    const cPer = this._candlesPerUnit(p.duration_unit || "t");
    const b = this._durBounds(p);
    const hMin = Math.max(2, Math.ceil(b.min * cPer));
    const hMax = Math.max(hMin + 1, Math.floor(b.max * cPer));
    const N = data.length;
    const warmup = Math.max(p.emaSlow, p.rsiPeriod) + 4;
    const scan = Math.min(150, N - hMax - warmup);
    if (scan < 30) return null;
    let best = null;
    for (let h = hMin; h <= hMax; h++) {
      let match = 0, tot = 0;
      for (let i = N - hMax - scan; i < N - h; i++) {
        const f = this._computed.emaFast[i], s = this._computed.emaSlow[i];
        if (f == null || s == null) continue;
        const tr = f - s;
        if (Math.abs(tr) / Math.abs(s) < 0.0004) continue; // flat, skip
        if (!data[i + h]) continue;
        tot++;
        if (Math.sign(data[i + h].close - data[i].close) === Math.sign(tr)) match++;
      }
      if (tot >= 20 && (!best || match / tot > best.rate)) {
        best = { d: Math.max(1, Math.round(h / cPer)), rate: match / tot };
      }
    }
    return best;
  },

  // Quartile buckets of [min,max] so learning works identically for any unit
  _durBucket(d, params) {
    const b = this._durBounds(params);
    const q = (b.max - b.min) / 4;
    return d <= b.min + q ? "a" : d <= b.min + 2 * q ? "b" : d <= b.min + 3 * q ? "c" : "d";
  },

  // The duration whose bucket has been winning this session (EWMA win rate,
  // updated on every settlement). Only speaks up with enough evidence AND a
  // genuine edge over coin-flip; otherwise defers to the other signals.
  _bestLearnedDuration(params) {
    const b = this._durBounds(params);
    const q = (b.max - b.min) / 4;
    const centers = {
      a: Math.round(b.min + q * 0.5),
      b: Math.round(b.min + q * 1.5),
      c: Math.round(b.min + q * 2.5),
      d: Math.round(b.min + q * 3.5),
    };
    let best = null;
    const stats = this._durStats || {};
    for (const k of Object.keys(centers)) {
      const st = stats[k];
      if (!st || st.cnt < 4 || st.rate == null) continue;
      if (!best || st.rate > best.rate) best = { d: centers[k], rate: st.rate };
    }
    if (!best || best.rate <= 0.52) return null;
    return Math.max(b.min, Math.min(b.max, best.d));
  },

  // Picks the contract duration for the next trade when AI mode is ON.
  // Blends three signals:
  //   1. MARKET SCAN   — horizon where trends follow through best (weight 1.4)
  //   2. SELF-LEARNING — duration bucket actually winning this session (1)
  //   3. HEURISTIC     — trending+confident leans longer, choppy shorter (1)
  _autoDuration(candles, rsiVal, params) {
    const p = Object.assign({}, this.defaultParams, params || {});
    const b = this._durBounds(p);

    // recent volatility: average candle range as a fraction of price
    const nb = Math.min(14, candles.length);
    let vol = 0;
    for (let i = candles.length - nb; i < candles.length; i++) {
      const cc = candles[i];
      if (cc && cc.high && cc.low) vol += (cc.high - cc.low) / (cc.open || cc.close || 1);
    }
    vol /= nb;

    // trend strength from the EMA cloud
    let trend = 0;
    if (this._computed && this._computed.emaFast && this._computed.emaSlow) {
      const n = this._computed.emaFast.length;
      const f = this._computed.emaFast[n - 1], s = this._computed.emaSlow[n - 1];
      if (f != null && s != null && s !== 0) trend = Math.abs(f - s) / Math.abs(s);
    }

    // momentum conviction: RSI distance beyond the midline
    const conf = Math.min(1, Math.abs((rsiVal || 50) - 50) / 20);

    let score = 0.5
      + 0.4 * (conf - 0.5)
      + Math.min(0.4, trend * 400)
      - Math.min(0.3, vol * 200);
    score = Math.max(0, Math.min(1, score));
    const heur = b.min + score * (b.max - b.min);

    const parts = [[heur, 1]];
    const scan = this._scanBestHorizon(candles, p);
    if (scan && scan.d >= b.min && scan.d <= b.max) parts.push([scan.d, 1.4]); // market evidence weighs most
    const selfD = this._bestLearnedDuration(p);
    if (selfD != null) parts.push([selfD, 1]);
    let acc = 0, wsum = 0;
    for (const part of parts) { acc += part[0] * part[1]; wsum += part[1]; }
    let dur = Math.round(acc / wsum);

    // fresh volatility spike shortens contracts regardless of what worked before
    if (vol > 0.002) dur -= 1;

    // ── LOSS RECOVERY: shorten during losing streaks ──
    // When the bot is in a recovery cycle (martingale active) or on a
    // consecutive-loss streak, shorter durations reduce exposure and give
    // the bot more chances to find a winning entry.  The higher the loss
    // step, the shorter the duration — this complements the martingale
    // stake increase with a time-risk reduction.
    const recStep = this._recStep || 0;
    const consec = this._consec || 0;
    if (recStep > 0 || consec >= 2) {
      const lossPressure = Math.max(recStep, consec - 1);
      dur -= Math.min(lossPressure, Math.floor((b.max - b.min) * 0.4));
    }

    // ── ENGINE CONVICTION BOOST: longer when trend is strong ──
    // When the trend engine gives a high-conviction verdict in the trade
    // direction, the market has genuine travel — allow a longer duration
    // to capture more of the move.  This counterbalances the loss-recovery
    // shortening when the trend is actually strong.
    if (this._computed && this._computed.engine) {
      const eng = this._computed.engine;
      const n = (eng.state || []).length;
      if (n > 0) {
        const lastI = n - 1;
        const engState = eng.state[lastI];
        const engScore = eng.score ? eng.score[lastI] : null;
        if (engScore != null && engScore >= 65 && engState !== "chop" && engState !== "spike") {
          dur += 1;
        }
      }
    }

    return Math.max(b.min, Math.min(b.max, dur));
  },

  // ─────────────────────────────────────────────────────────────
  //  CALCULATE — precompute indicator series once per tick
  // ─────────────────────────────────────────────────────────────
  calculate(data, params) {
    if (!data || !data.length) return [];
    const p = Object.assign({}, this.defaultParams, params || {});
    const closes = data.map((c) => c.close);

    this._computed = {
      allData: data,
      closes,
      emaFast: this._ema(closes, p.emaFast),
      emaSlow: this._ema(closes, p.emaSlow),
      emaMacro: this._ema(closes, Math.max(10, parseInt(p.trendEma) || 100)),
      rsi: this._rsi(closes, p.rsiPeriod),
      atr: this._atr(data, 14),
      er: this._er(closes, 20),
      dmi: p.useAdx === false ? null
        : this._dmi(data, Math.max(5, parseInt(p.adxPeriod) || 14)),
    };
    this._computed.zones = p.useZones === false ? [] : this._buildZones(data, this._computed.atr, p);
    // window-2 trend series — the arming condition made visible:
    // fast−slow EMA gap (histogram) + 9-EMA signal of that gap
    const tl = [];
    for (let t = 0; t < data.length; t++) {
      const f = this._computed.emaFast[t], s2 = this._computed.emaSlow[t];
      tl.push(f != null && s2 != null ? f - s2 : null);
    }
    this._computed.trendLine = tl;
    this._computed.trendSig = this._ema(tl.map((v) => v == null ? 0 : v), 9);
    // consecutive bars holding the same EMA-gap sign — feeds the
    // post-loss relearn gate and the cut-loss detector
    {
      const gs = new Array(tl.length).fill(0);
      let st = 0, lastS = 0;
      for (let t2 = 0; t2 < tl.length; t2++) {
        const v = tl[t2];
        const sg = v == null ? 0 : (v > 0 ? 1 : v < 0 ? -1 : 0);
        if (sg !== 0) st = sg === lastS ? st + 1 : 1;
        else st = 0;
        if (sg !== 0) lastS = sg;
        gs[t2] = st;
      }
      this._computed.gapStreak = gs;
    }
    if (p.useZones !== false && p.useRejections !== false) {
      // rejection walls join the S/R pool — bounce scoring, target
      // capping, CLEARED RUN and the level requirement all see them
      this._computed.zones = this._computed.zones.concat(
        this._buildRejections(data, this._computed.atr, p));
    }
    this._computed.press = data.map((_, t) => this._pressure(data, t, p));
    this._computed.smc = p.useSmc === false
      ? { obs: [], fvgs: [], events: [] }
      : this._buildSmc(data, this._computed.atr, p);
    this._computed.patterns = p.usePatterns === false
      ? []
      : this._buildPatterns(data, this._computed.atr, p);
    // ── TREND ENGINE — one fused verdict per bar (see header) ──
    this._computeTrendEngine(this._computed, p);
    this._lastDataLen = data.length;
    this._lastParamsKey = JSON.stringify(p);
    return closes;
  },

  _ensureComputed(candles, params) {
    const p = Object.assign({}, this.defaultParams, params || {});
    if (!this._computed ||
        this._lastDataLen !== candles.length ||
        this._lastParamsKey !== JSON.stringify(p)) {
      this.calculate(candles, p);
    }
  },

  // Estimated current equity: the user's stated balance plus this
  // session's realised P&L. 0 when no balance is provided (guard off).
  _estimatedEquity: function (p) {
    const bal = parseFloat(p.accountBalance) || 0;
    if (!(bal > 0)) return 0;
    return bal + (this._sessionPnl || 0);
  },

  // Is the session in "near-target" territory? Once equity reaches this
  // fraction of the growth goal we start capping stakes hard so the
  // result is protected instead of risked away chasing a multiplier.
  _nearTargetFactor: function (p) {
    const eq = this._estimatedEquity(p);
    const goal = parseFloat(p.targetBalance) || 0;
    if (!(eq > 0) || !(goal > 0)) return 1;
    if (eq >= goal) return 0.2;                 // reached goal → tiny stake
    const gap = goal - eq;
    if (gap <= goal * 0.25) return 0.5;         // within 25% → half size
    return 1;
  },

  // Stake: flat unless martingale is ON — then base × multiplier^step
  // while chasing losses, clamped to maxStake. Resets via _recStep = 0
  // on any win (handled in onTradeResult).
  //
  // Small-account safety (active when accountBalance > 0):
  //   1. The escalated recovery stake is capped so that the ENTIRE worst-
  //      case martingale chain (maxRecoverySteps losing trades) can never
  //      expose more than maxRiskPct × estimated equity. The risk budget
  //      is spread evenly across the allowed steps, so a $50 account with
  //      a 10% cap and 5 steps puts a ~$1 per-step ceiling on recovery —
  //      a cold run cannot wipe it.
  //   2. A near-target / at-goal de-risk factor shrinks the stake as
  //      equity approaches the growth goal, protecting the result.
  _nextStake: function (params) {
    const base = parseFloat(params.stake) || 1;
    const near = this._nearTargetFactor(params);
    const cap = parseFloat(params.maxStake);
    const capS = (v) => {
      let s = v;
      if (isFinite(cap) && cap > 0) s = Math.min(s, cap);
      if (!isFinite(s) || s <= 0) s = base;
      return Math.round(s * 100) / 100;
    };

    if (!params.martingale) {
      return capS(base * (near < 1 ? Math.max(near, 0.5) : 1));
    }
    const mult = parseFloat(params.recoveryMultiplier) || 2;
    const step = mult > 1 ? (this._recStep || 0) : 0;
    let s = base * Math.pow(mult, step);

    // ── equity-backed chain cap ──
    const eq = this._estimatedEquity(params);
    if (eq > 0) {
      const riskFrac = parseFloat(params.maxRiskPct);
      const steps = Math.max(1, parseInt(params.maxRecoverySteps) || 4);
      if (isFinite(riskFrac) && riskFrac > 0) {
        // per-step budget that keeps the whole chain under maxRiskPct
        const perStepCap = Math.max(base, (eq * riskFrac) / steps);
        s = Math.min(s, perStepCap);
      }
    }

    // near-target de-risk applies to the escalated stake too
    if (near < 1) s *= Math.max(near, 0.5);

    return capS(s);
  },

  // ─────────────────────────────────────────────────────────────
  //  ENTRY LOCATION SCORING — is price at a good PLACE for this side?
  //  Returns { quality, tags, avoid } given the already-agreed side.
  //  Bonuses mark textbook spots (pullback / zone bounce / breakout);
  //  penalties flag areas to stay out of (overextension, wall ahead,
  //  chop, spike-chasing).
  // ─────────────────────────────────────────────────────────────
  _entryContext(c, data, i, cur, side, params) {
    const p = Object.assign({}, this.defaultParams, params || {});
    const atr = c.atr ? c.atr[i] : null;
    if (!atr || atr <= 0) return { quality: null, tags: [], avoid: "ATR WARMUP", vetoes: [], target: null, cut: null, rangeHi: null, rangeLo: null };

    const price = cur.close;
    const f = c.emaFast[i], s = c.emaSlow[i];
    let quality = 50;
    const tags = [];
    const avoids = [];
    const vetoes = [];

    // nearest supportive zone behind us & opposing wall ahead of us
    let supBehind = null, resAhead = null;   // for UP: sup below, res above
    for (const z of (c.zones || [])) {
      if (side === "up") {
        if (z.level <= price && (supBehind == null || z.level > supBehind.level)) supBehind = z;
        if (z.level > price && (resAhead == null || z.level < resAhead.level)) resAhead = z;
      } else {
        if (z.level >= price && (supBehind == null || z.level < supBehind.level)) supBehind = z;
        if (z.level < price && (resAhead == null || z.level > resAhead.level)) resAhead = z;
      }
    }

    // ── ENTER: pullback near the fast EMA in trend direction
    const pullAtr = Math.abs(price - f) / atr;
    if (pullAtr <= 0.8) { quality += 25; tags.push("PULLBACK"); }

    // what this market considers a NORMAL pull distance from the fast EMA?
    // (self-calibrating baseline so trends aren't punished for trending)
    let pulls = 0, pn = 0;
    const pb = Math.min(30, i);
    for (let j = i - pb; j < i; j++) {
      const a = c.atr[j];
      if (a && a > 0) { pulls += Math.abs(data[j].close - c.emaFast[j]) / a; pn++; }
    }
    const typPull = pn ? pulls / pn : pullAtr;
    const chaseAt = Math.max(1.25, typPull * (parseFloat(p.chaseFactor) || 1.8));

    // ── ENTER: sitting on a zone that supports our side
    if (supBehind) {
      const d = Math.abs(price - supBehind.level) / atr;
      if (d <= (parseFloat(p.zoneTouchAtr) || 0.6)) {
        quality += 20 + Math.min(10, supBehind.hits);   // stronger zone = more bonus
        tags.push("ZONE BOUNCE");
      }
    }

    // ── recent range edges (20-candle extremes) — breakout fuel & walls
    const lb = Math.min(20, i - 1);
    let rangeHi = null, rangeLo = null;
    if (lb >= 5) {
      for (let j = i - lb; j < i; j++) {
        if (rangeHi == null || data[j].high > rangeHi) rangeHi = data[j].high;
        if (rangeLo == null || data[j].low < rangeLo) rangeLo = data[j].low;
      }
      // ── ENTER: fresh breakout beyond the prior 20-candle extreme
      if (side === "up" && price > rangeHi) { quality += 15; tags.push("BREAKOUT"); }
      if (side === "down" && price < rangeLo) { quality += 15; tags.push("BREAKDOWN"); }
    }

    // ── ENTER: riding the slow EMA as dynamic support/resistance
    const sSlope = s - c.emaSlow[i - 3];
    const dSlow = Math.abs(price - s) / atr;
    if ((side === "up" && sSlope > 0 && price > s && dSlow <= 0.9) ||
        (side === "down" && sSlope < 0 && price < s && dSlow <= 0.9)) {
      quality += 15; tags.push("TREND SUPPORT");
    }

    // ── AVOID: chasing — stretched much farther from the fast EMA than
    // this market's own typical pull (auto-scaled, so established trends
    // are not blocked just for trending)
    if (pullAtr > chaseAt) {
      quality -= 30; avoids.push("OVEREXTENDED");
    }

    // ── AVOID: opposing wall directly ahead — no room to run
    if (resAhead) {
      const room = Math.abs(resAhead.level - price) / atr;
      if (room <= (parseFloat(p.zoneTouchAtr) || 0.6) * 1.3) {
        quality -= 35;
        avoids.push(side === "up" ? "RESISTANCE AHEAD" : "SUPPORT BELOW");
      }
    }

    // ── AVOID: chop — EMA cloud thinner than market noise
    const gapAtr = Math.abs(f - s) / atr;
    if (gapAtr < (parseFloat(p.chopMinAtr) || 0.15)) {
      quality -= 25; avoids.push("CHOP");
    }

    // ── AVOID: giant spike candle — likely mean-reversion trap
    const body = Math.abs(cur.close - cur.open);
    if (body > 2 * atr) {
      quality -= 15; avoids.push("SPIKE CHASE");
    }

    // ── SMART MONEY CONCEPTS confluence ──
    if (p.useSmc !== false && c.smc) {
      const zt = parseFloat(p.zoneTouchAtr) || 0.6;
      // order-block retest in our favor — big players defended here
      for (const ob of c.smc.obs) {
        if (ob.invalidated) continue;
        const near = price <= ob.top + atr * zt && price >= ob.bottom - atr * zt;
        if (near && ((side === "up" && ob.side === "bull") ||
                     (side === "down" && ob.side === "bear"))) {
          quality += 20 + (ob.touched ? 0 : 5);   // fresh OB = stronger
          tags.push(ob.touched ? "OB RETEST" : "FRESH OB");
          break;
        }
      }
      // fresh unfilled FVG behind the trade adds confluence
      for (const g of c.smc.fvgs) {
        if (g.filled || g.gi < i - 40) continue;
        const behind = side === "up"
          ? g.bottom <= price + atr * zt && g.top >= s
          : g.top >= price - atr * zt && g.bottom <= s;
        if (behind) { quality += 10; tags.push("FVG"); break; }
      }
    }

    // ── CHART PATTERNS — classic formations vote with their bias ──
    // A recent opposing formation is a wall: veto outright. A recent
    // favouring one is confluence: bonus. Wedges never vote.
    if (p.usePatterns !== false && c.patterns && c.patterns.length) {
      for (const pt of c.patterns) {
        if (!pt.logic) continue;
        if (pt.gi1 < i - 20) break;               // newest first → rest older
        const favours = (side === "up") === (pt.bias === "bullish");
        if (favours) {
          quality += 12;
          tags.push(pt.type);
          break;
        }
        vetoes.push("PATTERN: " + pt.type);
        break;
      }
    }

    // ── CANDLE TYPE at the trigger bar — conviction or hesitation? ──
    const ct = this._candleType(cur, data[i - 1], atr);
    this._lastCandleType = ct.type;
    if ((side === "up") === (ct.bias === "bullish") &&
        /MARUBOZU|ENGULF/.test(ct.type)) {
      quality += 6;
      tags.push("STRONG CANDLE");
    } else if (ct.type === "DOJI" || ct.type === "SPINNING TOP") {
      quality -= 5;
      avoids.push("INDECISION CANDLE");
    }

    // ── MARKET PRESSURE — trade WITH the dominant flow, not against it.
    // Strong adverse pressure is a discount; strong aligned pressure
    // confirms the move has real buyers/sellers behind it.
    const press = c.press && c.press[i] != null ? c.press[i] : null;
    this._lastPressure = press;
    if (press != null) {
      const fav = side === "up" ? press : -press;   // +1 fully favourable
      if (fav < -0.15) {
        quality -= 20;
        avoids.push(side === "up" ? "BEAR PRESSURE" : "BULL PRESSURE");
      } else if (fav > 0.35) {
        quality += 12; tags.push("PRESSURE+");
      }
    }

    // ── LEVEL REQUIREMENT (`requireLevel`) — no trading in dead space.
    // Every entry must stand on structure: an S/R zone beside price,
    // the slow EMA as dynamic support, a fresh range breakout, or an
    // SMC level (order block / fair-value gap). Entries floating
    // between levels are refused outright. (Runs after every
    // tag-producing section so SMC levels count.)
    if (p.useZones !== false && p.requireLevel !== false &&
        !tags.some(t => t === "ZONE BOUNCE" || t === "TREND SUPPORT" ||
          t === "BREAKOUT" || t === "BREAKDOWN" ||
          t === "OB RETEST" || t === "FRESH OB" || t === "FVG")) {
      quality = Math.min(quality, 20);
      avoids.push("NO LEVEL HERE");
    }

    // ── REVERSAL GUARDS — hard vetoes: never fire into a flip ──
    // These ignore the quality score entirely: a beautiful pullback
    // straight into a fresh CHoCH / divergence / rejection is still a
    // reversal area, and reversal areas are not safe entries.
    if (p.hardVetos !== false) {
      // 1. structure flipped against us (CHoCH, last 12 candles)
      for (const ev of ((c.smc && c.smc.events) || [])) {
        if (ev.gi < i - 12) continue;
        if (ev.type === "CHoCH" &&
            ((side === "up" && ev.dir === "down") ||
             (side === "down" && ev.dir === "up"))) {
          vetoes.push("CHoCH FLIP");
          break;
        }
      }

      // 2. momentum divergence via WINDOWED extremes — the recent push
      // (last 8 bars) vs the structure before it (prior 24): a higher
      // price extreme on weaker RSI = exhaustion (bearish); a lower low
      // on stronger RSI = sellers exhausting (bullish).
      // Widened proximity gate (1.5 ATR) so divergence catches the
      // FIRST candle of a reversal, not just the extreme itself.
      const rStart = i - 7;
      const pStart = Math.max(0, rStart - 24);
      if (pStart < rStart) {
        let rb = -1, pb = -1, rl = -1, pl2 = -1;
        for (let t = rStart; t <= i; t++) {
          if (rb < 0 || data[t].high > data[rb].high) rb = t;
          if (rl < 0 || data[t].low < data[rl].low) rl = t;
        }
        for (let t = pStart; t < rStart; t++) {
          if (pb < 0 || data[t].high > data[pb].high) pb = t;
          if (pl2 < 0 || data[t].low < data[pl2].low) pl2 = t;
        }
        // Bearish divergence: higher price extreme on weaker RSI
        // Widened to 1.5 ATR from extreme so we catch the first
        // reversal candle, not just the exact top.
        if (rb >= 0 && pb >= 0 && rb - pb >= 4 &&
            data[rb].high > data[pb].high &&
            price > data[rb].high - atr * 1.5 &&
            c.rsi[rb] != null && c.rsi[pb] != null &&
            c.rsi[rb] < c.rsi[pb] - 5) vetoes.push("BEAR DIV");
        // Bullish divergence: lower low on stronger RSI
        if (rl >= 0 && pl2 >= 0 && rl - pl2 >= 4 &&
            data[rl].low < data[pl2].low &&
            price < data[rl].low + atr * 1.5 &&
            c.rsi[rl] != null && c.rsi[pl2] != null &&
            c.rsi[rl] > c.rsi[pl2] + 5) vetoes.push("BULL DIV");
      }

      // 2b. MOMENTUM-BODY DIVERGENCE — price makes a new high/low but
      // the candle bodies of the recent push are shrinking compared to
      // the prior push. Shrinking bodies = distribution in progress:
      // big players are unloading into the rally. This is the "volume
      // divergence" proxy when actual volume data is unavailable.
      if (rangeHi != null && rangeLo != null) {
        // find the most recent push high (last 10 bars) and the prior
        // push high (bars 15-30 back) — compare their average body sizes
        let pushHi = -1, pushHiBody = 0, pushHiN = 0;
        for (let t = Math.max(0, i - 9); t <= i; t++) {
          if (data[t].high >= (pushHi < 0 ? -Infinity : data[pushHi].high)) pushHi = t;
          const b = Math.abs(data[t].close - data[t].open);
          if (b > 0) { pushHiBody += b; pushHiN++; }
        }
        let prevHi = -1, prevHiBody = 0, prevHiN = 0;
        for (let t = Math.max(0, i - 30); t <= Math.max(0, i - 10); t++) {
          if (data[t].high >= (prevHi < 0 ? -Infinity : data[prevHi].high)) prevHi = t;
          const b = Math.abs(data[t].close - data[t].open);
          if (b > 0) { prevHiBody += b; prevHiN++; }
        }
        if (side === "up" && pushHi >= 0 && prevHi >= 0 && pushHiN > 0 && prevHiN > 0) {
          const curAvgBody = pushHiBody / pushHiN;
          const prvAvgBody = prevHiBody / prevHiN;
          // new high but bodies 40%+ smaller = distribution
          if (data[pushHi].high >= data[prevHi].high && curAvgBody < prvAvgBody * 0.6) {
            vetoes.push("BODY DIV");
          }
        }
        // mirror for shorts: lower low with shrinking bearish bodies
        let pushLo = -1, pushLoBody = 0, pushLoN = 0;
        for (let t = Math.max(0, i - 9); t <= i; t++) {
          if (data[t].low <= (pushLo < 0 ? Infinity : data[pushLo].low)) pushLo = t;
          const b = Math.abs(data[t].close - data[t].open);
          if (b > 0) { pushLoBody += b; pushLoN++; }
        }
        let prevLo = -1, prevLoBody = 0, prevLoN = 0;
        for (let t = Math.max(0, i - 30); t <= Math.max(0, i - 10); t++) {
          if (data[t].low <= (prevLo < 0 ? Infinity : data[prevLo].low)) prevLo = t;
          const b = Math.abs(data[t].close - data[t].open);
          if (b > 0) { prevLoBody += b; prevLoN++; }
        }
        if (side === "down" && pushLo >= 0 && prevLo >= 0 && pushLoN > 0 && prevLoN > 0) {
          const curAvgBody = pushLoBody / pushLoN;
          const prvAvgBody = prevLoBody / prevLoN;
          if (data[pushLo].low <= data[prevLo].low && curAvgBody < prvAvgBody * 0.6) {
            vetoes.push("BODY DIV");
          }
        }
      }

      // 2c. FRACTAL STRUCTURE DEGRADATION — a lower high in an uptrend
      // (or higher low in downtrend) signals the trend is losing
      // structural conviction. Uses confirmed swing pivots from the
      // SMC build: the two most recent swing highs/lows in our
      // direction are compared. If the latest is weaker, the trend is
      // rolling over and entries are dangerous.
      {
        const sEvents = (c.smc && c.smc.events) || [];
        // collect the last 2 swing highs and swing lows from SMC events
        const bosUp = [], bosDn = [];
        for (let k = sEvents.length - 1; k >= 0 && (bosUp.length < 2 || bosDn.length < 2); k--) {
          const ev = sEvents[k];
          if (ev.type === "BOS" || ev.type === "CHoCH") {
            if (ev.dir === "up" && bosUp.length < 2) bosUp.push(ev);
            if (ev.dir === "down" && bosDn.length < 2) bosDn.push(ev);
          }
        }
        // uptrend weakening: two consecutive up-breaks, but the second
        // broke a LOWER level than the first = lower high structure
        if (side === "up" && bosUp.length >= 2 && bosUp[0].gi > bosUp[1].gi) {
          if (bosUp[0].level < bosUp[1].level) {
            vetoes.push("LOWER HIGH");
          }
        }
        // downtrend weakening: two consecutive down-breaks, but the
        // second broke a HIGHER level = higher low structure
        if (side === "down" && bosDn.length >= 2 && bosDn[0].gi > bosDn[1].gi) {
          if (bosDn[0].level > bosDn[1].level) {
            vetoes.push("HIGHER LOW");
          }
        }
      }

      // 3. rejection wick against the trade (previous + current candle)
      for (const cd of [data[i - 1], cur]) {
        if (!cd) continue;
        const rng = cd.high - cd.low;
        if (rng >= atr * 0.8) {
          const upWick = cd.high - Math.max(cd.open, cd.close);
          const dnWick = Math.min(cd.open, cd.close) - cd.low;
          const clsPos = (cd.close - cd.low) / rng;
          if (side === "up" && upWick >= rng * 0.55 && clsPos < 0.45 &&
              !vetoes.includes("SELL REJECTION")) vetoes.push("SELL REJECTION");
          if (side === "down" && dnWick >= rng * 0.55 && clsPos > 0.55 &&
              !vetoes.includes("BUY REJECTION")) vetoes.push("BUY REJECTION");
        }
      }
      // 4. engulfing candle flipping against the trade
      {
        const pv = data[i - 1], pvp = data[i - 2];
        if (pv && pvp) {
          const bearEngulf = pv.close < pv.open && pvp.close > pvp.open &&
            pv.open >= pvp.close && pv.close <= pvp.open;
          const bullEngulf = pv.close > pv.open && pvp.close < pvp.open &&
            pv.open <= pvp.close && pv.close >= pvp.open;
          if (side === "up" && bearEngulf) vetoes.push("BEAR ENGULF");
          if (side === "down" && bullEngulf) vetoes.push("BULL ENGULF");
        }
      }

      // 4b. EXHAUSTION CANDLE VETOES — candlestick patterns that signal
      // reversal at extremes. The bot classifies these but only uses
      // them for quality scoring. Here they become hard vetoes when
      // they appear against the trade at a dangerous position.
      {
        const ctEx = this._candleType(cur, data[i - 1], atr);
        const posEx = rangeHi != null && rangeLo != null
          ? (price - rangeLo) / Math.max(rangeHi - rangeLo, 1e-9) : 0.5;
        // Shooting star at the top of a rally = classic reversal signal
        if (side === "up" && ctEx.type === "SHOOTING STAR" && posEx >= 0.7) {
          vetoes.push("EXHAUSTION STAR");
        }
        // Doji / spinning top after a run of green candles at the top
        // = indecision after exhaustion. The market can't decide to
        // go higher, which means sellers are stepping in.
        if (side === "up" && (ctEx.type === "DOJI" || ctEx.type === "SPINNING TOP") &&
            posEx >= 0.75) {
          // count consecutive green candles before this doji
          let dRun = 0;
          for (let t = i - 1; t >= 1; t--) {
            if (data[t].close > data[t].open) dRun++;
            else break;
          }
          if (dRun >= 2) vetoes.push("DOJI AT TOP");
        }
        // Mirror: hammer at bottom of drop, doji at bottom after run
        if (side === "down" && ctEx.type === "HAMMER" && posEx <= 0.3) {
          vetoes.push("EXHAUSTION HAMMER");
        }
        if (side === "down" && (ctEx.type === "DOJI" || ctEx.type === "SPINNING TOP") &&
            posEx <= 0.25) {
          let dRun = 0;
          for (let t = i - 1; t >= 1; t--) {
            if (data[t].close < data[t].open) dRun++;
            else break;
          }
          if (dRun >= 2) vetoes.push("DOJI AT BOTTOM");
        }
      }

      // 4c. FORMING DOUBLE TOP / DOUBLE BOTTOM — when price revisits
      // a recent swing high/low within 0.3 ATR and shows rejection
      // (close below open for top, above open for bottom), this is a
      // live double top/bottom forming. Buying into the second peak is
      // the most common reversal trap.
      if (rangeHi != null && rangeLo != null && i >= 5) {
        // find the highest high in the last 20 bars (excluding the
        // most recent 3 bars which form the "second peak")
        let peakIdx = -1;
        for (let t = Math.max(0, i - 20); t <= i - 3; t++) {
          if (peakIdx < 0 || data[t].high > data[peakIdx].high) peakIdx = t;
        }
        if (peakIdx >= 0) {
          const peakPx = data[peakIdx].high;
          const distPk = Math.abs(price - peakPx) / atr;
          // price is within 0.3 ATR of the prior peak AND the candle
          // is bearish (close < open) = second peak rejection
          if (side === "up" && distPk <= 0.3 && cur.close < cur.open) {
            vetoes.push("DOUBLE TOP");
          }
          // mirror: find lowest low in last 20 bars, price near it
          let troughIdx = -1;
          for (let t = Math.max(0, i - 20); t <= i - 3; t++) {
            if (troughIdx < 0 || data[t].low < data[troughIdx].low) troughIdx = t;
          }
          if (troughIdx >= 0) {
            const troughPx = data[troughIdx].low;
            const distTr = Math.abs(price - troughPx) / atr;
            if (side === "down" && distTr <= 0.3 && cur.close > cur.open) {
              vetoes.push("DOUBLE BOTTOM");
            }
          }
        }
      }

      // 5. liquidity sweep — failed breakout beyond the range extreme:
      // wicked above the high but closed back under mid = stop hunt done,
      // upside fuel spent → veto Higher entries (mirror for Lower)
      if (rangeHi != null) {
        const rMid = (rangeHi + rangeLo) / 2;
        for (let t = Math.max(1, i - 1); t <= i; t++) {
          const cd = data[t];
          if (!cd) continue;
          if (side === "up" && cd.high > rangeHi + atr * 0.1 && cd.close < rMid) {
            vetoes.push("SWEEP ABOVE"); break;
          }
          if (side === "down" && cd.low < rangeLo - atr * 0.1 && cd.close > rMid) {
            vetoes.push("SWEEP BELOW"); break;
          }
        }
      }

      // 6. fallen knife / rocket chase — a violent adverse candle inside
      // the last 8 bars, measured against the PRE-SHOCK volatility
      // baseline (ATR from 20 bars back). The market just moved far too
      // hard against this side for the bounce to be trusted yet.
      const atrBase = c.atr[Math.max(0, i - 20)] || atr;
      for (let t = Math.max(1, i - 7); t <= i; t++) {
        const bodyT = data[t].close - data[t].open;
        if (side === "up" && bodyT <= -1.5 * atrBase) { vetoes.push("FALLEN KNIFE"); break; }
        if (side === "down" && bodyT >= 1.5 * atrBase) { vetoes.push("ROCKET CHASE"); break; }
      }

      // 6b. VOLATILITY SQUEEZE → BURST — ATR contracting for several
      // bars then suddenly expanding is a regime shift: the market was
      // quiet and is now chaotic. Entries during the transition are
      // dangerous because direction is unreliable until volatility
      // settles. Detect: ATR rising >40% over 3 bars after a period
      // of decline (ATR was falling for 5+ bars before the burst).
      if (i >= 25) {
        const aNow = c.atr[i];
        const a3 = c.atr[Math.max(0, i - 3)];
        const a8 = c.atr[Math.max(0, i - 8)];
        if (aNow > 0 && a3 > 0 && a8 > 0) {
          const expansion = (aNow - a3) / a3;           // how much ATR grew
          // check if ATR was declining before the burst
          let declining = 0;
          for (let t = i - 8; t <= i - 3; t++) {
            if (c.atr[t] < c.atr[t - 1]) declining++;
          }
          if (expansion > 0.4 && declining >= 3) {
            vetoes.push("VOL BURST");
          }
        }
      }

      // 7. EXTENDED — price too far beyond value (the fast EMA): that
      // is buying the top of a push, not entering at a pullback. Hard
      // cap with no breakout exception — patience beats chasing.
      const extAtr = (price - f) / atr;
      const maxExt = parseFloat(p.maxExtAtr) || 1.2;
      if (side === "up" && extAtr > maxExt) vetoes.push("EXTENDED");
      else if (side === "down" && -extAtr > maxExt) vetoes.push("EXTENDED");

      // 7b. DEEP RETRACEMENT — a pullback that exceeds 78.6% of the
      // prior impulse leg signals trend failure. In a healthy uptrend
      // pullbacks stay shallow (38-62% fib). A deep retrace means
      // sellers have overwhelmed buyers and the trend is likely done.
      // Uses the recent swing extremes from SMC events to define the
      // impulse leg. Falls back to the 20-candle range when pivots
      // are unavailable.
      if (i >= 10 && atr > 0) {
        // find the most recent impulse end: the swing high (for up)
        // or swing low (for down) in the last 30 bars
        let impEnd = null, impStart = null;
        const lookDeep = Math.min(30, i);
        if (side === "up") {
          // impulse: from a swing low up to a swing high
          // find highest high in last 30 bars
          let hiIdx = -1;
          for (let t = i - lookDeep; t < i; t++) {
            if (hiIdx < 0 || data[t].high > data[hiIdx].high) hiIdx = t;
          }
          if (hiIdx >= 0) {
            impEnd = data[hiIdx].high;
            // find the lowest low before that high (the impulse start)
            let loIdx = -1;
            for (let t = Math.max(0, i - lookDeep); t < hiIdx; t++) {
              if (loIdx < 0 || data[t].low < data[loIdx].low) loIdx = t;
            }
            if (loIdx >= 0) impStart = data[loIdx].low;
          }
          if (impEnd != null && impStart != null && impEnd > impStart) {
            const impulse = impEnd - impStart;
            const retrace = impEnd - price;
            const pctRetrace = retrace / impulse;
            // deep retrace: more than 78.6% of the impulse retraced
            if (pctRetrace > 0.786) vetoes.push("DEEP RETRACE");
            // also veto if retrace exceeds 1.5 ATR from the impulse end
            if (retrace > atr * 1.5) vetoes.push("DEEP RETRACE");
          }
        } else {
          // impulse: from a swing high down to a swing low
          let loIdx = -1;
          for (let t = i - lookDeep; t < i; t++) {
            if (loIdx < 0 || data[t].low < data[loIdx].low) loIdx = t;
          }
          if (loIdx >= 0) {
            impEnd = data[loIdx].low;
            let hiIdx = -1;
            for (let t = Math.max(0, i - lookDeep); t < loIdx; t++) {
              if (hiIdx < 0 || data[t].high > data[hiIdx].high) hiIdx = t;
            }
            if (hiIdx >= 0) impStart = data[hiIdx].high;
          }
          if (impEnd != null && impStart != null && impStart > impEnd) {
            const impulse = impStart - impEnd;
            const retrace = price - impEnd;
            const pctRetrace = retrace / impulse;
            if (pctRetrace > 0.786) vetoes.push("DEEP RETRACE");
            if (retrace > atr * 1.5) vetoes.push("DEEP RETRACE");
          }
        }
      }

      // 8b. CONSECUTIVE RUN — buying after a string of green candles
      // at the top of the range is chasing a move that's already
      // happened. Count how many consecutive same-colour candles lead
      // into this bar; 3+ at 75%+ of range = overbought exhaustion.
      if (rangeHi != null && rangeLo != null) {
        const posRun = (price - rangeLo) / Math.max(rangeHi - rangeLo, 1e-9);
        let cRun = 0;
        for (let t = i; t >= 1; t--) {
          const up = data[t].close > data[t].open;
          if (side === "up" ? up : !up) cRun++;
          else break;
        }
        if (side === "up" && cRun >= 3 && posRun >= 0.75) vetoes.push("RUN CHASE");
        else if (side === "down" && cRun >= 3 && posRun <= 0.25) vetoes.push("DROP CHASE");
      }

      // 8c. RSI SLOPE — RSI rising steeply into overbought territory
      // signals the push is late-stage: buyers are getting exhausted.
      // RSI slope = change over the last 3 bars; above 3 per bar
      // with RSI already above 60 = vertical momentum into exhaustion.
      {
        const rsiI = c.rsi ? c.rsi[i] : null;
        const rsiP3 = c.rsi ? c.rsi[Math.max(0, i - 3)] : null;
        if (rsiI != null && rsiP3 != null) {
          const rsiSlope = (rsiI - rsiP3) / 3;
          if (side === "up" && rsiI >= 60 && rsiSlope > 3) vetoes.push("RSI TOPPING");
          else if (side === "down" && rsiI <= 40 && rsiSlope < -3) vetoes.push("RSI BOTTOMING");
        }
      }

      // 8d. EMA SLOPE FLATTENING — the slow EMA's slope decelerating
      // is the #1 early warning of a trend rollover. When the slope
      // drops below 30% of what it was 10 bars ago, the trend is
      // losing its driving force and a reversal is imminent. Combined
      // with price being near the slow EMA (the "decision zone"), this
      // is a high-probability reversal setup.
      if (i >= 13 && s != null) {
        const slopeNow = s - c.emaSlow[i - 3];
        const slopePrev = c.emaSlow[Math.max(0, i - 10)] -
                          c.emaSlow[Math.max(0, i - 13)];
        if (slopePrev !== 0 && slopeNow !== 0) {
          const slopeRatio = Math.abs(slopeNow) / Math.abs(slopePrev);
          const distSlow = Math.abs(price - s) / atr;
          // slope flattened to less than 30% of its prior strength
          // AND price is within 1 ATR of the slow EMA (decision zone)
          if (slopeRatio < 0.3 && distSlow <= 1.0) {
            vetoes.push("EMA FLATTENING");
          }
        }
      }

      // 8. EXHAUSTION GUARD (`useExhaustionGuard`) — tiered protection
      // against buying the top / selling the bottom:
      //   • TIER 1 (posE >= 0.95): HARD BLOCK — never buy at the very
      //     top of range regardless of candles. That is where late buyers
      //     get filled before mean reversion.
      //   • TIER 2 (posE >= exhPos): BLOCK when vertical run OR chasing
      //     OR RSI already elevated — one of these alone is noise, but
      //     price at 80%+ of range with any of these = exhaustion risk.
      if (p.useExhaustionGuard !== false && rangeHi != null && rangeLo != null &&
          i >= 10) {
        const rngE = Math.max(rangeHi - rangeLo, 1e-9);
        const posE = (price - rangeLo) / rngE;
        let run = 0;
        for (let t = i; t >= 1; t--) {
          const up = data[t].close > data[t].open;
          if (side === "up" ? up : !up) run++;
          else break;
        }
        const chaseHard = pullAtr > chaseAt;
        const maxRun = Math.max(2, parseInt(p.exhMaxRun) || 3);
        const exhPos = parseFloat(p.exhRangePos) || 0.8;
        const rsiNow = c.rsi ? c.rsi[i] : 50;
        // TIER 1: at the absolute extreme — unconditional veto
        if (side === "up" && posE >= 0.95) vetoes.push("TOP OF RANGE");
        else if (side === "down" && posE <= 0.05) vetoes.push("BOTTOM OF RANGE");
        // TIER 2: near the extreme — veto when run OR chasing OR RSI elevated
        else if (side === "up" && posE >= exhPos &&
            (run >= maxRun || chaseHard || rsiNow >= 62)) vetoes.push("TOP OF RUN");
        else if (side === "down" && posE <= 1 - exhPos &&
                 (run >= maxRun || chaseHard || rsiNow <= 38)) vetoes.push("BOTTOM OF RUN");
      }

      // premium/discount nudge: late-range chasing scores down, and
      // at extreme positions it becomes a hard veto (not just a penalty)
      if (rangeHi != null) {
        const pos = (price - rangeLo) / Math.max(rangeHi - rangeLo, 1e-9);
        if (side === "up" && pos > 0.85 && !tags.includes("BREAKOUT")) {
          vetoes.push("PREMIUM TOP");
        } else if (side === "up" && pos > 0.75 && !tags.includes("BREAKOUT")) {
          quality -= 15; avoids.push("PREMIUM ZONE");
        }
        if (side === "down" && pos < 0.15 && !tags.includes("BREAKDOWN")) {
          vetoes.push("DISCOUNT BOTTOM");
        } else if (side === "down" && pos < 0.25 && !tags.includes("BREAKDOWN")) {
          quality -= 15; avoids.push("DISCOUNT ZONE");
        }
      }
    }

    // ── TRADE PLAN — where this trade would enter, target and cut ──
    const tgtMult = parseFloat(p.targetAtrMult) || 1.5;
    const cutMult = parseFloat(p.cutAtrMult) || 1.0;
    let target = side === "up" ? price + atr * tgtMult : price - atr * tgtMult;
    let cut = side === "up" ? price - atr * cutMult : price + atr * cutMult;
    // aim just before the nearest opposing zone if it caps the run
    const buf = atr * 0.15;
    if (resAhead) {
      if (side === "up" && resAhead.level < target) target = resAhead.level - buf;
      else if (side === "down" && resAhead.level > target) target = resAhead.level + buf;
      // ── ENTER: open runway between here and the target
      const room = Math.abs(resAhead.level - price) / atr;
      if (room > tgtMult * 1.3) { quality += 10; tags.push("CLEARED RUN"); }
    }
    // tighten the cut to sit just past the supporting structure when close
    if (supBehind) {
      const structural = supBehind.level + (side === "up" ? -buf : buf);
      if (side === "up" && structural < price && structural > cut) cut = structural;
      if (side === "down" && structural > price && structural < cut) cut = structural;
    }

    quality = Math.max(0, Math.min(100, Math.round(quality)));
    return { quality, tags, avoid: avoids.length ? avoids.join(" + ") : null,
             vetoes,
             target, cut, rangeHi, rangeLo };
  },

  // ─────────────────────────────────────────────────────────────
  //  GET SIGNAL — live auto-trading / backtest entry point
  // ─────────────────────────────────────────────────────────────
  getSignalAt: function (candles, index, params) {
    const p = Object.assign({}, this.defaultParams, params || {});
    // Remember the live (user-tuned) param set — the host hands raw
    // defaultParams to onTradeResult, which would silently disable
    // martingale / TP / SL. The freshest trading params win there.
    this._liveParams = p;
    this._ensureComputed(candles, p);

    if (!candles || index < Math.max(p.emaSlow, p.rsiPeriod) + 4) return null;
    const c = this._computed;
    const cur = candles[index];

    // Track REAL new candles (works live and in backtests; repeated
    // calls on the same tick don't inflate the cooldown).
    const tickKey = cur.time != null ? "t" + cur.time : "i" + index;
    if (tickKey !== this._lastTickKey) {
      this._lastTickKey = tickKey;
      this._ticksSinceTrade = (this._ticksSinceTrade || 0) + 1;
      if ((this._postLossLeft | 0) > 0) this._postLossLeft--;
      if (this._openTrade) this._openTrade.heldTicks = (this._openTrade.heldTicks || 0) + 1;
    }

    // Auto-cut an open trade whose trend has turned hopeless
    this._maybeCut(p);

    // stale-lock watchdog: missing settlement unlocks automatically
    // (uses the duration actually staked — which differs from the fixed
    // one when AI duration mode is ON)
    if (this._signalLocked) {
      var lockDur = this._pendingDuration != null ? this._pendingDuration : (parseInt(p.duration) || 5);
      var maxMs = (lockDur * (p.duration_unit === "s" ? 1000 : p.duration_unit === "m" ? 60000 : 2000)) + 20000;
      if (Date.now() - (this._signalLockedAt || 0) > maxMs) {
        this._signalLocked = false;
      } else {
        this._snapshotState(c, index, this._cutReason ? "CUT SENT · " + this._cutReason : "IN TRADE");
        return null;
      }
    }

    // TP / SL pause (+auto-resume countdown)
    if (this._tpHit || this._slHit) {
      if (p.autoResume !== false) {
        const delay = Math.max(1, parseInt(p.resumeAfterMin) || 10) * 60000;
        if (Date.now() - (this._pausedAt || 0) >= delay) {
          this._tpHit = false; this._slHit = false;
          this._sessionPnl = 0;
          this._recStep = 0;
          this._consec = 0;
        } else {
          this._snapshotState(c, index, "PAUSED");
          return null;
        }
      } else {
        this._snapshotState(c, index, "PAUSED");
        return null;
      }
    }

    // consecutive-loss hard guard
    if ((this._consec || 0) >= (parseInt(p.maxConsecutiveLosses) || 5)) {
      this._slHit = true;
      this._pausedAt = Date.now();
      this._snapshotState(c, index, "PAUSED");
      return null;
    }

    // ── RISK-OF-RUIN STOP — protect the "survive to grow" goal ──
    // If the user supplied a starting balance and equity has dropped to
    // riskOfRuinStop × that balance, trading halts for the session. This
    // is a hard cap independent of the martingale: it stops a small
    // account from being ground to zero during a cold streak.
    if (this._estimatedEquity(p) > 0) {
      const bal = parseFloat(p.accountBalance) || 0;
      const floorFrac = parseFloat(p.riskOfRuinStop) || 0;
      if (bal > 0 && floorFrac > 0 &&
          this._estimatedEquity(p) <= bal * floorFrac) {
        this._snapshotState(c, index, "RISK OF RUIN · STOP");
        return null;
      }
    }

    // cooldown between trades
    if ((this._ticksSinceTrade || 0) < (parseInt(p.cooldownTicks) || 0) + 1) {
      this._snapshotState(c, index, "COOLDOWN");
      return null;
    }

    // ── POST-LOSS RELEARN: never chase straight back in after a loss.
    // First stand down and watch for postLossWaitTicks, then require the
    // EMA gap to have settled into one direction for postLossConfirmBars
    // consecutive bars — proof a fresh trend actually exists — before
    // entries resume (in that fresh direction).
    if ((this._postLossLeft | 0) > 0) {
      this._snapshotState(c, index, "RELEARNING · " + this._postLossLeft);
      return null;
    }
    const needConfirm = parseInt(p.postLossConfirmBars) || 0;
    if (this._postLossArmed && needConfirm > 0 && c.gapStreak &&
        (c.gapStreak[index] | 0) < needConfirm) {
      this._snapshotState(c, index,
        "LEARNING TREND " + (c.gapStreak[index] | 0) + "/" + needConfirm);
      return null;
    }

    // ── ENTRY CONDITIONS ──
    const i = index;
    const f = c.emaFast[i], s = c.emaSlow[i], sPrev = c.emaSlow[i - 3], rsi = c.rsi[i];
    if (f == null || s == null || sPrev == null || rsi == null) {
      this._snapshotState(c, index, "WARMING UP");
      return null;
    }

    // EMA gap floor: a crossover separated by less than this × ATR is
    // noise, not a trend — the two averages are still entangled.
    const atr0 = c.atr ? c.atr[i] : null;
    const gapOk = !atr0 || atr0 <= 0 ||
      Math.abs(f - s) / atr0 >= (parseFloat(p.minEmaGapAtr) || 0);
    const trendUp = f > s && gapOk && (!p.requireSlope || s >= sPrev);
    const trendDown = f < s && gapOk && (!p.requireSlope || s <= sPrev);
    const momUp = rsi >= 50 + (parseFloat(p.rsiNeutral) || 0) && rsi < (parseFloat(p.overbought) || 70);
    const momDown = rsi <= 50 - (parseFloat(p.rsiNeutral) || 0) && rsi > (parseFloat(p.oversold) || 30);
    const bullCandle = cur.close > cur.open;
    const bearCandle = cur.close < cur.open;

    let side = null;
    if (trendUp && momUp && bullCandle) side = "up";
    else if (trendDown && momDown && bearCandle) side = "down";

    this._state =
      side === "up" ? "ARMED ▲" :
      side === "down" ? "ARMED ▼" :
      trendUp || trendDown ? "WAITING FOR TRIGGER" : "NO TREND";
    this._lastRsi = rsi;

    // ── ARMED ENTRY ZONE: where it WANTS to enter, drawn pre-fire ──
    // Pullback band around the fast EMA; widened to include a fresh,
    // aligned order block sitting within ~2 ATR of that band.
    const atrP = c.atr ? c.atr[i] : null;
    if (side && atrP && atrP > 0) {
      let lo = f - atrP * 0.8, hi = f + atrP * 0.8;
      if (p.useSmc !== false && c.smc) {
        for (const ob of c.smc.obs) {
          if (ob.invalidated) continue;
          const okSide = side === "up" ? ob.side === "bull" : ob.side === "bear";
          if (!okSide) continue;
          if (ob.top >= lo - atrP * 1.2 && ob.bottom <= hi + atrP * 1.2) {
            lo = Math.min(lo, ob.bottom);
            hi = Math.max(hi, ob.top);
            break;
          }
        }
      }
      this._entryZone = { gi: index, side, lo, hi };
    } else {
      this._entryZone = null;
    }

    if (!side) return null;

    // ── LOSS AUTOPSY GATE — never repeat the identical losing entry.
    // The last loss was diagnosed in onTradeResult (cause + side).
    // Before the same side may fire again, either `lossRelearnBars`
    // must pass, or the market must complete a full absorb cycle:
    // trade BELOW the loss bar's low (the dip flushed out) and then
    // CLOSE back above the loss bar's close (buyers reclaimed it).
    // Only then has the failure genuinely been digested instead of
    // the bot blindly re-buying the same spot.
    if (this._lastLoss && side === this._lastLoss.side &&
        (parseInt(p.lossRelearnBars) || 0) > 0) {
      const sinceL = i - this._lastLoss.gi;
      const needL = Math.max(2, parseInt(p.lossRelearnBars) || 8);
      let proofOk = false;
      if (sinceL >= 2 && sinceL < needL) {
        const L = this._computed.allData[this._lastLoss.gi];
        if (side === "up") {
          let washed = false;
          for (let t = this._lastLoss.gi + 1; t < i; t++) {
            if (this._computed.allData[t].low < L.low) { washed = true; break; }
          }
          proofOk = washed && cur.close > L.close;
        } else {
          let washed = false;
          for (let t = this._lastLoss.gi + 1; t < i; t++) {
            if (this._computed.allData[t].high > L.high) { washed = true; break; }
          }
          proofOk = washed && cur.close < L.close;
        }
      }
      if (!proofOk) {
        this._state = "LEARNED FROM LOSS " + (side === "up" ? "▲" : "▼") +
          " · WAS " + this._lastLoss.cause + " — PROOF " +
          Math.min(sinceL, needL) + "/" + needL;
        this._lastQuality = null;
        this._lastEntryTags = [];
        this._entryZone = null;
        return null;
      }
    }

    // ── REGIME FILTER — a crossover means nothing in a dead market ──
    // Kaufman efficiency ratio below the floor says price is going
    // nowhere: the averages can cross all they like, there is no
    // travel to capture and every "trend" is just drift inside a box.
    // When a SECOND weakness agrees (weak ADX / knotted averages /
    // tangled EMAs) the verdict escalates to a full consolidation
    // block naming every reason — that market is untradeable, period.
    const erVal = c.er ? c.er[i] : null;
    if (p.useRegime !== false && erVal != null &&
        erVal < (parseFloat(p.chopEr) || 0)) {
      const whyR = ["RANGING"];
      const adxR = c.dmi && c.dmi.adx ? c.dmi.adx[i] : null;
      if (p.useAdx !== false && adxR != null &&
          adxR < (parseFloat(p.minAdx) || 0)) whyR.push("WEAK ADX");
      if (atr0 > 0 && Math.abs(f - s) / atr0 < (parseFloat(p.minEmaGapAtr) || 0))
        whyR.push("EMAS TANGLED");
      let flR = 0, lsR = 0;
      const wbR = Math.max(5, parseInt(p.whipsawLookback) || 30);
      for (let t = Math.max(1, i - wbR); t <= i && c.trendLine; t++) {
        const g = c.trendLine[t];
        if (g == null) continue;
        const sg2 = g > 0 ? 1 : g < 0 ? -1 : 0;
        if (sg2 !== 0 && lsR !== 0 && sg2 !== lsR) flR++;
        if (sg2 !== 0) lsR = sg2;
      }
      if (flR > Math.ceil((parseInt(p.maxWhipsaws) || 4) * 0.7))
        whyR.push("WHIPSAW");
      this._state = whyR.length >= 2
        ? "AVOID · CONSOLIDATION MARKET (" + whyR.join(" + ") + ")"
        : "AVOID · RANGING MARKET";
      this._lastQuality = null;
      this._lastEntryTags = [];
      this._entryZone = null;
      return null;
    }

    // ── CLEAR-TREND GATES — consolidation & counter-trend protection.
    // Fast-over-slow alone is not a trend: a pullback bounce inside a
    // downtrend crosses the pair too, and in a box the pair knots
    // around itself all day. Six gates, each with its own status:
    const clearTrendBlock = (msg) => {
      this._state = msg;
      this._lastQuality = null;
      this._lastEntryTags = [];
      this._entryZone = null;
    };

    // 1) VOLATILITY-SPIKE SAFETY — is it even safe to trade right now?
    // When ATR suddenly explodes versus its own recent median the
    // market is in spike/news chaos: candles are huge, direction is a
    // coin flip and spreads eat the payout. No trend check matters —
    // stand aside until volatility normalises.
    {
      let atrNow = c.atr ? c.atr[i] : null;
      if (p.useVolSpike !== false && atrNow > 0 && i > 30) {
        const slb = Math.max(20, Math.min(parseInt(p.volSpikeLookback) || 50, i));
        const vals = [];
        for (let t = i - slb; t < i; t++) { const a = c.atr[t]; if (a > 0) vals.push(a); }
        vals.sort((a, b) => a - b);
        const med = vals.length ? vals[vals.length >> 1] : 0;
        if (med > 0 && atrNow / med >= (parseFloat(p.volSpikeMult) || 1.7)) {
          clearTrendBlock("AVOID · UNSAFE MARKET — VOLATILITY SPIKE (ATR ×" +
            (atrNow / med).toFixed(1) + " NORMAL)");
          return null;
        }
      }
    }

    // 2) WHIPSAW GUARD — how many times did the EMA gap flip sign
    // inside the lookback window? Every flip is a failed trend; a
    // cluster of them is the definition of consolidation.
    const wb = Math.max(5, parseInt(p.whipsawLookback) || 30);
    const maxWs = parseInt(p.maxWhipsaws) || 4;
    let flips = 0, lastSign = 0;
    for (let t = Math.max(1, i - wb); t <= i && c.trendLine; t++) {
      const g = c.trendLine[t];
      if (g == null) continue;
      const sg = g > 0 ? 1 : g < 0 ? -1 : 0;
      if (sg !== 0 && lastSign !== 0 && sg !== lastSign) flips++;
      if (sg !== 0) lastSign = sg;
    }
    this._lastFlips = flips;
    if (flips > maxWs) {
      clearTrendBlock("AVOID · CONSOLIDATION (" + flips + " FLIPS)");
      return null;
    }

    // 3) CONSOLIDATION COMPOSITE — the "is this market even tradeable"
    // verdict. One weak reading can be noise; when SEVERAL agree the
    // market is a box: no travel, no conviction, entries are coin
    // flips dressed up as signals. Fires before the individual gates
    // so the dashboard says exactly why it is standing down.
    {
      const whyC = [];
      if (erVal != null && erVal < (parseFloat(p.chopEr) || 0))
        whyC.push("RANGING");
      if (atr0 > 0 && Math.abs(f - s) / atr0 < (parseFloat(p.minEmaGapAtr) || 0))
        whyC.push("EMAS TANGLED");
      const adxC = c.dmi && c.dmi.adx ? c.dmi.adx[i] : null;
      if (p.useAdx !== false && adxC != null &&
          adxC < (parseFloat(p.minAdx) || 0)) whyC.push("WEAK ADX");
      if (flips > Math.ceil(maxWs * 0.7)) whyC.push("WHIPSAW");
      if (whyC.length >= 2) {
        clearTrendBlock("AVOID · CONSOLIDATION MARKET (" + whyC.join(" + ") + ")");
        return null;
      }
    }

    // 4) ADX STRENGTH + DI AGREEMENT — Wilder ADX below the floor says
    // neither side has conviction: any "trend" here is drift, not
    // intent. Even with ADX high, the directional indices must agree
    // with the trade — an ADX left over from the previous move must
    // not green-light entries against the side that owns direction.
    const dmi = c.dmi;
    const adxVal = dmi && dmi.adx ? dmi.adx[i] : null;
    const pdi = dmi && dmi.plus ? dmi.plus[i] : null;
    const mdi = dmi && dmi.minus ? dmi.minus[i] : null;
    this._lastAdx = adxVal != null ? adxVal : null;
    if (p.useAdx !== false) {
      if (adxVal != null && adxVal < (parseFloat(p.minAdx) || 0)) {
        clearTrendBlock("AVOID · NO CLEAR TREND (ADX " + adxVal.toFixed(0) + ")");
        return null;
      }
      if (pdi != null && mdi != null &&
          ((side === "up" && pdi <= mdi) || (side === "down" && mdi <= pdi))) {
        clearTrendBlock(side === "up"
          ? "AVOID ▲ · SELLERS OWN DIRECTION (−DI " + mdi.toFixed(0) + " > +DI " + pdi.toFixed(0) + ")"
          : "AVOID ▼ · BUYERS OWN DIRECTION (+DI " + pdi.toFixed(0) + " > −DI " + mdi.toFixed(0) + ")");
        return null;
      }
    }

    // 5) MACRO ALIGNMENT — the dominant trend outranks the fast/slow
    // pair. Higher needs price above a rising trendEma anchor; Lower
    // needs price below a falling one. This is the gate that stops
    // buying pullbacks inside downtrends (and vice versa).
    if (p.useTrendAlign !== false) {
      const macro = c.emaMacro ? c.emaMacro[i] : null;
      const sb = Math.max(2, parseInt(p.trendSlopeBars) || 5);
      const macroPrev = c.emaMacro ? c.emaMacro[Math.max(0, i - sb)] : null;
      if (macro == null || macroPrev == null) {
        clearTrendBlock("WARMING UP TREND ANCHOR");
        return null;
      }
      const macroRising = macro >= macroPrev;
      if (side === "up" && !(cur.close > macro && macroRising)) {
        clearTrendBlock("AVOID ▲ · AGAINST MACRO TREND");
        return null;
      }
      if (side === "down" && !(cur.close < macro && !macroRising)) {
        clearTrendBlock("AVOID ▼ · AGAINST MACRO TREND");
        return null;
      }
    }

    // 6) TREND AGE — a crossover that just happened is unproven: give
    // the gap `minTrendAge` bars to hold its sign before trusting it.
    const needAge = parseInt(p.minTrendAge) || 0;
    if (needAge > 1 && c.gapStreak && (c.gapStreak[i] | 0) < needAge) {
      clearTrendBlock(
        "WAITING TREND AGE " + (c.gapStreak[i] | 0) + "/" + needAge);
      return null;
    }

    // Survived every clear-trend gate — show the evidence on the panel
    this._state = (side === "up" ? "ARMED ▲" : "ARMED ▼") +
      (adxVal != null ? " · ADX " + Math.round(adxVal) : "") +
      (flips <= maxWs ? " · FLIPS " + flips : "");

    // ── STRUCTURE GATE: is price at a good place for this side? ──
    // Scores the location (pullback / zone bounce / breakout vs
    // overextension / wall ahead / chop / spike) and blocks weak spots.
    let ctx = null;
    if (p.useZones !== false) {
      ctx = this._entryContext(c, candles, i, cur, side, p);
      this._lastQuality = ctx.quality;
      this._lastEntryTags = ctx.tags;
      if (ctx.quality == null) {
        this._snapshotState(c, index, "WARMING UP (ATR)");
        return null;
      }
      // hard reversal vetoes — these outrank any quality score
      if (p.hardVetos !== false && ctx.vetoes && ctx.vetoes.length) {
        this._snapshotState(c, index,
          "AVOID " + (side === "up" ? "▲" : "▼") + " · REVERSAL: " +
          ctx.vetoes.join("+"));
        return null;
      }
      const gate = parseInt(p.minEntryQuality);
      if (isFinite(gate) && ctx.quality < gate) {
        this._snapshotState(c, index,
          "AVOID " + (side === "up" ? "▲" : "▼") + " · " +
          (ctx.avoid || ("WEAK SPOT " + ctx.quality + "%")));
        return null;
      }
    } else {
      this._lastQuality = null;
      this._lastEntryTags = [];
    }

    // ── TRADE PLAN: entry, projected target and invalidation level ──
    // Built at fire time and kept frozen while the trade runs so the
    // chart always shows what the bot expects from the live position.
    {
      const atrNow = c.atr ? c.atr[i] : null;
      if (atrNow && atrNow > 0) {
        let target = ctx ? ctx.target
          : side === "up" ? cur.close + atrNow * (parseFloat(p.targetAtrMult) || 1.5)
          : cur.close - atrNow * (parseFloat(p.targetAtrMult) || 1.5);
        let cut = ctx ? ctx.cut
          : side === "up" ? cur.close - atrNow * (parseFloat(p.cutAtrMult) || 1.0)
          : cur.close + atrNow * (parseFloat(p.cutAtrMult) || 1.0);
        this._tradePlan = { gi: index, side, entry: cur.close, target, cut };
      }
    }

    // ── FIRE ──
    const stake = this._nextStake(p);

    // Duration: fixed, or AI-picked when autoDuration is ON — blends the
    // market-horizon scan, this session's winning duration buckets and a
    // trend/volatility heuristic. Re-picked on every entry.
    let tradeDur = parseInt(p.duration) || 5;
    if (p.autoDuration) {
      tradeDur = this._autoDuration(candles, rsi, p);
      this._lastAutoDur = tradeDur;
    }
    const unit = p.duration_unit || "t";

    this._signalLocked = true;
    this._signalLockedAt = Date.now();
    this._ticksSinceTrade = 0;
    this._pendingSide = side;
    this._pendingDuration = tradeDur;                       // for the stale-lock watchdog
    this._pendingDurBucket = this._durBucket(tradeDur, p);  // for win-rate learning
    // Track the open trade optimistically — the host's onTradeOpened
    // callback fills in the real contract id once the buy confirms.
    this._openTrade = { cid: null, side, heldTicks: 0, cutSent: false, pendingCid: true };
    // Entry made: the relearn obligation is satisfied
    this._postLossArmed = false;

    // record marker for the chart overlay (cap history)
    this._markers = this._markers || [];
    this._markers.push({ gi: index, side });
    if (this._markers.length > 80) this._markers.shift();

    const isCall = side === "up";
    return {
      signal: isCall ? "buy" : "sell",
      contract_type: isCall ? "CALLE" : "PUTE",
      stake,
      duration: tradeDur,
      duration_unit: unit,
      label: (isCall ? "HIGHER" : "LOWER") + " | $" + stake.toFixed(2) + " · " + tradeDur + unit,
      reason: (isCall ? "EMA fast>slow" : "EMA fast<slow") +
        " · RSI " + rsi.toFixed(1) +
        " · " + (isCall ? "bullish" : "bearish") + " candle" +
        (this._lastQuality != null ? " · entry " + this._lastQuality + "%" : "") +
        ((this._lastEntryTags && this._lastEntryTags.length) ? " " + this._lastEntryTags.join("+") : "") +
        (p.autoDuration ? " · AI " + tradeDur + unit : ""),
    };
  },

  // Snapshot for the dashboard drawn on chart redraws
  _snapshotState: function (c, index, forced) {
    const i = index;
    const f = c.emaFast ? c.emaFast[i] : null;
    const s = c.emaSlow ? c.emaSlow[i] : null;
    const rsi = c.rsi ? c.rsi[i] : null;
    if (forced) this._state = forced;
    if (rsi != null) this._lastRsi = rsi;
    this._trendDir = f == null || s == null ? "…" : f > s ? "▲" : f < s ? "▼" : "·";
  },

  // ─────────────────────────────────────────────────────────────
  //  ON TRADE RESULT — session bookkeeping & recovery stepping
  // ─────────────────────────────────────────────────────────────
  // Host notification (app buy handler): a bot contract is now live.
  // Fills in the real contract id so early cut-loss sells are possible.
  onTradeOpened: function (info) {
    info = info || {};
    if (!this._openTrade || this._openTrade.cutSent) {
      this._openTrade = { cid: null, side: null, heldTicks: 0, cutSent: false };
    }
    this._openTrade.cid = info.contractId != null ? String(info.contractId) : this._openTrade.cid;
    const hs = String(info.side || "").toLowerCase();
    if (hs === "call" || hs === "up" || hs === "rise") this._openTrade.side = "up";
    else if (hs === "put" || hs === "down" || hs === "fall") this._openTrade.side = "down";
  },

  // ─────────────────────────────────────────────────────────────
  //  NO-HOPE SCORER — is there any realistic chance of a retrace?
  //  While a trade is open this counts INDEPENDENT signals that the
  //  market has committed against the position. One indicator can be
  //  noise; several agreeing at once is the market saying "no".
  //
  //    1. TREND FLIP     — dominant anchor EMA on the wrong side of
  //                        price AND sloping against us: the macro
  //                        regime itself has turned.
  //    2. MOMENTUM FLIP  — RSI committed to the other side of 50 by
  //                        more than the entry buffer: momentum no
  //                        longer supports the trade at all.
  //    3. CHoCH          — Smart-Money structure broke against the
  //                        position within the last few candles.
  //    4. ADVERSE RUN    — the last N closed candles all closed
  //                        against us with real bodies.
  //    5. CUT BROKEN     — price closed beyond the trade plan's own
  //                        invalidation level (the drawn CUT line).
  //    6. PRESSURE LOCK  — auction pressure (body-weighted close
  //                        positions) locked deep against the side.
  //
  //  Returns { n, sig } — how many fired and their labels.
  // ─────────────────────────────────────────────────────────────
  _noHopeSignals: function (p) {
    const t = this._openTrade;
    const c = this._computed;
    if (!t || !t.side || !c || !c.allData || !c.allData.length) return null;
    const i = c.allData.length - 1;
    const long = t.side === "up";
    const d = c.allData;
    const px = c.closes ? c.closes[i] : null;
    const atr = c.atr ? c.atr[i] : null;
    if (px == null) return null;

    const sig = [];

    // 1) TREND FLIP — anchor on the wrong side AND sloping against us
    const macro = c.emaMacro ? c.emaMacro[i] : null;
    const sb = Math.max(2, parseInt(p.trendSlopeBars) || 5);
    const macroPrev = c.emaMacro ? c.emaMacro[Math.max(0, i - sb)] : null;
    if (macro != null && macroPrev != null) {
      const wrongSide = long ? px < macro : px > macro;
      const slopeAgainst = long ? macro < macroPrev : macro > macroPrev;
      if (wrongSide && slopeAgainst) sig.push("TREND FLIP");
    }

    // 2) MOMENTUM FLIP — RSI beyond the midline on the wrong side,
    //    with extra conviction past the entry buffer
    const rsi = c.rsi ? c.rsi[i] : null;
    if (rsi != null) {
      const buf = Math.max(0, parseFloat(p.rsiNeutral) || 0) + 3;
      if (long ? rsi < 50 - buf : rsi > 50 + buf) sig.push("MOMO FLIP");
    }

    // 3) CHoCH — structure break against the position, last few bars
    if (c.smc && Array.isArray(c.smc.events)) {
      const evs = c.smc.events;
      for (let k = evs.length - 1; k >= 0 && evs[k].gi > i - 5; k--) {
        const e = evs[k];
        if (e.type === "CHoCH" && (long ? e.dir === "down" : e.dir === "up")) {
          sig.push("CHoCH");
          break;
        }
      }
    }

    // 4) ADVERSE RUN — N consecutive closes against us with real bodies
    const needBars = Math.max(1, parseInt(p.noHopeAdverseBars) || 3);
    let run = d.length >= needBars;
    for (let k = d.length - needBars; run && k < d.length; k++) {
      const bar = d[k];
      if (!bar) { run = false; break; }
      const adverseClose = long ? bar.close < bar.open : bar.close > bar.open;
      const meaningful = !(atr > 0) ||
        Math.abs(bar.close - bar.open) >= atr * 0.05;   // ignore doji ticks
      if (!adverseClose || !meaningful) run = false;
    }
    if (run) sig.push("ADVERSE RUN");

    // 5) CUT BROKEN — the plan's invalidation level failed
    const plan = this._tradePlan;
    if (plan && plan.side === t.side && plan.cut != null && atr > 0) {
      const beyond = long ? (plan.cut - px) : (px - plan.cut);
      if (beyond >= atr * 0.15) sig.push("CUT BROKEN");
    }

    // 6) PRESSURE LOCK — auction deeply committed against the side
    const press = c.press ? c.press[i] : null;
    if (press != null) {
      const fav = long ? press : -press;   // +1 fully favourable
      if (fav <= -0.35) sig.push(long ? "SELLER LOCK" : "BUYER LOCK");
    }

    // 7) TREND ENGINE VETO — if the bot's own trend engine still
    //    rates the trade's direction as tradeable with decent conviction,
    //    this acts as a NEGATIVE signal: the trend hasn't actually turned,
    //    so cutting is premature.  The no-hope scorer must outweigh this
    //    veto before it sells.
    const eng = c.engine;
    if (eng && eng.state && eng.score) {
      const engState = eng.state[i];
      const engScore = eng.score[i];
      const engMatch = long ? engState === "up" : engState === "down";
      const engStrong = engScore != null && engScore >= 40;
      if (engMatch && engStrong) sig.push("ENGINE HOLDS");
    }

    return { n: sig.length, sig };
  },

  // Cut-loss watchdog — runs every tick while a trade is open. Two
  // independent exits:
  //   • cutLosses — the original single-signal check: the EMA-gap trend
  //     against the position for cutAdverseBars bars AND price beyond
  //     the slow EMA by cutDistAtr × ATR on the wrong side.
  //   • noHopeExit — the multi-signal scorer above: when enough
  //     independent proofs agree there is nothing left to wait for.
  // Either one sells the contract at market and takes the loss early;
  // the settled loss still feeds martingale + relearn via onTradeResult.
  _maybeCut: function (p) {
    const t = this._openTrade;
    if (!t || t.cutSent) return;
    if (!p.cutLosses && p.noHopeExit === false) return;
    if (!t.cid || !t.side) return;
    if (typeof sellContract !== "function") return;   // host not available
    const c = this._computed;
    if (!c || !c.trendLine || !c.gapStreak || !c.allData || !c.allData.length) return;

    const i = c.allData.length - 1;
    const long = t.side === "up";
    const gap = c.trendLine[i];
    if (gap == null) return;

    let reason = null;

    // Exit A — classic adverse-streak + distance check
    if (p.cutLosses) {
      const adverseSign = long ? gap < 0 : gap > 0;
      const needBars = parseInt(p.cutAdverseBars) || 1;
      if (adverseSign && (c.gapStreak[i] | 0) >= needBars) {
        const label = long ? "BEAR LOCK-IN" : "BULL LOCK-IN";
        const dist = parseFloat(p.cutDistAtr);
        if (!isFinite(dist) || dist <= 0) {
          reason = label;   // adverse streak alone is enough
        } else {
          const es = c.emaSlow ? c.emaSlow[i] : null;
          const av = c.atr ? c.atr[i] : null;
          const px = c.closes ? c.closes[i] : null;
          if (es == null || av == null || px == null || av <= 0) reason = label;
          else {
            const beyond = long ? (es - px) : (px - es);
            if (beyond >= dist * av) reason = label;
          }
        }
      }
    }

    // Exit B — multi-signal no-hope score (give the trade 2+ ticks of
    // breathing room so entry noise can't trigger it)
    if (!reason && p.noHopeExit !== false && (t.heldTicks | 0) >= 2) {
      const hs = this._noHopeSignals(p);
      const minSig = Math.max(1, parseInt(p.noHopeMinSignals) || 2);
      if (hs && hs.n >= minSig) {
        // ENGINE HOLDS acts as a veto: if the trend engine still rates the
        // trade direction as tradeable, require extra confirmations to cut.
        // This prevents premature exits during temporary pullbacks inside
        // an otherwise healthy trend.
        const engineVeto = hs.sig.includes("ENGINE HOLDS");
        const effectiveN = engineVeto ? hs.n - 1 : hs.n;
        const threshold = engineVeto ? minSig + 1 : minSig;
        if (effectiveN >= threshold) {
          reason = "NO HOPE · " + hs.sig.filter(s => s !== "ENGINE HOLDS").slice(0, 2).join("+") +
            (hs.sig.filter(s => s !== "ENGINE HOLDS").length > 2 ? "+" : "");
        }
      }
    }

    if (reason) {
      try { sellContract(String(t.cid)); } catch (e) { return; }
      t.cutSent = true;
      this._cutReason = reason;
      this._cutAtGi = i;
    }
  },

  onTradeResult: function (result, params) {
    this._signalLocked = false;
    this._signalLockedAt = 0;
    const lostSide = this._openTrade ? this._openTrade.side : null;
    this._openTrade = null;   // contract settled (expiry or early cut)
    this._cutReason = null;

    const P = Object.assign({}, this.defaultParams, params || {}, this._liveParams || {});
    const won = result ? !!result.won : false;
    const profit = result && typeof result.profit === "number" ? result.profit : 0;
    this._sessionPnl = (this._sessionPnl || 0) + profit;
    this._trades = (this._trades || 0) + 1;

    // AI duration learning: credit the bucket that was just traded with an
    // EWMA of its win rate so _autoDuration can favor what actually wins
    if (this._pendingDurBucket) {
      if (!this._durStats) this._durStats = {};
      const st = this._durStats[this._pendingDurBucket] ||
        (this._durStats[this._pendingDurBucket] = { rate: null, cnt: 0 });
      st.cnt++;
      st.rate = st.rate == null ? (won ? 1 : 0) : st.rate * 0.75 + (won ? 1 : 0) * 0.25;
    }
    this._pendingDuration = null;
    this._pendingDurBucket = null;

    if (won) {
      this._wins = (this._wins || 0) + 1;
      this._consec = 0;
      this._recStep = 0;
      this._postLossLeft = 0;
      this._postLossArmed = false;
    } else {
      this._losses = (this._losses || 0) + 1;
      this._consec = (this._consec || 0) + 1;
      // Stand down and learn the trend before the next entry — the
      // escalated martingale stake waits for a confirmed fresh trend.
      this._postLossLeft = Math.max(0, parseInt(P.postLossWaitTicks) || 0);
      this._postLossArmed = true;
      // ── LOSS AUTOPSY — diagnose WHY this trade lost so the same
      // losing setup is not simply repeated on the next signal.
      this._lastLoss = this._diagnoseLoss(lostSide, P);
      const mult = parseFloat(P.recoveryMultiplier) || 2;
      if (P.martingale && mult > 1) {
        const cap = Math.max(1, parseInt(P.maxRecoverySteps) || 4);
        this._recStep = Math.min((this._recStep || 0) + 1, cap);
      }
    }

    const tp = parseFloat(P.takeProfit) || 0;
    const sl = parseFloat(P.stopLoss) || 0;
    if (tp > 0 && this._sessionPnl >= tp) { this._tpHit = true; this._pausedAt = Date.now(); }
    if (sl > 0 && this._sessionPnl <= -sl) { this._slHit = true; this._pausedAt = Date.now(); }
  },

  // ─────────────────────────────────────────────────────────────
  //  LOSS AUTOPSY — classify why the last trade died, from live
  //  market evidence at settle time:
  //    SPIKE     — volatility exploded vs its own baseline mid-trade
  //    REVERSAL  — structure printed a CHoCH against the side
  //    RANGED    — market was consolidating when it settled
  //    CHASED    — entry chased far beyond the market's normal pull
  //    FADED     — none of the above: momentum just ran out
  //  The result feeds the re-entry gate + dashboard.
  // ─────────────────────────────────────────────────────────────
  _diagnoseLoss: function (side, P) {
    try {
      const c = this._computed;
      if (!c || !c.allData || !side || c.allData.length < 40) return null;
      const data = c.allData;
      const i = data.length - 1;
      const atr = c.atr && c.atr[i] > 0 ? c.atr[i] : 0;
      const f = c.emaFast[i], s = c.emaSlow[i];
      if (!isFinite(f) || !isFinite(s) || !(atr > 0)) return null;

      // SPIKE — ATR far above its own recent median
      if ((parseFloat(P.volSpikeMult) || 1.7) > 0 && i > 30) {
        const slb2 = Math.max(20, Math.min(parseInt(P.volSpikeLookback) || 50, i));
        const vals = [];
        for (let t = i - slb2; t < i; t++) { const a = c.atr[t]; if (a > 0) vals.push(a); }
        vals.sort((a, b) => a - b);
        const med = vals.length ? vals[vals.length >> 1] : 0;
        if (med > 0 && atr / med >= (parseFloat(P.volSpikeMult) || 1.7)) {
          return { side, cause: "SPIKE", gi: i };
        }
      }

      // REVERSAL — CHoCH against the lost side within the last 6 bars
      for (const ev of ((c.smc && c.smc.events) || [])) {
        if (ev.gi < i - 6) continue;
        if (ev.type === "CHoCH" &&
            ((side === "up" && ev.dir === "down") ||
             (side === "down" && ev.dir === "up"))) {
          return { side, cause: "REVERSAL", gi: i };
        }
      }

      // RANGED — efficiency low / averages knotted at settle time
      let ranged = 0;
      const erV = c.er ? c.er[i] : null;
      if (erV != null && erV < (parseFloat(P.chopEr) || 0.15)) ranged++;
      let fl = 0, ls = 0;
      const wb2 = Math.max(5, parseInt(P.whipsawLookback) || 30);
      for (let t = Math.max(1, i - wb2); t <= i && c.trendLine; t++) {
        const g = c.trendLine[t];
        if (g == null) continue;
        const sg = g > 0 ? 1 : g < 0 ? -1 : 0;
        if (sg !== 0 && ls !== 0 && sg !== ls) fl++;
        if (sg !== 0) ls = sg;
      }
      if (fl > (parseInt(P.maxWhipsaws) || 4)) ranged++;
      if (Math.abs(f - s) / atr < (parseFloat(P.minEmaGapAtr) || 0.12)) ranged++;
      if (ranged >= 2) return { side, cause: "RANGED", gi: i };

      // CHASED — price sat far beyond the market's typical pull from
      // its fast EMA (same self-calibrated scale as entry scoring)
      const pullAtr = Math.abs(data[i].close - f) / atr;
      let pulls = 0, pn = 0;
      const pb2 = Math.min(30, i);
      for (let j = i - pb2; j < i; j++) {
        const a = c.atr[j];
        if (a && a > 0) { pulls += Math.abs(data[j].close - c.emaFast[j]) / a; pn++; }
      }
      const chaseAt2 = Math.max(1.25, (pn ? pulls / pn : pullAtr) *
        (parseFloat(P.chaseFactor) || 1.8));
      if (pullAtr > chaseAt2) return { side, cause: "CHASED", gi: i };

      return { side, cause: "FADED", gi: i };
    } catch (e) { return null; }
  },

  // ─────────────────────────────────────────────────────────────
  //  TREND ENGINE — the bot's entire market read fused into one
  //  number and one state per bar. For every candle it answers:
  //    WHICH way is the trend?      → 'up' | 'down'
  //    CAN we trade it right now?   → score 0-100 conviction
  //    SHOULD we stand aside?       → 'chop' | 'spike' (avoid)
  //  Conviction blends trend separation (EMA gap in ATRs), proven
  //  direction strength (ADX over its floor), path efficiency (ER
  //  toward its ceiling) and how long the gap has held. Any two
  //  consolidation weaknesses — or a volatility spike — cap the
  //  score and flag the bar as AVOID. This drives both new chart
  //  indicators: the window-2 ENGINE pane and the window-1 ribbon.
  // ─────────────────────────────────────────────────────────────
  _computeTrendEngine: function (c, p) {
    const data = c.allData, n = data.length;
    const eng = c.engine = {
      gapAtr: new Array(n).fill(null),
      state: new Array(n).fill(null),   // 'up'|'down'|'chop'|'spike'
      score: new Array(n).fill(null),   // 0..100 conviction
      flip: new Array(n).fill(0),       // ±1 confirmed trend flip
      // ── MOMENTUM VORTEX CONFLUENCE (MVC) — window 2 sub-indicator ──
      mvc: new Array(n).fill(null),     // MVC main line
      mvcSig: new Array(n).fill(null),  // MVC signal line
      mvcHist: new Array(n).fill(null), // MVC histogram
      mvcBias: new Array(n).fill(null), // 'up'|'down'|'neutral'
      mvcSignal: new Array(n).fill(0),  // ±1 arrow signal
    };
    if (n < 40) return;
    const chopErV = parseFloat(p.chopEr) || 0.15;
    const minAdxV = parseFloat(p.minAdx) || 0;
    const minGapV = parseFloat(p.minEmaGapAtr) || 0;
    const spikeV = parseFloat(p.volSpikeMult) || 1.7;
    const slbV = Math.max(20, parseInt(p.volSpikeLookback) || 50);
    const wbkV = Math.max(5, parseInt(p.whipsawLookback) || 30);
    const maxWsV = parseInt(p.maxWhipsaws) || 4;
    const ageV = Math.max(1, parseInt(p.minTrendAge) || 2);

    let prevSign = 0, prevStreak = 0;
    for (let i = 30; i < n; i++) {
      const f = c.emaFast[i], s = c.emaSlow[i], atr = c.atr ? c.atr[i] : null;
      if (f == null || s == null || !atr || atr <= 0) continue;
      const gapA = (f - s) / atr;
      eng.gapAtr[i] = gapA;

      // rolling median ATR baseline (spike detector)
      let med = 0;
      {
        const vals = [];
        for (let t = Math.max(0, i - slbV); t < i; t++) {
          const a = c.atr[t]; if (a > 0) vals.push(a);
        }
        if (vals.length) { vals.sort((a, b) => a - b); med = vals[vals.length >> 1]; }
      }
      const spike = med > 0 && atr / med >= spikeV;

      // consolidation weaknesses (same family as the entry gates)
      let weak = 0;
      const erV = c.er ? c.er[i] : null;
      if (erV != null && erV < chopErV) weak++;
      const adxV = c.dmi && c.dmi.adx ? c.dmi.adx[i] : null;
      if (adxV != null && adxV < minAdxV) weak++;
      if (Math.abs(gapA) < minGapV) weak++;
      let flipsW = 0, lsW = 0;
      for (let t = Math.max(1, i - wbkV); t <= i; t++) {
        const v = c.trendLine[t];
        if (v == null) continue;
        const sg = v > 0 ? 1 : v < 0 ? -1 : 0;
        if (sg !== 0 && lsW !== 0 && sg !== lsW) flipsW++;
        if (sg !== 0) lsW = sg;
      }
      if (flipsW > Math.ceil(maxWsV * 0.7)) weak++;

      let state;
      if (spike) state = "spike";
      else if (weak >= 2) state = "chop";
      else state = gapA > 0 ? "up" : "down";
      eng.state[i] = state;

      // conviction 0-100: separation + ADX + efficiency + age
      const gatrn = Math.min(Math.abs(gapA) / 1.5, 1);
      const adxn = adxV != null ? Math.max(0, Math.min((adxV - 12) / 25, 1)) : 0.5;
      const ern = erV != null ? Math.min(erV / 0.45, 1) : 0.5;
      const agen = Math.min((c.gapStreak ? c.gapStreak[i] : 0) / 10, 1);
      let sc = 32 + 26 * gatrn + 20 * adxn + 14 * ern + 8 * agen;
      if (state === "chop") sc = Math.min(sc, 28);
      if (state === "spike") sc = Math.min(sc, 15);
      eng.score[i] = Math.round(Math.max(4, Math.min(sc, 98)));

      // confirmed flip: streak just reached proof age in a fresh sign
      const stNow = c.gapStreak ? c.gapStreak[i] : 0;
      const sign = gapA > 0 ? 1 : -1;
      if (sign !== 0 && stNow >= ageV && (prevStreak < ageV || prevSign !== sign) &&
          state !== "chop" && state !== "spike") {
        eng.flip[i] = sign;
      }
      if (sign !== 0) { prevSign = sign; prevStreak = stNow; }
    }

    // ═══ MOMENTUM VORTEX CONFLUENCE — window 2 unique sub-indicator ═══
    // Measures directional force by decaying bullish vs bearish closes
    // in ATR units, then overlays a fast RSI and price positioning for
    // multi-signal confluence.  A separate "Pressure Divergence Index"
    // (weighted close-in-range over 6 bars) acts as a momentum filter
    // so the vortex reading is noise-suppressed before the signal line
    // (EMA-7 of MVC) crosses the main line.
    {
      const rsiShort = 7, rsiLong = 21;
      const momentumDecay = 0.85;
      const viperLen = 13;
      let bullVortex = 0, bearVortex = 0;
      let fastRsiPrev = 50, slowRsiPrev = 50;
      let mvcMainPrev = 50;

      // precompute RSI series
      const rsiFast = this._rsi(c.closes, rsiShort);
      const rsiSlow = this._rsi(c.closes, rsiLong);

      for (let i = viperLen; i < n; i++) {
        const atr = c.atr ? c.atr[i] : null;
        if (!atr || atr <= 0) continue;

        // Directional accumulation with exponential decay
        bullVortex *= momentumDecay;
        bearVortex *= momentumDecay;
        if (i > 0) {
          const diff = data[i].close - data[i - 1].close;
          if (diff > 0) bullVortex += diff / atr;
          else if (diff < 0) bearVortex += Math.abs(diff) / atr;
        }

        // Pressure Divergence Index — weighted close-in-range
        let pdiSum = 0;
        for (let j = Math.max(0, i - 5); j <= i; j++) {
          const rng = data[j].high - data[j].low;
          if (rng > 0) {
            const closePos = (data[j].close - data[j].low) / rng;
            const bodyRatio = Math.abs(data[j].close - data[j].open) / rng;
            const weight = 0.6 + 0.4 * bodyRatio;
            pdiSum += (closePos * 2 - 1) * weight;
          }
        }
        const pdi = pdiSum / 6;

        // MVC = vortex ratio + RSI diff + PDI (each ~±1, scaled to 0-100)
        const total = bullVortex + bearVortex;
        const vortex = total > 0 ? (bullVortex - bearVortex) / total : 0;
        const rF = rsiFast[i] != null ? rsiFast[i] : 50;
        const rS = rsiSlow[i] != null ? rsiSlow[i] : 50;
        const rsiNorm = (rF - rS) / 40;  // ~±1
        const mvcRaw = 50 + 28 * vortex + 15 * rsiNorm + 7 * pdi;
        const mvc = Math.max(1, Math.min(99, mvcRaw));

        eng.mvc[i] = mvc;
      }

      // MVC signal line: 7-period EMA of MVC (handles leading nulls)
      eng.mvcSig = new Array(n).fill(null);
      {
        const sigK = 2 / 8; // EMA(7)
        let sigVal = null;
        for (let i = 0; i < n; i++) {
          if (eng.mvc[i] == null) continue;
          if (sigVal == null) { sigVal = eng.mvc[i]; eng.mvcSig[i] = sigVal; continue; }
          sigVal = eng.mvc[i] * sigK + sigVal * (1 - sigK);
          eng.mvcSig[i] = sigVal;
        }
      }

      for (let i = viperLen; i < n; i++) {
        if (eng.mvc[i] == null || eng.mvcSig[i] == null) continue;

        eng.mvcHist[i] = eng.mvc[i] - eng.mvcSig[i];

        // Bias: MVC above 50 + buffer = up, below = down
        const mvcBuf = 4;
        if (eng.mvc[i] > 50 + mvcBuf && eng.mvcHist[i] > 0) eng.mvcBias[i] = "up";
        else if (eng.mvc[i] < 50 - mvcBuf && eng.mvcHist[i] < 0) eng.mvcBias[i] = "down";
        else eng.mvcBias[i] = "neutral";

        // Signal arrow: MVC crosses signal line with strength filter
        const at = c.atr[i];
        const volNorm = at > 0 ? Math.abs(data[i].close - data[i - 1].close) / at : 0;
        const minStrength = 3 + volNorm * 2;
        const crossUp = eng.mvc[i] > eng.mvcSig[i] && eng.mvc[i - 1] != null && eng.mvc[i - 1] <= (eng.mvcSig[i - 1] || 50) && eng.mvc[i] > 50 + minStrength;
        const crossDn = eng.mvc[i] < eng.mvcSig[i] && eng.mvc[i - 1] != null && eng.mvc[i - 1] >= (eng.mvcSig[i - 1] || 50) && eng.mvc[i] < 50 - minStrength;
        if (crossUp) eng.mvcSignal[i] = 1;
        else if (crossDn) eng.mvcSignal[i] = -1;
      }
    }
  },

  onStart: function () {
    this._computed = null;
    this._lastDataLen = null;
    this._lastParamsKey = null;
    this._lastTickKey = null;
    this._ticksSinceTrade = 99;   // first tick is immediately tradable
    this._signalLocked = false;
    this._signalLockedAt = 0;
    this._pendingSide = null;
    this._pendingDuration = null;
    this._pendingDurBucket = null;
    this._openTrade = null;
    this._cutReason = null;
    this._postLossLeft = 0;
    this._postLossArmed = false;
    this._durStats = {};          // AI duration win rates, relearned per session
    this._lastAutoDur = null;
    this._lastQuality = null;
    this._lastEntryTags = [];
    this._tradePlan = null;
    this._entryZone = null;
    this._sessionPnl = 0;
    this._trades = 0;
    this._wins = 0;
    this._losses = 0;
    this._consec = 0;
    this._recStep = 0;
    this._tpHit = false;
    this._slHit = false;
    this._pausedAt = 0;
    this._state = "STARTING…";
    this._lastRsi = null;
    this._trendDir = "…";
    this._lastCandleType = null;
    this._lastPressure = null;
    this._w2Logged = false;
    this._markers = [];
    this._lastLoss = null;
    this._btCache = null;
  },

  onStop: function () {
    this._signalLocked = false;
  },

  // ─────────────────────────────────────────────────────────────
  //  DRAW — EMAs, trade markers, status dashboard
  // ─────────────────────────────────────────────────────────────
  draw: function (ctx, values, pad, spacing, yFunc, params, visibleStartIdx) {
    if (!this._computed) {
      return;
    }
    const p = Object.assign({}, this.defaultParams, params || {});
    this._liveParams = p;
    const startIdx = visibleStartIdx || 0;
    const visLen = values.length;
    const ix = (gi) => pad + (gi - startIdx) * spacing + spacing / 2;

    // ── EMAs on main chart ──
    const drawLine = (arr, color, dash) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash(dash || []);
      ctx.beginPath();
      let started = false;
      for (let vi = 0; vi < visLen; vi++) {
        const di = startIdx + vi;
        const v = arr[di];
        if (v == null) { started = false; continue; }
        if (!started) { ctx.moveTo(ix(di), yFunc(v)); started = true; }
        else ctx.lineTo(ix(di), yFunc(v));
      }
      ctx.stroke();
      ctx.restore();
    };
    drawLine(this._computed.emaFast, "#22D3EE");
    drawLine(this._computed.emaSlow, "#F59E0B", [4, 3]);

    // ── TREND RIBBON — the trend as a glowing band between the EMAs.
    // Green band = up-trend, red = down; brightness follows the
    // engine's conviction score. Chop/spike bars are left EMPTY —
    // the ribbon visually dissolves exactly when trading is unsafe.
    // ── NO-TRADE ZONES — vertical red veils over every bar span
    // where the TREND ENGINE says stand aside (chop / volatility
    // spike), labelled "⛔ AVOID" so there is no ambiguity.
    const eng1 = this._computed.engine;
    if ((p.showRibbon !== false || p.showNoTrade !== false) && eng1) {
      const dR = this._computed.allData;
      const lastV = Math.min(startIdx + visLen - 1, dR.length - 1);
      const warmR = Math.max(startIdx, 30);
      ctx.save();

      // visible price bounds for full-height no-trade veils
      let vHi = -Infinity, vLo = Infinity;
      for (let t = warmR; t <= lastV; t++) {
        if (dR[t].high > vHi) vHi = dR[t].high;
        if (dR[t].low < vLo) vLo = dR[t].low;
      }
      if (!isFinite(vHi)) { vHi = 1; vLo = 0; }
      const veilTop = yFunc(vHi) - 6, veilBot = yFunc(vLo) + 6;

      // ribbon columns (skip avoid states → gaps read as "off")
      if (p.showRibbon !== false) {
        for (let gi = warmR; gi <= lastV; gi++) {
          const st = eng1.state[gi], sc2 = eng1.score[gi];
          if (!st || st === "chop" || st === "spike") continue;
          const f2 = this._computed.emaFast[gi], s3 = this._computed.emaSlow[gi];
          if (f2 == null || s3 == null) continue;
          const a = 0.14 + ((sc2 || 40) / 100) * 0.22;
          ctx.fillStyle = st === "up"
            ? "rgba(34,197,94," + a.toFixed(3) + ")"
            : "rgba(239,68,68," + a.toFixed(3) + ")";
          const x0 = ix(gi) - spacing / 2;
          ctx.fillRect(x0, yFunc(f2), spacing + 0.5,
            Math.max(2, Math.abs(yFunc(f2) - yFunc(s3))));
        }
      }

      // no-trade veils over consecutive chop/spike runs
      if (p.showNoTrade !== false) {
        let runStart = -1;
        const endRun = (toGi) => {
          if (runStart < 0) return;
          const x0 = ix(runStart) - spacing / 2;
          const x1 = ix(toGi) + spacing / 2;
          ctx.fillStyle = "rgba(239,68,68,0.08)";
          ctx.fillRect(x0, veilTop, Math.max(3, x1 - x0), veilBot - veilTop);
          ctx.strokeStyle = "rgba(239,68,68,0.50)";
          ctx.setLineDash([3, 3]);
          ctx.strokeRect(x0, veilTop, Math.max(3, x1 - x0), veilBot - veilTop);
          ctx.setLineDash([]);
          ctx.font = "bold 9px monospace";
          ctx.fillStyle = "rgba(248,113,113,0.95)";
          ctx.textAlign = "left";
          ctx.fillText("⛔ AVOID", x0 + 4, veilTop + 12);
          runStart = -1;
        };
        for (let gi = warmR; gi <= lastV; gi++) {
          const bad = eng1.state[gi] === "chop" || eng1.state[gi] === "spike";
          if (bad && runStart < 0) runStart = gi;
          if ((!bad || gi === lastV) && runStart >= 0) endRun(bad ? gi : gi - 1);
        }
      }

      // confirmed flip chips on price
      ctx.font = "bold 9px monospace";
      ctx.textAlign = "center";
      for (let gi = warmR; gi <= lastV; gi++) {
        if (!eng1.flip[gi]) continue;
        const up = eng1.flip[gi] > 0;
        const cd = dR[gi];
        const txt = up ? "▲ TREND" : "▼ TREND";
        const ty = up ? yFunc(cd.low) + 46 : yFunc(cd.high) - 40;
        const tw = ctx.measureText(txt).width;
        ctx.save();
        ctx.shadowColor = up ? "rgba(34,197,94,0.6)" : "rgba(239,68,68,0.6)";
        ctx.shadowBlur = 6;
        ctx.fillStyle = "rgba(10,14,23,0.90)";
        ctx.fillRect(ix(gi) - tw / 2 - 5, ty - 11, tw + 10, 16);
        ctx.strokeStyle = up ? "#22C55E" : "#EF4444";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(ix(gi) - tw / 2 - 5, ty - 11, tw + 10, 16);
        ctx.fillStyle = up ? "#22C55E" : "#EF4444";
        ctx.fillText(txt, ix(gi), ty + 1);
        ctx.restore();
      }
      ctx.restore();
    }

    // horizontal level line spanning the visible chart, optional label
    const hLine = (level, color, dash, label) => {
      if (!isFinite(level)) return;
      const x0 = ix(Math.max(startIdx, 0)) - spacing / 2;
      const x1 = ix(Math.min(startIdx + visLen - 1, this._computed.allData.length - 1)) + spacing / 2;
      const y = yFunc(level);
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash(dash || []);
      ctx.beginPath();
      ctx.moveTo(x0, y);
      ctx.lineTo(x1, y);
      ctx.stroke();
      if (label) {
        ctx.setLineDash([]);
        ctx.font = "bold 7px monospace";
        ctx.fillStyle = color;
        ctx.textAlign = "left";
        ctx.fillText(label, x0 + 4, y - 3);
      }
      ctx.restore();
    };

    // ── S/R zones — the map of where to enter and what to avoid ──
    if (p.useZones !== false && p.showZones !== false &&
        this._computed.zones && this._computed.zones.length) {
      const lastPx = this._computed.allData[this._computed.allData.length - 1].close;
      for (const z of this._computed.zones) {
        if (z.src === "REJ") continue;
        const alpha = Math.min(0.75, 0.35 + z.hits * 0.10);
        const isSup = z.level <= lastPx;
        const baseCol = isSup ? "34,197,94" : "239,68,68";
        const col = "rgba(" + baseCol + "," + alpha + ")";
        const pd2 = lastPx >= 1000 ? 1 : 2;
        // glow layer for zone lines
        ctx.save();
        ctx.shadowColor = "rgba(" + baseCol + ",0.5)";
        ctx.shadowBlur = 6;
        hLine(z.level, col, [4, 3],
          (isSup ? "S " : "R ") + z.level.toFixed(pd2) +
          (z.hits >= 2 ? " ×" + z.hits : ""));
        ctx.restore();
        // zone band (filled region around the level)
        const bandH = Math.max(3, (lastPx >= 1000 ? 1 : 2) * 2);
        ctx.fillStyle = "rgba(" + baseCol + "," + (alpha * 0.12).toFixed(3) + ")";
        const z0 = ix(Math.max(startIdx, 0)) - spacing / 2;
        const z1 = ix(Math.min(startIdx + visLen - 1, this._computed.allData.length - 1)) + spacing / 2;
        ctx.fillRect(z0, yFunc(z.level) - bandH, z1 - z0, bandH * 2);
      }
    }

    // ── rejection walls — where the market already said "no" ──
    if (p.useZones !== false && p.useRejections !== false &&
        p.showRejections !== false && this._computed.zones) {
      for (const z of this._computed.zones) {
        if (z.src !== "REJ") continue;
        const rejAlpha = Math.min(0.8, 0.35 + z.hits * 0.14);
        ctx.save();
        ctx.shadowColor = "rgba(167,139,250,0.6)";
        ctx.shadowBlur = 5;
        hLine(z.level, "rgba(167,139,250," + rejAlpha + ")",
          [2, 2], "⚡ REJ ×" + z.hits);
        ctx.restore();
      }
    }

    // ── recent range edges — breakout fuel & walls ──
    if (p.useZones !== false && p.showRange !== false) {
      const data = this._computed.allData;
      const lbR = Math.min(20, data.length - 1);
      let hh = -Infinity, ll = Infinity;
      for (let j = data.length - lbR; j < data.length; j++) {
        if (data[j].high > hh) hh = data[j].high;
        if (data[j].low < ll) ll = data[j].low;
      }
      ctx.save();
      ctx.shadowColor = "rgba(245,158,11,0.5)";
      ctx.shadowBlur = 5;
      hLine(hh, "rgba(245,158,11,0.65)", [3, 4], "RANGE HI");
      hLine(ll, "rgba(245,158,11,0.65)", [3, 4], "RANGE LO");
      ctx.restore();
    }

    // ── Smart Money Concepts — order blocks, FVGs, BOS/CHoCH ──
    if (p.useSmc !== false && p.showSmc !== false && this._computed.smc) {
      const smc = this._computed.smc;
      const lastVis = Math.min(startIdx + visLen - 1, this._computed.allData.length - 1);
      const bx0 = (gi) => ix(Math.max(gi, startIdx)) - spacing / 2;
      const bx1 = (giEnd) => ix(Math.max(Math.min(
        giEnd != null ? giEnd : lastVis, lastVis), startIdx)) + spacing / 2;

      ctx.save();
      // fair value gaps — thicker fills and brighter borders
      for (const g of smc.fvgs) {
        if (g.gi > lastVis) continue;
        if (g.filled && g.fillGi < startIdx) continue;
        const yTop = Math.min(yFunc(g.top), yFunc(g.bottom));
        const hB = Math.max(3, Math.abs(yFunc(g.top) - yFunc(g.bottom)));
        const xA = bx0(g.gi);
        const xB = bx1(g.filled ? g.fillGi : null);
        if (xB <= xA) continue;
        const fvgCol = g.side === "bull" ? "34,197,94" : "239,68,68";
        ctx.fillStyle = "rgba(" + fvgCol + ",0.14)";
        ctx.fillRect(xA, yTop, xB - xA, hB);
        ctx.strokeStyle = "rgba(" + fvgCol + ",0.55)";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 2]);
        ctx.strokeRect(xA, yTop, xB - xA, hB);
        ctx.setLineDash([]);
      }
      // order blocks — thicker borders, brighter fills, glow
      for (const ob of smc.obs) {
        if (ob.gi > lastVis) continue;
        if (ob.invalidated && ob.invGi < startIdx) continue;
        const yTop = Math.min(yFunc(ob.top), yFunc(ob.bottom));
        const hB = Math.max(4, Math.abs(yFunc(ob.top) - yFunc(ob.bottom)));
        const xA = bx0(ob.gi);
        const xB = bx1(ob.invalidated ? ob.invGi : null);
        if (xB <= xA) continue;
        const col = ob.side === "bull" ? "34,197,94" : "239,68,68";
        const alpha = ob.invalidated ? 0.08 : ob.touched ? 0.14 : 0.22;
        ctx.fillStyle = "rgba(" + col + "," + alpha + ")";
        ctx.fillRect(xA, yTop, xB - xA, hB);
        ctx.save();
        ctx.shadowColor = "rgba(" + col + ",0.45)";
        ctx.shadowBlur = 4;
        ctx.strokeStyle = "rgba(" + col + ",0.65)";
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 2]);
        ctx.strokeRect(xA, yTop, xB - xA, hB);
        ctx.setLineDash([]);
        ctx.restore();
      }
      ctx.restore();

      // BOS / CHoCH labels — larger chips with glow
      for (const ev of smc.events) {
        if (ev.gi < startIdx || ev.gi > lastVis) continue;
        const upEv = ev.dir === "up";
        ctx.save();
        ctx.font = "bold 9px monospace";
        ctx.textAlign = "center";
        const evCol = ev.type === "CHoCH" ? "#FBBF24"
          : upEv ? "#4ADE80" : "#F87171";
        const evY = yFunc(ev.level) + (upEv ? -14 : 20);
        const evW = ctx.measureText(ev.type).width;
        ctx.shadowColor = evCol;
        ctx.shadowBlur = 6;
        ctx.fillStyle = "rgba(10,14,23,0.90)";
        ctx.fillRect(ix(ev.gi) - evW / 2 - 5, evY - 11, evW + 10, 16);
        ctx.strokeStyle = evCol;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(ix(ev.gi) - evW / 2 - 5, evY - 11, evW + 10, 16);
        ctx.fillStyle = evCol;
        ctx.fillText(ev.type, ix(ev.gi), evY + 1);
        ctx.restore();
      }
    }

    // ── MARKET STRUCTURE — chained swing pivots: the trend's skeleton ──
    if (p.showStructure !== false && this._computed.allData.length > 10) {
      const dAll = this._computed.allData;
      const endV = Math.min(startIdx + visLen - 1, dAll.length - 1);
      const pivH = [], pivL = [];
      const kS = Math.max(2, parseInt(p.srSwing) || 3);
      for (let t = Math.max(startIdx, kS); t <= endV - kS; t++) {
        let isH = true, isL = true;
        for (let j = t - kS; j <= t + kS; j++) {
          if (j === t) continue;
          if (dAll[j].high > dAll[t].high) isH = false;
          if (dAll[j].low < dAll[t].low) isL = false;
        }
        if (isH) pivH.push(t);
        if (isL) pivL.push(t);
      }
      ctx.save();
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 3]);
      // swing highs — brighter
      ctx.strokeStyle = "rgba(96,165,250,0.65)";
      ctx.shadowColor = "rgba(96,165,250,0.3)";
      ctx.shadowBlur = 3;
      ctx.beginPath();
      let st2 = false;
      for (const t of pivH) { const x = ix(t), y = yFunc(dAll[t].high); st2 ? ctx.lineTo(x, y) : ctx.moveTo(x, y); st2 = true; }
      ctx.stroke();
      // swing lows
      ctx.strokeStyle = "rgba(251,146,60,0.65)";
      ctx.shadowColor = "rgba(251,146,60,0.3)";
      ctx.beginPath(); st2 = false;
      for (const t of pivL) { const x = ix(t), y = yFunc(dAll[t].low); st2 ? ctx.lineTo(x, y) : ctx.moveTo(x, y); st2 = true; }
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.setLineDash([]);
      // HH / LH on highs · HL / LL on lows — larger labels
      ctx.font = "bold 9px monospace";
      ctx.textAlign = "center";
      for (const [arr, get, tag] of [[pivH, (t) => dAll[t].high, ["LH", "HH"]], [pivL, (t) => dAll[t].low, ["LL", "HL"]]]) {
        for (let n2 = 1; n2 < arr.length; n2++) {
          const upSeq = get(arr[n2]) > get(arr[n2 - 1]);
          const seqCol = upSeq ? "#4ADE80" : "#F87171";
          const seqTxt = upSeq ? tag[1] : tag[0];
          const sx = ix(arr[n2]);
          const sy = get(arr[n2]);
          const sYy = yFunc(sy) + (arr === pivH ? -18 : 14);
          const sw = ctx.measureText(seqTxt).width;
          ctx.shadowColor = seqCol;
          ctx.shadowBlur = 5;
          ctx.fillStyle = "rgba(10,14,23,0.90)";
          ctx.fillRect(sx - sw / 2 - 5, sYy - 11, sw + 10, 15);
          ctx.strokeStyle = seqCol;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(sx - sw / 2 - 5, sYy - 11, sw + 10, 15);
          ctx.fillStyle = seqCol;
          ctx.fillText(seqTxt, sx, sYy + 1);
        }
      }
      ctx.shadowBlur = 0;
      ctx.restore();

      // ── RETRACEMENT ZONES — where the market actually bought dips /
      // sold rips: every completed pullback leg is shaded with its
      // 38.2–61.8% fib band of the impulse that preceded it, labelled
      // with the retraced percentage.
      if (p.showRetrace !== false && pivH.length + pivL.length >= 3) {
        const seq = [];
        for (const t of pivH) seq.push({ gi: t, px: dAll[t].high, hi: true });
        for (const t of pivL) seq.push({ gi: t, px: dAll[t].low, hi: false });
        seq.sort((a, b) => a.gi - b.gi);
        const alt = [];
        for (const v of seq) {
          const last = alt[alt.length - 1];
          if (last && last.hi === v.hi) {
            if (v.hi ? v.px > last.px : v.px < last.px) alt[alt.length - 1] = v;
          } else alt.push(v);
        }
        ctx.save();
        let drawn = 0;
        for (let n3 = alt.length - 1; n3 >= 2 && drawn < 6; n3--) {
          const A = alt[n3 - 2], B = alt[n3 - 1], C = alt[n3];
          const imp = B.px - A.px;
          if (Math.abs(imp) < 1e-9) continue;
          const retrLeg = C.px - B.px;
          const ratio = Math.abs(retrLeg) / Math.abs(imp);
          if (ratio < 0.15 || ratio > 0.95) continue;
          if (B.gi > endV || C.gi < startIdx) continue;
          const f38 = B.px - imp * 0.382, f62 = B.px - imp * 0.618;
          const xA2 = ix(Math.max(B.gi, startIdx)) - spacing / 2;
          const xB2 = ix(Math.min(C.gi, endV)) + spacing / 2;
          const yA = Math.min(yFunc(f38), yFunc(f62));
          const yB = Math.max(yFunc(f38), yFunc(f62));
          const upImp = imp > 0;
          const colR = upImp ? "34,197,94" : "239,68,68";
          ctx.fillStyle = "rgba(" + colR + ",0.14)";
          ctx.fillRect(xA2, yA, Math.max(2, xB2 - xA2), Math.max(2, yB - yA));
          ctx.save();
          ctx.shadowColor = "rgba(" + colR + ",0.3)";
          ctx.shadowBlur = 3;
          ctx.strokeStyle = "rgba(" + colR + ",0.60)";
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 3]);
          ctx.strokeRect(xA2, yA, Math.max(2, xB2 - xA2), Math.max(2, yB - yA));
          ctx.restore();
          ctx.setLineDash([]);
          ctx.font = "bold 8px monospace";
          ctx.textAlign = "center";
          const rt = "RT " + Math.round(ratio * 100) + "%";
          const rw = ctx.measureText(rt).width;
          ctx.fillStyle = "rgba(10,14,23,0.90)";
          ctx.fillRect((xA2 + xB2) / 2 - rw / 2 - 4,
            (upImp ? yB : yA - 13), rw + 8, 14);
          ctx.fillStyle = "rgba(" + colR + ",0.95)";
          ctx.fillText(rt, (xA2 + xB2) / 2, (upImp ? yB : yA - 13) + 10);
          drawn++;
        }
        ctx.restore();
      }
    }

    // ── CHART PATTERNS — boxed formations with neckline ──
    if (p.usePatterns !== false && p.showPatterns !== false && this._computed.patterns) {
      const lastVisP = Math.min(startIdx + visLen - 1, this._computed.allData.length - 1);
      for (const pt of this._computed.patterns) {
        if (pt.gi0 > lastVisP || pt.gi1 < startIdx) continue;
        const px0 = ix(Math.max(pt.gi0, startIdx)) - spacing / 2;
        const px1 = ix(Math.min(pt.gi1, lastVisP)) + spacing / 2;
        let yTop = Infinity, yBot = -Infinity;
        for (let t = pt.gi0; t <= Math.min(pt.gi1, this._computed.allData.length - 1); t++) {
          yTop = Math.min(yTop, yFunc(this._computed.allData[t].low));
          yBot = Math.max(yBot, yFunc(this._computed.allData[t].high));
        }
        const col = pt.bias === "bullish" ? "34,197,94" : "239,68,68";
        ctx.save();
        ctx.shadowColor = "rgba(" + col + ",0.4)";
        ctx.shadowBlur = 4;
        ctx.strokeStyle = "rgba(" + col + ",0.80)";
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 4]);
        ctx.strokeRect(px0, yTop - 5, Math.max(3, px1 - px0), Math.max(3, yBot - yTop + 10));
        ctx.setLineDash([]);
        ctx.restore();
        // neckline
        if (isFinite(pt.level)) {
          ctx.save();
          ctx.strokeStyle = "rgba(" + col + ",0.55)";
          ctx.lineWidth = 1.5;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(px0, yFunc(pt.level));
          ctx.lineTo(px1 + spacing * 3, yFunc(pt.level));
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
        // pattern label — larger, bolder
        ctx.save();
        ctx.font = "bold 10px monospace";
        ctx.textAlign = "left";
        const pTxt = pt.type + (pt.status === "CONFIRMED" ? " ✓" : "");
        const pW = ctx.measureText(pTxt).width;
        ctx.fillStyle = "rgba(10,14,23,0.92)";
        ctx.fillRect(px0 + 2, yTop - 22, pW + 10, 17);
        ctx.strokeStyle = "rgba(" + col + ",0.90)";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(px0 + 2, yTop - 22, pW + 10, 17);
        ctx.fillStyle = "rgb(" + col + ")";
        ctx.fillText(pTxt, px0 + 7, yTop - 10);
        ctx.restore();
      }
    }

    // ── CANDLE TYPES — tagged chips over notable bars ──
    if (p.showCandles !== false) {
      const dC = this._computed.allData;
      const endC = Math.min(startIdx + visLen - 1, dC.length - 1);
      ctx.save();
      ctx.font = "bold 9px monospace";
      ctx.textAlign = "center";
      let lastTagX = -1e9;
      for (let t = Math.max(startIdx, 1); t <= endC; t++) {
        const info = this._candleType(dC[t], dC[t - 1], this._computed.atr ? this._computed.atr[t] : null);
        if (info.type === "BULL" || info.type === "BEAR" || info.type === "FLAT") continue;
        const x = ix(t);
        if (x - lastTagX < spacing * 3.5) continue;
        lastTagX = x;
        const col = info.bias === "neutral" ? "#FACC15" :
                    info.bias === "bullish" ? "#4ADE80" : "#F87171";
        const short = info.type
          .replace("SHOOTING STAR", "STAR")
          .replace("SPINNING TOP", "SPIN");
        const tw = ctx.measureText(short).width;
        const yBase = info.bias === "bullish"
          ? yFunc(dC[t].low) + 28 : yFunc(dC[t].high) - 18;
        ctx.save();
        ctx.shadowColor = col;
        ctx.shadowBlur = 4;
        ctx.fillStyle = "rgba(10,14,23,0.90)";
        ctx.fillRect(x - tw / 2 - 5, yBase - 10, tw + 10, 15);
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x - tw / 2 - 5, yBase - 10, tw + 10, 15);
        ctx.fillStyle = col;
        ctx.fillText(short, x, yBase + 1);
        ctx.restore();
      }
      ctx.restore();
    }

    // ── armed entry zone — where it WANTS to enter, pre-fire ──
    if (p.showPlan !== false && this._entryZone &&
        this._entryZone.gi <= Math.min(startIdx + visLen - 1, this._computed.allData.length - 1) &&
        this._entryZone.gi + 60 >= startIdx) {
      const z = this._entryZone;
      const zx0 = ix(Math.max(z.gi, startIdx)) - spacing / 2;
      const zx1 = ix(Math.min(startIdx + visLen - 1, this._computed.allData.length - 1)) + spacing / 2;
      const yTop = Math.min(yFunc(z.hi), yFunc(z.lo));
      const hB = Math.max(4, Math.abs(yFunc(z.hi) - yFunc(z.lo)));
      ctx.save();
      ctx.fillStyle = "rgba(34,211,238,0.12)";
      ctx.strokeStyle = "rgba(34,211,238,0.70)";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      ctx.shadowColor = "rgba(34,211,238,0.5)";
      ctx.shadowBlur = 5;
      ctx.fillRect(zx0, yTop, zx1 - zx0, hB);
      ctx.strokeRect(zx0, yTop, zx1 - zx0, hB);
      ctx.setLineDash([]);
      ctx.shadowBlur = 0;
      ctx.font = "bold 8px monospace";
      ctx.fillStyle = "rgba(34,211,238,0.95)";
      ctx.textAlign = "left";
      ctx.fillText("ENTRY ZONE " + (z.side === "up" ? "▲" : "▼"), zx0 + 4, yTop - 4);
      ctx.restore();
    }

    // ── trade plan — entry, projected target, invalidation cut ──
    if (p.showPlan !== false && this._tradePlan) {
      const t = this._tradePlan;
      const pd = t.entry >= 1000 ? 1 : 2;
      ctx.save();
      ctx.lineWidth = 2;
      ctx.shadowColor = "rgba(34,211,238,0.4)";
      ctx.shadowBlur = 3;
      hLine(t.entry, "#22D3EE", [], "ENTRY " + t.entry.toFixed(pd));
      ctx.shadowColor = "rgba(34,197,94,0.4)";
      hLine(t.target, "#22C55E", [6, 4], "TARGET " + t.target.toFixed(pd));
      ctx.shadowColor = "rgba(239,68,68,0.4)";
      hLine(t.cut, "#EF4444", [2, 3], "CUT " + t.cut.toFixed(pd));
      ctx.restore();
    }

    // ── BACKTEST MARKERS — this bot's own rules, replayed on recent
    // history: every signal that would have fired is marked with its
    // outcome (✓ W target-first / ✗ L cut-first). Cached per candle.
    if (p.showBacktest !== false) {
      const bt = this._runBacktest(p);
      if (bt && bt.marks.length) {
        const lastBt = Math.min(startIdx + visLen - 1, this._computed.allData.length - 1);
        ctx.save();
        ctx.font = "bold 8px monospace";
        ctx.textAlign = "center";
        for (const m of bt.marks) {
          if (m.gi < startIdx || m.gi > lastBt) continue;
          const cd = this._computed.allData[m.gi];
          if (!cd) continue;
          const x = ix(m.gi);
          const up = m.side === "up";
          const win = m.res === "win";
          const col = win ? "#22C55E" : "#EF4444";
          const y = up ? yFunc(cd.low) + 34 : yFunc(cd.high) - 34;
          ctx.save();
          ctx.globalAlpha = 0.95;
          ctx.shadowColor = col;
          ctx.shadowBlur = 5;
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          const r2 = 5;
          if (up) { ctx.moveTo(x, y - r2); ctx.lineTo(x - r2, y + r2); ctx.lineTo(x + r2, y + r2); }
          else { ctx.moveTo(x, y + r2); ctx.lineTo(x - r2, y - r2); ctx.lineTo(x + r2, y - r2); }
          ctx.closePath(); ctx.stroke();
          ctx.fillStyle = col;
          ctx.fillText(win ? "W" : "L", x, up ? y + r2 + 11 : y - r2 - 4);
          ctx.globalAlpha = 1;
          ctx.restore();
        }
        ctx.restore();
      }
    }

    // ── Trade markers ──
    if (p.showMarkers !== false && this._markers) {
      for (const m of this._markers) {
        if (m.gi < startIdx || m.gi >= startIdx + visLen) continue;
        const cd = this._computed.allData[m.gi];
        if (!cd) continue;
        const x = ix(m.gi);
        const up = m.side === "up";
        const y = up ? yFunc(cd.low) + 18 : yFunc(cd.high) - 18;
        ctx.save();
        ctx.shadowColor = up ? "rgba(34,197,94,0.8)" : "rgba(239,68,68,0.8)";
        ctx.shadowBlur = 6;
        ctx.fillStyle = up ? "#22C55E" : "#EF4444";
        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        const r = 7;
        if (up) {
          ctx.moveTo(x, y - r); ctx.lineTo(x - r, y + r); ctx.lineTo(x + r, y + r);
        } else {
          ctx.moveTo(x, y + r); ctx.lineTo(x - r, y - r); ctx.lineTo(x + r, y - r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    if (p.showPanel !== false) this._drawDashboard(ctx, p);

    // ── WINDOW 2 — dedicated trend pane ──
    if (p.showTrendPane !== false) {
      try {
        this._drawTrendPane(ctx, pad, spacing, startIdx, visLen, p);
      } catch (e) { console.error("[HLMB] _drawTrendPane ERROR:", e); }
    }
  },

  // ─────────────────────────────────────────────────────────────
  //  MINI BACKTEST — replay this bot's own entry logic over the
  //  recent closed candles and score each historical signal by
  //  whether its target was reached before its cut. Reuses the
  //  exact same _entryContext scoring as live trading, so what you
  //  see marked is precisely what it would have done. Cached per
  //  new candle; dashboard fields are saved/restored so replaying
  //  history never corrupts the live readout.
  // ─────────────────────────────────────────────────────────────
  _runBacktest: function (p) {
    const c = this._computed;
    if (!c || !c.allData || c.allData.length < 60) return null;
    const data = c.allData;
    const n = data.length;
    if (this._btCache && this._btCache.len === n &&
        this._btCache.key === p.minEntryQuality + "|" + p.targetAtrMult +
        "|" + p.cutAtrMult + "|" + p.btLookback + "|" + p.btHorizon) {
      return this._btCache;
    }
    const look = Math.min(parseInt(p.btLookback) || 150, n - 31);
    const startI = n - look;                 // keep warmup margin
    const tgtM = parseFloat(p.targetAtrMult) || 1.5;
    const cutM = parseFloat(p.cutAtrMult) || 1.0;
    const horizon = Math.max(3, parseInt(p.btHorizon) || 10);
    const minQ = parseFloat(p.minEntryQuality);
    const savedType = this._lastCandleType, savedPress = this._lastPressure;
    const marks = [];
    for (let i = Math.max(startI, 40); i < n - 2; i++) {
      const f = c.emaFast[i], s = c.emaSlow[i], rsi = c.rsi[i], atr = c.atr ? c.atr[i] : 0;
      if (f == null || s == null || rsi == null || !(atr > 0)) continue;
      const gapOk2 = Math.abs(f - s) / atr >= (parseFloat(p.minEmaGapAtr) || 0);
      const upT = f > s && gapOk2 && (!p.requireSlope || s >= c.emaSlow[i - 3]);
      const dnT = f < s && gapOk2 && (!p.requireSlope || s <= c.emaSlow[i - 3]);
      let sideB = null;
      if (upT && rsi >= 50 + (parseFloat(p.rsiNeutral) || 0) &&
          rsi < (parseFloat(p.overbought) || 70) &&
          data[i].close > data[i].open) sideB = "up";
      else if (dnT && rsi <= 50 - (parseFloat(p.rsiNeutral) || 0) &&
          rsi > (parseFloat(p.oversold) || 30) &&
          data[i].close < data[i].open) sideB = "down";
      if (!sideB) continue;
      const ctxB = this._entryContext(c, data, i, data[i], sideB, p);
      if (!ctxB || ctxB.quality == null || !ctxB.vetoes ||
          ctxB.vetoes.length || ctxB.quality < minQ) continue;
      const entry = data[i].close;
      const tgt = sideB === "up" ? entry + atr * tgtM : entry - atr * tgtM;
      const cut = sideB === "up" ? entry - atr * cutM : entry + atr * cutM;
      let res = null, hitGi = null;
      for (let j = i + 1; j <= Math.min(n - 1, i + horizon); j++) {
        if (sideB === "up") {
          if (data[j].low <= cut) { res = "loss"; hitGi = j; break; }
          if (data[j].high >= tgt) { res = "win"; hitGi = j; break; }
        } else {
          if (data[j].high >= cut) { res = "loss"; hitGi = j; break; }
          if (data[j].low <= tgt) { res = "win"; hitGi = j; break; }
        }
      }
      if (!res) continue;                    // undecided within horizon
      marks.push({ gi: i, side: sideB, res, hitGi });
    }
    this._lastCandleType = savedType;
    this._lastPressure = savedPress;
    let w = 0;
    for (const m of marks) if (m.res === "win") w++;
    this._btCache = {
      len: n,
      key: p.minEntryQuality + "|" + p.targetAtrMult + "|" + p.cutAtrMult +
        "|" + p.btLookback + "|" + p.btHorizon,
      marks, wins: w, losses: marks.length - w,
    };
    return this._btCache;
  },

  _drawDashboard: function (ctx, params) {
    const W = 190, H = 148;
    let px = 10, py = 34;
    const corner = params.panelCorner || "tl";
    const cw = (ctx.canvas && ctx.canvas.width) || 800;
    const chh = (ctx.canvas && ctx.canvas.height) || 400;
    if (corner[0] === "t") py = 34; else py = chh - H - 46;
    if (corner[1] === "r") px = cw - W - 24;

    ctx.save();
    ctx.fillStyle = "rgba(10,14,23,0.88)";
    ctx.strokeStyle = "rgba(148,163,184,0.25)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(px, py, W, H, 8) : ctx.rect(px, py, W, H);
    ctx.fill(); ctx.stroke();

    ctx.textAlign = "left";

    // title + trend badge
    ctx.font = "bold 9px monospace";
    ctx.fillStyle = "#22D3EE";
    ctx.fillText("HIGHER/LOWER — MOMENTUM", px + 10, py + 16);
    const dir = this._trendDir || "…";
    ctx.fillStyle = dir === "▲" ? "#22C55E" : dir === "▼" ? "#EF4444" : "rgba(150,165,185,0.9)";
    const bw = 18;
    ctx.fillRect(px + W - bw - 10, py + 7, bw, 13);
    ctx.fillStyle = "#0A0E17";
    ctx.fillText(dir, px + W - bw - 10 + 5, py + 17);

    // indicator line
    ctx.font = "8px monospace";
    const erNow = this._computed.er
      ? this._computed.er[this._computed.allData.length - 1] : null;
    const erTxt = erNow == null ? "" :
      " · ER " + Math.round(erNow * 100) + "%";
    ctx.fillStyle = "rgba(203,213,225,0.9)";
    ctx.fillText("EMA " + (params.emaFast || 9) + "/" + (params.emaSlow || 21) +
      " · RSI " + (this._lastRsi != null ? this._lastRsi.toFixed(1) : "…") + erTxt +
      (params.autoDuration && this._lastAutoDur != null
        ? " · AI " + this._lastAutoDur + (params.duration_unit || "t") : ""), px + 10, py + 32);

    // state line
    const st = this._state || "WAITING FOR SETUP";
    let col = "rgba(150,165,185,0.85)";
    if (st.indexOf("ARMED ▲") === 0) col = "rgba(34,197,94,0.95)";
    else if (st.indexOf("ARMED ▼") === 0) col = "rgba(239,68,68,0.95)";
    else if (st.indexOf("AVOID") === 0) col = "rgba(239,68,68,0.95)";
    else if (st === "IN TRADE") col = "rgba(251,191,36,0.95)";
    else if (st === "PAUSED" || st === "COOLDOWN") col = "rgba(245,166,35,0.95)";
    ctx.font = "bold 8px monospace";
    ctx.fillStyle = col;
    ctx.fillText(st, px + 10, py + 50);

    // market read — regime state · active formation · candle type
    ctx.font = "8px monospace";
    let mktCol = erNow != null && erNow >= (parseFloat(params.chopEr) || 0)
      ? "rgba(34,197,94,0.9)" : "rgba(245,158,11,0.9)";
    const patTop = (this._computed.patterns || []).find(pt => pt.logic);
    const prNow = this._lastPressure;
    const mktTxt =
      (erNow == null ? "market: measuring…" :
        erNow >= (parseFloat(params.chopEr) || 0) ? "market: TRENDING" : "market: RANGING") +
      " · P" + (prNow == null ? "…"
        : prNow >= 0 ? "▲" + Math.round(prNow * 100) + "%"
        : "▼" + Math.round(-prNow * 100) + "%") +
      (patTop ? " · " + patTop.type + (patTop.status === "CONFIRMED" ? " ✓" : "") : "") +
      (this._lastCandleType ? " · " + this._lastCandleType : "");
    let mktTxtCol = mktCol;
    if (prNow != null && prNow <= -0.15) mktTxtCol = "rgba(239,68,68,0.9)";
    else if (prNow != null && prNow >= 0.35) mktTxtCol = "rgba(34,197,94,0.95)";
    ctx.fillStyle = mktTxtCol;
    ctx.fillText(mktTxt, px + 10, py + 64);

    // entry-location line — the quality of WHERE price currently sits
    ctx.font = "8px monospace";
    const q = this._lastQuality;
    const tags = this._lastEntryTags || [];
    let qTxt, qCol;
    if (q == null) {
      qTxt = params.useZones !== false ? "entry spot: measuring…" : "structure gate off";
      qCol = "rgba(150,165,185,0.8)";
    } else if (tags.length) {
      qTxt = "entry spot: " + q + "% · " + tags.join("+");
      qCol = q >= 65 ? "rgba(34,197,94,0.95)" : "rgba(245,166,35,0.95)";
    } else {
      qTxt = "entry spot: " + q + "% · no setup here";
      qCol = q >= 65 ? "rgba(34,197,94,0.95)" : "rgba(239,68,68,0.9)";
    }
    ctx.fillStyle = qCol;
    ctx.fillText(qTxt, px + 10, py + 78);

    // trade-plan line — where it enters, targets and cuts
    ctx.font = "8px monospace";
    const tp = this._tradePlan;
    if (tp && isFinite(tp.target)) {
      const pd = tp.entry >= 1000 ? 1 : 2;
      const arrow = tp.side === "up" ? "▲" : "▼";
      const aCol = arrow === "▲" ? "#22C55E" : "#EF4444";
      ctx.fillStyle = aCol;
      ctx.fillText(arrow + " @" + tp.entry.toFixed(pd), px + 10, py + 92);
      ctx.fillStyle = "#22C55E";
      ctx.fillText("→" + (tp.target - tp.entry >= 0 ? "" : "") + tp.target.toFixed(pd), px + 62, py + 92);
      ctx.fillStyle = "#EF4444";
      ctx.fillText("✕" + tp.cut.toFixed(pd), px + 132, py + 92);
    } else {
      ctx.fillStyle = "rgba(150,165,185,0.6)";
      ctx.fillText("plan: waiting for setup…", px + 10, py + 92);
    }

    // loss-memory line — what the last loss taught it
    ctx.font = "8px monospace";
    const ll = this._lastLoss;
    if (ll) {
      const arrow2 = ll.side === "up" ? "▲" : "▼";
      ctx.fillStyle = "rgba(239,68,68,0.85)";
      ctx.fillText("learned: " + arrow2 + " loss = " + ll.cause +
        " — re-entry needs proof", px + 10, py + 106);
    } else {
      ctx.fillStyle = "rgba(150,165,185,0.55)";
      ctx.fillText("learned: no losses yet this session", px + 10, py + 106);
    }

    // backtest line — how its rules fared on recent history
    ctx.font = "8px monospace";
    if (params.showBacktest !== false && this._btCache && this._btCache.marks.length) {
      const bt = this._btCache;
      const tot = bt.wins + bt.losses;
      const rate = Math.round((bt.wins / tot) * 100);
      ctx.fillStyle = rate >= 50 ? "rgba(34,197,94,0.95)" : "rgba(239,68,68,0.9)";
      ctx.fillText("BT " + (parseInt(params.btLookback) || 150) + " bars: " +
        bt.wins + "W/" + bt.losses + "L (" + rate + "%)", px + 10, py + 120);
    } else {
      ctx.fillStyle = "rgba(150,165,185,0.55)";
      ctx.fillText("BT: replaying history…", px + 10, py + 120);
    }

    // session line
    ctx.font = "8px monospace";
    const pnl = this._sessionPnl || 0;
    ctx.fillStyle = pnl >= 0 ? "rgba(34,197,94,0.95)" : "rgba(239,68,68,0.95)";
    let nextTxt = "next $" + this._nextStake(params).toFixed(2);
    if (params.martingale && (this._recStep || 0) > 0) {
      nextTxt += " ↻" + this._recStep + "/" + (parseInt(params.maxRecoverySteps) || 4);
    }
    ctx.fillText("session " + (pnl >= 0 ? "+" : "") + "$" + pnl.toFixed(2) +
      " · W:" + (this._wins || 0) + " L:" + (this._losses || 0) +
      " · " + nextTxt, px + 10, py + H - 12);

    // small-account protections line (only when balance-aware mode is on)
    const eq = this._estimatedEquity(params);
    if (eq > 0) {
      const goal = parseFloat(params.targetBalance) || 0;
      ctx.fillStyle = "rgba(150,165,185,0.8)";
      let protTxt = "EQ $" + eq.toFixed(2);
      if (goal > 0) protTxt += " / $" + goal.toFixed(0);
      if (params.martingale) {
        protTxt += " · risk≤" + ((parseFloat(params.maxRiskPct) || 0) * 100).toFixed(0) + "%";
      }
      const floorFrac = parseFloat(params.riskOfRuinStop) || 0;
      const bal = parseFloat(params.accountBalance) || 0;
      if (floorFrac > 0 && bal > 0) protTxt += " · ruin≤-$" + (bal * (1 - floorFrac)).toFixed(0);
      ctx.fillText(protTxt, px + 10, py + H - 3);
    }

    ctx.restore();
  },

  _drawTrendPane(ctx, pad, spacing, startIdx, visLen, p) {
    if (!this._computed || !this._computed.engine) return;
    const hasMacd = true;

    const c = this._computed;
    const end = Math.min(startIdx + visLen - 1, c.allData.length - 1);

    const canvas = ctx.canvas;
    const W2 = typeof window !== "undefined" ? window : {};
    const PAD_TOP = 10, HANDLE_H = 8;
    let oscH, oscY;
    if (W2.mainChartHeight != null) {
      oscY = PAD_TOP + W2.mainChartHeight + HANDLE_H;
      if (W2.window2Height != null && W2.window2Height > 24) {
        oscH = Math.min(W2.window2Height - HANDLE_H - 2,
          canvas.height - oscY - 72);
      } else {
        oscH = Math.max(120, canvas.height - oscY - 74);
      }
      oscH = Math.max(oscH, 56);
    } else {
      oscH = Math.max(120, Math.min(220, canvas.height * 0.42));
      oscY = canvas.height - oscH - 74;
    }
    this._w2Info = { via: "internal", oscY, oscH, ch: canvas.height };

    ctx.save();
    // gradient background
    const bgGrad = ctx.createLinearGradient(pad, oscY, pad, oscY + oscH);
    bgGrad.addColorStop(0, "#0D1220");
    bgGrad.addColorStop(1, "#080C14");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(pad, oscY, canvas.width - pad * 2, oscH);
    ctx.strokeStyle = "#1E293B";
    ctx.lineWidth = 1;
    ctx.strokeRect(pad, oscY, canvas.width - pad * 2, oscH);
    W2.window2Bounds = { x: pad, y: oscY, width: canvas.width - pad * 2, height: oscH };

    const lastVis = Math.min(startIdx + visLen - 1, c.allData.length - 1);
    const ix = (gi) => pad + (gi - startIdx) * spacing + spacing / 2;
    const eng = c.engine;

    // ── Split pane: MVC (top) + gap (mid) + MACD (bottom) when MACD active ──
    const mvcSplit = hasMacd ? 0.38 : 0.55;
    const gapSplit = hasMacd ? 0.28 : 0.45;
    const macdH = hasMacd ? Math.floor(oscH * (1 - mvcSplit - gapSplit)) : 0;
    const mvcTop = oscY + 16;
    const mvcBot = oscY + Math.floor(oscH * mvcSplit);
    const gapTop = mvcBot + 4;
    const gapBot = hasMacd ? gapTop + Math.floor(oscH * gapSplit) : oscY + oscH - 4;
    const macdTop = hasMacd ? gapBot + 4 : 0;
    const macdBot = hasMacd ? oscY + oscH - 4 : 0;
    const mvcMid = (mvcTop + mvcBot) / 2;
    const gapMid = (gapTop + gapBot) / 2;
    const mvcH = mvcBot - mvcTop;
    const gapH = gapBot - gapTop;

    // ── MVC OSCILLATOR (top sub-pane) ──
    const mvcToY = (val) => mvcBot - ((Math.max(0, Math.min(100, val)) / 100) * mvcH);
    const warmE = Math.max(startIdx, 30);

    // 50-line reference
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = "rgba(148,163,184,0.30)";
    ctx.beginPath();
    ctx.moveTo(pad, mvcToY(50));
    ctx.lineTo(canvas.width - pad, mvcToY(50));
    ctx.stroke();
    // 30/70 threshold lines
    ctx.strokeStyle = "rgba(148,163,184,0.12)";
    ctx.beginPath();
    ctx.moveTo(pad, mvcToY(70));
    ctx.lineTo(canvas.width - pad, mvcToY(70));
    ctx.moveTo(pad, mvcToY(30));
    ctx.lineTo(canvas.width - pad, mvcToY(30));
    ctx.stroke();
    ctx.setLineDash([]);

    // MVC bias background zones
    let biasRunStart = -1, biasRunVal = null;
    const flushBiasRun = (toGi) => {
      if (biasRunStart < 0 || biasRunVal === null) return;
      const x0 = ix(biasRunStart) - spacing / 2;
      const x1 = ix(toGi) + spacing / 2;
      if (biasRunVal === "up") {
        ctx.fillStyle = "rgba(34,197,94,0.06)";
        ctx.fillRect(x0, mvcToY(70), Math.max(2, x1 - x0), mvcToY(30) - mvcToY(70));
      } else if (biasRunVal === "down") {
        ctx.fillStyle = "rgba(239,68,68,0.06)";
        ctx.fillRect(x0, mvcToY(70), Math.max(2, x1 - x0), mvcToY(30) - mvcToY(70));
      }
      biasRunStart = -1;
      biasRunVal = null;
    };
    for (let gi = warmE; gi <= lastVis; gi++) {
      const b = eng.mvcBias[gi];
      if (b !== "neutral" && b != null) {
        if (biasRunVal === b) { /* continue */ }
        else { flushBiasRun(gi - 1); biasRunStart = gi; biasRunVal = b; }
      } else { flushBiasRun(gi - 1); }
    }
    flushBiasRun(lastVis);

    // MVC main line (thick, glowing)
    let prevMvc = null;
    const bwMVC = Math.max(spacing * 0.50, 1.5);
    for (let gi = warmE; gi <= lastVis; gi++) {
      const mv = eng.mvc[gi];
      if (mv == null) { prevMvc = null; continue; }
      if (prevMvc != null && gi === prevMvc.gi + 1) {
        const col = mv >= 50 ? "rgba(34,211,238,0.95)" : "rgba(251,146,60,0.95)";
        // glow layer
        ctx.strokeStyle = mv >= 50 ? "rgba(34,211,238,0.25)" : "rgba(251,146,60,0.25)";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(ix(prevMvc.gi), mvcToY(prevMvc.v));
        ctx.lineTo(ix(gi), mvcToY(mv));
        ctx.stroke();
        // main line
        ctx.strokeStyle = col;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(ix(prevMvc.gi), mvcToY(prevMvc.v));
        ctx.lineTo(ix(gi), mvcToY(mv));
        ctx.stroke();
      }
      prevMvc = { gi, v: mv };
    }

    // MVC signal line (thinner, dashed)
    let prevSig = null;
    for (let gi = warmE; gi <= lastVis; gi++) {
      const sv = eng.mvcSig[gi];
      if (sv == null) { prevSig = null; continue; }
      if (prevSig != null && gi === prevSig.gi + 1) {
        ctx.strokeStyle = "rgba(250,204,21,0.65)";
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 2]);
        ctx.beginPath();
        ctx.moveTo(ix(prevSig.gi), mvcToY(prevSig.v));
        ctx.lineTo(ix(gi), mvcToY(sv));
        ctx.stroke();
        ctx.setLineDash([]);
      }
      prevSig = { gi, v: sv };
    }

    // MVC histogram bars (main vs signal)
    for (let gi = warmE; gi <= lastVis; gi++) {
      const h = eng.mvcHist[gi];
      if (h == null) continue;
      const hPx = Math.abs(h) / 50 * (mvcH / 4);
      const col = h >= 0 ? "rgba(34,197,94,0.35)" : "rgba(239,68,68,0.35)";
      ctx.fillStyle = col;
      const x0 = ix(gi) - bwMVC / 2;
      ctx.fillRect(x0, h >= 0 ? mvcToY(50) - hPx : mvcToY(50), bwMVC, Math.max(1, hPx));
    }

    // MVC signal arrows — LARGE, highly visible triangles
    for (let gi = warmE; gi <= lastVis; gi++) {
      const sig = eng.mvcSignal[gi];
      if (!sig) continue;
      const cd = c.allData[gi];
      if (!cd) continue;
      const x = ix(gi);
      const isUp = sig > 0;
      const arrowCol = isUp ? "#22C55E" : "#EF4444";
      const arrowY = isUp ? mvcToY(92) : mvcToY(8);
      const r = Math.max(7, spacing * 0.45);

      // glow
      ctx.save();
      ctx.shadowColor = isUp ? "rgba(34,197,94,0.8)" : "rgba(239,68,68,0.8)";
      ctx.shadowBlur = 10;
      ctx.fillStyle = arrowCol;
      ctx.beginPath();
      if (isUp) {
        ctx.moveTo(x, arrowY - r);
        ctx.lineTo(x - r * 0.9, arrowY + r * 0.6);
        ctx.lineTo(x + r * 0.9, arrowY + r * 0.6);
      } else {
        ctx.moveTo(x, arrowY + r);
        ctx.lineTo(x - r * 0.9, arrowY - r * 0.6);
        ctx.lineTo(x + r * 0.9, arrowY - r * 0.6);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // label chip
      const label = isUp ? "MVC ▲" : "MVC ▼";
      ctx.font = "bold 8px monospace";
      const lw = ctx.measureText(label).width;
      const ly = isUp ? arrowY - r - 5 : arrowY + r + 11;
      ctx.fillStyle = "rgba(10,14,23,0.90)";
      ctx.fillRect(x - lw / 2 - 4, ly - 9, lw + 8, 13);
      ctx.strokeStyle = arrowCol;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x - lw / 2 - 4, ly - 9, lw + 8, 13);
      ctx.fillStyle = arrowCol;
      ctx.textAlign = "center";
      ctx.fillText(label, x, ly + 1);
    }

    // MVC divider label
    ctx.font = "bold 7px monospace";
    ctx.textAlign = "left";
    ctx.fillStyle = "rgba(34,211,238,0.85)";
    ctx.fillText("MOMENTUM VORTEX", pad + 6, mvcTop + 10);
    // MVC live value
    const liMvc = eng.mvc[lastVis];
    const liMvcSig = eng.mvcSig[lastVis];
    if (liMvc != null) {
      ctx.font = "bold 8px monospace";
      ctx.textAlign = "right";
      const mvcCol = liMvc >= 50 ? "rgba(34,211,238,0.95)" : "rgba(251,146,60,0.95)";
      ctx.fillStyle = mvcCol;
      ctx.fillText(liMvc.toFixed(1) + (liMvcSig != null ? " (" + (liMvc - liMvcSig >= 0 ? "+" : "") + (liMvc - liMvcSig).toFixed(1) + ")" : ""),
        canvas.width - pad - 6, mvcTop + 10);
    }

    // ── TREND GAP HISTOGRAM (bottom sub-pane) ──
    const gapToY = (val) => gapMid - (val / 3) * (gapH / 2);

    // zero line
    ctx.strokeStyle = "rgba(148,163,184,0.22)";
    ctx.beginPath();
    ctx.moveTo(pad, gapMid);
    ctx.lineTo(canvas.width - pad, gapMid);
    ctx.stroke();

    // gap labels
    ctx.font = "5px monospace";
    ctx.fillStyle = "rgba(148,163,184,0.35)";
    ctx.textAlign = "left";
    ctx.fillText("GAP", pad + 4, gapTop + 8);

    let prevG = null;
    const bwE = Math.max(spacing * 0.55, 1.5);
    for (let gi = warmE; gi <= lastVis; gi++) {
      const st = eng.state[gi], gA = eng.gapAtr[gi], sc2 = eng.score[gi];
      if (!st || gA == null || sc2 == null) { prevG = null; continue; }
      const x0 = ix(gi) - bwE / 2;

      // avoid veil columns
      if (st === "chop" || st === "spike") {
        ctx.fillStyle = st === "spike" ? "rgba(251,146,60,0.10)" : "rgba(239,68,68,0.08)";
        ctx.fillRect(x0 - 0.5, gapTop, bwE + 1, gapH);
      }

      // gap histogram bars — thicker, brighter
      const hgt = Math.max(2, Math.min(Math.abs(gA), 3) / 3 * (gapH / 2));
      const strongC = sc2 >= 55;
      // glow
      ctx.fillStyle = gA >= 0 ? "rgba(34,197,94,0.15)" : "rgba(239,68,68,0.15)";
      ctx.fillRect(x0 - 1, gA >= 0 ? gapMid - hgt - 2 : gapMid, bwE + 2, hgt + 4);
      // main bar
      ctx.fillStyle =
        st === "chop" ? "rgba(100,116,139,0.5)" :
        st === "spike" ? "rgba(251,146,60,0.65)" :
        gA >= 0 ? (strongC ? "rgba(34,197,94,0.95)" : "rgba(134,239,172,0.5)")
                : (strongC ? "rgba(239,68,68,0.95)" : "rgba(252,165,165,0.5)");
      ctx.fillRect(x0, gA >= 0 ? gapMid - hgt : gapMid, bwE, hgt);

      // conviction line segment
      if (prevG != null && gi === prevG.gi + 1) {
        ctx.strokeStyle = "rgba(226,232,240,0.7)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(ix(prevG.gi), gapMid - (prevG.sc / 100) * (gapH / 3));
        ctx.lineTo(ix(gi), gapMid - (sc2 / 100) * (gapH / 3));
        ctx.stroke();
      }
      prevG = { gi, sc: sc2 };
    }

    // confirmed flip markers — LARGER triangles
    for (let gi = warmE; gi <= lastVis; gi++) {
      if (!eng.flip[gi]) continue;
      const up = eng.flip[gi] > 0;
      const yF2 = up ? gapBot - 3 : gapTop + 3;
      ctx.save();
      ctx.shadowColor = up ? "rgba(34,197,94,0.7)" : "rgba(239,68,68,0.7)";
      ctx.shadowBlur = 8;
      ctx.fillStyle = up ? "#22C55E" : "#EF4444";
      ctx.beginPath();
      const r3 = Math.max(5, spacing * 0.3);
      if (up) { ctx.moveTo(ix(gi), yF2 - r3); ctx.lineTo(ix(gi) - r3, yF2 + r3); ctx.lineTo(ix(gi) + r3, yF2 + r3); }
      else { ctx.moveTo(ix(gi), yF2 + r3); ctx.lineTo(ix(gi) - r3, yF2 - r3); ctx.lineTo(ix(gi) + r3, yF2 - r3); }
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }

    // ── MACD sub-pane (bottom) when user has MACD indicator active ──
    if (hasMacd && macdH > 20) {
      const closes = c.allData.map(d => d.close);
      const macdParams = window._chartIndicators instanceof Map ? window._chartIndicators.get("macd") : null;
      const macdFast = macdParams?.params?.fast || 12;
      const macdSlow = macdParams?.params?.slow || 26;
      const macdSig = macdParams?.params?.signal || 9;
      const mRes = this._macd(closes, macdFast, macdSlow, macdSig);

      // background
      ctx.fillStyle = "rgba(13,18,32,0.85)";
      ctx.fillRect(pad, macdTop, canvas.width - pad * 2, macdH);
      ctx.strokeStyle = "#1E293B";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad, macdTop);
      ctx.lineTo(canvas.width - pad, macdTop);
      ctx.stroke();

      // MACD label
      ctx.font = "bold 7px monospace";
      ctx.textAlign = "left";
      ctx.fillStyle = "rgba(148,163,184,0.8)";
      ctx.fillText("MACD " + macdFast + "/" + macdSlow + "/" + macdSig, pad + 6, macdTop + 10);

      // scale
      const macdVals = [];
      for (let gi = startIdx; gi <= lastVis; gi++) {
        if (mRes.macd[gi] != null) macdVals.push(mRes.macd[gi]);
        if (mRes.signal[gi] != null) macdVals.push(mRes.signal[gi]);
        if (mRes.histogram[gi] != null) macdVals.push(mRes.histogram[gi]);
      }
      if (!macdVals.length) { ctx.restore(); return; }
      const mLo = Math.min(...macdVals), mHi = Math.max(...macdVals);
      const mRange = mHi - mLo || 1;
      const mPad = mRange * 0.08;
      const mLoP = mLo - mPad, mHiP = mHi + mPad, mRangeP = mHiP - mLoP || 1;
      const macdToY = (v) => macdBot - ((v - mLoP) / mRangeP) * macdH;
      const y0macd = macdToY(0);

      // zero line
      ctx.strokeStyle = "rgba(148,163,184,0.25)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.moveTo(pad, y0macd);
      ctx.lineTo(canvas.width - pad, y0macd);
      ctx.stroke();
      ctx.setLineDash([]);

      // histogram bars
      const barW = Math.max(spacing * 0.55, 1);
      for (let gi = startIdx; gi <= lastVis; gi++) {
        const hv = mRes.histogram[gi];
        if (hv == null) continue;
        const x = ix(gi) - barW / 2;
        const yv = macdToY(hv);
        const bull = hv >= 0;
        const prev = gi > 0 ? mRes.histogram[gi - 1] : null;
        const growing = prev == null || (bull ? hv >= prev : hv <= prev);
        ctx.fillStyle = bull
          ? (growing ? "rgba(34,197,94,0.85)" : "rgba(34,197,94,0.35)")
          : (growing ? "rgba(239,68,68,0.85)" : "rgba(239,68,68,0.35)");
        ctx.fillRect(x, Math.min(y0macd, yv), barW, Math.abs(y0macd - yv) || 1);
      }

      // MACD line
      let prevM = null;
      for (let gi = startIdx; gi <= lastVis; gi++) {
        const mv = mRes.macd[gi];
        if (mv == null) { prevM = null; continue; }
        if (prevM != null && gi === prevM.gi + 1) {
          ctx.strokeStyle = macdParams?.color || "#00e5ff";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(ix(prevM.gi), macdToY(prevM.v));
          ctx.lineTo(ix(gi), macdToY(mv));
          ctx.stroke();
        }
        prevM = { gi, v: mv };
      }

      // signal line
      let prevS = null;
      for (let gi = startIdx; gi <= lastVis; gi++) {
        const sv = mRes.signal[gi];
        if (sv == null) { prevS = null; continue; }
        if (prevS != null && gi === prevS.gi + 1) {
          ctx.strokeStyle = "rgba(255,152,0,0.85)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(ix(prevS.gi), macdToY(prevS.v));
          ctx.lineTo(ix(gi), macdToY(sv));
          ctx.stroke();
        }
        prevS = { gi, v: sv };
      }

      // separator line above MACD
      ctx.strokeStyle = "#1E293B";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad, macdTop);
      ctx.lineTo(canvas.width - pad, macdTop);
      ctx.stroke();
    }

    // ── Title bar and verdict ──
    // separator line
    ctx.strokeStyle = "#1E293B";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad, mvcBot + 1);
    ctx.lineTo(canvas.width - pad, mvcBot + 1);
    ctx.stroke();

    // title + live engine verdict
    ctx.font = "bold 7px monospace";
    ctx.textAlign = "left";
    ctx.fillStyle = "rgba(148,163,184,0.9)";
    ctx.fillText("TREND ENGINE · gap(ATR) × ADX × efficiency × age",
      pad + 6, oscY + 11);
    const liE = lastVis;
    const stL = eng.state[liE], scL = eng.score[liE], gaL = eng.gapAtr[liE];
    if (stL != null) {
      ctx.font = "bold 8px monospace";
      ctx.textAlign = "right";
      const verdict =
        stL === "up" ? "▲ UP · TRADEABLE " + scL + "%" :
        stL === "down" ? "▼ DOWN · TRADEABLE " + scL + "%" :
        stL === "spike" ? "⛔ AVOID · VOLATILITY SPIKE" :
        "⛔ AVOID · CHOP " + scL + "%";
      ctx.fillStyle =
        stL === "up" ? "rgba(34,197,94,0.95)" :
        stL === "down" ? "rgba(239,68,68,0.95)" :
        stL === "spike" ? "rgba(251,146,60,0.95)" :
        "rgba(248,113,113,0.95)";
      ctx.fillText(verdict, canvas.width - pad - 6, oscY + 11);
      if (gaL != null && (stL === "up" || stL === "down")) {
        ctx.font = "7px monospace";
        ctx.fillStyle = "rgba(148,163,184,0.75)";
        ctx.fillText(Math.abs(gaL).toFixed(2) + " ATR · " +
          (c.gapStreak ? c.gapStreak[liE] : 0) + " bars old",
          canvas.width - pad - 6, oscY + 20);
      }
    }
    ctx.restore();
  },
})
