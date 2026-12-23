/**
 * Eigen afspeellijsten in de interface
 * ------------------------------------
 * - naamvenster (#prompt): een voorgestelde naam staat al klaar en de focus
 *   staat op "Opslaan", dus met de remote is één keer OK genoeg. Wil je een
 *   eigen naam: ▲ naar het veld, OK opent het schermtoetsenbord.
 * - "Zet in afspeellijst…" (vanuit het menu van een nummer of album)
 * - menu van een eigen lijst: afspelen, shuffle, naam wijzigen, verwijderen
 */
import { t } from './i18n.js';
import { FormZone } from './focus.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/**
 * @param {object} app
 * @param {import('./focus.js').FocusEngine} app.engine
 * @param {import('./playlists.js').PlaylistStore} app.store
 * @param {import('./player.js').Player} app.player
 * @param {(title: string, opts: Array<[string, () => void]>) => void} app.openMenu
 * @param {(msg: string) => void} app.toast
 * @param {(id: string) => void} app.showPlaylist   lijst tonen in het hoofdgebied
 * @param {(id: string) => object|undefined} app.resolved  lijst met nummers (eigen of van Android)
 */
export function setupPlaylists(app) {
  const dlg = $('#prompt');
  const input = $('input', dlg);
  let pending = null; // resolve-functie van askName

  /* ------------------------------------------------------------ naamvenster */

  const rows = () => [[$('.field', dlg)], $$('.push-btn', dlg)];
  const zone = app.engine.add('prompt', new FormZone(rows, {
    onEdit: (el) => edit(el),
    onActivate: (b) => finish(b.dataset.prompt === 'ok'),
  }));

  function edit(el) {
    el.focus();
    try { el.setSelectionRange(el.value.length, el.value.length); } catch { /* ok */ }
    window.Capacitor?.Plugins?.Keyboard?.show?.().catch?.(() => {});
  }

  /** @returns {Promise<string|null>} de naam, of null bij annuleren */
  function askName({ title, value, okLabel, label, address = false }) {
    $('.dialog-title', dlg).textContent = title;
    $('[data-prompt="ok"]', dlg).textContent = okLabel || t('pl.save');
    $('.field-label', dlg).textContent = label || t('pl.name');
    input.type = address ? 'url' : 'text';
    input.maxLength = address ? 2000 : 80;
    input.value = value || '';
    dlg.hidden = false;
    // Een naam: op "Opslaan", de voorgestelde naam is meteen goed.
    // Een adres: op het veld, dat moet toch ingetypt worden.
    zone.setPos(address ? 0 : 1, 0);
    app.engine.openModal('prompt');
    return new Promise((resolve) => { pending = resolve; });
  }

  function finish(ok) {
    if (dlg.hidden) return;
    const name = input.value.trim();
    if (ok && !name) { zone.setPos(0); edit(input); return; }
    document.activeElement?.blur?.();
    dlg.hidden = true;
    app.engine.closeModal();
    const done = pending;
    pending = null;
    done?.(ok ? name : null);
  }

  for (const b of $$('.push-btn', dlg)) b.addEventListener('click', () => finish(b.dataset.prompt === 'ok'));
  $('.field', dlg).addEventListener('click', () => { zone.setPos(0); edit(input); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) finish(false); });

  /* ------------------------------------------------------------ acties */

  async function createNew(tracks = []) {
    const name = await askName({ title: t('pl.newTitle'), value: app.store.suggestName(t('pl.defaultName')), okLabel: t('pl.create') });
    if (!name) return null;
    const id = app.store.create(name, tracks);
    app.toast(tracks.length ? t('pl.created', { name, count: tracks.length }) : t('pl.createdEmpty', { name }));
    return id;
  }

  /** "Zet in afspeellijst…": kies een eigen lijst of maak een nieuwe. */
  function addToMenu(tracks, label) {
    if (!tracks.length) return;
    const opts = [[t('pl.newWith'), () => createNew(tracks)]];
    for (const p of app.store.lists) {
      opts.push([p.name, () => {
        const n = app.store.add(p.id, tracks);
        app.toast(n ? t('pl.added', { what: label, name: p.name }) : t('pl.already', { name: p.name }));
      }]);
    }
    app.openMenu(t('pl.addTitle', { what: label }), opts);
  }

  /** OK vasthouden op een afspeellijst in de zijbalk. */
  function listMenu(id) {
    const r = app.resolved(id);
    if (!r) return;
    const opts = [
      [t('menu.playNow'), () => r.tracks.length && app.player.playList(r.tracks, 0)],
      [t('albums.shuffle'), () => app.player.shuffleList(r.tracks)],
    ];
    if (r.own) {
      opts.push([t('pl.rename'), async () => {
        const name = await askName({ title: t('pl.renameTitle'), value: r.name, okLabel: t('pl.save') });
        if (name) app.store.rename(id, name);
      }]);
      opts.push([t('pl.delete'), () => app.openMenu(t('pl.deleteConfirm', { name: r.name }), [
        [t('pl.deleteYes'), () => { app.store.remove(id); app.toast(t('pl.deleted', { name: r.name })); }],
        [t('net.cancel'), () => {}],
      ])]);
    }
    app.openMenu(r.name, opts);
  }

  /** OK vasthouden op "Hierna": wachtrij bewaren. */
  function queueMenu() {
    const tracks = [app.player.current, ...app.player.upNext()].filter(Boolean);
    app.openMenu(t('sidebar.upNext'), [
      [t('pl.saveQueue'), async () => {
        if (!tracks.length) { app.toast(t('pl.queueEmpty')); return; }
        const id = await createNew(tracks);
        if (id) app.showPlaylist(id);
      }],
    ]);
  }

  return {
    askName,
    createNew,
    addToMenu,
    listMenu,
    queueMenu,
    get open() { return !dlg.hidden; },
    fieldDone() { if (dlg.hidden) return false; finish(true); return true; },
    back() {
      if (dlg.hidden) return false;
      if (document.activeElement === input) { input.blur(); return true; }
      finish(false);
      return true;
    },
  };
}
