import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Bausteine fuer Stadtmoebel.
 * Jede Funktion liefert { matKey: BufferGeometry } — pro Material eine
 * zusammengefasste Geometrie, damit die Stadt mit wenigen InstancedMeshes
 * auskommt (gut fuer die Framerate).
 */

function place(geo, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(m);
  return geo;
}

function bundle(parts) {
  const byKey = new Map();
  for (const [key, geo] of parts) {
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(geo);
  }
  const out = {};
  byKey.forEach((list, key) => {
    if (list.length === 1) {
      out[key] = list[0];
      return;
    }
    // Extrude-Geometrien haben keinen Index, Box/Cylinder schon.
    // Gemischt laesst sich das nicht zusammenfassen -> alles indexfrei machen.
    const anyIndexed = list.some((g) => g.index);
    const allIndexed = list.every((g) => g.index);
    const use = anyIndexed && !allIndexed ? list.map((g) => (g.index ? g.toNonIndexed() : g)) : list;
    out[key] = mergeGeometries(use, false);
  });
  return out;
}

/* ------------------------------------------------------------ Strassenlaterne */
export function streetLamp() {
  const parts = [];
  parts.push(['metalPole', place(new THREE.CylinderGeometry(0.17, 0.21, 0.34, 10), 0, 0.17, 0)]);
  parts.push(['metalPole', place(new THREE.CylinderGeometry(0.075, 0.095, 6.4, 10), 0, 3.3, 0)]);
  // leicht gebogener Ausleger
  const arm = [];
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const seg = new THREE.CylinderGeometry(0.062, 0.062, 0.36, 8);
    arm.push(place(seg, t * 1.05, 6.5 + Math.sin(t * 1.2) * 0.34, 0, 0, 0, Math.PI / 2 - t * 0.55));
  }
  parts.push(['metalPole', mergeGeometries(arm, false)]);
  const head = new THREE.BoxGeometry(0.72, 0.16, 0.34);
  parts.push(['metalDark', place(head, 1.16, 6.86, 0)]);
  const lens = new THREE.BoxGeometry(0.6, 0.07, 0.26);
  parts.push(['emWarm', place(lens, 1.16, 6.76, 0)]);
  return { geo: bundle(parts), lamp: new THREE.Vector3(1.16, 6.76, 0) };
}

/* ------------------------------------------------------------ Bank */
export function bench() {
  const parts = [];
  for (let i = 0; i < 5; i++) {
    parts.push(['wood', place(new THREE.BoxGeometry(1.9, 0.05, 0.11), 0, 0.45, -0.24 + i * 0.12)]);
  }
  for (let i = 0; i < 4; i++) {
    parts.push(['wood', place(new THREE.BoxGeometry(1.9, 0.11, 0.05), 0, 0.62 + i * 0.13, -0.3)]);
  }
  for (const s of [-0.82, 0.82]) {
    parts.push(['metalDark', place(new THREE.BoxGeometry(0.06, 0.45, 0.5), s, 0.22, -0.03)]);
    parts.push(['metalDark', place(new THREE.BoxGeometry(0.06, 0.55, 0.06), s, 0.72, -0.32)]);
  }
  return { geo: bundle(parts) };
}

/* ------------------------------------------------------------ Muelleimer */
export function trashBin() {
  const parts = [];
  parts.push(['metalDark', place(new THREE.CylinderGeometry(0.26, 0.22, 0.78, 14), 0, 0.39, 0)]);
  parts.push(['metalDark', place(new THREE.CylinderGeometry(0.29, 0.29, 0.06, 14), 0, 0.82, 0)]);
  parts.push(['metalPole', place(new THREE.CylinderGeometry(0.035, 0.035, 0.95, 8), 0.34, 0.47, 0)]);
  return { geo: bundle(parts) };
}

/* ------------------------------------------------------------ Poller */
export function bollard() {
  const parts = [];
  parts.push(['metalPole', place(new THREE.CylinderGeometry(0.075, 0.09, 0.92, 10), 0, 0.46, 0)]);
  parts.push(['metalDark', place(new THREE.SphereGeometry(0.082, 10, 7), 0, 0.93, 0)]);
  parts.push(['white', place(new THREE.CylinderGeometry(0.079, 0.079, 0.08, 10), 0, 0.78, 0)]);
  return { geo: bundle(parts) };
}

