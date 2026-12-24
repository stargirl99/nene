import * as THREE from 'three';
import { truncateBabyLabel, type BabyActor } from '../actor/babies.ts';
import { ACTOR_BOX, type ActorFrame, type PetSnapshot, type Vec } from '../actor/types.ts';
import { createAnimator, type AnimatorHandle } from './three/animator.ts';
import type { MukaFaceExpr } from './three/face.ts';
import { addOutline, PALETTE, toon } from './three/materials.ts';
import { buildMuka, type MukaRig } from './three/muka-model.ts';
import { buildNene, type NeneRig } from './three/nene-model.ts';
import { createScene, targetFps, toWorld, type SceneHandle } from './three/scene.ts';
import type { Renderer, RendererOutfit } from './types.ts';

interface BabyRigEntry {
  rig: MukaRig;
  scroll: THREE.Group;
  scrollGeo: THREE.BufferGeometry;
  bandGeo: THREE.BufferGeometry;
}

function babyChainPoints(baby: BabyActor, t: number): Vec[] {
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

export interface ThreeRendererOptions {
  onFallback?: (reason: string) => void;
  createSceneFn?: typeof createScene;
}

export class ThreeRenderer implements Renderer {
  private host: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private sceneHandle: SceneHandle | null = null;
  private nene: NeneRig | null = null;
  private muka: MukaRig | null = null;
  private animator: AnimatorHandle | null = null;
  private babyRigs = new Map<string, BabyRigEntry>();
  private babyLabelsEl: HTMLElement | null = null;
  private babies: BabyActor[] = [];
  private babyOverflow = 0;
  private scoreboardText: string | null = null;
  private mukaOverride: { wrench?: boolean; scoreboard?: string | null } | null = null;

  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private viewW = 1280;
  private viewH = 800;
  private visible = true;
  private cursor: Vec | null = null;
  private lookTarget: Vec | null = null;
  private outfit: RendererOutfit | null = null;

  private elapsed = 0;
  private renderAccum = 1;
  private prevPos: Vec | null = null;
  private prevMukaHead: Vec | null = null;
  private hasDrawn = false;
  private fallenBack = false;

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
    }
    this.babyRigs.clear();
    this.babyLabelsEl = null;
    this.nene?.dispose();
    this.muka?.dispose();
    this.sceneHandle?.dispose();
    this.nene = null;
    this.muka = null;
    this.animator = null;
    this.sceneHandle = null;
    this.canvas = null;
    this.hasDrawn = false;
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
      this.muka = buildMuka(1);
      this.animator = createAnimator(this.nene);

      this.sceneHandle.scene.add(this.nene.root);
      this.sceneHandle.scene.add(this.muka.root);
      if (this.outfit) {
        this.nene.setOutfit(this.outfit);
        this.animator.setForcedHeadphones(Boolean(this.outfit.headphones));
      }
      this.renderAccum = 1;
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
    }
  }

  public setOutfit(outfit: RendererOutfit | null): void {
    this.outfit = outfit;
    this.nene?.setOutfit(outfit);
    this.animator?.setForcedHeadphones(Boolean(outfit?.headphones));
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
    const activeIds = new Set<string>();

    for (const baby of this.babies) {
      if (baby.phase === 'away' || baby.phase === 'home') continue;
      activeIds.add(baby.id);
      let entry = this.babyRigs.get(baby.id);
      if (!entry) {
        const rig = buildMuka(0.45);
        const scroll = new THREE.Group();
        const scrollGeo = new THREE.CylinderGeometry(2.2, 2.2, 9, 8);
        const roll = addOutline(new THREE.Mesh(scrollGeo, toon(PALETTE.cream)), 0.6);
        roll.rotation.z = Math.PI / 2;
        const bandGeo = new THREE.CylinderGeometry(2.45, 2.45, 1.8, 8);
        const band = new THREE.Mesh(bandGeo, toon(PALETTE.terracotta));
        band.rotation.z = Math.PI / 2;
        scroll.add(roll, band);
        scroll.visible = false;
        this.sceneHandle.scene.add(rig.root);
        this.sceneHandle.scene.add(scroll);
        entry = { rig, scroll, scrollGeo, bandGeo };
        this.babyRigs.set(baby.id, entry);
      }

      const pts = babyChainPoints(baby, this.elapsed);
      const expr: MukaFaceExpr =
        baby.state === 'error' ? 'dizzy' : baby.phase === 'returning' ? 'happy' : 'default';
      entry.rig.update(pts, { speed: baby.phase === 'hatch' ? 4 : 90, t: this.elapsed }, expr, {
        wrench: false,
        scoreboard: null,
        bowtie: false,
      });

      const wPos = toWorld(baby.pos);
      entry.scroll.visible = Boolean(baby.carryingScroll);
      if (baby.carryingScroll) {
        entry.scroll.position.set(wPos.x, wPos.y + 10, 52);
      }
    }

    for (const [id, entry] of this.babyRigs.entries()) {
      if (!activeIds.has(id)) {
        this.sceneHandle.scene.remove(entry.rig.root);
        this.sceneHandle.scene.remove(entry.scroll);
        entry.rig.dispose();
        entry.scrollGeo.dispose();
        entry.bandGeo.dispose();
        this.babyRigs.delete(id);
      }
    }

    if (this.babyLabelsEl) {
      this.babyLabelsEl.textContent = '';
      let lastOnScreen: BabyActor | null = null;
      for (const baby of this.babies) {
        if (baby.phase === 'away' || baby.phase === 'home') continue;
        lastOnScreen = baby;
        const pill = document.createElement('span');
        pill.className = 'baby-pill';
        pill.textContent = truncateBabyLabel(baby.label);
        pill.style.transform = `translate3d(${Math.round(baby.pos.x)}px, ${Math.round(baby.pos.y - 24)}px, 0) translateX(-50%)`;
        this.babyLabelsEl.appendChild(pill);
      }
      if (this.babyOverflow > 0 && lastOnScreen) {
        const badge = document.createElement('span');
        badge.className = 'baby-pill baby-overflow';
        badge.textContent = `+${this.babyOverflow}`;
        badge.style.transform = `translate3d(${Math.round(lastOnScreen.pos.x + 28)}px, ${Math.round(lastOnScreen.pos.y - 40)}px, 0) translateX(-50%)`;
        this.babyLabelsEl.appendChild(badge);
      }
    }
  }

  public draw(frame: ActorFrame, snap: PetSnapshot, dt: number): void {
    if (this.fallenBack || !this.visible || !this.sceneHandle || !this.nene || !this.muka || !this.animator) {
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
    const moving =
      movedDist > 0.15 ||
      mukaMovedDist > 0.4 ||
      this.babies.some((b) => b.phase !== 'away' && b.phase !== 'home') ||
      frame.pose === 'walk' ||
      frame.pose === 'run' ||
      frame.pose === 'climb' ||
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

    const wPos = toWorld(frame.pos);
    let nx = wPos.x;
    let ny = wPos.y;
    if (frame.pose === 'climb') {
      nx += frame.rotation > 0 ? -ACTOR_BOX.halfW : ACTOR_BOX.halfW;
    } else if (frame.pose === 'hang') {
      ny -= 108;
    }
    this.nene.root.position.set(nx, ny, 0);
    this.prevPos = { x: frame.pos.x, y: frame.pos.y };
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

    this.muka.update(
      frame.muka.points,
      { speed: mukaSpeed, t: this.elapsed },
      mukaExpr,
      {
        wrench: snap.state === 'running' || Boolean(this.mukaOverride?.wrench),
        scoreboard: this.scoreboardText ?? this.mukaOverride?.scoreboard ?? null,
        bowtie: this.outfit?.muka === 'muka-bowtie' || this.outfit?.muka === 'bowtie',
      }
    );

    this.syncBabies();

    this.sceneHandle.render();
  }

  public hitTest(p: Vec): 'nene' | 'muka' | null {
    if (this.fallenBack || !this.hasDrawn || !this.sceneHandle || !this.nene || !this.muka) {
      return null;
    }

    this.ndc.set((p.x / this.viewW) * 2 - 1, -(p.y / this.viewH) * 2 + 1);
    this.nene.root.updateMatrixWorld(true);
    this.raycaster.setFromCamera(this.ndc, this.sceneHandle.camera);

    if (this.muka.hasPoints()) {
      this.muka.root.updateMatrixWorld(true);
      if (this.raycaster.intersectObjects(this.muka.hitSpheres, false).length > 0) {
        return 'muka';
      }
    }
    if (this.raycaster.intersectObject(this.nene.hitCapsule, false).length > 0) {
      return 'nene';
    }
    return null;
  }

  public destroy(): void {
    this.disposeResources();
    this.host = null;
  }
}
