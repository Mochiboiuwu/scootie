import { i18n } from '../i18n/index.js';
import { settings, saveSettings } from '../core/Settings.js';
import { SCOOTERS, statBars, maxSpeedKmh, SCOOTER_CATEGORIES, categoryOf } from '../entities/scooterDefs.js';
import { CONTROL_GROUPS, GAMEPAD_ROWS, renderGroups } from '../core/controlsList.js';
import { techSheet, derivedSheet } from '../entities/techModel.js';

/**
 * Alle 2D-Oberflaechen: Hauptmenue, Garage, Einstellungen, Steuerung, Pause.
 * Kommuniziert nur ueber Callbacks mit dem Spiel.
 */
export class Menu {
  constructor(hooks) {
    this.hooks = hooks;
    this.panels = {
      loading: document.getElementById('loading'),
      menu: document.getElementById('menu'),
      garage: document.getElementById('garage'),
      settings: document.getElementById('settings'),
      controls: document.getElementById('controls'),
      pause: document.getElementById('pause'),
    };
    this.customScooters = [];
    this.selectedId = settings.scooter;
    this.selectedPaint = settings.paint | 0;
    this.lastPanel = 'menu';

    this.bindGlobal();
    this.buildSettings();
    this.buildControls();
    this.buildImport();
    i18n.onChange(() => {
      this.buildSettings();
      this.buildControls();
      this.renderGarage();
    });
  }

  /* ------------------------------------------------ Basis */
  bindGlobal() {
    document.querySelectorAll('[data-action]').forEach((el) => {
      el.addEventListener('click', () => {
        const a = el.dataset.action;
        this.hooks.onClick?.(a);
        if (a === 'play') this.hooks.play?.();
        else if (a === 'garage') this.open('garage');
        else if (a === 'settings') this.open('settings');
        else if (a === 'controls') this.open('controls');
        else if (a === 'back') this.back();
        else if (a === 'resume') this.hooks.resume?.();
        else if (a === 'menu') this.hooks.toMenu?.();
      });
    });

    document.querySelectorAll('.lang').forEach((btn) => {
      btn.addEventListener('click', () => {
        const l = btn.dataset.lang;
        document.querySelectorAll('.lang').forEach((b) => b.classList.toggle('active', b === btn));
        settings.lang = l;
        saveSettings();
        i18n.set(l);
      });
    });
    document.querySelectorAll('.lang').forEach((b) => b.classList.toggle('active', b.dataset.lang === settings.lang));
  }

  show(name) {
    Object.entries(this.panels).forEach(([k, el]) => el.classList.toggle('hidden', k !== name));
    if (name === 'garage') this.renderGarage();
    this.current = name;
  }

  hideAll() {
    Object.values(this.panels).forEach((el) => el.classList.add('hidden'));
    this.current = null;
  }

  open(name) {
    if (this.current === 'menu' || this.current === 'pause') this.lastPanel = this.current;
    this.show(name);
    this.hooks.onPanel?.(name);
  }

  back() {
    this.show(this.lastPanel || 'menu');
    this.hooks.onPanel?.(this.lastPanel || 'menu');
  }

  /* ------------------------------------------------ Garage */
  get allScooters() {
    return [...SCOOTERS, ...this.customScooters];
  }

  addCustom(entry) {
    this.customScooters.push(entry);
    this.renderGarage();
  }

  renderGarage() {
    const list = document.getElementById('scooter-list');
    if (!list) return;
    list.innerHTML = '';

    // Nach Kategorie gruppieren — leere Kategorien werden weggelassen
    for (const cat of SCOOTER_CATEGORIES) {
      let inCat = this.allScooters.filter((d) => categoryOf(d) === cat.id);
      /* Die eingebauten Arcade-Scooter sind aus der Garage genommen — mit
         dem G2 gibt es jetzt einen echten Semi-Realistischen. Sie bleiben
         im Code (SCOOTERS-Array, Physik, alles), sind nur nicht mehr
         anwaehlbar. Eigene .glb-Importe laufen technisch ebenfalls unter
         "arcade" und sollen weiter erscheinen — deshalb nur die
         eingebauten (nicht-custom) Arcade-Eintraege rausfiltern. */
      if (cat.id === 'arcade') inCat = inCat.filter((d) => d.custom);
      if (!inCat.length) continue;

      const head = document.createElement('div');
      head.className = 'cat-head';
      head.innerHTML = `<span>${i18n.t('cat_' + cat.id)}</span><em>${inCat.length}</em>`;
      head.title = i18n.t('cat_' + cat.id + '_info');
      list.appendChild(head);

      for (const def of inCat) list.appendChild(this.scooterItem(def));
    }
    this.renderDetail();
  }

