import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as MAT from '../render/materials.js';
import { buildKukirinG2 } from './models/kukirinG2.js';
import { buildKukirinG4 } from './models/kukirinG4.js';

/** Handgebaute Modelle. Arcade-Scooter nutzen den Bausatz darunter. */
const NAMED_BUILDERS = { kukirinG2: buildKukirinG2, kukirinG4: buildKukirinG4 };

/**
 * Baut einen E-Scooter aus Primitiven zusammen.
 * Blickrichtung ist +Z, Y ist oben. Raeder drehen um X.
 *
 * Rueckgabe:
 *   group      Wurzelobjekt (an den Spieler haengen)
 *   steer      dreht sich beim Lenken (um die Gabelachse)
 *   wheelF/R   drehen sich um X
 *   headlight  SpotLight (nur beim Spieler aktiv)
 *   materials  fuer Nässe-/Nacht-Anpassung
 */

function tireGeometry(r, w, fat) {
  const rim = r * (fat ? 0.55 : 0.62);
  const pts = [
    new THREE.Vector2(rim, -w / 2),
    new THREE.Vector2(r * 0.8, -w / 2),
    new THREE.Vector2(r * 0.96, -w / 2 * 0.86),
    new THREE.Vector2(r, -w / 2 * 0.42),
    new THREE.Vector2(r, w / 2 * 0.42),
    new THREE.Vector2(r * 0.96, w / 2 * 0.86),
    new THREE.Vector2(r * 0.8, w / 2),
    new THREE.Vector2(rim, w / 2),
  ];
  const g = new THREE.LatheGeometry(pts, 26);
  g.rotateZ(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

function treadGeometry(r, w) {
  const parts = [];
  const n = 20;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const b = new THREE.BoxGeometry(w * 0.9, 0.018, 0.045);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(0, Math.cos(a) * (r + 0.004), Math.sin(a) * (r + 0.004)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-a, 0, 0)),
      new THREE.Vector3(1, 1, 1)
    );
    b.applyMatrix4(m);
    parts.push(b);
  }
  return mergeGeometries(parts, false);
}

/**
 * Schutzblech als Bogen aus kleinen Segmenten.
 * a0/a1 in rad, 0 = direkt ueber der Achse, positiv = nach vorne (+Z).
 */
function fenderArc(r, w, a0, a1, thick = 0.014) {
  const parts = [];
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = a0 + ((a1 - a0) * (i + 0.5)) / n;
    const seg = new THREE.BoxGeometry(w, thick, ((a1 - a0) * (r + 0.03)) / n + 0.006);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(0, Math.cos(a) * (r + 0.032), Math.sin(a) * (r + 0.032)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-a, 0, 0)),
      new THREE.Vector3(1, 1, 1)
    );
    seg.applyMatrix4(m);
    parts.push(seg);
  }
  return mergeGeometries(parts, false);
}

function rimGeometry(r, w, fat) {
  const rim = r * (fat ? 0.55 : 0.62);
  const parts = [];
  const ring = new THREE.CylinderGeometry(rim, rim, w * 0.85, 22, 1, true);
  ring.rotateZ(Math.PI / 2);
  parts.push(ring);
  const inner = new THREE.CylinderGeometry(rim * 0.99, rim * 0.99, w * 0.2, 22);
  inner.rotateZ(Math.PI / 2);
  parts.push(inner);
  const hub = new THREE.CylinderGeometry(r * 0.3, r * 0.3, w * 1.02, 16);
  hub.rotateZ(Math.PI / 2);
  parts.push(hub);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const s = new THREE.BoxGeometry(w * 0.22, rim * 0.9, 0.016);
    s.translate(0, rim * 0.5, 0);
    s.rotateX(a);
    parts.push(s);
  }
  return mergeGeometries(parts, false);
}

function coilSpring(r, len, turns = 6) {
  const pts = [];
  const N = turns * 10;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    pts.push(new THREE.Vector3(Math.cos(t * turns * Math.PI * 2) * r, t * len, Math.sin(t * turns * Math.PI * 2) * r));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, N, r * 0.22, 5, false);
}

