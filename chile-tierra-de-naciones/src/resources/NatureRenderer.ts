import * as THREE from 'three';
import type { World } from '../world/World';
import type { Entity } from '../world/types';
import { paint, merge, at, jitterVerts, addWind } from '../engine/geom';
import { Biome, MAP_SIZE } from '../terrain/TerrainGenerator';
import { Rng } from '../world/rng';

type Key = string;

/** Geometry library for natural elements: [highDetail, lowDetail]. */
function treeGeometries(): Record<Key, [THREE.BufferGeometry, THREE.BufferGeometry]> {
  const trunk = (h: number, r0: number, r1: number, col: number, seg = 6) => at(paint(new THREE.CylinderGeometry(r1, r0, h, seg, 1), col, 0.15), 0, h / 2, 0);
  const blob = (r: number, x: number, y: number, z: number, sy: number, col: number, seed: number, detail = 1) =>
    paint(jitterVerts(at(new THREE.IcosahedronGeometry(r, detail), x, y, z, 1, sy, 1), r * 0.25, seed), col, 0.18, seed);
  const lib: Record<Key, [THREE.BufferGeometry, THREE.BufferGeometry]> = {};
  // Coigüe: tall, layered dark evergreen crown
  lib['tree0'] = [
    merge([trunk(3.4, 0.2, 0.1, 0x5b4a3a, 7),
      blob(1.15, 0.1, 2.3, 0, 0.42, 0x2f4a24, 3), blob(1.0, -0.2, 2.9, 0.15, 0.42, 0x34502a, 5), blob(0.85, 0.15, 3.5, -0.1, 0.45, 0x2c4422, 7), blob(0.55, 0, 4.0, 0, 0.6, 0x34502a, 9)]),
    merge([trunk(3.4, 0.2, 0.1, 0x5b4a3a, 4), blob(1.1, 0, 3.0, 0, 1.1, 0x2f4a24, 3, 0)]),
  ];
  // Roble / pellín: broad rounded deciduous crown
  lib['tree1'] = [
    merge([trunk(2.3, 0.22, 0.14, 0x4e4034, 7),
      blob(1.05, 0, 2.7, 0, 0.8, 0x4d6b2e, 11), blob(0.8, 0.7, 2.5, 0.3, 0.75, 0x557535, 13), blob(0.8, -0.6, 2.6, -0.3, 0.75, 0x48662b, 15), blob(0.7, 0.1, 3.3, 0.4, 0.8, 0x557535, 17)]),
    merge([trunk(2.3, 0.22, 0.14, 0x4e4034, 4), blob(1.4, 0, 2.8, 0, 0.75, 0x4d6b2e, 11, 0)]),
  ];
  // Canelo (foye): pale trunk, upright bright crown
  lib['tree2'] = [
    merge([trunk(1.8, 0.14, 0.1, 0x9a968a, 6), blob(0.75, 0, 2.5, 0, 1.6, 0x6a9442, 19), blob(0.5, 0.25, 3.3, 0.1, 1.3, 0x77a04c, 21)]),
    merge([trunk(1.8, 0.14, 0.1, 0x9a968a, 4), blob(0.8, 0, 2.7, 0, 1.7, 0x6a9442, 19, 0)]),
  ];
  // Arrayán: cinnamon-orange trunks, dense crown
  lib['tree3'] = [
    merge([trunk(1.5, 0.12, 0.08, 0xb5683a, 6), at(trunk(1.4, 0.09, 0.06, 0xb5683a, 5), 0.2, 0, 0.1, 1, 1, 1, 0, 0, -0.25),
      blob(0.85, 0, 1.9, 0, 0.8, 0x3d5a2a, 23), blob(0.6, 0.45, 2.1, 0.1, 0.8, 0x44622e, 25)]),
    merge([trunk(1.5, 0.12, 0.08, 0xb5683a, 4), blob(0.95, 0, 2.0, 0, 0.8, 0x3d5a2a, 23, 0)]),
  ];
  // Araucaria (pewen): straight trunk with umbrella crown of upturned branches
  const arau: THREE.BufferGeometry[] = [trunk(4.6, 0.2, 0.14, 0x6a5a4a, 7)];
  for (let layer = 0; layer < 3; layer++) {
    const y = 3.6 + layer * 0.45, len = 1.5 - layer * 0.35;
    for (let b = 0; b < 6; b++) {
      const a = (b / 6) * Math.PI * 2 + layer * 0.5;
      const br = new THREE.CylinderGeometry(0.09, 0.12, len, 4, 1);
      br.rotateZ(Math.PI / 2 - 0.25); br.translate(len / 2 * Math.cos(0.25), len / 2 * Math.sin(0.25), 0); br.rotateY(a); br.translate(0, y, 0);
      arau.push(paint(br, 0x2c4228, 0.2, layer * 10 + b));
      arau.push(paint(at(new THREE.SphereGeometry(0.16, 5, 4), Math.cos(-a) * len * 0.97, y + len * 0.3, Math.sin(-a) * len * 0.97), 0x324a2c, 0.2));
    }
  }
  arau.push(paint(at(new THREE.ConeGeometry(0.5, 0.6, 7), 0, 5.0, 0), 0x2c4228, 0.2));
  lib['araucaria'] = [merge(arau), merge([trunk(4.6, 0.2, 0.14, 0x6a5a4a, 4), paint(at(new THREE.ConeGeometry(1.5, 1.0, 8), 0, 4.4, 0, 1, -1, 1), 0x2c4228, 0.2)])];
  return lib;
}

