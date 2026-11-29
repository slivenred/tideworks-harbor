import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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
    skinColor: '#b8866c',
    hairColor: '#dde2e8',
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

type Point = [number, number, number];
// Height, half-width, half-depth, fore/aft centre, lateral centre (metres).
type Station = [number, number, number, number?, number?];
type Surface = (u: number, v: number) => THREE.Vector3;
type Sculpt = (point: THREE.Vector3, angle: number, v: number) => void;
const TAU = Math.PI * 2;
const { sin, cos, exp, abs, pow } = Math;
const bell = (x: number) => exp(-x * x);
const mix = THREE.MathUtils.lerp;
const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const asPoint = (p: THREE.Vector3): Point => [p.x, p.y, p.z];

function surfaceGrid(cols: number, rows: number, sample: Surface, loop = false, cap = false) {
  const positions: number[] = [], uv: number[] = [], index: number[] = [];
  const stride = cols + 1;
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const u = i / cols, v = j / rows;
      const p = sample(u, v);
      positions.push(p.x, p.y, p.z);
      uv.push(u, v);
      if (i < cols && j < rows) {
        const a = j * stride + i, b = a + stride;
        index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  if (cap) {
    for (const j of [0, rows]) {
      // Independent cap normals keep the welt edge sharp and the sole dead flat.
      const start = positions.length / 3;
      const center = vec(0, 0, 0);
      for (let i = 0; i < cols; i++) {
        const p = sample(i / cols, j / rows);
        positions.push(p.x, p.y, p.z);
        uv.push(0.5 + 0.5 * sin(TAU * i / cols), 0.5 + 0.5 * cos(TAU * i / cols));
        center.add(p);
      }
      center.divideScalar(cols);
      positions.push(center.x, center.y, center.z);
      uv.push(0.5, 0.5);
      for (let i = 0; i < cols; i++) {
        const a = start + i, b = start + (i + 1) % cols;
        index.push(start + cols, j === 0 ? b : a, j === 0 ? a : b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.userData.grid = { cols, rows };
  g.computeVertexNormals();
  if (loop) {
    const normals = g.getAttribute('normal');
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let j = 0; j <= rows; j++) {
      const first = j * stride, last = first + cols;
      a.fromBufferAttribute(normals, first).add(b.fromBufferAttribute(normals, last)).normalize();
      normals.setXYZ(first, a.x, a.y, a.z);
      normals.setXYZ(last, a.x, a.y, a.z);
    }
  }
  return g;
}

// Monotone cubic interpolation keeps the authored silhouette through the knee,
// chin and cuff, even when two neighbouring rings are very close together.
function profileSampler(stations: Station[], power = 1, sculpt?: Sculpt) {
  const tangent = (a: number, b: number) => a * b <= 0 ? 0 : 2 * a * b / (a + b);
  const rings = stations.map(([y, rx, rz, z = 0, x = 0]) => [y, rx, rz, z, x]);
  const tangents = rings.map((r, i) => r.map((_, k) => {
    const a = rings[Math.max(0, i - 1)], b = rings[Math.min(i + 1, rings.length - 1)];
    const before = (r[k] - a[k]) / (r[0] - a[0] || 1);
    const after = (b[k] - r[k]) / (b[0] - r[0] || 1);
    return i === 0 ? after : i === rings.length - 1 ? before : tangent(before, after);
  }));
  const first = rings[0][0], last = rings[rings.length - 1][0];
  return (angle: number, y: number) => {
    let i = 0;
    while (i < rings.length - 2 && y > rings[i + 1][0]) i++;
    const a = rings[i], b = rings[i + 1], span = b[0] - a[0];
    const t = THREE.MathUtils.clamp((y - a[0]) / span, 0, 1), s = 1 - t;
    const channel = (k: number) => s * s * ((1 + 2 * t) * a[k] + t * span * tangents[i][k])
      + t * t * ((3 - 2 * t) * b[k] - s * span * tangents[i + 1][k]);
    const signed = (n: number) => Math.sign(n) * pow(abs(n), power);
    const p = vec(channel(4) + channel(1) * signed(sin(angle)), y,
      channel(3) + channel(2) * signed(cos(angle)));
    sculpt?.(p, angle, (y - first) / (last - first));
    return p;
  };
}

function mesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material) {
  const part = new THREE.Mesh(geometry, material);
  part.castShadow = !material.transparent;
  part.receiveShadow = true;
  parent.add(part);
  return part;
}

function loftProfile(parent: THREE.Object3D, material: THREE.Material, stations: Station[],
  options: { cols?: number; rows?: number; power?: number; sculpt?: Sculpt } = {}) {
  const at = profileSampler(stations, options.power, options.sculpt);
  const bottom = stations[0][0], top = stations[stations.length - 1][0];
  mesh(parent, surfaceGrid(options.cols ?? 32, options.rows ?? 24,
    (u, v) => at((u - 0.5) * TAU, mix(bottom, top, v)), true, true), material);
  return at;
}

function group(parent: THREE.Object3D, x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

function oval(parent: THREE.Object3D, mat: THREE.Material, center: Point, radii: Point) {
  const m = mesh(parent, new THREE.SphereGeometry(1, 20, 14), mat);
  m.position.set(...center);
  m.scale.set(...radii);
  return m;
}

function cord(parent: THREE.Object3D, mat: THREE.Material, points: Point[], r: number, closed = false) {
  const path = new THREE.CatmullRomCurve3(points.map(p => vec(...p)), closed);
  return mesh(parent, new THREE.TubeGeometry(path, Math.max(8, points.length * 3), r, 6, closed), mat);
}

// A convex tape section swept in its own plane. Width is independent of
// thickness, so plackets, webbing and tapered hair locks keep a readable edge.
function ribbon(parent: THREE.Object3D, mat: THREE.Material, points: Point[],
  width: (t: number) => number, thickness: number, facing: Point = [0, 0, 1]) {
  const path = new THREE.CatmullRomCurve3(points.map(p => vec(...p)));
  const front = vec(...facing);
  const rows = 24;
  const sections = Array.from({ length: rows + 1 }, (_, j) => {
    const t = j / rows, dir = path.getTangentAt(t);
    const across = dir.clone().cross(front).normalize();
    return { center: path.getPointAt(t), across, normal: across.clone().cross(dir).normalize() };
  });
  return mesh(parent, surfaceGrid(12, rows, (u, t) => {
    const { center, across, normal } = sections[Math.round(t * rows)];
    const a = (u - 0.5) * TAU;
    return center.clone().addScaledVector(across, width(t) * sin(a))
      .addScaledVector(normal, thickness * Math.min(1, width(t) / thickness) * cos(a));
  }, true, true), mat);
}

function tile(size: number, pixel: (x: number, y: number) => number[]) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    data.set(pixel(x, y), (y * size + x) * 4);
  }
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

function fabricNormal(leather: boolean) {
  const n = 256, height = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = TAU * x / n, v = TAU * y / n;
    const ridge = (phase: number, sharp: number) => exp(-sharp * (1 - cos(phase)));
    const seam = ridge(u * 2, 120);
    if (leather) {
      const compression = ridge(3 * v + 2 * sin(u) + 0.6 * sin(3 * u + v), 8);
      const grain = sin(37 * u + 3 * sin(19 * v)) * cos(31 * v + 2 * sin(13 * u));
      height[y * n + x] = 1.65 * compression + 0.15 * grain + seam * (0.6 + 0.32 * cos(24 * v));
    } else {
      const folds = ridge(3 * u + 2 * v + 1.6 * sin(2 * v - u), 5)
        + 0.65 * ridge(2 * u - 3 * v + sin(2 * u + v), 9);
      const warp = cos(32 * u), weft = cos(32 * v);
      const over = cos(16 * u) * cos(16 * v);
      height[y * n + x] = 1.8 * folds + 0.26 * (warp + weft + over * (warp - weft))
        + 0.47 * (ridge(8 * u, 14) + ridge(8 * v, 14)) + seam * (0.7 + 0.6 * sin(18 * v));
    }
  }
  const h = (x: number, y: number) => height[((y + n) % n) * n + (x + n) % n];
  const normal = new THREE.Vector3();
  const result = tile(n, (x, y) => {
    normal.set(h(x - 1, y) - h(x + 1, y), h(x, y - 1) - h(x, y + 1), 1).normalize();
    return [127.5 * (1 + normal.x), 127.5 * (1 + normal.y), 127.5 * (1 + normal.z), 255];
  });
  result.repeat.set(3, 2);
  return result;
}

function bakeSurfaces() {
  const roughness = tile(128, (x, y) => {
    const u = TAU * x / 128, v = TAU * y / 128;
    const g = 214 + 17 * cos(3 * u + sin(4 * v)) + 11 * sin(32 * u + sin(v)) + 9 * cos(28 * v + 2 * cos(u));
    return [g, g, g, 255];
  });
  const contact = tile(64, (x, y) => {
    const d = ((x - 31.5) / 31.5) ** 2 + ((y - 31.5) / 31.5) ** 2;
    return [0, 0, 0, 165 * Math.max(0, exp(-2.5 * d) - exp(-2.5))];
  });
  contact.wrapS = contact.wrapT = THREE.ClampToEdgeWrapping;
  return { ripstop: fabricNormal(false), leather: fabricNormal(true), roughness, contact };
}
let sharedSurfaces: ReturnType<typeof bakeSurfaces> | undefined;

function wardrobe(c: CrewMember) {
  const maps = sharedSurfaces ??= bakeSurfaces();
  const finish = (color: THREE.ColorRepresentation, roughness: number, metalness = 0,
    options: THREE.MeshPhysicalMaterialParameters = {}) =>
    new THREE.MeshPhysicalMaterial({ color, roughness, metalness, ...options });
  const skin = new THREE.Color(c.skinColor);
  return {
    shell: finish(c.jacketColor, c.id === 'vela' ? 0.30 : c.jacketRoughness, c.jacketMetalness, {
      normalMap: c.id === 'iven' ? maps.leather : maps.ripstop, normalScale: new THREE.Vector2(c.id === 'vela' ? 0.24 : 0.42, c.id === 'vela' ? 0.24 : 0.42),
      roughnessMap: maps.roughness, sheen: 0.32, sheenColor: c.jacketColor, sheenRoughness: 0.52,
      clearcoat: c.id === 'vela' ? 0.28 : 0.08, side: THREE.DoubleSide,
    }),
    leather: finish(c.pantsColor, 0.60, 0.06, { normalMap: maps.leather, normalScale: new THREE.Vector2(0.42, 0.42), roughnessMap: maps.roughness }),
    boot: finish('#27272a', 0.45, 0.07, { normalMap: maps.leather, normalScale: new THREE.Vector2(0.33, 0.33) }),
    rubber: finish('#171a1c', 0.82), web: finish('#35383a', 0.86, 0.02, { normalMap: maps.ripstop, normalScale: new THREE.Vector2(0.24, 0.24) }),
    hood: finish('#303237', 0.55, 0.13, { normalMap: maps.ripstop, normalScale: new THREE.Vector2(0.36, 0.36), side: THREE.DoubleSide }),
    lining: finish('#49434a', 0.86, 0, { side: THREE.DoubleSide }),
    glove: finish(c.id === 'vela' ? '#27262a' : c.gloveColor, 0.54, c.id === 'reed' ? 0.65 : 0.10),
    accent: finish(c.id === 'vela' ? '#fa4d3c' : c.accentColor, 0.46, c.id === 'iven' ? 0.67 : 0.12),
    alloy: finish('#98a0a2', 0.34, 0.74), gunmetal: finish('#43494e', 0.4, 0.69),
    titanium: finish('#82898d', 0.57, 0.65), thread: finish('#646465', 0.8),
    skin: finish(skin, 0.62, 0, { roughnessMap: maps.roughness, sheen: 0.13, sheenColor: c.skinColor }),
    lips: finish(skin.clone().lerp(new THREE.Color('#853e42'), 0.58), 0.53),
    crease: finish('#573a35', 0.78), sclera: finish('#c5bab0', 0.36), iris: finish('#453b33', 0.28),
    hair: finish(c.hairColor, 0.48, 0.06, { roughnessMap: maps.roughness, sheen: 0.45, sheenColor: c.hairColor }),
    strand: finish(new THREE.Color(c.hairColor).multiplyScalar(c.id === 'vela' ? 0.75 : 1.45), 0.45, 0.08, { roughnessMap: maps.roughness }),
    lens: finish(c.id === 'vela' ? '#b6112b' : c.visorColor, 0.12, 0.13, {
      transparent: true, opacity: c.id === 'vela' ? 0.81 : 0.25, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide,
    }),
    led: new THREE.MeshStandardMaterial({ color: c.visorColor, emissive: c.visorColor, emissiveIntensity: 1.6 }),
    amber: new THREE.MeshStandardMaterial({ color: '#e39b54', emissive: '#ff9d39', emissiveIntensity: 0.9 }),
  };
}
type Wardrobe = ReturnType<typeof wardrobe>;

type Cut = ReturnType<typeof profileSampler>;

function offsetCut(at: Cut, angle: number, y: number, offset: number): Point {
  const p = at(angle, y);
  return [p.x + offset * sin(angle), p.y, p.z + offset * cos(angle)];
}

// A cut panel uses the garment's actual folded surface as its backing.
function pocket(parent: THREE.Object3D, at: Cut, angle: number, halfArc: number,
  y: number, height: number, mat: THREE.Material, trim: THREE.Material) {
  const patch = (bottom: number, h: number, base: number, fullness: number, flap: boolean) => {
    const sample: Surface = (u, v) => {
      const a = angle + (2 * u - 1) * halfArc * (0.90 + 0.1 * sin(Math.PI * v));
      const edge = sin(Math.PI * u);
      const yy = bottom + h * v - (flap ? 0.012 : 0.004) * edge * (1 - v);
      const bulge = fullness * edge * sin(Math.PI * (0.1 + 0.8 * v))
        * (0.55 + 0.45 * abs(sin(u * TAU + 0.25 * v)));
      return vec(...offsetCut(at, a, yy, base + bulge));
    };
    mesh(parent, surfaceGrid(18, 9, sample), mat);
    cord(parent, trim, Array.from({ length: 9 }, (_, i) => asPoint(sample(i / 8, 0))), 0.0015);
  };
  patch(y, height, 0.002, 0.012, false);
  patch(y + height * 0.7, height * 0.35, 0.009, 0.009, true);
}

function boots(parent: THREE.Object3D, w: Wardrobe, armored: boolean) {
  const breadth = armored ? 1.13 : 1;
  const shoe = group(parent);
  shoe.scale.x = breadth;
  const spring: Sculpt = (p) => { p.y += 0.013 * pow(Math.max(0, (p.z - 0.075) / 0.12), 2); };
  loftProfile(shoe, w.rubber, [
    [0.006, .056, .126, .052], [.013, .064, .139, .055], [.031, .065, .140, .055],
    [.037, .062, .137, .055], [.041, .061, .136, .054],
  ], { power: .79, rows: 12, sculpt: spring });
  // Load-bearing heel and forefoot blocks. The lifted toe never lowers the heel.
  for (const z of [-.047, -.016, .043, .074, .105, .136]) for (const s of [-1, 1]) {
    const pad = group(shoe, s * .031, 0, z);
    pad.rotation.y = s * .18;
    loftProfile(pad, w.rubber, [[0, .021, .012], [.002, .024, .014], [.014, .024, .014]],
      { power: .46, cols: 12, rows: 4 });
  }
  const vamp = loftProfile(shoe, w.boot, [
    [.036, .061, .136, .055], [.047, .063, .137, .055], [.067, .061, .130, .052],
    [.085, .057, .113, .043], [.106, .053, .084, .022], [.132, .052, .062, .004],
    [.162, .051, .059, -.002], [.195, .057, .061, -.004], [.225, .055, .057, -.004],
  ], { rows: 32, power: .87, sculpt: (p, a, v) => {
    p.z += .003 * cos(29 * v + 1.8 * sin(a)) * bell((v - .65) / .25);
  } });
  const counter: Surface = (u, v) => vec(...offsetCut(vamp, 1.65 + u * 3, .044 + v * (.061 + .018 * sin(Math.PI * u)), .0025));
  mesh(shoe, surfaceGrid(24, 10, counter), armored ? w.gunmetal : w.leather);
  const toe: Surface = (u, v) => vec(...offsetCut(vamp, (u - .5) * 2.42,
    .042 + v * (.026 + .021 * sin(Math.PI * u)), .0025));
  mesh(shoe, surfaceGrid(22, 9, toe), armored ? w.gunmetal : w.boot);
  cord(shoe, w.thread, Array.from({ length: 11 }, (_, i) => asPoint(toe(i / 10, 1))), .0013);
  loftProfile(shoe, w.leather, [[.197, .055, .061, -.004], [.204, .059, .063, -.004],
    [.22, .058, .06, -.004], [.226, .054, .058, -.004]], { rows: 8 });
  ribbon(shoe, w.rubber, [.092, .112, .144, .180, .212, .23].map(y => offsetCut(vamp, 0, y, .003)),
    t => .023 + .006 * t, .004);
  for (let i = 0; i < 6; i++) {
    const y = .103 + i * .019;
    const left = offsetCut(vamp, -.50, y, .005), right = offsetCut(vamp, .50, y + .007, .005);
    for (const p of [left, right]) oval(shoe, w.gunmetal, p, [.0052, .0048, .003]);
    cord(shoe, w.web, [left, offsetCut(vamp, 0, y + .003, .008), right], .0026);
    if (i < 5) cord(shoe, w.web, [right, offsetCut(vamp, 0, y + .013, .008),
      offsetCut(vamp, -.50, y + .019, .005)], .0021);
  }
}

function lowerBody(rig: THREE.Group, c: CrewMember, w: Wardrobe) {
  const diver = c.id === 'iven';
  loftProfile(rig, w.leather, [[.795, .071, .055, -.01], [.842, .132, .089, -.011],
    [.886, .161, .106, -.011], [.931, .158, .106, -.006], [.985, .138, .091], [1.003, .132, .088]],
  { power: .94 });
  loftProfile(rig, w.web, [[.957, .145, .098], [.961, .149, .101], [.988, .141, .095],
    [.994, .136, .091]], { rows: 9, power: .93 });
  cord(rig, w.alloy, [[-.023, .965, .103], [.022, .965, .103], [.023, .987, .098],
    [-.023, .987, .098]], .0038, true);
  for (const side of [-1, 1]) {
    const leg = group(rig, side * .129, 0, side * .014);
    leg.rotation.y = side * .09;
    boots(leg, w, diver);
    const thigh = loftProfile(leg, w.leather, [
      [.188, .047, .051], [.219, .055, .058], [.239, .061, .060], [.265, .060, .069, -.004],
      [.341, .065, .077, -.014], [.402, .070, .082, -.013], [.475, .063, .069, .001],
      [.517, .067, .077, .010], [.559, .072, .078, .005], [.645, .081, .088, -.001, -side * .008],
      [.745, .090, .101, -.005, -side * .020], [.834, .093, .110, -.009, -side * .036],
      [.890, .084, .103, -.012, -side * .046], [.932, .068, .081, -.010, -side * .050],
    ], { rows: 65, cols: 40, sculpt: (p, a) => {
      const gathers = .010 * bell((p.y - .507) / .056) + .008 * bell((p.y - .269) / .043);
      const waves = sin(112 * p.y + 2.5 * sin(a + side * .8)) + .36 * sin(161 * p.y - 3 * a);
      const fold = gathers * waves + .0035 * sin(6 * a + 8 * p.y) * bell((p.y - .71) / .18);
      p.x += sin(a) * fold;
      p.z += cos(a) * fold;
    } });
    const outseam = Array.from({ length: 20 }, (_, i) => offsetCut(thigh, side * 1.77, .23 + .65 * i / 19, .001));
    cord(leg, w.web, outseam, .0018);
    pocket(leg, thigh, side * 1.22, .59, .657, .126, w.leather, w.web);
    if (c.id === 'vela' || c.id === 'reed' || diver) {
      const strap: Point[] = [[side * .087, .984, .080], [side * .102, .920, .106],
        [side * .123, .817, .121], [side * .158, .720, .109], [side * .185, .757, .074],
        [side * .19, .849, .042]];
      ribbon(rig, w.web, strap, () => .009, .0028);
      const keeper = group(rig, side * .132, .794, .124);
      keeper.rotation.z = side * .26;
      cord(keeper, w.gunmetal, [[-.011, -.008, 0], [.011, -.008, 0],
        [.011, .008, 0], [-.011, .008, 0]], .0022, true);
    }
  }
}

function hand(arm: THREE.Group, side: number, w: Wardrobe, mechanical: boolean, fingerless: boolean) {
  const h = group(arm, side * .073, -.501, .050);
  h.rotation.z = -side * .10;
  h.rotation.y = side * .63;
  const palm = mechanical ? w.titanium : w.glove;
  loftProfile(h, palm, [[-.085, .018, .013, .005], [-.076, .033, .018, .004],
    [-.050, .036, .022], [-.023, .030, .019], [.004, .024, .017]], { power: .83 });
  for (let i = 0; i < 4; i++) {
    const x = side * (.023 - i * .015);
    const length = [.065, .073, .068, .054][i];
    const f = group(h, x, -.073 + (i === 3 ? .004 : 0), .005);
    f.rotation.z = side * (.07 - i * .045);
    const r = .0079 - i * .00035;
    loftProfile(f, mechanical ? w.gunmetal : fingerless ? w.skin : w.glove, [
      [-length, .003, .003, .016], [-length + .005, r * .77, r * .86, .015],
      [-length * .58, r * .87, r, .008], [-length * .45, r, r, .004], [0, r, r],
    ], { cols: 16, rows: 14 });
    loftProfile(f, palm, [[-.028, r * .98, r * 1.04, .003], [-.025, r * 1.11, r * 1.13, .002],
      [-.006, r * 1.12, r * 1.12], [.005, r, r]], { cols: 16, rows: 8 });
    if (mechanical) oval(f, w.alloy, [0, -length * .60, .009], [r, .007, r]);
  }
  const thumb = group(h, -side * .024, -.033, .004);
  thumb.rotation.z = -side * .53;
  loftProfile(thumb, fingerless ? w.skin : palm, [[-.062, .004, .005, .015], [-.056, .008, .009, .015],
    [-.030, .010, .011, .007], [-.017, .012, .013], [0, .012, .011]], { cols: 18, rows: 14 });
  oval(h, palm, [-side * .023, -.042, .003], [.017, .022, .017]);
  if (mechanical) for (let i = 0; i < 3; i++) {
    ribbon(h, w.alloy, [[side * (.020 - i * .018), -.071, -.012], [side * (.018 - i * .016), -.046, -.022],
      [side * (.016 - i * .013), -.013, -.016]], () => .005, .0025, [0, 0, -1]);
  }
}

function sleeve(upper: THREE.Group, side: number, shoulder: number, c: CrewMember, w: Wardrobe) {
  const arm = group(upper, side * shoulder, .386, -.006);
  // The sleeve crown intersects the sloped armhole; the wrist travels forward of the elbow.
  const short = c.id === 'vela', pilot = c.id === 'serein';
  const end = short ? -.337 : -.476;
  const bulk = short || pilot ? 1.1 : c.id === 'mara' ? .87 : 1;
  const sleeveCut = loftProfile(arm, w.shell, [
    [end, .049, .052, short ? .008 : .040, side * .068],
    [end + .027, .058, .059, short ? .006 : .034, side * .068],
    [-.273, .067, .070, -.009, side * .060], [-.215, .067, .075, -.019, side * .054],
    [-.138, .069, .080, -.017, side * .040], [-.070, .073, .082, -.011, side * .023],
    [-.015, .070, .074, -.004, side * .010], [.027, .050, .055, -.004, -side * .009],
    [.045, .023, .028, -.003, -side * .027],
  ], { rows: 54, cols: 36, sculpt: (p, a, v) => {
    const window = bell((p.y + .231) / .108);
    const wave = 133 * p.y + 2.7 * sin(a - side * .6) + .85 * sin(2 * a + p.y * 9);
    const fold = (.0022 * sin(6 * a + v * 4) + window * (.0036 * sin(wave) + .0016 * sin(1.9 * wave)))
      * sin(Math.PI * v);
    p.x += sin(a) * (fold + (bulk - 1) * .038);
    p.z += cos(a) * (fold + (bulk - 1) * .040);
  } });
  const cuff = group(arm, side * .068, end + .001, short ? .009 : .040);
  loftProfile(cuff, short ? w.accent : pilot ? w.web : w.glove, [
    [-.025, .043, .044, .006], [-.019, .051, .050, .005], [-.005, .059, .058],
    [.010, .058, .056], [.018, .052, .052],
  ], { rows: 16, sculpt: (p, a) => {
    p.y += .005 * sin(2 * a + side * .8);
    p.z += .0025 * cos(4 * a + 47 * p.y);
  } });
  if (short) loftProfile(arm, w.skin, [
    [-.515, .023, .018, .050, side * .073], [-.480, .025, .022, .043, side * .073],
    [-.408, .034, .030, .024, side * .070], [-.351, .040, .040, .013, side * .068],
    [-.328, .038, .040, .009, side * .068],
  ]);
  loftProfile(arm, w.glove, [[-.520, .025, .021, .052, side * .073],
    [-.511, .028, .024, .049, side * .073], [-.486, .028, .024, .045, side * .073],
    [-.480, .026, .023, .044, side * .073]], { rows: 8 });
  const angle = side * 1.29;
  cord(arm, w.web, Array.from({ length: 14 }, (_, i) =>
    offsetCut(sleeveCut, angle + side * .21 * i / 13, mix(end + .016, .016, i / 13), .001)), .0015);
  if (pilot) for (const y of [-.14, -.163]) {
    mesh(arm, surfaceGrid(32, 4, (u, v) => vec(...offsetCut(sleeveCut, (u - .5) * TAU, y + v * .010, .002)), true), w.accent);
  }
  hand(arm, side, w, c.id === 'reed', short);
  return arm;
}

function jacket(upper: THREE.Group, c: CrewMember, w: Wardrobe) {
  const courier = c.id === 'vela', coat = c.id === 'reed', diver = c.id === 'iven', pilot = c.id === 'serein';
  const shoulder = diver ? .212 : coat ? .199 : pilot ? .189 : courier ? .176 : .169;
  const hem = coat ? -.175 : pilot ? -.075 : diver ? -.021 : courier ? .051 : .008;
  loftProfile(upper, w.rubber, [[-.027, .133, .089], [.014, .135, .091],
    [.052, .129, .085], [.110, .141, .092], [.190, .148, .102]]);
  const cut = loftProfile(upper, w.shell, [
    [hem, coat ? .182 : .144, coat ? .123 : .101], [hem + .011, coat ? .191 : .153, coat ? .13 : .107],
    [hem + .033, coat ? .192 : .161, coat ? .13 : .111], [.127, coat ? .167 : .152, .106],
    [.209, diver ? .192 : .161, diver ? .134 : .121, .002], [.293, shoulder + .001, .129, .003],
    [.342, shoulder + .013, .115, -.003], [.379, shoulder + .003, .100, -.008],
    [.403, shoulder - .028, .083, -.012], [.426, .091, .068, -.011],
  ], { cols: 56, rows: 55, power: .95, sculpt: (p, a, t) => {
    const drape = sin(7 * a + 3.4 * t + .8 * sin(a - t * 3))
      + .48 * sin(11 * a - 4 * t) + .32 * sin(3 * a + 11 * t);
    let fold = (courier || coat ? .009 : .005) * drape * (.32 + .68 * bell((t - .31) / .48));
    if (diver) fold += .004 * cos(p.y * 177 + 1.7 * cos(2 * a));
    p.x += sin(a) * fold;
    p.z += cos(a) * fold;
    p.y += (courier ? .009 : .004) * cos(3 * a + .4) * bell(t / .24);
  } });
  const collarTop = pilot ? .491 : coat ? .480 : .464;
  if (diver) {
    loftProfile(upper, w.gunmetal, [[.400, .121, .099, -.006], [.408, .139, .115, -.006],
      [.435, .139, .116, -.006], [.448, .128, .107, -.006]]);
    loftProfile(upper, w.accent, [[.422, .138, .115, -.006], [.428, .146, .122, -.006],
      [.441, .146, .122, -.006], [.453, .132, .111, -.006]], { rows: 10 });
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * TAU;
      oval(upper, w.alloy, [.143 * sin(a), .435, .119 * cos(a) - .006], [.0045, .005, .0045]);
    }
  } else {
    const collarCut = loftProfile(upper, w.shell, [[.377, .117, .087, -.006],
      [.400, .113, .096, -.002], [.431, .102, .092], [collarTop, .099, .085]],
    { cols: 44, rows: 15, sculpt: (p, a, t) => {
      p.y -= t * (.016 * cos(a - .23) + .006 * cos(2 * a));
      p.z += .004 * sin(3 * a) * t;
    } });
    cord(upper, w.web, Array.from({ length: 24 }, (_, i) => asPoint(collarCut(i / 24 * TAU, collarTop))), .0025, true);
  }
  const frontPath = (angle: number, gap: number) => Array.from({ length: 18 }, (_, i) =>
    offsetCut(cut, angle + .055 * i / 17, mix(hem + .003, .417, i / 17), gap));
  ribbon(upper, diver ? w.web : w.shell, frontPath(-.055, .004), t => .013 + .009 * (1 - t), .004);
  cord(upper, w.gunmetal, frontPath(.092, .005), .0024);
  const slider = group(upper, ...offsetCut(cut, .134, .335, .009));
  cord(slider, w.alloy, [[0, .008, 0], [.004, -.001, .006], [.003, -.019, .008],
    [-.003, -.019, .008], [-.003, -.002, .004]], .0018, true);
  for (const s of [-1, 1]) {
    const seam: Point[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      seam.push(offsetCut(cut, s * mix(.46, 1.39, t), mix(.413, .284, t), .002));
    }
    cord(upper, w.web, seam, .0021);
    if (courier) {
      cord(upper, w.thread, [.081, .113, .151, .184].map(y =>
        offsetCut(cut, s * (.62 + (y - .081) * 1.8), y, .002)), .0018);
      oval(upper, w.gunmetal, offsetCut(cut, s * .55, hem + .015, .002), [.004, .004, .002]);
    }
    if (diver || coat || pilot) {
      const strap = Array.from({ length: 17 }, (_, i) => {
        const t = i / 16;
        return offsetCut(cut, s * (.63 + .22 * cos(t * Math.PI)), mix(hem + .026, .398, t), .009);
      });
      ribbon(upper, w.web, strap, () => diver ? .018 : .012, .0035);
    }
    if (coat || pilot) pocket(upper, cut, s * .69, .29, hem + .034, .083, w.shell, w.web);
  }
  if (pilot) {
    mesh(upper, surfaceGrid(52, 5, (u, v) => {
      const a = (u - .5) * TAU;
      return vec(...offsetCut(cut, a, .245 + .012 * cos(2 * a) + .012 * v, .003));
    }, true), w.accent);
  }
  if (c.id === 'mara') {
    pocket(upper, cut, -.64, .30, .211, .089, w.web, w.gunmetal);
    const radio = group(upper, ...offsetCut(cut, -.56, .285, .014));
    radio.rotation.y = -.42;
    loftProfile(radio, w.rubber, [[-.044, .031, .010], [-.039, .035, .014], [.027, .035, .014],
      [.033, .029, .010]], { power: .40, cols: 20, rows: 12 });
    cord(radio, w.gunmetal, [[.019, .028, 0], [.021, .051, -.002], [.022, .064, -.004]], .0024);
    for (let i = 0; i < 5; i++) {
      cord(radio, i < 3 ? w.led : w.amber, [[-.024 + i * .010, .013, .014],
        [-.020 + i * .010, .013, .014]], .0018);
    }
  }
  if (diver) {
    const gauge = group(upper, ...offsetCut(cut, -.49, .278, .017));
    gauge.rotation.y = -.37;
    oval(gauge, w.accent, [0, 0, 0], [.043, .043, .015]);
    oval(gauge, w.rubber, [0, 0, .012], [.036, .036, .006]);
    for (let i = 0; i < 9; i++) {
      const a = -.78 * Math.PI + i * .19 * Math.PI;
      cord(gauge, w.alloy, [[.026 * sin(a), .026 * cos(a), .017], [.030 * sin(a), .030 * cos(a), .017]], .0014);
    }
    cord(gauge, w.accent, [[-.006, -.005, .019], [0, 0, .020], [.016, .014, .018]], .002);
  }
  return [sleeve(upper, 1, shoulder, c, w), sleeve(upper, -1, shoulder, c, w)];
}

function humanFace(head: THREE.Group, c: CrewMember, w: Wardrobe) {
  const jaw = c.id === 'iven' ? 1.12 : c.id === 'mara' ? .94 : 1;
  const stations: Station[] = [
    [.066, .009, .016, .045], [.074, .032 * jaw, .045, .028], [.089, .047 * jaw, .065, .011],
    [.111, .060 * jaw, .078, .001], [.137, .072, .088, -.002], [.157, .080, .093, -.006],
    [.178, .082, .095, -.008], [.203, .084, .099, -.012], [.232, .084, .096, -.013],
    [.257, .076, .086, -.014], [.277, .060, .069, -.013], [.290, .037, .044, -.013], [.296, .002, .003, -.012],
  ];
  const anatomy: Sculpt = (p, a) => {
    if (cos(a) <= 0) return;
    const x = abs(p.x), y = p.y;
    const field = (cx: number, cy: number, sx: number, sy: number) => bell((x - cx) / sx) * bell((y - cy) / sy);
    const lids = -.012 * field(.034, .174, .024, .012) + .008 * field(.033, .192, .032, .009);
    const cheek = .009 * field(.048, .152, .022, .016) - .004 * field(.051, .123, .020, .020);
    const nose = .018 * field(0, .161, .010, .037) + .026 * field(0, .139, .012, .011)
      + .012 * field(.012, .135, .0058, .006) - .005 * field(.009, .132, .003, .0028);
    const mouth = .006 * field(.006, .112, .029, .015) - .002 * field(0, .123, .0035, .008)
      + .006 * field(0, .086, .023, .009);
    p.z += (lids + cheek + nose + mouth) * Math.min(1, 2.1 * cos(a));
  };
  const face = loftProfile(head, w.skin, stations, { cols: 112, rows: 96, power: .89, sculpt: anatomy });
  const depth = (x: number, y: number) => {
    const rx = face(Math.PI / 2, y).x;
    return face(Math.asin(Math.sign(x) * pow(Math.min(abs(x) / rx, 1), 1 / .89)), y).z;
  };
  for (const s of [-1, 1]) {
    const ear = group(head, s * .079, .153, -.008);
    ear.rotation.z = -s * .14;
    oval(ear, w.skin, [0, 0, 0], [.013, .024, .014]);
    oval(ear, w.lips, [s * .0105, .001, .001], [.003, .014, .008]);
    cord(ear, w.skin, [[s * .009, -.014, .005], [s * .013, .001, .008], [s * .012, .014, .007],
      [s * .009, .017, -.003], [s * .011, .005, -.008]], .0026);

    const lid = (u: number, v: number) => {
      const x = s * .035 + (u - .5) * .034;
      const arch = pow(Math.max(0, sin(Math.PI * u)), .86);
      const y = .174 + s * (u - .5) * .003 + mix(-.0041, .0057, v) * arch;
      return vec(x, y, depth(x, y) + .0018 + .0033 * arch * sin(Math.PI * v));
    };
    const eyeball = surfaceGrid(42, 14, lid);
    const colors: number[] = [];
    const white = new THREE.Color('#ded6c9'), iris = new THREE.Color('#645747'), dark = new THREE.Color('#211e1d');
    const tint = new THREE.Color();
    const pos = eyeball.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const dx = pos.getX(i) - s * .035, dy = pos.getY(i) - .175;
      const radius = Math.hypot(dx, dy);
      tint.copy(white);
      if (radius < .0061) tint.copy(iris).lerp(dark, radius < .0027 || radius > .0054 ? .96 : .23);
      if (Math.hypot(dx + .0016, dy - .0014) < .0011) tint.copy(white);
      colors.push(tint.r, tint.g, tint.b);
    }
    w.sclera.vertexColors = true;
    eyeball.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    mesh(head, eyeball, w.sclera);
    for (const v of [0, 1]) {
      cord(head, v ? w.crease : w.skin, Array.from({ length: 11 }, (_, i) => asPoint(lid(i / 10, v))),
        v ? .00135 : .00105);
    }
    const brow = [.014, .024, .039, .050, .058].map((x, i): Point => {
      const y = [.188, .192, .195, .1935, .190][i];
      return [s * x, y, depth(s * x, y) + .0015];
    });
    ribbon(head, c.id === 'vela' ? w.thread : w.hair, brow, t => .0007 + .0024 * sin(Math.PI * pow(t, .68)), .0014);
    const nostril = oval(head, w.crease, [s * .0103, .132, depth(s * .0103, .132) + .0003], [.0030, .00125, .0008]);
    nostril.rotation.z = s * .23;
  }
  const lip = (u: number, v: number, upper: boolean) => {
    const q = 2 * u - 1, x = q * .024;
    const seam = .111 + .0009 * q * q - .0007 * cos(Math.PI * q);
    const shape = Math.max(0, 1 - q * q);
    const high = shape * (.0039 + .0022 * bell((abs(q) - .31) / .20));
    const y = upper ? seam + .00065 + high * v : seam - .00045 - shape * .0050 * (1 - v);
    return vec(x, y, depth(x, y) + shape * (.0018 + .0030 * sin(Math.PI * v)));
  };
  for (const upper of [false, true]) mesh(head, surfaceGrid(30, 8, (u, v) => lip(u, v, upper)), w.lips);
  cord(head, w.crease, Array.from({ length: 9 }, (_, i) => {
    const p = lip(i / 8, 0, true); p.y -= .0006; return asPoint(p);
  }), .00065);
  return face;
}

