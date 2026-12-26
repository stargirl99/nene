import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCESSORY_PALETTES,
  MUKA_SKIN_PALETTES,
  SWATCH_COLORS,
  WARDROBE_PALETTES,
  resolveCollarColor,
  resolveHoodiePalette,
  resolveMukaSkinPalette,
  resolveOuterwear,
  resolveSleepSleeveColor,
  resolveSleeveColor,
} from '../ui-shared/wardrobe-palettes.mjs';
import { CATALOG } from '../overlay/wardrobe.mjs';
import { buildNene } from '../overlay/render/three/nene-model.ts';
import { buildMuka } from '../overlay/render/three/muka-model.ts';
import { createFaceDecal } from '../overlay/render/three/face.ts';
import { physicsStep } from '../overlay/actor/physics.ts';
import { windowSurfaces } from '../overlay/actor/surfaces.ts';
import { createBrain } from '../overlay/actor/brain.ts';
import { createInitialMuka, mukaStep } from '../overlay/actor/muka.ts';
import {
  assignBabyStations,
  createBabyActor,
  roleBadgeFor,
  stepBaby,
} from '../overlay/actor/babies.ts';
import { ARCHETYPE_LINES, INTENT_LINES, contextLineFor } from '../overlay/actor/lines.ts';
import { mountDockPortrait } from '../overlay/dock-portrait.ts';
import { SvgRenderer } from '../overlay/render/svg-renderer.ts';

test('wardrobe palettes cover all catalog items, outerwear helpers, cream contrast, and muka skins', () => {
  for (const item of CATALOG) {
    assert.ok(Array.isArray(SWATCH_COLORS[item.id]), `missing SWATCH_COLORS for ${item.id}`);
    assert.equal(SWATCH_COLORS[item.id].length, 2);
  }

  const cream = resolveHoodiePalette({ hoodie: 'hoodie-cream' });
  assert.notEqual(cream.drawstring, cream.main);
  assert.notEqual(cream.innerTee, cream.main);

  assert.equal(resolveOuterwear({ outerwear: 'winter-coat' }), 'winter-coat');
  assert.equal(resolveOuterwear({ neck: 'winter-coat' }), 'winter-coat');
  assert.equal(resolveOuterwear({ coat: true }), 'winter-coat');
  assert.equal(resolveOuterwear({ outerwear: 'cardigan-knit' }), 'cardigan-knit');
  assert.equal(resolveCollarColor({ outerwear: 'winter-coat', hoodie: 'hoodie-cream' }), WARDROBE_PALETTES['winter-coat'].collar);
  assert.equal(resolveSleeveColor({ outerwear: 'cardigan-knit' }), WARDROBE_PALETTES['cardigan-knit'].sleeve);
  assert.equal(resolveSleepSleeveColor({ outerwear: 'cardigan-knit' }), WARDROBE_PALETTES['cardigan-knit'].sleepSleeve);

  assert.equal(resolveMukaSkinPalette({ mukaSkin: 'muka-espresso' }), MUKA_SKIN_PALETTES['muka-espresso']);
  assert.equal(resolveMukaSkinPalette({ mukaSkin: 'muka-matcha' }), MUKA_SKIN_PALETTES['muka-jade']);
  assert.ok(MUKA_SKIN_PALETTES['muka-espresso'].legOutline);
  assert.ok(ACCESSORY_PALETTES['glasses-round'].frame);
});

