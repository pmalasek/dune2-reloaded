// Run with node --test tests/controls.test.mjs. Bundle TypeScript in memory without starting a server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'vite';

const [{ output }] = await build({
  configFile: false,
  logLevel: 'error',
  build: {
    write: false,
    minify: false,
    lib: { entry: 'tests/entry.mjs', formats: ['es'] },
  },
});
const sim = await import('data:text/javascript;base64,' + Buffer.from(output[0].code).toString('base64'));
const { getMissionForHouse, createInitialGameState, cancelTarget, unitActions } = sim;

const start = (level = 1) => createInitialGameState(getMissionForHouse('atreides', level));

test('cancel preview keeps credits and releases all targeting modes', () => {
  const state = start();
  state.placingBuilding = 'windtrap';
  const credits = state.playerEcon.credits;
  assert.equal(cancelTarget(state), true);
  assert.equal(state.placingBuilding, null);
  assert.equal(state.playerEcon.buildingQueue.length, 0);
  assert.equal(state.playerEcon.credits, credits);
  state.attackMoveMode = true;
  cancelTarget(state);
  state.superweaponTargetMode = true;
  cancelTarget(state);
  assert.equal(cancelTarget(state), false);
});

test('direct attack and cursor ignore an enemy in the fog', () => {
  const state = start();
  const enemy = state.units.find(u => u.team === 'enemy');
  const player = state.units.find(u => u.team === 'player');
  const tile = state.tiles[Math.floor(enemy.y) * state.mapWidth + Math.floor(enemy.x)];
  for (const visible of [false, true]) {
    tile.visible = visible;
    const id = visible ? enemy.id : null;
    assert.equal(sim.commandTarget(state, enemy.x, enemy.y).enemyId, id);
    sim.issueMoveOrAttackCommand(state, [player], enemy.x, enemy.y, false);
    assert.equal(player.targetEntityId, id);
    assert.equal(player.order, visible ? 'attack' : 'move');
  }
});

test('placement highlights the obstructed tile, not the whole footprint', () => {
  const state = start();
  const x = state.playerBaseX - 2;
  const y = state.playerBaseY;
  const index = y * state.mapWidth + x;
  assert.equal(sim.canPlaceBuilding(state, 'windtrap', x, y, 'player'), true);
  state.tiles[index].terrain = 'sand';
  const check = sim.checkPlacement(state, 'windtrap', x, y, 'player');
  assert.deepEqual([...check.blocked], [index]);
  assert.match(check.reason, /skálu/);
  assert.equal(sim.canPlaceBuilding(state, 'windtrap', x, y, 'player'), false);
});

test('first mission unlocks refinery after windtrap, sends a harvester and credits its delivery', () => {
  const state = start();
  assert.equal(sim.canBuildBuilding(state, 'outpost'), false);
  assert.equal(sim.canBuildBuilding(state, 'refinery'), false);
  const x = state.playerBaseX;
  const y = state.playerBaseY;
  for (const [type, tx, ty] of [['windtrap', x - 3, y], ['refinery', x - 1, y + 3]]) {
    assert(sim.queueBuilding(state, type, tx, ty));
    assert(!state.buildings.some(b => b.team === 'player' && b.type === type));
    for (let i = 0; i < 400 && state.playerEcon.buildingQueue.length; i++) sim.stepSimulation(state, .05);
    assert(state.buildings.some(b => b.team === 'player' && b.type === type && b.tileX === tx && b.tileY === ty));
  }
  assert.equal(state.playerEcon.credits, 200);
  assert(state.units.some(u => u.type === 'harvester' && u.order === 'harvest'));
  for (let i = 0; i < 1100 && !state.stats.spiceHarvested; i++) sim.stepSimulation(state, .05);
  assert(state.stats.spiceHarvested > 0);
  advance(state, 1);
  assert(sim.queueUnit(state, 'harvester'));
});

test('deploy is exclusive to a single MCV and never detonates a tank', () => {
  const mcv = { type: 'mcv' };
  const tank = { type: 'devastator' };
  assert(unitActions([mcv]).includes('deploy'));
  assert(!unitActions([tank]).includes('deploy'));
  assert(!unitActions([tank, mcv]).includes('deploy'));
  assert(!unitActions([{ type: 'harvester' }]).includes('attack'));
});

