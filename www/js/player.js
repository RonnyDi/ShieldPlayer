/**
 * Player: wachtrij met shuffle, herhalen en "Hierna", plus een backend die
 * het eigenlijke geluid maakt.
 *
 *   queue  – de nummers waaruit afgespeeld wordt (de lijst waarin je op OK drukte)
 *   order  – indexen in queue, in afspeelvolgorde (geschud bij shuffle)
 *   pos    – waar we in order zitten
 *
 * "Volgende afspelen" / "Later afspelen" voegen nummers in order in, dus de
 * lijst "Hierna" is gewoon order.slice(pos + 1).
 *
 * Backends:
 *   HtmlBackend   – een <audio>-element; voor de browser (demo).
 *   NativeBackend – de native speler op de Shield (android/.../PlaybackService.java),
 *                   die ook op de achtergrond doorspeelt. Die krijgt steeds de hele
 *                   afspeelvolgorde en gaat zelf naar het volgende nummer; via
 *                   'state'-events houden we pos hier bij.
 *
 * Events (EventTarget): 'track', 'state', 'time', 'queue'.
 */
export class Player extends EventTarget {
  /** @param {(track) => Promise<string>|string} resolveSrc  (alleen voor HtmlBackend) */
  constructor(resolveSrc) {
    super();
    this.queue = [];
    this.order = [];
    this.pos = -1;
    this.shuffle = localStorage.getItem('shieldplayer.shuffle') === '1';
    this.repeat = localStorage.getItem('shieldplayer.repeat') || 'off'; // off | all | one
    this.backend = NativeBackend.available() ? new NativeBackend(this) : new HtmlBackend(this, resolveSrc);
    this.backend.setRepeat(this.repeat);
  }

  emit(type) { this.dispatchEvent(new Event(type)); }

  get native() { return this.backend instanceof NativeBackend; }
  get current() { return this.pos >= 0 ? this.queue[this.order[this.pos]] ?? null : null; }
  get playing() { return this.backend.playing; }
  get time() { return this.backend.time; }
  get duration() { return this.backend.duration || this.current?.duration || 0; }

  /** De nummers in afspeelvolgorde. */
  ordered() { return this.order.map((i) => this.queue[i]); }
  upNext() { return this.order.slice(this.pos + 1).map((i) => this.queue[i]); }

  /** @param {{ noShuffle?: boolean }} [opts]  noShuffle: in deze volgorde, ook als shuffle aan staat (radiozenders) */
  playList(tracks, start = 0, { noShuffle = false } = {}) {
    this.queue = tracks.slice();
    this.order = tracks.map((_, i) => i);
    if (this.shuffle && !noShuffle) {
      this.order.splice(start, 1);
      shuffleInPlace(this.order);
      this.order.unshift(start);
      this.pos = 0;
    } else {
      this.pos = start;
    }
    this.backend.setQueue(this.ordered(), this.pos, { play: true });
    this.emit('queue');
    this.emit('track');
  }

  /** Een album (of andere lijst) in willekeurige volgorde: shuffle aan, beginnen bij een willekeurig nummer. */
  shuffleList(tracks) {
    if (!tracks.length) return;
    this.shuffle = true;
    localStorage.setItem('shieldplayer.shuffle', '1');
    this.emit('state');
    this.playList(tracks, Math.floor(Math.random() * tracks.length));
  }

  /** Meerdere nummers (bijv. een album) direct na het huidige, in volgorde. */
  playNextAll(tracks) {
    if (this.pos < 0) { this.playList(tracks, 0); return; }
    tracks.forEach((t, k) => this.insert(t, this.pos + 1 + k));
  }

  playLaterAll(tracks) {
    if (this.pos < 0) { this.playList(tracks, 0); return; }
    for (const t of tracks) this.insert(t, this.order.length);
  }

  playNext(track) { this.insert(track, this.pos + 1); }
  playLater(track) { this.insert(track, this.order.length); }

  insert(track, at) {
    if (this.pos < 0) { this.playList([track], 0); return; }
    this.queue.push(track);
    this.order.splice(at, 0, this.queue.length - 1);
    this.backend.insert(at, track);
    this.emit('queue');
  }

  /** Verwijder het n-de nummer uit "Hierna". */
  removeUpNext(n) {
    const at = this.pos + 1 + n;
    this.order.splice(at, 1);
    this.backend.remove(at);
    this.emit('queue');
  }

  /** Spring naar het n-de nummer uit "Hierna" (de tussenliggende vallen af). */
  jumpUpNext(n) {
    this.order.splice(this.pos + 1, n);
    this.pos++;
    this.backend.setQueue(this.ordered(), this.pos, { play: true });
    this.emit('queue');
    this.emit('track');
  }

  toggle() {
    if (!this.current) return false;
    this.backend.toggle();
    return true;
  }

