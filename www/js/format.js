import { t, locale } from './i18n.js';

export const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true });

export function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = String(sec % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** "7,5 uur" of "42 minuten", zoals de statusbalk van iTunes. */
export function fmtTotal(sec) {
  if (sec >= 3600) {
    const n = (sec / 3600).toLocaleString(locale, { maximumFractionDigits: 1 });
    return t('time.hours', { n });
  }
  return t('time.minutes', { n: Math.max(1, Math.round(sec / 60)) });
}

export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Letter voor A–Z-springen: "Émile" → E, "2Pac" of "" → #. */
export const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
export function letterOf(name) {
  const c = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().charAt(0).toUpperCase();
  return c >= 'A' && c <= 'Z' ? c : '#';
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}


const artState = new Map(); // url -> 'ok' | 'fail' | 'loading'
const artWaiting = new Map(); // url -> Set van functies die de hoes tonen zodra hij geladen is

/**
 * Vult een .cover-element. Eerst altijd een rustige kleurverloop-hoes met de
 * beginletter van het album; is er een echte hoes en laadt die, dan komt die
 * eroverheen. Albums zonder hoes houden zo gewoon de placeholder.
 */
export function paintCover(el, track) {
  el.dataset.for = track?.id || '';
  if (!track) {
    el.style.background = '';
    el.textContent = '';
    el.classList.add('empty');
    return;
  }
  el.classList.remove('empty');
  // Een radiozender: kleur en letter van de zender, het logo heel (niet bijgesneden).
  const h = (track.live ? hash(track.title) : hash(`${track.albumArtist}\u0000${track.album}`)) % 360;
  const gradient = `linear-gradient(135deg, hsl(${h} 38% 46%), hsl(${(h + 50) % 360} 45% 22%))`;
  el.style.background = gradient;
  el.textContent = ((track.live ? track.title : track.album || track.title) || '?').trim().charAt(0).toUpperCase();

  const url = track.cover;
  if (!url) return;
  const show = () => {
    if (el.dataset.for !== track.id) return; // intussen een ander nummer
    el.style.background = track.live
      ? `center / 78% no-repeat url("${url}"), ${gradient}`
      : `center / cover no-repeat url("${url}")`;
    el.textContent = '';
  };
  const st = artState.get(url);
  if (st === 'ok') return show();
  if (st === 'fail') return;
  // Laden (of al bezig): ook een element dat intussen opnieuw getekend is
  // (bijv. een tegel in het albumraster na scrollen) krijgt de hoes.
  if (!artWaiting.has(url)) artWaiting.set(url, new Set());
  artWaiting.get(url).add(show);
  if (st === 'loading') return;
  artState.set(url, 'loading');
  const img = new Image();
  const done = (ok) => {
    artState.set(url, ok ? 'ok' : 'fail');
    const fns = artWaiting.get(url);
    artWaiting.delete(url);
    if (ok) fns?.forEach((fn) => fn());
  };
  img.onload = () => done(true);
  img.onerror = () => done(false);
  img.src = url;
}
