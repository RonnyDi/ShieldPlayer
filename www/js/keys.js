/**
 * Afstandsbediening → acties
 * --------------------------
 * De Shield-remote stuurt in de Android-WebView gewone toetsenbordevents:
 *   D-pad            → ArrowUp / ArrowDown / ArrowLeft / ArrowRight
 *   middenknop (OK)  → Enter (Android KEYCODE_DPAD_CENTER)
 *   play/pauze       → MediaPlayPause (alleen als de app geen eigen MediaSession heeft)
 *   terug            → komt NIET als toets binnen, maar via Capacitor App 'backButton'
 * Op de pc werkt hetzelfde met pijltjes, Enter, Escape/Backspace en spatie,
 * zodat je alles in een gewone browser kunt ontwikkelen.
 *
 * OK kort indrukken = 'ok', OK vasthouden = 'menu' (zoals bij Android TV-apps).
 * Pijltjes vasthouden: de handler krijgt { held: true, heldMs } mee, zodat
 * lijsten per letter kunnen springen of sneller kunnen scrollen.
 * Staat de focus in een invoerveld, dan gaan toetsen naar dat veld; Enter
 * geeft dan de actie 'fieldDone'.
 */
const BY_KEY = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Enter: 'ok', NumpadEnter: 'ok', Select: 'ok',
  Escape: 'back', Backspace: 'back', GoBack: 'back', BrowserBack: 'back',
  ' ': 'playpause', MediaPlayPause: 'playpause', MediaPlay: 'playpause', MediaPause: 'playpause',
  MediaTrackNext: 'next', MediaTrackPrevious: 'prev',
  MediaFastForward: 'ffwd', MediaRewind: 'rew',
  ContextMenu: 'menu', m: 'menu', i: 'nowplaying', Info: 'nowplaying',
};
// Oudere WebViews vullen soms alleen keyCode in.
const BY_CODE = {
  38: 'up', 40: 'down', 37: 'left', 39: 'right', 13: 'ok', 23: 'ok',
  27: 'back', 8: 'back', 4: 'back',
  179: 'playpause', 85: 'playpause', 176: 'next', 87: 'next', 177: 'prev', 88: 'prev',
  228: 'ffwd', 90: 'ffwd', 227: 'rew', 89: 'rew', 82: 'menu',
};

const LONG_PRESS_MS = 550;
const HOLD_MS = 450; // zo lang ingedrukt = "vasthouden"

export function actionFor(e) {
  return BY_KEY[e.key] || BY_CODE[e.keyCode] || null;
}

/**
 * @param {(action: string, info?: { held: boolean, heldMs: number, ch?: string }) => void} handler
 * @param {object} [opts]
 * @param {() => boolean} [opts.typing]  true = er wordt gezocht: letters, cijfers en spatie
 *        van een (USB/Bluetooth-)toetsenbord worden 'char' ({ ch }), Backspace wordt 'erase'
 */
export function listenKeys(handler, { typing = () => false } = {}) {
  let okTimer = null;
  let okLong = false;
  let lastBack = { at: 0, via: '' };
  const downAt = new Map(); // toets → moment van indrukken

  const emit = (a, via = 'key', info) => {
    // 'back' kan bij sommige toestellen zowel als toets als via Capacitor
    // binnenkomen: komt dezelfde druk via de andere weg, dan negeren we die.
    if (a === 'back') {
      const now = performance.now();
      if (via !== lastBack.via && now - lastBack.at < 150) return;
      lastBack = { at: now, via };
    }
    handler(a, info);
  };

  window.addEventListener('keydown', (e) => {
    // Typen in een invoerveld (netwerkmap): letters, ◀▶ en wissen gaan naar
    // het veld. Enter/▲▼ verlaten het veld en gaan verder met navigeren.
    const el = document.activeElement;
    if (el && el.tagName === 'INPUT') {
      if (e.key === 'Enter' || e.keyCode === 13 || e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Escape') {
        e.preventDefault();
        el.blur();
        if (e.key === 'Enter' || e.keyCode === 13) handler('fieldDone');
        else if (e.key !== 'Escape') handler(e.key === 'ArrowUp' ? 'up' : 'down', {});
      }
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && typing()) {
      if (e.key.length === 1 && /[\p{L}\p{N} ]/u.test(e.key)) { e.preventDefault(); handler('char', { ch: e.key }); return; }
      if (e.key === 'Backspace') { e.preventDefault(); handler('erase'); return; }
    }
    const a = actionFor(e);
    if (!a || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (a === 'ok') {
      if (okTimer || okLong) return; // ingedrukt gehouden: auto-repeat negeren
      okTimer = setTimeout(() => { okTimer = null; okLong = true; emit('menu'); }, LONG_PRESS_MS);
      return;
    }
    const now = performance.now();
    if (!e.repeat || !downAt.has(e.key)) downAt.set(e.key, now);
    const heldMs = now - downAt.get(e.key);
    emit(a, 'key', { held: e.repeat && heldMs >= HOLD_MS, heldMs });
  });

  window.addEventListener('keyup', (e) => {
    downAt.delete(e.key);
    if (document.activeElement?.tagName === 'INPUT') return;
    if (actionFor(e) !== 'ok') return;
    e.preventDefault();
    if (okTimer) { clearTimeout(okTimer); okTimer = null; emit('ok'); }
    okLong = false;
  });

  // Capacitor: de terugknop van de remote.
  const App = window.Capacitor?.Plugins?.App;
  if (App?.addListener) App.addListener('backButton', () => emit('back', 'native'));
}
