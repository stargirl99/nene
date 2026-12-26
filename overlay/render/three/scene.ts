import * as THREE from 'three';
import type { Vec } from '../../actor/types.ts';

export interface ScissorRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SceneHandle {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  resize(w: number, h: number): void;
  render(scissor?: ScissorRect | null): void;
  dispose(): void;
}

export function toWorld(p: Vec): { x: number; y: number } {
  return { x: p.x, y: p.y === 0 ? 0 : -p.y };
}

export function targetFps(c: {
  visible: boolean;
  lockedIn: boolean;
  interacting: boolean;
  moving: boolean;
  settling?: boolean;
}): 0 | 12 | 30 | 60 {
  if (!c.visible) return 0;
  if (c.interacting || c.moving) return 60;
  if (c.lockedIn || c.settling) return 30;
  return 12;
}

export function createScene(
  canvas: HTMLCanvasElement,
  size: { w: number; h: number }
): SceneHandle {
  let viewW = Math.max(1, size.w);
  let viewH = Math.max(1, size.h);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'low-power',
    preserveDrawingBuffer: false,
  });
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  renderer.setPixelRatio(Math.min(dpr, 1.5));
  renderer.setSize(viewW, viewH, false);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(0, viewW, 0, -viewH, -1000, 1000);
  camera.position.set(0, 0, 500);
  camera.lookAt(0, 0, 0);

  // Physical toon lighting accounts for Three's 1/PI Lambert factor so skin/hoodie hit full albedo.
  const hemi = new THREE.HemisphereLight(0xfff7ec, 0x262b3d, 1.65);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xffe9c8, 2.45);
  key.position.set(-0.45, 0.9, 1.3);
  scene.add(key);

  const rim = new THREE.DirectionalLight(0x89a3c7, 1.0);
  rim.position.set(0.3, 0.4, -1);
  scene.add(rim);

  return {
    renderer,
    scene,
    camera,
    resize(nextW: number, nextH: number) {
      viewW = Math.max(1, nextW);
      viewH = Math.max(1, nextH);
      const curDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      renderer.setPixelRatio(Math.min(curDpr, 1.5));
      renderer.setSize(viewW, viewH, false);
      camera.left = 0;
      camera.right = viewW;
      camera.top = 0;
      camera.bottom = -viewH;
      camera.updateProjectionMatrix();
    },
    render(scissor?: ScissorRect | null) {
      if (scissor && scissor.w > 0 && scissor.h > 0 && scissor.w < viewW * 0.85) {
        // WebGL scissor origin is bottom-left; convert from top-left screen coordinates.
        const sx = Math.max(0, Math.floor(scissor.x));
        const syTop = Math.max(0, Math.floor(scissor.y));
        const sw = Math.min(viewW - sx, Math.ceil(scissor.w));
        const sh = Math.min(viewH - syTop, Math.ceil(scissor.h));
        const sy = Math.max(0, viewH - (syTop + sh));
        if (sw > 0 && sh > 0) {
          renderer.setScissorTest(true);
          renderer.setScissor(sx, sy, sw, sh);
          renderer.render(scene, camera);
          renderer.setScissorTest(false);
          return;
        }
      }
      renderer.setScissorTest(false);
      renderer.render(scene, camera);
    },
    dispose() {
      renderer.dispose();
    },
  };
}
