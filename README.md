# BotArena — deterministic sealed-bid duel arena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/3152113580-bit/botarena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/3152113580-bit/botarena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

Two autonomous bots sealed-bid for 30 delivery orders. The same order
sequence is played twice with seats swapped. Everything is deterministic:
same seed + same two bots = byte-identical match log, proven by the log hash
shown in the Arena and Replay views.

Built for the make.fun bounty **"Build BotArena: a replayable duel arena for
autonomous bots"**.

## Open it

Open `game/index.html` in desktop Chrome. No server, no build step, no
network requests, no external fonts or scripts — the whole arena is four
static files (`index.html`, `style.css`, `engine.js`, `bots.js`, `app.js`).

## Rules (implemented exactly, `game/engine.js`)

- 30 orders per leg, generated deterministically from the seed. Each order
  needs **1–5 capacity units** and has a price cap of **8–28¢**.
- Each bot starts every leg with **24 capacity**.
- A bid must be an **integer**, strictly **above cost** (3¢ per capacity
  unit), **at most the cap**, with **enough remaining capacity** — or pass.
- **Lowest valid bid wins. Equal bids go to Seat A** (fixed seat priority,
  shown in the UI header and on the Seat A card).
- Winner spends the order's capacity and scores **bid − cost**.
- Leg 2 replays the same 30 orders with **seats swapped** and capacity
  reset to 24, so each bot holds tie priority for exactly one leg.
- Higher total score across both legs wins the match.

## Views

1. **Arena** — pick Bot A / Bot B / seed, play, pause, step back/forward or
   scrub; live bids, winner, remaining capacity and score per order. Seed
   and log hash are shown large at the top.
2. **Replay** — recompute the match from the seed and step through it; every
   order lists why it was won (lowest valid bid / Seat A tie priority / only
   valid bid / no valid bid), capacities and running score.
3. **Leaderboard** — round robin over all reference bots, both seatings, on
   a configurable seed set. Wins/draws/losses, league points (win 3, draw
   1), average score, plus every match with its log hash.
4. **Version comparison** — Version X vs Version Y against the same 3
   opponents (Sprint, Marge, Zufall-fix) on the same seeds; lists every
   order whose outcome changed between the versions.
5. **Developer** — bot interface documentation and full match-log JSON
   export / import with hash verification.

## Reference bots (`game/bots.js`)

| Bot | Strategy |
|---|---|
| Sprint | Always bids cost + 1 — grabs volume, earns 1¢, burns capacity. |
| Marge | Bids the cap, only when margin ≥ 6¢ — keeps margin, risks losing. |
| Taktik v1 | Adaptive — prices a margin fraction by score gap and capacity pressure. |
| Taktik v2 | v1 + never bids cap, refuses fat (demand 5) thin-margin orders. |
| Zufall-fix | Seeded pseudo-random price inside the margin, sometimes passes. |
| Sparsam | Selective — small orders (demand ≤ 3) with fat margin (≥ 8¢), mid price. |

## Bot interface

A bot is a plain JavaScript function: receive the visible state, return an
integer bid in cents or `'pass'`. Bids are sealed — both bots decide from
the same pre-order state.

```js
function myBotBid(state) {
  // state.order          { demand, capCents, costCents }
  // state.myCapacity     capacity left this leg (starts at 24)
  // state.opponentCapacity, state.myScore, state.opponentScore
  // state.leg            1 or 2 (seats swap in leg 2)
  // state.orderIndex     0..29, state.ordersRemainingAfterThis
  // state.seat           'A' or 'B' — Seat A wins ties
  // state.seed, state.myBotId, state.opponentBotId
  // state.history        every resolved order so far this match
  if (state.order.demand > state.myCapacity) return 'pass';
  if (state.order.capCents <= state.order.costCents) return 'pass';
  return state.order.costCents + 1;
}
```

Bots must be deterministic (no `Math.random`, no `Date`) or replays will
not reproduce. For pseudo-randomness, derive it from the seed like
Zufall-fix does (`BotArenaEngine.createSeededRandom`).

### Add your bot

Add one entry to `REFERENCE_BOTS` in `game/bots.js`:

```js
{ id: 'my-bot', name: 'MyBot', color: '#ff8800',
  tagline: 'One-line strategy summary.', bid: myBotBid }
```

It appears in every view (arena, replay, leaderboard, comparison) with no
other changes.

## Determinism & tests

- Order generation: xmur3 seed hash + mulberry32 PRNG (`engine.js`).
- Log hash: cyrb53 over canonical (sorted-key) JSON of the full match log.
- Tests: `node tests/engine.test.mjs` — order ranges, determinism, bid
  validity, tie rule, seat swap + capacity accounting, leaderboard points,
  version-comparison diffing, hash tamper detection.

## Hand-in

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` (Node 22, standard library only) copies `game/` and
`screenshots/` into the output directory (default `/output`) and writes
`dossier.json` there with `buildDossier` from `vendor/makefun-game.ts`,
the make.fun game library copied unchanged from the bounty kit.

Screenshots are real renders of the arena, staged via URL params
(`?view=arena&step=18`, `?view=replay&step=42`, `?view=leaderboard`,
`?view=compare`).

## License

MIT — see `LICENSE`.
