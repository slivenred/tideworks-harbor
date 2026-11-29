import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface CrewMember {
  id: 'vela' | 'reed' | 'mara' | 'serein' | 'iven';
  name: string;
  role: string;
  bio: string;
  defaultVehicle: 'kite' | 'latch' | 'mica' | 'parcel';
  jacketColor: string;
  jacketMetalness: number;
  jacketRoughness: number;
  accentColor: string;
  pantsColor: string;
  skinColor: string;
  hairColor: string;
  gloveColor: string;
  visorColor: string;
  headStyle: 'hood_shades' | 'mech_wedge' | 'comms_bob' | 'storm_visor' | 'diver_collar';
  height: number;
  avatarBg: string;
}

export const CREW_ROSTER: CrewMember[] = [
  {
    id: 'vela',
    name: 'Vela',
    role: 'Night courier',
    bio: 'Works the night berths. Her silver rain shell catches the last light under the market awnings.',
    defaultVehicle: 'kite',
    jacketColor: '#c3ccd2',
    jacketMetalness: 0.78,
    jacketRoughness: 0.24,
    accentColor: '#d94538',
    pantsColor: '#1b1e22',
    skinColor: '#c99b82',
    hairColor: '#e4e8ec',
    gloveColor: '#adb7be',
    visorColor: '#d43636',
    headStyle: 'hood_shades',
    height: 1.72,
    avatarBg: '#46515a',
  },
  {
    id: 'reed',
    name: 'Reed',
    role: 'Lock tender',
    bio: 'Keeps the hydraulic sluices at South Lock calibrated. Wedge optic rig reads gauge drift in fog.',
    defaultVehicle: 'latch',
    jacketColor: '#3f4944',
    jacketMetalness: 0.28,
    jacketRoughness: 0.56,
    accentColor: '#e59a3a',
    pantsColor: '#25292b',
    skinColor: '#7a838a',
    hairColor: '#485056',
    gloveColor: '#8d979f',
    visorColor: '#ffaa44',
    headStyle: 'mech_wedge',
    height: 1.81,
    avatarBg: '#37403e',
  },
  {
    id: 'mara',
    name: 'Mara',
    role: 'Dispatch operator',
    bio: 'Runs the encrypted berth frequencies from Pier 01 to North Caisson without dropping a single call.',
    defaultVehicle: 'mica',
    jacketColor: '#2b323b',
    jacketMetalness: 0.35,
    jacketRoughness: 0.48,
    accentColor: '#5db7c4',
    pantsColor: '#1d2228',
    skinColor: '#d4a68e',
    hairColor: '#1f2328',
    gloveColor: '#343b42',
    visorColor: '#56d1e0',
    headStyle: 'comms_bob',
    height: 1.69,
    avatarBg: '#2f3a44',
  },
  {
    id: 'serein',
    name: 'Serein',
    role: 'Storm pilot',
    bio: 'Guides inbound freight barges through gale-force squalls using radar beacons and dead reckoning.',
    defaultVehicle: 'kite',
    jacketColor: '#b9883a',
    jacketMetalness: 0.22,
    jacketRoughness: 0.44,
    accentColor: '#e3e8eb',
    pantsColor: '#232a30',
    skinColor: '#c69a83',
    hairColor: '#2a3038',
    gloveColor: '#2d343b',
    visorColor: '#98d8e8',
    headStyle: 'storm_visor',
    height: 1.75,
    avatarBg: '#4c4638',
  },
  {
    id: 'iven',
    name: 'Iven',
    role: 'Salvage diver',
    bio: 'Works the submerged caisson moorings in reinforced dry-suit plating and thermal tether gear.',
    defaultVehicle: 'parcel',
    jacketColor: '#3a4652',
    jacketMetalness: 0.45,
    jacketRoughness: 0.42,
    accentColor: '#d46b34',
    pantsColor: '#20262c',
    skinColor: '#be8f74',
    hairColor: '#3e3934',
    gloveColor: '#5c6670',
    visorColor: '#ff8a3d',
    headStyle: 'diver_collar',
    height: 1.84,
    avatarBg: '#323c46',
  },
];

export interface CharacterActor {
  root: THREE.Group;
  bodyRig: THREE.Group;
  upperBody: THREE.Group;
  headPivot: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  scanWireframe: THREE.Group;
  updateIdle: (time: number, dt: number) => void;
  triggerScanSwap: () => void;
  dispose: () => void;
}

