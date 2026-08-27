import * as THREE from 'three';
import { drivePoint, packVoltage, regenPoint, overrunPoint } from '../entities/techModel.js';

/**
 * Halb-realistische E-Scooter-Fahrphysik.
 *
 * Modell: Einspurmodell (Fahrrad-Modell) mit
 *  - Motorkennlinie mit Drehmomentabfall zur Hoechstgeschwindigkeit
 *  - Luft- und Rollwiderstand
 *  - seitlicher Reibgrenze (darueber rutscht es -> Drift)
 *  - Wheelie als eigener Freiheitsgrad mit Balance und Sturzgrenze
 *  - Bordsteinen, Treppen und Rampen ueber die Bodenabfrage der Stadt
 */

const G = 9.81;
const GRAVITY = 19.5; // etwas kraeftiger als echt, fuehlt sich in Spielen besser an
const G_REAL = 9.81;  // fuer Hangabtrieb zaehlt die echte Erdbeschleunigung
const WHEELIE_GRAVITY = 3.0; // Rueckstellmoment bei waagerechtem Scooter
/* Wie weit man ueber den Aufsetzwinkel hinaus kommt, bevor das schleifende
   Teil haengenbleibt und einen umreisst (rad, knapp 8 Grad). */
const SCRAPE_LIMIT = 0.14;
/* Jenseits davon liegt der Schwerpunkt hinter der Achse und keine
   Gewichtsverlagerung holt den Scooter noch zurueck (rad, exakt 100 Grad). */
const TIP_OVER = 1.745;
/* Wie tief die Bodenhoehe unter der aktuellen Position abfallen darf, ohne
   dass der Scooter den Bodenkontakt verliert (Bordstein runter, einzelne
   Stufe). Groesser als 0.03, damit ein normaler Bordstein (CURB_H) als
   Stufe-runter-Ruck behandelt wird statt als kurzer Falltakt, bei dem die
   Federung mangels Last komplett entspannt und die ganze Kante "weggleitet"
   wirkt. Eine ganze Treppe oder Kante bleibt weiterhin echtes Airtime. */
const STEP_DOWN_TOLERANCE = 0.22;

export const SURFACE_GRIP = {
  road: 1.0,
  walk: 0.94,
  plaza: 0.96,
  stairs: 0.7,
  grass: 0.62,
};

export class ScooterPhysics {
  constructor(stats, modes, dual) {
    this.modeIndex = 0;
    this.dual = false;
    this.scrapePitch = Infinity;
    this.scrapePart = null;
    this.setStats(stats, modes, dual);
    this.reset(new THREE.Vector3(0, 0, 0), 0);

    this.events = [];
    this._col = { px: 0, pz: 0, nx: 0, nz: 0, hit: false, hard: false };
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._normal = new THREE.Vector3(0, 1, 0);
  }

  /**
   * @param stats  Fahrwerte des Scooters
   * @param modes  Fahrstufen (Walk/Eco/Drive/Sport ...)
   * @param dual   Zweitmotor-Kennwerte oder null
   */
  setStats(stats, modes = null, dual = null) {
    const prevId = this.modes ? this.mode.id : null;
    this.s = { ...stats };
    this.modes = modes || this.modes || [{ id: 'drive', top: 8, power: 4, drain: 1 }];
    this.dualSpec = dual || null;
    // Beim Scooterwechsel dieselbe Stufe behalten, sonst mit 'Drive' anfangen.
    // Scooter ohne 'Drive' (z.B. G2/G4 mit nur Eco/Sport/Race) fallen auf
    // 'Sport' zurueck -- eine mittlere, nicht die schnellste Stufe als Start.
    let idx = this.modes.findIndex((m) => m.id === (prevId || 'drive'));
    if (idx < 0) idx = this.modes.findIndex((m) => m.id === 'sport');
    this.modeIndex = idx >= 0 ? idx : Math.min(2, this.modes.length - 1);
    if (!this.dualSpec) this.dual = false;
    this.maxPitch = 1.55;
    this.control = 1;   // wie viel Balance-Autoritaet noch da ist
    // Telemetrie fuer die Entwickler-Anzeige
    this.axleW = 0;
    this.driveN = 0;
    this.noLoadV = 0;
    this.phaseA = 0;
    this.duty = 0;
    this.copperW = 0;
    // Reglerzustand: Iststrom, dessen Aenderungsrate, Welligkeitsphase
    this.ctrlI = 0;
    this.ctrlIv = 0;
    this._rip = 0;
    this.polV = 0;
    this.slopeAcc = 0;
    this.regenW = 0;
    this.regenA = 0;
    this.overrunN = 0;
  }

  get mode() {
    return this.modes[this.modeIndex];
  }
  get modeId() {
    return this.mode.id;
  }
  /** Hoechstgeschwindigkeit der aktuellen Stufe, Zweitmotor eingerechnet. */
  get modeTop() {
    const md = this.mode;
    if (md.uncapped) {
      // Keine Tempogrenze: was der Antrieb bei diesem Ladestand hergibt
      return (this.s.derived?.topFullKmh ?? 50) / 3.6;
    }
    if (!this.dual || !this.dualSpec) return md.top;
    const share = this.frontContact ?? 1;
    return md.top * (1 + (this.dualSpec.topMul - 1) * share);
  }

  /** @param dir +1 hoch, -1 runter. Liefert true, wenn sich etwas geaendert hat. */
  shiftMode(dir) {
    const next = Math.max(0, Math.min(this.modes.length - 1, this.modeIndex + dir));
    if (next === this.modeIndex) return false;
    this.modeIndex = next;
    this.emit('mode', this.modes[next].id);
    return true;
  }

  /**
   * Ab welchem Nickwinkel setzt hinten etwas auf.
   * Kommt aus der Geometrie der Trefferzonen, nicht aus einer Konstante —
   * baut man das Schutzblech ab, verschiebt sich der Wert von selbst.
   */
  setScrape(angle, part) {
    this.scrapePitch = Number.isFinite(angle) ? angle : Infinity;
    this.scrapePart = part || null;
  }

  toggleDual() {
    if (!this.dualSpec) {
      this.emit('noDual');
      return false;
    }
    this.dual = !this.dual;
    this.emit('dual', this.dual);
    return true;
  }

