import { GameState } from '../types';

export function isTileWalkable(
  state: GameState,
  tx: number,
  ty: number,
  isInfantry: boolean,
  ignoreBuildingId?: number | null
): boolean {
  if (tx < 0 || ty < 0 || tx >= state.mapWidth || ty >= state.mapHeight) return false;
  const tile = state.tiles[ty * state.mapWidth + tx];
  if (tile.buildingId !== null && tile.buildingId !== ignoreBuildingId) return false;
  if (!isInfantry && tile.terrain === 'mountain') return false;
  return true;
}

export function getTerrainSpeedMultiplier(
  terrain: GameState['tiles'][0]['terrain'],
  isInfantry: boolean
): number {
  switch (terrain) {
    case 'concrete':
      return 1.15;
    case 'rock':
      return 1.05;
    case 'sand':
    case 'spice_thin':
    case 'spice_thick':
      return 1.0;
    case 'dunes':
      return isInfantry ? 0.92 : 0.78;
    case 'mountain':
      return isInfantry ? 0.65 : 0.01;
  }
}

export function findPath(
  state: GameState,
  startX: number,
  startY: number,
  goalX: number,
  goalY: number,
  isInfantry: boolean,
  ignoreBuildingId?: number | null,
  avoidUnitId?: number | null
): Array<{ x: number; y: number }> {
  const w = state.mapWidth;
  const h = state.mapHeight;
  const sx = Math.max(0, Math.min(w - 1, Math.floor(startX)));
  const sy = Math.max(0, Math.min(h - 1, Math.floor(startY)));
  let gx = Math.max(0, Math.min(w - 1, Math.floor(goalX)));
  let gy = Math.max(0, Math.min(h - 1, Math.floor(goalY)));

  // If goal tile is blocked, find closest walkable tile near goal
  if (!isTileWalkable(state, gx, gy, isInfantry, ignoreBuildingId)) {
    let bestDist = Infinity;
    let bestX = gx;
    let bestY = gy;
    for (let r = 1; r <= 4; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const nx = gx + dx;
          const ny = gy + dy;
          if (isTileWalkable(state, nx, ny, isInfantry, ignoreBuildingId)) {
            const d = dx * dx + dy * dy;
            if (d < bestDist) {
              bestDist = d;
              bestX = nx;
              bestY = ny;
            }
          }
        }
      }
      if (bestDist < Infinity) break;
    }
    gx = bestX;
    gy = bestY;
  }

  if (sx === gx && sy === gy) {
    return [{ x: gx + 0.5, y: gy + 0.5 }];
  }

  const total = w * h;
  // Soft occupancy penalty grid so harvesters and unstuck units route around parked colleagues
  let unitPenalty: Uint8Array | null = null;
  if (avoidUnitId != null) {
    unitPenalty = new Uint8Array(total);
    for (const other of state.units) {
      if (other.id === avoidUnitId || other.hp <= 0) continue;
      const ux = Math.floor(other.x);
      const uy = Math.floor(other.y);
      if (ux >= 0 && uy >= 0 && ux < w && uy < h) {
        const penalty = other.type === 'harvester' ? 6 : 3;
        const idx = uy * w + ux;
        if (penalty > unitPenalty[idx]) unitPenalty[idx] = penalty;
      }
    }
  }
  const gScore = new Float32Array(total).fill(Infinity);
  const fScore = new Float32Array(total).fill(Infinity);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const inOpen = new Uint8Array(total);

  // Simple binary heap for fast A*
  const heap: number[] = [];
  const pushHeap = (idx: number) => {
    heap.push(idx);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (fScore[heap[p]] <= fScore[heap[i]]) break;
      const tmp = heap[p];
      heap[p] = heap[i];
      heap[i] = tmp;
      i = p;
    }
  };
  const popHeap = (): number => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      const n = heap.length;
      while (true) {
        const l = i * 2 + 1;
        const r = i * 2 + 2;
        let smallest = i;
        if (l < n && fScore[heap[l]] < fScore[heap[smallest]]) smallest = l;
        if (r < n && fScore[heap[r]] < fScore[heap[smallest]]) smallest = r;
        if (smallest === i) break;
        const tmp = heap[i];
        heap[i] = heap[smallest];
        heap[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  };

  const startIdx = sy * w + sx;
  const goalIdx = gy * w + gx;
  gScore[startIdx] = 0;
  fScore[startIdx] = Math.hypot(gx - sx, gy - sy);
  pushHeap(startIdx);
  inOpen[startIdx] = 1;

  const dirs = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, 1.414],
    [-1, 1, 1.414],
    [1, -1, 1.414],
    [-1, -1, 1.414],
  ];

  let iterations = 0;
  let bestFallback = startIdx;
  let bestFallbackH = fScore[startIdx];

  while (heap.length > 0 && iterations < 1200) {
    iterations++;
    const current = popHeap();
    if (current === goalIdx) {
      bestFallback = goalIdx;
      break;
    }
    if (closed[current]) continue;
    closed[current] = 1;

    const cx = current % w;
    const cy = (current - cx) / w;
    const ch = Math.hypot(gx - cx, gy - cy);
    if (ch < bestFallbackH) {
      bestFallbackH = ch;
      bestFallback = current;
    }

    for (let d = 0; d < 8; d++) {
      const nx = cx + dirs[d][0];
      const ny = cy + dirs[d][1];
      if (!isTileWalkable(state, nx, ny, isInfantry, ignoreBuildingId)) continue;
      // Prevent diagonal corner cutting through blocked tiles
      if (d >= 4) {
        if (
          !isTileWalkable(state, cx + dirs[d][0], cy, isInfantry, ignoreBuildingId) ||
          !isTileWalkable(state, cx, cy + dirs[d][1], isInfantry, ignoreBuildingId)
        ) {
          continue;
        }
      }

      const nIdx = ny * w + nx;
      if (closed[nIdx]) continue;

      const mult = getTerrainSpeedMultiplier(state.tiles[nIdx].terrain, isInfantry);
      const extraUnitCost = unitPenalty && nIdx !== goalIdx ? unitPenalty[nIdx] : 0;
      const stepCost = dirs[d][2] / mult + extraUnitCost;
      const tentativeG = gScore[current] + stepCost;

      if (tentativeG < gScore[nIdx]) {
        cameFrom[nIdx] = current;
        gScore[nIdx] = tentativeG;
        fScore[nIdx] = tentativeG + Math.hypot(gx - nx, gy - ny);
        pushHeap(nIdx);
        inOpen[nIdx] = 1;
      }
    }
  }

  // Reconstruct path
  const raw: Array<{ x: number; y: number }> = [];
  let cur = bestFallback;
  while (cur !== -1 && cur !== startIdx) {
    const x = cur % w;
    const y = (cur - x) / w;
    raw.push({ x: x + 0.5, y: y + 0.5 });
    cur = cameFrom[cur];
  }
  raw.reverse();

  // Light path smoothing (skip intermediate collinear points)
  if (raw.length <= 2) return raw;
  const smoothed: Array<{ x: number; y: number }> = [raw[0]];
  for (let i = 1; i < raw.length - 1; i++) {
    const prev = smoothed[smoothed.length - 1];
    const curr = raw[i];
    const next = raw[i + 1];
    const dx1 = Math.sign(curr.x - prev.x);
    const dy1 = Math.sign(curr.y - prev.y);
    const dx2 = Math.sign(next.x - curr.x);
    const dy2 = Math.sign(next.y - curr.y);
    if (dx1 !== dx2 || dy1 !== dy2) {
      smoothed.push(curr);
    }
  }
  smoothed.push(raw[raw.length - 1]);
  return smoothed;
}
