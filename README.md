# Scootie — Alpha v0.0.1

Ein 3D-E-Scooter-Simulator mit offener Stadt. Läuft im Browser (Three.js/WebGL2),
lässt sich später als Desktop-App verpacken.

---

## Starten

```bash
npm install
```

```bash
npm run dev
```

Der Browser öffnet sich automatisch auf `http://localhost:5173`.

Fertige Version bauen (landet in `dist/`, kann auf jeden Webspace):

```bash
npm run build
```

---

## Steuerung

Im Spiel jederzeit mit **F1** einblenden. Beim ersten Losfahren zeigt sie sich von selbst.

| Taste | Funktion |
|---|---|
| **Mausrad** | **Gas stufenlos** — wie ein Daumengashebel, die Stellung bleibt stehen |
| `W` / `↑` | Vollgas, solange gehalten (Kickdown); danach zurück auf die Hebelstellung |
| `S` / `↓` | Bremse, im Stand rückwärts — nimmt das Gas auf null |
| `Leertaste` | Vollbremsung |
| `A` `D` / `←` `→` | Lenken |
| **`Shift`** | **Fahrstufe hoch** |
| **`Strg`** | **Fahrstufe runter** |
| **`X`** | **Zweitmotor an/aus** (nur bei Dual-Scootern) |
| `F` | Wheelie: Nase hoch (antippen = Ruck, halten = anhaltend) |
| `E` | Wheelie: Nase runter (antippen = Ruck, halten = anhaltend) |
| `C` | Kamera wechseln (Verfolger → weit → Ego → Cinematic) |
| Rechte Maustaste + ziehen | Umsehen |
| `V` | Freie Kamera an/aus — loest sich vom Scooter |
| `W` `A` `S` `D` (frei) | Fliegen |
| `Leer` / `Strg` (frei) | Hoch / runter |
| `Shift` (frei) | Schneller, `Alt` langsamer |
| Mausrad (frei) | Flugtempo einstellen |
| `L` | Licht an/aus |
| `H` | Klingel |
| `R` | Zurücksetzen (letzte sichere Position) |
| `F1` | Steuerung ein-/ausblenden |
| `P` | Foto-Modus (HUD aus) |
| `Esc` | Pause |

**Gamepad** wird automatisch erkannt: RT Gas, LT Bremse, linker Stick lenken,
R1/L1 Fahrstufe hoch/runter, ✕ Zweitmotor, ▢ Wheelie Nase hoch, ○ Wheelie Nase
runter, △ Kamera, rechter Stick umsehen, Select Zurücksetzen, Start Pause.

### Fahrstufen

Jeder Scooter hat seine eigene Stufenleiter — links unten im HUD sichtbar:

| Stufe | Wofür |
|---|---|
| **Walk** | 6 km/h. Schieben durch Fußgängerzonen. |
| **Eco** | Sparsam, gemächlich, reicht weit. |
| **Drive** | Der normale Alltagsmodus. Startstufe. |
| **Sport** | Volle Leistung, voller Verbrauch. |

**Zweitmotor** (`X`) gibt es nur bei den Dual-Modellen. Er hebt Topspeed und
Durchzug deutlich an und verdoppelt fast den Verbrauch. Bei Single-Motor-Scootern
sagt das Spiel dir das.

Der zweite Motor sitzt im Vorderrad — **im Wheelie zieht er nicht mit.** Topspeed
und Wheelie schließen sich also aus, und das HUD zeigt in dem Moment `DUAL · 1 RAD`.

## Was drin ist

**Welt**
- Stadtviertel ~900 × 900 m: 8 × 8 Blöcke, Straßenraster, Gehwege mit echten Bordsteinen
- Häuser mit Erdgeschoss-Läden, Dachaufbauten, nachts beleuchteten Fenstern
- Parks, zwei Plätze mit Treppen, Rampen und Sitzkanten zum Drüberfahren
- Über 1000 geparkte Autos, ~800 Straßenlaternen, Ampeln, Bänke, Bäume, Poller,
  Hydranten, Bushaltestellen, Fahrradständer, Brunnen
- Dynamischer Tag-/Nacht-Zyklus mit echtem Himmelsmodell, Sonne, Mond, Sternen
- Regen mit nassen Straßen: sichtbar weniger Grip, mehr Spiegelung, Gischt am Hinterrad

