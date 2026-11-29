// Home: Übersicht aller Accounts in einem eigenen Tab, links in der Tab-Leiste. Gibt es nur ab
// zwei Accounts — mit einem bliebe die Übersicht eine Kopie der Kopfzeile des Spiels.
// Daten holt jeder Spiel-Tab selbst (Seitenkontext = Cookie seiner Partition): solange Home zu sehen
// ist alle 30 s, sonst alle 60 s im Hintergrund — damit Home beim Wechsel sofort mit Zahlen dasteht
// (sonst blendeten leere Karten auf und „Today“ schob die Quest-Tabelle nach, Aufnahme 17.10.).
//   Kopfzeile des Spiels  → Tickets und ihr Status („Earning …“ / „Inactive …“), live vom Socket
//   /api/stats/me         → Punkte, Gold, VIP, Thron-Werte der Episode
//   /api/king/beverages/me → Diamanten (balances.diamonds)
//   window.__dcfGems      → Edelsteine (holt der Spiel-Tab selbst, mlf/header/gemstones.js)
//   /api/dailies          → Quests (erledigt/abholbar, dazu jede einzeln mit Fortschritt für die
//                           Quest-Tabelle) und Daily Items (abholbar), Regeln wie in der Spiel-Ebene
// King: aus dem Snapshot des Notifiers (alle 15 s).
// Mit Settings › Stats dazu „Today“ der öffentlichen MarbleMind-Seite (stats.js, nur solange Home zu sehen ist).

const path = require('path');
const { WebContentsView, ipcMain } = require('electron');
const { pageUp, runInPage, keepKnown } = require('./page-js');

const EVERY_MS = 30 * 1000;
const BACKGROUND_MS = 60 * 1000;

const COLLECT_JS = `(async () => {
    const cell = (r) => document.querySelector('[data-role="metric-cell"][data-metric-role="' + r + '"]');
    const t = cell('tickets');
    const s = document.querySelector('[data-role="session-cell"] [data-role="socket"]') || document.querySelector('[data-role="socket"]');
    const tickets = Number(String(t?.querySelector('[data-role="tickets"]')?.textContent || '').replace(/[^0-9]/g, '')) || null;
    const j = (p) => fetch(p, { credentials: 'same-origin', headers: { accept: 'application/json' } })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [stats, bev, daily, vipMe] = await Promise.all([j('/api/stats/me'), j('/api/king/beverages/me'), j('/api/dailies'), j('/api/vip/me')]);
    const quests = Array.isArray(daily?.quests?.quests) ? daily.quests.quests : [];
    const items = Array.isArray(daily?.dailyItems?.items) ? daily.dailyItems.items : [];
    return {
        tickets,
        ticketStatus: String(s?.textContent || '').trim(),
        points: stats?.current?.currentPoints ?? null,
        gold: stats?.current?.currentGold ?? null,
        // VIP aus /api/vip/me: /api/stats/me hinkt dort hinterher (MarbleClownFall 27.11.: stats/me 0, vip/me 1).
        vip: vipMe?.vipPoints ?? stats?.current?.vipPoints ?? null,
        kingMinutes: stats?.episode?.totalTimeAsKingMinutes ?? null,
        throneCaptures: stats?.episode?.throneCaptures ?? null,
        diamonds: bev?.balances?.diamonds ?? null,
        // Abruf gescheitert (5xx): null = „nicht bekommen“, Home behält den letzten Stand (keepKnown).
        quests: !daily ? null : {
            total: quests.length,
            done: quests.filter((q) => q.complete === true).length,
            claimable: quests.filter((q) => q.complete === true && q.claimState !== 'claimed' && q.claimState !== 'pending').length,
            // Quests sind auf allen Accounts dieselben (gleiche definitionId + target), nur Fortschritt
            // und Abholstand unterscheiden sich — Home legt sie danach zu einer Tabelle zusammen.
            list: quests.map((q) => ({
                id: String(q.definitionId || q.instanceId || q.title || ''),
                title: q.title || 'Quest',
                difficulty: String(q.difficulty || '').toLowerCase(),
                progress: Number(q.progress) || 0,
                target: Number(q.target) || 1,
                complete: q.complete === true,
                claimed: q.claimState === 'claimed',
            })),
        },
        items: !daily ? null : {
            total: items.length,
            claimable: items.filter((i) => i.status !== 'claimed' && i.status !== 'locked').length,
        },
        resetAtMs: Number(daily?.questsResetAtMs) || null,
        // Edelsteine (Spiel v1.0.1) holt der Tab selbst (mlf/header/gemstones.js) — nur ablesen.
        gems: window.__dcfGems && window.__dcfGems.values ? window.__dcfGems.values : null,
    };
})()`;

