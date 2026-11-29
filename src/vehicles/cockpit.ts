import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FLEET_CATALOG } from './fleetBuilder';
import { bodySections } from '../third_party/body-sections.js';
import type { TextureBank } from '../engine/textures';
import type { CrewMember } from '../characters/crewBuilder';

export interface CockpitRig {
  root: THREE.Group;
  cameraAnchor: THREE.Vector3;
  cameraLookOffset: THREE.Vector3;
  mirrorScreenMat: THREE.MeshBasicMaterial;
  sideMirrorMat: THREE.MeshBasicMaterial;
  setVehicleLabel: (label: string) => void;
  setCrewStyle: (crew: CrewMember) => void;
  update: (params: {
    dt: number;
    time: number;
    steerAngle: number;
    speedKmh: number;
    rpmNorm: number;
    gear: string;
    boostNorm: number;
    headlightsOn: boolean;
    wipersActive: boolean;
    rainIntensity: number;
  }) => void;
  dispose: () => void;
}

const pi=Math.PI, mix=THREE.MathUtils.lerp;
const v=(x:number,y:number,z:number)=>new THREE.Vector3(x,y,z);
type P=THREE.Vector3;
type Mat=THREE.Material;

function mesh(g:THREE.Group, geo:THREE.BufferGeometry, mat:Mat, at?:P) {
  const obj=new THREE.Mesh(geo,mat);if(at)obj.position.copy(at);g.add(obj);return obj;
}
function pad(g:THREE.Group,m:Mat,p:P,w:number,h:number,d:number,r:number) {
  return mesh(g,new RoundedBoxGeometry(w,h,d,3,r),m,p);
}
function oval(g:THREE.Group,m:Mat,p:P,x:number,y:number,z:number) {
  const o=mesh(g,new THREE.SphereGeometry(1,24,16),m,p);o.scale.set(x,y,z);return o;
}
function cord(g:THREE.Group,m:Mat,points:P[],r:number) {
  return mesh(g,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),Math.max(8,points.length*3),r,8,false),m);
}

// A swept elliptical section with a stable reference axis. Used for padded leather,
// plated finger segments, and the continuous bend from shoulder to wrist.
function skin(rows:number,cols:number) {
  const g=new THREE.BufferGeometry(), indices:number[]=[],uv:number[]=[];
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
    uv.push(i/cols,j/rows);
    if(i===cols||j===rows)continue;
    const a=j*(cols+1)+i,b=a+cols+1;
    indices.push(a,a+1,b,b,a+1,b+1);
  }
  g.setIndex(indices);
  g.setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array((cols+1)*(rows+1)*3),3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));return g;
}
function shapeSweep(g:THREE.BufferGeometry, curve:THREE.CatmullRomCurve3, rows:number,cols:number,
  radius:(t:number)=>number,flatten:number,ref:P) {
  const pos=g.attributes.position,centre=v(0,0,0),axis=v(0,0,0),a=v(0,0,0),b=v(0,0,0),p=v(0,0,0);
  for(let j=0;j<=rows;j++){
    const t=j/rows,r=radius(t);
    curve.getPoint(t,centre);curve.getTangent(t,axis);
    a.crossVectors(ref,axis).normalize();b.crossVectors(axis,a);
    for(let i=0;i<=cols;i++){
      const phi=i*2*pi/cols;
      p.copy(centre).addScaledVector(a,r*Math.cos(phi)).addScaledVector(b,flatten*r*Math.sin(phi));
      pos.setXYZ(j*(cols+1)+i,p.x,p.y,p.z);
    }
  }
  pos.needsUpdate=true;g.computeVertexNormals();g.computeBoundingSphere();
}
function sculpt(g:THREE.Group,m:Mat,points:P[],radius:(t:number)=>number,flat:number,ref=v(0,0,1)) {
  const rows=16,cols=12,geo=skin(rows,cols);
  shapeSweep(geo,new THREE.CatmullRomCurve3(points),rows,cols,radius,flat,ref);
  return mesh(g,geo,m);
}

// Closed Y/Z sections follow the curved firewall across X. The front lip, bolster
// and glovebox each have their own highlight radius and depth.
function dashLoft(group:THREE.Group,mat:Mat,left:number,right:number,profile:number[][],
  deform:(x:number,u:number)=>P) {
  const path=new THREE.CatmullRomCurve3(profile.map(([y,z])=>v(0,y,z)),true);
  const rows=52,cols=40,geo=skin(rows,cols),p=geo.attributes.position;
  for(let j=0;j<=rows;j++){
    const u=j/rows,x=mix(left,right,u),delta=deform(x,u);
    for(let i=0;i<=cols;i++){
      const q=path.getPoint(i/cols);
      p.setXYZ(j*(cols+1)+i,x,q.y+delta.y,q.z+delta.z);
    }
  }
  geo.computeVertexNormals();return mesh(group,geo,mat);
}

