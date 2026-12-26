import { TILE_SIZE } from '../data/definitions';
import { GameState, TerrainType } from '../types';

function hash2d(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function isRockLike(t: TerrainType | undefined): boolean {
  return t === 'rock' || t === 'concrete' || t === 'mountain';
}

// World-space, tileable sandstone. Only concrete should have regular seams.
// Cache a single swatch so a dirty tile has the same strata as its neighbours.
function sandstone(ctx: CanvasRenderingContext2D): CanvasPattern {
  const size = 512;
  const swatch = document.createElement('canvas');
  swatch.width = swatch.height = size;
  const surface = swatch.getContext('2d')!;
  const pixels = surface.createImageData(size, size);
  const noise = (x: number, y: number, period: number) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const sample = (a: number, b: number) => hash2d(a & (period - 1), b & (period - 1), 271);
    const row = (b: number) => sample(ix,b) * (1-u) + sample(ix+1,b) * u;
    return row(iy) * (1-v) + row(iy+1) * v - .5;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const warp = 62 * noise(x/128,y/128,4) + 10 * noise(x/32,y/32,16);
      const v = y + warp;
      const cloud = 32 * noise(x/64, v/64, 8) + 20 * noise(x/16,v/16,32);
      const phase = (v * 14 + x * 3) * Math.PI * 2 / size;
      const ledge = Math.sin(phase + 2 * noise(x/16, v/16, 32));
      const grain = 14 * (hash2d(x,y,17) - .5) + 13 * noise(x/4,v/4,128);
      const shade = cloud + grain + ledge * 5 - 16 * Math.pow(Math.max(0,ledge), 18);
      const i = (x + y * size) * 4;
      pixels.data[i] = 128 + shade;
      pixels.data[i+1] = 108 + shade * .91;
      pixels.data[i+2] = 91 + shade * .81;
      pixels.data[i+3] = 255;
    }
  }
  surface.putImageData(pixels, 0, 0);
  return ctx.createPattern(swatch, 'repeat')!;
}

