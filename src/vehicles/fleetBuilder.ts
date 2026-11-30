import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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
      { id: 'graphite', label: 'Graphite · Sounding', paint: '#7e878f', trim: '#252a2e', metalness: 0.72, roughness: 0.18, clearcoat: 1.0 },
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

type Material = THREE.Material;
type Point = THREE.Vector3;
type Section = ReturnType<ReturnType<typeof bodySections>>;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const mix = THREE.MathUtils.lerp;
const smooth = THREE.MathUtils.smoothstep;
const pi = Math.PI;

function part(group: THREE.Group, geo: THREE.BufferGeometry, mat: Material, at?: Point) {
  const mesh = new THREE.Mesh(geo, mat);
  if (at) mesh.position.copy(at);
  group.add(mesh);
  return mesh;
}

function bevel(group: THREE.Group, mat: Material, at: Point, w: number, h: number, d: number, r: number) {
  return part(group, new RoundedBoxGeometry(w, h, d, 2, r), mat, at);
}

function oval(group: THREE.Group, mat: Material, at: Point, x: number, y: number, z: number) {
  const mesh = part(group, new THREE.SphereGeometry(1, 20, 12), mat, at);
  mesh.scale.set(x, y, z);
  return mesh;
}

function tube(group: THREE.Group, mat: Material, path: Point[], radius: number, closed = false) {
  const curve = new THREE.CatmullRomCurve3(path, closed);
  return part(group, new THREE.TubeGeometry(curve, Math.max(8, path.length * 3), radius, 8, closed), mat);
}

function grid(cols: number, rows: number, point: (u: number, t: number) => Point, reverse = false) {
  const xyz: number[] = [], uv: number[] = [], ix: number[] = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const u = i / cols, t = j / rows;
      point(u, t).toArray(xyz, xyz.length);
      uv.push(u, t);
      if (i < cols && j < rows) {
        const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 1, d = c + 1;
        ix.push(...(reverse ? [a,c,b,b,c,d] : [a,b,c,b,d,c]));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ix);
  g.computeVertexNormals();
  return g;
}

// Consolidate only fixed siblings. Hinges, steering uprights, optics and the switchable cabin
// keep their own transforms/material bindings. Indexed grids retain their welded normals.
function batch(group: THREE.Group) {
  const sets = new Map<Material, THREE.Mesh[]>();
  for (const obj of group.children) {
    if (!(obj instanceof THREE.Mesh) || Array.isArray(obj.material)) continue;
    const set = sets.get(obj.material) ?? [];
    set.push(obj);
    sets.set(obj.material, set);
  }
  for (const [mat, meshes] of sets) {
    if (meshes.length < 2) continue;
    const pieces = meshes.map(mesh => {
      mesh.updateMatrix();
      const g = mesh.geometry;
      g.applyMatrix4(mesh.matrix);
      if (!g.index) g.setIndex(Array.from({length: g.attributes.position.count}, (_, i) => i));
      return g;
    });
    const merged = mergeGeometries(pieces);
    group.remove(...meshes);
    pieces.forEach(g => g.dispose());
    part(group, merged, mat);
  }
}

// The same stamping locates the shut lines, the greenhouse seals and the wheel opening.
function stamping(design: VehicleDesign, clearance: number) {
  const sample = bodySections(design, clearance);
  const h = design.length / 2, c = design.cabin;
  const flare = (z: number) => Math.max(...design.axles.map(([az, r]) => Math.exp(-(((z - az) / (r * 1.5)) ** 2))));
  const bed = (z: number) => design.id === 'latch'
    ? smooth(z, -h + .09, -h + .15) * (1 - smooth(z, c.back - .14, c.back - .08)) : 0;
  const well = (z: number) => smooth(z, c.back + .24, c.back + .28) * (1 - smooth(z, c.front - .18, c.front - .14));
  const endZ = (z: number, f: number) => z - Math.sign(z) * .093 * f ** 4 * smooth(Math.abs(z), h - .38, h);
  function deck(s: Section, f: number) {
    const muscle = flare(s.z);
    const hood = smooth(s.z, c.front - .08, c.front + .18);
    // Broad crown between two narrow, longitudinal fender crests.
    const crest = Math.max(s.deck - .018, s.shoulder + .027, s.wheelOpening + .049);
    const top = mix(s.deck, crest, smooth(f, .4, .80))
      + hood * .018 * Math.exp(-((f - .30) ** 2) / .065)
      + muscle * .027 * Math.exp(-((f - .82) ** 2) / .009)
      - .019 * smooth(f, .84, .93);
    const recess = Math.max(well(s.z), bed(s.z)) * (1 - smooth(f, .705, .83));
    const floor = bed(s.z) > 0 ? s.rocker + .26 : s.rocker + .075;
    return v(f * s.halfWidth, mix(top, floor, recess), endZ(s.z, f));
  }
  function flank(s: Section, t: number) {
    // t measures height on the untrimmed die. The arch clips this surface without
    // redistributing its shoulder/belt normals over the remaining metal.
    const top = deck(s, .93), m = flare(s.z);
    const profile = [
      [0,.928], [.045,.96], [.105,.976], [.16,.972], [.23,.956], [.39,.973],
      [.56,.986], [.68,.993], [.72,1.001], [.746,.992], [.82,.998], [.90,.994],
      [.94,.983], [.97,.963], [1,.93],
    ];
    const j = Math.max(1, profile.findIndex(p => p[0] >= t));
    const a = profile[j-1], b = profile[j];
    const y = mix(s.rocker, top.y, t);
    const lip = .035 * m * Math.exp(-((y - s.wheelOpening - .024) ** 2) / .0016);
    const x = s.halfWidth * mix(a[1], b[1], (t-a[0])/(b[0]-a[0])) + lip * (1 - smooth(t,.91,1));
    return v(x, y, endZ(s.z, x / s.halfWidth));
  }
  return { sample, deck, flank, well, bed, endZ };
}
type Stamping = ReturnType<typeof stamping>;

