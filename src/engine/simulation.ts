import { BUILDINGS, DIFFICULTIES, HOUSES, UNITS, WEAPONS } from '../data/definitions';
import {
  Building,
  BuildingType,
  ConstructionSite,
  Producer,
  GameState,
  HouseId,
  Particle,
  Projectile,
  Sandworm,
  Team,
  TeamEconomy,
  Unit,
  UnitType,
  WeaponType,
} from '../types';
import { updateEnemyAI } from './ai';
import { findPath, getTerrainSpeedMultiplier, isTileWalkable } from './pathfinding';

export type SoundEvent =
  | 'rifle'
  | 'cannon'
  | 'heavy_cannon'
  | 'missile'
  | 'sonic'
  | 'plasma'
  | 'explosion'
  | 'big_explosion'
  | 'build'
  | 'ready'
  | 'alert'
  | 'worm'
  | 'select'
  | 'command';

export interface SimCallbacks {
  onSound?: (sound: SoundEvent) => void;
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function rotateTowards(current: number, target: number, maxDelta: number): number {
  const diff = normalizeAngle(target - current);
  if (Math.abs(diff) <= maxDelta) return target;
  return normalizeAngle(current + Math.sign(diff) * maxDelta);
}

export function pushAlert(
  state: GameState,
  text: string,
  severity: 'info' | 'warning' | 'danger' | 'success' = 'info',
  worldX?: number,
  worldY?: number
): void {
  // Prevent identical alert spam within 3 seconds
  const recent = state.alerts[0];
  if (recent && recent.text === text && state.time - recent.time < 3.5) return;
  state.alerts.unshift({
    id: state.nextEntityId++,
    text,
    severity,
    time: state.time,
    worldX,
    worldY,
  });
  if (state.alerts.length > 5) state.alerts.pop();
}

export function areHostile(state: GameState, a: Team, b: Team): boolean {
  if (a === b) return false;
  if (state.diplomacy === 'ffa') return true;
  return a === 'player' || b === 'player';
}

export function getEconomyForTeam(state: GameState, team: Team): TeamEconomy {
  if (team === 'player') return state.playerEcon;
  const fac = state.enemyFactions?.find((f) => f.team === team);
  return fac ? fac.econ : state.enemyEcon;
}

export function recalculateEconomy(state: GameState): void {
  const calc = (team: Team, econ: TeamEconomy) => {
    let produced = 0;
    let consumed = 0;
    let capacity = 500;
    let hasOutpost = false;
    for (const b of state.buildings) {
      if (b.team !== team) continue;
      const def = BUILDINGS[b.type];
      if (def.power > 0) {
        // Damaged windtraps produce proportionally less power (classic Dune II!)
        const ratio = Math.max(0.4, b.hp / b.maxHp);
        produced += Math.round(def.power * ratio);
      } else if (def.power < 0) {
        consumed += Math.abs(def.power);
      }
      capacity += def.spiceCapacity;
      if (b.type === 'outpost') hasOutpost = true;
    }
    econ.powerProduced = produced;
    econ.powerConsumed = consumed;
    econ.spiceCapacity = Math.max(500, capacity);
    econ.hasRadar = hasOutpost && produced >= consumed;
  };
  calc('player', state.playerEcon);
  for (const fac of state.enemyFactions) {
    calc(fac.team, fac.econ);
  }
}

export function updateFogOfWar(state: GameState): void {
  const w = state.mapWidth;
  const h = state.mapHeight;
  if (state.cheats.revealMap) {
    for (let i = 0; i < state.tiles.length; i++) {
      state.tiles[i].visible = true;
      state.tiles[i].explored = true;
    }
    state.fogDirty = false;
    state.minimapDirty = true;
    return;
  }
  for (let i = 0; i < state.tiles.length; i++) {
    state.tiles[i].visible = false;
  }

  const reveal = (cx: number, cy: number, radius: number) => {
    const r2 = radius * radius;
    const minX = Math.max(0, Math.floor(cx - radius));
    const maxX = Math.min(w - 1, Math.ceil(cx + radius));
    const minY = Math.max(0, Math.floor(cy - radius));
    const maxY = Math.min(h - 1, Math.ceil(cy + radius));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        if (dx * dx + dy * dy <= r2) {
          const tile = state.tiles[y * w + x];
          tile.visible = true;
          tile.explored = true;
        }
      }
    }
  };

  for (const b of state.buildings) {
    if (b.team === 'player') {
      reveal(b.tileX + b.width * 0.5, b.tileY + b.height * 0.5, BUILDINGS[b.type].sight);
    }
  }
  for (const u of state.units) {
    if (u.team === 'player') {
      reveal(u.x, u.y, UNITS[u.type].sight);
    }
  }
  state.fogDirty = false;
  state.minimapDirty = true;
}

export function canBuildBuilding(state: GameState, type: BuildingType, team: Team = 'player'): boolean {
  const def = BUILDINGS[type];
  if (def.techLevel > state.mission.techLevel) return false;
  const house = team === 'player' ? state.playerHouse : state.mission.enemyHouse;
  if (def.houses && !def.houses.includes(house)) return false;
  const owned = state.buildings.filter((b) => b.team === team);
  if (!owned.some((b) => b.type === 'conyard')) return false;
  if (def.requires) {
    for (const req of def.requires) {
      if (!owned.some((b) => b.type === req)) return false;
    }
  }
  return true;
}

export function canBuildUnit(state: GameState, type: UnitType, team: Team = 'player'): boolean {
  const def = UNITS[type];
  if (def.techLevel > state.mission.techLevel) return false;
  const house = team === 'player' ? state.playerHouse : state.mission.enemyHouse;
  if (def.houses && !def.houses.includes(house)) return false;
  const owned = state.buildings.filter((b) => b.team === team);
  if (!owned.some((b) => b.type === def.producer)) return false;
  if (def.requires) {
    for (const req of def.requires) {
      if (!owned.some((b) => b.type === req)) return false;
    }
  }
  return true;
}

export function canPlaceBuilding(
  state: GameState, type: BuildingType, tileX: number, tileY: number, team: Team
): boolean {
  return !checkPlacement(state, type, tileX, tileY, team).reason;
}

export function checkPlacement(
  state: GameState, type: BuildingType, tileX: number, tileY: number, team: Team
) {
  const def = BUILDINGS[type];
  const blocked = new Set<number>();
  let reason = '';
  // Must be adjacent (within 2 tiles) to an existing friendly building or concrete
  let nearFriendly = false;
  for (let y = Math.max(0, tileY - 2); y < Math.min(state.mapHeight, tileY + def.height + 2); y++) {
    for (let x = Math.max(0, tileX - 2); x < Math.min(state.mapWidth, tileX + def.width + 2); x++) {
      const t = state.tiles[y * state.mapWidth + x];
      if (t.concreteOwner === team) nearFriendly = true;
      if (t.buildingId !== null) {
        const b = state.buildings.find((bb) => bb.id === t.buildingId);
        if (b && b.team === team) nearFriendly = true;
      }
    }
  }
  for (let y = tileY; y < tileY + def.height; y++) {
    for (let x = tileX; x < tileX + def.width; x++) {
      const index = y * state.mapWidth + x;
      let why = '';
      if (x < 0 || y < 0 || x >= state.mapWidth || y >= state.mapHeight) {
        why = 'Mimo mapu';
      } else {
        const tile = state.tiles[index];
        if (!nearFriendly) why = 'Příliš daleko od základny';
        else if (siteAt(state, x, y)) why = 'Tady už je staveniště';
        else if (tile.buildingId !== null) why = 'Místo zabírá budova';
        else if (def.isSlab && tile.terrain !== 'rock') why = 'Beton patří na holou skálu';
        else if (tile.terrain !== 'rock' && tile.terrain !== 'concrete') why = 'Vyžaduje skálu nebo beton';
        else if (!def.isSlab && state.units.some(u => Math.floor(u.x) === x && Math.floor(u.y) === y)) {
          why = 'V cestě stojí jednotka';
        }
      }
      if (why) { reason ||= why; blocked.add(index); }
    }
  }
  return { reason, blocked };
}

export function placeBuilding(
  state: GameState,
  type: BuildingType,
  tileX: number,
  tileY: number,
  team: Team,
  house: HouseId,
  forceFullConcrete = false,
  cb?: SimCallbacks
): Building | null {
  const def = BUILDINGS[type];
  if (def.isSlab) {
    for (let y = tileY; y < tileY + def.height; y++) {
      for (let x = tileX; x < tileX + def.width; x++) {
        const tile = state.tiles[y * state.mapWidth + x];
        tile.terrain = 'concrete';
        tile.concreteOwner = team;
        state.terrainDirtyTiles.push({ x, y });
      }
    }
    state.minimapDirty = true;
    cb?.onSound?.('build');
    return null;
  }

  let concreteTiles = 0;
  const totalTiles = def.width * def.height;
  for (let y = tileY; y < tileY + def.height; y++) {
    for (let x = tileX; x < tileX + def.width; x++) {
      const tile = state.tiles[y * state.mapWidth + x];
      if (forceFullConcrete) {
        tile.terrain = 'concrete';
        tile.concreteOwner = team;
        state.terrainDirtyTiles.push({ x, y });
      }
      if (tile.terrain === 'concrete') concreteTiles++;
    }
  }
  const concreteRatio = concreteTiles / totalTiles;
  // Classic Dune II mechanic: buildings on bare rock start at 50%..100% HP based on concrete coverage!
  const startHp = Math.round(def.hp * (0.5 + 0.5 * concreteRatio));

  const id = state.nextEntityId++;
  const b: Building = {
    id,
    type,
    team,
    house,
    tileX,
    tileY,
    width: def.width,
    height: def.height,
    hp: startHp,
    maxHp: def.hp,
    onConcreteRatio: concreteRatio,
    turretAngle: team === 'player' ? Math.PI * 0.25 : -Math.PI * 0.75,
    recoil: 0,
    cooldown: 0,
    repairing: false,
    rallyX: Math.min(state.mapWidth - 1.5, tileX + def.width / 2),
    rallyY: Math.min(state.mapHeight - 1.5, tileY + def.height + 1.2),
    selected: false,
    animPhase: Math.random() * 6,
    dockedHarvesterId: null,
    superweaponCooldown: type === 'palace' ? 40 : 0,
    superweaponMaxCooldown: 75,
  };

  for (let y = tileY; y < tileY + def.height; y++) {
    for (let x = tileX; x < tileX + def.width; x++) {
      state.tiles[y * state.mapWidth + x].buildingId = id;
    }
  }

  state.buildings.push(b);
  state.fogDirty = true;
  state.minimapDirty = true;
  recalculateEconomy(state);
  cb?.onSound?.('build');

  // Building a Spice Refinery automatically delivers a free Harvester!
  if (type === 'refinery') {
    const h = spawnUnit(state, 'harvester', tileX + 1.5, Math.min(state.mapHeight - 1.5, tileY + def.height + 0.8), team, house);
    h.order = 'harvest';
    if (team === 'player') {
      pushAlert(state, 'Rafinérie dokončena – těžař vyjíždí pro koření!', 'success', h.x, h.y);
    }
  }

  if (team === 'player' && concreteRatio < 1) {
    pushAlert(state, `${def.name} postavena bez plného betonu (${Math.round(concreteRatio * 100)} % základů).`, 'warning', tileX + 1, tileY + 1);
  }

  return b;
}

export function spawnUnit(
  state: GameState,
  type: UnitType,
  x: number,
  y: number,
  team: Team,
  house: HouseId
): Unit {
  const def = UNITS[type];
  let clampedX = Math.max(0.8, Math.min(state.mapWidth - 0.8, x));
  let clampedY = Math.max(0.8, Math.min(state.mapHeight - 0.8, y));
  // A new foundation may have occupied the factory exit during production.
  if (!isTileWalkable(state, Math.floor(clampedX), Math.floor(clampedY), !!def.isInfantry)) {
    let best = Infinity;
    for (const tile of state.tiles) {
      const d = (tile.x + .5 - x) ** 2 + (tile.y + .5 - y) ** 2;
      if (d >= best || !isTileWalkable(state, tile.x, tile.y, !!def.isInfantry)) continue;
      best = d;
      clampedX = tile.x + .5;
      clampedY = tile.y + .5;
    }
  }
  const unit: Unit = {
    id: state.nextEntityId++,
    type,
    team,
    house,
    originalTeam: team,
    originalHouse: house,
    deviatedTimer: 0,
    x: clampedX,
    y: clampedY,
    vx: 0,
    vy: 0,
    angle: Math.PI * 0.5,
    turretAngle: Math.PI * 0.5,
    recoil: 0,
    hp: def.hp,
    maxHp: def.hp,
    order: type === 'harvester' ? 'harvest' : 'idle',
    targetX: clampedX,
    targetY: clampedY,
    targetEntityId: null,
    path: [],
    waypoints: [],
    pathRecalcTimer: 0,
    cooldown: 0,
    spiceLoad: 0,
    harvestTimer: 0,
    unloadTimer: 0,
    selected: false,
    controlGroup: null,
    trackTimer: 0,
    stealth: type === 'saboteur',
    stuckTimer: 0,
    lastPosX: clampedX,
    lastPosY: clampedY,
  };
  state.units.push(unit);
  state.fogDirty = true;
  return unit;
}

