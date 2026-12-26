import './style.css';
import { SoundEngine } from './audio/sound';
import { BUILDINGS, DIFFICULTIES, HOUSES, UNITS } from './data/definitions';
import { createSkirmishMission, getMissionForHouse } from './data/missions';
import { CHEAT_DEFS, executeCheat, feedCheatSecret } from './engine/cheats';
import { createInitialGameState } from './engine/mapgen';
import {
  deleteSaveSlot,
  hasAnySave,
  listSaveSlots,
  loadGameFromSlot,
  saveGameToSlot,
  SaveSlotId,
} from './engine/saveload';
import {
  buildersForOrder,
  siteAt,
  commandTarget,
  computeLineFormationSlots,
  deployMcv,
  issueFormationCommand,
  issueMoveOrAttackCommand,
  queueBuilding,
  pushAlert,
  selfDestructDevastator,
  SITE_LIMIT,
  SimCallbacks,
  stepSimulation,
  triggerSuperweapon,
} from './engine/simulation';
import { DragBox, FormationPreview } from './render/renderer';
import { GameRenderer3D } from './render/renderer3d';
import { createSpriteBank } from './render/sprites';
import { CampaignProgress, DifficultyId, GameState, PlayableHouseId, SkirmishConfig } from './types';
import { Action, actionIds, cancelTarget, edgeDirection, loadSettings, showOptions, unitActions } from './ui/controls';
import { GameHud } from './ui/hud';
import {
  renderCampaignMapScreen,
  renderEndMissionModal,
  renderSkirmishScreen,
  renderTitleScreen,
} from './ui/screens';

const STORAGE_KEY = 'dune2_arrakis_reborn_progress_v1';
const DIFFICULTY_KEY = 'arrakis.difficulty.v1';

function loadDifficulty(): DifficultyId {
  try {
    const raw = localStorage.getItem(DIFFICULTY_KEY);
    if (raw === 'easy' || raw === 'normal' || raw === 'hard') return raw;
  } catch {
    // ignore storage errors
  }
  return 'normal';
}

