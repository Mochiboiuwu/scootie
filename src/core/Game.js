import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import { resistanceN, packVoltage } from '../entities/techModel.js';
import { settings, saveSettings, preset } from './Settings.js';
import { Input } from './Input.js';
import { CameraRig } from './CameraRig.js';
import { AudioEngine } from './Audio.js';
import { RenderSystem } from '../render/Renderer.js';
import { Garage } from '../world/Garage.js';
import { City, TILE, ROAD_HALF } from '../world/City.js';
import { Environment } from '../world/Sky.js';
import { Weather } from '../world/Weather.js';
import { Player } from '../entities/Player.js';
import { SCOOTERS, findScooter, CUSTOM_MODELS } from '../entities/scooterDefs.js';
import { buildScooter } from '../entities/ScooterBuilder.js';
import { HUD } from '../ui/HUD.js';
import { Menu } from '../ui/Menu.js';
import { i18n } from '../i18n/index.js';

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.state = 'loading';
    this.clock = new THREE.Clock();
    this.showcaseAngle = 0;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(settings.fov, 1, 0.15, 3000);

    const q = preset();
    this.render = new RenderSystem(canvas, this.scene, this.camera, {
      pixelRatio: q.pixelRatio,
      bloom: q.bloom && settings.bloom,
      aa: q.aa,
      msaa: q.msaa,
      aniso: q.aniso,
      ao: q.ao && settings.ao,
      shadows: settings.shadows,
    });

    this.input = new Input(canvas);
    this.audio = new AudioEngine();
    this.hud = new HUD();
    this.rig = new CameraRig(this.camera, { fov: settings.fov, shake: settings.shake, invertY: settings.invertY });
    this.gltf = new GLTFLoader();

    this.menu = new Menu({
      play: () => this.startRide(),
      resume: () => this.resume(),
      toMenu: () => this.toMenu(),
      onPanel: (p) => this.onPanel(p),
      selectScooter: (id, paint) => this.selectScooter(id, paint),
      importFile: (f) => this.importFile(f),
      settingChanged: (k, v) => this.applySetting(k, v),
      removableParts: (id) => this.removablePartsFor(id),
      togglePart: (id, part, on) => this.togglePart(id, part, on),
      garageStart: () => this.garageToggleStart(),
      garageState: () => this.garageState(),
      scrapeAngle: () => {
        const a = this.player?.scrapeInfo?.angle;
        return a == null || !isFinite(a) ? null : (a * 180) / Math.PI;
      },
      onClick: () => {
        this.audio.init();
        this.audio.resume();
        this.audio.ui();
      },
    });

    i18n.set(settings.lang);
    window.addEventListener('scootie:gamepad', (e) => {
      if (e.detail.connected) this.hud.toastMsg('Gamepad: ' + e.detail.id.slice(0, 32), true);
    });
  }

  /* ============================================================ Aufbau */
  async boot() {
    const q = preset();
    this.menu.setLoading(0.04, 'loadCity');

    this.city = new City(this.scene, { props: q.props, shadows: settings.shadows });
    await this.city.build((p, key) => this.menu.setLoading(0.04 + p * 0.7, key));

    this.menu.setLoading(0.78, 'loadLight');
    this.env = new Environment(this.scene, this.render.renderer, {
      hours: settings.timeOfDay,
      timeSpeed: settings.timeSpeed,
      shadows: settings.shadows,
      shadowMap: q.shadowMap,
      shadowDist: q.shadowDist,
    });
    this.weather = new Weather(this.scene, { count: q.rainCount, mode: settings.rain });
    this.weather.onChange((s) => {
      if (this.state !== 'playing') return;
      this.hud.toastMsg(s === 'rain' ? 'toastRain' : 'toastDry');
    });

    this.menu.setLoading(0.86, 'loadScooters');
    this.player = new Player(this.scene, { shadows: settings.shadows, rider: settings.showRider });
    await this.loadCustomScooters();

    let def = this.menu.allScooters.find((s) => s.id === settings.scooter) || SCOOTERS[0];
    if (def.wip) def = SCOOTERS[0]; // Scooter in Arbeit sind nicht fahrbar
    await this.applyScooter(def, this.menu.paintColor(def));

    // Startpunkt: Hauptplatz
    this.showcasePos = new THREE.Vector3(TILE * 0.5, 0, TILE * 0.5 - ROAD_HALF - 3);
    this.player.physics.reset(this.showcasePos.clone(), Math.PI * 0.85);
    this.player.physics.pos.y = this.city.groundHeight(this.showcasePos.x, this.showcasePos.z);

    /* DEV: statisches G2 direkt neben dem Spawn, zum Groessenvergleich mit
       dem G4 (oder was sonst gerade eingestellt ist). Rein dekorativ, keine
       Physik -- einfach wieder entfernen, sobald der Vergleich nicht mehr
       gebraucht wird. */
    const refDef = SCOOTERS.find((s) => s.id === 'kukirin-g2');
    if (refDef) {
      const ref = buildScooter(refDef, refDef.paints[0], { shadows: settings.shadows });
      // Nur an diesem Vergleichsmodell weg, nicht am echten G2 (der hat die
      // Abschraub-Option in der Garage) -- soll man beim Vergleichen
      // einfach nicht sehen muessen.
      if (ref.parts?.fenderRear) ref.parts.fenderRear.parent?.remove(ref.parts.fenderRear);
      const rx = this.showcasePos.x + 1.9;
      const rz = this.showcasePos.z;
      ref.group.position.set(rx, this.city.groundHeight(rx, rz), rz);
      ref.group.rotation.y = Math.PI * 0.85;
      this.scene.add(ref.group);
    }

    this.env.update(0, this.player.physics.pos);
    this.city.setNight(this.env.night);

    this.menu.setLoading(1, 'loadReady');
    await new Promise((r) => setTimeout(r, 380));

    this.state = 'menu';
    this.menu.show('menu');
    this.hud.show(false);
    this.loop();
  }

  /* ============================================================ Scooter */
  async loadCustomScooters() {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}scooters-manifest.json`, { cache: 'no-store' });
      if (!res.ok) return;
      const list = await res.json();
      for (const entry of list) {
        const ov = CUSTOM_MODELS[entry.file];
        if (ov) {
          /* Sondermodell: Fahrwerte, Stufen und Datenblatt eines eingebauten
             Scooters, aber das Aussehen aus der .glb. Ohne eigene Lackfarben
             (der Import bringt seine Materialien mit). */
          const base = findScooter(ov.base);
          this.menu.addCustom({
            ...base,
            // eigenes Datenblatt, falls vorhanden -- sonst bleiben die Werte der Basis
            ...(ov.tech ? { tech: ov.tech, derived: ov.derived, stats: ov.stats, modes: ov.modes, dual: null } : {}),
            id: 'glb:' + entry.file,
            name: ov.name,
            custom: true,
            wip: !!ov.wip,
            url: entry.url,
            tag: ov.tag,
            builder: undefined,
            paints: null,
          });
          continue;
        }
        this.menu.addCustom({
          id: 'glb:' + entry.file,
          name: entry.name || entry.file,
          custom: true,
          category: 'arcade',
          url: entry.url,
          tag: {
            de: 'Eigenes Modell aus public/scooters/',
            en: 'Custom model from public/scooters/',
          },
          stats: { ...findScooter('nimbus').stats },
          modes: findScooter('nimbus').modes,
          dual: findScooter('nimbus').dual,
          style: { ...findScooter('nimbus').style },
          paints: null,
        });
      }
      if (list.length) console.info('[Scootie] eigene Scooter gefunden:', list.map((l) => l.file).join(', '));
    } catch (e) {
      /* Manifest fehlt (z.B. statisch geoeffnet) - kein Problem */
    }
  }

  async applyScooter(def, paint) {
    if (def.custom && def.url) {
      /* Laden und Aufbauen getrennt abfangen: beides endete bisher in
         derselben Meldung "Datei konnte nicht geladen werden" -- auch wenn
         die Datei einwandfrei ankam und erst der Aufbau scheiterte. Die
         echte Ursache steht jetzt in der Meldung und in der Konsole. */
      let stage = 'laden';
      try {
        const gltf = await this.gltf.loadAsync(def.url);
        stage = 'aufbauen';
        this.player.setScooter(def, paint, gltf);
      } catch (e) {
        const why = (e && (e.message || e.type)) || String(e);
        console.error(`[Scootie] ${def.url} beim ${stage} gescheitert:`, e);
        this.hud.toastMsg(`${i18n.t('importFail')} (${stage}: ${String(why).slice(0, 90)})`, true);
        // Zurueck auf den G2 -- die eingebauten Arcade-Scooter sind aus der
        // Garage genommen, SCOOTERS[0] waere sonst ein unsichtbarer Eintrag.
        const fb = findScooter('kukirin-g2');
        this.player.setScooter(fb, fb.paints[0]);
        this.currentDef = fb;
        this.applyPartsToPlayer(fb.id);
        this.hud.setScooter(fb.name);
        this.hud.setModeLadder(this.player.physics.modes.map((m) => m.id));
        return;
      }
    } else {
      this.player.setScooter(def, paint);
    }
    this.currentDef = def;
    this.applyPartsToPlayer(def.id);
    this.hud.setScooter(def.name);
    this.hud.setModeLadder(this.player.physics.modes.map((m) => m.id));
  }

  async selectScooter(id, paint) {
    const def = this.menu.allScooters.find((s) => s.id === id);
    if (!def) return;
    // Die Werkstatt zeigt immer, was gerade gewaehlt ist
    if (this.inGarage) this.showInGarage(def, paint);
    /* Scooter in Arbeit gibt es nur in der Garage: sie stehen aufgebockt und
       werden NICHT zum Fahrzeug des Spielers -- der behaelt den letzten
       fahrbaren Scooter. */
    if (def.wip) {
      this.audio.ui();
      return;
    }
    const p = this.player.physics;
    const keep = { pos: p.pos.clone(), yaw: p.yaw, vel: p.vel.clone(), battery: p.battery };
    await this.applyScooter(def, paint);
    p.reset(keep.pos, keep.yaw);
    p.vel.copy(keep.vel);
    p.battery = keep.battery;
    settings.scooter = id;
    saveSettings();
    this.audio.ui();
  }

  async importFile(file) {
    if (!/\.(glb|gltf)$/i.test(file.name)) {
      this.hud.toastMsg('importFail');
      return;
    }
    const url = URL.createObjectURL(file);
    try {
      const gltf = await this.gltf.loadAsync(url);
      const def = {
        id: 'drop:' + file.name + ':' + Date.now(),
        name: file.name.replace(/\.(glb|gltf)$/i, '').replace(/[_-]+/g, ' '),
        custom: true,
        category: 'arcade',
        url,
        tag: { de: 'Per Drag & Drop geladen', en: 'Loaded by drag & drop' },
        stats: { ...findScooter('nimbus').stats },
        modes: findScooter('nimbus').modes,
        dual: findScooter('nimbus').dual,
        style: { ...findScooter('nimbus').style },
        paints: null,
      };
      this.menu.addCustom(def);
      this.menu.selectedId = def.id;
      this.player.setScooter(def, null, gltf);
      this.currentDef = def;
      this.hud.setScooter(def.name);
      this.menu.renderGarage();
      this.hud.toastMsg(i18n.t('importOk') + def.name, true);
      this.audio.ui();
    } catch (e) {
      console.warn(e);
      this.hud.toastMsg('importFail');
    }
  }

  /* ============================================================ Anbauteile */
  /** Schluessel, unter dem der Zustand eines Teils gespeichert wird. */
  static partKey(scooterId, part) {
    return scooterId + ':' + part;
  }

  removablePartsFor(scooterId) {
    if (!this.player || this.currentDef?.id !== scooterId) return [];
    return this.player.removableParts.map((id) => ({
      id,
      on: !settings.removedParts[Game.partKey(scooterId, id)],
    }));
  }

  togglePart(scooterId, part, on) {
    const key = Game.partKey(scooterId, part);
    if (on) delete settings.removedParts[key];
    else settings.removedParts[key] = true;
    saveSettings();
    this.applyPartsToPlayer(scooterId);
    this.audio.ui(on);
  }

  applyPartsToPlayer(scooterId) {
    if (!this.player) return;
    const removed = {};
    for (const id of this.player.removableParts) {
      if (settings.removedParts[Game.partKey(scooterId, id)]) removed[id] = true;
    }
    this.player.applyRemovedParts(removed);
  }

  /* ============================================================ Zustaende */
  onPanel(p) {
    this.panelMode = p;
    this.input.enabled = false;
    if (p === 'garage') this.enterGarage();
    else if (this.inGarage) this.leaveGarage();
  }

  /* ============================================================ Werkstatt */
  /** Garage oeffnen: ab jetzt wird die Werkstatt statt der Stadt gerendert. */
  enterGarage() {
    if (this.inGarage) return;
    if (!this.garage) this.garage = new Garage(this.render.renderer, this.camera);
    this.inGarage = true;
    this.render.setScene(this.garage.scene, this.camera);
    this.garage.enter(document.getElementById('garage'));
    this.showInGarage(this.menu.allScooters.find((s) => s.id === this.menu.selectedId), null);
  }

  leaveGarage() {
    if (!this.inGarage) return;
    this.inGarage = false;
    this.garage.leave();
    this.render.setScene(this.scene, this.camera);
    this.camera.fov = settings.fov;
    this.camera.updateProjectionMatrix();
    // Ein aufgebockter Scooter ist nur in der Garage -- danach wieder auf den
    // fahrbaren zurueck, sonst zeigt die Liste etwas anderes als gefahren wird.
    if (this.currentDef && this.menu.selectedId !== this.currentDef.id) {
      this.menu.selectedId = this.currentDef.id;
      this.menu.renderDetail?.();
    }
  }

  async showInGarage(def, paint) {
    if (!def || !this.garage) return;
    await this.garage.show(def, paint ?? this.menu.paintColor(def), this.gltf);
    this.menu.renderDetail?.();
  }

  garageToggleStart() {
    if (!this.garage) return;
    this.garage.setStarted(!this.garage.started);
    this.audio.ui(this.garage.started);
    this.menu.renderDetail?.();
  }

  /** Fuer die Anzeige im Garagen-Panel. */
  garageState() {
    return { started: !!this.garage?.started, wheels: this.garage?.wheels?.length || 0 };
  }

  startRide() {
    this.audio.init();
    this.audio.resume();
    this.menu.hideAll();
    this.hud.show(true);
    this.state = 'playing';
    this.input.enabled = true;
    this.rig.setMode('chase');
    this.player.setHeadVisible(true);
    this.rig.snap(this.player);
    this.hud.setModeLadder(this.player.physics.modes.map((m) => m.id));
    this.hud.showHelpFor(9);
    this.hud.toastMsg('toastWelcome');
    if (this.env.night > 0.35) {
      this.player.setLights(true);
      this.hud.toastMsg('toastNight');
    }
  }

  pause() {
    this._endFreeCam();
    if (this.state !== 'playing') return;
    this.hud.hideHelp();
    this.state = 'paused';
    this.input.enabled = false;
    this.menu.lastPanel = 'pause';
    this.menu.show('pause');
    this.hud.show(false);
  }

  resume() {
    this.state = 'playing';
    this.menu.hideAll();
    this.hud.show(true);
    this.input.enabled = true;
  }

  /** Freikamera hart beenden (Pause, Menuewechsel, Scooterwechsel). */
  _endFreeCam() {
    if (!this.rig.isFree) return;
    this.rig.leaveFree();
    this.input.freeCam = false;
    this.input.unlockPointer();
    this.hud.setFreeCam(false);
  }

  toMenu() {
    this._endFreeCam();
    this.state = 'menu';
    this.menu.lastPanel = 'menu';
    this.menu.show('menu');
    this.hud.show(false);
    this.input.enabled = false;
    this.player.physics.reset(this.showcasePos.clone(), Math.PI * 0.85);
    this.player.physics.pos.y = this.city.groundHeight(this.showcasePos.x, this.showcasePos.z);
  }

  /* ============================================================ Einstellungen live */
  applySetting(key, value) {
    switch (key) {
      case 'quality':
        this.render.applyQuality(preset(), settings);
        break;
      case 'shadows':
        this.render.renderer.shadowMap.enabled = value;
        this.env.sun.castShadow = value;
        this.render.applyQuality(preset(), settings);
        break;
      case 'bloom':
        this.render.bloom.enabled = value && preset().bloom;
        break;
      case 'ao':
        this.render.gtao.enabled = value && !!preset().ao;
        break;
      case 'shake':
        this.rig.shakeEnabled = value;
        break;
      case 'fov':
        this.rig.baseFov = value;
        break;
      case 'invertY':
        this.rig.invertY = value;
        break;
      case 'showRider':
        this.player.setRiderVisible(value);
        break;
      case 'volMaster':
      case 'volEngine':
      case 'volAmbient':
        this.audio.setVolumes({ master: settings.volMaster, engine: settings.volEngine, ambient: settings.volAmbient });
        break;
      case 'timeOfDay':
        this.env.setTime(value);
        break;
      case 'timeSpeed':
        this.env.timeSpeed = value;
        break;
      case 'rain':
        this.weather.setMode(value);
        break;
      case 'streetLights':
        this.city.lampLights.forEach((l) => (l.visible = false));
        break;
      default:
        break;
    }
  }

  /* ============================================================ Ereignisse */
  handleEvents() {
    const evs = this.player.physics.drainEvents();
    for (const e of evs) {
      switch (e.type) {
        case 'wheelie':
          this.hud.popup('popWheelie');
          this.audio.ping(1200, 0.12, 'triangle', 0.1);
          break;
        case 'land':
          this.audio.land(Math.min(1, 0.4 + e.value));
          this.rig.addShake(Math.min(0.7, e.value * 0.5));
          if (e.value > 0.75) this.hud.popup('popAir');
          break;
        case 'mode':
          this.hud.popup(i18n.t('mode_' + e.value), true);
          break;
        case 'dual':
          this.hud.popup(i18n.t(e.value ? 'dualOn' : 'dualOff'), true);
          this.audio.ping(e.value ? 760 : 430, 0.22, 'triangle', 0.12);
          break;
        case 'noDual':
          this.hud.toastMsg('noDual');
          break;
        case 'bump':
          this.audio.bump(Math.min(2, e.value * 4));
          this.rig.addShake(0.12);
          break;
        case 'wheelieLand':
          this.audio.wheelieLand(Math.min(1, e.value / 2.5));
          break;
        case 'scrape':
          this.audio.scrape(Math.min(1, e.value / 6));
          this.rig.addShake(0.2);
          break;
        case 'grind':
          // hinten setzt etwas auf
          this.audio.scrape(0.5 + Math.min(0.5, e.value * 2));
          this.rig.addShake(0.1);
          break;
        case 'crash':
          this.audio.crash();
          this.hud.crashFlash();
          this.hud.popup('popCrash');
          this.rig.addShake(1.2);
          break;
        case 'topspeed':
          this.hud.popup('popTop');
          break;
        default:
          break;
      }
    }
  }

  /**
   * Telemetrie fuer die Entwickler-Anzeige. Nur gebaut, wenn die Optionen
   * an sind — sonst kostet es jeden Frame String-Arbeit fuer nichts.
   */
  _devBlocks() {
    if (!settings.devMode) return null;
    const p = this.player.physics;
    const def = this.currentDef;
    const tech = p.s?.tech;
    const b = [];
    const n = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');

    if (settings.devElectric) {
      const rows = [];
      if (tech) {
        rows.push(['V', n(p.packV, 1) + ' V']);
        rows.push(['A', n(p.motorA, 1) + ' A']);
        rows.push(['W', Math.round(p.motorW || 0) + ' W', (p.motorW || 0) > tech.motorPeakW * 1.25]);
        rows.push(['A Phase', n(p.phaseA, 0) + ' A']);
        rows.push(['Tastgrad', Math.round((p.duty || 0) * 100) + ' %']);
        rows.push(['W Achse', Math.round(p.axleW || 0) + ' W']);
        rows.push(['W Kupfer', Math.round(p.copperW || 0) + ' W']);
        rows.push(['Sag', n(packVoltage(tech, p.battery) - p.packV, 2) + ' V']);
        rows.push(['davon traege', n(p.polV, 2) + ' V']);
      } else {
        rows.push(['Elektrik', 'Arcade']);
      }
      rows.push(['Akku', Math.round(p.battery * 100) + ' %', p.battery < 0.1]);
      b.push({ title: 'Elektrik', rows });
    }

    if (settings.devDrive) {
      const v = Math.abs(p.speed);
      const rows = [
        ['Stufe', p.modeId + (p.dual ? ' +2M' : '')],
        ['v', n(p.speedKmh, 1) + ' km/h'],
        ['Limit', Number.isFinite(p.modeTop) ? n(p.modeTop * 3.6, 1) + ' km/h' : 'offen'],
      ];
      if (tech) {
        rows.push(['Vortrieb', Math.round(p.driveN || 0) + ' N']);
        rows.push(['Widerstand', Math.round(resistanceN(p.s.derived, v)) + ' N']);
        rows.push(['Hangabtrieb', n(p.slopeAcc * p.s.mTotal, 0) + ' N']);
        rows.push(['Rekuperation', Math.round(p.regenW || 0) + ' W']);
        rows.push(['Schleppmoment', Math.round(p.overrunN || 0) + ' N', (p.overrunN || 0) > 5]);
        rows.push(['Leerlauf v', n((p.noLoadV || 0) * 3.6, 1) + ' km/h']);
      }
      b.push({ title: 'Antrieb', rows });
    }

    if (settings.devPhysics) {
      const rows = [
        ['Untergrund', p.surface],
        ['Schlupf', n(p.slip, 2), p.slip > 0.9],
        ['Neigung', n((p.roll * 180) / Math.PI, 1) + '°'],
        ['Wheelie', n((p.pitch * 180) / Math.PI, 1) + '°', p.pitch > (p.riskPitch ?? 9)],
        ['Drehrate', n(p.pitchVel, 2) + ' rad/s'],
        ['Kontrolle', n((p.control ?? 1) * 100, 0) + ' %', (p.control ?? 1) < 0.4],
        ['Aufsetzen', Number.isFinite(p.scrapePitch) ? n((p.scrapePitch * 180) / Math.PI, 1) + '°' : '—'],
        ['Boden', p.onGround ? 'ja' : 'nein'],
      ];
      const susp = p.s?.suspension;
      if (susp) {
        rows.push(['Feder vorn', Math.round(p.frontSusp * 1000) + ' / ' + Math.round(susp.travelFrontM * 1000) + ' mm']);
        rows.push(['Feder hinten', Math.round(p.rearSusp * 1000) + ' / ' + Math.round(susp.travelRearM * 1000) + ' mm']);
      }
      b.push({ title: 'Fahrwerk', rows });
    }

    if (settings.devPerf) {
      const info = this.render.renderer.info;
      b.push({
        title: 'Leistung',
        rows: [
          ['FPS', Math.round(this.render.fps), this.render.fps < 45],
          ['Draw Calls', info.render.calls],
          ['Dreiecke', (info.render.triangles / 1000).toFixed(0) + 'k'],
          ['Geometrien', info.memory.geometries],
          ['Texturen', info.memory.textures],
        ],
      });
    }

    if (settings.devWorld) {
      const gh = this.city.groundHeight(p.pos.x, p.pos.z);
      const h = Math.floor(this.env.hours);
      const mn = Math.floor((this.env.hours - h) * 60);
      b.push({
        title: 'Welt',
        rows: [
          ['X / Z', n(p.pos.x, 0) + ' / ' + n(p.pos.z, 0)],
          ['Hoehe', n(p.pos.y, 2) + ' m'],
          ['Boden', n(gh, 2) + ' m'],
          ['Zeit', String(h).padStart(2, '0') + ':' + String(mn).padStart(2, '0')],
          ['Nacht', n(this.env.night, 2)],
          ['Naesse', n(this.weather.wet, 2)],
        ],
      });
    }
    return b;
  }

  /**
   * Freie Kamera (V). Sie loest sich komplett vom Scooter, damit man sich
   * das Modell und die Stadt von jeder Seite ansehen kann. Solange sie
   * laeuft, bekommt der Scooter keinen Befehl mehr und rollt aus.
   */
  toggleFreeCam() {
    if (this.rig.isFree) {
      const m = this.rig.leaveFree();
      this.input.freeCam = false;
      this.input.unlockPointer();
      this.player.setHeadVisible(m !== 'first');
      this.hud.setFreeCam(false);
      this.hud.popup(i18n.t('cam_freeOff'), true);
    } else {
      this.rig.enterFree();
      this.input.freeCam = true;
      this.input.lockPointer();
      this.player.setHeadVisible(true);
      this.hud.setFreeCam(true);
      this.hud.popup(i18n.t('cam_free'), true);
    }
    this.audio.ui(this.rig.isFree);
  }

  /* ============================================================ Hauptschleife */
  loop = () => {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, this.clock.getDelta());
    const input = this.input.update(dt);

    if (this.state === 'playing') {
      // Tasten
      if (this.input.hit('pause')) this.pause();
      if (this.input.hit('freecam')) this.toggleFreeCam();

      /* Im Flugmodus liegen Shift, Strg und Leertaste auf der Kamera —
         deshalb bleiben die Fahrbefehle hier komplett aussen vor. */
      const free = this.rig.isFree;
      if (!free && this.input.hit('camera')) {
        const m = this.rig.cycle();
        this.player.setHeadVisible(m !== 'first');
        this.hud.popup(i18n.t('cam_' + m), true);
        this.audio.ui();
      }
      if (!free && this.input.hit('modeUp') && this.player.physics.shiftMode(1)) this.audio.ui(true);
      if (!free && this.input.hit('modeDown') && this.player.physics.shiftMode(-1)) this.audio.ui(false);
      if (!free && this.input.hit('dual')) this.player.physics.toggleDual();
      if (this.input.hit('help')) this.hud.toggleHelp();
      if (this.input.hit('light')) {
        this.player.setLights(!this.player.lightsOn);
        this.audio.ui(this.player.lightsOn);
      }
      if (this.input.hit('horn')) this.audio.bell();
      if (!free && this.input.hit('photo')) {
        this.photo = !this.photo;
        this.hud.show(!this.photo);
        if (this.photo) this.rig.setMode('cine');
        else this.rig.setMode('chase');
      }
      if (!free && this.input.hit('reset')) {
        const p = this.player.physics;
        p.reset(p.lastSafe.clone(), p.lastSafeYaw);
        this.audio.ui(false);
      }

      if (free) this.hud.setFlySpeed(this.input.flySpeed);
      // Entwickler-Telemetrie: hoechstens jeden dritten Frame neu bauen
      if (settings.devMode) {
        this._devTick = ((this._devTick || 0) + 1) % 3;
        if (this._devTick === 0) this.hud.setDev(this._devBlocks());
      } else if (this._devOn) {
        this.hud.setDev(null);
      }
      this._devOn = settings.devMode;

      const wet = this.weather.wet;
      this.player.update(dt, input, this.city, { wet, assist: settings.assist, regen: settings.regen });
      this.handleEvents();
      this.rig.update(dt, this.player, this.city, input);
    } else if (this.inGarage) {
      this.garage.update(dt);
    } else if (this.state === 'menu' || this.menu.current === 'garage') {
      // Menue zeigt den Scooter auf dem Drehteller.
      this.updateShowcase(dt);
    }
    // In der Pause bleibt die Kamera sonst einfach stehen.

    // Welt
    const focus = this.player.physics.pos;
    this.env.update(dt, focus);
    this.weather.update(dt, this.camera.position);
    this.env.setWet(this.weather.wet);
    this.city.setNight(this.env.night);
    this.city.setWet(this.weather.wet);
    if (settings.streetLights) this.city.updateLights(focus);

    // automatisches Licht
    if (this.state === 'playing' && this.env.night > 0.4 && !this.player.lightsOn && !this._autoLight) {
      this._autoLight = true;
      this.player.setLights(true);
    }
    if (this.env.night < 0.15) this._autoLight = false;

    // HUD
    if (this.state === 'playing' && !this.photo) {
      const p = this.player.physics;
      this.hud.update({
        kmh: p.speedKmh,
        maxKmh: p.modeTop * 3.6,
        throttle: input.throttle,
        battery: p.battery,
        wheelie: p.pitch,
        balance: p.pitch / 1.745,
        risk: p.riskPitch ? Math.max(p.pitch / p.riskPitch, p.pitchVel / (p.catchRate || 1)) : 0,
        scraping: p.scraping,
        mode: p.modeId,
        dual: p.dual,
        dualActive: p.dualActive,
        hasDual: !!p.dualSpec,
        hours: this.env.hours,
        rain: this.weather.intensity,
        air: p.airTime,
        units: settings.units,
      });
    }

    // Audio
    const ph = this.player.physics;
    this.audio.update(dt, {
      speed: ph.speed,
      throttle: input.throttle,
      top: ph.modeTop,
      onGround: ph.onGround,
      slip: ph.slip,
      wet: this.weather.wet,
      rain: this.weather.intensity,
      brake: input.brake,
      surface: ph.surface,
      dual: ph.dual,
      motorW: ph.motorW,
      motorPeakW: ph.s.tech?.motorPeakW,
      regenW: ph.regenW,
      regenPeakW: ph.s.tech ? ph.s.tech.regenAmps * (ph.s.derived?.packNomV || 44) : undefined,
    });

    // gleiche Skala wie die Kamera, sonst passt der Bildeffekt nicht dazu
    const speed01 = Math.min(1.3, ph.speed / 10);
    this.render.render(dt, { speed01: this.state === 'playing' ? speed01 : 0, night: this.env.night, wet: this.weather.wet });
    this.input.endFrame();
  };

  /** Kamerafahrt in Menue und Garage. */
  updateShowcase(dt) {
    this.showcaseAngle += dt * (this.panelMode === 'garage' ? 0.22 : 0.11);
    const p = this.player.physics.pos;
    const garage = this.panelMode === 'garage';
    const r = garage ? 3.1 : 7.0;
    const h = garage ? 1.05 : 2.4;
    const a = this.showcaseAngle;
    this.camera.position.set(p.x + Math.sin(a) * r, p.y + h + (garage ? 0 : Math.sin(a * 0.7) * 0.5), p.z + Math.cos(a) * r);

    // In der Garage sitzt das Modell rechts im Bild
    const look = new THREE.Vector3(p.x, p.y + (garage ? 0.62 : 1.1), p.z);
    if (garage) {
      const rightVec = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
      look.addScaledVector(rightVec, -1.25);
    }
    this.camera.lookAt(look);
    this.camera.fov = garage ? 42 : 55;
    this.camera.updateProjectionMatrix();

    // Fahrer und Modell auch im Menue lebendig halten
    if (this.player.model) {
      this.player.update(
        dt,
        { throttle: 0, brake: 0, steer: 0, leanBack: 0, leanForward: 0, jump: false, jumpHeld: false, boost: false, lookX: 0, lookY: 0 },
        this.city,
        { wet: this.weather.wet, assist: true }
      );
      if (this.player.model.steer) this.player.model.steer.rotation.y = Math.sin(a * 0.8) * 0.12;
    }
  }
}