export function siteAt(state: GameState, x: number, y: number) {
  return state.playerEcon.buildingQueue.find(site => {
    const def = BUILDINGS[site.type];
    return x >= site.tileX && x < site.tileX + def.width && y >= site.tileY && y < site.tileY + def.height;
  });
}

export function buildersForOrder(state: GameState) {
  const available = state.units.filter(u => u.team === 'player' && u.type === 'builder' && u.hp > 0);
  const selected = available.filter(u => u.selected);
  if (selected.length) return selected;
  const idle = available.find(u => u.order === 'idle');
  if (idle) return [idle];
  if (!available.length) return [];
  let leastBusy = available[0];
  for (const u of available) {
    if ((u.buildOrders?.length ?? 0) < (leastBusy.buildOrders?.length ?? 0)) leastBusy = u;
  }
  return [leastBusy];
}

function assignSite(u: Unit, site: ConstructionSite, append: boolean) {
  if (append && u.order === 'build' && u.buildOrders?.length) {
    if (!u.buildOrders.includes(site.id)) u.buildOrders.push(site.id);
    return;
  }
  u.order = 'build';
  u.targetX = site.tileX + BUILDINGS[site.type].width / 2;
  u.targetY = site.tileY + BUILDINGS[site.type].height / 2;
  u.buildOrders = [site.id];
  u.path = [];
  u.waypoints = [];
  u.targetEntityId = null;
  u.pathRecalcTimer = 0;
}

export const SITE_LIMIT = 5;

export function queueBuilding(state: GameState, type: BuildingType, tileX: number, tileY: number, cb?: SimCallbacks) {
  const econ = state.playerEcon;
  const def = BUILDINGS[type];
  const builders = buildersForOrder(state);
  const reason = !canBuildBuilding(state, type) ? 'Stavba není dostupná'
    : !builders.length ? 'Vyrobte stavitele ve stavebním dvoře'
    : econ.buildingQueue.length >= SITE_LIMIT ? 'Stavební fronta je plná'
    : econ.credits < def.cost ? 'Nedostatek kreditů'
    : checkPlacement(state, type, tileX, tileY, 'player').reason;
  if (reason) {
    pushAlert(state, reason, 'warning');
    cb?.onSound?.('alert');
    return false;
  }
  const site: ConstructionSite = {
    id: state.nextEntityId++, kind: 'building', type, tileX, tileY, activeWorkers: 0,
    progress: 0, totalTime: def.buildTime, costPaid: def.cost,
  };
  // Reserve solid foundations for pathfinding, without granting building effects.
  if (!def.isSlab) {
    for (let y = tileY; y < tileY + def.height; y++) {
      for (let x = tileX; x < tileX + def.width; x++) {
        state.tiles[y * state.mapWidth + x].buildingId = site.id;
      }
    }
  }
  econ.credits -= def.cost;
  econ.buildingQueue.push(site);
  for (const u of builders) assignSite(u, site, true);
  cb?.onSound?.('command');
  return true;
}

function removeSite(state: GameState, site: ConstructionSite) {
  const queue = state.playerEcon.buildingQueue;
  queue.splice(queue.indexOf(site), 1);
  if (state.selectedSiteId === site.id) state.selectedSiteId = null;
  const def = BUILDINGS[site.type];
  for (let y = site.tileY; y < site.tileY + def.height; y++) {
    for (let x = site.tileX; x < site.tileX + def.width; x++) {
      const tile = state.tiles[y * state.mapWidth + x];
      if (tile.buildingId === site.id) tile.buildingId = null;
    }
  }
  for (const u of state.units) {
    if (u.order !== 'build' || !u.buildOrders?.includes(site.id)) continue;
    if (u.buildOrders[0] === site.id) {
      u.path = [];
      u.pathRecalcTimer = 0;
    }
    u.buildOrders = u.buildOrders.filter(id => id !== site.id);
    if (!u.buildOrders.length) u.order = 'idle';
  }
}

export function cancelSite(state: GameState, site: ConstructionSite) {
  if (!state.playerEcon.buildingQueue.includes(site)) return;
  removeSite(state, site);
  state.playerEcon.credits += site.costPaid;
}

export function unitProducer(type: UnitType, selected?: BuildingType): Producer {
  return type === 'harvester' && selected === 'heavy_factory' ? selected : UNITS[type].producer;
}

export function queueUnit(state: GameState, type: UnitType, cb?: SimCallbacks): boolean {
  if (!canBuildUnit(state, type, 'player')) return false;
  const def = UNITS[type];
  const econ = state.playerEcon;
  const selected = state.buildings.find(b => b.selected && b.team === 'player');
  const producer = unitProducer(type, selected?.type);
  const queue = econ.unitQueues[producer];
  if (queue.length >= 9) {
    pushAlert(state, 'Výrobní fronta je plná.', 'warning');
    return false;
  }
  if (econ.credits < def.cost) {
    pushAlert(state, 'Nedostatek kreditů!', 'warning');
    cb?.onSound?.('alert');
    return false;
  }
  econ.credits -= def.cost;
  queue.push({
    kind: 'unit',
    producerId: selected?.type === producer ? selected.id : undefined,
    type,
    progress: 0,
    totalTime: def.buildTime,
    costPaid: def.cost,
  });
  cb?.onSound?.('select');
  return true;
}

export function cancelUnitQueue(state: GameState, type: UnitType, producer?: Producer): void {
  const selected = state.buildings.find(b => b.selected && b.team === 'player');
  const queue = state.playerEcon.unitQueues[producer ?? unitProducer(type, selected?.type)];
  let idx = -1;
  for (let i = queue.length - 1; i >= 0; i--) {
    if (queue[i].type === type) {
      idx = i;
      break;
    }
  }
  if (idx >= 0) {
    const [removed] = queue.splice(idx, 1);
    state.playerEcon.credits += removed.costPaid;
  }
}

export function deployMcv(state: GameState, unit: Unit, cb?: SimCallbacks): boolean {
  if (unit.type !== 'mcv') return false;
  const tx = Math.floor(unit.x) - 1;
  const ty = Math.floor(unit.y) - 1;
  // Temporarily allow placing ConYard on any 2x2 rock/concrete without needing nearby building
  for (let y = ty; y < ty + 2; y++) {
    for (let x = tx; x < tx + 2; x++) {
      if (x < 0 || y < 0 || x >= state.mapWidth || y >= state.mapHeight) return false;
      const t = state.tiles[y * state.mapWidth + x];
      if (siteAt(state, x, y) || t.buildingId !== null || (t.terrain !== 'rock' && t.terrain !== 'concrete')) {
        pushAlert(state, 'MCV lze rozložit pouze na volné 2×2 skalní ploše!', 'warning', unit.x, unit.y);
        return false;
      }
    }
  }
  state.units = state.units.filter((u) => u.id !== unit.id);
  placeBuilding(state, 'conyard', tx, ty, unit.team, unit.house, true, cb);
  pushAlert(state, 'Nový Stavební dvůr byl rozložen!', 'success', tx + 1, ty + 1);
  return true;
}

export function selfDestructDevastator(state: GameState, unit: Unit, cb?: SimCallbacks): void {
  if (unit.type !== 'devastator') return;
  spawnExplosion(state, unit.x, unit.y, 2.8, 320, unit.team, cb);
  unit.hp = 0;
}

export function triggerSuperweapon(
  state: GameState,
  targetX: number,
  targetY: number,
  cb?: SimCallbacks
): boolean {
  const palace = state.buildings.find(
    (b) => b.team === 'player' && b.type === 'palace' && b.superweaponCooldown <= 0
  );
  if (!palace) return false;
  palace.superweaponCooldown = palace.superweaponMaxCooldown;
  state.superweaponTargetMode = false;
  state.markers.push({ x: targetX, y: targetY, kind: 'superweapon', age: 0, maxAge: 2.2 });

  if (state.playerHouse === 'atreides') {
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2;
      const fx = targetX + Math.cos(angle) * 1.1;
      const fy = targetY + Math.sin(angle) * 1.1;
      const f = spawnUnit(state, 'fremen', fx, fy, 'player', 'atreides');
      f.order = 'attack_move';
      f.targetX = targetX;
      f.targetY = targetY;
      spawnBurst(state, fx, fy, '#6fb0ff', 8, 'dust');
    }
    pushAlert(state, 'Oddíl Fremenů byl vysazen do boje!', 'success', targetX, targetY);
    cb?.onSound?.('ready');
  } else if (state.playerHouse === 'harkonnen') {
    // Launch Death Hand missile from Palace to target!
    const px = palace.tileX + palace.width * 0.5;
    const py = palace.tileY + palace.height * 0.5;
    const dx = targetX - px;
    const dy = targetY - py;
    const dist = Math.hypot(dx, dy) || 1;
    const speed = 13;
    state.projectiles.push({
      id: state.nextEntityId++,
      weapon: 'missile',
      team: 'player',
      house: 'harkonnen',
      x: px,
      y: py,
      startX: px,
      startY: py,
      targetX,
      targetY,
      targetEntityId: null,
      vx: (dx / dist) * speed,
      vy: (dy / dist) * speed,
      speed,
      age: 0,
      maxAge: dist / speed + 0.15,
    });
    // Mark as mega death-hand via special splash in missile handler (handled by huge distance/house or custom check)
    // Better: spawn 3 staggered Death Hand missiles for dramatic carpet strike!
    for (let i = 0; i < 3; i++) {
      const ox = targetX + (Math.random() - 0.5) * 3.0;
      const oy = targetY + (Math.random() - 0.5) * 3.0;
      const ddx = ox - px;
      const ddy = oy - py;
      const dd = Math.hypot(ddx, ddy) || 1;
      state.projectiles.push({
        id: state.nextEntityId++,
        weapon: 'plasma',
        team: 'player',
        house: 'harkonnen',
        x: px,
        y: py,
        startX: px,
        startY: py,
        targetX: ox,
        targetY: oy,
        targetEntityId: null,
        vx: (ddx / dd) * (12 + i * 1.1),
        vy: (ddy / dd) * (12 + i * 1.1),
        speed: 12 + i * 1.1,
        age: 0,
        maxAge: dd / (12 + i * 1.1),
      });
    }
    pushAlert(state, 'Balistická střela Death Hand odpálena!', 'danger', targetX, targetY);
    cb?.onSound?.('big_explosion');
  } else if (state.playerHouse === 'ordos') {
    const sx = palace.tileX + palace.width * 0.5;
    const sy = palace.tileY + palace.height + 0.8;
    const sab = spawnUnit(state, 'saboteur', sx, sy, 'player', 'ordos');
    sab.order = 'attack_move';
    sab.targetX = targetX;
    sab.targetY = targetY;
    pushAlert(state, 'Sabotér rodu Ordos vyráží k cíli!', 'success', sx, sy);
    cb?.onSound?.('ready');
  }
  return true;
}

export function sellBuilding(state: GameState, building: Building, cb?: SimCallbacks): void {
  if (building.team !== 'player') return;
  const def = BUILDINGS[building.type];
  const refund = Math.round(def.cost * 0.5 * (building.hp / building.maxHp));
  state.playerEcon.credits += refund;
  removeBuilding(state, building);
  pushAlert(state, `Budova ${def.name} prodána (+${refund} kr.).`, 'info');
  cb?.onSound?.('select');
}

function removeBuilding(state: GameState, b: Building): void {
  for (let y = b.tileY; y < b.tileY + b.height; y++) {
    for (let x = b.tileX; x < b.tileX + b.width; x++) {
      const tile = state.tiles[y * state.mapWidth + x];
      if (tile.buildingId === b.id) tile.buildingId = null;
    }
  }
  state.buildings = state.buildings.filter((item) => item.id !== b.id);
  state.fogDirty = true;
  state.minimapDirty = true;
  recalculateEconomy(state);
}

