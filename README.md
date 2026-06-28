<p align="center">
  <img src="https://img.shields.io/badge/stack-vanilla_js-f7df1e?style=for-the-badge&logo=javascript&logoColor=black" alt="Vanilla JS">
  <img src="https://img.shields.io/badge/engine-Monte_Carlo_Equity-8b5cf6?style=for-the-badge" alt="Monte Carlo Engine">
  <img src="https://img.shields.io/badge/AI-7_personalities-06b6d4?style=for-the-badge" alt="7 AI Personalities">
  <img src="https://img.shields.io/badge/license-MIT-green?style=for-the-badge" alt="MIT License">
</p>

<h1 align="center">♠️ GTO Texas Hold'em ♥️</h1>

<p align="center">
  <strong>Eight-handed cash-table poker simulator with a full GTO-inspired AI engine,<br>real-time equity analysis, and seven distinct opponent personalities.</strong>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/siasunni50-sketch/gtosupernice/main/screenshot.png" alt="GTO Table Screenshot" width="720" onerror="this.style.display='none'">
</p>

---

## 🎯 Overview

**GTO Hold'em** is a single-page Texas Hold'em poker application that puts **you** at an eight-seat cash table against seven AI opponents — each with a unique playing style. A live side panel shows your real-time hand equity, pot odds, current hand strength, and optimal-play (GTO) advice on every decision.

Zero dependencies. No frameworks. No build step. Just open `index.html` and play.

---

## 🧠 AI Engine

Each AI opponent makes decisions through a **four-layer decision stack**:

| Layer | Description |
|-------|-------------|
| **Monte Carlo Equity** | Randomly completes the board + opponent hole cards hundreds of times to estimate true win probability |
| **Pot-Odds Comparison** | Compares estimated equity against the pot odds to determine if calling is profitable |
| **Position-Aware Thresholds** | Adjusts opening ranges based on seat position (BTN, CO, HJ, UTG, etc.) |
| **Persona Modifier** | Scales aggression, tightness, and bluff frequency per personality |

### The Seven Opponents

| AI | Aggression | Style |
|----|:----------:|-------|
| 🦈 **Shark** | 1.3 | Loose-aggressive — wide opening range, frequent pressure |
| 🐍 **Viper** | 1.2 | Balanced-aggressive — disciplined but relentless |
| 🤖 **Machine** | 1.1 | Methodical — mathematically precise, low bluff frequency |
| 🎯 **Tactical** | 1.0 | Baseline GTO — balanced in all dimensions |
| 👻 **Phantom** | 0.9 | Unpredictable — moderate tightness with occasional traps |
| 🧱 **Wall** | 0.7 | Nit — plays only premium hands, almost never bluffs |
| 🎲 **Gambler** | 1.5 | Maniac — ultra-wide range, high bluff rate, high variance |

Personalities are **shuffled and assigned randomly** each game, so opponents feel fresh every session.

---

## ⚡ Fast 7-Card Evaluator

The hand evaluator uses **bitmask-based category detection** to score any 7-card combination in a single pass:

- Ranks are encoded as 13-bit masks; suits as 4 × 13-bit masks
- A 64K-entry precomputed popcount lookup table enables instant flush detection
- Straight detection scans rank masks with a rolling 5-bit window (including the A-2-3-4-5 wheel)
- Final score = `category × 16⁵ + Σ(kicker × 16⁴⁻ⁱ)` — comparable across all hand types with a single integer comparison

Benchmarks at **~10,000 evaluations per millisecond** in the browser.

---

## 📊 Real-Time Analysis Panel

While you play, the side panel updates live:

```
┌─────────────────────────┐
│  Hand Equity     █████░░ 68%
│  Pot Odds        42%     │
│  To Call         $80     │
│  Hand Strength   Two Pair│
│                          │
│  GTO Advice              │
│  "Profitable call.       │
│   You have the odds."    │
└─────────────────────────┘
```