  scooterItem(def) {
    const item = document.createElement('div');
    item.className = 'sc-item' + (def.id === this.selectedId ? ' sel' : '');
    const paint = def.paints?.[0] || def.style?.accent || '#b6ff3c';
    item.innerHTML = `
      <div class="sc-swatch" style="background:${paint}"></div>
      <div class="sc-item-txt">
        <div class="sc-item-name">${def.name}</div>
        <div class="sc-item-sub">${Math.round(maxSpeedKmh(def))} km/h${def.dual ? ' · 2×' : ''}</div>
      </div>
      ${def.wip ? `<div class="sc-badge wip">WIP</div>` : def.custom ? `<div class="sc-badge">${i18n.t('custom')}</div>` : ''}`;
    item.addEventListener('click', () => {
      this.selectedId = def.id;
      this.selectedPaint = 0;
      // Scooter in Arbeit nicht als "zuletzt gefahren" merken -- sie sind nicht fahrbar
      if (!def.wip) {
        settings.scooter = def.id;
        settings.paint = 0;
        saveSettings();
      }
      this.renderGarage();
      this.hooks.selectScooter?.(def.id, this.paintColor(def));
    });
    return item;
  }

  paintColor(def) {
    if (!def.paints || !def.paints.length) return null;
    return def.paints[Math.min(this.selectedPaint, def.paints.length - 1)];
  }

