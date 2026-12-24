/*
 * BotArena engine — deterministic sealed-bid delivery auction.
 *
 * Rules implemented exactly as specified:
 *   - 30 delivery orders per leg, generated deterministically from the seed.
 *     Each order needs 1..5 capacity units and has a price cap of 8..28 cents.
 *   - Each bot starts every leg with 24 capacity units.
 *   - A bid must be an integer, strictly above cost (3 cents per capacity
 *     unit), at most the order's cap, and the bot must have enough remaining
 *     capacity. Anything else (or "pass") is not a valid bid.
 *   - The lowest valid bid wins the order. Ties go to the fixed seat
 *     priority: Seat A wins ties (shown in the UI). Leg 2 swaps the seats,
 *     so each bot holds the tie priority for exactly one leg.
 *   - The winner spends the order's capacity and scores bid - cost.
 *   - The same order sequence is played twice (leg 1 + leg 2 with seats
 *     swapped, capacities reset to 24). Higher total score wins the match.
 *
 * Determinism: no Math.random, no Date. Same seed + same two bots always
 * produce a byte-identical match log, verified by the log hash.
 */
(function (global) {
  'use strict';

  var RULES = {
    ordersPerLeg: 30,
    legsPerMatch: 2,
    startCapacity: 24,
    costPerCapacityUnit: 3,
    minDemand: 1,
    maxDemand: 5,
    minCapCents: 8,
    maxCapCents: 28,
    tiePrioritySeat: 'A'
  };

  /* ---------- deterministic hashing & PRNG ---------- */

  // xmur3-style string hash -> uint32 seed for the PRNG.
  function hashSeedString(text) {
    var h = 1779033703 ^ text.length;
    for (var i = 0; i < text.length; i++) {
      h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  }

  // mulberry32: small deterministic PRNG, same stream on every platform.
  function createSeededRandom(seedText) {
    var state = hashSeedString(String(seedText));
    return function nextRandom() {
      state = (state + 0x6d2b79f5) >>> 0;
      var t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // cyrb53 hash of a string -> short uppercase hex fingerprint for logs.
  function shortHashOfText(text) {
    var h1 = 0xdeadbeef;
    var h2 = 0x41c6ce57;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    var combined = 4294967296 * (2097151 & h2) + (h1 >>> 0);
    return combined.toString(16).toUpperCase().padStart(13, '0').slice(0, 10);
  }

  // JSON with recursively sorted keys: one canonical spelling per value.
  function canonicalJson(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
    var keys = Object.keys(value).sort();
    return '{' + keys.map(function (key) {
      return JSON.stringify(key) + ':' + canonicalJson(value[key]);
    }).join(',') + '}';
  }

  /* ---------- order generation ---------- */

  function generateOrders(seed) {
    var random = createSeededRandom('botarena-orders:' + String(seed));
    var orders = [];
    for (var i = 0; i < RULES.ordersPerLeg; i++) {
      var demand = RULES.minDemand + Math.floor(random() * (RULES.maxDemand - RULES.minDemand + 1));
      var capCents = RULES.minCapCents + Math.floor(random() * (RULES.maxCapCents - RULES.minCapCents + 1));
      orders.push({
        index: i,
        demand: demand,
        capCents: capCents,
        costCents: demand * RULES.costPerCapacityUnit
      });
    }
    return orders;
  }

  /* ---------- bid validation & resolution ---------- */

  // Normalizes whatever a bot returned: integer bid, or null for pass.
  function normalizeBid(rawBid) {
    if (rawBid === null || rawBid === undefined || rawBid === 'pass' || rawBid === 0) return null;
    return rawBid;
  }

  function validateBid(rawBid, order, remainingCapacity) {
    var bid = normalizeBid(rawBid);
    if (bid === null) return { bid: null, valid: false, reason: 'pass' };
    if (!Number.isInteger(bid)) return { bid: bid, valid: false, reason: 'not-an-integer' };
    if (bid <= order.costCents) return { bid: bid, valid: false, reason: 'not-above-cost' };
    if (bid > order.capCents) return { bid: bid, valid: false, reason: 'above-cap' };
    if (order.demand > remainingCapacity) return { bid: bid, valid: false, reason: 'insufficient-capacity' };
    return { bid: bid, valid: true, reason: 'ok' };
  }

  // Lowest valid bid wins; equal valid bids go to Seat A (fixed priority).
  function resolveOrder(seatABid, seatBBid) {
    if (seatABid.valid && seatBBid.valid) {
      if (seatABid.bid < seatBBid.bid) return { winnerSeat: 'A', reason: 'lowest-valid-bid' };
      if (seatBBid.bid < seatABid.bid) return { winnerSeat: 'B', reason: 'lowest-valid-bid' };
      return { winnerSeat: RULES.tiePrioritySeat, reason: 'tie-seat-a-priority' };
    }
    if (seatABid.valid) return { winnerSeat: 'A', reason: 'only-valid-bid' };
    if (seatBBid.valid) return { winnerSeat: 'B', reason: 'only-valid-bid' };
    return { winnerSeat: null, reason: 'no-valid-bid' };
  }

  /* ---------- match simulation ---------- */

  function visibleStateForBot(context) {
    return {
      seed: context.seed,
      leg: context.leg,
      orderIndex: context.order.index,
      ordersPerLeg: RULES.ordersPerLeg,
      ordersRemainingAfterThis: RULES.ordersPerLeg - context.order.index - 1,
      order: {
        demand: context.order.demand,
        capCents: context.order.capCents,
        costCents: context.order.costCents
      },
      seat: context.seat,
      myBotId: context.me.id,
      opponentBotId: context.opponent.id,
      myCapacity: context.myCapacity,
      opponentCapacity: context.opponentCapacity,
      myScore: context.myScore,
      opponentScore: context.opponentScore,
      startCapacity: RULES.startCapacity,
      costPerCapacityUnit: RULES.costPerCapacityUnit,
      tiePrioritySeat: RULES.tiePrioritySeat,
      history: context.history.slice()
    };
  }

  function playLeg(seed, leg, seatABot, seatBBot, orders, matchHistory, totals) {
    var capacity = { A: RULES.startCapacity, B: RULES.startCapacity };
    var legScore = { A: 0, B: 0 };
    var entries = [];

    orders.forEach(function (order) {
      var stateA = visibleStateForBot({
        seed: seed, leg: leg, order: order, seat: 'A',
        me: seatABot, opponent: seatBBot,
        myCapacity: capacity.A, opponentCapacity: capacity.B,
        myScore: totals[seatABot.id], opponentScore: totals[seatBBot.id],
        history: matchHistory
      });
      var stateB = visibleStateForBot({
        seed: seed, leg: leg, order: order, seat: 'B',
        me: seatBBot, opponent: seatABot,
        myCapacity: capacity.B, opponentCapacity: capacity.A,
        myScore: totals[seatBBot.id], opponentScore: totals[seatABot.id],
        history: matchHistory
      });

      // Sealed bids: both bots decide from the same pre-order state.
      var bidA = validateBid(seatABot.bid(stateA), order, capacity.A);
      var bidB = validateBid(seatBBot.bid(stateB), order, capacity.B);
      var outcome = resolveOrder(bidA, bidB);

      var winnerBot = outcome.winnerSeat === 'A' ? seatABot
        : outcome.winnerSeat === 'B' ? seatBBot : null;
      var winningBid = outcome.winnerSeat === 'A' ? bidA.bid
        : outcome.winnerSeat === 'B' ? bidB.bid : null;
      var profit = winnerBot ? winningBid - order.costCents : 0;

      if (outcome.winnerSeat) {
        capacity[outcome.winnerSeat] -= order.demand;
        legScore[outcome.winnerSeat] += profit;
        totals[winnerBot.id] += profit;
      }

      var entry = {
        leg: leg,
        orderIndex: order.index,
        demand: order.demand,
        capCents: order.capCents,
        costCents: order.costCents,
        seatABotId: seatABot.id,
        seatBBotId: seatBBot.id,
        seatABid: bidA.bid,
        seatBBid: bidB.bid,
        seatABidValid: bidA.valid,
        seatBBidValid: bidB.valid,
        seatABidReason: bidA.reason,
        seatBBidReason: bidB.reason,
        winnerSeat: outcome.winnerSeat,
        winnerBotId: winnerBot ? winnerBot.id : null,
        winningBid: winningBid,
        profitCents: profit,
        reason: outcome.reason,
        capacityAfter: { A: capacity.A, B: capacity.B },
        legScoreAfter: { A: legScore.A, B: legScore.B },
        matchScoreAfter: {
          seatA: totals[seatABot.id],
          seatB: totals[seatBBot.id]
        }
      };
      entries.push(entry);
      matchHistory.push(entry);
    });

    return {
      leg: leg,
      seatABotId: seatABot.id,
      seatBBotId: seatBBot.id,
      legScore: { seatA: legScore.A, seatB: legScore.B },
      capacityLeft: { A: capacity.A, B: capacity.B },
      orders: entries
    };
  }

  // Full match: leg 1 as seated, leg 2 same orders with seats swapped.
  function runMatch(seed, botA, botB) {
    var orders = generateOrders(seed);
    var totals = {};
    totals[botA.id] = 0;
    totals[botB.id] = 0;
    var history = [];
    var leg1 = playLeg(seed, 1, botA, botB, orders, history, totals);
    var leg2 = playLeg(seed, 2, botB, botA, orders, history, totals);
    var winnerBotId = totals[botA.id] > totals[botB.id] ? botA.id
      : totals[botB.id] > totals[botA.id] ? botB.id : null;
    var log = {
      format: 'botarena-match-log/v1',
      seed: String(seed),
      botAId: botA.id,
      botBId: botB.id,
      rules: RULES,
      orders: orders,
      legs: [leg1, leg2],
      totals: totals,
      winnerBotId: winnerBotId
    };
    log.logHash = matchLogHash(log);
    return log;
  }

  function matchLogHash(log) {
    var copy = {};
    Object.keys(log).forEach(function (key) {
      if (key !== 'logHash') copy[key] = log[key];
    });
    return shortHashOfText(canonicalJson(copy));
  }

  /* ---------- leaderboard: round robin, both seatings ---------- */

  function runLeaderboard(bots, seeds) {
    var table = {};
    bots.forEach(function (bot) {
      table[bot.id] = {
        botId: bot.id, name: bot.name, played: 0,
        wins: 0, draws: 0, losses: 0, leaguePoints: 0,
        totalScore: 0, averageScore: 0
      };
    });
    var matches = [];
    for (var i = 0; i < bots.length; i++) {
      for (var j = 0; j < bots.length; j++) {
        if (i === j) continue; // ordered pairs cover both seatings
        seeds.forEach(function (seed) {
          var log = runMatch(seed, bots[i], bots[j]);
          matches.push({
            seed: String(seed), botAId: bots[i].id, botBId: bots[j].id,
            scoreA: log.totals[bots[i].id], scoreB: log.totals[bots[j].id],
            winnerBotId: log.winnerBotId, logHash: log.logHash
          });
          recordResult(table[bots[i].id], log.totals[bots[i].id], log.winnerBotId === bots[i].id, log.winnerBotId === null);
          recordResult(table[bots[j].id], log.totals[bots[j].id], log.winnerBotId === bots[j].id, log.winnerBotId === null);
        });
      }
    }
    var rows = Object.keys(table).map(function (id) {
      var row = table[id];
      row.averageScore = row.played ? row.totalScore / row.played : 0;
      return row;
    });
    rows.sort(function (a, b) {
      return b.leaguePoints - a.leaguePoints
        || b.averageScore - a.averageScore
        || a.name.localeCompare(b.name);
    });
    return { rows: rows, matches: matches, seeds: seeds.map(String) };
  }

  function recordResult(row, score, won, drew) {
    row.played += 1;
    row.totalScore += score;
    if (won) { row.wins += 1; row.leaguePoints += 3; }
    else if (drew) { row.draws += 1; row.leaguePoints += 1; }
    else { row.losses += 1; }
  }

  /* ---------- version comparison ---------- */

  // Outcome of one order from the version bot's point of view.
  function orderOutcomeFor(entry, versionBotId) {
    if (entry.winnerBotId === versionBotId) return 'won +' + entry.profitCents;
    if (entry.winnerBotId === null) return 'no winner';
    return 'lost to opponent';
  }

  function compareVersions(botX, botY, opponents, seeds) {
    var comparisons = [];
    opponents.forEach(function (opponent) {
      seeds.forEach(function (seed) {
        var logX = runMatch(seed, botX, opponent);
        var logY = runMatch(seed, botY, opponent);
        var changedOrders = [];
        logX.legs.forEach(function (legX, legIdx) {
          legX.orders.forEach(function (entryX, orderIdx) {
            var entryY = logY.legs[legIdx].orders[orderIdx];
            var outcomeX = orderOutcomeFor(entryX, botX.id);
            var outcomeY = orderOutcomeFor(entryY, botY.id);
            if (outcomeX !== outcomeY) {
              changedOrders.push({
                leg: entryX.leg,
                orderIndex: entryX.orderIndex,
                demand: entryX.demand,
                capCents: entryX.capCents,
                costCents: entryX.costCents,
                outcomeX: outcomeX,
                outcomeY: outcomeY,
                bidX: entryX.seatABotId === botX.id ? entryX.seatABid : entryX.seatBBid,
                bidY: entryY.seatABotId === botY.id ? entryY.seatABid : entryY.seatBBid
              });
            }
          });
        });
        comparisons.push({
          opponentId: opponent.id,
          opponentName: opponent.name,
          seed: String(seed),
          scoreX: logX.totals[botX.id],
          scoreY: logY.totals[botY.id],
          opponentScoreVsX: logX.totals[opponent.id],
          opponentScoreVsY: logY.totals[opponent.id],
          hashX: logX.logHash,
          hashY: logY.logHash,
          changedOrders: changedOrders
        });
      });
    });
    return comparisons;
  }

  var api = {
    RULES: RULES,
    generateOrders: generateOrders,
    validateBid: validateBid,
    resolveOrder: resolveOrder,
    runMatch: runMatch,
    matchLogHash: matchLogHash,
    canonicalJson: canonicalJson,
    createSeededRandom: createSeededRandom,
    hashSeedString: hashSeedString,
    runLeaderboard: runLeaderboard,
    compareVersions: compareVersions
  };

  global.BotArenaEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
