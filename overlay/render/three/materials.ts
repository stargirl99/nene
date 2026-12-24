import * as THREE from 'three';

export const PALETTE = {
  hair: '#2F3449',
  hairDark: '#232738',
  hairHighlight: '#5F6889',
  hoodie: '#3B4056',
  hoodieDark: '#2C3042',
  cuffs: '#C47B5E',
  skin: '#FDECE1',
  cream: '#EAE0D0',
  amber: '#D9A45B',
  brass: '#C89E60',
  terracotta: '#C97A5C',
  sage: '#7EA88C',
  slate: '#89A3C7',
  rose: '#D4747C',
  outline: '#141620',
  mukaHead: '#8A5A42',
  mukaBody: '#6E4633',
  mukaDark: '#583626',
  mukaLegs: '#DDA968',
  headphone: '#3A3F52',
  darkProp: '#232632',
};

let sharedGradient: THREE.DataTexture | null = null;
const toonCache = new Map<string, THREE.MeshToonMaterial>();
const outlineMaterialCache = new Map<string, THREE.MeshBasicMaterial>();

function getToonGradient(): THREE.DataTexture {
  if (sharedGradient) return sharedGradient;
  // 3-step anime cel ramp: 0.52 shadow, 0.84 midtone, 1.0 highlight
  const data = new Uint8Array([
    133, 133, 133, 255,
    214, 214, 214, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  sharedGradient = tex;
  return tex;
}

export function toon(color: string, extra?: Partial<THREE.MeshToonMaterialParameters>): THREE.MeshToonMaterial {
  if (!extra) {
    const cached = toonCache.get(color);
    if (cached) return cached;
  }
  const mat = new THREE.MeshToonMaterial({
    color: new THREE.Color(color),
    gradientMap: getToonGradient(),
    ...extra,
  });
  if (!extra) {
    toonCache.set(color, mat);
  }
  return mat;
}

function getOutlineMaterial(px: number): THREE.MeshBasicMaterial {
  const key = px.toFixed(2);
  const cached = outlineMaterialCache.get(key);
  if (cached) return cached;

  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(PALETTE.outline),
    side: THREE.BackSide,
  });
  mat.customProgramCacheKey = () => `muka-outline-${key}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uOutlinePx = { value: px };
    shader.vertexShader =
      `uniform float uOutlinePx;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\ntransformed += normalize(normal) * uOutlinePx;`
      );
  };
  outlineMaterialCache.set(key, mat);
  return mat;
}

export function addOutline(mesh: THREE.Mesh, px = 1.6): THREE.Mesh {
  const hull = new THREE.Mesh(mesh.geometry, getOutlineMaterial(px));
  hull.name = `${mesh.name || 'mesh'}_outline`;
  hull.renderOrder = -1;
  mesh.add(hull);
  return mesh;
}
