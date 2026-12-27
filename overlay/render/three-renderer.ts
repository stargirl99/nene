import * as THREE from 'three';
import { hitTestBabyList, truncateBabyLabel, type BabyActor } from '../actor/babies.ts';
import { ACTOR_BOX, type ActorFrame, type PetSnapshot, type Vec } from '../actor/types.ts';
import { createAnimator, type AnimatorHandle } from './three/animator.ts';
import type { MukaFaceExpr } from './three/face.ts';
import { addOutline, PALETTE, toon } from './three/materials.ts';
import { buildMuka, type MukaRig } from './three/muka-model.ts';
import { buildNene, type NeneRig } from './three/nene-model.ts';
import { createScene, targetFps, toWorld, type SceneHandle, type ScissorRect } from './three/scene.ts';
import type { Renderer, RendererOutfit } from './types.ts';

interface BabyRigEntry {
  rig: MukaRig;
  scroll: THREE.Group;
  scrollGeo: THREE.BufferGeometry;
  bandGeo: THREE.BufferGeometry;
  bandMat: THREE.MeshToonMaterial;
  lastBandColor: string;
}

function babyChainPoints(baby: BabyActor, t: number): Vec[] {
  if (Array.isArray(baby.points) && baby.points.length >= 7) {
    return baby.points;
  }
  const pts: Vec[] = [];
  const step = 4.6;
  const dir = baby.facing >= 0 ? -1 : 1;
  for (let i = 0; i < 7; i++) {
    const wiggle = Math.sin(t * 10 - i * 0.85) * (i === 0 ? 0 : 1.6);
    pts.push({
      x: baby.pos.x + dir * i * step,
      y: baby.pos.y + wiggle,
    });
  }
  return pts;
}

// Normalize 3D Nene's ~132px base height down to 2D SVG's ~110px visual height via an outer anchor.
const BASE_3D_SCALE = 0.84;

export interface ThreeRendererOptions {
  onFallback?: (reason: string) => void;
  createSceneFn?: typeof createScene;
}

export class ThreeRenderer implements Renderer {
  private host: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private sceneHandle: SceneHandle | null = null;
  private neneAnchor: THREE.Group | null = null;
  private nene: NeneRig | null = null;
  private muka: MukaRig | null = null;
  private animator: AnimatorHandle | null = null;
  private babyRigs = new Map<string, BabyRigEntry>();
  private babyLabelsEl: HTMLElement | null = null;
  private babyPillPool = new Map<string, HTMLSpanElement>();
  private overflowPillEl: HTMLSpanElement | null = null;
  private babies: BabyActor[] = [];
  private babyOverflow = 0;
  private scoreboardText: string | null = null;
  private mukaOverride: { wrench?: boolean; scoreboard?: string | null } | null = null;

  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private viewW = 1280;
  private viewH = 800;
  private visible = true;
  private speaking = false;
  private avatarScale = 1;
  private cursor: Vec | null = null;
  private lookTarget: Vec | null = null;
  private outfit: RendererOutfit | null = null;

  private elapsed = 0;
  private renderAccum = 1;
  private prevPos: Vec | null = null;
  private prevMukaHead: Vec | null = null;
  private smoothOffsetX = 0;
  private smoothOffsetY = 0;
  private smoothVisualX = 0;
  private hasDrawn = false;
  private fallenBack = false;
  private lastNenePos: Vec = { x: 0, y: 0 };
  private lastMukaPts: Vec[] = [];
  private prevScissor: ScissorRect | null = null;
  private forceFullClear = true;
  private lastBehavior = '';

  private onFallback?: (reason: string) => void;
  private createSceneFn: typeof createScene;
  private handleContextLost: ((e: Event) => void) | null = null;

  constructor(options: ThreeRendererOptions = {}) {
    this.onFallback = options.onFallback;
    this.createSceneFn = options.createSceneFn ?? createScene;
  }

  private disposeResources(): void {
    if (this.canvas && this.handleContextLost) {
      this.canvas.removeEventListener('webglcontextlost', this.handleContextLost, false);
      this.handleContextLost = null;
    }
    for (const entry of this.babyRigs.values()) {
      entry.rig.dispose();
      entry.scrollGeo.dispose();
      entry.bandGeo.dispose();
      entry.bandMat.dispose();
    }
    this.babyRigs.clear();
    this.babyPillPool.clear();
    this.overflowPillEl = null;
    this.babyLabelsEl = null;
    this.nene?.dispose();
    this.muka?.dispose();
    this.sceneHandle?.dispose();
    this.neneAnchor = null;
    this.nene = null;
    this.muka = null;
    this.animator = null;
    this.sceneHandle = null;
    this.canvas = null;
    this.hasDrawn = false;
    this.smoothOffsetX = 0;
    this.smoothOffsetY = 0;
    this.prevScissor = null;
    this.forceFullClear = true;
    if (this.host) {
      this.host.innerHTML = '';
    }
  }

