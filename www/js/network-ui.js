/**
 * Netwerkmappen in de interface
 * -----------------------------
 * - zijbalk: kopje "Netwerk" met per map het aantal nummers (of de
 *   voortgang van het scannen) en "Netwerkmap toevoegen…"
 * - OK op een map: menu met Opnieuw scannen / Wijzigen / Verwijderen
 * - formulier (#share-form) dat met de D-pad te bedienen is; OK op een veld
 *   opent het schermtoetsenbord; "Servers zoeken" naast het serverveld zoekt
 *   servers met gedeelde mappen in het netwerk en vult het gekozen adres in
 */
import { t } from './i18n.js';
import { FormZone } from './focus.js';
import { hasNetwork, listShares, testShare, saveShare, removeShare, scanShare, discoverServers, onScan } from './sources/network.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const FIELDS = ['host', 'share', 'path', 'username', 'password'];

/**
 * @param {object} app
 * @param {import('./focus.js').FocusEngine} app.engine
 * @param {(msg: string) => void} app.toast
 * @param {(title: string, opts: Array<[string, () => void]>) => void} app.openMenu
 * @param {() => void} app.refreshSidebar
 * @param {() => Promise<void>} app.reload   bibliotheek opnieuw laden (stil)
 * @param {() => void} app.updateHints
 */
