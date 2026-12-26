import { BUILDING_ORDER, BUILDINGS, HOUSES, UNIT_ORDER, UNITS, WEAPONS } from '../data/definitions';
import {
  canBuildBuilding,
  canBuildUnit,
  cancelBuildingQueue,
  cancelUnitQueue,
  deployMcv,
  queueBuilding,
  queueUnit,
  selfDestructDevastator,
  sellBuilding,
  SimCallbacks,
} from '../engine/simulation';
import { SpriteBank } from '../render/sprites';
import { Building, BuildingType, GameState, Unit, UnitType } from '../types';

export class GameHud {
  private root: HTMLElement;
  private sprites: SpriteBank;
  private activeTab: 'buildings' | 'units' = 'buildings';
  private lastBuildSignature = '';
  private hoverTooltipHtml = '';

  public mainCanvas!: HTMLCanvasElement;
  public overlayCanvas!: HTMLCanvasElement;
  public minimapCanvas!: HTMLCanvasElement;
  private creditsEl!: HTMLElement;
  private spiceBarEl!: HTMLElement;
  private powerEl!: HTMLElement;
  private objectiveEl!: HTMLElement;
  private alertEl!: HTMLElement;
  private modeBannerEl!: HTMLElement;
  private quickBarEl!: HTMLElement;
  private buildGridEl!: HTMLElement;
  private inspectorEl!: HTMLElement;
  private superBtnEl!: HTMLButtonElement;
  private tabBuildingsBtn!: HTMLButtonElement;
  private tabUnitsBtn!: HTMLButtonElement;
  private pauseBtn!: HTMLButtonElement;
  private speedBtn!: HTMLButtonElement;
  private muteBtn!: HTMLButtonElement;
  private musicBtn!: HTMLButtonElement;
  private edgeBtn!: HTMLButtonElement;

  private callbacks: {
    onExitToMap: () => void;
    onTogglePause: () => void;
    onCycleSpeed: () => void;
    onToggleMute: () => void;
    onToggleMusic: () => void;
    onToggleEdgeScroll: () => void;
    onResetCamera3D: () => void;
    onOpenHelp: () => void;
    onJumpCamera: (x: number, y: number) => void;
    onSelectAllArmy: () => void;
    onCycleHarvester: () => void;
    onSelectControlGroup: (num: number) => void;
    simCallbacks: SimCallbacks;
  };

  constructor(
    root: HTMLElement,
    sprites: SpriteBank,
    state: GameState,
    callbacks: GameHud['callbacks']
  ) {
    this.root = root;
    this.sprites = sprites;
    this.callbacks = callbacks;
    this.mount(state);
  }

  public toggleBuildTab(): void {
    this.activeTab = this.activeTab === 'buildings' ? 'units' : 'buildings';
    this.tabBuildingsBtn.classList.toggle('active', this.activeTab === 'buildings');
    this.tabUnitsBtn.classList.toggle('active', this.activeTab === 'units');
    this.lastBuildSignature = '';
  }

