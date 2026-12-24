/**
 * Netwerkmappen (SMB) – dunne laag over de native plugin "NetworkShares"
 * (android/.../NetworkSharesPlugin.java). Nummers van een netwerkmap
 * hebben als adres smb://<map-id>/<pad>; de native speler (ExoPlayer)
 * leest die rechtstreeks van de server, het hoesje staat lokaal op de Shield
 * (/_shieldplayer_/cover/<naam>.jpg).
 */
const plugin = () => window.Capacitor?.Plugins?.NetworkShares;

export const hasNetwork = () => !!(window.Capacitor?.isNativePlatform?.() && plugin());

/** @returns {Promise<Array<{id, host, share, path, username, hasPassword, label, trackCount, lastScan, scanning}>>} */
export async function listShares() {
  if (!hasNetwork()) return [];
  return (await plugin().list()).shares || [];
}

/** @returns {Promise<{ok: boolean, code?: string, message?: string, folders?: number, files?: number}>} */
export const testShare = (cfg) => plugin().test(cfg);
export const saveShare = (cfg) => plugin().save(cfg);
export const removeShare = (id) => plugin().remove({ id });
export const scanShare = (id) => plugin().scan({ id });
/** Servers met gedeelde mappen in het netwerk. @returns {Promise<Array<{host: string, name?: string}>>} */
export const discoverServers = async () => (await plugin().discover()).servers || [];

export async function getNetworkTracks() {
  if (!hasNetwork()) return [];
  try {
    return (await plugin().getTracks()).tracks || [];
  } catch (e) {
    console.error(e);
    return [];
  }
}

/** @param {(ev: {id, phase: 'walk'|'read'|'done'|'error', done, total, count?, code?}) => void} cb */
export function onScan(cb) {
  plugin()?.addListener?.('scan', cb);
}
