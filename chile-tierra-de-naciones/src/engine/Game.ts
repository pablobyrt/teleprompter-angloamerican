import * as THREE from 'three';
import { World } from '../world/World';
import { createScenario } from '../world/Scenario';
import { simulate } from '../world/Simulation';
import { formatDate } from '../world/Time';
import { WEATHER_LABEL } from '../world/Weather';
import { Renderer, Quality } from './Renderer';
import { audio } from '../audio/AudioSystem';
import { useUI, Selection, Hud } from '../store/gameStore';
import { BUILDINGS, NODE_LABEL, NODE_RESOURCE, TREE_SPECIES, RESOURCES, TECHS } from '../world/defs';
import type { Entity, GameMode, GameState, ResourceId, Cost } from '../world/types';
import { assignTarget, removeWorker, commandMove } from '../units/UnitSystem';
import { checkPlacement, tryPlace, demolish } from '../buildings/BuildingSystem';
import { research } from '../economy/Economy';
import { resolveEvent } from '../world/Events';
import { acceptOffer, rejectOffer, executeTrade, sendGift } from '../ai/Diplomacy';
import { updateTutorial, TutorialCtx } from '../missions/Tutorial';
import { saveGame } from '../save/SaveSystem';
import { MAP_SIZE } from '../terrain/TerrainGenerator';
import { resetAI } from '../ai/NeighborAI';
import { resetMissionTimer } from '../missions/MissionSystem';

const TASK_LABEL: Record<string, string> = {
  idle: 'Sin tarea', move: 'Caminando', gather: 'Recolectando', hunt: 'Cazando', build: 'Construyendo', repair: 'Reparando',
  work: 'Trabajando', deliver: 'Llevando recursos', gatherAtFire: 'Conversando junto al fogón', explore: 'Explorando',
};
const SKILL_LABEL: Record<string, string> = { wood: 'leñador/a', food: 'recolector/a', stone: 'cantero/a', clay: 'alfarero/a', fibers: 'tejedor/a', build: 'constructor/a', huerto: 'agricultor/a', pesca: 'pescador/a', taller: 'artesano/a' };

/**
 * Orchestrates simulation, rendering, input, audio and UI publishing.
 * The simulation (World + systems) is independent; Game only issues commands to it.
 */
export class Game {
  world: World;
  renderer: Renderer;
  speed = 1;
  paused = false;
  private raf = 0;
  private last = performance.now();
  private publishT = 0;
  private autosaveT = 0;
  private overlay: CanvasRenderingContext2D;
  private selection: number[] = [];
  private drag: { x0: number; y0: number; x1: number; y1: number; active: boolean } | null = null;
  private rdrag: { x: number; y: number; moved: boolean } | null = null;
  private mdrag: { x: number; y: number } | null = null;
  private mouse = { x: 0, y: 0, inside: false };
  private placement: string | null = null;
  private placeTile = { tx: 0, tz: 0 };
  // touch input state
  private touches = new Map<number, { x: number; y: number; x0: number; y0: number }>();
  private touchMode: 'none' | 'tap' | 'pan' | 'box' | 'gesture' = 'none';
  private gesture: { d: number; a: number; cx: number; cy: number } | null = null;
  private longPress: ReturnType<typeof setTimeout> | null = null;
  private lastTap = { t: 0, x: 0, y: 0 };
  private floaters: { x: number; y: number; z: number; text: string; t: number; color: string }[] = [];
  private tutorialCtx: TutorialCtx = { cameraMoved: false, selection: [], panelsOpened: new Set() };
  private seenBuildings = new Set<string>();
  private disposed = false;
  private unsub: () => void;
  private lastNotif = 0;
  private hoverT = 0;
  fps = 60;

  constructor(private canvas: HTMLCanvasElement, overlay: HTMLCanvasElement, state: GameState | null, mode: GameMode) {
    this.world = state ? new World(state) : createScenario(mode);
    if (state && !this.world.mission && mode === 'campaign') this.world.mission = null;
    resetAI(); resetMissionTimer();
    const settings = useUI.getState().settings;
    this.renderer = new Renderer(canvas, this.world, settings.quality);
    this.overlay = overlay.getContext('2d')!;
    this.applySettings();
    this.lastNotif = this.world.state.nextNotifId - 1;
    for (const b of this.world.buildings('player')) this.seenBuildings.add(b.building!.type);
    this.bindInput();
    this.unsub = useUI.subscribe((s, prev) => { if (s.settings !== prev.settings) this.applySettings(); if (s.panel !== prev.panel && s.panel !== 'none') this.tutorialCtx.panelsOpened.add(s.panel); });
    window.addEventListener('resize', this.onResize);
    this.onResize();
    this.publish(true);
    this.loop();
  }

  applySettings() {
    const s = useUI.getState().settings;
    audio.volume = { master: s.master, music: s.music, sfx: s.sfx, ambient: s.ambient };
    audio.applyVolumes();
    this.renderer.cam.edgeScroll = s.edgeScroll;
  }

  private onResize = () => {
    const r = this.canvas.getBoundingClientRect();
    const oc = this.overlay.canvas;
    const dpr = Math.min(2, window.devicePixelRatio);
    oc.width = r.width * dpr; oc.height = r.height * dpr;
    this.overlay.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.renderer.resize();
  };

