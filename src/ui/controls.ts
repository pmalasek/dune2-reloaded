import { UNITS } from '../data/definitions';
import { GameState, Unit } from '../types';

export const actions = {
  build: ['Stavět', 'KeyB'],
  attack: ['Útok v pohybu', 'KeyQ'],
  stop: ['Stop', 'KeyX'],
  guard: ['Hlídat', 'KeyG'],
  deploy: ['Rozložit MCV', 'KeyE'],
  army: ['Armáda', 'F2'],
  harvesters: ['Těžaři', 'Period'],
  home: ['Základna', 'KeyH'],
  reset: ['Výchozí pohled', 'KeyR'],
  pause: ['Pauza', 'KeyP'],
  left: ['Otočit vlevo', 'KeyZ'],
  right: ['Otočit vpravo', 'KeyC'],
} as const;

export type Action = keyof typeof actions;
type Bindings = Record<Action, string>;
export const actionIds = Object.keys(actions) as Action[];
const defaults = () => Object.fromEntries(actionIds.map(id => [id, actions[id][1]])) as Bindings;
const codes = [...'BCEFGHIJKLMNOPQRTUVXYZ'].map(k => 'Key' + k).concat('Period', 'Comma', 'F2');
const storageKey = 'arrakis.controls.v1';

export function keyName(code: string): string {
  return code === 'Period' ? '.' : code === 'Comma' ? ',' : code.replace('Key', '');
}

export function loadSettings() {
  const settings = {
    keys: defaults(), speed: 1, scale: 1, edge: true, touchpad: false, low: false,
    reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    for (const key of ['edge', 'touchpad', 'low', 'reduced'] as const) {
      if (typeof saved[key] === 'boolean') settings[key] = saved[key];
    }
    if ([0.5, 1, 1.5, 2].includes(saved.speed)) settings.speed = saved.speed;
    if ([1, 1.1, 1.25].includes(saved.scale)) settings.scale = saved.scale;
    if (saved.keys && !saved.keys.build) {
      const used = Object.values(saved.keys);
      saved.keys.build = codes.find(code => !used.includes(code));
    }
    const bindings = actionIds.map(id => saved.keys?.[id]);
    if (bindings.every(code => codes.includes(code)) && new Set(bindings).size === actionIds.length) {
      for (const id of actionIds) settings.keys[id] = saved.keys[id];
    }
  } catch { /* Storage may be disabled. */ }
  return settings;
}
export type Settings = ReturnType<typeof loadSettings>;

export function saveSettings(settings: Settings) {
  try { localStorage.setItem(storageKey, JSON.stringify(settings)); } catch { /* session only */ }
}

// Screen coordinates: positive x points right, positive y points down.
export function edgeDirection(x: number, y: number, width: number, height: number) {
  const margin = 20;
  if (x < 0 || x >= width || y < 0 || y >= height) return null;
  const dx = x < margin ? -1 : x >= width - margin ? 1 : 0;
  const dy = y < margin ? -1 : y >= height - margin ? 1 : 0;
  if (!dx && !dy) return null;
  const cursor = (dy < 0 ? 'n' : dy > 0 ? 's' : '') + (dx < 0 ? 'w' : dx > 0 ? 'e' : '') + '-resize';
  return { dx, dy, cursor };
}

export function cancelTarget(state: GameState) {
  const wasTargeting = Boolean(state.placingBuilding || state.attackMoveMode || state.superweaponTargetMode);
  state.placingBuilding = null;
  state.attackMoveMode = false;
  state.superweaponTargetMode = false;
  return wasTargeting;
}

export function unitActions(units: Unit[]): Action[] {
  const result: Action[] = [];
  const combat = units.some(u => UNITS[u.type].weapon);
  if (combat) result.push('attack');
  if (units.length) result.push('stop');
  if (combat) result.push('guard');
  if (units.length === 1 && units[0].type === 'mcv') result.push('deploy');
  return result;
}

