import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import '../third_party/harbour-water.js';
import type { HarbourWaterInstance } from '../third_party/types';
import type { TextureBank } from '../engine/textures';
import type { HarborRoadNetwork } from './harborRoad';
import type { WeatherPreset } from '../engine/sky';

export interface StreetLamp {
  position: THREE.Vector3;
  bulbMat: THREE.MeshStandardMaterial;
  poolMat: THREE.MeshBasicMaterial;
}

export interface HarborWorld {
  group: THREE.Group;
  water: HarbourWaterInstance;
  rainLines: THREE.LineSegments;
  controlRoom: {
    group: THREE.Group;
    turntablePivot: THREE.Group;
    stageOrigin: THREE.Vector3;
    lights: THREE.Light[];
  };
  motorPoolOrigin: THREE.Vector3;
  motorPoolHeading: number;
  waypointMarker: THREE.Group;
  buildingFootprints: { x: number; z: number; rx: number; rz: number }[];
  setWeatherVisuals: (preset: WeatherPreset) => void;
  setWaypointPosition: (pos: THREE.Vector3) => void;
  setStageMode: (mode: 'crew' | 'garage' | 'drive') => void;
  update: (time: number, dt: number, focusPos: THREE.Vector3, rainAmount: number) => void;
  dispose: () => void;
}

function seeded(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function makePoolGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 6, 128, 128, 124);
  grad.addColorStop(0, 'rgba(255, 198, 118, 0.92)');
  grad.addColorStop(0.32, 'rgba(255, 152, 74, 0.44)');
  grad.addColorStop(0.68, 'rgba(180, 96, 44, 0.14)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBerthSignTexture(label: string, accent = '#e8a24a'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1b2024';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 12, 64);
  ctx.fillStyle = '#d8dee2';
  ctx.font = '700 30px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 28, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildRoadRibbonGeometry(
  road: HarborRoadNetwork,
  halfWidth: number,
  yHeight: number,
  lateralShift = 0,
  uvRepeatPerMeter = 0.085,
): THREE.BufferGeometry {
  const samples = road.samples;
  const n = samples.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  let accumDist = 0;
  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    if (i > 0) {
      accumDist += s.point.distanceTo(samples[(i - 1) % n].point);
    }
    const leftPt = s.point.clone().addScaledVector(s.right, lateralShift - halfWidth);
    const rightPt = s.point.clone().addScaledVector(s.right, lateralShift + halfWidth);

    positions.push(leftPt.x, yHeight, leftPt.z);
    positions.push(rightPt.x, yHeight, rightPt.z);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, accumDist * uvRepeatPerMeter);
    uvs.push(1, accumDist * uvRepeatPerMeter);

    if (i < n) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 3;
      const d = a + 2;
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function buildCurbWallGeometry(
  road: HarborRoadNetwork,
  lateralOffset: number,
  topY: number,
  bottomY: number,
  thickness: number,
): THREE.BufferGeometry {
  const samples = road.samples;
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let accum = 0;

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    if (i > 0) accum += s.point.distanceTo(samples[(i - 1) % n].point);

    const inner = s.point.clone().addScaledVector(s.right, lateralOffset);
    const outer = s.point.clone().addScaledVector(s.right, lateralOffset + thickness);

    // 4 verts per station: inner-bottom, inner-top, outer-top, outer-bottom
    positions.push(
      inner.x, bottomY, inner.z,
      inner.x, topY, inner.z,
      outer.x, topY, outer.z,
      outer.x, bottomY, outer.z,
    );
    const v = accum * 0.2;
    uvs.push(0, v, 0.25, v, 0.75, v, 1, v);

    if (i < n) {
      const base = i * 4;
      const next = (i + 1) * 4;
      // Inner face
      indices.push(base + 0, base + 1, next + 1, base + 0, next + 1, next + 0);
      // Top cap
      indices.push(base + 1, base + 2, next + 2, base + 1, next + 2, next + 1);
      // Outer face
      indices.push(base + 2, base + 3, next + 3, base + 2, next + 3, next + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeCurbStripeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#33383c';
  ctx.fillRect(0, 0, 128, 128);
  // Subtle weathered maritime rust-oxide & slate safety curb edge
  ctx.fillStyle = '#5c312a';
  ctx.fillRect(0, 0, 26, 64);
  ctx.fillStyle = '#687075';
  ctx.fillRect(0, 64, 26, 64);
  // Concrete weathering streak
  ctx.fillStyle = 'rgba(18, 22, 26, 0.35)';
  ctx.fillRect(0, 0, 128, 14);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a detailed multi-story modular waterfront industrial building
 * per MengTo's `3d-modular-buildings` skill (base, occupied window bays, cornice, penthouse, optional open berth garage!).
 */
function buildModularPortBuilding(opts: {
  width: number;
  depth: number;
  floors: number;
  wallMat: THREE.Material;
  trimMat: THREE.Material;
  windowMat: THREE.Material;
  corrugatedMat: THREE.Material;
  berthLabel?: string;
}): THREE.Group {
  const { width, depth, floors, wallMat, trimMat, windowMat, corrugatedMat, berthLabel } = opts;
  const g = new THREE.Group();
  const floorH = 3.6;
  const totalH = floors * floorH + 1.2;

  // Main architectural mass
  const core = new THREE.Mesh(new THREE.BoxGeometry(width, totalH, depth), wallMat);
  core.position.y = totalH * 0.5;
  core.castShadow = true;
  core.receiveShadow = true;
  g.add(core);

  // Projecting dark concrete ground plinth + rooftop parapet cornice
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(width + 0.35, 1.0, depth + 0.35), trimMat);
  plinth.position.y = 0.5;
  g.add(plinth);

  const cornice = new THREE.Mesh(new THREE.BoxGeometry(width + 0.45, 0.55, depth + 0.45), trimMat);
  cornice.position.y = totalH + 0.12;
  g.add(cornice);

  // Floor belt bands & recessed modular window strips on front/back/side faces
  const bayWidth = 3.2;
  const frontBays = Math.max(2, Math.floor((width - 2.0) / bayWidth));
  const sideBays = Math.max(2, Math.floor((depth - 2.0) / bayWidth));

  for (let f = 1; f < floors; f++) {
    const wy = f * floorH + 2.1;
    // Front (+Z) & Back (-Z) window ribbons
    const winW = frontBays * 2.55;
    for (const faceZ of [depth * 0.5 + 0.04, -depth * 0.5 - 0.04]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(winW, 1.95), windowMat);
      strip.position.set(0, wy, faceZ);
      if (faceZ < 0) strip.rotation.y = Math.PI;
      // Scale UVs so each window cell stays human-scale
      const uv = strip.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * (frontBays * 0.5), uv.getY(i) * 0.25 + ((f * 0.25) % 1));
      }
      g.add(strip);

      // Projecting concrete window sill
      const sill = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.3, 0.16, 0.24), trimMat);
      sill.position.set(0, wy - 1.04, faceZ + (faceZ > 0 ? 0.06 : -0.06));
      g.add(sill);
    }

    // Left (-X) & Right (+X) window ribbons
    const sideWinW = sideBays * 2.4;
    for (const faceX of [width * 0.5 + 0.04, -width * 0.5 - 0.04]) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(sideWinW, 1.95), windowMat);
      strip.position.set(faceX, wy, 0);
      strip.rotation.y = faceX > 0 ? Math.PI / 2 : -Math.PI / 2;
      const uv = strip.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, uv.getX(i) * (sideBays * 0.5), uv.getY(i) * 0.25 + (((f + 1) * 0.25) % 1));
      }
      g.add(strip);
    }
  }

  // Rooftop mechanical penthouse + pipe vents
  const phW = width * 0.42;
  const phD = depth * 0.38;
  const penthouse = new THREE.Mesh(new THREE.BoxGeometry(phW, 2.2, phD), trimMat);
  penthouse.position.set(-width * 0.16, totalH + 1.1, -depth * 0.12);
  g.add(penthouse);

  // Open Illuminated Berth Garage Bay on ground floor (+Z face!)
  if (berthLabel) {
    const bayW = Math.min(width * 0.58, 6.2);
    const bayH = 3.6;
    const zFace = depth * 0.5;

    // Dark recessed interior bay box
    const cavity = new THREE.Mesh(
      new THREE.BoxGeometry(bayW, bayH, 0.4),
      new THREE.MeshStandardMaterial({ color: 0x1e1a16, roughness: 0.9 }),
    );
    cavity.position.set(0, bayH * 0.5, zFace - 0.12);
    g.add(cavity);

    // Half-rolled corrugated shutter at top
    const shutter = new THREE.Mesh(new THREE.BoxGeometry(bayW - 0.2, 1.1, 0.15), corrugatedMat);
    shutter.position.set(0, bayH - 0.55, zFace + 0.06);
    g.add(shutter);

    // Warm glowing halogen ceiling fixture inside bay (matches frame_12 & frame_16!)
    const lampBar = new THREE.Mesh(
      new THREE.BoxGeometry(bayW * 0.72, 0.14, 0.24),
      new THREE.MeshBasicMaterial({ color: 0xffe4ad }),
    );
    lampBar.position.set(0, bayH - 1.12, zFace + 0.12);
    g.add(lampBar);

    // Steel canopy awning above garage door
    const awning = new THREE.Mesh(new THREE.BoxGeometry(bayW + 1.1, 0.18, 1.45), trimMat);
    awning.position.set(0, bayH + 0.16, zFace + 0.65);
    g.add(awning);

    // Giant orange/steel cable winding drum silhouette sitting in the lit berth bay!
    const drumGroup = new THREE.Group();
    drumGroup.position.set(0, 1.05, zFace + 0.14);
    const flangeMat = new THREE.MeshStandardMaterial({ color: 0x343a40, metalness: 0.6, roughness: 0.45 });
    const cableMat = new THREE.MeshStandardMaterial({ color: 0x8f422b, metalness: 0.4, roughness: 0.55 });
    const drumCore = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 1.5, 16), cableMat);
    drumCore.rotation.z = Math.PI / 2;
    drumGroup.add(drumCore);
    for (const fx of [-0.78, 0.78]) {
      const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.1, 18), flangeMat);
      flange.rotation.z = Math.PI / 2;
      flange.position.x = fx;
      drumGroup.add(flange);
    }
    g.add(drumGroup);

    // Crisp Berth Signage above awning
    const signMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 0.8),
      new THREE.MeshBasicMaterial({ map: makeBerthSignTexture(berthLabel) }),
    );
    signMesh.position.set(0, bayH + 0.85, zFace + 0.08);
    g.add(signMesh);
  }

  return g;
}

