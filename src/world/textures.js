import * as THREE from 'three';

/**
 * Alle Texturen werden zur Laufzeit auf ein Canvas gemalt.
 * Kein einziges Bild muss heruntergeladen werden -> laedt sofort,
 * sieht trotzdem nach echtem Material aus.
 */

/* Anisotrope Filterung zentral statt an jeder Textur einzeln.
   Vorher setzten nur zwei der Erzeugungswege ueberhaupt einen Wert (8);
   alle direkt gebauten Karten — Strassen-/Gehweg-Rauheit, Fassaden-Normalen,
   Beton, Griffe — blieben auf dem Standard 1. Genau die grossen, flach
   angeschnittenen Flaechen flimmerten dadurch beim Fahren am staerksten.
   `applyAniso` faengt jetzt jede Textur ab, die durch `cached()` geht. */
let ANISO = 8;
const allTex = new Set();

function applyAniso(v) {
  if (!v) return;
  if (v.isTexture) {
    allTex.add(v);
    v.anisotropy = ANISO;
    v.needsUpdate = true;
    return;
  }
  if (typeof v === 'object') Object.values(v).forEach(applyAniso);
}

/** Vom Grafik-Preset gesetzt; wirkt auch auf bereits gebaute Texturen. */
export function setTextureAnisotropy(n) {
  const want = Math.max(1, n | 0);
  if (want === ANISO) return;
  ANISO = want;
  allTex.forEach((t) => {
    t.anisotropy = want;
    t.needsUpdate = true;
  });
}

const cache = new Map();
function cached(key, fn) {
  if (!cache.has(key)) {
    const v = fn();
    applyAniso(v);
    cache.set(key, v);
  }
  return cache.get(key);
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, ctx: c.getContext('2d') };
}

function toTexture(canvas, repeat = 1, aniso = 8) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = aniso;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function noise(ctx, w, h, amount, alpha) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
    if (alpha != null) d[i + 3] = alpha;
  }
  ctx.putImageData(img, 0, 0);
}

/* ---------------------------------------------------------- Asphalt */
export function asphaltMaps() {
  return cached('asphalt', () => {
    const S = 512;
    const { c, ctx } = makeCanvas(S, S);
    ctx.fillStyle = '#2b2e33';
    ctx.fillRect(0, 0, S, S);
    // Kies / Koernung
    for (let i = 0; i < 26000; i++) {
      const x = Math.random() * S;
      const y = Math.random() * S;
      const r = Math.random() * 1.9 + 0.25;
      const v = 28 + Math.random() * 70;
      ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},${0.06 + Math.random() * 0.3})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Flicken / Reparaturstellen
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = `rgba(20,22,26,${0.1 + Math.random() * 0.16})`;
      ctx.beginPath();
      ctx.ellipse(Math.random() * S, Math.random() * S, 30 + Math.random() * 90, 20 + Math.random() * 70, Math.random() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    noise(ctx, S, S, 14);

    // Rauheitskarte: helle Flecken = rauer
    const { c: rc, ctx: rx } = makeCanvas(S, S);
    rx.fillStyle = '#c8c8c8';
    rx.fillRect(0, 0, S, S);
    for (let i = 0; i < 900; i++) {
      const v = 130 + Math.random() * 110;
      rx.fillStyle = `rgba(${v},${v},${v},0.5)`;
      rx.beginPath();
      rx.ellipse(Math.random() * S, Math.random() * S, 8 + Math.random() * 44, 6 + Math.random() * 30, Math.random() * 3, 0, Math.PI * 2);
      rx.fill();
    }
    noise(rx, S, S, 26);

    const map = toTexture(c, 1);
    const rough = new THREE.CanvasTexture(rc);
    rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
    return { map, rough };
  });
}

