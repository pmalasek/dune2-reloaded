import { BUILDINGS, DIFFICULTIES, UNITS } from '../data/definitions';
import { Building, BuildingType, ConstructionSite, GameState, HouseId, UnitType } from '../types';
import { isTileWalkable } from './pathfinding';
import { canPlaceBuilding, placeBuilding, spawnUnit } from './simulation';

const PRODUCER_TYPES = new Set<BuildingType>([
  'barracks',
  'light_factory',
  'heavy_factory',
  'refinery',
]);

export function updateEnemyAI(state: GameState, dt: number): void {
  const econ = state.enemyEcon;
  const mission = state.mission;
  const diff = DIFFICULTIES[state.difficulty];

  const enemyBuildings = state.buildings.filter((b) => b.team === 'enemy');
  const enemyUnits = state.units.filter((u) => u.team === 'enemy');
  if (enemyBuildings.length === 0 && enemyUnits.length === 0) return;

  // Advance AI's real-time construction queue (1 building at a time, slowed by low power & difficulty!)
  updateEnemyConstruction(state, dt);

  // Passive trickle scaled by difficulty (0 on Easy so disrupting enemy economy truly matters!)
  if (diff.aiTrickleMult > 0 && enemyBuildings.some((b) => b.type === 'refinery')) {
    econ.credits = Math.min(
      econ.spiceCapacity + 2000,
      econ.credits + dt * (5 + mission.level * 2.5) * diff.aiTrickleMult
    );
  }

  state.aiState.buildTimer -= dt;
  if (state.aiState.buildTimer <= 0) {
    state.aiState.buildTimer = Math.max(5.5, (11.5 - mission.aiAggression * 5.5) * diff.aiBuildDelayMult);
    runAiProduction(state);
  }

  // Keep enemy harvesters working
  for (const u of enemyUnits) {
    if (u.type === 'harvester' && u.order === 'idle') {
      u.order = 'harvest';
    }
  }

  // Defend base if player units threaten any enemy building or base center
  const baseX = state.aiState.baseCenterX;
  const baseY = state.aiState.baseCenterY;
  const intruder = state.units.find(
    (u) =>
      u.team === 'player' &&
      u.hp > 0 &&
      (Math.hypot(u.x - baseX, u.y - baseY) < 13 ||
        enemyBuildings.some(
          (b) => Math.hypot(u.x - (b.tileX + b.width * 0.5), u.y - (b.tileY + b.height * 0.5)) < 9.5
        ))
  );
  if (intruder) {
    for (const u of enemyUnits) {
      if (u.type === 'harvester' || u.type === 'mcv') continue;
      if (u.order === 'idle' || u.order === 'guard') {
        u.order = 'attack_move';
        u.targetX = intruder.x;
        u.targetY = intruder.y;
      }
    }
  }

  // Launch periodic attack waves against player
  state.aiState.attackTimer -= dt;
  if (state.aiState.attackTimer <= 0) {
    state.aiState.waveCount++;
    state.aiState.attackTimer = Math.max(
      24,
      (mission.aiAttackInterval - state.aiState.waveCount * 1.0) * diff.aiAttackIntervalMult
    );

    const combatUnits = enemyUnits.filter(
      (u) => u.type !== 'harvester' && u.type !== 'mcv' && (u.order === 'idle' || u.order === 'guard')
    );
    const minWave = Math.max(2, Math.min(7, 1 + Math.floor(mission.level * 0.7)));
    if (combatUnits.length >= minWave) {
      const playerTargets = state.buildings.filter((b) => b.team === 'player');
      let tx = state.playerBaseX + 2;
      let ty = state.playerBaseY + 2;
      if (playerTargets.length > 0) {
        const pick = playerTargets[Math.floor(Math.random() * playerTargets.length)];
        tx = pick.tileX + pick.width / 2;
        ty = pick.tileY + pick.height / 2;
      }
      const sendCount = Math.max(1, Math.ceil(combatUnits.length * diff.aiWaveFraction));
      for (let i = 0; i < sendCount; i++) {
        const u = combatUnits[i];
        u.order = 'attack_move';
        u.targetX = tx + (Math.random() - 0.5) * 3;
        u.targetY = ty + (Math.random() - 0.5) * 3;
      }
    }
  }
}

