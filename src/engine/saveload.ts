import { DIFFICULTIES, HOUSES } from '../data/definitions';
import {
  DifficultyId,
  GameState,
  PlayableHouseId,
  Projectile,
  TerrainType,
  Tile,
} from '../types';

export type SaveSlotId = 'quick' | 'slot-1' | 'slot-2' | 'slot-3' | 'slot-4';

export interface SaveSlotConfig {
  id: SaveSlotId;
  label: string;
}

export const SAVE_SLOTS: SaveSlotConfig[] = [
  { id: 'quick', label: 'Rychlé uložení' },
  { id: 'slot-1', label: 'Pozice 1' },
  { id: 'slot-2', label: 'Pozice 2' },
  { id: 'slot-3', label: 'Pozice 3' },
  { id: 'slot-4', label: 'Pozice 4' },
];

export interface SaveSlotMeta {
  slotId: SaveSlotId;
  label: string;
  savedAt: number;
  house: PlayableHouseId;
  level: number;
  regionName: string;
  missionTitle: string;
  difficulty: DifficultyId;
  battleTime: number;
  credits: number;
  cheatsUsed: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const SAVE_PREFIX = 'dune2_arrakis_save_v1_';
const META_INDEX_KEY = 'dune2_arrakis_save_index_v1';

const TERRAIN_TYPES: TerrainType[] = [
  'sand',
  'dunes',
  'spice_thin',
  'spice_thick',
  'rock',
  'concrete',
  'mountain',
];

type PackedTile = [number, number, number, number, number, number, number];

type SerializedProjectile = Omit<Projectile, 'hitIds'> & {
  hitIds?: number[];
};

export interface SerializedSavePayload {
  version: 1;
  meta: SaveSlotMeta;
  state: Omit<GameState, 'tiles' | 'projectiles'> & {
    packedTiles: PackedTile[];
    projectiles: SerializedProjectile[];
  };
}

function getStorage(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // ignore
  }
  return null;
}

function packTiles(tiles: Tile[]): PackedTile[] {
  return tiles.map((t) => {
    const tIdx = Math.max(0, TERRAIN_TYPES.indexOf(t.terrain));
    const flags = (t.explored ? 1 : 0) | (t.visible ? 2 : 0);
    const concrete =
      t.concreteOwner === 'player'
        ? 1
        : t.concreteOwner === 'enemy'
          ? 2
          : t.concreteOwner === 'enemy2'
            ? 3
            : t.concreteOwner === 'enemy3'
              ? 4
              : 0;
    return [
      tIdx,
      Math.round(t.spice * 10) / 10,
      t.variant,
      Math.round(t.elevation * 100) / 100,
      flags,
      t.buildingId ?? -1,
      concrete,
    ];
  });
}

function unpackTiles(packed: PackedTile[], width: number, height: number): Tile[] {
  const tiles: Tile[] = new Array(width * height);
  for (let i = 0; i < packed.length && i < tiles.length; i++) {
    const [tIdx, spice, variant, elevation, flags, buildingId, concrete] = packed[i];
    const x = i % width;
    const y = (i - x) / width;
    tiles[i] = {
      x,
      y,
      terrain: TERRAIN_TYPES[tIdx] ?? 'sand',
      spice,
      variant,
      elevation,
      explored: (flags & 1) !== 0,
      visible: (flags & 2) !== 0,
      buildingId: buildingId >= 0 ? buildingId : null,
      concreteOwner:
        concrete === 1
          ? 'player'
          : concrete === 2
            ? 'enemy'
            : concrete === 3
              ? 'enemy2'
              : concrete === 4
                ? 'enemy3'
                : null,
    };
  }
  return tiles;
}

export function buildSaveMeta(slotId: SaveSlotId, state: GameState, customLabel?: string): SaveSlotMeta {
  const slotDef = SAVE_SLOTS.find((s) => s.id === slotId);
  return {
    slotId,
    label: customLabel?.trim() || slotDef?.label || slotId,
    savedAt: Date.now(),
    house: state.playerHouse,
    level: state.mission.level,
    regionName: state.mission.regionName,
    missionTitle: state.mission.title,
    difficulty: state.difficulty,
    battleTime: Math.floor(state.time),
    credits: Math.floor(state.playerEcon.credits),
    cheatsUsed: Boolean(state.cheats?.used),
  };
}

export function serializeGameState(
  slotId: SaveSlotId,
  state: GameState,
  customLabel?: string
): SerializedSavePayload {
  const { tiles, projectiles, ...rest } = state;
  const cloned = JSON.parse(JSON.stringify(rest)) as Omit<GameState, 'tiles' | 'projectiles'>;
  cloned.paused = false;
  cloned.placingBuilding = null;
  cloned.attackMoveMode = false;
  cloned.superweaponTargetMode = false;
  cloned.selectedSiteId = null;
  cloned.screenShake = 0;
  cloned.fogDirty = true;
  cloned.minimapDirty = true;
  cloned.terrainDirtyTiles = [];

  const serializedProjectiles: SerializedProjectile[] = projectiles.map((p) => {
    const { hitIds, ...pRest } = p;
    return hitIds ? { ...pRest, hitIds: Array.from(hitIds) } : { ...pRest };
  });

  return {
    version: 1,
    meta: buildSaveMeta(slotId, state, customLabel),
    state: {
      ...cloned,
      packedTiles: packTiles(tiles),
      projectiles: serializedProjectiles,
    },
  };
}

