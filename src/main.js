import './style.css';
import { Game } from './core/Game.js';
import { i18n } from './i18n/index.js';
import { settings } from './core/Settings.js';

i18n.set(settings.lang);
i18n.apply();

const canvas = document.getElementById('scene');
const game = new Game(canvas);
window.__scootie = game; // fuers Debuggen in der Konsole

game.boot().catch((err) => {
  console.error(err);
  const t = document.getElementById('load-text');
  if (t) t.textContent = 'Fehler beim Start — siehe Konsole (F12)';
});