/**
 * Renders crisp portrait data URLs for the Shift Register roster UI.
 */
export function makeCrewPortraitDataUrl(crew: CrewMember): string {
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  const bg = ctx.createLinearGradient(0, 0, 96, 96);
  bg.addColorStop(0, crew.avatarBg);
  bg.addColorStop(1, '#14191e');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 96, 96);

  // Shoulders & rain jacket silhouette
  ctx.fillStyle = crew.jacketColor;
  ctx.beginPath();
  ctx.ellipse(48, 92, 34, 24, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = crew.accentColor;
  ctx.fillRect(36, 74, 24, 5);

  if (crew.headStyle === 'hood_shades') {
    // Dark hood outer ring
    ctx.fillStyle = '#252a30';
    ctx.beginPath();
    ctx.arc(48, 43, 25, 0, Math.PI * 2);
    ctx.fill();
    // White bob hair
    ctx.fillStyle = crew.hairColor;
    ctx.beginPath();
    ctx.arc(48, 44, 19, Math.PI, Math.PI * 2);
    ctx.fillRect(29, 44, 8, 22);
    ctx.fillRect(59, 44, 8, 22);
    ctx.fill();
    // Face
    ctx.fillStyle = crew.skinColor;
    ctx.beginPath();
    ctx.ellipse(48, 47, 13, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    // Iconic red oval shades
    ctx.fillStyle = crew.visorColor;
    ctx.beginPath();
    ctx.ellipse(41, 45, 7, 5, -0.08, 0, Math.PI * 2);
    ctx.ellipse(55, 45, 7, 5, 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ff857a';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  } else if (crew.headStyle === 'mech_wedge') {
    // Reed's iconic mechanical wedge head!
    ctx.fillStyle = '#737d85';
    ctx.beginPath();
    ctx.moveTo(28, 30);
    ctx.lineTo(68, 30);
    ctx.lineTo(62, 60);
    ctx.lineTo(34, 60);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#181d22';
    ctx.fillRect(32, 39, 32, 10);
    ctx.fillStyle = crew.visorColor;
    ctx.fillRect(36, 42, 24, 4);
  } else {
    // Standard human portrait + gear
    ctx.fillStyle = crew.hairColor;
    ctx.beginPath();
    ctx.arc(48, 42, 18, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = crew.skinColor;
    ctx.beginPath();
    ctx.ellipse(48, 47, 13, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    if (crew.headStyle === 'storm_visor') {
      ctx.fillStyle = 'rgba(152,216,232,0.55)';
      ctx.fillRect(34, 40, 28, 9);
    } else if (crew.headStyle === 'comms_bob') {
      ctx.strokeStyle = crew.visorColor;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(62, 47, 6, -0.8, 1.2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = crew.accentColor;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(48, 67, 16, 0.1, Math.PI - 0.1);
      ctx.stroke();
    }
  }

  return c.toDataURL('image/png');
}

/**
 * Builds an articulated, realistically proportioned procedural cyberpunk character
 * grounded with boot soles flush at y = 0 and a soft contact shadow disc.
 */
export function buildProceduralCrewActor(crew: CrewMember): CharacterActor {
  const root = new THREE.Group();
  const bodyRig = new THREE.Group();
  root.add(bodyRig);

  const scale = crew.height / 1.74;
  bodyRig.scale.setScalar(scale);

  // Materials calibrated for control-room studio lighting
  const jacketMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(crew.jacketColor),
    metalness: crew.jacketMetalness,
    roughness: crew.jacketRoughness,
    clearcoat: crew.id === 'vela' ? 0.65 : 0.25,
    clearcoatRoughness: 0.22,
    envMapIntensity: 1.5,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(crew.accentColor),
    roughness: 0.42,
    metalness: 0.18,
  });

  const pantsMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(crew.pantsColor),
    roughness: 0.34,
    metalness: 0.14,
    clearcoat: 0.3,
    clearcoatRoughness: 0.38,
  });

  const bootMat = new THREE.MeshStandardMaterial({
    color: 0x16181a,
    roughness: 0.48,
    metalness: 0.15,
  });

  const skinMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(crew.skinColor),
    roughness: 0.56,
    metalness: 0.04,
  });

  const hairMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(crew.hairColor),
    roughness: 0.52,
    metalness: 0.12,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x1f2428,
    roughness: 0.55,
    metalness: 0.35,
  });

  const gloveMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(crew.gloveColor),
    roughness: 0.38,
    metalness: 0.45,
  });

  const visorMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(crew.visorColor),
    emissive: new THREE.Color(crew.visorColor),
    emissiveIntensity: crew.headStyle === 'mech_wedge' ? 1.5 : 0.28,
    metalness: 0.45,
    roughness: 0.1,
    clearcoat: 1.0,
  });

  const addShadowMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  // --- LOWER BODY (Grounded soles strictly at y = 0!) ---
  const hipY = 0.94;
  const stanceX = 0.115;

  for (const side of [-1, 1]) {
    // Combat boot sole (y = 0 to 0.036) + upper boot (0.036 to 0.22)
    const sole = addShadowMesh(new THREE.BoxGeometry(0.102, 0.036, 0.26), bootMat, bodyRig);
    sole.position.set(side * stanceX, 0.018, 0.035);

    const toeCap = addShadowMesh(new THREE.SphereGeometry(0.052, 14, 10), bootMat, bodyRig);
    toeCap.scale.set(0.95, 0.72, 1.35);
    toeCap.position.set(side * stanceX, 0.055, 0.098);

    const bootShaft = addShadowMesh(new THREE.CylinderGeometry(0.056, 0.052, 0.19, 14), bootMat, bodyRig);
    bootShaft.position.set(side * stanceX, 0.135, -0.005);

    // Lower leg / shin cargo taper
    const calf = addShadowMesh(new THREE.CylinderGeometry(0.072, 0.058, 0.34, 16), pantsMat, bodyRig);
    calf.position.set(side * (stanceX * 0.96), 0.38, -0.005);

    // Knee pad detail
    const knee = addShadowMesh(new THREE.SphereGeometry(0.072, 14, 12), pantsMat, bodyRig);
    knee.scale.set(0.96, 1.05, 1.02);
    knee.position.set(side * (stanceX * 0.93), 0.55, 0.008);

    // Upper thigh (tactile leather cargo silhouette)
    const thigh = addShadowMesh(new THREE.CylinderGeometry(0.094, 0.074, 0.36, 16), pantsMat, bodyRig);
    thigh.position.set(side * (stanceX * 0.88), 0.74, 0);

    // Cargo pocket + hanging technical strap (Vela's signature street-cyber trouser detail!)
    const pocket = addShadowMesh(new THREE.BoxGeometry(0.036, 0.14, 0.11), pantsMat, bodyRig);
    pocket.position.set(side * (stanceX * 0.88 + 0.08), 0.71, 0.01);

    const strap = addShadowMesh(new THREE.BoxGeometry(0.022, 0.22, 0.012), darkTrimMat, bodyRig);
    strap.position.set(side * 0.08, 0.81, 0.095);
    strap.rotation.z = side * -0.06;
  }

  // Pelvis & tactical belt
  const pelvis = addShadowMesh(new THREE.CylinderGeometry(0.148, 0.162, 0.16, 18), pantsMat, bodyRig);
  pelvis.scale.set(1.12, 1, 0.78);
  pelvis.position.set(0, hipY, 0);

  const belt = addShadowMesh(new THREE.CylinderGeometry(0.155, 0.155, 0.042, 18), darkTrimMat, bodyRig);
  belt.scale.set(1.13, 1, 0.81);
  belt.position.set(0, hipY + 0.065, 0);

  const buckle = addShadowMesh(new THREE.BoxGeometry(0.056, 0.044, 0.024), gloveMat, bodyRig);
  buckle.position.set(0, hipY + 0.065, 0.13);

  // --- UPPER BODY (Animated breathing & gentle weight shift) ---
  const upperBody = new THREE.Group();
  upperBody.position.set(0, hipY + 0.08, 0);
  bodyRig.add(upperBody);

  // Inner dark crop-top / undersuit waist
  const midriff = addShadowMesh(new THREE.CylinderGeometry(0.135, 0.132, 0.12, 16), darkTrimMat, upperBody);
  midriff.scale.set(1.08, 1, 0.74);
  midriff.position.set(0, 0.05, 0);

  // Cropped Puffy / Tailored Rain Shell Jacket Torso
  const torso = addShadowMesh(new THREE.CylinderGeometry(0.195, 0.162, 0.36, 20), jacketMat, upperBody);
  torso.scale.set(1.08, 1, 0.74);
  torso.position.set(0, 0.25, 0);

  // Center front storm-flap & metallic zip line
  const zipFlap = addShadowMesh(new THREE.BoxGeometry(0.042, 0.36, 0.028), jacketMat, upperBody);
  zipFlap.position.set(0, 0.25, 0.132);
  const zipTeeth = addShadowMesh(new THREE.BoxGeometry(0.008, 0.35, 0.012), darkTrimMat, upperBody);
  zipTeeth.position.set(0.012, 0.25, 0.146);

  // Sculpted Collar / Funnel Neck
  const collar = addShadowMesh(new THREE.CylinderGeometry(0.11, 0.135, 0.095, 16), jacketMat, upperBody);
  collar.position.set(0, 0.44, 0.005);

  // Shoulder yoke pads
  for (const side of [-1, 1]) {
    const sh = addShadowMesh(new THREE.SphereGeometry(0.088, 14, 12), jacketMat, upperBody);
    sh.scale.set(1.0, 0.9, 0.92);
    sh.position.set(side * 0.21, 0.39, 0);
  }

  // --- ARMS (Relaxed neutral A-pose with visible wrist/hip air gap per MengTo skill!) ---
  const makeArm = (side: number): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.225, 0.39, 0);
    arm.rotation.z = side * 0.16; // Clean neutral A-pose

    // Upper puffy jacket sleeve with ribbed elbow bands
    const upperSleeve = addShadowMesh(new THREE.CylinderGeometry(0.072, 0.064, 0.28, 14), jacketMat, arm);
    upperSleeve.position.set(0, -0.14, 0);

    for (let r = 0; r < 3; r++) {
      const rib = addShadowMesh(new THREE.TorusGeometry(0.066, 0.009, 8, 16), jacketMat, arm);
      rib.rotation.x = Math.PI / 2;
      rib.position.set(0, -0.11 - r * 0.028, 0);
    }

    // Rolled accent cuff (Vela's signature bright coral-red cuff!)
    const cuff = addShadowMesh(new THREE.CylinderGeometry(0.064, 0.056, 0.075, 14), accentMat, arm);
    cuff.position.set(0, -0.30, 0.01);

    // Forearm (exposed skin on Vela cropped sleeves, jacket sleeve on others)
    const foreMat = crew.id === 'vela' ? skinMat : jacketMat;
    const forearm = addShadowMesh(new THREE.CylinderGeometry(0.042, 0.036, 0.21, 12), foreMat, arm);
    forearm.position.set(0, -0.43, 0.02);
    forearm.rotation.x = -0.08;

    // Tactical gloved hand
    const palm = addShadowMesh(new THREE.BoxGeometry(0.044, 0.082, 0.066), gloveMat, arm);
    palm.position.set(0, -0.56, 0.032);
    const fingers = addShadowMesh(new THREE.BoxGeometry(0.036, 0.058, 0.054), crew.id === 'vela' ? skinMat : gloveMat, arm);
    fingers.position.set(0, -0.62, 0.038);

    upperBody.add(arm);
    return arm;
  };

  const leftArm = makeArm(1);
  const rightArm = makeArm(-1);

  // --- HEAD & DISTINCT SILHOUETTE ACCESSORIES ---
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.47, 0.01);
  upperBody.add(headPivot);

  const neck = addShadowMesh(new THREE.CylinderGeometry(0.048, 0.055, 0.09, 12), skinMat, headPivot);
  neck.position.set(0, 0.035, 0);

  if (crew.headStyle === 'mech_wedge') {
    // Reed: Iconic cybernetic wedge-shaped lock-tender helmet head!
    const wedge = addShadowMesh(new THREE.BoxGeometry(0.19, 0.21, 0.24), jacketMat, headPivot);
    wedge.position.set(0, 0.16, 0.01);
    wedge.rotation.x = 0.1;
    const crownPlate = addShadowMesh(new THREE.BoxGeometry(0.16, 0.06, 0.26), gloveMat, headPivot);
    crownPlate.position.set(0, 0.25, 0.02);
    crownPlate.rotation.x = 0.22;
    const visorRecess = addShadowMesh(new THREE.BoxGeometry(0.175, 0.068, 0.04), darkTrimMat, headPivot);
    visorRecess.position.set(0, 0.155, 0.125);
    const opticBar = addShadowMesh(new THREE.BoxGeometry(0.14, 0.026, 0.02), visorMat, headPivot);
    opticBar.position.set(0, 0.155, 0.145);
    // Side comms antenna
    const ant = addShadowMesh(new THREE.CylinderGeometry(0.005, 0.006, 0.16, 8), darkTrimMat, headPivot);
    ant.position.set(-0.105, 0.24, -0.02);
  } else {
    // Realistic sculpted human cranium & jaw
    const cranium = addShadowMesh(new THREE.SphereGeometry(0.102, 18, 16), skinMat, headPivot);
    cranium.scale.set(0.92, 1.12, 1.0);
    cranium.position.set(0, 0.155, 0.005);

    const nose = addShadowMesh(new THREE.ConeGeometry(0.013, 0.032, 8), skinMat, headPivot);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 0.145, 0.104);

    // Subtle sculpted lips & brows for front-facing close-up charisma
    const lipMat = new THREE.MeshStandardMaterial({ color: 0x99655c, roughness: 0.45 });
    const lips = addShadowMesh(new THREE.BoxGeometry(0.036, 0.009, 0.012), lipMat, headPivot);
    lips.position.set(0, 0.112, 0.095);

    const browMat = new THREE.MeshStandardMaterial({ color: 0x2f2926, roughness: 0.7 });
    for (const s of [-1, 1]) {
      const brow = addShadowMesh(new THREE.BoxGeometry(0.032, 0.006, 0.01), browMat, headPivot);
      brow.position.set(s * 0.036, 0.184, 0.094);
      brow.rotation.z = s * -0.06;
    }

    if (crew.headStyle === 'hood_shades') {
      // Vela's iconic silver-white bob hair framing the face + dark rain hood + translucent red oval cyber shades!
      const hairCrown = addShadowMesh(
        new THREE.SphereGeometry(0.106, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.46),
        hairMat,
        headPivot,
      );
      hairCrown.scale.set(0.96, 1.06, 1.02);
      hairCrown.position.set(0, 0.175, -0.008);

      // Soft fringe bangs cleanly above brow line
      const fringe = addShadowMesh(new THREE.BoxGeometry(0.125, 0.032, 0.035), hairMat, headPivot);
      fringe.position.set(0, 0.21, 0.082);
      fringe.rotation.x = 0.25;

      // Side white hair locks framing cheekbones
      for (const s of [-1, 1]) {
        const lock = addShadowMesh(new THREE.CylinderGeometry(0.022, 0.011, 0.21, 10), hairMat, headPivot);
        lock.position.set(s * 0.086, 0.11, 0.036);
        lock.rotation.z = s * -0.05;
      }

      // Dark outer rain hood wrapping smoothly around rear & top of head
      const hood = addShadowMesh(
        new THREE.SphereGeometry(0.142, 20, 14, Math.PI * 0.24, Math.PI * 1.52, 0, Math.PI * 0.78),
        darkTrimMat,
        headPivot,
      );
      hood.rotation.y = Math.PI / 2;
      hood.scale.set(1.04, 1.15, 1.02);
      hood.position.set(0, 0.165, -0.024);

      // Iconic Red Oval Cyber Shades with subtle rim frame
      const frameMat = new THREE.MeshStandardMaterial({ color: 0xe25648, metalness: 0.4, roughness: 0.3 });
      for (const s of [-1, 1]) {
        const lens = addShadowMesh(new THREE.SphereGeometry(0.033, 14, 10), visorMat, headPivot);
        lens.scale.set(1.22, 0.74, 0.32);
        lens.position.set(s * 0.041, 0.158, 0.098);

        const rim = addShadowMesh(new THREE.TorusGeometry(0.034, 0.004, 8, 18), frameMat, headPivot);
        rim.scale.set(1.18, 0.74, 1);
        rim.position.set(s * 0.041, 0.158, 0.104);
      }
      const bridge = addShadowMesh(new THREE.BoxGeometry(0.026, 0.008, 0.012), frameMat, headPivot);
      bridge.position.set(0, 0.161, 0.104);
    } else {
      // Hair cap
      const hairCap = addShadowMesh(new THREE.SphereGeometry(0.109, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat, headPivot);
      hairCap.scale.set(0.96, 1.08, 1.04);
      hairCap.position.set(0, 0.162, -0.004);

      if (crew.headStyle === 'storm_visor') {
        const visor = addShadowMesh(new THREE.CylinderGeometry(0.105, 0.105, 0.056, 16, 1, true, -0.9, 1.8), visorMat, headPivot);
        visor.position.set(0, 0.16, 0.012);
      } else if (crew.headStyle === 'comms_bob') {
        const headset = addShadowMesh(new THREE.BoxGeometry(0.026, 0.055, 0.045), darkTrimMat, headPivot);
        headset.position.set(-0.096, 0.15, 0.01);
        const led = addShadowMesh(new THREE.BoxGeometry(0.01, 0.016, 0.016), visorMat, headPivot);
        led.position.set(-0.11, 0.155, 0.02);
      } else if (crew.headStyle === 'diver_collar') {
        const ring = addShadowMesh(new THREE.TorusGeometry(0.118, 0.022, 10, 20), accentMat, headPivot);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(0, 0.03, 0);
      }
    }
  }

  // Contact shadow disc grounded under boots (follows the character cleanly!)
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sCtx = shadowCanvas.getContext('2d')!;
  const sg = sCtx.createRadialGradient(64, 64, 8, 64, 64, 58);
  sg.addColorStop(0, 'rgba(0,0,0,0.68)');
  sg.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  sCtx.fillStyle = sg;
  sCtx.fillRect(0, 0, 128, 128);
  const contactTex = new THREE.CanvasTexture(shadowCanvas);
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.86, 0.86),
    new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, depthWrite: false }),
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.004;
  root.add(contactShadow);

  // Subtle holographic wireframe scan overlay for character swap transitions (per build-3d-character-selector)
  const scanWireframe = new THREE.Group();
  const scanMat = new THREE.MeshBasicMaterial({
    color: 0x9ce8ff,
    wireframe: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const scanShell = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 1.85, 14, 12, true), scanMat);
  scanShell.position.y = 0.92;
  scanWireframe.add(scanShell);
  const scanRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.36, 0.008, 8, 32),
    new THREE.MeshBasicMaterial({ color: 0x7ce6ff, transparent: true, opacity: 0 }),
  );
  scanRing.rotation.x = Math.PI / 2;
  scanWireframe.add(scanRing);
  root.add(scanWireframe);

  let scanProgress = 1.0;

  function triggerScanSwap(): void {
    scanProgress = 0;
  }

  function updateIdle(time: number, dt: number): void {
    // Natural grounded breathing & slight idle weight-shift (feet stay 100% planted at y = 0!)
    const breath = Math.sin(time * 1.65);
    upperBody.position.y = hipY + 0.08 + breath * 0.006;
    upperBody.rotation.z = Math.sin(time * 0.72) * 0.015;
    upperBody.rotation.y = Math.sin(time * 0.45) * 0.025;

    headPivot.rotation.y = Math.sin(time * 0.62 + 0.8) * 0.065;
    headPivot.rotation.x = Math.sin(time * 1.1) * 0.022;

    leftArm.rotation.z = 0.16 + breath * 0.016;
    rightArm.rotation.z = -0.16 - breath * 0.016;

    if (scanProgress < 1.0) {
      scanProgress = Math.min(1.0, scanProgress + dt * 2.1);
      const env = Math.sin(scanProgress * Math.PI);
      scanMat.opacity = env * 0.28;
      (scanRing.material as THREE.MeshBasicMaterial).opacity = env * 0.85;
      scanRing.position.y = scanProgress * 1.85;
      scanWireframe.visible = true;
    } else {
      scanWireframe.visible = false;
    }
  }

  function dispose(): void {
    contactTex.dispose();
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material.dispose();
      }
    });
  }

  return {
    root,
    bodyRig,
    upperBody,
    headPivot,
    leftArm,
    rightArm,
    scanWireframe,
    updateIdle,
    triggerScanSwap,
    dispose,
  };
}

/**
 * Supports optional Tripo 3D rigged GLB drop-in per MengTo's `image-to-3d-character` skill!
 * Automatically normalizes height to ~1.74m, grounds sole bounds at y = 0, and plays idle clip.
 */
export async function loadCustomGlbActor(url: string): Promise<{
  group: THREE.Group;
  mixer: THREE.AnimationMixer | null;
}> {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);
  const model = gltf.scene;
  model.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const targetH = 1.74;
  const s = size.y > 0.01 ? targetH / size.y : 1;
  model.scale.setScalar(s);
  model.position.set(-center.x * s, -box.min.y * s, -center.z * s);

  const wrapper = new THREE.Group();
  wrapper.add(model);

  let mixer: THREE.AnimationMixer | null = null;
  if (gltf.animations.length > 0) {
    mixer = new THREE.AnimationMixer(model);
    const clip = gltf.animations.find((a) => /idle/i.test(a.name)) ?? gltf.animations[0];
    mixer.clipAction(clip).play();
  }
  return { group: wrapper, mixer };
}