test('mouse scroll uses all battlefield edges and ignores the panels outside', () => {
  const edge = (x, y) => sim.edgeDirection(x, y, 800, 600);
  for (const [x, dx] of [[0, -1], [400, 0], [799, 1]]) {
    for (const [y, dy] of [[0, -1], [300, 0], [599, 1]]) {
      const result = edge(x, y);
      if (dx || dy) assert.deepEqual([result.dx, result.dy], [dx, dy]);
      else assert.equal(result, null);
    }
  }
  for (const [x, y] of [[-1, 200], [800, 10], [10, -1], [100, 600], [20, 20]]) {
    assert.equal(edge(x, y), null);
  }
});

function advance(state, seconds) {
  for (let i = 0; i < seconds * 20; i++) sim.stepSimulation(state, .05);
}

test('invalid placements cost nothing, sites reserve land, cancellation refunds only that site once', () => {
  const state = start();
  const x = state.playerBaseX, y = state.playerBaseY;
  const econ = state.playerEcon;
  const before = econ.credits;
  assert(!sim.queueBuilding(state, 'windtrap', x, y));
  assert(!sim.queueBuilding(state, 'refinery', x - 3, y));
  assert(sim.queueBuilding(state, 'windtrap', x - 3, y));
  assert(!sim.queueBuilding(state, 'windtrap', x - 2, y));
  assert(!sim.queueBuilding(state, 'slab', x - 3, y));
  assert.equal(econ.credits, before - 300);
  assert(!sim.canBuildBuilding(state, 'refinery'));
  assert(sim.queueBuilding(state, 'slab', x - 1, y + 2));
  const [windtrap, slab] = econ.buildingQueue;
  advance(state, 2);
  assert(windtrap.progress > 0 && !slab.progress);
  sim.cancelSite(state, windtrap);
  sim.cancelSite(state, windtrap);
  assert.equal(econ.credits, before - 10);
  assert(sim.canPlaceBuilding(state, 'windtrap', x - 3, y, 'player'));
  advance(state, 4);
  assert.equal(econ.buildingQueue.length, 0);
  assert.equal(state.tiles[(y + 2) * state.mapWidth + x - 1].terrain, 'concrete');
});

test('builders stop when redirected, resume with right click, and work together', () => {
  const state = start();
  const x = state.playerBaseX, y = state.playerBaseY;
  assert(sim.queueUnit(state, 'builder'));
  advance(state, 5.2);
  const workers = state.units.filter(u => u.type === 'builder');
  assert.equal(workers.length, 2);
  assert(sim.queueBuilding(state, 'windtrap', x - 3, y));
  const [site] = state.playerEcon.buildingQueue;
  advance(state, .25);
  assert.equal(site.progress, 0);
  sim.issueMoveOrAttackCommand(state, workers, x + 3, y + 4, false);
  advance(state, 3);
  assert.equal(site.progress, 0);
  sim.issueMoveOrAttackCommand(state, workers, x - 2, y + 1, false);
  advance(state, 3);
  assert.equal(site.activeWorkers, 2);
  advance(state, 3);
  assert.equal(state.playerEcon.buildingQueue.length, 0);
  assert(workers.every(u => u.order === 'idle'));
});

test('first refinery sells extra harvesters without a heavy factory, charges once and starts harvesting', () => {
  const state = start();
  const x = state.playerBaseX, y = state.playerBaseY;
  assert(!sim.queueUnit(state, 'harvester'));
  assert(sim.queueBuilding(state, 'windtrap', x - 3, y));
  advance(state, 9);
  assert(sim.queueBuilding(state, 'refinery', x - 1, y + 3));
  advance(state, 12);
  const econ = state.playerEcon;
  const trucks = () => state.units.filter(u => u.team === 'player' && u.type === 'harvester');
  assert.equal(trucks().length, 1);
  assert(!sim.queueUnit(state, 'harvester'));
  assert.equal(econ.credits, 200);
  econ.credits = 320;
  assert(sim.queueUnit(state, 'harvester'));
  assert.equal(econ.credits, 0);
  sim.cancelUnitQueue(state, 'harvester');
  assert.equal(econ.credits, 320);
  assert(sim.queueUnit(state, 'harvester'));
  advance(state, 8);
  assert.equal(trucks().length, 1);
  advance(state, .6);
  assert.equal(trucks().length, 2);
  assert.equal(trucks()[1].order, 'harvest');
  assert.equal(econ.unitQueues.refinery.length, 0);
});

