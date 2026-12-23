// Engelse schermafbeeldingen voor de README (docs/en/). Gebruik: npm run dev, dan
// NODE_PATH=$(npm root -g) node scripts/screenshots-en.cjs  (Playwright nodig).
const { chromium } = require('playwright');
const OUT = require('path').join(__dirname, '..', 'docs', 'en') + '/';
const STATIONS = [
  ['Coastline FM', 'Netherlands', 'pop, hits', 'MP3', 128, '#e5484d'], ['Night Owl Jazz', 'United Kingdom', 'jazz, smooth jazz', 'AAC', 96, '#3e63dd'],
  ['Radio Meridian', 'Belgium', 'news, talk', 'MP3', 128, '#f76b15'], ['Northern Classics', 'Germany', 'classical', 'AAC', 192, '#8e4ec6'],
  ['Static Wave', 'United States', 'rock, alternative', 'MP3', 192, '#30a46c'], ['Lounge 24', 'France', 'lounge, chillout', 'AAC', 128, '#d6409f'],
  ['Folk Corner', 'Ireland', 'folk, acoustic', 'MP3', 128, '#a18072'], ['Electric Avenue', 'Sweden', 'electronic, dance', 'MP3', 320, '#0090ff'],
  ['Soul Kitchen Radio', 'United States', 'soul, r&b', 'AAC', 128, '#ffb224'], ['Ambient Orbit', 'Iceland', 'ambient', 'OGG', 128, '#12a594'],
  ['City Talk', 'Canada', 'talk, news', 'MP3', 64, '#e54666'], ['Golden Oldies 60s', 'United Kingdom', 'oldies, 60s', 'MP3', 128, '#978365'],
];
const svgLogo = (name, color) => `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><rect width="120" height="120" rx="18" fill="${color}"/><text x="60" y="76" font-family="Arial" font-weight="700" font-size="44" text-anchor="middle" fill="white">${name.split(' ').map(w => w[0]).join('').slice(0, 2)}</text></svg>`;
function wav(sec) { const n = 8000 * sec, b = Buffer.alloc(44 + n); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); b.fill(128, 44); return b; }

