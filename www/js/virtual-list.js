/**
 * VirtualList
 * -----------
 * Verticale lijst waarvan alleen de zichtbare rijen in de DOM staan, zodat
 * ook een bibliotheek van 20.000 nummers vlot blijft op de Shield.
 *
 * Er is geen echte DOM-focus: de lijst houdt zelf een `index` bij (de
 * geselecteerde rij) en een vlag `active` (deze lijst heeft de focus van de
 * remote). Precies zoals iTunes: geselecteerde rij in een lijst zonder focus =
 * grijsblauw, in de lijst met focus = helderblauw.
 */
import { LETTERS } from './format.js';

const OVERSCAN = 3;
const KEEP_ROWS = 2; // houd zoveel rijen ruimte boven/onder de selectie

export class VirtualList {
  /**
   * @param {HTMLElement} el      scrollcontainer
   * @param {object} opts
   * @param {(row: HTMLElement, item: any, index: number) => void} opts.renderRow
   * @param {(item: any) => boolean} [opts.selectable]
   * @param {(index: number) => void} [opts.onClick]
   * @param {(index: number) => void} [opts.onDblClick]
   * @param {(item: any) => string|null} [opts.letterOf]
   *        alleen voor alfabetisch gesorteerde lijsten: beginletter van een rij
   *        (null = rij telt niet mee, bijv. "Alle artiesten")
   */
  constructor(el, { renderRow, selectable = () => true, onClick, onDblClick, letterOf }) {
    this.el = el;
    this.renderRow = renderRow;
    this.selectable = selectable;
    this.items = [];
    this.index = 0;
    this.active = false;
    this.rowPx = 28;
    this.letterOf = letterOf;
    this.alphabetical = !!letterOf; // kan per lijst aan/uit (albums: alleen bij "Alle")

    el.classList.add('vlist');
    this.inner = document.createElement('div');
    this.inner.className = 'vlist-inner';
    el.append(this.inner);

    el.addEventListener('scroll', () => this.render(), { passive: true });
    new ResizeObserver(() => this.measure()).observe(el);

    // Muis/aanraking alleen als hulpmiddel tijdens het ontwikkelen.
    el.addEventListener('click', (e) => {
      const row = e.target.closest('.vrow');
      if (row && this.selectable(this.items[+row.dataset.i])) onClick?.(+row.dataset.i);
    });
    el.addEventListener('dblclick', (e) => {
      const row = e.target.closest('.vrow');
      if (row && this.selectable(this.items[+row.dataset.i])) onDblClick?.(+row.dataset.i);
    });
  }

  measure() {
    const probe = getComputedStyle(this.el).getPropertyValue('--row-h');
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    this.rowPx = (parseFloat(probe) || 1.75) * rem;
    this.inner.style.height = `${this.items.length * this.rowPx}px`;
    this.ensureVisible();
    this.render();
  }

  setItems(items, index = 0) {
    this.items = items;
    this.index = this.firstSelectable(Math.max(0, Math.min(index, items.length - 1)), 1);
    this.inner.style.height = `${items.length * this.rowPx}px`;
    this.el.scrollTop = 0;
    this.ensureVisible();
    this.render();
  }

  get current() { return this.items[this.index]; }

  /** @param {boolean} [toTop]  rij bovenaan zetten (na een sprong naar een letter) */
  setIndex(i, toTop = false) {
    if (i < 0 || i >= this.items.length) return;
    this.index = i;
    if (toTop) this.el.scrollTop = Math.max(0, (i - KEEP_ROWS) * this.rowPx);
    this.ensureVisible();
    this.render();
  }

  setActive(active) {
    this.active = active;
    this.el.classList.toggle('zone-active', active);
  }

  /** Eerste selecteerbare index vanaf i in richting dir (koppen overslaan). */
  firstSelectable(i, dir) {
    for (let j = i; j >= 0 && j < this.items.length; j += dir) {
      if (this.selectable(this.items[j])) return j;
    }
    return -1;
  }

