import './ui/styles.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

import { createTextureBank } from './engine/textures';
import { createSkySystem, WEATHER_ORDER, type WeatherId } from './engine/sky';
import {
  CREW_ROSTER,
  buildProceduralCrewActor,
  loadCustomGlbActor,
  type CharacterActor,
  type CrewMember,
} from './characters/crewBuilder';
import { FLEET_CATALOG, buildProceduralVehicle, type BuiltVehicle, type FleetCatalogEntry } from './vehicles/fleetBuilder';
import { createCockpitRig } from './vehicles/cockpit';
import { createHarborRoadNetwork } from './world/harborRoad';
import { createHarborWorld } from './world/harborCity';
import { createTrafficSystem } from './world/traffic';
import {
  createDrivingState,
  resetVehicleToRoad,
  stepDrivingPhysics,
  type DriveControls,
} from './engine/drivingPhysics';
import { createSoundEngine } from './audio/soundEngine';
import { createHud, type CameraMode, type StageMode } from './ui/hud';

// --- CORE RENDERER & POST-PROCESSING ---
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLElement;

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.12, 950);

// Selective HDR bloom tuned high (1.15) so ONLY emissive lamps & LED light bars bloom (zero sun-glare blobs!)
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.24,
  0.26,
  1.22,
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// Filmic Coastal-Noir Color Grading + Subtle Lens Vignette + Fine Film Grain Pass
const filmGradePass = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    varying vec2 vUv;
    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      // Subtle desaturated coastal-noir grade preserving warm amber lamps & cool overcast mist
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(lum), col, 0.88);
      // Gentle S-curve contrast + lifted deep film shadows (never crushed pure black!)
      col = col * 0.98 + vec3(0.008, 0.010, 0.013) * (1.0 - lum);
      col = clamp(mix(col, col * col * (3.0 - 2.0 * col), 0.14), 0.0, 1.0);
      // Subtle optical corner vignette
      vec2 centered = (vUv - 0.5) * vec2(1.18, 1.0);
      float vig = 1.0 - dot(centered, centered) * 0.28;
      col *= clamp(vig, 0.72, 1.0);
      // Ultra-fine cinematic 35mm grain
      float grain = (hash12(vUv * 1280.0 + fract(uTime * 13.7) * 57.0) - 0.5) * 0.016;
      col = clamp(col + grain, 0.0, 1.0);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
});
composer.addPass(filmGradePass);

// Live Rearview Mirror Render Target (only rendered in cockpit view every 2nd frame!)
const mirrorRT = new THREE.WebGLRenderTarget(256, 88, {
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
});
const mirrorCamera = new THREE.PerspectiveCamera(54, 256 / 88, 0.4, 260);

// --- BUILD WORLD, TEXTURES, SKY, ROAD, TRAFFIC & AUDIO ---
const textures = createTextureBank(renderer.capabilities.getMaxAnisotropy());
const sky = createSkySystem(scene);
const road = createHarborRoadNetwork();
const world = createHarborWorld(scene, road, textures);
const traffic = createTrafficSystem(scene, road, textures);
const sound = createSoundEngine();
const cockpit = createCockpitRig(textures);

// --- GAME STATE ---
let stage: StageMode = 'crew';
let cameraMode: CameraMode = 'chase';
let currentWeather: WeatherId = 'quayside';
let selectedCrewId: CrewMember['id'] = 'vela';
let selectedVehicleId: FleetCatalogEntry['id'] = 'kite';
let selectedOutfitIndex = 0;
let menuOpen = false;
let headlightsOn = true;
let wipersActive = true;

let crewYaw = Math.PI - 0.14;
let crewAutoRotate = true;
let garageOrbitAngle = Math.PI - 0.62;
let garageOrbitPitch = 0.12;
let driveOrbitAngle = 0.72;

// Courier Dispatch Shift Progression
let waypointIndex = 0;
let deliveriesDone = 0;
let handoverHoldTimer = 0;

