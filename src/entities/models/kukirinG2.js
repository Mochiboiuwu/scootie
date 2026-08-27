import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as MAT from '../../render/materials.js';
import { deckChevronMaps, waffleMaps, rubberMaps, brushedMaps } from '../../world/textures.js';
import { makeBox } from '../hitboxes.js';

/**
 * Kukirin G2 (2025), nach Referenzfotos gebaut.
 *
 * Zwei Dinge machen den Unterschied zur Klotzoptik:
 * 1. Es gibt keinen scharfkantigen Quader mehr. Alles laeuft ueber `rbox()`
 *    — gerundetes Profil plus Fase auf den Stirnkanten. Erst dadurch
 *    bekommt Licht ueberhaupt eine Kante zum Fangen.
 * 2. Gummi, Alu und Griffe tragen Normalenkarten. Ohne die sieht jede
 *    Flaeche aus wie bedrucktes Papier.
 *
 * Fahrwerk, nach den Fotos:
 * - Vorne eine LANGE, flache Schwinge (rund 17 Grad) vom Achsstummel nach
 *   hinten zum Drehpunkt am Fuss des Chassisarms. Keine Teleskopgabel.
 * - Hinten eine durchgehende graue Schwingenplatte von unter dem Deck bis
 *   zur Achse, mit dem Blockmuster darauf.
 * - Je ein Federbein pro Seite, mittig auf dem Arm angelenkt.
 * - Die Fussstuetze (Wheelie-Bar) ist ein WAAGERECHTES Pad auf einem
 *   Pfosten hinter dem Deck, keine schraege Rampe.
 *
 * Markenschriftzug und Logo sind bewusst weggelassen — nur das
 * geometrische Blockmuster.
 */

const R = 0.127; // 10 Zoll / 2
/* Radstand 3 cm laenger: die vordere Schwinge ist gewachsen, und das Rad
   geht mit. Ohne das saesse der Drehpunkt wieder im Akkukasten. */
const WB = 0.96;
/* 3 cm hoeher: mit senkrechten Federn braucht die Schwinge Weg nach oben,
   und der lag vorher schlicht nicht drin. */
const DECK_H = 0.22;
const DECK_BOX = 0.1; // Bauhoehe (Akku drin)
/* Kurz genug, dass beide Schwingen frei vor bzw. hinter dem Deck haengen.
   Vorher lagen die Drehpunkte im Chassis — sie haetten gar nicht einfedern
   koennen. Jetzt bleiben vorne 20 und hinten 21 cm Luft. */
const DECK_L = 0.52;
const DECK_W = 0.21;   // hinten breit, vorne schmaler (siehe Draufsicht)
const DECK_Z = -0.01;
const BAR_W = 0.6;   // war zu breit
const BAR_H = 1.25;
const TIRE_W = 0.082;
const ORANGE = '#ff6600';

const ONE = new THREE.Vector3(1, 1, 1);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const nonIdx = (g) => (g.index ? g.toNonIndexed() : g);

/* ------------------------------------------------------- Kantenbehandlung */

function rrShape(w, h, r) {
  const x = w / 2;
  const y = h / 2;
  const rr = Math.max(0.0004, Math.min(r, x - 0.0002, y - 0.0002));
  const s = new THREE.Shape();
  s.moveTo(-x + rr, -y);
  s.lineTo(x - rr, -y);
  s.absarc(x - rr, -y + rr, rr, -Math.PI / 2, 0, false);
  s.lineTo(x, y - rr);
  s.absarc(x - rr, y - rr, rr, 0, Math.PI / 2, false);
  s.lineTo(-x + rr, y);
  s.absarc(-x + rr, y - rr, rr, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + rr);
  s.absarc(-x + rr, -y + rr, rr, Math.PI, Math.PI * 1.5, false);
  return s;
}

/** Quader mit gerundetem Profil und gefasten Stirnkanten. */
function rbox(w, h, d, r = 0.005) {
  const b = Math.min(r, d / 2 - 0.0003, 0.0045);
  const depth = Math.max(0.0004, d - 2 * b);
  const g = new THREE.ExtrudeGeometry(rrShape(w, h, r), {
    depth,
    bevelEnabled: b > 0.0004,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 2,
    curveSegments: 4,
  });
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  return g;
}

/** Sparsame Fassung fuer Kleinstteile — dieselbe Form, ein Bruchteil der Dreiecke. */
function rboxLite(w, h, d, r = 0.0015) {
  const b = Math.min(r, d / 2 - 0.0002);
  const depth = Math.max(0.0004, d - 2 * b);
  const g = new THREE.ExtrudeGeometry(rrShape(w, h, r), {
    depth,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 1,
    curveSegments: 1,
  });
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  return g;
}

/** Freie Platte aus Stuetzpunkten (XY), mit Fase extrudiert. */
function plate(pts, thick, bev = 0.003) {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  const b = Math.min(bev, thick / 2 - 0.0002);
  const depth = Math.max(0.0004, thick - 2 * b);
  const g = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: b > 0.0004,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 2,
  });
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  return g;
}

/* ------------------------------------------------------------------ Rad */

function tireGeo(r, w) {
  const rim = r * 0.6;
  const p = [
    [rim, -w * 0.4],
    [rim * 1.08, -w * 0.47],
    [r * 0.8, -w * 0.5],
    [r * 0.92, -w * 0.46],
    [r * 0.975, -w * 0.36],
    [r, -w * 0.22],
    [r, 0],
    [r, w * 0.22],
    [r * 0.975, w * 0.36],
    [r * 0.92, w * 0.46],
    [r * 0.8, w * 0.5],
    [rim * 1.08, w * 0.47],
    [rim, w * 0.4],
  ].map(([a, b]) => new THREE.Vector2(a, b));
  const g = new THREE.LatheGeometry(p, 56);
  g.rotateZ(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

/** Stollen: drei versetzte Reihen, flach genug fuer eine runde Silhouette. */
function treadGeo(r, w) {
  const parts = [];
  const n = 26;
  const blk = rboxLite(w * 0.24, 0.005, 0.036, 0.0015);
  const sh = rboxLite(w * 0.1, 0.0045, 0.026, 0.0012);
  const rows = [-0.2, 0, 0.2];
  for (let i = 0; i < n; i++) {
    rows.forEach((row, ri) => {
      const a = ((i + (ri === 1 ? 0.5 : 0)) / n) * Math.PI * 2;
      const g = blk.clone();
      g.applyMatrix4(
        new THREE.Matrix4().compose(
          V(row * w, Math.cos(a) * (r - 0.0018), Math.sin(a) * (r - 0.0018)),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(-a, 0, 0.07 * (ri - 1))),
          ONE
        )
      );
      parts.push(g);
    });
    for (const sx of [-1, 1]) {
      const a = ((i + 0.25) / n) * Math.PI * 2;
      const g = sh.clone();
      g.applyMatrix4(
        new THREE.Matrix4().compose(
          V(sx * w * 0.4, Math.cos(a) * (r * 0.955), Math.sin(a) * (r * 0.955)),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(-a, 0, sx * 0.5)),
          ONE
        )
      );
      parts.push(g);
    }
  }
  return mergeGeometries(parts.map(nonIdx), false);
}

/** Offene Alufelge mit drei breiten Speichen -- echte Fenster zwischen den
 * Speichen, kein blickdichter Zylinderdeckel davor (siehe Kommentar unten). */
