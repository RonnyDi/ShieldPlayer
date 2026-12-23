/**
 * Focus-engine voor de D-pad
 * --------------------------
 * In plaats van "spatial navigation" over losse knoppen (onvoorspelbaar op
 * tv) werkt de app met een handvol vaste ZONES:
 *
 *              ┌────────────── top (knoppen, links/rechts) ──────────────┐
 *              │ sidebar │ artiesten │ albums │ nummers                   │
 *
 * Binnen een zone beweeg je met de D-pad; loop je tegen de rand, dan gaat
 * de focus naar de buurzone in die richting. Zo weet de gebruiker altijd
 * waar "links" en "rechts" heen gaan. Een modale laag (menu, Nu aan het
 * spelen) neemt de focus over en geeft die bij het sluiten terug.
 */
export class FocusEngine {
  constructor() {
    this.zones = new Map();
    this.current = null;
    this.modalStack = [];
    this.onChange = () => {};
  }

  add(id, zone) {
    zone.id = id;
    this.zones.set(id, zone);
    return zone;
  }

  get zone() { return this.zones.get(this.current); }

  focus(id) {
    const next = this.zones.get(id);
    if (!next) return;
    if (this.current && this.current !== id) this.zone?.setActive(false);
    this.current = id;
    next.setActive(true);
    this.onChange(id);
  }

  openModal(id) {
    this.modalStack.push(this.current);
    this.focus(id);
  }

  closeModal() {
    const back = this.modalStack.pop();
    if (back) this.focus(back);
  }

  get inModal() { return this.modalStack.length > 0; }

  /**
   * @param {string} action
   * @param {{ held?: boolean, heldMs?: number }} [info]  van keys.js: toets wordt vastgehouden
   * @returns {boolean} of de actie is afgehandeld
   */
  handle(action, info = {}) {
    const z = this.zone;
    if (!z) return false;
    if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
      if (z.move(action, info)) return true;
      // Vasthouden laat je nooit per ongeluk de zone uit schieten.
      if (info.held) return true;
      let target = z.neighbors?.[action];
      if (typeof target === 'function') target = target();
      if (target && this.zones.get(target)?.available()) {
        this.focus(target);
        return true;
      }
      return false;
    }
    if (action === 'ok') { z.activate?.(); return true; }
    if (action === 'menu') { return z.menu?.() ?? false; }
    return false;
  }
}

const LETTER_STEP_MS = 230; // vasthouden in een A–Z-lijst: zo vaak een letter verder
const FAST_AFTER_MS = 1500; // vasthouden in een gewone lijst: daarna 5 rijen per stap

/** Zone rond een VirtualList (verticaal). */
export class ListZone {
  constructor(vlist, { neighbors = {}, onMove, onActivate, onMenu, available } = {}) {
    this.list = vlist;
    this.neighbors = neighbors;
    this.onMove = onMove;
    this.onActivate = onActivate;
    this.onMenu = onMenu;
    this._available = available;
  }
  available() { return this._available ? this._available() : this.list.items.length > 0; }
  setActive(a) { this.list.setActive(a); }
  move(dir, info = {}) {
    if (dir !== 'up' && dir !== 'down') return false;
    const d = dir === 'up' ? -1 : 1;
    let moved;
    if (info.held && this.list.canJump) {
      // Vasthouden in een alfabetische lijst: per letter springen.
      const now = performance.now();
      if (now - (this.lastJump || 0) < LETTER_STEP_MS) return true;
      this.lastJump = now;
      moved = this.list.jumpLetter(d);
    } else if (info.held && info.heldMs > FAST_AFTER_MS) {
      moved = false;
      for (let i = 0; i < 5 && this.list.step(d); i++) moved = true;
    } else {
      moved = this.list.step(d);
      if (moved && info.held && this.list.canJump) this.list.showLetter(this.list.letterAt(this.list.index));
    }
    if (moved) this.onMove?.(this.list.index);
    return moved;
  }
  activate() { if (this.list.current !== undefined) this.onActivate?.(this.list.index); }
  menu() { if (!this.onMenu || this.list.current === undefined) return false; this.onMenu(this.list.index); return true; }
}

