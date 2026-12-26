import { BUILDINGS, HOUSES, TILE_SIZE, UNITS, WEAPONS } from '../data/definitions';
import { canPlaceBuilding } from '../engine/simulation';
import { GameState } from '../types';
import { drawBuildingSprite, drawUnitSprite, SpriteBank } from './sprites';
import { TerrainCanvas } from './terrainCanvas';

export interface DragBox {
  active: boolean;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

export interface FormationPreview {
  active: boolean;
  slots: Array<{ x: number; y: number }>;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

interface DustMote {
  x: number;
  y: number;
  speed: number;
  size: number;
  alpha: number;
}

export class GameRenderer {
  private terrainCanvas = new TerrainCanvas();
  private fogCanvas: HTMLCanvasElement;
  private fogCtx: CanvasRenderingContext2D;
  private minimapCache: HTMLCanvasElement;
  private minimapCacheCtx: CanvasRenderingContext2D;
  private dustMotes: DustMote[] = [];

  constructor(_sprites: SpriteBank) {
    this.fogCanvas = document.createElement('canvas');
    this.fogCtx = this.fogCanvas.getContext('2d')!;
    this.minimapCache = document.createElement('canvas');
    this.minimapCacheCtx = this.minimapCache.getContext('2d')!;

    for (let i = 0; i < 42; i++) {
      this.dustMotes.push({
        x: Math.random(),
        y: Math.random(),
        speed: 0.018 + Math.random() * 0.032,
        size: 1.5 + Math.random() * 2.5,
        alpha: 0.08 + Math.random() * 0.14,
      });
    }
  }

  public worldToScreen(
    state: GameState,
    canvas: HTMLCanvasElement,
    wx: number,
    wy: number
  ): { x: number; y: number } {
    const scale = TILE_SIZE * state.camera.zoom;
    return {
      x: (wx - state.camera.x) * scale + canvas.width * 0.5,
      y: (wy - state.camera.y) * scale + canvas.height * 0.5,
    };
  }

  public screenToWorld(
    state: GameState,
    canvas: HTMLCanvasElement,
    sx: number,
    sy: number
  ): { x: number; y: number } {
    const scale = TILE_SIZE * state.camera.zoom;
    return {
      x: (sx - canvas.width * 0.5) / scale + state.camera.x,
      y: (sy - canvas.height * 0.5) / scale + state.camera.y,
    };
  }

  private updateSmoothFogCanvas(state: GameState): void {
    const res = 2; // 2 pixels per tile, drawn with bilinear smoothing = silky radial fog!
    const fw = state.mapWidth * res;
    const fh = state.mapHeight * res;
    if (this.fogCanvas.width !== fw || this.fogCanvas.height !== fh) {
      this.fogCanvas.width = fw;
      this.fogCanvas.height = fh;
    }

    const fctx = this.fogCtx;
    fctx.clearRect(0, 0, fw, fh);

    // Base darkness: explored = 0.44 dim shadow, unexplored = 0.96 deep desert shroud
    const img = fctx.createImageData(fw, fh);
    const data = img.data;
    const w = state.mapWidth;
    for (let ty = 0; ty < state.mapHeight; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const tile = state.tiles[ty * w + tx];
        const alpha = tile.visible ? 0 : tile.explored ? 112 : 248;
        for (let oy = 0; oy < res; oy++) {
          for (let ox = 0; ox < res; ox++) {
            const idx = ((ty * res + oy) * fw + (tx * res + ox)) * 4;
            data[idx] = 10;
            data[idx + 1] = 7;
            data[idx + 2] = 5;
            data[idx + 3] = alpha;
          }
        }
      }
    }
    fctx.putImageData(img, 0, 0);

    // Punch silky radial light circles for every player unit & building
    fctx.save();
    fctx.globalCompositeOperation = 'destination-out';
    const punch = (wx: number, wy: number, radius: number) => {
      const cx = wx * res;
      const cy = wy * res;
      const r = radius * res;
      const g = fctx.createRadialGradient(cx, cy, r * 0.62, cx, cy, r * 1.15);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      fctx.fillStyle = g;
      fctx.beginPath();
      fctx.arc(cx, cy, r * 1.15, 0, Math.PI * 2);
      fctx.fill();
    };