export function showOptions(
  dialog: HTMLDialogElement, settings: Settings, changed: () => void,
) {
  const select = (id: string, label: string, values: number[], value: number, unit: string) =>
    `<label>${label}<select id="${id}">${values.map(n =>
      `<option value="${n}" ${n === value ? 'selected' : ''}>${unit === '%' ? Math.round(n * 100) : n}${unit}</option>`
    ).join('')}</select></label>`;
  const toggle = (id: string, label: string, value: boolean) =>
    `<label>${label}<input type="checkbox" id="${id}" ${value ? 'checked' : ''}></label>`;
  dialog.innerHTML = `
    <h2>Ovládání a nastavení</h2>
    <div class="settings">
      ${select('scale', 'Velikost rozhraní', [1, 1.1, 1.25], settings.scale, '%')}
      ${select('speed', 'Rychlost kamery', [0.5, 1, 1.5, 2], settings.speed, '×')}
      ${toggle('edge', 'Posun myší u okrajů', settings.edge)}
      ${toggle('touchpad', 'Touchpad · posun dvěma prsty', settings.touchpad)}
      ${toggle('reduced', 'Omezit otřesy a záblesky', settings.reduced)}
      ${toggle('low', 'Úsporná grafika', settings.low)}
    </div>
    <h3>Klávesy</h3>
    <p>Obsazené klávesy se při změně prohodí. Písmena označují polohy na klávesnici QWERTY.</p>
    <div class="settings">${actionIds.map(id => `<label>${actions[id][0]}
      <select data-action="${id}">${codes.map(k => `<option value="${k}">${keyName(k)}</option>`).join('')}</select></label>`).join('')}
      <button id="reset-keys">Výchozí klávesy</button>
    </div>
    <h3>Bojiště</h3>
    <dl>
      <dt>Levé tlačítko</dt><dd>Výběr, tažení pro skupinu. Shift upraví výběr, dvojklik vybere viditelné jednotky stejného typu.</dd>
      <dt>Pravé tlačítko</dt><dd>Přesun, útok, těžba, oprava nebo shromaždiště. Tažením rozestavíte linii. Shift přidá bod k trase.</dd>
      <dt>Posun mapy</dt><dd>Podržte kurzor u okraje bojiště nebo táhněte stisknutým kolečkem. Když není nic vybráno, můžete táhnout i pravým tlačítkem. Tlačítko Okraje přepíná posun u okrajů.</dd>
      <dt>Radar</dt><dd>Levým tlačítkem přesuňte kameru nebo potvrďte útok v pohybu. Pravým vydejte rozkaz.</dd>
      <dt>Stavět</dt><dd>Vyberte stavitele, budovu a místo na skále. Zaplatíte po potvrzení místa. Se Shiftem můžete položit více stejných staveb. Pravé tlačítko ukončí náhled.</dd>
      <dt>Staveniště</dt><dd>Vyberte stavitele a pravým klikněte na staveniště pro pomoc nebo pokračování. Shift přidá práci za ostatní. Levým vyberte staveniště pro zrušení a vrácení kreditů.</dd>
      <dt>Výroba</dt><dd>Vyberte budovu a klikněte na jednotku. Pravým tlačítkem na kartě zrušíte objednávku. Stavební dvůr vyrábí stavitele, rafinérie těžaře. Tab nad bojištěm přepíná nabídku.</dd>
      <dt>Touchpad</dt><dd>Zapněte posun dvěma prsty. Pro přiblížení použijte gesto sevření či rozevření prstů nebo držte Ctrl při posunu.</dd>
      <dt>Ctrl + 1–9</dt><dd>Uložit skupinu. Číslo ji vybere, dvojstisk vycentruje. Skupinu uložíte také tlačítkem +.</dd>
      <dt>WASD / šipky</dt><dd>Kameru posunete také mezerníkem a tažením levým tlačítkem. Alt a tažení otáčí pohled. Kolečko přiblíží místo pod kurzorem.</dd>
      <dt>Enter</dt><dd>Otevře Cheat konzoli (např. spice must flow, prescience, instant build, god mode).</dd>
      <dt>Esc</dt><dd>Zavřít okno, zrušit zaměřování, zrušit výběr nebo otevřít menu.</dd>
    </dl>
    <button class="btn-primary" id="btn-close-help">Hotovo</button>`;
  const update = () => {
    dialog.querySelectorAll<HTMLSelectElement>('[data-action]').forEach(el => {
      el.value = settings.keys[el.dataset.action as Action];
    });
  };
  const save = () => {
    update();
    saveSettings(settings);
    changed();
  };
  update();
  dialog.onchange = event => {
    const el = event.target as HTMLSelectElement | HTMLInputElement;
    const action = el.dataset.action as Action | undefined;
    if (action) {
      const other = actionIds.find(id => settings.keys[id] === el.value);
      if (other) settings.keys[other] = settings.keys[action];
      settings.keys[action] = el.value;
    } else if (el.id === 'speed' || el.id === 'scale') {
      settings[el.id] = Number(el.value);
    } else if (el.id === 'touchpad' || el.id === 'edge' || el.id === 'low' || el.id === 'reduced') {
      settings[el.id] = (el as HTMLInputElement).checked;
    }
    save();
  };
  dialog.querySelector('#reset-keys')!.addEventListener('click', () => { settings.keys = defaults(); save(); });
  dialog.querySelector('#btn-close-help')!.addEventListener('click', () => dialog.close());
}
