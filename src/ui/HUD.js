import { i18n } from '../i18n/index.js';
import { CONTROL_GROUPS, renderGroups } from '../core/controlsList.js';

const ARC = 386; // Bogenlaenge des Tachos (siehe style.css)

export class HUD {
  constructor() {
    this.el = document.getElementById('hud');
    this.dial = document.getElementById('dial-fill');
    this.num = document.getElementById('speed-num');
    this.unit = document.getElementById('speed-unit');
    this.thr = document.getElementById('thr-fill');
    this.thrPct = document.getElementById('thr-pct');
    this.batt = document.getElementById('batt-fill');
    this.bal = document.getElementById('bal-fill');
    this.balBox = document.getElementById('wheelie-meter');
    this.ladder = document.getElementById('mode-ladder');
    this.dualTag = document.getElementById('dual-tag');
    this.keyhint = document.getElementById('keyhint');
    this.khBody = document.getElementById('kh-body');
    this.nudge = document.getElementById('help-nudge');
    this.clock = document.getElementById('clock');
    this.wx = document.getElementById('wx');
    this.popupEl = document.getElementById('popup');
    this.air = document.getElementById('air-timer');
    this.tag = document.getElementById('hud-scooter');
    this.flash = document.getElementById('crash-flash');
    this.toast = document.getElementById('toast');
    this.devPanel = document.getElementById('devpanel');
    this._devSig = '';
    this.freeBar = document.getElementById('freecam-bar');
    this.freeSpeed = document.getElementById('freecam-speed');
    this._popTimer = 0;
    this._shown = 0;
    this._modeIds = [];
    this._curMode = null;
    this._helpOn = false;
    this._nudgeTimer = null;
    this.buildHelp();
    i18n.onChange(() => {
      this.buildHelp();
      this._curMode = null; // erzwingt Neuaufbau der Leiter
      this.setModeLadder(this._modeIds);
    });
  }

  /* ---------------- Steuerung im Spiel ---------------- */
  buildHelp() {
    if (!this.khBody) return;
    this.khBody.innerHTML = renderGroups((k) => i18n.t(k), CONTROL_GROUPS, true);
  }

  toggleHelp() {
    this._helpOn = !this._helpOn;
    this.keyhint.classList.toggle('on', this._helpOn);
    this.nudge.classList.remove('on');
    clearTimeout(this._nudgeTimer);
  }

  hideHelp() {
    this._helpOn = false;
    this.keyhint.classList.remove('on');
    this.nudge.classList.remove('on');
    clearTimeout(this._nudgeTimer);
  }

  /** Zeigt die Steuerung kurz von selbst — beim ersten Losfahren. */
  showHelpFor(seconds) {
    this._helpOn = true;
    this.keyhint.classList.add('on');
    clearTimeout(this._nudgeTimer);
    this._nudgeTimer = setTimeout(() => {
      this._helpOn = false;
      this.keyhint.classList.remove('on');
      this.nudge.classList.add('on');
      this._nudgeTimer = setTimeout(() => this.nudge.classList.remove('on'), 9000);
    }, seconds * 1000);
  }

  /* ---------------- Fahrstufen ---------------- */
  setModeLadder(ids) {
    this._modeIds = ids || [];
    if (!this.ladder) return;
    this.ladder.innerHTML = this._modeIds
      .map((id) => `<div class="mode-step m-${id}" data-mode="${id}">${i18n.t('mode_' + id)}</div>`)
      .join('');
    this._curMode = null;
  }

  show(v) {
    this.el.classList.toggle('hidden', !v);
  }

  /**
   * Entwickler-Anzeige. `blocks` ist eine Liste aus
   * { title, rows: [[label, wert, warn?]] }. Wird nur neu in den DOM
   * geschrieben, wenn sich wirklich etwas geaendert hat.
   */
  setDev(blocks) {
    if (!this.devPanel) return;
    if (!blocks || !blocks.length) {
      if (this._devSig !== '') {
        this.devPanel.classList.remove('on');
        this.devPanel.innerHTML = '';
        this._devSig = '';
      }
      return;
    }
    let html = '';
    let sig = '';
    for (const b of blocks) {
      html += '<div class="dp-head">' + b.title + '</div>';
      for (const [k, v, warn] of b.rows) {
        html += '<div class="dp-row' + (warn ? ' warn' : '') + '"><span>' + k + '</span><em>' + v + '</em></div>';
        sig += k + v + (warn ? '!' : '');
      }
    }
    if (sig === this._devSig) return;
    this._devSig = sig;
    this.devPanel.innerHTML = html;
    this.devPanel.classList.add('on');
  }

