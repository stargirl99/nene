import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import electron from 'electron';

const { app, BrowserWindow } = electron;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

function parseOutDir() {
  const idx = process.argv.indexOf('--out');
  if (idx >= 0 && process.argv[idx + 1]) {
    return path.resolve(root, process.argv[idx + 1]);
  }
  return path.join(root, 'docs', 'screens', 'p5');
}

const outDir = parseOutDir();
const svgDir = path.join(outDir, 'svg');
const threeDir = path.join(outDir, '3d');

const POSES = [
  'stand',
  'walk',
  'run',
  'climb',
  'hang',
  'peek',
  'sit',
  'sit-ledge',
  'fall',
  'held',
  'land',
  'sleep',
  'cheer',
  'flustered',
  'type',
  'read',
  'think',
  'inspect',
  'terminal',
  'sip',
  'knock',
  'stretch',
  'lean',
];

const FACINGS = [1, -1];
const W = 320;
const H = 240;

async function buildHarnessHtml() {
  const entryCode = `
    import { SvgRenderer } from './overlay/render/svg-renderer.ts';
    import { ThreeRenderer } from './overlay/render/three-renderer.ts';

    const stage = document.getElementById('stage');
    let current = null;
    let currentKind = null;
    let fallbackHit = null;

    function makeSnap(pose) {
      const stateMap = {
        think: 'thinking',
        read: 'reading',
        inspect: 'analyzing',
        type: 'coding',
        terminal: 'running',
        flustered: 'error',
        cheer: 'celebrating',
        sleep: 'sleeping',
      };
      const state = stateMap[pose] || 'idle';
      return {
        now: Date.now(),
        state,
        lockedIn: ['thinking', 'reading', 'analyzing', 'coding', 'running'].includes(state),
        detail: pose,
        reasoning: '',
        tool: '',
        reaction: null,
        stats: { affection: 80, energy: 85, xp: 0, level: 3, nextLevelXp: 200 },
      };
    }

    function makeFrame(pose, facing) {
      const x = pose === 'climb' ? (facing === 1 ? 259 : 61) : pose === 'peek' ? (facing === 1 ? 308 : 12) : 148;
      const y = pose === 'hang' ? 32 : pose === 'climb' ? 140 : 210;
      const rotation = pose === 'climb' ? (facing === 1 ? -90 : 90) : 0;
      const mukaBaseX = pose === 'climb' ? x : x + facing * 64;
      const mukaBaseY = pose === 'think' ? y - 106 : y - 6;
      const points = Array.from({ length: 7 }, (_, i) => ({
        x: Math.max(20, Math.min(300, mukaBaseX - facing * i * 11)),
        y: Math.max(20, Math.min(220, mukaBaseY + (pose === 'climb' ? i * 11 : 0))),
      }));
      return {
        pos: { x, y },
        facing,
        pose,
        poseT: 0.14,
        expr: pose === 'cheer' ? 'happy' : pose === 'flustered' ? 'error' : pose === 'sleep' ? 'sleep' : pose === 'fall' || pose === 'held' ? 'surprised' : 'default',
        prop: null,
        rotation,
        bubbleAnchor: { x, y: y - 132 },
        muka: { points, mode: pose === 'think' ? 'head' : pose === 'flustered' || pose === 'sleep' ? 'curl' : 'follow', facing },
        behavior: pose,
      };
    }

    window.__renderPose = async (kind, pose, facing) => {
      if (currentKind !== kind || !current) {
        if (current) current.destroy();
        currentKind = kind;
        fallbackHit = null;
        current = kind === '3d'
          ? new ThreeRenderer({ onFallback: (r) => { fallbackHit = r; } })
          : new SvgRenderer();
        current.mount(stage);
        current.resize(${W}, ${H});
        current.setVisible?.(true);
      }
      const frame = makeFrame(pose, facing);
      const snap = makeSnap(pose);
      // Advance 12 steps so 180ms pose blending settles completely
      for (let i = 0; i < 14; i++) {
        current.draw(frame, snap, 1 / 30);
      }
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return { fallbackHit };
    };
  `;

  const result = await esbuild.build({
    stdin: {
      contents: entryCode,
      resolveDir: root,
      loader: 'ts',
    },
    bundle: true,
    format: 'iife',
    target: ['es2022'],
    write: false,
  });

  const ovCss = fs.readFileSync(path.join(root, 'overlay', 'overlay.css'), 'utf8');
  const js = result.outputFiles[0].text.replace(/<\/script>/gi, '<\\/script>');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
${ovCss}
html, body { background: #141620; width: ${W}px; height: ${H}px; overflow: hidden; }
#stage { position: fixed; inset: 0; }
</style>
</head>
<body>
<div id="stage" class="actor-stage"></div>
<script>${js}</script>
</body>
</html>`;
}

function writeContactSheet() {
  const rows = [];
  for (const pose of POSES) {
    for (const facing of FACINGS) {
      const fLabel = facing === 1 ? 'right (+1)' : 'left (-1)';
      const file = `${pose}_${facing}.png`;
      rows.push(`
        <div class="card">
          <div class="card-head">
            <span class="pose">${pose}</span>
            <span class="facing">${fLabel}</span>
          </div>
          <div class="pair">
            <figure><img src="svg/${file}" alt="SVG ${pose} ${facing}" loading="lazy"/><figcaption>2D SVG</figcaption></figure>
            <figure><img src="3d/${file}" alt="3D ${pose} ${facing}" loading="lazy"/><figcaption>3D Toon</figcaption></figure>
          </div>
        </div>`);
    }
  }

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Nene &amp; Muka — P5 2D vs 3D Pose Contact Sheet</title>
<style>
  body { background: #141620; color: #EDE7DC; font-family: 'Inter', 'Segoe UI', system-ui, sans-serif; margin: 0; padding: 24px; }
  h1 { font-size: 20px; margin: 0 0 6px; color: #EDE7DC; }
  p { margin: 0 0 20px; color: #A49D94; font-size: 13px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(460px, 1fr)); gap: 14px; }
  .card { background: #1A1D29; border: 1px solid rgba(237,231,220,0.12); border-radius: 10px; padding: 10px; }
  .card-head { display: flex; justify-content: space-between; margin-bottom: 8px; font-family: ui-monospace, monospace; font-size: 12px; }
  .pose { color: #D9A45B; font-weight: 600; }
  .facing { color: #89A3C7; }
  .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  figure { margin: 0; text-align: center; }
  img { width: 100%; border-radius: 6px; border: 1px solid rgba(237,231,220,0.08); display: block; background: #141620; }
  figcaption { font-size: 11px; color: #A49D94; margin-top: 4px; font-family: ui-monospace, monospace; }
</style>
</head>
<body>
  <h1>Nene &amp; Muka — 2D SVG vs 3D Toon Contact Sheet</h1>
  <p>All ${POSES.length} poses × 2 facings captured offscreen via Electron capturePage().</p>
  <div class="grid">${rows.join('\n')}</div>
</body>
</html>`;
  fs.writeFileSync(path.join(outDir, 'index.html'), html, 'utf8');
}

app.whenReady().then(async () => {
  fs.mkdirSync(svgDir, { recursive: true });
  fs.mkdirSync(threeDir, { recursive: true });

  const html = await buildHarnessHtml();
  const harnessPath = path.join(outDir, '_harness.html');
  fs.writeFileSync(harnessPath, html, 'utf8');

  const win = new BrowserWindow({
    width: W,
    height: H,
    useContentSize: true,
    show: false,
    frame: false,
    backgroundColor: '#141620',
    webPreferences: {
      offscreen: false,
      backgroundThrottling: false,
      contextIsolation: false,
      nodeIntegration: false,
    },
  });

  await win.loadFile(harnessPath);

  let fallbacks = 0;
  for (const kind of ['svg', '3d']) {
    const targetDir = kind === '3d' ? threeDir : svgDir;
    for (const pose of POSES) {
      for (const facing of FACINGS) {
        const res = await win.webContents.executeJavaScript(
          `window.__renderPose(${JSON.stringify(kind)}, ${JSON.stringify(pose)}, ${facing})`
        );
        if (res?.fallbackHit) fallbacks++;
        const img = await win.webContents.capturePage();
        fs.writeFileSync(path.join(targetDir, `${pose}_${facing}.png`), img.toPNG());
      }
    }
  }

  fs.unlinkSync(harnessPath);
  writeContactSheet();
  console.log(`Rendered ${POSES.length * FACINGS.length * 2} pose PNGs to ${outDir} (3D fallbacks: ${fallbacks})`);
  win.destroy();
  app.quit();
});
