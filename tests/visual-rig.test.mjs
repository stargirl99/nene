import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCESSORY_PALETTES,
  MUKA_SKIN_PALETTES,
  SWATCH_COLORS,
  WARDROBE_PALETTES,
  resolveCollarColor,
  resolveCuffColor,
  resolveFaceAccessory,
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
import { createMukaDirector } from '../overlay/actor/muka-director.ts';
import { createInitialMuka, mukaStep } from '../overlay/actor/muka.ts';
import { headLook } from '../overlay/render/look.ts';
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

test('Phase 8B: 6 new wardrobe items, face slot layering with headwear, desk-vinyl spin, and palettes', () => {
  assert.ok(CATALOG.length >= 36, `expected >= 36 catalog items, got ${CATALOG.length}`);
  assert.equal(resolveFaceAccessory({ face: 'glasses-half' }), 'glasses-half');
  assert.equal(resolveFaceAccessory({ face: 'blush-bandaid', head: 'cat-ears' }), 'blush-bandaid');
  assert.equal(resolveFaceAccessory({ head: 'glasses-round' }), 'glasses-round');
  assert.equal(resolveOuterwear({ outerwear: 'flannel-plaid' }), 'flannel-plaid');
  assert.equal(resolveCuffColor({ outerwear: 'flannel-plaid' }), WARDROBE_PALETTES['flannel-plaid'].trim);
  assert.equal(resolveHoodiePalette({ hoodie: 'hoodie-matcha' }).main, WARDROBE_PALETTES['hoodie-matcha'].main);

  // 3D Nene: face items layer cleanly WITH headwear (beret + glasses-round, beanie + glasses-half, cat-ears + bandaid)
  const nene = buildNene();
  nene.setOutfit({ head: 'beret', face: 'glasses-round', outerwear: 'flannel-plaid', hoodie: 'hoodie-matcha', desk: 'desk-vinyl' });
  assert.equal(nene.root.getObjectByName('outfit_beret')?.visible, true);
  assert.equal(nene.root.getObjectByName('nene_glasses')?.visible, true);
  assert.equal(nene.root.getObjectByName('nene_glasses_half')?.visible, false);
  assert.equal(nene.root.getObjectByName('outfit_flannel_plaid')?.visible, true);
  assert.equal(nene.root.getObjectByName('nene_hoodie')?.visible, true);

  nene.setOutfit({ head: 'beanie', face: 'glasses-half' });
  assert.equal(nene.root.getObjectByName('outfit_beanie')?.visible, true);
  assert.equal(nene.root.getObjectByName('nene_glasses_half')?.visible, true);
  assert.equal(nene.root.getObjectByName('nene_glasses')?.visible, false);

  nene.setOutfit({ head: 'cat-ears', face: 'blush-bandaid', desk: 'desk-vinyl' });
  assert.equal(nene.root.getObjectByName('outfit_cat_ears')?.visible, true);
  assert.equal(nene.root.getObjectByName('nene_blush_bandaid')?.visible, true);

  // 3D desk-vinyl disc spins smoothly on props.update(dt) when grounded & stationary
  nene.props.setDeskGrounded(true);
  nene.props.setDeskMoving(false);
  const disc = nene.props.deskById['desk-vinyl']?.getObjectByName('desk_vinyl_disc');
  assert.ok(disc, 'missing 3D desk_vinyl_disc');
  const rotBefore = disc.rotation.y;
  nene.props.update(0.25);
  assert.notEqual(disc.rotation.y, rotBefore, 'desk-vinyl disc should rotate on props.update(dt)');
  nene.dispose();

  // 3D Muka: muka-scarf visibility & displacement-locked wave gait
  const muka = buildMuka(1);
  const pts = createInitialMuka({ x: 300, y: 690 });
  muka.update(pts, { speed: 50, t: 0.1, mode: 'beside' }, 'default', { wrench: false, scoreboard: null, bowtie: false, scarf: true });
  assert.equal(muka.root.getObjectByName('muka_scarf')?.visible, true);
  muka.update(pts, { speed: 10, t: 0.2, mode: 'curl' }, 'sleep', { wrench: false, scoreboard: null, bowtie: false, scarf: false });
  assert.equal(muka.root.getObjectByName('muka_scarf')?.visible, false);
  muka.dispose();
});

