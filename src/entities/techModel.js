/**
 * Von echten Daten zur Fahrphysik — ohne Faustzahlen.
 *
 * Die Kette ist durchgehend physikalisch:
 *
 *   Ladestand -> Zellspannung -> Packspannung
 *   minus Spannungseinbruch unter Last (Innenwiderstand)
 *   mal Controller-Strom = elektrische Leistung
 *   mal Wirkungsgrad = Achsleistung
 *   geteilt durch Tempo = Vortriebskraft   (begrenzt vom Drehmoment)
 *   minus Rollwiderstand und Luftwiderstand = Beschleunigung
 *
 * Die Hoechstgeschwindigkeit wird nirgends eingetragen, sondern ergibt sich
 * als der Punkt, an dem sich Vortrieb und Widerstand aufheben. Wird der Akku
 * leer, sinkt die Spannung, damit die Leistung, damit das Tempo — von selbst.
 */

const RHO = 1.225; // Luftdichte in kg/m^3
const G = 9.81;

export const RIDER_KG = 75;

/**
 * Entladekurve einer Lithium-Ionen-Zelle: steil oben, langes Plateau,
 * steiler Abfall zum Schluss. Dazwischen linear interpoliert.
 */
const CELL_CURVE = [
  [0.0, 3.0],
  [0.05, 3.25],
  [0.15, 3.48],
  [0.3, 3.6],
  [0.5, 3.72],
  [0.75, 3.9],
  [0.9, 4.05],
  [1.0, 4.2],
];

export function cellVoltage(soc) {
  const s = Math.max(0, Math.min(1, soc));
  for (let i = 1; i < CELL_CURVE.length; i++) {
    const [s1, v1] = CELL_CURVE[i];
    if (s <= s1) {
      const [s0, v0] = CELL_CURVE[i - 1];
      return v0 + (v1 - v0) * ((s - s0) / (s1 - s0));
    }
  }
  return 4.2;
}

/** Leerlaufspannung des Packs. */
export function packVoltage(tech, soc) {
  return cellVoltage(soc) * tech.cells;
}

/**
 * Innenwiderstand des Packs. Er ist keine Konstante: leergefahren steigt er
 * deutlich an, deshalb bricht die Spannung am Ende einer Fahrt viel staerker
 * ein als am Anfang.
 */
export function packOhm(tech, soc) {
  const k = Math.max(0, 1 - Math.max(0, Math.min(1, soc)));
  return tech.internalOhm * (1 + 1.4 * k * k);
}

/**
 * Arbeitspunkt des Antriebs.
 *
 * Der Controller ist ein Tiefsetzsteller: er stellt den Tastgrad `duty` so
 * ein, dass der BATTERIESTROM die Grenze nicht ueberschreitet. Am Motor
 * liegt dann `duty * Packspannung` an, und der drehende Motor haelt mit
 * seiner Gegenspannung dagegen:
 *
 *   Gegenspannung  E   = Ke * omega
 *   Phasenstrom    I   = (duty * U - E) / R_Motor
 *   Batteriestrom  Ib  = duty * I
 *
 * Daraus folgt alles Weitere von selbst — und zwar genau das Verhalten, das
 * man am Roller sieht:
 * - Beim Anfahren ist duty klein, der Phasenstrom riesig, der Batteriestrom
 *   aber maessig. Begrenzt wird hier das Drehmoment, nicht der Strom.
 * - Bei mittlerem Tempo laeuft der Batteriestrom in die Grenze.
 * - Am Ende der Fahnenstange holt die Gegenspannung die Klemmenspannung ein,
 *   der Strom faellt von allein ab. Kein Faktor, keine Kennlinie.
 */
