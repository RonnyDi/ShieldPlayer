/**
 * Albums (hoezenraster)
 * ---------------------
 * Alle albums als hoezen in een raster, gesorteerd op artiest en jaar (zoals
 * de albumweergave van iTunes). D-pad = door het raster, ▲▼ vasthouden =
 * per beginletter van de artiest.
 *
 *   OK op een hoes          → albumpagina: grote hoes, Afspelen / Shuffle, nummers
 *   OK vasthouden op een hoes → Afspelen, Shuffle, Volgende/Later afspelen,
 *                               Ga naar artiest, Spring naar letter
 *   Terug op de albumpagina → terug naar dezelfde hoes in het raster
 */
import { t } from './i18n.js';
import { ButtonZone, ListZone } from './focus.js';
import { VirtualGrid } from './virtual-grid.js';
import { VirtualList } from './virtual-list.js';
import { albumKey } from './library.js';
import { collator, escapeHtml, fmtTime, fmtTotal, letterOf, paintCover } from './format.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const SPEAKER = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 8.5a5 5 0 0 1 0 7" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const LETTER_STEP_MS = 230;

/** Zone rond het raster; `list` heet zo zodat het A–Z-raster van app.js ermee kan werken. */
class AlbumGridZone {
  constructor(grid, { neighbors, onMove, onActivate, onMenu }) {
    this.list = grid;
    this.neighbors = neighbors;
    this.onMove = onMove;
    this.onActivate = onActivate;
    this.onMenu = onMenu;
  }
  available() { return this.list.items.length > 0; }
  setActive(a) { this.list.setActive(a); }
  move(dir, info = {}) {
    const vertical = dir === 'up' || dir === 'down';
    let moved;
    if (info.held && vertical && this.list.canJump) {
      const now = performance.now();
      if (now - (this.lastJump || 0) < LETTER_STEP_MS) return true;
      this.lastJump = now;
      moved = this.list.jumpLetter(dir === 'up' ? -1 : 1);
    } else {
      const before = this.list.index;
      moved = this.list.move(dir);
      if (this.list.index !== before) {
        this.onMove?.(this.list.index);
        if (info.held && vertical && this.list.canJump) this.list.showLetter(this.list.letterAt(this.list.index));
      }
      return moved;
    }
    if (moved) this.onMove?.(this.list.index);
    return moved;
  }
  activate() { if (this.list.current) this.onActivate?.(this.list.index); }
  menu() { if (!this.list.current) return false; this.onMenu?.(this.list.index); return true; }
}

/**
 * @param {object} app
 * @param {import('./focus.js').FocusEngine} app.engine
 * @param {import('./library.js').Library} app.lib
 * @param {import('./player.js').Player} app.player
 * @param {(title: string, opts: Array<[string, () => void]>) => void} app.openMenu
 * @param {(track, play: () => void) => void} app.openTrackMenu
 * @param {(o: { artist: string, album?: string }) => void} app.showInBrowser
 * @param {(zoneId: string) => void} app.openLetters
 * @param {(tracks: object[], label: string) => void} app.addToPlaylist
 * @param {(msg: string) => void} app.toast
 * @param {() => void} app.updateSummary
 * @param {() => void} app.updateHints
 */
