/**
 * ShieldPlayer – opstart en de koppeling tussen bibliotheek, speler,
 * lijsten en de focus-engine.
 */
import { t, applyI18n, lang, langChoice, LANGUAGES, setLanguage } from './i18n.js';
import { listenKeys } from './keys.js';
import { FocusEngine, ListZone, ButtonZone, GridZone } from './focus.js';
import { VirtualList } from './virtual-list.js';
import { Library, albumKey } from './library.js';
import { Player } from './player.js';
import { connectMediaSession } from './media-session.js';
import { loadLibrary, requestAccess, openAppSettings, hasNativeLibrary } from './sources/index.js';
import { readLibraryCache, writeLibraryCache, signature } from './cache.js';
import { fmtTime, fmtTotal, escapeHtml, paintCover, letterOf, LETTERS } from './format.js';
import { setupNetwork } from './network-ui.js';
import { setupSearch } from './search-ui.js';
import { setupAlbums } from './albums-ui.js';
import { setupRadio } from './radio-ui.js';
import { findStationTrack } from './radio.js';
import { PlaylistStore } from './playlists.js';
import { setupPlaylists } from './playlists-ui.js';
import { setupCovers, applyCustomCovers } from './covers.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const SPEAKER = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 8.5a5 5 0 0 1 0 7" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
const IDLE_MS = 60_000; // na een minuut niets doen: "Nu aan het spelen" als screensaver
const SEEK_STEP = 10;

applyI18n();

// De bibliotheek wordt geladen na het opbouwen van de interface (zie onderaan),
// en kan later opnieuw geladen worden ("Bibliotheek vernieuwen").
let source = { tracks: [], playlists: [], resolveSrc: () => '' };
const lib = new Library([]);
let playlists = []; // van Android (m3u via MediaStore), alleen-lezen
const plStore = new PlaylistStore(); // eigen afspeellijsten
let ownLists = []; // eigen lijsten, opgezocht in de huidige bibliotheek

/** Afspeellijst (eigen of van Android) op id, met nummers. */
function findPlaylist(id) {
  return ownLists.find((p) => p.id === id) || playlists.find((p) => p.id === id);
}
const currentPlaylist = () => (state.source.startsWith('pl:') ? findPlaylist(state.source.slice(3)) : null);
const player = new Player((tr) => (tr.live ? tr.src : source.resolveSrc(tr)));
connectMediaSession(player);

const state = {
  source: 'music', // music | recent | upnext | pl:<id>
  songs: [],
  loading: true, // nog niets te tonen
  refreshing: false, // de cache staat er, de verse bibliotheek wordt geladen
  noAccess: false,
};

/* ================================================================ lijsten */

const browser = $('#browser');

const sideList = new VirtualList($('#side-list'), {
  selectable: (it) => it.type !== 'header',
  renderRow(row, it) {
    if (it.type === 'header') {
      row.classList.add('side-header');
      row.textContent = it.label;
      return;
    }
    row.classList.add('side-item');
    row.innerHTML = `<span class="icon icon-${it.icon}"></span><span class="label">${escapeHtml(it.label)}</span>`
      + (it.count ? `<span class="side-count">${it.count}</span>` : '');
    if (it.id === state.source) row.classList.add('current');
    if (it.busy) row.classList.add('busy');
  },
  onClick: (i) => { engine.focus('sidebar'); sideList.setIndex(i); onSidebarMove(); },
  onDblClick: () => sidebarZone.activate(),
});

const artistList = new VirtualList($('#col-artist .col-list'), {
  renderRow(row, it) {
    row.classList.toggle('all', it.kind === 'all');
    row.textContent = it.kind === 'all' ? t('browser.allArtists', { count: lib.artists.length }) : (it.name || t('unknown.artist'));
  },
  letterOf: (it) => (it.kind === 'all' ? null : letterOf(it.name)),
  onClick: (i) => { engine.focus('artists'); artistList.setIndex(i); refreshAlbums(); },
  onDblClick: () => engine.focus('albums'),
});

const albumList = new VirtualList($('#col-album .col-list'), {
  renderRow(row, it) {
    if (it.kind === 'all') {
      row.classList.add('all');
      row.textContent = it.count === 1 ? t('browser.allAlbumsOne') : t('browser.allAlbums', { count: it.count });
      return;
    }
    row.innerHTML = `<span class="grow">${escapeHtml(it.title || t('unknown.album'))}</span>`
      + (it.year ? `<span class="dim">${it.year}</span>` : '');
  },
  letterOf: (it) => (it.kind === 'all' ? null : letterOf(it.title)),
  onClick: (i) => { engine.focus('albums'); albumList.setIndex(i); refreshSongs(); },
  onDblClick: () => engine.focus('songs'),
});

