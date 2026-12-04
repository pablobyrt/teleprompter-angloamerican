import * as THREE from 'three';
import { paint, merge, at, jitterVerts } from '../engine/geom';
import { thatchTexture, woodTexture } from '../engine/textures';

/**
 * Procedural building models with four construction stages:
 *   prep (cleared ground + stakes) → foundation → structure → finished.
 * Each factory returns a BuildingModel; replace factories with GLTF loaders to swap in
 * authored art without touching the simulation.
 */
export interface BuildingModel {
  root: THREE.Group;
  prep: THREE.Group; foundation: THREE.Group; structure: THREE.Group; finish: THREE.Group;
  smoke: THREE.Vector3[];       // local chimney/smoke points
  fire?: THREE.Object3D;        // flickering flame (fogón)
  crops?: THREE.InstancedMesh;  // huerto plants
  cropBase?: THREE.Matrix4[];
  update?: (t: number, growth: number, season: number) => void;
}

let MATS: Record<string, THREE.Material> | null = null;
export function buildingMaterials() {
  if (MATS) return MATS;
  const thatch = thatchTexture(); thatch.repeat.set(3, 2);
  const wood = woodTexture();
  MATS = {
    thatch: new THREE.MeshStandardMaterial({ map: thatch, color: 0xc9b48a, roughness: 1 }),
    thatchDark: new THREE.MeshStandardMaterial({ map: thatch, color: 0x8f7b55, roughness: 1 }),
    wood: new THREE.MeshStandardMaterial({ map: wood, color: 0xb09070, roughness: 0.95 }),
    vc: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
    soil: new THREE.MeshStandardMaterial({ color: 0x5a4430, roughness: 1 }),
    dirt: new THREE.MeshStandardMaterial({ color: 0x7a6446, roughness: 1, transparent: true, opacity: 0.92 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x15100b, roughness: 1 }),
    flame: new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
    flame2: new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    crop: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
  };
  return MATS;
}

const mesh = (g: THREE.BufferGeometry, m: THREE.Material, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; return o; };

function base(w: number, h: number, round = false): BuildingModel {
  const M = buildingMaterials();
  const root = new THREE.Group();
  const prep = new THREE.Group(), foundation = new THREE.Group(), structure = new THREE.Group(), finish = new THREE.Group();
  root.add(prep, foundation, structure, finish);
  // cleared ground
  const patch = round ? new THREE.CircleGeometry(0.5, 20) : new THREE.PlaneGeometry(1, 1);
  if (!round) patch.rotateX(-Math.PI / 2); else patch.rotateX(-Math.PI / 2);
  const p = mesh(patch, M.dirt, false);
  p.scale.set(w + 0.3, 1, h + 0.3); p.position.y = 0.04;
  root.add(p);
  // stakes and a pile of materials, visible during construction
  const stakes: THREE.BufferGeometry[] = [];
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) stakes.push(at(new THREE.CylinderGeometry(0.025, 0.03, 0.5, 4), sx * w / 2, 0.25, sz * h / 2));
  prep.add(mesh(paint(merge(stakes.map(s => paint(s, 0x8a6a48))), 0x8a6a48), M.vc));
  const pile: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) pile.push(paint(at(new THREE.CylinderGeometry(0.06, 0.06, 1.1, 5), w / 2 + 0.35, 0.07 + (i % 2) * 0.1, -h / 2 + 0.2 + i * 0.13, 1, 1, 1, 0, Math.PI / 2, 0), 0x6b4f35, 0.2, i));
  prep.add(mesh(merge(pile), M.vc));
  return { root, prep, foundation, structure, finish, smoke: [] };
}

