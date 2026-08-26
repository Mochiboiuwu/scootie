import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

const SCOOTER_DIR = 'public/scooters';
const MANIFEST_URL = '/scooters-manifest.json';

/**
 * Scannt public/scooters/ nach .glb/.gltf Dateien und liefert sie als Manifest aus.
 * -> Datei in den Ordner legen, F5 druecken, Scooter ist in der Garage.
 */
function scooterFolderScanner() {
  const scan = (root) => {
    const dir = path.resolve(root, SCOOTER_DIR);
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => /\.(glb|gltf)$/i.test(f))
      .map((f) => {
        const stat = fs.statSync(path.join(dir, f));
        return {
          file: f,
          url: `scooters/${f}`,
          name: f.replace(/\.(glb|gltf)$/i, '').replace(/[_-]+/g, ' '),
          size: stat.size,
        };
      });
  };

  let root = process.cwd();

  return {
    name: 'scootie-scooter-folder-scanner',
    configResolved(config) {
      root = config.root;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        // Entwicklerhilfe: Screenshot aus dem Spiel auf die Platte schreiben
        if (req.method === 'POST' && req.url && req.url.startsWith('/__shot')) {
          let body = '';
          req.on('data', (c) => (body += c));
          req.on('end', () => {
            try {
              const name = (new URL(req.url, 'http://x').searchParams.get('name') || 'shot').replace(/[^a-z0-9_-]/gi, '');
              const data = body.replace(/^data:image\/\w+;base64,/, '');
              const dir = path.resolve(root, '.shots');
              if (!fs.existsSync(dir)) fs.mkdirSync(dir);
              fs.writeFileSync(path.join(dir, name + '.png'), Buffer.from(data, 'base64'));
              res.end('ok');
            } catch (e) {
              res.statusCode = 500;
              res.end(String(e));
            }
          });
          return;
        }
        if (!req.url || !req.url.startsWith(MANIFEST_URL)) return next();
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(scan(root)));
      });
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'scooters-manifest.json',
        source: JSON.stringify(scan(root)),
      });
    },
  };
}

export default defineConfig({
  // Relative statt absoluter Pfade — sonst brechen die Assets, sobald das
  // Spiel nicht am Domain-Root liegt (z.B. itch.io haengt es in einen
  // Unterordner).
  base: './',
  plugins: [scooterFolderScanner()],
  server: { open: true, port: 5173 },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