test('all houses start with an accessible builder and can place a first site in every mission', () => {
  for (const house of ['atreides', 'ordos', 'harkonnen']) {
    for (let level = 1; level <= 9; level++) {
      const state = createInitialGameState(getMissionForHouse(house, level));
      const workers = state.units.filter(u => u.team === 'player' && u.type === 'builder');
      assert.equal(workers.length, 1);
      const worker = workers[0];
      assert.equal(state.tiles[Math.floor(worker.y) * state.mapWidth + Math.floor(worker.x)].buildingId, null);
      const x = state.playerBaseX, y = state.playerBaseY;
      assert(sim.queueBuilding(state, 'windtrap', x - 2, y), house + level);
      advance(state, 16);
      assert(state.buildings.some(b => b.type === 'windtrap' && b.tileX === x - 2 && b.tileY === y), house + level);
    }
  }
});

test('refinery and heavy factory can both deliver paid harvesters and use separate queues', () => {
  const state = start(9);
  const econ = state.playerEcon;
  const before = econ.credits;
  const count = () => state.units.filter(u => u.type === 'harvester' && u.team === 'player').length;
  const initial = count();
  for (const type of ['refinery', 'heavy_factory']) {
    for (const b of state.buildings) b.selected = b.type === type && b.team === 'player';
    assert(sim.queueUnit(state, 'harvester'));
    assert.equal(econ.unitQueues[type].length, 1);
  }
  assert.equal(econ.credits, before - 640);
  advance(state, 18);
  assert.equal(count(), initial + 2);
});

test('multiple workers can build independently and one worker can chain two placements', () => {
  const state = start();
  const x = state.playerBaseX, y = state.playerBaseY;
  assert(sim.queueUnit(state, 'builder'));
  advance(state, 5.2);
  const workers = state.units.filter(u => u.type === 'builder');
  workers[0].selected = true;
  assert(sim.queueBuilding(state, 'windtrap', x - 3, y));
  assert(sim.queueBuilding(state, 'slab', x - 1, y + 2));
  workers[0].selected = false;
  workers[1].selected = true;
  assert(sim.queueBuilding(state, 'windtrap', x + 1, y - 2));
  advance(state, 3);
  const [a, b, c] = state.playerEcon.buildingQueue;
  assert(a.progress > 0 && c.progress > 0 && b.progress === 0);
  advance(state, 10);
  assert.equal(state.playerEcon.buildingQueue.length, 0);
  assert.equal(state.tiles[(y + 2) * state.mapWidth + x - 1].terrain, 'concrete');
});

test('difficulty presets scale starting credits and initial AI attack timer', () => {
  const mission = getMissionForHouse('atreides', 6);
  const easy = createInitialGameState(mission, 'easy');
  const normal = createInitialGameState(mission, 'normal');
  const hard = createInitialGameState(mission, 'hard');
  assert(easy.playerEcon.credits > normal.playerEcon.credits);
  assert(normal.playerEcon.credits > hard.playerEcon.credits);
  assert(easy.enemyEcon.credits < normal.enemyEcon.credits);
  assert(easy.aiState.attackTimer > normal.aiState.attackTimer);
  assert(normal.aiState.attackTimer > hard.aiState.attackTimer);
});

