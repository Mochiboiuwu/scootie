import { buildKukirinG2 } from './kukirinG2.js';

/**
 * Kukirin G4 — grosse Schwester des G2, gleiches Chassis, aber bulliger:
 * Deck/Rahmen ein Stueck breiter, deutlich hoeher, Reifen zusaetzlich extra
 * breit, Schwingen in der Ruhelage steiler.
 *
 * Die G2-Geometrie ist kein parametrisches Modell, sondern hunderte einzeln
 * von Referenzfotos abgemessene, absolute Koordinaten. Die Konstanten oben
 * in kukirinG2.js (R, WB, DECK_L, ...) einfach zu aendern wuerde dieses
 * Gefuege zerreissen, ohne alle abhaengigen Einzelmasse mitzuziehen.
 *
 * Sauberer: die fertige Baugruppe NICHT-gleichmaessig skalieren (echtes
 * 3D-Standardverfahren, haelt jede innere Relation exakt) -- mit einer
 * Ausnahme fuer die Raeder, die eine eigene, kompensierte Extra-Skalierung
 * bekommen, damit sie trotz der ungleichen Hoehen-Skalierung des
 * Gesamtmodells rund bleiben (nicht oval werden).
 */
// x = Breite, y = Hoehe, z = Laenge/Radstand. z bestimmt zugleich den
// sichtbaren Radradius (siehe wheelRadiusScale) und muss darum exakt dem
// Verhaeltnis 11"/10" (= wheelR aus tech.wheelInch=11) entsprechen, sonst
// schwebt das Rad ueber oder steckt im Boden.
export const G4_SCALE = { x: 1.25, y: 1.22, z: 1.1 };
// Zusaetzliche, nur auf die Raeder wirkende Breiten-Skalierung (Reifen
// sollen sichtbar breiter sein als Deck/Rahmen, nicht im selben Mass).
const WHEEL_EXTRA_WIDTH = 1.25;
// Rundheit der Raeder erhalten: y wird lokal so gegen-skaliert, dass die
// tatsaechliche Hoehen-/Tiefen-Ausdehnung des Rads am Ende genau
// G4_SCALE.z entspricht (der Referenzwert, an dem auch wheelR haengt) --
// sonst wuerden die Raeder durch G4_SCALE.y != G4_SCALE.z oval.
const WHEEL_ROUNDNESS_FIX = G4_SCALE.z / G4_SCALE.y;

