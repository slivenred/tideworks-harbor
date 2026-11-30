import * as THREE from 'three';

export interface WetLight {
  position: THREE.Vector3;
  color: THREE.ColorRepresentation;
  power: number;
}

export interface WetTailLight extends WetLight {
  /** World-space unit vector along the rear bar. halfWidth is measured in metres. */
  right?: THREE.Vector3;
  halfWidth?: number;
}

export interface WetMaterialOptions {
  reflectionStrength?: number;
  puddleBoost?: number;
  rainRipples?: boolean;
}

export interface WetReflectionOptions {
  width?: number;
  height?: number;
  planeY?: number;
  rain?: number;
  wetness?: number;
  exclude?: readonly THREE.Object3D[];
}

export interface WetRoadReflectionSystem {
  readonly target: THREE.WebGLRenderTarget;
  patchWetMaterial(material: THREE.MeshStandardMaterial, opts?: WetMaterialOptions): void;
  setWeather(rain: number, wetness: number): void;
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, mainCamera: THREE.PerspectiveCamera,
    time: number, lights?: readonly WetLight[], playerTail?: WetTailLight | null): void;
  dispose(): void;
}

// A receiver can move from the automatic harbor binding to an explicitly driven system.
const bindings = new WeakMap<THREE.Material, { owner: WetRoadReflectionSystem; undo: () => void }>();

const WET_PARS = /* glsl */ `
uniform sampler2D uReflTex;
uniform mat4 uReflMatrix;
uniform vec2 uReflTexel;
uniform float uTime, uRain, uWetness, uReflReady, uReflectionStrength, uPuddleBoost;
uniform int uLampCount;
uniform vec3 uLampPositions[8], uLampColors[8];
uniform vec3 uPlayerTailPos, uPlayerTailColor, uPlayerTailRight, uFogColor;
uniform float uPlayerTailPower, uTailHalfWidth, uFogDensity;

#ifdef WET_RIPPLES
float wetHash(vec2 p) {
  vec3 v = fract(p.xyx * vec3(.1031,.1137,.0973));
  v += dot(v, v.yzx + 19.19);
  return fract((v.x + v.y) * v.z);
}
vec2 wetRing(vec2 p) {
  vec2 id = floor(p);
  float clock = uTime * 1.38 + wetHash(id);
  vec2 event = id + floor(clock);
  vec2 centre = .39 + .22 * vec2(wetHash(event), wetHash(event + 9.7));
  vec2 offset = fract(p) - centre;
  float radius = length(offset), age = fract(clock), ring = radius - age * .33;
  float footprint = max(fwidth(p.x), fwidth(p.y));
  return offset / max(.005, radius) * cos(ring * 148.) * exp(-58. * abs(ring))
    * sin(3.14159 * age) * (1. - smoothstep(.02,.16,footprint));
}
#endif

float wetNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
  float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
  float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
  float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// An anisotropic microfacet lobe, oriented along the eye ray on the ground.
// The finite source radius widens its narrow axis in the immediate foreground.
float wetStreak(vec3 toLight, vec3 V, vec3 N, vec2 along, float rough, float radius) {
  float d2 = max(dot(toLight,toLight), .01);
  vec3 L = toLight * inversesqrt(d2);
  vec3 H = normalize(L + V);
  vec2 error = H.xz / max(.055, H.y) - N.xz / max(.25, N.y);
  vec2 axes = vec2(dot(error, vec2(-along.y, along.x)), dot(error, along));
  vec2 width = vec2(.018 + .088 * rough, .12 + .52 * rough) + min(.11, radius * inversesqrt(d2));
  vec2 k = axes / width;
  float distribution = exp(-dot(k,k)) / (3.14159 * width.x * width.y);
  float nl = max(0.,dot(N,L)), nv = max(.03,dot(N,V));
  float fresnel = .021 + .979 * pow(1. - clamp(dot(L,H),0.,1.),5.);
  return .25 * distribution * nl * fresnel / ((1.5 + d2) * (.15 + nv * nl));
}
`;