test('cheat console codes grant credits, reveal map, instant build, god mode, spawn units, and win', () => {
  const state = start(6);
  const startCredits = state.playerEcon.credits;

  assert.equal(sim.executeCheat(state, 'neexistuje').ok, false);
  assert.equal(sim.executeCheat(state, 'spice must flow').ok, true);
  assert.equal(state.playerEcon.credits, startCredits + 5000);
  assert.equal(state.cheats.used, true);

  assert.equal(sim.executeCheat(state, 'prescience').ok, true);
  assert.equal(state.cheats.revealMap, true);
  assert(state.tiles.every((t) => t.visible && t.explored));

  assert.equal(sim.executeCheat(state, 'instant build').ok, true);
  const x = state.playerBaseX;
  const y = state.playerBaseY;
  assert(sim.queueBuilding(state, 'silo', x - 3, y));
  sim.stepSimulation(state, 0.05);
  assert(state.buildings.some((b) => b.team === 'player' && b.type === 'silo'));

  assert.equal(sim.executeCheat(state, 'god mode').ok, true);
  assert.equal(state.cheats.godMode, true);

  const beforeUnits = state.units.length;
  assert.equal(sim.executeCheat(state, 'fremen').ok, true);
  assert.equal(state.units.length, beforeUnits + 5);
  assert.equal(sim.executeCheat(state, 'heavy metal').ok, true);
  assert.equal(state.units.length, beforeUnits + 6);

  assert.equal(sim.executeCheat(state, 'i win').ok, true);
  assert.equal(state.status, 'victory');
});

test('unpowered rocket turret is destroyed when HP drops to zero', () => {
  const state = start(6);
  // Place an unpowered enemy rocket turret and remove all other enemy buildings/units
  const turret = sim.placeBuilding(state, 'rocket_turret', state.aiState.baseCenterX - 5, state.aiState.baseCenterY, 'enemy', state.mission.enemyHouse, true);
  assert(turret);
  state.buildings = state.buildings.filter((b) => b.team === 'player' || b.id === turret.id);
  state.units = state.units.filter((u) => u.team === 'player');
  turret.hp = 0;
  sim.stepSimulation(state, 0.05);
  assert.equal(state.buildings.some((b) => b.id === turret.id), false);
  assert.equal(state.status, 'victory');
});

test('symmetric start: enemy begins with zero pre-built turrets and builds over time', () => {
  for (let lvl = 2; lvl <= 9; lvl++) {
    const state = start(lvl);
    const enemyTurrets = state.buildings.filter(
      (b) => b.team === 'enemy' && (b.type === 'turret' || b.type === 'rocket_turret')
    );
    assert.equal(enemyTurrets.length, 0, `Mission ${lvl} should have 0 pre-built enemy turrets`);
  }
  // Verify AI queues a construction site instead of placing buildings instantly
  const m2 = start(2);
  const startCount = m2.buildings.filter((b) => b.team === 'enemy').length;
  advance(m2, 11);
  assert(m2.enemyEcon.buildingQueue.length > 0 || m2.buildings.filter((b) => b.team === 'enemy').length > startCount);
});

test('multiple harvesters resolve head-on encounters and keep delivering spice without deadlocking', () => {
  const state = createInitialGameState(getMissionForHouse('ordos', 6));
  // Keep enemy base alive so the mission stays playing, remove enemy units so harvesters aren't harassed
  state.units = state.units.filter((u) => u.team === 'player');
  state.playerEcon.credits = 0;
  state.playerEcon.spiceCapacity = 10000;

  const ref = state.buildings.find((b) => b.type === 'refinery' && b.team === 'player');
  assert(ref);
  const dockX = ref.tileX + 1.5;
  const dockY = ref.tileY + ref.height + 1.2;

  // Spawn 3 harvesters tightly clustered in a head-on configuration (2 heading out, 1 full returning)
  const h1 = sim.spawnUnit(state, 'harvester', dockX - 0.3, dockY, 'player', 'ordos');
  const h2 = sim.spawnUnit(state, 'harvester', dockX + 0.3, dockY, 'player', 'ordos');
  const h3 = sim.spawnUnit(state, 'harvester', dockX, dockY + 0.9, 'player', 'ordos');
  h1.order = 'harvest';
  h2.order = 'harvest';
  h3.order = 'return_spice';
  h3.spiceLoad = 700;

  advance(state, 35);
  assert(state.stats.spiceHarvested >= 1200, `Expected >= 1200 spice harvested, got ${state.stats.spiceHarvested}`);
  assert(
    [h1, h2, h3].every((h) => h.stuckTimer < 2.0),
    `Harvesters should not be stuck: ${[h1, h2, h3].map((h) => h.stuckTimer).join(', ')}`
  );
});

