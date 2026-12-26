import { DIFFICULTIES, HOUSES } from '../data/definitions';
import { ARRAKIS_REGIONS, getMissionForHouse } from '../data/missions';
import { CampaignProgress, DifficultyId, GameState, HouseId, PlayableHouseId } from '../types';

export function houseEmblemSvg(house: PlayableHouseId): string {
  const h = HOUSES[house];
  return `<img src="/assets/crest-${house}.jpg" alt="${h.name}" class="house-crest-img" />`;
}

export function mentatPortraitHtml(house: PlayableHouseId): string {
  const h = HOUSES[house];
  if (house === 'atreides' || house === 'harkonnen') {
    return `<img src="/assets/mentat-${house}.jpg" alt="${h.mentatName}" class="mentat-avatar-img" />`;
  }
  return `<svg viewBox="0 0 100 100" class="mentat-avatar-img">
    <defs>
      <radialGradient id="ordBg" cx="50%" cy="40%" r="60%">
        <stop offset="0%" stop-color="#1f4d2e"/>
        <stop offset="100%" stop-color="#09120c"/>
      </radialGradient>
      <linearGradient id="ordCloak" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#2b8249"/>
        <stop offset="100%" stop-color="#0d2b18"/>
      </linearGradient>
    </defs>
    <rect width="100" height="100" fill="url(#ordBg)"/>
    <path d="M12 100 C18 64 82 64 88 100 Z" fill="url(#ordCloak)" stroke="#d4a64a" stroke-width="2"/>
    <path d="M22 50 C20 14 80 14 78 50 L70 72 L30 72 Z" fill="#133620" stroke="#4ac973" stroke-width="1.5"/>
    <ellipse cx="50" cy="46" rx="16" ry="20" fill="#c7a582"/>
    <path d="M34 38 C38 24 62 24 66 38 C58 31 42 31 34 38 Z" fill="#102418"/>
    <rect x="36" y="42" width="11" height="6" rx="2" fill="#5cff7a" opacity="0.9"/>
    <circle cx="41.5" cy="45" r="2" fill="#ffffff"/>
    <rect x="54" y="43" width="9" height="4" rx="1" fill="#1d2420"/>
    <path d="M43 58 Q50 61 57 58" stroke="#63402c" stroke-width="2" fill="none"/>
    <polygon points="50,70 58,82 50,90 42,82" fill="#e8b642"/>
  </svg>`;
}