  private mount(state: GameState): void {
    const hDef = HOUSES[state.playerHouse];
    this.root.innerHTML = `
      <div class="game-shell" style="--house-color:${hDef.color}">
        <header class="game-topbar">
          <div class="topbar-group">
            <strong style="color:${hDef.colorLight};letter-spacing:0.08em;">${hDef.name}</strong>
            <span style="color:var(--text-dim);">Mise ${state.mission.level}: ${state.mission.title}</span>
            <div class="objective-pill" id="hud-objective"></div>
          </div>
          <div class="topbar-group">
            <button class="topbar-btn" id="btn-pause">⏸ Pauza</button>
            <button class="topbar-btn" id="btn-speed">1.0×</button>
            <button class="topbar-btn" id="btn-cam-reset" title="Resetovat 3D kameru (R) • Otáčení: Alt+tažení nebo Z/C">🎥 3D (R)</button>
            <button class="topbar-btn" id="btn-edge" title="Posun kamery u okrajů obrazovky">↔ Okraje</button>
            <button class="topbar-btn" id="btn-mute">🔊 Zvuk</button>
            <button class="topbar-btn" id="btn-music">🎵 Hudba</button>
            <button class="topbar-btn" id="btn-help">? Ovládání</button>
            <button class="topbar-btn" id="btn-exit-map">Mapa</button>
          </div>
        </header>

        <div class="viewport-wrap">
          <canvas id="game-canvas"></canvas>
          <canvas id="hud-overlay-canvas"></canvas>
          <div class="alert-ticker" id="hud-alerts"></div>
          <div class="quick-army-bar" id="hud-quick-bar"></div>
          <div class="mode-banner" id="hud-mode-banner" style="display:none;"></div>
        </div>

        <aside class="sidebar">
          <div class="econ-bar">
            <div class="econ-box">
              <div class="econ-label">Kredity / Sklad</div>
              <div class="econ-val" id="hud-credits">0</div>
              <div class="mini-bar-track"><div class="mini-bar-fill" id="hud-spice-bar"></div></div>
            </div>
            <div class="econ-box">
              <div class="econ-label">Energie</div>
              <div class="econ-val" id="hud-power">0 / 0</div>
              <div class="mini-bar-track"><div class="mini-bar-fill" id="hud-power-bar" style="background:#4ee465;"></div></div>
            </div>
          </div>

          <div class="minimap-frame">
            <canvas id="minimap-canvas" width="268" height="170"></canvas>
          </div>

          <button class="superweapon-btn" id="btn-superweapon" style="display:none;"></button>

          <div class="build-tabs">
            <button class="tab-btn active" id="tab-buildings">Budovy</button>
            <button class="tab-btn" id="tab-units">Jednotky (Tab)</button>
          </div>

          <div class="build-grid" id="hud-build-grid"></div>

          <div class="inspector" id="hud-inspector"></div>
        </aside>
      </div>
    `;

    this.mainCanvas = this.root.querySelector('#game-canvas')!;
    this.overlayCanvas = this.root.querySelector('#hud-overlay-canvas')!;
    this.minimapCanvas = this.root.querySelector('#minimap-canvas')!;
    this.creditsEl = this.root.querySelector('#hud-credits')!;
    this.spiceBarEl = this.root.querySelector('#hud-spice-bar')!;
    this.powerEl = this.root.querySelector('#hud-power')!;
    this.objectiveEl = this.root.querySelector('#hud-objective')!;
    this.alertEl = this.root.querySelector('#hud-alerts')!;
    this.modeBannerEl = this.root.querySelector('#hud-mode-banner')!;
    this.quickBarEl = this.root.querySelector('#hud-quick-bar')!;
    this.buildGridEl = this.root.querySelector('#hud-build-grid')!;
    this.inspectorEl = this.root.querySelector('#hud-inspector')!;
    this.superBtnEl = this.root.querySelector('#btn-superweapon')!;
    this.tabBuildingsBtn = this.root.querySelector('#tab-buildings')!;
    this.tabUnitsBtn = this.root.querySelector('#tab-units')!;
    this.pauseBtn = this.root.querySelector('#btn-pause')!;
    this.speedBtn = this.root.querySelector('#btn-speed')!;
    this.muteBtn = this.root.querySelector('#btn-mute')!;
    this.musicBtn = this.root.querySelector('#btn-music')!;
    this.edgeBtn = this.root.querySelector('#btn-edge')!;

    this.tabBuildingsBtn.addEventListener('click', () => {
      this.activeTab = 'buildings';
      this.tabBuildingsBtn.classList.add('active');
      this.tabUnitsBtn.classList.remove('active');
      this.lastBuildSignature = '';
    });

    this.tabUnitsBtn.addEventListener('click', () => {
      this.activeTab = 'units';
      this.tabUnitsBtn.classList.add('active');
      this.tabBuildingsBtn.classList.remove('active');
      this.lastBuildSignature = '';
    });

    this.pauseBtn.addEventListener('click', this.callbacks.onTogglePause);
    this.speedBtn.addEventListener('click', this.callbacks.onCycleSpeed);
    this.root.querySelector('#btn-cam-reset')?.addEventListener('click', this.callbacks.onResetCamera3D);
    this.edgeBtn.addEventListener('click', this.callbacks.onToggleEdgeScroll);
    this.muteBtn.addEventListener('click', this.callbacks.onToggleMute);
    this.musicBtn.addEventListener('click', this.callbacks.onToggleMusic);
    this.root.querySelector('#btn-help')?.addEventListener('click', this.callbacks.onOpenHelp);
    this.root.querySelector('#btn-exit-map')?.addEventListener('click', this.callbacks.onExitToMap);

    this.superBtnEl.addEventListener('click', () => {
      state.placingBuilding = null;
      state.attackMoveMode = false;
      state.superweaponTargetMode = !state.superweaponTargetMode;
    });
  }

