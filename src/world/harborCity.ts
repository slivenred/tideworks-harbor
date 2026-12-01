import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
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
  ctx.fillText(label, 24, 34, 218);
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
  // The lip crosses the top-face UVs at .25 and .75; leave most of the deck unpainted.
  for (const x of [29, 92]) {
    ctx.fillStyle = '#87554a';
    ctx.fillRect(x, 0, 6, 63);
    ctx.fillStyle = '#aaa99a';
    ctx.fillRect(x, 65, 6, 61);
  }
  for (let i = 0; i < 1250; i++) {
    ctx.fillStyle = i % 3 ? 'rgba(40,43,42,.48)' : 'rgba(172,168,149,.19)';
    ctx.fillRect(seeded(i) * 128, seeded(i + 1600) * 128, 1 + seeded(i + 3000) * 4, 1.3);
  }
  // Concrete weathering streak
  ctx.fillStyle = 'rgba(18, 22, 26, 0.35)';
  ctx.fillRect(0, 0, 128, 14);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

type XYZ = [number, number, number];
type Finish = THREE.Material;

function metal(color: number, roughness = 0.46, metalness = 0.55) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

function dockFinishes(textures: TextureBank) {
  const concrete = new THREE.MeshStandardMaterial({
    color: 0xb5af9f, map: textures.stuccoConcreteMap ?? textures.concreteMap,
    normalMap: textures.stuccoConcreteNormal ?? textures.concreteNormal, roughness: 0.78,
  });
  concrete.userData.metresPerTile = 2.2;
  const timber = metal(0x887058, 0.46, 0.03);
  const boards = document.createElement('canvas');
  boards.width = 256;
  boards.height = 64;
  const ctx = boards.getContext('2d')!;
  ctx.fillStyle = '#d1bda2';
  ctx.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = i % 3 ? 'rgba(53,43,32,.18)' : 'rgba(246,233,207,.35)';
    ctx.fillRect(seeded(i) * 256, seeded(i + 501) * 64, 3 + seeded(i + 804) * 90, 1);
  }
  timber.map = new THREE.CanvasTexture(boards);
  timber.map.colorSpace = THREE.SRGBColorSpace;
  return {
    steel: metal(0x475055), zinc: metal(0x939c98, 0.38, 0.72),
    iron: metal(0x303736, 0.55), rust: metal(0x985434, 0.61, 0.3),
    enamel: metal(0x405a4c, 0.32), concrete, timber,
    warm: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffcd8e).multiplyScalar(2.4) }),
    pearl: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffeed3).multiplyScalar(1.8) }),
    red: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xf34424).multiplyScalar(2.2) }),
  };
}
type DockFinishes = ReturnType<typeof dockFinishes>;

// Static pieces share draw calls by finish and quay sector. Subassemblies author
// in metres in their own frame. Only the finished buffers enter the scene graph.
function createPortBatch(parent: THREE.Group) {
  const cube = new THREE.BoxGeometry();
  const pipe = new THREE.CylinderGeometry(1, 1, 1, 8);
  const shapes = [cube, pipe] as THREE.BufferGeometry[];
  const bins = new Map<string, {
    mat: Finish; positions: number[]; normals: number[]; uvs: number[]; indices: number[];
  }>();
  const object = new THREE.Object3D(), matrix = new THREE.Matrix4(), normal = new THREE.Matrix3();
  const v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  function write(frame: THREE.Matrix4, shape: THREE.BufferGeometry, mat: Finish) {
    object.updateMatrix();
    matrix.multiplyMatrices(frame, object.matrix);
    normal.getNormalMatrix(matrix);
    const e = matrix.elements;
    const key = mat.id + '/' + Math.floor((e[12] + 32) / 80) + '/' + Math.floor((e[14] + 32) / 80);
    let bin = bins.get(key);
    if (!bin) {
      bin = { mat, positions: [], normals: [], uvs: [], indices: [] };
      bins.set(key, bin);
    }
    const { position, normal: normals, uv } = shape.attributes;
    const base = bin.positions.length / 3;
    const tile = shape === cube ? mat.userData.metresPerTile as number | undefined : undefined;
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(matrix);
      bin.positions.push(v.x, v.y, v.z);
      v.fromBufferAttribute(normals, i).applyNormalMatrix(normal);
      bin.normals.push(v.x, v.y, v.z);
      if (tile) {
        // Size the brick courses and plaster grain in metres, including short jamb returns.
        v.fromBufferAttribute(position, i).multiply(object.scale).add(object.position);
        const nx = normals.getX(i), ny = normals.getY(i), nz = normals.getZ(i);
        const u = nx ? -nx * v.z : (nz || 1) * v.x;
        bin.uvs.push(u / tile, (ny ? -ny * v.z : v.y) / tile);
      } else {
        bin.uvs.push(uv.getX(i), uv.getY(i));
      }
    }
    for (let i = 0; i < (shape.index?.count ?? position.count); i++) {
      bin.indices.push(base + (shape.index ? shape.index.getX(i) : i));
    }
  }
  function frameAt(frame: THREE.Matrix4): PortFrame {
    function piece(shape: THREE.BufferGeometry, mat: Finish, x: number, y: number, z: number,
      w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) {
      object.position.set(x, y, z);
      object.rotation.set(rx, ry, rz);
      object.scale.set(w, h, d);
      write(frame, shape, mat);
    }
    return {
      piece,
      at(x: number, y: number, z: number, yaw = 0, scale = 1): PortFrame {
        const local = new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(scale, scale, scale));
        return frameAt(frame.clone().multiply(local.setPosition(x, y, z)));
      },
      world(x: number, y: number, z: number) { return new THREE.Vector3(x, y, z).applyMatrix4(frame); },
      box(mat: Finish, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) {
        piece(cube, mat, x, y, z, w, h, d, rx, ry, rz);
      },
      post(mat: Finish, x: number, y: number, z: number, radius: number, height: number) {
        piece(pipe, mat, x, y, z, radius, height, radius);
      },
      beam(mat: Finish, a: XYZ, b: XYZ, width: number, round = false) {
        object.position.fromArray(a);
        v.fromArray(b).sub(object.position);
        object.position.addScaledVector(v, 0.5);
        object.scale.set(width, v.length(), width);
        object.quaternion.setFromUnitVectors(up, v.normalize());
        write(frame, round ? pipe : cube, mat);
      },
    };
  }
  return {
    root: frameAt(new THREE.Matrix4()),
    shape<T extends THREE.BufferGeometry>(g: T) { shapes.push(g); return g; },
    finish() {
      for (const bin of bins.values()) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(bin.positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(bin.normals, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(bin.uvs, 2));
        geo.setIndex(bin.indices);
        geo.computeBoundingSphere();
        const mesh = new THREE.Mesh(geo, bin.mat);
        mesh.castShadow = !bin.mat.transparent && bin.mat instanceof THREE.MeshStandardMaterial;
        mesh.receiveShadow = true;
        parent.add(mesh);
      }
      bins.clear();
      shapes.forEach(g => g.dispose());
    },
  };
}
interface PortFrame {
  at(x: number, y: number, z: number, yaw?: number, scale?: number): PortFrame;
  world(x: number, y: number, z: number): THREE.Vector3;
  box(mat: Finish, x: number, y: number, z: number, w: number, h: number, d: number, rx?: number, ry?: number, rz?: number): void;
  piece(shape: THREE.BufferGeometry, mat: Finish, x: number, y: number, z: number,
    w: number, h: number, d: number, rx?: number, ry?: number, rz?: number): void;
  post(mat: Finish, x: number, y: number, z: number, radius: number, height: number): void;
  beam(mat: Finish, a: XYZ, b: XYZ, width: number, round?: boolean): void;
}
type QuayEmitter = { position: THREE.Vector3; color: number; power: number; radius: number };

function lantern(p: PortFrame, m: DockFinishes, x: number, y: number, z: number) {
  p.post(m.iron, x, y + 0.25, z, 0.13, 0.5);
  p.post(m.warm, x, y + 0.56, z, 0.115, 0.18);
  p.post(m.zinc, x, y + 0.68, z, 0.155, 0.07);
}

