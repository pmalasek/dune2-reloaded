import { HOUSES, UNITS } from '../data/definitions';
import { GameState, UnitType } from '../types';
import { pushAlert, SimCallbacks, spawnUnit, updateFogOfWar } from './simulation';

export const CHEAT_SECRET = 'cheater';

export function feedCheatSecret(buffer: string, key: string): { buffer: string; unlocked: boolean } {
  if (key.length !== 1 || !/^[a-z]$/i.test(key)) {
    return { buffer, unlocked: false };
  }
  const next = (buffer + key.toLowerCase()).slice(-16);
  if (next.endsWith(CHEAT_SECRET)) {
    return { buffer: '', unlocked: true };
  }
  return { buffer: next, unlocked: false };
}

export interface CheatDef {
  id: string;
  code: string;
  aliases: string[];
  label: string;
  description: string;
  isToggle?: boolean;
  isActive?: (state: GameState) => boolean;
}

export const CHEAT_DEFS: CheatDef[] = [
  {
    id: 'credits',
    code: 'spice must flow',
    aliases: ['melange', 'money', 'credits'],
    label: '+5 000 kreditů',
    description: 'Okamžitě přidá 5 000 kreditů do pokladny.',
  },
  {
    id: 'reveal',
    code: 'prescience',
    aliases: ['show me the map', 'black sheep wall', 'map'],
    label: 'Odhalit mapu',
    description: 'Přepíná mlhu války a odhalí celý Arrakis včetně nepřítele.',
    isToggle: true,
    isActive: (s) => s.cheats.revealMap,
  },
  {
    id: 'instant',
    code: 'instant build',
    aliases: ['choam', 'operation cwal', 'fast'],
    label: 'Okamžitá stavba',
    description: 'Přepíná bleskové dokončení všech staveb a výroby jednotek.',
    isToggle: true,
    isActive: (s) => s.cheats.instantBuild,
  },
  {
    id: 'god',
    code: 'god mode',
    aliases: ['shield', 'power overwhelming', 'immortal'],
    label: 'Nesmrtelnost',
    description: 'Přepíná nezranitelnost všech tvých budov a jednotek.',
    isToggle: true,
    isActive: (s) => s.cheats.godMode,
  },
  {
    id: 'repair',
    code: 'repair all',
    aliases: ['heal', 'fix'],
    label: 'Opravit vše',
    description: 'Plně opraví a uzdraví všechny tvoje budovy a jednotky.',
  },
  {
    id: 'superweapon',
    code: 'superweapon',
    aliases: ['palace', 'death hand'],
    label: 'Nabít Palác',
    description: 'Okamžitě nabije superzbraň Paláce rodu.',
  },
  {
    id: 'fremen',
    code: 'fremen',
    aliases: ['fedaykin'],
    label: 'Oddíl Fremenů',
    description: 'Přivolá 5 elitních pouštních Fremenů k tvé základně.',
  },
  {
    id: 'heavy',
    code: 'heavy metal',
    aliases: ['tank', 'devastator', 'sonic', 'deviator'],
    label: 'Speciální tank',
    description: 'Vysadí u základny unikátní těžký tank tvého rodu.',
  },
  {
    id: 'win',
    code: 'i win',
    aliases: ['emperor', 'there is no cow level', 'victory'],
    label: 'Vyhrát misi',
    description: 'Okamžitě dokončí aktuální misi jako vítězství.',
  },
];

export interface CheatResult {
  ok: boolean;
  message: string;
}