function roundedPath<T extends THREE.Path>(p:T,w:number,h:number,r:number) {
  const x=w/2,y=h/2;
  p.moveTo(-x+r,-y);p.lineTo(x-r,-y);p.quadraticCurveTo(x,-y,x,-y+r);
  p.lineTo(x,y-r);p.quadraticCurveTo(x,y,x-r,y);p.lineTo(-x+r,y);
  p.quadraticCurveTo(-x,y,-x,y-r);p.lineTo(-x,-y+r);p.quadraticCurveTo(-x,-y,-x+r,-y);return p;
}
function surround(group:THREE.Group,mat:Mat,p:P,w:number,h:number,r:number,lip:number,depth:number){
  const outline=roundedPath(new THREE.Shape(),w,h,r);
  outline.holes.push(roundedPath(new THREE.Path(),w-2*lip,h-2*lip,Math.max(.004,r-lip)));
  return mesh(group,new THREE.ExtrudeGeometry(outline,{depth,bevelEnabled:true,bevelThickness:.003,bevelSize:.003,bevelSegments:3,curveSegments:8}),mat,p);
}
function canvas(w:number,h:number) {
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const texture=new THREE.CanvasTexture(c);texture.colorSpace=THREE.SRGBColorSpace;
  texture.anisotropy=4;return {ctx:c.getContext('2d')!,texture};
}
function facing(g:THREE.Group,m:Mat,p:P,w:number,h:number,r=0,flip=false) {
  const geo=new THREE.ShapeGeometry(roundedPath(new THREE.Shape(),w,h,Math.max(.0001,r)),10);
  const pos=geo.attributes.position,uv=geo.attributes.uv;
  for(let i=0;i<pos.count;i++){
    const u=pos.getX(i)/w+.5;uv.setXY(i,flip?1-u:u,pos.getY(i)/h+.5);
  }
  const o=mesh(g,geo,m,p);o.rotation.y=pi;return o;
}
function batchStatic(group:THREE.Group) {
  const sets=new Map<Mat,THREE.Mesh[]>();
  for(const child of group.children)if(child instanceof THREE.Mesh && !Array.isArray(child.material)){
    const items=sets.get(child.material)??[];items.push(child);sets.set(child.material,items);
  }
  for(const [m,items] of sets){
    if(items.length<2)continue;
    const pieces=items.map(item=>{
      const geo=item.geometry;item.updateMatrix();geo.applyMatrix4(item.matrix);
      if(!geo.index)geo.setIndex(Array.from({length:geo.attributes.position.count},(_,i)=>i));
      return geo;
    });
    group.remove(...items);mesh(group,mergeGeometries(pieces),m);pieces.forEach(g=>g.dispose());
  }
}

