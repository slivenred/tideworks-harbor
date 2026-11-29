import * as THREE from 'three';
import { attachHarborWetReflections } from './wetSurfaceShader';

export type WeatherId = 'quayside' | 'dusk' | 'night' | 'squall';

export interface WeatherPreset {
  id: WeatherId;
  label: string;
  sublabel: string;
  zenith: number;
  midSky: number;
  horizon: number;
  cloudTint: number;
  sunColor: number;
  sunDir: [number, number, number];
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  fogColor: number;
  fogDensity: number;
  waterBody: number;
  waterSky: number;
  wind: number;
  rain: number;
  exposure: number;
  lampStrength: number;
  windowGlow: number;
  headlightStrength: number;
}

export const WEATHER_PRESETS: Record<WeatherId, WeatherPreset> = {
  quayside: {
    id: 'quayside',
    label: 'Quayside',
    sublabel: 'Overcast · Wet Deck',
    zenith: 0x414852,
    midSky: 0x858c92,
    horizon: 0xbec2c3,
    cloudTint: 0x495159,
    sunColor: 0xffedd4,
    sunDir: [-0.55, 0.24, -0.79],
    sunIntensity: 1.70,
    hemiSky: 0xbac2c6,
    hemiGround: 0x353637,
    hemiIntensity: 1.14,
    fogColor: 0x93999c,
    fogDensity: 0.0029,
    waterBody: 0x18252b,
    waterSky: 0x92999d,
    wind: 0.72,
    rain: 0.65,
    exposure: 1.04,
    lampStrength: 0.88,
    windowGlow: 0.92,
    headlightStrength: 0.45,
  },
  dusk: {
    id: 'dusk',
    label: 'Harbor Dusk',
    sublabel: 'Amber Break · Drizzle',
    zenith: 0x34313f,
    midSky: 0x776974,
    horizon: 0xb49b98,
    cloudTint: 0x483e49,
    sunColor: 0xffbc89,
    sunDir: [-0.72, 0.14, -0.68],
    sunIntensity: 1.43,
    hemiSky: 0xa2949d,
    hemiGround: 0x302629,
    hemiIntensity: 0.92,
    fogColor: 0x897670,
    fogDensity: 0.0036,
    waterBody: 0x1c1c26,
    waterSky: 0x997e77,
    wind: 0.65,
    rain: 0.55,
    exposure: 1.04,
    lampStrength: 1.18,
    windowGlow: 1.32,
    headlightStrength: 0.85,
  },
  night: {
    id: 'night',
    label: 'Night Watch',
    sublabel: 'Sodium Fog · Rain',
    zenith: 0x111423,
    midSky: 0x292e41,
    horizon: 0x3c4050,
    cloudTint: 0x191c2a,
    sunColor: 0x9ba9c9,
    sunDir: [-0.4, 0.38, -0.83],
    sunIntensity: 0.31,
    hemiSky: 0x58627c,
    hemiGround: 0x13131b,
    hemiIntensity: 0.56,
    fogColor: 0x1c1d28,
    fogDensity: 0.0031,
    waterBody: 0x0a0e18,
    waterSky: 0x303447,
    wind: 0.82,
    rain: 0.88,
    exposure: 0.96,
    lampStrength: 1.58,
    windowGlow: 1.64,
    headlightStrength: 1.45,
  },
  squall: {
    id: 'squall',
    label: 'North Squall',
    sublabel: 'Heavy Rain · Gale',
    zenith: 0x21303c,
    midSky: 0x50606d,
    horizon: 0x82919b,
    cloudTint: 0x293642,
    sunColor: 0xd5e1e6,
    sunDir: [-0.5, 0.28, -0.82],
    sunIntensity: 0.92,
    hemiSky: 0x91a2ae,
    hemiGround: 0x252c32,
    hemiIntensity: 0.91,
    fogColor: 0x556471,
    fogDensity: 0.0052,
    waterBody: 0x101c25,
    waterSky: 0x607481,
    wind: 1.45,
    rain: 1.35,
    exposure: 1.01,
    lampStrength: 1.36,
    windowGlow: 1.36,
    headlightStrength: 1.1,
  },
};