module.exports = function createHome({ win, views, label, stats, kingNow, onSelect }) {
    const view = new WebContentsView({ webPreferences: {
        preload: path.join(__dirname, 'home-preload.js'), contextIsolation: true, sandbox: true,
    } });
    view.setBackgroundColor('#00000000');   // durchsichtig: ohne Bild scheint der Fenstergrund (Schleierfarbe) durch
    view.webContents.loadFile(path.join(__dirname, 'home.html'));
    view.setVisible(false);
    win.contentView.addChildView(view);

    const data = new Map(); // view-Eintrag → { at, ...Werte }
    let timer = null, shown = false;

    const available = () => views.length >= 2;
    // Im Hintergrund: Werte und MarbleMind-„Today“ warm halten (nur wenn es Home überhaupt gibt).
    setInterval(() => { if (!shown && available()) collect(); }, BACKGROUND_MS);
    setTimeout(() => { if (available()) collect(); }, 20000);
    const warmStats = () => stats?.want('home-bg', available());
    setInterval(warmStats, BACKGROUND_MS);
    setTimeout(warmStats, 20000);

    function snapshot() {
        const k = kingNow();
        return {
            king: k ? { name: k.name, since: k.since, npc: !!k.npc, mine: k.npc ? -1 : views.findIndex((v) => v.playerId && v.playerId === k.playerId) } : null,
            stats: stats?.data() || null,
            accounts: views.map((v, i) => ({
                index: i,
                name: label(v),
                avatar: v.avatar || '',
                guest: v.guest,
                loading: !v.ready,   // bis main.js den Tab für bereit hält, nicht bis zum load-Ereignis
                ...(data.get(v) || {}),
            })),
        };
    }
    function push() {
        if (!view.webContents.isDestroyed()) view.webContents.send('home:state', snapshot());
    }

    async function collect() {
        await Promise.all(views.map(async (v) => {
            const wc = v.view.webContents;
            if (v.guest || !pageUp(wc)) return;   // auch während die Seite noch „lädt“ (page-js.js)
            const d = await runInPage(wc, COLLECT_JS);
            if (d) data.set(v, { ...keepKnown(data.get(v), d), at: Date.now() });
        }));
        push();
    }

    function setVisible(on) {
        shown = on;
        view.setVisible(on);
        stats?.want('home', on);
        clearInterval(timer);
        timer = null;
        if (on) {
            push();          // was schon da ist, sofort
            collect();
            timer = setInterval(collect, EVERY_MS);
        }
    }

    // Für den Wechsel zu Home (main.js transition): Werte holen, solange der Schleier noch deckt, damit
    // die Karten nicht leer aufblenden. Nur wenn nichts da oder älter als 30 s; höchstens maxMs.
    function ensure(maxMs = 1200) {
        const newest = Math.max(0, ...[...data.values()].map((d) => d.at || 0));
        if (Date.now() - newest < EVERY_MS) return Promise.resolve();
        return Promise.race([collect(), new Promise((r) => setTimeout(r, maxMs))]);
    }

    ipcMain.handle('home:state', () => snapshot());
    ipcMain.on('home:select', (_e, i) => onSelect(Number(i)));
    ipcMain.on('home:refresh', () => { if (shown) { collect(); stats?.refresh(); } });
    // Klick auf „Today“/Droughts: Stats-Tab, passende Unterseite der öffentlichen Seite.
    ipcMain.on('home:stats', (_e, tab) => onSelect(-2, typeof tab === 'string' ? tab : undefined));

    return { view, available, setVisible, push, ensure, forget: (v) => data.delete(v) };
};