const WET_LIGHT = /* glsl */ `
vec3 wetWorldPos = cameraPosition - transpose(mat3(viewMatrix)) * vViewPosition;
vec3 wetView = normalize(cameraPosition - wetWorldPos);
vec3 wetNormal = inverseTransformDirection(normal, viewMatrix);
vec3 wetGeometryNormal = inverseTransformDirection(nonPerturbedNormal, viewMatrix);
// A slab also owns vertical fascia. Only its horizontal deck carries a water film.
float wetFilm = uReflReady * uWetness * smoothstep(.70,.96,abs(wetGeometryNormal.y));
if (wetFilm > .001) {
  if (wetNormal.y < 0.) wetNormal = -wetNormal;
  // World-space organic puddle breakup + fine tarmac aggregate micro-grain (eliminates flat mirror-pond look!)
  float macroPuddle = wetNoise2(wetWorldPos.xz * 0.14) * 0.65 + wetNoise2(wetWorldPos.xz * 0.42 + 17.3) * 0.35;
  float microGrain = wetNoise2(wetWorldPos.xz * 4.8) * 0.6 + wetNoise2(wetWorldPos.xz * 13.5 + 7.1) * 0.4;
  float puddleMask = clamp((1.0 - smoothstep(0.08, 0.50, roughnessFactor)) * 0.65 + smoothstep(0.42, 0.78, macroPuddle) * 0.55, 0.0, 1.0);
  float rough = clamp(mix(max(roughnessFactor, 0.28), 0.09, puddleMask) + (microGrain - 0.5) * 0.12, 0.07, 0.88);
  // Subtle aggregate normal sparkle outside standing puddles so reflections shimmer like real wet asphalt
  wetNormal.xz += (vec2(microGrain, wetNoise2(wetWorldPos.xz * 9.7 + 3.1)) - 0.5) * mix(0.065, 0.012, puddleMask);
  #ifdef WET_RIPPLES
    wetNormal.xz += wetRing(wetWorldPos.xz * 3.2) * .018 * uRain * puddleMask;
  #endif
  wetNormal = normalize(wetNormal);
  vec4 projected = uReflMatrix * vec4(wetWorldPos, 1.);
  // Project the difference between perturbed and ideal reflection directions.
  // Projecting a direction as well as a point keeps distortion aligned as the camera turns.
  vec3 deviation = reflect(-wetView,wetNormal) - reflect(-wetView,vec3(0.,1.,0.));
  vec4 disturbed = projected + uReflMatrix * vec4(deviation * min(8.,projected.w * .14),0.);
  vec2 uv = disturbed.xy / max(disturbed.w,.001);
  vec2 edge = min(uv,1. - uv);
  float valid = smoothstep(0.,.018,min(edge.x,edge.y)) * step(.001,disturbed.w);
  vec2 blur = uReflTexel * (0.55 + smoothstep(.08,.60,rough) * 1.35) * vec2(2.6, 5.4);
  vec3 mirror = .36 * texture2D(uReflTex,uv).rgb
    + .16 * (texture2D(uReflTex,uv + vec2(blur.x,0.)).rgb + texture2D(uReflTex,uv - vec2(blur.x,0.)).rgb
           + texture2D(uReflTex,uv + vec2(0.,blur.y)).rgb + texture2D(uReflTex,uv - vec2(0.,blur.y)).rgb);
  #if defined(USE_FOG) && defined(FOG_EXP2)
    // The capture already includes the eye-to-film fog leg. Three applies it again downstream.
    float transmit = exp(-pow(uFogDensity * vFogDepth,2.));
    mirror = max(vec3(0.), (mirror - uFogColor * (1. - transmit)) / max(.025,transmit));
  #endif
  // Keep overcast sky reflection rich & charcoal-tarmac grounded (never blown-out white glare in Cockpit!)
  mirror = (mirror / (vec3(1.0) + mirror * 0.52)) * mix(0.46, 0.64, puddleMask);
  float fresnel = .025 + .76 * pow(1. - clamp(dot(wetNormal,wetView),0.,1.), 4.5);
  float filmWeight = wetFilm * mix(.30, uPuddleBoost, puddleMask);
  outgoingLight = mix(outgoingLight, mirror, clamp(fresnel * filmWeight * valid * uReflectionStrength, 0., 0.58));

  vec2 along = wetView.xz / max(.001,length(wetView.xz));
  vec3 glints = vec3(0.);
  for (int i = 0; i < 8; i++) {
    if (i >= uLampCount) break;
    glints += uLampColors[i] * wetStreak(uLampPositions[i]-wetWorldPos,wetView,wetNormal,along,max(rough,0.20),.20);
  }
  if (uPlayerTailPower > .001) {
    vec3 ray = reflect(-wetView,wetNormal);
    vec3 hit = wetWorldPos + ray * (uPlayerTailPos.y - wetWorldPos.y) / max(ray.y,.035);
    float onBar = clamp(dot(hit - uPlayerTailPos,uPlayerTailRight), -uTailHalfWidth,uTailHalfWidth);
    vec3 toBar = uPlayerTailPos + onBar * uPlayerTailRight - wetWorldPos;
    // Textured, shimmering amber-crimson LED reflection broken up by asphalt grain (zero flat neon blob!)
    float grainBreakup = 0.58 + 0.68 * microGrain;
    vec3 warmTail = mix(uPlayerTailColor, vec3(1.0, 0.36, 0.14), 0.38);
    glints += warmTail * (uPlayerTailPower * 1.95 * grainBreakup) * wetStreak(toBar,wetView,wetNormal,along,max(rough, 0.24),.15);
  }
  outgoingLight += glints * mix(0.55, 1.02, puddleMask) * wetFilm;
}
`;

