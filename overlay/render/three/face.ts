import * as THREE from 'three';
import type { ExprId } from '../../actor/types.ts';

export type LookStep = -2 | -1 | 0 | 1 | 2;
export type LookYStep = -1 | 0 | 1;
export type FaceExprId = ExprId | 'blink-half';
export type MukaFaceExpr = 'default' | 'happy' | 'dizzy' | 'sleep';

export const NENE_FACE_SIZE = 512;
export const MUKA_FACE_SIZE = 128;

export function clampLook(look: number): LookStep {
  const n = Math.max(-2, Math.min(2, Math.round(look)));
  return n as LookStep;
}

export function clampLookY(lookY: number): LookYStep {
  const n = Math.max(-1, Math.min(1, Math.round(lookY)));
  return n as LookYStep;
}

export function faceCacheKey(expr: FaceExprId, look: number, lookY = 0): string {
  const cx = clampLook(look);
  const cy = clampLookY(lookY);
  return cy === 0 ? `${expr}:${cx}` : `${expr}:${cx}:${cy}`;
}

function drawEyebrows(ctx: CanvasRenderingContext2D, expr: FaceExprId, leftX: number, rightX: number, eyeY: number): void {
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

  if (expr === 'surprised') {
    drawPair(eyeY - 50, eyeY - 57, eyeY - 47);
  } else if (expr === 'focused') {
    drawPair(eyeY - 38, eyeY - 41, eyeY - 31);
  } else if (expr === 'error') {
    drawPair(eyeY - 34, eyeY - 39, eyeY - 46);
  } else if (expr === 'happy') {
    drawPair(eyeY - 43, eyeY - 50, eyeY - 42);
  } else if (expr === 'sleep' || expr === 'yawn') {
    drawPair(eyeY - 36, eyeY - 40, eyeY - 37, 0.78);
  } else if (expr === 'blink' || expr === 'blink-half') {
    drawPair(eyeY - 39, eyeY - 44, eyeY - 38, 0.9);
  } else {
    drawPair(eyeY - 41, eyeY - 47, eyeY - 39);
  }
  ctx.restore();
}

