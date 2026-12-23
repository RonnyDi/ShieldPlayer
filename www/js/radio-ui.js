/**
 * Internetradio in de interface
 * -----------------------------
 *   links   een menu: Mijn zenders, Recent beluisterd, Zoeken, Populair,
 *           Landen, Genres, Zender toevoegen via adres…
 *   rechts  de zenders (of eerst de landen / genres)
 *   Zoeken  daartussen het letterraster van Zoeken; zoekt na een korte pauze
 *
 *   OK op een zender          → afspelen (de getoonde zenders worden de wachtrij,
 *                               dus ⏭/⏮ gaan naar de volgende/vorige zender)
 *   OK vasthouden op een zender → bewaren in / verwijderen uit Mijn zenders, naam wijzigen
 *   Terug in een land/genre   → terug naar de lijst van landen/genres
 */
import { t } from './i18n.js';
import { ListZone } from './focus.js';
import { VirtualList } from './virtual-list.js';
import { escapeHtml, collator, letterOf } from './format.js';
import { KeysZone, COLS, CHARS, SPECIAL } from './search-ui.js';
import { mine, recent, api, resolveAddress, stationTrack, logoUrl } from './radio.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const TABS = ['mine', 'recent', 'search', 'top', 'country', 'genre', 'add'];
const SEARCH_DELAY = 700;

/**
 * @param {object} app
 * @param {import('./focus.js').FocusEngine} app.engine
 * @param {import('./player.js').Player} app.player
 * @param {(title: string, opts: Array<[string, () => void]>) => void} app.openMenu
 * @param {(o: { title: string, value?: string, okLabel?: string, label?: string }) => Promise<string|null>} app.ask
 * @param {(msg: string, ms?: number) => void} app.toast
 * @param {() => void} app.updateSummary
 * @param {() => void} app.updateHints
 */
