// DreamingCrownfall: Marble Crownfall als Desktop-App (hervorgegangen aus MarbleLuceFall), mehrere Accounts in Tabs,
// Systembenachrichtigungen und MLF-Fenstern als eigene Systemfenster.
//
// Jeder Tab ist ein Account mit eigener Sitzung (Partition, wie ein Browser-Container) und läuft
// durchgehend; sichtbar ist immer nur einer, die anderen zeichnen nicht (das Spiel pausiert bei
// document.hidden nur die Grafik, Socket und Tickets laufen weiter).
// Die Spiel-Ebene (src/mlf/, abgespalten von MarbleLuceFall 6.59.1, game-source.js) läuft wie mit
// Tampermonkey vor den Seitenskripten in jedem Frame (preload.js); App-Funktionen im Seitenkontext
// stehen in app-layer.js.

const { app, BaseWindow, BrowserWindow, WebContentsView, Tray, Menu, ipcMain, session, shell, nativeImage, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const gameSource = require('./game-source.js');
const startNotifier = require('./notify.js');
const startUpdater = require('./updater.js');
const startUpdateLock = require('./update-lock.js');
const loadAddons = require('./addons.js');
const autostart = require('./autostart.js');
const appSettings = require('./app-settings.js');
const startDiscord = require('./discord.js');
const startVitals = require('./vitals.js');
const initPerfReport = require('./perf-report.js');
const createHome = require('./home.js');
const windowState = require('./window-state.js');
const startShortcuts = require('./shortcuts.js');
const createHud = require('./hud.js');
const createStats = require('./stats.js');
const createWiki = require('./wiki.js');
const startTabStatus = require('./tab-status.js');
const createOverlay = require('./overlay.js');
const startContextMenu = require('./context-menu.js');
const createEscMenu = require('./esc-menu.js');
const tooltip = require('./tooltip.js');
const createServerWatch = require('./server-watch.js');
const openLogin = require('./login.js');
const startAccountSettings = require('./account-settings.js');
const createBadge = require('./badge.js');
const createToasts = require('./toast.js');
const { runInPage } = require('./page-js.js');
const { pathToFileURL } = require('url');

const START_URL = 'https://marblecrownfall.com/';
const TAB_BAR_HEIGHT = 62;   // Account-Rahmen (Unit-Frames) seit 0.7.0, vorher 36 px Tabs
const ICON = path.join(__dirname, 'assets', 'icon.png');
const TRAY_ICON = path.join(__dirname, 'assets', 'tray.png');

// Testprofil (eigene Sitzungen, eigene Einzelinstanz): DCF_PROFILE=<ordner> electron .
if (process.env.DCF_PROFILE) app.setPath('userData', path.resolve(process.env.DCF_PROFILE));
app.setName('DreamingCrownfall');
// Sichtbarer Name: die Testumgebung (dcf-test, DCF_PROFILE) heißt in Titeln und im Tray „Dev Edition“,
// damit sie neben der installierten App nicht zu verwechseln ist. app.setName bleibt — daran hängt der
// Schlüssel, mit dem die Logins im Profil verschlüsselt sind.
const EDITION = process.env.DCF_EDITION ?? (process.env.DCF_PROFILE ? 'Dev Edition' : '');
const APP_TITLE = EDITION ? `DreamingCrownfall ${EDITION}` : 'DreamingCrownfall';

// App-Log: was die App auf die Konsole schreibt, auch nach <Profil>/logs/app.log (ab 1 MB eine
// Generation app.old.log). Aus dem Menü gestartet sieht sonst niemand die Konsole — so lässt sich
// z. B. ein gescheitertes Update auf einem anderen Rechner nachlesen (Settings › About).
const LOG_DIR = path.join(app.getPath('userData'), 'logs');
(() => {
    try {
        fs.mkdirSync(LOG_DIR, { recursive: true });
        const file = path.join(LOG_DIR, 'app.log');
        try { if (fs.statSync(file).size > 1024 * 1024) fs.renameSync(file, path.join(LOG_DIR, 'app.old.log')); } catch {}
        const out = fs.createWriteStream(file, { flags: 'a' });
        out.write(`\n=== ${new Date().toISOString()} DreamingCrownfall ${app.getVersion()} (${process.platform}) ===\n`);
        for (const k of ['log', 'warn', 'error']) {
            const orig = console[k].bind(console);
            console[k] = (...a) => {
                orig(...a);
                try { out.write(`${new Date().toISOString().slice(11, 19)} ${a.map((x) => (typeof x === 'string' ? x : (x && x.stack) || JSON.stringify(x))).join(' ')}\n`); } catch {}
            };
        }
    } catch {}
})();
ipcMain.on('dcf:logs:open', () => shell.openPath(LOG_DIR));
// Globale Tastenkürzel unter Wayland gehen nur über das Desktop-Portal (shortcuts.js).
app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal');
// Ohne App-Kennung zeigt Windows keine Benachrichtigungen (muss zur appId im package.json passen).
if (process.platform === 'win32') app.setAppUserModelId('io.github.luciedreams.dreamingcrownfall');

// Hosts, die in der App bleiben dürfen; alles andere geht in den System-Browser.
const isGame = (h) => h === 'marblecrownfall.com' || h.endsWith('.marblecrownfall.com');
const isTwitchLogin = (h) => h === 'twitch.tv' || h.endsWith('.twitch.tv');
const staysInApp = (url) => {
    try {
        const u = new URL(url);
        return u.protocol === 'https:' && (isGame(u.hostname) || isTwitchLogin(u.hostname));
    } catch { return false; }
};

// ---- Accounts (Datei accounts.json im Profil) -------------------------------------------------
// Ein Account ist nur eine Partition; Name und Bild kommen live vom Login (/api/auth/me).

const ACCOUNTS_FILE = () => path.join(app.getPath('userData'), 'accounts.json');
// Sitzung (seit 0.7.0): was beim Beenden vorn war und ob das HUD offen war — kommt beim Start wieder.
const SESSION_FILE = () => path.join(app.getPath('userData'), 'session.json');
function loadSession() {
    try { const j = JSON.parse(fs.readFileSync(SESSION_FILE(), 'utf8')); return j && typeof j === 'object' ? j : {}; } catch { return {}; }
}
function saveSession() {
    try { fs.writeFileSync(SESSION_FILE(), JSON.stringify({ front: active, lastGame, hud: !!hud?.isOpen() })); } catch (e) { console.error(`[dcf] session.json nicht schreibbar: ${e.message}`); }
}

// Beenden mit Abschied: erst den Tabs Bescheid geben (window.__dcfQuitting), dann schließen. So
// halten Spiel-Ebene und App-Schicht die Fenster, die beim Beenden zugehen, nicht für „vom Nutzer
// geschlossen“ — sie gehen beim nächsten Start wieder auf. Höchstens 0,6 s.
let quitReady = false, quitPrep = null;
function prepareQuit() {
    if (!quitPrep) {
        saveSession();
        badge.set(0);
        const tell = Promise.all(views.map((v) => v.view.webContents.executeJavaScript('window.__dcfQuitting = true').catch(() => {})));
        quitPrep = Promise.race([tell, new Promise((r) => setTimeout(r, 600))]).then(() => { quitReady = true; });
    }
    return quitPrep;
}
const newPartition = () => `persist:acc-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function loadAccounts() {
    try {
        const j = JSON.parse(fs.readFileSync(ACCOUNTS_FILE(), 'utf8'));
        const list = (j.accounts || []).filter((a) => a && /^persist:[\w-]+$/.test(a.partition)).map((a) => ({ partition: a.partition, guestOk: a.guestOk === true }));
        if (list.length) return list;
    } catch {}
    // Erster Start. Sitzungen aus dem Prototyp (persist:mcf…) übernehmen, damit Logins bleiben.
    const old = ['mcf', 'mcf-alt', 'mcf-alt2']
        .filter((p) => fs.existsSync(path.join(app.getPath('userData'), 'Partitions', p)))
        .map((p) => ({ partition: `persist:${p}` }));
    return old.length ? old : [{ partition: newPartition() }];
}
function saveAccounts() {
    try {
        fs.writeFileSync(ACCOUNTS_FILE(), JSON.stringify({ accounts: views.map((v) => ({ partition: v.acc.partition, ...(v.acc.guestOk ? { guestOk: true } : {}) })) }, null, 2));
    } catch (e) { console.error(`[dcf] accounts.json nicht schreibbar: ${e.message}`); }
}

// Sitzungsordner entfernter Tabs (persist:acc-…) beim Start wegräumen. clearStorageData leert sie
// beim Entfernen schon, der Ordner selbst ist erst frei, wenn die Sitzung nicht mehr läuft.
function removeOrphanSessions() {
    const dir = path.join(app.getPath('userData'), 'Partitions');
    const keep = new Set(views.map((v) => v.acc.partition.replace(/^persist:/, '')));
    let names = [];
    try { names = fs.readdirSync(dir); } catch { return; }
    for (const n of names) {
        if (!/^acc-[a-z0-9]+$/.test(n) || keep.has(n)) continue;
        try { fs.rmSync(path.join(dir, n), { recursive: true, force: true }); } catch {}
    }
}

const webPrefs = (acc) => ({
    partition: acc.partition,
    preload: path.join(__dirname, 'preload.js'),
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    nodeIntegrationInSubFrames: true, // Preload auch in den Overlay-iframes (Inventar, Achievements)
});

let win = null, tabBar = null, tray = null, notifier = null, addons = null, updater = null, vitals = null;
let updateLock = null;   // Pflicht-Update (update-lock.js): gesperrt = nur noch die Sperrseite
let active = 0;
const HOME = -1;      // active === HOME: der Home-Tab (Übersicht, erst ab zwei Accounts)
const STATS = -2;     // active === STATS: die öffentliche MarbleMind-Seite (stats.js, nur mit Schalter)
const WIKI = -3;      // active === WIKI: das Wiki der Community (wiki.js)
// active < 0 = kein Spiel-Tab vorn (Home, Stats oder Wiki) — wer ein Spiel braucht, nimmt lastGame.
let lastGame = 0;     // zuletzt gewählter Spiel-Tab (für Discord, Settings aus dem Tray)
let home = null, hud = null, stats = null, wiki = null, tabStatus = null, overlay = null, accountSettings = null;
const contextMenu = startContextMenu({
    toggleHud: () => hud?.toggle(), hudOpen: () => !!hud?.isOpen(), openSettings: () => showSettingsPage(''),
    sound: (kind) => uiSound(kind),
});
const escMenu = createEscMenu({
    where: (wc) => (wc === home?.view.webContents ? 'home' : wc === stats?.view()?.webContents ? 'stats' : wc === wiki?.view()?.webContents ? 'wiki' : 'game'),
    homeOk: () => !!home?.available(), statsOk: () => !!stats?.enabled(), hudOpen: () => !!hud?.isOpen(),
    // Spielseiten und Patch notes zeichnet die Spiel-Ebene (src/mlf/panel/esc-menu.js) im zuletzt gewählten
    // Spiel-Tab. Spielseiten als eigene Fenster (Standard): von Home/Stats/Wiki aus NICHT dorthin wechseln —
    // der Wechsel holte das Hauptfenster über das gerade geöffnete Fenster (Luce, 17.10.); stattdessen das
    // Fenster ausdrücklich nach vorn holen. Patch notes und Fenster im Spiel brauchen den Spiel-Tab vorn.
    gameAct: (id, title) => {
        // Im Spiel-Layout sind Spielseiten Seitenpanels im Spiel-Tab — dorthin also wechseln.
        const own = id.startsWith('page:') && appSettings.get('windows.popOut') !== false && appSettings.get('ui.gameLayout') === false;
        if (active < 0 && !own) select(lastGame);
        const v = views[active >= 0 ? active : lastGame];
        if (!v) return;
        v.view.webContents.executeJavaScript(`window.dcfEscAct && window.dcfEscAct(${JSON.stringify(id)})`).catch(() => {});
        if (own && title) for (const ms of [300, 900]) setTimeout(() => raisePopup(v, title), ms);
    },
    home: () => select(HOME), stats: () => select(STATS), wiki: () => select(WIKI), hud: () => hud?.toggle(),
    settings: () => showSettingsPage(''), quit: () => win?.close(),
    globalShortcuts: () => appSettings.get('shortcuts.global') === true,
    gameLayout: () => appSettings.get('ui.gameLayout') !== false,
    sound: (kind) => uiSound(kind),
    get updater() { return updater; },
});
const views = []; // je Account: { acc, view, name, guest, playerId, avatar }
// Ausgefallene Tabs (v.failed) neu laden, sobald das Spiel wieder antwortet; die Fehlerseite zählt mit.
const serverWatch = createServerWatch({
    views,
    onBack: (down) => { for (const v of down) { v.failed = null; v.view.webContents.reload(); } syncOverlay(); },
    onTick: () => syncOverlay(),
});

// ---- App-Schicht und MLF an den Preload ------------------------------------------------------

let appLayer = null;
function loadAppLayer() {
    try { appLayer = fs.readFileSync(path.join(__dirname, 'app-layer.js'), 'utf8'); }
    catch (e) { appLayer = null; console.error(`[dcf] app-layer.js nicht lesbar: ${e.message}`); }
}

// preload.js holt sich den Code synchron, damit er vor dem ersten Seitenskript läuft.
ipcMain.on('mlf:script', (e) => {
    const s = gameSource.get();
    e.returnValue = { code: s?.code || null, version: s?.version || null, layer: appLayer };
});

// ---- Tab-Leiste -------------------------------------------------------------------------------

const label = (v) => v.name || `Account ${views.indexOf(v) + 1}`;

// Geplante Rebellionen (mlf/king/rebellion-plan.js) laufen im Takt der Seite — und den bremst Chromium
// in Hintergrund-Tabs (nach 5 min höchstens einmal pro Minute, dazu ein CPU-Budget, das das Spiel
// selbst aufbraucht). CookingSum 17.10.: Plan im Hintergrund-Tab löste erst beim Hinwechseln aus.
// Darum hier, im ungebremsten Hauptprozess: ab einer Minute vor Slot-Beginn bis Slot-Ende die
// Hintergrund-Bremse dieses Tabs aus, und ab Beginn alle 5 s den Takt des Plans direkt anstoßen.
// Die Pläne kennt tab-status (liest sie alle 10 s für die Profilkarte).
const PLAN_LEAD_MS = 60 * 1000;
const unthrottled = new Set();
function startPlanWatch() {
    setInterval(() => {
        const now = Date.now();
        for (const v of views) {
            const wc = v.view?.webContents;
            if (!wc || wc.isDestroyed()) continue;
            const p = !v.guest && tabStatus ? tabStatus.of(v).plan : null;
            const due = !!(p && p.cost && p.start && p.end && now >= p.start - PLAN_LEAD_MS && now < p.end);
            if (due !== unthrottled.has(wc)) {
                wc.setBackgroundThrottling(!due);
                if (due) unthrottled.add(wc); else unthrottled.delete(wc);
                console.log(`[dcf] geplante Rebellion ${v.name || ''}: Hintergrund-Bremse ${due ? 'aus' : 'wieder an'}`);
            }
            if (due && now >= p.start) wc.executeJavaScript('window.__dcfPlanKick && window.__dcfPlanKick()').catch(() => {});
        }
    }, 5000);
}

function tabState() {
    const king = notifier?.kingNow() || null;
    return {
        active,
        home: !!home?.available(),
        stats: !!stats?.enabled(),
        maximized: !!(win && !win.isDestroyed() && win.isMaximized()),
        tabs: views.map((v) => ({
            name: label(v), guest: v.guest, avatar: v.avatar || '', loading: !v.ready,   // bis watchReady den Tab freigibt — das load-Ereignis kann bei hängendem Server ausbleiben
            king: !!(king && v.playerId && v.playerId === king.playerId),
            ...(tabStatus && !v.guest ? tabStatus.of(v) : {}),
        })),
    };
}
function pushTabs() {
    // Beim Beenden kommen noch Ereignisse der Tabs an, wenn das Fenster schon weg ist (17.10.: Fehlerdialog).
    if (!win || win.isDestroyed()) return;
    const state = tabState();
    if (tabBar && !tabBar.webContents.isDestroyed()) tabBar.webContents.send('tabs:state', state);
    badge.set(state.tabs.reduce((sum, t) => sum + (t.guest ? 0 : Number(t.claim) || 0), 0));
    const cur = views[active];
    if (win) win.setTitle(active === HOME ? `${APP_TITLE} – Home` : active === STATS ? `${APP_TITLE} – Stats` : active === WIKI ? `${APP_TITLE} – Wiki` : cur ? `${APP_TITLE} – ${label(cur)}` : APP_TITLE);
    home?.push();
}

const frontOf = (i) => (i === HOME ? home?.view : i === STATS ? stats?.view() : i === WIKI ? wiki?.view() : views[i]?.view);

// statsTab: Unterseite der Stats-Seite (aus Home/HUD), sonst bleibt sie, wo sie war.
// Der Zustand (active, Tab-Leiste) wechselt sofort; das Bild blendet über (overlay.js): erst das alte
// Bild einfrieren, dann darunter umschalten. Kommt ein weiterer Wechsel, solange das Bild noch
// geholt wird, schaltet der laufende gleich aufs neueste Ziel.
let switching = false, switchTab = undefined;
function select(i, statsTab, { quiet = false } = {}) {
    if (i === HOME && !home?.available()) i = lastGame;
    if (i === STATS && !stats?.enabled()) i = lastGame;
    if (i >= 0 && !views[i]) i = Math.min(Math.max(0, i), views.length - 1);
    if (i >= 0 && !views[i]) return;
    const before = frontOf(active);
    // Offenes ESC-Menü / Kürzel-Karte im verlassenen Bereich schließen, solange er noch sichtbar ist
    // (versteckte Tabs anzufassen gäbe beim Wiederzeigen einen Blitz).
    if (i !== active && before) escMenu.close(before.webContents);
    if (i !== active && !priming && !quiet) uiSound('switch');
    active = i;
    if (i >= 0) lastGame = i;
    pushTabs();
    switchTab = statsTab;
    if (switching) return;
    const smooth = overlay && appSettings.get('ui.transitions') !== false && win.isVisible() && !win.isMinimized()
        && before && before !== frontOf(i) && (overlay?.state() || 'none') === 'none';
    if (!smooth) { show(active, switchTab); veil(frontOf(active)?.webContents, 0, 0); return; }
    switching = true;
    transition(before).catch(() => {}).finally(() => {
        // Der verlassene Tab behält seinen Schleier (siehe transition); der vorn verliert ihn sicher.
        switching = false;
        // Während des Übergangs woanders hingeklickt: dorthin, dann eben ohne zweiten Übergang.
        if (shownFront !== frontOf(active)) { show(active, switchTab); veil(frontOf(active)?.webContents, 0, VEIL_OUT_MS); }
        else syncOverlay();
    });
}
// Wechsel ohne eigene Ebene und ohne Bildschirmfotos (die störten unter Wayland das Zeichnen der Tabs,
// per Bildschirmaufnahme gesehen, 17.10.): ein Schleier IN den Seiten selbst. Im alten Tab blendet er
// ein, erst dann wird umgeschaltet; der neue Tab hat seinen Schleier schon (auch sein letztes Bild vor
// dem Verstecken war verschleiert, es kann also nichts Ungedecktes aufblitzen). Sobald das Spiel im
// neuen Tab wieder zeichnet (und er fertig geladen ist), blendet sein Schleier langsam aus.
const VEIL_IN_MS = 240, VEIL_OUT_MS = 460;
// Einfarbig und gleich dem Hintergrund der Views: bevor ein frisch gezeigter Tab sein erstes Bild hat,
// zeigt Electron die Hintergrundfarbe des Views — so ist auch diese Phase vom Schleier nicht zu unterscheiden.
const VEIL_BG = '#160f24';
const veiled = new WeakSet();   // webContents, deren aufgehobenes Bild verschleiert ist
const veilJs = (opacity, ms, wait = true) => `(() => {
    let v = document.getElementById('dcf-veil');
    if (!v) {
        v = document.createElement('div');
        v.id = 'dcf-veil';
        v.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;opacity:0;will-change:opacity;'
            + 'background:${VEIL_BG}';
        (document.body || document.documentElement).appendChild(v);
    }
    v.style.transition = ${ms} ? 'opacity ${ms}ms cubic-bezier(.4,0,.2,1)' : 'none';
    void v.offsetWidth;
    v.style.opacity = '${opacity}';
    // Verschleiert: auch der Seitenhintergrund in Schleierfarbe. Wirft Chromium das aufgehobene Bild
    // eines versteckten Tabs weg, füllt es beim Wiederanzeigen kurz mit der Hintergrundfarbe der
    // Seite — beim Spiel dunkelblau (Luce 17.10.: „manchmal flackert ein blauer Hintergrund“).
    for (const el of [document.documentElement, document.body]) {
        if (!el) continue;
        if (${opacity}) el.style.setProperty('background-color', '${VEIL_BG}', 'important');
        else el.style.removeProperty('background-color');
    }
    // Fertig = Übergang vorbei UND zwei Bilder gezeichnet (das verschleierte Bild ist dann das, was
    // Chromium für den versteckten Tab aufhebt und beim nächsten Zeigen sofort wieder zeigt).
    // Versteckte Tabs zeichnen nicht (kein requestAnimationFrame) — dort nicht warten.
    return ${wait} ? new Promise((r) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(r)), ${ms} + 20)) : true;
})()`;
function veil(wc, opacity, ms, wait = true) {
    if (!wc || wc.isDestroyed()) return Promise.resolve();
    return Promise.race([wc.executeJavaScript(veilJs(opacity, ms, wait)).catch(() => {}), new Promise((r) => setTimeout(r, ms + 600))]);
}
// Chromium hebt das letzte Bild eines versteckten Tabs auf und zeigt es beim Wiederanzeigen sofort.
// Den versteckten Tab vorher anzufassen (z. B. Schleier setzen) macht dieses Bild ungültig → bis zu
// 0,7 s schwarz/blau, bis er neu gezeichnet hat (Aufnahmen 17.10.). Darum: verlassene Tabs bleiben
// verschleiert, der neue wird unberührt gezeigt (mit seinem verschleierten Bild) und erst dann entschleiert.
async function transition(before) {
    const target = active;
    const next = frontOf(target)?.webContents;
    // Home: Werte holen, solange der Schleier deckt (sonst blendeten leere Karten auf).
    const homeData = target === HOME ? home.ensure() : null;
    // Hat der neue Tab noch kein verschleiertes Bild (seit dem Start nie vorn, neu geladen): Schleier
    // vorher setzen — es gibt kein aufgehobenes Bild, das dabei verloren ginge.
    await Promise.all([veil(before.webContents, 1, VEIL_IN_MS), next && !veiled.has(next) ? veil(next, 1, 0, false) : null]);
    veiled.add(before.webContents);
    if (homeData) await homeData;
    if (active !== target) return;
    show(target, switchTab);
    if (!next || next.isDestroyed()) return;
    // Ein paar Bilder, damit das Spiel nach document.hidden wieder zeichnet, dann langsam aufblenden.
    await settle(next);
    if (active !== target) return;
    await veil(next, 0, VEIL_OUT_MS);
}
// Beim Start, hinter dem Ladebildschirm: jeden anderen Tab einmal kurz nach vorn holen und
// verschleiert zeichnen lassen. Ein nie gezeigter Tab hat kein aufgehobenes Bild — sein erster
// Wechsel blitzte sonst ~0,3 s grau/blau (Aufnahme 17.10.). Der Ladebildschirm wartet darauf (max. 15 s).
let priming = true;
async function primeView(view, wc) {
    if (!view || !wc || wc.isDestroyed() || frontOf(active) === view) return;
    view.setVisible(true);
    win.contentView.addChildView(view);
    if (overlay) win.contentView.addChildView(overlay.view);
    layout();
    const ok = await Promise.race([wc.executeJavaScript(veilJs(1, 0, true)).then(() => true, () => false), new Promise((r) => setTimeout(() => r(false), 1500))]);
    if (ok) veiled.add(wc);
    if (frontOf(active) !== view) view.setVisible(false);
}
async function primeTabs() {
    const until = Date.now() + 15000;
    for (const v of views.slice()) {
        if (views[active] === v) continue;
        while (!v.ready && !v.failed && Date.now() < until) await new Promise((r) => setTimeout(r, 150));
        if (v.ready) await primeView(v.view, v.view.webContents);
    }
    // Home und Stats ebenso (Stats wird dafür im Hintergrund vorgeladen).
    if (home?.available()) await primeView(home.view, home.view.webContents);
    const sv = await stats?.preload();
    if (sv) { await new Promise((r) => setTimeout(r, 400)); await primeView(sv, sv.webContents); }
    const wv = await wiki?.preload();
    if (wv) { await new Promise((r) => setTimeout(r, 400)); await primeView(wv, wv.webContents); }
    const front = frontOf(active);
    if (front) win.contentView.addChildView(front);
    if (overlay) win.contentView.addChildView(overlay.view);
    priming = false;
    syncOverlay();
}
function untilReady(v, target) {
    if (!v || v.ready) return Promise.resolve();
    const started = Date.now();
    return new Promise((r) => { const t = setInterval(() => {
        if (v.ready || v.failed || active !== target || Date.now() - started > 20000) { clearInterval(t); r(); }
    }, 100); });
}
// Bis die frisch sichtbare Seite sich gezeichnet hat: ein paar Bilder abwarten, dann noch eine Pause,
// in der das Spiel nach document.hidden seine Grafik wieder aufnimmt. Höchstens 1,2 s.
const SETTLE_JS = `new Promise((r) => { let n = 0; const f = () => (++n >= 4 ? setTimeout(r, 120) : requestAnimationFrame(f)); requestAnimationFrame(f); })`;
function settle(wc) {
    return Promise.race([wc.executeJavaScript(SETTLE_JS).catch(() => {}), new Promise((r) => setTimeout(r, 1200))]);
}
let shownFront = null;   // die Ansicht, die zuletzt nach vorn geholt wurde
function show(i, statsTab) {
    if (updateLock?.locked()) return;
    views.forEach((v, j) => v.view.setVisible(j === i || v.warming));
    home?.setVisible(i === HOME);
    if (i === STATS) stats.show(statsTab); else stats?.view()?.setVisible(false);
    if (i === WIKI) wiki.show(); else wiki?.view()?.setVisible(false);
    const front = i === HOME ? home.view : i === STATS ? stats.view() : i === WIKI ? wiki.view() : views[i].view;
    if (i === STATS || i === WIKI) front.setVisible(true);
    // Der gewählte Tab nach oben: Tabs, die noch anlaufen (warmUp), liegen sichtbar darunter.
    // Die Überblend-Ebene bleibt darüber.
    win.contentView.addChildView(front);
    shownFront = front;
    if (overlay && overlay.state() !== 'none') win.contentView.addChildView(overlay.view);
    layout();
    front.webContents.focus();
    syncOverlay();
}

// Was die Ebene über dem Spiel für den Tab vorn zeigen soll: Fehlerseite, Ladebildschirm oder nichts.
const APP_ICON_URL = pathToFileURL(ICON).href;
function syncOverlay(instant = false) {
    if (!overlay || switching) return;
    const v = active >= 0 ? views[active] : null;
    if (v?.failed) overlay.screen({ kind: 'error', variant: v.failed.kind || 'unreachable', name: label(v), avatar: v.avatar || '', icon: v.avatar ? '' : APP_ICON_URL, code: v.failed.code, desc: v.failed.desc, ...serverWatch.state() }, instant);
    // Nicht angemeldet (und nicht „Watch as guest“ gewählt): Anmelde-Bildschirm statt Gast-Spiel.
    else if (v && wantsSignin(v)) overlay.screen({ kind: 'signin', name: '', icon: APP_ICON_URL }, instant);
    // Ladebildschirm nur beim ersten Laden und beim Neuladen des Tabs, den man gerade ansieht —
    // nie beim Wechsel auf einen Tab, der im Hintergrund noch lädt.
    else if (v && (priming || (!v.ready && (!v.everReady || v.reloadFront)))) overlay.screen({ kind: 'loading', name: v.name || '', avatar: v.avatar || '', icon: v.avatar ? '' : APP_ICON_URL }, instant);
    else overlay.reveal();
}

const wantsSignin = (v) => v.ready && v.identityKnown && v.guest && !v.acc.guestOk && !priming;
// Twitch-Anmeldung im eigenen Fenster (login.js) für den Account v; danach den Tab neu laden.
function signIn(v) {
    if (!v) return;
    openLogin({ parent: win, partition: v.acc.partition, name: v.guest ? '' : label(v), icon: ICON, onDone: (ok) => {
        if (!ok || !views.includes(v)) return;
        v.acc.guestOk = false;
        saveAccounts();
        v.view.webContents.reload();
    } });
}
// Das Spiel schickt zur Anmeldung, sobald es den Account nicht als angemeldet führt — auch nach einem einzigen
// gescheiterten /api/auth/me (Spiel: uiState 'auth_read_failure', Profil-Knopf wird zu „Sign in“). Dann war
// die Sitzung aber noch gültig (Luce 08.12.: Anmeldedialog bei jedem Account beim ersten Öffnen des Profils).
// Also erst selbst nachsehen: angemeldet → Tab neu laden, sonst wie bisher das Login-Fenster.
const AUTH_ME_JS = `fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : null)).then((d) => (d && typeof d.isGuest === 'boolean' ? d.isGuest === false : null)).catch(() => null)`;
async function signInUnlessSignedIn(v, wc) {
    const signedIn = await runInPage(wc, AUTH_ME_JS, 5000);
    if (signedIn === true && views.includes(v)) {
        console.log(`[dcf] ${label(v)}: Spiel wollte zur Anmeldung, Sitzung ist aber gültig, Tab wird neu geladen`);
        wc.reload();
        return;
    }
    signIn(v);
}
const isLoginStart = (url) => { try { const u = new URL(url); return isGame(u.hostname) && u.pathname.startsWith('/auth/twitch/start'); } catch { return false; } };

// Ist die Seite im Tab so weit, dass man sie zeigen kann? Spielseite: Dokument komplett, Spiel hat sein
// Layout gewählt, alle Bilder sind da — danach noch eine Nachlaufzeit, in der das Spiel fertig zeichnet
// (Luce: der Ladebildschirm soll erst gehen, wenn alles „völlig vollends geladen“ ist). Login (Twitch)
// und andere Seiten: sobald das Dokument steht. Höchstens 20 s.
// Eine fehlgeschlagene Ladung (did-fail-load) bleibt auf der Fehlerseite, bis ein neuer Versuch startet.
const READY_JS = `(() => { if (document.readyState === 'loading') return false;
    if (!/(^|\.)marblecrownfall\.com$/.test(location.hostname) || location.pathname !== '/') return true;
    return document.readyState === 'complete' && !!document.querySelector('[data-role=shell]')?.dataset.layoutMode
        && [...document.images].every((i) => i.complete); })()`;
function watchReady(v) {
    const wc = v.view.webContents;
    let run = 0;
    wc.on('did-start-navigation', (d) => {
        if (!d.isMainFrame || d.isSameDocument) return;
        // Ziele außerhalb der App (will-navigate bricht sie ab und öffnet den Browser): der Tab bleibt,
        // wie er ist — vorher blieb er danach im Ladebildschirm hängen (Stripe-Checkout, Luce 17.10.).
        if (!staysInApp(d.url)) return;
        v.ready = false; v.failed = null; run++;
        v.reloadFront = views[active] === v;
        veiled.delete(wc);   // neue Seite: der Schleier ist weg
        if (views[active] === v) syncOverlay();
    });
    wc.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => {
        if (!isMainFrame || code === -3) return;   // -3 = abgebrochen (neue Navigation), kein Fehler
        v.failed = { code, desc, kind: serverWatch.kindOfLoadError(code) };
        serverWatch.kick();
        if (views[active] === v) syncOverlay();
    });
    // Spielserver antwortet mit 5xx (Wartung, Neustart): die Seite „lädt“, zeigt aber nur die Fehlerseite des Servers.
    wc.on('did-navigate', (_e, url, status, text) => {
        let host = '';
        try { host = new URL(url).hostname; } catch {}
        if (!isGame(host) || !(status >= 500)) return;
        v.failed = { code: status, desc: text || '', kind: serverWatch.kindOfStatus(status) };
        serverWatch.kick();
        if (views[active] === v) syncOverlay();
    });
    wc.on('dom-ready', () => {
        const mine = run, started = Date.now();
        const poll = async () => {
            if (mine !== run || wc.isDestroyed() || v.failed) return;
            let ok = false;
            // Über mainFrame: wc.executeJavaScript wartet, bis die Seite fertig geladen hat — kommt das load-Ereignis
            // nie (hängende Spiel-API belegt alle sechs HTTP/1.1-Verbindungen, Bilder bleiben in der Schlange), hing
            // diese Prüfung samt 20-s-Grenze für immer und der Ladebildschirm blieb stehen (14.11.).
            try { ok = await wc.mainFrame.executeJavaScript(READY_JS); } catch {}
            if (mine !== run || v.failed) return;
            if (ok) await new Promise((r) => setTimeout(r, 700));   // Nachlauf: das Spiel zeichnet fertig
            if (mine !== run || v.failed) return;
            const late = !ok && Date.now() - started > 20000;
            // Nach 20 s nicht bereit: antwortet das Spiel überhaupt? Sonst Wartungs-/Fehlerbildschirm statt halber Seite.
            if (late && isGame((() => { try { return new URL(wc.getURL()).hostname; } catch { return ''; } })())) {
                const r = await serverWatch.probe();
                if (mine !== run || v.failed) return;
                if (!r.ok) {
                    v.failed = { code: r.status || null, desc: r.status ? `HTTP ${r.status}` : 'no answer', kind: r.status ? serverWatch.kindOfStatus(r.status) : 'unreachable' };
                    serverWatch.kick();
                    if (views[active] === v) syncOverlay();
                    return;
                }
            }
            if (ok || late) {
                v.ready = true; v.everReady = true; v.reloadFront = false; if (views[active] === v) syncOverlay();
                // Kommt did-stop-loading nie (hängender Server), holen Identität und Rahmen-Werte sonst niemand.
                if (wc.isLoading()) { refreshIdentity(v); tabStatus?.refresh(); }
            }
            else setTimeout(poll, 250);
        };
        poll();
    });
}
const activeContents = () => (active === HOME ? home?.view.webContents : active === STATS ? stats?.view()?.webContents
    : active === WIKI ? wiki?.view()?.webContents : views[active]?.view.webContents);

function layout() {
    if (!win) return;
    const { width, height } = win.getContentBounds();
    const full = win.isFullScreen();
    const top = full ? 0 : TAB_BAR_HEIGHT;
    tabBar.setVisible(!full && !updateLock?.locked());
    tabBar.setBounds({ x: 0, y: 0, width, height: TAB_BAR_HEIGHT });
    for (const v of views) v.view.setBounds({ x: 0, y: top, width, height: height - top });
    overlay?.setArea({ x: 0, y: top, width, height: height - top });
    home?.view.setBounds({ x: 0, y: top, width, height: height - top });
    stats?.view()?.setBounds({ x: 0, y: top, width, height: height - top });
    wiki?.view()?.setBounds({ x: 0, y: top, width, height: height - top });
    updateLock?.layout();
}

ipcMain.on('tabs:select', (_e, i) => select(i));
ipcMain.on('tabs:reload', (_e, i) => (i === STATS ? stats?.view()?.webContents : i === WIKI ? wiki?.view()?.webContents : views[i]?.view.webContents)?.reload());
ipcMain.on('tabs:add', () => { addAccount({ partition: newPartition() }, true); saveAccounts(); });
ipcMain.on('tabs:remove', (_e, i) => removeAccount(i));
// Zahnrad in der Tab-Leiste: immer erreichbar, auch wenn die Spiel-Ebene „wie die Website“ aussieht.
ipcMain.on('tabs:settings', () => showSettingsPage(''));
// Settings › Stats › „Open the Stats tab“ (Spiel-Ebene).
ipcMain.on('dcf:stats:open', (_e, tab) => select(STATS, tab || undefined));
ipcMain.handle('tabs:state', () => tabState());
// Scoreboard (Spiel-Ebene): alle in dieser App angemeldeten Accounts werden dort hervorgehoben.
ipcMain.handle('dcf:accounts:players', () => views.map(v => v.playerId).filter(Boolean));
// Rival Kingdoms (0.19.0): je Account sein eigener „viewer“ aus /api/rival-kingdoms — über die Sitzung des
// Accounts, also auch für Tabs, die gerade nicht vorn sind, und für Accounts, die noch keine 10 Tiles haben
// (die stehen nicht in der Rangliste). Gäste fragt die Seite nicht.
ipcMain.handle('dcf:rk:mine', async (_e, weekKey) => {
    const q = /^\d{4}-\d{2}-\d{2}$/.test(String(weekKey || '')) ? '?weekKey=' + weekKey : '';
    return Promise.all(views.filter(v => !v.guest && v.playerId).map(async v => {
        const base = { playerId: v.playerId, name: label(v), avatar: v.avatar || '' };
        try {
            const r = await v.view.webContents.session.fetch('https://marblecrownfall.com/api/rival-kingdoms' + q,
                { cache: 'no-store', credentials: 'include', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
            if (!r.ok) return { ...base, viewer: null, error: 'HTTP ' + r.status };
            const d = await r.json();
            return { ...base, viewer: d.viewer || null };
        } catch (e) { return { ...base, viewer: null, error: String(e?.message || e) }; }
    }));
});
// Rechtsklick auf einen Account-Rahmen: Menü im sichtbaren Spiel-Tab direkt unter dem Rahmen.
ipcMain.on('tabs:ctx', (_e, i, x) => {
    const v = views[i];
    if (!v) return;
    contextMenu.showFrameMenu({
        target: active >= 0 ? views[active].view.webContents : null,
        x: Number(x) || 0,
        title: v.guest ? 'Not signed in' : label(v),
        items: [
            ...(i !== active ? [{ label: 'Switch to this account', hint: i < 9 ? `Ctrl+${i + 1}` : '', run: () => select(i) }] : []),
            { label: 'Reload', hint: 'middle click', run: () => v.view.webContents.reload() },
            // Neu anmelden im selben Tab (z. B. damit das Spiel ein neues Twitch-Bild holt): Sitzung und
            // Einstellungen bleiben, Abbrechen ändert nichts.
            ...(!v.guest && v.identityKnown ? [{ label: 'Sign in again', run: () => signIn(v) }] : []),
            ...(views.length > 1 ? [{ type: 'sep' }, { label: 'Sign out and remove …', run: () => tabBar.webContents.send('tabs:confirm-remove', i) }] : []),
        ],
    });
});
// Fensterknöpfe der eigenen Leiste (kein Systemrahmen).
ipcMain.on('win:minimize', () => win?.minimize());
ipcMain.on('win:maximize', () => { if (!win) return; if (win.isMaximized()) win.unmaximize(); else win.maximize(); });
ipcMain.on('win:close', () => win?.close());
// ESC-Menü der Spiel-Ebene (seit 0.7.0): was es anbieten kann, Home und Beenden.
ipcMain.on('dcf:menu:open', (e) => escMenu.show(e.sender));
// Stripe-Checkout aus dem Diamanten-Shop: im System-Browser, nur Stripes eigene Seiten.
ipcMain.on('dcf:open:checkout', (_e, url) => {
    try { const u = new URL(String(url)); if (u.protocol === 'https:' && /(^|\.)stripe\.com$/.test(u.hostname)) shell.openExternal(u.href); } catch {}
});
// „Welcome to the new design“: nur der Spiel-Tab, der gerade vorn ist, begrüßt (game-layout.js).
ipcMain.on('dcf:intro:claim', (e) => { e.returnValue = active >= 0 && e.sender === views[active]?.view.webContents && !!win?.isVisible(); });
// Zahl am Taskleisten-Symbol: alles Abholbare über alle Accounts (badge.js). Windows-Symbol zeichnet die Leiste.
const BADGE_JS = (text) => `(() => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d');
    g.fillStyle = '#ffd36e'; g.beginPath(); g.arc(16, 16, 15, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2a1c05'; g.font = 'bold ${text.length > 2 ? 14 : 19}px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(${JSON.stringify(text)}, 16, 17); return c.toDataURL(); })()`;
// Toasts im Spiel, solange die App vorn ist (notify.js entscheidet, toast.js zeichnet).
const toasts = createToasts({ front: () => activeContents() });
const badge = createBadge({
    getWin: () => win,
    render: (text) => (tabBar && !tabBar.webContents.isDestroyed() ? tabBar.webContents.executeJavaScript(BADGE_JS(text)) : Promise.resolve(null)),
});

// Interface sounds: spielt die Leiste (tabs.html), Schalter und Lautstärke aus den App-Einstellungen.
function uiSound(kind) {
    if (appSettings.get('ui.sounds') === false || !tabBar || tabBar.webContents.isDestroyed()) return;
    tabBar.webContents.send('ui:sound', kind, appSettings.get('ui.soundVolume'));
}
ipcMain.on('dcf:sound', (_e, kind) => { if (['open', 'close', 'select', 'switch'].includes(kind)) uiSound(kind); });
// Tooltip der Account-Leiste: zeichnet die Ansicht darunter (tooltip.js).
ipcMain.on('tabs:tip', (_e, text, r) => tooltip.showIn(activeContents(), typeof text === 'string' ? text : '', r && typeof r === 'object' ? r : null, TAB_BAR_HEIGHT));
// Ausgekoppelte Fenster (rahmenlos, Leiste aus app-layer.js): wem sie gehören und ihre Fensterknöpfe.
const popOwners = new Map();   // webContents-ID des Popups → Account-Eintrag
// Krone als data:-URL — das Popup gehört zur Spielseite (https) und darf keine file://-Bilder laden.
let popIconUrl = '';
const popIcon = () => popIconUrl || (popIconUrl = nativeImage.createFromPath(ICON).resize({ width: 64, height: 64, quality: 'best' }).toDataURL());
ipcMain.on('dcf:popwin:info', (e) => {
    const v = popOwners.get(e.sender.id);
    const w = BrowserWindow.fromWebContents(e.sender);
    e.returnValue = { name: v ? (v.guest ? 'Not signed in' : label(v)) : '', avatar: v?.avatar || '', icon: popIcon(), maximized: !!w?.isMaximized() };
});
ipcMain.on('dcf:popwin:min', (e) => BrowserWindow.fromWebContents(e.sender)?.minimize());
// Ausgekoppeltes Fenster eines Accounts nach vorn (Titel beginnt mit dem Seitentitel, popup-Titel siehe did-create-window).
function raisePopup(v, title) {
    for (const w of BrowserWindow.getAllWindows()) {
        if (w.isDestroyed() || popOwners.get(w.webContents.id) !== v || !w.getTitle().startsWith(title)) continue;
        if (w.isMinimized()) w.restore();
        w.show(); w.moveTop(); w.focus();
    }
}
ipcMain.on('dcf:popwin:max', (e) => { const w = BrowserWindow.fromWebContents(e.sender); if (!w) return; if (w.isMaximized()) w.unmaximize(); else w.maximize(); });
ipcMain.on('dcf:popwin:close', (e) => BrowserWindow.fromWebContents(e.sender)?.close());
ipcMain.on('dcf:notify:test', () => notifier?.test());
// Geplante Rebellion (mlf/king/rebellion-plan.js): Ergebnis aus dem Tab des Accounts.
ipcMain.on('dcf:notify:page', (e, title, body) => notifier?.page(views.findIndex((v) => v.view?.webContents === e.sender), title, body));
// Willkommen-Schritte: nur ein Tab zeigt sie (der erste, der fragt, behält sie auch nach dem Neuladen).
let welcomeOwner = null;
ipcMain.on('dcf:welcome:claim', (e) => {
    if (welcomeOwner == null || welcomeOwner === e.sender.id) { welcomeOwner = e.sender.id; e.returnValue = true; } else e.returnValue = false;
});
// Aus den Willkommen-Schritten: weiteren Account-Tab anlegen, ohne hinzuwechseln.
ipcMain.on('dcf:account:add', () => { addAccount({ partition: newPartition() }, false); saveAccounts(); });
// Bildwiederholrate des Bildschirms, auf dem das Fenster steht (Auto-Bildrate der Spiel-Ebene).
ipcMain.on('dcf:display:hz', (e) => {
    let hz = 60;
    try { hz = screen.getDisplayMatching(win.getBounds()).displayFrequency || 60; } catch {}
    e.returnValue = hz;
});

// Offizielle Themes und Fonts: die Liste kommt mit der App (official-themes.json), sichtbar erst nach dem
// Konami-Code in den Settings (app-settings 'secret.official'). Eine eigene <Profil>/official-themes.json
// (neuere Liste beim Entwickeln) gilt immer und hat Vorrang.
ipcMain.on('dcf:official:list', (e) => {
    const read = (f) => { try { const d = JSON.parse(fs.readFileSync(f, 'utf8')); return d && Array.isArray(d.themes) ? d.themes : null; } catch { return null; } };
    e.returnValue = read(path.join(app.getPath('userData'), 'official-themes.json'))
        || (appSettings.get('secret.official') === true ? read(path.join(__dirname, 'official-themes.json')) : null);
});

// Wer ist in diesem Tab eingeloggt? Fragt das Spiel selbst (Seitenkontext = Cookie der Partition).
async function refreshIdentity(v) {
    try {
        // runInPage: auch während die Seite noch „lädt“ (page-js.js).
        const me = await runInPage(v.view.webContents,
            "fetch('/api/auth/me', { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null)");
        if (me) {
            const pid = me.isGuest ? null : (me.playerId || null);
            if (pid !== v.playerId) notifier?.resetAccount(v); // anderer Account → neuer Wasserstand
            v.playerId = pid;
            v.guest = !!me.isGuest;
            v.identityKnown = true;
            v.name = me.isGuest ? null : me.displayName;
            v.avatar = me.isGuest ? '' : (me.profileImageUrl || me.avatarUrl || '');
            addons?.identityChanged(v);
            accountSettings?.identity(v);
        }
    } catch {}
    pushTabs();
    if (views[active] === v) syncOverlay();
}

// ---- Tastatur ---------------------------------------------------------------------------------

function handleKeys(e, input, wc) {
    if (input.type !== 'keyDown') return;
    const ctrl = input.control || input.meta;
    const k = input.key;
    let done = true;
    if (ctrl && /^[1-9]$/.test(k)) select(Number(k) - 1);
    else if (ctrl && k === 'Tab') select(active < 0 ? (input.shift ? views.length - 1 : 0) : (active + (input.shift ? views.length - 1 : 1)) % views.length);
    else if (k === 'F5' || (ctrl && k.toLowerCase() === 'r')) input.shift ? wc.reloadIgnoringCache() : wc.reload();
    else if (k === 'F12' || (ctrl && input.shift && k.toLowerCase() === 'i')) wc.toggleDevTools();
    else if (k === 'F11') { win.setFullScreen(!win.isFullScreen()); }
    else if (k === 'F2' && !ctrl && !input.alt) hud?.toggle();
    // Im Wiki blättern wie im Browser.
    else if (active === WIKI && input.alt && !ctrl && (k === 'ArrowLeft' || k === 'ArrowRight')) {
        const h = wc.navigationHistory;
        if (k === 'ArrowLeft' ? h.canGoBack() : h.canGoForward()) (k === 'ArrowLeft' ? h.goBack() : h.goForward());
    }
    else if (k === 'F1' && !ctrl && !input.alt && !input.shift) { if (!input.isAutoRepeat) escMenu.toggle(activeContents(), 'keys'); }
    // ESC-Menü auf Home und Stats (im Spiel entscheidet die Spiel-Ebene, core/windows.js).
    else if (k === 'Escape' && active < 0 && !ctrl && !input.alt && !input.shift) { if (!input.isAutoRepeat) escMenu.toggle(activeContents()); }
    else if (ctrl && k === ',') showSettingsPage('');
    else if (ctrl && (k === '+' || k === '=')) wc.setZoomLevel(wc.getZoomLevel() + 0.5);
    else if (ctrl && k === '-') wc.setZoomLevel(wc.getZoomLevel() - 0.5);
    else if (ctrl && k === '0') wc.setZoomLevel(0);
    else done = false;
    if (done) e.preventDefault();
}

// ---- Spiel-Inhalte ----------------------------------------------------------------------------

// Was eine Website verrät, abgestellt (seit 0.7.0): kein Markieren außer in Eingabefeldern und
// Chat-Nachrichten, Bilder/Links nicht ziehbar (kein Geisterbild am Zeiger), schmale Scrollbalken in
// App-Farben (Themes mit eigenen behalten ihre), kein Fokusrahmen nach Mausklick (Tastatur: weiter da —
// das Spiel nutzt selbst :focus-visible).
const APP_FEEL_CSS = `
html { scrollbar-color: rgba(180, 138, 232, 0.45) transparent; scrollbar-width: thin; }
body { user-select: none; }
input, textarea, select, [contenteditable]:not([contenteditable="false"]), .mcf-chat__messages, .mcf-chat__messages * { user-select: text; }
img, a, svg, video { -webkit-user-drag: none; }
:focus:not(:focus-visible) { outline: none; }`;
function wireGameContents(wc, v) {
    contextMenu.attach(wc);
    escMenu.attach(wc);
    tooltip.attach(wc);
    wc.on('dom-ready', () => {
        let host = '';
        try { host = new URL(wc.getURL()).hostname; } catch {}
        if (isGame(host)) wc.insertCSS(APP_FEEL_CSS).catch(() => {});
        wc.setVisualZoomLevelLimits(1, 1).catch(() => {});
    });
    wc.setWindowOpenHandler(({ url, frameName }) => {
        // MLF-Fenster als Systemfenster: leeres Fenster derselben Seite, das die App-Schicht befüllt.
        if (url === 'about:blank' && /^mlfpop-/.test(frameName)) {
            // Mit Preload wie die Tabs: die Seite im Fenster (Inventar, Achievements …) lädt beim Umzug
            // neu, und ohne Preload kam dort die Spiel-Ebene nicht hinein — neues Inventar und neue
            // Achievements blieben aus (Luce, 09.10.). Das about:blank-Fenster selbst lässt der Preload in Ruhe.
            // Ohne Systemrahmen wie das Hauptfenster (seit 0.7.0): die Leiste zeichnet die App-Schicht.
            return { action: 'allow', overrideBrowserWindowOptions: {
                autoHideMenuBar: true, icon: ICON, backgroundColor: '#0b121a', frame: false,
                webPreferences: webPrefs(v.acc),
            } };
        }
        // Leeres Fenster der Stripe-Übergabe (windows.js): die App öffnet Stripe selbst im Browser.
        if (frameName === 'mcfo-stripe') return { action: 'deny' };
        if (staysInApp(url)) {
            return { action: 'allow', overrideBrowserWindowOptions: {
                autoHideMenuBar: true, icon: ICON, webPreferences: webPrefs(v.acc),
            } };
        }
        shell.openExternal(url);
        return { action: 'deny' };
    });
    wc.on('will-navigate', (e, url) => {
        // „Sign in“ des Spiels (Gast): Twitch im Login-Fenster statt im Tab.
        if (isLoginStart(url) && views.includes(v)) { e.preventDefault(); signInUnlessSignedIn(v, wc); return; }
        if (!staysInApp(url)) { e.preventDefault(); shell.openExternal(url); }
    });
    wc.on('did-create-window', (child, { frameName }) => {
        wireGameContents(child.webContents, v);
        if (/^mlfpop-/.test(frameName || '')) {
            popOwners.set(child.webContents.id, v);
            // about:blank füllt die App-Schicht selbst — kein dom-ready, auf das sich die Tooltips verlassen könnten.
            setTimeout(() => tooltip.injectNow(child.webContents), 300);
            const id = child.webContents.id;
            child.once('closed', () => popOwners.delete(id));
            const sendMax = () => { if (!child.isDestroyed()) child.webContents.send('dcf:popwin:max', child.isMaximized()); };
            child.on('maximize', sendMax);
            child.on('unmaximize', sendMax);
            // Fenstertitel = MLF-Titel + Account, damit drei Inventare nicht verwechselt werden.
            child.on('page-title-updated', (e, t) => { e.preventDefault(); child.setTitle(`${t} – ${label(v)}${EDITION ? ` · ${EDITION}` : ''}`); });
            child.webContents.on('before-input-event', (e, input) => {
                if (input.type === 'keyDown' && (input.key === 'F12' || ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i'))) {
                    child.webContents.toggleDevTools(); e.preventDefault();
                }
            });
        }
    });
}

function setupSession(acc) {
    const ses = session.fromPartition(acc.partition);
    if (ses.__mlfReady) return;
    ses.__mlfReady = true;
    // Ohne „Electron/…“ im User-Agent, sonst lehnt Twitch den Login als eingebetteten Browser ab.
    ses.setUserAgent(ses.getUserAgent().replace(/ (Electron|DreamingCrownfall|dreamingcrownfall)\/\S+/gi, ''));
    // Nur die Spielseite darf Benachrichtigungen zeigen (landen als System-Benachrichtigung).
    ses.setPermissionRequestHandler((wc, permission, cb, details) => {
        let host = '';
        try { host = new URL(details.requestingUrl).hostname; } catch {}
        cb(isGame(host) && ['notifications', 'clipboard-sanitized-write', 'fullscreen'].includes(permission));
    });
}

function addAccount(acc, focus = false) {
    setupSession(acc);
    const view = new WebContentsView({ webPreferences: webPrefs(acc) });
    // Durchsichtig: solange ein frisch gezeigter Tab noch kein Bild hat, scheint der Fenstergrund
    // (Schleierfarbe) durch — mit eigener Farbe zeigte Electron dort Grau (Aufnahme 17.10.).
    view.setBackgroundColor('#00000000');
    const v = { acc, view, name: null, guest: true, playerId: null, avatar: '', ready: false, failed: null };
    views.push(v);
    const wc = view.webContents;
    wireGameContents(wc, v);
    wc.on('before-input-event', (e, input) => handleKeys(e, input, wc));
    wc.on('did-start-loading', pushTabs);
    watchReady(v);
    wc.on('did-stop-loading', () => { refreshIdentity(v); setTimeout(() => tabStatus?.refresh(), 3000); });
    vitals?.watch(v);
    win.contentView.addChildView(view);
    wc.loadURL(START_URL);
    warmUp(v);
    layout();
    if (focus) select(views.length - 1); else pushTabs();
    return v;
}

// Ein Tab, der nie sichtbar war, hat im Renderer 0×0 Pixel. Das Spiel wählt dann beim Laden das
// Layout „mobile-landscape“ und blendet die ganze Fußleiste (Tickets, Gebote) aus; der Weg zurück
// nach „desktop“ beim ersten Zeigen stellt sie nicht wieder her — die Alt-Tabs standen ohne Footer
// da, bis man neu lud (Luce, 17.10.). Deshalb läuft jeder neue Tab sichtbar UNTER dem aktiven an,
// bis die Spielseite ihr Layout gewählt hat; danach behält er seine Größe auch versteckt.
function warmUp(v) {
    v.warming = true;
    const wc = v.view.webContents;
    const started = Date.now();
    const done = () => {
        if (!v.warming) return;
        v.warming = false;
        if (views[active] === v || wc.isDestroyed()) return;
        v.view.setVisible(false);
    };
    const poll = async () => {
        if (!v.warming || wc.isDestroyed()) return;
        let mode = null;
        // mainFrame: antwortet auch, solange die Seite noch lädt (siehe watchReady).
        try { mode = await wc.mainFrame.executeJavaScript("document.querySelector('[data-role=shell]')?.dataset.layoutMode || null"); } catch {}
        if (mode || Date.now() - started > 20000) done();
        else setTimeout(poll, 500);
    };
    wc.once('dom-ready', poll);
}

// Tab entfernen = Account abmelden und seine Sitzung löschen (Cookies, Speicher). Der letzte Tab bleibt.
async function removeAccount(i) {
    const v = views[i];
    if (!v || views.length < 2) return;
    // Einstellungen sichern, bevor die Sitzung gelöscht wird; ein neuer Tab desselben Accounts bekommt sie zurück.
    await accountSettings?.beforeRemove(v);
    if (views[i] !== v) return;
    accountSettings?.forget(v);
    views.splice(i, 1);
    notifier?.resetAccount(v);
    home?.forget(v);
    tabStatus?.forget(v);
    win.contentView.removeChildView(v.view);
    v.view.webContents.close();
    try { await session.fromPartition(v.acc.partition).clearStorageData(); } catch {}
    saveAccounts();
    if (lastGame >= i) lastGame = Math.max(0, lastGame - 1);
    select(active < 0 ? active : Math.min(active >= i ? Math.max(0, active - 1) : active, views.length - 1));
}

// ---- Fenster ----------------------------------------------------------------------------------

// Nach einer Größenänderung des Fensters setzt Chromium die SVG-Texte der King-Wall (Werte je Block)
// nicht neu: sie stehen weiter an der alten Stelle — klein hinter den Blöcken (keine Werte), groß als
// Reihe unter der Wall, obwohl das DOM stimmt (Luce 17.10.; die installierte App, immer maximiert, sah es
// nie). Ein Wechsel der Unterschneidung zwingt das Neusetzen — in allen Account-Tabs, auch versteckten.
const KING_TEXT_JS = `(() => { const st = document.querySelector('[data-role="king-shared-renderer-stage"]');
    if (st) st.style.fontKerning = st.style.fontKerning === 'none' ? 'auto' : 'none'; })()`;
function resetKingText() {
    for (const v of views) if (!v.view.webContents.isDestroyed()) v.view.webContents.executeJavaScript(KING_TEXT_JS).catch(() => {});
}

function createWindow() {
    const ws = windowState.load({ width: 1600, height: 1000 + TAB_BAR_HEIGHT });
    win = new BaseWindow({
        width: ws.width, height: ws.height, ...(ws.x != null ? { x: ws.x, y: ws.y } : {}),
        title: APP_TITLE,
        icon: ICON,
        backgroundColor: '#14101c',
        show: !autostart.startHidden, // Autostart: erst im Tray, Fenster über „Show“
        // Ohne Systemrahmen (seit 0.7.0): die Account-Leiste ist die Fensterleiste — ziehen zum
        // Verschieben, eigene Knöpfe für Minimieren/Maximieren/Schließen (tabs.html).
        frame: false,
        minWidth: 900, minHeight: 600,
    });
    // Grund des Fensters in Schleierfarbe: hat ein frisch gezeigter Tab noch gar nichts gezeichnet (z. B.
    // nach Neuladen im Hintergrund), sah man sonst ~0,15 s Grau (#171717, Aufnahme 17.10.).
    win.setBackgroundColor(VEIL_BG);
    win.contentView.setBackgroundColor(VEIL_BG);
    if (ws.maximized) win.maximize();
    windowState.track(win);
    win.setMenu(null);

    tabBar = new WebContentsView({ webPreferences: {
        preload: path.join(__dirname, 'tabs-preload.js'), contextIsolation: true, sandbox: true,
    } });
    tabBar.setBackgroundColor('#14101c');
    tooltip.attach(tabBar.webContents, { forward: true });
    tabBar.webContents.loadFile(path.join(__dirname, 'tabs.html'));
    tabBar.webContents.on('before-input-event', (e, input) => { const wc = activeContents(); if (wc) handleKeys(e, input, wc); });
    win.contentView.addChildView(tabBar);
    overlay = createOverlay({
        win, onRetry: () => serverWatch.now(),
        onSignin: () => signIn(views[active]),
        onGuest: () => { const v = views[active]; if (!v) return; v.acc.guestOk = true; saveAccounts(); syncOverlay(); },
    });

    stats = createStats({
        win, setting: appSettings.get, onSettingsChange: appSettings.onChange,
        onChange: () => { home?.push(); hud?.update(); },
        wire: (wc) => { escMenu.attach(wc); tooltip.attach(wc); wc.on('before-input-event', (e, input) => handleKeys(e, input, wc)); },
    });
    wiki = createWiki({ win, wire: (wc) => { escMenu.attach(wc); tooltip.attach(wc); wc.on('before-input-event', (e, input) => handleKeys(e, input, wc)); } });
    // Stats ein-/ausgeschaltet: Tab-Leiste nachziehen; wer gerade auf Stats steht, geht zurück ins Spiel.
    appSettings.onChange(() => { if (active === STATS && !stats.enabled()) select(lastGame); else pushTabs(); });
    tabStatus = startTabStatus({ views, onChange: pushTabs });
    accountSettings = startAccountSettings({ views });
    startPlanWatch();
    let shownKing = null;
    setInterval(() => { const k = notifier?.kingNow()?.playerId || null; if (k !== shownKing) { shownKing = k; pushTabs(); } }, 5000);
    home = createHome({ win, views, label, stats, kingNow: () => notifier?.kingNow() || null, onSelect: (i, tab) => select(i, tab) });
    home.view.webContents.on('before-input-event', (e, input) => handleKeys(e, input, home.view.webContents));
    escMenu.attach(home.view.webContents);
    tooltip.attach(home.view.webContents);
    for (const acc of loadAccounts()) addAccount(acc);
    saveAccounts();
    removeOrphanSessions();

    // Unter X11 (Mint/.deb) kommt Maximieren ohne 'resize' oder mit alten Maßen an → die Views
    // blieben alt groß, unten abgeschnitten. Deshalb alle Fenster-Ereignisse plus ein Nachlauf.
    let settle = 0;
    const relayout = () => { layout(); clearTimeout(settle); settle = setTimeout(() => { layout(); resetKingText(); }, 150); };
    for (const ev of ['resize', 'maximize', 'unmaximize', 'restore', 'enter-full-screen', 'leave-full-screen']) win.on(ev, relayout);
    // Maximieren-Knopf der Leiste zeigt den Zustand (□ bzw. ❐).
    for (const ev of ['maximize', 'unmaximize']) win.on(ev, pushTabs);
    // Hauptfenster zu = App beenden. 'window-all-closed' allein reicht nicht: das HUD und
    // ausgekoppelte Fenster sind auch Fenster und hielten die App sonst am Leben.
    win.on('close', (e) => { if (quitReady) return; e.preventDefault(); prepareQuit().then(() => win?.close()); });
    win.on('closed', () => app.quit());
    // Wieder vorn, was beim Beenden vorn war. Home/Stats erst nach dem Vorbereiten der Tabs
    // (primeTabs verschleiert alles außer dem vorderen Spiel-Tab).
    const ses = loadSession();
    const game = Number.isInteger(ses.lastGame) && views[ses.lastGame] ? ses.lastGame : 0;
    select(Number.isInteger(ses.front) && views[ses.front] ? ses.front : game);
    primeTabs().catch((e) => { priming = false; console.error(`[dcf] Tabs vorbereiten: ${e.message}`); syncOverlay(); })
        .then(() => { if (ses.front === HOME || ses.front === STATS || ses.front === WIKI) select(ses.front, undefined, { quiet: true }); });
}

// Settings im aktiven Tab öffnen, auf einer bestimmten Seite (Tray › Check for updates).
function showSettingsPage(page) {
    win.show(); win.focus();
    if (active < 0) select(lastGame);
    const wc = views[active]?.view.webContents;
    if (wc) wc.executeJavaScript(`window.dcfOpenSettings && window.dcfOpenSettings(${JSON.stringify(page)})`).catch(() => {});
}

function createTray() {
    tray = new Tray(nativeImage.createFromPath(TRAY_ICON));
    tray.setToolTip(APP_TITLE);
    tray.on('click', () => { win.show(); win.focus(); });
    buildTrayMenu();
}
// Neu gebaut, wenn sich ein Häkchen von außen ändert (HUD per F2).
function buildTrayMenu() {
    if (!tray) return;
    const show = () => { win.show(); win.focus(); };
    if (updateLock?.locked()) { tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Show', click: show }, { type: 'separator' }, { label: 'Quit', click: () => app.quit() }])); return; }
    tray.setContextMenu(Menu.buildFromTemplate([
        { label: 'Show', click: show },
        { label: 'HUD (F2)', type: 'checkbox', checked: !!hud?.isOpen(), click: () => hud?.toggle() },
        { label: 'Take the tour', click: () => { win.show(); win.focus(); if (active < 0) select(lastGame);
            views[active]?.view.webContents.executeJavaScript('window.dcfStartTour && window.dcfStartTour()').catch(() => {}); } },
        { label: 'Reload all tabs', click: () => { loadAppLayer(); views.forEach((v) => v.view.webContents.reloadIgnoringCache()); } },
        { label: 'Check for updates', click: () => { showSettingsPage('about'); updater?.check(); } },
        { label: 'Test notification', click: () => notifier?.test() },
        { label: 'Start with system', type: 'checkbox', checked: autostart.enabled(),
          click: (item) => { try { appSettings.setAutostart(item.checked); } catch (e) { console.error(`[dcf] Autostart: ${e.message}`); } } },
        { label: 'DevTools (current tab)', click: () => activeContents()?.openDevTools({ mode: 'detach' }) },
        { type: 'separator' },
        { label: 'Quit', click: () => app.quit() },
    ]));
}

// Ziele der globalen Tastenkürzel.
const shortcutActions = {
    toggle() { if (win.isVisible() && win.isFocused()) win.hide(); else { win.show(); win.focus(); } },
    next() { win.show(); win.focus(); select(active < 0 ? 0 : (active + 1) % views.length); },
    chat() {
        win.show(); win.focus();
        if (active < 0) select(lastGame);
        views[active]?.view.webContents.executeJavaScript(`(() => { const c = [...document.querySelectorAll('.mcf-chat__form [data-role="chat-input"], .mcf-chat__form textarea.mcfo-chatgrow')].find((e) => e.offsetParent); if (c) c.focus(); })()`).catch(() => {});
    },
};

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on('second-instance', () => { if (win) { win.show(); win.focus(); } });

    app.whenReady().then(async () => {
        console.log(`[dcf] DreamingCrownfall ${app.getVersion()}`);
        // Neue Installation = noch keine accounts.json: Willkommen-Schritte, Spiel-Ebene startet
        // wie die Website. Bestehende Installationen bekommen beides nicht (nichts ändert sich).
        const fresh = !fs.existsSync(ACCOUNTS_FILE());
        appSettings.init();
        try { autostart.refresh(appSettings.get('autostart.hidden') !== false); } catch (e) { console.error(`[dcf] Autostart: ${e.message}`); }
        // Neue Installation: eigene Willkommen-Schritte statt „Welcome to the new design“.
        if (fresh) { appSettings.set('game.plain', true); appSettings.set('app.layoutIntro', true); }
        else if (!appSettings.get('app.onboarded')) appSettings.set('app.onboarded', true);
        initPerfReport();
        vitals = startVitals({ views, setting: appSettings.get, label });
        loadAppLayer();
        createWindow();
        hud = createHud({ views, stats, icon: ICON, kingNow: () => notifier?.kingNow() || null, onToggle: () => buildTrayMenu(),
            openStats: (tab) => { win.show(); win.focus(); select(STATS, tab); },
            refocus: () => { win.focus(); activeContents()?.focus(); } });
        if (loadSession().hud === true && !autostart.startHidden) hud.open();
        createTray();
        startShortcuts({ setting: appSettings.get, onSettingsChange: appSettings.onChange, actions: shortcutActions });
        updater = startUpdater({ icon: ICON });
        updateLock = startUpdateLock({ getWin: () => win, views, updater, onLock: () => {
            tabBar?.setVisible(false);
            home?.setVisible(false);
            stats?.view()?.setVisible(false);
            wiki?.view()?.setVisible(false);
            hud?.close();
            buildTrayMenu();
        } });
        addons = loadAddons({ views, icon: ICON });
        const watching = () => win && win.isVisible() && !win.isMinimized() && win.isFocused();
        notifier = startNotifier({
            views, icon: ICON, setting: appSettings.get,
            isFocused: watching,
            isWatching: (i) => watching() && active === i,
            focusTab: (i) => { win.show(); win.focus(); if (i != null && i >= 0) select(i); },
            toast: (t, onClick) => toasts.show(t, onClick),
        });
        startDiscord({
            setting: appSettings.get,
            onSettingsChange: appSettings.onChange,
            activeAccount: () => { const v = views[active < 0 ? lastGame : active]; return v && !v.guest ? v.name : null; },
            kingOfMine: () => notifier.kingOfMine(),
            startedAt: Date.now(),
        });
    });

    app.on('window-all-closed', () => app.quit());
    // Tray › Quit, Update-Neustart: auch dann erst Abschied (prepareQuit), dann wirklich beenden.
    app.on('before-quit', (e) => { if (quitReady) return; e.preventDefault(); prepareQuit().then(() => app.quit()); });
}