/* ---------------------------------------------------------- Gehweg */
export function sidewalkMaps() {
  return cached('sidewalk', () => {
    const S = 512;
    const TILES = 4;
    const { c, ctx } = makeCanvas(S, S);
    ctx.fillStyle = '#6f7175';
    ctx.fillRect(0, 0, S, S);
    const t = S / TILES;
    for (let y = 0; y < TILES; y++) {
      for (let x = 0; x < TILES; x++) {
        const v = 96 + Math.random() * 26;
        ctx.fillStyle = `rgb(${v + 6},${v + 6},${v + 8})`;
        ctx.fillRect(x * t + 2, y * t + 2, t - 4, t - 4);
        // leichte Verschmutzung
        for (let i = 0; i < 90; i++) {
          const n = 60 + Math.random() * 90;
          ctx.fillStyle = `rgba(${n},${n},${n},${Math.random() * 0.18})`;
          ctx.beginPath();
          ctx.arc(x * t + Math.random() * t, y * t + Math.random() * t, Math.random() * 8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    // Fugen
    ctx.strokeStyle = 'rgba(45,47,50,0.85)';
    ctx.lineWidth = 3;
    for (let i = 0; i <= TILES; i++) {
      ctx.beginPath();
      ctx.moveTo(i * t, 0);
      ctx.lineTo(i * t, S);
      ctx.moveTo(0, i * t);
      ctx.lineTo(S, i * t);
      ctx.stroke();
    }
    noise(ctx, S, S, 12);

    const { c: rc, ctx: rx } = makeCanvas(S, S);
    rx.fillStyle = '#b4b4b4';
    rx.fillRect(0, 0, S, S);
    noise(rx, S, S, 40);

    return { map: toTexture(c, 1), rough: (() => { const t2 = new THREE.CanvasTexture(rc); t2.wrapS = t2.wrapT = THREE.RepeatWrapping; return t2; })() };
  });
}

/* ---------------------------------------------------------- Fassaden */
const FACADE_SCHEMES = [
  { wall: '#8d8578', trim: '#6d675d', glass: '#2c3946', name: 'altbau' },
  { wall: '#b7b2a8', trim: '#8f8a80', glass: '#31414f', name: 'putz' },
  { wall: '#5e6266', trim: '#474b4f', glass: '#28323c', name: 'beton' },
  { wall: '#7d4a3a', trim: '#5e372b', glass: '#2b3844', name: 'klinker' },
  { wall: '#3c4147', trim: '#2c3035', glass: '#38505f', name: 'modern' },
  { wall: '#a8a094', trim: '#837c72', glass: '#2f3d4a', name: 'sand' },
];

/**
 * Baut eine Fassade: Farbe + Emissive (beleuchtete Fenster).
 * cols/rows = Fenster pro Kachel.
 */
export function facadeMaps(seed = 0) {
  return cached('facade' + seed, () => {
    const S = 512;
    const scheme = FACADE_SCHEMES[seed % FACADE_SCHEMES.length];
    // Eine Kachel = cols Fenster breit, rows Geschosse hoch.
    // Die Stadt rechnet daraus die Weltgroesse (FLOOR_H pro Geschoss).
    const cols = 2 + (seed % 2);
    const rows = 2;
    const { c, ctx } = makeCanvas(S, S);
    const { c: ec, ctx: ex } = makeCanvas(S, S);
    const { c: rc, ctx: rx } = makeCanvas(S, S);

    ctx.fillStyle = scheme.wall;
    ctx.fillRect(0, 0, S, S);
    ex.fillStyle = '#000';
    ex.fillRect(0, 0, S, S);
    rx.fillStyle = '#9a9a9a'; // Wand eher matt
    rx.fillRect(0, 0, S, S);

    // Klinker-Struktur
    if (scheme.name === 'klinker') {
      for (let y = 0; y < S; y += 9) {
        for (let x = (y / 9) % 2 ? -9 : 0; x < S; x += 19) {
          const v = Math.random() * 22 - 11;
          ctx.fillStyle = `rgba(${125 + v},${74 + v},${58 + v},0.6)`;
          ctx.fillRect(x + 1, y + 1, 17, 7);
        }
      }
    }
    // Geschossbaender
    const rh = S / rows;
    for (let r = 0; r <= rows; r++) {
      ctx.fillStyle = scheme.trim;
      ctx.fillRect(0, r * rh - 3, S, 6);
    }

    const cw = S / cols;
    const winW = cw * 0.44;
    const winH = rh * 0.46;
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        const x = col * cw + (cw - winW) / 2;
        const y = r * rh + (rh - winH) / 2 + 2;

        // Rahmen
        ctx.fillStyle = scheme.trim;
        ctx.fillRect(x - 3, y - 3, winW + 6, winH + 6);
        // Glas mit Verlauf
        const g = ctx.createLinearGradient(x, y, x, y + winH);
        g.addColorStop(0, '#5d7789');
        g.addColorStop(0.45, scheme.glass);
        g.addColorStop(1, '#1b242c');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, winW, winH);
        // Sprosse
        ctx.fillStyle = 'rgba(255,255,255,0.09)';
        ctx.fillRect(x + winW / 2 - 1, y, 2, winH);

        // Glas ist glatt -> dunkel in der Roughness-Map
        rx.fillStyle = '#26262a';
        rx.fillRect(x, y, winW, winH);

        // Nachts beleuchtet? ca. 38%
        if (Math.random() < 0.38) {
          const warm = Math.random() < 0.78;
          const cr = warm ? 255 : 190;
          const cg = warm ? 216 + Math.random() * 30 : 220;
          const cb = warm ? 140 + Math.random() * 50 : 255;
          const a = 0.55 + Math.random() * 0.45;
          ex.fillStyle = `rgba(${cr},${cg},${cb},${a})`;
          ex.fillRect(x, y, winW, winH);
          // Vorhang / Halbverdeckung
          if (Math.random() < 0.4) {
            ex.fillStyle = 'rgba(0,0,0,0.55)';
            ex.fillRect(x, y, winW, winH * (0.2 + Math.random() * 0.4));
          }
        }
      }
    }
    noise(ctx, S, S, 10);

    const map = toTexture(c, 1);
    const emissive = new THREE.CanvasTexture(ec);
    emissive.wrapS = emissive.wrapT = THREE.RepeatWrapping;
    emissive.colorSpace = THREE.SRGBColorSpace;
    const rough = new THREE.CanvasTexture(rc);
    rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
    return { map, emissive, rough, scheme, cols, rows };
  });
}

export const FACADE_COUNT = FACADE_SCHEMES.length;
/** Geschosshoehe und Fensterabstand in Metern — Stadt und Textur teilen sich das. */
export const FLOOR_H = 3.35;
export const WIN_W = 3.1;

/* ---------------------------------------------------------- Erdgeschoss / Laeden */
export function shopfrontMaps(seed = 0) {
  return cached('shop' + seed, () => {
    const S = 512;
    const { c, ctx } = makeCanvas(S, S);
    const { c: ec, ctx: ex } = makeCanvas(S, S);
    ctx.fillStyle = '#33383d';
    ctx.fillRect(0, 0, S, S);
    ex.fillStyle = '#000';
    ex.fillRect(0, 0, S, S);

    const bays = 3;
    const bw = S / bays;
    const hues = [[255, 90, 60], [60, 200, 255], [182, 255, 60], [255, 190, 70], [220, 110, 255]];
    for (let i = 0; i < bays; i++) {
      const x = i * bw;
      // Schaufenster
      const g = ctx.createLinearGradient(0, 60, 0, S);
      g.addColorStop(0, '#4c5a66');
      g.addColorStop(1, '#141a20');
      ctx.fillStyle = g;
      ctx.fillRect(x + 12, 96, bw - 24, S - 130);
      ctx.fillStyle = '#22262b';
      ctx.fillRect(x + 12, 96, bw - 24, 8);
      // Markise / Band
      ctx.fillStyle = '#1c2025';
      ctx.fillRect(x + 6, 44, bw - 12, 46);
      // Leuchtschrift
      const h = hues[(seed + i) % hues.length];
      ex.fillStyle = `rgba(${h[0]},${h[1]},${h[2]},0.95)`;
      const tw = bw * (0.3 + Math.random() * 0.35);
      ex.fillRect(x + (bw - tw) / 2, 58, tw, 16);
      // Innenlicht (nur ein Teil der Laeden ist abends offen)
      if ((seed + i) % 3 !== 0) {
        const g2 = ex.createLinearGradient(0, 110, 0, S - 40);
        g2.addColorStop(0, 'rgba(255,236,196,0.34)');
        g2.addColorStop(1, 'rgba(255,224,170,0.06)');
        ex.fillStyle = g2;
        ex.fillRect(x + 12, 110, bw - 24, S - 150);
      }
    }
    noise(ctx, S, S, 9);

    const map = toTexture(c, 1);
    const emissive = new THREE.CanvasTexture(ec);
    emissive.wrapS = emissive.wrapT = THREE.RepeatWrapping;
    emissive.colorSpace = THREE.SRGBColorSpace;
    return { map, emissive };
  });
}

/* ---------------------------------------------------------- Beton / Platzbelag */
export function concreteMaps() {
  return cached('concrete', () => {
    const S = 512;
    const T = 2; // grosse Platten
    const { c, ctx } = makeCanvas(S, S);
    ctx.fillStyle = '#565a5e';
    ctx.fillRect(0, 0, S, S);
    const t = S / T;
    for (let y = 0; y < T; y++) {
      for (let x = 0; x < T; x++) {
        const v = 78 + Math.random() * 16;
        ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
        ctx.fillRect(x * t + 3, y * t + 3, t - 6, t - 6);
        for (let i = 0; i < 260; i++) {
          const n = 50 + Math.random() * 70;
          ctx.fillStyle = `rgba(${n},${n},${n},${Math.random() * 0.14})`;
          ctx.beginPath();
          ctx.arc(x * t + Math.random() * t, y * t + Math.random() * t, Math.random() * 16, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.strokeStyle = 'rgba(38,40,43,0.8)';
    ctx.lineWidth = 4;
    for (let i = 0; i <= T; i++) {
      ctx.beginPath();
      ctx.moveTo(i * t, 0);
      ctx.lineTo(i * t, S);
      ctx.moveTo(0, i * t);
      ctx.lineTo(S, i * t);
      ctx.stroke();
    }
    noise(ctx, S, S, 14);

    const { c: rc, ctx: rx } = makeCanvas(S, S);
    rx.fillStyle = '#c0c0c0';
    rx.fillRect(0, 0, S, S);
    noise(rx, S, S, 46);
    const rough = new THREE.CanvasTexture(rc);
    rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
    return { map: toTexture(c, 1), rough };
  });
}

/* ---------------------------------------------------------- Dachflaeche */
export function roofMap() {
  return cached('roof', () => {
    const S = 256;
    const { c, ctx } = makeCanvas(S, S);
    ctx.fillStyle = '#33363a';
    ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 400; i++) {
      const v = 40 + Math.random() * 40;
      ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
      ctx.fillRect(Math.random() * S, Math.random() * S, Math.random() * 30, Math.random() * 30);
    }
    noise(ctx, S, S, 16);
    return toTexture(c, 1);
  });
}

/* ---------------------------------------------------------- Gras */
export function grassMap() {
  return cached('grass', () => {
    const S = 256;
    const { c, ctx } = makeCanvas(S, S);
    ctx.fillStyle = '#3d5a32';
    ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 9000; i++) {
      const g = 60 + Math.random() * 70;
      ctx.strokeStyle = `rgba(${g * 0.55},${g},${g * 0.45},${0.25 + Math.random() * 0.5})`;
      ctx.lineWidth = 1;
      const x = Math.random() * S;
      const y = Math.random() * S;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (Math.random() - 0.5) * 4, y - 2 - Math.random() * 4);
      ctx.stroke();
    }
    noise(ctx, S, S, 12);
    return toTexture(c, 1);
  });
}

/* ---------------------------------------------------------- Trittmatte */
/**
 * Gummimatte mit Fischgrätmuster, wie auf dem Trittbrett des G2.
 * Wird auf die Deckflaeche gelegt; die Rillen kommen aus der Rauheitskarte,
 * damit sie im Streiflicht auch wirklich sichtbar werden.
 */
export function gripMatMaps() {
  return cached('gripmat', () => {
    const W = 256;
    const H = 512;
    const { c, ctx } = makeCanvas(W, H);
    const { c: rc, ctx: rx } = makeCanvas(W, H);
    ctx.fillStyle = '#1a1b1e';
    ctx.fillRect(0, 0, W, H);
    rx.fillStyle = '#e6e6e6'; // Gummi ist grundsaetzlich matt
    rx.fillRect(0, 0, W, H);

    // Fischgraet: Reihen von V-Rillen
    const step = 13;
    for (let y = -W; y < H + W; y += step) {
      ctx.strokeStyle = 'rgba(255,255,255,0.055)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W / 2, y + W / 2);
      ctx.lineTo(W, y);
      ctx.stroke();

      rx.strokeStyle = 'rgba(90,90,90,0.9)';
      rx.lineWidth = 4;
      rx.beginPath();
      rx.moveTo(0, y);
      rx.lineTo(W / 2, y + W / 2);
      rx.lineTo(W, y);
      rx.stroke();
    }
    noise(ctx, W, H, 8);

    const map = new THREE.CanvasTexture(c);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    const rough = new THREE.CanvasTexture(rc);
    rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
    return { map, rough };
  });
}

/* ---------------------------------------------------------- Weiche Kreisscheibe (Schatten/Partikel) */
export function softDisc() {
  return cached('disc', () => {
    const S = 128;
    const { c, ctx } = makeCanvas(S, S);
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.25)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/* ---------------------------------------------------------- Lichtschein (Laternen-Halo) */
export function glowSprite(color = '#ffd9a0') {
  return cached('glow' + color, () => {
    const S = 128;
    const { c, ctx } = makeCanvas(S, S);
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, color);
    g.addColorStop(0.25, color.replace(')', ', 0.55)').replace('rgb', 'rgba'));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2);
    ctx.fill();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/* ---------------------------------------------------------- Regentropfen-Streifen */
export function rainStreak() {
  return cached('rain', () => {
    const { c, ctx } = makeCanvas(16, 64);
    const g = ctx.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(190,215,240,0)');
    g.addColorStop(0.45, 'rgba(200,225,255,0.75)');
    g.addColorStop(1, 'rgba(190,215,240,0)');
    ctx.fillStyle = g;
    ctx.fillRect(7, 0, 2, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/* ---------------------------------------------------------- Baumkrone (Billboard-Blaetter) */
export function leafMap() {
  return cached('leaf', () => {
    const S = 128;
    const { c, ctx } = makeCanvas(S, S);
    ctx.clearRect(0, 0, S, S);
    for (let i = 0; i < 260; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.pow(Math.random(), 0.62) * (S / 2 - 6);
      const x = S / 2 + Math.cos(a) * r;
      const y = S / 2 + Math.sin(a) * r * 0.92;
      const g = 70 + Math.random() * 75;
      ctx.fillStyle = `rgba(${g * 0.5},${g},${g * 0.42},${0.75 + Math.random() * 0.25})`;
      ctx.beginPath();
      ctx.ellipse(x, y, 5 + Math.random() * 7, 4 + Math.random() * 5, Math.random() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

export function disposeTextureCache() {
  cache.forEach((v) => {
    if (v?.isTexture) v.dispose();
    else if (v && typeof v === 'object') Object.values(v).forEach((x) => x?.isTexture && x.dispose());
  });
  cache.clear();
  allTex.clear();
}

/* ---------------------------------------------------------- Hoehenfeld -> Farbe/Rauheit/Normalen
   Ohne Normalenkarte sieht jede Flaeche aus wie bedrucktes Papier, egal
   wie fein die Farbkarte ist. Deshalb wird hier aus einer Hoehenfunktion
   gleich das ganze Set gebaut. */
function fieldMaps(key, W, H, fn, o = {}) {
  return cached(key, () => {
    const hgt = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) hgt[y * W + x] = fn(x / W, y / H, x, y);
    }
    const at = (x, y) => hgt[((y + H) % H) * W + ((x + W) % W)];

    const { c, ctx } = makeCanvas(W, H);
    const { c: nc, ctx: nx } = makeCanvas(W, H);
    const { c: rc, ctx: rx } = makeCanvas(W, H);
    const img = ctx.createImageData(W, H);
    const nimg = nx.createImageData(W, H);
    const rimg = rx.createImageData(W, H);

    const rgb = o.rgb || [26, 27, 30];
    const shade = o.shade ?? 0.55;
    const strength = o.strength ?? 3.0;
    const rLo = o.roughLow ?? 0.62;
    const rHi = o.roughHigh ?? 0.98;
    const grain = o.grain ?? 10;

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const h = at(x, y);
        const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
        const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
        const l = Math.hypot(-dx, -dy, 1);
        nimg.data[i] = ((-dx / l) * 0.5 + 0.5) * 255;
        nimg.data[i + 1] = ((-dy / l) * 0.5 + 0.5) * 255;
        nimg.data[i + 2] = ((1 / l) * 0.5 + 0.5) * 255;
        nimg.data[i + 3] = 255;

        const k = 1 - shade + shade * h;
        const g = (Math.random() - 0.5) * grain;
        img.data[i] = Math.max(0, Math.min(255, rgb[0] * k + g));
        img.data[i + 1] = Math.max(0, Math.min(255, rgb[1] * k + g));
        img.data[i + 2] = Math.max(0, Math.min(255, rgb[2] * k + g));
        img.data[i + 3] = 255;

        const rr = (rHi + (rLo - rHi) * h) * 255;
        rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = rr;
        rimg.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    nx.putImageData(nimg, 0, 0);
    rx.putImageData(rimg, 0, 0);

    const map = new THREE.CanvasTexture(c);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const normal = new THREE.CanvasTexture(nc);
    normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
    normal.anisotropy = 8;
    const rough = new THREE.CanvasTexture(rc);
    rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
    rough.anisotropy = 8;
    return { map, normal, rough };
  });
}

/**
 * Trittmatte des G2: quer laufende Gummirippen mit gerundetem Ruecken,
 * dazwischen tiefe Rillen. So sieht die Matte auf den Fotos aus.
 */
export function deckRibMaps() {
  return fieldMaps(
    'deckrib',
    128,
    256,
    (u, v) => {
      const per = 1 / 22; // Rippenabstand in v
      const t = (v % per) / per;
      // gerundeter Ruecken, scharfe Rille
      const rib = t < 0.72 ? Math.sin((t / 0.72) * Math.PI) ** 0.6 : 0;
      const edge = 0.06 + 0.94 * Math.min(1, Math.abs(u - 0.5) < 0.47 ? 1 : 0);
      return rib * edge;
    },
    { rgb: [24, 25, 28], shade: 0.5, strength: 5.5, roughLow: 0.72, roughHigh: 0.99, grain: 6 }
  );
}

/** Grober Waffelgriff fuer Lenkergriffe und Wheelie-Bar. */
export function waffleMaps() {
  return fieldMaps(
    'waffle',
    128,
    128,
    (u, v) => {
      const a = Math.abs(((u * 9) % 1) - 0.5) * 2;
      const b = Math.abs(((v * 9) % 1) - 0.5) * 2;
      const d = Math.max(a, b);
      return d < 0.62 ? 1 : Math.max(0, 1 - (d - 0.62) / 0.28);
    },
    { rgb: [20, 21, 24], shade: 0.55, strength: 4.0, roughLow: 0.7, roughHigh: 0.99, grain: 7 }
  );
}

/** Feine Gummistruktur fuer Reifenflanke und Lauflaeche. */
export function rubberMaps() {
  return fieldMaps(
    'rubberfine',
    128,
    128,
    (u, v, x, y) => {
      const n = Math.sin(x * 1.7) * Math.cos(y * 2.3) * 0.5 + 0.5;
      return 0.35 + 0.65 * (n * 0.6 + Math.random() * 0.4);
    },
    { rgb: [17, 18, 21], shade: 0.22, strength: 1.1, roughLow: 0.88, roughHigh: 1.0, grain: 5 }
  );
}

/** Feiner Buerststrich fuer Alu-Teile (Stem, Lenker, Hebel). */
export function brushedMaps() {
  return fieldMaps(
    'brushedfine',
    256,
    64,
    (u, v, x, y) => 0.4 + 0.6 * (Math.sin(y * 9.1 + Math.sin(y * 2.3) * 3) * 0.5 + 0.5) * (0.6 + Math.random() * 0.4),
    { rgb: [150, 156, 163], shade: 0.16, strength: 0.7, roughLow: 0.3, roughHigh: 0.52, grain: 4 }
  );
}

/**
 * Trittmatte des G2: V-foermige Rippen (Fischgraet), die Spitze zeigt nach
 * vorn. Quer laufende Geraden waren falsch — auf den Fotos ist es ein
 * durchgehendes Chevron-Muster.
 */
export function deckChevronMaps() {
  return fieldMaps(
    'deckchevron',
    128,
    256,
    (u, v) => {
      /* Die Schraege muss die halbe Kachelbreite ueber mehrere Rippen
         versetzen, sonst sieht das V wie eine gerade Linie aus. */
      const per = 1 / 16;
      const t = (((v + Math.abs(u - 0.5) * 0.47) % per) + per) % per;
      const p = t / per;
      const rib = p < 0.68 ? Math.sin((p / 0.68) * Math.PI) ** 0.55 : 0;
      // Rand der Matte etwas flacher
      const edge = Math.abs(u - 0.5) > 0.46 ? 0.4 : 1;
      return rib * edge;
    },
    { rgb: [24, 25, 28], shade: 0.5, strength: 5.0, roughLow: 0.72, roughHigh: 0.99, grain: 6 }
  );
}
