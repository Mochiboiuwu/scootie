const KEY = 'scootie.settings.v1';

const DEFAULTS = {
  lang: 'de',
  quality: 'high', // low | medium | high | ultra
  shadows: true,
  bloom: true,
  ao: true, // Umgebungsverdeckung, greift nur ab Qualitaet "Hoch"
  shake: true,
  fov: 64,
  volMaster: 0.7,
  volEngine: 0.55,
  volAmbient: 0.6,
  units: 'kmh', // kmh | mph
  invertY: false,
  assist: true,
  showRider: false, // Platzhalter-Figur, bis eine richtige da ist
  timeSpeed: 1.0, // 1.0 = 1 Spielminute pro Sekunde ca.
  timeOfDay: 9.5, // Stunden
  rain: 'auto', // auto | off | on
  streetLights: true,
  scooter: 'kukirin-g2',
  removedParts: {}, // { 'scooterId:teil': true }
  paint: 0,

  /* Entwickler-Optionen. `devMode` schaltet die Gruppe frei, die
     einzelnen Flags entscheiden, welche Bloecke im HUD stehen. */
  /* E-ABS-Staerke wie im P-Menue des Originals: 0 aus, 3 stark. */
  regen: 2,

  devMode: false,
  devElectric: true,
  devDrive: true,
  devPhysics: false,
  devPerf: false,
  devWorld: false,
};

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULTS };
  }
}

export const settings = load();

let saveTimer = null;
export function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      /* localStorage kann blockiert sein - egal */
    }
  }, 200);
}

export function resetSettings() {
  Object.assign(settings, DEFAULTS);
  saveSettings();
}

/** Grafik-Presets, die Renderer und Welt auslesen.
 *
 * `msaa`  Multisampling der Szene (0 = aus). Der eigentliche Kantenglaetter —
 *         tastet die Geometrie mehrfach pro Pixel ab und rettet damit genau
 *         die duennen Sachen (Laternen, Speichen, Lenkerstreben), an denen
 *         ein reiner Bildfilter wie SMAA prinzipbedingt scheitert.
 * `aa`    SMAA obendrauf: glaettet, was MSAA nicht sieht — Texturkanten,
 *         harte Glanzlichter, Bloom-Raender.
 * `aniso` Anisotrope Filterung. Gegen das Flimmern flach angeschnittener
 *         Flaechen (Strasse, Gehweg, Fassaden in der Ferne). 16 ist auf
 *         praktisch jeder Karte das Maximum und kostet fast nichts.
 * `ao`    Umgebungsverdeckung. Setzt Objekte mit einem dunklen Ansatz auf
 *         den Boden, statt sie aufgeklebt wirken zu lassen. Braucht einen
 *         zusaetzlichen Geometriedurchlauf, daher erst ab "Hoch".
 */
export const QUALITY_PRESETS = {
  low: { pixelRatio: 0.75, shadowMap: 1024, shadowDist: 45, drawDist: 320, rainCount: 1200, props: 0.45, aa: false, bloom: false, msaa: 0, aniso: 4, ao: false },
  medium: { pixelRatio: 1.0, shadowMap: 1536, shadowDist: 65, drawDist: 480, rainCount: 3000, props: 0.7, aa: true, bloom: true, msaa: 2, aniso: 8, ao: false },
  high: { pixelRatio: 1.0, shadowMap: 2048, shadowDist: 90, drawDist: 700, rainCount: 6000, props: 1.0, aa: true, bloom: true, msaa: 4, aniso: 16, ao: true },
  ultra: { pixelRatio: 1.35, shadowMap: 4096, shadowDist: 130, drawDist: 950, rainCount: 11000, props: 1.0, aa: true, bloom: true, msaa: 8, aniso: 16, ao: true },
};

export function preset() {
  return QUALITY_PRESETS[settings.quality] || QUALITY_PRESETS.high;
}
