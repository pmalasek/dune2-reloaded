import { BUILDINGS, DIFFICULTIES, UNITS } from '../data/definitions';
import {
  Building,
  BuildingType,
  DifficultyId,
  DiplomacyMode,
  EnemyFaction,
  EnemyTeam,
  GameState,
  HouseId,
  MapArchetype,
  MissionConfig,
  Sandworm,
  Team,
  TeamEconomy,
  Tile,
  Unit,
  UnitType,
} from '../types';

export interface CreateGameOptions {
  randomSeed?: number;
  archetype?: MapArchetype;
  diplomacy?: DiplomacyMode;
  isSkirmish?: boolean;
}

class SeededRng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 1;
  }
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }
  int(min: number, max: number): number {
    return Math.floor(this.range(min, max + 1));
  }
  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const hash = (a: number, b: number) => {
    let h = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(seed, 1442695041);
    h = (h ^ (h >>> 13)) * 1274126177;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const n00 = hash(xi, yi);
  const n10 = hash(xi + 1, yi);
  const n01 = hash(xi, yi + 1);
  const n11 = hash(xi + 1, yi + 1);
  return (n00 * (1 - u) + n10 * u) * (1 - v) + (n01 * (1 - u) + n11 * u) * v;
}

function fbm(x: number, y: number, seed: number): number {
  return (
    valueNoise2D(x * 0.08, y * 0.08, seed) * 0.55 +
    valueNoise2D(x * 0.18, y * 0.18, seed + 17) * 0.3 +
    valueNoise2D(x * 0.36, y * 0.36, seed + 53) * 0.15
  );
}

function createEmptyEconomy(credits: number): TeamEconomy {
  return {
    credits,
    displayCredits: credits,
    spiceCapacity: 1000,
    powerProduced: 0,
    powerConsumed: 0,
    hasRadar: false,
    buildingQueue: [],
    unitQueues: {
      conyard: [],
      refinery: [],
      barracks: [],
      light_factory: [],
      heavy_factory: [],
    },
  };
}

const CONCRETE_ARCHETYPES: Exclude<MapArchetype, 'random'>[] = [
  'open_desert',
  'mountain_pass',
  'central_spice',
  'rock_islands',
];

