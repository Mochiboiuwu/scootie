# Eigene Scooter für Scootie bauen

Du brauchst **Blender** (kostenlos, blender.org). Andere Programme gehen auch,
solange sie `.glb` exportieren können.

---

## Kurzfassung

1. In Blender bauen (Maße und Achsen siehe unten).
2. Teile richtig benennen: `wheel_front`, `wheel_rear`, `steer`, `grip_left`, `grip_right`.
3. Als **`.glb`** exportieren.
4. Datei nach `public/scooters/` legen, Spiel neu laden — fertig.

Zum schnellen Ausprobieren kannst du die Datei auch einfach in die Garage ziehen;
das überlebt aber keinen Neustart.

## Von Null anfangen

### 1. Maße

Das Spiel skaliert dein Modell automatisch auf **etwa 1,05 m Länge**. Trotzdem
solltest du realistisch modellieren, sonst stimmen die Verhältnisse nicht:

| Teil | Richtwert |
|---|---|
| Gesamtlänge | 1,05 – 1,25 m |
| Lenkerhöhe über Boden | 0,95 – 1,15 m |
| Lenkerbreite | 0,50 – 0,68 m |
| Raddurchmesser | 0,20 – 0,32 m (8" – 12") |
| Trittbrett über Boden | 0,10 – 0,18 m |
| Trittbrettlänge | 0,55 – 0,80 m |

### 2. Ausrichtung — das ist der wichtigste Punkt

- **Vorderrad zeigt in Blender nach −Y.** Merkhilfe: Drück `Numpad 1`
  (Frontansicht) — der Scooter muss dich anschauen, also mit dem Vorderrad
  Richtung Bildschirm.
  Der glTF-Export dreht die Szene −90° um X, aus Blender −Y wird dabei glTF +Z —
  und genau +Z erwartet das Spiel als Fahrtrichtung.
- **Oben ist +Z** (Blender-Standard).
- **Das Modell steht auf Höhe 0** — die Räder berühren die Nulllinie.
  Der Ursprung (0,0,0) liegt mittig zwischen den Rädern, auf dem Boden.

Wenn die Ausrichtung nicht stimmt, versucht das Spiel es geradezubiegen
(es dreht das Modell so, dass die längere Achse nach vorne zeigt), aber verlassen
solltest du dich nicht darauf.

### 3. Teile benennen

Das Spiel sucht nach diesen Namen. Groß-/Kleinschreibung egal.

| Objektname | Was passiert |
|---|---|
| `wheel_front` (oder `rad_vorne`, `tire_front`) | dreht sich beim Fahren |
| `wheel_rear` (oder `rad_hinten`, `tire_rear`) | dreht sich beim Fahren |
| `steer` (oder `lenker`, `gabel`, `handlebar`) | dreht sich beim Lenken |
| `grip_left` / `grip_right` | dort greift der Fahrer hin |

**Wichtig für die Räder:** Der **Objekt-Ursprung muss in der Radmitte liegen**,
sonst eiert das Rad beim Drehen. In Blender: Rad auswählen, 3D-Cursor auf die
Radmitte setzen (`Shift+S` → *Cursor to Selected* im Bearbeitungsmodus mit
allen Vertices markiert), dann *Objekt → Ursprung setzen → Ursprung zum 3D-Cursor*.

**Wichtig für `steer`:** Das muss ein Objekt (am besten ein leeres Objekt / Empty)
sein, dessen Ursprung **an der Lenkachse unten** sitzt, also dort, wo die Gabel
ins Rohr geht. Alles, was mitlenken soll — Gabel, Vorderrad, Lenker, Scheinwerfer —
kommt als **Kind** darunter (in Blender: erst die Teile markieren, dann `steer`
zuletzt, `Strg+P` → *Objekt (Transformation beibehalten)*).

Findet das Spiel keine `grip_*`-Objekte, schätzt es die Griffposition aus der
Silhouette (oberste 16 cm des Modells). Das klappt meistens, ist aber ungenauer.

### 4. Material

Das Spiel nutzt PBR (Principled BSDF). Diese Werte kommen mit:

- **Base Color** — die Farbe
- **Metallic** — 0 für Kunststoff/Gummi, 0,8 – 1,0 für Metall
- **Roughness** — 0,05 blank poliert, 0,3 Lack, 0,9 Gummi
- **Emission** — leuchtet, gut für Scheinwerfer, Display, LED-Streifen
- **Normal Map** — funktioniert, wenn du sie in die Textur backst

Was **nicht** übernommen wird: Blender-Nodes außer Principled BSDF, prozedurale
Texturen (vorher backen!), Transparenz mit Brechung.

Tipp: Halte dich mit spiegelglatten Metallflächen zurück. Unter dem hellen
Himmel wird daraus schnell eine weiße Fläche.

### 5. Polygone

Realistisch sind **5 000 – 40 000 Dreiecke**. Der Scooter ist immer im Bild,
aber es ist nur einer — du kannst also ruhig ins Detail gehen. Über 100 000
wird es auf schwächeren Rechnern spürbar.

### 6. Export aus Blender

*Datei → Exportieren → glTF 2.0 (.glb/.gltf)*

Einstellungen:

- **Format:** `glTF Binary (.glb)` ← eine einzige Datei, Texturen inklusive
- **Include → Limit to:** nur *Selected Objects* anhaken, wenn du nur den
  Scooter exportieren willst (Kamera und Licht bleiben sonst mit drin)
- **Transform → +Y Up:** an (Standard)
- **Data → Mesh:** *Apply Modifiers* an
- **Data → Material:** *Export*
- **Compression:** aus (Draco wird nicht unterstützt)

Datei nach `public/scooters/` speichern. Der Dateiname wird zum Namen im Spiel:
`Mein_Renner.glb` → „Mein Renner".

---

## Fahrwerte

Importierte Scooter fahren sich aktuell wie der **Nimbus GT Dual** und erben
dessen Fahrstufen (Walk 6 / Eco 22 / Drive 38 / Sport 55 km/h, mit Zweitmotor
bis 65 km/h). Eigene Werte pro Modell sind noch nicht drin — das kommt, sobald
wir sehen, wie du die Scooter tatsächlich baust.

Wenn du jetzt schon eigene Werte willst, kannst du sie in
`src/entities/scooterDefs.js` als festes Modell eintragen. Der Block ist
kommentiert; du brauchst nur `stats` (Fahrverhalten) und `style` (Aussehen des
prozeduralen Modells) zu kopieren und anzupassen.

---

## Häufige Fehler

| Problem | Ursache |
|---|---|
| Scooter liegt auf der Seite oder fährt seitwärts | Falsche Achse. In der Frontansicht (`Numpad 1`) muss dich das Vorderrad anschauen. |
| Räder drehen sich nicht | Objekte heißen nicht `wheel_front` / `wheel_rear`. |
| Rad eiert beim Drehen | Objekt-Ursprung liegt nicht in der Radmitte. |
| Fahrer greift ins Leere | Kein `grip_left` / `grip_right`, und die Schätzung liegt daneben. |
| Alles ist schwarz | Kein Material zugewiesen, oder nur Blender-interne Nodes. |
| Alles ist weiß/spiegelnd | Roughness zu niedrig bei Metallic 1. |
| Scooter ist riesig oder winzig | Sollte nicht passieren — das Spiel skaliert. Wenn doch: Skalierung in Blender anwenden (`Strg+A` → *Skalierung*). |
| Datei taucht nicht in der Garage auf | Liegt sie wirklich in `public/scooters/`? Endung `.glb`? Spiel neu geladen? |
