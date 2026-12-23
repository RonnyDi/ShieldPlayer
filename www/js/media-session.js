/**
 * Media Session API: titel/artiest/hoes doorgeven aan het systeem, en
 * play/pauze/volgende/vorige van de remote (en van Google Assistant,
 * Bluetooth-koptelefoons, enz.) laten binnenkomen.
 *
 * Alleen in de browser: op de Shield regelt PlaybackService.java dit native.
 */
export function connectMediaSession(player) {
  const ms = navigator.mediaSession;
  // Op de Shield heeft de native speler een echte MediaSession; dan niet dubbel.
  if (!ms || player.native) return;
  const set = (action, fn) => { try { ms.setActionHandler(action, fn); } catch { /* niet ondersteund */ } };
  set('play', () => player.toggle());
  set('pause', () => player.toggle());
  set('nexttrack', () => player.next());
  set('previoustrack', () => player.prev());
  set('seekforward', () => player.seekBy(10));
  set('seekbackward', () => player.seekBy(-10));

  player.addEventListener('track', () => {
    const t = player.current;
    if (!t || !window.MediaMetadata) return;
    ms.metadata = new MediaMetadata({
      title: t.title, artist: t.artist, album: t.album,
      artwork: t.cover ? [{ src: new URL(t.cover, location.href).href, sizes: '600x600', type: 'image/jpeg' }] : [],
    });
  });
  player.addEventListener('state', () => { ms.playbackState = player.playing ? 'playing' : 'paused'; });
}
