// Monte Carlo equity estimator.
// Estimates a hand's win probability against N random opponents by running
// many simulated completions of the board + opponent hole cards.
window.GTO = window.GTO || {};

(function (GTO) {
  'use strict';

  const { fullDeck, partialShuffle } = GTO.cards;
  const { evaluate7 } = GTO.evaluator;

  // Estimate equity of `holeCards` vs `numOpponents` random hands, given the
  // known `board`. Returns a number in [0,1]. Ties split credit evenly.
  function estimateEquity(holeCards, board, numOpponents, iterations) {
    iterations = iterations || 1000;
    if (numOpponents < 1) return 1;

    // Build the set of unknown cards (everything not in hole or board).
    const known = new Set();
    for (const c of holeCards) known.add(c.id);
    for (const c of board) known.add(c.id);
    const remaining = fullDeck().filter(c => !known.has(c.id));

    let wins = 0, ties = 0;
    const cardsNeeded = numOpponents * 2 + (5 - board.length);
    // Reusable buffers.
    const heroPool = new Array(holeCards.length + 5);

    for (let it = 0; it < iterations; it++) {
      partialShuffle(remaining, cardsNeeded);
      let idx = 0;

      // Build the completed board.
      const boardLen = board.length;
      for (let i = 0; i < holeCards.length; i++) heroPool[i] = holeCards[i];
      for (let i = 0; i < 5; i++) {
        heroPool[holeCards.length + i] = i < boardLen ? board[i] : remaining[idx++];
      }
      const heroScore = evaluate7(heroPool).score;

      let beaten = false;
      let tied = false;
      for (let o = 0; o < numOpponents; o++) {
        // Opponent hand buffer.
        const o0 = remaining[idx++];
        const o1 = remaining[idx++];
        const oppPool = [o0, o1, heroPool[holeCards.length], heroPool[holeCards.length + 1], heroPool[holeCards.length + 2], heroPool[holeCards.length + 3], heroPool[holeCards.length + 4]];
        const oppScore = evaluate7(oppPool).score;
        if (oppScore > heroScore) { beaten = true; break; }
        if (oppScore === heroScore) tied = true;
      }

      if (!beaten && !tied) wins++;
      else if (!beaten && tied) ties++;
    }

    return (wins + ties * 0.5) / iterations;
  }

  GTO.equity = { estimateEquity };
})(window.GTO);
