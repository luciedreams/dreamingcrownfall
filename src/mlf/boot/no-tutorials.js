    // =========================================================================================
    // 0d. NO TUTORIALS  (game v1.0.5b)
    // =========================================================================================
    // The game's tutorials (Starter guide, Tile tips during Reveal, the first-attack hint on the
    // Crown) all follow one switch in the browser: localStorage 'mcf.tutorialPrompts.v1' = on | off |
    // auto (tutorialPreferences.js, default auto). app.js reads it once at boot, so it is set to off
    // here, at document-start, on every load. The switch itself (Profile › Gameplay settings ›
    // Tutorials) and the panels are hidden as well, so nothing can turn them back on.
    (function noTutorials() {
        try { localStorage.setItem('mcf.tutorialPrompts.v1', 'off'); } catch (e) {}
        const CSS = '.starterTutorial, .tileParticipationGuide { display: none !important; }'
            + ' .profile-setting-row:has([data-profile-tutorials]) { display: none !important; }'
            + ' .mcf-king-attack-placeholder[data-king-attack-guide]::after { content: none !important; }';
        const start = () => {
            const st = document.createElement('style');
            st.textContent = CSS;
            (document.head || document.documentElement).appendChild(st);
        };
        if (document.documentElement) start();
        else new MutationObserver((_, o) => { if (document.documentElement) { o.disconnect(); start(); } }).observe(document, { childList: true });
    })();

