import * as THREE from 'three';
import type { PropId } from '../../actor/types.ts';
import type { DeskPropId } from '../types.ts';
import { addOutline, PALETTE, toon } from './materials.ts';

export type ActivePropKey = 'mug' | 'keyboard' | 'book' | 'terminal' | 'magnifier';
export type DeskPropKey = DeskPropId;

export interface PropAnchors {
  root?: THREE.Object3D;
  chest?: THREE.Object3D;
  hips?: THREE.Object3D;
  handR?: THREE.Object3D;
}

export interface PropsHandle {
  group: THREE.Group;
  byId: Record<ActivePropKey, THREE.Group>;
  deskById: Record<DeskPropKey, THREE.Group>;
  setProp(prop: PropId): void;
  setDeskProp(desk: string | null): void;
  setDeskGrounded(grounded: boolean): void;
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

    ctx.strokeStyle = '#E2AE68';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(14, 25);
    ctx.lineTo(24, 31);
    ctx.lineTo(14, 37);
    ctx.stroke();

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

export function buildProps(anchors?: PropAnchors): PropsHandle {
  const group = new THREE.Group();
  group.name = 'nene_props';

  const ownedDisposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(x: T): T => {
    ownedDisposables.push(x);
    return x;
  };

  // 1. Mug
  const mug = new THREE.Group();
  mug.name = 'prop_mug';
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

  // 2. Keyboard (70x6x22 + InstancedMesh of 24 keycaps + amber spacebar)
  const keyboard = new THREE.Group();
  keyboard.name = 'prop_keyboard';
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

  // 3. Open book (pages angle back toward Nene; spine sits behind outer viewer-facing crease)
  const book = new THREE.Group();
  book.name = 'prop_book';
  const leftPage = addOutline(
    new THREE.Mesh(track(new THREE.BoxGeometry(24, 22, 2.2)), toon(PALETTE.cream)),
    1.1
  );
  leftPage.name = 'book_left_page';
  leftPage.position.set(-11, 0, 1.5);
  leftPage.rotation.y = -0.35;
  const rightPage = addOutline(
    new THREE.Mesh(track(new THREE.BoxGeometry(24, 22, 2.2)), toon('#DFD5C3')),
    1.1
  );
  rightPage.name = 'book_right_page';
  rightPage.position.set(11, 0, 1.5);
  rightPage.rotation.y = 0.35;
  const spine = new THREE.Mesh(track(new THREE.BoxGeometry(4, 23, 3.2)), toon(PALETTE.terracotta));
  spine.name = 'book_spine';
  spine.position.set(0, 0, 5.5);
  book.add(leftPage, rightPage, spine);
  book.rotation.x = -0.35;

  // 4. Terminal
  const terminal = new THREE.Group();
  terminal.name = 'prop_terminal';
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

  // 5. Magnifier
  const magnifier = new THREE.Group();
  magnifier.name = 'prop_magnifier';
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
  magHandle.position.set(0, -17, 0);
  magnifier.add(magRing, magLens, magHandle);

  const byId: Record<ActivePropKey, THREE.Group> = {
    mug,
    keyboard,
    book,
    terminal,
    magnifier,
  };

  if (anchors?.chest) {
    mug.position.set(0, -10, 28);
    anchors.chest.add(mug);
    book.position.set(0, -15, 28);
    anchors.chest.add(book);
    terminal.position.set(0, -14, 30);
    anchors.chest.add(terminal);
  } else {
    mug.position.set(0, 48, 28);
    book.position.set(0, 43, 28);
    terminal.position.set(0, 44, 30);
    group.add(mug, book, terminal);
  }

  if (anchors?.hips) {
    keyboard.position.set(0, -2, 30);
    anchors.hips.add(keyboard);
  } else if (anchors?.chest) {
    keyboard.position.set(0, -24, 30);
    anchors.chest.add(keyboard);
  } else {
    keyboard.position.set(0, 34, 30);
    group.add(keyboard);
  }

  if (anchors?.handR) {
    magnifier.position.set(0, -16, 4);
    magnifier.rotation.set(0.35, 0.2, -0.3);
    anchors.handR.add(magnifier);
  } else {
    magnifier.position.set(22, 58, 30);
    magnifier.rotation.z = -0.35;
    group.add(magnifier);
  }

  // Shop-only cozy desk props placed neatly beside Nene's feet when grounded
  const deskHolder = new THREE.Group();
  deskHolder.name = 'desk_props_holder';
  deskHolder.position.set(-48, 0, 8);

  // Desk 1: Tufted cushion
  const deskCushion = new THREE.Group();
  deskCushion.name = 'desk_prop_cushion';
  const cushBody = addOutline(
    new THREE.Mesh(track(new THREE.CylinderGeometry(16, 17, 7, 18)), toon(PALETTE.terracotta)),
    1.1
  );
  cushBody.position.y = 3.5;
  const cushPipe = new THREE.Mesh(
    track(new THREE.TorusGeometry(16.2, 1.2, 8, 20)),
    toon(PALETTE.amber)
  );
  cushPipe.rotation.x = Math.PI / 2;
  cushPipe.position.y = 6.2;
  const cushBtn = new THREE.Mesh(track(new THREE.SphereGeometry(2.1, 8, 8)), toon(PALETTE.cream));
  cushBtn.scale.set(1, 0.55, 1);
  cushBtn.position.y = 7.1;
  deskCushion.add(cushBody, cushPipe, cushBtn);

  // Desk 2: Warm brass desk lamp
  const deskLamp = new THREE.Group();
  deskLamp.name = 'desk_prop_lamp';
  const lampBase = addOutline(
    new THREE.Mesh(track(new THREE.CylinderGeometry(9.5, 10.5, 3, 16)), toon(PALETTE.darkProp)),
    1.0
  );
  lampBase.position.y = 1.5;
  const lampStem = addOutline(
    new THREE.Mesh(track(new THREE.CylinderGeometry(1.6, 1.8, 26, 10)), toon(PALETTE.brass)),
    0.7
  );
  lampStem.position.set(-2, 14, 0);
  lampStem.rotation.z = -0.14;
  const lampShade = addOutline(
    new THREE.Mesh(track(new THREE.ConeGeometry(10.5, 11, 16)), toon(PALETTE.amber)),
    1.0
  );
  lampShade.position.set(3, 27, 0);
  lampShade.rotation.z = -0.32;
  const lampBulbMat = track(new THREE.MeshBasicMaterial({ color: 0xffe8b6 }));
  const lampBulb = new THREE.Mesh(track(new THREE.SphereGeometry(3.2, 10, 8)), lampBulbMat);
  lampBulb.position.set(4.5, 22.5, 0);
  deskLamp.add(lampBase, lampStem, lampShade, lampBulb);

  // Desk 3: Potted fern
  const deskFern = new THREE.Group();
  deskFern.name = 'desk_prop_fern';
  const fernPot = addOutline(
    new THREE.Mesh(track(new THREE.CylinderGeometry(9, 7, 13, 14)), toon(PALETTE.terracotta)),
    1.0
  );
  fernPot.position.y = 6.5;
  const fernSoil = new THREE.Mesh(track(new THREE.CircleGeometry(8.2, 12)), toon('#3B2A22'));
  fernSoil.rotation.x = -Math.PI / 2;
  fernSoil.position.y = 13.1;
  deskFern.add(fernPot, fernSoil);
  const frondAngles = [-0.75, -0.35, 0, 0.38, 0.78];
  const frondGeo = track(new THREE.ConeGeometry(3.6, 16, 6));
  const frondMat = toon(PALETTE.sage);
  for (let i = 0; i < frondAngles.length; i++) {
    const a = frondAngles[i];
    const frond = addOutline(new THREE.Mesh(frondGeo, frondMat), 0.7);
    frond.position.set(Math.sin(a) * 6.5, 18.5 - Math.abs(a) * 3.5, Math.cos(a) * 2.5 - 1);
    frond.rotation.z = -a * 0.9;
    frond.rotation.x = (i % 2 === 0 ? 1 : -1) * 0.16;
    deskFern.add(frond);
  }

  // Desk 4: Gooseneck pour-over kettle
  const deskKettle = new THREE.Group();
  deskKettle.name = 'desk_prop_kettle';
  const kettleBody = addOutline(
    new THREE.Mesh(track(new THREE.CylinderGeometry(7.2, 9.8, 17, 16)), toon(PALETTE.slate)),
    1.0
  );
  kettleBody.position.y = 8.5;
  const kettleLid = addOutline(
    new THREE.Mesh(track(new THREE.CylinderGeometry(6.8, 7.2, 2.2, 14)), toon(PALETTE.darkProp)),
    0.8
  );
  kettleLid.position.y = 17.8;
  const kettleKnob = new THREE.Mesh(track(new THREE.SphereGeometry(2.1, 8, 8)), toon(PALETTE.amber));
  kettleKnob.position.y = 20.2;
  const kettleHandle = addOutline(
    new THREE.Mesh(track(new THREE.TorusGeometry(5.5, 1.3, 8, 14, Math.PI)), toon(PALETTE.darkProp)),
    0.8
  );
  kettleHandle.rotation.z = -Math.PI / 2;
  kettleHandle.position.set(8.8, 10, 0);
  const spoutCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-8.2, 4.5, 0),
    new THREE.Vector3(-14.5, 8.5, 0),
    new THREE.Vector3(-15.5, 16.5, 0),
    new THREE.Vector3(-18.5, 18, 0),
  ]);
  const kettleSpout = addOutline(
    new THREE.Mesh(track(new THREE.TubeGeometry(spoutCurve, 12, 1.2, 8, false)), toon(PALETTE.slate)),
    0.7
  );
  deskKettle.add(kettleBody, kettleLid, kettleKnob, kettleHandle, kettleSpout);

  const deskById: Record<DeskPropKey, THREE.Group> = {
    'desk-cushion': deskCushion,
    'desk-lamp': deskLamp,
    'desk-fern': deskFern,
    'desk-kettle': deskKettle,
  };
  for (const g of Object.values(deskById)) {
    g.visible = false;
    deskHolder.add(g);
  }
  if (anchors?.root) {
    anchors.root.add(deskHolder);
  } else {
    group.add(deskHolder);
  }

  for (const g of Object.values(byId)) {
    g.visible = false;
  }

  let activeDesk: string | null = null;
  let deskGrounded = true;

  function syncDeskVisibility() {
    for (const [key, obj] of Object.entries(deskById)) {
      obj.visible = deskGrounded && key === activeDesk;
    }
  }

  return {
    group,
    byId,
    deskById,
    setProp(prop: PropId) {
      for (const [key, obj] of Object.entries(byId)) {
        obj.visible = key === prop;
      }
    },
    setDeskProp(desk: string | null) {
      activeDesk = desk || null;
      syncDeskVisibility();
    },
    setDeskGrounded(grounded: boolean) {
      deskGrounded = Boolean(grounded);
      syncDeskVisibility();
    },
    dispose() {
      for (const d of ownedDisposables) d.dispose();
    },
  };
}
