import * as THREE from 'three';

export const CAM_MODES = ['chase', 'far', 'first', 'cine', 'side'];

/**
 * Kamerafuehrung. Verfolgerkamera mit Feder, Ego-Perspektive und
 * Cinematic-Modus. Das Sichtfeld oeffnet sich mit dem Tempo — der
 * billigste und wirksamste Trick fuer Geschwindigkeitsgefuehl.
 */
export class CameraRig {
  constructor(camera, opts = {}) {
    this.cam = camera;
    this.mode = 'chase';
    this.baseFov = opts.fov ?? 68;
    this.shakeEnabled = opts.shake !== false;
    this.invertY = opts.invertY ?? false;

    this.yawOff = 0;
    this.pitchOff = 0;
    this.pos = new THREE.Vector3(0, 3, -6);
    this.look = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this._desired = new THREE.Vector3();
    this._focus = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    this._shake = 0;
    this._t = 0;
    this._cineAngle = 0;
    this._fov = this.baseFov;
    this._eye = new THREE.Vector3();
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
    this.fpYaw = 0;
    this.fpPitch = 0;
    this.fpRoll = 0;

    /* Freikamera: eigene Lage, unabhaengig vom Scooter. Sie steht bewusst
       nicht in CAM_MODES — C soll weiter nur die Fahrkameras durchgehen. */
    this.freeYaw = 0;
    this.freePitch = 0;
    this.freeSens = 0.0028;
    this._prevMode = 'chase';
    this._freePos = new THREE.Vector3();
    this._freeVel = new THREE.Vector3();
  }

  get isFree() {
    return this.mode === 'free';
  }

  /**
   * Steigt aus der aktuellen Ansicht heraus in die Freikamera um — ohne
   * Sprung: Position und Blickrichtung werden aus der laufenden Kamera
   * uebernommen.
   */
  enterFree() {
    if (this.mode === 'free') return;
    this._prevMode = this.mode;
    this._freePos.copy(this.cam.position);
    this._freeVel.set(0, 0, 0);
    const e = new THREE.Euler().setFromQuaternion(this.cam.quaternion, 'YXZ');
    this.freeYaw = e.y;
    this.freePitch = e.x;
    this.mode = 'free';
  }

  leaveFree() {
    if (this.mode !== 'free') return this.mode;
    this.setMode(this._prevMode);
    return this.mode;
  }

  setMode(m) {
    this.mode = m;
    this.yawOff = 0;
    this.pitchOff = 0;
    this.fpRoll = 0;
    this.cam.rotation.set(0, 0, 0);
  }
  cycle() {
    const i = CAM_MODES.indexOf(this.mode);
    this.setMode(CAM_MODES[(i + 1) % CAM_MODES.length]);
    return this.mode;
  }

  addShake(amount) {
    this._shake = Math.min(1.5, this._shake + amount);
  }

