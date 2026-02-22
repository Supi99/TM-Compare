/**
 * TM Campaign Compare — Frontend JS v2.2.0
 */
(function () {
  'use strict';

  const PLAYER_COLORS = ['#f5e642','#3d9bff','#3dffa0','#ff7f3d','#d04bff','#ff4e4e','#4bf5e6'];

  const state = {
    players:          [],
    campaigns:        [],
    selectedCampaign: null,
  };
  // ── Cache player in localStorage ─────────────────────────────────────────
  function loadPlayerCache() {
    try {
      var cached = localStorage.getItem('tmc_players');
      return cached ? JSON.parse(cached) : [];
    } catch(e) { return []; }
  }

  function savePlayerCache(players) {
    try {
      var toSave = players.map(function(p) { return { accountId: p.accountId, name: p.name }; });
      localStorage.setItem('tmc_players', JSON.stringify(toSave));
    } catch(e) {}
  }

  // ── Utility: XSS safe ────────────────────────────────────────────────────
  function escHtml(str) {
    return String(str).replace(/[&<>"']/g, c =>
      ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])
    );
  }

  // ── Utility: formattazione tempi ─────────────────────────────────────────
  function formatTime(ms) {
    if (ms === null || ms === undefined) return '\u2013';
    const totalSec = Math.floor(ms / 1000);
    const mins     = Math.floor(totalSec / 60);
    const secs     = totalSec % 60;
    const millis   = ms % 1000;
    return (mins > 0 ? mins + ':' : '') +
           String(secs).padStart(mins > 0 ? 2 : 1, '0') + '.' +
           String(millis).padStart(3, '0');
  }

  function formatDelta(ms) {
    if (ms < 1000) return '+' + ms + 'ms';
    return '+' + formatTime(ms);
  }

  // ── Utility: stato UI ────────────────────────────────────────────────────
  function showLoading(on) {
    document.getElementById('loading-box').classList.toggle('visible', on);
    document.getElementById('run-btn').disabled = on;
  }

  function showError(msg) {
    const el = document.getElementById('error-box');
    el.textContent = msg;
    el.classList.add('visible');
  }

  function hideError() {
    document.getElementById('error-box').classList.remove('visible');
  }

  function hideResults() {
    document.getElementById('results-box').classList.remove('visible');
  }

  // ── AJAX helpers ─────────────────────────────────────────────────────────
  function ajaxGet(params) {
    const url = new URL(window.tmCompareConfig.ajaxUrl);
    url.searchParams.set('nonce', window.tmCompareConfig.nonce);
    Object.entries(params).forEach(function(kv) { url.searchParams.set(kv[0], kv[1]); });
    return fetch(url.toString(), { method: 'GET', credentials: 'same-origin' })
      .then(function(r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }

  function ajaxPost(action, bodyObj) {
    const url = new URL(window.tmCompareConfig.ajaxUrl);
    url.searchParams.set('action', action);
    url.searchParams.set('nonce', window.tmCompareConfig.nonce);
    return fetch(url.toString(), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyObj),
    }).then(function(r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }

  // ── Init ─────────────────────────────────────────────────────────────────
  function init() {
    renderRoot();
    bindEvents();
    loadCampaigns();
    // Carica player dalla cache
    var cached = loadPlayerCache();
    cached.forEach(function(p) {
      p.color = PLAYER_COLORS[state.players.length % PLAYER_COLORS.length];
      state.players.push(p);
      // Se il name è UUID corto (8 char + …), ri-fetcha il nome vero
      if (p.name && p.name.length === 9 && p.name.endsWith('…')) {
        ajaxGet({ action: 'tm_get_player', accountId: p.accountId }).then(function(r) {
          if (r.success && r.data && (r.data.displayname || r.data.name)) {
            p.name = r.data.displayname || r.data.name;
            savePlayerCache(state.players);
            renderPlayerChips();
          }
        }).catch(function() {});
      }
    });
    renderPlayerChips();
    updateRunButton();
  }

  // ── Render HTML root ─────────────────────────────────────────────────────
  function renderRoot() {
    document.getElementById('tm-compare-root').innerHTML =
      '<div class="tmc-wrap">' +
        '<div class="tmc-header">' +
          '<span class="tmc-logo">\u23F1</span>' +
          '<span class="tmc-title">TM Campaign Compare</span>' +
        '</div>' +
        '<div class="tmc-section">' +
          '<div class="tmc-field tmc-campaign-field">' +
            '<label class="tmc-label">Campagna</label>' +
            '<div id="campaign-list" class="tmc-campaign-grid"></div>' +
          '</div>' +
          '<div class="tmc-field">' +
            '<label class="tmc-label">Aggiungi player</label>' +
            '<div class="tmc-input-wrap" id="player-search-wrap">' +
              '<input type="text" class="tmc-input" id="player-search"' +
              ' placeholder="Incolla AccountID o URL trackmania.io/player/\u2026" autocomplete="off">' +
            '</div>' +
            '<div style="font-size:11px;color:var(--tm-muted);margin-top:4px;">' +
              'Vai su <a href="https://trackmania.io" target="_blank" style="color:var(--tm-muted)">trackmania.io</a>,' +
              ' cerca il player, copia l\'URL e incollalo qui. Poi premi Invio o Aggiungi.' +
            '</div>' +
          '</div>' +
          '<div id="player-chips-wrap">' +
            '<div style="font-size:12px;color:var(--tm-muted);margin-bottom:6px;">Player: <span id="player-count">0</span></div>' +
            '<div id="player-chips"></div>' +
          '</div>' +
          '<button class="tmc-btn tmc-btn-primary" id="run-btn" disabled>Confronta</button>' +
        '</div>' +
        '<div class="tmc-error" id="error-box"></div>' +
        '<div class="tmc-loading" id="loading-box"><span class="tmc-spinner"></span> Recupero tempi...</div>' +
        '<div class="tmc-results" id="results-box"></div>' +
        '<div class="tmc-footer">Powered by <a href="https://trackmania.io" target="_blank">trackmania.io</a></div>' +
      '</div>';
  }

  // ── Bind eventi ──────────────────────────────────────────────────────────
  function bindEvents() {
    document.getElementById('campaign-list').addEventListener('change', function(e) {
      if (e.target.name === 'campaign') {
        state.selectedCampaign = e.target.value;
        updateRunButton();
      }
    });

    var searchInput = document.getElementById('player-search');
    searchInput.addEventListener('keydown', function(e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        resolveAndAddPlayer(searchInput.value.trim());
      }
    });

    var addBtn = document.createElement('button');
    addBtn.className = 'tmc-btn';
    addBtn.style.cssText = 'padding:8px 16px;font-size:13px;margin-top:8px;';
    addBtn.textContent = '+ Aggiungi';
    addBtn.type = 'button';
    addBtn.addEventListener('click', function() { resolveAndAddPlayer(searchInput.value.trim()); });
    document.getElementById('player-search-wrap').after(addBtn);

    document.getElementById('run-btn').addEventListener('click', runCompare);
  }

  // ── Carica campagne ──────────────────────────────────────────────────────
  function loadCampaigns() {
    ajaxGet({ action: 'tm_get_campaigns' }).then(function(data) {
      if (!data.success) {
        showError('Errore campagne: ' + JSON.stringify(data.data));
        return;
      }
      var campaigns = Array.isArray(data.data) ? data.data : [];
      state.campaigns = campaigns;
      var list = document.getElementById('campaign-list');
      if (!campaigns.length) {
        list.innerHTML = '<p style="color:var(--tm-muted)">Nessuna campagna disponibile</p>';
        return;
      }
      list.innerHTML = campaigns.map(function(c, i) {
        return '<label class="tmc-campaign-card">' +
          '<input type="radio" name="campaign" value="' + c.id + '"' + (i === 0 ? ' checked' : '') + '>' +
          '<span class="tmc-campaign-name">' + escHtml(c.name) + '</span>' +
        '</label>';
      }).join('');
      state.selectedCampaign = campaigns[0].id;
      updateRunButton();
    }).catch(function(err) { showError('Connessione fallita: ' + err.message); });
  }

  // ── Risolvi UUID player ──────────────────────────────────────────────────
  function resolveAndAddPlayer(input) {
    if (!input) return;
    hideError();
    var uuidMatch = input.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    if (!uuidMatch) {
      showError('Formato non valido. Incolla UUID o URL trackmania.io/player/...');
      return;
    }
    var accountId = uuidMatch[0];
    if (state.players.find(function(p) { return p.accountId === accountId; })) {
      showError('Player gia aggiunto');
      return;
    }
    if (state.players.length >= 7) {
      showError('Massimo 7 player');
      return;
    }
    ajaxGet({ action: 'tm_get_player', accountId: accountId }).then(function(r) {
      var name = (r.success && r.data && (r.data.displayname || r.data.name)) ? (r.data.displayname || r.data.name) : accountId.substring(0, 8) + '\u2026';
      addPlayer({ accountId: accountId, name: name });
      document.getElementById('player-search').value = '';
    }).catch(function() {
      addPlayer({ accountId: accountId, name: accountId.substring(0, 8) + '\u2026' });
      document.getElementById('player-search').value = '';
    });
  }

  // ── Gestione player ──────────────────────────────────────────────────────
  function addPlayer(player) {
    player.color = PLAYER_COLORS[state.players.length % PLAYER_COLORS.length];
    state.players.push(player);
    savePlayerCache(state.players);
    renderPlayerChips();
    updateRunButton();
  }

  function removePlayer(accountId) {
    state.players = state.players.filter(function(p) { return p.accountId !== accountId; });
    state.players.forEach(function(p, i) { p.color = PLAYER_COLORS[i % PLAYER_COLORS.length]; });
    savePlayerCache(state.players);
    renderPlayerChips();
    updateRunButton();
  }

  function renderPlayerChips() {
    var container = document.getElementById('player-chips');
    document.getElementById('player-count').textContent = state.players.length;
    if (!state.players.length) {
      container.innerHTML = '<span style="color:var(--tm-muted);font-size:13px;">Nessun player aggiunto</span>';
      return;
    }
    container.innerHTML = '';
    state.players.forEach(function(p) {
      var chip = document.createElement('div');
      chip.className = 'tmc-chip';
      chip.innerHTML =
        '<span class="tmc-chip-dot" style="background:' + p.color + '"></span>' +
        '<span>' + escHtml(p.name) + '</span>' +
        '<button class="tmc-chip-remove" title="Rimuovi" data-id="' + escHtml(p.accountId) + '">\xd7</button>';
      chip.querySelector('.tmc-chip-remove').addEventListener('click', function() {
        removePlayer(p.accountId);
      });
      container.appendChild(chip);
    });
  }

  function updateRunButton() {
    document.getElementById('run-btn').disabled = state.players.length < 2 || !state.selectedCampaign;
  }

  // ── Confronto ────────────────────────────────────────────────────────────
  async function runCompare() {
    hideError();
    hideResults();
    showLoading(true);
    try {
      var campaignData = await ajaxGet({ action: 'tm_get_campaign', id: state.selectedCampaign });
      if (!campaignData.success) throw new Error('Errore campagna: ' + JSON.stringify(campaignData.data));

      var cd       = campaignData.data;
      var groupUid = cd.leaderboarduid;
      var maps     = (cd.playlist || []).map(function(m, i) {
        return { mapUid: m.mapUid || '', mapId: m.mapId || '', name: m.name || ('Map ' + (i + 1)), groupUid: groupUid };
      });
      if (!maps.length) throw new Error('Nessuna mappa trovata');

      var mapsPayload       = maps.map(function(m) { return { mapUid: m.mapUid, mapId: m.mapId, groupUid: m.groupUid }; });
      var accountIdsPayload = state.players.map(function(p) { return p.accountId; });

      // Invia come form urlencoded — WordPress legge da $_POST senza consumare php://input
      var formData = new URLSearchParams();
      formData.append('action',     'tm_player_records');
      formData.append('nonce',      window.tmCompareConfig.nonce);
      formData.append('maps',       JSON.stringify(mapsPayload));
      formData.append('accountIds', JSON.stringify(accountIdsPayload));
      var r = await fetch(window.tmCompareConfig.ajaxUrl, {
        method: 'POST', credentials: 'same-origin', body: formData,
      }).then(function(res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); });
      if (!r.success) throw new Error('Errore tempi: ' + JSON.stringify(r.data));

      // Struttura risposta: { mapUid: { accountId: time_ms | null } }
      var timeIndex = {};
      maps.forEach(function(m) { timeIndex[m.mapUid] = {}; });
      Object.entries(r.data).forEach(function(kv) {
        var mapUid    = kv[0];
        var playerMap = kv[1]; // { accountId: time | null }
        if (!timeIndex[mapUid]) timeIndex[mapUid] = {};
        Object.entries(playerMap).forEach(function(pv) {
          var aid = pv[0];
          var t   = pv[1];
          if (aid && t !== null && t !== undefined) timeIndex[mapUid][aid] = t;
        });
      });

      renderResults(maps, cd.name || 'Campagna', timeIndex);
    } catch(err) {
      showError('Errore: ' + err.message);
      console.error('[TM Compare]', err);
    } finally {
      showLoading(false);
    }
  }

  // ── Rendering risultati (tabella invertita: player = righe, mappe = colonne) ─
  function renderResults(maps, campaignName, timeIndex) {
    var box = document.getElementById('results-box');
    var totals = {};
    state.players.forEach(function(p) { totals[p.accountId] = 0; });

    // Header: colonna player + una colonna per ogni mappa
    var headerCols = maps.map(function(m, idx) {
      return '<th class="map-col"><span class="tmc-track-num">#' + String(idx + 1).padStart(2, '0') + '</span>' +
             '<span class="tmc-track-name">' + escHtml(m.name) + '</span></th>';
    }).join('');

    // Ogni riga = un player
    var rows = state.players.map(function(player) {
      var cells = maps.map(function(map) {
        var t = timeIndex[map.mapUid] && timeIndex[map.mapUid][player.accountId];
        if (t === null || t === undefined) return '<td><span class="tmc-time no-time">\u2013</span></td>';
        
        totals[player.accountId] += t;
        
        // Trova best/worst tra tutti i player su questa mappa
        var allTimes = state.players.map(function(p) {
          return timeIndex[map.mapUid] && timeIndex[map.mapUid][p.accountId];
        }).filter(function(x) { return x !== null && x !== undefined; });
        
        var minT = allTimes.length ? Math.min.apply(null, allTimes) : null;
        var maxT = allTimes.length > 1 ? Math.max.apply(null, allTimes) : null;
        var isBest  = allTimes.length > 1 && t === minT;
        var isWorst = allTimes.length > 1 && t === maxT;
        var cls = isBest ? 'best' : (isWorst ? 'worst' : '');
        var delta = (!isBest && minT !== null) ? '<div class="tmc-delta">' + formatDelta(t - minT) + '</div>' : '';
        
        return '<td><div class="tmc-time ' + cls + '">' + formatTime(t) + '</div>' + delta + '</td>';
      }).join('');

      return '<tr>' +
        '<td class="player-name-cell">' +
          '<span class="tmc-ph-dot" style="background:' + player.color + '"></span>' +
          '<span class="tmc-player-name">' + escHtml(player.name) + '</span>' +
        '</td>' +
        cells +
      '</tr>';
    }).join('');

    // Footer: totali
    var totalCells = state.players.map(function(p) {
      var t = totals[p.accountId];
      if (!t) return '<tr><td class="player-name-cell"><span class="tmc-player-name">' + escHtml(p.name) + '</span></td>' +
        '<td colspan="' + maps.length + '" class="total-time">\u2013</td></tr>';
      
      var allTotals = state.players.map(function(x) { return totals[x.accountId]; }).filter(function(x) { return x > 0; });
      var minTotal = Math.min.apply(null, allTotals);
      var isBest = t === minTotal;
      
      return '<tr><td class="player-name-cell"><span class="tmc-player-name">' + escHtml(p.name) + '</span></td>' +
        '<td colspan="' + maps.length + '" class="total-time ' + (isBest ? 'best' : '') + '">' + formatTime(t) + '</td></tr>';
    }).join('');

    box.innerHTML =
      '<div class="tmc-results-header">' +
        '<span class="tmc-section-title">Risultati</span>' +
        '<span class="tmc-campaign-badge">' + escHtml(campaignName) + '</span>' +
      '</div>' +
      '<div class="tmc-table-wrap">' +
        '<table class="tmc-table">' +
          '<thead><tr><th class="player-col">Player</th>' + headerCols + '</tr></thead>' +
          '<tbody>' + rows + '</tbody>' +
          '<tfoot>' + totalCells + '</tfoot>' +
        '</table>' +
      '</div>';

    box.classList.add('visible');
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }


  // ── Boot ─────────────────────────────────────────────────────────────────
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
