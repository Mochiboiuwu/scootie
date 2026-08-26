/**
 * Klang komplett synthetisch (WebAudio) — keine Audiodateien noetig.
 * Motorpfeifen, Reifenrollen, Fahrtwind, Regen und ein paar Einzelklaenge.
 */
export class AudioEngine {
  constructor() {
    this.ready = false;
    this.master = null;
    this.vol = { master: 0.7, engine: 0.55, ambient: 0.6 };
  }

  init() {
    if (this.ready) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    const c = this.ctx;

    this.master = c.createGain();
    this.master.gain.value = this.vol.master;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 5;
    comp.connect(c.destination);
    this.master.connect(comp);

    /* ---- Rauschquelle ---- */
    const len = c.sampleRate * 2;
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.2;
    }
    this.noiseBuf = buf;

    /* ---- Motor ----
       Ein E-Scooter surrt, er knattert nicht. Deshalb: weiches Dreieck als
       Grundton, nur eine Prise Saegezahn fuer die Kante, alles durch einen
       flachen Tiefpass ohne Resonanzspitze. */
    this.engGain = c.createGain();
    this.engGain.gain.value = 0;
    const engFilt = c.createBiquadFilter();
    engFilt.type = 'lowpass';
    engFilt.frequency.value = 1200;
    engFilt.Q.value = 0.7;
    this.engFilt = engFilt;
    this.engGain.connect(engFilt).connect(this.master);

    this.osc1 = c.createOscillator();
    this.osc1.type = 'triangle';
    this.osc1.frequency.value = 80;
    this.osc2 = c.createOscillator();
    this.osc2.type = 'sawtooth';
    this.osc2.frequency.value = 160;
    const g2 = c.createGain();
    g2.gain.value = 0.1;
    this.osc1.connect(this.engGain);
    this.osc2.connect(g2).connect(this.engGain);
    this.osc1.start();
    this.osc2.start();

    /* ---- Zweitmotor: leiser Oberton, nur wenn eingeschaltet ---- */
    this.dualGain = c.createGain();
    this.dualGain.gain.value = 0;
    this.osc3 = c.createOscillator();
    this.osc3.type = 'triangle';
    this.osc3.frequency.value = 240;
    this.osc3.connect(this.dualGain).connect(engFilt);
    this.osc3.start();

    /* ---- Bremse: Scheibenbremse, Rauschen durch schmalen Bandpass, wird
       lauter mit Bremskraft und Tempo, verstummt im Stand. ---- */
    this.brakeSrc = c.createBufferSource();
    this.brakeSrc.buffer = buf;
    this.brakeSrc.loop = true;
    this.brakeFilt = c.createBiquadFilter();
    this.brakeFilt.type = 'bandpass';
    this.brakeFilt.frequency.value = 2200;
    this.brakeFilt.Q.value = 3.5;
    this.brakeGain = c.createGain();
    this.brakeGain.gain.value = 0;
    this.brakeSrc.connect(this.brakeFilt).connect(this.brakeGain).connect(this.master);
    this.brakeSrc.start();

    /* ---- Rekuperation (E-ABS): eigener leiser Oberton statt Stille —
       Staerke haengt an echten Rekuperations-Watt, nicht geraten. Bewusst
       ein eigener Klang statt den Fahr-Motorton lauter zu machen, sonst
       klingt Rekuperationsbremsen wie Beschleunigen. ---- */
    this.regenGain = c.createGain();
    this.regenGain.gain.value = 0;
    const regenFilt = c.createBiquadFilter();
    regenFilt.type = 'lowpass';
    regenFilt.frequency.value = 900;
    this.regenFilt = regenFilt;
    this.regenGain.connect(regenFilt).connect(this.master);
    this.oscRegen = c.createOscillator();
    this.oscRegen.type = 'triangle';
    this.oscRegen.frequency.value = 100;
    this.oscRegen.connect(this.regenGain);
    this.oscRegen.start();

    /* ---- Reifen ---- */
    this.rollSrc = c.createBufferSource();
    this.rollSrc.buffer = buf;
    this.rollSrc.loop = true;
    this.rollFilt = c.createBiquadFilter();
    this.rollFilt.type = 'bandpass';
    this.rollFilt.frequency.value = 320;
    this.rollFilt.Q.value = 0.9;
    this.rollGain = c.createGain();
    this.rollGain.gain.value = 0;
    this.rollSrc.connect(this.rollFilt).connect(this.rollGain).connect(this.master);
    this.rollSrc.start();

    /* ---- Fahrtwind ---- */
    this.windSrc = c.createBufferSource();
    this.windSrc.buffer = buf;
    this.windSrc.loop = true;
    this.windFilt = c.createBiquadFilter();
    this.windFilt.type = 'highpass';
    this.windFilt.frequency.value = 900;
    this.windGain = c.createGain();
    this.windGain.gain.value = 0;
    this.windSrc.connect(this.windFilt).connect(this.windGain).connect(this.master);
    this.windSrc.start();

    /* ---- Regen ---- */
    this.rainSrc = c.createBufferSource();
    this.rainSrc.buffer = buf;
    this.rainSrc.loop = true;
    const rf = c.createBiquadFilter();
    rf.type = 'bandpass';
    rf.frequency.value = 2600;
    rf.Q.value = 0.55;
    this.rainGain = c.createGain();
    this.rainGain.gain.value = 0;
    this.rainSrc.connect(rf).connect(this.rainGain).connect(this.master);
    this.rainSrc.start();

