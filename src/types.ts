export type HouseId = 'atreides' | 'harkonnen' | 'ordos' | 'emperor';
export type PlayableHouseId = 'atreides' | 'harkonnen' | 'ordos';
export type EnemyTeam = 'enemy' | 'enemy2' | 'enemy3';
export type Team = 'player' | EnemyTeam;
export type DifficultyId = 'easy' | 'normal' | 'hard';
export type DiplomacyMode = 'coalition' | 'ffa';
export type MapArchetype = 'random' | 'open_desert' | 'mountain_pass' | 'central_spice' | 'rock_islands';

export interface SkirmishConfig {
  house: PlayableHouseId;
  opponentCount: 1 | 2 | 3;
  diplomacy: DiplomacyMode;
  archetype: MapArchetype;
  difficulty: DifficultyId;
  techLevel: 5 | 9;
  hasSandworm: boolean;
}

export type TerrainType =
  | 'sand'
  | 'dunes'
  | 'spice_thin'
  | 'spice_thick'
  | 'rock'
  | 'concrete'
  | 'mountain';

export type BuildingType =
  | 'conyard'
  | 'slab'
  | 'slab4'
  | 'windtrap'
  | 'refinery'
  | 'silo'
  | 'barracks'
  | 'light_factory'
  | 'heavy_factory'
  | 'outpost'
  | 'turret'
  | 'rocket_turret'
  | 'repair_pad'
  | 'palace';

export type UnitType =
  | 'infantry'
  | 'trooper'
  | 'trike'
  | 'raider'
  | 'quad'
  | 'harvester'
  | 'combat_tank'
  | 'siege_tank'
  | 'launcher'
  | 'sonic_tank'
  | 'devastator'
  | 'deviator'
  | 'builder'
  | 'mcv'
  | 'fremen'
  | 'saboteur';

export type WeaponType =
  | 'rifle'
  | 'autocannon'
  | 'raider_cannon'
  | 'rocket'
  | 'quad_rocket'
  | 'fremen_rocket'
  | 'cannon'
  | 'heavy_cannon'
  | 'missile'
  | 'sonic'
  | 'plasma'
  | 'deviator_gas'
  | 'turret_cannon'
  | 'turret_rocket'
  | 'sabotage';

export type ArmorClass = 'infantry' | 'light' | 'heavy' | 'structure';

export interface HouseDef {
  id: HouseId;
  name: string;
  subtitle: string;
  mentatName: string;
  mentatTitle: string;
  color: string;
  colorLight: string;
  colorDark: string;
  description: string;
  strengths: string[];
  specialUnit: UnitType;
  superweaponName: string;
  superweaponDesc: string;
}

export interface WeaponDef {
  id: WeaponType;
  damage: number;
  range: number; // in tiles
  cooldown: number; // seconds
  projectileSpeed: number; // tiles per second
  splashRadius: number; // tiles
  damageVs: Record<ArmorClass, number>;
  burst?: number;
  homing?: boolean;
  inaccuracy?: number; // scatter radius in tiles for unguided artillery
  lineEffect?: boolean; // sonic wave
  deviateDuration?: number; // seconds
  color: string;
  sound: 'rifle' | 'cannon' | 'heavy_cannon' | 'missile' | 'sonic' | 'plasma' | 'explosion';
}

export interface BuildingDef {
  id: BuildingType;
  name: string;
  shortName: string;
  description: string;
  cost: number;
  buildTime: number; // seconds
  hp: number;
  width: number; // tiles
  height: number; // tiles
  power: number; // positive produces, negative consumes
  spiceCapacity: number;
  sight: number; // tiles
  techLevel: number; // 1..9
  requires?: BuildingType[];
  houses?: HouseId[];
  isSlab?: boolean;
  weapon?: WeaponType;
  produces?: 'building' | 'infantry' | 'light' | 'heavy';
  canRally?: boolean;
  requiresPowerToFire?: boolean;
}

export interface UnitDef {
  id: UnitType;
  name: string;
  shortName: string;
  description: string;
  cost: number;
  buildTime: number; // seconds
  hp: number;
  speed: number; // tiles per second
  turnSpeed: number; // radians per second
  sight: number; // tiles
  armor: ArmorClass;
  weapon?: WeaponType;
  isInfantry?: boolean;
  hasTurret?: boolean;
  harvesterCapacity?: number;
  techLevel: number; // 1..9
  producer: Producer;
  requires?: BuildingType[];
  houses?: HouseId[];
  radius: number; // collision radius in tiles
}

