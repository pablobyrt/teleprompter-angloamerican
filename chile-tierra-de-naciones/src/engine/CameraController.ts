import * as THREE from 'three';
import { MAP_SIZE } from '../terrain/TerrainGenerator';

/**
 * Isometric-perspective RTS camera: orbit around a ground target with smooth zoom
 * (mouse wheel), rotation (Q/E or right-drag), tilt (R/F) and panning (WASD, arrows,
 * screen edges, middle-drag).
 */
export class CameraController {
  camera: THREE.PerspectiveCamera;
  target = new THREE.Vector3(40, 0, 64);
  yaw = Math.PI * 0.25;
  pitch = 0.72;
  distance = 30;
  private goal = { x: 40, z: 64, yaw: Math.PI * 0.25, pitch: 0.72, distance: 30 };
  keys = new Set<string>();
  edge = { x: 0, y: 0 };
  edgeScroll = true;
  moved = false;
  minDist = 9; maxDist = 110;

  constructor(aspect: number, private heightAt: (x: number, z: number) => number) {
    this.camera = new THREE.PerspectiveCamera(38, aspect, 0.3, 600);
  }

  focus(x: number, z: number, instant = false) {
    this.goal.x = x; this.goal.z = z;
    if (instant) { this.target.x = x; this.target.z = z; }
  }
  zoom(delta: number) { this.goal.distance = THREE.MathUtils.clamp(this.goal.distance * Math.pow(1.0015, delta), this.minDist, this.maxDist); this.moved = true; }
  rotate(dYaw: number, dPitch = 0) { this.goal.yaw += dYaw; this.goal.pitch = THREE.MathUtils.clamp(this.goal.pitch + dPitch, 0.45, 1.35); this.moved = true; }
  pan(dx: number, dz: number) {
    const s = this.distance * 0.0025;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.goal.x += (-dx * fz - dz * fx) * s * -1;
    this.goal.z += (dx * fx - dz * fz) * s * -1;
    this.moved = true;
  }

  update(dt: number) {
    const sp = this.distance * 0.9 * dt;
    let mx = 0, mz = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) mz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) mz += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
    if (this.edgeScroll) { mx += this.edge.x; mz += this.edge.y; }
    if (mx || mz) {
      // forward = from camera towards target on the ground plane
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
      this.goal.x += (rx * mx - fx * mz) * sp;
      this.goal.z += (rz * mx - fz * mz) * sp;
      this.moved = true;
    }
    if (this.keys.has('KeyQ')) this.rotate(-dt * 1.6);
    if (this.keys.has('KeyE')) this.rotate(dt * 1.6);
    if (this.keys.has('KeyR')) this.rotate(0, dt * 0.8);
    if (this.keys.has('KeyF')) this.rotate(0, -dt * 0.8);
    this.goal.x = THREE.MathUtils.clamp(this.goal.x, 4, MAP_SIZE - 4);
    this.goal.z = THREE.MathUtils.clamp(this.goal.z, 4, MAP_SIZE - 4);
    const k = 1 - Math.exp(-dt * 8);
    this.target.x += (this.goal.x - this.target.x) * k;
    this.target.z += (this.goal.z - this.target.z) * k;
    this.yaw += (this.goal.yaw - this.yaw) * k;
    this.pitch += (this.goal.pitch - this.pitch) * k;
    this.distance += (this.goal.distance - this.distance) * k;
    const ground = Math.max(0, this.heightAt(this.target.x, this.target.z));
    this.target.y += (ground - this.target.y) * k;
    // closer zoom → slightly lower angle (more cinematic), far zoom → more top-down
    const pitch = this.pitch + (this.distance - 30) * 0.005;
    const p = THREE.MathUtils.clamp(pitch, 0.4, 1.4);
    const cx = this.target.x + Math.sin(this.yaw) * Math.cos(p) * this.distance;
    const cz = this.target.z + Math.cos(this.yaw) * Math.cos(p) * this.distance;
    let cy = this.target.y + Math.sin(p) * this.distance;
    cy = Math.max(cy, this.heightAt(cx, cz) + 2);
    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(this.target);
  }
}
