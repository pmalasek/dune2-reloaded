import * as THREE from 'three';
import { BUILDINGS, HOUSES } from '../data/definitions';
import { BuildingType, HouseId, UnitType } from '../types';
import { getBuildingMaterials } from './materials3d';

export interface BuildingMesh3D {
  group: THREE.Group;
  turret?: THREE.Group;
  barrel?: THREE.Object3D;
  crane?: THREE.Object3D;
  rotors?: THREE.Object3D[];
  radarDish?: THREE.Object3D;
  spiceDomes?: THREE.Mesh[];
  superweaponRing?: THREE.Object3D;
  beacons?: THREE.Mesh[];
  selectionRing: THREE.LineLoop;
}

export interface UnitMesh3D {
  house: HouseId;
  group: THREE.Group;
  chassis: THREE.Group;
  turret?: THREE.Group;
  barrel?: THREE.Object3D;
  roller?: THREE.Object3D;
  spicePile?: THREE.Mesh;
  soldiers?: THREE.Object3D[];
  selectionRing: THREE.Mesh;
  deviatedRing: THREE.Mesh;
}

export interface SandwormMesh3D {
  group: THREE.Group;
  segments: THREE.Group[];
  sandWake: THREE.Group;
  craterGroup: THREE.Group;
  mawGroup: THREE.Group;
  jawLobes: THREE.Group[];
  innerTeethRing: THREE.Group;
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();

function getMat(
  color: string | number,
  roughness = 0.6,
  metalness = 0.25,
  emissive?: string | number,
  emissiveIntensity = 0
): THREE.MeshStandardMaterial {
  const key = `${color}_${roughness}_${metalness}_${emissive ?? ''}_${emissiveIntensity}`;
  const hit = matCache.get(key);
  if (hit) return hit;
  const m = new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive: emissive !== undefined ? new THREE.Color(emissive) : new THREE.Color(0x000000),
    emissiveIntensity,
  });
  matCache.set(key, m);
  return m;
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  cast = true
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addCyl(
  parent: THREE.Object3D,
  rt: number,
  rb: number,
  h: number,
  segs: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  cast = true
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segs), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

// Brutalist Dune Trapezoidal Monolith (battered inward-sloping walls on all 4 sides!)
function addMonolith(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  taper: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  cast = true
): THREE.Mesh {
  const s = Math.SQRT1_2;
  const geo = new THREE.CylinderGeometry(taper * s, s, h, 4, 1);
  geo.rotateY(Math.PI * 0.25);
  geo.scale(w, 1, d);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

// Angled Brutalist Buttress Pier bracing corners & walls
function addButtress(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material
): THREE.Mesh {
  return addMonolith(parent, w, h, d, 0.58, x, y, z, mat);
}

// Horizontal pipe with collar flanges
function addPipeH(
  parent: THREE.Object3D,
  length: number,
  radius: number,
  x: number,
  y: number,
  z: number,
  axis: 'x' | 'z',
  mat: THREE.Material,
  collarMat: THREE.Material
): void {
  const pipe = addCyl(parent, radius, radius, length, 10, x, y, z, mat);
  if (axis === 'x') pipe.rotation.z = Math.PI * 0.5;
  else pipe.rotation.x = Math.PI * 0.5;
  for (const off of [-length * 0.3, length * 0.3]) {
    const cx = axis === 'x' ? x + off : x;
    const cz = axis === 'z' ? z + off : z;
    const c = addCyl(parent, radius * 1.32, radius * 1.32, 0.07, 10, cx, y, cz, collarMat, false);
    if (axis === 'x') c.rotation.z = Math.PI * 0.5;
    else c.rotation.x = Math.PI * 0.5;
  }
}

// Sculpted Dome encased in structural steel meridian ribs
function addRibbedDome(
  parent: THREE.Object3D,
  radius: number,
  x: number,
  y: number,
  z: number,
  domeMat: THREE.Material,
  ribMat: THREE.Material
): THREE.Mesh {
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
    domeMat
  );
  dome.position.set(x, y, z);
  dome.castShadow = true;
  dome.receiveShadow = true;
  parent.add(dome);

  for (let i = 0; i < 4; i++) {
    const arch = new THREE.Mesh(
      new THREE.TorusGeometry(radius + 0.015, 0.022, 6, 16, Math.PI),
      ribMat
    );
    arch.position.set(x, y, z);
    arch.rotation.y = (i * Math.PI) / 4;
    parent.add(arch);
  }
  return dome;
}

function createSelectionRect(w: number, d: number, color = 0x6dff84): THREE.LineLoop {
  const hw = w * 0.5 + 0.08;
  const hd = d * 0.5 + 0.08;
  const pts = [
    new THREE.Vector3(-hw, 0.06, -hd),
    new THREE.Vector3(hw, 0.06, -hd),
    new THREE.Vector3(hw, 0.06, hd),
    new THREE.Vector3(-hw, 0.06, hd),
  ];
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({ color });
  const loop = new THREE.LineLoop(geo, mat);
  loop.visible = false;
  return loop;
}

