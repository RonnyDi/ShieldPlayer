/**
 * Demobibliotheek voor in de browser: verzonnen artiesten en albums, met
 * korte melodietjes die pas bij het afspelen worden gemaakt (WAV in het
 * geheugen). Zo kun je de hele interface testen zonder muziekbestanden.
 */
const CATALOG = [
  ['Lumen Quartet', 'Jazz', [['Evening Light', 2019], ['Northern Sun', 2022]]],
  ['The Coastline', 'Pop', [['Breakwater', 2017], ['Ebb & Flow', 2021]]],
  ['Velvet Avenue', 'Electronic', [['Midnight Transit', 2015], ['Neon Rain', 2018], ['Afterglow', 2023]]],
  ['Marieke Dalen', 'Classical', [['Chamber Pieces', 2020]]],
  ['Kodachrome Sky', 'Indie', [['Polaroid Summer', 2016], ['Slow Exposure', 2019]]],
  ['Orbit Theory', 'Ambient', [['Low Earth', 2021]]],
  ['Juniper Hollow', 'Folk', [['Woodsmoke', 2014], ['Winter Ledger', 2018]]],
  ['Sanne Verbeek', 'Singer-songwriter', [['Between the Lines', 2024]]],
  ['Static Harbor', 'Rock', [['Signal Lost', 2012], ['Lighthouse Frequencies', 2016]]],
  ['Amber Meridian', 'Soul', [['Golden Hour', 2020]]],
];
const WORDS_A = ['Silent', 'Late', 'Blue', 'Far', 'Soft', 'Long', 'Golden', 'Open', 'Cold', 'Warm', 'Echo', 'Paper', 'Silver', 'Hollow', 'Quiet', 'Distant'];
const WORDS_B = ['Streets', 'Windows', 'Lights', 'River', 'Horizon', 'Rooms', 'Season', 'Signals', 'Lines', 'Tides', 'Static', 'Gardens', 'Satellites', 'Letters', 'Harbour', 'Skyline'];

function rng(seed) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
}

export function loadDemoLibrary() {
  const rand = rng(42);
  const tracks = [];
  const now = Date.now();
  let id = 0;
  for (const [artist, genre, albums] of CATALOG) {
    for (const [album, year] of albums) {
      const n = 7 + Math.floor(rand() * 6);
      const addedAt = now - Math.floor(rand() * 400) * 86400000;
      for (let k = 1; k <= n; k++) {
        const title = `${WORDS_A[Math.floor(rand() * WORDS_A.length)]} ${WORDS_B[Math.floor(rand() * WORDS_B.length)]}`;
        tracks.push({
          id: `demo-${++id}`, title, artist, albumArtist: artist, album, genre, year,
          trackNo: k, discNo: 1, duration: 24 + Math.floor(rand() * 30),
          addedAt: addedAt + k, cover: null, src: null, seed: id * 7919,
        });
      }
    }
  }
  const pick = (count, filter = () => true) => {
    const pool = tracks.filter(filter);
    const r = rng(count * 31);
    return Array.from({ length: Math.min(count, pool.length) }, () => pool[Math.floor(r() * pool.length)])
      .filter((t, i, a) => a.indexOf(t) === i);
  };
  const playlists = [
    { id: 'pl-fav', name: 'Favourites', tracks: pick(18) },
    { id: 'pl-calm', name: 'Quiet Evening', tracks: pick(30, (t) => ['Jazz', 'Ambient', 'Classical', 'Folk'].includes(t.genre)) },
    { id: 'pl-party', name: 'Saturday Night', tracks: pick(25, (t) => ['Pop', 'Electronic', 'Rock', 'Soul'].includes(t.genre)) },
  ];
  return { tracks, playlists, resolveSrc: demoSrc };
}

/* ------------------------------------------------------------ geluid maken */

const cache = new Map(); // id → blob-url (we houden er maar een paar)

function demoSrc(track) {
  if (cache.has(track.id)) return cache.get(track.id);
  const url = URL.createObjectURL(synth(track.seed, track.duration));
  cache.set(track.id, url);
  if (cache.size > 4) {
    const [oldId, oldUrl] = cache.entries().next().value;
    URL.revokeObjectURL(oldUrl);
    cache.delete(oldId);
  }
  return url;
}

/** Een rustig melodietje in een pentatonische toonladder, als 16-bit WAV. */
function synth(seed, seconds) {
  const rate = 22050;
  const n = Math.floor(rate * seconds);
  const r = rng(seed);
  const root = 196 * 2 ** (Math.floor(r() * 7) / 12); // ergens rond G3
  const scale = [0, 2, 4, 7, 9, 12, 14, 16];
  const beat = 60 / (78 + Math.floor(r() * 50));
  const chords = [0, 5, 7, 3].map((c) => (c + Math.floor(r() * 2) * 2) % 12);
  const melody = Array.from({ length: 64 }, () => scale[Math.floor(r() * scale.length)]);

  const data = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const b = Math.floor(t / beat);
    const tb = t - b * beat;
    const f = root * 2 ** (melody[b % melody.length] / 12);
    const lead = Math.sin(2 * Math.PI * f * t) * Math.exp(-tb * 3.2) * 0.32;
    const bar = Math.floor(b / 4);
    const bf = (root / 2) * 2 ** (chords[bar % chords.length] / 12);
    const bass = Math.sin(2 * Math.PI * bf * t) * 0.22 * (0.6 + 0.4 * Math.exp(-(t % (beat * 2)) * 2));
    const pad = (Math.sin(2 * Math.PI * bf * 2 * t) + Math.sin(2 * Math.PI * bf * 3 * t) * 0.5) * 0.05;
    const env = Math.min(1, t / 0.8, (seconds - t) / 1.5);
    data[i] = Math.max(-1, Math.min(1, (lead + bass + pad) * env)) * 32767;
  }

  const buf = new ArrayBuffer(44 + data.byteLength);
  const v = new DataView(buf);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + data.byteLength, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, data.byteLength, true);
  new Int16Array(buf, 44).set(data);
  return new Blob([buf], { type: 'audio/wav' });
}