  renderDetail() {
    const def = this.allScooters.find((s) => s.id === this.selectedId) || SCOOTERS[0];
    document.getElementById('sc-name').textContent = def.name;
    document.getElementById('sc-tag').textContent = def.tag?.[i18n.lang] || def.tag?.de || '';
    const wipEl = document.getElementById('sc-wip');
    if (wipEl) {
      wipEl.textContent = def.wip ? i18n.t('wipLabel') : '';
      wipEl.classList.toggle('hidden', !def.wip);
    }

    /* Aufgebockt: nicht fahrbar, aber startbar. Was beim Start passiert,
       haengt davon ab, was das Modell schon hat. */
    const stand = document.getElementById('sc-stand');
    if (stand) {
      stand.classList.toggle('hidden', !def.wip);
      if (def.wip) {
        const st = this.hooks.garageState?.() || { started: false, wheels: 0 };
        const btn = document.getElementById('sc-start-btn');
        btn.textContent = i18n.t(st.started ? 'garageStop' : 'garageStart');
        btn.classList.toggle('on', st.started);
        btn.onclick = () => this.hooks.garageStart?.();
        document.getElementById('sc-start-note').textContent = i18n.t(
          !st.started ? 'garageStandNote' : st.wheels ? 'garageStartedWheel' : 'garageStartedNoWheel'
        );
      }
    }
    const cat = categoryOf(def);
    const chip = document.getElementById('sc-cat');
    if (chip) {
      chip.textContent = i18n.t('cat_' + cat);
      chip.className = 'cat-chip c-' + cat;
      chip.title = i18n.t('cat_' + cat + '_info');
    }

    const stats = document.getElementById('sc-stats');
    stats.innerHTML = '';
    for (const b of statBars(def)) {
      const row = document.createElement('div');
      row.className = 'stat-row';
      row.innerHTML = `
        <div class="stat-name">${i18n.t(b.key)}</div>
        <div class="stat-track"><div class="stat-fill" style="width:0%"></div></div>
        <div class="stat-val">${b.label}</div>`;
      stats.appendChild(row);
      requestAnimationFrame(() => {
        row.querySelector('.stat-fill').style.width = Math.max(4, Math.min(100, b.v * 100)) + '%';
      });
    }

    // Abnehmbare Teile
    const partsBox = document.getElementById('sc-parts');
    if (partsBox) {
      const list = this.hooks.removableParts?.(def.id) || [];
      if (list.length) {
        partsBox.innerHTML =
          `<h4>${i18n.t('partsTitle')}</h4>` +
          list
            .map((pt) => {
              const noteKey = 'part_' + pt.id + '_note';
              const note = i18n.t(noteKey);
              const hasNote = note !== noteKey;
              return `<div class="part-row" data-part="${pt.id}">
                   <span>${i18n.t('part_' + pt.id)}${hasNote ? `<small class="part-wip">${note}</small>` : ''}</span>
                   <div class="toggle${pt.on ? ' on' : ''}"></div>
                 </div>`;
            })
            .join('') +
          `<p class="tech-note">${i18n.t('partsHint')}</p>` +
          `<p class="tech-note" id="sc-scrape"></p>`;
        partsBox.querySelectorAll('.part-row').forEach((row) => {
          row.querySelector('.toggle').addEventListener('click', () => {
            const on = !row.querySelector('.toggle').classList.contains('on');
            row.querySelector('.toggle').classList.toggle('on', on);
            this.hooks.togglePart?.(def.id, row.dataset.part, on);
            this.updateScrapeNote();
          });
        });
        partsBox.classList.remove('hidden');
        this.updateScrapeNote();
      } else {
        partsBox.classList.add('hidden');
      }
    }

    // Rekuperation (E-ABS): nur bei Scootern mit Datenblatt UND Regen-Angabe
    const regenBox = document.getElementById('sc-regen');
    if (regenBox) {
      if (def.tech?.regenAmps != null) {
        const labelFor = (v) => [i18n.t('regenOff'), i18n.t('regenLow'), i18n.t('regenMid'), i18n.t('regenHigh')][v];
        regenBox.innerHTML = `
          <h4>${i18n.t('sRegen')}</h4>
          <div class="regen-row">
            <input type="range" min="0" max="3" step="1" value="${settings.regen}" id="sc-regen-range" />
            <span id="sc-regen-val">${labelFor(settings.regen)}</span>
          </div>
          <p class="tech-note">${i18n.t('sRegenHint')}</p>`;
        const rangeEl = regenBox.querySelector('#sc-regen-range');
        rangeEl.addEventListener('input', () => {
          settings.regen = parseInt(rangeEl.value, 10);
          regenBox.querySelector('#sc-regen-val').textContent = labelFor(settings.regen);
          saveSettings();
        });
        regenBox.classList.remove('hidden');
      } else {
        regenBox.classList.add('hidden');
      }
    }

    // Datenblatt nur bei Scootern, die eins haben
    const sheet = document.getElementById('sc-tech');
    if (sheet) {
      if (def.tech) {
        const t = (k) => i18n.t(k);
        const rows = techSheet(def.tech, def.derived, t);
        const row = ([k, v]) => `<div class="tech-row"><span>${k}</span><b>${v}</b></div>`;
        sheet.innerHTML =
          `<h4>${t('techTitle')}</h4>` +
          rows.map(row).join('') +
          `<h4 class="derived">${t('techDerived')}</h4>` +
          derivedSheet(def.derived, t).map(row).join('') +
          `<p class="tech-note">${t('techChain')}</p>` +
          `<p class="tech-note">${t('techDisplayNote')}</p>`;
        sheet.classList.remove('hidden');
      } else {
        sheet.classList.add('hidden');
      }
    }

    const paint = document.getElementById('sc-paint');
    paint.innerHTML = '';
    if (def.paints) {
      def.paints.forEach((c, i) => {
        const d = document.createElement('div');
        d.className = 'paint-dot' + (i === this.selectedPaint ? ' sel' : '');
        d.style.background = c;
        d.addEventListener('click', () => {
          this.selectedPaint = i;
          settings.paint = i;
          saveSettings();
          this.renderDetail();
          this.hooks.selectScooter?.(def.id, c);
        });
        paint.appendChild(d);
      });
    }
  }