function timberPier(p: PortFrame, m: DockFinishes, width: number, length: number, emitters?: QuayEmitter[]) {
  const count = Math.ceil(length / 0.34);
  for (let i = 0; i < count; i++) {
    p.box(m.timber, 0, -0.07, (i + 0.5) * length / count, width, 0.14, length / count - 0.012);
  }
  for (const side of [-1, 1]) {
    const x = side * (width / 2 - 0.25);
    p.box(m.iron, x, -0.32, length / 2, 0.25, 0.4, length);
    const spans = Math.ceil(length / 4);
    for (let i = 0; i <= spans; i++) {
      const z = 0.24 + (length - 0.48) * i / spans;
      p.post(m.timber, x, -2, z, 0.22, 4.7);
      p.post(m.iron, x, 0.18, z, 0.23, 0.11);
      if (i % 2 === 0) {
        lantern(p, m, x, 0.35, z);
        emitters?.push({ position: p.world(x, 0.92, z), color: 0xffcb89, power: 9.5, radius: 0.13 });
      }
    }
  }
}

function crate(p: PortFrame, m: DockFinishes, x: number, y: number, z: number, size = 0.82) {
  const c = p.at(x, y, z, 0, size);
  c.box(m.timber, 0, 0.44, 0, 1.08, 0.88, 0.86);
  for (const sx of [-0.43, 0.43]) c.box(m.iron, sx, 0.44, 0, 0.045, 0.9, 0.88);
  c.beam(m.timber, [-0.46, 0.1, 0.45], [0.46, 0.8, 0.45], 0.1);
}

function buildModularPortBuilding(p: PortFrame, m: DockFinishes, opts: {
  width: number; depth: number; floors: number; wall: Finish; cladding: Finish;
  panes: THREE.BufferGeometry[]; glass: Finish; emitters: QuayEmitter[]; berth?: string;
}) {
  const { width: w, depth: d, floors, wall, cladding, panes, glass, berth } = opts;
  const lobby = 4.55, storey = 3.35, roof = lobby + (floors - 1) * storey;
  const face = d / 2, door = Math.min(6.8, w * 0.45);
  if (berth) {
    // The head, jambs and rear mass enclose an actual 3.8 m void.
    const wing = (w - door) / 2;
    p.box(wall, 0, lobby / 2, -1.9, w, lobby, d - 3.8);
    for (const side of [-1, 1]) {
      const x = side * (door + wing) / 2;
      p.box(wall, x, lobby / 2, face - 1.9, wing, lobby, 3.8);
      p.box(m.concrete, x, 0.21, face + 0.025, wing, 0.42, 0.17);
      p.box(m.steel, side * door / 2, 1.89, face, 0.16, 3.78, 0.3);
    }
    const bay = p.at(0, 0, face);
    bay.box(m.concrete, 0, 0.015, -1.9, door, 0.10, 3.8);
    bay.box(m.iron, 0, 1.95, -3.82, door, 3.9, 0.05);
    bay.box(wall, 0, 4.18, -1.87, door, 0.75, 3.84);
    bay.box(cladding, 0, 3.25, -0.12, door - 0.18, 1.1, 0.11);
    for (let i = 0; i < 8; i++) bay.box(m.zinc, 0, 2.73 + i * 0.14, -0.043, door - 0.18, 0.032, 0.06);
    bay.box(m.steel, 0, 3.86, 0.8, door + 1, 0.20, 1.9);
    for (const side of [-1, 1]) {
      bay.beam(m.steel, [side * (door / 2 + 0.23), 3.05, 0.07], [side * (door / 2 + 0.23), 3.78, 1.58], 0.12);
    }
    bay.box(m.pearl, 0, 3.72, 0.8, door * 0.67, 0.09, 0.23);
    bay.box(m.warm, 0, 3.71, -1.85, door * 0.51, 0.12, 0.17);
    opts.emitters.push({ position: bay.world(0, 2.7, -1.25), color: 0xffc287, power: 49, radius: 0.28 });
    const drum = bay.at(-0.65, 1.04, -2.05);
    drum.beam(m.rust, [-0.96, 0, 0], [0.96, 0, 0], 0.68, true);
    for (let i = -6; i <= 6; i++) {
      const x = i * 0.16, radius = Math.abs(i) === 6 ? 0.98 : 0.72;
      drum.beam(m.iron, [x - 0.038, 0, 0], [x + 0.038, 0, 0], radius, true);
    }
    for (const x of [1.25, 2.23]) bay.box(m.timber, x, 0.16, -2, 0.16, 0.18, 1.55);
    for (let i = 0; i < 5; i++) bay.box(m.timber, 1.74, 0.3, -2.62 + i * 0.31, 1.5, 0.10, 0.25);
    crate(bay, m, 1.7, 0.36, -2);
    const sign = new THREE.MeshBasicMaterial({ map: makeBerthSignTexture(berth) });
    bay.box(sign, 0, 4.31, 0.12, 4.2, 0.74, 0.095);
  } else {
    p.box(wall, 0, lobby / 2, 0, w, lobby, d);
    p.box(m.concrete, 0, 0.20, 0, w + 0.18, 0.40, d + 0.18);
    p.box(m.enamel, -w * 0.24, 1.18, face + 0.05, 1.55, 2.36, 0.09);
  }
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    p.box(m.concrete, x * (w / 2 - 0.19), roof / 2, z * (face - 0.19), 0.55, roof, 0.55);
  }
  for (let floor = 1; floor < floors; floor++) {
    const base = lobby + (floor - 1) * storey;
    p.box(m.concrete, 0, base + 0.06, 0, w + 0.32, 0.19, d + 0.32);
    for (let side = 0; side < 4; side++) {
      const end = side % 2 === 0, span = end ? w : d;
      const sideFrame = p.at(0, base, 0, side * Math.PI / 2).at(0, 0, (end ? d : w) / 2);
      const count = Math.max(3, Math.round(span / 3.65)), step = (span - 0.48) / count;
      const finish = floor === floors - 1 && (floors + side) % 3 === 0 ? cladding : wall;
      sideFrame.box(finish, 0, 0.58, -0.19, span, 1.16, 0.38);
      sideFrame.box(finish, 0, 3.0, -0.19, span, 0.7, 0.38);
      for (let i = 0; i < count; i++) {
        const x = (i + 0.5 - count / 2) * step, opening = step - 0.62;
        sideFrame.box(finish, x - step / 2 + 0.31, 1.92, -0.19, 0.62, 1.56, 0.38);
        const cx = x + 0.31;
        sideFrame.piece(panes[(i + floor * 5 + side * 3) % 16], glass, cx, 1.91, -0.18, opening, 1.52, 1);
        sideFrame.box(m.concrete, cx, 1.15, -0.09, opening + 0.12, 0.11, 0.42);
        sideFrame.box(m.concrete, cx, 2.68, -0.11, opening + 0.10, 0.10, 0.32);
        sideFrame.box(m.iron, cx, 1.91, -0.13, 0.065, 1.5, 0.09);
      }
    }
  }
  p.box(m.iron, 0, roof, 0, w, 0.22, d);
  for (const k of [-1, 1]) {
    p.box(m.concrete, 0, roof + 0.31, k * (face - 0.11), w + 0.2, 0.55, 0.33);
    p.box(m.concrete, k * (w / 2 - 0.11), roof + 0.31, 0, 0.33, 0.55, d);
    p.box(m.zinc, 0, roof + 0.61, k * (face - 0.11), w + 0.27, 0.065, 0.4);
    p.box(m.zinc, k * (w / 2 - 0.11), roof + 0.61, 0, 0.4, 0.065, d);
    p.post(m.zinc, k * (w / 2 - 0.8), roof / 2, face + 0.13, 0.09, roof);
  }
  const ph = p.at(-w * 0.18, roof, -d * 0.16);
  ph.box(cladding, 0, 1.12, 0, 5.6, 2.22, 3.6);
  ph.box(m.iron, 0, 2.25, 0, 5.85, 0.18, 3.85);
  for (let i = 0; i < 7; i++) ph.box(m.steel, 0, 0.52 + i * 0.18, 1.85, 2.9, 0.09, 0.16, -0.3);
  if (floors >= 4) {
    ph.post(m.zinc, 1.8, 4.5, 0, 0.065, 5);
    ph.beam(m.zinc, [0.9, 6.4, 0], [2.7, 6.4, 0], 0.045);
  }
  const ladder = p.at(-w / 2 - 0.24, 0, -d * 0.23, -Math.PI / 2);
  for (const x of [-0.26, 0.26]) ladder.post(m.zinc, x, roof / 2 + 0.9, 0, 0.035, roof);
  for (let y = 1.7; y < roof + 0.85; y += 0.37) ladder.box(m.zinc, 0, y, 0, 0.55, 0.045, 0.045);
  const ac = p.at(w * 0.32, lobby + 0.2, face + 0.34);
  ac.box(m.zinc, 0, 0, 0, 1.65, 0.75, 0.7);
  for (let j = 0; j < 5; j++) ac.box(m.iron, 0, -0.23 + j * 0.105, 0.36, 1.3, 0.045, 0.03);
  for (const x of [-w * 0.37, w * 0.37]) {
    p.box(m.iron, x, 2.62, face + 0.2, 0.37, 0.49, 0.24);
    p.box(m.warm, x, 2.62, face + 0.34, 0.23, 0.32, 0.07);
  }
}

