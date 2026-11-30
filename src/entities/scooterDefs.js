/**
 * Die eingebauten Scooter.
 *
 * stats  = Fahrphysik (SI-Einheiten: m/s, m/s^2, kg, m)
 * modes  = Fahrstufen. Jede Stufe hat ihre eigene Hoechstgeschwindigkeit,
 *          Motorleistung und ihren eigenen Verbrauch. Umgeschaltet wird
 *          mit Shift (hoch) und Strg (runter).
 * dual   = Zweitmotor-Kennwerte (nur bei style.dualMotor)
 * style  = Aussehen fuer den prozeduralen Modellbauer
 * paints = waehlbare Lackierungen
 *
 * Das sind getunte Custom-E-Scooter, keine Stunt-Roller: kein Bunny Hop,
 * dafuer Fahrstufen und Zweitmotor wie bei den echten Hyper-Scootern.
 */

import { deriveFromTech } from './techModel.js';

const KMH = 1 / 3.6;

/**
 * Scooter-Kategorien.
 *
 * Die Kategorie sagt, wie tief ein Scooter modelliert ist — nicht, wie
 * schnell er faehrt. Sie bestimmt, welche Daten ein Modell mitbringen muss.
 *
 *  arcade  Nur Fahrwerte. Ein Kollisionskoerper fuer den ganzen Scooter,
 *          keine technischen Daten, Werte frei nach Gefuehl gesetzt.
 *  semi    Echte technische Daten (Motorleistung, Akku, Reifen, Bremsen,
 *          Gewicht). Die Fahrphysik wird daraus abgeleitet statt geraten.
 *          Grobe Trefferzonen fuer die wichtigsten Baugruppen.
 *  real    Zusaetzlich Trefferzonen pro Bauteil, Verschleiss und Schaden
 *          an einzelnen Komponenten.
 */
export const SCOOTER_CATEGORIES = [
  { id: 'arcade', order: 0 },
  { id: 'semi', order: 1 },
  { id: 'real', order: 2 },
];

export function categoryOf(def) {
  return def.category || 'arcade';
}



/** Fahrstufen bauen. top in km/h, power in m/s^2, drain = Verbrauchsfaktor. */
function modes(list) {
  return list.map((m) => ({ ...m, top: m.top * KMH }));
}


/* ============================================================
   SEMI-REALISTISCH
   ============================================================ */

/**
 * Kukirin G2, Modelljahr 2025 (EU-Version).
 *
 * Datenblatt aus den Herstellerangaben, Hoechstgeschwindigkeit aus der
 * GPS-Messung des Fahrers. Die Fahrphysik wird daraus gerechnet, nicht
 * eingetippt — siehe techModel.js.
 *
 * Unsicher geblieben und daher als Annahme markiert:
 *  - Bremsen: alle Quellen sagen "Scheibe vorn und hinten", ob mechanisch
 *    oder hydraulisch steht nirgends eindeutig. Beim G2 (nicht Pro) ist
 *    mechanisch das Wahrscheinliche.
 *  - Radstand: nicht angegeben, aus der Gesamtlaenge 1258 mm geschaetzt.
 */