/** Zone met een rij (of kolom) knoppen. */
export class ButtonZone {
  /**
   * @param {() => HTMLElement[]} buttons
   * @param {object} opts
   * @param {'horizontal'|'vertical'} [opts.orientation]
   */
  constructor(buttons, { neighbors = {}, orientation = 'horizontal', onActivate, initial = 0 } = {}) {
    this.buttons = buttons;
    this.neighbors = neighbors;
    this.orientation = orientation;
    this.onActivate = onActivate;
    this.index = initial;
    this.active = false;
  }
  available() { return this.buttons().length > 0; }
  setActive(a) { this.active = a; this.paint(); }
  setIndex(i) { this.index = i; this.paint(); }
  paint() {
    this.buttons().forEach((b, i) => {
      b.classList.toggle('focus', this.active && i === this.index);
      if (this.active && i === this.index) b.scrollIntoView?.({ block: 'nearest' });
    });
  }
  move(dir) {
    const [back, fwd] = this.orientation === 'horizontal' ? ['left', 'right'] : ['up', 'down'];
    const n = this.buttons().length;
    if (dir === back && this.index > 0) { this.index--; this.paint(); return true; }
    if (dir === fwd && this.index < n - 1) { this.index++; this.paint(); return true; }
    return false;
  }
  activate() { const b = this.buttons()[this.index]; if (b) this.onActivate?.(b, this.index); }
}

/** Raster van knoppen (bijv. A–Z), bewegen in vier richtingen. */
export class GridZone extends ButtonZone {
  /** @param {{ columns: number, leaveEdges?: boolean }} opts  leaveEdges: ◀▶ aan de rand gaat naar de buurzone */
  constructor(buttons, { columns, leaveEdges = false, ...opts }) {
    super(buttons, opts);
    this.columns = columns;
    this.leaveEdges = leaveEdges;
  }
  move(dir) {
    const n = this.buttons().length;
    const c = this.columns;
    const col = this.index % c;
    let i = this.index;
    if (dir === 'left' && col > 0) i--;
    else if (dir === 'right' && col < c - 1 && i < n - 1) i++;
    else if (dir === 'up' && i - c >= 0) i -= c;
    else if (dir === 'down' && i + c < n) i += c;
    else if (dir === 'down' && Math.floor(i / c) < Math.floor((n - 1) / c)) i = n - 1; // korte laatste rij
    if (i === this.index) return !(this.leaveEdges && (dir === 'left' || dir === 'right' || dir === 'up')); // aan de rand
    this.index = i;
    this.paint();
    return true;
  }
}

/**
 * Formulier: rijen met elementen (een invoerveld per rij, onderaan een rij
 * knoppen). ▲▼ wisselt van rij, ◀▶ binnen een rij. OK op een veld geeft het
 * invoerveld echt de focus, zodat het schermtoetsenbord verschijnt.
 */
export class FormZone {
  /** @param {() => HTMLElement[][]} rows */
  constructor(rows, { onActivate, onEdit } = {}) {
    this.rows = rows;
    this.onActivate = onActivate;
    this.onEdit = onEdit;
    this.r = 0;
    this.c = 0;
    this.active = false;
    this.neighbors = {};
  }
  available() { return this.rows().length > 0; }
  get current() { return this.rows()[this.r]?.[this.c]; }
  setActive(a) { this.active = a; this.paint(); }
  setPos(r, c = 0) { this.r = r; this.c = c; this.paint(); }
  paint() {
    const cur = this.current;
    for (const row of this.rows()) for (const el of row) el.classList.toggle('focus', this.active && el === cur);
  }
  move(dir) {
    const rows = this.rows();
    if (dir === 'up' || dir === 'down') {
      const r = this.r + (dir === 'up' ? -1 : 1);
      if (r < 0 || r >= rows.length) return true; // aan de rand blijven
      this.r = r;
      this.c = Math.min(this.c, rows[r].length - 1);
    } else {
      const c = this.c + (dir === 'left' ? -1 : 1);
      if (c < 0 || c >= rows[this.r].length) return true;
      this.c = c;
    }
    this.paint();
    return true;
  }
  activate() {
    const el = this.current;
    if (!el) return;
    if (el.querySelector('input')) this.onEdit?.(el.querySelector('input'));
    else this.onActivate?.(el);
  }
}
