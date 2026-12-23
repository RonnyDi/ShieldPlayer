/**
 * Bron voor de echte Shield: de native plugin "MusicLibrary"
 * (android/app/src/main/java/.../MusicLibraryPlugin.java) leest Android's
 * MediaStore uit. Elk nummer heeft al een afspeelbaar adres:
 *   src   = /_shieldplayer_/audio/<id>     (met spoelen, zie MediaRequestHandler.java)
 *   cover = /_shieldplayer_/art/<albumId>
 */
import { getNetworkTracks } from './network.js';

const plugin = () => window.Capacitor?.Plugins?.MusicLibrary;

export const hasNativeLibrary = () => !!(window.Capacitor?.isNativePlatform?.() && plugin());

/**
 * Muziek op de Shield zelf plus die van de netwerkmappen.
 * Zonder toestemming voor de lokale muziek komt er needsAccess + state bij,
 * maar de netwerkmappen werken dan gewoon.
 * @returns {Promise<{tracks, playlists, resolveSrc, native: true, needsAccess?: true, state?: string}>}
 */
export async function loadAndroidLibrary() {
  const p = plugin();
  const [{ state }, network] = await Promise.all([p.checkAccess(), getNetworkTracks()]);
  const base = { native: true, resolveSrc: (t) => t.src };
  if (state !== 'granted') return { ...base, needsAccess: true, state, tracks: network, playlists: [] };

  const { tracks = [], playlists = [] } = await p.getLibrary();
  const byId = new Map(tracks.map((t) => [t.id, t]));
  return {
    ...base,
    tracks: tracks.concat(network),
    playlists: playlists.map((pl) => ({
      id: pl.id,
      name: pl.name,
      tracks: pl.trackIds.map((id) => byId.get(id)).filter(Boolean),
    })),
  };
}

/** Toont de toestemmingsvraag van Android. @returns {Promise<string>} de nieuwe status */
export async function requestAccess() {
  const { state } = await plugin().requestAccess();
  return state;
}

export function openAppSettings() {
  return plugin().openAppSettings();
}