/* ------------------------------------------------------------ Hydrant */
export function hydrant() {
  const parts = [];
  parts.push(['red', place(new THREE.CylinderGeometry(0.13, 0.15, 0.62, 10), 0, 0.31, 0)]);
  parts.push(['red', place(new THREE.SphereGeometry(0.14, 10, 8), 0, 0.63, 0)]);
  parts.push(['red', place(new THREE.CylinderGeometry(0.055, 0.055, 0.16, 8), 0.15, 0.42, 0, 0, 0, Math.PI / 2)]);
  parts.push(['red', place(new THREE.CylinderGeometry(0.055, 0.055, 0.16, 8), -0.15, 0.42, 0, 0, 0, Math.PI / 2)]);
  return { geo: bundle(parts) };
}

/* ------------------------------------------------------------ Baum */
export function tree(seed = 0) {
  const r = (n) => ((Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
  const parts = [];
  const h = 2.4 + r(1) * 1.5;
  parts.push(['bark', place(new THREE.CylinderGeometry(0.13, 0.22, h, 8), 0, h / 2, 0)]);
  // zwei Aeste
  parts.push(['bark', place(new THREE.CylinderGeometry(0.07, 0.1, 1.1, 6), 0.35, h * 0.82, 0.1, 0, 0, -0.6)]);
  parts.push(['bark', place(new THREE.CylinderGeometry(0.07, 0.1, 1.1, 6), -0.3, h * 0.86, -0.15, 0, 0, 0.55)]);
  const crowns = 3;
  for (let i = 0; i < crowns; i++) {
    const rad = 1.35 + r(i + 4) * 0.85;
    const g = new THREE.IcosahedronGeometry(rad, 1);
    // leicht verbeulen, damit es nicht nach Kugel aussieht
    const pos = g.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const s = 0.87 + r(v * 0.37 + i) * 0.3;
      pos.setXYZ(v, pos.getX(v) * s, pos.getY(v) * s * 0.86, pos.getZ(v) * s);
    }
    g.computeVertexNormals();
    parts.push([
      'leaf',
      place(g, (r(i + 10) - 0.5) * 1.5, h + 0.5 + i * 0.55 + r(i) * 0.3, (r(i + 20) - 0.5) * 1.5),
    ]);
  }
  return { geo: bundle(parts) };
}

/* ------------------------------------------------------------ Ampel */
export function trafficLight() {
  const parts = [];
  parts.push(['metalDark', place(new THREE.CylinderGeometry(0.14, 0.18, 0.3, 10), 0, 0.15, 0)]);
  parts.push(['metalDark', place(new THREE.CylinderGeometry(0.075, 0.085, 3.5, 10), 0, 1.75, 0)]);
  parts.push(['metalDark', place(new THREE.BoxGeometry(0.3, 0.86, 0.26), 0, 3.05, 0)]);
  parts.push(['emRed', place(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 12), 0, 3.34, 0.14, Math.PI / 2, 0, 0)]);
  parts.push(['emYellow', place(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 12), 0, 3.05, 0.14, Math.PI / 2, 0, 0)]);
  parts.push(['emGreen', place(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 12), 0, 2.76, 0.14, Math.PI / 2, 0, 0)]);
  // Sonnenblenden
  for (const y of [3.34, 3.05, 2.76]) {
    parts.push(['metalDark', place(new THREE.CylinderGeometry(0.11, 0.11, 0.1, 12, 1, true), 0, y, 0.19, Math.PI / 2, 0, 0)]);
  }
  return { geo: bundle(parts) };
}

/* ------------------------------------------------------------ Schild */
export function signPost(kind = 0) {
  const parts = [];
  parts.push(['metalPole', place(new THREE.CylinderGeometry(0.04, 0.045, 2.6, 8), 0, 1.3, 0)]);
  if (kind === 0) {
    parts.push(['signBlue', place(new THREE.BoxGeometry(0.62, 0.44, 0.03), 0, 2.35, 0)]);
  } else if (kind === 1) {
    parts.push(['white', place(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 18), 0, 2.4, 0, Math.PI / 2, 0, 0)]);
    parts.push(['red', place(new THREE.CylinderGeometry(0.3, 0.3, 0.02, 18), 0, 2.4, -0.012, Math.PI / 2, 0, 0)]);
  } else {
    parts.push(['white', place(new THREE.BoxGeometry(0.34, 0.5, 0.03), 0, 2.32, 0)]);
    parts.push(['signBlue', place(new THREE.BoxGeometry(0.28, 0.42, 0.02), 0, 2.32, 0.02)]);
  }
  return { geo: bundle(parts) };
}