export function stepSimulation(state: GameState, rawDt: number, cb?: SimCallbacks): void {
  if (state.paused || state.status !== 'playing') return;
  const dt = Math.min(0.05, rawDt) * state.gameSpeed;
  state.time += dt;
  if (state.screenShake > 0) state.screenShake = Math.max(0, state.screenShake - dt * 20);

  // Smooth rolling credits display
  const diff = state.playerEcon.credits - state.playerEcon.displayCredits;
  if (Math.abs(diff) > 0.5) {
    state.playerEcon.displayCredits += diff * Math.min(1, dt * 10);
  } else {
    state.playerEcon.displayCredits = state.playerEcon.credits;
  }

  recalculateEconomy(state);
  updateProduction(state, dt, cb);
  updateBuildings(state, dt, cb);
  updateUnits(state, dt, cb);
  updateProjectiles(state, dt, cb);
  updateSandworms(state, dt, cb);
  updateParticlesAndDecals(state, dt);
  updateEnemyAI(state, dt);

  if (state.fogDirty || Math.floor((state.time - dt) * 4) !== Math.floor(state.time * 4)) {
    updateFogOfWar(state);
  }

  checkWinLoss(state, cb);
}

function distanceToSite(site: ConstructionSite, x: number, y: number) {
  const { width, height } = BUILDINGS[site.type];
  return Math.hypot(
    Math.max(0, site.tileX - x, x - site.tileX - width),
    Math.max(0, site.tileY - y, y - site.tileY - height),
  );
}

// A blocked center can send a worker to the far side of the building.
// Prefer the closest reachable edge, retrying if a new site cuts off the route.
function approachSite(state: GameState, u: Unit, site: ConstructionSite) {
  const { tileX, tileY } = site;
  const { width, height } = BUILDINGS[site.type];
  const options = [];
  for (let y = tileY - 1; y <= tileY + height; y++) {
    for (let x = tileX - 1; x <= tileX + width; x++) {
      if (!isTileWalkable(state, x, y, false)) continue;
      const cx = x + .5;
      const cy = y + .5;
      const occupied = state.units.some(
        (o) => o.id !== u.id && o.hp > 0 && Math.hypot(o.x - cx, o.y - cy) < 0.95
      );
      options.push({ x: cx, y: cy, distance: Math.hypot(cx - u.x, cy - u.y) + (occupied ? 2.5 : 0) });
    }
  }
  u.pathRecalcTimer = 1;
  for (const point of options.sort((a,b) => a.distance - b.distance)) {
    const path = findPath(state, u.x, u.y, point.x, point.y, false);
    const end = path[path.length - 1];
    if (end && distanceToSite(site, end.x, end.y) < 1) {
      u.path = path;
      return;
    }
  }
  u.path = [];
  u.order = 'idle';
  pushAlert(state, 'Stavitel nemá přístup ke staveništi.', 'warning', tileX, tileY);
}

export function siteStatus(state: GameState, site: ConstructionSite) {
  if (site.activeWorkers) return 'Staví se';
  const assigned = state.units.filter(u => u.team === 'player' && u.order === 'build' && u.buildOrders?.includes(site.id));
  if (!assigned.length) return 'Chybí stavitel';
  return assigned.some(u => u.buildOrders?.[0] === site.id) ? 'Na cestě' : 'Čeká';
}

function updateConstruction(state: GameState, dt: number, cb?: SimCallbacks) {
  const sites = state.playerEcon.buildingQueue;
  if (!sites.length) return;
  for (const site of sites) site.activeWorkers = 0;
  for (const u of state.units) {
    if (u.team !== 'player' || u.hp <= 0 || u.order !== 'build') continue;
    const site = sites.find(s => s.id === u.buildOrders?.[0]);
    if (!site) continue;
    const def = BUILDINGS[site.type];
    u.targetX = site.tileX + def.width / 2;
    u.targetY = site.tileY + def.height / 2;
    if (distanceToSite(site, u.x, u.y) <= 1.08) {
      u.path = [];
      u.angle = rotateTowards(u.angle, Math.atan2(u.targetY - u.y, u.targetX - u.x), 5 * dt);
      site.activeWorkers++;
    } else if (u.pathRecalcTimer <= 0) {
      approachSite(state, u, site);
    }
  }
  for (const site of [...sites]) {
    if (state.cheats.instantBuild) {
      site.progress = 1;
    } else {
      site.progress += dt * site.activeWorkers / site.totalTime;
    }
    if (site.progress < 1) continue;
    const selected = state.selectedSiteId === site.id;
    removeSite(state, site);
    const result = placeBuilding(state, site.type, site.tileX, site.tileY, 'player', state.playerHouse, false, cb);
    if (selected && result) result.selected = true;
  }
}

function updateProduction(state: GameState, dt: number, cb?: SimCallbacks): void {
  const econ = state.playerEcon;
  const lowPower = econ.powerProduced < econ.powerConsumed;
  const speedMult = state.cheats.instantBuild ? 40.0 : lowPower ? 0.5 : 1.0;

  updateConstruction(state, dt * speedMult, cb);

  for (const producer of Object.keys(econ.unitQueues) as Producer[]) {
    const queue = econ.unitQueues[producer];
    if (queue.length === 0) continue;
    const factories = state.buildings.filter((b) => b.team === 'player' && b.type === producer);
    if (factories.length === 0) continue;
    // Multiple factories speed up production slightly!
    const factoryBonus = 1 + (factories.length - 1) * 0.4;
    const item = queue[0];
    item.progress += (dt * speedMult * factoryBonus) / item.totalTime;
    if (item.progress >= 1) {
      queue.shift();
      const factory = factories.find(b => b.id === item.producerId) ?? factories[0];
      const uType = item.type as UnitType;
      const sx = factory.tileX + factory.width * 0.5;
      const sy = Math.min(state.mapHeight - 1.2, factory.tileY + factory.height + 0.7);
      const u = spawnUnit(state, uType, sx, sy, 'player', state.playerHouse);
      if (uType === 'harvester') {
        u.order = 'harvest';
      } else if (uType !== 'builder') {
        u.order = 'attack_move';
        u.targetX = factory.rallyX + (Math.random() - 0.5) * 1.4;
        u.targetY = factory.rallyY + (Math.random() - 0.5) * 1.4;
      }
      pushAlert(state, `Jednotka připravena: ${UNITS[uType].name}`, 'info', u.x, u.y);
      cb?.onSound?.('ready');
    }
  }
}

function updateBuildings(state: GameState, dt: number, cb?: SimCallbacks): void {
  const toDestroy: Building[] = [];

  for (const b of state.buildings) {
    if (b.hp <= 0) {
      toDestroy.push(b);
      continue;
    }

    b.animPhase += dt;
    const def = BUILDINGS[b.type];
    const econ = getEconomyForTeam(state, b.team);
    const lowPower = econ.powerProduced < econ.powerConsumed;

    // Repairing building
    if (b.repairing && b.hp < b.maxHp) {
      const repairRate = 28 * dt;
      const repairCost = repairRate * 0.35;
      if (econ.credits >= repairCost) {
        econ.credits -= repairCost;
        b.hp = Math.min(b.maxHp, b.hp + repairRate);
        if (b.hp >= b.maxHp) b.repairing = false;
      } else {
        b.repairing = false;
      }
    }

    // Palace superweapon cooldown
    if (b.type === 'palace' && b.superweaponCooldown > 0 && !lowPower) {
      const wasCooling = b.superweaponCooldown > 0;
      b.superweaponCooldown = Math.max(0, b.superweaponCooldown - dt);
      if (wasCooling && b.superweaponCooldown === 0 && b.team === 'player') {
        pushAlert(
          state,
          `Superzbraň připravena: ${HOUSES[state.playerHouse].superweaponName}!`,
          'success',
          b.tileX + 1.5,
          b.tileY + 1.5
        );
        cb?.onSound?.('ready');
      }
    }

    // Smoke when heavily damaged
    if (b.hp < b.maxHp * 0.45 && Math.random() < dt * 4) {
      state.particles.push({
        x: b.tileX + Math.random() * b.width,
        y: b.tileY + Math.random() * b.height,
        vx: (Math.random() - 0.5) * 0.3,
        vy: -0.6 - Math.random() * 0.4,
        size: 0.18,
        maxSize: 0.65,
        alpha: 0.7,
        color: b.hp < b.maxHp * 0.25 ? '#ff6a26' : '#4a4540',
        age: 0,
        maxAge: 1.1,
        kind: 'smoke',
      });
    }

    // Repair Pad heals nearby friendly damaged vehicles
    if (b.type === 'repair_pad' && !lowPower) {
      const cx = b.tileX + b.width * 0.5;
      const cy = b.tileY + b.height * 0.5;
      for (const u of state.units) {
        if (u.team !== b.team || UNITS[u.type].isInfantry || u.hp >= u.maxHp) continue;
        if (Math.hypot(u.x - cx, u.y - cy) < 2.2) {
          const heal = 35 * dt;
          const cost = heal * 0.25;
          if (econ.credits >= cost) {
            econ.credits -= cost;
            u.hp = Math.min(u.maxHp, u.hp + heal);
            if (Math.random() < dt * 8) {
              spawnBurst(state, u.x, u.y, '#70f5ff', 1, 'spark');
            }
          }
        }
      }
    }

    // Defensive turrets fire at enemies in range
    if (b.recoil > 0) b.recoil = Math.max(0, b.recoil - dt * 5);
    if (def.weapon) {
      if (b.cooldown > 0) b.cooldown -= dt;
      if (!def.requiresPowerToFire || !lowPower) {
        const wDef = WEAPONS[def.weapon];
        const cx = b.tileX + b.width * 0.5;
        const cy = b.tileY + b.height * 0.5;

        let bestTarget: { id: number; x: number; y: number } | null = null;
        let bestDist = wDef.range;
        for (const u of state.units) {
          if (!areHostile(state, b.team, u.team) || u.hp <= 0) continue;
          const d = Math.hypot(u.x - cx, u.y - cy);
          if (d <= bestDist) {
            bestDist = d;
            bestTarget = u;
          }
        }
        // Defensive turrets also fire at visible sandworms approaching the base!
        for (const worm of state.worms) {
          if (!isWormTargetable(worm)) continue;
          const d = Math.hypot(worm.x - cx, worm.y - cy);
          if (d <= bestDist && (!bestTarget || d + 0.6 < bestDist)) {
            bestDist = d;
            bestTarget = worm;
          }
        }
        if (bestTarget) {
          const desired = Math.atan2(bestTarget.y - cy, bestTarget.x - cx);
          b.turretAngle = rotateTowards(b.turretAngle, desired, 6.5 * dt);
          if (b.cooldown <= 0 && Math.abs(normalizeAngle(desired - b.turretAngle)) < 0.35) {
            const bursts = wDef.burst ?? 1;
            for (let i = 0; i < bursts; i++) {
              const spread = bursts > 1 ? (i - 0.5) * 0.24 : 0;
              const perpX = -Math.sin(b.turretAngle) * spread;
              const perpY = Math.cos(b.turretAngle) * spread;
              fireWeapon(
                state,
                def.weapon,
                b.team,
                b.house,
                cx + perpX,
                cy + perpY,
                bestTarget.x + (Math.random() - 0.5) * 0.15,
                bestTarget.y + (Math.random() - 0.5) * 0.15,
                bestTarget.id,
                cb
              );
            }
            b.cooldown = wDef.cooldown;
            b.recoil = 1;
          }
        }
      }
    }

    if (b.hp <= 0) toDestroy.push(b);
  }

  for (const b of toDestroy) {
    const cx = b.tileX + b.width * 0.5;
    const cy = b.tileY + b.height * 0.5;
    spawnExplosion(state, cx, cy, 2.0, 0, b.team, cb);
    if (b.team !== 'player') {
      state.stats.buildingsDestroyed++;
    } else {
      pushAlert(state, `Budova ${BUILDINGS[b.type].name} byla zničena!`, 'danger', cx, cy);
    }
    removeBuilding(state, b);
  }
}