// --- ACTIVE CREW ACTOR & PLAYER VEHICLE ---
let crewActor: CharacterActor | null = null;
let customGlbGroup: THREE.Group | null = null;
let customGlbMixer: THREE.AnimationMixer | null = null;
let playerVehicle: BuiltVehicle | null = null;
const driveState = createDrivingState(road);

function getSelectedCrew(): CrewMember {
  return CREW_ROSTER.find((c) => c.id === selectedCrewId) ?? CREW_ROSTER[0];
}

function getSelectedVehicleEntry(): FleetCatalogEntry {
  return FLEET_CATALOG.find((v) => v.id === selectedVehicleId) ?? FLEET_CATALOG[0];
}

let crewLoadToken = 0;

function mountCrewActor(crewId: CrewMember['id']): void {
  selectedCrewId = crewId;
  const reqToken = ++crewLoadToken;

  if (customGlbGroup) {
    world.controlRoom.turntablePivot.remove(customGlbGroup);
    customGlbGroup = null;
    customGlbMixer = null;
  }
  if (crewActor) {
    world.controlRoom.turntablePivot.remove(crewActor.root);
    crewActor.dispose();
  }
  const crew = getSelectedCrew();
  crewActor = buildProceduralCrewActor(crew);
  crewActor.triggerScanSwap();
  world.controlRoom.turntablePivot.add(crewActor.root);
  cockpit.setCrewStyle(crew);

  // Auto-upgrade all 5 crew to Blender 5.3.0 photoreal volumetric GLBs once fetched!
  const heroGlbMap: Record<CrewMember['id'], string> = {
    vela: '/assets/models/vela_hero.glb',
    reed: '/assets/models/reed_hero.glb',
    mara: '/assets/models/mara_hero.glb',
    serein: '/assets/models/serein_hero.glb',
    iven: '/assets/models/iven_hero.glb',
  };
  const glbUrl = heroGlbMap[crewId];
  if (glbUrl) {
    void loadCustomGlbActor(glbUrl, crew.height)
      .then((loaded) => {
        if (reqToken !== crewLoadToken) return;
        if (crewActor) crewActor.bodyRig.visible = false; // Keep grounded contact shadow & scan ring!
        customGlbGroup = loaded.group;
        customGlbMixer = loaded.mixer;
        world.controlRoom.turntablePivot.add(customGlbGroup);
      })
      .catch(() => {
        /* Procedural sculpted actor remains visible */
      });
  }

  // Also default suggested vehicle hint to crew's preference when browsing crew
  const defVehicle = FLEET_CATALOG.find((v) => v.id === crew.defaultVehicle) ?? FLEET_CATALOG[0];
  hud.syncCrewState(crewId, defVehicle.name);
}

function mountPlayerVehicle(vehicleId: FleetCatalogEntry['id'], outfitIdx: number): void {
  selectedVehicleId = vehicleId;
  selectedOutfitIndex = outfitIdx;

  if (playerVehicle) {
    playerVehicle.chassisGroup.remove(cockpit.root);
    scene.remove(playerVehicle.root);
    playerVehicle.dispose();
  }
  const entry = getSelectedVehicleEntry();
  const safeOutfit = Math.min(outfitIdx, entry.outfits.length - 1);
  selectedOutfitIndex = safeOutfit;

  playerVehicle = buildProceduralVehicle(entry, textures, {
    isTraffic: false,
    outfitIndex: safeOutfit,
  });
  playerVehicle.chassisGroup.add(cockpit.root);
  cockpit.setVehicleLabel(entry.name);
  cockpit.setCrewStyle(getSelectedCrew());
  scene.add(playerVehicle.root);

  placeVehicleForCurrentStage();
  hud.syncGarageState(vehicleId, safeOutfit, currentWeather);
}