function coiffure(head: THREE.Group, c: CrewMember, w: Wardrobe) {
  const bob = c.id === 'vela' || c.id === 'mara', asymmetric = c.id === 'mara';
  const scalp: Surface = (u, v) => {
    const a = (u - .5) * TAU, front = Math.max(0, cos(a));
    const hairline = bob ? 2.53 - 1.20 * pow(front, 3.3) + (asymmetric ? .25 * sin(a) : 0)
      : 1.99 - .65 * pow(front, 1.8);
    const phi = mix(hairline, .012, v);
    const grain = .0013 * cos(28 * a + 1.6 * phi) * sin(phi);
    const fall = bob ? .006 * bell((phi - 2.05) / .49) : 0;
    return vec((.090 + grain + fall) * sin(phi) * sin(a),
      .178 + .124 * cos(phi), -.012 + (.106 + grain) * sin(phi) * cos(a));
  };
  mesh(head, surfaceGrid(80, 32, scalp, true, true), w.hair);
  for (let i = 0; i < (bob ? 28 : 20); i++) {
    const u = (i + .45) / (bob ? 28 : 20);
    // Shingled side and back locks continue the skull curvature into the hem.
    const points = [.83, .63, .40, .20, .02].map(v => {
      const p = scalp(u + .028 * v, v);
      const a = (u - .5) * TAU;
      p.x += .0018 * sin(a); p.z += .0018 * cos(a);
      return asPoint(p);
    });
    const a = (u - .5) * TAU;
    ribbon(head, i % 4 === 0 ? w.strand : w.hair, points,
      t => .0006 + (bob ? .0072 : .0042) * pow(sin(Math.PI * t), .70), .0019, [sin(a), .16, cos(a)]);
  }
  if (!bob) return;
  for (const s of [-1, 1]) {
    const long = asymmetric ? (s === 1 ? .017 : -.035) : 0;
    for (let i = 0; i < 4; i++) {
      const k = i / 3;
      const pts: Point[] = [[s * (.039 + .012 * k), .276, .042 - .023 * k],
        [s * (.069 + .013 * k), .239, .056 - .030 * k], [s * (.080 + .009 * k), .188, .043 - .031 * k],
        [s * (.082 + .011 * k), .131, .043 - .034 * k], [s * (.077 + .015 * k), .079 - long + .013 * k, .051 - .040 * k]];
      ribbon(head, i % 3 ? w.hair : w.strand, pts, t => .0006 + .011 * pow(sin(Math.PI * t), .63),
        .0031, [s * .68, .03, .74]);
    }
    for (let i = 0; i < 5; i++) {
      const k = i / 4, endX = s * (.010 + .063 * k);
      const length = asymmetric && s === 1 ? .020 : 0;
      const pts: Point[] = [[-.025 + s * .008 * k, .289 - k * .005, .033 + k * .006],
        [mix(-.024, endX, .35), .265 - .007 * k, .069 + .005 * (1 - k)],
        [mix(-.024, endX, .75), .235 - .008 * k, .088 - .023 * k * k],
        [endX, .202 - .012 * k - length * k + .003 * cos(i * 2), .091 - .034 * k * k]];
      ribbon(head, i === 3 ? w.strand : w.hair, pts,
        t => .0004 + .0098 * pow(sin(Math.PI * t), .65), .0027);
    }
  }
}

