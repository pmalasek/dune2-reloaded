import { BUILDING_ORDER, BUILDINGS, HOUSES, UNIT_ORDER, UNITS, WEAPONS } from '../data/definitions';
import {
  buildersForOrder, canBuildBuilding, canBuildUnit, cancelSite, cancelUnitQueue, queueUnit, SITE_LIMIT, siteStatus, unitProducer,
  sellBuilding, SimCallbacks, pushAlert, issueMoveOrAttackCommand,
} from '../engine/simulation';
import { SpriteBank } from '../render/sprites';
import { BuildingType, GameState, Producer, QueueItem, UnitType } from '../types';
import { Action, actions, cancelTarget, keyName, saveSettings, Settings, unitActions } from './controls';
import { mentatPortraitHtml } from './screens';

interface HudCallbacks {
  action: (id: Action) => void;
  menu: () => void;
  destruct: () => void;
  assign: () => void;
  selectGroup: (n: number) => void;
  jump: (x: number, y: number) => void;
  sound: SimCallbacks;
}

const format = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 0 });
const icon = (path: string) => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>`;
const factory = icon('M3 21V10L10 6V10L17 6V10H21V21ZM7 15H8M13 15H14');
const crosshair = icon('M12 2V7M12 17V22M2 12H7M17 12H22M20 12A8 8 0 1 1 4 12A8 8 0 1 1 20 12');
const troops = icon('M3 15L12 9L21 15M3 9L12 3L21 9M3 21L12 15L21 21');

function setText(el: Element, value: string) {
  if (el.textContent !== value) el.textContent = value;
}

function progress(q: QueueItem, lowPower: boolean) {
  return Math.ceil((1 - q.progress) * q.totalTime * (lowPower ? 2 : 1));
}

export class GameHud {
  public mainCanvas: HTMLCanvasElement;
  public overlayCanvas: HTMLCanvasElement;
  public minimapCanvas: HTMLCanvasElement;
  private activeTab: 'buildings' | 'units' = 'buildings';
  private guideClosed = false;
  private elements: Record<string, HTMLElement>;
  private cards: Array<() => void> = [];

  constructor(
    private root: HTMLElement,
    private sprites: SpriteBank,
    private state: GameState,
    private settings: Settings,
    private cb: HudCallbacks,
  ) {
    const house = HOUSES[state.playerHouse];
    root.innerHTML = `
      <div id="game" class="game-shell" style="--accent:${house.colorLight}">
        <header class="game-topbar">
          <img alt="" src="/assets/crest-${state.playerHouse}.jpg">
          <div class="mission"><small class="faction">${house.name.slice(4)} · 0${state.mission.level}</small>
            <strong>${state.mission.title}</strong></div>
          <div class="objective" title="${state.mission.objectiveText}">
            <small>${state.mission.objectiveType === 'harvest' ? 'Natěžte koření' : 'Zničte nepřítele'}</small>
            <b id="hud-objective"></b></div>
          <div id="wallet" class="row right" tabindex="0">
            ${icon('M12 2 3 12 12 22 21 12Z M3 12H21M12 2 8 12 12 22 16 12Z')}
            <div><small>Kredity / sklad</small><b class="num" id="hud-credits"></b><span id="capacity"></span></div>
          </div>
          <div id="energy" class="row" tabindex="0">
            ${icon('M14 2 4 14H11L10 22 20 9H13Z')}
            <div><small>Rezerva energie</small><b class="num" id="hud-power"></b></div>
          </div>
          <button id="btn-speed" aria-label="Rychlost hry"></button>
          <button id="btn-pause" data-command="pause"></button>
          <button id="btn-menu">${icon('M3 5H21M3 12H21M3 19H21')} Menu</button>
        </header>
        <div class="viewport-wrap">
          <canvas id="game-canvas" tabindex="0" aria-label="Bojiště"></canvas>
          <canvas id="hud-overlay-canvas"></canvas>
          <div class="messages">
            <div id="hud-mode-banner" role="status" hidden></div>
            <div id="hud-alerts" aria-live="polite"></div>
          </div>
          <div class="dock">
            <div id="hud-quick-bar"></div>
            <div id="hud-inspector" hidden></div>
          </div>
        </div>
        <aside class="sidebar">
          <section id="guide" hidden>
            <div class="row faction">${mentatPortraitHtml(state.playerHouse)}
              <b>Mentat ${house.mentatName}</b><button id="close-guide" class="right" aria-label="Skrýt rady">×</button></div>
            <h2 id="advice"></h2><p id="reason"></p>
            <ol><li>Postavte větrnou past</li><li>Umístěte rafinérii</li><li>Vyčkejte na první náklad</li></ol>
          </section>
          <button id="open-guide" hidden>Rady mentata</button>
          <div id="radar" hidden>
            <canvas id="minimap-canvas" width="240" height="240" aria-label="Taktická mapa"></canvas>
            <div><small>Radar</small><b>Aktivní</b>
              <button data-command="home"></button><button data-command="reset"></button>
              <span>Sever nahoře</span></div>
          </div>
          <div id="offline" hidden></div>
          <button id="btn-superweapon" hidden></button>
          <nav class="build-tabs">
            <button id="tab-buildings">${factory} Budovy</button>
            <button id="tab-units">${troops} Jednotky</button>
            <kbd class="right">Tab</kbd>
          </nav>
          <div id="hud-build-grid"></div>
          <div id="build-tip" hidden><small>Tip ke stavbě</small>
            Na holé skále začíná budova s polovinou odolnosti. Pro plnou odolnost nejdřív položte beton.</div>
          <div class="production">
            <div id="queue"></div>
          </div>
        </aside>
        <div id="card-info" role="tooltip" hidden></div>
      </div>`;
    this.elements = Object.fromEntries([...root.querySelectorAll<HTMLElement>('[id]')].map(e => [e.id, e]));
    const el = this.elements;
    this.mainCanvas = el['game-canvas'] as HTMLCanvasElement;
    this.overlayCanvas = el['hud-overlay-canvas'] as HTMLCanvasElement;
    this.minimapCanvas = el['minimap-canvas'] as HTMLCanvasElement;
    el.queue.onclick = event => {
      const data = (event.target as HTMLElement).dataset;
      if (data.cancel && data.producer) {
        cancelUnitQueue(state, data.cancel as UnitType, data.producer as Producer);
        return;
      }
      const id = Number(data.site);
      const site = state.playerEcon.buildingQueue.find(q => q.id === id);
      if (!site) return;
      cancelTarget(state);
      for (const u of state.units) u.selected = false;
      for (const b of state.buildings) b.selected = false;
      state.selectedSiteId = id;
      cb.jump(site.tileX + BUILDINGS[site.type].width / 2, site.tileY + BUILDINGS[site.type].height / 2);
    };
    el['btn-menu'].onclick = cb.menu;
    el['btn-speed'].onclick = () => { state.gameSpeed = state.gameSpeed === 2 ? 1 : state.gameSpeed + 0.5; };
    el['close-guide'].onclick = () => { this.guideClosed = true; };
    el['open-guide'].onclick = () => { this.guideClosed = false; };
    el['tab-buildings'].onclick = () => this.setTab('buildings');
    el['tab-units'].onclick = () => this.setTab('units');
    el['btn-superweapon'].onclick = () => {
      const wasActive = state.superweaponTargetMode;
      cancelTarget(state);
      state.superweaponTargetMode = !wasActive;
    };
    el.game.addEventListener('click', event => {
      const cmd = (event.target as Element).closest<HTMLElement>('[data-command]')?.dataset.command;
      if (cmd) cb.action(cmd as Action);
    });
    el['hud-build-grid'].onscroll = () => { el['card-info'].hidden = true; };
    this.setTab('buildings');
    this.applySettings();
    this.update();
  }

  private key(id: Action, label: string = actions[id][0]) {
    return `<kbd>${keyName(this.settings.keys[id])}</kbd>${label}`;
  }

  public applySettings() {
    const el = this.elements;
    el.game.style.setProperty('--scale', String(this.settings.scale));
    el.game.classList.toggle('large', this.settings.scale > 1);
    el.game.querySelector('[data-command="home"]')!.innerHTML = this.key('home');
    el.game.querySelector('[data-command="reset"]')!.innerHTML = this.key('reset', 'Kamera');
    el['btn-pause'].title = this.keyLabel('pause');
    delete el['hud-quick-bar'].dataset.sig;
    delete el['hud-inspector'].dataset.sig;
  }

  private keyLabel(id: Action) {
    return `${actions[id][0]} (${keyName(this.settings.keys[id])})`;
  }

  public selectProduction(type: BuildingType) {
    if (type === 'conyard') this.setTab('buildings');
    else if (type === 'refinery' || BUILDINGS[type].canRally) this.setTab('units');
  }

  public setTab(tab: 'buildings' | 'units') {
    if (tab === 'units') this.state.placingBuilding = null;
    this.activeTab = tab;
    const el = this.elements;
    el['tab-buildings'].setAttribute('aria-pressed', String(tab === 'buildings'));
    el['tab-units'].setAttribute('aria-pressed', String(tab === 'units'));
    el['hud-build-grid'].scrollTop = 0;
    el['card-info'].hidden = true;
  }

  public toggleBuildTab() {
    this.setTab(this.activeTab === 'units' ? 'buildings' : 'units');
  }

  public update() {
    const state = this.state;
    const econ = state.playerEcon;
    const el = this.elements;
    const power = econ.powerProduced - econ.powerConsumed;
    const full = econ.credits >= econ.spiceCapacity;
    setText(el['hud-credits'], format.format(state.paused ? econ.credits : econ.displayCredits));
    setText(el.capacity, ' / ' + format.format(econ.spiceCapacity));
    el.wallet.classList.toggle('full', full);
    const storage = full ? 'Sklad je plný. Utraťte kredity nebo postavte silo.' : 'Kredity a kapacita skladu';
    if (el.wallet.dataset.tip !== storage) el.wallet.dataset.tip = storage;
    setText(el['hud-power'], (power > 0 ? '+' : '') + power);
    el.energy.classList.toggle('danger', power < 0);
    const info = `Výroba ${econ.powerProduced} · Odběr ${econ.powerConsumed}` +
      (power < 0 ? ' · Výroba zpomalena na polovinu' : '');
    if (el.energy.dataset.tip !== info) el.energy.dataset.tip = info;
    setText(el['btn-pause'], state.paused ? '▶ Pokračovat' : 'Ⅱ Pauza');
    setText(el['btn-speed'], String(state.gameSpeed).replace('.', ',') + '×');
    const target = state.mission.harvestTarget ?? 1200;
    const buildings = state.buildings.filter(b => b.team !== 'player').length;
    const units = state.units.filter(u => u.team !== 'player' && u.originalTeam !== 'player').length;
    setText(el['hud-objective'], state.mission.objectiveType === 'harvest'
      ? `${format.format(Math.min(target, state.stats.spiceHarvested))} / ${format.format(target)} kr.`
      : `Budovy ${buildings} · Jednotky ${units}`);
    const palace = state.buildings.find(b => b.team === 'player' && b.type === 'palace');
    const superBtn = el['btn-superweapon'] as HTMLButtonElement;
    superBtn.hidden = !palace;
    const waiting = !palace || palace.superweaponCooldown > 0;
    if (superBtn.disabled !== waiting) superBtn.disabled = waiting;
    if (superBtn.disabled) state.superweaponTargetMode = false;
    const weapon = HOUSES[state.playerHouse].superweaponName;
    if (palace) setText(superBtn, weapon + (superBtn.disabled ? ` · ${Math.ceil(palace.superweaponCooldown)} s` : ' · Připraveno'));
    const mode = state.placingBuilding ? BUILDINGS[state.placingBuilding].name + ' · ' + BUILDINGS[state.placingBuilding].cost + ' kr.'
      : state.superweaponTargetMode ? weapon : state.attackMoveMode ? 'Útok v pohybu' : '';
    const banner = el['hud-mode-banner'];
    banner.hidden = !mode;
    if (banner.dataset.mode !== mode) {
      banner.dataset.mode = mode;
      banner.innerHTML = `${crosshair}<b>${mode}</b> ${state.placingBuilding ? 'Klikněte na místo <kbd>Shift</kbd> Opakovat' : 'Klikněte na cíl'} <kbd>Esc</kbd> Zrušit`;
    }
    this.renderRadar();
    this.renderSelection();
    this.renderProduction();
    this.renderAlerts();
  }

  private renderRadar() {
    const { state, elements: el } = this;
    const econ = state.playerEcon;
    const intro = state.mission.techLevel < BUILDINGS.outpost.techLevel;
    const has = (type: BuildingType) => state.buildings.some(b => b.team === 'player' && b.type === type);
    el.radar.hidden = !econ.hasRadar;
    el.offline.hidden = intro || econ.hasRadar;
    if (!el.offline.hidden) setText(el.offline, has('outpost') ? 'Radar vyžaduje více energie'
      : has('windtrap') ? 'Pro zapnutí minimapy postavte radar.' : 'Radar vyžaduje větrnou past.');
    el.guide.hidden = !intro || this.guideClosed;
    el['open-guide'].hidden = !intro || !this.guideClosed;
    el['build-tip'].hidden = !intro || this.activeTab === 'units' || has('windtrap');
    if (el.guide.hidden) return;
    const next = !has('windtrap') ? 'windtrap' : !has('refinery') ? 'refinery' : null;
    const step = next === 'windtrap' ? 0 : next === 'refinery' ? 1 : state.stats.spiceHarvested > 0 ? 3 : 2;
    el.guide.querySelectorAll('li').forEach((li, i) => {
      li.classList.toggle('current', i === step);
      li.classList.toggle('done', i < step);
    });
    const first = econ.buildingQueue[0];
    const harv = state.units.some(u => u.team === 'player' && u.type === 'harvester');
    const advice = first ? `${BUILDINGS[first.type].name} · ${Math.floor(first.progress * 100)} %`
      : next === 'windtrap' ? 'Začněte větrnou pastí' : next ? 'Postavte rafinérii'
      : !harv ? 'Potřebujete těžaře' : econ.credits >= econ.spiceCapacity ? 'Uvolněte sklad'
      : step === 3 ? 'Těžba běží' : 'První sklizeň';
    setText(el.advice, advice);
    setText(el.reason, first ? siteStatus(state, first) + ' · Kliknutím na staveniště zobrazíte podrobnosti.'
      : next === 'windtrap' ? 'Vyberte větrnou past a klikněte na skálu u základny. Stavitel přijede sám.'
      : next ? 'Rafinérie přijme náklad koření a převede ho na kredity.'
      : !harv ? 'Klikněte na rafinérii a objednejte těžaře.'
      : econ.credits >= econ.spiceCapacity ? 'Postavte silo nebo utraťte kredity.'
      : 'Chraňte těžaře. Dalšího můžete koupit v rafinérii za ' + UNITS.harvester.cost + ' kr.');
  }

  private renderSelection() {
    const { state, elements: el, cb } = this;
    const all = state.units.filter(u => u.team === 'player' && u.hp > 0);
    const units = all.filter(u => u.selected);
    const combat = all.filter(u => !!UNITS[u.type].weapon).length;
    const builders = all.filter(u => u.type === 'builder');
    const trucks = all.filter(u => u.type === 'harvester');
    const idle = trucks.filter(u => u.order === 'idle').length;
    const groups = new Map<number, number>();
    for (const u of all) if (u.controlGroup) groups.set(u.controlGroup, (groups.get(u.controlGroup) ?? 0) + 1);
    const group = units.length && units.every(u => u.controlGroup === units[0].controlGroup)
      && groups.get(units[0].controlGroup!) === units.length ? units[0].controlGroup : null;
    const bar = el['hud-quick-bar'];
    const sig = [builders.length, combat, trucks.length, idle, ...groups, group, units.length > 0, state.playerEcon.hasRadar].join('|');
    if (bar.dataset.sig !== sig) {
      bar.dataset.sig = sig;
      bar.innerHTML = `<button data-command="build">${this.key('build')} <b>${builders.length}</b></button>
        <button data-command="army">${this.key('army')} <b>${combat}</b></button>
        ${trucks.length ? `<button data-command="harvesters">${this.key('harvesters')} <b>${trucks.length}</b>${idle ? ' · ' + idle + ' stojí' : ''}</button>` : ''}
        ${!state.playerEcon.hasRadar ? `<button data-command="home">${this.key('home')}</button><button data-command="reset">${this.key('reset','Kamera')}</button>` : ''}`;
      const edge = document.createElement('button');
      edge.id = 'btn-edge';
      edge.innerHTML = icon('M12 2V22M2 12H22M9 5L12 2L15 5M9 19L12 22L15 19M5 9L2 12L5 15M19 9L22 12L19 15') + ' Okraje';
      edge.title = 'Posun myší u okrajů bojiště. Mapu můžete táhnout stisknutým kolečkem nebo bez výběru pravým tlačítkem.';
      edge.setAttribute('aria-pressed', String(this.settings.edge));
      edge.onclick = () => {
        this.settings.edge = !this.settings.edge;
        edge.setAttribute('aria-pressed', String(this.settings.edge));
        saveSettings(this.settings);
      };
      bar.append(edge);
      for (const [n, count] of [...groups].sort(([a],[b]) => a - b)) {
        const btn = document.createElement('button');
        btn.innerHTML = `<kbd>${n}</kbd>${groups.size < 3 ? 'Skupina ' : '×'}${count}`;
        btn.title = `Skupina ${n} · dvojklik vycentruje`;
        btn.setAttribute('aria-pressed', String(n === group));
        btn.onclick = () => cb.selectGroup(n);
        bar.append(btn);
      }
      if (units.length) {
        const add = document.createElement('button');
        add.id = 'assign-group';
        add.textContent = '+';
        add.title = 'Uložit skupinu';
        add.setAttribute('aria-label', add.title);
        add.onclick = cb.assign;
        bar.append(add);
      }
    }
    const box = el['hud-inspector'];
    const building = state.buildings.find(b => b.selected && b.team === 'player');
    const site = state.playerEcon.buildingQueue.find(q => q.id === state.selectedSiteId);
    if (site) {
      box.hidden = false;
      if (box.dataset.sig !== 'site' + site.id) {
        box.dataset.sig = 'site' + site.id;
        box.innerHTML = `<div class="summary"><small>Staveniště · ${BUILDINGS[site.type].name}</small><b></b></div>
          <button id="resume-site">Přidat stavitele</button>
          <button class="danger">Zrušit (+${site.costPaid} kr.)</button>`;
        box.querySelector<HTMLButtonElement>('.danger')!.onclick = () => cancelSite(state, site);
        box.querySelector<HTMLButtonElement>('#resume-site')!.onclick = () => {
          const worker = state.units.find(u => u.type === 'builder' && u.team === 'player' && u.order === 'idle');
          if (worker) issueMoveOrAttackCommand(state, [worker], site.tileX + .5, site.tileY + .5, false, cb.sound);
        };
      }
      box.querySelector<HTMLButtonElement>('#resume-site')!.disabled = !builders.some(u => u.order === 'idle');
      setText(box.querySelector('b')!, siteStatus(state, site) + ' · ' + Math.floor(100 * site.progress) + ' %' +
        (site.activeWorkers ? ' · ' + Math.ceil(progress(site, state.playerEcon.powerConsumed > state.playerEcon.powerProduced) / site.activeWorkers) + ' s' : ''));
      return;
    }
    const unit = units[0];
    box.hidden = !unit && !building;
    if (box.hidden) { delete box.dataset.sig; return; }
    const canSell = building && (building.type !== 'conyard' ||
      state.buildings.filter(b => b.team === 'player' && b.type === 'conyard').length > 1);
    const selection = unit ? units.map(u => u.id).join(',') + '|' + group :
      `b${building!.id}|${building!.repairing}|${building!.hp < building!.maxHp}|${canSell}`;
    if (box.dataset.sig !== selection) {
      box.dataset.sig = selection;
      box.innerHTML = '<div class="summary"><small></small><b></b></div>';
      const button = (name: string, handler: () => void, danger = false) => {
        const b = document.createElement('button');
        b.innerHTML = name;
        b.onclick = handler;
        b.classList.toggle('danger', danger);
        box.append(b);
        return b;
      };
      if (unit) {
        const kinds = new Map<UnitType, number>();
        for (const u of units) kinds.set(u.type, (kinds.get(u.type) ?? 0) + 1);
        box.querySelector('small')!.textContent = units.length === 1 ? UNITS[unit.type].name :
          `${group ? 'Skupina ' + group : 'Výběr'} · ${units.length}`;
        box.querySelector('b')!.textContent = [...kinds].map(([type,n]) =>
          n + '× ' + UNITS[type].shortName).join(' · ');
        for (const id of unitActions(units)) {
          const btn = button(this.key(id), () => cb.action(id));
          btn.dataset.order = id;
        }
        const harvesters = units.filter(u => u.type === 'harvester');
        if (harvesters.length) {
          const order = (value: 'harvest' | 'return_spice') => {
            cancelTarget(state);
            for (const u of harvesters) { u.order = value; u.path = []; u.waypoints = []; u.pathRecalcTimer = 0; }
          };
          button('Těžit', () => order('harvest'));
          button('Vyložit', () => order('return_spice'));
        }
        if (unit.type === 'devastator' && units.length === 1) button('Autodestrukce', cb.destruct, true);
      } else if (building) {
        box.querySelector('small')!.textContent = BUILDINGS[building.type].name;
        if (building.type === 'refinery' || building.type === 'conyard') {
          const type = building.type === 'refinery' ? 'harvester' : 'builder';
          const train = button('+ ' + UNITS[type].shortName + ' · ' + UNITS[type].cost + ' kr.', () => {
            this.setTab('units');
            queueUnit(state, type, cb.sound);
          });
          train.dataset.train = type;
        }
        if (building.hp < building.maxHp) button(building.repairing ? 'Zastavit opravu' : 'Opravit', () => {
          building.repairing = !building.repairing;
        });
        if (canSell) button('Prodat', () => sellBuilding(state, building, cb.sound), true);
      }
    }
    const single = building ?? (units.length === 1 ? unit : null);
    if (single) {
      const detail = building ? (BUILDINGS[building.type].canRally ? ' · Pravým nastavíte shromaždiště' : '') :
        unit.type === 'builder' ? (unit.order === 'build' ? ' · Pracuje' : ' · Vyberte budovu vpravo') :
        unit.type === 'harvester' ? ` · Náklad ${Math.round(unit.spiceLoad)} / ${UNITS.harvester.harvesterCapacity}` : '';
      setText(box.querySelector('b')!, `${Math.ceil(single.hp)} / ${single.maxHp} HP${detail}`);
    }
    if (building && canSell) setText(box.querySelector('.danger')!,
      `Prodat (+${Math.round(BUILDINGS[building.type].cost * 0.5 * building.hp / building.maxHp)})`);
    box.querySelector('[data-order="attack"]')?.classList.toggle('active', state.attackMoveMode);
  }

  private renderAlerts() {
    const box = this.elements['hud-alerts'];
    const alerts = this.state.alerts.filter(a => this.state.time - a.time < 7.5)
      .filter((a,i,list) => list.findIndex(b => a.text === b.text) === i).slice(0,3);
    const sig = alerts.map(a => a.id).join(',');
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    box.replaceChildren();
    for (const { worldX, worldY, severity, text } of alerts) {
      const jump = worldX !== undefined && worldY !== undefined;
      const item = document.createElement(jump ? 'button' : 'div');
      item.className = 'alert-item ' + severity;
      item.textContent = text;
      if (jump) item.onclick = () => this.cb.jump(worldX, worldY);
      box.append(item);
    }
  }

  private renderProduction() {
    const { state, elements: el } = this;
    const econ = state.playerEcon;
    const grid = el['hud-build-grid'];
    const buildings = this.activeTab === 'buildings';
    const selected = state.buildings.find(b => b.selected && b.team === 'player')?.type;
    const preferred = (type: UnitType) => Number(unitProducer(type, selected) === selected);
    const ownedTypes = new Set(state.buildings.filter(b => b.team === 'player').map(b => b.type));
    const available: (UnitType | BuildingType)[] = buildings ? BUILDING_ORDER.filter(t => canBuildBuilding(state,t))
      : UNIT_ORDER.filter(t => canBuildUnit(state,t)).sort((a,b) => preferred(b) - preferred(a));
    const lockedBuildings: BuildingType[] = buildings && ownedTypes.has('conyard')
      ? BUILDING_ORDER.filter(t => {
          const d = BUILDINGS[t];
          return d.techLevel <= state.mission.techLevel &&
            (!d.houses || d.houses.includes(state.playerHouse)) &&
            !available.includes(t);
        })
      : [];
    const sig = [this.activeTab, buildings ? null : selected, ...available, 'L', ...lockedBuildings].join('|');
    if (grid.dataset.sig !== sig) {
      const focus = grid.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.type : undefined;
      el['card-info'].hidden = true;
      grid.dataset.sig = sig;
      grid.replaceChildren();
      this.cards = [];
      for (const type of available) this.addCard(type);
      for (const type of lockedBuildings) this.addCard(type, true);
      if (focus) grid.querySelector<HTMLButtonElement>(`[data-type="${focus}"]`)?.focus({preventScroll:true});
      if (!grid.children.length) {
        const msg = document.createElement('p');
        msg.textContent = buildings ? 'Potřebujete stavební dvůr.' : 'Pro výcvik jednotek postavte kasárna nebo továrnu.';
        grid.append(msg);
      }
    }
    for (const update of this.cards) update();
    const lines: string[] = [];
    if (buildings) {
      const queue = econ.buildingQueue;
      lines.push(`<small>Staveniště · ${queue.length} / ${SITE_LIMIT}</small>`);
      for (const q of queue) lines.push(`<button data-site="${q.id}"></button>`);
      if (!queue.length) lines.push('Vyberte budovu a místo na mapě');
    } else {
      for (const producer of Object.keys(econ.unitQueues) as Producer[]) {
        const q = econ.unitQueues[producer];
        if (!q.length) continue;
        const last = q[q.length - 1];
        const refund = `Zrušit · ${UNITS[last.type as UnitType].name} (+${last.costPaid} kr.)`;
        lines.push(`<div class="row"><span>${BUILDINGS[producer].shortName} · ${q.length} / 9 · ${q.map(item => UNITS[item.type as UnitType].shortName).join(' → ')}</span>
          <button class="right" data-producer="${producer}" data-cancel="${last.type}" aria-label="${refund}" title="${refund}">×</button></div>`);
      }
      if (!lines.length) lines.push('Výrobní fronty jsou prázdné');
    }
    const html = lines.join('');
    if (el.queue.dataset.sig !== html) {
      el.queue.dataset.sig = html;
      el.queue.innerHTML = html;
    }
    // Preserve button focus and pointer presses as the percentages change.
    if (buildings) {
      for (const site of econ.buildingQueue) {
        const button = el.queue.querySelector(`[data-site="${site.id}"]`)!;
        setText(button, `${BUILDINGS[site.type].shortName} · ${siteStatus(state, site)} · ${Math.floor(site.progress * 100)} %`);
      }
    }
  }

  private addCard(type: UnitType | BuildingType, locked = false) {
    const { state, elements: el, sprites, cb } = this;
    const econ = state.playerEcon;
    const building = this.activeTab === 'buildings';
    const b = type as BuildingType;
    const u = type as UnitType;
    const def = building ? BUILDINGS[b] : UNITS[u];
    const card = document.createElement('button');
    card.className = 'build-card';
    card.dataset.type = type;
    const selected = state.buildings.find(item => item.team === 'player' && item.selected)?.type;
    const producer = building ? undefined : unitProducer(u, selected);
    if (producer && producer === selected) card.classList.add('preferred');
    const img = building ? sprites.getBuildingIcon(b, state.playerHouse) : sprites.getUnitIcon(u, state.playerHouse);
    card.innerHTML = `<img alt="" src="${img}"><span>${type === 'windtrap' ? 'Větrná past' : def.shortName}</span>
      <b></b><i></i><em></em>`;
    if (locked) card.setAttribute('aria-disabled','true');
    const cost = card.querySelector('b')!;
    const bar = card.querySelector('i')!;
    const badge = card.querySelector('em')!;
    const tip = el['card-info'];
    const show = () => {
      const stats = building ? `Energie ${BUILDINGS[b].power}` :
        (def.weapon ? 'Útok ' + WEAPONS[def.weapon].damage : 'Podpora') + ' · Rychlost ' + UNITS[u].speed;
      const missing = building && locked
        ? (BUILDINGS[b].requires ?? [])
            .filter(req => !state.buildings.some(item => item.team === 'player' && item.type === req))
            .map(req => BUILDINGS[req].name)
        : [];
      const reqText = missing.length ? `<b>Vyžaduje: ${missing.join(', ')}.</b> ` : '';
      tip.innerHTML = `<b>${def.name} · ${def.cost} kr.</b><div>${def.hp} HP · ${stats} · ${def.buildTime} s</div>
        ${reqText}${def.description}<div>${building ? (locked ? 'Nejprve postavte chybějící budovu výše.' : 'Klikněte a umístěte na skálu – volný stavitel vyjede automaticky (armáda zůstane vybraná). Shift opakuje stavbu.') : BUILDINGS[producer!].name + ' · Pravým zrušíte objednávku.'}</div>`;
      tip.hidden = false;
      tip.style.top = Math.max(0, Math.min(innerHeight - tip.offsetHeight - 8, card.getBoundingClientRect().top)) + 'px';
    };
    card.onmouseenter = show;
    card.onfocus = () => { if (card.matches(':focus-visible')) show(); };
    card.onmouseleave = card.onblur = () => { tip.hidden = true; };
    card.onclick = () => {
      if (locked) return;
      tip.hidden = true;
      if (!building) { queueUnit(state, u, cb.sound); return; }
      if (state.placingBuilding === b) {
        state.placingBuilding = null;
        return;
      }
      if (econ.buildingQueue.length >= SITE_LIMIT) {
        pushAlert(state, 'Stavební fronta je plná.', 'warning');
        cb.sound.onSound?.('alert');
        return;
      }
      if (!buildersForOrder(state).length) {
        this.setTab('units');
        pushAlert(state, 'Vyrobte stavitele ve stavebním dvoře.', 'warning');
        cb.sound.onSound?.('alert');
        return;
      }
      if (econ.credits < def.cost) {
        pushAlert(state, 'Nedostatek kreditů!', 'warning');
        cb.sound.onSound?.('alert');
        return;
      }
      cancelTarget(state);
      state.placingBuilding = b;
      cb.sound.onSound?.('select');
      this.mainCanvas.focus({ preventScroll: true });
    };
    card.oncontextmenu = event => {
      event.preventDefault();
      if (building) cancelTarget(state);
      else cancelUnitQueue(state,u);
    };
    el['hud-build-grid'].append(card);
    this.cards.push(() => {
      const ready = building && state.placingBuilding === b;
      const queue = building ? econ.buildingQueue : econ.unitQueues[producer!];
      const count = queue.filter(q => q.type === type).length;
      const pct = building ? Math.floor(Math.max(0, ...queue.filter(item => item.type === type).map(item => item.progress)) * 100)
        : queue[0]?.type === type ? Math.floor(queue[0].progress * 100) : 0;
      const affordable = econ.credits >= def.cost;
      const suggested = state.mission.level === 1 && type === 'windtrap' && !count && !canBuildBuilding(state,'refinery');
      const sig = [ready, count, pct, affordable, suggested].join('|');
      if (card.dataset.sig === sig) return;
      card.dataset.sig = sig;
      card.classList.toggle('ready',ready);
      card.classList.toggle('suggested', suggested);
      card.classList.toggle('unaffordable', !affordable && !ready);
      setText(cost, ready ? 'Vybráno' : locked ? 'Zamčeno' : format.format(def.cost) + ' kr.');
      setText(badge, count ? '×' + count : '');
      bar.style.width = pct + '%';
    });
  }
}