export function setupNetwork(app) {
  const enabled = hasNetwork();
  let shares = [];
  const progress = new Map(); // id → { phase, done, total }

  const form = $('#share-form');
  const status = $('.form-status', form);
  let editing = null; // map die gewijzigd wordt, of null voor een nieuwe
  let busy = false;

  /* ------------------------------------------------------------ gegevens */

  async function refresh() {
    if (!enabled) return;
    try {
      shares = await listShares();
    } catch (e) {
      console.error(e);
      shares = [];
    }
    for (const s of shares) if (s.scanning && !progress.has(s.id)) progress.set(s.id, { phase: 'walk', done: 0, total: 0 });
    app.refreshSidebar();
  }

  if (enabled) {
    onScan((ev) => {
      if (ev.phase === 'done' || ev.phase === 'error') {
        progress.delete(ev.id);
        const label = shares.find((s) => s.id === ev.id)?.label || '';
        if (ev.phase === 'done') {
          app.toast(t('net.scanDone', { label, count: (ev.count ?? 0).toLocaleString() }));
          app.reload().then(refresh);
        } else {
          app.toast(`${label}: ${errorText(ev.code)}`);
          refresh();
        }
        return;
      }
      progress.set(ev.id, ev);
      app.refreshSidebar();
    });
    refresh();
  }

  function scan(id) {
    progress.set(id, { phase: 'walk', done: 0, total: 0 });
    app.refreshSidebar();
    scanShare(id).catch((e) => { console.error(e); progress.delete(id); app.refreshSidebar(); });
  }

  /** "Bibliotheek vernieuwen": ook alle netwerkmappen (alleen gewijzigde bestanden worden opnieuw gelezen). */
  function rescanAll() {
    for (const s of shares) if (!progress.has(s.id)) scan(s.id);
  }

  /* ------------------------------------------------------------ zijbalk */

  function countFor(s) {
    const p = progress.get(s.id);
    if (!p) return s.trackCount ? s.trackCount.toLocaleString() : '';
    if (p.phase === 'read' && p.total) return `${Math.floor((p.done / p.total) * 100)}%`;
    return '…';
  }

  function sidebarItems() {
    if (!enabled) return [];
    return [
      { type: 'header', label: t('sidebar.network') },
      ...shares.map((s) => ({ type: 'share', id: `share:${s.id}`, shareId: s.id, icon: 'network', label: s.label, count: countFor(s), busy: progress.has(s.id) })),
      { type: 'action', id: 'addshare', icon: 'plus', label: t('sidebar.addShare') },
    ];
  }

  /** OK (of OK vasthouden) op een map in de zijbalk. */
  function shareMenu(shareId) {
    const s = shares.find((x) => x.id === shareId);
    if (!s) return;
    app.openMenu(s.label, [
      [t('net.rescan'), () => scan(s.id)],
      [t('net.edit'), () => openForm(s)],
      [t('net.remove'), () => confirmRemove(s)],
    ]);
  }

  function confirmRemove(s) {
    app.openMenu(t('net.removeConfirm', { label: s.label }), [
      [t('net.removeYes'), async () => {
        await removeShare(s.id);
        progress.delete(s.id);
        app.toast(t('net.removed', { label: s.label }));
        await refresh();
        await app.reload();
      }],
      [t('net.cancel'), () => {}],
    ]);
  }

  /* ------------------------------------------------------------ formulier */

  const rows = () => [
    [$('.field[data-field="host"]', form), $('.find-btn', form)],
    ...FIELDS.slice(1).map((f) => [$(`.field[data-field="${f}"]`, form)]),
    $$('.form-buttons .push-btn', form),
  ];

  const zone = app.engine.add('shareform', new FormZone(rows, {
    onEdit: (input) => editField(input),
    onActivate: (btn) => onButton(btn.dataset.form),
  }));

  function editField(input) {
    input.focus();
    const len = input.value.length;
    try { input.setSelectionRange(len, len); } catch { /* type=password in oude WebViews */ }
    window.Capacitor?.Plugins?.Keyboard?.show?.().catch?.(() => {});
  }

  function input(f) { return $(`input[name="${f}"]`, form); }

  function values() {
    const v = Object.fromEntries(FIELDS.map((f) => [f, input(f).value.trim()]));
    v.password = input('password').value; // spaties kunnen bij een wachtwoord horen
    if (editing) v.id = editing.id;
    return v;
  }

  function openForm(share = null) {
    editing = share;
    $('.dialog-title', form).textContent = t(share ? 'net.editTitle' : 'net.addTitle');
    for (const f of FIELDS) input(f).value = share && f !== 'password' ? (share[f] || '') : '';
    input('password').placeholder = share?.hasPassword ? t('net.passwordKeep') : '';
    setStatus('');
    form.hidden = false;
    zone.setPos(0, 0);
    app.engine.openModal('shareform');
  }

  function closeForm() {
    if (form.hidden) return;
    document.activeElement?.blur?.();
    form.hidden = true;
    app.engine.closeModal();
  }

  function setStatus(text, kind = '') {
    status.textContent = text;
    status.className = `form-status ${kind}`;
  }

  async function onButton(what) {
    if (what === 'cancel') { closeForm(); return; }
    if (what === 'discover') { discover(); return; }
    if (busy) return;
    busy = true;
    form.classList.add('busy');
    setStatus(t('net.connecting'), 'busy');
    try {
      const v = values();
      const r = what === 'test' ? await testShare(v) : await saveShare(v);
      if (!r.ok) { setStatus(errorText(r.code, r.message), 'error'); return; }
      if (what === 'test') {
        setStatus(t('net.testOk', { folders: r.folders ?? 0, files: r.files ?? 0 }), 'ok');
        return;
      }
      closeForm();
      app.toast(t(editing ? 'net.saved' : 'net.added'));
      await refresh();
      scan(r.id);
    } catch (e) {
      console.error(e);
      setStatus(errorText('other', e?.message), 'error');
    } finally {
      busy = false;
      form.classList.remove('busy');
    }
  }

  /** "Servers zoeken": servers met gedeelde mappen tonen; de keuze vult het serverveld in. */
  async function discover() {
    if (busy) return;
    busy = true;
    form.classList.add('busy');
    setStatus(t('net.discovering'), 'busy');
    let servers = [];
    try {
      servers = await discoverServers();
    } catch (e) {
      console.error(e);
    } finally {
      busy = false;
      form.classList.remove('busy');
    }
    if (form.hidden) return; // intussen gesloten
    if (!servers.length) { setStatus(t('net.noServers'), 'error'); return; }
    setStatus('');
    app.openMenu(t('net.serversFound', { count: servers.length }), servers.map((sv) => [
      sv.name ? `${sv.name}  ·  ${sv.host}` : sv.host,
      () => {
        input('host').value = sv.host;
        setStatus(t('net.serverChosen', { name: sv.name || sv.host }), 'ok');
        zone.setPos(1); // door naar "Gedeelde map"
      },
    ]));
  }

  for (const b of $$('.form-buttons .push-btn, .find-btn', form)) {
    b.addEventListener('click', () => onButton(b.dataset.form));
  }
  for (const f of FIELDS) {
    const el = $(`.field[data-field="${f}"]`, form);
    el.addEventListener('click', () => { zone.setPos(FIELDS.indexOf(f)); editField(input(f)); });
  }
  form.addEventListener('click', (e) => { if (e.target === form) closeForm(); });

  /** Enter in een veld: door naar het volgende veld (of naar "Opslaan"). */
  function fieldDone() {
    if (form.hidden) return false;
    const r = zone.r + 1;
    if (r < FIELDS.length) { zone.setPos(r); editField(input(FIELDS[r])); } else zone.setPos(FIELDS.length, 1);
    return true;
  }

  /** Terug: eerst het veld verlaten, dan het formulier sluiten. */
  function back() {
    if (form.hidden) return false;
    if (document.activeElement?.tagName === 'INPUT') { document.activeElement.blur(); return true; }
    closeForm();
    return true;
  }

  return {
    enabled,
    sidebarItems,
    shareMenu,
    openForm,
    rescanAll,
    fieldDone,
    back,
    get open() { return !form.hidden; },
  };
}

export function errorText(code, message = '') {
  const known = ['host', 'connect', 'auth', 'guest', 'share', 'path', 'denied', 'missing'];
  return known.includes(code) ? t(`net.err.${code}`) : t('net.err.other', { message: message || '?' });
}
