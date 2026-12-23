/**
 * Zoeken
 * ------
 * Links een letterraster (zoals in tv-apps: het Android-toetsenbord zou de
 * resultaten afdekken), rechts de resultaten die bij elke letter meteen
 * bijwerken, in drie groepen: Artiesten, Albums, Nummers.
 *
 *   letters  a–z, 0–9, en onderaan  [ spatie ][ ⌫ ][ wissen ]
 *   OK op een artiest → die artiest in de kolombrowser
 *   OK op een album   → de nummers van dat album
 *   OK op een nummer  → afspelen (de gevonden nummers worden de wachtrij)
 *   OK vasthouden op een nummer → het gewone optiemenu
 *
 * Een echt toetsenbord (USB/Bluetooth) typt ook gewoon mee.
 */
import { t } from './i18n.js';
import { GridZone, ListZone } from './focus.js';
import { VirtualList } from './virtual-list.js';
import { escapeHtml, fmtTime } from './format.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const COLS = 6;
export const CHARS = [...'abcdefghijklmnopqrstuvwxyz0123456789'];
export const SPECIAL = ['space', 'erase', 'clear']; // onderste rij, elk twee kolommen breed
const MAX = { artists: 30, albums: 50, songs: 300 };

/** Raster met een onderste rij van drie brede toetsen. */
export class KeysZone extends GridZone {
  move(dir) {
    const n = CHARS.length; // 36: zes volle rijen
    const i = this.index;
    if (i >= n) { // onderste rij
      const k = i - n;
      if (dir === 'up') this.index = n - COLS + k * 2;
      else if (dir === 'left' && k > 0) this.index--;
      else if (dir === 'right' && k < SPECIAL.length - 1) this.index++;
      else return dir === 'down'; // ◀▶ aan de rand: naar de buurzone
      this.paint();
      return true;
    }
    if (dir === 'down' && i + COLS >= n) {
      this.index = n + Math.floor((i % COLS) / 2);
      this.paint();
      return true;
    }
    return super.move(dir);
  }
}

/**
 * @param {object} app
 * @param {import('./focus.js').FocusEngine} app.engine
 * @param {import('./library.js').Library} app.lib
 * @param {import('./player.js').Player} app.player
 * @param {(o: { artist: string, album?: string }) => void} app.showInBrowser
 * @param {(track, play: () => void) => void} app.openTrackMenu
 * @param {() => void} app.updateSummary
 * @param {() => void} app.updateHints
 */