test('Phase 8B: headLook smooth falloff across 240..520px and gentle near-hover tilt', () => {
  const frame = { pos: { x: 500, y: 600 }, facing: 1, pose: 'stand' };
  const mid = headLook(frame, { x: 760, y: 505 }); // 260px away -> smoothly active
  const far = headLook(frame, { x: 850, y: 505 }); // 350px away -> still smoothly attenuating (not abruptly 0!)
  const beyond = headLook(frame, { x: 1100, y: 505 }); // 600px away -> 0
  assert.ok(Math.abs(mid.yaw) > Math.abs(far.yaw) && Math.abs(far.yaw) > 0.5, `expected smooth falloff at 350px, got mid=${mid.yaw}, far=${far.yaw}`);
  assert.equal(beyond.yaw, 0);

  const near = headLook(frame, { x: 540, y: 510 }, { scale: 1 });
  assert.ok(Math.abs(near.tilt) > 1.5, `expected gentle near-hover curious tilt, got ${near.tilt}`);
});

test('Phase 8B: dock portrait & SvgRenderer wire face slot, flannel, muka-scarf, desk-vinyl, setSpeaking, and setScale', () => {
  const attrsById = new Map();
  const makeNode = (id) => {
    const attrs = new Map();
    attrsById.set(id, attrs);
    return {
      id,
      style: {},
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
    };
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
  const container = { innerHTML: '', querySelector: (sel) => (sel === 'svg' ? svg : null) };
  const portrait = mountDockPortrait(container);
  portrait.setOutfit({
    head: 'cat-ears',
    face: 'glasses-half',
    outerwear: 'flannel-plaid',
    hoodie: 'hoodie-matcha',
    muka: 'muka-scarf',
    desk: 'desk-vinyl',
  });
  portrait.setState('idle');
  assert.equal(attrsById.get('dk-outfit-cat-ears')?.get('visibility'), 'visible');
  assert.equal(attrsById.get('dk-glasses-half')?.get('visibility'), 'visible');
  assert.equal(attrsById.get('dk-glasses')?.get('visibility'), 'hidden');
  assert.equal(attrsById.get('dk-outfit-flannel')?.get('visibility'), 'visible');
  assert.equal(attrsById.get('dk-muka-scarf')?.get('visibility'), 'visible');
  assert.equal(attrsById.get('dk-desk-vinyl')?.get('visibility'), 'visible');

  portrait.setOutfit({ head: 'beret', face: 'blush-bandaid' });
  portrait.setState('idle');
  assert.equal(attrsById.get('dk-outfit-beret')?.get('visibility'), 'visible');
  assert.equal(attrsById.get('dk-blush-bandaid')?.get('visibility'), 'visible');
  portrait.destroy();

  // SvgRenderer: face layering + flannel + muka-scarf + desk-vinyl spin + setSpeaking + setScale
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
    get innerHTML() { return this._innerHTML; }
    setAttribute(k, v) {
      this.attrs.set(k, String(v));
      if (k === 'id') { this.id = String(v); nodesById.set(this.id, this); }
    }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    append(...els) { this.children.push(...els); }
    appendChild(el) { this.children.push(el); return el; }
    remove() {}
    querySelector(sel) {
      if (sel === 'svg') return this;
      if (sel.startsWith('#')) {
        const id = sel.slice(1);
        if (!nodesById.has(id)) { const el = new FakeEl('g'); el.id = id; nodesById.set(id, el); }
        return nodesById.get(id);
      }
      return null;
    }
    querySelectorAll() { return []; }
  }
  globalThis.document = {
    createElement: (t) => new FakeEl(t),
    createElementNS: (_ns, t) => new FakeEl(t),
  };

  try {
    const host = new FakeEl('div');
    const r = new SvgRenderer();
    r.mount(host);
    r.resize(1280, 720);
    r.setOutfit({
      head: 'beanie',
      face: 'blush-bandaid',
      outerwear: 'flannel-plaid',
      hoodie: 'hoodie-matcha',
      muka: 'muka-scarf',
      desk: 'desk-vinyl',
    });
    r.setScale(1.25);
    r.setSpeaking(true);

    const frame = {
      pos: { x: 640, y: 720 },
      facing: 1,
      pose: 'stand',
      prop: null,
      expr: 'default',
      rotation: 0,
      poseT: 0.1,
      behavior: 'sip',
      muka: { points: Array.from({ length: 7 }, (_, i) => ({ x: 700 + i * 10, y: 716 })), facing: 1, mode: 'beside' },
    };
    const seenMouths = new Set();
    for (let i = 0; i < 20; i++) {
      r.draw(frame, { state: 'idle', mood: 80 }, 0.03);
      seenMouths.add(nodesById.get('ov-mouth')?.getAttribute('d'));
    }
    assert.equal(nodesById.get('ov-outfit-beanie')?.getAttribute('visibility'), 'visible');
    assert.equal(nodesById.get('ov-blush-bandaid')?.getAttribute('visibility'), 'visible');
    assert.equal(nodesById.get('ov-outfit-flannel')?.getAttribute('visibility'), 'visible');
    assert.equal(nodesById.get('ov-muka-scarf')?.getAttribute('visibility'), 'visible');
    assert.equal(nodesById.get('ov-desk-vinyl')?.getAttribute('visibility'), 'inherit');
    assert.match(nodesById.get('ov-desk-vinyl-disc')?.getAttribute('transform') || '', /rotate\(/);
    assert.ok(seenMouths.size >= 2, `expected speaking mouth modulation across frames, saw ${seenMouths.size}`);
    assert.match(host.children[0].style.transform || '', /scale\(1\.250\)/);
    assert.equal(r.hitTest({ x: 640, y: 650 }), 'nene');
    r.destroy();
  } finally {
    globalThis.document = prevDoc;
  }
});

test('Phase 8B: duo behaviors (play-muka lean+spin, late-stretch, shoulder-peek) and scaled bubbleAnchor', () => {
  const surfaces = windowSurfaces(1280, 720);
  const rng = () => 0.4;
  const brain = createBrain(rng);
  brain.forceBehavior('play-muka');
  let sawLeanSparkle = false;
  let sawSpin = false;
  for (let i = 0; i < 60; i++) {
    const f = brain.tick(
      {
        now: i * 50,
        snap: { state: 'idle', mood: 85, lockedIn: false, stats: { affection: 85, energy: 80, xp: 0, level: 1, nextLevelXp: 100 } },
        body: brain.getBody(),
        surfaces,
        bounds: { w: 1280, h: 720 },
        cursor: null,
        cursorMovedMs: 99999,
        hoverMs: 0,
        anchor: null,
        scale: 1.25,
        rng,
      },
      0.05
    );
    if (f.pose === 'lean' && f.expr === 'sparkle') sawLeanSparkle = true;
    if (f.muka.mode === 'spin') sawSpin = true;
    // Scaled bubble anchor at 1.25x sits higher above floor than 1.0x (-132 * 1.25 = -165)
    if (f.pose === 'stand') {
      assert.ok(f.pos.y - f.bubbleAnchor.y >= 160, `expected 1.25x scaled bubbleAnchor offset, got ${f.pos.y - f.bubbleAnchor.y}`);
    }
  }
  assert.equal(sawLeanSparkle, true, 'play-muka should lean down with sparkle expression');
  assert.equal(sawSpin, true, 'play-muka should request celebratory Muka spin');

  // Late-stretch starts with stretch/yawn then settles to drowsy sit
  brain.forceBehavior('late-stretch');
  let sawStretchYawn = false;
  let sawDrowsySit = false;
  for (let i = 0; i < 90; i++) {
    const f = brain.tick(
      {
        now: 5000 + i * 50,
        snap: { state: 'idle', mood: 80, lockedIn: false, stats: { affection: 80, energy: 80, xp: 0, level: 1, nextLevelXp: 100 } },
        body: brain.getBody(),
        surfaces,
        bounds: { w: 1280, h: 720 },
        cursor: null,
        cursorMovedMs: 99999,
        hoverMs: 0,
        anchor: null,
        daypart: 'late',
        rng,
      },
      0.05
    );
    if (f.pose === 'stretch' && f.expr === 'yawn') sawStretchYawn = true;
    if (f.pose === 'sit' && f.expr === 'drowsy') sawDrowsySit = true;
  }
  assert.equal(sawStretchYawn, true);
  assert.equal(sawDrowsySit, true);

  // MukaDirector shoulder-peek duo intent during sustained typing
  const director = createMukaDirector(() => 0.05);
  let sawPeek = false;
  for (let ms = 0; ms <= 25000; ms += 500) {
    const ctx = {
      now: ms,
      snap: { state: 'coding', lockedIn: true },
      body: { pos: { x: 640, y: 696 }, vel: { x: 0, y: 0 }, mode: 'ground', surfaceId: 'floor', facing: 1 },
      surfaces,
      bounds: { w: 1280, h: 720 },
      cursor: null,
      cursorMovedMs: 99999,
      hoverMs: 0,
      anchor: null,
      rng: () => 0.05,
    };
    const res = director.step(
      ctx,
      { pose: 'type', behavior: 'lock-in', pos: { x: 640, y: 696 } },
      { x: 702, y: 692 },
      ms
    );
    if (res.reason === 'shoulder-peek') {
      sawPeek = true;
      assert.equal(res.mode, 'target');
      break;
    }
  }
  assert.equal(sawPeek, true, 'expected MukaDirector shoulder-peek duo intent during sustained typing');
});

test('Phase 9: zero clothing overlap invariants across 3D glasses-half, flannel/cardigan inner hoodie, beanie, and hpNeck', () => {
  const nene = buildNene();
  const lensL = nene.root.getObjectByName('glasses_half_lens_l');
  const lensR = nene.root.getObjectByName('glasses_half_lens_r');
  assert.ok(lensL && lensR, 'glasses-half must wrap brow and lower wire in coplanar parent lens groups');
  assert.equal(lensL.children.length, 2);
  assert.equal(lensR.children.length, 2);
  assert.equal(lensL.children[0].rotation.y, 0);
  assert.equal(lensL.children[1].rotation.y, 0);

  // Flannel shrinks inner hoodie and keeps it shrunken through setSitHem(1); hides drawstrings and hpNeck
  nene.setOutfit({ head: 'cat-ears', face: 'glasses-half', outerwear: 'flannel-plaid' });
  const hoodie = nene.root.getObjectByName('nene_hoodie');
  const hpNeck = nene.root.getObjectByName('nene_hp_neck');
  assert.ok(hoodie && hpNeck);
  assert.ok(hoodie.scale.x <= 0.92, `expected shrunken inner hoodie under flannel, got ${hoodie.scale.x}`);
  assert.equal(hpNeck.visible, false, 'flannel must hide neck headphones to prevent collar clipping');
  assert.equal(nene.springs.stringL.visible, false, 'flannel must hide hoodie drawstrings');
  nene.setSitHem(1);
  assert.ok(hoodie.scale.x <= 0.92, 'setSitHem must preserve inner hoodie shrinkage under open outerwear');

  // Beanie hides hair highlight and crown cap so hair never pokes through beanie dome
  nene.setOutfit({ head: 'beanie', face: 'blush-bandaid', outerwear: 'winter-coat' });
  assert.equal(nene.root.getObjectByName('nene_hair_highlight')?.visible, false);
  nene.dispose();
});