  reset(pos, yaw = 0) {
    this.pos = pos.clone();
    this.vel = new THREE.Vector3();
    this.yaw = yaw;
    this.pitch = 0;
    this.pitchVel = 0;
    this.roll = 0;
    this.rollTarget = 0;
    this.steerAngle = 0;
    this.wheelSpin = 0;
    this.onGround = true;
    this.airTime = 0;
    this.lastAirTime = 0;
    this.wheelieTime = 0;
    this.crashed = false;
    this.crashTimer = 0;
    this.crashRoll = 0;
    this.crashBack = false;
    this.battery = 1;
    this.ctrlI = 0;
    this.ctrlIv = 0;
    this.polV = 0;
    this.slip = 0;
    this.surface = 'road';
    this.onRamp = false;
    this.groundNormal = new THREE.Vector3(0, 1, 0);
    this._rampClimbRate = 0;
    this._prevGh = null;
    this._bumpCd = 0;
    this.jolt = 0;
    this.lastSafe = pos.clone();
    this.lastSafeYaw = yaw;
    this.impact = 0;
    this.distance = 0;
    this.topSpeedSeen = 0;
    this._topFlag = false;
    this.frontContact = 1;
    this._frontContactPrev = 1;
    this.dualActive = false;
    this._backPrev = false;
    this._fwdPrev = false;
    this.scraping = false;
    this._scrapeT = 0;
    this.scrapeWear = 0;
    this.motorW = 0;
    this.motorA = 0;
    this.packV = 0;
    // Federung: Einfederweg in Metern, 0 = ganz ausgefedert
    this.frontSusp = 0;
    this.rearSusp = 0;
    this.frontSuspVel = 0;
    this.rearSuspVel = 0;
    /* Langsam geglaettete Kopie von pos.y (das Chassis selbst bleibt exakt
       am Boden, siehe update()). Wird fuer zwei rein visuelle Zwecke
       benutzt, beide in Player.js: Kamera-Fokus (haengt sonst 1:1 an jeder
       Bordsteinkante) und der sichtbare Karosserie-Versatz (die Illusion,
       dass das Chassis relativ zu den bodenfolgenden Raedern nachschwingt,
       ohne dass die Raeder je vom Boden abheben oder hineinclippen). */
    this.chassisRefY = pos.y;
    // Boden-/Radhoehe je Ecke, aus dem Chassis-Hub oben -- speist als
    // zusaetzliche Kraft in die Schwingen-Federung ein (siehe
    // _updateSuspension), damit die Schwinge auf die tatsaechliche
    // Rad-Boden-Luecke reagiert, nicht nur auf Lastverlagerung.
    this._ghFront = null;
    this._ghRear = null;
    // Geglaettete Rad-Boden-Luecke (siehe _updateSuspension) -- verhindert,
    // dass die Schwingen-Kraft in einem einzigen Frame schlagartig einsetzt.
    this._gapFrontSmooth = 0;
    this._gapRearSmooth = 0;
  }