/* ------------------------------------------------------------ Bushaltestelle */
export function busStop() {
  const parts = [];
  for (const x of [-1.85, 1.85]) {
    parts.push(['metalDark', place(new THREE.BoxGeometry(0.09, 2.5, 0.09), x, 1.25, -0.65)]);
    parts.push(['metalDark', place(new THREE.BoxGeometry(0.09, 2.5, 0.09), x, 1.25, 0.65)]);
  }
  parts.push(['metalDark', place(new THREE.BoxGeometry(4.1, 0.1, 1.6), 0, 2.52, 0)]);
  parts.push(['glass', place(new THREE.BoxGeometry(3.9, 2.1, 0.04), 0, 1.4, -0.68)]);
  parts.push(['glass', place(new THREE.BoxGeometry(0.04, 2.1, 1.35), -1.88, 1.4, 0)]);
  parts.push(['wood', place(new THREE.BoxGeometry(3.2, 0.07, 0.4), 0, 0.5, -0.4)]);
  parts.push(['metalDark', place(new THREE.BoxGeometry(3.2, 0.06, 0.06), 0, 0.2, -0.4)]);
  parts.push(['emWarm', place(new THREE.BoxGeometry(3.5, 0.05, 0.5), 0, 2.44, 0)]);
  return { geo: bundle(parts) };
}

/* ------------------------------------------------------------ Pflanzkuebel */
export function planter() {
  const parts = [];
  parts.push(['concrete', place(new THREE.BoxGeometry(1.5, 0.55, 1.5), 0, 0.275, 0)]);
  parts.push(['bark', place(new THREE.BoxGeometry(1.3, 0.06, 1.3), 0, 0.56, 0)]);
  for (let i = 0; i < 4; i++) {
    const g = new THREE.IcosahedronGeometry(0.34 + Math.random() * 0.16, 0);
    parts.push(['leaf', place(g, (Math.random() - 0.5) * 0.7, 0.72 + Math.random() * 0.2, (Math.random() - 0.5) * 0.7)]);
  }
  return { geo: bundle(parts) };
}

/* ------------------------------------------------------------ Fahrradstaender */
export function bikeRack() {
  const parts = [];
  for (let i = 0; i < 3; i++) {
    const x = -0.9 + i * 0.9;
    const t = new THREE.TorusGeometry(0.35, 0.032, 6, 14, Math.PI);
    parts.push(['metalPole', place(t, x, 0.38, 0)]);
    parts.push(['metalPole', place(new THREE.CylinderGeometry(0.032, 0.032, 0.4, 6), x - 0.35, 0.19, 0)]);
    parts.push(['metalPole', place(new THREE.CylinderGeometry(0.032, 0.032, 0.4, 6), x + 0.35, 0.19, 0)]);
  }
  return { geo: bundle(parts) };
}

/* ------------------------------------------------------------ Dach-Aufbauten */
export function roofUnit(seed = 0) {
  const parts = [];
  const w = 1.2 + (seed % 3) * 0.6;
  parts.push(['metalPole', place(new THREE.BoxGeometry(w, 0.9, w * 0.8), 0, 0.45, 0)]);
  parts.push(['metalDark', place(new THREE.BoxGeometry(w * 0.7, 0.08, w * 0.55), 0, 0.93, 0)]);
  if (seed % 2) {
    parts.push(['metalPole', place(new THREE.CylinderGeometry(0.06, 0.06, 3.2, 6), w * 0.6, 1.6, 0)]);
  }
  return { geo: bundle(parts) };
}

/* ------------------------------------------------------------ Gelaender (fuer Treppen/Plaza) */
export function railing(length) {
  const parts = [];
  parts.push(['metalPole', place(new THREE.CylinderGeometry(0.045, 0.045, length, 10), 0, 0.95, 0, 0, 0, Math.PI / 2)]);
  const posts = Math.max(2, Math.round(length / 1.8));
  for (let i = 0; i <= posts; i++) {
    const x = -length / 2 + (i / posts) * length;
    parts.push(['metalPole', place(new THREE.CylinderGeometry(0.04, 0.04, 0.95, 8), x, 0.475, 0)]);
  }
  return { geo: bundle(parts) };
}