export const KUKIRIN_G2_TECH = {
  modelYear: 2025,

  // ---- Motor ----
  motorNominalW: 800,
  motorPeakW: 1200,
  motorPos: 'rear',
  /* Motorkonstante in V·s/rad. Steht in keinem Datenblatt, laesst sich aber
     aus der Leerlaufdrehzahl bestimmen: Der Motor dreht hoch, bis seine
     Gegenspannung die Packspannung erreicht. Mit 48 V nominal und rund
     56 km/h Leerlauf am 10-Zoll-Rad kommt man auf 0,432. */
  motorKe: 0.408,
  /* Wicklungswiderstand, den der Controller sieht. Er bestimmt, wie viel
     Phasenstrom bei einem gegebenen Tastgrad fliesst — und damit, wie hart
     das Anfahren wird. */
  motorOhm: 0.16,
  /* Spitzendrehmoment an der Achse. Begrenzt das Anfahren, wenn die
     Leistungsformel P/v gegen unendlich laufen wuerde -- und ist damit (nicht
     die Amps der Stufe) der Haupthebel fuer das Antritts-Gefuehl aus dem
     Stand: bei v=0 ist praktisch immer diese Grenze aktiv, nicht die
     Stromgrenze der Fahrstufe. War mit 38 spuerbar traege, auf 48 angehoben. */
  maxTorqueNm: 48,
  driveEfficiency: 0.88, // Eisen und Reibung; Kupferverluste rechnet das Modell selbst
  idleW: 25,            // Grundlast der Elektronik, unabhaengig vom Tempo
  /* E-ABS: Kukirin gibt fuer die G-Reihe eine elektronische Bremse an, in
     drei Stufen im P-Menue einstellbar. Wie stark sie genau ist, steht
     nirgends — 22 A Phasenstrom entsprechen rund 0,07 g, also spuerbar,
     aber weit unter der Scheibenbremse. */
  regenAmps: 22,

  // ---- Akku ----
  cells: 13,            // 13S = 48 V nominal, 54,6 V voll, 39 V leer
  capacityAh: 15.6,
  /* Innenwiderstand eines 13S-Packs mit Zellen aus der guenstigen Ecke —
     hier sind keine Hochstromzellen verbaut. Dazu die Polarisation: ein
     zweiter, langsamer Einbruch, der sich unter Dauerlast erst aufbaut und
     nach dem Gaswegnehmen wieder verschwindet. */
  internalOhm: 0.11,
  polarOhm: 0.045,
  polarTau: 9,          // Sekunden bis der langsame Einbruch steht

  // ---- Fahrwiderstand ----
  weightKg: 25.3,
  riderKg: 75,
  rollingCrr: 0.016,    // 10-Zoll-Luftreifen auf Asphalt; kleine Raeder
                        // rollen deutlich schlechter als Fahrradreifen
  cd: 1.1,              // stehender Fahrer, kein Windschatten
  frontalAreaM2: 0.55,

  // ---- Fahrwerk / Federung ----
  /* Federweg aus dem Modell: vorn ist die Feder auf gut 35 mm nutzbaren Weg
     ausgelegt (Leading-Link, kurzer Hebel), hinten auf 45 mm (laengere
     Schwinge). Federhaerte so gewaehlt, dass die Ruhelast (Fahrer + Roller,
     42/58 auf Vorder-/Hinterachse verteilt) rund 40 % des Wegs eintaucht —
     der Rest bleibt fuer Bordsteine und Landungen. Daempfung ist ein Viertel
     bis ein Drittel der kritischen Daempfung (c = 2*zeta*sqrt(k*m_Achse)),
     spuerbar aber nicht giftig, arcade-typisch leicht unterdaempft. */
  frontWeightFrac: 0.42, // Anteil der Gesamtlast (Fahrer+Roller) auf der Vorderachse
  cgHeightM: 0.75,       // Schwerpunkthoehe stehender Fahrer, fuer Lastverlagerung
  travelFrontM: 0.05,
  travelRearM: 0.07,
  springRateFrontNpm: 28000,
  springRateRearNpm: 30000,
  /* Deutlich weicher gedaempft als eine erste, vorsichtige Schaetzung
     (0,35 der kritischen Daempfung): bei so viel Daempfung faengt die
     Feder eine anhaltende Last (z.B. einen gehaltenen Wheelie) fast ohne
     sichtbares Nachschwingen ab und wirkt "tot" — sie springt einmal an
     den Anschlag und bleibt dort stehen, auch wenn der Fahrer staendig
     nachkorrigiert. Mit rund einem Sechstel der kritischen Daempfung
     schwingt sie spuerbar nach und reagiert auch auf die kleinen
     Ausgleichsbewegungen der Wheelie-Balance weiter sichtbar mit. */
  damperFrontNspm: 390,
  damperRearNspm: 450,

  // ---- Rest ----
  maxLoadKg: 120,
  wheelInch: 10,
  tubeless: true,
  brakeType: 'techDiscMech',   // Annahme: mechanisch, siehe unten
  brakeFront: true,
  brakeRear: true,
  suspension: 'techSpringBoth',
  rangeKm: 55,

  /* Die Anzeige des Originals geht vor: bei echten 47 km/h zeigt sie 54.
     Das ist eine Eigenschaft des Tachos, nicht des Antriebs — die echte
     Hoechstgeschwindigkeit rechnet die Physik selbst aus. */
  displayTopKmh: 54,
  displayAtRealKmh: 47,

  // Geometrie (1258 x 660 x 1290 mm aufgeklappt)
  wheelbase: 0.96,    // geschaetzt, steht nicht im Datenblatt
  deckH: 0.22,
  barW: 0.6,
  barH: 1.25,

  /* Spielmodi bewusst auf drei griffige Stufen verkuerzt (Original haette
     Walk+3 Stufen plus Schiebehilfe) -- Amps zwischen den alten Eckwerten
     neu interpoliert. Race bleibt bei der echten Werksabriegelung (47) --
     mehr faehrt der G2 nicht, keine "aufgesperrte" Sonderstufe. */
  levels: [
    { id: 'eco', amps: 12, topKmh: 25 },
    { id: 'sport', amps: 20, topKmh: 35 },
    { id: 'race', amps: 30, topKmh: 47 },
  ],

  // Fahrwerksgefuehl, das sich nicht aus dem Datenblatt ergibt
  grip: 1.08,
  steerMax: 0.72,
  steerFalloff: 2.95,
  wheelieEase: 0.85,
};

