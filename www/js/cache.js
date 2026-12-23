/**
 * Bibliotheek in de cache
 * -----------------------
 * Het uitlezen van de MediaStore en de netwerkmappen kost bij een grote
 * bibliotheek een paar seconden. Daarom bewaren we de laatst geladen
 * bibliotheek in IndexedDB (in de privé-opslag van de app). Bij het opstarten
 * staat die er meteen; de verse versie wordt op de achtergrond geladen en
 * vervangt hem alleen als er echt iets veranderd is (zie `signature`).
 *
 * Alleen de echte bibliotheek op de Shield wordt bewaard, niet de demo.
 */
import { hash } from './format.js';

const DB_NAME = 'shieldplayer';
const STORE = 'cache';
const KEY = 'library';
const FORMAT = 1; // ophogen als de vorm van een nummer verandert: oude cache wordt dan genegeerd

let dbPromise = null;

function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('Geen IndexedDB')); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
}

function run(mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

/** Vingerafdruk van een geladen bibliotheek: verandert als er iets te zien verandert. */
export function signature(res) {
  return `${res.tracks?.length || 0}:${hash(JSON.stringify([
    res.tracks || [],
    (res.playlists || []).map((p) => [p.id, p.name, p.tracks.map((t) => t.id)]),
    !!res.needsAccess,
  ]))}`;
}

/**
 * @returns {Promise<null | {tracks, playlists, needsAccess, state, sig, savedAt}>}
 *          met playlists al terugvertaald naar nummers
 */
export async function readLibraryCache() {
  try {
    const c = await run('readonly', (s) => s.get(KEY));
    if (!c || c.format !== FORMAT || !Array.isArray(c.tracks)) return null;
    const byId = new Map(c.tracks.map((t) => [t.id, t]));
    return {
      ...c,
      playlists: (c.playlists || []).map((p) => ({ id: p.id, name: p.name, tracks: p.trackIds.map((id) => byId.get(id)).filter(Boolean) })),
    };
  } catch (e) {
    console.warn('Cache lezen mislukt', e);
    return null;
  }
}

/** Bewaart een (verse) bibliotheek. Fouten zijn niet erg: dan is de volgende start gewoon wat trager. */
export async function writeLibraryCache(res, sig) {
  try {
    await run('readwrite', (s) => s.put({
      format: FORMAT,
      savedAt: Date.now(),
      sig,
      tracks: res.tracks || [],
      playlists: (res.playlists || []).map((p) => ({ id: p.id, name: p.name, trackIds: p.tracks.map((t) => t.id) })),
      needsAccess: !!res.needsAccess,
      state: res.state || 'granted',
    }, KEY));
  } catch (e) {
    console.warn('Cache schrijven mislukt', e);
  }
}
