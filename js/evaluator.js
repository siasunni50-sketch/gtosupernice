// Fast 7-card poker hand evaluator.
// Returns a single integer score; higher is better. Scores are directly
// comparable across any hands and encode category + kickers.
window.GTO = window.GTO || {};

(function (GTO) {
  'use strict';

  const CATEGORY = [
    'High Card', 'One Pair', 'Two Pair', 'Three of a Kind',
    'Straight', 'Flush', 'Full House', 'Four of a Kind', 'Straight Flush'
  ];

  // Precomputed popcount for 16-bit values (bit-counting helper).
  const POP = new Uint8Array(65536);
  for (let i = 0; i < 65536; i++) {
    let x = i, c = 0;
    while (x) { c += x & 1; x >>= 1; }
    POP[i] = c;
  }
  function popcount16(v) { return POP[v & 0xffff]; }

  // Find the high card of the best straight within a rank bitmask.
  // Handles the wheel (A-2-3-4-5) as a 5-high straight.
  function straightHigh(mask) {
    for (let high = 12; high >= 4; high--) {
      // need five consecutive ranks: high, high-1, high-2, high-3, high-4
      let need = (1 << high) | (1 << (high - 1)) | (1 << (high - 2)) | (1 << (high - 3)) | (1 << (high - 4));
      if ((mask & need) === need) return high;
    }
    // wheel: 5-4-3-2-A -> ranks 3,2,1,0,12
    if ((mask & 1) && (mask & 2) && (mask & 4) && (mask & 8) && (mask & (1 << 12))) {
      return 3; // 5-high straight
    }
    return -1;
  }

  // Encode category + up to 5 kickers into a single comparable score.
  function encode(category, kickers) {
    let score = category * 0x100000; // category * 16^5
    let mult = 0x10000;              // 16^4
    for (let i = 0; i < 5; i++) {
      const v = i < kickers.length ? kickers[i] : 0;
      score += v * mult;
      mult /= 16;
    }
    return score;
  }

  // Evaluate the best 5-card hand from up to 7 cards.
  // cards: array of {rank, suit}
  function evaluate7(cards) {
    let rankMask = 0;
    const suitMasks = [0, 0, 0, 0];
    const rankCount = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      const bit = 1 << c.rank;
      rankMask |= bit;
      suitMasks[c.suit] |= bit;
      rankCount[c.rank]++;
    }

    // Flush detection.
    let flushSuit = -1;
    for (let s = 0; s < 4; s++) {
      if (popcount16(suitMasks[s]) >= 5) { flushSuit = s; break; }
    }

    // Straight flush.
    if (flushSuit >= 0) {
      const sfHigh = straightHigh(suitMasks[flushSuit]);
      if (sfHigh >= 0) {
        const name = sfHigh === 12 ? 'Royal Flush' : 'Straight Flush';
        return { score: encode(8, [sfHigh]), category: 8, name };
      }
    }

    // Build groups sorted by count desc, then rank desc.
    const groups = [];
    for (let r = 12; r >= 0; r--) {
      if (rankCount[r] > 0) groups.push({ rank: r, count: rankCount[r] });
    }
    groups.sort(function (a, b) { return b.count - a.count || b.rank - a.rank; });
    const top = groups[0];
    const next = groups[1];

    // Four of a kind.
    if (top.count === 4) {
      let kicker = -1;
      for (let r = 12; r >= 0; r--) {
        if (r !== top.rank && rankCount[r] > 0) { kicker = r; break; }
      }
      return { score: encode(7, [top.rank, kicker]), category: 7, name: 'Four of a Kind' };
    }

    // Full house.
    if (top.count === 3 && next && next.count >= 2) {
      return { score: encode(6, [top.rank, next.rank]), category: 6, name: 'Full House' };
    }

    // Flush.
    if (flushSuit >= 0) {
      const fr = [];
      const sm = suitMasks[flushSuit];
      for (let r = 12; r >= 0 && fr.length < 5; r--) {
        if (sm & (1 << r)) fr.push(r);
      }
      return { score: encode(5, fr), category: 5, name: 'Flush' };
    }

    // Straight.
    const sh = straightHigh(rankMask);
    if (sh >= 0) {
      return { score: encode(4, [sh]), category: 4, name: 'Straight' };
    }

    // Three of a kind.
    if (top.count === 3) {
      const kickers = [];
      for (let r = 12; r >= 0 && kickers.length < 2; r--) {
        if (r !== top.rank && rankCount[r] > 0) kickers.push(r);
      }
      return { score: encode(3, [top.rank, kickers[0], kickers[1]]), category: 3, name: 'Three of a Kind' };
    }

    // Two pair.
    if (top.count === 2 && next && next.count === 2) {
      let kicker = -1;
      for (let r = 12; r >= 0; r--) {
        if (r !== top.rank && r !== next.rank && rankCount[r] > 0) { kicker = r; break; }
      }
      return { score: encode(2, [top.rank, next.rank, kicker]), category: 2, name: 'Two Pair' };
    }

    // One pair.
    if (top.count === 2) {
      const kickers = [];
      for (let r = 12; r >= 0 && kickers.length < 3; r--) {
        if (r !== top.rank && rankCount[r] > 0) kickers.push(r);
      }
      return { score: encode(1, [top.rank, kickers[0], kickers[1], kickers[2]]), category: 1, name: 'One Pair' };
    }

    // High card.
    const hc = [];
    for (let r = 12; r >= 0 && hc.length < 5; r--) {
      if (rankCount[r] > 0) hc.push(r);
    }
    return { score: encode(0, hc), category: 0, name: 'High Card' };
  }

  // Compare two 7-card hands, return 1 if a wins, -1 if b wins, 0 tie.
  function compare7(a, b) {
    const sa = evaluate7(a).score;
    const sb = evaluate7(b).score;
    if (sa > sb) return 1;
    if (sa < sb) return -1;
    return 0;
  }

  GTO.evaluator = { evaluate7, compare7, straightHigh, encode, CATEGORY };
})(window.GTO);
