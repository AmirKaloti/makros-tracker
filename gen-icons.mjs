// Erzeugt die PWA-Icons aus icon-source.svg.
// Nutzt das sharp-Paket aus dem habit-tracker-Projekt (kein eigenes node_modules nötig):
//   node gen-icons.mjs
import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';

const require = createRequire('file:///C:/Users/Student%20007/Desktop/Claude/habit-tracker/package.json');
const sharp = require('sharp');

const svg = readFileSync(fileURLToPath(new URL('./icon-source.svg', import.meta.url)));

for (const [size, name] of [[192, 'icon-192.png'], [512, 'icon-512.png'], [180, 'apple-touch-icon.png']]) {
  await sharp(svg).resize(size, size).png().toFile(fileURLToPath(new URL('./' + name, import.meta.url)));
  console.log('OK', name);
}