const songList = new VirtualList($('#col-song .col-list'), {
  renderRow(row, tr, i) {
    const playing = player.current?.id === tr.id;
    row.classList.toggle('playing', playing);
    row.classList.toggle('moving', !!moving && i === moving.index);
    const ind = playing ? SPEAKER : '';
    if (isBrowseMode()) {
      const showArtist = artistList.current?.kind === 'all';
      row.innerHTML = `<span class="ind">${ind || (tr.trackNo || '')}</span>`
        + `<span class="grow">${escapeHtml(tr.title)}${showArtist ? `<span class="dim"> — ${escapeHtml(tr.artist)}</span>` : ''}</span>`
        + `<span class="time">${fmtTime(tr.duration)}</span>`;
    } else {
      row.classList.add('grid');
      row.innerHTML = `<span class="ind">${ind || i + 1}</span><span>${escapeHtml(tr.title)}</span>`
        + `<span>${escapeHtml(tr.artist || t('unknown.artist'))}</span><span>${escapeHtml(tr.album || t('unknown.album'))}</span>`
        + `<span class="time">${fmtTime(tr.duration)}</span>`;
    }
  },
  onClick: (i) => { engine.focus('songs'); songList.setIndex(i); },
  onDblClick: (i) => playSong(i),
});

/* ================================================================ zijbalk */

function sidebarItems() {
  const items = [
    { type: 'header', label: t('sidebar.library') },
    { type: 'source', id: 'search', icon: 'search', label: t('sidebar.search') },
    { type: 'source', id: 'music', icon: 'note', label: t('sidebar.music') },
    { type: 'source', id: 'albums', icon: 'album', label: t('sidebar.albums') },
    { type: 'source', id: 'radio', icon: 'radio', label: t('sidebar.radio') },
    { type: 'source', id: 'recent', icon: 'smart', label: t('sidebar.recent') },
    { type: 'source', id: 'upnext', icon: 'upnext', label: t('sidebar.upNext'), count: player.upNext().length || '' },
    { type: 'action', id: 'nowplaying', icon: 'speaker', label: t('sidebar.nowPlaying') },
  ];
  items.push({ type: 'header', label: t('sidebar.playlists') });
  for (const p of [...ownLists, ...playlists]) items.push({ type: 'source', id: `pl:${p.id}`, plId: p.id, icon: 'playlist', label: p.name });
  items.push({ type: 'action', id: 'newplaylist', icon: 'plus', label: t('pl.new') });
  items.push(...(net?.sidebarItems() ?? []));
  items.push({ type: 'header', label: t('sidebar.settings') });
  items.push({ type: 'action', id: 'rescan', icon: 'refresh', label: t('sidebar.rescan') });
  const theme = document.documentElement.dataset.theme;
  items.push({ type: 'action', id: 'theme', icon: 'gear', label: t('sidebar.theme', { value: t(`theme.${theme}`) }) });
  items.push({ type: 'action', id: 'lang', icon: 'globe', label: t('sidebar.lang', { value: langChoice === 'auto' ? `${t('lang.auto')} (${LANGUAGES[lang]})` : LANGUAGES[langChoice] }) });
  return items;
}

function refreshSidebar() {
  const keep = sideList.current?.id;
  const items = sidebarItems();
  const music = items.findIndex((it) => it.id === 'music');
  const found = keep ? items.findIndex((it) => it.id === keep) : -1;
  const idx = found >= 0 ? found : music;
  sideList.items = items;
  sideList.index = idx;
  sideList.measure();
}

/** Iets kiezen in de zijbalk toont het meteen (zoals in iTunes). */
function onSidebarMove() {
  const it = sideList.current;
  if (it?.type === 'source' && it.id !== state.source) setSource(it.id);
  sideList.render();
  updateHints();
}

function setSource(id, { artist = null, album = null, songId = null } = {}) {
  state.source = id;
  // Drie weergaven in het hoofdgebied: kolombrowser/lijst, Zoeken en Albums.
  const view = OWN_VIEWS.includes(id) ? id : 'browser';
  browser.hidden = view !== 'browser';
  for (const v of OWN_VIEWS) if (v !== view) ownView(v)?.hide();
  if (view !== 'browser') {
    ownView(view).show();
    updateSummary();
    sideList.render();
    return;
  }
  browser.classList.toggle('mode-browse', isBrowseMode());
  browser.classList.toggle('mode-list', !isBrowseMode());
  renderSongHeader();
  if (isBrowseMode()) {
    const artists = [{ kind: 'all' }, ...lib.artists.map((name) => ({ kind: 'artist', name }))];
    artistList.setItems(artists, artist === null ? 0 : Math.max(0, artists.findIndex((a) => a.name === artist)));
    refreshAlbums(album);
  } else {
    refreshSongs();
  }
  if (songId) {
    const i = state.songs.findIndex((s) => s.id === songId);
    if (i >= 0) songList.setIndex(i);
  }
  sideList.render();
}

function isBrowseMode() { return state.source === 'music'; }

const OWN_VIEWS = ['search', 'albums', 'radio']; // bronnen met een eigen weergave
function ownView(id) { return { search, albums, radio }[id]; }

/** De zone rechts van de zijbalk, afhankelijk van wat er getoond wordt. */
function contentZone() {
  if (isBrowseMode()) return 'artists';
  if (state.source === 'albums') return albums.contentZone();
  if (state.source === 'radio') return radio.contentZone();
  return state.source === 'search' ? 'searchkeys' : 'songs';
}

function refreshAlbums(selectKey = null) {
  const a = artistList.current;
  const albums = lib.albumsFor(a?.kind === 'artist' ? a.name : null);
  const items = [{ kind: 'all', count: albums.length }, ...albums];
  // Alle albums staan op titel (A–Z); die van één artiest op jaar.
  albumList.alphabetical = a?.kind !== 'artist';
  albumList.setItems(items, selectKey ? Math.max(0, items.findIndex((x) => x.key === selectKey)) : 0);
  refreshSongs();
}

