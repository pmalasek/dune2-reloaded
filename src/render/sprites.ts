import { HOUSES } from '../data/definitions';
import { BuildingType, HouseId, UnitType } from '../types';

export interface SpriteBank {
  getUnitIcon(type: UnitType, house: HouseId): string;
  getBuildingIcon(type: BuildingType, house: HouseId): string;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

// Helper: draw an extruded 2.5D armored block (top sunlit face + shaded south front wall + ambient edge)
function drawExtrudedBlock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  wallH: number,
  topLight: string,
  topDark: string,
  frontColor: string,
  radius = 3
): void {
  const roofH = Math.max(4, h - wallH);

  // South front 3D wall
  ctx.fillStyle = frontColor;
  ctx.beginPath();
  ctx.roundRect(x, y + roofH - 2, w, wallH + 2, [0, 0, radius, radius]);
  ctx.fill();

  // Subtle vertical ribs on south wall for architectural depth
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  for (let rx = x + 6; rx < x + w - 5; rx += 9) {
    ctx.fillRect(rx, y + roofH + 1, 2, Math.max(2, wallH - 3));
  }

  // Sunlit metallic roof plane
  const grad = ctx.createLinearGradient(x, y, x + w, y + roofH);
  grad.addColorStop(0, topLight);
  grad.addColorStop(1, topDark);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(x, y, w, roofH, [radius, radius, 2, 2]);
  ctx.fill();

  // NW specular sunlit bevel
  ctx.strokeStyle = 'rgba(255, 245, 224, 0.34)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x + 2, y + roofH - 2);
  ctx.lineTo(x + 2, y + 2);
  ctx.lineTo(x + w - 2, y + 2);
  ctx.stroke();

  // SE roof lip edge shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(x + 1, y + roofH - 1.5, w - 2, 2);
}

