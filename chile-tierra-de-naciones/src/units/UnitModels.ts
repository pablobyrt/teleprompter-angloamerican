import * as THREE from 'three';
import { paint, merge, at } from '../engine/geom';

/**
 * Procedural people and animals with realistic proportions (≈7.5 heads tall) and simple
 * skeletal animation via pivot groups. Clothing uses muted natural dyes.
 */
const matCache = new Map<number, THREE.MeshStandardMaterial>();
function mat(color: number) {
  let m = matCache.get(color);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: 0.92 }); matCache.set(color, m); }
  return m;
}
const vc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
const SKIN = 0x9a6a4a, HAIR = 0x1a1410;

export interface PersonRig {
  root: THREE.Group; body: THREE.Group;
  legL: THREE.Group; legR: THREE.Group; armL: THREE.Group; armR: THREE.Group;
  carry: THREE.Mesh; tool: THREE.Group; ring: THREE.Mesh;
}

const CARRY_COLORS: Record<string, number> = { wood: 0x6b4f35, food: 0x9b6a2a, stone: 0x8a877e, clay: 0xa0573a, fibers: 0xb0a060, tools: 0x5a6670, pinon: 0x7a4a2a };

export function createPerson(clothing: number, female: boolean, ai: boolean): PersonRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const add = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(g, m); o.castShadow = true; parent.add(o); return o; };
  const legLen = 0.4;
  const mkLeg = (x: number) => {
    const g = new THREE.Group(); g.position.set(x, legLen, 0);
    add(g, at(new THREE.CylinderGeometry(0.045, 0.04, legLen, 5), 0, -legLen / 2, 0), mat(female ? clothing : 0x4a3a2c));
    add(g, at(new THREE.BoxGeometry(0.07, 0.035, 0.12), 0, -legLen + 0.017, 0.02), mat(0x3a2a1e));
    body.add(g); return g;
  };
  const legL = mkLeg(-0.06), legR = mkLeg(0.06);
  // torso: poncho (makuñ) or dress (küpam) with shawl
  if (female) {
    add(body, at(new THREE.CylinderGeometry(0.1, 0.17, 0.5, 8), 0, 0.42, 0), mat(clothing));
    add(body, at(new THREE.CylinderGeometry(0.13, 0.15, 0.12, 8), 0, 0.62, 0), mat(0x5a2e2a));
  } else {
    add(body, at(new THREE.CylinderGeometry(0.09, 0.2, 0.34, 8), 0, 0.55, 0), mat(clothing));
  }
  add(body, at(new THREE.CylinderGeometry(0.08, 0.1, 0.12, 6), 0, 0.68, 0), mat(clothing));
  // head, hair, headband
  add(body, at(new THREE.SphereGeometry(0.075, 10, 8), 0, 0.82, 0, 0.95, 1.1, 1), mat(SKIN));
  add(body, at(new THREE.SphereGeometry(0.08, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 0.835, -0.008), mat(HAIR));
  if (female) add(body, at(new THREE.CylinderGeometry(0.05, 0.03, 0.26, 6), 0, 0.72, -0.07), mat(HAIR));
  else add(body, at(new THREE.TorusGeometry(0.077, 0.012, 4, 14), 0, 0.84, 0, 1, 1, 1, 0, Math.PI / 2, 0), mat(ai ? 0x8a6a2a : 0x7a2a26));
  const mkArm = (x: number) => {
    const g = new THREE.Group(); g.position.set(x, 0.7, 0);
    add(g, at(new THREE.CylinderGeometry(0.03, 0.028, 0.32, 5), 0, -0.16, 0), mat(clothing));
    add(g, at(new THREE.SphereGeometry(0.03, 5, 4), 0, -0.33, 0), mat(SKIN));
    body.add(g); return g;
  };
  const armL = mkArm(-0.13), armR = mkArm(0.13);
  // tool held in right hand while working
  const tool = new THREE.Group();
  add(tool, at(new THREE.CylinderGeometry(0.012, 0.012, 0.36, 4), 0, -0.3, 0.1, 1, 1, 1, 0, Math.PI / 2, 0), mat(0x8a6a48));
  add(tool, at(new THREE.BoxGeometry(0.04, 0.08, 0.03), 0, -0.3, 0.27), mat(0x555552));
  armR.add(tool); tool.visible = false;
  // load carried on the back/shoulder
  const carry = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.14), mat(0xffffff));
  carry.position.set(0, 0.66, -0.15); carry.castShadow = true; carry.visible = false;
  body.add(carry);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.32, 24), new THREE.MeshBasicMaterial({ color: 0x9fe08a, transparent: true, opacity: 0.85, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; ring.visible = false; ring.renderOrder = 2;
  root.add(ring);
  return { root, body, legL, legR, armL, armR, carry, tool, ring };
}

export function animatePerson(r: PersonRig, anim: string, t: number, carry: string | null) {
  const walk = anim === 'walk' || anim === 'carry';
  const w = walk ? Math.sin(t * 9) : 0;
  r.legL.rotation.x = w * 0.6; r.legR.rotation.x = -w * 0.6;
  r.body.position.y = walk ? Math.abs(Math.cos(t * 9)) * 0.025 : 0;
  r.tool.visible = anim === 'work';
  if (anim === 'work') {
    const s = Math.sin(t * 6);
    r.armR.rotation.x = -1.2 + s * 1.0; r.armL.rotation.x = -0.6 + s * 0.5;
    r.body.rotation.x = 0.15 + Math.max(0, s) * 0.12;
  } else {
    r.armL.rotation.x = carry ? -0.4 : -w * 0.5; r.armR.rotation.x = carry ? -0.4 : w * 0.5;
    r.body.rotation.x = carry ? 0.08 : 0;
  }
  if (carry) {
    r.carry.visible = true;
    (r.carry.material as THREE.MeshStandardMaterial) = mat(CARRY_COLORS[carry] ?? 0x888888);
  } else r.carry.visible = false;
}

export function createAnimal(species: 'pudu' | 'huemul' | 'guanaco', male: boolean) {
  const root = new THREE.Group();
  const s = species === 'huemul' ? 1 : 0.55;
  const col = species === 'huemul' ? 0x7a6448 : 0x6e4a30;
  const parts: THREE.BufferGeometry[] = [
    paint(at(new THREE.SphereGeometry(0.22, 8, 6), 0, 0.5, 0, 1, 0.85, 1.75), col, 0.08),
    paint(at(new THREE.CylinderGeometry(0.06, 0.08, 0.3, 6), 0, 0.68, 0.32, 1, 1, 1, 0, 0.7, 0), col, 0.08),
    paint(at(new THREE.SphereGeometry(0.085, 7, 5), 0, 0.82, 0.45, 0.9, 0.9, 1.5), col, 0.08),
    paint(at(new THREE.SphereGeometry(0.03, 4, 3), 0, 0.8, 0.57), 0x1a1410),
    paint(at(new THREE.ConeGeometry(0.035, 0.1, 4), 0.06, 0.92, 0.4), col), paint(at(new THREE.ConeGeometry(0.035, 0.1, 4), -0.06, 0.92, 0.4), col),
  ];
  if (male) for (const x of [-0.04, 0.04]) {
    parts.push(paint(at(new THREE.CylinderGeometry(0.01, 0.012, 0.22, 3), x, 1.0, 0.42, 1, 1, 1, 0, 0, x > 0 ? -0.3 : 0.3), 0xcfc2a8));
    if (species === 'huemul') parts.push(paint(at(new THREE.CylinderGeometry(0.008, 0.01, 0.12, 3), x * 2.2, 1.08, 0.38, 1, 1, 1, 0, -0.5, 0), 0xcfc2a8));
  }
  const body = new THREE.Mesh(merge(parts), vc); body.castShadow = true;
  root.add(body);
  const legs: THREE.Group[] = [];
  for (const [x, z] of [[-0.09, 0.22], [0.09, 0.22], [-0.09, -0.22], [0.09, -0.22]]) {
    const g = new THREE.Group(); g.position.set(x, 0.42, z);
    const l = new THREE.Mesh(at(new THREE.CylinderGeometry(0.022, 0.016, 0.42, 4), 0, -0.21, 0), mat(0x4e3a28)); l.castShadow = true;
    g.add(l); root.add(g); legs.push(g);
  }
  root.scale.setScalar(s);
  return { root, legs };
}