function refreshSongs(keepIndex = false) {
  let songs;
  const src = state.source;
  if (src === 'music') {
    const a = artistList.current;
    const al = albumList.current;
    songs = lib.songsFor(a?.kind === 'artist' ? a.name : null, al?.kind === 'all' || !al ? null : al.key);
  } else if (src === 'recent') {
    songs = lib.recent(100);
  } else if (src === 'upnext') {
    songs = player.upNext();
  } else {
    songs = currentPlaylist()?.tracks || [];
  }
  state.songs = songs;
  songList.setItems(songs, keepIndex ? songList.index : 0);
  const empty = $('#col-song .empty-list');
  empty.hidden = songs.length > 0 || state.loading;
  if (state.noAccess) empty.textContent = t('empty.noAccess');
  else if (src === 'upnext') empty.textContent = t('empty.upNext');
  else if (currentPlaylist()?.own) empty.textContent = t('empty.playlist');
  else if (!lib.tracks.length) empty.textContent = t('empty.library');
  else empty.textContent = t('empty.list');
  updateSummary();
}

function renderSongHeader() {
  const h = $('#col-song .song-header');
  if (isBrowseMode()) {
    h.classList.remove('grid');
    h.textContent = t('columns.songs');
  } else {
    h.classList.add('grid');
    h.innerHTML = `<span></span><span>${t('columns.title')}</span><span>${t('columns.artist')}</span>`
      + `<span>${t('columns.album')}</span><span class="time">${t('columns.time')}</span>`;
  }
}

function updateSummary() {
  if (state.loading) { $('#status-summary').textContent = t('status.loading'); return; }
  if (OWN_VIEWS.includes(state.source)) {
    const view = ownView(state.source);
    $('#status-summary').textContent = view.summary() + (state.refreshing ? ` · ${t('status.updating')}` : '');
    return;
  }
  const total = state.songs.reduce((s, x) => s + (x.duration || 0), 0);
  const missing = currentPlaylist()?.missing;
  $('#status-summary').textContent = (state.songs.length
    ? t('summary.songs', { count: state.songs.length.toLocaleString(), time: fmtTotal(total) })
    : t('summary.empty'))
    + (missing ? ` · ${t('pl.missing', { count: missing })}` : '')
    + (state.refreshing ? ` · ${t('status.updating')}` : '');
}

/* ================================================================ afspelen */

function playSong(i) {
  if (state.source === 'upnext') player.jumpUpNext(i);
  else player.playList(state.songs, i);
}

function doAction(act) {
  switch (act) {
    case 'play': if (!player.toggle() && state.songs.length) playSong(engine.current === 'songs' ? songList.index : 0); break;
    case 'prev': player.prev(); break;
    case 'next': player.next(); break;
    case 'shuffle': player.setShuffle(!player.shuffle); break;
    case 'repeat': player.cycleRepeat(); break;
    case 'nowplaying': openNowPlaying(); break;
    default: break;
  }
}

/* ================================================================ zones */

const engine = new FocusEngine();
let lastBelowTop = 'artists';

const sidebarZone = engine.add('sidebar', new ListZone(sideList, {
  neighbors: { up: 'top', right: contentZone },
  onMove: onSidebarMove,
  onActivate() {
    const it = sideList.current;
    if (it.type === 'source') engine.focus(contentZone());
    else if (it.id === 'nowplaying') openNowPlaying();
    else if (it.id === 'theme') toggleTheme();
    else if (it.id === 'lang') openLanguageMenu();
    else if (it.id === 'rescan') { loadAndShow({ announce: true }); net.rescanAll(); }
    else if (it.id === 'addshare') net.openForm();
    else if (it.type === 'share') net.shareMenu(it.shareId);
    else if (it.id === 'newplaylist') pls.createNew().then((id) => id && showPlaylist(id));
  },
  onMenu() {
    const it = sideList.current;
    if (it?.type === 'share') net.shareMenu(it.shareId);
    else if (it?.plId) pls.listMenu(it.plId);
    else if (it?.id === 'upnext') pls.queueMenu();
  },
}));

engine.add('artists', new ListZone(artistList, {
  available: () => isBrowseMode(),
  neighbors: { left: 'sidebar', right: 'albums', up: 'top' },
  onMove: () => { refreshAlbums(); updateHints(); },
  onActivate: () => engine.focus('albums'),
  onMenu: () => openLetters('artists'),
}));

engine.add('albums', new ListZone(albumList, {
  available: () => isBrowseMode(),
  neighbors: { left: 'artists', right: 'songs', up: 'top' },
  onMove: () => refreshSongs(),
  onActivate: () => engine.focus('songs'),
  onMenu: () => openLetters('albums'),
}));

engine.add('songs', new ListZone(songList, {
  neighbors: { left: () => (isBrowseMode() ? 'albums' : 'sidebar'), up: 'top' },
  onActivate: playSong,
  onMenu: openSongMenu,
}));

const topButtons = () => $$('#topbar [data-act]');
engine.add('top', new ButtonZone(topButtons, {
  initial: 1,
  neighbors: { down: () => lastBelowTop },
  onActivate: (b) => doAction(b.dataset.act),
}));

