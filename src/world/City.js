import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as TEX from './textures.js';
import { FLOOR_H } from './textures.js';
import * as P from './propGeo.js';
import * as MAT from '../render/materials.js';

/* ============================================================
   Stadtraster
   ============================================================ */
export const TILE = 112;        // Abstand zwischen zwei Strassenachsen
export const ROAD_HALF = 8.5;   // halbe Fahrbahnbreite
export const WALK = 5.5;        // Gehwegbreite
export const CURB_H = 0.16;     // Bordsteinhoehe
export const BLOCK_R = 4;       // Strassen bei k = -4..4  -> ~900 x 900 m
export const GRID_MAX = BLOCK_R * TILE;

const FEAT_CELL = 28;
const COL_CELL = 24;

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Flaches Rechteck mit weltbezogenen UVs (kachelt sauber). */
function flatQuad(x0, z0, x1, z1, y, uvScale = 4) {
  const w = x1 - x0;
  const d = z1 - z0;
  const g = new THREE.PlaneGeometry(w, d, 1, 1);
  g.rotateX(-Math.PI / 2);
  g.translate(x0 + w / 2, y, z0 + d / 2);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const px = g.attributes.position.getX(i);
    const pz = g.attributes.position.getZ(i);
    uv.setXY(i, px / uvScale, pz / uvScale);
  }
  return g;
}

/** Box mit weltbezogenen UVs — fuer Betonteile, damit nichts gestreckt wirkt. */
function uvBox(w, h, d, x, y, z, scale = 5) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const face = (i, su, sv) => {
    for (let k = 0; k < 4; k++) {
      const idx = i * 4 + k;
      uv.setXY(idx, uv.getX(idx) * su, uv.getY(idx) * sv);
    }
  };
  face(0, d / scale, h / scale);
  face(1, d / scale, h / scale);
  face(2, w / scale, d / scale);
  face(3, w / scale, d / scale);
  face(4, w / scale, h / scale);
  face(5, w / scale, h / scale);
  g.translate(x, y, z);
  return g;
}

/**
 * Box, deren UVs in ganzen Kacheln aufgehen.
 * Ganze Kacheln sind wichtig, damit an den Hausecken keine halben
 * Fenster stehen — dafuer werden die Fenster minimal gestreckt.
 */
function tiledBox(w, h, d, tileX = 6.8, tileY = 6.7) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const nW = Math.max(1, Math.round(w / tileX));
  const nD = Math.max(1, Math.round(d / tileX));
  const nH = Math.max(1, Math.round(h / tileY));
  const face = (i, su, sv) => {
    for (let k = 0; k < 4; k++) {
      const idx = i * 4 + k;
      uv.setXY(idx, uv.getX(idx) * su, uv.getY(idx) * sv);
    }
  };
  face(0, nD, nH);
  face(1, nD, nH);
  face(2, nW, nD);
  face(3, nW, nD);
  face(4, nW, nH);
  face(5, nW, nH);
  return g;
}

export class City {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'city';
    scene.add(this.group);

    this.propScale = opts.props ?? 1.0;
    this.shadows = opts.shadows ?? true;
    this.seed = opts.seed ?? 20260822;
    this.rng = mulberry32(this.seed);

