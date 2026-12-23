/**
 * VirtualGrid
 * -----------
 * Raster van tegels (albumhoezen) waarvan alleen de zichtbare rijen in de DOM
 * staan, net als VirtualList. Het aantal kolommen volgt uit de breedte.
 * Tegels die zichtbaar blijven worden hergebruikt (geen geflikker van hoezen
 * tijdens het scrollen); bij een andere selectie wisselt alleen een class.
 *
 * Springen per letter werkt precies als in VirtualList (dezelfde methodes).
 */
import { VirtualList } from './virtual-list.js';

const OVERSCAN_ROWS = 1;

export class VirtualGrid {
  /**
   * @param {HTMLElement} el  scrollcontainer
   * @param {object} opts
   * @param {(tile: HTMLElement, item: any, index: number) => void} opts.renderTile
   * @param {(item: any) => string|null} [opts.letterOf]
   * @param {number} [opts.tileRem]  gewenste minimale tegelbreedte in rem
   * @param {number} [opts.textRem]  hoogte van de tekst onder de hoes in rem
   */
  constructor(el, { renderTile, letterOf, onClick, onDblClick, tileRem = 7, textRem = 2.7 }) {
    this.el = el;
    this.renderTile = renderTile;
    this.letterOf = letterOf;
    this.alphabetical = !!letterOf;
    this.items = [];
    this.index = 0;
    this.active = false;
    this.tileRem = tileRem;
    this.textRem = textRem;
    this.cols = 1;
    this.tiles = new Map(); // index → element

    el.classList.add('vgrid');
    this.inner = document.createElement('div');
    this.inner.className = 'vgrid-inner';
    el.append(this.inner);

    el.addEventListener('scroll', () => this.render(), { passive: true });
    new ResizeObserver(() => this.measure()).observe(el);
    el.addEventListener('click', (e) => { const t = e.target.closest('.gtile'); if (t) onClick?.(+t.dataset.i); });
    el.addEventListener('dblclick', (e) => { const t = e.target.closest('.gtile'); if (t) onDblClick?.(+t.dataset.i); });
  }

  measure() {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const cs = getComputedStyle(this.el);
    const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const w = this.el.clientWidth - padX;
    if (w <= 0) return;
    this.gap = 1.1 * rem;
    this.cols = Math.max(1, Math.floor((w + this.gap) / (this.tileRem * rem + this.gap)));
    this.tileW = (w - this.gap * (this.cols - 1)) / this.cols;
    this.rowPx = this.tileW + this.textRem * rem + this.gap;
    this.padTop = parseFloat(cs.paddingTop);
    this.el.style.setProperty('--tile-w', `${this.tileW}px`);
    this.clearTiles();
    this.layout();
    this.ensureVisible();
    this.render();
  }

  layout() {
    const rows = Math.ceil(this.items.length / this.cols);
    this.inner.style.height = `${Math.max(0, rows * this.rowPx - this.gap)}px`;
  }

  clearTiles() {
    this.tiles.clear();
    this.inner.replaceChildren();
  }

  setItems(items, index = 0) {
    this.items = items;
    this.index = Math.max(0, Math.min(index, items.length - 1));
    this.clearTiles();
    if (!this.rowPx) { this.measure(); return; }
    this.layout();
    this.el.scrollTop = 0;
    this.ensureVisible();
    this.render();
  }

  get current() { return this.items[this.index]; }

  setActive(active) {
    this.active = active;
    this.el.classList.toggle('zone-active', active);
  }

  setIndex(i, toTop = false) {
    if (i < 0 || i >= this.items.length) return;
    this.index = i;
    if (toTop) this.el.scrollTop = Math.floor(i / this.cols) * this.rowPx;
    this.ensureVisible();
    this.render();
  }

  /**
   * D-pad in het raster.
   * @returns {boolean} false aan de rand (links in de eerste kolom, omhoog in de
   *          eerste rij), zodat de focus naar de buurzone kan
   */
  move(dir) {
    const n = this.items.length;
    const c = this.cols;
    const i = this.index;
    let j = i;
    if (dir === 'left') { if (i % c === 0) return false; j = i - 1; }
    else if (dir === 'right') { if (i % c === c - 1 || i === n - 1) return true; j = i + 1; }
    else if (dir === 'up') { if (i < c) return false; j = i - c; }
    else if (dir === 'down') {
      if (i + c < n) j = i + c;
      else if (Math.floor(i / c) < Math.floor((n - 1) / c)) j = n - 1; // korte laatste rij
      else return true;
    }
    this.setIndex(j);
    return true;
  }

  /** Vasthouden: een rij verder. @returns {boolean} of er bewogen is */
  step(d) {
    const j = this.index + d * this.cols;
    if (j < 0 || j >= this.items.length) return false;
    this.setIndex(j);
    return true;
  }

  ensureVisible() {
    const h = this.el.clientHeight;
    if (!h || !this.rowPx) return;
    const top = Math.floor(this.index / this.cols) * this.rowPx;
    const pad = this.rowPx * 0.25; // een stukje van de buurrij blijft zichtbaar
    let st = this.el.scrollTop;
    if (top - pad < st) st = top - pad;
    else if (top + this.rowPx + pad > st + h) st = top + this.rowPx + pad - h;
    this.el.scrollTop = Math.max(0, st);
  }

  render() {
    if (!this.rowPx) return;
    const st = this.el.scrollTop - this.padTop;
    const h = this.el.clientHeight;
    const firstRow = Math.max(0, Math.floor(st / this.rowPx) - OVERSCAN_ROWS);
    const lastRow = Math.ceil((st + h) / this.rowPx) + OVERSCAN_ROWS;
    const first = firstRow * this.cols;
    const last = Math.min(this.items.length, lastRow * this.cols);
    for (const [i, tile] of this.tiles) {
      if (i < first || i >= last) { tile.remove(); this.tiles.delete(i); }
    }
    for (let i = first; i < last; i++) {
      let tile = this.tiles.get(i);
      if (!tile) {
        tile = document.createElement('div');
        tile.className = 'gtile';
        tile.dataset.i = i;
        tile.style.transform = `translate(${(i % this.cols) * (this.tileW + this.gap)}px, ${Math.floor(i / this.cols) * this.rowPx}px)`;
        this.renderTile(tile, this.items[i], i);
        this.inner.append(tile);
        this.tiles.set(i, tile);
      }
      tile.classList.toggle('sel', i === this.index);
    }
  }

  /** Alle tegels opnieuw vullen (bijv. ander nummer aan het spelen). */
  refreshTiles() {
    for (const [i, tile] of this.tiles) this.renderTile(tile, this.items[i], i);
  }
}

// A–Z: dezelfde logica als in de lijsten.
for (const m of ['letterAt', 'lettersPresent', 'groupStart', 'jumpLetter', 'jumpToLetter', 'showLetter']) {
  VirtualGrid.prototype[m] = VirtualList.prototype[m];
}
Object.defineProperty(VirtualGrid.prototype, 'canJump', {
  get() { return this.alphabetical && this.items.length > 1; },
});
