import * as THREE from 'three';
import * as MAT from '../render/materials.js';

/**
 * Fahrerfigur, ca. 1,78 m.
 *
 * Aufbau: Becken -> Rumpf -> Kopf, dazu vier Gliedmassen, die per
 * 2-Knochen-IK an Griffe und Trittbrett gerechnet werden. Dadurch stimmt
 * die Haltung automatisch, egal wie hoch der Lenker des Scooters sitzt.
 *
 * Wichtig fuer die Optik:
 *  - Ellbogen zeigen nach unten-aussen-hinten, nicht senkrecht nach unten.
 *    Nach unten sehen Arme aus wie Rohre, nach aussen sehen sie nach Mensch aus.
 *  - Haende liegen quer zur Lenkerachse, nicht laengs zum Unterarm.
 *  - Glieder sind konische Zylinder mit eigenen Gelenkkugeln, damit beim
 *    Skalieren nichts verzerrt.
 */

const UP = new THREE.Vector3(0, 1, 0);

class Limb {
  constructor(parent, matUpper, matLower, rTop, rMid, rEnd, l1, l2, shadows) {
    this.l1 = l1;
    this.l2 = l2;

    const g1 = new THREE.CylinderGeometry(rMid, rTop, 1, 12);
    g1.translate(0, 0.5, 0);
    const g2 = new THREE.CylinderGeometry(rEnd, rMid * 0.98, 1, 12);
    g2.translate(0, 0.5, 0);

    this.upper = new THREE.Mesh(g1, matUpper);
    this.lower = new THREE.Mesh(g2, matLower);
    this.joint = new THREE.Mesh(new THREE.SphereGeometry(rMid * 1.02, 12, 9), matUpper);
    this.rootJoint = new THREE.Mesh(new THREE.SphereGeometry(rTop, 12, 9), matUpper);
    [this.upper, this.lower, this.joint, this.rootJoint].forEach((m) => {
      m.castShadow = shadows;
      parent.add(m);
    });

    this._d = new THREE.Vector3();
    this._axis = new THREE.Vector3();
    this._elbow = new THREE.Vector3();
  }

  static aim(mesh, from, to, len) {
    mesh.position.copy(from);
    const d = to.clone().sub(from);
    const l = d.length() || 0.0001;
    mesh.quaternion.setFromUnitVectors(UP, d.divideScalar(l));
    mesh.scale.set(1, len ?? l, 1);
  }

  /** @param pole Richtung, in die das Gelenk ausknicken soll (Weltraum) */
  solve(root, target, pole) {
    const d = this._d.copy(target).sub(root);
    let dist = d.length();
    const maxD = (this.l1 + this.l2) * 0.98;
    if (dist > maxD) dist = maxD;
    if (dist < 0.04) dist = 0.04;
    const dir = d.normalize();

    this._axis.crossVectors(dir, pole);
    if (this._axis.lengthSq() < 1e-6) this._axis.set(1, 0, 0);
    this._axis.normalize();

    const cos = THREE.MathUtils.clamp(
      (this.l1 * this.l1 + dist * dist - this.l2 * this.l2) / (2 * this.l1 * dist),
      -1,
      1
    );
    const a = Math.acos(cos);
    // Plus, nicht Minus: mit -a knickt das Gelenk von der Pol-Richtung WEG.
    // Genau daran lagen die verkehrt herum gebogenen Knie und Ellbogen.
    const upDir = dir.clone().applyAxisAngle(this._axis, a);
    this._elbow.copy(root).addScaledVector(upDir, this.l1);

    Limb.aim(this.upper, root, this._elbow, this.l1);
    Limb.aim(this.lower, this._elbow, target, this._elbow.distanceTo(target));
    this.joint.position.copy(this._elbow);
    this.rootJoint.position.copy(root);
  }
}