const npButtons = () => $$('#np-overlay [data-act]');
engine.add('np', new ButtonZone(npButtons, {
  initial: 2,
  onActivate: (b) => doAction(b.dataset.act),
}));

const menuButtons = () => $$('#menu .menu-item');
const menuZone = engine.add('menu', new ButtonZone(menuButtons, {
  orientation: 'vertical',
  onActivate: (b, i) => { const fn = menuActions[i]; closeMenu(); fn?.(); },
}));

/* ---------------------------------------------------------------- A–Z-raster */

const lettersEl = $('#letters');
const letterButtons = () => $$('#letters .letter');
const lettersZone = engine.add('letters', new GridZone(letterButtons, {
  columns: 9,
  onActivate: (b) => pickLetter(b.dataset.letter),
}));
let lettersFor = null; // zone-id van de lijst waarin we springen

/** OK vasthouden in Artiesten of Albums: kies een beginletter. */
function openLetters(zoneId) {
  const list = engine.zones.get(zoneId).list;
  if (!list.canJump) return;
  lettersFor = zoneId;
  const present = list.lettersPresent();
  const cur = list.letterAt(list.index) || [...present][0];
  $('.letters-grid', lettersEl).replaceChildren(...LETTERS.map((l) => {
    const b = document.createElement('button');
    b.className = `letter${present.has(l) ? '' : ' absent'}`;
    b.dataset.letter = l;
    b.textContent = l;
    b.addEventListener('click', () => pickLetter(l));
    return b;
  }));
  lettersEl.hidden = false;
  lettersZone.index = Math.max(0, LETTERS.indexOf(cur));
  engine.openModal('letters');
}

function closeLetters() {
  lettersEl.hidden = true;
  engine.closeModal();
}

function pickLetter(letter) {
  const zone = engine.zones.get(lettersFor);
  closeLetters();
  if (zone.list.jumpToLetter(letter)) zone.onMove?.(zone.list.index);
}

engine.onChange = (id) => {
  if (['sidebar', 'artists', 'albums', 'songs', 'searchkeys', 'results', 'albumgrid', 'albumbtns', 'albumtracks'].includes(id)) lastBelowTop = id;
  updateHints();
};

for (const b of topButtons()) b.addEventListener('click', () => doAction(b.dataset.act));
for (const b of npButtons()) b.addEventListener('click', () => doAction(b.dataset.act));

/* ================================================================ netwerkmappen */

let net = null; // na de zones, zodat het formulier een eigen zone kan krijgen
net = setupNetwork({
  engine,
  toast: (m) => toast(m),
  openMenu: (title, opts) => openMenu(title, opts),
  refreshSidebar: () => refreshSidebar(),
  reload: () => loadAndShow({ quiet: true }),
  updateHints: () => updateHints(),
});

/* ================================================================ zoeken */

let search = null;
search = setupSearch({
  engine,
  lib,
  player,
  showInBrowser,
  openTrackMenu: (tr, play) => openTrackMenu(tr, play),
  updateSummary: () => updateSummary(),
  updateHints: () => updateHints(),
});

/* ================================================================ albums (hoezen) */

let albums = null;
albums = setupAlbums({
  engine,
  lib,
  player,
  openMenu: (title, opts) => openMenu(title, opts),
  openTrackMenu: (tr, play) => openTrackMenu(tr, play),
  showInBrowser,
  openLetters: (zoneId) => openLetters(zoneId),
  addToPlaylist: (tracks, label) => pls.addToMenu(tracks, label),
  coverItems: (tr) => covers.menuItems(tr),
  toast: (m) => toast(m),
  updateSummary: () => updateSummary(),
  updateHints: () => updateHints(),
});

/* ================================================================ albumhoezen */

const covers = setupCovers({
  engine,
  lib,
  toast: (m) => toast(m),
  repaint: (ids) => repaintCovers(ids),
  updateHints: () => updateHints(),
});

/** Hoezen van deze nummers opnieuw tekenen, waar ze ook staan. */
function repaintCovers(ids) {
  for (const el of $$('.cover[data-for]')) {
    if (ids.has(el.dataset.for)) paintCover(el, lib.byId.get(el.dataset.for) || player.current);
  }
}

/* ================================================================ internetradio */

let radio = null;
radio = setupRadio({
  engine,
  player,
  openMenu: (title, opts) => openMenu(title, opts),
  ask: (o) => pls.askName(o),
  toast: (m, ms) => toast(m, ms),
  updateSummary: () => updateSummary(),
  updateHints: () => updateHints(),
});

/* ================================================================ eigen afspeellijsten */

const pls = setupPlaylists({
  engine,
  store: plStore,
  player,
  openMenu: (title, opts) => openMenu(title, opts),
  toast: (m) => toast(m),
  showPlaylist: (id) => showPlaylist(id),
  resolved: (id) => findPlaylist(id),
});

function resolveOwnLists() {
  plStore.setLibrary(lib);
  ownLists = plStore.resolved();
}

// Lijst gewijzigd (toegevoegd, hernoemd, verwijderd, nummers verplaatst).
plStore.addEventListener('change', () => {
  resolveOwnLists();
  refreshSidebar();
  if (state.source.startsWith('pl:')) {
    if (currentPlaylist()) refreshSongs(true);
    else { sideList.setIndex(sideList.items.findIndex((it) => it.id === 'music')); setSource('music'); if (engine.current === 'songs') engine.focus('sidebar'); }
  }
});

