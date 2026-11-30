import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { setTextureAnisotropy } from '../world/textures.js';

/** Leichte Farbkorrektur + Vignette am Ende der Kette. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.34 },
    uSat: { value: 1.14 },
    uContrast: { value: 1.1 },
    uSpeed: { value: 0.0 },
    uTint: { value: new THREE.Color(1, 1, 1) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uVignette, uSat, uContrast, uSpeed;
    uniform vec3 uTint;
    varying vec2 vUv;

    void main(){
      vec2 c = vUv - 0.5;
      float r = length(c);

      /* Radialer Tempo-Wischer.
         In der Bildmitte bleibt alles scharf, zum Rand hin wird zunehmend
         Richtung Mitte verschmiert — das ist der Effekt, der Geschwindigkeit
         verkauft. Eine reine UV-Verzerrung (vorher) sieht man schlicht nicht. */
      float amt = uSpeed * 0.055 * smoothstep(0.14, 0.80, r);
      vec3 col;
      if (amt > 0.0015) {
        col = vec3(0.0);
        for (int i = 0; i < 6; i++) {
          float t = float(i) / 5.0;
          col += texture2D(tDiffuse, vUv - c * (amt * t)).rgb;
        }
        col /= 6.0;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      // Sättigung
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSat);
      // Kontrast
      col = (col - 0.5) * uContrast + 0.5;
      col *= uTint;
      // Vignette, zieht mit dem Tempo leicht zu
      float v = smoothstep(0.95, 0.28, r * 1.42);
      col *= mix(1.0, v, uVignette);

      gl_FragColor = vec4(clamp(col, 0.0, 1.6), 1.0);
    }
  `,
};

export class RenderSystem {
  constructor(canvas, scene, camera, opts = {}) {
    this.scene = scene;
    this.camera = camera;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      /* Das Canvas selbst braucht kein AA: gerendert wird ohnehin in die
         Ziele des EffectComposer, das Canvas bekommt nur noch das fertige
         Vollbild-Dreieck. Die eigentliche Glaettung passiert eine Ebene
         tiefer per MSAA auf renderTarget1 (siehe unten). */
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setClearColor(0x0a0e13, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = opts.shadows !== false;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.maxPixelRatio = opts.pixelRatio ?? 1;
    this.useBloom = opts.bloom !== false;
    this.useAA = opts.aa !== false;
    this._msaa = opts.msaa ?? 4;
    /* Vor dem Bau der Stadt gesetzt: der Wert ist der Vorgabewert fuer alle
       Texturen, die danach erzeugt werden — nachtraegliches Umsetzen wirkt
       aber genauso (siehe setTextureAnisotropy). */
    this.setAniso(opts.aniso ?? 8);

    /* ---------------- Composer mit echtem Multisampling ----------------
       SMAA allein reicht nicht: es ist ein Nachfilter, der Kanten aus dem
       FERTIGEN Bild erraet. Wo eine Kante duenner als ein Pixel ist —
       Laternenmasten, Speichen, die Lenkerstreben des G4 — steht im Bild
       gar keine durchgehende Kante mehr, die es finden koennte; solche
       Linien zerfallen in Punkte und flackern bei jeder Bewegung.
       MSAA setzt eine Stufe frueher an und tastet die Geometrie selbst
       mehrfach pro Pixel ab, loest das Problem also an der Wurzel.
       SMAA bleibt trotzdem drin: es glaettet, was MSAA prinzipbedingt
       nicht sieht (Kanten INNERHALB einer Flaeche — Texturuebergaenge,
       harte Specular-Kanten, Bloom-Raender). */
    const rt1 = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: this._msaa,
    });
    rt1.texture.name = 'EffectComposer.rt1';
    this.composer = new EffectComposer(this.renderer, rt1);

    /* Der Composer klont rt1 als zweiten Puffer — inklusive Multisampling,
       das dort aber niemand braucht: in den zweiten Puffer schreiben nur
       noch Vollbild-Passes, die gar keine Geometriekanten erzeugen. Bei
       Ultra (8x, HalfFloat) waeren das ueber 200 MB VRAM fuer nichts.
       Deshalb gegen ein einfaches Ziel tauschen. Damit das sicher ist,
       muss rt1 immer das Ziel des Szenen-Renderings bleiben — der
       Composer wechselt die Rollen der beiden Puffer sonst je nach Anzahl
       aktiver Passes von Bild zu Bild. Genau das faengt render() unten ab. */
    this.composer.renderTarget2.dispose();
    const rt2 = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    rt2.texture.name = 'EffectComposer.rt2';
    this.composer.renderTarget2 = rt2;
    this.composer.readBuffer = rt2;
    this.composer.writeBuffer = rt1;

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    /* Umgebungsverdeckung.
       Bisher fehlte der Szene jede Verschattung in Ecken und an
       Beruehrpunkten: Reifen, Poller und Baeume standen ohne jeden
       dunklen Ansatz auf dem Platz und wirkten dadurch eher aufgeklebt
       als hingestellt. Der Sonnenschatten allein loest das nicht — er
       faellt nur aus EINER Richtung und verschwindet im Schatten oder
       nachts voellig, waehrend die Verdeckung durch Umgebungslicht
       immer da ist.
       Kostet einen zusaetzlichen Geometriedurchlauf fuer Tiefe und
       Normalen, deshalb erst ab der Stufe "Hoch". */
    /* Mit echter Groesse anlegen, nicht mit 1x1 wie die uebrigen Passes:
       GTAO legt im Konstruktor Tiefen-/Normalen-Ziele UND daraus abgeleitete
       Kernel an. Bei 1x1 quittiert der Kontext das beim Start mit
       GL_INVALID_VALUE. resize() zieht danach ohnehin auf die genaue
       Fenstergroesse nach. */
    this.gtao = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
    this.gtao.output = GTAOPass.OUTPUT.Default;
    this.gtao.updateGtaoMaterial({
      /* Radius in Metern, nicht in Pixeln: der Effekt soll die Kontaktzone
         am Boden treffen (Reifenaufstandspunkt, Fuss einer Laterne) und
         nicht ganze Haeuserfluchten zuschmieren. */
      screenSpaceRadius: false,
      radius: 0.7,
      distanceExponent: 1.0,
      thickness: 1.0,
      /* Achtung, kein Faktor sondern ein Exponent (ao = pow(ao, scale)) --
         bei 1.0 passiert also gar nichts. Am Bild eingestellt: 4.0 liess
         den Scooter absaufen und frass die Deckrippen und die orangen
         Akzente mit, 1.8 gibt Tiefe ohne Detailverlust. */
      scale: 1.8,
      samples: 12,
    });
    this.gtao.blendIntensity = 0.6;
    this.gtao.enabled = opts.ao !== false;
    this.composer.addPass(this.gtao);

    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.72, 0.86);
    this.bloom.enabled = this.useBloom;
    this.composer.addPass(this.bloom);

    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);

    this.smaa = new SMAAPass(1, 1);
    this.smaa.enabled = this.useAA;
    this.composer.addPass(this.smaa);

    this.output = new OutputPass();
    this.composer.addPass(this.output);

    this.resize();
    window.addEventListener('resize', () => this.resize());

    this.frames = 0;
    this.fps = 60;
    this._acc = 0;
  }

  /** Andere Szene rendern (z.B. die Werkstatt statt der Stadt). Die
   *  Nachbearbeitungskette bleibt dieselbe -- nur RenderPass und AO muessen
   *  wissen, was sie ansehen sollen. */
  setScene(scene, camera = this.camera) {
    this.scene = scene;
    this.camera = camera;
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    this.gtao.scene = scene;
    this.gtao.camera = camera;
  }

  /** Anisotropie aus dem Preset, aber nie ueber das, was die Karte kann. */
  setAniso(n) {
    setTextureAnisotropy(Math.min(n ?? 8, this.renderer.capabilities.getMaxAnisotropy()));
  }

  /** Multisampling-Stufe umschalten (0 = aus). */
  setMsaa(n) {
    const want = Math.max(0, n | 0);
    if (want === this._msaa) return;
    this._msaa = want;
    const rt = this.composer.renderTarget1;
    rt.samples = want;
    /* Die Sample-Zahl wird beim Anlegen des Framebuffers eingebacken.
       dispose() gibt ihn frei, das naechste Bild legt ihn mit dem neuen
       Wert neu an — der uebliche Weg, das zur Laufzeit zu wechseln. */
    rt.dispose();
  }

  applyQuality(preset, settings) {
    this.maxPixelRatio = preset.pixelRatio;
    this.useBloom = preset.bloom && settings.bloom;
    this.bloom.enabled = this.useBloom;
    this.useAA = preset.aa;
    this.smaa.enabled = preset.aa;
    this.setMsaa(preset.msaa ?? 0);
    this.setAniso(preset.aniso);
    this.gtao.enabled = !!preset.ao && settings.ao !== false;
    this.renderer.shadowMap.enabled = settings.shadows;
    this.scene.traverse((o) => {
      if (o.material) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach((m) => (m.needsUpdate = true));
      }
    });
    this.resize();
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.bloom.setSize(w * pr, h * pr);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** @param s {speed01, night, wet} */
  render(dt, s = {}) {
    const g = this.grade.uniforms;
    g.uSpeed.value += ((s.speed01 ?? 0) - g.uSpeed.value) * Math.min(1, dt * 3);
    g.uSat.value = 1.14 - (s.wet ?? 0) * 0.18 - (s.night ?? 0) * 0.06;
    g.uVignette.value = 0.3 + (s.night ?? 0) * 0.16 + (s.speed01 ?? 0) * 0.14;
    this.renderer.toneMappingExposure = 0.98 + (s.night ?? 0) * 0.3;
    if (this.bloom) this.bloom.strength = 0.28 + (s.night ?? 0) * 0.4 + (s.wet ?? 0) * 0.18;

    /* Der Zaehler wird sonst bei jedem Post-Pass zurueckgesetzt und zeigt
       am Ende nur noch das letzte Vollbild-Dreieck. So bleibt die Summe
       ueber alle Passes stehen. */
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();

    /* Puffer-Rollen vor jedem Bild zuruecksetzen. Der Composer tauscht sie
       nach jedem Pass und setzt sie zwischen zwei Bildern NICHT zurueck —
       bei ungerader Pass-Zahl landet die Szene sonst mal in rt1, mal in
       rt2. Nur rt1 kann multisamplen (siehe Konstruktor), also muss die
       Szene verlaesslich dort landen. Unbedenklich, weil kein Pass hier
       auf den Inhalt des Vorbilds angewiesen ist (kein TAA/Nachzieher):
       der RenderPass ueberschreibt sein Ziel ohnehin komplett. */
    this.composer.writeBuffer = this.composer.renderTarget1;
    this.composer.readBuffer = this.composer.renderTarget2;
    this.composer.render(dt);

    this._acc += dt;
    this.frames++;
    if (this._acc >= 0.5) {
      this.fps = this.frames / this._acc;
      this.frames = 0;
      this._acc = 0;
    }
  }

  screenshot() {
    return this.renderer.domElement.toDataURL('image/png');
  }
}
