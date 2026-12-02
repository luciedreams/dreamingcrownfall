    // The app's own Rival Kingdoms page (0.19.0). Same way in as the new achievements page: turned
    // into source text and run in the page of the /rival-kingdoms/ frame by rkOverhaulBoot, so it
    // must not use anything from outside its own body. One overview instead of the game's long
    // column: the duel of the kingdoms with where the points come from, the accounts of whoever
    // uses this app (each asked with its own sign-in, see dcf:rk:mine in main.js), both prize
    // rankings side by side, the Crown captures, the rules in short and the past weeks.
    // Data: /api/rival-kingdoms, the request the game's page makes (?weekKey for a past week,
    // ?beforeAt&beforeId for older captures, ?color&offset for more ranks of one kingdom).
    function rkOverhaulApp() {
        const root = document.getElementById('dcf-rk-root');
        if (!root || root.__rk) return;
        root.__rk = true;
        const KINGDOMS = {
            red: { name: 'Embercourt', fill: '#ff868a', crest: '♨' },
            blue: { name: 'Tidemark', fill: '#82caff', crest: '≋' },
            orange: { name: 'Copperreach', fill: '#ffad71', crest: '▥' },
            yellow: { name: 'Sunspire', fill: '#ffe278', crest: '☀' },
            green: { name: 'Alderwatch', fill: '#82eaa8', crest: '❦' },
            purple: { name: 'Starveil', fill: '#d2a8ff', crest: '✧' },
        };
        const kd = c => KINGDOMS[c] || { name: String(c || '?'), fill: '#b8c2d0', crest: '◆' };
        const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const num = v => new Intl.NumberFormat('en-US').format(Number(v) || 0);
        const compact = v => { const n = Number(v) || 0; return n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : num(n); };
        const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v);
        const time = ms => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
        const day = ms => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(ms));
        const dayTime = ms => {
            const d = new Date(ms), now = new Date();
            const same = d.toDateString() === now.toDateString();
            const y = new Date(now); y.setDate(now.getDate() - 1);
            return (same ? 'Today' : d.toDateString() === y.toDateString() ? 'Yesterday' : day(ms)) + ' ' + time(ms);
        };
        const span = ms => {
            ms = Math.max(0, ms);
            const m = Math.floor(ms / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24);
            return d ? `${d}d ${h % 24}h` : h ? `${h}h ${m % 60}m` : `${m}m`;
        };
        const crestHtml = c => `<span class="rk-crest" style="--k:${kd(c).fill}">${kd(c).crest}</span>`;
        const kName = c => `<span class="rk-kname" style="--k:${kd(c).fill}">${crestHtml(c)}${esc(kd(c).name)}</span>`;
        const ICON = {
            diamonds: '/assets/widgets/metric-icons/diamonds.svg', gold: '/assets/widgets/metric-icons/gold.svg',
            emerald: '/assets/widgets/metric-icons/emerald.svg', ruby: '/assets/widgets/metric-icons/ruby.svg',
            sapphire: '/assets/widgets/metric-icons/sapphire.svg', topaz: '/assets/widgets/metric-icons/topaz.svg',
        };
        const prizeHtml = (p, full) => {
            if (!p) return '<span class="rk-mute">–</span>';
            const keys = full ? ['diamonds', 'gold', 'emerald', 'ruby', 'sapphire', 'topaz'] : ['diamonds', 'gold'];
            const parts = keys.filter(k => Number(p[k]) > 0).map(k => `<span class="rk-cur" title="${num(p[k])} ${k}"><img src="${ICON[k]}" alt="">${full ? num(p[k]) : compact(p[k])}</span>`);
            return parts.length ? parts.join('') : '<span class="rk-mute">–</span>';
        };
        const gemsTitle = p => p ? ['diamonds', 'gold', 'emerald', 'ruby', 'sapphire', 'topaz'].filter(k => Number(p[k]) > 0).map(k => `${num(p[k])} ${k}`).join(' · ') : '';

        const st = { board: null, weekKey: new URLSearchParams(location.search).get('weekKey') || '', mine: null,
            older: [], moreOlder: false, extra: new Map(), loading: false, error: '', timer: 0 };
        const app = (() => { try { return window.top && window.top.dcfApp; } catch (e) { return null; } })();

        async function getJson(params) {
            const q = new URLSearchParams(params);
            const r = await fetch('/api/rival-kingdoms' + (String(q) ? '?' + q : ''), { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(8000) });
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
        }
        // The answer lists the ranks of every kingdom; when one kingdom fills a whole page, the
        // rest comes per kingdom (?color&offset, like the game's own "more" button).
        async function fullEntries(board, base) {
            const entries = (board.prizes && board.prizes.entries) || [];
            const out = [...entries];
            for (const k of (board.week && board.week.kingdoms) || []) {
                let have = entries.filter(e => e.color === k.color).length;
                const page = have;
                if (page < 50) continue;
                for (let guard = 0; guard < 20; guard++) {
                    const more = await getJson({ ...base, color: k.color, offset: String(have) }).catch(() => null);
                    const got = ((more && more.prizes && more.prizes.entries) || []).filter(e => e.color === k.color);
                    out.push(...got);
                    have += got.length;
                    if (got.length < page) break;
                }
            }
            return out;
        }
        async function load(quiet) {
            if (st.loading) return;
            st.loading = true;
            if (!quiet) { st.error = ''; paint(); }
            const base = st.weekKey ? { weekKey: st.weekKey } : {};
            try {
                const board = await getJson(base);
                board.allEntries = await fullEntries(board, base);
                st.board = board;
                st.moreOlder = st.older.length ? st.moreOlder : !!board.moreCaptures;
                st.error = '';
            } catch (e) {
                st.error = st.board ? 'Could not refresh: ' + e.message : 'Standings are not available right now (' + e.message + ').';
            }
            try {
                if (app && typeof app.rkMine === 'function') st.mine = await app.rkMine(st.weekKey);
            } catch (e) { /* keeps the last list */ }
            st.loading = false;
            paint();
        }
        async function loadOlder() {
            const all = [...((st.board && st.board.captures) || []), ...st.older];
            const last = all[all.length - 1];
            if (!last) return;
            try {
                const d = await getJson({ ...(st.weekKey ? { weekKey: st.weekKey } : {}), beforeAt: String(last.atMs), beforeId: last.id });
                const seen = new Set(all.map(c => c.id));
                st.older.push(...(d.captures || []).filter(c => !seen.has(c.id)));
                st.moreOlder = !!d.moreCaptures;
            } catch (e) { st.error = 'Older captures could not be loaded: ' + e.message; }
            paint();
        }

        // ---------------------------------------------------------------- sections
        function heroHtml(b) {
            const w = b.week;
            const now = Date.now();
            let state = '';
            if (w.state === 'live') state = `<span class="rk-state rk-state--live"><i></i>Live · ends in ${span(w.endsAtMs - now)}</span>`;
            else if (w.state === 'final') state = '<span class="rk-state">Final standings</span>';
            else state = `<span class="rk-state">${esc(w.state || '')}</span>`;
            const back = st.weekKey ? '<button type="button" class="rk-btn" data-rk="current">← This week</button>' : '';
            return `<header class="rk-hero">
                <div><h1>Rival Kingdoms</h1><p>${day(w.startsAtMs)} – ${day(w.endsAtMs)} · ends ${dayTime(w.endsAtMs)}</p></div>
                <div class="rk-hero__r">${state}${back}<button type="button" class="rk-btn" data-rk="reload" title="Load the standings again">↻</button>
                <small>Updated ${time(b.asOfMs || now)}</small></div></header>`;
        }
        function duelHtml(b) {
            const ks = [...b.week.kingdoms].sort((x, y) => x.rank - y.rank || y.score - x.score);
            const br = new Map((b.scoreBreakdown || []).map(x => [x.color, x]));
            const king = b.king;
            const mineColors = new Set((st.mine || []).map(m => m.viewer && m.viewer.assignment && m.viewer.assignment.color).filter(Boolean));
            const parts = c => { const x = br.get(c) || {}; return [['Tiles', x.tilePoints], ['Reign', x.reignPoints], ['Captures', x.capturePoints]]; };
            const rp = king ? Math.floor((Date.now() - king.reignAtMs) / 1800000) : 0;
            const kingLine = king ? `<p class="rk-king">👑 <b style="color:${kd(king.color).fill}">${esc(king.name)}</b> holds the Crown for ${kName(king.color)} · reigning ${span(Date.now() - king.reignAtMs)}`
                + (b.week.state === 'live' ? ` · <b>${rp}</b> reign point${rp === 1 ? '' : 's'} so far` : '') + '</p>' : '';
            if (ks.length === 2) {
                const [a, c] = ks;
                const total = Math.max(1, a.score + c.score);
                const side = (k, right) => {
                    const leader = k.rank === 1 && k.score !== (right ? a : c).score;
                    return `<div class="rk-duel__side${right ? ' is-r' : ''}${mineColors.has(k.color) ? ' is-mine' : ''}" style="--k:${kd(k.color).fill}">
                        <div class="rk-duel__name">${crestHtml(k.color)}<span>${esc(kd(k.color).name)}</span>${leader ? '<em>leading</em>' : ''}</div>
                        <b class="rk-duel__score">${num(k.score)}</b>
                        <ul class="rk-parts">${parts(k.color).map(([l, v]) => `<li><span>${l}</span><b>${num(v)}</b></li>`).join('')}</ul></div>`;
                };
                return `<section class="rk-card rk-duel">${side(a, false)}<div class="rk-duel__mid"><span>${signed(a.score - c.score).replace('±', '')}</span><small>lead</small></div>${side(c, true)}
                    <div class="rk-duel__bar"><i style="--k:${kd(a.color).fill};width:${(a.score / total * 100).toFixed(2)}%"></i><i style="--k:${kd(c.color).fill}"></i></div>${kingLine}</section>`;
            }
            const max = Math.max(1, ...ks.map(k => k.score));
            return `<section class="rk-card"><div class="rk-multi">${ks.map(k => `<div class="rk-multi__row${mineColors.has(k.color) ? ' is-mine' : ''}" style="--k:${kd(k.color).fill}">
                <span class="rk-rank">#${k.rank}</span>${kName(k.color)}<div class="rk-multi__bar"><i style="width:${(k.score / max * 100).toFixed(1)}%"></i></div><b>${num(k.score)}</b>
                <small>${parts(k.color).map(([l, v]) => `${l} ${num(v)}`).join(' · ')}</small></div>`).join('')}</div>${kingLine}</section>`;
        }
        function mineHtml(b) {
            const list = st.mine;
            if (!list) return '';
            if (!list.length) return '';
            const entries = new Map((b.allEntries || []).map(e => [e.playerId, e]));
            const live = b.week.state === 'live';
            const rows = list.map(m => {
                const v = m.viewer, e = entries.get(m.playerId);
                const col = (v && v.assignment && v.assignment.color) || (e && e.color) || null;
                const sc = (v && v.score) || e || null;
                const tiles = sc ? Number(sc.tiles) || 0 : 0;
                const net = sc ? (Number(sc.tilePoints) || 0) + (Number(sc.reignPoints) || 0) + (Number(sc.capturePoints) || 0) : 0;
                const prize = (v && v.prize) || (e ? { rank: e.rank, prize: e.prize } : null);
                let note = '';
                if (m.error && !v) note = 'Could not ask this account';
                else if (!col) note = live ? 'No kingdom yet · play a qualifying tile to join' : 'Not in a kingdom that week';
                else if (tiles < 10) note = `${10 - tiles} more tile${10 - tiles === 1 ? '' : 's'} to qualify for prizes`;
                else if (live && v) note = v.nextTilePoint ? `${v.nextTilePoint} tile${v.nextTilePoint === 1 ? '' : 's'} to the next point today` : 'Daily tile points complete';
                const avatar = m.avatar ? `<img class="rk-ava" src="${esc(m.avatar)}" alt="">` : '<span class="rk-ava"></span>';
                return `<li class="rk-acc" style="--k:${col ? kd(col).fill : '#5b6474'}">
                    ${avatar}<div class="rk-acc__who"><b>${esc(m.name || '?')}</b><span>${col ? kName(col) : '<span class="rk-mute">–</span>'}</span></div>
                    <div class="rk-acc__n"><small>Rank</small><b>${prize && prize.rank ? '#' + prize.rank : '–'}</b></div>
                    <div class="rk-acc__n"><small>Points</small><b>${col ? num(net) : '–'}</b></div>
                    <div class="rk-acc__n"><small>Tiles</small><b>${col ? num(tiles) : '–'}</b></div>
                    <div class="rk-acc__parts">${col && sc ? `<span>Tile points <b>${num(sc.tilePoints)}</b></span><span>Reign <b>${num(sc.reignPoints)}</b></span><span>Captures <b>${signed(Number(sc.capturePoints) || 0)}</b></span>` : ''}</div>
                    <div class="rk-acc__prize" title="${esc(prize ? gemsTitle(prize.prize) : '')}">${prize ? prizeHtml(prize.prize, true) : ''}</div>
                    ${note ? `<p class="rk-acc__note">${esc(note)}</p>` : ''}</li>`;
            }).join('');
            return `<section class="rk-card rk-span"><h2>Your accounts</h2><ul class="rk-accs">${rows}</ul></section>`;
        }
        function rankingsHtml(b) {
            const own = new Set((st.mine || []).map(m => m.playerId));
            const pz = b.prizes || {};
            const teams = new Map((pz.teams || []).map(t => [t.color, t]));
            const ks = [...b.week.kingdoms].sort((x, y) => x.rank - y.rank);
            const when = pz.phase === 'final' ? 'Final prizes' : pz.atMs ? `Projected prizes, as of the ${time(pz.atMs)} Crown capture` : 'Projected prizes appear after the first Crown capture';
            const cols = ks.map(k => {
                const t = teams.get(k.color);
                const list = (b.allEntries || []).filter(e => e.color === k.color).sort((x, y) => x.rank - y.rank || y.net - x.net);
                const rows = list.map(e => `<tr class="${own.has(e.playerId) ? 'is-own' : ''}" title="${esc(`Tiles ${e.tiles} · tile points ${e.tilePoints} · reign ${e.reignPoints} · captures ${e.capturePoints}\n${gemsTitle(e.prize)}`)}">
                    <td class="rk-r">${e.rank}</td><td class="rk-nm">${esc(e.name)}</td><td>${num(e.tiles)}</td><td class="rk-net">${num(e.net)}</td><td class="rk-pz">${prizeHtml(e.prize, false)}</td></tr>`).join('');
                return `<div class="rk-rank-col" style="--k:${kd(k.color).fill}">
                    <div class="rk-rank-head">${kName(k.color)}${t && t.won ? '<em>wins</em>' : ''}</div>
                    <div class="rk-pool">${t ? `<span>Pool</span>${prizeHtml({ diamonds: t.diamonds, gold: t.gold }, true)}<small>${num(t.participants)} qualified</small>` : '<small>No pool yet</small>'}</div>
                    <div class="rk-tablewrap"><table><thead><tr><th>#</th><th>Player</th><th>Tiles</th><th>Points</th><th>Prize</th></tr></thead>
                    <tbody>${rows || '<tr><td colspan="5" class="rk-mute">Nobody has 10 tiles yet.</td></tr>'}</tbody></table></div></div>`;
            }).join('');
            return `<section class="rk-card rk-span"><h2>Rankings &amp; prizes <small>${esc(when)}</small></h2><div class="rk-ranks" style="--n:${ks.length}">${cols}</div></section>`;
        }
        function capturesHtml(b) {
            const all = [...(b.captures || []), ...st.older];
            const rows = all.map(c => {
                const ally = c.captorColor === c.outgoingColor;
                const bits = [];
                bits.push(`reign ${span(c.reignMs)}`);
                if (!ally) bits.push(`toll Ø ${Math.round(Number(c.averageToll) * 10) / 10}`);
                if (c.relays) bits.push(`relay +${c.relays}`);
                if (c.celebrationReveals != null) bits.push('Royal Celebration');
                return `<li class="${ally ? 'is-ally' : ''}"><time>${dayTime(c.atMs)}</time>
                    <span class="rk-cap"><b style="color:${kd(c.captorColor).fill}">${crestHtml(c.captorColor)}${esc(c.captor)}</b> <i>took the Crown from</i> <b style="color:${kd(c.outgoingColor).fill}">${esc(c.outgoing)}</b>${ally ? ' <em>ally</em>' : ''}<small>${bits.join(' · ')}</small></span>
                    <span class="rk-pts${c.points < 0 ? ' is-neg' : ''}" style="--k:${kd(c.captorColor).fill}">${signed(c.points)}</span></li>`;
            }).join('');
            const more = st.moreOlder ? '<button type="button" class="rk-btn rk-more" data-rk="older">Older captures</button>' : '';
            return `<section class="rk-card"><h2>Crown captures</h2>${rows ? `<ol class="rk-caps">${rows}</ol>${more}` : '<p class="rk-mute">No Crown captures yet.</p>'}</section>`;
        }
        function rulesHtml(b) {
            // The rules as the game's page states them (rival-kingdoms "How to play"), in short.
            const reset = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(new Date(b.week.startsAtMs));
            return `<section class="rk-card rk-rules"><h2>How it works</h2>
                <p>Play as usual: your first qualifying tile of the week puts you in a random kingdom. Your Kingdom Points count for your own rank and for your kingdom. A week runs Sunday to Sunday, midnight US Eastern (${reset} your time).</p>
                <table class="rk-pointtab"><tbody>
                    <tr><td>Tiles</td><td><b>+1</b> per 10 qualifying tiles, at most <b>12</b> a day (new day at ${reset} your time)</td></tr>
                    <tr><td>Reign</td><td><b>+1</b> per full 30 minutes in one reign; a new reign starts at zero</td></tr>
                    <tr><td>Capture a rival King</td><td><b>+8</b>, then <b>+1</b> per full 5 of their average toll above 0, <b>−1</b> per full 3 below 0 (toll 25 → +13)</td></tr>
                    <tr><td>Capture an ally</td><td><b>−4</b> for you and your kingdom</td></tr>
                    <tr><td>Rebel Relay</td><td><b>+1</b> on a rival capture for each active Rebellion of another member of your kingdom</td></tr>
                    <tr><td>Royal Celebration</td><td>after protection, the next 10 tile reveals: rival captures <b>+5</b> extra, ally captures cost <b>0</b>; then one point per reveal back to normal</td></tr>
                </tbody></table>
                <p><b>Prizes:</b> finish <b>10</b> qualifying tiles in the week to qualify (tiles past the daily cap still count for this). Every kingdom gets a prize pool, the winner the bigger one, shared out by your rank in your kingdom. The King tile shows your capture estimate.</p></section>`;
        }
        function historyHtml(b) {
            const h = b.history || [];
            if (!h.length) return `<section class="rk-card rk-span"><h2>Past weeks</h2><p class="rk-mute">Finished weeks will appear here${b.week && b.week.state === 'live' ? `, the first after ${day(b.week.endsAtMs)}` : ''}.</p></section>`;
            const totals = new Map();
            for (const w of h) for (const t of w.kingdoms || []) {
                if (w.state !== 'final') continue;
                const r = totals.get(t.color) || { games: 0, wins: 0, points: 0 };
                r.games++; r.points += t.score; if (t.rank === 1 && t.score > 0) r.wins++;
                totals.set(t.color, r);
            }
            const weeks = h.map(w => `<button type="button" class="rk-week${w.weekKey === st.weekKey ? ' is-on' : ''}" data-rk-week="${esc(w.weekKey)}">
                <span>${day(w.startsAtMs)} – ${day(w.endsAtMs)}</span>${[...(w.kingdoms || [])].sort((x, y) => x.rank - y.rank).map(t => `<b style="color:${kd(t.color).fill}">${kd(t.color).crest} ${num(t.score)}${t.rank === 1 ? ' 👑' : ''}</b>`).join('')}</button>`).join('');
            const rec = [...totals].map(([c, r]) => `<li>${kName(c)} <span>${r.wins}/${r.games} won · Ø ${num(Math.round(r.points / r.games))} points</span></li>`).join('');
            return `<section class="rk-card rk-span"><h2>Past weeks</h2><div class="rk-weeks">${weeks}</div>${rec ? `<ul class="rk-records">${rec}</ul>` : ''}</section>`;
        }

        function paint() {
            const b = st.board;
            const err = st.error ? `<p class="rk-err">${esc(st.error)}</p>` : '';
            if (!b) { root.innerHTML = `<div class="rk">${err || '<p class="rk-mute rk-wait">Loading the kingdoms …</p>'}</div>`; return; }
            if (!b.week) {
                root.innerHTML = `<div class="rk"><header class="rk-hero"><div><h1>Rival Kingdoms</h1><p>Between weeks – the next one starts on Sunday.</p></div></header>${err}<div class="rk-grid">${rulesHtml({ week: { startsAtMs: Date.now() } })}${historyHtml(b)}</div></div>`;
                return;
            }
            const scroll = root.scrollTop;
            const tableScroll = [...root.querySelectorAll('.rk-tablewrap')].map(x => x.scrollTop);
            root.innerHTML = `<div class="rk">${heroHtml(b)}${err}${duelHtml(b)}<div class="rk-grid">${mineHtml(b)}${rankingsHtml(b)}${capturesHtml(b)}${rulesHtml(b)}${historyHtml(b)}</div></div>`;
            root.scrollTop = scroll;
            root.querySelectorAll('.rk-tablewrap').forEach((x, i) => { if (tableScroll[i]) x.scrollTop = tableScroll[i]; });
        }

        root.addEventListener('click', e => {
            const t = e.target.closest('[data-rk], [data-rk-week]');
            if (!t) return;
            const wk = t.getAttribute('data-rk-week');
            const act = t.getAttribute('data-rk');
            if (wk != null || act === 'current') {
                st.weekKey = wk && wk !== st.weekKey ? wk : '';
                st.older = []; st.moreOlder = false;
                try { const u = new URL(location.href); if (st.weekKey) u.searchParams.set('weekKey', st.weekKey); else u.searchParams.delete('weekKey'); history.replaceState(null, '', u); } catch (err) {}
                st.board = null; load();
            } else if (act === 'reload') load();
            else if (act === 'older') loadOlder();
        });
        // Live: every minute while the page is in sight; a past week does not change.
        st.timer = setInterval(() => { if (!document.hidden && !st.weekKey) load(true); }, 60000);
        document.addEventListener('visibilitychange', () => { if (!document.hidden && !st.weekKey && st.board && Date.now() - (st.board.asOfMs || 0) > 60000) load(true); });
        paint();
        load();
    }