  // ------------------------------------------------------------------ loop
  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.fps = this.fps * 0.95 + (1 / Math.max(0.001, dt)) * 0.05;
    const blocked = !!this.world.state.pendingEvent || useUI.getState().introOpen;
    if (!this.paused && !blocked) {
      simulate(this.world, dt * this.speed);
      this.autosaveT += dt * this.speed;
      if (this.autosaveT > 120) { this.autosaveT = 0; this.save('auto', 'Guardado automático').catch(() => {}); }
    }
    this.handleSimEvents();
    this.renderer.selected = new Set(this.selection);
    if (this.placement) this.updateGhost();
    this.renderer.render(this.paused || blocked ? dt * 0.0 + dt : dt);
    this.drawOverlay(dt);
    this.updateAudio();
    updateTutorial(this.world, { ...this.tutorialCtx, selection: this.selection });
    this.publishT -= dt;
    if (this.publishT <= 0) { this.publishT = 0.2; this.publish(); }
    this.hoverT -= dt;
    if (this.hoverT <= 0 && this.mouse.inside) { this.hoverT = 0.15; this.updateHover(); }
  };

  private handleSimEvents() {
    const w = this.world;
    const t = this.renderer.cam.target;
    const dist = this.renderer.cam.distance;
    let budget = 4;
    for (const ev of w.events) {
      const d = Math.hypot(ev.x - t.x, ev.z - t.z);
      const vol = Math.max(0, 1 - d / (dist * 0.9 + 10)) * Math.max(0.2, 1 - dist / 130);
      if (budget-- > 0 || ev.type === 'complete' || ev.type === 'quake') {
        const k = ev.type === 'chop' || ev.type === 'mine' || ev.type === 'build' || ev.type === 'harvest' || ev.type === 'deliver' ? ev.type : ev.type;
        audio.sfx(k, ['complete', 'birth', 'death', 'trade', 'quake'].includes(ev.type) ? 0.9 : vol * (ev.owner === 'player' ? 1 : 0.5));
      }
      if (ev.type === 'deliver' && ev.owner === 'player' && d < dist * 1.2) {
        this.floaters.push({ x: ev.x, y: w.height(ev.x, ev.z) + 1.2, z: ev.z, text: '✓', t: 0, color: '#e8d9a8' });
      }
      if (ev.type === 'complete' && ev.owner === 'player') {
        const b = w.state.entities.find(e => e.building && Math.abs(e.x - ev.x) < 0.01 && Math.abs(e.z - ev.z) < 0.01);
        if (b && !this.seenBuildings.has(b.building!.type)) {
          this.seenBuildings.add(b.building!.type);
          if (useUI.getState().settings.educational) useUI.getState().set({ learnQueue: [...useUI.getState().learnQueue, BUILDINGS[b.building!.type].encyclopedia] });
        }
      }
    }
    w.events.length = 0;
    // event popups
    if (w.state.pendingEvent && !useUI.getState().event) { audio.sfx('event', 0.8); }
  }

  private updateAudio() {
    const w = this.world, t = this.renderer.cam.target;
    let rd = 99;
    for (const p of w.terrain.river) { const d = Math.hypot(p.x - t.x, p.z - t.z); if (d < rd) rd = d; }
    const f = w.player;
    audio.update({
      riverDist: rd, zoom: this.renderer.cam.distance, wind: w.state.weather.wind, weather: w.state.weather.kind, intensity: w.state.weather.intensity,
      daylight: w.cal.daylight, season: w.cal.season, fireDist: Math.hypot(f.fireX - t.x, f.fireZ - t.z), paused: this.paused,
    });
  }

  // ------------------------------------------------------------------ UI publishing
  publish(force = false) {
    const w = this.world, st = w.state, f = w.player;
    const units = w.units('player');
    const hud: Hud = {
      stock: { ...f.stock }, cap: w.storageCap('player'), pop: units.length, housing: w.housing('player'),
      idle: units.filter(u => u.unit!.task.type === 'idle' || u.unit!.task.type === 'gatherAtFire').length,
      indicators: { ...f.indicators }, date: formatDate(w.cal), season: w.cal.season, weather: WEATHER_LABEL[st.weather.kind],
      growth: f.growth, explored: w.exploredFraction(), techs: [...f.techs], paused: this.paused, speed: this.speed, time: st.time,
      objectives: (w.mission?.objectives ?? []).map(o => { const s = st.objectives.find(x => x.id === o.id); return { id: o.id, text: o.text, status: s?.status ?? 'active', progress: s?.progress ?? 0, main: o.main }; }),
      missionStatus: st.missionStatus, missionTitle: st.mode === 'campaign' ? (w.mission?.title ?? '') : st.mode === 'survival' ? 'Supervivencia' : 'Modo libre',
      tutorialStep: st.tutorialStep,
      diplomacy: { contacted: st.diplomacy.contacted, relation: st.diplomacy.relation, offer: st.diplomacy.offer, complaints: st.diplomacy.complaints, aiPop: w.units('ai1').length, aiStock: { ...w.ai.stock } },
      stats: { births: f.stats.births, deaths: f.stats.deaths, trades: f.stats.trades, gathered: { ...f.stats.gathered } },
      mode: st.mode,
    };
    const notes = st.notifications.filter(n => n.id > this.lastNotif);
    const ui = useUI.getState();
    const update: Parameters<typeof ui.set>[0] = { hud, selection: this.selectionInfo() };
    if (notes.length) {
      this.lastNotif = notes[notes.length - 1].id;
      update.notifications = [...ui.notifications, ...notes].slice(-6);
      for (const n of notes) if (n.level === 'bad') audio.sfx('error', 0.5);
    }
    if (st.pendingEvent !== ui.event) update.event = st.pendingEvent;
    void force;
    ui.set(update);
  }

  private selectionInfo(): Selection {
    const w = this.world;
    const ents = this.selection.map(id => w.get(id)).filter(Boolean) as Entity[];
    this.selection = ents.map(e => e.id);
    if (!ents.length) return { kind: 'none', units: [] };
    const first = ents[0];
    if (first.unit) {
      return {
        kind: 'units', units: ents.filter(e => e.unit).map(e => {
          const u = e.unit!;
          let task = TASK_LABEL[u.task.type] ?? u.task.type;
          if (u.task.type === 'gather') { const n = w.get(u.task.nodeId); if (n?.node) task += ': ' + NODE_LABEL[n.node.type].toLowerCase(); }
          if (u.task.type === 'work') { const b = w.get(u.task.buildingId); if (b?.building) task += ' en ' + BUILDINGS[b.building.type].name.toLowerCase(); }
          const skills = Object.entries(u.skill).filter(([k, v]) => SKILL_LABEL[k] && (v ?? 0) > (k.length > 6 || ['build', 'huerto', 'pesca', 'taller'].includes(k) ? 60 : 30)).map(([k]) => SKILL_LABEL[k]);
          return { id: e.id, name: u.name, female: u.female, task, carry: u.carry ? `${u.carry.amount} ${u.carry.res === 'pinon' ? 'piñones' : RESOURCES[u.carry.res].name.toLowerCase()}` : null, skills, owner: e.owner };
        }),
      };
    }
    if (first.building) {
      const b = first.building, def = BUILDINGS[b.type];
      let status = b.done ? 'En funcionamiento' : `En construcción (${Math.round(b.progress * 100)}%) · etapa: ${b.progress < 0.12 ? 'preparación del terreno' : b.progress < 0.35 ? 'cimientos' : b.progress < 0.75 ? 'estructura' : 'techumbre y terminaciones'}`;
      if (b.done && def.workers > 0 && b.workers.length === 0) status = 'Sin trabajadores: selecciona habitantes y haz clic derecho aquí';
      if (b.done && b.type === 'huerto' && w.cal.season === 3) status = 'En reposo durante el invierno';
      if (b.done && b.type === 'taller' && def.consumes && !w.canAfford(first.owner, def.consumes)) status = 'Faltan madera o piedra';
      if (b.burning > 0) status = '¡En llamas! Envía habitantes a apagarlo';
      return {
        kind: 'building', units: [], building: {
          id: first.id, type: b.type, name: def.name + (def.localName && def.localName !== def.name.toLowerCase() ? ` (${def.localName})` : ''), owner: first.owner, done: b.done, progress: b.progress, hp: b.hp, maxHp: b.maxHp,
          workers: b.workers.map(id => ({ id, name: w.get(id)?.unit?.name ?? '?' })), maxWorkers: def.workers, burning: b.burning > 0, description: def.description, status, growth: b.growth,
        },
      };
    }
    if (first.node) {
      const n = first.node;
      let label = NODE_LABEL[n.type];
      if (n.type === 'tree') label = TREE_SPECIES[n.variant % 4];
      let note: string | undefined;
      if (n.type === 'araucaria') note = 'Sus piñones maduran en otoño. No se tala.';
      if (n.type === 'berry') note = 'Las bayas vuelven a crecer (excepto en invierno).';
      if (n.type === 'reeds') note = 'La totora vuelve a crecer.';
      return { kind: 'node', units: [], node: { id: first.id, label, amount: Math.floor(n.amount), max: n.max, resource: RESOURCES[NODE_RESOURCE[n.type]].name, note } };
    }
    if (first.animal) return { kind: 'animal', units: [], animal: { species: first.animal.species === 'huemul' ? 'Huemul' : 'Pudú', food: first.animal.food } };
    return { kind: 'none', units: [] };
  }

  // ------------------------------------------------------------------ input
  private bindInput() {
    const c = this.canvas;
    c.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onCancel);
    c.addEventListener('wheel', this.onWheel, { passive: false });
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointerleave', () => { this.mouse.inside = false; this.renderer.cam.edge = { x: 0, y: 0 }; useUI.getState().set({ hover: null }); });
    c.addEventListener('pointerenter', () => { this.mouse.inside = true; });
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', () => this.renderer.cam.keys.clear());
  }


  // ------------------------------------------------------------------ touch input
  // 1 finger: tap = select / order · drag = pan · long press + drag = box selection
  // 2 fingers: pinch = zoom · twist = rotate · move together = pan
  private onCancel = (e: PointerEvent) => { if (e.pointerType === 'touch' && this.touches.has(e.pointerId)) this.touchUp(e, true); };

  private clearLongPress() { if (this.longPress) { clearTimeout(this.longPress); this.longPress = null; } }

  private gestureInfo() {
    const [a, b] = [...this.touches.values()];
    return { d: Math.hypot(b.x - a.x, b.y - a.y), a: Math.atan2(b.y - a.y, b.x - a.x), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  }

  private touchDown(e: PointerEvent, x: number, y: number) {
    useUI.getState().set({ touch: true, hover: null });
    this.renderer.cam.edge = { x: 0, y: 0 };
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    this.touches.set(e.pointerId, { x, y, x0: x, y0: y });
    if (this.touches.size === 1) {
      this.touchMode = 'tap';
      this.clearLongPress();
      if (!this.placement) this.longPress = setTimeout(() => {
        if (this.touchMode !== 'tap') return;
        this.touchMode = 'box';
        this.drag = { x0: x, y0: y, x1: x, y1: y, active: true };
        try { navigator.vibrate?.(15); } catch { /* ignore */ }
      }, 450);
    } else if (this.touches.size === 2) {
      this.clearLongPress();
      this.drag = null;
      this.touchMode = 'gesture';
      this.gesture = this.gestureInfo();
    }
  }

  private touchMove(e: PointerEvent, x: number, y: number) {
    const t = this.touches.get(e.pointerId)!;
    const px = t.x, py = t.y;
    t.x = x; t.y = y;
    if (this.touchMode === 'gesture' && this.touches.size >= 2 && this.gesture) {
      const g = this.gestureInfo();
      if (this.gesture.d > 0 && g.d > 0) this.renderer.cam.zoom(Math.log(this.gesture.d / g.d) / Math.log(1.0015));
      let da = g.a - this.gesture.a;
      while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
      this.renderer.cam.rotate(-da);
      this.renderer.cam.pan(g.cx - this.gesture.cx, g.cy - this.gesture.cy);
      this.gesture = g;
      this.tutorialCtx.cameraMoved = true;
      return;
    }
    if (this.touchMode === 'tap' && Math.hypot(x - t.x0, y - t.y0) > 10) { this.touchMode = 'pan'; this.clearLongPress(); }
    if (this.touchMode === 'pan') { this.renderer.cam.pan(x - px, y - py); this.tutorialCtx.cameraMoved = true; }
    if (this.touchMode === 'box' && this.drag) { this.drag.x1 = x; this.drag.y1 = y; }
  }

  private touchUp(e: PointerEvent, cancelled: boolean) {
    const t = this.touches.get(e.pointerId)!;
    this.touches.delete(e.pointerId);
    this.clearLongPress();
    if (this.touchMode === 'gesture') {
      // keep panning with the remaining finger, never treat the end of a gesture as a tap
      this.touchMode = this.touches.size ? 'pan' : 'none';
      this.gesture = null;
      return;
    }
    if (this.touches.size) return;
    const mode = this.touchMode;
    this.touchMode = 'none';
    if (cancelled) { this.drag = null; return; }
    if (mode === 'box' && this.drag) {
      const d = this.drag; this.drag = null;
      if (Math.abs(d.x1 - d.x0) + Math.abs(d.y1 - d.y0) > 12) this.boxSelect(d, false);
      else this.tap(t.x, t.y);
    } else if (mode === 'tap') this.tap(t.x, t.y);
  }

  private tap(x: number, y: number) {
    this.mouse.x = x; this.mouse.y = y;
    if (this.placement) { this.updateGhost(); return; } // the ghost moves where you tap; confirm with the ✓ button
    const now = performance.now();
    const dbl = now - this.lastTap.t < 320 && Math.hypot(x - this.lastTap.x, y - this.lastTap.y) < 30;
    this.lastTap = { t: now, x, y };
    const { entity } = this.pickAt(x, y);
    const ownUnits = this.selection.filter(id => { const e = this.world.get(id); return e?.unit && e.owner === 'player'; });
    if (entity?.unit && entity.owner === 'player') { this.clickSelect(x, y, false, dbl); return; }
    if (ownUnits.length) { this.command(x, y, false); return; }
    this.clickSelect(x, y, false, false);
  }

  /** Touch placement: confirm the building at the ghost position. */
  confirmPlacement() { this.place(false); }

  private onWheel = (e: WheelEvent) => { e.preventDefault(); this.renderer.cam.zoom(e.deltaY); this.tutorialCtx.cameraMoved = true; };

  private onDown = (e: PointerEvent) => {
    audio.start();
    const r = this.canvas.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (e.pointerType === 'touch') { this.touchDown(e, x, y); return; }
    if (e.button === 0) {
      if (this.placement) { this.place(e.shiftKey); return; }
      this.drag = { x0: x, y0: y, x1: x, y1: y, active: false };
    } else if (e.button === 2) {
      this.rdrag = { x, y, moved: false };
    } else if (e.button === 1) {
      e.preventDefault();
      this.mdrag = { x, y };
    }
  };

  private onMove = (e: PointerEvent) => {
    const r = this.canvas.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    if (e.pointerType === 'touch') { if (this.touches.has(e.pointerId)) this.touchMove(e, x, y); return; }
    this.mouse.x = x; this.mouse.y = y;
    const inside = x >= 0 && y >= 0 && x <= r.width && y <= r.height;
    // edge scroll only when the pointer is over the game view (not panels)
    const target = e.target as HTMLElement;
    const overCanvas = target === this.canvas;
    const m = 10;
    this.renderer.cam.edge = overCanvas && inside ? { x: x < m ? -1 : x > r.width - m ? 1 : 0, y: y < m ? -1 : y > r.height - m ? 1 : 0 } : { x: 0, y: 0 };
    if (this.renderer.cam.edge.x || this.renderer.cam.edge.y) this.tutorialCtx.cameraMoved = true;
    if (this.drag) {
      this.drag.x1 = x; this.drag.y1 = y;
      if (Math.abs(x - this.drag.x0) + Math.abs(y - this.drag.y0) > 6) this.drag.active = true;
    }
    if (this.rdrag) {
      const dx = x - this.rdrag.x, dy = y - this.rdrag.y;
      if (this.rdrag.moved || Math.abs(dx) + Math.abs(dy) > 5) {
        this.rdrag.moved = true;
        this.renderer.cam.rotate(dx * 0.006, dy * 0.004);
        this.rdrag.x = x; this.rdrag.y = y;
        this.tutorialCtx.cameraMoved = true;
      }
    }
    if (this.mdrag) {
      this.renderer.cam.pan(x - this.mdrag.x, y - this.mdrag.y);
      this.mdrag = { x, y };
      this.tutorialCtx.cameraMoved = true;
    }
  };

  private onUp = (e: PointerEvent) => {
    if (e.pointerType === 'touch') { if (this.touches.has(e.pointerId)) this.touchUp(e, false); return; }
    if (e.button === 0 && this.drag) {
      const d = this.drag; this.drag = null;
      if (d.active) this.boxSelect(d, e.shiftKey); else this.clickSelect(d.x0, d.y0, e.shiftKey, e.detail >= 2);
    } else if (e.button === 2 && this.rdrag) {
      const moved = this.rdrag.moved; this.rdrag = null;
      if (!moved) {
        if (this.placement) { this.cancelPlacement(); return; }
        const r = this.canvas.getBoundingClientRect();
        this.command(e.clientX - r.left, e.clientY - r.top, e.shiftKey);
      }
    } else if (e.button === 1) this.mdrag = null;
  };

  private onKey = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    const ui = useUI.getState();
    const camKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyE', 'KeyR', 'KeyF'];
    if (camKeys.includes(e.code)) { this.renderer.cam.keys.add(e.code); this.tutorialCtx.cameraMoved = true; e.preventDefault(); return; }
    switch (e.code) {
      case 'Space': e.preventDefault(); this.togglePause(); break;
      case 'Escape':
        if (this.placement) this.cancelPlacement();
        else if (ui.panel !== 'none') ui.set({ panel: 'none' });
        else if (this.selection.length) this.setSelection([]);
        else ui.set({ panel: 'menu' });
        break;
      case 'Digit1': this.setSpeed(1); break;
      case 'Digit2': this.setSpeed(2); break;
      case 'Digit3': this.setSpeed(4); break;
      case 'KeyB': ui.set({ buildMode: ui.buildMode ? null : 'open' }); break;
      case 'KeyT': ui.set({ panel: ui.panel === 'tech' ? 'none' : 'tech' }); break;
      case 'KeyH': ui.set({ panel: ui.panel === 'encyclopedia' ? 'none' : 'encyclopedia' }); break;
      case 'KeyG': ui.set({ panel: ui.panel === 'diplomacy' ? 'none' : 'diplomacy' }); break;
      case 'Period': this.selectIdle(); break;
      case 'Delete': this.demolishSelected(); break;
      case 'Home': this.renderer.cam.focus(this.world.player.fireX, this.world.player.fireZ); break;
      case 'KeyX': this.stopSelected(); break;
    }
  };
  private onKeyUp = (e: KeyboardEvent) => { this.renderer.cam.keys.delete(e.code); };

  private pickUnitAt(px: number, py: number, owner?: string): Entity | null {
    let best: Entity | null = null, bd = 22;
    for (const e of this.world.state.entities) {
      if ((!e.unit && !e.animal) || !this.world.byId.has(e.id)) continue;
      if (owner && e.owner !== owner) continue;
      if (e.owner !== 'player' && !this.world.isExplored(Math.floor(e.x), Math.floor(e.z))) continue;
      const h = this.world.height(e.x, e.z);
      for (const yy of [0.25, 0.6]) {
        const p = this.renderer.project(e.x, h + yy * (e.animal?.species === 'pudu' ? 0.5 : 1), e.z);
        if (!p.visible) continue;
        const d = Math.hypot(p.x - px, p.y - py);
        if (d < bd) { bd = d; best = e; }
      }
    }
    return best;
  }

  /** Entity under the cursor: units/animals (screen-space), then buildings, then nodes. */
  private pickAt(px: number, py: number): { entity: Entity | null; ground: THREE.Vector3 | null } {
    const w = this.world;
    const u = this.pickUnitAt(px, py);
    const g = this.renderer.groundAt(px, py);
    if (u) return { entity: u, ground: g };
    // buildings: footprint test plus a screen-space test on the building's centre (tall roofs)
    let best: Entity | null = null, bd = 1e9;
    for (const b of w.buildings()) {
      if (b.owner !== 'player' && !w.isExplored(Math.floor(b.x), Math.floor(b.z))) continue;
      const bc = b.building!;
      if (g && g.x >= bc.tx - 0.2 && g.x <= bc.tx + bc.w + 0.2 && g.z >= bc.tz - 0.2 && g.z <= bc.tz + bc.h + 0.2) return { entity: b, ground: g };
      const p = this.renderer.project(b.x, w.height(b.x, b.z) + 0.8, b.z);
      const d = Math.hypot(p.x - px, p.y - py);
      if (p.visible && d < 26 + bc.w * 4 && d < bd) { bd = d; best = b; }
    }
    if (best) return { entity: best, ground: g };
    if (!g) return { entity: null, ground: null };
    // nodes: trees are tall, so test projected crowns near the ground point
    let nb: Entity | null = null; let nd = 30;
    const ci = Math.floor(g.x), cj = Math.floor(g.z);
    for (let j = cj - 4; j <= cj + 5; j++) for (let i = ci - 4; i <= ci + 5; i++) {
      if (i < 0 || j < 0 || i >= MAP_SIZE || j >= MAP_SIZE) continue;
      const id = w.nodeAt[j * MAP_SIZE + i]; if (!id) continue;
      const n = w.get(id); if (!n?.node) continue;
      if (!w.isExplored(i, j)) continue;
      const tall = n.node.type === 'tree' || n.node.type === 'araucaria';
      const h = w.height(n.x, n.z);
      for (const yy of tall ? [0.6, 1.6, 2.6] : [0.3]) {
        const p = this.renderer.project(n.x, h + yy * n.node.scale, n.z);
        const d = Math.hypot(p.x - px, p.y - py);
        if (d < nd) { nd = d; nb = n; }
      }
    }
    return { entity: nb, ground: g };
  }

  private clickSelect(px: number, py: number, add: boolean, dbl: boolean) {
    const { entity } = this.pickAt(px, py);
    if (!entity) { if (!add) this.setSelection([]); return; }
    if (entity.unit && entity.owner === 'player') {
      if (dbl) {
        // double click: select all own villagers on screen
        const all = this.world.units('player').filter(u => { const p = this.renderer.project(u.x, this.world.height(u.x, u.z), u.z); return p.visible && p.x >= 0 && p.y >= 0 && p.x <= this.canvas.clientWidth && p.y <= this.canvas.clientHeight; });
        this.setSelection(all.map(u => u.id));
      } else if (add) {
        const s = this.selection.filter(id => this.world.get(id)?.unit);
        this.setSelection(s.includes(entity.id) ? s.filter(i => i !== entity.id) : [...s, entity.id]);
      } else this.setSelection([entity.id]);
      audio.sfx('select', 0.6);
      return;
    }
    this.setSelection([entity.id]);
    audio.sfx('ui', 0.4);
  }

  private boxSelect(d: { x0: number; y0: number; x1: number; y1: number }, add: boolean) {
    const x0 = Math.min(d.x0, d.x1), x1 = Math.max(d.x0, d.x1), y0 = Math.min(d.y0, d.y1), y1 = Math.max(d.y0, d.y1);
    const ids: number[] = [];
    for (const u of this.world.units('player')) {
      const p = this.renderer.project(u.x, this.world.height(u.x, u.z) + 0.4, u.z);
      if (p.visible && p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) ids.push(u.id);
    }
    const base = add ? this.selection.filter(id => this.world.get(id)?.unit) : [];
    this.setSelection([...new Set([...base, ...ids])]);
    if (ids.length) audio.sfx('select', 0.6);
  }

  setSelection(ids: number[]) { this.selection = ids; this.tutorialCtx.selection = ids; useUI.getState().set({ selection: this.selectionInfo() }); }
  selectEntity(id: number, focus = true) { const e = this.world.get(id); if (!e) return; this.setSelection([id]); if (focus) this.renderer.cam.focus(e.x, e.z); }
  clearSelection() { this.setSelection([]); }

  private command(px: number, py: number, queue: boolean) {
    const units = this.selection.map(id => this.world.get(id)).filter(e => e?.unit && e.owner === 'player') as Entity[];
    if (!units.length) return;
    const { entity, ground } = this.pickAt(px, py);
    if (!ground && !entity) return;
    const tx = entity ? entity.x : ground!.x, tz = entity ? entity.z : ground!.z;
    let label = '';
    let target = entity && entity.unit ? null : entity;
    if (target?.owner === 'ai1' && target.building) target = null;
    units.forEach((u, i) => { label = assignTarget(this.world, u, target, tx + (target ? 0 : (i % 3 - 1) * 0.6), tz + (target ? 0 : (Math.floor(i / 3) - 1) * 0.6), i); });
    void queue;
    const color = label === 'mover' ? 0xffe08a : label === 'construir' || label === 'reparar' ? 0x8ac8ff : 0x9fe08a;
    this.renderer.showMarker(tx, tz, color);
    audio.sfx(label === 'lleno' ? 'error' : 'command', 0.6);
    this.publish();
  }

  stopSelected() {
    for (const id of this.selection) { const e = this.world.get(id); if (e?.unit && e.owner === 'player') { removeWorker(this.world, e); e.unit.task = { type: 'idle' }; e.unit.path = []; } }
  }

  // ------------------------------------------------------------------ building placement
  startPlacement(type: string) {
    const def = BUILDINGS[type];
    if (!this.world.canAfford('player', def.cost)) {
      const st = this.world.player.stock;
      const miss = Object.entries(def.cost).filter(([k, v]) => st[k as ResourceId] < (v ?? 0)).map(([k, v]) => `${Math.ceil((v ?? 0) - st[k as ResourceId])} de ${RESOURCES[k].name.toLowerCase()}`);
      useUI.getState().set({ buildError: `${def.name}: faltan ${miss.join(', ')}` }); audio.sfx('error', 0.6); return;
    }
    this.placement = type;
    if (useUI.getState().touch) { this.mouse.x = this.canvas.clientWidth / 2; this.mouse.y = this.canvas.clientHeight / 2; }
    useUI.getState().set({ buildMode: type });
  }
  cancelPlacement() { this.placement = null; this.renderer.setGhost(null); useUI.getState().set({ buildMode: null, buildError: null }); }

  private updateGhost() {
    const g = this.renderer.groundAt(this.mouse.x, this.mouse.y);
    if (!g || !this.placement) return;
    const [w, h] = BUILDINGS[this.placement].footprint;
    const tx = Math.round(g.x - w / 2), tz = Math.round(g.z - h / 2);
    this.placeTile = { tx, tz };
    const chk = checkPlacement(this.world, 'player', this.placement, tx, tz);
    this.renderer.setGhost(this.placement, tx, tz, chk.ok);
    const err = chk.ok ? (chk.fertility !== undefined && this.placement === 'huerto' ? `Fertilidad del suelo: ${Math.round(chk.fertility * 100)}%` : null) : chk.reason!;
    if (useUI.getState().buildError !== err || useUI.getState().placeOk !== chk.ok) useUI.getState().set({ buildError: err, placeOk: chk.ok });
  }

  private place(keep: boolean) {
    if (!this.placement) return;
    const type = this.placement;
    const { tx, tz } = this.placeTile;
    const b = tryPlace(this.world, 'player', type, tx, tz);
    if (!b) { audio.sfx('error', 0.6); this.publish(); return; }
    audio.sfx('build', 0.8);
    const builders = this.selection.map(id => this.world.get(id)).filter(e => e?.unit && e.owner === 'player') as Entity[];
    for (const u of builders) assignTarget(this.world, u, b, b.x, b.z);
    if (!keep || !this.world.canAfford('player', BUILDINGS[type].cost)) this.cancelPlacement();
    this.publish();
  }

  demolishSelected() {
    const e = this.selection.length === 1 ? this.world.get(this.selection[0]) : null;
    if (!e?.building || e.owner !== 'player') return;
    if (e.building.type === 'fogon' && this.world.buildings('player').filter(b => b.building!.type === 'fogon').length <= 1) { this.world.notify('No puedes desmantelar el único fogón.', 'warn'); return; }
    demolish(this.world, e);
    this.setSelection([]);
    this.publish();
  }

  assignIdleTo(buildingId: number) {
    const b = this.world.get(buildingId); if (!b?.building) return;
    const idle = this.world.units('player').filter(u => u.unit!.task.type === 'idle' || u.unit!.task.type === 'gatherAtFire')
      .sort((a, c) => Math.hypot(a.x - b.x, a.z - b.z) - Math.hypot(c.x - b.x, c.z - b.z))[0];
    if (!idle) { this.world.notify('No hay habitantes desocupados.', 'warn'); this.publish(); return; }
    assignTarget(this.world, idle, b, b.x, b.z);
    this.publish();
  }
  unassignWorker(unitId: number) { const u = this.world.get(unitId); if (u?.unit) { removeWorker(this.world, u); u.unit.task = { type: 'idle' }; u.unit.path = []; } this.publish(); }

  selectIdle() {
    const idle = this.world.units('player').filter(u => u.unit!.task.type === 'idle');
    if (!idle.length) { this.world.notify('No hay habitantes desocupados.', 'info'); this.publish(); return; }
    const cur = this.selection.length === 1 ? idle.findIndex(u => u.id === this.selection[0]) : -1;
    const next = idle[(cur + 1) % idle.length];
    this.selectEntity(next.id);
  }

  sendExplore() {
    const units = this.selection.map(id => this.world.get(id)).filter(e => e?.unit && e.owner === 'player') as Entity[];
    for (const u of units) {
      // walk towards the nearest unexplored area
      let best: { x: number; z: number } | null = null, bd = 1e9;
      for (let k = 0; k < 400; k++) {
        const i = Math.floor(Math.random() * MAP_SIZE), j = Math.floor(Math.random() * MAP_SIZE);
        if (this.world.isExplored(i, j) || !this.world.nav.walkable(i, j)) continue;
        const d = Math.hypot(i - u.x, j - u.z);
        if (d < bd) { bd = d; best = { x: i + 0.5, z: j + 0.5 }; }
      }
      if (best) { u.unit!.task = { type: 'explore', tx: best.x, tz: best.z }; u.unit!.path = []; }
    }
    this.publish();
  }

  moveSelectedTo(x: number, z: number) {
    const units = this.selection.map(id => this.world.get(id)).filter(e => e?.unit && e.owner === 'player') as Entity[];
    units.forEach((u, i) => { removeWorker(this.world, u); commandMove(this.world, u, x + (i % 3 - 1) * 0.6, z + (Math.floor(i / 3) - 1) * 0.6); });
  }

  // ------------------------------------------------------------------ actions from UI
  setSpeed(s: number) { this.speed = s; this.paused = false; this.publish(); }
  togglePause() { this.paused = !this.paused; this.publish(); }
  research(id: string) { if (research(this.world, 'player', id)) audio.sfx('complete', 0.7); else audio.sfx('error', 0.5); this.publish(); }
  resolveEvent(effect: string) {
    const focus = resolveEvent(this.world, effect);
    if (focus) this.renderer.cam.focus(focus.x, focus.z);
    useUI.getState().set({ event: null });
    this.publish();
  }
  acceptOffer() { acceptOffer(this.world); this.publish(); }
  rejectOffer() { rejectOffer(this.world); this.publish(); }
  proposeTrade(give: Cost, receive: Cost) { const ok = executeTrade(this.world, give, receive); this.publish(); return ok; }
  gift(res: ResourceId, amount: number) { sendGift(this.world, res, amount); this.publish(); }
  focus(x: number, z: number) { this.renderer.cam.focus(x, z); this.tutorialCtx.cameraMoved = true; }
  skipTutorial() { this.world.state.tutorialStep = -1; this.publish(); }
  async save(slot: string, name: string) { await saveGame(slot, name, this.world.state); if (slot !== 'auto') this.world.notify('Partida guardada.', 'good'); this.publish(); }
  techName(id: string) { return TECHS[id]?.name ?? id; }

  // ------------------------------------------------------------------ overlay (bars, labels, selection box)
  private drawOverlay(dt: number) {
    const ctx = this.overlay; const c = this.canvas;
    ctx.clearRect(0, 0, c.clientWidth, c.clientHeight);
    const w = this.world;
    // construction / damage bars
    for (const b of w.buildings()) {
      const bc = b.building!;
      if (b.owner !== 'player' && !this.selection.includes(b.id)) continue;
      const showProg = !bc.done, showHp = bc.done && (bc.hp < bc.maxHp * 0.98 || bc.burning > 0);
      const showGrowth = bc.done && bc.type === 'huerto' && this.selection.includes(b.id);
      if (!showProg && !showHp && !showGrowth) continue;
      const p = this.renderer.project(b.x, w.height(b.x, b.z) + 2.2, b.z);
      if (!p.visible) continue;
      const v = showProg ? bc.progress : showHp ? bc.hp / bc.maxHp : bc.growth;
      const col = showProg ? '#e3c26b' : showHp ? (bc.burning > 0 ? '#ff6a3a' : '#d05a4a') : '#8fc26b';
      ctx.fillStyle = 'rgba(15,12,8,0.75)'; ctx.fillRect(p.x - 26, p.y - 4, 52, 7);
      ctx.fillStyle = col; ctx.fillRect(p.x - 25, p.y - 3, 50 * v, 5);
    }
    // floaters
    ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'center';
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i]; f.t += dt;
      if (f.t > 1.2) { this.floaters.splice(i, 1); continue; }
      const p = this.renderer.project(f.x, f.y + f.t * 0.8, f.z);
      if (!p.visible) continue;
      ctx.globalAlpha = 1 - f.t / 1.2; ctx.fillStyle = f.color; ctx.fillText(f.text, p.x, p.y); ctx.globalAlpha = 1;
    }
    // AI villager labels when selected
    // selection rectangle
    if (this.drag?.active) {
      const d = this.drag;
      ctx.strokeStyle = 'rgba(200,230,170,0.9)'; ctx.lineWidth = 1; ctx.fillStyle = 'rgba(160,210,130,0.12)';
      ctx.fillRect(Math.min(d.x0, d.x1), Math.min(d.y0, d.y1), Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
      ctx.strokeRect(Math.min(d.x0, d.x1) + 0.5, Math.min(d.y0, d.y1) + 0.5, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
    }
  }

  private updateHover() {
    const ui = useUI.getState();
    if (this.drag?.active || this.rdrag?.moved || this.placement) { if (ui.hover) ui.set({ hover: null }); return; }
    const { entity } = this.pickAt(this.mouse.x, this.mouse.y);
    let text = '';
    if (entity?.node) {
      const n = entity.node;
      const name = n.type === 'tree' ? TREE_SPECIES[n.variant % 4] : NODE_LABEL[n.type];
      text = `${name} · ${Math.floor(n.amount)} ${RESOURCES[NODE_RESOURCE[n.type]].icon}`;
    } else if (entity?.animal) text = entity.animal.species === 'huemul' ? 'Huemul (clic derecho: cazar)' : 'Pudú (clic derecho: cazar)';
    else if (entity?.unit) text = entity.owner === 'player' ? `${entity.unit.name}` : `${entity.unit.name} · lof vecino`;
    else if (entity?.building) text = BUILDINGS[entity.building.type].name + (entity.owner === 'ai1' ? ' · lof vecino' : '');
    this.canvas.style.cursor = entity && (entity.node || entity.animal) && this.selection.length ? 'crosshair' : 'default';
    const next = text ? { text, x: this.mouse.x, y: this.mouse.y } : null;
    if ((next?.text ?? '') !== (ui.hover?.text ?? '') || (next && ui.hover && Math.hypot(next.x - ui.hover.x, next.y - ui.hover.y) > 4)) ui.set({ hover: next });
  }

  minimapClick(x: number, z: number, right: boolean) {
    if (right && this.selection.length) { this.moveSelectedTo(x, z); this.renderer.showMarker(x, z); }
    else this.focus(x, z);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onCancel);
    this.clearLongPress();
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('resize', this.onResize);
    this.unsub();
    this.renderer.dispose();
  }
}

let current: Game | null = null;
export const getGame = () => current;
export function setGame(g: Game | null) { current?.dispose(); current = g; }
export type { Quality };