  private triggerFallback(reason: string): void {
    if (this.fallenBack) return;
    this.fallenBack = true;
    this.disposeResources();
    this.onFallback?.(reason);
  }

  public mount(el: HTMLElement): void {
    this.fallenBack = false;
    this.host = el;
    el.innerHTML = '';

    const doc = el.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) {
      this.triggerFallback('no-document');
      return;
    }

    const canvas = doc.createElement('canvas') as HTMLCanvasElement;
    canvas.className = 'three-stage-canvas';
    const labels = doc.createElement('div');
    labels.className = 'baby-labels-layer';
    el.append(canvas, labels);
    this.canvas = canvas;
    this.babyLabelsEl = labels;

    this.handleContextLost = (e: Event) => {
      e.preventDefault();
      this.triggerFallback('webglcontextlost');
    };
    canvas.addEventListener('webglcontextlost', this.handleContextLost, false);

    try {
      this.sceneHandle = this.createSceneFn(canvas, { w: this.viewW, h: this.viewH });
      this.nene = buildNene();
      this.neneAnchor = new THREE.Group();
      this.neneAnchor.name = 'nene_anchor';
      this.neneAnchor.scale.setScalar(BASE_3D_SCALE * this.avatarScale);
      this.neneAnchor.add(this.nene.root);
      this.muka = buildMuka(this.avatarScale);
      this.animator = createAnimator(this.nene);
      this.animator.setSpeaking(this.speaking);
      this.animator.setAvatarScale(this.avatarScale);

      this.sceneHandle.scene.add(this.neneAnchor);
      this.sceneHandle.scene.add(this.muka.root);
      if (this.outfit) {
        this.nene.setOutfit(this.outfit);
        this.muka.setSkin(this.outfit.mukaSkin ?? null);
        this.animator.setForcedHeadphones(Boolean(this.outfit.headphones));
      }
      this.renderAccum = 1;
      this.forceFullClear = true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.triggerFallback(msg || 'webgl-init-failed');
    }
  }

  public resize(w: number, h: number): void {
    this.viewW = Math.max(1, w);
    this.viewH = Math.max(1, h);
    if (this.sceneHandle && !this.fallenBack) {
      this.sceneHandle.resize(this.viewW, this.viewH);
      this.renderAccum = 1;
      this.forceFullClear = true;
    }
  }

  public setOpacity(alpha: number): void {
    if (!this.canvas) return;
    this.canvas.style.transition = 'opacity 180ms ease';
    this.canvas.style.opacity = String(Math.max(0, Math.min(1, alpha)));
  }

  public triggerSquish(amount: number): void {
    this.animator?.triggerSquish(amount);
  }

  public setCursor(p: Vec | null): void {
    this.cursor = p;
  }

  public setLookTarget(p: Vec | null): void {
    this.lookTarget = p;
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    if (visible) {
      this.renderAccum = 1;
      this.forceFullClear = true;
    }
  }

  public setSpeaking(speaking: boolean): void {
    const next = Boolean(speaking);
    if (next === this.speaking) return;
    this.speaking = next;
    this.animator?.setSpeaking(next);
    this.forceFullClear = true;
  }

  public setScale(scale: number): void {
    const clamped = Number.isFinite(scale) ? Math.max(0.75, Math.min(1.25, scale)) : 1;
    if (Math.abs(clamped - this.avatarScale) < 1e-4) return;
    this.avatarScale = clamped;
    this.neneAnchor?.scale.setScalar(BASE_3D_SCALE * clamped);
    this.animator?.setAvatarScale(clamped);
    if (this.sceneHandle && this.muka) {
      this.sceneHandle.scene.remove(this.muka.root);
      this.muka.dispose();
      this.muka = buildMuka(clamped);
      this.muka.setSkin(this.outfit?.mukaSkin ?? null);
      this.sceneHandle.scene.add(this.muka.root);
    }
    this.renderAccum = 1;
    this.forceFullClear = true;
  }

  public setOutfit(outfit: RendererOutfit | null): void {
    this.outfit = outfit;
    this.nene?.setOutfit(outfit);
    this.muka?.setSkin(outfit?.mukaSkin ?? null);
    for (const entry of this.babyRigs.values()) {
      entry.rig.setSkin(outfit?.mukaSkin ?? null);
    }
    this.animator?.setForcedHeadphones(Boolean(outfit?.headphones));
    this.forceFullClear = true;
  }

  public setScoreboard(text: string | null): void {
    this.scoreboardText = text || null;
  }

  public setMukaOverride(o: { wrench?: boolean; scoreboard?: string | null } | null): void {
    this.mukaOverride = o;
  }

  public setBabies(babies: BabyActor[], overflow: number): void {
    this.babies = Array.isArray(babies) ? babies.slice(0, 6) : [];
    this.babyOverflow = Math.max(0, Math.floor(overflow || 0));
  }

  private syncBabies(): void {
    if (!this.sceneHandle) return;
    if (this.babies.length === 0 && this.babyRigs.size === 0 && this.babyPillPool.size === 0) {
      if (this.overflowPillEl) this.overflowPillEl.style.display = 'none';
      return;
    }

    const activeIds = new Set<string>();
    const doc =
      this.babyLabelsEl?.ownerDocument ||
      this.host?.ownerDocument ||
      (typeof document !== 'undefined' ? document : null);

    let lastOnScreen: BabyActor | null = null;
    for (const baby of this.babies) {
      if (baby.phase === 'away' || baby.phase === 'home' || baby.phase === 'done') continue;
      activeIds.add(baby.id);
      lastOnScreen = baby;

      let entry = this.babyRigs.get(baby.id);
      if (!entry) {
        const rig = buildMuka(0.45);
        rig.setSkin(this.outfit?.mukaSkin ?? null);
        const scroll = new THREE.Group();
        const scrollGeo = new THREE.CylinderGeometry(2.2, 2.2, 9, 8);
        const roll = addOutline(new THREE.Mesh(scrollGeo, toon(PALETTE.cream)), 0.6);
        roll.rotation.z = Math.PI / 2;
        const bandGeo = new THREE.CylinderGeometry(2.45, 2.45, 2.2, 8);
        const bandMat = toon(PALETTE.sage, {});
        const band = new THREE.Mesh(bandGeo, bandMat);
        band.rotation.z = Math.PI / 2;
        scroll.add(roll, band);
        scroll.visible = false;
        this.sceneHandle.scene.add(rig.root);
        this.sceneHandle.scene.add(scroll);
        entry = { rig, scroll, scrollGeo, bandGeo, bandMat, lastBandColor: PALETTE.sage };
        this.babyRigs.set(baby.id, entry);
      }

      const pts = babyChainPoints(baby, this.elapsed);
      const isSleeping = baby.workerStatus === 'waiting' || baby.state === 'sleeping';
      const expr: MukaFaceExpr =
        baby.state === 'error' || baby.resultStatus === 'error'
          ? 'dizzy'
          : isSleeping
            ? 'sleep'
            : baby.phase === 'returning' || baby.phase === 'handoff' || baby.state === 'celebrating'
              ? 'happy'
              : 'default';
      const speed =
        baby.phase === 'hatch' || isSleeping
          ? 4
          : baby.phase === 'working'
            ? baby.state === 'coding' || baby.state === 'running'
              ? 70
              : 32
            : 95;

      entry.rig.update(
        pts,
        { speed, t: this.elapsed, mode: isSleeping ? 'curl' : 'follow' },
        expr,
        {
          wrench: baby.state === 'running',
          scoreboard: null,
          bowtie: false,
          accentColor: baby.kind === 'swarm' ? baby.accentColor : null,
          hatching: baby.phase === 'hatch',
        }
      );

      const wPos = toWorld(baby.pos);
      const showScroll = Boolean(baby.carryingScroll || baby.phase === 'handoff');
      entry.scroll.visible = showScroll;
      if (showScroll) {
        const bandColor = baby.resultStatus === 'error' ? PALETTE.rose : PALETTE.sage;
        if (bandColor !== entry.lastBandColor) {
          entry.lastBandColor = bandColor;
          entry.bandMat.color.set(bandColor);
        }
        entry.scroll.position.set(wPos.x, wPos.y + 10, 52);
      }

      if (this.babyLabelsEl && doc) {
        let pill = this.babyPillPool.get(baby.id);
        if (!pill) {
          pill = doc.createElement('span') as HTMLSpanElement;
          pill.className = 'baby-pill';
          if (pill.dataset) pill.dataset.babyId = baby.id;
          this.babyLabelsEl.appendChild(pill);
          this.babyPillPool.set(baby.id, pill);
        }
        const badgePrefix = baby.kind === 'swarm' && baby.roleBadge ? `${baby.roleBadge} · ` : '';
        const label = `${badgePrefix}${truncateBabyLabel(baby.label, 14)}`;
        if (pill.textContent !== label) {
          pill.textContent = label;
        }
        if (baby.accentColor && pill.style.borderLeftColor !== baby.accentColor) {
          pill.style.borderLeft = `3px solid ${baby.accentColor}`;
        }
        if (pill.dataset) pill.dataset.state = baby.state || 'working';
        pill.style.transform = `translate3d(${Math.round(baby.pos.x)}px, ${Math.round(baby.pos.y - 24)}px, 0) translateX(-50%)`;
      }
    }

    for (const [id, entry] of this.babyRigs.entries()) {
      if (!activeIds.has(id)) {
        this.sceneHandle.scene.remove(entry.rig.root);
        this.sceneHandle.scene.remove(entry.scroll);
        entry.rig.dispose();
        entry.scrollGeo.dispose();
        entry.bandGeo.dispose();
        entry.bandMat.dispose();
        this.babyRigs.delete(id);
      }
    }

    for (const [id, pill] of this.babyPillPool.entries()) {
      if (!activeIds.has(id)) {
        pill.remove();
        this.babyPillPool.delete(id);
      }
    }

    if (this.babyLabelsEl && doc) {
      if (this.babyOverflow > 0 && lastOnScreen) {
        if (!this.overflowPillEl) {
          this.overflowPillEl = doc.createElement('span') as HTMLSpanElement;
          this.overflowPillEl.className = 'baby-pill baby-overflow';
          this.babyLabelsEl.appendChild(this.overflowPillEl);
        }
        const txt = `+${this.babyOverflow}`;
        if (this.overflowPillEl.textContent !== txt) {
          this.overflowPillEl.textContent = txt;
        }
        this.overflowPillEl.style.display = '';
        this.overflowPillEl.style.transform = `translate3d(${Math.round(lastOnScreen.pos.x + 28)}px, ${Math.round(lastOnScreen.pos.y - 40)}px, 0) translateX(-50%)`;
      } else if (this.overflowPillEl) {
        this.overflowPillEl.style.display = 'none';
      }
    }
  }

  private computeDirtyScissor(
    neneX: number,
    frameY: number,
    visualY: number,
    mukaPts: Vec[],
    rotation = 0
  ): ScissorRect {
    const s = this.avatarScale;
    const rotated = Math.abs(rotation) > 20;
    const padX = (rotated ? 165 : 115) * s;
    const padBot = (rotated ? 165 : 46) * s;
    let minX = neneX - padX;
    let maxX = neneX + padX;
    // Union anchor frameY and offset visualY so ceiling-hanging or upside-down crawling Nene is never clipped.
    let minY = Math.min(frameY, visualY) - 175 * s;
    let maxY = Math.max(frameY, visualY) + padBot;

    if (Array.isArray(mukaPts)) {
      const mx = 42 * s;
      const myTop = 48 * s;
      const myBot = 32 * s;
      for (let i = 0; i < mukaPts.length; i++) {
        const pt = mukaPts[i];
        if (pt.x - mx < minX) minX = pt.x - mx;
        if (pt.x + mx > maxX) maxX = pt.x + mx;
        if (pt.y - myTop < minY) minY = pt.y - myTop;
        if (pt.y + myBot > maxY) maxY = pt.y + myBot;
      }
    }
    for (let i = 0; i < this.babies.length; i++) {
      const b = this.babies[i];
      if (b.phase === 'away' || b.phase === 'home' || b.phase === 'done') continue;
      if (b.pos.x - 52 < minX) minX = b.pos.x - 52;
      if (b.pos.x + 52 > maxX) maxX = b.pos.x + 52;
      if (b.pos.y - 36 < minY) minY = b.pos.y - 36;
      if (b.pos.y + 24 > maxY) maxY = b.pos.y + 24;
    }

    minX = Math.max(0, minX);
    minY = Math.max(0, minY);
    maxX = Math.min(this.viewW, maxX);
    maxY = Math.min(this.viewH, maxY);

    const cur: ScissorRect = { x: minX, y: minY, w: Math.max(0, maxX - minX), h: Math.max(0, maxY - minY) };
    if (!this.prevScissor) {
      this.prevScissor = cur;
      return cur;
    }
    const uMinX = Math.min(cur.x, this.prevScissor.x);
    const uMinY = Math.min(cur.y, this.prevScissor.y);
    const uMaxX = Math.max(cur.x + cur.w, this.prevScissor.x + this.prevScissor.w);
    const uMaxY = Math.max(cur.y + cur.h, this.prevScissor.y + this.prevScissor.h);
    this.prevScissor = cur;
    return { x: uMinX, y: uMinY, w: uMaxX - uMinX, h: uMaxY - uMinY };
  }

  public draw(frame: ActorFrame, snap: PetSnapshot, dt: number): void {
    if (
      this.fallenBack ||
      !this.visible ||
      !this.sceneHandle ||
      !this.neneAnchor ||
      !this.nene ||
      !this.muka ||
      !this.animator
    ) {
      return;
    }

    const safeDt = Math.min(0.05, Math.max(0, dt));
    const movedDist = this.prevPos
      ? Math.hypot(frame.pos.x - this.prevPos.x, frame.pos.y - this.prevPos.y)
      : 0;
    const headPtNow = frame.muka.points[0] || frame.pos;
    const mukaMovedDist = this.prevMukaHead
      ? Math.hypot(headPtNow.x - this.prevMukaHead.x, headPtNow.y - this.prevMukaHead.y)
      : 0;
    const isTransfer = frame.behavior === 'transfer';
    const deskVinylActive =
      this.outfit?.desk === 'desk-vinyl' &&
      !['climb', 'crawl', 'wall-slide', 'hang', 'jump', 'vault', 'fall', 'held', 'walk', 'run', 'peek'].includes(frame.pose) &&
      !isTransfer;
    const moving =
      isTransfer ||
      this.speaking ||
      deskVinylActive ||
      movedDist > 0.15 ||
      mukaMovedDist > 0.4 ||
      this.babies.some((b) => b.phase !== 'away' && b.phase !== 'home' && b.phase !== 'done') ||
      frame.pose === 'walk' ||
      frame.pose === 'run' ||
      frame.pose === 'climb' ||
      frame.pose === 'crawl' ||
      frame.pose === 'wall-slide' ||
      frame.pose === 'jump' ||
      frame.pose === 'vault' ||
      frame.pose === 'fall' ||
      frame.pose === 'land' ||
      frame.pose === 'cheer' ||
      frame.pose === 'flustered' ||
      frame.pose === 'knock' ||
      frame.pose === 'hang' ||
      frame.pose === 'sit-ledge';

    const fps = targetFps({
      visible: this.visible,
      lockedIn: Boolean(snap.lockedIn),
      interacting: frame.pose === 'held',
      moving,
      settling: this.animator.isSettling(),
    });
    if (fps === 0) return;

    this.elapsed += safeDt;
    this.renderAccum += safeDt;
    const interval = 1 / fps;
    if (this.renderAccum < interval) {
      return;
    }
    const renderDt = Math.min(0.1, this.renderAccum);
    this.renderAccum %= interval;

    // Smooth climb/hang offsets (calibrated to BASE_3D_SCALE * avatarScale) and peek slide-in/out.
    const s = this.avatarScale;
    const targetOffsetX =
      frame.pose === 'climb'
        ? (frame.rotation > 0 ? -ACTOR_BOX.halfW : ACTOR_BOX.halfW) * 0.72 * s
        : 0;
    const targetOffsetY = frame.pose === 'hang' ? -108 * s : 0;

    if (isTransfer && this.lastBehavior !== 'transfer') {
      this.forceFullClear = true;
    }
    this.lastBehavior = frame.behavior;

    if (!this.hasDrawn || isTransfer || (movedDist > 90 && frame.pose !== 'peek')) {
      this.smoothOffsetX = targetOffsetX;
      this.smoothOffsetY = targetOffsetY;
      this.smoothVisualX = frame.pos.x;
    } else {
      const offLerp = 1 - Math.exp(-renderDt / 0.045);
      this.smoothOffsetX += (targetOffsetX - this.smoothOffsetX) * offLerp;
      this.smoothOffsetY += (targetOffsetY - this.smoothOffsetY) * offLerp;
      if (frame.pose === 'peek' || Math.abs(frame.pos.x - this.smoothVisualX) > 40) {
        const peekLerp = 1 - Math.exp(-renderDt / 0.07);
        this.smoothVisualX += (frame.pos.x - this.smoothVisualX) * peekLerp;
      } else {
        this.smoothVisualX = frame.pos.x;
      }
    }

    const wPos = toWorld({ x: this.smoothVisualX, y: frame.pos.y });
    this.neneAnchor.position.set(wPos.x + this.smoothOffsetX, wPos.y + this.smoothOffsetY, 0);
    this.prevPos = { x: frame.pos.x, y: frame.pos.y };
    this.lastNenePos = { x: this.smoothVisualX + this.smoothOffsetX, y: frame.pos.y - this.smoothOffsetY };
    this.lastMukaPts = frame.muka.points;
    this.hasDrawn = true;

    const headPt = frame.muka.points[0] || frame.pos;
    const mukaSpeed =
      this.prevMukaHead && renderDt > 1e-4
        ? Math.hypot(headPt.x - this.prevMukaHead.x, headPt.y - this.prevMukaHead.y) / renderDt
        : 0;
    this.prevMukaHead = { x: headPt.x, y: headPt.y };

    this.animator.apply(frame, snap, renderDt, this.lookTarget ?? this.cursor);

    const mMode = frame.muka.mode;
    const mukaExpr: MukaFaceExpr =
      mMode === 'nudge'
        ? 'default'
        : snap.state === 'celebrating' || mMode === 'scurry' || mMode === 'spin' || mMode === 'target'
          ? 'happy'
          : snap.state === 'error'
            ? 'dizzy'
            : snap.state === 'sleeping'
              ? 'sleep'
              : 'default';

    const mukaAcc = this.outfit?.muka;
    const hat: 'crown' | 'beanie' | null =
      mukaAcc === 'muka-crown' ? 'crown' : mukaAcc === 'muka-beanie' ? 'beanie' : null;

    this.muka.update(
      frame.muka.points,
      { speed: mukaSpeed, t: this.elapsed, mode: mMode },
      mukaExpr,
      {
        wrench: snap.state === 'running' || Boolean(this.mukaOverride?.wrench),
        scoreboard: this.scoreboardText ?? this.mukaOverride?.scoreboard ?? null,
        bowtie: mukaAcc === 'muka-bowtie' || mukaAcc === 'bowtie',
        scarf: mukaAcc === 'muka-scarf',
        hat,
      }
    );

    this.syncBabies();

    const scissor = this.forceFullClear
      ? null
      : this.computeDirtyScissor(
          this.lastNenePos.x,
          frame.pos.y,
          this.lastNenePos.y,
          frame.muka.points,
          frame.rotation
        );
    this.forceFullClear = false;
    this.sceneHandle.render(scissor);
  }

  public hitTestBaby(x: number, y: number): string | null {
    if (this.fallenBack || !this.visible) return null;
    return hitTestBabyList(this.babies, x, y);
  }

  public hitTest(p: Vec): 'nene' | 'muka' | null {
    if (
      this.fallenBack ||
      !this.hasDrawn ||
      !this.sceneHandle ||
      !this.neneAnchor ||
      !this.nene ||
      !this.muka
    ) {
      return null;
    }

    const s = this.avatarScale;
    // Coarse analytical fast-reject skips expensive updateMatrixWorld + Raycaster on 95%+ of empty screen cursor moves.
    let nearMuka = false;
    if (this.muka.hasPoints() && this.lastMukaPts.length > 0) {
      const mr = 22 * s;
      for (let i = 0; i < this.lastMukaPts.length; i++) {
        const pt = this.lastMukaPts[i];
        if (Math.abs(p.x - pt.x) <= mr && Math.abs(p.y - pt.y) <= mr) {
          nearMuka = true;
          break;
        }
      }
    }
    const nearNene =
      Math.abs(p.x - this.lastNenePos.x) <= 140 * s &&
      p.y >= this.lastNenePos.y - 165 * s &&
      p.y <= this.lastNenePos.y + 165 * s;
    if (!nearMuka && !nearNene) {
      return null;
    }

    this.ndc.set((p.x / this.viewW) * 2 - 1, -(p.y / this.viewH) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.sceneHandle.camera);

    if (nearMuka && this.muka.hasPoints()) {
      this.muka.root.updateMatrixWorld(true);
      if (this.raycaster.intersectObjects(this.muka.hitSpheres, false).length > 0) {
        return 'muka';
      }
    }
    if (nearNene) {
      this.neneAnchor.updateMatrixWorld(true);
      if (this.raycaster.intersectObject(this.nene.hitCapsule, false).length > 0) {
        return 'nene';
      }
    }
    return null;
  }

  public destroy(): void {
    this.babies = [];
    this.disposeResources();
    this.host = null;
  }
}