/** Abgerundetes Rechteck als Shape (fuer das Trittbrett). */
function roundedRect(w, h, r) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 + r, -h / 2);
  s.lineTo(w / 2 - r, -h / 2);
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
  s.lineTo(w / 2, h / 2 - r);
  s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
  s.lineTo(-w / 2 + r, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
  s.lineTo(-w / 2, -h / 2 + r);
  s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  return s;
}

export function buildScooter(def, paintColor, opts = {}) {
  // Semi- und Real-Scooter bringen ihr eigenes Modell mit
  if (def.builder && NAMED_BUILDERS[def.builder]) {
    const built = NAMED_BUILDERS[def.builder](paintColor, opts);
    return { ...built, def };
  }
  const st = def.style;
  const ps = def.stats;
  const R = ps.wheelR;
  const WB = ps.wheelbase;
  const deckH = ps.deckH;
  const accent = paintColor || st.accent;
  const shadows = opts.shadows !== false;

  const mats = {
    frame: MAT.paintedMetal(st.frame, { metalness: 0.42, roughness: 0.4, extra: { envMapIntensity: 0.75 } }),
    accent: MAT.paintedMetal(accent, { metalness: 0.3, roughness: 0.28, clearcoat: 1.0, extra: { envMapIntensity: 0.9 } }),
    alu: MAT.brushedAlu('#9aa2ab', 0.85),
    rim: MAT.darkMetal('#5d646c'),
    dark: MAT.darkMetal('#20242a'),
    rubber: MAT.rubber('#141619'),
    grip: new THREE.MeshStandardMaterial({ color: 0x121417, roughness: 0.99, metalness: 0 }),
    plastic: MAT.plastic('#1b1f24', 0.4),
    chrome: MAT.chrome(),
    lightW: MAT.emissiveMat('#fff6df', 0.0),
    lightR: MAT.emissiveMat('#ff2a1a', 0.6),
    led: MAT.emissiveMat(accent, 0.0),
    display: MAT.emissiveMat('#7fe8ff', 0.9),
  };

  const group = new THREE.Group();
  group.name = 'scooter';

  const add = (geo, mat, parent = group) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = shadows;
    m.receiveShadow = false;
    parent.add(m);
    return m;
  };
  const box = (w, h, d, x, y, z, mat, parent) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    return add(g, mat, parent);
  };
  const tube = (r, len, x, y, z, rx, rz, mat, parent) => {
    const g = new THREE.CylinderGeometry(r, r, len, 12);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)),
      new THREE.Vector3(1, 1, 1)
    );
    g.applyMatrix4(m);
    return add(g, mat, parent);
  };

  /* ================= Trittbrett ================= */
  const deckShape = roundedRect(st.deckW, st.deckLen, 0.035);
  const deckGeo = new THREE.ExtrudeGeometry(deckShape, {
    depth: 0.042,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
    steps: 1,
  });
  deckGeo.rotateX(-Math.PI / 2);
  deckGeo.translate(0, deckH - 0.042, -0.03);
  add(deckGeo, mats.frame);

  // Griptape
  const tapeGeo = new THREE.ExtrudeGeometry(roundedRect(st.deckW - 0.026, st.deckLen - 0.03, 0.025), {
    depth: 0.006, bevelEnabled: false, steps: 1,
  });
  tapeGeo.rotateX(-Math.PI / 2);
  tapeGeo.translate(0, deckH + 0.0035, -0.03);
  add(tapeGeo, mats.grip);

  // Akku unter dem Deck
  box(st.deckW * 0.82, 0.055, st.deckLen * 0.86, 0, deckH - 0.072, -0.03, mats.dark);
  // Seitenrails in Akzentfarbe
  for (const s of [-1, 1]) {
    box(0.012, 0.03, st.deckLen * 0.8, s * (st.deckW / 2 - 0.004), deckH - 0.03, -0.03, mats.accent);
  }
  if (st.ledStrip) {
    for (const s of [-1, 1]) {
      const l = box(0.008, 0.012, st.deckLen * 0.7, s * (st.deckW / 2 + 0.002), deckH - 0.055, -0.03, mats.led);
      l.castShadow = false;
    }
  }

  /* ================= Hinterrad + Motor ================= */
  const wheelR = new THREE.Group();
  wheelR.position.set(0, R, -WB / 2);
  group.add(wheelR);
  add(tireGeometry(R, st.wheelW, st.fatTire), mats.rubber, wheelR);
  if (st.fatTire) add(treadGeometry(R, st.wheelW), mats.rubber, wheelR);
  add(rimGeometry(R, st.wheelW, st.fatTire), mats.rim, wheelR);
  // Motorgehaeuse (dreht mit -> Nabenmotor)
  const motor = new THREE.CylinderGeometry(R * 0.44, R * 0.44, st.wheelW * 1.12, 18);
  motor.rotateZ(Math.PI / 2);
  add(motor, mats.dark, wheelR);
  const mcap = new THREE.CylinderGeometry(R * 0.45, R * 0.45, st.wheelW * 0.2, 18);
  mcap.rotateZ(Math.PI / 2);
  mcap.translate(st.wheelW * 0.58, 0, 0);
  add(mcap, mats.accent, wheelR);

  // Schwinge / Rahmenausleger zum Hinterrad
  for (const s of [-1, 1]) {
    tube(0.014, 0.26, s * (st.deckW / 2 - 0.02), deckH - 0.05, -WB / 2 + 0.12, Math.PI / 2.2, 0, mats.frame);
  }
  // Hinteres Schutzblech
  const rf = fenderArc(R, st.wheelW + 0.02, -1.15, 0.35);
  rf.translate(0, R, -WB / 2);
  add(rf, mats.plastic);

  // Ruecklicht
  const tail = box(0.06, 0.022, 0.012, 0, R + 0.05, -WB / 2 - 0.055, mats.lightR);
  tail.castShadow = false;

  // Staender
  tube(0.008, 0.16, -st.deckW / 2 - 0.01, deckH - 0.09, -0.12, 0.25, 0.5, mats.dark);

  /* ================= Lenkkopf ================= */
  // Lenkkopf neigt sich nach HINTEN (Oberkante Richtung Fahrer) — sonst
  // stehen die Griffe vor dem Vorderrad und der Fahrer kommt nicht ran.
  const rake = -0.14;
  const steer = new THREE.Group();
  steer.position.set(0, R, WB / 2);
  steer.rotation.x = rake;
  group.add(steer);

  const wheelF = new THREE.Group();
  steer.add(wheelF);
  add(tireGeometry(R, st.wheelW, st.fatTire), mats.rubber, wheelF);
  if (st.fatTire) add(treadGeometry(R, st.wheelW), mats.rubber, wheelF);
  add(rimGeometry(R, st.wheelW, st.fatTire), mats.rim, wheelF);
  if (st.dualMotor) {
    const m2 = new THREE.CylinderGeometry(R * 0.5, R * 0.5, st.wheelW * 1.1, 18);
    m2.rotateZ(Math.PI / 2);
    add(m2, mats.dark, wheelF);
  }
  if (st.discBrake) {
    const disc = new THREE.CylinderGeometry(R * 0.62, R * 0.62, 0.006, 20);
    disc.rotateZ(Math.PI / 2);
    disc.translate(-st.wheelW / 2 - 0.012, 0, 0);
    add(disc, mats.chrome, wheelF);
  }

  const forkLen = 0.3;
  for (const s of [-1, 1]) {
    const x = s * (st.wheelW / 2 + 0.028);
    if (st.suspension) {
      tube(0.017, forkLen * 0.62, x, forkLen * 0.31, 0, 0, 0, mats.alu, steer);
      tube(0.022, forkLen * 0.5, x, forkLen * 0.74, 0, 0, 0, mats.frame, steer);
      const sp = new THREE.Mesh(coilSpring(0.026, forkLen * 0.5), mats.chrome);
      sp.position.set(x, forkLen * 0.5, 0);
      sp.castShadow = shadows;
      steer.add(sp);
    } else {
      tube(0.019, forkLen, x, forkLen / 2, 0, 0, 0, mats.frame, steer);
    }
  }
  // Gabelbruecke
  box(st.wheelW + 0.09, 0.03, 0.055, 0, forkLen + 0.005, 0, mats.frame, steer);

  if (st.fenderFront) {
    add(fenderArc(R, st.wheelW + 0.02, -0.5, 0.95), mats.accent, steer);
  }

  /* ================= Lenkstange ================= */
  const stemH = st.stemH - R;
  tube(0.026, stemH * 0.55, 0, forkLen + stemH * 0.275, 0, 0, 0, mats.frame, steer);
  tube(0.021, stemH * 0.55, 0, forkLen + stemH * 0.62, 0, 0, 0, mats.alu, steer);
  // Klappmechanik
  box(0.06, 0.07, 0.05, 0, forkLen + 0.05, 0, mats.dark, steer);
  box(0.05, 0.035, 0.045, 0, forkLen + stemH * 0.5, 0, mats.accent, steer);

  const barY = forkLen + stemH * 0.9;
  const barGroup = new THREE.Group();
  barGroup.position.set(0, barY, 0);
  steer.add(barGroup);

  // Lenker
  const bar = new THREE.CylinderGeometry(0.014, 0.014, st.barW, 12);
  bar.rotateZ(Math.PI / 2);
  add(bar, mats.alu, barGroup);
  box(0.055, 0.04, 0.05, 0, -0.02, 0, mats.dark, barGroup);
  for (const s of [-1, 1]) {
    // Griff
    const grip = new THREE.CylinderGeometry(0.019, 0.019, 0.115, 12);
    grip.rotateZ(Math.PI / 2);
    grip.translate(s * (st.barW / 2 - 0.062), 0, 0);
    add(grip, mats.grip, barGroup);
    // Endkappe
    const cap = new THREE.SphereGeometry(0.019, 10, 8);
    cap.translate(s * (st.barW / 2 - 0.004), 0, 0);
    add(cap, mats.accent, barGroup);
    // Bremshebel
    const lev = new THREE.BoxGeometry(0.075, 0.008, 0.016);
    lev.translate(s * (st.barW / 2 - 0.15), -0.014, 0.045);
    lev.rotateY(s * -0.22);
    add(lev, mats.alu, barGroup);
  }
  // Display
  const disp = box(0.085, 0.05, 0.018, 0, 0.035, 0.012, mats.dark, barGroup);
  disp.rotation.x = -0.35;
  const scr = box(0.068, 0.034, 0.004, 0, 0.035, 0.023, mats.display, barGroup);
  scr.rotation.x = -0.35;
  scr.castShadow = false;
  // Klingel
  const bell = new THREE.SphereGeometry(0.022, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  bell.translate(-st.barW / 2 + 0.19, 0.022, 0);
  add(bell, mats.chrome, barGroup);
  // Gasgriff
  const thr = new THREE.BoxGeometry(0.04, 0.024, 0.03);
  thr.translate(st.barW / 2 - 0.14, 0.006, -0.03);
  add(thr, mats.accent, barGroup);

  /* ================= Scheinwerfer ================= */
  const hlY = forkLen + stemH * 0.72;
  const hl = new THREE.CylinderGeometry(0.036, 0.032, 0.05, 16);
  hl.rotateX(Math.PI / 2);
  hl.translate(0, hlY, 0.038);
  add(hl, mats.dark, steer);
  const lens = new THREE.CylinderGeometry(0.03, 0.03, 0.008, 16);
  lens.rotateX(Math.PI / 2);
  lens.translate(0, hlY, 0.062);
  const lensMesh = add(lens, mats.lightW, steer);
  lensMesh.castShadow = false;

  const headlight = new THREE.SpotLight(0xfff0d6, 0, 48, 0.62, 0.6, 1.25);
  headlight.position.set(0, hlY, 0.07);
  const hlTarget = new THREE.Object3D();
  hlTarget.position.set(0, hlY - 1.15, 10);
  steer.add(hlTarget);
  headlight.target = hlTarget;
  steer.add(headlight);

  /* ================= Nummernschild / Detail ================= */
  box(0.075, 0.045, 0.006, 0, R - 0.02, -WB / 2 - 0.075, mats.plastic);

  group.userData.materials = mats;

  return {
    group,
    steer,
    wheelF,
    wheelR,
    headlight,
    lensMesh,
    tailMesh: tail,
    materials: mats,
    barY: barY + R,      // Lenkerhoehe ueber Grund (nur fuer Anzeige)
    barLocalY: barY,     // Lenkerhoehe im Lenkkopf-Raum (fuer die Fahrer-IK)
    gripX: st.barW / 2 - 0.062,
    def,
  };
}