(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const errs = [];
  const page = async (opts = {}) => {
    const p = await b.newPage({ locale: 'en-US', viewport: { width: 960, height: 540 }, deviceScaleFactor: 2 });
    p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript((theme) => { localStorage.setItem('shieldplayer.theme', theme); }, opts.theme || 'dark');
    if (opts.init) await p.addInitScript(opts.init);
    if (opts.radio) {
      await p.route(/radio-browser\.info/, (r) => {
        const u = new URL(r.request().url());
        const body = u.pathname === '/json/servers' ? [{ name: 'de1.api.radio-browser.info' }]
          : u.pathname.startsWith('/json/stations/topclick') ? STATIONS.map(([name, country, tags, codec, bitrate, color], i) => ({ stationuuid: `s${i}`, name, url: `http://stream.test/${i}`, favicon: `http://logo.test/${i}.svg`, country, countrycode: 'XX', tags, codec, bitrate }))
          : [];
        r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
      });
      await p.route(/logo\.test/, (r) => { const i = +r.request().url().match(/(\d+)\.svg/)[1]; r.fulfill({ contentType: 'image/svg+xml', body: svgLogo(STATIONS[i][0], STATIONS[i][5]) }); });
      await p.route(/stream\.test/, (r) => r.fulfill({ contentType: 'audio/wav', body: wav(120) }));
    }
    await p.goto('http://localhost:8080'); await p.waitForTimeout(700);
    p.k = async (key, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(key); await p.waitForTimeout(80); } };
    p.sel = (s) => p.evaluate((s) => document.querySelector(s)?.textContent || '', s);
    p.downTo = async (s, txt, key = 'ArrowDown') => { for (let i = 0; i < 40 && !(await p.sel(s)).startsWith(txt); i++) await p.k(key); };
    p.hold = async (ms = 750) => { await p.keyboard.down('Enter'); await p.waitForTimeout(ms); await p.keyboard.up('Enter'); await p.waitForTimeout(200); };
    p.shot = async (name) => { await p.waitForTimeout(300); await p.screenshot({ path: OUT + name }); console.log('shot', name); };
    return p;
  };
  const browse = async (p) => {
    await p.downTo('#col-artist .vrow.sel', 'Juniper Hollow');
    await p.k('ArrowRight'); await p.downTo('#col-album .vrow.sel', 'Woodsmoke');
    await p.k('ArrowRight'); await p.k('ArrowDown', 2); await p.k('Enter'); await p.waitForTimeout(1200);
  };

  // 1-3: kolombrowser donker/licht + Now Playing
  let p = await page(); await browse(p); await p.shot('dark.png');
  await p.k('i'); await p.waitForTimeout(400); await p.shot('now-playing.png'); await p.close();
  p = await page({ theme: 'light' }); await browse(p); await p.shot('light.png'); await p.close();

  // 4-5: albums
  p = await page(); await p.k('Escape'); await p.downTo('#side-list .vrow.sel', 'Albums'); await p.waitForTimeout(300);
  await p.k('ArrowRight'); await p.k('ArrowRight', 2); await p.k('ArrowDown'); await p.shot('albums.png');
  await p.k('Enter'); await p.waitForTimeout(400); await p.k('ArrowDown'); await p.shot('album.png');

  await p.close();
  // 6: afspeellijst maken en verplaatsen
  p = await page();
  await p.k('Escape'); await p.downTo('#side-list .vrow.sel', 'Albums'); await p.waitForTimeout(300); await p.k('ArrowRight');
  console.log('grid focus:', await p.evaluate(() => document.querySelector('#albums .sel, #albums .focus')?.textContent));
  for (let i = 0; i < 30 && !(await p.evaluate(() => document.querySelector('#albums .sel, #albums .focus')?.textContent || '')).includes('Breakwater'); i++) await p.k('ArrowRight');
  await p.hold(); console.log('menu:', await p.evaluate(() => [...document.querySelectorAll('#menu .menu-item')].map(b => b.textContent).join(' | ')));
  await p.downTo('#menu .menu-item.focus', 'Add to Playlist'); await p.k('Enter'); await p.waitForTimeout(200);
  console.log('sub:', await p.evaluate(() => [...document.querySelectorAll('#menu .menu-item')].map(b => b.textContent).join(' | ')));
  await p.k('Enter'); await p.waitForTimeout(300);
  console.log('prompt open', await p.evaluate(() => !document.querySelector('#prompt').hidden));
  await p.evaluate(() => { document.querySelector('#prompt input').value = 'Road Trip'; document.querySelector('[data-prompt="ok"]').click(); });
  await p.waitForTimeout(200);
  await p.evaluate(() => [...document.querySelectorAll('#side-list .vrow')].find(r => r.textContent === 'Road Trip').click());
  await p.waitForTimeout(300); await p.k('ArrowRight');
  console.log('zone', await p.evaluate(() => [...document.querySelectorAll('.zone-active')].map(e => e.id || e.className).join()));
  await p.hold(); console.log('songmenu:', await p.evaluate(() => [...document.querySelectorAll('#menu .menu-item')].map(b => b.textContent).join(' | ')));
  await p.downTo('#menu .menu-item.focus', 'Move'); await p.k('Enter'); await p.k('ArrowDown', 2);
  await p.evaluate(() => { const t = document.querySelector('#toast'); const n = document.querySelectorAll('#col-song .vrow').length; if (t) { t.textContent = `Created "Road Trip" with ${n} songs`; t.classList.add('show'); } });
  await p.waitForTimeout(700); await p.shot('playlist.png'); await p.close();

  // 7: zoeken
  p = await page(); await p.k('Escape'); await p.downTo('#side-list .vrow.sel', 'Search', 'ArrowUp'); await p.waitForTimeout(200);
  await p.k('ArrowRight'); await p.keyboard.type('silver'); await p.waitForTimeout(200); await p.k('ArrowRight', 3); await p.k('ArrowDown', 2);
  await p.shot('search.png'); await p.close();

  // 9: netwerkmap
  const netInit = () => {
    const shares = []; const scanned = new Set(); const listeners = [];
    const mk = (id) => { const out = []; let n = 0;
      for (const [album, artist] of [['Live in Gent', 'De Kreuners'], ['Blauw', 'Anouk']]) for (let k = 1; k <= 5; k++) out.push({
        id: `smb-${id}-${++n}`, title: `Track ${k}`, artist, albumArtist: artist, album, year: 2001, trackNo: k, discNo: 1, duration: 200,
        addedAt: Date.now(), contentUri: `smb://${id}/${album}/${k}.flac`, src: null, source: 'smb', shareId: id, cover: null, artUri: '' });
      return out; };
    const ok = (c) => c.host === '192.168.1.20' ? (c.share === 'Muziek' ? { ok: true, folders: 2, files: 1 } : { ok: false, code: 'share' }) : { ok: false, code: c.host ? 'host' : 'missing' };
    window.__calls = [];
    window.Capacitor = { isNativePlatform: () => true, Plugins: {
      MusicLibrary: { async checkAccess() { return { state: 'denied' }; }, async openAppSettings() {} },
      Keyboard: { async show() { window.__calls.push('kbd'); } },
      NetworkShares: {
        async list() { return { shares: shares.map(s => ({ ...s, hasPassword: !!s.password, label: `${s.share} (${s.host})`, trackCount: scanned.has(s.id) ? 10 : 0, lastScan: 0, scanning: false })) }; },
        async test(c) { window.__calls.push(['test', c]); await new Promise(r => setTimeout(r, 300)); return ok(c); },
        async save(c) { window.__calls.push(['save', c]); const r = ok(c); if (!r.ok) return r;
          const id = c.id || 'sabc1234'; const i = shares.findIndex(s => s.id === id); const v = { ...c, id };
          if (i >= 0) shares[i] = v; else shares.push(v); return { ...r, id }; },
        async remove({ id }) { const i = shares.findIndex(s => s.id === id); shares.splice(i, 1); scanned.delete(id); },
        async scan({ id }) { const emit = (e) => listeners.forEach(f => f(e));
          emit({ id, phase: 'walk', done: 3, total: 0 });
          for (let i = 0; i <= 10; i++) setTimeout(() => emit({ id, phase: 'read', done: i, total: 10 }), 200 + i * 120);
          setTimeout(() => { scanned.add(id); emit({ id, phase: 'done', done: 10, total: 10, count: 10 }); }, 1800); },
        async getTracks() { return { tracks: [...scanned].flatMap(mk) }; },
        addListener(ev, f) { listeners.push(f); },
      },
    } };
  };
  p = await page({ init: netInit }); await p.k('Escape', 2);
  await p.downTo('#side-list .vrow.sel', 'Add Network'); await p.k('Enter'); await p.waitForTimeout(200);
  await p.evaluate(() => { const f = (n, v) => { document.querySelector(`#share-form input[name=${n}]`).value = v; }; f('host', '192.168.1.20'); f('share', 'Muziek'); f('username', 'ronny'); f('password', 'geheim 12'); });
  await p.evaluate(() => [...document.querySelectorAll('#share-form button')].find(b => /Test/.test(b.textContent)).click()); await p.waitForTimeout(600);
  await p.evaluate(() => { const f = (n, v) => { document.querySelector(`#share-form input[name=${n}]`).value = v; }; f('share', 'Music'); });
  console.log('status:', await p.sel('.form-status'));
  await p.shot('network.png'); await p.close();

  // 8: radio
  p = await page({ radio: true }); await p.k('Escape'); await p.downTo('#side-list .vrow.sel', 'Radio'); await p.waitForTimeout(700);
  await p.k('ArrowRight'); await p.downTo('#radio .radio-menu .vrow.sel', 'Popular'); await p.waitForTimeout(700);
  await p.k('ArrowRight'); await p.k('ArrowDown'); await p.k('Enter'); await p.waitForTimeout(800); await p.k('ArrowDown');
  await p.shot('radio.png'); await p.close();

  console.log('errs', errs); await b.close();
})();