  /** Zeigt an, ab welchem Winkel hinten etwas aufsetzt. */
  updateScrapeNote() {
    const el = document.getElementById('sc-scrape');
    if (!el) return;
    const deg = this.hooks.scrapeAngle?.();
    el.textContent =
      deg == null || !isFinite(deg)
        ? i18n.t('scrapeFree')
        : `${i18n.t('scrapeAt')} ${Math.round(deg)}°`;
  }

  /* ------------------------------------------------ .glb-Import per Drag&Drop */
  buildImport() {
    const drop = document.getElementById('iz-drop');
    if (!drop) return;
    const zone = document.getElementById('garage');
    const over = (e) => {
      e.preventDefault();
      drop.classList.add('over');
    };
    const out = () => drop.classList.remove('over');
    zone.addEventListener('dragover', over);
    zone.addEventListener('dragleave', out);
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      out();
      const f = e.dataTransfer?.files?.[0];
      if (f) this.hooks.importFile?.(f);
    });
    drop.addEventListener('click', () => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.glb,.gltf';
      inp.onchange = () => inp.files[0] && this.hooks.importFile?.(inp.files[0]);
      inp.click();
    });
  }

  /* ------------------------------------------------ Einstellungen */
  buildSettings() {
    const body = document.getElementById('settings-body');
    if (!body) return;
    body.innerHTML = '';

    const group = (titleKey, rows) => {
      const g = document.createElement('div');
      g.className = 'set-group';
      g.innerHTML = `<h3>${i18n.t(titleKey)}</h3>`;
      rows.forEach((r) => g.appendChild(r));
      body.appendChild(g);
    };

    const row = (labelKey, hintKey, control, wip, warn) => {
      const d = document.createElement('div');
      d.className = 'set-row';
      const lab = document.createElement('div');
      lab.className = 'set-label';
      lab.innerHTML =
        i18n.t(labelKey) +
        (wip ? `<small class="part-wip">${i18n.t('wipLabel')}</small>` : '') +
        (warn ? `<small class="part-warn">${i18n.t('warnLabel')}</small>` : '') +
        (hintKey ? `<small>${i18n.t(hintKey)}</small>` : '');
      d.appendChild(lab);
      control(d);
      return d;
    };

    const range = (key, min, max, step, fmt) =>
      row(key.labelKey, key.hint, (d) => {
        const inp = document.createElement('input');
        inp.type = 'range';
        inp.min = min;
        inp.max = max;
        inp.step = step;
        inp.value = settings[key.id];
        const out = document.createElement('div');
        out.className = 'set-out';
        out.textContent = fmt(settings[key.id]);
        inp.addEventListener('input', () => {
          const v = parseFloat(inp.value);
          settings[key.id] = v;
          out.textContent = fmt(v);
          saveSettings();
          this.hooks.settingChanged?.(key.id, v);
        });
        d.appendChild(inp);
        d.appendChild(out);
      });

    const toggle = (id, labelKey, hintKey, wip, warn) =>
      row(
        labelKey,
        hintKey,
        (d) => {
          const t = document.createElement('div');
          t.className = 'toggle' + (settings[id] ? ' on' : '');
          t.addEventListener('click', () => {
            settings[id] = !settings[id];
            t.classList.toggle('on', settings[id]);
            saveSettings();
            this.hooks.settingChanged?.(id, settings[id]);
            // Der Hauptschalter blendet seine Unterpunkte ein und aus
            if (id === 'devMode') this.buildSettings();
          });
          d.appendChild(t);
        },
        wip,
        warn
      );

    const select = (id, labelKey, options, hintKey) =>
      row(labelKey, hintKey, (d) => {
        const s = document.createElement('select');
        options.forEach(([v, lk]) => {
          const o = document.createElement('option');
          o.value = v;
          o.textContent = i18n.t(lk) === lk ? lk : i18n.t(lk);
          if (settings[id] === v) o.selected = true;
          s.appendChild(o);
        });
        s.addEventListener('change', () => {
          settings[id] = s.value;
          saveSettings();
          this.hooks.settingChanged?.(id, s.value);
        });
        d.appendChild(s);
        const sp = document.createElement('div');
        sp.className = 'set-out';
        d.appendChild(sp);
      });

    group('sGraphics', [
      select('quality', 'sQuality', [['low', 'low'], ['medium', 'medium'], ['high', 'high'], ['ultra', 'ultra']], 'sQualityHint'),
      toggle('shadows', 'sShadows'),
      toggle('ao', 'sAO', 'sAOHint'),
      toggle('bloom', 'sBloom'),
      toggle('shake', 'sMotionBlur'),
      range({ id: 'fov', labelKey: 'sFov' }, 55, 95, 1, (v) => Math.round(v) + '°'),
    ]);

    group('sAudio', [
      range({ id: 'volMaster', labelKey: 'sMaster' }, 0, 1, 0.01, (v) => Math.round(v * 100) + '%'),
      range({ id: 'volEngine', labelKey: 'sEngine' }, 0, 1, 0.01, (v) => Math.round(v * 100) + '%'),
      range({ id: 'volAmbient', labelKey: 'sAmbient' }, 0, 1, 0.01, (v) => Math.round(v * 100) + '%'),
    ]);

    group('sGameplay', [
      select('units', 'sUnits', [['kmh', 'km/h'], ['mph', 'mph']]),
      toggle('assist', 'sAssist', 'sAssistHint'),
      // Rekuperation (E-ABS) zog in die Garage um — sie gehoert zum
      // einzelnen Scooter, nicht zu den globalen Spieleinstellungen, und
      // wirkt sowieso nur bei Scootern mit Datenblatt (tech.regenAmps).
      toggle('showRider', 'sRider', 'sRiderHint', true, true),
      toggle('invertY', 'sInvert'),
    ]);

    group('sWorld', [
      range({ id: 'timeOfDay', labelKey: 'sTimeOfDay' }, 0, 23.9, 0.1, (v) => {
        const h = Math.floor(v);
        const m = Math.floor((v - h) * 60);
        return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
      }),
      range({ id: 'timeSpeed', labelKey: 'sTimeSpeed' }, 0, 8, 0.1, (v) => v.toFixed(1) + '×'),
      select('rain', 'sRain', [['auto', 'auto'], ['off', 'off'], ['on', 'on']]),
      toggle('streetLights', 'sTraffic'),
    ]);

    /* Entwickler-Optionen. Der Hauptschalter baut die Liste neu auf, damit
       die Unterpunkte nur auftauchen, wenn sie auch etwas bewirken. */
    const devRows = [toggle('devMode', 'sDevMode', 'sDevModeHint')];
    if (settings.devMode) {
      devRows.push(
        toggle('devElectric', 'sDevElectric', 'sDevElectricHint'),
        toggle('devDrive', 'sDevDrive', 'sDevDriveHint'),
        toggle('devPhysics', 'sDevPhysics', 'sDevPhysicsHint'),
        toggle('devPerf', 'sDevPerf', 'sDevPerfHint'),
        toggle('devWorld', 'sDevWorld', 'sDevWorldHint')
      );
    }
    group('sDev', devRows);
  }

  /* ------------------------------------------------ Steuerung */
  buildControls() {
    const body = document.getElementById('controls-body');
    if (!body) return;
    const t = (k) => i18n.t(k);
    body.innerHTML =
      renderGroups(t, CONTROL_GROUPS) +
      renderGroups(t, [{ title: 'Gamepad', rows: GAMEPAD_ROWS }]) +
      `<div class="set-group"><div class="key-desc">${t('kGamepad')}</div></div>`;
  }

  setLoading(p, key) {
    const bar = document.getElementById('load-bar');
    const txt = document.getElementById('load-text');
    if (bar) bar.style.width = Math.round(p * 100) + '%';
    if (txt && key) txt.textContent = i18n.t(key);
  }
}
