import * as THREE from 'three';
import { buildScooter, prepareImported } from './ScooterBuilder.js';
import { buildRider } from './Rider.js';
import { ScooterPhysics } from '../physics/ScooterPhysics.js';
import { softDisc } from '../world/textures.js';
import { scrapeAngle } from './hitboxes.js';

/* Wie weit die Schwinge maximal ausschlaegt (rad), wenn die Feder ihren
   vollen Federweg durchlaeuft. Rein optisch abgestimmt (das Original hat
   keinen Datenblattwert dafuer) — vorn und hinten drehen wegen der
   unterschiedlichen Schwingengeometrie in entgegengesetzte Richtungen. */
const SUSP_MAX_ANGLE_FRONT = 0.22;
const SUSP_MAX_ANGLE_REAR = 0.3;
const _suspAxis = new THREE.Vector3(1, 0, 0);
const _suspUp = new THREE.Vector3(0, 1, 0);
const _suspRotated = new THREE.Vector3();
const _suspBot = new THREE.Vector3();
const _suspDir = new THREE.Vector3();

/** Bewegt ein per shockBetween() gebautes Federbein-Mesh auf einen neuen
 * unteren Anschlagpunkt, der sich aus der Drehung der Schwinge ergibt —
 * ohne die Geometrie neu aufzubauen (nur Transform: Position, Ausrichtung,
 * Y-Skalierung fuer die Laenge). */
function updateShock(shock, top, botLocal, pivotPos, angle, len0) {
  if (!shock || !len0) return;
  _suspRotated.copy(botLocal).applyAxisAngle(_suspAxis, angle);
  _suspBot.set(0, pivotPos.y + _suspRotated.y, pivotPos.z + _suspRotated.z);
  _suspDir.copy(top).sub(_suspBot);
  const len = _suspDir.length();
  if (len < 1e-5) return;
  shock.position.copy(_suspBot);
  shock.quaternion.setFromUnitVectors(_suspUp, _suspDir.normalize());
  shock.scale.y = len / len0;
}

/**
 * Verbindet Physik, Scootermodell und Fahrerfigur.
 */
export class Player {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.shadows = opts.shadows !== false;
    this.root = new THREE.Group();
    this.root.name = 'player';
    scene.add(this.root);

    this.physics = new ScooterPhysics(
      { brake: 6, grip: 1, mass: 15, wheelbase: 0.9, steerMax: 0.6, wheelR: 0.11, deckH: 0.13, battery: 1, wheelieEase: 0.8, stability: 1 },
      [{ id: 'drive', top: 8, power: 4, drain: 1 }],
      null
    );

    this.model = null;
    this.rider = null;
    this.lightsOn = false;
    this.riderVisible = opts.rider ?? false;

    this._gripL = new THREE.Vector3();
    this._gripR = new THREE.Vector3();
    this._footL = new THREE.Vector3();
    this._footR = new THREE.Vector3();
    this._tmp = new THREE.Vector3();
    // Geglaetteter Wert der Rad-Neigung (siehe update()) -- Strasse/Gehweg
    // kennt nur zwei diskrete Hoehen, der rohe Zielwinkel springt also
    // instantan zwischen 0 und dem vollen Wert. Ungeglaettet sah das wie
    // ein vorgefertigter Sprung aus statt einem freien, fliessenden Kippen.
    this._slopePitch = 0;