export function drivePoint(tech, d, soc, iLimit, v, polV = 0) {
  const vOpen = packVoltage(tech, soc);
  const rInt = packOhm(tech, soc);
  const rM = tech.motorOhm;
  const omega = Math.max(0, v) / d.wheelR;
  const emf = tech.motorKe * omega;
  const iTorque = tech.maxTorqueNm / tech.motorKe;

  /* Spannung und Strom haengen voneinander ab — drei Durchlaeufe reichen,
     danach aendert sich nichts mehr in der dritten Nachkommastelle. */
  let iBatt = 0;
  let iPhase = 0;
  let duty = 0;
  let vLoad = Math.max(1, vOpen - polV);
  for (let k = 0; k < 3; k++) {
    vLoad = Math.max(1, vOpen - polV - iBatt * rInt);
    /* Tastgrad, bei dem der Batteriestrom genau die Grenze trifft:
       duty^2 * U / R - duty * E / R = Ilim   ->  Mitternachtsformel */
    const dLim = (emf + Math.sqrt(emf * emf + 4 * vLoad * iLimit * rM)) / (2 * vLoad);
    duty = Math.min(1, dLim);
    iPhase = Math.max(0, (duty * vLoad - emf) / rM);
    if (iPhase > iTorque) {
      // Drehmomentgrenze: der Controller nimmt den Tastgrad zurueck
      iPhase = iTorque;
      duty = Math.min(1, (emf + iPhase * rM) / vLoad);
    }
    iBatt = duty * iPhase;
  }

  const pElec = vLoad * iBatt;
  const pCopper = iPhase * iPhase * rM;
  const pEm = emf * iPhase; // elektromagnetisch erzeugte Leistung
  const idleW = tech.idleW ?? 0;
  /* Kraft aus dem Drehmoment, nicht aus der Leistung — sonst wird sie bei
     v gegen 0 unendlich. Eisen- und Lagerverluste als Gegenkraft. */
  const shaftN = (tech.motorKe * iPhase * tech.driveEfficiency) / d.wheelR;
  const idleN = idleW / Math.max(1.2, v);

  return {
    volt: vLoad,
    amp: iBatt,
    phaseAmp: iPhase,
    duty,
    watt: pElec,
    copperW: pCopper,
    axleWatt: Math.max(0, pEm * tech.driveEfficiency - idleW),
    force: Math.max(0, shaftN - idleN),
    noLoadSpeed: (vLoad / tech.motorKe) * d.wheelR,
  };
}

/**
 * Rekuperation (E-ABS). Der Controller laeuft rueckwaerts als Hochsetz-
 * steller und regelt einen Bremsstrom ein. Die Bremskraft kommt aus dem
 * Drehmoment, in den Pack geht das, was nach den Kupferverlusten uebrig
 * bleibt.
 *
 * Zwei Grenzen, die man am echten Roller merkt: bei fast vollem Akku nimmt
 * der Regler nichts mehr an (die Bremse faellt dann einfach aus), und im
 * Schritttempo ist die Gegenspannung zu klein, um ueberhaupt Strom
 * aufzubauen.
 */
export function regenPoint(tech, d, soc, iPhaseLimit, v, polV = 0) {
  const omega = Math.max(0, v) / d.wheelR;
  const emf = tech.motorKe * omega;
  const rM = tech.motorOhm;
  const vOpen = packVoltage(tech, soc) - polV;

  const accept = Math.max(0, Math.min(1, (1 - soc) / 0.05));
  const spool = Math.max(0, Math.min(1, (v - 1.0) / 1.8));
  const iPhase = Math.max(0, iPhaseLimit * accept * spool);
  if (iPhase <= 0.01) {
    return { force: 0, amp: 0, watt: 0, volt: vOpen, phaseAmp: 0 };
  }

  const pGen = Math.max(0, emf * iPhase - iPhase * iPhase * rM) * tech.driveEfficiency;
  const rInt = packOhm(tech, soc);
  // Beim Laden STEIGT die Klemmenspannung um den Innenwiderstand
  let iBatt = pGen / Math.max(1, vOpen);
  const vLoad = vOpen + iBatt * rInt;
  iBatt = pGen / Math.max(1, vLoad);

  return {
    force: (tech.motorKe * iPhase) / d.wheelR,
    amp: iBatt,
    watt: pGen,
    volt: vLoad,
    phaseAmp: iPhase,
  };
}

/**
 * Schleppmoment oberhalb der Leerlaufdrehzahl. Ab da uebersteigt die
 * Gegenspannung die Packspannung, und der Strom fliesst durch die
 * Freilaufdioden zurueck — ob man will oder nicht. Genau deshalb hat ein
 * E-Scooter bergab eine natuerliche Endgeschwindigkeit, auch ohne dass
 * irgendetwas abriegelt.
 */