export function setupRadio(app) {
  const root = $('#radio');
  const crumb = $('.radio-crumb', root);
  const empty = $('.radio-results .empty-list', root);
  const queryEl = $('.query-text', root);

  let tab = 'mine';
  let query = '';
  let searchTimer = 0;
  let loadSeq = 0; // alleen het laatste antwoord telt
  let stations = []; // de getoonde zenders
  let groups = null; // { kind, items, index } als we in een land/genre zitten
  let status = ''; // 'loading' | 'error' | ''
  let title = '';

  /* ------------------------------------------------------------ menu */

  const menu = new VirtualList($('.radio-menu', root), {
    renderRow(row, it) {
      row.innerHTML = `<span class="icon icon-${it.icon}"></span><span class="grow">${escapeHtml(it.label)}</span>`;
      row.classList.toggle('current', it.id === tab);
    },
    onClick: (i) => { app.engine.focus('radiomenu'); menu.setIndex(i); select(menu.items[i].id); },
    onDblClick: (i) => activateMenu(i),
  });
  const icons = { mine: 'star', recent: 'recent', search: 'search', top: 'chart', country: 'globe', genre: 'tag', add: 'plus' };
  function menuItems() { return TABS.map((id) => ({ id, icon: icons[id], label: t(`radio.tab.${id}`) })); }

  let menuTimer = 0;
  app.engine.add('radiomenu', new ListZone(menu, {
    neighbors: { left: 'sidebar', up: 'top', right: () => (tab === 'search' ? 'radiokeys' : 'radiolist') },
    onMove(i) {
      // Kort wachten: wie snel door het menu loopt, laadt niet elke lijst.
      clearTimeout(menuTimer);
      const id = menu.items[i].id;
      if (id !== 'add') menuTimer = setTimeout(() => select(id), 350);
      app.updateHints();
    },
    onActivate: (i) => activateMenu(i),
  }));

  function activateMenu(i) {
    const id = menu.items[i].id;
    if (id === 'add') { addByAddress(); return; }
    clearTimeout(menuTimer);
    if (id !== tab) select(id);
    app.engine.focus(tab === 'search' ? 'radiokeys' : 'radiolist');
  }

  /* ------------------------------------------------------------ letters (Zoeken) */

  $('.search-keys', root).replaceChildren(
    ...CHARS.map((c) => key(c, c.toUpperCase())),
    ...SPECIAL.map((s) => key(s, t(`search.key.${s}`), 'wide')),
  );
  function key(value, label, cls = '') {
    const b = document.createElement('button');
    b.className = `skey ${cls}`.trim();
    b.dataset.key = value;
    b.textContent = label;
    b.addEventListener('click', () => { keysZone.setIndex($$('.skey', root).indexOf(b)); press(value); });
    return b;
  }
  const keysZone = app.engine.add('radiokeys', new KeysZone(() => $$('.skey', root), {
    columns: COLS,
    leaveEdges: true,
    neighbors: { left: 'radiomenu', right: 'radiolist', up: 'top' },
    onActivate: (b) => press(b.dataset.key),
  }));

  function press(k) {
    if (k === 'space') { if (query && !query.endsWith(' ')) setQuery(`${query} `); return; }
    if (k === 'erase') { setQuery(query.slice(0, -1)); return; }
    if (k === 'clear') { setQuery(''); return; }
    setQuery(query + k);
  }

  function setQuery(q) {
    query = q.replace(/^\s+/, '').toLowerCase();
    queryEl.textContent = query;
    root.classList.toggle('has-query', query.length > 0);
    localStorage.setItem('shieldplayer.radio.query', query);
    clearTimeout(searchTimer);
    if (query.trim().length < 2) {
      loadSeq++;
      setStations([], { title: t('radio.tab.search'), message: t('radio.searchStart') });
      return;
    }
    searchTimer = setTimeout(() => load(() => api.search(query.trim()), t('radio.searchFor', { query: query.trim() })), SEARCH_DELAY);
  }

  /* ------------------------------------------------------------ zenders */

  const list = new VirtualList($('.radio-results .col-list', root), {
    renderRow(row, it) {
      if (it.type === 'group') {
        row.innerHTML = `<span class="icon icon-${it.kind === 'country' ? 'globe' : 'tag'}"></span>`
          + `<span class="grow">${escapeHtml(it.name)}</span><span class="dim">${it.count.toLocaleString()}</span>`;
        return;
      }
      const s = it.st;
      const logo = logoUrl(s.favicon);
      const sub = [s.country, s.tags, s.bitrate ? `${s.bitrate} kbps` : '', s.codec].filter(Boolean).join(' · ');
      row.classList.toggle('playing', app.player.current?.id === stationTrack(s).id);
      row.innerHTML = `<span class="rlogo">${logo ? `<img src="${escapeHtml(logo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</span>`
        + `<span class="grow">${escapeHtml(s.name)}<span class="dim"> ${sub ? `— ${escapeHtml(sub)}` : ''}</span></span>`
        + (mine.has(s.url) ? '<span class="rstar">★</span>' : '');
      const img = $('img', row);
      if (img) img.onerror = () => img.remove();
    },
    onClick: (i) => { app.engine.focus('radiolist'); list.setIndex(i); },
    onDblClick: (i) => activate(i),
    letterOf: (it) => (it.type === 'group' ? letterOf(it.name) : null),
  });

  app.engine.add('radiolist', new ListZone(list, {
    neighbors: { left: () => (tab === 'search' ? 'radiokeys' : 'radiomenu'), up: 'top' },
    onMove: () => app.updateHints(),
    onActivate: (i) => activate(i),
    onMenu: (i) => stationMenu(i),
  }));

  function setStations(arr, { title: tt, message = '' } = {}) {
    stations = arr;
    title = tt ?? title;
    status = '';
    list.alphabetical = false;
    list.setItems(arr.map((st) => ({ type: 'station', st })));
    show(message || (arr.length ? '' : t('radio.none')));
  }

  function setGroups(kind, items, tt) {
    stations = [];
    title = tt;
    status = '';
    list.alphabetical = kind === 'country'; // genres blijven op populariteit
    list.setItems(items.map((g) => ({ type: 'group', kind, ...g })));
    show(items.length ? '' : t('radio.none'));
  }

  function show(message) {
    crumb.textContent = title;
    empty.hidden = !message;
    empty.textContent = message;
    app.updateSummary();
    app.updateHints();
  }

  /** Een lijst van Radio Browser laden; een ouder antwoord dat later binnenkomt telt niet meer. */
  async function load(fn, tt, kind = null) {
    const seq = ++loadSeq;
    title = tt;
    status = 'loading';
    stations = [];
    list.setItems([]);
    show(t('radio.loading'));
    try {
      const r = await fn();
      if (seq !== loadSeq) return;
      if (kind) setGroups(kind, r, tt);
      else setStations(r, { title: tt });
    } catch (e) {
      if (seq !== loadSeq) return;
      status = 'error';
      stations = [];
      list.setItems([]);
      show(t('radio.unreachable', { error: e?.message || String(e) }));
    }
  }

  async function select(id) {
    if (id === 'add') return;
    tab = id;
    groups = null;
    root.classList.toggle('searching', id === 'search');
    menu.render();
    if (id === 'mine') {
      setStations(mine.all(), { title: t('radio.tab.mine'), message: mine.all().length ? '' : t('radio.mineEmpty') });
    } else if (id === 'recent') {
      setStations(recent.all(), { title: t('radio.tab.recent'), message: recent.all().length ? '' : t('radio.recentEmpty') });
    } else if (id === 'search') {
      setQuery(query);
    } else if (id === 'top') {
      load(api.top, t('radio.tab.top'));
    } else if (id === 'country') {
      // Alfabetisch op de naam in de taal van de app; pijltje vasthouden springt per letter.
      load(async () => (await api.countries()).sort((a, b) => collator.compare(a.name, b.name)), t('radio.tab.country'), 'country');
    } else if (id === 'genre') {
      load(api.tags, t('radio.tab.genre'), 'genre');
    }
  }

  function activate(i) {
    const it = list.items[i];
    if (!it) return;
    if (it.type === 'group') {
      groups = { kind: it.kind, items: list.items.map(({ type, kind, ...g }) => g), index: i, title };
      load(() => (it.kind === 'country' ? api.byCountry(it.code) : api.byTag(it.name)), `${title} › ${it.name}`);
      return;
    }
    play(i);
  }

  /** De getoonde zenders worden de wachtrij, beginnend bij deze. */
  function play(i) {
    const st = stations[i];
    if (!st) return;
    const label = t('radio.name');
    app.player.playList(stations.map((s) => stationTrack(s, label)), i, { noShuffle: true });
    recent.add(st);
    api.click(st.uuid);
    if (tab === 'recent') {
      // Bovenaan zetten zonder de cursor te laten springen
      list.render();
    }
  }

  function stationMenu(i) {
    const it = list.items[i];
    if (!it || it.type !== 'station') { if (it) activate(i); return; }
    const st = it.st;
    const opts = [[t('albums.play'), () => play(i)]];
    if (mine.has(st.url)) {
      opts.push([t('radio.rename'), () => rename(st)]);
      opts.push([t('radio.removeMine'), () => {
        mine.remove(st.url);
        app.toast(t('radio.removed', { name: st.name }));
        if (tab === 'mine') select('mine'); else list.render();
      }]);
    } else {
      opts.push([t('radio.addMine'), () => {
        mine.add(st);
        app.toast(t('radio.added', { name: st.name }));
        list.render();
      }]);
    }
    if (tab === 'recent') {
      opts.push([t('radio.removeRecent'), () => { recent.remove(st.url); select('recent'); }]);
    }
    app.openMenu(st.name, opts);
  }

  async function rename(st) {
    const name = await app.ask({ title: t('radio.renameTitle'), value: st.name, label: t('pl.name') });
    if (!name) return;
    mine.rename(st.url, name);
    if (tab === 'mine') select('mine'); else list.render();
  }

  /** Zender toevoegen via adres: stream of .pls/.m3u, daarna een naam. */
  async function addByAddress() {
    const url = await app.ask({ title: t('radio.addTitle'), value: 'https://', label: t('radio.address'), okLabel: t('radio.next'), address: true });
    if (!url || url === 'https://') return;
    let stream;
    try {
      stream = await resolveAddress(url.trim());
    } catch (e) {
      app.toast(t('radio.badAddress', { error: e?.message || String(e) }), 6000);
      return;
    }
    let host = '';
    try { host = new URL(stream).hostname.replace(/^www\./, ''); } catch { /* ok */ }
    const name = await app.ask({ title: t('radio.nameTitle'), value: host || 'Radio', label: t('pl.name') });
    if (!name) return;
    mine.add({ uuid: '', name, url: stream });
    app.toast(t('radio.added', { name }));
    menu.setIndex(TABS.indexOf('mine'));
    select('mine');
  }

  /* ------------------------------------------------------------ naar buiten */

  menu.setItems(menuItems(), 0);
  query = localStorage.getItem('shieldplayer.radio.query') || '';
  queryEl.textContent = query;
  root.classList.toggle('has-query', query.length > 0);

  return {
    show() {
      root.hidden = false;
      menu.measure();
      list.measure();
      if (!list.items.length && status !== 'loading') select(mine.all().length ? tab : (tab === 'mine' ? 'top' : tab));
      menu.setIndex(TABS.indexOf(tab));
    },
    hide() { root.hidden = true; },
    get visible() { return !root.hidden; },
    get searching() { return !root.hidden && tab === 'search'; },
    contentZone: () => 'radiomenu',
    renderRows() { if (!root.hidden) list.render(); },
    char(ch) { if (tab === 'search') press(ch === ' ' ? 'space' : ch); },
    erase() { if (tab === 'search') press('erase'); },
    /** Terug: uit een land/genre naar de lijst ervan. */
    back() {
      if (root.hidden || app.engine.current !== 'radiolist' || !groups) return false;
      const g = groups;
      groups = null;
      loadSeq++;
      setGroups(g.kind, g.items, g.title);
      list.setIndex(g.index);
      return true;
    },
    summary() {
      if (status === 'loading') return `${title} · ${t('radio.loading')}`;
      if (!stations.length) return title || t('radio.title');
      return `${title} · ${t(stations.length === 1 ? 'radio.count1' : 'radio.count', { count: stations.length.toLocaleString() })}`;
    },
    keysZone,
  };
}