/**
 * Builds an iconic industrial harbor jib crane silhouette (portal legs, cab, angled truss boom, hook).
 */
function buildHarborCrane(steelMat: THREE.Material, cabMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();

  // Four angled portal legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.62, 11.5, 0.62), steelMat);
      leg.position.set(sx * 2.4, 5.4, sz * 2.4);
      leg.rotation.z = sx * 0.14;
      leg.rotation.x = -sz * 0.14;
      leg.castShadow = true;
      g.add(leg);
    }
  }

  // Portal deck & slewing turntable
  const deck = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.9, 5.2), steelMat);
  deck.position.y = 10.9;
  g.add(deck);

  // Operator machinery cabin
  const cab = new THREE.Mesh(new THREE.BoxGeometry(4.2, 3.6, 5.6), cabMat);
  cab.position.set(0, 13.4, -0.4);
  cab.castShadow = true;
  g.add(cab);

  // Glowing cab front window
  const cabWin = new THREE.Mesh(
    new THREE.PlaneGeometry(3.1, 1.3),
    new THREE.MeshBasicMaterial({ color: 0xffd188 }),
  );
  cabWin.position.set(0, 13.7, 2.42);
  g.add(cabWin);

  // A-frame apex mast
  const mast = new THREE.Mesh(new THREE.BoxGeometry(0.55, 11.0, 0.55), steelMat);
  mast.position.set(0, 19.6, -1.2);
  g.add(mast);

  // Angled jib boom truss stretching out over the harbor
  const boomLen = 28;
  const boomPivot = new THREE.Group();
  boomPivot.position.set(0, 14.4, 1.4);
  boomPivot.rotation.x = -0.68;

  for (const bx of [-0.65, 0.65]) {
    const chord = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, boomLen), steelMat);
    chord.position.set(bx, 0, boomLen * 0.5);
    boomPivot.add(chord);
  }
  const topChord = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, boomLen), steelMat);
  topChord.position.set(0, 1.1, boomLen * 0.5);
  boomPivot.add(topChord);

  for (let i = 1; i < 10; i++) {
    const brace = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.14, 0.14), steelMat);
    brace.position.set(0, 0.55, i * (boomLen / 10));
    boomPivot.add(brace);
  }

  // Blinking red aviation beacon at boom tip
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xff3b24 }),
  );
  beacon.position.set(0, 1.35, boomLen);
  boomPivot.add(beacon);

  g.add(boomPivot);

  // Tension guy cable from apex mast to boom tip
  const tipPos = new THREE.Vector3(0, 14.4 + Math.sin(0.68) * boomLen, 1.4 + Math.cos(0.68) * boomLen);
  const mastTop = new THREE.Vector3(0, 25.0, -1.2);
  const cableDir = new THREE.Vector3().subVectors(tipPos, mastTop);
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, cableDir.length(), 6), steelMat);
  cable.position.copy(mastTop).add(tipPos).multiplyScalar(0.5);
  cable.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), cableDir.normalize());
  g.add(cable);

  // Hanging hoist wire
  const hoist = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 18, 6), steelMat);
  hoist.position.set(tipPos.x, tipPos.y - 9, tipPos.z);
  g.add(hoist);

  return g;
}

