import './style.css';
import { SoundEngine } from './audio/sound';
import { BUILDINGS, TILE_SIZE } from './data/definitions';
import { getMissionForHouse } from './data/missions';
import { createInitialGameState } from './engine/mapgen';
import {
  canPlaceBuilding,
  deployMcv,
  issueMoveOrAttackCommand,
  placeBuilding,
  pushAlert,
  selfDestructDevastator,
  SimCallbacks,
  stepSimulation,
  triggerSuperweapon,
} from './engine/simulation';
import { DragBox, GameRenderer } from './render/renderer';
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
  private renderer = new GameRenderer(this.sprites);
  private sound = new SoundEngine();
  private progress: CampaignProgress = loadProgress();

  private selectedHouse: PlayableHouseId = 'atreides';
  private selectedLevel = 1;
  private unlockAll = false;

  private state: GameState | null = null;
  private hud: GameHud | null = null;
  private rafId: number | null = null;
  private lastFrameTime = 0;

  // Input state
  private keys = new Set<string>();
  private hoverWorld: { x: number; y: number } | null = null;
  private dragBox: DragBox = { active: false, startX: 0, startY: 0, endX: 0, endY: 0 };
  private isMiddlePanning = false;
  private panLastX = 0;
  private panLastY = 0;
  private minimapDragging = false;
  private lastClickTime = 0;
  private lastClickUnitType: string | null = null;
  private lastGroupTapKey = '';
  private lastGroupTapTime = 0;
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
    this.state = null;
    this.hud = null;
    this.keys.clear();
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
      onOpenHelp: () => {
        const modal = renderHelpModal(() => modal.remove());
        document.body.appendChild(modal);
      },
      onJumpCamera: (x, y) => {
        if (!this.state) return;
        this.state.camera.x = x;
        this.state.camera.y = y;
      },
      simCallbacks,
    });
    this.hud = hud;

    pushAlert(state, `Mise ${level}: ${mission.title} — ${mission.objectiveText}`, 'info');

    this.bindGameInputs(hud.mainCanvas, hud.minimapCanvas, simCallbacks);
    this.resizeCanvas(hud.mainCanvas);

    this.lastFrameTime = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;
      if (!this.state || !this.hud) return;

      this.updateCamera(this.state, dt);
      stepSimulation(this.state, dt, simCallbacks);

      const ctx = this.hud.mainCanvas.getContext('2d')!;
      this.renderer.render(ctx, this.hud.mainCanvas, this.state, this.hoverWorld, this.dragBox);
      this.renderer.renderMinimap(this.hud.minimapCanvas, this.hud.mainCanvas, this.state);
      this.hud.update(this.state, this.sound.isMuted(), this.sound.isMusicEnabled());

      if (this.state.status !== 'playing' && !this.endModalShown) {
        this.endModalShown = true;
        this.handleMissionEnd(this.state);
      }

      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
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

  private resizeCanvas(canvas: HTMLCanvasElement): void {
    const parent = canvas.parentElement;
    if (!parent) return;
    canvas.width = parent.clientWidth;
    canvas.height = parent.clientHeight;
  }

  private updateCamera(state: GameState, dt: number): void {
    const panSpeed = (18 / state.camera.zoom) * dt;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) state.camera.y -= panSpeed;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) state.camera.y += panSpeed;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) state.camera.x -= panSpeed;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) state.camera.x += panSpeed;

    state.camera.x = Math.max(2, Math.min(state.mapWidth - 2, state.camera.x));
    state.camera.y = Math.max(2, Math.min(state.mapHeight - 2, state.camera.y));
  }

  private bindGameInputs(
    canvas: HTMLCanvasElement,
    minimap: HTMLCanvasElement,
    simCb: SimCallbacks
  ): void {
    const onResize = () => this.resizeCanvas(canvas);
    window.addEventListener('resize', onResize);
    this.cleanupListeners.push(() => window.removeEventListener('resize', onResize));

    const getCanvasPos = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const onMouseDown = (e: MouseEvent) => {
      const state = this.state;
      if (!state) return;
      const pos = getCanvasPos(e);
      const world = this.renderer.screenToWorld(state, canvas, pos.x, pos.y);
      this.hoverWorld = world;

      if (e.button === 1) {
        e.preventDefault();
        this.isMiddlePanning = true;
        this.panLastX = e.clientX;
        this.panLastY = e.clientY;
        return;
      }

      if (e.button === 0) {
        // 1. Placing a finished building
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

        // 2. Superweapon target click
        if (state.superweaponTargetMode) {
          triggerSuperweapon(state, world.x, world.y, simCb);
          return;
        }

        // 3. Attack-Move mode
        if (state.attackMoveMode) {
          const sel = state.units.filter((u) => u.selected && u.team === 'player');
          issueMoveOrAttackCommand(state, sel, world.x, world.y, true, simCb);
          state.attackMoveMode = false;
          return;
        }

        // 4. Start potential Box Selection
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
      if (!state) return;
      const pos = getCanvasPos(e);
      this.hoverWorld = this.renderer.screenToWorld(state, canvas, pos.x, pos.y);

      if (this.isMiddlePanning) {
        const dx = e.clientX - this.panLastX;
        const dy = e.clientY - this.panLastY;
        this.panLastX = e.clientX;
        this.panLastY = e.clientY;
        const scale = TILE_SIZE * state.camera.zoom;
        state.camera.x -= dx / scale;
        state.camera.y -= dy / scale;
        return;
      }

      if (this.dragBox.active) {
        this.dragBox.endX = pos.x;
        this.dragBox.endY = pos.y;
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      const state = this.state;
      if (!state) return;

      if (e.button === 1) {
        this.isMiddlePanning = false;
        return;
      }

      if (e.button === 0 && this.dragBox.active) {
        const dx = Math.abs(this.dragBox.endX - this.dragBox.startX);
        const dy = Math.abs(this.dragBox.endY - this.dragBox.startY);
        const shift = e.shiftKey;

        if (dx > 8 || dy > 8) {
          // Box select player units
          const x1 = Math.min(this.dragBox.startX, this.dragBox.endX);
          const x2 = Math.max(this.dragBox.startX, this.dragBox.endX);
          const y1 = Math.min(this.dragBox.startY, this.dragBox.endY);
          const y2 = Math.max(this.dragBox.startY, this.dragBox.endY);

          if (!shift) {
            for (const u of state.units) u.selected = false;
          }
          for (const b of state.buildings) b.selected = false;

          let anySelected = false;
          for (const u of state.units) {
            if (u.team !== 'player') continue;
            const scr = this.renderer.worldToScreen(state, canvas, u.x, u.y);
            if (scr.x >= x1 && scr.x <= x2 && scr.y >= y1 && scr.y <= y2) {
              u.selected = true;
              anySelected = true;
            }
          }
          if (anySelected) this.sound.play('select');
        } else {
          // Single click select
          const pos = getCanvasPos(e);
          const world = this.renderer.screenToWorld(state, canvas, pos.x, pos.y);
          this.handleSingleClickSelect(state, canvas, world.x, world.y, shift);
        }

        this.dragBox.active = false;
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      const state = this.state;
      if (!state) return;

      // Cancel special cursor modes first
      if (state.placingBuilding || state.superweaponTargetMode || state.attackMoveMode) {
        state.placingBuilding = null;
        state.superweaponTargetMode = false;
        state.attackMoveMode = false;
        return;
      }

      const pos = getCanvasPos(e);
      const world = this.renderer.screenToWorld(state, canvas, pos.x, pos.y);

      const selUnits = state.units.filter((u) => u.selected && u.team === 'player');
      if (selUnits.length > 0) {
        issueMoveOrAttackCommand(state, selUnits, world.x, world.y, false, simCb);
        return;
      }

      // If a production building is selected, right-click sets Rally Point!
      const selB = state.buildings.find((b) => b.selected && b.team === 'player');
      if (selB && BUILDINGS[selB.type].canRally) {
        selB.rallyX = Math.max(1, Math.min(state.mapWidth - 1, world.x));
        selB.rallyY = Math.max(1, Math.min(state.mapHeight - 1, world.y));
        state.markers.push({ x: world.x, y: world.y, kind: 'rally', age: 0, maxAge: 0.7 });
        this.sound.play('command');
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const state = this.state;
      if (!state) return;
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      state.camera.zoom = Math.max(0.65, Math.min(1.85, state.camera.zoom * factor));
    };

    // Minimap panning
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
        if (sel.length > 0) issueMoveOrAttackCommand(state, sel, wx, wy, true, simCb);
      }
    };

    const onMinimapMove = (e: MouseEvent) => {
      if (this.minimapDragging) panMinimap(e);
    };

    const onWindowUp = () => {
      this.minimapDragging = false;
      this.isMiddlePanning = false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const state = this.state;
      if (!state) return;
      this.keys.add(e.code);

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

      if (e.code === 'KeyP' || e.code === 'Space') {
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
          u.targetEntityId = null;
        }
      }

      if (e.code === 'KeyG' && selUnits.length > 0) {
        for (const u of selUnits) {
          u.order = 'guard';
          u.path = [];
        }
      }

      if (e.code === 'KeyE' && selUnits.length === 1) {
        if (selUnits[0].type === 'mcv') deployMcv(state, selUnits[0], simCb);
        else if (selUnits[0].type === 'devastator') selfDestructDevastator(state, selUnits[0], simCb);
      }

      // Control Groups Ctrl+1..9 and 1..9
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
            const grp = state.units.filter((u) => u.team === 'player' && u.controlGroup === num);
            if (grp.length > 0) {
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
              if (this.lastGroupTapKey === e.code && now - this.lastGroupTapTime < 350) {
                state.camera.x = avgX / grp.length;
                state.camera.y = avgY / grp.length;
              }
              this.lastGroupTapKey = e.code;
              this.lastGroupTapTime = now;
              this.sound.play('select');
            }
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
    // Check player units first
    let clickedUnit = null;
    let bestD = 0.72;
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
        // Select all visible units of the same type!
        for (const u of state.units) {
          if (u.team !== 'player' || u.type !== clickedUnit.type) continue;
          const scr = this.renderer.worldToScreen(state, canvas, u.x, u.y);
          if (scr.x >= 0 && scr.x <= canvas.width && scr.y >= 0 && scr.y <= canvas.height) {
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

    // Otherwise check player buildings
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
