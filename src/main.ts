import './style.css';
import { SoundEngine } from './audio/sound';
import { BUILDINGS, UNITS } from './data/definitions';
import { getMissionForHouse } from './data/missions';
import { createInitialGameState } from './engine/mapgen';
import {
  canPlaceBuilding,
  computeLineFormationSlots,
  deployMcv,
  issueFormationCommand,
  issueMoveOrAttackCommand,
  placeBuilding,
  pushAlert,
  selfDestructDevastator,
  SimCallbacks,
  stepSimulation,
  triggerSuperweapon,
} from './engine/simulation';
import { DragBox, FormationPreview } from './render/renderer';
import { GameRenderer3D } from './render/renderer3d';
import { createSpriteBank } from './render/sprites';
import { CampaignProgress, GameState, PlayableHouseId } from './types';
import { GameHud } from './ui/hud';
import {
  renderCampaignMapScreen,
  renderEndMissionModal,
  renderHelpModal,
  renderTitleScreen,
} from './ui/screens';

const STORAGE_KEY = 'dune2_arrakis_reborn_progress_v1';

function loadProgress(): CampaignProgress {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as CampaignProgress;
      if (parsed && parsed.completedLevels) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return {
    completedLevels: { atreides: [], harkonnen: [], ordos: [] },
    stats: { missionsWon: 0, unitsDestroyed: 0, spiceHarvested: 0 },
  };
}

function saveProgress(p: CampaignProgress): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
  } catch {
    // ignore storage errors
  }
}

class DuneApp {
  private root: HTMLElement;
  private sprites = createSpriteBank();
  private renderer3D: GameRenderer3D | null = null;
  private sound = new SoundEngine();
  private progress: CampaignProgress = loadProgress();

  private selectedHouse: PlayableHouseId = 'atreides';
  private selectedLevel = 1;
  private unlockAll = false;
  private edgeScrollEnabled = false;

  private state: GameState | null = null;
  private hud: GameHud | null = null;
  private rafId: number | null = null;
  private lastFrameTime = 0;

  // Input state
  private keys = new Set<string>();
  private hoverWorld: { x: number; y: number } | null = null;
  private hoverScreen: { x: number; y: number } | null = null;
  private dragBox: DragBox = { active: false, startX: 0, startY: 0, endX: 0, endY: 0 };
  private formationDrag: {
    down: boolean;
    startScreenX: number;
    startScreenY: number;
    startWorldX: number;
    startWorldY: number;
    shift: boolean;
  } = { down: false, startScreenX: 0, startScreenY: 0, startWorldX: 0, startWorldY: 0, shift: false };
  private formationPreview: FormationPreview = {
    active: false,
    slots: [],
    startX: 0,
    startY: 0,
    endX: 0,
    endY: 0,
  };

  private isPanning = false;
  private isOrbiting = false;
  private panLastX = 0;
  private panLastY = 0;
  private minimapDragging = false;
  private lastClickTime = 0;
  private lastClickUnitType: string | null = null;
  private lastGroupTapKey = '';
  private lastGroupTapTime = 0;
  private harvesterCycleIndex = 0;
  private endModalShown = false;
  private cleanupListeners: Array<() => void> = [];

  constructor(root: HTMLElement) {
    this.root = root;
    this.showTitle();
  }