function propGeometries(): Record<Key, THREE.BufferGeometry> {
  const lib: Record<Key, THREE.BufferGeometry> = {};
  // maqui bush with dark berries
  const bush: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) bush.push(paint(jitterVerts(at(new THREE.IcosahedronGeometry(0.38, 1), Math.cos(i * 1.7) * 0.25, 0.35 + (i % 2) * 0.12, Math.sin(i * 1.7) * 0.25, 1, 0.8, 1), 0.08, i + 1), 0x3f5e2c, 0.2, i + 5));
  for (let i = 0; i < 14; i++) bush.push(paint(at(new THREE.IcosahedronGeometry(0.05, 0), Math.cos(i * 2.3) * 0.42, 0.3 + (i % 5) * 0.08, Math.sin(i * 2.3) * 0.42), 0x2a1830, 0.1));
  lib['berry'] = merge(bush);
  lib['stone0'] = paint(jitterVerts(at(new THREE.DodecahedronGeometry(0.55, 0), 0, 0.25, 0, 1.2, 0.7, 1), 0.15, 2), 0x8a877e, 0.25);
  lib['stone1'] = merge([paint(jitterVerts(at(new THREE.DodecahedronGeometry(0.45, 0), -0.15, 0.2, 0, 1, 0.8, 1.1), 0.12, 4), 0x7d7a72, 0.25), paint(jitterVerts(at(new THREE.DodecahedronGeometry(0.3, 0), 0.3, 0.15, 0.2), 0.08, 6), 0x93908a, 0.2)]);
  lib['stone2'] = paint(jitterVerts(at(new THREE.IcosahedronGeometry(0.5, 0), 0, 0.3, 0, 1, 1.1, 0.9), 0.15, 8), 0x6f6c66, 0.25);
  lib['clay'] = merge([paint(jitterVerts(at(new THREE.SphereGeometry(0.5, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0, 0, 1, 0.35, 1), 0.06, 3), 0xa0573a, 0.15), paint(at(new THREE.CylinderGeometry(0.5, 0.5, 0.02, 8), 0, 0.01, 0), 0x7a4430, 0.1)]);
  const reeds: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) { const a = i * 2.39, r = 0.12 + (i % 4) * 0.08; reeds.push(paint(at(new THREE.ConeGeometry(0.03, 1 + (i % 3) * 0.3, 3), Math.cos(a) * r, 0.5 + (i % 3) * 0.15, Math.sin(a) * r, 1, 1, 1, 0, (i % 2 ? 0.1 : -0.1)), i % 3 ? 0x8a8a4a : 0x6d7a3a, 0.2, i)); }
  for (let i = 0; i < 3; i++) reeds.push(paint(at(new THREE.CylinderGeometry(0.035, 0.035, 0.18, 4), Math.cos(i * 2) * 0.2, 1.15 + i * 0.1, Math.sin(i * 2) * 0.2), 0x5a3a20, 0.1));
  lib['reeds'] = merge(reeds);
  lib['meat'] = merge([paint(at(new THREE.SphereGeometry(0.3, 6, 4), 0, 0.15, 0, 1.4, 0.5, 0.8), 0x6b3a2a, 0.2), paint(at(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 3), 0.25, 0.25, 0, 1, 1, 1, 0, 0, 1.1), 0xd8cfc0, 0.05)]);
  // ground cover
  const grass: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) { const a = i * 0.9; const b = new THREE.ConeGeometry(0.035, 0.32 + (i % 3) * 0.1, 3); b.translate(0, 0.16, 0); b.rotateZ(Math.cos(a) * 0.35); b.rotateY(a); b.translate(Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08); grass.push(paint(b, 0xffffff, 0.25, i)); }
  lib['grass'] = merge(grass);
  const fern: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; const l = new THREE.PlaneGeometry(0.12, 0.6, 1, 2); l.translate(0, 0.3, 0); l.rotateX(-0.9); l.rotateY(a); fern.push(paint(l, 0xffffff, 0.2, i)); }
  lib['fern'] = merge(fern);
  const cop: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) cop.push(paint(at(new THREE.ConeGeometry(0.05, 0.14, 5, 1, true), Math.cos(i * 1.6) * 0.15, 0.35 + i * 0.12, Math.sin(i * 1.6) * 0.15, 1, -1, 1), 0xb3202a, 0.15, i));
  cop.push(paint(at(new THREE.CylinderGeometry(0.01, 0.01, 0.8, 3), 0, 0.4, 0), 0x2f4a24));
  lib['copihue'] = merge(cop);
  return lib;
}

