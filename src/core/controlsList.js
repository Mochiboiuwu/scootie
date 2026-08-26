/**
 * Eine einzige Quelle fuer die Tastenbelegung.
 * Wird sowohl vom Menue-Bildschirm als auch von der Einblendung im Spiel
 * (F1) benutzt — so koennen die beiden nicht auseinanderlaufen.
 */

export const CONTROL_GROUPS = [
  {
    title: 'cDrive',
    rows: [
      { keys: ['Mausrad'], desc: 'kThrottle', hi: true },
      { keys: ['W', '↑'], desc: 'kThrottleFull' },
      { keys: ['S', '↓'], desc: 'kBrake' },
      { keys: ['Leer'], desc: 'kBrakeHard' },
      { keys: ['A', 'D'], desc: 'kSteer' },
      { keys: ['F'], desc: 'kLeanBack', hi: true },
      { keys: ['E'], desc: 'kLeanForward', hi: true },
    ],
  },
  {
    title: 'cModes',
    rows: [
      { keys: ['Shift'], desc: 'kModeUp', hi: true },
      { keys: ['Strg'], desc: 'kModeDown', hi: true },
      { keys: ['X'], desc: 'kDual', hi: true },
    ],
  },
  {
    title: 'cCamera',
    rows: [
      { keys: ['C'], desc: 'kCamToggle' },
      { keys: ['Rechte Maus'], desc: 'kLook' },
      { keys: ['V'], desc: 'kFreeCam', hi: true },
    ],
  },
  {
    title: 'cFreeCam',
    rows: [
      { keys: ['W', 'A', 'S', 'D'], desc: 'kFly' },
      { keys: ['Leer', 'Strg'], desc: 'kFlyUp' },
      { keys: ['Shift'], desc: 'kFlyFast' },
      { keys: ['Mausrad'], desc: 'kFlySpeed' },
      { keys: ['Maus'], desc: 'kLook' },
    ],
  },
  {
    title: 'cMisc',
    rows: [
      { keys: ['L'], desc: 'kLight' },
      { keys: ['H'], desc: 'kHorn' },
      { keys: ['R'], desc: 'kReset' },
      { keys: ['F1'], desc: 'kHelp' },
      { keys: ['P'], desc: 'kPhoto' },
      { keys: ['Esc'], desc: 'kPause' },
    ],
  },
];

export const GAMEPAD_ROWS = [
  { keys: ['RT'], desc: 'kThrottle' },
  { keys: ['LT'], desc: 'kBrake' },
  { keys: ['Stick L'], desc: 'kSteer' },
  { keys: ['R1'], desc: 'kModeUp' },
  { keys: ['L1'], desc: 'kModeDown' },
  { keys: ['✕'], desc: 'kDual' },
  { keys: ['▢'], desc: 'kLeanBack' },
  { keys: ['○'], desc: 'kLeanForward' },
  { keys: ['△'], desc: 'kCamToggle' },
  { keys: ['△ (frei)'], desc: 'kFreeCam' },
  { keys: ['Stick R'], desc: 'kLook' },
  { keys: ['Select'], desc: 'kReset' },
  { keys: ['Start'], desc: 'kPause' },
];

/** Baut die HTML-Darstellung einer Gruppe. */
export function renderGroups(t, groups = CONTROL_GROUPS, compact = false) {
  const cap = (k) => `<span class="keycap${compact ? ' sm' : ''}">${k}</span>`;
  return groups
    .map(
      (g) => `
      <div class="${compact ? 'kh-group' : 'set-group'}">
        <h3>${t(g.title)}</h3>
        <div class="${compact ? 'kh-rows' : 'key-grid'}">
          ${g.rows
            .map(
              (r) =>
                `<div class="key-row${r.hi ? ' hi' : ''}">${r.keys.map(cap).join('')}<div class="key-desc">${t(r.desc)}</div></div>`
            )
            .join('')}
        </div>
      </div>`
    )
    .join('');
}