function placeVehicleForCurrentStage(): void {
  if (!playerVehicle) return;
  if (stage === 'garage' || stage === 'crew') {
    playerVehicle.root.position.copy(world.motorPoolOrigin);
    playerVehicle.root.position.y = 0.02;
    playerVehicle.root.rotation.set(0, world.motorPoolHeading, 0);
    playerVehicle.chassisGroup.rotation.set(0, 0, 0);
    playerVehicle.exteriorCabinGroup.visible = true;
    cockpit.root.visible = false;
  } else {
    playerVehicle.root.position.copy(driveState.position);
    playerVehicle.root.rotation.set(0, driveState.yaw, 0);
  }
}

function applyWeather(id: WeatherId): void {
  currentWeather = id;
  const preset = sky.applyWeather(id, renderer, scene);
  world.setWeatherVisuals(preset);
  hud.syncGarageState(selectedVehicleId, selectedOutfitIndex, currentWeather);
  hud.syncTopBar({
    audioOn: sound.enabled,
    stationName: sound.getStation().name,
    cameraMode,
    weather: currentWeather,
  });
}

function activateWaypoint(index: number, announce = true): void {
  waypointIndex = index % road.waypoints.length;
  const wp = road.waypoints[waypointIndex];
  world.setWaypointPosition(wp.position);
  hud.setDispatchMessage(wp.dispatchSender, wp.dispatchText);
  if (announce) {
    sound.playRadioChime();
    hud.showRadioTransmission(getSelectedCrew(), wp.replyText);
  }
}

function setStage(next: StageMode): void {
  stage = next;
  menuOpen = false;
  hud.setMenuOpen(false);
  hud.setStage(next);
  world.setStageMode(next);

  if (next === 'crew') {
    camera.fov = 38;
    camera.updateProjectionMatrix();
    placeVehicleForCurrentStage();
  } else if (next === 'garage') {
    camera.fov = 40;
    camera.updateProjectionMatrix();
    garageOrbitAngle = Math.PI - 0.28;
    garageOrbitPitch = 0.11;
    placeVehicleForCurrentStage();
  } else {
    resetVehicleToRoad(driveState, road, 0.02);
    placeVehicleForCurrentStage();
    applyCameraMode(cameraMode);
    activateWaypoint(0, true);
  }
}

function applyCameraMode(mode: CameraMode): void {
  cameraMode = mode;
  if (playerVehicle) {
    const inCockpit = stage === 'drive' && mode === 'cockpit';
    cockpit.root.visible = inCockpit;
    playerVehicle.exteriorCabinGroup.visible = !inCockpit;
  }
  camera.fov = mode === 'cockpit' ? 62 : mode === 'hood' ? 58 : 50;
  camera.updateProjectionMatrix();
  hud.syncTopBar({
    audioOn: sound.enabled,
    stationName: sound.getStation().name,
    cameraMode,
    weather: currentWeather,
  });
}

