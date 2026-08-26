import * as THREE from 'three';

/**
 * Trefferzonen fuer Scooter.
 *
 * Jede Box haengt an einem Knoten des Modells ('root', 'steer', 'wheelF',
 * 'wheelR') und ist dort als achsenparalleler Quader beschrieben. Weil der
 * G2 sehr kantig gebaut ist, decken Quader die Form erstaunlich genau ab.
 *
 * Zwei Dinge werden daraus berechnet:
 *
 *  1. Der Aufsetzwinkel — bei welchem Nickwinkel das erste Teil hinten den
 *     Boden beruehrt. Damit begrenzt die Geometrie den Wheelie, nicht eine
 *     ausgedachte Konstante. Nimmt man das Schutzblech ab, geht mehr.
 *  2. Spaeter: Kollision und Schaden pro Bauteil.
 */

/** kind: 'wheel' beruehrt den Boden bestimmungsgemaess und zaehlt nicht mit. */
export function makeBox(id, node, size, pos, opts = {}) {
  return {
    id,
    node,
    size: new THREE.Vector3(size[0], size[1], size[2]),
    pos: new THREE.Vector3(pos[0], pos[1], pos[2]),
    kind: opts.kind || 'frame',
    removable: !!opts.removable,
    mesh: opts.mesh || null,
  };
}

/** Die acht Ecken einer Box im Raum ihres Knotens. */
function corners(box, out = []) {
  const h = box.size.clone().multiplyScalar(0.5);
  let i = 0;
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1]) {
        out[i] = out[i] || new THREE.Vector3();
        out[i].set(box.pos.x + sx * h.x, box.pos.y + sy * h.y, box.pos.z + sz * h.z);
        i++;
      }
  return out;
}

/**
 * Bei welchem Nickwinkel setzt das erste Teil hinten auf?
 *
 * Gedreht wird um die HINTERE RADACHSE — der Reifen bleibt auf der Strasse,
 * die Achse behaelt ihre Hoehe, der Rest des Scooters kippt darum herum.
 * (Um den Aufstandspunkt zu drehen waere falsch: dann saenke die Achse mit
 * und das Rad verschwaende im Asphalt.)
 *
 * Ein Punkt (y, z) liegt nach dem Nicken um p auf der Hoehe
 *     h(p) = R + Y·cos p + Z·sin p        mit Y = y − R, Z = z − zAchse
 * Aufsetzen heisst h(p) = 0. Umgeformt ueber die Harmonische:
 *     √(Y²+Z²) · cos(p − φ) = −R,  φ = atan2(Z, Y)
 * loesbar nur, wenn der Punkt weiter von der Achse weg ist als der Radius.
 *
 * @param boxes  Liste; nur Boxen am Knoten 'root' koennen aufsetzen
 * @param zAxle  z der Hinterachse (negativ)
 * @param wheelR Radradius
 */
export function scrapeAngle(boxes, zAxle, wheelR, removed = {}) {
  let best = Infinity;
  let who = null;
  const tmp = [];
  for (const b of boxes) {
    if (b.kind === 'wheel') continue;
    if (b.node !== 'root') continue; // Lenkkopfteile kommen dem Boden nie nahe
    if (b.removable && removed[b.id]) continue;
    for (const c of corners(b, tmp)) {
      const Y = c.y - wheelR;
      const Z = c.z - zAxle;
      const r = Math.hypot(Y, Z);
      if (r < wheelR) continue; // naeher an der Achse als der Reifen: nie
      const phi = Math.atan2(Z, Y);
      const d = Math.acos(Math.max(-1, Math.min(1, -wheelR / r)));
      for (const a of [phi + d, phi - d]) {
        const p = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        /* Nur Winkel, die man ueberhaupt fahren kann. Teile VOR der Achse
           haetten rechnerisch auch Loesungen — aber erst jenseits von 100
           Grad Nickwinkel, und da liegt man laengst auf dem Ruecken. */
        if (p > 0.02 && p < 1.75 && p < best) {
          best = p;
          who = b.id;
        }
      }
    }
  }
  return { angle: best, part: who };
}

/** Tiefster Punkt aller aktiven Boxen ueber Grund (fuer Kollision spaeter). */
export function lowestPoint(boxes, nodes, removed = {}) {
  let min = Infinity;
  const v = new THREE.Vector3();
  const tmp = [];
  for (const b of boxes) {
    if (b.removable && removed[b.id]) continue;
    const node = nodes[b.node];
    if (!node) continue;
    for (const c of corners(b, tmp)) {
      v.copy(c);
      node.localToWorld(v);
      if (v.y < min) min = v.y;
    }
  }
  return min;
}
