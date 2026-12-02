    // The app's Rival Kingdoms page (0.19.0), started in the page itself like the new achievements
    // page. The game's page keeps running underneath (it only reads), its content is hidden and
    // rkOverhaulApp (rival-kingdoms.page.js) draws the overview next to it. One visit with the
    // game's page: ?mlf=classic.
    function rkOverhaulBoot() {
        if (new URLSearchParams(location.search).get('mlf') === 'classic') return;
        withRoot(html => html.setAttribute('data-dcf-rk', '1'));
        document.addEventListener('DOMContentLoaded', () => {
            const old = document.querySelector('.rival-shell > main, main.mcfPageContent');
            if (!old || document.getElementById('dcf-rk-root')) return;
            const main = document.createElement('main');
            main.id = 'dcf-rk-root';
            old.after(main);
            const st = document.createElement('style');
            st.id = 'dcf-rk-css';
            st.textContent = RK_CSS;
            (document.head || document.documentElement).appendChild(st);
            const sc = document.createElement('script');
            sc.textContent = '(' + rkOverhaulApp.toString() + ')();';
            (document.head || document.documentElement).appendChild(sc);
        }, { once: true });
    }
    const RK_CSS = `
        html[data-dcf-rk] body { height: 100vh; margin: 0; display: flex; flex-direction: column; overflow: hidden; }
        html[data-dcf-rk] .rival-shell { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; max-width: none; width: 100%; margin: 0; padding: 0; }
        html[data-dcf-rk] .rival-shell > * { flex: none; }
        html[data-dcf-rk] .rival-shell > main:not(#dcf-rk-root) { display: none !important; }
        html[data-dcf-rk] #dcf-rk-root { flex: 1 1 auto; min-height: 0; overflow: auto; container-type: inline-size; }
        .rk { --rk-ink: #f3eefb; --rk-mute: #a99fbf; --rk-gold: #f5c451; --rk-line: rgba(196, 170, 255, .16);
            --rk-card: linear-gradient(170deg, rgba(44, 30, 72, .82), rgba(22, 15, 36, .9));
            color: var(--rk-ink); font: 13px/1.45 system-ui, sans-serif; padding: 14px 16px 22px; display: grid; gap: 12px; box-sizing: border-box; min-height: 100%; align-content: start;
            background: radial-gradient(120% 60% at 50% -10%, rgba(120, 80, 200, .22), transparent 70%), #160f24; }
        .rk *, .rk *::before, .rk *::after { box-sizing: border-box; }
        .rk h1 { margin: 0; font-size: 22px; letter-spacing: .06em; text-transform: uppercase; color: var(--rk-gold); text-shadow: 0 2px 12px rgba(245, 196, 81, .25); }
        .rk h2 { margin: 0 0 10px; font-size: 11.5px; letter-spacing: .09em; text-transform: uppercase; color: var(--rk-mute); font-weight: 800; display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; }
        .rk h2 small { text-transform: none; letter-spacing: 0; font-weight: 500; font-size: 11.5px; }
        .rk-mute { color: var(--rk-mute); }
        .rk-wait { padding: 40px; text-align: center; }
        .rk-err { margin: 0; padding: 8px 12px; border-radius: 8px; background: rgba(240, 90, 110, .14); border: 1px solid rgba(240, 90, 110, .4); color: #ffc2cb; }
        .rk-card { background: var(--rk-card); border: 1px solid var(--rk-line); border-radius: 14px; padding: 14px 16px; min-width: 0; box-shadow: 0 6px 24px rgba(0, 0, 0, .25); }
        .rk-btn { all: unset; cursor: pointer; padding: 5px 11px; border-radius: 8px; font-weight: 700; font-size: 12px; color: var(--rk-ink);
            background: rgba(255, 255, 255, .06); border: 1px solid var(--rk-line); }
        .rk-btn:hover { border-color: rgba(245, 196, 81, .6); color: var(--rk-gold); }
        .rk-crest { display: inline-grid; place-items: center; width: 1.5em; height: 1.5em; margin-right: .35em; border-radius: 50%; font-size: .95em; line-height: 1;
            color: #160f24; background: var(--k); box-shadow: 0 0 10px color-mix(in srgb, var(--k) 55%, transparent); vertical-align: -.2em; }
        .rk-kname { color: var(--k); font-weight: 700; white-space: nowrap; }
        .rk-hero { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
        .rk-hero p { margin: 2px 0 0; color: var(--rk-mute); }
        .rk-hero__r { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .rk-hero__r small { color: var(--rk-mute); font-size: 11px; }
        .rk-state { padding: 4px 11px; border-radius: 999px; font-weight: 800; font-size: 12px; background: rgba(255, 255, 255, .07); border: 1px solid var(--rk-line); display: inline-flex; align-items: center; gap: 7px; }
        .rk-state--live { color: #8ff0b0; border-color: rgba(120, 230, 160, .45); background: rgba(80, 200, 120, .12); }
        .rk-state--live i { width: 8px; height: 8px; border-radius: 50%; background: #6fe39a; box-shadow: 0 0 8px #6fe39a; animation: rk-pulse 1.6s ease-in-out infinite; }
        @keyframes rk-pulse { 50% { opacity: .35; } }
        /* duel */
        .rk-duel { display: grid; grid-template-columns: 1fr auto 1fr; gap: 6px 14px; align-items: center; }
        .rk-duel__side { display: grid; gap: 4px; }
        .rk-duel__side.is-r { text-align: right; justify-items: end; }
        .rk-duel__name { font-size: 15px; font-weight: 800; color: var(--k); display: flex; align-items: center; gap: 2px; }
        .rk-duel__name em { font-style: normal; font-size: 10.5px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; margin: 0 8px; padding: 1px 7px; border-radius: 999px;
            color: #160f24; background: var(--rk-gold); }
        .rk-duel__side.is-mine .rk-duel__name::after { content: 'your accounts'; font-size: 10.5px; font-weight: 700; color: var(--rk-mute); margin: 0 8px; }
        .rk-duel__side.is-r .rk-duel__name { flex-direction: row-reverse; }
        .rk-duel__side.is-r .rk-crest { margin: 0 0 0 .35em; }
        .rk-duel__score { font: 800 44px/1 system-ui, sans-serif; color: var(--k); text-shadow: 0 2px 18px color-mix(in srgb, var(--k) 40%, transparent); font-variant-numeric: tabular-nums; }
        .rk-parts { list-style: none; margin: 4px 0 0; padding: 0; display: flex; gap: 6px; flex-wrap: wrap; }
        .rk-duel__side.is-r .rk-parts { justify-content: flex-end; }
        .rk-parts li { padding: 3px 9px; border-radius: 8px; background: rgba(0, 0, 0, .25); border: 1px solid color-mix(in srgb, var(--k) 25%, transparent); font-size: 11.5px; }
        .rk-parts li span { color: var(--rk-mute); margin-right: 5px; }
        .rk-duel__mid { display: grid; justify-items: center; }
        .rk-duel__mid span { font: 800 20px/1 system-ui, sans-serif; color: var(--rk-gold); }
        .rk-duel__mid small { color: var(--rk-mute); font-size: 10.5px; text-transform: uppercase; letter-spacing: .08em; }
        .rk-duel__bar { grid-column: 1 / -1; display: flex; height: 12px; border-radius: 999px; overflow: hidden; background: rgba(0, 0, 0, .4); margin-top: 6px; }
        .rk-duel__bar i { display: block; height: 100%; background: linear-gradient(90deg, color-mix(in srgb, var(--k) 70%, #000), var(--k)); }
        .rk-duel__bar i + i { flex: 1; background: linear-gradient(90deg, var(--k), color-mix(in srgb, var(--k) 70%, #000)); }
        .rk-king { grid-column: 1 / -1; margin: 4px 0 0; text-align: center; color: var(--rk-mute); }
        .rk-king b { color: var(--rk-ink); }
        .rk-multi { display: grid; gap: 8px; }
        .rk-multi__row { display: grid; grid-template-columns: 34px minmax(120px, auto) 1fr 60px; gap: 4px 10px; align-items: center; }
        .rk-multi__row.is-mine { outline: 1px solid color-mix(in srgb, var(--k) 50%, transparent); border-radius: 8px; }
        .rk-multi__row small { grid-column: 2 / -1; color: var(--rk-mute); font-size: 11px; }
        .rk-multi__bar { height: 10px; border-radius: 999px; background: rgba(0, 0, 0, .4); overflow: hidden; }
        .rk-multi__bar i { display: block; height: 100%; background: var(--k); }
        .rk-multi__row > b { text-align: right; font-size: 16px; color: var(--k); }
        .rk-rank { color: var(--rk-mute); font-weight: 800; }
        /* grid */
        .rk-grid { display: grid; gap: 12px; grid-template-columns: minmax(0, 1fr); }
        @container (min-width: 900px) {
            .rk-grid { grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); }
            .rk-span { grid-column: 1 / -1; }
        }
        /* your accounts */
        .rk-accs { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
        .rk-acc { display: grid; grid-template-columns: 34px minmax(130px, 1.2fr) 56px 64px 64px minmax(200px, 1.6fr) minmax(120px, 1.4fr); gap: 4px 12px; align-items: center;
            padding: 8px 12px; border-radius: 10px; background: rgba(0, 0, 0, .22); border: 1px solid color-mix(in srgb, var(--k) 35%, transparent);
            border-left: 3px solid var(--k); }
        .rk-ava { width: 34px; height: 34px; border-radius: 50%; object-fit: cover; background: rgba(255, 255, 255, .08); display: block; }
        .rk-acc__who { display: grid; min-width: 0; }
        .rk-acc__who b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .rk-acc__who > span { font-size: 11.5px; }
        .rk-acc__n { display: grid; }
        .rk-acc__n small, .rk-pool span { font-size: 10px; letter-spacing: .07em; text-transform: uppercase; color: var(--rk-mute); font-weight: 700; }
        .rk-acc__n b { font-size: 15px; font-variant-numeric: tabular-nums; }
        .rk-acc__parts { display: flex; gap: 10px; flex-wrap: wrap; color: var(--rk-mute); font-size: 11.5px; }
        .rk-acc__parts b { color: var(--rk-ink); }
        .rk-acc__prize { display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
        .rk-acc__note { grid-column: 2 / -1; margin: 0; font-size: 11.5px; color: var(--rk-gold); }
        @container (max-width: 760px) {
            .rk-acc { grid-template-columns: 34px minmax(0, 1fr) 50px 56px 56px; }
            .rk-acc__parts, .rk-acc__prize { grid-column: 2 / -1; justify-content: flex-start; }
        }
        .rk-cur { display: inline-flex; align-items: center; gap: 3px; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .rk-cur img { width: 15px; height: 15px; }
        /* rankings */
        .rk-ranks { display: grid; gap: 12px; grid-template-columns: repeat(var(--n, 2), minmax(0, 1fr)); }
        @container (max-width: 640px) { .rk-ranks { grid-template-columns: minmax(0, 1fr); } }
        .rk-rank-col { min-width: 0; border-radius: 10px; border: 1px solid color-mix(in srgb, var(--k) 30%, transparent); background: rgba(0, 0, 0, .18); overflow: hidden; }
        .rk-rank-head { padding: 9px 12px 4px; font-size: 14px; display: flex; align-items: center; gap: 8px; }
        .rk-rank-head em { font-style: normal; font-size: 10.5px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; padding: 1px 7px; border-radius: 999px; color: #160f24; background: var(--rk-gold); }
        .rk-pool { padding: 0 12px 8px; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; border-bottom: 1px solid color-mix(in srgb, var(--k) 25%, transparent); }
        .rk-pool small { color: var(--rk-mute); font-size: 11px; margin-left: auto; }
        .rk-tablewrap { max-height: 430px; overflow: auto; }
        .rk table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
        .rk thead th { position: sticky; top: 0; background: #1d1430; text-align: right; font-size: 10px; letter-spacing: .07em; text-transform: uppercase; color: var(--rk-mute); padding: 6px 8px; font-weight: 800; }
        .rk thead th:nth-child(2) { text-align: left; }
        .rk tbody td { padding: 4px 8px; text-align: right; border-top: 1px solid rgba(255, 255, 255, .04); white-space: nowrap; }
        .rk tbody tr:hover td { background: rgba(255, 255, 255, .04); }
        .rk td.rk-r { color: var(--rk-mute); width: 30px; }
        .rk td.rk-nm { text-align: left; max-width: 150px; overflow: hidden; text-overflow: ellipsis; }
        .rk td.rk-net { font-weight: 800; color: var(--k); }
        .rk td.rk-pz { display: flex; gap: 7px; justify-content: flex-end; }
        .rk tr.is-own td { background: color-mix(in srgb, var(--k) 16%, transparent); }
        .rk tr.is-own td.rk-nm { font-weight: 800; }
        .rk tr.is-own td.rk-nm::before { content: '\\2605 '; color: var(--rk-gold); }
        /* captures */
        .rk-caps { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; max-height: 520px; overflow: auto; }
        .rk-caps li { display: grid; grid-template-columns: 92px 1fr auto; gap: 10px; align-items: center; padding: 6px 9px; border-radius: 8px; background: rgba(0, 0, 0, .2); }
        .rk-caps time { color: var(--rk-mute); font-size: 11.5px; }
        .rk-cap { min-width: 0; }
        .rk-cap i { font-style: normal; color: var(--rk-mute); }
        .rk-cap em { font-style: normal; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .06em; padding: 0 6px; border-radius: 999px; background: rgba(240, 90, 110, .2); color: #ffb3bf; }
        .rk-cap .rk-crest { width: 1.35em; height: 1.35em; font-size: .85em; }
        .rk-cap small { display: block; color: var(--rk-mute); font-size: 11px; }
        .rk-pts { font: 800 15px/1 system-ui, sans-serif; padding: 5px 9px; border-radius: 8px; color: var(--k); background: color-mix(in srgb, var(--k) 14%, transparent); min-width: 44px; text-align: center; }
        .rk-pts.is-neg { color: #ff9aa8; background: rgba(240, 90, 110, .16); }
        .rk-more { margin-top: 8px; }
        /* rules */
        .rk-rules p { margin: 0 0 10px; color: #d9d0ea; }
        .rk-pointtab { margin: 0 0 10px; }
        .rk-pointtab td { text-align: left !important; white-space: normal !important; padding: 6px 8px !important; vertical-align: top; }
        .rk-pointtab td:first-child { font-weight: 800; color: var(--rk-gold); width: 34%; }
        .rk-pointtab b { color: var(--rk-ink); }
        /* history */
        .rk-weeks { display: flex; gap: 8px; flex-wrap: wrap; }
        .rk-week { all: unset; cursor: pointer; display: flex; gap: 10px; align-items: center; padding: 7px 12px; border-radius: 10px; background: rgba(0, 0, 0, .22); border: 1px solid var(--rk-line); }
        .rk-week:hover, .rk-week.is-on { border-color: rgba(245, 196, 81, .6); }
        .rk-week span { color: var(--rk-mute); font-size: 12px; }
        .rk-records { list-style: none; margin: 10px 0 0; padding: 0; display: flex; gap: 16px; flex-wrap: wrap; font-size: 12px; }
        .rk-records li span { color: var(--rk-mute); }
    `;