  update(dt, player, city, input) {
    this._t += dt;
    if (this.mode === 'free') {
      this._updateFree(dt, city, input);
      return;
    }
    const p = player.physics;
    const focus = player.focusPoint(this._focus);
    const speed = p.speed;
    /* Bezugsgroesse bewusst niedrig: Auf einem Scooter fuehlen sich 20 km/h
       schnell an, weil man tief und ungeschuetzt steht. Mit 20 m/s als
       Referenz (72 km/h) passierte im Alltagstempo praktisch nichts. */
    const speed01 = THREE.MathUtils.clamp(speed / 10, 0, 1.3);

    // Freies Umsehen
    const lookGain = 0.9;
    this.yawOff -= (input.lookX || 0) * dt * lookGain;
    this.pitchOff += (input.lookY || 0) * dt * lookGain * (this.invertY ? 1 : -1);
    this.pitchOff = THREE.MathUtils.clamp(this.pitchOff, -0.75, 0.85);
    // langsam zurueck in die Fahrtrichtung
    const back = Math.min(1, dt * (Math.abs(input.lookX || 0) > 0.01 ? 0 : 1.4));
    this.yawOff *= 1 - back;
    this.pitchOff *= 1 - back * 0.7;

    const yaw = p.yaw + this.yawOff;

    if (this.mode === 'first') {
      // Augenposition folgt dem Kopf der Figur
      player.eyePoint(this._eye);
      this.pos.lerp(this._eye, Math.min(1, dt * 22));

      // Blickrichtung wird direkt gebaut statt ueber lookAt — sonst
      // schaukelt sich die Rollachse von Frame zu Frame auf.
      this.fpYaw = p.yaw + this.yawOff - p.steerAngle * 0.28;
      this.fpPitch = this.pitchOff - 0.05 - p.pitch * 0.5;
      const rollTarget = p.roll * 0.3;
      this.fpRoll += (rollTarget - this.fpRoll) * Math.min(1, dt * 7);

      this._fov = THREE.MathUtils.lerp(this._fov, this.baseFov + 6 + speed01 * 17, Math.min(1, dt * 3));
      if (this.shakeEnabled) {
        this._shake = Math.max(0, this._shake - dt * 2.4);
        const amp = this._shake * 0.03 + p.jolt * 0.025;
        if (amp > 0.0005) {
          const tt = this._t * 44;
          this.pos.x += Math.sin(tt * 1.7) * amp;
          this.pos.y += Math.sin(tt * 2.3 + 1.1) * amp;
        }
      }
      this._applyFirstPerson();
      this._finishFov();
      return;
    } else if (this.mode === 'cine') {
      this._cineAngle += dt * 0.22;
      const r = 7.5 + Math.sin(this._t * 0.31) * 2.2;
      this._desired.set(
        focus.x + Math.sin(this._cineAngle) * r,
        focus.y + 1.6 + Math.sin(this._t * 0.4) * 0.9,
        focus.z + Math.cos(this._cineAngle) * r
      );
      this.pos.lerp(this._desired, Math.min(1, dt * 1.6));
      this.look.lerp(focus, Math.min(1, dt * 4));
      this._fov = THREE.MathUtils.lerp(this._fov, this.baseFov - 8, Math.min(1, dt * 2));
      this.cam.rotation.z = 0;
    } else if (this.mode === 'side') {
      /* Seitenansicht zum Testen: haelt Abstand IM RECHTEN WINKEL zur
         Fahrtrichtung statt dahinter — zeigt die Federung im Profil,
         waehrend man faehrt. Kein freies Umsehen (yawOff/pitchOff bleiben
         ungenutzt), sonst dreht sich die Seitenansicht weg. */
      const sideDist = 2.1 - speed01 * 0.3;
      const rx = -Math.cos(p.yaw);
      const rz = Math.sin(p.yaw);
      this._desired.set(focus.x + rx * sideDist, focus.y - 0.55, focus.z + rz * sideDist);
      if (city) {
        const c = city.collide(this._desired.x, this._desired.y, this._desired.z, 0.55);
        if (c.hit) {
          this._desired.x += c.px;
          this._desired.z += c.pz;
        }
        const gh = city.groundHeight(this._desired.x, this._desired.z);
        if (this._desired.y < gh + 0.55) this._desired.y = gh + 0.55;
      }
      const stiff = 1 - Math.pow(0.0009, dt * (2.6 + speed01 * 1.6));
      this.pos.lerp(this._desired, stiff);
      this.look.lerp(focus, Math.min(1, dt * 9));
      this._fov = THREE.MathUtils.lerp(this._fov, this.baseFov, Math.min(1, dt * 3));
      this.cam.rotation.z = 0;
    } else {
      // Verfolgerkamera
      const far = this.mode === 'far';
      /* Tempo entsteht hier, nicht in den Effekten:
         Je tiefer die Kamera und je naeher der Blickpunkt am Boden, desto
         schneller wandert der Untergrund durchs Bild. Bei 1 m Hoehe und 5 m
         Blickweite sind das rund 28 Grad pro Sekunde, bei 0,7 m und 3 m
         schon knapp 55 — doppelt so viel, ohne jeden Filter. */
      const dist = (far ? 5.2 : 2.75) - speed01 * (far ? -1.1 : 0.28) + p.pitch * 0.6;
      /* `height` kommt ZUSAETZLICH zum Blickpunkt (Brusthoehe, 1,05 m).
         Entscheidend fuer den Tempoeindruck ist nicht die Hoehe selbst,
         sondern die Neigung: leicht nach unten geschaut liegt der naechste
         sichtbare Boden nur gut einen Meter vor der Kamera und rauscht mit
         mehreren hundert Grad pro Sekunde durchs Bild. Gleichzeitig sieht
         man den Scooter von schraeg oben statt von der Seite. */
      const height = (far ? 1.6 : 0.55) - speed01 * 0.1 + p.pitch * 0.4 + this.pitchOff * 2.0;
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      this._desired.set(focus.x - fx * dist, focus.y + height, focus.z - fz * dist);

      // Kamera nicht in Waende schieben
      if (city) {
        const c = city.collide(this._desired.x, this._desired.y, this._desired.z, 0.55);
        if (c.hit) {
          this._desired.x += c.px;
          this._desired.z += c.pz;
        }
        const gh = city.groundHeight(this._desired.x, this._desired.z);
        if (this._desired.y < gh + 0.55) this._desired.y = gh + 0.55;
      }

      const stiff = 1 - Math.pow(0.0009, dt * (2.6 + speed01 * 1.6));
      this.pos.lerp(this._desired, stiff);

      // Blickpunkt leicht vorausschauend
      this._tmp.copy(focus);
      this._tmp.x += fx * (1.0 + speed01 * 0.5);
      this._tmp.z += fz * (1.0 + speed01 * 0.5);
      this._tmp.y += -0.25 - speed01 * 0.1 + this.pitchOff * 1.2;
      this.look.lerp(this._tmp, Math.min(1, dt * 9));

      this._fov = THREE.MathUtils.lerp(this._fov, this.baseFov + speed01 * 10 + (p.slip > 0.3 ? 4 : 0), Math.min(1, dt * 3.2));
      this.cam.rotation.z = 0;
    }

    /* Ruckeln.
       Nur noch aus echten Anlaessen: Bordstein, Landung, Rempler. Ein
       dauerhaftes Zittern mit dem Tempo liest sich nicht als Geschwindigkeit,
       sondern als Wackelbild — das Auge kann der Bewegung nicht mehr folgen
       und verliert dadurch sogar den Eindruck von Tempo. */
    if (this.shakeEnabled) {
      this._shake = Math.max(0, this._shake - dt * 2.4);
      const amp = this._shake * 0.05 + p.jolt * 0.035;
      if (amp > 0.0008) {
        const t = this._t * 26; // deutlich langsamer als vorher
        this.pos.x += Math.sin(t * 1.7) * amp;
        this.pos.y += Math.sin(t * 2.3 + 1.1) * amp;
      }
    }

    this.cam.position.copy(this.pos);
    this.cam.rotation.set(0, 0, 0);
    this.cam.lookAt(this.look);
    this._finishFov();
  }