    for (const b of state.buildings) {
      if (b.team === 'player') {
        punch(b.tileX + b.width * 0.5, b.tileY + b.height * 0.5, BUILDINGS[b.type].sight);
      }
    }
    for (const u of state.units) {
      if (u.team === 'player') {
        punch(u.x, u.y, UNITS[u.type].sight);
      }
    }
    fctx.restore();
  }

  public render(
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement,
    state: GameState,
    hoverWorld: { x: number; y: number } | null,
    dragBox: DragBox,
    formationPreview: FormationPreview
  ): void {
    const w = canvas.width;
    const h = canvas.height;
    this.terrainCanvas.ensureBuilt(state);
    this.updateSmoothFogCanvas(state);

    ctx.fillStyle = '#0a0705';
    ctx.fillRect(0, 0, w, h);

    const scale = TILE_SIZE * state.camera.zoom;
    const shakeX = state.screenShake > 0 ? (Math.random() - 0.5) * state.screenShake * 2.2 : 0;
    const shakeY = state.screenShake > 0 ? (Math.random() - 0.5) * state.screenShake * 2.2 : 0;

    ctx.save();
    ctx.translate(
      Math.round(w * 0.5 - state.camera.x * scale + shakeX),
      Math.round(h * 0.5 - state.camera.y * scale + shakeY)
    );
    ctx.scale(state.camera.zoom, state.camera.zoom);

    const halfW = w / (2 * scale) + 2;
    const halfH = h / (2 * scale) + 2;
    const minX = Math.max(0, Math.floor(state.camera.x - halfW));
    const maxX = Math.min(state.mapWidth - 1, Math.ceil(state.camera.x + halfW));
    const minY = Math.max(0, Math.floor(state.camera.y - halfH));
    const maxY = Math.min(state.mapHeight - 1, Math.ceil(state.camera.y + halfH));

    // 1. Pre-rendered Organic HD 48px Terrain slice
    const srcX = minX * TILE_SIZE;
    const srcY = minY * TILE_SIZE;
    const srcW = (maxX - minX + 1) * TILE_SIZE;
    const srcH = (maxY - minY + 1) * TILE_SIZE;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.terrainCanvas.canvas, srcX, srcY, srcW, srcH, srcX, srcY, srcW, srcH);

    // 1b. Subtle glistening animated Spice Melange shimmer
    for (let ty = minY; ty <= maxY; ty++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const tile = state.tiles[ty * state.mapWidth + tx];
        if (tile.visible && tile.terrain === 'spice_thick') {
          const spark = Math.sin(state.time * 3.4 + tx * 1.9 + ty * 2.7);
          if (spark > 0.72) {
            ctx.fillStyle = `rgba(255, 224, 140, ${(spark - 0.72) * 2.2})`;
            ctx.beginPath();
            ctx.arc(
              (tx + 0.25 + ((tx * 7 + ty * 3) % 5) * 0.12) * TILE_SIZE,
              (ty + 0.25 + ((tx * 3 + ty * 11) % 5) * 0.12) * TILE_SIZE,
              2.2,
              0,
              Math.PI * 2
            );
            ctx.fill();
          }
        }
      }
    }