function rimGeo(r, w) {
  const rr = r * 0.6;
  const parts = [];
  const barrel = new THREE.CylinderGeometry(rr, rr, w * 0.9, 44, 1, true);
  barrel.rotateZ(Math.PI / 2);
  parts.push(barrel);
  for (const sx of [-1, 1]) {
    /* Fruehere Version baute hier einen VOLLEN Zylinder als duenne
       "Face"-Scheibe -- THREE.CylinderGeometry hat aber standardmaessig
       geschlossene Stirnflaechen, das ergab also eine blickdichte
       Vollscheibe genau vor den Speichen (am Hinterrad durch den grossen
       Motor-Zylinder verdeckt, am Vorderrad ohne Motor gut sichtbar: sah
       aus wie ein zweiter Motor statt einer offenen Felge). Jetzt ein
       echter offener Ring (Aussenring mit Loch) statt einer Vollflaeche. */
    const ringShape = new THREE.Shape();
    ringShape.absarc(0, 0, rr * 0.985, 0, Math.PI * 2, false);
    const ringHole = new THREE.Path();
    ringHole.absarc(0, 0, rr * 0.8, 0, Math.PI * 2, true);
    ringShape.holes.push(ringHole);
    const face = new THREE.ExtrudeGeometry(ringShape, {
      depth: w * 0.06,
      bevelEnabled: false,
      curveSegments: 44,
    });
    face.translate(0, 0, -(w * 0.06) / 2);
    face.rotateY(Math.PI / 2);
    face.translate((sx * w * 0.9) / 2, 0, 0);
    face.computeVertexNormals();
    parts.push(face);
  }
  /* Speichen durchgehend ueber die GESAMTE Breite, nicht pro Seite einzeln
     (das waren vorher 3+3=6 halbe Speichen, eine je Seite -- am echten Rad
     ist jede der 3 Speichen EIN durchgehendes Stueck von einer Ringseite
     zur anderen). Deshalb ausserhalb der sx-Schleife, einmal pro Rad. */
  for (let i = 0; i < 3; i++) {
    const sp = rbox(w * 0.6, rr * 0.82, 0.032, 0.004);
    sp.translate(0, rr * 0.44, 0);
    sp.rotateX((i / 3) * Math.PI * 2);
    parts.push(sp);
  }
  const hub = new THREE.CylinderGeometry(r * 0.24, r * 0.24, w * 1.04, 24);
  hub.rotateZ(Math.PI / 2);
  parts.push(hub);
  return mergeGeometries(parts.map(nonIdx), false);
}

/** Gelochte Bremsscheibe, 160 mm: Reibring mit zwei Bohrungskraenzen. */
function discGeo(radius) {
  const rIn = radius * 0.56;
  const sh = new THREE.Shape();
  sh.absarc(0, 0, radius, 0, Math.PI * 2, false);
  const inner = new THREE.Path();
  inner.absarc(0, 0, rIn, 0, Math.PI * 2, true);
  sh.holes.push(inner);
  for (const [rr, n, hr, off] of [
    [radius * 0.87, 22, 0.0034, 0],
    [radius * 0.7, 16, 0.0042, 0.2],
  ]) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + off;
      const h = new THREE.Path();
      h.absarc(Math.cos(a) * rr, Math.sin(a) * rr, hr, 0, Math.PI * 2, true);
      sh.holes.push(h);
    }
  }
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.0038, bevelEnabled: false, curveSegments: 10 });
  g.translate(0, 0, -0.0019);
  g.rotateY(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

/** Speichenstern und Nabe der Scheibe, dunkler als der Reibring. */
function discCarrierGeo(radius) {
  const parts = [];
  const rIn = radius * 0.56;
  for (let i = 0; i < 5; i++) {
    const sp = rbox(0.0045, rIn + 0.006, 0.014, 0.002);
    sp.translate(0, rIn / 2, 0);
    sp.rotateX((i / 5) * Math.PI * 2);
    parts.push(sp);
  }
  const hub = new THREE.CylinderGeometry(radius * 0.2, radius * 0.2, 0.007, 20);
  hub.rotateZ(Math.PI / 2);
  parts.push(hub);
  return mergeGeometries(parts.map(nonIdx), false);
}

/* ------------------------------------------------------------ Kleinkram */

/** Sechskantschraube mit Bund. */
function boltGeo(r = 0.006, h = 0.005) {
  const head = new THREE.CylinderGeometry(r, r * 0.94, h, 6);
  const flange = new THREE.CylinderGeometry(r * 1.25, r * 1.25, h * 0.35, 12);
  flange.translate(0, -h * 0.5, 0);
  return mergeGeometries([nonIdx(head), nonIdx(flange)], false);
}

/** Schraubenfeder mit angelegten Endwindungen. */
function coilGeo(radius, len, turns, wire) {
  const pts = [];
  const N = Math.max(48, turns * 16);
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const ease = t < 0.12 ? t / 0.12 : t > 0.88 ? (1 - t) / 0.12 : 1;
    const a = (t * turns + 0.08 * (1 - ease)) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, t * len, Math.sin(a) * radius));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), N, wire, 8, false);
}

/** Kabel oder Bremsleitung entlang einer Punktfolge. */
function cableGeo(points, r = 0.0035) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), points.length * 8, r, 7, false);
}

/** Schutzblechschale: Bogen plus Wangen, grob facettiert wie das Original. */
function fenderShell(rOuter, width, a0, a1, gap, n = 13) {
  const parts = [];
  const step = (a1 - a0) / n;
  for (let i = 0; i < n; i++) {
    const a = a0 + step * (i + 0.5);
    const rad = rOuter + gap;
    const seg = rbox(width, 0.019, step * rad * 2.15, 0.004);
    seg.applyMatrix4(
      new THREE.Matrix4().compose(
        V(0, Math.cos(a) * rad, Math.sin(a) * rad),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(-a, 0, 0)),
        ONE
      )
    );
    parts.push(seg);
    for (const sx of [-1, 1]) {
      const cheek = rbox(0.013, 0.044, step * rad * 2.7, 0.004);
      cheek.applyMatrix4(
        new THREE.Matrix4().compose(
          V((sx * width) / 2, Math.cos(a) * rad - 0.011, Math.sin(a) * rad),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(-a, 0, 0)),
          ONE
        )
      );
      parts.push(cheek);
    }
  }
  return mergeGeometries(parts.map(nonIdx), false);
}

/* ------------------------------------------------------------------ Modell */