  /** Flugmodus: Fahranzeigen ausblenden, Hinweisleiste einblenden. */
  setFreeCam(on) {
    this.el.classList.toggle('freecam', !!on);
  }
  setFlySpeed(v) {
    if (this.freeSpeed) this.freeSpeed.textContent = v.toFixed(1) + ' m/s';
  }

  setScooter(name) {
    this.tag.textContent = name;
  }

  popup(key, raw = false) {
    const txt = raw ? key : i18n.t(key);
    this.popupEl.textContent = txt;
    this.popupEl.classList.remove('show');
    void this.popupEl.offsetWidth; // Neustart der Animation erzwingen
    this.popupEl.classList.add('show');
  }

  toastMsg(key, raw = false) {
    const d = document.createElement('div');
    d.className = 'toast-item';
    d.textContent = raw ? key : i18n.t(key);
    this.toast.appendChild(d);
    setTimeout(() => d.remove(), 3800);
  }

  crashFlash() {
    this.flash.classList.add('on');
    setTimeout(() => this.flash.classList.remove('on'), 130);
  }

  /**
   * @param s {kmh, maxKmh, battery, wheelie, balance, boost, hours, rain, air, units}
   */
  update(s) {
    const unitFactor = s.units === 'mph' ? 0.621371 : 1;
    const val = s.kmh * unitFactor;
    const max = s.maxKmh * unitFactor;
    const shown = Math.round(val);
    if (shown !== this._shown) {
      this._shown = shown;
      this.num.textContent = shown;
    }
    this.unit.textContent = s.units === 'mph' ? 'mph' : 'km/h';

    const frac = Math.max(0, Math.min(1.02, val / Math.max(1, max)));
    this.dial.style.strokeDasharray = `${frac * ARC} 515`;
    this.dial.style.stroke = frac > 0.97 ? '#ff5a3c' : frac > 0.8 ? '#ffd21f' : 'var(--acc)';

    const thr = Math.max(0, Math.min(1, s.throttle ?? 0));
    this.thr.style.width = (thr * 100).toFixed(0) + '%';
    this.thrPct.textContent = Math.round(thr * 100) + '%';

    this.batt.style.width = Math.max(0, s.battery * 100).toFixed(1) + '%';
    this.batt.style.background = s.battery < 0.15 ? '#ff5a3c' : '';

    const wheeling = s.wheelie > 0.06;
    this.balBox.classList.toggle('on', wheeling);
    if (wheeling) {
      const b = Math.max(0, Math.min(1, 1 - s.balance));
      this.bal.style.width = (b * 100).toFixed(0) + '%';
      /* Farbe zeigt das Risiko, nicht den Winkel: Sie schlaegt aus, wenn
         der Scooter schneller hochkommt als der Fahrer abfangen kann. */
      const risk = s.risk ?? 0;
      this.bal.style.background = s.scraping
        ? '#ff2f6d'
        : risk > 0.92
        ? '#ff5a3c'
        : risk > 0.7
        ? '#ffd21f'
        : 'var(--acc)';
    }

    if (s.mode !== this._curMode) {
      this._curMode = s.mode;
      this.ladder.querySelectorAll('.mode-step').forEach((el) => {
        el.classList.toggle('on', el.dataset.mode === s.mode);
      });
    }
    this.dualTag.classList.toggle('on', !!s.dual);
    // Vorderrad in der Luft -> der zweite Motor greift nicht, das zeigen wir
    this.dualTag.classList.toggle('idle', !!s.dual && !s.dualActive);
    this.dualTag.textContent = i18n.t(s.dual && !s.dualActive ? 'dualIdle' : 'dualTag');
    this.dualTag.style.display = s.hasDual ? '' : 'none';

    const hh = Math.floor(s.hours);
    const mm = Math.floor((s.hours - hh) * 60);
    this.clock.textContent = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');

    const night = s.hours < 6.2 || s.hours > 19.8;
    this.wx.textContent = s.rain > 0.35 ? '🌧' : s.rain > 0.08 ? '🌦' : night ? '🌙' : '☀';

    if (s.air > 0.32) {
      this.air.classList.add('on');
      this.air.textContent = s.air.toFixed(2) + ' s';
    } else {
      this.air.classList.remove('on');
    }
  }
}