const sideSteps = [0,.045,.105,.16,.23,.39,.56,.68,.72,.746,.82,.90,.94,.97,1];
const deckSteps = [.90,.87,.83,.80,.765,.72,.705,.65,.57,.52,.512,.505,.44,.35,.24,.12,0];
const podInner = .52, podOuter = .87;
function buildShell(design: VehicleDesign, die: Stamping, clearance: number, traffic: boolean) {
  const h = design.length / 2, c = design.cabin;
  const stations = [-h,h,...design.body.map(row => row[0]*h),
    c.back+.24,c.back+.28,c.front-.18,c.front-.14, -h+.09,-h+.15,c.back-.14,c.back-.08,
    h-.70,h-.30,c.front+.08,h-.16];
  const n = traffic ? 72 : 104;
  for (let i=0;i<=n;i++) stations.push(-h*Math.cos(pi*i/n));
  for (const [z,r] of design.axles) {
    for (let i=0;i<=28;i++) stations.push(z+(r+clearance)*Math.cos(pi*i/28));
  }
  const zs = stations.filter(z=>z>=-h && z<=h).sort((a,b)=>a-b).filter((z,i,all)=>!i || z-all[i-1]>.00001);
  const half = sideSteps.length + deckSteps.length;
  const cols = 2 * half - 1;
  const pos: number[] = [], normalPos: number[] = [], uv: number[] = [], ix: number[] = [], full: number[] = [];
  const normalSample: [number,number,number][] = [];
  zs.forEach((z,j) => {
    const s=die.sample(z), crest=die.deck(s,.93);
    const cut=THREE.MathUtils.clamp((s.wheelOpening-s.rocker)/(crest.y-s.rocker),0,1);
    for(let i=0;i<cols;i++) {
      const k=Math.min(i,cols-1-i), sign=i<half?-1:1;
      const isSide=k<sideSteps.length;
      const t=sideSteps[k], f=deckSteps[k-sideSteps.length];
      const rest=isSide?die.flank(s,t):die.deck(s,f);
      const p=isSide && t<cut?die.flank(s,cut):rest.clone();
      const hoodLine=!isSide && f===.512 && z>=c.front+.08 && z<=h-.16;
      if(hoodLine) p.y-=.005;
      normalPos.push(sign*rest.x,rest.y,rest.z);
      pos.push(sign*p.x,p.y,p.z);
      uv.push(i/(cols-1)*2,z/design.length*4);
      const above=sideSteps.findIndex(val=>val>=cut);
      if(isSide && t<cut && above>0) {
        const a=above-1,b=above, row=j*cols;
        normalSample.push([row+(sign<0?a:cols-1-a),row+(sign<0?b:cols-1-b),(cut-sideSteps[a])/(sideSteps[b]-sideSteps[a])]);
      } else normalSample.push([j*cols+i,j*cols+i,0]);
      if(i===cols-1 || j===zs.length-1) continue;
      const a=j*cols+i,b=a+1,d=a+cols;
      const quad=[a,d,b,b,d,d+1];
      full.push(...quad);
      const nextK=Math.min(i+1,cols-2-i);
      const f2=deckSteps[nextK-sideSteps.length];
      if(design.survey && z>=h-.70 && zs[j+1]<=h-.30 && f>=podInner && f<=podOuter && f2>=podInner && f2<=podOuter) continue;
      ix.push(...quad);
    }
  });
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(normalPos,3));
  geo.setIndex(full);
  geo.computeVertexNormals();
  const uncut=geo.attributes.normal;
  const normals:number[]=[];
  for(const [a,b,t] of normalSample) {
    v(mix(uncut.getX(a),uncut.getX(b),t),mix(uncut.getY(a),uncut.getY(b),t),mix(uncut.getZ(a),uncut.getZ(b),t)).normalize().toArray(normals,normals.length);
  }
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(ix);
  return geo;
}

// Low, radiused bands follow the plan-view curvature of each end stamping.
function band(g: THREE.Group, m: Material, width: number, height: number, depth: number,
  centre: (x: number) => Point, facing: number) {
  const sections=36;
  return part(g,grid( sections,16,(u,t)=>{
    const x=(2*u-1)*width, a=t*2*pi;
    const power=(n:number)=>Math.sign(n)*Math.abs(n)**.42;
    const p=centre(x);
    const end=1-.32*smooth(Math.abs(x)/width,.93,1);
    return p.add(v(0,height*.5*end*power(Math.cos(a)),facing*depth*.5*power(Math.sin(a))));
  },facing>0),m);
}

