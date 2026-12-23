// Copies the web app into www/ for Capacitor, adding the native plugin bundles.
// The repo root stays the GitHub Pages site; www/ is generated (gitignored).
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const FILES = ['index.html', 'app.js', 'styles.css', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
const VENDOR = [
  'node_modules/@capacitor/core/dist/capacitor.js',
  'node_modules/@capacitor/local-notifications/dist/plugin.js',
  'node_modules/@capacitor/haptics/dist/plugin.js',
  'node_modules/@capacitor-community/keep-awake/dist/plugin.js',
];

rmSync('www', { recursive: true, force: true });
mkdirSync('www/vendor', { recursive: true });
for (const f of FILES) cpSync(f, `www/${f}`);
const tags = VENDOR.map((src, i) => {
  const name = i === 0 ? 'capacitor.js' : src.split('/').slice(-3, -2)[0] + '.js';
  cpSync(src, `www/vendor/${name}`);
  return `<script src="vendor/${name}"></script>`;
}).join('\n  ');
const html = readFileSync('www/index.html', 'utf8');
if (!html.includes('<script src="app.js">')) throw new Error('index.html: app.js script tag not found');
writeFileSync('www/index.html', html.replace('<script src="app.js">', `${tags}\n  <script src="app.js">`));
console.log('www/ built:', FILES.length, 'files +', VENDOR.length, 'vendor scripts');