export class TerrainCanvas {
  public canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private rock: CanvasPattern;
  private builtForSeed = -1;
  private builtW = 0;
  private builtH = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d')!;
    this.rock = sandstone(this.ctx);
  }

  public ensureBuilt(state: GameState): void {
    const targetW = state.mapWidth * TILE_SIZE;
    const targetH = state.mapHeight * TILE_SIZE;
    if (
      this.builtForSeed !== state.mission.seed ||
      this.builtW !== targetW ||
      this.builtH !== targetH
    ) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this.builtForSeed = state.mission.seed;
      this.builtW = targetW;
      this.builtH = targetH;
      this.renderRegion(state, 0, 0, state.mapWidth - 1, state.mapHeight - 1);
      state.terrainDirtyTiles.length = 0;
      return;
    }

    if (state.terrainDirtyTiles.length > 0) {
      let minX = state.mapWidth - 1;
      let maxX = 0;
      let minY = state.mapHeight - 1;
      let maxY = 0;
      for (const dt of state.terrainDirtyTiles) {
        if (dt.x < minX) minX = dt.x;
        if (dt.x > maxX) maxX = dt.x;
        if (dt.y < minY) minY = dt.y;
        if (dt.y > maxY) maxY = dt.y;
      }
      state.terrainDirtyTiles.length = 0;
      this.renderRegion(
        state,
        Math.max(0, minX - 1),
        Math.max(0, minY - 1),
        Math.min(state.mapWidth - 1, maxX + 1),
        Math.min(state.mapHeight - 1, maxY + 1)
      );
    }
  }

  private getTerrain(state: GameState, x: number, y: number): TerrainType | undefined {
    if (x < 0 || y < 0 || x >= state.mapWidth || y >= state.mapHeight) return undefined;
    return state.tiles[y * state.mapWidth + x].terrain;
  }

  private renderRegion(
    state: GameState,
    minX: number,
    minY: number,
    maxX: number,
    maxY: number
  ): void {
    const ctx = this.ctx;
    const T = TILE_SIZE;
    const seed = state.mission.seed;

    ctx.save();
    ctx.beginPath();
    ctx.rect(minX * T, minY * T, (maxX - minX + 1) * T, (maxY - minY + 1) * T);
    ctx.clip();

    // Expand loop by 1 tile so soft shadows & feathered overlaps don't clip at dirty rect borders
    const rx0 = Math.max(0, minX - 1);
    const ry0 = Math.max(0, minY - 1);
    const rx1 = Math.min(state.mapWidth - 1, maxX + 1);
    const ry1 = Math.min(state.mapHeight - 1, maxY + 1);

    // PASS 1: Continuous warm golden Arrakis desert base
    for (let y = ry0; y <= ry1; y++) {
      for (let x = rx0; x <= rx1; x++) {
        const px = x * T;
        const py = y * T;
        const tile = state.tiles[y * state.mapWidth + x];
        const tone = (tile.elevation - 0.5) * 18;
        const r = Math.min(242, Math.max(188, Math.round(218 + tone)));
        const g = Math.min(200, Math.max(142, Math.round(170 + tone * 0.85)));
        const b = Math.min(130, Math.max(76, Math.round(98 + tone * 0.6)));
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(px, py, T, T);

        // Subtle wind-swept sand waves & fine mineral grain
        const h1 = hash2d(x, y, seed + 11);
        ctx.strokeStyle = 'rgba(255, 232, 180, 0.14)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(px, py + T * (0.25 + h1 * 0.18));
        ctx.quadraticCurveTo(px + T * 0.5, py + T * (0.1 + h1 * 0.18), px + T, py + T * (0.3 + h1 * 0.15));
        ctx.stroke();

        ctx.strokeStyle = 'rgba(138, 92, 38, 0.13)';
        ctx.beginPath();
        ctx.moveTo(px, py + T * (0.65 + h1 * 0.16));
        ctx.quadraticCurveTo(px + T * 0.5, py + T * (0.5 + h1 * 0.16), px + T, py + T * (0.7 + h1 * 0.14));
        ctx.stroke();

        for (let i = 0; i < 10; i++) {
          const gx = hash2d(x * 13 + i, y * 7, seed + 23) * T;
          const gy = hash2d(x * 5, y * 17 + i, seed + 41) * T;
          ctx.fillStyle = i % 2 === 0 ? 'rgba(255,235,186,0.22)' : 'rgba(128,84,36,0.18)';
          ctx.fillRect(px + gx, py + gy, 2, 2);
        }
      }
    }

    // PASS 2: Organic feathered Dunes
    for (let y = ry0; y <= ry1; y++) {
      for (let x = rx0; x <= rx1; x++) {
        const tile = state.tiles[y * state.mapWidth + x];
        if (tile.terrain !== 'dunes') continue;
        const cx = x * T + T * 0.5;
        const cy = y * T + T * 0.5;

        // Soft feathered sandy swell
        const grad = ctx.createRadialGradient(cx - 5, cy - 6, 4, cx, cy, T * 0.85);
        grad.addColorStop(0, 'rgba(244, 206, 134, 0.72)');
        grad.addColorStop(0.55, 'rgba(204, 148, 72, 0.45)');
        grad.addColorStop(1, 'rgba(204, 148, 72, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, T * 0.85, 0, Math.PI * 2);
        ctx.fill();

        // Vary the width and direction of the slip faces instead of repeating an arc.
        const tilt = hash2d(x, y, seed + 77) - .5;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(-.27 + tilt * .55);
        const length = T * (.55 + tilt * .35);
        const sand = ctx.createLinearGradient(0,-12,0,13);
        sand.addColorStop(0, '#ffdda000');
        sand.addColorStop(.4, '#ffe4a592');
        sand.addColorStop(.5, '#92531f77');
        sand.addColorStop(1, '#92531f00');
        ctx.fillStyle = sand;
        ctx.beginPath();
        ctx.moveTo(-length, 10);
        ctx.quadraticCurveTo(0, -31, length, 2);
        ctx.quadraticCurveTo(3, 20, -length, 10);
        ctx.fill();
        ctx.restore();
      }
    }

    // PASS 3: Organic feathered Spice Melange fields (thin & thick)
    for (let y = ry0; y <= ry1; y++) {
      for (let x = rx0; x <= rx1; x++) {
        const tile = state.tiles[y * state.mapWidth + x];
        if (tile.terrain !== 'spice_thin' && tile.terrain !== 'spice_thick') continue;
        const thick = tile.terrain === 'spice_thick';
        const cx = x * T + T * 0.5;
        const cy = y * T + T * 0.5;
        const r = thick ? T * 0.86 : T * 0.72;

        const grad = ctx.createRadialGradient(cx, cy, T * 0.1, cx, cy, r);
        if (thick) {
          grad.addColorStop(0, 'rgba(162, 52, 14, 0.92)');
          grad.addColorStop(0.55, 'rgba(208, 88, 24, 0.72)');
          grad.addColorStop(1, 'rgba(218, 114, 38, 0)');
        } else {
          grad.addColorStop(0, 'rgba(173, 64, 20, 0.78)');
          grad.addColorStop(0.6, 'rgba(216, 118, 44, 0.36)');
          grad.addColorStop(1, 'rgba(216, 118, 44, 0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();

        // Rich crystalline spice granules
        const count = thick ? 49 : 22;
        for (let i = 0; i < count; i++) {
          const a = hash2d(x * 19 + i, y * 11, seed + 101) * Math.PI * 2;
          const dist = Math.sqrt(hash2d(x * 7, y * 23 + i, seed + 109)) * (r * 0.78);
          const sx = cx + Math.cos(a) * dist;
          const sy = cy + Math.sin(a) * dist;
          ctx.fillStyle = i % 4 === 0 ? '#ffbc5e' : i % 2 === 0 ? '#9c300c' : '#d6601a';
          ctx.fillRect(sx, sy, thick ? 2.5 : 2, thick ? 2.5 : 2);
        }
      }
    }

    // PASS 4: Cast ambient-occlusion shadows from Rock plateaus onto surrounding sand
    for (let y = ry0; y <= ry1; y++) {
      for (let x = rx0; x <= rx1; x++) {
        const tile = state.tiles[y * state.mapWidth + x];
        if (!isRockLike(tile.terrain)) continue;
        const px = x * T;
        const py = y * T;
        ctx.fillStyle = 'rgba(42, 26, 12, 0.36)';
        if (!isRockLike(this.getTerrain(state, x, y + 1))) {
          ctx.fillRect(px + 2, py + T - 2, T, 9);
        }
        if (!isRockLike(this.getTerrain(state, x + 1, y))) {
          ctx.fillRect(px + T - 2, py + 2, 8, T);
        }
      }
    }

    // PASS 5: Sculpted 3D Arrakis Rock Plateaus with beveled edges & sandstone fractures
    for (let y = ry0; y <= ry1; y++) {
      for (let x = rx0; x <= rx1; x++) {
        const tile = state.tiles[y * state.mapWidth + x];
        if (!isRockLike(tile.terrain)) continue;
        const px = x * T;
        const py = y * T;

        const nUp = isRockLike(this.getTerrain(state, x, y - 1));
        const nDown = isRockLike(this.getTerrain(state, x, y + 1));
        const nLeft = isRockLike(this.getTerrain(state, x - 1, y));
        const nRight = isRockLike(this.getTerrain(state, x + 1, y));

        // Rounded outer corners where rock meets sand for organic mesas!
        const rTL = !nUp && !nLeft ? 12 : 0;
        const rTR = !nUp && !nRight ? 12 : 0;
        const rBR = !nDown && !nRight ? 12 : 0;
        const rBL = !nDown && !nLeft ? 12 : 0;

        ctx.fillStyle = this.rock;
        roundRectPath(ctx, px, py, T + 0.5, T + 0.5, rTL, rTR, rBR, rBL);
        ctx.fill();

        // Sunlit NW cliff rim bevel
        if (!nUp) {
          ctx.fillStyle = 'rgba(218, 198, 168, 0.48)';
          ctx.fillRect(px + rTL * 0.5, py, T - (rTL + rTR) * 0.5, 4);
        }
        if (!nLeft) {
          ctx.fillStyle = 'rgba(205, 185, 155, 0.38)';
          ctx.fillRect(px, py + rTL * 0.5, 4, T - (rTL + rBL) * 0.5);
        }
        // Shaded SE cliff face bevel
        if (!nDown) {
          ctx.fillStyle = 'rgba(46, 35, 24, 0.62)';
          ctx.fillRect(px + rBL * 0.4, py + T - 5, T - (rBL + rBR) * 0.4, 5);
        }
        if (!nRight) {
          ctx.fillStyle = 'rgba(54, 42, 30, 0.52)';
          ctx.fillRect(px + T - 5, py + rTR * 0.4, 5, T - (rTR + rBR) * 0.4);
        }

        // Irregular boulders and fissures on exposed plateau rims.
        if (!nDown || !nRight || !nUp || !nLeft) {
          for (let i = 0; i < 10; i++) {
            const h = hash2d(x*11+i,y,seed+43);
            const r = 1.2 + hash2d(x,y*11+i,seed+44)*3;
            const offset = (hash2d(x*11+i,y,seed+45)-.35)*9;
            const sx = px + (!nRight ? T-offset : !nLeft ? offset : h*T);
            const sy = py + (!nRight || !nLeft ? h*T : !nDown ? T-offset : offset);
            ctx.fillStyle = '#49382bb0';
            ctx.fillRect(sx,sy,r*1.6,r*1.5);
            ctx.fillStyle = h > .4 ? '#98816a' : '#b69975';
            ctx.fillRect(sx-1,sy-1,r*1.5,r);
          }
        }
      }
    }

    // PASS 6: Hi-Tech Reinforced Concrete Slabs
    for (let y = ry0; y <= ry1; y++) {
      for (let x = rx0; x <= rx1; x++) {
        const tile = state.tiles[y * state.mapWidth + x];
        if (tile.terrain !== 'concrete') continue;
        const px = x * T;
        const py = y * T;

        const cGrad = ctx.createLinearGradient(px, py, px + T, py + T);
        cGrad.addColorStop(0, '#9da2a8');
        cGrad.addColorStop(1, '#787d84');
        ctx.fillStyle = cGrad;
        ctx.fillRect(px + 1, py + 1, T - 2, T - 2);

        // Crisp metallic bevels
        ctx.fillStyle = '#c4c9cf';
        ctx.fillRect(px + 1, py + 1, T - 2, 2);
        ctx.fillRect(px + 1, py + 1, 2, T - 2);
        ctx.fillStyle = '#4e5257';
        ctx.fillRect(px + 1, py + T - 3, T - 2, 2);
        ctx.fillRect(px + T - 3, py + 1, 2, T - 2);

        // Inner panel seams & corner rivets
        ctx.strokeStyle = 'rgba(54, 58, 64, 0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px + T * 0.5, py + 4);
        ctx.lineTo(px + T * 0.5, py + T - 4);
        ctx.moveTo(px + 4, py + T * 0.5);
        ctx.lineTo(px + T - 4, py + T * 0.5);
        ctx.stroke();

        ctx.fillStyle = '#43474d';
        for (const [bx, by] of [
          [6, 6],
          [T - 9, 6],
          [6, T - 9],
          [T - 9, T - 9],
        ]) {
          ctx.fillRect(px + bx, py + by, 3, 3);
        }
      }
    }

    // PASS 7: High-Relief Sculpted Desert Mountains with Directional Lighting & Long Shadows
    for (let y = ry0; y <= ry1; y++) {
      for (let x = rx0; x <= rx1; x++) {
        const tile = state.tiles[y * state.mapWidth + x];
        if (tile.terrain !== 'mountain') continue;
        const px = x * T;
        const py = y * T;
        const h1 = hash2d(x, y, seed + 211);
        const peakX = px + T * (0.42 + (h1 - 0.5) * 0.2);
        const peakY = py + T * (0.28 + (hash2d(x, y, seed + 223) - 0.5) * 0.16);

        // Cast shadow to SE
        ctx.fillStyle = 'rgba(26, 17, 10, 0.45)';
        ctx.beginPath();
        ctx.moveTo(px + T * 0.15, py + T * 0.88);
        ctx.lineTo(peakX + 12, peakY + 10);
        ctx.lineTo(px + T + 10, py + T * 0.92);
        ctx.lineTo(px + T * 0.5, py + T + 8);
        ctx.closePath();
        ctx.fill();

        // Dark SE shaded mountain face
        ctx.fillStyle = '#493626';
        ctx.beginPath();
        ctx.moveTo(px + 2, py + T - 3);
        ctx.lineTo(px + T * 0.2, py + T * 0.35);
        ctx.lineTo(peakX, peakY);
        ctx.lineTo(px + T * 0.85, py + T * 0.38);
        ctx.lineTo(px + T - 2, py + T - 3);
        ctx.closePath();
        ctx.fill();

        // Warm sunlit NW mountain face
        const sunGrad = ctx.createLinearGradient(px, py, peakX + 8, py + T);
        sunGrad.addColorStop(0, '#c4aa8b');
        sunGrad.addColorStop(0.55, '#967c60');
        sunGrad.addColorStop(1, '#6e5740');
        ctx.fillStyle = sunGrad;
        ctx.beginPath();
        ctx.moveTo(px + 3, py + T - 4);
        ctx.lineTo(px + T * 0.2, py + T * 0.35);
        ctx.lineTo(peakX, peakY);
        ctx.lineTo(peakX - 3, py + T * 0.78);
        ctx.closePath();
        ctx.fill();

        // Bright sunlit ridge highlight
        ctx.strokeStyle = 'rgba(242, 222, 190, 0.65)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px + T * 0.2, py + T * 0.35);
        ctx.lineTo(peakX, peakY);
        ctx.lineTo(peakX - 2, py + T * 0.74);
        ctx.stroke();
      }
    }

    ctx.restore();
  }
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rTL: number,
  rTR: number,
  rBR: number,
  rBL: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + rTL, y);
  ctx.lineTo(x + w - rTR, y);
  if (rTR > 0) ctx.quadraticCurveTo(x + w, y, x + w, y + rTR);
  ctx.lineTo(x + w, y + h - rBR);
  if (rBR > 0) ctx.quadraticCurveTo(x + w, y + h, x + w - rBR, y + h);
  ctx.lineTo(x + rBL, y + h);
  if (rBL > 0) ctx.quadraticCurveTo(x, y + h, x, y + h - rBL);
  ctx.lineTo(x, y + rTL);
  if (rTL > 0) ctx.quadraticCurveTo(x, y, x + rTL, y);
  ctx.closePath();
}