function instrumentDisplay() {
  const {ctx,texture}=canvas(1024,224);
  const ink='#ffc066',dim='#75543b',ghost='#33251e';
  function icon(path:string,x:number,y:number,colour:string,scale=1) {
    ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);ctx.strokeStyle=colour;
    ctx.lineWidth=3;ctx.lineJoin='round';ctx.lineCap='round';ctx.stroke(new Path2D(path));ctx.restore();
  }
  function text(s:string,x:number,y:number,size:number,colour=ink,align:CanvasTextAlign='left') {
    ctx.fillStyle=colour;ctx.font='600 '+size+'px ui-monospace, monospace';ctx.textAlign=align;ctx.fillText(s,x,y);
  }
  // Seven beveled phosphor cells. Drawing polygons keeps the glyphs legible on systems
  // with different monospace fonts and avoids blurry shadows on the numeral edges.
  const segments=['1111110','0110000','1101101','1111001','0110011','1011011','1011111','1110000','1111111','1111011'];
  const ends=[[8,0,43,0],[48,5,48,42],[48,53,48,90],[8,95,43,95],[4,53,4,90],[4,5,4,42],[8,47,43,47]];
  function digit(n:number,x:number,y:number){
    ctx.save();ctx.translate(x,y);ctx.transform(1,0,-.065,1,0,0);
    ends.forEach(([ax,ay,bx,by],i)=>{
      const d=Math.hypot(bx-ax,by-ay),dx=(bx-ax)/d,dy=(by-ay)/d,nx=-dy*3.3,ny=dx*3.3;
      ctx.fillStyle=segments[n][i]==='1'?'#ffcf80':'#281f19';ctx.beginPath();ctx.moveTo(ax-3*dx,ay-3*dy);
      for(const [px,py] of [[ax+nx,ay+ny],[bx+nx,by+ny],[bx+3*dx,by+3*dy],[bx-nx,by-ny],[ax-nx,ay-ny]])ctx.lineTo(px,py);
      ctx.closePath();ctx.fill();
    });ctx.restore();
  }
  const lamp='M 5 5 Q 26 4 26 18 Q 26 32 5 31 Z M -2 7 L -18 12 M -2 14 L -18 19 M -2 21 L -18 26 M -2 28 L -18 33';
  const wipe='M -19 8 Q 2 -4 24 8 L 15 27 Q 2 21 -11 27 Z M 1 24 L 18 6 M 2 30 L 5 30';
  const oil='M -21 9 L -13 9 -8 15 5 15 13 8 21 10 10 19 8 28 -12 28 -15 18 -21 14 Z M -6 8 L 4 8 M -1 8 L -1 14 M 23 18 Q 29 26 23 26 Q 20 25 23 18';
  const battery='M -19 11 L -12 11 -12 6 -5 6 -5 11 7 11 7 6 14 6 14 11 20 11 20 30 -19 30 Z M -14 20 L -6 20 M 6 20 L 14 20 M 10 16 L 10 24';
  let previous='';
  function draw(p:Pick<Parameters<CockpitRig['update']>[0],'speedKmh'|'rpmNorm'|'gear'|'boostNorm'|'headlightsOn'|'wipersActive'>){
    const speed=String(Math.min(999,Math.round(Math.abs(p.speedKmh))));
    const rev=Math.round(THREE.MathUtils.clamp(p.rpmNorm,0,1)*48),boost=Math.round(THREE.MathUtils.clamp(p.boostNorm,0,1)*12);
    const signature=[speed,rev,p.gear,boost,p.headlightsOn,p.wipersActive].join('/');
    if(previous===signature)return;previous=signature;
    const wash=ctx.createLinearGradient(0,0,0,224);wash.addColorStop(0,'#241e19');wash.addColorStop(.36,'#161411');wash.addColorStop(1,'#100f0d');
    ctx.fillStyle=wash;ctx.fillRect(0,0,1024,224);
    ctx.strokeStyle='#59402d';ctx.lineWidth=1.5;
    for(const x of [94,302,678,790,933]){ctx.beginPath();ctx.moveTo(x,44);ctx.lineTo(x,180);ctx.stroke();}
    icon(lamp,48,55,p.headlightsOn?ink:dim);icon(wipe,47,128,p.wipersActive?ink:dim);
    Array.from(speed).forEach((s,i)=>digit(+s,267-(speed.length-i)*52,72));
    text('km/h',278,166,17,'#d1a06b','center');
    text('RPM × 1000',487,55,18,'#d3a575','center');
    for(let i=0;i<=32;i++){
      const x=322+i*10.4;
      ctx.fillStyle=i>26?'#dc7156':'#d8a678';ctx.fillRect(x,105,i%4?1.4:2,i%4?5:11);
      if(i%4===0)text(String(i/4),x,95,17,'#d4a273','center');
    }
    for(let i=0;i<48;i++){ctx.fillStyle=i<rev?(i<39?ink:'#ff3654'):(i<39?ghost:'#43222a');ctx.fillRect(321+i*7.08,124,4.5,25);}
    text('GEAR',734,79,19,'#d8ab79','center');text(p.gear,734,153,60,ink,'center');
    text('BOOST',859,90,18,'#d8ab79','center');
    for(let i=0;i<12;i++){ctx.fillStyle=i<boost?'#ffb454':ghost;ctx.fillRect(805+9*i,124,6.5,24);}
    icon(oil,976,55,'#d58e50');icon(battery,976,132,'#d58e50');texture.needsUpdate=true;
  }
  return {texture,draw};
}

