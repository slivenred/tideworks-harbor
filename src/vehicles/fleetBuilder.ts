import * as THREE from 'three';
import { designs, soundingCourier, wheelMounts, type VehicleDesign } from '../third_party/fleet-dimensions.js';
import { bodySections } from '../third_party/body-sections.js';
import type { TextureBank } from '../engine/textures';

export interface VehicleOutfit {
  id: string;
  label: string;
  paint: string;
  trim: string;
  metalness: number;
  roughness: number;
  clearcoat: number;
}

export interface FleetCatalogEntry {
  id: 'kite' | 'latch' | 'mica' | 'parcel';
  name: string;
  role: string;
  drivetrain: string;
  description: string;
  design: VehicleDesign;
  archClearance: number;
  outfits: VehicleOutfit[];
  maxSpeedKmh: number;
  accel: number;
  grip: number;
}

export const FLEET_CATALOG: FleetCatalogEntry[] = [
  {
    id: 'kite',
    name: 'Kite 04',
    role: 'Sounding courier',
    drivetrain: 'Rear drive',
    description:
      'Sounding instruments ride above the hatch. A continuous light guide marks the tail in sea fog.',
    design: soundingCourier,
    archClearance: 0.047,
    outfits: [
      { id: 'graphite', label: 'Graphite · Sounding', paint: '#565d62', trim: '#282d30', metalness: 0.58, roughness: 0.24, clearcoat: 0.9 },
      { id: 'sandstone', label: 'Sandstone · Survey', paint: '#c4b89f', trim: '#2e3534', metalness: 0.38, roughness: 0.28, clearcoat: 0.85 },
      { id: 'oxide', label: 'Oxide · Night Run', paint: '#7c3930', trim: '#222628', metalness: 0.5, roughness: 0.26, clearcoat: 0.9 },
      { id: 'slate', label: 'Harbor Slate · Stealth', paint: '#354049', trim: '#1d2226', metalness: 0.65, roughness: 0.22, clearcoat: 0.92 },
    ],
    maxSpeedKmh: 162,
    accel: 14.8,
    grip: 1.0,
  },
  {
    id: 'latch',
    name: 'Latch 12',
    role: 'Reef patrol',
    drivetrain: 'All-wheel drive',
    description:
      'High-clearance lock utility pickup with reinforced sills, flooded-apron tires and roof flood rack.',
    design: designs[1],
    archClearance: 0.069,
    outfits: [
      { id: 'oxide', label: 'Oxide · Patrol', paint: '#944b3e', trim: '#2f3532', metalness: 0.35, roughness: 0.34, clearcoat: 0.72 },
      { id: 'basalt', label: 'Basalt · Salvage', paint: '#474f54', trim: '#23282a', metalness: 0.45, roughness: 0.32, clearcoat: 0.75 },
      { id: 'ochre', label: 'Signal Ochre · Lock', paint: '#b88342', trim: '#2c302e', metalness: 0.32, roughness: 0.36, clearcoat: 0.7 },
    ],
    maxSpeedKmh: 144,
    accel: 13.0,
    grip: 1.12,
  },
  {
    id: 'mica',
    name: 'Mica 02',
    role: 'Harbor commuter',
    drivetrain: 'Front drive',
    description:
      'Short wheelbase quay hatch built for tight berth ramps, narrow stone piers and wet cornering.',
    design: designs[2],
    archClearance: 0.039,
    outfits: [
      { id: 'seafoam', label: 'Seafoam · Harbor', paint: '#6a9690', trim: '#2b3a37', metalness: 0.42, roughness: 0.26, clearcoat: 0.86 },
      { id: 'silver', label: 'Fog Silver · Dock', paint: '#9ea6ab', trim: '#2c3236', metalness: 0.56, roughness: 0.24, clearcoat: 0.88 },
      { id: 'navy', label: 'Channel Navy · Shift', paint: '#364d61', trim: '#20282f', metalness: 0.52, roughness: 0.26, clearcoat: 0.88 },
    ],
    maxSpeedKmh: 148,
    accel: 13.8,
    grip: 1.08,
  },
  {
    id: 'parcel',
    name: 'Parcel 09',
    role: 'Tool van',
    drivetrain: 'Rear drive',
    description:
      'Upright ballast workshop van carrying hydraulic gauges, cable drums and a full roof service rack.',
    design: designs[3],
    archClearance: 0.046,
    outfits: [
      { id: 'amber', label: 'Ochre · Service', paint: '#b98c50', trim: '#313630', metalness: 0.28, roughness: 0.34, clearcoat: 0.72 },
      { id: 'chalk', label: 'Salt Chalk · Fleet', paint: '#b8b9b2', trim: '#323739', metalness: 0.24, roughness: 0.38, clearcoat: 0.65 },
      { id: 'olive', label: 'Caisson Olive · Ops', paint: '#596352', trim: '#282d27', metalness: 0.32, roughness: 0.36, clearcoat: 0.68 },
    ],
    maxSpeedKmh: 132,
    accel: 11.4,
    grip: 0.96,
  },
];

export interface BuiltVehicle {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  exteriorCabinGroup: THREE.Group;
  frontWheelSteer: THREE.Object3D[];
  wheelSpins: THREE.Object3D[];
  wheelRadii: number[];
  paintMaterial: THREE.MeshPhysicalMaterial;
  trimMaterial: THREE.MeshStandardMaterial;
  tailBarMat: THREE.MeshStandardMaterial;
  brakeLensMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  headlightSpots: THREE.SpotLight[];
  brakePointLight: THREE.PointLight | null;
  roadGlowMesh: THREE.Mesh | null;
  roadGlowMat: THREE.MeshBasicMaterial | null;
  nitroFlames: THREE.Mesh[];
  design: VehicleDesign;
  entry: FleetCatalogEntry;
  setOutfit: (outfit: VehicleOutfit) => void;
  setLightsState: (opts: {
    braking: boolean;
    headlights: number;
    nightFactor: number;
    nitro: number;
  }) => void;
  dispose: () => void;
}

