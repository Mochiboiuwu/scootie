import * as THREE from 'three';
import { rainStreak } from './textures.js';

/**
 * Wetter: Regen als GPU-Partikelbox, die dem Spieler folgt,
 * plus ein Nässe-Wert, den Stadt und Physik auslesen.
 * wet = 0 trocken ... 1 klatschnass (deutlich weniger Grip)
 */
export class Weather {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.count = opts.count ?? 6000;
    this.mode = opts.mode ?? 'auto'; // auto | off | on
    this.intensity = 0; // aktuelle Regenstaerke 0..1
    this.target = 0;
    this.wet = 0;
    this.timer = 40 + Math.random() * 90;
    this.listeners = new Set();

    const N = this.count;
    const pos = new Float32Array(N * 3);
    const speed = new Float32Array(N);
    const off = new Float32Array(N);
    this.BOX = { x: 46, y: 30, z: 46 };
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * this.BOX.x;
      pos[i * 3 + 1] = Math.random() * this.BOX.y;
      pos[i * 3 + 2] = (Math.random() - 0.5) * this.BOX.z;
      speed[i] = 15 + Math.random() * 13;
      off[i] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
    g.setAttribute('aOff', new THREE.BufferAttribute(off, 1));

    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uBoxY: { value: this.BOX.y },
        uTex: { value: rainStreak() },
        uWind: { value: new THREE.Vector2(0.18, 0.05) },
        uTint: { value: new THREE.Color(0xbfd4ea) },
      },
      vertexShader: `
        attribute float aSpeed;
        attribute float aOff;
        uniform float uTime;
        uniform float uBoxY;
        uniform vec2 uWind;
        varying float vA;
        void main(){
          vec3 p = position;
          float fall = mod(uTime * aSpeed + aOff * uBoxY, uBoxY);
          p.y = uBoxY - fall;
          p.x += fall * uWind.x;
          p.z += fall * uWind.y;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = max(0.35, -mv.z);
          // Punktgroesse hart begrenzen: ohne Deckel werden nahe Tropfen
          // zu bildschirmfuellenden Balken.
          gl_PointSize = clamp(105.0 / dist, 2.0, 22.0) * (0.65 + aOff * 0.45);
          // ganz nahe Tropfen ausblenden, sonst klebt Regen auf der Linse
          vA = (0.45 + aOff * 0.55) * smoothstep(0.7, 2.6, dist);
        }`,
      fragmentShader: `
        uniform sampler2D uTex;
        uniform float uOpacity;
        uniform vec3 uTint;
        varying float vA;
        void main(){
          if (vA <= 0.001) discard;
          vec4 t = texture2D(uTex, gl_PointCoord);
          float a = t.a * uOpacity * vA;
          if (a < 0.012) discard;
          gl_FragColor = vec4(uTint, a);
        }`,
    });

    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.visible = false;
    this.points.renderOrder = 6;
    scene.add(this.points);
  }

  onChange(fn) {
    this.listeners.add(fn);
  }
  _emit(state) {
    this.listeners.forEach((f) => f(state));
  }

  setMode(mode) {
    this.mode = mode;
    if (mode === 'off') this.target = 0;
    else if (mode === 'on') this.target = 0.85;
    this.timer = 60 + Math.random() * 90;
  }

  update(dt, focus) {
    if (this.mode === 'auto') {
      this.timer -= dt;
      if (this.timer <= 0) {
        const wasRain = this.target > 0.15;
        if (wasRain) {
          this.target = 0;
          this.timer = 100 + Math.random() * 200;
          this._emit('dry');
        } else {
          this.target = 0.45 + Math.random() * 0.5;
          this.timer = 70 + Math.random() * 140;
          this._emit('rain');
        }
      }
    }

    const rate = this.target > this.intensity ? 0.1 : 0.06;
    this.intensity += (this.target - this.intensity) * Math.min(1, rate * dt * 8);
    // Boden trocknet langsamer als der Regen aufhoert
    const wetTarget = Math.min(1, this.intensity * 1.25);
    this.wet += (wetTarget - this.wet) * Math.min(1, (wetTarget > this.wet ? 0.35 : 0.06) * dt);

    this.mat.uniforms.uTime.value += dt;
    this.mat.uniforms.uOpacity.value = this.intensity * 0.62;
    this.points.visible = this.intensity > 0.02;
    this.points.position.set(focus.x, Math.max(0, focus.y - 2), focus.z);
  }

  dispose() {
    this.points.geometry.dispose();
    this.mat.dispose();
    this.scene.remove(this.points);
  }
}
