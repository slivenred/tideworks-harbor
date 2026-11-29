import * as THREE from 'three';

function hash2(x: number, y: number, seed = 1337): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function tileableValueNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;

  const n00 = hash2(ix0, iy0, seed);
  const n10 = hash2(ix1, iy0, seed);
  const n01 = hash2(ix0, iy1, seed);
  const n11 = hash2(ix1, iy1, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function tileableFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += tileableValueNoise(u, v, p, seed + o * 97) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function normalMapFromHeight(height: Float32Array, size: number, strength: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (height[y * size + xp] - height[y * size + xm]) * strength;
      const dy = (height[yp * size + x] - height[ym * size + x]) * strength;
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      data[i] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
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

  // 1. Wet Harbor Asphalt (512x512 seamless + wheel ruts + puddles + road markings)
  const aSize = 512;
  const [aCanvas, aCtx] = makeCanvas(aSize, aSize);
  const aImg = aCtx.createImageData(aSize, aSize);
  const aHeight = new Float32Array(aSize * aSize);
  const aRoughData = new Uint8Array(aSize * aSize * 4);

  for (let y = 0; y < aSize; y++) {
    const v = y / aSize;
    for (let x = 0; x < aSize; x++) {
      const u = x / aSize;
      const macro = tileableFbm(u, v, 4, 4, 101);
      const mid = tileableFbm(u, v, 16, 3, 211);
      const grain = hash2(x, y, 307);

      // Tire wear tracks along 0.25 and 0.75 across road width
      const rutLeft = Math.exp(-Math.pow((u - 0.27) / 0.11, 2));
      const rutRight = Math.exp(-Math.pow((u - 0.73) / 0.11, 2));
      const rut = Math.max(rutLeft, rutRight);

      // Rain pooling puddles concentrated near edges and low patches
      const puddleNoise = tileableFbm(u, v, 3, 4, 419);
      const edgePool = Math.exp(-Math.pow((u - 0.11) / 0.08, 2)) + Math.exp(-Math.pow((u - 0.89) / 0.08, 2));
      const puddleVal = puddleNoise * 0.78 + rut * 0.22 + edgePool * 0.28;
      const puddleMask = THREE.MathUtils.smoothstep(puddleVal, 0.56, 0.74);

      // Dark rain-soaked asphalt base
      let lum = 28 + macro * 18 + mid * 10 + (grain - 0.5) * 10 - puddleMask * 11 - rut * 4;

      // Subtle tar seam lines
      const crack = Math.abs(tileableFbm(u * 1.0, v * 1.0, 6, 3, 523) - 0.5);
      if (crack < 0.008) lum -= 10;

      const idx = (y * aSize + x) * 4;
      aImg.data[idx] = Math.max(10, Math.min(255, Math.round(lum * 0.96)));
      aImg.data[idx + 1] = Math.max(10, Math.min(255, Math.round(lum * 0.99)));
      aImg.data[idx + 2] = Math.max(12, Math.min(255, Math.round(lum * 1.05)));
      aImg.data[idx + 3] = 255;

      // Height flattens in puddles so wet reflections stay razor sharp
      const rawH = mid * 0.55 + grain * 0.45;
      aHeight[y * aSize + x] = rawH * (1 - puddleMask * 0.88);

      // Roughness: puddles = ~0.07, wet ruts = ~0.16, damp aggregate = ~0.42
      const rough = THREE.MathUtils.lerp(0.46 - rut * 0.16 + (mid - 0.5) * 0.14, 0.065, puddleMask);
      const rByte = Math.round(THREE.MathUtils.clamp(rough, 0.05, 0.82) * 255);
      aRoughData[idx] = rByte;
      aRoughData[idx + 1] = rByte;
      aRoughData[idx + 2] = rByte;
      aRoughData[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);

  // Weathered painted harbor road markings
  // Faded warm-ochre center dashed line
  aCtx.save();
  aCtx.globalAlpha = 0.58;
  aCtx.fillStyle = '#b99d62';
  for (let d = 0; d < 2; d++) {
    const startY = d * 256 + 34;
    aCtx.fillRect(aSize * 0.5 - 4, startY, 8, 128);
  }
  // Faded white shoulder lines
  aCtx.globalAlpha = 0.44;
  aCtx.fillStyle = '#c8cfd2';
  aCtx.fillRect(aSize * 0.065, 0, 7, aSize);
  aCtx.fillRect(aSize * 0.935 - 7, 0, 7, aSize);
  // Subtle weathering grit over paint
  aCtx.globalAlpha = 0.22;
  for (let i = 0; i < 600; i++) {
    const rx = hash2(i, 1, 901) * aSize;
    const ry = hash2(i, 2, 902) * aSize;
    aCtx.fillStyle = '#1b1f23';
    aCtx.fillRect(rx, ry, 4 + hash2(i, 3, 903) * 8, 3 + hash2(i, 4, 904) * 10);
  }
  aCtx.restore();

  const asphaltMap = register(new THREE.CanvasTexture(aCanvas), true);
  const asphaltNormal = register(normalMapFromHeight(aHeight, aSize, 2.2), false);
  const asphaltRoughness = register(new THREE.DataTexture(aRoughData, aSize, aSize), false);
  asphaltRoughness.minFilter = THREE.LinearMipmapLinearFilter;
  asphaltRoughness.generateMipmaps = true;
  asphaltRoughness.needsUpdate = true;

  // 2. Wet Quay Concrete Slabs (512x512 — Motor Pool & Sidewalks)
  const cSize = 512;
  const [cCanvas, cCtx] = makeCanvas(cSize, cSize);
  const cImg = cCtx.createImageData(cSize, cSize);
  const cHeight = new Float32Array(cSize * cSize);
  const cRoughData = new Uint8Array(cSize * cSize * 4);

  for (let y = 0; y < cSize; y++) {
    const v = y / cSize;
    for (let x = 0; x < cSize; x++) {
      const u = x / cSize;
      const macro = tileableFbm(u, v, 4, 4, 601);
      const mid = tileableFbm(u, v, 14, 3, 613);
      const grit = hash2(x, y, 619);
      const puddle = THREE.MathUtils.smoothstep(tileableFbm(u, v, 3, 4, 631), 0.54, 0.72);

      // Slab joints every 128px
      const gx = x % 128;
      const gy = y % 128;
      const joint = gx < 3 || gy < 3 ? 1 : 0;

      const lum = (56 + macro * 28 + mid * 14 + (grit - 0.5) * 10 - puddle * 18 - joint * 24);
      const i = (y * cSize + x) * 4;
      cImg.data[i] = Math.max(14, Math.min(255, Math.round(lum * 0.98)));
      cImg.data[i + 1] = Math.max(14, Math.min(255, Math.round(lum * 1.0)));
      cImg.data[i + 2] = Math.max(16, Math.min(255, Math.round(lum * 1.03)));
      cImg.data[i + 3] = 255;

      cHeight[y * cSize + x] = (mid * 0.65 + grit * 0.35) * (1 - puddle * 0.85) - joint * 0.6;
      const r = THREE.MathUtils.lerp(0.56 + (mid - 0.5) * 0.16, 0.08, puddle);
      const rb = Math.round(THREE.MathUtils.clamp(r, 0.06, 0.88) * 255);
      cRoughData[i] = rb;
      cRoughData[i + 1] = rb;
      cRoughData[i + 2] = rb;
      cRoughData[i + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  const concreteMap = register(new THREE.CanvasTexture(cCanvas), true);
  const concreteNormal = register(normalMapFromHeight(cHeight, cSize, 2.4), false);
  const concreteRoughness = register(new THREE.DataTexture(cRoughData, cSize, cSize), false);
  concreteRoughness.minFilter = THREE.LinearMipmapLinearFilter;
  concreteRoughness.generateMipmaps = true;
  concreteRoughness.needsUpdate = true;

  // 3. Weathered Port Warehouse Brick (512x512)
  const bSize = 512;
  const [bCanvas, bCtx] = makeCanvas(bSize, bSize);
  const bHeight = new Float32Array(bSize * bSize);
  bCtx.fillStyle = '#36322f';
  bCtx.fillRect(0, 0, bSize, bSize);
  const rows = 16;
  const cols = 8;
  const rowH = bSize / rows;
  const colW = bSize / cols;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const h = hash2(c + 10, r + 10, 701);
      const red = Math.round(92 + h * 36);
      const grn = Math.round(62 + h * 22);
      const blu = Math.round(52 + h * 18);
      bCtx.fillStyle = `rgb(${red},${grn},${blu})`;
      const bx = c * colW + offset + 2;
      const by = r * rowH + 2;
      bCtx.fillRect(bx, by, colW - 4, rowH - 4);
    }
  }
  // Rain runoff & soot wash
  const grad = bCtx.createLinearGradient(0, 0, 0, bSize);
  grad.addColorStop(0, 'rgba(18,22,26,0.34)');
  grad.addColorStop(0.5, 'rgba(18,22,26,0.06)');
  grad.addColorStop(1, 'rgba(15,19,22,0.42)');
  bCtx.fillStyle = grad;
  bCtx.fillRect(0, 0, bSize, bSize);

  for (let y = 0; y < bSize; y++) {
    const r = Math.floor(y / rowH);
    const ly = y - r * rowH;
    const offset = (r % 2) * (colW * 0.5);
    for (let x = 0; x < bSize; x++) {
      const lx = ((x - offset) % colW + colW) % colW;
      const mortar = ly < 3 || lx < 3 ? 0 : 1;
      bHeight[y * bSize + x] = mortar * (0.72 + hash2(x, y, 733) * 0.28);
    }
  }
  const brickMap = register(new THREE.CanvasTexture(bCanvas), true);
  const brickNormal = register(normalMapFromHeight(bHeight, bSize, 2.5), false);

  // 4. Corrugated Industrial Metal / Shutter Door (256x256)
  const mSize = 256;
  const [mCanvas, mCtx] = makeCanvas(mSize, mSize);
  const mHeight = new Float32Array(mSize * mSize);
  for (let y = 0; y < mSize; y++) {
    const wave = Math.sin((y / mSize) * Math.PI * 2 * 18) * 0.5 + 0.5;
    const shade = Math.round(88 + wave * 36);
    mCtx.fillStyle = `rgb(${shade},${shade + 3},${shade + 5})`;
    mCtx.fillRect(0, y, mSize, 1);
    for (let x = 0; x < mSize; x++) {
      mHeight[y * mSize + x] = wave * 0.85 + hash2(x, y, 809) * 0.15;
    }
  }
  const corrugatedMap = register(new THREE.CanvasTexture(mCanvas), true);
  const corrugatedNormal = register(normalMapFromHeight(mHeight, mSize, 3.0), false);

  // 5. Recessed Industrial Window Atlas (512x512 — 4x4 grid of rooms, seeded warm/cool/dark)
  const wSize = 512;
  const [wCanvas, wCtx] = makeCanvas(wSize, wSize);
  const [weCanvas, weCtx] = makeCanvas(wSize, wSize);
  wCtx.fillStyle = '#14191e';
  wCtx.fillRect(0, 0, wSize, wSize);
  weCtx.fillStyle = '#000000';
  weCtx.fillRect(0, 0, wSize, wSize);

  const cell = wSize / 4;
  for (let ry = 0; ry < 4; ry++) {
    for (let rx = 0; rx < 4; rx++) {
      const seed = hash2(rx, ry, 881);
      const x0 = rx * cell;
      const y0 = ry * cell;
      const isLit = seed > 0.34;
      const isWarm = seed > 0.62;
      const pad = 10;

      // Dark outer casing
      wCtx.fillStyle = '#20262b';
      wCtx.fillRect(x0 + 3, y0 + 3, cell - 6, cell - 6);

      if (isLit) {
        const bgGrad = wCtx.createLinearGradient(x0, y0 + pad, x0, y0 + cell - pad);
        if (isWarm) {
          bgGrad.addColorStop(0, '#ffe3b2');
          bgGrad.addColorStop(0.55, '#c98e4c');
          bgGrad.addColorStop(1, '#4b3724');
        } else {
          bgGrad.addColorStop(0, '#c8dce2');
          bgGrad.addColorStop(0.55, '#728e96');
          bgGrad.addColorStop(1, '#263339');
        }
        wCtx.fillStyle = bgGrad;
        wCtx.fillRect(x0 + pad, y0 + pad, cell - pad * 2, cell - pad * 2);

        const eGrad = weCtx.createLinearGradient(x0, y0 + pad, x0, y0 + cell - pad);
        if (isWarm) {
          eGrad.addColorStop(0, '#ffd490');
          eGrad.addColorStop(0.6, '#9c622b');
          eGrad.addColorStop(1, '#211308');
        } else {
          eGrad.addColorStop(0, '#a3c8d2');
          eGrad.addColorStop(0.6, '#435e66');
          eGrad.addColorStop(1, '#0e161a');
        }
        weCtx.fillStyle = eGrad;
        weCtx.fillRect(x0 + pad, y0 + pad, cell - pad * 2, cell - pad * 2);

        // Interior blinds / shelving silhouettes
        const blindDrop = hash2(rx, ry, 887) * (cell * 0.38);
        wCtx.fillStyle = 'rgba(22,26,30,0.45)';
        weCtx.fillStyle = 'rgba(0,0,0,0.55)';
        wCtx.fillRect(x0 + pad, y0 + pad, cell - pad * 2, blindDrop);
        weCtx.fillRect(x0 + pad, y0 + pad, cell - pad * 2, blindDrop);
      } else {
        // Dark reflective glass pane
        const darkGrad = wCtx.createLinearGradient(x0, y0 + pad, x0, y0 + cell - pad);
        darkGrad.addColorStop(0, '#2a3640');
        darkGrad.addColorStop(1, '#12181e');
        wCtx.fillStyle = darkGrad;
        wCtx.fillRect(x0 + pad, y0 + pad, cell - pad * 2, cell - pad * 2);
      }

      // Mullion crossbars
      const drawMullions = (ctx: CanvasRenderingContext2D, col: string) => {
        ctx.fillStyle = col;
        ctx.fillRect(x0 + cell * 0.5 - 3, y0 + pad, 6, cell - pad * 2);
        ctx.fillRect(x0 + pad, y0 + cell * 0.48 - 3, cell - pad * 2, 6);
        // Sill
        ctx.fillRect(x0 + 4, y0 + cell - 9, cell - 8, 7);
      };
      drawMullions(wCtx, '#1c2226');
      drawMullions(weCtx, '#000000');
    }
  }
  const windowAtlas = register(new THREE.CanvasTexture(wCanvas), true);
  const windowEmissive = register(new THREE.CanvasTexture(weCanvas), true);

  // 6. Car Body Raindrop Beading Normal Map (256x256)
  const rSize = 256;
  const rHeight = new Float32Array(rSize * rSize);
  for (let i = 0; i < 240; i++) {
    const cx = hash2(i, 1, 953) * rSize;
    const cy = hash2(i, 2, 967) * rSize;
    const rad = 2.0 + hash2(i, 3, 977) * 4.5;
    const rInt = Math.ceil(rad);
    for (let dy = -rInt; dy <= rInt; dy++) {
      for (let dx = -rInt; dx <= rInt; dx++) {
        const d = Math.hypot(dx, dy);
        if (d < rad) {
          const px = (Math.floor(cx) + dx + rSize) % rSize;
          const py = (Math.floor(cy) + dy + rSize) % rSize;
          const dome = Math.sqrt(Math.max(0, 1 - (d / rad) * (d / rad)));
          rHeight[py * rSize + px] = Math.max(rHeight[py * rSize + px], dome);
        }
      }
    }
  }
  const rainBeadNormal = register(normalMapFromHeight(rHeight, rSize, 1.4), false, 3, 3);

  // 7. Tire Tread Normal Map (256x256)
  const tSize = 256;
  const tHeight = new Float32Array(tSize * tSize);
  for (let y = 0; y < tSize; y++) {
    for (let x = 0; x < tSize; x++) {
      const u = x / tSize;
      const v = y / tSize;
      const groove =
        Math.abs(u - 0.28) < 0.035 || Math.abs(u - 0.5) < 0.03 || Math.abs(u - 0.72) < 0.035 ? 0.15 : 1.0;
      const sipe = Math.sin((v * 28 + Math.abs(u - 0.5) * 4) * Math.PI * 2) > 0.65 ? 0.45 : 1.0;
      tHeight[y * tSize + x] = groove * sipe;
    }
  }
  const tireNormal = register(normalMapFromHeight(tHeight, tSize, 2.2), false, 1, 3);

  // 8. Dashboard Stitched Leather Normal Map (256x256)
  const lSize = 256;
  const lHeight = new Float32Array(lSize * lSize);
  for (let y = 0; y < lSize; y++) {
    for (let x = 0; x < lSize; x++) {
      lHeight[y * lSize + x] = tileableFbm(x / lSize, y / lSize, 24, 3, 1103);
    }
  }
  const leatherNormal = register(normalMapFromHeight(lHeight, lSize, 1.6), false, 4, 4);

  // 9. Control Room Industrial Floor Deck & Grating (256x256)
  const gSize = 256;
  const [gCanvas, gCtx] = makeCanvas(gSize, gSize);
  gCtx.fillStyle = '#3c4043';
  gCtx.fillRect(0, 0, gSize, gSize);
  gCtx.fillStyle = '#25292d';
  for (let i = 0; i < gSize; i += 32) {
    gCtx.fillRect(i, 0, 2, gSize);
    gCtx.fillRect(0, i, gSize, 2);
  }
  for (let i = 0; i < 400; i++) {
    const x = hash2(i, 1, 1201) * gSize;
    const y = hash2(i, 2, 1207) * gSize;
    gCtx.fillStyle = `rgba(255,255,255,${0.02 + hash2(i, 3, 1213) * 0.04})`;
    gCtx.fillRect(x, y, 8, 2);
  }
  const gratingMap = register(new THREE.CanvasTexture(gCanvas), true, 4, 4);

  // License plate factory
  const makeLicensePlate = (plate: string): THREE.CanvasTexture => {
    const [pCanvas, pCtx] = makeCanvas(256, 96);
    pCtx.fillStyle = '#d3d5d1';
    pCtx.fillRect(0, 0, 256, 96);
    pCtx.strokeStyle = '#3c4347';
    pCtx.lineWidth = 6;
    pCtx.strokeRect(5, 5, 246, 86);
    pCtx.fillStyle = '#47545a';
    pCtx.font = '600 14px "JetBrains Mono", monospace';
    pCtx.textAlign = 'center';
    pCtx.fillText('TIDEWORKS PORT AUTH', 128, 26);
    pCtx.fillStyle = '#181d20';
    pCtx.font = '700 42px "JetBrains Mono", monospace';
    pCtx.fillText(plate, 128, 72);
    // Corner bolts
    pCtx.fillStyle = '#5a6063';
    for (const [bx, by] of [
      [20, 20],
      [236, 20],
      [20, 76],
      [236, 76],
    ]) {
      pCtx.beginPath();
      pCtx.arc(bx, by, 4, 0, Math.PI * 2);
      pCtx.fill();
    }
    const tex = register(new THREE.CanvasTexture(pCanvas), true);
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  };

  return {
    asphaltMap,
    asphaltRoughness,
    asphaltNormal,
    concreteMap,
    concreteRoughness,
    concreteNormal,
    brickMap,
    brickNormal,
    corrugatedMap,
    corrugatedNormal,
    windowAtlas,
    windowEmissive,
    rainBeadNormal,
    tireNormal,
    leatherNormal,
    gratingMap,
    makeLicensePlate,
    dispose: () => {
      allTextures.forEach((t) => t.dispose());
    },
  };
}