  /**
   * Freies Fliegen. Maus dreht 1:1 (kein dt im Spiel — sonst haengt die
   * Empfindlichkeit an der Bildrate), WASD schiebt entlang der Blickachse.
   * Die Bewegung wird weich abgebremst, damit es nicht hakelig wird.
   */
  _updateFree(dt, city, input) {
    const f = input.fly || { dx: 0, dy: 0, fwd: 0, right: 0, up: 0, speed: 5 };

    this.freeYaw -= f.dx * this.freeSens;
    this.freePitch += f.dy * this.freeSens * (this.invertY ? 1 : -1);
    this.freePitch = THREE.MathUtils.clamp(this.freePitch, -1.53, 1.53);

    // Basis aus der Blickrichtung
    const cy = Math.cos(this.freeYaw);
    const sy = Math.sin(this.freeYaw);
    const cp = Math.cos(this.freePitch);
    const sp = Math.sin(this.freePitch);
    // Kamera schaut nach -Z
    const fx = -sy * cp;
    const fy = sp;
    const fz = -cy * cp;
    const rx = cy;
    const rz = -sy;

    const wish = this._tmp.set(
      fx * f.fwd + rx * f.right,
      fy * f.fwd + f.up,
      fz * f.fwd + rz * f.right
    );
    if (wish.lengthSq() > 1) wish.normalize();
    wish.multiplyScalar(f.speed);

    // weiche Beschleunigung statt harter Sprung
    this._freeVel.lerp(wish, Math.min(1, dt * 12));
    this._freePos.addScaledVector(this._freeVel, dt);

    // nicht unter den Boden fliegen
    if (city) {
      const gh = city.groundHeight(this._freePos.x, this._freePos.z);
      if (this._freePos.y < gh + 0.12) {
        this._freePos.y = gh + 0.12;
        if (this._freeVel.y < 0) this._freeVel.y = 0;
      }
    }

    this.pos.copy(this._freePos);
    this.cam.position.copy(this._freePos);
    this._euler.set(this.freePitch, this.freeYaw, 0, 'YXZ');
    this.cam.quaternion.setFromEuler(this._euler);

    this._fov = THREE.MathUtils.lerp(this._fov, this.baseFov, Math.min(1, dt * 4));
    this._finishFov();
  }

  /**
   * Ego-Ausrichtung aus Gier/Nick/Roll.
   * Die Kamera schaut per Konvention nach -Z, unsere Fahrtrichtung ist +Z —
   * daher die halbe Drehung obendrauf.
   */
  _applyFirstPerson() {
    this._euler.set(this.fpPitch, this.fpYaw + Math.PI, this.fpRoll, 'YXZ');
    this.cam.quaternion.setFromEuler(this._euler);
    this.cam.position.copy(this.pos);
  }

  _finishFov() {
    if (Math.abs(this.cam.fov - this._fov) > 0.01) {
      this.cam.fov = this._fov;
      this.cam.updateProjectionMatrix();
    }
  }

  snap(player) {
    const p = player.physics;
    const focus = player.focusPoint(this._focus);
    this.pos.set(focus.x - Math.sin(p.yaw) * 2.75, focus.y + 0.55, focus.z - Math.cos(p.yaw) * 2.75);
    this.look.copy(focus);
    this.cam.position.copy(this.pos);
    this.cam.lookAt(this.look);
  }
}
