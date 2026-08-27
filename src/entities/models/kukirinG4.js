import * as THREE from 'three';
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

/* "G4"-Schriftzug an den Lenkerstreben: bewusst KEIN Markenname/-logo
   (siehe Kommentar oben in kukirinG2.js -- Markenschriftzug ist dort
   bewusst weggelassen), nur die Modellbezeichnung -- als normale
   Druckbuchstaben (5x7-Pixelraster statt Siebensegment-Digitaloptik),
   flankiert von je einem kleinen, abgestuften Blockmuster-Cluster
   (gleiche Technik wie die Orangegrafik auf Deck/Schwinge weiter unten
   in dieser Datei -- dort ebenfalls kleine gestaffelte mats.accent-
   Quader statt einer echten Grafik). */
const FONT_5X7 = {
  G: ['01111', '10000', '10000', '10011', '10001', '10001', '01111'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
};
function buildPixelChar(pattern, cell, gap, prot, mat) {
  const grp = new THREE.Group();
  const rows = pattern.length;
  const cols = pattern[0].length;
  const pitch = cell + gap;
  const h = rows * pitch - gap;
  const w = cols * pitch - gap;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (pattern[r][c] !== '1') continue;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(prot, cell, cell), mat);
      mesh.position.set(0, h / 2 - r * pitch - cell / 2, -w / 2 + c * pitch + cell / 2);
      grp.add(mesh);
    }
  }
  grp.userData.w = w;
  grp.userData.h = h;
  return grp;
}
// Kleines gestaffeltes Blockmuster (Rennstreifen-Optik), direction +1/-1
// setzt es ueber bzw. unter den Schriftzug.
function stripeCluster(mat, direction, prot) {
  const grp = new THREE.Group();
  let y = 0.005;
  for (const s of [0.011, 0.008, 0.0055]) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(prot, s, s), mat);
    mesh.position.set(0, direction * (y + s / 2), 0);
    grp.add(mesh);
    y += s + 0.003;
  }
  return grp;
}
function buildG4Badge(mat, shadows) {
  const cell = 0.0045;
  const cellGap = 0.0013;
  const charGap = 0.005;
  const prot = 0.005;
  const badge = new THREE.Group();
  const letterG = buildPixelChar(FONT_5X7.G, cell, cellGap, prot, mat);
  const digit4 = buildPixelChar(FONT_5X7[4], cell, cellGap, prot, mat);
  const charW = letterG.userData.w;
  const charH = letterG.userData.h;
  letterG.position.z = -(charW + charGap) / 2;
  digit4.position.z = (charW + charGap) / 2;
  badge.add(letterG, digit4);

  const stripeUp = stripeCluster(mat, 1, prot);
  stripeUp.position.y = charH / 2 + 0.005;
  const stripeDown = stripeCluster(mat, -1, prot);
  stripeDown.position.y = -(charH / 2 + 0.005);
  badge.add(stripeUp, stripeDown);

  badge.traverse((o) => {
    if (o.isMesh) o.castShadow = shadows;
  });
  return badge;
}

export function buildKukirinG4(paintColor, opts = {}) {
  // Beide Bremsscheiben auf derselben Seite -- der G4 hat eine durchgehende
  // hydraulische Leitung, keine getrennte Kabelfuehrung wie der G2, deshalb
  // sitzen vorn und hinten auf derselben Seite. Original-G2: vorne links,
  // hinten rechts -- die hintere ist schon rechts, also die VORDERE spiegeln.
  const m = buildKukirinG2(paintColor, { ...opts, mirrorFrontBrake: true, headlightHousing: false });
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
    /* Der G4-Lenkerkopf ist in echt kein einzelnes Rohr wie beim G2, sondern
       zwei duenne Streben links/rechts, oben durch die Handlebar-Aufnahme
       geschlossen, dazwischen zwei duenne Querstreben -- komplett andere
       Struktur, keine Skalierung des G2-Rohrs. Das G2-Rohr bleibt also
       unangetastet (unsichtbar), der G4 bekommt eine eigene, neu gebaute
       Baugruppe in derselben STEER-Lokalposition (Ursprung am Klappblock
       unten) und exakt der gleichen Hoehe bis zum (abgesenkten) Lenker. */
    m.stemGroup.visible = false;
    const span = stemTopRaw - BAR_HEIGHT_DROP - stemBaseRaw;
    const shadows = opts.shadows !== false;
    const postMat = m.materials?.dark;
    const twinStem = new THREE.Group();
    twinStem.position.set(0, stemBaseRaw, 0);
    m.steer.add(twinStem);

    /* Tiefe (Laenge, Z) bestaetigt gut bei 6.5cm. Breite jetzt exakt gleich
       der Laenge gesetzt (quadratischer Abstand), und die Streben selbst
       deutlich duenner -- 2.2cm wirkte trotz "2cm duenn"-Vorgabe "viel zu
       fett", jetzt 1.4cm. */
    const postDepth = 0.065;
    const postGap = postDepth; // Mitte-zu-Mitte Abstand der beiden Streben (X)
    const postThick = 0.014;
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(postThick, span, postDepth), postMat);
      post.position.set((sx * postGap) / 2, span / 2, 0);
      post.castShadow = shadows;
      twinStem.add(post);
    }
    // Zwei Querstreben zwischen den Streben, duenn wie diese.
    for (const frac of [0.32, 0.72]) {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(postGap - postThick * 0.2, postThick * 0.85, postDepth * 0.85), postMat);
      brace.position.set(0, span * frac, 0);
      brace.castShadow = shadows;
      twinStem.add(brace);
    }
    // Oben "zu": Bruecke, auf der die Handlebar-Klemmung sitzt.
    const topCap = new THREE.Mesh(new THREE.BoxGeometry(postGap + postThick, postThick, postDepth * 1.15), postMat);
    topCap.position.set(0, span, 0);
    topCap.castShadow = shadows;
    twinStem.add(topCap);

    // "G4"-Badge auf der Aussenseite jeder Strebe -- senkrecht/parallel zur
    // Strebe montiert, keine Schraeglage (war zu schraeg, siehe Feedback).
    const badgeProt = 0.005;
    for (const sx of [-1, 1]) {
      const badge = buildG4Badge(m.materials.accent, shadows);
      badge.position.set(sx * (postGap / 2 + postThick / 2 + badgeProt / 2), span * 0.42, 0);
      twinStem.add(badge);
    }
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

  // Vorderlicht runter -- der G4 faehrt ohne. Player.js prueft m.headlight
  // vor jedem Zugriff (`if (this.model.headlight)`), null ist also sicher.
  if (m.headlight) {
    m.headlight.target?.parent?.remove(m.headlight.target);
    m.headlight.parent?.remove(m.headlight);
    m.headlight = null;
  }
  if (m.lensMesh) {
    m.lensMesh.parent?.remove(m.lensMesh);
    m.lensMesh = null;
  }

  return m;
}
