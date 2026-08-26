/**
 * Eingabe: Tastatur + Maus + Gamepad.
 * Liefert jeden Frame ein normalisiertes Objekt, das die Physik liest.
 * Gamepad-Achsen sind analog, Tastatur wird weich angeglichen (smoothing),
 * damit sich beides gleich gut anfuehlt.
 */

const KEYMAP = {
  throttle: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  brakeHard: ['Space'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  leanBack: ['KeyF'],    // Wheelie: Gewicht nach hinten, Nase hoch
  leanForward: ['KeyE'], // Wheelie: Gewicht nach vorn, Nase runter
  modeUp: ['ShiftLeft', 'ShiftRight'],
  modeDown: ['ControlLeft', 'ControlRight'],
  dual: ['KeyX'],
  camera: ['KeyC'],
  freecam: ['KeyV'],
  reset: ['KeyR'],
  light: ['KeyL'],
  horn: ['KeyH'],
  photo: ['KeyP'],
  help: ['F1'],
  pause: ['Escape'],
};

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.pressed = new Set(); // nur in diesem Frame neu gedrueckt
    this.mouse = { dx: 0, dy: 0, rawDx: 0, rawDy: 0, locked: false, active: false };
    this.gamepadIndex = null;
    this.gamepadName = '';
    this.enabled = true;

    // geglaettete Achsen fuer Tastatur
    this._steer = 0;
    this._throttle = 0;
    this._brake = 0;
    // Wheelie: F zieht nach hinten, E drueckt nach vorn — beide geglaettet,
    // damit auch das Halten stufenlos wirkt statt digital an/aus.
    this._leanBack = 0;
    this._leanForward = 0;

    /* Gasgriff auf dem Mausrad.
       Ein echter Daumengas laesst sich stufenlos halten — mit einer Taste
       gibt es nur ganz oder gar nicht. Das Rad setzt eine Stellung, die
       stehen bleibt, bis man sie aendert oder bremst. */
    this.throttleLevel = 0;

    /* Freie Kamera (V). Solange sie laeuft, geht kein Befehl mehr an den
       Scooter — man fliegt, man faehrt nicht. */
    this.freeCam = false;
    this.flySpeed = 5;

    this.state = {
      throttle: 0,
      throttleLevel: 0,
      brake: 0,
      steer: 0,
      leanBack: 0,
      leanForward: 0,
      lookX: 0,
      lookY: 0,
      freeLook: false,
      // nur im Freikameramodus gefuellt
      fly: { dx: 0, dy: 0, fwd: 0, right: 0, up: 0, speed: 5 },
    };

    this._onKeyDown = (e) => {
      if (e.repeat) return;
      // Browser-Shortcuts nicht kapern, wenn ein Eingabefeld aktiv ist
      if (document.activeElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
      // F1 oeffnet sonst die Browser-Hilfe, Strg+... loest Shortcuts aus
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'F1'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      this.pressed.add(e.code);
    };
    this._onKeyUp = (e) => this.keys.delete(e.code);
    this._onBlur = () => this.keys.clear();

    this._onMouseMove = (e) => {
      // Fuer die Freikamera zaehlt die Maus immer mit, auch ohne Rechtsklick
      this.mouse.rawDx += e.movementX || 0;
      this.mouse.rawDy += e.movementY || 0;
      // Umsehen dagegen nur mit gehaltener rechter Maustaste (oder Pointer-Lock)
      if (!this.mouse.locked && !this.mouse.active) return;
      this.mouse.dx += e.movementX || 0;
      this.mouse.dy += e.movementY || 0;
    };
    this._onMouseDown = (e) => {
      if (e.button === 2) this.mouse.active = true;
    };
    this._onMouseUp = (e) => {
      if (e.button === 2) this.mouse.active = false;
    };
    this._onCtx = (e) => e.preventDefault();
    this._onWheel = (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      if (this.freeCam) {
        // Im Flugmodus regelt das Rad das Grundtempo der Kamera
        this.flySpeed = Math.max(0.5, Math.min(60, this.flySpeed * (e.deltaY < 0 ? 1.18 : 1 / 1.18)));
        return;
      }
      const step = e.deltaY < 0 ? 0.08 : -0.08;
      this.throttleLevel = Math.max(0, Math.min(1, this.throttleLevel + step));
    };
    this._onLockChange = () => {
      this.mouse.locked = document.pointerLockElement === this.canvas;
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    canvas.addEventListener('contextmenu', this._onCtx);
    window.addEventListener('wheel', this._onWheel, { passive: false });
    document.addEventListener('pointerlockchange', this._onLockChange);

    window.addEventListener('gamepadconnected', (e) => {
      this.gamepadIndex = e.gamepad.index;
      this.gamepadName = e.gamepad.id;
      window.dispatchEvent(new CustomEvent('scootie:gamepad', { detail: { connected: true, id: e.gamepad.id } }));
    });
    window.addEventListener('gamepaddisconnected', (e) => {
      if (this.gamepadIndex === e.gamepad.index) this.gamepadIndex = null;
      window.dispatchEvent(new CustomEvent('scootie:gamepad', { detail: { connected: false } }));
    });
  }

  lockPointer() {
    if (!this.mouse.locked && this.canvas.requestPointerLock) this.canvas.requestPointerLock();
  }
  unlockPointer() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  down(action) {
    return KEYMAP[action].some((k) => this.keys.has(k));
  }
  hit(action) {
    return KEYMAP[action].some((k) => this.pressed.has(k));
  }

  _pad() {
    if (!navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    if (this.gamepadIndex != null && pads[this.gamepadIndex]) return pads[this.gamepadIndex];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  update(dt) {
    const s = this.state;
    const dzPad = (v, d = 0.12) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));

    if (!this.enabled) {
      this.throttleLevel = 0;
      this._leanBack = 0;
      this._leanForward = 0;
      this.mouse.rawDx = 0;
      this.mouse.rawDy = 0;
      s.throttle = 0;
      s.throttleLevel = 0;
      s.leanBack = 0;
      s.leanForward = 0;
      s.brake = 0;
      s.steer *= 0.8;
      // sonst fliegt die Freikamera mit dem letzten Wert weiter
      s.fly.dx = 0;
      s.fly.dy = 0;
      s.fly.fwd = 0;
      s.fly.right = 0;
      s.fly.up = 0;
      this.pressed.clear();
      this.mouse.dx = 0;
      this.mouse.dy = 0;
      return s;
    }

    // ---------- Freie Kamera ----------
    if (this.freeCam) {
      s.throttle = 0;
      s.throttleLevel = 0;
      s.brake = 0;
      s.steer = 0;
      s.leanBack = 0;
      s.leanForward = 0;
      s.lookX = 0;
      s.lookY = 0;
      this.throttleLevel = 0;
      this._throttle = 0;
      this._brake = 0;
      this._steer = 0;
      this._leanBack = 0;
      this._leanForward = 0;

      const f = s.fly;
      f.dx = this.mouse.rawDx;
      f.dy = this.mouse.rawDy;
      f.fwd = (this.down('throttle') ? 1 : 0) - (this.down('brake') ? 1 : 0);
      f.right = (this.down('right') ? 1 : 0) - (this.down('left') ? 1 : 0);
      f.up = (this.keys.has('Space') ? 1 : 0) - (this.down('modeDown') ? 1 : 0);
      const pad = this._pad();
      if (pad) {
        f.right += dzPad(pad.axes[0] ?? 0);
        f.fwd -= dzPad(pad.axes[1] ?? 0);
        f.dx += dzPad(pad.axes[2] ?? 0, 0.18) * 14;
        f.dy += dzPad(pad.axes[3] ?? 0, 0.18) * 14;
        f.up += (pad.buttons[0]?.pressed ? 1 : 0) - (pad.buttons[1]?.pressed ? 1 : 0);
        if (pad.buttons[3]?.pressed) {
          if (!this._padFree) this.pressed.add('KeyV');
          this._padFree = true;
        } else this._padFree = false;
      }
      const boost = this.down('modeUp') ? 4 : this.keys.has('AltLeft') || this.keys.has('AltRight') ? 0.25 : 1;
      f.speed = this.flySpeed * boost;

      this.mouse.rawDx = 0;
      this.mouse.rawDy = 0;
      this.mouse.dx = 0;
      this.mouse.dy = 0;
      return s;
    }

    // ---------- Tastatur (geglaettet) ----------
    const kSteer = (this.down('right') ? 1 : 0) - (this.down('left') ? 1 : 0);
    const kThr = this.down('throttle') ? 1 : 0;
    const kBrk = this.down('brake') || this.down('brakeHard') ? 1 : 0;

    const kBack = this.down('leanBack') ? 1 : 0;
    const kFwd = this.down('leanForward') ? 1 : 0;

    const steerRate = kSteer === 0 ? 9.0 : 5.2; // schnelleres Zuruecklaufen zur Mitte
    this._steer += (kSteer - this._steer) * Math.min(1, steerRate * dt);
    this._throttle += (kThr - this._throttle) * Math.min(1, 7 * dt);
    this._brake += (kBrk - this._brake) * Math.min(1, 12 * dt);
    /* Zuegig, aber nicht digital: bei 16/s ist die volle Staerke nach rund
       60 ms erreicht — fuehlt sich wie ein kraeftiger Ruck an, ist aber nie
       ein harter Sprung. Das Loslassen laeuft genauso weich zurueck. */
    this._leanBack += (kBack - this._leanBack) * Math.min(1, 16 * dt);
    this._leanForward += (kFwd - this._leanForward) * Math.min(1, 16 * dt);

    // Bremsen nimmt das Gas weg, wie beim echten Roller
    if (kBrk) this.throttleLevel = 0;

    // W ist der Kickdown: solange gehalten volles Gas, danach zurueck
    // auf die eingestellte Stellung des Mausrads.
    let throttle = Math.max(this.throttleLevel, this._throttle);
    let brake = this._brake;
    let steer = this._steer;
    let leanBack = this._leanBack;
    let leanForward = this._leanForward;
    let lookX = 0;
    let lookY = 0;

    // ---------- Gamepad (analog, hat Vorrang wenn bewegt) ----------
    const pad = this._pad();
    if (pad) {
      const dz = dzPad;
      const ax = dz(pad.axes[0] ?? 0);
      const rt = pad.buttons[7]?.value ?? 0; // RT
      const lt = pad.buttons[6]?.value ?? 0; // LT
      const rx = dz(pad.axes[2] ?? 0, 0.18);
      const ry = dz(pad.axes[3] ?? 0, 0.18);

      if (Math.abs(ax) > 0) steer = ax;
      if (rt > 0.02) throttle = Math.max(throttle, rt); // analoger Trigger
      if (lt > 0.02) brake = lt;
      if (pad.buttons[2]?.pressed) leanBack = 1;    // Quadrat / X — nach hinten
      if (pad.buttons[1]?.pressed) leanForward = 1; // Kreis / B — nach vorn
      // Fahrstufen auf die Schultertasten, Zweitmotor auf Kreuz
      const edge = (idx, code, flag) => {
        if (pad.buttons[idx]?.pressed) {
          if (!this[flag]) this.pressed.add(code);
          this[flag] = true;
        } else this[flag] = false;
      };
      edge(5, 'ShiftLeft', '_padUp');       // R1
      edge(4, 'ControlLeft', '_padDown');   // L1
      edge(0, 'KeyX', '_padDual');          // Kreuz / A
      // Reset zog vorher auf Kreis/B — der Knopf gehoert jetzt zum Wheelie
      edge(8, 'KeyR', '_padReset');         // Select/Back
      if (pad.buttons[3]?.pressed) {
        if (!this._padCam) this.pressed.add('KeyC');
        this._padCam = true;
      } else this._padCam = false;
      if (pad.buttons[9]?.pressed) {
        if (!this._padPause) this.pressed.add('Escape');
        this._padPause = true;
      } else this._padPause = false;

      lookX = rx * 2.4;
      lookY = ry * 1.6;
      if (Math.abs(rx) > 0 || Math.abs(ry) > 0) s.freeLook = true;
    }

    // ---------- Maus-Umsehen ----------
    if (this.mouse.locked || this.mouse.active) {
      lookX += this.mouse.dx * 0.0022 * 60 * dt * 16;
      lookY += this.mouse.dy * 0.0022 * 60 * dt * 16;
      if (Math.abs(this.mouse.dx) > 0.5 || Math.abs(this.mouse.dy) > 0.5) s.freeLook = true;
    }
    this.mouse.dx = 0;
    this.mouse.dy = 0;

    /* Bremshebel kappt den Motor komplett, wie bei einem echten E-Scooter
       mit Bremssensor am Hebel — der meldet dem Controller "Bremse", nicht
       "Bremse, aber Gas hat trotzdem Vorrang". Sonst kriecht der Roller mit
       gehaltenem Gas UND Bremse trotzdem langsam vorwaerts. */
    s.throttle = brake > 0.02 ? 0 : Math.min(1, Math.max(0, throttle));
    s.throttleLevel = this.throttleLevel;
    s.brake = Math.min(1, Math.max(0, brake));
    /* Space bremst nur bis zum Stillstand, nie rueckwaerts — dafuer gibt es
       extra S/Pfeil-runter. Space hat dabei Vorrang: haelt man Space UND S
       gleichzeitig, blockiert Space das Rueckwaertsschieben trotzdem — die
       Bremse soll wirklich bremsen, nicht durch eine zweite gehaltene Taste
       aushebelbar sein. */
    s.canReverse = !this.down('brakeHard') && (this.down('brake') || (pad && (pad.buttons[6]?.value ?? 0) > 0.02));
    s.steer = Math.min(1, Math.max(-1, steer));
    this.mouse.rawDx = 0;
    this.mouse.rawDy = 0;

    s.leanBack = Math.max(0, Math.min(1, leanBack));
    s.leanForward = Math.max(0, Math.min(1, leanForward));
    s.lookX = lookX;
    s.lookY = lookY;
    return s;
  }

  /** Am Ende jedes Frames aufrufen. */
  endFrame() {
    this.pressed.clear();
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    window.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('wheel', this._onWheel);
    document.removeEventListener('pointerlockchange', this._onLockChange);
  }
}

export { KEYMAP };