// --- HUD INITIALIZATION ---
const hud = createHud(uiRoot, {
  onSelectCrew: (crewId) => {
    sound.unlock();
    mountCrewActor(crewId);
  },
  onRotateCrew: (deltaRad) => {
    crewAutoRotate = false;
    crewYaw += deltaRad;
  },
  onUploadGlb: async (file) => {
    const url = URL.createObjectURL(file);
    try {
      const loaded = await loadCustomGlbActor(url);
      if (crewActor) crewActor.root.visible = false;
      if (customGlbGroup) world.controlRoom.turntablePivot.remove(customGlbGroup);
      customGlbGroup = loaded.group;
      customGlbMixer = loaded.mixer;
      world.controlRoom.turntablePivot.add(customGlbGroup);
    } catch (err) {
      console.error('Failed to load custom GLB character:', err);
    } finally {
      URL.revokeObjectURL(url);
    }
  },
  onBeginShift: () => {
    sound.unlock();
    sound.playRadioChime();
    setStage('garage');
  },
  onSelectVehicle: (vehicleId) => {
    sound.unlock();
    mountPlayerVehicle(vehicleId, 0);
  },
  onSelectOutfit: (outfitIdx) => {
    selectedOutfitIndex = outfitIdx;
    const entry = getSelectedVehicleEntry();
    const outfit = entry.outfits[outfitIdx];
    if (playerVehicle && outfit) playerVehicle.setOutfit(outfit);
  },
  onSelectWeather: (weather) => {
    applyWeather(weather);
  },
  onAssignVehicle: () => {
    sound.unlock();
    sound.playHandover();
    setStage('drive');
  },
  onBackToCrew: () => {
    setStage('crew');
  },
  onToggleAudio: () => {
    sound.setEnabled(!sound.enabled);
    hud.syncTopBar({
      audioOn: sound.enabled,
      stationName: sound.getStation().name,
      cameraMode,
      weather: currentWeather,
    });
  },
  onCycleRadio: () => {
    sound.unlock();
    const st = sound.cycleStation();
    hud.syncTopBar({
      audioOn: sound.enabled,
      stationName: st.name,
      cameraMode,
      weather: currentWeather,
    });
  },
  onCycleCamera: () => {
    const order: CameraMode[] = ['chase', 'cockpit', 'hood', 'orbit'];
    const next = order[(order.indexOf(cameraMode) + 1) % order.length];
    applyCameraMode(next);
  },
  onCycleWeather: () => {
    const next = WEATHER_ORDER[(WEATHER_ORDER.indexOf(currentWeather) + 1) % WEATHER_ORDER.length];
    applyWeather(next);
  },
  onToggleMenu: () => {
    menuOpen = !menuOpen;
    hud.setMenuOpen(menuOpen);
  },
  onResetRoad: () => {
    resetVehicleToRoad(driveState, road, driveState.roadT);
  },
  onReturnGarage: () => {
    setStage('garage');
  },
  onReturnCrew: () => {
    setStage('crew');
  },
});

// --- INPUT HANDLING (KEYBOARD + POINTER ORBIT) ---
const keys = new Set<string>();

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  keys.add(e.code);

  if (e.code === 'Escape' && stage === 'drive') {
    menuOpen = !menuOpen;
    hud.setMenuOpen(menuOpen);
    return;
  }
  if (stage === 'crew') {
    if (e.code === 'ArrowLeft') {
      crewAutoRotate = false;
      crewYaw -= 0.35;
    } else if (e.code === 'ArrowRight') {
      crewAutoRotate = false;
      crewYaw += 0.35;
    } else if (e.code === 'Enter') {
      sound.unlock();
      setStage('garage');
    }
    return;
  }
  if (stage === 'garage') {
    if (e.code === 'Enter') {
      sound.unlock();
      setStage('drive');
    }
    return;
  }

  // Gameplay hotkeys
  if (stage === 'drive') {
    if (e.code === 'KeyC') {
      const order: CameraMode[] = ['chase', 'cockpit', 'hood', 'orbit'];
      applyCameraMode(order[(order.indexOf(cameraMode) + 1) % order.length]);
    } else if (e.code === 'KeyT') {
      const next = WEATHER_ORDER[(WEATHER_ORDER.indexOf(currentWeather) + 1) % WEATHER_ORDER.length];
      applyWeather(next);
    } else if (e.code === 'KeyN') {
      const st = sound.cycleStation();
      hud.syncTopBar({ audioOn: sound.enabled, stationName: st.name, cameraMode, weather: currentWeather });
    } else if (e.code === 'KeyL') {
      headlightsOn = !headlightsOn;
    } else if (e.code === 'KeyR') {
      wipersActive = !wipersActive;
    } else if (e.code === 'KeyH') {
      sound.unlock();
      sound.playHorn();
    } else if (e.code === 'KeyM') {
      const card = document.getElementById('dispatch-card');
      card?.classList.toggle('hidden');
    } else if (e.code === 'Backspace') {
      resetVehicleToRoad(driveState, road, driveState.roadT);
    }
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

// Pointer drag orbit for Shift Register, Motor Pool, and Drive Orbit camera
let dragging = false;
let lastPointerX = 0;
let lastPointerY = 0;

canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  dragging = true;
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
  if (stage === 'crew') crewAutoRotate = false;
});
window.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastPointerX;
  const dy = e.clientY - lastPointerY;
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;

  if (stage === 'crew') {
    crewYaw += dx * 0.011;
  } else if (stage === 'garage') {
    garageOrbitAngle -= dx * 0.008;
    garageOrbitPitch = THREE.MathUtils.clamp(garageOrbitPitch + dy * 0.004, 0.03, 0.55);
  } else if (stage === 'drive' && cameraMode === 'orbit') {
    driveOrbitAngle -= dx * 0.008;
  }
});
window.addEventListener('pointerup', () => {
  dragging = false;
});

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloomPass.setSize(w, h);
});

