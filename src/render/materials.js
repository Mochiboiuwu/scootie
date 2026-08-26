import * as THREE from 'three';

/**
 * Zentrale Materialbibliothek. Physikalisch plausible Werte,
 * damit alles unter derselben Beleuchtung stimmig aussieht.
 */

export function paintedMetal(color, opts = {}) {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color),
    metalness: opts.metalness ?? 0.35,
    roughness: opts.roughness ?? 0.32,
    clearcoat: opts.clearcoat ?? 0.85,
    clearcoatRoughness: opts.clearcoatRoughness ?? 0.12,
    envMapIntensity: 1.15,
    ...opts.extra,
  });
}

export function mattePaint(color) {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color),
    metalness: 0.2,
    roughness: 0.62,
    clearcoat: 0.25,
    clearcoatRoughness: 0.5,
    envMapIntensity: 0.9,
  });
}

export function brushedAlu(tint = '#c9ced4', env = 1.4) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(tint),
    metalness: 0.92,
    roughness: 0.38,
    envMapIntensity: env,
  });
}

export function darkMetal(tint = '#4a4f55') {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(tint),
    metalness: 0.85,
    roughness: 0.46,
    envMapIntensity: 1.0,
  });
}

export function chrome() {
  return new THREE.MeshStandardMaterial({
    color: 0xf2f5f8,
    metalness: 1.0,
    roughness: 0.06,
    envMapIntensity: 2.0,
  });
}

export function rubber(tint = '#15171a') {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(tint),
    metalness: 0.0,
    roughness: 0.88,
    envMapIntensity: 0.35,
  });
}

export function plastic(color, rough = 0.5) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    metalness: 0.05,
    roughness: rough,
    envMapIntensity: 0.8,
  });
}

export function glassMat(tint = '#9fc4d8', opacity = 0.35) {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(tint),
    metalness: 0.0,
    roughness: 0.05,
    transmission: 0.0,
    transparent: true,
    opacity,
    envMapIntensity: 2.2,
    side: THREE.DoubleSide,
  });
}

export function emissiveMat(color, intensity = 2.2) {
  return new THREE.MeshStandardMaterial({
    color: 0x000000,
    emissive: new THREE.Color(color),
    emissiveIntensity: intensity,
    roughness: 0.4,
    metalness: 0,
  });
}

export function fabric(color) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness: 0.95,
    metalness: 0,
    envMapIntensity: 0.5,
  });
}

/** Nasse Oberflaeche: Rauheit runter, Reflexion rauf. */
export function applyWetness(materials, wet) {
  materials.forEach((m) => {
    if (!m || m.userData.dryRoughness === undefined) {
      if (m) m.userData.dryRoughness = m.roughness;
    }
    if (!m) return;
    const dry = m.userData.dryRoughness ?? m.roughness;
    m.roughness = THREE.MathUtils.lerp(dry, Math.max(0.12, dry * 0.32), wet);
    if (m.userData.dryEnv === undefined) m.userData.dryEnv = m.envMapIntensity ?? 1;
    m.envMapIntensity = THREE.MathUtils.lerp(m.userData.dryEnv, m.userData.dryEnv * 1.7, wet);
    m.needsUpdate = false;
  });
}