function buildCabin(entry: FleetCatalogEntry, die: Stamping, paint: Material, trim: Material,
  rubber: Material, glass: Material, interior: Material, steel: Material) {
  const g=new THREE.Group(), c=entry.design.cabin;
  const roofWidth=(u:number)=>c.width*mix(c.topBack,c.topFront,u);
  function perimeter(u:number,t:number) {
    const z=mix(c.back,c.front,u), s=die.sample(z);
    // The side seal overlaps the sill even when the cabin floor is deeply drawn.
    const base=die.deck(s,.855), rw=roofWidth(u);
    return v(mix(base.x,rw,t)+.018*Math.sin(pi*t),mix(base.y-.012,c.roof,t),
      mix(z,mix(c.rearTop,c.frontTop,u),t));
  }
  function endGlass(front:boolean,x:number,t:number) {
    const edge=perimeter(front?1:0,t);
    const z=front?c.front:c.back, s=die.sample(z);
    const crown=1-x*x;
    const baseY=die.deck(s,Math.abs(x)*.855).y;
    return v(edge.x*x,mix(baseY-.006,c.roof+c.crown*crown,t),
      edge.z+(front?1:-1)*.048*crown*Math.sin(pi*t));
  }
  function roof(u:number,t:number) {
    const x=2*u-1;
    return v(x*roofWidth(t),c.roof+c.crown*(1-x*x)+.012*Math.sin(pi*t),
      mix(c.rearTop,c.frontTop,t));
  }
  part(g,grid(24,18,roof,true),paint);
  const samples=(fn:(t:number)=>Point,n=10)=>Array.from({length:n+1},(_,i)=>fn(i/n));
  for(const front of [false,true]) {
    const pane=(u:number,t:number)=>endGlass(front,2*u-1,t);
    if(!front && entry.id==='parcel') {
      part(g,grid(20,12,pane,!front),paint);
      for(const side of [-1,1]) {
        const patch=(u:number,t:number)=>{
          const p=endGlass(false,side*mix(.055,.875,u),mix(.20,.89,t));
          p.z-=.012;
          return p;
        };
        part(g,grid(12,10,patch,side>0),glass);
        const border=[...samples(u=>patch(u,0)),...samples(t=>patch(1,t)).slice(1),
          ...samples(u=>patch(1-u,1)).slice(1),...samples(t=>patch(0,1-t)).slice(1,-1)];
        tube(g,rubber,border,.018,true);
        const handle=endGlass(false,side*.16,.12);
        bevel(g,rubber,handle.add(v(0,0,-.026)),.035,.13,.036,.014);
      }
      tube(g,rubber,samples(t=>endGlass(false,0,t).add(v(0,0,-.012))),.008);
    } else part(g,grid(22,14,pane,!front),glass);
    for(const t of [0,1]) tube(g,rubber,samples(u=>pane(u,t)),t?.017:.023);
    for(const side of [-1,1]) {
      const edge=(t:number)=>endGlass(front,side,t);
      tube(g,rubber,samples(edge),.033);
      // Tapered sail stamping overlaps both glass edges and ends in the roof header.
      part(g,grid(8,14,(u,t)=>{
        const p=edge(t), w=(front?.047:c.pillar*.44)*mix(1.22,.60,t);
        p.x+=side*(.012+.016*Math.sin(pi*u)-w*.47*(1-u));
        p.z+=(front?-1:1)*(u-.32)*w;
        return p;
      },front===(side<0)),paint);
    }
    if(!front && entry.id!=='parcel' && entry.id!=='latch') {
      const wiper=samples(u=>endGlass(false,mix(-.55,.49,u),.12+.04*u).add(v(0,.013,-.014)),6);
      tube(g,rubber,wiper,.009);
      tube(g,trim,[endGlass(false,.18,.025),wiper[3],wiper[4]],.010);
    }
  }
  for(const side of [-1,1]) {
    const windowPoint=(u:number,t:number)=>{
      const p=perimeter(u,t);p.x*=side;return p;
    };
    const isVan=entry.id==='parcel';
    const split=isVan?.57:.44;
    for(const [from,to] of [[0,split],[split,1]]) {
      const mat=isVan && !from?paint:glass;
      part(g,grid(14,10,(u,t)=>windowPoint(mix(from,to,u),t),side>0),mat);
    }
    for(const t of [0,1]) tube(g,rubber,samples(u=>windowPoint(u,t)),.017);
    part(g,grid(4,12,(u,t)=>windowPoint(split+(u-.5)*.037,t).add(v(side*.008,0,0)),side>0),rubber);
    const base=windowPoint(.92,.05);
    tube(g,trim,[base,base.clone().add(v(side*.08,.012,-.025)),base.clone().add(v(side*.13,.061,-.038))],.022);
    const cap=base.clone().add(v(side*.164,.074,-.038));
    oval(g,paint,cap,.108,.055,.091);
    oval(g,rubber,cap.clone().add(v(0,0,-.047)),.095,.046,.045);
    oval(g,steel,cap.clone().add(v(0,.002,-.067)),.079,.036,.028);
  }
  const seatZ=mix(c.back,c.front,.52), seatY=die.sample(seatZ).deck-.12;
  for(const side of [-1,1]) {
    const x=side*c.width*.52;
    bevel(g,interior,v(x,seatY-.16,seatZ),.42,.13,.44,.055);
    bevel(g,interior,v(x,seatY+.02,seatZ-.18),.415,.44,.14,.065).rotation.x=-.15;
    bevel(g,interior,v(x,Math.min(c.roof-.13,seatY+.285),seatZ-.22),.22,.14,.115,.045);
  }
  // Dark interior rear bulkhead & parcel shelf so no bright painted inner wall peeks through windshield!
  bevel(g,interior,v(0,seatY-.06,c.back+.28),c.width*1.76,.36,.28,.04);
  bevel(g,interior,v(0,seatY-.22,(c.back+c.front)*.5),c.width*1.82,.10,c.front-c.back-.22,.03);
  const dashY=die.sample(c.front).deck+.012;
  bevel(g,interior,v(0,dashY,c.front-.14),c.width*2,.14,.28,.063);
  const rim=part(g,new THREE.TorusGeometry(.15,.015,10,44),rubber,v(c.width*.51,dashY-.028,c.front-.39));
  rim.rotation.x=-.32;
  tube(g,interior,[rim.position.clone(),rim.position.clone().add(v(0,-.055,.12)),v(c.width*.51,dashY-.06,c.front-.12)],.037);
  return g;
}