export function createCockpitRig(textures:TextureBank):CockpitRig {
  const root=new THREE.Group(),fixed=new THREE.Group();root.add(fixed);
  const driver=.30;
  const leather=new THREE.MeshStandardMaterial({color:0x2d3136,roughness:.60,normalMap:textures.leatherNormal,
    normalScale:new THREE.Vector2(.18,.18),side:THREE.DoubleSide});
  const trim=new THREE.MeshStandardMaterial({color:0x232629,roughness:.54,metalness:.18,side:THREE.DoubleSide});
  const black=new THREE.MeshStandardMaterial({color:0x101315,roughness:.62});
  const steel=new THREE.MeshPhysicalMaterial({color:new THREE.Color(.62,.63,.64),metalness:.92,roughness:.28,anisotropy:.54});
  const graphite=new THREE.MeshStandardMaterial({color:0x34383d,metalness:.65,roughness:.40});
  const stitch=new THREE.LineBasicMaterial({color:0x41464d,transparent:true,opacity:.24});
  const ivory=new THREE.MeshStandardMaterial({color:0xe5dfd2,roughness:.55});
  const ember=new THREE.MeshBasicMaterial({color:0xf47c68});
  const owned:THREE.Texture[]=[];
  const bow=(x:number)=>.054*x*x-.018*Math.exp(-((x-.30)**2)/.07);
  const curveDash=(x:number)=>v(0,-.013*x*x,bow(x));
  dashLoft(fixed,leather,-.92,.92,[[.865,.32],[.881,.327],[.898,.366],[.894,.52],
    [.868,.766],[.824,.792],[.674,.57],[.677,.365],[.708,.328],[.823,.321]],curveDash);
  dashLoft(fixed,trim,-.88,.88,[[.686,.338],[.704,.358],[.697,.416],[.56,.477],[.525,.424],[.566,.351]],curveDash);
  const stitches:number[]=[];
  for(const y of [.815,.824])for(let x=-.89;x<.89;x+=.011){
    for(const s of [x,x+.0066])stitches.push(s,y-.013*s*s,.318+bow(s));
  }
  const seam=new THREE.BufferGeometry();seam.setAttribute('position',new THREE.Float32BufferAttribute(stitches,3));
  fixed.add(new THREE.LineSegments(seam,stitch));
  const passenger=-.43;
  surround(fixed,black,v(passenger,.740,.321+bow(passenger)),.64,.134,.029,.008,.018);
  pad(fixed,leather,v(passenger,.739,.332+bow(passenger)),.621,.119,.032,.015);
  pad(fixed,black,v(passenger,.771,.308+bow(passenger)),.122,.026,.014,.006);
  pad(fixed,steel,v(passenger,.772,.299+bow(passenger)),.088,.012,.010,.005);

  const cluster=instrumentDisplay();owned.push(cluster.texture);
  const panel=new THREE.Group();panel.position.set(driver,.960,.416);panel.rotation.x=.12;fixed.add(panel);
  surround(panel,leather,v(0,0,0),.738,.174,.043,.025,.157);
  surround(panel,black,v(0,0,.006),.693,.128,.021,.009,.027);
  facing(panel,new THREE.MeshBasicMaterial({map:cluster.texture,toneMapped:false}),v(0,0,.024),.677,.119,.012);
  // Padded brow sweeps back into the cowl, protecting the optics from windshield reflections.
  sculpt(panel,leather,[v(-.363,-.049,.066),v(-.351,.064,.066),v(-.286,.081,.066),
    v(0,.088,.064),v(.286,.081,.066),v(.351,.064,.066),v(.363,-.049,.066)],
    t=>.015+.012*Math.sin(pi*t),3.0);
  batchStatic(panel);
  const consoleGroup=new THREE.Group();consoleGroup.position.set(-.280,.914,.365);consoleGroup.rotation.x=.13;fixed.add(consoleGroup);
  surround(consoleGroup,trim,v(0,0,0),.417,.228,.029,.014,.106);
  pad(consoleGroup,black,v(0,.037,.024),.387,.112,.026,.013);
  for(const sign of [-1,1]){
    const x=sign*.107;
    surround(consoleGroup,graphite,v(x,.044,.001),.157,.087,.012,.006,.021);
    for(let i=-2;i<=2;i++){
      const fin=pad(consoleGroup,trim,v(x,.044+i*.014,.008),.144,.005,.021,.0024);fin.rotation.x=-.25;
    }
    pad(consoleGroup,graphite,v(x+sign*.03,.045,.000),.022,.012,.015,.005);
  }
  pad(consoleGroup,trim,v(0,.044,.001),.044,.050,.033,.013);
  cord(consoleGroup,ember,[v(-.012,.036,-.016),v(0,.057,-.016),v(.012,.036,-.016),v(-.012,.036,-.016)],.0017);
  pad(consoleGroup,steel,v(0,-.060,.003),.385,.085,.024,.011);
  const markings=canvas(512,100);owned.push(markings.texture);
  const mc=markings.ctx;mc.strokeStyle='#252726';mc.fillStyle='#252726';mc.lineWidth=3;
  mc.font='600 16px sans-serif';mc.textAlign='center';mc.fillText('TEMP',75,65);mc.fillText('FAN',435,65);
  mc.beginPath();mc.moveTo(232,59);mc.lineTo(225,34);mc.quadraticCurveTo(258,21,286,34);mc.lineTo(279,59);mc.closePath();mc.stroke();
  for(const x of [244,256,268]){mc.beginPath();mc.moveTo(x,54);mc.bezierCurveTo(x-5,47,x+3,44,x,37);mc.stroke();}
  markings.texture.needsUpdate=true;
  facing(consoleGroup,new THREE.MeshBasicMaterial({map:markings.texture,transparent:true}),v(0,-.062,-.010),.374,.066,.006);
  for(const x of [-.090,.090]){
    const p=v(x,-.058,-.010);
    const profile=[[0,-.006],[.031,-.006],[.034,0],[.032,.005],[.026,.008],[.027,.025],[.024,.030],[0,.030]];
    const geo=new THREE.LatheGeometry(profile.map(([r,y])=>new THREE.Vector2(r,y)),80);
    const attr=geo.attributes.position;
    for(let i=0;i<attr.count;i++){
      const y=attr.getY(i);
      if(y>=.007 && y<=.026){
        const factor=Math.floor(i/profile.length)%2===0?1.032:.976;
        attr.setXYZ(i,attr.getX(i)*factor,y,attr.getZ(i)*factor);
      }
    }
    geo.computeVertexNormals();geo.rotateX(-pi/2);mesh(consoleGroup,geo,steel,p);
    const ring=mesh(consoleGroup,new THREE.TorusGeometry(.031,.002,8,48),graphite,p.clone().add(v(0,0,-.003)));ring.rotation.y=pi;
    pad(consoleGroup,black,p.clone().add(v(.005,.015,-.030)),.0035,.013,.003,.0014).rotation.z=-.27;
  }
  batchStatic(consoleGroup);

  const wheelPivot=new THREE.Group(),column=new THREE.Group();
  column.position.set(driver,.784,.158);column.rotation.x=.19;fixed.add(column);column.add(wheelPivot);
  const radius=.184;
  const shaft=mesh(column,new THREE.CylinderGeometry(.052,.042,.17,24),trim,v(0,0,.094));shaft.rotation.x=pi/2;
  for(const side of [-1,1]){
    const stalk=[v(side*.030,.007,.115),v(side*.115,.020,.107),v(side*.19,.043,.088)];
    cord(column,graphite,stalk,.008);
    sculpt(column,trim,[stalk[2],v(side*.210,.047,.083),v(side*.22,.048,.082)],t=>.008+.006*Math.sin(pi*t),.87);
  }
  const wheelGrip=new THREE.MeshStandardMaterial({color:0x191c20,roughness:.64,normalMap:textures.leatherNormal,normalScale:new THREE.Vector2(.22,.22)});
  mesh(wheelPivot,new THREE.TorusGeometry(radius,.0195,20,88),wheelGrip);
  for(const sign of [-1,1]){
    sculpt(wheelPivot,wheelGrip,[v(sign*.176,.044,0),v(sign*.160,.078,0),v(sign*.134,.118,.002)],
      t=>.014+.007*Math.sin(pi*t),1.12);
    // Swept pairs taper at the rim. The central dish stands proud of the perforated arms.
    for(const lower of [false,true]){
      const a=lower?-.91:-.12, y=Math.sin(a)*radius, x=Math.cos(a)*radius;
      const path=[v(sign*.025,lower?-.038:-.008,-.027),v(sign*.079,y*.48,-.012),
        v(sign*(x-.025),y*.85,.002),v(sign*x,y,.005)];
      sculpt(wheelPivot,lower?graphite:steel,path,t=>mix(.018,.010,t)+.005*Math.sin(pi*t),.36);
      const slot=[path[1].clone(),path[1].clone().lerp(path[2],.52),path[2].clone()];
      slot.forEach(p=>p.z-=.0045);
      sculpt(wheelPivot,black,slot,t=>.001+.003*Math.sin(pi*t),.37);
    }
    const paddle=pad(wheelPivot,black,v(sign*.118,.034,.042),.028,.076,.012,.005);paddle.rotation.z=-sign*.15;
    const at=v(sign*.118,.062,.034);
    cord(wheelPivot,ivory,[at.clone().add(v(-.004,0,0)),at.clone().add(v(.004,0,0))],.0012);
    if(sign<0)cord(wheelPivot,ivory,[at.clone().add(v(0,-.004,0)),at.clone().add(v(0,.004,0))],.0012);
  }
  const stripe=mesh(wheelPivot,new THREE.TorusGeometry(radius,.0202,16,8,.085),ivory);stripe.rotation.z=pi/2-.0425;
  pad(wheelPivot,trim,v(0,-.013,-.025),.151,.119,.049,.024);
  pad(wheelPivot,wheelGrip,v(0,-.012,-.048),.131,.101,.033,.0165);
  for(const x of [-.061,.061])oval(wheelPivot,steel,v(x,-.012,-.058),.0042,.0042,.0027);
  const hubLabel=canvas(256,72);owned.push(hubLabel.texture);
  facing(wheelPivot,new THREE.MeshBasicMaterial({map:hubLabel.texture}),v(0,-.016,-.065),.059,.016,.002);

  const glove=new THREE.MeshStandardMaterial({color:0xc2c8ce,metalness:.78,roughness:.24});
  const flex=new THREE.MeshStandardMaterial({color:0x23262a,roughness:.72});
  const jacket=new THREE.MeshStandardMaterial({color:0x1c2024,roughness:.84,normalMap:textures.leatherNormal,normalScale:new THREE.Vector2(.14,.14)});
  const wornSteel=new THREE.MeshStandardMaterial({color:0xd2d6da,metalness:.86,roughness:.22});
  const arms: {wrist:THREE.Object3D;side:number;geo:THREE.BufferGeometry;curve:THREE.CatmullRomCurve3}[]=[];
  for(const side of [-1,1]){
    const hand=new THREE.Group();
    hand.position.set(side*.174,.033,-.004);hand.rotation.z=side*.18;wheelPivot.add(hand);
    const local=(x:number,y:number,z:number)=>v(side*x,y,z);
    oval(hand,flex,local(.012,-.007,-.010),.031,.051,.023);
    const palm=oval(hand,glove,local(.011,-.009,-.025),.031,.051,.016);palm.rotation.z=-side*.12;
    for(let i=0;i<4;i++){
      const y=.029-i*.017,reach=[.043,.047,.044,.038][i],r=[.0097,.010,.009,.0081][i];
      const joints=[local(.024,y-.004,-.023),local(.003,y+.005,-.035),local(-reach*.58,y+.007,-.029),
        local(-reach*.78,y+.004,-.010),local(-reach*.59,y+.001,.010)];
      // A continuous flexible underglove joins three independently tapered armor plates.
      sculpt(hand,flex,joints, t=>r*(1-.33*t),.83,v(0,1,0));
      for(let j=0;j<3;j++){
        const a=joints[j+1],b=joints[j+2];if(!b)continue;
        const mid=a.clone().lerp(b,.49);mid.z-=.002;
        sculpt(hand,glove,[a.clone().lerp(b,.045),mid,a.clone().lerp(b,.93)],
          t=>r*(.65+.34*Math.sin(pi*t))*(1-j*.105),.84,v(0,1,0));
      }
      oval(hand,wornSteel,joints[1].clone().add(v(0,0,-.003)),r*1.06,r*.78,r*.74);
      sculpt(hand,glove,[local(.013,-.043,-.027),local(.016,y-.017,-.037),joints[1]],
        t=>.003+.003*Math.sin(pi*t),.52,v(0,1,0));
    }
    const thumb=[local(.006,-.028,-.019),local(-.014,-.020,-.036),local(-.031,-.008,-.035),local(-.041,.009,-.021)];
    sculpt(hand,flex,thumb,t=>.013-.005*t,.83,v(0,1,0));
    for(const j of [0,1,2]){
      const a=thumb[j],b=thumb[j+1];
      sculpt(hand,glove,[a,a.clone().lerp(b,.5).add(v(0,0,-.002)),b],t=>(.0115-.0013*j)*(.69+.32*Math.sin(pi*t)),.83,v(0,1,0));
    }
    const wrist=new THREE.Object3D();wrist.position.copy(local(.021,-.052,-.015));hand.add(wrist);
    oval(hand,flex,wrist.position,.030,.027,.023);
    batchStatic(hand);
    const geo=skin(28,18);(geo.attributes.position as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    const sleeve=mesh(root,geo,jacket);sleeve.frustumCulled=false;
    const points=[v(driver+side*.32,.28,-.86),v(driver+side*.32,.37,-.52),v(driver+side*.29,.49,-.22),v(0,0,0),v(0,0,0)];
    arms.push({side,wrist,geo,curve:new THREE.CatmullRomCurve3(points)});
  }
  batchStatic(wheelPivot);batchStatic(column);

  for(const side of [-1,1]){
    const pillar=[v(side*.87,.84,.751),v(side*.82,1.01,.585),v(side*.73,1.246,.295),v(side*.685,1.421,.083)];
    sculpt(fixed,trim,pillar,t=>mix(.056,.045,t),1.24,v(1,0,0));
    cord(fixed,black,pillar.map(p=>p.clone().add(v(-side*.041,0,.010))),.010);
    const doorCurve=(z:number)=>v(side*(.822+.043*Math.sin(pi*z)),.798+.013*z,mix(-.69,.69,z));
    sculpt(fixed,leather,[doorCurve(0),doorCurve(.38),doorCurve(.72),doorCurve(1)],t=>.058+.018*Math.sin(pi*t),1.36,v(0,1,0));
    pad(fixed,trim,v(side*.872,.596,-.008),.139,.326,1.45,.062);
    cord(fixed,graphite,[v(side*.796,.710,-.16),v(side*.779,.734,-.10),v(side*.78,.738,.017),v(side*.80,.727,.05)],.012);
    const visor=pad(fixed,leather,v(side*.345,1.408,-.006),.578,.113,.057,.027);visor.rotation.x=-.32;visor.rotation.z=-side*.023;
    cord(fixed,graphite,[v(side*.59,1.438,.028),v(side*.605,1.461,.055),v(side*.63,1.456,.063)],.009);
  }
  sculpt(fixed,trim,[v(-.71,1.433,.081),v(-.36,1.46,.068),v(0,1.466,.072),v(.36,1.46,.068),v(.71,1.433,.081)],
    t=>.036+.009*Math.sin(pi*t),1.24);
  // The headlining continues aft over the eye point, so the top edge of the screen is framed.
  dashLoft(fixed,trim,-.73,.73,[[1.442,-.83],[1.467,-.87],[1.52,-.84],[1.515,.09],[1.47,.101],[1.444,.067]],
    x=>v(0,-.035*x*x,0));

  const wipers:THREE.Group[]=[];
  for(const [index,x] of [.57,-.035].entries()){
    const pivot=new THREE.Group();pivot.position.set(x,.883,.79);pivot.rotation.order='XYZ';pivot.rotation.x=-.84;fixed.add(pivot);
    const arm=[v(0,0,0),v(.008,.068,0),v(.011,.169,-.006),v(-.012,.287,-.010)];
    cord(pivot,graphite,arm,.0055);cord(pivot,black,[arm[1],v(-.002,.174,-.005),arm[3]],.0034);
    oval(pivot,trim,arm[0],.016,.016,.008);oval(pivot,trim,arm[3],.008,.010,.008);
    const blade=[v(-.010,.132,-.011),v(-.018,.237,-.017),v(-.014,.359,-.017),v(.006,.489,-.012)];
    cord(pivot,black,blade,.0063);
    cord(pivot,graphite,[blade[0].clone().lerp(blade[1],.44),arm[3],blade[2].clone().lerp(blade[3],.5)],.0036);
    pivot.rotation.z=1.49-index*.038;batchStatic(pivot);wipers.push(pivot);
  }
  const mirrorScreenMat=new THREE.MeshBasicMaterial({color:0x87949a}),sideMirrorMat=new THREE.MeshBasicMaterial({color:0x8a979c});
  const mirror=new THREE.Group();mirror.position.set(-.135,1.326,.260);mirror.rotation.set(.025,-.075,-.028);fixed.add(mirror);
  cord(mirror,trim,[v(0,.019,.019),v(0,.078,.069),v(0,.097,.095)],.013);
  pad(mirror,black,v(0,0,0),.292,.084,.036,.017);
  facing(mirror,mirrorScreenMat,v(0,0,-.0188),.272,.065,.010,true);
  const wing=new THREE.Group();wing.position.set(.968,.957,.34);wing.rotation.y=.23;fixed.add(wing);
  const finish=new THREE.MeshPhysicalMaterial({color:0x58636d,metalness:.56,roughness:.27,clearcoat:.85});
  cord(wing,trim,[v(-.15,-.062,.020),v(-.095,-.049,-.002),v(-.05,-.010,0)],.020);
  oval(wing,finish,v(0,.002,.026),.101,.054,.079);
  pad(wing,trim,v(0,0,-.012),.182,.086,.038,.018);
  facing(wing,sideMirrorMat,v(0,0,-.032),.158,.065,.021,true);
  batchStatic(mirror);batchStatic(wing);batchStatic(fixed);
  const cameraAnchor=v(0,0,0),cameraLookOffset=v(0,0,0);
  function setVehicleLabel(label:string) {
    const ctx=hubLabel.ctx;
    ctx.fillStyle='#222322';ctx.fillRect(0,0,256,72);ctx.strokeStyle='#928c81';ctx.lineWidth=3;ctx.strokeRect(3,3,250,66);
    ctx.fillStyle='#d3d0c6';ctx.textAlign='center';ctx.font='bold 37px monospace';ctx.fillText(label.toUpperCase(),128,50);hubLabel.texture.needsUpdate=true;
    const entry=FLEET_CATALOG.find(e=>e.name.toLowerCase()===label.toLowerCase())??FLEET_CATALOG[0];
    const d=entry.design, nose=bodySections(d,entry.archClearance)(d.cabin.front);
    root.position.y=nose.deck-.836;
    root.scale.x=d.beam/FLEET_CATALOG[0].design.beam;
    finish.color.set(entry.outfits[0].paint);
    cameraAnchor.copy(v(driver,1.105,-.605)).multiply(root.scale).add(root.position);
    cameraLookOffset.copy(v(driver-.028,.87,2.65)).multiply(root.scale).add(root.position);
  }
  setVehicleLabel('KITE 04');
  const temp=v(0,0,0),ref=v(1,0,0);let phase=0,lastPaint=-1;
  function sleeveRadius(t:number) {
    // Cloth bunches at the elbow and compresses into the wrist cuff.
    return mix(.078,.034,t)+.006*Math.sin(pi*t)+.004*Math.sin(20*pi*t)*Math.sin(pi*t)**2+
      .003*Math.sin(64*pi*t)*THREE.MathUtils.smoothstep(t,.81,.92);
  }
  const update:CockpitRig['update']=p=>{
    wheelPivot.rotation.z=-p.steerAngle*2.75;
    root.updateWorldMatrix(true,true);
    for(const arm of arms){
      arm.wrist.getWorldPosition(temp);root.worldToLocal(temp);
      const knots=arm.curve.points;
      knots[4].copy(temp).add(v(0,.009,.006));
      knots[2].set(driver+arm.side*.298+(temp.x-driver)*.12,.45+(temp.y-.7)*.21,-.255);
      knots[3].copy(knots[2]).lerp(temp,.63);knots[3].x+=arm.side*.011;
      shapeSweep(arm.geo,arm.curve,28,18,sleeveRadius,.89,ref);
    }
    if(p.wipersActive && p.rainIntensity>.1)phase=(phase+p.dt*(2.4+p.rainIntensity*1.4))%(2*pi);
    const target=p.wipersActive && p.rainIntensity>.1?1.36-1.52*(.5-.5*Math.cos(phase)):1.36;
    for(let i=0;i<wipers.length;i++)wipers[i].rotation.z=mix(wipers[i].rotation.z,target-.038*i,1-Math.exp(-18*p.dt));
    if(target===1.36 && !p.wipersActive)phase=0;
    if(p.time-lastPaint>=.045 || p.time<lastPaint){cluster.draw(p);lastPaint=p.time;}
  };
  update({dt:0,time:0,steerAngle:0,speedKmh:0,rpmNorm:.12,gear:'N',boostNorm:0,headlightsOn:true,wipersActive:false,rainIntensity:0});
  return {root,cameraAnchor,cameraLookOffset,mirrorScreenMat,sideMirrorMat,setVehicleLabel,
    setCrewStyle:crew=>{glove.color.set(crew.gloveColor).lerp(new THREE.Color(0xcfd5db),0.55);jacket.color.set(crew.jacketColor).multiplyScalar(0.24);},update,
    dispose:()=>{
      const mats=new Set<Mat>();
      root.traverse(o=>{if(o instanceof THREE.Mesh || o instanceof THREE.LineSegments){
        o.geometry.dispose();for(const m of [o.material].flat())mats.add(m);
      }});
      mats.forEach(m=>m.dispose());owned.forEach(t=>t.dispose());
    }
  };
}