function hoodAndShades(head: THREE.Group, w: Wardrobe) {
  const crown = profileSampler([
    [-.011, .106, .091, -.017], [.021, .121, .106, -.015], [.065, .137, .121, -.017],
    [.103, .132, .126, -.020], [.159, .119, .125, -.019], [.218, .111, .124, -.014],
    [.261, .102, .117, -.010], [.292, .085, .099, -.009], [.309, .065, .078, -.011],
    [.322, .040, .047, -.015], [.327, .001, .002, -.016],
  ]);
  const hood: Surface = (u, v) => {
    const y = mix(-.011, .327, v);
    const opening = .63 + .46 * bell((y - .15) / .11) - .55 * bell((y - .303) / .036);
    const a = mix(opening, TAU - opening, u);
    const p = crown(a, y);
    const fold = (.003 + .006 * bell((y - .048) / .081)) * (sin(5 * a + v * 4) + .53 * sin(8 * a - 6 * v));
    p.x += sin(a) * fold * sin(Math.PI * v);
    p.z += cos(a) * fold * sin(Math.PI * v);
    // The brim runs forward over the hairline before returning to the crown.
    p.z += .027 * pow(Math.max(0, cos(a)), 3) * bell((y - .285) / .038);
    return p;
  };
  mesh(head, surfaceGrid(54, 44, hood), w.hood);
  for (const side of [0, 1]) {
    const binding: Surface = (u, v) => {
      const p = hood(side, v);
      p.x *= 1 - .105 * u;
      p.y -= .003 * u;
      p.z -= .013 * u;
      return p;
    };
    mesh(head, surfaceGrid(6, 44, binding), w.lining);
    cord(head, w.web, Array.from({ length: 30 }, (_, i) => asPoint(hood(side, i / 29))), .0028);
    const s = side ? -1 : 1;
    const pts: Point[] = [[s * .092, .041, .071], [s * .108, .007, .086],
      [s * .115, -.027, .090], [s * .122, -.045, .093]];
    cord(head, w.web, pts, .0019);
    cord(head, w.alloy, [pts[3], [s * .125, -.054, .095]], .0026);
  }
  for (const s of [-1, 1]) {
    const lens = group(head, s * .038, .176, .098);
    lens.rotation.set(-.045, s * .30, s * .115);
    oval(lens, w.lens, [0, 0, .001], [.0344, .0213, .0058]);
    const rim = Array.from({ length: 24 }, (_, i): Point => {
      const a = i / 24 * TAU;
      return [.0347 * cos(a), .0215 * sin(a), .0016];
    });
    cord(lens, w.gunmetal, rim, .00165, true);
    cord(head, w.alloy, [[s * .071, .180, .087], [s * .079, .183, .071],
      [s * .084, .177, .023], [s * .083, .164, -.003]], .00165);
    oval(head, w.lining, [s * .014, .169, .099], [.0025, .0049, .0024]);
  }
  cord(head, w.alloy, [[-.008, .178, .109], [-.004, .182, .111], [.004, .182, .111], [.008, .178, .109]], .0017);
}