/**
 * Bereitet ein importiertes .glb-Modell auf:
 * Groesse normalisieren, auf den Boden setzen, nach vorne (+Z) drehen und
 * benannte Teile suchen. Findet sich kein Griff, wird er aus der Silhouette
 * geschaetzt, damit der Fahrer trotzdem sinnvoll draufsteht.
 */
export function prepareImported(root, targetLength = 1.05) {
  const bbox = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  bbox.getSize(size);
  const longest = Math.max(size.x, size.z);
  const scale = longest > 0.001 ? targetLength / longest : 1;
  root.scale.setScalar(scale);
  root.updateMatrixWorld(true);

  // Laengere Achse nach vorne drehen
  if (size.x > size.z * 1.25) root.rotation.y = Math.PI / 2;
  root.updateMatrixWorld(true);

  const b2 = new THREE.Box3().setFromObject(root);
  root.position.y -= b2.min.y;
  const c = new THREE.Vector3();
  b2.getCenter(c);
  root.position.x -= c.x;
  root.position.z -= c.z;
  root.updateMatrixWorld(true);

  const found = { wheelF: null, wheelR: null, steer: null, gripL: null, gripR: null };
  root.traverse((o) => {
    o.castShadow = true;
    const n = (o.name || '').toLowerCase();
    if (!found.wheelF && /(wheel|rad|tire|reifen)[_\- ]?(f|front|vorn|v)$/.test(n)) found.wheelF = o;
    if (!found.wheelR && /(wheel|rad|tire|reifen)[_\- ]?(r|rear|back|hinten|h)$/.test(n)) found.wheelR = o;
    if (!found.steer && /(steer|lenk|fork|gabel|handlebar)/.test(n)) found.steer = o;
    if (!found.gripL && /grip[_\- ]?(l|left|links)$/.test(n)) found.gripL = o;
    if (!found.gripR && /grip[_\- ]?(r|right|rechts)$/.test(n)) found.gripR = o;
  });

  // Griffe schaetzen: oberster Bereich des Modells, dort ist der Lenker
  const b3 = new THREE.Box3().setFromObject(root);
  const top = b3.max.y;
  const bar = new THREE.Box3();
  bar.makeEmpty();
  const v = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    const pos = o.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 400));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i);
      o.localToWorld(v);
      if (v.y > top - 0.16) bar.expandByPoint(v);
    }
  });
  let gl;
  let gr;
  if (bar.isEmpty()) {
    gl = new THREE.Vector3(-0.26, top - 0.05, 0.16);
    gr = new THREE.Vector3(0.26, top - 0.05, 0.16);
  } else {
    const halfW = THREE.MathUtils.clamp((bar.max.x - bar.min.x) / 2 - 0.045, 0.16, 0.36);
    const zc = (bar.max.z + bar.min.z) / 2;
    const yc = top - 0.035;
    gl = new THREE.Vector3(-halfW, yc, zc);
    gr = new THREE.Vector3(halfW, yc, zc);
  }
  if (found.gripL) gl = found.gripL.getWorldPosition(new THREE.Vector3());
  if (found.gripR) gr = found.gripR.getWorldPosition(new THREE.Vector3());

  // Bis hier sind die Griffe im Modellraum. Gibt es einen Lenkkopf,
  // rechnen wir sie in dessen lokalen Raum um — dann wandern die Haende
  // beim Lenken mit.
  if (found.steer) {
    found.steer.updateWorldMatrix(true, false);
    gl = found.steer.worldToLocal(gl.clone());
    gr = found.steer.worldToLocal(gr.clone());
  }

  // Trittbretthoehe: tiefste breite Flaeche ueber dem Boden
  const deckH = THREE.MathUtils.clamp(b3.min.y + 0.13, 0.09, 0.3);

  return { root, ...found, scale, gripL: gl, gripR: gr, deckH, top };
}