function ruka(): BuildingModel {
  const M = buildingMaterials();
  const b = base(2.9, 2.4, true);
  const RX = 1.4, RZ = 1.12, H = 1.55;
  // foundation: ring of posts on the oval perimeter
  const posts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; posts.push(paint(at(new THREE.CylinderGeometry(0.04, 0.05, 0.6, 5), Math.cos(a) * RX * 0.95, 0.3, Math.sin(a) * RZ * 0.95), 0x5e4630, 0.2, i)); }
  b.foundation.add(mesh(merge(posts), M.vc));
  // structure: curved ribs of poles over the oval
  const ribs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI;
    const tor = new THREE.TorusGeometry(1, 0.025, 4, 14, Math.PI);
    tor.scale(0.97 / Math.sqrt((Math.cos(a) / RX) ** 2 + (Math.sin(a) / RZ) ** 2), H * 0.97, 1);
    tor.rotateY(a);
    ribs.push(paint(tor, 0x6b5035, 0.2, i));
  }
  const ring = new THREE.TorusGeometry(1, 0.03, 4, 24); ring.rotateX(Math.PI / 2); ring.scale(RX * 0.8, 1, RZ * 0.8); ring.translate(0, H * 0.6, 0);
  ribs.push(paint(ring, 0x6b5035));
  b.structure.add(mesh(merge(ribs), M.vc));
  // finish: thatched roof reaching almost to the ground, with layered bands
  const roof = new THREE.SphereGeometry(1, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  jitterVerts(roof, 0.04, 31);
  const roofMesh = mesh(roof, M.thatch); roofMesh.scale.set(RX, H, RZ);
  b.finish.add(roofMesh);
  for (let k = 0; k < 3; k++) {
    const band = new THREE.TorusGeometry(1, 0.05, 4, 28); band.rotateX(Math.PI / 2);
    const y = 0.25 + k * 0.38, s = Math.sqrt(1 - (y / H) ** 2) * 1.01;
    const m = mesh(band, M.thatchDark); m.scale.set(RX * s, 1, RZ * s); m.position.y = y;
    b.finish.add(m);
  }
  // door facing east (+x), smoke hole on top
  const door = mesh(new THREE.PlaneGeometry(0.42, 0.72), M.dark, false);
  door.position.set(RX * 0.93, 0.36, 0); door.rotation.y = Math.PI / 2; door.rotation.z = 0.0;
  const doorFrame = mesh(merge([paint(at(new THREE.CylinderGeometry(0.035, 0.035, 0.85, 4), RX * 0.95, 0.42, 0.25), 0x4a3828), paint(at(new THREE.CylinderGeometry(0.035, 0.035, 0.85, 4), RX * 0.95, 0.42, -0.25), 0x4a3828)]), M.vc);
  b.finish.add(door, doorFrame);
  const cap = mesh(at(new THREE.ConeGeometry(0.28, 0.25, 8), 0, H + 0.02, 0), M.thatchDark);
  b.finish.add(cap);
  b.smoke.push(new THREE.Vector3(0, H + 0.15, 0));
  return b;
}

function fogon(): BuildingModel {
  const M = buildingMaterials();
  const b = base(1.9, 1.9, true);
  const stones: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; stones.push(paint(jitterVerts(at(new THREE.DodecahedronGeometry(0.11, 0), Math.cos(a) * 0.42, 0.06, Math.sin(a) * 0.42, 1, 0.7, 1), 0.03, i + 2), 0x7a766c, 0.3, i)); }
  b.foundation.add(mesh(merge(stones), M.vc));
  const logs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) logs.push(paint(at(new THREE.CylinderGeometry(0.04, 0.05, 0.6, 5), 0, 0.12, 0, 1, 1, 1, (i / 4) * Math.PI, Math.PI / 2 - 0.35, 0), 0x3a2a1c, 0.2, i));
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.4; logs.push(paint(at(new THREE.CylinderGeometry(0.09, 0.1, 0.9, 6), Math.cos(a) * 1.15, 0.1, Math.sin(a) * 1.15, 1, 1, 1, -a, Math.PI / 2, 0), 0x6b5035, 0.2, i + 9)); }
  b.structure.add(mesh(merge(logs), M.vc));
  const fire = new THREE.Group();
  const f1 = mesh(at(new THREE.ConeGeometry(0.15, 0.42, 7), 0, 0.24, 0), M.flame, false);
  const f2 = mesh(at(new THREE.ConeGeometry(0.08, 0.28, 6), 0.03, 0.2, 0.02), M.flame2, false);
  const f3 = mesh(at(new THREE.ConeGeometry(0.07, 0.3, 5), -0.08, 0.18, -0.05), M.flame, false);
  fire.add(f1, f2, f3);
  b.finish.add(fire);
  b.fire = fire;
  b.smoke.push(new THREE.Vector3(0, 0.6, 0));
  b.update = (t) => {
    fire.scale.set(1 + Math.sin(t * 13) * 0.08, 0.85 + Math.sin(t * 9.3) * 0.15 + Math.sin(t * 21) * 0.06, 1 + Math.cos(t * 11) * 0.08);
    fire.rotation.y = t * 0.7;
  };
  return b;
}