export function overrunPoint(tech, d, soc, v, polV = 0) {
  const emf = (tech.motorKe * Math.max(0, v)) / d.wheelR;
  const vPack = packVoltage(tech, soc) - polV;
  if (emf <= vPack) return { force: 0, amp: 0, watt: 0 };
  const iPhase = (emf - vPack) / tech.motorOhm;
  const pGen = Math.max(0, emf * iPhase - iPhase * iPhase * tech.motorOhm) * tech.driveEfficiency;
  return {
    force: (tech.motorKe * iPhase) / d.wheelR,
    amp: pGen / Math.max(1, vPack),
    watt: pGen,
  };
}

/** Fahrwiderstand in Newton: Rollen plus Luft. */
export function resistanceN(d, v) {
  return d.fRoll + 0.5 * RHO * d.cdA * v * v;
}

/**
 * Tempo suchen, bei dem Vortrieb und Widerstand gleich gross sind — also
 * das, was der ANTRIEB hergibt. Was der Roller wirklich faehrt, ist
 * zusaetzlich durch die Software begrenzt.
 */
export function solveTopSpeed(tech, d, soc, amps) {
  let lo = 0;
  let hi = 40;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (drivePoint(tech, d, soc, amps, mid).force > resistanceN(d, mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Arbeitspunkt beim Halten einer festen Geschwindigkeit (Dauerbetrieb). */
export function cruisePoint(tech, d, soc, iLimit, v) {
  const need = resistanceN(d, v);
  let lo = 0;
  let hi = iLimit;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (drivePoint(tech, d, soc, mid, v).force < need) lo = mid;
    else hi = mid;
  }
  return drivePoint(tech, d, soc, hi, v);
}

export function deriveFromTech(tech) {
  const mRider = tech.riderKg ?? RIDER_KG;
  const mTotal = tech.weightKg + mRider;
  const wheelR = (tech.wheelInch * 0.0254) / 2;

  // Luftwiderstand aus Beiwert und Stirnflaeche, nicht rueckgerechnet
  const cdA = tech.cd * tech.frontalAreaM2;
  const fRoll = tech.rollingCrr * mTotal * G;
  const d0 = { wheelR, cdA, fRoll, mTotal };

  // Der Controller begrenzt Strom UND Tempo
  /* Jede Stufe hat eine Stromgrenze UND eine Abriegelung. Auch Sport ist
     abgeriegelt — genau deshalb bringt ein anderer Controller etwas. */
  const modes = tech.levels.map((lv) => ({
    id: lv.id,
    amps: lv.amps,
    top: lv.topKmh / 3.6,
    uncapped: false,
  }));

  const top = modes[modes.length - 1];
  const topFull = solveTopSpeed(tech, d0, 1.0, top.amps);
  const topHalf = solveTopSpeed(tech, d0, 0.5, top.amps);
  const topLow = solveTopSpeed(tech, d0, 0.1, top.amps);
  const launch = drivePoint(tech, d0, 1.0, top.amps, 0.5);
  const cruise = cruisePoint(tech, d0, 1.0, top.amps, Math.min(topFull, top.top));

  /* Spitzenleistung ueber den ganzen Geschwindigkeitsbereich statt nur am
     Anfahrpunkt. Bei Scootern, die beim Start stromgrenzen-begrenzt sind
     (G2/G4), liegt das Maximum genau dort -- Wert bleibt gleich. Bei einem
     Controller mit hoher Phasenstromgrenze ist es umgekehrt: aus dem Stand
     fliesst viel Phasenstrom bei kleinem Tastgrad, der BATTERIESTROM bleibt
     klein, und die Leistung erreicht ihr Maximum erst mitten im
     Geschwindigkeitsbereich. Der Anfahrpunkt allein zeigte dort ein Drittel
     der echten Spitzenleistung. */
  let peakW = launch.watt;
  for (let v = 1; v < Math.max(8, topFull * 1.1); v += 0.5) {
    peakW = Math.max(peakW, drivePoint(tech, d0, 1.0, top.amps, v).watt);
  }

  const brakeG = tech.brakeG ?? (tech.brakeFront && tech.brakeRear ? 0.47 : 0.3);

  const stats = {
    brake: brakeG * G,
    grip: tech.grip ?? 1.05,
    mass: mTotal,
    mTotal,
    wheelbase: tech.wheelbase,
    steerMax: tech.steerMax,
    steerFalloff: tech.steerFalloff ?? 2.4,
    wheelR,
    deckH: tech.deckH,
    battery: 1,
    wheelieEase: tech.wheelieEase ?? 0.8,
    stability: tech.stability ?? 1.1,
    dragK: (0.5 * RHO * cdA) / mTotal,
    rollK: fRoll / mTotal,
    tech,
    derived: d0,
    suspension:
      tech.springRateFrontNpm != null
        ? {
            frontWeightFrac: tech.frontWeightFrac,
            cgHeightM: tech.cgHeightM,
            travelFrontM: tech.travelFrontM,
            travelRearM: tech.travelRearM,
            springRateFrontNpm: tech.springRateFrontNpm,
            springRateRearNpm: tech.springRateRearNpm,
            damperFrontNspm: tech.damperFrontNspm,
            damperRearNspm: tech.damperRearNspm,
          }
        : null,
  };

  const derived = {
    ...d0,
    cdA: +cdA.toFixed(3),
    wh: Math.round(tech.cells * 3.7 * tech.capacityAh),
    packFullV: +(4.2 * tech.cells).toFixed(1),
    packNomV: +(3.7 * tech.cells).toFixed(1),
    packEmptyV: +(3.0 * tech.cells).toFixed(1),
    peakAmps: top.amps,
    peakWatt: Math.round(peakW),
    launchAccel: +(launch.force / mTotal).toFixed(2),
    launchForce: Math.round(launch.force),
    brakeG: +brakeG.toFixed(2),
    mTotal: +mTotal.toFixed(1),
    capKmh: +(top.top * 3.6).toFixed(1),
    cruiseWatt: Math.round(cruise.watt),
    cruiseAmp: +cruise.amp.toFixed(1),
    topFullKmh: +(topFull * 3.6).toFixed(1),
    topHalfKmh: +(topHalf * 3.6).toFixed(1),
    topLowKmh: +(topLow * 3.6).toFixed(1),
    noLoadKmh: +(launch.noLoadSpeed * 3.6).toFixed(1),
    /** Anzeige luegt: angezeigt = echt * displayFactor */
    displayFactor: tech.displayTopKmh / tech.displayAtRealKmh,
  };
  stats.derived = derived;

  return { stats, modes, derived };
}

/** Zeilen aus dem Datenblatt. */
export function techSheet(tech, derived, t) {
  return [
    [t('techMotor'), `${tech.motorNominalW} W / ${tech.motorPeakW} W ${t('techPeak')}`],
    [t('techMotorPos'), t(tech.motorPos === 'rear' ? 'techRear' : 'techFront')],
    [t('techBattery'), `${tech.cells}S · ${tech.capacityAh} Ah · ${derived.wh} Wh`],
    [t('techVoltage'), `${derived.packEmptyV} – ${derived.packFullV} V`],
    [t('techWeight'), `${tech.weightKg} kg`],
    [t('techTire'), `${tech.wheelInch}" ${t(tech.tubeless ? 'techTubeless' : 'techTube')}`],
    [t('techBrakes'), t(tech.brakeType)],
    [t('techSusp'), t(tech.suspension)],
    [t('techRange'), `${tech.rangeKm} km`],
  ];
}

/** Was sich daraus ergibt — nichts davon steht im Datenblatt. */
export function derivedSheet(derived, t) {
  return [
    [t('techTotal'), derived.mTotal + ' kg'],
    [t('techCdA'), derived.cdA.toFixed(2) + ' m²'],
    [t('techRollN'), derived.fRoll.toFixed(1) + ' N'],
    [t('techPeakDraw'), derived.peakAmps + ' A · ' + derived.peakWatt + ' W'],
    [t('techLaunch'), derived.launchForce + ' N · ' + derived.launchAccel.toFixed(2) + ' m/s²'],
    [t('techNoLoad'), derived.noLoadKmh + ' km/h'],
    [t('techCap'), derived.capKmh + ' km/h'],
    [t('techCruise'), derived.cruiseAmp + ' A · ' + derived.cruiseWatt + ' W'],
    [t('techTopByCharge'), `${derived.topFullKmh} / ${derived.topHalfKmh} / ${derived.topLowKmh} km/h`],
    [t('techBrakeG'), derived.brakeG.toFixed(2) + ' g'],
  ];
}
