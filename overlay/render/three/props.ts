import * as THREE from 'three';
import type { PropId } from '../../actor/types.ts';
import { addOutline, PALETTE, toon } from './materials.ts';

export interface PropsHandle {
  group: THREE.Group;
  setProp(prop: PropId): void;
  dispose(): void;
}

function makeTerminalTexture(): THREE.Texture {
  if (typeof document === 'undefined') {
    return new THREE.DataTexture(new Uint8Array([20, 23, 32, 255]), 1, 1);
  }
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#141720';
    ctx.fillRect(0, 0, 128, 64);

    // Subtle window dots
    ctx.fillStyle = '#C97A5C';
    ctx.beginPath();
    ctx.arc(12, 10, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#D9A45B';
    ctx.beginPath();
    ctx.arc(21, 10, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#7EA88C';
    ctx.beginPath();
    ctx.arc(30, 10, 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Prompt glyph >_
    ctx.strokeStyle = '#E2AE68';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(14, 25);
    ctx.lineTo(24, 31);
    ctx.lineTo(14, 37);
    ctx.stroke();

    // Colored command & output bars
    ctx.fillStyle = '#C97A5C';
    ctx.fillRect(32, 28, 44, 5);
    ctx.fillStyle = '#7EA88C';
    ctx.fillRect(14, 46, 76, 5);
    ctx.fillStyle = '#89A3C7';
    ctx.fillRect(96, 46, 18, 5);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function buildProps(): PropsHandle {
  const group = new THREE.Group();
  group.name = 'nene_props';

  const ownedDisposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(x: T): T => {
    ownedDisposables.push(x);
    return x;
  };

  // 1. Mug
  const mug = new THREE.Group();
  const mugBody = addOutline(
    new THREE.Mesh(track(new THREE.CylinderGeometry(8.5, 7.8, 17, 16)), toon(PALETTE.cream)),
    1.2
  );
  const mugCoffee = new THREE.Mesh(track(new THREE.CircleGeometry(7.2, 14)), toon('#6B442A'));
  mugCoffee.rotation.x = -Math.PI / 2;
  mugCoffee.position.y = 8.6;
  const mugDot = new THREE.Mesh(track(new THREE.CircleGeometry(2.6, 12)), toon(PALETTE.terracotta));
  mugDot.position.set(0, 0, 8.6);
  const mugHandle = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(5, 1.5, 8, 16, Math.PI)), toon(PALETTE.cream)),
    1.0
  );
  mugHandle.rotation.z = -Math.PI / 2;
  mugHandle.position.set(8.2, 0, 0);
  mug.add(mugBody, mugCoffee, mugDot, mugHandle);
  mug.position.set(0, 48, 28);

  // 2. Keyboard (70x6x22 + InstancedMesh of 24 keycaps + amber spacebar)
  const keyboard = new THREE.Group();
  const kbBase = addOutline(
    new THREE.Mesh(track(new THREE.BoxGeometry(70, 6, 22)), toon(PALETTE.darkProp)),
    1.2
  );
  const keyGeo = track(new THREE.BoxGeometry(5.6, 2.4, 4.4));
  const keyMat = toon('#4C5269');
  const keys = track(new THREE.InstancedMesh(keyGeo, keyMat, 24));
  const dummy = new THREE.Object3D();
  let kIdx = 0;
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 8; col++) {
      dummy.position.set(-25 + col * 7.2, 4.0, -5.5 + row * 5.2);
      dummy.updateMatrix();
      keys.setMatrixAt(kIdx++, dummy.matrix);
    }
  }
  keys.instanceMatrix.needsUpdate = true;
  const spacebar = new THREE.Mesh(track(new THREE.BoxGeometry(24, 2.4, 4.0)), toon(PALETTE.amber));
  spacebar.position.set(0, 4.0, 8.2);
  keyboard.add(kbBase, keys, spacebar);
  keyboard.rotation.x = 0.28;
  keyboard.position.set(0, 34, 30);

  // 3. Book
  const book = new THREE.Group();
  const leftPage = addOutline(
    new THREE.Mesh(track(new THREE.BoxGeometry(24, 22, 2.2)), toon(PALETTE.cream)),
    1.1
  );
  leftPage.position.set(-11, 0, 2);
  leftPage.rotation.y = 0.35;
  const rightPage = addOutline(
    new THREE.Mesh(track(new THREE.BoxGeometry(24, 22, 2.2)), toon('#DFD5C3')),
    1.1
  );
  rightPage.position.set(11, 0, 2);
  rightPage.rotation.y = -0.35;
  const spine = new THREE.Mesh(track(new THREE.BoxGeometry(4, 23, 3.2)), toon(PALETTE.terracotta));
  spine.position.set(0, 0, 5.5);
  book.add(leftPage, rightPage, spine);
  book.rotation.x = -0.35;
  book.position.set(0, 43, 28);

  // 4. Terminal
  const terminal = new THREE.Group();
  const termFrame = addOutline(
    new THREE.Mesh(track(new THREE.BoxGeometry(60, 30, 4)), toon('#2E3345')),
    1.2
  );
  const termTex = track(makeTerminalTexture());
  const termMat = track(new THREE.MeshBasicMaterial({ map: termTex }));
  const termScreen = new THREE.Mesh(track(new THREE.PlaneGeometry(54, 24)), termMat);
  termScreen.position.z = 2.2;
  terminal.add(termFrame, termScreen);
  terminal.rotation.x = -0.15;
  terminal.position.set(0, 44, 30);

  // 5. Magnifier
  const magnifier = new THREE.Group();
  const magRing = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(11.5, 2.2, 10, 24)), toon(PALETTE.amber)),
    1.1
  );
  const lensMat = track(
    new THREE.MeshBasicMaterial({ color: 0xe9dec9, transparent: true, opacity: 0.24, side: THREE.DoubleSide })
  );
  const magLens = new THREE.Mesh(track(new THREE.CircleGeometry(10.5, 20)), lensMat);
  const magHandle = addOutline(
    new THREE.Mesh(track(new THREE.CylinderGeometry(2.4, 2.8, 18, 12)), toon('#7E5238')),
    1.0
  );
  magHandle.position.set(8, -15, 0);
  magHandle.rotation.z = 0.5;
  magnifier.add(magRing, magLens, magHandle);
  magnifier.position.set(22, 58, 30);

  // 6. Blanket shawl (bottom-to-top for outward LatheGeometry normals)
  const blanket = new THREE.Group();
  const shawlPts = [
    new THREE.Vector2(31, -20),
    new THREE.Vector2(34, -8),
    new THREE.Vector2(29, 10),
    new THREE.Vector2(18, 18),
  ];
  const shawlMat = track(toon('#4A4358', { side: THREE.DoubleSide }));
  const shawl = addOutline(
    new THREE.Mesh(track(new THREE.LatheGeometry(shawlPts, 20)), shawlMat),
    1.3
  );
  blanket.add(shawl);
  blanket.position.set(0, 44, 0);

  const byId: Record<Exclude<PropId, null>, THREE.Group> = {
    mug,
    keyboard,
    book,
    terminal,
    magnifier,
    blanket,
  };

  for (const g of Object.values(byId)) {
    g.visible = false;
    group.add(g);
  }

  return {
    group,
    setProp(prop: PropId) {
      for (const [key, obj] of Object.entries(byId)) {
        obj.visible = key === prop;
      }
    },
    dispose() {
      for (const d of ownedDisposables) d.dispose();
    },
  };
}
