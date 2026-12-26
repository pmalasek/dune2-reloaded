import { BUILDINGS, HOUSES, TILE_SIZE, UNITS, WEAPONS } from '../data/definitions';
import { canPlaceBuilding } from '../engine/simulation';
import { GameState } from '../types';
import { drawBuildingSprite, drawUnitSprite, SpriteBank } from './sprites';

export interface DragBox {
  active: boolean;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

export class GameRenderer {
  private sprites: SpriteBank;
  private minimapCache: HTMLCanvasElement;
  private minimapCacheCtx: CanvasRenderingContext2D;

  constructor(sprites: SpriteBank) {
    this.sprites = sprites;
    this.minimapCache = document.createElement('canvas');
    this.minimapCacheCtx = this.minimapCache.getContext('2d')!;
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

  public render(
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement,
    state: GameState,
    hoverWorld: { x: number; y: number } | null,
    dragBox: DragBox
  ): void {
    const w = canvas.width;
    const h = canvas.height;
    ctx.imageSmoothingEnabled = false;

    ctx.fillStyle = '#0c0a08';
    ctx.fillRect(0, 0, w, h);

    const scale = TILE_SIZE * state.camera.zoom;
    const shakeX = state.screenShake > 0 ? (Math.random() - 0.5) * state.screenShake * 1.5 : 0;
    const shakeY = state.screenShake > 0 ? (Math.random() - 0.5) * state.screenShake * 1.5 : 0;

    ctx.save();
    ctx.translate(
      Math.round(w * 0.5 - state.camera.x * scale + shakeX),
      Math.round(h * 0.5 - state.camera.y * scale + shakeY)
    );
    ctx.scale(state.camera.zoom, state.camera.zoom);

    // Visible tile bounds
    const halfW = w / (2 * scale) + 2;
    const halfH = h / (2 * scale) + 2;
    const minX = Math.max(0, Math.floor(state.camera.x - halfW));
    const maxX = Math.min(state.mapWidth - 1, Math.ceil(state.camera.x + halfW));
    const minY = Math.max(0, Math.floor(state.camera.y - halfH));
    const maxY = Math.min(state.mapHeight - 1, Math.ceil(state.camera.y + halfH));

    // 1. Terrain tiles
    for (let ty = minY; ty <= maxY; ty++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const tile = state.tiles[ty * state.mapWidth + tx];
        if (!tile.explored) {
          ctx.fillStyle = '#0a0806';
          ctx.fillRect(tx * TILE_SIZE, ty * TILE_SIZE, TILE_SIZE, TILE_SIZE);
          continue;
        }
        const img = this.sprites.tiles[tile.terrain][tile.variant];
        ctx.drawImage(img, tx * TILE_SIZE, ty * TILE_SIZE);

        // Subtle rock-edge bevel shadow when rock borders sand/dunes
        if (tile.terrain === 'rock' && ty + 1 < state.mapHeight) {
          const below = state.tiles[(ty + 1) * state.mapWidth + tx];
          if (below.terrain !== 'rock' && below.terrain !== 'concrete' && below.terrain !== 'mountain') {
            ctx.fillStyle = 'rgba(42, 30, 18, 0.45)';
            ctx.fillRect(tx * TILE_SIZE, (ty + 1) * TILE_SIZE - 4, TILE_SIZE, 4);
          }
        }
      }
    }

    // 2. Decals (tank tracks, craters, scorch marks)
    for (const d of state.decals) {
      if (d.x < minX - 1 || d.x > maxX + 1 || d.y < minY - 1 || d.y > maxY + 1) continue;
      const tile = state.tiles[Math.floor(d.y) * state.mapWidth + Math.floor(d.x)];
      if (!tile || !tile.explored) continue;
      const fade = Math.max(0, 1 - d.age / d.maxAge);
      ctx.save();
      ctx.translate(d.x * TILE_SIZE, d.y * TILE_SIZE);
      ctx.rotate(d.angle);
      if (d.kind === 'track') {
        ctx.fillStyle = `rgba(92, 65, 34, ${fade * 0.35})`;
        const r = d.size * TILE_SIZE * 0.35;
        ctx.fillRect(-3, -r, 6, 2);
        ctx.fillRect(-3, r - 2, 6, 2);
      } else {
        ctx.fillStyle = `rgba(38, 28, 20, ${fade * 0.55})`;
        ctx.beginPath();
        ctx.arc(0, 0, d.size * TILE_SIZE * 0.45, 0, Math.PI * 2);
        ctx.fill();
        if (d.kind === 'crater') {
          ctx.fillStyle = `rgba(22, 16, 11, ${fade * 0.65})`;
          ctx.beginPath();
          ctx.arc(0, 0, d.size * TILE_SIZE * 0.25, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // 3. Buildings
    const spiceRatio = Math.min(1, state.playerEcon.credits / Math.max(1, state.playerEcon.spiceCapacity));
    for (const b of state.buildings) {
      if (b.tileX + b.width < minX || b.tileX > maxX || b.tileY + b.height < minY || b.tileY > maxY) {
        continue;
      }
      // Show enemy buildings only if explored
      const centerTile =
        state.tiles[
          Math.min(state.mapHeight - 1, b.tileY + Math.floor(b.height / 2)) * state.mapWidth +
            Math.min(state.mapWidth - 1, b.tileX + Math.floor(b.width / 2))
        ];
      if (b.team === 'enemy' && !centerTile.explored) continue;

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
        b.type === 'palace' && b.superweaponCooldown <= 0
      );

      // Selection bracket + rally line
      if (b.selected) {
        ctx.strokeStyle = '#6dff84';
        ctx.lineWidth = 2;
        ctx.strokeRect(px - 2, py - 2, bw + 4, bh + 4);

        if (BUILDINGS[b.type].canRally) {
          ctx.save();
          ctx.strokeStyle = 'rgba(109, 255, 132, 0.65)';
          ctx.setLineDash([5, 5]);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(px + bw * 0.5, py + bh * 0.5);
          ctx.lineTo(b.rallyX * TILE_SIZE, b.rallyY * TILE_SIZE);
          ctx.stroke();
          ctx.fillStyle = '#6dff84';
          ctx.beginPath();
          ctx.arc(b.rallyX * TILE_SIZE, b.rallyY * TILE_SIZE, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // Repairing wrench pulse
      if (b.repairing) {
        ctx.fillStyle = `rgba(94, 242, 255, ${0.5 + 0.4 * Math.sin(state.time * 8)})`;
        ctx.font = 'bold 14px monospace';
        ctx.fillText('+', px + bw - 14, py + 15);
      }

      // Health bar if damaged or selected
      if (b.selected || b.hp < b.maxHp) {
        drawHealthBar(ctx, px + 3, py - 7, bw - 6, 4, b.hp / b.maxHp);
      }
    }

    // 4. Sandworms
    for (const worm of state.worms) {
      const tile = state.tiles[Math.floor(worm.y) * state.mapWidth + Math.floor(worm.x)];
      if (!tile || !tile.visible) continue;
      if (worm.state === 'retreating' && worm.emergeProgress <= 0.05) continue;

      // Trailing sand displacement mounds
      for (let i = worm.segments.length - 1; i >= 0; i--) {
        const seg = worm.segments[i];
        const r = (1 - i * 0.1) * 14;
        ctx.fillStyle = i === 0 ? 'rgba(130, 88, 42, 0.7)' : 'rgba(170, 125, 66, 0.45)';
        ctx.beginPath();
        ctx.arc(seg.x * TILE_SIZE, seg.y * TILE_SIZE, r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Gaping Shai-Hulud mouth when emerging!
      if (worm.state === 'emerging' || worm.emergeProgress > 0.1) {
        const r = 10 + worm.emergeProgress * 18;
        const wx = worm.x * TILE_SIZE;
        const wy = worm.y * TILE_SIZE;
        ctx.fillStyle = '#6e4c2a';
        ctx.beginPath();
        ctx.arc(wx, wy, r + 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2b160d';
        ctx.beginPath();
        ctx.arc(wx, wy, r, 0, Math.PI * 2);
        ctx.fill();
        // Concentric crystalline teeth
        ctx.strokeStyle = '#f5e6c4';
        ctx.lineWidth = 2;
        for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
          ctx.beginPath();
          ctx.moveTo(wx + Math.cos(a) * r, wy + Math.sin(a) * r);
          ctx.lineTo(wx + Math.cos(a) * (r * 0.45), wy + Math.sin(a) * (r * 0.45));
          ctx.stroke();
        }
      }
    }

    // 5. Units
    for (const u of state.units) {
      if (u.x < minX - 1 || u.x > maxX + 1 || u.y < minY - 1 || u.y > maxY + 1) continue;
      const tile = state.tiles[Math.floor(u.y) * state.mapWidth + Math.floor(u.x)];
      if (u.team === 'enemy' && (!tile || !tile.visible)) continue;

      const px = u.x * TILE_SIZE;
      const py = u.y * TILE_SIZE;
      const def = UNITS[u.type];

      if (u.selected) {
        ctx.strokeStyle = '#6dff84';
        ctx.lineWidth = 1.6;
        const r = def.radius * TILE_SIZE + 5;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Deviated mind-control ring
      if (u.deviatedTimer > 0) {
        ctx.strokeStyle = '#62ff7c';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, def.radius * TILE_SIZE + 7, 0, Math.PI * 2);
        ctx.stroke();
      }

      const hRatio = def.harvesterCapacity ? u.spiceLoad / def.harvesterCapacity : 0;
      drawUnitSprite(ctx, u.type, u.house, px, py, u.angle, u.turretAngle, hRatio, u.stealth);

      if (u.selected || u.hp < u.maxHp) {
        const barW = def.isInfantry ? 16 : 24;
        drawHealthBar(ctx, px - barW / 2, py - def.radius * TILE_SIZE - 8, barW, 3.5, u.hp / u.maxHp);
      }

      // Harvester spice load bar beneath health
      if (u.type === 'harvester' && u.spiceLoad > 0) {
        ctx.fillStyle = '#1a120a';
        ctx.fillRect(px - 12, py + 14, 24, 3);
        ctx.fillStyle = '#ff922b';
        ctx.fillRect(px - 12, py + 14, 24 * hRatio, 3);
      }

      // Control group badge
      if (u.selected && u.controlGroup !== null) {
        ctx.fillStyle = '#111';
        ctx.fillRect(px + 9, py - 15, 11, 11);
        ctx.fillStyle = '#ffd859';
        ctx.font = 'bold 9px monospace';
        ctx.fillText(String(u.controlGroup), px + 11.5, py - 6.5);
      }
    }

    // 6. Projectiles
    for (const p of state.projectiles) {
      const wDef = WEAPONS[p.weapon];
      const px = p.x * TILE_SIZE;
      const py = p.y * TILE_SIZE;
      const a = Math.atan2(p.vy, p.vx);

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(a);

      if (p.weapon === 'sonic') {
        ctx.strokeStyle = '#66f7ff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 12, -0.75, 0.75);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(-4, 0, 9, -0.6, 0.6);
        ctx.stroke();
      } else if (p.weapon === 'missile' || p.weapon === 'rocket' || p.weapon === 'turret_rocket' || p.weapon === 'deviator_gas') {
        ctx.fillStyle = '#d9dfe6';
        ctx.fillRect(-5, -1.5, 9, 3);
        ctx.fillStyle = wDef.color;
        ctx.fillRect(-8, -2, 4, 4);
      } else if (p.weapon === 'plasma') {
        ctx.fillStyle = '#ff3b3b';
        ctx.beginPath();
        ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff0a6';
        ctx.beginPath();
        ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = wDef.color;
        ctx.fillRect(-4, -1.3, 8, 2.6);
      }
      ctx.restore();
    }

    // 7. Particles
    for (const p of state.particles) {
      const t = p.age / p.maxAge;
      const alpha = p.alpha * (1 - t);
      const radius = (p.size + (p.maxSize - p.size) * t) * TILE_SIZE * 0.5;
      const px = p.x * TILE_SIZE;
      const py = p.y * TILE_SIZE;

      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      if (p.kind === 'ring' || p.kind === 'sonic' || p.kind === 'worm_sand') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.kind === 'sonic' ? 2.5 : 2;
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 8. Fog of War dimming over explored-but-not-visible tiles
    for (let ty = minY; ty <= maxY; ty++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const tile = state.tiles[ty * state.mapWidth + tx];
        if (tile.explored && !tile.visible) {
          ctx.fillStyle = 'rgba(10, 8, 6, 0.48)';
          ctx.fillRect(tx * TILE_SIZE, ty * TILE_SIZE, TILE_SIZE, TILE_SIZE);
        }
      }
    }

    // 9. Command markers
    for (const m of state.markers) {
      const t = m.age / m.maxAge;
      const px = m.x * TILE_SIZE;
      const py = m.y * TILE_SIZE;
      ctx.save();
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle =
        m.kind === 'attack' ? '#ff4d4d' : m.kind === 'superweapon' ? '#ffd84d' : '#6dff84';
      ctx.lineWidth = 2;
      const r = 6 + (1 - t) * 14;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 10. Building placement ghost preview
    if (state.placingBuilding && hoverWorld) {
      const bType = state.placingBuilding;
      const def = BUILDINGS[bType];
      const tx = Math.floor(hoverWorld.x - def.width * 0.5 + 0.5);
      const ty = Math.floor(hoverWorld.y - def.height * 0.5 + 0.5);
      const valid = canPlaceBuilding(state, bType, tx, ty, 'player');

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
          ctx.fillStyle = tileOk
            ? hasConcrete || def.isSlab
              ? 'rgba(80, 255, 120, 0.42)'
              : 'rgba(255, 210, 70, 0.42)'
            : 'rgba(255, 65, 65, 0.48)';
          ctx.fillRect(x * TILE_SIZE, y * TILE_SIZE, TILE_SIZE, TILE_SIZE);
          ctx.strokeStyle = tileOk ? '#6dff84' : '#ff4d4d';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(x * TILE_SIZE + 1, y * TILE_SIZE + 1, TILE_SIZE - 2, TILE_SIZE - 2);
        }
      }

      if (!def.isSlab) {
        ctx.save();
        ctx.globalAlpha = 0.6;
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
      }
    }

    // Superweapon target reticle
    if (state.superweaponTargetMode && hoverWorld) {
      const px = hoverWorld.x * TILE_SIZE;
      const py = hoverWorld.y * TILE_SIZE;
      ctx.strokeStyle = '#ff4d4d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, TILE_SIZE * 2.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(px - 22, py);
      ctx.lineTo(px + 22, py);
      ctx.moveTo(px, py - 22);
      ctx.lineTo(px, py + 22);
      ctx.stroke();
    }

    ctx.restore();

    // 11. Screen-space multi-unit Box Select overlay
    if (dragBox.active) {
      const x = Math.min(dragBox.startX, dragBox.endX);
      const y = Math.min(dragBox.startY, dragBox.endY);
      const bw = Math.abs(dragBox.endX - dragBox.startX);
      const bh = Math.abs(dragBox.endY - dragBox.startY);
      ctx.fillStyle = 'rgba(109, 255, 132, 0.14)';
      ctx.fillRect(x, y, bw, bh);
      ctx.strokeStyle = '#6dff84';
      ctx.lineWidth = 1.5;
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
      // Classic Dune II offline radar static!
      ctx.fillStyle = '#141210';
      ctx.fillRect(0, 0, mw, mh);
      for (let i = 0; i < 160; i++) {
        const v = 35 + Math.floor(Math.random() * 55);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(Math.random() * mw, Math.random() * mh, 3, 2);
      }
      ctx.fillStyle = '#e8b62c';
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
        let r = 210;
        let g = 165;
        let b = 92;
        if (tile.terrain === 'dunes') {
          r = 186;
          g = 138;
          b = 68;
        } else if (tile.terrain === 'spice_thin') {
          r = 214;
          g = 114;
          b = 42;
        } else if (tile.terrain === 'spice_thick') {
          r = 235;
          g = 90;
          b = 20;
        } else if (tile.terrain === 'rock') {
          r = 122;
          g = 105;
          b = 85;
        } else if (tile.terrain === 'concrete') {
          r = 148;
          g = 152;
          b = 156;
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

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.minimapCache, 0, 0, mw, mh);

    const sx = mw / state.mapWidth;
    const sy = mh / state.mapHeight;

    // Buildings on minimap
    for (const b of state.buildings) {
      const tile = state.tiles[b.tileY * state.mapWidth + b.tileX];
      if (b.team === 'enemy' && (!tile || !tile.explored)) continue;
      ctx.fillStyle = HOUSES[b.house].colorLight;
      ctx.fillRect(b.tileX * sx, b.tileY * sy, Math.max(2, b.width * sx), Math.max(2, b.height * sy));
    }

    // Units on minimap
    for (const u of state.units) {
      const tile = state.tiles[Math.floor(u.y) * state.mapWidth + Math.floor(u.x)];
      if (u.team === 'enemy' && (!tile || !tile.visible)) continue;
      ctx.fillStyle = u.team === 'player' ? '#7dff97' : HOUSES[u.house].colorLight;
      ctx.fillRect(u.x * sx - 1.2, u.y * sy - 1.2, 2.6, 2.6);
    }

    // Wormsign blips
    for (const w of state.worms) {
      if (w.state === 'hunting' || w.state === 'emerging') {
        ctx.fillStyle = Math.floor(state.time * 6) % 2 === 0 ? '#ffffff' : '#ff3b3b';
        ctx.fillRect(w.x * sx - 2, w.y * sy - 2, 4, 4);
      }
    }

    // Camera viewport rectangle
    const scale = TILE_SIZE * state.camera.zoom;
    const viewW = mainCanvas.width / scale;
    const viewH = mainCanvas.height / scale;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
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
  ctx.fillStyle = '#111';
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  ctx.fillStyle = clamped > 0.55 ? '#4ee465' : clamped > 0.28 ? '#f5c542' : '#ff4545';
  ctx.fillRect(x, y, w * clamped, h);
}
