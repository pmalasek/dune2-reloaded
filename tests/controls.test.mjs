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
  // Remove all enemy power & non-turret buildings so only a single unpowered rocket turret remains
  const turret = state.buildings.find((b) => b.team === 'enemy' && b.type === 'rocket_turret');
  assert(turret);
  state.buildings = state.buildings.filter((b) => b.team === 'player' || b.id === turret.id);
  state.units = state.units.filter((u) => u.team === 'player');
  turret.hp = 0;
  sim.stepSimulation(state, 0.05);
  assert.equal(state.buildings.some((b) => b.id === turret.id), false);
  assert.equal(state.status, 'victory');
});
