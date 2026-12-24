import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { fontFaceCss } from '../ui-shared/fonts.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');
const distDir = path.join(root, 'dist');

fs.mkdirSync(distDir, { recursive: true });

const sharedCss = `${fontFaceCss()}\n${fs.readFileSync(path.join(root, 'ui-shared', 'tokens.css'), 'utf8')}\n`;

// 1. Bundle side-pane / MCP App UI into single self-contained dist/app.html
const uiResult = await esbuild.build({
  entryPoints: [path.join(root, 'ui', 'main.ts')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2022'],
  write: false,
});

const bundledJs = uiResult.outputFiles[0].text;
const css = `${sharedCss}${fs.readFileSync(path.join(root, 'ui', 'styles.css'), 'utf8')}`;
const htmlTemplate = fs.readFileSync(path.join(root, 'ui', 'index.html'), 'utf8');
const safeJs = bundledJs.replace(/<\/script>/gi, '<\\/script>');
const finalHtml = htmlTemplate
  .replace('/*__INLINE_CSS__*/', () => css)
  .replace('/*__INLINE_JS__*/', () => safeJs);

fs.writeFileSync(path.join(distDir, 'app.html'), finalHtml, 'utf8');

// 2. Bundle transparent Shimeji overlay UI into single self-contained dist/overlay.html
const overlayResult = await esbuild.build({
  entryPoints: [path.join(root, 'overlay', 'shimeji.ts')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2022'],
  write: false,
});

const ovJs = overlayResult.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');
const ovCss = `${sharedCss}${fs.readFileSync(path.join(root, 'overlay', 'overlay.css'), 'utf8')}`;
const ovTemplate = fs.readFileSync(path.join(root, 'overlay', 'overlay.html'), 'utf8');
const finalOverlay = ovTemplate
  .replace('/*__OVERLAY_CSS__*/', () => ovCss)
  .replace('/*__OVERLAY_JS__*/', () => ovJs);

fs.writeFileSync(path.join(distDir, 'overlay.html'), finalOverlay, 'utf8');

// 2b. Bundle dock window UI into single self-contained dist/dock.html
const dockResult = await esbuild.build({
  entryPoints: [path.join(root, 'overlay', 'dock.ts')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2022'],
  write: false,
});

const dkJs = dockResult.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');
const dkCss = `${sharedCss}${fs.readFileSync(path.join(root, 'overlay', 'dock.css'), 'utf8')}`;
const dkTemplate = fs.readFileSync(path.join(root, 'overlay', 'dock.html'), 'utf8');
const finalDock = dkTemplate
  .replace('/*__DOCK_CSS__*/', () => dkCss)
  .replace('/*__DOCK_JS__*/', () => dkJs);

fs.writeFileSync(path.join(distDir, 'dock.html'), finalDock, 'utf8');

// 3. Bundle MCP server into a single self-contained ESM file
await esbuild.build({
  entryPoints: [path.join(root, 'server', 'index.mjs')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: ['node20'],
  outfile: path.join(distDir, 'server.mjs'),
  banner: {
    js: `import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);`,
  },
});

const htmlKb = (Buffer.byteLength(finalHtml, 'utf8') / 1024).toFixed(1);
const ovKb = (Buffer.byteLength(finalOverlay, 'utf8') / 1024).toFixed(1);
const dkKb = (Buffer.byteLength(finalDock, 'utf8') / 1024).toFixed(1);
const srvKb = (fs.statSync(path.join(distDir, 'server.mjs')).size / 1024).toFixed(1);
console.log(`Built dist/app.html (${htmlKb} KiB), dist/overlay.html (${ovKb} KiB), dist/dock.html (${dkKb} KiB), dist/server.mjs (${srvKb} KiB)`);