  get speed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }
  get speedKmh() {
    return this.speed * 3.6;
  }

  emit(type, value) {
    this.events.push({ type, value });
  }

  crash(reason) {
    if (this.crashed) return;
    this.crashed = true;
    this.crashTimer = 1.5;
    // Ueberschlag nach hinten kippt weiter nach hinten, nicht zur Seite
    this.crashBack = reason === 'wheelie' || reason === 'scrape';
    this.crashRoll = this.crashBack
      ? (Math.random() - 0.5) * 0.5
      : (Math.random() < 0.5 ? -1 : 1) * (0.9 + Math.random() * 0.5);
    if (!this.crashBack) this.pitchVel = 0;
    this.emit('crash', reason);
  }

  /**
   * Federung: ein Feder-Daempfer-System pro Rad, angetrieben von der
   * tatsaechlichen Radlast statt von einer Situation ("wheelie => federe").
   * Radlast = statischer Anteil (Gewichtsverteilung) + Lastverlagerung durch
   * Laengsbeschleunigung (Bremsen wirft Gewicht nach vorn, Beschleunigen
   * nach hinten) + Lastverlagerung durch die Nickrate beim Wheelie (schnelles
   * Hochziehen wirft Gewicht nach hinten, schnelles Absenken/Landen nach
   * vorn — daher "tanzt" die richtige Feder mit, nicht beide gleich) + ein
   * Stoss-Anteil aus `jolt` (Bordstein/Sprunglandung mit ganzem Roller in
   * der Luft, schon an anderer Stelle berechnet). Jeder Scooter federt
   * anders, weil `susp` direkt aus seinen eigenen Federkennwerten kommt —
   * Scooter ohne diese Werte bleiben starr (kein Fudge-Default, der was
   * vortaeuscht, das der Scooter gar nicht hat).
   */
  _updateSuspension(dt, aLong, s) {
    const susp = s.suspension;
    if (!susp) {
      this.frontSusp = 0;
      this.rearSusp = 0;
      return;
    }
    const mTotal = s.mTotal;
    const wb = s.wheelbase;
    const transfer = (mTotal * aLong * susp.cgHeightM) / wb;
    /* Nickrate: positives pitchVel = Nase hebt sich (Wheelie hochziehen) ->
       Gewicht wandert nach hinten. Negatives pitchVel = Nase senkt sich
       (Landung) -> Gewicht wandert nach vorn. Skaliert direkt mit der
       Wucht der Bewegung, nicht mit dem gehaltenen Winkel — ein sachtes
       Absenken zeigt kaum etwas, ein hartes Aufsetzen deutlich mehr. */
    const pitchTransfer = mTotal * G_REAL * susp.cgHeightM * this.pitchVel * 0.16;
    /* Gehaltener Wheelie-Winkel selbst (nicht nur seine Aenderungsrate):
       beim Wheelie steht der Fahrer auf der Fussstuetze hinten ueber dem
       Hinterrad — der Schwerpunkt wandert mit steigendem Pitch tatsaechlich
       weiter nach hinten, nicht nur kurz beim Anreissen. Ohne diesen Anteil
       federte die Hinterfeder beim GEHALTENEN Wheelie nur so tief ein wie
       im Stand, obwohl da spuerbar mehr Last drauf ist. */
    const pitchStatic = mTotal * G_REAL * susp.cgHeightM * Math.sin(THREE.MathUtils.clamp(this.pitch, -0.3, 1.4)) * 1.9;
    const totalTransfer = transfer + pitchTransfer + pitchStatic;
    /* In der Luft (beide Raeder ohne Bodenkontakt) draengt keine Radlast
       mehr gegen die Feder — sie zieht sich zurueck in Richtung Ruhelage,
       genau wie bei einem Sprung in echt. Ohne diese Sperre "federte" das
       Modell vorher aus der reinen Nickrate heraus munter weiter, obwohl
       gar kein Rad den Boden beruehrte — sichtbar unsinnig beim Sprung.
       Beim Wheelie bleibt das Hinterrad am Boden (onGround bleibt wahr),
       das bremst diese Sperre also nicht aus. */
    const groundFactor = this.onGround ? 1 : 0;
    const frontLoad = Math.max(0, susp.frontWeightFrac * mTotal * G_REAL - totalTransfer) * groundFactor;
    const rearLoad = Math.max(0, (1 - susp.frontWeightFrac) * mTotal * G_REAL + totalTransfer) * groundFactor;

    // Stoss aus Landung/Bordstein: kurzer Kraftstoss auf beide Federn,
    // vorn etwas staerker (trifft bei Vorwaertsfahrt meist zuerst).
    const bump = this.jolt * mTotal * G_REAL * 1.8;

    /* Echte Rad-Boden-Luecke als zusaetzliche Kraft: ghFront/ghRear ist die
       tatsaechliche Bodenhoehe unterm Rad (kinematisch, das Rad klebt immer
       am Boden), pos.y ist das gedaempfte Chassis (siehe update() weiter
       oben). Steht das Rad gerade hoeher als das Chassis (Bordstein,
       Treppe), MUSS die Feder genau um diese Luecke einfedern -- das ist
       die eigentliche, groesste Federbewegung. Ohne das reagierte die
       Schwinge nur auf Lastverlagerung/Stoss, kaum auf die Kante selbst,
       und man sah den ganzen Roller als starren Klotz auf und ab schweben
       statt die Feder arbeiten zu sehen. */
    // Gedeckelt knapp ueber dem sichtbaren Federweg (nicht bei 1.4x wie
    // vorher): die Schwingen-Animation saettigt optisch eh bei 100% Federweg
    // (fFrac in Player.js), alles darueber ist unsichtbarer Ueberhang.
    // Kombiniert mit Lastuebertragung und Stoss-Impuls trieb der hohe
    // Deckel die Feder trotz staerkerem Gummipuffer regelmaessig bis an
    // den harten 1.25x-Anschlag -- fuehlte sich dann trotzdem nach einem
    // kleinen Ruck an, obwohl visuell laengst nichts mehr dazukam.
    const gapFrontRaw = this._ghFront != null
      ? THREE.MathUtils.clamp(this._ghFront - this.pos.y, 0, susp.travelFrontM * 1.05) : 0;
    const gapRearRaw = this._ghRear != null
      ? THREE.MathUtils.clamp(this._ghRear - this.pos.y, 0, susp.travelRearM * 1.05) : 0;
    /* Geglaettet statt roh -- Strasse/Gehweg kennt nur zwei diskrete Hoehen,
       die Luecke springt also in EINEM Frame von 0 auf ihren vollen Wert,
       sobald der Abtastpunkt die Kante quert. Ungeglaettet hiess das: die
       Kraft auf die Feder setzt schlagartig ein, statt anzuschwellen --
       fuehlte sich beim Hochfahren ruckartig an (bergab passiert das
       nicht, dort ist die Luecke ja negativ und wird auf 0 gekappt, es
       wirkt also nur die sowieso schon sanfte Last-Entspannung). Gleiche
       ~0,1s-Angleichung wie beim Neigungswinkel in Player.js. */
    this._gapFrontSmooth += (gapFrontRaw - this._gapFrontSmooth) * Math.min(1, dt * 10);
    this._gapRearSmooth += (gapRearRaw - this._gapRearSmooth) * Math.min(1, dt * 10);
    const gapLoadFront = this._gapFrontSmooth * susp.springRateFrontNpm;
    const gapLoadRear = this._gapRearSmooth * susp.springRateRearNpm;

    this._stepCorner('front', dt, frontLoad + bump * 0.55 + gapLoadFront, susp.travelFrontM, susp.springRateFrontNpm, susp.damperFrontNspm, susp.frontWeightFrac * mTotal);
    this._stepCorner('rear', dt, rearLoad + bump * 0.45 + gapLoadRear, susp.travelRearM, susp.springRateRearNpm, susp.damperRearNspm, (1 - susp.frontWeightFrac) * mTotal);
  }

  _stepCorner(which, dt, load, travel, k, c, cornerMass) {
    const xKey = which === 'front' ? 'frontSusp' : 'rearSusp';
    const vKey = which === 'front' ? 'frontSuspVel' : 'rearSuspVel';
    let x = this[xKey];
    let v = this[vKey];
    const m = Math.max(1, cornerMass);
    let force = load - k * x - c * v;
    /* Anschlag statt Wand: statt bei Erreichen des Federwegs die
       Geschwindigkeit hart zu kappen (fuehlte sich wie ein Klacks an),
       druecken wir progressiv staerker dagegen — wie ein Gummipuffer.
       Federt dadurch spuerbar ab statt abrupt zu stoppen, bleibt aber
       innerhalb weniger mm vom eigentlichen Federweg. */
    // Deutlich staerker als vorher (6x) -- seit die Radluecke direkt hier
    // reindrueckt (siehe _updateSuspension), landet die Feder bei einem
    // Bordstein oft nahe am harten 1,25x-Anschlag; ohne mehr Gegendruck
    // hier fuehlte sich das trotz "Gummipuffer" noch nach einem kleinen
    // Ruck an. Die sichtbare Schwingen-Animation ist bei 1.0x Federweg
    // eh schon gedeckelt (fFrac in Player.js), der Puffer betrifft nur den
    // unsichtbaren Ueberhang, also kein Verlust an sichtbarer Bewegung.
    if (x > travel) {
      /* Die Extra-Haerte (14x) hebt die effektive Federkonstante dort auf
         ~15x an -- mit der GLEICHEN Daempfung c wie unterhalb 100% Federweg
         faellt das Daempfungsverhaeltnis in diesem Bereich um Faktor sqrt(15)
         (~3.9x). Ergebnis: die Feder klingelt/schwingt dort hochfrequent und
         schlecht gedaempft -- fuehlte sich (verstaerkt durch den optischen
         Ueberlast-Zuschlag in Player.js) beim harten Bremsen wie "verrueckt
         spielende Federung" an, und beim Wheelie wie ein einzelner Ruck statt
         einem sauberen Ein-/Ausfedern. Zusaetzliche Daempfung nur in dieser
         Zone (unterhalb 100% unveraendert) gleicht das Verhaeltnis wieder auf
         etwa den Normalwert an. */
      force -= k * 14 * (x - travel);
      force -= c * 3 * v;
    }
    v += (force / m) * dt;
    x += v * dt;
    if (x < 0) {
      x = 0;
      if (v < 0) v = 0;
    } else if (x > travel * 1.25) {
      x = travel * 1.25;
      if (v > 0) v = 0;
    }
    this[xKey] = x;
    this[vKey] = v;
  }

  /**
   * @param input  {throttle, brake, steer, wheelie, jump, boost}
   * @param city   Stadt (Bodenabfrage + Kollision)
   * @param env    {wet, assist}
   */
  update(dt, input, city, env = {}) {
    dt = Math.min(dt, 1 / 30);
    const s = this.s;
    const wet = env.wet ?? 0;
    const assist = env.assist ? 1 : 0;
    this._bumpCd = Math.max(0, this._bumpCd - dt);

    /* ---------------- Sturz-Zustand ---------------- */
    if (this.crashed) {
      this.crashTimer -= dt;
      this.vel.x *= 1 - Math.min(1, 3.5 * dt);
      this.vel.z *= 1 - Math.min(1, 3.5 * dt);
      this.vel.y -= GRAVITY * dt;
      this.pos.addScaledVector(this.vel, dt);
      const gh = city.groundHeight(this.pos.x, this.pos.z);
      if (this.pos.y < gh) {
        this.pos.y = gh;
        this.vel.y = 0;
      }
      if (this.crashBack) {
        // kippt weiter ueber das Heck, bis er auf dem Ruecken liegt
        this.pitchVel += 2.2 * dt;
        this.pitch = Math.min(2.4, this.pitch + this.pitchVel * dt);
      } else {
        this.pitch *= 1 - Math.min(1, 4 * dt);
      }
      if (this.crashTimer <= 0) {
        this.crashed = false;
        this.pos.copy(this.lastSafe);
        this.yaw = this.lastSafeYaw;
        this.vel.set(0, 0, 0);
        this.pitch = 0;
        this.pitchVel = 0;
        this.roll = 0;
        this.crashRoll = 0;
        this.crashBack = false;
        this.emit('respawn');
      }
      return;
    }

    /* ---------------- Basisvektoren ----------------
       Achtung, das ist die Stelle, an der man sich leicht vertut:
       Der Scooter blickt bei yaw=0 nach +Z. In three.js (rechtshaendig)
       liegt die RECHTE Seite des Fahrers dann bei -X, nicht bei +X.
       Daraus folgt: groesser werdendes yaw dreht nach LINKS. */
    const fwd = this._fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const right = this._right.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw));

    let vLong = this.vel.x * fwd.x + this.vel.z * fwd.z;
    let vLat = this.vel.x * right.x + this.vel.z * right.z;

    /* ---------------- Boden ---------------- */
    const gi = city.groundInfo(this.pos.x, this.pos.z);
    const gh = gi.h;
    this.surface = gi.type;
    this.onRamp = !!gi.isRamp;
    const surfGrip = SURFACE_GRIP[gi.type] ?? 1.0;

    const wasAir = !this.onGround;
    const contact = this.pos.y <= gh + STEP_DOWN_TOLERANCE;

    if (contact) {
      const drop = gh - this.pos.y;
      if (wasAir) {
        // Landung
        const impact = Math.max(0, -this.vel.y);
        this.impact = impact;
        this.lastAirTime = this.airTime;
        if (this.airTime > 0.35) this.emit('land', this.airTime);
        if (impact > 13 && !env.assist) this.crash('land');
        else if (impact > 9) {
          vLong *= 0.82;
          this.jolt = Math.min(1, impact / 16);
        }
        this.airTime = 0;
      } else if (drop > 0.04) {
        // Stufe hoch: das ist Aufgabe der Federung, nicht der Fahrphysik --
        // sie soll das sichtbar abfedern, nicht die Fahrt abbremsen. Nur ein
        // kleiner Rest-Tempoverlust bleibt.
        const step = drop;
        this.jolt = Math.max(this.jolt, Math.min(1, step * 3));
        // Cooldown, sonst kann an einer Kante (schraeg entlang, oder
        // Boden-Erkennung kippt am Uebergang mehrfach) der Sound/Kamera-
        // Shake im Sekundenbruchteil mehrfach hintereinander feuern --
        // klingt wie ein Fehlersignal ("meep meep") statt wie ein Bump.
        if (step > 0.1 && this._bumpCd <= 0) {
          this.emit('bump', step);
          this._bumpCd = 0.18;
        }
        // Gleiche Formel wie beim normalen Bordstein -- die Federung soll das
        // abfangen, keine separate haertere Bremse nur weil es "Treppe" heisst.
        if (Math.abs(vLong) > 1.2) vLong *= 1 - Math.min(0.15, step * 0.3);
      } else if (drop < -0.04) {
        // Stufe runter: Rad "faellt" in die Kante, statt lautlos abzuheben --
        // Federung bekommt einen echten Ruck zum Verarbeiten (kaum
        // Tempoverlust, so rollt eine Bordsteinkante runter ja auch kaum ab).
        const step = -drop;
        this.jolt = Math.max(this.jolt, Math.min(1, step * 3));
        if (step > 0.1 && this._bumpCd <= 0) {
          this.emit('bump', step * 0.7);
          this._bumpCd = 0.18;
        }
        if (Math.abs(vLong) > 1.2) vLong *= 1 - Math.min(0.15, step * 0.3);
      }
      /* Steigrate auf Rampen mitverfolgen, aus der reinen Bodenhoehen-
         Aenderung (gh vs. gh vom letzten Frame) -- NICHT aus drop/gh-pos.y,
         das waere jetzt durch die gedaempfte Federung unten verfaelscht
         (pos.y haengt der Bodenhoehe absichtlich hinterher). Ohne echte
         Steigrate wuerde man am Rampenende mit null Schwung nach oben
         abrupt in den freien Fall kippen statt in einem echten Bogen
         abzuheben. */
      if (gi.isRamp && this._prevGh !== null) {
        this._rampClimbRate = (gh - this._prevGh) / dt;
      }
      this._prevGh = gh;
      this.onGround = true;
      /* Chassis-Wurzel bleibt exakt am Boden (this.pos.y = gh, wie ganz am
         Anfang) -- NICHT nachfedern lassen. Grund: die Raeder haengen im
         Modell direkt an dieser Wurzel (nur eine kleine Schwingen-Drehung
         obendrauf), haetten sie also mitgefedert, waeren sie beim
         Ueberfahren einer Kante kurzzeitig UNTER die echte Bodenhoehe
         gerutscht und sichtbar im Asphalt verschwunden. Die eigentliche
         Federungs-Illusion (Chassis haengt relativ zu den Raedern nach)
         kommt jetzt rein visuell in Player.js, ueber chassisRefY weiter
         unten -- ohne die Raeder je vom Boden abzuheben. */
      // Vorder-/Hinterrad-Bodenhoehe aus dem echten Radstand -- fuer die
      // Schwingen-Kopplung (unten, falls sus vorhanden) UND fuer die
      // Chassis-Neigung in Player.js (steht der Roller z.B. mit dem
      // Vorderrad auf dem Bordstein, Hinterrad noch auf der Strasse, ergibt
      // sich der Winkel direkt aus diesen zwei echten Punkten -- kein
      // Rampen-Sonderfall mehr noetig).
      const wbHalf = s.wheelbase * 0.5;
      // Auf einen vernuenftigen Bereich um den Einzelpunkt begrenzen --
      // sonst kann z.B. an einer Rampenkante der Vorderrad-Abtastpunkt
      // schon "ins Leere" ueber das Rampenende hinausgreifen.
      const SAMPLE_CAP = 1.2;
      this._ghFront = THREE.MathUtils.clamp(
        city.groundHeight(this.pos.x + fwd.x * wbHalf, this.pos.z + fwd.z * wbHalf),
        gh - SAMPLE_CAP, gh + SAMPLE_CAP
      );
      this._ghRear = THREE.MathUtils.clamp(
        city.groundHeight(this.pos.x - fwd.x * wbHalf, this.pos.z - fwd.z * wbHalf),
        gh - SAMPLE_CAP, gh + SAMPLE_CAP
      );
      this.pos.y = gh;
      if (this.vel.y < 0) this.vel.y = 0;
      city.surfaceNormal(this.pos.x, this.pos.z, this.groundNormal);
    } else {
      if (!wasAir) {
        this.vel.y = Math.max(this.vel.y, this._rampClimbRate);
        this._rampClimbRate = 0;
      }
      this._prevGh = null;
      this._ghFront = null;
      this._ghRear = null;
      this.onGround = false;
      this.airTime += dt;
    }

    /* Kamera-Referenzhoehe: deutlich langsamer als die Federung selbst
       (die in ~0.3-0.5s ausschwingt) nachziehen, aber die Abweichung
       gedeckelt -- sonst haengt sie bei laengeren Anstiegen (Treppe, Rampe)
       unbegrenzt hinterher und der Nachholsprung sieht wie ein Teleport aus. */
    const refLerp = 1 - Math.pow(0.0009, dt * 0.8);
    this.chassisRefY += (this.pos.y - this.chassisRefY) * refLerp;
    const maxRefLag = 0.22;
    this.chassisRefY = THREE.MathUtils.clamp(this.chassisRefY, this.pos.y - maxRefLag, this.pos.y + maxRefLag);

    /* ---------------- Antrieb ----------------
       Der Zweitmotor sitzt im Vorderrad. Steht das in der Luft, zieht er
       nicht mit — Wheelie und Topspeed schliessen sich also aus. */
    const md = this.mode;
    const dualOn = this.dual && this.dualSpec;
    this.frontContact = THREE.MathUtils.clamp(1 - this.pitch / 0.06, 0, 1);
    /* Wheelie-Landung: Vorderrad kommt wieder auf — eigenes Ereignis, nicht
       dasselbe wie 'land' (das ist nur fuer den ganzen Roller in der Luft,
       z.B. nach einem Sprung). Staerke kommt aus der Nickrate im Moment des
       Aufsetzens, genau wie bei der Federung — sachtes Ablassen ist leise,
       hartes Aufknallen ist laut. */
    if (this.frontContact >= 0.5 && this._frontContactPrev < 0.5) {
      this.emit('wheelieLand', Math.max(0, -this.pitchVel));
    }
    this._frontContactPrev = this.frontContact;
    const dualShare = dualOn ? this.frontContact : 0;
    this.dualActive = dualShare > 0.5;

    const soc = THREE.MathUtils.clamp(this.battery, 0, 1);
    const tech = s.tech;
    let topSpeed = md.top;
    let aLong = 0;

    if (this.onGround) {
      const t = input.throttle;

      if (tech) {
        /* Datenblatt-Scooter: durchgerechnet statt geschaetzt.

           Der Controller ist kein Lineal. Er gibt einen SOLLSTROM vor und
           regelt ihn nach — traege, leicht unterdaempft und mit Welligkeit.
           Deshalb steht die Anzeige nie still, und beim Anfahren schiesst
           sie kurz ueber die Nennschwelle. */
        const cutoff = THREE.MathUtils.clamp(soc / 0.04, 0, 1);

        /* Abriegelung. Der Sollstrom faellt, je naeher das Tempo an die
           Grenze kommt: bergauf oeffnet der Regler wieder, bergab nimmt er
           ganz zurueck. An der Abriegelung zieht der Roller also genau so
           viel, wie das Halten kostet — nicht mehr die volle Stufe. */
        const cap = md.top;
        const limiter = THREE.MathUtils.clamp((cap - vLong) / (cap * 0.018), 0, 1);
        const want = md.amps * t * cutoff * limiter;

        /* Stromregler zweiter Ordnung. Unterdaempft, weil hier keine teure
           Endstufe sitzt — das Ueberschwingen beim Anfahren ist echt. */
        const wn = 13;
        const zeta = 0.42;
        this.ctrlIv += (wn * wn * (want - this.ctrlI) - 2 * zeta * wn * this.ctrlIv) * dt;
        this.ctrlI = Math.max(0, this.ctrlI + this.ctrlIv * dt);
        this.ctrlI = Math.min(this.ctrlI, md.amps * 1.35);

        /* Restwelligkeit der Endstufe. Zwei Schwingungen ohne gemeinsames
           Vielfaches plus etwas Rauschen — so wiederholt sich der Zeiger nie. */
        this._rip += dt;
        const ripple =
          1 +
          0.036 * Math.sin(this._rip * 11.3) +
          0.021 * Math.sin(this._rip * 27.7 + 1.7) +
          (Math.random() - 0.5) * 0.022;
        const amps = Math.max(0, this.ctrlI * ripple);

        if (amps > 0.01) {
          const dp = drivePoint(tech, s.derived, soc, amps, Math.abs(vLong), this.polV);
          aLong += dp.force / s.mTotal;
          this.motorW = dp.watt;
          this.motorA = dp.amp;
          this.packV = dp.volt;
          this.axleW = dp.axleWatt;
          this.driveN = dp.force;
          this.noLoadV = dp.noLoadSpeed;
          this.phaseA = dp.phaseAmp;
          this.duty = dp.duty;
          this.copperW = dp.copperW;
        } else {
          this.motorW = 0;
          this.motorA = 0;
          this.packV = Math.max(0, packVoltage(tech, soc) - this.polV);
          this.axleW = 0;
          this.driveN = 0;
          this.phaseA = 0;
          this.duty = 0;
          this.copperW = 0;
        }

        /* Langsamer Spannungseinbruch (Polarisation). Er baut sich unter
           Dauerlast ueber Sekunden auf und verschwindet erst wieder, wenn
           man das Gas wegnimmt. Deshalb ist der zweite Vollgasstoss immer
           schwaecher als der erste. */
        const polTarget = this.motorA * (tech.polarOhm ?? 0);
        this.polV += (polTarget - this.polV) * Math.min(1, dt / (tech.polarTau ?? 8));
      } else {
        // Arcade: einfache Kennlinie, keine Elektrik dahinter
        const battFactor = soc > 0.02 ? 1 : 0.12;
        topSpeed = md.top * (1 + (dualOn ? this.dualSpec.topMul - 1 : 0) * dualShare);
        const rel = THREE.MathUtils.clamp(vLong / topSpeed, 0, 1);
        const torque = 1 - Math.pow(rel, 1.7);
        const power = md.power * (1 + (dualOn ? this.dualSpec.powerMul - 1 : 0) * dualShare) * battFactor;
        aLong += t * power * torque;
        this.motorW = 0;
      }

      // Bremse (vorne unwirksam beim Wheelie)
      const brakeEff = s.brake * (1 - this.pitch * 0.62) * (1 - wet * 0.3);
      if (input.brake > 0.02) {
        if (vLong > 0.35) aLong -= input.brake * brakeEff;
        else if (vLong > 0) aLong -= input.brake * 2.2; // sanft bis zum Stillstand, auch mit Space
        else if (vLong > -2.2 && input.canReverse) aLong -= input.brake * 2.2; // Rueckwaerts schieben, nur S/Pfeil-runter
      }

      // Rollwiderstand + Untergrund
      const roll = (s.rollK ?? 0.24) + (1 - surfGrip) * 2.4;
      aLong -= Math.sign(vLong) * roll * Math.min(1, Math.abs(vLong) * 2);

      /* Steigung und Gefaelle. Bisher war die Welt fuer den Antrieb flach —
         die Normale wurde zwar berechnet, aber nie benutzt. An Bordstein-
         kanten wird sie fuer einen Moment sehr steil, deshalb Begrenzung
         und Glaettung. */
      const nrm = this.groundNormal;
      const slopeRaw = G_REAL * (Math.sin(this.yaw) * nrm.x + Math.cos(this.yaw) * nrm.z) * nrm.y;
      this.slopeAcc += (THREE.MathUtils.clamp(slopeRaw, -4.5, 4.5) - this.slopeAcc) * Math.min(1, dt * 8);
      aLong += this.slopeAcc;

      /* Rekuperation und Schleppmoment.
         Die Abriegelung nimmt nur dem MOTOR das Gas weg — sie bremst nicht.
         Bergab laeuft der Roller also ueber die 47 hinaus, genau wie in
         echt. Was ihn dort einfaengt, ist der Motor selbst: oberhalb der
         Leerlaufdrehzahl wird er zum Generator. */
      if (tech && vLong > 0.6) {
        const ov = overrunPoint(tech, s.derived, soc, vLong, this.polV);
        this.overrunN = ov.force;
        aLong -= ov.force / s.mTotal;

        const lvl = THREE.MathUtils.clamp(env.regen ?? 2, 0, 3);
        const scale = [0, 0.35, 0.65, 1][Math.round(lvl)] ?? 0.65;
        /* Auf dem Hebel voll, ohne Gas nur ein Schleppen — und das auch
           erst in der staerksten Stufe, wie im P-Menue des Originals. */
        const want = input.brake > 0.02 ? input.brake : Math.round(lvl) === 3 && t < 0.02 ? 0.3 : 0;
        if (scale > 0 && want > 0) {
          const rp = regenPoint(tech, s.derived, soc, tech.regenAmps * scale * want, vLong, this.polV);
          aLong -= rp.force / s.mTotal;
          this.regenW = rp.watt;
          this.regenA = rp.amp;
          this.battery = Math.min(1, this.battery + (rp.amp * dt) / 3600 / tech.capacityAh);
        } else {
          this.regenW = 0;
          this.regenA = 0;
        }
        /* Bremsen darf der Motor mit voller Kraft — laden nicht. Was der
           Pack nicht aufnimmt, verheizt der Controller. Deshalb bremst es
           bergab weiter, ohne dass der Akku unrealistisch schnell voll wird. */
        if (ov.amp > 0) {
          const take = Math.min(ov.amp, 15);
          this.battery = Math.min(1, this.battery + (take * dt) / 3600 / tech.capacityAh);
        }
      } else {
        this.overrunN = 0;
        this.regenW = 0;
        this.regenA = 0;
      }

      /* Akku: bei Datenblatt-Scootern zaehlen wir echte Amperestunden ab.
         Damit haengt die Reichweite direkt am Fahrstil — Vollgas leert den
         Pack schneller, Eco spart, Rollen kostet gar nichts. */
      if (tech) {
        const ah = (this.motorA * dt) / 3600;
        this.battery = Math.max(0, this.battery - ah / tech.capacityAh);
      } else {
        const drain = md.drain * (1 + (dualOn ? this.dualSpec.drainMul - 1 : 0) * dualShare);
        this.battery = Math.max(0, this.battery - (dt * (t * 0.0016 * drain + 0.00006)) / s.battery);
      }
    } else {
      // in der Luft nur Luftwiderstand
      aLong -= Math.sign(vLong) * 0.4;
    }

    // Luftwiderstand
    aLong -= Math.sign(vLong) * (s.dragK ?? 0.006) * vLong * vLong;

    vLong += aLong * dt;

    this._updateSuspension(dt, aLong, s);

    /* ---------------- Lenken ---------------- */
    const speedAbs = Math.abs(vLong);
    // Der Lenkeinschlag muss mit dem Tempo stark zurueckgehen: bei kurzem
    // Radstand wuerde man sonst schon bei 25 km/h im Kreis fahren.
    const steerLimit = s.steerMax / (1 + Math.pow(speedAbs / (s.steerFalloff ?? 2.4), 1.65));
    const steerTarget = input.steer * steerLimit;
    const steerRate = 8.5;
    this.steerAngle += (steerTarget - this.steerAngle) * Math.min(1, steerRate * dt);

    let yawRate = 0;
    let latAcc = 0; // Querbeschleunigung entlang 'right', >0 = Rechtskurve
    if (this.onGround) {
      const eff = 1 - this.pitch * 0.75; // Vorderrad in der Luft = kaum Lenkwirkung
      // Minus, weil positiver Lenkwinkel nach rechts zeigt und yaw dabei kleiner wird
      yawRate = -(vLong * Math.tan(this.steerAngle * eff)) / s.wheelbase;
      latAcc = -vLong * yawRate;

      // Reibgrenze
      const gripCoef = s.grip * surfGrip * (1 - wet * 0.34) * (1 + assist * 0.16);
      const maxLat = gripCoef * G;
      const needLat = Math.abs(latAcc);
      if (needLat > maxLat) {
        const f = maxLat / needLat;
        yawRate *= f;
        // schiebt nach aussen, also entgegen der Kurvenrichtung
        vLat -= Math.sign(latAcc) * (needLat - maxLat) * dt * 0.55;
        latAcc *= f;
        this.slip = Math.min(1, this.slip + dt * 1.6 * Math.min(3, needLat / maxLat - 1 + 0.35));
      } else {
        this.slip = Math.max(0, this.slip - dt * 2.2);
      }

      // seitliche Reibung baut vLat ab
      const latDecel = Math.min(Math.abs(vLat) / Math.max(dt, 1e-4), maxLat * (1 + assist * 0.5));
      vLat -= Math.sign(vLat) * latDecel * dt;

      // Sturz bei extremem Slip
      if (this.slip > 0.96 && speedAbs > 9 && !env.assist && Math.random() < dt * 1.4) this.crash('slide');
    } else {
      yawRate = -this.steerAngle * 1.1 * Math.sign(vLong || 1);
      this.slip = Math.max(0, this.slip - dt * 1.5);
    }

    this.yaw += yawRate * dt;

    /* ---------------- Wheelie ---------------- */
    if (this.onGround) {
      let pAcc = 0;
      /* Wheelie in zwei Teilen, so wie in echt:

         1. ANREISSEN ist Fahrersache — ein Zug am Lenker plus Gewicht nach
            hinten. Das geht auch im Rollen ohne Gas und haengt nicht am Motor.
         2. HALTEN entscheidet die Balance. Das Rueckstellmoment der
            Schwerkraft nimmt mit dem Winkel ab (cos), der Punkt ist also
            instabil. Der Motor drueckt mit und verschiebt ihn nach unten —
            je mehr Gas und je staerker die Stufe, desto weniger muss man
            selbst balancieren. Ohne Gas geht es trotzdem, nur eben knifflig. */
      const rolling = speedAbs > 0.8;
      const canWheelie = rolling || input.throttle > 0.3;
      /* Wie stark der Motor beim Hochdruecken hilft: bei Arcade aus der
         Kennlinie, bei Datenblatt-Scootern aus der tatsaechlich anliegenden
         Vortriebskraft. */
      const modeLift =
        md.power != null
          ? THREE.MathUtils.clamp(md.power / 5.5, 0.05, 1.35)
          : THREE.MathUtils.clamp(
              (tech ? drivePoint(tech, s.derived, soc, md.amps, Math.max(1, speedAbs)).force : 0) /
                s.mTotal /
                5.5,
              0.05,
              1.35
            );

      /* Kein fester Maximalwinkel und kein harter Abbruch.
         Steil zu stehen ist nicht das Problem — ein 90-Grad-Wheelie geht
         auch bei 45 km/h. Das Problem ist die Rueckfahrt: je weiter man
         hinten liegt, desto weniger Gewicht hat der Fahrer noch vor der
         Achse, mit dem er die Nase zurueckholen koennte. Ab dem
         Umkehrpunkt verliert die Balance ihre Wirkung, der Antrieb schiebt
         weiter, und es kippt nach hinten weg.

         Mit Tempo liegt dieser Punkt frueher, weil der Motor kraeftiger
         nachdrueckt und weniger Zeit zum Reagieren bleibt. */
      const vLoop = THREE.MathUtils.clamp((speedAbs - 2.2) / 9, 0, 1);
      this.catchRate = THREE.MathUtils.lerp(2.7, 0.85, vLoop) * (assist ? 1.35 : 1);
      this.maxPitch = TIP_OVER;
      // Ab hier bekommt man ihn nicht mehr zurueck
      const noReturn = THREE.MathUtils.lerp(1.42, 1.16, vLoop) * (assist ? 1.15 : 1);
      this.riskPitch = noReturn;
      /* Wie viel Autoritaet der Fahrer noch hat, die Nase zu senken.
         Faellt hinter dem Umkehrpunkt weich auf fast null. */
      this.control = THREE.MathUtils.clamp(1 - (this.pitch - noReturn) / 0.42, 0.04, 1);

      /* Wie gut Anreissen und Gewichtsverlagerung wirken, haengt am Tempo:
         Mit Schwung hat man etwas zum Dagegenziehen, im Schritttempo nicht.
         Deshalb liegt der Balancepunkt langsam HOEHER (naeher an der
         Ueberschlagsgrenze) und ist damit deutlich schwerer zu treffen. */
      const support = THREE.MathUtils.clamp(speedAbs / 8, 0, 1);

      /* Zwei Tasten statt Taste+Maus: F zieht nach hinten (Nase hoch),
         E drueckt nach vorn (Nase runter). Beide wirken doppelt — als
         kurzer Ruck beim Antippen und als anhaltende Kraft beim Halten,
         genau wie eine echte Gewichtsverlagerung. Die Staerke kommt schon
         weich hochlaufend aus der Eingabe (Input.js glaettet die Taste in
         rund 60 ms auf voll), dadurch wirkt auch das Halten stufenlos statt
         digital an/aus — praeziser zu dosieren als der alte Tastendruck. */
      const back = input.leanBack ?? 0;
      const fwd = input.leanForward ?? 0;

      if (back > 0.5 && !this._backPrev && canWheelie) {
        this.pitchVel += s.wheelieEase * (1.5 + 0.5 * support);
      }
      this._backPrev = back > 0.5;
      /* Der Gegenruck nach vorn braucht kein Tempo und kein Gas — er ist
         die Notbremse, um einen zu steilen Wheelie wieder einzufangen,
         und muss deshalb immer wirken. Jenseits des Umkehrpunkts (this.control)
         verliert er trotzdem an Kraft, wie die Gewichtsverlagerung sonst auch. */
      if (fwd > 0.5 && !this._fwdPrev) {
        this.pitchVel -= s.wheelieEase * (1.5 + 0.5 * support) * this.control;
      }
      this._fwdPrev = fwd > 0.5;

      if (canWheelie && back > 0.02) {
        // Gewichtsverlagerung: unabhaengig von Motor und Fahrstufe
        pAcc += (2.1 + s.wheelieEase * 0.8) * (0.7 + 0.3 * support) * back;
        // Motorunterstuetzung: nur mit Gas, skaliert mit der Stufe
        pAcc += s.wheelieEase * modeLift * input.throttle * 4.0 * back;
      }
      if (fwd > 0.02) {
        pAcc -= (2.1 + s.wheelieEase * 0.8) * (0.7 + 0.3 * support) * fwd * this.control;
      }

      pAcc -= WHEELIE_GRAVITY * Math.cos(this.pitch);
      pAcc -= input.brake * 7.5;

      /* Aufsetzer: ab dem Winkel schleift hinten ein Bauteil ueber die
         Strasse. Das stemmt sich gegen und bremst — weiter hoch geht es nur
         mit Gewalt. Genau deshalb bauen Leute das Schutzblech ab. */
      this.scraping = false;
      if (this.scrapePitch != null && this.pitch > this.scrapePitch) {
        const over = this.pitch - this.scrapePitch;
        pAcc -= over * 24;
        vLong *= 1 - Math.min(0.5, over * 3.2 * dt);
        this.scraping = true;
        this._scrapeT += dt;
        if (this._scrapeT > 0.18) {
          this._scrapeT = 0;
          this.emit('grind', over);
        }
        /* Zu tief aufgesetzt: das Blech hakt sofort und reisst den Scooter weg. */
        if (over > SCRAPE_LIMIT) this.crash('scrape');

        /* Und selbst leichtes Dauerschleifen geht nicht ewig gut — das Blech
           biegt sich, verhakt sich und nimmt einen irgendwann mit. Ohne das
           koennte man bei Hoechstgeschwindigkeit unbegrenzt weiterschleifen. */
        this.scrapeWear += dt * (0.6 + over * 6);
        if (this.scrapeWear > 1) this.crash('scrape');
      } else {
        this._scrapeT = 0;
        this.scrapeWear = Math.max(0, this.scrapeWear - dt * 0.8);
      }
      // Fahrhilfe gibt nur kurz vor der Grenze etwas Gnadenfrist.
      if (assist && this.pitch > this.maxPitch * 0.75) {
        pAcc -= (this.pitch - this.maxPitch * 0.75) * 3;
      }

      this.pitchVel += pAcc * dt;
      /* Bei Tempo laeuft das Hinterrad als Kreisel und der Antrieb stuetzt —
         im Schritttempo fehlt beides, dann zappelt der Wheelie und will
         staendig korrigiert werden. */
      const stability = 1.05 + THREE.MathUtils.clamp(speedAbs / 8, 0, 1) * 1.55;
      this.pitchVel *= 1 - Math.min(1, stability * dt);
      this.pitch += this.pitchVel * dt;

      if (this.pitch < 0) {
        this.pitch = 0;
        if (this.pitchVel < 0) this.pitchVel = 0;
      }
      /* Runter faellt man nur auf einem Weg: hinten ueber.
         Kein Abbruch, weil einem der Scooter zu schnell hochkommt — steil
         stehen darf man. Aber ueber die Senkrechte hinaus zieht die
         Schwerkraft mit statt dagegen, und dann ist Schluss. */
      if (this.pitch > TIP_OVER) this.crash('wheelie');

      if (this.pitch > 0.14) {
        this.wheelieTime += dt;
        if (this.wheelieTime > 1.4 && !this._wheelieFlag) {
          this._wheelieFlag = true;
          this.emit('wheelie', this.wheelieTime);
        }
      } else {
        if (this.wheelieTime > 0.5) this.emit('wheelieEnd', this.wheelieTime);
        this.wheelieTime = 0;
        this._wheelieFlag = false;
      }
    } else {
      // in der Luft: Nase leicht steuerbar
      this.pitchVel += ((input.leanBack ?? 0) - (input.leanForward ?? 0)) * 1.6 * dt - (input.brake ? 2.2 : 0) * dt;
      this.pitchVel *= 1 - Math.min(1, 1.2 * dt);
      this.pitch = THREE.MathUtils.clamp(this.pitch + this.pitchVel * dt, -0.45, this.maxPitch);
    }

    /* ---------------- Integration ---------------- */
    if (!this.onGround) this.vel.y -= GRAVITY * dt;

    const fwd2 = this._fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    const right2 = this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.vel.x = fwd2.x * vLong + right2.x * vLat;
    this.vel.z = fwd2.z * vLong + right2.z * vLat;

    const prevX = this.pos.x;
    const prevZ = this.pos.z;
    this.pos.addScaledVector(this.vel, dt);
    this.distance += Math.hypot(this.pos.x - prevX, this.pos.z - prevZ);

    /* ---------------- Kollision ----------------
       Mehrfach nacheinander aufloesen: collide() liefert pro Aufruf nur die
       staerkste Ueberlappung. Steckt der Scooter gleichzeitig in mehreren
       Hindernissen (z.B. zwischen zwei parkenden Autos), schiebt der erste
       Durchlauf ihn aus dem naechsten heraus und deckt danach das zweite
       erst auf -- ohne die Schleife wuerde er sonst im Spalt stecken
       bleiben bzw. durchrutschen. */
    let c = this._col;
    c.hit = false;
    for (let i = 0; i < 3; i++) {
      c = city.collide(this.pos.x, this.pos.y, this.pos.z, 0.4, this._col);
      if (!c.hit) break;
      this.pos.x += c.px;
      this.pos.z += c.pz;
    }
    if (c.hit) {
      const vn = this.vel.x * c.nx + this.vel.z * c.nz;
      if (vn < 0) {
        const hardness = c.hard ? 1 : 0.55;
        this.vel.x -= c.nx * vn * (1 + 0.12);
        this.vel.z -= c.nz * vn * (1 + 0.12);
        const impact = -vn;
        if (impact > 6.5 * (env.assist ? 1.6 : 1) && c.hard) this.crash('wall');
        else if (impact > 2.4) {
          this.jolt = Math.max(this.jolt, Math.min(1, impact / 9));
          this.emit('scrape', impact);
        }
        // Entlang der Wand darf man weiterrutschen — sonst bleibt man
        // bei jedem Streifschuss stehen.
        const fric = Math.min(0.6, (c.hard ? 2.2 : 1.2) * hardness * dt);
        this.vel.x *= 1 - fric;
        this.vel.z *= 1 - fric;
      }
    }

    /* ---------------- Visuelle Neigung ----------------
       Positives roll = Neigung nach rechts (siehe Achsennotiz oben). */
    this.rollTarget =
      THREE.MathUtils.clamp(latAcc / (G * 1.4), -0.45, 0.45) - this.slip * Math.sign(latAcc) * 0.06;
    if (!this.onGround) this.rollTarget = THREE.MathUtils.lerp(this.rollTarget, input.steer * 0.18, 0.7);
    this.roll += (this.rollTarget - this.roll) * Math.min(1, 7 * dt);

    /* ---------------- Rest ---------------- */
    this.wheelSpin += (vLong / Math.max(0.02, s.wheelR)) * dt;
    this.jolt *= 1 - Math.min(1, 6 * dt);
    this.impact *= 1 - Math.min(1, 5 * dt);

    if (this.speedKmh > this.topSpeedSeen) this.topSpeedSeen = this.speedKmh;
    // Meldung nur in der hoechsten Stufe und nur einmal pro Fahrt
    if (
      this.modeIndex === this.modes.length - 1 &&
      !this._topFlag &&
      this.speedKmh > topSpeed * 3.6 * 0.97
    ) {
      this._topFlag = true;
      this.emit('topspeed', this.speedKmh);
    }

    // sichere Rueckfallposition merken
    if (this.onGround && this.speed < 14 && (gi.type === 'road' || gi.type === 'walk')) {
      this._safeTimer = (this._safeTimer || 0) + dt;
      if (this._safeTimer > 0.4) {
        this._safeTimer = 0;
        this.lastSafe.copy(this.pos);
        this.lastSafeYaw = this.yaw;
      }
    }

    if (this.pos.y < -20) {
      this.pos.copy(this.lastSafe);
      this.vel.set(0, 0, 0);
    }

    this.guardNaN();
  }

  /**
   * Letzte Verteidigungslinie. Ein einziger nicht-endlicher Wert wandert
   * sonst in die Weltmatrix und laesst die halbe Szene verschwinden — von
   * aussen sieht das aus wie ein Grafikfehler, ist aber Rechnerei.
   */
  guardNaN() {
    const bad =
      !Number.isFinite(this.pos.x) ||
      !Number.isFinite(this.pos.y) ||
      !Number.isFinite(this.pos.z) ||
      !Number.isFinite(this.vel.x) ||
      !Number.isFinite(this.vel.y) ||
      !Number.isFinite(this.vel.z) ||
      !Number.isFinite(this.yaw) ||
      !Number.isFinite(this.pitch) ||
      !Number.isFinite(this.pitchVel) ||
      !Number.isFinite(this.roll) ||
      !Number.isFinite(this.steerAngle);
    if (!bad) return;

    if (!this._nanWarned) {
      this._nanWarned = true;
      console.error('[Scootie] Physik lieferte NaN — auf letzte sichere Position zurueckgesetzt.');
    }
    const safe = Number.isFinite(this.lastSafe.x) ? this.lastSafe.clone() : new THREE.Vector3();
    this.pos.copy(safe);
    this.vel.set(0, 0, 0);
    this.yaw = Number.isFinite(this.lastSafeYaw) ? this.lastSafeYaw : 0;
    this.pitch = 0;
    this.pitchVel = 0;
    this.roll = 0;
    this.rollTarget = 0;
    this.steerAngle = 0;
    this.slip = 0;
    this.emit('nan');
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }
}