export function createHarborWorld(
  scene: THREE.Scene,
  road: HarborRoadNetwork,
  textures: TextureBank,
): HarborWorld {
  const group = new THREE.Group();
  scene.add(group);

  const buildingFootprints: { x: number; z: number; rx: number; rz: number }[] = [];

  // 1. MENGTO'S MIT HARBOUR WATER (Depth-aware reflections + swell + capillary ripples + rain rings!)
  const water = globalThis.HarbourWater.create(THREE, Reflector, {
    size: 760,
    segments: 88,
    mirrorWidth: 512,
    mirrorHeight: 288,
    level: -2.2,
    body: 0x16252e,
    sky: 0x7d8a93,
  });
  water.mesh.position.set(10, -2.2, -90);
  water.setWeather(0.75, 0.65);
  scene.add(water.mesh);

  // 2. WET REFLECTIVE HARBOR ROAD & SEAWALL CURBS
  const roadMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltMap,
    normalMap: textures.asphaltNormal,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughnessMap: textures.asphaltRoughness,
    roughness: 1.0,
    metalness: 0.14,
    envMapIntensity: 1.75,
    side: THREE.DoubleSide,
  });
  const roadGeo = buildRoadRibbonGeometry(road, road.roadWidth * 0.5, 0.04, 0, 0.08);
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // Sidewalk concrete decks & seawall foundation skirting down to below water level (-3.2m)
  const curbStripeTex = makeCurbStripeTexture();
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbStripeTex,
    roughness: 0.52,
    metalness: 0.06,
  });
  const innerCurb = new THREE.Mesh(
    buildCurbWallGeometry(road, -road.roadWidth * 0.5 - 3.6, 0.19, -3.4, 3.6),
    curbMat,
  );
  innerCurb.receiveShadow = true;
  group.add(innerCurb);

  const outerCurb = new THREE.Mesh(
    buildCurbWallGeometry(road, road.roadWidth * 0.5, 0.19, -3.4, 4.4),
    curbMat,
  );
  outerCurb.receiveShadow = true;
  group.add(outerCurb);

  // Concrete Quay Apron Islands (under outer warehouses, container yard & south lock motor pool)
  const quayDeckMat = new THREE.MeshStandardMaterial({
    map: textures.concreteMap,
    normalMap: textures.concreteNormal,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: textures.concreteRoughness,
    roughness: 1.0,
    metalness: 0.12,
    envMapIntensity: 1.4,
  });
  textures.concreteMap.repeat.set(14, 14);
  textures.concreteNormal.repeat.set(14, 14);
  textures.concreteRoughness.repeat.set(14, 14);

  const addQuaySlab = (x: number, z: number, w: number, d: number, yTop = -0.04) => {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 3.4, d), quayDeckMat);
    slab.position.set(x, yTop - 1.7, z);
    slab.receiveShadow = true;
    group.add(slab);
    return slab;
  };

  // South Lock Motor Pool Quay Apron (Stage 2 hero showcase overlooking the sea, boulders & cranes!)
  const motorPoolOrigin = new THREE.Vector3(24, 0, 56);
  const motorPoolHeading = -2.86; // Heroic front-3/4 angle showcasing both pop-up headlamp pods & sea behind!
  addQuaySlab(18, 56, 72, 32, -0.02);

  // Industrial pier aprons surrounding the western, northern, and eastern warehouse clusters
  addQuaySlab(-166, -108, 60, 200, -0.06); // West freight warehouses & container yard
  addQuaySlab(170, -110, 52, 168, -0.06);  // East Berth 06 & port offices
  addQuaySlab(10, -264, 224, 48, -0.06);   // North Caisson terminal apron
  // Central harbor lock pier island inside the loop (leaving open water basin around it!)
  addQuaySlab(-22, -98, 68, 78, -0.06);

  // 3. SCULPTED WET BASALT BREAKWATER BOULDERS (Merged vertices for silky-smooth wet coastal stone!)
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x343c43,
    roughness: 0.32,
    metalness: 0.1,
    normalMap: textures.concreteNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    envMapIntensity: 1.2,
  });
  const rawRock = new THREE.IcosahedronGeometry(1.0, 2);
  rawRock.deleteAttribute('normal');
  const rockGeo = mergeVertices(rawRock, 1e-3);
  rawRock.dispose();
  const rockPosAttr = rockGeo.attributes.position;
  for (let i = 0; i < rockPosAttr.count; i++) {
    const vx = rockPosAttr.getX(i);
    const vy = rockPosAttr.getY(i);
    const vz = rockPosAttr.getZ(i);
    const n = 0.86 + 0.22 * Math.sin(vx * 3.1 + vy * 2.4) * Math.cos(vz * 2.9 - vx * 1.7);
    rockPosAttr.setXYZ(i, vx * n, vy * n, vz * n);
  }
  rockGeo.computeVertexNormals();
  const rockPositions: [number, number, number, number][] = [];
  // Breakwater line just behind Motor Pool & Control Room windows (south-east edge)
  for (let i = 0; i < 48; i++) {
    const u = i / 47;
    const rx = THREE.MathUtils.lerp(-35, 95, u) + (seeded(i * 3.1) - 0.5) * 6;
    const rz = 73 + Math.sin(u * Math.PI * 2.2) * 5 + (seeded(i * 7.3) - 0.5) * 6;
    const scale = 1.6 + seeded(i * 11.7) * 3.2;
    rockPositions.push([rx, -1.35 + scale * 0.38, rz, scale]);
  }
  // Breakwater boulders along east coastal curve
  for (let i = 0; i < 28; i++) {
    const u = i / 27;
    const rx = 56 + u * 68 + (seeded(i + 50) - 0.5) * 6;
    const rz = 32 - u * 64 + (seeded(i + 80) - 0.5) * 5;
    const scale = 1.4 + seeded(i + 120) * 2.4;
    rockPositions.push([rx, -1.4 + scale * 0.36, rz, scale]);
  }
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockPositions.length);
  const dummy = new THREE.Object3D();
  rockPositions.forEach(([x, y, z, s], idx) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(seeded(idx) * 3, seeded(idx + 9) * 3, seeded(idx + 17) * 3);
    dummy.scale.set(s * 1.35, s * 0.72, s * 1.1);
    dummy.updateMatrix();
    rockInst.setMatrixAt(idx, dummy.matrix);
  });
  rockInst.receiveShadow = true;
  group.add(rockInst);

  // Cast-iron maritime mooring bollards around Motor Pool & quay edge
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0x3b3532, metalness: 0.6, roughness: 0.45 });
  for (let i = 0; i < 10; i++) {
    const bx = -10 + i * 7.5;
    const bz = 68.5;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.72, 12), bollardMat);
    post.position.set(bx, 0.36, bz);
    post.castShadow = true;
    group.add(post);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.26, 0.14, 12), bollardMat);
    cap.position.set(bx, 0.74, bz);
    group.add(cap);
  }

  // 4. HARBOR BEACON / LIGHTHOUSE TOWER (Directly visible in the center-right pane outside Control Room!)
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x2a3136, metalness: 0.65, roughness: 0.46 });
  const beaconTower = new THREE.Group();
  beaconTower.position.set(-12, -2.1, 108);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.32, 17, 8), steelMat);
      leg.position.set(sx * 1.4, 8.5, sz * 1.4);
      leg.rotation.z = sx * 0.12;
      leg.rotation.x = -sz * 0.12;
      beaconTower.add(leg);
    }
  }
  const lanternDeck = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 1.9, 0.6, 12), steelMat);
  lanternDeck.position.y = 17.2;
  beaconTower.add(lanternDeck);
  const beaconGlass = new THREE.Mesh(
    new THREE.CylinderGeometry(1.1, 1.1, 1.9, 12),
    new THREE.MeshBasicMaterial({ color: 0xffe5ae }),
  );
  beaconGlass.position.y = 18.4;
  beaconTower.add(beaconGlass);
  const beaconRoof = new THREE.Mesh(new THREE.ConeGeometry(1.4, 0.9, 12), steelMat);
  beaconRoof.position.y = 19.8;
  beaconTower.add(beaconRoof);
  group.add(beaconTower);

  // 5. SOUTH LOCK CONTROL ROOM STAGE (Stage 1: Shift Register Crew Selector!)
  // Positioned at (-4, 3.0, 56) facing SOUTH (+Z) straight out over the harbor breakwater & lighthouse!
  const stageOrigin = new THREE.Vector3(-4, 3.0, 56);
  const controlRoomGroup = new THREE.Group();
  controlRoomGroup.position.copy(stageOrigin);
  group.add(controlRoomGroup);

  const crFloorMat = new THREE.MeshStandardMaterial({
    map: textures.gratingMap,
    roughness: 0.36,
    metalness: 0.52,
    envMapIntensity: 1.3,
  });
  const crFloor = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.24, 7.2), crFloorMat);
  crFloor.position.set(0, -0.12, -0.6);
  crFloor.receiveShadow = true;
  controlRoomGroup.add(crFloor);

  // Recessed drainage grate strip along the window threshold (exact detail from gameplay.jpg!)
  const grateStrip = new THREE.Mesh(
    new THREE.BoxGeometry(10.2, 0.04, 0.34),
    new THREE.MeshStandardMaterial({ color: 0x1a1e22, metalness: 0.72, roughness: 0.38 }),
  );
  grateStrip.position.set(0, 0.01, 2.35);
  controlRoomGroup.add(grateStrip);

  // Circular Turntable Pedestal where the crew character stands (flush at y = 0.02!)
  const turntableBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.76, 0.82, 0.035, 36),
    new THREE.MeshStandardMaterial({ color: 0x262b2f, metalness: 0.55, roughness: 0.38 }),
  );
  turntableBase.position.set(0, 0.0175, 0);
  turntableBase.receiveShadow = true;
  controlRoomGroup.add(turntableBase);

  const turntableRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.77, 0.012, 8, 48),
    new THREE.MeshStandardMaterial({ color: 0x7e878e, metalness: 0.85, roughness: 0.25 }),
  );
  turntableRim.rotation.x = Math.PI / 2;
  turntableRim.position.set(0, 0.036, 0);
  controlRoomGroup.add(turntableRim);

  const turntablePivot = new THREE.Group();
  turntablePivot.position.set(0, 0.035, 0);
  controlRoomGroup.add(turntablePivot);

  // Control Room Ceiling & Dark Steel Window Mullions framing the real 3D harbor outside!
  const mullionMat = new THREE.MeshStandardMaterial({ color: 0x1c2024, metalness: 0.6, roughness: 0.45 });
  const crCeiling = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.25, 7.2), mullionMat);
  crCeiling.position.set(0, 3.65, -0.6);
  controlRoomGroup.add(crCeiling);

  // Floor-to-ceiling harbor window mullions at z = +2.65
  for (const mx of [-4.8, -1.65, 1.35, 4.8]) {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.11, 3.7, 0.16), mullionMat);
    col.position.set(mx, 1.85, 2.65);
    controlRoomGroup.add(col);
  }
  const transom = new THREE.Mesh(new THREE.BoxGeometry(10.4, 0.09, 0.14), mullionMat);
  transom.position.set(0, 3.45, 2.65);
  controlRoomGroup.add(transom);

  // Horizontal Venetian blinds hanging across the upper-RIGHT observation glass (camera looks +Z, so -X is right!)
  const blindMat = new THREE.MeshStandardMaterial({ color: 0x9aa2a8, metalness: 0.35, roughness: 0.55 });
  for (let b = 0; b < 13; b++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(3.35, 0.026, 0.055), blindMat);
    slat.position.set(-3.05, 3.32 - b * 0.105, 2.52);
    slat.rotation.x = 0.25;
    controlRoomGroup.add(slat);
  }

  // Exterior terrace steel balustrade visible outside the observation glass
  const railTop = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 12, 10), steelMat);
  railTop.rotation.z = Math.PI / 2;
  railTop.position.set(0, 1.08, 3.45);
  controlRoomGroup.add(railTop);
  for (let rx = -5; rx <= 5; rx += 1.25) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.15, 8), steelMat);
    post.position.set(rx, 0.55, 3.45);
    controlRoomGroup.add(post);
  }

  // Side dispatch desk consoles (sleek low side tables framing foreground corners!)
  const deskMat = new THREE.MeshStandardMaterial({ color: 0x22262a, roughness: 0.56, metalness: 0.3 });
  const leftDesk = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.72, 1.6), deskMat);
  leftDesk.position.set(2.9, 0.36, 0.4);
  controlRoomGroup.add(leftDesk);
  const rightDesk = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.78, 1.8), deskMat);
  rightDesk.position.set(-2.75, 0.39, 0.3);
  controlRoomGroup.add(rightDesk);
  // Subtle glowing amber telemetry pips on right console monitor
  const monGlow = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.38, 0.05),
    new THREE.MeshBasicMaterial({ color: 0x1a2228 }),
  );
  monGlow.position.set(-2.55, 1.04, 0.25);
  monGlow.rotation.y = 0.35;
  controlRoomGroup.add(monGlow);

  // Dedicated 3-point character selector lighting rig (illuminating front face -Z cleanly!)
  const crKey = new THREE.SpotLight(0xfff1dc, 22, 12, Math.PI * 0.38, 0.65, 1.3);
  crKey.position.set(1.6, 2.8, -2.6);
  crKey.target.position.set(0, 1.05, 0);
  crKey.castShadow = true;
  controlRoomGroup.add(crKey, crKey.target);

  const crFill = new THREE.PointLight(0x98bdd4, 5.5, 9, 1.5);
  crFill.position.set(-2.2, 1.85, -1.9);
  controlRoomGroup.add(crFill);

  const crRim = new THREE.PointLight(0xffd299, 6.0, 8, 1.5);
  crRim.position.set(-0.6, 2.35, 1.8);
  controlRoomGroup.add(crRim);

  const controlRoomLights: THREE.Light[] = [crKey, crFill, crRim];

  // 6. MODULAR WATERFRONT WAREHOUSES, PORT OFFICES & GLOWING BERTH BAYS
  const brickMat = new THREE.MeshStandardMaterial({
    map: textures.brickMap,
    normalMap: textures.brickNormal,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 0.76,
    metalness: 0.05,
  });
  textures.brickMap.repeat.set(3, 2);
  textures.brickNormal.repeat.set(3, 2);

  const slateConcreteMat = new THREE.MeshStandardMaterial({
    color: 0x5d6469,
    map: textures.concreteMap,
    roughness: 0.72,
    metalness: 0.08,
  });

  const oliveConcreteMat = new THREE.MeshStandardMaterial({
    color: 0x4f5a55,
    map: textures.concreteMap,
    roughness: 0.74,
    metalness: 0.08,
  });

  const buildingTrimMat = new THREE.MeshStandardMaterial({
    color: 0x262b2f,
    roughness: 0.64,
    metalness: 0.25,
  });

  const corrugatedMat = new THREE.MeshStandardMaterial({
    map: textures.corrugatedMap,
    normalMap: textures.corrugatedNormal,
    roughness: 0.52,
    metalness: 0.55,
  });

  const windowMat = new THREE.MeshStandardMaterial({
    map: textures.windowAtlas,
    emissiveMap: textures.windowEmissive,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.85,
    roughness: 0.18,
    metalness: 0.35,
  });

  const buildingSpecs: {
    x: number;
    z: number;
    rotY: number;
    w: number;
    d: number;
    floors: number;
    mat: THREE.Material;
    berth?: string;
  }[] = [
    // East Quayside & Berth 06 Port Complex (seen in Frames 7, 10, 11, 12, 16!)
    { x: 158, z: -72, rotY: -Math.PI / 2, w: 22, d: 15, floors: 4, mat: brickMat, berth: 'BERTH 06' },
    { x: 158, z: -100, rotY: -Math.PI / 2, w: 20, d: 14, floors: 3, mat: oliveConcreteMat },
    { x: 158, z: -132, rotY: -Math.PI / 2, w: 24, d: 16, floors: 4, mat: brickMat, berth: 'CABLE WINDING' },
    { x: 152, z: -168, rotY: -Math.PI * 0.65, w: 18, d: 14, floors: 3, mat: slateConcreteMat },

    // North Caisson Industrial Skyline
    { x: 64, z: -248, rotY: 0, w: 26, d: 16, floors: 4, mat: slateConcreteMat },
    { x: 24, z: -254, rotY: 0, w: 28, d: 16, floors: 5, mat: brickMat, berth: 'NORTH CAISSON' },
    { x: -24, z: -252, rotY: 0, w: 24, d: 15, floors: 4, mat: oliveConcreteMat },
    { x: -78, z: -238, rotY: 0.32, w: 22, d: 16, floors: 6, mat: slateConcreteMat },

    // West Freight Corridor Warehouses & Control Blocks
    { x: -152, z: -176, rotY: Math.PI / 2, w: 24, d: 16, floors: 5, mat: slateConcreteMat },
    { x: -154, z: -134, rotY: Math.PI / 2, w: 26, d: 16, floors: 4, mat: brickMat, berth: 'BAY 11' },
    { x: -154, z: -88, rotY: Math.PI / 2, w: 24, d: 15, floors: 3, mat: oliveConcreteMat },
    { x: -144, z: -36, rotY: Math.PI * 0.42, w: 22, d: 15, floors: 4, mat: brickMat },

    // South Lock Operations & Inner Pier Warehouses
    { x: -72, z: 32, rotY: Math.PI * 0.85, w: 22, d: 14, floors: 3, mat: slateConcreteMat, berth: 'SOUTH LOCK' },
    { x: -34, z: -76, rotY: Math.PI * 0.15, w: 22, d: 15, floors: 3, mat: brickMat },
    { x: -12, z: -116, rotY: -Math.PI * 0.1, w: 24, d: 16, floors: 4, mat: oliveConcreteMat },
    { x: -42, z: -122, rotY: Math.PI * 0.5, w: 18, d: 14, floors: 2, mat: slateConcreteMat },
  ];

  for (const b of buildingSpecs) {
    const mesh = buildModularPortBuilding({
      width: b.w,
      depth: b.d,
      floors: b.floors,
      wallMat: b.mat,
      trimMat: buildingTrimMat,
      windowMat,
      corrugatedMat,
      berthLabel: b.berth,
    });
    mesh.position.set(b.x, 0, b.z);
    mesh.rotation.y = b.rotY;
    group.add(mesh);
    buildingFootprints.push({ x: b.x, z: b.z, rx: b.w * 0.55, rz: b.d * 0.55 });
  }

  // 7. HARBOR JIB CRANES (Silhouetted against stormy sky across every shot!)
  const craneCabRed = new THREE.MeshStandardMaterial({ color: 0x7c342b, roughness: 0.55, metalness: 0.35 });
  const craneCabOchre = new THREE.MeshStandardMaterial({ color: 0x8e6b38, roughness: 0.55, metalness: 0.35 });
  const cranePlacements: [number, number, number, boolean][] = [
    [102, 26, -0.9, true],
    [164, -44, -1.8, false],
    [164, -184, -2.4, true],
    [72, -162, 2.2, false],
    [-148, -198, 0.7, true],
    [-112, 28, 1.3, false],
    [22, -142, 0.4, true],
  ];
  for (const [cx, cz, rot, useRed] of cranePlacements) {
    const crane = buildHarborCrane(steelMat, useRed ? craneCabRed : craneCabOchre);
    crane.position.set(cx, 0, cz);
    crane.rotation.y = rot;
    group.add(crane);
  }

  // 8. STACKED SHIPPING CONTAINERS (Instanced for crisp draw-call efficiency!)
  const containerColors = [0x823a31, 0x384e5e, 0x9b7239, 0x455649, 0x8f9496, 0x5c3e45];
  const containerGeo = new THREE.BoxGeometry(6.0, 2.55, 2.45);
  const containerMat = new THREE.MeshStandardMaterial({
    map: textures.corrugatedMap,
    normalMap: textures.corrugatedNormal,
    roughness: 0.58,
    metalness: 0.32,
  });
  const containerCoords: [number, number, number, number, number][] = [];
  // Container stacks in West Yard & Central Pier
  const stacks: [number, number, number, number][] = [
    [-152, -62, 0, 3],
    [-160, -62, 0, 2],
    [-152, -108, 0, 3],
    [-160, -108, 0, 2],
    [-150, -154, 0, 2],
    [-46, -98, Math.PI / 2, 2],
    [162, -150, 0, 2],
    [48, -242, Math.PI / 2, 2],
  ];
  let cSeed = 1;
  for (const [sx, sz, rot, tiers] of stacks) {
    for (let t = 0; t < tiers; t++) {
      for (let row = 0; row < 2; row++) {
        const dx = rot === 0 ? 0 : row * 2.8;
        const dz = rot === 0 ? row * 2.8 : 0;
        containerCoords.push([sx + dx, 1.28 + t * 2.56, sz + dz, rot, cSeed++]);
      }
    }
  }
  const containerInst = new THREE.InstancedMesh(containerGeo, containerMat, containerCoords.length);
  containerInst.castShadow = true;
  containerInst.receiveShadow = true;
  const tmpCol = new THREE.Color();
  containerCoords.forEach(([x, y, z, rot, s], idx) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    containerInst.setMatrixAt(idx, dummy.matrix);
    tmpCol.setHex(containerColors[s % containerColors.length]);
    containerInst.setColorAt(idx, tmpCol);
  });
  group.add(containerInst);

  // 9. NIGHT MARKET PIER AWNINGS (Warm lit stalls along east waterfront — Frame 7!)
  const awningCanvasMat = new THREE.MeshStandardMaterial({
    color: 0xc8c2b4,
    roughness: 0.82,
    side: THREE.DoubleSide,
  });
  const festoonMat = new THREE.MeshBasicMaterial({ color: 0xffd185 });
  for (let i = 0; i < 4; i++) {
    const s = road.sampleAtT(0.36 + i * 0.022);
    const stallPos = s.point.clone().addScaledVector(s.right, -10.8);
    const stall = new THREE.Group();
    stall.position.set(stallPos.x, 0, stallPos.z);
    stall.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);

    // 4 steel canopy legs
    for (const px of [-2.4, 2.4]) {
      for (const pz of [-2.2, 2.2]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.2, 6), steelMat);
        leg.position.set(px, 1.6, pz);
        stall.add(leg);
      }
    }
    // Peaked canvas canopy
    const roof = new THREE.Mesh(new THREE.ConeGeometry(3.8, 1.2, 4), awningCanvasMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 3.5;
    stall.add(roof);
    // Warm string light bulbs + counter table
    const counter = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.95, 1.2), buildingTrimMat);
    counter.position.set(0, 0.48, 0);
    stall.add(counter);
    for (let l = -2; l <= 2; l++) {
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 6, 6), festoonMat);
      bulb.position.set(l * 0.95, 2.85, 1.9);
      stall.add(bulb);
    }
    group.add(stall);
  }

  // 10. SODIUM-VAPOR STREETLAMPS, QUAY GUARDRAILS, & TRAFFIC SIGNALS ALONG ENTIRE LOOP
  const streetLamps: StreetLamp[] = [];
  const poolTex = makePoolGlowTexture();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x353c42, metalness: 0.6, roughness: 0.45 });
  const lampCount = 34;

  for (let i = 0; i < lampCount; i++) {
    const s = road.sampleAtT(i / lampCount);
    const side = i % 2 === 0 ? 1 : -1;
    const basePos = s.point.clone().addScaledVector(s.right, side * (road.roadWidth * 0.5 + 1.05));

    const lampGroup = new THREE.Group();
    lampGroup.position.set(basePos.x, 0.2, basePos.z);
    const inwardYaw = Math.atan2(-s.right.x * side, -s.right.z * side);
    lampGroup.rotation.y = inwardYaw;

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.13, 7.2, 8), poleMat);
    pole.position.y = 3.6;
    lampGroup.add(pole);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 2.4), poleMat);
    arm.position.set(0, 7.1, 1.1);
    lampGroup.add(arm);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.65), poleMat);
    head.position.set(0, 7.08, 2.25);
    lampGroup.add(head);

    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xffe4ad,
      emissive: new THREE.Color(0xffb454),
      emissiveIntensity: 2.8,
      roughness: 0.2,
    });
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.48), bulbMat);
    bulb.position.set(0, 6.99, 2.25);
    lampGroup.add(bulb);
    group.add(lampGroup);

    const lightWorldPos = basePos.clone().addScaledVector(s.right, -side * 2.25);
    lightWorldPos.y = 6.9;

    // Wet asphalt golden reflection streak right beneath each streetlamp!
    const poolMat = new THREE.MeshBasicMaterial({
      map: poolTex,
      color: 0xffb35c,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(7.8, 12.5), poolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.rotation.z = Math.atan2(s.tangent.x, s.tangent.z);
    pool.position.set(lightWorldPos.x, 0.04, lightWorldPos.z);
    group.add(pool);

    streetLamps.push({ position: lightWorldPos, bulbMat, poolMat });
  }

  // Dynamic pool of 4 real PointLights that leapfrog onto the 4 nearest streetlamps to the player!
  const dynamicLampLights: THREE.PointLight[] = [];
  for (let i = 0; i < 4; i++) {
    const pl = new THREE.PointLight(0xffb054, 18, 34, 1.65);
    scene.add(pl);
    dynamicLampLights.push(pl);
  }

  // Harbor Signal Gantries & Working Traffic Lights at South Lock & North Caisson (Frame 3!)
  const signalBulbs: { red: THREE.MeshBasicMaterial; green: THREE.MeshBasicMaterial; phase: number }[] = [];
  for (const [st, phase] of [
    [0.05, 0],
    [0.29, 2.5],
    [0.54, 5.0],
    [0.82, 1.5],
  ]) {
    const s = road.sampleAtT(st);
    const gantry = new THREE.Group();
    gantry.position.set(s.point.x, 0, s.point.z);
    gantry.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);

    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.45, 7.6, 0.45), steelMat);
      col.position.set(side * (road.roadWidth * 0.5 + 1.1), 3.8, 0);
      gantry.add(col);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(road.roadWidth + 2.8, 0.55, 0.48), steelMat);
    beam.position.set(0, 7.4, 0);
    gantry.add(beam);

    const redMat = new THREE.MeshBasicMaterial({ color: 0xff3b22 });
    const greenMat = new THREE.MeshBasicMaterial({ color: 0x3ef09a });
    for (const sx of [-3.6, 3.6]) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.3, 0.42), buildingTrimMat);
      box.position.set(sx, 6.7, 0.15);
      gantry.add(box);
      const rLight = new THREE.Mesh(new THREE.CircleGeometry(0.16, 12), redMat);
      rLight.position.set(sx, 7.02, -0.08);
      rLight.rotation.y = Math.PI;
      gantry.add(rLight);
      const gLight = new THREE.Mesh(new THREE.CircleGeometry(0.16, 12), greenMat);
      gLight.position.set(sx, 6.42, -0.08);
      gLight.rotation.y = Math.PI;
      gantry.add(gLight);
    }
    signalBulbs.push({ red: redMat, green: greenMat, phase });
    group.add(gantry);
  }

  // Quay Edge Safety Rail Posts along waterfront edge (Instanced)
  const railPostCount = 90;
  const railPostInst = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.045, 0.05, 1.05, 6),
    steelMat,
    railPostCount,
  );
  for (let i = 0; i < railPostCount; i++) {
    const s = road.sampleAtT(i / railPostCount);
    const p = s.point.clone().addScaledVector(s.right, -(road.roadWidth * 0.5 + 0.55));
    dummy.position.set(p.x, 0.68, p.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    railPostInst.setMatrixAt(i, dummy.matrix);
  }
  group.add(railPostInst);

  // 11. BOBBING MOORED HARBOR WORKBOATS riding `water.heightAt(x, z)`!
  const boats: { group: THREE.Group; basePos: THREE.Vector3; yaw: number }[] = [];
  const boatHullMat = new THREE.MeshStandardMaterial({ color: 0x333c42, roughness: 0.52, metalness: 0.3 });
  const boatCabMat = new THREE.MeshStandardMaterial({ color: 0xc2bcb0, roughness: 0.62 });
  const boatCoords: [number, number, number][] = [
    [48, -96, 0.4],
    [66, -138, 1.2],
    [-68, -148, -0.8],
    [64, 86, -0.3],
    [-58, 84, 0.6],
  ];
  for (const [bx, bz, yaw] of boatCoords) {
    const bg = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.25, 9.6), boatHullMat);
    hull.position.y = 0.2;
    bg.add(hull);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.65, 3.4), boatCabMat);
    cabin.position.set(0, 1.45, -0.6);
    bg.add(cabin);
    const navLight = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xffb85c }),
    );
    navLight.position.set(0, 2.5, -0.6);
    bg.add(navLight);
    bg.position.set(bx, -2.1, bz);
    bg.rotation.y = yaw;
    group.add(bg);
    boats.push({ group: bg, basePos: new THREE.Vector3(bx, -2.1, bz), yaw });
  }

  // 12. SILHOUETTED DOCK WORKERS PATROLLING THE QUAY SIDEWALK
  const walkerMat = new THREE.MeshStandardMaterial({ color: 0x20252a, roughness: 0.72 });
  const vestMat = new THREE.MeshBasicMaterial({ color: 0xe69838 });
  const walkers: { group: THREE.Group; t: number; speed: number; side: number }[] = [];
  for (let i = 0; i < 10; i++) {
    const wg = new THREE.Group();
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.75, 4, 8), walkerMat);
    torso.position.y = 1.0;
    wg.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 8), walkerMat);
    head.position.y = 1.62;
    wg.add(head);
    const vest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.36), vestMat);
    vest.position.y = 1.18;
    wg.add(vest);
    group.add(wg);
    walkers.push({
      group: wg,
      t: i / 10,
      speed: (i % 2 === 0 ? 1 : -1) * (0.0014 + seeded(i) * 0.0008),
      side: i % 2 === 0 ? -1 : 1,
    });
  }

  // 13. DIEGETIC MISSION WAYPOINT BEACON (Refined amber maritime ring + subtle translucent marker!)
  const waypointMarker = new THREE.Group();
  const wpRingMat = new THREE.MeshBasicMaterial({
    color: 0xffb84d,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
  });
  const wpRing = new THREE.Mesh(new THREE.RingGeometry(2.5, 2.95, 44), wpRingMat);
  wpRing.rotation.x = -Math.PI / 2;
  wpRing.position.y = 0.09;
  waypointMarker.add(wpRing);

  const wpInnerMat = new THREE.MeshBasicMaterial({
    color: 0xffb84d,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const wpBeam = new THREE.Mesh(new THREE.RingGeometry(1.4, 1.65, 36), wpInnerMat);
  wpBeam.rotation.x = -Math.PI / 2;
  wpBeam.position.y = 0.085;
  waypointMarker.add(wpBeam);
  group.add(waypointMarker);

  // 14. 3D FALLING RAIN STREAK VOLUME (1,200 crisp wind-slanted rain lines following camera!)
  const rainCount = 1200;
  const rainSpan = 56;
  const rainHeight = 28;
  const rainPositions = new Float32Array(rainCount * 6);
  const rainOffsets = new Float32Array(rainCount * 3);
  for (let i = 0; i < rainCount; i++) {
    rainOffsets[i * 3 + 0] = (Math.random() - 0.5) * rainSpan;
    rainOffsets[i * 3 + 1] = Math.random() * rainHeight;
    rainOffsets[i * 3 + 2] = (Math.random() - 0.5) * rainSpan;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xc2d4df,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  scene.add(rainLines);

  // Lamp brightness & weather sync
  let currentLampStrength = 0.8;
  function setWeatherVisuals(preset: WeatherPreset): void {
    currentLampStrength = preset.lampStrength;
    water.setWeather(preset.wind, preset.rain);
    const wu = (water.mesh.material as THREE.ShaderMaterial).uniforms;
    wu.body.value.setHex(preset.waterBody);
    wu.sky.value.setHex(preset.waterSky);

    windowMat.emissiveIntensity = preset.windowGlow;
    rainMat.opacity = Math.min(0.55, preset.rain * 0.38);

    for (const lamp of streetLamps) {
      lamp.bulbMat.emissiveIntensity = 1.6 + preset.lampStrength * 2.2;
      lamp.poolMat.opacity = THREE.MathUtils.clamp(0.18 + preset.lampStrength * 0.28, 0.18, 0.65);
    }
  }

  function setWaypointPosition(pos: THREE.Vector3): void {
    waypointMarker.position.set(pos.x, 0, pos.z);
  }

  function setStageMode(mode: 'crew' | 'garage' | 'drive'): void {
    const isCrew = mode === 'crew';
    for (const l of controlRoomLights) l.visible = isCrew;
    waypointMarker.visible = mode === 'drive';
    rainLines.visible = mode !== 'crew';
  }

  function update(time: number, dt: number, focusPos: THREE.Vector3, rainAmount: number): void {
    water.setTime(time);

    // Update 4 nearest dynamic streetlamp PointLights + 8 nearest HarbourWater specular glints
    const sorted = streetLamps
      .map((l) => ({
        lamp: l,
        d2: (l.position.x - focusPos.x) ** 2 + (l.position.z - focusPos.z) ** 2,
      }))
      .sort((a, b) => a.d2 - b.d2);

    for (let i = 0; i < dynamicLampLights.length; i++) {
      const target = sorted[i]?.lamp;
      if (target) {
        dynamicLampLights[i].position.copy(target.position);
        dynamicLampLights[i].intensity = 10 + currentLampStrength * 22;
      }
    }

    const waterLights = sorted.slice(0, 8).map((s) => ({
      position: s.lamp.position,
      color: 0xffb35c,
      power: 16 + currentLampStrength * 20,
      radius: 0.22,
    }));
    water.setLights(waterLights);

    // Animate harbor signal lights
    for (const sig of signalBulbs) {
      const cycle = (time * 0.25 + sig.phase) % 6;
      const isGreen = cycle < 4.0;
      sig.green.color.setHex(isGreen ? 0x4df5a4 : 0x10281d);
      sig.red.color.setHex(isGreen ? 0x2c110d : 0xff3b22);
    }

    // Bobbing harbor workboats using `water.heightAt()`
    for (const boat of boats) {
      const h = water.heightAt(boat.basePos.x, boat.basePos.z);
      const hFront = water.heightAt(
        boat.basePos.x + Math.sin(boat.yaw) * 3.8,
        boat.basePos.z + Math.cos(boat.yaw) * 3.8,
      );
      const hSide = water.heightAt(
        boat.basePos.x + Math.cos(boat.yaw) * 1.5,
        boat.basePos.z - Math.sin(boat.yaw) * 1.5,
      );
      boat.group.position.y = h + 0.1;
      boat.group.rotation.x = Math.atan2(h - hFront, 3.8) * 0.7;
      boat.group.rotation.z = Math.atan2(hSide - h, 1.5) * 0.7;
    }

    // Animate dock walkers
    for (const w of walkers) {
      w.t = (w.t + w.speed * dt + 1) % 1;
      const s = road.sampleAtT(w.t);
      const p = s.point.clone().addScaledVector(s.right, w.side * (road.roadWidth * 0.5 + 1.85));
      w.group.position.set(p.x, 0.22 + Math.abs(Math.sin(time * 6.5 + w.t * 30)) * 0.05, p.z);
      w.group.rotation.y = Math.atan2(s.tangent.x * Math.sign(w.speed), s.tangent.z * Math.sign(w.speed));
    }

    // Pulse waypoint concentric ground rings
    if (waypointMarker.visible) {
      const pulse = 1 + Math.sin(time * 3.4) * 0.07;
      wpRing.scale.set(pulse, pulse, 1);
      const innerPulse = 1 + Math.cos(time * 3.4) * 0.1;
      wpBeam.scale.set(innerPulse, innerPulse, 1);
      wpInnerMat.opacity = 0.28 + (Math.sin(time * 2.8) * 0.5 + 0.5) * 0.25;
    }

    // Update falling rain streaks wrapped tightly around camera/focus
    if (rainLines.visible && rainAmount > 0.05) {
      const posAttr = rainGeo.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const fallSpeed = 24 + rainAmount * 14;
      const windX = 1.6 + rainAmount * 2.2;
      const streakLen = 0.65 + rainAmount * 0.45;

      for (let i = 0; i < rainCount; i++) {
        let rx = rainOffsets[i * 3 + 0];
        let ry = rainOffsets[i * 3 + 1] - fallSpeed * dt;
        let rz = rainOffsets[i * 3 + 2];

        if (ry < 0) ry += rainHeight;
        rx = ((rx + windX * dt + rainSpan * 0.5) % rainSpan + rainSpan) % rainSpan - rainSpan * 0.5;
        rainOffsets[i * 3 + 0] = rx;
        rainOffsets[i * 3 + 1] = ry;

        const wx = focusPos.x + rx;
        const wy = ry;
        const wz = focusPos.z + rz;

        const base = i * 6;
        arr[base + 0] = wx;
        arr[base + 1] = wy;
        arr[base + 2] = wz;
        arr[base + 3] = wx - windX * 0.05;
        arr[base + 4] = wy + streakLen;
        arr[base + 5] = wz - 0.08;
      }
      posAttr.needsUpdate = true;
    }
  }

  return {
    group,
    water,
    rainLines,
    controlRoom: {
      group: controlRoomGroup,
      turntablePivot,
      stageOrigin,
      lights: controlRoomLights,
    },
    motorPoolOrigin,
    motorPoolHeading,
    waypointMarker,
    buildingFootprints,
    setWeatherVisuals,
    setWaypointPosition,
    setStageMode,
    update,
    dispose: () => {
      water.dispose();
      curbStripeTex.dispose();
      poolTex.dispose();
      rainGeo.dispose();
      rainMat.dispose();
      dynamicLampLights.forEach((l) => scene.remove(l));
      scene.remove(rainLines);
      scene.remove(group);
    },
  };
}