function buildHarborCrane(p: PortFrame, m: DockFinishes, paint: Finish) {
  for (const x of [-3, 3]) {
    p.box(m.iron, x, 0.15, 0, 0.26, 0.24, 11.4);
    for (const z of [-2.8, 2.8]) {
      p.box(paint, x, 0.63, z, 0.85, 0.74, 1.75);
      p.beam(paint, [x, 0.85, z], [x * 0.50, 10.8, z * 0.54], 0.46);
      p.beam(m.steel, [x * 0.95, 2, z * 0.95], [-x * 0.55, 9.85, z * 0.57], 0.17);
      p.beam(m.steel, [x * 0.95, 2, z * 0.95], [x * 0.55, 9.85, -z * 0.57], 0.17);
    }
  }
  p.box(m.steel, 0, 10.7, 0, 4.5, 0.65, 4.4);
  p.post(m.iron, 0, 11.24, 0, 2.05, 0.6);
  p.box(paint, 0, 12.42, -0.7, 4.2, 1.95, 5.7);
  p.box(m.concrete, 0, 13.45, -2.65, 4.4, 1.55, 2);
  p.box(m.iron, 1.45, 13.52, 1.56, 1.72, 1.64, 1.9);
  p.box(m.warm, 1.45, 13.70, 1.57, 1.78, 0.78, 1.97);
  for (const x of [0.58, 1.45, 2.32]) p.box(m.steel, x, 13.7, 2.57, 0.085, 0.84, 0.1);
  p.box(paint, 1.45, 14.42, 1.56, 2.03, 0.18, 2.2);
  const apex: XYZ = [0, 23.7, -1.2];
  for (const k of [-1, 1]) {
    p.beam(m.steel, [k * 1.85, 13.5, 1.15], apex, 0.28);
    p.beam(m.steel, [k * 1.85, 13.5, -3.1], apex, 0.24);
  }
  function chord(i: number, side: number, upper: boolean): XYZ {
    const t = i / 10;
    return [side * (0.98 - 0.66 * t), 13.3 + t * 13.4 + (upper ? 1.8 - 1.17 * t : 0), 2 + t * 23];
  }
  for (const k of [-1, 1]) {
    for (const upper of [true, false]) p.beam(paint, chord(0, k, upper), chord(10, k, upper), 0.19);
    for (let i = 0; i < 10; i++) {
      p.beam(paint, chord(i, k, i % 2 === 0), chord(i + 1, k, i % 2 !== 0), 0.115);
      p.beam(m.steel, chord(i, k, true), chord(i, -k, false), 0.085);
    }
    p.beam(m.iron, apex, chord(9, k, true), 0.045, true);
    p.beam(m.iron, chord(10, k, false), [k * 0.18, 11.6, 25], 0.034, true);
  }
  p.box(paint, 0, 11.27, 25, 0.82, 0.74, 0.5);
  p.beam(m.iron, [0, 11, 25], [0, 10.4, 25], 0.11, true);
  p.beam(m.iron, [0, 10.4, 25], [0.31, 10.62, 25], 0.10, true);
  p.post(m.red, 0, 24.02, -1.2, 0.16, 0.30);
}

function buildBreakwater(group: THREE.Group, p: PortFrame, m: DockFinishes, textures: TextureBank) {
  const basalt = metal(0x5b656b, 0.50, 0.08);
  basalt.flatShading = true;
  basalt.normalMap = textures.concreteNormal;
  basalt.normalScale.set(0.32, 0.32);
  basalt.envMapIntensity = 1.45;
  // A tide mark crosses each irregular block at the same world elevation.
  basalt.onBeforeCompile = shader => {
    shader.vertexShader = 'varying float vShoreY;\n' + shader.vertexShader.replace(
      '#include <project_vertex>', '#include <project_vertex>\nvShoreY = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).y;');
    shader.fragmentShader = 'varying float vShoreY;\n' + shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      '#include <roughnessmap_fragment>\nfloat dry = smoothstep(-2.15, -1.25, vShoreY); roughnessFactor *= mix(.22, 1., dry); diffuseColor.rgb *= mix(.64, 1.08, dry);');
  };
  const dummy = new THREE.Object3D(), tint = new THREE.Color();
  for (let variant = 0; variant < 4; variant++) {
    const g = new THREE.DodecahedronGeometry(1, 0);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const cut = 0.8 + seeded(Math.round(x * 73 + y * 31 + z * 57) + variant * 129) * 0.38;
      pos.setXYZ(i, x * cut + y * 0.24, Math.min(0.68 + x * 0.16, y * cut), z * cut);
    }
    g.computeVertexNormals();
    g.computeBoundingBox();
    const n = 48;
    const stones = new THREE.InstancedMesh(g, basalt, n);
    stones.name = 'South Lock / interlocking basalt';
    for (let i = 0; i < n; i++) {
      const seed = i * 4 + variant;
      const east = i >= 30;
      const along = (east ? (i - 30) / 18 : i / 30) + (variant - 1.5) * 0.004;
      const x = east ? 53 + along * 67 : 6 + along * 48;
      const z = east ? 69 - along * 76 : 72.6;
      const crest = -0.58 + 0.85 * seeded(seed + 81);
      const sy = 0.92 + seeded(seed + 98) * 0.95;
      dummy.position.set(x + seeded(seed + 3) * 2, crest - sy * g.boundingBox!.max.y,
        z + (seeded(seed + 17) - 0.24) * 3.3);
      dummy.rotation.set(0, seeded(seed + 33) * 6.28, 0);
      dummy.scale.set(0.66 + seeded(seed + 10) * 1.08, sy, 0.68 + seeded(seed + 47) * 1.15);
      dummy.updateMatrix();
      stones.setMatrixAt(i, dummy.matrix);
      stones.setColorAt(i, tint.setScalar(0.82 + seeded(seed + 62) * 0.42));
    }
    stones.receiveShadow = true;
    group.add(stones);
  }
  // Four interlocking arms with a common buried knuckle, flanking the launch pier.
  const castStone = metal(0x525b60, 0.44, 0.07);
  for (let i = 0; i < 14; i++) {
    const block = p.at(-18 + i * 1.5, -1.17 + seeded(i) * 0.42, 64 + seeded(i + 28) * 2, i * 1.9);
    block.beam(castStone, [0, -0.25, 0], [0.12, 0.96, 0.12], 0.32, true);
    for (let j = 0; j < 3; j++) {
      const arm = block.at(0, 0, 0, j * Math.PI * 2 / 3);
      arm.beam(castStone, [0, 0.13, 0], [1.12, -0.49, 0], 0.34, true);
    }
  }
}

function buildBeacon(p: PortFrame, m: DockFinishes, lanternRoof: THREE.BufferGeometry) {
  p.post(m.concrete, 0, -1.9, 0, 3.2, 4.1);
  const leg = (i: number, x: number, z: number): XYZ =>
    [x * (2.15 - 0.28 * i), i * 3.45, z * (2.15 - 0.28 * i)];
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    p.beam(m.iron, leg(0, x, z), leg(4, x, z), 0.21);
    for (let i = 0; i < 4; i++) {
      p.beam(m.steel, leg(i, x, z), leg(i + 1, -x, z), 0.095);
      p.beam(m.steel, leg(i, x, z), leg(i + 1, x, -z), 0.095);
    }
  }
  p.post(m.steel, 0, 13.9, 0, 2.05, 0.38);
  p.post(m.warm, 0, 14.9, 0, 1.02, 1.70);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, b = a + Math.PI / 4;
    p.post(m.iron, Math.cos(a), 14.9, Math.sin(a), 0.065, 1.82);
    p.post(m.steel, 1.88 * Math.cos(a), 14.36, 1.88 * Math.sin(a), 0.045, 0.8);
    p.beam(m.steel, [1.88 * Math.cos(a), 14.75, 1.88 * Math.sin(a)],
      [1.88 * Math.cos(b), 14.75, 1.88 * Math.sin(b)], 0.047, true);
  }
  p.piece(lanternRoof, m.iron, 0, 16.16, 0, 1.58, 0.92, 1.58);
}