    this.buildSpray();
  }

  /* ---------------------------------------------- Scooter setzen */
  setScooter(def, paintColor, imported = null) {
    if (this.rollGroup) {
      this.root.remove(this.rollGroup);
      this.rollGroup = null;
      this.pivot = null;
    }
    if (this.model) {
      this.model.group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
    }


    this.def = def;
    if (imported) {
      const prep = prepareImported(imported.scene || imported, 1.05);
      const g = new THREE.Group();
      g.add(prep.root);
      this.model = {
        group: g,
        steer: prep.steer || null,
        wheelF: prep.wheelF,
        wheelR: prep.wheelR,
        headlight: null,
        materials: {},
        barY: prep.top,
        imported: true,
        gripL: prep.gripL,
        gripR: prep.gripR,
        importDeckH: prep.deckH,
      };
    } else {
      this.model = buildScooter(def, paintColor, { shadows: this.shadows });
    }
    /* Zwei getrennte Drehachsen, beide an der physikalisch richtigen Stelle:

       Neigung  dreht um die Bodenlinie (der Scooter kippt auf seinen Reifen).
       Nicken   dreht um die HINTERE RADACHSE — der Reifen bleibt auf der
                Strasse, die Achse behaelt ihre Hoehe. Ohne das taucht das
                Hinterrad beim Wheelie in den Asphalt. */
    this.wheelbase = this.model.wheelbase ?? def.stats.wheelbase ?? 0.93;
    this.wheelR = def.stats.wheelR ?? 0.127;

    this.rollGroup = new THREE.Group();
    this.root.add(this.rollGroup);

    this.pivot = new THREE.Group();
    this.pivot.position.set(0, this.wheelR, -this.wheelbase / 2);
    this.rollGroup.add(this.pivot);

    this.modelBaseY = -this.wheelR;
    this.model.group.position.set(0, this.modelBaseY, this.wheelbase / 2);
    this.pivot.add(this.model.group);

    this.rider = buildRider({ shadows: this.shadows, accent: paintColor || def.style?.accent || '#b6ff3c' });
    this.rider.root.position.set(0, this.modelBaseY, this.wheelbase / 2);
    this.pivot.add(this.rider.root);
    this.rider.root.visible = this.riderVisible;

    this.physics.setStats(def.stats, def.modes, def.dual);
    if (this.model.headlight) this.model.headlight.intensity = 0;

    // Trefferzonen uebernehmen und Aufsetzwinkel bestimmen
    this.hitboxes = this.model.hitboxes || [];
    this.partNodes = {
      root: this.model.group,
      steer: this.model.steer,
      wheelF: this.model.wheelF,
      wheelR: this.model.wheelR,
    };
    this.applyRemovedParts();

    // Griff- und Fusspositionen im Scooter-Raum bestimmen
    const st = def.style || { barW: 0.55, deckW: 0.2 };
    this.gripOffset = (st.barW ?? 0.55) / 2 - 0.062;
    this.deckW = st.deckW ?? 0.2;
    this.deckH = def.stats.deckH;
  }

  /* ---------------------------------------------- Gischt / Staub */
  buildSpray() {
    const N = 260;
    const pos = new Float32Array(N * 3);
    const life = new Float32Array(N);
    const vel = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) life[i] = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aLife', new THREE.BufferAttribute(life, 1));
    this.sprayData = { pos, life, vel, N, next: 0 };
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTex: { value: softDisc() }, uColor: { value: new THREE.Color(0xcfe0ee) } },
      vertexShader: `
        attribute float aLife;
        varying float vL;
        void main(){
          vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (26.0 + (1.0-aLife)*70.0) * (12.0 / max(1.0,-mv.z));
          vL = aLife;
        }`,
      fragmentShader: `
        uniform sampler2D uTex; uniform vec3 uColor; varying float vL;
        void main(){
          if (vL <= 0.0) discard;
          float a = texture2D(uTex, gl_PointCoord).a * vL * 0.55;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor, a);
        }`,
    });
    this.spray = new THREE.Points(g, m);
    this.spray.frustumCulled = false;
    this.spray.renderOrder = 5;
    this.scene.add(this.spray);
  }

  emitSpray(x, y, z, vx, vy, vz) {
    const d = this.sprayData;
    const i = d.next;
    d.next = (d.next + 1) % d.N;
    d.pos[i * 3] = x;
    d.pos[i * 3 + 1] = y;
    d.pos[i * 3 + 2] = z;
    d.vel[i * 3] = vx;
    d.vel[i * 3 + 1] = vy;
    d.vel[i * 3 + 2] = vz;
    d.life[i] = 1;
  }

  updateSpray(dt) {
    const d = this.sprayData;
    for (let i = 0; i < d.N; i++) {
      if (d.life[i] <= 0) continue;
      d.life[i] -= dt * 1.9;
      d.pos[i * 3] += d.vel[i * 3] * dt;
      d.pos[i * 3 + 1] += d.vel[i * 3 + 1] * dt;
      d.pos[i * 3 + 2] += d.vel[i * 3 + 2] * dt;
      d.vel[i * 3 + 1] -= 9 * dt;
    }
    this.spray.geometry.attributes.position.needsUpdate = true;
    this.spray.geometry.attributes.aLife.needsUpdate = true;
  }

  /* ---------------------------------------------- Frame */
  update(dt, input, city, env) {
    const p = this.physics;
    p.update(dt, input, city, env);

    const m = this.model;
    if (!m) return;

    // Wurzeltransform
    this.root.position.copy(p.pos);
    this.root.rotation.set(0, p.yaw, 0);

    const crashLean = p.crashed ? p.crashRoll * THREE.MathUtils.clamp(1.6 - p.crashTimer, 0, 1) : 0;
    let pitchX = -p.pitch;
    /* Chassis-Neigung aus den zwei echten Radkontaktpunkten (ScooterPhysics
       sample sie mit dem echten Radstand ab, nicht mit einem beliebigen
       Fenster) -- dadurch stimmt der Winkel automatisch sowohl auf Rampen
       als auch beim "Spagat" ueber eine Kante (Vorderrad auf dem
       Bordstein, Hinterrad noch auf der Strasse): der Roller steht dann
       frei in genau dem Winkel, den die beiden Radhoehen hergeben, statt
       stur gerade zu bleiben. Die alte Abtastung mit festem 1,2m-Fenster
       (city.surfaceNormal) unterschied nicht zwischen einer echten Rampe
       und einer scharfen Stufe und log deshalb bei jedem Bordstein. */
    let slopeTarget = 0;
    if (p.onGround && p._ghFront != null && p._ghRear != null && p.s.wheelbase) {
      // Steht das Vorderrad hoeher (Bordstein, Rampe hoch), muss die Nase
      // sichtbar HOCH gehen -- das ist NEGATIVES pitchX (siehe "Nase hebt
      // sich" bei p.pitch oben, hier fest an derselben Konvention
      // ausgerichtet und tatsaechlich verifiziert, nicht nur vermutet).
      slopeTarget = THREE.MathUtils.clamp(Math.atan2(p._ghRear - p._ghFront, p.s.wheelbase), -0.5, 0.5);
    }
    /* Geglaettet statt roh uebernommen: Strasse/Gehweg kennt nur zwei
       diskrete Hoehen, der Zielwinkel springt also instantan zwischen 0 und
       vollem Wert, sobald ein Rad die Kante quert. Ungeglaettet sah das wie
       ein vorgefertigter Sprung aus -- mit dieser Angleichung kippt der
       Roller sichtbar und fliessend rein/raus, bleibt aber weiterhin ein
       freier, aus den echten Radhoehen berechneter Wert (keine feste
       Animation). ~0.17s bis 63% Annaeherung. */
    this._slopePitch += (slopeTarget - this._slopePitch) * Math.min(1, dt * 6);
    pitchX += this._slopePitch;
    this.rollGroup.rotation.z = p.roll + crashLean;
    this.pivot.rotation.x = pitchX;

    // Der alte Sinus-Ruck-Hack ist raus: Bordsteine werden jetzt von der
    // echten Radaufhaengung unten (siehe Federung weiter unten) abgefedert,
    // nicht mehr durch ein Wackeln des ganzen Modells vorgetaeuscht — das
    // uebertoente die viel sanftere Schwingenbewegung und wirkte hakelig.
    // Der eigentliche Federweg-Ausgleich (Chassis sackt mit ab) kommt weiter
    // unten, sobald die Federkennwerte des Scooters bekannt sind.
    m.group.position.y = this.modelBaseY;

    // Raeder / Lenkung
    if (m.wheelF) m.wheelF.rotation.x = p.wheelSpin;
    if (m.wheelR) m.wheelR.rotation.x = p.wheelSpin;
    // Drehung um +Y schwenkt das Vorderrad nach LINKS (siehe Achsennotiz in
    // ScooterPhysics), positiver Lenkwinkel meint rechts -> Minus.
    if (m.steer) m.steer.rotation.y = -p.steerAngle;

    // Federung: Schwingen-Drehpunkt aus der tatsaechlichen Einfederung
    // (Physik, siehe ScooterPhysics._updateSuspension), nicht aus der
    // Situation (Wheelie/Landung) geskriptet. Vorn und hinten drehen aus
    // Geometriegruenden in entgegengesetzte Richtungen fuer "Einfedern".
    if (m.suspension && p.s.suspension) {
      const susp = p.s.suspension;
      const travelF = susp.travelFrontM || 0;
      const travelR = susp.travelRearM || 0;
      /* Obergrenze 1.25 statt 1 -- passend zum harten Anschlag in
         ScooterPhysics._stepCorner (travel*1.25). Bei weichen Federn (z.B.
         G4-Heck unter Wheelie-Dauerlast) haengt die Feder oft dauerhaft
         oberhalb von 100% Federweg im weichen Puffer und schwingt dort noch
         leicht -- mit Deckel bei 1 fror die Schwinge dann sichtbar exakt
         am Maximalwinkel ein, obwohl die Physik dahinter noch lebte. */
      const fFracRaw = travelF > 0 ? THREE.MathUtils.clamp(p.frontSusp / travelF, 0, 1.25) : 0;
      const rFracRaw = travelR > 0 ? THREE.MathUtils.clamp(p.rearSusp / travelR, 0, 1.25) : 0;
      /* Der Gummipuffer jenseits von 100% Federweg ist in _stepCorner
         bewusst extrem hart (effektiv ~15x Federhaerte) -- selbst ein
         extremer, lange gehaltener Wheelie druckt die Feder real nur auf
         etwa 107-109% (durchgerechnet: Ueberlast/effektive Haerte). 1:1 auf
         den Winkel uebertragen war das die ganze Zeit da, aber unter der
         Wahrnehmungsschwelle -- sah weiterhin komplett starr aus, obwohl
         der Deckel schon bei 1.25 lag statt 1. Rein optisch (KEINE
         Rueckwirkung auf Federweg/-haerte) wird nur dieser winzige
         Ueberhang staerker gespreizt, damit Dauerlast wie ein Wheelie
         sichtbar tiefer einsackt. Unterhalb 100% (normales Fahren, Bordstein)
         bleibt die Zuordnung exakt 1:1 wie zuvor. */
      const OVERLOAD_VISUAL_GAIN = 6;
      const fFrac = fFracRaw <= 1 ? fFracRaw : 1 + (fFracRaw - 1) * OVERLOAD_VISUAL_GAIN;
      const rFrac = rFracRaw <= 1 ? rFracRaw : 1 + (rFracRaw - 1) * OVERLOAD_VISUAL_GAIN;
      // Optionaler Ruhewinkel-Zuschlag pro Modell (z.B. G4: steilere
      // Schwingen-Grundstellung, rein optisch) -- addiert sich auf den
      // animierten Einfederungswinkel drauf, 0 wenn nicht gesetzt.
      const restTilt = m.restSwingAngle || { front: 0, rear: 0 };
      const fAngle = -SUSP_MAX_ANGLE_FRONT * fFrac + restTilt.front;
      /* Nachgerechnet statt geraten: das Rad haengt lokal bei (y=-0.023,
         z=-0.185) relativ zum Drehpunkt. Eine Drehung um +winkel verschiebt
         y um +0.185*sin(winkel) — also nach OBEN, Richtung Rahmen, das ist
         Einfedern. Mein voriger Vorzeichenwechsel war falsch (liess das Rad
         beim Einfedern nach unten sacken statt hochzuziehen) — das war die
         Ursache fuer den "Deck und Schwinge verschmelzen"-Effekt bei grossem
         Winkel: nicht die Richtung war falsch, der Winkel war nur zu gross. */
      const rAngle = SUSP_MAX_ANGLE_REAR * rFrac + restTilt.rear;
      const fs = m.suspension.front;
      const rs = m.suspension.rear;
      fs.pivot.rotation.x = fAngle;
      rs.pivot.rotation.x = rAngle;
      updateShock(fs.shock, fs.shockTop, fs.shockBotLocal, fs.pivot.position, fAngle, fs.shockLen0);
      updateShock(rs.shock, rs.shockTop, rs.shockBotLocal, rs.pivot.position, rAngle, rs.shockLen0);

      /* Karosserie haengt sichtbar hinter den Raedern nach: chassisRefY ist
         eine langsam nachgezogene Kopie von physics.pos.y (siehe
         ScooterPhysics) -- die Raeder/Wurzel bleiben exakt am Boden
         (pos.y), aber diese Referenz braucht ein paar Zehntelsekunden zum
         Aufholen. Die Differenz ist genau die sichtbare "Karosserie haengt
         relativ zu den bodenfolgenden Raedern nach"-Bewegung: springt
         pos.y ueber eine Kante, zeigt sich das hier deutlich, klingt dann
         sichtbar ab -- ohne dass je ein Rad im Boden verschwindet. */
      const frameDrop = THREE.MathUtils.clamp(p.chassisRefY - p.pos.y, -0.12, 0.12);
      m.group.position.y = this.modelBaseY + frameDrop;
    }

    // Licht
    if (m.headlight) {
      const want = this.lightsOn ? 150 : 0;
      m.headlight.intensity += (want - m.headlight.intensity) * Math.min(1, dt * 8);
      if (m.materials.lightW) m.materials.lightW.emissiveIntensity = this.lightsOn ? 2.6 : 0.0;
      if (m.materials.led) m.materials.led.emissiveIntensity = this.lightsOn ? 2.2 : 0.0;
      if (m.materials.lightR) m.materials.lightR.emissiveIntensity = 0.5 + (input.brake > 0.05 ? 2.4 : 0) + (this.lightsOn ? 0.9 : 0);
      if (m.materials.display) m.materials.display.emissiveIntensity = 0.7 + Math.abs(Math.sin(performance.now() * 0.001)) * 0.15;
    }

    // Fahrerfigur (ausgeblendet = auch nicht rechnen)
    if (this.rider && this.riderVisible) {
      this.root.updateMatrixWorld(true);
      const toLocal = (obj, x, y, z, out) => {
        out.set(x, y, z);
        obj.localToWorld(out);
        this.rider.root.worldToLocal(out);
        return out;
      };
      let deckH = this.deckH;
      if (m.imported) {
        // Griffe aus dem importierten Modell (oder aus dessen Silhouette)
        if (m.steer) {
          toLocal(m.steer, m.gripL.x, m.gripL.y, m.gripL.z, this._gripL);
          toLocal(m.steer, m.gripR.x, m.gripR.y, m.gripR.z, this._gripR);
        } else {
          this._gripL.copy(m.gripL);
          this._gripR.copy(m.gripR);
        }
        deckH = m.importDeckH;
      } else {
        const gx = m.gripX ?? this.gripOffset;
        const by = m.barLocalY ?? m.barY;
        toLocal(m.steer, -gx, by, 0, this._gripL);
        toLocal(m.steer, gx, by, 0, this._gripR);
      }

      const dW = this.deckW;
      this._footL.set(-dW * 0.22, deckH + 0.012, 0.07);
      this._footR.set(dW * 0.22, deckH + 0.012, -0.2);

      const sp01 = THREE.MathUtils.clamp(p.speed / Math.max(4, p.modeTop), 0, 1);
      this.rider.update(dt, {
        gripL: this._gripL,
        gripR: this._gripR,
        footL: this._footL,
        footR: this._footR,
        speed01: sp01,
        lean: p.roll,
        wheelie: THREE.MathUtils.clamp(p.pitch / 0.9, 0, 1),
        crouch: THREE.MathUtils.clamp(p.jolt * 1.2 + (input.brake > 0.5 ? 0.3 : 0) + (p.airTime > 0.1 ? 0.35 : 0), 0, 1),
        look: -input.steer * 0.4,
        footAngL: 0,
        footAngR: 0.25,
      });
    }

    // Gischt bei Nässe / Drift
    const spd = p.speed;
    if (p.onGround && spd > 2.5) {
      const wetAmt = env.wet ?? 0;
      const rate = wetAmt * 26 + p.slip * 20;
      this._sprayAcc = (this._sprayAcc || 0) + rate * dt;
      while (this._sprayAcc > 1) {
        this._sprayAcc -= 1;
        const back = -this.def.stats.wheelbase / 2;
        const wx = p.pos.x + Math.sin(p.yaw) * back;
        const wz = p.pos.z + Math.cos(p.yaw) * back;
        this.emitSpray(
          wx + (Math.random() - 0.5) * 0.2,
          p.pos.y + 0.05,
          wz + (Math.random() - 0.5) * 0.2,
          -Math.sin(p.yaw) * spd * 0.32 + (Math.random() - 0.5) * 1.6,
          1.1 + Math.random() * 1.4,
          -Math.cos(p.yaw) * spd * 0.32 + (Math.random() - 0.5) * 1.6
        );
      }
    }
    this.updateSpray(dt);
  }

  /**
   * Abnehmbare Teile ein-/ausblenden und die Trefferzonen anpassen.
   * Der Aufsetzwinkel wird neu berechnet — ohne Schutzblech geht der
   * Scooter beim Wheelie deutlich weiter hoch.
   */
  applyRemovedParts(removed = this.removedParts || {}) {
    this.removedParts = removed;
    if (!this.model) return;
    const parts = this.model.parts || {};
    for (const [id, node] of Object.entries(parts)) {
      node.visible = !removed[id];
    }
    const sc = scrapeAngle(this.hitboxes || [], -this.wheelbase / 2, this.wheelR, removed);
    this.scrapeInfo = sc;
    this.physics.setScrape(sc.angle, sc.part);
  }

  /** Liste der abnehmbaren Teile fuer die Garage. */
  get removableParts() {
    return (this.hitboxes || []).filter((b) => b.removable).map((b) => b.id);
  }

  setLights(on) {
    this.lightsOn = on;
  }

  /** Fahrerfigur ein-/ausblenden (Einstellungen -> Spiel). */
  setRiderVisible(v) {
    this.riderVisible = v;
    if (this.rider) this.rider.root.visible = v;
  }

  /** Punkt, dem die Kamera folgt (Brusthoehe). Nutzt bewusst die geglaettete
   * chassisRefY statt physics.pos.y direkt -- sonst holt die Kamera die neue,
   * absichtlich weiche Federungsbewegung sofort wieder ein und man sieht sie
   * am Bildschirm praktisch nicht mehr. Das sichtbare Chassis (this.root)
   * benutzt weiterhin physics.pos.y direkt, mit voller Federbewegung. */
  focusPoint(out = new THREE.Vector3()) {
    return out.set(this.physics.pos.x, this.physics.chassisRefY + 1.05, this.physics.pos.z);
  }

  /**
   * Augenposition fuer die Ego-Sicht — folgt dem echten Kopf der Figur,
   * damit Hocken und Wheelie mitgehen.
   */
  eyePoint(out = new THREE.Vector3()) {
    const p = this.physics;
    // Bewusst NICHT an den Kopf gekoppelt: bei Tempo neigt sich der Rumpf
    // stark nach vorne, die Kamera wuerde mit ins Cockpit tauchen.
    const crouch = this.rider ? this.rider._crouch : 0;
    const h = 1.47 - crouch * 0.13 - p.pitch * 0.07;
    return out.set(
      p.pos.x + Math.sin(p.yaw) * 0.04,
      p.pos.y + h,
      p.pos.z + Math.cos(p.yaw) * 0.04
    );
  }

  /** Kopf in der Ego-Sicht ausblenden (sonst schaut man von innen in den Helm). */
  /**
   * Ego-Sicht: Oberkoerper und Oberarme verschwinden.
   * Uebrig bleiben Unterarme, Haende, Beine und der Scooter — genau das,
   * was man von den eigenen Augen aus auch sehen wuerde.
   */
  setHeadVisible(v) {
    if (!this.rider || !this.riderVisible) return;
    this.rider.torso.visible = v;
    this.rider.setUpperArmsVisible(v);
  }
}