/* ------------------------------------------------------------ Geparktes Auto */
export function parkedCar() {
  const parts = [];
  const L = 4.3;
  const W = 1.78;

  const ex = (shape, depth, bevel) =>
    new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: bevel > 0,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 2,
      steps: 1,
    });

  // Wanne: Seitenansicht in X/Y, danach in die Fahrzeugachse gedreht
  const tub = new THREE.Shape();
  tub.moveTo(0.16, 0.3);
  tub.lineTo(0.02, 0.62);
  tub.lineTo(0.38, 0.8);
  tub.lineTo(1.5, 0.88);
  tub.lineTo(2.9, 0.9);
  tub.lineTo(L - 0.35, 0.92);
  tub.lineTo(L - 0.02, 0.72);
  tub.lineTo(L - 0.16, 0.3);
  tub.lineTo(0.16, 0.3);
  const body = ex(tub, W - 0.14, 0.07);
  body.translate(-L / 2, 0, -(W - 0.14) / 2);
  body.rotateY(Math.PI / 2);
  parts.push(['carBody', body]);

  // Glashaus, etwas schmaler -> ergibt eine sichtbare Fensterlinie
  const green = new THREE.Shape();
  green.moveTo(1.42, 0.9);
  green.lineTo(1.86, 1.38);
  green.lineTo(2.74, 1.42);
  green.lineTo(3.3, 0.92);
  green.lineTo(1.42, 0.9);
  const glass = ex(green, W - 0.3, 0.02);
  glass.translate(-L / 2, 0, -(W - 0.3) / 2);
  glass.rotateY(Math.PI / 2);
  parts.push(['carGlass', glass]);

  // Dachblech in Wagenfarbe
  const roof = new THREE.Shape();
  roof.moveTo(1.9, 1.36);
  roof.lineTo(2.72, 1.4);
  roof.lineTo(2.74, 1.46);
  roof.lineTo(1.88, 1.42);
  roof.lineTo(1.9, 1.36);
  const roofG = ex(roof, W - 0.26, 0.03);
  roofG.translate(-L / 2, 0, -(W - 0.26) / 2);
  roofG.rotateY(Math.PI / 2);
  parts.push(['carBody', roofG]);

  // Raeder
  for (const dz of [1.34, -1.34]) {
    for (const dx of [0.87, -0.87]) {
      const t = new THREE.CylinderGeometry(0.33, 0.33, 0.21, 16);
      parts.push(['carTire', place(t, dx, 0.33, dz, 0, 0, Math.PI / 2)]);
      const r = new THREE.CylinderGeometry(0.2, 0.2, 0.225, 12);
      parts.push(['carRim', place(r, dx, 0.33, dz, 0, 0, Math.PI / 2)]);
      // Radlauf
      const arch = new THREE.TorusGeometry(0.4, 0.05, 6, 12, Math.PI);
      parts.push(['carTrim', place(arch, dx * 0.99, 0.33, dz, 0, Math.PI / 2, 0)]);
    }
  }

  // Leuchten
  for (const sx of [-1, 1]) {
    parts.push(['carLightF', place(new THREE.BoxGeometry(0.42, 0.13, 0.08), sx * 0.5, 0.76, L / 2 - 0.09)]);
    parts.push(['carLightR', place(new THREE.BoxGeometry(0.36, 0.13, 0.07), sx * 0.52, 0.8, -L / 2 + 0.08)]);
  }
  // Stossfaenger + Kuehlergrill
  parts.push(['carTrim', place(new THREE.BoxGeometry(W - 0.14, 0.2, 0.14), 0, 0.46, L / 2 - 0.05)]);
  parts.push(['carTrim', place(new THREE.BoxGeometry(W - 0.14, 0.2, 0.14), 0, 0.46, -L / 2 + 0.05)]);
  parts.push(['carTrim', place(new THREE.BoxGeometry(0.85, 0.13, 0.06), 0, 0.68, L / 2 - 0.03)]);
  // Spiegel
  for (const sx of [-1, 1]) {
    parts.push(['carTrim', place(new THREE.BoxGeometry(0.16, 0.08, 0.1), sx * (W / 2 + 0.02), 1.05, 0.66)]);
  }

  return { geo: bundle(parts), length: L, width: W };
}

/* ------------------------------------------------------------ Brunnen */
export function fountain() {
  const parts = [];
  parts.push(['concrete', place(new THREE.CylinderGeometry(3.2, 3.35, 0.62, 28), 0, 0.31, 0)]);
  parts.push(['concrete', place(new THREE.TorusGeometry(3.05, 0.16, 8, 28), 0, 0.62, 0, Math.PI / 2)]);
  parts.push(['concrete', place(new THREE.CylinderGeometry(0.42, 0.55, 1.5, 14), 0, 0.75, 0)]);
  parts.push(['concrete', place(new THREE.CylinderGeometry(1.15, 0.2, 0.28, 18), 0, 1.55, 0)]);
  return { geo: bundle(parts) };
}
