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
    zenith: 0x4e565e,
    midSky: 0x8e969b,
    horizon: 0xc6cbc9,
    cloudTint: 0x525a62,
    sunColor: 0xffeed6,
    sunDir: [0.34, 0.30, 0.89],
    sunIntensity: 1.55,
    hemiSky: 0xc2cacf,
    hemiGround: 0x3b3e41,
    hemiIntensity: 1.16,
    fogColor: 0xa2a9ad,
    fogDensity: 0.0026,
    waterBody: 0x1b2a31,
    waterSky: 0x9fa7ab,
    wind: 0.72,
    rain: 0.62,
    exposure: 1.02,
    lampStrength: 0.92,
    windowGlow: 0.95,
    headlightStrength: 0.45,
  },
  dusk: {
    id: 'dusk',
    label: 'Harbor Dusk',
    sublabel: 'Amber Break · Drizzle',
    zenith: 0x2d3242,
    midSky: 0x6b6472,
    horizon: 0xc29e8d,
    cloudTint: 0x3e3b47,
    sunColor: 0xffbe86,
    sunDir: [-0.68, 0.15, 0.72],
    sunIntensity: 1.52,
    hemiSky: 0xa69ca4,
    hemiGround: 0x2f2a2d,
    hemiIntensity: 1.04,
    fogColor: 0x7a6f70,
    fogDensity: 0.0029,
    waterBody: 0x1b1e28,
    waterSky: 0x9c847c,
    wind: 0.65,
    rain: 0.55,
    exposure: 1.06,
    lampStrength: 1.24,
    windowGlow: 1.38,
    headlightStrength: 0.88,
  },
  night: {
    id: 'night',
    label: 'Night Watch',
    sublabel: 'Sodium Fog · Rain',
    zenith: 0x182032,
    midSky: 0x2f384d,
    horizon: 0x4c5366,
    cloudTint: 0x202738,
    sunColor: 0xa8b8da,
    sunDir: [-0.36, 0.36, 0.86],
    sunIntensity: 0.52,
    hemiSky: 0x73819d,
    hemiGround: 0x21242f,
    hemiIntensity: 0.88,
    fogColor: 0x2a3140,
    fogDensity: 0.0027,
    waterBody: 0x0e1422,
    waterSky: 0x3b4358,
    wind: 0.82,
    rain: 0.84,
    exposure: 1.06,
    lampStrength: 1.65,
    windowGlow: 1.72,
    headlightStrength: 1.35,
  },
  squall: {
    id: 'squall',
    label: 'North Squall',
    sublabel: 'Heavy Rain · Gale',
    zenith: 0x293946,
    midSky: 0x5c6d7a,
    horizon: 0x92a2ac,
    cloudTint: 0x34424e,
    sunColor: 0xdce7ec,
    sunDir: [0.22, 0.26, 0.94],
    sunIntensity: 1.08,
    hemiSky: 0xa0b0bc,
    hemiGround: 0x2b3339,
    hemiIntensity: 1.02,
    fogColor: 0x677784,
    fogDensity: 0.0044,
    waterBody: 0x14222c,
    waterSky: 0x6f8390,
    wind: 1.45,
    rain: 1.32,
    exposure: 1.03,
    lampStrength: 1.38,
    windowGlow: 1.4,
    headlightStrength: 1.12,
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

    // Blend in true 2K photographic equirectangular maritime storm sky once loaded,
    // preserving luminous coastal horizon mist and soft overcast sunbreak glow!
    if (uPanoMix > 0.01) {
      float lon = atan(d.z, d.x) / (6.2831853) + 0.5 + uTime * 0.00055 * uWind;
      float lat = asin(clamp(d.y, -1.0, 1.0)) / 3.14159265 + 0.5;
      vec3 photoSky = texture2D(uPano, vec2(fract(lon), clamp(lat, 0.002, 0.998))).rgb;
      sky = mix(sky, photoSky, uPanoMix);
      float sunHalo = pow(sunward, 18.0) * uSunGlow * smoothstep(-0.02, 0.16, d.y);
      float sunDisk = pow(sunward, 220.0) * uSunGlow * 0.26 * smoothstep(0.02, 0.10, d.y);
      sky += uSunColor * (sunHalo * 0.20 + sunDisk);
      float seaMist = exp(-18.0 * abs(d.y)) * 0.44;
      sky = mix(sky, uHorizon + uSunColor * sunHalo * 0.10, seaMist);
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
  const assetBase = import.meta.env.BASE_URL;
  const panoUrls: Record<WeatherId, string> = {
    quayside: `${assetBase}assets/textures/sky_overcast.jpg`,
    dusk: `${assetBase}assets/textures/sky_dusk.jpg`,
    night: `${assetBase}assets/textures/sky_night.jpg`,
    squall: `${assetBase}assets/textures/sky_squall.jpg`,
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
        uniforms.uPanoMix.value = wid === 'quayside' ? 0.68 : wid === 'night' ? 0.66 : 0.78;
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
      uniforms.uPanoMix.value = id === 'quayside' ? 0.68 : id === 'night' ? 0.66 : 0.78;
    } else {
      uniforms.uPanoMix.value = 0.0;
    }
    uniforms.uZenith.value.setHex(preset.zenith);
    uniforms.uMid.value.setHex(preset.midSky);
    uniforms.uHorizon.value.setHex(preset.horizon);
    uniforms.uCloudTint.value.setHex(preset.cloudTint);
    uniforms.uSunColor.value.setHex(preset.sunColor);
    uniforms.uSunDir.value.set(...preset.sunDir).normalize();
    uniforms.uSunGlow.value = { quayside: 0.72, dusk: 0.92, night: .026, squall: .42 }[id];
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