/**
 * Generates an accurate continuous cubic-Hermite lofted body shell using MengTo's
 * `bodySections(design, archClearance)` with smooth normals computed before arch cuts.
 */
function buildLoftedBodyGeometry(
  design: VehicleDesign,
  archClearance: number,
  longitudinalSteps: number,
): THREE.BufferGeometry {
  const sampler = bodySections(design, archClearance);
  const halfLen = design.length / 2;

  // Non-uniform stations packed tightly near nose, tail, and wheel arches for crisp silhouette
  const zSet = new Set<number>();
  for (let i = 0; i <= longitudinalSteps; i++) {
    const u = i / longitudinalSteps;
    // Slight cosine clustering at ends
    const s = -1 + 2 * (0.5 - 0.5 * Math.cos(u * Math.PI) * 0.35 + (u - 0.5) * 0.65);
    zSet.add(Number((s * halfLen).toFixed(4)));
  }
  // Ensure exact axle edges and wheel arch boundaries are sampled
  for (const [axleZ, radius] of design.axles) {
    const r = radius + archClearance;
    for (let k = -6; k <= 6; k++) {
      const z = axleZ + (k / 6) * (r + 0.04);
      if (Math.abs(z) <= halfLen) zSet.add(Number(z.toFixed(4)));
    }
  }
  zSet.add(-halfLen);
  zSet.add(halfLen);

  const zValues = Array.from(zSet).sort((a, b) => a - b);

  // Cross-section ring (13 points from left lower edge -> crown -> right lower edge)
  // Using smooth super-ellipse shoulder shaping and crisp rocker tumblehome
  const ringPts = 13;
  const positions: number[] = [];
  const uvs: number[] = [];
  const uncutPositions: number[] = [];
  const indices: number[] = [];

  for (let zi = 0; zi < zValues.length; zi++) {
    const z = zValues[zi];
    const sec = sampler(z);
    const hw = sec.halfWidth;
    const deck = sec.deck;
    const sh = sec.shoulder;
    const rock = sec.rocker;
    const cut = sec.wheelOpening;
    const vCoord = (z + halfLen) / design.length;

    // Slight sculpted fender swell over axles on Kite
    const isSurvey = !!design.survey;
    const frontFenderBulge = isSurvey ? Math.exp(-Math.pow((z - 1.32) / 0.52, 2)) * 0.055 : 0;
    const rearFenderBulge = isSurvey ? Math.exp(-Math.pow((z + 1.48) / 0.62, 2)) * 0.042 : 0;

    // Build half-profile (right side +X from bottom to top center), then mirror for full ring
    // 7 points on one half: 0=lower-edge, 1=lower-sill, 2=mid-flank, 3=upper-flank, 4=shoulder, 5=fender-crest, 6=center-deck
    const makeHalf = (lowerY: number): [number, number][] => {
      const span = Math.max(0.06, sh - lowerY);
      const y0 = lowerY;
      const y1 = lowerY + span * 0.24;
      const y2 = lowerY + span * 0.58;
      const y3 = lowerY + span * 0.86;
      const y4 = sh;
      const y5 = Math.max(sh + 0.03, deck - 0.018) + frontFenderBulge + rearFenderBulge;
      const y6 = deck;

      // Tumblehome and wheel flare width profile
      const x0 = hw * 0.87;
      const x1 = hw * 0.965;
      const x2 = hw * 1.005;
      const x3 = hw * 0.99;
      const x4 = hw * 0.935;
      const x5 = hw * 0.66;
      const x6 = 0;

      return [
        [x0, y0],
        [x1, y1],
        [x2, y2],
        [x3, y3],
        [x4, y4],
        [x5, y5],
        [x6, y6],
      ];
    };

    const cutHalf = makeHalf(cut);
    const uncutHalf = makeHalf(rock);

    // Recess the center crown inside the cabin greenhouse footprint so the cabin tub is hollow
    // (critical for interior cockpit view AND realistic depth through tinted exterior glass!)
    const inCabinInterior = z > design.cabin.back + 0.24 && z < design.cabin.front - 0.14;
    if (inCabinInterior) {
      cutHalf[5][1] = Math.min(cutHalf[5][1], design.cabin.belt - 0.04);
      cutHalf[6][1] = 0.34;
    }

    const buildRing = (half: [number, number][]): [number, number][] => {
      const out: [number, number][] = [];
      // Left side (-X) from bottom (0) up to fender crest (5)
      for (let k = 0; k < 6; k++) out.push([-half[k][0], half[k][1]]);
      // Center crown (6)
      out.push([0, half[6][1]]);
      // Right side (+X) from fender crest (5) down to bottom (0)
      for (let k = 5; k >= 0; k--) out.push([half[k][0], half[k][1]]);
      return out;
    };

    const ring = buildRing(cutHalf);
    const uncutRing = buildRing(uncutHalf);

    for (let r = 0; r < ringPts; r++) {
      positions.push(ring[r][0], ring[r][1], z);
      uncutPositions.push(uncutRing[r][0], uncutRing[r][1], z);
      uvs.push(r / (ringPts - 1), vCoord * 2.2);
    }
  }

  // Skin quads between consecutive Z stations
  for (let zi = 0; zi < zValues.length - 1; zi++) {
    const rowA = zi * ringPts;
    const rowB = (zi + 1) * ringPts;
    for (let r = 0; r < ringPts - 1; r++) {
      const a = rowA + r;
      const b = rowA + r + 1;
      const c = rowB + r + 1;
      const d = rowB + r;
      indices.push(a, d, b, b, d, c);
    }
  }

  // Compute smooth normals on the UNCUT side stamping first (MengTo skill rule!)
  const uncutGeo = new THREE.BufferGeometry();
  uncutGeo.setAttribute('position', new THREE.Float32BufferAttribute(uncutPositions, 3));
  uncutGeo.setIndex(indices);
  uncutGeo.computeVertexNormals();
  const smoothNormals = uncutGeo.getAttribute('normal').clone();
  uncutGeo.dispose();

  // Add front nose cap & rear tail cap + underbody belly pan
  const geo = new THREE.BufferGeometry();
  const finalPos = [...positions];
  const finalNorm = Array.from(smoothNormals.array);
  const finalUv = [...uvs];
  const finalIdx = [...indices];

  // Tail end-cap (-Z)
  const tailSec = sampler(-halfLen);
  const tailCenterIdx = finalPos.length / 3;
  finalPos.push(0, (tailSec.rocker + tailSec.deck) * 0.5, -halfLen);
  finalNorm.push(0, 0, -1);
  finalUv.push(0.5, 0.5);
  const tailRingStart = finalPos.length / 3;
  for (let r = 0; r < ringPts; r++) {
    finalPos.push(positions[r * 3], positions[r * 3 + 1], positions[r * 3 + 2]);
    finalNorm.push(0, 0, -1);
    finalUv.push(r / (ringPts - 1), 0.5);
  }
  for (let r = 0; r < ringPts - 1; r++) {
    finalIdx.push(tailCenterIdx, tailRingStart + r, tailRingStart + r + 1);
  }
  // Close bottom of tail cap
  finalIdx.push(tailCenterIdx, tailRingStart + ringPts - 1, tailRingStart);

  // Nose end-cap (+Z)
  const noseRow = (zValues.length - 1) * ringPts;
  const noseSec = sampler(halfLen);
  const noseCenterIdx = finalPos.length / 3;
  finalPos.push(0, (noseSec.rocker + noseSec.deck) * 0.5, halfLen);
  finalNorm.push(0, 0, 1);
  finalUv.push(0.5, 0.5);
  const noseRingStart = finalPos.length / 3;
  for (let r = 0; r < ringPts; r++) {
    const src = (noseRow + r) * 3;
    finalPos.push(positions[src], positions[src + 1], positions[src + 2]);
    finalNorm.push(0, 0, 1);
    finalUv.push(r / (ringPts - 1), 0.5);
  }
  for (let r = 0; r < ringPts - 1; r++) {
    finalIdx.push(noseCenterIdx, noseRingStart + r + 1, noseRingStart + r);
  }
  finalIdx.push(noseCenterIdx, noseRingStart, noseRingStart + ringPts - 1);

  geo.setAttribute('position', new THREE.Float32BufferAttribute(finalPos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(finalNorm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(finalUv, 2));
  geo.setIndex(finalIdx);
  return geo;
}

/**
 * Builds the cabin greenhouse (pillars, roof crown, windshield, side & rear windows)
 * cleanly seated on the body beltline using MengTo's exact `design.cabin` table.
 */
function buildCabinGreenhouse(
  design: VehicleDesign,
  paintMat: THREE.Material,
  trimMat: THREE.Material,
  glassMat: THREE.Material,
  interiorMat: THREE.Material,
  sampler: (z: number) => { halfWidth: number; deck: number; shoulder: number },
): THREE.Group {
  const g = new THREE.Group();
  const c = design.cabin;

  const frontBaseY = Math.max(sampler(c.front).deck - 0.03, c.belt - 0.04);
  const backBaseY = Math.max(sampler(c.back).deck - 0.03, c.belt - 0.03);
  const roofY = c.roof;
  const topW = c.width;
  const baseFrontW = Math.min(sampler(c.front).halfWidth * 0.85, topW + 0.17);
  const baseBackW = Math.min(sampler(c.back).halfWidth * 0.87, topW + 0.16);
  const topFrontW = topW * c.topFront;
  const topBackW = topW * c.topBack;

  // 1. Sculpted Roof Panel with crown
  const roofLen = c.frontTop - c.rearTop;
  const roofGeo = new THREE.BoxGeometry(1, 0.052, 1, 6, 1, 6);
  const rPos = roofGeo.attributes.position;
  for (let i = 0; i < rPos.count; i++) {
    const ux = rPos.getX(i); // -0.5..0.5
    const uy = rPos.getY(i);
    const uz = rPos.getZ(i); // -0.5..0.5
    const t = uz + 0.5; // 0=rearTop, 1=frontTop
    const z = THREE.MathUtils.lerp(c.rearTop, c.frontTop, t);
    const hw = THREE.MathUtils.lerp(topBackW, topFrontW, t);
    const crownDrop = (1 - (ux * 2) ** 2) * c.crown;
    const frontDrop = Math.pow(Math.max(0, t - 0.7) / 0.3, 2) * 0.018;
    rPos.setXYZ(i, ux * 2 * hw, roofY + uy + crownDrop - frontDrop, z);
  }
  roofGeo.computeVertexNormals();
  const roofMesh = new THREE.Mesh(roofGeo, paintMat);
  roofMesh.castShadow = true;
  roofMesh.receiveShadow = true;
  g.add(roofMesh);

  // Helper to build a quad panel from 4 corners
  const makeQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    mat: THREE.Material,
  ): THREE.Mesh => {
    const qGeo = new THREE.BufferGeometry();
    const verts = new Float32Array([...p0, ...p1, ...p2, ...p3]);
    qGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    qGeo.setIndex([0, 1, 2, 0, 2, 3]);
    qGeo.computeVertexNormals();
    const mesh = new THREE.Mesh(qGeo, mat);
    return mesh;
  };

  // 2. Windshield Glass (front -> frontTop) + Gasket Frame
  const wsInset = 0.04;
  g.add(
    makeQuad(
      [baseFrontW - wsInset, frontBaseY, c.front],
      [-baseFrontW + wsInset, frontBaseY, c.front],
      [-topFrontW + wsInset, roofY - 0.015, c.frontTop],
      [topFrontW - wsInset, roofY - 0.015, c.frontTop],
      glassMat,
    ),
  );

  // 3. Rear Glass (back -> rearTop)
  g.add(
    makeQuad(
      [-baseBackW + wsInset, backBaseY, c.back],
      [baseBackW - wsInset, backBaseY, c.back],
      [topBackW - wsInset, roofY - 0.015, c.rearTop],
      [-topBackW + wsInset, roofY - 0.015, c.rearTop],
      glassMat,
    ),
  );

  // 4. Side Windows (Left -X and Right +X)
  for (const side of [-1, 1]) {
    const p0: [number, number, number] = [side * (baseBackW - 0.015), backBaseY, c.back + 0.06];
    const p1: [number, number, number] = [side * (baseFrontW - 0.015), frontBaseY, c.front - 0.06];
    const p2: [number, number, number] = [side * (topFrontW - 0.015), roofY - 0.018, c.frontTop - 0.04];
    const p3: [number, number, number] = [side * (topBackW - 0.015), roofY - 0.018, c.rearTop + 0.04];
    if (side > 0) {
      g.add(makeQuad(p0, p1, p2, p3, glassMat));
    } else {
      g.add(makeQuad(p1, p0, p3, p2, glassMat));
    }

    // Structural A, B, and C Pillars
    const addPillar = (a: THREE.Vector3, b: THREE.Vector3, thickX: number, thickZ: number, mat: THREE.Material) => {
      const dir = new THREE.Vector3().subVectors(b, a);
      const len = dir.length();
      const pil = new THREE.Mesh(new THREE.BoxGeometry(thickX, len, thickZ), mat);
      pil.position.copy(a).add(b).multiplyScalar(0.5);
      pil.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      pil.castShadow = true;
      g.add(pil);
    };

    // A-pillar
    addPillar(
      new THREE.Vector3(side * (baseFrontW - 0.02), frontBaseY - 0.02, c.front),
      new THREE.Vector3(side * (topFrontW - 0.02), roofY - 0.01, c.frontTop),
      0.065,
      0.085,
      paintMat,
    );
    // B-pillar (dark matte glass divider)
    const bZBase = THREE.MathUtils.lerp(c.back, c.front, 0.44);
    const bZTop = THREE.MathUtils.lerp(c.rearTop, c.frontTop, 0.48);
    addPillar(
      new THREE.Vector3(side * (THREE.MathUtils.lerp(baseBackW, baseFrontW, 0.44) - 0.015), c.belt - 0.03, bZBase),
      new THREE.Vector3(side * (topW - 0.015), roofY - 0.01, bZTop),
      0.045,
      0.09,
      trimMat,
    );
    // C-pillar (thick sculpted sail panel)
    addPillar(
      new THREE.Vector3(side * (baseBackW - 0.02), backBaseY - 0.02, c.back),
      new THREE.Vector3(side * (topBackW - 0.02), roofY - 0.01, c.rearTop),
      0.075,
      Math.max(0.11, c.pillar * 0.42),
      paintMat,
    );

    // Side Wing Mirror
    const mirrorZ = c.front - 0.22;
    const mirrorY = frontBaseY + 0.06;
    const mirrorX = side * (baseFrontW + 0.065);
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.03, 0.045), trimMat);
    stalk.position.set(side * (baseFrontW + 0.025), mirrorY - 0.01, mirrorZ);
    g.add(stalk);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.08, 0.095), paintMat);
    cap.position.set(mirrorX + side * 0.03, mirrorY + 0.015, mirrorZ);
    cap.castShadow = true;
    g.add(cap);
  }

  // Dark Interior Tub + Dual Bucket Seat Silhouettes (visible through tinted glazing)
  const tubLen = Math.max(0.9, (c.front - c.back) * 0.68);
  const tubZ = (c.front + c.back) * 0.5;
  const tub = new THREE.Mesh(
    new THREE.BoxGeometry(topW * 1.72, (roofY - c.belt) * 0.55, tubLen),
    interiorMat,
  );
  tub.position.set(0, c.belt - 0.08, tubZ);
  g.add(tub);

  for (const sx of [-0.36, 0.36]) {
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.46, 0.12), interiorMat);
    seatBack.position.set(sx, c.belt + 0.12, tubZ - 0.14);
    seatBack.rotation.x = -0.18;
    g.add(seatBack);
    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.1), interiorMat);
    headrest.position.set(sx, c.belt + 0.37, tubZ - 0.18);
    g.add(headrest);
  }

  // Windshield wiper blades on exterior cowl
  for (const wx of [-0.34, 0.18]) {
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.018, 0.022), trimMat);
    wiper.position.set(wx + 0.14, frontBaseY + 0.04, c.front - 0.03);
    wiper.rotation.y = 0.08;
    wiper.rotation.z = 0.12;
    g.add(wiper);
  }

  // Silence unused roofLen lint
  void roofLen;
  return g;
}