  /** @returns {boolean} false als we al aan de rand zitten */
  step(dir) {
    const j = this.firstSelectable(this.index + dir, dir);
    if (j < 0) return false;
    this.setIndex(j);
    return true;
  }

  /* ------------------------------------------------------------ A–Z */

  get canJump() { return this.alphabetical && this.items.length > 1; }

  letterAt(i) {
    const it = this.items[i];
    return it === undefined ? null : this.letterOf(it);
  }

  /** Letters die in de lijst voorkomen. */
  lettersPresent() {
    const set = new Set();
    if (this.canJump) for (const it of this.items) { const l = this.letterOf(it); if (l) set.add(l); }
    return set;
  }

  /** Eerste rij van het blok met dezelfde letter als rij i. */
  groupStart(i) {
    const l = this.letterAt(i);
    while (i > 0 && this.letterAt(i - 1) === l) i--;
    return i;
  }

  /**
   * Naar de volgende letter (dir 1) of terug (dir -1). Terug gaat eerst naar
   * het begin van de huidige letter, net als "vorige" bij een cd-speler.
   * @returns {boolean} of er bewogen is
   */
  jumpLetter(dir) {
    const n = this.items.length;
    let i = this.index;
    const cur = this.letterAt(i);
    if (dir > 0) {
      while (i < n && (this.letterAt(i) === cur || this.letterAt(i) === null)) i++;
      if (i >= n) return false;
    } else {
      const start = cur === null ? i : this.groupStart(i);
      if (start < i) i = start;
      else {
        i = start - 1;
        while (i >= 0 && this.letterAt(i) === null) i--;
        if (i < 0) return false;
        i = this.groupStart(i);
      }
    }
    this.setIndex(i, true);
    this.showLetter(this.letterAt(i));
    return true;
  }

  /** Naar de eerste rij met deze letter, of anders de eerstvolgende letter. */
  jumpToLetter(letter) {
    const want = LETTERS.indexOf(letter);
    for (let i = 0; i < this.items.length; i++) {
      const l = this.letterAt(i);
      if (l !== null && LETTERS.indexOf(l) >= want) {
        this.setIndex(i, true);
        this.showLetter(l);
        return true;
      }
    }
    return false;
  }

  /** Grote letter midden in de kolom, die vanzelf weer verdwijnt. */
  showLetter(letter) {
    if (!letter) return;
    if (!this.bubble) {
      this.bubble = document.createElement('div');
      this.bubble.className = 'letter-bubble';
      this.el.parentElement.append(this.bubble);
    }
    this.bubble.textContent = letter;
    this.bubble.classList.add('show');
    clearTimeout(this.bubbleTimer);
    this.bubbleTimer = setTimeout(() => this.bubble.classList.remove('show'), 700);
  }

  ensureVisible() {
    const h = this.el.clientHeight;
    if (!h) return;
    const pad = this.rowPx * KEEP_ROWS;
    const top = this.index * this.rowPx;
    let st = this.el.scrollTop;
    if (top - pad < st) st = top - pad;
    else if (top + this.rowPx + pad > st + h) st = top + this.rowPx + pad - h;
    this.el.scrollTop = Math.max(0, st);
  }

  render() {
    const st = this.el.scrollTop;
    const h = this.el.clientHeight;
    const first = Math.max(0, Math.floor(st / this.rowPx) - OVERSCAN);
    const last = Math.min(this.items.length, Math.ceil((st + h) / this.rowPx) + OVERSCAN);
    const rows = [];
    for (let i = first; i < last; i++) {
      const row = document.createElement('div');
      row.className = `vrow${i % 2 ? ' alt' : ''}${i === this.index ? ' sel' : ''}`;
      row.dataset.i = i;
      row.style.transform = `translateY(${i * this.rowPx}px)`;
      row.style.height = `${this.rowPx}px`;
      this.renderRow(row, this.items[i], i);
      rows.push(row);
    }
    this.inner.replaceChildren(...rows);
  }
}