// Eight machined corners, a raked face and opposed bevels around the optical cavity.
function wedge(head: THREE.Group, w: Wardrobe) {
  type Plate = [number, number, number, number, number]; // y, half width, front, rear, rake
  const armor = (mat: THREE.Material, rings: Plate[]) => {
    const ring = ([y, x, f, b, slope]: Plate) => [
      [-x * .76, f], [x * .76, f], [x, f - .029], [x * .91, b + .022],
      [x * .65, b], [-x * .65, b], [-x * .91, b + .022], [-x, f - .029],
    ].map(([xx, z]) => vec(xx, y + slope * z, z));
    const sections = rings.map(ring);
    const ends = [sections[0], sections[sections.length - 1]];
    for (let i = 0; i < 8; i++) {
      mesh(head, surfaceGrid(1, sections.length - 1, (u, v) => {
        const row = sections[Math.round(v * (sections.length - 1))];
        return row[u === 0 ? i : (i + 1) % 8];
      }), mat);
    }
    for (let j = 0; j < 2; j++) {
      const row = ends[j];
      const ctr = row.reduce((sum, p) => sum.add(p), vec(0, 0, 0)).divideScalar(8);
      mesh(head, surfaceGrid(8, 1, (u, v) => (v !== j ? row[Math.round(u * 8) % 8] : ctr)), mat);
    }
  };
  for (const s of [-1, 1]) {
    cord(head, w.gunmetal, [[s * .041, -.008, -.018], [s * .046, .065, -.011], [s * .061, .109, -.024]], .012);
    cord(head, w.alloy, [[s * .039, .005, .019], [s * .047, .049, .022], [s * .057, .095, .030]], .0068);
  }
  armor(w.gunmetal, [[.074, .057, .057, -.074, -.10], [.086, .073, .089, -.093, -.10],
    [.149, .098, .115, -.099, -.12], [.158, .096, .112, -.098, -.12]]);
  armor(w.rubber, [[.153, .092, .105, -.093, -.12], [.198, .096, .115, -.096, -.14]]);
  armor(w.titanium, [[.193, .102, .130, -.108, -.14], [.202, .111, .142, -.112, -.15],
    [.235, .110, .145, -.111, -.23], [.275, .094, .096, -.103, -.25], [.282, .082, .080, -.094, -.25]]);
  for (let i = 0; i < 12; i++) {
    const x = (i - 5.5) * .011;
    cord(head, w.led, [[x - .0037, .154, .111], [x + .0037, .154, .111]], i < 8 ? .0026 : .0016);
  }
  for (const s of [-1, 1]) {
    cord(head, w.alloy, [[s * .086, .221, .119], [s * .105, .231, .087],
      [s * .093, .267, -.071]], .0024);
    for (let i = 0; i < 3; i++) {
      cord(head, w.rubber, [[s * .099, .110 + i * .007, .074], [s * .098, .116 + i * .007, .021]], .0024);
    }
  }
  cord(head, w.gunmetal, [[-.085, .238, -.071], [-.098, .282, -.083], [-.102, .322, -.089]], .0034);
}

