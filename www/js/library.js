/**
 * Bibliotheekmodel: groepeert nummers in artiesten en albums, net als de
 * kolombrowser van iTunes. Een nummer ziet er zo uit:
 *   { id, title, artist, albumArtist, album, genre, year, trackNo, discNo,
 *     duration (s), addedAt (ms), cover (url|null), src (url, of null als de
 *     bron die pas bij het afspelen maakt) }
 */
import { collator } from './format.js';

const albumKey = (t) => `${t.albumArtist}\u0000${t.album}`;

export class Library {
  constructor(tracks = []) { this.setTracks(tracks); }

  setTracks(tracks) {
    for (const t of tracks) {
      t.albumArtist ||= t.artist || '';
      t.album ||= '';
    }
    this.tracks = tracks.slice().sort(byArtistAlbumTrack);
    this.byId = new Map(this.tracks.map((t) => [t.id, t]));
    this.artists = [...new Set(this.tracks.map((t) => t.albumArtist))].sort(collator.compare);
    this.searchIndex = null; // wordt bij de eerste zoekopdracht opgebouwd
  }

  /** Albums van één artiest (of alle als artist === null), op jaar en titel. */
  albumsFor(artist) {
    const map = new Map();
    for (const t of this.tracks) {
      if (artist !== null && t.albumArtist !== artist) continue;
      const k = albumKey(t);
      if (!map.has(k)) map.set(k, { key: k, title: t.album, artist: t.albumArtist, year: t.year || 0, first: t });
    }
    return [...map.values()].sort((a, b) =>
      (artist === null ? collator.compare(a.title, b.title) : (a.year - b.year) || collator.compare(a.title, b.title)));
  }

  songsFor(artist, album) {
    return this.tracks.filter((t) =>
      (artist === null || t.albumArtist === artist) && (album === null || albumKey(t) === album));
  }

  recent(limit = 100) {
    return this.tracks.slice().sort((a, b) => b.addedAt - a.addedAt).slice(0, limit);
  }

  /**
   * Zoeken: hoofdletters en accenten tellen niet mee ("beyonce" vindt
   * "Beyoncé"), en elk woord moet ergens voorkomen ("kreuners gent").
   * Wat met de zoekterm begint staat bovenaan, daarna wat een woord heeft dat
   * ermee begint, daarna de rest (in bibliotheekvolgorde).
   * @returns {{ artists: string[], albums: object[], songs: object[] } | null}  null bij een lege zoekterm
   */
  search(query) {
    const words = normalize(query).split(/\s+/).filter(Boolean);
    if (!words.length) return null;
    if (!this.searchIndex) {
      this.searchIndex = {
        artists: this.artists.map((name) => ({ item: name, key: normalize(name), all: normalize(name) })),
        albums: this.albumsFor(null).map((a) => ({ item: a, key: normalize(a.title), all: normalize(`${a.title} ${a.artist}`) })),
        songs: this.tracks.map((t) => ({ item: t, key: normalize(t.title), all: normalize(`${t.title} ${t.artist} ${t.albumArtist} ${t.album}`) })),
      };
    }
    const q = words.join(' ');
    const rank = (key) => (key.startsWith(q) ? 0 : ` ${key}`.includes(` ${words[0]}`) ? 1 : 2);
    const find = (list) => list
      .filter((e) => words.every((w) => e.all.includes(w)))
      .map((e, i) => ({ e, r: rank(e.key), i }))
      .sort((a, b) => a.r - b.r || a.i - b.i)
      .map((x) => x.e.item);
    return { artists: find(this.searchIndex.artists), albums: find(this.searchIndex.albums), songs: find(this.searchIndex.songs) };
  }
}

/** Voor zoeken: kleine letters, zonder accenten, leestekens als spatie. */
export function normalize(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function byArtistAlbumTrack(a, b) {
  return collator.compare(a.albumArtist, b.albumArtist)
    || (a.year || 0) - (b.year || 0)
    || collator.compare(a.album, b.album)
    || (a.discNo || 1) - (b.discNo || 1)
    || (a.trackNo || 0) - (b.trackNo || 0)
    || collator.compare(a.title, b.title);
}

export { albumKey };
