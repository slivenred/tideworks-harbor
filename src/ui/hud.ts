import { CREW_ROSTER, makeCrewPortraitDataUrl, type CrewMember } from '../characters/crewBuilder';
import { FLEET_CATALOG, type FleetCatalogEntry } from '../vehicles/fleetBuilder';
import { WEATHER_ORDER, WEATHER_PRESETS, type WeatherId } from '../engine/sky';
import type { HarborRoadNetwork, HarborWaypoint } from '../world/harborRoad';
import type { TrafficCar } from '../world/traffic';
import type { DrivingState } from '../engine/drivingPhysics';

export type StageMode = 'crew' | 'garage' | 'drive';
export type CameraMode = 'chase' | 'cockpit' | 'hood' | 'orbit';

export interface HudCallbacks {
  onSelectCrew: (crewId: CrewMember['id']) => void;
  onRotateCrew: (deltaRad: number) => void;
  onUploadGlb: (file: File) => void;
  onBeginShift: () => void;
  onSelectVehicle: (vehicleId: FleetCatalogEntry['id']) => void;
  onSelectOutfit: (outfitIndex: number) => void;
  onSelectWeather: (weather: WeatherId) => void;
  onAssignVehicle: () => void;
  onBackToCrew: () => void;
  onToggleAudio: () => void;
  onCycleRadio: () => void;
  onCycleCamera: () => void;
  onCycleWeather: () => void;
  onToggleMenu: () => void;
  onResetRoad: () => void;
  onReturnGarage: () => void;
  onReturnCrew: () => void;
}

export interface HudController {
  setStage: (stage: StageMode) => void;
  syncCrewState: (crewId: CrewMember['id'], vehicleName: string) => void;
  setCrewLoading: (loading: boolean, crewName?: string) => void;
  syncGarageState: (vehicleId: FleetCatalogEntry['id'], outfitIdx: number, weather: WeatherId) => void;
  setVehicleThumbnail: (vehicleId: FleetCatalogEntry['id'], dataUrl: string) => void;
  syncTopBar: (opts: { audioOn: boolean; stationName: string; cameraMode: CameraMode; weather: WeatherId }) => void;
  setDispatchMessage: (sender: string, text: string) => void;
  showRadioTransmission: (crew: CrewMember, text: string) => void;
  hideRadioTransmission: () => void;
  setMenuOpen: (open: boolean) => void;
  updateGameplayTelemetry: (params: {
    drive: DrivingState;
    road: HarborRoadNetwork;
    waypoint: HarborWaypoint;
    traffic: TrafficCar[];
    cameraMode: CameraMode;
    buildings: { x: number; z: number; rx: number; rz: number }[];
    deliveriesDone: number;
    time: number;
  }) => void;
}

const CYBER_LOGO_SVG = `
<svg class="brand-cyber-svg" viewBox="0 0 256 56" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="TIDEWORKS">
  <defs>
    <linearGradient id="twGrad" x1="0" y1="0" x2="0" y2="52" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#f2fbff"/>
      <stop offset="48%" stop-color="#87d8ea"/>
      <stop offset="52%" stop-color="#293d54"/>
      <stop offset="100%" stop-color="#d56ea4"/>
    </linearGradient>
  </defs>
  <g transform="skewX(-12) translate(16, 2)">
    <text x="2" y="38" font-family="Barlow Condensed, sans-serif" font-weight="800" font-style="italic" font-size="38" letter-spacing="2" fill="#0d131a" stroke="#e44b96" stroke-width="4.5" stroke-linejoin="round">TIDEWORKS</text>
    <text x="2" y="38" font-family="Barlow Condensed, sans-serif" font-weight="800" font-style="italic" font-size="38" letter-spacing="2" fill="url(#twGrad)" stroke="#111923" stroke-width="1.2">TIDEWORKS</text>
  </g>
</svg>`;

const CLEAN_LOGO_HTML = `
<div class="brand-clean-lockup">
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
    <path d="M3 5H21V8.5H13.8V19H10.2V8.5H3V5Z" fill="#F2F5F8"/>
    <path d="M4 13.5C7 11.8 10 15.2 13 13.5C15.5 12.1 17.8 14.4 20 13.2" stroke="#9DDCE8" stroke-width="2" stroke-linecap="round"/>
  </svg>
  <span>TIDEWORKS</span>
</div>`;