const g2 = deriveFromTech(KUKIRIN_G2_TECH);

export const KUKIRIN_G2 = {
  id: 'kukirin-g2',
  name: 'Kukirin G2',
  category: 'semi',
  builder: 'kukirinG2',
  tech: KUKIRIN_G2_TECH,
  derived: g2.derived,
  tag: {
    de: '2025er EU-Version. 800 W Heckmotor, 48 V, Feder vorn und hinten.',
    en: '2025 EU version. 800 W rear hub, 48 V, sprung front and rear.',
  },
  stats: g2.stats,
  modes: g2.modes,
  dual: null,
  style: {
    deckLen: 0.66, deckW: 0.2, barW: 0.66, stemH: 1.25,
    wheelW: 0.075, fatTire: false, dualMotor: false, suspension: true,
    discBrake: true, ledStrip: false, fenderFront: true, basket: false,
    frame: '#1a1c1f', accent: '#c8102e', deckColor: '#141619',
  },
  paints: ['#1a1c1f', '#c8102e', '#2f4f8f', '#d8d8d8'],
};

/**
 * Kukirin G4 — grosse Schwester des G2, gleiches Chassis (siehe
 * kukirinG4.js: das 3D-Modell ist der G2, gleichmaessig um den Faktor
 * 1,1 skaliert statt neu gebaut — exakt das Verhaeltnis von 11" zu 10"
 * Reifen, damit sichtbares Rad und physikalischer wheelR zueinander passen).
 *
 * Datenblatt "60V 2000W" ist wie beim G2 die Marketingzahl, nicht die
 * reale Achsleistung -- die ergibt sich unten aus Spannung x Strom x
 * Wirkungsgrad, genau wie beim G2 (dort 1200 W real aus "800 W" Angabe).
 */