test('3D buildNene supports all 8 new wardrobe items, fixes clothes overlaps, and hides moving desk props', () => {
  const nene = buildNene();
  const findByName = (name) => nene.root.getObjectByName(name);

  // Scarf hides neck headphones; winter-coat hides drawstrings & hoodie
  nene.setOutfit({ neck: 'scarf', outerwear: 'winter-coat', hoodie: 'hoodie-midnight' });
  assert.equal(findByName('outfit_scarf')?.visible, true);
  assert.equal(findByName('nene_hp_neck')?.visible, false);
  assert.equal(findByName('outfit_winter_coat')?.visible, true);
  assert.equal(findByName('nene_hoodie')?.visible, false);
  assert.equal(nene.springs.stringL.visible, false);
  assert.equal(nene.springs.stringR.visible, false);

  // Cardigan keeps hoodie underneath visible and shows open-front cardigan
  nene.setOutfit({ outerwear: 'cardigan-knit', hoodie: 'hoodie-cream' });
  assert.equal(findByName('outfit_cardigan_knit')?.visible, true);
  assert.equal(findByName('nene_hoodie')?.visible, true);
  assert.equal(nene.springs.stringL.visible, true);

  // Beret hides ahoge and default hairpin; hair-ribbon hides default hairpin; glasses-round shows glasses independently
  nene.setOutfit({ head: 'beret' });
  assert.equal(findByName('outfit_beret')?.visible, true);
  assert.equal(nene.springs.ahoge.visible, false);
  assert.equal(findByName('nene_hairpin')?.visible, false);

  nene.setOutfit({ head: 'hair-ribbon' });
  assert.equal(findByName('outfit_hair_ribbon')?.visible, true);
  assert.equal(findByName('nene_hairpin')?.visible, false);

  nene.setOutfit({ head: 'glasses-round' });
  assert.equal(findByName('nene_glasses')?.visible, true);

  // Desk props including desk-cat hide while moving even when grounded
  nene.setOutfit({ desk: 'desk-cat' });
  nene.props.setDeskGrounded(true);
  nene.props.setDeskMoving(false);
  assert.equal(nene.props.deskById['desk-cat']?.visible, true);
  nene.props.setDeskMoving(true);
  assert.equal(nene.props.deskById['desk-cat']?.visible, false);

  // All 4 context props exist and toggle cleanly
  for (const prop of ['notebook-pen', 'research-books', 'clipboard', 'coffee-code']) {
    assert.ok(nene.props.byId[prop], `missing 3D prop ${prop}`);
    nene.setProp(prop);
    assert.equal(nene.props.byId[prop].visible, true);
  }

  nene.dispose();
});

test('3D buildMuka supports crown, beanie, espresso skin, worker bandana, and shared geometry ref-counting', () => {
  const m1 = buildMuka(0.5);
  const m2 = buildMuka(0.5);
  const pts = createInitialMuka({ x: 300, y: 690 });

  m1.setSkin('muka-espresso');
  m1.update(pts, { t: 0.1, mode: 'beside' }, 'default', { hat: 'crown', accentColor: '#7EA88C' });
  assert.equal(m1.root.getObjectByName('muka_crown')?.visible, true);
  assert.equal(m1.root.getObjectByName('muka_beanie')?.visible, false);
  assert.equal(m1.root.getObjectByName('muka_bandana')?.visible, true);

  m1.update(pts, { t: 0.2, mode: 'beside' }, 'default', { hat: 'beanie' });
  assert.equal(m1.root.getObjectByName('muka_crown')?.visible, false);
  assert.equal(m1.root.getObjectByName('muka_beanie')?.visible, true);
  assert.equal(m1.root.getObjectByName('muka_bandana')?.visible, false);

  // Verify shared geometry pool does not dispose shared geo while m2 is still alive
  const sharedGeo = m1.root.children.find((c) => c.isInstancedMesh)?.geometry;
  let geoDisposed = 0;
  if (sharedGeo) {
    const orig = sharedGeo.dispose.bind(sharedGeo);
    sharedGeo.dispose = () => {
      geoDisposed++;
      return orig();
    };
  }
  m1.dispose();
  assert.equal(geoDisposed, 0);
  m2.dispose();
  assert.equal(geoDisposed, 1);
});

