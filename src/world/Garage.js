import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildScooter, prepareImported } from '../entities/ScooterBuilder.js';
import { concreteMaps } from './textures.js';

/**
 * Die Werkstatt: eigene 3D-Szene fuer die Garage, getrennt von der Stadt.
 *
 * Scooter, die fertig sind, stehen auf einer Gummimatte. Scooter, die noch
 * in Arbeit sind (`def.wip`), stehen aufgebockt auf einem Montagebock und
 * lassen sich nicht fahren -- Starten ist moeglich, es bewegt sich aber nichts
 * vom Fleck, nur was das Modell bereits hat (z.B. ein Rad) dreht sich frei.
 *
 * Kamera: Ziehen dreht, Mausrad zoomt, nach ein paar Sekunden ohne Eingabe
 * dreht sie langsam von selbst weiter. Die Szene sitzt etwas rechts im Bild,
 * damit das Garagen-Panel links nichts verdeckt.
 */

const ROOM = { w: 9, d: 8, h: 3.6 };
const LIFT = 0.34; // Hoehe, auf der ein aufgebockter Scooter schwebt

function box(w, h, d, mat, x, y, z, shadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

export class Garage {
  constructor(renderer, camera) {
    this.renderer = renderer;
    this.camera = camera;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0d10);

    // Reflexionen: ein Studio-/Innenraum statt des Stadthimmels
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.5;

    this.display = new THREE.Group(); // der gezeigte Scooter samt Bock
    this.scene.add(this.display);
    this.model = null;
    this.wheels = [];
    this.started = false;
    this.spin = 0;
    this.throttle = 0;
    this.keys = new Set();
    this.active = false;
    this._token = 0;

    this.yaw = 0.75;
    this.pitch = 0.2;
    this.dist = 3.3;
    this.target = new THREE.Vector3(0, 0.62, 0);
    this.idle = 0;
    this.drag = null;

    this.buildRoom();
    this.buildLights();
  }

  /* ------------------------------------------------------------ Raum */
  buildRoom() {
    const { w, d, h } = ROOM;
    const g = new THREE.Group();

    const cm = concreteMaps();
    const floorMap = cm.map.clone();
    floorMap.wrapS = floorMap.wrapT = THREE.RepeatWrapping;
    floorMap.repeat.set(w / 2.2, d / 2.2);
    floorMap.needsUpdate = true;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshStandardMaterial({ map: floorMap, color: 0xb4b9bf, roughness: 0.62, metalness: 0.05 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    g.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x3a444e, roughness: 0.92 });
    const lowMat = new THREE.MeshStandardMaterial({ color: 0x242a31, roughness: 0.85 });
    const stripe = new THREE.MeshStandardMaterial({ color: 0xb6ff3c, roughness: 0.5, emissive: 0x2a3a0c, emissiveIntensity: 0.6 });
    const ceilMat = new THREE.MeshStandardMaterial({ color: 0x1d2126, roughness: 0.95 });

    const wall = (wx, wz, ry, len) => {
      const grp = new THREE.Group();
      const upper = new THREE.Mesh(new THREE.PlaneGeometry(len, h), wallMat);
      upper.position.y = h / 2;
      upper.receiveShadow = true;
      const lower = new THREE.Mesh(new THREE.PlaneGeometry(len, 1.1), lowMat);
      lower.position.set(0, 0.55, 0.004);
      lower.receiveShadow = true;
      const line = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.035), stripe);
      line.position.set(0, 1.12, 0.006);
      grp.add(upper, lower, line);
      grp.position.set(wx, 0, wz);
      grp.rotation.y = ry;
      return grp;
    };
    g.add(wall(0, -d / 2, 0, w)); // hinten
    g.add(wall(0, d / 2, Math.PI, w)); // vorn (hinter der Kamera)
    g.add(wall(-w / 2, 0, Math.PI / 2, d)); // links
    g.add(wall(w / 2, 0, -Math.PI / 2, d)); // rechts

    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(w, d), ceilMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = h;
    g.add(ceil);

    /* Rolltor rechts: Lamellen als duenne Querbalken */
    const slat = new THREE.MeshStandardMaterial({ color: 0x8a9199, roughness: 0.55, metalness: 0.5 });
    for (let i = 0; i < 22; i++) {
      g.add(box(0.05, 0.1, 3.2, slat, w / 2 - 0.05, 0.18 + i * 0.105, 0.6, false));
    }
    g.add(box(0.08, 2.5, 0.12, lowMat, w / 2 - 0.05, 1.25, -1.05, false));
    g.add(box(0.08, 2.5, 0.12, lowMat, w / 2 - 0.05, 1.25, 2.25, false));

    /* Werkbank hinten links */
    const wood = new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.7 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.5, metalness: 0.7 });
    const bx = -2.55;
    const bz = -d / 2 + 0.5;
    g.add(box(3.0, 0.06, 0.78, wood, bx, 0.92, bz));
    for (const lx of [-1.4, 1.4]) for (const lz of [-0.33, 0.33]) g.add(box(0.07, 0.9, 0.07, steel, bx + lx, 0.45, bz + lz));
    g.add(box(2.9, 0.04, 0.7, steel, bx, 0.3, bz));
    for (let i = 0; i < 3; i++) g.add(box(0.8, 0.22, 0.04, lowMat, bx + 0.9, 0.78 - i * 0.26, bz + 0.37, false));
    // Laptop mit VESC-Tool-Oberflaeche (nur ein leuchtender Schirm)
    const lapBase = box(0.36, 0.02, 0.25, steel, bx - 0.4, 0.96, bz + 0.05);
    const screenMat = new THREE.MeshStandardMaterial({ color: 0x0a1018, emissive: 0x2a6bff, emissiveIntensity: 0.9, roughness: 0.4 });
    const screen = box(0.36, 0.24, 0.012, screenMat, bx - 0.4, 1.09, bz - 0.07, false);
    screen.rotation.x = -0.2;
    g.add(lapBase, screen);
    // Akkupack, Multimeter, Schraubstock
    g.add(box(0.34, 0.07, 0.12, new THREE.MeshStandardMaterial({ color: 0x1b1f24, roughness: 0.6 }), bx + 0.15, 0.98, bz + 0.1));
    g.add(box(0.1, 0.16, 0.05, new THREE.MeshStandardMaterial({ color: 0xe9c21a, roughness: 0.6 }), bx + 0.7, 1.03, bz + 0.15));
    g.add(box(0.14, 0.12, 0.18, steel, bx + 1.3, 1.0, bz + 0.15));
    // Lochwand mit Werkzeug
    const peg = new THREE.MeshStandardMaterial({ color: 0x2b3138, roughness: 0.9 });
    g.add(box(3.0, 1.3, 0.03, peg, bx, 1.95, -d / 2 + 0.03, false));
    const toolMat = new THREE.MeshStandardMaterial({ color: 0xc9cdd2, roughness: 0.4, metalness: 0.8 });
    const orange = new THREE.MeshStandardMaterial({ color: 0xff7a1a, roughness: 0.6 });
    for (let i = 0; i < 9; i++) {
      const tx = bx - 1.2 + i * 0.3;
      g.add(box(0.025, 0.28 + (i % 3) * 0.06, 0.02, i % 2 ? toolMat : orange, tx, 1.95 + ((i % 2) - 0.5) * 0.25, -d / 2 + 0.06, false));
    }
    // Regal ueber der Bank
    g.add(box(2.8, 0.04, 0.3, wood, bx, 2.65, -d / 2 + 0.17, false));
    for (let i = 0; i < 5; i++) {
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.2, 14), i % 2 ? orange : toolMat);
      can.position.set(bx - 1.0 + i * 0.5, 2.77, -d / 2 + 0.17);
      g.add(can);
    }

    /* Werkzeugwagen */
    const red = new THREE.MeshStandardMaterial({ color: 0xb3261e, roughness: 0.45, metalness: 0.3 });
    g.add(box(0.72, 1.0, 0.5, red, 0.35, 0.5, -d / 2 + 0.4));
    for (let i = 0; i < 4; i++) g.add(box(0.66, 0.02, 0.01, lowMat, 0.35, 0.18 + i * 0.22, -d / 2 + 0.66, false));

    /* Reifenstapel und Regal links */
    const rubber = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.9 });
    for (let i = 0; i < 4; i++) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.06, 12, 24), rubber);
      t.rotation.x = Math.PI / 2;
      t.position.set(-w / 2 + 0.5, 0.07 + i * 0.12, 0.8);
      t.castShadow = true;
      g.add(t);
    }
    g.add(box(0.5, 0.04, 2.4, steel, -w / 2 + 0.3, 1.1, -1.4, false));
    g.add(box(0.5, 0.04, 2.4, steel, -w / 2 + 0.3, 1.8, -1.4, false));
    for (let i = 0; i < 5; i++) g.add(box(0.3, 0.2, 0.3, i % 2 ? lowMat : peg, -w / 2 + 0.3, 1.22, -2.4 + i * 0.5, false));

    /* Gummimatte unter dem gezeigten Scooter */
    this.mat = box(2.6, 0.014, 1.7, new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.95 }), 0, 0.007, 0, false);
    this.mat.receiveShadow = true;
    g.add(this.mat);

    this.scene.add(g);
  }

  buildLights() {
    this.scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x2a2622, 0.5));

    const strip = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xfff1dc, emissiveIntensity: 3.2 });
    for (const z of [-1.8, 0.4, 2.6]) {
      const m = box(3.4, 0.05, 0.16, strip, 0.4, ROOM.h - 0.04, z, false);
      m.castShadow = false;
      this.scene.add(m);
    }

    // Hauptlicht schraeg von oben, wirft den Schatten
    const key = new THREE.SpotLight(0xfff1dc, 260, 0, 0.75, 0.65, 2);
    key.position.set(1.6, ROOM.h - 0.2, 1.6);
    key.target.position.set(0, 0.4, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.03;
    this.scene.add(key, key.target);

    // Gegenlicht kuehl von links hinten, setzt Kanten ab
    const rim = new THREE.SpotLight(0x9fc4ff, 120, 0, 0.8, 0.7, 2);
    rim.position.set(-2.8, 2.6, -2.2);
    rim.target.position.set(0, 0.6, 0);
    this.scene.add(rim, rim.target);
  }

  /* ------------------------------------------------- gezeigter Scooter */
  clearDisplay() {
    for (const c of [...this.display.children]) {
      this.display.remove(c);
      c.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
    }
    this.model = null;
    this.wheels = [];
  }

  /** Montagebock: zwei Boecke unter dem Deck, Auflage dort, wo das Modell unten ist. */
  buildStand(root) {
    const stand = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: 0x3b4149, roughness: 0.45, metalness: 0.75 });
    const pad = new THREE.MeshStandardMaterial({ color: 0xe9b21a, roughness: 0.7 });

    root.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(root);
    const cz = (bb.min.z + bb.max.z) / 2;
    const ray = new THREE.Raycaster();
    ray.far = 3;
    const hits = [];
    for (const dz of [-0.3, 0.3]) {
      ray.set(new THREE.Vector3(0, -0.5, cz + dz), new THREE.Vector3(0, 1, 0));
      const h = ray.intersectObject(root, true)[0];
      hits.push({ z: cz + dz, y: h ? h.point.y : 0.2 });
    }
    for (const s of hits) {
      const top = s.y + LIFT - 0.012; // Auflage knapp unter dem Deck
      stand.add(box(0.62, 0.03, 0.2, steel, 0, 0.015, s.z)); // Fuss
      for (const sx of [-0.2, 0.2]) {
        stand.add(box(0.045, top - 0.03, 0.045, steel, sx, 0.03 + (top - 0.03) / 2, s.z));
      }
      stand.add(box(0.5, 0.025, 0.1, steel, 0, top - 0.04, s.z)); // Traverse
      stand.add(box(0.46, 0.02, 0.08, pad, 0, top - 0.01, s.z)); // Gummiauflage
    }
    return stand;
  }

  /** Zeigt `def`. Fuer .glb laedt `loader` die Datei. */
  async show(def, paint, loader) {
    const token = ++this._token;
    let root;
    let found = {};
    try {
      if (def.custom && def.url) {
        const gltf = await loader.loadAsync(def.url);
        if (token !== this._token) return null;
        const prep = prepareImported(gltf.scene || gltf, 1.05);
        root = prep.root;
        found = { wheelF: prep.wheelF, wheelR: prep.wheelR, steer: prep.steer };
        root.traverse((o) => {
          if (o.isMesh) o.receiveShadow = true;
        });
      } else {
        const m = buildScooter(def, paint, { shadows: true });
        root = m.group;
        found = { wheelF: m.wheelF, wheelR: m.wheelR, steer: m.steer };
      }
    } catch (e) {
      console.error('[Scootie] Garage konnte das Modell nicht zeigen:', e);
      return null;
    }
    if (token !== this._token) return null;

    this.clearDisplay();
    const holder = new THREE.Group();
    holder.add(root);
    this.display.add(holder);

    if (def.wip) {
      holder.position.y = LIFT;
      this.display.add(this.buildStand(root));
    }
    this.model = root;
    this.wheels = [found.wheelF, found.wheelR].filter(Boolean);
    this.wip = !!def.wip;

    // Kamera auf die Groesse des Modells einstellen
    const bb = new THREE.Box3().setFromObject(this.display);
    const size = bb.getSize(new THREE.Vector3());
    this.target.set(0, Math.max(0.5, bb.min.y + size.y * 0.5), 0);
    this.dist = THREE.MathUtils.clamp(Math.max(size.x, size.z, size.y) * 2.5, 2.6, 4.4);

    this.setStarted(false);
    return { wheels: this.wheels.length, wip: this.wip };
  }

  /* ------------------------------------------------------------- Start */
  setStarted(on) {
    this.started = !!on;
    if (!on) this.throttle = 0;
  }

  /** Was beim Start tatsaechlich reagiert -- richtet sich nach dem Modell. */
  get capabilities() {
    return { wheels: this.wheels.length };
  }

  /* ------------------------------------------------------------ Eingabe */
  enter(overlay) {
    if (this.active) return;
    this.active = true;
    this.overlay = overlay;
    this._down = (e) => {
      if (e.target.closest('.scooter-list, .scooter-detail, .panel-head')) return;
      this.drag = { x: e.clientX, y: e.clientY };
      this.idle = 0;
      overlay.setPointerCapture?.(e.pointerId);
    };
    this._move = (e) => {
      if (!this.drag) return;
      this.yaw -= (e.clientX - this.drag.x) * 0.006;
      this.pitch = THREE.MathUtils.clamp(this.pitch + (e.clientY - this.drag.y) * 0.004, 0.02, 1.25);
      this.drag = { x: e.clientX, y: e.clientY };
      this.idle = 0;
    };
    this._up = () => (this.drag = null);
    this._wheel = (e) => {
      if (e.target.closest('.scooter-list, .scooter-detail')) return;
      this.dist = THREE.MathUtils.clamp(this.dist * (1 + Math.sign(e.deltaY) * 0.08), 1.5, 4.6);
      this.idle = 0;
    };
    this._keyd = (e) => this.keys.add(e.key.toLowerCase());
    this._keyu = (e) => this.keys.delete(e.key.toLowerCase());
    overlay.addEventListener('pointerdown', this._down);
    overlay.addEventListener('pointermove', this._move);
    overlay.addEventListener('pointerup', this._up);
    overlay.addEventListener('pointercancel', this._up);
    overlay.addEventListener('wheel', this._wheel, { passive: true });
    window.addEventListener('keydown', this._keyd);
    window.addEventListener('keyup', this._keyu);
  }

  leave() {
    if (!this.active) return;
    this.active = false;
    const o = this.overlay;
    o.removeEventListener('pointerdown', this._down);
    o.removeEventListener('pointermove', this._move);
    o.removeEventListener('pointerup', this._up);
    o.removeEventListener('pointercancel', this._up);
    o.removeEventListener('wheel', this._wheel);
    window.removeEventListener('keydown', this._keyd);
    window.removeEventListener('keyup', this._keyu);
    this.keys.clear();
    this.drag = null;
    this.setStarted(false);
    this.camera.clearViewOffset();
    this.camera.zoom = 1;
    this.camera.updateProjectionMatrix();
  }

  /* ----------------------------------------------------------- Bild */
  update(dt) {
    // Kamera
    this.idle += dt;
    if (this.idle > 4 && !this.drag) this.yaw += dt * 0.12;
    const cp = Math.cos(this.pitch);
    const pos = new THREE.Vector3(
      this.target.x + Math.sin(this.yaw) * cp * this.dist,
      this.target.y + Math.sin(this.pitch) * this.dist,
      this.target.z + Math.cos(this.yaw) * cp * this.dist
    );
    pos.x = THREE.MathUtils.clamp(pos.x, -ROOM.w / 2 + 0.35, ROOM.w / 2 - 0.35);
    pos.z = THREE.MathUtils.clamp(pos.z, -ROOM.d / 2 + 0.35, ROOM.d / 2 - 0.35);
    pos.y = THREE.MathUtils.clamp(pos.y, 0.2, ROOM.h - 0.3);
    this.camera.position.copy(pos);
    this.camera.lookAt(this.target);
    this.camera.fov = 40;
    this.camera.updateProjectionMatrix();

    /* Das Modell soll in der Mitte des FREIEN Bereichs rechts neben dem
       Panel sitzen und dort hineinpassen. Die Breite des Panels richtet
       sich nach dem Fenster, deshalb wird sie hier gemessen statt geschaetzt. */
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w > 900) {
      const det = document.querySelector('#garage .scooter-detail');
      const left = det ? det.getBoundingClientRect().right : w * 0.5;
      const free = Math.max(260, w - left);
      const shift = left + free / 2 - w / 2;
      this.camera.setViewOffset(w, h, -shift, 0, w, h);
      this.camera.zoom = THREE.MathUtils.clamp((0.92 * free) / (0.46 * w), 0.5, 1.15);
    } else {
      this.camera.clearViewOffset();
      this.camera.zoom = 1;
    }
    this.camera.updateProjectionMatrix();

    // Gas: nur wenn gestartet UND das Modell etwas hat, das sich drehen kann
    const want = this.started && (this.keys.has('w') || this.keys.has('arrowup')) ? 1 : 0;
    this.throttle += (want - this.throttle) * Math.min(1, dt * (want ? 2.2 : 1.1));
    this.spin += this.throttle * 38 * dt;
    for (const wh of this.wheels) wh.rotation.x = this.spin;
  }
}
