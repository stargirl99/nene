import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

// Surface files are added here as each redesign task lands.
export const LINTED = [
  'ui-shared/tokens.css',
  'ui/styles.css',
  'ui/index.html',
  'overlay/overlay.css',
  'overlay/overlay.html',
  'overlay/dock.css',
  'overlay/dock.html',
  'overlay/agent.css',
  'overlay/agent.html',
];

const ALL_CAPS_ALLOWLIST = new Set(['OBS', 'HTML', 'UTF']);

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function readRel(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

const cssFiles = () => LINTED.filter((f) => f.endsWith('.css'));
const htmlFiles = () => LINTED.filter((f) => f.endsWith('.html'));

test('no generic font stacks', () => {
  for (const rel of cssFiles()) {
    if (rel === 'ui-shared/tokens.css') continue;
    const css = stripCssComments(readRel(rel));
    for (const m of css.matchAll(/font-family\s*:\s*([^;{}]+);/gi)) {
      const val = m[1].trim();
      assert.match(
        val,
        /^var\(--font-[a-z0-9-]+\)$/i,
        `${rel}: font-family must use var(--font-*), found "${val}"`
      );
    }
  }
});

test('no raw colors', () => {
  for (const rel of cssFiles()) {
    if (rel === 'ui-shared/tokens.css') continue;
    const css = stripCssComments(readRel(rel));
    assert.equal(
      /#[0-9a-fA-F]{3,8}\b/.test(css),
      false,
      `${rel}: raw hex color found outside tokens.css`
    );
    assert.equal(
      /\b(?:rgba?|hsla?)\s*\(/i.test(css),
      false,
      `${rel}: raw rgb()/hsl() color found outside tokens.css`
    );
  }
});

test('no uppercase labels', () => {
  for (const rel of cssFiles()) {
    const css = stripCssComments(readRel(rel));
    assert.equal(
      /text-transform\s*:\s*uppercase\b/i.test(css),
      false,
      `${rel}: text-transform: uppercase is banned`
    );
    for (const m of css.matchAll(/letter-spacing\s*:\s*([+-]?\d*\.?\d+)em\b/gi)) {
      const val = Number(m[1]);
      assert.ok(
        val <= 0.04,
        `${rel}: letter-spacing ${val}em exceeds 0.04em cap`
      );
    }
  }
});

test('tokenized radius and shadow', () => {
  const allowedRadius = /^(?:0|50%|999px|var\(--r-[a-z0-9-]+\))$/i;
  const allowedShadow =
    /^(?:none|var\(--shadow-[a-z0-9-]+\)|inset\s+[23]px\s+0\s+0\s+(?:var\(--[a-z0-9-]+\)|color-mix\([^;]+\))(?:\s*,\s*var\(--shadow-[a-z0-9-]+\))?)$/i;

  for (const rel of cssFiles()) {
    if (rel === 'ui-shared/tokens.css') continue;
    const css = stripCssComments(readRel(rel));
    for (const m of css.matchAll(/border-radius\s*:\s*([^;{}]+);/gi)) {
      const val = m[1].trim();
      for (const token of val.split(/\s+/)) {
        assert.match(
          token,
          allowedRadius,
          `${rel}: non-tokenized border-radius "${val}"`
        );
      }
    }
    for (const m of css.matchAll(/box-shadow\s*:\s*([^;{}]+);/gi)) {
      const val = m[1].trim().replace(/\s+/g, ' ');
      assert.match(
        val,
        allowedShadow,
        `${rel}: non-tokenized box-shadow "${val}"`
      );
    }
  }
});

test('reduced motion', () => {
  for (const rel of cssFiles()) {
    const css = stripCssComments(readRel(rel));
    if (/\b(?:animation|transition)\s*:/i.test(css)) {
      assert.match(
        css,
        /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/i,
        `${rel}: uses animation/transition without a prefers-reduced-motion block`
      );
    }
  }
});

test('no all-caps copy', () => {
  for (const rel of htmlFiles()) {
    const raw = readRel(rel)
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '');
    const textOnly = raw.replace(/<[^>]+>/g, ' ');
    for (const m of textOnly.matchAll(/\b([A-Z]{4,})\b/g)) {
      const word = m[1];
      assert.ok(
        ALL_CAPS_ALLOWLIST.has(word),
        `${rel}: all-caps copy "${word}" found in HTML template`
      );
    }
  }
});

test('electron window html templates declare Content-Security-Policy meta tags', () => {
  for (const rel of ['overlay/overlay.html', 'overlay/dock.html', 'overlay/agent.html']) {
    const html = readRel(rel);
    assert.match(
      html,
      /<meta\s+http-equiv="Content-Security-Policy"\s+content="[^"]*default-src\s+'self'[^"]*"\s*\/>/i,
      `${rel}: missing local Content-Security-Policy meta tag`
    );
  }
});