function showPlaylist(id) {
  refreshSidebar();
  sideList.setIndex(sideList.items.findIndex((it) => it.id === `pl:${id}`));
  setSource(`pl:${id}`);
  engine.focus(state.songs.length ? 'songs' : 'sidebar');
}

/* ---------------------------------------------------------------- verplaatsen in een eigen lijst */

let moving = null; // { id, index } zolang een nummer verplaatst wordt

function startMove(i) {
  const pl = currentPlaylist();
  if (!pl?.own) return;
  moving = { id: pl.id, index: i };
  songList.el.classList.add('moving-mode');
  engine.focus('songs');
  songList.setIndex(i);
  updateHints();
}

function moveBy(d) {
  const pl = findPlaylist(moving.id);
  const i = moving.index;
  const j = i + d;
  if (!pl || j < 0 || j >= pl.tracks.length) return;
  moving.index = j;
  plStore.swapSlots(pl.id, pl.slots[i], pl.slots[j]); // → 'change' → lijst opnieuw
  songList.setIndex(j);
}

function endMove() {
  moving = null;
  songList.el.classList.remove('moving-mode');
  songList.render();
  updateHints();
}

/* ================================================================ menu */

let menuActions = [];

function openSongMenu(i) {
  const tr = state.songs[i];
  if (!tr) return;
  const extra = [];
  if (state.source === 'upnext') extra.push([t('menu.removeFromUpNext'), () => player.removeUpNext(i)]);
  const pl = currentPlaylist();
  if (pl?.own) {
    extra.push([t('pl.move'), () => startMove(i)]);
    extra.push([t('pl.removeFrom'), () => { plStore.removeSlot(pl.id, pl.slots[i]); toast(t('pl.removed', { title: tr.title, name: pl.name })); }]);
  }
  openTrackMenu(tr, () => playSong(i), extra);
}

/** Optiemenu voor een nummer (ook vanuit de zoekresultaten). */
function openTrackMenu(tr, play, extra = []) {
  const opts = [
    [t('menu.playNow'), play],
    [t('menu.playNext'), () => { player.playNext(tr); toast(t('toast.addedNext', { title: tr.title })); }],
    [t('menu.playLater'), () => { player.playLater(tr); toast(t('toast.addedLater', { title: tr.title })); }],
    [t('pl.addTo'), () => pls.addToMenu([tr], tr.title)],
    [t('menu.goToArtist'), () => goTo(tr, false)],
    [t('menu.goToAlbum'), () => goTo(tr, true)],
    ...covers.menuItems(tr),
    ...extra,
  ];
  openMenu(tr.title, opts);
}

function openMenu(title, opts) {
  menuActions = opts.map((o) => o[1]);
  $('#menu .menu-title').textContent = title;
  const items = $('#menu .menu-items');
  items.replaceChildren(...opts.map(([label], i) => {
    const b = document.createElement('button');
    b.className = 'menu-item';
    b.textContent = label;
    b.addEventListener('click', () => { menuZone.setIndex(i); menuZone.activate(); });
    return b;
  }));
  $('#menu').hidden = false;
  menuZone.index = 0;
  engine.openModal('menu');
}

/** Taalkeuze: Automatisch plus alle talen; na de keuze laadt de app opnieuw. */
function openLanguageMenu() {
  const codes = ['auto', ...Object.keys(LANGUAGES)];
  const label = (c) => (c === 'auto' ? `${t('lang.auto')} (${LANGUAGES[lang]})` : LANGUAGES[c]);
  openMenu(t('sidebar.lang', { value: '' }).replace(/[:：]\s*$/, ''), codes.map((c) => [(c === langChoice ? '✓ ' : '') + label(c), () => {
    if (c === langChoice) return;
    setLanguage(c);
    sessionStorage.setItem('shieldplayer.focusLang', '1');
    location.reload();
  }]));
  menuZone.setIndex(codes.indexOf(langChoice));
}

function closeMenu() {
  $('#menu').hidden = true;
  engine.closeModal();
}

/** Vanuit Zoeken: een artiest (en eventueel album) tonen in de kolombrowser. */
function showInBrowser({ artist, album = null }) {
  sideList.setIndex(sideList.items.findIndex((it) => it.id === 'music'));
  setSource('music', { artist, album });
  engine.focus(album ? 'songs' : 'albums');
}

function goTo(tr, album) {
  sideList.setIndex(sideList.items.findIndex((it) => it.id === 'music'));
  setSource('music', { artist: tr.albumArtist, album: album ? albumKey(tr) : null, songId: tr.id });
  engine.focus('songs');
}

/* ================================================================ bibliotheek laden */

let loadToken = 0;
let shownSig = null; // vingerafdruk van wat er nu op het scherm staat

/**
 * Laadt de bibliotheek (opnieuw) en toont hem. Op de Shield kan dat
 * betekenen dat we eerst om toestemming moeten vragen. Staat er al een
 * bibliotheek (uit de cache), dan blijft die zichtbaar tot de verse er is,
 * en wordt hij alleen vervangen als er iets veranderd is.
 */