function updateUnits(state: GameState, dt: number, cb?: SimCallbacks): void {
  const deadUnits: Unit[] = [];

  for (const u of state.units) {
    if (u.hp <= 0) {
      deadUnits.push(u);
      continue;
    }

    const def = UNITS[u.type];
    if (u.cooldown > 0) u.cooldown -= dt;
    if (u.recoil > 0) u.recoil = Math.max(0, u.recoil - dt * 5.5);
    if (u.pathRecalcTimer > 0) u.pathRecalcTimer -= dt;

    // Deviator mind-control timer countdown
    if (u.deviatedTimer > 0) {
      u.deviatedTimer -= dt;
      if (u.deviatedTimer <= 0) {
        u.team = u.originalTeam;
        u.house = u.originalHouse;
        u.selected = false;
        u.order = u.type === 'harvester' ? 'harvest' : 'idle';
        u.targetEntityId = null;
        u.path = [];
        u.waypoints = [];
        u.pathRecalcTimer = 0;
      }
    }

    // Harvester autonomous logic
    if (u.type === 'harvester') {
      updateHarvester(state, u, dt, cb);
    } else if (u.order === 'repair') {
      updateRepairOrder(state, u);
    } else {
      updateCombatUnit(state, u, dt, cb);
    }

    // Movement along path with smooth steering & unit separation
    moveUnit(state, u, dt);
  }

  for (const u of deadUnits) {
    const def = UNITS[u.type];
    spawnExplosion(state, u.x, u.y, def.isInfantry ? 0.5 : 1.15, 0, u.team, cb);
    if (u.originalTeam === 'player') {
      state.stats.unitsLost++;
    } else {
      state.stats.unitsDestroyed++;
    }
  }
  if (deadUnits.length > 0) {
    const deadIds = new Set(deadUnits.map((d) => d.id));
    state.units = state.units.filter((u) => !deadIds.has(u.id));
    state.fogDirty = true;
  }
}

function distToBuildingEdge(x: number, y: number, b: Building): number {
  const cx = Math.max(b.tileX, Math.min(b.tileX + b.width, x));
  const cy = Math.max(b.tileY, Math.min(b.tileY + b.height, y));
  return Math.hypot(x - cx, y - cy);
}

function findBestSpiceTile(
  state: GameState,
  u: Unit,
  avoidCurrentTarget: boolean
): { x: number; y: number } | null {
  const otherHarvesters = state.units.filter(
    (o) => o.id !== u.id && o.hp > 0 && o.type === 'harvester'
  );
  let bestX = -1;
  let bestY = -1;
  let bestScore = Infinity;

  for (let i = 0; i < state.tiles.length; i++) {
    const t = state.tiles[i];
    if (t.spice <= 0 || t.buildingId !== null) continue;
    const tx = t.x + 0.5;
    const ty = t.y + 0.5;
    let score = Math.hypot(tx - u.x, ty - u.y);
    if (t.terrain === 'spice_thick') score -= 0.6;
    if (avoidCurrentTarget && Math.hypot(tx - u.targetX, ty - u.targetY) < 1.65) {
      score += 14;
    }

    for (const other of otherHarvesters) {
      if (Math.hypot(other.x - tx, other.y - ty) < 1.45) {
        score += 11;
      } else if (
        other.order === 'harvest' &&
        Math.hypot(other.targetX - tx, other.targetY - ty) < 1.35
      ) {
        score += 6.5;
      }
    }

    if (score < bestScore) {
      bestScore = score;
      bestX = tx;
      bestY = ty;
    }
  }

  return bestX >= 0 ? { x: bestX, y: bestY } : null;
}

function findBestRefineryDock(
  state: GameState,
  u: Unit,
  refinery: Building,
  avoidCurrentTarget: boolean
): { x: number; y: number } {
  let bestX = refinery.tileX + 1.5;
  let bestY = Math.min(state.mapHeight - 0.8, refinery.tileY + refinery.height + 0.65);
  let bestScore = Infinity;

  const minX = Math.max(0, refinery.tileX - 1);
  const maxX = Math.min(state.mapWidth - 1, refinery.tileX + refinery.width);
  const minY = Math.max(0, refinery.tileY - 1);
  const maxY = Math.min(state.mapHeight - 1, refinery.tileY + refinery.height);

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      // Skip interior of the refinery itself and diagonal corners
      const insideX = x >= refinery.tileX && x < refinery.tileX + refinery.width;
      const insideY = y >= refinery.tileY && y < refinery.tileY + refinery.height;
      if (insideX && insideY) continue;
      if (!insideX && !insideY) continue;
      if (!isTileWalkable(state, x, y, false)) continue;

      const cx = x + 0.5;
      const cy = y + 0.5;
      let score = Math.hypot(cx - u.x, cy - u.y);
      // Slight preference for the bottom docking ramp when free
      if (y === refinery.tileY + refinery.height) score -= 0.8;
      if (avoidCurrentTarget && Math.hypot(cx - u.targetX, cy - u.targetY) < 1.2) {
        score += 8;
      }

      for (const other of state.units) {
        if (other.id === u.id || other.hp <= 0) continue;
        if (Math.hypot(other.x - cx, other.y - cy) < 1.35) {
          score += 9;
        } else if (
          other.type === 'harvester' &&
          other.order === 'return_spice' &&
          Math.hypot(other.targetX - cx, other.targetY - cy) < 1.1
        ) {
          score += 4.5;
        }
      }

      if (score < bestScore) {
        bestScore = score;
        bestX = cx;
        bestY = cy;
      }
    }
  }

  return { x: bestX, y: bestY };
}

function updateHarvester(state: GameState, u: Unit, dt: number, cb?: SimCallbacks): void {
  const capacity = UNITS.harvester.harvesterCapacity ?? 700;
  const w = state.mapWidth;
  const tx = Math.max(0, Math.min(w - 1, Math.floor(u.x)));
  const ty = Math.max(0, Math.min(state.mapHeight - 1, Math.floor(u.y)));
  const tile = state.tiles[ty * w + tx];

  if (u.order === 'move') {
    if (u.path.length === 0) {
      if (Math.hypot(u.targetX - u.x, u.targetY - u.y) > 0.8 && u.pathRecalcTimer <= 0) {
        u.path = findPath(state, u.x, u.y, u.targetX, u.targetY, false, null, u.id);
        u.pathRecalcTimer = 1.0;
      } else if (tile.spice > 0 && (tile.terrain === 'spice_thin' || tile.terrain === 'spice_thick')) {
        u.order = 'harvest';
      }
    }
    return;
  }

  if (u.order === 'harvest' || u.order === 'idle') {
    if (u.spiceLoad >= capacity) {
      u.order = 'return_spice';
      u.path = [];
      u.stuckTimer = 0;
      u.pathRecalcTimer = 0;
      return;
    }

    // Standing on spice? Harvest!
    if (tile.spice > 0 && (tile.terrain === 'spice_thin' || tile.terrain === 'spice_thick')) {
      u.path = [];
      u.stuckTimer = 0;
      u.harvestTimer += dt;
      const take = Math.min(tile.spice, 52 * dt, capacity - u.spiceLoad);
      tile.spice -= take * 0.45;
      u.spiceLoad += take;

      if (Math.random() < dt * 7) {
        state.particles.push({
          x: u.x + (Math.random() - 0.5) * 0.5,
          y: u.y + (Math.random() - 0.5) * 0.5,
          vx: (Math.random() - 0.5) * 0.6,
          vy: -0.7 - Math.random() * 0.5,
          size: 0.14,
          maxSize: 0.25,
          alpha: 0.9,
          color: '#ff8a24',
          age: 0,
          maxAge: 0.5,
          kind: 'spice',
        });
      }

      if (tile.spice <= 0.5) {
        tile.spice = 0;
        tile.terrain = 'sand';
        state.minimapDirty = true;
        state.terrainDirtyTiles.push({ x: tx, y: ty });
      } else if (tile.spice < 45 && tile.terrain === 'spice_thick') {
        tile.terrain = 'spice_thin';
        state.minimapDirty = true;
        state.terrainDirtyTiles.push({ x: tx, y: ty });
      }
      return;
    }

    // If our chosen spice tile is already occupied right in front of us or we are stuck, pick another tile!
    const targetOccupied =
      u.path.length > 0 &&
      Math.hypot(u.targetX - u.x, u.targetY - u.y) < 2.6 &&
      state.units.some(
        (o) =>
          o.id !== u.id &&
          o.hp > 0 &&
          o.type === 'harvester' &&
          Math.hypot(o.x - u.targetX, o.y - u.targetY) < 0.95
      );

    if (u.stuckTimer > 3.2 && u.spiceLoad >= 120) {
      u.order = 'return_spice';
      u.path = [];
      u.stuckTimer = 0;
      u.pathRecalcTimer = 0;
      return;
    }

    if ((targetOccupied || u.stuckTimer > 1.0) && u.pathRecalcTimer <= 0) {
      u.path = [];
    }

    // Find best unoccupied spice tile if no path
    if (u.path.length === 0 && u.pathRecalcTimer <= 0) {
      const best = findBestSpiceTile(state, u, u.stuckTimer > 0.9 || targetOccupied);
      if (best) {
        u.targetX = best.x;
        u.targetY = best.y;
        u.path = findPath(state, u.x, u.y, best.x, best.y, false, null, u.id);
        u.pathRecalcTimer = 1.0;
      } else if (u.spiceLoad > 0) {
        u.order = 'return_spice';
      }
    }
  } else if (u.order === 'return_spice') {
    const refineries = state.buildings.filter((b) => b.team === u.team && b.type === 'refinery');
    if (refineries.length === 0) {
      u.order = 'idle';
      return;
    }
    let nearest = refineries[0];
    let bestScore = Infinity;
    for (const r of refineries) {
      let score = distToBuildingEdge(u.x, u.y, r);
      for (const other of state.units) {
        if (other.id !== u.id && other.team === u.team && other.type === 'harvester' && other.order === 'return_spice') {
          if (distToBuildingEdge(other.x, other.y, r) < 2.5) score += 3.5;
        }
      }
      if (score < bestScore) {
        bestScore = score;
        nearest = r;
      }
    }

    if (distToBuildingEdge(u.x, u.y, nearest) <= 1.25) {
      u.path = [];
      u.stuckTimer = 0;
      const econ = getEconomyForTeam(state, u.team);
      const unload = Math.min(u.spiceLoad, 240 * dt);
      u.spiceLoad -= unload;
      const headroom = Math.max(0, econ.spiceCapacity - econ.credits);
      const gained = Math.min(unload, headroom);
      econ.credits += gained;
      if (u.team === 'player') {
        state.stats.spiceHarvested += gained;
        if (headroom <= 1 && unload > 0) {
          pushAlert(state, 'Sklady koření jsou plné! Postavte Silo na koření.', 'warning');
          cb?.onSound?.('alert');
        }
      }
      if (u.spiceLoad <= 1) {
        u.spiceLoad = 0;
        u.order = 'harvest';
        u.pathRecalcTimer = 0;
      }
    } else {
      const dockOccupied =
        u.path.length > 0 &&
        Math.hypot(u.targetX - u.x, u.targetY - u.y) < 2.4 &&
        state.units.some(
          (o) => o.id !== u.id && o.hp > 0 && Math.hypot(o.x - u.targetX, o.y - u.targetY) < 0.95
        );
      if ((dockOccupied || u.stuckTimer > 1.0) && u.pathRecalcTimer <= 0) {
        u.path = [];
      }
      if (u.path.length === 0 && u.pathRecalcTimer <= 0) {
        const dock = findBestRefineryDock(state, u, nearest, u.stuckTimer > 0.9 || dockOccupied);
        u.targetX = dock.x;
        u.targetY = dock.y;
        u.path = findPath(state, u.x, u.y, dock.x, dock.y, false, null, u.id);
        u.pathRecalcTimer = 1.0;
      }
    }
  }
}

function updateRepairOrder(state: GameState, u: Unit): void {
  const pad = state.buildings.find((b) => b.team === u.team && b.type === 'repair_pad');
  if (!pad || u.hp >= u.maxHp) {
    u.order = 'idle';
    return;
  }
  const cx = pad.tileX + pad.width * 0.5;
  const cy = Math.min(state.mapHeight - 0.8, pad.tileY + pad.height + 0.5);
  if (Math.hypot(u.x - cx, u.y - cy) > 1.5 && u.path.length === 0 && u.pathRecalcTimer <= 0) {
    u.path = findPath(state, u.x, u.y, cx, cy, false);
    u.pathRecalcTimer = 1.2;
  }
}

function isWormTargetable(w: Sandworm): boolean {
  return w.hp > 0 && w.state !== 'retreating';
}