- **Equity bar** — Monte Carlo estimate with 2,000 iterations for the human player
- **Pot odds** — Exact odds calculation based on the current bet and pot size
- **Hand strength** — Instant evaluation of your best 5-card hand from hole + community
- **GTO Advice** — Contextual guidance: value bet, check/call, or fold based on equity-vs-odds margin

---

## 🎮 Game Features

### Core Mechanics
- **8-handed cash game** — $1,000 starting stack, $10/$20 blinds
- **Full betting rounds** — Pre-flop, Flop, Turn, River, Showdown
- **Dealer button rotation** — Proper blind posting with heads-up exception
- **Side-pot resolution** — All-in scenarios correctly split pots by contribution level
- **Betting options** — Fold, Check, Call, Raise with slider, Min/Pot/All-in quick buttons

### Two Start Modes
| Mode | Description |
|------|-------------|
| **Normal Start** | Random hole cards each hand — play what you're dealt |
| **Hand-Select Start** | Pick any two cards from a full-deck grid before each deal |

### Game Loop
1. **Deal** → Hole cards to all active players
2. **Pre-flop** → Action starts left of the big blind
3. **Flop** → Three community cards, action starts left of dealer
4. **Turn** → Fourth community card
5. **River** → Fifth community card
6. **Showdown** → Best 5-card hand wins; side pots resolved

### Elimination
- Players who bust ($0 stack) sit out subsequent hands
- Last player standing wins — **Game Over** screen with final standings

---

## 🗂️ Project Structure

```
GTO/
├── index.html          # Entry point — loads all modules in dependency order
├── css/
│   └── style.css       # Full table layout, card rendering, overlays, responsive
└── js/
    ├── cards.js        # Deck system — card model, Fisher-Yates shuffle, partial shuffle
    ├── evaluator.js    # 7-card hand evaluator — bitmask category detection + score encoding
    ├── equity.js       # Monte Carlo equity estimator — random completion + multi-opponent
    ├── game.js         # Game engine — blinds, betting rounds, side pots, showdown resolution
    ├── ai.js           # AI decision engine — personas, position thresholds, pot odds, bluff logic
    └── ui.js           # UI controller — rendering, game loop, action bar, analysis panel, overlays
```

> **Load order is important.** Modules are loaded from leaf → root: `cards` → `evaluator` → `equity` → `game` → `ai` → `ui`.

---

## 🚀 Quick Start

```bash
# Clone the repository
git clone https://github.com/siasunni50-sketch/gtosupernice.git
cd gtosupernice

# Serve with any HTTP server
python -m http.server 8080
# or: npx serve . 
# or: open index.html directly in your browser
```

Then visit **http://localhost:8080/** and click **Begin**.

---

## 🛠️ Technical Highlights

- **Pure vanilla JavaScript** — no frameworks, no npm, no webpack, no TypeScript compiler
- **Module pattern** — each file exposes its API via `window.GTO.*` namespace; dependency graph is explicit
- **Partial Fisher-Yates shuffle** — the equity estimator only shuffles the cards it needs (typically 9–14 out of 52), avoiding full deck reorders and keeping Monte Carlo iterations fast
- **Score encoding** — hand strength is encoded as a single integer: `category * 0x100000 + kicker₀ * 0x10000 + kicker₁ * 0x1000 + kicker₂ * 0x100 + kicker₃ * 0x10 + kicker₄`, making all hand comparisons a single `>` operation
- **Popcount precompute** — a 64K lookup table avoids runtime bit-counting overhead during flush detection
- **Deterministic persona shuffle** — AI personalities are shuffled with a seeded Fisher-Yates, ensuring consistent distribution across games
- **Action log with highlight/winners** — scrollable log panel with color-coded entries for round transitions and pot wins

---

## 🧪 Browser Compatibility

Tested and working on all modern browsers:

| Browser | Status |
|---------|--------|
| Chrome / Edge | ✅ Full support |
| Firefox | ✅ Full support |
| Safari | ✅ Full support |

---

## 📄 License

MIT — free to use, modify, and distribute.

---

<p align="center">
  <sub>Built with ♠️♥️♦️♣️ — no frameworks, no compromises.</sub>
</p>