    /* ---- Stadt-Grundrauschen ---- */
    this.cityGain = c.createGain();
    this.cityGain.gain.value = 0;
    const cs = c.createBufferSource();
    cs.buffer = buf;
    cs.loop = true;
    const cf = c.createBiquadFilter();
    cf.type = 'lowpass';
    cf.frequency.value = 380;
    cs.connect(cf).connect(this.cityGain).connect(this.master);
    cs.start();

    this.ready = true;
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  setVolumes(v) {
    Object.assign(this.vol, v);
    if (this.master) this.master.gain.value = this.vol.master;
  }

  /**
   * @param s {speed, throttle, top, onGround, slip, wet, rain, brake, surface,
   *           motorW, motorPeakW, regenW, regenPeakW}
   */
  update(dt, s) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const k = (node, v) => node.setTargetAtTime(v, t, 0.05);

    /* Tonhoehe kommt aus der tatsaechlichen Geschwindigkeit (Motordrehzahl
       haengt am Rad), nicht mehr aus dem Verhaeltnis zur Modus-Hoechst-
       geschwindigkeit. Sonst blieb der Motor nach einem Herunterschalten
       (z.B. Sport bei 46 km/h auf Walk) auf voller Drehzahl haengen, obwohl
       das physikalisch keinen Sinn ergibt — die Drehzahl kennt den
       gewaehlten Modus gar nicht. 16 m/s ist eine generische Referenz
       (~58 km/h), funktioniert unabhaengig vom konkreten Scooter. */
    const speedRel = Math.min(1.3, s.speed / 16);
    const freq = 48 + speedRel * 190 + (s.throttle || 0) * 26;
    k(this.osc1.frequency, freq);
    k(this.osc2.frequency, freq * 2.02);
    k(this.osc3.frequency, freq * 3.03);
    k(this.engFilt.frequency, 520 + speedRel * 1900);

    /* Lautstaerke/Anstrengung kommt, wo bekannt, aus der echten
       elektrischen Last (W gegen Spitzenleistung) statt nur aus dem
       Gasgriff — ein Motor unter Volllast klingt anders als einer, der nur
       mitlaeuft. Ohne Datenblatt (Arcade-Scooter) faellt das auf den
       Gasgriff zurueck. */
    const loadFrac = s.motorPeakW ? Math.min(1.3, (s.motorW || 0) / s.motorPeakW) : s.throttle || 0;
    const engTarget = (0.006 + loadFrac * 0.028 + speedRel * 0.016) * this.vol.engine;
    k(this.engGain.gain, s.onGround || s.speed > 0.4 ? engTarget : 0.003 * this.vol.engine);
    k(this.dualGain.gain, s.dual ? engTarget * 0.45 : 0);

    const surfBoost = s.surface === 'grass' ? 1.9 : s.surface === 'stairs' ? 2.4 : 1;
    k(this.rollGain.gain, s.onGround ? Math.min(0.26, speedRel * 0.14 * surfBoost + s.slip * 0.16) * this.vol.ambient : 0);
    k(this.rollFilt.frequency, 180 + speedRel * 700 + s.slip * 900);

    k(this.windGain.gain, Math.min(0.16, speedRel * speedRel * 0.14) * this.vol.ambient);
    k(this.rainGain.gain, (s.rain || 0) * 0.16 * this.vol.ambient);
    k(this.cityGain.gain, 0.055 * this.vol.ambient);

    /* Bremse: Zischen/Quietschen, lauter mit Bremskraft und Tempo, stirbt
       im Stand aus. */
    const brakeIntensity = (s.brake || 0) * Math.min(1, speedRel * 1.6 + 0.15);
    k(this.brakeGain.gain, brakeIntensity * 0.14 * this.vol.engine);
    k(this.brakeFilt.frequency, 1600 + brakeIntensity * 1400);

    /* Rekuperation: Staerke aus echtem Rekuperations-Watt gegen den
       Spitzenwert, nicht geraten. */
    const regenFrac = s.regenPeakW ? Math.min(1, (s.regenW || 0) / s.regenPeakW) : 0;
    k(this.oscRegen.frequency, 70 + speedRel * 140);
    k(this.regenGain.gain, regenFrac * 0.05 * this.vol.engine);
  }

  /* ---------------- Einzelklaenge ---------------- */
  ping(freq = 1750, dur = 0.5, type = 'sine', gain = 0.25) {
    if (!this.ready) return;
    const c = this.ctx;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(gain * this.vol.master, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    o.connect(g).connect(this.master);
    o.start();
    o.stop(c.currentTime + dur + 0.02);
  }

  bell() {
    this.ping(2100, 0.9, 'sine', 0.22);
    setTimeout(() => this.ping(3150, 0.7, 'sine', 0.12), 40);
  }

  burst(freq = 400, dur = 0.25, gain = 0.4) {
    if (!this.ready) return;
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = 0.8;
    const g = c.createGain();
    g.gain.setValueAtTime(gain * this.vol.master, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start();
    src.stop(c.currentTime + dur + 0.02);
  }

  land(strength = 1) {
    this.burst(180, 0.22, 0.3 * strength);
    this.ping(90, 0.2, 'sine', 0.2 * strength);
  }
  crash() {
    this.burst(900, 0.5, 0.5);
    this.burst(230, 0.7, 0.45);
    this.ping(140, 0.5, 'sawtooth', 0.18);
  }
  scrape(v = 1) {
    this.burst(1400, 0.16, 0.16 * v);
  }
  bump(strength = 1) {
    this.burst(260, 0.1, 0.2 * Math.min(1.6, 0.5 + strength));
  }
  wheelieLand(strength = 1) {
    this.land(Math.min(1, 0.25 + strength * 0.5));
  }
  ui(up = true) {
    this.ping(up ? 880 : 620, 0.09, 'triangle', 0.09);
  }
}