function wheel(radius: number, width: number, rimRatio: number, side: number, textures: TextureBank,
  steel: Material, alloy: Material, caliperMat: Material, rugged: boolean, traffic: boolean) {
  const upright=new THREE.Group(), hub=new THREE.Group();
  upright.add(hub);
  const rr=radius*rimRatio, w=width/2;
  const lathe=(profile:number[][],mat:Material,n=traffic?36:56) => {
    const geo=new THREE.LatheGeometry(profile.map(([r,x])=>new THREE.Vector2(r,x)),n);
    geo.rotateZ(-side*pi/2);
    return part(hub,geo,mat);
  };
  const rubber=new THREE.MeshStandardMaterial({color:0x242527,roughness:.83,normalMap:textures.tireNormal,normalScale:new THREE.Vector2(.5,.5)});
  lathe([[rr*.94,-w*.84],[rr*1.025,-w*.90],[mix(rr,radius,.34),-w],[radius*.905,-w*1.012],
    [radius*.964,-w*.93],[radius*.993,-w*.76],[radius,-w*.52],[radius,w*.52],[radius*.993,w*.76],
    [radius*.964,w*.93],[radius*.905,w*1.012],[mix(rr,radius,.34),w],[rr*1.025,w*.90],[rr*.96,w*.85]],rubber);
  lathe([[rr*.88,-w*.76],[rr*.985,-w*.78],[rr,w*.90],[rr*1.017,w*.947],[rr*1.004,w*.991],
    [rr*.957,w*.988],[rr*.929,w*.936],[rr*.90,w*.67],[rr*.87,w*.29]],alloy);
  const ring=(r:number,t:number,x:number,m:Material)=>{
    const mesh=part(hub,new THREE.TorusGeometry(r,t,6,traffic?36:56),m,v(side*x,0,0)); mesh.rotation.y=pi/2;
  };
  ring(radius*.88,.0023,w*1.006,rubber);
  ring(rr*1.075,.003,w*.957,rubber);
  if(rugged) {
    for(let i=0;i<(traffic?20:34);i++) {
      const a=i*2*pi/(traffic?20:34);
      for(const s of [-1,1]) {
        const lug=part(hub,new THREE.BoxGeometry(width*.46,.022,.048),rubber,v(s*w*.55,Math.cos(a)*radius*.992,Math.sin(a)*radius*.992));
        lug.rotation.order='XYZ';lug.rotation.x=a;lug.rotation.y=s*.29;
      }
    }
  }
  // A dished forged spoke sweeps circumferentially as it rises toward the outer lip.
  for(let i=0;i<6;i++){
    const angle=i*pi/3;
    const spoke=grid(10,8,(u,t)=>{
      const a=2*pi*u, r=mix(rr*.16,rr*.946,t);
      const sweep=.073*Math.sin(pi*t)+.075*t;
      const tangent=rr*mix(.135,.064,t)*Math.cos(a);
      const y=r*Math.cos(angle+sweep)-tangent*Math.sin(angle+sweep);
      const z=r*Math.sin(angle+sweep)+tangent*Math.cos(angle+sweep);
      return v(side*(w*mix(.34,.88,t*t)+rr*.052*Math.sin(a)),y,z);
    },side<0);
    part(hub,spoke,alloy);
  }
  lathe([[0,w*.01],[rr*.31,w*.01],[rr*.325,w*.27],[rr*.29,w*.42],[rr*.16,w*.46],[0,w*.46]],alloy);
  lathe([[0,w*.46],[rr*.147,w*.46],[rr*.142,w*.494],[rr*.12,w*.51],[0,w*.51]],steel);
  for(let i=0;i<5;i++){
    const a=i*2*pi/5;
    const bolt=part(hub,new THREE.CylinderGeometry(.010,.012,.014,6),steel,v(side*w*.45,rr*.232*Math.cos(a),rr*.232*Math.sin(a)));
    bolt.rotation.z=pi/2;
  }
  // The circular through-holes are cut into the swept annulus itself.
  const rotor=new THREE.Shape();
  rotor.absarc(0,0,rr*.78,0,2*pi,false);
  const bore=new THREE.Path();bore.absarc(0,0,rr*.27,0,2*pi,true);rotor.holes.push(bore);
  const holes=traffic?8:18;
  for(let i=0;i<holes;i++) for(const row of [0,1]) {
    const a=2*pi*(i+.35*row)/holes,r=rr*(.58+.105*row);
    const drill=new THREE.Path();drill.absarc(r*Math.cos(a),r*Math.sin(a),.0045,0,2*pi,true);rotor.holes.push(drill);
  }
  const disc=new THREE.ExtrudeGeometry(rotor,{depth:.012,bevelEnabled:false,curveSegments:traffic?3:5});
  disc.rotateY(side*pi/2);
  part(hub,disc,steel,v(-side*w*.15,0,0));
  ring(rr*.746,.0018,-w*.15+.014,steel);
  const cal=bevel(upright,caliperMat,v(0,rr*.07,-rr*.66),.062,rr*.73,rr*.22,.022);
  cal.rotation.x=-.11;
  for(const y of [-.14,.14]) oval(upright,caliperMat,v(side*.022,rr*(y+.07),-rr*.65),.02,rr*.14,rr*.12);
  // Hub rotation belongs to the caller. Caliper remains in upright-local space.
  batch(hub);batch(upright);
  return {upright,hub};
}

function labelTexture(label:string) {
  const cv=document.createElement('canvas');cv.width=256;cv.height=64;
  const ctx=cv.getContext('2d')!;
  ctx.font='600 43px sans-serif';ctx.fillStyle='#d4d6ce';ctx.textAlign='center';
  ctx.fillText(label.toUpperCase().split('').join(' '),128,49);
  const tex=new THREE.CanvasTexture(cv);tex.colorSpace=THREE.SRGBColorSpace;return tex;
}

function makeRoadGlowTexture() {
  const cv=document.createElement('canvas');cv.width=cv.height=128;
  const ctx=cv.getContext('2d')!,grad=ctx.createRadialGradient(64,64,0,64,64,63);
  grad.addColorStop(0,'rgba(255,164,88,.85)');grad.addColorStop(.45,'rgba(230,100,45,.35)');grad.addColorStop(1,'rgba(160,40,10,0)');
  ctx.fillStyle=grad;ctx.fillRect(0,0,128,128);
  const tex=new THREE.CanvasTexture(cv);tex.colorSpace=THREE.SRGBColorSpace;return tex;
}