export function createWetReflectionSystem(renderer: THREE.WebGLRenderer, scene: THREE.Scene,
  options: WetReflectionOptions = {}): WetRoadReflectionSystem {
  const level = options.planeY ?? 0.04;
  const target = new THREE.WebGLRenderTarget(options.width ?? 640, options.height ?? 360, {
    type: renderer.extensions.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, samples: 0, generateMipmaps: false,
  });
  target.texture.name = 'Wet pavement planar radiance';
  const mirror = new THREE.PerspectiveCamera();
  const eye = new THREE.Vector3(), forward = new THREE.Vector3(), rotation = new THREE.Quaternion();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -level);
  const plane = new THREE.Plane(), clip = new THREE.Vector4(), corner = new THREE.Vector4();
  const viewport = new THREE.Vector4();
  const bias = new THREE.Matrix4().set(.5,0,0,.5, 0,.5,0,.5, 0,0,.5,.5, 0,0,0,1);
  const uniforms = {
    uReflTex: { value: target.texture }, uReflMatrix: { value: new THREE.Matrix4() },
    uReflTexel: { value: new THREE.Vector2(1 / target.width, 1 / target.height) }, uReflReady: { value: 0 },
    uTime: { value: 0 }, uRain: { value: options.rain ?? 0.65 }, uWetness: { value: options.wetness ?? 1 },
    uLampPositions: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },
    uLampColors: { value: Array.from({ length: 8 }, () => new THREE.Color()) }, uLampCount: { value: 0 },
    uPlayerTailPos: { value: new THREE.Vector3() }, uPlayerTailColor: { value: new THREE.Color() },
    uPlayerTailRight: { value: new THREE.Vector3(1, 0, 0) }, uTailHalfWidth: { value: 0.69 },
    uPlayerTailPower: { value: 0 }, uFogColor: { value: new THREE.Color() }, uFogDensity: { value: 0 },
  };
  const patched = new Map<THREE.MeshStandardMaterial, () => void>();
  function patchWetMaterial(mat: THREE.MeshStandardMaterial, opts: WetMaterialOptions = {}) {
    bindings.get(mat)?.undo();
    const compile = mat.onBeforeCompile, key = mat.customProgramCacheKey;
    const upstreamKey = key.call(mat);
    const ripples = opts.rainRipples ?? true;
    mat.onBeforeCompile = function(shader, webgl) {
      compile.call(this, shader, webgl);
      Object.assign(shader.uniforms, uniforms, {
        uReflectionStrength: { value: opts.reflectionStrength ?? 0.46 },
        uPuddleBoost: { value: opts.puddleBoost ?? 0.74 },
      });
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + (ripples ? '#define WET_RIPPLES\n' : '') + WET_PARS)
        .replace('#include <opaque_fragment>', WET_LIGHT + '\n#include <opaque_fragment>');
    };
    mat.customProgramCacheKey = () => upstreamKey + '|harbor-wet-v1|' + Number(ripples);
    const undo = () => {
      mat.onBeforeCompile = compile; mat.customProgramCacheKey = key; mat.needsUpdate = true;
      mat.removeEventListener('dispose', undo);
      patched.delete(mat);
      bindings.delete(mat);
    };
    patched.set(mat, undo);
    bindings.set(mat, { owner: system, undo });
    mat.addEventListener('dispose', undo);
    mat.needsUpdate = true;
  }

  const hidden: THREE.Object3D[] = [];
  const sorted: WetLight[] = [];
  let inPass = false;
  function update(webgl = renderer, world = scene, camera: THREE.PerspectiveCamera, time: number,
    lights: readonly WetLight[] = [], tail?: WetTailLight | null) {
    if (inPass) return;
    camera.getWorldPosition(eye);
    uniforms.uReflReady.value = 0;
    if (eye.y <= level) return;
    uniforms.uTime.value = time;
    uniforms.uFogDensity.value = world.fog instanceof THREE.FogExp2 ? world.fog.density : 0;
    if (world.fog) uniforms.uFogColor.value.copy(world.fog.color);
    sorted.length = 0;
    for (const light of lights) if (light.power > 0) sorted.push(light);
    if (sorted.length > 8) sorted.sort((a,b) => a.position.distanceToSquared(eye) - b.position.distanceToSquared(eye));
    uniforms.uLampCount.value = Math.min(8, sorted.length);
    for (let i = 0; i < uniforms.uLampCount.value; i++) {
      uniforms.uLampPositions.value[i].copy(sorted[i].position);
      uniforms.uLampColors.value[i].set(sorted[i].color).multiplyScalar(sorted[i].power);
    }
    uniforms.uPlayerTailPower.value = Math.max(0, tail?.power ?? 0);
    if (tail) {
      uniforms.uPlayerTailPos.value.copy(tail.position);
      uniforms.uPlayerTailColor.value.set(tail.color);
      uniforms.uPlayerTailRight.value.set(1, 0, 0);
      if (tail.right) uniforms.uPlayerTailRight.value.copy(tail.right).normalize();
      uniforms.uTailHalfWidth.value = tail.halfWidth ?? 0.69;
    }

    mirror.position.set(eye.x, 2 * level - eye.y, eye.z);
    camera.getWorldDirection(forward); forward.y *= -1;
    mirror.up.set(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(rotation)); mirror.up.y *= -1;
    mirror.lookAt(forward.add(mirror.position));
    mirror.layers.mask = camera.layers.mask;
    mirror.near = camera.near; mirror.far = camera.far;
    mirror.updateMatrixWorld();
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    uniforms.uReflMatrix.value.copy(bias).multiply(mirror.projectionMatrix).multiply(mirror.matrixWorldInverse);
    // Lengyel oblique near plane, as in r174 Reflector. Preserve off-axis projection terms.
    plane.copy(ground).applyMatrix4(mirror.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    corner.set(Math.sign(clip.x), Math.sign(clip.y), 1, 1).applyMatrix4(camera.projectionMatrixInverse);
    const denominator = clip.dot(corner);
    if (denominator <= 1e-6) return;
    clip.multiplyScalar(2 / denominator);
    const m = mirror.projectionMatrix.elements;
    m[2] = clip.x; m[6] = clip.y; m[10] = clip.z + 1 - .0002; m[14] = clip.w;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();

    const previous = webgl.getRenderTarget(), face = webgl.getActiveCubeFace(), mip = webgl.getActiveMipmapLevel();
    const xr = webgl.xr.enabled, shadows = webgl.shadowMap.autoUpdate;
    webgl.getCurrentViewport(viewport);
    inPass = true;
    try {
      world.traverseVisible(object => {
        const mat = object instanceof THREE.Mesh ? object.material : undefined;
        const receives = Array.isArray(mat) ? mat.some(m => bindings.has(m)) : bindings.has(mat);
        if (receives || object.type === 'Reflector' || options.exclude?.includes(object) || object.userData.rainStreaks ||
            (object instanceof THREE.LineSegments && /rain/i.test(object.name))) {
          hidden.push(object); object.visible = false;
        }
      });
      webgl.xr.enabled = false; webgl.shadowMap.autoUpdate = false;
      webgl.setRenderTarget(target);
      webgl.state.buffers.depth.setMask(true);
      if (!webgl.autoClear) webgl.clear();
      webgl.render(world, mirror);
      uniforms.uReflReady.value = 1;
    } finally {
      webgl.setRenderTarget(previous, face, mip);
      webgl.state.viewport(viewport);
      webgl.xr.enabled = xr; webgl.shadowMap.autoUpdate = shadows;
      for (const obj of hidden) obj.visible = true;
      hidden.length = 0; inPass = false;
    }
  }

  const system: WetRoadReflectionSystem = {
    target, patchWetMaterial, update,
    setWeather(rain, wetness) {
      uniforms.uRain.value = THREE.MathUtils.clamp(rain, 0, 1.5);
      uniforms.uWetness.value = THREE.MathUtils.clamp(wetness, 0, 1);
    },
    dispose() { for (const undo of patched.values()) undo(); target.dispose(); },
  };
  return system;
}

