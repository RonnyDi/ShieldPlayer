/**
 * Internetradio: gegevens
 * -----------------------
 * - Mijn zenders en Recent beluisterd (localStorage)
 * - de zendergids van Radio Browser (www.radio-browser.info): een vrije,
 *   open, door vrijwilligers bijgehouden lijst van radiozenders, met een JSON-API
 * - een zender als "nummer" voor de Player (live: true)
 *
 * Overgenomen uit NeoAmp (www/js/radio.js), aangepast aan ShieldPlayer.
 * Op de Shield gaan de verzoeken via Android zelf (NativePlayer.httpGet):
 * geen CORS-gedoe en een nette User-Agent, zoals Radio Browser vraagt.
 */

import { t } from './i18n.js';

const FAV_KEY = 'shieldplayer.radio.mine';
const RECENT_KEY = 'shieldplayer.radio.recent';
const RECENT_MAX = 30;

const read = (key) => { try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; } };
const write = (key, v) => localStorage.setItem(key, JSON.stringify(v));

/* ================================================================ eigen lijsten */

export const mine = {
  all: () => read(FAV_KEY),
  has: (url) => read(FAV_KEY).some((s) => s.url === url),
  add(st) { write(FAV_KEY, [...read(FAV_KEY).filter((s) => s.url !== st.url), clean(st)]); },
  remove(url) { write(FAV_KEY, read(FAV_KEY).filter((s) => s.url !== url)); },
  rename(url, name) { write(FAV_KEY, read(FAV_KEY).map((s) => (s.url === url ? { ...s, name } : s))); },
};

export const recent = {
  all: () => read(RECENT_KEY),
  add(st) { write(RECENT_KEY, [clean(st), ...read(RECENT_KEY).filter((s) => s.url !== st.url)].slice(0, RECENT_MAX)); },
  remove(url) { write(RECENT_KEY, read(RECENT_KEY).filter((s) => s.url !== url)); },
};

function clean(s) {
  const { uuid = '', name = '', url = '', favicon = '', country = '', countrycode = '', tags = '', codec = '', bitrate = 0 } = s;
  return { uuid, name, url, favicon, country, countrycode, tags, codec, bitrate };
}

/* ================================================================ Radio Browser */

const FALLBACK = ['de1', 'de2', 'nl1', 'at1', 'fi1'].map((h) => `https://${h}.api.radio-browser.info`);
let servers = null;
let cur = 0;

const native = () => window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.NativePlayer?.httpGet;

