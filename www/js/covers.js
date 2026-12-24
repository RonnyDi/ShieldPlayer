/**
 * Albumhoezen zoeken en kiezen
 * ----------------------------
 * OK ingedrukt houden op een album of nummer → "Albumhoes zoeken": het album
 * wordt opgezocht op MusicBrainz en de hoezen van de Cover Art Archive worden
 * als keuze getoond. De gekozen hoes bewaart de Shield zelf (native plugin
 * CoverArt, in files/covers); ze geldt voor alle nummers van dat album, ook op
 * de Nu aan het spelen-kaart. "Oorspronkelijke hoes" zet het weer terug.
 *
 * In een gewone browser (ontwikkelen) wordt alleen het adres van de hoes
 * onthouden.
 */
import { t } from './i18n.js';
import { GridZone } from './focus.js';
import { albumKey } from './library.js';
import { getText } from './radio.js';

const STORE = 'shieldplayer.covers';
const MB = 'https://musicbrainz.org/ws/2/release-group/';
const CAA = 'https://coverartarchive.org/release-group/';
const MAX = 8;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const nativePlugin = () => (window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins?.CoverArt : null);

/** albumKey → { cover, artUri, orig: { cover, artUri } } */
let custom = readStore();

function readStore() {
  try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; }
}
function writeStore() {
  localStorage.setItem(STORE, JSON.stringify(custom));
}

export const hasCustomCover = (tr) => !!custom[albumKey(tr)];

/** Zelf gekozen hoezen toepassen op (net geladen) nummers. */
export function applyCustomCovers(tracks) {
  for (const tr of tracks) {
    const c = custom[albumKey(tr)];
    if (c) { tr.cover = c.cover; tr.artUri = c.artUri || ''; }
  }
}

