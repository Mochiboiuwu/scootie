import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

/**
 * Himmel, Sonne, Mond, Sterne, Nebel und die Umgebungsreflexion (envMap).
 * Steuert den kompletten Tag/Nacht-Zyklus.
 */
export class Environment {
  constructor(scene, renderer, opts = {}) {
    this.scene = scene;
    this.renderer = renderer;
    this.hours = opts.hours ?? 9.5;
    this.timeSpeed = opts.timeSpeed ?? 1;
    this.shadows = opts.shadows ?? true;
    this.shadowDist = opts.shadowDist ?? 90;

    /* ---------- Himmel ---------- */
    this.sky = new Sky();
    this.sky.scale.setScalar(45000);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 3.4;
    u.rayleigh.value = 2.2;
    u.mieCoefficient.value = 0.006;
    u.mieDirectionalG.value = 0.82;
    scene.add(this.sky);

    this.sunPos = new THREE.Vector3();
    this.moonPos = new THREE.Vector3();

    /* ---------- Lichter ---------- */
    this.sun = new THREE.DirectionalLight(0xfff2e0, 3.0);
    this.sun.castShadow = this.shadows;
    if (this.shadows) {
      const d = this.shadowDist;
      this.sun.shadow.mapSize.set(opts.shadowMap ?? 2048, opts.shadowMap ?? 2048);
      this.sun.shadow.camera.left = -d;
      this.sun.shadow.camera.right = d;
      this.sun.shadow.camera.top = d;
      this.sun.shadow.camera.bottom = -d;
      this.sun.shadow.camera.near = 1;
      this.sun.shadow.camera.far = 420;
      this.sun.shadow.bias = -0.0006;
      this.sun.shadow.normalBias = 0.035;
    }
    this.sunTarget = new THREE.Object3D();
    scene.add(this.sunTarget);
    this.sun.target = this.sunTarget;
    scene.add(this.sun);

    this.hemi = new THREE.HemisphereLight(0xbcd6ff, 0x4a4438, 0.28);
    scene.add(this.hemi);

    this.ambient = new THREE.AmbientLight(0x334455, 0.1);
    scene.add(this.ambient);

    /* ---------- Sterne ---------- */
    this.stars = this.makeStars();
    scene.add(this.stars);

    /* ---------- Mond ---------- */
    const moonMat = new THREE.MeshBasicMaterial({ color: 0xdfe8f5, fog: false });
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), moonMat);
    this.moon.scale.setScalar(120);
    scene.add(this.moon);

    /* ---------- Nebel ---------- */
    scene.fog = new THREE.FogExp2(0x9fb3c4, 0.0016);
    this.fogBase = 0.0016;

    /* ---------- Umgebungsreflexion ---------- */
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.pmrem.compileEquirectangularShader();
    this.envScene = new THREE.Scene();
    this.envSky = new Sky();
    this.envSky.scale.setScalar(45000);
    this.envScene.add(this.envSky);

    /* Boden in die Reflexionsumgebung.
       Vorher stand dort nur der Himmel — jede spiegelnde Flaeche bekam also
       auch von UNTEN Himmel zurueck. Chrom und Lack leuchteten dadurch von
       der falschen Seite und wirkten flach und ausgewaschen, weil ihnen der
       dunkle Gegenpol fehlte, den in echt der Asphalt liefert. Genau dieser
       Helligkeitsunterschied zwischen oben und unten laesst eine Oberflaeche
       ueberhaupt erst metallisch aussehen.
       Umgesetzt als Kuppel innerhalb des Himmels, die nur die untere
       Halbkugel fuellt und am Horizont weich auslaeuft. */
    this.envGroundMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uCol: { value: new THREE.Color(0x2b2e33) },
        uFade: { value: 0.07 },
      },
      vertexShader: `
        varying vec3 vDir;
        void main(){
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 uCol;
        uniform float uFade;
        varying vec3 vDir;
        void main(){
          // 1 unterhalb des Horizonts, 0 darueber, dazwischen weich
          float a = smoothstep(uFade, -uFade, vDir.y);
          if (a <= 0.002) discard;
          gl_FragColor = vec4(uCol, a);
        }`,
    });
    this.envGround = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), this.envGroundMat);
    this.envGround.scale.setScalar(40000);
    this.envGround.renderOrder = 1; // nach dem Himmel, ohne Tiefentest darueber
    this.envScene.add(this.envGround);

    this._groundTint = new THREE.Color(0x23262b); // Asphaltton, kein Neuzuweisen pro Bild
    this._envTimer = 99;
    this._lastEnvHour = -99;

    this.night = 0;
    this.wet = 0;
    this.update(0, new THREE.Vector3());
  }

  makeStars() {
    const N = 2200;
    const pos = new Float32Array(N * 3);
    const size = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const u = Math.random() * 2 - 1;
      const t = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const R = 9000;
      const y = Math.abs(u) * R;
      pos[i * 3] = Math.cos(t) * r * R;
      pos[i * 3 + 1] = y * 0.9 + 200;
      pos[i * 3 + 2] = Math.sin(t) * r * R;
      size[i] = 14 + Math.pow(Math.random(), 3) * 46;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: { uOpacity: { value: 0 } },
      vertexShader: `
        attribute float aSize;
        varying float vT;
        void main(){
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize;
          vT = aSize / 60.0;
        }`,
      fragmentShader: `
        uniform float uOpacity;
        varying float vT;
        void main(){
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          float a = smoothstep(0.5, 0.0, d);
          a = pow(a, 2.2);
          gl_FragColor = vec4(vec3(0.86,0.9,1.0), a * uOpacity * (0.45 + vT));
          if (gl_FragColor.a < 0.01) discard;
        }`,
    });
    return new THREE.Points(g, m);
  }

  /** 0..24 */
  setTime(h) {
    this.hours = ((h % 24) + 24) % 24;
    this._envTimer = 99;
  }

  setWet(w) {
    this.wet = w;
  }

  update(dt, focus) {
    this.hours = (this.hours + (dt * this.timeSpeed) / 60) % 24;

    // Sonnenstand
    const t = ((this.hours - 6) / 12) * Math.PI; // 6h = Aufgang, 18h = Untergang
    const elevation = Math.sin(t) * 1.0; // -1..1
    const azimuth = ((this.hours / 24) * Math.PI * 2) + Math.PI * 0.25;
    const elRad = elevation * (Math.PI / 2) * 0.92;
    this.sunPos.set(
      Math.cos(elRad) * Math.sin(azimuth),
      Math.sin(elRad),
      Math.cos(elRad) * Math.cos(azimuth)
    );
    this.moonPos.copy(this.sunPos).multiplyScalar(-1);

    const elev = this.sunPos.y;
    // 1 = tiefe Nacht
    const night = THREE.MathUtils.clamp((0.09 - elev) / 0.28, 0, 1);
    this.night = night;
    const dusk = 1 - Math.abs(THREE.MathUtils.clamp(elev / 0.16, -1, 1)); // 1 direkt am Horizont

    this.sky.material.uniforms.sunPosition.value.copy(this.sunPos);
    this.sky.material.uniforms.turbidity.value = 2.6 + dusk * 5.5 + this.wet * 5.5;
    this.sky.material.uniforms.rayleigh.value = 1.1 + dusk * 2.4 - this.wet * 0.5;
    this.sky.material.uniforms.mieCoefficient.value = 0.004 + dusk * 0.014 + this.wet * 0.01;

    // Sonnenlicht
    const dir = this.sunPos.clone().multiplyScalar(220);
    this.sunTarget.position.set(focus.x, 0, focus.z);
    this.sun.position.set(focus.x + dir.x, Math.max(12, dir.y), focus.z + dir.z);

    const dayI = THREE.MathUtils.clamp(elev * 3.4, 0, 1);
    const sunColor = new THREE.Color().setHSL(
      THREE.MathUtils.lerp(0.055, 0.12, THREE.MathUtils.clamp(elev * 2.2, 0, 1)),
      THREE.MathUtils.lerp(0.85, 0.22, THREE.MathUtils.clamp(elev * 2.4, 0, 1)),
      0.62
    );
    if (night > 0.55) {
      // Mondlicht
      const md = this.moonPos.clone().multiplyScalar(220);
      this.sun.position.set(focus.x + md.x, Math.max(20, md.y), focus.z + md.z);
      this.sun.color.setHex(0x9fb6d8);
      this.sun.intensity = 0.85 * (1 - this.wet * 0.5);
    } else {
      this.sun.color.copy(sunColor);
      this.sun.intensity = (0.2 + dayI * 3.4) * (1 - this.wet * 0.6);
    }

    this.hemi.intensity = THREE.MathUtils.lerp(0.3, 0.17, night) * (1 - this.wet * 0.25);
    this.hemi.color.setHSL(0.58, 0.45, THREE.MathUtils.lerp(0.72, 0.24, night));
    this.hemi.groundColor.setHSL(0.09, 0.28, THREE.MathUtils.lerp(0.3, 0.06, night));
    this.ambient.intensity = THREE.MathUtils.lerp(0.07, 0.11, night);
    this.ambient.color.setHSL(0.6, 0.4, THREE.MathUtils.lerp(0.35, 0.16, night));

    // Sterne / Mond
    this.stars.material.uniforms.uOpacity.value = THREE.MathUtils.clamp((night - 0.25) * 1.6, 0, 1) * (1 - this.wet * 0.85);
    this.stars.position.set(focus.x, 0, focus.z);
    this.moon.position.set(
      focus.x + this.moonPos.x * 6000,
      this.moonPos.y * 6000,
      focus.z + this.moonPos.z * 6000
    );
    this.moon.visible = this.moonPos.y > -0.05;
    this.moon.material.color.setScalar(THREE.MathUtils.lerp(0.35, 1.0, THREE.MathUtils.clamp(night * 1.4, 0, 1)));

    // Nebel
    const fogNight = new THREE.Color(0x0a1220);
    const fogDay = new THREE.Color(0xa9bccd);
    const fogDusk = new THREE.Color(0xd79a68);
    const c = fogDay.clone().lerp(fogDusk, dusk * 0.8).lerp(fogNight, night);
    if (this.wet > 0) c.lerp(new THREE.Color(0x6b7783), this.wet * 0.55);
    this.scene.fog.color.copy(c);
    this.scene.background = null;
    this.scene.fog.density = this.fogBase * (1 + this.wet * 2.6) * THREE.MathUtils.lerp(1, 1.35, night);

    /* Umgebungsreflexion neu berechnen ist teuer (PMREM ueber die ganze
       Himmelskugel). Deshalb nur, wenn die Sonne wirklich ein Stueck weiter
       gewandert ist — und hoechstens alle paar Sekunden. */
    this._envTimer += dt;
    const moved = this._lastSunY == null ? 1 : Math.abs(this.sunPos.y - this._lastSunY);
    if (this._envTimer > 3 && (moved > 0.012 || this._envTimer > 20)) {
      this._envTimer = 0;
      this._lastSunY = this.sunPos.y;
      this.refreshEnv();
    }
  }

  refreshEnv() {
    const u = this.envSky.material.uniforms;
    const su = this.sky.material.uniforms;
    u.sunPosition.value.copy(su.sunPosition.value);
    u.turbidity.value = su.turbidity.value;
    u.rayleigh.value = su.rayleigh.value;
    u.mieCoefficient.value = su.mieCoefficient.value;
    u.mieDirectionalG.value = su.mieDirectionalG.value;

    /* Bodenton aus dem aktuellen Licht ableiten statt fest zu verdrahten:
       die Nebelfarbe traegt den Tag/Daemmerung/Nacht-Verlauf bereits
       korrekt. Der Asphalt schluckt davon den groessten Teil (Albedo grob
       0.15) und zieht die Faerbung ins Neutrale. Nass wird er dunkler --
       glaenzt dafuer staerker, worum sich applyWetness kuemmert. */
    this.envGroundMat.uniforms.uCol.value
      .copy(this.scene.fog.color)
      .lerp(this._groundTint, 0.55)
      .multiplyScalar(THREE.MathUtils.lerp(0.4, 0.15, this.night) * (1 - this.wet * 0.25));

    const rt = this.pmrem.fromScene(this.envScene, 0.06);
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt;
    this.scene.environment = rt.texture;
    /* Etwas hoeher als vorher: die untere Halbkugel liefert jetzt Boden
       statt Himmel, die Umgebung ist dadurch insgesamt dunkler geworden. */
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.76, 0.38, this.night);
    if (this.onEnv) this.onEnv(rt.texture);
  }

  dispose() {
    this.pmrem.dispose();
    if (this.envRT) this.envRT.dispose();
  }
}