export function buildKukirinG2(paintColor, opts = {}) {
  const shadows = opts.shadows !== false;
  /* Am Original sitzt die vordere Bremsscheibe links, die hintere rechts
     (entgegengesetzte Seiten). opts.mirrorFrontBrake spiegelt die VORDERE
     auf die rechte Seite (zur hinteren) -- fuer Modelle, die beide Scheiben
     aus Kabelfuehrungsgruenden auf einer Seite haben sollen (siehe G4). */
  const FRONT_BRAKE_X = opts.mirrorFrontBrake ? -1 : 1;
  /* Die Lackierung faerbt Deck und Stem. Das Orange bleibt — es ist Dekor,
     keine Farbwahl. */
  const shell = paintColor || '#17181b';

  const deckTex = deckChevronMaps();
  deckTex.map.repeat.set(1, 4);
  deckTex.normal.repeat.set(1, 4);
  deckTex.rough.repeat.set(1, 4);
  const waffle = waffleMaps();
  const rub = rubberMaps();
  rub.normal.repeat.set(6, 6);
  rub.rough.repeat.set(6, 6);
  const brush = brushedMaps();

  const mats = {
    /* Das Anthrazit war deutlich zu hell und zu glaenzend — in der Sonne
       lief es auf Weiss aus. Weniger Metall, mehr Rauheit, weniger
       Umgebungsreflexion. */
    body: new THREE.MeshStandardMaterial({
      color: 0x3b3f45,
      metalness: 0.14,
      roughness: 0.7,
      envMapIntensity: 0.26,
    }),
    dark: MAT.paintedMetal(shell, {
      metalness: 0.4,
      roughness: 0.44,
      clearcoat: 0.35,
      extra: { envMapIntensity: 0.7 },
    }),
    accent: MAT.paintedMetal(ORANGE, {
      metalness: 0.05,
      roughness: 0.46,
      clearcoat: 0.32,
      extra: { envMapIntensity: 0.38 },
    }),
    alu: new THREE.MeshStandardMaterial({
      map: brush.map,
      normalMap: brush.normal,
      roughnessMap: brush.rough,
      normalScale: new THREE.Vector2(0.5, 0.5),
      // Die Buerstkarte ist selbst schon hell — ohne Abdunklung glueht sie
      color: 0x8f959d,
      metalness: 0.7,
      roughness: 0.52,
      envMapIntensity: 0.5,
    }),
    chrome: new THREE.MeshStandardMaterial({
      color: 0x9aa2ab,
      metalness: 0.92,
      roughness: 0.26,
      envMapIntensity: 1,
    }),
    rim: new THREE.MeshStandardMaterial({
      color: 0x232629,
      metalness: 0.5,
      roughness: 0.55,
      envMapIntensity: 0.45,
    }),
    black: MAT.plastic('#141619', 0.52),
    satin: new THREE.MeshStandardMaterial({
      color: 0x212429,
      metalness: 0.12,
      roughness: 0.66,
      envMapIntensity: 0.4,
    }),
    rubber: new THREE.MeshStandardMaterial({
      color: 0x121316,
      normalMap: rub.normal,
      roughnessMap: rub.rough,
      normalScale: new THREE.Vector2(0.7, 0.7),
      metalness: 0,
      roughness: 0.95,
      envMapIntensity: 0.35,
    }),
    deckMat: new THREE.MeshStandardMaterial({
      map: deckTex.map,
      normalMap: deckTex.normal,
      roughnessMap: deckTex.rough,
      normalScale: new THREE.Vector2(1.15, 1.15),
      color: 0xffffff,
      metalness: 0,
      roughness: 1,
      envMapIntensity: 0.3,
    }),
    grip: new THREE.MeshStandardMaterial({
      map: waffle.map,
      normalMap: waffle.normal,
      roughnessMap: waffle.rough,
      normalScale: new THREE.Vector2(1, 1),
      color: 0xffffff,
      metalness: 0,
      roughness: 1,
      envMapIntensity: 0.3,
    }),
    // Federstahl: am Original schwarz lackiert, nicht orange
    spring: new THREE.MeshStandardMaterial({
      color: 0x1d2024,
      metalness: 0.8,
      roughness: 0.42,
      envMapIntensity: 0.6,
    }),
    disc: new THREE.MeshStandardMaterial({
      color: 0x848b93,
      metalness: 0.75,
      roughness: 0.46,
      envMapIntensity: 0.55,
    }),
    lightW: MAT.emissiveMat('#fff4de', 0),
    lightR: MAT.emissiveMat('#ff2a1a', 0.45),
    blink: MAT.emissiveMat('#ff8a1a', 0),
    screen: new THREE.MeshPhysicalMaterial({
      color: 0x04060a,
      roughness: 0.05,
      metalness: 0.15,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.3,
    }),
  };

  const group = new THREE.Group();
  group.name = 'kukirin-g2';

  /* Sammler: alles wird pro Elternknoten und Material zusammengefasst.
     Sonst kostet die hoehere Detailstufe hunderte Draw Calls. */
  const buckets = new Map();
  const add = (geo, m, parent = group) => {
    let byMat = buckets.get(parent);
    if (!byMat) buckets.set(parent, (byMat = new Map()));
    let arr = byMat.get(m);
    if (!arr) byMat.set(m, (arr = []));
    arr.push(nonIdx(geo));
    return geo;
  };
  const solo = (geo, m, parent = group) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.castShadow = shadows;
    parent.add(mesh);
    return mesh;
  };
  const flush = () => {
    for (const [parent, byMat] of buckets) {
      for (const [m, arr] of byMat) {
        const g = arr.length === 1 ? arr[0] : mergeGeometries(arr, false);
        const mesh = new THREE.Mesh(g, m);
        mesh.castShadow = shadows;
        parent.add(mesh);
      }
    }
    buckets.clear();
  };

  const box = (w, h, d, x, y, z, m, parent, r = 0.005) => {
    const g = rbox(w, h, d, r);
    g.translate(x, y, z);
    return add(g, m, parent);
  };
  const put = (geo, pos, rot, m, parent) => {
    geo.applyMatrix4(new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromEuler(rot), ONE));
    return add(geo, m, parent);
  };
  const bolts = (list, m, parent, r = 0.0055) => {
    for (const [x, y, z, ax] of list) {
      const g = boltGeo(r, 0.0045);
      if (ax === 'x') g.rotateZ(Math.PI / 2);
      else if (ax === 'z') g.rotateX(Math.PI / 2);
      g.translate(x, y, z);
      add(g, m, parent);
    }
  };

  /** Federbein zwischen zwei Punkten: Auge, Chromrohr, Stellring, Feder. */
  const shockBetween = (from, to, coilR, parent = group) => {
    const g = new THREE.Group();
    const dir = from.clone().sub(to);
    const len = dir.length();
    g.position.copy(to);
    g.quaternion.setFromUnitVectors(V(0, 1, 0), dir.normalize());
    parent.add(g);

    const rod = new THREE.CylinderGeometry(coilR * 0.3, coilR * 0.3, len * 0.62, 14);
    rod.translate(0, len * 0.66, 0);
    add(rod, mats.chrome, g);
    const body = new THREE.CylinderGeometry(coilR * 0.46, coilR * 0.46, len * 0.34, 16);
    body.translate(0, len * 0.2, 0);
    add(body, mats.satin, g);
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.CylinderGeometry(coilR * 0.68, coilR * 0.68, 0.006, 18);
      ring.translate(0, len * 0.1 + i * 0.008, 0);
      add(ring, mats.chrome, g);
    }
    const sp = new THREE.Mesh(coilGeo(coilR, len * 0.66, Math.max(5, Math.round(len * 58)), coilR * 0.19), mats.spring);
    sp.position.y = len * 0.14;
    sp.castShadow = shadows;
    g.add(sp);
    for (const y of [coilR * 0.6, len - coilR * 0.6]) {
      const eye = new THREE.TorusGeometry(coilR * 0.42, coilR * 0.2, 8, 14);
      eye.rotateY(Math.PI / 2);
      eye.translate(0, y, 0);
      add(eye, mats.black, g);
    }
    return g;
  };

  /* =================================================== Trittbrett ========= */
  const deckFrontZ = DECK_Z + DECK_L / 2;
  const deckRearZ = DECK_Z - DECK_L / 2;

  const deckBody = plate(
    [
      [-DECK_W / 2, deckRearZ],
      [DECK_W / 2, deckRearZ],
      [DECK_W / 2 - 0.014, deckFrontZ],
      [-DECK_W / 2 + 0.014, deckFrontZ],
    ],
    DECK_BOX,
    0.005
  );
  deckBody.rotateX(Math.PI / 2);
  deckBody.translate(0, DECK_H - DECK_BOX / 2, 0);
  add(deckBody, mats.dark);

  const matPlate = plate(
    [
      [-DECK_W / 2 + 0.008, deckRearZ + 0.01],
      [DECK_W / 2 - 0.008, deckRearZ + 0.01],
      [DECK_W / 2 - 0.02, deckFrontZ - 0.01],
      [-DECK_W / 2 + 0.02, deckFrontZ - 0.01],
    ],
    0.009,
    0.002
  );
  matPlate.rotateX(Math.PI / 2);
  matPlate.translate(0, DECK_H - 0.0035, 0);
  add(matPlate, mats.deckMat);

  // Orangegrafik oben auf der Matte (Blockmuster, kein Schriftzug)
  for (const [w, d, x, z] of [
    [0.03, 0.03, -0.052, deckRearZ + 0.085],
    [0.03, 0.03, -0.052, deckRearZ + 0.125],
    [0.022, 0.022, -0.018, deckRearZ + 0.108],
    [0.022, 0.022, -0.018, deckRearZ + 0.142],
    [0.014, 0.014, 0.008, deckRearZ + 0.128],
  ]) {
    box(w, 0.0016, d, x, DECK_H + 0.0016, z, mats.accent, group, 0.0006);
  }

  for (const sx of [-1, 1]) {
    const x = sx * (DECK_W / 2 + 0.0012);
    box(0.0022, 0.01, DECK_L * 0.34, x, DECK_H - 0.036, DECK_Z + 0.12, mats.accent, group, 0.0008);
    box(0.004, 0.013, 0.05, x, DECK_H - 0.032, deckFrontZ - 0.05, mats.blink, group, 0.0015);
    box(0.004, 0.013, 0.045, x, DECK_H - 0.032, deckRearZ + 0.055, mats.blink, group, 0.0015);
    bolts(
      [
        [x - sx * 0.004, DECK_H - DECK_BOX + 0.012, deckRearZ + 0.06, 'x'],
        [x - sx * 0.004, DECK_H - DECK_BOX + 0.012, DECK_Z, 'x'],
        [x - sx * 0.004, DECK_H - DECK_BOX + 0.012, deckFrontZ - 0.06, 'x'],
      ],
      mats.black,
      group,
      0.005
    );
  }

  /* ============================== Heckrahmen, Wheelie-Bar, Ruecklicht ===== */
  /* Das Gestell war ein Hochsitz. Auf den Fotos liegt seine Oberkante nur
     gut 6 cm ueber dem Deck, und die Fussstuetze sitzt direkt dahinter —
     nicht ueber dem Reifen. */
  /* Das Gestell stand mit seiner Oberkante durch die Fussstuetze hindurch.
     Es endet jetzt darunter — die Stuetze liegt frei darueber. */
  const frameTopY = 0.226;
  for (const sx of [-1, 1]) {
    const fp = new THREE.Shape();
    /* Die Platte reicht jetzt bis unter das Deck hinunter — sie traegt den
       Schwingendrehpunkt, und der muss hinter dem Akkukasten liegen. */
    /* Vorn ein Turm, der das laengere Federbein traegt; hinten faellt die
       Platte ab, damit die Wheelie-Bar tiefer sitzen kann. */
    fp.moveTo(deckRearZ + 0.04, R + 0.03);
    fp.lineTo(deckRearZ - 0.06, R - 0.005);
    fp.lineTo(deckRearZ - 0.09, 0.186);
    fp.lineTo(deckRearZ - 0.055, 0.208);
    fp.lineTo(deckRearZ - 0.025, frameTopY);
    fp.lineTo(deckRearZ + 0.02, frameTopY);
    fp.lineTo(deckRearZ + 0.04, DECK_H - 0.03);
    fp.closePath();
    const cut = new THREE.Path();
    cut.moveTo(deckRearZ - 0.026, DECK_H - 0.026);
    cut.lineTo(deckRearZ - 0.042, frameTopY - 0.022);
    cut.lineTo(deckRearZ - 0.004, frameTopY - 0.022);
    cut.closePath();
    fp.holes.push(cut);
    const g = new THREE.ExtrudeGeometry(fp, {
      depth: 0.008,
      bevelEnabled: true,
      bevelThickness: 0.0025,
      bevelSize: 0.0025,
      bevelSegments: 2,
    });
    // In (z,y) gezeichnet: nur -PI/2 legt shapeX auf +Z, sonst spiegelt es
    g.rotateY(-Math.PI / 2);
    g.translate(sx * 0.055, 0, 0);
    g.computeVertexNormals();
    add(g, mats.body);
  }
  box(0.125, 0.014, 0.055, 0, frameTopY - 0.007, deckRearZ - 0.002, mats.body, group, 0.005);

  /* Wheelie-Bar: waagerechtes Pad auf einem Pfosten. Sie steigt nur leicht
     nach HINTEN an — nicht nach vorn, wie es vorher falsch herum war. */
  /* Wheelie-Bar: laenger und deutlich tiefer als vorher. Sie sitzt auf
     einem kurzen Pfosten hinter dem Deck, nicht auf einem Hochsitz. */
  /* Wheelie-Bar: 14 cm lang und nur noch gut 8 cm ueber dem Deck. Das
     Ruecklicht sitzt HINTEN an ihr, auf einem kurzen Ausleger — nicht
     obendrauf wie vorher. */
  const barZ = deckRearZ - 0.026;
  const barPadY = 0.25;
  const padTilt = 0.16;   // nochmal 2 Grad steiler
  const padLen = 0.141;   // reicht bis ueber die Deckkante
  /* Nur noch Pfosten und Pad — die Zwischenplatte und der Schraubenkranz,
     die ich vorher dazugebaut hatte, gibt es am Original nicht. */
  box(0.046, 0.05, 0.046, 0, barPadY - 0.03, barZ + 0.012, mats.black, group, 0.008);
  put(rbox(0.128, 0.013, padLen, 0.008), V(0, barPadY, barZ), new THREE.Euler(padTilt, 0, 0), mats.black);
  put(rbox(0.112, 0.008, padLen - 0.014, 0.005), V(0, barPadY + 0.01, barZ - 0.001), new THREE.Euler(padTilt, 0, 0), mats.grip);

  /* Ruecklicht und sein Ausleger sind vorerst raus. Die Reflektoren am
     Schutzblech bleiben — sie haengen am selben Material. */
  const tailLight = null;

  /* ================================= Hinterrad und Schwinge =============== */
  const wheelR = new THREE.Group();
  add(tireGeo(R, TIRE_W), mats.rubber, wheelR);
  add(treadGeo(R, TIRE_W), mats.rubber, wheelR);
  add(rimGeo(R, TIRE_W), mats.rim, wheelR);
  const motor = new THREE.CylinderGeometry(R * 0.54, R * 0.54, TIRE_W * 0.86, 32);
  motor.rotateZ(Math.PI / 2);
  add(motor, mats.satin, wheelR);
  for (const sx of [-1, 1]) {
    const cap = new THREE.CylinderGeometry(R * 0.5, R * 0.46, 0.006, 32);
    cap.rotateZ(Math.PI / 2);
    cap.translate((sx * TIRE_W * 0.86) / 2, 0, 0);
    add(cap, mats.satin, wheelR);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const g = boltGeo(0.0045, 0.004);
      g.rotateZ(Math.PI / 2);
      g.translate(sx * (TIRE_W * 0.43 + 0.003), Math.cos(a) * R * 0.34, Math.sin(a) * R * 0.34);
      add(g, mats.black, wheelR);
    }
  }
  const dR = discGeo(R * 0.63);
  dR.translate(-TIRE_W / 2 - 0.016, 0, 0);
  add(dR, mats.disc, wheelR);
  const dcR = discCarrierGeo(R * 0.63);
  dcR.translate(-TIRE_W / 2 - 0.016, 0, 0);
  add(dcR, mats.black, wheelR);

  /* Schwinge hinten — nach dem Foto, nicht als Balken:
     Sie faellt vom Drehpunkt zur Achse hin ab (rund 16 Grad), ihre
     Oberkante hat im ersten Drittel einen Absatz nach unten, und zur
     Achse verjuengt sie sich auf gut die halbe Hoehe. */
  const swRZ0 = deckRearZ - 0.025; // Drehpunkt, hinter der Deckkante
  const swRZ1 = -WB / 2; // Achse
  const swRX = TIRE_W / 2 + 0.026;
  const swRLen = swRZ0 - swRZ1;
  const swPivotY = 0.17; // Mitte vorn
  const swRY = R + 0.001; // Mitte an der Achse
  /** Mittellinie der Schwinge an einer beliebigen z-Stelle. */
  const swMid = (z) => swPivotY + ((z - swRZ0) / (swRZ1 - swRZ0)) * (swRY - swPivotY);

  /* Echter Drehpunkt fuer die Federung hinten, genau wie vorn: alles, was
     beim Einfedern mitschwingt, haengt an dieser Gruppe statt fest im
     Rahmen-Mesh verschmolzen zu sein. rel() schiebt absolute (z,y)-Punkte
     ins lokale Koordinatensystem der Pivot-Gruppe (Ursprung = Drehpunkt). */
  const rearSwingPivot = new THREE.Group();
  rearSwingPivot.position.set(0, swPivotY, swRZ0);
  group.add(rearSwingPivot);
  const rel = (z, y) => [z - swRZ0, y - swPivotY];
  wheelR.position.set(0, R - swPivotY, swRZ1 - swRZ0);
  rearSwingPivot.add(wheelR);

  for (const sx of [-1, 1]) {
    const x = sx * swRX;
    const arm = plate(
      [
        rel(swRZ0 + 0.012, 0.212), // Vorderkante oben, am Drehpunkt
        rel(swRZ0 - 0.055, 0.206),
        rel(swRZ0 - 0.066, 0.182), // Absatz nach unten
        rel(swRZ1 + 0.02, 0.158),
        rel(swRZ1 - 0.014, 0.14), // gerundetes Ende unter der Achskappe
        rel(swRZ1 - 0.014, 0.114),
        rel(swRZ1 + 0.02, 0.1),
        rel(swRZ0 - 0.07, 0.128),
        rel(swRZ0 + 0.012, 0.148), // Unterkante zurueck zum Drehpunkt
      ],
      0.017,
      0.004
    );
    arm.rotateY(-Math.PI / 2);
    arm.translate(x, 0, 0);
    add(arm, mats.body, rearSwingPivot);

    /* Versetztes Blockmuster, das der Neigung der Schwinge folgt und vorn
       auf der Deckflanke weiterlaeuft — am Original ist es eine Grafik. */
    for (const [d, h, t, dy] of [
      [0.042, 0.02, 0.16, 0.012],
      [0.03, 0.02, 0.3, -0.007],
      [0.03, 0.02, 0.43, 0.012],
      [0.019, 0.016, 0.55, -0.006],
      [0.012, 0.012, 0.65, 0.009],
    ]) {
      const z = swRZ1 + swRLen * t;
      box(0.0026, h, d, x + sx * 0.0092, swMid(z) + dy - swPivotY, z - swRZ0, mats.accent, rearSwingPivot, 0.0009);
    }
    const cap = new THREE.SphereGeometry(0.021, 20, 14);
    cap.scale(0.8, 1, 1);
    cap.translate(x + sx * 0.009, R - swPivotY, swRZ1 - swRZ0);
    add(cap, mats.black, rearSwingPivot);
    // Drehpunktbolzen vorn
    const pb = new THREE.SphereGeometry(0.018, 16, 12);
    pb.scale(0.8, 1, 1);
    pb.translate(x + sx * 0.009, 0, 0);
    add(pb, mats.black, rearSwingPivot);
  }
  box(2 * swRX - 0.01, 0.026, 0.03, 0, -0.006, -0.012, mats.body, rearSwingPivot, 0.005);

  /* Die Grafik laeuft auf der Deckflanke weiter — ein Band, kein zweites. */
  for (const sx of [-1, 1]) {
    const dx = sx * (DECK_W / 2 + 0.0014);
    for (const [d, h, z, y] of [
      [0.034, 0.018, deckRearZ + 0.048, DECK_H - 0.055],
      [0.024, 0.018, deckRearZ + 0.098, DECK_H - 0.038],
      [0.016, 0.014, deckRearZ + 0.136, DECK_H - 0.055],
    ]) {
      box(0.0026, h, d, dx, y, z, mats.accent, group, 0.0009);
    }
  }

  /* EIN Federbein, mittig zwischen den Schwingenholmen. Der Querlenker
     traegt das untere Auge — weiter hinten waere er im Reifen. */
  /* Die Achse lag zwar 1,3 cm vor dem Reifen — der Windungsradius von
     26 mm aber nicht. Also beides: 2 cm weiter nach vorn und die Feder
     etwas schlanker. */
  const shockZ = deckRearZ - 0.048;
  box(2 * swRX - 0.008, 0.024, 0.032, 0, swMid(shockZ) - swPivotY, shockZ - swRZ0, mats.body, rearSwingPivot, 0.006);
  /* SENKRECHT, nicht schraeg — am Original steht sie lotrecht. Damit sie
     trotz des flachen Gestells lang genug wird, sitzt das obere Auge an der
     Flanke der Rahmenplatte statt auf deren Oberkante. */
  /* Bisher endete die Feder gut 2,5 cm unter der Fussstuetze in der Luft.
     Jetzt reicht sie fast bis hinauf, und ein kleiner grauer Halter
     schliesst die letzten Millimeter zum Pad. */
  const shockTopY = 0.243;
  const rearShockTop = V(0, shockTopY, shockZ);
  const rearShockBotRest = V(0, swMid(shockZ) + 0.006, shockZ);
  const rearShock = shockBetween(rearShockTop, rearShockBotRest, 0.024);
  const rearShockLen0 = rearShockTop.distanceTo(rearShockBotRest);
  const rearShockBotLocal = V(0, rearShockBotRest.y - swPivotY, rearShockBotRest.z - swRZ0);
  box(0.036, 0.014, 0.03, 0, shockTopY + 0.013, shockZ, mats.body, group, 0.005);

  const calZ = swRZ1 + 0.055;
  box(0.026, 0.062, 0.038, -TIRE_W / 2 - 0.018, R + 0.072 - swPivotY, calZ - swRZ0, mats.satin, rearSwingPivot, 0.006);
  box(0.02, 0.016, 0.02, -TIRE_W / 2 - 0.024, R + 0.104 - swPivotY, calZ - swRZ0, mats.chrome, rearSwingPivot, 0.004);
  add(
    cableGeo(
      /* Sie hing vorher frei in der Luft ueber der Fussstuetze. Eine
         Bremsleitung liegt am Bauteil an — also an der Aussenflanke der
         Schwinge entlang nach vorn und unter das Deck. */
      [
        V(-0.062, R + 0.106, calZ),
        V(-0.076, R + 0.062, calZ + 0.03),
        V(-0.079, swMid(swRZ1 + 0.13) + 0.018, swRZ1 + 0.13),
        V(-0.077, swMid(swRZ0) + 0.014, swRZ0),
        V(-0.062, DECK_H - DECK_BOX + 0.018, deckRearZ + 0.05),
      ],
      0.0032
    ),
    mats.black
  );

  /* Hinteres Schutzblech, abnehmbar. Haengt jetzt an der Schwinge statt
     fest am Rahmen — sonst bleibt es beim Einfedern stur an der alten
     Radposition stehen, waehrend Rad und Schwinge darunter wegschwingen.
     Genau das liess die Federung hinten "tot" wirken: das grosse, gut
     sichtbare Schutzblech bewegte sich nie mit. */
  const fenderGroup = new THREE.Group();
  fenderGroup.name = 'fenderRear';
  rearSwingPivot.add(fenderGroup);
  const rf = fenderShell(R, TIRE_W + 0.07, -1.3, -0.14, 0.032, 13);
  rf.translate(0, R - swPivotY, swRZ1 - swRZ0);
  add(rf, mats.satin, fenderGroup);
  box(0.125, 0.052, 0.011, 0, R + 0.018 - swPivotY, swRZ1 - 0.172 - swRZ0, mats.satin, fenderGroup, 0.005);
  for (const sx of [-1, 1]) {
    box(0.005, 0.024, 0.052, sx * (TIRE_W / 2 + 0.04), R + 0.07 - swPivotY, swRZ1 - 0.136 - swRZ0, mats.lightR, fenderGroup, 0.002);
    box(0.011, 0.05, 0.016, sx * swRX, R + 0.045 - swPivotY, swRZ1 + 0.03 - swRZ0, mats.black, fenderGroup, 0.004);
  }

  /* =========================== Chassisarm Deck -> Lenkkopf ================ */
  const headZ = WB / 2;
  const headBaseY = DECK_H - 0.02;
  const headTopY = 0.39;
  /* Chassisarm: EIN Teil, mittig, ohne Zwischenraum. Er laeuft PARALLEL
     ueber dem schwarzen Lenktraeger — sie kreuzen sich nicht mehr, sondern
     liegen wie zwei Streben uebereinander. Unten setzt er an der Vorderkante
     des Decks an, die Trittflaeche bleibt frei.

     Der Winkel ist derselbe wie beim Traeger, rund 44 Grad zur Waagerechten
     — sonst waeren sie eben nicht parallel. */
  const armA = V(0, 0.266, deckFrontZ);
  const armB = V(0, 0.46, deckFrontZ + 0.163);
  const armLen = Math.hypot(armB.y - armA.y, armB.z - armA.z);
  const armAng = Math.atan2(armB.z - armA.z, armB.y - armA.y) + Math.PI;
  put(
    rbox(0.076, armLen + 0.024, 0.052, 0.008),
    V(0, (armA.y + armB.y) / 2, (armA.z + armB.z) / 2),
    new THREE.Euler(armAng, 0, 0),
    mats.body
  );
  // Fuss an der Deckvorderkante, senkrecht bis auf die Deckoberkante
  box(0.078, armA.y - DECK_H + 0.03, 0.058, 0, (armA.y + DECK_H) / 2 - 0.012, deckFrontZ - 0.006, mats.body, group, 0.008);
  bolts(
    [
      [0, DECK_H + 0.014, deckFrontZ + 0.022, 'z'],
      [0, armA.y - 0.014, deckFrontZ + 0.022, 'z'],
    ],
    mats.black,
    group,
    0.006
  );
  box(0.145, 0.08, 0.095, 0, headTopY, headZ - 0.028, mats.body, group, 0.008);

  /* ============================ Lenkkopf mit Schwinge vorne =============== */
  const rake = -0.1;
  const steer = new THREE.Group();
  steer.position.set(0, R, headZ);
  steer.rotation.x = rake;
  group.add(steer);

  const wheelF = new THREE.Group();
  add(tireGeo(R, TIRE_W), mats.rubber, wheelF);
  add(treadGeo(R, TIRE_W), mats.rubber, wheelF);
  add(rimGeo(R, TIRE_W), mats.rim, wheelF);
  const dF = discGeo(R * 0.63);
  dF.translate(FRONT_BRAKE_X * (TIRE_W / 2 + 0.016), 0, 0);
  add(dF, mats.disc, wheelF);
  const dcF = discCarrierGeo(R * 0.63);
  dcF.translate(FRONT_BRAKE_X * (TIRE_W / 2 + 0.016), 0, 0);
  add(dcF, mats.black, wheelF);

  /* Lange, flache Schwinge: Drehpunkt am Fuss des Chassisarms, rund 17 Grad
     zur Waagerechten. Der Arm laeuft vorne ueber die Achse hinaus. */
  /* Der Drehpunkt lag vorher bei z = 0,275 in der Welt — also mitten im
     Akkukasten. Jetzt haengt er 3,5 cm davor an einem eigenen Ausleger,
     mit Luft nach oben zum Einfedern. */
  /* Vorderbau nach dem Foto.

     Der schwarze Traeger ist EIN Teil, mittig und gerade — kein Paar
     Holme links und rechts. Oben haengt die Feder an ihm, unten gabelt er
     sich in zwei Laschen, zwischen denen die Schwinge angelenkt ist. Erst
     darunter kommt das Rad.

     Alles daran dreht sich mit dem Lenker. Der graue Chassisarm dahinter
     steht fest und haelt zu Reifen wie Schwinge Abstand. */
  /* Laenger und flacher: 245 statt 193 mm, 17 statt 21 Grad. Dadurch
     rueckt das Rad nach vorn und es entsteht der Spalt zwischen Reifen und
     Gabel, den man zum Einfedern braucht. */
  const pivotY = 0.053;
  const pivotZ = -0.198;
  const armX = TIRE_W / 2 + 0.03;

  /* Oben weiter nach vorn gesetzt. Vorher lief der Traeger auf halber
     Hoehe hinter den grauen Chassisarm und verschwand darin — von der
     Seite sah es aus, als steckte er im Chassis. */
  /* Der Traeger bleibt parallel zum Chassisarm — beide 50 Grad zur
     Waagerechten, in lokalen Koordinaten sind das 44,3. */
  const yokeTop = V(0, 0.053 + 0.195, -0.198 + 0.2);
  const yokeBot = V(0, pivotY + 0.028, pivotZ - 0.004);
  const yokeLen = Math.hypot(yokeTop.y - yokeBot.y, yokeTop.z - yokeBot.z);
  const yokeAng = Math.atan2(yokeBot.z - yokeTop.z, yokeBot.y - yokeTop.y) + Math.PI;
  const yokeMidY = (yokeTop.y + yokeBot.y) / 2;
  const yokeMidZ = (yokeTop.z + yokeBot.z) / 2;

  /* Die Achspunkte der Schwinge werden schon hier gebraucht, um Feder und
     Gehaeuse an der tatsaechlichen Federposition auszurichten. Weiter
     unten, wo die Schwinge selbst gebaut wird, sind es dieselben Werte.
     a0 ist laenger als vorher: die Schwinge reicht jetzt weiter nach vorn
     zum Rad, in der gleichen Richtung wie a1->a0 schon vorgab — dadurch
     rueckt der Reifen sichtbar nach vorn. */
  const a1 = V(0, pivotY, pivotZ);
  const a0Old = V(0, -0.018, 0.038);
  const swExtend = 0.95;
  const a0 = V(0, a1.y + (a0Old.y - a1.y) * swExtend, a1.z + (a0Old.z - a1.z) * swExtend);

  /* Echter Drehpunkt fuer die Federung: alles, was beim Einfedern mit der
     Schwinge mitschwingt (Schwingenholme, Rad, Bremssattel, unteres
     Federauge), haengt jetzt an dieser Gruppe statt fest im "steer"-Mesh
     verschmolzen zu sein. Sitzt exakt bei a1, damit lokale Koordinaten
     einfach "absolut minus a1" sind. */
  const frontSwingPivot = new THREE.Group();
  frontSwingPivot.position.set(a1.x, a1.y, a1.z);
  steer.add(frontSwingPivot);
  /* Das Rad sitzt an der Achse (a0) am vorderen Ende der Schwinge, nicht am
     Drehpunkt (a1). Vorher haengte es fest am alten, kuerzeren Achspunkt
     (praktisch am Drehpunkt) — als die Schwinge fuer mehr Federweg
     verlaengert wurde, lief der Holm am Rad vorbei und es sass sichtbar zu
     weit hinten auf der Schwinge statt an ihrer Spitze. */
  wheelF.position.set(a0.x - a1.x, a0.y - a1.y, a0.z - a1.z);
  frontSwingPivot.add(wheelF);

  /* Die Strebe muss gerade sein und unten direkt auf die Schwinge treffen
     (das "untere Gestell", an dem auch das Rad haengt) — dazwischen sitzt
     die Feder. Kein separates, schraeg abzweigendes Anbindungsstueck mehr:
     Federauge oben liegt exakt auf der Traeger-Geraden (yokeAng), Federauge
     unten exakt auf der Schwingen-Geraden (a1->a0) — beide an derselben Z,
     damit die Feder selbst senkrecht steht. */
  const springZ = -0.135;
  const springT = (springZ - yokeTop.z) / (yokeBot.z - yokeTop.z);
  const swSpringT = (springZ - a1.z) / (a0.z - a1.z);
  const springBotY = a1.y + (a0.y - a1.y) * swSpringT;

  /* Die Strebe reicht bewusst ein Stueck ueber das Federauge hinaus (statt
     genau davor aufzuhoeren) — sonst haengt die Feder sichtbar in der
     Luft, mit einer Naht zwischen Traeger und Feder. So klemmt sie sich
     ueber das obere Federauge, wie eine echte Aufnahme. */
  const strutEndT = springT + 0.11;
  const strutEndY = yokeTop.y + (yokeBot.y - yokeTop.y) * strutEndT;
  const strutEndZ = yokeTop.z + (yokeBot.z - yokeTop.z) * strutEndT;
  put(
    rbox(0.05, yokeLen * strutEndT + 0.012, 0.06, 0.008),
    V(0, (yokeTop.y + strutEndY) / 2, (yokeTop.z + strutEndZ) / 2),
    new THREE.Euler(yokeAng, 0, 0),
    mats.dark,
    steer
  );
  // Verstaerkungsrippe auf der Vorderseite
  put(
    rbox(0.024, yokeLen * 0.4, 0.013, 0.004),
    V(0, yokeTop.y - (yokeTop.y - yokeBot.y) * 0.26, yokeTop.z - (yokeTop.z - yokeBot.z) * 0.26 + 0.038),
    new THREE.Euler(yokeAng, 0, 0),
    mats.dark,
    steer
  );

  // Querstrebe unten, an der das Federbein wirklich haengt — folgt dem
  // Schwingenwinkel, sonst entsteht wieder der Absatz von vorhin. swA
  // selbst wird erst weiter unten bei der Schwinge deklariert, daher hier
  // dieselbe Formel direkt aus a0/a1.
  const springSwA = Math.atan2(a1.z - a0.z, a1.y - a0.y) + Math.PI;
  put(
    rbox(2 * armX - 0.02, 0.02, 0.03, 0.005),
    V(0, springBotY - a1.y, springZ - a1.z),
    new THREE.Euler(springSwA, 0, 0),
    mats.body,
    frontSwingPivot
  );
  const frontShockTop = V(0, strutEndY - 0.006, strutEndZ);
  const frontShockBotRest = V(0, springBotY + 0.006, springZ);
  const frontShock = shockBetween(frontShockTop, frontShockBotRest, 0.021, steer);
  const frontShockLen0 = frontShockTop.distanceTo(frontShockBotRest);
  const frontShockBotLocal = V(0, frontShockBotRest.y - a1.y, frontShockBotRest.z - a1.z);


  // Unten gabelt er sich: Querstueck plus zwei Laschen
  box(2 * armX + 0.024, 0.052, 0.06, 0, pivotY + 0.03, pivotZ + 0.002, mats.dark, steer, 0.009);
  for (const sx of [-1, 1]) {
    box(0.026, 0.062, 0.062, sx * armX, pivotY + 0.012, pivotZ, mats.dark, steer, 0.008);
    bolts([[sx * (armX + 0.015), pivotY, pivotZ, 'x']], mats.chrome, steer, 0.007);
  }

  /* Die Schwinge sitzt zwischen den Laschen und laeuft flach nach vorn,
     ueber die Achse hinaus. a0/a1 wurden weiter oben schon fuer die Feder
     gebraucht und sind hier dieselben. */
  const swL = Math.hypot(a1.y - a0.y, a1.z - a0.z);
  const swA = Math.atan2(a1.z - a0.z, a1.y - a0.y) + Math.PI;

  for (const sx of [-1, 1]) {
    const x = sx * armX;
    put(
      rbox(0.019, swL, 0.058, 0.006),
      V(x, (a0.y + a1.y) / 2 - a1.y, (a0.z + a1.z) / 2 - a1.z),
      new THREE.Euler(swA, 0, 0),
      mats.body,
      frontSwingPivot
    );

    for (let i = 0; i < 4; i++) {
      const u = 0.3 + i * 0.15;
      const by = a0.y + (a1.y - a0.y) * u;
      const bz = a0.z + (a1.z - a0.z) * u;
      const b = rbox(0.004, 0.024 - i * 0.004, 0.038 - i * 0.006, 0.0012);
      b.applyMatrix4(
        new THREE.Matrix4().compose(
          V(x + sx * 0.0135, by + 0.005 - a1.y, bz - a1.z),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(swA + Math.PI / 2, 0, 0)),
          ONE
        )
      );
      add(b, mats.accent, frontSwingPivot);
    }

    const cap = new THREE.SphereGeometry(0.019, 18, 12);
    cap.scale(0.8, 1, 1);
    cap.translate(x + sx * 0.008, a0.y - a1.y, a0.z - a1.z);
    add(cap, mats.black, frontSwingPivot);
  }

  /* Kein eigener Verbindungssteg mehr: die Schwinge liegt an dieser Stelle
     bereits deutlich hoeher als angenommen (Messung: Oberkante ~140 statt
     der gerechneten 76) — der Steg steckte im vorhandenen Material und
     erzeugte durch den Versatz zur Schwingenkontur einen haesslichen
     Absatz. Die Querstrebe unten reicht als Anschluss. */
  /* Federbein, Aufnahmelasche und untere Querstrebe wurden bereits weiter
     oben gebaut (springTopY/springBotY), bevor swA hier bekannt war. */

  box(0.026, 0.058, 0.036, FRONT_BRAKE_X * (TIRE_W / 2 + 0.02), a0.y - a1.y + 0.066, a0.z - a1.z - 0.05, mats.satin, frontSwingPivot, 0.006);
  box(0.02, 0.015, 0.02, FRONT_BRAKE_X * (TIRE_W / 2 + 0.026), a0.y - a1.y + 0.096, a0.z - a1.z - 0.05, mats.chrome, frontSwingPivot, 0.004);
  add(
    cableGeo([V(FRONT_BRAKE_X * 0.05, 0.1, -0.05), V(FRONT_BRAKE_X * 0.045, 0.17, -0.05), V(FRONT_BRAKE_X * 0.03, 0.3, -0.03), V(FRONT_BRAKE_X * 0.022, 0.42, -0.02)], 0.0032),
    mats.black,
    steer
  );

  // Vorderes Schutzblech: bewusst weggelassen.

  /* ================================= Klappblock und Stem ================== */
  const stemTop = (BAR_H - R) / Math.cos(rake);
  const stemBase = 0.31;

  const fold = new THREE.CylinderGeometry(0.043, 0.048, 0.095, 6);
  fold.translate(0, stemBase - 0.02, 0);
  add(fold, mats.body, steer);
  const foldCap = new THREE.CylinderGeometry(0.026, 0.026, 0.11, 16);
  foldCap.translate(0, stemBase - 0.02, 0);
  add(foldCap, mats.dark, steer);
  put(rbox(0.014, 0.075, 0.03, 0.005), V(0.05, stemBase + 0.005, -0.012), new THREE.Euler(0, 0, -0.25), mats.alu, steer);
  bolts([[0, stemBase - 0.02, 0.058, 'z']], mats.chrome, steer, 0.009);

  /* Das eigentliche Teleskop-Rohr (stemGeo/stemUp/Zierleiste/Kabel) sitzt in
     einer eigenen Gruppe, deren Ursprung auf stemBase (den Klappblock unten)
     gelegt ist -- alle Y-Werte hier sind also relativ zu stemBase, nicht
     absolut. Grund: G4 will spaeter nur den LENKER tiefer setzen, nicht den
     ganzen Kopf -- ohne eigene Gruppe wuerde das Rohr weiter bis zur alten
     (jetzt zu hohen) Lenkerposition hochragen und sichtbar durchs Cockpit
     stechen. Mit eigener Gruppe kann G4 sie von unten (Ursprung bleibt fest)
     auf die neue Laenge zusammenstauchen -- siehe stemGroup im Rueckgabewert. */
  const stemGroup = new THREE.Group();
  stemGroup.position.set(0, stemBase, 0);
  steer.add(stemGroup);

  const stemLen = stemTop - stemBase - 0.05;
  const stemShape = new THREE.Shape();
  stemShape.moveTo(-0.028, -0.026);
  stemShape.lineTo(0.028, -0.026);
  stemShape.lineTo(0.036, 0.006);
  stemShape.lineTo(0.02, 0.038);
  stemShape.lineTo(-0.02, 0.038);
  stemShape.lineTo(-0.036, 0.006);
  stemShape.closePath();
  const stemGeo = new THREE.ExtrudeGeometry(stemShape, {
    depth: stemLen,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
    steps: 1,
  });
  stemGeo.rotateX(-Math.PI / 2);
  stemGeo.translate(0, 0.03, 0);
  stemGeo.computeVertexNormals();
  add(stemGeo, mats.dark, stemGroup);
  const stemUp = rbox(0.052, 0.078, 0.062, 0.01);
  stemUp.translate(0, stemLen + 0.01, 0);
  add(stemUp, mats.dark, stemGroup);
  box(0.014, stemLen * 0.62, 0.004, 0, 0.06 + stemLen * 0.32, 0.038, mats.accent, stemGroup, 0.0015);
  add(
    cableGeo(
      [
        V(-0.03, 0.02, -0.03),
        V(-0.036, stemLen * 0.4, -0.028),
        V(-0.03, stemLen * 0.8, -0.022),
        V(-0.014, stemTop - stemBase - 0.04, -0.014),
      ],
      0.0055
    ),
    mats.black,
    stemGroup
  );

  /* Klemmschelle mit Spannhebel kurz unterm Lenker (nach Referenzfotos):
     ein zweiter, eigener Schnellspanner oben am Rohr, getrennt vom
     Klappblock unten an der Basis -- fixiert den Lenkerkopf am Rohr statt
     das ganze Rohr zum Verstauen umzulegen. Sitzt in stemGroup, bewegt sich
     also mit der Rohrlaenge mit (siehe G4-Kompression weiter oben). */
  const clampY = stemLen * 0.86;
  const clampBody = new THREE.CylinderGeometry(0.044, 0.046, 0.052, 20);
  clampBody.translate(0, clampY, 0);
  add(clampBody, mats.dark, stemGroup);
  const clampRing = new THREE.CylinderGeometry(0.048, 0.048, 0.01, 20);
  clampRing.translate(0, clampY + 0.023, 0);
  add(clampRing, mats.alu, stemGroup);
  // Spannhebel: klappt seitlich-hinten ab, wie ein Schnellspanner am
  // Sattelrohr -- Griffplatte am Ende, schmaler Steg zum Drehpunkt.
  put(
    rbox(0.02, 0.09, 0.024, 0.006),
    V(0.05, clampY, -0.028),
    new THREE.Euler(0, 0, -0.55),
    mats.chrome,
    stemGroup
  );
  put(rbox(0.034, 0.05, 0.016, 0.005), V(0.078, clampY - 0.05, -0.05), new THREE.Euler(0, 0, -0.55), mats.satin, stemGroup);
  bolts([[0.02, clampY, -0.012, 'z']], mats.chrome, stemGroup, 0.008);

  /* ==================================== Cockpit ========================== */
  const barY = stemTop;
  const bar = new THREE.Group();
  bar.position.set(0, barY, 0);
  steer.add(bar);

  box(0.105, 0.05, 0.072, 0, -0.024, 0, mats.dark, bar, 0.008);
  const barGeo = new THREE.CylinderGeometry(0.0135, 0.0135, BAR_W, 22);
  barGeo.rotateZ(Math.PI / 2);
  add(barGeo, mats.alu, bar);
  for (const sx of [-1, 1]) {
    bolts([[sx * 0.036, 0.012, 0.026, 'z']], mats.chrome, bar, 0.005);
    const grip = new THREE.CylinderGeometry(0.0195, 0.017, 0.125, 20);
    grip.rotateZ(Math.PI / 2);
    grip.translate(sx * (BAR_W / 2 - 0.068), 0, 0);
    add(grip, mats.grip, bar);
    const flare = new THREE.CylinderGeometry(0.023, 0.019, 0.026, 20);
    flare.rotateZ(Math.PI / 2);
    flare.translate(sx * (BAR_W / 2 - 0.016), 0, 0);
    add(flare, mats.grip, bar);
    const endCap = new THREE.CylinderGeometry(0.017, 0.014, 0.008, 18);
    endCap.rotateZ(Math.PI / 2);
    endCap.translate(sx * (BAR_W / 2 - 0.001), 0, 0);
    add(endCap, mats.alu, bar);
    put(
      rbox(0.092, 0.008, 0.017, 0.003),
      V(sx * (BAR_W / 2 - 0.168), -0.015, 0.044),
      new THREE.Euler(0, sx * -0.2, sx * 0.06),
      mats.alu,
      bar
    );
    box(0.03, 0.032, 0.032, sx * (BAR_W / 2 - 0.14), -0.006, 0.013, mats.satin, bar, 0.006);
    add(
      cableGeo([V(sx * (BAR_W / 2 - 0.14), 0.014, 0.01), V(sx * 0.07, 0.03, -0.02), V(sx * 0.02, 0.005, -0.03)], 0.0028),
      mats.black,
      bar
    );
  }
  box(0.048, 0.028, 0.038, -BAR_W / 2 + 0.168, 0.013, -0.026, mats.satin, bar, 0.006);
  box(0.013, 0.007, 0.013, -BAR_W / 2 + 0.158, 0.028, -0.026, mats.accent, bar, 0.002);
  box(0.008, 0.006, 0.008, -BAR_W / 2 + 0.178, 0.028, -0.026, mats.blink, bar, 0.002);
  put(rbox(0.036, 0.021, 0.028, 0.005), V(BAR_W / 2 - 0.162, 0.004, -0.032), new THREE.Euler(0.25, 0, 0), mats.satin, bar);

  /* Display: rahmenloses Glas in flachem Sechseckgehaeuse */
  const disp = new THREE.Group();
  disp.position.set(0, 0.05, -0.008);
  /* Vorher zeigte das Glas nach vorne-oben, also vom Fahrer WEG. Die halbe
     Drehung um Y dreht die Front zum Fahrer, der Nickwinkel legt sie an. */
  disp.rotation.set(0.72, Math.PI, 0);
  bar.add(disp);
  const housShape = new THREE.Shape();
  housShape.moveTo(-0.088, -0.036);
  housShape.lineTo(0.088, -0.036);
  housShape.lineTo(0.101, 0.006);
  housShape.lineTo(0.064, 0.042);
  housShape.lineTo(-0.064, 0.042);
  housShape.lineTo(-0.101, 0.006);
  housShape.closePath();
  const hous = new THREE.ExtrudeGeometry(housShape, {
    depth: 0.022,
    bevelEnabled: true,
    bevelThickness: 0.0035,
    bevelSize: 0.0035,
    bevelSegments: 3,
    steps: 1,
  });
  hous.translate(0, 0, -0.024);
  hous.computeVertexNormals();
  add(hous, mats.satin, disp);

  /* ==================================== Scheinwerfer ===================== */
  const hlY = stemBase + 0.15;
  box(0.082, 0.056, 0.032, 0, hlY, 0.048, mats.satin, steer, 0.008);

  // Staender entfernt — sah nur komisch aus.

  flush();

  /* Leuchtende Teile bleiben eigene Meshes — sie werden zur Laufzeit
     geschaltet und duerfen nicht mit eingeschmolzen werden. */
  const displayMesh = solo(rbox(0.166, 0.064, 0.004, 0.004), mats.screen, disp);
  displayMesh.position.set(0, 0.002, 0.003);
  displayMesh.castShadow = false;
  displayMesh.name = 'display';

  const lensMesh = solo(rbox(0.066, 0.038, 0.008, 0.004), mats.lightW, steer);
  lensMesh.position.set(0, hlY, 0.066);
  lensMesh.castShadow = false;

  const headlight = new THREE.SpotLight(0xfff0d6, 0, 48, 0.62, 0.6, 1.25);
  headlight.position.set(0, hlY, 0.08);
  const hlTarget = new THREE.Object3D();
  hlTarget.position.set(0, hlY - 1.15, 10);
  steer.add(hlTarget);
  headlight.target = hlTarget;
  steer.add(headlight);

  /* ==================================== Trefferzonen ===================== */
  const hitboxes = [
    makeBox('wheelRear', 'wheelR', [TIRE_W, 2 * R, 2 * R], [0, 0, 0], { kind: 'wheel' }),
    makeBox('wheelFront', 'wheelF', [TIRE_W, 2 * R, 2 * R], [0, 0, 0], { kind: 'wheel' }),

    makeBox('deck', 'root', [DECK_W, DECK_BOX, DECK_L], [0, DECK_H - DECK_BOX / 2, DECK_Z]),
    makeBox('rearFrame', 'root', [0.13, frameTopY - R, 0.145], [0, (R + frameTopY) / 2, deckRearZ - 0.03]),
    makeBox('wheelieBar', 'root', [0.132, 0.034, padLen], [0, barPadY, barZ]),
    makeBox('chassisArm', 'root', [0.14, 0.11, 0.33], [0, (headBaseY + headTopY) / 2, (deckFrontZ + headZ) / 2]),
    makeBox('swingarmRear', 'root', [2 * swRX + 0.02, 0.115, swRLen + 0.03], [0, (swPivotY + swRY) / 2, (swRZ0 + swRZ1) / 2]),

    makeBox('fenderRear', 'root', [TIRE_W + 0.09, 0.18, 0.25], [0, R + 0.08, -WB / 2 - 0.062], {
      removable: true,
      mesh: 'fenderRear',
    }),

    makeBox('fork', 'steer', [0.2, 0.32, 0.26], [0, 0.15, -0.08]),
    makeBox('stem', 'steer', [0.075, stemLen, 0.09], [0, stemBase + 0.05 + stemLen / 2, 0]),
    makeBox('handlebar', 'steer', [BAR_W, 0.075, 0.12], [0, barY, 0]),
  ];

  return {
    group,
    steer,
    barGroup: bar,
    stemGroup,
    stemBaseY: stemBase,
    wheelF,
    wheelR,
    headlight,
    lensMesh,
    tailMesh: tailLight,
    displayMesh,
    materials: mats,
    barY: barY + R,
    barLocalY: barY,
    gripX: BAR_W / 2 - 0.068,
    hitboxes,
    parts: { fenderRear: fenderGroup },
    wheelbase: WB,
    suspension: {
      front: {
        pivot: frontSwingPivot,
        shock: frontShock,
        shockTop: frontShockTop,
        shockBotLocal: frontShockBotLocal,
        shockLen0: frontShockLen0,
        leverArm: swL,
      },
      rear: {
        pivot: rearSwingPivot,
        shock: rearShock,
        shockTop: rearShockTop,
        shockBotLocal: rearShockBotLocal,
        shockLen0: rearShockLen0,
        leverArm: swRLen,
      },
    },
  };
}