**Fahren (semi-realistisch)**
- Vier Fahrstufen pro Scooter plus zuschaltbarer Zweitmotor
- Einspurmodell mit Motorkennlinie, Luft- und Rollwiderstand
- Seitliche Reibgrenze — darüber rutscht der Scooter weg (Drift, und irgendwann Sturz)
- Lenkeinschlag geht mit dem Tempo stark zurück (sonst wäre es unfahrbar)
- Wheelie ueber zwei Tasten, symmetrisch: **`F`** zieht nach hinten (Nase
  hoch), **`E`** drueckt nach vorn (Nase runter). Beide wirken doppelt — kurz
  antippen gibt einen kraeftigen Ruck, halten eine anhaltende, weich
  hochlaufende Kraft. Das Rückstellmoment der Schwerkraft nimmt mit dem
  Winkel ab, der Punkt ist also instabil. Der Motor drückt beim Hochziehen
  mit und macht es leichter, je mehr Gas und je stärker die Stufe. Bei
  Schrittgeschwindigkeit fehlt diese Hilfe, dort liegt der Balancepunkt
  gefährlich nah an der Überschlagsgrenze. Wer voll am Gas bleibt, kippt
  immer.
- Akku-Spannungslage: ein leerer Pack liefert weniger Spannung und damit
  weniger Leistung — Durchzug und Topspeed gehen spürbar mit runter, lange
  bevor er abschaltet.
- Bordsteine, Treppen und Rampen werden befahren, nicht durchdrungen
- Kein Bunny Hop: das sind getunte E-Scooter, keine Stunt-Roller. Airtime gibt
  es trotzdem — über Bordsteinkanten, Treppen und die Rampen am Platz
- Untergrund zählt: Asphalt, Gehweg, Platz, Treppe, Gras haben unterschiedlichen Grip
- Akku leert sich, bei leer wird der Scooter zum Tretroller
- Fahrhilfe zuschaltbar (Einstellungen → Spiel)

**Sonstiges**
- Fahrerfigur vorhanden, aber **standardmäßig aus** (Einstellungen → Spiel →
  Fahrerfigur zeigen). Sie ist ein Platzhalter und verdeckt den Scooter.
- 5 eingebaute Scooter mit je 5 Lackierungen, dazu `.glb`-Import
- Deutsch/Englisch umschaltbar, Einstellungen werden lokal gespeichert
- Kompletter Klang synthetisch erzeugt (WebAudio) — keine Audiodateien nötig

---

## Scooter-Kategorien

Die Kategorie sagt, wie **tief** ein Scooter modelliert ist — nicht, wie schnell
er fährt. Sie legt fest, welche Daten ein Modell mitbringen muss. In der Garage
ist die Liste danach gruppiert.

| Kategorie | Was das Modell mitbringt |
|---|---|
| **Arcade** | Nur Fahrwerte. Ein Kollisionskörper für den ganzen Scooter, keine technischen Daten, Werte nach Gefühl gesetzt. |
| **Semi-Realistisch** | Echte technische Daten (Motorleistung, Akku, Reifen, Bremsen, Gewicht). Die Fahrphysik wird daraus abgeleitet statt geraten. Grobe Trefferzonen für die wichtigsten Baugruppen. |
| **Realistisch** | Zusätzlich Verschleiß und Schaden an einzelnen Komponenten. |

### Trefferzonen und Anbauteile

Semi-Scooter haben Trefferzonen pro Bauteil ([hitboxes.js](src/entities/hitboxes.js)) —
beim G2 neun Quader für Räder, Trittbrett, Schwinge, Schutzblech, Gabel, Stem
und Lenker. Weil der G2 sehr kantig gebaut ist, decken Quader die Form gut ab.

Daraus wird der **Aufsetzwinkel** berechnet: ab wann schleift hinten ein Teil
über die Straße. Das ist keine Konstante, sondern folgt aus der Geometrie —
und ändert sich mit, wenn man in der Garage etwas abschraubt.

Beim G2 setzt das **Schutzblech hinten bei 28°** auf. Knapp 8° darüber hakt es
und reißt den Scooter weg — mit Blech ist bei rund 36° Schluss. Abgenommen
setzt gar nichts mehr auf. Genau deshalb bauen Leute das Blech ab.

### Wheelie

**Es gibt keinen Maximalwinkel.** Ob man hängenbleibt, entscheidet nicht der
Winkel, sondern wie schnell sich der Scooter dabei aufstellt: Der Fahrer kann
nur eine begrenzte Drehrate abfangen, und mit Tempo wird das schwerer, weil der
Antrieb weiter nachschiebt und weniger Zeit zum Reagieren bleibt.

