// BotArena engine tests — run: node tests/engine.test.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const engine = require('../game/engine.js');
require('../game/bots.js'); // registers global BotArenaBots (needs engine global first)
const { REFERENCE_BOTS, botById } = globalThis.BotArenaBots;

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok -', name);
}

check('orders: 30 per leg, demand 1..5, cap 8..28, cost = 3*demand', () => {
  for (const seed of ['a', 'arena-2026', 'xyz-123']) {
    const orders = engine.generateOrders(seed);
    assert.equal(orders.length, 30);
    for (const o of orders) {
      assert.ok(o.demand >= 1 && o.demand <= 5, `demand ${o.demand}`);
      assert.ok(o.capCents >= 8 && o.capCents <= 28, `cap ${o.capCents}`);
      assert.equal(o.costCents, o.demand * 3);
    }
  }
});

check('determinism: same seed + bots => identical log and hash', () => {
  const a = engine.runMatch('arena-2026', botById('sprint'), botById('taktik'));
  const b = engine.runMatch('arena-2026', botById('sprint'), botById('taktik'));
  assert.equal(engine.canonicalJson(a), engine.canonicalJson(b));
  assert.equal(a.logHash, b.logHash);
  assert.match(a.logHash, /^[0-9A-F]{10}$/);
  const c = engine.runMatch('arena-2027', botById('sprint'), botById('taktik'));
  assert.notEqual(a.logHash, c.logHash);
});

check('bid validity: integer, above cost, at most cap, capacity enough', () => {
  const order = { demand: 2, capCents: 20, costCents: 6 };
  assert.equal(engine.validateBid(7, order, 24).valid, true);
  assert.equal(engine.validateBid(20, order, 24).valid, true);
  assert.equal(engine.validateBid(6, order, 24).reason, 'not-above-cost');
  assert.equal(engine.validateBid(21, order, 24).reason, 'above-cap');
  assert.equal(engine.validateBid(7.5, order, 24).reason, 'not-an-integer');
  assert.equal(engine.validateBid(7, order, 1).reason, 'insufficient-capacity');
  assert.equal(engine.validateBid('pass', order, 24).reason, 'pass');
  assert.equal(engine.validateBid(null, order, 24).reason, 'pass');
});

check('resolution: lowest valid wins, tie goes to Seat A', () => {
  const v = (bid) => ({ bid, valid: true, reason: 'ok' });
  const p = { bid: null, valid: false, reason: 'pass' };
  assert.equal(engine.resolveOrder(v(9), v(12)).winnerSeat, 'A');
  assert.equal(engine.resolveOrder(v(12), v(9)).winnerSeat, 'B');
  const tie = engine.resolveOrder(v(10), v(10));
  assert.equal(tie.winnerSeat, 'A');
  assert.equal(tie.reason, 'tie-seat-a-priority');
  assert.equal(engine.resolveOrder(p, v(10)).reason, 'only-valid-bid');
  assert.equal(engine.resolveOrder(p, p).winnerSeat, null);
});

check('seat swap: leg 2 seats reversed, same orders, capacity reset', () => {
  const log = engine.runMatch('swap-test', botById('marge'), botById('sparsam'));
  assert.equal(log.legs[0].seatABotId, 'marge');
  assert.equal(log.legs[1].seatABotId, 'sparsam');
  assert.equal(log.legs[1].seatBBotId, 'marge');
  for (let i = 0; i < 30; i++) {
    assert.equal(log.legs[0].orders[i].demand, log.legs[1].orders[i].demand);
    assert.equal(log.legs[0].orders[i].capCents, log.legs[1].orders[i].capCents);
  }
  // Capacity never negative, winner pays demand, profit = bid - cost.
  for (const leg of log.legs) {
    let capA = 24, capB = 24;
    for (const e of leg.orders) {
      if (e.winnerSeat === 'A') capA -= e.demand;
      if (e.winnerSeat === 'B') capB -= e.demand;
      assert.equal(e.capacityAfter.A, capA);
      assert.equal(e.capacityAfter.B, capB);
      assert.ok(capA >= 0 && capB >= 0);
      if (e.winnerBotId) assert.equal(e.profitCents, e.winningBid - e.costCents);
    }
  }
  const sum = log.legs.flatMap((l) => l.orders)
    .filter((e) => e.winnerBotId === 'marge')
    .reduce((s, e) => s + e.profitCents, 0);
  assert.equal(log.totals.marge, sum);
});

check('all reference bots are deterministic across replays', () => {
  for (const bot of REFERENCE_BOTS) {
    const a = engine.runMatch('det', bot, botById('zufall-fix'));
    const b = engine.runMatch('det', bot, botById('zufall-fix'));
    assert.equal(a.logHash, b.logHash, bot.id);
  }
});

check('leaderboard: both seatings, points 3/1, averages consistent', () => {
  const seeds = ['arena-1', 'arena-2'];
  const { rows, matches } = engine.runLeaderboard(REFERENCE_BOTS, seeds);
  const n = REFERENCE_BOTS.length;
  assert.equal(matches.length, n * (n - 1) * seeds.length);
  for (const row of rows) {
    assert.equal(row.played, (n - 1) * 2 * seeds.length);
    assert.equal(row.wins + row.draws + row.losses, row.played);
    assert.equal(row.leaguePoints, row.wins * 3 + row.draws);
    assert.ok(Math.abs(row.averageScore - row.totalScore / row.played) < 1e-9);
  }
  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i - 1].leaguePoints >= rows[i].leaguePoints);
  }
});

check('version comparison lists only changed orders', () => {
  const opponents = ['sprint', 'marge', 'zufall-fix'].map(botById);
  const comparisons = engine.compareVersions(
    botById('taktik'), botById('taktik-v2'), opponents, ['arena-1', 'arena-2', 'arena-3']);
  assert.equal(comparisons.length, 9);
  for (const c of comparisons) {
    for (const o of c.changedOrders) assert.notEqual(o.outcomeX, o.outcomeY);
  }
  const same = engine.compareVersions(
    botById('taktik'), botById('taktik'), opponents, ['arena-1']);
  assert.ok(same.every((c) => c.changedOrders.length === 0 && c.scoreX === c.scoreY));
});

check('log hash detects tampering', () => {
  const log = engine.runMatch('tamper', botById('sprint'), botById('marge'));
  assert.equal(engine.matchLogHash(log), log.logHash);
  const copy = JSON.parse(JSON.stringify(log));
  copy.totals.sprint += 100;
  assert.notEqual(engine.matchLogHash(copy), log.logHash);
});

console.log(`\n${passed} tests passed`);