interface Slot { mesh: THREE.InstancedMesh; low?: THREE.InstancedMesh; index: number }

/**
 * Renders natural resource nodes and ground cover with GPU instancing.
 * Trees use two levels of detail swapped by camera distance, and sway with the wind.
 */
export class NatureRenderer {
  group = new THREE.Group();
  private slots = new Map<number, Slot>();
  private meshes = new Map<Key, { high: THREE.InstancedMesh; low?: THREE.InstancedMesh; free: number[]; used: number }>();
  private dummy = new THREE.Object3D();
  private ground: THREE.InstancedMesh[] = [];
  private groundTiles: { mesh: THREE.InstancedMesh; i: number; tx: number; tz: number; base: THREE.Color }[] = [];
  private lowMode = false;
  private lastExplored = -1;
  private fallers: { obj: THREE.Mesh; t: number; axis: THREE.Vector3 }[] = [];
  private treeLib = treeGeometries();
  private propLib = propGeometries();
  private material: THREE.MeshStandardMaterial;
  private foliage: THREE.MeshStandardMaterial;
  private amounts = new Map<number, number>();

  constructor(private world: World, quality: 'low' | 'medium' | 'high') {
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: false });
    this.foliage = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
    addWind(this.foliage, 1);
    const grassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
    addWind(grassMat, 3);

    const counts = new Map<Key, number>();
    for (const e of world.state.entities) if (e.node) { const k = this.keyOf(e); counts.set(k, (counts.get(k) ?? 0) + 1); }
    const make = (k: Key, n: number) => {
      const cap = n + 48;
      const isTree = k.startsWith('tree') || k === 'araucaria';
      const highGeo = isTree ? this.treeLib[k][0] : this.propLib[k];
      const high = new THREE.InstancedMesh(highGeo, isTree || k === 'berry' || k === 'reeds' ? this.foliage : this.material, cap);
      high.castShadow = true; high.receiveShadow = true;
      high.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      let low: THREE.InstancedMesh | undefined;
      if (isTree) {
        low = new THREE.InstancedMesh(this.treeLib[k][1], this.foliage, cap);
        low.castShadow = true; low.visible = false;
      }
      const free: number[] = [];
      for (let i = cap - 1; i >= 0; i--) free.push(i);
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (let i = 0; i < cap; i++) { high.setMatrixAt(i, zero); low?.setMatrixAt(i, zero); high.setColorAt(i, new THREE.Color(1, 1, 1)); low?.setColorAt(i, new THREE.Color(1, 1, 1)); }
      this.group.add(high); if (low) this.group.add(low);
      this.meshes.set(k, { high, low, free, used: 0 });
    };
    for (const k of ['tree0', 'tree1', 'tree2', 'tree3', 'araucaria', 'berry', 'stone0', 'stone1', 'stone2', 'clay', 'reeds', 'meat']) make(k, counts.get(k) ?? 0);
    for (const e of world.state.entities) if (e.node) this.addNode(e);
    this.flush();
    this.buildGroundCover(quality, grassMat);
  }

  private keyOf(e: Entity): Key {
    const n = e.node!;
    if (n.type === 'tree') return 'tree' + (n.variant % 4);
    if (n.type === 'stone') return 'stone' + (n.variant % 3);
    return n.type;
  }

  private addNode(e: Entity) {
    const k = this.keyOf(e);
    const m = this.meshes.get(k);
    if (!m || !m.free.length) return;
    const index = m.free.pop()!;
    this.slots.set(e.id, { mesh: m.high, low: m.low, index });
    this.writeMatrix(e, m.high, m.low, index);
    this.amounts.set(e.id, e.node!.amount);
  }

  private writeMatrix(e: Entity, high: THREE.InstancedMesh, low: THREE.InstancedMesh | undefined, index: number) {
    const n = e.node!;
    const y = this.world.height(e.x, e.z);
    const r = new Rng(e.id * 977);
    let s = n.scale * (n.type === 'tree' ? 0.78 : n.type === 'araucaria' ? 0.85 : 1);
    if (n.type === 'stone' || n.type === 'clay') s *= 0.45 + 0.55 * (n.amount / n.max);
    if (n.type === 'meat') s *= 0.5 + 0.5 * (n.amount / Math.max(1, n.max));
    const jitter = n.type.startsWith('tree') || n.type === 'tree' ? 0.25 : 0.15;
    this.dummy.position.set(e.x + (r.next() - 0.5) * jitter, y - 0.05, e.z + (r.next() - 0.5) * jitter);
    this.dummy.rotation.set(0, r.next() * Math.PI * 2, 0);
    this.dummy.scale.set(s, s * (0.9 + r.next() * 0.25), s);
    this.dummy.updateMatrix();
    high.setMatrixAt(index, this.dummy.matrix);
    low?.setMatrixAt(index, this.dummy.matrix);
    const ex = this.world.isExplored(Math.floor(e.x), Math.floor(e.z));
    let c = 0.85 + r.next() * 0.3;
    if (n.type === 'berry' && n.amount < 1) c *= 0.7;
    if (!ex) c *= 0.3;
    const col = new THREE.Color(c, c, c);
    // roble (Nothofagus obliqua) is deciduous: autumn colours, bare-looking in winter
    if (n.type === 'tree' && n.variant % 4 === 1) col.multiply([new THREE.Color(1, 1, 1), new THREE.Color(1.05, 1, 0.9), new THREE.Color(1.9, 1.05, 0.55), new THREE.Color(1.25, 0.95, 0.8)][this.season]);
    high.setColorAt(index, col); low?.setColorAt(index, col);
  }

  private flush() {
    for (const m of this.meshes.values()) {
      m.high.instanceMatrix.needsUpdate = true; if (m.high.instanceColor) m.high.instanceColor.needsUpdate = true;
      if (m.low) { m.low.instanceMatrix.needsUpdate = true; if (m.low.instanceColor) m.low.instanceColor.needsUpdate = true; }
    }
  }

  private buildGroundCover(quality: 'low' | 'medium' | 'high', mat: THREE.Material) {
    const n = quality === 'high' ? 9000 : quality === 'medium' ? 4500 : 0;
    if (!n) return;
    const t = this.world.terrain;
    const rng = new Rng(99);
    const grass = new THREE.InstancedMesh(this.propLib['grass'], mat, n);
    const ferns = new THREE.InstancedMesh(this.propLib['fern'], mat, Math.floor(n / 4));
    const cop = new THREE.InstancedMesh(this.propLib['copihue'], this.material, 160);
    let gi = 0, fi = 0, ci = 0;
    for (let tries = 0; tries < n * 6 && (gi < n || fi < ferns.count); tries++) {
      const x = rng.next() * MAP_SIZE, z = rng.next() * MAP_SIZE;
      const i = Math.floor(x), j = Math.floor(z);
      const b = t.biome[j * MAP_SIZE + i];
      const y = this.world.height(x, z);
      this.dummy.position.set(x, y - 0.02, z);
      this.dummy.rotation.set(0, rng.next() * 6.28, 0);
      const s = 0.7 + rng.next() * 0.8;
      this.dummy.scale.set(s, s, s);
      this.dummy.updateMatrix();
      if (b === Biome.Meadow && gi < n) {
        const base = new THREE.Color().setHSL(0.2 + rng.next() * 0.06, 0.35 + rng.next() * 0.15, 0.3 + rng.next() * 0.1);
        grass.setMatrixAt(gi, this.dummy.matrix);
        this.groundTiles.push({ mesh: grass, i: gi, tx: i, tz: j, base }); gi++;
      } else if (b === Biome.Forest && fi < ferns.count) {
        const base = new THREE.Color().setHSL(0.24 + rng.next() * 0.05, 0.45, 0.22 + rng.next() * 0.08);
        ferns.setMatrixAt(fi, this.dummy.matrix);
        this.groundTiles.push({ mesh: ferns, i: fi, tx: i, tz: j, base }); fi++;
        if (ci < cop.count && rng.next() < 0.08) { cop.setMatrixAt(ci, this.dummy.matrix); cop.setColorAt(ci, new THREE.Color(1, 1, 1)); ci++; }
      }
    }
    grass.count = gi; ferns.count = fi; cop.count = ci;
    for (const m of [grass, ferns, cop]) { m.receiveShadow = true; this.group.add(m); this.ground.push(m); }
    this.recolorGround(0);
  }

  private recolorGround(season: number) {
    const tint = [new THREE.Color(1, 1, 1), new THREE.Color(1.08, 1.0, 0.82), new THREE.Color(1.15, 0.92, 0.7), new THREE.Color(0.85, 0.88, 0.88)][season];
    const c = new THREE.Color();
    for (const g of this.groundTiles) {
      c.copy(g.base).multiply(tint);
      if (!this.world.isExplored(g.tx, g.tz)) c.multiplyScalar(0.3);
      g.mesh.setColorAt(g.i, c);
    }
    for (const m of this.ground) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  private season = 0;
  private syncTimer = 0;
  update(dt: number, cameraDistance: number, season: number, exploredCount: number) {
    // LOD switch for trees
    const low = cameraDistance > 70;
    if (low !== this.lowMode) {
      this.lowMode = low;
      for (const m of this.meshes.values()) if (m.low) { m.low.visible = low; m.high.visible = !low; }
    }
    // ground cover only when reasonably close (performance)
    for (const g of this.ground) g.visible = cameraDistance < 85;
    // falling trees
    for (let i = this.fallers.length - 1; i >= 0; i--) {
      const f = this.fallers[i];
      f.t += dt;
      const a = Math.min(1, f.t / 1.4);
      f.obj.quaternion.setFromAxisAngle(f.axis, (a * a) * Math.PI * 0.48);
      if (f.t > 1.6) f.obj.position.y -= dt * 0.8;
      if (f.t > 3.2) { this.group.remove(f.obj); this.fallers.splice(i, 1); }
    }
    this.syncTimer -= dt;
    if (this.syncTimer > 0) return;
    this.syncTimer = 0.3;
    const recolorAll = exploredCount !== this.lastExplored && (Math.abs(exploredCount - this.lastExplored) > 30 || this.lastExplored < 0);
    const seasonChanged = season !== this.season;
    if (seasonChanged || recolorAll) { this.season = season; this.recolorGround(season); }
    // removed nodes
    for (const [id, slot] of this.slots) {
      if (this.world.byId.has(id)) continue;
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      const mat = new THREE.Matrix4(); slot.mesh.getMatrixAt(slot.index, mat);
      if (slot.low) this.spawnFaller(slot.mesh.geometry, mat);
      slot.mesh.setMatrixAt(slot.index, zero); slot.low?.setMatrixAt(slot.index, zero);
      for (const m of this.meshes.values()) if (m.high === slot.mesh) m.free.push(slot.index);
      this.slots.delete(id); this.amounts.delete(id);
    }
    // new / changed nodes
    for (const e of this.world.state.entities) {
      if (!e.node) continue;
      const slot = this.slots.get(e.id);
      if (!slot) { this.addNode(e); continue; }
      const prev = this.amounts.get(e.id) ?? 0;
      const changed = Math.abs(prev - e.node.amount) >= 1 && (e.node.type === 'stone' || e.node.type === 'clay' || e.node.type === 'meat' || e.node.type === 'berry');
      if (changed || recolorAll || (seasonChanged && e.node.type === 'tree')) { this.writeMatrix(e, slot.mesh, slot.low, slot.index); this.amounts.set(e.id, e.node.amount); }
    }
    if (recolorAll) this.lastExplored = exploredCount;
    this.flush();
  }

  private spawnFaller(geo: THREE.BufferGeometry, m: THREE.Matrix4) {
    const obj = new THREE.Mesh(geo, this.foliage);
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    m.decompose(pos, q, s);
    const wrapper = new THREE.Mesh();
    wrapper.position.copy(pos);
    obj.scale.copy(s); obj.quaternion.copy(q);
    wrapper.add(obj);
    const a = Math.random() * Math.PI * 2;
    this.group.add(wrapper);
    this.fallers.push({ obj: wrapper, t: 0, axis: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)) });
    obj.castShadow = true;
  }

  dispose() { this.group.traverse(o => { if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose(); }); }
}