export function drawFace(
  ctx: CanvasRenderingContext2D,
  expr: FaceExprId,
  look: LookStep,
  lookY: LookYStep = 0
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
  const blushAlpha = expr === 'happy' || expr === 'error' ? 0.76 : expr === 'surprised' ? 0.64 : 0.52;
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

  // Eyes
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
    const drawOpenEye = (cx: number, isLeft: boolean) => {
      const rx = 28;
      const ry = isHalfBlink ? 13 : expr === 'surprised' ? 33 : expr === 'focused' ? 27 : 30;
      const cy = isHalfBlink ? eyeY + 9 : eyeY;

      ctx.save();
      // Sclera
      ctx.fillStyle = '#FFFDF9';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Clip iris inside sclera
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.clip();

      const ix = cx + lookPx;
      const iy = eyeY + (expr === 'focused' ? 2 : 3) + lookPy;
      const irx = expr === 'surprised' ? 18 : 21.5;
      const iry = expr === 'surprised' ? 22 : 25.5;

      // 4-stop warm amber iris gradient
      const grad = ctx.createLinearGradient(ix, iy - iry, ix, iy + iry);
      grad.addColorStop(0, '#4A2A16');
      grad.addColorStop(0.28, '#8E562C');
      grad.addColorStop(0.68, '#D2924E');
      grad.addColorStop(1, '#F7D38C');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(ix, iy, irx, iry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Warm bottom iris crescent glow
      ctx.fillStyle = 'rgba(255, 234, 184, 0.52)';
      ctx.beginPath();
      ctx.ellipse(ix, iy + iry * 0.44, irx * 0.66, iry * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();

      // Upper lid cast shadow across top of sclera and iris
      ctx.fillStyle = 'rgba(34, 22, 30, 0.24)';
      ctx.fillRect(cx - rx - 4, cy - ry - 2, rx * 2 + 8, ry * 0.46);

      // Pupil
      ctx.fillStyle = '#231917';
      ctx.beginPath();
      ctx.ellipse(ix, iy - 1, irx * 0.48, iry * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Twin catchlights
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(ix - 8, iy - 10.5, 7.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFF4DE';
      ctx.beginPath();
      ctx.arc(ix + 7.5, iy + 9, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Upper lash line
      ctx.strokeStyle = '#181620';
      ctx.lineWidth = isHalfBlink ? 8.8 : 9.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (isHalfBlink) {
        ctx.moveTo(cx - 27, cy - 2);
        ctx.quadraticCurveTo(cx, cy - ry - 3, cx + 27, cy - 2);
      } else if (isLeft) {
        ctx.moveTo(cx - 31, eyeY - 8);
        ctx.quadraticCurveTo(cx, eyeY - ry - 9, cx + 28, eyeY - 12);
      } else {
        ctx.moveTo(cx - 28, eyeY - 12);
        ctx.quadraticCurveTo(cx, eyeY - ry - 9, cx + 31, eyeY - 8);
      }
      ctx.stroke();

      // Delicate hairline lower lash
      if (!isHalfBlink) {
        ctx.strokeStyle = 'rgba(140, 110, 99, 0.72)';
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - 14, eyeY + ry - 1);
        ctx.quadraticCurveTo(cx, eyeY + ry + 3, cx + 14, eyeY + ry - 1);
        ctx.stroke();
      }
    };

    drawOpenEye(leftX, true);
    drawOpenEye(rightX, false);
  }

  // Eyebrows across every expression
  drawEyebrows(ctx, expr, leftX, rightX, eyeY);

  // Subtle nose dot
  ctx.fillStyle = '#BA8E7B';
  ctx.beginPath();
  ctx.arc(128, 152, 2.1, 0, Math.PI * 2);
  ctx.fill();

  // Mouth
  ctx.strokeStyle = '#5A3932';
  ctx.lineWidth = 6.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (expr === 'happy') {
    ctx.moveTo(106, 184);
    ctx.quadraticCurveTo(128, 208, 150, 184);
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
    // Wide sleepy yawn mouth with curved tongue arc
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

  // Soft radial cheek blush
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
    // Primary + secondary catchlights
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
  set(expr: FaceExprId, look: number, lookY?: number): void;
  cacheSize(): number;
  dispose(): void;
}

export function createFaceDecal(options?: {
  createTexture?: (expr: FaceExprId, look: LookStep, lookY: LookYStep) => THREE.Texture;
}): FaceDecalHandle {
  // Hugs the front of Nene's head sphere (r=34, scale 1, 0.95, 0.92) with 0.8px standoff.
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
    ((expr: FaceExprId, look: LookStep, lookY: LookYStep) =>
      makeCanvasTexture(NENE_FACE_SIZE, (ctx) => drawFace(ctx, expr, look, lookY)));

  function set(expr: FaceExprId, look: number, lookY = 0): void {
    const cx = clampLook(look);
    const cy = clampLookY(lookY);
    const key = faceCacheKey(expr, cx, cy);
    if (key === currentKey) return;
    currentKey = key;

    let tex = cache.get(key);
    if (!tex) {
      tex = factory(expr, cx, cy);
      cache.set(key, tex);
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

export function createMukaFaceDecal(options?: {
  createTexture?: (expr: MukaFaceExpr) => THREE.Texture;
}): MukaFaceDecalHandle {
  const geo = createCurvedDecalGeometry(14, 14, 9.7, 9.7, 9.7);
  const mat = new THREE.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    alphaTest: 0.01,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'muka_face_decal';
  mesh.renderOrder = 2;

  const cache = new Map<string, THREE.Texture>();
  let currentKey = '';
  const factory =
    options?.createTexture ??
    ((expr: MukaFaceExpr) => makeCanvasTexture(MUKA_FACE_SIZE, (ctx) => drawMukaFace(ctx, expr)));

  function set(expr: MukaFaceExpr): void {
    if (expr === currentKey) return;
    currentKey = expr;
    let tex = cache.get(expr);
    if (!tex) {
      tex = factory(expr);
      cache.set(expr, tex);
    }
    mat.map = tex;
    mat.needsUpdate = true;
  }

  set('default');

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