  public update(state: GameState, muted: boolean, musicOn: boolean, edgeScrollOn: boolean): void {
    const econ = state.playerEcon;

    this.creditsEl.textContent = `${Math.round(econ.displayCredits)} / ${econ.spiceCapacity}`;
    const spicePct = Math.min(100, (econ.credits / Math.max(1, econ.spiceCapacity)) * 100);
    this.spiceBarEl.style.width = `${spicePct}%`;

    const lowPower = econ.powerProduced < econ.powerConsumed;
    this.powerEl.textContent = `${econ.powerProduced} / ${econ.powerConsumed}`;
    this.powerEl.classList.toggle('low-power', lowPower);
    const powerBar = this.root.querySelector('#hud-power-bar') as HTMLElement | null;
    if (powerBar) {
      const pPct = Math.min(100, (econ.powerProduced / Math.max(1, econ.powerConsumed || 100)) * 100);
      powerBar.style.width = `${pPct}%`;
      powerBar.style.background = lowPower ? '#ff4d4d' : '#4ee465';
    }

    this.pauseBtn.textContent = state.paused ? '▶ Pokračovat' : '⏸ Pauza';
    this.pauseBtn.classList.toggle('active', state.paused);
    this.speedBtn.textContent = `${state.gameSpeed.toFixed(1)}×`;
    this.edgeBtn.classList.toggle('active', edgeScrollOn);
    this.muteBtn.textContent = muted ? '🔇 Ztlumeno' : '🔊 Zvuk';
    this.musicBtn.textContent = musicOn ? '🎵 Hudba ZAP' : '🎵 Hudba';
    this.musicBtn.classList.toggle('active', musicOn);

    if (state.mission.objectiveType === 'harvest') {
      const tgt = state.mission.harvestTarget ?? 1200;
      this.objectiveEl.textContent = `Cíl: Natěžit koření ${Math.min(tgt, Math.round(state.stats.spiceHarvested))} / ${tgt}`;
    } else {
      const eB = state.buildings.filter((b) => b.team === 'enemy').length;
      const eU = state.units.filter((u) => u.originalTeam === 'enemy').length;
      this.objectiveEl.textContent = `Cíl: Zničit nepřítele (Budovy: ${eB}, Jednotky: ${eU})`;
    }

    if (state.placingBuilding) {
      this.modeBannerEl.style.display = 'block';
      this.modeBannerEl.textContent = `UMÍSTĚNÍ BUDOVY: ${BUILDINGS[state.placingBuilding].name} — Levé tl. položí, Pravé tl. zruší`;
    } else if (state.superweaponTargetMode) {
      this.modeBannerEl.style.display = 'block';
      this.modeBannerEl.textContent = `SUPERZBRAŇ: ${HOUSES[state.playerHouse].superweaponName} — Klikněte na cílovou oblast`;
    } else if (state.attackMoveMode) {
      this.modeBannerEl.style.display = 'block';
      this.modeBannerEl.textContent = `ÚTOK V POHYBU (Q) — Klikněte na cílovou pozici (Shift = řetězit body)`;
    } else {
      this.modeBannerEl.style.display = 'none';
    }

    const palace = state.buildings.find((b) => b.team === 'player' && b.type === 'palace');
    if (palace) {
      this.superBtnEl.style.display = 'block';
      const ready = palace.superweaponCooldown <= 0;
      this.superBtnEl.disabled = !ready;
      this.superBtnEl.classList.toggle('ready', ready);
      this.superBtnEl.textContent = ready
        ? `⚡ ${HOUSES[state.playerHouse].superweaponName} PŘIPRAVENA!`
        : `${HOUSES[state.playerHouse].superweaponName} (${Math.ceil(palace.superweaponCooldown)}s)`;
    } else {
      this.superBtnEl.style.display = 'none';
    }

    this.renderAlerts(state);
    this.renderQuickArmyBar(state);
    this.renderBuildGrid(state);
    this.renderInspector(state);
  }

