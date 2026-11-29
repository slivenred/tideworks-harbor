import * as THREE from 'three';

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
    zenith: 0x3b444d,
    midSky: 0x7a848d,
    horizon: 0xbac2c6,
    cloudTint: 0x4b535c,
    sunColor: 0xffe9cf,
    sunDir: [-0.55, 0.24, -0.79],
    sunIntensity: 1.85,
    hemiSky: 0x9aa8b3,
    hemiGround: 0x2c3035,
    hemiIntensity: 1.05,
    fogColor: 0x8d979f,
    fogDensity: 0.0036,
    waterBody: 0x16252e,
    waterSky: 0x7d8a93,
    wind: 0.72,
    rain: 0.65,
    exposure: 1.06,
    lampStrength: 0.75,
    windowGlow: 0.85,
    headlightStrength: 0.45,
  },
  dusk: {
    id: 'dusk',
    label: 'Harbor Dusk',
    sublabel: 'Amber Break · Drizzle',
    zenith: 0x262936,
    midSky: 0x625763,
    horizon: 0xcf956c,
    cloudTint: 0x3c343d,
    sunColor: 0xffb77c,
    sunDir: [-0.72, 0.14, -0.68],
    sunIntensity: 1.75,
    hemiSky: 0x877c85,
    hemiGround: 0x261f1e,
    hemiIntensity: 0.85,
    fogColor: 0x7c6a64,
    fogDensity: 0.004,
    waterBody: 0x171d24,
    waterSky: 0x8a6f63,
    wind: 0.65,
    rain: 0.55,
    exposure: 1.04,
    lampStrength: 1.15,
    windowGlow: 1.25,
    headlightStrength: 0.85,
  },
  night: {
    id: 'night',
    label: 'Night Watch',
    sublabel: 'Sodium Fog · Rain',
    zenith: 0x05080d,
    midSky: 0x0d141d,
    horizon: 0x19232e,
    cloudTint: 0x0b1017,
    sunColor: 0x708ba8,
    sunDir: [-0.4, 0.38, -0.83],
    sunIntensity: 0.42,
    hemiSky: 0x1c2836,
    hemiGround: 0x080a0d,
    hemiIntensity: 0.48,
    fogColor: 0x0c1218,
    fogDensity: 0.0033,
    waterBody: 0x060d13,
    waterSky: 0x141e27,
    wind: 0.82,
    rain: 0.88,
    exposure: 1.0,
    lampStrength: 1.55,
    windowGlow: 1.45,
    headlightStrength: 1.45,
  },
  squall: {
    id: 'squall',
    label: 'North Squall',
    sublabel: 'Heavy Rain · Gale',
    zenith: 0x18232c,
    midSky: 0x3a4a55,
    horizon: 0x677985,
    cloudTint: 0x23303a,
    sunColor: 0xd0dfe8,
    sunDir: [-0.5, 0.28, -0.82],
    sunIntensity: 1.05,
    hemiSky: 0x627785,
    hemiGround: 0x1b2126,
    hemiIntensity: 0.88,
    fogColor: 0x4c5d68,
    fogDensity: 0.0056,
    waterBody: 0x0d1b23,
    waterSky: 0x4f626e,
    wind: 1.45,
    rain: 1.35,
    exposure: 1.02,
    lampStrength: 1.35,
    windowGlow: 1.3,
    headlightStrength: 1.1,
  },
};