// --- BOOTSTRAP INITIAL SCENE ---
mountCrewActor('vela');
mountPlayerVehicle('kite', 0);
applyWeather('quayside');
setStage('crew');

// --- CAMERA TRACKING HELPERS (ZERO JITTER: sampled from presented vehicle pose!) ---
const chaseCamPos = new THREE.Vector3();
const chaseLookTarget = new THREE.Vector3();
let chaseInitialized = false;
const tmpWorldPos = new THREE.Vector3();
const tmpWorldLook = new THREE.Vector3();
let frameCount = 0;

function updateCamera(dt: number, time: number): void {
  if (stage === 'crew') {
    const o = world.controlRoom.stageOrigin;
    // Closer heroic full-body framing matching crew_selector_ref.jpg!
    camera.position.set(o.x - 0.36, o.y + 1.06, o.z - 3.08);
    camera.lookAt(o.x - 0.42, o.y + 0.94, o.z + 1.6);
    chaseInitialized = false;
    return;
  }

  if (stage === 'garage') {
    const mp = world.motorPoolOrigin;
    const radius = 6.2;
    const camX = mp.x + Math.sin(garageOrbitAngle) * Math.cos(garageOrbitPitch) * radius;
    const camY = mp.y + 1.12 + Math.sin(garageOrbitPitch) * radius * 0.78;
    const camZ = mp.z + Math.cos(garageOrbitAngle) * Math.cos(garageOrbitPitch) * radius;
    camera.position.set(camX, camY, camZ);
    // Look slightly right of car center so Kite 04 sits heroically left-center beside the Motor Pool glass panel!
    const rightVec = new THREE.Vector3(Math.cos(garageOrbitAngle), 0, -Math.sin(garageOrbitAngle));
    camera.lookAt(
      mp.x + rightVec.x * 0.92,
      mp.y + 0.78,
      mp.z + rightVec.z * 0.92,
    );
    chaseInitialized = false;
    return;
  }

  if (!playerVehicle) return;
  const carRoot = playerVehicle.root;
  carRoot.updateMatrixWorld(true);

  if (cameraMode === 'cockpit') {
    tmpWorldPos.copy(cockpit.cameraAnchor);
    playerVehicle.chassisGroup.localToWorld(tmpWorldPos);
    tmpWorldLook.copy(cockpit.cameraLookOffset);
    playerVehicle.chassisGroup.localToWorld(tmpWorldLook);
    // Subtle micro-vibration at speed
    const vibe = Math.min(1, driveState.speedKmh / 140) * 0.004;
    tmpWorldPos.y += Math.sin(time * 28) * vibe;
    camera.position.copy(tmpWorldPos);
    camera.lookAt(tmpWorldLook);
    chaseInitialized = false;
    return;
  }

  if (cameraMode === 'hood') {
    tmpWorldPos.set(0, playerVehicle.design.cabin.belt + 0.34, 0.38);
    playerVehicle.chassisGroup.localToWorld(tmpWorldPos);
    tmpWorldLook.set(0, playerVehicle.design.cabin.belt + 0.14, 18);
    playerVehicle.chassisGroup.localToWorld(tmpWorldLook);
    camera.position.copy(tmpWorldPos);
    camera.lookAt(tmpWorldLook);
    chaseInitialized = false;
    return;
  }

  if (cameraMode === 'orbit') {
    const a = driveState.yaw + driveOrbitAngle;
    const r = 6.4;
    camera.position.set(
      driveState.position.x + Math.sin(a) * r,
      driveState.position.y + 2.05,
      driveState.position.z + Math.cos(a) * r,
    );
    camera.lookAt(driveState.position.x, driveState.position.y + 0.85, driveState.position.z);
    chaseInitialized = false;
    return;
  }

  // CHASE CAMERA (Smooth critically-damped follow from exact presented vehicle pose!)
  const backDist = 6.55 + driveState.nitroActive * 0.75 + Math.min(0.65, driveState.speedKmh / 220);
  const height = 2.12;
  const sinY = Math.sin(driveState.yaw);
  const cosY = Math.cos(driveState.yaw);
  const desiredPos = tmpWorldPos.set(
    driveState.position.x - sinY * backDist - cosY * driveState.steerAngle * 0.9,
    driveState.position.y + height,
    driveState.position.z - cosY * backDist + sinY * driveState.steerAngle * 0.9,
  );
  const desiredLook = tmpWorldLook.set(
    driveState.position.x + sinY * 6.5,
    driveState.position.y + 0.95,
    driveState.position.z + cosY * 6.5,
  );

  if (!chaseInitialized) {
    chaseCamPos.copy(desiredPos);
    chaseLookTarget.copy(desiredLook);
    chaseInitialized = true;
  } else {
    const posLerp = 1 - Math.exp(-8.5 * dt);
    const lookLerp = 1 - Math.exp(-12.5 * dt);
    chaseCamPos.lerp(desiredPos, posLerp);
    chaseLookTarget.lerp(desiredLook, lookLerp);
  }
  camera.position.copy(chaseCamPos);
  camera.lookAt(chaseLookTarget);
}

