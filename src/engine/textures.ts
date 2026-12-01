import * as THREE from 'three';

// Periodic, deterministic fields. Bake the broad octave bands on a small lattice;
// only grain, paint coverage and slab edges need evaluating at full resolution.
function hash2(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + seed;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smooth(x: number): number {
  x = Math.min(1, Math.max(0, x));
  return x * x * (3 - 2 * x);
}

function noise(x: number, y: number, nx: number, ny: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = smooth(x - ix), fy = smooth(y - iy);
  const x0 = ix & (nx - 1), x1 = (ix + 1) & (nx - 1);
  const y0 = iy & (ny - 1), y1 = (iy + 1) & (ny - 1);
  const a = hash2(x0, y0, seed), b = hash2(x0, y1, seed);
  return (a + (hash2(x1, y0, seed) - a) * fx) * (1 - fy)
       + (b + (hash2(x1, y1, seed) - b) * fx) * fy;
}

function field(size: number, nx: number, ny: number, seed: number): Uint8Array {
  const gridSize = 128;
  const grid = new Float32Array(gridSize * gridSize);
  for (let y = 0; y < gridSize; y++) {
    for (let x = 0; x < gridSize; x++) {
      const u = x * nx / gridSize, v = y * ny / gridSize;
      const warp = noise(u + 0.6, v + 0.4, nx, ny, seed + 13);
      const a = noise(u + warp, v - warp, nx, ny, seed);
      const b = noise(u * 2 + warp, v * 2, nx * 2, ny * 2, seed + 41);
      const c = noise(u * 8, v * 8, nx * 8, ny * 8, seed + 73);
      grid[y * gridSize + x] = 255 * (0.58 * a + 0.30 * b + 0.12 * c);
    }
  }
  const out = new Uint8Array(size * size);
  const step = size / gridSize;
  for (let y = 0; y < size; y++) {
    const gy = Math.floor(y / step);
    const a = gy * gridSize, b = ((gy + 1) % gridSize) * gridSize;
    const fy = (y % step) / step;
    for (let gx = 0; gx < gridSize; gx++) {
      const next = (gx + 1) % gridSize;
      const left = grid[a + gx] * (1 - fy) + grid[b + gx] * fy;
      const right = grid[a + next] * (1 - fy) + grid[b + next] * fy;
      const i = y * size + gx * step;
      for (let k = 0; k < step; k++) out[i + k] = left + (right - left) * k / step;
    }
  }
  return out;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return [canvas, canvas.getContext('2d')!];
}

function dataMap(bytes: Uint8Array, size: number): THREE.DataTexture {
  const map = new THREE.DataTexture(bytes, size, size);
  // All CPU rasters use canvas (top-left) row order; match CanvasTexture's UVs.
  map.flipY = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

function normalMapFromHeight(height: Float32Array, size: number, strength: number, rough?: Uint8Array) {
  const mask = size - 1;
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const row = y * size, before = ((y - 1) & mask) * size, after = ((y + 1) & mask) * size;
    for (let x = 0; x < size; x++) {
      const i = (row + x) * 4;
      if (rough && rough[i + 1] <= 23) {
        out[i] = out[i + 1] = 128;
        out[i + 2] = 255;
      } else {
        const dx = (height[row + ((x - 1) & mask)] - height[row + ((x + 1) & mask)]) * strength;
        const dy = (height[after + x] - height[before + x]) * strength;
        const scale = 127.5 / Math.sqrt(1 + dx * dx + dy * dy);
        out[i] = 128 + dx * scale;
        out[i + 1] = 128 + dy * scale;
        out[i + 2] = Math.round(127.5 + scale);
      }
      out[i + 3] = 255;
    }
  }
  return dataMap(out, size);
}

export interface TextureBank {
  asphaltMap: THREE.CanvasTexture;
  asphaltRoughness: THREE.DataTexture;
  asphaltNormal: THREE.DataTexture;
  concreteMap: THREE.CanvasTexture;
  concreteRoughness: THREE.DataTexture;
  concreteNormal: THREE.DataTexture;
  brickMap: THREE.CanvasTexture;
  brickNormal: THREE.DataTexture;
  corrugatedMap: THREE.CanvasTexture;
  corrugatedNormal: THREE.DataTexture;
  windowAtlas: THREE.CanvasTexture;
  windowEmissive: THREE.CanvasTexture;
  rainBeadNormal: THREE.DataTexture;
  tireNormal: THREE.DataTexture;
  leatherNormal: THREE.DataTexture;
  gratingMap: THREE.CanvasTexture;
  gratingNormal?: THREE.DataTexture;
  stuccoConcreteMap?: THREE.CanvasTexture;
  stuccoConcreteNormal?: THREE.DataTexture;
  makeLicensePlate: (plate: string) => THREE.CanvasTexture;
  dispose: () => void;
}

export function createTextureBank(maxAnisotropy: number): TextureBank {
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));
  const allTextures: THREE.Texture[] = [];

  const register = <T extends THREE.Texture>(tex: T, srgb = false, repeatX = 1, repeatY = 1): T => {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = aniso;
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    allTextures.push(tex);
    return tex;
  };

  function deck(asphalt: boolean) {
    const size = 1024;
    const [canvas, ctx] = makeCanvas(size, size);
    const img = ctx.createImageData(size, size);
    const pixels = img.data;
    const height = new Float32Array(size * size);
    const rough = new Uint8Array(size * size * 4);
    const basin = field(size, asphalt ? 8 : 4, 4, asphalt ? 419 : 631);
    const wear = field(size, asphalt ? 16 : 32, 8, asphalt ? 211 : 601);
    const tracks = Float32Array.from({ length: size }, (_, x) => {
      const distance = Math.min(Math.abs(x / size - 0.27), Math.abs(x / size - 0.73));
      return 1 - smooth((distance - 0.018) / 0.105);
    });

    for (let y = 0; y < size; y++) {
      const dash = y % 512;
      const jointY = Math.min(y % 512, 512 - (y % 512));
      for (let x = 0; x < size; x++) {
        const n = y * size + x, i = n * 4;
        const low = basin[n] / 255, mid = wear[n] / 255;
        const grit = hash2(x, y, 619) - 0.5;
        let r: number, g: number, b: number, h: number, roughness: number;
        if (asphalt) {
          const rut = tracks[x] * (0.72 + 0.28 * mid);
          const water = smooth((low + rut * 0.075 + mid * 0.08 - 0.615) * 13);
          const tar = (1 - smooth(Math.abs(mid - 0.48) * 140)) * smooth((low - 0.4) * 6);
          const oil = smooth((mid - 0.62) * 9) * water;
          const lum = 28.5 + (mid - 0.5) * 13 + grit * 3.4 - 2.5 * water - rut * 2.2 - tar * 4;
          r = lum + oil * 2.5; g = lum + 4; b = lum + 8 + oil * 2;
          const edge = Math.min(Math.abs(x - 67), Math.abs(x - 957)) - 4.2;
          const stripe = Math.abs(x - 512) - 5.4;
          const paintEdge = Math.min(edge, dash > 45 && dash < 292 ? stripe : 1024);
          if (paintEdge < 2) {
            const abrasion = smooth((mid * 0.61 + low * 0.30 + grit * 0.24 - 0.26) * 5.8);
            const paint = smooth(0.8 - paintEdge + grit * 1.8) * abrasion * (0.72 - water * 0.12);
            const ochre = stripe < edge;
            r += ((ochre ? 164 : 176) - r) * paint;
            g += ((ochre ? 134 : 177) - g) * paint;
            b += ((ochre ? 76 : 169) - b) * paint;
          }
          h = (grit * 0.15 + mid * 0.52 - tar * 0.14) * (1 - water);
          const damp = 0.33 + 0.13 * mid - 0.052 * rut;
          roughness = damp + ((0.044 + mid * 0.041) - damp) * water;
        } else {
          const jointX = Math.min(x % 256, 256 - (x % 256));
          const lip = smooth((Math.min(jointX, jointY) + grit * 0.7 - 0.7) / 3.3);
          const slab = hash2(x >> 8, y >> 9, 701);
          const wet = smooth((low + 0.09 * mid - 0.62) * 12) * lip;
          const salt = smooth((mid - 0.53) * 6) * (1 - wet);
          const lum = 76 + slab * 7 + low * 13 + mid * 11 + grit * 5 + salt * 8 - wet * 18 - (1 - lip) * 24;
          r = lum + salt * 2; g = lum + 0.8; b = lum - 0.8 - salt * 2;
          h = (grit * 0.12 + mid * 0.46) * (1 - wet) - 0.43 * (1 - lip);
          roughness = 0.58 - 0.52 * wet;
        }
        pixels[i] = r; pixels[i + 1] = g; pixels[i + 2] = b; pixels[i + 3] = 255;
        rough[i] = rough[i + 1] = rough[i + 2] = Math.round(roughness * 255);
        rough[i + 3] = 255;
        height[n] = h;
      }
    }
    ctx.putImageData(img, 0, 0);
    const roughnessMap = register(dataMap(rough, size));
    roughnessMap.name = asphalt ? 'Harbor asphalt roughness' : 'Harbor quay roughness';
    roughnessMap.userData.wetHarborDeck = true;
    return {
      map: register(new THREE.CanvasTexture(canvas), true),
      normal: register(normalMapFromHeight(height, size, asphalt ? 0.85 : 1.05, rough)),
      roughness: roughnessMap,
    };
  }
  const asphalt = deck(true), quay = deck(false);

  function masonry(brick: boolean) {
    const size = 512;
    const [canvas, ctx] = makeCanvas(size, size);
    const img = ctx.createImageData(size, size), height = new Float32Array(size * size);
    const wash = field(size, 32, 4, 1733), clay = field(size, 16, 16, 751);
    for (let y = 0; y < size; y++) {
      const row = y >> 5, ly = y & 31;
      const damp = smooth((y / size - 0.68) * 3.3);
      for (let x = 0; x < size; x++) {
        const i = y * size + x;
        const bx = (x + (row % 2) * 32) & 511, lx = bx & 63;
        const grain = hash2(x, y, 733) - 0.5;
        const firing = hash2(bx >> 6, row, 701);
        const mottling = clay[i] / 255;
        const runoff = smooth((wash[i] / 255 - 0.5) * 4);
        const patina = (mottling - 0.5) * 20 + grain * 4 - runoff * (12 - 4 * ly / 32) - damp * 10;
        const margin = Math.min(lx, 64 - lx, ly, 32 - ly) + mottling * 1.4 + grain * 0.7;
        const face = smooth((margin - 1.3) / 2.5);
        const lum = brick ? 77 + patina : 111 + patina;
        img.data[4 * i] = lum + (brick ? face * (9 + firing * 32) : 2);
        img.data[4 * i + 1] = lum + (brick ? face * (-15 + firing * 17) : 1);
        img.data[4 * i + 2] = lum + (brick ? face * (-24 + firing * 11) - 4 : -2);
        img.data[4 * i + 3] = 255;
        height[i] = (brick ? face * 0.7 : 0) + grain * 0.11 + mottling * 0.38;
      }
    }
    ctx.putImageData(img, 0, 0);
    return { map: register(new THREE.CanvasTexture(canvas), true), normal: register(normalMapFromHeight(height, size, 1.05)) };
  }
  const brick = masonry(true);

  const mSize = 256;
  const [mCanvas, mCtx] = makeCanvas(mSize, mSize);
  const mHeight = new Float32Array(mSize * mSize);
  for (let y = 0; y < mSize; y++) {
    const wave = Math.sin(y / mSize * Math.PI * 36) * 0.5 + 0.5;
    const shade = Math.round(88 + wave * 36);
    mCtx.fillStyle = `rgb(${shade},${shade + 3},${shade + 5})`;
    mCtx.fillRect(0, y, mSize, 1);
    for (let x = 0; x < mSize; x++) mHeight[y * mSize + x] = wave * 0.85 + hash2(x, y, 809) * 0.06;
  }
  const corrugatedMap = register(new THREE.CanvasTexture(mCanvas), true);
  const corrugatedNormal = register(normalMapFromHeight(mHeight, mSize, 2.4));

  const [windows, glass] = makeCanvas(1024, 1024);
  const [emission, light] = makeCanvas(1024, 1024);
  // Draw the same occluders into both passes: fixtures glow behind the steel and blinds.
  for (const ctx of [glass, light]) {
    const emitting = ctx === light;
    for (let room = 0; room < 16; room++) {
      ctx.save();
      ctx.translate(room % 4 * 256, Math.floor(room / 4) * 256);
      const lit = hash2(room, 0, 881) > 0.32, warm = hash2(room, 1, 887) > 0.38;
      ctx.fillStyle = emitting ? '#000' : '#23282a';
      ctx.fillRect(0, 0, 256, 256);
      const wall = ctx.createLinearGradient(12, 18, 48, 246);
      wall.addColorStop(0, lit ? (warm ? '#7c6349' : '#65716d') : '#262d32');
      wall.addColorStop(0.34, lit ? (warm ? '#cead7c' : '#9eada6') : '#30363a');
      wall.addColorStop(1, lit ? (warm ? '#554b3e' : '#424b4c') : '#192025');
      ctx.fillStyle = wall;
      ctx.fillRect(8, 8, 240, 240);
      ctx.beginPath();
      ctx.moveTo(8, 8); ctx.lineTo(48, 43); ctx.lineTo(48, 208); ctx.lineTo(8, 248);
      ctx.fillStyle = 'rgba(16,20,23,.42)'; ctx.fill();
      ctx.beginPath();
      ctx.moveTo(8, 8); ctx.lineTo(248, 8); ctx.lineTo(213, 43); ctx.lineTo(48, 43);
      ctx.fillStyle = 'rgba(20,20,23,.48)'; ctx.fill();
      const fx = 106 + hash2(room, 2, 901) * 56;
      if (lit) {
        const glow = ctx.createRadialGradient(fx, 31, 2, fx, 40, 86);
        glow.addColorStop(0, warm ? '#ffe6bdaa' : '#e9f7e5aa'); glow.addColorStop(1, '#fff0');
        ctx.fillStyle = glow; ctx.fillRect(10, 10, 236, 160);
        ctx.fillStyle = warm ? '#fff0cb' : '#e2f6ec';
        ctx.fillRect(fx - 37, 27, 74, 3); ctx.fillRect(fx - 33, 32, 66, 2);
      }
      ctx.fillStyle = 'rgba(13,17,19,.78)';
      const desk = 153 + hash2(room, 3, 929) * 38;
      if (room % 3 === 0) {
        for (let shelf = 0; shelf < 3; shelf++) {
          const top = 103 + shelf * 38;
          ctx.fillRect(52, top, 154, 4);
          for (let box = 0; box < 4; box++) {
            const h = 9 + 15 * hash2(room, shelf * 4 + box, 939);
            ctx.fillRect(58 + 34 * box, top - h, 23, h);
          }
        }
        ctx.fillRect(55, 78, 4, 124); ctx.fillRect(198, 78, 4, 124);
      } else {
        ctx.fillRect(50, desk, 150, 5); ctx.fillRect(58, desk, 5, 40); ctx.fillRect(179, desk, 5, 40);
        ctx.fillRect(fx - 20, desk - 32, 40, 24); ctx.fillRect(fx - 2, desk - 8, 4, 8);
        ctx.fillRect(68, desk - 15, 18, 15);
      }
      const blinds = 14 + hash2(room, 4, 941) * 83;
      ctx.fillStyle = 'rgba(23,25,26,.59)';
      for (let y = 12; y < blinds; y += 7) ctx.fillRect(9, y, 238, 2.5);
      if (emitting) {
        ctx.fillStyle = lit ? 'rgba(0,0,0,.22)' : '#000'; ctx.fillRect(0, 0, 256, 256);
      } else {
        const dirt = ctx.createRadialGradient(124, 108, 85, 124, 108, 172);
        dirt.addColorStop(0, '#b9c6c300'); dirt.addColorStop(0.84, '#a3b1b21a'); dirt.addColorStop(1, '#25313380');
        ctx.fillStyle = dirt; ctx.fillRect(8, 8, 240, 240);
      }
      ctx.fillStyle = emitting ? '#000' : '#20262a';
      ctx.fillRect(124, 6, 6, 244); ctx.fillRect(7, 92, 242, 5);
      ctx.fillRect(0, 243, 256, 13);
      if (!emitting) {
        ctx.fillStyle = '#44494a'; ctx.fillRect(130, 8, 1, 235); ctx.fillRect(8, 243, 240, 2);
      }
      ctx.restore();
    }
  }
  const windowAtlas = register(new THREE.CanvasTexture(windows), true);
  const windowEmissive = register(new THREE.CanvasTexture(emission), true);

  const size = 256;
  const beads = new Float32Array(size * size);
  for (let i = 0; i < 650; i++) {
    const cx = hash2(i, 1, 953) * size, cy = hash2(i, 2, 967) * size;
    const radius = 1.1 + 2.2 * hash2(i, 3, 977) ** 2;
    for (let y = Math.floor(cy - radius); y <= cy + radius; y++) {
      for (let x = Math.floor(cx - radius); x <= cx + radius; x++) {
        const cap = Math.max(0, 1 - ((x - cx) ** 2 + (y - cy) ** 2) / (radius * radius));
        const j = (y & 255) * size + (x & 255);
        beads[j] = Math.max(beads[j], 0.13 * radius * cap * cap);
      }
    }
  }
  const rainBeadNormal = register(normalMapFromHeight(beads, size, 0.95), false, 3, 3);
  const tread = new Float32Array(size * size), hide = new Float32Array(size * size);
  const pebbles = field(size, 32, 32, 1103);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, i = y * size + x;
      const groove = Math.min(Math.abs(u - 0.28), Math.abs(u - 0.5), Math.abs(u - 0.72)) < 0.032;
      const sipe = Math.sin((y / size * 28 + Math.abs(u - 0.5) * 4) * Math.PI * 2) > 0.65;
      tread[i] = (groove ? 0.15 : 1) * (sipe ? 0.45 : 1);
      hide[i] = 0.48 * smooth((pebbles[i] - 79) / 69) + hash2(x, y, 1109) * 0.045;
    }
  }
  const tireNormal = register(normalMapFromHeight(tread, size, 2.2), false, 1, 3);
  const leatherNormal = register(normalMapFromHeight(hide, size, 0.8), false, 4, 4);

  const [steel, steelCtx] = makeCanvas(size, size);
  const steelImg = steelCtx.createImageData(size, size), steelHeight = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const brush = hash2(0, y, 1207) * 3;
    for (let x = 0; x < size; x++) {
      const channel = Math.abs(y - 195);
      const slot = smooth((13 - channel) * 0.8) * smooth((Math.min(x % 12, 12 - x % 12) - 2) * 0.85);
      const seam = x < 2 || y < 2 || channel === 18;
      const shade = 64 + brush + hash2(x >> 4, y, 1213) * 4 - slot * 37 - (seam ? 21 : 0);
      const i = y * size + x;
      steelImg.data[4 * i] = shade; steelImg.data[4 * i + 1] = shade + 2;
      steelImg.data[4 * i + 2] = shade + 3; steelImg.data[4 * i + 3] = 255;
      steelHeight[i] = -slot * 0.65 - (seam ? 0.28 : 0) + brush * 0.008;
    }
  }
  steelCtx.putImageData(steelImg, 0, 0);
  const gratingMap = register(new THREE.CanvasTexture(steel), true, 4, 4);
  const gratingNormal = register(normalMapFromHeight(steelHeight, size, 1), false, 4, 4);

  function makeLicensePlate(plate: string) {
    const [canvas, ctx] = makeCanvas(512, 192);
    const metal = ctx.createLinearGradient(0, 0, 36, 192);
    for (const [at, color] of [[0, '#30383a'], [0.07, '#c3c6be'], [0.16, '#626865'], [0.88, '#4b5251'], [1, '#a3a69c']] as const)
      metal.addColorStop(at, color);
    ctx.fillStyle = metal; ctx.fillRect(0, 0, 512, 192);
    ctx.fillStyle = '#c9c9b9'; ctx.fillRect(9, 9, 494, 174);
    for (let i = 0; i < 420; i++) {
      const x = hash2(i, 1, 1321) * 490;
      const y = hash2(i, 2, 1327) ** 3 * 78;
      ctx.fillStyle = 'rgba(66,60,47,.15)'; ctx.fillRect(10 + x, i % 2 ? 10 + y : 180 - y, 2, 1.5);
    }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#414b4b'; ctx.font = '600 22px monospace'; ctx.fillText('TIDEWORKS PORT AUTH', 256, 43);
    ctx.fillStyle = '#222b2b'; ctx.font = 'bold 87px monospace'; ctx.fillText(plate, 256, 141, 410);
    for (const x of [30, 482]) for (const y of [31, 161]) {
      ctx.fillStyle = '#5c635f'; ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#b4b7af'; ctx.fillRect(x - 3, y - 1, 6, 1.5);
    }
    const tex = register(new THREE.CanvasTexture(canvas), true);
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  // Progressively swap in 1024px photographic PBR maps baked in public/assets/textures/
  // while preserving exact texture instances, UV repeat, anisotropy, and wetHarborDeck flags.
  const imgLoader = new THREE.ImageLoader();
  function upgradeWithPhoto(target: THREE.Texture, url: string, srgb: boolean): void {
    imgLoader.load(
      url,
      (img) => {
        // Resize or draw onto a canvas if DataTexture -> convert to regular image backing seamlessly
        target.image = img;
        target.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        target.generateMipmaps = true;
        target.minFilter = THREE.LinearMipmapLinearFilter;
        target.magFilter = THREE.LinearFilter;
        target.needsUpdate = true;
      },
      undefined,
      () => {
        /* Fallback procedural texture remains active */
      },
    );
  }
  const assetBase = import.meta.env.BASE_URL;
  upgradeWithPhoto(asphalt.map, `${assetBase}assets/textures/asphalt_albedo.jpg`, true);
  upgradeWithPhoto(asphalt.normal, `${assetBase}assets/textures/asphalt_normal.jpg`, false);
  upgradeWithPhoto(asphalt.roughness, `${assetBase}assets/textures/asphalt_roughness.jpg`, false);
  upgradeWithPhoto(quay.map, `${assetBase}assets/textures/concrete_albedo.jpg`, true);
  upgradeWithPhoto(quay.normal, `${assetBase}assets/textures/concrete_normal.jpg`, false);
  upgradeWithPhoto(quay.roughness, `${assetBase}assets/textures/concrete_roughness.jpg`, false);
  upgradeWithPhoto(brick.map, `${assetBase}assets/textures/brick_albedo.jpg`, true);
  upgradeWithPhoto(brick.normal, `${assetBase}assets/textures/brick_normal.jpg`, false);

  // The current harbor only requests brick. Generate the optional plaster pair on first use.
  let stucco: ReturnType<typeof masonry> | undefined;
  function plaster() { return stucco ??= masonry(false); }
  return {
    asphaltMap: asphalt.map, asphaltNormal: asphalt.normal, asphaltRoughness: asphalt.roughness,
    concreteMap: quay.map, concreteNormal: quay.normal, concreteRoughness: quay.roughness,
    brickMap: brick.map, brickNormal: brick.normal,
    get stuccoConcreteMap() { return plaster().map; },
    get stuccoConcreteNormal() { return plaster().normal; },
    corrugatedMap, corrugatedNormal, windowAtlas, windowEmissive,
    rainBeadNormal, tireNormal, leatherNormal, gratingMap, gratingNormal, makeLicensePlate,
    dispose() { for (const tex of allTextures) tex.dispose(); allTextures.length = 0; },
  };
}