export const KUKIRIN_G4_TECH = {
  modelYear: 2025,

  // ---- Motor ----
  motorNominalW: 1200,
  motorPeakW: 1900,
  motorPos: 'rear',
  // Niedriger als beim G2 (0.408): mehr Drehzahl pro Volt, zusammen mit der
  // hoeheren Packspannung ergibt das die deutlich hoehere Endgeschwindigkeit.
  motorKe: 0.3,
  motorOhm: 0.1,
  // Gleicher Grund wie beim G2: das ist die eigentliche Antritts-Bremse
  // aus dem Stand, nicht die Amps der Fahrstufe. Angehoben fuer knackigeres
  // Anfahren.
  maxTorqueNm: 68,
  driveEfficiency: 0.9,
  idleW: 30,
  regenAmps: 30, // bessere E-ABS als der G2

  // ---- Akku ----
  cells: 16,            // 16S = 59,2 V nominal, 67,2 V voll, 48 V leer ("60V")
  capacityAh: 24,        // deutlich groesserer Akku als der G2
  internalOhm: 0.07,     // hochwertigere Zellen als der G2 -> weniger Einbruch
  polarOhm: 0.03,
  polarTau: 9,

  // ---- Fahrwiderstand ----
  weightKg: 32,          // schwerer: groesserer Akku, Motor, Rahmen
  riderKg: 75,
  rollingCrr: 0.014,     // 11-Zoll rollen minimal besser als die 10-Zoll des G2
  cd: 1.05,
  frontalAreaM2: 0.58,

  // ---- Fahrwerk / Federung ----
  // Mehr Federweg als der G2 -- schwereres Fahrzeug, hoehere Belastung
  // beim Bremsen/Landen. Federrate deutlich WEICHER als der G2 (war erst
  // steifer eingestellt, auf Wunsch jetzt spuerbar weicher als beide).
  // Daempfung mit runtergezogen: bei nur die Federrate senken wird die
  // Daempfung relativ zur weicheren Feder automatisch strenger (gleiche
  // Kraft bremst eine weichere Feder staerker aus) -- dadurch bewegte sich
  // trotz weicherer Feder kaum mehr. Jetzt beides gemeinsam runter, damit
  // das urspruengliche Daempfungsverhaeltnis erhalten bleibt und die Feder
  // wirklich sichtbar mehr Weg macht.
  frontWeightFrac: 0.42,
  cgHeightM: 0.78,
  travelFrontM: 0.06,
  travelRearM: 0.085,
  springRateFrontNpm: 11000,
  springRateRearNpm: 12000,
  // Daempfungsverhaeltnis (zeta) mit der weichen Federrate nachgerechnet:
  // 260/300 ergaben nur zeta~0.18 -- bei dieser weichen Feder mit ihrem
  // grossen sichtbaren Winkel-Ausschlag schwang das nach jedem Stoss
  // (Bremsen, Wheelie-Uebergang) spuerbar mehrere Zyklen lang sichtbar
  // nach ("Federung spielt verrueckt"/"zu ruckartig"). 560/690 zielen
  // auf zeta~0.4 -- genug Nachschwingen fuer ein sichtbares Einfedern,
  // aber klingt in unter einer halben Sekunde sauber ab statt zu klingeln.
  damperFrontNspm: 560,
  damperRearNspm: 690,

  // ---- Rest ----
  maxLoadKg: 150,
  wheelInch: 11,
  tubeless: true,
  brakeType: 'techDiscHyd',   // hydraulisch statt mechanisch -- bessere Bremsen
  brakeFront: true,
  brakeRear: true,
  // Kraeftiger als der G2-Standardwert (0.47 fuer Scheibe vorn+hinten):
  // hydraulische Doppelscheibe bremst spuerbar haerter.
  brakeG: 0.56,
  suspension: 'techSpringBoth',
  rangeKm: 78,

  displayTopKmh: 74,
  displayAtRealKmh: 65,

  // Geometrie: G2-Chassis, 1,1x skaliert (siehe kukirinG4.js)
  wheelbase: 1.056,
  deckH: 0.242,
  barW: 0.66,
  barH: 1.375,

  /* Wie beim G2: drei Stufen statt Walk/Eco/Drive/Sport, Amps zwischen den
     alten Eckwerten neu interpoliert (Race extrapoliert etwas darueber
     hinaus fuer die freigeschaltete Spitzenstufe). */
  levels: [
    { id: 'eco', amps: 11, topKmh: 20 },
    { id: 'sport', amps: 21, topKmh: 40 },
    { id: 'race', amps: 44, topKmh: 70 },
  ],

  grip: 1.12,
  steerMax: 0.66,
  steerFalloff: 3.1,
  // Schwerer als der G2 -> ein Wheelie will bewusst etwas mehr Nachdruck.
  wheelieEase: 0.72,
};