/** "Onbekend" van Android telt niet als naam. */
const clean = (s) => (/^<?unknown>?$/i.test((s || '').trim()) ? '' : (s || '').trim());
const lucene = (s) => s.replace(/[\\"]/g, '\\$&');

/** Albums op MusicBrainz zoeken. @returns {Promise<Array<{id, title, artist, year}>>} */
export async function searchReleaseGroups(album, artist) {
  const queries = [`releasegroup:"${lucene(album)}"${artist ? ` AND artist:"${lucene(artist)}"` : ''}`];
  if (artist) queries.push(`releasegroup:"${lucene(album)}"`); // niets gevonden met de artiest erbij
  for (const q of queries) {
    const url = `${MB}?query=${encodeURIComponent(q)}&fmt=json&limit=${MAX}`;
    let text;
    try {
      text = await getText(url);
    } catch (e) {
      // MusicBrainz is soms even bezet (503): na een seconde nog één keer
      if (!/503/.test(String(e?.message))) throw e;
      await new Promise((r) => setTimeout(r, 1200));
      text = await getText(url);
    }
    const groups = JSON.parse(text)['release-groups'] || [];
    if (groups.length) {
      return groups.slice(0, MAX).map((g) => ({
        id: g.id,
        title: g.title || '',
        artist: (g['artist-credit'] || []).map((a) => (a.name || '') + (a.joinphrase || '')).join(''),
        year: (g['first-release-date'] || '').slice(0, 4),
      }));
    }
  }
  return [];
}

/**
 * @param {object} app
 * @param {import('./focus.js').FocusEngine} app.engine
 * @param {import('./library.js').Library} app.lib
 * @param {(msg: string) => void} app.toast
 * @param {(ids: Set<string>) => void} app.repaint   hoezen van deze nummers opnieuw tekenen
 * @param {() => void} app.updateHints
 */
export function setupCovers(app) {
  const el = $('#cover-picker');
  const status = $('.cover-status', el);
  const choices = $('.cover-choices', el);
  let target = null; // { key, album, artist }
  let token = 0;
  let saving = false;

  const zone = app.engine.add('coverpick', new GridZone(() => $$('.cover-choice:not([hidden])', el), {
    columns: 4,
    onActivate: (b) => choose(b),
  }));

  function setStatus(text, kind = '') {
    status.textContent = text;
    status.className = `cover-status ${kind}`;
  }

  /** Menu-items voor een album of nummer. */
  function menuItems(tr) {
    if (!tr || tr.live || !clean(tr.album)) return [];
    const items = [[t('cover.search'), () => open(tr)]];
    if (hasCustomCover(tr)) items.push([t('cover.reset'), () => reset(tr)]);
    return items;
  }

  async function open(tr) {
    const my = ++token;
    target = { key: albumKey(tr), album: clean(tr.album), artist: clean(tr.albumArtist) || clean(tr.artist) };
    $('.dialog-title', el).textContent = t('cover.title', { album: target.album });
    choices.replaceChildren();
    setStatus(t('cover.searching'), 'busy');
    el.hidden = false;
    zone.index = 0;
    app.engine.openModal('coverpick');
    app.updateHints();

    let groups;
    try {
      groups = await searchReleaseGroups(target.album, target.artist);
    } catch (e) {
      console.error(e);
      if (my === token) setStatus(t('cover.error'), 'error');
      return;
    }
    if (my !== token || el.hidden) return;
    if (!groups.length) { setStatus(t('cover.none'), 'error'); return; }

    // Alle tegels in de volgorde van MusicBrainz; zichtbaar zodra de hoes er is.
    let pending = groups.length;
    let shown = 0;
    const settle = () => {
      if (--pending > 0 || my !== token) return;
      setStatus(shown ? '' : t('cover.none'), shown ? '' : 'error');
    };
    for (const g of groups) {
      const b = document.createElement('button');
      b.className = 'cover-choice';
      b.hidden = true;
      b.dataset.id = g.id;
      b.innerHTML = '<span class="cover"></span><span class="cc-title"></span><span class="cc-sub"></span>';
      $('.cc-title', b).textContent = g.title;
      $('.cc-sub', b).textContent = [g.artist, g.year].filter(Boolean).join(' · ');
      b.addEventListener('click', () => { zone.setIndex(zone.buttons().indexOf(b)); choose(b); });
      choices.append(b);
      const img = new Image();
      img.onload = () => {
        if (my !== token) return;
        $('.cover', b).style.background = `center / cover no-repeat url("${img.src}")`;
        b.hidden = false;
        shown++;
        zone.paint();
        settle();
      };
      img.onerror = () => { b.remove(); settle(); };
      img.src = `${CAA}${g.id}/front-250`;
    }
  }

  async function choose(b) {
    if (saving || !target) return;
    const url = `${CAA}${b.dataset.id}/front-500`;
    const plugin = nativePlugin();
    const key = target.key;
    saving = true;
    setStatus(t('cover.saving'), 'busy');
    try {
      const saved = plugin ? await plugin.save({ key, url }) : { cover: url, artUri: '' };
      const tracks = app.lib.tracks.filter((tr) => albumKey(tr) === key);
      const orig = custom[key]?.orig || { cover: tracks[0]?.cover ?? null, artUri: tracks[0]?.artUri || '' };
      custom[key] = { cover: saved.cover, artUri: saved.artUri || '', orig };
      writeStore();
      applyTo(tracks, custom[key]);
      close();
      app.toast(t('cover.saved', { album: target.album }));
    } catch (e) {
      console.error(e);
      setStatus(t('cover.failed'), 'error');
    } finally {
      saving = false;
    }
  }

  async function reset(tr) {
    const key = albumKey(tr);
    const c = custom[key];
    if (!c) return;
    try { await nativePlugin()?.remove({ key }); } catch (e) { console.error(e); }
    delete custom[key];
    writeStore();
    applyTo(app.lib.tracks.filter((x) => albumKey(x) === key), c.orig || { cover: null, artUri: '' });
    app.toast(t('cover.removed'));
  }

  function applyTo(tracks, c) {
    for (const tr of tracks) { tr.cover = c.cover; tr.artUri = c.artUri || ''; }
    app.repaint(new Set(tracks.map((tr) => tr.id)));
  }

  function close() {
    if (el.hidden) return;
    token++;
    el.hidden = true;
    app.engine.closeModal();
  }

  el.addEventListener('click', (e) => { if (e.target === el) close(); });

  return {
    menuItems,
    open,
    back() { if (el.hidden) return false; close(); return true; },
    get isOpen() { return !el.hidden; },
  };
}