function findEntityById(
  state: GameState,
  id: number | null
):
  | { kind: 'unit'; entity: Unit; x: number; y: number; team: Team }
  | { kind: 'building'; entity: Building; x: number; y: number; team: Team }
  | { kind: 'worm'; entity: Sandworm; x: number; y: number; team: 'neutral' }
  | null {
  if (id === null) return null;
  const u = state.units.find((item) => item.id === id && item.hp > 0);
  if (u) return { kind: 'unit', entity: u, x: u.x, y: u.y, team: u.team };
  const b = state.buildings.find((item) => item.id === id && item.hp > 0);
  if (b) {
    return {
      kind: 'building',
      entity: b,
      x: b.tileX + b.width * 0.5,
      y: b.tileY + b.height * 0.5,
      team: b.team,
    };
  }
  const w = state.worms.find((item) => item.id === id && isWormTargetable(item));
  if (w) {
    return { kind: 'worm', entity: w, x: w.x, y: w.y, team: 'neutral' };
  }
  return null;
}

function findNearestEnemyForUnit(
  state: GameState,
  u: Unit,
  searchRange: number
): { id: number; x: number; y: number; dist: number; isBuilding: boolean } | null {
  let best: { id: number; x: number; y: number; dist: number; isBuilding: boolean } | null = null;

  // Saboteur prioritizes enemy buildings
  if (u.type !== 'saboteur') {
    for (const other of state.units) {
      if (!areHostile(state, u.team, other.team) || other.hp <= 0) continue;
      if (other.stealth && Math.hypot(other.x - u.x, other.y - u.y) > 2.6) continue;
      const d = Math.hypot(other.x - u.x, other.y - u.y);
      if (d <= searchRange && (!best || d < best.dist)) {
        best = { id: other.id, x: other.x, y: other.y, dist: d, isBuilding: false };
      }
    }
    // All armed units also engage sandworms in range!
    for (const w of state.worms) {
      if (!isWormTargetable(w)) continue;
      const d = Math.hypot(w.x - u.x, w.y - u.y);
      const score = d + 0.9;
      if (d <= searchRange && (!best || score < best.dist)) {
        best = { id: w.id, x: w.x, y: w.y, dist: d, isBuilding: false };
      }
    }
  }

  for (const b of state.buildings) {
    if (!areHostile(state, u.team, b.team) || b.hp <= 0) continue;
    const bx = b.tileX + b.width * 0.5;
    const by = b.tileY + b.height * 0.5;
    const d = distToBuildingEdge(u.x, u.y, b);
    // Slightly prefer combat units over buildings unless closer or saboteur
    const score = u.type === 'saboteur' ? d * 0.5 : d + 0.8;
    if (d <= searchRange && (!best || score < best.dist)) {
      best = { id: b.id, x: bx, y: by, dist: d, isBuilding: true };
    }
  }

  return best;
}

function distanceToTarget(
  u: Unit,
  target: NonNullable<ReturnType<typeof findEntityById>>
): number {
  if (target.kind === 'building') {
    return distToBuildingEdge(u.x, u.y, target.entity);
  }
  return Math.hypot(target.x - u.x, target.y - u.y);
}

function updateCombatUnit(state: GameState, u: Unit, dt: number, cb?: SimCallbacks): void {
  const def = UNITS[u.type];
  if (!def.weapon) {
    if (u.type === 'builder' && (u.order === 'move' || u.order === 'attack_move') &&
        Math.hypot(u.targetX - u.x, u.targetY - u.y) <= .8) {
      const next = u.waypoints.shift();
      u.path = [];
      if (!next) { u.order = 'idle'; return; }
      u.targetX = next.x;
      u.targetY = next.y;
      u.pathRecalcTimer = 0;
    }
    if (u.order === 'move' && u.path.length === 0 && Math.hypot(u.targetX - u.x, u.targetY - u.y) > 0.8 && u.pathRecalcTimer <= 0) {
      u.path = findPath(state, u.x, u.y, u.targetX, u.targetY, !!def.isInfantry);
      u.pathRecalcTimer = 1.0;
    }
    return;
  }

  const wDef = WEAPONS[def.weapon];
  const hadTarget = u.targetEntityId !== null;
  let target = findEntityById(state, u.targetEntityId);
  if (target && target.team !== 'neutral' && !areHostile(state, u.team, target.team)) {
    u.targetEntityId = null;
    target = null;
  }
  // Target was just destroyed -> allow immediate resumption of advance without waiting on cooldown
  if (hadTarget && !target) {
    u.targetEntityId = null;
    u.pathRecalcTimer = 0;
  }

  // If advancing on a target that's still out of weapon range during attack_move, switch to any closer threat ALREADY in range!
  if (target && u.order === 'attack_move' && distanceToTarget(u, target) > wDef.range) {
    const inRange = findNearestEnemyForUnit(state, u, wDef.range);
    if (inRange && inRange.id !== target.entity.id) {
      u.targetEntityId = inRange.id;
      target = findEntityById(state, inRange.id);
    }
  }

  // Acquire target automatically if idle, guard, or attack-moving
  if (!target && (u.order === 'idle' || u.order === 'guard' || u.order === 'attack_move')) {
    const aquireRange = Math.max(wDef.range + 3.0, def.sight);
    const found = findNearestEnemyForUnit(state, u, aquireRange);
    if (found) {
      u.targetEntityId = found.id;
      target = findEntityById(state, found.id);
    }
  }

  // Smart advance on plain right-click 'move': if an enemy enters effective weapon range AHEAD of our travel vector,
  // stop at weapon range, destroy it, and then resume advancing! Retreating away (enemy behind us) never stops!
  if (!target && u.order === 'move' && u.type !== 'saboteur') {
    const destDx = u.targetX - u.x;
    const destDy = u.targetY - u.y;
    const destDist = Math.hypot(destDx, destDy);
    if (destDist > 0.8) {
      const found = findNearestEnemyForUnit(state, u, wDef.range);
      if (found) {
        const toEnemyX = found.x - u.x;
        const toEnemyY = found.y - u.y;
        const eDist = Math.hypot(toEnemyX, toEnemyY) || 1;
        const forwardDot = (toEnemyX * destDx + toEnemyY * destDy) / (eDist * destDist);
        if (forwardDot > 0.25) {
          u.targetEntityId = found.id;
          target = findEntityById(state, found.id);
        }
      }
    }
  }

  if (target) {
    const dist = distanceToTarget(u, target);

    if (dist <= wDef.range) {
      // Saboteur detonates on contact!
      if (u.type === 'saboteur') {
        spawnExplosion(state, target.x, target.y, 2.0, wDef.damage, u.team, cb);
        u.hp = 0;
        return;
      }

      // Stop cleanly at effective weapon range until target is destroyed!
      u.path = [];

      const aimAngle = Math.atan2(target.y - u.y, target.x - u.x);
      if (def.hasTurret) {
        u.turretAngle = rotateTowards(u.turretAngle, aimAngle, 6.5 * dt);
      } else {
        u.angle = rotateTowards(u.angle, aimAngle, def.turnSpeed * dt);
        u.turretAngle = u.angle;
      }

      const facingAngle = def.hasTurret ? u.turretAngle : u.angle;
      if (u.cooldown <= 0 && Math.abs(normalizeAngle(aimAngle - facingAngle)) < 0.35) {
        const bursts = wDef.burst ?? 1;
        for (let i = 0; i < bursts; i++) {
          const spread = bursts > 1 ? (i - 0.5) * 0.25 : 0;
          const perpX = -Math.sin(facingAngle) * spread;
          const perpY = Math.cos(facingAngle) * spread;
          fireWeapon(
            state,
            def.weapon,
            u.team,
            u.house,
            u.x + Math.cos(facingAngle) * 0.35 + perpX,
            u.y + Math.sin(facingAngle) * 0.35 + perpY,
            target.x + (Math.random() - 0.5) * 0.2,
            target.y + (Math.random() - 0.5) * 0.2,
            target.entity.id,
            cb
          );
        }
        u.cooldown = wDef.cooldown;
        u.recoil = 1;
      }
      return;
    } else if (
      u.order === 'attack' ||
      u.order === 'attack_move' ||
      ((u.order === 'idle' || u.order === 'guard') && dist <= Math.max(wDef.range + 4.5, def.sight + 2.5))
    ) {
      // Actively close in to effective weapon range (and stop once dist <= wDef.range)
      if (u.pathRecalcTimer <= 0 || u.path.length === 0) {
        u.path = findPath(
          state,
          u.x,
          u.y,
          target.x,
          target.y,
          !!def.isInfantry,
          target.kind === 'building' ? target.entity.id : null
        );
        u.pathRecalcTimer = 0.75;
      }
      return;
    } else {
      // Target moved out of pursuit / weapon range
      u.targetEntityId = null;
      target = null;
      if (u.order === 'idle' || u.order === 'guard') u.path = [];
    }
  } else if (u.order === 'attack') {
    u.order = 'idle';
  }

  // Continue moving to destination for move or attack_move
  if ((u.order === 'move' || u.order === 'attack_move') && Math.hypot(u.targetX - u.x, u.targetY - u.y) > 0.7) {
    if (u.path.length === 0 && u.pathRecalcTimer <= 0) {
      u.path = findPath(state, u.x, u.y, u.targetX, u.targetY, !!def.isInfantry);
      u.pathRecalcTimer = 1.0;
    }
  } else if (u.order === 'move' || u.order === 'attack_move') {
    if (u.waypoints.length > 0) {
      const nextWp = u.waypoints.shift()!;
      u.order = nextWp.attackMove ? 'attack_move' : 'move';
      u.targetX = nextWp.x;
      u.targetY = nextWp.y;
      u.path = findPath(state, u.x, u.y, nextWp.x, nextWp.y, !!def.isInfantry);
      u.pathRecalcTimer = 0.8;
    } else {
      u.path = [];
      u.order = 'idle';
    }
  }
}

