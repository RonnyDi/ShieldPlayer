/**
 * Eigen afspeellijsten
 * --------------------
 * Bewaard in localStorage (privé-opslag van de app op de Shield). Per nummer
 * staat naast het id ook titel, artiest en album: verandert het id (Android
 * kan MediaStore-nummers na een nieuwe scan een ander id geven), dan wordt
 * het nummer op die gegevens teruggevonden. Nummers die (even) niet in de
 * bibliotheek staan, bijvoorbeeld van een netwerkmap die uit staat, blijven
 * in de lijst bewaard en komen vanzelf terug.
 *
 * Afspeellijsten van Android zelf (m3u, via MediaStore) zijn alleen-lezen en
 * staan hier niet in.
 */
import { normalize } from './library.js';

const KEY = 'shieldplayer.playlists';
export const OWN_PREFIX = 'u'; // id's van eigen lijsten beginnen hiermee

/** @typedef {{ id: string, title: string, artist: string, album: string }} Entry */
/** @typedef {{ id: string, name: string, entries: Entry[], createdAt: number }} Playlist */

const matchKey = (t) => `${normalize(t.title)}\u0000${normalize(t.artist)}\u0000${normalize(t.album)}`;

export class PlaylistStore extends EventTarget {
  constructor() {
    super();
    /** @type {Playlist[]} */
    this.lists = [];
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
      if (Array.isArray(raw)) this.lists = raw.filter((p) => p && p.id && Array.isArray(p.entries));
    } catch { /* kapotte opslag: leeg beginnen */ }
    this.lookup = null;
  }

  save() {
    localStorage.setItem(KEY, JSON.stringify(this.lists));
    this.dispatchEvent(new Event('change'));
  }

  get(id) { return this.lists.find((p) => p.id === id); }

  /** Een vrije naam: "Afspeellijst 1", "Afspeellijst 2", … */
  suggestName(base) {
    const names = new Set(this.lists.map((p) => p.name.toLowerCase()));
    for (let n = 1; ; n++) if (!names.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
  }

  create(name, tracks = []) {
    const id = OWN_PREFIX + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    this.lists.push({ id, name, entries: tracks.map(toEntry), createdAt: Date.now() });
    this.save();
    return id;
  }

  rename(id, name) { const p = this.get(id); if (p) { p.name = name; this.save(); } }

  remove(id) { this.lists = this.lists.filter((p) => p.id !== id); this.save(); }

  /**
   * Voegt nummers toe die er nog niet in staan.
   * @returns {number} hoeveel er echt bijgekomen zijn
   */
  add(id, tracks) {
    const p = this.get(id);
    if (!p) return 0;
    const have = new Set(p.entries.map((e) => e.id));
    const fresh = tracks.filter((t) => !have.has(t.id) && (have.add(t.id), true));
    p.entries.push(...fresh.map(toEntry));
    if (fresh.length) this.save();
    return fresh.length;
  }

  /** @param {number} slot  plek in entries (zie resolve().slots) */
  removeSlot(id, slot) {
    const p = this.get(id);
    if (!p) return;
    p.entries.splice(slot, 1);
    this.save();
  }

  swapSlots(id, a, b) {
    const p = this.get(id);
    if (!p || a < 0 || b < 0 || a >= p.entries.length || b >= p.entries.length) return;
    [p.entries[a], p.entries[b]] = [p.entries[b], p.entries[a]];
    this.save();
  }

  /** Na het laden van een (nieuwe) bibliotheek. */
  setLibrary(lib) {
    this.lib = lib;
    this.lookup = null;
  }

  /**
   * Lijst met echte nummers uit de bibliotheek.
   * @returns {{ id, name, own: true, tracks: object[], slots: number[], missing: number }}
   *          slots[i] = plek in entries van tracks[i]
   */
  resolve(p) {
    if (!this.lookup && this.lib) {
      this.lookup = new Map();
      for (const t of this.lib.tracks) { const k = matchKey(t); if (!this.lookup.has(k)) this.lookup.set(k, t); }
    }
    const tracks = [];
    const slots = [];
    let changed = false;
    p.entries.forEach((e, i) => {
      let t = this.lib?.byId.get(e.id);
      if (!t && this.lookup) {
        t = this.lookup.get(matchKey(e));
        if (t) { e.id = t.id; changed = true; } // id veranderd: meteen bijwerken
      }
      if (t) { tracks.push(t); slots.push(i); }
    });
    if (changed) localStorage.setItem(KEY, JSON.stringify(this.lists));
    return { id: p.id, name: p.name, own: true, tracks, slots, missing: p.entries.length - tracks.length };
  }

  resolved() { return this.lists.map((p) => this.resolve(p)); }
}

function toEntry(t) {
  return { id: t.id, title: t.title || '', artist: t.artist || '', album: t.album || '' };
}