function clearEnemySiteTiles(state: GameState, site: ConstructionSite): void {
  const def = BUILDINGS[site.type];
  for (let y = site.tileY; y < site.tileY + def.height; y++) {
    for (let x = site.tileX; x < site.tileX + def.width; x++) {
      const tile = state.tiles[y * state.mapWidth + x];
      if (tile && tile.buildingId === site.id) tile.buildingId = null;
    }
  }
}

function updateEnemyConstruction(state: GameState, dt: number): void {
  const econ = state.enemyEcon;
  if (!econ.buildingQueue.length) return;

  const conyard = state.buildings.find((b) => b.team === 'enemy' && b.type === 'conyard');
  if (!conyard) {
    // Lost Construction Yard -> cancel unfinished AI sites and free reserved tiles
    for (const site of econ.buildingQueue) clearEnemySiteTiles(state, site);
    econ.buildingQueue = [];
    return;
  }

  const diff = DIFFICULTIES[state.difficulty];
  const lowPower = econ.powerProduced < econ.powerConsumed;
  const speedMult = (lowPower ? 0.5 : 1.0) / diff.aiBuildDelayMult;
  const site = econ.buildingQueue[0];
  site.activeWorkers = 1;
  site.progress += (dt * speedMult) / site.totalTime;

  if (site.progress >= 1) {
    econ.buildingQueue.shift();
    clearEnemySiteTiles(state, site);
    placeBuilding(state, site.type, site.tileX, site.tileY, 'enemy', conyard.house, true);
  }
}