// Helper: soft emissive glow spot
function drawGlow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  innerColor: string,
  outerColor: string
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(cx, cy, 0.5, cx, cy, r);
  g.addColorStop(0, innerColor);
  g.addColorStop(1, outerColor);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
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
  superweaponReady = false,
  recoil = 0,
  hpRatio = 1
): void {
  const hDef = HOUSES[house];

  ctx.save();
  ctx.translate(x, y);

  // Soft 2.5D directional cast shadow (sun NW -> long soft shadow SE)
  const shGrad = ctx.createLinearGradient(0, 0, wPx + 14, hPx + 14);
  shGrad.addColorStop(0, 'rgba(12, 7, 3, 0.56)');
  shGrad.addColorStop(1, 'rgba(12, 7, 3, 0.18)');
  ctx.fillStyle = shGrad;
  ctx.beginPath();
  ctx.roundRect(8, 10, wPx, hPx - 1, 6);
  ctx.fill();

  // Reinforced metallic plinth pad
  const padGrad = ctx.createLinearGradient(0, 0, wPx, hPx);
  padGrad.addColorStop(0, '#6a7078');
  padGrad.addColorStop(0.5, '#474c54');
  padGrad.addColorStop(1, '#292d33');
  ctx.fillStyle = padGrad;
  ctx.beginPath();
  ctx.roundRect(1, 2, wPx - 2, hPx - 3, 5);
  ctx.fill();

  // Corner steel anchor clamps
  ctx.fillStyle = '#8b929c';
  for (const [cx, cy] of [
    [3, 4],
    [wPx - 8, 4],
    [3, hPx - 8],
    [wPx - 8, hPx - 8],
  ]) {
    ctx.fillRect(cx, cy, 5, 4);
  }

  if (type === 'conyard') {
    // Main armored base chassis
    drawExtrudedBlock(ctx, 5, 5, wPx - 10, hPx - 10, 12, '#757c85', '#4c5259', '#2b2f36', 4);

    // Upper left Command Center (2nd tier 2.5D block in house colors)
    drawExtrudedBlock(
      ctx,
      9,
      6,
      wPx * 0.48,
      hPx * 0.5,
      10,
      hDef.colorLight,
      hDef.color,
      hDef.colorDark,
      3
    );

    // Panoramic illuminated control windows on front wall of command tier
    ctx.fillStyle = '#74f5ff';
    ctx.fillRect(14, 6 + hPx * 0.5 - 7, wPx * 0.34, 3.5);
    drawGlow(ctx, 14 + wPx * 0.17, 6 + hPx * 0.5 - 5, 16, 'rgba(100,245,255,0.45)', 'rgba(100,245,255,0)');

    // Solar / radiator fins on roof
    ctx.fillStyle = '#252a30';
    ctx.fillRect(14, 12, wPx * 0.32, 10);
    ctx.fillStyle = '#486078';
    for (let sx = 16; sx < 14 + wPx * 0.3; sx += 5) {
      ctx.fillRect(sx, 13, 3, 8);
    }

    // Bottom heavy assembly apron with crisp yellow-black chevrons
    const apronY = hPx - 22;
    ctx.fillStyle = '#1f2226';
    ctx.fillRect(10, apronY, wPx - 20, 9);
    for (let i = 0; i < wPx - 22; i += 10) {
      ctx.fillStyle = (i / 10) % 2 === 0 ? '#f0be3c' : '#23262b';
      ctx.fillRect(11 + i, apronY + 1, 6, 7);
    }

    // Articulated Heavy Industrial Gantry Crane with truss boom & sparks
    const sway = Math.sin(animPhase * 1.15) * 0.26;
    ctx.save();
    ctx.translate(wPx * 0.72, hPx * 0.34);
    // Crane pedestal shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.arc(3, 5, 13, 0, Math.PI * 2);
    ctx.fill();
    // Turntable base
    const pGrad = ctx.createRadialGradient(-3, -3, 2, 0, 0, 12);
    pGrad.addColorStop(0, '#a0a8b3');
    pGrad.addColorStop(1, '#32373e');
    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(sway - 0.52);
    // Cast boom shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-4, 2, wPx * 0.44, 7);
    // Yellow steel lattice jib
    ctx.fillStyle = '#f2be35';
    ctx.fillRect(-6, -4.5, wPx * 0.44, 9);
    ctx.fillStyle = '#25282e';
    for (let k = 4; k < wPx * 0.38; k += 7) {
      ctx.fillRect(k, -2.5, 4, 5);
    }
    // Counterweight block
    ctx.fillStyle = hDef.color;
    ctx.fillRect(-13, -6, 9, 12);
    // Pulsing warning beacon + occasional welding spark
    const tipX = wPx * 0.38;
    ctx.fillStyle = Math.sin(animPhase * 6) > 0 ? '#ff5040' : '#631812';
    ctx.beginPath();
    ctx.arc(tipX, 0, 3, 0, Math.PI * 2);
    ctx.fill();
    if (Math.sin(animPhase * 11) > 0.75) {
      drawGlow(ctx, tipX, 0, 11, 'rgba(255,245,170,0.8)', 'rgba(255,150,40,0)');
    }
    ctx.restore();
  } else if (type === 'windtrap') {
    drawExtrudedBlock(ctx, 5, 5, wPx - 10, hPx - 10, 13, '#727982', '#4c525c', '#2a2e35', 4);
    // Raised armored cowl hood along north rim
    drawExtrudedBlock(
      ctx,
      9,
      6,
      wPx - 18,
      20,
      7,
      hDef.colorLight,
      hDef.color,
      hDef.colorDark,
      3
    );

    // Twin deep circular turbine wells with spinning 3D blades + cyan plasma condenser glow
    const glow = 0.7 + 0.3 * Math.sin(animPhase * 4.2);
    for (const [cx, cy] of [
      [wPx * 0.3, hPx * 0.54],
      [wPx * 0.7, hPx * 0.54],
    ]) {
      const r = wPx * 0.17;
      // Outer turbine cowling
      ctx.fillStyle = '#252b33';
      ctx.beginPath();
      ctx.arc(cx, cy, r + 3.5, 0, Math.PI * 2);
      ctx.fill();

      // Deep cyan illuminated shaft
      const shaftGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
      shaftGrad.addColorStop(0, `rgba(140, 248, 255, ${glow})`);
      shaftGrad.addColorStop(0.55, `rgba(38, 172, 232, ${glow * 0.85})`);
      shaftGrad.addColorStop(1, '#0c1c28');
      ctx.fillStyle = shaftGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      // Spinning turbine fan blades!
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(animPhase * 5.2);
      ctx.fillStyle = '#1d2730';
      for (let b = 0; b < 4; b++) {
        ctx.rotate(Math.PI * 0.5);
        ctx.fillRect(-2, 0, 4, r - 1);
      }
      ctx.fillStyle = '#c8f6ff';
      ctx.beginPath();
      ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Specular metallic ring
      ctx.strokeStyle = 'rgba(205, 228, 245, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 1, 0, Math.PI * 2);
      ctx.stroke();

      drawGlow(ctx, cx, cy, r * 1.45, `rgba(80, 225, 255, ${0.22 * glow})`, 'rgba(40, 180, 255, 0)');
    }
  } else if (type === 'refinery') {
    drawExtrudedBlock(ctx, 4, 5, wPx - 8, hPx - 10, 12, '#6f757e', '#494e56', '#282c32', 4);

    // Left tiered Spice Smelting Plant
    drawExtrudedBlock(
      ctx,
      8,
      7,
      wPx * 0.4,
      hPx - 18,
      11,
      hDef.colorLight,
      hDef.color,
      hDef.colorDark,
      3
    );

    // Twin cylindrical processor vats + glowing spice furnace window
    for (const vy of [18, 42]) {
      const vx = 20;
      ctx.fillStyle = '#1f2328';
      ctx.beginPath();
      ctx.arc(vx, vy, 9, 0, Math.PI * 2);
      ctx.fill();
      const vg = ctx.createRadialGradient(vx - 2, vy - 2, 1, vx, vy, 8);
      vg.addColorStop(0, '#ffc46b');
      vg.addColorStop(0.6, '#d65d18');
      vg.addColorStop(1, '#4f1d06');
      ctx.fillStyle = vg;
      ctx.beginPath();
      ctx.arc(vx, vy, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Conveyor pipe bridging smelter to docking ramp
    ctx.fillStyle = '#8b949e';
    ctx.fillRect(wPx * 0.36, hPx * 0.36, wPx * 0.16, 10);
    ctx.fillStyle = '#ff9838';
    ctx.fillRect(wPx * 0.38, hPx * 0.36 + 3, wPx * 0.12, 4);
    drawGlow(ctx, wPx * 0.28, hPx * 0.45, 22, 'rgba(255, 140, 40, 0.32)', 'rgba(255, 110, 20, 0)');

    // Right Recessed Harvester Docking Bay
    const bayX = wPx * 0.5;
    const bayW = wPx * 0.43;
    const bayH = hPx - 20;
    ctx.fillStyle = '#191c20';
    ctx.fillRect(bayX, 10, bayW, bayH);
    ctx.strokeStyle = '#5e656e';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bayX, 10, bayW, bayH);

    // Guiding floor chevrons
    ctx.strokeStyle = 'rgba(242, 190, 56, 0.6)';
    ctx.lineWidth = 2.2;
    for (let cy = 22; cy < bayH; cy += 15) {
      ctx.beginPath();
      ctx.moveTo(bayX + 9, cy + 7);
      ctx.lineTo(bayX + bayW * 0.5, cy);
      ctx.lineTo(bayX + bayW - 9, cy + 7);
      ctx.stroke();
    }

    // Animated runway chase lights
    for (let i = 0; i < 4; i++) {
      const lit = Math.floor(animPhase * 4.5) % 4 === i;
      const ly = 16 + i * ((bayH - 16) / 3);
      ctx.fillStyle = lit ? '#fff082' : '#574615';
      ctx.fillRect(bayX + 2, ly, 4, 4);
      ctx.fillRect(bayX + bayW - 6, ly, 4, 4);
      if (lit) {
        drawGlow(ctx, bayX + 4, ly + 2, 8, 'rgba(255,235,120,0.55)', 'rgba(255,200,40,0)');
        drawGlow(ctx, bayX + bayW - 4, ly + 2, 8, 'rgba(255,235,120,0.55)', 'rgba(255,200,40,0)');
      }
    }
  } else if (type === 'silo') {
    drawExtrudedBlock(ctx, 5, 5, wPx - 10, hPx - 10, 11, '#686e78', '#444952', '#262a30', 4);
    ctx.fillStyle = hDef.color;
    ctx.fillRect(8, 7, wPx - 16, 7);

    // Twin 3D pressurized glass domes with realistic specular arc & spice volume
    for (const [cx, cy] of [
      [wPx * 0.31, hPx * 0.5],
      [wPx * 0.69, hPx * 0.5],
    ]) {
      const r = wPx * 0.21;
      // Outer metallic collar
      ctx.fillStyle = '#24282e';
      ctx.beginPath();
      ctx.arc(cx, cy + 2, r + 3, 0, Math.PI * 2);
      ctx.fill();

      // Interior spice level
      const dg = ctx.createRadialGradient(cx - 5, cy - 5, 2, cx, cy, r);
      if (spiceRatio > 0.04) {
        dg.addColorStop(0, '#ffd485');
        dg.addColorStop(0.45, '#e87020');
        dg.addColorStop(1, '#591e06');
      } else {
        dg.addColorStop(0, '#5a626d');
        dg.addColorStop(1, '#1e2228');
      }
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.arc(cx, cy, r * (0.4 + 0.58 * spiceRatio), 0, Math.PI * 2);
      ctx.fill();

      // Curved glass dome specular sheen
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r - 2, -Math.PI * 0.85, -Math.PI * 0.25);
      ctx.stroke();

      ctx.strokeStyle = hDef.colorLight;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 1, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (type === 'barracks') {
    drawExtrudedBlock(ctx, 5, 5, wPx - 10, hPx - 10, 13, '#6d737d', '#484d55', '#272b32', 4);
    // Fortified sloped troop bunker roof
    drawExtrudedBlock(
      ctx,
      10,
      7,
      wPx - 20,
      hPx * 0.56,
      10,
      hDef.colorLight,
      hDef.color,
      hDef.colorDark,
      4
    );
    // Armored troop sally port exit at south face
    ctx.fillStyle = '#181b1f';
    ctx.fillRect(wPx * 0.3, hPx - 23, wPx * 0.4, 13);
    ctx.fillStyle = '#f0be3c';
    ctx.fillRect(wPx * 0.3, hPx - 25, wPx * 0.4, 2.5);
    // Roof comm dish & blinking beacon
    ctx.fillStyle = '#cfd8e3';
    ctx.beginPath();
    ctx.arc(wPx * 0.72, 22, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = Math.sin(animPhase * 4.5) > 0 ? '#6eff8a' : '#184220';
    ctx.beginPath();
    ctx.arc(wPx * 0.25, 18, 3.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === 'light_factory' || type === 'heavy_factory') {
    drawExtrudedBlock(ctx, 4, 5, wPx - 8, hPx - 10, 12, '#6d737d', '#484d56', '#262a30', 4);

    // Upper industrial superstructure roof
    drawExtrudedBlock(
      ctx,
      8,
      6,
      wPx - 16,
      26,
      8,
      hDef.colorLight,
      hDef.color,
      hDef.colorDark,
      3
    );

    // Exhaust stacks on roof
    for (const sx of [16, 28, wPx - 26]) {
      ctx.fillStyle = '#25292f';
      ctx.beginPath();
      ctx.arc(sx, 14, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#9aa3ad';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Recessed warm-lit vehicle assembly floor bay
    const bayX = 11;
    const bayY = 34;
    const bayW = wPx - 22;
    const bayH = hPx - 46;
    ctx.fillStyle = '#16191d';
    ctx.fillRect(bayX, bayY, bayW, bayH);

    // Illuminated industrial steel gantry tracks
    ctx.fillStyle = '#5c646e';
    ctx.fillRect(bayX + 5, bayY + 2, 5, bayH - 4);
    ctx.fillRect(bayX + bayW - 10, bayY + 2, 5, bayH - 4);

    // Animated overhead robotic welding crane moving across bay
    const craneY = bayY + 6 + ((Math.sin(animPhase * 1.9) + 1) * 0.5) * Math.max(4, bayH - 14);
    ctx.fillStyle = '#e8b638';
    ctx.fillRect(bayX + 3, craneY, bayW - 6, 4.5);
    ctx.fillStyle = '#292d33';
    const trolleyX = bayX + bayW * (0.3 + 0.4 * ((Math.cos(animPhase * 2.4) + 1) * 0.5));
    ctx.fillRect(trolleyX - 5, craneY - 2, 10, 8.5);
    if (Math.sin(animPhase * 13) > 0.65) {
      drawGlow(ctx, trolleyX, craneY + 2, 12, 'rgba(130,240,255,0.85)', 'rgba(50,180,255,0)');
    }

    if (type === 'heavy_factory') {
      // Heavy yellow caution stripes + cyan diagnostics screen
      ctx.fillStyle = '#6cf0ff';
      ctx.fillRect(wPx * 0.44, 12, 24, 5);
      drawGlow(ctx, wPx * 0.44 + 12, 14, 14, 'rgba(100,240,255,0.35)', 'rgba(100,240,255,0)');
    }
  } else if (type === 'outpost') {
    drawExtrudedBlock(ctx, 5, 5, wPx - 10, hPx - 10, 12, '#6a717c', '#464b54', '#262a30', 4);
    // Left telemetry server wing
    drawExtrudedBlock(
      ctx,
      9,
      8,
      24,
      hPx - 20,
      9,
      hDef.colorLight,
      hDef.color,
      hDef.colorDark,
      3
    );
    ctx.fillStyle = '#6cf0ff';
    ctx.fillRect(13, 15, 14, 4);
    ctx.fillRect(13, 23, 14, 4);
    ctx.fillRect(13, 31, 10, 4);

    // 3D Rotating Parabolic Radar Dish on steel truss pedestal
    ctx.save();
    ctx.translate(wPx * 0.62, hPx * 0.47);
    const pulse = (animPhase * 0.75) % 1;
    ctx.strokeStyle = `rgba(92, 240, 255, ${(1 - pulse) * 0.52})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 10 + pulse * 30, 0, Math.PI * 2);
    ctx.stroke();

    // Dish shadow
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.arc(4, 6, wPx * 0.22, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(animPhase * 1.7);
    const dishGrad = ctx.createLinearGradient(-14, -18, 16, 18);
    dishGrad.addColorStop(0, '#f4f9ff');
    dishGrad.addColorStop(0.55, '#a2b2c4');
    dishGrad.addColorStop(1, '#4c5968');
    ctx.fillStyle = dishGrad;
    ctx.beginPath();
    ctx.arc(0, 0, wPx * 0.25, -Math.PI * 0.68, Math.PI * 0.68);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // Receiver feed horn with glowing tip
    ctx.fillStyle = '#2d343d';
    ctx.fillRect(0, -2, 13, 4);
    ctx.fillStyle = '#6cf4ff';
    ctx.beginPath();
    ctx.arc(14, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();
    drawGlow(ctx, 14, 0, 10, 'rgba(100,245,255,0.75)', 'rgba(60,200,255,0)');
    ctx.restore();
  } else if (type === 'turret' || type === 'rocket_turret') {
    // Octagonal reinforced bunker plinth
    drawExtrudedBlock(ctx, 4, 4, wPx - 8, hPx - 8, 9, '#737a84', '#4b5059', '#272b31', 7);
    drawExtrudedBlock(
      ctx,
      9,
      8,
      wPx - 18,
      hPx - 18,
      6,
      hDef.colorLight,
      hDef.color,
      hDef.colorDark,
      5
    );

    // 2.5D Rotating armored weapon turret with cast shadow & recoil kickback
    ctx.save();
    ctx.translate(wPx * 0.5, hPx * 0.45);
    // Turret shadow on bunker roof
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.arc(2.5, 3.5, wPx * 0.27, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(turretAngle);
    const kick = recoil * 5.5;

    const tGrad = ctx.createLinearGradient(-10, -10, 10, 10);
    tGrad.addColorStop(0, '#626a75');
    tGrad.addColorStop(1, '#262b31');
    ctx.fillStyle = tGrad;
    ctx.beginPath();
    ctx.arc(0, 0, wPx * 0.26, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.32)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    if (type === 'turret') {
      // Heavy rifled barrel + muzzle brake
      ctx.fillStyle = '#dce4ed';
      ctx.fillRect(-kick, -3.5, wPx * 0.48, 7);
      ctx.fillStyle = '#7e8894';
      ctx.fillRect(-kick, 0.5, wPx * 0.48, 3);
      ctx.fillStyle = '#3b424a';
      ctx.fillRect(wPx * 0.36 - kick, -4.8, 5.5, 9.6);
    } else {
      // Twin armored SAM/SSM rocket pods with glowing red warheads
      ctx.fillStyle = '#b8421e';
      ctx.beginPath();
      ctx.roundRect(-6 - kick * 0.5, -10, wPx * 0.48, 7.5, 2);
      ctx.roundRect(-6 - kick * 0.5, 2.5, wPx * 0.48, 7.5, 2);
      ctx.fill();
      ctx.fillStyle = '#ffdf78';
      ctx.fillRect(wPx * 0.34 - kick * 0.5, -8, 4.5, 3.5);
      ctx.fillRect(wPx * 0.34 - kick * 0.5, 4.5, 4.5, 3.5);
    }
    ctx.restore();
  } else if (type === 'repair_pad') {
    drawExtrudedBlock(ctx, 4, 5, wPx - 8, hPx - 10, 10, '#636a73', '#40454d', '#24282e', 4);
    ctx.fillStyle = '#1e2328';
    ctx.fillRect(14, 12, wPx - 28, hPx - 28);
    ctx.strokeStyle = '#52e0f5';
    ctx.lineWidth = 2;
    ctx.strokeRect(14, 12, wPx - 28, hPx - 28);

    const pulse = 0.65 + 0.35 * Math.sin(animPhase * 4.5);
    ctx.fillStyle = `rgba(245, 198, 62, ${pulse})`;
    ctx.fillRect(wPx * 0.5 - 15, hPx * 0.46 - 4, 30, 8);
    ctx.fillRect(wPx * 0.5 - 4, hPx * 0.46 - 15, 8, 30);
    drawGlow(ctx, wPx * 0.5, hPx * 0.46, 26, `rgba(82,224,245,${0.25 * pulse})`, 'rgba(82,224,245,0)');

    // Four robotic corner service pylons
    for (const [cx, cy] of [
      [7, 7],
      [wPx - 20, 7],
      [7, hPx - 24],
      [wPx - 20, hPx - 24],
    ]) {
      drawExtrudedBlock(ctx, cx, cy, 13, 14, 5, hDef.colorLight, hDef.color, hDef.colorDark, 2);
    }
  } else if (type === 'palace') {
    // Stepped Monumental Ziggurat Fortress!
    drawExtrudedBlock(ctx, 4, 5, wPx - 8, hPx - 10, 14, '#7a6f5f', '#52493d', '#2e2821', 5);
    drawExtrudedBlock(
      ctx,
      12,
      11,
      wPx - 24,
      hPx - 24,
      12,
      hDef.color,
      hDef.colorDark,
      '#1a1510',
      4
    );

    // Four grand corner obelisk guard towers
    for (const [tx, ty] of [
      [10, 8],
      [wPx - 36, 8],
      [10, hPx - 38],
      [wPx - 36, hPx - 38],
    ]) {
      drawExtrudedBlock(ctx, tx, ty, 26, 26, 9, hDef.colorLight, hDef.color, hDef.colorDark, 3);
      ctx.fillStyle = '#ffd978';
      ctx.fillRect(tx + 9, ty + 6, 8, 6);
    }

    // Golden Imperial Central Dome with layered specular light
    const cx = wPx * 0.5;
    const cy = hPx * 0.46;
    const r = wPx * 0.25;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.arc(cx + 4, cy + 6, r + 2, 0, Math.PI * 2);
    ctx.fill();

    const domeGrad = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.35, 3, cx, cy, r);
    domeGrad.addColorStop(0, '#fff7d1');
    domeGrad.addColorStop(0.45, '#e8b240');
    domeGrad.addColorStop(0.85, '#996418');
    domeGrad.addColorStop(1, '#4d2e08');
    ctx.fillStyle = domeGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Ornate radial dome ribs
    ctx.strokeStyle = 'rgba(82, 46, 10, 0.35)';
    ctx.lineWidth = 1.4;
    for (let a = 0; a < Math.PI; a += Math.PI / 4) {
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      ctx.lineTo(cx - Math.cos(a) * r, cy - Math.sin(a) * r);
      ctx.stroke();
    }

    if (superweaponReady) {
      drawGlow(ctx, cx, cy, r * 1.9, 'rgba(255, 240, 140, 0.55)', 'rgba(255, 160, 30, 0)');
      ctx.strokeStyle = `rgba(255, 246, 175, ${0.65 + 0.35 * Math.sin(animPhase * 6)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 9, animPhase * 2, animPhase * 2 + Math.PI * 1.45);
      ctx.stroke();
    }
    ctx.fillStyle = superweaponReady ? '#ffffff' : hDef.colorLight;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Realistic Battle-Damage Cracks & Fire Flicker when building HP < 65%
  if (hpRatio < 0.65) {
    ctx.strokeStyle = 'rgba(20, 12, 8, 0.78)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(wPx * 0.22, hPx * 0.28);
    ctx.lineTo(wPx * 0.36, hPx * 0.42);
    ctx.lineTo(wPx * 0.3, hPx * 0.56);
    ctx.stroke();
    if (hpRatio < 0.38) {
      ctx.beginPath();
      ctx.moveTo(wPx * 0.72, hPx * 0.25);
      ctx.lineTo(wPx * 0.58, hPx * 0.52);
      ctx.lineTo(wPx * 0.68, hPx * 0.72);
      ctx.stroke();
      const firePulse = 0.55 + 0.45 * Math.sin(animPhase * 12);
      drawGlow(ctx, wPx * 0.35, hPx * 0.44, 18, `rgba(255,120,30,${0.6 * firePulse})`, 'rgba(255,60,10,0)');
    }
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
  stealth = false,
  recoil = 0,
  animTime = 0,
  isMoving = false
): void {
  const hDef = HOUSES[house];
  ctx.save();
  ctx.translate(x, y);
  if (stealth) ctx.globalAlpha = 0.42;

  // 1. 2026 3-Soldier Tactical Infantry Fireteams (with animated march stride!)
  if (type === 'infantry' || type === 'trooper' || type === 'fremen' || type === 'saboteur') {
    const offsets =
      type === 'saboteur'
        ? [[0, 0]]
        : [
            [5.5, 0],
            [-4.8, -6.2],
            [-4.8, 6.2],
          ];
    ctx.rotate(angle);
    offsets.forEach(([ox, oy], idx) => {
      const stride = isMoving ? Math.sin(animTime * 13 + idx * 2.1) * 1.8 : 0;
      const px = ox + stride * 0.45;
      const py = oy;

      // Ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.ellipse(px + 2, py + 2.5, 4.8, 4.0, 0, 0, Math.PI * 2);
      ctx.fill();

      // Animated marching boots peeking out
      if (isMoving) {
        ctx.fillStyle = '#24201c';
        ctx.fillRect(px - 2 + stride, py - 3.5, 3, 2);
        ctx.fillRect(px - 2 - stride, py + 1.5, 3, 2);
      }

      // Backpack / Power pack
      ctx.fillStyle = '#383d45';
      ctx.fillRect(px - 5.2, py - 3.2, 2.5, 6.4);

      // Armored torso & pauldrons
      const bodyGrad = ctx.createLinearGradient(px - 3, py - 5, px + 3, py + 5);
      if (type === 'fremen') {
        bodyGrad.addColorStop(0, '#e3c38d');
        bodyGrad.addColorStop(1, '#7a5d36');
      } else if (type === 'saboteur') {
        bodyGrad.addColorStop(0, '#3a5743');
        bodyGrad.addColorStop(1, '#121c16');
      } else {
        bodyGrad.addColorStop(0, hDef.colorLight);
        bodyGrad.addColorStop(1, hDef.colorDark);
      }
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.roundRect(px - 3.6, py - 5.2, 6.8, 10.4, 2.8);
      ctx.fill();

      // Helmet with specular highlight & visor
      ctx.fillStyle = type === 'fremen' ? '#634d34' : type === 'saboteur' ? '#16211b' : '#d8dce3';
      ctx.beginPath();
      ctx.arc(px + 0.5, py, 3.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = type === 'fremen' ? '#4ef0ff' : type === 'saboteur' ? '#5cff7c' : '#252c36';
      ctx.fillRect(px + 2.0, py - 1.6, 1.8, 3.2);

      // Weapon (Rifle or shoulder-mounted AT Rocket Launcher)
      if (type === 'trooper' || type === 'fremen') {
        ctx.fillStyle = '#4f5a66';
        ctx.fillRect(px - 1 - recoil * 2, py + 1.8, 11.5, 2.8);
        ctx.fillStyle = '#ff6a33';
        ctx.fillRect(px + 8.5 - recoil * 2, py + 1.5, 2.6, 3.4);
      } else {
        ctx.fillStyle = '#202429';
        ctx.fillRect(px + 1.2 - recoil * 1.5, py + 1.8, 7.8, 2.1);
      }
    });
    ctx.restore();
    return;
  }

  // 2. 2026 HD 2.5D Vehicles (with directional shadow, tread link animation & metallic shading)
  const treadShift = isMoving ? (animTime * 28) % 6 : 0;

  // World-aligned directional ground shadow (always falls toward SE regardless of vehicle rotation!)
  ctx.save();
  ctx.translate(4, 5);
  ctx.rotate(angle);
  ctx.fillStyle = 'rgba(12, 8, 4, 0.46)';
  const shL = type === 'harvester' || type === 'mcv' || type === 'devastator' || type === 'siege_tank' ? 38 : type === 'trike' || type === 'raider' ? 23 : 32;
  const shW = type === 'devastator' ? 32 : type === 'harvester' || type === 'mcv' || type === 'siege_tank' ? 29 : type === 'trike' || type === 'raider' ? 18 : 24;
  ctx.beginPath();
  ctx.roundRect(-shL * 0.5, -shW * 0.5, shL, shW, 5);
  ctx.fill();
  ctx.restore();

  // Chassis Layer
  ctx.save();
  ctx.rotate(angle);

  if (type === 'trike' || type === 'raider') {
    const isRaider = type === 'raider';
    // Suspension arms
    ctx.fillStyle = '#3d434a';
    ctx.fillRect(-10, -8.5, 5, 17);
    // Chunky desert tires
    ctx.fillStyle = '#181a1e';
    ctx.beginPath();
    ctx.roundRect(-12, -11, 9, 4.5, 1.5);
    ctx.roundRect(-12, 6.5, 9, 4.5, 1.5);
    ctx.roundRect(5, -3.2, 8, 6.4, 2);
    ctx.fill();
    // Angular armored buggy cowling
    const cg = ctx.createLinearGradient(-10, -7, 10, 7);
    cg.addColorStop(0, hDef.colorLight);
    cg.addColorStop(0.55, hDef.color);
    cg.addColorStop(1, hDef.colorDark);
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.moveTo(-10, -6.5);
    ctx.lineTo(5, isRaider ? -5.5 : -4.5);
    ctx.lineTo(11, 0);
    ctx.lineTo(5, isRaider ? 5.5 : 4.5);
    ctx.lineTo(-10, 6.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1;
    ctx.stroke();
    // Roll cage & windshield visor
    ctx.fillStyle = '#1d242c';
    ctx.fillRect(-4, -3.5, 6, 7);
    ctx.fillStyle = isRaider ? '#62ff7c' : '#74f0ff';
    ctx.fillRect(0.5, -2.8, 2, 5.6);
    // Roof autocannon
    ctx.fillStyle = '#e0e8f0';
    ctx.fillRect(3 - recoil * 2.5, -1.3, 11, 2.6);
  } else if (type === 'quad') {
    ctx.fillStyle = '#181b1f';
    for (const [wx, wy] of [
      [-13, -12],
      [-13, 7.5],
      [4, -12],
      [4, 7.5],
    ]) {
      ctx.beginPath();
      ctx.roundRect(wx, wy, 9, 4.5, 1.5);
      ctx.fill();
    }
    const qg = ctx.createLinearGradient(-12, -8, 12, 8);
    qg.addColorStop(0, hDef.colorLight);
    qg.addColorStop(0.5, hDef.color);
    qg.addColorStop(1, hDef.colorDark);
    ctx.fillStyle = qg;
    ctx.beginPath();
    ctx.roundRect(-12, -8.5, 24, 17, 3.5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.stroke();
    // Armored cockpit visor + twin side rocket rails
    ctx.fillStyle = '#242a30';
    ctx.fillRect(-5, -5, 11, 10);
    ctx.fillStyle = '#74f0ff';
    ctx.fillRect(3, -3.8, 2.5, 7.6);
    ctx.fillStyle = '#dce4ed';
    ctx.fillRect(4 - recoil * 2.5, -6.2, 11, 2.8);
    ctx.fillRect(4 - recoil * 2.5, 3.4, 11, 2.8);
  } else if (type === 'harvester') {
    // Massive caterpillar tracks with animated links
    ctx.fillStyle = '#1a1d21';
    ctx.fillRect(-20, -15, 38, 6);
    ctx.fillRect(-20, 9, 38, 6);
    ctx.fillStyle = '#40464f';
    for (let tx = -18 + treadShift; tx < 16; tx += 6) {
      ctx.fillRect(tx, -14, 2.5, 4);
      ctx.fillRect(tx, 10, 2.5, 4);
    }

    // Industrial steel hull with beveled side walls
    const hg = ctx.createLinearGradient(-19, -11, 16, 11);
    hg.addColorStop(0, '#c8cfd8');
    hg.addColorStop(0.5, '#8e96a1');
    hg.addColorStop(1, '#585f69');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.roundRect(-19, -10.5, 34, 21, 3.5);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.32)';
    ctx.stroke();

    // Rear House command cab + illuminated visor
    ctx.fillStyle = hDef.color;
    ctx.beginPath();
    ctx.roundRect(-17, -9, 12, 18, 2);
    ctx.fill();
    ctx.fillStyle = '#70f2ff';
    ctx.fillRect(-10, -6.5, 3.5, 13);

    // Rotating front spiked spice-harvesting roller drum!
    ctx.fillStyle = '#e8b23c';
    ctx.beginPath();
    ctx.roundRect(14, -12.5, 7, 25, 2);
    ctx.fill();
    ctx.fillStyle = '#855614';
    const rollerOff = (animTime * 22) % 6;
    for (let ry = -11 + rollerOff; ry < 11; ry += 6) {
      ctx.fillRect(15.5, ry, 4, 2);
    }

    // Open ribbed spice cargo hopper (fills dynamically!)
    ctx.fillStyle = '#241c14';
    ctx.fillRect(-3, -8, 15, 16);
    if (spiceRatio > 0.02) {
      const sg = ctx.createLinearGradient(-2, -7, 11, 7);
      sg.addColorStop(0, '#ffc466');
      sg.addColorStop(0.55, '#e06418');
      sg.addColorStop(1, '#8c2c09');
      ctx.fillStyle = sg;
      ctx.fillRect(-2, -7, Math.max(2, 13 * spiceRatio), 14);
    }
    // Cross reinforcement bars over hopper
    ctx.fillStyle = 'rgba(55, 60, 68, 0.7)';
    ctx.fillRect(2, -8, 2, 16);
    ctx.fillRect(7, -8, 2, 16);
  } else if (type === 'builder') {
    ctx.fillStyle = '#171d25';
    ctx.fillRect(-18,-14,36,28);
    ctx.fillStyle = '#efb638';
    ctx.fillRect(-16,-9,29,18);
    ctx.fillStyle = '#384955';
    ctx.fillRect(-12,-7,8,14);
    ctx.fillRect(0,-6,9,12);
    ctx.fillStyle = '#ffdb66';
    ctx.fillRect(3,-2,18,4);
    ctx.fillRect(18,-6,4,12);
  } else if (type === 'mcv') {
    ctx.fillStyle = '#1b1e23';
    ctx.fillRect(-20, -15, 40, 5.5);
    ctx.fillRect(-20, 9.5, 40, 5.5);
    ctx.fillStyle = '#40464f';
    for (let tx = -18 + treadShift; tx < 18; tx += 6) {
      ctx.fillRect(tx, -14, 2.5, 3.5);
      ctx.fillRect(tx, 10.5, 2.5, 3.5);
    }
    const mg = ctx.createLinearGradient(-19, -11, 19, 11);
    mg.addColorStop(0, '#adb5bf');
    mg.addColorStop(1, '#5d646e');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.roundRect(-19, -10.5, 38, 21, 3);
    ctx.fill();
    ctx.fillStyle = hDef.color;
    ctx.fillRect(-16, -8.5, 25, 17);
    // Folded crane arm on roof + hazard front bumper
    ctx.fillStyle = '#edb834';
    ctx.fillRect(-12, -3, 20, 6);
    ctx.fillRect(11, -9, 6, 18);
    ctx.fillStyle = '#74f2ff';
    ctx.fillRect(13, -6, 3, 12);
  } else if (type === 'devastator') {
    // Colossal Harkonnen Quad-Tracked Heavy Dreadnought!
    ctx.fillStyle = '#17191d';
    for (const [tx, ty] of [
      [-19, -17],
      [3, -17],
      [-19, 10],
      [3, 10],
    ]) {
      ctx.beginPath();
      ctx.roundRect(tx, ty, 16, 7, 2);
      ctx.fill();
      ctx.fillStyle = '#3b4048';
      for (let lx = tx + 2 + (treadShift % 4); lx < tx + 14; lx += 4.5) {
        ctx.fillRect(lx, ty + 1, 2, 5);
      }
      ctx.fillStyle = '#17191d';
    }

    // Massive wide brutalist hull
    const dg = ctx.createLinearGradient(-18, -12, 18, 12);
    dg.addColorStop(0, hDef.colorLight);
    dg.addColorStop(0.5, hDef.color);
    dg.addColorStop(1, hDef.colorDark);
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.moveTo(-18, -12);
    ctx.lineTo(13, -12);
    ctx.lineTo(20, -7);
    ctx.lineTo(20, 7);
    ctx.lineTo(13, 12);
    ctx.lineTo(-18, 12);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,200,190,0.3)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Glowing exposed crimson nuclear reactor vents at rear
    const corePulse = 0.7 + 0.3 * Math.sin(animTime * 7);
    ctx.fillStyle = '#241414';
    ctx.fillRect(-16, -7, 8, 14);
    ctx.fillStyle = `rgba(255, 65, 65, ${corePulse})`;
    ctx.fillRect(-15, -5, 6, 10);
    drawGlow(ctx, -12, 0, 14, `rgba(255,60,60,${0.45 * corePulse})`, 'rgba(255,30,30,0)');
  } else {
    // Tracked Battle Tanks (Combat, Siege, Launcher, Sonic, Deviator)
    const big = type === 'siege_tank';
    const len = big ? 38 : 32;
    const wid = big ? 28 : 24;

    // Armored tracks with animated rolling tread links
    ctx.fillStyle = '#181b20';
    ctx.beginPath();
    ctx.roundRect(-len / 2, -wid / 2, len, 6, 2);
    ctx.roundRect(-len / 2, wid / 2 - 6, len, 6, 2);
    ctx.fill();
    ctx.fillStyle = '#404650';
    for (let tx = -len / 2 + 2 + treadShift; tx < len / 2 - 3; tx += 6) {
      ctx.fillRect(tx, -wid / 2 + 1, 2.5, 4);
      ctx.fillRect(tx, wid / 2 - 5, 2.5, 4);
    }

    // Sloped chamfered armored glacis hull
    const hg = ctx.createLinearGradient(-len / 2, -wid / 2, len / 2, wid / 2);
    hg.addColorStop(0, hDef.colorLight);
    hg.addColorStop(0.52, hDef.color);
    hg.addColorStop(1, hDef.colorDark);
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.moveTo(-len / 2 + 2, -wid / 2 + 4.5);
    ctx.lineTo(len / 2 - 6, -wid / 2 + 4.5);
    ctx.lineTo(len / 2, -wid / 2 + 7.5);
    ctx.lineTo(len / 2, wid / 2 - 7.5);
    ctx.lineTo(len / 2 - 6, wid / 2 - 4.5);
    ctx.lineTo(-len / 2 + 2, wid / 2 - 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Rear engine louvers
    ctx.fillStyle = '#20242a';
    ctx.fillRect(-len / 2 + 4, -wid / 2 + 7, 6, wid - 14);
    ctx.fillStyle = '#474f59';
    for (let ly = -wid / 2 + 8.5; ly < wid / 2 - 8; ly += 3) {
      ctx.fillRect(-len / 2 + 5, ly, 4, 1.3);
    }

    // Special hull accents
    if (type === 'sonic_tank') {
      ctx.fillStyle = '#5ef2ff';
      ctx.fillRect(-6, -wid / 2 + 5.5, 10, 2.5);
      ctx.fillRect(-6, wid / 2 - 8, 10, 2.5);
    } else if (type === 'deviator') {
      ctx.fillStyle = '#62ff7c';
      ctx.fillRect(-7, -wid / 2 + 5.5, 12, 2.5);
      ctx.fillRect(-7, wid / 2 - 8, 12, 2.5);
    } else {
      // Subtle front headlights
      ctx.fillStyle = '#fff3b8';
      ctx.fillRect(len / 2 - 3, -wid / 2 + 8, 2, 2);
      ctx.fillRect(len / 2 - 3, wid / 2 - 10, 2, 2);
    }
  }
  ctx.restore();

  // 3. Independent 2.5D Rotating Turret Layer (with cast shadow onto hull & barrel recoil!)
  if (
    type === 'combat_tank' ||
    type === 'siege_tank' ||
    type === 'launcher' ||
    type === 'sonic_tank' ||
    type === 'devastator' ||
    type === 'deviator'
  ) {
    // Cast turret shadow onto tank chassis
    ctx.save();
    ctx.translate(2.5, 3);
    ctx.rotate(turretAngle);
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    const ts = type === 'devastator' ? 12 : type === 'siege_tank' ? 10.5 : 8.5;
    ctx.beginPath();
    ctx.roundRect(-ts, -ts * 0.9, ts * 2, ts * 1.8, 4);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.rotate(turretAngle);
    const kick = recoil * 5.2;

    if (type === 'combat_tank') {
      // Angular MBT turret + commander cupola + rifled main gun with muzzle brake
      const tg = ctx.createLinearGradient(-9, -8, 9, 8);
      tg.addColorStop(0, hDef.colorLight);
      tg.addColorStop(1, hDef.colorDark);
      ctx.fillStyle = tg;
      ctx.beginPath();
      ctx.moveTo(-9, -7);
      ctx.lineTo(5, -7.5);
      ctx.lineTo(10, -4.5);
      ctx.lineTo(10, 4.5);
      ctx.lineTo(5, 7.5);
      ctx.lineTo(-9, 7);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.32)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Commander hatch
      ctx.fillStyle = '#2d333b';
      ctx.beginPath();
      ctx.arc(-2.5, -2.5, 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Main gun barrel
      ctx.fillStyle = '#dfe7f0';
      ctx.fillRect(6 - kick, -2.2, 18, 4.4);
      ctx.fillStyle = '#7e8894';
      ctx.fillRect(6 - kick, 0.4, 18, 1.8);
      ctx.fillStyle = '#3c434d';
      ctx.fillRect(20 - kick, -3.2, 4.5, 6.4);
    } else if (type === 'siege_tank') {
      const tg = ctx.createLinearGradient(-11, -10, 11, 10);
      tg.addColorStop(0, hDef.colorLight);
      tg.addColorStop(1, hDef.colorDark);
      ctx.fillStyle = tg;
      ctx.beginPath();
      ctx.roundRect(-11, -10, 22, 20, 4);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.32)';
      ctx.stroke();

      // Heavy armored mantlet + twin long siege barrels with heat shrouds
      ctx.fillStyle = '#383e47';
      ctx.fillRect(6, -8.5, 5, 17);
      ctx.fillStyle = '#e3ebf5';
      ctx.fillRect(8 - kick, -5.8, 21, 3.8);
      ctx.fillRect(8 - kick, 2.0, 21, 3.8);
      ctx.fillStyle = '#4f5762';
      ctx.fillRect(24 - kick, -6.5, 4.5, 5.2);
      ctx.fillRect(24 - kick, 1.3, 4.5, 5.2);
    } else if (type === 'launcher') {
      // Multi-tube armored missile rack
      ctx.fillStyle = '#363c44';
      ctx.beginPath();
      ctx.roundRect(-11, -9.5, 22, 19, 3);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.stroke();
      for (const py of [-7.5, -2, 3.5]) {
        ctx.fillStyle = '#c94c20';
        ctx.fillRect(-7 - kick * 0.4, py, 19, 4);
        ctx.fillStyle = '#ffe285';
        ctx.fillRect(10 - kick * 0.4, py + 0.8, 3, 2.4);
      }
    } else if (type === 'sonic_tank') {
      // Sculpted Atreides Acoustic Dish with glowing harmonic plasma core
      ctx.fillStyle = '#39526b';
      ctx.beginPath();
      ctx.roundRect(-9, -8.5, 16, 17, 3.5);
      ctx.fill();
      ctx.strokeStyle = '#8ef6ff';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      const dishGrad = ctx.createRadialGradient(8, 0, 1, 6, 0, 11);
      dishGrad.addColorStop(0, '#ffffff');
      dishGrad.addColorStop(0.5, '#62f5ff');
      dishGrad.addColorStop(1, '#1c6d8a');
      ctx.fillStyle = dishGrad;
      ctx.beginPath();
      ctx.arc(8 - kick * 0.5, 0, 10, -Math.PI * 0.58, Math.PI * 0.58);
      ctx.closePath();
      ctx.fill();
      drawGlow(ctx, 10 - kick * 0.5, 0, 16, 'rgba(98,245,255,0.55)', 'rgba(50,200,255,0)');
    } else if (type === 'devastator') {
      // Heavy Harkonnen Twin-Plasma Turret
      const tg = ctx.createLinearGradient(-12, -12, 12, 12);
      tg.addColorStop(0, '#993030');
      tg.addColorStop(1, '#3d1010');
      ctx.fillStyle = tg;
      ctx.beginPath();
      ctx.roundRect(-12, -12, 24, 24, 4);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 160, 140, 0.4)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      // Glowing plasma capacitor plate
      ctx.fillStyle = '#ff6b6b';
      ctx.fillRect(-6, -6, 11, 12);
      // Twin massive plasma barrels with glowing vents
      ctx.fillStyle = '#474e57';
      ctx.fillRect(8 - kick, -9.2, 21, 5.4);
      ctx.fillRect(8 - kick, 3.8, 21, 5.4);
      ctx.fillStyle = '#ffcf5c';
      ctx.fillRect(14 - kick, -7.8, 12, 2.4);
      ctx.fillRect(14 - kick, 5.4, 12, 2.4);
    } else if (type === 'deviator') {
      ctx.fillStyle = '#234a31';
      ctx.beginPath();
      ctx.roundRect(-10, -9, 20, 18, 3.5);
      ctx.fill();
      ctx.strokeStyle = '#68ff8a';
      ctx.lineWidth = 1.1;
      ctx.stroke();
      ctx.fillStyle = '#5eff7c';
      ctx.fillRect(-5 - kick * 0.5, -7, 18, 4.5);
      ctx.fillRect(-5 - kick * 0.5, 2.5, 18, 4.5);
      drawGlow(ctx, 9, 0, 12, 'rgba(94,255,124,0.4)', 'rgba(50,220,90,0)');
    }

    ctx.restore();
  }

  ctx.restore();
}

export function createSpriteBank(): SpriteBank {
  const iconCache = new Map<string, string>();

  return {
    getUnitIcon(type: UnitType, house: HouseId): string {
      const key = `u_${type}_${house}`;
      const hit = iconCache.get(key);
      if (hit) return hit;
      const [c, ctx] = makeCanvas(64, 64);
      const bg = ctx.createRadialGradient(32, 28, 4, 32, 32, 36);
      bg.addColorStop(0, '#40352a');
      bg.addColorStop(1, '#17130f');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 64, 64);
      ctx.save();
      ctx.translate(32, 32);
      ctx.scale(1.12, 1.12);
      drawUnitSprite(ctx, type, house, 0, 0, -Math.PI * 0.25, -Math.PI * 0.25, 0.7, false, 0, 0, false);
      ctx.restore();
      const url = c.toDataURL();
      iconCache.set(key, url);
      return url;
    },
    getBuildingIcon(type: BuildingType, house: HouseId): string {
      const key = `b_${type}_${house}`;
      const hit = iconCache.get(key);
      if (hit) return hit;
      const [c, ctx] = makeCanvas(64, 64);
      const bg = ctx.createRadialGradient(32, 28, 4, 32, 32, 36);
      bg.addColorStop(0, '#40352a');
      bg.addColorStop(1, '#17130f');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 64, 64);
      if (type === 'slab' || type === 'slab4') {
        const drawMiniSlab = (sx: number, sy: number, sz: number) => {
          ctx.fillStyle = '#92989f';
          ctx.fillRect(sx, sy, sz, sz);
          ctx.fillStyle = '#c8ced6';
          ctx.fillRect(sx, sy, sz, 2.5);
          ctx.fillRect(sx, sy, 2.5, sz);
          ctx.fillStyle = '#4e5359';
          ctx.fillRect(sx, sy + sz - 2.5, sz, 2.5);
          ctx.fillRect(sx + sz - 2.5, sy, 2.5, sz);
        };
        if (type === 'slab') {
          drawMiniSlab(12, 12, 40);
        } else {
          drawMiniSlab(9, 9, 22);
          drawMiniSlab(33, 9, 22);
          drawMiniSlab(9, 33, 22);
          drawMiniSlab(33, 33, 22);
        }
      } else {
        drawBuildingSprite(ctx, type, house, 6, 6, 52, 52, 0.8, -Math.PI * 0.25, 0.72, true, 0, 1);
      }
      const url = c.toDataURL();
      iconCache.set(key, url);
      return url;
    },
  };
}