function headgear(head: THREE.Group, c: CrewMember, w: Wardrobe) {
  if (c.id === 'reed') { wedge(head, w); return; }
  loftProfile(head, w.skin, [[-.034, .056, .051, -.012], [.016, .052, .048, -.014],
    [.072, .043, .043, -.015], [.117, .053, .047, -.013]]);
  const face = humanFace(head, c, w);
  coiffure(head, c, w);
  if (c.id === 'vela') hoodAndShades(head, w);
  if (c.id === 'mara') {
    cord(head, w.gunmetal, [[-.087, .161, -.006], [-.084, .230, -.018], [-.060, .273, -.017],
      [0, .303, -.015], [.066, .269, -.018], [.088, .213, -.012], [.087, .164, -.007]], .0052);
    for (const s of [-1, 1]) {
      oval(head, w.rubber, [s * .091, .162, -.007], [.015, .034, .029]);
      oval(head, w.gunmetal, [s * .102, .162, -.007], [.008, .025, .022]);
      const arc = Array.from({ length: 11 }, (_, i): Point => {
        const a = -.7 + i / 10 * 4.8;
        return [s * .109, .162 + .017 * cos(a), -.007 + .014 * sin(a)];
      });
      cord(head, w.led, arc, .0023);
    }
    cord(head, w.gunmetal, [[-.099, .149, .004], [-.093, .128, .043],
      [-.069, .110, .082], [-.039, .109, .087]], .0024);
    oval(head, w.rubber, [-.035, .109, .088], [.010, .0044, .0042]);
  }
  if (c.id === 'serein') {
    const shell: Surface = (u, v) => {
      const a = (u - .5) * TAU, front = Math.max(0, cos(a));
      const phi = mix(2.19 - .91 * front, .012, v);
      return vec(.106 * sin(phi) * sin(a), .187 + .128 * cos(phi), -.013 + .122 * sin(phi) * cos(a));
    };
    mesh(head, surfaceGrid(54, 25, shell, true, true), w.shell);
    const shield: Surface = (u, v) => {
      const a = (u - .5) * 2.86;
      const y = mix(.127 + .030 * (1 - cos(a)), .223 + .006 * cos(a), v);
      const d = .120 + .006 * sin(Math.PI * v);
      return vec(.105 * sin(a), y, -.003 + d * cos(a));
    };
    mesh(head, surfaceGrid(48, 18, shield), w.lens);
    for (const v of [0, 1]) cord(head, v ? w.gunmetal : w.alloy,
      Array.from({ length: 18 }, (_, i) => asPoint(shield(i / 17, v))), v ? .0042 : .0021);
    for (const s of [-1, 1]) oval(head, w.gunmetal, [s * .102, .185, .011], [.010, .018, .017]);
  }
  if (c.id === 'iven') {
    const beard: Surface = (u, v) => {
      const a = (u - .5) * 3.46;
      const limit = .096 + .052 * pow(abs(a) / 1.73, 1.6);
      const y = mix(.069 + .039 * (1 - cos(a)), limit, v);
      return vec(...offsetCut(face, a, y, .0015 + .0019 * sin(Math.PI * v)));
    };
    mesh(head, surfaceGrid(54, 20, beard), w.hair);
  }
}

