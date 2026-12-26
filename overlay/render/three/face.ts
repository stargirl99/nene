import * as THREE from 'three';
import type { ExprId } from '../../actor/types.ts';

export type LookStep = -2 | -1 | 0 | 1 | 2;
export type LookYStep = -1 | 0 | 1;
export type FaceExprId = ExprId | 'blink-half';
export type SpeechMouthMode = 'normal' | 'talk-a' | 'talk-o';
export type MukaFaceExpr = 'default' | 'happy' | 'dizzy' | 'sleep';

export const NENE_FACE_SIZE = 512;
export const MUKA_FACE_SIZE = 128;
const NENE_FACE_CACHE_MAX = 20;

export function clampLook(look: number): LookStep {
  const n = Math.max(-2, Math.min(2, Math.round(look)));
  return n as LookStep;
}

export function clampLookY(lookY: number): LookYStep {
  const n = Math.max(-1, Math.min(1, Math.round(lookY)));
  return n as LookYStep;
}

export function faceCacheKey(
  expr: FaceExprId,
  look: number,
  lookY = 0,
  mouthMode: SpeechMouthMode = 'normal'
): string {
  const cx = clampLook(look);
  const cy = clampLookY(lookY);
  const base = cy === 0 ? `${expr}:${cx}` : `${expr}:${cx}:${cy}`;
  return mouthMode === 'normal' ? base : `${base}:${mouthMode}`;
}

function drawEyebrows(
  ctx: CanvasRenderingContext2D,
  expr: FaceExprId,
  leftX: number,
  rightX: number,
  eyeY: number
): void {
  ctx.save();
  ctx.lineWidth = 4.6;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#2B2E40';

  const drawPair = (lStartY: number, lCtrlY: number, lEndY: number, alpha = 1) => {
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(leftX - 21, lStartY);
    ctx.quadraticCurveTo(leftX, lCtrlY, leftX + 19, lEndY);
    ctx.moveTo(rightX - 19, lEndY);
    ctx.quadraticCurveTo(rightX, lCtrlY, rightX + 21, lStartY);
    ctx.stroke();
  };

  if (expr === 'surprised' || expr === 'sparkle') {
    drawPair(eyeY - 50, eyeY - 58, eyeY - 47);
  } else if (expr === 'focused') {
    drawPair(eyeY - 38, eyeY - 41, eyeY - 31);
  } else if (expr === 'smug') {
    ctx.beginPath();
    ctx.moveTo(leftX - 21, eyeY - 36);
    ctx.quadraticCurveTo(leftX, eyeY - 41, leftX + 19, eyeY - 34);
    ctx.moveTo(rightX - 19, eyeY - 37);
    ctx.quadraticCurveTo(rightX, eyeY - 48, rightX + 21, eyeY - 43);
    ctx.stroke();
  } else if (expr === 'curious') {
    ctx.beginPath();
    ctx.moveTo(leftX - 21, eyeY - 40);
    ctx.quadraticCurveTo(leftX, eyeY - 45, leftX + 19, eyeY - 39);
    ctx.moveTo(rightX - 19, eyeY - 44);
    ctx.quadraticCurveTo(rightX, eyeY - 55, rightX + 21, eyeY - 46);
    ctx.stroke();
  } else if (expr === 'error') {
    drawPair(eyeY - 34, eyeY - 39, eyeY - 46);
  } else if (expr === 'happy') {
    drawPair(eyeY - 43, eyeY - 50, eyeY - 42);
  } else if (expr === 'sleep' || expr === 'yawn' || expr === 'drowsy') {
    drawPair(eyeY - 35, eyeY - 39, eyeY - 36, 0.8);
  } else if (expr === 'blink' || expr === 'blink-half') {
    drawPair(eyeY - 39, eyeY - 44, eyeY - 38, 0.9);
  } else {
    drawPair(eyeY - 41, eyeY - 47, eyeY - 39);
  }
  ctx.restore();
}

function drawFourPointStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.quadraticCurveTo(cx, cy, cx + r, cy);
  ctx.quadraticCurveTo(cx, cy, cx, cy + r);
  ctx.quadraticCurveTo(cx, cy, cx - r, cy);
  ctx.quadraticCurveTo(cx, cy, cx, cy - r);
  ctx.fill();
}

