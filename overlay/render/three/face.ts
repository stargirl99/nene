import * as THREE from 'three';
import type { ExprId } from '../../actor/types.ts';

export type LookStep = -2 | -1 | 0 | 1 | 2;
export type MukaFaceExpr = 'default' | 'happy' | 'dizzy' | 'sleep';

export function clampLook(look: number): LookStep {
  const n = Math.max(-2, Math.min(2, Math.round(look)));
  return n as LookStep;
}

export function faceCacheKey(expr: ExprId, look: number): string {
  return `${expr}:${clampLook(look)}`;
}

export function drawFace(ctx: CanvasRenderingContext2D, expr: ExprId, look: LookStep): void {
  const w = 256;
  const h = 256;
  ctx.clearRect(0, 0, w, h);

  const lookPx = clampLook(look) * 5;
  const eyeY = 122;
  const leftX = 76;
  const rightX = 180;

  // Soft anime cheek blush
  const blushAlpha = expr === 'happy' || expr === 'error' ? 0.72 : expr === 'surprised' ? 0.62 : 0.48;
  ctx.save();
  ctx.fillStyle = `rgba(223, 136, 124, ${blushAlpha})`;
  ctx.beginPath();
  ctx.ellipse(50, 166, 22, 11, 0, 0, Math.PI * 2);
  ctx.ellipse(206, 166, 22, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Eyes
  if (expr === 'blink') {
    ctx.strokeStyle = '#181620';
    ctx.lineWidth = 8.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(leftX - 24, eyeY + 4);
    ctx.quadraticCurveTo(leftX, eyeY + 14, leftX + 24, eyeY + 4);
    ctx.moveTo(rightX - 24, eyeY + 4);
    ctx.quadraticCurveTo(rightX, eyeY + 14, rightX + 24, eyeY + 4);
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
    const drawOpenEye = (cx: number, isLeft: boolean) => {
      const rx = 28;
      const ry = expr === 'surprised' ? 33 : expr === 'focused' ? 27 : 30;
      ctx.save();
      // Sclera
      ctx.fillStyle = '#FFFDF9';
      ctx.beginPath();
      ctx.ellipse(cx, eyeY, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Clip iris inside sclera
      ctx.beginPath();
      ctx.ellipse(cx, eyeY, rx, ry, 0, 0, Math.PI * 2);
      ctx.clip();

      const ix = cx + lookPx;
      const iy = eyeY + (expr === 'focused' ? 2 : 3);
      const irx = expr === 'surprised' ? 18 : 21;
      const iry = expr === 'surprised' ? 22 : 25;

      const grad = ctx.createLinearGradient(ix, iy - iry, ix, iy + iry);
      grad.addColorStop(0, '#5B3720');
      grad.addColorStop(0.45, '#C98A49');
      grad.addColorStop(1, '#F0C782');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(ix, iy, irx, iry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Pupil
      ctx.fillStyle = '#231917';
      ctx.beginPath();
      ctx.ellipse(ix, iy - 1, irx * 0.52, iry * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();

      // Catchlights
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(ix - 8, iy - 11, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFF4DE';
      ctx.beginPath();
      ctx.arc(ix + 8, iy + 9, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Upper lash line
      ctx.strokeStyle = '#181620';
      ctx.lineWidth = 9.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (isLeft) {
        ctx.moveTo(cx - 31, eyeY - 8);
        ctx.quadraticCurveTo(cx, eyeY - ry - 9, cx + 28, eyeY - 12);
      } else {
        ctx.moveTo(cx - 28, eyeY - 12);
        ctx.quadraticCurveTo(cx, eyeY - ry - 9, cx + 31, eyeY - 8);
      }
      ctx.stroke();

      // Subtle brow
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = '#2B2E40';
      ctx.beginPath();
      const browLift = expr === 'surprised' ? -10 : expr === 'focused' ? 4 : 0;
      if (isLeft) {
        ctx.moveTo(cx - 20, eyeY - 40 + browLift);
        ctx.quadraticCurveTo(cx, eyeY - 46 + browLift, cx + 18, eyeY - 38 + (expr === 'focused' ? 7 : browLift));
      } else {
        ctx.moveTo(cx - 18, eyeY - 38 + (expr === 'focused' ? 7 : browLift));
        ctx.quadraticCurveTo(cx, eyeY - 46 + browLift, cx + 20, eyeY - 40 + browLift);
      }
      ctx.stroke();
    };

    drawOpenEye(leftX, true);
    drawOpenEye(rightX, false);
  }

  // Mouth
  ctx.strokeStyle = '#5A3932';
  ctx.lineWidth = 6.5;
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
    ctx.fillStyle = '#D67C76';
    ctx.beginPath();
    ctx.ellipse(128, 194, 5, 8, 0, 0, Math.PI * 2);
    ctx.fill();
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
}

export function drawMukaFace(ctx: CanvasRenderingContext2D, expr: MukaFaceExpr): void {
  const w = 64;
  const h = 64;
  ctx.clearRect(0, 0, w, h);

  // Blush
  ctx.fillStyle = 'rgba(224, 132, 120, 0.78)';
  ctx.beginPath();
  ctx.ellipse(13, 39, 6.5, 3.8, 0, 0, Math.PI * 2);
  ctx.ellipse(51, 39, 6.5, 3.8, 0, 0, Math.PI * 2);
  ctx.fill();

  if (expr === 'happy') {
    ctx.strokeStyle = '#FFF4DE';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(14, 31);
    ctx.quadraticCurveTo(21, 22, 28, 31);
    ctx.moveTo(36, 31);
    ctx.quadraticCurveTo(43, 22, 50, 31);
    ctx.moveTo(25, 42);
    ctx.quadraticCurveTo(32, 49, 39, 42);
    ctx.stroke();
  } else if (expr === 'dizzy') {
    ctx.strokeStyle = '#FFF4DE';
    ctx.lineWidth = 4;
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
  } else if (expr === 'sleep') {
    ctx.strokeStyle = '#F4DFC8';
    ctx.lineWidth = 4;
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
    ctx.arc(21, 30, 6, 0, Math.PI * 2);
    ctx.arc(43, 30, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFF7EB';
    ctx.beginPath();
    ctx.arc(19, 28, 2.3, 0, Math.PI * 2);
    ctx.arc(41, 28, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#F4DFC8';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(26, 42);
    ctx.quadraticCurveTo(32, 48, 38, 42);
    ctx.stroke();
  }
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
    return new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
  }
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) paint(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface FaceDecalHandle {
  mesh: THREE.Mesh;
  set(expr: ExprId, look: number): void;
  cacheSize(): number;
  dispose(): void;
}

export function createFaceDecal(options?: {
  createTexture?: (expr: ExprId, look: LookStep) => THREE.Texture;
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
    ((expr: ExprId, look: LookStep) => makeCanvasTexture(256, (ctx) => drawFace(ctx, expr, look)));

  function set(expr: ExprId, look: number): void {
    const clamped = clampLook(look);
    const key = faceCacheKey(expr, clamped);
    if (key === currentKey) return;
    currentKey = key;

    let tex = cache.get(key);
    if (!tex) {
      tex = factory(expr, clamped);
      cache.set(key, tex);
    }
    mat.map = tex;
    mat.needsUpdate = true;
  }

  set('default', 0);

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
    ((expr: MukaFaceExpr) => makeCanvasTexture(64, (ctx) => drawMukaFace(ctx, expr)));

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