export function createHud(container: HTMLElement, callbacks: HudCallbacks): HudController {
  const portraits = new Map<string, string>();
  const fallbackPortraits = new Map<string, string>();
  const assetBase = import.meta.env.BASE_URL;
  CREW_ROSTER.forEach((c) => {
    portraits.set(c.id, `${assetBase}assets/textures/portrait_${c.id}.jpg`);
    fallbackPortraits.set(c.id, makeCrewPortraitDataUrl(c));
  });

  container.innerHTML = `
    <div class="top-left-brand" id="tw-brand">${CLEAN_LOGO_HTML}</div>

    <button class="top-center-radio interactive hidden" id="tw-radio-btn" title="Switch PORT FM station (N)">
      <span class="eq-bars"><span></span><span></span><span></span></span>
      <span class="radio-badge">PORT FM</span>
      <span id="tw-radio-name">Tide Table 03</span>
    </button>

    <div class="top-right-controls interactive">
      <button class="pill-btn hidden" id="tw-cam-btn" title="Cycle camera (C)">Cam: Chase</button>
      <button class="pill-btn hidden" id="tw-weather-btn" title="Cycle weather (T)">Quayside</button>
      <button class="pill-btn" id="tw-audio-btn">Audio on</button>
      <button class="pill-btn hidden" id="tw-menu-btn">Menu</button>
    </div>

    <!-- STAGE 1: SHIFT REGISTER (CREW SELECTOR) -->
    <div id="stage-crew">
      <div class="crew-loading-pill hidden" id="crew-loading-pill">
        <span class="loading-dot"></span>
        <span id="crew-loading-label">Loading 3D Mesh…</span>
      </div>
      <div class="crew-hero-tag">
        <div class="crew-hero-role" id="crew-hero-role">NIGHT COURIER</div>
        <div class="crew-hero-name" id="crew-hero-name">V E L A</div>
        <div class="crew-hero-sub">SOUTH LOCK / CREW REGISTRY</div>
      </div>

      <aside class="register-panel interactive">
        <div class="panel-kicker">
          <span>OPERATIONS / PERSONNEL</span>
          <span>······</span>
        </div>
        <div class="panel-title-row">
          <div class="panel-title">SHIFT REGISTER</div>
          <div class="panel-counter" id="crew-counter">01 / 05</div>
        </div>
        <div class="roster-list" id="crew-roster-list"></div>
        <div class="panel-bio" id="crew-bio"></div>
        <button class="primary-cta" id="btn-begin-shift">
          <span>BEGIN SHIFT</span>
          <span>↗</span>
        </button>
        <div class="panel-footer-row" style="justify-content:center;">
          <span id="crew-motor-hint">Motor pool · Kite 04</span>
        </div>
        <div class="rotate-row">
          <button class="rotate-btn" id="btn-rot-left">←</button>
          <span>Rotate</span>
          <button class="rotate-btn" id="btn-rot-right">→</button>
        </div>
        <div class="ext-links-row">
          <a href="https://github.com/slivenred/tideworks-harbor" target="_blank" rel="noopener noreferrer">GitHub MIT ↗</a>
          <span>·</span>
          <a href="https://slivenchu.com/articles/tideworks-3d-harbor-mlx-devlog/" target="_blank" rel="noopener noreferrer">Devlog 實錄 ↗</a>
          <span>·</span>
          <a href="https://slivenchu.com/" target="_blank" rel="noopener noreferrer">褚門 ↗</a>
        </div>
      </aside>
    </div>

    <!-- STAGE 2: MOTOR POOL (VEHICLE PICKER) -->
    <div id="stage-garage" class="hidden">
      <aside class="register-panel interactive">
        <div class="panel-kicker">
          <span>SOUTH LOCK / MOTOR POOL</span>
          <span>······</span>
        </div>
        <div class="panel-title-row">
          <div class="panel-title" id="garage-vehicle-title">KITE 04</div>
          <div class="panel-counter" id="garage-plate">KT · 04</div>
        </div>
        <div class="roster-list" id="garage-fleet-list"></div>
        <div class="field-row">
          <span>Outfit</span>
          <select class="glass-select" id="garage-outfit-select"></select>
        </div>
        <div class="panel-bio" id="garage-bio"></div>
        <div class="panel-specs">
          <span id="garage-specs-text">Rear drive · 4.87 m</span>
          <span id="garage-speed-text">162 km/h</span>
        </div>
        <div class="field-row">
          <button class="rotate-btn" id="btn-weather-prev">‹</button>
          <select class="glass-select" id="garage-weather-select"></select>
          <button class="rotate-btn" id="btn-weather-next">›</button>
        </div>
        <button class="primary-cta" id="btn-assign-vehicle">
          <span>ASSIGN VEHICLE</span>
          <span>↗</span>
        </button>
        <div class="panel-footer-row">
          <button class="link-btn" id="btn-back-crew">← Back to Shift Register</button>
          <span>Drag to orbit</span>
        </div>
      </aside>
    </div>

    <!-- STAGE 3: GAMEPLAY HUD -->
    <div id="stage-drive" class="hidden">
      <button class="dispatch-toggle interactive" id="btn-dispatch-toggle">
        <span>■ DISPATCH</span>
        <span class="dispatch-key">M</span>
      </button>

      <div class="radio-toast hidden" id="radio-toast">
        <div class="radio-toast-header">
          <span>● TRANSMITTING</span>
          <span>|||||·||||</span>
        </div>
        <div class="radio-toast-body">
          <img class="roster-thumb" id="radio-toast-avatar" src="" alt="" />
          <div>
            <div class="roster-role">Courier radio</div>
            <div class="roster-name" id="radio-toast-name">Vela</div>
          </div>
        </div>
        <div class="radio-toast-text" id="radio-toast-text"></div>
      </div>

      <div class="hud-bottom-left">
        <div class="dispatch-card" id="dispatch-card">
          <div class="dispatch-card-head">
            <span id="dispatch-sender">SOUTH LOCK / DISPATCH</span>
            <span>·-·|||·-</span>
          </div>
          <div class="dispatch-card-msg" id="dispatch-msg"></div>
        </div>
        <div class="minimap-wrap">
          <canvas id="minimap-canvas" width="232" height="232"></canvas>
        </div>
      </div>

      <div class="hud-bottom-right">
        <div class="tach-wrap" id="tach-wrap">
          <canvas id="tach-canvas" width="256" height="256"></canvas>
        </div>
        <div class="objective-readout">
          <div id="hud-district-compact" class="hidden" style="color:var(--text-muted);font-size:10px;letter-spacing:0.14em;">SOUTH LOCK</div>
          <div id="hud-objective">Berth 06 · 181 m</div>
          <div id="hud-shift-count" style="font-size:9.5px;color:var(--text-muted);">HANDOVERS 0 / 5</div>
        </div>
        <div class="nitro-strip">
          <span>NITRO</span>
          <span class="nitro-key">Shift</span>
          <div class="nitro-pips" id="nitro-pips">
            ${Array.from({ length: 10 }, () => '<span class="nitro-pip lit"></span>').join('')}
          </div>
          <span id="nitro-pct">100%</span>
        </div>
      </div>

      <div class="controls-hint-bar">
        WASD Drive · Space Brake/Drift · Shift Nitro · C Camera · T Weather · N Radio · L Lights · R Wipers · Backspace Reset
      </div>
    </div>

    <!-- PAUSE / MENU OVERLAY -->
    <div class="menu-overlay interactive hidden" id="tw-menu-overlay">
      <div class="menu-card">
        <div class="panel-kicker">
          <span>TIDEWORKS / PORT OPS</span>
          <span>SHIFT MENU</span>
        </div>
        <div class="panel-title">SOUTH LOCK</div>
        <button class="menu-btn" id="menu-resume"><span>Resume Shift</span><span>Esc</span></button>
        <button class="menu-btn" id="menu-camera"><span>Cycle Camera (Chase / Cockpit / Hood)</span><span>C</span></button>
        <button class="menu-btn" id="menu-garage"><span>Motor Pool (Switch Vehicle)</span><span>↗</span></button>
        <button class="menu-btn" id="menu-crew"><span>Shift Register (Switch Crew)</span><span>↗</span></button>
        <button class="menu-btn" id="menu-weather"><span>Cycle Weather / Watch</span><span>T</span></button>
        <button class="menu-btn" id="menu-reset"><span>Reset Car to Road</span><span>⌫</span></button>
        <label class="menu-btn" style="cursor:pointer;">
          <span>Load Custom Crew .GLB</span><span>↑</span>
          <input type="file" id="glb-file-input" accept=".glb,.gltf" style="display:none;" />
        </label>
        <div class="key-grid">
          <div><b>W A S D</b> Drive</div>
          <div><b>C</b> Chase / Cockpit / Hood</div>
          <div><b>Shift</b> Nitro Boost</div>
          <div><b>Space</b> Handbrake Drift</div>
          <div><b>T</b> Weather / Night Watch</div>
          <div><b>N</b> Switch PORT FM</div>
          <div><b>L / R</b> Headlights / Wipers</div>
          <div><b>H</b> Harbor Horn</div>
        </div>
        <div class="ext-links-row ext-links-row--menu">
          <a href="https://github.com/slivenred/tideworks-harbor" target="_blank" rel="noopener noreferrer">GitHub Open Source ↗</a>
          <span>·</span>
          <a href="https://slivenchu.com/articles/tideworks-3d-harbor-mlx-devlog/" target="_blank" rel="noopener noreferrer">完整實戰長文 ↗</a>
          <span>·</span>
          <a href="https://www.youtube.com/@slivenchu" target="_blank" rel="noopener noreferrer">YouTube ↗</a>
        </div>
      </div>
    </div>
  `;

  // DOM References
  const brandEl = container.querySelector('#tw-brand') as HTMLElement;
  const radioBtn = container.querySelector('#tw-radio-btn') as HTMLButtonElement;
  const radioNameEl = container.querySelector('#tw-radio-name') as HTMLElement;
  const camBtn = container.querySelector('#tw-cam-btn') as HTMLButtonElement;
  const weatherBtn = container.querySelector('#tw-weather-btn') as HTMLButtonElement;
  const audioBtn = container.querySelector('#tw-audio-btn') as HTMLButtonElement;
  const menuBtn = container.querySelector('#tw-menu-btn') as HTMLButtonElement;

  const stageCrew = container.querySelector('#stage-crew') as HTMLElement;
  const stageGarage = container.querySelector('#stage-garage') as HTMLElement;
  const stageDrive = container.querySelector('#stage-drive') as HTMLElement;
  const menuOverlay = container.querySelector('#tw-menu-overlay') as HTMLElement;

  const crewHeroRole = container.querySelector('#crew-hero-role') as HTMLElement;
  const crewHeroName = container.querySelector('#crew-hero-name') as HTMLElement;
  const crewLoadingPill = container.querySelector('#crew-loading-pill') as HTMLElement;
  const crewLoadingLabel = container.querySelector('#crew-loading-label') as HTMLElement;
  const crewCounter = container.querySelector('#crew-counter') as HTMLElement;
  const crewList = container.querySelector('#crew-roster-list') as HTMLElement;
  const crewBio = container.querySelector('#crew-bio') as HTMLElement;
  const crewMotorHint = container.querySelector('#crew-motor-hint') as HTMLElement;

  const garageTitle = container.querySelector('#garage-vehicle-title') as HTMLElement;
  const garagePlate = container.querySelector('#garage-plate') as HTMLElement;
  const garageList = container.querySelector('#garage-fleet-list') as HTMLElement;
  const garageOutfit = container.querySelector('#garage-outfit-select') as HTMLSelectElement;
  const garageBio = container.querySelector('#garage-bio') as HTMLElement;
  const garageSpecs = container.querySelector('#garage-specs-text') as HTMLElement;
  const garageSpeed = container.querySelector('#garage-speed-text') as HTMLElement;
  const garageWeather = container.querySelector('#garage-weather-select') as HTMLSelectElement;

  const dispatchCard = container.querySelector('#dispatch-card') as HTMLElement;
  const dispatchSender = container.querySelector('#dispatch-sender') as HTMLElement;
  const dispatchMsg = container.querySelector('#dispatch-msg') as HTMLElement;
  const radioToast = container.querySelector('#radio-toast') as HTMLElement;
  const radioToastAvatar = container.querySelector('#radio-toast-avatar') as HTMLImageElement;
  const radioToastName = container.querySelector('#radio-toast-name') as HTMLElement;
  const radioToastText = container.querySelector('#radio-toast-text') as HTMLElement;

  const tachWrap = container.querySelector('#tach-wrap') as HTMLElement;
  const districtCompact = container.querySelector('#hud-district-compact') as HTMLElement;
  const objectiveEl = container.querySelector('#hud-objective') as HTMLElement;
  const shiftCountEl = container.querySelector('#hud-shift-count') as HTMLElement;
  const nitroPips = Array.from(container.querySelectorAll('#nitro-pips .nitro-pip')) as HTMLElement[];
  const nitroPct = container.querySelector('#nitro-pct') as HTMLElement;

  const minimapCanvas = container.querySelector('#minimap-canvas') as HTMLCanvasElement;
  const minimapCtx = minimapCanvas.getContext('2d')!;
  const tachCanvas = container.querySelector('#tach-canvas') as HTMLCanvasElement;
  const tachCtx = tachCanvas.getContext('2d')!;

  // Populate weather select options
  WEATHER_ORDER.forEach((wid) => {
    const opt = document.createElement('option');
    opt.value = wid;
    opt.textContent = WEATHER_PRESETS[wid].label;
    garageWeather.appendChild(opt);
  });

  // Populate Crew Roster Buttons
  CREW_ROSTER.forEach((crew) => {
    const btn = document.createElement('button');
    btn.className = 'roster-item';
    btn.dataset.crewId = crew.id;
    btn.innerHTML = `
      <img class="roster-thumb" src="${portraits.get(crew.id)}" alt="${crew.name}" />
      <div class="roster-meta">
        <div class="roster-name">${crew.name}</div>
        <div class="roster-role">${crew.role}</div>
      </div>
      <span class="roster-dot"></span>
    `;
    const thumbImg = btn.querySelector('img') as HTMLImageElement;
    thumbImg.onerror = () => { thumbImg.src = fallbackPortraits.get(crew.id) ?? ''; };
    btn.addEventListener('click', () => callbacks.onSelectCrew(crew.id));
    crewList.appendChild(btn);
  });

  // Populate Fleet Vehicle Buttons (upgraded to real 3D rendered vehicle thumbnails!)
  const vehicleThumbImgs = new Map<string, HTMLImageElement>();
  FLEET_CATALOG.forEach((entry) => {
    const btn = document.createElement('button');
    btn.className = 'roster-item';
    btn.dataset.vehicleId = entry.id;
    btn.innerHTML = `
      <div class="vehicle-thumb-wrap" style="background:linear-gradient(180deg, rgba(168,180,190,0.22), rgba(18,22,27,0.72));">
        <img class="vehicle-thumb" alt="${entry.name}" />
      </div>
      <div class="roster-meta">
        <div class="roster-name">${entry.name}</div>
        <div class="roster-role">${entry.role}</div>
      </div>
      <span class="roster-dot"></span>
    `;
    vehicleThumbImgs.set(entry.id, btn.querySelector('img') as HTMLImageElement);
    btn.addEventListener('click', () => callbacks.onSelectVehicle(entry.id));
    garageList.appendChild(btn);
  });

  // Wire UI Buttons
  container.querySelector('#btn-begin-shift')!.addEventListener('click', callbacks.onBeginShift);
  container.querySelector('#btn-rot-left')!.addEventListener('click', () => callbacks.onRotateCrew(-0.55));
  container.querySelector('#btn-rot-right')!.addEventListener('click', () => callbacks.onRotateCrew(0.55));
  (container.querySelector('#glb-file-input') as HTMLInputElement).addEventListener('change', (ev) => {
    const f = (ev.target as HTMLInputElement).files?.[0];
    if (f) callbacks.onUploadGlb(f);
  });

  garageOutfit.addEventListener('change', () => callbacks.onSelectOutfit(Number(garageOutfit.value)));
  garageWeather.addEventListener('change', () => callbacks.onSelectWeather(garageWeather.value as WeatherId));
  container.querySelector('#btn-weather-prev')!.addEventListener('click', () => {
    const idx = WEATHER_ORDER.indexOf(garageWeather.value as WeatherId);
    const next = WEATHER_ORDER[(idx - 1 + WEATHER_ORDER.length) % WEATHER_ORDER.length];
    callbacks.onSelectWeather(next);
  });
  container.querySelector('#btn-weather-next')!.addEventListener('click', () => {
    const idx = WEATHER_ORDER.indexOf(garageWeather.value as WeatherId);
    const next = WEATHER_ORDER[(idx + 1) % WEATHER_ORDER.length];
    callbacks.onSelectWeather(next);
  });
  container.querySelector('#btn-assign-vehicle')!.addEventListener('click', callbacks.onAssignVehicle);
  container.querySelector('#btn-back-crew')!.addEventListener('click', callbacks.onBackToCrew);

  audioBtn.addEventListener('click', callbacks.onToggleAudio);
  radioBtn.addEventListener('click', callbacks.onCycleRadio);
  camBtn.addEventListener('click', callbacks.onCycleCamera);
  weatherBtn.addEventListener('click', callbacks.onCycleWeather);
  menuBtn.addEventListener('click', callbacks.onToggleMenu);

  container.querySelector('#btn-dispatch-toggle')!.addEventListener('click', () => {
    dispatchCard.classList.toggle('hidden');
  });

  container.querySelector('#menu-resume')!.addEventListener('click', callbacks.onToggleMenu);
  container.querySelector('#menu-camera')!.addEventListener('click', () => {
    callbacks.onCycleCamera();
    callbacks.onToggleMenu();
  });
  container.querySelector('#menu-garage')!.addEventListener('click', callbacks.onReturnGarage);
  container.querySelector('#menu-crew')!.addEventListener('click', callbacks.onReturnCrew);
  container.querySelector('#menu-weather')!.addEventListener('click', callbacks.onCycleWeather);
  container.querySelector('#menu-reset')!.addEventListener('click', () => {
    callbacks.onResetRoad();
    callbacks.onToggleMenu();
  });

  let radioToastTimer: number | null = null;

  function setStage(stage: StageMode): void {
    stageCrew.classList.toggle('hidden', stage !== 'crew');
    stageGarage.classList.toggle('hidden', stage !== 'garage');
    stageDrive.classList.toggle('hidden', stage !== 'drive');

    const driving = stage === 'drive';
    radioBtn.classList.toggle('hidden', !driving);
    // Keep top-right bar minimal (Audio on + Menu) matching MengTo's cinematic HUD; [C] & [T] remain instant hotkeys + Menu actions
    camBtn.classList.add('hidden');
    weatherBtn.classList.add('hidden');
    menuBtn.classList.toggle('hidden', !driving);

    brandEl.innerHTML = stage === 'crew' ? CLEAN_LOGO_HTML : CYBER_LOGO_SVG;
  }

  function setVehicleThumbnail(vehicleId: FleetCatalogEntry['id'], dataUrl: string): void {
    const img = vehicleThumbImgs.get(vehicleId);
    if (img) img.src = dataUrl;
  }

  function syncCrewState(crewId: CrewMember['id'], vehicleName: string): void {
    const idx = CREW_ROSTER.findIndex((c) => c.id === crewId);
    const crew = CREW_ROSTER[idx] ?? CREW_ROSTER[0];
    crewHeroRole.textContent = crew.role.toUpperCase();
    crewHeroName.textContent = crew.name.toUpperCase().split('').join(' ');
    crewCounter.textContent = `${String(idx + 1).padStart(2, '0')} / ${String(CREW_ROSTER.length).padStart(2, '0')}`;
    crewBio.textContent = crew.bio;
    crewMotorHint.textContent = `Motor pool · ${vehicleName}`;
    crewList.querySelectorAll('.roster-item').forEach((el) => {
      el.classList.toggle('selected', (el as HTMLElement).dataset.crewId === crewId);
    });
  }

  function setCrewLoading(loading: boolean, crewName?: string): void {
    crewLoadingPill.classList.toggle('hidden', !loading);
    if (crewName) crewLoadingLabel.textContent = `Streaming ${crewName} 3D PBR…`;
  }

  function syncGarageState(vehicleId: FleetCatalogEntry['id'], outfitIdx: number, weather: WeatherId): void {
    const entry = FLEET_CATALOG.find((v) => v.id === vehicleId) ?? FLEET_CATALOG[0];
    garageTitle.textContent = entry.name.toUpperCase();
    garagePlate.textContent = entry.design.plate;
    garageBio.textContent = entry.description;
    garageSpecs.textContent = `${entry.drivetrain} · ${entry.design.length.toFixed(2)} m`;
    garageSpeed.textContent = `${entry.maxSpeedKmh} km/h`;
    garageWeather.value = weather;

    garageOutfit.innerHTML = '';
    entry.outfits.forEach((o, i) => {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = o.label;
      garageOutfit.appendChild(opt);
    });
    garageOutfit.value = String(Math.min(outfitIdx, entry.outfits.length - 1));

    garageList.querySelectorAll('.roster-item').forEach((el) => {
      el.classList.toggle('selected', (el as HTMLElement).dataset.vehicleId === vehicleId);
    });
  }

  function syncTopBar(opts: {
    audioOn: boolean;
    stationName: string;
    cameraMode: CameraMode;
    weather: WeatherId;
  }): void {
    audioBtn.textContent = opts.audioOn ? 'Audio on' : 'Audio off';
    audioBtn.classList.toggle('active', opts.audioOn);
    radioNameEl.textContent = opts.stationName;
    const camLabels: Record<CameraMode, string> = {
      chase: 'Cam: Chase [C]',
      cockpit: 'Cam: Cockpit [C]',
      hood: 'Cam: Hood [C]',
      orbit: 'Cam: Orbit [C]',
    };
    camBtn.textContent = camLabels[opts.cameraMode];
    weatherBtn.textContent = `${WEATHER_PRESETS[opts.weather].label} [T]`;
  }

  function setDispatchMessage(sender: string, text: string): void {
    dispatchSender.textContent = sender;
    dispatchMsg.textContent = text;
  }

  function showRadioTransmission(crew: CrewMember, text: string): void {
    radioToastAvatar.onerror = () => { radioToastAvatar.src = fallbackPortraits.get(crew.id) ?? ''; };
    radioToastAvatar.src = portraits.get(crew.id) ?? '';
    radioToastName.textContent = crew.name;
    radioToastText.textContent = text;
    radioToast.classList.remove('hidden');
    if (radioToastTimer !== null) window.clearTimeout(radioToastTimer);
    radioToastTimer = window.setTimeout(() => {
      radioToast.classList.add('hidden');
    }, 3800);
  }

  function hideRadioTransmission(): void {
    if (radioToastTimer !== null) window.clearTimeout(radioToastTimer);
    radioToast.classList.add('hidden');
  }

  function setMenuOpen(open: boolean): void {
    menuOverlay.classList.toggle('hidden', !open);
  }

  // Draw rotating circular Harbor Minimap (232x232 retina canvas)
  function drawMinimap(
    drive: DrivingState,
    road: HarborRoadNetwork,
    waypoint: HarborWaypoint,
    traffic: TrafficCar[],
    buildings: { x: number; z: number; rx: number; rz: number }[],
    time: number,
  ): void {
    const ctx = minimapCtx;
    const w = 232;
    const cx = w / 2;
    const cy = w / 2;
    const scale = 0.85; // pixels per meter

    ctx.clearRect(0, 0, w, w);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, cx - 2, 0, Math.PI * 2);
    ctx.clip();

    // Dark harbor radar backdrop
    ctx.fillStyle = '#151b20';
    ctx.fillRect(0, 0, w, w);

    // Transform world into player-up camera space
    ctx.save();
    ctx.translate(cx, cy);
    // When car faces yaw (sin(yaw), cos(yaw)), rotate world so player forward points UP (-Y on canvas)
    ctx.rotate(drive.yaw - Math.PI);
    ctx.translate(-drive.position.x * scale, -drive.position.z * scale);

    // Building blocks
    ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
    for (const b of buildings) {
      ctx.fillRect((b.x - b.rx) * scale, (b.z - b.rz) * scale, b.rx * 2 * scale, b.rz * 2 * scale);
    }

    // Harbor road loop ribbon
    ctx.beginPath();
    road.samples.forEach((s, idx) => {
      const x = s.point.x * scale;
      const y = s.point.z * scale;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(218, 226, 232, 0.34)';
    ctx.lineWidth = road.roadWidth * scale;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Traffic dots
    ctx.fillStyle = '#9aa8b4';
    for (const tc of traffic) {
      ctx.beginPath();
      ctx.arc(tc.position.x * scale, tc.position.z * scale, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Active mission waypoint pulsing ring
    const pulse = 6 + Math.sin(time * 4.5) * 2.5;
    ctx.strokeStyle = '#ffb84d';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(waypoint.position.x * scale, waypoint.position.z * scale, pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffb84d';
    ctx.beginPath();
    ctx.arc(waypoint.position.x * scale, waypoint.position.z * scale, 3.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // North indicator on rim
    const northAngle = drive.yaw - Math.PI - Math.PI / 2;
    const nx = cx + Math.cos(northAngle) * (cx - 18);
    const ny = cy + Math.sin(northAngle) * (cy - 18);
    ctx.fillStyle = '#d5dfe6';
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny);

    // Centered player chevron
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 9);
    ctx.lineTo(cx + 6.5, cy + 7);
    ctx.lineTo(cx, cy + 3.5);
    ctx.lineTo(cx - 6.5, cy + 7);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  // Draw Tideworks circular Tachometer / Speedometer (256x256 retina canvas)
  function drawTachometer(drive: DrivingState): void {
    const ctx = tachCtx;
    const w = 256;
    const cx = w / 2;
    const cy = w / 2;
    const r = 104;

    ctx.clearRect(0, 0, w, w);

    // Frosted dark dial background
    ctx.fillStyle = 'rgba(16, 20, 24, 0.72)';
    ctx.beginPath();
    ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const startAng = Math.PI * 0.76;
    const endAng = Math.PI * 2.24;
    const span = endAng - startAng;

    // Background RPM arc
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 6, startAng, endAng);
    ctx.stroke();

    // Active RPM progress arc (clean monochrome brushed-silver, coral only near redline!)
    const rpmAng = startAng + span * Math.min(1, drive.rpmNorm);
    ctx.strokeStyle = drive.rpmNorm > 0.88 ? '#e85b44' : 'rgba(232, 238, 244, 0.88)';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 6, startAng, rpmAng);
    ctx.stroke();

    // Ticks & 0..8 numerals
    ctx.font = '600 13px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= 8; i++) {
      const a = startAng + (i / 8) * span;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      ctx.strokeStyle = i >= 7 ? '#d96b54' : 'rgba(255,255,255,0.48)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx + cos * (r - 14), cy + sin * (r - 14));
      ctx.lineTo(cx + cos * (r - 3), cy + sin * (r - 3));
      ctx.stroke();

      ctx.fillStyle = i >= 7 ? '#e08b78' : 'rgba(230,236,240,0.68)';
      ctx.fillText(String(i), cx + cos * (r - 28), cy + sin * (r - 28));
    }

    // District header inside top rim
    ctx.fillStyle = 'rgba(220,228,234,0.62)';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillText(drive.district.slice(0, 14), cx, cy - 42);

    // Bold digital KM/H
    ctx.fillStyle = '#f5f8fa';
    ctx.font = '700 44px "Barlow Condensed", sans-serif';
    ctx.fillText(String(Math.round(drive.speedKmh)), cx, cy + 4);

    ctx.fillStyle = 'rgba(218,226,232,0.62)';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillText('KM/H', cx, cy + 28);

    ctx.fillStyle = 'rgba(232,238,244,0.84)';
    ctx.font = '600 12px "JetBrains Mono", monospace';
    ctx.fillText(`GEAR ${drive.gear}`, cx, cy + 52);
  }

  function updateGameplayTelemetry(params: {
    drive: DrivingState;
    road: HarborRoadNetwork;
    waypoint: HarborWaypoint;
    traffic: TrafficCar[];
    cameraMode: CameraMode;
    buildings: { x: number; z: number; rx: number; rz: number }[];
    deliveriesDone: number;
    time: number;
  }): void {
    const { drive, road, waypoint, traffic, cameraMode, buildings, deliveriesDone, time } = params;
    const isCockpit = cameraMode === 'cockpit';

    // Hide round tachometer & left dispatch clutter in Cockpit view so 3D gauges + wing mirror shine!
    tachWrap.classList.toggle('hidden', isCockpit);
    districtCompact.classList.toggle('hidden', !isCockpit);
    districtCompact.textContent = drive.district;
    stageDrive.classList.toggle('cockpit-clean', isCockpit);

    if (!isCockpit) {
      drawTachometer(drive);
    }
    drawMinimap(drive, road, waypoint, traffic, buildings, time);

    const dist = Math.round(drive.position.distanceTo(waypoint.position));
    if (dist < 15) {
      objectiveEl.innerHTML = `<span class="objective-sub">${waypoint.label} · Brake to hand over</span>`;
    } else {
      objectiveEl.textContent = `${waypoint.label} · ${dist} m`;
    }
    shiftCountEl.textContent = `SHIFT HANDOVERS ${deliveriesDone} / ${road.waypoints.length}`;

    const pct = Math.round(drive.nitroCharge * 100);
    nitroPct.textContent = `${pct}%`;
    const litCount = Math.round(drive.nitroCharge * nitroPips.length);
    nitroPips.forEach((pip, idx) => pip.classList.toggle('lit', idx < litCount));
  }

  return {
    setStage,
    syncCrewState,
    setCrewLoading,
    syncGarageState,
    setVehicleThumbnail,
    syncTopBar,
    setDispatchMessage,
    showRadioTransmission,
    hideRadioTransmission,
    setMenuOpen,
    updateGameplayTelemetry,
  };
}