export function createBuildingMesh3D(type: BuildingType, house: HouseId): BuildingMesh3D {
  const def = BUILDINGS[type];
  const W = def.width;
  const D = def.height;
  const group = new THREE.Group();
  const M = getBuildingMaterials(house);

  // Common brutalist stepped sandstone foundation plinth
  addMonolith(group, W - 0.04, 0.16, D - 0.04, 0.94, 0, 0.08, 0, M.sandstoneDark, false);
  // Subtle recessed shadow border trim
  addBox(group, W - 0.16, 0.04, D - 0.16, 0, 0.17, 0, M.darkSteel, false);

  const result: BuildingMesh3D = {
    group,
    selectionRing: createSelectionRect(W, D),
  };
  group.add(result.selectionRing);

  if (type === 'conyard') {
    // Brutalist Arrakeen Command & Fabrication Monolith
    addMonolith(group, 1.78, 0.36, 1.72, 0.88, 0, 0.34, 0, M.sandstone);
    // 4 Angled Corner Buttresses
    for (const [bx, bz] of [
      [-0.78, -0.74],
      [0.78, -0.74],
      [-0.78, 0.74],
      [0.78, 0.74],
    ]) {
      addButtress(group, 0.24, 0.46, 0.24, bx, 0.38, bz, M.sandstoneDark);
    }

    // NW Stepped Armored Command Bastion (battered House composite monolith)
    addMonolith(group, 1.0, 0.62, 1.0, 0.76, -0.34, 0.76, -0.32, M.houseMain);
    addMonolith(group, 0.74, 0.18, 0.74, 0.84, -0.34, 1.14, -0.32, M.steel);
    // Recessed lit panoramic bridge windows (south & east faces)
    addBox(group, 0.62, 0.15, 0.06, -0.34, 0.82, 0.13, M.windowCyan, false);
    addBox(group, 0.06, 0.15, 0.56, 0.12, 0.82, -0.32, M.windowCyan, false);
    // Rooftop ventilation louvers & telemetry antenna mast
    addBox(group, 0.5, 0.08, 0.42, -0.34, 1.25, -0.32, M.vent, false);
    addCyl(group, 0.018, 0.042, 0.64, 6, -0.68, 1.44, -0.62, M.steel);
    addBox(group, 0.18, 0.02, 0.04, -0.62, 1.66, -0.62, M.steel, false);

    // Industrial fabrication apron with weathered hazard chevrons
    addBox(group, 1.42, 0.05, 0.34, 0, 0.21, 0.68, M.hazard, false);
    // Side pressurized conduit tanks
    addPipeH(group, 0.72, 0.08, 0.46, 0.56, 0.36, 'x', M.copper, M.darkSteel);
    addPipeH(group, 0.72, 0.08, 0.46, 0.56, 0.54, 'x', M.steel, M.darkSteel);

    // Articulated Heavy Lattice-Truss 3D Gantry Crane
    const crane = new THREE.Group();
    crane.position.set(0.44, 0.52, -0.22);
    addMonolith(crane, 0.38, 0.52, 0.38, 0.72, 0, 0.26, 0, M.darkSteel);
    addCyl(crane, 0.16, 0.2, 0.14, 10, 0, 0.56, 0, M.steel);
    // Dual-chord steel lattice crane jib
    addBox(crane, 1.28, 0.05, 0.18, 0.34, 0.64, 0, M.gold);
    addBox(crane, 1.18, 0.05, 0.12, 0.32, 0.76, 0, M.darkSteel);
    for (let x = -0.15; x <= 0.85; x += 0.2) {
      addBox(crane, 0.035, 0.14, 0.16, x, 0.7, 0, M.gold, false);
    }
    // Counterweight + hanging steel hoist hook
    addBox(crane, 0.32, 0.24, 0.28, -0.26, 0.68, 0, M.houseDark);
    addCyl(crane, 0.015, 0.015, 0.26, 6, 0.86, 0.5, 0, M.steel, false);
    addBox(crane, 0.1, 0.07, 0.1, 0.86, 0.35, 0, M.hazard, false);
    const beacon = addCyl(crane, 0.045, 0.045, 0.08, 8, 0.94, 0.82, 0, M.redBeacon, false);
    group.add(crane);
    result.crane = crane;
    result.beacons = [beacon];
  } else if (type === 'windtrap') {
    // Iconic Villeneuve-Dune Swept Desert Wind-Catcher Monoliths!
    addMonolith(group, 1.78, 0.38, 1.78, 0.88, 0, 0.34, 0, M.sandstone);

    // Swept brutalist twin air-scoop towers angled toward the desert wind (north side)
    for (const ox of [-0.44, 0.44]) {
      const scoop = new THREE.Group();
      scoop.position.set(ox, 0.46, -0.44);
      addMonolith(scoop, 0.76, 0.82, 0.74, 0.64, 0, 0.4, 0, M.houseMain);
      // Angled monolithic cowl hood leaning forward
      const hood = addMonolith(scoop, 0.68, 0.34, 0.62, 0.72, 0, 0.86, 0.08, M.sandstone);
      hood.rotation.x = 0.22;
      // Dark intake louver face catching Arrakis winds
      addBox(scoop, 0.54, 0.46, 0.08, 0, 0.46, -0.32, M.vent, false);
      // House accent crest stripe
      addBox(scoop, 0.58, 0.07, 0.52, 0, 0.98, 0.08, M.houseAccent);
      group.add(scoop);
    }

    // Twin Deep Armored Turbine Condenser Wells with 6-blade spinning steel rotors
    const rotors: THREE.Object3D[] = [];
    for (const ox of [-0.44, 0.44]) {
      addCyl(group, 0.38, 0.44, 0.36, 12, ox, 0.54, 0.32, M.darkSteel);
      addCyl(group, 0.32, 0.32, 0.06, 12, ox, 0.71, 0.32, M.steel, false);
      addCyl(group, 0.27, 0.27, 0.1, 12, ox, 0.68, 0.32, M.windowCyan, false);

      const rotor = new THREE.Group();
      rotor.position.set(ox, 0.75, 0.32);
      for (let b = 0; b < 3; b++) {
        const blade = addBox(rotor, 0.52, 0.025, 0.085, 0, 0, 0, M.steel);
        blade.rotation.y = (b * Math.PI) / 3;
        blade.rotation.x = 0.25;
      }
      addCyl(rotor, 0.075, 0.085, 0.1, 8, 0, 0.02, 0, M.copper);
      group.add(rotor);
      rotors.push(rotor);
    }
    // Connecting condenser heat-exchanger pipe
    addPipeH(group, 0.88, 0.06, 0, 0.56, 0.76, 'x', M.copper, M.darkSteel);
    result.rotors = rotors;
  } else if (type === 'refinery') {
    // Monumental Brutalist Spice Processing & Smelting Complex!
    addMonolith(group, 2.86, 0.22, 1.84, 0.94, 0, 0.24, 0, M.sandstoneDark);

    // Left Tiered Smelter Fortress (battered brutalist monolith + angled buttresses)
    addMonolith(group, 1.32, 0.76, 1.66, 0.84, -0.78, 0.66, 0, M.sandstone);
    addMonolith(group, 1.06, 0.32, 1.38, 0.82, -0.78, 1.15, 0, M.houseMain);
    for (const bz of [-0.68, 0.68]) {
      addButtress(group, 0.22, 0.78, 0.22, -1.36, 0.62, bz, M.sandstoneDark);
    }

    // Twin Ribbed Cylindrical Spice Separator Towers
    for (const vz of [-0.46, 0.46]) {
      addCyl(group, 0.26, 0.32, 1.05, 14, -1.1, 0.84, vz, M.steel);
      addCyl(group, 0.3, 0.3, 0.07, 14, -1.1, 0.64, vz, M.darkSteel, false);
      addCyl(group, 0.29, 0.29, 0.07, 14, -1.1, 1.06, vz, M.darkSteel, false);
      addRibbedDome(group, 0.24, -1.1, 1.35, vz, M.copper, M.darkSteel);
    }

    // Tall Flared Exhaust Smokestack + glowing molten furnace louver chamber
    addCyl(group, 0.11, 0.17, 0.95, 10, -0.52, 1.48, -0.45, M.darkSteel);
    addCyl(group, 0.15, 0.11, 0.14, 10, -0.52, 1.98, -0.45, M.steel);
    addBox(group, 0.26, 0.36, 0.72, -0.16, 0.56, 0, M.furnaceGlow, false);
    addBox(group, 0.04, 0.38, 0.76, -0.04, 0.56, 0, M.vent, false);

    // Overhead Flanged Steel Spice Transfer Pipelines spanning into Docking Bay
    addPipeH(group, 1.05, 0.09, 0.1, 0.86, -0.34, 'x', M.copper, M.darkSteel);
    addPipeH(group, 1.05, 0.07, 0.1, 0.86, 0.34, 'x', M.steel, M.darkSteel);

    // Right Recessed Heavy Harvester Docking Ramp with Gantry Arches
    addBox(group, 1.38, 0.07, 1.56, 0.66, 0.34, 0.06, M.darkSteel, false);
    addBox(group, 1.24, 0.03, 0.24, 0.66, 0.38, 0.72, M.hazard, false);
    // Flanking armored bay walls & overhead docking arch
    addMonolith(group, 0.18, 0.44, 1.54, 0.75, 0.02, 0.54, 0.04, M.sandstoneDark);
    addMonolith(group, 0.18, 0.44, 1.54, 0.75, 1.32, 0.54, 0.04, M.sandstoneDark);
    addBox(group, 1.4, 0.12, 0.24, 0.67, 0.86, -0.56, M.houseAccent);
    const b1 = addBox(group, 0.1, 0.14, 0.1, 0.02, 0.82, 0.72, M.windowAmber, false);
    const b2 = addBox(group, 0.1, 0.14, 0.1, 1.32, 0.82, 0.72, M.windowAmber, false);
    result.beacons = [b1, b2];
  } else if (type === 'silo') {
    // Brutalist Twin Geodesic Spice Vaults
    addMonolith(group, 1.78, 0.3, 1.72, 0.88, 0, 0.3, 0, M.sandstone);
    addMonolith(group, 1.56, 0.22, 0.36, 0.84, 0, 0.52, -0.62, M.houseMain);
    addBox(group, 1.1, 0.08, 0.06, 0, 0.56, -0.45, M.windowAmber, false);

    const domes: THREE.Mesh[] = [];
    for (const ox of [-0.43, 0.43]) {
      addCyl(group, 0.42, 0.46, 0.24, 14, ox, 0.48, 0.14, M.darkSteel);
      // Meridian steel containment ribs framing glowing spice core
      const dome = addRibbedDome(group, 0.37, ox, 0.56, 0.14, M.spiceCrystal, M.steel);
      domes.push(dome);
    }
    // Catwalk & equalizer conduit connecting the two silos
    addPipeH(group, 0.54, 0.065, 0, 0.54, 0.14, 'x', M.copper, M.darkSteel);
    result.spiceDomes = domes;
  } else if (type === 'barracks') {
    // Fortified Arrakeen Infantry Citadel (sloped monolith + rhythmic buttresses)
    addMonolith(group, 1.76, 0.52, 1.68, 0.84, 0, 0.4, 0, M.sandstone);
    addMonolith(group, 1.42, 0.38, 1.24, 0.78, 0, 0.82, -0.1, M.houseMain);
    addMonolith(group, 1.02, 0.16, 0.86, 0.86, 0, 1.08, -0.1, M.steel);

    // 6 Rhythmic Brutalist Buttress Ribs
    for (const bx of [-0.74, 0, 0.74]) {
      addButtress(group, 0.2, 0.62, 0.22, bx, 0.46, -0.78, M.sandstoneDark);
    }
    for (const bx of [-0.76, 0.76]) {
      addButtress(group, 0.2, 0.62, 0.22, bx, 0.46, 0.74, M.sandstoneDark);
    }

    // Recessed Armored Sally-Port Blast Door with overhead floodlight
    addBox(group, 0.7, 0.4, 0.18, 0, 0.36, 0.75, M.darkSteel);
    addBox(group, 0.62, 0.06, 0.22, 0, 0.58, 0.76, M.hazard);
    addBox(group, 0.46, 0.06, 0.06, 0, 0.53, 0.85, M.windowAmber, false);

    // Tactical Rooftop Comms Mast + Slit Windows
    addBox(group, 0.76, 0.1, 0.06, 0, 0.88, 0.44, M.windowCyan, false);
    addCyl(group, 0.025, 0.055, 0.72, 6, 0.46, 1.38, -0.34, M.steel);
    const b = addCyl(group, 0.045, 0.045, 0.08, 6, 0.46, 1.76, -0.34, M.redBeacon, false);
    result.beacons = [b];
  } else if (type === 'light_factory' || type === 'heavy_factory') {
    const heavy = type === 'heavy_factory';
    // Monumental Brutalist Vaulted Armored Hangar!
    addMonolith(group, W - 0.12, 0.2, D - 0.12, 0.94, 0, 0.24, 0, M.sandstoneDark);

    // Heavy battered flanking bastion walls
    addMonolith(group, 0.38, 0.76, D - 0.22, 0.76, -W * 0.4, 0.66, 0, M.sandstone);
    addMonolith(group, 0.38, 0.76, D - 0.22, 0.76, W * 0.4, 0.66, 0, M.sandstone);

    // Rear monumental armored assembly hall + ribbed roof arches
    addMonolith(group, W - 0.2, 0.88, D * 0.52, 0.82, 0, 0.74, -D * 0.2, M.houseMain);
    addMonolith(group, W - 0.48, 0.24, D * 0.38, 0.85, 0, 1.24, -D * 0.2, M.steel);

    // Structural external steel roof rib arches
    const ribCount = heavy ? 4 : 3;
    for (let i = 0; i < ribCount; i++) {
      const rx = -W * 0.32 + (i / (ribCount - 1)) * (W * 0.64);
      addBox(group, 0.12, 0.12, D * 0.48, rx, 1.32, -D * 0.2, M.darkSteel);
    }

    // Tall Industrial Flanged Smokestacks
    for (const sx of heavy ? [-W * 0.34, -W * 0.2, -W * 0.06] : [-W * 0.28, -W * 0.12]) {
      addCyl(group, 0.08, 0.12, 0.76, 8, sx, 1.54, -D * 0.26, M.darkSteel);
      addCyl(group, 0.11, 0.08, 0.1, 8, sx, 1.94, -D * 0.26, M.copper);
    }

    // Illuminated Command Control Strip & Assembly Bay Floor
    addBox(group, heavy ? 0.92 : 0.58, 0.14, 0.06, W * 0.18, 1.02, 0.04, M.windowCyan, false);
    addBox(group, W - 0.72, 0.05, D * 0.54, 0, 0.34, D * 0.2, M.darkSteel, false);
    addBox(group, W - 0.82, 0.03, 0.24, 0, 0.37, D * 0.42, M.hazard, false);
    // Overhead yellow industrial gantry bridge beam
    addBox(group, W - 0.58, 0.11, 0.14, 0, 0.84, D * 0.18, M.gold);
    addBox(group, 0.22, 0.16, 0.2, 0.15, 0.82, D * 0.18, M.darkSteel);
    // Glowing warm bay interior work lights
    addBox(group, W - 0.9, 0.08, 0.06, 0, 0.64, 0.04, M.windowAmber, false);
  } else if (type === 'outpost') {
    // Brutalist Telemetry & Deep-Desert Sensor Bastion
    addMonolith(group, 1.74, 0.44, 1.74, 0.86, 0, 0.36, 0, M.sandstone);
    addMonolith(group, 0.78, 0.68, 1.42, 0.8, -0.42, 0.86, 0, M.houseMain);
    addBox(group, 0.07, 0.24, 0.98, -0.06, 0.88, 0, M.windowCyan, false);
    addBox(group, 0.46, 0.08, 0.96, -0.42, 1.22, 0, M.vent, false);

    // Tall Steel Lattice Radar Tower & Sculpted Multi-Ribbed Parabolic Dish
    addMonolith(group, 0.44, 0.68, 0.44, 0.58, 0.34, 0.86, 0.06, M.darkSteel);
    const dish = new THREE.Group();
    dish.position.set(0.34, 1.32, 0.06);
    const bowl = new THREE.Mesh(
      new THREE.SphereGeometry(0.54, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.46),
      M.steel
    );
    bowl.rotation.z = -Math.PI * 0.38;
    bowl.castShadow = true;
    dish.add(bowl);
    // Rim trim ring + tripod feed horn with glowing emitter core
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.52, 0.025, 6, 20),
      M.houseAccent
    );
    rim.rotation.y = Math.PI * 0.5;
    rim.rotation.x = 0.36;
    rim.position.set(0.18, 0.07, 0);
    dish.add(rim);
    addCyl(dish, 0.028, 0.045, 0.44, 6, 0.28, 0.12, 0, M.darkSteel);
    addCyl(dish, 0.065, 0.065, 0.09, 8, 0.46, 0.19, 0, M.houseGlow, false);
    group.add(dish);
    result.radarDish = dish;
  } else if (type === 'turret' || type === 'rocket_turret') {
    // Heavy Sloped Octagonal Brutalist Pillbox
    addCyl(group, 0.42, 0.52, 0.44, 8, 0, 0.34, 0, M.sandstone);
    addCyl(group, 0.37, 0.43, 0.18, 8, 0, 0.64, 0, M.houseMain);
    addCyl(group, 0.31, 0.33, 0.06, 8, 0, 0.75, 0, M.darkSteel);

    const turret = new THREE.Group();
    turret.position.set(0, 0.86, 0);
    addMonolith(turret, 0.48, 0.26, 0.46, 0.76, 0, 0, 0, M.steel);
    addBox(turret, 0.18, 0.06, 0.22, -0.08, 0.15, 0, M.houseAccent);

    const barrel = new THREE.Group();
    if (type === 'turret') {
      // Heavy armored mantlet + fluted cannon barrel with muzzle brake
      addBox(barrel, 0.16, 0.16, 0.24, 0.22, 0.01, 0, M.darkSteel);
      const b = addCyl(barrel, 0.052, 0.07, 0.68, 10, 0.44, 0.02, 0, M.steel);
      b.rotation.z = Math.PI * 0.5;
      addBox(barrel, 0.12, 0.11, 0.11, 0.76, 0.02, 0, M.darkSteel);
    } else {
      // Twin angled armored 3-cell missile pods with glowing warhead noses
      for (const pz of [-0.18, 0.18]) {
        const pod = new THREE.Group();
        pod.position.set(0.16, 0.06, pz);
        pod.rotation.z = 0.18;
        addBox(pod, 0.52, 0.2, 0.17, 0, 0, 0, M.houseDark);
        addBox(pod, 0.44, 0.04, 0.19, 0, 0.11, 0, M.steel);
        addBox(pod, 0.06, 0.12, 0.12, 0.27, 0, 0, M.windowAmber, false);
        barrel.add(pod);
      }
    }
    turret.add(barrel);
    group.add(turret);
    result.turret = turret;
    result.barrel = barrel;
  } else if (type === 'repair_pad') {
    // Sunken Industrial Armored Repair Pit with 4 Articulated Robotic Arms
    addMonolith(group, W - 0.12, 0.18, D - 0.12, 0.94, 0, 0.22, 0, M.sandstoneDark);
    addBox(group, W - 0.42, 0.06, D - 0.42, 0, 0.31, 0, M.darkSteel, false);
    addBox(group, W - 0.54, 0.02, 0.16, 0, 0.35, D * 0.36, M.hazard, false);
    addBox(group, W - 0.54, 0.02, 0.16, 0, 0.35, -D * 0.36, M.hazard, false);
    // Glowing diagnostic service cross
    addBox(group, 1.25, 0.03, 0.18, 0, 0.35, 0, M.windowCyan, false);
    addBox(group, 0.18, 0.03, 1.0, 0, 0.35, 0, M.windowCyan, false);

    // 4 Angled Articulated Robotic Repair Gantries
    for (const [cx, cz] of [
      [-1.12, -0.68],
      [1.12, -0.68],
      [-1.12, 0.68],
      [1.12, 0.68],
    ]) {
      addMonolith(group, 0.34, 0.52, 0.34, 0.72, cx, 0.48, cz, M.houseMain);
      const arm = addBox(group, 0.42, 0.07, 0.09, cx * 0.78, 0.78, cz * 0.78, M.gold);
      arm.rotation.y = Math.atan2(-cz, -cx);
      arm.rotation.z = -0.35;
      addBox(group, 0.1, 0.1, 0.1, cx, 0.78, cz, M.windowCyan, false);
    }
  } else if (type === 'palace') {
    // Monumental Arrakeen Imperial Brutalist Ziggurat Citadel!
    addMonolith(group, 2.86, 0.48, 2.86, 0.88, 0, 0.38, 0, M.sandstone);
    addMonolith(group, 2.28, 0.54, 2.28, 0.82, 0, 0.86, 0, M.houseDark);
    addMonolith(group, 1.66, 0.42, 1.66, 0.78, 0, 1.32, 0, M.houseMain);

    // Ceremonial South Grand Portal & Flanking Brutalist Buttress Colonnade
    addBox(group, 0.72, 0.42, 0.14, 0, 0.38, 1.32, M.darkSteel);
    addBox(group, 0.46, 0.3, 0.08, 0, 0.36, 1.38, M.windowAmber, false);
    for (const side of [-1, 1]) {
      addButtress(group, 0.24, 0.82, 0.32, side * 0.56, 0.56, 1.24, M.sandstoneDark);
      addButtress(group, 0.24, 0.82, 0.32, side * 0.56, 0.56, -1.24, M.sandstoneDark);
    }

    // 4 Towering Chamfered Corner Obelisk Spires
    for (const [tx, tz] of [
      [-1.08, -1.08],
      [1.08, -1.08],
      [-1.08, 1.08],
      [1.08, 1.08],
    ]) {
      addMonolith(group, 0.5, 1.48, 0.5, 0.56, tx, 0.88, tz, M.sandstone);
      addMonolith(group, 0.32, 0.34, 0.32, 0.32, tx, 1.76, tz, M.gold);
      addBox(group, 0.08, 0.48, 0.08, tx * 0.86, 1.15, tz * 0.86, M.houseGlow, false);
    }

    // Grand Ribbed Burnished-Gold Imperial Dome & Spire Finial
    addCyl(group, 0.76, 0.82, 0.16, 16, 0, 1.54, 0, M.sandstoneDark);
    addRibbedDome(group, 0.72, 0, 1.58, 0, M.gold, M.houseDark);
    addCyl(group, 0.03, 0.09, 0.56, 8, 0, 2.52, 0, M.gold);

    // Rotating Glowing Superweapon Halo Ring (visible when charged!)
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.04, 0.055, 8, 28),
      getMat(0xfff099, 0.1, 0.1, 0xffcc33, 1.7)
    );
    ring.rotation.x = Math.PI * 0.5;
    ring.position.set(0, 1.88, 0);
    ring.visible = false;
    group.add(ring);
    result.superweaponRing = ring;
  }

  return result;
}

