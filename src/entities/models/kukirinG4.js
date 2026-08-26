import { buildKukirinG2 } from './kukirinG2.js';

/**
 * Kukirin G4 — grosse Schwester des G2, gleiches Chassis.
 *
 * Die G2-Geometrie ist kein parametrisches Modell, sondern hunderte einzeln
 * von Referenzfotos abgemessene, absolute Koordinaten (Rahmenwinkel,
 * Federposition, Schwingenpunkte). Die Konstanten oben in kukirinG2.js
 * (R, WB, DECK_L, ...) einfach zu aendern wuerde dieses Gefuege zerreissen,
 * ohne alle abhaengigen Einzelmasse mitzuziehen.
 *
 * Sauberer: die komplette, fertige Baugruppe gleichmaessig skalieren --
 * das haelt jede innere Relation exakt (echtes 3D-Standardverfahren fuer
 * "gleiches Fahrzeug, groesser"). Der Faktor ist bewusst identisch mit dem
 * Verhaeltnis 11"/10" Reifen (SCALE = 1.1), damit das sichtbare Rad exakt
 * zum physikalischen wheelR (aus tech.wheelInch=11 abgeleitet) passt --
 * siehe KUKIRIN_G4_TECH.wheelbase in scooterDefs.js, die ebenfalls mit
 * diesem Faktor aus dem G2-Wert (0.96) skaliert wurde.
 */
export const G4_SCALE = 1.1;

export function buildKukirinG4(paintColor, opts = {}) {
  const m = buildKukirinG2(paintColor, opts);
  m.group.scale.setScalar(G4_SCALE);
  m.group.name = 'kukirin-g4';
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
  m.wheelbase *= G4_SCALE;

  // Hinteres Schutzblech runter -- der G4 faehrt ohne.
  if (m.parts?.fenderRear) {
    m.parts.fenderRear.parent?.remove(m.parts.fenderRear);
    delete m.parts.fenderRear;
  }
  m.hitboxes = m.hitboxes.filter((h) => h.id !== 'fenderRear');

  return m;
}
