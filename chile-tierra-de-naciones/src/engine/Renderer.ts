import * as THREE from 'three';
import { PostFX } from './PostFX';
import type { World } from '../world/World';
import type { Entity } from '../world/types';
import { TerrainMesh } from '../terrain/TerrainMesh';
import { NatureRenderer } from '../resources/NatureRenderer';
import { createBuildingModel, applyProgress, BuildingModel } from '../buildings/BuildingModels';
import { createPerson, animatePerson, createAnimal, PersonRig } from '../units/UnitModels';
import { ParticleSystem, Precipitation } from './Particles';
import { CameraController } from './CameraController';
import { windUniforms } from './geom';
import { Biome, MAP_SIZE, WATER_LEVEL } from '../terrain/TerrainGenerator';
import { BUILDINGS } from '../world/defs';

export type Quality = 'low' | 'medium' | 'high';

interface BuildingView { model: BuildingModel; type: string; sel: THREE.LineLoop }
interface AnimalView { root: THREE.Group; legs: THREE.Group[] }

/**
 * Rendering layer: reads the simulation state and keeps Three.js objects in sync.
 * Never mutates the simulation.
 */
export class Renderer {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  cam: CameraController;
  terrain: TerrainMesh;
  nature: NatureRenderer;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  private sky: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private units = new Map<number, PersonRig>();
  private animals = new Map<number, AnimalView>();
  private buildings = new Map<number, BuildingView>();
  private fireLights: THREE.PointLight[] = [];
  smoke = new ParticleSystem(2500);
  sparks = new ParticleSystem(600, true);
  precip = new Precipitation();
  private ghost: THREE.Group | null = null;
  private ghostType = '';
  private ghostTiles: THREE.Mesh;
  private marker: THREE.Mesh;
  private markerT = 10;
  private birds: { obj: THREE.Group; wings: THREE.Mesh[]; a: number; r: number; cx: number; cz: number; h: number; s: number }[] = [];
  selected = new Set<number>();
  quality: Quality;
  private time = 0;
  private post: PostFX | null = null;
  private pmrem: THREE.PMREMGenerator;
  private envScene = new THREE.Scene();
  private envSky: THREE.Mesh;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envKey = '';
  private envT = 99;
  private wear = new Float32Array((MAP_SIZE + 1) * (MAP_SIZE + 1));
  private wearT = 0;
  private wearDirty = 0;

