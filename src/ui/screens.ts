import { HOUSES } from '../data/definitions';
import { ARRAKIS_REGIONS, getMissionForHouse } from '../data/missions';
import { CampaignProgress, GameState, HouseId, PlayableHouseId } from '../types';

export function houseEmblemSvg(house: PlayableHouseId): string {
  const h = HOUSES[house];
  return `<img src="/assets/crest-${house}.jpg" alt="${h.name}" class="house-crest-img" />`;
}

function mentatPortraitHtml(house: PlayableHouseId): string {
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
                    ${isDone ? '✓ DOBYTO' : isUnlocked ? '⚔ PŘIPRAVENO' : '🔒 UZAMČENO'}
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
        <span class="kbd">Levé tl. / tažení</span><span>Chytrý Box-Select (prioritizuje bojové jednotky před Harvestery)</span>
        <span class="kbd">Dvojklik</span><span>Vybere všechny viditelné jednotky stejného typu</span>
        <span class="kbd">Pravé tl. (klik)</span><span>Pohyb, útok, těžba koření, oprava nebo Rally Point budovy</span>
        <span class="kbd">Pravé tl. (tažení)</span><span>Rozestaví vybranou armádu do bojové linie (náhled pozic)</span>
        <span class="kbd">Shift + pravé tl.</span><span>Řetězení trasy (fronta bodů / waypoints)</span>
        <span class="kbd">Q + levé tl.</span><span>Attack-Move (útok v pohybu)</span>
        <span class="kbd">F2 / . (tečka)</span><span>Vybrat celou armádu / přepnout na Harvester</span>
        <span class="kbd">Tab</span><span>Přepnout panel Budovy / Jednotky</span>
        <span class="kbd">Ctrl + 1..9</span><span>Uložení skupiny (1..9 vybere, dvojstisk vycentruje)</span>
        <span class="kbd">WASD / Mezerník+tah</span><span>Plynulá 3D kamera (kolečko = zoom, přepínač Okraje)</span>
        <span class="kbd">Alt + tažení / Z, C</span><span>Otáčení 3D kamery 360° a náklon pohledu (R = reset 3D kamery)</span>
        <span class="kbd">H / E / X / G / P</span><span>Stav. dvůr / Rozložit MCV / Stop / Hlídka / Pauza</span>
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
