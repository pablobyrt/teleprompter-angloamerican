import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Helpers to build procedural low-poly models with baked vertex colours (one draw call each). */
export function paint(g: THREE.BufferGeometry, color: number | THREE.Color, jitter = 0, seed = 1): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  const c = new THREE.Color(color);
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < n; i += 3) {
    const v = 1 + (rnd() - 0.5) * jitter;
    for (let k = 0; k < 3; k++) { col[(i + k) * 3] = c.r * v; col[(i + k) * 3 + 1] = c.g * v; col[(i + k) * 3 + 2] = c.b * v; }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return geo;
}

export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const norm = parts.map(p => {
    const g = p.index ? p.toNonIndexed() : p;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    return g;
  });
  const m = mergeGeometries(norm, false)!;
  m.computeBoundingSphere();
  return m;
}

export function at(g: THREE.BufferGeometry, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0, rz = 0): THREE.BufferGeometry {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  g.applyMatrix4(m);
  return g;
}

/** Randomly displace vertices for an organic look (crowns, rocks). */
export function jitterVerts(g: THREE.BufferGeometry, amt: number, seed = 3): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute;
  const map = new Map<string, [number, number, number]>();
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; };
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    let d = map.get(key);
    if (!d) { d = [rnd() * amt, rnd() * amt, rnd() * amt]; map.set(key, d); }
    p.setXYZ(i, p.getX(i) + d[0], p.getY(i) + d[1], p.getZ(i) + d[2]);
  }
  g.computeVertexNormals();
  return g;
}

/** Inject a wind sway into a standard material's vertex shader (instanced or not). */
export const windUniforms = { uTime: { value: 0 }, uWind: { value: 0.3 } };
export function addWind(mat: THREE.Material, strength = 1) {
  mat.onBeforeCompile = shader => {
    shader.uniforms.uTime = windUniforms.uTime;
    shader.uniforms.uWind = windUniforms.uWind;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec3 wp = vec3(0.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix[3].xyz;
        #endif
        float ph = uTime * 1.6 + wp.x * 0.37 + wp.z * 0.23;
        float sway = (sin(ph) + 0.4 * sin(ph * 2.7)) * uWind * ${(0.05 * strength).toFixed(3)} * max(0.0, position.y);
        transformed.x += sway;
        transformed.z += sway * 0.6;
      }`);
  };
  mat.customProgramCacheKey = () => 'wind' + strength;
}