async function loadAndShow({ announce = false, quiet = false } = {}) {
  const token = ++loadToken;
  state.refreshing = !state.loading;
  updateSummary();
  let res;
  try {
    res = await loadLibrary();
  } catch (e) {
    console.error(e);
    if (token !== loadToken) return;
    state.refreshing = false;
    toast(t('toast.loadFailed'));
    if (state.loading) { state.loading = false; applySource({ tracks: [], playlists: [], resolveSrc: () => '' }); } else updateSummary();
    return;
  }
  if (token !== loadToken) return;
  state.loading = false;
  state.refreshing = false;
  state.noAccess = !!res.needsAccess;
  const sig = signature(res);
  if (res.native) writeLibraryCache(res, sig);
  if (sig !== shownSig) {
    applySource({ playlists: [], resolveSrc: () => '', ...res });
    shownSig = sig;
  } else {
    source = res; // zelfde inhoud: lijsten en focus blijven precies staan
    refreshSongs(true);
  }
  if (res.needsAccess) {
    // Geen toegang tot de lokale muziek: netwerkmappen werken wel. Vraag
    // alleen om toestemming als er verder niets is, of als je zelf vernieuwt.
    if (!quiet && (announce || !res.tracks?.length)) showAccess(res.state);
    return;
  }
  if (announce) toast(t('toast.found', { count: lib.tracks.length.toLocaleString() }));
}

/** Toont een bibliotheek; wat geselecteerd was (artiest, album, nummer) blijft geselecteerd. */
function applySource(src) {
  const keep = {
    artist: artistList.current?.kind === 'artist' ? artistList.current.name : null,
    album: albumList.current?.key ?? null,
    songId: songList.current?.id ?? null,
  };
  source = src;
  lib.setTracks(src.tracks);
  applyCustomCovers(lib.tracks);
  playlists = src.playlists || [];
  resolveOwnLists();
  refreshSidebar();
  const valid = ['search', 'music', 'albums', 'radio', 'recent', 'upnext'].includes(state.source) || !!currentPlaylist();
  if (!valid) sideList.setIndex(sideList.items.findIndex((it) => it.id === 'music'));
  albums.refresh();
  setSource(valid ? state.source : 'music', valid ? keep : {});
  search.refresh();
  // Speelde de native speler al (app opnieuw geopend)? Neem die wachtrij over.
  player.restore((id) => lib.byId.get(id) || findStationTrack(id, t('radio.name')));
}

/** Opstarten: eerst de bibliotheek van de vorige keer, dan de verse. */
async function start() {
  const cached = hasNativeLibrary() ? await readLibraryCache() : null;
  if (cached && !shownSig) {
    state.loading = false;
    state.noAccess = cached.needsAccess;
    applySource({ ...cached, native: true, resolveSrc: (tr) => tr.src });
    shownSig = cached.sig;
  }
  loadAndShow();
}

/* ---------------------------------------------------------------- toestemming */

const accessEl = $('#access');
const accessButtons = () => $$('#access .push-btn');
const accessZone = engine.add('access', new ButtonZone(accessButtons, {
  onActivate: (b) => onAccessButton(b.dataset.access),
}));
let accessState = 'prompt';
let awaitingSettings = false;

function showAccess(st) {
  accessState = st;
  const denied = st === 'denied';
  $('.access-text', accessEl).textContent = t(denied ? 'access.textDenied' : 'access.text');
  $('[data-access="allow"]', accessEl).textContent = t(denied ? 'access.openSettings' : 'access.allow');
  if (accessEl.hidden) {
    accessEl.hidden = false;
    accessZone.index = 0;
    engine.openModal('access');
  }
}

function hideAccess() {
  if (accessEl.hidden) return;
  accessEl.hidden = true;
  engine.closeModal();
}

async function onAccessButton(what) {
  if (what === 'later') { hideAccess(); return; }
  if (accessState === 'denied') { awaitingSettings = true; openAppSettings(); return; } // terug via 'resume'
  const st = await requestAccess();
  if (st === 'granted') { hideAccess(); loadAndShow({ announce: true }); } else showAccess(st);
}

for (const b of accessButtons()) b.addEventListener('click', () => onAccessButton(b.dataset.access));

// Terug uit de Android-instellingen: opnieuw proberen.
window.Capacitor?.Plugins?.App?.addListener?.('resume', () => {
  if (!accessEl.hidden || awaitingSettings) {
    awaitingSettings = false;
    hideAccess();
    loadAndShow({ announce: true });
  }
});

/* ================================================================ Nu aan het spelen */

const overlay = $('#np-overlay');

function openNowPlaying() {
  if (!overlay.hidden) return;
  overlay.hidden = false;
  renderNowPlaying();
  engine.openModal('np');
}

function closeNowPlaying() {
  overlay.hidden = true;
  engine.closeModal();
}

/**
 * Wat er speelt, als drie regels. Een radiozender: het nummer dat de zender
 * meldt (als die dat doet), dan de artiest, dan de zender zelf.
 */
function nowLines(tr) {
  if (!tr) return null;
  if (!tr.live) return { title: tr.title, artist: tr.artist, album: tr.album, extra: tr.year };
  if (tr.nowTitle && tr.nowArtist) return { title: tr.nowTitle, artist: tr.nowArtist, album: tr.title };
  if (tr.nowTitle) return { title: tr.nowTitle, artist: tr.title, album: t('radio.name') };
  return { title: tr.title, artist: t('radio.name'), album: tr.album };
}