function runAiProduction(state: GameState): void {
  const econ = state.enemyEcon;
  const mission = state.mission;
  const tech = mission.techLevel;
  const diff = DIFFICULTIES[state.difficulty];
  const buildings = state.buildings.filter((b) => b.team === 'enemy');
  const units = state.units.filter((u) => u.team === 'enemy');
  const conyard = buildings.find((b) => b.type === 'conyard');
  const hasType = (t: BuildingType) =>
    buildings.some((b) => b.type === t) || econ.buildingQueue.some((q) => q.type === t);

  // 1. Queue 1 building at a time with real build time, clear streets, and anti-enclosure checks
  if (conyard && econ.buildingQueue.length === 0 && econ.credits >= 200) {
    const turretCount = buildings.filter((b) => b.type === 'turret' || b.type === 'rocket_turret').length;
    const maxTurrets =
      state.difficulty === 'easy'
        ? Math.min(2, Math.max(0, mission.level - 2))
        : state.difficulty === 'normal'
          ? Math.min(3, Math.max(0, mission.level - 2))
          : Math.min(5, Math.max(1, mission.level - 1));

    let wantBuilding: BuildingType | null = null;
    if (econ.powerConsumed > econ.powerProduced - 20) {
      wantBuilding = 'windtrap';
    } else if (!hasType('refinery') && tech >= 2) {
      wantBuilding = 'refinery';
    } else if (!hasType('barracks') && tech >= 2) {
      wantBuilding = 'barracks';
    } else if (!hasType('light_factory') && tech >= 2 && mission.level >= 2) {
      wantBuilding = 'light_factory';
    } else if (!hasType('outpost') && tech >= 3) {
      wantBuilding = 'outpost';
    } else if (!hasType('heavy_factory') && tech >= 3 && hasType('light_factory')) {
      wantBuilding = 'heavy_factory';
    } else if (tech >= 3 && hasType('outpost') && turretCount < maxTurrets) {
      wantBuilding = tech >= 5 && hasType('heavy_factory') ? 'rocket_turret' : 'turret';
    }

    if (wantBuilding) {
      const def = BUILDINGS[wantBuilding];
      if (econ.credits >= def.cost) {
        const spot = findAiBuildingSpot(state, wantBuilding, conyard.tileX, conyard.tileY);
        if (spot) {
          econ.credits -= def.cost;
          const site: ConstructionSite = {
            id: state.nextEntityId++,
            kind: 'building',
            type: wantBuilding,
            tileX: spot.x,
            tileY: spot.y,
            activeWorkers: 1,
            progress: 0,
            totalTime: def.buildTime,
            costPaid: def.cost,
          };
          for (let y = spot.y; y < spot.y + def.height; y++) {
            for (let x = spot.x; x < spot.x + def.width; x++) {
              state.tiles[y * state.mapWidth + x].buildingId = site.id;
            }
          }
          econ.buildingQueue.push(site);
          return;
        }
      }
    }
  }

  // 2. Replace lost Harvesters
  const harvesters = units.filter((u) => u.type === 'harvester').length;
  const heavyFactory = buildings.find((b) => b.type === 'heavy_factory');
  const refinery = buildings.find((b) => b.type === 'refinery');
  const desiredHarvesters = mission.level >= 6 ? 2 : 1;
  const harvProducer = heavyFactory ?? refinery;
  if (harvProducer && refinery && harvesters < desiredHarvesters && econ.credits >= UNITS.harvester.cost) {
    const pt = findOpenSpawnPoint(state, harvProducer);
    if (pt) {
      econ.credits -= UNITS.harvester.cost;
      const h = spawnUnit(state, 'harvester', pt.x, pt.y, 'enemy', harvProducer.house);
      h.order = 'harvest';
      return;
    }
  }

  // 3. Train combat units up to mission cap scaled by difficulty
  const unitCap = Math.max(3, Math.round((5 + mission.level * 2) * diff.aiUnitCapMult));
  if (units.length >= unitCap) return;

  const candidates: Array<{
    type: UnitType;
    house: HouseId;
    producer: Building;
  }> = [];
  const barracks = buildings.find((b) => b.type === 'barracks');
  const lightFactory = buildings.find((b) => b.type === 'light_factory');

  if (barracks) {
    candidates.push({ type: 'infantry', house: barracks.house, producer: barracks });
    if (tech >= 2) candidates.push({ type: 'trooper', house: barracks.house, producer: barracks });
  }
  if (lightFactory) {
    const scout: UnitType = lightFactory.house === 'ordos' ? 'raider' : 'trike';
    candidates.push({ type: scout, house: lightFactory.house, producer: lightFactory });
    if (tech >= 3) candidates.push({ type: 'quad', house: lightFactory.house, producer: lightFactory });
  }
  if (heavyFactory) {
    candidates.push({ type: 'combat_tank', house: heavyFactory.house, producer: heavyFactory });
    candidates.push({ type: 'combat_tank', house: heavyFactory.house, producer: heavyFactory });
    if (tech >= 4) candidates.push({ type: 'launcher', house: heavyFactory.house, producer: heavyFactory });
    if (tech >= 5) candidates.push({ type: 'siege_tank', house: heavyFactory.house, producer: heavyFactory });
    if (tech >= 6) {
      const special: UnitType =
        heavyFactory.house === 'atreides'
          ? 'sonic_tank'
          : heavyFactory.house === 'ordos'
            ? 'deviator'
            : 'devastator';
      candidates.push({ type: special, house: heavyFactory.house, producer: heavyFactory });
    }
  }

  if (candidates.length === 0) return;
  const pick = candidates[Math.floor(Math.random() * candidates.length)];
  const def = UNITS[pick.type];
  if (econ.credits >= def.cost) {
    const pt = findOpenSpawnPoint(state, pick.producer);
    if (!pt) return;
    econ.credits -= def.cost;
    const u = spawnUnit(state, pick.type, pt.x, pt.y, 'enemy', pick.house);
    // Rally newly produced units out to an open staging area in front of the base so exits never clog
    const rally = getEnemyRallyPoint(state);
    u.order = 'attack_move';
    u.targetX = rally.x + (Math.random() - 0.5) * 3.5;
    u.targetY = rally.y + (Math.random() - 0.5) * 3.5;
  }
}

