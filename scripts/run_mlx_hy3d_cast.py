#!/usr/bin/env python3
"""
Native Apple Silicon (M4 Max MLX) Tencent Hunyuan3D-2.1 Full-PBR Hero Character Pipeline (v2):
  - Stage 1: Hunyuan3D-2.1 DiT Shape (129k+ face true 360-degree watertight 3D mesh!)
  - Stage 2: 65k-face clean remesh + 30-step 6-view MLX Multiview PBR Diffusion + RealESRGAN x4
             + Sub-pixel aligned 2K Front Concept Photo Injection (View 0) for razor-sharp faces/clothes
             + Physically calibrated Metallic-Roughness (matte skin/cloth/hood, metallic silver/chrome, glossy visors)
Usage:
  .../hy3d_mlx_venv/bin/python scripts/run_mlx_hy3d_cast.py vela [reed mara serein iven] [--force-paint]
"""
import gc
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("HF_XET_HIGH_PERFORMANCE", "1")

REPO_ROOT = Path(__file__).resolve().parent.parent
WORK_ROOT = Path(os.environ.get("HY3D_WORK_DIR", str(REPO_ROOT / ".hy3d_work")))
CONCEPT_DIR = Path(os.environ.get("HY3D_CONCEPT_DIR", str(WORK_ROOT / "concepts")))
MLX_REPO = Path(os.environ.get("HY3D_MLX_REPO", str(WORK_ROOT / "Hunyuan3D-2.1-mlx")))
OUT_ROOT = Path(os.environ.get("HY3D_OUT_DIR", str(WORK_ROOT / "out")))

sys.path.insert(0, str(MLX_REPO / "hy3dshape"))
sys.path.insert(0, str(MLX_REPO / "hy3dpaint"))

CONCEPT_MAP = {
    "vela": CONCEPT_DIR / "vela_front.jpg",
    "reed": CONCEPT_DIR / "reed_front.jpg",
    "mara": CONCEPT_DIR / "mara_front.jpg",
    "serein": CONCEPT_DIR / "serein_front.jpg",
    "iven": CONCEPT_DIR / "iven_front.jpg",
}


def matte_white_bg_rgba(src_path: Path):
    """Return tightly cropped (rgb_crop, alpha_crop) from a pure-white studio concept sheet."""
    import numpy as np
    from PIL import Image, ImageFilter

    im = Image.open(src_path).convert("RGB")
    arr = np.asarray(im, dtype=np.uint8)
    h, w, _ = arr.shape

    sat = arr.max(axis=2) - arr.min(axis=2)
    is_white = (arr[:, :, 0] > 212) & (arr[:, :, 1] > 212) & (arr[:, :, 2] > 212) & (sat < 12)
    visited = np.zeros((h, w), dtype=bool)
    stack = []
    for x in range(w):
        for y in (0, h - 1):
            if is_white[y, x] and not visited[y, x]:
                visited[y, x] = True
                stack.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if is_white[y, x] and not visited[y, x]:
                visited[y, x] = True
                stack.append((y, x))
    while stack:
        cy, cx = stack.pop()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and is_white[ny, nx]:
                visited[ny, nx] = True
                stack.append((ny, nx))

    fg = ~visited
    alpha_im = (
        Image.fromarray((fg.astype(np.uint8) * 255), mode="L")
        .filter(ImageFilter.MinFilter(3))
        .filter(ImageFilter.GaussianBlur(0.5))
    )
    alpha = np.asarray(alpha_im, dtype=np.uint8)
    ys, xs = np.where(alpha > 32)
    y0, y1 = int(ys.min()), int(ys.max())
    x0, x1 = int(xs.min()), int(xs.max())
    return arr[y0 : y1 + 1, x0 : x1 + 1], alpha[y0 : y1 + 1, x0 : x1 + 1]