    // 2. Decals (tank tracks, scorched craters with cooling embers)
    for (const d of state.decals) {
      if (d.x < minX - 1 || d.x > maxX + 1 || d.y < minY - 1 || d.y > maxY + 1) continue;
      const tile = state.tiles[Math.floor(d.y) * state.mapWidth + Math.floor(d.x)];
      if (!tile || !tile.explored) continue;
      const fade = Math.max(0, 1 - d.age / d.maxAge);
      ctx.save();
      ctx.translate(d.x * TILE_SIZE, d.y * TILE_SIZE);
      ctx.rotate(d.angle);
      if (d.kind === 'track') {
        ctx.fillStyle = `rgba(88, 58, 28, ${fade * 0.34})`;
        const r = d.size * TILE_SIZE * 0.34;
        ctx.fillRect(-4, -r, 8, 3);
        ctx.fillRect(-4, r - 3, 8, 3);
      } else {
        const rad = d.size * TILE_SIZE * 0.45;
        const cg = ctx.createRadialGradient(0, 0, rad * 0.1, 0, 0, rad);
        cg.addColorStop(0, `rgba(18, 12, 8, ${fade * 0.78})`);
        cg.addColorStop(0.65, `rgba(48, 32, 20, ${fade * 0.45})`);
        cg.addColorStop(1, 'rgba(48, 32, 20, 0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.fill();
        if (d.kind === 'crater' && d.age < 5) {
          ctx.fillStyle = `rgba(255, 110, 30, ${(1 - d.age / 5) * 0.5})`;
          ctx.beginPath();
          ctx.arc(0, 0, rad * 0.28, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // 3. Tactical order paths for selected units (Move / Attack / Harvest / Shift-Waypoints)
    for (const u of state.units) {
      if (!u.selected || u.team !== 'player') continue;
      if (u.order === 'move' || u.order === 'attack_move' || u.order === 'harvest' || u.order === 'return_spice') {
        ctx.save();
        ctx.strokeStyle =
          u.order === 'attack_move'
            ? 'rgba(255, 95, 85, 0.5)'
            : u.order === 'harvest' || u.order === 'return_spice'
              ? 'rgba(255, 185, 65, 0.5)'
              : 'rgba(105, 255, 140, 0.45)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(u.x * TILE_SIZE, u.y * TILE_SIZE);
        ctx.lineTo(u.targetX * TILE_SIZE, u.targetY * TILE_SIZE);
        for (const wp of u.waypoints) {
          ctx.lineTo(wp.x * TILE_SIZE, wp.y * TILE_SIZE);
        }
        ctx.stroke();

        // Waypoint nodes
        ctx.setLineDash([]);
        ctx.fillStyle = u.order === 'attack_move' ? '#ff645a' : '#6dff8c';
        ctx.beginPath();
        ctx.arc(u.targetX * TILE_SIZE, u.targetY * TILE_SIZE, 3.2, 0, Math.PI * 2);
        ctx.fill();
        for (const wp of u.waypoints) {
          ctx.fillStyle = wp.attackMove ? '#ff645a' : '#6dff8c';
          ctx.beginPath();
          ctx.arc(wp.x * TILE_SIZE, wp.y * TILE_SIZE, 3.8, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }

    // 4. Buildings
    const spiceRatio = Math.min(1, state.playerEcon.credits / Math.max(1, state.playerEcon.spiceCapacity));
    for (const b of state.buildings) {
      if (b.tileX + b.width < minX || b.tileX > maxX || b.tileY + b.height < minY || b.tileY > maxY) {
        continue;
      }
      const centerTile =
        state.tiles[
          Math.min(state.mapHeight - 1, b.tileY + Math.floor(b.height / 2)) * state.mapWidth +
            Math.min(state.mapWidth - 1, b.tileX + Math.floor(b.width / 2))
        ];
      if (b.team !== 'player' && !centerTile.explored) continue;

      const px = b.tileX * TILE_SIZE;
      const py = b.tileY * TILE_SIZE;
      const bw = b.width * TILE_SIZE;
      const bh = b.height * TILE_SIZE;

      drawBuildingSprite(
        ctx,
        b.type,
        b.house,
        px,
        py,
        bw,
        bh,
        b.animPhase,
        b.turretAngle,
        b.team === 'player' ? spiceRatio : 0.6,
        b.type === 'palace' && b.superweaponCooldown <= 0,
        b.recoil,
        b.hp / b.maxHp
      );

      // Corner tactical selection brackets + Rally Point line
      if (b.selected) {
        drawCornerBrackets(ctx, px - 3, py - 3, bw + 6, bh + 6, '#6dff84', 12);

        if (BUILDINGS[b.type].canRally) {
          ctx.save();
          ctx.strokeStyle = 'rgba(109, 255, 132, 0.72)';
          ctx.setLineDash([7, 5]);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(px + bw * 0.5, py + bh * 0.5);
          ctx.lineTo(b.rallyX * TILE_SIZE, b.rallyY * TILE_SIZE);
          ctx.stroke();
          ctx.fillStyle = '#6dff84';
          ctx.beginPath();
          ctx.arc(b.rallyX * TILE_SIZE, b.rallyY * TILE_SIZE, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      if (b.repairing) {
        ctx.fillStyle = `rgba(94, 242, 255, ${0.55 + 0.4 * Math.sin(state.time * 8)})`;
        ctx.font = 'bold 18px monospace';
        ctx.fillText('+', px + bw - 18, py + 20);
      }

      if (b.selected || b.hp < b.maxHp) {
        drawHealthBar(ctx, px + 4, py - 9, bw - 8, 5, b.hp / b.maxHp);
      }
    }

    // 5. Sandworms (Shai-Hulud)
    for (const worm of state.worms) {
      const tile = state.tiles[Math.floor(worm.y) * state.mapWidth + Math.floor(worm.x)];
      if (!tile || !tile.visible) continue;
      if (worm.state === 'retreating' && worm.emergeProgress <= 0.05) continue;

      for (let i = worm.segments.length - 1; i >= 0; i--) {
        const seg = worm.segments[i];
        const r = (1 - i * 0.1) * 22;
        const g = ctx.createRadialGradient(
          seg.x * TILE_SIZE,
          seg.y * TILE_SIZE,
          2,
          seg.x * TILE_SIZE,
          seg.y * TILE_SIZE,
          r
        );
        g.addColorStop(0, i === 0 ? 'rgba(120, 74, 30, 0.8)' : 'rgba(166, 118, 58, 0.55)');
        g.addColorStop(1, 'rgba(166, 118, 58, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(seg.x * TILE_SIZE, seg.y * TILE_SIZE, r, 0, Math.PI * 2);
        ctx.fill();
      }

      if (worm.state === 'emerging' || worm.emergeProgress > 0.1) {
        const r = 14 + worm.emergeProgress * 28;
        const wx = worm.x * TILE_SIZE;
        const wy = worm.y * TILE_SIZE;
        ctx.fillStyle = '#6e4926';
        ctx.beginPath();
        ctx.arc(wx, wy, r + 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#241109';
        ctx.beginPath();
        ctx.arc(wx, wy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fff0cf';
        ctx.lineWidth = 2.5;
        for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
          ctx.beginPath();
          ctx.moveTo(wx + Math.cos(a) * r, wy + Math.sin(a) * r);
          ctx.lineTo(wx + Math.cos(a) * (r * 0.42), wy + Math.sin(a) * (r * 0.42));
          ctx.stroke();
        }
      }
    }

    // 6. Units
    for (const u of state.units) {
      if (u.x < minX - 1 || u.x > maxX + 1 || u.y < minY - 1 || u.y > maxY + 1) continue;
      const tile = state.tiles[Math.floor(u.y) * state.mapWidth + Math.floor(u.x)];
      if (u.team !== 'player' && (!tile || !tile.visible)) continue;

      const px = u.x * TILE_SIZE;
      const py = u.y * TILE_SIZE;
      const def = UNITS[u.type];

      if (u.selected) {
        const r = def.radius * TILE_SIZE + 5;
        ctx.strokeStyle = '#6dff84';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = 'rgba(109, 255, 132, 0.12)';
        ctx.fill();
      }

      if (u.deviatedTimer > 0) {
        ctx.strokeStyle = '#62ff7c';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(px, py, def.radius * TILE_SIZE + 8, 0, Math.PI * 2);
        ctx.stroke();
      }

      const hRatio = def.harvesterCapacity ? u.spiceLoad / def.harvesterCapacity : 0;
      const isMoving = Math.hypot(u.vx, u.vy) > 0.25;
      drawUnitSprite(
        ctx,
        u.type,
        u.house,
        px,
        py,
        u.angle,
        u.turretAngle,
        hRatio,
        u.stealth,
        u.recoil,
        state.time,
        isMoving
      );

      if (u.selected || u.hp < u.maxHp) {
        const barW = def.isInfantry ? 24 : 34;
        drawHealthBar(ctx, px - barW / 2, py - def.radius * TILE_SIZE - 10, barW, 4, u.hp / u.maxHp);
      }

      if (u.type === 'harvester' && u.spiceLoad > 0) {
        ctx.fillStyle = '#18110a';
        ctx.fillRect(px - 17, py + 19, 34, 4);
        ctx.fillStyle = '#ff922b';
        ctx.fillRect(px - 17, py + 19, 34 * hRatio, 4);
      }

      if (u.selected && u.controlGroup !== null) {
        ctx.fillStyle = 'rgba(14, 12, 10, 0.9)';
        ctx.fillRect(px + 12, py - 21, 14, 14);
        ctx.strokeStyle = '#ffd859';
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 12, py - 21, 14, 14);
        ctx.fillStyle = '#ffd859';
        ctx.font = 'bold 10px monospace';
        ctx.fillText(String(u.controlGroup), px + 15.5, py - 10.5);
      }
    }

    // 7. Projectiles & Additive Bloom Lighting Pass
    for (const p of state.projectiles) {
      const wDef = WEAPONS[p.weapon];
      const px = p.x * TILE_SIZE;
      const py = p.y * TILE_SIZE;
      const a = Math.atan2(p.vy, p.vx);

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(a);

      if (p.weapon === 'sonic') {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = '#66f7ff';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, 18, -0.78, 0.78);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(-5, 0, 13, -0.62, 0.62);
        ctx.stroke();
      } else if (
        p.weapon === 'missile' ||
        p.weapon === 'rocket' ||
        p.weapon === 'quad_rocket' ||
        p.weapon === 'fremen_rocket' ||
        p.weapon === 'turret_rocket' ||
        p.weapon === 'deviator_gas'
      ) {
        ctx.fillStyle = '#e6edf5';
        ctx.fillRect(-7, -2, 13, 4);
        ctx.globalCompositeOperation = 'lighter';
        const flame = ctx.createRadialGradient(-9, 0, 1, -9, 0, 11);
        flame.addColorStop(0, '#fff4b8');
        flame.addColorStop(0.5, wDef.color);
        flame.addColorStop(1, 'rgba(255,100,20,0)');
        ctx.fillStyle = flame;
        ctx.beginPath();
        ctx.arc(-9, 0, 11, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.weapon === 'plasma') {
        ctx.globalCompositeOperation = 'lighter';
        const pg = ctx.createRadialGradient(0, 0, 1, 0, 0, 14);
        pg.addColorStop(0, '#ffffff');
        pg.addColorStop(0.35, '#ff4d4d');
        pg.addColorStop(1, 'rgba(255,40,40,0)');
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(0, 0, 14, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = wDef.color;
        ctx.fillRect(-6, -1.6, 12, 3.2);
      }
      ctx.restore();
    }

    // 8. Particles (with additive glow on explosions, sparks, sonic waves)
    for (const p of state.particles) {
      const t = p.age / p.maxAge;
      const alpha = p.alpha * (1 - t);
      const radius = (p.size + (p.maxSize - p.size) * t) * TILE_SIZE * 0.55;
      const px = p.x * TILE_SIZE;
      const py = p.y * TILE_SIZE;

      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      if (p.kind === 'explosion' || p.kind === 'spark' || p.kind === 'sonic' || p.kind === 'ring') {
        ctx.globalCompositeOperation = 'lighter';
      }
      if (p.kind === 'ring' || p.kind === 'sonic' || p.kind === 'worm_sand') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.kind === 'sonic' ? 3 : 2.5;
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const g = ctx.createRadialGradient(px, py, radius * 0.1, px, py, radius);
        g.addColorStop(0, p.color);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 9. Silky Smooth Radial Fog of War overlay (ZERO blocky squares!)
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(
      this.fogCanvas,
      0,
      0,
      this.fogCanvas.width,
      this.fogCanvas.height,
      0,
      0,
      state.mapWidth * TILE_SIZE,
      state.mapHeight * TILE_SIZE
    );
    ctx.restore();

    // 10. Command markers
    for (const m of state.markers) {
      const t = m.age / m.maxAge;
      const px = m.x * TILE_SIZE;
      const py = m.y * TILE_SIZE;
      ctx.save();
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle =
        m.kind === 'attack' ? '#ff4d4d' : m.kind === 'superweapon' ? '#ffd84d' : '#6dff84';
      ctx.lineWidth = 2.5;
      const r = 8 + (1 - t) * 20;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 11. Live Right-Click-Drag Formation Preview
    if (formationPreview.active && formationPreview.slots.length > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(109, 255, 132, 0.75)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(formationPreview.startX * TILE_SIZE, formationPreview.startY * TILE_SIZE);
      ctx.lineTo(formationPreview.endX * TILE_SIZE, formationPreview.endY * TILE_SIZE);
      ctx.stroke();
      ctx.setLineDash([]);

      for (const s of formationPreview.slots) {
        const sx = s.x * TILE_SIZE;
        const sy = s.y * TILE_SIZE;
        ctx.fillStyle = 'rgba(109, 255, 132, 0.32)';
        ctx.beginPath();
        ctx.arc(sx, sy, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#7dff97';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 12. Smart Building Placement Preview with live Concrete % badge
    if (state.placingBuilding && hoverWorld) {
      const bType = state.placingBuilding;
      const def = BUILDINGS[bType];
      const tx = Math.floor(hoverWorld.x - def.width * 0.5 + 0.5);
      const ty = Math.floor(hoverWorld.y - def.height * 0.5 + 0.5);
      const valid = canPlaceBuilding(state, bType, tx, ty, 'player');

      let concreteCount = 0;
      const total = def.width * def.height;
      for (let y = ty; y < ty + def.height; y++) {
        for (let x = tx; x < tx + def.width; x++) {
          const tile =
            x >= 0 && y >= 0 && x < state.mapWidth && y < state.mapHeight
              ? state.tiles[y * state.mapWidth + x]
              : null;
          const tileOk =
            valid &&
            tile &&
            tile.buildingId === null &&
            (def.isSlab ? tile.terrain === 'rock' : tile.terrain === 'rock' || tile.terrain === 'concrete');
          const hasConcrete = tile?.terrain === 'concrete';
          if (hasConcrete) concreteCount++;
          ctx.fillStyle = tileOk
            ? hasConcrete || def.isSlab
              ? 'rgba(80, 255, 130, 0.36)'
              : 'rgba(255, 210, 70, 0.36)'
            : 'rgba(255, 65, 65, 0.46)';
          ctx.fillRect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
          ctx.strokeStyle = tileOk ? (hasConcrete || def.isSlab ? '#6dff84' : '#ffd859') : '#ff4d4d';
          ctx.lineWidth = 2;
          ctx.strokeRect(x * TILE_SIZE + 1, y * TILE_SIZE + 1, TILE_SIZE - 2, TILE_SIZE - 2);
        }
      }

      if (!def.isSlab) {
        ctx.save();
        ctx.globalAlpha = 0.68;
        drawBuildingSprite(
          ctx,
          bType,
          state.playerHouse,
          tx * TILE_SIZE,
          ty * TILE_SIZE,
          def.width * TILE_SIZE,
          def.height * TILE_SIZE,
          state.time,
          0
        );
        ctx.restore();

        if (valid) {
          const pct = Math.round((concreteCount / total) * 100);
          const bx = tx * TILE_SIZE;
          const by = ty * TILE_SIZE - 24;
          const label = pct === 100 ? 'Beton 100 % (plné HP)' : `Beton ${pct} % (${50 + Math.round(pct / 2)} % HP)`;
          ctx.fillStyle = 'rgba(14, 11, 8, 0.9)';
          ctx.fillRect(bx, by, 168, 20);
          ctx.fillStyle = pct === 100 ? '#6dff84' : '#ffd859';
          ctx.font = 'bold 11px sans-serif';
          ctx.fillText(label, bx + 6, by + 14);
        }
      }
    }

    // 13. Superweapon target reticle
    if (state.superweaponTargetMode && hoverWorld) {
      const px = hoverWorld.x * TILE_SIZE;
      const py = hoverWorld.y * TILE_SIZE;
      ctx.strokeStyle = '#ff4d4d';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(px, py, TILE_SIZE * 2.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(px - 28, py);
      ctx.lineTo(px + 28, py);
      ctx.moveTo(px, py - 28);
      ctx.lineTo(px, py + 28);
      ctx.stroke();
    }

    ctx.restore();

    // 14. Atmospheric Arrakis Desert Dust Motes drifting across viewport
    ctx.save();
    for (const m of this.dustMotes) {
      const mx = ((m.x + state.time * m.speed) % 1) * w;
      const my = ((m.y + state.time * m.speed * 0.35) % 1) * h;
      ctx.fillStyle = `rgba(246, 208, 138, ${m.alpha})`;
      ctx.beginPath();
      ctx.arc(mx, my, m.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 15. Screen-space Box Select overlay
    if (dragBox.active) {
      const x = Math.min(dragBox.startX, dragBox.endX);
      const y = Math.min(dragBox.startY, dragBox.endY);
      const bw = Math.abs(dragBox.endX - dragBox.startX);
      const bh = Math.abs(dragBox.endY - dragBox.startY);
      ctx.fillStyle = 'rgba(109, 255, 132, 0.14)';
      ctx.fillRect(x, y, bw, bh);
      ctx.strokeStyle = '#6dff84';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(x, y, bw, bh);
    }
  }

  public renderMinimap(
    minimapCanvas: HTMLCanvasElement,
    mainCanvas: HTMLCanvasElement,
    state: GameState
  ): void {
    const ctx = minimapCanvas.getContext('2d')!;
    const mw = minimapCanvas.width;
    const mh = minimapCanvas.height;

    if (!state.playerEcon.hasRadar) {
      ctx.fillStyle = '#120f0c';
      ctx.fillRect(0, 0, mw, mh);
      for (let i = 0; i < 160; i++) {
        const v = 30 + Math.floor(Math.random() * 55);
        ctx.fillStyle = `rgb(${v},${v - 4},${v - 8})`;
        ctx.fillRect(Math.random() * mw, Math.random() * mh, 3, 2);
      }
      ctx.fillStyle = '#e8b642';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('RADAR OFFLINE', mw * 0.5, mh * 0.46);
      ctx.fillStyle = '#b0a08a';
      ctx.font = '10px monospace';
      ctx.fillText(
        state.playerEcon.powerProduced < state.playerEcon.powerConsumed
          ? 'MÁLO ENERGIE'
          : 'POSTAVTE RADAR',
        mw * 0.5,
        mh * 0.58
      );
      ctx.textAlign = 'left';
      return;
    }

    if (
      state.minimapDirty ||
      this.minimapCache.width !== state.mapWidth ||
      this.minimapCache.height !== state.mapHeight
    ) {
      this.minimapCache.width = state.mapWidth;
      this.minimapCache.height = state.mapHeight;
      const img = this.minimapCacheCtx.createImageData(state.mapWidth, state.mapHeight);
      const data = img.data;
      for (let i = 0; i < state.tiles.length; i++) {
        const tile = state.tiles[i];
        const o = i * 4;
        if (!tile.explored) {
          data[o] = 10;
          data[o + 1] = 8;
          data[o + 2] = 6;
          data[o + 3] = 255;
          continue;
        }
        let r = 212;
        let g = 166;
        let b = 94;
        if (tile.terrain === 'dunes') {
          r = 188;
          g = 140;
          b = 68;
        } else if (tile.terrain === 'spice_thin') {
          r = 216;
          g = 114;
          b = 40;
        } else if (tile.terrain === 'spice_thick') {
          r = 236;
          g = 86;
          b = 18;
        } else if (tile.terrain === 'rock') {
          r = 126;
          g = 108;
          b = 88;
        } else if (tile.terrain === 'concrete') {
          r = 152;
          g = 158;
          b = 164;
        } else if (tile.terrain === 'mountain') {
          r = 76;
          g = 58;
          b = 42;
        }
        if (!tile.visible) {
          r *= 0.58;
          g *= 0.58;
          b *= 0.58;
        }
        data[o] = r;
        data[o + 1] = g;
        data[o + 2] = b;
        data[o + 3] = 255;
      }
      this.minimapCacheCtx.putImageData(img, 0, 0);
      state.minimapDirty = false;
    }

    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.minimapCache, 0, 0, mw, mh);

    // Subtle animated radar scanline sweep!
    const scanY = ((state.time * 42) % (mh + 24)) - 12;
    const scanGrad = ctx.createLinearGradient(0, scanY - 12, 0, scanY + 2);
    scanGrad.addColorStop(0, 'rgba(92, 240, 255, 0)');
    scanGrad.addColorStop(1, 'rgba(92, 240, 255, 0.16)');
    ctx.fillStyle = scanGrad;
    ctx.fillRect(0, scanY - 12, mw, 14);

    const sx = mw / state.mapWidth;
    const sy = mh / state.mapHeight;

    for (const b of state.buildings) {
      const tile = state.tiles[b.tileY * state.mapWidth + b.tileX];
      if (b.team !== 'player' && (!tile || !tile.explored)) continue;
      ctx.fillStyle = HOUSES[b.house].colorLight;
      ctx.fillRect(b.tileX * sx, b.tileY * sy, Math.max(2.5, b.width * sx), Math.max(2.5, b.height * sy));
    }

    for (const u of state.units) {
      const tile = state.tiles[Math.floor(u.y) * state.mapWidth + Math.floor(u.x)];
      if (u.team !== 'player' && (!tile || !tile.visible)) continue;
      ctx.fillStyle = u.team === 'player' ? '#7dff97' : HOUSES[u.house].colorLight;
      ctx.fillRect(u.x * sx - 1.4, u.y * sy - 1.4, 3, 3);
    }

    for (const w of state.worms) {
      if (w.state === 'hunting' || w.state === 'emerging') {
        ctx.fillStyle = Math.floor(state.time * 6) % 2 === 0 ? '#ffffff' : '#ff3b3b';
        ctx.fillRect(w.x * sx - 2.5, w.y * sy - 2.5, 5, 5);
      }
    }

    // Camera viewport box
    const scale = TILE_SIZE * state.camera.zoom;
    const viewW = mainCanvas.width / scale;
    const viewH = mainCanvas.height / scale;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(
      (state.camera.x - viewW * 0.5) * sx,
      (state.camera.y - viewH * 0.5) * sy,
      viewW * sx,
      viewH * sy
    );
  }
}

function drawHealthBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  ratio: number
): void {
  const clamped = Math.max(0, Math.min(1, ratio));
  ctx.fillStyle = 'rgba(10, 10, 10, 0.85)';
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  ctx.fillStyle = clamped > 0.55 ? '#4ee465' : clamped > 0.28 ? '#f5c542' : '#ff4545';
  ctx.fillRect(x, y, w * clamped, h);
}

function drawCornerBrackets(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  len: number
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  // TL
  ctx.moveTo(x, y + len);
  ctx.lineTo(x, y);
  ctx.lineTo(x + len, y);
  // TR
  ctx.moveTo(x + w - len, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + len);
  // BR
  ctx.moveTo(x + w, y + h - len);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w - len, y + h);
  // BL
  ctx.moveTo(x + len, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + h - len);
  ctx.stroke();
}