function isPassableWithCandidate(
  state: GameState,
  x: number,
  y: number,
  bx: number,
  by: number,
  bw: number,
  bh: number
): boolean {
  if (x < 0 || y < 0 || x >= state.mapWidth || y >= state.mapHeight) return false;
  if (bw > 0 && x >= bx && x < bx + bw && y >= by && y < by + bh) return false;
  return isTileWalkable(state, x, y, false);
}

/**
 * 4-directional (no diagonal squeezing) bounded BFS verifying that a tile has
 * a full vehicle-width corridor out to open desert/perimeter outside the enemy base.
 */
function canReachOpenGround(
  state: GameState,
  startX: number,
  startY: number,
  bx = -1,
  by = -1,
  bw = 0,
  bh = 0
): boolean {
  const w = state.mapWidth;
  const h = state.mapHeight;
  if (!isPassableWithCandidate(state, startX, startY, bx, by, bw, bh)) return false;

  const baseX = state.aiState.baseCenterX;
  const baseY = state.aiState.baseCenterY;
  const visited = new Uint8Array(w * h);
  const queue: number[] = [startY * w + startX];
  visited[startY * w + startX] = 1;

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  let head = 0;
  let expanded = 0;
  while (head < queue.length && expanded < 340) {
    const idx = queue[head++];
    expanded++;
    const cx = idx % w;
    const cy = (idx - cx) / w;
    const tile = state.tiles[idx];
    // Reached open sand/spice away from the base core or far perimeter -> clearly not trapped!
    const distFromBase = Math.hypot(cx + 0.5 - baseX, cy + 0.5 - baseY);
    if (distFromBase >= 11.5) return true;
    if (
      distFromBase >= 6.5 &&
      (tile.terrain === 'sand' || tile.terrain === 'dunes' || tile.terrain === 'spice_thin' || tile.terrain === 'spice_thick')
    ) {
      return true;
    }

    for (let d = 0; d < 4; d++) {
      const nx = cx + dirs[d][0];
      const ny = cy + dirs[d][1];
      if (!isPassableWithCandidate(state, nx, ny, bx, by, bw, bh)) continue;
      const nIdx = ny * w + nx;
      if (visited[nIdx]) continue;
      visited[nIdx] = 1;
      queue.push(nIdx);
    }
  }
  return false;
}

function buildingHasOpenExit(
  state: GameState,
  tileX: number,
  tileY: number,
  width: number,
  height: number,
  bx: number,
  by: number,
  bw: number,
  bh: number
): boolean {
  for (let y = tileY - 1; y <= tileY + height; y++) {
    for (let x = tileX - 1; x <= tileX + width; x++) {
      const insideX = x >= tileX && x < tileX + width;
      const insideY = y >= tileY && y < tileY + height;
      if (insideX && insideY) continue;
      if (!insideX && !insideY) continue;
      if (canReachOpenGround(state, x, y, bx, by, bw, bh)) return true;
    }
  }
  return false;
}

/**
 * Ensures placing a building at (tx, ty) will NEVER enclose any existing enemy factory/refinery,
 * never seal off the new building itself, and never trap any enemy unit inside a courtyard!
 */
