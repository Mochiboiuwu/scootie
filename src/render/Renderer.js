import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';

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

    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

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

  applyQuality(preset, settings) {
    this.maxPixelRatio = preset.pixelRatio;
    this.useBloom = preset.bloom && settings.bloom;
    this.bloom.enabled = this.useBloom;
    this.useAA = preset.aa;
    this.smaa.enabled = preset.aa;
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