function almacen(): BuildingModel {
  const M = buildingMaterials();
  const b = base(2.8, 1.8);
  const posts: THREE.BufferGeometry[] = [];
  for (const x of [-1.15, 0, 1.15]) for (const z of [-0.7, 0.7]) posts.push(paint(at(new THREE.CylinderGeometry(0.06, 0.07, 1.0, 5), x, 0.5, z), 0x5e4630, 0.2));
  b.foundation.add(mesh(merge(posts), M.vc));
  const st: THREE.BufferGeometry[] = [];
  st.push(paint(at(new THREE.BoxGeometry(2.6, 0.08, 1.6), 0, 1.0, 0), 0x7a5a3c, 0.1));
  for (const x of [-1.2, 1.2]) for (const z of [-0.72, 0.72]) st.push(paint(at(new THREE.CylinderGeometry(0.04, 0.04, 1.0, 4), x, 1.5, z), 0x5e4630));
  st.push(paint(at(new THREE.CylinderGeometry(0.035, 0.035, 2.6, 4), 0, 2.0, 0, 1, 1, 1, 0, 0, Math.PI / 2), 0x5e4630));
  // notched-log ladder
  st.push(paint(at(new THREE.CylinderGeometry(0.06, 0.07, 1.25, 5), 1.45, 0.55, 0.3, 1, 1, 1, 0, 0, 0.45), 0x6b5035));
  b.structure.add(mesh(merge(st), M.vc));
  const roofL = mesh(at(new THREE.BoxGeometry(2.9, 0.08, 1.15), 0, 0, 0), M.thatch); roofL.position.set(0, 1.68, -0.42); roofL.rotation.x = 0.68;
  const roofR = mesh(at(new THREE.BoxGeometry(2.9, 0.08, 1.15), 0, 0, 0), M.thatch); roofR.position.set(0, 1.68, 0.42); roofR.rotation.x = -0.68;
  const walls = mesh(at(new THREE.BoxGeometry(2.5, 0.55, 1.4), 0, 1.31, 0), M.thatchDark);
  // ceramic jars (greda)
  const pots: THREE.BufferGeometry[] = [];
  const prof = [new THREE.Vector2(0.0, 0), new THREE.Vector2(0.1, 0.01), new THREE.Vector2(0.16, 0.12), new THREE.Vector2(0.14, 0.26), new THREE.Vector2(0.07, 0.33), new THREE.Vector2(0.08, 0.38)];
  for (let i = 0; i < 5; i++) pots.push(paint(at(new THREE.LatheGeometry(prof, 9), -1.0 + i * 0.5, 0.02, 1.15 + (i % 2) * 0.15, 1 + (i % 3) * 0.15, 1 + (i % 3) * 0.15, 1 + (i % 3) * 0.15), i % 2 ? 0x9a5534 : 0xb06a42, 0.15, i));
  b.finish.add(roofL, roofR, walls, mesh(merge(pots), M.vc));
  return b;
}

