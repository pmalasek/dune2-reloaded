import * as THREE from 'three';
import { BUILDINGS, HOUSES, UNITS, WEAPONS } from '../data/definitions';
import { checkPlacement, siteStatus } from '../engine/simulation';
import { BuildingType, GameState, HouseId, Team, TerrainType } from '../types';
import { createArrakisEnvironment } from './materials3d';
import {
  BuildingMesh3D,
  createBuildingMesh3D,
  createSandwormMesh3D,
  createUnitMesh3D,
  SandwormMesh3D,
  UnitMesh3D,
} from './models3d';
import { DragBox, FormationPreview } from './renderer';
import { SpriteBank } from './sprites';
import { TerrainCanvas } from './terrainCanvas';

function terrainElevation(t: TerrainType, elev: number): number {
  switch (t) {
    case 'mountain':
      return 1.35 + elev * 1.45;
    case 'rock':
    case 'concrete':
      return 0.34;
    case 'dunes':
      return 0.14 + elev * 0.28;
    default:
      return elev * 0.08;
  }
}

export class GameRenderer3D {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;

  private terrainCanvas = new TerrainCanvas();
  private terrainMesh: THREE.Mesh | null = null;
  private terrainTexture: THREE.CanvasTexture | null = null;
  private builtTerrainSeed = -1;
  private heightGrid: Float32Array = new Float32Array(0);
  private gridW = 0;
  private gridH = 0;

  private fogCanvas: HTMLCanvasElement;
  private fogCtx: CanvasRenderingContext2D;
  private fogTexture: THREE.CanvasTexture;
  private fogMesh: THREE.Mesh | null = null;

  private buildingMeshes = new Map<number, BuildingMesh3D>();
  private siteMeshes = new Map<number, THREE.Group>();
  private unitMeshes = new Map<number, UnitMesh3D>();
  private envTexture: THREE.Texture | null = null;
  private wormMeshes = new Map<number, SandwormMesh3D>();
  private projectileMeshes = new Map<number, THREE.Mesh>();
  private particlePool: THREE.Mesh[] = [];
  private decalMeshes: THREE.Mesh[] = [];

  // Tactical 3D overlays (placement ghost, formation slots, order lines, markers)
  private ghostGroup: THREE.Group | null = null;
  private ghostType: BuildingType | null = null;
  private scaffolding = new THREE.Group();
  private ghostFootprintGroup = new THREE.Group();
  private formationGroup = new THREE.Group();
  private orderLinesGroup = new THREE.Group();
  private markerGroup = new THREE.Group();
  private superweaponRing: THREE.Mesh;

  // Minimap cache
  private minimapCache: HTMLCanvasElement;
  private minimapCacheCtx: CanvasRenderingContext2D;