test('createFaceDecal supports smug/sparkle/curious/drowsy and bounds cache to 20 entries with LRU disposal', () => {
  let created = 0;
  let disposed = 0;
  const decal = createFaceDecal({
    createTexture() {
      created++;
      return {
        needsUpdate: false,
        colorSpace: '',
        dispose() {
          disposed++;
        },
      };
    },
  });

  for (const expr of ['smug', 'sparkle', 'curious', 'drowsy']) {
    assert.doesNotThrow(() => decal.set(expr, 0, 0));
  }

  // Push >20 distinct keys to exercise LRU eviction and disposal
  const exprs = ['default', 'focused', 'happy', 'smug', 'sparkle', 'curious', 'drowsy'];
  for (const expr of exprs) {
    for (const lx of [-1, 0, 1]) {
      for (const ly of [-1, 0]) {
        decal.set(expr, lx, ly);
      }
    }
  }
  assert.ok(created > 20);
  assert.equal(disposed, created - 20);
  decal.dispose();
});

test('physics smooths ground velocity and never teleports to ceiling on interior wall', () => {
  const surfaces = windowSurfaces(1280, 720);
  const b = { pos: { x: 400, y: 696 }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: 'floor', facing: 1 };
  const next = physicsStep(b, surfaces, { moveX: 1, run: false, climb: 0, jump: false, release: false }, 0.02);
  assert.ok(next.vel.x > 0 && next.vel.x < 54, `expected smooth ramp, got vx=${next.vel.x}`);

  // Place body on an interior floating wall that does NOT touch the ceiling (y: 200..500)
  const interiorSurfaces = [
    ...surfaces,
    { id: 'wall-mid', kind: 'wall-right', a: { x: 600, y: 200 }, b: { x: 600, y: 500 } },
  ];
  const interior = { pos: { x: 600, y: 204 }, vel: { x: 0, y: 0 }, mode: 'wall', surfaceId: 'wall-mid', facing: 1 };
  const climbed = physicsStep(interior, interiorSurfaces, { moveX: 0, run: false, climb: 1, jump: false, release: false }, 0.1);
  assert.equal(climbed.mode, 'air', 'interior wall top must release into air instead of teleporting to ceiling');
  assert.ok(climbed.pos.y > 100, `expected body near wall top (~200), got y=${climbed.pos.y}`);
});

test('brain preempts immediately on state transitions and wires context propHint', () => {
  let seed = 42;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const surfaces = windowSurfaces(1280, 720);
  const brain = createBrain(rng);
  const makeCtx = (now, state, propHint = null) => ({
    now,
    snap: {
      state,
      mood: 80,
      lockedIn: state === 'coding',
      context: propHint ? { archetype: 'novel-fiction', intent: 'writing', propHint } : null,
    },
    body: brain.getBody(),
    surfaces,
    bounds: { w: 1280, h: 720 },
    cursor: null,
    cursorMovedMs: 99999,
    hoverMs: 0,
    anchor: { x: 640, y: 696 },
    propHint,
    rng,
  });

  // Start in idle
  brain.tick(makeCtx(1000, 'idle', null), 0.05);

  // Switch immediately (only +50ms later, well inside 500ms EVAL_INTERVAL_MS!) to coding + notebook-pen
  let frame = brain.tick(makeCtx(1050, 'coding', 'notebook-pen'), 0.05);
  assert.equal(frame.behavior, 'lock-in');
  assert.equal(frame.propHint, 'notebook-pen');

  // Step until locked-in pose arrives and verify prop is notebook-pen
  for (let i = 1; i <= 120; i++) {
    frame = brain.tick(makeCtx(1050 + i * 50, 'coding', 'notebook-pen'), 0.05);
    if (frame.pose === 'type') break;
  }
  assert.equal(frame.prop, 'notebook-pen');
});

test('muka head perch rests cleanly on top of crown above eyes', () => {
  let pts = createInitialMuka({ x: 500, y: 700 });
  const nene = { pos: { x: 500, y: 720 }, facing: 1, pose: 'stand', rotation: 0 };
  for (let i = 0; i < 60; i++) {
    pts = mukaStep(pts, nene, 'head', i * 0.05, 0.05, { w: 1280, h: 720 });
  }
  assert.ok(pts[0].y <= nene.pos.y - 116, `expected crown perch <= 604, got ${pts[0].y}`);
});