function instrumentFace() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 200;
  const g = c.getContext('2d')!;
  g.fillStyle = '#141c1d'; g.fillRect(0, 0, 512, 200);
  g.strokeStyle = '#34413c'; g.lineWidth = 1;
  for (let x = 16; x < 314; x += 18) { g.beginPath(); g.moveTo(x, 42); g.lineTo(x, 183); g.stroke(); }
  for (let y = 42; y < 184; y += 18) { g.beginPath(); g.moveTo(16, y); g.lineTo(306, y); g.stroke(); }
  g.fillStyle = '#b9c9bc'; g.font = 'bold 15px monospace';
  g.fillText('SOUTH LOCK   /   SOUNDINGS', 16, 25);
  g.strokeStyle = '#9bbab1'; g.lineWidth = 2; g.beginPath();
  for (let x = 16; x < 308; x += 4) g.lineTo(x, 113 + Math.sin(x * 0.028) * 24 + seeded(x) * 11);
  g.stroke();
  for (let i = 0; i < 6; i++) {
    g.fillStyle = '#4c5148'; g.fillRect(338, 45 + i * 21, 148, 6);
    g.fillStyle = i === 2 ? '#ecb478' : '#a9b5a4';
    g.fillRect(338, 45 + i * 21, 36 + seeded(i) * 105, 6);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: tex });
}