def make_clean_rgba(src_path: Path, dst_path: Path) -> Path:
    import numpy as np
    from PIL import Image

    crop_rgb, crop_a = matte_white_bg_rgba(src_path)
    canvas_sz = 1024
    target_h = int(canvas_sz * 0.88)
    scale = target_h / crop_rgb.shape[0]
    nw = max(1, int(round(crop_rgb.shape[1] * scale)))
    nh = target_h
    rgba = np.dstack([crop_rgb, crop_a])
    pil_fg = Image.fromarray(rgba, mode="RGBA").resize((nw, nh), Image.Resampling.LANCZOS)

    out_im = Image.new("RGBA", (canvas_sz, canvas_sz), (255, 255, 255, 0))
    out_im.paste(pil_fg, ((canvas_sz - nw) // 2, (canvas_sz - nh) // 2), pil_fg)
    dst_path.parent.mkdir(parents=True, exist_ok=True)
    out_im.save(dst_path)
    print(f"[Prep] {dst_path.name}: {nw}x{nh} inside 1024x1024", flush=True)
    return dst_path


def align_2k_front_to_render(src_concept: Path, normal_front_img, diff_front_2k, render_size: int = 2048):
    """
    Sub-pixel align the original crisp 2K studio concept photo to the exact azim=0 rendered mesh silhouette,
    dilate foreground colors outward 20px so ZERO white halos bleed onto grazing side polygons, and composite
    over the diffusion view so any slight limb difference seamlessly blends without hard edges!
    """
    import cv2
    import numpy as np
    from PIL import Image

    crop_rgb, crop_a = matte_white_bg_rgba(src_concept)
    n_im = normal_front_img.resize((render_size, render_size), Image.Resampling.BILINEAR)
    n_arr = np.asarray(n_im)
    m_rend = n_arr.min(axis=2) < 245
    ry, rx = np.where(m_rend)
    rx0, ry0, rx1, ry1 = int(rx.min()), int(ry.min()), int(rx.max()), int(ry.max())
    rw = rx1 - rx0 + 1
    rh = ry1 - ry0 + 1

    # Resize original concept to exact rendered mesh bbox
    rgba_crop = np.dstack([crop_rgb, crop_a])
    fit_rgba = np.asarray(Image.fromarray(rgba_crop, mode="RGBA").resize((rw, rh), Image.Resampling.LANCZOS))

    # Fine (dx, dy) search on downscaled 256px mask for maximum silhouette IoU!
    s = 256.0 / render_size
    m_r_s = cv2.resize(m_rend.astype(np.uint8), (256, 256), interpolation=cv2.INTER_NEAREST) > 0
    base_m = np.zeros((render_size, render_size), dtype=np.uint8)
    base_m[ry0 : ry1 + 1, rx0 : rx1 + 1] = (fit_rgba[:, :, 3] > 32).astype(np.uint8)
    m_o_s = cv2.resize(base_m, (256, 256), interpolation=cv2.INTER_NEAREST) > 0

    best_iou, best_dx, best_dy = -1.0, 0, 0
    for dy_s in range(-5, 6):
        for dx_s in range(-5, 6):
            shifted = np.roll(np.roll(m_o_s, dy_s, axis=0), dx_s, axis=1)
            inter = (m_r_s & shifted).sum()
            union = (m_r_s | shifted).sum()
            iou = inter / max(1, union)
            if iou > best_iou:
                best_iou, best_dx, best_dy = iou, int(round(dx_s / s)), int(round(dy_s / s))
    print(f"  [2K Front Align] best shift=({best_dx},{best_dy})px, silhouette IoU={best_iou:.4f}", flush=True)

    # Paste aligned 2K concept onto canvas
    full_rgb = np.zeros((render_size, render_size, 3), dtype=np.uint8)
    full_a = np.zeros((render_size, render_size), dtype=np.uint8)
    x0 = max(0, rx0 + best_dx)
    y0 = max(0, ry0 + best_dy)
    x1 = min(render_size, rx0 + best_dx + rw)
    y1 = min(render_size, ry0 + best_dy + rh)
    sx0 = x0 - (rx0 + best_dx)
    sy0 = y0 - (ry0 + best_dy)
    full_rgb[y0:y1, x0:x1] = fit_rgba[sy0 : sy0 + (y1 - y0), sx0 : sx0 + (x1 - x0), :3]
    full_a[y0:y1, x0:x1] = fit_rgba[sy0 : sy0 + (y1 - y0), sx0 : sx0 + (x1 - x0), 3]

    # Dilate valid foreground RGB outward 8px tightly (prevents cuff bleed onto side seams while killing white fringe!)
    valid = full_a > 96
    bled = full_rgb.copy()
    v_cur = valid.copy()
    for _ in range(8):
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            sv = np.roll(v_cur, shift=(dy, dx), axis=(0, 1))
            sc = np.roll(bled, shift=(dy, dx), axis=(0, 1))
            fill = (~v_cur) & sv
            bled[fill] = sc[fill]
            v_cur |= fill

    # Soft blend strictly inside the aligned foreground silhouette; fall back seamlessly to multiview diffusion outside!
    diff_arr = np.asarray(diff_front_2k.resize((render_size, render_size), Image.Resampling.LANCZOS).convert("RGB"), dtype=np.float32)
    mask_f = cv2.GaussianBlur(valid.astype(np.float32), (9, 9), 2.2)
    mask_f = np.clip(mask_f * 1.25, 0.0, 1.0)[:, :, None]
    blended = np.clip(bled.astype(np.float32) * mask_f + diff_arr * (1.0 - mask_f), 0, 255).astype(np.uint8)
    return Image.fromarray(blended, mode="RGB")


def bleed_multiview_bg(albedo_im, mr_im, normal_im, view_idx: int, render_size: int = 2048):
    """
    Eliminate ANY neutral-grey (~132,132,132) multiview diffusion background bleed near silhouette edges:
      1. Measure exact silhouette IoU against the rendered normal map (mechanical guard against VAE/camera shift!).
      2. Detect interior foreground pixels strictly away from the solid corner background color (eroded 4px at 2K
         to strip any anti-aliased grey halo) and dilate valid foreground colors outward 20px into the background
         for BOTH albedo and MR maps, so back_project() can NEVER sample a grey background pixel!
    """
    import cv2
    import numpy as np
    from PIL import Image
    from scipy.ndimage import distance_transform_edt

    alb = np.asarray(albedo_im.convert("RGB"), dtype=np.uint8)
    mr = np.asarray(mr_im.convert("RGB"), dtype=np.uint8)
    h, w, _ = alb.shape
    nm = np.asarray(normal_im.resize((w, h), Image.Resampling.NEAREST))
    m_mesh = nm.min(axis=2) < 245

    # Estimate background RGB from corners (diffusion emits flat grey ~132,132,132)
    corners = np.vstack([
        alb[:16, :16].reshape(-1, 3),
        alb[:16, -16:].reshape(-1, 3),
        alb[-16:, :16].reshape(-1, 3),
        alb[-16:, -16:].reshape(-1, 3),
    ])
    bg_rgb = np.median(corners, axis=0).astype(np.int32)
    diff_bg = np.abs(alb.astype(np.int32) - bg_rgb[None, None, :]).max(axis=2)
    is_bg_seed = diff_bg <= 14

    # Flood-fill exterior background from border so interior grey clothing (e.g., silver jacket/grey pants) is NEVER touched!
    bg_u8 = is_bg_seed.astype(np.uint8)
    num_labels, labels = cv2.connectedComponents(bg_u8, connectivity=4)
    border_labels = set(np.unique(labels[0, :])) | set(np.unique(labels[-1, :])) | set(np.unique(labels[:, 0])) | set(np.unique(labels[:, -1]))
    border_labels.discard(0)
    ext_bg = np.isin(labels, list(border_labels))
    m_view = ~ext_bg

    # Measure silhouette alignment IoU (mechanical guard)
    inter = (m_mesh & m_view).sum()
    union = (m_mesh | m_view).sum()
    iou = inter / max(1, union)
    leak = (m_mesh & ext_bg).sum() / max(1, m_mesh.sum())
    print(f"  [View {view_idx} Align Guard] bg={bg_rgb.tolist()}, IoU={iou:.4f}, raw_bg_leak={leak:.4f}", flush=True)

    # Erode foreground 4px (at 2048px -> 1px at 512px) to remove anti-aliased grey halo at silhouette border
    k = max(3, int(round(w / 512)) * 2 + 1)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    clean_fg = cv2.erode(m_view.astype(np.uint8), kernel, iterations=1) > 0

    # Nearest-neighbor EDT bleed of clean foreground RGB & MR outward into background (within 24px of mesh silhouette!)
    if clean_fg.any() and (~clean_fg).any():
        dist, idx = distance_transform_edt(~clean_fg, return_distances=True, return_indices=True)
        bleed_zone = (~clean_fg) & (dist <= max(24, int(round(w * 0.016))))
        alb_out = alb.copy()
        mr_out = mr.copy()
        alb_out[bleed_zone] = alb[idx[0][bleed_zone], idx[1][bleed_zone]]
        mr_out[bleed_zone] = mr[idx[0][bleed_zone], idx[1][bleed_zone]]
        return Image.fromarray(alb_out, mode="RGB"), Image.fromarray(mr_out, mode="RGB")

    return albedo_im, mr_im


def calibrate_pbr_mr(albedo_f: "np.ndarray", mr_f: "np.ndarray", crew_id: str) -> "np.ndarray":
    """
    Physically calibrate baked Metallic (ch0) & Roughness (ch1) atlas so:
      - Skin is soft matte (roughness ~0.60, metallic 0.0)
      - Dark matte cloth/hood/cargo pants/cloak stay matte tactile fabric (roughness 0.56..0.82, metallic <=0.06)
      - Bright neutral metal/silver shell/titanium helmet/chrome arms stay crisp metallic (metallic 0.50..0.82, rough 0.24..0.38)
      - Translucent red/cyan eyewear/visors stay glossy glass (roughness 0.14..0.22)
      - ZERO wet-latex dark patches!
    """
    import numpy as np

    alb = np.clip(albedo_f, 0.0, 1.0).astype(np.float32)
    r, g, b = alb[:, :, 0], alb[:, :, 1], alb[:, :, 2]
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    sat = mx - mn
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    diff_m = np.clip(mr_f[:, :, 0], 0.0, 1.0).astype(np.float32)
    diff_r = np.clip(mr_f[:, :, 1], 0.0, 1.0).astype(np.float32)

    # Start from conservative matte textile baseline modulated gently by diffusion MR
    rough = np.clip(0.56 + (diff_r - 0.5) * 0.28, 0.44, 0.84)
    metal = np.clip(diff_m * 0.18, 0.0, 0.12)

    # 1. Dark cloth / black cargo trousers / charcoal hood / dark cloak / combat boots -> strictly matte woven fabric/leather
    is_dark = lum < 0.30
    rough = np.where(is_dark, np.clip(0.58 + (0.30 - lum) * 0.72, 0.56, 0.84), rough)
    metal = np.where(is_dark, 0.03, metal)

    # 2. Warm human skin -> natural soft matte skin, zero metalness
    is_skin = (r > g + 0.04) & (g > b + 0.02) & (lum > 0.26) & (lum < 0.82) & (sat < 0.34)
    rough = np.where(is_skin, 0.64, rough)
    metal = np.where(is_skin, 0.0, metal)

    # 3. Bright neutral metallic surfaces (Vela's silver rain shell, Reed's titanium head & chrome arms, Iven's steel collar/gloves!)
    # Require lum > 0.44 so dark-grey boots & charcoal hood NEVER accidentally turn shiny metallic!
    is_metal = (sat < 0.10) & (lum > 0.44) & (lum < 0.88)
    if crew_id in ("vela", "reed", "iven"):
        metal_ramp = np.clip((lum - 0.44) / 0.20, 0.0, 1.0)
        metal_boost = (0.76 if crew_id in ("vela", "reed") else 0.60) * metal_ramp
        rough = np.where(is_metal, np.clip(0.28 + (0.82 - lum) * 0.22, 0.26, 0.42), rough)
        metal = np.where(is_metal, np.clip(metal_boost * 0.80 + diff_m * 0.20, 0.38, 0.82), metal)

    # 4. Glossy red sunglasses (Vela) or cyan visor (Serein/Mara)
    is_red_lens = (r - g > 0.18) & (r > 0.32) & (g < 0.26)
    is_cyan_visor = (b - r > 0.14) & (g - r > 0.08) & (lum > 0.32)
    is_lens = is_red_lens | is_cyan_visor
    rough = np.where(is_lens, 0.14, rough)
    metal = np.where(is_lens, 0.22, metal)

    out = np.zeros_like(mr_f, dtype=np.float32)
    out[:, :, 0] = metal
    out[:, :, 1] = rough
    if out.shape[2] >= 3:
        out[:, :, 2] = 0.0
    return out


def main():
    import mlx.core as mx
    import numpy as np
    import trimesh
    from PIL import Image

    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    force_paint = "--force-paint" in sys.argv[1:]
    targets = args if args else ["vela"]
    for cid in targets:
        assert cid in CONCEPT_MAP, f"Unknown crew id: {cid}"
        assert CONCEPT_MAP[cid].exists(), f"Missing concept image: {CONCEPT_MAP[cid]}"

    print(f"MLX Device: {mx.default_device()} | Targets: {targets} | force_paint={force_paint}", flush=True)
    rgba_map = {}
    shape_map = {}
    for cid in targets:
        cdir = OUT_ROOT / cid
        cdir.mkdir(parents=True, exist_ok=True)
        rgba_map[cid] = make_clean_rgba(CONCEPT_MAP[cid], cdir / f"{cid}_rgba.png")
        shape_map[cid] = cdir / "shape.glb"

    # --- STAGE 1: Shape Generation (cached per character!) ---
    need_shape = [cid for cid in targets if not shape_map[cid].exists()]
    if need_shape:
        print(f"\n=== [Stage 1 MLX] Running ShapePipeline for {need_shape} ===", flush=True)
        from hy3dshape.pipeline_mlx import ShapePipeline

        for cid in need_shape:
            t0 = time.time()
            shape_pipe = ShapePipeline.from_pretrained("dgrauet/hunyuan3d-2.1-mlx")
            print(f"[{cid}] ShapePipeline ready in {time.time() - t0:.1f}s", flush=True)
            tc = time.time()
            mesh = shape_pipe(
                str(rgba_map[cid]),
                num_inference_steps=50,
                guidance_scale=7.5,
                octree_resolution=256,
                seed=42,
            )
            mesh.export(str(shape_map[cid]))
            print(
                f"[Stage 1 Done] {cid}: {len(mesh.vertices)} verts, {len(mesh.faces)} faces "
                f"in {time.time() - tc:.1f}s -> {shape_map[cid].name}",
                flush=True,
            )
            del shape_pipe
            gc.collect()
            mx.clear_cache()

    # --- STAGE 2: High-Res 30-Step Multiview Diffusion + 2K Front Photo Injection + Calibrated PBR! ---
    need_paint = [cid for cid in targets if force_paint or not (OUT_ROOT / cid / "textured_v2.glb").exists()]
    if need_paint:
        print(f"\n=== [Stage 2 MLX v2] Loading Hunyuan3DPaintPipelineMLX (30 steps + 2K front bake) for {need_paint} ===", flush=True)
        from textureGenPipeline_mlx import Hunyuan3DPaintConfigMLX, Hunyuan3DPaintPipelineMLX
        from utils.simplify_mesh_utils import mesh_simplify_trimesh
        from utils.uvwrap_utils import mesh_uv_wrap

        cfg = Hunyuan3DPaintConfigMLX(max_num_view=6, resolution=512)
        cfg.mlx_num_inference_steps = 25
        cfg.mlx_guidance_scale = 3.0
        cfg.bake_exp = 6
        cfg.texture_size = 2048
        cfg.render_size = 2048
        cfg.use_mlx_super_res = True

        t0 = time.time()
        paint_pipe = Hunyuan3DPaintPipelineMLX(cfg)
        print(f"PaintPipeline v2 ready in {time.time() - t0:.1f}s", flush=True)

        # Mechanical guard: ensure SD VAE Downsample2D has ZERO spatial shift (regression guard for +7px bug!)
        _vae = paint_pipe.models["mlx_model"].vae
        _sq = np.zeros((1, 512, 512, 3), dtype=np.float32)
        _sq[:, 128:384, 128:384, :] = 1.0
        _z = _vae.encode(mx.array(_sq * 2.0 - 1.0).astype(mx.float16))
        if isinstance(_z, tuple):
            _z = _z[0]
        _rec = np.array(_vae.decode(_z))[0] * 0.5 + 0.5
        _ys, _xs = np.where(_rec.mean(axis=2) > 0.5)
        _cx, _cy = (_xs.min() + _xs.max()) / 2.0, (_ys.min() + _ys.max()) / 2.0
        assert abs(_cx - 255.5) < 1.0 and abs(_cy - 255.5) < 1.0, (
            f"VAE spatial shift guard FAILED: center=({_cx:.1f},{_cy:.1f}), expected (255.5,255.5)! "
            "Check Downsample2D asymmetric padding (0,1,0,1) in vae_mlx.py."
        )
        print(f"  [VAE Shift Guard PASS] center=({_cx:.1f},{_cy:.1f}) vs expected (255.5,255.5)", flush=True)

        for cid in need_paint:
            tc = time.time()
            cdir = OUT_ROOT / cid
            remesh_p = cdir / "white_mesh_remesh_65k.obj"
            if not remesh_p.exists():
                mesh_simplify_trimesh(str(shape_map[cid]), str(remesh_p), target_count=65000)

            mesh = trimesh.load(str(remesh_p))
            if isinstance(mesh, trimesh.Scene):
                mesh = mesh.dump(concatenate=True)
            mesh = mesh_uv_wrap(mesh)
            paint_pipe.render.load_mesh(mesh=mesh)

            selected_elevs, selected_azims, selected_weights = paint_pipe.view_processor.bake_view_selection(
                cfg.candidate_camera_elevs,
                cfg.candidate_camera_azims,
                cfg.candidate_view_weights,
                cfg.max_selected_view_num,
            )
            normal_maps = paint_pipe.view_processor.render_normal_multiview(
                selected_elevs, selected_azims, use_abs_coor=True
            )
            position_maps = paint_pipe.view_processor.render_position_multiview(
                selected_elevs, selected_azims
            )

            # Reference prompt for multiview diffusion (white bg 512x512)
            ref_rgba = Image.open(rgba_map[cid]).convert("RGBA").resize((512, 512), Image.Resampling.LANCZOS)
            ref_white = Image.new("RGB", (512, 512), (255, 255, 255))
            ref_white.paste(ref_rgba, mask=ref_rgba.getchannel("A"))

            multiviews_pbr = paint_pipe._run_multiview_mlx(
                [ref_white], normal_maps, position_maps, selected_azims
            )
            enhance_albedo = list(multiviews_pbr["albedo"])
            enhance_mr = list(multiviews_pbr["mr"])

            # RealESRGAN x4 upscaling for crisp 2048px side/back/top/bottom views!
            if "mlx_super" in paint_pipe.models:
                sr = paint_pipe.models["mlx_super"]
                for i in range(len(enhance_albedo)):
                    enhance_albedo[i] = sr(enhance_albedo[i]).resize((cfg.render_size, cfg.render_size), Image.Resampling.LANCZOS)
                    enhance_mr[i] = sr(enhance_mr[i]).resize((cfg.render_size, cfg.render_size), Image.Resampling.LANCZOS)

            # Bleed valid foreground RGB & MR outward over neutral grey background on ALL 6 views
            # so zero grey background pixels can ever leak onto UV boundaries!
            for i in range(len(enhance_albedo)):
                enhance_albedo[i], enhance_mr[i] = bleed_multiview_bg(
                    enhance_albedo[i], enhance_mr[i], normal_maps[i], i, cfg.render_size
                )

            # HERO 2K FRONT INJECTION: Replace View 0 (azim=0) with sub-pixel-aligned original 2K studio photo!
            if selected_azims[0] == 0 and selected_elevs[0] == 0:
                enhance_albedo[0] = align_2k_front_to_render(
                    CONCEPT_MAP[cid], normal_maps[0], enhance_albedo[0], cfg.render_size
                )
                # Strongly prioritize the razor-sharp 2K front photo on front-facing polygons (with bake_exp=6 preventing side wrap!)
                selected_weights = list(selected_weights)
                selected_weights[0] = 2.4

            # Save 6-view visual QA strip
            strip = Image.new("RGB", (512 * len(enhance_albedo), 512))
            for i, im_v in enumerate(enhance_albedo):
                strip.paste(im_v.resize((512, 512), Image.Resampling.LANCZOS), (i * 512, 0))
            strip.save(cdir / "views_albedo_v2.jpg", quality=90)

            # Bake multi-view UV atlas via Metal GPU rasterizer
            texture, mask = paint_pipe.view_processor.bake_from_multiview(
                enhance_albedo, selected_elevs, selected_azims, selected_weights
            )
            mask_np = (mask[..., 0] * 255).astype(np.uint8)
            texture_mr, mask_mr = paint_pipe.view_processor.bake_from_multiview(
                enhance_mr, selected_elevs, selected_azims, selected_weights
            )
            mask_mr_np = (mask_mr[..., 0] * 255).astype(np.uint8)

            # Inpaint UV gutter seams
            texture = paint_pipe.view_processor.texture_inpaint(texture, mask_np)
            texture_mr = paint_pipe.view_processor.texture_inpaint(texture_mr, mask_mr_np)

            # Physically calibrate Metallic & Roughness so cloth/skin stay matte & silver/chrome gleams!
            tex_f = np.asarray(texture, dtype=np.float32) / 255.0 if np.asarray(texture).dtype == np.uint8 else np.asarray(texture, dtype=np.float32)
            mr_f = np.asarray(texture_mr, dtype=np.float32) / 255.0 if np.asarray(texture_mr).dtype == np.uint8 else np.asarray(texture_mr, dtype=np.float32)
            mr_cal = calibrate_pbr_mr(tex_f, mr_f, cid)

            paint_pipe.render.set_texture(tex_f)
            paint_pipe.render.set_texture_mr(mr_cal)

            out_obj = cdir / "textured_v2.obj"
            out_glb = cdir / "textured_v2.glb"
            paint_pipe.render.save_mesh(str(out_obj), downsample=False)
            in_mem = getattr(paint_pipe.render, "_last_exported_mesh", None)
            assert in_mem is not None, "Expected in-memory PBR trimesh from save_mesh!"
            in_mem.export(str(out_glb))

            sz = out_glb.stat().st_size / 1024 / 1024
            print(f"[Stage 2 v2 Done] {cid}: {out_glb.name} ({sz:.2f} MB) in {time.time() - tc:.1f}s", flush=True)
            mx.clear_cache()

        del paint_pipe
        gc.collect()
        mx.clear_cache()

    print("\nALL REQUESTED V2 MLX HUNYUAN3D-2.1 PBR CHARACTERS COMPLETE!", flush=True)


if __name__ == "__main__":
    main()