export function buildKukirinG4(paintColor, opts = {}) {
  // Beide Bremsscheiben auf derselben Seite -- der G4 hat eine durchgehende
  // hydraulische Leitung, keine getrennte Kabelfuehrung wie der G2, deshalb
  // sitzen vorn und hinten auf derselben Seite. Original-G2: vorne links,
  // hinten rechts -- die hintere ist schon rechts, also die VORDERE spiegeln.
  const m = buildKukirinG2(paintColor, { ...opts, mirrorFrontBrake: true });
  m.group.scale.set(G4_SCALE.x, G4_SCALE.y, G4_SCALE.z);
  m.group.name = 'kukirin-g4';
  m.wheelF.scale.set(WHEEL_EXTRA_WIDTH, WHEEL_ROUNDNESS_FIX, 1);
  m.wheelR.scale.set(WHEEL_EXTRA_WIDTH, WHEEL_ROUNDNESS_FIX, 1);

  /* Alles andere im Rueckgabeobjekt (gripX, barY/barLocalY, hitboxes, ...)
     lebt in den lokalen, UNSKALIERTEN Koordinaten des G2-Modells und wird
     an anderer Stelle ueber die echte 3D-Matrix des jeweiligen Knotens
     (z.B. m.steer.localToWorld(...)) in Weltkoordinaten umgerechnet --
     dabei greift group.scale automatisch mit, das muss hier nicht
     nochmal von Hand mitskaliert werden.
     wheelbase ist die EINE Ausnahme: Player.js benutzt sie als nackte
     Zahl AUSSERHALB der skalierten Gruppen-Hierarchie (positioniert den
     Pivot relativ zum root), deshalb hier explizit mitskalieren --
     sonst sitzen die Raeder am falschen Abstand zur Pivot-Achse. */
  m.wheelbase *= G4_SCALE.z;

  /* Lenker: durch das gleichmaessige Hoch-/Breitskalieren des Gesamtmodells
     ist er automatisch mitgewachsen (Breite x1.25, Hoehe x1.22) -- fuer den
     bulligeren G4 auf Wunsch nochmal zusaetzlich breiter, dafuer etwas
     tiefer (die volle Hoehen-Mitskalierung sah zu hoch/aufrecht aus).
     barGroup.scale.x wirkt NUR auf die X-Ausdehnung (Griffe/Hebel ruecken
     weiter auseinander, werden aber nicht dicker) -- barGroup.position.y
     ist ein lokaler Versatz in STEER-Koordinaten und wird beim Rendern
     automatisch durch die Ketten-Skalierung (G4_SCALE.y) mitgezogen.
     gripX/barLocalY/barY sind reine Zahlen (kein Objekt mit eigener
     Matrix) und werden in Player.js direkt in STEER-Lokalkoordinaten
     verwendet -- deshalb hier von Hand exakt gleich nachgezogen, sonst
     zeigt die Fahrer-Griff-IK auf die alte, engere/hoehere Position. */
  const BAR_EXTRA_WIDTH = 1.18;
  // Nachgemessen statt geraten: mit 0.055 lag der Lenker beim G4 noch bei
  // 1.216m ueber dem Deck, beim G2 zum Vergleich nur 1.03m -- der G4 wirkte
  // trotz der ersten Korrektur spuerbar hoeher/aufrechter als der G2, nicht
  // nur bullig. 0.15 zielt auf ~1.10m -- etwas hoeher als der G2 (passend
  // zum groesseren Rad/Rahmen), aber nicht mehr die volle Differenz.
  const BAR_HEIGHT_DROP = 0.15;
  // Das Lenkerrohr (stemGroup, Ursprung am Klappblock unten) wurde bisher
  // NICHT mitgekuerzt -- es ragte weiter bis zur alten, hoeheren
  // Lenkerposition, stach also sichtbar durchs Cockpit/Display ("Lenkerstange
  // blieb so"). Von unten (Ursprung fest am Klappblock) auf die neue,
  // kuerzere Laenge zusammenstauchen, damit die Rohrspitze wieder genau am
  // (jetzt tieferen) Lenker endet.
  const stemTopRaw = m.barLocalY; // vor der Aenderung unten = Original-G2-Wert
  const stemBaseRaw = m.stemBaseY;
  if (m.barGroup) {
    m.barGroup.scale.x = BAR_EXTRA_WIDTH;
    m.barGroup.position.y -= BAR_HEIGHT_DROP;
  }
  if (m.stemGroup && stemBaseRaw != null) {
    const oldSpan = stemTopRaw - stemBaseRaw;
    const newSpan = stemTopRaw - BAR_HEIGHT_DROP - stemBaseRaw;
    m.stemGroup.scale.y = newSpan / oldSpan;
  }
  m.gripX *= BAR_EXTRA_WIDTH;
  m.barLocalY -= BAR_HEIGHT_DROP;
  m.barY -= BAR_HEIGHT_DROP;

  /* Schwingen in der Ruhelage steiler als beim G2: Player.js addiert diese
     Werte optional auf den animierten Einfederungswinkel drauf (siehe
     dort) -- rein optisch, die Federungsphysik selbst (Federweg/-haerte)
     bleibt unangetastet, nur die Grundstellung wirkt aufrechter/bulliger.
     Vorzeichen an der echten Weltraum-Geometrie nachgemessen (nicht nur
     hergeleitet): vorne baseline 16.7°, mit +0.16 auf 25.9° (steiler) --
     -0.16 machte sie mit 7.6° faelschlich FLACHER. Hinten baseline 13.1°,
     mit -0.2 auf 24.5° (steiler) -- +0.2 machte sie mit 1.6° flacher. */
  m.restSwingAngle = { front: 0.12, rear: -0.15 };

  // Hinteres Schutzblech runter -- der G4 faehrt ohne.
  if (m.parts?.fenderRear) {
    m.parts.fenderRear.parent?.remove(m.parts.fenderRear);
    delete m.parts.fenderRear;
  }
  m.hitboxes = m.hitboxes.filter((h) => h.id !== 'fenderRear');

  return m;
}
