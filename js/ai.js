// GTO-style AI decision engine for the 7 computer opponents.
// Combines Monte Carlo equity with position-aware heuristics, pot odds,
// bluff frequency, and randomized sizing to produce human-like, tough play.
window.GTO = window.GTO || {};

(function (GTO) {
  'use strict';

  const { estimateEquity } = GTO.equity;

  // AI "personalities" so the table doesn't feel robotic.
  // Each adjusts aggression, tightness, and bluff tendency.
  const PERSONAS = [
    { name: 'Tactical',  aggression: 1.0, tightness: 0.45, bluff: 0.10 },
    { name: 'Shark',     aggression: 1.3, tightness: 0.30, bluff: 0.16 },
    { name: 'Wall',      aggression: 0.7, tightness: 0.65, bluff: 0.04 },
    { name: 'Gambler',   aggression: 1.5, tightness: 0.25, bluff: 0.22 },
    { name: 'Machine',   aggression: 1.1, tightness: 0.40, bluff: 0.08 },
    { name: 'Phantom',   aggression: 0.9, tightness: 0.50, bluff: 0.12 },
    { name: 'Viper',     aggression: 1.2, tightness: 0.35, bluff: 0.14 },
  ];

  // Assign personas deterministically per seat at game creation.
  function assignPersonas(players) {
    const shuffled = [...PERSONAS];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    let pi = 0;
    for (const p of players) {
      if (p.isHuman) { p.persona = null; continue; }
      p.persona = shuffled[pi % shuffled.length];
      pi++;
    }
  }

  // Position label relative to dealer and table size.
  function positionLabel(game, seat) {
    const n = game.numPlayers;
    const diff = (seat - game.dealerSeat + n) % n;
    if (diff === 0) return 'BTN';
    if (diff === 1) return 'SB';
    if (diff === 2) return 'BB';
    if (diff === 3) return 'UTG';
    // Late position thresholds depend on table size (8-handed here).
    if (diff === n - 1) return 'CO';  // cutoff
    if (diff === n - 2) return 'HJ';  // hijack
    if (diff === n - 3) return 'MP2';
    return 'MP';
  }

  // Decision thresholds scaled by position and persona.
  function thresholds(game, player) {
    const pos = positionLabel(game, player.seat);
    const persona = player.persona || PERSONAS[0];

    // Positional opening ranges (equity needed to continue).
    const posTight = {
      'BTN': 0.38, 'CO': 0.40, 'HJ': 0.43, 'MP': 0.45,
      'MP2': 0.46, 'UTG': 0.50, 'SB': 0.48, 'BB': 0.35
    };
    const base = posTight[pos] || 0.45;
    const tight = Math.max(0.2, Math.min(0.7, base * persona.tightness / 0.4));

    return {
      pos,
      raise: tight,                  // min equity to open / raise
      call: tight + 0.06,            // min equity to call a bet
      reraise: tight + 0.16,         // min equity to re-raise
      aggression: persona.aggression,
      bluff: persona.bluff,
      personaName: persona.name,
    };
  }

  // Pot odds: fraction of the total pot you must call.
  function potOdds(game, player) {
    const toCall = game.currentBet - player.bet;
    if (toCall <= 0) return 0;
    const potAfter = game.pot + toCall;
    return toCall / potAfter;
  }

  // Core decision function. Returns { action, amount }.
  // `activeOpponents` = number of non-folded opponents excluding this player.
  function decide(game, player, activeOpponents) {
    const thr = thresholds(game, player);
    const toCall = game.currentBet - player.bet;

    // Estimate equity with fewer iterations for AI speed.
    const iters = activeOpponents >= 5 ? 350 : activeOpponents >= 3 ? 500 : 700;
    const eq = estimateEquity(player.hole, game.community, activeOpponents, iters);

    // Bluff roll — only when we can represent strength (board-dependent).
    const bluffRoll = Math.random();
    const canBluff = game.round !== 'preflop' && bluffRoll < thr.bluff;
    const effEq = canBluff ? Math.max(eq, 0.55) : eq;

    // No bet to call: check or bet.
    if (toCall === 0) {
      if (effEq >= thr.raise) {
        // Value bet / open.
        const size = betSizing(game, player, effEq, thr, false);
        if (size <= player.stack + player.bet) {
          return { action: game.currentBet === 0 ? 'bet' : 'raise', amount: size, equity: eq };
        }
      } else if (canBluff && effEq >= 0.3) {
        const size = betSizing(game, player, 0.5, thr, true);
        if (size <= player.stack + player.bet) {
          return { action: game.currentBet === 0 ? 'bet' : 'raise', amount: size, equity: eq, bluff: true };
        }
      }
      return { action: 'check', equity: eq };
    }

    // Facing a bet: fold / call / raise based on pot odds & equity.
    const odds = potOdds(game, player);
    const callable = effEq >= odds + 0.02;       // small edge over pot odds
    const raisable = effEq >= thr.reraise;

    // If we can't profitably call and no bluff, fold.
    if (!callable && !(canBluff && effEq > 0.25)) {
      return { action: 'fold', equity: eq };
    }

    // Strong enough to raise.
    if (raisable) {
      const size = betSizing(game, player, effEq, thr, false);
      const maxTotal = player.bet + player.stack;
      if (size > game.currentBet && size <= maxTotal) {
        return { action: 'raise', amount: size, equity: eq };
      }
    }

    // Squeeze bluff occasionally.
    if (canBluff && effEq > 0.25 && Math.random() < 0.4) {
      const size = betSizing(game, player, 0.5, thr, true);
      const maxTotal = player.bet + player.stack;
      if (size > game.currentBet && size <= maxTotal) {
        return { action: 'raise', amount: size, equity: eq, bluff: true };
      }
    }

    // Default: call if we have the odds, otherwise fold.
    if (callable) {
      return { action: 'call', equity: eq };
    }
    return { action: 'fold', equity: eq };
  }

  // Determine a bet/raise size (total bet to face).
  function betSizing(game, player, equity, thr, isBluff) {
    const pot = Math.max(game.bigBlind, game.pot);
    let frac;
    if (isBluff) {
      frac = 0.5 + Math.random() * 0.3; // 50-80% pot bluffs
    } else if (game.round === 'preflop') {
      // Preflop: 2.5-4x BB opens, or 3x the current bet for raises.
      if (game.currentBet === 0) {
        frac = (2.5 + Math.random() * 1.5) * game.bigBlind / game.bigBlind;
        return Math.round(game.bigBlind * (2.5 + Math.random() * 1.5));
      }
      frac = 2.5 + Math.random();
    } else {
      // Postflop sizing scales with equity strength.
      const strength = Math.min(1, (equity - 0.4) / 0.4);
      frac = isBluff ? 0.6 : (0.5 + strength * 0.6) * thr.aggression;
      frac = Math.max(0.33, Math.min(1.2, frac));
    }

    let target = game.currentBet + Math.round(pot * frac);
    // Snap to big-blind increments for clean numbers.
    target = Math.round(target / game.bigBlind) * game.bigBlind;

    // Respect min-raise.
    const minTotal = game.currentBet + game.minRaise;
    if (target < minTotal) target = minTotal;

    // Cap at stack.
    const maxTotal = player.bet + player.stack;
    if (target > maxTotal) target = maxTotal;

    return target;
  }

  GTO.ai = { decide, thresholds, positionLabel, potOdds, assignPersonas, PERSONAS };
})(window.GTO);