export function setupAlbums(app) {
  const root = $('#albums');
  const detail = $('.album-detail', root);
  let opened = null; // album van de albumpagina
  let tracks = [];

  const isPlaying = (album) => !!app.player.current && albumKey(app.player.current) === album.key;

  /* ------------------------------------------------------------ raster */

  const grid = new VirtualGrid($('.album-grid', root), {
    letterOf: (a) => letterOf(a.artist),
    renderTile(tile, a) {
      tile.classList.toggle('playing', isPlaying(a));
      tile.innerHTML = '<div class="cover"></div>'
        + `<div class="gt-title">${isPlaying(a) ? SPEAKER : ''}${escapeHtml(a.title || t('unknown.album'))}</div>`
        + `<div class="gt-artist">${escapeHtml(a.artist || t('unknown.artist'))}</div>`;
      paintCover($('.cover', tile), a.first);
    },
    onClick: (i) => { app.engine.focus('albumgrid'); grid.setIndex(i); },
    onDblClick: (i) => open(i),
  });

  app.engine.add('albumgrid', new AlbumGridZone(grid, {
    neighbors: { left: 'sidebar', up: 'top' },
    onActivate: (i) => open(i),
    onMenu: (i) => albumMenu(grid.items[i]),
  }));

  function sortedAlbums() {
    return app.lib.albumsFor(null).slice().sort((a, b) =>
      collator.compare(a.artist, b.artist) || (a.year || 0) - (b.year || 0) || collator.compare(a.title, b.title));
  }

  /** Bibliotheek veranderd: raster opnieuw, zelfde album blijft geselecteerd. */
  function refresh() {
    const keep = grid.current?.key;
    const items = sortedAlbums();
    grid.setItems(items, keep ? Math.max(0, items.findIndex((a) => a.key === keep)) : 0);
    if (opened) {
      const again = items.find((a) => a.key === opened.key);
      if (again) fillDetail(again);
      else close();
    }
  }

  function songsOf(album) {
    return app.lib.songsFor(album.artist, album.key);
  }

  function albumMenu(album) {
    if (!album) return;
    const songs = songsOf(album);
    app.openMenu(album.title || t('unknown.album'), [
      [t('menu.playNow'), () => app.player.playList(songs, 0)],
      [t('albums.shuffle'), () => app.player.shuffleList(songs)],
      [t('menu.playNext'), () => { app.player.playNextAll(songs); app.toast(t('toast.addedNext', { title: album.title })); }],
      [t('menu.playLater'), () => { app.player.playLaterAll(songs); app.toast(t('toast.addedLater', { title: album.title })); }],
      [t('pl.addTo'), () => app.addToPlaylist(songs, album.title)],
      [t('menu.goToArtist'), () => app.showInBrowser({ artist: album.artist })],
      ...app.coverItems(album.first),
      [t('albums.jumpLetter'), () => app.openLetters('albumgrid')],
    ]);
  }

  /* ------------------------------------------------------------ albumpagina */

  const trackList = new VirtualList($('.ad-tracks .col-list', root), {
    renderRow(row, tr, i) {
      const playing = app.player.current?.id === tr.id;
      row.classList.toggle('playing', playing);
      const other = tr.artist && tr.artist !== tr.albumArtist;
      row.innerHTML = `<span class="ind">${playing ? SPEAKER : (tr.trackNo || i + 1)}</span>`
        + `<span class="grow">${escapeHtml(tr.title)}${other ? `<span class="dim"> — ${escapeHtml(tr.artist)}</span>` : ''}</span>`
        + `<span class="time">${fmtTime(tr.duration)}</span>`;
    },
    onClick: (i) => { app.engine.focus('albumtracks'); trackList.setIndex(i); },
    onDblClick: (i) => app.player.playList(tracks, i),
  });

  const buttons = () => $$('.ad-buttons .push-btn', root);
  const btnZone = app.engine.add('albumbtns', new ButtonZone(buttons, {
    neighbors: { left: 'sidebar', right: 'albumtracks', up: 'top' },
    onActivate: (b) => onButton(b.dataset.ad),
  }));
  app.engine.add('albumtracks', new ListZone(trackList, {
    neighbors: { left: 'albumbtns', up: 'top' },
    onActivate: (i) => app.player.playList(tracks, i),
    onMenu: (i) => app.openTrackMenu(tracks[i], () => app.player.playList(tracks, i)),
  }));
  for (const b of buttons()) b.addEventListener('click', () => onButton(b.dataset.ad));

  function onButton(what) {
    if (what === 'play') app.player.playList(tracks, 0);
    else if (what === 'shuffle') app.player.shuffleList(tracks);
  }

  function fillDetail(album) {
    opened = album;
    tracks = songsOf(album);
    paintCover($('.ad-side .cover', root), album.first);
    $('.ad-title', root).textContent = album.title || t('unknown.album');
    $('.ad-artist', root).textContent = album.artist || t('unknown.artist');
    const total = tracks.reduce((s, x) => s + (x.duration || 0), 0);
    const genre = tracks.find((x) => x.genre)?.genre;
    $('.ad-meta', root).textContent = [genre, album.year || null,
      t(tracks.length === 1 ? 'albums.oneSong' : 'albums.songs', { count: tracks.length }), fmtTotal(total)].filter(Boolean).join(' · ');
    trackList.setItems(tracks);
  }

  function open(i) {
    const album = grid.items[i];
    if (!album) return;
    fillDetail(album);
    root.classList.add('detail');
    detail.hidden = false;
    trackList.measure();
    btnZone.index = 0;
    app.engine.focus('albumbtns');
    app.updateSummary();
  }

  function close() {
    if (!opened) return;
    opened = null;
    detail.hidden = true;
    root.classList.remove('detail');
    grid.measure(); // het raster was verborgen: opnieuw opmeten en de hoes in beeld
    app.updateSummary();
  }

  /* ------------------------------------------------------------ naar buiten */

  return {
    show() {
      root.hidden = false;
      if (!grid.items.length) refresh();
      else grid.measure();
      if (opened) trackList.measure();
    },
    hide() { root.hidden = true; },
    refresh,
    /** Zone rechts van de zijbalk. */
    contentZone: () => (opened ? 'albumbtns' : 'albumgrid'),
    /** Terug: albumpagina dicht, focus naar de hoes. @returns {boolean} afgehandeld */
    back() {
      if (!opened || !['albumbtns', 'albumtracks'].includes(app.engine.current)) return false;
      close();
      app.engine.focus('albumgrid');
      return true;
    },
    renderPlaying() { grid.refreshTiles(); trackList.render(); },
    summary() {
      if (opened) {
        const total = tracks.reduce((s, x) => s + (x.duration || 0), 0);
        return t('summary.songs', { count: tracks.length.toLocaleString(), time: fmtTotal(total) });
      }
      const n = grid.items.length;
      return n === 1 ? t('albums.oneAlbum') : t('albums.count', { count: n.toLocaleString() });
    },
  };
}
