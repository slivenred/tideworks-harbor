# TIDEWORKS — Cyberpunk Harbor Driving (Three.js + WebGL)

An open-source, browser-playable 3D cyberpunk harbor driving experience inspired by [MengTo/Skills](https://github.com/MengTo/Skills) and built end-to-end through a multi-model AI + local Apple Silicon 3D asset workflow by [Sliven Chu｜褚門](https://slivenchu.com/).

- **Live Playable Demo (Browser WebGL2)**: [https://tideworks.slivenchu.com/](https://tideworks.slivenchu.com/)
- **Full Engineering Devlog (繁體中文深度拆解)**: [https://slivenchu.com/articles/tideworks-3d-harbor-mlx-devlog/](https://slivenchu.com/articles/tideworks-3d-harbor-mlx-devlog/)
- **Author & Channels**: [Website](https://slivenchu.com/) · [YouTube @slivenchu](https://www.youtube.com/@slivenchu) · [Threads @slivenchu](https://www.threads.com/@slivenchu) · [X @slivenchuman](https://x.com/slivenchuman)
- **Stack**: TypeScript · Vite · Three.js (r174) · Custom GLSL Wet Planar Reflections & Rain-Wiper Cockpit · Local Apple Silicon MLX `Hunyuan3D-2.1` · Blender 5.3.0

---

## Highlights / 專案亮點

- **5 True 360° 65K-Triangle PBR Crew Characters** (`Vela`, `Reed`, `Mara`, `Serein`, `Iven`)
  - Benchmarked 3 pipelines (2.5D extrusion vs. procedural Blender sculpting vs. local Apple Silicon MLX `Hunyuan3D-2.1`).
  - Fixed two upstream MLX bugs (Stage 1 flow-matching terminal `sigma=1.0`, Stage 2 SD VAE `Downsample2D` asymmetric padding `(0, 1, 0, 1)` eliminating `+7px` background bleed and boosting 6-view silhouette alignment IoU from `0.76` → `0.98`).
  - Finalized in Blender 5.3.0 (`scripts/blender_finalize_character.py`) with physically calibrated metallic/roughness atlases and 2K front photo projection.
- **4 Procedural Fleet Vehicles with Real-Time Offscreen 3D Thumbnails**
  - `Kite 04` (Sounding courier), `Latch 12` (Reef patrol), `Mica 02` (Harbor commuter), `Parcel 09` (Tool van), each with multiple clearcoat outfits and grounded multi-layer underbody contact AO.
- **Interactive First-Person Cockpit with Live Rain-Wiper Shader**
  - Stitched espresso-charcoal leather dash, live amber LCD cluster, real-time rearview + side wing mirrors, per-crew articulated gloves/sleeves (including Reed's titanium-chrome bionic hands), and a custom GLSL windshield raindrop shader physically cleared by sweeping wipers.
- **Real-Time Planar Wet Asphalt Reflections & 4 Coastal Weather Moods**
  - `Quayside` (silver overcast), `Harbor Dusk` (golden storm), `Night Watch` (steel-indigo sodium twilight), and `North Squall` (heavy gale), with world-space micro-grain asphalt breakup and volumetric sodium streetlamp halos.

---

## Controls / 操作方式

| Key | Action |
| :--- | :--- |
| `W A S D` / Arrow Keys | Drive & Steer |
| `Space` | Handbrake Drift |
| `Shift` | Nitro Boost |
| `C` | Cycle Camera (`Chase` / `Cockpit` / `Hood` / `Orbit`) |
| `T` | Cycle Weather (`Quayside` / `Dusk` / `Night` / `Squall`) |
| `N` | Switch PORT FM Radio Station |
| `L` / `R` | Toggle Headlights / Windshield Wipers |
| `M` / `H` / `Backspace` | Toggle Dispatch / Harbor Horn / Reset to Road |
| `Esc` | Shift Menu (Switch Vehicle, Crew, or Drop Custom `.GLB`) |

---

## Quick Start / 本機啟動

```bash
npm install
npm run dev
# Opens on http://127.0.0.1:5178/
```

### Build Static Playable Bundle (Universal Relative Paths)

```bash
npm run build
```

Because `vite.config.ts` uses `base: './'` and all assets load via `import.meta.env.BASE_URL`, the compiled `dist/` folder deploys cleanly without modification to **Cloudflare Pages**, **Vercel**, **Netlify**, **GitHub Pages (subpath)**, or **itch.io HTML5 ZIP** (`index.html` at root).

---

## Reproducible 3D Asset & QA Scripts (`scripts/`)

| Script | Purpose |
| :--- | :--- |
| `scripts/run_mlx_hy3d_cast.py` | Local Apple Silicon MLX `Hunyuan3D-2.1` Stage 1 + Stage 2 PBR baker with VAE shift guard & 6-view foreground anti-bleed (`HY3D_WORK_DIR`, `HY3D_CONCEPT_DIR`, `HY3D_MLX_REPO`). |
| `scripts/blender_finalize_character.py` | Blender 5.3.0 batch normalizer (exact real-world height, Y-up grounding, clean PBR glTF 2.0 export). |
| `scripts/blender_build_harbor_props.py` | Procedural Blender 5.3.0 harbor props (`harbor_props.glb`: lock lanterns, cable drums, bollards, fractured coastal basalt). |
| `scripts/blender_astra_vela.py` | Benchmark script from our procedural Blender sculpting comparison (72,999 tris). |
| `scripts/qa_crew_360.sh` | Automated 4-angle (`Front / 3/4 / Side / Back`) turnaround capture inside live Three.js Control Room. |

---

## License & Attribution

- Project source code: **MIT License** (see [LICENSE](./LICENSE)).
- Procedural vehicle/water modules in `src/third_party/`: adapted from **MengTo/Skills** under the MIT License (see [LICENSE-THIRD-PARTY.md](./LICENSE-THIRD-PARTY.md)).
- Character `.glb` meshes (`public/assets/models/*_hero.glb`): generated locally via Tencent `Hunyuan3D-2.1` weights and Blender 5.3.0; subject to the Tencent Hunyuan 3D 2.1 Community License.
