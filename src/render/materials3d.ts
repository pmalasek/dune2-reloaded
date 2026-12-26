import * as THREE from 'three';
import { HouseId } from '../types';

export interface HousePalette3D {
  primary: string;
  accent: string;
  dark: string;
  glow: string;
}

// Grounded, cinematic military-desert tones inspired by Villeneuve's Dune & Dune: Spice Wars
export const HOUSE_PALETTES_3D: Record<HouseId, HousePalette3D> = {
  atreides: {
    primary: '#2c537a',
    accent: '#4e7ea8',
    dark: '#182c42',
    glow: '#5ce6ff',
  },
  harkonnen: {
    primary: '#7d2424',
    accent: '#a83934',
    dark: '#381214',
    glow: '#ff5238',
  },
  ordos: {
    primary: '#246642',
    accent: '#469464',
    dark: '#123320',
    glow: '#5cff88',
  },
  emperor: {
    primary: '#57306e',
    accent: '#8a55a8',
    dark: '#2a1538',
    glow: '#ffd266',
  },
};

function seededRand(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvasTex(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, s: number) => void,
  srgb = true,
  repeat = 1
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (repeat !== 1) tex.repeat.set(repeat, repeat);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export interface BuildingMaterials {
  sandstone: THREE.MeshStandardMaterial;
  sandstoneDark: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  darkSteel: THREE.MeshStandardMaterial;
  vent: THREE.MeshStandardMaterial;
  hazard: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  copper: THREE.MeshStandardMaterial;
  windowCyan: THREE.MeshStandardMaterial;
  windowAmber: THREE.MeshStandardMaterial;
  furnaceGlow: THREE.MeshStandardMaterial;
  spiceCrystal: THREE.MeshStandardMaterial;
  redBeacon: THREE.MeshStandardMaterial;
  houseMain: THREE.MeshStandardMaterial;
  houseAccent: THREE.MeshStandardMaterial;
  houseDark: THREE.MeshStandardMaterial;
  houseGlow: THREE.MeshStandardMaterial;
  unitMain: THREE.MeshStandardMaterial;
  unitAccent: THREE.MeshStandardMaterial;
}

let sharedTextures: {
  sandstoneMap: THREE.CanvasTexture;
  sandstoneBump: THREE.CanvasTexture;
  steelMap: THREE.CanvasTexture;
  steelBump: THREE.CanvasTexture;
  ventMap: THREE.CanvasTexture;
  hazardMap: THREE.CanvasTexture;
  winCyanMap: THREE.CanvasTexture;
  winAmberMap: THREE.CanvasTexture;
  spiceMap: THREE.CanvasTexture;
} | null = null;

function ensureSharedTextures() {
  if (sharedTextures) return sharedTextures;

  // 1. Brutalist Arrakis Cast Sandstone / Megacrete (layered architectural concrete + sand dust)
  const sandstoneMap = makeCanvasTex(256, (ctx, s) => {
    const rand = seededRand(101);
    const g = ctx.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, '#9c8a72');
    g.addColorStop(0.55, '#8c7a62');
    g.addColorStop(1, '#a68c67'); // desert dust gathering near base
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);

    // Subtle horizontal brutalist formwork bands
    for (let y = 0; y < s; y += 32) {
      ctx.fillStyle = 'rgba(38, 28, 18, 0.24)';
      ctx.fillRect(0, y, s, 2);
      ctx.fillStyle = 'rgba(235, 218, 190, 0.16)';
      ctx.fillRect(0, y + 2, s, 2);
      // Vertical formwork joint seams
      const offset = (y / 32) % 2 === 0 ? 0 : 32;
      for (let x = offset; x < s; x += 64) {
        ctx.fillStyle = 'rgba(35, 25, 16, 0.2)';
        ctx.fillRect(x, y, 2, 32);
      }
    }

    // Fine mineral sandstone speckles & micro weathering
    for (let i = 0; i < 1800; i++) {
      const x = rand() * s;
      const y = rand() * s;
      const v = rand();
      ctx.fillStyle = v > 0.55 ? 'rgba(230, 212, 180, 0.14)' : 'rgba(42, 30, 18, 0.14)';
      ctx.fillRect(x, y, 2, 2);
    }
    // Tie-rod concrete holes (classic brutalist detail!)
    ctx.fillStyle = 'rgba(30, 22, 14, 0.36)';
    for (let y = 16; y < s; y += 32) {
      for (let x = 16; x < s; x += 32) {
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });

  const sandstoneBump = makeCanvasTex(
    256,
    (ctx, s) => {
      const rand = seededRand(202);
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 32) {
        ctx.fillStyle = '#383838';
        ctx.fillRect(0, y, s, 2);
        ctx.fillStyle = '#b4b4b4';
        ctx.fillRect(0, y + 2, s, 2);
      }
      for (let i = 0; i < 1600; i++) {
        const shade = Math.floor(96 + rand() * 64);
        ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
        ctx.fillRect(rand() * s, rand() * s, 2, 2);
      }
    },
    false
  );

  // 2. Neutral-Bright Brushed Armor Steel Detail Map (multiplies cleanly with House/Unit colors!)
  const steelMap = makeCanvasTex(256, (ctx, s) => {
    const rand = seededRand(303);
    ctx.fillStyle = '#dce0e6';
    ctx.fillRect(0, 0, s, s);
    // Subtle brushed metallic grain
    for (let i = 0; i < 220; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 255, 255, 0.14)' : 'rgba(60, 68, 78, 0.12)';
      ctx.fillRect(0, rand() * s, s, 1 + rand() * 2);
    }
    // Crisp panel seams & corner rivets
    for (let y = 0; y < s; y += 64) {
      for (let x = 0; x < s; x += 64) {
        ctx.strokeStyle = 'rgba(42, 48, 56, 0.55)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, y + 1, 62, 62);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 3, y + 3, 58, 58);
        ctx.fillStyle = 'rgba(48, 54, 64, 0.65)';
        for (const [rx, ry] of [
          [7, 7],
          [57, 7],
          [7, 57],
          [57, 57],
        ]) {
          ctx.beginPath();
          ctx.arc(x + rx, y + ry, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    // Subtle desert dust gradient near lower panel edge
    ctx.fillStyle = 'rgba(196, 162, 114, 0.12)';
    ctx.fillRect(0, s - 32, s, 32);
  });

  const steelBump = makeCanvasTex(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#888888';
      ctx.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y += 64) {
        for (let x = 0; x < s; x += 64) {
          ctx.strokeStyle = '#303030';
          ctx.lineWidth = 2;
          ctx.strokeRect(x + 1, y + 1, 62, 62);
          ctx.fillStyle = '#dcdcdc';
          for (const [rx, ry] of [
            [7, 7],
            [57, 7],
            [7, 57],
            [57, 57],
          ]) {
            ctx.beginPath();
            ctx.arc(x + rx, y + ry, 2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    },
    false
  );

  // 3. Industrial Ventilation Louver Grille
  const ventMap = makeCanvasTex(128, (ctx, s) => {
    ctx.fillStyle = '#14171c';
    ctx.fillRect(0, 0, s, s);
    for (let y = 4; y < s; y += 12) {
      ctx.fillStyle = '#474f59';
      ctx.fillRect(4, y, s - 8, 5);
      ctx.fillStyle = '#828d99';
      ctx.fillRect(4, y, s - 8, 1.5);
    }
    ctx.strokeStyle = '#2d333b';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, s - 6, s - 6);
  });

  // 4. Weathered Desert Hazard Stripes
  const hazardMap = makeCanvasTex(128, (ctx, s) => {
    ctx.fillStyle = '#252629';
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#d4a02e';
    for (let i = -s; i < s * 2; i += 28) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 14, 0);
      ctx.lineTo(i + 14 - s, s);
      ctx.lineTo(i - s, s);
      ctx.closePath();
      ctx.fill();
    }
    // Sand wear overlay
    ctx.fillStyle = 'rgba(176, 138, 88, 0.22)';
    ctx.fillRect(0, 0, s, s);
  });

  // 5. Segmented Architectural Slit Windows (Cyan & Warm Amber)
  const makeWindowTex = (glowHex: string, coreHex: string) =>
    makeCanvasTex(128, (ctx, s) => {
      ctx.fillStyle = '#11151a';
      ctx.fillRect(0, 0, s, s);
      for (let x = 6; x < s - 6; x += 22) {
        const g = ctx.createLinearGradient(x, 12, x, s - 12);
        g.addColorStop(0, coreHex);
        g.addColorStop(0.6, glowHex);
        g.addColorStop(1, '#1c242b');
        ctx.fillStyle = g;
        ctx.fillRect(x, 14, 15, s - 28);
      }
    });

  const winCyanMap = makeWindowTex('#3bc4e8', '#b8f8ff');
  const winAmberMap = makeWindowTex('#e88d2c', '#ffe7a6');

  // 6. Crystalline Spice Melange texture for Silos & Refineries
  const spiceMap = makeCanvasTex(128, (ctx, s) => {
    const rand = seededRand(505);
    const g = ctx.createRadialGradient(s * 0.5, s * 0.5, 4, s * 0.5, s * 0.5, s * 0.6);
    g.addColorStop(0, '#ffae42');
    g.addColorStop(0.55, '#c95314');
    g.addColorStop(1, '#5e1e06');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 600; i++) {
      ctx.fillStyle = rand() > 0.6 ? '#ffd078' : '#7a2508';
      ctx.fillRect(rand() * s, rand() * s, 2.5, 2.5);
    }
  });

  sharedTextures = {
    sandstoneMap,
    sandstoneBump,
    steelMap,
    steelBump,
    ventMap,
    hazardMap,
    winCyanMap,
    winAmberMap,
    spiceMap,
  };
  return sharedTextures;
}

const houseMatSets = new Map<HouseId, BuildingMaterials>();

export function getBuildingMaterials(house: HouseId): BuildingMaterials {
  const cached = houseMatSets.get(house);
  if (cached) return cached;

  const tex = ensureSharedTextures();
  const pal = HOUSE_PALETTES_3D[house];

  const makeHouseArmor = (hex: string, roughness: number, metalness: number) =>
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(hex),
      map: tex.steelMap,
      bumpMap: tex.steelBump,
      bumpScale: 0.025,
      roughness,
      metalness,
    });

  const set: BuildingMaterials = {
    sandstone: new THREE.MeshStandardMaterial({
      color: 0xd6c7b0,
      map: tex.sandstoneMap,
      bumpMap: tex.sandstoneBump,
      bumpScale: 0.04,
      roughness: 0.88,
      metalness: 0.05,
    }),
    sandstoneDark: new THREE.MeshStandardMaterial({
      color: 0x8a7b66,
      map: tex.sandstoneMap,
      bumpMap: tex.sandstoneBump,
      bumpScale: 0.045,
      roughness: 0.9,
      metalness: 0.08,
    }),
    steel: new THREE.MeshStandardMaterial({
      color: 0x7c848f,
      map: tex.steelMap,
      bumpMap: tex.steelBump,
      bumpScale: 0.028,
      roughness: 0.42,
      metalness: 0.62,
    }),
    darkSteel: new THREE.MeshStandardMaterial({
      color: 0x3b414a,
      map: tex.steelMap,
      bumpMap: tex.steelBump,
      bumpScale: 0.028,
      roughness: 0.48,
      metalness: 0.65,
    }),
    vent: new THREE.MeshStandardMaterial({
      map: tex.ventMap,
      roughness: 0.55,
      metalness: 0.5,
    }),
    hazard: new THREE.MeshStandardMaterial({
      map: tex.hazardMap,
      roughness: 0.72,
      metalness: 0.15,
    }),
    gold: new THREE.MeshStandardMaterial({
      color: 0xdca742,
      bumpMap: tex.steelBump,
      bumpScale: 0.015,
      roughness: 0.28,
      metalness: 0.82,
    }),
    copper: new THREE.MeshStandardMaterial({
      color: 0xb06b3b,
      bumpMap: tex.steelBump,
      bumpScale: 0.02,
      roughness: 0.36,
      metalness: 0.74,
    }),
    windowCyan: new THREE.MeshStandardMaterial({
      map: tex.winCyanMap,
      emissive: new THREE.Color(0x42dcff),
      emissiveMap: tex.winCyanMap,
      emissiveIntensity: 1.35,
      roughness: 0.18,
      metalness: 0.2,
    }),
    windowAmber: new THREE.MeshStandardMaterial({
      map: tex.winAmberMap,
      emissive: new THREE.Color(0xffa038),
      emissiveMap: tex.winAmberMap,
      emissiveIntensity: 1.3,
      roughness: 0.2,
      metalness: 0.2,
    }),
    furnaceGlow: new THREE.MeshStandardMaterial({
      color: 0xff8c2b,
      emissive: new THREE.Color(0xff5e14),
      emissiveIntensity: 1.55,
      roughness: 0.3,
      metalness: 0.1,
    }),
    spiceCrystal: new THREE.MeshStandardMaterial({
      map: tex.spiceMap,
      emissive: new THREE.Color(0xa63c0c),
      emissiveIntensity: 0.45,
      roughness: 0.55,
      metalness: 0.15,
    }),
    redBeacon: new THREE.MeshStandardMaterial({
      color: 0xff4538,
      emissive: new THREE.Color(0xff2a1c),
      emissiveIntensity: 1.8,
      roughness: 0.2,
    }),
    houseMain: makeHouseArmor(pal.primary, 0.46, 0.48),
    houseAccent: makeHouseArmor(pal.accent, 0.4, 0.52),
    houseDark: makeHouseArmor(pal.dark, 0.54, 0.44),
    houseGlow: new THREE.MeshStandardMaterial({
      color: new THREE.Color(pal.glow),
      emissive: new THREE.Color(pal.glow),
      emissiveIntensity: 1.35,
      roughness: 0.2,
      metalness: 0.2,
    }),
    unitMain: makeHouseArmor(
      house === 'atreides'
        ? '#2d7ae0'
        : house === 'harkonnen'
          ? '#d63636'
          : house === 'ordos'
            ? '#2ca855'
            : '#8c44bd',
      0.42,
      0.42
    ),
    unitAccent: makeHouseArmor(
      house === 'atreides'
        ? '#5ea4ff'
        : house === 'harkonnen'
          ? '#ff645c'
          : house === 'ordos'
            ? '#5ce085'
            : '#bd78ed',
      0.36,
      0.46
    ),
  };

  houseMatSets.set(house, set);
  return set;
}