export interface Tile {
  x: number;
  y: number;
  terrain: TerrainType;
  spice: number; // 0..100
  variant: number; // 0..3 deterministic visual variation
  elevation: number;
  explored: boolean;
  visible: boolean;
  buildingId: number | null;
  concreteOwner: Team | null;
}

export interface QueueItem {
  kind: 'building' | 'unit';
  type: BuildingType | UnitType;
  progress: number; // 0..1
  totalTime: number;
  costPaid: number;
  producerId?: number;
}

export interface ConstructionSite extends QueueItem {
  kind: 'building';
  type: BuildingType;
  id: number;
  tileX: number;
  tileY: number;
  activeWorkers: number;
}

export interface Building {
  id: number;
  type: BuildingType;
  team: Team;
  house: HouseId;
  tileX: number;
  tileY: number;
  width: number;
  height: number;
  hp: number;
  maxHp: number;
  onConcreteRatio: number;
  turretAngle: number;
  recoil: number;
  cooldown: number;
  repairing: boolean;
  rallyX: number;
  rallyY: number;
  selected: boolean;
  animPhase: number;
  dockedHarvesterId: number | null;
  superweaponCooldown: number;
  superweaponMaxCooldown: number;
}

export type UnitOrderType =
  | 'idle'
  | 'move'
  | 'attack_move'
  | 'attack'
  | 'harvest'
  | 'return_spice'
  | 'repair'
  | 'build'
  | 'guard';

export interface Unit {
  id: number;
  type: UnitType;
  team: Team;
  house: HouseId;
  originalTeam: Team;
  originalHouse: HouseId;
  deviatedTimer: number;
  x: number; // world tile coordinates (float)
  y: number;
  vx: number;
  vy: number;
  angle: number;
  turretAngle: number;
  recoil: number;
  hp: number;
  maxHp: number;
  order: UnitOrderType;
  buildOrders?: number[];
  targetX: number;
  targetY: number;
  targetEntityId: number | null;
  path: Array<{ x: number; y: number }>;
  waypoints: Array<{ x: number; y: number; attackMove: boolean }>;
  pathRecalcTimer: number;
  cooldown: number;
  spiceLoad: number;
  harvestTimer: number;
  unloadTimer: number;
  selected: boolean;
  controlGroup: number | null;
  trackTimer: number;
  stealth: boolean;
  stuckTimer: number;
  lastPosX: number;
  lastPosY: number;
}

export interface Projectile {
  id: number;
  weapon: WeaponType;
  team: Team;
  house: HouseId;
  x: number;
  y: number;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  targetEntityId: number | null;
  vx: number;
  vy: number;
  speed: number;
  age: number;
  maxAge: number;
  hitIds?: Set<number>; // for sonic piercing wave
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  maxSize: number;
  alpha: number;
  color: string;
  age: number;
  maxAge: number;
  kind: 'smoke' | 'spark' | 'explosion' | 'dust' | 'sonic' | 'gas' | 'spice' | 'ring' | 'worm_sand';
}

export interface Decal {
  x: number;
  y: number;
  angle: number;
  kind: 'track' | 'crater' | 'scorch' | 'blood';
  age: number;
  maxAge: number;
  size: number;
}

export interface Sandworm {
  id: number;
  x: number;
  y: number;
  angle: number;
  targetUnitId: number | null;
  state: 'roaming' | 'hunting' | 'emerging' | 'fleeing' | 'retreating';
  stateTimer: number;
  hp: number;
  maxHp: number;
  segments: Array<{ x: number; y: number }>;
  emergeProgress: number; // 0..1
  rippleTimer: number;
}

export interface CommandMarker {
  x: number;
  y: number;
  kind: 'move' | 'attack' | 'rally' | 'superweapon';
  age: number;
  maxAge: number;
}

export interface AlertMessage {
  id: number;
  text: string;
  severity: 'info' | 'warning' | 'danger' | 'success';
  time: number;
  worldX?: number;
  worldY?: number;
}

