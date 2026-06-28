// Poker game engine: table state, blinds, betting rounds, side pots, showdown.
// Designed to be UI-agnostic. The UI controller calls into this and renders
// snapshots of `game.state`.
window.GTO = window.GTO || {};

(function (GTO) {
  'use strict';

  const { fullDeck, shuffle } = GTO.cards;
  const { evaluate7 } = GTO.evaluator;

  // ---- Constants ----
  const RANKS = ['preflop', 'flop', 'turn', 'river', 'showdown'];
  const STARTING_STACK = 1000;
  const SMALL_BLIND = 10;
  const BIG_BLIND = 20;

  function createPlayer(seat, name, isHuman) {
    return {
      seat, name, isHuman: !!isHuman,
      stack: STARTING_STACK,
      hole: [],
      bet: 0,           // amount committed to the current round
      totalCommitted: 0,// amount committed this hand (across rounds)
      folded: false,
      allIn: false,
      hasActed: false,
      sittingOut: false,
      lastAction: null,
    };
  }

  function createGame(playerNames) {
    // playerNames: array of 8 names; index 0 is the human player.
    const players = playerNames.map((n, i) => createPlayer(i, n, i === 0));
    const game = {
      players,
      numPlayers: players.length,
      dealerSeat: 0,
      handNumber: 0,
      smallBlind: SMALL_BLIND,
      bigBlind: BIG_BLIND,
      deck: [],
      community: [],
      pot: 0,
      currentBet: 0,      // highest bet in the current round
      minRaise: BIG_BLIND,
      round: 'waiting',   // waiting|preflop|flop|turn|river|showdown
      currentSeat: -1,
      lastAggressorSeat: -1,
      sidePots: [],
      log: [],
      handOver: true,
      winners: [],
    };
    return game;
  }

  function activePlayers(g) {
    return g.players.filter(p => !p.folded && !p.sittingOut);
  }

  function playersToAct(g) {
    return g.players.filter(p => !p.folded && !p.allIn && !p.sittingOut);
  }

  function nextActiveSeat(g, fromSeat) {
    let seat = (fromSeat + 1) % g.numPlayers;
    for (let i = 0; i < g.numPlayers; i++) {
      const p = g.players[seat];
      if (!p.folded && !p.allIn && !p.sittingOut) return seat;
      seat = (seat + 1) % g.numPlayers;
    }
    return -1;
  }

  function pushLog(g, msg) {
    g.log.push(msg);
    if (g.log.length > 200) g.log.shift();
  }

  // ---- Start a new hand ----
  function startHand(g, fixedHole) {
    g.handNumber++;
    g.handOver = false;
    g.winners = [];
    g.community = [];
    g.pot = 0;
    g.currentBet = 0;
    g.minRaise = g.bigBlind;
    g.sidePots = [];
    g.lastAggressorSeat = -1;
    g.deck = shuffle(fullDeck());

    // Optional: lock seat 0's hole cards (hand-select mode). Remove them
    // from the deck so they are never dealt to opponents or the board.
    if (fixedHole && fixedHole.length === 2) {
      g.deck = g.deck.filter(function (c) {
        return c.id !== fixedHole[0].id && c.id !== fixedHole[1].id;
      });
    }

    // Reset players.
    for (const p of g.players) {
      p.hole = [];
      p.bet = 0;
      p.totalCommitted = 0;
      p.folded = p.sittingOut || p.stack <= 0;
      p.allIn = false;
      p.hasActed = false;
      p.lastAction = null;
    }

    // If fewer than 2 players can play, stop.
    if (activePlayers(g).length < 2) {
      g.handOver = true;
      g.round = 'waiting';
      return;
    }

    // Move dealer button to next eligible player.
    if (g.handNumber > 1) {
      g.dealerSeat = (g.dealerSeat + 1) % g.numPlayers;
      while (g.players[g.dealerSeat].folded || g.players[g.dealerSeat].sittingOut) {
        g.dealerSeat = (g.dealerSeat + 1) % g.numPlayers;
      }
    }

    g.round = 'preflop';

    // Post blinds. In heads-up the dealer posts the small blind.
    const numActive = activePlayers(g).length;
    let sbSeat, bbSeat;
    if (numActive === 2) {
      sbSeat = g.dealerSeat;
      bbSeat = nextActiveSeat(g, g.dealerSeat);
    } else {
      sbSeat = nextActiveSeat(g, g.dealerSeat);
      bbSeat = nextActiveSeat(g, sbSeat);
    }

    postBlind(g, sbSeat, g.smallBlind, 'small blind');
    postBlind(g, bbSeat, g.bigBlind, 'big blind');
    g.currentBet = g.bigBlind;

    // Deal 2 cards to each active player.
    for (let pass = 0; pass < 2; pass++) {
      let seat = g.dealerSeat;
      for (let i = 0; i < g.numPlayers; i++) {
        seat = (seat + 1) % g.numPlayers;
        const p = g.players[seat];
        if (!p.folded && !p.sittingOut) {
          if (fixedHole && fixedHole.length === 2 && seat === 0) {
            p.hole.push(fixedHole[pass]);
          } else {
            p.hole.push(g.deck.pop());
          }
        }
      }
    }

    pushLog(g, '--- Hand ' + g.handNumber + ' ---');
    pushLog(g, g.players[sbSeat].name + ' posts small blind ' + g.smallBlind);
    pushLog(g, g.players[bbSeat].name + ' posts big blind ' + g.bigBlind);

    // First to act preflop is after the big blind.
    g.currentSeat = nextActiveSeat(g, bbSeat);
    g.lastAggressorSeat = bbSeat;
  }

  function postBlind(g, seat, amount, label) {
    const p = g.players[seat];
    const pay = Math.min(amount, p.stack);
    p.stack -= pay;
    p.bet += pay;
    p.totalCommitted += pay;
    if (p.stack === 0) p.allIn = true;
    p.lastAction = label;
    g.pot += pay;
  }

  // ---- Player actions ----
  // action: 'fold' | 'check' | 'call' | 'bet' | 'raise'
  // For bet/raise, `amount` is the total bet to face (the new currentBet).
  function act(g, seat, action, amount) {
    const p = g.players[seat];
    if (p.folded || p.allIn) return false;

    const toCall = g.currentBet - p.bet;

    if (action === 'fold') {
      p.folded = true;
      p.lastAction = 'Fold';
      p.hasActed = true;
      pushLog(g, p.name + ' folds');
    } else if (action === 'check') {
      if (toCall > 0) return false;
      p.lastAction = 'Check';
      p.hasActed = true;
      pushLog(g, p.name + ' checks');
    } else if (action === 'call') {
      const pay = Math.min(toCall, p.stack);
      p.stack -= pay;
      p.bet += pay;
      p.totalCommitted += pay;
      g.pot += pay;
      if (p.stack === 0) p.allIn = true;
      p.lastAction = pay >= toCall ? 'Call ' + g.currentBet : 'All-in ' + p.totalCommitted;
      p.hasActed = true;
      pushLog(g, p.name + (pay >= toCall ? ' calls ' + g.currentBet : ' is all-in for ' + p.totalCommitted));
    } else if (action === 'bet' || action === 'raise') {
      // `amount` is the target total bet for this player.
      const target = Math.max(amount, g.currentBet + g.minRaise);
      const pay = Math.min(target - p.bet, p.stack);
      p.stack -= pay;
      p.bet += pay;
      p.totalCommitted += pay;
      g.pot += pay;
      const newBet = p.bet;
      const raiseSize = newBet - g.currentBet;
      if (raiseSize >= g.minRaise) g.minRaise = raiseSize;
      if (p.stack === 0) p.allIn = true;
      g.currentBet = newBet;
      p.lastAction = p.allIn ? 'All-in ' + p.totalCommitted : (g.currentBet === p.bet && raiseSize > 0 ? 'Raise to ' + newBet : 'Bet ' + newBet);
      p.hasActed = true;
      // Other players must re-act.
      for (const other of g.players) {
        if (other !== p && !other.folded && !other.allIn) other.hasActed = false;
      }
      g.lastAggressorSeat = seat;
      pushLog(g, p.name + (p.allIn ? ' is all-in for ' + p.totalCommitted : ' raises to ' + newBet));
    } else {
      return false;
    }

    return true;
  }

  // Determine if the current betting round is complete.
  function isRoundComplete(g) {
    const active = activePlayers(g);
    if (active.length <= 1) return true;
    const canAct = active.filter(p => !p.allIn);
    if (canAct.length === 0) return true;
    // All players who can act must have acted and matched the bet.
    for (const p of canAct) {
      if (!p.hasActed) return false;
      if (p.bet !== g.currentBet) return false;
    }
    return true;
  }

  // Advance to the next player who still needs to act. Returns -1 if none.
  function advanceTurn(g) {
    if (isRoundComplete(g)) return -1;
    let seat = g.currentSeat;
    for (let i = 0; i < g.numPlayers; i++) {
      seat = (seat + 1) % g.numPlayers;
      const p = g.players[seat];
      if (!p.folded && !p.allIn && !p.sittingOut && (!p.hasActed || p.bet < g.currentBet)) {
        g.currentSeat = seat;
        return seat;
      }
    }
    return -1;
  }

  // Collect bets into pot and advance the street. Returns the new round name.
  function advanceRound(g) {
    // Reset per-round bets (money already in pot).
    for (const p of g.players) {
      p.bet = 0;
      p.hasActed = false;
      if (!p.folded && !p.allIn) p.lastAction = null;
    }
    g.currentBet = 0;
    g.minRaise = g.bigBlind;

    if (g.round === 'preflop') {
      // Flop: burn + 3 cards.
      g.deck.pop();
      g.community.push(g.deck.pop(), g.deck.pop(), g.deck.pop());
      g.round = 'flop';
      pushLog(g, '--- Flop ---');
    } else if (g.round === 'flop') {
      g.deck.pop();
      g.community.push(g.deck.pop());
      g.round = 'turn';
      pushLog(g, '--- Turn ---');
    } else if (g.round === 'turn') {
      g.deck.pop();
      g.community.push(g.deck.pop());
      g.round = 'river';
      pushLog(g, '--- River ---');
    } else if (g.round === 'river') {
      g.round = 'showdown';
      return 'showdown';
    }

    // Post-flop action starts at the first active player after the dealer.
    g.currentSeat = nextActiveSeat(g, g.dealerSeat);
    g.lastAggressorSeat = g.dealerSeat;

    // If everyone is all-in or only one player can act, round still resets fine.
    return g.round;
  }

  // Check if only one player remains (instant win).
  function onlyOneRemains(g) {
    return activePlayers(g).length === 1;
  }

  // ---- Side-pot resolution at showdown ----
  function resolveShowdown(g) {
    g.round = 'showdown';
    const contenders = activePlayers(g); // non-folded

    // Build side pots based on totalCommitted.
    const committed = g.players
      .map(p => ({ seat: p.seat, amt: p.totalCommitted, folded: p.folded }))
      .filter(x => x.amt > 0)
      .sort((a, b) => a.amt - b.amt);

    const pots = [];
    let prev = 0;
    while (committed.length > 0) {
      const minLevel = committed[0].amt;
      const layer = minLevel - prev;
      if (layer > 0) {
        let potAmt = 0;
        const eligible = [];
        for (const c of committed) {
          potAmt += layer;
          if (!c.folded) {
            const pl = g.players[c.seat];
            if (!eligible.includes(pl)) eligible.push(pl);
          }
        }
        // Also include amounts from players who committed more than prev but
        // are already fully consumed at lower layers — handled by remaining loop.
        pots.push({ amount: potAmt, eligible });
      }
      // Remove fully-contributing entries; reduce the rest.
      const remaining = [];
      for (const c of committed) {
        if (c.amt > minLevel) remaining.push({ seat: c.seat, amt: c.amt, folded: c.folded });
      }
      committed.length = 0;
      for (const r of remaining) committed.push(r);
      prev = minLevel;
    }

    // Award each pot.
    g.winners = [];
    for (const pot of pots) {
      if (pot.eligible.length === 0) continue;
      if (pot.eligible.length === 1) {
        pot.eligible[0].stack += pot.amount;
        g.winners.push({ seat: pot.eligible[0].seat, amount: pot.amount, hand: 'uncontested' });
        pushLog(g, pot.eligible[0].name + ' wins ' + pot.amount + ' (uncontested)');
        continue;
      }
      // Evaluate hands.
      let bestScore = -1;
      const evals = pot.eligible.map(pl => {
        const cards = pl.hole.concat(g.community);
        const res = evaluate7(cards);
        if (res.score > bestScore) bestScore = res.score;
        return { player: pl, score: res.score, name: res.name };
      });
      const winners = evals.filter(e => e.score === bestScore);
      const share = Math.floor(pot.amount / winners.length);
      const remainder = pot.amount - share * winners.length;
      winners.forEach((w, i) => {
        const won = share + (i === 0 ? remainder : 0);
        w.player.stack += won;
        g.winners.push({ seat: w.player.seat, amount: won, hand: w.name });
        pushLog(g, w.player.name + ' wins ' + won + ' with ' + w.name);
      });
    }

    g.handOver = true;
  }

  // Quick helper: get legal actions for a seat.
  function legalActions(g, seat) {
    const p = g.players[seat];
    if (p.folded || p.allIn) return [];
    const toCall = g.currentBet - p.bet;
    const actions = [];
    actions.push('fold');
    if (toCall === 0) {
      actions.push('check');
    }
    if (toCall > 0) {
      actions.push('call');
    }
    // Can raise/bet if player has enough stack beyond the call.
    const minRaiseTotal = g.currentBet + g.minRaise;
    const maxRaiseTotal = p.bet + p.stack; // all-in
    if (maxRaiseTotal > g.currentBet) {
      if (g.currentBet === 0) {
        actions.push('bet');
      } else if (maxRaiseTotal >= minRaiseTotal) {
        actions.push('raise');
      } else {
        // Can still go all-in for less than a min-raise.
        actions.push('raise');
      }
    }
    return actions;
  }

  GTO.game = {
    RANKS, STARTING_STACK, SMALL_BLIND, BIG_BLIND,
    createGame, createPlayer, startHand,
    act, advanceTurn, advanceRound, isRoundComplete,
    resolveShowdown, onlyOneRemains, legalActions,
    activePlayers, playersToAct, nextActiveSeat, pushLog,
  };
})(window.GTO);