test('swarm baby Muka workers hatch, patrol stations, and handoff result scrolls', () => {
  assert.equal(roleBadgeFor('core-arch'), 'arch');
  assert.ok(roleBadgeFor('verifier').length > 0 && roleBadgeFor('verifier').length <= 4);
  assert.ok(roleBadgeFor('visual-rig').length > 0 && roleBadgeFor('visual-rig').length <= 4);

  const bounds = { w: 1280, h: 720 };
  const neneFrame = { pos: { x: 640, y: 696 }, facing: 1 };
  let w1 = createBabyActor('w1', 'core-arch', { x: 640, y: 696 }, 'running', {
    kind: 'swarm',
    accentColor: '#7EA88C',
    detail: 'editing server',
  });
  const w2 = createBabyActor('w2', 'verifier', { x: 640, y: 696 }, 'reading', {
    kind: 'swarm',
    accentColor: '#89A3C7',
  });
  assignBabyStations([w1, w2], { x: 640, y: 696 }, bounds);
  assert.ok(Number.isFinite(w1.stationX) && Number.isFinite(w2.stationX));
  assert.notEqual(Math.round(w1.stationX), Math.round(w2.stationX));

  // Step through hatch -> working
  for (let i = 0; i < 40; i++) w1 = stepBaby(w1, neneFrame, bounds, 0.05);
  assert.equal(w1.phase, 'working');

  // Trigger return with ok result -> returning carrying scroll -> handoff -> home
  w1 = { ...w1, phase: 'returning', phaseT: 0, resultStatus: 'ok' };
  let sawHandoff = false;
  for (let i = 0; i < 200 && w1.phase !== 'home'; i++) {
    w1 = stepBaby(w1, neneFrame, bounds, 0.05);
    if (w1.phase === 'handoff') {
      sawHandoff = true;
      assert.equal(w1.carryingScroll, true);
    }
  }
  assert.equal(sawHandoff, true);
  assert.equal(w1.phase, 'home');
});

test('contextLineFor produces lowercase, plain ASCII lines <= 40 chars across all decks', () => {
  for (const [arch, lines] of Object.entries(ARCHETYPE_LINES)) {
    for (const line of lines) {
      assert.equal(line, line.toLowerCase(), `archetype ${arch} line not lowercase: ${line}`);
      assert.ok(/^[\x20-\x7e]+$/.test(line), `non-ASCII in ${arch}: ${line}`);
      assert.ok(line.length <= 40, `too long in ${arch}: ${line}`);
    }
  }
  for (const [intent, lines] of Object.entries(INTENT_LINES)) {
    for (const line of lines) {
      assert.equal(line, line.toLowerCase(), `intent ${intent} line not lowercase: ${line}`);
      assert.ok(/^[\x20-\x7e]+$/.test(line), `non-ASCII in ${intent}: ${line}`);
      assert.ok(line.length <= 40, `too long in ${intent}: ${line}`);
    }
  }
  const picked = contextLineFor(
    { project: { archetype: 'novel-fiction' }, activity: { intent: 'writing' } },
    () => 0.1
  );
  assert.ok(picked && picked.length <= 40);
});