export const WEATHER_ORDER: WeatherId[] = ['quayside', 'dusk', 'night', 'squall'];

// A small repeating lattice feeds both the visible sky and its HDR capture.
// Hardware interpolation keeps the layered cloud evaluation inexpensive at driving resolution.
function cloudLattice(): THREE.DataTexture {
  const size = 128, bytes = new Uint8Array(size * size);
  let seed = 0x3e7c51b9;
  for (let i = 0; i < bytes.length; i++) {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    bytes[i] = seed >>> 24;
  }
  const tex = new THREE.DataTexture(bytes, size, size, THREE.RedFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true; tex.needsUpdate = true;
  return tex;
}

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
    gl_Position = vec4(clip.xy,clip.w * .999999,clip.w);
  }
`;

const SKY_FRAG = /* glsl */ `
  varying vec3 vDir;
  uniform sampler2D uNoise, uPano;
  uniform vec3 uZenith, uMid, uHorizon, uCloudTint, uSunColor, uSunDir, uGround;
  uniform float uTime, uSunGlow, uWind, uRibbon, uSodium, uPanoMix;

  float noiseAt(vec2 p) {
    vec2 f = fract(p);
    return texture2D(uNoise,(floor(p) + f*f*(3.-2.*f) + .5)/128.).r;
  }
  float strata(vec2 p) {
    mat2 turn = mat2(.90,.43,-.43,.90);
    float density = noiseAt(p) * .52;
    p = turn*p*2.06 + 16.3;
    density += noiseAt(p) * .28;
    p = turn*p*2.13 - 8.7;
    return density + noiseAt(p) * .14 + noiseAt(p*2.11 + 27.) * .06;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = max(d.y,0.);
    float sunward = max(dot(d,uSunDir),0.);
    vec3 vault = mix(uHorizon,uMid,smoothstep(.005,.36,h));
    vault = mix(vault,uZenith,smoothstep(.30,.95,h));
    vec3 sky = vault;
    if (d.y > -.025) {
      vec2 p = d.xz / (.19 + h);
      vec2 drift = vec2(.014,.005) * uTime * uWind;
      float upper = strata(p * vec2(2.8,4.1) + drift * .38);
      vec2 lowUV = p * vec2(2.15,1.32) + drift + vec2(31.,17.) + .78 * upper;
      float low = strata(lowUV);
      float towardSun = strata(lowUV + .36 * uSunDir.xz);
      float cover = smoothstep(.33,.69,low + .045*(uWind-.72)) * smoothstep(-.012,.11,h);
      float rim = max(0.,low-towardSun) * 2.7 + .15 * (1.-cover);
      vec3 veil = vault * (.73 + .63 * upper);
      vec3 belly = mix(uCloudTint, uZenith*.71, smoothstep(.45,.79,low));
      vec3 edge = uSunColor * uSunGlow * (.15 + .85 * pow(sunward,5.));
      sky = mix(veil,belly + edge*rim,cover);
      float shaft = pow(sunward,10.) * exp(-4.3*h) * (1. - .84 * cover);
      sky += edge * shaft * .75;
      float mist = exp(-22.*abs(d.y)) * (.43 + .33*sunward);
      sky = mix(sky,uHorizon + edge*.10,mist);
    }
    sky = mix(sky,uGround,smoothstep(.0,.14,-d.y));

    // Blend in true 2K photographic equirectangular maritime storm sky once loaded!
    if (uPanoMix > 0.01) {
      float lon = atan(d.z, d.x) / (6.2831853) + 0.5 + uTime * 0.00055 * uWind;
      float lat = asin(clamp(d.y, -1.0, 1.0)) / 3.14159265 + 0.5;
      vec3 photoSky = texture2D(uPano, vec2(fract(lon), clamp(lat, 0.002, 0.998))).rgb;
      sky = mix(sky, photoSky, uPanoMix);
    }

    #ifdef HARBOR_ENV_CAPTURE
      // Angular HDR sources shape a narrow highlight along bodywork. The room
      // below the horizon stays dark, with a few warm berth openings across it.
      float ribbonHeight = (d.y-.054)/.036;
      float ribbon = exp(-ribbonHeight*ribbonHeight);
      float gaps = .24 + .76 * smoothstep(.30,.72,noiseAt(d.xz*8. + 11.));
      sky += uHorizon * uRibbon * ribbon * gaps;
      float berths = smoothstep(.60,.82,noiseAt(d.xz * 48. + 3.));
      vec2 dockHeight = (d.y - vec2(.012,-.045)) / vec2(.017,.037);
      float sodium = dot(exp(-dockHeight*dockHeight),vec2(1.,.075));
      sky += vec3(1.,.40,.115) * uSodium * berths * sodium;
    #endif
    gl_FragColor = vec4(sky,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface SkySystem {
  dome: THREE.Mesh;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  applyWeather: (id: WeatherId, renderer: THREE.WebGLRenderer, scene: THREE.Scene) => WeatherPreset;
  update: (time: number, cameraPos: THREE.Vector3) => void;
  getCurrent: () => WeatherPreset;
  dispose: () => void;
}

export function createSkySystem(scene: THREE.Scene): SkySystem {
  const wet = attachHarborWetReflections(scene);
  const fallbackPano = new THREE.DataTexture(new Uint8Array([120, 128, 134, 255]), 1, 1);
  fallbackPano.needsUpdate = true;

  const uniforms = {
    uNoise: { value: cloudLattice() },
    uPano: { value: fallbackPano as THREE.Texture },
    uPanoMix: { value: 0.0 },
    uGround: { value: new THREE.Color(WEATHER_PRESETS.quayside.hemiGround) },
    uWind: { value: WEATHER_PRESETS.quayside.wind },
    uRibbon: { value: 2.8 }, uSodium: { value: 1.6 },
    uZenith: { value: new THREE.Color(WEATHER_PRESETS.quayside.zenith) },
    uMid: { value: new THREE.Color(WEATHER_PRESETS.quayside.midSky) },
    uHorizon: { value: new THREE.Color(WEATHER_PRESETS.quayside.horizon) },
    uCloudTint: { value: new THREE.Color(WEATHER_PRESETS.quayside.cloudTint) },
    uSunColor: { value: new THREE.Color(WEATHER_PRESETS.quayside.sunColor) },
    uSunDir: { value: new THREE.Vector3(-0.55, 0.24, -0.79).normalize() },
    uTime: { value: 0 },
    uSunGlow: { value: 1.0 },
  };

  // Preload 2K photographic equirectangular storm panoramas per weather preset
  const panoUrls: Record<WeatherId, string> = {
    quayside: '/assets/textures/sky_overcast.jpg',
    dusk: '/assets/textures/sky_dusk.jpg',
    night: '/assets/textures/sky_night.jpg',
    squall: '/assets/textures/sky_squall.jpg',
  };
  const panoTextures = new Map<WeatherId, THREE.Texture>();
  const texLoader = new THREE.TextureLoader();
  let lastRenderer: THREE.WebGLRenderer | null = null;
  let lastScene: THREE.Scene | null = null;

  (Object.keys(panoUrls) as WeatherId[]).forEach((wid) => {
    texLoader.load(panoUrls[wid], (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      panoTextures.set(wid, tex);
      // Invalidate procedural env cache for this preset so PMREM upgrades to real photographic sky!
      const oldRt = envCache.get(wid);
      if (oldRt) {
        oldRt.dispose();
        envCache.delete(wid);
      }
      if (current.id === wid && lastRenderer && lastScene) {
        uniforms.uPano.value = tex;
        uniforms.uPanoMix.value = 0.92;
        lastScene.environment = getOrBuildEnv(current, lastRenderer);
      }
    });
  });

  const domeGeo = new THREE.SphereGeometry(720, 48, 32);
  const domeMat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  scene.add(dome);

  const sunLight = new THREE.DirectionalLight(0xffe9cf, 1.85);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 180;
  const shadowSpan = 52;
  sunLight.shadow.camera.left = -shadowSpan;
  sunLight.shadow.camera.right = shadowSpan;
  sunLight.shadow.camera.top = shadowSpan;
  sunLight.shadow.camera.bottom = -shadowSpan;
  sunLight.shadow.bias = -0.00045;
  sunLight.shadow.normalBias = 0.025;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight(0x9aa8b3, 0x2c3035, 1.05);
  scene.add(hemiLight);

  const envCache = new Map<WeatherId, THREE.WebGLRenderTarget>();
  let pmrem: THREE.PMREMGenerator | null = null;
  let current: WeatherPreset = WEATHER_PRESETS.quayside;

  function getOrBuildEnv(preset: WeatherPreset, renderer: THREE.WebGLRenderer): THREE.Texture {
    const cached = envCache.get(preset.id);
    if (cached) return cached.texture;

    pmrem ??= new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const envMat = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uTime: { value: 0 } },
      defines: { HARBOR_ENV_CAPTURE: 1 },
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
      side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    });
    const vault = new THREE.Mesh(domeGeo, envMat);
    vault.frustumCulled = false;
    envScene.add(vault);
    const rt = pmrem.fromScene(envScene, 0.012);
    envMat.dispose();
    envCache.set(preset.id, rt);
    return rt.texture;
  }

  function applyWeather(id: WeatherId, renderer: THREE.WebGLRenderer, targetScene: THREE.Scene): WeatherPreset {
    lastRenderer = renderer;
    lastScene = targetScene;
    const preset = WEATHER_PRESETS[id];
    current = preset;
    const loadedPano = panoTextures.get(id);
    if (loadedPano) {
      uniforms.uPano.value = loadedPano;
      uniforms.uPanoMix.value = 0.92;
    } else {
      uniforms.uPanoMix.value = 0.0;
    }
    uniforms.uZenith.value.setHex(preset.zenith);
    uniforms.uMid.value.setHex(preset.midSky);
    uniforms.uHorizon.value.setHex(preset.horizon);
    uniforms.uCloudTint.value.setHex(preset.cloudTint);
    uniforms.uSunColor.value.setHex(preset.sunColor);
    uniforms.uSunDir.value.set(...preset.sunDir).normalize();
    uniforms.uSunGlow.value = { quayside: 1.12, dusk: 1.03, night: .026, squall: .48 }[id];
    uniforms.uGround.value.setHex(preset.hemiGround).multiplyScalar(.55);
    uniforms.uWind.value = preset.wind;
    uniforms.uRibbon.value = { quayside: 3.2, dusk: 3.6, night: 2.1, squall: 3.3 }[id];
    uniforms.uSodium.value = .9 + preset.lampStrength * 1.25;

    sunLight.color.setHex(preset.sunColor);
    sunLight.intensity = preset.sunIntensity;
    hemiLight.color.setHex(preset.hemiSky);
    hemiLight.groundColor.setHex(preset.hemiGround);
    hemiLight.intensity = preset.hemiIntensity;

    targetScene.fog = new THREE.FogExp2(preset.fogColor, preset.fogDensity);
    targetScene.environment = getOrBuildEnv(preset, renderer);
    renderer.toneMappingExposure = preset.exposure;
    return preset;
  }

  function update(time: number, cameraPos: THREE.Vector3): void {
    wet.prepare(time, cameraPos, current.rain);
    uniforms.uTime.value = time;
    dome.position.copy(cameraPos);
    const sd = uniforms.uSunDir.value;
    sunLight.target.position.set(cameraPos.x, 0, cameraPos.z);
    sunLight.position.set(cameraPos.x + sd.x * 75, Math.max(18, sd.y * 90), cameraPos.z + sd.z * 75);
  }

  return {
    dome,
    sunLight,
    hemiLight,
    applyWeather,
    update,
    getCurrent: () => current,
    dispose: () => {
      wet.dispose();
      dome.removeFromParent(); sunLight.removeFromParent(); sunLight.target.removeFromParent(); hemiLight.removeFromParent();
      if ([...envCache.values()].some(rt => rt.texture === scene.environment)) scene.environment = null;
      sunLight.shadow.dispose();
      uniforms.uNoise.value.dispose();
      domeGeo.dispose();
      domeMat.dispose();
      envCache.forEach((rt) => rt.dispose());
      envCache.clear();
      pmrem?.dispose();
    },
  };
}