// --- EXPOSE DETERMINISTIC QA / DEMO API ON WINDOW ---
declare global {
  interface Window {
    __tideworks?: {
      setStage: (s: StageMode) => void;
      setCamera: (c: CameraMode) => void;
      setWeather: (w: WeatherId) => void;
      setCrew: (id: CrewMember['id']) => void;
      setCrewYaw: (yawRad: number, autoRotate?: boolean) => void;
      loadCrewGlbUrl: (url: string) => Promise<void>;
      setVehicle: (id: FleetCatalogEntry['id'], outfitIdx?: number) => void;
      setCruiseDemo: (speedKmh: number, braking?: boolean, roadT?: number) => void;
      getState: () => Record<string, unknown>;
    };
  }
}

let forcedDemoBrake = false;

window.__tideworks = {
  setStage,
  setCamera: applyCameraMode,
  setWeather: applyWeather,
  setCrew: mountCrewActor,
  setCrewYaw: (yawRad, autoRotate = false) => {
    crewYaw = yawRad;
    crewAutoRotate = autoRotate;
    world.controlRoom.turntablePivot.rotation.y = crewYaw;
  },
  loadCrewGlbUrl: async (url) => {
    const reqToken = ++crewLoadToken;
    const loaded = await loadCustomGlbActor(url);
    if (reqToken !== crewLoadToken) return;
    if (customGlbGroup) world.controlRoom.turntablePivot.remove(customGlbGroup);
    if (crewActor) crewActor.bodyRig.visible = false;
    customGlbGroup = loaded.group;
    customGlbMixer = loaded.mixer;
    world.controlRoom.turntablePivot.add(customGlbGroup);
  },
  setVehicle: (id, outfitIdx = 0) => mountPlayerVehicle(id, outfitIdx),
  setCruiseDemo: (speedKmh, braking = false, roadT) => {
    if (typeof roadT === 'number') {
      resetVehicleToRoad(driveState, road, roadT);
    }
    driveState.speedMs = speedKmh / 3.6;
    driveState.speedKmh = speedKmh;
    driveState.brakingVisual = braking;
    forcedDemoBrake = braking;
    driveState.gear = speedKmh > 60 ? '4' : speedKmh > 35 ? '3' : '2';
    driveState.rpmNorm = 0.56;
    chaseInitialized = false;
  },
  getState: () => ({
    stage,
    cameraMode,
    weather: currentWeather,
    crew: selectedCrewId,
    vehicle: selectedVehicleId,
    speedKmh: Math.round(driveState.speedKmh),
    district: driveState.district,
    deliveriesDone,
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
  }),
};