export function createUnitMesh3D(type: UnitType, house: HouseId): UnitMesh3D {
  const group = new THREE.Group();
  const chassis = new THREE.Group();
  group.add(chassis);

  const M = getBuildingMaterials(house);
  const trackMat = getMat(0x23252a, 0.86, 0.25);
  const greenGlow = getMat(0x5eff7c, 0.2, 0.1, 0x2de84e, 1.5);
  const fremenSuit = getMat(0xb08d5b, 0.82, 0.08);
  const fremenHelm = getMat(0x52402c, 0.85, 0.08);
  const saboteurSuit = getMat(0x1f3326, 0.55, 0.3);

  const selRadius =
    type === 'devastator' || type === 'harvester' || type === 'mcv'
      ? 0.68
      : type === 'infantry' || type === 'trooper' || type === 'fremen' || type === 'saboteur'
        ? 0.44
        : 0.56;

  const selectionRing = new THREE.Mesh(
    new THREE.RingGeometry(selRadius - 0.05, selRadius, 24),
    new THREE.MeshBasicMaterial({ color: 0x6dff84, side: THREE.DoubleSide })
  );
  selectionRing.rotation.x = -Math.PI * 0.5;
  selectionRing.position.y = 0.05;
  selectionRing.visible = false;
  group.add(selectionRing);

  const deviatedRing = new THREE.Mesh(
    new THREE.RingGeometry(selRadius + 0.03, selRadius + 0.08, 24),
    new THREE.MeshBasicMaterial({ color: 0x5eff7c, side: THREE.DoubleSide })
  );
  deviatedRing.rotation.x = -Math.PI * 0.5;
  deviatedRing.position.y = 0.06;
  deviatedRing.visible = false;
  group.add(deviatedRing);

  const result: UnitMesh3D = {
    house,
    group,
    chassis,
    selectionRing,
    deviatedRing,
  };

  // 1. 3-Soldier Tactical Desert Infantry Fireteams (unified PBR armor & stillsuits)
  if (type === 'infantry' || type === 'trooper' || type === 'fremen' || type === 'saboteur') {
    const offsets =
      type === 'saboteur'
        ? [[0, 0]]
        : [
            [0.14, 0],
            [-0.12, -0.16],
            [-0.12, 0.16],
          ];
    const suitMat =
      type === 'fremen' ? fremenSuit : type === 'saboteur' ? saboteurSuit : M.unitMain;
    const helmMat = type === 'fremen' ? fremenHelm : type === 'saboteur' ? M.darkSteel : M.steel;

    const soldiers: THREE.Object3D[] = [];
    for (const [ox, oz] of offsets) {
      const s = new THREE.Group();
      s.position.set(ox, 0, oz);
      for (const side of [-1, 1]) {
        addBox(s, 0.08, 0.18, 0.065, side * 0.03, 0.1, side * 0.05, M.darkSteel);
        addBox(s, 0.14, 0.075, 0.07, 0.06, 0.29, side * 0.095, suitMat);
      }
      // Armored breastplate + tactical backpack
      addMonolith(s, 0.15, 0.2, 0.19, 0.82, 0, 0.28, 0, suitMat);
      addBox(s, 0.07, 0.15, 0.12, -0.09, 0.3, 0, M.sandstoneDark);
      // Helmet + visor
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), helmMat);
      head.position.set(0.01, 0.43, 0);
      head.castShadow = true;
      s.add(head);
      addBox(
        s,
        0.04,
        0.032,
        0.09,
        0.072,
        0.43,
        0,
        type === 'fremen' ? M.windowCyan : type === 'saboteur' ? greenGlow : M.darkSteel,
        false
      );
      if (type === 'trooper' || type === 'fremen') {
        const tube = addCyl(s, 0.028, 0.032, 0.36, 8, 0.12, 0.35, 0.095, M.darkSteel);
        tube.rotation.z = Math.PI * 0.5;
        addBox(s, 0.05, 0.05, 0.05, 0.3, 0.35, 0.095, M.copper, false);
      } else {
        addBox(s, 0.26, 0.036, 0.036, 0.15, 0.28, 0.085, M.darkSteel);
      }
      chassis.add(s);
      soldiers.push(s);
    }
    result.soldiers = soldiers;
    return result;
  }

  // 2. Unified Brutalist PBR Vehicles & Tanks (front faces +X)
  if (type === 'trike' || type === 'raider') {
    for (const [wx, wz, r] of [
      [-0.2, -0.23, 0.12],
      [-0.2, 0.23, 0.12],
      [0.24, 0, 0.11],
    ] as const) {
      const wh = addCyl(chassis, r, r, 0.085, 12, wx, r, wz, trackMat);
      wh.rotation.x = Math.PI * 0.5;
      const hub = addCyl(chassis, r * 0.45, r * 0.45, 0.095, 8, wx, r, wz, M.steel, false);
      hub.rotation.x = Math.PI * 0.5;
    }
    addMonolith(chassis, 0.54, 0.16, 0.34, 0.82, -0.02, 0.2, 0, M.unitMain);
    addMonolith(chassis, 0.24, 0.14, 0.24, 0.72, -0.06, 0.34, 0, M.unitAccent);
    addBox(chassis, 0.06, 0.065, 0.2, 0.22, 0.23, 0, M.windowAmber, false);
    const barrel = new THREE.Group();
    const gun = addCyl(barrel, 0.024, 0.03, 0.38, 6, 0.22, 0.39, 0, M.steel);
    gun.rotation.z = Math.PI * 0.5;
    chassis.add(barrel);
    result.barrel = barrel;
  } else if (type === 'quad') {
    for (const [wx, wz] of [
      [-0.22, -0.26],
      [-0.22, 0.26],
      [0.22, -0.26],
      [0.22, 0.26],
    ]) {
      const wh = addCyl(chassis, 0.13, 0.13, 0.095, 12, wx, 0.13, wz, trackMat);
      wh.rotation.x = Math.PI * 0.5;
      const hub = addCyl(chassis, 0.055, 0.055, 0.105, 8, wx, 0.13, wz, M.steel, false);
      hub.rotation.x = Math.PI * 0.5;
    }
    addMonolith(chassis, 0.64, 0.22, 0.44, 0.84, 0, 0.25, 0, M.unitMain);
    addMonolith(chassis, 0.32, 0.14, 0.3, 0.76, -0.05, 0.41, 0, M.unitAccent);
    addBox(chassis, 0.05, 0.07, 0.24, 0.26, 0.28, 0, M.windowCyan, false);
    const barrel = new THREE.Group();
    for (const pz of [-0.14, 0.14]) {
      const b = addCyl(barrel, 0.028, 0.032, 0.36, 6, 0.22, 0.4, pz, M.steel);
      b.rotation.z = Math.PI * 0.5;
    }
    chassis.add(barrel);
    result.barrel = barrel;
  } else if (type === 'harvester') {
    // Brutalist Industrial Desert Spice Crawler (matches Refinery architecture!)
    for (const side of [-1, 1]) {
      addBox(chassis, 0.96, 0.22, 0.19, -0.04, 0.12, side * 0.33, trackMat);
      // Armored sand-skirt guard + weathered hazard stripe
      addMonolith(chassis, 0.9, 0.12, 0.16, 0.88, -0.04, 0.27, side * 0.34, M.sandstoneDark);
      addBox(chassis, 0.72, 0.045, 0.04, -0.04, 0.29, side * 0.42, M.hazard, false);
      addBox(chassis, 0.5, 0.12, 0.06, 0.08, 0.51, side * 0.23, M.steel);
    }
    // Heavy steel lower hull
    addMonolith(chassis, 0.88, 0.3, 0.54, 0.9, -0.05, 0.27, 0, M.steel);
    // Rear elevated battered House cockpit cab + panoramic cyan visor + exhaust pipes
    addMonolith(chassis, 0.38, 0.28, 0.48, 0.82, -0.32, 0.52, 0, M.unitMain);
    addBox(chassis, 0.06, 0.11, 0.34, -0.15, 0.53, 0, M.windowCyan, false);
    for (const ez of [-0.16, 0.16]) {
      addCyl(chassis, 0.035, 0.045, 0.26, 6, -0.46, 0.66, ez, M.darkSteel);
    }
    // Rotating front spiked metallic/copper spice-collector drum
    const roller = new THREE.Group();
    roller.position.set(0.49, 0.18, 0);
    const drum = addCyl(roller, 0.13, 0.13, 0.66, 12, 0, 0, 0, M.copper);
    drum.rotation.x = Math.PI * 0.5;
    addBox(roller, 0.32, 0.05, 0.62, 0, 0, 0, M.gold, false);
    addBox(roller, 0.05, 0.32, 0.62, 0, 0, 0, M.gold, false);
    chassis.add(roller);
    result.roller = roller;
    // Open ribbed cargo hopper + rising crystalline spice mound!
    addBox(chassis, 0.46, 0.15, 0.44, 0.1, 0.42, 0, M.darkSteel);
    const spicePile = addBox(chassis, 0.38, 0.24, 0.38, 0.1, 0.46, 0, M.spiceCrystal, false);
    spicePile.scale.y = 0.05;
    result.spicePile = spicePile;
  } else if (type === 'builder') {
    // Rugged Brutalist Arrakis Engineering Crawler
    for (const z of [-0.26, 0.26]) {
      addBox(chassis, 0.84, 0.19, 0.16, 0, 0.11, z, trackMat);
      addBox(chassis, 0.78, 0.07, 0.15, 0, 0.22, z, M.sandstoneDark);
    }
    addMonolith(chassis, 0.78, 0.22, 0.48, 0.88, 0, 0.24, 0, M.unitMain);
    addBox(chassis, 0.14, 0.1, 0.46, 0.36, 0.2, 0, M.hazard, false);
    // Armored operator cab with glowing cyan visor + amber work beacon
    addMonolith(chassis, 0.34, 0.24, 0.4, 0.82, -0.2, 0.45, 0, M.unitAccent);
    addBox(chassis, 0.06, 0.1, 0.3, -0.05, 0.46, 0, M.windowCyan, false);
    addCyl(chassis, 0.045, 0.045, 0.07, 8, -0.22, 0.6, 0, M.windowAmber, false);
    // Articulated lattice crane arm with hoist
    addBox(chassis, 0.13, 0.48, 0.14, 0.12, 0.52, 0, M.darkSteel).rotation.z = -0.36;
    addBox(chassis, 0.54, 0.09, 0.13, 0.34, 0.75, 0, M.gold);
    addCyl(chassis, 0.015, 0.015, 0.22, 6, 0.56, 0.61, 0, M.steel, false);
    addBox(chassis, 0.12, 0.06, 0.15, 0.56, 0.48, 0, M.hazard, false);
  } else if (type === 'mcv') {
    for (const z of [-0.35, 0.35]) {
      addBox(chassis, 1.0, 0.2, 0.18, 0, 0.11, z, trackMat);
      addBox(chassis, 0.94, 0.08, 0.17, 0, 0.23, z, M.sandstoneDark);
    }
    addMonolith(chassis, 0.96, 0.32, 0.58, 0.9, 0, 0.29, 0, M.unitMain);
    addBox(chassis, 0.6, 0.14, 0.24, -0.1, 0.51, 0, M.gold);
    addMonolith(chassis, 0.28, 0.28, 0.5, 0.84, 0.34, 0.44, 0, M.unitAccent);
    addBox(chassis, 0.06, 0.11, 0.38, 0.46, 0.46, 0, M.windowCyan, false);
    addBox(chassis, 0.12, 0.12, 0.54, 0.44, 0.22, 0, M.hazard, false);
  } else if (type === 'devastator') {
    // Colossal Quad-Tracked Brutalist Siege Dreadnought!
    for (const [tx, tz] of [
      [-0.3, -0.41],
      [0.3, -0.41],
      [-0.3, 0.41],
      [0.3, 0.41],
    ]) {
      addBox(chassis, 0.46, 0.24, 0.21, tx, 0.12, tz, trackMat);
      addBox(chassis, 0.42, 0.08, 0.19, tx, 0.26, tz, M.darkSteel);
    }
    addMonolith(chassis, 1.06, 0.34, 0.72, 0.88, 0, 0.3, 0, M.unitMain);
    addBox(chassis, 0.14, 0.16, 0.62, 0.48, 0.24, 0, M.sandstoneDark);
    // Exposed glowing molten nuclear reactor core behind louver cage
    addBox(chassis, 0.24, 0.26, 0.38, -0.44, 0.44, 0, M.furnaceGlow, false);
    addBox(chassis, 0.26, 0.05, 0.4, -0.44, 0.57, 0, M.vent, false);

    const turret = new THREE.Group();
    turret.position.set(0.04, 0.56, 0);
    addMonolith(turret, 0.66, 0.3, 0.62, 0.78, 0, 0, 0, M.unitAccent);
    addBox(turret, 0.34, 0.1, 0.34, -0.06, 0.17, 0, M.furnaceGlow, false);
    const barrel = new THREE.Group();
    for (const bz of [-0.19, 0.19]) {
      const b = addCyl(barrel, 0.055, 0.07, 0.72, 10, 0.48, 0, bz, M.darkSteel);
      b.rotation.z = Math.PI * 0.5;
      addBox(barrel, 0.34, 0.045, 0.045, 0.46, 0.055, bz, M.windowAmber, false);
      addBox(barrel, 0.12, 0.12, 0.12, 0.82, 0, bz, M.steel);
    }
    turret.add(barrel);
    group.add(turret);
    result.turret = turret;
    result.barrel = barrel;
  } else {
    // Unified Brutalist PBR Combat Tank, Siege Tank, Launcher, Sonic Tank, Deviator
    const big = type === 'siege_tank';
    const len = big ? 0.96 : 0.82;
    const wid = big ? 0.7 : 0.58;

    // Heavy caterpillar tracks + armored side skirts + tactical headlights
    for (const side of [-1, 1]) {
      const tz = side * (wid * 0.5 - 0.065);
      addBox(chassis, len, 0.18, 0.16, 0, 0.1, tz, trackMat);
      addMonolith(chassis, len * 0.9, 0.095, 0.15, 0.9, 0, 0.23, tz, M.houseDark);
      addBox(chassis, 0.05, 0.05, 0.075, len * 0.43, 0.25, tz, M.windowAmber, false);
    }
    // Battered sloped armored glacis hull + rear engine louvers
    addMonolith(chassis, len - 0.06, 0.24, wid - 0.18, 0.86, 0, 0.24, 0, M.unitMain);
    addBox(chassis, 0.2, 0.08, wid - 0.28, -len * 0.34, 0.36, 0, M.vent, false);

    const turret = new THREE.Group();
    turret.position.set(0, 0.44, 0);
    const barrel = new THREE.Group();

    if (type === 'combat_tank') {
      addMonolith(turret, 0.46, 0.22, 0.42, 0.74, -0.02, 0, 0, M.unitAccent);
      addCyl(turret, 0.085, 0.1, 0.08, 8, -0.06, 0.14, -0.06, M.darkSteel);
      addBox(barrel, 0.14, 0.12, 0.18, 0.18, 0, 0, M.darkSteel);
      const b = addCyl(barrel, 0.038, 0.052, 0.58, 10, 0.4, 0, 0, M.steel);
      b.rotation.z = Math.PI * 0.5;
      addBox(barrel, 0.1, 0.09, 0.09, 0.68, 0, 0, M.darkSteel);
    } else if (type === 'siege_tank') {
      addMonolith(turret, 0.58, 0.28, 0.52, 0.78, -0.02, 0.02, 0, M.unitAccent);
      addBox(turret, 0.3, 0.06, 0.32, -0.08, 0.18, 0, M.vent, false);
      addBox(barrel, 0.14, 0.16, 0.36, 0.24, 0.02, 0, M.darkSteel);
      for (const side of [-1, 1]) {
        const b = addCyl(barrel, 0.044, 0.056, 0.8, 10, 0.48, 0.02, side * 0.11, M.steel);
        b.rotation.z = Math.PI * 0.5;
        addBox(barrel, 0.14, 0.11, 0.11, 0.88, 0.02, side * 0.11, M.darkSteel);
      }
    } else if (type === 'launcher') {
      addMonolith(turret, 0.5, 0.22, 0.46, 0.84, -0.04, 0.02, 0, M.unitAccent);
      const rack = new THREE.Group();
      rack.rotation.z = 0.26;
      for (const pz of [-0.14, 0.14]) {
        addBox(rack, 0.54, 0.18, 0.16, 0.06, 0.16, pz, M.copper);
        addBox(rack, 0.46, 0.04, 0.18, 0.06, 0.26, pz, M.darkSteel);
        addBox(rack, 0.06, 0.11, 0.11, 0.34, 0.16, pz, M.windowAmber, false);
      }
      barrel.add(rack);
    } else if (type === 'sonic_tank') {
      // Atreides copper & cyan acoustic power coils along hull
      addPipeH(chassis, 0.42, 0.045, 0, 0.35, -0.22, 'x', M.copper, M.darkSteel);
      addPipeH(chassis, 0.42, 0.045, 0, 0.35, 0.22, 'x', M.copper, M.darkSteel);
      addMonolith(turret, 0.42, 0.24, 0.38, 0.78, -0.06, 0, 0, M.unitAccent);
      const dish = new THREE.Mesh(
        new THREE.SphereGeometry(0.27, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
        M.steel
      );
      dish.rotation.z = -Math.PI * 0.5;
      dish.position.set(0.22, 0.04, 0);
      barrel.add(dish);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), M.windowCyan);
      orb.position.set(0.3, 0.04, 0);
      barrel.add(orb);
    } else if (type === 'deviator') {
      addPipeH(chassis, 0.44, 0.045, 0, 0.35, -0.22, 'x', greenGlow, M.darkSteel);
      addPipeH(chassis, 0.44, 0.045, 0, 0.35, 0.22, 'x', greenGlow, M.darkSteel);
      addMonolith(turret, 0.46, 0.22, 0.42, 0.78, -0.02, 0.02, 0, M.unitAccent);
      for (const pz of [-0.13, 0.13]) {
        addBox(barrel, 0.52, 0.12, 0.12, 0.14, 0.08, pz, M.darkSteel);
        addBox(barrel, 0.42, 0.05, 0.05, 0.18, 0.14, pz, greenGlow, false);
      }
    }

    turret.add(barrel);
    group.add(turret);
    result.turret = turret;
    result.barrel = barrel;
  }

  return result;
}