test('deviating the last remaining enemy harvester triggers victory instead of softlocking', () => {
  const state = createInitialGameState(getMissionForHouse('ordos', 6));
  const ref = state.buildings.find((b) => b.team === 'player' && b.type === 'refinery');
  assert(ref);

  // Wipe out all enemy buildings and units except one enemy harvester
  state.buildings = state.buildings.filter((b) => b.team === 'player');
  state.units = state.units.filter((u) => u.team === 'player');

  const enemyHarv = sim.spawnUnit(state, 'harvester', ref.tileX + 6, ref.tileY + 6, 'enemy', 'harkonnen');
  const deviator = sim.spawnUnit(state, 'deviator', ref.tileX + 3, ref.tileY + 6, 'player', 'ordos');
  const startHp = enemyHarv.hp;
  deviator.order = 'attack';
  deviator.targetEntityId = enemyHarv.id;

  advance(state, 4);
  assert(enemyHarv.hp < startHp, 'Deviator gas should also apply its defined damage');
  assert.equal(enemyHarv.team, 'player', 'Enemy harvester should be deviated to player team');
  assert.equal(state.status, 'victory', 'Mission should end in victory once no active enemy units or buildings remain');
});

test('rebalanced weapons and durability uphold Dune II unit roles', () => {
  const dps = (w, armor) => (w.damage * (w.burst ?? 1) / w.cooldown) * w.damageVs[armor];
  const { WEAPONS, UNITS, BUILDINGS } = sim;

  assert(dps(WEAPONS[UNITS.raider.weapon], 'infantry') > dps(WEAPONS[UNITS.trike.weapon], 'infantry'));
  assert(dps(WEAPONS[UNITS.trike.weapon], 'infantry') > dps(WEAPONS[UNITS.infantry.weapon], 'infantry') * 1.8);
  assert(dps(WEAPONS[UNITS.quad.weapon], 'heavy') > dps(WEAPONS[UNITS.trooper.weapon], 'heavy') * 1.7);
  assert(dps(WEAPONS[UNITS.sonic_tank.weapon], 'heavy') > dps(WEAPONS[UNITS.combat_tank.weapon], 'heavy') * 1.2);
  assert(WEAPONS.turret_rocket.range > WEAPONS.missile.range, 'Rocket turret must outrange Launcher');
  assert(BUILDINGS.rocket_turret.hp >= 600 && BUILDINGS.conyard.hp >= 1400);
  assert(WEAPONS.sabotage.damage * WEAPONS.sabotage.damageVs.structure >= BUILDINGS.palace.hp);
});

test('secret "cheater" phrase unlocks cheats only after full word is typed', () => {
  let buf = '';
  let unlocked = false;
  for (const ch of 'abcdecheate') {
    const res = sim.feedCheatSecret(buf, ch);
    buf = res.buffer;
    assert.equal(res.unlocked, false);
  }
  const final = sim.feedCheatSecret(buf, 'R');
  unlocked = final.unlocked;
  assert.equal(unlocked, true);
  assert.equal(final.buffer, '');
});

test('save and load round-trip preserves tiles, units, buildings, economy, and sonic hitIds', () => {
  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, v),
    removeItem: (k) => mem.delete(k),
  };

  assert.equal(sim.hasAnySave(storage), false);
  const state = createInitialGameState(getMissionForHouse('ordos', 4), 'hard');
  const x = state.playerBaseX;
  const y = state.playerBaseY;
  state.playerEcon.credits = 2345;
  state.tiles[y * state.mapWidth + x].concreteOwner = 'player';
  state.projectiles.push({
    id: state.nextEntityId++,
    weapon: 'sonic',
    team: 'player',
    house: 'atreides',
    x: 10,
    y: 10,
    startX: 9,
    startY: 10,
    targetX: 15,
    targetY: 10,
    targetEntityId: null,
    vx: 10,
    vy: 0,
    speed: 10,
    age: 0.1,
    maxAge: 0.6,
    hitIds: new Set([101, 202]),
  });

  const saved = sim.saveGameToSlot('slot-1', state, undefined, storage);
  assert.equal(saved.ok, true);
  assert.equal(sim.hasAnySave(storage), true);
  const slots = sim.listSaveSlots(storage);
  assert.equal(slots.find((s) => s.slotId === 'slot-1')?.meta?.credits, 2345);

  const loaded = sim.loadGameFromSlot('slot-1', storage);
  assert(loaded);
  assert.equal(loaded.difficulty, 'hard');
  assert.equal(loaded.playerHouse, 'ordos');
  assert.equal(loaded.mission.level, 4);
  assert.equal(loaded.playerEcon.credits, 2345);
  assert.equal(loaded.tiles.length, state.tiles.length);
  assert.equal(loaded.tiles[y * state.mapWidth + x].concreteOwner, 'player');
  assert.equal(loaded.buildings.length, state.buildings.length);
  assert.equal(loaded.units.length, state.units.length);
  assert(loaded.projectiles[0].hitIds instanceof Set);
  assert(loaded.projectiles[0].hitIds.has(101) && loaded.projectiles[0].hitIds.has(202));

  // Verify loaded state simulates cleanly without errors
  advance(loaded, 2);
  assert.equal(loaded.status, 'playing');

  sim.deleteSaveSlot('slot-1', storage);
  assert.equal(sim.hasAnySave(storage), false);
});