export function buildRider(opts = {}) {
  const shadows = opts.shadows !== false;
  const accent = opts.accent || '#b6ff3c';

  const jacket = new THREE.Color(opts.jacket || '#2e3238');
  const sleeve = jacket.clone().multiplyScalar(0.78);

  const mats = {
    jacket: MAT.fabric(jacket),
    sleeve: MAT.fabric(sleeve),
    pants: MAT.fabric('#1e2126'),
    shoe: MAT.plastic('#141619', 0.68),
    sole: MAT.plastic('#c2c6ca', 0.85),
    skin: MAT.plastic('#b0805f', 0.76),
    glove: MAT.plastic('#16181c', 0.6),
    helmet: MAT.paintedMetal('#23272c', { metalness: 0.16, roughness: 0.33, clearcoat: 1, extra: { envMapIntensity: 0.7 } }),
    helmStripe: MAT.paintedMetal(accent, { metalness: 0.1, roughness: 0.3, clearcoat: 1, extra: { envMapIntensity: 0.7 } }),
    visor: new THREE.MeshPhysicalMaterial({ color: 0x14181d, roughness: 0.06, metalness: 0.45, envMapIntensity: 1.4 }),
    pack: MAT.fabric('#282c31'),
    strap: MAT.fabric('#3a3f46'),
  };

  const root = new THREE.Group();
  root.name = 'rider';

  /* ---------------- Becken ---------------- */
  const hips = new THREE.Group();
  root.add(hips);

  const pelvisGeo = new THREE.CapsuleGeometry(0.104, 0.09, 5, 14);
  pelvisGeo.scale(1.3, 1, 0.8);
  const pelvis = new THREE.Mesh(pelvisGeo, mats.pants);
  pelvis.castShadow = shadows;
  hips.add(pelvis);

  /* ---------------- Rumpf ---------------- */
  const torso = new THREE.Group();
  hips.add(torso);

  // Rippenkorb: unten schmal, oben breit — das macht die Silhouette
  const chestGeo = new THREE.CylinderGeometry(0.155, 0.113, 0.42, 18, 1);
  chestGeo.scale(1.16, 1, 0.62);
  chestGeo.translate(0, 0.23, 0);
  const chest = new THREE.Mesh(chestGeo, mats.jacket);
  chest.castShadow = shadows;
  torso.add(chest);

  // Schulterjoch verbindet die beiden Schultern
  const yokeGeo = new THREE.CapsuleGeometry(0.072, 0.28, 5, 12);
  yokeGeo.rotateZ(Math.PI / 2);
  yokeGeo.scale(1, 1, 0.78);
  yokeGeo.translate(0, 0.405, -0.005);
  const yoke = new THREE.Mesh(yokeGeo, mats.jacket);
  yoke.castShadow = shadows;
  torso.add(yoke);

  // Kragen
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.026, 8, 16), mats.sleeve);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.462, -0.005);
  collar.castShadow = shadows;
  torso.add(collar);

  // Rucksack mit Gurten
  const packGeo = new THREE.BoxGeometry(0.235, 0.36, 0.115);
  packGeo.translate(0, 0.25, -0.148);
  const pack = new THREE.Mesh(packGeo, mats.pack);
  pack.castShadow = shadows;
  torso.add(pack);
  for (const sx of [-1, 1]) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.36, 0.016), mats.strap);
    st.position.set(sx * 0.09, 0.29, 0.09);
    st.rotation.x = -0.12;
    torso.add(st);
  }

  /* ---------------- Kopf ---------------- */
  const neck = new THREE.Group();
  neck.position.set(0, 0.47, 0);
  torso.add(neck);

  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.075, 10), mats.skin);
  neckMesh.position.y = 0.015;
  neck.add(neckMesh);

  const headGeo = new THREE.SphereGeometry(0.081, 18, 14);
  headGeo.scale(0.93, 1.06, 1);
  const head = new THREE.Mesh(headGeo, mats.skin);
  head.castShadow = shadows;
  head.position.set(0, 0.105, 0.004);
  neck.add(head);

  // Kinnpartie, damit der Kopf kein Ei ist
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 10), mats.skin);
  jaw.scale.set(0.86, 0.7, 1.02);
  jaw.position.set(0, 0.062, 0.022);
  neck.add(jaw);

  const helmGeo = new THREE.SphereGeometry(0.096, 22, 18, 0, Math.PI * 2, 0, Math.PI * 0.8);
  helmGeo.scale(1, 1.04, 1.04);
  const helm = new THREE.Mesh(helmGeo, mats.helmet);
  helm.castShadow = shadows;
  helm.position.set(0, 0.118, 0.002);
  neck.add(helm);

  const stripe = new THREE.Mesh(
    new THREE.SphereGeometry(0.0975, 22, 18, -0.15, 0.3, 0, Math.PI * 0.78),
    mats.helmStripe
  );
  stripe.scale.set(1, 1.04, 1.04);
  stripe.position.copy(helm.position);
  neck.add(stripe);

  const brim = new THREE.Mesh(
    new THREE.CylinderGeometry(0.098, 0.086, 0.015, 20, 1, false, Math.PI * 0.7, Math.PI * 0.6),
    mats.helmet
  );
  brim.position.set(0, 0.1, 0.028);
  brim.rotation.x = -0.2;
  neck.add(brim);

  const visorGeo = new THREE.SphereGeometry(0.0905, 20, 14, -1.0, 2.0, 0.84, 0.4);
  visorGeo.scale(1, 1.04, 1.05);
  const visor = new THREE.Mesh(visorGeo, mats.visor);
  visor.position.set(0, 0.116, 0.002);
  neck.add(visor);

  /* ---------------- Gliedmassen ---------------- */
  const armL = new Limb(root, mats.sleeve, mats.sleeve, 0.056, 0.041, 0.035, 0.3, 0.275, shadows);
  const armR = new Limb(root, mats.sleeve, mats.sleeve, 0.056, 0.041, 0.035, 0.3, 0.275, shadows);
  const legL = new Limb(root, mats.pants, mats.pants, 0.094, 0.063, 0.05, 0.455, 0.44, shadows);
  const legR = new Limb(root, mats.pants, mats.pants, 0.094, 0.063, 0.05, 0.455, 0.44, shadows);

  /** Hand als Faust quer zur Lenkerachse. */
  const mkHand = () => {
    const g = new THREE.Group();
    const fist = new THREE.Mesh(new THREE.CapsuleGeometry(0.038, 0.052, 5, 12), mats.glove);
    fist.rotation.z = Math.PI / 2; // Laengsachse folgt dem Lenker
    fist.castShadow = shadows;
    g.add(fist);
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.034, 4, 8), mats.glove);
    thumb.rotation.z = Math.PI / 2;
    thumb.position.set(0, 0.008, 0.036);
    g.add(thumb);
    root.add(g);
    return g;
  };

  const mkFoot = () => {
    const g = new THREE.Group();
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.096, 0.058, 0.235), mats.shoe);
    shoe.position.set(0, 0.05, 0.028);
    shoe.castShadow = shadows;
    g.add(shoe);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.022, 0.245), mats.sole);
    sole.position.set(0, 0.013, 0.028);
    g.add(sole);
    const heel = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.07, 0.075), mats.shoe);
    heel.position.set(0, 0.062, -0.058);
    g.add(heel);
    root.add(g);
    return g;
  };

  const handL = mkHand();
  const handR = mkHand();
  const footL = mkFoot();
  const footR = mkFoot();

  const _sh = new THREE.Vector3();
  const _shp = new THREE.Vector3();
  const _hipL = new THREE.Vector3();
  const _hipR = new THREE.Vector3();
  const _poleArm = new THREE.Vector3();
  const _poleLeg = new THREE.Vector3(0, 0.1, 1).normalize();
  const _barDir = new THREE.Vector3();
  const _q = new THREE.Quaternion();

  const SHOULDER = { x: 0.186, y: 0.4, z: -0.005 };

  const api = {
    root,
    hips,
    torso,
    neck,
    materials: mats,

    /**
     * In der Ego-Sicht sitzt die Kamera zwischen den Schultern — die
     * Oberarme wuerden dann das halbe Bild ausfuellen. Unterarme und
     * Haende bleiben sichtbar, das reicht fuer die Immersion.
     */
    setUpperArmsVisible(v) {
      armL.upper.visible = v;
      armR.upper.visible = v;
      armL.rootJoint.visible = v;
      armR.rootJoint.visible = v;
      armL.joint.visible = v;
      armR.joint.visible = v;
    },

    _t: 0,
    _crouch: 0,
    _lean: 0,

    /**
     * @param p.gripL/gripR  Griffpositionen im Fahrer-Raum
     * @param p.footL/footR  Fusspositionen (Trittbrett)
     * @param p.speed01      0..1 fuer die Vorlage
     * @param p.lean         Kurvenlage in rad
     * @param p.wheelie      0..1
     * @param p.crouch       0..1
     */
    update(dt, p) {
      api._t += dt;
      const bob = Math.sin(api._t * 8.5) * 0.005 * (0.2 + p.speed01);
      api._crouch += (p.crouch - api._crouch) * Math.min(1, dt * 12);
      api._lean += (p.lean - api._lean) * Math.min(1, dt * 10);

      // Becken sitzt zwischen den Fuessen, Knie bleiben immer leicht gebeugt
      const midX = (p.footL.x + p.footR.x) / 2;
      const midZ = (p.footL.z + p.footR.z) / 2;
      const standH = 0.81 - api._crouch * 0.17 - p.wheelie * 0.06;
      hips.position.set(
        midX - api._lean * 0.045,
        p.footL.y + standH + bob,
        midZ - 0.015 - p.speed01 * 0.035 + p.wheelie * 0.1
      );

      torso.rotation.set(
        0.14 + p.speed01 * 0.38 - p.wheelie * 0.44 + api._crouch * 0.22,
        -api._lean * 0.28,
        api._lean * 0.24
      );
      neck.rotation.set(
        -0.1 - p.speed01 * 0.19 + p.wheelie * 0.28,
        (p.look ?? 0) * 0.5 - api._lean * 0.26,
        api._lean * 0.13
      );
      torso.updateMatrix();

      const shoulder = (s, out) => {
        out.set(s * SHOULDER.x, SHOULDER.y, SHOULDER.z);
        out.applyMatrix4(torso.matrix);
        out.add(hips.position);
        return out;
      };

      // Lenkerachse: dorthin richten sich die Haende aus
      _barDir.copy(p.gripR).sub(p.gripL).normalize();

      // Ellbogen nach unten-aussen-hinten
      shoulder(-1, _sh);
      _shp.copy(_sh);
      _poleArm.set(-0.85, -1, -0.6).normalize();
      armL.solve(_shp, p.gripL, _poleArm);

      shoulder(1, _sh);
      _shp.copy(_sh);
      _poleArm.set(0.85, -1, -0.6).normalize();
      armR.solve(_shp, p.gripR, _poleArm);

      _q.setFromUnitVectors(UP, _barDir);
      handL.position.copy(p.gripL);
      handL.quaternion.copy(_q);
      handR.position.copy(p.gripR);
      handR.quaternion.copy(_q);

      _hipL.set(hips.position.x - 0.095, hips.position.y - 0.03, hips.position.z);
      _hipR.set(hips.position.x + 0.095, hips.position.y - 0.03, hips.position.z);
      legL.solve(_hipL, p.footL, _poleLeg);
      legR.solve(_hipR, p.footR, _poleLeg);
      footL.position.copy(p.footL);
      footR.position.copy(p.footR);
      footL.rotation.y = p.footAngL ?? 0;
      footR.rotation.y = p.footAngR ?? 0;
    },
  };

  return api;
}