export function drawFace(
  ctx: CanvasRenderingContext2D,
  expr: FaceExprId,
  look: LookStep,
  lookY: LookYStep = 0,
  mouthMode: SpeechMouthMode = 'normal'
): void {
  ctx.clearRect(0, 0, NENE_FACE_SIZE, NENE_FACE_SIZE);
  ctx.save();
  ctx.scale(2, 2);

  const lookPx = clampLook(look) * 5;
  const lookPy = clampLookY(lookY) * 4.5;
  const eyeY = 122;
  const leftX = 76;
  const rightX = 180;

  // Forehead bang-shadow gradient
  const bangGrad = ctx.createLinearGradient(0, 22, 0, 86);
  bangGrad.addColorStop(0, 'rgba(202, 152, 134, 0.48)');
  bangGrad.addColorStop(0.65, 'rgba(220, 174, 158, 0.22)');
  bangGrad.addColorStop(1, 'rgba(240, 209, 192, 0)');
  ctx.fillStyle = bangGrad;
  ctx.fillRect(0, 22, 256, 66);

  // Soft radial anime cheek blush + delicate hash strokes
  const blushAlpha =
    expr === 'happy' || expr === 'error' || expr === 'sparkle'
      ? 0.8
      : expr === 'surprised' || expr === 'smug'
        ? 0.64
        : 0.52;
  const drawBlush = (cx: number, cy: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, 0.52);
    const rg = ctx.createRadialGradient(0, 0, 2, 0, 0, 24);
    rg.addColorStop(0, `rgba(223, 132, 120, ${blushAlpha})`);
    rg.addColorStop(0.6, `rgba(223, 136, 124, ${(blushAlpha * 0.55).toFixed(2)})`);
    rg.addColorStop(1, 'rgba(223, 136, 124, 0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(0, 0, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = `rgba(201, 105, 95, ${(blushAlpha * 0.58).toFixed(2)})`;
    ctx.lineWidth = 2.0;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy + 3);
    ctx.lineTo(cx - 4, cy - 4);
    ctx.moveTo(cx + 2, cy + 3);
    ctx.lineTo(cx + 6, cy - 4);
    ctx.stroke();
    ctx.restore();
  };
  drawBlush(50, 165);
  drawBlush(206, 165);

  if (expr === 'blink') {
    ctx.strokeStyle = '#181620';
    ctx.lineWidth = 8.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(leftX - 24, eyeY + 5);
    ctx.quadraticCurveTo(leftX, eyeY + 15, leftX + 24, eyeY + 5);
    ctx.moveTo(rightX - 24, eyeY + 5);
    ctx.quadraticCurveTo(rightX, eyeY + 15, rightX + 24, eyeY + 5);
    ctx.stroke();
  } else if (expr === 'happy') {
    ctx.strokeStyle = '#181620';
    ctx.lineWidth = 9.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(leftX - 24, eyeY + 10);
    ctx.quadraticCurveTo(leftX, eyeY - 20, leftX + 24, eyeY + 10);
    ctx.moveTo(rightX - 24, eyeY + 10);
    ctx.quadraticCurveTo(rightX, eyeY - 20, rightX + 24, eyeY + 10);
    ctx.stroke();
  } else if (expr === 'error') {
    ctx.strokeStyle = '#181620';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(leftX - 20, eyeY - 16);
    ctx.lineTo(leftX + 18, eyeY);
    ctx.lineTo(leftX - 20, eyeY + 16);
    ctx.moveTo(rightX + 20, eyeY - 16);
    ctx.lineTo(rightX - 18, eyeY);
    ctx.lineTo(rightX + 20, eyeY + 16);
    ctx.stroke();
  } else if (expr === 'sleep' || expr === 'yawn') {
    ctx.strokeStyle = '#181620';
    ctx.lineWidth = 8.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(leftX - 24, eyeY + 2);
    ctx.quadraticCurveTo(leftX, eyeY + 24, leftX + 24, eyeY + 2);
    ctx.moveTo(rightX - 24, eyeY + 2);
    ctx.quadraticCurveTo(rightX, eyeY + 24, rightX + 24, eyeY + 2);
    ctx.stroke();
  } else {
    const isHalfBlink = expr === 'blink-half';
    const isHalfLid = expr === 'smug' || expr === 'drowsy';
    const drawOpenEye = (cx: number, isLeft: boolean) => {
      const rx = 28;
      const ry = isHalfBlink
        ? 13
        : isHalfLid
          ? 20
          : expr === 'surprised' || expr === 'sparkle'
            ? 33
            : expr === 'focused'
              ? 27
              : 30;
      const cy = isHalfBlink ? eyeY + 9 : isHalfLid ? eyeY + 5 : eyeY;

      ctx.save();
      ctx.fillStyle = '#FFFDF9';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.clip();

      const ix = cx + lookPx;
      const iy = eyeY + (expr === 'focused' || isHalfLid ? 2 : 3) + lookPy;
      const irx = expr === 'surprised' ? 18 : 21.5;
      const iry = expr === 'surprised' ? 22 : 25.5;

      const grad = ctx.createLinearGradient(ix, iy - iry, ix, iy + iry);
      grad.addColorStop(0, '#4A2A16');
      grad.addColorStop(0.28, '#8E562C');
      grad.addColorStop(0.68, '#D2924E');
      grad.addColorStop(1, '#F7D38C');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(ix, iy, irx, iry, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 234, 184, 0.56)';
      ctx.beginPath();
      ctx.ellipse(ix, iy + iry * 0.44, irx * 0.66, iry * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(34, 22, 30, 0.24)';
      ctx.fillRect(cx - rx - 4, cy - ry - 2, rx * 2 + 8, ry * 0.46);

      ctx.fillStyle = '#231917';
      ctx.beginPath();
      ctx.ellipse(ix, iy - 1, irx * 0.48, iry * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();

      if (expr === 'sparkle') {
        ctx.fillStyle = '#FFF9E8';
        drawFourPointStar(ctx, ix - 4, iy - 6, 11.5);
        ctx.fillStyle = '#FFE099';
        drawFourPointStar(ctx, ix + 8, iy + 8, 5.5);
      } else {
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(ix - 8, iy - 10.5, 7.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFF4DE';
        ctx.beginPath();
        ctx.arc(ix + 7.5, iy + 9, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      ctx.strokeStyle = '#181620';
      ctx.lineWidth = isHalfBlink ? 8.8 : 9.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (isHalfBlink || isHalfLid) {
        ctx.moveTo(cx - 27, cy - (isHalfLid ? 8 : 2));
        ctx.quadraticCurveTo(cx, cy - ry - (isHalfLid ? 2 : 3), cx + 27, cy - (isHalfLid ? 8 : 2));
      } else if (isLeft) {
        ctx.moveTo(cx - 31, eyeY - 8);
        ctx.quadraticCurveTo(cx, eyeY - ry - 9, cx + 28, eyeY - 12);
      } else {
        ctx.moveTo(cx - 28, eyeY - 12);
        ctx.quadraticCurveTo(cx, eyeY - ry - 9, cx + 31, eyeY - 8);
      }
      ctx.stroke();

      if (!isHalfBlink) {
        ctx.strokeStyle = 'rgba(140, 110, 99, 0.72)';
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - 14, cy + ry - 1);
        ctx.quadraticCurveTo(cx, cy + ry + 3, cx + 14, cy + ry - 1);
        ctx.stroke();
      }
    };

    drawOpenEye(leftX, true);
    drawOpenEye(rightX, false);
  }

  drawEyebrows(ctx, expr, leftX, rightX, eyeY);

  ctx.fillStyle = '#BA8E7B';
  ctx.beginPath();
  ctx.arc(128, 152, 2.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#5A3932';
  ctx.lineWidth = 6.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  const canSpeakMouth =
    mouthMode !== 'normal' && expr !== 'sleep' && expr !== 'yawn' && expr !== 'error';
  if (canSpeakMouth && mouthMode === 'talk-a') {
    ctx.fillStyle = '#D67C76';
    ctx.beginPath();
    ctx.moveTo(114, 187);
    ctx.quadraticCurveTo(128, 206, 142, 187);
    ctx.quadraticCurveTo(128, 191, 114, 187);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (canSpeakMouth && mouthMode === 'talk-o') {
    ctx.fillStyle = '#D67C76';
    ctx.beginPath();
    ctx.ellipse(128, 192, 6.8, 7.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (expr === 'happy') {
    ctx.moveTo(106, 184);
    ctx.quadraticCurveTo(128, 208, 150, 184);
    ctx.stroke();
  } else if (expr === 'sparkle') {
    ctx.fillStyle = '#D67C76';
    ctx.moveTo(108, 184);
    ctx.quadraticCurveTo(128, 212, 148, 184);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (expr === 'smug') {
    ctx.moveTo(114, 190);
    ctx.quadraticCurveTo(132, 196, 148, 181);
    ctx.stroke();
  } else if (expr === 'curious') {
    ctx.fillStyle = '#D67C76';
    ctx.beginPath();
    ctx.ellipse(128, 191, 5.5, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (expr === 'drowsy') {
    ctx.moveTo(119, 190);
    ctx.quadraticCurveTo(128, 194, 137, 190);
    ctx.stroke();
  } else if (expr === 'error') {
    ctx.moveTo(106, 194);
    ctx.quadraticCurveTo(117, 182, 128, 190);
    ctx.quadraticCurveTo(139, 198, 150, 186);
    ctx.stroke();
  } else if (expr === 'surprised') {
    ctx.fillStyle = '#D67C76';
    ctx.beginPath();
    ctx.ellipse(128, 194, 8, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (expr === 'yawn') {
    ctx.save();
    ctx.fillStyle = '#8F3F3D';
    ctx.beginPath();
    ctx.ellipse(128, 195, 11, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = '#E58A84';
    ctx.beginPath();
    ctx.ellipse(128, 206, 11, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.ellipse(128, 195, 11, 14, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (expr === 'sleep') {
    ctx.moveTo(118, 188);
    ctx.quadraticCurveTo(128, 197, 138, 188);
    ctx.stroke();
  } else {
    ctx.moveTo(112, 186);
    ctx.quadraticCurveTo(128, 199, 144, 186);
    ctx.stroke();
  }

  ctx.restore();
}

export function drawMukaFace(ctx: CanvasRenderingContext2D, expr: MukaFaceExpr): void {
  ctx.clearRect(0, 0, MUKA_FACE_SIZE, MUKA_FACE_SIZE);
  ctx.save();
  ctx.scale(2, 2);

  const drawBlush = (cx: number, cy: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, 0.58);
    const rg = ctx.createRadialGradient(0, 0, 1, 0, 0, 7.2);
    rg.addColorStop(0, 'rgba(224, 132, 120, 0.85)');
    rg.addColorStop(1, 'rgba(224, 132, 120, 0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(0, 0, 7.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawBlush(13, 39);
  drawBlush(51, 39);

  if (expr === 'happy') {
    ctx.strokeStyle = '#FFF4DE';
    ctx.lineWidth = 4.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(14, 31);
    ctx.quadraticCurveTo(21, 21.5, 28, 31);
    ctx.moveTo(36, 31);
    ctx.quadraticCurveTo(43, 21.5, 50, 31);
    ctx.moveTo(25, 42);
    ctx.quadraticCurveTo(32, 49.5, 39, 42);
    ctx.stroke();
  } else if (expr === 'dizzy') {
    ctx.strokeStyle = '#FFF4DE';
    ctx.lineWidth = 3.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(15, 25);
    ctx.lineTo(26, 36);
    ctx.moveTo(26, 25);
    ctx.lineTo(15, 36);
    ctx.moveTo(38, 25);
    ctx.lineTo(49, 36);
    ctx.moveTo(49, 25);
    ctx.lineTo(38, 36);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(26, 46);
    ctx.quadraticCurveTo(32, 41, 38, 46);
    ctx.stroke();
  } else if (expr === 'sleep') {
    ctx.strokeStyle = '#F4DFC8';
    ctx.lineWidth = 3.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(15, 31);
    ctx.quadraticCurveTo(21, 38, 27, 31);
    ctx.moveTo(37, 31);
    ctx.quadraticCurveTo(43, 38, 49, 31);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#18151C';
    ctx.beginPath();
    ctx.arc(21, 30, 6.2, 0, Math.PI * 2);
    ctx.arc(43, 30, 6.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFF7EB';
    ctx.beginPath();
    ctx.arc(18.8, 27.6, 2.3, 0, Math.PI * 2);
    ctx.arc(40.8, 27.6, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFE7C2';
    ctx.beginPath();
    ctx.arc(23.2, 32.4, 1.1, 0, Math.PI * 2);
    ctx.arc(45.2, 32.4, 1.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#F4DFC8';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(26, 42);
    ctx.quadraticCurveTo(32, 48.5, 38, 42);
    ctx.stroke();
  }

  ctx.restore();
}

function createCurvedDecalGeometry(
  width: number,
  height: number,
  radiusX: number,
  radiusY: number,
  radiusZ: number
): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(width, height, 16, 16);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const theta = x / radiusX;
    const phi = y / radiusY;
    const vx = radiusX * Math.cos(phi) * Math.sin(theta);
    const vy = radiusY * Math.sin(phi);
    const vz = radiusZ * Math.cos(phi) * Math.cos(theta);
    pos.setXYZ(i, vx, vy, vz);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function makeCanvasTexture(size: number, paint: (ctx: CanvasRenderingContext2D) => void): THREE.Texture {
  if (typeof document === 'undefined') {
    const dt = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
    dt.anisotropy = 4;
    return dt;
  }
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) paint(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export interface FaceDecalHandle {
  mesh: THREE.Mesh;
  set(expr: FaceExprId, look: number, lookY?: number, mouthMode?: SpeechMouthMode): void;
  cacheSize(): number;
  dispose(): void;
}

export function createFaceDecal(options?: {
  createTexture?: (
    expr: FaceExprId,
    look: LookStep,
    lookY: LookYStep,
    mouthMode: SpeechMouthMode
  ) => THREE.Texture;
}): FaceDecalHandle {
  const geo = createCurvedDecalGeometry(54, 48, 34.8, 34.8 * 0.95, 34.8 * 0.92);
  const mat = new THREE.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    alphaTest: 0.01,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'nene_face_decal';
  mesh.renderOrder = 2;

  const cache = new Map<string, THREE.Texture>();
  let currentKey = '';
  const factory =
    options?.createTexture ??
    ((expr: FaceExprId, look: LookStep, lookY: LookYStep, mouthMode: SpeechMouthMode) =>
      makeCanvasTexture(NENE_FACE_SIZE, (ctx) => drawFace(ctx, expr, look, lookY, mouthMode)));

  function set(
    expr: FaceExprId,
    look: number,
    lookY = 0,
    mouthMode: SpeechMouthMode = 'normal'
  ): void {
    const cx = clampLook(look);
    const cy = clampLookY(lookY);
    const key = faceCacheKey(expr, cx, cy, mouthMode);
    if (key === currentKey) return;
    currentKey = key;

    let tex = cache.get(key);
    if (tex) {
      // Refresh LRU position
      cache.delete(key);
      cache.set(key, tex);
    } else {
      tex = factory(expr, cx, cy, mouthMode);
      cache.set(key, tex);
      if (cache.size > NENE_FACE_CACHE_MAX) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined && oldestKey !== key) {
          cache.get(oldestKey)?.dispose();
          cache.delete(oldestKey);
        }
      }
    }
    mat.map = tex;
    mat.needsUpdate = true;
  }

  set('default', 0, 0);

  return {
    mesh,
    set,
    cacheSize: () => cache.size,
    dispose() {
      for (const tex of cache.values()) tex.dispose();
      cache.clear();
      geo.dispose();
      mat.dispose();
    },
  };
}

export interface MukaFaceDecalHandle {
  mesh: THREE.Mesh;
  set(expr: MukaFaceExpr): void;
  cacheSize(): number;
  dispose(): void;
}

// Shared across main Muka and all Baby Mukas to eliminate per-baby canvas texture churn.
let sharedMukaFaceGeo: THREE.PlaneGeometry | null = null;
const sharedMukaTextures = new Map<MukaFaceExpr, THREE.Texture>();
let sharedMukaRefs = 0;

export function createMukaFaceDecal(options?: {
  createTexture?: (expr: MukaFaceExpr) => THREE.Texture;
}): MukaFaceDecalHandle {
  const useShared = !options?.createTexture;
  const geo = useShared
    ? (sharedMukaFaceGeo ?? (sharedMukaFaceGeo = createCurvedDecalGeometry(14, 14, 9.7, 9.7, 9.7)))
    : createCurvedDecalGeometry(14, 14, 9.7, 9.7, 9.7);
  if (useShared) sharedMukaRefs++;

  const mat = new THREE.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    alphaTest: 0.01,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'muka_face_decal';
  mesh.renderOrder = 2;

  const localCache = useShared ? sharedMukaTextures : new Map<MukaFaceExpr, THREE.Texture>();
  let currentKey = '';
  const factory =
    options?.createTexture ??
    ((expr: MukaFaceExpr) => makeCanvasTexture(MUKA_FACE_SIZE, (ctx) => drawMukaFace(ctx, expr)));

  function set(expr: MukaFaceExpr): void {
    if (expr === currentKey) return;
    currentKey = expr;
    let tex = localCache.get(expr);
    if (!tex) {
      tex = factory(expr);
      localCache.set(expr, tex);
    }
    mat.map = tex;
    mat.needsUpdate = true;
  }

  set('default');

  return {
    mesh,
    set,
    cacheSize: () => localCache.size,
    dispose() {
      mat.dispose();
      if (useShared) {
        sharedMukaRefs = Math.max(0, sharedMukaRefs - 1);
        if (sharedMukaRefs === 0) {
          for (const tex of sharedMukaTextures.values()) tex.dispose();
          sharedMukaTextures.clear();
          sharedMukaFaceGeo?.dispose();
          sharedMukaFaceGeo = null;
        }
      } else {
        for (const tex of localCache.values()) tex.dispose();
        localCache.clear();
        geo.dispose();
      }
    },
  };
}