| Tempo | Abfangrate |
|---|---|
| 8 km/h | 3,6 rad/s |
| 25 km/h | 2,3 rad/s |
| 45 km/h | 1,2 rad/s |

Deshalb ist ein 90-Grad-Wheelie auch bei 45 km/h möglich — man muss nur langsam
genug dort hinkommen. Reißt man ihn hoch, liegt man nach 0,4 Sekunden. Jenseits
von 100° liegt der Schwerpunkt hinter der Achse, ab da holt das nichts mehr
zurück.

Gehalten wird mit **`F`** (nach hinten) und **`E`** (nach vorn) — das ist die
Gewichtsverlagerung des Fahrers. Gas allein ist viel zu grob dafür, und
jenseits des Umkehrpunkts verliert `E` an Wirkung, weil dann kein Gewicht
mehr vor der Achse ist, das die Nase zurückholen könnte.

Mit Schutzblech ist deutlich früher Schluss: Es setzt bei 28° auf, hakt 8°
darüber sofort — und selbst leichtes Dauerschleifen nimmt einen nach gut einer
Sekunde mit.

---

## Eigene Scooter

Zwei Wege:

1. **Datei in den Ordner legen** — `.glb` nach `public/scooters/` kopieren, Spiel neu
   laden. Der Scooter taucht in der Garage auf.
2. **Drag & Drop** — Garage öffnen und die Datei ins Feld unten rechts ziehen.
   Gut zum schnellen Ausprobieren, überlebt aber keinen Neustart.

Wie man einen Scooter selbst baut — Maße, Achsen, Teile-Benennung, Blender-Export —
steht in **[SCOOTER_GUIDE.md](SCOOTER_GUIDE.md)**.

---

## Was noch fehlt (bewusst nicht in der Alpha)

- Rennen und Zeitfahren mit Checkpoints und Bestzeiten
- Trick-Punkte und Combo-System
- Fahrender Verkehr und Fußgänger
- Polizei
- Aufträge / Lieferjobs
- Eigene Fahrwerte und Fahrstufen pro importiertem Scooter (aktuell erben sie die vom Nimbus GT Dual)
- Materialien und Scooter-Design — die eingebauten Modelle sind Platzhalter
- Eine richtige Fahrerfigur (am besten als geriggtes `.glb`, gleicher Weg wie die Scooter)

---

## Aufbau des Codes

```
src/
  main.js                Einstieg
  core/
    Game.js              Zustände, Hauptschleife, verbindet alles
    Input.js             Tastatur, Maus, Gamepad
    CameraRig.js         Verfolger-, Ego- und Cinematic-Kamera
    Settings.js          Einstellungen + Qualitätsstufen
    Audio.js             synthetischer Klang (WebAudio)
  world/
    City.js              Stadtgenerator, Bodenabfrage, Kollision
    propGeo.js           Stadtmöbel (Laternen, Bänke, Autos, ...)
    textures.js          alle Texturen, auf Canvas gemalt
    Sky.js               Tag/Nacht, Sonne, Mond, Nebel, Reflexionen
    Weather.js           Regen und Nässe
  entities/
    ScooterBuilder.js    baut die Scooter aus Primitiven
    scooterDefs.js       Fahrwerte und Aussehen der 5 Modelle
    Rider.js             Fahrerfigur mit IK
    Player.js            klebt Physik, Modell und Fahrer zusammen
  physics/
    ScooterPhysics.js    die Fahrphysik
  render/
    Renderer.js          Renderer + Post-Processing
    materials.js         Materialbibliothek
  ui/
    HUD.js               Tacho, Akku, Balance, Uhr, Meldungen
    Menu.js              Menü, Garage, Einstellungen, Steuerung
  i18n/index.js          Deutsch/Englisch
```

**Zwei Stellen, an denen die meisten Änderungen passieren werden:**
`src/entities/scooterDefs.js` für die Fahrwerte und
`src/physics/ScooterPhysics.js` für das Fahrgefühl.

### Entwicklerhilfe

Im Dev-Server gibt es `POST /__shot?name=xyz` — schickt man ein PNG als Data-URL
dorthin, landet es unter `.shots/xyz.png`. Praktisch, um Bildstände zu vergleichen.
Im gebauten Spiel existiert das nicht.

In der Konsole liegt das laufende Spiel unter `window.__scootie`.
