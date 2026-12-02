    // =========================================================================================
    // GAME LAYOUT — the board as a game client, not a website (DreamingCrownfall 0.7.0)
    // =========================================================================================
    // Switch: Settings › General › Layout (app setting ui.gameLayout). Off = the classic layout,
    // untouched. On:
    //   1. a resource bar at the top instead of the header cards (click a value: as before)
    //   2. a hotbar at the bottom instead of the footer and the tray under the King
    //   3. keys for it: 1 / 5 / 0 bid, M more bids, U unbid, B autobid, R rebellion, F attack, Q W E A S D drinks,
    //      I inventory, P profile, Y achievements, J dailies, O shop, L leaderboards (also as buttons
    //      in the resource bar)
    //   4. the chat floats in the bottom-left or bottom-right corner and fades while nothing happens,
    //      sized by dragging its edges — or sits docked on the right as in the classic layout
    //      (ui.chatPlace, ui.chatW/H; 0.10.0)
    //   5. lanes and King as one arena without the website's boxes
    // Nothing of the game is moved in the DOM: its parts are hidden by a stylesheet and ours
    // read their values from them and click their buttons. Colours come from the chosen theme;
    // without one, DreamingCrownfall's violet and gold.
    // Windows are side panels like in an MMO, or (ui.sidePanels off) free windows as before: moved,
    // resized and minimised into the taskbar.
    // While you are King the bid chips turn into the toll field — then the game's own footer comes
    // back and the hotbar keeps only its King half, at the side.
    const GL_CSS_ID = 'dcf-gl-css';
    const GL_ON = 'html[data-dcf-gl]:not(#dcf-gl-a#dcf-gl-b)';
    // the chat floating in a corner (not docked) / windows as side panels (not free)
    const GL_FLOAT = GL_ON + ':not([data-dcf-gl-chat="docked"])';
    const GL_PANELS = GL_ON + ':not([data-dcf-gl-free])';
    const GL_CHAT_PLACES = ['left', 'right', 'docked'];
    let glOn = false, glTimer = 0, glChatIdle = 0, glBuilt = null;

    const glQ = (s, r = document) => r.querySelector(s);
    const glApi = () => (typeof window.dcfApp === 'object' && window.dcfApp) || null;
    const glWanted = () => { const a = glApi(); try { return !!a && a.settings()['ui.gameLayout'] !== false; } catch (e) { return false; } };
    // The app's settings as of the last change (glApply), so the half-second tick never asks the main process.
    let glCfg = {};
    // Side panels (default) or free windows; asked by core/windows.js as well.
    function glPanels() {
        if (!document.documentElement.hasAttribute('data-dcf-gl')) return false;
        return glCfg['ui.sidePanels'] !== false;
    }
    const glChatPlace = () => GL_CHAT_PLACES[glCfg['ui.chatPlace']] || 'left';

    // ---- colours of the theme -------------------------------------------------------------------
    const glRgb = s => {
        const m = /rgba?\(([^)]+)\)/.exec(s || '');
        if (!m) return null;
        const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
        return p.length >= 3 && (p[3] === undefined || p[3] > 0.08) ? p.slice(0, 3).map(Math.round) : null;
    };
    // panel/line/text/accent as "r, g, b"; the bid buttons take the theme's own button paint
    // (most themes draw buttons with a gradient) and its text colour.
    const GL_APP = { panel: [22, 15, 36], line: [180, 138, 232], text: [236, 228, 247], accent: [255, 211, 110],
        bidBg: 'radial-gradient(120% 95% at 50% 0%, #ffe08f, #c48a26 75%)', bidText: [29, 20, 5] };
    const glLight = c => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
    // An official theme (3c) paints the game with --mcf-ui-* (visualThemes.js applyMainPageTheme): the bars
    // take those, the bid buttons the theme's own ticket pictures (glOfficialSkin), so no gold paint here.
    function glOfficialPalette() {
        const shell = glQ('[data-role="shell"]');
        if (!shell) return null;
        const cs = getComputedStyle(shell);
        const c = name => officialHexRgb(cs.getPropertyValue('--mcf-ui-' + name));
        const panel = c('panel'), text = c('text');
        if (!panel || !text) return null;
        const line = c('border') || c('control-border') || GL_APP.line;
        const accent = c('focus') || c('gold') || text;
        return { panel, line, text, accent,
            bidBg: `radial-gradient(120% 95% at 50% 0%, rgba(${line.join(', ')}, .26), rgba(${panel.join(', ')}, .98) 72%)`, bidText: text };
    }
    function glPalette() {
        if (officialSiteId()) return glOfficialPalette() || GL_APP;   // official pick or the game's own (3c)
        if (!document.documentElement.hasAttribute('data-mcfo-theme')) return GL_APP;
        const st = el => (el ? getComputedStyle(el) : null);
        const cell = st(glQ('[data-role="metric-cell"]')), val = st(glQ('[data-role="tickets"]')), btn = st(glQ('.mcfo-unbid'));
        const text = glRgb(val && val.color) || GL_APP.text;
        const paint = btn && btn.backgroundImage && btn.backgroundImage !== 'none' ? btn.backgroundImage : (glRgb(btn && btn.backgroundColor) ? btn.backgroundColor : '');
        // Accent for text on the dark bars: the first colour of the button paint, if it is light enough to read.
        const stop = glRgb((/rgba?\([^)]+\)/.exec(paint) || [])[0]);
        return {
            panel: glRgb(cell && cell.backgroundColor) || GL_APP.panel,
            line: glRgb(cell && cell.borderTopColor) || GL_APP.line,
            text,
            accent: stop && glLight(stop) > 0.45 ? stop : text,
            bidBg: paint || GL_APP.bidBg,
            bidText: paint ? (glRgb(btn.color) || GL_APP.bidText) : GL_APP.bidText,
        };
    }
    let glPaletteKey = '';
    function glColours() {
        const p = glPalette();
        const key = JSON.stringify(p);
        if (key === glPaletteKey) return;
        glPaletteKey = key;
        const root = document.documentElement;
        for (const [k, v] of Object.entries(p)) root.style.setProperty('--gl-' + k, Array.isArray(v) ? v.join(', ') : v);
    }

    function glStyles() {
        if (document.getElementById(GL_CSS_ID)) return;
        const s = document.createElement('style');
        s.id = GL_CSS_ID;
        s.textContent = `
            /* 1 resource bar: the header cards make room (kept for their menus and values) */
            ${GL_ON} [data-role="top-status-region"] { height: 48px !important; min-height: 48px !important; overflow: hidden !important;
                background: linear-gradient(180deg, rgba(var(--gl-panel), .95), rgba(var(--gl-panel), 0)) !important; border: 0 !important; box-shadow: none !important; }
            ${GL_ON} [data-role="top-status-region"] > * { visibility: hidden !important; }
            .dcf-gl-res { position: fixed; top: 6px; left: 50%; transform: translateX(-50%); z-index: 50; display: flex; gap: 4px; align-items: center;
                padding: 4px 6px; border-radius: 14px; background: rgba(var(--gl-panel), .82); border: 1px solid rgba(var(--gl-line), .4);
                box-shadow: 0 8px 24px rgba(0, 0, 0, .45), inset 0 1px 0 rgba(255, 255, 255, .05); backdrop-filter: blur(6px);
                font: 700 14px/1 system-ui, sans-serif; color: rgb(var(--gl-text)); user-select: none; }
            .dcf-gl-res__c { display: flex; align-items: center; gap: 7px; padding: 5px 12px 5px 6px; border-radius: 10px; cursor: pointer; font-variant-numeric: tabular-nums; white-space: nowrap; }
            .dcf-gl-res__c:hover { background: rgba(var(--gl-line), .16); }
            .dcf-gl-res__ic { width: 22px; height: 22px; flex: none; filter: drop-shadow(0 1px 2px rgba(0, 0, 0, .45)); }
            .dcf-gl-res__dot { width: 7px; height: 7px; border-radius: 50%; background: #7fd99a; box-shadow: 0 0 8px #7fd99a; }
            .dcf-gl-res__dot[data-off] { background: rgba(var(--gl-text), .3); box-shadow: none; }
            .dcf-gl-res__sep { width: 1px; height: 20px; background: rgba(var(--gl-line), .3); }
            .dcf-gl-res__ev { font-weight: 600; font-size: 12px; opacity: .8; }
            .dcf-gl-res__ev b { color: rgb(var(--gl-accent)); opacity: 1; }
            .dcf-gl-res__rk { gap: 6px; font-weight: 800; font-size: 12.5px; font-variant-numeric: tabular-nums; }
            .dcf-gl-res__rk[hidden] { display: none; }
            .dcf-gl-res__rk b { display: inline-flex; align-items: center; gap: 4px; padding: 1px 5px; border-radius: 6px; }
            .dcf-gl-res__rk b.is-mine { background: rgba(255, 255, 255, .1); box-shadow: inset 0 -2px 0 currentColor; }
            .dcf-gl-res__rk i { font-style: normal; opacity: .45; }
            .dcf-gl-res__nav { display: flex; gap: 2px; }
            .dcf-gl-res__nav button { width: 32px; height: 30px; display: grid; place-items: center; padding: 0; border: 1px solid transparent; border-radius: 9px;
                background: none; color: rgba(var(--gl-text), .8); cursor: pointer; }
            .dcf-gl-res__nav button:hover { background: rgba(var(--gl-line), .16); color: rgb(var(--gl-text)); }
            .dcf-gl-res__nav button[data-on] { color: rgb(var(--gl-accent)); border-color: rgba(var(--gl-accent), .5); background: rgba(var(--gl-accent), .1); }
            .dcf-gl-res__nav button:focus:not(:focus-visible) { outline: none; }
            .dcf-gl-res__nav svg { width: 18px; height: 18px; }
            /* Gemstones (game v1.0.1): one cell, the four of them side by side (header/gemstones.js) */
            .dcf-gl-res__gems { gap: 10px; padding-right: 10px; cursor: default; }
            .dcf-gl-res__gems[hidden] { display: none; }
            .dcf-gl-res__gem { display: inline-flex; align-items: center; gap: 4px; }
            .dcf-gl-res__gem img { width: 18px; height: 18px; flex: none; filter: drop-shadow(0 1px 2px rgba(0, 0, 0, .45)); }
            .dcf-gl-res__fps { font-weight: 600; font-size: 11.5px; opacity: .65; padding: 0 8px 0 4px; white-space: nowrap; font-variant-numeric: tabular-nums; }
            ${GL_ON} .mcfo-fps { display: none !important; }
            /* Themes that put a plaque over the King tile (The Lost Bookshop's quote): the resource bar sits
               there now, so it moves over the left lane (shift from glTick) and stays visible. */
            ${GL_ON} [data-role="top-status-region"] > .mcfo-lb-plaque { visibility: visible !important; translate: var(--gl-plaque-dx, 0px) 0 !important; }
            ${GL_ON} [data-role="top-status-region"]:has(> .mcfo-lb-plaque) { overflow: visible !important; }

            /* 2 hotbar: the footer and the King's tray make room */
            ${GL_ON} [data-role="action-region"] { height: 92px !important; min-height: 92px !important;
                background: linear-gradient(0deg, rgba(var(--gl-panel), .95), rgba(var(--gl-panel), 0)) !important; border: 0 !important; box-shadow: none !important; }
            ${GL_ON}:not([data-dcf-gl-toll]) [data-role="action-region"] > * { visibility: hidden !important; }
            ${GL_ON} [data-role="king-action-tray"] { display: none !important; }
            .dcf-gl-bar { position: fixed; bottom: 10px; left: 50%; transform: translateX(-50%); z-index: 50; display: flex; align-items: stretch; gap: 10px;
                padding: 6px 10px 9px; border-radius: 14px; background: linear-gradient(180deg, rgba(var(--gl-panel), .94), rgba(var(--gl-panel), .98));
                border: 1px solid rgba(var(--gl-line), .45); box-shadow: 0 10px 28px rgba(0, 0, 0, .5), inset 0 1px 0 rgba(255, 255, 255, .06); user-select: none; }
            .dcf-gl-bar::before { content: ''; position: absolute; left: 18px; right: 18px; top: -1px; height: 2px; border-radius: 2px;
                background: linear-gradient(90deg, transparent, rgb(var(--gl-accent)) 30%, rgb(var(--gl-line)) 70%, transparent); opacity: .85; }
            /* King: the game's toll field and Royal Celebration button become a block in the hotbar's look,
               left of the hotbar's King half, both in the middle; the rest of the footer stays hidden. */
            ${GL_ON}[data-dcf-gl-toll] [data-role="action-region"] > :not([data-role="bid-area"]) { visibility: hidden !important; }
            ${GL_ON}[data-dcf-gl-toll] [data-role="bid-area"] { position: fixed !important; top: auto !important; left: auto !important; bottom: 10px !important; right: calc(50% + 6px) !important;
                width: auto !important; height: var(--gl-bar-h, 84px) !important; min-height: 0 !important; max-width: none !important; margin: 0 !important; transform: none !important; translate: none !important;
                display: flex !important; align-items: center !important; gap: 10px !important; padding: 0 14px !important; box-sizing: border-box !important; z-index: 50 !important;
                border-radius: 14px !important; background: linear-gradient(180deg, rgba(var(--gl-panel), .94), rgba(var(--gl-panel), .98)) !important;
                border: 1px solid rgba(var(--gl-line), .45) !important; box-shadow: 0 10px 28px rgba(0, 0, 0, .5), inset 0 1px 0 rgba(255, 255, 255, .06) !important; }
            html[data-dcf-gl-toll] .dcf-gl-bar { left: calc(50% + 6px); right: auto; transform: none; }
            ${GL_ON}[data-dcf-gl-toll] [data-role="bid-area"] .mcfo-rebellion { display: none !important; }
            /* Tile participation (MCF 0.11: Chicken Out, Spider Rush, Pinball Pursuit): the game puts its prompt and
               choice buttons at the front of its ticket rail, which the hotbar hides. They stay visible, at the foot
               of the tile they belong to (glPlaceParticipation: --gl-part-x/y is the bar's bottom centre, its top centre with data-dcf-part-top), else above
               the hotbar; the game itself switches them on and off (inline display). A and D are drinks here, so the
               buttons name the arrow keys (glKeepDrinkKeys keeps A and D away from the game). */
            ${GL_ON} [data-participation-controls] { visibility: visible !important; position: fixed !important; right: auto !important; bottom: auto !important;
                left: var(--gl-part-x, 50%) !important; top: var(--gl-part-y, calc(100% - var(--gl-bar-h, 84px) - 32px)) !important;
                transform: translate(-50%, -100%) !important; z-index: 51 !important; gap: 10px !important;
                padding: 8px 14px !important; border-radius: 12px; background: linear-gradient(180deg, rgba(var(--gl-panel), .94), rgba(var(--gl-panel), .98));
                border: 1px solid rgba(var(--gl-line), .45); box-shadow: 0 10px 28px rgba(0, 0, 0, .5), inset 0 1px 0 rgba(255, 255, 255, .06); }
            ${GL_ON} [data-participation-controls][data-dcf-part-top] { transform: translate(-50%, 0) !important; }
            ${GL_ON} [data-participation-controls] > [role="status"] { max-width: none !important; font: 700 13px/1.2 system-ui, sans-serif !important; color: rgb(var(--gl-text)) !important; }
            ${GL_ON} [data-participation-option="left"]::before { content: '\\2190\\00a0'; }
            ${GL_ON} [data-participation-option="right"]::after { content: '\\00a0\\2192'; }
            /* The choice at a glance: the game marks it only in a dark green. Chosen = accent with a glow and a tick,
               the other one dimmed; sent but not confirmed yet (data-pending) = dashed accent edge, nothing pulses. */
            ${GL_ON} [data-participation-controls] button { transition: opacity .15s, box-shadow .15s; }
            ${GL_ON} [data-participation-controls] button[aria-pressed="true"] { background: rgb(var(--gl-accent)) !important; border: 1px solid rgb(var(--gl-accent)) !important;
                color: #160f24 !important; text-transform: uppercase; letter-spacing: .04em; box-shadow: 0 0 14px rgba(var(--gl-accent), .55); }
            ${GL_ON} [data-participation-controls] button[aria-pressed="true"]::before { content: '\\2713\\00a0'; }
            ${GL_ON} [data-participation-controls] button[aria-pressed="true"][data-participation-option="left"]::before { content: '\\2713\\00a0\\2190\\00a0'; }
            ${GL_ON} [data-participation-controls] button[data-pending] { border: 1px dashed rgb(var(--gl-accent)) !important; }
            ${GL_ON} [data-participation-controls]:has(button[aria-pressed="true"], button[data-pending]) button:not([aria-pressed="true"]):not([data-pending]) { opacity: .5; }
            /* Combo Breaker's countdown (last minute of the clock): the game draws it at the top; down here it sits above
               the left bucket, next to the two values that decide when to take the jackpot. */
            ${GL_ON} g:has(> text[data-tile-family-id="Combo Breaker"]) > text[data-runtime-status] { transform: translateY(920px); }
            html:not([data-dcf-gl-toll]) .dcf-gl-bar button[data-king-only], html[data-dcf-gl-toll] .dcf-gl-bar button[data-not-king] { display: none; }
            html[data-dcf-gl-toll] .dcf-gl-bar__grp[data-grp="bids"], html[data-dcf-gl-toll] .dcf-gl-bar__div { display: none; }
            .dcf-gl-bar__grp { display: flex; flex-direction: column; gap: 4px; }
            .dcf-gl-bar__gl { font: 800 9.5px/1 system-ui, sans-serif; letter-spacing: .16em; text-transform: uppercase; color: rgba(var(--gl-text), .6); padding-left: 2px; }
            .dcf-gl-bar__row { display: flex; gap: 6px; }
            .dcf-gl-bar__div { width: 1px; margin: 14px 2px 0; background: rgba(var(--gl-line), .3); }
            .dcf-gl-bar button { position: relative; width: 66px; height: 52px; border-radius: 10px; padding: 0; cursor: pointer; display: grid; place-items: center;
                border: 1px solid rgba(var(--gl-line), .45); color: rgb(var(--gl-text)); font: 800 16px/1 system-ui, sans-serif;
                background: radial-gradient(120% 95% at 50% 0%, rgba(var(--gl-line), .26), rgba(var(--gl-panel), .98) 72%);
                box-shadow: inset 0 0 0 2px rgba(0, 0, 0, .4), inset 0 2px 0 rgba(255, 255, 255, .08), 0 3px 8px rgba(0, 0, 0, .35); transition: transform 80ms, box-shadow 120ms, border-color 120ms; }
            .dcf-gl-bar button:hover { border-color: rgb(var(--gl-accent)); box-shadow: inset 0 0 0 2px rgba(0, 0, 0, .4), 0 0 14px rgba(var(--gl-accent), .35); }
            .dcf-gl-bar button:focus:not(:focus-visible) { outline: none; }
            .dcf-gl-bar button[data-hit] { transform: scale(.94); border-color: rgb(var(--gl-accent)); }
            .dcf-gl-bar button[data-off] { opacity: .45; filter: grayscale(.6); }
            .dcf-gl-bar button.bid { background: var(--gl-bidBg); color: rgb(var(--gl-bidText)); border-color: rgba(255, 255, 255, .5); }
            .dcf-gl-bar button.warn { background: radial-gradient(120% 95% at 50% 0%, rgba(224, 122, 122, .5), rgba(var(--gl-panel), .98) 72%); border-color: rgba(224, 122, 122, .6); }
            .dcf-gl-bar button svg { width: 26px; height: 26px; filter: drop-shadow(0 2px 2px rgba(0, 0, 0, .45)); }
            .dcf-gl-bar__k { position: absolute; left: 5px; top: 4px; font: 800 10px/1 system-ui, sans-serif; color: rgb(var(--gl-accent)); text-shadow: 0 1px 2px rgba(0, 0, 0, .9); }
            .dcf-gl-bar__n { position: absolute; bottom: 4px; left: 0; right: 0; font: 700 8.5px/1 system-ui, sans-serif; letter-spacing: .05em; text-transform: uppercase; color: rgba(var(--gl-text), .85); text-shadow: 0 1px 2px rgba(0, 0, 0, .9); }
            .dcf-gl-bar button.bid .dcf-gl-bar__k { color: rgb(var(--gl-bidText)); text-shadow: none; }
            /* Official theme (3c): the bid buttons ARE the theme's tickets, as the game draws its own
               (app.js: a 96 x 40 picture, the amount on it, no frame, a drop shadow) */
            .dcf-gl-bar button.bid[data-ticket] { width: 96px; background: none; border: 0; box-shadow: none; filter: drop-shadow(0 3px 3px rgba(0, 0, 0, .4)); }
            .dcf-gl-bar button.bid[data-ticket]:hover { box-shadow: none; filter: drop-shadow(0 3px 3px rgba(0, 0, 0, .4)) drop-shadow(0 0 8px rgba(var(--gl-accent), .45)) brightness(1.08); }
            .dcf-gl-bar button.bid[data-ticket][data-hit] { box-shadow: none; }
            .dcf-gl-bar__ticket { position: absolute; left: 0; top: 50%; width: 96px; height: 40px; translate: 0 -50%; pointer-events: none; }
            .dcf-gl-bar button.bid[data-ticket] > span:not(.dcf-gl-bar__k) { position: relative; font: 700 19px/1 var(--mcf-player-font-bid_buttons, inherit); letter-spacing: .04em; color: var(--dcf-ticket-ink, #fff); }
            .dcf-gl-bar button.bid[data-ticket] .dcf-gl-bar__k { top: 2px; left: 4px; color: rgb(var(--gl-text)); text-shadow: 0 1px 2px rgba(0, 0, 0, .9); }
            .dcf-gl-res img.dcf-gl-res__ic { object-fit: contain; }
            .dcf-gl-bar button[data-busy] { border-color: rgb(var(--gl-accent)); box-shadow: inset 0 0 0 2px rgba(0, 0, 0, .4), 0 0 14px rgba(var(--gl-accent), .45); }
            /* attack running: what it is doing, at the bottom of the King tile */
            .dcf-gl-atk { position: fixed; z-index: 48; transform: translateX(-50%); display: flex; align-items: center; gap: 9px; padding: 8px 14px 8px 10px; border-radius: 12px; cursor: pointer;
                background: linear-gradient(180deg, rgba(var(--gl-panel), .96), rgba(var(--gl-panel), .9)); border: 1px solid rgba(var(--gl-accent), .6);
                box-shadow: 0 0 18px rgba(var(--gl-accent), .25), 0 10px 26px rgba(0, 0, 0, .5); color: rgb(var(--gl-text));
                font: 800 12.5px/1 system-ui, sans-serif; letter-spacing: .06em; white-space: nowrap; user-select: none; animation: dcf-gl-in .18s ease-out; }
            .dcf-gl-atk[hidden] { display: none; }
            .dcf-gl-atk i { width: 9px; height: 9px; border-radius: 50%; background: rgb(var(--gl-accent)); box-shadow: 0 0 8px rgb(var(--gl-accent)); flex: none; }
            .dcf-gl-atk small { font-weight: 600; letter-spacing: 0; opacity: .6; margin-left: 4px; }
            .dcf-gl-atk[data-state="warn"] { border-color: rgba(224, 122, 122, .75); box-shadow: 0 0 18px rgba(224, 122, 122, .3), 0 10px 26px rgba(0, 0, 0, .5); }
            .dcf-gl-atk[data-state="warn"] i { background: #e07a7a; box-shadow: 0 0 8px #e07a7a; }
            @keyframes dcf-gl-in { from { opacity: 0; transform: translate(-50%, 6px); } to { opacity: 1; transform: translateX(-50%); } }
            .dcf-gl-bar button[data-tone]:not([data-tone="off"]) { border-color: #7fd99a; box-shadow: inset 0 0 0 2px rgba(0, 0, 0, .4), 0 0 12px rgba(127, 217, 154, .35); }
            .dcf-gl-bar button[data-tone="alert"] { border-color: #e07a7a; box-shadow: inset 0 0 0 2px rgba(0, 0, 0, .4), 0 0 12px rgba(224, 122, 122, .45); }
            .dcf-gl-bar button[hidden] { display: none; }
            .dcf-gl-bar button.has-n > span:first-child { margin-top: -10px; }
            /* dots of the hidden header and footer (glBadges) */
            .dcf-gl-res__nav button { position: relative; }
            .dcf-gl-res__nav button[data-dcf-count]::after { content: attr(data-dcf-count); position: absolute; top: -5px; right: -5px; min-width: 15px; height: 15px; padding: 0 3px;
                box-sizing: border-box; border-radius: 8px; background: #ffcf4d; color: #2a1c05; font: 900 10px/15px system-ui, sans-serif; text-align: center; box-shadow: 0 0 0 2px rgba(var(--gl-panel), 1); }
            .dcf-gl-res__nav button[data-dcf-dot]::after, .dcf-gl-bar button[data-dcf-quest]::before { content: ''; position: absolute; width: 8px; height: 8px; border-radius: 50%;
                background: #ffcf4d; box-shadow: 0 0 0 2px rgba(var(--gl-panel), 1), 0 0 8px #ffcf4d; }
            .dcf-gl-res__nav button[data-dcf-dot]::after { top: -2px; right: -2px; }
            .dcf-gl-bar button[data-dcf-quest]::before { top: 4px; right: 5px; }
            /* More (M): the bigger chips */
            .mcfo-menu--glmore { padding: 10px 12px 12px; }
            .dcf-gl-more__head { font: 800 11px/1 system-ui, sans-serif; letter-spacing: .14em; text-transform: uppercase; opacity: .7; margin-bottom: 9px; }
            .dcf-gl-more__grid { display: grid; grid-template-columns: repeat(4, 66px); gap: 6px; }
            .mcfo-menu--glmore .dcf-gl-more__chip { display: grid; place-items: center; text-align: center; width: 66px; height: 44px; padding: 0; border-radius: 10px; border: 1px solid rgba(255, 255, 255, .5); cursor: pointer;
                background: var(--gl-bidBg, radial-gradient(120% 95% at 50% 0%, #ffe08f, #c48a26 75%)); color: rgb(var(--gl-bidText, 29, 20, 5)); font: 800 15px/1 system-ui, sans-serif;
                box-shadow: inset 0 0 0 2px rgba(0, 0, 0, .25), 0 3px 8px rgba(0, 0, 0, .35); transition: transform 80ms; }
            .mcfo-menu--glmore .dcf-gl-more__chip:hover:not(:disabled) { transform: translateY(-1px); }
            .mcfo-menu--glmore .dcf-gl-more__chip[data-hit] { transform: scale(.94); }
            .mcfo-menu--glmore .dcf-gl-more__chip:disabled { opacity: .4; cursor: not-allowed; }
            .dcf-gl-more__note { margin-top: 9px; max-width: 282px; font: 500 11.5px/1.35 system-ui, sans-serif; opacity: .7; }

            /* 4 chat: floating in a bottom corner, see-through, fades while quiet; size from dragging its edges
               (--gl-chat-w/h), never higher than the room under the resource bar. Docked: the classic column. */
            ${GL_FLOAT} [data-role="desktop-chat-pane"] { position: fixed !important; left: 14px !important; right: auto !important; bottom: 12px !important; top: auto !important;
                width: min(var(--gl-chat-w, 480px), calc(100vw - 28px)) !important; height: min(var(--gl-chat-h, 50vh), calc(100vh - 68px)) !important;
                max-height: calc(100vh - 68px) !important; margin: 0 !important; z-index: 40 !important; transition: opacity .6s ease; }
            ${GL_FLOAT}[data-dcf-gl-chat="right"] [data-role="desktop-chat-pane"] { left: auto !important; right: 14px !important; }
            /* minimised it covers nothing, so it does not fade */
            ${GL_FLOAT}:not([data-dcf-gl-chatmin]) [data-role="desktop-chat-pane"][data-dcf-gl-idle]:not(:hover):not(:focus-within):not([data-dcf-gl-sizing]) { opacity: .28; }
            ${GL_FLOAT} [data-role="chat-pane"] { height: 100% !important; background: rgba(var(--gl-panel), .38) !important; backdrop-filter: blur(6px);
                border: 1px solid rgba(var(--gl-line), .22) !important; border-radius: 12px !important; box-shadow: 0 10px 30px rgba(0, 0, 0, .3) !important; }
            ${GL_FLOAT} [data-role="chat-pane"] .mcf-chat__header { background: transparent !important; border-color: rgba(var(--gl-line), .15) !important; box-shadow: none !important; }
            ${GL_ON} [data-role="chat-status"] { display: none !important; }
            /* Folding makes no sense for a chat that floats in its corner; docked it folds as before. Pop-out: never in the game layout. */
            ${GL_FLOAT} [data-role="chat-pane"] [data-role="chat-collapse"], ${GL_ON} [data-role="chat-pane"] .mcfo-chatpop-btn { display: none !important; }
            ${GL_FLOAT} [data-role="chat-messages"] { background: transparent !important; }
            ${GL_FLOAT} [data-role="lane-play-region"] { grid-template-columns: minmax(0, 1fr) !important; }
            /* the edges of the floating chat: top, inner side and the inner top corner */
            .dcf-gl-cgrip { display: none; }
            ${GL_FLOAT} [data-role="desktop-chat-pane"] > .dcf-gl-cgrip { display: block; position: absolute; z-index: 6; }
            ${GL_FLOAT} .dcf-gl-cgrip[data-e="n"] { top: 0; left: 12px; right: 12px; height: 8px; cursor: ns-resize; }
            ${GL_FLOAT}:not([data-dcf-gl-chat="right"]) .dcf-gl-cgrip[data-e="x"] { right: 0; top: 12px; bottom: 12px; width: 8px; cursor: ew-resize; }
            ${GL_FLOAT}[data-dcf-gl-chat="right"] .dcf-gl-cgrip[data-e="x"] { left: 0; top: 12px; bottom: 12px; width: 8px; cursor: ew-resize; }
            ${GL_FLOAT}:not([data-dcf-gl-chat="right"]) .dcf-gl-cgrip[data-e="c"] { right: 0; top: 0; width: 14px; height: 14px; cursor: nesw-resize; }
            ${GL_FLOAT}[data-dcf-gl-chat="right"] .dcf-gl-cgrip[data-e="c"] { left: 0; top: 0; width: 14px; height: 14px; cursor: nwse-resize; }
            ${GL_FLOAT} [data-role="desktop-chat-pane"]:is(:hover, [data-dcf-gl-sizing]) > [data-role="chat-pane"] { border-color: rgba(var(--gl-line), .45) !important; }
            /* where the chat sits: a button in its header, the same choice as in Settings › General › Layout */
            .dcf-gl-chatplace { display: none; }
            ${GL_ON} .mcf-chat:not([data-collapsed="true"]) .dcf-gl-chatplace { display: grid; width: 30px; height: 30px; padding: 0; box-sizing: border-box; place-items: center;
                border: 1px solid rgba(var(--gl-line), .4); border-radius: 7px; background: rgba(var(--gl-panel), .7); color: rgb(var(--gl-text)); cursor: pointer; }
            ${GL_ON} .dcf-gl-chatplace:hover { border-color: rgb(var(--gl-accent)); }
            ${GL_ON} .dcf-gl-chatplace svg { width: 16px; height: 16px; }
            ${GL_ON} .mcf-chat:not([data-collapsed="true"]) .mcf-chat__header { grid-template-columns: minmax(0, 1fr) !important; grid-auto-flow: column; grid-auto-columns: auto; }
            /* minimised floating chat (ui.chatMin): only the input line, a button in it brings the rest back */
            .dcf-gl-chatmin, .dcf-gl-chatmax { display: none; }
            ${GL_FLOAT} .mcf-chat:not([data-collapsed="true"]) .dcf-gl-chatmin, ${GL_FLOAT}[data-dcf-gl-chatmin] .dcf-gl-chatmax { display: grid; width: 30px; height: 30px;
                padding: 0; box-sizing: border-box; place-items: center; flex: 0 0 auto; align-self: center;
                border: 1px solid rgba(var(--gl-line), .4); border-radius: 7px; background: rgba(var(--gl-panel), .7); color: rgb(var(--gl-text)); cursor: pointer; }
            ${GL_ON} :is(.dcf-gl-chatmin, .dcf-gl-chatmax):hover { border-color: rgb(var(--gl-accent)); }
            /* new lines while minimised: a count on the arrow, and the arrow lit */
            ${GL_ON} .dcf-gl-chatmax { position: relative; }
            ${GL_ON} .dcf-gl-chatmax[data-unread] { border-color: rgb(var(--gl-accent)); box-shadow: 0 0 10px rgba(var(--gl-accent), .5); }
            ${GL_ON} .dcf-gl-chatmax[data-unread]::after { content: attr(data-unread); position: absolute; top: -7px; right: -7px; min-width: 16px; height: 16px; padding: 0 4px;
                box-sizing: border-box; border-radius: 8px; background: rgb(var(--gl-accent)); color: #160f24; font: 800 10px/16px system-ui, sans-serif; text-align: center; }
            ${GL_ON} :is(.dcf-gl-chatmin, .dcf-gl-chatmax) svg { width: 16px; height: 16px; }
            ${GL_FLOAT}[data-dcf-gl-chatmin] [data-role="desktop-chat-pane"] { height: auto !important; }
            ${GL_FLOAT}[data-dcf-gl-chatmin] [data-role="chat-pane"] { height: auto !important; }
            ${GL_FLOAT}[data-dcf-gl-chatmin] [data-role="chat-pane"] > :is(.mcf-chat__header, .mcf-chat__body),
            ${GL_FLOAT}[data-dcf-gl-chatmin] [data-role="desktop-chat-pane"] > .dcf-gl-cgrip { display: none !important; }

            /* side panels instead of free windows (inline position and size from dragging are overruled) */
            ${GL_PANELS} .mcfo-win[data-dcf-side] { position: fixed !important; top: 56px !important; bottom: 104px !important; height: auto !important;
                min-width: 0 !important; max-width: none !important; transform: none !important; z-index: 45 !important;
                border-radius: 14px !important; box-shadow: 0 18px 50px rgba(0, 0, 0, .55), 0 0 0 1px rgba(var(--gl-line), .35) !important; }
            ${GL_PANELS} .mcfo-win[data-dcf-side="left"] { left: 14px !important; right: auto !important; width: var(--gl-w-left, min(760px, 40vw)) !important; }
            ${GL_PANELS} .mcfo-win[data-dcf-side="right"] { right: 14px !important; left: auto !important; width: var(--gl-w-right, min(760px, 40vw)) !important; }
            /* the inner edge of a panel: drag to make it wider or narrower (kept per side) */
            .dcf-gl-grip { display: none; }
            ${GL_PANELS} .mcfo-win[data-dcf-side] > .dcf-gl-grip { display: block; position: absolute; top: 0; bottom: 0; width: 10px; z-index: 5; cursor: ew-resize; }
            ${GL_PANELS} .mcfo-win[data-dcf-side="left"] > .dcf-gl-grip { right: 0; }
            ${GL_PANELS} .mcfo-win[data-dcf-side="right"] > .dcf-gl-grip { left: 0; }
            ${GL_PANELS} .mcfo-win[data-dcf-side] > .dcf-gl-grip:hover, ${GL_PANELS} .mcfo-win[data-dcf-side] > .dcf-gl-grip[data-drag] { background: linear-gradient(90deg, transparent 3px, rgba(var(--gl-accent), .6) 3px 7px, transparent 7px); }
            ${GL_PANELS} .mcfo-win[data-dcf-side] > :is(.mcfo-win__grip, .mcfo-win__edge) { display: none !important; }
            ${GL_PANELS} .mcfo-win[data-dcf-side] > .mcfo-win__head { cursor: default !important; }
            ${GL_PANELS} .mcfo-win[data-dcf-side] [data-mcfo-win="min"] { display: none !important; }
            ${GL_PANELS} .mcfo-taskbar { display: none !important; }
            ${GL_ON} .mcfo-win [data-dcf="pop"] { display: none !important; }
            /* free windows: the taskbar under the resource bar on the left, where neither chat nor hotbar is */
            ${GL_ON}[data-dcf-gl-free] .mcfo-taskbar { top: 58px !important; bottom: auto !important; }

            /* 5 arena: one board, no website boxes */
            ${GL_ON} [data-role="main-region"] { gap: 0 !important; border-radius: 14px; outline: 1px solid rgba(var(--gl-line), .38);
                box-shadow: 0 0 0 1px rgba(0, 0, 0, .4), 0 0 40px rgba(var(--gl-line), .16); overflow: hidden; }
            ${GL_ON} [data-role="lane-panel"], ${GL_ON} [data-role="king-pane"] { border: 0 !important; border-radius: 0 !important; box-shadow: none !important; margin: 0 !important; }
            ${GL_ON} [data-role="king-pane"] { border-left: 1px solid rgba(var(--gl-accent), .25) !important; border-right: 1px solid rgba(var(--gl-accent), .25) !important; }
            /* While you are King and the chat floats into the middle: hotbar and toll field move aside together (glTick). */
            ${GL_ON}[data-dcf-gl-toll] [data-role="bid-area"] { right: calc(50% + 6px - var(--gl-toll-dx, 0px)) !important; }
            html[data-dcf-gl-toll] .dcf-gl-bar { left: calc(50% + 6px + var(--gl-toll-dx, 0px)); }
            @media (prefers-reduced-motion: reduce) { ${GL_ON} [data-role="desktop-chat-pane"] { transition: none; } }`;
        (document.head || document.documentElement).appendChild(s);
    }

    // ---- side panels ------------------------------------------------------------------------------
    // Windows of the game's pages are side panels here, one per side, like the frames in an MMO:
    // what you are (inventory, profile, achievements) on the left above the chat, what the game
    // offers (shop, dailies, leaderboards, the rest) on the right. No moving, no minimising, no
    // taskbar; the same key, Esc or ✕ closes. Classic layout: free windows as before.
    const GL_LEFT = ['/inventory', '/profile', '/achievements'];
    function glSideOf(path) { return GL_LEFT.includes(String(path).replace(/\/+$/, '')) ? 'left' : 'right'; }
    // A panel opened (or brought back): the other one on that side gives way.
    function glSideOpened(path) {
        try { if (!glOn || !glPanels()) return; } catch (e) { return; }
        const side = glSideOf(path);
        for (const [p, w] of [...windows.entries()]) {
            if (p !== path && w.el && !w.min && w.el.dataset.dcfSide === side && p !== CHAT_WIN) closeWindow(p);
        }
    }

    // ---- resource icons (own, Luce 17.10.: nicer than the game's) and what a click does -----------
    const GL_RES = [
        { role: 'tickets', name: 'Tickets', hint: 'ticket history',
          run: el => { if (settings.ticketHistory !== false) showTicketHistory(el); },
          svg: '<defs><linearGradient id="glr-t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff9cc0"/><stop offset="1" stop-color="#e0457a"/></linearGradient></defs>'
             + '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h13A2.5 2.5 0 0 1 21 7.5v2a2.5 2.5 0 0 0 0 5v2a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5v-2a2.5 2.5 0 0 0 0-5Z" fill="url(#glr-t)" stroke="#6b1735" stroke-width="1.1"/>'
             + '<path d="M15 5.6v12.8" stroke="#fff" stroke-opacity=".7" stroke-width="1.2" stroke-dasharray="1.6 1.6"/>'
             + '<path d="m9 9.2.9 1.8 2 .3-1.45 1.4.35 2-1.8-.95-1.8.95.35-2L6.1 11.3l2-.3Z" fill="#fff"/>' },
        { role: 'current-points', name: 'Points', hint: 'loadouts',
          run: el => { if (settings.pointsLoadouts !== false) showLoadoutMenu(el); },
          svg: '<defs><linearGradient id="glr-p" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d9b8ff"/><stop offset="1" stop-color="#7b4fd6"/></linearGradient></defs>'
             + '<path d="M12 2.5 20.2 7v10L12 21.5 3.8 17V7Z" fill="url(#glr-p)" stroke="#2e1660" stroke-width="1.1" stroke-linejoin="round"/>'
             + '<path d="M12 6.8 13.6 10l3.5.5-2.55 2.45.6 3.5L12 14.8l-3.15 1.65.6-3.5L6.9 10.5l3.5-.5Z" fill="#fff"/>' },
        { role: 'gold', name: 'Gold', hint: 'shop',
          run: () => glTogglePage('shop-nav'),
          svg: '<defs><radialGradient id="glr-g" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#fff1b8"/><stop offset=".55" stop-color="#ffcf4d"/><stop offset="1" stop-color="#c4851a"/></radialGradient></defs>'
             + '<circle cx="12" cy="12" r="9" fill="url(#glr-g)" stroke="#7a4a07" stroke-width="1.1"/>'
             + '<circle cx="12" cy="12" r="6.6" fill="none" stroke="#a8670f" stroke-opacity=".55" stroke-width="1"/>'
             + '<path d="M7.8 14.6 7 9.3l2.6 2 2.4-3.3 2.4 3.3 2.6-2-.8 5.3Z" fill="#8a5509" fill-opacity=".85"/>' },
        { role: 'diamonds', name: 'Diamonds', hint: 'buy diamonds',
          run: () => openPage('/payment/packages', 'Buy Diamonds'),
          svg: '<defs><linearGradient id="glr-d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c9f6ff"/><stop offset="1" stop-color="#2f8fd6"/></linearGradient></defs>'
             + '<path d="M7 4h10l4 5.2L12 20.5 3 9.2Z" fill="url(#glr-d)" stroke="#0f3f6b" stroke-width="1.1" stroke-linejoin="round"/>'
             + '<path d="M3 9.2h18M9.2 4 8 9.2l4 11.3 4-11.3L14.8 4" fill="none" stroke="#0f3f6b" stroke-opacity=".55" stroke-width=".9" stroke-linejoin="round"/>'
             + '<path d="M8 9.2 12 4l4 5.2" fill="#fff" fill-opacity=".35"/>' },
    ];

    // ---- pieces -----------------------------------------------------------------------------------
    const GL_ICON = {
        // Rebel: a cracked crown (rising against the King); Attack: two crossed swords. Until 0.17.8 both were
        // one sword — the second sword of Attack ran along the first, so the two buttons looked the same (Luce).
        rebel: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5Z"/><path d="M12 5v4l-2 3 3 2-1 5"/>',
        more: '<circle cx="12" cy="7" r="3.2"/><path d="M8.8 7v4c0 1.8 1.4 3.2 3.2 3.2s3.2-1.4 3.2-3.2V7"/><path d="M5 17h14M7 21h10"/>',
        unbid: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
        attack: '<path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="M13 19l6-6M16 16l4 4M19 21l2-2"/>'
              + '<path d="M9.5 17.5 21 6V3h-3L6.5 14.5"/><path d="M11 19l-6-6M8 16l-4 4M5 21l-2-2"/>',
        auto: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3"/><circle cx="12" cy="12" r="4"/>',
        crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5Z"/><path d="M5 19h14"/>',
    };
    const glSvg = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GL_ICON[n]}</svg>`;
    const GL_DRINKS = ['Water', 'Lava', 'Bomb', 'Milk', 'Acid', 'Mystery'];
    const glDrink = n => glQ(`[data-role="king-action-tray"] .mcfo-drink[title^="${n}"]`);
    // key → what it does. Pages open like from the account menu (core/anchors.js PAGES).
    const GL_DRINK_KEYS = 'QWEASD';
    const GL_SLOTS = [
        // Slots with a menu (open) open it at the hotbar button — the game's own buttons are hidden,
        // a menu anchored there would open in a corner.
        { grp: 'bids', id: 'rebel', key: 'R', name: 'Rebel', cls: 'warn', icon: 'rebel', target: () => glQ('.mcfo-rebellion'),
          open: b => (settings.rebellionPanel ? (isRoyalMode() ? showCelebrationPopup : showRebellionPopup)(b) : glQ('.mcfo-rebellion')?.click()) },
        { grp: 'bids', id: 'b1', key: '1', text: '×1', name: 'Bid 1', cls: 'bid', target: () => glQ('[data-role="bid-1"]') },
        { grp: 'bids', id: 'b5', key: '5', text: '×5', name: 'Bid 5', cls: 'bid', target: () => glQ('[data-role="bid-5"]') },
        { grp: 'bids', id: 'b10', key: '0', text: '×10', name: 'Bid 10', cls: 'bid', target: () => glQ('[data-role="bid-10"]') },
        // Every chip beyond ×10 that is unlocked: the game's 25 … 1K and the app's 10K … 1B (0.9.0).
        { grp: 'bids', id: 'more', key: 'M', name: 'More', icon: 'more', target: () => glQ('[data-role="bid-10"]'), open: b => glMoreMenu(b) },
        { grp: 'bids', id: 'unbid', key: 'U', name: 'Unbid', icon: 'unbid', target: () => glQ('.mcfo-unbid') },
        // Autobid opens its menu right at the hotbar; the button shows whether it runs and how much.
        { grp: 'bids', id: 'auto', key: 'B', name: 'Autobid', icon: 'auto', auto: true, target: () => glQ('.mcfo-autobid'), open: b => showAutobidMenu(b) },
        // Attack when free is the app's copy of the game's button (the game's own one stays 0×0 under it).
        // While you are King there is nothing to attack: the same place and key open the Royal Celebrations.
        { grp: 'king', id: 'celeb', key: 'F', name: 'Celebrate', icon: 'crown', kingOnly: true, target: () => glQ('.mcfo-rebellion'),
          open: b => (settings.rebellionPanel ? showCelebrationPopup(b) : glQ('.mcfo-rebellion')?.click()) },
        { grp: 'king', id: 'attack', key: 'F', name: 'Attack', cls: 'warn', icon: 'attack', notKing: true,
          target: () => glQ('[data-role="king-action-tray"] .mcfo-attack') || glQ('[data-role="king-action-tray"] .mcf-king-attack-placeholder:not([hidden])') },
        ...GL_DRINKS.map((n, i) => ({ grp: 'king', id: 'drink-' + n, key: GL_DRINK_KEYS[i], name: n, drink: n, target: () => glDrink(n),
          open: b => { const bev = BEVERAGES.find(x => x.label === n); if (bev) showBeveragePanel(bev, b); } })),
    ];
    // Pages: buttons in the resource bar and keys (I and P asked for by Luce, the rest alike).
    const GL_PAGES = [
        { key: 'I', page: 'inventory-nav', name: 'Inventory', icon: '<path d="M21 8l-9-5-9 5 9 5 9-5Z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>' },
        { key: 'P', page: 'profile-nav', name: 'Profile', icon: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>' },
        { key: 'Y', page: 'achievements', name: 'Achievements', icon: '<circle cx="12" cy="15" r="5"/><path d="M8.5 11.5 6 3h4l2 5 2-5h4l-2.5 8.5"/>' },
        { key: 'J', page: 'dailies-nav', name: 'Dailies', icon: '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>' },
        { key: 'O', page: 'shop-nav', name: 'Shop', icon: '<path d="M6 7h12l1 14H5L6 7Z"/><path d="M9 7a3 3 0 0 1 6 0"/>' },
        { key: 'L', page: 'leaderboards-nav', name: 'Leaderboards', icon: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0Z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>' },
    ];
    // ---- More (M): the bigger bid chips --------------------------------------------------------
    // The game's 25 … 1K and the app's 10K … 1B (rail/extra-chips.js) sit in the hidden footer. A
    // chip counts when it is unlocked — the game sets hidden on the ones that are not, the rail's
    // folding only hides them by CSS. A click presses that chip itself, looked up afresh, with the
    // game's locks (disabled); the menu stays open for the next bid.
    function glChipAmount(c) {
        if (c.hasAttribute('data-mcfo-bid')) return Number(c.getAttribute('data-mcfo-bid'));
        return Number((/^bid-(\d+)$/.exec(c.getAttribute('data-role') || '') || [])[1]) || 0;
    }
    function glMoreChips() {
        return [...document.querySelectorAll('[data-role="bid-area"] button')]
            .filter(c => glChipAmount(c) > 10 && !c.hidden)
            .sort((a, b) => glChipAmount(a) - glChipAmount(b));
    }
    function glChipByAmount(n) {
        return glMoreChips().find(c => glChipAmount(c) === n) || null;
    }
    function glMoreMenu(anchor) {
        const menu = showPanel(anchor, 'mcfo-menu--glmore', m => {
            m.innerHTML = '<div class="dcf-gl-more__head">More bids</div><div class="dcf-gl-more__grid"></div><div class="dcf-gl-more__note"></div>';
        }, { centre: true });
        if (!menu) return;   // the second press closes it
        const draw = () => {
            if (!menu.isConnected) { clearInterval(timer); return; }
            const chips = glMoreChips();
            const grid = menu.querySelector('.dcf-gl-more__grid');
            const key = chips.map(c => glChipAmount(c) + (c.disabled ? '-' : '')).join(',');
            if (grid._k !== key) {
                grid._k = key;
                grid.textContent = '';
                for (const c of chips) {
                    const n = glChipAmount(c);
                    const b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'dcf-gl-more__chip';
                    b.textContent = '\u00d7' + (c.textContent || '').trim();
                    b.title = `Bid ${n.toLocaleString()} tickets`;
                    b.disabled = c.disabled;
                    b.addEventListener('click', e => {
                        e.stopPropagation();
                        const chip = glChipByAmount(n);
                        if (!chip || chip.disabled) return;
                        keepMenuOnce = true;
                        setTimeout(() => { keepMenuOnce = false; }, 0);
                        chip.click();
                        b.setAttribute('data-hit', '');
                        setTimeout(() => b.removeAttribute('data-hit'), 120);
                    });
                    grid.append(b);
                }
            }
            const note = menu.querySelector('.dcf-gl-more__note');
            const text = chips.length ? 'The menu stays open for the next bid. M or a click outside closes it.'
                                      : 'Bigger chips unlock at ten times their amount in tickets.';
            if (note.textContent !== text) note.textContent = text;
        };
        const timer = setInterval(draw, 500);
        draw();
        placePanel(anchor, menu);
    }

    // The same key or button closes the page again, like a bag in a game.
    function glTogglePage(pageKey) {
        const p = PAGES[pageKey];
        if (!p) return;
        const w = windows.get(p.path);
        if (w && !w.min && !w.lazy) closeWindow(p.path); else openPage(p.path, p.title);
    }

    function glBuild() {
        if (glBuilt) return glBuilt;
        // 1 resource bar
        const res = document.createElement('div');
        res.className = 'dcf-gl-res';
        const chips = GL_RES.map(r => {
            const c = document.createElement('div');
            c.className = 'dcf-gl-res__c';
            c.title = `${r.name} · click: ${r.hint}`;
            c.insertAdjacentHTML('beforeend', `<svg class="dcf-gl-res__ic" viewBox="0 0 24 24" aria-hidden="true">${r.svg}</svg>`);
            const v = document.createElement('span');
            c.append(v);
            let dot = null;
            if (r.role === 'tickets') { dot = document.createElement('i'); dot.className = 'dcf-gl-res__dot'; c.append(dot); }
            // Menus open right here; stopPropagation, or the click that opens one also closes it.
            c.addEventListener('click', e => { e.stopPropagation(); r.run(c); });
            res.append(c);
            return { roleName: r.role, r, c, v, dot };
        });
        // Gemstones: no card of the game behind it, values from window.__dcfGems (header/gemstones.js).
        const gems = document.createElement('div');
        gems.className = 'dcf-gl-res__c dcf-gl-res__gems';
        gems.hidden = true;
        const gemNums = new Map();
        for (const g of GEMS) {
            const x = document.createElement('span');
            x.className = 'dcf-gl-res__gem';
            const img = document.createElement('img');
            img.src = gemIcon(g.key); img.alt = '';
            const b = document.createElement('span');
            b.textContent = '–';
            x.append(img, b);
            gems.append(x);
            gemNums.set(g.key, b);
        }
        res.append(gems);
        const sep = document.createElement('i');
        sep.className = 'dcf-gl-res__sep';
        const ev = document.createElement('div');
        ev.className = 'dcf-gl-res__c dcf-gl-res__ev';
        ev.title = 'Upcoming tilesets';
        ev.addEventListener('click', e => { e.stopPropagation(); showEvents(ev); });
        // Rival Kingdoms (0.19.0): only while a week runs, the kingdoms' score, yours marked; a click opens the page.
        const rk = document.createElement('div');
        rk.className = 'dcf-gl-res__c dcf-gl-res__rk';
        rk.hidden = true;
        rk.addEventListener('click', e => { e.stopPropagation(); glTogglePage('rival-kingdoms'); });
        const fps = document.createElement('span');
        fps.className = 'dcf-gl-res__fps';
        const sep2 = document.createElement('i');
        sep2.className = 'dcf-gl-res__sep';
        const pages = new Map();
        const nav = document.createElement('div');
        nav.className = 'dcf-gl-res__nav';
        for (const pg of GL_PAGES) {
            const b = document.createElement('button');
            b.type = 'button';
            b.title = `${pg.name} (${pg.key})`;
            b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${pg.icon}</svg>`;
            b.addEventListener('click', e => {
                e.stopPropagation();
                // Rewards waiting: the Dailies button claims them all (Luce's choice); J opens the page.
                if (pg.page === 'dailies-nav' && dailyWaiting()) { claimDailies(false); return; }
                glTogglePage(pg.page);
            });
            nav.append(b);
            pages.set(pg.page, b);
        }
        res.append(sep, ev, rk, fps, sep2, nav);

        // 2 hotbar
        const bar = document.createElement('div');
        bar.className = 'dcf-gl-bar';
        const buttons = new Map();
        for (const [grp, label] of [['bids', 'Bids'], ['king', 'King']]) {
            if (grp === 'king') { const d = document.createElement('i'); d.className = 'dcf-gl-bar__div'; bar.append(d); }
            const g = document.createElement('div');
            g.className = 'dcf-gl-bar__grp';
            g.dataset.grp = grp;
            const gl = document.createElement('span');
            gl.className = 'dcf-gl-bar__gl';
            gl.textContent = label;
            const row = document.createElement('div');
            row.className = 'dcf-gl-bar__row';
            for (const s of GL_SLOTS.filter(x => x.grp === grp)) {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = (s.cls || '') + (s.text ? '' : ' has-n');
                b.title = `${s.name} (${s.key})`;
                b.innerHTML = `<span>${s.text || (s.icon ? glSvg(s.icon) : '')}</span><span class="dcf-gl-bar__k">${s.key}</span>` + (s.text ? '' : `<span class="dcf-gl-bar__n">${s.name}</span>`);
                // stopPropagation: the menus close on any click that reaches the page — the opening one included.
                b.addEventListener('click', e => { e.stopPropagation(); glFire(s); });
                if (s.kingOnly) b.dataset.kingOnly = '';
                if (s.notKing) b.dataset.notKing = '';
                row.append(b);
                buttons.set(s.id, b);
            }
            g.append(gl, row);
            bar.append(g);
        }
        // Attack status at the bottom of the King tile; a click cancels, like the button itself.
        const atk = document.createElement('div');
        atk.className = 'dcf-gl-atk';
        atk.hidden = true;
        atk.innerHTML = '<i></i><span></span><small>click to cancel</small>';
        atk.addEventListener('click', e => { e.stopPropagation(); const s = GL_SLOTS.find(x => x.id === 'attack'); if (s) glFire(s); });
        glBuilt = { res, chips, gems, gemNums, ev, rk, fps, bar, buttons, pages, atk };
        return glBuilt;
    }

    function glFire(s) {
        const t = s.target();
        const b = glBuilt && glBuilt.buttons.get(s.id);
        if (b) { b.setAttribute('data-hit', ''); setTimeout(() => b.removeAttribute('data-hit'), 120); }
        if (s.open) { if (t && b) s.open(b); return; }
        if (t && !t.disabled) t.click();
    }

    // ---- tile participation: the choice bar in the tile it belongs to ------------------------------
    // The game builds one bar for all lanes and does not say which lane it serves. Its own module knows:
    // a dynamic import of the same URL returns the same module instance, with the same rows. Players get
    // the bar at the foot of their lane, the King steering a Pinball tile at the foot of the King tile.
    // Without the module (renamed in an update) the bar stays above the hotbar.
    let glPartMod = null, glPartModUrl = '';
    function glPartModule() {
        if (glPartMod || glPartModUrl) return glPartMod;
        const res = performance.getEntriesByType('resource').find(r => /\/prodViewer\/participationLane\.js(\?|$)/.test(r.name));
        const app = [...document.querySelectorAll('script[type="module"][src]')].find(s => /\/immutable-assets\/[^/]+\/app\.js(\?|$)/.test(s.src));
        glPartModUrl = (res && res.name) || (app && app.src.replace(/app\.js(\?.*)?$/, 'prodViewer/participationLane.js')) || '';
        if (glPartModUrl) import(glPartModUrl).then(m => { glPartMod = m; glPlaceParticipation(); }).catch(() => {});
        return null;
    }
    function glParticipationRect() {
        const m = glPartModule();
        if (!m || typeof m.participationLanes !== 'function') return null;
        const rows = m.participationLanes().filter(r => r && !r.retired && r.state && r.state.principal && r.base && r.base.payload && r.base.payload.redundant && r.base.payload.redundant.phase === 'RUNNING');
        const row = rows.find(r => (r.state.mode === 'king' ? r.state.principal.participantId === (r.state.king && r.state.king.participantId) : !!r.controller));
        if (!row) return null;
        if (row.state.mode === 'king') { const k = glQ('[data-role="king-pane"]'); return k && { r: k.getBoundingClientRect(), king: true }; }
        const key = row.base.laneKey || (row.scope && row.scope.laneKey);
        const stage = [...document.querySelectorAll('[data-lane-stage-active-lane-key]')].find(s => s.getAttribute('data-lane-stage-active-lane-key') === key);
        const panel = stage && (stage.closest('[data-role="lane-panel"]') || stage);
        return panel ? { r: panel.getBoundingClientRect(), king: false, el: panel } : null;
    }
    // A tile's own status line (Combo Breaker's countdown): the game draws it in the middle of the tile, by default
    // right where the bar sits. The bar moves just below it, only while the two would actually overlap.
    function glPartBelowStatus(el, x, y, bar) {
        const h = bar.offsetHeight, w = bar.offsetWidth;
        for (const t of el.querySelectorAll('text[data-runtime-status]')) {
            const s = t.getBoundingClientRect();
            if (s.width && s.top < y + h && s.bottom > y && s.left < x + w / 2 && s.right > x - w / 2) return Math.ceil(s.bottom) + 6;
        }
        return y;
    }
    function glPlaceParticipation() {
        const bar = glQ('[data-participation-controls]');
        if (!glOn || !bar) return;
        // The game shows and hides it (inline display): follow that at once, not only on the next tick.
        if (!bar.__dcfGlObs) { bar.__dcfGlObs = true; new MutationObserver(() => glPlaceParticipation()).observe(bar, { attributes: true, attributeFilter: ['style'] }); }
        if (bar.style.display === 'none') return;
        const at = glParticipationRect(), r = at && at.r;
        let x = innerWidth / 2, y = innerHeight - 22 - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gl-bar-h')) || 84) - 10;
        // Players: at the top of their lane, under the tile's name — at the foot it covered the buckets and their
        // points (Luce, Chicken Out). The King steering Pinball: at the foot of the King tile, its top holds the reign.
        const top = !!(r && r.width && !at.king);
        if (r && r.width) { x = r.left + r.width / 2; y = at.king ? r.bottom - 28 : glPartBelowStatus(at.el, x, r.top + 84, bar); }
        bar.toggleAttribute('data-dcf-part-top', top);
        // position: fixed counts from the nearest transformed ancestor (the game's bid-area is one), not the window.
        let cb = bar.parentElement;
        while (cb && cb !== document.body) { const cs = getComputedStyle(cb); if (cs.transform !== 'none' || cs.filter !== 'none' || /paint|layout|strict|content/.test(cs.contain)) break; cb = cb.parentElement; }
        const o = cb && cb !== document.body ? cb.getBoundingClientRect() : { left: 0, top: 0 };
        const px = Math.round(x - o.left) + 'px', py = Math.round(y - o.top) + 'px';
        if (bar.style.getPropertyValue('--gl-part-x') !== px) bar.style.setProperty('--gl-part-x', px);
        if (bar.style.getPropertyValue('--gl-part-y') !== py) bar.style.setProperty('--gl-part-y', py);
    }

    // Values, states and the drinks' pictures follow the game every half second.
    // Official theme (3c): the pictures of the theme where the bars show the game's things — the currency
    // icons of the header cards, the gemstones of the theme, the ticket pictures of the game's bid buttons.
    // Only while one is on (or one equipped in the game, 3c officialSiteId); leaving it reloads the page,
    // so nothing has to be put back.
    function glOfficialSkin() {
        if (!officialSiteId()) return;
        for (const ch of glBuilt.chips) {
            const val = glQ(`[data-role="${ch.roleName}"]`);
            const img = val && val.closest('[data-role="metric-cell"]')?.querySelector('img');
            const src = img && img.getAttribute('src');
            if (!src || ch.icSrc === src) continue;
            ch.icSrc = src;
            const ic = document.createElement('img');
            ic.className = 'dcf-gl-res__ic';
            ic.alt = '';
            ic.src = src;
            ch.c.querySelector('.dcf-gl-res__ic')?.replaceWith(ic);
        }
        const icons = officialSiteSection()?.currencyIcons || {};
        for (const [key, num] of glBuilt.gemNums) {
            const img = num.previousElementSibling;
            const src = officialAssetPath(icons[key]);
            if (img && src && img.getAttribute('src') !== src) img.src = src;
        }
        for (const [id, n] of [['b1', 1], ['b5', 5], ['b10', 10]]) {
            const b = glBuilt.buttons.get(id);
            const game = glQ(`[data-role="bid-${n}"]`);
            const src = game?.querySelector('img.mcfBidTicketImage')?.getAttribute('src');
            if (!b || !src || b.dataset.ticket === src) continue;
            b.dataset.ticket = src;
            let t = b.querySelector('.dcf-gl-bar__ticket');
            if (!t) { t = document.createElement('img'); t.className = 'dcf-gl-bar__ticket'; t.alt = ''; b.prepend(t); }
            t.src = src;
            // The amount as the game writes it on its ticket: its text and its ink.
            const label = game.querySelector('.mcfBidTicketImageLabel');
            const amount = b.querySelector('span:not(.dcf-gl-bar__k)');
            if (label && amount) {
                amount.textContent = label.textContent.trim() || amount.textContent;
                b.style.setProperty('--dcf-ticket-ink', getComputedStyle(label).color);
            }
        }
    }

    // ---- Rival Kingdoms chip (0.19.0) --------------------------------------------------------------
    // One request a minute, and only while this tab is in sight; the answer carries this account's
    // kingdom (viewer.assignment), so every account tab marks its own.
    const GL_RK = { red: ['Embercourt', '#ff868a', '\u2668'], blue: ['Tidemark', '#82caff', '\u224b'], orange: ['Copperreach', '#ffad71', '\u25a5'],
        yellow: ['Sunspire', '#ffe278', '\u2600'], green: ['Alderwatch', '#82eaa8', '\u2766'], purple: ['Starveil', '#d2a8ff', '\u2727'] };
    let glRkAt = 0, glRkBusy = false;
    async function glRkPoll() {
        if (!glOn || !glBuilt || glRkBusy || document.hidden || Date.now() - glRkAt < 60000) return;
        glRkBusy = true;
        glRkAt = Date.now();
        try {
            const r = await fetch('/api/rival-kingdoms', { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(8000) });
            if (r.ok) glRkDraw(await r.json());
        } catch (e) { /* the chip keeps its last state */ }
        glRkBusy = false;
    }
    function glRkDraw(d) {
        const el = glBuilt && glBuilt.rk;
        if (!el) return;
        const w = d && d.week;
        const live = !!(w && w.state === 'live' && Date.now() < Number(w.endsAtMs) && Array.isArray(w.kingdoms) && w.kingdoms.length);
        el.hidden = !live;
        if (!live) return;
        const mine = d.viewer && d.viewer.assignment && d.viewer.assignment.color;
        const look = c => GL_RK[c] || [String(c), '#c8cdd6', '\u25c6'];
        const ks = [...w.kingdoms].sort((a, b) => a.rank - b.rank);
        const shown = ks.length <= 3 ? ks : ks.filter((k, i) => i < 2 || k.color === mine);
        const html = shown.map(k => `<b class="${k.color === mine ? 'is-mine' : ''}" style="color:${look(k.color)[1]}">${look(k.color)[2]} ${number(k.score)}</b>`).join('<i>:</i>');
        if (el.innerHTML !== html) el.innerHTML = html;
        const t = 'Rival Kingdoms \u00b7 ' + ks.map(k => `${look(k.color)[0]} ${number(k.score)}`).join(' \u00b7 ')
            + (mine ? ` \u00b7 your kingdom: ${look(mine)[0]}` : '') + ' \u00b7 click: standings';
        if (el.title !== t && !el.matches(':hover')) el.title = t;
    }

    function glTick() {
        if (!glOn || !glBuilt) return;
        glRkPoll();
        glColours();
        glOfficialSkin();
        glPlaceParticipation();
        for (const ch of glBuilt.chips) {
            const val = glQ(`[data-role="${ch.roleName}"]`);
            ch.v.textContent = (val && val.textContent.trim()) || '–';
            const cell = val && val.closest('[data-role="metric-cell"]');
            if (ch.dot) {
                const earning = /earning tickets/i.test(cell ? cell.textContent : '') && !/not earning/i.test(cell ? cell.textContent : '');
                ch.dot.toggleAttribute('data-off', !earning);
                const t = `Tickets · ${earning ? 'earning' : 'not earning'} · click: ${ch.r.hint}`;
                if (ch.c.title !== t && !ch.c.matches(':hover')) ch.c.title = t;   // under the mouse the tooltip holds it
            }
        }
        const gd = window.__dcfGems;
        glBuilt.gems.hidden = !gd;
        if (gd) {
            for (const g of GEMS) {
                const txt = number(gd.values[g.key]);
                const b = glBuilt.gemNums.get(g.key);
                if (b.textContent !== txt) b.textContent = txt;
            }
            const gt = gemTitle(gd);
            if (glBuilt.gems.title !== gt && !glBuilt.gems.matches(':hover')) glBuilt.gems.title = gt;
        }
        const t = (glQ('[data-role="session-cell"]')?.textContent || '').replace(/\s+/g, ' ');
        const set = (glQ('[data-role="current-tileset-name"]')?.textContent || '').trim() || (/Current:\s*(.+?)\s+Season/.exec(t) || [])[1] || '';
        const next = (/Next:\s*(.+?\))/.exec(t) || [])[1] || '';
        const evHtml = set ? `<b>${set.replace(/</g, '&lt;')}</b>${next ? ' · Next ' + next.replace(/</g, '&lt;').replace('(', ' (') + planNextMarkHtml() : ''}` : '';
        if (glBuilt.ev.innerHTML !== evHtml) glBuilt.ev.innerHTML = evHtml;
        const badge = glQ('.mcfo-fps');
        glBuilt.fps.textContent = badge && !badge.hidden ? badge.textContent.trim() : '';
        for (const s of GL_SLOTS) {
            const b = glBuilt.buttons.get(s.id), tgt = s.target();
            const off = !tgt || tgt.disabled || tgt.getAttribute('aria-disabled') === 'true' || (tgt.style && Number(tgt.style.opacity) < 0.6 && tgt.style.opacity !== '');
            b.toggleAttribute('data-off', off);
            if (s.auto) {
                // Hidden when the autobid button is switched off in the settings; otherwise its tone and amount.
                b.hidden = !tgt;
                const tone = tgt ? tgt.getAttribute('data-mcfo-tone') || 'off' : 'off';
                if (b.dataset.tone !== tone) b.dataset.tone = tone;
                const n = b.querySelector('.dcf-gl-bar__n'), label = tgt && tone !== 'off' ? (tgt.textContent.match(/×\s*\d+/) || ['On'])[0] : 'Autobid';
                if (n && n.textContent !== label) n.textContent = label;
                if (tgt && b.title !== tgt.title + ' (B)') b.title = tgt.title + ' (B)';
                b.removeAttribute('data-off');
                continue;
            }
            if (s.drink) {
                const svg = tgt && glQ('svg', tgt);
                const want = svg ? svg.outerHTML : s.name[0];
                if (b.dataset.pic !== want) { b.dataset.pic = want; b.firstElementChild.innerHTML = want; }
            }
        }
        for (const [pageKey, b] of glBuilt.pages) {
            const w = PAGES[pageKey] && windows.get(PAGES[pageKey].path);
            b.toggleAttribute('data-on', !!(w && w.el && !w.min && w.el.isConnected));
        }
        glBadges();
        for (const el of document.querySelectorAll('.mcfo-win[data-dcf-side]')) {
            if (!el.querySelector(':scope > .dcf-gl-grip')) glGrip(el);
            // The pages inside know they are a side panel (compact shop head, shop-dailies.js).
            for (const f of el.querySelectorAll('iframe')) {
                try { const r = f.contentDocument && f.contentDocument.documentElement; if (r && !r.hasAttribute('data-dcf-gl-panel')) r.setAttribute('data-dcf-gl-panel', ''); } catch (e) {}
            }
        }
        const toll = !!glQ('[data-role="bid-area"][data-king-toll-mode="true"]');
        document.documentElement.toggleAttribute('data-dcf-gl-toll', toll);
        const barH = glBuilt.bar.offsetHeight + 'px';
        if (document.documentElement.style.getPropertyValue('--gl-bar-h') !== barH) document.documentElement.style.setProperty('--gl-bar-h', barH);
        glAttackStatus();
        // A theme plaque centred on the King tile goes to the left lane's left edge instead (see the CSS).
        const plaque = glQ('[data-role="top-status-region"] > .mcfo-lb-plaque');
        const lane = glQ('[data-role="lane-panel"]'), kp = glQ('[data-role="king-pane"]');
        if (plaque && lane && kp) {
            const l = lane.getBoundingClientRect(), k = kp.getBoundingClientRect();
            // Left-aligned at the lane's left edge: centred, the resource bar covered it at 1920 px (Luce).
            const dx = Math.round((l.left + 16 + plaque.offsetWidth / 2) - (k.left + k.width / 2)) + 'px';
            if (document.documentElement.style.getPropertyValue('--gl-plaque-dx') !== dx) document.documentElement.style.setProperty('--gl-plaque-dx', dx);
        }
        glChatParts();
        // The hotbar sits in the middle, unless the chat reaches into it: then it moves to the other
        // side, as far as needed. As King the toll field moves along with it (--gl-toll-dx).
        const chat = glQ('[data-role="desktop-chat-pane"]'), bar = glBuilt.bar;
        const cr = chat && chat.getBoundingClientRect();
        const bottomFree = !cr || !cr.width || cr.bottom < innerHeight - bar.offsetHeight - 20;
        const chatLeft = cr && cr.left + cr.width / 2 < innerWidth / 2;
        let left = '', tollDx = '';
        if (!bottomFree && !toll) {
            const w = bar.offsetWidth, mid = innerWidth / 2;
            if (chatLeft && cr.right + 14 > mid - w / 2) left = Math.min(cr.right + 14 + w / 2, innerWidth - w / 2 - 8) + 'px';
            if (!chatLeft && cr.left - 14 < mid + w / 2) left = Math.max(cr.left - 14 - w / 2, w / 2 + 8) + 'px';
        } else if (!bottomFree && toll) {
            // Both blocks together, measured without the current shift.
            const area = glQ('[data-role="bid-area"]');
            const dx0 = parseFloat(document.documentElement.style.getPropertyValue('--gl-toll-dx')) || 0;
            const a = area && area.getBoundingClientRect(), b = bar.getBoundingClientRect();
            if (a && a.width) {
                const l = Math.min(a.left, b.left) - dx0, r = Math.max(a.right, b.right) - dx0;
                let dx = 0;
                if (chatLeft && cr.right + 14 > l) dx = Math.min(cr.right + 14 - l, innerWidth - 8 - r);
                if (!chatLeft && cr.left - 14 < r) dx = Math.max(cr.left - 14 - r, 8 - l);
                if (dx) tollDx = Math.round(dx) + 'px';
            }
        }
        if (bar.style.left !== left) bar.style.left = left;
        if (document.documentElement.style.getPropertyValue('--gl-toll-dx') !== tollDx) document.documentElement.style.setProperty('--gl-toll-dx', tollDx);
    }

    // What the hidden header and footer showed as dots (pages/shop-dailies.js), on the hotbar and the
    // page buttons: rewards to claim on Dailies, a quest offer on Shop, quest dots on Rebellion,
    // Royal Celebrations and the drinks. Season, episode and builds go into the tileset's tooltip.
    function glBadges() {
        const page = (k, attr, value, title) => {
            const b = glBuilt.pages.get(k);
            if (!b) return;
            if ((b.getAttribute(attr) || '') !== value) { if (value) b.setAttribute(attr, value); else b.removeAttribute(attr); }
            if (b.title !== title) b.title = title;
        };
        const n = dailyWaiting();
        page('dailies-nav', 'data-dcf-count', n ? String(n) : '',
             n ? `${n} daily reward${n === 1 ? '' : 's'} to claim — click claims all (J opens the dailies)` : 'Dailies (J)');
        const hits = settings.shopQuestAlarm && !signedOut() ? shopHits() : [];
        page('shop-nav', 'data-dcf-dot', hits.length ? '1' : '',
             hits.length ? 'Shop (O) — in the shop now for your quest: ' + hits.map(h => h.o.displayName).join(', ') : 'Shop (O)');
        const root = document.documentElement;
        for (const s of GL_SLOTS) {
            const b = glBuilt.buttons.get(s.id);
            if (!b) continue;
            let quest = false, src = null;
            if (s.id === 'rebel') { quest = root.hasAttribute('data-mcfo-qreb'); src = glQ('.mcfo-rebellion'); }
            else if (s.id === 'celeb') { quest = root.hasAttribute('data-mcfo-qcel'); src = glQ('.mcfo-rebellion'); }
            else if (s.drink) { src = s.target(); quest = !!src && questMarkFor('bev', src.getAttribute('data-mcfo-drink')).length > 0; }
            else continue;
            if (b.hasAttribute('data-dcf-quest') !== quest) b.toggleAttribute('data-dcf-quest', quest);
            const qline = quest && src ? ((src.getAttribute('data-mcfo-qfull') || '').split('\n').filter(l => l.startsWith('Quest:')).pop() || '') : '';
            const title = `${s.name} (${s.key})` + (qline ? '\n' + qline : '');
            if (b.title !== title && !b.matches(':hover')) b.title = title;
        }
        const meta = (glQ('.mcfo-footermeta')?.textContent || '').replace(/\s+/g, ' ').replace(/^\s*·\s*/, '').trim();
        const evTitle = 'Upcoming tilesets' + (meta ? '\n' + meta : '');
        if (glBuilt.ev.title !== evTitle) glBuilt.ev.title = evTitle;
    }

    // Panel width: dragged at the inner edge, kept per side (localStorage of this tab's account).
    const glWidthKey = side => 'dcf_gl_w_' + side;
    function glWidths() {
        for (const side of ['left', 'right']) {
            let v = 0;
            try { v = Number(localStorage.getItem(glWidthKey(side))) || 0; } catch (e) {}
            if (v) document.documentElement.style.setProperty('--gl-w-' + side, Math.min(v, Math.round(innerWidth * 0.8)) + 'px');
        }
    }
    function glGrip(el) {
        const g = document.createElement('div');
        g.className = 'dcf-gl-grip';
        g.title = 'Drag to resize';
        g.addEventListener('pointerdown', e => {
            if (e.button !== 0) return;
            e.preventDefault(); e.stopPropagation();
            g.setPointerCapture(e.pointerId);
            g.setAttribute('data-drag', '');
            const side = el.dataset.dcfSide;
            const move = ev => {
                const r = el.getBoundingClientRect();
                const w = Math.round(Math.max(380, Math.min(innerWidth * 0.8, side === 'left' ? ev.clientX - r.left : r.right - ev.clientX)));
                document.documentElement.style.setProperty('--gl-w-' + side, w + 'px');
            };
            const up = () => {
                g.removeEventListener('pointermove', move);
                g.removeAttribute('data-drag');
                const w = parseInt(document.documentElement.style.getPropertyValue('--gl-w-' + side), 10);
                try { if (w) localStorage.setItem(glWidthKey(side), String(w)); } catch (e) {}
            };
            g.addEventListener('pointermove', move);
            g.addEventListener('pointerup', up, { once: true });
            g.addEventListener('pointercancel', up, { once: true });
        });
        el.append(g);
    }

    // The app's attack-when-free button says what it is doing (WAITING: IN TILE, ATTACKING … — king/
    // attack-when-free.js); its tray is hidden here, so the words go to the bottom of the King tile.
    function glAttackStatus() {
        const copy = glQ('[data-role="king-action-tray"] .mcfo-attack');
        const state = copy ? copy.getAttribute('data-mcfo-state') || '' : '';
        const a = glBuilt.atk, btn = glBuilt.buttons.get('attack');
        btn.toggleAttribute('data-busy', !!state);
        const king = glQ('[data-role="king-pane"]');
        if (!state || !king) { a.hidden = true; return; }
        const text = (copy.textContent || '').trim();
        const span = a.querySelector('span');
        if (span.textContent !== text) span.textContent = text;
        if (a.dataset.state !== state) a.dataset.state = state;
        const r = king.getBoundingClientRect();
        a.style.left = Math.round(r.left + r.width / 2) + 'px';
        a.style.bottom = Math.round(innerHeight - r.bottom + 18) + 'px';
        a.hidden = false;
    }

    // 4 chat: where it sits (button in its header) and the edges to size it. The game never rebuilds
    // the pane or its header, but they appear only once the board is up — hence from the tick.
    const GL_PLACE_ICON = {
        left: '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="5.5" y="11" width="6" height="6.5" rx="1" fill="currentColor" stroke="none"/>',
        right: '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="12.5" y="11" width="6" height="6.5" rx="1" fill="currentColor" stroke="none"/>',
        docked: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/><rect x="15.5" y="6" width="3.5" height="12" fill="currentColor" stroke="none"/>',
    };
    const GL_PLACE_NAME = { left: 'floating on the left', right: 'floating on the right', docked: 'docked on the right' };
    // Lines that arrive while the chat is minimised: counted on its arrow (0.12.2). A batch of more than 20 at once
    // is the game rebuilding its list (room change, reconnect), not new messages.
    function glUnreadWatch(pane) {
        const list = pane.querySelector('[data-role="chat-messages"]'), max = pane.querySelector('.dcf-gl-chatmax');
        if (!list || !max) return;
        const min = document.documentElement.hasAttribute('data-dcf-gl-chatmin');
        if (!min && max.hasAttribute('data-unread')) { max.removeAttribute('data-unread'); max.__dcfUnread = 0; max.title = 'Show the whole chat again'; }
        if (list.__dcfUnreadObs) return;
        list.__dcfUnreadObs = true;
        new MutationObserver(recs => {
            if (!document.documentElement.hasAttribute('data-dcf-gl-chatmin')) return;
            let n = 0;
            for (const r of recs) for (const node of r.addedNodes) if (node.nodeType === 1 && node.matches('.mcf-chat__message')) n++;
            if (!n || n > 20) return;
            const b = pane.querySelector('.dcf-gl-chatmax');
            if (!b) return;
            b.__dcfUnread = (b.__dcfUnread || 0) + n;
            b.setAttribute('data-unread', b.__dcfUnread > 99 ? '99+' : String(b.__dcfUnread));
            b.title = `${b.__dcfUnread} new message${b.__dcfUnread === 1 ? '' : 's'} — show the whole chat`;
        }).observe(list, { childList: true });
    }
    function glChatParts() {
        const pane = glQ('[data-role="desktop-chat-pane"]');
        if (!pane) return;
        if (!pane.querySelector(':scope > .dcf-gl-cgrip')) for (const e of ['n', 'x', 'c']) pane.appendChild(glChatGrip(pane, e));
        const header = pane.querySelector('.mcf-chat__header');
        if (!header) return;
        let btn = header.querySelector('.dcf-gl-chatplace');
        if (!btn) {
            btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'dcf-gl-chatplace';
            btn.addEventListener('click', e => {
                e.preventDefault(); e.stopPropagation();
                const a = glApi();
                if (a) a.set('ui.chatPlace', (GL_CHAT_PLACES.indexOf(glChatPlace()) + 1) % GL_CHAT_PLACES.length);
            });
            const collapse = header.querySelector('[data-role="chat-collapse"]');
            header.insertBefore(btn, collapse && collapse.parentNode === header ? collapse : null);
        }
        // Minimise: only the input line stays (0.11.3). Floating only — docked, the game's own folding remains.
        const toggleMin = e => { e.preventDefault(); e.stopPropagation(); const a = glApi(); if (a) a.set('ui.chatMin', glCfg['ui.chatMin'] !== true); };
        if (!header.querySelector('.dcf-gl-chatmin')) {
            const min = document.createElement('button');
            min.type = 'button';
            min.className = 'dcf-gl-chatmin';
            min.title = 'Minimise the chat to its input line';
            min.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 17h12"/></svg>';
            min.addEventListener('click', toggleMin);
            header.insertBefore(min, btn);
        }
        const form = pane.querySelector('[data-role="chat-form"]');
        if (form && !form.querySelector('.dcf-gl-chatmax')) {
            const max = document.createElement('button');
            max.type = 'button';
            max.className = 'dcf-gl-chatmax';
            max.title = 'Show the whole chat again';
            max.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>';
            max.addEventListener('click', toggleMin);
            form.prepend(max);
        }
        glUnreadWatch(pane);
        const place = glChatPlace();
        if (btn.dataset.place !== place) {
            btn.dataset.place = place;
            const next = GL_CHAT_PLACES[(GL_CHAT_PLACES.indexOf(place) + 1) % GL_CHAT_PLACES.length];
            btn.title = `Chat ${GL_PLACE_NAME[place]} — click: ${GL_PLACE_NAME[next]}`;
            btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">${GL_PLACE_ICON[place]}</svg>`;
        }
    }
    // n = top edge (height), x = inner side (width), c = inner top corner (both). Shown live through
    // --gl-chat-w/h, stored once on release (app settings: the same size on every account).
    function glChatGrip(pane, edge) {
        const g = document.createElement('div');
        g.className = 'dcf-gl-cgrip';
        g.dataset.e = edge;
        g.title = 'Drag to resize the chat';
        g.addEventListener('pointerdown', e => {
            if (e.button !== 0) return;
            e.preventDefault(); e.stopPropagation();
            g.setPointerCapture(e.pointerId);
            pane.setAttribute('data-dcf-gl-sizing', '');
            const root = document.documentElement, right = glChatPlace() === 'right';
            const move = ev => {
                const r = pane.getBoundingClientRect();
                if (edge !== 'x') root.style.setProperty('--gl-chat-h', Math.round(Math.max(200, Math.min(innerHeight - 68, r.bottom - ev.clientY))) + 'px');
                if (edge !== 'n') root.style.setProperty('--gl-chat-w', Math.round(Math.max(300, Math.min(innerWidth - 28, right ? r.right - ev.clientX : ev.clientX - r.left))) + 'px');
            };
            const up = () => {
                g.removeEventListener('pointermove', move);
                pane.removeAttribute('data-dcf-gl-sizing');
                const a = glApi();
                if (!a) return;
                const r = pane.getBoundingClientRect();
                if (edge !== 'x') a.set('ui.chatH', Math.round(r.height));
                if (edge !== 'n') a.set('ui.chatW', Math.round(r.width));
            };
            g.addEventListener('pointermove', move);
            g.addEventListener('pointerup', up, { once: true });
            g.addEventListener('pointercancel', up, { once: true });
        });
        // Double click: back to the standard size.
        g.addEventListener('dblclick', () => {
            const a = glApi();
            if (!a) return;
            if (edge !== 'x') a.set('ui.chatH', 0);
            if (edge !== 'n') a.set('ui.chatW', 480);
        });
        return g;
    }
    // The choices on the root: chat place, chat size, panels or free windows.
    function glPlaceAttrs() {
        const root = document.documentElement;
        try { const a = glApi(); glCfg = (a && a.settings()) || {}; } catch (e) { glCfg = {}; }
        const set = (k, v) => { if (v === null) root.style.removeProperty(k); else if (root.style.getPropertyValue(k) !== v) root.style.setProperty(k, v); };
        if (root.getAttribute('data-dcf-gl-chat') !== glChatPlace()) root.setAttribute('data-dcf-gl-chat', glChatPlace());
        root.toggleAttribute('data-dcf-gl-free', glCfg['ui.sidePanels'] === false);
        root.toggleAttribute('data-dcf-gl-chatmin', glCfg['ui.chatMin'] === true && glChatPlace() !== 'docked');
        set('--gl-chat-w', glCfg['ui.chatW'] ? glCfg['ui.chatW'] + 'px' : null);
        set('--gl-chat-h', glCfg['ui.chatH'] ? glCfg['ui.chatH'] + 'px' : null);
    }

    // 4 chat: quiet after 8 s without a new line.
    function glChatWatch() {
        const pane = glQ('[data-role="desktop-chat-pane"]'), list = glQ('[data-role="chat-messages"]');
        if (!pane || !list || list.__dcfGl) return;
        list.__dcfGl = true;
        const wake = () => {
            pane.removeAttribute('data-dcf-gl-idle');
            clearTimeout(glChatIdle);
            glChatIdle = setTimeout(() => { if (glOn) pane.setAttribute('data-dcf-gl-idle', ''); }, 8000);
        };
        new MutationObserver(wake).observe(list, { childList: true });
        wake();
    }

    // 3 keys: never while typing, with a modifier, or under an open card, menu or window.
    function glKeys(e) {
        if (!glOn || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
        const t = e.target;
        if (t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]')) return;
        // An open hotbar menu does not block: the same key closes it again (showPanel toggles per anchor).
        if (glQ('dcf-esc-menu, .dcf-pn, .dcf-set, .dcf-tour')) return;
        const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
        const pg = GL_PAGES.find(x => x.key === k);
        if (pg) { e.preventDefault(); glTogglePage(pg.page); return; }
        const king = document.documentElement.hasAttribute('data-dcf-gl-toll');
        const s = GL_SLOTS.find(x => x.key === k && !(king ? x.notKing : x.kingOnly));
        if (s) { e.preventDefault(); glFire(s); }
    }

    // During tile participation the game also steers with A and D (keydown and keyup on window, after us, held
    // keys included). In the game layout they stay drinks, the tile is steered with the arrow keys alone.
    function glKeepDrinkKeys(e) {
        if (!glOn || e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1 || !GL_DRINK_KEYS.includes(e.key.toUpperCase())) return;
        if (!document.body.hasAttribute('data-participation-active') && !document.body.hasAttribute('data-king-participation-active')) return;
        const t = e.target;
        if (t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]')) return;
        e.stopPropagation();
    }

    function glApply() {
        const want = glWanted();
        if (want) {
            const before = document.documentElement.getAttribute('data-dcf-gl-chat') + document.documentElement.hasAttribute('data-dcf-gl-free');
            glPlaceAttrs();
            const after = document.documentElement.getAttribute('data-dcf-gl-chat') + document.documentElement.hasAttribute('data-dcf-gl-free');
            // Chat docked or floating: the board gets or loses its column, the game measures again.
            if (want === glOn && before !== after) dispatchEvent(new Event('resize'));
        }
        if (want === glOn) return;
        glOn = want;
        const root = document.documentElement;
        if (want) {
            glStyles();
            const b = glBuild();
            document.body.append(b.res, b.bar, b.atk);
            root.setAttribute('data-dcf-gl', '');
            glWidths();
            glColours();
            glTick();
            glChatWatch();
            glTimer = setInterval(() => { glTick(); glChatWatch(); }, 500);
            // The attack status changes by the second (lava countdown): follow the button directly.
            const tray = glQ('[data-role="king-action-tray"]');
            if (tray && !tray.__dcfGlObs) { tray.__dcfGlObs = true; new MutationObserver(() => { if (glOn && glBuilt) glAttackStatus(); }).observe(tray, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-mcfo-state'] }); }
        } else {
            clearInterval(glTimer);
            clearTimeout(glChatIdle);
            root.removeAttribute('data-dcf-gl');
            root.removeAttribute('data-dcf-gl-toll');
            root.removeAttribute('data-dcf-gl-chat');
            root.removeAttribute('data-dcf-gl-free');
            glQ('[data-role="desktop-chat-pane"]')?.removeAttribute('data-dcf-gl-idle');
            for (const f of document.querySelectorAll('.mcfo-win iframe')) { try { f.contentDocument.documentElement.removeAttribute('data-dcf-gl-panel'); } catch (e) {} }
            if (glBuilt) { glBuilt.res.remove(); glBuilt.bar.remove(); glBuilt.atk.remove(); }
        }
        // The game lays out its board from the room it has: let it measure again.
        dispatchEvent(new Event('resize'));
    }

    function startGameLayout() {
        if (window.top !== window.self) return;
        document.addEventListener('keydown', glKeys);
        document.addEventListener('keydown', glKeepDrinkKeys);
        document.addEventListener('keyup', glKeepDrinkKeys);
        glApply();
        const api = glApi();
        if (api && api.onChange) api.onChange(() => glApply());
        // Only one tab greets: the one in front, once the board is up.
        setTimeout(glMaybeIntro, 2500);
        document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(glMaybeIntro, 1200); });
    }

    // ---- welcome to the new design: a card, a short tour, then the choice ---------------------
    function glMaybeIntro() {
        const api = glApi();
        if (!api || document.hidden || !glOn) return;
        let s;
        try { s = api.settings(); } catch (e) { return; }
        if (s['app.layoutIntro'] === true) return;
        // After an update the patch notes come up first (What's new); the welcome waits until they are
        // closed — on top of them, its tour had nothing to point at (Luce, 17.10. after 0.7.0).
        if (glQ('.dcf-pn, .dcf-set, .dcf-tour, dcf-esc-menu')) { clearTimeout(glMaybeIntro.t); glMaybeIntro.t = setTimeout(glMaybeIntro, 1000); return; }
        if (!api.introClaim || !api.introClaim()) return;
        api.set('app.layoutIntro', true);
        glIntroCard();
    }

    function glIntroCard() {
        pnStyles();
        const root = pnEl('div', 'dcf-pn');
        root.setAttribute('role', 'dialog');
        const card = pnEl('div', 'dcf-pn__card');
        const head = pnEl('header', 'dcf-pn__head');
        head.innerHTML = PN_LOGO;
        const titles = pnEl('div', 'dcf-pn__titles');
        titles.append(pnEl('div', 'dcf-pn__brand', 'DreamingCrownfall'), pnEl('h2', 'dcf-pn__title', 'Welcome to the new design'));
        head.append(titles, pnEl('span', 'dcf-pn__ver', 'v' + SCRIPT_VERSION));
        const body = pnEl('div', 'dcf-pn__body');
        body.append(pnEl('p', 'dcf-pn__intro', 'The board now looks like a game instead of a website: your gold and tickets in a bar at the top, every action in a hotbar with keys at the bottom, the chat floating in the corner and lanes and King as one arena. Take a one-minute tour, then decide whether you keep it.'));
        const foot = pnEl('footer', 'dcf-pn__foot');
        const close = () => { document.removeEventListener('keydown', onKey, true); root.remove(); };
        const classic = pnEl('button', 'dcf-pn__btn', 'Back to classic');
        classic.type = 'button';
        classic.addEventListener('click', () => { close(); const a = glApi(); if (a) a.set('ui.gameLayout', false); });
        const tour = pnEl('button', 'dcf-pn__btn dcf-pn__btn--main', 'Show me around');
        tour.type = 'button';
        tour.addEventListener('click', () => { close(); glTour(); });
        foot.append(classic, pnEl('span', 'dcf-pn__spacer'), tour);
        card.append(head, body, foot);
        root.append(card);
        const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
        document.addEventListener('keydown', onKey, true);
        document.body.append(root);
        tour.focus({ preventScroll: true });
    }

    function glTour() {
        // Nothing may cover the board while the tour points at it.
        try { closePatchNotes(); closeAppSettings(); closeMenus(); } catch (e) {}
        const part = 'New design';
        startTour('', { steps: [
            { part, place: 'below', title: 'Your resources', text: 'Tickets, points, gold and diamonds in one bar. The green dot means you are earning tickets. Click a value for its shop, history or loadouts, the tileset for the next 12 hours — and the buttons on the right open your inventory, profile, achievements, dailies, shop and leaderboards.',
              at: [{ find: () => glBuilt && glBuilt.res }] },
            { part, place: 'above', title: 'The hotbar', text: 'Every action of the footer, now with keys: 1, 5 and 0 bid, M opens the bigger chips, U takes your bids back, R starts a Rebellion. While you are King the toll field comes back here and the hotbar moves aside.',
              at: [{ find: () => glQ('.dcf-gl-bar__grp[data-grp="bids"]') }, { find: () => glBuilt && glBuilt.bar }] },
            { part, place: 'above', title: 'King actions', text: 'Attack when free on F, the drinks on Q W E and A S D — the same buttons that sat under the King tile.',
              at: [{ find: () => glQ('.dcf-gl-bar__grp[data-grp="king"]') }] },
            { part, place: 'right', title: 'The chat', text: 'Floats in the corner and fades while it is quiet. A new line, the mouse or a click brings it back. Drag its top or side edge to make it bigger; the button in its header moves it to the other corner or docks it on the right as before.',
              at: [{ find: () => glQ('[data-role="desktop-chat-pane"]') }] },
            { part, title: 'Menus and keys', text: 'Pages open as panels at the sides — drag their inner edge to make them wider. Keys: I inventory, P profile, Y achievements, J dailies, O shop, L leaderboards; the same key closes them. In an open drink, Rebellion or Celebration menu the number keys pick an option. Esc brings up the game menu, F1 lists every shortcut.' },
            { part, title: 'Keep the new design?', text: 'You can switch any time in Settings › General › Layout.' },
        ], finish: [
            { label: 'Back to classic', run: () => { const a = glApi(); if (a) a.set('ui.gameLayout', false); } },
            { label: 'Keep the new design', main: true, run: () => {} },
        ] });
    }