function renderNowPlaying() {
  const tr = player.current;
  const l = nowLines(tr);
  paintCover($('.cover', overlay), tr);
  $('.np-title', overlay).textContent = l ? l.title : t('app.name');
  $('.np-artist', overlay).textContent = l ? l.artist : '';
  $('.np-album', overlay).textContent = l ? [l.album, l.extra].filter(Boolean).join(' · ') : '';
  const nxt = player.upNext()[0];
  $('.np-upnext', overlay).textContent = nxt ? t('np.upNext', { title: nxt.title, artist: nxt.artist }) : '';
}

/* ================================================================ weergave */

function renderDisplay() {
  const tr = player.current;
  const l = nowLines(tr);
  const el = $('#topbar .np-text');
  el.innerHTML = l
    ? `<strong>${escapeHtml(l.title)}</strong>${[l.artist, l.album].filter(Boolean).map((x) => `<span class="sep">—</span>${escapeHtml(x)}`).join('')}`
    : `<span class="idle">${t('app.name')}</span>`;
  paintCover($('#artwork .cover'), tr);
}

function renderTime() {
  const d = player.duration;
  const tm = player.time;
  for (const root of [$('#topbar'), overlay]) {
    $('.np-elapsed', root).textContent = fmtTime(tm);
    const live = player.current?.live;
    $('.np-remaining', root).textContent = live ? t('radio.live') : player.current ? `-${fmtTime(d - tm)}` : '0:00';
    $('.bar-fill', root).style.width = !live && d ? `${(tm / d) * 100}%` : '0';
    root.classList.toggle('live', !!live);
  }
}

function renderState() {
  for (const b of $$('[data-act="play"]')) b.classList.toggle('playing', player.playing);
  for (const b of $$('[data-act="shuffle"]')) b.classList.toggle('active', player.shuffle);
  for (const b of $$('[data-act="repeat"]')) {
    b.classList.toggle('active', player.repeat !== 'off');
    b.classList.toggle('one', player.repeat === 'one');
  }
}

player.addEventListener('track', () => { renderDisplay(); renderNowPlaying(); songList.render(); search.renderRows(); radio.renderRows(); albums.renderPlaying(); renderTime(); });
player.addEventListener('error', () => {
  const tr = player.current;
  if (!tr) return;
  if (tr.live) toast(t('radio.cantPlay'), 4000);
  // Alleen "niet bereikbaar" als de server echt niet antwoordde (ShareUnavailableException)
  else if (tr.source === 'smb' && player.errorCode === 'ERROR_CODE_IO_NETWORK_CONNECTION_FAILED') toast(t('player.shareOffline', { title: tr.title }), 6000);
  else toast(t('player.cantPlay', { title: tr.title }), 5000);
});
player.addEventListener('time', renderTime);
player.addEventListener('state', renderState);
player.addEventListener('queue', () => {
  refreshSidebar();
  if (state.source === 'upnext') refreshSongs(true);
  if (!overlay.hidden) renderNowPlaying();
});

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('shieldplayer.theme', next);
  refreshSidebar();
}

let toastTimer;
function toast(msg, ms = 2500) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.append(el); }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

/** Onderaan staat altijd wat de knoppen van de remote nu doen. */
function updateHints() {
  const k = (key, label) => `<span class="hint"><kbd>${key}</kbd>${label}</span>`;
  const z = engine.current;
  let html = '';
  if (z === 'songs' && moving) html = k('▲ ▼', t('pl.moveHint')) + k(t('hint.ok'), t('pl.moveDone'));
  else if (z === 'songs') html = k(t('hint.ok'), t('hint.play')) + k(t('hint.hold'), t('hint.options')) + k('◀ ▶', t('hint.columns'));
  else if (z === 'artists' || z === 'albums') {
    html = k(t('hint.ok'), t('hint.open'));
    if (engine.zone.list.canJump) html += k(t('hint.holdArrows'), t('hint.perLetter')) + k(t('hint.hold'), 'A–Z');
    else html += k('◀ ▶', t('hint.columns'));
  }
  else if (z === 'sidebar' && sideList.current?.type === 'share') html = k('▲ ▼', '') + k(t('hint.ok'), t('hint.options'));
  else if (z === 'sidebar') html = k('▲ ▼', '') + k(t('hint.ok'), t('hint.open'));
  else if (z === 'np') html = k('⏪ ⏩', t('hint.seek')) + k(t('hint.back'), t('hint.close'));
  else if (z === 'letters') html = k(t('hint.ok'), t('hint.jump')) + k(t('hint.back'), t('hint.close'));
  else if (z === 'menu' || z === 'access') html = k(t('hint.back'), t('hint.close'));
  else if (z === 'albumgrid') html = k(t('hint.ok'), t('hint.open')) + k(t('hint.hold'), t('hint.options')) + k(t('hint.holdArrows'), t('hint.perLetter'));
  else if (z === 'albumbtns') html = k(t('hint.ok'), '') + k('▶', t('columns.songs')) + k(t('hint.back'), t('sidebar.albums'));
  else if (z === 'albumtracks') html = k(t('hint.ok'), t('hint.play')) + k(t('hint.hold'), t('hint.options')) + k(t('hint.back'), t('sidebar.albums'));
  else if (z === 'searchkeys') html = k(t('hint.ok'), t('hint.type')) + k('▶', t('hint.results'));
  else if (z === 'results') {
    const it = engine.zone.list.current;
    html = k(t('hint.ok'), it?.type === 'song' ? t('hint.play') : t('hint.open')) + (it?.type === 'song' ? k(t('hint.hold'), t('hint.options')) : '');
  }
  else if (z === 'radiomenu') html = k('▲ ▼', '') + k(t('hint.ok'), t('hint.open'));
  else if (z === 'radiokeys') html = k(t('hint.ok'), t('hint.type')) + k('▶', t('hint.results'));
  else if (z === 'radiolist') {
    const it = engine.zone.list.current;
    html = it?.type === 'group' ? k(t('hint.ok'), t('hint.open')) : k(t('hint.ok'), t('hint.play')) + k(t('hint.hold'), t('hint.options'));
    if (engine.zone.list.canJump) html += k(t('hint.holdArrows'), t('hint.perLetter'));
  }
  else if (z === 'prompt') html = k('▲', t('pl.name')) + k(t('hint.ok'), '') + k(t('hint.back'), t('hint.close'));
  else if (z === 'coverpick') html = k('◀ ▶ ▲ ▼', '') + k(t('hint.ok'), t('cover.choose')) + k(t('hint.back'), t('hint.close'));
  else if (z === 'shareform') html = k(t('hint.ok'), t('hint.edit')) + k('▲ ▼', '') + k(t('hint.back'), t('hint.close'));
  else html = k('◀ ▶', '') + k(t('hint.ok'), '');
  if (!['np', 'menu', 'access', 'letters', 'shareform', 'coverpick', 'prompt', 'albumbtns', 'albumtracks'].includes(z) && !moving) html += k(t('hint.back'), '');
  $('#status-hints').innerHTML = html;
}