let cachedWormSkinMat: THREE.MeshStandardMaterial | null = null;

function getWormSkinMaterial(): THREE.MeshStandardMaterial {
  if (cachedWormSkinMat) return cachedWormSkinMat;
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    if (ctx) {
      // Ribbed organic chitinous desert worm hide with deep annular crevices
      ctx.fillStyle = '#755132';
      ctx.fillRect(0, 0, 128, 128);
      for (let y = 0; y < 128; y += 16) {
        const g = ctx.createLinearGradient(0, y, 0, y + 16);
        g.addColorStop(0, '#301d0f');
        g.addColorStop(0.22, '#69472a');
        g.addColorStop(0.55, '#8c6540');
        g.addColorStop(0.85, '#593b21');
        g.addColorStop(1, '#2a180b');
        ctx.fillStyle = g;
        ctx.fillRect(0, y, 128, 16);
      }
      // Dusty sand crust & scale grain
      for (let i = 0; i < 650; i++) {
        const x = (i * 53) % 128;
        const y = (i * 97) % 128;
        ctx.fillStyle = i % 3 === 0 ? 'rgba(218,182,126,0.22)' : 'rgba(28,16,8,0.28)';
        ctx.fillRect(x, y, 2 + (i % 3), 2);
      }
      const tex = new THREE.CanvasTexture(c);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(2, 2);
      tex.colorSpace = THREE.SRGBColorSpace;
      cachedWormSkinMat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap: tex,
        bumpScale: 0.09,
        roughness: 0.92,
        metalness: 0.05,
      });
      return cachedWormSkinMat;
    }
  }
  cachedWormSkinMat = getMat(0x785332, 0.92, 0.05);
  return cachedWormSkinMat;
}