const g4 = deriveFromTech(KUKIRIN_G4_TECH);

export const KUKIRIN_G4 = {
  id: 'kukirin-g4',
  name: 'Kukirin G4',
  category: 'semi',
  builder: 'kukirinG4',
  tech: KUKIRIN_G4_TECH,
  derived: g4.derived,
  tag: {
    de: 'Grosse Schwester des G2. 60V-Pack, 11"-Reifen, hydraulische Bremsen.',
    en: 'The G2\'s big sister. 60V pack, 11" tires, hydraulic brakes.',
  },
  stats: g4.stats,
  modes: g4.modes,
  dual: null,
  style: {
    deckLen: 0.66, deckW: 0.2, barW: 0.66, stemH: 1.25,
    wheelW: 0.075, fatTire: false, dualMotor: false, suspension: true,
    discBrake: true, ledStrip: false, fenderFront: true, basket: false,
    frame: '#14161a', accent: '#2f6bff', deckColor: '#141619',
  },
  paints: ['#14161a', '#2f6bff', '#1f7a4a', '#c8102e', '#d8d8d8'],
};

export const SCOOTERS = [
  KUKIRIN_G2,
  KUKIRIN_G4,
  {
    id: 'vento',
    name: 'Vento City 500',
    category: 'arcade',
    tag: {
      de: 'Der Alltagsroller. Leicht, wendig, unkaputtbar. Ein Motor.',
      en: 'The daily commuter. Light, nimble, unkillable. Single motor.',
    },
    stats: {
      brake: 6.8,
      grip: 1.02,
      mass: 15,
      wheelbase: 0.86,
      steerMax: 0.62,
      wheelR: 0.108,
      deckH: 0.125,
      battery: 1.0,
      wheelieEase: 0.72,
      stability: 1.15,
    },
    modes: modes([
      { id: 'walk', top: 6, power: 1.5, drain: 0.3 },
      { id: 'eco', top: 18, power: 2.6, drain: 0.55 },
      { id: 'drive', top: 26, power: 4.0, drain: 1.0 },
      { id: 'sport', top: 32, power: 5.2, drain: 1.6 },
    ]),
    dual: null,
    style: {
      deckLen: 0.6, deckW: 0.175, barW: 0.5, stemH: 0.95,
      wheelW: 0.05, fatTire: false, dualMotor: false, suspension: false,
      discBrake: false, ledStrip: false, fenderFront: true, basket: false,
      frame: '#2b2f34', accent: '#b6ff3c', deckColor: '#1a1d21',
    },
    paints: ['#b6ff3c', '#35d6ff', '#ff5a3c', '#f2f4f6', '#8a5cff'],
  },
  {
    id: 'kraft',
    name: 'Kraft S1 Urban',
    category: 'arcade',
    tag: {
      de: 'Stabil gebaut, gefederte Gabel, mag Kopfsteinpflaster. Ein Motor.',
      en: 'Built solid, sprung fork, loves cobblestones. Single motor.',
    },
    stats: {
      brake: 8.2,
      grip: 1.12,
      mass: 21,
      wheelbase: 0.92,
      steerMax: 0.56,
      wheelR: 0.122,
      deckH: 0.14,
      battery: 1.25,
      wheelieEase: 0.62,
      stability: 1.3,
    },
    modes: modes([
      { id: 'walk', top: 6, power: 1.6, drain: 0.3 },
      { id: 'eco', top: 20, power: 3.2, drain: 0.55 },
      { id: 'drive', top: 32, power: 5.4, drain: 1.0 },
      { id: 'sport', top: 42, power: 7.0, drain: 1.7 },
    ]),
    dual: null,
    style: {
      deckLen: 0.66, deckW: 0.2, barW: 0.56, stemH: 1.0,
      wheelW: 0.058, fatTire: false, dualMotor: false, suspension: true,
      discBrake: true, ledStrip: false, fenderFront: true, basket: false,
      frame: '#3d4348', accent: '#e8912a', deckColor: '#22262a',
    },
    paints: ['#e8912a', '#2f6b4a', '#c1272d', '#3a4048', '#d8d2c4'],
  },
  {
    id: 'nimbus',
    name: 'Nimbus GT Dual',
    category: 'arcade',
    tag: {
      de: 'Sportlich, tief, zwei Motoren. Der Allrounder zum Tunen.',
      en: 'Sporty, low, twin motors. The all-rounder to tune.',
    },
    stats: {
      brake: 9.6,
      grip: 1.18,
      mass: 26,
      wheelbase: 0.98,
      steerMax: 0.5,
      wheelR: 0.128,
      deckH: 0.13,
      battery: 1.5,
      wheelieEase: 0.9,
      stability: 1.12,
    },
    modes: modes([
      { id: 'walk', top: 6, power: 1.8, drain: 0.3 },
      { id: 'eco', top: 22, power: 4.0, drain: 0.55 },
      { id: 'drive', top: 38, power: 7.2, drain: 1.0 },
      { id: 'sport', top: 55, power: 9.6, drain: 1.8 },
    ]),
    dual: { topMul: 1.18, powerMul: 1.5, drainMul: 1.9 },
    style: {
      deckLen: 0.7, deckW: 0.21, barW: 0.6, stemH: 1.02,
      wheelW: 0.07, fatTire: false, dualMotor: true, suspension: true,
      discBrake: true, ledStrip: true, fenderFront: true, basket: false,
      frame: '#1c2026', accent: '#35d6ff', deckColor: '#15181c',
    },
    paints: ['#35d6ff', '#b6ff3c', '#ff2f6d', '#f5f7f9', '#1c2026'],
  },
  {
    id: 'rasant',
    name: 'Rasant R9 Hyper',
    category: 'arcade',
    tag: {
      de: 'Zwei Motoren, kaum Federweg, viel zu schnell. Perfekt.',
      en: 'Twin motors, barely any travel, far too fast. Perfect.',
    },
    stats: {
      brake: 10.8,
      grip: 1.24,
      mass: 32,
      wheelbase: 1.06,
      steerMax: 0.44,
      wheelR: 0.135,
      deckH: 0.12,
      battery: 1.7,
      wheelieEase: 1.15,
      stability: 0.95,
    },
    modes: modes([
      { id: 'walk', top: 6, power: 2.0, drain: 0.3 },
      { id: 'eco', top: 25, power: 5.0, drain: 0.6 },
      { id: 'drive', top: 45, power: 9.5, drain: 1.0 },
      { id: 'sport', top: 68, power: 13.0, drain: 2.0 },
    ]),
    dual: { topMul: 1.22, powerMul: 1.55, drainMul: 2.0 },
    style: {
      deckLen: 0.76, deckW: 0.23, barW: 0.62, stemH: 1.04,
      wheelW: 0.082, fatTire: false, dualMotor: true, suspension: true,
      discBrake: true, ledStrip: true, fenderFront: false, basket: false,
      frame: '#101317', accent: '#ff3b2f', deckColor: '#0d0f12',
    },
    paints: ['#ff3b2f', '#ffd21f', '#7d3cff', '#0d0f12', '#00e0a8'],
  },
  {
    id: 'trooper',
    name: 'Trooper X-Fat',
    category: 'arcade',
    tag: {
      de: 'Dicke Reifen, hoher Lenker, zwei Motoren. Bordsteine sind ihm egal.',
      en: 'Fat tyres, high bars, twin motors. Curbs are not its problem.',
    },
    stats: {
      brake: 8.8,
      grip: 1.3,
      mass: 34,
      wheelbase: 1.02,
      steerMax: 0.58,
      wheelR: 0.16,
      deckH: 0.17,
      battery: 1.6,
      wheelieEase: 1.05,
      stability: 1.35,
    },
    modes: modes([
      { id: 'walk', top: 6, power: 1.9, drain: 0.3 },
      { id: 'eco', top: 22, power: 3.8, drain: 0.55 },
      { id: 'drive', top: 36, power: 6.4, drain: 1.0 },
      { id: 'sport', top: 48, power: 8.4, drain: 1.8 },
    ]),
    dual: { topMul: 1.15, powerMul: 1.45, drainMul: 1.85 },
    style: {
      deckLen: 0.72, deckW: 0.26, barW: 0.68, stemH: 1.08,
      wheelW: 0.12, fatTire: true, dualMotor: true, suspension: true,
      discBrake: true, ledStrip: true, fenderFront: true, basket: false,
      frame: '#2a2e26', accent: '#c8d24a', deckColor: '#1d201a',
    },
    paints: ['#c8d24a', '#d86a1f', '#4a6f8a', '#2a2e26', '#b0b6bd'],
  },
];