export function buildProceduralVehicle(entry: FleetCatalogEntry, textures: TextureBank,
  options: { isTraffic?: boolean; outfitIndex?: number } = {}): BuiltVehicle {
  const traffic=!!options.isTraffic, design=entry.design, c=design.cabin, h=design.length/2;
  const kite=!!design.survey, latch=entry.id==='latch', van=entry.id==='parcel', mica=entry.id==='mica';
  const outfit=entry.outfits[options.outfitIndex??0]??entry.outfits[0];
  const root=new THREE.Group(), chassisGroup=new THREE.Group();root.add(chassisGroup);
  const die=stamping(design,entry.archClearance);
  const paintMaterial=new THREE.MeshPhysicalMaterial({color:outfit.paint,metalness:outfit.metalness,roughness:outfit.roughness,
    clearcoat:outfit.clearcoat,clearcoatRoughness:.075,envMapIntensity:1.55,normalMap:traffic?null:textures.rainBeadNormal,normalScale:new THREE.Vector2(.055,.055)});
  const trimMaterial=new THREE.MeshStandardMaterial({color:outfit.trim,roughness:.50,metalness:.24});
  const rubber=new THREE.MeshStandardMaterial({color:0x131719,roughness:.72,side:THREE.DoubleSide});
  const interior=new THREE.MeshStandardMaterial({color:0x17191c,roughness:.88});
  const steel=new THREE.MeshPhysicalMaterial({color:new THREE.Color(.56,.57,.58),metalness:1,roughness:.27,anisotropy:.52});
  const alloy=new THREE.MeshStandardMaterial({color:0x9da3a8,metalness:1,roughness:.32,side:THREE.DoubleSide});
  const glass=new THREE.MeshPhysicalMaterial({color:0x162228,metalness:.16,roughness:.06,clearcoat:1,
    transparent:true,opacity:.74,depthWrite:false,side:THREE.DoubleSide});
  const lens=glass.clone();lens.color.setHex(0xe5f2fc);lens.opacity=.21;lens.roughness=.055;
  const light=(color:number,emissive:number,intensity:number)=>new THREE.MeshStandardMaterial({color,emissive,emissiveIntensity:intensity,roughness:.20});
  const headlightMat=light(0xf4ebcf,0xffecd0,2),tailBarMat=light(mica?0xa20b21:0xe6541c,mica?0xfa1237:0xff5215,2.1);
  const brakeLensMat=light(0x8f0926,0xc91432,.65);
  const caliperMat=new THREE.MeshStandardMaterial({color:latch?0x74664b:0x954438,metalness:.47,roughness:.38});
  const exteriorCabinGroup=buildCabin(entry,die,paintMaterial,trimMaterial,rubber,glass,interior,steel);
  chassisGroup.add(exteriorCabinGroup);
  const fittings=new THREE.Group();chassisGroup.add(fittings);
  part(chassisGroup,buildShell(design,die,entry.archClearance,traffic),paintMaterial);
  const nose=die.sample(h),tail=die.sample(-h);
  const end=(s:Section,x:number,y:number,offset:number)=>v(x,y,die.endZ(s.z,Math.abs(x)/s.halfWidth)+Math.sign(s.z)*offset);
  for(const sec of [tail,nose]) {
    const sign=Math.sign(sec.z);
    // Sink the middle of the end panel behind the separate fascia; leave a painted return at the perimeter.
    part(fittings,grid(48,12,(u,t)=>{
      const f=2*u-1,q=Math.abs(f),edge=die.flank(sec,t);
      const x=edge.x*f, top=die.deck(sec,q*.93);
      const inset=.098*Math.sin(pi*t)**.5*(1-smooth(q,.87,1));
      return v(x,mix(sec.rocker,top.y,t),die.endZ(sec.z,Math.abs(x)/sec.halfWidth)-sign*inset);
    },sign<0),paintMaterial);
  }
  bevel(fittings,rubber,v(0,.29,0),design.beam*.68,.105,design.length*.81,.05);
  for(const [az,r,,track] of design.axles) for(const side of [-1,1]){
    const linerR=r+entry.archClearance*.48;
    part(fittings,grid(24,2,(u,t)=>v(side*(track-.14+(t-.5)*.09),.979*r+linerR*Math.sin(pi*u),az+linerR*Math.cos(pi*u))),rubber);
  }
  const deckPoint=(z:number,f:number,dy=.002)=>{
    const p=die.deck(die.sample(z),Math.abs(f));p.x*=Math.sign(f);p.y+=dy;return p;
  };
  const run=(n:number,f:(t:number)=>Point)=>Array.from({length:n+1},(_,i)=>f(i/n));
  // Hood perimeter rides in the stamped guide. Hatch and side closures follow the actual skin.
  const hoodRear=c.front+.08, hoodFront=h-.16;
  for(const sign of [-1,1]){
    tube(fittings,rubber,run(18,t=>deckPoint(mix(hoodRear,hoodFront,t),sign*.512,-.001)),.0036);
    const doorPoint=(z:number,t:number)=>{
      const p=die.flank(die.sample(z),t);p.x=(p.x+.001)*sign;return p;
    };
    const start=Math.max(c.back+.27,design.axles[0][0]+design.axles[0][1]+.10);
    const stop=Math.min(c.front-.10,design.axles[1][0]-design.axles[1][1]-.08);
    const door=[...run(10,t=>doorPoint(start-.07*Math.sin(t*pi),mix(.972,.175,t))),
      ...run(12,t=>doorPoint(mix(start,stop,t),.175-.012*Math.sin(pi*t))).slice(1),
      ...run(10,t=>doorPoint(stop+.036*Math.sin(pi*t),mix(.175,.974,t))).slice(1)];
    tube(fittings,rubber,door,.0045);
    const handle=doorPoint(start+.17,.822);
    bevel(fittings,trimMaterial,handle,.022,.030,.145,.014);
    const rocker=run(14,t=>doorPoint(mix(start-.09,stop+.11,t),.105));
    tube(fittings,trimMaterial,rocker,.019);
  }
  for(const z of [hoodRear,hoodFront])tube(fittings,rubber,run(14,t=>deckPoint(z,mix(-.512,.512,t))),.0036);
  tube(fittings,rubber,run(18,t=>deckPoint(Math.max(-h+.07,c.back-.095),mix(-.82,.82,t))),.004);
  for(const side of [-1,1]){
    const z=c.front+.165;
    // Grilles and their blades conform to the cowl slope.
    const louvre=(u:number,t:number)=>deckPoint(z+(t-.5)*.105,side*mix(.30,.65,u),.003);
    part(fittings,grid(12,4,louvre,side>0),rubber);
    for(let i=1;i<5;i++)tube(fittings,trimMaterial,run(6,u=>louvre(u,i/5).add(v(0,.005,0))),.005);
  }
  const bumper=(sec:Section,y:number,height:number,depth:number,m:Material,offset:number,width=1)=>{
    const span=sec.halfWidth*width;
    return band(fittings,m,span,height,depth,x=>{
      const turn=smooth(Math.abs(x)/span,.79,1);
      return end(sec,x,y+.014*turn,offset-.12*turn);
    },Math.sign(sec.z));
  };
  bumper(nose,nose.rocker+.074,.12,.16,trimMaterial,-.017,1.055);
  bumper(nose,nose.rocker+.006,.044,.17,rubber,-.010,1.055);
  const grilleY=nose.rocker+.070;
  const grilleAt=(x:number)=>end(nose,x,grilleY,.065);
  band(fittings,rubber,nose.halfWidth*.54,.086,.025,grilleAt,1);
  for(const dy of [-.025,-.002,.021]){
    tube(fittings,trimMaterial,run(12,t=>grilleAt(mix(-.50,.50,t)*nose.halfWidth).add(v(0,dy,.014))),.005);
  }
  const opticalCenters:Point[]=[];
  for(const side of [-1,1]){
    if(kite){
      const rear=h-.70,front=h-.30;
      const aperture=(u:number,t:number)=>deckPoint(mix(rear,front,t),side*mix(podInner,podOuter,u),0);
      // Pressed well with a swept lid hinged flush at the back. The projector face
      // is raked into the nose, behind the forward paint edge in plan view.
      const centre=(u:number,t:number)=>{
        const p=aperture(u,.02+.85*t);
        p.y+=mix(-.006,.089,t)-.010*(2*u-1)**2;return p;
      };
      part(fittings,grid(14,10,centre,side>0),paintMaterial);
      for(const u of [0,1])part(fittings,grid(10,3,(t,k)=>aperture(u,.02+.85*t).lerp(centre(u,t),k)),rubber);
      const face=(u:number,t:number)=>{
        const lower=aperture(u,.99);lower.y-=.038;
        return lower.lerp(centre(u,1),t);
      };
      part(fittings,grid(14,6,face,side<0),rubber);
      for(const u of [.28,.70]){
        const p=face(u,.49);p.z+=.009;
        const aim=new THREE.Group();aim.position.copy(p);aim.rotation.x=-.52;fittings.add(aim);
        const bowl=part(aim,new THREE.LatheGeometry([[.028,-.015],[.043,-.006],[.050,.006],[.049,.012],[.042,.015]].map(([r,y])=>new THREE.Vector2(r,y)),24),steel);
        bowl.rotation.x=pi/2;
        oval(aim,headlightMat,v(0,0,.011),.032,.032,.013);
        oval(aim,lens,v(0,0,.019),.043,.043,.014);
        // Bake local orientation into the fixed fittings batch.
        aim.updateMatrix();for(const m of [...aim.children]){m.applyMatrix4(aim.matrix);fittings.add(m);}fittings.remove(aim);
      }
      opticalCenters.push(face(.49,.49));
      const guide=(t:number)=>end(nose,side*mix(.55,.90,t)*nose.halfWidth,nose.rocker+.128,.066-.055*t*t);
      tube(fittings,rubber,run(8,guide),.017);
      tube(fittings,trimMaterial,run(8,t=>guide(t).add(v(0,.001,.011))),.006);
    } else {
      const p=end(nose,side*nose.halfWidth*.67,mix(nose.shoulder,nose.rocker,.22),.006);
      bevel(fittings,rubber,p,.37,.133,.085,.031);
      for(const dx of [-.087,.073]){
        const optic=p.clone().add(v(dx,0,.041));
        oval(fittings,steel,optic,.073,.049,.020);
        oval(fittings,headlightMat,optic.clone().add(v(0,0,.017)),.036,.025,.012);
      }
      bevel(fittings,lens,p.clone().add(v(0,0,.061)),.338,.104,.023,.011);
      opticalCenters.push(p);
    }
  }

  const rearY=mix(tail.rocker,tail.shoulder,.68);
  const panelW=tail.halfWidth*.96;
  const fascia=(x:number)=>end(tail,x,rearY,.009-.035*(x/panelW)**6);
  band(fittings,trimMaterial,panelW+.014,.170,.062,fascia,-1);
  band(fittings,rubber,panelW,.145,.039,x=>fascia(x).add(v(0,0,-.018)),-1);
  if(kite || mica){
    const width=panelW*.965;
    const guide=(x:number,dy:number)=>fascia(x).add(v(0,dy,-.042));
    // A single closed light pipe: continuous across both levels and around each return.
    const path=[...run(26,t=>guide(mix(-width+.027,width-.027,t),.042)),
      guide(width-.005,.039),guide(width,.023),guide(width,-.025),guide(width-.007,-.040),guide(width-.028,-.044),
      ...run(26,t=>guide(mix(width-.030,-width+.030,t),-.044)).slice(1),guide(-width+.007,-.040),
      guide(-width,-.024),guide(-width,.024),guide(-width+.006,.038)];
    tube(fittings,tailBarMat,path,kite?.009:.007,true);
    for(const side of [-1,1]) for(const f of [.70,.82]){
      const p=guide(side*width*f,0);p.z+=.007;
      bevel(fittings,brakeLensMat,p,.066,.058,.017,.007);
      for(const dx of [-.017,0,.017])tube(fittings,brakeLensMat,[p.clone().add(v(dx,-.021,-.009)),p.clone().add(v(dx,.021,-.009))],.0026);
    }
  } else for(const side of [-1,1]) {
    const p=fascia(side*panelW*.90);p.z-=.045;
    bevel(fittings,rubber,p,.119,.238,.045,.018);
    bevel(fittings,tailBarMat,p.clone().add(v(0,-.046,-.022)),.081,.086,.017,.008);
    bevel(fittings,brakeLensMat,p.clone().add(v(0,.055,-.022)),.081,.094,.017,.008);
  }
  const owned:THREE.Texture[]=[];
  if(kite) {
    const badge=labelTexture('KITE');owned.push(badge);
    const plaque=part(fittings,new THREE.PlaneGeometry(.144,.036),new THREE.MeshBasicMaterial({map:badge,transparent:true,depthWrite:false}),
      end(tail,0,rearY+.110,.004));plaque.rotation.y=pi;
  }
  const bumperY=tail.rocker+.024;
  bumper(tail,bumperY,.155,.151,trimMaterial,.005,1.055);
  bumper(tail,bumperY-.080,.094,.12,rubber,-.006,1.01);
  for(const x of [-.63,-.27,.27,.63]){
    const fin=bevel(fittings,trimMaterial,end(tail,x,bumperY-.13,-.038),.020,.092,.22,.009);
    fin.rotation.x=-.22;
  }
  const pocket=end(tail,0,bumperY,.080);
  bevel(fittings,rubber,pocket,.408,.149,.031,.014);
  const plate=textures.makeLicensePlate(design.plate);
  const plateMat=new THREE.MeshStandardMaterial({color:0xb2b8be,map:plate,emissiveMap:plate,emissive:0xc8cfd6,emissiveIntensity:.018,roughness:.74,metalness:.06});
  const plateMesh=part(fittings,new THREE.PlaneGeometry(.354,.119),plateMat,pocket.clone().add(v(0,-.005,-.016)));plateMesh.rotation.y=pi;
  bevel(fittings,trimMaterial,pocket.clone().add(v(0,.065,-.02)),.27,.023,.044,.009);
  const plateLight=new THREE.MeshBasicMaterial({color:0x78766e});
  for(const x of [-.093,.093]) bevel(fittings,plateLight,pocket.clone().add(v(x,.052,-.028)),.034,.005,.012,.002);
  const nitroFlames:THREE.Mesh[]=[];
  const flameMat=new THREE.MeshBasicMaterial({color:0xffad52,transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false});
  const exhaustMat=new THREE.MeshPhysicalMaterial({color:new THREE.Color(.28,.29,.30),metalness:.92,roughness:.34});
  for(const x of kite?[-.58,-.45,.45,.58]:latch?[-.52,.52]:[-.46]){
    const p=end(tail,x,bumperY-.134,.082);
    const profile=[[.045,-.12],[.052,-.083],[.054,.010],[.052,.019],[.047,.021],[.044,.014],[.042,-.088]];
    const tip=part(fittings,new THREE.LatheGeometry(profile.map(([r,t])=>new THREE.Vector2(r,t)),32),exhaustMat,p);
    tip.rotation.x=-pi/2;
    const soot=part(fittings,new THREE.CircleGeometry(.044,24),rubber,p.clone().add(v(0,0,.069)));soot.rotation.y=pi;
    if(!traffic){
      const cone=part(chassisGroup,new THREE.ConeGeometry(.043,.44,12),flameMat,p.clone().add(v(0,0,-.216)));
      cone.rotation.x=-pi/2;nitroFlames.push(cone);
    }
  }
  const ry=c.roof+c.crown, rz=(c.frontTop+c.rearTop)/2, rack=exteriorCabinGroup;
  if(kite || van){
    const span=van?.64:.54, long=van?.98:.40;
    for(const z of [rz-long,rz+long]){
      tube(rack,trimMaterial,[v(-span,ry-.026,z),v(-span+.045,ry+.028,z),v(-span+.13,ry+.047,z),
        v(0,ry+.062,z),v(span-.13,ry+.047,z),v(span-.045,ry+.028,z),v(span,ry-.026,z)],.022);
      for(const side of [-1,1])bevel(rack,rubber,v(side*span,ry-.020,z),.095,.072,.102,.024);
    }
    if(kite){
      const w=1.01, d=1.06, y=ry+.132;
      bevel(rack,interior,v(0,y,rz),w,.157,d,.052);
      bevel(rack,rubber,v(0,y+.031,rz),w+.006,.025,d+.006,.012);
      bevel(rack,trimMaterial,v(0,y+.076,rz),w-.027,.053,d-.028,.025);
      for(const x of [-.39,-.26,-.13,0,.13,.26,.39]){
        bevel(rack,interior,v(x,y+.107,rz),.039,.027,d-.105,.013);
      }
      for(const side of [-1,1])for(const offset of [-.30,.30]){
        bevel(rack,rubber,v(side*.504,y+.026,rz+offset),.026,.082,.059,.012);
        bevel(rack,steel,v(side*.515,y+.02,rz+offset),.009,.030,.039,.004);
      }
      const base=v(-.49,ry-.02,c.rearTop+.105);
      oval(rack,rubber,base,.047,.033,.047);
      tube(rack,trimMaterial,[base,base.clone().add(v(-.01,.23,-.045)),base.clone().add(v(-.024,.49,-.13))],.0046);
    } else {
      for(const side of [-1,1]){
        tube(rack,steel,[v(side*span,ry+.012,rz-long-.04),v(side*span,ry+.105,rz-long),
          v(side*span,ry+.105,rz+long),v(side*span,ry+.018,rz+long+.04)],.023);
      }
      for(const x of [-.29,-.178,.21]){
        const pipe=part(rack,new THREE.CylinderGeometry(.052,.052,2.19,24,1,true),steel,v(x,ry+.123,rz));
        pipe.rotation.x=pi/2;
        for(const z of [rz-long*.76,rz+long*.76]) {
          const strap=part(rack,new THREE.TorusGeometry(.055,.008,6,22),rubber,v(x,ry+.123,z));
          strap.scale.x=1.02;
        }
      }
      const amber=light(0xf8a22c,0xff8413,1.5);
      for(const x of [-.52,-.26,0,.26,.52])oval(rack,amber,v(x,ry+.005,c.frontTop-.045),.039,.024,.063);
    }
  } else if(latch) {
    const bedRear=-h+.145,bedFront=c.back-.15,z=(bedFront+bedRear)/2;
    const floor=die.sample(z).rocker+.275;
    bevel(rack,rubber,v(0,floor,z),1.45,.053,bedFront-bedRear,.024);
    for(let i=-5;i<=5;i++)bevel(rack,trimMaterial,v(i*.117,floor+.031,z),.041,.023,bedFront-bedRear-.065,.011);
    for(const side of [-1,1]){
      tube(rack,steel,run(14,t=>deckPoint(mix(bedRear,bedFront,t),side*.856,.025)),.024);
      tube(rack,steel,[v(side*.73,1.14,bedRear+.29),v(side*.72,1.26,bedRear+.40),v(side*.67,ry-.045,c.rearTop-.16)],.046);
    }
    const rollZ=c.rearTop-.13;
    tube(rack,steel,[v(-.75,1.12,rollZ-.20),v(-.72,ry-.13,rollZ),v(-.60,ry+.024,rollZ),
      v(.60,ry+.024,rollZ),v(.72,ry-.13,rollZ),v(.75,1.12,rollZ-.20)],.045);
    for(const x of [-.43,-.145,.145,.43]){
      oval(rack,rubber,v(x,ry+.094,rollZ),.097,.087,.071);
      oval(rack,steel,v(x,ry+.094,rollZ+.035),.081,.073,.055);
      oval(rack,headlightMat,v(x,ry+.094,rollZ+.069),.063,.056,.025);
    }
    const skid=bevel(fittings,steel,end(nose,0,nose.rocker-.005,.044),.85,.073,.23,.032);skid.rotation.x=-.17;
  } else {
    band(rack,paintMaterial,c.width*.99,.049,.15,x=>v(x,ry+.012-.043*(x/c.width)**2,c.rearTop-.052),-1);
  }
  batch(fittings);batch(exteriorCabinGroup);
  const frontWheelSteer:THREE.Object3D[]=[],wheelSpins:THREE.Object3D[]=[],wheelRadii:number[]=[];
  for(const mount of wheelMounts(design)){
    const r=mount.r*design.length;
    const {upright,hub}=wheel(r,mount.width*design.length,mount.rim,mount.side,textures,steel,alloy,caliperMat,latch,traffic);
    upright.position.set(mount.x*design.length,mount.y*design.length,mount.z*design.length);
    root.add(upright);if(mount.z>0)frontWheelSteer.push(upright);wheelSpins.push(hub);wheelRadii.push(r);
  }
  root.traverse(obj=>{if(obj instanceof THREE.Mesh){obj.castShadow=!traffic && !obj.material.transparent;obj.receiveShadow=!traffic;}});

  // Multi-layer dark Ambient Occlusion Contact Shadow grounded tightly under all 4 tires & chassis floorpan!
  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = 256; aoCanvas.height = 256;
  const aoCtx = aoCanvas.getContext('2d')!;
  aoCtx.clearRect(0, 0, 256, 256);
  // Broad soft chassis underbody occlusion
  const bodyGrad = aoCtx.createRadialGradient(128, 128, 18, 128, 128, 118);
  bodyGrad.addColorStop(0, 'rgba(0, 0, 0, 0.88)');
  bodyGrad.addColorStop(0.58, 'rgba(0, 0, 0, 0.62)');
  bodyGrad.addColorStop(0.82, 'rgba(0, 0, 0, 0.20)');
  bodyGrad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  aoCtx.fillStyle = bodyGrad;
  aoCtx.fillRect(0, 0, 256, 256);
  // Extra deep wheel-patch contact shadows at the 4 corners
  for (const [wx, wy] of [[58, 56], [198, 56], [58, 200], [198, 200]]) {
    const wg = aoCtx.createRadialGradient(wx, wy, 4, wx, wy, 36);
    wg.addColorStop(0, 'rgba(0, 0, 0, 0.92)');
    wg.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
    aoCtx.fillStyle = wg;
    aoCtx.fillRect(wx - 36, wy - 36, 72, 72);
  }
  const aoTex = new THREE.CanvasTexture(aoCanvas);
  owned.push(aoTex);
  const aoMat = new THREE.MeshBasicMaterial({
    map: aoTex,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
  });
  const aoPlane = new THREE.Mesh(new THREE.PlaneGeometry(design.beam * 1.38, design.length * 1.22), aoMat);
  aoPlane.rotation.x = -pi / 2;
  aoPlane.position.y = 0.044;
  aoPlane.renderOrder = 2;
  root.add(aoPlane);

  const headlightSpots:THREE.SpotLight[]=[];
  let brakePointLight:THREE.PointLight|null=null,roadGlowMat:THREE.MeshBasicMaterial|null=null,roadGlowMesh:THREE.Mesh|null=null;
  if(!traffic){
    for(const p of opticalCenters){
      const spot=new THREE.SpotLight(0xffedd3,24,52,pi*.24,.65,1.35);spot.position.copy(p);
      spot.target.position.set(p.x,.02,h+20);chassisGroup.add(spot,spot.target);headlightSpots.push(spot);
    }
    brakePointLight=new THREE.PointLight(0xff4a16,0.9,8.5,2.0);brakePointLight.position.set(0,0.34,-h-.58);chassisGroup.add(brakePointLight);
    const glow=makeRoadGlowTexture();owned.push(glow);
    roadGlowMat=new THREE.MeshBasicMaterial({map:glow,color:0xff581e,transparent:true,opacity:.04,blending:THREE.AdditiveBlending,depthWrite:false});
    roadGlowMesh=part(root,new THREE.PlaneGeometry(1.75,3.2),roadGlowMat,v(0,.048,-h-1.45));roadGlowMesh.rotation.x=-pi/2;
  }
  const setOutfit=(next:VehicleOutfit)=>{
    paintMaterial.color.set(next.paint);paintMaterial.metalness=next.metalness;paintMaterial.roughness=next.roughness;
    paintMaterial.clearcoat=next.clearcoat;trimMaterial.color.set(next.trim);
  };
  const setLightsState:BuiltVehicle['setLightsState']=({braking,headlights,nightFactor,nitro})=>{
    tailBarMat.emissive.setHex(mica?0xf81534:0xff5a1a);tailBarMat.emissiveIntensity=1.65+nightFactor*.45;
    brakeLensMat.emissive.setHex(braking?0xff0822:0x9c1226);brakeLensMat.emissiveIntensity=braking?4.2:.42;
    headlightMat.emissiveIntensity=.35+headlights*(0.92+nightFactor*1.20);
    headlightSpots.forEach(s=>s.intensity=headlights*(12+nightFactor*22));
    if(brakePointLight){brakePointLight.color.setHex(braking?0xff2416:0xff4c18);brakePointLight.intensity=(braking?1.35:0.70)*(.75+nightFactor*.40);}
    if(roadGlowMat&&roadGlowMesh){roadGlowMat.color.setHex(braking?0xe82814:0xe64818);roadGlowMat.opacity=(braking?.075:.038)*(.75+nightFactor*.25);roadGlowMesh.visible=true;roadGlowMesh.scale.y=braking?1.15:1.0;}
    flameMat.opacity=nitro>.05?.64+Math.random()*.22:0;
    for(const cone of nitroFlames){cone.visible=nitro>.05;cone.scale.y=.70+nitro*.9;}
  };
  function dispose() {
    const materials=new Set<Material>([flameMat,caliperMat,plateLight,lens,glass,alloy,steel]);
    root.traverse(obj=>{if(obj instanceof THREE.Mesh){obj.geometry.dispose();for(const m of [obj.material].flat())materials.add(m);}});
    materials.forEach(m=>m.dispose());owned.forEach(t=>t.dispose());
  }
  return {root,chassisGroup,exteriorCabinGroup,frontWheelSteer,wheelSpins,wheelRadii,paintMaterial,trimMaterial,
    tailBarMat,brakeLensMat,headlightMat,headlightSpots,brakePointLight,roadGlowMesh,roadGlowMat,nitroFlames,design,entry,setOutfit,setLightsState,dispose};
}