/**
 * Builds one rounded-shoulder tire, multi-spoke rim, brake rotor, and upright caliper.
 */
function buildWheelAssembly(
  radius: number,
  width: number,
  rimRatio: number,
  side: number,
  textures: TextureBank,
  isTraffic: boolean,
): { steerPivot: THREE.Group; spinPivot: THREE.Group } {
  const steerPivot = new THREE.Group();
  const spinPivot = new THREE.Group();
  steerPivot.add(spinPivot);

  const rimR = radius * rimRatio;
  const halfW = width * 0.5;

  // Rounded-shoulder tire via LatheGeometry (axis Y -> rotated to X)
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(rimR * 0.96, -halfW * 0.86),
    new THREE.Vector2(rimR + (radius - rimR) * 0.45, -halfW * 1.02),
    new THREE.Vector2(radius * 0.97, -halfW * 0.92),
    new THREE.Vector2(radius, -halfW * 0.68),
    new THREE.Vector2(radius, halfW * 0.68),
    new THREE.Vector2(radius * 0.97, halfW * 0.92),
    new THREE.Vector2(rimR + (radius - rimR) * 0.45, halfW * 1.02),
    new THREE.Vector2(rimR * 0.96, halfW * 0.86),
  ];
  const tireGeo = new THREE.LatheGeometry(profile, isTraffic ? 18 : 30);
  tireGeo.rotateZ(Math.PI / 2);

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x1a1d20,
    roughness: 0.72,
    metalness: 0.05,
    normalMap: textures.tireNormal,
    normalScale: new THREE.Vector2(0.7, 0.7),
  });
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = !isTraffic;
  tireMesh.receiveShadow = true;
  spinPivot.add(tireMesh);

  // Outer alloy barrel & rim dish
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x9aa2a8,
    metalness: 0.84,
    roughness: 0.24,
  });
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(rimR * 0.99, rimR * 0.99, width * 0.82, isTraffic ? 16 : 24, 1, true),
    rimMat,
  );
  barrel.rotation.z = Math.PI / 2;
  spinPivot.add(barrel);

  // Outer lip ring
  const lip = new THREE.Mesh(new THREE.TorusGeometry(rimR * 0.96, 0.016, 8, isTraffic ? 16 : 24), rimMat);
  lip.rotation.y = Math.PI / 2;
  lip.position.x = side * (halfW * 0.72);
  spinPivot.add(lip);

  // Dark inner drum
  const drum = new THREE.Mesh(
    new THREE.CylinderGeometry(rimR * 0.86, rimR * 0.86, width * 0.42, 16),
    new THREE.MeshStandardMaterial({ color: 0x171a1d, metalness: 0.4, roughness: 0.6 }),
  );
  drum.rotation.z = Math.PI / 2;
  spinPivot.add(drum);

  // Spokes & center lug hub
  const spokeCount = isTraffic ? 5 : 6;
  const spokeMat = new THREE.MeshStandardMaterial({
    color: 0x7a8288,
    metalness: 0.82,
    roughness: 0.28,
  });
  for (let s = 0; s < spokeCount; s++) {
    const a = (s / spokeCount) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.026, rimR * 0.86, 0.048), spokeMat);
    spoke.position.set(side * (halfW * 0.62), Math.cos(a) * rimR * 0.46, Math.sin(a) * rimR * 0.46);
    spoke.rotation.x = -a;
    spinPivot.add(spoke);
  }

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.24, rimR * 0.26, 0.07, 14), spokeMat);
  hub.rotation.z = Math.PI / 2;
  hub.position.x = side * (halfW * 0.66);
  spinPivot.add(hub);

  if (!isTraffic) {
    // Machined brake rotor spinning with wheel
    const rotor = new THREE.Mesh(
      new THREE.CylinderGeometry(rimR * 0.74, rimR * 0.74, 0.024, 20),
      new THREE.MeshStandardMaterial({ color: 0xb7bfc4, metalness: 0.9, roughness: 0.22 }),
    );
    rotor.rotation.z = Math.PI / 2;
    rotor.position.x = side * (halfW * 0.34);
    spinPivot.add(rotor);

    // Static brake caliper attached to steering upright (does NOT spin)
    const caliper = new THREE.Mesh(
      new THREE.BoxGeometry(0.065, rimR * 0.42, rimR * 0.26),
      new THREE.MeshStandardMaterial({ color: 0x9c3d2e, metalness: 0.45, roughness: 0.35 }),
    );
    caliper.position.set(side * (halfW * 0.36), rimR * 0.16, -rimR * 0.56);
    steerPivot.add(caliper);
  }

  return { steerPivot, spinPivot };
}

function makeRoadGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 72, 10, 128, 128, 124);
  grad.addColorStop(0, 'rgba(255, 115, 42, 0.95)');
  grad.addColorStop(0.35, 'rgba(225, 58, 22, 0.55)');
  grad.addColorStop(0.7, 'rgba(160, 28, 12, 0.18)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildProceduralVehicle(
  entry: FleetCatalogEntry,
  textures: TextureBank,
  options: { isTraffic?: boolean; outfitIndex?: number } = {},
): BuiltVehicle {
  const isTraffic = !!options.isTraffic;
  const design = entry.design;
  const outfit = entry.outfits[options.outfitIndex ?? 0] ?? entry.outfits[0];
  const sampler = bodySections(design, entry.archClearance);
  const halfLen = design.length / 2;

  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  const paintMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(outfit.paint),
    metalness: outfit.metalness,
    roughness: outfit.roughness,
    clearcoat: outfit.clearcoat,
    clearcoatRoughness: 0.1,
    normalMap: isTraffic ? null : textures.rainBeadNormal,
    normalScale: new THREE.Vector2(0.14, 0.14),
    envMapIntensity: 1.35,
  });

  const trimMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color(outfit.trim),
    metalness: 0.32,
    roughness: 0.56,
  });

  const darkHousingMat = new THREE.MeshStandardMaterial({
    color: 0x101316,
    metalness: 0.25,
    roughness: 0.65,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xc2cbd1,
    metalness: 0.92,
    roughness: 0.16,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x121b22,
    metalness: 0.15,
    roughness: 0.08,
    transmission: 0.22,
    transparent: true,
    opacity: 0.86,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.7,
    side: THREE.DoubleSide,
  });

  const interiorMat = new THREE.MeshStandardMaterial({
    color: 0x171a1e,
    roughness: 0.88,
    metalness: 0.05,
  });

  // 1. Main Lofted Sculpted Body Shell
  const bodyGeo = buildLoftedBodyGeometry(design, entry.archClearance, isTraffic ? 22 : 44);
  const bodyMesh = new THREE.Mesh(bodyGeo, paintMaterial);
  bodyMesh.castShadow = !isTraffic;
  bodyMesh.receiveShadow = true;
  chassisGroup.add(bodyMesh);

  // Underbody belly plate (prevents looking under fenders into empty sky)
  const belly = new THREE.Mesh(
    new THREE.BoxGeometry(design.beam * 0.72, 0.14, design.length * 0.84),
    darkHousingMat,
  );
  belly.position.set(0, design.body[4][4] + 0.04, 0);
  chassisGroup.add(belly);

  // Inner wheelhouse dark cylinder liners recessed neatly INSIDE each arch (never protrudes outside fenders!)
  for (const [axleZ, radius, width, track] of design.axles) {
    for (const side of [-1, 1]) {
      const linerR = radius + Math.max(0.015, entry.archClearance - 0.015);
      const liner = new THREE.Mesh(
        new THREE.CylinderGeometry(linerR, linerR, width + 0.06, 16, 1, true, 0, Math.PI),
        darkHousingMat,
      );
      liner.rotation.z = Math.PI / 2;
      liner.rotation.x = Math.PI / 2;
      liner.position.set(side * (track - 0.14), radius * 0.979, axleZ);
      chassisGroup.add(liner);
    }
  }

  // 2. Cabin Greenhouse (kept in a separate group so cockpit mode can hide roof/pillars cleanly)
  const exteriorCabinGroup = buildCabinGreenhouse(
    design,
    paintMaterial,
    trimMaterial,
    glassMat,
    interiorMat,
    sampler,
  );
  chassisGroup.add(exteriorCabinGroup);

  // 3. Front Bumpers, Recessed Headlamps, Grille & Vehicle-Specific Hardware
  const noseSec = sampler(halfLen);
  const tailSec = sampler(-halfLen);

  // Front Bumper Bar + Lower Splitter
  const frontBumper = new THREE.Mesh(
    new THREE.BoxGeometry(noseSec.halfWidth * 1.98, 0.13, 0.18),
    trimMaterial,
  );
  frontBumper.position.set(0, noseSec.rocker + 0.08, halfLen - 0.02);
  frontBumper.castShadow = !isTraffic;
  chassisGroup.add(frontBumper);

  // Front Lower Intake Grille
  const frontGrille = new THREE.Mesh(
    new THREE.BoxGeometry(noseSec.halfWidth * 1.48, 0.11, 0.08),
    darkHousingMat,
  );
  frontGrille.position.set(0, noseSec.rocker + 0.14, halfLen + 0.02);
  chassisGroup.add(frontGrille);

  // Headlight emissive material (brightens at night)
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf4f7fa,
    emissive: new THREE.Color(0xfff1d8),
    emissiveIntensity: 2.2,
    roughness: 0.15,
    metalness: 0.1,
  });

  // Kite 04 iconic semi-pop-up twin projector pods + DRL bumper bars!
  if (entry.id === 'kite') {
    for (const side of [-1, 1]) {
      // Raised pop-up lamp housing on hood front
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.28), paintMaterial);
      pod.position.set(side * 0.54, noseSec.deck + 0.14, halfLen - 0.44);
      pod.rotation.x = 0.14;
      chassisGroup.add(pod);

      const recess = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.11, 0.05), darkHousingMat);
      recess.position.set(side * 0.54, noseSec.deck + 0.13, halfLen - 0.30);
      chassisGroup.add(recess);

      // Dual circular projector lenses per pod
      for (const offset of [-0.075, 0.075]) {
        const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.03, 14), headlightMat);
        lens.rotation.x = Math.PI / 2;
        lens.position.set(side * 0.54 + offset, noseSec.deck + 0.13, halfLen - 0.28);
        chassisGroup.add(lens);
      }

      // Slim horizontal amber/white DRL strip in front bumper
      const drl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.024, 0.03), headlightMat);
      drl.position.set(side * 0.48, noseSec.rocker + 0.17, halfLen + 0.06);
      chassisGroup.add(drl);
    }

    // Hood louvre vents near windshield cowl
    for (const side of [-1, 1]) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.025, 0.16), darkHousingMat);
      vent.position.set(side * 0.46, sampler(0.92).deck + 0.01, 0.92);
      chassisGroup.add(vent);
    }

    // Iconic Roof Sounding Instrument Rack (Frame 2 & gameplay.jpg!)
    const rackGroup = new THREE.Group();
    const ry = design.cabin.roof + design.cabin.crown + 0.045;
    const rz = (design.cabin.rearTop + design.cabin.frontTop) * 0.5 - 0.08;
    for (const barZ of [rz - 0.42, rz + 0.42]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(design.cabin.width * 1.72, 0.03, 0.045), trimMaterial);
      bar.position.set(0, ry, barZ);
      rackGroup.add(bar);
      for (const sx of [-1, 1]) {
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, 0.08), trimMaterial);
        foot.position.set(sx * (design.cabin.width * 0.78), ry - 0.03, barZ);
        rackGroup.add(foot);
      }
    }
    // Ribbed matte black sounding instrument case
    const caseBox = new THREE.Mesh(
      new THREE.BoxGeometry(design.cabin.width * 1.38, 0.16, 1.08),
      new THREE.MeshStandardMaterial({ color: 0x1d2124, roughness: 0.62, metalness: 0.25 }),
    );
    caseBox.position.set(0, ry + 0.1, rz);
    caseBox.castShadow = !isTraffic;
    rackGroup.add(caseBox);

    for (let rib = -3; rib <= 3; rib++) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(design.cabin.width * 1.4, 0.024, 0.045), darkHousingMat);
      strip.position.set(0, ry + 0.185, rz + rib * 0.135);
      rackGroup.add(strip);
    }
    exteriorCabinGroup.add(rackGroup);
  } else {
    // Standard recessed dual rectangular headlamps for Latch / Mica / Parcel
    for (const side of [-1, 1]) {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.15, 0.09), darkHousingMat);
      housing.position.set(side * (noseSec.halfWidth * 0.62), noseSec.shoulder - 0.08, halfLen - 0.01);
      chassisGroup.add(housing);
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.04), headlightMat);
      lens.position.set(side * (noseSec.halfWidth * 0.62), noseSec.shoulder - 0.08, halfLen + 0.025);
      chassisGroup.add(lens);
    }
  }

  // Vehicle-specific utility accessories
  if (entry.id === 'latch') {
    // Roll bar + amber patrol lightbar + dark bed liner
    const bed = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.18, 1.38), darkHousingMat);
    bed.position.set(0, tailSec.deck - 0.06, -halfLen + 0.82);
    chassisGroup.add(bed);
    const barY = design.cabin.roof + 0.09;
    const beaconBar = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.075, 0.14), trimMaterial);
    beaconBar.position.set(0, barY, design.cabin.rearTop + 0.18);
    exteriorCabinGroup.add(beaconBar);
    const amberBeacon = new THREE.Mesh(
      new THREE.BoxGeometry(0.92, 0.055, 0.15),
      new THREE.MeshStandardMaterial({ color: 0xffa640, emissive: 0xff8c24, emissiveIntensity: 1.8, roughness: 0.2 }),
    );
    amberBeacon.position.set(0, barY, design.cabin.rearTop + 0.18);
    exteriorCabinGroup.add(amberBeacon);
  } else if (entry.id === 'parcel') {
    // Roof service rack + strapped pipe conduits
    const ry = design.cabin.roof + design.cabin.crown + 0.05;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.05, 2.1), trimMaterial);
    frame.position.set(0, ry, -0.55);
    exteriorCabinGroup.add(frame);
    for (const px of [-0.45, 0.45]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.25, 10), chromeMat);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(px, ry + 0.07, -0.55);
      exteriorCabinGroup.add(pipe);
    }
  }

  // 4. SIGNATURE REAR LIGHT PANEL (Continuous Glow Bar + Separate Brake Lenses + Plate + Quad Exhausts)
  const tailBarMat = new THREE.MeshStandardMaterial({
    color: 0xff8a38,
    emissive: new THREE.Color(0xff6b22),
    emissiveIntensity: 2.6,
    roughness: 0.18,
    metalness: 0.1,
  });

  const brakeLensMat = new THREE.MeshStandardMaterial({
    color: 0xff4624,
    emissive: new THREE.Color(0xff2b10),
    emissiveIntensity: 1.5,
    roughness: 0.15,
    metalness: 0.1,
  });

  const tailY = tailSec.shoulder - 0.04;
  const tailPanelW = tailSec.halfWidth * 1.72;
  const tailHousing = new THREE.Mesh(new THREE.BoxGeometry(tailPanelW, 0.17, 0.09), darkHousingMat);
  tailHousing.position.set(0, tailY, -halfLen + 0.01);
  chassisGroup.add(tailHousing);

  // Continuous horizontal amber-red LED light bar (MengTo's signature Kite rear light!)
  const mainBar = new THREE.Mesh(new THREE.BoxGeometry(tailPanelW * 0.94, 0.032, 0.035), tailBarMat);
  mainBar.position.set(0, tailY - 0.025, -halfLen - 0.028);
  chassisGroup.add(mainBar);

  // Up-turned U-corner wrap elements on left & right edges
  for (const side of [-1, 1]) {
    const corner = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.105, 0.035), tailBarMat);
    corner.position.set(side * (tailPanelW * 0.47 - 0.016), tailY + 0.012, -halfLen - 0.028);
    chassisGroup.add(corner);

    // Distinct recessed twin brake elements inside the corners (brighten dramatically on brake!)
    const brakeCluster = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.052, 0.032), brakeLensMat);
    brakeCluster.position.set(side * (tailPanelW * 0.34), tailY + 0.028, -halfLen - 0.026);
    chassisGroup.add(brakeCluster);
  }

  // Rear Bumper Valance + Illuminated License Plate
  const rearBumper = new THREE.Mesh(
    new THREE.BoxGeometry(tailSec.halfWidth * 1.94, 0.16, 0.15),
    trimMaterial,
  );
  rearBumper.position.set(0, tailSec.rocker + 0.07, -halfLen + 0.01);
  chassisGroup.add(rearBumper);

  const plateTex = textures.makeLicensePlate(design.plate);
  const plateMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 0.135),
    new THREE.MeshStandardMaterial({
      map: plateTex,
      emissiveMap: plateTex,
      emissive: new THREE.Color(0xfff0d2),
      emissiveIntensity: 0.12,
      roughness: 0.52,
    }),
  );
  plateMesh.rotation.y = Math.PI;
  plateMesh.position.set(0, tailSec.rocker + 0.08, -halfLen - 0.068);
  chassisGroup.add(plateMesh);

  // Exhaust Tips (Quad twin-barrel on Kite, dual/single on others)
  const nitroFlames: THREE.Mesh[] = [];
  const exhaustPositions =
    entry.id === 'kite'
      ? [-0.54, -0.40, 0.40, 0.54]
      : entry.id === 'latch'
        ? [-0.56, 0.56]
        : [-0.46];

  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xffa838,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  for (const ex of exhaustPositions) {
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.14, 12, 1, true), chromeMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(ex, tailSec.rocker - 0.01, -halfLen - 0.04);
    chassisGroup.add(tip);

    const innerSoot = new THREE.Mesh(new THREE.CircleGeometry(0.044, 10), darkHousingMat);
    innerSoot.rotation.y = Math.PI;
    innerSoot.position.set(ex, tailSec.rocker - 0.01, -halfLen - 0.09);
    chassisGroup.add(innerSoot);

    if (!isTraffic) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.48, 10), flameMat);
      cone.rotation.x = -Math.PI / 2;
      cone.position.set(ex, tailSec.rocker - 0.01, -halfLen - 0.3);
      chassisGroup.add(cone);
      nitroFlames.push(cone);
    }
  }

  // 5. Four Articulated Wheels from MengTo's `wheelMounts(design)`
  const mounts = wheelMounts(design);
  const frontWheelSteer: THREE.Object3D[] = [];
  const wheelSpins: THREE.Object3D[] = [];
  const wheelRadii: number[] = [];

  for (const m of mounts) {
    const x = m.x * design.length;
    const y = m.y * design.length;
    const z = m.z * design.length;
    const r = m.r * design.length;
    const w = m.width * design.length;

    const { steerPivot, spinPivot } = buildWheelAssembly(r, w, m.rim, m.side, textures, isTraffic);
    steerPivot.position.set(x, y, z);
    root.add(steerPivot);

    if (z > 0) frontWheelSteer.push(steerPivot);
    wheelSpins.push(spinPivot);
    wheelRadii.push(r);
  }

  // 6. Real-Time Dynamic Lights & Wet-Road Rear Glow Pool (Player car only)
  const headlightSpots: THREE.SpotLight[] = [];
  let brakePointLight: THREE.PointLight | null = null;
  let roadGlowMesh: THREE.Mesh | null = null;
  let roadGlowMat: THREE.MeshBasicMaterial | null = null;

  if (!isTraffic) {
    for (const side of [-1, 1]) {
      const spot = new THREE.SpotLight(0xfff0d4, 24, 52, Math.PI * 0.24, 0.65, 1.35);
      spot.position.set(side * 0.56, noseSec.shoulder + 0.06, halfLen - 0.15);
      spot.target.position.set(side * 0.65, 0.0, halfLen + 22);
      chassisGroup.add(spot);
      chassisGroup.add(spot.target);
      headlightSpots.push(spot);
    }

    brakePointLight = new THREE.PointLight(0xff5218, 4.5, 11, 1.7);
    brakePointLight.position.set(0, tailY, -halfLen - 0.35);
    chassisGroup.add(brakePointLight);

    // Wet-road specular tail-light reflection smear right behind the car!
    roadGlowMat = new THREE.MeshBasicMaterial({
      map: makeRoadGlowTexture(),
      color: new THREE.Color(0xff6b26),
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    roadGlowMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 5.2), roadGlowMat);
    roadGlowMesh.rotation.x = -Math.PI / 2;
    roadGlowMesh.position.set(0, 0.035, -halfLen - 2.25);
    root.add(roadGlowMesh);
  }

  function setOutfit(next: VehicleOutfit): void {
    paintMaterial.color.set(next.paint);
    paintMaterial.metalness = next.metalness;
    paintMaterial.roughness = next.roughness;
    paintMaterial.clearcoat = next.clearcoat;
    trimMaterial.color.set(next.trim);
  }

  function setLightsState(opts: {
    braking: boolean;
    headlights: number;
    nightFactor: number;
    nitro: number;
  }): void {
    const { braking, headlights, nightFactor, nitro } = opts;

    // Rear running bar vs braking crimson flare (matching gameplay.jpg!)
    tailBarMat.emissive.setHex(braking ? 0xff2810 : 0xff6e24);
    tailBarMat.emissiveIntensity = braking ? 4.4 : 2.3 + nightFactor * 0.8;

    brakeLensMat.emissive.setHex(braking ? 0xff1608 : 0xff4514);
    brakeLensMat.emissiveIntensity = braking ? 6.2 : 1.1 + nightFactor * 0.5;

    headlightMat.emissiveIntensity = 1.1 + headlights * 2.8;
    for (const s of headlightSpots) {
      s.intensity = headlights * (14 + nightFactor * 26);
    }

    if (brakePointLight) {
      brakePointLight.color.setHex(braking ? 0xff220c : 0xff6b24);
      brakePointLight.intensity = (braking ? 9.5 : 3.4) * (0.65 + nightFactor * 0.75);
    }
    if (roadGlowMat && roadGlowMesh) {
      roadGlowMat.color.setHex(braking ? 0xff2610 : 0xff6e28);
      roadGlowMat.opacity = (braking ? 0.78 : 0.36) * (0.6 + nightFactor * 0.55);
      roadGlowMesh.scale.set(braking ? 1.18 : 1.0, braking ? 1.25 : 1.0, 1);
    }

    flameMat.opacity = nitro > 0.05 ? 0.55 + Math.random() * 0.35 : 0;
    for (const cone of nitroFlames) {
      cone.scale.set(1, 0.7 + nitro * (0.8 + Math.random() * 0.5), 1);
    }
  }

  function dispose(): void {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  }

  return {
    root,
    chassisGroup,
    exteriorCabinGroup,
    frontWheelSteer,
    wheelSpins,
    wheelRadii,
    paintMaterial,
    trimMaterial,
    tailBarMat,
    brakeLensMat,
    headlightMat,
    headlightSpots,
    brakePointLight,
    roadGlowMesh,
    roadGlowMat,
    nitroFlames,
    design,
    entry,
    setOutfit,
    setLightsState,
    dispose,
  };
}