/** Standard-Fahrstufe beim Aufsteigen. */
export const DEFAULT_MODE = 2; // 'drive'

export function findScooter(id) {
  return SCOOTERS.find((s) => s.id === id) || SCOOTERS[0];
}

/**
 * Importierte .glb-Dateien, die NICHT wie der Nimbus fahren sollen, sondern
 * auf den Fahrwerten eines eingebauten Scooters (`base`) oder eigenen
 * Datenblatt-Werten (`tech`/`derived`/`stats`/`modes`) aufsetzen. Schluessel
 * ist der Dateiname in public/scooters/. Alles, was hier nicht steht, bleibt
 * ein normaler Import mit den Nimbus-Werten.
 *
 * `wip` -- Modell noch nicht fertig (u.a. fehlen Raeder und die Namen nach
 * SCOOTER_GUIDE.md). Solche Scooter stehen in der Garage aufgebockt und
 * koennen nicht gefahren werden.
 */
export const CUSTOM_MODELS = {};

/** Hoechste Stufe eines Scooters, mit Zweitmotor gerechnet. */
export function maxSpeedKmh(def, withDual = true) {
  const top = def.modes[def.modes.length - 1].top;
  const mul = withDual && def.dual ? def.dual.topMul : 1;
  return top * mul * 3.6;
}

