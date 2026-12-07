/* LPG SCADA Guide — client-side application (vanilla ES6, offline, localStorage). */
(() => {
  'use strict';

  /* ============================================================
   * 1. Utilities
   * ============================================================ */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const icon = (id, cls = 'icon icon-sm') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;

  /* ============================================================
   * 2. State (localStorage with in-memory fallback)
   * ============================================================ */
  const KEY = 'lpgscada.v1';
  const defaults = () => ({ checks: {}, notes: {}, open: {}, theme: 'system', onboarded: false, installDismissed: false, collapsed: false, last: '', mini: { preset: 0, ma: '12' }, prevTheme: 'system', density: 'standard', pins: [], punch: [], punchSeq: 0, customTags: null });
  let memState = null;
  function loadState() {
    try {
      const raw = localStorage.getItem(KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return Object.assign(defaults(), parsed && typeof parsed === 'object' ? parsed : {});
    } catch (e) { return memState || defaults(); }
  }
  const state = loadState();
  function save() {
    memState = state;
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* storage unavailable: keep in memory */ }
  }

  /* ============================================================
   * 3. Feedback: live region and toasts
   * ============================================================ */
  function announce(msg) {
    const live = $('#live');
    if (!live) return;
    live.textContent = '';
    setTimeout(() => { live.textContent = msg; }, 40);
  }
  function toast(message, opts = {}) {
    const host = $('#toasts');
    if (!host) return null;
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `<span>${esc(message)}</span>`;
    const dismiss = () => { el.classList.add('leaving'); setTimeout(() => el.remove(), 220); };
    if (opts.action) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn'; b.textContent = opts.label || 'OK';
      b.addEventListener('click', () => { opts.action(); dismiss(); });
      el.appendChild(b);
    }
    if (opts.persistent) {
      const x = document.createElement('button');
      x.type = 'button'; x.className = 'btn'; x.setAttribute('aria-label', 'Dismiss'); x.innerHTML = icon('x');
      x.addEventListener('click', dismiss);
      el.appendChild(x);
    }
    host.appendChild(el);
    if (opts.undo) { el.classList.add('toast-undo'); el.style.setProperty('--undo-ms', `${opts.timeout || 5000}ms`); }
    if (!opts.persistent) setTimeout(dismiss, opts.timeout || 3800);
    return el;
  }
  /* 5-second Undo toast for destructive actions */
  function undoToast(message, undoFn) {
    return toast(message, { undo: true, label: 'Undo', timeout: 5000, action: () => { undoFn(); announce('Undone'); } });
  }

  /* ============================================================
   * 4. Theme (Light / Dark / System)
   * ============================================================ */
  const THEME_COLORS = { light: '#e4e8ec', dark: '#14191e', field: '#f8f5ec' };
  const THEME_META = $$('meta[name="theme-color"]').map((m) => ({ el: m, orig: m.getAttribute('content') }));
  const THEME_NEXT = { system: 'light', light: 'dark', dark: 'field', field: 'system' };
  const THEME_NAME = { system: 'System', light: 'Light', dark: 'Dark', field: 'Field' };
  const THEME_ICON = { system: 'auto', light: 'sun', dark: 'moon', field: 'field' };
  function applyTheme(t) {
    const root = document.documentElement;
    const explicit = t === 'light' || t === 'dark' || t === 'field';
    if (explicit) root.setAttribute('data-theme', t); else root.removeAttribute('data-theme');
    THEME_META.forEach((m) => m.el.setAttribute('content', explicit ? THEME_COLORS[t] : m.orig));
    const btn = $('#themeBtn');
    if (btn) {
      btn.setAttribute('aria-label', `Theme: ${THEME_NAME[t]}. Activate to change.`);
      const use = $('#themeIcon use'); if (use) use.setAttribute('href', `#i-${THEME_ICON[t]}`);
    }
    $$('input[name="theme"]').forEach((r) => { r.checked = r.value === t; });
    const ft = $('#fieldToggle');
    if (ft) { ft.setAttribute('aria-pressed', String(t === 'field')); $('#fieldState').textContent = t === 'field' ? 'ON' : 'OFF'; }
  }
  function setTheme(t) { if (t !== 'field' && state.theme !== 'field') state.prevTheme = state.theme; state.theme = t; save(); applyTheme(t); }

  /* ============================================================
   * 5. Navigation, routing, drawer
   * ============================================================ */
  const VIEWS = ['home', 'scope', 'architecture', 'io', 'logic', 'hmi', 'alarms', 'historian', 'testing', 'checklists', 'tags', 'ce', 'punch', 'tools'];
  function parseHash() {
    const m = location.hash.match(/^#\/?([^/]*)\/?(.*)$/);
    let view = m ? m[1] : '';
    let anchor = '';
    try { anchor = m ? decodeURIComponent(m[2] || '') : ''; } catch (e) { anchor = ''; }
    if (!VIEWS.includes(view)) view = 'home';
    return { view, anchor };
  }
  function flash(el) {
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 2400);
  }
  function jumpTo(view, anchor) {
    if (!anchor) return;
    if (view === 'tags') { focusTag(anchor); return; }
    if (view === 'checklists') {
      const li = document.getElementById(anchor);
      if (li) { const d = li.closest('details'); if (d) { d.open = true; } showAllTasksIfHidden(li); li.scrollIntoView({ block: 'center' }); flash(li); }
      return;
    }
    const el = document.getElementById(anchor);
    if (el) { el.scrollIntoView({ block: 'start' }); flash(el); }
  }
  let firstRoute = true;
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canTransition = () => typeof document.startViewTransition === 'function' && !reducedMotion();
  function applyView(view) {
    $$('.view').forEach((v) => v.classList.toggle('is-active', v.id === `view-${view}`));
    $$('[data-nav]').forEach((a) => { if (a.dataset.nav === view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    document.body.dataset.view = view;
    requestAnimationFrame(() => requestAnimationFrame(fadeStrips));
    const active = $(`#view-${view}`);
    const title = active ? active.dataset.title.replace(/&amp;/g, '&') : 'Overview';
    document.title = view === 'home' ? '2026 LPG Pumping and Monitoring System Working Guide' : `${title} · LPG SCADA Guide`;
    return title;
  }
  function route() {
    const { view, anchor } = parseHash();
    const current = $('.view.is-active');
    const changing = !current || current.id !== `view-${view}`;
    let title = '';
    const run = () => { title = applyView(view); closeDrawer(false); if (!anchor) window.scrollTo(0, 0); };
    const after = () => {
      if (anchor) requestAnimationFrame(() => jumpTo(view, anchor));
      if (!firstRoute) { const main = $('#main'); if (main) main.focus({ preventScroll: true }); announce(`Showing ${title}`); }
      firstRoute = false;
    };
    if (changing && !firstRoute && canTransition()) {
      let t;
      try { t = document.startViewTransition(run); } catch (e) { run(); after(); return; }
      if (t.ready) t.ready.catch(() => {}); if (t.updateCallbackDone) t.updateCallbackDone.catch(() => {});
      t.finished.catch(() => {}).then(after);
    } else { run(); after(); }
  }

  const sidebar = $('#sidebar'), scrim = $('#scrim'), menuBtn = $('#menuBtn'), moreBtn = $('#moreBtn');
  let drawerOpener = null;
  function isDesktop() { return window.matchMedia('(min-width: 1024px)').matches; }
  function openDrawer(opener) {
    if (isDesktop()) return;
    drawerOpener = opener || menuBtn;
    sidebar.classList.add('is-open'); scrim.hidden = false;
    [menuBtn, moreBtn].forEach((b) => b && b.setAttribute('aria-expanded', 'true'));
    const first = $('.nav-link', sidebar); if (first) first.focus();
  }
  function closeDrawer(restoreFocus = true) {
    if (!sidebar.classList.contains('is-open')) return;
    sidebar.classList.remove('is-open'); scrim.hidden = true;
    [menuBtn, moreBtn].forEach((b) => b && b.setAttribute('aria-expanded', 'false'));
    if (restoreFocus && drawerOpener) drawerOpener.focus();
  }
  function initNav() {
    menuBtn.addEventListener('click', () => (sidebar.classList.contains('is-open') ? closeDrawer() : openDrawer(menuBtn)));
    moreBtn.addEventListener('click', () => (sidebar.classList.contains('is-open') ? closeDrawer() : openDrawer(moreBtn)));
    scrim.addEventListener('click', () => closeDrawer());
    $$('.nav-link', sidebar).forEach((a) => a.addEventListener('click', () => { if (location.hash === a.getAttribute('href')) closeDrawer(false); }));
    window.addEventListener('hashchange', route);
    window.matchMedia('(min-width: 1024px)').addEventListener('change', () => closeDrawer(false));
    const collapseBtn = $('#collapseBtn');
    const setCollapsed = (c) => {
      document.body.classList.toggle('sidebar-collapsed', c);
      collapseBtn.setAttribute('aria-pressed', String(c));
      $('.btn-label', collapseBtn).textContent = c ? 'Expand menu' : 'Collapse menu';
    };
    setCollapsed(!!state.collapsed);
    collapseBtn.addEventListener('click', () => { state.collapsed = !state.collapsed; save(); setCollapsed(state.collapsed); });
    $$('[data-dismiss]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.dismiss === 'onboard') { state.onboarded = true; $('#onboardBanner').hidden = true; }
      if (b.dataset.dismiss === 'install') { state.installDismissed = true; $('#installBanner').hidden = true; }
      save();
    }));
    document.addEventListener('click', (e) => {
      const a = e.target.closest('a[href^="#/"]');
      if (a && a.getAttribute('href') === location.hash) { e.preventDefault(); route(); }
    });
  }

  /* ============================================================
   * 6. Checklists
   * ============================================================ */
  const PHASES = [
    { id: 'p1', title: 'Phase 1 · Scope & system basis', items: [
      ['Sign scope boundary matrix (in / interface / out) with Turkmenbasi Refinery'],
      ['Issue deliverables register with owners and due dates'],
      ['Freeze design basis: LPG composition, vapour-pressure curve, pump duty points, tank strapping tables'],
      ['Collect latest P&IDs, instrument index, datasheets and cause & effect matrix'],
      ['Agree interface list with ESD, F&G, tank gauging, flow computer and DCS gateway vendors'],
      ['Confirm applicable standards and client specifications (ISA-5.1, ISA-101, ISA-18.2, IEC 62443, IEC 61511)'],
      ['Hold kick-off and open RFI log with due dates']] },
    { id: 'p2', title: 'Phase 2 · Architecture & OT network', items: [
      ['Issue network architecture drawing Rev A with IP and VLAN plan'],
      ['Define server redundancy method, heartbeat link and failover time target'],
      ['Define ring topology (RSTP/MRP) and ring-break recovery target'],
      ['Complete IEC 62443 zone and conduit diagram with firewall rule matrix'],
      ['Specify time synchronisation source and distribution'],
      ['Define user roles (operator, supervisor, engineer, admin) and directory policy'],
      ['Approve hardening baseline: ports, USB, patching, allow-listing, backup'],
      ['Size UPS runtime and cabinet heat load for server and network racks']] },
    { id: 'p3', title: 'Phase 3 · I/O mapping & tag database', items: [
      ['Issue tag naming convention and obtain client approval'],
      ['Build I/O list from the instrument index; reconcile AI/AO/DI/DO counts with P&IDs'],
      ['Record range, units, LRV/URV and alarm limits for every AI'],
      ['Assign Modbus / OPC UA addresses; publish register map Rev A'],
      ['Define bad-quality and fault-bit handling and substitution rules'],
      ['Define HART usage and device status mapping'],
      ['Confirm at least 20 % spare I/O and register capacity'],
      ['Review I/O list with Instrument, Electrical and ESD vendors; freeze']] },
    { id: 'p4', title: 'Phase 4 · Control logic & interlocks', items: [
      ['Write FDS sections for duty/standby sequencing, auto changeover and modes'],
      ['Define pump start permissives and running trips with datasheet setpoints'],
      ['Define NPSH / sub-cooling margin monitoring and cavitation alarm logic'],
      ['Define tank level, pressure, temperature monitoring and fill-limit alarms'],
      ['Define H2S / LEL display, voting indication and F&G action status'],
      ['Build ESD / SCADA interlock matrix marking hardwired vs soft for each function'],
      ['Define SIS bypass / override indication, alarm and time-limit rules'],
      ['Peer-review logic with process and safety engineers; sign off FDS']] },
    { id: 'p5', title: 'Phase 5 · HMI engineering', items: [
      ['Issue HMI Philosophy & Style Guide (ISA-101) and obtain approval'],
      ['Define object library: pumps, valves, instruments, tanks with all states'],
      ['Build L1 plant overview with KPIs and alarm summary'],
      ['Build L2 pumping skid and manifold screens'],
      ['Build L3 faceplates with interlock and permissive diagnostics'],
      ['Build L4 trends and system health screens'],
      ['Audit colour use: grey base, colour only for abnormal states, never colour alone'],
      ['Hold operator walkthrough of mock-ups; record comments'],
      ['Verify any faceplate is reachable within three navigation actions']] },
    { id: 'p6', title: 'Phase 6 · Alarm management', items: [
      ['Issue alarm philosophy: priorities, KPIs and response times'],
      ['Run rationalization workshop with operations and process engineering'],
      ['Populate master alarm database (limit, priority, class, deadband, delays, action)'],
      ['Configure deadbands and on/off delays per signal type'],
      ['Configure state-based suppression and first-out groups'],
      ['Configure shelving rules: role, maximum duration, reason, logging'],
      ['Verify audible tones, banners and acknowledgement behaviour'],
      ['Run alarm flood simulation and compare KPIs with targets']] },
    { id: 'p7', title: 'Phase 7 · Historian & reporting', items: [
      ['Define archive classes: scan, deadband and maximum interval per tag group'],
      ['Configure retention, backup and restore test'],
      ['Build pump run-hour counters; verify retention after PLC restart'],
      ['Configure totalizers and reconcile with flow computer mass totals'],
      ['Build shift and daily reports; validate against hand calculation'],
      ['Configure event, audit trail and SOE logging'],
      ['Verify time sync across all nodes within tolerance'],
      ['Validate trend scales, units and pen styles (distinguishable without colour)']] },
    { id: 'p8', title: 'Phase 8 · FAT / IFAT / SAT & handover', items: [
      ['FAT procedure approved by client at least two weeks before FAT', 'FAT'],
      ['Verify hardware inventory, serial numbers and rack layout against BOM', 'FAT'],
      ['Simulate all I/O; compare PLC, OPC and HMI values for every tag', 'FAT'],
      ['Verify every alarm limit, priority, deadband, delay and message text', 'FAT'],
      ['Verify cause & effect matrix on the simulator', 'FAT'],
      ['Test server failover, ring break and PLC CPU switchover', 'FAT'],
      ['Close or agree FAT punchlist; client signs FAT certificate', 'FAT'],
      ['Verify field-to-PLC wiring continuity and loop power before SCADA tests', 'IFAT'],
      ['Verify comms with ESD, F&G, tank gauging and flow computer on the site network', 'IFAT'],
      ['Point-to-point loop checks: AI at 0/25/50/75/100 % and fault range', 'SAT'],
      ['Verify DI states and DO commands against field feedback', 'SAT'],
      ['Verify valve stroke times and positions against HMI', 'SAT'],
      ['Verify gas detector test-gas response on HMI and F&G alarms', 'SAT'],
      ['Pump start/stop/changeover test per approved commissioning procedure', 'SAT'],
      ['ESD trip tests: HMI status, first-out and event log entries', 'SAT'],
      ['Repeat redundancy tests on site including UPS power loss', 'SAT'],
      ['Verify cyber hardening, backups and restore on site', 'SAT'],
      ['Close Category A punchlist; agree dates for Category B', 'HO'],
      ['Issue as-built FDS, I/O list, register map, drawings and software backups', 'HO'],
      ['Deliver licences, sealed credentials and recovery media', 'HO'],
      ['Complete operator and maintenance training with attendance records', 'HO'],
      ['Sign SAT certificate and provisional acceptance', 'HO']] }
  ];
  PHASES.forEach((p) => { p.items = p.items.map((it, i) => ({ id: `${p.id}-${i + 1}`, text: it[0], tag: it[1] || '' })); });
  const ALL_TASKS = PHASES.flatMap((p) => p.items.map((t) => Object.assign({ phase: p }, t)));
  const VALID_IDS = new Set(ALL_TASKS.map((t) => t.id));

  let ckFilter = 'all';
  function buildChecklists() {
    const host = $('#ckList');
    host.innerHTML = PHASES.map((p, pi) => {
      const open = state.open[p.id] !== undefined ? state.open[p.id] : pi === 0;
      const tasks = p.items.map((t) => `
        <li class="task" id="${t.id}" data-id="${t.id}" tabindex="-1">
          <div class="task-row">
            <label class="task-check">
              <input type="checkbox" data-task="${t.id}">
              <span class="task-text">${t.tag ? `<span class="tag-chip">${t.tag}</span>` : ''}${esc(t.text)}<span class="task-status" hidden> · DONE</span></span>
            </label>
            <button type="button" class="icon-btn note-btn" data-note-btn="${t.id}" aria-expanded="false" aria-controls="note-${t.id}" aria-label="Notes for: ${esc(t.text)}">${icon('note', 'icon')}<span class="has-note" hidden></span></button>
          </div>
          <div class="task-note" id="note-${t.id}" hidden>
            <div class="field"><label class="visually-hidden" for="ta-${t.id}">Note for: ${esc(t.text)}</label>
            <textarea id="ta-${t.id}" data-note="${t.id}" placeholder="Add a note (loop number, observation, punchlist ref)…" rows="3" maxlength="2000"></textarea></div>
          </div>
        </li>`).join('');
      return `<details class="phase" id="ph-${p.id}" data-phase="${p.id}" ${open ? 'open' : ''}>
        <summary><span class="ph-title">${esc(p.title)} <span class="badge badge-ok" data-ph-done hidden>${icon('ok')}Complete</span></span><span class="ph-count" data-ph-count>0/${p.items.length}</span>
        <button type="button" class="icon-btn pin-btn" data-pin="phase:${p.id}" aria-pressed="false" aria-label="Pin ${esc(p.title)} to the shift tray">${icon('star', 'icon')}</button>
        <div class="progress" role="progressbar" aria-label="${esc(p.title)} progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span data-ph-bar></span></div></summary>
        <ul class="tasks">${tasks}</ul></details>`;
    }).join('');

    // restore values
    ALL_TASKS.forEach((t) => {
      const li = document.getElementById(t.id);
      const cb = $('input[type="checkbox"]', li);
      const done = !!state.checks[t.id];
      cb.checked = done; li.classList.toggle('is-done', done); $('.task-status', li).hidden = !done;
      const note = state.notes[t.id];
      if (note) { $('textarea', li).value = note; $('.has-note', li).hidden = false; }
    });

    host.addEventListener('change', (e) => {
      const cb = e.target.closest('input[data-task]');
      if (!cb) return;
      const id = cb.dataset.task;
      if (cb.checked) state.checks[id] = Date.now(); else delete state.checks[id];
      state.last = id;
      const li = cb.closest('.task');
      li.classList.toggle('is-done', cb.checked); $('.task-status', li).hidden = !cb.checked;
      save(); updateProgress();
      announce(`${cb.checked ? 'Completed' : 'Reopened'}. ${progressSummary()}`);
    });
    const saveNote = debounce((id, val, li) => {
      if (val.trim()) state.notes[id] = val; else delete state.notes[id];
      $('.has-note', li).hidden = !val.trim(); save();
    }, 300);
    host.addEventListener('input', (e) => {
      const ta = e.target.closest('textarea[data-note]');
      if (ta) saveNote(ta.dataset.note, ta.value, ta.closest('.task'));
    });
    host.addEventListener('click', (e) => {
      const nb = e.target.closest('[data-note-btn]');
      if (!nb) return;
      const box = document.getElementById(`note-${nb.dataset.noteBtn}`);
      const open = box.hidden;
      box.hidden = !open; nb.setAttribute('aria-expanded', String(open));
      if (open) { $('textarea', box).focus(); state.last = nb.dataset.noteBtn; save(); }
    });
    host.addEventListener('toggle', (e) => {
      const d = e.target;
      if (d.matches && d.matches('details.phase')) { state.open[d.dataset.phase] = d.open; save(); }
    }, true);
    applyFilter();
    updateProgress();
  }

  function counts() {
    const done = ALL_TASKS.filter((t) => state.checks[t.id]).length;
    return { done, total: ALL_TASKS.length, pct: Math.round((done / ALL_TASKS.length) * 100) };
  }
  function progressSummary() { const c = counts(); return `${c.done} of ${c.total} tasks complete, ${c.pct} percent.`; }
  function setBar(wrap, bar, pct) { if (bar) bar.style.width = `${pct}%`; if (wrap) wrap.setAttribute('aria-valuenow', String(pct)); }
  function updateProgress() {
    const c = counts();
    $('#ckOverallPct').textContent = `${c.pct}%`;
    setBar($('#ckOverallWrap'), $('#ckOverallBar'), c.pct);
    $('#ckOverallText').textContent = `${c.done} of ${c.total} tasks complete · ${c.total - c.done} pending`;
    renderHome(c);
    PHASES.forEach((p) => {
      const d = $(`#ph-${p.id}`); if (!d) return;
      const done = p.items.filter((t) => state.checks[t.id]).length;
      const pct = Math.round((done / p.items.length) * 100);
      $('[data-ph-count]', d).textContent = `${done}/${p.items.length}`;
      setBar($('.progress', d), $('[data-ph-bar]', d), pct);
      $('[data-ph-done]', d).hidden = done !== p.items.length;
    });
  }
  function applyFilter() {
    let visible = 0;
    ALL_TASKS.forEach((t) => {
      const li = document.getElementById(t.id);
      const done = !!state.checks[t.id];
      const show = ckFilter === 'all' || (ckFilter === 'done' ? done : !done);
      li.hidden = !show; if (show) visible++;
    });
    PHASES.forEach((p) => {
      const d = $(`#ph-${p.id}`);
      d.hidden = !p.items.some((t) => !document.getElementById(t.id).hidden);
    });
    const empty = visible === 0;
    $('#ckEmpty').hidden = !empty; $('#ckList').hidden = empty;
    if (empty) {
      $('#ckEmptyTitle').textContent = ckFilter === 'done' ? 'Nothing completed yet' : 'All tasks are complete';
      $('#ckEmptyText').textContent = ckFilter === 'done' ? 'Tick tasks as you finish them and they will appear here.' : 'Switch to Completed to review, or export a backup for your records.';
    }
  }
  function showAllTasksIfHidden(li) {
    if (li.hidden) { ckFilter = 'all'; const r = $('input[name="ckFilter"][value="all"]'); if (r) r.checked = true; applyFilter(); }
  }
  function ckShowError(msg) { const box = $('#ckError'); $('#ckErrorText').textContent = msg; box.hidden = !msg; }
  function exportChecklist() {
    const payload = { app: 'lpg-scada-guide', version: 1, exportedAt: new Date().toISOString(), checks: state.checks, notes: state.notes, punch: state.punch, pins: state.pins, punchSeq: state.punchSeq };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `lpg-scada-checklist-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    ckShowError(''); toast('Backup exported');
  }
  function importChecklist(file) {
    ckShowError('');
    if (!file) return;
    if (file.size > 1024 * 1024) { ckShowError('That file is larger than 1 MB, so it is not a checklist backup.'); return; }
    const reader = new FileReader();
    reader.onerror = () => ckShowError('The file could not be read. Pick the backup again.');
    reader.onload = () => {
      let data;
      try { data = JSON.parse(String(reader.result)); } catch (e) { ckShowError('This is not valid JSON. Choose a file exported from this app.'); return; }
      if (!data || data.app !== 'lpg-scada-guide' || typeof data.checks !== 'object' || data.checks === null || Array.isArray(data.checks)) {
        ckShowError('This file is not an LPG SCADA Guide backup (missing "app" and "checks" fields).'); return;
      }
      const checks = {}, notes = {};
      Object.keys(data.checks).forEach((k) => { if (VALID_IDS.has(k) && data.checks[k]) checks[k] = Number(data.checks[k]) || Date.now(); });
      const rawNotes = data.notes && typeof data.notes === 'object' ? data.notes : {};
      Object.keys(rawNotes).forEach((k) => { if (VALID_IDS.has(k) && typeof rawNotes[k] === 'string' && rawNotes[k].trim()) notes[k] = rawNotes[k].slice(0, 2000); });
      const snap = { checks: state.checks, notes: state.notes, punch: state.punch, pins: state.pins, punchSeq: state.punchSeq };
      state.checks = checks; state.notes = notes;
      if (Array.isArray(data.punch)) { state.punch = data.punch.map(cleanPunch).filter(Boolean).slice(0, 2000); state.punchSeq = Math.max(Number(data.punchSeq) || 0, ...state.punch.map((x) => Number(x.id.slice(3)) || 0), 0); }
      if (Array.isArray(data.pins)) state.pins = data.pins.filter((p) => p && typeof p.k === 'string' && typeof p.id === 'string' && pinValid(p.k, p.id)).slice(0, 24);
      save(); refreshChecklistDom(); renderPunch(); renderTray();
      undoToast(`Imported ${Object.keys(checks).length} completed tasks, ${Object.keys(notes).length} notes and ${state.punch.length} punch items`, () => { Object.assign(state, snap); save(); refreshChecklistDom(); renderPunch(); renderTray(); });
    };
    reader.readAsText(file);
  }
  function refreshChecklistDom() {
    ALL_TASKS.forEach((t) => {
      const li = document.getElementById(t.id);
      const done = !!state.checks[t.id];
      $('input[type="checkbox"]', li).checked = done; li.classList.toggle('is-done', done); $('.task-status', li).hidden = !done;
      const ta = $('textarea', li); ta.value = state.notes[t.id] || ''; $('.has-note', li).hidden = !state.notes[t.id];
    });
    applyFilter(); updateProgress();
  }
  function initChecklists() {
    buildChecklists();
    $$('input[name="ckFilter"]').forEach((r) => r.addEventListener('change', () => { if (r.checked) { ckFilter = r.value; applyFilter(); announce(`Filter: ${r.nextElementSibling.textContent}`); } }));
    $('#ckShowAll').addEventListener('click', () => { ckFilter = 'all'; $('input[name="ckFilter"][value="all"]').checked = true; applyFilter(); });
    $('#ckExport').addEventListener('click', exportChecklist);
    $('#ckImportBtn').addEventListener('click', () => $('#ckImport').click());
    $('#ckImport').addEventListener('change', (e) => { importChecklist(e.target.files[0]); e.target.value = ''; });
    $('#ckPrint').addEventListener('click', printChecklist);
    $('#ckSignoff').addEventListener('click', printSignoff);
    $('#ckReset').addEventListener('click', () => $('#confirmDialog').showModal());
    $('#confirmReset').addEventListener('click', () => {
      const snap = { checks: state.checks, notes: state.notes, last: state.last };
      state.checks = {}; state.notes = {}; save(); refreshChecklistDom(); closeDialog($('#confirmDialog'));
      undoToast('Checklist progress cleared', () => { state.checks = snap.checks; state.notes = snap.notes; state.last = snap.last; save(); refreshChecklistDom(); });
    });
    let wasOpen = null;
    window.addEventListener('beforeprint', () => { wasOpen = $$('details.phase').map((d) => d.open); $$('details.phase').forEach((d) => { d.open = true; }); });
    window.addEventListener('afterprint', () => { document.body.classList.remove('print-signoff'); if (wasOpen) $$('details.phase').forEach((d, i) => { d.open = wasOpen[i]; }); });
  }


  /* ---------- Home bento ---------- */
  function renderHome(c) {
    const arc = $('#ringArc'); if (!arc) return;
    arc.style.strokeDashoffset = String(351.86 * (1 - c.pct / 100));
    $('#ringPct').textContent = `${c.pct}%`;
    $('#ringLabel').textContent = `Overall completion ${c.pct} percent`;
    const bars = $('#phaseBars');
    if (!bars.children.length) bars.innerHTML = PHASES.map((p, i) => `<li data-pb="${p.id}"><span class="col"><span></span></span><span aria-hidden="true">P${i + 1}</span></li>`).join('');
    PHASES.forEach((p, i) => {
      const done = p.items.filter((t) => state.checks[t.id]).length, pct = Math.round((done / p.items.length) * 100);
      const li = $(`[data-pb="${p.id}"]`, bars);
      $('.col > span', li).style.height = `${pct}%`; li.setAttribute('aria-label', `Phase ${i + 1}: ${done} of ${p.items.length} tasks complete`);
    });
    $('#homeText').textContent = c.done === 0 ? 'No tasks ticked yet.' : `${c.done} of ${c.total} tasks complete · ${c.total - c.done} pending`;
    const lastIdx = state.last ? ALL_TASKS.findIndex((t) => t.id === state.last) : -1;
    const next = ALL_TASKS.slice(lastIdx + 1).find((t) => !state.checks[t.id]) || ALL_TASKS.find((t) => !state.checks[t.id]);
    const txt = $('#contText'), btn = $('#contBtn');
    if (!next) { txt.textContent = `All ${c.total} tasks are complete. Print the sign-off report and export a JSON backup for the handover record.`; btn.textContent = 'Open checklists'; btn.setAttribute('href', '#/checklists'); }
    else {
      const last = lastIdx >= 0 ? ALL_TASKS[lastIdx] : null;
      txt.innerHTML = `${last ? `<span class="caption">Last worked on</span><br>${esc(last.text)}<br><br>` : ''}<span class="caption">${last ? 'Next pending' : 'Start with'} · ${esc(next.phase.title)}</span><br><strong>${esc(next.text)}</strong>`;
      btn.textContent = 'Jump to this task'; btn.setAttribute('href', `#/checklists/${next.id}`);
    }
  }
  function renderTagSummary() {
    $('#tagTotal').textContent = String(TAGS.length);
    const subs = {}, types = {};
    TAGS.forEach((t) => { subs[t.sub] = (subs[t.sub] || 0) + 1; types[t.type] = (types[t.type] || 0) + 1; });
    $('#tagSubChips').innerHTML = Object.keys(subs).map((k) => `<a class="chip-link" href="#/tags/${encodeURIComponent('sub:' + k)}">${esc(k)} <b>${subs[k]}</b></a>`).join('');
    $('#tagTypeChips').innerHTML = ['AI', 'AO', 'DI', 'DO'].map((k) => `<a class="chip-link" href="#/tags/${encodeURIComponent('type:' + k)}">${k} <b>${types[k] || 0}</b></a>`).join('');
  }
  function initHome() {
    renderTagSummary();
    // pinned 4-20 mA widget
    const preset = $('#mini-preset'), ma = $('#mini-ma'), err = $('#mini-err');
    preset.selectedIndex = Math.min(Math.max(0, state.mini.preset | 0), preset.options.length - 1); ma.value = state.mini.ma || '12';
    const update = () => {
      const [lo, hi, unit] = preset.value.split('|'); const v = parseDec(ma.value);
      if (Number.isNaN(v) || v < 0 || v > 40) { fieldError(ma, err, 'Enter a current between 0 and 40 mA.'); return; }
      fieldError(ma, err, '');
      const pct = ((v - 4) / 16) * 100, eu = Number(lo) + (pct / 100) * (Number(hi) - Number(lo));
      $('#miniPct').textContent = `${fmt(pct, 2)} %`; $('#miniEu').textContent = `${fmt(eu, 3)} ${unit}`;
      const st = maStatus(v); const box = $('#miniStatus'); box.className = `status-line ${st.cls}`; box.innerHTML = `${icon(st.ic, 'icon')}<span>${esc(st.text)}</span>`;
      state.mini = { preset: preset.selectedIndex, ma: ma.value }; save();
    };
    preset.addEventListener('change', update); ma.addEventListener('input', update); update();
    $('#fieldToggle').addEventListener('click', () => { if (state.theme === 'field') setTheme(state.prevTheme && state.prevTheme !== 'field' ? state.prevTheme : 'system'); else setTheme('field'); });
  }

  /* ============================================================
   * 7. I/O tag and alarm matrix
   * ============================================================ */
  const PRI = {
    C: { name: 'Critical', cls: 'badge-trip', icon: 'trip' },
    H: { name: 'High', cls: 'badge-alarm', icon: 'alarm' },
    M: { name: 'Medium', cls: 'badge-caution', icon: 'warn' },
    L: { name: 'Low', cls: 'badge-info', icon: 'info' },
    D: { name: 'Diagnostic', cls: 'badge-diag', icon: 'info' }
  };
  const TAGS = [];
  const addTag = (tag, desc, sub, type, range, alarm, pri) => TAGS.push({ tag, desc, sub, type, range, alarm, pri });
  ['A', 'B'].forEach((x) => {
    const P = `Pump ${x}`;
    addTag(`PT-1101${x}`, `${P} suction pressure`, 'Pumps', 'AI', '0–25 barg', 'LL 3.0 (trip) · L 4.0 · H 17 · HH 19 barg', 'H');
    addTag(`PT-1102${x}`, `${P} discharge pressure`, 'Pumps', 'AI', '0–40 barg', 'L 8 · H 30 · HH 34 barg (HH trips pump)', 'H');
    addTag(`TT-1101${x}`, `${P} suction temperature`, 'Pumps', 'AI', '−20–80 °C', 'H 45 · HH 55 °C', 'M');
    addTag(`TT-1102${x}`, `${P} bearing temperature`, 'Pumps', 'AI', '0–150 °C', 'H 85 · HH 95 °C (HH trips pump)', 'H');
    addTag(`VT-1101${x}`, `${P} vibration`, 'Pumps', 'AI', '0–25 mm/s', 'H 7.1 · HH 11.2 mm/s (HH trips pump)', 'H');
    addTag(`JT-1101${x}`, `${P} motor current`, 'Pumps', 'AI', '0–200 A', 'H 160 · HH 180 A', 'M');
    addTag(`LSL-1101${x}`, `${P} seal pot level low`, 'Pumps', 'DI', '1 = Low level', 'Alarm on 1; trip after delay', 'H');
    addTag(`XS-1101${x}`, `${P} run feedback`, 'Pumps', 'DI', '1 = Running', 'Unexpected stop raises alarm', 'H');
    addTag(`XA-1101${x}`, `${P} motor fault / overload`, 'Pumps', 'DI', '1 = Fault', 'Alarm and start lockout', 'H');
    addTag(`UA-1101${x}`, `${P} MCC ready`, 'Pumps', 'DI', '1 = Ready', 'Not ready blocks start', 'M');
    addTag(`HS-1101${x}`, `${P} local / remote selector`, 'Pumps', 'DI', '1 = Remote', 'Local mode advisory', 'L');
    addTag(`ZSO-1101${x}`, `${P} discharge MOV open limit`, 'Pumps', 'DI', '1 = Fully open', 'Travel timeout 60 s', 'M');
    addTag(`HS-1102${x}`, `${P} start / stop command`, 'Pumps', 'DO', 'Pulse 1 s', 'Permissives enforced in PLC', '—');
    addTag(`XV-1101${x}`, `${P} discharge MOV open command`, 'Pumps', 'DO', '1 = Open', 'Closes on stop or trip', '—');
  });
  addTag('FT-1101', 'Pump header flow', 'Pumps', 'AI', '0–300 m³/h', 'L 60 (min flow) · H 270 m³/h', 'H');
  addTag('FV-1101', 'Min-flow recirculation valve', 'Pumps', 'AO', '0–100 %', 'Fail open', '—');
  addTag('LT-2101', 'TK-201 level (radar)', 'Tanks', 'AI', '0–17500 mm', 'LL 875 · L 1750 · H 14875 · HH 15750 mm', 'C');
  addTag('LSHH-2101', 'TK-201 independent high-high level switch', 'Tanks', 'DI', '1 = Tripped', 'Hardwired to ESD; SCADA indicates and logs', 'C');
  addTag('PT-2101', 'TK-201 vapour pressure', 'Tanks', 'AI', '0–25 barg', 'H 15 · HH 17 barg', 'H');
  addTag('TT-2101', 'TK-201 liquid temperature (average)', 'Tanks', 'AI', '−30–60 °C', 'H 40 · HH 45 °C', 'M');
  addTag('LSH-2103', 'TK-201 water boot level high', 'Tanks', 'DI', '1 = High', 'Drain required', 'M');
  addTag('XV-2101', 'TK-201 inlet ESD valve command', 'Tanks', 'DO', '1 = Open', 'De-energise to close (ESD)', '—');
  addTag('ZSC-2101', 'TK-201 inlet valve closed', 'Tanks', 'DI', '1 = Closed', 'Travel timeout 45 s', 'M');
  addTag('XV-2102', 'TK-201 outlet ESD valve command', 'Tanks', 'DO', '1 = Open', 'De-energise to close (ESD)', '—');
  addTag('ZSC-2102', 'TK-201 outlet valve closed', 'Tanks', 'DI', '1 = Closed', 'Closed with pump running trips pump', 'H');
  addTag('LT-2201', 'TK-202 level (radar)', 'Tanks', 'AI', '0–6000 mm', 'LL 300 · L 600 · H 5100 · HH 5400 mm', 'C');
  addTag('LSHH-2201', 'TK-202 independent high-high level switch', 'Tanks', 'DI', '1 = Tripped', 'Hardwired to ESD; SCADA indicates and logs', 'C');
  addTag('PT-2201', 'TK-202 vapour pressure', 'Tanks', 'AI', '0–25 barg', 'H 15 · HH 17 barg', 'H');
  addTag('TT-2201', 'TK-202 liquid temperature (average)', 'Tanks', 'AI', '−30–60 °C', 'H 40 · HH 45 °C', 'M');
  addTag('FT-3101', 'Export mass flow (Coriolis)', 'Metering', 'AI', '0–60 t/h', 'H 54 t/h', 'M');
  addTag('DT-3101', 'Export density', 'Metering', 'AI', '400–650 kg/m³', 'Deviation from lab > 2 % raises advisory', 'L');
  addTag('TT-3101', 'Meter temperature', 'Metering', 'AI', '−20–60 °C', 'H 45 °C', 'L');
  addTag('PT-3101', 'Meter pressure', 'Metering', 'AI', '0–40 barg', 'L 10 · H 32 barg', 'M');
  addTag('FQ-3101', 'Mass totaliser (U32, ×0.1 t)', 'Metering', 'AI', '0–4 294 967 295 (×0.1 t)', 'Rollover monitored; read-only from SCADA', 'L');
  addTag('FV-3101', 'Export flow control valve', 'Metering', 'AO', '0–100 %', 'Position deviation > 5 % raises alarm', 'M');
  addTag('FY-3101', 'Flow computer fault', 'Metering', 'DI', '1 = Fault', 'Alarm; totals flagged uncertain', 'H');
  addTag('XS-3101', 'Batch running', 'Metering', 'DI', '1 = Running', 'Status only', '—');
  addTag('AT-4101', 'LEL detector — pump area', 'Safety/F&G', 'AI', '0–100 %LEL', 'H 20 · HH 40 %LEL (F&G action)', 'C');
  addTag('AT-4102', 'LEL detector — tank dyke', 'Safety/F&G', 'AI', '0–100 %LEL', 'H 20 · HH 40 %LEL (F&G action)', 'C');
  addTag('AT-4201', 'H2S detector — pump area', 'Safety/F&G', 'AI', '0–50 ppm', 'Per client HSE thresholds', 'C');
  addTag('XS-4101', 'ESD level 1 active', 'Safety/F&G', 'DI', '1 = Active', 'Critical; first-out recorded', 'C');
  addTag('XS-4102', 'ESD level 2 / unit shutdown active', 'Safety/F&G', 'DI', '1 = Active', 'Critical; first-out recorded', 'C');
  addTag('XA-4103', 'F&G general alarm', 'Safety/F&G', 'DI', '1 = Alarm', 'Critical', 'C');
  addTag('BE-4101', 'Flame detector — pump area', 'Safety/F&G', 'DI', '1 = Flame detected', 'Critical; voting by F&G', 'C');
  addTag('HS-4101', 'ESD push button operated', 'Safety/F&G', 'DI', '1 = Operated', 'Critical; logged with user location', 'C');
  addTag('XS-4105', 'SIS bypass active', 'Safety/F&G', 'DI', '1 = Bypass active', 'Time-limited; logged', 'H');
  addTag('XV-4101', 'Water deluge valve open', 'Safety/F&G', 'DI', '1 = Open', 'Status; follows F&G', 'H');
  addTag('UA-4101', 'F&G system fault', 'Safety/F&G', 'DI', '1 = Fault', 'Diagnostic alarm', 'D');
  addTag('COM-SRV01', 'SCADA server A heartbeat', 'Comms', 'DI', '1 = Healthy', 'Loss raises alarm', 'H');
  addTag('COM-SRV02', 'SCADA server B heartbeat', 'Comms', 'DI', '1 = Healthy', 'Loss raises alarm', 'H');
  addTag('COM-PLC01', 'Pumping PLC link OK', 'Comms', 'DI', '1 = OK', 'Loss: all PLC tags set bad quality', 'H');
  addTag('COM-PLC01R', 'Pumping PLC redundancy OK', 'Comms', 'DI', '1 = Both CPUs in sync', 'Loss of redundancy', 'M');
  addTag('COM-PLC01ST', 'Pumping PLC scan time', 'Comms', 'AI', '0–200 ms', 'H 100 ms', 'D');
  addTag('COM-ESD01', 'ESD PLC link OK', 'Comms', 'DI', '1 = OK', 'Loss: safety status flagged unknown', 'H');
  addTag('COM-FG01', 'F&G controller link OK', 'Comms', 'DI', '1 = OK', 'Loss: gas values flagged unknown', 'H');
  addTag('COM-TGS1', 'Tank gauging link OK', 'Comms', 'DI', '1 = OK', 'Stale data detected after 5 s', 'M');
  addTag('COM-FC01', 'Flow computer link OK', 'Comms', 'DI', '1 = OK', 'Totals flagged uncertain', 'M');
  addTag('COM-SW01', 'Network ring healthy', 'Comms', 'DI', '1 = Ring closed', '0 = ring open, redundancy lost', 'H');
  addTag('COM-UPS1', 'UPS on battery', 'Comms', 'DI', '1 = On battery', 'Alarm; start graceful shutdown timer', 'H');
  addTag('COM-UPS2', 'UPS battery low', 'Comms', 'DI', '1 = Low', 'Alarm', 'M');
  addTag('COM-HST1', 'Historian healthy', 'Comms', 'DI', '1 = OK', 'Store-and-forward active when 0', 'D');
  addTag('COM-NTP1', 'Time synchronisation OK', 'Comms', 'DI', '1 = Synchronised', 'Drift alarm', 'D');

  function fillTags(list) {
    const next = { AI: 30001, AO: 40001, DI: 10001, DO: 1 };
    const step = { AI: 2, AO: 2, DI: 1, DO: 1 };
    const pad = (n) => String(n).padStart(5, '0');
    list.forEach((t) => {
      if (!t.addr) {
        const a = next[t.type]; next[t.type] += step[t.type];
        t.addr = step[t.type] === 2 ? `${pad(a)}–${pad(a + 1)} ${t.tag === 'FQ-3101' ? 'U32' : 'F32'}` : pad(a);
      }
      t.hay = [t.tag, t.desc, t.sub, t.type, t.range, t.alarm, t.addr, PRI[t.pri] ? PRI[t.pri].name : ''].join(' ').toLowerCase();
    });
  }
  fillTags(TAGS);
  const BASE_TAGS = TAGS.slice();
  function setTags(list) { TAGS.length = 0; list.forEach((t) => TAGS.push(t)); searchIndex = null; }
  const PRI_WORDS = { critical: 'C', high: 'H', medium: 'M', low: 'L', diagnostic: 'D', c: 'C', h: 'H', m: 'M', l: 'L', d: 'D' };
  if (Array.isArray(state.customTags) && state.customTags.length) {
    const custom = buildCustom(state.customTags);
    if (custom.length) { TAGS.length = 0; custom.forEach((t) => TAGS.push(t)); }
  }

  function priBadge(p) {
    const m = PRI[p];
    return m ? `<span class="badge ${m.cls}">${icon(m.icon)}${m.name}</span>` : '<span class="caption">None</span>';
  }
  const tagFilters = { q: '', sub: 'all', type: 'all' };
  function copyChip(text, label) {
    return `<button type="button" class="copy-chip" data-copy="${esc(text)}" aria-label="Copy ${esc(label || text)}">${icon('copy')}<span class="cc-label">Copy</span></button>`;
  }
  function renderTags() {
    $('#tagBody').innerHTML = TAGS.map((t, i) => `<tr data-i="${i}" id="tag-${esc(t.tag)}" tabindex="-1" aria-label="${esc(t.tag)}: ${esc(t.desc)}">
      <td data-label="Tag"><span class="tag-id mono">${esc(t.tag)}</span>${copyChip(t.tag, `tag ${t.tag}`)}</td>
      <td data-label="Description">${esc(t.desc)}</td>
      <td data-label="Subsystem">${esc(t.sub)}</td>
      <td data-label="Type"><span class="badge badge-diag">${esc(t.type)}</span></td>
      <td data-label="Range" class="mono">${esc(t.range)}</td>
      <td data-label="Alarm">${esc(t.alarm)}</td>
      <td data-label="Priority">${priBadge(t.pri)}</td>
      <td data-label="Modbus" class="mono"><span class="addr">${esc(t.addr)}</span>${copyChip(t.addr.split(/[–\s]/)[0], `Modbus address ${t.addr}`)}</td></tr>`).join('');
    renderTagFilters();
    applyTagFilter();
  }
  function renderTagFilters() {
    const subs = [...new Set(TAGS.map((t) => t.sub))];
    const radio = (name, v, label, checked) => `<label><input type="radio" name="${name}" value="${esc(v)}"${checked ? ' checked' : ''}><span>${esc(label)}</span></label>`;
    if (tagFilters.sub !== 'all' && !subs.includes(tagFilters.sub)) tagFilters.sub = 'all';
    $('#tagSubSeg').innerHTML = radio('tagSub', 'all', 'All', tagFilters.sub === 'all') + subs.map((x) => radio('tagSub', x, x, tagFilters.sub === x)).join('');
    $('#tagTypeSeg').innerHTML = ['all', 'AI', 'AO', 'DI', 'DO'].map((x) => radio('tagType', x, x === 'all' ? 'All' : x, tagFilters.type === x)).join('');
    fadeStrips();
  }
  function buildTags() {
    renderTags();
    $('#tagBody').addEventListener('click', (e) => {
      if (e.target.closest('.copy-chip')) return;
      const tr = e.target.closest('tr[data-i]'); if (!tr) return;
      selectTagRow(tr, true);
    });
  }
  let selectedRow = null;
  function selectTagRow(tr, open) {
    if (selectedRow) selectedRow.classList.remove('is-selected');
    selectedRow = tr; tr.classList.add('is-selected');
    if (open) inspectTag(TAGS[Number(tr.dataset.i)], tr);
  }
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise((resolve, reject) => {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy') ? resolve() : reject(); } catch (e) { reject(e); } finally { ta.remove(); }
    });
  }
  function visibleTags() {
    const terms = tagFilters.q.toLowerCase().split(/\s+/).filter(Boolean);
    return TAGS.filter((t) => (tagFilters.sub === 'all' || t.sub === tagFilters.sub) && (tagFilters.type === 'all' || t.type === tagFilters.type) && terms.every((w) => t.hay.includes(w)));
  }
  function applyTagFilter() {
    const vis = new Set(visibleTags());
    $$('#tagBody tr').forEach((tr) => { tr.hidden = !vis.has(TAGS[Number(tr.dataset.i)]); });
    const n = vis.size;
    $('#tagCount').textContent = `Showing ${n} of ${TAGS.length} tags`;
    $('#tagEmpty').hidden = n !== 0; $('#tagWrap').hidden = n === 0;
    if (selectedRow && selectedRow.hidden) { selectedRow.classList.remove('is-selected'); selectedRow = null; }
  }
  function resetTagFilters() {
    tagFilters.q = ''; tagFilters.sub = 'all'; tagFilters.type = 'all';
    $('#tagQ').value = '';
    $('input[name="tagSub"][value="all"]').checked = true; $('input[name="tagType"][value="all"]').checked = true;
    applyTagFilter();
  }
  function focusTag(name) {
    resetTagFilters();
    if (name.startsWith('sub:') || name.startsWith('type:')) {
      const [k, v] = name.split(/:(.*)/s);
      tagFilters[k] = v; const r = $(`input[name="${k === 'sub' ? 'tagSub' : 'tagType'}"]`+`[value="${v}"]`); if (r) r.checked = true;
      applyTagFilter(); window.scrollTo(0, 0); return;
    }
    const tr = document.getElementById(`tag-${name}`);
    if (tr) { tr.scrollIntoView({ block: 'center' }); flash(tr); }
  }
  function tagsCsv() {
    const cell = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = [['Tag', 'Description', 'Subsystem', 'Type', 'Range', 'Alarm / interlock', 'Priority', 'Modbus'].map(cell).join(',')];
    visibleTags().forEach((t) => rows.push([t.tag, t.desc, t.sub, t.type, t.range, t.alarm, PRI[t.pri] ? PRI[t.pri].name : 'None', t.addr].map(cell).join(',')));
    const blob = new Blob(['﻿' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'lpg-scada-io-tags.csv';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast(`Exported ${rows.length - 1} tags`);
  }
  function initTags() {
    buildTags();
    $('#tagQ').addEventListener('input', debounce((e) => { tagFilters.q = e.target.value; applyTagFilter(); }, 80));
    $('#tagSubSeg').addEventListener('change', (e) => { if (e.target.name === 'tagSub') { tagFilters.sub = e.target.value; applyTagFilter(); } });
    $('#tagTypeSeg').addEventListener('change', (e) => { if (e.target.name === 'tagType') { tagFilters.type = e.target.value; applyTagFilter(); } });
    $('#tagClear').addEventListener('click', resetTagFilters);
    $('#tagReset').addEventListener('click', resetTagFilters);
    $('#tagCsv').addEventListener('click', tagsCsv);
    initImporter();
  }

  /* ============================================================
   * 8. Field utilities
   * ============================================================ */
  const parseDec = (v) => {
    const s = String(v).trim().replace(/−/g, '-').replace(',', '.');
    if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return NaN;
    const n = parseFloat(s); return Number.isFinite(n) ? n : NaN;
  };
  const fmt = (n, d = 4) => (Number.isFinite(n) ? String(Number(n.toFixed(d))) : '—');
  function fieldError(input, errEl, msg) {
    if (msg) { input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', errEl.id); errEl.innerHTML = `${icon('warn')}<span>${esc(msg)}</span>`; errEl.hidden = false; }
    else { input.removeAttribute('aria-invalid'); input.removeAttribute('aria-describedby'); errEl.hidden = true; errEl.textContent = ''; }
  }

  function maStatus(mA) {
    if (mA < 3.6) return { cls: 'status-alarm', ic: 'trip', text: 'FAULT — below 3.6 mA: wire break, short or transmitter failure. Set fault bit and bad quality.' };
    if (mA < 3.8) return { cls: 'status-caution', ic: 'warn', text: 'Under-range — 3.6–3.8 mA: sensor saturated low. Quality uncertain.' };
    if (mA > 21) return { cls: 'status-alarm', ic: 'trip', text: 'FAULT — above 21 mA: short or transmitter failure. Set fault bit and bad quality.' };
    if (mA > 20.5) return { cls: 'status-caution', ic: 'warn', text: 'Over-range — 20.5–21 mA: sensor saturated high. Quality uncertain.' };
    return { cls: 'status-ok', ic: 'ok', text: 'Normal — in measuring range (3.8–20.5 mA)' };
  }
  function initScaler() {
    const el = { preset: $('#ma-preset'), unit: $('#ma-unit'), lrv: $('#ma-lrv'), urv: $('#ma-urv'), ma: $('#ma-ma'), pct: $('#ma-pct'), eu: $('#ma-eu'), rangeErr: $('#ma-range-err') };
    const errs = { ma: $('#ma-ma-err'), pct: $('#ma-pct-err'), eu: $('#ma-eu-err') };
    function range() {
      const lrv = parseDec(el.lrv.value), urv = parseDec(el.urv.value);
      let msg = '';
      if (Number.isNaN(lrv) || Number.isNaN(urv)) msg = 'Enter numeric LRV and URV values, for example 0 and 25.';
      else if (lrv === urv) msg = 'LRV and URV must be different so the span is not zero.';
      el.rangeErr.hidden = !msg; el.rangeErr.innerHTML = msg ? `${icon('warn')}<span>${esc(msg)}</span>` : '';
      [el.lrv, el.urv].forEach((i) => { if (msg) i.setAttribute('aria-invalid', 'true'); else i.removeAttribute('aria-invalid'); });
      return msg ? null : { lrv, urv };
    }
    function status(mA) {
      const st = maStatus(mA), box = $('#ma-status');
      box.className = `status-line ${st.cls}`; box.innerHTML = `${icon(st.ic, 'icon')}<span>${esc(st.text)}</span>`;
    }
    function table(r, unit) {
      $('#ma-th-eu').textContent = `Value (${unit || 'EU'})`;
      $('#ma-table').innerHTML = [0, 25, 50, 75, 100].map((p) => `<tr><td class="mono">${p} %</td><td class="mono">${fmt(4 + p * 0.16, 2)} mA</td><td class="mono">${fmt(r.lrv + (p / 100) * (r.urv - r.lrv), 4)}</td></tr>`).join('');
    }
    function update(src) {
      const unit = el.unit.value.trim();
      $('#ma-eu-unit').textContent = unit || 'EU';
      const r = range(); if (!r) return;
      table(r, unit);
      let mA = NaN;
      Object.values(errs).forEach((e) => { e.hidden = true; });
      [el.ma, el.pct, el.eu].forEach((i) => i.removeAttribute('aria-invalid'));
      const srcEl = el[src];
      const v = parseDec(srcEl.value);
      if (srcEl.value.trim() === '') { fieldError(srcEl, errs[src], 'This value is required.'); return; }
      if (Number.isNaN(v)) { fieldError(srcEl, errs[src], 'Enter a number, for example 12.5'); return; }
      if (src === 'ma') { if (v < 0 || v > 40) { fieldError(srcEl, errs.ma, 'Enter a current between 0 and 40 mA.'); return; } mA = v; }
      if (src === 'pct') { if (Math.abs(v) > 500) { fieldError(srcEl, errs.pct, 'Enter a percentage between −500 and 500.'); return; } mA = 4 + (v / 100) * 16; }
      if (src === 'eu') { mA = 4 + ((v - r.lrv) / (r.urv - r.lrv)) * 16; if (mA < 0 || mA > 40) { fieldError(srcEl, errs.eu, 'That value is too far outside the range to be a 4–20 mA signal.'); return; } }
      const pct = ((mA - 4) / 16) * 100, eu = r.lrv + (pct / 100) * (r.urv - r.lrv);
      if (src !== 'ma') el.ma.value = fmt(mA, 3);
      if (src !== 'pct') el.pct.value = fmt(pct, 3);
      if (src !== 'eu') el.eu.value = fmt(eu, 4);
      status(mA);
      $('#ma-counts').textContent = `${Math.round(((mA - 4) / 16) * 27648)} (0–27648 nominal)`;
      $('#ma-volts').textContent = `${fmt(mA * 0.25, 3)} V`;
    }
    ['ma', 'pct', 'eu'].forEach((k) => el[k].addEventListener('input', () => update(k)));
    ['lrv', 'urv', 'unit'].forEach((k) => el[k].addEventListener('input', () => { el.preset.value = ''; update('ma'); }));
    el.preset.addEventListener('change', () => {
      if (!el.preset.value) return;
      const [lo, hi, u] = el.preset.value.split('|');
      el.lrv.value = lo; el.urv.value = hi; el.unit.value = u; update('ma');
    });
    $('#maForm').addEventListener('submit', (e) => e.preventDefault());
    update('ma');
  }

  const WORD_BITS = ['RUN', 'FAULT', 'REMOTE', 'READY', 'ESD TRIP', 'BAD QUAL', 'ALARM', 'SHELVED', 'INTERLOCK', 'AUTO', 'OOS', 'COMMS FAIL', 'SPARE', 'SPARE', 'SPARE', 'SPARE'];
  function parseWord(s) {
    const t = String(s).trim();
    let n = NaN;
    if (/^0x[0-9a-f]+$/i.test(t)) n = parseInt(t.slice(2), 16);
    else if (/^0b[01]+$/i.test(t)) n = parseInt(t.slice(2), 2);
    else if (/^\d+$/.test(t)) n = parseInt(t, 10);
    return Number.isInteger(n) && n >= 0 && n <= 0xFFFF ? n : NaN;
  }
  const hex4 = (n) => `0x${n.toString(16).toUpperCase().padStart(4, '0')}`;
  const bin16 = (n) => n.toString(2).padStart(16, '0').replace(/(.{4})(?=.)/g, '$1 ');

  function initBits() {
    const input = $('#bt-val'), err = $('#bt-err'), host = $('#bt-bits');
    let value = parseWord(input.value) || 0;
    host.innerHTML = Array.from({ length: 16 }, (_, i) => 15 - i).map((b) => `<button type="button" class="bit" data-bit="${b}" aria-pressed="false" aria-label="Bit ${b} ${WORD_BITS[b]}"><span>${b}</span><small>${WORD_BITS[b]}</small></button>`).join('');
    function render() {
      $$('.bit', host).forEach((btn) => btn.setAttribute('aria-pressed', String(!!(value & (1 << Number(btn.dataset.bit))))));
      $('#bt-dec').textContent = String(value); $('#bt-hex').textContent = hex4(value); $('#bt-bin').textContent = bin16(value);
      const set = WORD_BITS.map((n, i) => (value & (1 << i) ? `b${i} ${n}` : null)).filter(Boolean);
      $('#bt-set').textContent = set.length ? set.join(' · ') : 'None';
    }
    input.addEventListener('input', () => {
      const n = parseWord(input.value);
      if (Number.isNaN(n)) { fieldError(input, err, 'Enter 0–65535 as decimal, 0x hex (for example 0x00A5) or 0b binary.'); return; }
      fieldError(input, err, ''); value = n; render();
    });
    host.addEventListener('click', (e) => {
      const b = e.target.closest('.bit'); if (!b) return;
      value ^= 1 << Number(b.dataset.bit); input.value = hex4(value); fieldError(input, err, ''); render();
    });
    render();

    const v = $('#mk-val'), m = $('#mk-mask'), merr = $('#mk-err');
    function mask() {
      const a = parseWord(v.value), b = parseWord(m.value);
      if (Number.isNaN(a) || Number.isNaN(b)) {
        merr.innerHTML = `${icon('warn')}<span>Enter both values as 0–65535 (decimal, 0x hex or 0b binary).</span>`; merr.hidden = false;
        [v, m].forEach((i) => { if (Number.isNaN(parseWord(i.value))) i.setAttribute('aria-invalid', 'true'); else i.removeAttribute('aria-invalid'); });
        return;
      }
      merr.hidden = true; [v, m].forEach((i) => i.removeAttribute('aria-invalid'));
      const show = (n) => `${hex4(n)} · ${n} · ${bin16(n)}`;
      $('#mk-and').textContent = show(a & b); $('#mk-or').textContent = show(a | b); $('#mk-xor').textContent = show(a ^ b);
      let shift = 0; if (b) { while (!((b >> shift) & 1)) shift++; }
      $('#mk-shift').textContent = `${(a & b) >> shift} (mask shifted right ${shift})`;
    }
    v.addEventListener('input', mask); m.addEventListener('input', mask); mask();
  }

  function initFloat() {
    const r1 = $('#fl-r1'), r2 = $('#fl-r2'), order = $('#fl-order'), err = $('#fl-err'), val = $('#fl-val');
    const PERM = { ABCD: [0, 1, 2, 3], CDAB: [2, 3, 0, 1], BADC: [1, 0, 3, 2], DCBA: [3, 2, 1, 0] };
    function decode() {
      const a = parseWord(r1.value), b = parseWord(r2.value);
      if (Number.isNaN(a) || Number.isNaN(b)) {
        err.innerHTML = `${icon('warn')}<span>Enter both registers as 0–65535 (decimal or 0x hex).</span>`; err.hidden = false;
        [r1, r2].forEach((i) => { if (Number.isNaN(parseWord(i.value))) i.setAttribute('aria-invalid', 'true'); else i.removeAttribute('aria-invalid'); });
        $('#fl-out').textContent = '—'; return;
      }
      err.hidden = true; [r1, r2].forEach((i) => i.removeAttribute('aria-invalid'));
      const stream = [a >> 8, a & 255, b >> 8, b & 255], p = PERM[order.value], dv = new DataView(new ArrayBuffer(4));
      p.forEach((src, i) => dv.setUint8(i, stream[src]));
      const f = dv.getFloat32(0, false);
      $('#fl-out').textContent = Number.isNaN(f) ? 'NaN (invalid float)' : (Number.isFinite(f) ? String(Number(f.toPrecision(7))) : (f > 0 ? '+Infinity' : '−Infinity'));
    }
    function encode() {
      const n = parseDec(val.value), out = $('#fl-regs');
      if (Number.isNaN(n)) { out.textContent = 'Enter a number'; val.setAttribute('aria-invalid', 'true'); return; }
      val.removeAttribute('aria-invalid');
      const dv = new DataView(new ArrayBuffer(4)); dv.setFloat32(0, n, false);
      const p = PERM[order.value], stream = [];
      p.forEach((src, i) => { stream[src] = dv.getUint8(i); });
      out.textContent = `${hex4((stream[0] << 8) | stream[1])}  ${hex4((stream[2] << 8) | stream[3])}  (${order.value})`;
    }
    [r1, r2, order].forEach((i) => i.addEventListener('input', () => { decode(); encode(); }));
    val.addEventListener('input', encode);
    decode(); encode();
  }

  const SEARCH_IDS_VIEWS = ['home', 'scope', 'architecture', 'io', 'logic', 'hmi', 'alarms', 'historian', 'testing', 'tools'];
  let searchIndex = null;
  function assignIds() {
    let n = 0;
    SEARCH_IDS_VIEWS.forEach((v) => {
      $$('h2,h3,h4,p,li,tr,dt,dd,caption', $(`#view-${v}`)).forEach((el) => { if (!el.id) el.id = `x${v.slice(0, 2)}${++n}`; });
    });
  }
  function buildIndex() {
    const idx = [];
    SEARCH_IDS_VIEWS.forEach((v) => {
      const view = $(`#view-${v}`); const vt = view.dataset.title.replace(/&amp;/g, '&');
      let heading = vt;
      $$('h2,h3,h4,p,li,tr,dt,dd,caption', view).forEach((el) => {
        if (el.closest('.view-nav, .banner, .hero .btn-row') || (el.tagName === 'LI' && el.querySelector('li'))) return;
        const text = el.textContent.replace(/\s+/g, ' ').trim();
        if (!text) return;
        const isHead = /^H[234]$/.test(el.tagName);
        if (isHead && el.tagName !== 'H2') heading = text;
        idx.push({ view: v, anchor: el.id, section: vt, title: isHead ? text : heading, text, lower: text.toLowerCase(), kind: isHead ? 'head' : 'text' });
      });
    });
    TAGS.forEach((t) => idx.push({ view: 'tags', anchor: t.tag, section: 'I/O tags', title: t.tag, text: `${t.tag} — ${t.desc} · ${t.type} · ${t.range} · ${t.alarm} · ${t.addr}`, lower: `${t.tag} ${t.hay}`.toLowerCase(), kind: 'tag' }));
    ALL_TASKS.forEach((t) => idx.push({ view: 'checklists', anchor: t.id, section: 'Checklists', title: t.phase.title, text: `${t.tag ? `[${t.tag}] ` : ''}${t.text}`, lower: `${t.tag} ${t.text} ${t.phase.title}`.toLowerCase(), kind: 'task' }));
    return idx;
  }
  function highlight(text, terms) {
    const re = new RegExp(`(${terms.map(reEsc).join('|')})`, 'gi');
    return text.split(re).map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join('');
  }
  function runSearch(q) {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!searchIndex) searchIndex = buildIndex();
    const hits = [];
    searchIndex.forEach((e) => {
      if (!terms.every((t) => e.lower.includes(t))) return;
      let s = 0;
      if (e.kind === 'head') s += 30; if (e.kind === 'tag') s += 15;
      terms.forEach((t) => {
        if (e.lower.startsWith(t)) s += 12;
        if (new RegExp(`(^|[^a-z0-9])${reEsc(t)}([^a-z0-9]|$)`).test(e.lower)) s += 6;
      });
      s -= Math.min(e.text.length / 150, 8);
      hits.push({ e, s });
    });
    hits.sort((a, b) => b.s - a.s);
    return { terms, hits: hits.slice(0, 40), total: hits.length };
  }
  function snippet(text, terms) {
    const low = text.toLowerCase(); let pos = Infinity;
    terms.forEach((t) => { const i = low.indexOf(t); if (i >= 0 && i < pos) pos = i; });
    const start = Math.max(0, (Number.isFinite(pos) ? pos : 0) - 50);
    const piece = text.slice(start, start + 170);
    return (start > 0 ? '…' : '') + piece + (start + 170 < text.length ? '…' : '');
  }
  /* ============================================================
   * 9. Dialogs as bottom sheets, command palette, global search
   * ============================================================ */
  const isMobile = () => window.matchMedia('(max-width: 767px)').matches;
  function closeDialog(d) {
    if (!d || !d.open || d.classList.contains('closing')) return;
    if (reducedMotion()) { d.close(); return; }
    d.classList.add('closing');
    setTimeout(() => { d.classList.remove('closing'); if (d.open) d.close(); }, 190);
  }
  function enableSheetDrag(d) {
    const targets = [$('.sheet-handle', d), $('.dlg-head', d)].filter(Boolean);
    targets.forEach((el) => {
      let y0 = 0, dy = 0, active = false;
      el.addEventListener('pointerdown', (e) => {
        if (!isMobile() || e.target.closest('button')) return;
        active = true; y0 = e.clientY; dy = 0; el.setPointerCapture(e.pointerId); d.style.transition = 'none';
      });
      el.addEventListener('pointermove', (e) => { if (!active) return; dy = Math.max(0, e.clientY - y0); d.style.transform = `translateY(${dy}px)`; });
      const end = () => { if (!active) return; active = false; d.style.transition = ''; d.style.transform = ''; if (dy > 90) closeDialog(d); };
      el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    });
  }
  function initDialogs() {
    $$('dialog').forEach((d) => {
      const handle = document.createElement('div'); handle.className = 'sheet-handle'; handle.setAttribute('aria-hidden', 'true');
      d.insertBefore(handle, d.firstChild);
      d.addEventListener('cancel', (e) => { e.preventDefault(); closeDialog(d); });
      d.addEventListener('click', (e) => { if (e.target === d) closeDialog(d); });
      $$('[data-close]', d).forEach((b) => b.addEventListener('click', () => closeDialog(d)));
      enableSheetDrag(d);
    });
  }

  function printSignoff() { buildSignoff(); document.body.classList.add('print-signoff'); setTimeout(() => window.print(), 30); }
  function printChecklist() { document.body.classList.remove('print-signoff'); window.print(); }

  const ACTIONS = [
    { title: 'Theme: Light', hint: 'Appearance', kw: 'light mode day appearance', icon: 'sun', run: () => setTheme('light') },
    { title: 'Theme: Dark', hint: 'Appearance', kw: 'dark mode night appearance', icon: 'moon', run: () => setTheme('dark') },
    { title: 'Theme: Field (sunlight / gloves)', hint: 'AAA contrast, 52 px targets', kw: 'field sunlight glove outdoor high contrast tablet', icon: 'field', run: () => setTheme('field') },
    { title: 'Theme: System', hint: 'Follow device setting', kw: 'system auto appearance', icon: 'auto', run: () => setTheme('system') },
    { title: 'Toggle keep screen awake', hint: 'Screen wake lock for loop checks', kw: 'wake lock awake sleep screen fat sat', icon: 'awake', run: () => setWake(!wakeWanted) },
    { title: 'Export checklist JSON backup', hint: 'Download progress and notes', kw: 'export backup download json', icon: 'download', run: exportChecklist },
    { title: 'Print commissioning sign-off report', hint: 'Phase status, open items, signatures', kw: 'print report sign-off signoff commissioning pdf', icon: 'print', run: printSignoff },
    { title: 'Print field checklist', hint: 'All tasks with tick boxes', kw: 'print checklist paper', icon: 'print', run: () => { location.hash = '#/checklists'; setTimeout(printChecklist, 80); } },
    { title: 'Continue last checklist task', hint: 'Jump to your next pending task', kw: 'continue resume next task checklist', icon: 'check', run: () => { const h = $('#contBtn').getAttribute('href'); location.hash = h; } },
    { title: 'Collapse / expand sidebar', hint: 'Desktop layout', kw: 'sidebar menu collapse expand', icon: 'chev', run: () => $('#collapseBtn').click() },
    { title: 'Install app / Add to Home Screen', hint: 'Offline app on this device', kw: 'install pwa home screen app', icon: 'install', run: () => $('#installBtn').click() }
  ];
  function gotoItems() {
    return VIEWS.map((v) => { const el = $(`#view-${v}`); return { title: el.dataset.title.replace(/&amp;/g, '&'), hint: 'Go to section', kw: v, icon: 'chev', href: `#/${v}` }; });
  }
  function initPalette() {
    const dlg = $('#paletteDialog'), input = $('#palInput'), list = $('#palList'), status = $('#palStatus');
    const isMac = /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);
    $('#cmdKbd').textContent = isMac ? '⌘ K' : 'Ctrl K';
    const GOTO = gotoItems();
    let flat = [], sel = 0;
    const row = (it, terms, i) => `<li role="option" class="pal-item" id="pal-${i}" data-i="${i}" aria-selected="false">${icon(it.icon || 'chev', 'icon')}<span class="pi-main"><span class="pi-title">${terms.length ? highlight(it.title, terms) : esc(it.title)}</span>${it.hint ? `<span class="pi-hint" style="display:block">${terms.length ? highlight(it.hint, terms) : esc(it.hint)}</span>` : ''}</span></li>`;
    function groupsFor(q) {
      const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
      if (!terms.length) return { terms, groups: [['Commands', ACTIONS], ['Go to', GOTO]] };
      const match = (it) => { const hay = `${it.title} ${it.kw || ''} ${it.hint || ''}`.toLowerCase(); return terms.every((t) => hay.includes(t)); };
      const groups = [['Commands', ACTIONS.filter(match)], ['Go to', GOTO.filter(match)]];
      const tagHits = TAGS.filter((t) => terms.every((w) => t.hay.includes(w))).slice(0, 8).map((t) => ({ title: t.tag, hint: `${t.desc} · ${t.type} · ${t.range}`, icon: 'io', href: `#/tags/${encodeURIComponent(t.tag)}` }));
      groups.push(['I/O tags', tagHits]);
      if (q.length >= 2) {
        const { hits } = runSearch(q);
        groups.push(['Guide and checklists', hits.filter(({ e }) => e.kind !== 'tag').slice(0, 12).map(({ e }) => ({ title: e.kind === 'task' ? e.text : e.title, hint: `${e.section} — ${snippet(e.text, terms)}`, icon: e.kind === 'task' ? 'check' : 'scope', href: `#/${e.view}/${encodeURIComponent(e.anchor)}` }))]);
      }
      return { terms, groups: groups.filter((g) => g[1].length) };
    }
    function render() {
      const { terms, groups } = groupsFor(input.value.trim());
      flat = []; let html = '';
      groups.forEach(([name, items]) => { html += `<li role="presentation" class="pal-group">${name}</li>`; items.forEach((it) => { html += row(it, terms, flat.length); flat.push(it); }); });
      list.innerHTML = html || '<li role="presentation" class="pal-group">No matches. Try a tag number, a section name or a command such as “export”.</li>';
      sel = 0; select(0, false);
      status.textContent = flat.length ? `${flat.length} result${flat.length === 1 ? '' : 's'}` : 'No results';
    }
    function select(i, scroll = true) {
      if (!flat.length) { input.setAttribute('aria-activedescendant', ''); return; }
      sel = (i + flat.length) % flat.length;
      $$('.pal-item', list).forEach((el) => el.setAttribute('aria-selected', String(Number(el.dataset.i) === sel)));
      const cur = $(`#pal-${sel}`, list); input.setAttribute('aria-activedescendant', `pal-${sel}`);
      if (scroll && cur) cur.scrollIntoView({ block: 'nearest' });
    }
    function run(i) {
      const it = flat[i]; if (!it) return;
      closeDialog(dlg);
      setTimeout(() => { if (it.href) { if (location.hash === it.href) route(); else location.hash = it.href; } else it.run(); }, reducedMotion() ? 0 : 120);
    }
    function open() { if (!dlg.open) dlg.showModal(); input.value = ''; render(); input.focus(); }
    $('#searchBtn').addEventListener('click', open);
    input.addEventListener('input', debounce(render, 60));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); select(sel + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); select(sel - 1); }
      else if (e.key === 'Home' && !input.value) { e.preventDefault(); select(0); }
      else if (e.key === 'Enter') { e.preventDefault(); run(sel); }
    });
    list.addEventListener('click', (e) => { const li = e.target.closest('.pal-item'); if (li) run(Number(li.dataset.i)); });
    list.addEventListener('pointermove', (e) => { const li = e.target.closest('.pal-item'); if (li && Number(li.dataset.i) !== sel) select(Number(li.dataset.i), false); });
    document.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || '') || e.target.isContentEditable;
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey)) { e.preventDefault(); if (dlg.open) input.focus(); else open(); }
      if (e.key === 'Escape') closeDrawer();
    });
  }

  /* ============================================================
   * 10. Diagram hotspots, inspector, zoom / pan
   * ============================================================ */
  const pumpTags = (x) => [`PT-1101${x}`, `PT-1102${x}`, `TT-1101${x}`, `TT-1102${x}`, `VT-1101${x}`, `JT-1101${x}`, `LSL-1101${x}`, `XS-1101${x}`, `XA-1101${x}`, `UA-1101${x}`, `HS-1101${x}`, `HS-1102${x}`];
  const NODES = {
    'net:dcs': { t: 'Refinery DCS / enterprise (L4)', d: 'Consumes a read-only subset of SCADA data for refinery-wide reporting.', tags: ['FT-3101', 'FQ-3101', 'LT-2101', 'PT-2101', 'XS-4101'], il: ['No control path from L4 into L2 or below', 'Data crosses the firewall pair over OPC UA with a whitelisted node set'], v: 'architecture', a: 'arch-62443' },
    'net:fw': { t: 'Firewall pair (HA)', d: 'IEC 62443 conduit between the SCADA zone, DMZ and enterprise.', tags: [], il: ['Deny by default; only documented flows allowed', 'Rule changes through MOC with the firewall rule matrix updated', 'Logs forwarded to the central collector'], v: 'architecture', a: 'arch-62443' },
    'net:dmz': { t: 'DMZ services (L3.5)', d: 'Brokered remote access, patch staging and historian replica.', tags: ['COM-HST1'], il: ['No direct enterprise-to-L2 sessions', 'Vendor remote sessions recorded and time-limited'], v: 'architecture', a: 'arch-62443' },
    'net:srvA': { t: 'SCADA server A (primary)', d: 'Runs the SCADA runtime, drivers and alarm engine. Paired with server B in hot standby.', tags: ['COM-SRV01', 'COM-NTP1', 'COM-PLC01'], il: ['Failover to server B within 30 s without losing alarms or history', 'Dedicated heartbeat link between A and B'], v: 'architecture', a: 'arch-components' },
    'net:srvB': { t: 'SCADA server B (hot standby)', d: 'Takes over automatically when server A or its heartbeat fails.', tags: ['COM-SRV02'], il: ['Tested by powering off the primary (FAT and SAT)', 'Same configuration revision as server A'], v: 'testing', a: 'test-redundancy' },
    'net:hist': { t: 'Historian', d: 'Archives process values, alarms and events; builds shift and daily reports.', tags: ['COM-HST1', 'FQ-3101'], il: ['Store-and-forward buffer of at least 72 h at the server', 'Archive classes per Section 07'], v: 'historian', a: 'hist-classes' },
    'net:hmi1': { t: 'Operator HMI 1', d: 'ISA-101 operator station with levels L1–L4. Interchangeable with HMI 2.', tags: [], il: ['Any one HMI can run the plant', 'Commands confirmed for hazardous actions'], v: 'hmi', a: 'hmi-levels' },
    'net:hmi2': { t: 'Operator HMI 2', d: 'Second operator station, identical configuration.', tags: [], il: ['Power-off test: remaining HMI keeps full control'], v: 'hmi', a: 'hmi-levels' },
    'net:ews': { t: 'Engineering workstation', d: 'Only node allowed to download configuration to servers and controllers.', tags: [], il: ['USB blocked, disk encrypted', 'Every download recorded in the audit trail'], v: 'architecture', a: 'arch-62443' },
    'net:sw': { t: 'L2 core switches (LAN A / B)', d: 'Redundant parallel networks so one failure never isolates the operators.', tags: ['COM-SW01', 'COM-UPS1', 'COM-UPS2'], il: ['PRP duplicates traffic on both LANs', 'UPS status shown as tags'], v: 'architecture', a: 'arch-components' },
    'net:ring': { t: 'Industrial Ethernet ring', d: 'Managed-switch ring linking controllers with dual uplinks to the L2 core.', tags: ['COM-SW01'], il: ['Ring-break recovery under 50 ms (MRP) or documented RSTP time', 'Ring-open alarm is High priority'], v: 'testing', a: 'test-redundancy' },
    'net:plc': { t: 'Pumping PLC (redundant CPU)', d: 'Executes pump sequencing, permissives and valve control; exposes diagnostics as tags.', tags: ['COM-PLC01', 'COM-PLC01R', 'COM-PLC01ST', 'HS-1102A', 'HS-1102B', 'FV-1101', 'FV-3101'], il: ['Bumpless CPU switchover', 'Start permissives enforced in the PLC, not SCADA', 'Pulse commands with feedback timeout'], v: 'logic', a: 'logic-seq' },
    'net:esd': { t: 'ESD PLC (SIL-rated)', d: 'Independent safety layer. SCADA only reads status, first-out and bypass flags.', tags: ['XS-4101', 'XS-4102', 'XS-4105', 'HS-4101', 'COM-ESD01', 'LSHH-2101', 'LSHH-2201'], il: ['Hardwired trips never depend on SCADA', 'Reset via approved handshake only', 'SIS bypass: indication, Critical alarm, time limit, log entry'], v: 'logic', a: 'logic-esd' },
    'net:fg': { t: 'Fire and gas controller', d: 'Gas and flame detection, voting and deluge/ESD actions.', tags: ['AT-4101', 'AT-4102', 'AT-4201', 'BE-4101', 'XA-4103', 'XV-4101', 'UA-4101', 'COM-FG01'], il: ['SCADA shows voting results, never recomputes them', 'Gas HH raises F&G and ESD actions'], v: 'logic', a: 'logic-gas' },
    'net:tgs': { t: 'Tank gauging system', d: 'Radar level and temperature gauging via Modbus.', tags: ['LT-2101', 'LT-2201', 'PT-2101', 'PT-2201', 'TT-2101', 'TT-2201', 'COM-TGS1'], il: ['Stale data detected after 5 s', 'Radar level compared with independent HH switch; mismatch above 3 % flagged'], v: 'logic', a: 'logic-storage' },
    'net:fc': { t: 'Flow computer (custody)', d: 'Master of export mass totals. SCADA reads and archives but never writes.', tags: ['FT-3101', 'DT-3101', 'TT-3101', 'PT-3101', 'FQ-3101', 'FY-3101', 'XS-3101', 'COM-FC01'], il: ['32-bit totals read atomically', 'Reset only by authorised role via the flow computer'], v: 'historian', a: 'hist-totals' },
    'net:fpumps': { t: 'Field: pumps P-101A/B', d: 'Duty/standby motors with suction and discharge instrumentation.', tags: [...pumpTags('A'), ...pumpTags('B'), 'FT-1101'], il: ['Low suction, high discharge, vibration and bearing temperature trips', 'Run feedback within 5 s of start'], v: 'logic', a: 'logic-seq' },
    'net:fesd': { t: 'Field: ESD valves', d: 'Tank inlet and outlet shutdown valves driven by hardwired ESD outputs.', tags: ['XV-2101', 'XV-2102', 'ZSC-2101', 'ZSC-2102'], il: ['De-energise to close', 'Position feedback must agree with command or raise an alarm'], v: 'logic', a: 'logic-esd' },
    'net:fgas': { t: 'Field: gas and flame detectors', d: 'LEL, H2S and UV/IR detectors wired to the F&G controller.', tags: ['AT-4101', 'AT-4102', 'AT-4201', 'BE-4101'], il: ['LEL alarm 20 %, HH 40 % baseline; confirm with F&G philosophy', 'Detector fault is a Diagnostic alarm'], v: 'logic', a: 'logic-gas' },
    'net:ftanks': { t: 'Field: tanks TK-201 / TK-202', d: 'Sphere and bullet with radar gauges, pressure, temperature and independent HH level switches.', tags: ['LT-2*', 'LSHH-*', 'PT-2*', 'TT-2*', 'LSH-2103'], il: ['HH level hardwired to ESD', 'Fill-limit alarms LL 5 %, L 10 %, H 85 %, HH 90 %'], v: 'logic', a: 'logic-storage' },
    'net:fmeter': { t: 'Field: metering skid', d: 'Coriolis meter with density, temperature and pressure compensation.', tags: ['FT-3101', 'DT-3101', 'TT-3101', 'PT-3101'], il: ['Meter data feeds the flow computer first, SCADA second'], v: 'historian', a: 'hist-totals' },
    'pump:esd': { t: 'ESD PLC (SIL)', d: 'Closes tank valves and trips pump MCCs through hardwired outputs.', tags: ['XS-4101', 'XS-4102', 'XS-4105', 'HS-4101', 'XV-2101', 'XV-2102', 'LSHH-2101'], il: ['Independent of SCADA and the pumping PLC', 'SCADA displays status and first-out only'], v: 'logic', a: 'logic-esd' },
    'pump:plc': { t: 'Pumping PLC', d: 'Sequences duty/standby pumps, controls min-flow and export valves.', tags: ['HS-1102A', 'HS-1102B', 'FV-1101', 'FV-3101', 'COM-PLC01'], il: ['Permissives: no ESD, MCC ready, suction valve open, suction pressure above minimum', 'Low flow for 30 s trips the pump and opens FV-1101'], v: 'logic', a: 'logic-seq' },
    'pump:scada': { t: 'SCADA / HMI', d: 'Operator interface, alarms, trends and reports.', tags: ['COM-SRV01', 'COM-SRV02', 'COM-PLC01'], il: ['Soft interlock prompts guide the operator; the PLC enforces'], v: 'hmi', a: 'hmi-levels' },
    'pump:tk201': { t: 'TK-201 sphere', d: 'Main LPG storage. Level, pressure and temperature monitored; independent HH switch to ESD.', tags: ['LT-2101', 'LSHH-2101', 'PT-2101', 'TT-2101', 'LSH-2103', 'XV-2101', 'XV-2102', 'ZSC-2101', 'ZSC-2102'], il: ['LL 5 % · L 10 % · H 85 % · HH 90 %', 'Vapour pressure H 15 · HH 17 barg'], v: 'logic', a: 'logic-storage' },
    'pump:tk202': { t: 'TK-202 bullet', d: 'Secondary storage feeding the same suction header.', tags: ['LT-2201', 'LSHH-2201', 'PT-2201', 'TT-2201'], il: ['Same fill limits and hardwired HH trip philosophy as TK-201'], v: 'logic', a: 'logic-storage' },
    'pump:xv2101': { t: 'XV-2101 inlet ESD valve', d: 'Receipt isolation valve on TK-201.', tags: ['XV-2101', 'ZSC-2101'], il: ['Closes on ESD or tank HH', 'Travel timeout 45 s raises a Medium alarm'], v: 'logic', a: 'logic-esd' },
    'pump:xv2102': { t: 'XV-2102 outlet ESD valve', d: 'Suction isolation valve to the pumps.', tags: ['XV-2102', 'ZSC-2102'], il: ['Closed with a pump running trips that pump', 'Closes on ESD'], v: 'logic', a: 'logic-esd' },
    'pump:pumpA': { t: 'Pump P-101A (duty)', d: 'Centrifugal LPG pump with MCC, seal pot and condition monitoring.', tags: pumpTags('A'), il: ['Trips: suction LL 3.0 barg, discharge HH 34 barg, vibration HH 11.2 mm/s, bearing HH 95 °C', 'Sub-cooling margin at least 0.5 bar over vapour pressure'], v: 'logic', a: 'logic-npsh' },
    'pump:pumpB': { t: 'Pump P-101B (standby)', d: 'Standby pump that takes over on duty trip or manual changeover.', tags: pumpTags('B'), il: ['Auto start on duty trip, with repeat-changeover lockout', 'Same permissives and trips as P-101A'], v: 'logic', a: 'logic-seq' },
    'pump:xv1101A': { t: 'XV-1101A discharge MOV', d: 'Discharge motor-operated valve for pump A.', tags: ['XV-1101A', 'ZSO-1101A'], il: ['Opens after the pump is running', 'Closes on pump stop or trip', 'Travel timeout 60 s'], v: 'logic', a: 'logic-seq' },
    'pump:xv1101B': { t: 'XV-1101B discharge MOV', d: 'Discharge motor-operated valve for pump B.', tags: ['XV-1101B', 'ZSO-1101B'], il: ['Opens after the pump is running', 'Closes on pump stop or trip', 'Travel timeout 60 s'], v: 'logic', a: 'logic-seq' },
    'pump:fv1101': { t: 'FV-1101 minimum-flow valve', d: 'Recirculation valve protecting the running pump at low flow.', tags: ['FV-1101', 'FT-1101'], il: ['Open before start; closes above minimum flow plus hysteresis', 'Fails open'], v: 'logic', a: 'logic-seq' },
    'pump:ft3101': { t: 'FT-3101 Coriolis meter', d: 'Mass flow, density and temperature of the exported LPG.', tags: ['FT-3101', 'DT-3101', 'TT-3101', 'FQ-3101', 'FY-3101'], il: ['Flow computer is the totaliser master', 'Density deviation from lab above 2 % raises an advisory'], v: 'historian', a: 'hist-totals' },
    'pump:fv3101': { t: 'FV-3101 export control valve', d: 'Throttles export flow to the loading or pipeline.', tags: ['FV-3101'], il: ['Position deviation above 5 % raises an alarm', 'Output read-back compared with command'], v: 'logic', a: 'logic-seq' },
    'pump:lt2101': { t: 'LT-2101 radar level', d: 'TK-201 liquid level.', tags: ['LT-2101'], il: ['LL 875 · L 1750 · H 14875 · HH 15750 mm', 'Compared with LSHH-2101'], v: 'logic', a: 'logic-storage' },
    'pump:pt2101': { t: 'PT-2101 vapour pressure', d: 'TK-201 vapour space pressure.', tags: ['PT-2101'], il: ['H 15 · HH 17 barg; relief set pressure is the hard limit'], v: 'logic', a: 'logic-storage' },
    'pump:lshh2101': { t: 'LSHH-2101 high-high level switch', d: 'Independent hardwired trip for TK-201.', tags: ['LSHH-2101'], il: ['Hardwired to ESD', 'SCADA indicates and logs only'], v: 'logic', a: 'logic-esd' },
    'pump:pt1101A': { t: 'PT-1101A suction pressure', d: 'Pump A suction pressure used for permissives and sub-cooling margin.', tags: ['PT-1101A', 'TT-1101A'], il: ['LL 3.0 barg trips pump A', 'Margin = suction pressure (abs) − vapour pressure at TT-1101A'], v: 'logic', a: 'logic-npsh' },
    'pump:pt1101B': { t: 'PT-1101B suction pressure', d: 'Pump B suction pressure.', tags: ['PT-1101B', 'TT-1101B'], il: ['LL 3.0 barg trips pump B'], v: 'logic', a: 'logic-npsh' },
    'pump:pt1102A': { t: 'PT-1102A discharge pressure', d: 'Pump A discharge pressure.', tags: ['PT-1102A'], il: ['HH 34 barg trips pump A'], v: 'logic', a: 'logic-seq' },
    'pump:pt1102B': { t: 'PT-1102B discharge pressure', d: 'Pump B discharge pressure.', tags: ['PT-1102B'], il: ['HH 34 barg trips pump B'], v: 'logic', a: 'logic-seq' },
    'pump:vttt': { t: 'Pump vibration and bearing temperature', d: 'Condition monitoring for the running pump.', tags: ['VT-1101A', 'VT-1101B', 'TT-1102A', 'TT-1102B', 'JT-1101A', 'JT-1101B'], il: ['Vibration HH 11.2 mm/s and bearing HH 95 °C trip the pump', 'Cavitation signature: rising vibration with falling discharge pressure'], v: 'logic', a: 'logic-npsh' },
    'pump:pt3101': { t: 'PT-3101 meter pressure', d: 'Pressure at the metering skid.', tags: ['PT-3101'], il: ['L 10 · H 32 barg'], v: 'historian', a: 'hist-totals' },
    'pump:at4101': { t: 'AT-4101 LEL detector', d: 'Combustible gas detector in the pump area, wired to F&G.', tags: ['AT-4101', 'AT-4201', 'XA-4103'], il: ['H 20 % · HH 40 % LEL baseline', 'F&G voting and actions; SCADA displays only'], v: 'logic', a: 'logic-gas' }
  };
  let inspectOpener = null;
  const RAIL_VIEWS = ['tags', 'architecture', 'logic'];
  const currentView = () => document.body.dataset.view || 'home';
  const railActive = () => window.matchMedia('(min-width: 1024px)').matches && RAIL_VIEWS.includes(currentView());
  function showInspector(title, html, opener) {
    inspectOpener = opener || null;
    if (railActive()) {
      $('#railTitle').textContent = title; $('#railBody').innerHTML = html; $('#railBody').scrollTop = 0;
      renderPins(); return;
    }
    $('#inspTitle').textContent = title; $('#inspBody').innerHTML = html;
    const d = $('#inspectDialog'); if (!d.open) d.showModal();
    $('#inspBody').scrollTop = 0; renderPins();
  }
  const pinBtn = (k, id, label) => `<button type="button" class="btn pin-btn" data-pin="${k}:${esc(id)}" aria-pressed="false" aria-label="Pin ${esc(label)} to the shift tray">${icon('star')}<span class="pin-label">Pin</span></button>`;
  function linkedNodes(tag) {
    return Object.keys(NODES).filter((id) => matchTags(NODES[id].tags).some((t) => t.tag === tag));
  }
  function inspectTag(t, opener) {
    const nodes = linkedNodes(t.tag);
    const html = `<p>${esc(t.desc)}</p>
      <div class="btn-row">${pinBtn('tag', t.tag, t.tag)}<a class="btn" href="#/tags/${encodeURIComponent(t.tag)}">Show in matrix</a></div>
      <dl class="kv">
        <div><dt>Tag</dt><dd class="mono">${esc(t.tag)} ${copyChip(t.tag, `tag ${t.tag}`)}</dd></div>
        <div><dt>Subsystem · type</dt><dd>${esc(t.sub)} · ${esc(t.type)}</dd></div>
        <div><dt>Range / state</dt><dd class="mono">${esc(t.range)}</dd></div>
        <div><dt>Alarm / interlock</dt><dd>${esc(t.alarm)}</dd></div>
        <div><dt>Priority</dt><dd>${priBadge(t.pri)}</dd></div>
        <div><dt>Modbus</dt><dd class="mono">${esc(t.addr)} ${copyChip(t.addr.split(/[–\s]/)[0], `Modbus address ${t.addr}`)}</dd></div>
      </dl>
      <h3>Appears on diagrams (${nodes.length})</h3>
      ${nodes.length ? `<ul class="insp-tags">${nodes.slice(0, 12).map((id) => `<li><button type="button" class="insp-tag" data-node-open="${id}"><span class="t">${esc(NODES[id].t)}</span><span class="m">${id.startsWith('net:') ? 'Architecture diagram' : 'Pumping diagram'}</span></button></li>`).join('')}</ul>` : '<p class="caption">Not linked to a diagram node.</p>'}`;
    showInspector(t.tag, html, opener);
  }
  function inspect(id, opener) {
    const n = NODES[id]; if (!n) return;
    $$('.hit.is-selected').forEach((h) => h.classList.remove('is-selected'));
    if (opener && opener.classList) opener.classList.add('is-selected');
    const tags = matchTags(n.tags);
    const html = `<p>${esc(n.d)}</p>
      <div class="btn-row">${pinBtn('node', id, n.t)}</div>
      <h3>Linked I/O tags (${tags.length})</h3>
      ${tags.length ? `<ul class="insp-tags">${tags.map((t) => `<li><a class="insp-tag" href="#/tags/${encodeURIComponent(t.tag)}"><span class="t">${esc(t.tag)}</span><span class="m">${esc(t.desc)} · ${t.type} · ${esc(t.range)}${PRI[t.pri] ? ' · ' + PRI[t.pri].name : ''}</span><span class="m">${esc(t.alarm)} · ${esc(t.addr)}</span></a></li>`).join('')}</ul>` : '<p class="caption">No I/O tags — this is infrastructure or a network element.</p>'}
      <h3>Interlocks and rules</h3><ul>${n.il.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <p><a href="#/${n.v}/${n.a}">Read the guide section →</a></p>`;
    showInspector(n.t, html, opener);
  }
  function matchTags(patterns) {
    const out = [];
    patterns.forEach((p) => {
      const star = p.endsWith('*'), key = star ? p.slice(0, -1) : p;
      TAGS.forEach((t) => { if ((star ? t.tag.startsWith(key) : t.tag === key) && !out.includes(t)) out.push(t); });
    });
    return out;
  }
  function initInspector() {
    const d = $('#inspectDialog');
    d.addEventListener('close', () => { $$('.hit.is-selected').forEach((h) => h.classList.remove('is-selected')); if (inspectOpener && document.contains(inspectOpener)) inspectOpener.focus({ preventScroll: true }); });
    $('#inspBody').addEventListener('click', (e) => { if (e.target.closest('a')) { inspectOpener = null; closeDialog(d); } });
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-node-open]'); if (!b) return;
      inspect(b.dataset.nodeOpen, null);
    });
    document.addEventListener('keydown', (e) => {
      const h = e.target.closest && e.target.closest('.hit');
      if (h && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); inspect(h.dataset.node, h); }
    });
  }
  function initZoom() {
    $$('.diagram-wrap').forEach((wrap) => {
      const svg = $('svg', wrap); if (!svg) return;
      const vb = svg.getAttribute('viewBox').split(/\s+/).map(Number), W = vb[2], H = vb[3];
      const box = document.createElement('div'); box.className = 'diagram-box';
      wrap.parentNode.insertBefore(box, wrap); box.appendChild(wrap);
      const tools = document.createElement('div'); tools.className = 'diagram-tools'; tools.setAttribute('role', 'toolbar'); tools.setAttribute('aria-label', 'Diagram zoom and pan');
      tools.innerHTML = `<button type="button" class="icon-btn" data-z="out" aria-label="Zoom out">${icon('zoom-out', 'icon')}</button><span class="zoom-level" aria-hidden="true">100%</span><button type="button" class="icon-btn" data-z="in" aria-label="Zoom in">${icon('zoom-in', 'icon')}</button><button type="button" class="icon-btn" data-z="reset" aria-label="Reset zoom">${icon('reset', 'icon')}</button>`;
      box.insertBefore(tools, wrap);
      let sc = 1, x = 0, y = 0;
      const apply = () => {
        const w = W / sc, h = H / sc;
        x = Math.min(Math.max(0, x), W - w); y = Math.min(Math.max(0, y), H - h);
        svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
        wrap.classList.toggle('is-zoomed', sc > 1.01);
        $('.zoom-level', tools).textContent = `${Math.round(sc * 100)}%`;
        wrap.setAttribute('aria-label', `${wrap.getAttribute('aria-label').replace(/ \(zoom \d+%\)$/, '')}${sc > 1.01 ? ` (zoom ${Math.round(sc * 100)}%)` : ''}`);
      };
      const zoomTo = (ns, fx = 0.5, fy = 0.5) => {
        ns = Math.min(4, Math.max(1, ns));
        const w0 = W / sc, h0 = H / sc, cx = x + w0 * fx, cy = y + h0 * fy;
        sc = ns; const w = W / sc, h = H / sc; x = cx - w * fx; y = cy - h * fy; apply();
      };
      tools.addEventListener('click', (e) => {
        const b = e.target.closest('[data-z]'); if (!b) return;
        if (b.dataset.z === 'in') zoomTo(sc * 1.5); else if (b.dataset.z === 'out') zoomTo(sc / 1.5); else { sc = 1; x = 0; y = 0; apply(); }
        announce(`Diagram zoom ${Math.round(sc * 100)} percent`);
      });
      wrap.addEventListener('wheel', (e) => {
        if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault();
        const r = svg.getBoundingClientRect(); zoomTo(sc * (e.deltaY < 0 ? 1.15 : 1 / 1.15), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      }, { passive: false });
      wrap.addEventListener('keydown', (e) => {
        if (e.target.closest('.hit') && !['+', '=', '-', '0'].includes(e.key) && !e.key.startsWith('Arrow')) return;
        const step = (W / sc) * 0.1;
        if (e.key === '+' || e.key === '=') { zoomTo(sc * 1.5); e.preventDefault(); }
        else if (e.key === '-') { zoomTo(sc / 1.5); e.preventDefault(); }
        else if (e.key === '0') { sc = 1; x = 0; y = 0; apply(); e.preventDefault(); }
        else if (sc > 1.01 && e.key.startsWith('Arrow')) { if (e.key === 'ArrowLeft') x -= step; if (e.key === 'ArrowRight') x += step; if (e.key === 'ArrowUp') y -= step; if (e.key === 'ArrowDown') y += step; apply(); e.preventDefault(); }
      });
      // pointer pan + pinch
      const pts = new Map(); let moved = false, startDist = 0, startSc = 1, last = null, captured = false;
      wrap.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = false; captured = false; last = { x: e.clientX, y: e.clientY }; if (pts.size === 2) { const [a, b] = [...pts.values()]; startDist = Math.hypot(a.x - b.x, a.y - b.y); startSc = sc; } });
      wrap.addEventListener('pointermove', (e) => {
        if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const r = svg.getBoundingClientRect();
        if (pts.size === 2) {
          const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y); moved = true;
          if (startDist) zoomTo(startSc * (d / startDist), ((a.x + b.x) / 2 - r.left) / r.width, ((a.y + b.y) / 2 - r.top) / r.height); return;
        }
        if (sc <= 1.01) return;
        const dx = e.clientX - last.x, dy = e.clientY - last.y;
        if (!moved && Math.hypot(dx, dy) < 5) return;
        moved = true; if (!captured) { wrap.setPointerCapture(e.pointerId); captured = true; wrap.classList.add('dragging'); }
        x -= dx * (W / sc) / r.width; y -= dy * (H / sc) / r.height; last = { x: e.clientX, y: e.clientY }; apply();
      });
      const up = (e) => { pts.delete(e.pointerId); wrap.classList.remove('dragging'); startDist = 0; };
      wrap.addEventListener('pointerup', up); wrap.addEventListener('pointercancel', up);
      wrap.addEventListener('click', (e) => {
        const h = e.target.closest('.hit'); if (!h) return;
        if (moved) { moved = false; return; }
        inspect(h.dataset.node, h);
      });
    });
  }


  /* ============================================================
   * 11. Screen Wake Lock
   * ============================================================ */
  let wakeSentinel = null, wakeWanted = false;
  const wakeSupported = 'wakeLock' in navigator;
  function renderWake() {
    $$('[data-wake-toggle]').forEach((b) => { b.setAttribute('aria-pressed', String(wakeWanted)); b.disabled = !wakeSupported; });
    $$('[data-wake-state]').forEach((e) => { e.textContent = !wakeSupported ? 'N/A' : (wakeWanted ? 'ON' : 'OFF'); });
    $$('[data-wake-hint]').forEach((e) => { if (!wakeSupported) e.textContent = 'Keep awake is not supported by this browser. Use the device display timeout setting instead.'; else if (e.dataset.wakeHint === undefined || e.textContent === '') e.textContent = 'Holds the display on during live FAT/SAT loop checks.'; });
    const pill = $('#wakePill'); if (pill) pill.hidden = !wakeWanted;
  }
  async function acquireWake() {
    try {
      wakeSentinel = await navigator.wakeLock.request('screen');
      wakeSentinel.addEventListener('release', () => { wakeSentinel = null; });
      return true;
    } catch (e) { wakeSentinel = null; return false; }
  }
  async function setWake(on) {
    if (!wakeSupported) { toast('Keep awake is not supported on this browser'); return; }
    wakeWanted = on;
    if (on) {
      const ok = await acquireWake();
      if (!ok) { wakeWanted = false; toast('Could not keep the screen awake. Check battery saver or permissions.'); }
    } else if (wakeSentinel) { try { await wakeSentinel.release(); } catch (e) { /* already released */ } wakeSentinel = null; }
    renderWake(); announce(wakeWanted ? 'Screen will stay awake' : 'Screen can sleep again');
    if (wakeWanted) toast('Screen will stay awake'); else if (!on) toast('Keep awake off');
  }
  function initWake() {
    $$('[data-wake-toggle]').forEach((b) => b.addEventListener('click', () => setWake(!wakeWanted)));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && wakeWanted && !wakeSentinel) acquireWake().then((ok) => { if (!ok) { wakeWanted = false; } renderWake(); }); });
    renderWake();
  }

  /* ============================================================
   * 13. Commissioning sign-off summary (print)
   * ============================================================ */
  function buildSignoff() {
    const c = counts(), now = new Date();
    const status = (d, t) => (d === t ? 'Complete' : (d === 0 ? 'Not started' : 'In progress'));
    const phaseRows = PHASES.map((p) => { const d = p.items.filter((t) => state.checks[t.id]).length; return `<tr><td>${esc(p.title)}</td><td>${d}</td><td>${p.items.length}</td><td>${Math.round((d / p.items.length) * 100)}%</td><td class="so-status">${status(d, p.items.length)}</td></tr>`; }).join('');
    const stages = [['FAT', 'Factory acceptance'], ['IFAT', 'Integrated FAT on site'], ['SAT', 'Site acceptance'], ['HO', 'Handover']].map(([k, n]) => {
      const items = ALL_TASKS.filter((t) => t.tag === k), d = items.filter((t) => state.checks[t.id]).length;
      return `<tr><td>${k} — ${n}</td><td>${d}</td><td>${items.length}</td><td class="so-status">${status(d, items.length)}</td></tr>`;
    }).join('');
    const open = PHASES.map((p) => { const pend = p.items.filter((t) => !state.checks[t.id]); return pend.length ? `<h3 style="font-size:10.5pt;margin:3mm 0 1mm">${esc(p.title)} — ${pend.length} open</h3><ul class="so-open">${pend.map((t) => `<li>☐ ${t.tag ? `[${t.tag}] ` : ''}${esc(t.text)}</li>`).join('')}</ul>` : ''; }).join('') || '<p>No open items.</p>';
    const notes = ALL_TASKS.filter((t) => state.notes[t.id]);
    const noteRows = notes.length ? `<table><thead><tr><th>Task</th><th>Note</th></tr></thead><tbody>${notes.map((t) => `<tr><td>${esc(t.id.toUpperCase())} — ${esc(t.text)}</td><td>${esc(state.notes[t.id])}</td></tr>`).join('')}</tbody></table>` : '<p>No notes recorded.</p>';
    const roles = ['SCADA Engineer (contractor)', 'Commissioning Manager', 'Client Representative — Turkmenbasi Refinery', 'Operations / HSE Representative'];
    $('#signoff').innerHTML = `
      <h1>Commissioning Sign-Off Summary</h1>
      <p><strong>2026 LPG Pumping and Monitoring System</strong> — SCADA · Client: Turkmenbasi Refinery</p>
      <div class="so-meta"><b>Generated</b><span>${esc(now.toLocaleString())}</span><b>Overall</b><span>${c.done} of ${c.total} tasks (${c.pct}%)</span><b>Readiness</b><span class="so-status">${c.done === c.total ? 'ALL TASKS COMPLETE' : `NOT COMPLETE — ${c.total - c.done} OPEN ITEMS`}</span><b>Source</b><span>Engineer checklist on this device, guide v1.1.0</span></div>
      <h2>1. Phase status</h2><table><thead><tr><th>Phase</th><th>Done</th><th>Total</th><th>%</th><th>Status</th></tr></thead><tbody>${phaseRows}</tbody></table>
      <h2>2. Test and handover stages</h2><table><thead><tr><th>Stage</th><th>Done</th><th>Total</th><th>Status</th></tr></thead><tbody>${stages}</tbody></table>
      <h2>3. Open items</h2>${open}
      <h2>4. Notes recorded</h2>${noteRows}
      <h2>5. FAT / SAT punchlist</h2>${punchSignoff()}
      <h2>6. Sign-off</h2>
      <div class="so-sign">${roles.map((r) => `<div><strong>${esc(r)}</strong><br>Name:<br>Signature:<br>Date:</div>`).join('')}</div>
      <p class="so-note">This summary reflects self-reported checklist status. Attach the signed FAT, IFAT and SAT records, loop-check sheets and the closed punchlist to the handover dossier.</p>`;
  }

  /* ============================================================
   * 12. PWA: service worker, install, connectivity
   * ============================================================ */
  let deferredPrompt = null, swRequestedReload = false, swReg = null;
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  function showUpdateToast(worker) {
    toast('New version available', { persistent: true, label: 'Reload', action: () => { swRequestedReload = true; worker.postMessage({ type: 'SKIP_WAITING' }); } });
  }
  function initSW() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').then((reg) => {
        swReg = reg;
        if (reg.waiting && navigator.serviceWorker.controller) showUpdateToast(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing; if (!nw) return;
          nw.addEventListener('statechange', () => { if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdateToast(nw); });
        });
        setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
      }).catch(() => {});
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (swRequestedReload) location.reload(); });
    });
  }
  function initInstall() {
    const banner = $('#installBanner'), btnSide = $('#installBtn'), btnNow = $('#installNow');
    if (isStandalone()) { btnSide.hidden = true; return; }
    async function promptInstall() {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        try { await deferredPrompt.userChoice; } catch (e) { /* ignore */ }
        deferredPrompt = null; banner.hidden = true;
      } else { $('#installDialog').showModal(); }
    }
    btnSide.addEventListener('click', promptInstall);
    btnNow.addEventListener('click', promptInstall);
    $('#iosHelpBtn').addEventListener('click', () => $('#installDialog').showModal());
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault(); deferredPrompt = e;
      if (!state.installDismissed) banner.hidden = false;
    });
    window.addEventListener('appinstalled', () => { banner.hidden = true; btnSide.hidden = true; deferredPrompt = null; toast('App installed'); });
    if (isIOS() && !state.installDismissed) {
      $('p', banner).innerHTML = '<strong>Add to Home Screen</strong> in Safari for a full-screen app that works offline.';
      btnNow.textContent = 'Show steps'; banner.hidden = false;
    }
  }
  function initConnectivity() {
    const pill = $('#netStatus'), text = $('#netText');
    let first = true;
    function update() {
      const on = navigator.onLine;
      pill.classList.toggle('is-offline', !on);
      text.textContent = on ? 'Online' : 'Offline';
      pill.setAttribute('aria-label', on ? 'Online' : 'Offline — using saved copy');
      if (!first) toast(on ? 'Back online' : 'You are offline. Everything you opened still works.');
      first = false;
    }
    window.addEventListener('online', update); window.addEventListener('offline', update);
    update();
  }

  /* ============================================================
   * 15. v1.2.0 — density, pins, copy chips, importer, punchlist,
   *     C&E matrix, glossary popovers, diagnostics, shortcuts
   * ============================================================ */
  const APP_VERSION = 'v1.2.0';

  /* ---------- density (independent of theme) ---------- */
  function applyDensity(d) {
    const root = document.documentElement;
    if (d === 'compact' || d === 'field') root.setAttribute('data-density', d); else root.removeAttribute('data-density');
    $$('input[name="density"]').forEach((r) => { r.checked = r.value === (d === 'compact' || d === 'field' ? d : 'standard'); });
  }
  function setDensity(d) { state.density = d; save(); applyDensity(d); }

  /* ---------- pinned "Active shift" tray ---------- */
  const PIN_MAX = 24;
  function pinValid(k, id) {
    if (k === 'tag') return TAGS.some((t) => t.tag === id);
    if (k === 'node') return !!NODES[id];
    if (k === 'phase') return PHASES.some((p) => p.id === id);
    return false;
  }
  function pinInfo(p) {
    if (p.k === 'tag') { const t = TAGS.find((x) => x.tag === p.id); return t ? { kind: 'Tag', label: t.tag, sub: t.desc, href: `#/tags/${encodeURIComponent(t.tag)}` } : null; }
    if (p.k === 'node') { const n = NODES[p.id]; return n ? { kind: 'Node', label: n.t, sub: '', node: p.id } : null; }
    const ph = PHASES.find((x) => x.id === p.id);
    if (!ph) return null;
    const d = ph.items.filter((t) => state.checks[t.id]).length;
    return { kind: 'Phase', label: ph.title.replace(/^Phase \d+ · /, ''), sub: `${d}/${ph.items.length} done`, href: `#/checklists/ph-${ph.id}` };
  }
  const isPinned = (k, id) => state.pins.some((p) => p.k === k && p.id === id);
  function togglePin(k, id) {
    const i = state.pins.findIndex((p) => p.k === k && p.id === id);
    if (i >= 0) { state.pins.splice(i, 1); toast('Unpinned'); }
    else {
      if (!pinValid(k, id)) return;
      if (state.pins.length >= PIN_MAX) { toast(`Tray is full (${PIN_MAX}). Unpin something first.`); return; }
      state.pins.unshift({ k, id }); toast('Pinned to the shift tray');
    }
    save(); renderTray();
  }
  function renderTray() {
    state.pins = state.pins.filter((p) => pinValid(p.k, p.id));
    const items = state.pins.map((p) => ({ p, info: pinInfo(p) })).filter((x) => x.info);
    const body = (x) => x.info.node
      ? `<button type="button" class="tray-item" data-node-open="${esc(x.info.node)}"><span class="ti-kind">${x.info.kind}</span><span class="ti-label">${esc(x.info.label)}</span></button>`
      : `<a class="tray-item" href="${x.info.href}"><span class="ti-kind">${x.info.kind}</span><span class="ti-label">${esc(x.info.label)}</span>${x.info.sub ? `<span class="ti-sub">${esc(x.info.sub)}</span>` : ''}</a>`;
    const list = $('#trayList');
    if (list) {
      list.innerHTML = items.map((x) => `<li>${body(x)}<button type="button" class="icon-btn" data-pin="${x.p.k}:${esc(x.p.id)}" aria-label="Unpin ${esc(x.info.label)}">${icon('x', 'icon')}</button></li>`).join('');
      $('#trayCount').textContent = String(items.length); $('#trayEmpty').hidden = items.length > 0;
    }
    const side = $('#sideTray');
    if (side) {
      side.innerHTML = items.slice(0, 8).map((x) => `<li>${x.info.node
        ? `<button type="button" class="nav-link" data-node-open="${esc(x.info.node)}">${icon('star')}<span class="nav-label">${esc(x.info.label)}</span></button>`
        : `<a class="nav-link" href="${x.info.href}">${icon('star')}<span class="nav-label">${esc(x.info.label)}</span></a>`}</li>`).join('');
      $('#sideTrayNav').hidden = items.length === 0;
    }
    $$('.pin-btn[data-pin]').forEach((b) => {
      const [k, ...r] = b.dataset.pin.split(':'); const on = isPinned(k, r.join(':'));
      b.setAttribute('aria-pressed', String(on));
      const l = $('.pin-label', b); if (l) l.textContent = on ? 'Pinned' : 'Pin';
    });
  }
  const renderPins = renderTray;

  /* ---------- copy chips ---------- */
  function initCopy() {
    document.addEventListener('click', (e) => {
      const b = e.target.closest('.copy-chip'); if (!b) return;
      e.preventDefault(); e.stopPropagation();
      const label = $('.cc-label', b), text = b.dataset.copy;
      copyText(text).then(() => {
        b.classList.add('is-copied'); if (label) label.textContent = 'Copied'; announce(`Copied ${text}`);
        clearTimeout(b._t); b._t = setTimeout(() => { b.classList.remove('is-copied'); if (label) label.textContent = 'Copy'; }, 1600);
      }).catch(() => toast('Copy is not available on this device'));
    });
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-pin]'); if (!b) return;
      e.preventDefault(); const [k, ...r] = b.dataset.pin.split(':'); togglePin(k, r.join(':'));
    });
  }

  /* ---------- scroll-snap chip strips with edge fades ---------- */
  function updateFade(el) {
    const max = el.scrollWidth - el.clientWidth;
    el.classList.toggle('fade-l', el.scrollLeft > 2); el.classList.toggle('fade-r', max > 2 && el.scrollLeft < max - 2);
  }
  function fadeStrips() {
    $$('.chip-strip').forEach((el) => {
      if (!el._fade) {
        el._fade = true; el.addEventListener('scroll', () => updateFade(el), { passive: true });
        el.addEventListener('change', (e) => { const l = e.target.closest('label'); if (l && l.scrollIntoView) l.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
      }
      updateFade(el);
    });
  }

  /* ---------- project tag importer (CSV / JSON) ---------- */
  function buildCustom(records) {
    const custom = records.map((r) => ({ tag: String(r.tag), desc: String(r.desc || ''), sub: String(r.sub || 'Project'), type: String(r.type), range: String(r.range || ''), alarm: String(r.alarm || ''), pri: PRI_WORDS[String(r.pri || '').toLowerCase()] || '—', addr: r.addr ? String(r.addr) : '' })).filter((t) => ['AI', 'AO', 'DI', 'DO'].includes(t.type) && t.tag);
    fillTags(custom); return custom;
  }
  function parseCSV(text) {
    text = text.replace(/^﻿/, '');
    const first = text.split(/\r?\n/, 1)[0] || '';
    const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((x) => x.trim() !== '')) rows.push(row); row = []; }
      else cell += c;
    }
    row.push(cell); if (row.some((x) => x.trim() !== '')) rows.push(row);
    return rows;
  }
  const ALIASES = { tag: ['tag', 'tag id', 'tagid', 'tag name', 'tagname', 'id', 'name'], desc: ['description', 'desc', 'service'], sub: ['subsystem', 'system', 'area', 'group'], type: ['type', 'signal type', 'signal', 'io type', 'i/o type'], range: ['range', 'range / state', 'range/state', 'state', 'range and units', 'span'], alarm: ['alarm', 'alarm / interlock', 'alarm/interlock', 'setpoints', 'setpoint', 'alarm limits', 'limits', 'interlock'], pri: ['priority', 'prio'], addr: ['modbus', 'modbus address', 'address', 'register'] };
  function mapKey(k) { const n = String(k).trim().toLowerCase(); return Object.keys(ALIASES).find((f) => ALIASES[f].includes(n)) || null; }
  function recordsFromObjects(objs) {
    const errors = [], out = [], seen = new Set();
    if (objs.length > 5000) return { errors: ['More than 5000 rows. Split the list into smaller files.'], out };
    objs.forEach((o, i) => {
      const r = {}; Object.keys(o).forEach((k) => { const f = mapKey(k); if (f) r[f] = String(o[k] == null ? '' : o[k]).trim(); });
      const n = i + 1;
      if (!r.tag) { errors.push(`Row ${n}: Tag is empty.`); return; }
      if (r.tag.length > 40 || !/^[A-Za-z0-9][A-Za-z0-9._\-/]*$/.test(r.tag)) { errors.push(`Row ${n}: "${r.tag.slice(0, 20)}" is not a valid tag (letters, digits, - . _ / only, max 40).`); return; }
      r.type = String(r.type || '').toUpperCase();
      if (!['AI', 'AO', 'DI', 'DO'].includes(r.type)) { errors.push(`Row ${n} (${r.tag}): Type must be AI, AO, DI or DO.`); return; }
      if (seen.has(r.tag.toLowerCase())) { errors.push(`Row ${n}: duplicate tag ${r.tag}.`); return; }
      seen.add(r.tag.toLowerCase());
      ['desc', 'sub', 'range', 'alarm', 'pri', 'addr'].forEach((f) => { if (r[f]) r[f] = r[f].slice(0, 240); });
      out.push(r);
    });
    return { errors, out };
  }
  function parseTagFile(text, name) {
    const isJson = /\.json$/i.test(name) || /^\s*[[{]/.test(text);
    if (isJson) {
      let data; try { data = JSON.parse(text); } catch (e) { return { errors: ['This is not valid JSON.'], out: [] }; }
      const arr = Array.isArray(data) ? data : (data && Array.isArray(data.tags) ? data.tags : null);
      if (!arr) return { errors: ['JSON must be an array of tag objects, or an object with a "tags" array.'], out: [] };
      return recordsFromObjects(arr.filter((x) => x && typeof x === 'object'));
    }
    const rows = parseCSV(text);
    if (rows.length < 2) return { errors: ['The file needs a header row and at least one tag row.'], out: [] };
    const head = rows[0];
    if (!head.some((h) => mapKey(h) === 'tag') || !head.some((h) => mapKey(h) === 'type')) return { errors: ['The header row must include Tag and Type columns. Use "Download CSV template" for the layout.'], out: [] };
    return recordsFromObjects(rows.slice(1).map((r) => { const o = {}; head.forEach((h, i) => { o[h] = r[i]; }); return o; }));
  }
  function setImpMsg(kind, text) {
    const box = $('#impMsg'); box.hidden = !text; box.className = `callout ${kind}`; $('#impMsgText').textContent = text;
  }
  function applyCustomTags(records, label) {
    const prev = state.customTags;
    const commit = (rec) => {
      state.customTags = rec; save();
      setTags(rec ? buildCustom(rec) : BASE_TAGS.slice());
      selectedRow = null; renderTags(); renderTagSummary(); renderTray(); fillTagList();
      $('#tagSource').textContent = rec ? `Project · ${TAGS.length} tags` : 'Baseline';
    };
    commit(records);
    undoToast(label, () => { commit(prev); setImpMsg('', ''); });
  }
  function tagsTemplate() {
    const cell = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = [['Tag', 'Description', 'Subsystem', 'Type', 'Range', 'Alarm', 'Priority', 'Modbus'].map(cell).join(',')];
    [['PT-1101A', 'Pump A suction pressure', 'Pumps', 'AI', '0-25 barg', 'LL 3.0 (trip) · H 17 · HH 19 barg', 'High', ''], ['XS-1101A', 'Pump A run feedback', 'Pumps', 'DI', '1 = Running', 'Unexpected stop raises alarm', 'High', ''], ['HS-1102A', 'Pump A start / stop command', 'Pumps', 'DO', 'Pulse 1 s', 'Permissives enforced in PLC', '', '00001']].forEach((r) => rows.push(r.map(cell).join(',')));
    return rows.join('\r\n');
  }
  function download(name, text, type) {
    const blob = new Blob(['﻿' + text], { type }); const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function initImporter() {
    $('#tagSource').textContent = state.customTags && state.customTags.length ? `Project · ${TAGS.length} tags` : 'Baseline';
    $('#impPick').addEventListener('click', () => $('#impFile').click());
    $('#impTemplate').addEventListener('click', () => { download('lpg-scada-tag-template.csv', tagsTemplate(), 'text/csv;charset=utf-8'); toast('Template downloaded'); });
    $('#impReset').addEventListener('click', () => {
      if (!state.customTags) { setImpMsg('', 'The baseline tag set is already active.'); $('#impMsg').className = 'callout'; return; }
      applyCustomTags(null, 'Reset to baseline tags'); setImpMsg('ok', 'Baseline tag set restored.');
    });
    $('#impFile').addEventListener('change', (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      if (f.size > 1024 * 1024) { setImpMsg('alarm', 'That file is larger than 1 MB. Split it into smaller files.'); return; }
      const rd = new FileReader();
      rd.onerror = () => setImpMsg('alarm', 'The file could not be read. Pick it again.');
      rd.onload = () => {
        const { errors, out } = parseTagFile(String(rd.result), f.name);
        if (errors.length) {
          const shown = errors.slice(0, 5).join(' ') + (errors.length > 5 ? ` …and ${errors.length - 5} more problems.` : '');
          setImpMsg('alarm', `Nothing was imported. ${shown}`); return;
        }
        if (!out.length) { setImpMsg('alarm', 'Nothing was imported. The file has no tag rows.'); return; }
        applyCustomTags(out, `Loaded ${out.length} project tags`); setImpMsg('ok', `Loaded ${out.length} tags from ${f.name}. The baseline is replaced on this device until you reset.`);
      };
      rd.readAsText(f);
    });
  }

  /* ---------- FAT / SAT punchlist ---------- */
  function cleanPunch(x) {
    if (!x || typeof x !== 'object' || !/^PL-\d{3,}$/.test(String(x.id))) return null;
    if (!['A', 'B', 'C'].includes(x.cat)) return null;
    return { id: String(x.id), cat: x.cat, tag: String(x.tag || '').slice(0, 40), issue: String(x.issue || '').slice(0, 500), owner: String(x.owner || '').slice(0, 60), status: x.status === 'closed' ? 'closed' : 'open', ts: Number(x.ts) || Date.now(), closedTs: Number(x.closedTs) || 0 };
  }
  const pad2 = (n) => String(n).padStart(2, '0');
  const fmtTs = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  const pFilter = { status: 'all', cat: 'all' };
  function visiblePunch() { return state.punch.filter((x) => (pFilter.status === 'all' || x.status === pFilter.status) && (pFilter.cat === 'all' || x.cat === pFilter.cat)); }
  function renderPunch() {
    const body = $('#pBody'); if (!body) return;
    const rows = visiblePunch(), total = state.punch.length;
    body.innerHTML = rows.map((x) => `<tr data-id="${x.id}" class="${x.status === 'closed' ? 'is-closed' : ''}">
      <td data-label="ID" class="mono">${x.id}</td>
      <td data-label="Cat"><span class="badge ${x.cat === 'A' ? 'badge-trip' : x.cat === 'B' ? 'badge-caution' : 'badge-info'}">${x.cat}</span></td>
      <td data-label="Tag" class="mono">${x.tag ? (TAGS.some((t) => t.tag === x.tag) ? `<a href="#/tags/${encodeURIComponent(x.tag)}">${esc(x.tag)}</a>` : esc(x.tag)) : '—'}</td>
      <td data-label="Issue">${esc(x.issue)}</td>
      <td data-label="Owner">${esc(x.owner) || '—'}</td>
      <td data-label="Status"><button type="button" class="btn p-status" data-p-toggle="${x.id}" aria-label="${x.id} is ${x.status}. Mark as ${x.status === 'open' ? 'closed' : 'open'}">${x.status === 'open' ? 'Open' : 'Closed'}</button></td>
      <td data-label="Timestamp" class="mono num">${fmtTs(x.ts)}${x.closedTs ? `<br><span class="caption">closed ${fmtTs(x.closedTs)}</span>` : ''}</td>
      <td data-label=""><button type="button" class="icon-btn" data-p-del="${x.id}" aria-label="Delete ${x.id}">${icon('trash', 'icon')}</button></td></tr>`).join('');
    const openA = state.punch.filter((x) => x.cat === 'A' && x.status === 'open').length;
    $('#pCount').textContent = total ? `Showing ${rows.length} of ${total} items · ${state.punch.filter((x) => x.status === 'open').length} open · ${openA} open Category A` : '';
    const filtered = pFilter.status !== 'all' || pFilter.cat !== 'all';
    const none = rows.length === 0;
    $('#pEmpty').hidden = !none; $('#pWrap').hidden = none;
    if (none) {
      $('#pEmptyTitle').textContent = total ? 'No items match these filters' : 'No punch items yet';
      $('#pEmptyText').textContent = total ? 'Clear the filters to see every item.' : 'Log defects as you find them during FAT, IFAT and SAT. Category A items must be closed before handover.';
      $('#pReset').hidden = !(total && filtered);
    }
  }
  function fillTagList() {
    const dl = $('#pTagList'); if (dl) dl.innerHTML = TAGS.slice(0, 600).map((t) => `<option value="${esc(t.tag)}"></option>`).join('');
  }
  function punchSignoff() {
    const P = state.punch;
    if (!P.length) return '<p>No punch items recorded.</p>';
    const cnt = (c, s) => P.filter((x) => x.cat === c && x.status === s).length;
    const sum = `<p><strong>Open</strong> — A: ${cnt('A', 'open')} · B: ${cnt('B', 'open')} · C: ${cnt('C', 'open')} &nbsp; <strong>Closed</strong> — A: ${cnt('A', 'closed')} · B: ${cnt('B', 'closed')} · C: ${cnt('C', 'closed')}</p>`;
    return `${sum}<table><thead><tr><th>ID</th><th>Cat</th><th>Tag</th><th>Issue</th><th>Owner</th><th>Status</th><th>Raised</th><th>Closed</th></tr></thead><tbody>${[...P].reverse().map((x) => `<tr><td>${x.id}</td><td>${x.cat}</td><td>${esc(x.tag) || '—'}</td><td>${esc(x.issue)}</td><td>${esc(x.owner) || '—'}</td><td class="so-status">${x.status === 'open' ? 'OPEN' : 'Closed'}</td><td>${fmtTs(x.ts)}</td><td>${x.closedTs ? fmtTs(x.closedTs) : '—'}</td></tr>`).join('')}</tbody></table>`;
  }
  function initPunch() {
    fillTagList(); renderPunch();
    const form = $('#pForm'), issue = $('#pIssue'), err = $('#pErr');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = issue.value.trim();
      if (!text) { fieldError(issue, err, 'Describe the issue so the item can be closed out later.'); issue.focus(); return; }
      fieldError(issue, err, '');
      state.punchSeq = (state.punchSeq || 0) + 1;
      const item = { id: `PL-${String(state.punchSeq).padStart(3, '0')}`, cat: $('#pCat').value, tag: $('#pTag').value.trim().slice(0, 40), issue: text.slice(0, 500), owner: $('#pOwner').value.trim().slice(0, 60), status: 'open', ts: Date.now(), closedTs: 0 };
      state.punch.unshift(item); save(); renderPunch();
      issue.value = ''; $('#pTag').value = ''; toast(`${item.id} added`); issue.focus();
    });
    $('#pBody').addEventListener('click', (e) => {
      const t = e.target.closest('[data-p-toggle]'), d = e.target.closest('[data-p-del]');
      if (t) {
        const x = state.punch.find((p) => p.id === t.dataset.pToggle); if (!x) return;
        x.status = x.status === 'open' ? 'closed' : 'open'; x.closedTs = x.status === 'closed' ? Date.now() : 0; save(); renderPunch();
        const nb = $(`[data-p-toggle="${x.id}"]`); if (nb) nb.focus(); announce(`${x.id} ${x.status}`);
      } else if (d) {
        const i = state.punch.findIndex((p) => p.id === d.dataset.pDel); if (i < 0) return;
        const [gone] = state.punch.splice(i, 1); save(); renderPunch();
        undoToast(`${gone.id} deleted`, () => { state.punch.splice(Math.min(i, state.punch.length), 0, gone); save(); renderPunch(); });
      }
    });
    const clear = () => { pFilter.status = 'all'; pFilter.cat = 'all'; $('input[name="pStatus"][value="all"]').checked = true; $('input[name="pCatF"][value="all"]').checked = true; renderPunch(); };
    $$('input[name="pStatus"]').forEach((r) => r.addEventListener('change', () => { pFilter.status = r.value; renderPunch(); }));
    $$('input[name="pCatF"]').forEach((r) => r.addEventListener('change', () => { pFilter.cat = r.value; renderPunch(); }));
    $('#pClearF').addEventListener('click', clear); $('#pReset').addEventListener('click', clear);
    $('#pCsv').addEventListener('click', exportPunch);
  }
  function exportPunch() {
    const cell = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = [['ID', 'Category', 'Tag', 'Issue', 'Owner', 'Status', 'Raised', 'Closed'].map(cell).join(',')];
    state.punch.forEach((x) => rows.push([x.id, x.cat, x.tag, x.issue, x.owner, x.status, fmtTs(x.ts), x.closedTs ? fmtTs(x.closedTs) : ''].map(cell).join(',')));
    download('lpg-scada-punchlist.csv', rows.join('\r\n'), 'text/csv;charset=utf-8'); toast(`Exported ${state.punch.length} punch items`);
  }

  /* ---------- Cause & Effect matrix ---------- */
  const CE_COLS = [['P-101A', 'Pump A trip'], ['P-101B', 'Pump B trip'], ['XV-2101', 'Inlet ESD valve close'], ['XV-2102', 'Outlet ESD valve close'], ['FV-3101', 'Export valve close'], ['FV-1101', 'Min-flow valve open'], ['XV-4101', 'Water deluge'], ['Horn', 'F&G / ESD horn and beacon'], ['SCADA', 'SCADA alarm']];
  /* T = trip / close / stop, A = alarm, X = other action, . = none */
  const CE_ROWS = [
    ['HS-4101', 'ESD push button operated', 'TTTTT..AA'],
    ['XS-4102', 'ESD level 2 / unit shutdown', 'TTTTT..AA'],
    ['AT-4101', 'LEL HH 40 % (pump area)', 'TTTTT..AA'],
    ['AT-4101', 'LEL H 20 % (pump area)', '.......AA'],
    ['AT-4201', 'H2S alarm (client HSE limits)', '.......AA'],
    ['BE-4101', 'Flame detected (voted by F&G)', 'TTTTT.XAA'],
    ['LSHH-2101', 'TK-201 high-high level switch', '..T.....A'],
    ['LT-2101', 'TK-201 level LL', '........A'],
    ['PT-1101A', 'Pump A suction pressure LL 3.0 barg', 'T.......A'],
    ['PT-1101B', 'Pump B suction pressure LL 3.0 barg', '.T......A'],
    ['PT-1102A', 'Pump A discharge pressure HH 34 barg', 'T.......A'],
    ['PT-1102B', 'Pump B discharge pressure HH 34 barg', '.T......A'],
    ['VT-1101A', 'Pump A vibration HH 11.2 mm/s', 'T.......A'],
    ['TT-1102A', 'Pump A bearing temperature HH 95 °C', 'T.......A'],
    ['LSL-1101A', 'Pump A seal pot level low (delayed)', 'T.......A'],
    ['XA-1101A', 'Pump A motor fault / overload', 'T.......A'],
    ['FT-1101', 'Header flow low for 30 s', 'TT...X..A'],
    ['ZSC-2102', 'Outlet valve closed with pump running', 'TT......A'],
    ['COM-PLC01', 'Pumping PLC link lost', '........A'],
    ['COM-SW01', 'Network ring open', '........A'],
    ['COM-UPS1', 'UPS on battery', '........A']
  ].map((r) => [r[0], r[1], r[2].length === 9 ? r[2] : r[2].padEnd(9, '.')]);
  const CE_KIND = { T: ['Trip', 'ce-t'], A: ['Alarm', 'ce-a'], X: ['X', 'ce-x'], '.': ['', 'ce-n'] };
  function initCE() {
    const table = $('#ceTable'); if (!table) return;
    const head = `<thead><tr><th scope="col" class="ce-corner">Initiator ↓ · Final element →</th>${CE_COLS.map((c, ci) => `<th scope="col" data-c="${ci}" class="ce-col"><span class="mono">${esc(c[0])}</span><span class="ce-sub">${esc(c[1])}</span></th>`).join('')}</tr></thead>`;
    const body = `<tbody>${CE_ROWS.map((r, ri) => `<tr data-r="${ri}"><th scope="row" data-r="${ri}" class="ce-row"><span class="mono">${esc(r[0])}</span><span class="ce-sub">${esc(r[1])}</span></th>${CE_COLS.map((c, ci) => { const k = CE_KIND[r[2][ci]]; return `<td data-r="${ri}" data-c="${ci}" class="ce-cell ${k[1]}" tabindex="${ri === 0 && ci === 0 ? 0 : -1}">${k[0] ? k[0] : '<span aria-hidden="true">·</span><span class="visually-hidden">No action</span>'}</td>`; }).join('')}</tr>`).join('')}</tbody>`;
    table.innerHTML = head + body;
    const detail = $('#ceDetail'); let pinned = null;
    const clear = () => $$('.ce-hl, .ce-hl-x', table).forEach((e) => e.classList.remove('ce-hl', 'ce-hl-x'));
    function hl(r, c) {
      clear(); if (r == null) return;
      $$(`[data-r="${r}"]`, table).forEach((e) => e.classList.add('ce-hl'));
      $$(`[data-c="${c}"]`, table).forEach((e) => e.classList.add('ce-hl'));
      const cell = $(`td[data-r="${r}"][data-c="${c}"]`, table); if (cell) cell.classList.add('ce-hl-x');
    }
    function describe(r, c) {
      const row = CE_ROWS[r], col = CE_COLS[c], ch = row[2][c], k = CE_KIND[ch];
      const eff = ch === '.' ? 'No direct action.' : ch === 'T' ? 'Trip / close / stop.' : ch === 'A' ? 'Alarm only.' : 'Command action.';
      detail.innerHTML = `<p style="margin:0"><strong>${esc(row[0])}</strong> ${esc(row[1])} → <strong>${esc(col[0])}</strong> ${esc(col[1])}: <span class="ce-cell ${k[1]} inline">${k[0] || 'None'}</span> ${eff} ${TAGS.some((t) => t.tag === row[0]) ? `<a href="#/tags/${encodeURIComponent(row[0])}">Open ${esc(row[0])} in the tag matrix →</a>` : ''}</p>`;
    }
    table.addEventListener('pointerover', (e) => { const td = e.target.closest('td.ce-cell'); if (td && e.pointerType !== 'touch') hl(+td.dataset.r, +td.dataset.c); });
    table.addEventListener('pointerleave', () => { if (pinned) hl(pinned.r, pinned.c); else clear(); });
    table.addEventListener('click', (e) => { const td = e.target.closest('td.ce-cell'); if (!td) return; pinned = { r: +td.dataset.r, c: +td.dataset.c }; hl(pinned.r, pinned.c); describe(pinned.r, pinned.c); td.focus({ preventScroll: true }); });
    table.addEventListener('focusin', (e) => { const td = e.target.closest('td.ce-cell'); if (!td) return; $$('td[tabindex="0"]', table).forEach((x) => { x.tabIndex = -1; }); td.tabIndex = 0; pinned = { r: +td.dataset.r, c: +td.dataset.c }; hl(pinned.r, pinned.c); describe(pinned.r, pinned.c); });
    table.addEventListener('keydown', (e) => {
      const td = e.target.closest('td.ce-cell'); if (!td) return;
      let r = +td.dataset.r, c = +td.dataset.c;
      if (e.key === 'ArrowRight') c++; else if (e.key === 'ArrowLeft') c--; else if (e.key === 'ArrowDown') r++; else if (e.key === 'ArrowUp') r--; else if (e.key === 'Home') c = 0; else if (e.key === 'End') c = CE_COLS.length - 1; else return;
      e.preventDefault(); r = Math.max(0, Math.min(CE_ROWS.length - 1, r)); c = Math.max(0, Math.min(CE_COLS.length - 1, c));
      const nx = $(`td[data-r="${r}"][data-c="${c}"]`, table); if (nx) { nx.focus({ preventScroll: true }); nx.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    });
  }

  /* ---------- glossary popovers ---------- */
  const GLOSS = {
    isa101: ['ISA-101', 'HMI standard for process automation. Defines the HMI philosophy, a four-level display hierarchy and a grey base where colour is reserved for abnormal states and never used alone.'],
    isa182: ['ISA-18.2', 'Alarm management lifecycle standard: philosophy, rationalization, priorities, shelving and KPIs. Every alarm needs a cause, a consequence and a required operator action.'],
    npsh: ['NPSH', 'Net positive suction head. NPSH available must exceed NPSH required with a margin or the pump cavitates. For LPG the liquid is near its boiling point, so monitor the sub-cooling margin over vapour pressure.'],
    sil2: ['SIL-2', 'Safety Integrity Level 2 (IEC 61508 / 61511): a safety function that reduces risk by a factor of 100 to 1000 (PFDavg 0.001 to 0.01 in low-demand mode). Delivered by the SIS, not by SCADA.'],
    hart: ['HART', 'Digital communication superimposed on the 4–20 mA signal. Carries device status and diagnostics without disturbing the analogue value. Needs roughly 250 Ω in the loop.'],
    fc0304: ['Modbus FC03 / FC04', 'FC03 reads holding registers (4x area: setpoints, AO). FC04 reads input registers (3x area: AI values, totals). Both return 16-bit registers; a Float32 uses two consecutive registers.']
  };
  const GLOSS_RE = /\b(ISA-101|ISA-18\.2|NPSH|HART)\b/;
  const GLOSS_KEY = { 'ISA-101': 'isa101', 'ISA-18.2': 'isa182', NPSH: 'npsh', HART: 'hart' };
  function initGloss() {
    const hasPopover = 'popover' in HTMLElement.prototype;
    Object.keys(GLOSS).forEach((k) => {
      const d = document.createElement('div'); d.id = `g-${k}`; d.className = 'gloss-pop'; d.setAttribute('role', 'note');
      if (hasPopover) d.setAttribute('popover', 'auto');
      d.innerHTML = `<strong>${esc(GLOSS[k][0])}</strong><p>${esc(GLOSS[k][1])}</p>`; document.body.appendChild(d);
    });
    // wrap the first occurrence of each term per view
    $$('.view').forEach((view) => {
      const done = new Set();
      const walker = document.createTreeWalker(view, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement && !n.parentElement.closest('a, button, h1, h2, h3, h4, summary, label, code, kbd, svg, script, style, textarea, select, option, th, .gloss, .tags-table, .hero') && GLOSS_RE.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
      const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.forEach((n) => {
        const m = n.nodeValue.match(GLOSS_RE); if (!m || done.has(m[1])) return; done.add(m[1]);
        const i = m.index, after = n.splitText(i); after.nodeValue = after.nodeValue.slice(m[1].length);
        const b = document.createElement('button'); b.type = 'button'; b.className = 'gloss'; b.dataset.gloss = GLOSS_KEY[m[1]]; b.textContent = m[1];
        n.parentNode.insertBefore(b, after);
      });
    });
    $$('.gloss').forEach((b) => { b.setAttribute('aria-haspopup', 'true'); if (hasPopover) b.setAttribute('popovertarget', `g-${b.dataset.gloss}`); });
    let last = null;
    document.addEventListener('click', (e) => {
      const b = e.target.closest('.gloss'); if (!b) return; last = b;
      if (!hasPopover) toast(`${GLOSS[b.dataset.gloss][0]}: ${GLOSS[b.dataset.gloss][1]}`, { timeout: 8000 });
    }, true);
    const place = (pop) => {
      if (!last) return;
      const r = last.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = window.innerHeight;
      const w = Math.min(320, vw - 16);
      pop.style.cssText = `position:fixed;inset:auto;margin:0;width:${w}px;left:${Math.max(8, Math.min(r.left, vw - w - 8))}px;top:${r.bottom + 6}px`;
      const h = pop.getBoundingClientRect().height;
      if (r.bottom + 6 + h > vh - 8 && r.top - h - 6 > 8) pop.style.top = `${r.top - h - 6}px`;
    };
    $$('.gloss-pop').forEach((pop) => pop.addEventListener('toggle', (e) => { if (e.newState === 'open') place(pop); }));
  }

  /* ---------- reading progress rail + sticky context pill ---------- */
  function initReading() {
    const bar = $('#readBar'), pill = $('#ctxPill'), ctx = $('#ctxText');
    const native = !!(window.CSS && CSS.supports && CSS.supports('animation-timeline: scroll()'));
    if (!native) document.documentElement.classList.add('js-progress');
    let ticking = false;
    const headerH = () => (($('.app-header') || { offsetHeight: 56 }).offsetHeight) + 8;
    function context() {
      const v = currentView(), view = $(`#view-${v}`); if (!view || v === 'home') return '';
      const top = headerH() + 40, title = view.dataset.title.replace(/&amp;/g, '&');
      if (v === 'checklists') {
        let cur = null; $$('details.phase', view).forEach((d) => { if (!d.hidden && d.getBoundingClientRect().top <= top) cur = d; });
        if (!cur) return '';
        return `${$('.ph-title', cur).firstChild.textContent.trim()} · ${$('[data-ph-count]', cur).textContent}`;
      }
      let h = null; $$('h2, h3', view).forEach((el) => { if (!el.closest('.view-head') && el.getBoundingClientRect().top <= top) h = el; });
      return h && h.textContent.trim() !== title.replace(/^\d+ /, '') ? `${title} › ${h.textContent.trim()}` : title;
    }
    function update() {
      ticking = false;
      const de = document.documentElement, max = de.scrollHeight - window.innerHeight, p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      if (!native) bar.style.transform = `scaleX(${p})`;
      bar.dataset.p = p.toFixed(3);
      const text = window.scrollY > 240 ? context() : '';
      pill.hidden = !text; if (text && ctx.textContent !== text) ctx.textContent = text;
    }
    window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
    window.addEventListener('hashchange', () => requestAnimationFrame(update)); window.addEventListener('resize', update);
    update();
  }

  /* ---------- App info & diagnostics ---------- */
  function swVersion() {
    return new Promise((resolve) => {
      if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) { resolve(null); return; }
      const on = (e) => { if (e.data && e.data.type === 'VERSION') { navigator.serviceWorker.removeEventListener('message', on); resolve(e.data.version); } };
      navigator.serviceWorker.addEventListener('message', on);
      navigator.serviceWorker.controller.postMessage({ type: 'GET_VERSION' });
      setTimeout(() => { navigator.serviceWorker.removeEventListener('message', on); resolve(null); }, 1500);
    });
  }
  async function cacheCount() {
    if (!('caches' in window)) return null;
    try {
      const names = (await caches.keys()).filter((k) => k.startsWith('lpg-scada-guide-'));
      let n = 0; for (const k of names) n += (await (await caches.open(k)).keys()).length;
      return { n, names };
    } catch (e) { return null; }
  }
  function storageBytes() {
    let total = 0, app = 0;
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i), v = localStorage.getItem(k) || ''; const b = (k.length + v.length) * 2; total += b; if (k === KEY) app = b; } } catch (e) { return null; }
    return { total, app };
  }
  const kb = (b) => (b < 1024 ? `${b} B` : `${(b / 1024).toFixed(1)} KB`);
  async function renderInfo() {
    const dl = $('#infoList');
    dl.innerHTML = '<div><dt>Status</dt><dd>Reading…</dd></div>';
    const [ver, cc] = await Promise.all([swVersion(), cacheCount()]);
    const sb = storageBytes(); let est = null;
    try { if (navigator.storage && navigator.storage.estimate) est = await navigator.storage.estimate(); } catch (e) { /* ignore */ }
    const mode = window.matchMedia('(display-mode: window-controls-overlay)').matches ? 'Window controls overlay' : isStandalone() ? 'Standalone app' : 'Browser tab';
    const rows = [
      ['App version', APP_VERSION],
      ['Service worker', ver ? `${ver} (active, controlling this page)` : ('serviceWorker' in navigator ? 'Not controlling this page yet (reload once after the first visit)' : 'Not supported')],
      ['Cached assets', cc ? `${cc.n} files · ${cc.names.join(', ')}` : 'Unavailable'],
      ['Local storage used', sb ? `${kb(sb.total)} total · ${kb(sb.app)} by this app (browsers allow about 5 MB)` : 'Unavailable (storage blocked)'],
      ['Device storage', est && est.quota ? `${kb(est.usage || 0)} of ${(est.quota / 1048576).toFixed(0)} MB quota` : 'Not reported'],
      ['Wake Lock', wakeSupported ? (wakeWanted ? 'Supported · screen kept awake' : 'Supported · off') : 'Not supported by this browser'],
      ['Display mode', mode],
      ['Connection', navigator.onLine ? 'Online' : 'Offline'],
      ['Tag set', state.customTags && state.customTags.length ? `Project list · ${TAGS.length} tags` : `Baseline · ${TAGS.length} tags`],
      ['Punch items · pins', `${state.punch.length} · ${state.pins.length}`]
    ];
    dl.innerHTML = rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd class="num">${esc(v)}</dd></div>`).join('');
  }
  function openInfo() { const d = $('#infoDialog'); if (!d.open) d.showModal(); $('#infoMsg').textContent = ''; renderInfo(); }
  async function checkUpdates() {
    const msg = $('#infoMsg'), btn = $('#infoCheck');
    if (!swReg) { msg.textContent = 'The service worker is not registered on this page, so there is nothing to update.'; return; }
    if (!navigator.onLine) { msg.textContent = 'You are offline. Connect to check for a newer version.'; return; }
    btn.disabled = true; msg.textContent = 'Checking…';
    try { await swReg.update(); } catch (e) { msg.textContent = 'Could not reach the server. Try again when the connection is stable.'; btn.disabled = false; return; }
    await new Promise((r) => setTimeout(r, 600));
    if (swReg.waiting || swReg.installing) { msg.textContent = 'A new version has been downloaded. Use Reload in the notification to switch.'; if (swReg.waiting) showUpdateToast(swReg.waiting); }
    else msg.textContent = `You are on the latest version (${APP_VERSION}).`;
    btn.disabled = false; renderInfo();
  }

  /* ---------- keyboard shortcuts and row navigation ---------- */
  function navRows() {
    const v = currentView();
    if (v === 'checklists') return $$('.task', $('#ckList')).filter((li) => !li.hidden);
    if (v === 'tags') return $$('#tagBody tr').filter((tr) => !tr.hidden);
    return [];
  }
  function focusRow(row) {
    const d = row.closest('details'); if (d && !d.open) d.open = true;
    row.focus({ preventScroll: true }); row.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    if (row.matches('#tagBody tr')) selectTagRow(row, railActive());
    if (row.classList.contains('task')) { state.last = row.id; save(); }
  }
  function initKeys() {
    $('#keysBtn').addEventListener('click', () => $('#keysDialog').showModal());
    document.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '') || t.isContentEditable) return;
      if (document.querySelector('dialog[open]')) return;
      const k = e.key;
      if (k === '?') { e.preventDefault(); $('#keysDialog').showModal(); return; }
      if (k === 't' || k === 'T') { e.preventDefault(); const n = THEME_NEXT[state.theme] || 'system'; setTheme(n); toast(`Theme: ${THEME_NAME[n]}`); return; }
      const rows = navRows(); if (!rows.length) return;
      const cur = rows.findIndex((r) => r === t || r.contains(t));
      const down = k === 'j' || k === 'J' || (k === 'ArrowDown' && cur >= 0), up = k === 'k' || k === 'K' || (k === 'ArrowUp' && cur >= 0);
      if (down || up) { e.preventDefault(); const i = cur < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, cur + (down ? 1 : -1))); focusRow(rows[i]); return; }
      if (k === ' ' && t.classList && t.classList.contains('task')) { e.preventDefault(); $('input[type="checkbox"]', t).click(); return; }
      if (k === 'Enter' && t.matches && t.matches('#tagBody tr')) { e.preventDefault(); selectTagRow(t, true); }
    });
  }

  function initV12() {
    state.pins = Array.isArray(state.pins) ? state.pins : []; state.punch = (Array.isArray(state.punch) ? state.punch : []).map(cleanPunch).filter(Boolean);
    $$('input[name="density"]').forEach((r) => r.addEventListener('change', () => { if (r.checked) setDensity(r.value); }));
    applyDensity(state.density);
    $$('.stat-chips').forEach((el) => el.classList.add('chip-strip'));
    $$('.seg[aria-label="Filter tasks by status"]').forEach((el) => el.classList.add('chip-strip'));
    initCopy(); initPunch(); initCE(); initGloss(); initReading(); initKeys(); renderTray(); fadeStrips();
    window.addEventListener('resize', debounce(fadeStrips, 120));
    window.addEventListener('hashchange', () => setTimeout(fadeStrips, 60));
    $('#infoBtn').addEventListener('click', openInfo); $('#infoCheck').addEventListener('click', checkUpdates);
    $('#appVersion').textContent = APP_VERSION;
    ACTIONS.push(
      { title: 'Density: Compact', hint: 'Tighter rows and cards for desktop scanning', kw: 'density compact dense tight', icon: 'table', run: () => setDensity('compact') },
      { title: 'Density: Standard', hint: 'Default spacing', kw: 'density standard default', icon: 'table', run: () => setDensity('standard') },
      { title: 'Density: Field', hint: '52 px touch targets', kw: 'density field glove touch large', icon: 'field', run: () => setDensity('field') },
      { title: 'Keyboard shortcuts', hint: 'Cheat sheet (?)', kw: 'keyboard shortcuts help keys cheat sheet', icon: 'help', run: () => $('#keysDialog').showModal() },
      { title: 'App info & storage diagnostics', hint: 'Version, cache, storage, wake lock', kw: 'app info diagnostics storage cache version health about', icon: 'info', run: openInfo },
      { title: 'Check for updates', hint: 'Look for a newer app version', kw: 'update version refresh service worker', icon: 'reset', run: () => { openInfo(); setTimeout(checkUpdates, 150); } },
      { title: 'Add punch item', hint: 'Log a FAT / SAT defect', kw: 'punch punchlist defect issue add', icon: 'flag', run: () => { location.hash = '#/punch'; setTimeout(() => $('#pIssue').focus(), 150); } },
      { title: 'Export punchlist CSV', hint: 'Download all punch items', kw: 'punch punchlist export csv download', icon: 'download', run: exportPunch },
      { title: 'Download tag CSV template', hint: 'Layout for importing project tags', kw: 'tag template csv import project io list', icon: 'download', run: () => { download('lpg-scada-tag-template.csv', tagsTemplate(), 'text/csv;charset=utf-8'); toast('Template downloaded'); } },
      { title: 'Reset tags to baseline', hint: 'Discard an imported project tag list', kw: 'reset baseline tags import', icon: 'reset', run: () => { location.hash = '#/tags'; setTimeout(() => $('#impReset').click(), 150); } }
    );
  }

  /* ============================================================
   * 14. Boot
   * ============================================================ */
  function init() {
    applyTheme(state.theme); applyDensity(state.density);
    if (canTransition()) document.documentElement.classList.add('has-vt');
    window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => document.documentElement.classList.toggle('has-vt', canTransition()));
    $('#themeBtn').addEventListener('click', () => { const n = THEME_NEXT[state.theme] || 'system'; setTheme(n); toast(`Theme: ${THEME_NAME[n]}`); });
    $$('input[name="theme"]').forEach((r) => r.addEventListener('change', () => { if (r.checked) setTheme(r.value); }));
    assignIds();
    initNav(); initDialogs(); initChecklists(); initTags(); initHome(); initScaler(); initBits(); initFloat(); initPalette(); initInspector(); initZoom(); initWake();
    initV12();
    $('#onboardBanner').hidden = !!state.onboarded;
    initInstall(); initConnectivity(); initSW();
    route();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