test('all armed units attack sandworms, wounded worm flees, and killing it spawns a spice patch', () => {
  const state = createInitialGameState(getMissionForHouse('atreides', 4));
  // Ensure there is a sandworm on a clean open sand area
  const cx = 24;
  const cy = 24;
  for (let y = cy - 4; y <= cy + 4; y++) {
    for (let x = cx - 4; x <= cx + 4; x++) {
      const t = state.tiles[y * state.mapWidth + x];
      t.terrain = 'sand';
      t.spice = 0;
      t.buildingId = null;
      t.visible = true;
      t.explored = true;
    }
  }
  const worm = state.worms[0];
  assert(worm, 'Mission 4 should have a sandworm');
  worm.x = cx + 0.5;
  worm.y = cy + 0.5;
  worm.hp = 420;
  worm.maxHp = 750;
  worm.state = 'roaming';
  worm.stateTimer = 8;

  // Player right-click target resolves the visible worm
  assert.equal(sim.commandTarget(state, worm.x, worm.y).enemyId, worm.id);

  // Place a squad of tanks around it in guard/idle mode
  const tanks = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const t = sim.spawnUnit(state, 'siege_tank', worm.x + Math.cos(a) * 3.5, worm.y + Math.sin(a) * 3.5, 'player', 'atreides');
    t.order = 'guard';
    tanks.push(t);
  }

  // First volley wounds worm below 55% -> worm enters fleeing state
  advance(state, 1.0);
  const stillAlive = state.worms.find((w) => w.id === worm.id);
  if (stillAlive) {
    assert.equal(stillAlive.state, 'fleeing', 'Wounded sandworm should react by fleeing');
  }

  // Keep firing until the worm is killed
  advance(state, 6.0);
  assert.equal(state.worms.some((w) => w.id === worm.id), false, 'Slain sandworm should be removed');

  // Verify a spice patch appeared where the worm died
  let spiceTiles = 0;
  for (let y = cy - 6; y <= cy + 6; y++) {
    for (let x = cx - 6; x <= cx + 6; x++) {
      const t = state.tiles[y * state.mapWidth + x];
      if (t && t.spice > 0 && (t.terrain === 'spice_thin' || t.terrain === 'spice_thick')) {
        spiceTiles++;
      }
    }
  }
  assert(spiceTiles >= 5, `Expected a spice patch (>= 5 tiles) where worm died, got ${spiceTiles}`);
});

test('AI builds spaced base with open corridors and never traps its own units', () => {
  const state = createInitialGameState(getMissionForHouse('atreides', 6), 'hard');
  state.enemyEcon.credits = 12000;
  // Advance 140s so AI builds a full base (windtraps, refinery, factories, turrets) and trains units
  advance(state, 140);

  const enemyBuildings = state.buildings.filter((b) => b.team === 'enemy');
  const enemyUnits = state.units.filter((u) => u.team === 'enemy' && u.hp > 0);
  assert(enemyBuildings.length >= 6, `Expected AI to build >= 6 buildings, got ${enemyBuildings.length}`);
  assert(enemyUnits.length >= 3, `Expected AI to train >= 3 units, got ${enemyUnits.length}`);

  // Verify every enemy unit has an unobstructed path toward the middle of the map (never walled in!)
  const midX = state.mapWidth * 0.5;
  const midY = state.mapHeight * 0.5;
  for (const u of enemyUnits) {
    const path = sim.findPath(state, u.x, u.y, midX, midY, false);
    const end = path[path.length - 1];
    assert(
      end && Math.hypot(end.x - midX, end.y - midY) < 4.5,
      `Enemy ${u.type} at (${u.x.toFixed(1)}, ${u.y.toFixed(1)}) is trapped inside its base!`
    );
  }
});