export function createInitialGameState(
  mission: MissionConfig,
  difficulty: DifficultyId = 'normal',
  options?: CreateGameOptions
): GameState {
  const diff = DIFFICULTIES[difficulty];
  const isRandomized = options?.randomSeed !== undefined;
  const effectiveSeed = (options?.randomSeed ?? mission.seed) >>> 0 || 1;
  const rng = new SeededRng(effectiveSeed);
  const w = mission.mapWidth;
  const h = mission.mapHeight;
  const tiles: Tile[] = new Array(w * h);

  const requestedArchetype = options?.archetype ?? mission.mapArchetype ?? 'random';
  const archetype: Exclude<MapArchetype, 'random'> =
    requestedArchetype === 'random'
      ? CONCRETE_ARCHETYPES[Math.floor(rng.next() * CONCRETE_ARCHETYPES.length)]
      : requestedArchetype;

  const diplomacy: DiplomacyMode = options?.diplomacy ?? 'coalition';
  const isSkirmish = Boolean(options?.isSkirmish);

  // 4 quadrant base slots (NW, SE, NE, SW). Deterministic default keeps NW/SE for unit tests,
  // while randomized live playthroughs shuffle base corners every game!
  interface CornerSlot {
    x: number;
    y: number;
    inwardX: number; // +1 or -1 pointing toward map center
    inwardY: number;
  }
  const corners: CornerSlot[] = [
    { x: 6 + rng.int(0, 3), y: 6 + rng.int(0, 3), inwardX: 1, inwardY: 1 },
    { x: w - 10 - rng.int(0, 3), y: h - 10 - rng.int(0, 3), inwardX: -1, inwardY: -1 },
    { x: w - 10 - rng.int(0, 3), y: 6 + rng.int(0, 3), inwardX: -1, inwardY: 1 },
    { x: 6 + rng.int(0, 3), y: h - 10 - rng.int(0, 3), inwardX: 1, inwardY: -1 },
  ];

  let orderedCorners = corners;
  if (isRandomized) {
    // Pick any random corner for the player, then place primary enemy diagonally opposite!
    const playerIdx = rng.int(0, 3);
    const oppositeMap = [1, 0, 3, 2];
    const oppIdx = oppositeMap[playerIdx];
    const remaining = [0, 1, 2, 3].filter((idx) => idx !== playerIdx && idx !== oppIdx);
    rng.shuffle(remaining);
    orderedCorners = [corners[playerIdx], corners[oppIdx], corners[remaining[0]], corners[remaining[1]]];
  }

  const playerSlot = orderedCorners[0];
  const playerBaseX = playerSlot.x;
  const playerBaseY = playerSlot.y;

  // Determine enemy houses (1..3 distinct independent factions!)
  const enemyHouseList: HouseId[] = [mission.enemyHouse];
  if (mission.secondEnemyHouse) enemyHouseList.push(mission.secondEnemyHouse);
  if (mission.thirdEnemyHouse) enemyHouseList.push(mission.thirdEnemyHouse);

  const enemySlots = enemyHouseList.map((_, idx) => orderedCorners[idx + 1]);
  const enemyBaseX = enemySlots[0].x;
  const enemyBaseY = enemySlots[0].y;

  // Archetype terrain thresholds
  const rockThreshold =
    archetype === 'open_desert' ? 0.74 : archetype === 'rock_islands' ? 0.62 : 0.67;
  const mountainThreshold =
    archetype === 'mountain_pass' ? 0.76 : archetype === 'open_desert' ? 0.86 : 0.8;
  const spiceThreshold =
    archetype === 'central_spice' ? 0.66 : archetype === 'open_desert' ? 0.61 : 0.63;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = fbm(x, y, effectiveSeed);
      const spiceN = fbm(x + 41, y + 73, effectiveSeed + 99);
      let terrain: Tile['terrain'] = 'sand';
      let spice = 0;

      if (n > rockThreshold) {
        terrain = 'rock';
      } else if (n > 0.54) {
        terrain = 'dunes';
      }

      if (terrain === 'rock' && n > mountainThreshold) {
        terrain = 'mountain';
      }

      if ((terrain === 'sand' || terrain === 'dunes') && spiceN > spiceThreshold) {
        if (spiceN > spiceThreshold + 0.09) {
          terrain = 'spice_thick';
          spice = 85 + rng.int(0, 15);
        } else {
          terrain = 'spice_thin';
          spice = 40 + rng.int(0, 30);
        }
      }

      tiles[y * w + x] = {
        x,
        y,
        terrain,
        spice,
        variant: rng.int(0, 3),
        elevation: n,
        explored: false,
        visible: false,
        buildingId: null,
        concreteOwner: null,
      };
    }
  }

  // Archetype-specific dramatic landscape features (mountain ridge / rock islands)
  const stampRockPlateau = (cx: number, cy: number, rx: number, ry: number) => {
    const icx = Math.round(cx);
    const icy = Math.round(cy);
    const irx = Math.ceil(rx);
    const iry = Math.ceil(ry);
    for (let y = Math.max(1, icy - iry); y <= Math.min(h - 2, icy + iry); y++) {
      for (let x = Math.max(1, icx - irx); x <= Math.min(w - 2, icx + irx); x++) {
        const dx = (x - icx) / rx;
        const dy = (y - icy) / ry;
        const dist = dx * dx + dy * dy + (rng.next() - 0.5) * 0.25;
        if (dist < 1.05) {
          const tile = tiles[y * w + x];
          tile.terrain = 'rock';
          tile.spice = 0;
        }
      }
    }
  };

  const stampSpiceField = (cx: number, cy: number, radius: number) => {
    const icx = Math.round(cx);
    const icy = Math.round(cy);
    const ir = Math.ceil(radius);
    for (let y = Math.max(1, icy - ir); y <= Math.min(h - 2, icy + ir); y++) {
      for (let x = Math.max(1, icx - ir); x <= Math.min(w - 2, icx + ir); x++) {
        const tile = tiles[y * w + x];
        if (tile.terrain === 'rock' || tile.terrain === 'mountain') continue;
        const d = Math.hypot(x - icx, y - icy);
        if (d < radius * 0.55) {
          tile.terrain = 'spice_thick';
          tile.spice = 95;
        } else if (d < radius + (rng.next() - 0.4) * 1.4) {
          tile.terrain = 'spice_thin';
          tile.spice = 55;
        }
      }
    }
  };

  if (archetype === 'mountain_pass' && isRandomized) {
    // Diagonal mountain spine with carved tactical passes
    const flip = rng.next() > 0.5;
    for (let i = 6; i < Math.min(w, h) - 6; i++) {
      const mx = flip ? i : w - 1 - i;
      const my = i;
      for (let oy = -2; oy <= 2; oy++) {
        for (let ox = -2; ox <= 2; ox++) {
          const tx = mx + ox;
          const ty = my + oy;
          if (tx < 3 || ty < 3 || tx >= w - 3 || ty >= h - 3) continue;
          const d = Math.hypot(ox, oy);
          if (d <= 1.6 + rng.next() * 0.6) {
            tiles[ty * w + tx].terrain = d < 1.2 ? 'mountain' : 'rock';
            tiles[ty * w + tx].spice = 0;
          }
        }
      }
    }
  }

  // Stamp guaranteed rock plateaus for player & every enemy base
  stampRockPlateau(playerBaseX + 2 * playerSlot.inwardX, playerBaseY + 2 * playerSlot.inwardY, 7.5, 6.5);
  for (const es of enemySlots) {
    stampRockPlateau(es.x + es.inwardX, es.y + es.inwardY, 8, 7);
  }

  // Extra mid-map expansion rock islands (varied by archetype & seed!)
  if (archetype === 'rock_islands') {
    const islandCount = 4 + rng.int(0, 2);
    for (let i = 0; i < islandCount; i++) {
      const ix = rng.int(Math.floor(w * 0.22), Math.floor(w * 0.78));
      const iy = rng.int(Math.floor(h * 0.22), Math.floor(h * 0.78));
      stampRockPlateau(ix, iy, 4.5 + rng.next() * 1.8, 3.8 + rng.next() * 1.6);
    }
  } else {
    // Unused corners get expansion islands
    for (let i = enemySlots.length + 1; i < 4; i++) {
      const unused = orderedCorners[i];
      stampRockPlateau(unused.x, unused.y, 5.2, 4.4);
    }
    if (isRandomized && archetype !== 'central_spice') {
      stampRockPlateau(
        Math.floor(w * 0.5) + rng.int(-6, 6),
        Math.floor(h * 0.5) + rng.int(-6, 6),
        4.2,
        3.6
      );
    }
  }

  // Stamp guaranteed lush spice fields near every base + dramatic center/random fields
  const stampBaseSpice = (slot: CornerSlot) => {
    const jitterA = isRandomized ? rng.int(-2, 2) : 0;
    const jitterB = isRandomized ? rng.int(-2, 2) : 0;
    stampSpiceField(
      Math.max(4, Math.min(w - 5, slot.x + slot.inwardX * (11 + jitterA))),
      Math.max(4, Math.min(h - 5, slot.y + slot.inwardY * (4 + jitterB))),
      4.2
    );
    stampSpiceField(
      Math.max(4, Math.min(w - 5, slot.x + slot.inwardX * (3 + jitterB))),
      Math.max(4, Math.min(h - 5, slot.y + slot.inwardY * (12 + jitterA))),
      4.0
    );
  };

  stampBaseSpice(playerSlot);
  for (const es of enemySlots) stampBaseSpice(es);

  if (archetype === 'central_spice') {
    // Colossal central spice sea!
    stampSpiceField(Math.floor(w * 0.5), Math.floor(h * 0.5), 9.5);
  } else {
    stampSpiceField(
      Math.floor(w * 0.5) + (isRandomized ? rng.int(-4, 4) : 0),
      Math.floor(h * 0.5) + (isRandomized ? rng.int(-4, 4) : 0),
      5.5
    );
    if (isRandomized) {
      const extraPatches = archetype === 'open_desert' ? 4 : 2;
      for (let i = 0; i < extraPatches; i++) {
        stampSpiceField(rng.int(10, w - 11), rng.int(10, h - 11), 3.6 + rng.next() * 1.8);
      }
    }
  }

  // Carve guaranteed clear desert corridors between EVERY pair of bases so mountains never seal off a faction
  const allBaseCenters = [
    { x: playerBaseX, y: playerBaseY },
    ...enemySlots.map((s) => ({ x: s.x, y: s.y })),
  ];
  const carveCorridor = (ax: number, ay: number, bx: number, by: number) => {
    for (let i = 0; i <= 42; i++) {
      const t = i / 42;
      const cx = Math.round(ax + (bx - ax) * t);
      const cy = Math.round(ay + (by - ay) * t);
      for (let oy = -2; oy <= 2; oy++) {
        for (let ox = -2; ox <= 2; ox++) {
          const tx = cx + ox;
          const ty = cy + oy;
          if (tx >= 1 && tx < w - 1 && ty >= 1 && ty < h - 1) {
            if (tiles[ty * w + tx].terrain === 'mountain') {
              tiles[ty * w + tx].terrain = 'sand';
            }
          }
        }
      }
    }
  };
  for (let i = 0; i < allBaseCenters.length; i++) {
    for (let j = i + 1; j < allBaseCenters.length; j++) {
      carveCorridor(allBaseCenters[i].x, allBaseCenters[i].y, allBaseCenters[j].x, allBaseCenters[j].y);
    }
  }

  // Create independent EnemyFaction objects (1..3 rival houses!)
  const enemyTeams: EnemyTeam[] = ['enemy', 'enemy2', 'enemy3'];
  const enemyFactions: EnemyFaction[] = enemyHouseList.map((house, idx) => {
    const slot = enemySlots[idx];
    const startCreds = Math.round(
      mission.enemyCredits * diff.enemyCreditsMult * (idx === 0 ? 1 : 0.9)
    );
    return {
      team: enemyTeams[idx],
      house,
      econ: createEmptyEconomy(startCreds),
      aiState: {
        attackTimer:
          mission.aiAttackInterval * diff.aiAttackIntervalMult +
          diff.aiInitialGraceSeconds +
          idx * 16,
        buildTimer: Math.round((8 + idx * 3) * diff.aiBuildDelayMult),
        waveCount: 0,
        baseCenterX: slot.x,
        baseCenterY: slot.y,
        defendTargetId: null,
      },
    };
  });

  const state: GameState = {
    mission,
    difficulty,
    diplomacy,
    isSkirmish,
    mapArchetype: archetype,
    cheats: {
      revealMap: false,
      instantBuild: false,
      godMode: false,
      used: false,
    },
    playerHouse: mission.house,
    mapWidth: w,
    mapHeight: h,
    tiles,
    buildings: [],
    units: [],
    projectiles: [],
    particles: [],
    decals: [],
    worms: [],
    markers: [],
    alerts: [],
    playerEcon: createEmptyEconomy(Math.round(mission.startingCredits * diff.playerCreditsMult)),
    enemyEcon: enemyFactions[0].econ,
    enemyFactions,
    nextEntityId: 1,
    time: 0,
    paused: false,
    gameSpeed: 1,
    status: 'playing',
    stats: {
      spiceHarvested: 0,
      unitsLost: 0,
      unitsDestroyed: 0,
      buildingsDestroyed: 0,
    },
    aiState: enemyFactions[0].aiState,
    playerBaseX,
    playerBaseY,
    selectedSiteId: null,
    placingBuilding: null,
    attackMoveMode: false,
    superweaponTargetMode: false,
    camera: {
      x: playerBaseX + 2,
      y: playerBaseY + 2,
      zoom: 1.0,
      targetZoom: 1.0,
      vx: 0,
      vy: 0,
      yaw: 0,
      targetYaw: 0,
      pitch: 0.92,
      targetPitch: 0.92,
    },
    fogDirty: true,
    minimapDirty: true,
    terrainDirtyTiles: [],
    screenShake: 0,
  };

  // Helper to spawn starting buildings cleanly on concrete
  const placeStartingBuilding = (
    type: BuildingType,
    tx: number,
    ty: number,
    team: Team,
    house: HouseId,
    inwardX: number
  ) => {
    const def = BUILDINGS[type];
    const clampedX = Math.max(1, Math.min(w - def.width - 1, tx));
    const clampedY = Math.max(1, Math.min(h - def.height - 1, ty));

    for (let y = clampedY; y < clampedY + def.height; y++) {
      for (let x = clampedX; x < clampedX + def.width; x++) {
        const tile = state.tiles[y * w + x];
        tile.terrain = 'concrete';
        tile.spice = 0;
        tile.concreteOwner = team;
      }
    }

    const id = state.nextEntityId++;
    const b: Building = {
      id,
      type,
      team,
      house,
      tileX: clampedX,
      tileY: clampedY,
      width: def.width,
      height: def.height,
      hp: def.hp,
      maxHp: def.hp,
      onConcreteRatio: 1,
      turretAngle: team === 'player' ? Math.PI * 0.25 : -Math.PI * 0.75,
      recoil: 0,
      cooldown: 0,
      repairing: false,
      rallyX: Math.max(2, Math.min(w - 2, clampedX + def.width / 2 + inwardX * 2.5)),
      rallyY: Math.max(2, Math.min(h - 2, clampedY + def.height + 1.5)),
      selected: false,
      animPhase: Math.random() * 10,
      dockedHarvesterId: null,
      superweaponCooldown: type === 'palace' ? 45 : 0,
      superweaponMaxCooldown: 75,
    };

    for (let y = clampedY; y < clampedY + def.height; y++) {
      for (let x = clampedX; x < clampedX + def.width; x++) {
        state.tiles[y * w + x].buildingId = id;
      }
    }
    state.buildings.push(b);
  };

  const spawnStartingUnit = (
    type: UnitType,
    tx: number,
    ty: number,
    team: Team,
    house: HouseId,
    inwardX: number,
    inwardY: number
  ) => {
    const def = UNITS[type];
    let sx = Math.max(1.5, Math.min(w - 1.5, tx + 0.5));
    let sy = Math.max(1.5, Math.min(h - 1.5, ty + 0.5));
    const tile = state.tiles[Math.floor(sy) * w + Math.floor(sx)];
    if (tile.buildingId !== null || (!def.isInfantry && tile.terrain === 'mountain')) {
      sx = Math.max(1.5, Math.min(w - 1.5, sx + inwardX * 2));
      sy = Math.max(1.5, Math.min(h - 1.5, sy + inwardY * 2));
    }
    const id = state.nextEntityId++;
    const unit: Unit = {
      id,
      type,
      team,
      house,
      originalTeam: team,
      originalHouse: house,
      deviatedTimer: 0,
      x: sx,
      y: sy,
      vx: 0,
      vy: 0,
      angle: Math.atan2(inwardY, inwardX),
      turretAngle: Math.atan2(inwardY, inwardX),
      recoil: 0,
      hp: def.hp,
      maxHp: def.hp,
      order: type === 'harvester' ? 'harvest' : 'idle',
      targetX: sx,
      targetY: sy,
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
      lastPosX: sx,
      lastPosY: sy,
    };
    state.units.push(unit);
  };

  // Player starting base & units
  for (const sb of mission.playerStartBuildings) {
    placeStartingBuilding(
      sb.type,
      playerBaseX + sb.dx * playerSlot.inwardX,
      playerBaseY + sb.dy * playerSlot.inwardY,
      'player',
      mission.house,
      playerSlot.inwardX
    );
  }
  for (const su of mission.playerStartUnits) {
    spawnStartingUnit(
      su.type,
      playerBaseX + su.dx * playerSlot.inwardX,
      playerBaseY + su.dy * playerSlot.inwardY,
      'player',
      mission.house,
      playerSlot.inwardX,
      playerSlot.inwardY
    );
  }
  spawnStartingUnit(
    'builder',
    playerBaseX + 2 * playerSlot.inwardX,
    playerBaseY,
    'player',
    mission.house,
    playerSlot.inwardX,
    playerSlot.inwardY
  );

  // Enemy 1 starting base & units (respecting corner inward direction so bases never clip off-map)
  const e0 = enemyFactions[0];
  const s0 = enemySlots[0];
  for (const eb of mission.enemyStartBuildings) {
    // Mission offsets were written for SE corner (inwardX = -1, inwardY = -1 for dx < 0, dy >= 0)
    const ox = s0.inwardX === -1 ? eb.dx : -eb.dx;
    const oy = s0.inwardY === -1 ? eb.dy : -eb.dy;
    placeStartingBuilding(
      eb.type,
      s0.x + ox,
      s0.y + oy,
      e0.team,
      mission.secondEnemyHouse ? e0.house : (eb.house ?? e0.house),
      s0.inwardX
    );
  }
  for (const eu of mission.enemyStartUnits) {
    const ox = s0.inwardX === -1 ? eu.dx : -eu.dx;
    const oy = s0.inwardY === -1 ? eu.dy : -eu.dy;
    spawnStartingUnit(
      eu.type,
      s0.x + ox,
      s0.y + oy,
      e0.team,
      mission.secondEnemyHouse ? e0.house : (eu.house ?? e0.house),
      s0.inwardX,
      s0.inwardY
    );
  }

  // Independent 2nd & 3rd Enemy Faction bases (in their own distinct corners with their own colors & tech!)
  for (let fi = 1; fi < enemyFactions.length; fi++) {
    const fac = enemyFactions[fi];
    const slot = enemySlots[fi];
    const ix = slot.inwardX;
    const iy = slot.inwardY;

    placeStartingBuilding('conyard', slot.x, slot.y, fac.team, fac.house, ix);
    placeStartingBuilding('windtrap', slot.x + 3 * ix, slot.y, fac.team, fac.house, ix);
    placeStartingBuilding('refinery', slot.x, slot.y + 3 * iy, fac.team, fac.house, ix);
    if (mission.techLevel >= 6 && !isSkirmish) {
      placeStartingBuilding('windtrap', slot.x + 5 * ix, slot.y, fac.team, fac.house, ix);
      placeStartingBuilding('outpost', slot.x + 3 * ix, slot.y + 3 * iy, fac.team, fac.house, ix);
    }

    spawnStartingUnit('harvester', slot.x + 1 * ix, slot.y + 5 * iy, fac.team, fac.house, ix, iy);
    spawnStartingUnit('combat_tank', slot.x + 4 * ix, slot.y + 2 * iy, fac.team, fac.house, ix, iy);
    spawnStartingUnit('quad', slot.x + 5 * ix, slot.y + 4 * iy, fac.team, fac.house, ix, iy);
    if (mission.techLevel >= 6) {
      const special: UnitType =
        fac.house === 'atreides'
          ? 'sonic_tank'
          : fac.house === 'ordos'
            ? 'deviator'
            : fac.house === 'harkonnen' || fac.house === 'emperor'
              ? 'devastator'
              : 'siege_tank';
      spawnStartingUnit(special, slot.x + 6 * ix, slot.y + 3 * iy, fac.team, fac.house, ix, iy);
    } else if (mission.techLevel >= 5) {
      spawnStartingUnit('siege_tank', slot.x + 5 * ix, slot.y + 2 * iy, fac.team, fac.house, ix, iy);
    }
  }

  // Spawn Sandworms on sandy mid-map tiles if mission has sandworms
  if (mission.hasSandworm) {
    for (let i = 0; i < mission.wormCount; i++) {
      let wx = Math.floor(w * (i === 0 ? 0.5 : 0.35));
      let wy = Math.floor(h * (i === 0 ? 0.5 : 0.65));
      for (let tries = 0; tries < 60; tries++) {
        const cx = rng.int(10, w - 11);
        const cy = rng.int(10, h - 11);
        const t = state.tiles[cy * w + cx].terrain;
        const farFromAllBases = allBaseCenters.every((b) => Math.hypot(cx - b.x, cy - b.y) > 15);
        if (farFromAllBases && (t === 'sand' || t === 'dunes' || t === 'spice_thin')) {
          wx = cx;
          wy = cy;
          break;
        }
      }
      const segments: Array<{ x: number; y: number }> = [];
      for (let s = 0; s < 7; s++) {
        segments.push({ x: wx + 0.5 - s * 0.4, y: wy + 0.5 });
      }
      const worm: Sandworm = {
        id: state.nextEntityId++,
        x: wx + 0.5,
        y: wy + 0.5,
        angle: rng.range(0, Math.PI * 2),
        targetUnitId: null,
        state: 'roaming',
        stateTimer: 8 + rng.range(0, 6),
        hp: 750,
        maxHp: 750,
        segments,
        emergeProgress: 0,
        rippleTimer: 0,
      };
      state.worms.push(worm);
    }
  }

  return state;
}
