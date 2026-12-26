import { BUILDINGS, DIFFICULTIES, UNITS } from '../data/definitions';
import { BuildingType, ConstructionSite, GameState, HouseId, UnitType } from '../types';
import { canPlaceBuilding, placeBuilding, spawnUnit } from './simulation';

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

  // Defend base if player units come near enemy buildings
  const baseX = state.aiState.baseCenterX;
  const baseY = state.aiState.baseCenterY;
  const intruder = state.units.find(
    (u) => u.team === 'player' && Math.hypot(u.x - baseX, u.y - baseY) < 12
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

  // 1. Queue 1 building at a time with real build time (respecting tech prerequisites!)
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
    econ.credits -= UNITS.harvester.cost;
    const h = spawnUnit(
      state,
      'harvester',
      harvProducer.tileX + 1.5,
      harvProducer.tileY + harvProducer.height + 0.8,
      'enemy',
      harvProducer.house
    );
    h.order = 'harvest';
    return;
  }

  // 3. Train combat units up to mission cap scaled by difficulty
  const unitCap = Math.max(3, Math.round((5 + mission.level * 2) * diff.aiUnitCapMult));
  if (units.length >= unitCap) return;

  const candidates: Array<{
    type: UnitType;
    house: HouseId;
    producer: { tileX: number; tileY: number; width: number; height: number };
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
    econ.credits -= def.cost;
    const sx = pick.producer.tileX + pick.producer.width * 0.5 + (Math.random() - 0.5);
    const sy = pick.producer.tileY + pick.producer.height + 0.8;
    const u = spawnUnit(state, pick.type, sx, sy, 'enemy', pick.house);
    u.order = 'guard';
    u.targetX = sx + (Math.random() - 0.5) * 4;
    u.targetY = sy + (Math.random() - 0.5) * 4;
  }
}

function findAiBuildingSpot(
  state: GameState,
  type: BuildingType,
  cx: number,
  cy: number
): { x: number; y: number } | null {
  for (let r = 2; r <= 9; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = cx + dx;
        const ty = cy + dy;
        if (canPlaceBuilding(state, type, tx, ty, 'enemy')) {
          return { x: tx, y: ty };
        }
      }
    }
  }
  return null;
}