  private renderQuickArmyBar(state: GameState): void {
    const combatCount = state.units.filter(
      (u) => u.team === 'player' && u.type !== 'harvester' && u.type !== 'mcv'
    ).length;
    const harvs = state.units.filter((u) => u.team === 'player' && u.type === 'harvester');
    const idleHarv = harvs.filter((h) => h.order === 'idle').length;

    const groups = new Map<number, number>();
    for (const u of state.units) {
      if (u.team === 'player' && u.controlGroup !== null) {
        groups.set(u.controlGroup, (groups.get(u.controlGroup) ?? 0) + 1);
      }
    }
    const groupEntries = [...groups.entries()].sort((a, b) => a[0] - b[0]);
    const sig = `${combatCount}|${harvs.length}|${idleHarv}|${groupEntries.map(([k, v]) => `${k}:${v}`).join(',')}`;
    if (this.quickBarEl.dataset.sig === sig) return;
    this.quickBarEl.dataset.sig = sig;

    this.quickBarEl.innerHTML = '';

    const armyBtn = document.createElement('button');
    armyBtn.className = 'quick-pill';
    armyBtn.innerHTML = `<span class="pill-key">F2</span> Armáda <strong>${combatCount}</strong>`;
    armyBtn.title = 'Vybrat všechny bojové jednotky (F2)';
    armyBtn.addEventListener('click', this.callbacks.onSelectAllArmy);
    this.quickBarEl.appendChild(armyBtn);

    if (harvs.length > 0) {
      const hBtn = document.createElement('button');
      hBtn.className = `quick-pill${idleHarv > 0 ? ' warn' : ''}`;
      hBtn.innerHTML = `<span class="pill-key">.</span> Harvester <strong>${harvs.length}</strong>${idleHarv > 0 ? ` (${idleHarv} stojí)` : ''}`;
      hBtn.title = 'Přepnout na Harvester (tečka .)';
      hBtn.addEventListener('click', this.callbacks.onCycleHarvester);
      this.quickBarEl.appendChild(hBtn);
    }

    for (const [num, count] of groupEntries) {
      const gBtn = document.createElement('button');
      gBtn.className = 'quick-pill group';
      gBtn.innerHTML = `<span class="pill-key">${num}</span> ×${count}`;
      gBtn.title = `Skupina ${num} (dvojklik vycentruje)`;
      gBtn.addEventListener('click', () => this.callbacks.onSelectControlGroup(num));
      this.quickBarEl.appendChild(gBtn);
    }
  }

  private renderAlerts(state: GameState): void {
    const visible = state.alerts.filter((a) => state.time - a.time < 7.5);
    const sig = visible.map((a) => a.id).join(',');
    if (this.alertEl.dataset.sig === sig) return;
    this.alertEl.dataset.sig = sig;
    this.alertEl.innerHTML = '';
    for (const a of visible) {
      const div = document.createElement('div');
      div.className = `alert-item ${a.severity}`;
      div.textContent = a.text;
      if (a.worldX !== undefined && a.worldY !== undefined) {
        const wx = a.worldX;
        const wy = a.worldY;
        div.addEventListener('click', () => this.callbacks.onJumpCamera(wx, wy));
      }
      this.alertEl.appendChild(div);
    }
  }

