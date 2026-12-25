import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { contrastRatio, parseTokens } from '../ui-shared/contrast.mjs';
import { fontFaceCss } from '../ui-shared/fonts.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

test('contrastRatio sanity and WCAG AA/AAA compliance across dark and light tokens', () => {
  assert.ok(Math.abs(contrastRatio('#000', '#fff') - 21) < 0.01);
  assert.ok(Math.abs(contrastRatio('#ffffff', '#ffffff') - 1) < 0.01);

  const css = fs.readFileSync(path.join(root, 'ui-shared', 'tokens.css'), 'utf8');
  const selectors = [
    ':root',
    '[data-theme="light"]',
    '[data-paper="ivory"]',
    '[data-paper="matcha"]',
    '[data-paper="midnight"]',
    '[data-paper="sakura"]',
  ];
  for (const selector of selectors) {
    const tokens = parseTokens(css, selector);
    const inks = ['--ink', '--ink-2', '--ink-3'];
    const surfaces = ['--desk', '--paper', '--paper-raised'];
    for (const fg of inks) {
      for (const bg of surfaces) {
        assert.ok(tokens[fg], `${selector} missing ${fg}`);
        assert.ok(tokens[bg], `${selector} missing ${bg}`);
        const ratio = contrastRatio(tokens[fg], tokens[bg]);
        assert.ok(
          ratio >= 4.5,
          `${selector}: ${fg} (${tokens[fg]}) on ${bg} (${tokens[bg]}) ratio ${ratio.toFixed(2)} < 4.5`
        );
      }
    }
    const bubbleRatio = contrastRatio(tokens['--bubble-ink'], tokens['--bubble-paper']);
    assert.ok(
      bubbleRatio >= 7,
      `${selector}: --bubble-ink on --bubble-paper ratio ${bubbleRatio.toFixed(2)} < 7`
    );

    // Accent text contrast (amber / rose used for interactive labels, danger buttons, and errors)
    for (const accent of ['--amber', '--rose']) {
      for (const bg of surfaces) {
        const r = contrastRatio(tokens[accent], tokens[bg]);
        assert.ok(
          r >= 4.5,
          `${selector}: ${accent} (${tokens[accent]}) on ${bg} (${tokens[bg]}) ratio ${r.toFixed(2)} < 4.5`
        );
      }
    }
    const onAmber = contrastRatio(tokens['--desk'], tokens['--amber']);
    assert.ok(
      onAmber >= 4.5,
      `${selector}: --desk on --amber active chip ratio ${onAmber.toFixed(2)} < 4.5`
    );
  }
});

test('fontFaceCss embeds all four offline font families as base64 woff2 without network URLs', () => {
  const css = fontFaceCss();
  assert.match(css, /font-family:\s*'Instrument Serif'/);
  assert.match(css, /font-family:\s*'IBM Plex Sans'/);
  assert.match(css, /font-family:\s*'IBM Plex Mono'/);
  assert.match(css, /font-family:\s*'Departure Mono'/);

  const embedded = css.match(/data:font\/woff2;base64,/g) || [];
  assert.ok(embedded.length >= 8, `expected >= 8 embedded woff2 faces, got ${embedded.length}`);
  assert.equal(/https?:\/\//i.test(css), false, 'font CSS must not reference external URLs');
});