/** Tekst ophalen: op de Shield via Android, in de browser met fetch. */
export async function getText(url) {
  if (native()) {
    const r = await window.Capacitor.Plugins.NativePlayer.httpGet({ url });
    if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
    return r.text;
  }
  const r = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

async function getServers() {
  if (servers) return servers;
  try {
    const list = JSON.parse(await getText('https://all.api.radio-browser.info/json/servers'))
      .map((s) => `https://${s.name}`)
      .filter((v, i, a) => a.indexOf(v) === i);
    servers = list.length ? shuffled(list) : shuffled(FALLBACK);
  } catch {
    servers = shuffled(FALLBACK);
  }
  return servers;
}

const shuffled = (a) => a.map((v) => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map((p) => p[1]);

/** Een pad van de API, met de volgende server als er één niet antwoordt. */
export async function rb(path) {
  const ss = await getServers();
  let err;
  for (let k = 0; k < ss.length; k++) {
    const base = ss[(cur + k) % ss.length];
    try {
      const data = JSON.parse(await getText(base + path));
      cur = (cur + k) % ss.length;
      return data;
    } catch (e) { err = e; }
  }
  throw err || new Error(t('radio.err.noServer'));
}

const Q = 'hidebroken=true&order=clickcount&reverse=true&limit=200';

const station = (s) => ({
  uuid: s.stationuuid,
  name: (s.name || '').trim() || 'Radio',
  url: s.url_resolved || s.url,
  favicon: s.favicon || '',
  country: s.country || '',
  countrycode: s.countrycode || '',
  tags: (s.tags || '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 3).join(', '),
  codec: s.codec || '',
  bitrate: s.bitrate || 0,
});

export const api = {
  top: async () => (await rb('/json/stations/topclick/200?hidebroken=true')).map(station),
  search: async (q) => (await rb(`/json/stations/search?name=${encodeURIComponent(q)}&${Q}`)).map(station),
  byCountry: async (code) => (await rb(`/json/stations/bycountrycodeexact/${encodeURIComponent(code)}?${Q}`)).map(station),
  byTag: async (tag) => (await rb(`/json/stations/bytagexact/${encodeURIComponent(tag)}?${Q}`)).map(station),
  async countries() {
    const r = (await rb('/json/countries?order=stationcount&reverse=true&hidebroken=true'))
      .filter((c) => c.iso_3166_1 && c.stationcount > 0);
    return r.map((c) => ({ code: c.iso_3166_1.toUpperCase(), name: countryName(c.iso_3166_1, c.name), count: c.stationcount }));
  },
  async tags() {
    return (await rb('/json/tags?order=stationcount&reverse=true&hidebroken=true&limit=250'))
      .filter((g) => g.name && g.stationcount > 2)
      .map((g) => ({ name: g.name, count: g.stationcount }));
  },
  /** Radio Browser telt wat beluisterd wordt (daar komt "Populair" vandaan). */
  click(uuid) { if (uuid) rb(`/json/url/${encodeURIComponent(uuid)}`).catch(() => {}); },
};

/** Landnaam in de taal van de app (Nederland i.p.v. The Netherlands). */
function countryName(code, fallback) {
  try {
    const lang = document.documentElement.lang || 'en';
    return new Intl.DisplayNames([lang], { type: 'region' }).of(code.toUpperCase()) || fallback;
  } catch { return fallback; }
}

/* ================================================================ eigen adres */

/**
 * Een adres dat de gebruiker intypt: de stream zelf, of een .pls/.m3u die
 * ernaar verwijst. HLS (.m3u8) speelt de native speler rechtstreeks.
 * @returns {Promise<string>} het adres van de stream
 */
export async function resolveAddress(url) {
  if (!/^https?:\/\//i.test(url)) throw new Error(t('radio.err.noHttp'));
  const path = url.split(/[?#]/)[0].toLowerCase();
  if (!path.endsWith('.pls') && !path.endsWith('.m3u')) return url;
  const text = await getText(url);
  const found = path.endsWith('.pls')
    ? [...text.matchAll(/^File\d+\s*=\s*(\S+)/gim)].map((m) => m[1])
    : text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const stream = found.find((u) => /^https?:\/\//i.test(u));
  if (!stream) throw new Error(t('radio.err.noStream'));
  return stream;
}

/* ================================================================ als nummer */

/** Het adres waarmee de WebView het logo kan laden (op de Shield via Android: ook http://). */
export function logoUrl(favicon) {
  if (!favicon || !/^https?:\/\//i.test(favicon)) return '';
  return window.Capacitor?.isNativePlatform?.() ? `/_shieldplayer_/logo?u=${encodeURIComponent(favicon)}` : favicon;
}

/** Een zender als "nummer" voor de Player. */
export function stationTrack(st, label) {
  return {
    id: `radio:${st.uuid || st.url}`,
    live: true,
    station: st,
    title: st.name,
    artist: label,
    album: st.country || '',
    albumArtist: '',
    duration: 0,
    contentUri: st.url, // native speler
    src: st.url, // <audio> in de browser
    artUri: /^https?:\/\//i.test(st.favicon) ? st.favicon : '',
    cover: logoUrl(st.favicon),
  };
}

/** Na het herstarten van de app: een zender uit de wachtrij van de native speler terugvinden. */
export function findStationTrack(id, label) {
  const url = id.startsWith('radio:') ? id.slice(6) : null;
  if (!url) return undefined;
  const st = [...mine.all(), ...recent.all()].find((s) => (s.uuid || s.url) === url);
  return st ? stationTrack(st, label) : undefined;
}
