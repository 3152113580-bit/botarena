/*
 * BotArena reference bots.
 *
 * Bot interface: bid(visibleState) -> integer bid in cents, or 'pass'.
 * visibleState is documented on the Developer page and in README.md.
 * Every reference bot is deterministic: no Math.random, no Date, no I/O.
 * Zufall-fix derives its "randomness" from a hash of seed + order + bot id,
 * so replays reproduce its bids exactly.
 */
(function (global) {
  'use strict';

  var engine = global.BotArenaEngine;

  function canAfford(state) {
    return state.order.demand <= state.myCapacity
      && state.order.capCents > state.order.costCents;
  }

  /* Sprint — low-price volume grabber: always bids cost + 1. Wins almost
   * every contested order but earns 1 cent each and burns capacity fast. */
  function sprintBid(state) {
    if (!canAfford(state)) return 'pass';
    return state.order.costCents + 1;
  }

  /* Marge — margin keeper: only plays orders with at least 6 cents of
   * headroom and bids the cap, betting the opponent passes or overbids. */
  function margeBid(state) {
    if (!canAfford(state)) return 'pass';
    if (state.order.capCents - state.order.costCents < 6) return 'pass';
    return state.order.capCents;
  }

  /* Taktik v1 — adaptive: prices a fraction of the available margin,
   * cheaper when behind on score or holding surplus capacity late,
   * dearer (or passing) when capacity is scarce. */
  function taktikBid(state) {
    if (!canAfford(state)) return 'pass';
    var margin = state.order.capCents - state.order.costCents;
    var fraction = 0.45;
    if (state.myScore < state.opponentScore) fraction -= 0.18;      // chase
    if (state.myScore > state.opponentScore + 15) fraction += 0.12; // protect lead
    var ordersLeft = state.ordersRemainingAfterThis + 1;
    var capacityPerOrder = state.myCapacity / ordersLeft;
    if (capacityPerOrder > 2.2) fraction -= 0.15;                   // surplus: spend it
    if (capacityPerOrder < 0.8) fraction += 0.25;                   // scarce: be picky
    if (capacityPerOrder < 0.5 && margin < 5) return 'pass';
    var bid = state.order.costCents + Math.max(1, Math.round(margin * fraction));
    return Math.min(bid, state.order.capCents);
  }

  /* Taktik v2 — v1 plus two fixes: never bids the cap (a cap bid only wins
   * against a pass, so cap-1 keeps the same wins for 1 cent less when the
   * opponent also bids cap... it actually wins those ties of price), and
   * refuses fat orders (demand 5) with thin margin that strand capacity. */
  function taktikV2Bid(state) {
    if (!canAfford(state)) return 'pass';
    var margin = state.order.capCents - state.order.costCents;
    if (state.order.demand >= 5 && margin < 7) return 'pass';
    var bid = taktikBid(state);
    if (bid === 'pass') return 'pass';
    if (bid >= state.order.capCents) bid = state.order.capCents - 1;
    return Math.max(bid, state.order.costCents + 1);
  }

  /* Zufall-fix — seeded pseudo-random: hash(seed, leg, order, bot) picks a
   * price inside the margin, sometimes passing. Fully replayable. */
  function zufallFixBid(state) {
    if (!canAfford(state)) return 'pass';
    var random = engine.createSeededRandom(
      'zufall-fix:' + state.seed + ':' + state.leg + ':' + state.orderIndex + ':' + state.myBotId
    )();
    if (random < 0.15) return 'pass';
    var margin = state.order.capCents - state.order.costCents;
    var bid = state.order.costCents + 1 + Math.floor(random * margin);
    return Math.min(bid, state.order.capCents);
  }

  /* Sparsam — selective saver: only small orders (demand <= 3) with fat
   * margin (>= 8), priced mid-margin. Rarely runs out of capacity. */
  function sparsamBid(state) {
    if (!canAfford(state)) return 'pass';
    var margin = state.order.capCents - state.order.costCents;
    if (state.order.demand > 3 || margin < 8) return 'pass';
    return state.order.costCents + Math.ceil(margin / 2);
  }

  var REFERENCE_BOTS = [
    {
      id: 'sprint', name: 'Sprint', color: '#ff7847',
      tagline: 'Low-price volume grabber — always bids cost + 1.',
      bid: sprintBid
    },
    {
      id: 'marge', name: 'Marge', color: '#ffd166',
      tagline: 'Margin keeper — bids the cap, only on fat orders.',
      bid: margeBid
    },
    {
      id: 'taktik', name: 'Taktik v1', color: '#4cc9f0',
      tagline: 'Adaptive — prices by score gap and capacity pressure.',
      bid: taktikBid
    },
    {
      id: 'taktik-v2', name: 'Taktik v2', color: '#4361ee',
      tagline: 'Adaptive v2 — never bids cap, refuses fat thin orders.',
      bid: taktikV2Bid
    },
    {
      id: 'zufall-fix', name: 'Zufall-fix', color: '#b388ff',
      tagline: 'Seeded pseudo-random — same seed, same bids, every replay.',
      bid: zufallFixBid
    },
    {
      id: 'sparsam', name: 'Sparsam', color: '#06d6a0',
      tagline: 'Selective saver — small orders, fat margin, mid price.',
      bid: sparsamBid
    }
  ];

  function botById(id) {
    for (var i = 0; i < REFERENCE_BOTS.length; i++) {
      if (REFERENCE_BOTS[i].id === id) return REFERENCE_BOTS[i];
    }
    return REFERENCE_BOTS[0];
  }

  var api = { REFERENCE_BOTS: REFERENCE_BOTS, botById: botById };
  global.BotArenaBots = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