// --- MAIN ANIMATION LOOP ---
let lastTime = performance.now();
let simTime = 0;

function readDriveControls(): DriveControls {
  const throttle = keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0;
  const brake = keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0;
  const left = keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0;
  const right = keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0;
  return {
    throttle,
    brake,
    steerInput: left - right,
    handbrake: keys.has('Space'),
    nitro: keys.has('ShiftLeft') || keys.has('ShiftRight'),
  };
}

function animate(now: number): void {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  simTime += dt;
  frameCount++;

  const preset = sky.getCurrent();
  const nightFactor =
    currentWeather === 'night' ? 1.0 : currentWeather === 'dusk' ? 0.65 : currentWeather === 'squall' ? 0.5 : 0.25;

  // 1. Update Stage-Specific Simulation
  if (stage === 'crew') {
    if (crewAutoRotate) crewYaw += dt * 0.14;
    world.controlRoom.turntablePivot.rotation.y = crewYaw;
    crewActor?.updateIdle(simTime, dt);
    customGlbMixer?.update(dt);
    if (customGlbGroup && !customGlbMixer) {
      // Subtle grounded breathing & poise for photoreal volumetric GLB (soles remain anchored at y = 0!)
      customGlbGroup.scale.set(1, 1 + Math.sin(simTime * 1.65) * 0.0035, 1);
      customGlbGroup.rotation.z = Math.sin(simTime * 0.72) * 0.008;
    }
  } else if (stage === 'garage') {
    if (!dragging) garageOrbitAngle += dt * 0.08;
    playerVehicle?.setLightsState({
      braking: false,
      headlights: 0.28 + nightFactor * 0.3,
      nightFactor,
      nitro: 0,
    });
    if (playerVehicle?.brakePointLight) playerVehicle.brakePointLight.intensity = 0;
    if (playerVehicle?.roadGlowMesh) playerVehicle.roadGlowMesh.visible = false;
  } else if (stage === 'drive' && playerVehicle) {
    const controls = menuOpen
      ? { throttle: 0, brake: 0, steerInput: 0, handbrake: true, nitro: false }
      : readDriveControls();

    if (controls.throttle > 0 || controls.brake > 0) forcedDemoBrake = false;

    const entry = getSelectedVehicleEntry();
    stepDrivingPhysics(driveState, controls, entry, road, traffic.cars, dt);
    if (forcedDemoBrake) driveState.brakingVisual = true;

    if (driveState.impactImpulse > 0.12) {
      sound.playImpact(driveState.impactImpulse);
    }

    // Apply presented pose to player vehicle mesh
    playerVehicle.root.position.copy(driveState.position);
    playerVehicle.root.rotation.set(0, driveState.yaw, 0);
    playerVehicle.chassisGroup.rotation.set(driveState.pitch, 0, driveState.roll);

    // Unified steering & wheel spin
    for (const pivot of playerVehicle.frontWheelSteer) {
      pivot.rotation.y = driveState.steerAngle;
    }
    const travelDist = driveState.speedMs * dt;
    for (let i = 0; i < playerVehicle.wheelSpins.length; i++) {
      playerVehicle.wheelSpins[i].rotation.x += travelDist / playerVehicle.wheelRadii[i];
    }

    playerVehicle.setLightsState({
      braking: driveState.brakingVisual,
      headlights: headlightsOn ? preset.headlightStrength + 0.55 : 0.15,
      nightFactor,
      nitro: driveState.nitroActive,
    });

    // Update 3D interior cockpit (steering wheel, driver hands IK, wipers, live amber gauges!)
    if (cameraMode === 'cockpit') {
      cockpit.update({
        dt,
        time: simTime,
        steerAngle: driveState.steerAngle,
        speedKmh: driveState.speedKmh,
        rpmNorm: driveState.rpmNorm,
        gear: driveState.gear,
        boostNorm: driveState.nitroCharge,
        headlightsOn,
        wipersActive,
        rainIntensity: preset.rain,
      });
    }

    // Courier Dispatch Handover Check (arrive within 15m and slow below 18 km/h!)
    const activeWp = road.waypoints[waypointIndex];
    const distToWp = driveState.position.distanceTo(activeWp.position);
    if (distToWp < 15 && driveState.speedKmh < 18) {
      handoverHoldTimer += dt;
      if (handoverHoldTimer > 0.55) {
        handoverHoldTimer = 0;
        deliveriesDone++;
        sound.playHandover();
        activateWaypoint(waypointIndex + 1, true);
      }
    } else {
      handoverHoldTimer = 0;
    }

    // Update audio engine
    sound.update({
      dt,
      driving: !menuOpen,
      speedKmh: driveState.speedKmh,
      rpmNorm: driveState.rpmNorm,
      throttle: controls.throttle,
      nitro: driveState.nitroActive,
      rainIntensity: preset.rain,
      inCockpit: cameraMode === 'cockpit',
    });

    // Update HUD gauges & minimap
    hud.updateGameplayTelemetry({
      drive: driveState,
      road,
      waypoint: road.waypoints[waypointIndex],
      traffic: traffic.cars,
      cameraMode,
      buildings: world.buildingFootprints,
      deliveriesDone,
      time: simTime,
    });
  }

  // 2. Always keep ambient harbor alive (traffic, bobbing boats, rain, water reflections, sky!)
  const focusPos =
    stage === 'crew'
      ? world.controlRoom.stageOrigin
      : stage === 'garage'
        ? world.motorPoolOrigin
        : driveState.position;

  traffic.update(dt, focusPos, nightFactor);
  updateCamera(dt, simTime);
  sky.update(simTime, camera.position);
  world.update(simTime, dt, focusPos, preset.rain);

  // 3. Render Live Rearview Mirror Texture in Cockpit Mode (every 2nd frame for smooth 60fps!)
  if (stage === 'drive' && cameraMode === 'cockpit' && playerVehicle && frameCount % 2 === 0) {
    const sinY = Math.sin(driveState.yaw);
    const cosY = Math.cos(driveState.yaw);
    mirrorCamera.position.set(
      driveState.position.x - sinY * 1.4,
      driveState.position.y + 1.32,
      driveState.position.z - cosY * 1.4,
    );
    mirrorCamera.lookAt(
      driveState.position.x - sinY * 26,
      driveState.position.y + 1.15,
      driveState.position.z - cosY * 26,
    );
    const prevVis = cockpit.root.visible;
    const prevRain = world.rainLines.visible;
    cockpit.root.visible = false;
    world.rainLines.visible = false;
    renderer.setRenderTarget(mirrorRT);
    renderer.render(scene, mirrorCamera);
    renderer.setRenderTarget(null);
    cockpit.root.visible = prevVis;
    world.rainLines.visible = prevRain;
    cockpit.mirrorScreenMat.map = mirrorRT.texture;
    cockpit.mirrorScreenMat.color.setHex(0xffffff);
    cockpit.mirrorScreenMat.needsUpdate = true;
    cockpit.sideMirrorMat.map = mirrorRT.texture;
    cockpit.sideMirrorMat.color.setHex(0xd8e0e6);
    cockpit.sideMirrorMat.needsUpdate = true;
  }

  // 4. Final Render via ACES + Selective Bloom + Filmic Coastal-Noir Grading
  filmGradePass.uniforms.uTime.value = simTime;
  composer.render();
}

requestAnimationFrame(animate);