// Batch rigid details within each moving joint. Keep a sparse set of the actual
// garment isoparametric curves for the scan, rather than drawing every triangle.
function batchJoint(joint: THREE.Group, scan: THREE.Group, wire: THREE.LineBasicMaterial, pivots: Set<THREE.Object3D>) {
  const materials = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const lines: number[] = [];
  function collect(o: THREE.Object3D, parentMatrix: THREE.Matrix4) {
    if (pivots.has(o)) return;
    o.updateMatrix();
    const matrix = parentMatrix.clone().multiply(o.matrix);
    if (o instanceof THREE.Mesh) {
      const geo = o.geometry as THREE.BufferGeometry;
      geo.applyMatrix4(matrix);
      const grid = geo.userData.grid;
      if (grid && grid.cols >= 24 && grid.rows >= 12) {
        geo.computeBoundingBox();
        const size = geo.boundingBox!.getSize(new THREE.Vector3());
        if (size.y > .14 || size.x > .17) {
          const pos = geo.getAttribute('position'), stride = grid.cols + 1;
          const segment = (a: number, b: number) => {
            lines.push(pos.getX(a), pos.getY(a), pos.getZ(a), pos.getX(b), pos.getY(b), pos.getZ(b));
          };
          for (let j = 0; j <= grid.rows; j += Math.max(1, Math.round(grid.rows / 8))) {
            for (let i = 0; i < grid.cols; i++) segment(j * stride + i, j * stride + i + 1);
          }
          for (let i = 0; i < grid.cols; i += Math.max(1, Math.round(grid.cols / 12))) {
            for (let j = 0; j < grid.rows; j++) segment(j * stride + i, (j + 1) * stride + i);
          }
        }
      }
      const bucket = materials.get(o.material) ?? [];
      bucket.push(geo);
      materials.set(o.material, bucket);
    }
    for (const child of o.children) collect(child, matrix);
  }
  const identity = new THREE.Matrix4();
  for (const child of [...joint.children]) {
    if (pivots.has(child)) continue;
    collect(child, identity);
    joint.remove(child);
  }
  for (const [mat, geometries] of materials) {
    if (geometries.length === 1) mesh(joint, geometries[0], mat);
    else {
      const merged = mergeGeometries(geometries)!;
      mesh(joint, merged, mat);
      for (const g of geometries) g.dispose();
    }
  }
  const net = new THREE.BufferGeometry();
  net.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
  scan.add(new THREE.LineSegments(net, wire));
}