function huerto(): BuildingModel {
  const M = buildingMaterials();
  const b = base(3.9, 3.9);
  const soil = mesh(at(new THREE.BoxGeometry(3.7, 0.08, 3.7), 0, 0.04, 0), M.soil, false);
  b.foundation.add(soil);
  const furrows: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) furrows.push(paint(at(new THREE.BoxGeometry(0.28, 0.1, 3.5), -1.5 + i * 0.5, 0.1, 0), 0x4a3726, 0.15, i));
  b.structure.add(mesh(merge(furrows), M.vc));
  // fence of stakes and rails
  const fence: THREE.BufferGeometry[] = [];
  for (let i = 0; i <= 8; i++) for (const s of [-1, 1]) {
    fence.push(paint(at(new THREE.CylinderGeometry(0.025, 0.03, 0.55, 4), -1.9 + i * 0.475, 0.27, s * 1.9), 0x6b5035, 0.2, i));
    fence.push(paint(at(new THREE.CylinderGeometry(0.025, 0.03, 0.55, 4), s * 1.9, 0.27, -1.9 + i * 0.475), 0x6b5035, 0.2, i + 20));
  }
  for (const s of [-1, 1]) {
    fence.push(paint(at(new THREE.CylinderGeometry(0.018, 0.018, 3.8, 3), 0, 0.4, s * 1.9, 1, 1, 1, 0, 0, Math.PI / 2), 0x7a5c3e));
    fence.push(paint(at(new THREE.CylinderGeometry(0.018, 0.018, 3.8, 3), s * 1.9, 0.4, 0, 1, 1, 1, 0, Math.PI / 2, 0), 0x7a5c3e));
  }
  b.finish.add(mesh(merge(fence), M.vc));
  // crops: potatoes (low bushes), maize (tall) and quinoa (reddish panicles)
  const plant = merge([
    paint(at(new THREE.ConeGeometry(0.03, 0.9, 4), 0, 0.45, 0), 0x6d8a3a, 0.2),
    paint(at(new THREE.PlaneGeometry(0.08, 0.45), 0.08, 0.5, 0, 1, 1, 1, 0, 0, -0.8), 0x5f7d32, 0.2),
    paint(at(new THREE.PlaneGeometry(0.08, 0.45), -0.08, 0.35, 0, 1, 1, 1, 0.9, 0, 0.8), 0x5f7d32, 0.2),
    paint(at(new THREE.ConeGeometry(0.06, 0.2, 5), 0, 0.92, 0), 0xb08a48, 0.15),
  ]);
  const n = 7 * 7;
  const crops = new THREE.InstancedMesh(plant, M.crop, n);
  crops.castShadow = true;
  const baseM: THREE.Matrix4[] = [];
  const d = new THREE.Object3D();
  const palette = [new THREE.Color(1, 1, 1), new THREE.Color(0.75, 0.95, 0.7), new THREE.Color(1.25, 0.8, 0.7)];
  let k = 0;
  for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) {
    d.position.set(-1.5 + i * 0.5 + (Math.random() - 0.5) * 0.06, 0.12, -1.5 + j * 0.5 + (Math.random() - 0.5) * 0.06);
    d.rotation.y = Math.random() * 6.28;
    const kind = i < 3 ? 0 : i < 5 ? 1 : 2;
    d.scale.setScalar(kind === 1 ? 0.55 : kind === 2 ? 0.7 : 1);
    d.updateMatrix();
    baseM.push(d.matrix.clone());
    crops.setMatrixAt(k, d.matrix); crops.setColorAt(k, palette[kind]); k++;
  }
  b.finish.add(crops);
  b.crops = crops; b.cropBase = baseM;
  const tmp = new THREE.Matrix4(), sc = new THREE.Matrix4();
  b.update = (_t, growth, season) => {
    const g = season === 3 ? 0 : 0.08 + growth * 0.92;
    for (let i = 0; i < n; i++) {
      sc.makeScale(Math.max(0.001, 0.4 + g * 0.6), Math.max(0.001, g), Math.max(0.001, 0.4 + g * 0.6));
      tmp.copy(baseM[i]).multiply(sc);
      crops.setMatrixAt(i, tmp);
    }
    crops.instanceMatrix.needsUpdate = true;
  };
  return b;
}

function taller(): BuildingModel {
  const M = buildingMaterials();
  const b = base(1.9, 1.9);
  const posts: THREE.BufferGeometry[] = [];
  for (const [x, z, h] of [[-0.8, -0.8, 1.6], [0.8, -0.8, 1.6], [-0.8, 0.8, 1.15], [0.8, 0.8, 1.15]]) posts.push(paint(at(new THREE.CylinderGeometry(0.05, 0.06, h, 5), x, h / 2, z), 0x5e4630, 0.2));
  b.foundation.add(mesh(merge(posts), M.vc));
  const st: THREE.BufferGeometry[] = [];
  st.push(paint(at(new THREE.BoxGeometry(1.0, 0.08, 0.45), 0, 0.55, -0.2), 0x7a5a3c, 0.1));
  for (const x of [-0.42, 0.42]) st.push(paint(at(new THREE.BoxGeometry(0.08, 0.5, 0.4), x, 0.27, -0.2), 0x6b4f35));
  // log pile and stone pile
  for (let i = 0; i < 6; i++) st.push(paint(at(new THREE.CylinderGeometry(0.07, 0.07, 0.8, 6), 0.55, 0.08 + Math.floor(i / 3) * 0.13, 0.35 + (i % 3) * 0.15, 1, 1, 1, 0, Math.PI / 2, 0), 0x6b4f35, 0.2, i));
  for (let i = 0; i < 6; i++) st.push(paint(jitterVerts(at(new THREE.DodecahedronGeometry(0.1, 0), -0.5 + (i % 3) * 0.17, 0.08 + Math.floor(i / 3) * 0.12, 0.45), 0.03, i + 4), 0x85827a, 0.25, i));
  // axe and tools on the bench
  st.push(paint(at(new THREE.CylinderGeometry(0.02, 0.02, 0.45, 4), -0.15, 0.62, -0.2, 1, 1, 1, 0, 0, Math.PI / 2), 0x8a6a48));
  st.push(paint(at(new THREE.BoxGeometry(0.1, 0.12, 0.04), -0.38, 0.62, -0.2), 0x4a4a48));
  b.structure.add(mesh(merge(st), M.vc));
  const roof = mesh(at(new THREE.BoxGeometry(2.0, 0.08, 2.0), 0, 0, 0), M.thatch);
  roof.position.set(0, 1.42, 0); roof.rotation.x = 0.26;
  b.finish.add(roof);
  return b;
}