export function executeCheat(
  state: GameState,
  rawInput: string,
  cb?: SimCallbacks
): CheatResult {
  const norm = rawInput.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!norm) {
    return { ok: false, message: 'Zadejte cheat kód nebo vyberte akci ze seznamu.' };
  }

  const def = CHEAT_DEFS.find(
    (c) => c.code === norm || c.id === norm || c.aliases.includes(norm)
  );
  if (!def) {
    cb?.onSound?.('alert');
    return { ok: false, message: `Neznámý kód „${rawInput.trim()}“.` };
  }

  state.cheats.used = true;
  const anchorX = Math.min(state.mapWidth - 2, state.playerBaseX + 3.5);
  const anchorY = Math.min(state.mapHeight - 2, state.playerBaseY + 4.5);

  switch (def.id) {
    case 'credits': {
      state.playerEcon.credits += 5000;
      state.playerEcon.displayCredits = state.playerEcon.credits;
      const msg = 'CHEAT: +5 000 kreditů („Koření musí proudit!“)';
      pushAlert(state, msg, 'success');
      cb?.onSound?.('ready');
      return { ok: true, message: msg };
    }

    case 'reveal': {
      state.cheats.revealMap = !state.cheats.revealMap;
      state.fogDirty = true;
      state.minimapDirty = true;
      updateFogOfWar(state);
      const msg = state.cheats.revealMap
        ? 'CHEAT: Celá mapa Arrakisu odhalena (Prescience ZAP).'
        : 'CHEAT: Mlha války obnovena (Prescience VYP).';
      pushAlert(state, msg, 'info');
      cb?.onSound?.('select');
      return { ok: true, message: msg };
    }

    case 'instant': {
      state.cheats.instantBuild = !state.cheats.instantBuild;
      const msg = state.cheats.instantBuild
        ? 'CHEAT: Okamžitá stavba a výroba ZAPNUTA.'
        : 'CHEAT: Okamžitá stavba a výroba VYPNUTA.';
      pushAlert(state, msg, 'info');
      cb?.onSound?.('select');
      return { ok: true, message: msg };
    }

    case 'god': {
      state.cheats.godMode = !state.cheats.godMode;
      const msg = state.cheats.godMode
        ? 'CHEAT: Nesmrtelnost tvých sil ZAPNUTA.'
        : 'CHEAT: Nesmrtelnost VYPNUTA.';
      pushAlert(state, msg, 'info');
      cb?.onSound?.('select');
      return { ok: true, message: msg };
    }

    case 'repair': {
      for (const b of state.buildings) {
        if (b.team === 'player') b.hp = b.maxHp;
      }
      for (const u of state.units) {
        if (u.team === 'player') u.hp = u.maxHp;
      }
      const msg = 'CHEAT: Všechny tvoje budovy a jednotky jsou na 100 % HP.';
      pushAlert(state, msg, 'success');
      cb?.onSound?.('ready');
      return { ok: true, message: msg };
    }

    case 'superweapon': {
      const palace = state.buildings.find((b) => b.team === 'player' && b.type === 'palace');
      if (!palace) {
        cb?.onSound?.('alert');
        return { ok: false, message: 'Nejprve postavte Palác rodu (nebo použijte „instant build“).' };
      }
      palace.superweaponCooldown = 0;
      const msg = `CHEAT: Superzbraň ${HOUSES[state.playerHouse].superweaponName} je okamžitě připravena!`;
      pushAlert(state, msg, 'success', palace.tileX + 1.5, palace.tileY + 1.5);
      cb?.onSound?.('ready');
      return { ok: true, message: msg };
    }

    case 'fremen': {
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const u = spawnUnit(
          state,
          'fremen',
          anchorX + Math.cos(a) * 1.1,
          anchorY + Math.sin(a) * 1.1,
          'player',
          state.playerHouse
        );
        u.order = 'guard';
      }
      const msg = 'CHEAT: Oddíl 5 pouštních Fremenů přivolán k základně!';
      pushAlert(state, msg, 'success', anchorX, anchorY);
      cb?.onSound?.('ready');
      return { ok: true, message: msg };
    }

    case 'heavy': {
      const special: UnitType = HOUSES[state.playerHouse].specialUnit;
      const u = spawnUnit(state, special, anchorX, anchorY, 'player', state.playerHouse);
      u.order = 'guard';
      const msg = `CHEAT: Vysazen speciální tank ${UNITS[special].name}!`;
      pushAlert(state, msg, 'success', u.x, u.y);
      cb?.onSound?.('ready');
      return { ok: true, message: msg };
    }

    case 'win': {
      state.status = 'victory';
      const msg = 'CHEAT: Okamžité vítězství v misi!';
      pushAlert(state, msg, 'success');
      cb?.onSound?.('ready');
      return { ok: true, message: msg };
    }

    default:
      return { ok: false, message: 'Neznámý cheat.' };
  }
}
