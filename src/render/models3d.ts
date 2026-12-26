import * as THREE from 'three';
import { BUILDINGS, HOUSES } from '../data/definitions';
import { BuildingType, HouseId, UnitType } from '../types';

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
  const hDef = HOUSES[house];
  const W = def.width;
  const D = def.height;
  const group = new THREE.Group();

  const houseMat = getMat(hDef.color, 0.45, 0.35);
  const houseLightMat = getMat(hDef.colorLight, 0.4, 0.38);
  const houseDarkMat = getMat(hDef.colorDark, 0.55, 0.3);
  const steelMat = getMat(0x6c737d, 0.42, 0.58);
  const darkSteelMat = getMat(0x343940, 0.5, 0.55);
  const concreteMat = getMat(0x88847d, 0.85, 0.08);
  const yellowMat = getMat(0xeab734, 0.45, 0.35);
  const cyanGlow = getMat(0x6cf4ff, 0.2, 0.1, 0x3ad8ff, 1.3);
  const orangeGlow = getMat(0xff9b38, 0.25, 0.1, 0xff6a14, 1.25);
  const goldMat = getMat(0xdca93a, 0.28, 0.72);
  const redGlow = getMat(0xff4d4d, 0.2, 0.1, 0xff2222, 1.4);

  // Common reinforced plinth pad
  addBox(group, W - 0.08, 0.14, D - 0.08, 0, 0.07, 0, concreteMat, false);

  const result: BuildingMesh3D = {
    group,
    selectionRing: createSelectionRect(W, D),
  };
  group.add(result.selectionRing);

  if (type === 'conyard') {
    // Main base deck
    addBox(group, 1.72, 0.34, 1.68, 0, 0.3, 0, steelMat);
    // NW elevated command hall
    addBox(group, 0.92, 0.56, 0.92, -0.36, 0.65, -0.34, houseMat);
    addBox(group, 0.78, 0.12, 0.78, -0.36, 0.97, -0.34, houseLightMat);
    // Glowing command bridge window
    addBox(group, 0.66, 0.14, 0.06, -0.36, 0.72, 0.14, cyanGlow, false);
    // Roof vents, comms mast and gantry rail.
    for (const z of [-.56, -.37, -.18]) addBox(group,.54,.04,.08,-.36,1.05,z,darkSteelMat,false);
    addCyl(group,.018,.036,.58,6,-.74,1.2,-.68,steelMat);
    addBox(group,1.32,.08,.08,0,.53,.6,houseDarkMat);
    // Hazard apron strip
    addBox(group, 1.5, 0.06, 0.22, 0, 0.18, 0.76, yellowMat, false);
    // Articulated 3D Gantry Crane Tower
    const crane = new THREE.Group();
    crane.position.set(0.42, 0.48, -0.22);
    addCyl(crane, 0.18, 0.22, 0.52, 8, 0, 0.26, 0, darkSteelMat);
    addBox(crane, 1.25, 0.11, 0.14, 0.36, 0.56, 0, yellowMat);
    addBox(crane, 0.28, 0.2, 0.22, -0.22, 0.56, 0, houseDarkMat);
    const beacon = addCyl(crane, 0.05, 0.05, 0.09, 6, 0.92, 0.64, 0, redGlow, false);
    group.add(crane);
    result.crane = crane;
    result.beacons = [beacon];
  } else if (type === 'windtrap') {
    addBox(group, 1.72, 0.32, 1.72, 0, 0.28, 0, steelMat);
    // Sloped north cowl hood
    addBox(group, 1.6, 0.52, 0.45, 0, 0.65, -0.58, houseMat);
    addBox(group, 1.48, 0.14, 0.35, 0, 0.95, -0.58, houseLightMat);

    // Twin deep cylindrical turbine wells with spinning 3D blades
    const rotors: THREE.Object3D[] = [];
    for (const ox of [-0.42, 0.42]) {
      addCyl(group, 0.36, 0.4, 0.38, 12, ox, 0.55, 0.22, darkSteelMat);
      addCyl(group, 0.28, 0.28, 0.12, 12, ox, 0.71, 0.22, cyanGlow, false);
      const rotor = new THREE.Group();
      rotor.position.set(ox, 0.78, 0.22);
      addBox(rotor, 0.52, 0.04, 0.08, 0, 0, 0, steelMat);
      addBox(rotor, 0.08, 0.04, 0.52, 0, 0, 0, steelMat);
      addCyl(rotor, 0.07, 0.07, 0.08, 8, 0, 0.02, 0, houseLightMat);
      group.add(rotor);
      rotors.push(rotor);
    }
    result.rotors = rotors;
  } else if (type === 'refinery') {
    // Left Smelting Plant
    addBox(group, 1.25, 0.68, 1.66, -0.78, 0.46, 0, houseMat);
    addBox(group, 1.05, 0.18, 1.3, -0.78, 0.88, 0, steelMat);
    // Twin cylindrical spice processor vats
    addCyl(group, 0.28, 0.3, 0.85, 12, -1.05, 0.62, -0.45, darkSteelMat);
    addCyl(group, 0.28, 0.3, 0.85, 12, -1.05, 0.62, 0.45, darkSteelMat);
    // Glowing molten furnace chamber
    addBox(group, 0.42, 0.3, 0.62, -0.3, 0.44, 0, orangeGlow, false);
    // Overhead conveyor pipe
    addBox(group, 0.9, 0.16, 0.22, 0.12, 0.72, -0.35, steelMat);
    // Right Harvester Docking Bay
    addBox(group, 1.32, 0.1, 1.6, 0.68, 0.18, 0.08, darkSteelMat, false);
    addBox(group, 0.12, 0.28, 1.6, 0.06, 0.28, 0.08, yellowMat);
    addBox(group, 0.12, 0.28, 1.6, 1.32, 0.28, 0.08, yellowMat);
    const b1 = addBox(group, 0.1, 0.14, 0.1, 0.06, 0.48, 0.75, orangeGlow, false);
    const b2 = addBox(group, 0.1, 0.14, 0.1, 1.32, 0.48, 0.75, orangeGlow, false);
    result.beacons = [b1, b2];
  } else if (type === 'silo') {
    addBox(group, 1.72, 0.22, 1.68, 0, 0.24, 0, steelMat);
    addBox(group, 1.56, 0.16, 0.3, 0, 0.4, -0.64, houseMat);
    const domes: THREE.Mesh[] = [];
    for (const ox of [-0.42, 0.42]) {
      addCyl(group, 0.39, 0.42, 0.22, 14, ox, 0.42, 0.12, darkSteelMat);
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.35, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6),
        orangeGlow
      );
      dome.position.set(ox, 0.48, 0.12);
      dome.castShadow = true;
      group.add(dome);
      domes.push(dome);
    }
    result.spiceDomes = domes;
  } else if (type === 'barracks') {
    addBox(group, 1.68, 0.44, 1.6, 0, 0.34, 0, concreteMat);
    addBox(group, 1.46, 0.32, 1.15, 0, 0.7, -0.14, houseMat);
    addBox(group, 1.18, 0.14, 0.85, 0, 0.92, -0.14, houseLightMat);
    // Sally port doorway
    addBox(group, 0.62, 0.34, 0.14, 0, 0.3, 0.78, darkSteelMat);
    addBox(group, 0.66, 0.06, 0.18, 0, 0.49, 0.78, yellowMat);
    // Comm mast
    addCyl(group, 0.03, 0.05, 0.55, 6, 0.46, 1.18, -0.35, steelMat);
    const b = addCyl(group, 0.05, 0.05, 0.08, 6, 0.46, 1.48, -0.35, redGlow, false);
    result.beacons = [b];
  } else if (type === 'light_factory' || type === 'heavy_factory') {
    const heavy = type === 'heavy_factory';
    // Side armored walls
    addBox(group, 0.26, 0.68, D - 0.24, -W * 0.42, 0.46, 0, steelMat);
    addBox(group, 0.26, 0.68, D - 0.24, W * 0.42, 0.46, 0, steelMat);
    // Rear hangar superstructure
    addBox(group, W - 0.24, 0.78, D * 0.46, 0, 0.52, -D * 0.22, houseMat);
    addBox(group, W - 0.42, 0.18, D * 0.36, 0, 0.96, -D * 0.22, houseLightMat);
    // Industrial smokestacks
    addCyl(group, 0.08, 0.11, 0.58, 8, -W * 0.32, 1.18, -D * 0.25, darkSteelMat);
    if (heavy) {
      addCyl(group, 0.08, 0.11, 0.58, 8, -W * 0.16, 1.18, -D * 0.25, darkSteelMat);
      addBox(group, 0.7, 0.12, 0.08, 0.45, 0.96, -D * 0.02, cyanGlow, false);
    }
    // Illuminated assembly bay floor & gantry bar
    addBox(group, W - 0.6, 0.06, D * 0.5, 0, 0.16, D * 0.2, darkSteelMat, false);
    addBox(group, W - 0.55, 0.09, 0.12, 0, 0.62, D * 0.18, yellowMat);
  } else if (type === 'outpost') {
    addBox(group, 1.65, 0.36, 1.65, 0, 0.3, 0, steelMat);
    addBox(group, 0.64, 0.56, 1.36, -0.44, 0.68, 0, houseMat);
    addBox(group, 0.08, 0.28, 0.92, -0.1, 0.7, 0, cyanGlow, false);

    // Tall 3D Rotating Parabolic Radar Dish on pedestal
    addCyl(group, 0.16, 0.24, 0.52, 8, 0.28, 0.68, 0.06, darkSteelMat);
    const dish = new THREE.Group();
    dish.position.set(0.28, 1.04, 0.06);
    const bowl = new THREE.Mesh(
      new THREE.SphereGeometry(0.46, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.46),
      getMat(0xdce6f2, 0.28, 0.65)
    );
    bowl.rotation.z = -Math.PI * 0.38;
    bowl.castShadow = true;
    dish.add(bowl);
    addCyl(dish, 0.03, 0.04, 0.34, 6, 0.22, 0.1, 0, darkSteelMat);
    addCyl(dish, 0.06, 0.06, 0.08, 8, 0.36, 0.16, 0, cyanGlow, false);
    group.add(dish);
    result.radarDish = dish;
  } else if (type === 'turret' || type === 'rocket_turret') {
    // Octagonal reinforced bunker
    addCyl(group, 0.44, 0.5, 0.42, 8, 0, 0.32, 0, concreteMat);
    addCyl(group, 0.36, 0.4, 0.18, 8, 0, 0.6, 0, houseMat);

    const turret = new THREE.Group();
    turret.position.set(0, 0.78, 0);
    addCyl(turret, 0.24, 0.28, 0.24, 8, 0, 0, 0, darkSteelMat);

    const barrel = new THREE.Group();
    if (type === 'turret') {
      const b = addCyl(barrel, 0.055, 0.07, 0.62, 8, 0.34, 0.02, 0, steelMat);
      b.rotation.z = Math.PI * 0.5;
    } else {
      const podMat = getMat(0xc44820, 0.4, 0.4);
      addBox(barrel, 0.46, 0.16, 0.15, 0.18, 0.04, -0.15, podMat);
      addBox(barrel, 0.46, 0.16, 0.15, 0.18, 0.04, 0.15, podMat);
      addBox(barrel, 0.06, 0.1, 0.1, 0.42, 0.04, -0.15, yellowMat, false);
      addBox(barrel, 0.06, 0.1, 0.1, 0.42, 0.04, 0.15, yellowMat, false);
    }
    turret.add(barrel);
    group.add(turret);
    result.turret = turret;
    result.barrel = barrel;
  } else if (type === 'repair_pad') {
    addBox(group, W - 0.24, 0.14, D - 0.24, 0, 0.18, 0, darkSteelMat, false);
    // Glowing cyan service floor cross
    addBox(group, 1.3, 0.04, 0.22, 0, 0.26, 0, yellowMat, false);
    addBox(group, 0.22, 0.04, 1.1, 0, 0.26, 0, yellowMat, false);
    // 4 Corner service gantry towers
    for (const [cx, cz] of [
      [-1.12, -0.68],
      [1.12, -0.68],
      [-1.12, 0.68],
      [1.12, 0.68],
    ]) {
      addBox(group, 0.32, 0.54, 0.32, cx, 0.38, cz, houseMat);
      addBox(group, 0.14, 0.12, 0.14, cx, 0.7, cz, cyanGlow, false);
    }
  } else if (type === 'palace') {
    // Grand Monumental 3D Arrakis Ziggurat Fortress!
    addBox(group, 2.75, 0.42, 2.75, 0, 0.32, 0, concreteMat);
    addBox(group, 2.25, 0.48, 2.25, 0, 0.74, 0, houseDarkMat);
    addBox(group, 1.75, 0.36, 1.75, 0, 1.12, 0, houseMat);

    // 4 Corner Obelisk Guard Towers
    for (const [tx, tz] of [
      [-1.08, -1.08],
      [1.08, -1.08],
      [-1.08, 1.08],
      [1.08, 1.08],
    ]) {
      addBox(group, 0.46, 1.28, 0.46, tx, 0.78, tz, houseMat);
      addBox(group, 0.34, 0.28, 0.34, tx, 1.54, tz, goldMat);
    }

    // Golden Imperial Central Dome
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.72, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.58),
      goldMat
    );
    dome.position.set(0, 1.26, 0);
    dome.castShadow = true;
    group.add(dome);
    addCyl(group, 0.05, 0.1, 0.45, 8, 0, 2.15, 0, goldMat);

    // Rotating glowing superweapon halo ring (shown when charged!)
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.05, 8, 24),
      getMat(0xfff099, 0.1, 0.1, 0xffcc33, 1.6)
    );
    ring.rotation.x = Math.PI * 0.5;
    ring.position.set(0, 1.62, 0);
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
      // Legs & Armored Torso
      for (const side of [-1,1]) {
        addBox(s,.08,.18,.065,side*.035,.1,side*.05,darkSteelMat);
        addBox(s,.15,.07,.07,.07,.29,side*.095,suitMat);
      }
      addBox(s, 0.13, 0.2, 0.18, 0, 0.28, 0, suitMat);
      // Helmet
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), helmMat);
      head.position.set(0.01, 0.43, 0);
      head.castShadow = true;
      s.add(head);
      if (type === 'fremen') {
        addBox(s, 0.04, 0.03, 0.09, 0.07, 0.43, 0, cyanGlow, false);
      }
      // Weapon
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
    // 3 rugged wheels
    const w1 = addCyl(chassis, 0.12, 0.12, 0.08, 10, -0.18, 0.12, -0.22, trackMat);
    w1.rotation.x = Math.PI * 0.5;
    const w2 = addCyl(chassis, 0.12, 0.12, 0.08, 10, -0.18, 0.12, 0.22, trackMat);
    w2.rotation.x = Math.PI * 0.5;
    const w3 = addCyl(chassis, 0.11, 0.11, 0.09, 10, 0.22, 0.11, 0, trackMat);
    w3.rotation.x = Math.PI * 0.5;
    addBox(chassis, 0.48, 0.15, 0.32, -0.02, 0.2, 0, houseMat);
    addBox(chassis, 0.18, 0.14, 0.22, -0.05, 0.33, 0, darkSteelMat);
    const barrel = new THREE.Group();
    addBox(barrel, .36, .05, .05, .21, .38, 0, steelMat);
    chassis.add(barrel);
    addBox(chassis,.06,.065,.22,.21,.23,0,cyanGlow,false);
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
    // Heavy caterpillar treads
    addBox(chassis, 0.92, 0.22, 0.18, -0.04, 0.12, -0.32, trackMat);
    addBox(chassis, 0.92, 0.22, 0.18, -0.04, 0.12, 0.32, trackMat);
    // Steel armored body
    addBox(chassis, 0.84, 0.3, 0.52, -0.05, 0.26, 0, steelMat);
    // Rear elevated House cockpit cab
    addBox(chassis, 0.32, 0.26, 0.46, -0.32, 0.5, 0, houseMat);
    addBox(chassis, 0.06, 0.12, 0.36, -0.15, 0.52, 0, cyanGlow, false);
    // Rotating front spiked spice roller drum!
    const roller = addCyl(chassis, 0.14, 0.14, 0.64, 10, 0.48, 0.18, 0, yellowMat);
    roller.rotation.x = Math.PI * 0.5;
    result.roller = roller;
    for (const side of [-1,1]) {
      addBox(chassis,.78,.08,.11,-.04,.29,side*.33,yellowMat);
      addBox(chassis,.49,.11,.06,.09,.51,side*.22,steelMat);
    }
    // Open cargo hopper + rising orange spice mound!
    addBox(chassis, 0.42, 0.14, 0.42, 0.1, 0.42, 0, darkSteelMat);
    const spicePile = addBox(chassis, 0.36, 0.22, 0.36, 0.1, 0.46, 0, spiceMat, false);
    spicePile.scale.y = 0.05;
    result.spicePile = spicePile;
  } else if (type === 'builder') {
    for (const z of [-.25,.25]) addBox(chassis,.81,.19,.15,0,.11,z,trackMat);
    addBox(chassis,.76,.21,.46,0,.23,0,houseMat);
    addBox(chassis,.3,.23,.39,-.2,.43,0,yellowMat);
    addBox(chassis,.22,.11,.41,-.16,.44,0,darkSteelMat);
    addBox(chassis,.08,.08,.08,-.24,.58,0,cyanGlow,false);
    addBox(chassis,.14,.49,.15,.12,.52,0,steelMat).rotation.z = -.35;
    addBox(chassis,.52,.11,.13,.34,.75,0,yellowMat);
    addBox(chassis,.04,.22,.04,.56,.61,0,trackMat);
    addBox(chassis,.13,.07,.16,.56,.49,0,yellowMat);
  } else if (type === 'mcv') {
    addBox(chassis, 0.98, 0.2, 0.16, 0, 0.11, -0.34, trackMat);
    addBox(chassis, 0.98, 0.2, 0.16, 0, 0.11, 0.34, trackMat);
    addBox(chassis, 0.92, 0.32, 0.56, 0, 0.28, 0, houseMat);
    addBox(chassis, 0.55, 0.16, 0.22, -0.08, 0.5, 0, yellowMat);
    addBox(chassis, 0.18, 0.28, 0.46, 0.38, 0.38, 0, yellowMat);
  } else if (type === 'devastator') {
    // Colossal Quad-Tracked Harkonnen Heavy Dreadnought!
    for (const [tx, tz] of [
      [-0.28, -0.4],
      [0.28, -0.4],
      [-0.28, 0.4],
      [0.28, 0.4],
    ]) {
      addBox(chassis, 0.44, 0.24, 0.2, tx, 0.12, tz, trackMat);
    }
    addBox(chassis, 0.98, 0.32, 0.68, 0, 0.28, 0, houseMat);
    // Glowing rear nuclear reactor core!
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
    // Combat Tank, Siege Tank, Launcher, Sonic Tank, Deviator
    const big = type === 'siege_tank';
    const len = big ? 0.92 : 0.78;
    const wid = big ? 0.68 : 0.56;

    // Dual armored tracks
    addBox(chassis, len, 0.18, 0.15, 0, 0.1, -wid * 0.5 + 0.06, trackMat);
    addBox(chassis, len, 0.18, 0.15, 0, 0.1, wid * 0.5 - 0.06, trackMat);
    for (const side of [-1,1]) {
      addBox(chassis,len*.82,.085,.115,0,.24,side*(wid*.5-.07),houseDarkMat);
      addBox(chassis,.05,.05,.075,len*.41,.26,side*(wid*.5-.07),cyanGlow,false);
    }
    // Main armored glacis hull
    addBox(chassis, len - 0.08, 0.22, wid - 0.2, 0, 0.22, 0, houseMat);
    addBox(chassis, 0.18, 0.12, wid - 0.28, -len * 0.34, 0.34, 0, darkSteelMat);

    const turret = new THREE.Group();
    turret.position.set(0, 0.42, 0);
    const barrel = new THREE.Group();

    if (type === 'combat_tank') {
      addCyl(turret,.175,.235,.2,8,-.02,0,0,houseLightMat);
      addCyl(turret, 0.09, 0.1, 0.08, 8, -0.06, 0.13, -0.06, darkSteelMat);
      const b = addCyl(barrel, 0.04, 0.05, 0.56, 8, 0.38, 0, 0, steelMat);
      b.rotation.z = Math.PI * 0.5;
    } else if (type === 'siege_tank') {
      addBox(turret, 0.54, 0.26, 0.48, -0.02, 0.02, 0, houseLightMat);
      addBox(turret,.31,.05,.32,-.06,.17,0,houseDarkMat);
      for (const side of [-1,1]) addBox(barrel,.14,.12,.12,.84,.02,side*.11,darkSteelMat);
      const b1 = addCyl(barrel, 0.045, 0.055, 0.80, 8, 0.44, 0.02, -0.11, steelMat);
      b1.rotation.z = Math.PI * 0.5;
      const b2 = addCyl(barrel, 0.045, 0.055, 0.80, 8, 0.44, 0.02, 0.11, steelMat);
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
