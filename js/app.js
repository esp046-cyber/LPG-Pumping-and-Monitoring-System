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
  const defaults = () => ({ checks: {}, notes: {}, open: {}, theme: 'system', onboarded: false, installDismissed: false, collapsed: false, last: '', mini: { preset: 0, ma: '12' }, prevTheme: 'system' });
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
    if (!opts.persistent) setTimeout(dismiss, opts.timeout || 3800);
    return el;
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
  const VIEWS = ['home', 'scope', 'architecture', 'io', 'logic', 'hmi', 'alarms', 'historian', 'testing', 'checklists', 'tags', 'tools'];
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
        <li class="task" id="${t.id}" data-id="${t.id}">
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
    const payload = { app: 'lpg-scada-guide', version: 1, exportedAt: new Date().toISOString(), checks: state.checks, notes: state.notes };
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
      state.checks = checks; state.notes = notes; save();
      refreshChecklistDom();
      toast(`Imported ${Object.keys(checks).length} completed tasks and ${Object.keys(notes).length} notes`);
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
      state.checks = {}; state.notes = {}; save(); refreshChecklistDom(); closeDialog($('#confirmDialog')); toast('Checklist progress cleared');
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
  function initHome() {
    $('#tagTotal').textContent = String(TAGS.length);
    const subs = {}, types = {};
    TAGS.forEach((t) => { subs[t.sub] = (subs[t.sub] || 0) + 1; types[t.type] = (types[t.type] || 0) + 1; });
    $('#tagSubChips').innerHTML = Object.keys(subs).map((k) => `<a class="chip-link" href="#/tags/${encodeURIComponent('sub:' + k)}">${esc(k)} <b>${subs[k]}</b></a>`).join('');
    $('#tagTypeChips').innerHTML = ['AI', 'AO', 'DI', 'DO'].map((k) => `<a class="chip-link" href="#/tags/${encodeURIComponent('type:' + k)}">${k} <b>${types[k] || 0}</b></a>`).join('');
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

  (function assignAddresses() {
    const next = { AI: 30001, AO: 40001, DI: 10001, DO: 1 };
    const step = { AI: 2, AO: 2, DI: 1, DO: 1 };
    TAGS.forEach((t) => {
      const a = next[t.type]; next[t.type] += step[t.type];
      const pad = (n) => String(n).padStart(5, '0');
      t.addr = step[t.type] === 2 ? `${pad(a)}–${pad(a + 1)} ${t.tag === 'FQ-3101' ? 'U32' : 'F32'}` : pad(a);
      t.hay = [t.tag, t.desc, t.sub, t.type, t.range, t.alarm, t.addr, PRI[t.pri] ? PRI[t.pri].name : ''].join(' ').toLowerCase();
    });
  })();

  function priBadge(p) {
    const m = PRI[p];
    return m ? `<span class="badge ${m.cls}">${icon(m.icon)}${m.name}</span>` : '<span class="caption">None</span>';
  }
  const tagFilters = { q: '', sub: 'all', type: 'all' };
  function buildTags() {
    $('#tagBody').innerHTML = TAGS.map((t, i) => `<tr data-i="${i}" id="tag-${esc(t.tag)}">
      <td data-label="Tag"><button type="button" class="tag-copy" data-copy="${esc(t.tag)}" aria-label="Copy tag ${esc(t.tag)}">${esc(t.tag)}</button></td>
      <td data-label="Description">${esc(t.desc)}</td>
      <td data-label="Subsystem">${esc(t.sub)}</td>
      <td data-label="Type"><span class="badge badge-diag">${t.type}</span></td>
      <td data-label="Range" class="mono">${esc(t.range)}</td>
      <td data-label="Alarm">${esc(t.alarm)}</td>
      <td data-label="Priority">${priBadge(t.pri)}</td>
      <td data-label="Modbus" class="mono">${esc(t.addr)}</td></tr>`).join('');
    $('#tagBody').addEventListener('click', (e) => {
      const b = e.target.closest('[data-copy]'); if (!b) return;
      copyText(b.dataset.copy).then(() => toast(`Copied ${b.dataset.copy}`)).catch(() => toast('Copy not available on this device'));
    });
    applyTagFilter();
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
    $$('input[name="tagSub"]').forEach((r) => r.addEventListener('change', () => { tagFilters.sub = r.value; applyTagFilter(); }));
    $$('input[name="tagType"]').forEach((r) => r.addEventListener('change', () => { tagFilters.type = r.value; applyTagFilter(); }));
    $('#tagClear').addEventListener('click', resetTagFilters);
    $('#tagReset').addEventListener('click', resetTagFilters);
    $('#tagCsv').addEventListener('click', tagsCsv);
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
  function matchTags(patterns) {
    const out = [];
    patterns.forEach((p) => {
      const star = p.endsWith('*'), key = star ? p.slice(0, -1) : p;
      TAGS.forEach((t) => { if ((star ? t.tag.startsWith(key) : t.tag === key) && !out.includes(t)) out.push(t); });
    });
    return out;
  }
  let inspectOpener = null;
  function inspect(id, opener) {
    const n = NODES[id]; if (!n) return;
    inspectOpener = opener || null;
    $$('.hit.is-selected').forEach((h) => h.classList.remove('is-selected'));
    if (opener) opener.classList.add('is-selected');
    const tags = matchTags(n.tags);
    $('#inspTitle').textContent = n.t;
    $('#inspBody').innerHTML = `<p>${esc(n.d)}</p>
      <h3>Linked I/O tags (${tags.length})</h3>
      ${tags.length ? `<ul class="insp-tags">${tags.map((t) => `<li><a class="insp-tag" href="#/tags/${encodeURIComponent(t.tag)}"><span class="t">${esc(t.tag)}</span><span class="m">${esc(t.desc)} · ${t.type} · ${esc(t.range)}${PRI[t.pri] ? ' · ' + PRI[t.pri].name : ''}</span><span class="m">${esc(t.alarm)}</span></a></li>`).join('')}</ul>` : '<p class="caption">No process I/O tags: this is a network or infrastructure component. See the rules below.</p>'}
      <h3>Interlocks and rules</h3><ul>${n.il.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <p><a href="#/${n.v}/${n.a}">Read the guide section →</a></p>`;
    const d = $('#inspectDialog'); if (!d.open) d.showModal();
    $('#inspBody').scrollTop = 0;
  }
  function initInspector() {
    const d = $('#inspectDialog');
    d.addEventListener('close', () => { $$('.hit.is-selected').forEach((h) => h.classList.remove('is-selected')); if (inspectOpener && document.contains(inspectOpener)) inspectOpener.focus({ preventScroll: true }); });
    $('#inspBody').addEventListener('click', (e) => { if (e.target.closest('a')) { inspectOpener = null; closeDialog(d); } });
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
      <h2>5. Sign-off</h2>
      <div class="so-sign">${roles.map((r) => `<div><strong>${esc(r)}</strong><br>Name:<br>Signature:<br>Date:</div>`).join('')}</div>
      <p class="so-note">This summary reflects self-reported checklist status. Attach the signed FAT, IFAT and SAT records, loop-check sheets and the closed punchlist to the handover dossier.</p>`;
  }

  /* ============================================================
   * 12. PWA: service worker, install, connectivity
   * ============================================================ */
  let deferredPrompt = null, swRequestedReload = false;
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  function showUpdateToast(worker) {
    toast('New version available', { persistent: true, label: 'Reload', action: () => { swRequestedReload = true; worker.postMessage({ type: 'SKIP_WAITING' }); } });
  }
  function initSW() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').then((reg) => {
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
   * 14. Boot
   * ============================================================ */
  function init() {
    applyTheme(state.theme);
    if (canTransition()) document.documentElement.classList.add('has-vt');
    window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => document.documentElement.classList.toggle('has-vt', canTransition()));
    $('#themeBtn').addEventListener('click', () => { const n = THEME_NEXT[state.theme] || 'system'; setTheme(n); toast(`Theme: ${THEME_NAME[n]}`); });
    $$('input[name="theme"]').forEach((r) => r.addEventListener('change', () => { if (r.checked) setTheme(r.value); }));
    assignIds();
    initNav(); initDialogs(); initChecklists(); initTags(); initHome(); initScaler(); initBits(); initFloat(); initPalette(); initInspector(); initZoom(); initWake();
    $('#onboardBanner').hidden = !!state.onboarded;
    initInstall(); initConnectivity(); initSW();
    route();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