export function buildProceduralCrewActor(crew: CrewMember): CharacterActor {
  const root = new THREE.Group(), bodyRig = group(root);
  const w = wardrobe(crew);
  const upperBody = group(bodyRig, 0, .985, 0);
  lowerBody(bodyRig, crew, w);
  const [leftArm, rightArm] = jacket(upperBody, crew, w);
  const headPivot = group(upperBody, 0, .425, .003);
  headgear(headPivot, crew, w);
  // Use each design's highest point, including the hood/antenna, for roster height.
  const height = new THREE.Box3().setFromObject(bodyRig, true).max.y;
  bodyRig.scale.setScalar(crew.height / height);
  bodyRig.name = crew.name;
  const contactMat = new THREE.MeshBasicMaterial({
    map: sharedSurfaces!.contact, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
  });
  const contacts = group(root);
  contacts.scale.copy(bodyRig.scale);
  for (const s of [-1, 1]) {
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(.247, .405), contactMat);
    shadow.rotation.order = 'YXZ';
    shadow.rotation.set(-Math.PI / 2, s * .09, 0);
    shadow.position.set(s * .133, .00025, .048 + s * .014);
    contacts.add(shadow);
  }

  const scanWireframe = group(root);
  scanWireframe.scale.copy(bodyRig.scale);
  scanWireframe.visible = false;
  const wire = new THREE.LineBasicMaterial({ color: '#a9edff', transparent: true, depthWrite: false, opacity: 0 });
  const upperScan = group(scanWireframe);
  const pairs = [[bodyRig, scanWireframe], [upperBody, upperScan], [headPivot, group(upperScan)],
    [leftArm, group(upperScan)], [rightArm, group(upperScan)]];
  const pivots = new Set<THREE.Object3D>(pairs.map(([joint]) => joint));
  for (const [joint, scan] of pairs) batchJoint(joint, scan, wire, pivots);
  const ringMat = new THREE.MeshBasicMaterial({ color: '#78dbee', transparent: true, depthWrite: false, opacity: 0 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(.365, .0028, 8, 64), ringMat);
  ring.rotation.x = -Math.PI / 2;
  scanWireframe.add(ring);
  let scanProgress = 1;
  function updateIdle(time: number, dt: number) {
    const breath = sin(time * 1.56);
    upperBody.position.y = .985 + .0025 * breath;
    upperBody.scale.z = 1 + .008 * breath;
    upperBody.rotation.set(.006 * breath, .018 * sin(time * .52), .009 * sin(time * .74));
    headPivot.rotation.set(-.012 + .012 * sin(time * .89), -.042 + .047 * sin(time * .62), .012 * sin(time * .48));
    leftArm.rotation.set(-.025 + .009 * breath, .026, .022 + .010 * breath);
    rightArm.rotation.set(.014 - .008 * breath, -.014, -.029 - .009 * breath);
    if (scanProgress >= 1) return;
    scanProgress = Math.min(1, scanProgress + Math.max(dt, 0) * 2.1);
    const pulse = sin(Math.PI * scanProgress);
    wire.opacity = .55 * pulse;
    ringMat.opacity = .85 * pulse;
    ring.position.y = .004 + scanProgress * height;
    scanWireframe.visible = scanProgress < 1;
    for (const [joint, scan] of pairs) {
      scan.position.copy(joint.position);
      scan.quaternion.copy(joint.quaternion);
      scan.scale.copy(joint.scale);
    }
  }
  updateIdle(0, 0);
  return {
    root, bodyRig, upperBody, headPivot, leftArm, rightArm, scanWireframe, updateIdle,
    triggerScanSwap() {
      scanProgress = 0;
      scanWireframe.visible = true;
      wire.opacity = ringMat.opacity = 0;
      ring.position.y = .004;
    },
    dispose() {
      root.traverse(o => { if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) o.geometry.dispose(); });
      for (const mat of Object.values(w)) mat.dispose();
      contactMat.dispose();
      wire.dispose();
      ringMat.dispose();
    },
  };
}

