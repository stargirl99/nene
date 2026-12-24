import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

const FACES = [
  {
    family: 'Instrument Serif',
    weight: 400,
    style: 'normal',
    file: '@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2',
  },
  {
    family: 'Instrument Serif',
    weight: 400,
    style: 'italic',
    file: '@fontsource/instrument-serif/files/instrument-serif-latin-400-italic.woff2',
  },
  {
    family: 'IBM Plex Sans',
    weight: 400,
    style: 'normal',
    file: '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2',
  },
  {
    family: 'IBM Plex Sans',
    weight: 500,
    style: 'normal',
    file: '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff2',
  },
  {
    family: 'IBM Plex Sans',
    weight: 600,
    style: 'normal',
    file: '@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff2',
  },
  {
    family: 'IBM Plex Mono',
    weight: 400,
    style: 'normal',
    file: '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2',
  },
  {
    family: 'IBM Plex Mono',
    weight: 500,
    style: 'normal',
    file: '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2',
  },
  {
    family: 'Departure Mono',
    weight: 400,
    style: 'normal',
    file: '@fontsource/departure-mono/files/departure-mono-latin-400-normal.woff2',
  },
];

let cached = null;

export function fontFaceCss() {
  if (cached !== null) return cached;
  const blocks = [];
  for (const face of FACES) {
    const absPath = path.join(root, 'node_modules', face.file);
    const b64 = fs.readFileSync(absPath).toString('base64');
    blocks.push(
      `@font-face{font-family:'${face.family}';font-style:${face.style};font-weight:${face.weight};font-display:block;src:url(data:font/woff2;base64,${b64}) format('woff2');}`
    );
  }
  cached = blocks.join('\n');
  return cached;
}