test('campaign missions 5-9 feature all 3 Great Houses (and Emperor in M9) with separate bases', () => {
  for (const lvl of [5, 6, 7]) {
    const state = createInitialGameState(getMissionForHouse('ordos', lvl));
    assert.equal(state.enemyFactions.length, 2, `Mission ${lvl} should have 2 independent enemy houses`);
    const houses = new Set([state.playerHouse, ...state.enemyFactions.map((f) => f.house)]);
    assert.equal(houses.size, 3, `Mission ${lvl} should include all 3 Great Houses`);
    const b1 = state.buildings.find((b) => b.team === 'enemy' && b.type === 'conyard');
    const b2 = state.buildings.find((b) => b.team === 'enemy2' && b.type === 'conyard');
    assert(b1 && b2, `Mission ${lvl} should have separate ConYards for both enemy factions`);
    assert(Math.hypot(b1.tileX - b2.tileX, b1.tileY - b2.tileY) > 20, 'Enemy bases should sit in separate corners');
  }

  const m9 = createInitialGameState(getMissionForHouse('atreides', 9));
  assert.equal(m9.enemyFactions.length, 3, 'Mission 9 should pit player against 3 independent enemy factions');
  assert(m9.buildings.some((b) => b.team === 'enemy3' && b.type === 'conyard'));
});

test('randomized seeds vary terrain & base corners and Skirmish FFA makes AI houses fight each other', () => {
  const m = getMissionForHouse('atreides', 4);
  const a = createInitialGameState(m, 'normal', { randomSeed: 10101, archetype: 'open_desert' });
  const b = createInitialGameState(m, 'normal', { randomSeed: 90909, archetype: 'central_spice' });
  let diffTiles = 0;
  for (let i = 0; i < a.tiles.length; i++) {
    if (a.tiles[i].terrain !== b.tiles[i].terrain) diffTiles++;
  }
  assert(diffTiles > 150, `Expected distinct terrain across random seeds, got only ${diffTiles} differing tiles`);

  // Skirmish FFA: enemy and enemy2 are mutually hostile and actively fight each other!
  const skMission = sim.createSkirmishMission({
    house: 'ordos',
    opponentCount: 2,
    diplomacy: 'ffa',
    archetype: 'mountain_pass',
    difficulty: 'normal',
    techLevel: 9,
    hasSandworm: false,
  });
  const ffa = createInitialGameState(skMission, 'normal', {
    randomSeed: 77777,
    archetype: 'mountain_pass',
    diplomacy: 'ffa',
    isSkirmish: true,
  });
  assert.equal(ffa.diplomacy, 'ffa');
  assert.equal(sim.areHostile(ffa, 'enemy', 'enemy2'), true);
  assert.equal(sim.areHostile(a, 'enemy', 'enemy2'), false);

  // Place one tank from enemy and one from enemy2 facing each other -> they must engage!
  const t1 = sim.spawnUnit(ffa, 'combat_tank', 30, 30, 'enemy', 'atreides');
  const t2 = sim.spawnUnit(ffa, 'combat_tank', 33, 30, 'enemy2', 'harkonnen');
  t1.order = 'guard';
  t2.order = 'guard';
  const hp1 = t1.hp;
  const hp2 = t2.hp;
  advance(ffa, 4);
  assert(t1.hp < hp1 && t2.hp < hp2, 'In FFA Skirmish, rival AI factions must shoot and damage each other');
});