/** Vector studio studies stay sharp at both register and radio-avatar sizes. */
export function makeCrewPortraitDataUrl(crew: CrewMember): string {
  const color = (value: string, exposure = 1) => '#' + new THREE.Color(value).multiplyScalar(exposure).getHexString();
  const shell = color(crew.jacketColor), accent = color(crew.accentColor), hair = color(crew.hairColor);
  const skin = color(crew.skinColor), bg = color(crew.avatarBg);
  const gradient = (id: string, stops: string[]) =>
    `<linearGradient id="${id}" x2="1" y2=".38" gradientUnits="objectBoundingBox">${stops.map((s, i) =>
      `<stop offset="${i / (stops.length - 1)}" stop-color="${s}"/>`).join('')}</linearGradient>`;
  const p = (d: string, fill: string, stroke = 'none', width = 1) =>
    `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"/>`;
  const line = (d: string, stroke: string, width = 1) => p(d, 'none', stroke, width);
  const ellipse = (cx: number, cy: number, rx: number, ry: number, fill: string) =>
    `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}"/>`;
  const defs = gradient('bg', [color(crew.avatarBg, 1.8), bg, '#161d23'])
    + gradient('j', [color(shell, 1.65), shell, color(shell, .38), color(shell, .9)])
    + gradient('skin', [color(skin, 1.3), skin, color(skin, .58), color(skin, .36)])
    + gradient('hair', [color(hair, .69), color(hair, 1.33), hair, color(hair, .43)])
    + gradient('ti', ['#c2c9c7', '#848c90', '#444a50', '#71787b'])
    + gradient('glass', ['#fa514b', '#a91b39', '#660f26'])
    + gradient('hood', ['#6a7075', '#30343a', '#202327', '#525257']);
  const vela = crew.headStyle === 'hood_shades', reed = crew.headStyle === 'mech_wedge';
  const mara = crew.headStyle === 'comms_bob', pilot = crew.headStyle === 'storm_visor';
  const diver = crew.headStyle === 'diver_collar';
  let art = p('M0 119Q24 91 48 87L77 82Q101 88 128 108V128H0Z', 'url(#j)');
  art += p('M4 128L22 102 38 94 28 108 19 128ZM87 91Q114 99 128 114V128H107Z', color(shell, .53));
  art += line('M2 118Q21 98 41 93M82 88Q103 90 122 105', color(shell, 1.9), 1.5);
  if (reed) {
    art += p('M49 91L47 70 79 63 84 88 72 99Z', '#242a2c');
    art += line('M53 86L54 72M62 89L64 73M74 85L76 69', '#a3a6a3', 3.4);
    art += p('M26 49L37 31 75 20 98 32 95 54 79 72 49 80 33 68Z', '#343a3c');
    art += p('M24 50L34 28 76 14 99 28 101 39 79 53 39 61Z', 'url(#ti)');
    art += p('M34 28L76 14 94 23 71 26 28 46Z', '#b6bcba');
    art += p('M70 30L96 22 100 38 79 52 71 52Z', '#676f73');
    art += p('M28 54L44 59 77 51 71 65 45 72 31 66Z', '#131c20');
    art += line('M33 60L44 64 69 57', '#ffbd67', 2.6);
    art += line('M49 68L61 65M84 55L92 50M81 60L90 55', '#838b8e', 1.3);
    art += line('M90 29L95 11', '#9ba9a7', 2);
  } else {
    if (vela) {
      art += p('M29 92Q20 79 26 52Q29 19 52 13Q74 8 87 24Q94 38 98 62L105 86 82 101Z', 'url(#hood)');
      art += line('M26 71Q25 25 49 16Q65 9 78 18', '#a5a9a9', 1.8);
      art += p('M31 84Q30 40 49 23Q73 13 84 41L93 85 78 94Z', '#252328');
    }
    art += p('M48 65L71 58 76 82 86 89Q74 103 45 93L52 84Z', 'url(#skin)');
    art += p('M47 65L73 58 73 72 53 85 51 78Z', color(skin, .46));
    art += p('M34 43Q38 25 55 24Q78 22 82 41L80 56Q75 68 60 78Q53 82 46 78L39 70 36 63 32 58 36 51Z', 'url(#skin)');
    art += p('M70 52Q65 53 58 60L52 63 59 65 69 58Z', color(skin, .76));
    art += p('M45 53L40 62 43 64 48 62 44 62Z', color(skin, .55));
    art += line('M37 48Q41 45 45 48M52 47Q59 42 66 45', '#4d3936', 1.75);
    art += p('M36 52Q40 49 44 52Q39 54 36 52ZM52 51Q59 47 65 49Q61 54 53 53Z', '#bcb2a5');
    art += ellipse(40, 51.8, 1.5, 1.35, '#292629') + ellipse(58, 50.8, 1.85, 1.6, '#282629');
    art += line('M35.8 52Q40 49 44 51.7M52 51Q58 47.7 65 49', '#332c2b', 1.2);
    art += p('M40.5 69Q45 66 47 67L49 66.6 54.5 67.6Q49 73.6 43 71Z', '#9e6861');
    art += line('M41 69Q47 69.8 54 67.8', '#573c3b', .9);
    if (diver) {
      art += p('M35 47Q30 33 43 23Q65 13 78 27Q88 36 78 58L72 60 73 40Q55 30 37 43Z', 'url(#hair)');
      art += p('M39 66Q44 71 49 72Q60 72 69 58L75 51 72 67Q62 83 51 80Q43 77 39 70Z', hair);
      art += line('M49 76Q58 76 67 65', color(hair, 1.65), 1.5);
    } else {
      art += p(mara
        ? 'M28 67Q25 48 32 30Q42 14 65 18Q89 20 89 49L86 75 94 89Q81 89 72 80L72 46Q57 39 57 29Q46 49 29 58Z'
        : 'M31 65Q28 39 38 27Q52 13 69 21Q89 27 86 55L85 83 78 92Q80 66 73 44Q62 38 58 29L63 44Q49 37 48 30L46 43 43 38 36 50 35 69 30 83Z', 'url(#hair)');
      art += line(mara ? 'M32 43Q41 23 57 22M77 34Q85 51 81 73'
        : 'M34 43Q38 27 50 23M56 22Q64 28 68 40M75 41Q83 60 79 85', color(hair, 1.66), 1.1);
    }
    if (vela) {
      art += p('M32 50Q35 44 45 46Q50 48 45 54Q39 60 34 55ZM50 47Q55 41 67 43Q71 47 65 53Q57 59 52 53Z',
        'url(#glass)', '#ac7770', 1.3);
      art += line('M46 48Q49 46 51 48M68 45L76 41', '#cbb8a4', 1.6);
      art += line('M34 49Q39 46 43 47M53 46Q59 43 64 44', '#f29484', 1.0);
    } else if (mara) {
      art += line('M39 26Q75 7 84 46', '#83888c', 2.6);
      art += ellipse(79, 54, 8, 11, '#22272c') + ellipse(80, 54, 5.3, 7.2, '#4c565b');
      art += line('M81 49Q88 54 80 60', accent, 2.2);
      art += line('M77 60Q70 70 55 70', '#414a4c', 1.8) + ellipse(54, 70, 3, 1.6, '#15191d');
    } else if (pilot) {
      art += p('M29 42Q27 18 54 13Q82 9 90 34L85 49 74 45 66 35 37 42Z', 'url(#j)', '#6e624a');
      art += p('M32 42L75 35 85 40 79 57Q53 66 31 58Z', '#99cbd2', '#e0e9e0', 1.4).replace('<path ', '<path fill-opacity=".41" ');
      art += line('M39 43L53 40M42 47L63 42', '#e1eeee', 1.3);
      art += ellipse(81, 45, 4.6, 5.2, '#444a4b');
    }
  }
  art += p('M31 86L47 90 58 94 77 85 89 80 87 96 65 108 39 101Z', 'url(#j)', color(shell, .58), 1.2);
  art += line('M32 86Q47 96 58 95L88 81M64 106L57 128', diver ? accent : color(shell, 1.8), diver ? 3.8 : 1.4);
  art += line('M36 103L26 123M87 96L103 116', color(shell, .46), 2);
  if (vela) art += line('M32 77Q35 91 30 103M88 74Q91 88 84 98', '#5f6062', 1.6);
  if (reed || pilot || diver) art += line('M30 100L19 127M89 92L106 126', '#282e30', 5);
  if (pilot) art += line('M7 116L22 108M107 105L121 113', '#d4dedb', 3);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="0 0 128 128"><defs>${defs}</defs><rect width="128" height="128" fill="url(#bg)"/>${art}</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

/**
 * Supports optional Tripo 3D rigged GLB drop-in per MengTo's `image-to-3d-character` skill!
 * Automatically normalizes height to ~1.74m, grounds sole bounds at y = 0, and plays idle clip.
 */
export async function loadCustomGlbActor(url: string, targetH = 1.74): Promise<{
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
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial) {
          m.envMapIntensity = 1.18;
          for (const t of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap]) {
            if (t) t.anisotropy = 8;
          }
          m.needsUpdate = true;
        }
      }
    }
  });
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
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
