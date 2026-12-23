/**
 * Minimale vertaallaag. De taal volgt de systeemtaal van de Shield
 * (navigator.language), met Engels als standaard voor talen die de app niet
 * kent. Bij Instellingen kan de gebruiker de taal ook vast kiezen.
 */
import en from './lang/en.js';
import de from './lang/de.js';
import es from './lang/es.js';
import fr from './lang/fr.js';
import it from './lang/it.js';
import nl from './lang/nl.js';
import pl from './lang/pl.js';
import ptBR from './lang/pt-BR.js';
import ptPT from './lang/pt-PT.js';
import sv from './lang/sv.js';

const STRINGS = { en, de, es, fr, it, nl, pl, 'pt-BR': ptBR, 'pt-PT': ptPT, sv };

const LANG_KEY = 'shieldplayer.lang';
/** Talen die de gebruiker kan kiezen; elke taal noemt zichzelf. */
export const LANGUAGES = {
  en: 'English', de: 'Deutsch', es: 'Español', fr: 'Français', it: 'Italiano', nl: 'Nederlands',
  pl: 'Polski', 'pt-BR': 'Português (Brasil)', 'pt-PT': 'Português (Portugal)', sv: 'Svenska',
};
const sysTag = navigator.language || 'en';
const [sysBase, sysRegion = ''] = sysTag.toLowerCase().split('-');
/** Systeemtaal omgezet naar een taal van de app (Portugees per regio), anders Engels. */
function systemLanguage() {
  if (sysBase === 'pt') return sysRegion === 'pt' ? 'pt-PT' : 'pt-BR';
  return STRINGS[sysBase] ? sysBase : 'en';
}
/** 'auto' (systeemtaal) of een vaste taal. */
export const langChoice = LANGUAGES[localStorage.getItem(LANG_KEY)] ? localStorage.getItem(LANG_KEY) : 'auto';
export const lang = langChoice !== 'auto' ? langChoice : systemLanguage();
const dict = STRINGS[lang];
/** Locale voor sorteren en getallen: de systeemregio als die bij de taal past. */
export const locale = lang.split('-')[0] === sysBase && !lang.includes('-') ? sysTag : lang;
document.documentElement.lang = lang;

/** Vaste taal kiezen ('auto' = systeemtaal); de app laadt daarna opnieuw. */
export function setLanguage(code) {
  if (code === 'auto' || !LANGUAGES[code]) localStorage.removeItem(LANG_KEY); else localStorage.setItem(LANG_KEY, code);
}

export function t(key, vars = {}) {
  const s = dict[key] ?? STRINGS.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}

export function applyI18n(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
}