/**
 * Terrifying Villeneuve-inspired 3D Shai-Hulud Sandworm:
 * - 12 articulated armored ringed body segments undulating through the dunes
 * - Plowing sand wake around the breaching head
 * - Wide funnel-shaped sand abyss crater & tri-lobed flared maw lined with concentric crysknife fangs
 */
export function createSandwormMesh3D(): SandwormMesh3D {
  const group = new THREE.Group();
  const skinMat = getWormSkinMaterial();
  const ridgeMat = getMat(0x4a2f1a, 0.86, 0.08);
  const darkPlateMat = getMat(0x2e1c0e, 0.9, 0.06);
  const gulletMat = new THREE.MeshStandardMaterial({
    color: 0x140604,
    emissive: 0x3b0c04,
    emissiveIntensity: 0.85,
    roughness: 0.95,
    side: THREE.DoubleSide,
  });
  const toothMat = getMat(0xf4ead2, 0.25, 0.1, 0x362814, 0.22);
  const sandCrustMat = getMat(0xc79b5e, 0.96, 0.02);
  const sandDarkMat = getMat(0x9c723e, 0.96, 0.02);

  // 1. 12 Articulated Ribbed Armored Body Segments
  const segments: THREE.Group[] = [];
  const segCount = 12;
  for (let i = 0; i < segCount; i++) {
    const segGroup = new THREE.Group();
    const t = i / (segCount - 1);
    // Swollen muscular forebody tapering down to a sinuous tail
    const profile = Math.sin(Math.pow(1 - t, 0.72) * Math.PI * 0.78 + 0.16);
    const r = Math.max(0.16, 0.56 * profile);
    const len = i === 0 ? 0.58 : 0.44;

    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.92, r * 1.04, len, 12),
      skinMat
    );
    body.rotation.z = Math.PI * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    segGroup.add(body);

    // Armored chitinous annular ridge collar
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(r * 0.96, r * 0.14, 6, 12),
      i % 2 === 0 ? ridgeMat : darkPlateMat
    );
    collar.rotation.y = Math.PI * 0.5;
    collar.position.x = len * 0.22;
    collar.castShadow = true;
    segGroup.add(collar);

    // Jagged dorsal armor crest along the spine
    if (i < segCount - 2) {
      const crest = new THREE.Mesh(
        new THREE.ConeGeometry(r * 0.28, r * 0.52, 5),
        ridgeMat
      );
      crest.position.set(0, r * 0.92, 0);
      crest.rotation.z = -0.35;
      segGroup.add(crest);
    }

    // Surfacing head segment: recessed dark front mouth + forward ivory fangs
    if (i === 0) {
      const brow = new THREE.Mesh(
        new THREE.TorusGeometry(r * 0.88, r * 0.18, 7, 14),
        ridgeMat
      );
      brow.rotation.y = Math.PI * 0.5;
      brow.position.x = len * 0.5;
      segGroup.add(brow);

      const frontPit = new THREE.Mesh(new THREE.CircleGeometry(r * 0.82, 12), gulletMat);
      frontPit.rotation.y = Math.PI * 0.5;
      frontPit.position.x = len * 0.48;
      segGroup.add(frontPit);

      for (let f = 0; f < 10; f++) {
        const a = (f / 10) * Math.PI * 2;
        const fang = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.28, 5), toothMat);
        fang.position.set(len * 0.54, Math.sin(a) * r * 0.72, Math.cos(a) * r * 0.72);
        // Point forward and slightly inward toward the mouth center
        fang.rotation.z = -Math.PI * 0.5;
        fang.lookAt(len * 0.82, Math.sin(a) * r * 0.15, Math.cos(a) * r * 0.15);
        fang.rotateX(Math.PI * 0.5);
        segGroup.add(fang);
      }
    }

    group.add(segGroup);
    segments.push(segGroup);
  }

  // 2. Churned Sand Wake plowing around the breaching head
  const sandWake = new THREE.Group();
  for (let i = 0; i < 8; i++) {
    const a = -1.1 + (i / 7) * 2.2;
    const mound = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.24 + (i % 3) * 0.08, 0),
      i % 2 === 0 ? sandCrustMat : sandDarkMat
    );
    mound.position.set(Math.cos(a) * 0.72, 0.04, Math.sin(a) * 0.82);
    mound.scale.set(1.3, 0.55, 1.1);
    sandWake.add(mound);
  }
  group.add(sandWake);

  // 3. Erupting Sand Abyssal Crater (sits right on the desert floor under prey)
  const craterGroup = new THREE.Group();
  const abyssPit = new THREE.Mesh(new THREE.CircleGeometry(1.18, 20), gulletMat);
  abyssPit.rotation.x = -Math.PI * 0.5;
  abyssPit.position.y = 0.06;
  craterGroup.add(abyssPit);

  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const dist = 1.15 + (i % 3) * 0.14;
    const mound = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.32 + (i % 2) * 0.14, 0),
      i % 2 === 0 ? sandCrustMat : sandDarkMat
    );
    mound.position.set(Math.cos(a) * dist, 0.14 + (i % 3) * 0.05, Math.sin(a) * dist);
    mound.scale.set(1.25, 0.65, 1.15);
    mound.rotation.set(i * 0.5, a, i * 0.3);
    craterGroup.add(mound);
  }
  craterGroup.visible = false;
  group.add(craterGroup);

  // 4. Colossal Flared Tri-Lobed Shai-Hulud Maw (NOT a straight chimney!)
  const mawGroup = new THREE.Group();

  // Organic bell/funnel outer throat profile using LatheGeometry
  const bellPoints: THREE.Vector2[] = [
    new THREE.Vector2(0.46, 0.0),
    new THREE.Vector2(0.58, 0.35),
    new THREE.Vector2(0.72, 0.75),
    new THREE.Vector2(0.92, 1.12),
    new THREE.Vector2(1.06, 1.38),
  ];
  const outerFunnel = new THREE.Mesh(new THREE.LatheGeometry(bellPoints, 18), skinMat);
  outerFunnel.castShadow = true;
  mawGroup.add(outerFunnel);

  // Pitch-black recessed inner gullet lining
  const innerPoints: THREE.Vector2[] = [
    new THREE.Vector2(0.42, 0.05),
    new THREE.Vector2(0.54, 0.45),
    new THREE.Vector2(0.72, 0.9),
    new THREE.Vector2(0.96, 1.34),
  ];
  const innerFunnel = new THREE.Mesh(new THREE.LatheGeometry(innerPoints, 18), gulletMat);
  mawGroup.add(innerFunnel);

  // Armored muscular neck rings wrapping the flared throat
  for (const [ry, rr] of [
    [0.32, 0.6],
    [0.68, 0.75],
    [1.04, 0.94],
  ]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(rr, 0.1, 7, 18), ridgeMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = ry;
    mawGroup.add(ring);
  }

  // Deep inner concentric ring of razor-sharp inward-pointing baleen fangs
  const innerTeethRing = new THREE.Group();
  innerTeethRing.position.y = 0.92;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const fang = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.44, 5), toothMat);
    fang.position.set(Math.cos(a) * 0.76, 0.05, Math.sin(a) * 0.76);
    fang.lookAt(0, -0.25, 0);
    fang.rotateX(Math.PI * 0.5);
    innerTeethRing.add(fang);
  }
  mawGroup.add(innerTeethRing);

  // 3 Colossal Hinged Tri-Lobed Jaw Petals (splay open wide, then SNAP shut on prey!)
  const jawLobes: THREE.Group[] = [];
  for (let l = 0; l < 3; l++) {
    const baseAngle = (l / 3) * Math.PI * 2;
    const lobePivot = new THREE.Group();
    lobePivot.rotation.y = baseAngle;
    lobePivot.position.set(0, 1.28, 0);

    // Pivot sits at rim radius ~0.95 along local +X so rotating Z opens/closes the jaw!
    const hinge = new THREE.Group();
    hinge.position.set(0.92, 0, 0);

    // Thick arched armored jaw petal
    const petal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.58, 0.52, 8, 1, false, -0.85, 1.7),
      l % 2 === 0 ? ridgeMat : skinMat
    );
    petal.rotation.z = -0.35;
    petal.position.set(0.06, 0.2, 0);
    petal.castShadow = true;
    hinge.add(petal);

    // Outer lip armor plate
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.48, 0.92), darkPlateMat);
    lip.position.set(0.14, 0.22, 0);
    lip.rotation.z = -0.38;
    lip.castShadow = true;
    hinge.add(lip);

    // 6 Long Curved Crysknife Fangs lining the inside of each jaw lobe!
    for (let f = 0; f < 6; f++) {
      const fz = (f - 2.5) * 0.16;
      const fangLen = 0.48 + (1 - Math.abs(f - 2.5) / 3) * 0.22;
      const fang = new THREE.Mesh(new THREE.ConeGeometry(0.06, fangLen, 5), toothMat);
      fang.position.set(-0.04, 0.24, fz);
      // Point sharply inward & slightly downward into the black abyss
      fang.rotation.z = Math.PI * 0.62;
      fang.rotation.y = fz * 0.35;
      hinge.add(fang);
    }

    lobePivot.add(hinge);
    mawGroup.add(lobePivot);
    jawLobes.push(hinge);
  }

  mawGroup.visible = false;
  group.add(mawGroup);

  return {
    group,
    segments,
    sandWake,
    craterGroup,
    mawGroup,
    jawLobes,
    innerTeethRing,
  };
}