function preservesBaseAccess(
  state: GameState,
  type: BuildingType,
  tx: number,
  ty: number
): boolean {
  const def = BUILDINGS[type];
  const bw = def.width;
  const bh = def.height;

  // If this building produces units or receives harvesters, it must have an open exit itself
  if (PRODUCER_TYPES.has(type)) {
    if (!buildingHasOpenExit(state, tx, ty, bw, bh, tx, ty, bw, bh)) return false;
  }

  // Every existing enemy producer/refinery must keep an open path out of the base
  for (const b of state.buildings) {
    if (b.team !== 'enemy') continue;
    if (!PRODUCER_TYPES.has(b.type) && b.type !== 'conyard') continue;
    if (!buildingHasOpenExit(state, b.tileX, b.tileY, b.width, b.height, tx, ty, bw, bh)) {
      return false;
    }
  }

  // Every existing enemy unit must still be able to drive out of the base
  for (const u of state.units) {
    if (u.team !== 'enemy' || u.hp <= 0) continue;
    const ux = Math.max(0, Math.min(state.mapWidth - 1, Math.floor(u.x)));
    const uy = Math.max(0, Math.min(state.mapHeight - 1, Math.floor(u.y)));
    if (!canReachOpenGround(state, ux, uy, tx, ty, bw, bh)) {
      return false;
    }
  }

  return true;
}

function findOpenSpawnPoint(state: GameState, producer: Building): { x: number; y: number } | null {
  const toPlayerX = state.playerBaseX - (producer.tileX + producer.width * 0.5);
  const toPlayerY = state.playerBaseY - (producer.tileY + producer.height * 0.5);
  const len = Math.hypot(toPlayerX, toPlayerY) || 1;
  const dirX = toPlayerX / len;
  const dirY = toPlayerY / len;

  let best: { x: number; y: number } | null = null;
  let bestScore = Infinity;

  for (let y = producer.tileY - 1; y <= producer.tileY + producer.height; y++) {
    for (let x = producer.tileX - 1; x <= producer.tileX + producer.width; x++) {
      const insideX = x >= producer.tileX && x < producer.tileX + producer.width;
      const insideY = y >= producer.tileY && y < producer.tileY + producer.height;
      if (insideX && insideY) continue;
      if (!insideX && !insideY) continue;
      if (!canReachOpenGround(state, x, y)) continue;

      const cx = x + 0.5;
      const cy = y + 0.5;
      let score = 0;
      // Prefer bottom exit ramp and player-facing side
      if (y === producer.tileY + producer.height) score -= 1.2;
      const ox = cx - (producer.tileX + producer.width * 0.5);
      const oy = cy - (producer.tileY + producer.height * 0.5);
      score -= (ox * dirX + oy * dirY) * 0.6;
      // Avoid crowding existing units
      for (const u of state.units) {
        if (u.hp > 0 && Math.hypot(u.x - cx, u.y - cy) < 1.15) score += 6;
      }
      if (score < bestScore) {
        bestScore = score;
        best = { x: cx, y: cy };
      }
    }
  }

  return best;
}

function getEnemyRallyPoint(state: GameState): { x: number; y: number } {
  const bx = state.aiState.baseCenterX;
  const by = state.aiState.baseCenterY;
  const dx = state.playerBaseX - bx;
  const dy = state.playerBaseY - by;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;

  for (const offset of [8, 10, 6, 12]) {
    const rx = Math.max(2, Math.min(state.mapWidth - 3, Math.floor(bx + ux * offset)));
    const ry = Math.max(2, Math.min(state.mapHeight - 3, Math.floor(by + uy * offset)));
    if (isTileWalkable(state, rx, ry, false)) {
      return { x: rx + 0.5, y: ry + 0.5 };
    }
  }
  return {
    x: Math.max(2, Math.min(state.mapWidth - 3, bx + ux * 7)),
    y: Math.max(2, Math.min(state.mapHeight - 3, by + uy * 7)),
  };
}