// Warm Arrakis desert sky-dome reflection environment map (IBL) for realistic metallic & sandstone sheen!
export function createArrakisEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();

  // Warm sky-to-desert-sand equirectangular gradient sphere
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 256;
  skyCanvas.height = 128;
  const ctx = skyCanvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0.0, '#4e6378'); // high desert dusk zenith
  grad.addColorStop(0.38, '#c99761'); // dusty amber upper sky
  grad.addColorStop(0.5, '#ffe3b0'); // bright sunlit horizon band
  grad.addColorStop(0.62, '#b0783f'); // warm desert ground bounce
  grad.addColorStop(1.0, '#4a3118'); // deep shadow nadir
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);

  // Bright desert sun disk reflection hotspot
  const sun = ctx.createRadialGradient(64, 42, 2, 64, 42, 26);
  sun.addColorStop(0, 'rgba(255, 252, 232, 1)');
  sun.addColorStop(0.4, 'rgba(255, 224, 150, 0.65)');
  sun.addColorStop(1, 'rgba(255, 200, 110, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, 256, 128);

  const skyTex = new THREE.CanvasTexture(skyCanvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(40, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide })
  );
  envScene.add(skyDome);

  const rt = pmrem.fromScene(envScene, 0.04);
  skyTex.dispose();
  skyDome.geometry.dispose();
  (skyDome.material as THREE.Material).dispose();
  pmrem.dispose();
  return rt.texture;
}