  /** @param {boolean} auto  true = het vorige nummer is afgelopen (alleen HtmlBackend) */
  next(auto = false) {
    if (!this.current) return;
    if (auto && this.repeat === 'one') { this.backend.seek(0); this.backend.play(); return; }
    if (this.pos < this.order.length - 1) {
      this.goTo(this.pos + 1);
    } else if (this.repeat !== 'off') {
      if (this.shuffle) {
        shuffleInPlace(this.order);
        this.pos = 0;
        this.backend.setQueue(this.ordered(), 0, { play: true, force: true });
        this.emit('queue');
        this.emit('track');
      } else {
        this.goTo(0);
      }
    } else if (auto) {
      this.backend.stopAtEnd(); // einde van de lijst
    }
  }

  prev() {
    if (!this.current) return;
    if (this.time > 3 || this.pos === 0) { this.backend.seek(0); return; }
    this.goTo(this.pos - 1);
  }

  goTo(pos) {
    this.pos = pos;
    this.backend.skipTo(pos);
    this.emit('queue');
    this.emit('track');
  }

  seekBy(sec) {
    if (!this.current || this.current.live) return; // een radiozender is live
    const d = this.duration;
    this.backend.seek(Math.max(0, Math.min(d ? d - 0.5 : Infinity, this.time + sec)));
  }

  setShuffle(on) {
    this.shuffle = on;
    localStorage.setItem('shieldplayer.shuffle', on ? '1' : '0');
    if (this.pos >= 0) {
      const cur = this.order[this.pos];
      const rest = this.order.slice(this.pos + 1);
      if (on) shuffleInPlace(rest); else rest.sort((a, b) => a - b);
      this.order = [...this.order.slice(0, this.pos), cur, ...rest];
      // Het huidige nummer blijft gewoon doorspelen; alleen de rest verandert.
      this.backend.setQueue(this.ordered(), this.pos, { play: this.playing });
      this.emit('queue');
    }
    this.emit('state');
  }

  cycleRepeat() {
    this.repeat = { off: 'all', all: 'one', one: 'off' }[this.repeat];
    localStorage.setItem('shieldplayer.repeat', this.repeat);
    this.backend.setRepeat(this.repeat);
    this.emit('state');
  }

  /**
   * Na het (opnieuw) openen van de app: speelt de native speler al iets
   * (bijvoorbeeld omdat Android de app had opgeruimd), neem die wachtrij over.
   * @param {(id: string) => object|undefined} lookup  id → track uit de bibliotheek
   */
  async restore(lookup) {
    if (!this.native || this.pos >= 0) return;
    const s = await this.backend.getState(true);
    if (!s?.ids?.length || s.index < 0) return;
    const tracks = s.ids.map(lookup);
    if (tracks.some((t) => !t)) return; // bibliotheek veranderd: laat maar
    this.queue = tracks;
    this.order = tracks.map((_, i) => i);
    this.pos = s.index;
    this.backend.onState(s);
    this.emit('queue');
    this.emit('track');
  }

  /** Door de NativeBackend aangeroepen als de native speler van nummer wisselt. */
  syncPos(index) {
    if (index === this.pos) return;
    this.pos = index;
    this.emit('queue');
    this.emit('track');
  }
}

/* ======================================================================== HTML */

class HtmlBackend {
  constructor(player, resolveSrc) {
    this.player = player;
    this.resolveSrc = resolveSrc;
    this.list = [];
    this.currentId = null;
    this.loadToken = 0;
    const a = this.audio = new Audio();
    a.preload = 'auto';
    a.addEventListener('ended', () => player.next(true));
    a.addEventListener('timeupdate', () => player.emit('time'));
    a.addEventListener('durationchange', () => player.emit('time'));
    a.addEventListener('play', () => player.emit('state'));
    a.addEventListener('pause', () => player.emit('state'));
    a.addEventListener('error', () => { console.warn('Afspelen mislukt', a.error); player.errorCode = null; player.emit('error'); });
  }

  get playing() { return !this.audio.paused; }
  get time() { return this.audio.currentTime || 0; }
  get duration() { return Number.isFinite(this.audio.duration) ? this.audio.duration : 0; }

  setQueue(list, index, { play = true, force = false } = {}) {
    this.list = list;
    if (!force && list[index]?.id === this.currentId) return; // speelt al
    this.load(index, play);
  }
  skipTo(index) { this.load(index, true); }
  insert(at, track) { this.list.splice(at, 0, track); }
  remove(at) { this.list.splice(at, 1); }
  toggle() { if (this.audio.paused) this.play(); else this.audio.pause(); }
  play() { this.audio.play().catch(() => {}); }
  seek(t) { this.audio.currentTime = t; }
  stopAtEnd() { this.audio.pause(); this.audio.currentTime = 0; }
  setRepeat() {}

  async load(index, play) {
    const track = this.list[index];
    if (!track) return;
    this.currentId = track.id;
    const token = ++this.loadToken;
    const src = await this.resolveSrc(track);
    if (token !== this.loadToken) return; // intussen al naar een ander nummer
    this.audio.src = src;
    if (play) {
      try { await this.audio.play(); } catch (e) { console.warn(e); }
    }
  }
}

