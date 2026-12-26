import { BUILDINGS, DIFFICULTIES, UNITS } from '../data/definitions';
import {
  Building,
  BuildingType,
  DifficultyId,
  GameState,
  HouseId,
  MissionConfig,
  Sandworm,
  Team,
  TeamEconomy,
  Tile,
  Unit,
  UnitType,
} from '../types';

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

export function createInitialGameState(
  mission: MissionConfig,
  difficulty: DifficultyId = 'normal'
): GameState {
  const diff = DIFFICULTIES[difficulty];
  const rng = new SeededRng(mission.seed);
  const w = mission.mapWidth;
  const h = mission.mapHeight;
  const tiles: Tile[] = new Array(w * h);

  // Player base top-left quadrant, enemy base bottom-right quadrant (varies slightly by seed)
  const playerBaseX = 6 + rng.int(0, 3);
  const playerBaseY = 6 + rng.int(0, 3);
  const enemyBaseX = w - 10 - rng.int(0, 3);
  const enemyBaseY = h - 10 - rng.int(0, 3);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const n = fbm(x, y, mission.seed);
      const spiceN = fbm(x + 41, y + 73, mission.seed + 99);
      let terrain: Tile['terrain'] = 'sand';
      let spice = 0;

      if (n > 0.67) {
        terrain = 'rock';
      } else if (n > 0.54) {
        terrain = 'dunes';
      }

      if (terrain === 'rock' && n > 0.8) {
        terrain = 'mountain';
      }

      if ((terrain === 'sand' || terrain === 'dunes') && spiceN > 0.63) {
        if (spiceN > 0.72) {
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

  // Stamp guaranteed rock plateaus for player and enemy bases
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

  // Also add 2-3 mid-map expansion rock islands
  stampRockPlateau(playerBaseX + 2, playerBaseY + 2, 7, 6);
  stampRockPlateau(enemyBaseX - 1, enemyBaseY + 1, 8, 7);
  stampRockPlateau(Math.floor(w * 0.25), Math.floor(h * 0.75), 5, 4);
  stampRockPlateau(Math.floor(w * 0.75), Math.floor(h * 0.25), 5, 4);

  // Stamp guaranteed lush spice fields near both bases and mid-map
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

  stampSpiceField(playerBaseX + 11, playerBaseY + 4, 4.2);
  stampSpiceField(playerBaseX + 3, playerBaseY + 12, 4.0);
  stampSpiceField(enemyBaseX - 10, enemyBaseY - 3, 4.2);
  stampSpiceField(enemyBaseX - 3, enemyBaseY - 11, 4.0);
  stampSpiceField(Math.floor(w * 0.5), Math.floor(h * 0.5), 5.5);

  // Ensure a clear desert corridor between player and enemy so units never get trapped by mountains
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const cx = Math.round(playerBaseX + (enemyBaseX - playerBaseX) * t);
    const cy = Math.round(playerBaseY + (enemyBaseY - playerBaseY) * t);
    for (let oy = -2; oy <= 2; oy++) {
      for (let ox = -2; ox <= 2; ox++) {
        const tx = cx + ox;
        const ty = cy + oy;
        if (tx >= 1 && tx < w - 1 && ty >= 1 && ty < h - 1) {
          const tile = tiles[ty * w + tx];
          if (tile.terrain === 'mountain') {
            tile.terrain = 'sand';
          }
        }
      }
    }
  }

  const state: GameState = {
    mission,
    difficulty,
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
    enemyEcon: createEmptyEconomy(Math.round(mission.enemyCredits * diff.enemyCreditsMult)),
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
    aiState: {
      attackTimer: mission.aiAttackInterval * diff.aiAttackIntervalMult + diff.aiInitialGraceSeconds,
      buildTimer: Math.round(8 * diff.aiBuildDelayMult),
      waveCount: 0,
      baseCenterX: enemyBaseX,
      baseCenterY: enemyBaseY,
      defendTargetId: null,
    },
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
    house: HouseId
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
      rallyX: clampedX + def.width / 2 + (team === 'player' ? 2.5 : -2.5),
      rallyY: clampedY + def.height + 1.5,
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
    house: HouseId
  ) => {
    const def = UNITS[type];
    let sx = Math.max(1.5, Math.min(w - 1.5, tx + 0.5));
    let sy = Math.max(1.5, Math.min(h - 1.5, ty + 0.5));
    const tile = state.tiles[Math.floor(sy) * w + Math.floor(sx)];
    if (tile.buildingId !== null || (!def.isInfantry && tile.terrain === 'mountain')) {
      sx += team === 'player' ? 2 : -2;
      sy += 2;
      sx = Math.max(1.5, Math.min(w - 1.5, sx));
      sy = Math.max(1.5, Math.min(h - 1.5, sy));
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
      angle: team === 'player' ? Math.PI * 0.25 : -Math.PI * 0.75,
      turretAngle: team === 'player' ? Math.PI * 0.25 : -Math.PI * 0.75,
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

  for (const sb of mission.playerStartBuildings) {
    placeStartingBuilding(sb.type, playerBaseX + sb.dx, playerBaseY + sb.dy, 'player', mission.house);
  }
  for (const su of mission.playerStartUnits) {
    spawnStartingUnit(su.type, playerBaseX + su.dx, playerBaseY + su.dy, 'player', mission.house);
  }

  spawnStartingUnit('builder', playerBaseX + 2, playerBaseY, 'player', mission.house);

  for (const eb of mission.enemyStartBuildings) {
    placeStartingBuilding(
      eb.type,
      enemyBaseX + eb.dx,
      enemyBaseY + eb.dy,
      'enemy',
      eb.house ?? mission.enemyHouse
    );
  }
  for (const eu of mission.enemyStartUnits) {
    spawnStartingUnit(
      eu.type,
      enemyBaseX + eu.dx,
      enemyBaseY + eu.dy,
      'enemy',
      eu.house ?? mission.enemyHouse
    );
  }

  // Spawn Sandworms on sandy mid-map tiles if mission has sandworms
  if (mission.hasSandworm) {
    for (let i = 0; i < mission.wormCount; i++) {
      let wx = Math.floor(w * (i === 0 ? 0.5 : 0.35));
      let wy = Math.floor(h * (i === 0 ? 0.5 : 0.65));
      for (let tries = 0; tries < 60; tries++) {
        const cx = rng.int(12, w - 13);
        const cy = rng.int(12, h - 13);
        const t = state.tiles[cy * w + cx].terrain;
        const farFromBases =
          Math.hypot(cx - playerBaseX, cy - playerBaseY) > 20 &&
          Math.hypot(cx - enemyBaseX, cy - enemyBaseY) > 16;
        if (farFromBases && (t === 'sand' || t === 'dunes' || t === 'spice_thin')) {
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