function pesca(): BuildingModel {
  const M = buildingMaterials();
  const b = base(1.9, 1.9);
  const plat: THREE.BufferGeometry[] = [];
  for (const x of [-0.6, 0, 0.6, 1.2]) for (const z of [-0.6, 0.6]) plat.push(paint(at(new THREE.CylinderGeometry(0.05, 0.05, 1.0, 5), x, 0.0, z), 0x4e3a28, 0.2));
  b.foundation.add(mesh(merge(plat), M.vc));
  const st: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) st.push(paint(at(new THREE.BoxGeometry(0.2, 0.06, 1.5), -0.75 + i * 0.25, 0.3, 0), 0x7a5a3c, 0.15, i));
  // fish weir: arc of stakes out into the water (+x)
  for (let i = 0; i < 11; i++) { const a = -1.1 + i * 0.22; st.push(paint(at(new THREE.CylinderGeometry(0.03, 0.035, 0.9, 4), 1.6 + Math.cos(a) * 0.9, 0.05, Math.sin(a) * 1.4), 0x5a4430, 0.2, i)); }
  b.structure.add(mesh(merge(st), M.vc));
  const fin: THREE.BufferGeometry[] = [];
  // drying rack with fish
  for (const z of [-0.5, 0.5]) fin.push(paint(at(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 4), -0.6, 0.75, z), 0x5e4630));
  fin.push(paint(at(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 4), -0.6, 1.15, 0, 1, 1, 1, 0, Math.PI / 2, 0), 0x5e4630));
  for (let i = 0; i < 5; i++) fin.push(paint(at(new THREE.SphereGeometry(0.06, 5, 4), -0.6, 1.0, -0.4 + i * 0.2, 0.6, 2.2, 1), 0x8a9098, 0.2, i));
  // dugout canoe (wampo)
  const canoe = new THREE.CylinderGeometry(0.18, 0.18, 1.6, 8, 1, false, 0, Math.PI);
  canoe.rotateZ(Math.PI / 2); canoe.rotateX(Math.PI); canoe.translate(0.4, 0.38, -1.15);
  fin.push(paint(canoe, 0x5a4026, 0.1));
  b.finish.add(mesh(merge(fin), M.vc));
  return b;
}

const FACTORIES: Record<string, () => BuildingModel> = { ruka, fogon, almacen, huerto, taller, pesca };
export function createBuildingModel(type: string): BuildingModel { return (FACTORIES[type] ?? taller)(); }

/** Show construction stage for progress p in [0,1]. */
export function applyProgress(m: BuildingModel, p: number, done: boolean) {
  const s = (a: number, b: number) => Math.max(0, Math.min(1, (p - a) / (b - a)));
  m.prep.visible = !done;
  m.foundation.visible = done || p > 0.12;
  m.foundation.scale.y = done ? 1 : Math.max(0.05, s(0.12, 0.35));
  m.structure.visible = done || p > 0.35;
  m.structure.scale.y = done ? 1 : Math.max(0.05, s(0.35, 0.75));
  m.finish.visible = done || p > 0.75;
  const f = done ? 1 : s(0.75, 1);
  m.finish.scale.set(0.85 + f * 0.15, Math.max(0.05, f), 0.85 + f * 0.15);
}