  private stopGameLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    for (const fn of this.cleanupListeners) fn();
    this.cleanupListeners = [];
    if (this.renderer3D) {
      this.renderer3D.dispose();
      this.renderer3D = null;
    }
    this.state = null;
    this.hud = null;
    this.keys.clear();
    this.formationPreview.active = false;
    this.formationDrag.down = false;
    this.isOrbiting = false;
    this.isPanning = false;
  }

  private showTitle(): void {
    this.stopGameLoop();
    this.sound.stopMusic();
    renderTitleScreen(this.root, this.progress, (house) => {
      this.selectedHouse = house;
      const done = this.progress.completedLevels[house]?.length ?? 0;
      this.selectedLevel = Math.min(9, done + 1);
      this.sound.play('select');
      this.showCampaignMap();
    });
  }

  private showCampaignMap(): void {
    this.stopGameLoop();
    renderCampaignMapScreen(
      this.root,
      this.selectedHouse,
      this.progress,
      this.selectedLevel,
      this.unlockAll,
      {
        onBack: () => {
          this.sound.play('select');
          this.showTitle();
        },
        onSelectLevel: (lvl) => {
          this.selectedLevel = lvl;
          this.sound.play('select');
          this.showCampaignMap();
        },
        onToggleUnlockAll: () => {
          this.unlockAll = !this.unlockAll;
          this.sound.play('select');
          this.showCampaignMap();
        },
        onLaunchMission: (lvl) => {
          this.selectedLevel = lvl;
          this.sound.play('ready');
          this.startMission(this.selectedHouse, lvl);
        },
      }
    );
  }

  private startMission(house: PlayableHouseId, level: number): void {
    this.stopGameLoop();
    const mission = getMissionForHouse(house, level);
    const state = createInitialGameState(mission);
    this.state = state;
    this.endModalShown = false;

    const simCallbacks: SimCallbacks = {
      onSound: (s) => this.sound.play(s),
    };

    const hud = new GameHud(this.root, this.sprites, state, {
      onExitToMap: () => this.showCampaignMap(),
      onTogglePause: () => {
        if (!this.state) return;
        this.state.paused = !this.state.paused;
      },
      onCycleSpeed: () => {
        if (!this.state) return;
        this.state.gameSpeed =
          this.state.gameSpeed === 1 ? 1.5 : this.state.gameSpeed === 1.5 ? 2 : 1;
      },
      onToggleMute: () => {
        this.sound.toggleMute();
      },
      onToggleMusic: () => {
        this.sound.toggleMusic();
      },
      onToggleEdgeScroll: () => {
        this.edgeScrollEnabled = !this.edgeScrollEnabled;
      },
      onResetCamera3D: () => {
        if (!this.state) return;
        this.state.camera.targetYaw = 0;
        this.state.camera.targetPitch = 0.92;
        this.state.camera.targetZoom = 1.0;
      },
      onOpenHelp: () => {
        const modal = renderHelpModal(() => modal.remove());
        document.body.appendChild(modal);
      },
      onJumpCamera: (x, y) => {
        if (!this.state) return;
        this.state.camera.x = x;
        this.state.camera.y = y;
      },
      onSelectAllArmy: () => this.selectAllCombatUnits(),
      onCycleHarvester: () => this.cycleHarvester(),
      onSelectControlGroup: (num) => this.selectControlGroup(num),
      simCallbacks,
    });
    this.hud = hud;
    this.renderer3D = new GameRenderer3D(hud.mainCanvas, this.sprites);

    pushAlert(state, `Mise ${level}: ${mission.title} — ${mission.objectiveText}`, 'info');

    this.bindGameInputs(hud.mainCanvas, hud.overlayCanvas, hud.minimapCanvas, simCallbacks);
    this.resizeCanvases(hud.mainCanvas, hud.overlayCanvas);

    this.lastFrameTime = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;
      if (!this.state || !this.hud || !this.renderer3D) return;

      this.updateCamera(this.state, this.hud.mainCanvas, dt);
      stepSimulation(this.state, dt, simCallbacks);

      this.renderer3D.render(
        this.hud.overlayCanvas,
        this.hud.mainCanvas,
        this.state,
        this.hoverWorld,
        this.dragBox,
        this.formationPreview
      );
      this.renderer3D.renderMinimap(this.hud.minimapCanvas, this.hud.mainCanvas, this.state);
      this.hud.update(
        this.state,
        this.sound.isMuted(),
        this.sound.isMusicEnabled(),
        this.edgeScrollEnabled
      );

      if (this.state.status !== 'playing' && !this.endModalShown) {
        this.endModalShown = true;
        this.handleMissionEnd(this.state);
      }

      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  private selectAllCombatUnits(): void {
    const state = this.state;
    if (!state) return;
    const combat = state.units.filter(
      (u) => u.team === 'player' && u.type !== 'harvester' && u.type !== 'mcv'
    );
    if (combat.length === 0) return;
    for (const u of state.units) u.selected = false;
    for (const b of state.buildings) b.selected = false;
    for (const u of combat) u.selected = true;
    this.sound.play('select');
  }

  private cycleHarvester(): void {
    const state = this.state;
    if (!state) return;
    const harvs = state.units.filter((u) => u.team === 'player' && u.type === 'harvester');
    if (harvs.length === 0) return;
    const sorted = [...harvs].sort((a, b) => (a.order === 'idle' ? -1 : 1) - (b.order === 'idle' ? -1 : 1));
    const pick = sorted[this.harvesterCycleIndex % sorted.length];
    this.harvesterCycleIndex++;
    for (const u of state.units) u.selected = false;
    for (const b of state.buildings) b.selected = false;
    pick.selected = true;
    state.camera.x = pick.x;
    state.camera.y = pick.y;
    this.sound.play('select');
  }

  private selectControlGroup(num: number): void {
    const state = this.state;
    if (!state) return;
    const grp = state.units.filter((u) => u.team === 'player' && u.controlGroup === num);
    if (grp.length === 0) return;
    for (const u of state.units) u.selected = false;
    for (const b of state.buildings) b.selected = false;
    let avgX = 0;
    let avgY = 0;
    for (const u of grp) {
      u.selected = true;
      avgX += u.x;
      avgY += u.y;
    }
    const now = performance.now();
    const key = `Digit${num}`;
    if (this.lastGroupTapKey === key && now - this.lastGroupTapTime < 360) {
      state.camera.x = avgX / grp.length;
      state.camera.y = avgY / grp.length;
    }
    this.lastGroupTapKey = key;
    this.lastGroupTapTime = now;
    this.sound.play('select');
  }

  private handleMissionEnd(state: GameState): void {
    if (state.status === 'victory') {
      const list = this.progress.completedLevels[state.playerHouse] ?? [];
      if (!list.includes(state.mission.level)) {
        list.push(state.mission.level);
        list.sort((a, b) => a - b);
        this.progress.completedLevels[state.playerHouse] = list;
      }
      this.progress.stats.missionsWon++;
      this.progress.stats.unitsDestroyed += state.stats.unitsDestroyed;
      this.progress.stats.spiceHarvested += Math.round(state.stats.spiceHarvested);
      saveProgress(this.progress);
      this.selectedLevel = Math.min(9, state.mission.level + 1);
    }

    const modal = renderEndMissionModal(
      state,
      () => {
        modal.remove();
        this.showCampaignMap();
      },
      () => {
        modal.remove();
        this.startMission(state.playerHouse, state.mission.level);
      }
    );
    document.body.appendChild(modal);
  }

  private resizeCanvases(mainCanvas: HTMLCanvasElement, overlayCanvas: HTMLCanvasElement): void {
    const parent = mainCanvas.parentElement;
    if (!parent) return;
    const w = parent.clientWidth;
    const h = parent.clientHeight;
    overlayCanvas.width = w;
    overlayCanvas.height = h;
    this.renderer3D?.resize(w, h);
  }

  private updateCamera(state: GameState, canvas: HTMLCanvasElement, dt: number): void {
    // Smooth 3D Orbit with Z / C keys
    if (this.keys.has('KeyZ')) state.camera.targetYaw -= 1.6 * dt;
    if (this.keys.has('KeyC')) state.camera.targetYaw += 1.6 * dt;

    // Smooth interpolation for Zoom, Yaw, and Pitch
    state.camera.zoom += (state.camera.targetZoom - state.camera.zoom) * Math.min(1, dt * 12);
    state.camera.yaw += (state.camera.targetYaw - state.camera.yaw) * Math.min(1, dt * 12);
    state.camera.pitch += (state.camera.targetPitch - state.camera.pitch) * Math.min(1, dt * 12);

    // Smooth Inertial WASD / Arrow / Edge-Scroll aligned to 3D Camera Yaw!
    let rightInput = 0;
    let forwardInput = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) forwardInput += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) forwardInput -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) rightInput -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) rightInput += 1;

    if (this.edgeScrollEnabled && this.hoverScreen && !this.dragBox.active && !this.isPanning && !this.isOrbiting) {
      const margin = 20;
      if (this.hoverScreen.x < margin) rightInput -= 1;
      else if (this.hoverScreen.x > canvas.clientWidth - margin) rightInput += 1;
      if (this.hoverScreen.y < margin) forwardInput += 1;
      else if (this.hoverScreen.y > canvas.clientHeight - margin) forwardInput -= 1;
    }

    const yaw = state.camera.yaw;
    // Camera forward on XZ plane is (-sin(yaw), -cos(yaw)), right is (cos(yaw), -sin(yaw))
    const ix = rightInput * Math.cos(yaw) - forwardInput * Math.sin(yaw);
    const iy = -rightInput * Math.sin(yaw) - forwardInput * Math.cos(yaw);

    const maxSpeed = 22 / Math.max(0.55, state.camera.zoom);
    if (Math.abs(ix) > 0.01 || Math.abs(iy) > 0.01) {
      const len = Math.hypot(ix, iy);
      const targetVx = (ix / len) * maxSpeed;
      const targetVy = (iy / len) * maxSpeed;
      state.camera.vx += (targetVx - state.camera.vx) * Math.min(1, dt * 13);
      state.camera.vy += (targetVy - state.camera.vy) * Math.min(1, dt * 13);
    } else {
      const damp = Math.exp(-12 * dt);
      state.camera.vx *= damp;
      state.camera.vy *= damp;
      if (Math.abs(state.camera.vx) < 0.05) state.camera.vx = 0;
      if (Math.abs(state.camera.vy) < 0.05) state.camera.vy = 0;
    }

    state.camera.x += state.camera.vx * dt;
    state.camera.y += state.camera.vy * dt;
    state.camera.x = Math.max(2, Math.min(state.mapWidth - 2, state.camera.x));
    state.camera.y = Math.max(2, Math.min(state.mapHeight - 2, state.camera.y));
  }

  private updateDynamicCursor(canvas: HTMLCanvasElement, state: GameState, world: { x: number; y: number }): void {
    if (this.isPanning || this.isOrbiting) {
      canvas.style.cursor = 'grabbing';
      return;
    }
    if (this.keys.has('Space') || this.keys.has('AltLeft') || this.keys.has('AltRight')) {
      canvas.style.cursor = 'grab';
      return;
    }
    if (state.placingBuilding || state.superweaponTargetMode || state.attackMoveMode) {
      canvas.style.cursor = 'crosshair';
      return;
    }
    const hasSelUnits = state.units.some((u) => u.selected && u.team === 'player');
    if (hasSelUnits) {
      const overEnemy =
        state.units.some((u) => u.team === 'enemy' && Math.hypot(u.x - world.x, u.y - world.y) < 0.78) ||
        state.buildings.some(
          (b) =>
            b.team === 'enemy' &&
            world.x >= b.tileX &&
            world.x <= b.tileX + b.width &&
            world.y >= b.tileY &&
            world.y <= b.tileY + b.height
        );
      if (overEnemy) {
        canvas.style.cursor = 'crosshair';
        return;
      }
    }
    const overFriendly =
      state.units.some((u) => u.team === 'player' && Math.hypot(u.x - world.x, u.y - world.y) < 0.78) ||
      state.buildings.some(
        (b) =>
          b.team === 'player' &&
          world.x >= b.tileX &&
          world.x <= b.tileX + b.width &&
          world.y >= b.tileY &&
          world.y <= b.tileY + b.height
      );
    canvas.style.cursor = overFriendly ? 'pointer' : 'default';
  }

  private bindGameInputs(
    canvas: HTMLCanvasElement,
    overlayCanvas: HTMLCanvasElement,
    minimap: HTMLCanvasElement,
    simCb: SimCallbacks
  ): void {
    const onResize = () => this.resizeCanvases(canvas, overlayCanvas);
    window.addEventListener('resize', onResize);
    this.cleanupListeners.push(() => window.removeEventListener('resize', onResize));

    const getCanvasPos = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const onMouseDown = (e: MouseEvent) => {
      const state = this.state;
      const r3d = this.renderer3D;
      if (!state || !r3d) return;
      const pos = getCanvasPos(e);
      const world = r3d.screenToWorld(state, canvas, pos.x, pos.y);
      this.hoverScreen = pos;
      this.hoverWorld = world;

      // Alt + Left-Drag OR Shift + Middle-Drag orbits & tilts 3D camera!
      if ((e.button === 0 && e.altKey) || (e.button === 1 && e.shiftKey)) {
        e.preventDefault();
        this.isOrbiting = true;
        this.panLastX = e.clientX;
        this.panLastY = e.clientY;
        canvas.style.cursor = 'grabbing';
        return;
      }

      // Middle-mouse OR Space + Left-click pans camera
      if (e.button === 1 || (e.button === 0 && this.keys.has('Space'))) {
        e.preventDefault();
        this.isPanning = true;
        this.panLastX = e.clientX;
        this.panLastY = e.clientY;
        canvas.style.cursor = 'grabbing';
        return;
      }

      // Right-mouse down starts potential Formation Drag!
      if (e.button === 2) {
        if (state.placingBuilding || state.superweaponTargetMode || state.attackMoveMode) {
          state.placingBuilding = null;
          state.superweaponTargetMode = false;
          state.attackMoveMode = false;
          return;
        }
        this.formationDrag = {
          down: true,
          startScreenX: pos.x,
          startScreenY: pos.y,
          startWorldX: world.x,
          startWorldY: world.y,
          shift: e.shiftKey,
        };
        this.formationPreview.active = false;
        return;
      }

      if (e.button === 0) {
        if (state.placingBuilding) {
          const bType = state.placingBuilding;
          const def = BUILDINGS[bType];
          const tx = Math.floor(world.x - def.width * 0.5 + 0.5);
          const ty = Math.floor(world.y - def.height * 0.5 + 0.5);
          if (canPlaceBuilding(state, bType, tx, ty, 'player')) {
            placeBuilding(state, bType, tx, ty, 'player', state.playerHouse, false, simCb);
            if (state.playerEcon.readyBuilding === bType) {
              state.playerEcon.readyBuilding = null;
            }
            state.placingBuilding = null;
          } else {
            pushAlert(state, 'Zde nelze stavět! Budovy vyžadují skálu/beton poblíž základny.', 'warning');
            this.sound.play('alert');
          }
          return;
        }

        if (state.superweaponTargetMode) {
          triggerSuperweapon(state, world.x, world.y, simCb);
          return;
        }

        if (state.attackMoveMode) {
          const sel = state.units.filter((u) => u.selected && u.team === 'player');
          issueMoveOrAttackCommand(state, sel, world.x, world.y, true, simCb, e.shiftKey);
          state.attackMoveMode = false;
          return;
        }

        this.dragBox = {
          active: true,
          startX: pos.x,
          startY: pos.y,
          endX: pos.x,
          endY: pos.y,
        };
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      const state = this.state;
      const r3d = this.renderer3D;
      if (!state || !r3d) return;
      const pos = getCanvasPos(e);
      const inside = pos.x >= 0 && pos.y >= 0 && pos.x <= canvas.clientWidth && pos.y <= canvas.clientHeight;
      this.hoverScreen = inside ? pos : null;
      const world = r3d.screenToWorld(state, canvas, pos.x, pos.y);
      this.hoverWorld = world;

      if (this.isOrbiting) {
        const dx = e.clientX - this.panLastX;
        const dy = e.clientY - this.panLastY;
        this.panLastX = e.clientX;
        this.panLastY = e.clientY;
        state.camera.targetYaw -= dx * 0.0075;
        state.camera.targetPitch = Math.max(0.45, Math.min(1.36, state.camera.targetPitch + dy * 0.006));
        return;
      }

      if (this.isPanning) {
        const dx = e.clientX - this.panLastX;
        const dy = e.clientY - this.panLastY;
        this.panLastX = e.clientX;
        this.panLastY = e.clientY;
        const panScale = 0.038 / Math.max(0.5, state.camera.zoom);
        const yaw = state.camera.yaw;
        state.camera.x -= (dx * Math.cos(yaw) + dy * Math.sin(yaw)) * panScale;
        state.camera.y -= (-dx * Math.sin(yaw) + dy * Math.cos(yaw)) * panScale;
        return;
      }

      if (this.dragBox.active) {
        this.dragBox.endX = pos.x;
        this.dragBox.endY = pos.y;
      }

      if (this.formationDrag.down) {
        const distPx = Math.hypot(
          pos.x - this.formationDrag.startScreenX,
          pos.y - this.formationDrag.startScreenY
        );
        const selUnits = state.units.filter((u) => u.selected && u.team === 'player');
        if (distPx > 18 && selUnits.length >= 2) {
          const slots = computeLineFormationSlots(
            selUnits.length,
            this.formationDrag.startWorldX,
            this.formationDrag.startWorldY,
            world.x,
            world.y,
            state.mapWidth,
            state.mapHeight
          );
          this.formationPreview = {
            active: true,
            slots,
            startX: this.formationDrag.startWorldX,
            startY: this.formationDrag.startWorldY,
            endX: world.x,
            endY: world.y,
          };
        } else {
          this.formationPreview.active = false;
        }
      }

      if (inside) this.updateDynamicCursor(canvas, state, world);
    };

    const onMouseUp = (e: MouseEvent) => {
      const state = this.state;
      const r3d = this.renderer3D;
      if (!state || !r3d) return;

      if (this.isOrbiting) {
        this.isOrbiting = false;
        canvas.style.cursor = 'default';
        return;
      }

      if (this.isPanning && (e.button === 1 || e.button === 0)) {
        this.isPanning = false;
        canvas.style.cursor = 'default';
        return;
      }

      if (e.button === 2 && this.formationDrag.down) {
        this.formationDrag.down = false;
        const pos = getCanvasPos(e);
        const world = r3d.screenToWorld(state, canvas, pos.x, pos.y);
        const selUnits = state.units.filter((u) => u.selected && u.team === 'player');

        if (this.formationPreview.active && selUnits.length >= 2) {
          issueFormationCommand(
            state,
            selUnits,
            this.formationPreview.slots,
            false,
            simCb,
            this.formationDrag.shift
          );
          this.formationPreview.active = false;
          return;
        }
        this.formationPreview.active = false;

        if (selUnits.length > 0) {
          issueMoveOrAttackCommand(
            state,
            selUnits,
            world.x,
            world.y,
            false,
            simCb,
            this.formationDrag.shift
          );
          return;
        }

        const selB = state.buildings.find((b) => b.selected && b.team === 'player');
        if (selB && BUILDINGS[selB.type].canRally) {
          selB.rallyX = Math.max(1, Math.min(state.mapWidth - 1, world.x));
          selB.rallyY = Math.max(1, Math.min(state.mapHeight - 1, world.y));
          state.markers.push({ x: world.x, y: world.y, kind: 'rally', age: 0, maxAge: 0.7 });
          this.sound.play('command');
        }
        return;
      }

      if (e.button === 0 && this.dragBox.active) {
        const dx = Math.abs(this.dragBox.endX - this.dragBox.startX);
        const dy = Math.abs(this.dragBox.endY - this.dragBox.startY);
        const shift = e.shiftKey;

        if (dx > 8 || dy > 8) {
          const x1 = Math.min(this.dragBox.startX, this.dragBox.endX);
          const x2 = Math.max(this.dragBox.startX, this.dragBox.endX);
          const y1 = Math.min(this.dragBox.startY, this.dragBox.endY);
          const y2 = Math.max(this.dragBox.startY, this.dragBox.endY);

          if (!shift) {
            for (const u of state.units) u.selected = false;
          }
          for (const b of state.buildings) b.selected = false;

          const boxed = state.units.filter((u) => {
            if (u.team !== 'player') return false;
            const scr = r3d.worldToScreen(state, canvas, u.x, u.y, 0.35);
            return scr.x >= x1 && scr.x <= x2 && scr.y >= y1 && scr.y <= y2;
          });

          const combatOnly = boxed.filter((u) => UNITS[u.type].weapon !== undefined);
          const toSelect = combatOnly.length > 0 ? combatOnly : boxed;
          for (const u of toSelect) u.selected = true;
          if (toSelect.length > 0) this.sound.play('select');
        } else {
          const pos = getCanvasPos(e);
          const world = r3d.screenToWorld(state, canvas, pos.x, pos.y);
          this.handleSingleClickSelect(state, canvas, world.x, world.y, shift);
        }

        this.dragBox.active = false;
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const state = this.state;
      if (!state) return;
      const factor = e.deltaY < 0 ? 1.15 : 0.87;
      state.camera.targetZoom = Math.max(0.55, Math.min(2.35, state.camera.targetZoom * factor));
    };

    const panMinimap = (e: MouseEvent) => {
      const state = this.state;
      if (!state || !state.playerEcon.hasRadar) return;
      const rect = minimap.getBoundingClientRect();
      const rx = (e.clientX - rect.left) / rect.width;
      const ry = (e.clientY - rect.top) / rect.height;
      state.camera.x = Math.max(1, Math.min(state.mapWidth - 1, rx * state.mapWidth));
      state.camera.y = Math.max(1, Math.min(state.mapHeight - 1, ry * state.mapHeight));
    };

    const onMinimapDown = (e: MouseEvent) => {
      if (e.button === 0) {
        this.minimapDragging = true;
        panMinimap(e);
      } else if (e.button === 2) {
        e.preventDefault();
        const state = this.state;
        if (!state || !state.playerEcon.hasRadar) return;
        const rect = minimap.getBoundingClientRect();
        const wx = ((e.clientX - rect.left) / rect.width) * state.mapWidth;
        const wy = ((e.clientY - rect.top) / rect.height) * state.mapHeight;
        const sel = state.units.filter((u) => u.selected && u.team === 'player');
        if (sel.length > 0) issueMoveOrAttackCommand(state, sel, wx, wy, true, simCb, e.shiftKey);
      }
    };

    const onMinimapMove = (e: MouseEvent) => {
      if (this.minimapDragging) panMinimap(e);
    };

    const onWindowUp = () => {
      this.minimapDragging = false;
      this.isPanning = false;
      this.isOrbiting = false;
      this.formationDrag.down = false;
      this.formationPreview.active = false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const state = this.state;
      if (!state) return;
      this.keys.add(e.code);

      if (e.code === 'Space') {
        e.preventDefault();
        return;
      }

      if (e.code === 'Tab') {
        e.preventDefault();
        this.hud?.toggleBuildTab();
        return;
      }

      if (e.code === 'KeyR') {
        state.camera.targetYaw = 0;
        state.camera.targetPitch = 0.92;
        state.camera.targetZoom = 1.0;
        return;
      }

      if (e.code === 'F2') {
        e.preventDefault();
        this.selectAllCombatUnits();
        return;
      }

      if (e.code === 'Period') {
        this.cycleHarvester();
        return;
      }

      if (e.code === 'Escape') {
        if (state.placingBuilding || state.superweaponTargetMode || state.attackMoveMode) {
          state.placingBuilding = null;
          state.superweaponTargetMode = false;
          state.attackMoveMode = false;
        } else {
          for (const u of state.units) u.selected = false;
          for (const b of state.buildings) b.selected = false;
        }
        return;
      }

      if (e.code === 'KeyP') {
        e.preventDefault();
        state.paused = !state.paused;
        return;
      }

      if (e.code === 'KeyH') {
        const cy = state.buildings.find((b) => b.team === 'player' && b.type === 'conyard');
        if (cy) {
          state.camera.x = cy.tileX + 1;
          state.camera.y = cy.tileY + 1;
        }
        return;
      }

      const selUnits = state.units.filter((u) => u.selected && u.team === 'player');

      if (e.code === 'KeyQ' && selUnits.length > 0) {
        state.attackMoveMode = true;
      }

      if (e.code === 'KeyX' && selUnits.length > 0) {
        for (const u of selUnits) {
          u.order = 'idle';
          u.path = [];
          u.waypoints = [];
          u.targetEntityId = null;
        }
      }

      if (e.code === 'KeyG' && selUnits.length > 0) {
        for (const u of selUnits) {
          u.order = 'guard';
          u.path = [];
          u.waypoints = [];
        }
      }

      if (e.code === 'KeyE' && selUnits.length === 1) {
        if (selUnits[0].type === 'mcv') deployMcv(state, selUnits[0], simCb);
        else if (selUnits[0].type === 'devastator') selfDestructDevastator(state, selUnits[0], simCb);
      }

      if (e.code.startsWith('Digit')) {
        const num = Number(e.code.replace('Digit', ''));
        if (num >= 1 && num <= 9) {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            for (const u of state.units) {
              if (u.controlGroup === num) u.controlGroup = null;
            }
            for (const u of selUnits) u.controlGroup = num;
            this.sound.play('select');
          } else {
            this.selectControlGroup(num);
          }
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };

    canvas.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    canvas.addEventListener('contextmenu', onContextMenu);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    minimap.addEventListener('mousedown', onMinimapDown);
    minimap.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', onMinimapMove);
    window.addEventListener('mouseup', onWindowUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    this.cleanupListeners.push(() => {
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('wheel', onWheel);
      minimap.removeEventListener('mousedown', onMinimapDown);
      window.removeEventListener('mousemove', onMinimapMove);
      window.removeEventListener('mouseup', onWindowUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    });
  }

  private handleSingleClickSelect(
    state: GameState,
    canvas: HTMLCanvasElement,
    wx: number,
    wy: number,
    shift: boolean
  ): void {
    const r3d = this.renderer3D;
    if (!r3d) return;

    let clickedUnit = null;
    let bestD = 0.85;
    for (const u of state.units) {
      if (u.team !== 'player') continue;
      const d = Math.hypot(u.x - wx, u.y - wy);
      if (d < bestD) {
        bestD = d;
        clickedUnit = u;
      }
    }

    if (clickedUnit) {
      for (const b of state.buildings) b.selected = false;
      const now = performance.now();
      const isDoubleClick =
        now - this.lastClickTime < 350 && this.lastClickUnitType === clickedUnit.type;
      this.lastClickTime = now;
      this.lastClickUnitType = clickedUnit.type;

      if (isDoubleClick) {
        for (const u of state.units) {
          if (u.team !== 'player' || u.type !== clickedUnit.type) continue;
          const scr = r3d.worldToScreen(state, canvas, u.x, u.y, 0.35);
          if (scr.x >= 0 && scr.x <= canvas.clientWidth && scr.y >= 0 && scr.y <= canvas.clientHeight) {
            u.selected = true;
          }
        }
      } else if (shift) {
        clickedUnit.selected = !clickedUnit.selected;
      } else {
        for (const u of state.units) u.selected = false;
        clickedUnit.selected = true;
      }
      this.sound.play('select');
      return;
    }

    const clickedB = state.buildings.find(
      (b) =>
        b.team === 'player' &&
        wx >= b.tileX &&
        wx <= b.tileX + b.width &&
        wy >= b.tileY &&
        wy <= b.tileY + b.height
    );
    if (clickedB) {
      for (const u of state.units) u.selected = false;
      for (const b of state.buildings) b.selected = false;
      clickedB.selected = true;
      this.sound.play('select');
      return;
    }

    if (!shift) {
      for (const u of state.units) u.selected = false;
      for (const b of state.buildings) b.selected = false;
    }
  }
}

const appRoot = document.getElementById('app');
if (appRoot) {
  new DuneApp(appRoot);
}