test('mountDockPortrait wires all 8 new items, desk props, and scarf/hp-neck fix without JS breathing interval', () => {
  const attrsById = new Map();
  const makeNode = (id) => {
    const attrs = new Map();
    const node = {
      id,
      style: {},
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
    };
    attrsById.set(id, attrs);
    return node;
  };
  const svg = {
    querySelector: (sel) => {
      const id = sel.startsWith('#') ? sel.slice(1) : sel;
      if (!attrsById.has(id)) makeNode(id);
      return {
        setAttribute: (k, v) => attrsById.get(id).set(k, String(v)),
        getAttribute: (k) => attrsById.get(id).get(k) ?? null,
        style: {},
      };
    },
  };
  const container = {
    innerHTML: '',
    querySelector: (sel) => (sel === 'svg' ? svg : null),
  };

  const portrait = mountDockPortrait(container);
  portrait.setOutfit({
    head: 'beret',
    neck: 'scarf',
    outerwear: 'cardigan-knit',
    hoodie: 'hoodie-midnight',
    muka: 'muka-crown',
    mukaSkin: 'muka-espresso',
    desk: 'desk-cat',
  });
  portrait.setState('idle');

  assert.equal(attrsById.get('dk-outfit-beret')?.get('visibility'), 'visible');
  assert.equal(attrsById.get('dk-ahoge')?.get('visibility'), 'hidden');
  assert.equal(attrsById.get('dk-hairpin-default')?.get('visibility'), 'hidden');
  assert.equal(attrsById.get('dk-outfit-cardigan')?.get('visibility'), 'visible');
  assert.equal(attrsById.get('dk-hp-neck')?.get('visibility'), 'hidden');
  assert.equal(attrsById.get('dk-muka-crown')?.get('visibility'), 'visible');
  assert.equal(attrsById.get('dk-desk-cat')?.get('visibility'), 'visible');

  portrait.setOutfit({ head: 'glasses-round', outerwear: 'winter-coat', muka: 'muka-beanie' });
  portrait.setState('idle');
  assert.equal(attrsById.get('dk-glasses')?.get('visibility'), 'visible');
  assert.equal(attrsById.get('dk-hood-collar')?.get('fill'), WARDROBE_PALETTES['winter-coat'].collar);
  assert.equal(attrsById.get('dk-muka-beanie')?.get('visibility'), 'visible');

  portrait.destroy();
});