function findAiBuildingSpot(
  state: GameState,
  type: BuildingType,
  cx: number,
  cy: number
): { x: number; y: number } | null {
  const def = BUILDINGS[type];
  const isTurret = type === 'turret' || type === 'rocket_turret';
  const enemyBuildings = state.buildings.filter((b) => b.team === 'enemy');

  // Direction from enemy base toward player base (for smart perimeter turret placement)
  const pdx = state.playerBaseX - state.aiState.baseCenterX;
  const pdy = state.playerBaseY - state.aiState.baseCenterY;
  const plen = Math.hypot(pdx, pdy) || 1;
  const pDirX = pdx / plen;
  const pDirY = pdy / plen;

  // Nearest spice tile for Refinery preference
  let spiceX = state.aiState.baseCenterX;
  let spiceY = state.aiState.baseCenterY;
  if (type === 'refinery') {
    let bestSpiceD = Infinity;
    for (let i = 0; i < state.tiles.length; i += 2) {
      const t = state.tiles[i];
      if (t.spice > 0) {
        const d = Math.hypot(t.x - cx, t.y - cy);
        if (d < bestSpiceD) {
          bestSpiceD = d;
          spiceX = t.x;
          spiceY = t.y;
        }
      }
    }
  }

  let bestSpot: { x: number; y: number } | null = null;
  let bestScore = Infinity;

  const minX = Math.max(1, cx - 10);
  const maxX = Math.min(state.mapWidth - def.width - 1, cx + 10);
  const minY = Math.max(1, cy - 10);
  const maxY = Math.min(state.mapHeight - def.height - 1, cy + 10);

  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if (!canPlaceBuilding(state, type, tx, ty, 'enemy')) continue;

      // Count immediate adjacent building tiles (we strongly prefer 1-tile walkable streets!)
      let adjacentOccupied = 0;
      for (let ay = Math.max(0, ty - 1); ay <= Math.min(state.mapHeight - 1, ty + def.height); ay++) {
        for (let ax = Math.max(0, tx - 1); ax <= Math.min(state.mapWidth - 1, tx + def.width); ax++) {
          if (ax >= tx && ax < tx + def.width && ay >= ty && ay < ty + def.height) continue;
          const tile = state.tiles[ay * state.mapWidth + ax];
          if (tile.buildingId !== null) adjacentOccupied++;
        }
      }

      // Strongly penalize blocking the front exit row directly below any producer/refinery
      let blocksFrontDoor = false;
      for (const b of enemyBuildings) {
        if (!PRODUCER_TYPES.has(b.type)) continue;
        const doorY = b.tileY + b.height;
        if (ty <= doorY && ty + def.height > doorY && tx < b.tileX + b.width && tx + def.width > b.tileX) {
          blocksFrontDoor = true;
          break;
        }
      }

      const midX = tx + def.width * 0.5;
      const midY = ty + def.height * 0.5;
      const distFromConyard = Math.hypot(midX - (cx + 1), midY - (cy + 1));

      let score = adjacentOccupied * 7.5 + (blocksFrontDoor ? 28 : 0);

      if (isTurret) {
        // Place turrets on the outer perimeter facing the player, spaced apart so vehicles pass between them!
        const ox = midX - state.aiState.baseCenterX;
        const oy = midY - state.aiState.baseCenterY;
        const facingDot = ox * pDirX + oy * pDirY;
        score += Math.abs(distFromConyard - 5.8) * 1.4 - facingDot * 1.6;
        for (const b of enemyBuildings) {
          if (b.type === 'turret' || b.type === 'rocket_turret') {
            const td = Math.hypot(midX - (b.tileX + 0.5), midY - (b.tileY + 0.5));
            if (td < 2.6) score += 14;
          }
        }
      } else if (type === 'refinery') {
        score += distFromConyard * 0.55 + Math.hypot(midX - spiceX, midY - spiceY) * 0.35;
      } else {
        score += distFromConyard * 0.7;
      }

      // Only run the BFS anti-enclosure check if this spot can beat our best score so far!
      if (score >= bestScore) continue;
      if (!preservesBaseAccess(state, type, tx, ty)) continue;

      bestScore = score;
      bestSpot = { x: tx, y: ty };
    }
  }

  return bestSpot;
}