export function setupSearch(app) {
  const root = $('#search');
  const queryEl = $('.query-text', root);
  const empty = $('.search-results .empty-list', root);
  let query = '';
  let found = { artists: [], albums: [], songs: [] };

  /* ------------------------------------------------------------ letters */

  $('.search-keys', root).replaceChildren(
    ...CHARS.map((c) => key(c, c.toUpperCase())),
    ...SPECIAL.map((s) => key(s, t(`search.key.${s}`), 'wide')),
  );
  function key(value, label, cls = '') {
    const b = document.createElement('button');
    b.className = `skey ${cls}`.trim();
    b.dataset.key = value;
    b.textContent = label;
    b.addEventListener('click', () => { keysZone.setIndex($$('.skey', root).indexOf(b)); press(value); });
    return b;
  }

  const keysZone = app.engine.add('searchkeys', new KeysZone(() => $$('.skey', root), {
    columns: COLS,
    leaveEdges: true,
    neighbors: { left: 'sidebar', right: 'results', up: 'top' },
    onActivate: (b) => press(b.dataset.key),
  }));

  function press(k) {
    if (k === 'space') { if (query && !query.endsWith(' ')) type(' '); return; }
    if (k === 'erase') { erase(); return; }
    if (k === 'clear') { setQuery(''); return; }
    type(k);
  }

  function type(ch) { setQuery(query + ch.toLowerCase()); }
  function erase() { setQuery(query.slice(0, -1)); }

  function setQuery(q) {
    query = q.replace(/^\s+/, '');
    queryEl.textContent = query;
    root.classList.toggle('has-query', query.length > 0);
    update();
  }

  /* ------------------------------------------------------------ resultaten */

  const list = new VirtualList($('.search-results .col-list', root), {
    selectable: (it) => it.type !== 'header',
    renderRow(row, it) {
      if (it.type === 'header') {
        row.classList.add('result-header');
        row.textContent = it.label;
        return;
      }
      if (it.type === 'artist') {
        row.innerHTML = `<span class="icon icon-artist"></span><span class="grow">${escapeHtml(it.name || t('unknown.artist'))}</span>`;
      } else if (it.type === 'album') {
        row.innerHTML = `<span class="icon icon-album"></span><span class="grow">${escapeHtml(it.album.title || t('unknown.album'))}`
          + `<span class="dim"> — ${escapeHtml(it.album.artist || t('unknown.artist'))}</span></span>`
          + (it.album.year ? `<span class="dim">${it.album.year}</span>` : '');
      } else {
        const tr = it.track;
        row.classList.toggle('playing', app.player.current?.id === tr.id);
        row.innerHTML = `<span class="icon icon-note"></span><span class="grow">${escapeHtml(tr.title)}`
          + `<span class="dim"> — ${escapeHtml(tr.artist || t('unknown.artist'))} · ${escapeHtml(tr.album || t('unknown.album'))}</span></span>`
          + `<span class="time">${fmtTime(tr.duration)}</span>`;
      }
    },
    onClick: (i) => { app.engine.focus('results'); list.setIndex(i); },
    onDblClick: (i) => activate(i),
  });

  app.engine.add('results', new ListZone(list, {
    neighbors: { left: 'searchkeys', up: 'top' },
    onMove: () => app.updateHints(),
    onActivate: (i) => activate(i),
    onMenu: (i) => {
      const it = list.items[i];
      if (it?.type === 'song') app.openTrackMenu(it.track, () => playFrom(it.track));
      else if (it) activate(i);
    },
  }));

  function update() {
    const r = app.lib.search(query);
    found = r || { artists: [], albums: [], songs: [] };
    const items = [];
    const group = (kind, arr, map) => {
      if (!arr.length) return;
      const shown = arr.slice(0, MAX[kind]);
      const label = t(`search.${kind}`, { count: arr.length.toLocaleString() })
        + (shown.length < arr.length ? ` · ${t('search.first', { count: shown.length })}` : '');
      items.push({ type: 'header', label }, ...shown.map(map));
    };
    group('artists', found.artists, (name) => ({ type: 'artist', name }));
    group('albums', found.albums, (album) => ({ type: 'album', album }));
    group('songs', found.songs, (track) => ({ type: 'song', track }));
    list.setItems(items);
    empty.hidden = items.length > 0;
    empty.textContent = query.trim() ? t('search.none', { query: query.trim() }) : t('search.start');
    app.updateSummary();
  }

  function activate(i) {
    const it = list.items[i];
    if (!it) return;
    if (it.type === 'artist') app.showInBrowser({ artist: it.name });
    else if (it.type === 'album') app.showInBrowser({ artist: it.album.artist, album: it.album.key });
    else if (it.type === 'song') playFrom(it.track);
  }

  /** De gevonden nummers worden de wachtrij, beginnend bij dit nummer. */
  function playFrom(track) {
    const songs = found.songs.slice(0, MAX.songs);
    app.player.playList(songs, Math.max(0, songs.indexOf(track)));
  }

  /* ------------------------------------------------------------ naar buiten */

  return {
    show() { root.hidden = false; list.measure(); },
    hide() { root.hidden = true; },
    get visible() { return !root.hidden; },
    /** Bibliotheek veranderd (cache → vers, netwerkmap gescand): zoekopdracht opnieuw uitvoeren. */
    refresh() { if (query) update(); },
    renderRows() { list.render(); },
    char(ch) { type(ch); },
    erase,
    summary() {
      if (!query.trim()) return t('search.title');
      const parts = ['artists', 'albums', 'songs']
        .filter((kind) => found[kind].length)
        .map((kind) => t(`search.n.${kind}${found[kind].length === 1 ? '1' : ''}`, { count: found[kind].length.toLocaleString() }));
      return parts.length ? parts.join(', ') : t('search.title');
    },
    init() { setQuery(''); },
    keysZone,
  };
}