/** Was der Bordcomputer des Scooters anzeigen wuerde (oft zu viel). */
export function displaySpeedKmh(def, realKmh) {
  return realKmh * (def.derived?.displayFactor ?? 1);
}

/** Werte fuer die Balken in der Garage (0..1). */
export function statBars(def) {
  const s = def.stats;
  const top = maxSpeedKmh(def);
  if (def.tech) {
    const d = def.derived;
    return [
      { key: 'statTop', v: top / 100, label: Math.round(top) + ' km/h' },
      { key: 'statAccel', v: d.launchAccel / 6, label: d.launchAccel.toFixed(1) + ' m/s²' },
      { key: 'statPower', v: d.peakWatt / 3000, label: d.peakWatt + ' W · ' + d.peakAmps + ' A' },
      { key: 'statWeight', v: 1 - (def.tech.weightKg - 12) / 28, label: def.tech.weightKg + ' kg' },
      { key: 'statBattery', v: d.wh / 1500, label: d.wh + ' Wh · ' + d.packNomV + ' V' },
      { key: 'statMotors', v: 0.5, label: '1×' },
    ];
  }
  const peakPower = def.modes[def.modes.length - 1].power * (def.dual ? def.dual.powerMul : 1);
  return [
    { key: 'statTop', v: top / 100, label: Math.round(top) + ' km/h' },
    { key: 'statAccel', v: peakPower / 21, label: peakPower.toFixed(1) + ' m/s²' },
    { key: 'statGrip', v: (s.grip - 0.9) / 0.45, label: s.grip.toFixed(2) },
    { key: 'statWeight', v: 1 - (s.mass - 12) / 28, label: s.mass + ' kg' },
    { key: 'statBattery', v: s.battery / 1.8, label: Math.round(s.battery * 28) + ' km' },
    { key: 'statMotors', v: def.dual ? 1 : 0.5, label: def.dual ? '2×' : '1×' },
  ];
}
