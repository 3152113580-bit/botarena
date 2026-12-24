/*
 * BotArena UI — five views over the real deterministic engine (engine.js).
 * Nothing is hard-coded: every score, table and comparison is computed by
 * running matches. Screenshot staging via URL params, e.g.
 *   ?view=arena&a=sprint&b=taktik&seed=arena-2026&step=18
 *   ?view=replay&step=42  ?view=leaderboard  ?view=compare
 */
(function () {
  'use strict';

  var engine = window.BotArenaEngine;
  var bots = window.BotArenaBots.REFERENCE_BOTS;
  var botById = window.BotArenaBots.botById;
  var params = new URLSearchParams(window.location.search);

  function el(id) { return document.getElementById(id); }
  function esc(text) {
    return String(text).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function botDot(bot) {
    return '<span class="dot" style="background:' + bot.color + '"></span>';
  }
  function fillBotSelect(select, selectedId) {
    select.innerHTML = bots.map(function (bot) {
      return '<option value="' + bot.id + '"' + (bot.id === selectedId ? ' selected' : '') + '>'
        + esc(bot.name) + '</option>';
    }).join('');
  }
  function parseSeedList(text) {
    return text.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  }

  var REASON_TEXT = {
    'lowest-valid-bid': 'Lowest valid bid wins',
    'tie-seat-a-priority': 'Equal bids — Seat A tie priority',
    'only-valid-bid': 'Only valid bid',
    'no-valid-bid': 'No valid bid — order unfilled'
  };
  var BID_REASON_TEXT = {
    'ok': 'valid',
    'pass': 'passed',
    'not-an-integer': 'invalid: not an integer',
    'not-above-cost': 'invalid: not above cost',
    'above-cap': 'invalid: above cap',
    'insufficient-capacity': 'invalid: not enough capacity'
  };

  function bidText(bid, reason) {
    if (bid === null) return '<span class="bid-pass">PASS</span>';
    if (reason !== 'ok') {
      return '<span class="bid-invalid">' + bid + '¢ (' + BID_REASON_TEXT[reason] + ')</span>';
    }
    return '<strong>' + bid + '¢</strong>';
  }

  function flattenEntries(log) {
    var entries = [];
    log.legs.forEach(function (leg) {
      leg.orders.forEach(function (entry) { entries.push(entry); });
    });
    return entries;
  }

  /* ================= tabs ================= */
  var tabButtons = Array.prototype.slice.call(document.querySelectorAll('.tab'));
  function showView(view) {
    tabButtons.forEach(function (btn) {
      btn.classList.toggle('is-active', btn.dataset.view === view);
    });
    ['arena', 'replay', 'leaderboard', 'compare', 'developer'].forEach(function (name) {
      el('view-' + name).classList.toggle('is-active', name === view);
    });
  }
  tabButtons.forEach(function (btn) {
    btn.addEventListener('click', function () { showView(btn.dataset.view); });
  });

  /* ================= arena ================= */
  var arena = { log: null, entries: [], step: 0, timer: null };

  function arenaBotForSeat(entry, seat) {
    return botById(seat === 'A' ? entry.seatABotId : entry.seatBBotId);
  }

  function renderBotCard(cardEl, bot, seatLabel, score, capacity, entry, seat) {
    var isWinner = entry && entry.winnerSeat === seat;
    cardEl.style.setProperty('--bot-color', bot.color);
    cardEl.classList.toggle('is-winner', !!isWinner);
    var bidHtml = '<span class="bid-pass">sealed…</span>';
    if (entry) {
      bidHtml = seat === 'A'
        ? bidText(entry.seatABid, entry.seatABidReason)
        : bidText(entry.seatBBid, entry.seatBBidReason);
    }
    cardEl.innerHTML =
      '<div class="bot-seat">' + seatLabel + (seat === 'A' ? ' · WINS TIES' : '') + '</div>'
      + '<div class="bot-name">' + botDot(bot) + esc(bot.name)
      + (isWinner ? '<span class="winner-badge">WON +' + entry.profitCents + '¢</span>' : '')
      + '</div>'
      + '<div class="bot-tagline">' + esc(bot.tagline) + '</div>'
      + '<div class="bot-score">' + score + '<small> ¢ score</small></div>'
      + '<div class="capacity-bar"><div class="capacity-fill" style="width:'
      + (capacity / engine.RULES.startCapacity * 100) + '%"></div></div>'
      + '<div class="capacity-label">Capacity ' + capacity + ' / ' + engine.RULES.startCapacity + '</div>'
      + '<div class="bot-bid">Bid: ' + bidHtml + '</div>';
  }

  function renderArena() {
    var log = arena.log;
    var step = arena.step;
    var entry = step > 0 ? arena.entries[step - 1] : null;
    var nextEntry = step < arena.entries.length ? arena.entries[step] : null;
    var shown = entry || nextEntry;

    el('arena-seed-display').textContent = log.seed;
    el('arena-hash-display').textContent = log.logHash;
    el('arena-progress').value = step;
    el('arena-progress-label').textContent = step + ' / ' + arena.entries.length + ' orders';
    el('arena-play').textContent = arena.timer ? '⏸ Pause' : '▶ Play';

    // Scores/capacities as of the last revealed order (leg-aware).
    var seatABot = arenaBotForSeat(shown, 'A');
    var seatBBot = arenaBotForSeat(shown, 'B');
    var scoreA = entry ? entry.matchScoreAfter.seatA : 0;
    var scoreB = entry ? entry.matchScoreAfter.seatB : 0;
    var capA = entry ? entry.capacityAfter.A : engine.RULES.startCapacity;
    var capB = entry ? entry.capacityAfter.B : engine.RULES.startCapacity;
    // At the leg boundary the next leg resets capacity and swaps seats.
    if (!entry || (nextEntry && nextEntry.leg !== entry.leg)) {
      seatABot = arenaBotForSeat(shown, 'A');
      seatBBot = arenaBotForSeat(shown, 'B');
      if (entry && nextEntry) { capA = capB = engine.RULES.startCapacity; }
    }
    renderBotCard(el('arena-card-a'), seatABot, 'SEAT A · LEG ' + shown.leg, scoreA, capA, entry, 'A');
    renderBotCard(el('arena-card-b'), seatBBot, 'SEAT B · LEG ' + shown.leg, scoreB, capB, entry, 'B');

    var orderHtml;
    if (step >= arena.entries.length) {
      var winner = log.winnerBotId ? botById(log.winnerBotId) : null;
      orderHtml = '<div class="order-title">MATCH RESULT</div>'
        + '<div class="order-big">' + (winner ? esc(winner.name) + ' wins' : 'Draw') + '</div>'
        + '<div class="order-facts"><span>' + esc(botById(log.botAId).name) + ' <b>'
        + log.totals[log.botAId] + '¢</b></span><span>' + esc(botById(log.botBId).name)
        + ' <b>' + log.totals[log.botBId] + '¢</b></span></div>'
        + '<div class="order-result">Two legs, seats swapped, capacity reset.'
        + '<span class="reason">Verify in Replay with the same seed — hash must match.</span></div>';
    } else {
      var current = entry || nextEntry;
      var resultHtml = entry
        ? (entry.winnerBotId
          ? '<b>' + esc(botById(entry.winnerBotId).name) + '</b> takes it for '
            + entry.winningBid + '¢ (+' + entry.profitCents + '¢ profit)'
          : 'Nobody takes this order')
          + '<span class="reason">' + REASON_TEXT[entry.reason] + '</span>'
        : 'Sealed bids — press Play or Step forward to reveal.';
      orderHtml = '<div class="leg-banner">LEG ' + current.leg + ' OF 2'
        + (current.leg === 2 ? ' · SEATS SWAPPED' : '') + '</div>'
        + '<div class="order-title">ORDER ' + (current.orderIndex + 1) + ' / 30</div>'
        + '<div class="order-big">📦 × ' + current.demand + '</div>'
        + '<div class="order-facts">'
        + '<span>Demand <b>' + current.demand + '</b> units</span>'
        + '<span>Cap <b>' + current.capCents + '¢</b></span>'
        + '<span>Cost <b>' + current.costCents + '¢</b></span>'
        + '</div>'
        + '<div class="order-result">' + resultHtml + '</div>';
    }
    el('arena-order-card').innerHTML = orderHtml;

    el('arena-feed').innerHTML = arena.entries.slice(0, step).map(function (e, idx) {
      var winnerName = e.winnerBotId ? botById(e.winnerBotId).name : '—';
      return '<div class="feed-item' + (idx === step - 1 ? ' is-current' : '') + '">'
        + '<span class="feed-head">L' + e.leg + ' #' + (e.orderIndex + 1) + '</span>'
        + ' 📦×' + e.demand + ' cap ' + e.capCents + '¢ cost ' + e.costCents + '¢<br>'
        + esc(botById(e.seatABotId).name) + ' ' + (e.seatABid === null ? 'pass' : e.seatABid + '¢')
        + ' · ' + esc(botById(e.seatBBotId).name) + ' ' + (e.seatBBid === null ? 'pass' : e.seatBBid + '¢')
        + '<br>→ <b>' + esc(winnerName) + '</b>'
        + (e.winnerBotId ? ' +' + e.profitCents + '¢' : '')
        + ' · ' + REASON_TEXT[e.reason] + '</div>';
    }).join('') || '<div class="hint">No orders revealed yet.</div>';
  }

  function stopArenaTimer() {
    if (arena.timer) { clearInterval(arena.timer); arena.timer = null; }
  }
  function newArenaMatch(step) {
    stopArenaTimer();
    arena.log = engine.runMatch(
      el('arena-seed').value.trim() || 'arena-2026',
      botById(el('arena-bot-a').value),
      botById(el('arena-bot-b').value)
    );
    arena.entries = flattenEntries(arena.log);
    arena.step = Math.max(0, Math.min(step || 0, arena.entries.length));
    renderArena();
  }
  el('arena-new-match').addEventListener('click', function () { newArenaMatch(0); });
  el('arena-play').addEventListener('click', function () {
    if (arena.timer) { stopArenaTimer(); renderArena(); return; }
    if (arena.step >= arena.entries.length) arena.step = 0;
    arena.timer = setInterval(function () {
      arena.step += 1;
      if (arena.step >= arena.entries.length) stopArenaTimer();
      renderArena();
    }, 850);
    renderArena();
  });
  el('arena-step-forward').addEventListener('click', function () {
    stopArenaTimer();
    arena.step = Math.min(arena.step + 1, arena.entries.length);
    renderArena();
  });
  el('arena-step-back').addEventListener('click', function () {
    stopArenaTimer();
    arena.step = Math.max(arena.step - 1, 0);
    renderArena();
  });
  el('arena-progress').addEventListener('input', function (event) {
    stopArenaTimer();
    arena.step = Number(event.target.value);
    renderArena();
  });

  /* ================= replay ================= */
  var replay = { log: null, entries: [], step: 0 };

  function renderReplay() {
    var log = replay.log;
    el('replay-seed-display').textContent = log.seed;
    el('replay-hash-display').textContent = log.logHash;
    el('replay-progress').value = replay.step;
    el('replay-progress-label').textContent = replay.step + ' / ' + replay.entries.length + ' orders';
    var entry = replay.step > 0 ? replay.entries[replay.step - 1] : null;
    el('replay-score-label').textContent = entry
      ? botById(entry.seatABotId).name + ' ' + entry.matchScoreAfter.seatA + '¢ — '
        + entry.matchScoreAfter.seatB + '¢ ' + botById(entry.seatBBotId).name
      : 'final: ' + botById(log.botAId).name + ' ' + log.totals[log.botAId] + '¢ — '
        + log.totals[log.botBId] + '¢ ' + botById(log.botBId).name;

    var rows = replay.entries.map(function (e, idx) {
      var revealed = idx < replay.step;
      var winner = e.winnerBotId ? botById(e.winnerBotId) : null;
      return '<tr' + (idx === replay.step - 1 ? ' class="is-current"' : '') + '>'
        + '<td>L' + e.leg + ' #' + (e.orderIndex + 1) + '</td>'
        + '<td>📦×' + e.demand + '</td><td>' + e.capCents + '¢</td><td>' + e.costCents + '¢</td>'
        + '<td>' + (revealed ? esc(botById(e.seatABotId).name) + ' ' + bidText(e.seatABid, e.seatABidReason) : 'sealed') + '</td>'
        + '<td>' + (revealed ? esc(botById(e.seatBBotId).name) + ' ' + bidText(e.seatBBid, e.seatBBidReason) : 'sealed') + '</td>'
        + '<td>' + (revealed ? (winner ? botDot(winner) + '<b>' + esc(winner.name) + '</b> +' + e.profitCents + '¢' : '—') : '') + '</td>'
        + '<td>' + (revealed ? REASON_TEXT[e.reason] : '') + '</td>'
        + '<td>' + (revealed ? e.capacityAfter.A + ' / ' + e.capacityAfter.B : '') + '</td>'
        + '<td>' + (revealed ? e.matchScoreAfter.seatA + ' — ' + e.matchScoreAfter.seatB : '') + '</td>'
        + '</tr>';
    }).join('');
    el('replay-table-wrap').innerHTML =
      '<table><thead><tr><th>Order</th><th>Demand</th><th>Cap</th><th>Cost</th>'
      + '<th>Seat A bid</th><th>Seat B bid</th><th>Winner</th><th>Why</th>'
      + '<th>Capacity A/B</th><th>Score A—B</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function loadReplay(step) {
    replay.log = engine.runMatch(
      el('replay-seed').value.trim() || 'arena-2026',
      botById(el('replay-bot-a').value),
      botById(el('replay-bot-b').value)
    );
    replay.entries = flattenEntries(replay.log);
    replay.step = Math.max(0, Math.min(step || 0, replay.entries.length));
    renderReplay();
  }
  el('replay-load').addEventListener('click', function () { loadReplay(0); });
  el('replay-step-forward').addEventListener('click', function () {
    replay.step = Math.min(replay.step + 1, replay.entries.length); renderReplay();
  });
  el('replay-step-back').addEventListener('click', function () {
    replay.step = Math.max(replay.step - 1, 0); renderReplay();
  });
  el('replay-progress').addEventListener('input', function (event) {
    replay.step = Number(event.target.value); renderReplay();
  });

  /* ================= leaderboard ================= */
  function runLeaderboard() {
    var seeds = parseSeedList(el('league-seeds').value);
    if (!seeds.length) seeds = ['arena-1'];
    var result = engine.runLeaderboard(bots, seeds);
    el('leaderboard-table-wrap').innerHTML =
      '<table><thead><tr><th>#</th><th>Bot</th><th>Played</th><th>W</th><th>D</th><th>L</th>'
      + '<th>League pts (3/1/0)</th><th>Avg score ¢</th><th>Total ¢</th></tr></thead><tbody>'
      + result.rows.map(function (row, idx) {
        var bot = botById(row.botId);
        return '<tr' + (idx === 0 ? ' class="is-champion"' : '') + '>'
          + '<td>' + (idx + 1) + '</td>'
          + '<td>' + botDot(bot) + '<b>' + esc(row.name) + '</b></td>'
          + '<td>' + row.played + '</td><td>' + row.wins + '</td><td>' + row.draws + '</td>'
          + '<td>' + row.losses + '</td><td><b>' + row.leaguePoints + '</b></td>'
          + '<td>' + row.averageScore.toFixed(1) + '</td><td>' + row.totalScore + '</td></tr>';
      }).join('')
      + '</tbody></table>'
      + '<p class="hint">' + result.matches.length + ' matches · seeds: '
      + result.seeds.map(esc).join(', ') + ' · both seatings per pair</p>';

    el('leaderboard-matches-wrap').innerHTML =
      '<table><thead><tr><th>Seed</th><th>Bot A</th><th>Score</th><th>Bot B</th><th>Winner</th><th>Log hash</th></tr></thead><tbody>'
      + result.matches.map(function (m) {
        return '<tr><td class="mono">' + esc(m.seed) + '</td>'
          + '<td>' + esc(botById(m.botAId).name) + '</td>'
          + '<td><b>' + m.scoreA + ' — ' + m.scoreB + '</b></td>'
          + '<td>' + esc(botById(m.botBId).name) + '</td>'
          + '<td>' + (m.winnerBotId ? esc(botById(m.winnerBotId).name) : 'Draw') + '</td>'
          + '<td class="mono">' + m.logHash + '</td></tr>';
      }).join('')
      + '</tbody></table>';
  }
  el('league-run').addEventListener('click', runLeaderboard);

  /* ================= version comparison ================= */
  var COMPARE_OPPONENT_IDS = ['sprint', 'marge', 'zufall-fix'];
  function runCompare() {
    var botX = botById(el('compare-bot-x').value);
    var botY = botById(el('compare-bot-y').value);
    var seeds = parseSeedList(el('compare-seeds').value);
    if (!seeds.length) seeds = ['arena-1'];
    var opponents = COMPARE_OPPONENT_IDS.map(botById);
    var comparisons = engine.compareVersions(botX, botY, opponents, seeds);

    var totalX = 0, totalY = 0, changedTotal = 0;
    comparisons.forEach(function (c) {
      totalX += c.scoreX; totalY += c.scoreY; changedTotal += c.changedOrders.length;
    });

    var html = '<div class="panel"><h2>' + esc(botX.name) + ' vs ' + esc(botY.name)
      + ' — same 3 opponents, same seeds</h2>'
      + '<p class="hint">Total score across ' + comparisons.length + ' matches each: '
      + '<b>' + esc(botX.name) + ' ' + totalX + '¢</b> vs <b>' + esc(botY.name) + ' ' + totalY + '¢</b>'
      + ' · ' + changedTotal + ' orders changed outcome</p>'
      + '<div class="table-wrap"><table><thead><tr><th>Opponent</th><th>Seed</th>'
      + '<th>' + esc(botX.name) + '</th><th>Opponent</th>'
      + '<th>' + esc(botY.name) + '</th><th>Opponent</th><th>Δ (Y−X)</th><th>Changed orders</th></tr></thead><tbody>'
      + comparisons.map(function (c) {
        var delta = c.scoreY - c.scoreX;
        return '<tr><td>' + esc(c.opponentName) + '</td><td class="mono">' + esc(c.seed) + '</td>'
          + '<td>' + c.scoreX + '¢</td><td>' + c.opponentScoreVsX + '¢</td>'
          + '<td>' + c.scoreY + '¢</td><td>' + c.opponentScoreVsY + '¢</td>'
          + '<td class="' + (delta > 0 ? 'pos' : delta < 0 ? 'neg' : '') + '">'
          + (delta > 0 ? '+' : '') + delta + '¢</td>'
          + '<td>' + c.changedOrders.length + '</td></tr>';
      }).join('')
      + '</tbody></table></div></div>';

    comparisons.forEach(function (c) {
      if (!c.changedOrders.length) return;
      html += '<div class="panel"><h2>Changed orders — vs ' + esc(c.opponentName)
        + ' · seed <span class="mono">' + esc(c.seed) + '</span></h2>'
        + '<div class="table-wrap"><table><thead><tr><th>Order</th><th>Demand</th><th>Cap</th><th>Cost</th>'
        + '<th>' + esc(botX.name) + ' bid → outcome</th>'
        + '<th>' + esc(botY.name) + ' bid → outcome</th></tr></thead><tbody>'
        + c.changedOrders.map(function (o) {
          return '<tr><td>L' + o.leg + ' #' + (o.orderIndex + 1) + '</td>'
            + '<td>📦×' + o.demand + '</td><td>' + o.capCents + '¢</td><td>' + o.costCents + '¢</td>'
            + '<td>' + (o.bidX === null ? 'pass' : o.bidX + '¢') + ' → ' + esc(o.outcomeX) + '</td>'
            + '<td>' + (o.bidY === null ? 'pass' : o.bidY + '¢') + ' → ' + esc(o.outcomeY) + '</td></tr>';
        }).join('')
        + '</tbody></table></div></div>';
    });
    el('compare-results').innerHTML = html;
  }
  el('compare-run').addEventListener('click', runCompare);

  /* ================= developer: log export / import ================= */
  function exportLog() {
    var log = engine.runMatch(
      el('dev-seed').value.trim() || 'arena-2026',
      botById(el('dev-bot-a').value),
      botById(el('dev-bot-b').value)
    );
    el('dev-log-text').value = JSON.stringify(log, null, 2);
    el('dev-import-result').textContent =
      'Exported seed ' + log.seed + ' · hash ' + log.logHash;
    return log;
  }
  el('dev-export').addEventListener('click', exportLog);
  el('dev-download').addEventListener('click', function () {
    var log = exportLog();
    var blob = new Blob([el('dev-log-text').value], { type: 'application/json' });
    var link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'botarena-' + log.seed + '-' + log.logHash + '.json';
    link.click();
    URL.revokeObjectURL(link.href);
  });
  el('dev-import').addEventListener('click', function () {
    var resultEl = el('dev-import-result');
    var log;
    try {
      log = JSON.parse(el('dev-log-text').value);
    } catch (error) {
      resultEl.textContent = 'Import failed: not valid JSON (' + error.message + ')';
      return;
    }
    if (!log || log.format !== 'botarena-match-log/v1' || !Array.isArray(log.legs)) {
      resultEl.textContent = 'Import failed: not a botarena-match-log/v1 document.';
      return;
    }
    var recomputed = engine.matchLogHash(log);
    var orderCount = log.legs.reduce(function (sum, leg) { return sum + leg.orders.length; }, 0);
    resultEl.textContent = recomputed === log.logHash
      ? '✓ Hash verified: ' + recomputed + ' · seed ' + log.seed + ' · '
        + log.botAId + ' vs ' + log.botBId + ' · ' + orderCount + ' orders · totals '
        + JSON.stringify(log.totals)
      : '✗ Hash mismatch: log says ' + log.logHash + ', recomputed ' + recomputed
        + ' — the log was modified.';
  });

  /* ================= init (with screenshot staging params) ================= */
  fillBotSelect(el('arena-bot-a'), params.get('a') || 'sprint');
  fillBotSelect(el('arena-bot-b'), params.get('b') || 'taktik');
  fillBotSelect(el('replay-bot-a'), params.get('a') || 'sprint');
  fillBotSelect(el('replay-bot-b'), params.get('b') || 'taktik');
  fillBotSelect(el('compare-bot-x'), 'taktik');
  fillBotSelect(el('compare-bot-y'), 'taktik-v2');
  fillBotSelect(el('dev-bot-a'), 'sprint');
  fillBotSelect(el('dev-bot-b'), 'taktik');
  if (params.get('seed')) {
    el('arena-seed').value = params.get('seed');
    el('replay-seed').value = params.get('seed');
    el('dev-seed').value = params.get('seed');
  }
  var stagedStep = Number(params.get('step') || 0);
  newArenaMatch(stagedStep);
  loadReplay(params.get('view') === 'replay' ? stagedStep : 60);
  runLeaderboard();
  runCompare();
  showView(params.get('view') || 'arena');
})();
