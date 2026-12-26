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

export const RIM_COLORS = {
  key: '#FFE0A8',
  fill: '#89A3C7',
};

let sharedGradient: THREE.DataTexture | null = null;
let sharedSkinGradient: THREE.DataTexture | null = null;
const toonCache = new Map<string, THREE.MeshToonMaterial>();
const outlineMaterialCache = new Map<string, THREE.MeshBasicMaterial>();

function getToonGradient(): THREE.DataTexture {
  if (sharedGradient) return sharedGradient;
  // Deeper 4-band studio ramp gives dark fabrics clear cel-step separation.
  const data = new Uint8Array([
    92, 90, 112, 255,
    154, 152, 170, 255,
    216, 214, 220, 255,
    255, 252, 246, 255,
  ]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  sharedGradient = tex;
  return tex;
}

function getSkinToonGradient(): THREE.DataTexture {
  if (sharedSkinGradient) return sharedSkinGradient;
  // Warm peach cel ramp avoids greyish shadow tint on skin tones.
  const data = new Uint8Array([
    208, 174, 162, 255,
    234, 210, 198, 255,
    248, 236, 228, 255,
    255, 252, 248, 255,
  ]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  sharedSkinGradient = tex;
  return tex;
}

function attachFresnelRim(mat: THREE.MeshToonMaterial, strength = 0.34): void {
  const key = `muka-toon-fresnel-${strength.toFixed(2)}`;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimKeyColor = { value: new THREE.Color(RIM_COLORS.key) };
    shader.uniforms.uRimFillColor = { value: new THREE.Color(RIM_COLORS.fill) };
    shader.uniforms.uRimStrength = { value: strength };
    shader.fragmentShader =
      shader.fragmentShader
        .replace(
          'uniform float opacity;',
          'uniform float opacity;\nuniform vec3 uRimKeyColor;\nuniform vec3 uRimFillColor;\nuniform float uRimStrength;'
        )
        .replace(
          '#include <opaque_fragment>',
          `vec3 rimN = normalize( normal );
vec3 rimV = geometryViewDir;
float rimFresnel = pow( 1.0 - max( dot( rimN, rimV ), 0.0 ), 2.6 );
vec3 rimCol = mix( uRimFillColor, uRimKeyColor, smoothstep( -0.25, 0.75, rimN.y * 0.7 - rimN.x * 0.5 ) );
outgoingLight += rimCol * rimFresnel * uRimStrength;
#include <opaque_fragment>`
        );
  };
}

export function toon(
  color: string,
  extra?: Partial<THREE.MeshToonMaterialParameters> & { rimStrength?: number; warmSkin?: boolean }
): THREE.MeshToonMaterial {
  if (!extra) {
    const cached = toonCache.get(color);
    if (cached) return cached;
  }
  const { rimStrength = 0.34, warmSkin = false, ...matParams } = extra ?? {};
  const mat = new THREE.MeshToonMaterial({
    color: new THREE.Color(color),
    gradientMap: warmSkin ? getSkinToonGradient() : getToonGradient(),
    ...matParams,
  });
  attachFresnelRim(mat, rimStrength);
  if (!extra) {
    toonCache.set(color, mat);
  }
  return mat;
}

export function skinToon(color: string): THREE.MeshToonMaterial {
  const key = `skin:${color}`;
  const cached = toonCache.get(key);
  if (cached) return cached;
  const mat = toon(color, { warmSkin: true, rimStrength: 0.2 });
  toonCache.set(key, mat);
  return mat;
}

/**
 * Averages normals across coincident vertices so BackSide outline extrusion stays closed at seams.
 */
export function weldOutlineNormals(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  if (!pos || pos.count === 0) return geo;
  geo.computeVertexNormals();
  const norm = geo.attributes.normal;
  if (!norm) return geo;

  const buckets = new Map<string, [number, number, number]>();
  const keys: string[] = new Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 20)},${Math.round(pos.getY(i) * 20)},${Math.round(pos.getZ(i) * 20)}`;
    keys[i] = k;
    const acc = buckets.get(k);
    if (acc) {
      acc[0] += norm.getX(i);
      acc[1] += norm.getY(i);
      acc[2] += norm.getZ(i);
    } else {
      buckets.set(k, [norm.getX(i), norm.getY(i), norm.getZ(i)]);
    }
  }
  for (let i = 0; i < pos.count; i++) {
    const acc = buckets.get(keys[i])!;
    const len = Math.hypot(acc[0], acc[1], acc[2]) || 1;
    norm.setXYZ(i, acc[0] / len, acc[1] / len, acc[2] / len);
  }
  norm.needsUpdate = true;
  return geo;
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