  private renderBuildGrid(state: GameState): void {
    const econ = state.playerEcon;
    if (this.activeTab === 'buildings') {
      const avail = BUILDING_ORDER.filter((t) => canBuildBuilding(state, t, 'player'));
      const sig = [
        'b',
        avail.join(','),
        econ.readyBuilding ?? '',
        econ.buildingQueue.map((q) => `${q.type}:${Math.round(q.progress * 20)}`).join(','),
        Math.floor(econ.credits / 10),
      ].join('|');
      if (sig === this.lastBuildSignature) return;
      this.lastBuildSignature = sig;

      this.buildGridEl.innerHTML = '';
      for (const bType of avail) {
        const def = BUILDINGS[bType];
        const isReady = econ.readyBuilding === bType;
        const queuedCount = econ.buildingQueue.filter((q) => q.type === bType).length;
        const activeProgress = econ.buildingQueue[0]?.type === bType ? econ.buildingQueue[0].progress : 0;
        const card = document.createElement('div');
        card.className = `build-card${isReady ? ' ready' : ''}${econ.credits < def.cost && !isReady ? ' unaffordable' : ''}`;
        card.innerHTML = `
          <img src="${this.sprites.getBuildingIcon(bType, state.playerHouse)}" alt="${def.shortName}"/>
          <div class="b-name">${def.shortName}</div>
          <div class="b-cost">${def.cost} kr.</div>
          ${activeProgress > 0 ? `<div class="b-progress" style="transform:scaleY(${activeProgress})"></div>` : ''}
          ${queuedCount > 0 ? `<div class="b-badge">×${queuedCount}</div>` : ''}
          ${isReady ? `<div class="b-ready-tag">UMÍSTIT!</div>` : ''}
        `;
        card.addEventListener('mouseenter', () => {
          const pwr = def.power > 0 ? `+${def.power} energie` : def.power < 0 ? `${def.power} energie` : '0 energie';
          this.hoverTooltipHtml = `
            <div class="inspector-title"><span>${def.name}</span><span>${def.cost} kr.</span></div>
            <div class="stat-chips"><span>HP ${def.hp}</span><span>${pwr}</span><span>${def.buildTime}s</span></div>
            <div style="color:var(--text-dim);font-size:0.72rem;line-height:1.35;">${def.description}</div>
          `;
          this.inspectorEl.dataset.sig = '';
        });
        card.addEventListener('mouseleave', () => {
          this.hoverTooltipHtml = '';
          this.inspectorEl.dataset.sig = '';
        });
        card.addEventListener('click', () => {
          if (econ.readyBuilding === bType) {
            state.placingBuilding = bType;
            state.superweaponTargetMode = false;
            state.attackMoveMode = false;
          } else {
            queueBuilding(state, bType, this.callbacks.simCallbacks);
          }
          this.lastBuildSignature = '';
        });
        card.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          cancelBuildingQueue(state, bType);
          this.lastBuildSignature = '';
        });
        this.buildGridEl.appendChild(card);
      }
    } else {
      const avail = UNIT_ORDER.filter((t) => canBuildUnit(state, t, 'player'));
      const allQ = [...econ.unitQueues.infantry, ...econ.unitQueues.light, ...econ.unitQueues.heavy];
      const sig = [
        'u',
        avail.join(','),
        allQ.map((q) => `${q.type}:${Math.round(q.progress * 20)}`).join(','),
        Math.floor(econ.credits / 10),
      ].join('|');
      if (sig === this.lastBuildSignature) return;
      this.lastBuildSignature = sig;

      this.buildGridEl.innerHTML = '';
      if (avail.length === 0) {
        this.buildGridEl.innerHTML = `<div style="grid-column:1/-1;color:var(--text-dim);font-size:0.78rem;padding:12px 4px;text-align:center;">Postavte Kasárna, Lehkou nebo Těžkou továrnu pro výrobu jednotek.</div>`;
        return;
      }
      for (const uType of avail) {
        const def = UNITS[uType];
        const lane =
          def.producer === 'barracks' ? 'infantry' : def.producer === 'light_factory' ? 'light' : 'heavy';
        const q = econ.unitQueues[lane];
        const count = q.filter((item) => item.type === uType).length;
        const activeProgress = q[0]?.type === uType ? q[0].progress : 0;
        const card = document.createElement('div');
        card.className = `build-card${econ.credits < def.cost ? ' unaffordable' : ''}`;
        card.innerHTML = `
          <img src="${this.sprites.getUnitIcon(uType, state.playerHouse)}" alt="${def.shortName}"/>
          <div class="b-name">${def.shortName}</div>
          <div class="b-cost">${def.cost} kr.</div>
          ${activeProgress > 0 ? `<div class="b-progress" style="transform:scaleY(${activeProgress})"></div>` : ''}
          ${count > 0 ? `<div class="b-badge">×${count}</div>` : ''}
        `;
        card.addEventListener('mouseenter', () => {
          const dmg = def.weapon ? `Útok ${WEAPONS[def.weapon].damage}` : 'Těžba / Podpora';
          this.hoverTooltipHtml = `
            <div class="inspector-title"><span>${def.name}</span><span>${def.cost} kr.</span></div>
            <div class="stat-chips"><span>HP ${def.hp}</span><span>${dmg}</span><span>Rychl. ${def.speed.toFixed(1)}</span></div>
            <div style="color:var(--text-dim);font-size:0.72rem;line-height:1.35;">${def.description}</div>
          `;
          this.inspectorEl.dataset.sig = '';
        });
        card.addEventListener('mouseleave', () => {
          this.hoverTooltipHtml = '';
          this.inspectorEl.dataset.sig = '';
        });
        card.addEventListener('click', () => {
          queueUnit(state, uType, this.callbacks.simCallbacks);
          this.lastBuildSignature = '';
        });
        card.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          cancelUnitQueue(state, uType);
          this.lastBuildSignature = '';
        });
        this.buildGridEl.appendChild(card);
      }
    }
  }

  private renderInspector(state: GameState): void {
    if (this.hoverTooltipHtml) {
      if (this.inspectorEl.dataset.sig !== 'hover') {
        this.inspectorEl.dataset.sig = 'hover';
        this.inspectorEl.innerHTML = this.hoverTooltipHtml;
      }
      return;
    }

    const selUnits = state.units.filter((u) => u.selected && u.team === 'player');
    const selBuilding = state.buildings.find((b) => b.selected && b.team === 'player');

    const sig =
      selUnits.length > 0
        ? `u:${selUnits.length}:${selUnits[0].id}:${Math.round(selUnits[0].hp)}:${Math.round(selUnits[0].spiceLoad)}:${selUnits[0].order}`
        : selBuilding
          ? `b:${selBuilding.id}:${Math.round(selBuilding.hp)}:${selBuilding.repairing}`
          : 'none';

    if (this.inspectorEl.dataset.sig === sig) return;
    this.inspectorEl.dataset.sig = sig;

    if (selUnits.length === 1) {
      const u = selUnits[0];
      const def = UNITS[u.type];
      this.inspectorEl.innerHTML = `
        <div class="inspector-title">
          <span>${def.name}</span>
          <span>${Math.ceil(u.hp)} / ${u.maxHp} HP</span>
        </div>
        <div style="color:var(--text-dim);font-size:0.72rem;">
          ${u.type === 'harvester' ? `Náklad koření: ${Math.round(u.spiceLoad)} / ${def.harvesterCapacity}` : def.description}
        </div>
        <div class="inspector-actions" id="insp-actions"></div>
      `;
      this.bindUnitActions(state, selUnits);
    } else if (selUnits.length > 1) {
      this.inspectorEl.innerHTML = `
        <div class="inspector-title">
          <span>Bojová skupina</span>
          <span>${selUnits.length}× jednotek</span>
        </div>
        <div style="color:var(--text-dim);font-size:0.72rem;">
          Tažení pravým tl.: rozestavení do linie • Shift+pravé tl.: fronta bodů
        </div>
        <div class="inspector-actions" id="insp-actions"></div>
      `;
      this.bindUnitActions(state, selUnits);
    } else if (selBuilding) {
      this.renderBuildingInspector(state, selBuilding);
    } else {
      this.inspectorEl.innerHTML = `
        <div class="inspector-title"><span>Velitelský přehled</span></div>
        <div style="color:var(--text-dim);font-size:0.72rem;line-height:1.4;">
          Najeďte myší na kartu pro statistiky. Tažením pravého tlačítka rozestavíte armádu do bojové linie.
        </div>
      `;
    }
  }

  private bindUnitActions(state: GameState, units: Unit[]): void {
    const box = this.inspectorEl.querySelector('#insp-actions');
    if (!box) return;

    const addBtn = (label: string, onClick: () => void, danger = false) => {
      const b = document.createElement('button');
      b.className = `insp-btn${danger ? ' danger' : ''}`;
      b.textContent = label;
      b.addEventListener('click', onClick);
      box.appendChild(b);
    };

    addBtn('Útok (Q)', () => {
      state.attackMoveMode = true;
    });
    addBtn('Stop (X)', () => {
      for (const u of units) {
        u.order = 'idle';
        u.path = [];
        u.waypoints = [];
        u.targetEntityId = null;
      }
    });
    if (units.some((u) => u.type === 'harvester')) {
      addBtn('Těžit', () => {
        for (const u of units) if (u.type === 'harvester') u.order = 'harvest';
      });
      addBtn('Vyložit', () => {
        for (const u of units) if (u.type === 'harvester') u.order = 'return_spice';
      });
    }
    if (units.length === 1 && units[0].type === 'mcv') {
      addBtn('Rozložit (E)', () => deployMcv(state, units[0], this.callbacks.simCallbacks));
    }
    if (units.length === 1 && units[0].type === 'devastator') {
      addBtn('Autodestrukce (E)', () => selfDestructDevastator(state, units[0], this.callbacks.simCallbacks), true);
    }
  }

  private renderBuildingInspector(state: GameState, b: Building): void {
    const def = BUILDINGS[b.type];
    this.inspectorEl.innerHTML = `
      <div class="inspector-title">
        <span>${def.name}</span>
        <span>${Math.ceil(b.hp)} / ${b.maxHp} HP</span>
      </div>
      <div style="color:var(--text-dim);font-size:0.72rem;">
        ${def.canRally ? 'Pravé tlačítko na mapu nastaví Rally Point pro nové jednotky.' : def.description}
      </div>
      <div class="inspector-actions" id="insp-actions"></div>
    `;
    const box = this.inspectorEl.querySelector('#insp-actions');
    if (!box) return;

    if (b.hp < b.maxHp) {
      const repBtn = document.createElement('button');
      repBtn.className = 'insp-btn';
      repBtn.textContent = b.repairing ? 'Zastavit opravu' : 'Opravit';
      repBtn.addEventListener('click', () => {
        b.repairing = !b.repairing;
        this.inspectorEl.dataset.sig = '';
      });
      box.appendChild(repBtn);
    }

    if (b.type !== 'conyard' || state.buildings.filter((x) => x.team === 'player' && x.type === 'conyard').length > 1) {
      const sellBtn = document.createElement('button');
      sellBtn.className = 'insp-btn danger';
      sellBtn.textContent = `Prodat (+${Math.round(def.cost * 0.5 * (b.hp / b.maxHp))})`;
      sellBtn.addEventListener('click', () => {
        sellBuilding(state, b, this.callbacks.simCallbacks);
        this.inspectorEl.dataset.sig = '';
      });
      box.appendChild(sellBtn);
    }
  }
}
