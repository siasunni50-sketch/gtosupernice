// Card & Deck system for the GTO Texas Hold'em simulator.
// Cards are represented as {rank, suit} where rank 0..12 = 2..Ace
// and suit 0..3 = spades, hearts, diamonds, clubs.
window.GTO = window.GTO || {};

(function (GTO) {
  'use strict';

  const RANK_LABELS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
  const RANK_NAMES = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'Jack', 'Queen', 'King', 'Ace'];
  const SUIT_SYMBOLS = ['\u2660', '\u2665', '\u2666', '\u2663']; // spade heart diamond club
  const SUIT_NAMES = ['Spades', 'Hearts', 'Diamonds', 'Clubs'];
  const RED_SUITS = new Set([1, 2]);

  function makeCard(rank, suit) {
    return { rank, suit, id: rank * 4 + suit };
  }

  function rankLabel(rank) { return RANK_LABELS[rank]; }
  function rankName(rank) { return RANK_NAMES[rank]; }
  function suitSymbol(suit) { return SUIT_SYMBOLS[suit]; }
  function suitName(suit) { return SUIT_NAMES[suit]; }
  function isRedSuit(suit) { return RED_SUITS.has(suit); }

  function cardLabel(card) {
    return RANK_LABELS[card.rank] + SUIT_SYMBOLS[card.suit];
  }

  // Full ordered 52-card deck.
  function fullDeck() {
    const deck = [];
    for (let r = 0; r < 13; r++) {
      for (let s = 0; s < 4; s++) {
        deck.push(makeCard(r, s));
      }
    }
    return deck;
  }

  // Fisher-Yates shuffle (mutates and returns the array).
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  }

  // Partial Fisher-Yates: randomly select k elements to the front.
  // Used by the equity simulator to draw random cards cheaply.
  function partialShuffle(arr, k) {
    const n = arr.length;
    const limit = Math.min(k, n);
    for (let i = 0; i < limit; i++) {
      const j = i + Math.floor(Math.random() * (n - i));
      const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  }

  GTO.cards = {
    RANK_LABELS, RANK_NAMES, SUIT_SYMBOLS, SUIT_NAMES,
    makeCard, rankLabel, rankName, suitSymbol, suitName, isRedSuit,
    cardLabel, fullDeck, shuffle, partialShuffle
  };
})(window.GTO);