  constructor(canvas: HTMLCanvasElement, private world: World, quality: Quality) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, quality === 'high' ? 2 : quality === 'medium' ? 1.5 : 1));
    this.renderer.shadowMap.enabled = quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.pmrem = new THREE.PMREMGenerator(this.renderer);

    this.cam = new CameraController(canvas.clientWidth / Math.max(1, canvas.clientHeight), (x, z) => world.height(x, z));
    const ps = world.player;
    this.cam.focus(ps.fireX + 2, ps.fireZ + 3, true);

    this.scene.fog = new THREE.Fog(0xb8c4c8, 60, 220);
    this.hemi = new THREE.HemisphereLight(0xcfe0f0, 0x5a4a32, 0.5);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
    this.sun.castShadow = quality !== 'low';
    const sm = quality === 'high' ? 4096 : 2048;
    this.sun.shadow.mapSize.set(sm, sm);
    const sc = this.sun.shadow.camera;
    sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 1; sc.far = 200;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);

    // sky dome with vertical gradient
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(0x6f9cc8) }, bottom: { value: new THREE.Color(0xdfe6e4) }, sunDir: { value: new THREE.Vector3(0.3, 0.8, 0.4) }, sunCol: { value: new THREE.Color(0xfff0d8) }, haze: { value: 0 } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunCol; uniform float haze; varying vec3 vP;
        void main(){
          vec3 d = normalize(vP);
          float h = clamp(d.y * 1.6 + 0.15, 0.0, 1.0);
          vec3 c = mix(bottom, top, pow(h, 0.8));
          float s = max(dot(d, normalize(sunDir)), 0.0);
          c += sunCol * (pow(s, 900.0) * 6.0 * (1.0 - haze) + pow(s, 24.0) * 0.35 + pow(s, 4.0) * 0.12) ;
          c = mix(c, bottom, haze * 0.6 * (1.0 - h));
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), this.skyMat);
    this.scene.add(this.sky);
    // the same sky, alone in a scene, is baked into an environment map for image-based lighting
    this.envSky = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), this.skyMat);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(10, 24), new THREE.MeshBasicMaterial({ color: 0x4a4a30 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.5;
    this.envScene.add(this.envSky, ground);

    this.terrain = new TerrainMesh(world.terrain);
    this.scene.add(this.terrain.mesh, this.terrain.water);
    this.nature = new NatureRenderer(world, quality);
    this.scene.add(this.nature.group);
    this.scene.add(this.smoke.points, this.sparks.points, this.precip.rain, this.precip.snow);
    for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xff9a40, 0, 9, 1.6); this.scene.add(l); this.fireLights.push(l); }

    this.ghostTiles = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x66ff66, transparent: true, opacity: 0.25, depthWrite: false }));
    this.ghostTiles.rotation.x = -Math.PI / 2; this.ghostTiles.visible = false; this.ghostTiles.renderOrder = 3;
    this.scene.add(this.ghostTiles);
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.42, 24), new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, depthWrite: false }));
    this.marker.rotation.x = -Math.PI / 2; this.marker.visible = false;
    this.scene.add(this.marker);
    this.createBirds();
    if (quality !== 'low') this.post = new PostFX(this.renderer, this.scene, this.cam.camera, quality);
    this.resize();
  }

  resize() {
    const c = this.renderer.domElement;
    const w = c.clientWidth, h = c.clientHeight;
    this.renderer.setSize(w, h, false);
    this.cam.camera.aspect = w / Math.max(1, h);
    this.cam.camera.updateProjectionMatrix();
    this.post?.setSize(w, h);
  }

  showMarker(x: number, z: number, color = 0xffe08a) {
    this.marker.position.set(x, this.world.height(x, z) + 0.08, z);
    (this.marker.material as THREE.MeshBasicMaterial).color.setHex(color);
    this.markerT = 0; this.marker.visible = true;
  }

  setGhost(type: string | null, tx = 0, tz = 0, ok = true) {
    if (!type) { if (this.ghost) { this.scene.remove(this.ghost); this.ghost = null; } this.ghostTiles.visible = false; this.ghostType = ''; return; }
    if (type !== this.ghostType) {
      if (this.ghost) this.scene.remove(this.ghost);
      const m = createBuildingModel(type);
      applyProgress(m, 1, true);
      m.root.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) { mesh.castShadow = false; const mat = (mesh.material as THREE.Material).clone(); mat.transparent = true; mat.opacity = 0.6; mat.depthWrite = false; mesh.material = mat; }
      });
      this.ghost = m.root; this.ghostType = type;
      this.scene.add(this.ghost);
    }
    const [w, h] = BUILDINGS[type].footprint;
    const cx = tx + w / 2, cz = tz + h / 2;
    const y = this.footprintHeight(tx, tz, w, h);
    this.ghost!.position.set(cx, y, cz);
    this.ghostTiles.visible = true;
    this.ghostTiles.scale.set(w, h, 1);
    this.ghostTiles.position.set(cx, y + 0.1, cz);
    (this.ghostTiles.material as THREE.MeshBasicMaterial).color.setHex(ok ? 0x66ff66 : 0xff5544);
  }

  private footprintHeight(tx: number, tz: number, w: number, h: number) {
    let m = -99;
    for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) m = Math.max(m, this.world.height(tx + i, tz + j));
    let avg = 0; let n = 0;
    for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) { avg += this.world.height(tx + i, tz + j); n++; }
    return Math.max(WATER_LEVEL + 0.02, (avg / n) * 0.5 + m * 0.5 - 0.05);
  }

  private createBirds() {
    const mat = new THREE.MeshStandardMaterial({ color: 0x2a2622, side: THREE.DoubleSide });
    for (let f = 0; f < 3; f++) {
      const cx = 20 + Math.random() * 90, cz = 20 + Math.random() * 90;
      for (let i = 0; i < 5; i++) {
        const obj = new THREE.Group();
        const wings: THREE.Mesh[] = [];
        for (const s of [-1, 1]) { const g = new THREE.PlaneGeometry(0.35, 0.12); g.translate(0.175 * s, 0, 0); const w = new THREE.Mesh(g, mat); w.rotation.x = -Math.PI / 2; obj.add(w); wings.push(w); }
        const body = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.2, 4), mat); body.rotation.x = Math.PI / 2; obj.add(body);
        this.scene.add(obj);
        this.birds.push({ obj, wings, a: Math.random() * 6.28, r: 10 + i * 1.3, cx, cz, h: 14 + i * 0.6 + Math.random(), s: 0.25 + Math.random() * 0.04 });
      }
    }
  }

  /** Main per-frame sync from simulation state. */
  render(dt: number) {
    const w = this.world;
    this.time += dt;
    const cal = w.cal;
    const weather = w.state.weather;
    this.cam.update(dt);
    windUniforms.uTime.value = this.time;
    windUniforms.uWind.value += ((0.25 + weather.wind * 1.2) - windUniforms.uWind.value) * Math.min(1, dt);

    // --- lighting: always daytime; the season sets the sun's height and the weather adds clouds/fog
    const ang = (cal.dayFraction - 0.25) * Math.PI * 2;
    const sunDir = new THREE.Vector3(Math.cos(ang) * 0.8, Math.sin(ang), 0.45 + (cal.season === 3 ? 0.35 : 0)).normalize();
    const day = cal.daylight;
    const cloud = weather.kind === 'clear' ? 0 : weather.kind === 'cloudy' ? 0.35 : weather.kind === 'fog' ? 0.45 : 0.6 * Math.max(0.5, weather.intensity);
    const t = this.cam.target;
    const lightDir = sunDir.y > 0 ? sunDir : new THREE.Vector3(-sunDir.x, 0.6, 0.3).normalize(); // moonlight
    this.sun.position.set(t.x + lightDir.x * 80, t.y + lightDir.y * 80, t.z + lightDir.z * 80);
    this.sun.target.position.copy(t);
    const half = THREE.MathUtils.clamp(this.cam.distance * 1.15, 18, 60);
    const sc = this.sun.shadow.camera;
    if (Math.abs(sc.right - half) > 1) { sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.updateProjectionMatrix(); }
    this.skyMat.uniforms.sunDir.value.copy(sunDir);
    this.skyMat.uniforms.haze.value = cloud;
    const warm = Math.max(0, 1 - Math.abs(Math.sin(ang)) * 1.6); // dawn/dusk warmth
    const sunCol = new THREE.Color(0xfff2de).lerp(new THREE.Color(0xffa860), warm * 0.7);
    if (sunDir.y <= 0) sunCol.set(0xa8bce8);
    this.sun.color.copy(sunCol);
    this.sun.intensity = sunDir.y > 0 ? (0.5 + day * 2.1) * (1 - cloud * 0.65) : 0.75 * (1 - cloud * 0.5);
    this.hemi.intensity = 0.55 + day * 0.45 - cloud * 0.1;
    this.hemi.color.set(day > 0.25 ? 0xcfe0f0 : 0x7088b8);
    const skyTop = new THREE.Color(0x1a2640).lerp(new THREE.Color(0x5f8fc0), day).lerp(new THREE.Color(0x8a9298), cloud * 0.8);
    const skyBot = new THREE.Color(0x34405a).lerp(new THREE.Color(0xdfe4e0), day).lerp(new THREE.Color(0xffb070), warm * day * 0.45).lerp(new THREE.Color(0xa8b0b2), cloud * 0.6);
    this.skyMat.uniforms.top.value.copy(skyTop); this.skyMat.uniforms.bottom.value.copy(skyBot);
    this.skyMat.uniforms.sunCol.value.copy(sunCol);
    this.updateEnvironment(dt, cal.season, weather.kind);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(skyBot);
    const fogNear = weather.kind === 'fog' ? 8 : weather.kind === 'snow' || weather.kind === 'storm' ? 25 : 70;
    fog.near += (fogNear - fog.near) * Math.min(1, dt * 0.5);
    fog.far += ((weather.kind === 'fog' ? 70 : weather.kind === 'snow' ? 120 : 260) - fog.far) * Math.min(1, dt * 0.5);
    this.sky.position.copy(this.cam.camera.position);
    this.renderer.toneMappingExposure = 1.0 + day * 0.1;

    const explored = countBits(w.state.explored);
    this.terrain.update(this.time, cal.season, cal.seasonProgress, cal.seasonIndex, (i, j) => w.isExplored(i, j), explored);
    this.nature.update(dt, this.cam.distance, cal.season, explored);

    this.syncBuildings(dt, day);
    this.syncUnits(dt);
    this.trackWear(dt);
    this.syncAnimals(dt);
    this.processSimEvents();

    // birds (daytime)
    for (const b of this.birds) {
      b.a += dt * b.s;
      b.obj.visible = day > 0.3 && weather.kind !== 'storm';
      b.obj.position.set(b.cx + Math.cos(b.a) * b.r, b.h + Math.sin(b.a * 3) * 0.5, b.cz + Math.sin(b.a) * b.r);
      b.obj.rotation.y = -b.a;
      const flap = Math.sin(this.time * 10 + b.r) * 0.5;
      b.wings[0].rotation.y = flap; b.wings[1].rotation.y = -flap;
    }

    // marker
    if (this.marker.visible) {
      this.markerT += dt;
      const s = 1 + this.markerT * 1.5;
      this.marker.scale.set(s, s, s);
      (this.marker.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - this.markerT * 1.5);
      if (this.markerT > 0.7) this.marker.visible = false;
    }

    this.smoke.update(dt, weather.wind * 0.8);
    this.sparks.update(dt, weather.wind * 0.5);
    this.precip.update(dt, t.x, t.z, weather.kind, weather.intensity, weather.wind, Math.min(40, this.cam.distance * 0.9));
    if (this.post) this.post.render(); else this.renderer.render(this.scene, this.cam.camera);
  }

  /** Footsteps slowly wear dirt paths into the grass; unused paths grow back. */
  private trackWear(dt: number) {
    const w = this.world;
    this.wearT += dt;
    if (this.wearT < 0.5) return;
    const step = this.wearT; this.wearT = 0;
    const W = MAP_SIZE + 1;
    for (const e of w.state.entities) {
      if (!e.unit || !e.unit.path.length) continue;
      const i = Math.round(e.x), j = Math.round(e.z);
      if (i < 0 || j < 0 || i >= W || j >= W) continue;
      const k = j * W + i;
      this.wear[k] = Math.min(1, this.wear[k] + 0.012 * step);
      this.wearDirty += step;
    }
    if (this.wearDirty > 6) {
      this.wearDirty = 0;
      for (let k = 0; k < this.wear.length; k++) this.wear[k] *= 0.995;
      // soften so paths are a couple of metres wide
      const src = this.wear, out = new Float32Array(src.length);
      for (let j = 1; j < W - 1; j++) for (let i = 1; i < W - 1; i++) {
        const k = j * W + i;
        out[k] = Math.max(src[k], (src[k - 1] + src[k + 1] + src[k - W] + src[k + W]) * 0.22);
      }
      this.wear = out;
      this.terrain.setWear(this.wear);
    }
  }

  /** Re-bake the image-based lighting from the sky when the season or the weather changes. */
  private updateEnvironment(dt: number, season: number, weather: string) {
    this.envT += dt;
    const key = season + weather;
    if (key === this.envKey && this.envT < 20) return;
    if (key !== this.envKey && this.envT < 1.5 && this.envRT) return;
    this.envKey = key; this.envT = 0;
    this.sky.visible = false;
    const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 50);
    this.sky.visible = true;
    this.envRT?.dispose();
    this.envRT = rt;
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.55;
  }

  private syncBuildings(dt: number, day: number) {
    const w = this.world;
    const seen = new Set<number>();
    const fires: { x: number; y: number; z: number; d: number }[] = [];
    const t = this.cam.target;
    for (const e of w.state.entities) {
      if (!e.building || !w.byId.has(e.id)) continue;
      seen.add(e.id);
      const bc = e.building;
      let v = this.buildings.get(e.id);
      if (!v) {
        const model = createBuildingModel(bc.type);
        const y = this.footprintHeight(bc.tx, bc.tz, bc.w, bc.h);
        model.root.position.set(e.x, y, e.z);
        if (bc.type === 'pesca') model.root.rotation.y = this.waterFacing(e);
        const pts = [new THREE.Vector3(-bc.w / 2, 0.1, -bc.h / 2), new THREE.Vector3(bc.w / 2, 0.1, -bc.h / 2), new THREE.Vector3(bc.w / 2, 0.1, bc.h / 2), new THREE.Vector3(-bc.w / 2, 0.1, bc.h / 2)];
        const sel = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x9fe08a }));
        sel.position.set(e.x, y, e.z); sel.visible = false;
        this.scene.add(model.root, sel);
        v = { model, type: bc.type, sel };
        this.buildings.set(e.id, v);
      }
      const m = v.model;
      const visible = e.owner === 'player' || w.isExplored(Math.floor(e.x), Math.floor(e.z));
      m.root.visible = visible;
      applyProgress(m, bc.progress, bc.done);
      v.sel.visible = this.selected.has(e.id);
      m.update?.(this.time, bc.growth, w.cal.season);
      if (m.fire) m.fire.visible = bc.done;
      if (!visible) continue;
      const wp = m.root.position;
      const near = Math.hypot(wp.x - t.x, wp.z - t.z) < this.cam.distance * 1.3;
      // chimney smoke (ruka interior fires, fogón)
      if (bc.done && near) for (const s of m.smoke) {
        const rate = bc.type === 'fogon' ? 6 : 2.2;
        if (Math.random() < dt * rate) {
          const p = s.clone().applyEuler(m.root.rotation).add(wp);
          this.smoke.emit(p.x, p.y, p.z, { vy: 0.45 + Math.random() * 0.2, size: 0.5, grow: 3, max: 5, a: 0.28, r: 0.62, g: 0.6, b: 0.58, spread: 0.2 });
        }
        if (bc.type === 'fogon') {
          fires.push({ x: wp.x, y: wp.y + 0.5, z: wp.z, d: Math.hypot(wp.x - t.x, wp.z - t.z) });
          if (Math.random() < dt * 8) this.sparks.emit(p0(wp).x, wp.y + 0.35, wp.z, { vy: 1.2 + Math.random(), size: 0.12, grow: -0.5, max: 1.2, a: 0.9, r: 1, g: 0.6, b: 0.2, spread: 0.3 });
        }
      }
      // fire event: burning building
      if (bc.burning > 0) {
        fires.push({ x: wp.x, y: wp.y + 1, z: wp.z, d: 0 });
        for (let i = 0; i < 3; i++) if (Math.random() < dt * 20) {
          this.sparks.emit(wp.x + (Math.random() - 0.5) * bc.w * 0.7, wp.y + 0.5 + Math.random(), wp.z + (Math.random() - 0.5) * bc.h * 0.7, { vy: 1.5, size: 0.6, grow: 0.5, max: 0.9, a: 0.8, r: 1, g: 0.45, b: 0.1, spread: 0.3 });
          this.smoke.emit(wp.x, wp.y + 1.5, wp.z, { vy: 1.2, size: 1.2, grow: 3, max: 5, a: 0.4, r: 0.2, g: 0.2, b: 0.2, spread: bc.w * 0.6 });
        }
      }
      // construction dust
      if (!bc.done && near && Math.random() < dt * 1.5 && w.units().some(u => u.unit!.task.type === 'build' && (u.unit!.task as { buildingId: number }).buildingId === e.id && u.unit!.anim === 'work')) {
        this.smoke.emit(wp.x + (Math.random() - 0.5) * bc.w, wp.y + 0.1, wp.z + (Math.random() - 0.5) * bc.h, { vy: 0.25, size: 0.5, grow: 2, max: 1.8, a: 0.25, r: 0.6, g: 0.5, b: 0.38, spread: 0.3 });
      }
    }
    for (const [id, v] of this.buildings) if (!seen.has(id)) { this.scene.remove(v.model.root, v.sel); this.buildings.delete(id); }
    // fire lights: nearest fires get a point light, brighter at night
    fires.sort((a, b) => a.d - b.d);
    this.fireLights.forEach((l, i) => {
      const f = fires[i];
      if (!f) { l.intensity = 0; return; }
      l.position.set(f.x, f.y + 0.3, f.z);
      l.intensity = (0.6 + (1 - day) * 5) * (0.85 + Math.sin(this.time * 17 + i) * 0.15);
    });
  }

  private waterFacing(e: Entity): number {
    let best = 0, bd = 1e9;
    for (let a = 0; a < 8; a++) {
      const ang = (a / 8) * Math.PI * 2;
      for (let r = 1; r < 4; r++) {
        const i = Math.floor(e.x + Math.cos(ang) * r), j = Math.floor(e.z + Math.sin(ang) * r);
        if (i < 0 || j < 0 || i >= MAP_SIZE || j >= MAP_SIZE) continue;
        if (this.world.terrain.biome[j * MAP_SIZE + i] === Biome.Water && r < bd) { bd = r; best = ang; }
      }
    }
    return -best; // model's water side is +x
  }

  private syncUnits(dt: number) {
    const w = this.world;
    const seen = new Set<number>();
    for (const e of w.state.entities) {
      if (!e.unit || !w.byId.has(e.id)) continue;
      seen.add(e.id);
      let r = this.units.get(e.id);
      if (!r) { r = createPerson(e.unit.color, e.unit.female, e.owner !== 'player'); this.scene.add(r.root); this.units.set(e.id, r); r.root.position.set(e.x, w.height(e.x, e.z), e.z); }
      const visible = e.owner === 'player' || w.isExplored(Math.floor(e.x), Math.floor(e.z));
      r.root.visible = visible;
      if (!visible) continue;
      const y = Math.max(w.height(e.x, e.z), WATER_LEVEL - 0.25);
      r.root.position.set(e.x, y, e.z);
      r.root.rotation.y = e.unit.heading;
      r.ring.visible = this.selected.has(e.id);
      animatePerson(r, e.unit.anim, this.time + e.id * 0.37, e.unit.carry ? e.unit.carry.res : null);
      // ford splash
      if (y < 0.05 && e.unit.anim === 'walk' && Math.random() < dt * 6) this.smoke.emit(e.x, y + 0.05, e.z, { vy: 0.2, size: 0.25, grow: 1, max: 0.6, a: 0.4, r: 0.8, g: 0.85, b: 0.9 });
    }
    for (const [id, r] of this.units) if (!seen.has(id)) { this.scene.remove(r.root); this.units.delete(id); }
  }

  private syncAnimals(dt: number) {
    const w = this.world;
    const seen = new Set<number>();
    for (const e of w.state.entities) {
      if (!e.animal || !w.byId.has(e.id)) continue;
      seen.add(e.id);
      let v = this.animals.get(e.id);
      if (!v) { v = createAnimal(e.animal.species, e.id % 2 === 0); this.scene.add(v.root); this.animals.set(e.id, v); }
      const visible = w.isExplored(Math.floor(e.x), Math.floor(e.z));
      v.root.visible = visible;
      if (!visible) continue;
      v.root.position.set(e.x, w.height(e.x, e.z), e.z);
      v.root.rotation.y = e.animal.heading;
      const moving = !!e.animal.target;
      const sp = e.animal.fleeing > 0 ? 18 : 8;
      v.legs.forEach((l, i) => { l.rotation.x = moving ? Math.sin(e.animal!.anim * sp + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI / 2 : 0)) * 0.5 : 0; });
      void dt;
    }
    for (const [id, v] of this.animals) if (!seen.has(id)) { this.scene.remove(v.root); this.animals.delete(id); }
  }

  /** Visual feedback for simulation events (chopping chips, completion puffs…). */
  private processSimEvents() {
    for (const ev of this.world.events) {
      const y = this.world.height(ev.x, ev.z);
      if (ev.type === 'chop') for (let i = 0; i < 2; i++) this.sparks.emit(ev.x, y + 0.6, ev.z, { vy: 0.8, vx: (Math.random() - 0.5), vz: (Math.random() - 0.5), size: 0.1, grow: 0, max: 0.5, a: 0.9, r: 0.75, g: 0.6, b: 0.4, spread: 0.3 });
      if (ev.type === 'mine') for (let i = 0; i < 2; i++) this.smoke.emit(ev.x, y + 0.3, ev.z, { vy: 0.3, size: 0.3, grow: 1.5, max: 1, a: 0.35, r: 0.7, g: 0.7, b: 0.68, spread: 0.4 });
      if (ev.type === 'complete') for (let i = 0; i < 25; i++) this.smoke.emit(ev.x, y + 0.2, ev.z, { vy: 0.4, vx: (Math.random() - 0.5) * 1.5, vz: (Math.random() - 0.5) * 1.5, size: 0.8, grow: 2, max: 2, a: 0.3, r: 0.7, g: 0.62, b: 0.5, spread: 2 });
      if (ev.type === 'birth') for (let i = 0; i < 12; i++) this.sparks.emit(ev.x, y + 0.5, ev.z, { vy: 0.6, size: 0.15, grow: 0, max: 1.2, a: 0.8, r: 1, g: 0.9, b: 0.5, spread: 0.6 });
    }
  }

  /** Project a world position to CSS pixels. */
  project(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
    const v = new THREE.Vector3(x, y, z).project(this.cam.camera);
    const c = this.renderer.domElement;
    return { x: (v.x * 0.5 + 0.5) * c.clientWidth, y: (-v.y * 0.5 + 0.5) * c.clientHeight, visible: v.z < 1 && v.z > -1 };
  }

  /** Ground point under a CSS pixel position. */
  groundAt(px: number, py: number): THREE.Vector3 | null {
    const c = this.renderer.domElement;
    const ndc = new THREE.Vector2((px / c.clientWidth) * 2 - 1, -(py / c.clientHeight) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.cam.camera);
    return TerrainMesh.rayHeightfield(this.world.terrain, ray.ray.origin, ray.ray.direction, (x, z) => this.world.height(x, z));
  }

  /** Ground-plane polygon of the current view (for the minimap). */
  viewPolygon(): { x: number; z: number }[] {
    const c = this.renderer.domElement;
    const pts: { x: number; z: number }[] = [];
    for (const [px, py] of [[0, 0], [c.clientWidth, 0], [c.clientWidth, c.clientHeight], [0, c.clientHeight]]) {
      const ndc = new THREE.Vector2((px / c.clientWidth) * 2 - 1, -(py / c.clientHeight) * 2 + 1);
      const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, this.cam.camera);
      const o = ray.ray.origin, d = ray.ray.direction;
      const t = d.y < -0.01 ? (o.y - 1) / -d.y : 300;
      pts.push({ x: o.x + d.x * Math.min(t, 300), z: o.z + d.z * Math.min(t, 300) });
    }
    return pts;
  }

  dispose() {
    this.post?.dispose();
    this.envRT?.dispose();
    this.pmrem.dispose();
    this.nature.dispose();
    this.renderer.dispose();
    this.scene.traverse(o => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); });
  }
}

function p0(v: THREE.Vector3) { return v; }
function countBits(arr: number[]) { let c = 0; for (const w of arr) { let v = w >>> 0; while (v) { v &= v - 1; c++; } } return c; }