export function renderTitleScreen(
  container: HTMLElement,
  progress: CampaignProgress,
  onSelectHouse: (house: PlayableHouseId) => void,
  onOpenLoad?: () => void,
  hasSaves = false
): void {
  const houses: PlayableHouseId[] = ['atreides', 'harkonnen', 'ordos'];
  container.innerHTML = `
    <div class="screen-full">
      <div class="dune-title">
        <h1>DUNE II</h1>
        <div class="tagline">Arrakis Reborn</div>
        <div class="quote">„Kdo ovládá koření, ovládá celý vesmír.“</div>
        ${hasSaves ? `<div class="title-actions"><button class="btn-secondary" id="btn-title-load">Načíst uloženou hru</button></div>` : ''}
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
                <details><summary>Technika a taktika</summary>
                <ul>
                  ${h.strengths.map((s) => `<li>${s}</li>`).join('')}
                </ul></details>
                <div class="house-progress">Kampaň: ${done} / 9 sektorů dobyto</div>
                <button class="btn-primary" data-house="${id}">${done > 0 && done < 9 ? 'Pokračovat · mise ' + (done + 1) : 'Vést ' + h.name}</button>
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
  container.querySelector('#btn-title-load')?.addEventListener('click', () => onOpenLoad?.());
}

export function renderCampaignMapScreen(
  container: HTMLElement,
  house: PlayableHouseId,
  progress: CampaignProgress,
  selectedLevel: number,
  unlockAll: boolean,
  difficulty: DifficultyId,
  callbacks: {
    onBack: () => void;
    onSelectLevel: (level: number) => void;
    onToggleUnlockAll: () => void;
    onSelectDifficulty: (d: DifficultyId) => void;
    onLaunchMission: (level: number) => void;
    onOpenLoad?: () => void;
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
        <div class="map-topbar-right">
          <button class="btn-secondary" id="btn-map-load">Načíst hru</button>
          <details class="campaign-options"><summary>Volby kampaně</summary>
            <button class="btn-secondary" id="btn-toggle-unlock">
              ${unlockAll ? 'Vrátit postupné odemykání' : 'Odemknout všechny mise'}
            </button>
          </details>
        </div>
      </div>

      <div class="map-layout">
        <div class="arrakis-map-wrap">
          <svg viewBox="0 0 1000 580" class="arrakis-svg">
            <defs>
              <clipPath id="planetClip">
                <rect x="20" y="20" width="960" height="540" rx="22"/>
              </clipPath>
            </defs>
            <image href="/assets/arrakis-map.jpg" x="20" y="20" width="960" height="540" preserveAspectRatio="xMidYMid slice" clip-path="url(#planetClip)"/>
            <rect x="20" y="20" width="960" height="540" rx="22" fill="rgba(18, 10, 4, 0.22)" stroke="#a68148" stroke-width="4"/>
            <!-- Subtle tactical latitude/longitude grid -->
            <g stroke="rgba(255, 224, 150, 0.16)" stroke-width="1">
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
                  <polygon points="${pts}" fill="${getRegionOwnerColor(reg.level)}" fill-opacity="${isDone ? 0.56 : isUnlocked ? 0.42 : 0.34}" class="${cls}"/>
                  <text x="${reg.labelX}" y="${reg.labelY - 4}" class="region-label">${reg.level}. ${reg.name}</text>
                  <text x="${reg.labelX}" y="${reg.labelY + 14}" class="region-sub">
                    ${isDone ? '✓ DOBYTO' : isUnlocked ? 'PŘIPRAVENO' : 'UZAMČENO'}
                  </text>
                </g>
              `;
            }).join('')}
          </svg>
        </div>

        <aside class="mentat-panel">
          <div class="mentat-header">
            ${mentatPortraitHtml(house)}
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

          <div class="brief-box difficulty-box">
            <strong>Obtížnost mise</strong>
            <div class="difficulty-picker" role="radiogroup" aria-label="Obtížnost mise">
              ${(['easy', 'normal', 'hard'] as DifficultyId[])
                .map((d) => {
                  const cfg = DIFFICULTIES[d];
                  return `<button type="button" class="diff-btn${difficulty === d ? ' active' : ''}" data-diff="${d}" aria-pressed="${difficulty === d}">${cfg.name}</button>`;
                })
                .join('')}
            </div>
            <div class="diff-desc">${DIFFICULTIES[difficulty].description}</div>
          </div>

          <button class="btn-primary" id="btn-launch-mission" style="margin-top:auto;padding:12px;">
            Zahájit misi ${mission.level} (${DIFFICULTIES[difficulty].name}) →
          </button>
        </aside>
      </div>
    </div>
  `;

  container.querySelector('#btn-back-houses')?.addEventListener('click', callbacks.onBack);
  container.querySelector('#btn-map-load')?.addEventListener('click', () => callbacks.onOpenLoad?.());
  container.querySelector('#btn-toggle-unlock')?.addEventListener('click', callbacks.onToggleUnlockAll);
  container.querySelectorAll<HTMLButtonElement>('[data-diff]').forEach((btn) => {
    btn.addEventListener('click', () => {
      callbacks.onSelectDifficulty(btn.dataset.diff as DifficultyId);
    });
  });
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
        <span>Obtížnost</span><span class="val">${DIFFICULTIES[state.difficulty].name}${state.cheats.used ? ' · Cheaty' : ''}</span>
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

export function houseName(h: HouseId): string {
  return HOUSES[h].name;
}
