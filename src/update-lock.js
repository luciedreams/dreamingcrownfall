// Pflicht-Update: Luce kann eine Mindestversion festlegen (required-version.json im öffentlichen Repo,
// gesetzt vom Release-Skript mit --pflicht erst NACH dem fertigen Build). Ist die laufende App älter, sperrt sie
// sofort: alle Spiel-Tabs werden geleert (Seite about:blank, also kein Socket, keine Gebote), alle Neben-
// fenster (HUD, ausgekoppelte Fenster, Login) geschlossen, und eine Sperrseite deckt das ganze Fenster ab.
// Dort läuft das Update (über updater.js: Laden, „Restart to update“; ohne Auto-Update der Download-Link).
//
// Geprüft wird beim Start und alle 30 min; gesperrt wird alle 2 min erneut nach dem Update gesehen.
// Ohne Netz oder wenn GitHub nicht antwortet, sperrt die App NICHT neu — es gilt der zuletzt bekannte Wert
// (<Profil>/required-version.json). Wer einmal als veraltet erkannt wurde, bleibt also auch offline gesperrt,
// alle anderen nicht. Fehlt die Datei im Repo (404), gibt es keine Mindestversion.
// Zum Ansehen im Projektordner: DCF_FAKE_REQUIRED=9.9.9.

const { app, BrowserWindow, WebContentsView, ipcMain, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const URL_REQUIRED = 'https://raw.githubusercontent.com/luciedreams/dreamingcrownfall/main/required-version.json';
const RELEASES = 'https://github.com/luciedreams/dreamingcrownfall/releases/latest';
const CHECK_MS = 30 * 60 * 1000;
const LOCKED_RECHECK_MS = 2 * 60 * 1000;
const VALID = /^\d+\.\d+\.\d+$/;

const newer = (a, b) => {
    const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0); }
    return false;
};

module.exports = function startUpdateLock({ getWin, views, updater, onLock }) {
    const current = app.getVersion();
    const FILE = path.join(app.getPath('userData'), 'required-version.json');
    const fake = VALID.test(process.env.DCF_FAKE_REQUIRED || '') ? process.env.DCF_FAKE_REQUIRED : null;
    let required = null;
    let view = null;

    try { const v = JSON.parse(fs.readFileSync(FILE, 'utf8')).version; if (VALID.test(v)) required = v; } catch {}
    if (fake) required = fake;

    const locked = () => !!required && newer(required, current);

    // Neue Nebenfenster nach der Sperre gleich wieder zu (HUD über Tray/Kurzbefehl, Popouts, Login).
    const closeNew = (_e, w) => { setImmediate(() => { if (!w.isDestroyed()) w.close(); }); };

    function lock() {
        const win = getWin();
        if (view || !win) return;
        console.warn(`[dcf] Pflicht-Update: ${current} ist älter als ${required}, App gesperrt`);
        for (const v of views) { try { v.view.webContents.loadURL('about:blank'); } catch {} }
        for (const w of BrowserWindow.getAllWindows()) { if (w !== win && !w.isDestroyed()) w.close(); }
        app.on('browser-window-created', closeNew);
        view = new WebContentsView({ webPreferences: {
            preload: path.join(__dirname, 'update-lock-preload.js'), contextIsolation: true, sandbox: true,
        } });
        view.setBackgroundColor('#120d1c');
        view.webContents.loadFile(path.join(__dirname, 'update-lock.html'));
        try { onLock(); } catch (e) { console.error(`[dcf] Pflicht-Update: ${e.message}`); }
        // Wache: der Start (primeTabs) und andere Stellen holen Ansichten später wieder nach vorn — ein leerer,
        // durchsichtiger Spiel-Tab lag dann über der Sperrseite und fing alle Klicks ab (Quit tat nichts, 08.12.).
        const guard = () => {
            for (const v of views) { try { if (v.view.getVisible()) v.view.setVisible(false); } catch {} }
            const ch = win.contentView.children;
            if (ch[ch.length - 1] !== view) layout();
        };
        guard();
        setInterval(guard, 300);
        view.webContents.focus();
        updater?.check();
        setInterval(() => {
            const s = updater?.state();
            if (s && !['checking', 'downloading', 'ready', 'dev'].includes(s.status)) updater.check();
        }, LOCKED_RECHECK_MS);
    }

    function layout() {
        const win = getWin();
        if (!view || !win) return;
        const { width, height } = win.getContentBounds();
        win.contentView.addChildView(view);   // immer ganz oben
        view.setBounds({ x: 0, y: 0, width, height });
    }

    function setRequired(v) {
        const was = locked();
        required = v;
        try { if (v) fs.writeFileSync(FILE, JSON.stringify({ version: v }) + '\n'); else fs.rmSync(FILE, { force: true }); } catch {}
        if (locked()) lock();
        else if (was && view) { console.log('[dcf] Pflicht-Update aufgehoben, Neustart'); app.relaunch(); app.quit(); }
    }

    async function fetchRequired() {
        if (fake) return;
        try {
            const r = await fetch(`${URL_REQUIRED}?t=${Date.now()}`, { cache: 'no-store' });
            if (r.status === 404) { setRequired(null); return; }
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const v = String((await r.json())?.version || '');
            setRequired(VALID.test(v) ? v : null);
        } catch (e) { console.warn(`[dcf] Pflicht-Update: Mindestversion nicht abrufbar (${e.message}), es gilt ${required || 'keine'}`); }
    }

    ipcMain.handle('dcf:lock:info', () => ({ current, required }));
    ipcMain.on('dcf:lock:quit', () => app.quit());
    ipcMain.on('dcf:lock:releases', () => shell.openExternal(RELEASES));

    if (locked()) lock();
    fetchRequired();
    setInterval(fetchRequired, CHECK_MS);
    return { locked, layout };
};