export function deserializeGameState(payload: SerializedSavePayload): GameState {
  if (!payload || payload.version !== 1 || !payload.state || !Array.isArray(payload.state.packedTiles)) {
    throw new Error('Neplatný formát uložené hry.');
  }
  const { packedTiles, projectiles, ...rest } = payload.state;
  const cloned = JSON.parse(JSON.stringify(rest)) as Omit<GameState, 'tiles' | 'projectiles'>;
  const tiles = unpackTiles(packedTiles, cloned.mapWidth, cloned.mapHeight);
  const restoredProjectiles: Projectile[] = (projectiles ?? []).map((p) => {
    const { hitIds, ...pRest } = p;
    return hitIds ? { ...pRest, hitIds: new Set(hitIds) } : { ...pRest };
  });

  const enemyFactions =
    Array.isArray(cloned.enemyFactions) && cloned.enemyFactions.length > 0
      ? cloned.enemyFactions
      : [
          {
            team: 'enemy' as const,
            house: cloned.mission.enemyHouse,
            econ: cloned.enemyEcon,
            aiState: cloned.aiState,
          },
        ];

  return {
    ...cloned,
    difficulty: cloned.difficulty ?? 'normal',
    diplomacy: cloned.diplomacy ?? 'coalition',
    isSkirmish: Boolean(cloned.isSkirmish),
    mapArchetype: cloned.mapArchetype ?? 'open_desert',
    enemyFactions,
    enemyEcon: enemyFactions[0].econ,
    aiState: enemyFactions[0].aiState,
    cheats: cloned.cheats ?? { revealMap: false, instantBuild: false, godMode: false, used: false },
    tiles,
    projectiles: restoredProjectiles,
    paused: false,
    placingBuilding: null,
    attackMoveMode: false,
    superweaponTargetMode: false,
    selectedSiteId: null,
    screenShake: 0,
    fogDirty: true,
    minimapDirty: true,
    terrainDirtyTiles: [],
  };
}

function readMetaIndex(store: StorageLike): Partial<Record<SaveSlotId, SaveSlotMeta>> {
  try {
    const raw = store.getItem(META_INDEX_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore corrupt index
  }
  return {};
}

function writeMetaIndex(store: StorageLike, index: Partial<Record<SaveSlotId, SaveSlotMeta>>): void {
  try {
    store.setItem(META_INDEX_KEY, JSON.stringify(index));
  } catch {
    // ignore
  }
}

export function saveGameToSlot(
  slotId: SaveSlotId,
  state: GameState,
  customLabel?: string,
  storage?: StorageLike
): { ok: boolean; meta?: SaveSlotMeta; error?: string } {
  const store = getStorage(storage);
  if (!store) return { ok: false, error: 'Úložiště prohlížeče není dostupné.' };
  try {
    const payload = serializeGameState(slotId, state, customLabel);
    store.setItem(SAVE_PREFIX + slotId, JSON.stringify(payload));
    const idx = readMetaIndex(store);
    idx[slotId] = payload.meta;
    writeMetaIndex(store, idx);
    return { ok: true, meta: payload.meta };
  } catch {
    return { ok: false, error: 'Nepodařilo se uložit hru (nedostatek místa v úložišti).' };
  }
}

export function loadGameFromSlot(slotId: SaveSlotId, storage?: StorageLike): GameState | null {
  const store = getStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(SAVE_PREFIX + slotId);
    if (!raw) return null;
    const payload = JSON.parse(raw) as SerializedSavePayload;
    return deserializeGameState(payload);
  } catch {
    return null;
  }
}

export function deleteSaveSlot(slotId: SaveSlotId, storage?: StorageLike): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.removeItem(SAVE_PREFIX + slotId);
    const idx = readMetaIndex(store);
    delete idx[slotId];
    writeMetaIndex(store, idx);
  } catch {
    // ignore
  }
}

export function listSaveSlots(
  storage?: StorageLike
): Array<{ slotId: SaveSlotId; defaultLabel: string; meta: SaveSlotMeta | null }> {
  const store = getStorage(storage);
  const idx = store ? readMetaIndex(store) : {};
  return SAVE_SLOTS.map((slot) => {
    let meta = idx[slot.id] ?? null;
    // Fallback check if save exists without index entry
    if (!meta && store) {
      try {
        const raw = store.getItem(SAVE_PREFIX + slot.id);
        if (raw) {
          const parsed = JSON.parse(raw) as SerializedSavePayload;
          if (parsed?.meta) meta = parsed.meta;
        }
      } catch {
        meta = null;
      }
    }
    return { slotId: slot.id, defaultLabel: slot.label, meta };
  });
}

export function hasAnySave(storage?: StorageLike): boolean {
  return listSaveSlots(storage).some((s) => s.meta !== null);
}

export function formatSaveSummary(meta: SaveSlotMeta): string {
  const house = HOUSES[meta.house]?.name ?? meta.house;
  const diff = DIFFICULTIES[meta.difficulty]?.name ?? meta.difficulty;
  const mins = Math.floor(meta.battleTime / 60);
  const secs = String(meta.battleTime % 60).padStart(2, '0');
  return `${house} · Mise ${meta.level} (${meta.regionName}) · ${diff} · ${mins}:${secs} · ${meta.credits} kr.`;
}