test('advancing units stop at effective weapon range, destroy the enemy, then resume (while retreating still works)', () => {
  const state = createInitialGameState(getMissionForHouse('atreides', 4));
  // Clear a flat sandy test arena in the middle of the map
  for (let y = 18; y <= 26; y++) {
    for (let x = 14; x <= 38; x++) {
      const t = state.tiles[y * state.mapWidth + x];
      t.terrain = 'sand';
      t.buildingId = null;
      t.visible = true;
      t.explored = true;
    }
  }
  state.worms = [];
  state.units = [];

  const tank = sim.spawnUnit(state, 'combat_tank', 16, 22, 'player', 'atreides');
  state.tiles[22 * state.mapWidth + 26].terrain = 'rock';
  state.tiles[22 * state.mapWidth + 27].terrain = 'rock';
  state.tiles[23 * state.mapWidth + 26].terrain = 'rock';
  state.tiles[23 * state.mapWidth + 27].terrain = 'rock';
  const enemy = sim.placeBuilding(state, 'silo', 26, 22, 'enemy', 'harkonnen', true);
  assert(enemy);
  enemy.hp = 60;

  // Send tank toward ground PAST the enemy (plain right-click move)
  sim.issueMoveOrAttackCommand(state, [tank], 34, 22, false);
  assert.equal(tank.order, 'move');

  // Advance until the tank engages the enemy -> it must stop near effective weapon range (~5.8), NOT drive onto x=26!
  let engagedAtX = null;
  for (let i = 0; i < 160; i++) {
    sim.stepSimulation(state, 0.05);
    if (enemy.hp < 60 && engagedAtX === null) {
      engagedAtX = tank.x;
    }
    if (enemy.hp <= 0) break;
  }
  assert(engagedAtX !== null, 'Tank should fire at enemy blocking its advance');
  const engageDist = Math.abs(enemy.tileX - engagedAtX);
  assert(engageDist >= 5.0, `Tank drove too close before shooting (dist=${engageDist.toFixed(2)})`);
  assert(enemy.hp <= 0, 'Tank should destroy the enemy in its path');

  // After destroying the enemy, tank should automatically resume advancing toward x=34
  advance(state, 6);
  assert(tank.x > 29, `Expected tank to resume advancing past x=29 after kill, got x=${tank.x.toFixed(2)}`);

  // Now verify RETREATING away from an enemy does NOT stop the tank!
  const enemyBehind = sim.spawnUnit(state, 'infantry', tank.x + 3, 22, 'enemy', 'harkonnen');
  const startRetreatX = tank.x;
  sim.issueMoveOrAttackCommand(state, [tank], startRetreatX - 8, 22, false);
  advance(state, 2);
  assert(tank.x < startRetreatX - 3, `Retreating tank should keep moving away, not stop (x=${tank.x.toFixed(2)})`);
  assert(enemyBehind.hp > 0);
});

test('idle and guarding units actively move into effective weapon range of nearby enemies', () => {
  const state = createInitialGameState(getMissionForHouse('atreides', 4));
  for (let y = 18; y <= 26; y++) {
    for (let x = 14; x <= 38; x++) {
      const t = state.tiles[y * state.mapWidth + x];
      t.terrain = 'sand';
      t.buildingId = null;
      t.visible = true;
      t.explored = true;
    }
  }
  state.worms = [];
  state.units = [];

  // Place idle Combat Tank (range 5.8, sight 7) at distance 8.0 from a stationary enemy silo (outside weapon range!)
  const tank = sim.spawnUnit(state, 'combat_tank', 18, 22, 'player', 'atreides');
  tank.order = 'idle';
  state.tiles[22 * state.mapWidth + 26].terrain = 'rock';
  state.tiles[22 * state.mapWidth + 27].terrain = 'rock';
  state.tiles[23 * state.mapWidth + 26].terrain = 'rock';
  state.tiles[23 * state.mapWidth + 27].terrain = 'rock';
  const silo = sim.placeBuilding(state, 'silo', 26, 22, 'enemy', 'harkonnen', true);
  assert(silo);
  silo.hp = 60;

  advance(state, 5);
  assert(tank.x > 19.5, `Idle tank should actively step forward into weapon range (x=${tank.x.toFixed(2)})`);
  assert(tank.x < 21.5, `Idle tank should stop at weapon range instead of hugging enemy (x=${tank.x.toFixed(2)})`);
  assert(silo.hp <= 0, 'Idle tank should destroy the nearby enemy once in range');
});