function saveDifficulty(d: DifficultyId): void {
  try {
    localStorage.setItem(DIFFICULTY_KEY, d);
  } catch {
    // ignore storage errors
  }
}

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
  private difficulty: DifficultyId = loadDifficulty();
  private skirmishConfig: SkirmishConfig = {
    house: 'atreides',
    opponentCount: 2,
    diplomacy: 'ffa',
    archetype: 'random',
    difficulty: this.difficulty,
    techLevel: 9,
    hasSandworm: true,
  };
  private settings = loadSettings();
  private dialog: HTMLDialogElement | null = null;
  private zoomAnchor: { x: number; y: number } | null = null;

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

  private edgeCursor = '';
  private edgeSince = 0;
  private panButton: number | null = null;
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
  private cheatBuffer = '';
  private cheatBufferTime = 0;
  private cheatCamSnapshot: {
    x: number;
    y: number;
    yaw: number;
    targetYaw: number;
    pitch: number;
    targetPitch: number;
  } | null = null;
  private cleanupListeners: Array<() => void> = [];

  constructor(root: HTMLElement) {
    this.root = root;
    this.showTitle();
  }

  private stopGameLoop(): void {
    this.root.inert = false;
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
    this.dialog?.remove();
    this.dialog = null;
    this.clearInput();
    this.lastGroupTapKey = '';
    this.lastClickUnitType = null;
    this.harvesterCycleIndex = 0;
    this.cheatBuffer = '';
    this.cheatCamSnapshot = null;
  }

  private showTitle(): void {
    this.stopGameLoop();
    this.sound.stopMusic();
    renderTitleScreen(
      this.root,
      this.progress,
      (house) => {
        this.selectedHouse = house;
        const done = this.progress.completedLevels[house]?.length ?? 0;
        this.selectedLevel = Math.min(9, done + 1);
        this.sound.play('select');
        this.showCampaignMap();
      },
      () => this.openSaveLoadModal('load'),
      hasAnySave(),
      () => {
        this.sound.play('select');
        this.skirmishConfig.difficulty = this.difficulty;
        this.showSkirmishSetup();
      }
    );
  }

  private showSkirmishSetup(): void {
    this.stopGameLoop();
    renderSkirmishScreen(this.root, this.skirmishConfig, {
      onBack: () => {
        this.sound.play('select');
        this.showTitle();
      },
      onChange: (next) => {
        this.skirmishConfig = next;
        this.difficulty = next.difficulty;
        saveDifficulty(next.difficulty);
        this.sound.play('select');
        this.showSkirmishSetup();
      },
      onLaunch: (cfg) => {
        this.skirmishConfig = cfg;
        this.difficulty = cfg.difficulty;
        saveDifficulty(cfg.difficulty);
        this.sound.play('ready');
        this.startSkirmish(cfg);
      },
      onOpenLoad: () => {
        this.sound.play('select');
        this.openSaveLoadModal('load');
      },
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
      this.difficulty,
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
        onSelectDifficulty: (d) => {
          this.difficulty = d;
          saveDifficulty(d);
          this.sound.play('select');
          this.showCampaignMap();
        },
        onLaunchMission: (lvl) => {
          this.selectedLevel = lvl;
          this.sound.play('ready');
          this.startMission(this.selectedHouse, lvl);
        },
        onOpenLoad: () => {
          this.sound.play('select');
          this.openSaveLoadModal('load');
        },
      }
    );
  }

  private freshRandomSeed(): number {
    return ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0) || 1337;
  }

  private startMission(house: PlayableHouseId, level: number): void {
    const mission = getMissionForHouse(house, level);
    const state = createInitialGameState(mission, this.difficulty, {
      randomSeed: this.freshRandomSeed(),
      diplomacy: 'coalition',
      isSkirmish: false,
    });
    this.launchGameState(state, false);
  }

  private startSkirmish(config: SkirmishConfig): void {
    const mission = createSkirmishMission(config);
    const state = createInitialGameState(mission, config.difficulty, {
      randomSeed: this.freshRandomSeed(),
      archetype: config.archetype,
      diplomacy: config.diplomacy,
      isSkirmish: true,
    });
    this.launchGameState(state, false);
  }

  private launchGameState(state: GameState, isLoaded: boolean): void {
    this.stopGameLoop();
    this.selectedHouse = state.playerHouse;
    this.selectedLevel = state.mission.level;
    this.difficulty = state.difficulty;
    this.state = state;
    this.endModalShown = false;

    if (isLoaded) {
      pushAlert(
        state,
        `Hra načtena: Mise ${state.mission.level} (${state.mission.regionName}).`,
        'success'
      );
    }

    const simCallbacks: SimCallbacks = {
      onSound: (s) => this.sound.play(s),
    };

    const hud = new GameHud(this.root, this.sprites, state, this.settings, {
      action: id => this.runAction(id, simCallbacks),
      menu: () => this.openMenu(),
      assign: () => this.openGroupPicker(),
      destruct: () => {
        const unit = state.units.find(u => u.team === 'player' && u.selected && u.type === 'devastator');
        if (!unit) return;
        this.confirm('Odpálit Devastator?', 'Výbuch zničí tank a zasáhne okolí.', 'Odpálit', () => {
          selfDestructDevastator(state, unit, simCallbacks);
          unit.selected = false;
        });
      },
      jump: (x, y) => { state.camera.x = x; state.camera.y = y; },
      selectGroup: n => this.selectControlGroup(n),
      sound: simCallbacks,
    });
    this.hud = hud;
    this.renderer3D = new GameRenderer3D(hud.mainCanvas, this.sprites);

    this.renderer3D.configure(this.settings.low, this.settings.reduced);
    hud.mainCanvas.focus({ preventScroll: true });
    this.bindGameInputs(hud.mainCanvas, hud.overlayCanvas, hud.minimapCanvas, simCallbacks);
    this.resizeCanvases(hud.mainCanvas, hud.overlayCanvas);

    this.lastFrameTime = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;
      if (!this.state || !this.hud || !this.renderer3D) return;

      if (this.dialog || state.status !== 'playing') {
        this.rafId = requestAnimationFrame(loop);
        return;
      }
      if (state.attackMoveMode && !state.units.some(u => u.selected && u.team === 'player')) state.attackMoveMode = false;
      this.updateCamera(state, hud.mainCanvas, dt);
      stepSimulation(this.state, dt, simCallbacks);

      if (this.hoverScreen) {
        this.hoverWorld = this.renderer3D.screenToWorld(state, hud.mainCanvas, this.hoverScreen.x, this.hoverScreen.y);
        this.updateDynamicCursor(hud.mainCanvas, state, this.hoverWorld);
        this.updateFormation(state, this.hoverScreen, this.hoverWorld);
      }
      this.renderer3D.render(
        this.hud.overlayCanvas,
        this.hud.mainCanvas,
        this.state,
        this.hoverWorld,
        this.dragBox,
        this.formationPreview
      );
      if (state.playerEcon.hasRadar) this.renderer3D.renderMinimap(hud.minimapCanvas, hud.mainCanvas, state);
      this.hud.update();

      if (this.state.status !== 'playing' && !this.endModalShown) {
        this.endModalShown = true;
        this.handleMissionEnd(this.state);
      }

      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  private clearInput() {
    this.keys.clear();
    this.hoverScreen = this.hoverWorld = this.zoomAnchor = null;
    this.dragBox.active = this.formationDrag.down = this.formationPreview.active = false;
    this.minimapDragging = this.isOrbiting = false;
    this.panButton = null;
    this.edgeCursor = '';
    if (this.state) this.state.camera.vx = this.state.camera.vy = 0;
  }

  private modal(title: string, contents: string): HTMLDialogElement {
    const state = this.state;
    const paused = state?.paused ?? false;
    this.clearInput();
    if (state) state.paused = true;
    const dialog = document.createElement('dialog');
    this.dialog = dialog;
    dialog.className = 'modal-card';
    dialog.setAttribute('aria-label', title);
    dialog.innerHTML = `<h2>${title}</h2>${contents}`;
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (this.dialog !== dialog) return;
      this.dialog = null;
      if (state) state.paused = paused;
    });
    dialog.onclick = e => {
      const r = dialog.getBoundingClientRect();
      if (e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) dialog.close();
    };
    document.body.append(dialog);
    dialog.showModal();
    return dialog;
  }

  private confirm(title: string, message: string, label: string, accept: () => void) {
    const dialog = this.modal(title, `<p>${message}</p>
      <button autofocus class="btn-secondary">Zrušit</button> <button class="btn-primary">${label}</button>`);
    dialog.querySelector('button')!.onclick = () => dialog.close();
    dialog.querySelector<HTMLButtonElement>('.btn-primary')!.onclick = () => {
      dialog.close();
      accept();
    };
  }

  private openMenu() {
    const dialog = this.modal('Menu mise', `<p>${this.state!.mission.objectiveText}</p>
      <div class="menu-buttons">
        <button id="resume" autofocus>Zpět do hry</button>
        <button id="btn-save-game">Uložit hru</button>
        <button id="btn-load-game">Načíst hru</button>
        <button id="btn-help">Ovládání a nastavení</button>
        <button id="btn-mute"></button><button id="btn-music"></button>
        <button id="btn-exit-map">Odejít na mapu</button>
      </div>`);
    dialog.dataset.menu = 'pause';
    const button = (id: string) => dialog.querySelector<HTMLButtonElement>('#' + id)!;
    const soundLabels = () => {
      button('btn-mute').textContent = this.sound.isMuted() ? 'Zapnout zvuk' : 'Ztlumit zvuk';
      button('btn-music').textContent = this.sound.isMusicEnabled() ? 'Vypnout hudbu' : 'Zapnout hudbu';
    };
    soundLabels();
    button('btn-mute').onclick = () => { this.sound.toggleMute(); soundLabels(); };
    button('btn-music').onclick = () => { this.sound.toggleMusic(); soundLabels(); };
    button('resume').onclick = () => dialog.close();
    const next = (fn: () => void) => {
      dialog.addEventListener('close', fn, { once: true });
      dialog.close();
    };
    button('btn-save-game').onclick = () => next(() => this.openSaveLoadModal('save'));
    button('btn-load-game').onclick = () => next(() => this.openSaveLoadModal('load'));
    button('btn-help').onclick = () => next(() => this.openHelp());
    const isSkirmish = Boolean(this.state?.isSkirmish);
    button('btn-exit-map').textContent = isSkirmish ? 'Odejít ze Souboje' : 'Odejít na mapu';
    button('btn-exit-map').onclick = () => next(() => this.confirm(
      isSkirmish ? 'Odejít ze Souboje?' : 'Odejít na mapu?',
      'Neuložený postup v bitvě se ztratí.',
      'Odejít',
      () => (isSkirmish ? this.showSkirmishSetup() : this.showCampaignMap())
    ));
  }

  private openSaveLoadModal(mode: 'save' | 'load') {
    const inGame = Boolean(this.state);
    const effectiveMode: 'save' | 'load' = inGame ? mode : 'load';
    const title = effectiveMode === 'save' ? 'Uložit hru' : 'Načíst hru';
    const dialog = this.modal(
      title,
      `<p style="margin:0 0 10px;color:var(--text-dim);font-size:0.86rem;">${
        effectiveMode === 'save'
          ? 'Vyberte pozici pro uložení aktuální bitvy. Uložené pozice se uchovávají v prohlížeči.'
          : 'Vyberte uloženou pozici pro návrat do bitvy.'
      }</p>
      <div id="save-feedback" class="cheat-feedback" aria-live="polite"></div>
      <div id="save-slot-list" class="save-slot-list"></div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;gap:8px;">
        ${
          inGame
            ? `<button type="button" id="save-switch-mode" class="btn-secondary">${
                effectiveMode === 'save' ? 'Přepnout na Načíst hru' : 'Přepnout na Uložit hru'
              }</button>`
            : '<span></span>'
        }
        <button type="button" id="save-close" class="btn-secondary">Zavřít</button>
      </div>`
    );
    dialog.classList.add('options');

    const listEl = dialog.querySelector<HTMLElement>('#save-slot-list')!;
    const feedbackEl = dialog.querySelector<HTMLElement>('#save-feedback')!;

    const formatDate = (ts: number) => {
      try {
        return new Date(ts).toLocaleString('cs-CZ', {
          day: '2-digit',
          month: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        });
      } catch {
        return '';
      }
    };

    const renderSlots = () => {
      const slots = listSaveSlots();
      listEl.innerHTML = '';
      for (const slot of slots) {
        const row = document.createElement('div');
        row.className = `save-slot${slot.meta ? ' filled' : ' empty'}`;

        const info = document.createElement('div');
        info.className = 'save-slot-info';
        if (slot.meta) {
          const h = HOUSES[slot.meta.house];
          const diff = DIFFICULTIES[slot.meta.difficulty]?.name ?? slot.meta.difficulty;
          const mins = Math.floor(slot.meta.battleTime / 60);
          const secs = String(slot.meta.battleTime % 60).padStart(2, '0');
          info.innerHTML = `
            <div class="save-slot-title">
              <strong>${slot.defaultLabel}</strong>
              <span class="save-house-badge" style="color:${h?.colorLight ?? '#ffd86b'}">${h?.name ?? slot.meta.house}</span>
              <span class="save-date">${formatDate(slot.meta.savedAt)}</span>
            </div>
            <div class="save-slot-meta">
              Mise ${slot.meta.level} · ${slot.meta.regionName} · ${diff} · ${mins}:${secs} · ${slot.meta.credits} kr.${slot.meta.cheatsUsed ? ' · ★' : ''}
            </div>`;
        } else {
          info.innerHTML = `
            <div class="save-slot-title"><strong>${slot.defaultLabel}</strong></div>
            <div class="save-slot-meta">Prázdná pozice</div>`;
        }

        const actions = document.createElement('div');
        actions.className = 'save-slot-actions';

        if (effectiveMode === 'save' && this.state) {
          const saveBtn = document.createElement('button');
          saveBtn.type = 'button';
          saveBtn.className = 'btn-primary';
          saveBtn.textContent = slot.meta ? 'Přepsat' : 'Uložit';
          saveBtn.onclick = () => {
            const res = saveGameToSlot(slot.slotId as SaveSlotId, this.state!);
            if (res.ok) {
              this.sound.play('ready');
              pushAlert(this.state!, `Hra uložena (${slot.defaultLabel}).`, 'success');
              feedbackEl.textContent = `Uloženo do „${slot.defaultLabel}“.`;
              feedbackEl.className = 'cheat-feedback ok';
              renderSlots();
            } else {
              this.sound.play('alert');
              feedbackEl.textContent = res.error ?? 'Uložení selhalo.';
              feedbackEl.className = 'cheat-feedback err';
            }
          };
          actions.append(saveBtn);
        }

        if (slot.meta) {
          const loadBtn = document.createElement('button');
          loadBtn.type = 'button';
          loadBtn.className = effectiveMode === 'load' ? 'btn-primary' : 'btn-secondary';
          loadBtn.textContent = 'Načíst';
          loadBtn.onclick = () => {
            const loaded = loadGameFromSlot(slot.slotId as SaveSlotId);
            if (!loaded) {
              this.sound.play('alert');
              feedbackEl.textContent = 'Pozici se nepodařilo načíst.';
              feedbackEl.className = 'cheat-feedback err';
              return;
            }
            this.sound.play('ready');
            dialog.close();
            this.launchGameState(loaded, true);
          };
          actions.append(loadBtn);

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn-secondary';
          delBtn.title = 'Smazat uloženou pozici';
          delBtn.textContent = '✕';
          delBtn.onclick = () => {
            deleteSaveSlot(slot.slotId as SaveSlotId);
            this.sound.play('select');
            feedbackEl.textContent = `Pozice „${slot.defaultLabel}“ smazána.`;
            feedbackEl.className = 'cheat-feedback';
            renderSlots();
          };
          actions.append(delBtn);
        }

        row.append(info, actions);
        listEl.append(row);
      }
    };

    dialog.querySelector('#save-switch-mode')?.addEventListener('click', () => {
      const nextMode = effectiveMode === 'save' ? 'load' : 'save';
      dialog.addEventListener('close', () => this.openSaveLoadModal(nextMode), { once: true });
      dialog.close();
    });
    dialog.querySelector('#save-close')!.addEventListener('click', () => dialog.close());
    renderSlots();
  }

  private openCommandPrompt() {
    const state = this.state;
    if (!state || this.dialog) return;
    const dialog = this.modal(
      '',
      `<form id="cmd-form" class="cmd-prompt-form">
        <span class="cmd-prefix">&gt;</span>
        <input id="cmd-input" type="text" autocomplete="off" spellcheck="false" placeholder="Zadejte příkaz..." />
      </form>`
    );
    dialog.classList.add('cmd-prompt-dialog');
    dialog.querySelector('h2')?.remove();

    const input = dialog.querySelector<HTMLInputElement>('#cmd-input')!;
    dialog.querySelector<HTMLFormElement>('#cmd-form')!.onsubmit = (ev) => {
      ev.preventDefault();
      const typed = input.value.trim().toLowerCase();
      if (typed === 'cheater') {
        this.sound.play('ready');
        dialog.addEventListener('close', () => this.openCheats(), { once: true });
        dialog.close();
        return;
      }
      dialog.close();
    };
    input.focus();
  }

  private openCheats() {
    const state = this.state;
    if (!state) return;
    const simCb: SimCallbacks = { onSound: (s) => this.sound.play(s) };
    const dialog = this.modal(
      'Cheat konzole',
      `<p style="margin:0 0 10px;color:var(--text-dim);font-size:0.86rem;">Napište kód a stiskněte Enter, nebo klikněte přímo na vybraný cheat.</p>
      <form id="cheat-form" class="cheat-form">
        <input id="cheat-input" type="text" autocomplete="off" spellcheck="false" placeholder="Např. spice must flow, prescience, god mode..." />
        <button type="submit" class="btn-primary">Použít</button>
      </form>
      <div id="cheat-feedback" class="cheat-feedback" aria-live="polite"></div>
      <div id="cheat-grid" class="cheat-grid"></div>
      <div style="display:flex;justify-content:flex-end;margin-top:12px;">
        <button type="button" id="cheat-close" class="btn-secondary">Zavřít (Esc)</button>
      </div>`
    );
    dialog.classList.add('options');

    const input = dialog.querySelector<HTMLInputElement>('#cheat-input')!;
    const feedback = dialog.querySelector<HTMLElement>('#cheat-feedback')!;
    const grid = dialog.querySelector<HTMLElement>('#cheat-grid')!;

    const renderButtons = () => {
      grid.innerHTML = '';
      for (const c of CHEAT_DEFS) {
        const active = c.isActive?.(state) ?? false;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `cheat-chip${active ? ' active' : ''}`;
        btn.innerHTML = `<strong>${c.label}${c.isToggle ? (active ? ' · ZAP' : ' · VYP') : ''}</strong><code>${c.code}</code><span>${c.description}</span>`;
        btn.onclick = () => runCode(c.code);
        grid.append(btn);
      }
    };

    const runCode = (code: string) => {
      const res = executeCheat(state, code, simCb);
      feedback.textContent = res.message;
      feedback.className = `cheat-feedback ${res.ok ? 'ok' : 'err'}`;
      renderButtons();
      if (state.status !== 'playing') {
        dialog.close();
      }
    };

    dialog.querySelector<HTMLFormElement>('#cheat-form')!.onsubmit = (ev) => {
      ev.preventDefault();
      runCode(input.value);
      input.value = '';
      input.focus();
    };
    dialog.querySelector('#cheat-close')!.addEventListener('click', () => dialog.close());
    renderButtons();
    input.focus();
  }

  private openHelp() {
    const dialog = this.modal('Ovládání a nastavení', '');
    dialog.classList.add('options');
    showOptions(dialog, this.settings, () => {
      this.hud!.applySettings();
      this.renderer3D!.configure(this.settings.low, this.settings.reduced);
      this.resizeCanvases(this.hud!.mainCanvas, this.hud!.overlayCanvas);
    });
    dialog.querySelector('select')?.focus();
  }

  private assignGroup(n: number) {
    const units = this.state!.units.filter(u => u.team === 'player');
    if (!units.some(u => u.selected)) return;
    for (const u of units) {
      if (u.selected) u.controlGroup = n;
      else if (u.controlGroup === n) u.controlGroup = null;
    }
    this.sound.play('select');
  }

  private openGroupPicker() {
    const dialog = this.modal('Uložit skupinu', '<p>Vybrané jednotky nahradí obsah zvolené skupiny.</p><div class="group-picker"></div><button>Zrušit</button>');
    dialog.querySelector('button')!.onclick = () => dialog.close();
    for (let n = 1; n <= 9; n++) {
      const btn = document.createElement('button');
      const count = this.state!.units.filter(u => u.team === 'player' && u.controlGroup === n).length;
      btn.textContent = n + (count ? ' · ' + count + '×' : '');
      btn.onclick = () => { this.assignGroup(n); dialog.close(); };
      dialog.querySelector('.group-picker')!.append(btn);
    }
  }

  private runAction(id: Action, sim: SimCallbacks) {
    const state = this.state;
    if (!state || this.dialog || state.status !== 'playing') return;
    switch (id) {
      case 'build': {
        const builders = buildersForOrder(state);
        cancelTarget(state);
        if (!builders.length) {
          this.hud?.setTab('units');
          pushAlert(state, 'Vyrobte stavitele ve stavebním dvoře.', 'warning');
          return;
        }
        state.selectedSiteId = null;
        for (const b of state.buildings) b.selected = false;
        for (const u of state.units) u.selected = builders.includes(u);
        this.hud?.setTab('buildings');
        this.sound.play('select');
        return;
      }
      case 'reset':
        state.camera.targetYaw = 0;
        state.camera.targetPitch = 0.92;
        state.camera.targetZoom = 1;
        this.zoomAnchor = null;
        return;
      case 'home': {
        const yard = state.buildings.find(b => b.team === 'player' && b.type === 'conyard');
        state.camera.x = yard ? yard.tileX + 1 : state.playerBaseX;
        state.camera.y = yard ? yard.tileY + 1 : state.playerBaseY;
        return;
      }
      case 'pause': state.paused = !state.paused; return;
      case 'army': this.selectAllCombatUnits(); return;
      case 'harvesters': this.cycleHarvester(); return;
      case 'left': case 'right': return;
    }
    const units = state.units.filter(u => u.selected && u.team === 'player' && u.hp > 0);
    if (!unitActions(units).includes(id)) return;
    cancelTarget(state);
    if (id === 'attack') state.attackMoveMode = true;
    else if (id === 'deploy') deployMcv(state, units[0], sim);
    else for (const u of units) {
      if (id === 'guard' && !UNITS[u.type].weapon) continue;
      u.order = id === 'guard' ? 'guard' : 'idle';
      u.path = [];
      u.waypoints = [];
      u.targetEntityId = null;
    }
  }

  private selectAllCombatUnits(): void {
    const state = this.state;
    if (!state) return;
    const combat = state.units.filter(
      (u) => u.team === 'player' && !!UNITS[u.type].weapon
    );
    if (combat.length === 0) return;
    cancelTarget(state);
    state.selectedSiteId = null;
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
    cancelTarget(state);
    state.selectedSiteId = null;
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
    cancelTarget(state);
    state.selectedSiteId = null;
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
    if (state.status === 'victory' && !state.isSkirmish) {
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

    this.clearInput();
    this.root.inert = true;
    const modal = renderEndMissionModal(
      state,
      () => {
        modal.remove();
        if (state.isSkirmish) this.showSkirmishSetup();
        else this.showCampaignMap();
      },
      () => {
        modal.remove();
        if (state.isSkirmish) this.startSkirmish(this.skirmishConfig);
        else this.startMission(state.playerHouse, state.mission.level);
      }
    );
    document.body.appendChild(modal);
    modal.querySelector('button')?.focus();
  }

  private resizeCanvases(mainCanvas: HTMLCanvasElement, overlayCanvas: HTMLCanvasElement): void {
    const parent = mainCanvas.parentElement;
    if (!parent) return;
    const w = parent.clientWidth;
    const h = parent.clientHeight;
    if (w === overlayCanvas.width && h === overlayCanvas.height && mainCanvas.clientWidth === w) return;
    overlayCanvas.width = w;
    overlayCanvas.height = h;
    this.renderer3D?.resize(w, h);
  }

  private updateCamera(state: GameState, canvas: HTMLCanvasElement, dt: number): void {
    // Camera rotation uses the current bindings.
    if (this.keys.has(this.settings.keys.left)) state.camera.targetYaw -= 1.6 * dt;
    if (this.keys.has(this.settings.keys.right)) state.camera.targetYaw += 1.6 * dt;

    // Smooth interpolation for Zoom, Yaw, and Pitch
    const anchor = this.zoomAnchor;
    const before = anchor && this.renderer3D?.screenToWorld(state, canvas, anchor.x, anchor.y);
    state.camera.zoom += (state.camera.targetZoom - state.camera.zoom) * Math.min(1, dt * 12);
    if (anchor && before && this.renderer3D) {
      const after = this.renderer3D.screenToWorld(state, canvas, anchor.x, anchor.y);
      state.camera.x += before.x - after.x;
      state.camera.y += before.y - after.y;
      if (Math.abs(state.camera.targetZoom - state.camera.zoom) < 0.001) this.zoomAnchor = null;
    }
    state.camera.yaw += (state.camera.targetYaw - state.camera.yaw) * Math.min(1, dt * 12);
    state.camera.pitch += (state.camera.targetPitch - state.camera.pitch) * Math.min(1, dt * 12);

    // Smooth Inertial WASD / Arrow / Edge-Scroll aligned to 3D Camera Yaw!
    let rightInput = 0;
    let forwardInput = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) forwardInput += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) forwardInput -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) rightInput -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) rightInput += 1;

    // A brief dwell lets the pointer cross the battlefield edge to reach the HUD.
    const edge = this.settings.edge && this.hoverScreen && !this.dragBox.active &&
      !this.formationDrag.down && this.panButton === null && !this.isOrbiting &&
      !this.minimapDragging && !rightInput && !forwardInput
      ? edgeDirection(this.hoverScreen.x, this.hoverScreen.y, canvas.clientWidth, canvas.clientHeight)
      : null;
    const now = performance.now();
    if (this.edgeCursor !== (edge?.cursor ?? '')) {
      this.edgeCursor = edge?.cursor ?? '';
      this.edgeSince = now;
      state.camera.vx = state.camera.vy = 0;
    }
    if (edge && now - this.edgeSince >= 110) {
      rightInput = edge.dx;
      forwardInput = -edge.dy;
    }

    const yaw = state.camera.yaw;
    // Camera forward on XZ plane is (-sin(yaw), -cos(yaw)), right is (cos(yaw), -sin(yaw))
    const ix = rightInput * Math.cos(yaw) - forwardInput * Math.sin(yaw);
    const iy = -rightInput * Math.sin(yaw) - forwardInput * Math.cos(yaw);

    const maxSpeed = 22 * this.settings.speed / Math.max(0.55, state.camera.zoom);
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
    if (this.panButton !== null || this.isOrbiting) {
      canvas.style.cursor = 'grabbing';
      return;
    }
    if (this.edgeCursor) {
      canvas.style.cursor = this.edgeCursor;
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
    const selected = state.units.filter(u => u.selected && u.team === 'player');
    if (selected.length) {
      const target = commandTarget(state, world.x, world.y);
      if (target.enemyId !== null && selected.some(u => UNITS[u.type].weapon)) {
        canvas.style.cursor = 'crosshair';
        return;
      }
      if (target.friendly?.type === 'repair_pad' && selected.some(u => !UNITS[u.type].isInfantry)) {
        canvas.style.cursor = 'copy';
        return;
      }
      if ((target.spice || target.friendly?.type === 'refinery') && selected.some(u => u.type === 'harvester')) {
        canvas.style.cursor = 'cell';
        return;
      }
    }
    const overFriendly = siteAt(state, world.x, world.y) ||
      state.units.some((u) => u.team === 'player' && Math.hypot(u.x - world.x, u.y - world.y) < 0.78) ||
      state.buildings.some(
        (b) =>
          b.team === 'player' &&
          world.x >= b.tileX &&
          world.x <= b.tileX + b.width &&
          world.y >= b.tileY &&
          world.y <= b.tileY + b.height
      );
    canvas.style.cursor = overFriendly ? 'pointer' : selected.length ? 'move' : 'default';
  }

  private updateFormation(state: GameState, pos: {x:number;y:number}, world: {x:number;y:number}) {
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

  }

  private bindGameInputs(
    canvas: HTMLCanvasElement,
    overlayCanvas: HTMLCanvasElement,
    minimap: HTMLCanvasElement,
    simCb: SimCallbacks
  ): void {
    const onResize = () => this.resizeCanvases(canvas, overlayCanvas);
    window.addEventListener('resize', onResize);
    const observer = new ResizeObserver(onResize);
    observer.observe(canvas.parentElement!);
    this.cleanupListeners.push(() => {
      observer.disconnect();
      window.removeEventListener('resize', onResize);
    });

    const getCanvasPos = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const issueOrder = (state: GameState, x: number, y: number, shift: boolean) => {
      const units = state.units.filter(u => u.team === 'player' && u.selected && u.hp > 0);
      if (units.length) {
        issueMoveOrAttackCommand(state, units, x, y, state.attackMoveMode, simCb, shift);
      } else {
        const factory = state.buildings.find(b => b.selected && b.team === 'player' && BUILDINGS[b.type].canRally);
        if (factory) {
          factory.rallyX = Math.max(1, Math.min(state.mapWidth - 1, x));
          factory.rallyY = Math.max(1, Math.min(state.mapHeight - 1, y));
          state.markers.push({ x: factory.rallyX, y: factory.rallyY, kind: 'rally', age: 0, maxAge: 0.7 });
          this.sound.play('command');
        }
      }
      state.attackMoveMode = false;
    };

    const stopEdgeScroll = () => {
      if (!this.edgeCursor) return;
      this.edgeCursor = '';
      if (this.state) this.state.camera.vx = this.state.camera.vy = 0;
    };

    const leaveCanvas = () => {
      this.hoverScreen = this.hoverWorld = null;
      stopEdgeScroll();
    };

    const onMouseDown = (e: MouseEvent) => {
      const state = this.state;
      const r3d = this.renderer3D;
      if (!state || !r3d || this.dialog || state.status !== 'playing') return;
      if (this.panButton !== null || this.isOrbiting || this.dragBox.active || this.formationDrag.down) return;
      stopEdgeScroll();
      canvas.focus({preventScroll:true});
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

      if (e.button === 2 && cancelTarget(state)) return;
      const rightPan = e.button === 2 && !state.units.some(u => u.selected) &&
        !state.buildings.some(b => b.selected);
      if (rightPan || e.button === 1 || (e.button === 0 && this.keys.has('Space'))) {
        e.preventDefault();
        this.panButton = e.button;
        this.panLastX = pos.x;
        this.panLastY = pos.y;
        this.zoomAnchor = null;
        state.camera.vx = state.camera.vy = 0;
        canvas.style.cursor = 'grabbing';
        return;
      }

      if (e.button === 2) {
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
          if (queueBuilding(state, bType, tx, ty, simCb)) {
            const keepPlacing =
              e.shiftKey ||
              (def.isSlab &&
                state.playerEcon.credits >= def.cost &&
                state.playerEcon.buildingQueue.length < SITE_LIMIT);
            if (!keepPlacing) state.placingBuilding = null;
          }
          return;
        }

        if (state.superweaponTargetMode) {
          triggerSuperweapon(state, world.x, world.y, simCb);
          return;
        }

        if (state.attackMoveMode) {
          issueOrder(state, world.x, world.y, e.shiftKey);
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
      if (!state || !r3d || this.dialog || state.status !== 'playing') return;
      const pos = getCanvasPos(e);
      const inside = pos.x >= 0 && pos.y >= 0 && pos.x <= canvas.clientWidth && pos.y <= canvas.clientHeight;
      this.hoverScreen = inside && e.target === canvas ? pos : null;
      if (!this.hoverScreen) this.hoverWorld = null;

      if (this.isOrbiting) {
        const dx = e.clientX - this.panLastX;
        const dy = e.clientY - this.panLastY;
        this.panLastX = e.clientX;
        this.panLastY = e.clientY;
        state.camera.targetYaw -= dx * 0.0075;
        state.camera.targetPitch = Math.max(0.45, Math.min(1.36, state.camera.targetPitch + dy * 0.006));
        return;
      }

      if (this.panButton !== null) {
        const from = r3d.panPoint(state, canvas, this.panLastX, this.panLastY);
        const to = r3d.panPoint(state, canvas, pos.x, pos.y);
        this.panLastX = pos.x;
        this.panLastY = pos.y;
        if (from && to) {
          state.camera.x += from.x - to.x;
          state.camera.y += from.z - to.z;
        }
        return;
      }

      if (this.dragBox.active) {
        this.dragBox.endX = pos.x;
        this.dragBox.endY = pos.y;
      }

    };

    const onMouseUp = (e: MouseEvent) => {
      const state = this.state;
      const r3d = this.renderer3D;
      if (!state || !r3d || this.dialog || state.status !== 'playing') return;

      if (this.isOrbiting) {
        this.isOrbiting = false;
        canvas.style.cursor = 'default';
        return;
      }

      if (this.panButton !== null) {
        if (e.button !== this.panButton) return;
        this.panButton = null;
        canvas.style.cursor = 'default';
        return;
      }

      if (e.button === 2 && this.formationDrag.down) {
        const pos = getCanvasPos(e);
        const world = r3d.screenToWorld(state, canvas, pos.x, pos.y);
        const selUnits = state.units.filter((u) => u.selected && u.team === 'player');

        this.updateFormation(state, pos, world);
        this.formationDrag.down = false;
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

        issueOrder(state, world.x, world.y, this.formationDrag.shift);
        return;
      }

      if (e.button === 0 && this.dragBox.active) {
        const dx = Math.abs(this.dragBox.endX - this.dragBox.startX);
        const dy = Math.abs(this.dragBox.endY - this.dragBox.startY);
        const shift = e.shiftKey;

        state.selectedSiteId = null;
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
          if (toSelect.some(u => u.type === 'builder')) this.hud?.setTab('buildings');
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
      if (!state || this.dialog || state.status !== 'playing') return;
      const pos = getCanvasPos(e);
      if (this.settings.touchpad && !e.ctrlKey && this.renderer3D) {
        stopEdgeScroll();
        this.zoomAnchor = null;
        const scale = (e.deltaMode === 1 ? 16 : 1) * this.settings.speed;
        const from = this.renderer3D.panPoint(state, canvas, pos.x, pos.y);
        const to = this.renderer3D.panPoint(state, canvas, pos.x + e.deltaX * scale, pos.y + e.deltaY * scale);
        if (from && to) {
          state.camera.x += to.x - from.x;
          state.camera.y += to.z - from.z;
        }
        return;
      }
      if (!e.deltaY) return;
      this.zoomAnchor = pos;
      const factor = e.ctrlKey ? Math.exp(-e.deltaY * .01) : e.deltaY < 0 ? 1.15 : 0.87;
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
      const state = this.state;
      if (!state || !state.playerEcon.hasRadar || state.status !== 'playing' || this.dialog) return;
      if (e.button === 0 && !state.attackMoveMode) {
        this.minimapDragging = true;
        panMinimap(e);
        return;
      }
      if (e.button !== 0 && e.button !== 2) return;
      e.preventDefault();
      if (e.button === 2 && cancelTarget(state)) return;
      const rect = minimap.getBoundingClientRect();
      const wx = ((e.clientX - rect.left) / rect.width) * state.mapWidth;
      const wy = ((e.clientY - rect.top) / rect.height) * state.mapHeight;
      issueOrder(state, wx, wy, e.shiftKey);
    };

    const onMinimapMove = (e: MouseEvent) => {
      if (this.minimapDragging) panMinimap(e);
    };

    const onWindowUp = (e: MouseEvent) => {
      if (e.button === 0) this.minimapDragging = false;
    };

    const onBlur = () => this.clearInput();
    const onKeyDown = (e: KeyboardEvent) => {
      const state = this.state;
      if (!state || state.status !== 'playing') return;

      // Secret "cheater" phrase opens the hidden Cheat Console (works in battle and in the Pause Menu)
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      const typingInInput = targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT';
      const inPauseMenu = this.dialog?.dataset.menu === 'pause';
      if (!typingInInput && !e.ctrlKey && !e.metaKey && !e.altKey && (!this.dialog || inPauseMenu)) {
        const now = performance.now();
        if (now - this.cheatBufferTime > 3000) {
          this.cheatBuffer = '';
          this.cheatCamSnapshot = null;
        }
        this.cheatBufferTime = now;
        // Snapshot camera before 'c' so typing "cheater" on the battlefield restores camera angle/pos cleanly
        if (!inPauseMenu && e.key.toLowerCase() === 'c' && !this.cheatBuffer.endsWith('c')) {
          this.cheatCamSnapshot = {
            x: state.camera.x,
            y: state.camera.y,
            yaw: state.camera.yaw,
            targetYaw: state.camera.targetYaw,
            pitch: state.camera.pitch,
            targetPitch: state.camera.targetPitch,
          };
        }
        const secret = feedCheatSecret(this.cheatBuffer, e.key);
        this.cheatBuffer = secret.buffer;
        if (secret.unlocked) {
          e.preventDefault();
          if (this.cheatCamSnapshot) {
            Object.assign(state.camera, this.cheatCamSnapshot);
            this.cheatCamSnapshot = null;
          }
          this.sound.play('ready');
          if (inPauseMenu && this.dialog) {
            this.dialog.addEventListener('close', () => this.openCheats(), { once: true });
            this.dialog.close();
          } else {
            this.openCheats();
          }
          return;
        }
        // Once the player has typed "ch..." of "cheater", suppress conflicting in-game hotkeys (H/E/A/R)
        const matchingPrefix = 'cheater'.startsWith(this.cheatBuffer) && this.cheatBuffer.length >= 2;
        if (!inPauseMenu && matchingPrefix) {
          e.preventDefault();
          return;
        }
      }

      if (this.dialog) return;
      const field = e.target === canvas || e.target === document.body;
      const group = /^Digit[1-9]$/.test(e.code);
      if ((e.ctrlKey || e.metaKey) && !group) return;
      if (e.code === 'Space' && !field && !this.hoverScreen) return;
      if (e.code === 'Space' && this.hoverScreen) canvas.focus({preventScroll:true});
      if (e.code === 'Tab' && !field) return;
      if (e.code === 'Tab' && e.shiftKey) return;
      this.keys.add(e.code);
      if (e.code === 'Space' || e.code === 'Tab' || group || e.code === 'F1') e.preventDefault();
      if (e.repeat) return;
      if (e.code === 'Tab') return this.hud?.toggleBuildTab();
      if (e.code === 'F1') return this.openHelp();
      if (e.code === 'Enter' && field) {
        e.preventDefault();
        return this.openCommandPrompt();
      }
      if (e.code === 'Escape') {
        e.preventDefault();
        if (cancelTarget(state)) return;
        if (this.dragBox.active || this.formationDrag.down) return this.clearInput();
        if (state.selectedSiteId !== null) { state.selectedSiteId = null; return; }
        if (!state.units.some(u => u.selected) && !state.buildings.some(b => b.selected)) return this.openMenu();
        for (const u of state.units) u.selected = false;
        for (const b of state.buildings) b.selected = false;
        return;
      }
      if (group) {
        const n = Number(e.code.slice(-1));
        if (e.ctrlKey || e.metaKey) this.assignGroup(n);
        else this.selectControlGroup(n);
        return;
      }
      const id = actionIds.find(id => this.settings.keys[id] === e.code);
      if (id) {
        e.preventDefault();
        this.runAction(id, simCb);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };

    canvas.addEventListener('mouseleave', leaveCanvas);
    canvas.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    canvas.addEventListener('contextmenu', onContextMenu);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    minimap.addEventListener('mousedown', onMinimapDown);
    minimap.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('mousemove', onMinimapMove);
    window.addEventListener('mouseup', onWindowUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    this.cleanupListeners.push(() => {
      canvas.removeEventListener('mouseleave', leaveCanvas);
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      canvas.removeEventListener('contextmenu', onContextMenu);
      canvas.removeEventListener('wheel', onWheel);
      minimap.removeEventListener('mousedown', onMinimapDown);
      minimap.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('mousemove', onMinimapMove);
      window.removeEventListener('mouseup', onWindowUp);
      window.removeEventListener('blur', onBlur);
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

    const site = siteAt(state, wx, wy);
    if (site && bestD > .42) {
      for (const u of state.units) u.selected = false;
      for (const b of state.buildings) b.selected = false;
      state.selectedSiteId = site.id;
      this.hud?.setTab('buildings');
      this.sound.play('select');
      return;
    }
    if (clickedUnit) {
      if (clickedUnit.type === 'builder') this.hud?.setTab('buildings');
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
      this.hud?.selectProduction(clickedB.type);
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