// Bridge to the existing harbor without changing its road builder or animation loop.
// SkySystem supplies the main camera's position object each tick. Rear-view, water
// and PMREM cameras therefore never initiate a second road capture.
export function attachHarborWetReflections(scene: THREE.Scene) {
  const previous = scene.onBeforeRender;
  let system: WetRoadReflectionSystem | undefined;
  let mainPosition: THREE.Vector3 | undefined, time = 0, rain = 0;
  let dirty = true;
  const decks = new Set<THREE.MeshStandardMaterial>();
  let water: THREE.ShaderMaterial | undefined, brake: THREE.PointLight | undefined;
  const rainObjects: THREE.Object3D[] = [];
  const lamps = Array.from({ length: 8 }, () => ({ position: new THREE.Vector3(), color: new THREE.Color(), power: 0 }));
  const tail = { position: new THREE.Vector3(), right: new THREE.Vector3(), color: new THREE.Color(), power: 0 };
  const invalidate = () => { dirty = true; };
  scene.addEventListener('childadded', invalidate);
  scene.addEventListener('childremoved', invalidate);

  function discover() {
    water = undefined; brake = undefined; decks.clear();
    rainObjects.length = 0;
    // harborCity attaches its falling rain volume directly to the scene.
    for (const obj of scene.children) if (obj instanceof THREE.LineSegments) rainObjects.push(obj);
    scene.traverse(obj => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
        if (obj.material.roughnessMap?.userData.wetHarborDeck) {
          decks.add(obj.material);
        }
      }
      if (obj.type === 'Reflector' && obj instanceof THREE.Mesh && obj.material instanceof THREE.ShaderMaterial &&
          obj.material.uniforms.lampPower && obj.material.uniforms.lamps && obj.material.uniforms.lampCount) {
        water = obj.material;
      }
      // The player chassis owns the brake emitter and both headlight spots. Traffic cars have neither.
      if (obj instanceof THREE.PointLight && obj.parent?.children.some(child => child instanceof THREE.SpotLight)) brake = obj;
    });
    dirty = false;
  }

  const beforeRender: typeof previous = function(this: THREE.Scene, webgl, world, camera, ...rest) {
    previous.call(this, webgl, world, camera, ...rest);
    if (!mainPosition || camera.position !== mainPosition || !(camera instanceof THREE.PerspectiveCamera)) return;
    mainPosition = undefined;
    if (dirty) discover();
    let needsCapture = false;
    for (const mat of decks) {
      const binding = bindings.get(mat);
      if (binding && binding.owner !== system) continue;
      system ??= createWetReflectionSystem(webgl, scene, { exclude: rainObjects });
      if (!binding) system.patchWetMaterial(mat);
      needsCapture = true;
    }
    if (!needsCapture || !system) return;
    const u = water?.uniforms;
    for (let i = 0; i < lamps.length; i++) {
      const lamp = lamps[i];
      lamp.power = 0;
      if (u && i < u.lampCount.value) {
        const pos: THREE.Vector4 = u.lamps.value[i];
        const rgb: THREE.Vector3 = u.lampPower.value[i];
        lamp.position.set(pos.x, pos.y, pos.z);
        lamp.color.setRGB(rgb.x, rgb.y, rgb.z); lamp.power = 1;
      }
    }
    if (brake) {
      brake.getWorldPosition(tail.position);
      tail.right.setFromMatrixColumn(brake.matrixWorld, 0).normalize();
      tail.color.copy(brake.color); tail.power = brake.intensity;
    }
    system.setWeather(rain, Math.min(1, .62 + .38 * rain));
    system.update(webgl, world, camera, time, lamps, brake?.visible ? tail : null);
  };
  scene.onBeforeRender = beforeRender;
  return {
    prepare(t: number, cameraPosition: THREE.Vector3, precipitation: number) {
      time = t; mainPosition = cameraPosition; rain = precipitation;
    },
    dispose() {
      if (scene.onBeforeRender === beforeRender) scene.onBeforeRender = previous;
      scene.removeEventListener('childadded', invalidate);
      scene.removeEventListener('childremoved', invalidate);
      system?.dispose();
    },
  };
}
