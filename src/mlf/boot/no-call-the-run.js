    // =========================================================================================
    // 0c. NO CALL THE RUN  (game v1.0.5b)
    // =========================================================================================
    // Call the Run is a wager: stake Tickets, Gold, Diamonds or gems on a question about the run,
    // double or lose it. It comes switched on for everyone after 10 tiles. This app does not take
    // part in it at all:
    //   - every request the game makes for it (POST /api/gameplay/call-the-run) gets an answer of
    //     "not available": no prompt, no card during Reveal, no switch in the arena menu, no box in
    //     the profile. No wager can be placed from here.
    //   - once per account and page, the real status is read, and an account that still has it on
    //     is switched off on the server, so it stays off in a plain browser too.
    //   - its leaderboard categories and every piece of its interface are hidden.
    // Runs in every frame (the profile sits in an overlay frame), at document-start, before the
    // game's modules load.
    (function noCallTheRun() {
        const pw = (typeof unsafeWindow !== 'undefined' && unsafeWindow) || window;
        const nativeFetch = pw.fetch;
        if (typeof nativeFetch !== 'function') return;
        const PATH = '/api/gameplay/call-the-run';
        const switchedOff = new Set();   // playerIds already handled on this page
        const json = (data, status) => new pw.Response(JSON.stringify(data),
            { status: status || 200, headers: { 'Content-Type': 'application/json' } });
        const unavailable = extra => Object.assign({}, extra || {}, {
            eligible: false, enabled: false, screened: true, offersConfigured: false,
            pot: 0, potKey: null, pending: null, result: null, heldReturn: 0, securedDiamonds: 0,
        });
        const turnOff = (playerId, status) => {
            if (!playerId || switchedOff.has(playerId)) return;
            if (!status || status.eligible !== true || status.enabled !== true) return;
            switchedOff.add(playerId);
            nativeFetch.call(pw, PATH, { method: 'POST', cache: 'no-store', credentials: 'same-origin',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ playerId, action: 'preference', enabled: false }) })
                .then(res => console.log('[DreamingCrownfall] Call the Run switched off for this account' + (res.ok ? '' : ' (failed, HTTP ' + res.status + ')')))
                .catch(() => { switchedOff.delete(playerId); });
        };
        pw.fetch = function (input, init) {
            let url;
            try { url = new URL(typeof input === 'string' ? input : String((input && input.url) || ''), pw.location.href); }
            catch (e) { return nativeFetch.apply(this, arguments); }
            if (url.origin !== pw.location.origin || url.pathname !== PATH) return nativeFetch.apply(this, arguments);
            let req = null;
            try { req = JSON.parse(init && typeof init.body === 'string' ? init.body : 'null'); } catch (e) {}
            const action = req && req.action;
            const playerId = req && req.playerId;
            // Reading the status: ask the server, switch the account off if needed, tell the game "not available".
            if ((action === 'state' || action === 'enroll') && playerId && !switchedOff.has(playerId)) {
                return nativeFetch.apply(this, arguments).then(res => res.clone().json().then(data => {
                    turnOff(playerId, data);
                    return json(unavailable({ playerId }));
                }, () => json(unavailable({ playerId })))).catch(() => json(unavailable({ playerId })));
            }
            // Everything else (offers, picks, bank, the game's own switch, tutorial) never leaves the app.
            if (action === 'state' || action === 'enroll') return Promise.resolve(json(unavailable({ playerId })));
            return Promise.resolve(json(unavailable({ error: 'call_the_run_unavailable', playerId }), 409));
        };

        const CSS = '.callTheRunSetting, .profile-call-the-run, [data-call-run-profile], .callTheRunOverlay, .callTheRunCard,'
            + ' .callTheRunPrompt, .callTheRunAnnouncement, .callTheRunPeek, .callTheRunReceipt, .callTheRunOpening,'
            + ' .callTheRunDisable, .callTheRunCoins, .callTheRunPicker, .callTheRunRisk, [data-call-run-marker]'
            + ' { display: none !important; }';
        // Leaderboard › Category: the "Call the Run" group goes.
        const dropOptions = root => {
            for (const g of root.querySelectorAll('optgroup[label="Call the Run"]')) {
                const sel = g.parentElement;
                const picked = sel && sel.value && g.querySelector('option[value="' + CSS_ESC(sel.value) + '"]');
                g.remove();
                if (picked && sel.options.length) { sel.selectedIndex = 0; sel.dispatchEvent(new pw.Event('change', { bubbles: true })); }
            }
        };
        const CSS_ESC = v => (pw.CSS && pw.CSS.escape ? pw.CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'));
        const start = () => {
            const st = document.createElement('style');
            st.textContent = CSS;
            (document.head || document.documentElement).appendChild(st);
            if (!/^\/leaderboards\/?$/.test(pw.location.pathname)) return;   // only that page has the categories
            dropOptions(document);
            new MutationObserver(muts => {
                for (const m of muts) for (const n of m.addedNodes) {
                    if (n.nodeType !== 1) continue;
                    if (n.matches('optgroup[label="Call the Run"]') || n.querySelector('optgroup[label="Call the Run"]')) dropOptions(document);
                }
            }).observe(document.documentElement, { childList: true, subtree: true });
        };
        if (document.documentElement) start();
        else new MutationObserver((_, o) => { if (document.documentElement) { o.disconnect(); start(); } }).observe(document, { childList: true });
    })();