/* ====================================================================== native */

class NativeBackend {
  static available() {
    return !!(window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.NativePlayer);
  }

  constructor(player) {
    this.player = player;
    this.plugin = window.Capacitor.Plugins.NativePlayer;
    this.s = { playing: false, index: -1, position: 0, duration: 0 };
    this.at = performance.now();
    this.plugin.addListener('state', (s) => this.onState(s));
    // Tussen de events door schuift de tijd vanzelf op.
    setInterval(() => { if (this.s.playing && !document.hidden) player.emit('time'); }, 250);
    // Terug op de voorgrond: actuele stand ophalen.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.getState().then((s) => s && this.onState(s));
    });
  }

  onState(s) {
    if (!s || s.index === undefined) return;
    const p0 = this.player;
    // Native speler leeg terwijl wij nog een wachtrij hebben: gestopt via de
    // Nu aan het spelen-kaart. Stand bewaren; bij afspelen sturen we alles opnieuw.
    if ((s.stopped || s.count === 0) && p0.pos >= 0) {
      if (!this.lost) this.lost = { position: this.time };
      this.s = { ...this.s, playing: false, playWhenReady: false, position: this.lost.position };
      this.at = performance.now();
      p0.emit('state');
      p0.emit('time');
      return;
    }
    this.lost = null;
    this.s = s;
    this.at = performance.now();
    // Volgende nummer (vanzelf, of via de remote op de achtergrond)? Alleen
    // overnemen als het nummer klopt met onze volgorde: tijdens het vervangen
    // van de wachtrij komen er tussenstanden voorbij.
    const p = this.player;
    if (s.index >= 0 && s.index !== p.pos && p.queue[p.order[s.index]]?.id === s.mediaId) p.syncPos(s.index);
    this.nowPlayingFromStream(s);
    if (s.error && s.error !== this.lastError) { p.errorCode = s.error; p.emit('error'); }
    this.lastError = s.error || null;
    p.emit('state');
    p.emit('time');
  }

  /**
   * Internetradio: het nummer dat de zender meldt (ICY StreamTitle), door
   * PlaybackService in de gegevens van het item gezet.
   */
  nowPlayingFromStream(s) {
    const tr = this.player.current;
    if (!tr?.live || tr.id !== s.mediaId || s.metaTitle === undefined) return;
    const title = s.metaTitle && s.metaTitle !== tr.title ? s.metaTitle : '';
    const artist = title && s.metaArtist !== tr.artist ? s.metaArtist || '' : '';
    if (title === (tr.nowTitle || '') && artist === (tr.nowArtist || '')) return;
    tr.nowTitle = title;
    tr.nowArtist = artist;
    this.player.emit('track');
  }

  get playing() { return !!this.s.playing; }
  get duration() { return this.player.current?.live ? 0 : this.s.duration || 0; }
  get time() {
    const t = this.s.position + (this.s.playing ? (performance.now() - this.at) / 1000 : 0);
    return this.s.duration ? Math.min(t, this.s.duration) : t;
  }

  async getState(withQueue = false) {
    try { return await this.plugin.getState({ withQueue }); } catch (e) { console.warn(e); return null; }
  }

  setQueue(list, index, { play = true, position = 0 } = {}) {
    if (this.lost && !play) return; // gestopt blijft gestopt; afspelen stuurt alles opnieuw
    if (this.lost) this.plugin.setRepeat({ mode: this.player.repeat }); // nieuwe native speler
    this.lost = null;
    this.plugin.setQueue({ tracks: list.map(toNative), index, play, position });
  }
  /** Na een stop: de hele wachtrij opnieuw aan de native speler geven. */
  revive(index = this.player.pos, position = this.lost?.position || 0) {
    const p = this.player;
    this.setQueue(p.ordered(), index, { play: true, position });
  }
  skipTo(index) {
    if (this.lost) this.revive(index, 0);
    else this.plugin.skipTo({ index });
  }
  insert(at, track) { if (!this.lost) this.plugin.insert({ index: at, track: toNative(track) }); }
  remove(at) { if (!this.lost) this.plugin.remove({ index: at }); }
  toggle() {
    if (this.lost) this.revive();
    else this.plugin.toggle();
  }
  play() {
    if (this.lost) this.revive();
    else if (!this.s.playing) this.plugin.toggle();
  }
  seek(t) {
    this.s = { ...this.s, position: t };
    this.at = performance.now();
    if (this.lost) this.lost.position = t;
    else this.plugin.seekTo({ position: t });
  }
  stopAtEnd() {} // doet de native speler zelf
  setRepeat(mode) { this.plugin.setRepeat({ mode }); }
}

function toNative(t) {
  return {
    id: t.id,
    uri: t.contentUri,
    title: t.title,
    artist: t.artist,
    album: t.album,
    albumArtist: t.albumArtist,
    artUri: t.artUri || '',
    live: !!t.live,
  };
}

function shuffleInPlace(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