function buildControlRoom(group: THREE.Group, m: DockFinishes, textures: TextureBank) {
  const batch = createPortBatch(group), room = batch.root;
  const floor = metal(0xe5dbca, 0.38, 0.65);
  floor.map = textures.gratingMap;
  floor.normalMap = textures.gratingNormal ?? null;
  floor.normalScale.set(0.24, 0.24);
  for (let x = 0; x < 6; x++) for (let z = 0; z < 4; z++) {
    room.box(floor, (x - 2.5) * 1.76, -0.102, -4.35 + (z + 0.5) * 1.63, 1.752, 0.20, 1.621);
  }
  room.box(m.iron, 0, -0.19, 2.38, 10.56, 0.12, 0.48);
  room.box(floor, 0, -0.10, 2.76, 10.56, 0.20, 0.44);
  for (const z of [2.18, 2.57]) room.box(m.zinc, 0, -0.018, z, 10.56, 0.046, 0.046);
  for (let i = 0; i < 134; i++) room.box(m.zinc, (i - 66.5) * 0.079, -0.038, 2.375, 0.031, 0.067, 0.37);
  room.box(m.concrete, 0, -1.66, -0.72, 10.46, 2.91, 7.1);
  room.box(m.iron, 0, 3.67, -0.65, 10.62, 0.23, 7.4);
  for (const x of [-5.17, 5.17]) room.box(m.steel, x, 1.77, -0.64, 0.16, 3.55, 7.15);
  const glass = new THREE.MeshStandardMaterial({
    color: 0xa7c4c8, metalness: 0.60, roughness: 0.17, transparent: true, opacity: 0.065,
    side: THREE.DoubleSide, depthWrite: false,
  });
  // Uneven vertical reflection from the glass edges, with clear centres for the sightline.
  const film = document.createElement('canvas');
  film.width = 128; film.height = 32;
  const gc = film.getContext('2d')!, strip = gc.createLinearGradient(0, 0, 128, 3);
  for (const [t, shade] of [[0, 188], [0.035, 94], [0.07, 164], [0.13, 57], [0.34, 24], [0.74, 39], [0.92, 84], [1, 158]]) {
    strip.addColorStop(t, `rgb(${shade},${shade},${shade})`);
  }
  gc.fillStyle = strip; gc.fillRect(0, 0, 128, 32);
  glass.alphaMap = new THREE.CanvasTexture(film);
  glass.opacity = 0.17;
  const pane = batch.shape(new THREE.PlaneGeometry());
  const corners = [-5.1, -1.18, 2.05, 5.1];
  for (let i = 1; i < corners.length; i++) {
    const x = (corners[i] + corners[i - 1]) / 2;
    room.piece(pane, glass, x, 1.79, 2.69, corners[i] - corners[i - 1], 3.52, 1);
  }
  for (const x of corners) {
    room.box(m.iron, x, 1.8, 2.64, 0.095, 3.6, 0.19);
    room.box(m.zinc, x - 0.042, 1.8, 2.54, 0.016, 3.53, 0.02);
  }
  for (const y of [0.095, 3.48]) room.box(m.iron, 0, y, 2.64, 10.3, 0.13, 0.23);
  const blind = metal(0xd4cab8, 0.28, 0.56);
  // Full-width Venetian blinds across the right window bay (matching MengTo's Control Room frame!)
  room.box(m.iron, -3.14, 3.45, 2.48, 3.96, 0.075, 0.11);
  for (let i = 0; i < 20; i++) room.box(blind, -3.14, 3.36 - i * 0.082, 2.48, 3.92, 0.013, 0.098, -0.34);
  for (const x of [-4.72, -3.14, -1.56]) room.post(m.iron, x, 2.58, 2.48, 0.008, 1.72);
  // Feathered in-scattering in the narrow shafts between the half-tilted slats.
  const dust = document.createElement('canvas');
  dust.width = 64; dust.height = 96;
  const dc = dust.getContext('2d')!, pixels = dc.createImageData(64, 96);
  for (let y = 0; y < 96; y++) for (let x = 0; x < 64; x++) {
    const edge = Math.sin(Math.PI * x / 63) ** 2, falloff = Math.sin(Math.PI * y / 95) ** 1.5;
    const i = 4 * (64 * y + x);
    pixels.data[i + 1] = Math.round(255 * edge * falloff);
    pixels.data[i + 3] = 255;
  }
  dc.putImageData(pixels, 0, 0);
  const shafts = new THREE.MeshBasicMaterial({
    alphaMap: new THREE.CanvasTexture(dust), color: 0xffebd0, transparent: true,
    blending: THREE.AdditiveBlending, opacity: 0.068, depthWrite: false, side: THREE.DoubleSide,
  });
  const shaft = batch.shape(new THREE.PlaneGeometry());
  const shaftPos = shaft.attributes.position;
  for (let i = 0; i < shaftPos.count; i++) {
    const bottom = shaftPos.getY(i) < 0;
    shaftPos.setXYZ(i, shaftPos.getX(i) * (bottom ? 1.62 : 1.12) + (bottom ? 1.62 : 0),
      bottom ? -1.73 : 0, bottom ? -4.5 : 0);
  }
  shaft.computeVertexNormals();
  for (let i = 0; i < 3; i++) room.piece(shaft, shafts, -2.35, 2.25 + i * 0.17, 2.44, 1, 1, 1);
  const walk = room.at(0, -0.045, 2.97);
  timberPier(walk, m, 10.55, 1.54);
  for (const y of [0.55, 1.05]) walk.beam(m.zinc, [-5.18, y, 1.46], [5.18, y, 1.46], y > 1 ? 0.065 : 0.038, true);
  for (let i = -3; i <= 3; i++) walk.post(m.steel, i * 1.67, 0.53, 1.46, 0.045, 1.06);

  const housing = batch.shape(new RoundedBoxGeometry(1, 1, 1, 2, 0.075));
  const screen = instrumentFace();
  for (const sign of [-1, 1]) {
    const desk = room.at(sign * 2.12, 0, -0.45, -sign * 0.18);
    desk.piece(housing, m.iron, 0, 0.38, 0.13, 1.17, 0.76, 0.84);
    desk.piece(housing, m.steel, 0, 0.78, 0, 1.46, 0.19, 1.14, -0.06);
    desk.piece(housing, m.iron, 0, 1.04, 0.20, 1.18, 0.48, 0.16, 0.14);
    desk.piece(pane, screen, 0, 1.05, 0.103, 1.03, 0.34, 1, -0.14, Math.PI);
    desk.box(m.iron, 0, 0.874, -0.28, 1.18, 0.038, 0.26);
    for (let i = 0; i < 10; i++) desk.box(i % 4 ? m.zinc : m.warm, (i - 4.5) * 0.103, 0.897, -0.28, 0.068, 0.026, 0.091);
    for (const x of [-0.28, -0.18]) {
      desk.beam(m.iron, [x, 0.70, 0.53], [x, 0.07, 0.65], 0.032, true);
      desk.beam(m.iron, [x, 0.07, 0.65], [x, 0.04, 2.8], 0.032, true);
    }
  }
  // True 64-segment matte dark-slate circular turntable disc (zero specular bloom glare, crisp boot contact shadow!)
  const discBaseMat = metal(0x202429, 0.58, 0.35);
  const discRimMat = metal(0x52595f, 0.42, 0.52);
  const discTopMat = new THREE.MeshStandardMaterial({
    color: 0x2c3035,
    map: textures.concreteMap,
    normalMap: textures.concreteNormal,
    normalScale: new THREE.Vector2(0.20, 0.20),
    roughness: 0.80,
    metalness: 0.06,
    envMapIntensity: 0.42,
  });
  const discBase = new THREE.Mesh(new THREE.CylinderGeometry(0.955, 0.985, 0.030, 64), discBaseMat);
  discBase.position.set(0, 0.015, 0);
  discBase.receiveShadow = true;
  const discRim = new THREE.Mesh(new THREE.TorusGeometry(0.945, 0.009, 14, 64), discRimMat);
  discRim.rotation.x = Math.PI / 2;
  discRim.position.set(0, 0.032, 0);
  const discTop = new THREE.Mesh(new THREE.CylinderGeometry(0.938, 0.938, 0.010, 64), discTopMat);
  discTop.position.set(0, 0.034, 0);
  discTop.receiveShadow = true;
  group.add(discBase, discRim, discTop);

  // Softly feathered warm golden-cream Venetian-blind floor sunlight bars & sunlit outdoor deck reflection!
  const goboCv = document.createElement('canvas');
  goboCv.width = 512; goboCv.height = 512;
  const gx = goboCv.getContext('2d')!;
  gx.clearRect(0, 0, 512, 512);
  gx.filter = 'blur(7px)';
  for (let i = 0; i < 11; i++) {
    const y0 = 32 + i * 42;
    const grad = gx.createLinearGradient(0, y0, 512, y0 + 22);
    grad.addColorStop(0, 'rgba(255, 236, 198, 0.0)');
    grad.addColorStop(0.24, 'rgba(255, 240, 206, 0.72)');
    grad.addColorStop(0.76, 'rgba(255, 234, 194, 0.54)');
    grad.addColorStop(1, 'rgba(255, 224, 178, 0.0)');
    gx.fillStyle = grad;
    gx.fillRect(18, y0, 476, 18);
  }
  const goboTex = new THREE.CanvasTexture(goboCv);
  goboTex.colorSpace = THREE.SRGBColorSpace;
  const goboMat = new THREE.MeshBasicMaterial({
    map: goboTex,
    transparent: true,
    opacity: 0.16,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const goboPlane = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 3.6), goboMat);
  goboPlane.rotation.x = -Math.PI / 2;
  goboPlane.rotation.z = -0.18;
  goboPlane.position.set(-1.95, 0.036, 1.05);
  group.add(goboPlane);

  // Subtle misty sunbreak glint across the outdoor balcony timber pier right outside the glass
  const deckGlintCv = document.createElement('canvas');
  deckGlintCv.width = 256; deckGlintCv.height = 256;
  const dgx = deckGlintCv.getContext('2d')!;
  const dGrad = dgx.createRadialGradient(128, 128, 8, 128, 128, 122);
  dGrad.addColorStop(0, 'rgba(255, 242, 214, 0.78)');
  dGrad.addColorStop(0.45, 'rgba(255, 230, 186, 0.32)');
  dGrad.addColorStop(1, 'rgba(255, 220, 172, 0.0)');
  dgx.fillStyle = dGrad;
  dgx.fillRect(0, 0, 256, 256);
  const deckGlint = new THREE.Mesh(
    new THREE.PlaneGeometry(4.6, 1.8),
    new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(deckGlintCv),
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  deckGlint.rotation.x = -Math.PI / 2;
  deckGlint.position.set(-1.95, 0.015, 3.65);
  group.add(deckGlint);
  batch.finish();

  const turntablePivot = new THREE.Group();
  turntablePivot.position.y = 0.041;
  group.add(turntablePivot);
  const target = new THREE.Object3D();
  target.position.set(0, 0.96, 0);
  // Balanced editorial studio 3-point rig (rich metallic sheen on Vela/Reed with zero blown-out highlights!)
  const key = new THREE.SpotLight(0xfff0d8, 10.5, 11, 0.72, 0.88, 1.55);
  key.position.set(1.55, 2.75, -2.55);
  key.target = target;
  const fill = new THREE.PointLight(0xb8d0e2, 2.6, 9.5, 1.6);
  fill.position.set(-2.3, 2.05, -2.0);
  const rim = new THREE.DirectionalLight(0xffe2b2, 1.65);
  rim.position.set(-2.15, 2.85, 4.85);
  rim.target = target;
  rim.castShadow = true;
  Object.assign(rim.shadow.camera, { left: -4.5, right: 4.5, bottom: -3, top: 3, near: 0.3, far: 13 });
  rim.shadow.camera.updateProjectionMatrix();
  rim.shadow.mapSize.set(1024, 1024);
  rim.shadow.normalBias = 0.012;
  rim.shadow.bias = -0.00025;
  const floorBounce = new THREE.PointLight(0xcbc5b8, 0.48, 4.8, 1.8);
  floorBounce.position.set(0.15, 0.65, -1.75);
  const bounce = new THREE.Group();
  bounce.add(fill, floorBounce);
  group.add(target, key, bounce, rim);
  return { turntablePivot, lights: [key, fill, floorBounce, rim], shafts };
}

// A sewn canvas panel sags between the ridge and the hem. Adjacent tents
// meet along their eaves, leaving both gable ends and the counter face open.
function awningPanel() {
  const geo = new THREE.PlaneGeometry(1, 1, 8, 6);
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const across = uv.getX(i), along = uv.getY(i);
    const sag = Math.sin(across * Math.PI) * Math.sin(along * Math.PI) * 0.14;
    pos.setXYZ(i, (across - 0.5) * 5.16, 3.48 - 0.89 * along - sag, along * 2.54);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildMarket(p: PortFrame, m: DockFinishes, panel: THREE.BufferGeometry, canvas: Finish,
  count: number, emitters: QuayEmitter[]) {
  const length = count * 5.16;
  timberPier(p.at(-length / 2 - 0.45, -0.02, 0, Math.PI / 2), m, 6.4, length + 0.9);
  for (let i = 0; i < count; i++) {
    const stall = p.at((i + 0.5) * 5.16 - length / 2, 0, 0);
    for (const side of [-1, 1]) {
      stall.piece(panel, canvas, 0, 0, 0, 1, 1, 1, 0, side > 0 ? 0 : Math.PI);
      stall.box(canvas, 0, 2.52, side * 2.54, 5.15, 0.16, 0.028);
      stall.beam(m.steel, [-2.54, 2.56, side * 2.49], [2.54, 2.56, side * 2.49], 0.038, true);
      for (const x of [-2.51, 2.51]) {
        stall.post(m.zinc, x, 1.30, side * 2.49, 0.048, 2.6);
        stall.beam(m.zinc, [x, 2.57, side * 2.49], [x, 3.45, 0], 0.045, true);
      }
    }
    for (let j = 0; j <= 6; j++) {
      const t = j / 6, x = (t - 0.5) * 5.04, y = 2.62 - 0.34 * Math.sin(t * Math.PI);
      if (j) {
        const prev = (j - 1) / 6;
        stall.beam(m.iron, [(prev - 0.5) * 5.04, 2.62 - 0.34 * Math.sin(prev * Math.PI), 1.65], [x, y, 1.65], 0.019, true);
      }
      stall.post(m.iron, x, y - 0.05, 1.65, 0.038, 0.1);
      stall.post(m.warm, x, y - 0.145, 1.65, 0.072, 0.11);
    }
    stall.box(m.enamel, 0, 0.46, 0.82, 3.88, 0.9, 0.94);
    stall.box(m.timber, 0, 0.94, 0.82, 4.02, 0.13, 1.1);
    stall.box(m.warm, 0, 0.83, 1.30, 3.65, 0.029, 0.028);
    for (const x of [-1.24, 0.48]) {
      stall.post(m.iron, x, 0.31, 1.92, 0.065, 0.6);
      stall.post(m.timber, x, 0.62, 1.92, 0.27, 0.11);
      stall.post(m.iron, x, 0.06, 1.92, 0.25, 0.09);
    }
    crate(stall, m, 1.4, 0.02, -0.68);
    crate(stall, m, -1.15, 1.02, 0.78, 0.48);
    emitters.push({ position: stall.world(0, 2.18, 1.3), color: 0xffb36e, power: 30, radius: 0.19 });
  }
}

function buildLockEdges(road: HarborRoadNetwork, yard: PortFrame, m: DockFinishes) {
  const count = 192, half = road.roadWidth / 2;
  function edge(i: number, offset: number, y: number): XYZ {
    const s = road.sampleAtT(i / count), point = s.point.addScaledVector(s.right, offset);
    return [point.x, y, point.z];
  }
  for (let i = 0; i < count; i++) {
    const t = i / count;
    const [x, , z] = edge(i, -half - 3.25, 0);
    yard.post(m.steel, x, 0.74, z, 0.058, 1.10);
    for (const y of [0.73, 1.27]) yard.beam(m.zinc, [x, y, z], edge(i + 1, -half - 3.25, y), 0.047, true);
    if (t > 0.15 && t < 0.85) continue;
    // Along each chord, the three retaining courses overlap into the next joint.
    const s = road.sampleAtT(t), n = road.sampleAtT((i + 1) / count);
    const a = s.point.clone().addScaledVector(s.right, half + 3.55);
    const b = n.point.clone().addScaledVector(n.right, half + 3.55);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    const ledge = yard.at((a.x + b.x) / 2, 0, (a.z + b.z) / 2, yaw);
    const span = a.distanceTo(b) + 0.1;
    // Road right is -X in this tangent-aligned frame.
    for (let k = 0; k < 3; k++) {
      const y = 0.52 + k * 0.68;
      ledge.box(m.concrete, -0.50 - k * 0.42, y, 0, 1.85 - k * 0.34, 0.73, span);
      ledge.box(m.steel, 0.37 - k * 0.59, y + 0.32, 0, 0.12, 0.065, span);
    }
    if (i % 3 === 0) ledge.beam(m.concrete, [0.64, 0.23, 0], [-0.72, 2.21, 0], 0.45);
    if (i % 6 === 0) {
      const tank = ledge.at(0.93, 0.21, 0);
      tank.box(m.concrete, 0, 0.17, 0, 1.25, 0.32, 1.54);
      tank.post(m.enamel, 0, 1.08, 0, 0.43, 1.52);
      for (const y of [0.5, 1.56]) tank.post(m.zinc, 0, y, 0, 0.455, 0.085);
      tank.post(m.warm, 0, 1.76, 0, 0.36, 0.26);
      tank.post(m.enamel, 0, 1.95, 0, 0.42, 0.18);
      tank.beam(m.zinc, [0.23, 0.66, 0], [0.59, 0.66, 0], 0.06, true);
      tank.post(m.zinc, 0.59, 0.40, 0, 0.06, 0.53);
    } else if (i % 7 === 0) {
      ledge.box(m.enamel, 0.88, 0.83, 0, 0.53, 1.24, 1.07);
      for (let k = 0; k < 5; k++) ledge.box(m.iron, 1.151, 1 + k * 0.06, 0, 0.03, 0.028, 0.68);
    }
  }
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
    color: 0x6e767b,
    map: textures.concreteMap,
    normalMap: textures.concreteNormal,
    normalScale: new THREE.Vector2(0.72, 0.72),
    roughnessMap: textures.concreteRoughness,
    roughness: 0.90,
    metalness: 0.08,
    envMapIntensity: 1.12,
  });

  const addQuaySlab = (x: number, z: number, w: number, d: number, yTop = -0.04) => {
    const geometry = new THREE.BoxGeometry(w, 3.4, d);
    const { uv, normal } = geometry.attributes;
    for (let i = 0; i < uv.count; i++) {
      const across = normal.getX(i) ? d : w, up = normal.getY(i) ? d : 3.4;
      uv.setXY(i, uv.getX(i) * across / 5, uv.getY(i) * up / 5);
    }
    const slab = new THREE.Mesh(geometry, quayDeckMat);
    slab.position.set(x, yTop - 1.7, z);
    slab.receiveShadow = true;
    group.add(slab);
    return slab;
  };

  // South Lock Motor Pool Quay Apron (Stage 2 hero showcase overlooking the sea, boulders & cranes!)
  const motorPoolOrigin = new THREE.Vector3(24, 0, 56);
  const motorPoolHeading = -2.86; // Heroic front-3/4 angle showcasing both pop-up headlamp pods & sea behind!
  addQuaySlab(30, 56, 48, 32, -0.02);
  addQuaySlab(-6, 49, 24, 18, -0.02);

  // Industrial pier aprons surrounding the western, northern, and eastern warehouse clusters
  addQuaySlab(-166, -108, 60, 200, -0.06); // West freight warehouses & container yard
  addQuaySlab(170, -110, 52, 168, -0.06);  // East Berth 06 & port offices
  addQuaySlab(10, -264, 224, 48, -0.06);   // North Caisson terminal apron
  // Central harbor lock pier island inside the loop (leaving open water basin around it!)
  addQuaySlab(-22, -98, 68, 78, -0.06);

  const finishes = dockFinishes(textures);
  const steelMat = finishes.steel;
  const batch = createPortBatch(group), yard = batch.root;
  const quayEmitters: QuayEmitter[] = [];
  buildBreakwater(group, yard, finishes, textures);
  timberPier(yard.at(-5, 0.52, 57.8), finishes, 8.8, 15.4, quayEmitters);
  timberPier(yard.at(8.2, -0.45, 71.8), finishes, 3.4, 11.6, quayEmitters);
  for (let i = 0; i < 5; i++) {
    yard.box(finishes.concrete, 8.2, -0.08 - i * 0.09, 70.7 + i * 0.32, 3.45, 0.25, 0.36);
  }
  for (let i = 0; i < 8; i++) {
    const x = 12 + 5.6 * i;
    yard.post(finishes.iron, x, 0.24, 71.4, 0.22, 0.52);
    yard.post(finishes.zinc, x, 0.51, 71.4, 0.32, 0.11);
  }
  const beaconAt = yard.at(-15.5, -0.65, 125, 0.34, 0.85);
  buildBeacon(beaconAt, finishes, batch.shape(new THREE.ConeGeometry(1, 1, 12)));
  quayEmitters.push({ position: beaconAt.world(0, 14.9, 0), color: 0xffe3ad, power: 38, radius: 0.7 });

  const stageOrigin = new THREE.Vector3(-4, 3.0, 56);
  const controlRoomGroup = new THREE.Group();
  controlRoomGroup.position.copy(stageOrigin);
  group.add(controlRoomGroup);
  const { turntablePivot, lights: controlRoomLights, shafts } = buildControlRoom(controlRoomGroup, finishes, textures);

  // 6. MODULAR WATERFRONT WAREHOUSES, PORT OFFICES & GLOWING BERTH BAYS
  const brickMat = new THREE.MeshStandardMaterial({
    map: textures.brickMap,
    normalMap: textures.brickNormal,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 0.76,
    metalness: 0.05,
  });
  brickMat.userData.metresPerTile = 2.8;

  const slateConcreteMat = new THREE.MeshStandardMaterial({
    color: 0x5d6469,
    map: textures.stuccoConcreteMap ?? textures.concreteMap,
    normalMap: textures.stuccoConcreteNormal ?? textures.concreteNormal,
    roughness: 0.72,
    metalness: 0.08,
  });

  const oliveConcreteMat = new THREE.MeshStandardMaterial({
    color: 0xa5ac8f,
    map: textures.stuccoConcreteMap ?? textures.concreteMap,
    normalMap: textures.stuccoConcreteNormal ?? textures.concreteNormal,
    roughness: 0.74,
    metalness: 0.08,
  });

  slateConcreteMat.userData.metresPerTile = 3.2;
  oliveConcreteMat.userData.metresPerTile = 2.5;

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

  const panes = Array.from({ length: 16 }, (_, tile) => {
    const pane = batch.shape(new THREE.PlaneGeometry());
    const uv = pane.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (tile % 4 + 0.015 + 0.97 * uv.getX(i)) / 4,
        (Math.floor(tile / 4) + 0.015 + 0.97 * uv.getY(i)) / 4);
    }
    return pane;
  });
  for (const b of buildingSpecs) {
    const frame = yard.at(b.x, -0.035, b.z, b.rotY);
    frame.box(finishes.concrete, 0, -1.64, 0, b.w + 1.8, 3.2, b.d + 1.8);
    buildModularPortBuilding(frame, finishes, {
      width: b.w, depth: b.d, floors: b.floors, wall: b.mat, cladding: corrugatedMat,
      panes, glass: windowMat, emitters: quayEmitters, berth: b.berth,
    });
    buildingFootprints.push({ x: b.x, z: b.z, rx: b.w * 0.55, rz: b.d * 0.55 });
  }

  const ochre = metal(0x987343, 0.58, 0.35);
  const mistSteel = metal(0x5b646d, 0.42, 0.56);
  const cranePlacements: [number, number, number, number][] = [
    [102, 26, -0.9, 0.88], [175, -40, -1.75, 1.06], [174, -184, -2.4, 0.94],
    [72, -162, 2.2, 0.9], [-152, -200, 0.7, 1], [-112, 28, 1.3, 0.85],
    [22, -142, 0.4, 0.85], [-26, 224, -1.28, 0.64], [-6, 242, -1.04, 0.56],
  ];
  cranePlacements.forEach(([x, z, yaw, scale], i) => {
    const crane = yard.at(x, 0, z, yaw, scale);
    crane.box(finishes.concrete, 0, -2.02, 0, 9.5, 4, 15);
    const tone = i >= 7 ? mistSteel : i % 2 ? ochre : finishes.rust;
    buildHarborCrane(crane, finishes, tone);
  });
  // Timber quay beneath the two distant outer-roadstead cranes across open water from Motor Pool.
  timberPier(yard.at(-16, -0.56, 228, 0.77), finishes, 5.5, 34);

  // 8. STACKED SHIPPING CONTAINERS (Instanced for crisp draw-call efficiency!)
  const containerColors = [0x823a31, 0x384e5e, 0x9b7239, 0x455649, 0x8f9496, 0x5c3e45];
  const containerGeo = new THREE.BoxGeometry(5.92, 2.45, 2.34);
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
  const tmpCol = new THREE.Color(), dummy = new THREE.Object3D();
  containerCoords.forEach(([x, y, z, rot, s], idx) => {
    const frame = yard.at(x, y, z, rot);
    for (const side of [-1, 1]) {
      for (const level of [-1, 1]) {
        frame.box(finishes.steel, 0, level * 1.22, side * 1.19, 5.98, 0.09, 0.09);
      }
      for (const end of [-1, 1]) {
        frame.box(finishes.steel, end * 2.95, 0, side * 1.18, 0.12, 2.47, 0.12);
        for (const level of [-1, 1]) frame.box(finishes.zinc, end * 2.93, level * 1.20, side * 1.16, 0.19, 0.16, 0.18);
      }
      frame.post(finishes.zinc, 3.0, 0, side * 0.59, 0.035, 2.28);
    }
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    containerInst.setMatrixAt(idx, dummy.matrix);
    tmpCol.setHex(containerColors[s % containerColors.length]);
    containerInst.setColorAt(idx, tmpCol);
  });
  group.add(containerInst);

  const canvas = new THREE.MeshStandardMaterial({ color: 0xd9cfb1, roughness: 0.91, side: THREE.DoubleSide });
  const panel = batch.shape(awningPanel());
  const market = road.sampleAtT(0.406);
  // Align the six joined awnings to their common pile deck at the dispatch waypoint.
  const marketPos = market.point.clone().addScaledVector(market.right, -15);
  const marketYaw = Math.atan2(market.tangent.x, market.tangent.z) - Math.PI / 2;
  buildMarket(yard.at(marketPos.x, 0.16, marketPos.z, marketYaw), finishes, panel, canvas, 6, quayEmitters);
  buildMarket(yard.at(27, -0.38, 148, 0.18), finishes, panel, canvas, 3, quayEmitters);
  timberPier(yard.at(24, -0.48, 151), finishes, 2.6, 16.2);
  buildLockEdges(road, yard, finishes);

  const streetLamps: StreetLamp[] = [];
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xffefd5, emissive: 0xffb56b, emissiveIntensity: 2.8, roughness: 0.24,
  });
  const poolMat = new THREE.MeshBasicMaterial({
    color: 0xffcd91, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.13, depthWrite: false,
  });
  const mistMap = new THREE.DataTexture(new Uint8Array([
    0,0,0,255, 5,5,5,255, 38,38,38,255, 84,84,84,255,
    145,145,145,255, 196,196,196,255, 220,220,220,255, 0,0,0,255,
  ]), 1, 8);
  mistMap.magFilter = THREE.LinearFilter;
  mistMap.minFilter = THREE.LinearFilter;
  mistMap.needsUpdate = true;
  const mist = new THREE.MeshBasicMaterial({
    alphaMap: mistMap, color: 0xffc190, opacity: 0.04, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide,
  });
  const cone = batch.shape(new THREE.ConeGeometry(1, 1, 24, 1, true));
  const pole = batch.shape(new THREE.CylinderGeometry(0.076, 0.14, 6.55, 10));
  const head = batch.shape(new RoundedBoxGeometry(0.49, 0.20, 0.85, 2, 0.085));
  // Soft radial atmospheric sodium-amber lamp halo sprite (cinematic wet coastal streetlamp bloom!)
  const haloCv = document.createElement('canvas');
  haloCv.width = 128; haloCv.height = 128;
  const hx = haloCv.getContext('2d')!;
  const hGrad = hx.createRadialGradient(64, 64, 3, 64, 64, 62);
  hGrad.addColorStop(0, 'rgba(255, 242, 212, 0.95)');
  hGrad.addColorStop(0.24, 'rgba(255, 200, 130, 0.45)');
  hGrad.addColorStop(0.58, 'rgba(255, 168, 88, 0.12)');
  hGrad.addColorStop(1, 'rgba(255, 150, 70, 0.0)');
  hx.fillStyle = hGrad;
  hx.fillRect(0, 0, 128, 128);
  const lampHaloTex = new THREE.CanvasTexture(haloCv);
  lampHaloTex.colorSpace = THREE.SRGBColorSpace;
  const lampHaloMat = new THREE.SpriteMaterial({
    map: lampHaloTex,
    color: 0xffd296,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (let i = 0; i < 34; i++) {
    const s = road.sampleAtT(i / 34), side = i % 2 === 0 ? 1 : -1;
    const base = s.point.clone().addScaledVector(s.right, side * (road.roadWidth / 2 + 1.05));
    const lamp = yard.at(base.x, 0.20, base.z, Math.atan2(-s.right.x * side, -s.right.z * side));
    lamp.box(finishes.concrete, 0, 0.22, 0, 0.69, 0.44, 0.69);
    lamp.box(finishes.iron, 0, 0.47, 0, 0.49, 0.085, 0.49);
    lamp.piece(pole, finishes.zinc, 0, 3.74, 0, 1, 1, 1);
    const bends: XYZ[] = [[0, 6.89, 0], [0, 7.18, 0.13], [0, 7.40, 0.48], [0, 7.48, 1.03], [0, 7.39, 1.72], [0, 7.22, 2.24]];
    for (let j = 1; j < bends.length; j++) lamp.beam(finishes.zinc, bends[j - 1], bends[j], 0.072, true);
    lamp.piece(head, finishes.iron, 0, 7.19, 2.27, 1, 1, 1);
    lamp.piece(head, bulbMat, 0, 7.096, 2.29, 0.79, 0.46, 0.83);
    lamp.piece(head, poolMat, 0, 7.075, 2.29, 0.88, 0.49, 0.87);
    lamp.piece(cone, mist, 0, 4.8, 2.29, 1.32, 4.5, 1.32);
    const lampPos = lamp.world(0, 7.06, 2.29);
    streetLamps.push({ position: lampPos, bulbMat, poolMat });
    const halo = new THREE.Sprite(lampHaloMat);
    halo.position.copy(lampPos);
    halo.scale.set(3.4, 3.4, 1);
    group.add(halo);
  }
  batch.finish();

  // Gentle diffused sky-fill solely for Stage 2 Motor Pool (no point-light specular blobs on wheels or glass!)
  const garageKey = new THREE.DirectionalLight(0xe4edf4, 0.52);
  garageKey.position.set(motorPoolOrigin.x - 10, 14, motorPoolOrigin.z - 12);
  const garageTarget = new THREE.Object3D();
  garageTarget.position.set(motorPoolOrigin.x, 0.65, motorPoolOrigin.z);
  garageKey.target = garageTarget;
  const garageLights: THREE.Light[] = [garageKey];
  group.add(garageTarget, garageKey);

  // Reuse the four local lights for the nearest active fixtures, including bay interiors.
  const emitters = [
    ...streetLamps.map(lamp => ({ position: lamp.position, color: 0xffb35c, radius: 0.22, power: 26 })),
    ...quayEmitters,
  ];
  const nearest = emitters.map(emitter => ({ emitter, distance: Infinity }));
  const waterLights = Array.from({ length: 8 }, () => ({
    position: new THREE.Vector3(), color: 0, power: 0, radius: 0,
  }));
  const dynamicLampLights = Array.from({ length: 4 }, () => {
    const light = new THREE.PointLight(0xffb054, 18, 32, 1.7);
    scene.add(light);
    return light;
  });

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

  // 13. DIEGETIC MISSION WAYPOINT BEACON (Ultra-subtle cinematic amber ring — never overpowers Night Watch!)
  const waypointMarker = new THREE.Group();
  const wpRingMat = new THREE.MeshBasicMaterial({
    color: 0xffb84d,
    transparent: true,
    opacity: 0.11,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const wpRing = new THREE.Mesh(new THREE.RingGeometry(2.78, 2.84, 48), wpRingMat);
  wpRing.rotation.x = -Math.PI / 2;
  wpRing.position.y = 0.06;
  waypointMarker.add(wpRing);

  const wpInnerMat = new THREE.MeshBasicMaterial({
    color: 0xffb84d,
    transparent: true,
    opacity: 0.06,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const wpBeam = new THREE.Mesh(new THREE.RingGeometry(1.82, 1.86, 40), wpInnerMat);
  wpBeam.rotation.x = -Math.PI / 2;
  wpBeam.position.y = 0.058;
  waypointMarker.add(wpBeam);
  group.add(waypointMarker);

  // 14. 3D FALLING RAIN STREAK VOLUME (Subtle fine coastal drizzle wisps following camera!)
  const rainCount = 640;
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
    color: 0xbacbd6,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  scene.add(rainLines);

  // Load Blender 5.3.0 high-poly hero harbor props (LockLantern, CableDrum, Bollards, Fractured Basalt)
  new GLTFLoader().load(
    `${import.meta.env.BASE_URL}assets/models/harbor_props.glb`,
    (gltf) => {
      const srcLantern = gltf.scene.getObjectByName('LockLantern');
      const srcDrum = gltf.scene.getObjectByName('CableDrum');
      const srcBollard = gltf.scene.getObjectByName('Bollard');
      const srcRockA = gltf.scene.getObjectByName('BreakwaterRockA');
      const srcRockB = gltf.scene.getObjectByName('BreakwaterRockB');

      // Hero green-enamel lock tank bulkhead lantern right along South Lock curve (frame_03.jpg!)
      if (srcLantern) {
        for (const [lt, side] of [[0.036, 1], [0.068, 1], [0.96, 1]] as const) {
          const s = road.sampleAtT(lt);
          const pos = s.point.clone().addScaledVector(s.right, side * (road.roadWidth * 0.5 + 1.35));
          const inst = srcLantern.clone(true);
          inst.position.set(pos.x, 0.78, pos.z);
          inst.rotation.y = Math.atan2(-s.right.x * side, -s.right.z * side);
          inst.scale.setScalar(1.25);
          group.add(inst);
        }
      }
      // Hero Blender cable drums inside Berth 06 & Cable Winding glowing garage bays
      if (srcDrum) {
        for (const [dx, dz, rot] of [[151.5, -72, -Math.PI / 2], [150.5, -132, -Math.PI / 2], [24, -246.5, 0]] as const) {
          const inst = srcDrum.clone(true);
          inst.position.set(dx, 0.0, dz);
          inst.rotation.y = rot;
          group.add(inst);
        }
      }
      // Cast-iron maritime bollards framing Motor Pool waterfront quay (frame_02.jpg)
      if (srcBollard) {
        for (const [bx, bz] of [[12, 68.5], [22, 68.5], [33, 68.5], [43, 68.5]] as const) {
          const inst = srcBollard.clone(true);
          inst.position.set(bx, 0.0, bz);
          group.add(inst);
        }
      }
      // Fractured wet coastal granite-slate rocks hugging the Motor Pool breakwater waterline (never pitch-black!)
      if (srcRockA && srcRockB) {
        const coastalSlateMat = new THREE.MeshStandardMaterial({
          color: 0x6b757c,
          map: textures.concreteMap,
          normalMap: textures.concreteNormal,
          normalScale: new THREE.Vector2(0.48, 0.48),
          roughness: 0.46,
          metalness: 0.08,
          envMapIntensity: 1.5,
        });
        for (let i = 0; i < 16; i++) {
          const u = i / 15;
          const rx = THREE.MathUtils.lerp(-22, 58, u);
          const rz = 74.2 + Math.sin(u * Math.PI * 3.1) * 2.8;
          const inst = (i % 2 === 0 ? srcRockA : srcRockB).clone(true);
          inst.traverse((c) => {
            if (c instanceof THREE.Mesh) {
              c.material = coastalSlateMat;
              c.receiveShadow = true;
            }
          });
          inst.position.set(rx, -0.92 + seeded(i * 5.3) * 0.36, rz);
          inst.rotation.set(0, seeded(i * 9.1) * Math.PI * 2, 0);
          inst.scale.set(
            1.15 + seeded(i * 3.7) * 0.85,
            0.78 + seeded(i * 4.1) * 0.52,
            1.1 + seeded(i * 2.9) * 0.85,
          );
          group.add(inst);
        }
      }
    },
    undefined,
    () => { /* Optional Blender hero prop enhancement */ },
  );

  // Lamp brightness & weather sync
  let currentLampStrength = 0.8;
  function setWeatherVisuals(preset: WeatherPreset): void {
    currentLampStrength = preset.lampStrength;
    water.setWeather(preset.wind, preset.rain);
    const wu = (water.mesh.material as THREE.ShaderMaterial).uniforms;
    wu.body.value.setHex(preset.waterBody);
    wu.sky.value.setHex(preset.waterSky);

    windowMat.emissiveIntensity = preset.windowGlow;
    rainMat.opacity = Math.min(0.13, preset.rain * 0.11);

    bulbMat.emissiveIntensity = 1.6 + preset.lampStrength * 2.2;
    poolMat.opacity = 0.08 + preset.lampStrength * 0.04;
    lampHaloMat.opacity = THREE.MathUtils.clamp(0.26 + preset.lampStrength * 0.24 + preset.rain * 0.08, 0.22, 0.68);
    shafts.opacity = 0.032 + 0.028 * preset.sunIntensity;
    mist.opacity = 0.018 + preset.rain * 0.028 + preset.lampStrength * 0.011;
  }

  function setWaypointPosition(pos: THREE.Vector3): void {
    waypointMarker.position.set(pos.x, 0, pos.z);
  }

  function setStageMode(mode: 'crew' | 'garage' | 'drive'): void {
    const isCrew = mode === 'crew';
    const isGarage = mode === 'garage';
    for (const l of controlRoomLights) l.visible = isCrew;
    for (const l of garageLights) l.visible = isGarage;
    shafts.visible = isCrew;
    waypointMarker.visible = mode === 'drive';
    rainLines.visible = mode !== 'crew';
  }

  function update(time: number, dt: number, focusPos: THREE.Vector3, rainAmount: number): void {
    water.setTime(time);

    for (const item of nearest) item.distance = item.emitter.position.distanceToSquared(focusPos);
    nearest.sort((a, b) => a.distance - b.distance);
    for (let i = 0; i < dynamicLampLights.length; i++) {
      const light = dynamicLampLights[i], source = nearest[i].emitter;
      light.position.copy(source.position);
      light.color.setHex(source.color);
      light.intensity = source.power * (0.5 + currentLampStrength * 0.7);
    }
    for (let i = 0; i < waterLights.length; i++) {
      const source = nearest[i].emitter, light = waterLights[i];
      light.position.copy(source.position);
      light.color = source.color;
      light.radius = source.radius;
      light.power = source.power * (0.5 + currentLampStrength * 0.7);
    }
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

  // Capture ownership before main.ts attaches a crew actor or a user-supplied GLB.
  const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>();
  const instances: THREE.InstancedMesh[] = [];
  const borrowed = new Set(Object.values(textures)), localMaps = new Set<THREE.Texture>();
  group.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    geometries.add(object.geometry);
    if (object instanceof THREE.InstancedMesh) instances.push(object);
    const list = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of list) materials.add(material);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (value instanceof THREE.Texture && !borrowed.has(value)) localMaps.add(value);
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
      geometries.forEach(g => g.dispose());
      materials.forEach(m => m.dispose());
      instances.forEach(mesh => mesh.dispose());
      localMaps.forEach(map => map.dispose());
      for (const light of controlRoomLights) light.dispose();
      for (const light of garageLights) light.dispose();
      lampHaloTex.dispose();
      lampHaloMat.dispose();
      rainGeo.dispose();
      rainMat.dispose();
      dynamicLampLights.forEach((l) => scene.remove(l));
      scene.remove(rainLines);
      scene.remove(group);
    },
  };
}
