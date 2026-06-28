// UI controller: renders the table, runs the game loop, handles player input
// and AI turns. Bridges the engine modules with the DOM.
window.GTO = window.GTO || {};

(function (GTO) {
  'use strict';

  const { createGame, startHand, act, advanceTurn, advanceRound, isRoundComplete,
    resolveShowdown, onlyOneRemains, legalActions, activePlayers } = GTO.game;
  const { decide, positionLabel } = GTO.ai;
  const { estimateEquity } = GTO.equity;
  const { cardLabel, isRedSuit, rankLabel, suitSymbol } = GTO.cards;
  const { evaluate7 } = GTO.evaluator;

  const PLAYER_NAMES = ['You', 'Alex', 'Boris', 'Carla', 'Dmitri', 'Elena', 'Felix', 'Greta'];
  const AI_DELAY = 900; // ms between AI actions for readability

  let game;
  let busy = false;       // prevents overlapping game-loop steps
  let awaitingPlayer = false;
  let startMode = 'normal';   // 'normal' | 'pick'
  let pickedCards = [];       // hole cards chosen in the hand-select picker

  // ---- DOM helpers ----
  const $ = (sel) => document.querySelector(sel);
  const el = (id) => document.getElementById(id);

  function init() {
    game = createGame(PLAYER_NAMES);
    GTO.ai.assignPersonas(game.players);

    buildSeats();
    bindControls();
    showStartOverlay();

    render();
  }

  function buildSeats() {
    const table = el('table');
    for (let i = 0; i < game.numPlayers; i++) {
      const seat = document.createElement('div');
      seat.className = 'seat seat-' + i;
      seat.id = 'seat-' + i;
      seat.innerHTML = `
        <div class="hole-cards" id="hole-${i}"></div>
        <div class="seat-info">
          <div class="player-name">${game.players[i].name}</div>
          <div class="player-pos" id="pos-${i}"></div>
          <div class="player-stack" id="stack-${i}">${game.players[i].stack}</div>
          <div class="player-action" id="action-${i}"></div>
        </div>`;
      table.appendChild(seat);

      const betDisp = document.createElement('div');
      betDisp.className = 'bet-display bet-' + i;
      betDisp.id = 'bet-' + i;
      betDisp.innerHTML = '<span class="bet-chip"></span><span id="betamt-' + i + '"></span>';
      table.appendChild(betDisp);

      const btn = document.createElement('div');
      btn.className = 'dealer-button btn-' + i;
      btn.id = 'dealerbtn-' + i;
      btn.textContent = 'D';
      btn.style.display = 'none';
      table.appendChild(btn);
    }
  }

  function bindControls() {
    el('btn-fold').addEventListener('click', () => playerAction('fold'));
    el('btn-check').addEventListener('click', () => playerAction('check'));
    el('btn-call').addEventListener('click', () => playerAction('call'));
    el('btn-raise').addEventListener('click', () => {
      const amt = parseInt(el('raise-slider').value, 10);
      playerAction('raise', amt);
    });

    const slider = el('raise-slider');
    slider.addEventListener('input', () => {
      el('raise-amount').textContent = '$' + slider.value;
    });

    el('btn-min').addEventListener('click', () => setRaise(getMinRaise()));
    el('btn-pot').addEventListener('click', () => setRaise(getPotRaise()));
    el('btn-allin').addEventListener('click', () => setRaise(getMaxRaise()));

    el('btn-start').addEventListener('click', beginDeal);
    el('btn-next').addEventListener('click', () => {
      el('result-overlay').classList.add('hidden');
      beginDeal();
    });

    // Start-mode selector (normal vs hand-select).
    const modeBtns = document.querySelectorAll('.mode-btn');
    modeBtns.forEach((b) => {
      b.addEventListener('click', () => {
        modeBtns.forEach((x) => x.classList.remove('active'));
        b.classList.add('active');
        startMode = b.dataset.mode;
      });
    });

    // Hand-select picker controls.
    el('btn-picker-confirm').addEventListener('click', confirmPicker);
    el('btn-picker-clear').addEventListener('click', () => {
      pickedCards = [];
      updatePickerUI();
    });
    el('btn-picker-cancel').addEventListener('click', () => {
      el('hand-picker-overlay').classList.add('hidden');
      el('start-overlay').classList.remove('hidden');
    });
    el('btn-newgame').addEventListener('click', () => {
      el('result-overlay').classList.add('hidden');
      game = createGame(PLAYER_NAMES);
      GTO.ai.assignPersonas(game.players);
      el('log-entries').innerHTML = '';
      render();
      dealNewHand();
    });
  }

  // ---- Raise helpers ----
  function getMinRaise() {
    const p = game.players[0];
    return Math.min(game.currentBet + game.minRaise, p.bet + p.stack);
  }
  function getMaxRaise() {
    const p = game.players[0];
    return p.bet + p.stack;
  }
  function getPotRaise() {
    const p = game.players[0];
    const potBet = game.currentBet + game.pot;
    return Math.min(Math.max(potBet, getMinRaise()), getMaxRaise());
  }
  function setRaise(val) {
    const slider = el('raise-slider');
    slider.value = val;
    el('raise-amount').textContent = '$' + val;
  }

  // ---- Player action ----
  function playerAction(action, amount) {
    if (!awaitingPlayer) return;
    const p = game.players[0];
    if (p.seat !== game.currentSeat) return;

    act(game, 0, action, amount);
    awaitingPlayer = false;
    hideActionBar();
    render();
    setTimeout(() => step(), 400);
  }

  // ---- Start-mode routing ----
  function beginDeal() {
    el('start-overlay').classList.add('hidden');
    if (startMode === 'pick') {
      openPicker();
    } else {
      dealNewHand();
    }
  }

  // ---- Hand-select card picker ----
  function openPicker() {
    pickedCards = [];
    el('result-overlay').classList.add('hidden');
    buildCardGrid();
    updatePickerUI();
    el('hand-picker-overlay').classList.remove('hidden');
  }

  function buildCardGrid() {
    const grid = el('card-grid');
    grid.innerHTML = '';
    const deck = GTO.cards.fullDeck();
    for (const c of deck) {
      const cell = document.createElement('div');
      cell.className = 'picker-cell ' + (isRedSuit(c.suit) ? 'red' : 'black');
      cell.dataset.id = c.id;
      cell.innerHTML =
        '<span class="r">' + rankLabel(c.rank) + '</span>' +
        '<span class="s">' + suitSymbol(c.suit) + '</span>';
      cell.addEventListener('click', () => togglePick(c));
      grid.appendChild(cell);
    }
  }

  function togglePick(card) {
    const idx = pickedCards.findIndex((c) => c.id === card.id);
    if (idx >= 0) {
      pickedCards.splice(idx, 1);
    } else if (pickedCards.length < 2) {
      pickedCards.push(card);
    }
    updatePickerUI();
  }

  function updatePickerUI() {
    const cells = el('card-grid').children;
    for (const cell of cells) {
      const id = parseInt(cell.dataset.id, 10);
      const on = pickedCards.some((c) => c.id === id);
      cell.classList.toggle('selected', on);
      cell.classList.toggle('disabled', pickedCards.length >= 2 && !on);
    }
    const sel = el('picker-selected');
    sel.innerHTML = '';
    for (const c of pickedCards) {
      const cd = document.createElement('div');
      cd.className = 'picker-chosen ' + (isRedSuit(c.suit) ? 'red' : 'black');
      cd.innerHTML =
        '<span class="r">' + rankLabel(c.rank) + '</span>' +
        '<span class="s">' + suitSymbol(c.suit) + '</span>';
      sel.appendChild(cd);
    }
    for (let i = pickedCards.length; i < 2; i++) {
      const ph = document.createElement('div');
      ph.className = 'picker-chosen empty';
      ph.innerHTML = '<span class="r">?</span>';
      sel.appendChild(ph);
    }
    el('btn-picker-confirm').disabled = pickedCards.length !== 2;
  }

  function confirmPicker() {
    if (pickedCards.length !== 2) return;
    el('hand-picker-overlay').classList.add('hidden');
    const fixed = pickedCards.map((c) => ({ rank: c.rank, suit: c.suit, id: c.id }));
    dealNewHand(fixed);
  }

  // ---- Deal a new hand ----
  function dealNewHand(fixedHole) {
    if (busy) return;
    busy = true;

    // Check for elimination: players with 0 stack sit out.
    for (const p of game.players) {
      if (p.stack <= 0) p.sittingOut = true;
    }
    const alive = game.players.filter(p => p.stack > 0);
    if (alive.length < 2) {
      showGameOver(alive[0]);
      busy = false;
      return;
    }
    if (game.players[0].stack <= 0) {
      showGameOver(alive[0]);
      busy = false;
      return;
    }

    startHand(game, fixedHole);
    render();
    updateAnalysis();
    setTimeout(() => { busy = false; step(); }, 500);
  }

  // ---- Main game-loop step ----
  // Called after every action or round transition. Figures out what happens next.
  function step() {
    if (game.handOver) return;

    // Only one player left -> award pot.
    if (onlyOneRemains(game)) {
      // Deal remaining community cards for visual completeness, then resolve.
      resolveShowdown(game);
      render();
      showResult();
      return;
    }

    // Is the betting round complete?
    if (isRoundComplete(game)) {
      const remaining = activePlayers(game).filter(p => !p.allIn);
      const allIn = remaining.length <= 1 && activePlayers(game).length > 1;

      // Move to next street.
      const result = advanceRound(game);
      render();

      if (result === 'showdown' || allIn) {
        // Run it out: if everyone is all-in or we've reached showdown, resolve.
        if (allIn && game.round !== 'showdown') {
          runItOut();
          return;
        }
        resolveShowdown(game);
        render();
        showResult();
        return;
      }

      // If post-flop and only one player can act (others all-in), still deal
      // and resolve at showdown.
      if (activePlayers(game).length === 1) {
        resolveShowdown(game);
        render();
        showResult();
        return;
      }

      setTimeout(() => step(), 500);
      return;
    }

    // Advance to next player.
    const next = advanceTurn(game);
    if (next === -1) {
      // Round complete (safety).
      setTimeout(() => step(), 100);
      return;
    }

    game.currentSeat = next;
    render();

    const p = game.players[next];
    if (p.isHuman) {
      promptPlayer();
    } else {
      setTimeout(() => aiTurn(next), AI_DELAY);
    }
  }

  // ---- AI takes a turn ----
  function aiTurn(seat) {
    if (game.handOver) return;
    const p = game.players[seat];
    if (p.folded || p.allIn || p.seat !== game.currentSeat) return;

    const opponents = activePlayers(game).filter(x => x.seat !== seat).length;
    const decision = decide(game, p, opponents);

    // Guard: make sure the action is legal.
    const legal = legalActions(game, seat);
    let action = decision.action;
    if (!legal.includes(action)) {
      if (legal.includes('call')) action = 'call';
      else if (legal.includes('check')) action = 'check';
      else action = 'fold';
    }

    act(game, seat, action, decision.amount);
    render();
    setTimeout(() => step(), 300);
  }

  // ---- "Run it out": deal remaining streets when all-in ----
  function runItOut() {
    const streets = ['flop', 'turn', 'river', 'showdown'];
    let idx = streets.indexOf(game.round);
    function dealNext() {
      if (idx >= streets.length - 1) {
        resolveShowdown(game);
        render();
        showResult();
        return;
      }
      idx++;
      // Manually deal community for remaining streets.
      if (streets[idx] === 'flop' && game.community.length === 0) {
        game.deck.pop();
        game.community.push(game.deck.pop(), game.deck.pop(), game.deck.pop());
        game.round = 'flop';
      } else if (streets[idx] === 'turn' && game.community.length === 3) {
        game.deck.pop();
        game.community.push(game.deck.pop());
        game.round = 'turn';
      } else if (streets[idx] === 'river' && game.community.length === 4) {
        game.deck.pop();
        game.community.push(game.deck.pop());
        game.round = 'river';
      }
      render();
      setTimeout(dealNext, 700);
    }
    setTimeout(dealNext, 500);
  }

  // ---- Prompt the human player ----
  function promptPlayer() {
    const p = game.players[0];
    if (p.folded || p.allIn || game.handOver) {
      hideActionBar();
      return;
    }
    if (p.seat !== game.currentSeat) {
      hideActionBar();
      return;
    }
    awaitingPlayer = true;
    showActionBar();
    updateAnalysis();
  }

  function showActionBar() {
    el('action-bar').classList.remove('hidden');
    const p = game.players[0];
    const legal = legalActions(game, 0);
    const toCall = game.currentBet - p.bet;

    el('btn-fold').disabled = !legal.includes('fold');
    el('btn-check').disabled = !legal.includes('check');
    el('btn-check').textContent = 'Check';
    el('btn-call').disabled = !legal.includes('call');
    el('btn-call').textContent = toCall > 0 ? 'Call $' + Math.min(toCall, p.stack) : 'Call';

    const canRaise = legal.includes('raise') || legal.includes('bet');
    el('btn-raise').disabled = !canRaise;
    el('btn-raise').textContent = game.currentBet === 0 ? 'Bet' : 'Raise';

    if (canRaise) {
      const slider = el('raise-slider');
      slider.min = getMinRaise();
      slider.max = getMaxRaise();
      slider.step = game.bigBlind;
      setRaise(getMinRaise());
    }
    el('raise-controls').style.visibility = canRaise ? 'visible' : 'hidden';
  }

  function hideActionBar() {
    el('action-bar').classList.add('hidden');
  }

  // ---- Equity / analysis panel ----
  let lastEquity = 0;
  function updateAnalysis() {
    const p = game.players[0];
    if (!p.hole || p.hole.length < 2) return;

    const opponents = Math.max(1, activePlayers(game).filter(x => x.seat !== 0).length);
    // Higher iterations for the human's panel (more accurate).
    const eq = estimateEquity(p.hole, game.community, opponents, 2000);
    lastEquity = eq;

    el('equity-bar-fill').style.width = Math.round(eq * 100) + '%';
    el('equity-bar-fill').textContent = Math.round(eq * 100) + '%';
    el('equity-val').textContent = Math.round(eq * 100) + '%';

    // Pot odds.
    const toCall = game.currentBet - p.bet;
    if (toCall > 0) {
      const potAfter = game.pot + toCall;
      const odds = (toCall / potAfter) * 100;
      el('pot-odds-val').textContent = Math.round(odds) + '%';
      el('pot-odds-need').textContent = '$' + toCall;
    } else {
      el('pot-odds-val').textContent = '-';
      el('pot-odds-need').textContent = '$0';
    }

    // Hand description.
    let handDesc = 'High Card';
    if (game.community.length > 0) {
      const res = evaluate7(p.hole.concat(game.community));
      handDesc = res.name;
    } else {
      handDesc = describeHoleCards(p.hole);
    }
    el('hand-strength').textContent = handDesc;

    // GTO advice.
    const advice = generateAdvice(eq, toCall, game);
    el('advice-text').textContent = advice;
  }

  function describeHoleCards(hole) {
    const r0 = rankLabel(hole[0].rank);
    const r1 = rankLabel(hole[1].rank);
    if (hole[0].rank === hole[1].rank) return 'Pocket ' + r0 + "'s";
    const suited = hole[0].suit === hole[1].suit ? ' Suited' : ' Offsuit';
    return r0 + r1 + suited;
  }

  function generateAdvice(eq, toCall, g) {
    if (toCall === 0) {
      if (eq > 0.62) return 'Strong hand. Consider betting for value.';
      if (eq > 0.48) return 'Decent equity. A small bet or check is fine.';
      if (eq > 0.35) return 'Marginal. Check and see a free card.';
      return 'Weak hand. Check and fold to aggression.';
    }
    const potAfter = g.pot + toCall;
    const odds = toCall / potAfter;
    if (eq > 0.70) return 'Dominant. Raise for value.';
    if (eq > odds + 0.12) return 'Profitable call. You have the odds.';
    if (eq > odds) return 'Borderline call. Equity barely justifies it.';
    if (eq > 0.30) return 'Behind. Folding is correct unless bluffing.';
    return 'Weak. Fold and save your chips.';
  }

  // ---- Rendering ----
  function render() {
    if (!game) return;
    renderPlayers();
    renderCommunity();
    renderPot();
    renderDealerButton();
    renderLog();
  }

  function renderPlayers() {
    for (let i = 0; i < game.numPlayers; i++) {
      const p = game.players[i];
      const seat = el('seat-' + i);
      if (!seat) continue;

      seat.classList.toggle('folded', p.folded);
      seat.classList.toggle('active', i === game.currentSeat && !game.handOver);
      seat.classList.toggle('winner', game.winners.some(w => w.seat === i));

      // Stack.
      el('stack-' + i).textContent = '$' + p.stack;
      if (p.stack <= 0) el('stack-' + i).textContent = 'BUST';

      // Position.
      const pos = positionLabel(game, i);
      el('pos-' + i).textContent = pos + (p.persona ? ' - ' + p.persona.name : '');

      // Action.
      const actEl = el('action-' + i);
      if (p.lastAction) {
        actEl.textContent = p.lastAction;
      } else if (p.allIn) {
        actEl.textContent = 'All-in';
      } else if (p.folded) {
        actEl.textContent = 'Folded';
      } else {
        actEl.textContent = '';
      }

      // Hole cards.
      const holeEl = el('hole-' + i);
      holeEl.innerHTML = '';
      if (p.hole.length > 0) {
        const showFace = i === 0 || game.round === 'showdown' || (game.handOver && game.winners.some(w => w.seat === i));
        for (const c of p.hole) {
          const card = document.createElement('div');
          if (showFace) {
            card.className = 'card small ' + (isRedSuit(c.suit) ? 'red' : 'black');
            card.innerHTML = `<div class="rank">${rankLabel(c.rank)}</div><div class="suit">${suitSymbol(c.suit)}</div>`;
          } else {
            card.className = 'card small back';
          }
          holeEl.appendChild(card);
        }
      }

      // Bet display.
      const betEl = el('bet-' + i);
      const betAmtEl = el('betamt-' + i);
      if (p.bet > 0) {
        betAmtEl.textContent = '$' + p.bet;
        betEl.classList.add('visible');
      } else {
        betEl.classList.remove('visible');
      }
    }
  }

  function renderCommunity() {
    const container = el('community');
    container.innerHTML = '';
    for (const c of game.community) {
      const card = document.createElement('div');
      card.className = 'card ' + (isRedSuit(c.suit) ? 'red' : 'black');
      card.innerHTML = `<div class="rank">${rankLabel(c.rank)}</div><div class="suit">${suitSymbol(c.suit)}</div>`;
      container.appendChild(card);
    }
    // Round label.
    const labels = { preflop: 'Pre-Flop', flop: 'Flop', turn: 'Turn', river: 'River', showdown: 'Showdown', waiting: '' };
    el('round-label').textContent = labels[game.round] || '';
  }

  function renderPot() {
    if (game.pot > 0) {
      el('pot-amount').textContent = '$' + game.pot;
      el('pot-display').style.visibility = 'visible';
    } else {
      el('pot-display').style.visibility = 'hidden';
    }
  }

  function renderDealerButton() {
    for (let i = 0; i < game.numPlayers; i++) {
      const btn = el('dealerbtn-' + i);
      if (btn) btn.style.display = i === game.dealerSeat ? 'flex' : 'none';
    }
  }

  function renderLog() {
    const container = el('log-entries');
    const entries = game.log.slice(-30);
    container.innerHTML = '';
    for (const msg of entries) {
      const div = document.createElement('div');
      if (msg.startsWith('---')) div.className = 'highlight';
      if (msg.includes('wins')) div.className = 'win';
      div.textContent = msg;
      container.appendChild(div);
    }
    container.scrollTop = container.scrollHeight;
  }

  // ---- Overlays ----
  function showStartOverlay() {
    el('start-overlay').classList.remove('hidden');
  }

  function showResult() {
    // Populate result overlay.
    const results = el('result-list');
    results.innerHTML = '';
    for (const p of game.players) {
      const won = game.winners.filter(w => w.seat === p.seat).reduce((s, w) => s + w.amount, 0);
      const row = document.createElement('div');
      row.className = 'row' + (won > 0 ? ' winner' : '');
      let handInfo = '';
      const w = game.winners.find(w => w.seat === p.seat);
      if (w && w.hand && w.hand !== 'uncontested') handInfo = ' (' + w.hand + ')';
      if (w && w.hand === 'uncontested') handInfo = ' (uncontested)';
      row.innerHTML = `<span>${p.name}${handInfo}</span><span>$${p.stack}</span>`;
      results.appendChild(row);
    }
    el('result-overlay').classList.remove('hidden');
  }

  function showGameOver(winner) {
    const ov = el('result-overlay');
    el('result-title').textContent = winner ? winner.name + ' Wins!' : 'Game Over';
    el('result-subtitle').textContent = 'The last player standing takes everything.';
    el('result-list').innerHTML = '';
    el('btn-next').style.display = 'none';
    el('result-overlay').classList.remove('hidden');
  }

  // Expose for HTML onload.
  GTO.ui = { init };
})(window.GTO);