function moveUnit(state: GameState, u: Unit, dt: number): void {
  const def = UNITS[u.type];
  let desiredVx = 0;
  let desiredVy = 0;

  if (u.path.length > 0) {
    const wp = u.path[0];
    const dx = wp.x - u.x;
    const dy = wp.y - u.y;
    const dist = Math.hypot(dx, dy);
    const popDist = u.path.length > 1 ? 0.42 : 0.28;
    const crowdedIntermediate =
      u.path.length > 1 &&
      dist < 0.88 &&
      state.units.some((o) => o.id !== u.id && o.hp > 0 && Math.hypot(o.x - wp.x, o.y - wp.y) < 0.68);
    if (dist < popDist || crowdedIntermediate) {
      u.path.shift();
    } else {
      const tile = state.tiles[Math.floor(u.y) * state.mapWidth + Math.floor(u.x)];
      const terrainMult = tile ? getTerrainSpeedMultiplier(tile.terrain, !!def.isInfantry) : 1;
      const spd = def.speed * terrainMult;
      const targetAngle = Math.atan2(dy, dx);
      u.angle = rotateTowards(u.angle, targetAngle, def.turnSpeed * dt);
      if (!def.hasTurret || u.targetEntityId === null) {
        u.turretAngle = rotateTowards(u.turretAngle, u.angle, 4.5 * dt);
      }
      const alignFactor = Math.max(0.25, Math.cos(normalizeAngle(targetAngle - u.angle)));
      desiredVx = (dx / dist) * spd * alignFactor;
      desiredVy = (dy / dist) * spd * alignFactor;
    }
  }

  const desiredSpeed = Math.hypot(desiredVx, desiredVy);
  const vxDir = desiredSpeed > 0.05 ? desiredVx / desiredSpeed : 0;
  const vyDir = desiredSpeed > 0.05 ? desiredVy / desiredSpeed : 0;
  const isActivelyHarvesting = u.type === 'harvester' && u.order === 'harvest' && u.path.length === 0;

  // Soft separation + right-hand tangential passing so units/harvesters never deadlock head-on
  let sepX = 0;
  let sepY = 0;
  for (const other of state.units) {
    if (other.id === u.id || other.hp <= 0) continue;
    let dx = u.x - other.x;
    let dy = u.y - other.y;
    const minDist = def.radius + UNITS[other.type].radius + 0.08;
    const extraLookahead = u.type === 'harvester' || u.stuckTimer > 0.35 ? 0.65 : 0.2;
    const avoidDist = desiredSpeed > 0.15 ? minDist + extraLookahead : minDist;
    const d2 = dx * dx + dy * dy;
    if (d2 >= avoidDist * avoidDist) continue;

    let d: number;
    if (d2 < 0.0001) {
      const a = ((u.id * 2.399963) % (Math.PI * 2));
      dx = Math.cos(a) * 0.05;
      dy = Math.sin(a) * 0.05;
      d = 0.05;
    } else {
      d = Math.sqrt(d2);
    }

    // Radial separation when overlapping personal space
    if (d < minDist) {
      const push = (minDist - d) / minDist;
      let sepWeight = 2.1;
      if (isActivelyHarvesting) {
        sepWeight = 0.3;
      } else if (u.team === other.team && (u.stuckTimer > 1.1 || other.stuckTimer > 1.1)) {
        sepWeight = 0.35;
      }
      sepX += (dx / d) * push * sepWeight;
      sepY += (dy / d) * push * sepWeight;
    }

    // Right-hand tangential passing when another unit ahead is stationary, opposing, or jamming us
    if (desiredSpeed > 0.15) {
      const toX = -dx / d;
      const toY = -dy / d;
      const aheadDot = toX * vxDir + toY * vyDir;
      const otherSpd = Math.hypot(other.vx, other.vy);
      const sameHeading = otherSpd > 0.45 && (other.vx * vxDir + other.vy * vyDir) / otherSpd > 0.55;
      const shouldPass =
        aheadDot > 0.15 &&
        (!sameHeading || d < minDist * 1.05 || u.stuckTimer > 0.35);
      if (shouldPass) {
        const prox = (avoidDist - d) / avoidDist;
        let tanX = -toY;
        let tanY = toX;
        // If right-hand sidestep is blocked by building/mountain, steer left instead
        const probeX = Math.floor(u.x + tanX * 0.75);
        const probeY = Math.floor(u.y + tanY * 0.75);
        if (!isTileWalkable(state, probeX, probeY, !!def.isInfantry)) {
          tanX = toY;
          tanY = -toX;
        }
        const boost = u.stuckTimer > 0.7 ? 1.45 : u.type === 'harvester' ? 1.0 : 0.75;
        const steer = prox * (0.4 + aheadDot) * def.speed * boost;
        sepX += tanX * steer;
        sepY += tanY * steer;
      }
    }
  }

  const sepMag = Math.hypot(sepX, sepY);
  const maxSep = def.speed * 1.45;
  if (sepMag > maxSep) {
    sepX = (sepX / sepMag) * maxSep;
    sepY = (sepY / sepMag) * maxSep;
  }

  const prevX = u.x;
  const prevY = u.y;
  const nextX = Math.max(0.5, Math.min(state.mapWidth - 0.5, u.x + (desiredVx + sepX) * dt));
  const nextY = Math.max(0.5, Math.min(state.mapHeight - 0.5, u.y + (desiredVy + sepY) * dt));

  const nextTile = state.tiles[Math.floor(nextY) * state.mapWidth + Math.floor(nextX)];
  const blocked =
    !nextTile ||
    nextTile.buildingId !== null ||
    (!def.isInfantry && nextTile.terrain === 'mountain');

  if (!blocked) {
    u.vx = (nextX - u.x) / Math.max(0.001, dt);
    u.vy = (nextY - u.y) / Math.max(0.001, dt);
    u.x = nextX;
    u.y = nextY;
  } else {
    // Try sliding on one axis
    const txTile = state.tiles[Math.floor(u.y) * state.mapWidth + Math.floor(nextX)];
    const tyTile = state.tiles[Math.floor(nextY) * state.mapWidth + Math.floor(u.x)];
    if (txTile && txTile.buildingId === null && (def.isInfantry || txTile.terrain !== 'mountain')) {
      u.x = nextX;
    } else if (tyTile && tyTile.buildingId === null && (def.isInfantry || tyTile.terrain !== 'mountain')) {
      u.y = nextY;
    }
  }

  // Stuck detection & automatic unit-aware repath recovery
  const actualMove = Math.hypot(u.x - prevX, u.y - prevY);
  if (desiredSpeed > 0.35 && actualMove < desiredSpeed * dt * 0.32) {
    u.stuckTimer = Math.min(6, u.stuckTimer + dt);
  } else {
    u.stuckTimer = Math.max(0, u.stuckTimer - dt * 1.8);
  }
  u.lastPosX = u.x;
  u.lastPosY = u.y;

  if (
    u.type !== 'harvester' &&
    u.order !== 'build' &&
    u.stuckTimer > 1.4 &&
    u.path.length > 0 &&
    u.pathRecalcTimer <= 0
  ) {
    u.path = findPath(state, u.x, u.y, u.targetX, u.targetY, !!def.isInfantry, null, u.id);
    u.pathRecalcTimer = 1.2;
  }

  // Tank tracks & sand dust particles when moving on sand
  const movedSpeed = Math.hypot(desiredVx, desiredVy);
  if (!def.isInfantry && movedSpeed > 0.4) {
    u.trackTimer += dt * movedSpeed;
    if (u.trackTimer > 0.55) {
      u.trackTimer = 0;
      const curTile = state.tiles[Math.floor(u.y) * state.mapWidth + Math.floor(u.x)];
      if (curTile && (curTile.terrain === 'sand' || curTile.terrain === 'dunes' || curTile.terrain === 'spice_thin' || curTile.terrain === 'spice_thick')) {
        state.decals.push({
          x: u.x,
          y: u.y,
          angle: u.angle,
          kind: 'track',
          age: 0,
          maxAge: 14,
          size: def.radius * 1.4,
        });
        state.particles.push({
          x: u.x - Math.cos(u.angle) * 0.3,
          y: u.y - Math.sin(u.angle) * 0.3,
          vx: (Math.random() - 0.5) * 0.3,
          vy: (Math.random() - 0.5) * 0.3,
          size: 0.14,
          maxSize: 0.42,
          alpha: 0.45,
          color: '#d9b478',
          age: 0,
          maxAge: 0.65,
          kind: 'dust',
        });
      }
    }
  }
}

function fireWeapon(
  state: GameState,
  weapon: WeaponType,
  team: Team,
  house: HouseId,
  x: number,
  y: number,
  targetX: number,
  targetY: number,
  targetEntityId: number | null,
  cb?: SimCallbacks
): void {
  const wDef = WEAPONS[weapon];
  let tx = targetX;
  let ty = targetY;
  if (wDef.inaccuracy) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * wDef.inaccuracy;
    tx += Math.cos(a) * r;
    ty += Math.sin(a) * r;
  }
  const dx = tx - x;
  const dy = ty - y;
  const dist = Math.hypot(dx, dy) || 0.1;
  const maxAge = wDef.lineEffect
    ? (wDef.range + 0.65) / wDef.projectileSpeed
    : Math.min(3.5, dist / wDef.projectileSpeed + 0.25);

  const proj: Projectile = {
    id: state.nextEntityId++,
    weapon,
    team,
    house,
    x,
    y,
    startX: x,
    startY: y,
    targetX: tx,
    targetY: ty,
    targetEntityId,
    vx: (dx / dist) * wDef.projectileSpeed,
    vy: (dy / dist) * wDef.projectileSpeed,
    speed: wDef.projectileSpeed,
    age: 0,
    maxAge,
    hitIds: wDef.lineEffect ? new Set<number>() : undefined,
  };
  state.projectiles.push(proj);

  // Muzzle flash particle
  state.particles.push({
    x,
    y,
    vx: 0,
    vy: 0,
    size: 0.22,
    maxSize: 0.4,
    alpha: 0.95,
    color: wDef.color,
    age: 0,
    maxAge: 0.12,
    kind: 'spark',
  });

  cb?.onSound?.(wDef.sound);
}

function updateProjectiles(state: GameState, dt: number, cb?: SimCallbacks): void {
  const active: Projectile[] = [];

  for (const p of state.projectiles) {
    const wDef = WEAPONS[p.weapon];
    p.age += dt;

    // Homing missiles gently track moving target
    if (wDef.homing && p.targetEntityId !== null) {
      const target = findEntityById(state, p.targetEntityId);
      if (target) {
        p.targetX = target.x;
        p.targetY = target.y;
        const dx = target.x - p.x;
        const dy = target.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        p.vx = (dx / d) * p.speed;
        p.vy = (dy / d) * p.speed;
      }
    }

    p.x += p.vx * dt;
    p.y += p.vy * dt;

    // Smoke trail for missiles & plasma
    if (
      (p.weapon === 'missile' ||
        p.weapon === 'rocket' ||
        p.weapon === 'quad_rocket' ||
        p.weapon === 'fremen_rocket' ||
        p.weapon === 'turret_rocket' ||
        p.weapon === 'deviator_gas') &&
      Math.random() < dt * 28
    ) {
      state.particles.push({
        x: p.x,
        y: p.y,
        vx: (Math.random() - 0.5) * 0.3,
        vy: (Math.random() - 0.5) * 0.3,
        size: 0.14,
        maxSize: 0.38,
        alpha: 0.65,
        color: p.weapon === 'deviator_gas' ? '#66ff88' : '#d8cfc4',
        age: 0,
        maxAge: 0.45,
        kind: 'smoke',
      });
    }

    // Sonic Tank wave pierces through all enemies along its line!
    if (wDef.lineEffect && p.hitIds) {
      if (Math.random() < dt * 30) {
        state.particles.push({
          x: p.x,
          y: p.y,
          vx: 0,
          vy: 0,
          size: 0.25,
          maxSize: 0.95,
          alpha: 0.8,
          color: '#5ef2ff',
          age: 0,
          maxAge: 0.28,
          kind: 'sonic',
        });
      }
      for (const u of state.units) {
        if (!areHostile(state, p.team, u.team) || u.hp <= 0 || p.hitIds.has(u.id)) continue;
        if (Math.hypot(u.x - p.x, u.y - p.y) < 0.85) {
          p.hitIds.add(u.id);
          applyDamageToUnit(state, u, wDef.damage * wDef.damageVs[UNITS[u.type].armor], p.team);
        }
      }
      for (const b of state.buildings) {
        if (!areHostile(state, p.team, b.team) || b.hp <= 0 || p.hitIds.has(b.id)) continue;
        const bx = b.tileX + b.width * 0.5;
        const by = b.tileY + b.height * 0.5;
        if (Math.hypot(bx - p.x, by - p.y) < Math.max(b.width, b.height) * 0.65) {
          p.hitIds.add(b.id);
          applyDamageToBuilding(state, b, wDef.damage * wDef.damageVs.structure, p.team);
        }
      }
      for (const worm of state.worms) {
        if (!isWormTargetable(worm) || p.hitIds.has(worm.id)) continue;
        if (Math.hypot(worm.x - p.x, worm.y - p.y) < 1.15) {
          p.hitIds.add(worm.id);
          applyDamageToWorm(state, worm, wDef.damage * wDef.damageVs.heavy, p.startX, p.startY, cb);
        }
      }
      if (p.age < p.maxAge) active.push(p);
      continue;
    }

    const distToTarget = Math.hypot(p.targetX - p.x, p.targetY - p.y);
    if (distToTarget < 0.45 || p.age >= p.maxAge) {
      detonateProjectile(state, p, cb);
    } else {
      active.push(p);
    }
  }

  state.projectiles = active;
}