/* ================================================================ invoer */

let lastInput = performance.now();

function onBack() {
  if (!$('#menu').hidden) return closeMenu(); // ook boven het formulier van een netwerkmap
  if (pls.back()) return;
  if (net.back()) return;
  if (covers.back()) return;
  if (!accessEl.hidden) return hideAccess();
  if (!lettersEl.hidden) return closeLetters();
  if (!overlay.hidden) return closeNowPlaying();
  if (albums.back()) return;
  if (radio.back()) return;
  const z = engine.current;
  const leftOf = { songs: isBrowseMode() ? 'albums' : 'sidebar', albums: 'artists', artists: 'sidebar', results: 'searchkeys', searchkeys: 'sidebar', albumgrid: 'sidebar', radiolist: 'radiomenu', radiokeys: 'radiomenu', radiomenu: 'sidebar', top: lastBelowTop };
  if (leftOf[z]) return engine.focus(leftOf[z]);
  // In de zijbalk: app naar de achtergrond (muziek blijft spelen).
  window.Capacitor?.Plugins?.App?.minimizeApp?.();
}

listenKeys((action, info) => {
  lastInput = performance.now();
  if (moving && engine.current === 'songs') {
    if (action === 'up' || action === 'down') { moveBy(action === 'up' ? -1 : 1); return; }
    if (action === 'ok' || action === 'back' || action === 'menu') { endMove(); return; }
  }
  switch (action) {
    case 'back': onBack(); return;
    case 'fieldDone': if (!pls.fieldDone()) net.fieldDone(); return;
    case 'char': (isRadioZone() ? radio : search).char(info.ch); return;
    case 'erase': (isRadioZone() ? radio : search).erase(); return;
    case 'playpause': doAction('play'); return;
    case 'next': player.next(); return;
    case 'prev': player.prev(); return;
    case 'ffwd': player.seekBy(SEEK_STEP); return;
    case 'rew': player.seekBy(-SEEK_STEP); return;
    case 'nowplaying': overlay.hidden ? openNowPlaying() : closeNowPlaying(); return;
    default: engine.handle(action, info);
  }
}, { typing: () => ['searchkeys', 'results'].includes(engine.current) || (radio.searching && isRadioZone()) });

function isRadioZone() { return ['radiomenu', 'radiokeys', 'radiolist'].includes(engine.current); }

window.addEventListener('pointermove', () => { lastInput = performance.now(); }, { passive: true });
$('#topbar .display').addEventListener('click', openNowPlaying);
overlay.addEventListener('click', (e) => { if (e.target.classList.contains('np-backdrop')) closeNowPlaying(); });
$('#menu').addEventListener('click', (e) => { if (e.target.id === 'menu') closeMenu(); });
lettersEl.addEventListener('click', (e) => { if (e.target === lettersEl) closeLetters(); });

setInterval(() => {
  if (player.playing && overlay.hidden && $('#menu').hidden && accessEl.hidden && lettersEl.hidden && !net.open && !pls.open && performance.now() - lastInput > IDLE_MS) openNowPlaying();
}, 5000);

/* ================================================================ start */

refreshSidebar();
sideList.setIndex(sideList.items.findIndex((it) => it.id === 'music'));
search.init();
setSource('music');
renderDisplay();
renderState();
renderTime();
if (sessionStorage.getItem('shieldplayer.focusLang')) {
  // Net een andere taal gekozen: terug op dezelfde plek in de zijbalk.
  sessionStorage.removeItem('shieldplayer.focusLang');
  sideList.setIndex(sideList.items.findIndex((it) => it.id === 'lang'));
  engine.focus('sidebar');
} else {
  engine.focus('artists');
}
start();
