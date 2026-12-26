import { HOUSES, TILE_SIZE } from '../data/definitions';
import { BuildingType, HouseId, TerrainType, UnitType } from '../types';

export interface SpriteBank {
  tiles: Record<TerrainType, HTMLCanvasElement[]>;
  getUnitIcon(type: UnitType, house: HouseId): string;
  getBuildingIcon(type: BuildingType, house: HouseId): string;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

function seeded(n: number): () => number {
  let s = n >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function bakeTerrainTile(terrain: TerrainType, variant: number): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(TILE_SIZE, TILE_SIZE);
  const rand = seeded(variant * 919 + terrain.length * 131 + terrain.charCodeAt(0) * 37);

  if (terrain === 'sand') {
    ctx.fillStyle = '#d7a860';
    ctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    for (let y = 0; y < TILE_SIZE; y += 2) {
      for (let x = 0; x < TILE_SIZE; x += 2) {
        const r = rand();
        if (r > 0.82) {
          ctx.fillStyle = '#e3b874';
          ctx.fillRect(x, y, 2, 2);
        } else if (r < 0.16) {
          ctx.fillStyle = '#c5954e';
          ctx.fillRect(x, y, 2, 2);
        }
      }
    }
    // Subtle wind ripples
    ctx.fillStyle = 'rgba(176, 126, 58, 0.25)';
    for (let i = 0; i < 3; i++) {
      const rx = Math.floor(rand() * 18);
      const ry = Math.floor(rand() * 28);
      ctx.fillRect(rx, ry, 10 + Math.floor(rand() * 8), 1);
    }
  } else if (terrain === 'dunes') {
    ctx.fillStyle = '#cc9950';
    ctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    // Curved wind-swept dune ridges
    for (let i = 0; i < 3; i++) {
      const yOff = 5 + i * 10;
      ctx.fillStyle = '#e8c17d';
      ctx.beginPath();
      ctx.moveTo(0, yOff + 2);
      ctx.quadraticCurveTo(16, yOff - 4 + (variant % 2) * 3, 32, yOff + 2);
      ctx.lineTo(32, yOff + 5);
      ctx.quadraticCurveTo(16, yOff - 1 + (variant % 2) * 3, 0, yOff + 5);
      ctx.fill();

      ctx.fillStyle = '#a87435';
      ctx.beginPath();
      ctx.moveTo(0, yOff + 5);
      ctx.quadraticCurveTo(16, yOff - 1 + (variant % 2) * 3, 32, yOff + 5);
      ctx.lineTo(32, yOff + 8);
      ctx.quadraticCurveTo(16, yOff + 2 + (variant % 2) * 3, 0, yOff + 8);
      ctx.fill();
    }
    for (let i = 0; i < 24; i++) {
      ctx.fillStyle = rand() > 0.5 ? '#deb168' : '#b27f3d';
      ctx.fillRect(Math.floor(rand() * 30), Math.floor(rand() * 30), 2, 2);
    }
  } else if (terrain === 'spice_thin' || terrain === 'spice_thick') {
    // Base sand
    ctx.drawImage(bakeTerrainTile('sand', variant), 0, 0);
    const thick = terrain === 'spice_thick';
    const count = thick ? 130 : 62;
    for (let i = 0; i < count; i++) {
      const px = Math.floor(rand() * 30);
      const py = Math.floor(rand() * 30);
      const r = rand();
      ctx.fillStyle = thick
        ? r > 0.65
          ? '#a63e12'
          : r > 0.3
            ? '#c95c1c'
            : '#eb8634'
        : r > 0.55
          ? '#c76624'
          : '#de873b';
      ctx.fillRect(px, py, thick ? 3 : 2, thick ? 3 : 2);
    }
    if (thick) {
      // Rich central spice crust
      ctx.fillStyle = 'rgba(155, 52, 12, 0.32)';
      ctx.fillRect(4, 4, 24, 24);
      for (let i = 0; i < 18; i++) {
        ctx.fillStyle = '#ffaa44';
        ctx.fillRect(Math.floor(rand() * 28) + 2, Math.floor(rand() * 28) + 2, 1, 1);
      }
    }
  } else if (terrain === 'rock') {
    ctx.fillStyle = '#8b7760';
    ctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    for (let y = 0; y < TILE_SIZE; y += 2) {
      for (let x = 0; x < TILE_SIZE; x += 2) {
        const r = rand();
        if (r > 0.78) {
          ctx.fillStyle = '#a38f76';
          ctx.fillRect(x, y, 2, 2);
        } else if (r < 0.22) {
          ctx.fillStyle = '#6f5d49';
          ctx.fillRect(x, y, 2, 2);
        }
      }
    }
    // Cracked strata lines
    ctx.fillStyle = '#5c4b3a';
    for (let i = 0; i < 4; i++) {
      const x = Math.floor(rand() * 22);
      const y = Math.floor(rand() * 26);
      ctx.fillRect(x, y, 6 + Math.floor(rand() * 7), 1);
      ctx.fillStyle = '#b09b82';
      ctx.fillRect(x, y + 1, 5, 1);
      ctx.fillStyle = '#5c4b3a';
    }
  } else if (terrain === 'concrete') {
    ctx.fillStyle = '#8e9296';
    ctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    // Beveled concrete slab panel (classic Dune II!)
    ctx.fillStyle = '#b4b8bc';
    ctx.fillRect(1, 1, TILE_SIZE - 2, 2);
    ctx.fillRect(1, 1, 2, TILE_SIZE - 2);
    ctx.fillStyle = '#5f6368';
    ctx.fillRect(1, TILE_SIZE - 3, TILE_SIZE - 2, 2);
    ctx.fillRect(TILE_SIZE - 3, 1, 2, TILE_SIZE - 2);
    // Inner cross seam
    ctx.fillStyle = '#75797e';
    ctx.fillRect(15, 3, 2, TILE_SIZE - 6);
    ctx.fillRect(3, 15, TILE_SIZE - 6, 2);
    // Corner bolts
    ctx.fillStyle = '#4c5054';
    ctx.fillRect(4, 4, 2, 2);
    ctx.fillRect(TILE_SIZE - 6, 4, 2, 2);
    ctx.fillRect(4, TILE_SIZE - 6, 2, 2);
    ctx.fillRect(TILE_SIZE - 6, TILE_SIZE - 6, 2, 2);
  } else if (terrain === 'mountain') {
    ctx.fillStyle = '#68533f';
    ctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    // Craggy multi-faceted desert mesa peak
    ctx.fillStyle = '#4a3828';
    ctx.beginPath();
    ctx.moveTo(2, 30);
    ctx.lineTo(8, 10);
    ctx.lineTo(17, 4);
    ctx.lineTo(27, 13);
    ctx.lineTo(30, 30);
    ctx.closePath();
    ctx.fill();

    // Sunlit top-left cliff face
    ctx.fillStyle = '#998065';
    ctx.beginPath();
    ctx.moveTo(4, 27);
    ctx.lineTo(9, 11);
    ctx.lineTo(17, 5);
    ctx.lineTo(16, 24);
    ctx.closePath();
    ctx.fill();

    // Highlight ridge
    ctx.fillStyle = '#bca488';
    ctx.fillRect(12, 8, 5, 3);
    ctx.fillRect(9, 13, 4, 4);
    // Deep crevice shadow
    ctx.fillStyle = '#33261b';
    ctx.fillRect(17, 10, 3, 14);
    ctx.fillRect(20, 16, 4, 10);
  }

  return c;
}

export function drawBuildingSprite(
  ctx: CanvasRenderingContext2D,
  type: BuildingType,
  house: HouseId,
  x: number,
  y: number,
  wPx: number,
  hPx: number,
  animPhase: number,
  turretAngle: number,
  spiceRatio = 0.5,
  superweaponReady = false
): void {
  const hDef = HOUSES[house];

  ctx.save();
  ctx.translate(x, y);

  // Drop shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(4, 5, wPx - 2, hPx - 2);

  // Outer foundation steel frame
  ctx.fillStyle = '#4e5257';
  ctx.fillRect(1, 1, wPx - 2, hPx - 2);
  ctx.fillStyle = '#7c828a';
  ctx.fillRect(2, 2, wPx - 4, 3);
  ctx.fillRect(2, 2, 3, hPx - 4);
  ctx.fillStyle = '#33363b';
  ctx.fillRect(2, hPx - 5, wPx - 4, 3);
  ctx.fillRect(wPx - 5, 2, 3, hPx - 4);

  if (type === 'conyard') {
    ctx.fillStyle = '#6f747a';
    ctx.fillRect(5, 5, wPx - 10, hPx - 10);
    // House roof plate
    ctx.fillStyle = hDef.color;
    ctx.fillRect(8, 8, wPx * 0.45, hPx * 0.45);
    ctx.fillStyle = hDef.colorLight;
    ctx.fillRect(10, 10, wPx * 0.38, 4);
    // Hazard stripes bottom
    for (let i = 0; i < wPx - 16; i += 8) {
      ctx.fillStyle = i % 16 === 0 ? '#e8b62c' : '#262626';
      ctx.fillRect(8 + i, hPx - 14, 5, 6);
    }
    // Animated construction crane arm
    const sway = Math.sin(animPhase * 1.4) * 0.16;
    ctx.save();
    ctx.translate(wPx * 0.72, hPx * 0.35);
    ctx.rotate(sway - 0.4);
    ctx.fillStyle = '#e8b62c';
    ctx.fillRect(-3, -3, 24, 5);
    ctx.fillStyle = '#2d3035';
    ctx.fillRect(-5, -5, 10, 10);
    ctx.restore();
  } else if (type === 'windtrap') {
    ctx.fillStyle = '#686e75';
    ctx.fillRect(5, 5, wPx - 10, hPx - 10);
    // House collar
    ctx.fillStyle = hDef.color;
    ctx.fillRect(6, 6, wPx - 12, 8);
    // Twin glowing cyan air-intake shafts
    const glow = 0.65 + 0.35 * Math.sin(animPhase * 4);
    for (const ox of [9, wPx * 0.54]) {
      ctx.fillStyle = '#182430';
      ctx.fillRect(ox, 17, wPx * 0.32, hPx - 26);
      ctx.fillStyle = `rgba(74, 210, 255, ${glow})`;
      for (let ly = 20; ly < hPx - 12; ly += 6) {
        ctx.fillRect(ox + 2, ly, wPx * 0.32 - 4, 3);
      }
    }
  } else if (type === 'refinery') {
    ctx.fillStyle = '#676b70';
    ctx.fillRect(4, 4, wPx - 8, hPx - 8);
    // Left spice furnace + tanks
    ctx.fillStyle = hDef.color;
    ctx.fillRect(7, 7, wPx * 0.36, hPx - 14);
    ctx.fillStyle = '#383a3d';
    ctx.fillRect(10, 11, wPx * 0.28, hPx - 22);
    // Orange spice glow
    ctx.fillStyle = '#f07c24';
    ctx.fillRect(14, 15, wPx * 0.2, 8);
    ctx.fillStyle = '#ffbe5c';
    ctx.fillRect(16, 17, wPx * 0.14, 4);
    // Right Harvester docking bay
    ctx.fillStyle = '#2c2e30';
    ctx.fillRect(wPx * 0.48, 8, wPx * 0.44, hPx - 12);
    // Landing lights
    const blink = Math.floor(animPhase * 3) % 2 === 0;
    ctx.fillStyle = blink ? '#ffd84d' : '#80661a';
    for (let ly = 12; ly < hPx - 10; ly += 10) {
      ctx.fillRect(wPx * 0.5, ly, 4, 4);
      ctx.fillRect(wPx * 0.87, ly, 4, 4);
    }
  } else if (type === 'silo') {
    ctx.fillStyle = '#5c6066';
    ctx.fillRect(5, 5, wPx - 10, hPx - 10);
    // Twin spice domes with fill level
    for (const [cx, cy] of [
      [wPx * 0.32, hPx * 0.5],
      [wPx * 0.68, hPx * 0.5],
    ]) {
      ctx.fillStyle = '#2a2c2e';
      ctx.beginPath();
      ctx.arc(cx, cy, wPx * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = spiceRatio > 0.1 ? '#d9691e' : '#4a4e54';
      ctx.beginPath();
      ctx.arc(cx, cy, wPx * (0.08 + 0.1 * spiceRatio), 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = hDef.colorLight;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  } else if (type === 'barracks') {
    ctx.fillStyle = '#6c7075';
    ctx.fillRect(5, 5, wPx - 10, hPx - 10);
    ctx.fillStyle = hDef.color;
    ctx.fillRect(8, 8, wPx - 16, hPx * 0.48);
    ctx.fillStyle = hDef.colorDark;
    ctx.fillRect(12, 12, wPx - 24, hPx * 0.34);
    // Roof vents & barracks door
    ctx.fillStyle = '#252729';
    ctx.fillRect(wPx * 0.35, hPx - 16, wPx * 0.3, 10);
    ctx.fillStyle = '#e6c86e';
    ctx.fillRect(wPx * 0.45, 16, 6, 6);
  } else if (type === 'light_factory' || type === 'heavy_factory') {
    ctx.fillStyle = '#65696e';
    ctx.fillRect(4, 4, wPx - 8, hPx - 8);
    ctx.fillStyle = hDef.color;
    ctx.fillRect(7, 7, wPx - 14, 12);
    // Large dark assembly bay
    ctx.fillStyle = '#24272b';
    ctx.fillRect(10, 22, wPx - 20, hPx - 28);
    // Bay floor rails
    ctx.fillStyle = '#4e5359';
    ctx.fillRect(14, 24, 4, hPx - 32);
    ctx.fillRect(wPx - 18, 24, 4, hPx - 32);
    // Roof machinery
    ctx.fillStyle = '#a0a6ad';
    ctx.fillRect(10, 9, 10, 8);
    if (type === 'heavy_factory') {
      ctx.fillStyle = '#e8b62c';
      ctx.fillRect(wPx - 26, 9, 16, 6);
    }
  } else if (type === 'outpost') {
    ctx.fillStyle = '#636870';
    ctx.fillRect(5, 5, wPx - 10, hPx - 10);
    ctx.fillStyle = hDef.color;
    ctx.fillRect(7, 7, 14, hPx - 14);
    // Rotating radar dish
    ctx.save();
    ctx.translate(wPx * 0.56, hPx * 0.52);
    ctx.rotate(animPhase * 1.6);
    ctx.fillStyle = '#d4dde6';
    ctx.beginPath();
    ctx.arc(0, 0, wPx * 0.24, -Math.PI * 0.65, Math.PI * 0.65);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#44d9ff';
    ctx.fillRect(2, -2, 8, 4);
    ctx.restore();
  } else if (type === 'turret' || type === 'rocket_turret') {
    // Octagonal reinforced bunker
    ctx.fillStyle = '#5c6168';
    ctx.fillRect(3, 3, wPx - 6, hPx - 6);
    ctx.fillStyle = hDef.color;
    ctx.fillRect(6, 6, wPx - 12, hPx - 12);
    // Rotating turret head
    ctx.save();
    ctx.translate(wPx * 0.5, hPx * 0.5);
    ctx.rotate(turretAngle);
    ctx.fillStyle = '#32363b';
    ctx.beginPath();
    ctx.arc(0, 0, wPx * 0.28, 0, Math.PI * 2);
    ctx.fill();
    if (type === 'turret') {
      ctx.fillStyle = '#c8cfd6';
      ctx.fillRect(0, -2.5, wPx * 0.48, 5);
    } else {
      ctx.fillStyle = '#e65c2e';
      ctx.fillRect(-4, -7, wPx * 0.45, 5);
      ctx.fillRect(-4, 2, wPx * 0.45, 5);
      ctx.fillStyle = '#ffe082';
      ctx.fillRect(wPx * 0.35, -6, 3, 3);
      ctx.fillRect(wPx * 0.35, 3, 3, 3);
    }
    ctx.restore();
  } else if (type === 'repair_pad') {
    ctx.fillStyle = '#494e54';
    ctx.fillRect(4, 4, wPx - 8, hPx - 8);
    // Repair grid
    ctx.strokeStyle = '#59c7d9';
    ctx.lineWidth = 2;
    ctx.strokeRect(10, 10, wPx - 20, hPx - 20);
    // Wrench/cross emblem
    ctx.fillStyle = '#e8b62c';
    ctx.fillRect(wPx * 0.5 - 10, hPx * 0.5 - 3, 20, 6);
    ctx.fillRect(wPx * 0.5 - 3, hPx * 0.5 - 10, 6, 20);
    // Corner house pillars
    ctx.fillStyle = hDef.color;
    ctx.fillRect(6, 6, 10, 10);
    ctx.fillRect(wPx - 16, 6, 10, 10);
    ctx.fillRect(6, hPx - 16, 10, 10);
    ctx.fillRect(wPx - 16, hPx - 16, 10, 10);
  } else if (type === 'palace') {
    ctx.fillStyle = '#605a52';
    ctx.fillRect(4, 4, wPx - 8, hPx - 8);
    ctx.fillStyle = hDef.colorDark;
    ctx.fillRect(8, 8, wPx - 16, hPx - 16);
    // Four corner towers
    ctx.fillStyle = hDef.color;
    for (const [tx, ty] of [
      [8, 8],
      [wPx - 24, 8],
      [8, hPx - 24],
      [wPx - 24, hPx - 24],
    ]) {
      ctx.fillRect(tx, ty, 16, 16);
      ctx.fillStyle = hDef.colorLight;
      ctx.fillRect(tx + 3, ty + 3, 10, 10);
      ctx.fillStyle = hDef.color;
    }
    // Central imperial dome
    ctx.fillStyle = '#d4a64a';
    ctx.beginPath();
    ctx.arc(wPx * 0.5, hPx * 0.5, wPx * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = superweaponReady
      ? `rgba(255, 255, 160, ${0.65 + 0.35 * Math.sin(animPhase * 6)})`
      : hDef.colorLight;
    ctx.beginPath();
    ctx.arc(wPx * 0.5, hPx * 0.5, wPx * 0.13, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function drawUnitSprite(
  ctx: CanvasRenderingContext2D,
  type: UnitType,
  house: HouseId,
  x: number,
  y: number,
  angle: number,
  turretAngle: number,
  spiceRatio = 0,
  stealth = false
): void {
  const hDef = HOUSES[house];
  ctx.save();
  ctx.translate(x, y);
  if (stealth) ctx.globalAlpha = 0.55;

  // Infantry units
  if (type === 'infantry' || type === 'trooper' || type === 'fremen' || type === 'saboteur') {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.arc(1.5, 2, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(angle);
    // Shoulders
    ctx.fillStyle = type === 'fremen' ? '#c9a66b' : hDef.color;
    ctx.fillRect(-4, -5.5, 7, 11);
    // Helmet / Head
    ctx.fillStyle = type === 'saboteur' ? '#1c2420' : '#e6d3b3';
    ctx.beginPath();
    ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();
    // Weapon
    ctx.fillStyle = type === 'trooper' || type === 'fremen' ? '#4a5568' : '#222';
    ctx.fillRect(1, 2, type === 'trooper' || type === 'fremen' ? 8 : 6, 2.2);
    if (type === 'trooper' || type === 'fremen') {
      ctx.fillStyle = '#ff6a33';
      ctx.fillRect(7, 2, 2.5, 2.2);
    }
    ctx.restore();
    return;
  }

  // Vehicles
  ctx.save();
  ctx.rotate(angle);

  // Drop shadow
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  if (type === 'trike' || type === 'raider') {
    ctx.fillRect(-7, -5, 16, 13);
    // Wheels
    ctx.fillStyle = '#202226';
    ctx.fillRect(-8, -7, 6, 3);
    ctx.fillRect(-8, 4, 6, 3);
    ctx.fillRect(4, -2, 5, 4);
    // Body
    ctx.fillStyle = hDef.color;
    ctx.fillRect(-7, -4.5, 13, 9);
    ctx.fillStyle = hDef.colorLight;
    ctx.fillRect(-4, -3, 7, 6);
    ctx.fillStyle = '#cfd6de';
    ctx.fillRect(3, -1, 7, 2);
  } else if (type === 'quad') {
    ctx.fillRect(-8, -7, 18, 16);
    ctx.fillStyle = '#1e2024';
    ctx.fillRect(-9, -8, 6, 3);
    ctx.fillRect(-9, 5, 6, 3);
    ctx.fillRect(3, -8, 6, 3);
    ctx.fillRect(3, 5, 6, 3);
    ctx.fillStyle = hDef.color;
    ctx.fillRect(-8, -6, 16, 12);
    ctx.fillStyle = hDef.colorDark;
    ctx.fillRect(-4, -4, 8, 8);
    ctx.fillStyle = '#d4dbe3';
    ctx.fillRect(3, -4, 7, 2);
    ctx.fillRect(3, 2, 7, 2);
  } else if (type === 'harvester') {
    ctx.fillRect(-13, -9, 28, 20);
    // Heavy treads
    ctx.fillStyle = '#242629';
    ctx.fillRect(-14, -10, 26, 4);
    ctx.fillRect(-14, 6, 26, 4);
    // Main armored hull
    ctx.fillStyle = '#9ea4ab';
    ctx.fillRect(-13, -7, 24, 14);
    ctx.fillStyle = hDef.color;
    ctx.fillRect(-12, -6, 9, 12);
    // Front spice scoop
    ctx.fillStyle = '#d9a441';
    ctx.fillRect(10, -8, 5, 16);
    // Spice storage hopper (fills visibly with orange spice!)
    ctx.fillStyle = '#2d2620';
    ctx.fillRect(-2, -5, 10, 10);
    if (spiceRatio > 0.02) {
      ctx.fillStyle = '#f07c24';
      ctx.fillRect(-1, -4, Math.max(2, 8 * spiceRatio), 8);
    }
  } else if (type === 'mcv') {
    ctx.fillRect(-13, -9, 28, 20);
    ctx.fillStyle = '#232528';
    ctx.fillRect(-14, -10, 28, 3.5);
    ctx.fillRect(-14, 6.5, 28, 3.5);
    ctx.fillStyle = '#8b929a';
    ctx.fillRect(-13, -7.5, 26, 15);
    ctx.fillStyle = hDef.color;
    ctx.fillRect(-11, -5.5, 18, 11);
    ctx.fillStyle = '#e8b62c';
    ctx.fillRect(7, -6, 5, 12);
  } else {
    // Tracked tanks (Combat, Siege, Launcher, Sonic, Devastator, Deviator)
    const big = type === 'siege_tank' || type === 'devastator';
    const len = big ? 26 : 22;
    const wid = big ? 20 : 16;
    ctx.fillRect(-len / 2 + 1, -wid / 2 + 2, len, wid);

    // Treads
    ctx.fillStyle = '#1f2226';
    ctx.fillRect(-len / 2, -wid / 2, len, 4);
    ctx.fillRect(-len / 2, wid / 2 - 4, len, 4);

    // Chassis
    ctx.fillStyle = hDef.colorDark;
    ctx.fillRect(-len / 2 + 1, -wid / 2 + 3, len - 2, wid - 6);
    ctx.fillStyle = hDef.color;
    ctx.fillRect(-len / 2 + 3, -wid / 2 + 4, len - 6, wid - 8);
    if (type === 'devastator') {
      ctx.fillStyle = '#ff4444';
      ctx.fillRect(-len / 2 + 2, -3, 5, 6);
    }
  }
  ctx.restore();

  // Independent Turret layer for turreted tanks
  if (
    type === 'combat_tank' ||
    type === 'siege_tank' ||
    type === 'launcher' ||
    type === 'sonic_tank' ||
    type === 'devastator' ||
    type === 'deviator'
  ) {
    ctx.save();
    ctx.rotate(turretAngle);

    if (type === 'combat_tank') {
      ctx.fillStyle = hDef.colorLight;
      ctx.fillRect(-5, -5, 10, 10);
      ctx.fillStyle = '#d4dbe3';
      ctx.fillRect(3, -1.5, 12, 3);
    } else if (type === 'siege_tank') {
      ctx.fillStyle = hDef.colorLight;
      ctx.fillRect(-6, -6, 12, 12);
      ctx.fillStyle = '#dbe2ea';
      ctx.fillRect(4, -3.5, 14, 2.5);
      ctx.fillRect(4, 1, 14, 2.5);
    } else if (type === 'launcher') {
      ctx.fillStyle = '#474c52';
      ctx.fillRect(-7, -6, 14, 12);
      ctx.fillStyle = '#e0642b';
      ctx.fillRect(-4, -5, 12, 3.5);
      ctx.fillRect(-4, 1.5, 12, 3.5);
    } else if (type === 'sonic_tank') {
      ctx.fillStyle = '#4c6680';
      ctx.fillRect(-5, -5, 10, 10);
      // Glowing cyan sonic acoustic dish
      ctx.fillStyle = '#5ef2ff';
      ctx.beginPath();
      ctx.arc(5, 0, 5.5, -Math.PI * 0.55, Math.PI * 0.55);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(3, -2, 3, 4);
    } else if (type === 'devastator') {
      ctx.fillStyle = '#572222';
      ctx.fillRect(-7, -7.5, 14, 15);
      ctx.fillStyle = '#ff6b6b';
      ctx.fillRect(-4, -4.5, 8, 9);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(5, -5.5, 14, 3);
      ctx.fillRect(5, 2.5, 14, 3);
    } else if (type === 'deviator') {
      ctx.fillStyle = '#2f5e3e';
      ctx.fillRect(-6, -6, 12, 12);
      ctx.fillStyle = '#62ff7c';
      ctx.fillRect(-2, -4.5, 11, 3);
      ctx.fillRect(-2, 1.5, 11, 3);
    }

    ctx.restore();
  }

  ctx.restore();
}

export function createSpriteBank(): SpriteBank {
  const terrains: TerrainType[] = [
    'sand',
    'dunes',
    'spice_thin',
    'spice_thick',
    'rock',
    'concrete',
    'mountain',
  ];
  const tiles = {} as Record<TerrainType, HTMLCanvasElement[]>;
  for (const t of terrains) {
    tiles[t] = [0, 1, 2, 3].map((v) => bakeTerrainTile(t, v));
  }

  const iconCache = new Map<string, string>();

  return {
    tiles,
    getUnitIcon(type: UnitType, house: HouseId): string {
      const key = `u_${type}_${house}`;
      const hit = iconCache.get(key);
      if (hit) return hit;
      const [c, ctx] = makeCanvas(44, 44);
      ctx.fillStyle = '#252019';
      ctx.fillRect(0, 0, 44, 44);
      ctx.fillStyle = '#332b22';
      ctx.fillRect(2, 2, 40, 40);
      ctx.save();
      ctx.translate(22, 22);
      ctx.scale(1.15, 1.15);
      drawUnitSprite(ctx, type, house, 0, 0, -Math.PI * 0.25, -Math.PI * 0.25, 0.5, false);
      ctx.restore();
      const url = c.toDataURL();
      iconCache.set(key, url);
      return url;
    },
    getBuildingIcon(type: BuildingType, house: HouseId): string {
      const key = `b_${type}_${house}`;
      const hit = iconCache.get(key);
      if (hit) return hit;
      const [c, ctx] = makeCanvas(44, 44);
      ctx.fillStyle = '#252019';
      ctx.fillRect(0, 0, 44, 44);
      if (type === 'slab' || type === 'slab4') {
        const tile = tiles.concrete[0];
        if (type === 'slab') {
          ctx.drawImage(tile, 8, 8, 28, 28);
        } else {
          ctx.drawImage(tile, 6, 6, 16, 16);
          ctx.drawImage(tile, 22, 6, 16, 16);
          ctx.drawImage(tile, 6, 22, 16, 16);
          ctx.drawImage(tile, 22, 22, 16, 16);
        }
      } else {
        drawBuildingSprite(ctx, type, house, 4, 4, 36, 36, 0.5, -Math.PI * 0.25, 0.6, false);
      }
      const url = c.toDataURL();
      iconCache.set(key, url);
      return url;
    },
  };
}