  // Raycaster helper for exact 3D ground picking
  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.18);

  // Flash light for dramatic 3D explosions
  private flashLight: THREE.PointLight;

  constructor(canvas: HTMLCanvasElement, _sprites: SpriteBank) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x16100a);
    this.scene.fog = new THREE.FogExp2(0x281b10, 0.011);
    this.envTexture = createArrakisEnvironment(this.renderer);
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = 0.78;

    this.camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.5, 220);

    // Cinematic Arrakis Desert Lighting!
    const hemi = new THREE.HemisphereLight(0xffe7bd, 0x6b4522, 0.85);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff0cc, 2.15);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 90;
    const d = 26;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Subtle cool rim fill from opposite side for crisp metallic silhouettes
    const rim = new THREE.DirectionalLight(0x7aa4d6, 0.45);
    rim.position.set(18, 12, 22);
    this.scene.add(rim);

    this.flashLight = new THREE.PointLight(0xff8c2b, 0, 14);
    this.scene.add(this.flashLight);

    this.scene.add(this.ghostFootprintGroup, this.scaffolding);
    this.scene.add(this.formationGroup);
    this.scene.add(this.orderLinesGroup);
    this.scene.add(this.markerGroup);

    this.superweaponRing = new THREE.Mesh(
      new THREE.RingGeometry(1.9, 2.2, 32),
      new THREE.MeshBasicMaterial({ color: 0xff4444, side: THREE.DoubleSide })
    );
    this.superweaponRing.rotation.x = -Math.PI * 0.5;
    this.superweaponRing.visible = false;
    this.scene.add(this.superweaponRing);

    this.fogCanvas = document.createElement('canvas');
    this.fogCtx = this.fogCanvas.getContext('2d')!;
    this.fogTexture = new THREE.CanvasTexture(this.fogCanvas);
    this.fogTexture.minFilter = THREE.LinearFilter;
    this.fogTexture.magFilter = THREE.LinearFilter;

    this.minimapCache = document.createElement('canvas');
    this.minimapCacheCtx = this.minimapCache.getContext('2d')!;
  }

  private low = false;
  private reduced = false;
  private lastFog = -1;
  private shakeX = 0;
  private shakeZ = 0;

  public configure(low: boolean, reduced: boolean) {
    this.reduced = reduced;
    if (this.low === low) return;
    this.low = low;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, low ? 1 : 2));
    this.sunLight.shadow.mapSize.setScalar(low ? 1024 : 2048);
    this.sunLight.shadow.dispose();
    this.sunLight.shadow.map = null;
  }

  public dispose(): void {
    this.scene.traverse(obj => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        obj.geometry.dispose();
      }
    });
    this.sunLight.shadow.dispose();
    this.terrainTexture?.dispose();
    this.fogTexture.dispose();
    this.envTexture?.dispose();
    this.renderer.dispose();
  }

  public resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  public getHeightAt(wx: number, wy: number): number {
    if (this.gridW === 0 || this.gridH === 0) return 0;
    const tx = Math.max(0, Math.min(this.gridW - 1, Math.floor(wx)));
    const ty = Math.max(0, Math.min(this.gridH - 1, Math.floor(wy)));
    return this.heightGrid[ty * this.gridW + tx] ?? 0;
  }

  public updateCameraTransform(state: GameState): void {
    const dist = 24 / Math.max(0.45, state.camera.zoom);
    const pitch = state.camera.pitch;
    const yaw = state.camera.yaw;


    const targetX = state.camera.x + this.shakeX;
    const targetZ = state.camera.y + this.shakeZ;
    const targetY = 0.25;

    const horiz = Math.cos(pitch) * dist;
    const vert = Math.sin(pitch) * dist;

    this.camera.position.set(
      targetX + Math.sin(yaw) * horiz,
      targetY + vert,
      targetZ + Math.cos(yaw) * horiz
    );
    this.camera.lookAt(targetX, targetY, targetZ);
    this.camera.updateMatrixWorld();

    // Follow camera with crisp directional shadow frustum
    this.sunLight.position.set(targetX - 18, 28, targetZ - 16);
    this.sunLight.target.position.set(targetX, 0, targetZ);
    this.sunLight.target.updateMatrixWorld();
  }

  public worldToScreen(
    state: GameState,
    canvas: HTMLCanvasElement,
    wx: number,
    wy: number,
    yOffset = 0.5
  ): { x: number; y: number } {
    const v = new THREE.Vector3(wx, this.getHeightAt(wx, wy) + yOffset, wy);
    v.project(this.camera);
    return {
      x: (v.x * 0.5 + 0.5) * canvas.clientWidth,
      y: (-v.y * 0.5 + 0.5) * canvas.clientHeight,
    };
  }

  // Drag on a fixed, unbounded plane. Picking clamps to the map and changes
  // elevation at cliffs, both of which would make the terrain slip or jump.
  public panPoint(state: GameState, canvas: HTMLCanvasElement, sx: number, sy: number) {
    this.setPointerRay(state, canvas, sx, sy);
    this.groundPlane.constant = -0.25;
    return this.raycaster.ray.intersectPlane(this.groundPlane, new THREE.Vector3());
  }

  private setPointerRay(state: GameState, canvas: HTMLCanvasElement, sx: number, sy: number) {
    this.updateCameraTransform(state);
    const ndc = new THREE.Vector2(
      (sx / Math.max(1, canvas.clientWidth)) * 2 - 1,
      -(sy / Math.max(1, canvas.clientHeight)) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
  }

  public screenToWorld(
    state: GameState,
    canvas: HTMLCanvasElement,
    sx: number,
    sy: number
  ): { x: number; y: number } {
    this.setPointerRay(state, canvas, sx, sy);
    const hit = new THREE.Vector3();
    // Refine the projected point against the terrain elevation, including raised rock.
    this.groundPlane.constant = -0.18;
    if (this.raycaster.ray.intersectPlane(this.groundPlane, hit)) {
      this.groundPlane.constant = -this.getHeightAt(hit.x, hit.z);
      this.raycaster.ray.intersectPlane(this.groundPlane, hit);
      return {
        x: Math.max(0.2, Math.min(state.mapWidth - 0.2, hit.x)),
        y: Math.max(0.2, Math.min(state.mapHeight - 0.2, hit.z)),
      };
    }
    return { x: state.camera.x, y: state.camera.y };
  }

  private ensureTerrainBuilt(state: GameState): void {
    const hadDirty = state.terrainDirtyTiles.length > 0;
    this.terrainCanvas.ensureBuilt(state);

    if (this.builtTerrainSeed === state.mission.seed && this.terrainMesh) {
      if (hadDirty && this.terrainTexture) {
        this.terrainTexture.needsUpdate = true;
      }
      return;
    }

    // Clear old scene meshes on mission switch
    if (this.terrainMesh) {
      this.scene.remove(this.terrainMesh);
      this.terrainMesh.geometry.dispose();
    }
    if (this.fogMesh) {
      this.scene.remove(this.fogMesh);
      this.fogMesh.geometry.dispose();
    }
    for (const m of this.buildingMeshes.values()) this.scene.remove(m.group);
    this.buildingMeshes.clear();
    for (const g of this.siteMeshes.values()) this.scene.remove(g);
    this.siteMeshes.clear();
    for (const m of this.unitMeshes.values()) this.scene.remove(m.group);
    this.unitMeshes.clear();
    for (const m of this.wormMeshes.values()) this.scene.remove(m.group);
    this.wormMeshes.clear();
    for (const m of this.projectileMeshes.values()) this.scene.remove(m);
    this.projectileMeshes.clear();

    this.builtTerrainSeed = state.mission.seed;
    const W = state.mapWidth;
    const H = state.mapHeight;
    this.gridW = W;
    this.gridH = H;
    this.heightGrid = new Float32Array(W * H);

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const t = state.tiles[y * W + x];
        this.heightGrid[y * W + x] = terrainElevation(t.terrain, t.elevation);
      }
    }

    // Build sculpted 3D Terrain Mesh (2x2 subdivisions per tile for smooth ridges & mesas!)
    const segX = W * 2;
    const segZ = H * 2;
    const geo = new THREE.PlaneGeometry(W, H, segX, segZ);
    geo.rotateX(-Math.PI * 0.5);
    const pos = geo.attributes.position;

    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i) + W * 0.5;
      const wz = pos.getZ(i) + H * 0.5;
      const gx = Math.max(0, Math.min(W - 1.001, wx - 0.5));
      const gz = Math.max(0, Math.min(H - 1.001, wz - 0.5));
      const x0 = Math.floor(gx);
      const z0 = Math.floor(gz);
      const x1 = Math.min(W - 1, x0 + 1);
      const z1 = Math.min(H - 1, z0 + 1);
      const fx = gx - x0;
      const fz = gz - z0;
      const h00 = this.heightGrid[z0 * W + x0];
      const h10 = this.heightGrid[z0 * W + x1];
      const h01 = this.heightGrid[z1 * W + x0];
      const h11 = this.heightGrid[z1 * W + x1];
      const h = (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
      pos.setY(i, h);
    }
    geo.computeVertexNormals();

    this.terrainTexture = new THREE.CanvasTexture(this.terrainCanvas.canvas);
    this.terrainTexture.colorSpace = THREE.SRGBColorSpace;
    this.terrainTexture.anisotropy = 8;

    const mat = new THREE.MeshStandardMaterial({
      map: this.terrainTexture,
      roughness: 0.9,
      metalness: 0.04,
    });

    this.terrainMesh = new THREE.Mesh(geo, mat);
    this.terrainMesh.position.set(W * 0.5, 0, H * 0.5);
    this.terrainMesh.receiveShadow = true;
    this.scene.add(this.terrainMesh);

    // Smooth 3D Fog of War shroud draped over terrain!
    const fogGeo = geo.clone();
    const fPos = fogGeo.attributes.position;
    for (let i = 0; i < fPos.count; i++) {
      fPos.setY(i, fPos.getY(i) + 0.09);
    }
    const fogMat = new THREE.MeshBasicMaterial({
      map: this.fogTexture,
      transparent: true,
      depthWrite: false,
    });
    this.fogMesh = new THREE.Mesh(fogGeo, fogMat);
    this.fogMesh.position.set(W * 0.5, 0, H * 0.5);
    this.fogMesh.renderOrder = 5;
    this.scene.add(this.fogMesh);
  }

  private updateFogTexture(state: GameState): void {
    const res = 2;
    const fw = state.mapWidth * res;
    const fh = state.mapHeight * res;
    if (this.fogCanvas.width !== fw || this.fogCanvas.height !== fh) {
      this.fogCanvas.width = fw;
      this.fogCanvas.height = fh;
    }

    const fctx = this.fogCtx;
    const img = fctx.createImageData(fw, fh);
    const data = img.data;
    const w = state.mapWidth;
    for (let ty = 0; ty < state.mapHeight; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const tile = state.tiles[ty * w + tx];
        const alpha = tile.visible ? 0 : tile.explored ? 118 : 244;
        for (let oy = 0; oy < res; oy++) {
          for (let ox = 0; ox < res; ox++) {
            const idx = ((ty * res + oy) * fw + (tx * res + ox)) * 4;
            data[idx] = 12;
            data[idx + 1] = 8;
            data[idx + 2] = 5;
            data[idx + 3] = alpha;
          }
        }
      }
    }
    fctx.putImageData(img, 0, 0);

    fctx.save();
    fctx.globalCompositeOperation = 'destination-out';
    const punch = (wx: number, wy: number, radius: number) => {
      const cx = wx * res;
      const cy = wy * res;
      const r = radius * res;
      const g = fctx.createRadialGradient(cx, cy, r * 0.65, cx, cy, r * 1.18);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      fctx.fillStyle = g;
      fctx.beginPath();
      fctx.arc(cx, cy, r * 1.18, 0, Math.PI * 2);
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
    this.fogTexture.needsUpdate = true;
  }

  public render(
    overlayCanvas: HTMLCanvasElement,
    mainCanvas: HTMLCanvasElement,
    state: GameState,
    hoverWorld: { x: number; y: number } | null,
    dragBox: DragBox,
    formationPreview: FormationPreview
  ): void {
    this.ensureTerrainBuilt(state);
    if (state.time - this.lastFog >= 1 / 12) {
      this.updateFogTexture(state);
      this.lastFog = state.time;
    }
    const amplitude = this.reduced || state.paused ? 0 : state.screenShake * 0.08;
    this.shakeX = (Math.random() - 0.5) * amplitude;
    this.shakeZ = (Math.random() - 0.5) * amplitude;
    this.updateCameraTransform(state);

    this.syncBuildings(state);
    this.syncUnits(state);
    this.syncWorms(state);
    this.syncProjectiles(state);
    this.syncParticles(state);
    this.syncTracks(state);
    this.syncTacticalOverlays(state, hoverWorld, formationPreview);

    this.renderer.render(this.scene, this.camera);

    // Crisp screen-space 2D HUD overlay (health bars, spice bars, group numbers, box select, concrete tooltip)
    this.render2DOverlay(overlayCanvas, mainCanvas, state, hoverWorld, dragBox);
  }

  private syncBuildings(state: GameState): void {
    const alive = new Set<number>();
    const spiceRatio = Math.min(1, state.playerEcon.credits / Math.max(1, state.playerEcon.spiceCapacity));

    for (const b of state.buildings) {
      alive.add(b.id);
      let m = this.buildingMeshes.get(b.id);
      if (!m) {
        m = createBuildingMesh3D(b.type, b.house);
        this.scene.add(m.group);
        this.buildingMeshes.set(b.id, m);
      }

      const cx = b.tileX + b.width * 0.5;
      const cz = b.tileY + b.height * 0.5;
      const tile = state.tiles[b.tileY * state.mapWidth + b.tileX];
      m.group.visible = b.team === 'player' || !!tile?.explored;
      m.group.position.set(cx, this.getHeightAt(cx, cz), cz);
      m.selectionRing.visible = b.selected;

      if (m.crane) m.crane.rotation.y = Math.sin(b.animPhase * 1.15) * 0.45 - 0.4;
      if (m.rotors) {
        for (const r of m.rotors) r.rotation.y = b.animPhase * 6.5;
      }
      if (m.radarDish) m.radarDish.rotation.y = b.animPhase * 1.65;
      if (m.turret) m.turret.rotation.y = -b.turretAngle;
      if (m.barrel) m.barrel.position.x = -b.recoil * 0.14;
      if (m.spiceDomes) {
        const s = 0.55 + 0.48 * (b.team === 'player' ? spiceRatio : 0.6);
        for (const d of m.spiceDomes) d.scale.set(1, s, 1);
      }
      if (m.superweaponRing) {
        const ready = b.type === 'palace' && b.superweaponCooldown <= 0;
        m.superweaponRing.visible = ready;
        if (ready) {
          m.superweaponRing.rotation.z = state.time * 2.2;
          const p = 1 + 0.08 * Math.sin(state.time * 5);
          m.superweaponRing.scale.set(p, p, 1);
        }
      }
    }

    for (const [id, m] of this.buildingMeshes) {
      if (!alive.has(id)) {
        this.scene.remove(m.group);
        this.buildingMeshes.delete(id);
      }
    }
  }

  private syncUnits(state: GameState): void {
    const alive = new Set<number>();

    for (const u of state.units) {
      alive.add(u.id);
      let m = this.unitMeshes.get(u.id);
      if (!m || m.house !== u.house) {
        if (m) this.scene.remove(m.group);
        m = createUnitMesh3D(u.type, u.house);
        this.scene.add(m.group);
        this.unitMeshes.set(u.id, m);
      }

      const tile = state.tiles[Math.floor(u.y) * state.mapWidth + Math.floor(u.x)];
      const visible = u.team === 'player' || (!!tile && tile.visible);
      m.group.visible = visible;
      if (!visible) continue;

      const groundY = this.getHeightAt(u.x, u.y);
      m.group.position.set(u.x, groundY, u.y);
      m.chassis.rotation.y = -u.angle;
      if (m.turret) m.turret.rotation.y = -u.turretAngle;
      if (m.barrel) m.barrel.position.x = -u.recoil * 0.12;
      if (m.roller) m.roller.rotation.y = state.time * 4;
      if (m.spicePile) {
        const ratio = u.spiceLoad / (UNITS.harvester.harvesterCapacity ?? 700);
        m.spicePile.scale.y = Math.max(0.05, ratio);
      }
      if (m.soldiers) {
        const moving = Math.hypot(u.vx, u.vy) > 0.25;
        m.soldiers.forEach((s, idx) => {
          s.position.y = moving ? Math.abs(Math.sin(state.time * 12 + idx * 2.1)) * 0.07 : 0;
        });
      }
      m.selectionRing.visible = u.selected;
      m.deviatedRing.visible = u.deviatedTimer > 0;
      if (u.deviatedTimer > 0) {
        const pulse = 1 + Math.sin(state.time * 10) * 0.08;
        m.deviatedRing.scale.setScalar(pulse);
      }
    }

    for (const [id, m] of this.unitMeshes) {
      if (!alive.has(id)) {
        this.scene.remove(m.group);
        this.unitMeshes.delete(id);
      }
    }
  }

  private syncWorms(state: GameState): void {
    const alive = new Set<number>();
    for (const w of state.worms) {
      alive.add(w.id);
      let wm = this.wormMeshes.get(w.id);
      if (!wm) {
        wm = createSandwormMesh3D();
        this.scene.add(wm.group);
        this.wormMeshes.set(w.id, wm);
      }

      const tile = state.tiles[Math.floor(w.y) * state.mapWidth + Math.floor(w.x)];
      const visible = !!tile && tile.visible && !(w.state === 'retreating' && w.emergeProgress <= 0.05);
      wm.group.visible = visible;
      if (!visible) continue;

      const emerging = w.state === 'emerging' || w.emergeProgress > 0.06;
      const fleeing = w.state === 'fleeing';
      const hunting = w.state === 'hunting';
      const waveFreq = fleeing ? 13 : hunting ? 8.5 : 5.5;

      // Interpolate 12 smooth articulated armored body segments along the worm's spine points
      const pts = w.segments;
      const nPts = pts.length;
      const nSegs = wm.segments.length;
      const submergeFactor = emerging ? Math.max(0, 1 - w.emergeProgress * 1.6) : 1;

      for (let i = 0; i < nSegs; i++) {
        const segGroup = wm.segments[i];
        const frac = (i / Math.max(1, nSegs - 1)) * Math.max(0, nPts - 1);
        const idx0 = Math.min(nPts - 1, Math.floor(frac));
        const idx1 = Math.min(nPts - 1, idx0 + 1);
        const localT = frac - idx0;
        const p0 = pts[idx0];
        const p1 = pts[idx1];
        const sx = p0.x + (p1.x - p0.x) * localT;
        const sy = p0.y + (p1.y - p0.y) * localT;

        // Tangent heading along the worm spine (points toward head)
        let yaw = w.angle;
        if (i === 0 && nPts > 1) {
          yaw = Math.atan2(pts[0].y - pts[1].y, pts[0].x - pts[1].x);
        } else if (idx0 > 0) {
          const prev = pts[idx0 - 1];
          yaw = Math.atan2(prev.y - sy, prev.x - sx);
        }

        // Serpentine vertical undulation & lateral thrashing through the sand!
        const gy = this.getHeightAt(sx, sy);
        const breachWave = Math.sin(state.time * waveFreq - i * 0.72);
        const lateralWiggle = Math.cos(state.time * waveFreq * 0.75 - i * 0.65) * (fleeing ? 0.16 : 0.08);
        const px = sx - Math.sin(yaw) * lateralWiggle;
        const py = sy + Math.cos(yaw) * lateralWiggle;
        const depthOffset = fleeing ? -0.14 : hunting ? 0.1 : -0.02;
        const archY = gy + depthOffset + breachWave * (hunting ? 0.22 : 0.14) - (1 - submergeFactor) * 0.55;

        segGroup.visible = submergeFactor > 0.08;
        segGroup.position.set(px, archY, py);
        segGroup.rotation.set(0, -yaw, Math.cos(state.time * waveFreq - i * 0.72) * 0.24);
      }

      // Sand plowing wake around the breaching head
      const headGy = this.getHeightAt(w.x, w.y);
      wm.sandWake.visible = !emerging && w.state !== 'retreating';
      if (wm.sandWake.visible) {
        wm.sandWake.position.set(w.x, headGy, w.y);
        wm.sandWake.rotation.y = -w.angle;
        const wakePulse = 0.92 + Math.sin(state.time * 12) * 0.12;
        wm.sandWake.scale.setScalar(hunting ? wakePulse * 1.15 : wakePulse * 0.85);
      }

      // Erupting Abyssal Crater & Lunging Tri-Lobed Toothed Shai-Hulud Maw!
      wm.craterGroup.visible = emerging;
      wm.mawGroup.visible = emerging;
      if (emerging) {
        const p = Math.max(0, Math.min(1, w.emergeProgress));
        const lungeCurve = Math.sin(Math.min(1, p * 1.05) * Math.PI * 0.72);
        const shudder = Math.sin(state.time * 38) * 0.04;

        wm.craterGroup.position.set(w.x, headGy, w.y);
        wm.craterGroup.scale.setScalar(0.35 + p * 0.85);
        wm.craterGroup.rotation.y = state.time * 0.4;

        wm.mawGroup.position.set(
          w.x + shudder,
          headGy - 1.05 + lungeCurve * 1.35,
          w.y - shudder
        );
        // Lean aggressively forward along strike direction instead of standing like a chimney!
        wm.mawGroup.rotation.order = 'YXZ';
        wm.mawGroup.rotation.y = -w.angle + Math.sin(state.time * 6) * 0.15;
        wm.mawGroup.rotation.z = -0.34 * lungeCurve;
        wm.mawGroup.rotation.x = Math.cos(state.time * 14) * 0.05;

        // 3 Jaw lobes splay WIDE OPEN on ascent, then SNAP VIOLENTLY SHUT onto the prey!
        const jawOpen =
          p < 0.62
            ? -0.45 * Math.sin((p / 0.62) * Math.PI * 0.5)
            : -0.45 + ((p - 0.62) / 0.38) * 0.78;
        for (const hinge of wm.jawLobes) {
          hinge.rotation.z = jawOpen;
        }
        wm.innerTeethRing.rotation.y = state.time * 2.2;
      }
    }

    for (const [id, wm] of this.wormMeshes) {
      if (!alive.has(id)) {
        this.scene.remove(wm.group);
        this.wormMeshes.delete(id);
      }
    }
  }

  private syncProjectiles(state: GameState): void {
    const alive = new Set<number>();
    for (const p of state.projectiles) {
      alive.add(p.id);
      let mesh = this.projectileMeshes.get(p.id);
      if (!mesh) {
        const wDef = WEAPONS[p.weapon];
        let geo: THREE.BufferGeometry;
        if (p.weapon === 'sonic') {
          geo = new THREE.TorusGeometry(0.36, 0.06, 8, 16, Math.PI * 0.9);
        } else if (p.weapon === 'plasma') {
          geo = new THREE.SphereGeometry(0.14, 8, 8);
        } else if (
          p.weapon === 'missile' ||
          p.weapon === 'rocket' ||
          p.weapon === 'quad_rocket' ||
          p.weapon === 'fremen_rocket' ||
          p.weapon === 'turret_rocket' ||
          p.weapon === 'deviator_gas'
        ) {
          geo = new THREE.CylinderGeometry(0.04, 0.06, 0.34, 6);
          geo.rotateZ(Math.PI * 0.5);
        } else {
          geo = new THREE.SphereGeometry(0.075, 6, 6);
        }
        const mat = new THREE.MeshBasicMaterial({ color: wDef.color });
        mesh = new THREE.Mesh(geo, mat);
        this.scene.add(mesh);
        this.projectileMeshes.set(p.id, mesh);
      }

      const gy = this.getHeightAt(p.x, p.y);
      // Gentle parabolic arc for missiles/cannons!
      const prog = Math.min(1, p.age / Math.max(0.01, p.maxAge));
      const arc = p.weapon === 'missile' || p.weapon === 'turret_rocket' ? Math.sin(prog * Math.PI) * 1.4 : 0.45;
      mesh.position.set(p.x, gy + 0.48 + arc, p.y);
      mesh.rotation.y = -Math.atan2(p.vy, p.vx);
    }

    for (const [id, m] of this.projectileMeshes) {
      if (!alive.has(id)) {
        this.scene.remove(m);
        m.geometry.dispose();
        this.projectileMeshes.delete(id);
      }
    }
  }

  private syncTracks(state: GameState) {
    let count = 0;
    for (let i = state.decals.length - 1; i >= 0 && count < (this.low ? 24 : 96); i--) {
      const d = state.decals[i];
      if (d.kind !== 'track' || !state.tiles[Math.floor(d.y)*state.mapWidth + Math.floor(d.x)]?.visible) continue;
      let mesh = this.decalMeshes[count];
      if (!mesh) {
        const geo = new THREE.BufferGeometry();
        const vertices: number[] = [];
        for (const side of [-.35, .35]) {
          for (let n = -2; n <= 2; n++) {
            const x = n * .12;
            const a = side - .1, b = side + .1;
            vertices.push(x,0,a, x,0,b, x+.08,0,b, x,0,a, x+.08,0,b, x+.08,0,a);
          }
        }
        geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
        mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({color:0x602f0d, transparent:true, depthWrite:false}));
        this.decalMeshes.push(mesh);
        this.scene.add(mesh);
      }
      mesh.visible = true;
      mesh.position.set(d.x,this.getHeightAt(d.x,d.y)+.035,d.y);
      mesh.rotation.y = -d.angle;
      mesh.scale.z = d.size;
      (mesh.material as THREE.MeshBasicMaterial).opacity = .32*(1-d.age/d.maxAge);
      count++;
    }
    for (let i = count; i < this.decalMeshes.length; i++) this.decalMeshes[i].visible = false;
  }

  private syncParticles(state: GameState): void {
    // Reuse a lightweight pool of 3D spheres for explosions, smoke, sparks, dust & sonic pulses
    const maxP = Math.min(this.low ? 60 : 180, state.particles.length);
    while (this.particlePool.length < maxP) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(0.5, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xffaa44, transparent: true, opacity: 0.9 })
      );
      m.visible = false;
      this.scene.add(m);
      this.particlePool.push(m);
    }

    let brightestExplosion: { x: number; y: number; z: number; power: number } | null = null;

    for (let i = 0; i < this.particlePool.length; i++) {
      const mesh = this.particlePool[i];
      if (i >= maxP) {
        mesh.visible = false;
        continue;
      }
      const p = state.particles[state.particles.length - 1 - i];
      const t = p.age / p.maxAge;
      const r = (p.size + (p.maxSize - p.size) * t) * 0.65;
      const gy = this.getHeightAt(p.x, p.y);
      const lift = p.kind === 'smoke' ? t * 1.8 : p.kind === 'explosion' ? t * 0.9 : 0.25;

      mesh.visible = true;
      mesh.position.set(p.x, gy + 0.28 + lift, p.y);
      mesh.scale.set(r, p.kind === 'ring' || p.kind === 'worm_sand' ? r * 0.15 : r, r);
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.color.set(p.color);
      mat.opacity = Math.max(0, p.alpha * (1 - t));

      if (p.kind === 'explosion' && t < 0.35 && (!brightestExplosion || r > brightestExplosion.power)) {
        brightestExplosion = { x: p.x, y: gy + 1.2, z: p.y, power: r };
      }
    }

    if (brightestExplosion && !this.reduced) {
      this.flashLight.position.set(brightestExplosion.x, brightestExplosion.y, brightestExplosion.z);
      this.flashLight.intensity = Math.min(8, brightestExplosion.power * 6);
    } else {
      this.flashLight.intensity *= 0.8;
    }
  }

  // Keep the high-water mark of each overlay pool, hide unused objects between frames.
  private overlayMesh(group: THREE.Group, index: number, geometry: () => THREE.BufferGeometry) {
    let mesh = group.children[index] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    if (!mesh) {
      mesh = new THREE.Mesh(geometry(), new THREE.MeshBasicMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      }));
      mesh.rotation.x = -Math.PI / 2;
      group.add(mesh);
    }
    mesh.visible = true;
    return mesh;
  }

  private orderLine(index: number, points: THREE.Vector3[], color: number) {
    let line = this.orderLinesGroup.children[index] as THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
    if (!line) {
      line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({transparent:true,opacity:.8}));
      this.orderLinesGroup.add(line);
    }
    if ((line.geometry.attributes.position?.count ?? 0) < points.length) {
      line.geometry.dispose();
      line.geometry = new THREE.BufferGeometry().setFromPoints(points);
    } else {
      const positions = line.geometry.attributes.position;
      points.forEach((v, i) => positions.setXYZ(i, v.x, v.y, v.z));
      positions.needsUpdate = true;
    }
    line.geometry.setDrawRange(0, points.length);
    line.frustumCulled = false;
    line.visible = true;
    line.material.color.setHex(color);
  }

  private syncTacticalOverlays(
    state: GameState,
    hoverWorld: { x: number; y: number } | null,
    formationPreview: FormationPreview
  ): void {
    // 1. 3D Holographic Building Placement Ghost!
    for (const group of [this.scaffolding, this.ghostFootprintGroup, this.formationGroup, this.orderLinesGroup, this.markerGroup]) {
      for (const child of group.children) child.visible = false;
    }
    let footprint = 0;
    let beam = 0;
    const activeSites = new Set<number>();
    const allSites: Array<{ site: typeof state.playerEcon.buildingQueue[number]; team: Team; house: HouseId }> = [
      ...state.playerEcon.buildingQueue.map((site) => ({ site, team: 'player' as Team, house: state.playerHouse as HouseId })),
      ...state.enemyFactions.flatMap((fac) =>
        fac.econ.buildingQueue.map((site) => ({ site, team: fac.team as Team, house: fac.house }))
      ),
    ];
    for (const { site, team, house } of allSites) {
      if (team !== 'player') {
        const tile = state.tiles[site.tileY * state.mapWidth + site.tileX];
        if (!tile || !tile.explored) continue;
      }
      activeSites.add(site.id);
      const { width, height, isSlab } = BUILDINGS[site.type];
      const cx = site.tileX + width / 2, cz = site.tileY + height / 2;
      const base = this.getHeightAt(cx, cz) + .06;
      const color =
        team !== 'player' ? 0xff6b4a : state.selectedSiteId === site.id ? 0x7affae : 0xffbd54;
      const frame = (x: number, y: number, z: number, w: number, h: number, d: number, tint: number) => {
        const part = this.overlayMesh(this.scaffolding, beam++, () => new THREE.BoxGeometry());
        part.rotation.x = 0;
        part.scale.set(w, h, d);
        part.position.set(x, base + y, z);
        part.material.color.setHex(tint);
        part.material.opacity = .92;
      };
      const rise = isSlab ? .06 : .14 + .95 * site.progress;
      if (isSlab) {
        frame(cx, rise / 2, cz, width - .12, rise, height - .12, 0x696763);
      } else {
        let preview = this.siteMeshes.get(site.id);
        if (!preview) {
          preview = createBuildingMesh3D(site.type, house).group;
          this.scene.add(preview);
          this.siteMeshes.set(site.id, preview);
        }
        const buildScale = Math.max(0.14, 0.14 + 0.86 * site.progress);
        preview.visible = true;
        preview.position.set(cx, base - 0.04, cz);
        preview.scale.set(1, buildScale, 1);
      }
      for (const side of [-1, 1]) {
        const x = cx + side * (width / 2 - .06), z = cz + side * (height / 2 - .06);
        frame(cx, rise, z, width, .045, .055, color);
        frame(x, rise, cz, .055, .045, height, color);
        if (!isSlab) for (const end of [-1, 1]) {
          frame(x, rise / 2 + .12, cz + end * (height / 2 - .06), .07, rise + .28, .07, color);
        }
      }
      if (site.activeWorkers && !isSlab) {
        const scan = this.reduced ? .5 : .5 + .45 * Math.sin(state.time * 4);
        frame(cx, rise + .02, site.tileY + scan * height, width - .16, .035, .05, 0xffe6a3);
      }
    }
    for (const [id, preview] of this.siteMeshes) {
      if (!activeSites.has(id)) {
        this.scene.remove(preview);
        this.siteMeshes.delete(id);
      }
    }
    if (state.placingBuilding && hoverWorld) {
      const bType = state.placingBuilding;
      const def = BUILDINGS[bType];
      const tx = Math.floor(hoverWorld.x - def.width * 0.5 + 0.5);
      const ty = Math.floor(hoverWorld.y - def.height * 0.5 + 0.5);
      const placement = checkPlacement(state, bType, tx, ty, 'player');

      for (let y = ty; y < ty + def.height; y++) {
        for (let x = tx; x < tx + def.width; x++) {
          const tile =
            x >= 0 && y >= 0 && x < state.mapWidth && y < state.mapHeight
              ? state.tiles[y * state.mapWidth + x]
              : null;
          const tileOk =
            !placement.blocked.has(y * state.mapWidth + x) &&
            tile &&
            tile.buildingId === null &&
            (def.isSlab ? tile.terrain === 'rock' : tile.terrain === 'rock' || tile.terrain === 'concrete');
          const hasConcrete = tile?.terrain === 'concrete';
          const color = tileOk ? (hasConcrete || def.isSlab ? 0x52ff84 : 0xffd859) : 0xff4545;
          const pad = this.overlayMesh(this.ghostFootprintGroup, footprint++, () => new THREE.PlaneGeometry(.94, .94));
          pad.material.color.setHex(color);
          pad.material.opacity = tileOk ? .46 : .84;
          pad.position.set(x + 0.5, this.getHeightAt(x + 0.5, y + 0.5) + 0.14, y + 0.5);

        }
      }

      if (!def.isSlab) {
        if (this.ghostType !== bType) {
          if (this.ghostGroup) {
            this.scene.remove(this.ghostGroup);
            this.ghostGroup.traverse(obj => {
              if (obj instanceof THREE.Mesh) {
                obj.geometry.dispose();
                obj.material.dispose();
              }
            });
          }
          const built = createBuildingMesh3D(bType, state.playerHouse);
          built.group.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              const mesh = obj as THREE.Mesh;
              const clone = (mesh.material as THREE.Material).clone() as THREE.MeshStandardMaterial;
              clone.transparent = true;
              clone.opacity = 0.55;
              mesh.material = clone;
              mesh.castShadow = false;
            }
          });
          this.ghostGroup = built.group;
          this.ghostType = bType;
          this.scene.add(this.ghostGroup);
        }
        if (this.ghostGroup) {
          const cx = tx + def.width * 0.5;
          const cz = ty + def.height * 0.5;
          this.ghostGroup.visible = true;
          this.ghostGroup.position.set(cx, this.getHeightAt(cx, cz) + 0.05, cz);
        }
      } else if (this.ghostGroup) {
        this.ghostGroup.visible = false;
      }
    } else if (this.ghostGroup) {
      this.ghostGroup.visible = false;
    }

    // 2. Superweapon target ring
    if (state.superweaponTargetMode && hoverWorld) {
      this.superweaponRing.visible = true;
      this.superweaponRing.position.set(
        hoverWorld.x,
        this.getHeightAt(hoverWorld.x, hoverWorld.y) + 0.18,
        hoverWorld.y
      );
    } else {
      this.superweaponRing.visible = false;
    }

    // 3. 3D Right-Click-Drag Formation Preview Slots
    if (formationPreview.active) {
      formationPreview.slots.forEach((s, i) => {
        const ring = this.overlayMesh(this.formationGroup, i, () => new THREE.RingGeometry(.28,.38,18));
        ring.material.color.setHex(0x7dff97);
        ring.position.set(s.x, this.getHeightAt(s.x,s.y)+.14, s.y);
      });
    }

    // 4. 3D Order Lines & Waypoints for selected units + Rally Point
    let line = 0;
    for (const u of state.units) {
      if (!u.selected || u.team !== 'player') continue;
      if (u.order === 'build' || u.order === 'move' || u.order === 'attack_move' || u.order === 'harvest' || u.order === 'return_spice') {
        const pts: THREE.Vector3[] = [
          new THREE.Vector3(u.x, this.getHeightAt(u.x, u.y) + 0.16, u.y),
          new THREE.Vector3(u.targetX, this.getHeightAt(u.targetX, u.targetY) + 0.16, u.targetY),
        ];
        for (const wp of u.waypoints) {
          pts.push(new THREE.Vector3(wp.x, this.getHeightAt(wp.x, wp.y) + 0.16, wp.y));
        }
        const col =
          u.order === 'attack_move' ? 0xff6258 : u.order === 'harvest' || u.order === 'return_spice' ? 0xffb840 : 0x6dff8c;
        this.orderLine(line++, pts, col);
      }
    }
    for (const b of state.buildings) {
      if (b.selected && b.team === 'player' && BUILDINGS[b.type].canRally) {
        const bx = b.tileX + b.width * 0.5;
        const bz = b.tileY + b.height * 0.5;
        const pts = [
          new THREE.Vector3(bx, this.getHeightAt(bx, bz) + 0.3, bz),
          new THREE.Vector3(b.rallyX, this.getHeightAt(b.rallyX, b.rallyY) + 0.16, b.rallyY),
        ];
        this.orderLine(line++, pts, 0x6dff84);
      }
    }

    // 5. Command Pulse Markers on Terrain
    let marker = 0;
    for (const m of state.markers) {
      const t = m.age / m.maxAge;
      const r = 0.25 + (1 - t) * 0.55;
      const col = m.kind === 'attack' ? 0xff4d4d : m.kind === 'superweapon' ? 0xffd84d : 0x6dff84;
      const ring = this.overlayMesh(this.markerGroup, marker++, () => new THREE.RingGeometry(.88,1,24));
      ring.scale.setScalar(r);
      ring.material.color.setHex(col);
      ring.material.opacity = 1 - t;
      ring.position.set(m.x, this.getHeightAt(m.x, m.y) + 0.15, m.y);

    }
  }

  private render2DOverlay(
    overlayCanvas: HTMLCanvasElement,
    mainCanvas: HTMLCanvasElement,
    state: GameState,
    hoverWorld: { x: number; y: number } | null,
    dragBox: DragBox
  ): void {
    const ctx = overlayCanvas.getContext('2d')!;
    const w = overlayCanvas.width;
    const h = overlayCanvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = 'bold 12px system-ui';
    for (const site of state.playerEcon.buildingQueue) {
      const def = BUILDINGS[site.type];
      const p = this.worldToScreen(state, mainCanvas, site.tileX + def.width / 2, site.tileY + def.height / 2, .5 + site.progress);
      const label = site.activeWorkers ? Math.floor(site.progress * 100) + ' %' : siteStatus(state, site);
      const width = Math.ceil(ctx.measureText(label).width) + 16;
      ctx.fillStyle = '#111619ee';
      ctx.fillRect(p.x - width / 2, p.y - 20, width, 22);
      ctx.fillStyle = site.id === state.selectedSiteId ? '#82ffb1' : '#ffda84';
      ctx.fillText(label, p.x, p.y - 6);
      ctx.fillRect(p.x - width / 2, p.y - 1, width * site.progress, 3);
    }
    ctx.restore();

    // Health bars for damaged / selected buildings
    for (const b of state.buildings) {
      if (!b.selected && b.hp >= b.maxHp) continue;
      const tile = state.tiles[b.tileY * state.mapWidth + b.tileX];
      if (b.team !== 'player' && (!tile || !tile.explored)) continue;
      const cx = b.tileX + b.width * 0.5;
      const cz = b.tileY + b.height * 0.5;
      const p = this.worldToScreen(state, mainCanvas, cx, cz, 1.35);
      if (p.x < -60 || p.x > w + 60 || p.y < -40 || p.y > h + 40) continue;
      const bw = Math.max(36, b.width * 24 * state.camera.zoom);
      drawHealthBar(ctx, p.x - bw * 0.5, p.y, bw, 5, b.hp / b.maxHp);
      if (b.repairing) {
        ctx.fillStyle = '#6cf4ff';
        ctx.font = 'bold 13px monospace';
        ctx.fillText('+', p.x + bw * 0.5 + 4, p.y + 6);
      }
    }

    // Health bars for visible sandworms when damaged or actively hunting/fleeing
    for (const worm of state.worms) {
      if (worm.hp <= 0 || (worm.state === 'retreating' && worm.emergeProgress <= 0.05)) continue;
      const tile = state.tiles[Math.floor(worm.y) * state.mapWidth + Math.floor(worm.x)];
      if (!tile || !tile.visible) continue;
      const p = this.worldToScreen(state, mainCanvas, worm.x, worm.y, 1.25);
      if (p.x < -50 || p.x > w + 50 || p.y < -40 || p.y > h + 40) continue;
      if (worm.hp < worm.maxHp || worm.state === 'hunting' || worm.state === 'emerging' || worm.state === 'fleeing') {
        drawHealthBar(ctx, p.x - 24, p.y, 48, 5, worm.hp / worm.maxHp);
      }
    }

    // Health bars, spice load bars & control group badges for units
    for (const u of state.units) {
      const tile = state.tiles[Math.floor(u.y) * state.mapWidth + Math.floor(u.x)];
      if (u.team !== 'player' && (!tile || !tile.visible)) continue;
      if (u.team !== 'player') {
        const pos = this.worldToScreen(state, mainCanvas,u.x,u.y,1.12);
        ctx.beginPath();
        ctx.moveTo(pos.x-5,pos.y-4);
        ctx.lineTo(pos.x+5,pos.y-4);
        ctx.lineTo(pos.x,pos.y+2);
        ctx.closePath();
        ctx.strokeStyle = '#1b1414';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = HOUSES[u.house]?.colorLight ?? '#ff836a';
        ctx.fill();
      }
      if (state.camera.zoom < 0.79) {
        const pos = this.worldToScreen(state, mainCanvas, u.x, u.y, 0.5);
        const symbol = u.type === 'harvester' ? '◆' : UNITS[u.type].isInfantry ? '▲' : '■';
        ctx.font = 'bold 13px system-ui';
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#101519';
        ctx.fillStyle = u.team !== 'player' ? (HOUSES[u.house]?.colorLight ?? '#ff8573') : u.selected ? '#98ffbb' : '#f8ebc4';
        ctx.strokeText(symbol, pos.x - 6, pos.y + 5);
        ctx.fillText(symbol, pos.x - 6, pos.y + 5);
      }
      if (!u.selected && u.hp >= u.maxHp && u.spiceLoad <= 0 && u.deviatedTimer <= 0) continue;
      const p = this.worldToScreen(state, mainCanvas, u.x, u.y, 0.92);
      if (p.x < -40 || p.x > w + 40 || p.y < -40 || p.y > h + 40) continue;
      const bw = UNITS[u.type].isInfantry ? 24 : 34;
      if (u.selected || u.hp < u.maxHp || u.deviatedTimer > 0) {
        drawHealthBar(ctx, p.x - bw * 0.5, p.y, bw, 4, u.hp / u.maxHp);
      }
      if (u.deviatedTimer > 0) {
        const ratio = Math.min(1, u.deviatedTimer / (WEAPONS.deviator_gas.deviateDuration ?? 11));
        ctx.fillStyle = 'rgba(10, 20, 12, 0.85)';
        ctx.fillRect(p.x - bw * 0.5, p.y + 6, bw, 3.5);
        ctx.fillStyle = '#5cff7a';
        ctx.fillRect(p.x - bw * 0.5, p.y + 6, bw * ratio, 3.5);
      }
      if (u.type === 'harvester' && u.spiceLoad > 0) {
        const ratio = u.spiceLoad / (UNITS.harvester.harvesterCapacity ?? 700);
        ctx.fillStyle = 'rgba(16, 11, 7, 0.85)';
        ctx.fillRect(p.x - bw * 0.5, p.y + 6, bw, 3.5);
        ctx.fillStyle = '#ff922b';
        ctx.fillRect(p.x - bw * 0.5, p.y + 6, bw * ratio, 3.5);
      }
      if (u.selected && u.controlGroup !== null) {
        ctx.fillStyle = 'rgba(14, 12, 10, 0.9)';
        ctx.fillRect(p.x + bw * 0.5 + 3, p.y - 4, 14, 14);
        ctx.strokeStyle = '#ffd859';
        ctx.lineWidth = 1;
        ctx.strokeRect(p.x + bw * 0.5 + 3, p.y - 4, 14, 14);
        ctx.fillStyle = '#ffd859';
        ctx.font = 'bold 10px monospace';
        ctx.fillText(String(u.controlGroup), p.x + bw * 0.5 + 6.5, p.y + 6.5);
      }
    }

    if (state.placingBuilding && hoverWorld) {
      const type = state.placingBuilding;
      const def = BUILDINGS[type];
      const tx = Math.floor(hoverWorld.x - def.width * 0.5 + 0.5);
      const ty = Math.floor(hoverWorld.y - def.height * 0.5 + 0.5);
      const { reason } = checkPlacement(state, type, tx, ty, 'player');
      const warning = reason || (state.playerEcon.credits < def.cost ? 'Nedostatek kreditů' : '');
      let label = warning || (def.isSlab ? 'Položit beton' : '');
      if (!warning && !def.isSlab) {
        let count = 0;
        for (let y = ty; y < ty + def.height; y++) {
          for (let x = tx; x < tx + def.width; x++) {
            if (state.tiles[y * state.mapWidth + x]?.terrain === 'concrete') count++;
          }
        }
        const ratio = count / (def.width * def.height);
        label = `Beton ${Math.round(ratio * 100)} % · ${Math.round(def.hp * (0.5 + ratio / 2))} / ${def.hp} HP`;
      }
      if (label) {
        const p = this.worldToScreen(state, mainCanvas, tx + def.width / 2, ty, 1.3);
        ctx.font = 'bold 13px system-ui';
        const width = Math.ceil(ctx.measureText(label).width) + 22;
        const x = Math.max(2, Math.min(w - width - 2, p.x - width / 2));
        const y = Math.max(2, Math.min(h - 30, p.y - 28));
        ctx.fillStyle = '#111619f2';
        ctx.fillRect(x, y, width, 28);
        ctx.fillStyle = warning ? '#ffa18d' : '#ffe094';
        ctx.fillText(label, x + 11, y + 19);
      }
    }

    // Screen-space Multi-Unit Box Select Rectangle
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

    if (!state.playerEcon.hasRadar) return;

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

    ctx.strokeStyle = '#ffcb67';
    for (const site of state.playerEcon.buildingQueue) {
      const def = BUILDINGS[site.type];
      ctx.strokeRect(site.tileX * sx, site.tileY * sy, def.width * sx, def.height * sy);
    }
    for (const w of state.worms) {
      if (w.state === 'hunting' || w.state === 'emerging' || w.state === 'fleeing') {
        ctx.fillStyle = this.reduced || Math.floor(state.time * 6) % 2 === 0 ? '#ffffff' : '#ff3b3b';
        ctx.fillRect(w.x * sx - 2.5, w.y * sy - 2.5, 5, 5);
      }
    }

    // Accurate 3D camera frustum trapezoid projected onto minimap!
    const corners = [
      this.screenToWorld(state, mainCanvas, 0, 0),
      this.screenToWorld(state, mainCanvas, mainCanvas.clientWidth, 0),
      this.screenToWorld(state, mainCanvas, mainCanvas.clientWidth, mainCanvas.clientHeight),
      this.screenToWorld(state, mainCanvas, 0, mainCanvas.clientHeight),
    ];
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(corners[0].x * sx, corners[0].y * sy);
    for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].x * sx, corners[i].y * sy);
    ctx.closePath();
    ctx.stroke();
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
