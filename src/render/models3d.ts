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
  const hDef = HOUSES[house];
  const group = new THREE.Group();
  const chassis = new THREE.Group();
  group.add(chassis);

  const houseMat = getMat(hDef.color, 0.42, 0.38);
  const houseLightMat = getMat(hDef.colorLight, 0.36, 0.4);
  const houseDarkMat = getMat(hDef.colorDark, 0.52, 0.35);
  const trackMat = getMat(0x1f2228, 0.85, 0.2);
  const steelMat = getMat(0x9ca4b0, 0.38, 0.62);
  const darkSteelMat = getMat(0x3a4048, 0.5, 0.5);
  const yellowMat = getMat(0xeab734, 0.4, 0.35);
  const cyanGlow = getMat(0x6cf4ff, 0.2, 0.1, 0x3ad8ff, 1.5);
  const redGlow = getMat(0xff5252, 0.2, 0.1, 0xff2626, 1.5);
  const greenGlow = getMat(0x62ff7c, 0.2, 0.1, 0x2de84e, 1.5);
  const spiceMat = getMat(0xe86b1c, 0.78, 0.1, 0x8a2c08, 0.35);

  const selRadius =
    type === 'devastator' || type === 'harvester' || type === 'mcv'
      ? 0.66
      : type === 'infantry' || type === 'trooper' || type === 'fremen' || type === 'saboteur'
        ? 0.42
        : 0.55;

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
    group,
    chassis,
    selectionRing,
    deviatedRing,
  };

  // 1. 3-Soldier 3D Tactical Infantry Fireteams
  if (type === 'infantry' || type === 'trooper' || type === 'fremen' || type === 'saboteur') {
    const offsets =
      type === 'saboteur'
        ? [[0, 0]]
        : [
            [0.14, 0],
            [-0.12, -0.15],
            [-0.12, 0.15],
          ];
    const suitMat =
      type === 'fremen'
        ? getMat(0xc9a36a, 0.75, 0.1)
        : type === 'saboteur'
          ? getMat(0x213628, 0.55, 0.25)
          : houseMat;
    const helmMat =
      type === 'fremen' ? getMat(0x5e4933, 0.8, 0.1) : getMat(0xd6dce5, 0.45, 0.3);

    const soldiers: THREE.Object3D[] = [];
    for (const [ox, oz] of offsets) {
      const s = new THREE.Group();
      s.position.set(ox, 0, oz);
      for (const side of [-1, 1]) {
        addBox(s, 0.08, 0.18, 0.065, side * 0.035, 0.1, side * 0.05, darkSteelMat);
        addBox(s, 0.15, 0.07, 0.07, 0.07, 0.29, side * 0.095, suitMat);
      }
      addBox(s, 0.13, 0.2, 0.18, 0, 0.28, 0, suitMat);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), helmMat);
      head.position.set(0.01, 0.43, 0);
      head.castShadow = true;
      s.add(head);
      if (type === 'fremen') {
        addBox(s, 0.04, 0.03, 0.09, 0.07, 0.43, 0, cyanGlow, false);
      }
      if (type === 'trooper' || type === 'fremen') {
        const tube = addCyl(s, 0.028, 0.028, 0.34, 6, 0.12, 0.34, 0.09, darkSteelMat);
        tube.rotation.z = Math.PI * 0.5;
      } else {
        addBox(s, 0.24, 0.035, 0.035, 0.14, 0.28, 0.08, darkSteelMat);
      }
      chassis.add(s);
      soldiers.push(s);
    }
    result.soldiers = soldiers;
    return result;
  }

  // 2. Vehicles & Tanks (front faces +X)
  if (type === 'trike' || type === 'raider') {
    const w1 = addCyl(chassis, 0.12, 0.12, 0.08, 10, -0.18, 0.12, -0.22, trackMat);
    w1.rotation.x = Math.PI * 0.5;
    const w2 = addCyl(chassis, 0.12, 0.12, 0.08, 10, -0.18, 0.12, 0.22, trackMat);
    w2.rotation.x = Math.PI * 0.5;
    const w3 = addCyl(chassis, 0.11, 0.11, 0.09, 10, 0.22, 0.11, 0, trackMat);
    w3.rotation.x = Math.PI * 0.5;
    addBox(chassis, 0.48, 0.15, 0.32, -0.02, 0.2, 0, houseMat);
    addBox(chassis, 0.18, 0.14, 0.22, -0.05, 0.33, 0, darkSteelMat);
    const barrel = new THREE.Group();
    addBox(barrel, 0.36, 0.05, 0.05, 0.21, 0.38, 0, steelMat);
    chassis.add(barrel);
    addBox(chassis, 0.06, 0.065, 0.22, 0.21, 0.23, 0, cyanGlow, false);
    result.barrel = barrel;
  } else if (type === 'quad') {
    for (const [wx, wz] of [
      [-0.2, -0.25],
      [-0.2, 0.25],
      [0.2, -0.25],
      [0.2, 0.25],
    ]) {
      const wh = addCyl(chassis, 0.13, 0.13, 0.09, 10, wx, 0.13, wz, trackMat);
      wh.rotation.x = Math.PI * 0.5;
    }
    addBox(chassis, 0.58, 0.2, 0.4, 0, 0.24, 0, houseMat);
    addBox(chassis, 0.26, 0.14, 0.28, -0.04, 0.38, 0, houseLightMat);
    const barrel = new THREE.Group();
    addBox(barrel, 0.32, 0.06, 0.06, 0.2, 0.38, -0.12, steelMat);
    addBox(barrel, 0.32, 0.06, 0.06, 0.2, 0.38, 0.12, steelMat);
    chassis.add(barrel);
    result.barrel = barrel;
  } else if (type === 'harvester') {
    addBox(chassis, 0.92, 0.22, 0.18, -0.04, 0.12, -0.32, trackMat);
    addBox(chassis, 0.92, 0.22, 0.18, -0.04, 0.12, 0.32, trackMat);
    addBox(chassis, 0.84, 0.3, 0.52, -0.05, 0.26, 0, steelMat);
    addBox(chassis, 0.32, 0.26, 0.46, -0.32, 0.5, 0, houseMat);
    addBox(chassis, 0.06, 0.12, 0.36, -0.15, 0.52, 0, cyanGlow, false);
    const roller = addCyl(chassis, 0.14, 0.14, 0.64, 10, 0.48, 0.18, 0, yellowMat);
    roller.rotation.x = Math.PI * 0.5;
    result.roller = roller;
    for (const side of [-1, 1]) {
      addBox(chassis, 0.78, 0.08, 0.11, -0.04, 0.29, side * 0.33, yellowMat);
      addBox(chassis, 0.49, 0.11, 0.06, 0.09, 0.51, side * 0.22, steelMat);
    }
    addBox(chassis, 0.42, 0.14, 0.42, 0.1, 0.42, 0, darkSteelMat);
    const spicePile = addBox(chassis, 0.36, 0.22, 0.36, 0.1, 0.46, 0, spiceMat, false);
    spicePile.scale.y = 0.05;
    result.spicePile = spicePile;
  } else if (type === 'builder') {
    for (const z of [-0.25, 0.25]) addBox(chassis, 0.81, 0.19, 0.15, 0, 0.11, z, trackMat);
    addBox(chassis, 0.76, 0.21, 0.46, 0, 0.23, 0, houseMat);
    addBox(chassis, 0.3, 0.23, 0.39, -0.2, 0.43, 0, yellowMat);
    addBox(chassis, 0.22, 0.11, 0.41, -0.16, 0.44, 0, darkSteelMat);
    addBox(chassis, 0.08, 0.08, 0.08, -0.24, 0.58, 0, cyanGlow, false);
    addBox(chassis, 0.14, 0.49, 0.15, 0.12, 0.52, 0, steelMat).rotation.z = -0.35;
    addBox(chassis, 0.52, 0.11, 0.13, 0.34, 0.75, 0, yellowMat);
    addBox(chassis, 0.04, 0.22, 0.04, 0.56, 0.61, 0, trackMat);
    addBox(chassis, 0.13, 0.07, 0.16, 0.56, 0.49, 0, yellowMat);
  } else if (type === 'mcv') {
    addBox(chassis, 0.98, 0.2, 0.16, 0, 0.11, -0.34, trackMat);
    addBox(chassis, 0.98, 0.2, 0.16, 0, 0.11, 0.34, trackMat);
    addBox(chassis, 0.92, 0.32, 0.56, 0, 0.28, 0, houseMat);
    addBox(chassis, 0.55, 0.16, 0.22, -0.08, 0.5, 0, yellowMat);
    addBox(chassis, 0.18, 0.28, 0.46, 0.38, 0.38, 0, yellowMat);
  } else if (type === 'devastator') {
    for (const [tx, tz] of [
      [-0.28, -0.4],
      [0.28, -0.4],
      [-0.28, 0.4],
      [0.28, 0.4],
    ]) {
      addBox(chassis, 0.44, 0.24, 0.2, tx, 0.12, tz, trackMat);
    }
    addBox(chassis, 0.98, 0.32, 0.68, 0, 0.28, 0, houseMat);
    addBox(chassis, 0.24, 0.26, 0.36, -0.42, 0.42, 0, redGlow, false);

    const turret = new THREE.Group();
    turret.position.set(0.04, 0.54, 0);
    addBox(turret, 0.62, 0.28, 0.58, 0, 0, 0, houseDarkMat);
    addBox(turret, 0.34, 0.12, 0.34, -0.04, 0.16, 0, redGlow, false);
    const barrel = new THREE.Group();
    const b1 = addCyl(barrel, 0.055, 0.065, 0.65, 8, 0.46, 0, -0.18, darkSteelMat);
    b1.rotation.z = Math.PI * 0.5;
    const b2 = addCyl(barrel, 0.055, 0.065, 0.65, 8, 0.46, 0, 0.18, darkSteelMat);
    b2.rotation.z = Math.PI * 0.5;
    addBox(barrel, 0.32, 0.04, 0.04, 0.44, 0.05, -0.18, yellowMat, false);
    addBox(barrel, 0.32, 0.04, 0.04, 0.44, 0.05, 0.18, yellowMat, false);
    turret.add(barrel);
    group.add(turret);
    result.turret = turret;
    result.barrel = barrel;
  } else {
    const big = type === 'siege_tank';
    const len = big ? 0.92 : 0.78;
    const wid = big ? 0.68 : 0.56;

    addBox(chassis, len, 0.18, 0.15, 0, 0.1, -wid * 0.5 + 0.06, trackMat);
    addBox(chassis, len, 0.18, 0.15, 0, 0.1, wid * 0.5 - 0.06, trackMat);
    for (const side of [-1, 1]) {
      addBox(chassis, len * 0.82, 0.085, 0.115, 0, 0.24, side * (wid * 0.5 - 0.07), houseDarkMat);
      addBox(chassis, 0.05, 0.05, 0.075, len * 0.41, 0.26, side * (wid * 0.5 - 0.07), cyanGlow, false);
    }
    addBox(chassis, len - 0.08, 0.22, wid - 0.2, 0, 0.22, 0, houseMat);
    addBox(chassis, 0.18, 0.12, wid - 0.28, -len * 0.34, 0.34, 0, darkSteelMat);

    const turret = new THREE.Group();
    turret.position.set(0, 0.42, 0);
    const barrel = new THREE.Group();

    if (type === 'combat_tank') {
      addCyl(turret, 0.175, 0.235, 0.2, 8, -0.02, 0, 0, houseLightMat);
      addCyl(turret, 0.09, 0.1, 0.08, 8, -0.06, 0.13, -0.06, darkSteelMat);
      const b = addCyl(barrel, 0.04, 0.05, 0.56, 8, 0.38, 0, 0, steelMat);
      b.rotation.z = Math.PI * 0.5;
    } else if (type === 'siege_tank') {
      addBox(turret, 0.54, 0.26, 0.48, -0.02, 0.02, 0, houseLightMat);
      addBox(turret, 0.31, 0.05, 0.32, -0.06, 0.17, 0, houseDarkMat);
      for (const side of [-1, 1]) addBox(barrel, 0.14, 0.12, 0.12, 0.84, 0.02, side * 0.11, darkSteelMat);
      const b1 = addCyl(barrel, 0.045, 0.055, 0.8, 8, 0.44, 0.02, -0.11, steelMat);
      b1.rotation.z = Math.PI * 0.5;
      const b2 = addCyl(barrel, 0.045, 0.055, 0.8, 8, 0.44, 0.02, 0.11, steelMat);
      b2.rotation.z = Math.PI * 0.5;
    } else if (type === 'launcher') {
      addBox(turret, 0.48, 0.24, 0.44, -0.04, 0.04, 0, darkSteelMat);
      const podMat = getMat(0xc94e22, 0.4, 0.35);
      const rack = new THREE.Group();
      rack.rotation.z = 0.28;
      addBox(rack, 0.52, 0.18, 0.14, 0.06, 0.14, -0.13, podMat);
      addBox(rack, 0.52, 0.18, 0.14, 0.06, 0.14, 0.13, podMat);
      addBox(rack, 0.06, 0.12, 0.1, 0.34, 0.14, -0.13, yellowMat, false);
      addBox(rack, 0.06, 0.12, 0.1, 0.34, 0.14, 0.13, yellowMat, false);
      barrel.add(rack);
    } else if (type === 'sonic_tank') {
      addBox(chassis, 0.3, 0.08, 0.08, 0, 0.34, -0.22, cyanGlow, false);
      addBox(chassis, 0.3, 0.08, 0.08, 0, 0.34, 0.22, cyanGlow, false);
      addBox(turret, 0.38, 0.22, 0.34, -0.06, 0, 0, darkSteelMat);
      const dish = new THREE.Mesh(
        new THREE.SphereGeometry(0.26, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
        cyanGlow
      );
      dish.rotation.z = -Math.PI * 0.5;
      dish.position.set(0.22, 0.04, 0);
      barrel.add(dish);
    } else if (type === 'deviator') {
      addBox(chassis, 0.34, 0.09, 0.08, 0, 0.34, -0.22, greenGlow, false);
      addBox(chassis, 0.34, 0.09, 0.08, 0, 0.34, 0.22, greenGlow, false);
      addBox(turret, 0.44, 0.22, 0.4, -0.02, 0.02, 0, houseDarkMat);
      addBox(barrel, 0.5, 0.12, 0.12, 0.14, 0.08, -0.12, greenGlow);
      addBox(barrel, 0.5, 0.12, 0.12, 0.14, 0.08, 0.12, greenGlow);
    }

    turret.add(barrel);
    group.add(turret);
    result.turret = turret;
    result.barrel = barrel;
  }

  return result;
}