    this.features = new Map();   // Bodenmerkmale (Podeste, Treppen, Rampen)
    this.colliders = new Map();  // Hindernisse
    this.lamps = [];             // Laternenpositionen
    this.lampGrid = new Map();
    this.materials = {};
    this.emissiveMats = [];
    this.wetMats = [];
    this.lampLights = [];
    this.blocks = [];
    this.spawns = [];
  }

  /* -------------------------------------------------- Raster-Helfer */
  static roadK(v) {
    return Math.max(-BLOCK_R, Math.min(BLOCK_R, Math.round(v / TILE)));
  }
  static roadDist(v) {
    return Math.abs(v - City.roadK(v) * TILE);
  }

  /* -------------------------------------------------- Bodenabfrage */
  addFeature(f) {
    const cx0 = Math.floor(f.x0 / FEAT_CELL);
    const cx1 = Math.floor(f.x1 / FEAT_CELL);
    const cz0 = Math.floor(f.z0 / FEAT_CELL);
    const cz1 = Math.floor(f.z1 / FEAT_CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const k = cx + ',' + cz;
        if (!this.features.has(k)) this.features.set(k, []);
        this.features.get(k).push(f);
      }
    }
  }

  /** Liefert Hoehe und Untergrundart an einer Weltposition. */
  groundInfo(x, z) {
    let h;
    let type;
    // isRamp ist eine reine Geometrie-Aussage (durchgehende Neigung),
    // getrennt von `type` (Material fuer Grip/Optik) -- eine Rampe traegt
    // meist surface:'plaza', type waere sonst nie 'ramp' zu erkennen.
    let isRamp = false;
    if (Math.abs(x) > GRID_MAX + WALK + ROAD_HALF || Math.abs(z) > GRID_MAX + WALK + ROAD_HALF) {
      h = CURB_H;
      type = 'grass';
    } else {
      const dx = City.roadDist(x);
      const dz = City.roadDist(z);
      if (dx < ROAD_HALF || dz < ROAD_HALF) {
        h = 0;
        type = 'road';
      } else {
        h = CURB_H;
        type = 'walk';
      }
    }

    const cell = this.features.get(Math.floor(x / FEAT_CELL) + ',' + Math.floor(z / FEAT_CELL));
    if (cell) {
      for (const f of cell) {
        if (x < f.x0 || x > f.x1 || z < f.z0 || z > f.z1) continue;
        let fh = f.h;
        if (f.type === 'ramp') {
          const t = f.axis === 'x' ? (x - f.x0) / (f.x1 - f.x0) : (z - f.z0) / (f.z1 - f.z0);
          fh = THREE.MathUtils.lerp(f.h0, f.h1, f.flip ? 1 - t : t);
        }
        if (fh > h) {
          h = fh;
          type = f.surface || f.type;
          isRamp = f.type === 'ramp';
        }
      }
    }
    return { h, type, isRamp };
  }

  groundHeight(x, z) {
    return this.groundInfo(x, z).h;
  }

  /** Normale der Oberflaeche (fuer Rampen / Treppen). */
  surfaceNormal(x, z, out = new THREE.Vector3()) {
    const e = 0.6;
    const hx = this.groundHeight(x + e, z) - this.groundHeight(x - e, z);
    const hz = this.groundHeight(x, z + e) - this.groundHeight(x, z - e);
    return out.set(-hx / (2 * e), 1, -hz / (2 * e)).normalize();
  }

  /* -------------------------------------------------- Kollision */
  addBox(x0, z0, x1, z1, top, hard = true) {
    const c = { kind: 'box', x0, z0, x1, z1, top, hard };
    const cx0 = Math.floor(x0 / COL_CELL);
    const cx1 = Math.floor(x1 / COL_CELL);
    const cz0 = Math.floor(z0 / COL_CELL);
    const cz1 = Math.floor(z1 / COL_CELL);
    for (let cx = cx0; cx <= cx1; cx++)
      for (let cz = cz0; cz <= cz1; cz++) {
        const k = cx + ',' + cz;
        if (!this.colliders.has(k)) this.colliders.set(k, []);
        this.colliders.get(k).push(c);
      }
  }

  addCircle(x, z, r, top, hard = false) {
    const c = { kind: 'circle', x, z, r, top, hard };
    const cx0 = Math.floor((x - r) / COL_CELL);
    const cx1 = Math.floor((x + r) / COL_CELL);
    const cz0 = Math.floor((z - r) / COL_CELL);
    const cz1 = Math.floor((z + r) / COL_CELL);
    for (let cx = cx0; cx <= cx1; cx++)
      for (let cz = cz0; cz <= cz1; cz++) {
        const k = cx + ',' + cz;
        if (!this.colliders.has(k)) this.colliders.set(k, []);
        this.colliders.get(k).push(c);
      }
  }

  /**
   * Schiebt einen Kreis (Scooter) aus allen Hindernissen heraus.
   * Liefert Verschiebung, Normale und ob es ein harter Treffer war.
   */
  collide(x, y, z, radius, out = { px: 0, pz: 0, nx: 0, nz: 0, hit: false, hard: false }) {
    out.px = 0;
    out.pz = 0;
    out.nx = 0;
    out.nz = 0;
    out.hit = false;
    out.hard = false;
    // Staerkste Ueberlappung gewinnt statt Summe ueber alle Treffer --
    // sonst koennen sich Schubvektoren benachbarter Collider gegenseitig
    // aufheben (z.B. zwei Autos nebeneinander) und der Scooter rutscht
    // durch den Spalt. Aufruferseitig wird collide() mehrfach nacheinander
    // aufgerufen, um auch aus mehreren gleichzeitig ueberlappenden
    // Hindernissen sauber herausgeschoben zu werden.
    let bestPen = -Infinity;
    const cx = Math.floor(x / COL_CELL);
    const cz = Math.floor(z / COL_CELL);
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      for (let iz = cz - 1; iz <= cz + 1; iz++) {
        const list = this.colliders.get(ix + ',' + iz);
        if (!list) continue;
        for (const c of list) {
          if (y > c.top - 0.12) continue; // drueber weg gesprungen
          let nx, nz, pen;
          if (c.kind === 'box') {
            const qx = Math.max(c.x0, Math.min(x, c.x1));
            const qz = Math.max(c.z0, Math.min(z, c.z1));
            const dx = x - qx;
            const dz = z - qz;
            const d2 = dx * dx + dz * dz;
            if (d2 > radius * radius) continue;
            const d = Math.sqrt(d2);
            if (d < 1e-5) {
              // Mittelpunkt im Inneren: zur naechsten Kante schieben.
              // nx/nz hier direkt setzen (schon Einheitsvektoren) statt
              // durch d zu teilen -- d ist hier ~0, eine Division haette
              // einen riesigen Schubvektor erzeugt und den Scooter
              // quer ueber die Karte katapultiert.
              const l = x - c.x0, r = c.x1 - x, b = z - c.z0, t = c.z1 - z;
              const m = Math.min(l, r, b, t);
              if (m === l) { nx = -1; nz = 0; }
              else if (m === r) { nx = 1; nz = 0; }
              else if (m === b) { nx = 0; nz = -1; }
              else { nx = 0; nz = 1; }
              pen = radius + m;
            } else {
              nx = dx / d;
              nz = dz / d;
              pen = radius - d;
            }
          } else {
            const dx = x - c.x;
            const dz = z - c.z;
            const rr = radius + c.r;
            const d2 = dx * dx + dz * dz;
            if (d2 > rr * rr) continue;
            const d = Math.max(0.001, Math.sqrt(d2));
            nx = dx / d;
            nz = dz / d;
            pen = rr - d;
          }
          out.hit = true;
          if (pen > bestPen) {
            bestPen = pen;
            out.px = nx * pen;
            out.pz = nz * pen;
            out.nx = nx;
            out.nz = nz;
            out.hard = c.hard;
          }
        }
      }
    }
    return out;
  }

  /* ==================================================================
     AUFBAU
     ================================================================== */
  async build(onProgress = () => {}) {
    const yield_ = () => new Promise((r) => setTimeout(r, 0));

    this.makeMaterials();
    onProgress(0.1, 'loadCity');
    await yield_();

    this.buildGround();
    onProgress(0.28, 'loadCity');
    await yield_();

    this.planBlocks();
    this.buildBlocks();
    onProgress(0.55, 'loadCity');
    await yield_();

    this.buildRoadMarkings();
    onProgress(0.66, 'loadCity');
    await yield_();

    this.buildProps();
    onProgress(0.86, 'loadLight');
    await yield_();

    this.buildLampLights();
    this.buildBoundary();
    onProgress(0.94, 'loadLight');
    await yield_();
  }

  makeMaterials() {
    const asphalt = TEX.asphaltMaps();
    const walk = TEX.sidewalkMaps();

    asphalt.map.repeat.set(1, 1);
    walk.map.repeat.set(1, 1);

    this.materials.road = new THREE.MeshStandardMaterial({
      map: asphalt.map,
      roughnessMap: asphalt.rough,
      roughness: 0.95,
      metalness: 0.0,
      envMapIntensity: 0.4,
    });
    this.materials.walk = new THREE.MeshStandardMaterial({
      map: walk.map,
      roughnessMap: walk.rough,
      roughness: 0.9,
      metalness: 0.0,
      envMapIntensity: 0.4,
    });
    this.materials.curb = new THREE.MeshStandardMaterial({ color: 0x74797d, roughness: 0.84, metalness: 0, envMapIntensity: 0.5 });
    this.materials.grass = new THREE.MeshStandardMaterial({ map: TEX.grassMap(), roughness: 1.0, metalness: 0, envMapIntensity: 0.3 });
    this.materials.grass.map.repeat.set(1, 1);
    this.materials.paint = new THREE.MeshStandardMaterial({ color: 0xc9ccc6, roughness: 0.7, metalness: 0, envMapIntensity: 0.5 });
    this.materials.roof = new THREE.MeshStandardMaterial({ map: TEX.roofMap(), roughness: 0.92, metalness: 0.05, envMapIntensity: 0.5 });
    const conc = TEX.concreteMaps();
    this.materials.concrete = new THREE.MeshStandardMaterial({
      map: conc.map,
      roughnessMap: conc.rough,
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.45,
    });
    this.materials.water = new THREE.MeshPhysicalMaterial({
      color: 0x2b5d72, roughness: 0.06, metalness: 0.1, envMapIntensity: 2.4, transparent: true, opacity: 0.85,
    });

    // Fassaden je Schema
    this.materials.facades = [];
    this.materials.shops = [];
    this.facadeTile = [];
    for (let i = 0; i < TEX.FACADE_COUNT; i++) {
      const f = TEX.facadeMaps(i);
      this.facadeTile.push({ x: f.cols * TEX.WIN_W, y: f.rows * TEX.FLOOR_H });
      const m = new THREE.MeshStandardMaterial({
        map: f.map,
        roughnessMap: f.rough,
        emissiveMap: f.emissive,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0,
        roughness: 0.85,
        metalness: 0.05,
        envMapIntensity: 0.5,
      });
      this.materials.facades.push(m);
      this.emissiveMats.push(m);

      const s = TEX.shopfrontMaps(i);
      const sm = new THREE.MeshStandardMaterial({
        map: s.map,
        emissiveMap: s.emissive,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.05,
        roughness: 0.4,
        metalness: 0.15,
        envMapIntensity: 0.9,
      });
      this.materials.shops.push(sm);
      this.emissiveMats.push(sm);
    }

    // Props
    this.materials.props = {
      metalPole: MAT.darkMetal('#767d86'),
      metalDark: MAT.darkMetal('#2c3237'),
      alu: MAT.brushedAlu(),
      wood: MAT.plastic('#7d5f3f', 0.78),
      white: MAT.plastic('#e6e8ea', 0.55),
      red: MAT.paintedMetal('#c02a2a', { metalness: 0.25, roughness: 0.42 }),
      signBlue: MAT.plastic('#1d4fa5', 0.42),
      concrete: this.materials.concrete,
      glass: MAT.glassMat('#a9cadb', 0.28),
      leaf: new THREE.MeshStandardMaterial({ color: 0x4d7a3c, roughness: 0.92, metalness: 0, flatShading: true }),
      bark: new THREE.MeshStandardMaterial({ color: 0x53412f, roughness: 0.96, metalness: 0 }),
      emWarm: MAT.emissiveMat('#ffcf8f', 0.0),
      emRed: MAT.emissiveMat('#ff3020', 0.35),
      emYellow: MAT.emissiveMat('#ffc020', 0.2),
      emGreen: MAT.emissiveMat('#30ff70', 0.5),
      carBody: MAT.paintedMetal('#ffffff', { metalness: 0.4, roughness: 0.33, extra: { envMapIntensity: 0.8 } }),
      carGlass: new THREE.MeshPhysicalMaterial({ color: 0x1b2228, roughness: 0.16, metalness: 0.25, envMapIntensity: 0.9 }),
      carTire: MAT.rubber(),
      carRim: MAT.brushedAlu('#b9c0c7'),
      carTrim: MAT.darkMetal('#33383d'),
      carLightF: MAT.emissiveMat('#fff2d8', 0.0),
      carLightR: MAT.emissiveMat('#ff2a1a', 0.15),
    };
    this.lampMat = this.materials.props.emWarm;
    this.shopMats = this.materials.shops;

    this.wetMats = [
      this.materials.road,
      this.materials.walk,
      this.materials.curb,
      this.materials.paint,
      this.materials.concrete,
      this.materials.props.metalPole,
      this.materials.props.metalDark,
      this.materials.props.carBody,
      ...this.materials.facades,
    ];
    this.wetMats.forEach((m) => (m.userData.dryRoughness = m.roughness));
  }

  /* -------------------------------------------------- Fahrbahn + Gehwege */
  buildGround() {
    const E = GRID_MAX + ROAD_HALF + WALK;

    // Asphaltflaeche unter allem
    // Kachelmass bewusst klein: je feiner die Koernung, desto mehr hat das
    // Auge zum Mitverfolgen — das ist der billigste Tempoeindruck ueberhaupt.
    const road = new THREE.Mesh(flatQuad(-E, -E, E, E, 0, 4.5), this.materials.road);
    road.receiveShadow = true;
    road.name = 'road';
    this.group.add(road);

    // Umland
    const outer = 900;
    const ring = [];
    ring.push(flatQuad(-outer, -outer, outer, -E, CURB_H, 9));
    ring.push(flatQuad(-outer, E, outer, outer, CURB_H, 9));
    ring.push(flatQuad(-outer, -E, -E, E, CURB_H, 9));
    ring.push(flatQuad(E, -E, outer, E, CURB_H, 9));
    const grass = new THREE.Mesh(mergeGeometries(ring, false), this.materials.grass);
    grass.receiveShadow = true;
    this.group.add(grass);
  }

  planBlocks() {
    const r = this.rng;
    for (let bx = -BLOCK_R; bx < BLOCK_R; bx++) {
      for (let bz = -BLOCK_R; bz < BLOCK_R; bz++) {
        const cxw = (bx + 0.5) * TILE;
        const czw = (bz + 0.5) * TILE;
        const distC = Math.hypot(bx + 0.5, bz + 0.5);
        let type = 'build';
        const roll = r();
        if (bx === 0 && bz === 0) type = 'plaza';
        else if (bx === -2 && bz === 1) type = 'park';
        else if (bx === 2 && bz === -2) type = 'park';
        else if (bx === 1 && bz === 2) type = 'plaza';
        else if (roll < 0.07) type = 'park';
        else if (roll < 0.13) type = 'lot';
        this.blocks.push({ bx, bz, cx: cxw, cz: czw, type, distC });
      }
    }
  }

  buildBlocks() {
    const half = TILE / 2 - ROAD_HALF; // 47.5
    const inner = TILE / 2 - ROAD_HALF - WALK; // 42

    const walkGeos = [];
    const curbGeos = [];
    const grassGeos = [];
    const concreteGeos = [];
    const roofGeos = [];
    const facadeGeos = this.materials.facades.map(() => []);
    const shopGeos = this.materials.shops.map(() => []);
    const r = this.rng;

    for (const b of this.blocks) {
      const x0 = b.cx - half;
      const x1 = b.cx + half;
      const z0 = b.cz - half;
      const z1 = b.cz + half;

      // Gehwegplatte (Oberseite) + Bordstein-Seiten
      walkGeos.push(flatQuad(x0, z0, x1, z1, CURB_H, 4));
      const cb = (gx0, gz0, gx1, gz1) => {
        const g = new THREE.BoxGeometry(gx1 - gx0, CURB_H, gz1 - gz0);
        g.translate((gx0 + gx1) / 2, CURB_H / 2, (gz0 + gz1) / 2);
        curbGeos.push(g);
      };
      cb(x0, z0, x1, z0 + 0.22);
      cb(x0, z1 - 0.22, x1, z1);
      cb(x0, z0, x0 + 0.22, z1);
      cb(x1 - 0.22, z0, x1, z1);

      const ix0 = b.cx - inner;
      const ix1 = b.cx + inner;
      const iz0 = b.cz - inner;
      const iz1 = b.cz + inner;

      if (b.type === 'park') {
        this.buildPark(b, ix0, iz0, ix1, iz1, grassGeos, concreteGeos);
      } else if (b.type === 'plaza') {
        this.buildPlaza(b, ix0, iz0, ix1, iz1, concreteGeos);
      } else if (b.type === 'lot') {
        concreteGeos.push(flatQuad(ix0, iz0, ix1, iz1, CURB_H + 0.005, 5));
        this.spawns.push(new THREE.Vector3(b.cx, CURB_H, b.cz));
      } else {
        this.buildLots(b, ix0, iz0, ix1, iz1, facadeGeos, shopGeos, roofGeos, concreteGeos, r);
      }
    }

    const add = (geos, mat, shadow = true) => {
      if (!geos.length) return null;
      const m = new THREE.Mesh(mergeGeometries(geos, false), mat);
      m.castShadow = shadow;
      m.receiveShadow = true;
      this.group.add(m);
      return m;
    };

    add(walkGeos, this.materials.walk, false);
    add(curbGeos, this.materials.curb, this.shadows);
    add(grassGeos, this.materials.grass, false);
    add(concreteGeos, this.materials.concrete, this.shadows);
    add(roofGeos, this.materials.roof, this.shadows);
    facadeGeos.forEach((g, i) => add(g, this.materials.facades[i], this.shadows));
    shopGeos.forEach((g, i) => add(g, this.materials.shops[i], this.shadows));
  }

  /* -------------------------------------------------- Bebauung eines Blocks */
  buildLots(b, ix0, iz0, ix1, iz1, facadeGeos, shopGeos, roofGeos, concreteGeos, r) {
    concreteGeos.push(flatQuad(ix0, iz0, ix1, iz1, CURB_H + 0.004, 5));

    // Innenflaeche in 1x1 .. 4x4 Parzellen teilen -- breiter gestreut als
    // vorher (nur 2x2/3x3), damit nicht jeder Block im selben "Korn"
    // bebaut wirkt: mal ein einzelnes grosses Gebaeude, mal viele kleine.
    const pick = () => {
      const v = r();
      if (v < 0.12) return 1;
      if (v < 0.55) return 2;
      if (v < 0.88) return 3;
      return 4;
    };
    const nx = pick();
    const nz = pick();
    const gapMin = 1.4;
    const W = (ix1 - ix0) / nx;
    const D = (iz1 - iz0) / nz;
    const central = Math.max(0, 1 - b.distC / 4.6); // Innenstadt = hoeher

    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        if (r() < 0.1) continue; // Baulücke / Hinterhof
        const gx = gapMin + r() * 2.2;
        const gz = gapMin + r() * 2.2;
        const x0 = ix0 + i * W + gx / 2;
        const x1 = ix0 + (i + 1) * W - gx / 2;
        const z0 = iz0 + j * D + gz / 2;
        const z1 = iz0 + (j + 1) * D - gz / 2;
        const w = x1 - x0;
        const d = z1 - z0;
        if (w < 8 || d < 8) continue;

        const scheme = Math.floor(r() * this.materials.facades.length);
        const tileX = this.facadeTile[scheme].x;
        const tileY = this.facadeTile[scheme].y;

        // Hoehe in ganzen Texturbaendern, damit die Fensterreihen aufgehen
        const bands = Math.max(1, Math.round(1 + r() * 2 + central * 4 + (r() < 0.08 ? 3 : 0)));
        const shopH = 4.4;
        const bodyH = bands * tileY;
        const h = shopH + bodyH;
        const floors = Math.round(h / FLOOR_H);
        const cx = (x0 + x1) / 2;
        const cz = (z0 + z1) / 2;

        // Erdgeschoss (Laden)
        const sg = tiledBox(w + 0.12, shopH, d + 0.12, 5.2, shopH);
        sg.translate(cx, CURB_H + shopH / 2, cz);
        shopGeos[scheme].push(sg);

        // Obergeschosse
        const bg = tiledBox(w, bodyH, d, tileX, tileY);
        bg.translate(cx, CURB_H + shopH + bodyH / 2, cz);
        facadeGeos[scheme].push(bg);

        // Rueckspringendes Staffelgeschoss bei hohen Haeusern
        if (bands > 3 && r() < 0.5) {
          const sw = w * 0.72;
          const sd = d * 0.72;
          const sh = tileY;
          const tg = tiledBox(sw, sh, sd, tileX, tileY);
          tg.translate(cx, CURB_H + h + sh / 2, cz);
          facadeGeos[scheme].push(tg);
          const rc = flatQuad(cx - sw / 2, cz - sd / 2, cx + sw / 2, cz + sd / 2, CURB_H + h + sh + 0.02, 4);
          roofGeos.push(rc);
        }

        // Dach + Attika
        const rq = flatQuad(x0, z0, x1, z1, CURB_H + h + 0.02, 4);
        roofGeos.push(rq);
        const par = 0.55;
        const mk = (px0, pz0, px1, pz1) => {
          const g = new THREE.BoxGeometry(px1 - px0, par, pz1 - pz0);
          g.translate((px0 + px1) / 2, CURB_H + h + par / 2, (pz0 + pz1) / 2);
          roofGeos.push(g);
        };
        mk(x0, z0, x1, z0 + 0.35);
        mk(x0, z1 - 0.35, x1, z1);
        mk(x0, z0, x0 + 0.35, z1);
        mk(x1 - 0.35, z0, x1, z1);

        // Dachaufbauten
        const units = Math.floor(r() * 3);
        for (let u = 0; u < units; u++) {
          const ux = THREE.MathUtils.lerp(x0 + 2, x1 - 2, r());
          const uz = THREE.MathUtils.lerp(z0 + 2, z1 - 2, r());
          const ru = P.roofUnit(Math.floor(r() * 4)).geo;
          Object.entries(ru).forEach(([, g]) => {
            g.translate(ux, CURB_H + h + 0.05, uz);
            roofGeos.push(g);
          });
        }

        this.addBox(x0, z0, x1, z1, CURB_H + h, true);
      }
    }
  }

  /* -------------------------------------------------- Park */
  buildPark(b, ix0, iz0, ix1, iz1, grassGeos, concreteGeos) {
    grassGeos.push(flatQuad(ix0, iz0, ix1, iz1, CURB_H + 0.004, 6));
    // Kreuzwege
    const pw = 3.2;
    concreteGeos.push(flatQuad(b.cx - pw / 2, iz0, b.cx + pw / 2, iz1, CURB_H + 0.012, 4));
    concreteGeos.push(flatQuad(ix0, b.cz - pw / 2, ix1, b.cz + pw / 2, CURB_H + 0.012, 4));
    b.trees = [];
    const r = this.rng;
    const count = Math.round(26 * this.propScale); // war 16 -- wirkte kahl
    for (let i = 0; i < count; i++) {
      const x = THREE.MathUtils.lerp(ix0 + 3, ix1 - 3, r());
      const z = THREE.MathUtils.lerp(iz0 + 3, iz1 - 3, r());
      if (Math.abs(x - b.cx) < 3 || Math.abs(z - b.cz) < 3) continue;
      b.trees.push([x, z]);
      // Collider wird zentral in buildProps() gesetzt (dort mit dem
      // korrekten, an den Stammradius angepassten Wert) -- hier nicht
      // nochmal doppelt und zu gross registrieren.
    }
    b.benches = [];
    for (let i = 0; i < 4; i++) {
      const along = r() < 0.5;
      const t = THREE.MathUtils.lerp(-0.8, 0.8, r());
      const x = along ? b.cx + t * (ix1 - ix0) * 0.45 : b.cx + (r() < 0.5 ? -1 : 1) * (pw / 2 + 1.4);
      const z = along ? b.cz + (r() < 0.5 ? -1 : 1) * (pw / 2 + 1.4) : b.cz + t * (iz1 - iz0) * 0.45;
      b.benches.push([x, z, along ? 0 : Math.PI / 2]);
    }
    this.spawns.push(new THREE.Vector3(b.cx, CURB_H, b.cz));
  }

  /* -------------------------------------------------- Platz mit Treppen & Kanten */
  buildPlaza(b, ix0, iz0, ix1, iz1, concreteGeos) {
    concreteGeos.push(flatQuad(ix0, iz0, ix1, iz1, CURB_H + 0.005, 5));

    const pad = 9;
    const px0 = ix0 + pad;
    const px1 = ix1 - pad;
    const pz0 = iz0 + pad;
    const pz1 = iz1 - pad;
    const H = CURB_H + 0.62;

    // Podest
    const plat = uvBox(px1 - px0, H - CURB_H, pz1 - pz0, (px0 + px1) / 2, CURB_H + (H - CURB_H) / 2, (pz0 + pz1) / 2);
    concreteGeos.push(plat);
    concreteGeos.push(flatQuad(px0, pz0, px1, pz1, H + 0.001, 5));
    this.addFeature({ x0: px0, z0: pz0, x1: px1, z1: pz1, h: H, type: 'platform', surface: 'plaza' });
    // Podestkanten als Hindernis (unterhalb der Oberkante)
    this.addBox(px0, pz0, px1, pz1, H - 0.02, false);

    // Treppen an zwei Seiten
    const steps = 4;
    const sh = (H - CURB_H) / steps;
    const stairW = 14;
    const mkStairs = (axis, sign) => {
      for (let s = 0; s < steps; s++) {
        const depth = 0.42;
        const y = CURB_H + sh * (s + 1);
        let sx0, sx1, sz0, sz1;
        if (axis === 'z') {
          const zEdge = sign > 0 ? pz1 : pz0;
          sz0 = sign > 0 ? zEdge + (steps - 1 - s) * depth : zEdge - (steps - s) * depth;
          sz1 = sz0 + depth;
          sx0 = (px0 + px1) / 2 - stairW / 2;
          sx1 = (px0 + px1) / 2 + stairW / 2;
        } else {
          const xEdge = sign > 0 ? px1 : px0;
          sx0 = sign > 0 ? xEdge + (steps - 1 - s) * depth : xEdge - (steps - s) * depth;
          sx1 = sx0 + depth;
          sz0 = (pz0 + pz1) / 2 - stairW / 2;
          sz1 = (pz0 + pz1) / 2 + stairW / 2;
        }
        const g = uvBox(sx1 - sx0, y - CURB_H, sz1 - sz0, (sx0 + sx1) / 2, CURB_H + (y - CURB_H) / 2, (sz0 + sz1) / 2);
        concreteGeos.push(g);
        this.addFeature({ x0: sx0, z0: sz0, x1: sx1, z1: sz1, h: y, type: 'platform', surface: 'stairs' });
      }
    };
    mkStairs('z', 1);
    mkStairs('x', -1);

    // Zwei sanfte Rampen (Architektur-Bank, kein Skatepark)
    const rampLen = 5.5;
    const mkRamp = (axis, sign) => {
      let x0, x1, z0, z1;
      if (axis === 'z') {
        const zEdge = sign > 0 ? pz1 : pz0;
        z0 = sign > 0 ? zEdge : zEdge - rampLen;
        z1 = z0 + rampLen;
        x0 = px0 + 4;
        x1 = px0 + 4 + 7;
      } else {
        const xEdge = sign > 0 ? px1 : px0;
        x0 = sign > 0 ? xEdge : xEdge - rampLen;
        x1 = x0 + rampLen;
        z0 = pz0 + 4;
        z1 = pz0 + 4 + 7;
      }
      const segs = 8;
      for (let s = 0; s < segs; s++) {
        const t0 = s / segs;
        const t1 = (s + 1) / segs;
        const hh0 = THREE.MathUtils.lerp(CURB_H, H, axis === 'z' ? (sign > 0 ? 1 - t0 : t0) : sign > 0 ? 1 - t0 : t0);
        const hh1 = THREE.MathUtils.lerp(CURB_H, H, axis === 'z' ? (sign > 0 ? 1 - t1 : t1) : sign > 0 ? 1 - t1 : t1);
        let sx0 = x0, sx1 = x1, sz0 = z0, sz1 = z1;
        if (axis === 'z') {
          sz0 = THREE.MathUtils.lerp(z0, z1, t0);
          sz1 = THREE.MathUtils.lerp(z0, z1, t1);
        } else {
          sx0 = THREE.MathUtils.lerp(x0, x1, t0);
          sx1 = THREE.MathUtils.lerp(x0, x1, t1);
        }
        const hh = Math.max(hh0, hh1);
        const g = uvBox(sx1 - sx0, hh - CURB_H, sz1 - sz0, (sx0 + sx1) / 2, CURB_H + (hh - CURB_H) / 2, (sz0 + sz1) / 2);
        concreteGeos.push(g);
        this.addFeature({
          x0: sx0, z0: sz0, x1: sx1, z1: sz1,
          type: 'ramp', axis: axis === 'z' ? 'z' : 'x',
          h0: hh0, h1: hh1, h: hh, surface: 'plaza',
        });
      }
    };
    mkRamp('z', -1);
    mkRamp('x', 1);

    // Sitzkanten (Ledges) auf dem Podest
    b.ledges = [];
    for (let i = 0; i < 3; i++) {
      const lx = THREE.MathUtils.lerp(px0 + 4, px1 - 4, (i + 0.5) / 3);
      const lz = pz0 + 3.5;
      const g = uvBox(6, 0.42, 0.9, lx, H + 0.21, lz, 3);
      concreteGeos.push(g);
      this.addFeature({ x0: lx - 3, z0: lz - 0.45, x1: lx + 3, z1: lz + 0.45, h: H + 0.42, type: 'platform', surface: 'plaza' });
      this.addBox(lx - 3, lz - 0.45, lx + 3, lz + 0.45, H + 0.4, false);
    }

    b.plaza = { px0, pz0, px1, pz1, H };
    b.fountain = [(px0 + px1) / 2, (pz0 + pz1) / 2];
    this.addCircle(b.fountain[0], b.fountain[1], 3.4, H + 1.6, false);
    this.spawns.push(new THREE.Vector3(b.cx, CURB_H, b.cz - pad - 4));
  }

  /* -------------------------------------------------- Fahrbahnmarkierung */
  buildRoadMarkings() {
    const geos = [];
    const mk = (x0, z0, x1, z1, y = 0.014) => {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
      g.rotateX(-Math.PI / 2);
      g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
      geos.push(g);
    };

    const dash = 3.0;
    const gap = 3.6;
    const wLine = 0.15;

    for (let k = -BLOCK_R; k <= BLOCK_R; k++) {
      const c = k * TILE;
      for (let s = -BLOCK_R; s < BLOCK_R; s++) {
        const a0 = s * TILE + ROAD_HALF + 3;
        const a1 = (s + 1) * TILE - ROAD_HALF - 3;
        // Mittelstrich (gestrichelt), horizontale Strasse (entlang x)
        for (let p = a0; p < a1; p += dash + gap) {
          const e = Math.min(p + dash, a1);
          mk(p, c - wLine, e, c + wLine);
        }
        // vertikale Strasse (entlang z)
        for (let p = a0; p < a1; p += dash + gap) {
          const e = Math.min(p + dash, a1);
          mk(c - wLine, p, c + wLine, e);
        }
        // Randlinien
        for (const off of [-ROAD_HALF + 0.75, ROAD_HALF - 0.75]) {
          mk(a0, c + off - 0.07, a1, c + off + 0.07);
          mk(c + off - 0.07, a0, c + off + 0.07, a1);
        }
      }
    }

    // Zebrastreifen + Haltelinien an jeder zweiten Kreuzung
    for (let kx = -BLOCK_R; kx <= BLOCK_R; kx++) {
      for (let kz = -BLOCK_R; kz <= BLOCK_R; kz++) {
        if ((kx + kz) % 2 !== 0) continue;
        const cx = kx * TILE;
        const cz = kz * TILE;
        const off = ROAD_HALF + 1.1;
        for (const s of [-1, 1]) {
          for (let i = 0; i < 7; i++) {
            const t = -ROAD_HALF + 1.0 + i * 2.15;
            mk(cx + t, cz + s * off - 1.5, cx + t + 1.05, cz + s * off + 1.5);
            mk(cx + s * off - 1.5, cz + t, cx + s * off + 1.5, cz + t + 1.05);
          }
          mk(cx - ROAD_HALF + 0.4, cz + s * (off + 2.0), cx - 0.4, cz + s * (off + 2.0) + 0.32);
          mk(cx + s * (off + 2.0), cz - ROAD_HALF + 0.4, cx + s * (off + 2.0) + 0.32, cz - 0.4);
        }
      }
    }

    const m = new THREE.Mesh(mergeGeometries(geos, false), this.materials.paint);
    m.receiveShadow = true;
    this.group.add(m);
  }

  /* -------------------------------------------------- Stadtmoebel */
  buildProps() {
    const r = this.rng;
    const S = this.propScale;
    const inst = (geoSet, transforms, cast = false, colors = null) => {
      if (!transforms.length) return;
      Object.entries(geoSet).forEach(([key, geo]) => {
        const mat = this.materials.props[key];
        if (!mat) return;
        const mesh = new THREE.InstancedMesh(geo, mat, transforms.length);
        mesh.castShadow = cast && this.shadows;
        mesh.receiveShadow = false;
        transforms.forEach((m, i) => mesh.setMatrixAt(i, m));
        if (colors && key === 'carBody') {
          transforms.forEach((_, i) => mesh.setColorAt(i, colors[i]));
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
        mesh.instanceMatrix.needsUpdate = true;
        mesh.frustumCulled = false;
        this.group.add(mesh);
      });
    };
    const M = (x, y, z, ry, s = 1) =>
      new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)),
        new THREE.Vector3(s, s, s)
      );

    /* ---- Laternen entlang aller Strassen ---- */
    const lampT = [];
    const spacing = 24; // dichter als vorher (war 34) -- wirkte zu leer
    for (let k = -BLOCK_R; k <= BLOCK_R; k++) {
      const c = k * TILE;
      for (let p = -GRID_MAX + 18; p <= GRID_MAX - 18; p += spacing) {
        if (City.roadDist(p) < ROAD_HALF + 3) continue;
        for (const s of [-1, 1]) {
          // horizontale Strasse: Laterne auf dem Gehweg, Arm zur Fahrbahn
          const lx = p;
          const lz = c + s * (ROAD_HALF + 1.6);
          lampT.push(M(lx, CURB_H, lz, s > 0 ? Math.PI / 2 : -Math.PI / 2));
          this.lamps.push(new THREE.Vector3(lx + 0, 6.7, lz + (s > 0 ? -1.16 : 1.16)));
          this.addCircle(lx, lz, 0.22, 7, false);
          // vertikale Strasse
          const vx = c + s * (ROAD_HALF + 1.6);
          const vz = p;
          lampT.push(M(vx, CURB_H, vz, s > 0 ? Math.PI : 0));
          this.lamps.push(new THREE.Vector3(vx + (s > 0 ? -1.16 : 1.16), 6.7, vz));
          this.addCircle(vx, vz, 0.22, 7, false);
        }
      }
    }
    inst(P.streetLamp().geo, lampT, false);

    /* ---- Ampeln an Kreuzungen ---- */
    const tlT = [];
    for (let kx = -BLOCK_R; kx <= BLOCK_R; kx++) {
      for (let kz = -BLOCK_R; kz <= BLOCK_R; kz++) {
        if ((kx + kz) % 2 !== 0) continue;
        const cx = kx * TILE;
        const cz = kz * TILE;
        for (const [sx, sz] of [[-1, -1], [1, 1]]) {
          const x = cx + sx * (ROAD_HALF + 1.5);
          const z = cz + sz * (ROAD_HALF + 1.5);
          tlT.push(M(x, CURB_H, z, Math.atan2(-sx, -sz)));
          this.addCircle(x, z, 0.22, 3.6, false);
        }
      }
    }
    inst(P.trafficLight().geo, tlT, false);

    /* ---- Baeume: Gehwegbaeume + Parkbaeume ---- */
    const treeSets = [P.tree(1).geo, P.tree(2).geo, P.tree(3).geo];
    const treeT = [[], [], []];
    for (let k = -BLOCK_R; k <= BLOCK_R; k++) {
      const c = k * TILE;
      for (let p = -GRID_MAX + 34; p <= GRID_MAX - 34; p += spacing) {
        if (City.roadDist(p) < ROAD_HALF + 6) continue;
        if (r() > 0.8 * S) continue; // war 0.55 -- deutlich mehr Strassenbaeume
        for (const s of [-1, 1]) {
          const x = p + 17;
          const z = c + s * (ROAD_HALF + 1.9);
          treeT[Math.floor(r() * 3)].push(M(x, CURB_H, z, r() * 6.28, 0.85 + r() * 0.4));
          this.addCircle(x, z, 0.24, 6, false);
          const vx = c + s * (ROAD_HALF + 1.9);
          const vz = p + 17;
          treeT[Math.floor(r() * 3)].push(M(vx, CURB_H, vz, r() * 6.28, 0.85 + r() * 0.4));
          this.addCircle(vx, vz, 0.24, 6, false);
        }
      }
    }
    for (const b of this.blocks) {
      if (!b.trees) continue;
      for (const [x, z] of b.trees) {
        treeT[Math.floor(r() * 3)].push(M(x, CURB_H, z, r() * 6.28, 0.9 + r() * 0.6));
        this.addCircle(x, z, 0.3, 6, false);
      }
    }
    treeT.forEach((t, i) => inst(treeSets[i], t, true));

    /* ---- Baenke, Muelleimer, Poller, Hydranten, Schilder ---- */
    const benchT = [];
    const binT = [];
    const bollT = [];
    const hydT = [];
    const signT = [[], [], []];
    const rackT = [];
    const planterT = [];
    const stopT = [];

    for (const b of this.blocks) {
      if (b.benches) {
        for (const [x, z, ry] of b.benches) {
          benchT.push(M(x, CURB_H, z, ry));
          // Collider muss der Drehung folgen (ry ist 0 oder 90°) -- sonst
          // steht die Box quer zur sichtbaren Bank, genau wie beim
          // Auto-Rotationsbug oben.
          const rotated = Math.abs(ry) > 0.01;
          const hx = rotated ? 0.3 : 0.95;
          const hz = rotated ? 0.95 : 0.3;
          this.addBox(x - hx, z - hz, x + hx, z + hz, CURB_H + 0.9, false);
        }
      }
      // entlang der Blockkanten
      const half = TILE / 2 - ROAD_HALF;
      const edges = [
        [b.cx - half + 2.6, b.cz, 0, 1],
        [b.cx + half - 2.6, b.cz, 0, 1],
        [b.cx, b.cz - half + 2.6, 1, 0],
        [b.cx, b.cz + half - 2.6, 1, 0],
      ];
      for (const [ex, ez, dx, dz] of edges) {
        const n = Math.round(8 * S); // war 5 -- mehr Strassenmoebel
        for (let i = 0; i < n; i++) {
          const t = THREE.MathUtils.lerp(-half + 8, half - 8, r());
          const x = ex + dx * t;
          const z = ez + dz * t;
          const roll = r();
          const ry = dx ? 0 : Math.PI / 2;
          if (roll < 0.2) {
            binT.push(M(x, CURB_H, z, r() * 6.28));
            this.addCircle(x, z, 0.3, CURB_H + 0.9, false);
          } else if (roll < 0.34) {
            benchT.push(M(x, CURB_H, z, ry));
            this.addBox(x - (dx ? 0.95 : 0.3), z - (dx ? 0.3 : 0.95), x + (dx ? 0.95 : 0.3), z + (dx ? 0.3 : 0.95), CURB_H + 0.9, false);
          } else if (roll < 0.46) {
            hydT.push(M(x, CURB_H, z, r() * 6.28));
            this.addCircle(x, z, 0.18, CURB_H + 0.8, false);
          } else if (roll < 0.62) {
            signT[Math.floor(r() * 3)].push(M(x, CURB_H, z, ry + Math.PI / 2));
            this.addCircle(x, z, 0.12, 2.6, false);
          } else if (roll < 0.72) {
            rackT.push(M(x, CURB_H, z, ry));
            this.addBox(x - 1.3, z - 0.4, x + 1.3, z + 0.4, CURB_H + 0.75, false);
          } else if (roll < 0.8) {
            planterT.push(M(x, CURB_H, z, r() * 6.28));
            this.addBox(x - 0.78, z - 0.78, x + 0.78, z + 0.78, CURB_H + 0.6, false);
          } else if (roll < 0.86) {
            for (let bq = 0; bq < 4; bq++) {
              const bx = x + dx * bq * 1.6;
              const bz = z + dz * bq * 1.6;
              bollT.push(M(bx, CURB_H, bz, 0));
              this.addCircle(bx, bz, 0.1, CURB_H + 0.9, false);
            }
          } else if (roll < 0.89) {
            stopT.push(M(x, CURB_H, z, ry));
            this.addBox(x - (dx ? 2.1 : 0.8), z - (dx ? 0.8 : 2.1), x + (dx ? 2.1 : 0.8), z + (dx ? 0.8 : 2.1), CURB_H + 2.5, false);
          }
        }
      }
    }

    inst(P.bench().geo, benchT, true);
    inst(P.trashBin().geo, binT, true);
    inst(P.bollard().geo, bollT, false);
    inst(P.hydrant().geo, hydT, false);
    inst(P.bikeRack().geo, rackT, false);
    inst(P.planter().geo, planterT, true);
    inst(P.busStop().geo, stopT, true);
    signT.forEach((t, i) => inst(P.signPost(i).geo, t, false));

    /* ---- Brunnen auf Plaetzen ---- */
    const fT = [];
    for (const b of this.blocks) {
      if (b.fountain) {
        fT.push(M(b.fountain[0], b.plaza.H, b.fountain[1], 0));
        const w = new THREE.Mesh(
          new THREE.CircleGeometry(3.0, 28).rotateX(-Math.PI / 2),
          this.materials.water
        );
        w.position.set(b.fountain[0], b.plaza.H + 0.42, b.fountain[1]);
        this.group.add(w);
      }
    }
    inst(P.fountain().geo, fT, true);

    /* ---- Geparkte Autos ---- */
    const carGeo = P.parkedCar().geo;
    const carT = [];
    const carC = [];
    const palette = ['#20242a', '#c8ccd2', '#7d8288', '#1f4f8f', '#8f2a24', '#2f6b4a', '#d8d2c4', '#3b3f46', '#a8541f'];
    for (let k = -BLOCK_R; k <= BLOCK_R; k++) {
      const c = k * TILE;
      for (let p = -GRID_MAX + 24; p <= GRID_MAX - 24; p += 6.2) {
        if (City.roadDist(p) < ROAD_HALF + 8) continue;
        for (const s of [-1, 1]) {
          if (r() > 0.6 * S) continue; // war 0.42 -- mehr geparkte Autos
          // horizontal
          // Modell ist intern laengs entlang Z gebaut (rotateY(PI/2) in
          // parkedCar()) -- fuer eine Reihe entlang X braucht es deshalb
          // eine 90°-Drehung, nicht 0/180° (das liesse es quer zur
          // Fahrbahn stehen, um 90° verdreht zum Collider darunter).
          const x = p;
          const z = c + s * (ROAD_HALF - 1.25);
          carT.push(M(x, 0, z, s > 0 ? -Math.PI / 2 : Math.PI / 2));
          carC.push(new THREE.Color(palette[Math.floor(r() * palette.length)]));
          this.addBox(x - 2.2, z - 0.95, x + 2.2, z + 0.95, 1.45, true);
          if (r() > 0.5) continue;
          // vertikal -- hier andersrum: Modell ist schon laengs Z gebaut,
          // fuer eine Reihe entlang Z braucht es also KEINE 90°-Drehung.
          const vx = c + s * (ROAD_HALF - 1.25);
          const vz = p;
          carT.push(M(vx, 0, vz, s > 0 ? Math.PI : 0));
          carC.push(new THREE.Color(palette[Math.floor(r() * palette.length)]));
          this.addBox(vx - 0.95, vz - 2.2, vx + 0.95, vz + 2.2, 1.45, true);
        }
      }
    }
    inst(carGeo, carT, true, carC);
    this.carCount = carT.length;
  }

  /* -------------------------------------------------- Laternenlicht (Pool) */
  buildLampLights() {
    for (const l of this.lamps) {
      const cx = Math.floor(l.x / 40);
      const cz = Math.floor(l.z / 40);
      const k = cx + ',' + cz;
      if (!this.lampGrid.has(k)) this.lampGrid.set(k, []);
      this.lampGrid.get(k).push(l);
    }
    /* Die Lichter bleiben IMMER sichtbar, geregelt wird nur ueber die
       Intensitaet. Grund: three.js zaehlt aktive Lichter beim Uebersetzen der
       Shader mit. Schaltet man eines an oder aus, werden saemtliche Shader
       neu gebaut — beim Fahren in der Daemmerung passiert das im Sekundentakt
       und genau das ruckelt. */
    const n = this.shadows ? 7 : 5;
    for (let i = 0; i < n; i++) {
      const pl = new THREE.PointLight(0xffc98a, 0, 30, 1.55);
      pl.visible = true;
      this.group.add(pl);
      this.lampLights.push(pl);
    }
  }

  buildBoundary() {
    // unsichtbare Wand am Stadtrand
    const E = GRID_MAX + ROAD_HALF + WALK + 6;
    this.addBox(-E - 40, -E - 40, E + 40, -E, 40, true);
    this.addBox(-E - 40, E, E + 40, E + 40, 40, true);
    this.addBox(-E - 40, -E, -E, E, 40, true);
    this.addBox(E, -E, E + 40, E, 40, true);

    // Sichtbare Begrenzung: niedrige Mauer
    const geos = [];
    const mk = (x0, z0, x1, z1) => {
      const g = uvBox(x1 - x0, 0.9, z1 - z0, (x0 + x1) / 2, CURB_H + 0.45, (z0 + z1) / 2);
      geos.push(g);
    };
    mk(-E, -E - 0.4, E, -E + 0.4);
    mk(-E, E - 0.4, E, E + 0.4);
    mk(-E - 0.4, -E, -E + 0.4, E);
    mk(E - 0.4, -E, E + 0.4, E);
    const m = new THREE.Mesh(mergeGeometries(geos, false), this.materials.concrete);
    m.castShadow = this.shadows;
    m.receiveShadow = true;
    this.group.add(m);
  }

  /* ==================================================================
     LAUFZEIT
     ================================================================== */

  /** nightAmount 0 = Tag, 1 = tiefe Nacht */
  setNight(nightAmount) {
    const n = THREE.MathUtils.clamp(nightAmount, 0, 1);
    this.night = n;
    this.materials.facades.forEach((m) => (m.emissiveIntensity = n * 1.15));
    this.materials.shops.forEach((m) => (m.emissiveIntensity = 0.05 + n * 0.8));
    this.materials.props.emWarm.emissiveIntensity = n * 3.2;
    this.materials.props.carLightR.emissiveIntensity = 0.1 + n * 0.5;
    this.lampOn = n > 0.25;
  }

  setWet(wet) {
    this.wet = wet;
    MAT.applyWetness(this.wetMats, wet);
  }

  /** Bewegt die wenigen echten Punktlichter zu den naechsten Laternen. */
  updateLights(pos) {
    if (!this.lampLights.length) return;
    if (!this.lampOn) {
      // nicht ausblenden, nur dunkel stellen - sonst Shader-Neubau
      this.lampLights.forEach((l) => (l.intensity = 0));
      return;
    }
    const near = [];
    const cx = Math.floor(pos.x / 40);
    const cz = Math.floor(pos.z / 40);
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      for (let iz = cz - 1; iz <= cz + 1; iz++) {
        const list = this.lampGrid.get(ix + ',' + iz);
        if (!list) continue;
        for (const l of list) {
          const d = (l.x - pos.x) ** 2 + (l.z - pos.z) ** 2;
          if (d < 42 * 42) near.push([d, l]);
        }
      }
    }
    near.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < this.lampLights.length; i++) {
      const L = this.lampLights[i];
      if (i < near.length) {
        L.position.copy(near[i][1]);
        L.intensity = 155 * (this.night ?? 1);
      } else {
        // ungenutzt: dunkel und beim Spieler geparkt, aber sichtbar bleiben
        L.position.set(pos.x, pos.y - 40, pos.z);
        L.intensity = 0;
      }
    }
  }

  setEnvironment(envMap) {
    this.group.traverse((o) => {
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => {
          if ('envMap' in m) m.envMap = envMap;
        });
      }
    });
  }

  spawnPoint() {
    // Startpunkt: auf der Strasse am Rand des Hauptplatzes
    return new THREE.Vector3(TILE * 0.5, 0, -ROAD_HALF * 0 + 0);
  }
}