export type Producer = 'conyard' | 'refinery' | 'barracks' | 'light_factory' | 'heavy_factory';

export interface TeamEconomy {
  credits: number;
  displayCredits: number;
  spiceCapacity: number;
  powerProduced: number;
  powerConsumed: number;
  hasRadar: boolean;
  buildingQueue: ConstructionSite[];
  unitQueues: Record<Producer, QueueItem[]>;
}

export interface MissionConfig {
  id: string;
  level: number; // 1..9
  house: PlayableHouseId;
  regionId: string;
  regionName: string;
  title: string;
  subtitle: string;
  briefing: string;
  objectiveText: string;
  objectiveType: 'harvest' | 'destroy_all';
  harvestTarget?: number;
  mapWidth: number;
  mapHeight: number;
  seed: number;
  techLevel: number;
  startingCredits: number;
  enemyHouse: HouseId;
  secondEnemyHouse?: HouseId;
  thirdEnemyHouse?: HouseId;
  mapArchetype?: MapArchetype;
  enemyCredits: number;
  aiAggression: number; // 0..1
  aiAttackInterval: number; // seconds
  hasSandworm: boolean;
  wormCount: number;
  playerStartBuildings: Array<{ type: BuildingType; dx: number; dy: number }>;
  playerStartUnits: Array<{ type: UnitType; dx: number; dy: number }>;
  enemyStartBuildings: Array<{ type: BuildingType; dx: number; dy: number; house?: HouseId }>;
  enemyStartUnits: Array<{ type: UnitType; dx: number; dy: number; house?: HouseId }>;
  unlocksText: string;
}

export interface ArrakisRegion {
  id: string;
  name: string;
  level: number;
  polygon: Array<[number, number]>; // 0..1000 SVG coordinates
  labelX: number;
  labelY: number;
}

export interface CampaignProgress {
  completedLevels: Record<PlayableHouseId, number[]>;
  stats: {
    missionsWon: number;
    unitsDestroyed: number;
    spiceHarvested: number;
  };
}

export interface CheatFlags {
  revealMap: boolean;
  instantBuild: boolean;
  godMode: boolean;
  used: boolean;
}

export interface EnemyAiState {
  attackTimer: number;
  buildTimer: number;
  waveCount: number;
  baseCenterX: number;
  baseCenterY: number;
  defendTargetId: number | null;
}

export interface EnemyFaction {
  team: EnemyTeam;
  house: HouseId;
  econ: TeamEconomy;
  aiState: EnemyAiState;
}

export interface GameState {
  mission: MissionConfig;
  difficulty: DifficultyId;
  diplomacy: DiplomacyMode;
  isSkirmish: boolean;
  mapArchetype: MapArchetype;
  cheats: CheatFlags;
  playerHouse: PlayableHouseId;
  mapWidth: number;
  mapHeight: number;
  tiles: Tile[]; // row-major y * mapWidth + x
  buildings: Building[];
  units: Unit[];
  projectiles: Projectile[];
  particles: Particle[];
  decals: Decal[];
  worms: Sandworm[];
  markers: CommandMarker[];
  alerts: AlertMessage[];
  playerEcon: TeamEconomy;
  enemyEcon: TeamEconomy;
  enemyFactions: EnemyFaction[];
  nextEntityId: number;
  time: number;
  paused: boolean;
  gameSpeed: number;
  status: 'playing' | 'victory' | 'defeat';
  stats: {
    spiceHarvested: number;
    unitsLost: number;
    unitsDestroyed: number;
    buildingsDestroyed: number;
  };
  aiState: EnemyAiState;
  playerBaseX: number;
  playerBaseY: number;
  selectedSiteId: number | null;
  placingBuilding: BuildingType | null;
  attackMoveMode: boolean;
  superweaponTargetMode: boolean;
  camera: {
    x: number; // world center in tiles
    y: number;
    zoom: number;
    targetZoom: number;
    vx: number;
    vy: number;
    yaw: number; // 3D camera azimuth angle in radians
    targetYaw: number;
    pitch: number; // 3D camera elevation pitch angle in radians
    targetPitch: number;
  };
  fogDirty: boolean;
  minimapDirty: boolean;
  terrainDirtyTiles: Array<{ x: number; y: number }>;
  screenShake: number;
}
