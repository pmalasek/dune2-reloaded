import { HOUSES } from '../data/definitions';
import { ARRAKIS_REGIONS, getMissionForHouse } from '../data/missions';
import { CampaignProgress, GameState, HouseId, PlayableHouseId } from '../types';

export function houseEmblemSvg(house: PlayableHouseId): string {
  const h = HOUSES[house];
  if (house === 'atreides') {
    return `<svg viewBox="0 0 100 100" class="house-crest">
      <polygon points="50,4 94,25 84,84 50,96 16,84 6,25" fill="${h.colorDark}" stroke="${h.colorLight}" stroke-width="3"/>
      <path d="M50 18 L66 36 L82 34 L67 54 L76 74 L50 64 L24 74 L33 54 L18 34 L34 36 Z" fill="#f5d16e" stroke="#1b1409" stroke-width="2"/>
      <circle cx="50" cy="40" r="6" fill="${h.colorDark}"/>
    </svg>`;
  }
  if (house === 'harkonnen') {
    return `<svg viewBox="0 0 100 100" class="house-crest">
      <polygon points="50,4 94,25 84,84 50,96 16,84 6,25" fill="${h.colorDark}" stroke="${h.colorLight}" stroke-width="3"/>
      <path d="M22 38 C16 20 35 16 42 32 L50 26 L58 32 C65 16 84 20 78 38 C74 48 64 46 62 56 L50 78 L38 56 C36 46 26 48 22 38 Z" fill="#e6e6e6" stroke="#260909" stroke-width="2"/>
      <circle cx="42" cy="48" r="3.5" fill="#ff3b3b"/>
      <circle cx="58" cy="48" r="3.5" fill="#ff3b3b"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 100 100" class="house-crest">
    <polygon points="50,4 94,25 84,84 50,96 16,84 6,25" fill="${h.colorDark}" stroke="${h.colorLight}" stroke-width="3"/>
    <path d="M50 18 C68 18 76 34 64 48 C54 58 68 68 50 82 C32 68 46 58 36 48 C24 34 32 18 50 18 Z" fill="#ffd666" stroke="#0d2614" stroke-width="2"/>
    <circle cx="43" cy="34" r="3" fill="#0d2614"/>
    <circle cx="57" cy="34" r="3" fill="#0d2614"/>
    <path d="M46 44 L50 54 L54 44" fill="none" stroke="#ff4d4d" stroke-width="2.5"/>
  </svg>`;
}

function mentatPortraitSvg(house: PlayableHouseId): string {
  const h = HOUSES[house];
  return `<svg viewBox="0 0 80 80" class="mentat-avatar">
    <rect width="80" height="80" fill="#18130e"/>
    <circle cx="40" cy="42" r="26" fill="${h.colorDark}" opacity="0.45"/>
    <path d="M16 78 C20 56 60 56 64 78 Z" fill="${h.color}"/>
    <ellipse cx="40" cy="34" rx="15" ry="18" fill="#d9b38c"/>
    <path d="M25 28 C27 14 53 14 55 28 C50 22 30 22 25 28 Z" fill="${house === 'atreides' ? '#c8cfd6' : house === 'harkonnen' ? '#3d1d1d' : '#243b2a'}"/>
    <rect x="31" y="31" width="6" height="3" fill="${house === 'ordos' ? '#5cff7a' : '#222'}"/>
    <rect x="43" y="31" width="6" height="3" fill="${house === 'ordos' ? '#5cff7a' : '#222'}"/>
    <path d="M35 44 Q40 47 45 44" stroke="#633e2b" stroke-width="2" fill="none"/>
    <rect x="28" y="61" width="24" height="5" fill="#e8b642"/>
  </svg>`;
}

export function renderTitleScreen(
  container: HTMLElement,
  progress: CampaignProgress,
  onSelectHouse: (house: PlayableHouseId) => void
): void {
  const houses: PlayableHouseId[] = ['atreides', 'harkonnen', 'ordos'];
  container.innerHTML = `
    <div class="screen-full">
      <div class="dune-title">
        <h1>DUNE II</h1>
        <div class="tagline">Arrakis Reborn — Modernizovaná RTS Kampaň</div>
        <div class="quote">„Kdo ovládá koření, ovládá celý vesmír.“</div>
      </div>
      <div class="house-grid">
        ${houses
          .map((id) => {
            const h = HOUSES[id];
            const done = progress.completedLevels[id]?.length ?? 0;
            return `
              <div class="house-card" style="--card-accent: ${h.colorLight}">
                ${houseEmblemSvg(id)}
                <h2>${h.name}</h2>
                <div class="house-sub">${h.subtitle}</div>
                <p>${h.description}</p>
                <ul>
                  ${h.strengths.map((s) => `<li>${s}</li>`).join('')}
                </ul>
                <div class="house-progress">Kampaň: ${done} / 9 sektorů dobyto</div>
                <button class="btn-primary" data-house="${id}">Vést ${h.name}</button>
              </div>
            `;
          })
          .join('')}
      </div>
    </div>
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-house]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const house = btn.dataset.house as PlayableHouseId;
      onSelectHouse(house);
    });
  });
}

export function renderCampaignMapScreen(
  container: HTMLElement,
  house: PlayableHouseId,
  progress: CampaignProgress,
  selectedLevel: number,
  unlockAll: boolean,
  callbacks: {
    onBack: () => void;
    onSelectLevel: (level: number) => void;
    onToggleUnlockAll: () => void;
    onLaunchMission: (level: number) => void;
  }
): void {
  const hDef = HOUSES[house];
  const completed = new Set(progress.completedLevels[house] ?? []);
  const maxUnlocked = unlockAll ? 9 : Math.min(9, completed.size + 1);
  const currentLevel = Math.min(selectedLevel, maxUnlocked);
  const mission = getMissionForHouse(house, currentLevel);
  const enemyHouseDef = HOUSES[mission.enemyHouse];

  const getRegionOwnerColor = (level: number): string => {
    if (completed.has(level)) return hDef.color;
    const m = getMissionForHouse(house, level);
    const enemyColor = HOUSES[m.enemyHouse].colorDark;
    return level <= maxUnlocked ? enemyColor : '#3a2d1e';
  };

  container.innerHTML = `
    <div class="map-screen">
      <div class="map-topbar">
        <div class="map-topbar-left">
          <button class="btn-secondary" id="btn-back-houses">← Výběr rodu</button>
          <h2>${hDef.name} — Taktická mapa Arrakisu (${completed.size}/9)</h2>
        </div>
        <div class="topbar-group">
          <button class="btn-secondary" id="btn-toggle-unlock">
            ${unlockAll ? '🔓 Všechny mise odemčeny' : '🔒 Postupná kampaň (Odemknout vše)'}
          </button>
        </div>
      </div>

      <div class="map-layout">
        <div class="arrakis-map-wrap">
          <svg viewBox="0 0 1000 580" class="arrakis-svg">
            <defs>
              <radialGradient id="planetBg" cx="50%" cy="48%" r="54%">
                <stop offset="0%" stop-color="#c9904a"/>
                <stop offset="68%" stop-color="#8c5823"/>
                <stop offset="100%" stop-color="#2b180b"/>
              </radialGradient>
            </defs>
            <rect x="20" y="20" width="960" height="540" rx="22" fill="url(#planetBg)" stroke="#705434" stroke-width="4"/>
            <!-- Subtle tactical latitude/longitude grid -->
            <g stroke="rgba(255, 224, 150, 0.12)" stroke-width="1">
              <line x1="20" y1="150" x2="980" y2="150"/>
              <line x1="20" y1="290" x2="980" y2="290"/>
              <line x1="20" y1="430" x2="980" y2="430"/>
              <line x1="250" y1="20" x2="250" y2="560"/>
              <line x1="500" y1="20" x2="500" y2="560"/>
              <line x1="750" y1="20" x2="750" y2="560"/>
            </g>

            ${ARRAKIS_REGIONS.map((reg) => {
              const isDone = completed.has(reg.level);
              const isUnlocked = reg.level <= maxUnlocked;
              const isNext = !isDone && reg.level === maxUnlocked;
              const isSel = reg.level === currentLevel;
              const pts = reg.polygon.map(([x, y]) => `${x},${y}`).join(' ');
              const cls = [
                'region-poly',
                !isUnlocked ? 'locked' : '',
                isNext ? 'available' : '',
                isSel ? 'selected' : '',
              ].join(' ');
              return `
                <g data-region-level="${reg.level}" role="button" tabindex="${isUnlocked ? 0 : -1}" aria-label="${reg.level}. ${reg.name}">
                  <polygon points="${pts}" fill="${getRegionOwnerColor(reg.level)}" fill-opacity="${isDone ? 0.85 : 0.72}" class="${cls}"/>
                  <text x="${reg.labelX}" y="${reg.labelY - 4}" class="region-label">${reg.level}. ${reg.name}</text>
                  <text x="${reg.labelX}" y="${reg.labelY + 14}" class="region-sub">
                    ${isDone ? '✓ DOBYTO' : isUnlocked ? '⚔ PŘIPRAVENO' : '🔒 UZAMČENO'}
                  </text>
                </g>
              `;
            }).join('')}
          </svg>
        </div>

        <aside class="mentat-panel">
          <div class="mentat-header">
            ${mentatPortraitSvg(house)}
            <div>
              <div style="font-size:0.74rem;color:var(--amber);text-transform:uppercase;letter-spacing:0.1em;">
                ${hDef.mentatTitle}
              </div>
              <div style="font-size:1.12rem;font-weight:800;color:var(--text);">
                Mentat ${hDef.mentatName}
              </div>
              <div style="font-size:0.8rem;color:var(--text-dim);">
                Mise ${mission.level} • ${mission.regionName}
              </div>
            </div>
          </div>

          <div>
            <div style="font-size:1.1rem;font-weight:800;color:var(--amber-bright);">${mission.title}</div>
            <div style="font-size:0.8rem;color:var(--text-dim);">${mission.subtitle}</div>
          </div>

          <div class="mentat-brief">
            „${mission.briefing}“
          </div>

          <div class="brief-box">
            <strong>Cíl mise</strong>
            ${mission.objectiveText}
          </div>

          <div class="brief-box">
            <strong>Nepřátelská síla</strong>
            <span style="color:${enemyHouseDef.colorLight};font-weight:700;">${enemyHouseDef.name}</span>
            ${mission.secondEnemyHouse ? ` + <span style="color:${HOUSES[mission.secondEnemyHouse].colorLight};font-weight:700;">${HOUSES[mission.secondEnemyHouse].name}</span>` : ''}
            ${mission.hasSandworm ? ' • <span style="color:#ff9c5c;">⚠ Aktivita písečných červů!</span>' : ''}
          </div>

          <div class="brief-box">
            <strong>Nová technika / Odemčeno</strong>
            ${mission.unlocksText}
          </div>

          <button class="btn-primary" id="btn-launch-mission" style="margin-top:auto;padding:12px;">
            Zahájit misi ${mission.level} →
          </button>
        </aside>
      </div>
    </div>
  `;

  container.querySelector('#btn-back-houses')?.addEventListener('click', callbacks.onBack);
  container.querySelector('#btn-toggle-unlock')?.addEventListener('click', callbacks.onToggleUnlockAll);
  container.querySelector('#btn-launch-mission')?.addEventListener('click', () => {
    callbacks.onLaunchMission(currentLevel);
  });

  container.querySelectorAll<SVGGElement>('[data-region-level]').forEach((g) => {
    const activate = () => {
      const lvl = Number(g.dataset.regionLevel);
      if (lvl <= maxUnlocked) {
        callbacks.onSelectLevel(lvl);
      }
    };
    g.addEventListener('click', activate);
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate();
      }
    });
  });
}

export function renderEndMissionModal(
  state: GameState,
  onContinueMap: () => void,
  onRetry: () => void
): HTMLElement {
  const victory = state.status === 'victory';
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  const mins = Math.floor(state.time / 60);
  const secs = Math.floor(state.time % 60);

  wrap.innerHTML = `
    <div class="modal-card">
      <h2 style="color:${victory ? '#6dff84' : '#ff5e5e'}">
        ${victory ? '★ Mise splněna!' : '✖ Porážka na Arrakisu'}
      </h2>
      <p style="margin:0;color:var(--text-dim);font-size:0.9rem;">
        ${
          victory
            ? `Sektor ${state.mission.regionName} nyní patří pod prapor ${HOUSES[state.playerHouse].name}!`
            : `Vaše síly v sektoru ${state.mission.regionName} byly zničeny. Přeskupit a udeřit znovu!`
        }
      </p>
      <div class="stats-list">
        <span>Doba bitvy</span><span class="val">${mins}:${String(secs).padStart(2, '0')}</span>
        <span>Natěžené koření</span><span class="val">${Math.round(state.stats.spiceHarvested)} kr.</span>
        <span>Zničené nepřátelské jednotky</span><span class="val">${state.stats.unitsDestroyed}</span>
        <span>Zničené nepřátelské budovy</span><span class="val">${state.stats.buildingsDestroyed}</span>
        <span>Vlastní ztráty</span><span class="val">${state.stats.unitsLost}</span>
      </div>
      <div style="display:flex;gap:10px;justify-content:flex-end;">
        <button class="btn-secondary" id="btn-retry-mission">Hrát znovu</button>
        <button class="btn-primary" id="btn-back-map">Mapa Arrakisu →</button>
      </div>
    </div>
  `;

  wrap.querySelector('#btn-back-map')?.addEventListener('click', onContinueMap);
  wrap.querySelector('#btn-retry-mission')?.addEventListener('click', onRetry);
  return wrap;
}

export function renderHelpModal(onClose: () => void): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = `
    <div class="modal-card">
      <h2>Ovládání a tipy velitele</h2>
      <div class="hotkey-grid">
        <span class="kbd">Levé tlačítko</span><span>Výběr jednotky / budovy, tažením výběr více jednotek (Box-select)</span>
        <span class="kbd">Dvojklik</span><span>Vybere všechny viditelné jednotky stejného typu</span>
        <span class="kbd">Pravé tlačítko</span><span>Pohyb, útok, těžba koření, oprava nebo Rally Point budovy</span>
        <span class="kbd">Q + levé tl.</span><span>Attack-Move (útok v pohybu)</span>
        <span class="kbd">Ctrl + 1..9</span><span>Uložení skupiny jednotek (1..9 vybere, dvojstisk vycentruje)</span>
        <span class="kbd">WASD / Šipky</span><span>Posun kamery (kolečko myši = zoom, střední tl. = tahání)</span>
        <span class="kbd">H</span><span>Vycentrovat na Stavební dvůr</span>
        <span class="kbd">E</span><span>Rozložit MCV na skále / Autodestrukce Devastatora</span>
        <span class="kbd">X / G</span><span>Stop / Hlídka (Guard)</span>
        <span class="kbd">P / Mezerník</span><span>Pauza</span>
      </div>
      <p style="font-size:0.82rem;color:var(--text-dim);margin:8px 0 14px;">
        <strong>Tip Dune II:</strong> Budovy stavte na <em>skálu</em> – ideálně nejprve položte <em>Betonové desky</em>, aby budovy začínaly se 100 % HP. Píseční červi útočí jen na písku, na skálu se nedostanou!
      </p>
      <div style="text-align:right;">
        <button class="btn-primary" id="btn-close-help">Rozumím</button>
      </div>
    </div>
  `;
  wrap.querySelector('#btn-close-help')?.addEventListener('click', onClose);
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) onClose();
  });
  return wrap;
}

export function houseName(h: HouseId): string {
  return HOUSES[h].name;
}