export const WEATHER_ORDER: WeatherId[] = ['quayside', 'dusk', 'night', 'squall'];

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uCloudTint;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform float uSunGlow;
  varying vec3 vDir;

  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i + vec3(0,0,0));
    float n100 = hash31(i + vec3(1,0,0));
    float n010 = hash31(i + vec3(0,1,0));
    float n110 = hash31(i + vec3(1,1,0));
    float n001 = hash31(i + vec3(0,0,1));
    float n101 = hash31(i + vec3(1,0,1));
    float n011 = hash31(i + vec3(0,1,1));
    float n111 = hash31(i + vec3(1,1,1));
    return mix(
      mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
      mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y),
      f.z
    );
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      v += a * noise3(p);
      p = p * 2.04 + vec3(11.3, 4.1, 7.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, 0.0, 1.0);
    vec3 base = mix(uHorizon, uMid, smoothstep(0.0, 0.28, h));
    base = mix(base, uZenith, smoothstep(0.22, 0.85, h));

    // Below horizon blends smoothly into marine haze
    if (d.y < 0.0) {
      base = mix(uHorizon, uCloudTint * 0.55, smoothstep(0.0, -0.25, d.y));
    }

    // Layered overcast storm cloud strata using continuous 3D sampling (seam-free)
    if (d.y > -0.04) {
      vec3 cloudCoord = vec3(d.xz / (max(d.y, 0.06) + 0.22) * 1.45, 0.0);
      cloudCoord.xy += vec2(uTime * 0.008, uTime * 0.004);
      float c1 = fbm3(vec3(cloudCoord.xy, 0.3));
      float c2 = fbm3(vec3(cloudCoord.xy * 2.3 - vec2(uTime * 0.012, 0.0), 1.9));
      float density = smoothstep(0.32, 0.78, c1 * 0.72 + c2 * 0.38);
      float horizonFade = smoothstep(-0.02, 0.14, d.y);

      float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
      vec3 litCloud = mix(uCloudTint, uHorizon * 1.15, smoothstep(0.35, 0.9, c2));
      litCloud += uSunColor * pow(sunDot, 5.0) * 0.42 * uSunGlow;
      base = mix(base, litCloud, density * 0.78 * horizonFade);

      // Soft sun/moon break through storm deck
      float halo = pow(sunDot, 16.0) * 0.42 * uSunGlow;
      float disk = smoothstep(0.9965, 0.9992, sunDot) * 0.85 * uSunGlow;
      base += uSunColor * (halo + disk) * horizonFade;
    }

    gl_FragColor = vec4(base, 1.0);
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
  const uniforms = {
    uZenith: { value: new THREE.Color(WEATHER_PRESETS.quayside.zenith) },
    uMid: { value: new THREE.Color(WEATHER_PRESETS.quayside.midSky) },
    uHorizon: { value: new THREE.Color(WEATHER_PRESETS.quayside.horizon) },
    uCloudTint: { value: new THREE.Color(WEATHER_PRESETS.quayside.cloudTint) },
    uSunColor: { value: new THREE.Color(WEATHER_PRESETS.quayside.sunColor) },
    uSunDir: { value: new THREE.Vector3(-0.55, 0.24, -0.79).normalize() },
    uTime: { value: 0 },
    uSunGlow: { value: 1.0 },
  };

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

    if (!pmrem) {
      pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
    }

    // Build a studio-calibrated harbor reflection environment scene so metallic car bodies
    // and wet asphalt receive crisp sky bands + warm quay lamp highlights
    const envScene = new THREE.Scene();
    const envSkyGeo = new THREE.SphereGeometry(40, 32, 16);
    const envSkyMat = new THREE.ShaderMaterial({
      uniforms: {
        uZenith: { value: new THREE.Color(preset.zenith) },
        uMid: { value: new THREE.Color(preset.midSky) },
        uHorizon: { value: new THREE.Color(preset.horizon) },
        uCloudTint: { value: new THREE.Color(preset.cloudTint) },
        uSunColor: { value: new THREE.Color(preset.sunColor) },
        uSunDir: { value: new THREE.Vector3(...preset.sunDir).normalize() },
        uTime: { value: 12.0 },
        uSunGlow: { value: preset.id === 'night' ? 0.35 : 1.0 },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
    });
    envScene.add(new THREE.Mesh(envSkyGeo, envSkyMat));

    // Bright overcast strip & warm harbor quay reflections
    const stripGeo = new THREE.PlaneGeometry(24, 4.5);
    const brightStrip = new THREE.Mesh(
      stripGeo,
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(preset.horizon).multiplyScalar(preset.id === 'night' ? 0.65 : 1.55),
        side: THREE.DoubleSide,
      }),
    );
    brightStrip.position.set(0, 14, -18);
    brightStrip.lookAt(0, 0, 0);
    envScene.add(brightStrip);

    const lampCol = new THREE.Color(0xffb463).multiplyScalar(preset.id === 'night' ? 3.2 : 1.4);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const bulb = new THREE.Mesh(
        new THREE.PlaneGeometry(3.2, 1.4),
        new THREE.MeshBasicMaterial({ color: lampCol, side: THREE.DoubleSide }),
      );
      bulb.position.set(Math.cos(ang) * 20, 4.5, Math.sin(ang) * 20);
      bulb.lookAt(0, 0, 0);
      envScene.add(bulb);
    }

    const rt = pmrem.fromScene(envScene, 0.035);
    envSkyGeo.dispose();
    envSkyMat.dispose();
    stripGeo.dispose();
    envCache.set(preset.id, rt);
    return rt.texture;
  }

  function applyWeather(id: WeatherId, renderer: THREE.WebGLRenderer, targetScene: THREE.Scene): WeatherPreset {
    const preset = WEATHER_PRESETS[id];
    current = preset;
    uniforms.uZenith.value.setHex(preset.zenith);
    uniforms.uMid.value.setHex(preset.midSky);
    uniforms.uHorizon.value.setHex(preset.horizon);
    uniforms.uCloudTint.value.setHex(preset.cloudTint);
    uniforms.uSunColor.value.setHex(preset.sunColor);
    uniforms.uSunDir.value.set(...preset.sunDir).normalize();
    uniforms.uSunGlow.value = id === 'night' ? 0.35 : id === 'squall' ? 0.45 : 1.05;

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
      domeGeo.dispose();
      domeMat.dispose();
      envCache.forEach((rt) => rt.dispose());
      envCache.clear();
      pmrem?.dispose();
    },
  };
}