function detonateProjectile(state: GameState, p: Projectile, cb?: SimCallbacks): void {
  const wDef = WEAPONS[p.weapon];
  const radius = Math.max(0.65, wDef.splashRadius);

  // Deviator nerve-gas converts enemy vehicles (and still stings sandworms!)
  if (wDef.deviateDuration) {
    spawnBurst(state, p.x, p.y, '#5cff7a', 12, 'gas');
    for (const worm of state.worms) {
      if (isWormTargetable(worm) && Math.hypot(worm.x - p.x, worm.y - p.y) <= radius + 0.9) {
        applyDamageToWorm(state, worm, wDef.damage, p.startX, p.startY, cb);
      }
    }
    for (const u of state.units) {
      if (!areHostile(state, p.team, u.team) || u.hp <= 0 || UNITS[u.type].isInfantry) continue;
      if (Math.hypot(u.x - p.x, u.y - p.y) <= radius + 0.4) {
        applyDamageToUnit(state, u, wDef.damage * wDef.damageVs[UNITS[u.type].armor], p.team);
        if (u.hp <= 0) continue;
        u.team = p.team;
        u.house = p.house;
        u.deviatedTimer = wDef.deviateDuration;
        u.targetEntityId = null;
        u.path = [];
        u.waypoints = [];
        u.pathRecalcTimer = 0;
        u.order = u.type === 'harvester' ? 'harvest' : 'idle';
        if (p.team === 'player') {
          pushAlert(state, `Jednotka ${UNITS[u.type].name} převedena na naši stranu!`, 'success', u.x, u.y);
        }
      }
    }
    return;
  }

  // Damage sandworms if shot nearby!
  for (const worm of state.worms) {
    if (isWormTargetable(worm) && Math.hypot(worm.x - p.x, worm.y - p.y) < radius + 1.0) {
      applyDamageToWorm(state, worm, wDef.damage * wDef.damageVs.heavy, p.startX, p.startY, cb);
    }
  }

  for (const u of state.units) {
    if (u.hp <= 0) continue;
    const d = Math.hypot(u.x - p.x, u.y - p.y);
    if (d <= radius + UNITS[u.type].radius) {
      const friendly = !areHostile(state, p.team, u.team);
      // Friendly fire reduced on splash, direct hit only damages hostiles
      if (friendly && wDef.splashRadius <= 0.6) continue;
      const falloff = d <= 0.5 ? 1 : Math.max(0.35, 1 - d / (radius + 0.6));
      const mult = wDef.damageVs[UNITS[u.type].armor] * (friendly ? 0.2 : 1);
      applyDamageToUnit(state, u, wDef.damage * mult * falloff, p.team);
    }
  }

  for (const b of state.buildings) {
    if (b.hp <= 0) continue;
    const bx = b.tileX + b.width * 0.5;
    const by = b.tileY + b.height * 0.5;
    const d = Math.max(0, Math.hypot(bx - p.x, by - p.y) - Math.max(b.width, b.height) * 0.45);
    if (d <= radius) {
      if (!areHostile(state, p.team, b.team)) continue;
      const falloff = d <= 0.5 ? 1 : Math.max(0.4, 1 - d / (radius + 0.6));
      applyDamageToBuilding(state, b, wDef.damage * wDef.damageVs.structure * falloff, p.team);
    }
  }

  if (wDef.splashRadius >= 0.9) {
    spawnExplosion(state, p.x, p.y, wDef.splashRadius, 0, p.team, cb);
  } else {
    spawnBurst(state, p.x, p.y, wDef.color, 5, 'spark');
  }
}

function applyDamageToUnit(state: GameState, u: Unit, amount: number, attackerTeam: Team): void {
  if (state.cheats.godMode && u.team === 'player') return;
  const mult = attackerTeam !== 'player' && u.team === 'player' ? DIFFICULTIES[state.difficulty].enemyDamageMult : 1;
  u.hp -= amount * mult;
  if (u.team === 'player' && attackerTeam !== 'player') {
    if (u.type === 'harvester') {
      pushAlert(state, 'Pozor! Náš těžař je pod palbou!', 'danger', u.x, u.y);
    }
  }
  // Auto-retaliate if idle or guarding
  if ((u.order === 'idle' || u.order === 'guard') && UNITS[u.type].weapon && areHostile(state, u.team, attackerTeam)) {
    const enemy = findNearestEnemyForUnit(state, u, 11);
    if (enemy) {
      u.targetEntityId = enemy.id;
    }
  }
}

function applyDamageToBuilding(state: GameState, b: Building, amount: number, attackerTeam: Team): void {
  if (state.cheats.godMode && b.team === 'player') return;
  const mult = attackerTeam !== 'player' && b.team === 'player' ? DIFFICULTIES[state.difficulty].enemyDamageMult : 1;
  b.hp -= amount * mult;
  if (b.team === 'player' && attackerTeam !== 'player') {
    pushAlert(state, 'Naše základna je pod útokem!', 'danger', b.tileX + 1, b.tileY + 1);
  }
}

function spawnWormSpiceBloom(state: GameState, cx: number, cy: number): void {
  const w = state.mapWidth;
  const h = state.mapHeight;
  const tx0 = Math.floor(cx);
  const ty0 = Math.floor(cy);
  const radius = 2.4;
  const rCeil = Math.ceil(radius);

  for (let dy = -rCeil; dy <= rCeil; dy++) {
    for (let dx = -rCeil; dx <= rCeil; dx++) {
      const x = tx0 + dx;
      const y = ty0 + dy;
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (dist > radius) continue;
      const tile = state.tiles[y * w + x];
      if (tile.buildingId !== null) continue;
      if (
        tile.terrain !== 'sand' &&
        tile.terrain !== 'dunes' &&
        tile.terrain !== 'spice_thin' &&
        tile.terrain !== 'spice_thick'
      ) {
        continue;
      }
      if (dist <= 1.35) {
        tile.terrain = 'spice_thick';
        tile.spice = Math.min(100, Math.max(tile.spice, 85 + Math.random() * 15));
      } else {
        if (tile.terrain !== 'spice_thick') tile.terrain = 'spice_thin';
        tile.spice = Math.min(100, Math.max(tile.spice, 48 + Math.random() * 20));
      }
      state.terrainDirtyTiles.push({ x, y });
    }
  }
  state.minimapDirty = true;
}

function applyDamageToWorm(
  state: GameState,
  worm: Sandworm,
  amount: number,
  fromX: number,
  fromY: number,
  cb?: SimCallbacks
): void {
  if (!isWormTargetable(worm) || amount <= 0) return;
  worm.hp -= amount;
  spawnBurst(state, worm.x, worm.y, '#e3b060', 3, 'worm_sand');

  if (worm.hp <= 0) {
    worm.hp = 0;
    spawnWormSpiceBloom(state, worm.x, worm.y);
    spawnExplosion(state, worm.x, worm.y, 2.2, 0, 'player', cb);
    spawnBurst(state, worm.x, worm.y, '#ff8a24', 24, 'spice');
    pushAlert(state, 'Shai-Hulud byl zabit! Na místě vytryskla bohatá skvrna koření!', 'success', worm.x, worm.y);
    cb?.onSound?.('worm');
    return;
  }

  const fleeAngle = Math.atan2(worm.y - fromY, worm.x - fromX);
  if (worm.hp <= worm.maxHp * 0.55 && worm.state !== 'fleeing') {
    worm.state = 'fleeing';
    worm.targetUnitId = null;
    worm.emergeProgress = 0;
    worm.stateTimer = 4.2;
    worm.angle = fleeAngle;
    pushAlert(state, 'Písečný červ byl zraněn a prchá do pouště!', 'info', worm.x, worm.y);
    cb?.onSound?.('worm');
  } else if (worm.state === 'roaming') {
    // React immediately to incoming fire by veering away
    worm.angle = fleeAngle;
    worm.stateTimer = 2.5;
  }
}

export function spawnExplosion(
  state: GameState,
  x: number,
  y: number,
  radius: number,
  directDamage: number,
  team: Team,
  cb?: SimCallbacks
): void {
    if (directDamage > 0) {
    for (const u of state.units) {
      if (state.cheats.godMode && u.team === 'player') continue;
      const d = Math.hypot(u.x - x, u.y - y);
      if (d <= radius + 0.5) {
        u.hp -= directDamage * Math.max(0.3, 1 - d / (radius + 0.8));
      }
    }
    for (const b of state.buildings) {
      if (state.cheats.godMode && b.team === 'player') continue;
      const bx = b.tileX + b.width * 0.5;
      const by = b.tileY + b.height * 0.5;
      const d = Math.max(0, Math.hypot(bx - x, by - y) - Math.max(b.width, b.height) * 0.4);
      if (d <= radius + 0.4 && areHostile(state, team, b.team)) {
        b.hp -= directDamage * Math.max(0.35, 1 - d / (radius + 0.8));
      }
    }
    for (const worm of state.worms) {
      if (!isWormTargetable(worm)) continue;
      const d = Math.hypot(worm.x - x, worm.y - y);
      if (d <= radius + 0.9) {
        applyDamageToWorm(state, worm, directDamage * Math.max(0.35, 1 - d / (radius + 1.0)), x, y, cb);
      }
    }
  }

  state.particles.push({
    x,
    y,
    vx: 0,
    vy: 0,
    size: 0.25,
    maxSize: radius * 1.45,
    alpha: 0.9,
    color: '#ff9d3b',
    age: 0,
    maxAge: 0.42,
    kind: 'ring',
  });

  const count = Math.min(22, Math.round(radius * 9));
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const spd = (0.6 + Math.random() * 2.2) * radius;
    state.particles.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      size: 0.18 + Math.random() * 0.2,
      maxSize: 0.65 * radius,
      alpha: 0.95,
      color: i % 3 === 0 ? '#fff0a6' : i % 2 === 0 ? '#ff7b24' : '#423833',
      age: 0,
      maxAge: 0.45 + Math.random() * 0.55,
      kind: i % 3 === 2 ? 'smoke' : 'explosion',
    });
  }

  state.decals.push({
    x,
    y,
    angle: Math.random() * Math.PI * 2,
    kind: radius >= 1.2 ? 'crater' : 'scorch',
    age: 0,
    maxAge: 45,
    size: Math.min(1.6, radius * 0.75),
  });

  if (radius >= 1.4) {
    state.screenShake = Math.min(8, state.screenShake + radius * 2.2);
    cb?.onSound?.('big_explosion');
  } else {
    cb?.onSound?.('explosion');
  }
}

function spawnBurst(
  state: GameState,
  x: number,
  y: number,
  color: string,
  count: number,
  kind: Particle['kind']
): void {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const spd = 0.5 + Math.random() * 2.2;
    state.particles.push({
      x,
      y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      size: 0.14,
      maxSize: 0.45,
      alpha: 0.9,
      color,
      age: 0,
      maxAge: 0.35 + Math.random() * 0.3,
      kind,
    });
  }
}