test('SvgRenderer wires all new items, hides moving desk props, and hitTests without getBoundingClientRect', () => {
  const prevDoc = globalThis.document;
  const nodesById = new Map();

  class FakeEl {
    constructor(tag) {
      this.tag = tag;
      this.id = '';
      this.className = '';
      this.title = '';
      this.textContent = '';
      this.style = {};
      this.attrs = new Map();
      this.children = [];
      this.classList = { toggle: () => {} };
      this._innerHTML = '';
    }
    set innerHTML(val) {
      this._innerHTML = String(val);
      // Register any id="..." present in markup so querySelector('#...') finds them
      const idRe = /id="([^"]+)"/g;
      let m;
      while ((m = idRe.exec(this._innerHTML))) {
        if (!nodesById.has(m[1])) {
          const el = new FakeEl('g');
          el.id = m[1];
          nodesById.set(m[1], el);
        }
      }
    }
    get innerHTML() {
      return this._innerHTML;
    }
    setAttribute(k, v) {
      this.attrs.set(k, String(v));
      if (k === 'id') {
        this.id = String(v);
        nodesById.set(this.id, this);
      }
    }
    getAttribute(k) {
      return this.attrs.get(k) ?? null;
    }
    append(...els) {
      this.children.push(...els);
    }
    appendChild(el) {
      this.children.push(el);
      return el;
    }
    remove() {}
    querySelector(sel) {
      if (sel === 'svg') return this;
      if (sel.startsWith('#')) {
        const id = sel.slice(1);
        if (!nodesById.has(id)) {
          const el = new FakeEl('g');
          el.id = id;
          nodesById.set(id, el);
        }
        return nodesById.get(id);
      }
      return null;
    }
    querySelectorAll() {
      return [];
    }
    getBoundingClientRect() {
      throw new Error('SvgRenderer.hitTest must NOT call getBoundingClientRect');
    }
  }

  globalThis.document = {
    createElement: (t) => new FakeEl(t),
    createElementNS: (_ns, t) => new FakeEl(t),
  };

  try {
    const host = new FakeEl('div');
    const renderer = new SvgRenderer();
    renderer.mount(host);
    renderer.resize(1280, 720);

    renderer.setOutfit({
      head: 'glasses-round',
      neck: 'scarf',
      outerwear: 'cardigan-knit',
      hoodie: 'hoodie-midnight',
      muka: 'muka-crown',
      mukaSkin: 'muka-espresso',
      desk: 'desk-cat',
    });

    const mukaPts = Array.from({ length: 7 }, (_, i) => ({ x: 520 - i * 10, y: 700 }));
    const frame = {
      pos: { x: 640, y: 720 },
      facing: 1,
      pose: 'type',
      prop: 'notebook-pen',
      expr: 'smug',
      rotation: 0,
      poseT: 0.4,
      behavior: 'lock-in',
      muka: { points: mukaPts, facing: 1, mode: 'beside' },
    };
    const snap = { state: 'coding', mood: 80 };

    renderer.draw(frame, snap, 0.016);
    assert.equal(nodesById.get('ov-prop-notebook-pen')?.getAttribute('visibility'), 'visible');
    assert.equal(nodesById.get('ov-eyes-smug')?.getAttribute('visibility'), 'visible');
    assert.equal(nodesById.get('ov-glasses')?.getAttribute('visibility'), 'visible');
    assert.equal(nodesById.get('ov-hp-neck')?.getAttribute('visibility'), 'hidden');
    assert.equal(nodesById.get('ov-desk-props')?.getAttribute('visibility'), 'visible');
    assert.equal(nodesById.get('ov-desk-props')?.style.display, '');
    // Active child uses 'inherit' so hiding parent #ov-desk-props never leaks a floating desk prop in SVG
    assert.equal(nodesById.get('ov-desk-cat')?.getAttribute('visibility'), 'inherit');

    // Walking hides desk props via both visibility and display:none so they never skate
    renderer.draw({ ...frame, pose: 'walk', prop: null, expr: 'default' }, { state: 'idle', mood: 80 }, 0.016);
    assert.equal(nodesById.get('ov-desk-props')?.getAttribute('visibility'), 'hidden');
    assert.equal(nodesById.get('ov-desk-props')?.style.display, 'none');

    // Transfer squat/land also hides desk props so they never float mid-transfer
    renderer.draw({ ...frame, pose: 'land', behavior: 'transfer', prop: null }, { state: 'idle', mood: 80 }, 0.016);
    assert.equal(nodesById.get('ov-desk-props')?.getAttribute('visibility'), 'hidden');
    assert.equal(nodesById.get('ov-desk-props')?.style.display, 'none');

    // Analytical hitTest works cleanly with zero getBoundingClientRect calls
    assert.equal(renderer.hitTest({ x: 640, y: 660 }), 'nene');
    assert.equal(renderer.hitTest({ x: 520, y: 700 }), 'muka');
    assert.equal(renderer.hitTest({ x: 50, y: 50 }), null);

    // Analytical hitTestBaby hits visible baby sprite & pill with zero DOM reflows
    const baby = {
      id: 'w-svg-1',
      label: 'visual-rig',
      roleBadge: 'rig',
      kind: 'swarm',
      accentColor: '#7EA88C',
      phase: 'working',
      state: 'running',
      workerStatus: 'working',
      phaseT: 0.5,
      exitSide: 1,
      pos: { x: 260, y: 700 },
      facing: 1,
      points: Array.from({ length: 7 }, (_, i) => ({ x: 260 - i * 6, y: 700 })),
      carryingScroll: false,
      slotIndex: 0,
    };
    renderer.setBabies([baby], 0);
    renderer.draw(frame, snap, 0.016);
    assert.equal(renderer.hitTestBaby(260, 700), 'w-svg-1');
    assert.equal(renderer.hitTestBaby(284, 700), 'w-svg-1');
    assert.equal(renderer.hitTestBaby(260, 672), 'w-svg-1');
    assert.equal(renderer.hitTestBaby(10, 10), null);

    // Dismissing (clearing) removes baby immediately from hitTestBaby
    renderer.setBabies([], 0);
    renderer.draw(frame, snap, 0.016);
    assert.equal(renderer.hitTestBaby(260, 700), null);

    renderer.destroy();
  } finally {
    globalThis.document = prevDoc;
  }
});