function updateSandworms(state: GameState, dt: number, cb?: SimCallbacks): void {
  const isSandTile = (x: number, y: number): boolean => {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 1 || ty < 1 || tx >= state.mapWidth - 1 || ty >= state.mapHeight - 1) return false;
    const t = state.tiles[ty * state.mapWidth + tx].terrain;
    return t === 'sand' || t === 'dunes' || t === 'spice_thin' || t === 'spice_thick';
  };

  for (const w of state.worms) {
    if (w.hp <= 0) continue;
    w.stateTimer -= dt;
    w.rippleTimer += dt;

    if (w.state === 'retreating') {
      w.emergeProgress = Math.max(0, w.emergeProgress - dt * 2);
      if (w.stateTimer <= 0) {
        w.state = 'roaming';
        w.hp = Math.min(w.maxHp, w.hp + w.maxHp * 0.45);
        w.stateTimer = 8;
      }
      continue;
    }

    if (w.state === 'fleeing') {
      w.emergeProgress = Math.max(0, w.emergeProgress - dt * 2.5);
      if (w.stateTimer <= 0) {
        w.state = 'retreating';
        w.stateTimer = 18;
        pushAlert(state, 'Písečný červ zmizel hluboko pod pískem.', 'info', w.x, w.y);
        continue;
      }
      const fleeSpeed = 3.15;
      const nx = w.x + Math.cos(w.angle) * fleeSpeed * dt;
      const ny = w.y + Math.sin(w.angle) * fleeSpeed * dt;
      if (isSandTile(nx, ny)) {
        w.x = nx;
        w.y = ny;
      } else {
        w.angle = normalizeAngle(w.angle + Math.PI * 0.55);
      }
      w.segments[0] = { x: w.x, y: w.y };
      for (let i = 1; i < w.segments.length; i++) {
        const prev = w.segments[i - 1];
        const seg = w.segments[i];
        const dx = prev.x - seg.x;
        const dy = prev.y - seg.y;
        const d = Math.hypot(dx, dy) || 0.001;
        if (d > 0.45) {
          seg.x = prev.x - (dx / d) * 0.45;
          seg.y = prev.y - (dy / d) * 0.45;
        }
      }
      if (w.rippleTimer > 0.14) {
        w.rippleTimer = 0;
        spawnBurst(state, w.x, w.y, '#d6a45c', 2, 'worm_sand');
      }
      continue;
    }

    if (w.state === 'emerging') {
      w.emergeProgress = Math.min(1, w.emergeProgress + dt * 2.6);
      if (Math.random() < dt * 20) {
        spawnBurst(state, w.x, w.y, '#e3be7d', 2, 'worm_sand');
      }
      if (w.stateTimer <= 0) {
        // Swallow prey!
        const prey = state.units.find((u) => u.id === w.targetUnitId && u.hp > 0);
        if (prey && Math.hypot(prey.x - w.x, prey.y - w.y) < 1.8 && isSandTile(prey.x, prey.y)) {
          prey.hp = 0;
          state.screenShake = Math.min(10, state.screenShake + 5);
          spawnBurst(state, w.x, w.y, '#d6a45c', 18, 'worm_sand');
          if (prey.team === 'player') {
            pushAlert(state, `Shai-Hulud pohltil jednotku ${UNITS[prey.type].name}!`, 'danger', w.x, w.y);
          }
          cb?.onSound?.('worm');
        }
        w.targetUnitId = null;
        w.state = 'retreating';
        w.stateTimer = 18;
      }
      continue;
    }

    // Look for juicy vehicles vibrating on open sand (after difficulty-scaled initial grace period)
    let prey: Unit | null = null;
    let bestD = 14;
    if (state.time > DIFFICULTIES[state.difficulty].wormGraceSeconds) {
      for (const u of state.units) {
        if (u.hp <= 0 || !isSandTile(u.x, u.y)) continue;
        if (state.cheats.godMode && u.team === 'player') continue;
        const d = Math.hypot(u.x - w.x, u.y - w.y);
        // Harvesters create stronger vibration
        const effectiveD = u.type === 'harvester' ? d * 0.75 : d;
        if (effectiveD < bestD) {
          bestD = effectiveD;
          prey = u;
        }
      }
    }

    if (prey) {
      if (w.state !== 'hunting' && prey.team === 'player') {
        pushAlert(state, 'VAROVÁNÍ: Znamení písečného červa (Wormsign)!', 'danger', w.x, w.y);
        cb?.onSound?.('worm');
      }
      w.state = 'hunting';
      w.targetUnitId = prey.id;
      const desired = Math.atan2(prey.y - w.y, prey.x - w.x);
      w.angle = rotateTowards(w.angle, desired, 2.8 * dt);
      if (Math.hypot(prey.x - w.x, prey.y - w.y) < 1.05) {
        w.state = 'emerging';
        w.stateTimer = 1.1;
        w.emergeProgress = 0.2;
        cb?.onSound?.('worm');
        continue;
      }
    } else {
      w.state = 'roaming';
      w.targetUnitId = null;
      if (w.stateTimer <= 0) {
        w.angle += (Math.random() - 0.5) * 2.2;
        w.stateTimer = 3 + Math.random() * 4;
      }
    }

    const speed = w.state === 'hunting' ? 2.5 : 1.3;
    const nx = w.x + Math.cos(w.angle) * speed * dt;
    const ny = w.y + Math.sin(w.angle) * speed * dt;
    if (isSandTile(nx, ny)) {
      w.x = nx;
      w.y = ny;
    } else {
      w.angle = normalizeAngle(w.angle + Math.PI * 0.65);
    }

    // Update trailing sand-ripple segments
    w.segments[0] = { x: w.x, y: w.y };
    for (let i = 1; i < w.segments.length; i++) {
      const prev = w.segments[i - 1];
      const seg = w.segments[i];
      const dx = prev.x - seg.x;
      const dy = prev.y - seg.y;
      const d = Math.hypot(dx, dy) || 0.001;
      if (d > 0.45) {
        seg.x = prev.x - (dx / d) * 0.45;
        seg.y = prev.y - (dy / d) * 0.45;
      }
    }

    if (w.rippleTimer > 0.22) {
      w.rippleTimer = 0;
      state.particles.push({
        x: w.x + (Math.random() - 0.5) * 0.4,
        y: w.y + (Math.random() - 0.5) * 0.4,
        vx: 0,
        vy: 0,
        size: 0.25,
        maxSize: 0.9,
        alpha: 0.5,
        color: '#c99e57',
        age: 0,
        maxAge: 0.7,
        kind: 'worm_sand',
      });
    }
  }

  // Remove slain sandworms cleanly
  if (state.worms.some((w) => w.hp <= 0)) {
    state.worms = state.worms.filter((w) => w.hp > 0);
  }
}

function updateParticlesAndDecals(state: GameState, dt: number): void {
  const nextP: Particle[] = [];
  for (const p of state.particles) {
    p.age += dt;
    if (p.age >= p.maxAge) continue;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.94;
    p.vy *= 0.94;
    nextP.push(p);
  }
  if (nextP.length > 500) nextP.splice(0, nextP.length - 500);
  state.particles = nextP;

  const nextD = [];
  for (const d of state.decals) {
    d.age += dt;
    if (d.age < d.maxAge) nextD.push(d);
  }
  if (nextD.length > 260) nextD.splice(0, nextD.length - 260);
  state.decals = nextD;

  const nextM = [];
  for (const m of state.markers) {
    m.age += dt;
    if (m.age < m.maxAge) nextM.push(m);
  }
  state.markers = nextM;
}

function checkWinLoss(state: GameState, cb?: SimCallbacks): void {
  const playerBuildings = state.buildings.filter((b) => b.team === 'player');
  const playerUnits = state.units.filter((u) => u.originalTeam === 'player');

  if (playerBuildings.length === 0 && playerUnits.length === 0) {
    state.status = 'defeat';
    cb?.onSound?.('big_explosion');
    return;
  }

  if (state.mission.objectiveType === 'harvest') {
    const target = state.mission.harvestTarget ?? 1200;
    if (state.stats.spiceHarvested >= target) {
      state.status = 'victory';
      cb?.onSound?.('ready');
      return;
    }
  }

  const enemyBuildings = state.buildings.filter((b) => b.team !== 'player');
  const enemyUnits = state.units.filter((u) => u.team !== 'player' && u.originalTeam !== 'player');
  if (enemyBuildings.length === 0 && enemyUnits.length === 0) {
    state.status = 'victory';
    cb?.onSound?.('ready');
  }
}

/** Resolve only targets also shown on the battlefield. */
export function commandTarget(state: GameState, x: number, y: number) {
  const tile = state.tiles[Math.floor(y) * state.mapWidth + Math.floor(x)];
  const building = tile?.buildingId != null ? state.buildings.find(b => b.id === tile.buildingId) : undefined;
  const enemy = state.units.find(u => u.team !== 'player' && u.hp > 0 &&
    Math.hypot(u.x - x, u.y - y) < 0.75 &&
    state.tiles[Math.floor(u.y) * state.mapWidth + Math.floor(u.x)]?.visible);
  const worm = state.worms.find(w => isWormTargetable(w) &&
    Math.hypot(w.x - x, w.y - y) < 1.25 &&
    state.tiles[Math.floor(w.y) * state.mapWidth + Math.floor(w.x)]?.visible);
  return {
    enemyId: enemy?.id ?? worm?.id ?? (building && building.team !== 'player' &&
      state.tiles[building.tileY * state.mapWidth + building.tileX]?.explored ? building.id : null),
    friendly: building?.team === 'player' ? building : undefined,
    spice: tile?.explored && tile.spice > 0,
  };
}

export function issueMoveOrAttackCommand(
  state: GameState,
  selectedUnits: Unit[],
  worldX: number,
  worldY: number,
  attackMove: boolean,
  cb?: SimCallbacks,
  queueWaypoint = false
): void {
  if (selectedUnits.length === 0) return;

  const target = commandTarget(state, worldX, worldY);
  const clickedEnemyId = attackMove ? null : target.enemyId;
  const clickedFriendlyBuilding = target.friendly;

  const cols = Math.ceil(Math.sqrt(selectedUnits.length));

  selectedUnits.forEach((u, idx) => {
    const def = UNITS[u.type];

    if (u.type === 'builder' && !attackMove) {
      const site = siteAt(state, worldX, worldY);
      if (site) {
        assignSite(u, site, queueWaypoint);
        return;
      }
    }
    if (u.type === 'harvester' && !queueWaypoint) {
      if (clickedFriendlyBuilding?.type === 'refinery') {
        u.order = 'return_spice';
        u.path = [];
        u.waypoints = [];
        return;
      }
      if (clickedFriendlyBuilding?.type === 'repair_pad') {
        u.order = 'repair';
        u.path = [];
        u.waypoints = [];
        return;
      }
      if (target.spice) {
        u.order = 'harvest';
        u.targetX = worldX;
        u.targetY = worldY;
        u.waypoints = [];
        u.path = findPath(state, u.x, u.y, worldX, worldY, false);
        return;
      }
    }

    if (clickedFriendlyBuilding?.type === 'repair_pad' && !def.isInfantry && !queueWaypoint) {
      u.order = 'repair';
      u.path = [];
      u.waypoints = [];
      return;
    }

    if (clickedEnemyId !== null && def.weapon) {
      u.order = 'attack';
      u.targetEntityId = clickedEnemyId;
      u.path = [];
      u.waypoints = [];
      u.pathRecalcTimer = 0;
      return;
    }

    const row = Math.floor(idx / cols);
    const col = idx % cols;
    const offsetX = (col - (cols - 1) / 2) * 1.15;
    const offsetY = (row - (Math.ceil(selectedUnits.length / cols) - 1) / 2) * 1.15;
    const destX = Math.max(0.8, Math.min(state.mapWidth - 0.8, worldX + offsetX));
    const destY = Math.max(0.8, Math.min(state.mapHeight - 0.8, worldY + offsetY));

    if (queueWaypoint && (u.order === 'move' || u.order === 'attack_move')) {
      u.waypoints.push({ x: destX, y: destY, attackMove });
      return;
    }

    u.waypoints = [];
    u.order = attackMove ? 'attack_move' : 'move';
    u.targetEntityId = null;
    u.targetX = destX;
    u.targetY = destY;
    u.path = findPath(state, u.x, u.y, destX, destY, !!def.isInfantry);
    u.pathRecalcTimer = 0.6;
  });

  state.markers.push({
    x: worldX,
    y: worldY,
    kind: clickedEnemyId !== null || attackMove ? 'attack' : 'move',
    age: 0,
    maxAge: 0.8,
  });
  cb?.onSound?.('command');
}

export function computeLineFormationSlots(
  count: number,
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  mapWidth: number,
  mapHeight: number
): Array<{ x: number; y: number }> {
  if (count <= 1) {
    return [{ x: Math.max(0.8, Math.min(mapWidth - 0.8, startX)), y: Math.max(0.8, Math.min(mapHeight - 0.8, startY)) }];
  }
  const dx = endX - startX;
  const dy = endY - startY;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  // Normal perpendicular to line for multi-rank formations when many units are dragged tightly
  const nx = -uy;
  const ny = ux;
  const spacing = 1.15;
  const maxPerRow = Math.max(2, Math.floor(len / spacing) + 1);
  const slots: Array<{ x: number; y: number }> = [];

  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / maxPerRow);
    const col = i % maxPerRow;
    const inThisRow = Math.min(maxPerRow, count - row * maxPerRow);
    const t = inThisRow <= 1 ? 0.5 : col / (inThisRow - 1);
    const px = startX + dx * t - nx * row * spacing;
    const py = startY + dy * t - ny * row * spacing;
    slots.push({
      x: Math.max(0.8, Math.min(mapWidth - 0.8, px)),
      y: Math.max(0.8, Math.min(mapHeight - 0.8, py)),
    });
  }
  return slots;
}

export function issueFormationCommand(
  state: GameState,
  selectedUnits: Unit[],
  slots: Array<{ x: number; y: number }>,
  attackMove: boolean,
  cb?: SimCallbacks,
  queueWaypoint = false
): void {
  if (selectedUnits.length === 0 || slots.length === 0) return;

  // Sort units left-to-right along formation axis to minimize crossing paths
  selectedUnits.forEach((u, idx) => {
    const slot = slots[Math.min(idx, slots.length - 1)];
    const def = UNITS[u.type];
    if (queueWaypoint && (u.order === 'move' || u.order === 'attack_move')) {
      u.waypoints.push({ x: slot.x, y: slot.y, attackMove });
      return;
    }
    u.waypoints = [];
    u.order = attackMove ? 'attack_move' : 'move';
    u.targetEntityId = null;
    u.targetX = slot.x;
    u.targetY = slot.y;
    u.path = findPath(state, u.x, u.y, slot.x, slot.y, !!def.isInfantry);
    u.pathRecalcTimer = 0.6;
  });

  const mid = slots[Math.floor(slots.length / 2)];
  state.markers.push({
    x: mid.x,
    y: mid.y,
    kind: attackMove ? 'attack' : 'move',
    age: 0,
    maxAge: 0.85,
  });
  cb?.onSound?.('command');
}
