#!/usr/bin/env python3
"""
Builds a photorealistic volumetric 3D GLB character (`public/assets/models/vela_hero.glb`)
from aligned Front + Back studio A-pose character sheets using:
  1. Clean background matting & exact head-to-sole alignment between Front and Back views
  2. Smooth 2D Euclidean Distance Transform + anatomical depth sculpting (head, hood, jacket
     torso, arms, legs, forward-projecting boots) to form a watertight high-res 3D mesh
  3. Blender 5.3.0 Laplacian smooth + edge-bleed 2048x1536 front/back PBR atlas
     (albedo + micro-wrinkle normal map + physically calibrated metallic-roughness map:
      metallic silver rain shell, supple matte black leather trousers, skin, glossy red shades!)
"""
import math
import sys
from pathlib import Path
import numpy as np


def segment_foreground(rgb: np.ndarray) -> np.ndarray:
    from PIL import Image, ImageFilter
    """Segment character cleanly from flat mid-grey studio backdrop (including subtle soft floor shadow & inner leg gap)."""
    h, w, _ = rgb.shape
    f = rgb.astype(np.float32)
    border = np.concatenate([
        f[:24, :24].reshape(-1, 3),
        f[:24, -24:].reshape(-1, 3),
        f[-24:, :24].reshape(-1, 3),
        f[-24:, -24:].reshape(-1, 3),
    ], axis=0)
    bg = np.median(border, axis=0)
    dist = np.linalg.norm(f - bg[None, None, :], axis=2)
    sat = np.max(f, axis=2) - np.min(f, axis=2)
    lum = (0.299 * f[:, :, 0] + 0.587 * f[:, :, 1] + 0.114 * f[:, :, 2])
    bg_lum = float(0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2])

    # Local gradient magnitude: studio background is ultra-flat while silver jacket has sharp folds/texture!
    gx = np.abs(np.roll(lum, -1, axis=1) - np.roll(lum, 1, axis=1))
    gy = np.abs(np.roll(lum, -1, axis=0) - np.roll(lum, 1, axis=0))
    grad = np.hypot(gx, gy)
    grad_smooth = np.asarray(
        Image.fromarray(np.clip(grad * 4.0, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2.0)),
        dtype=np.float32,
    ) / 4.0

    # Background candidate: flat studio backdrop near corner median color (handles cool-blue #c6cbd0 & warm greys!)
    y_grid = np.arange(h)[:, None]
    bg_sat = float(np.max(bg) - np.min(bg))
    sat_tol = max(16.0, bg_sat + 8.0)
    is_bg_cand = (sat < sat_tol) & (dist < 38.0) & (grad_smooth < 5.0)
    # Also allow slightly closer color match right at smooth silhouette edges
    is_bg_cand |= (dist < 19.0) & (sat < sat_tol)
    # Strip soft neutral-grey studio floor shadows right next to boot soles in bottom 16% of frame
    is_bg_cand |= (y_grid > int(h * 0.84)) & (sat < sat_tol + 4.0) & (lum > bg_lum - 74.0) & (lum < bg_lum + 32.0) & (grad_smooth < 6.8)

    visited = np.zeros((h, w), dtype=bool)
    stack = []
    # Seed perimeter AND bottom-center between boots
    for x in range(w):
        for y in (0, h - 1):
            if is_bg_cand[y, x] and not visited[y, x]:
                visited[y, x] = True
                stack.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if is_bg_cand[y, x] and not visited[y, x]:
                visited[y, x] = True
                stack.append((y, x))

    while stack:
        cy, cx = stack.pop()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and is_bg_cand[ny, nx]:
                visited[ny, nx] = True
                stack.append((ny, nx))

    fg = ~visited
    # Keep ONLY the largest connected component with gentle cleanup (preserving solid ankles, wrists & boots!)
    fg_im = Image.fromarray((fg * 255).astype(np.uint8), mode="L")
    fg_im = fg_im.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))
    arr_fg = np.asarray(fg_im) > 128
    # Simple BFS largest component
    seen = np.zeros_like(arr_fg, dtype=bool)
    best_comp = []
    for sy in range(0, h, 4):
        for sx in range(0, w, 4):
            if arr_fg[sy, sx] and not seen[sy, sx]:
                comp = [(sy, sx)]
                seen[sy, sx] = True
                idx = 0
                while idx < len(comp):
                    cy, cx = comp[idx]
                    idx += 1
                    for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                        if 0 <= ny < h and 0 <= nx < w and arr_fg[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = True
                            comp.append((ny, nx))
                if len(comp) > len(best_comp):
                    best_comp = comp
    clean = np.zeros_like(arr_fg, dtype=bool)
    if best_comp:
        ys_c, xs_c = zip(*best_comp)
        clean[np.array(ys_c), np.array(xs_c)] = True
    return clean


def crop_and_align(img_path: Path, out_w: int = 1024, out_h: int = 1536):
    from PIL import Image
    """Crop foreground tightly to uniform height & horizontal center with clean margin."""
    im = Image.open(img_path).convert("RGB")
    rgb = np.asarray(im)
    mask = segment_foreground(rgb)
    ys, xs = np.where(mask)
    y0, y1 = int(ys.min()), int(ys.max())
    x0, x1 = int(xs.min()), int(xs.max())
    fg_h = y1 - y0 + 1
    fg_w = x1 - x0 + 1

    # Target character occupies 94% of canvas height, horizontally centered on its center of mass
    target_h = int(out_h * 0.94)
    scale = target_h / fg_h
    new_w = max(1, int(round(fg_w * scale)))
    new_h = target_h

    crop_rgb = Image.fromarray(rgb[y0:y1 + 1, x0:x1 + 1]).resize((new_w, new_h), Image.Resampling.LANCZOS)
    crop_mask = Image.fromarray((mask[y0:y1 + 1, x0:x1 + 1] * 255).astype(np.uint8)).resize((new_w, new_h), Image.Resampling.BILINEAR)

    canvas_rgb = Image.new("RGB", (out_w, out_h), (42, 46, 50))
    canvas_mask = Image.new("L", (out_w, out_h), 0)

    # Align boot soles flush at y_bottom = out_h - int(out_h * 0.03)
    paste_x = (out_w - new_w) // 2
    paste_y = out_h - int(out_h * 0.03) - new_h
    canvas_rgb.paste(crop_rgb, (paste_x, paste_y))
    canvas_mask.paste(crop_mask, (paste_x, paste_y))

    arr_rgb = np.asarray(canvas_rgb, dtype=np.uint8)
    arr_mask = np.asarray(canvas_mask) > 128

    # Edge color bleed (dilate valid pixels outward 10px so UV borders NEVER bleed studio grey!)
    bled = arr_rgb.copy()
    valid = arr_mask.copy()
    for _ in range(12):
        # 4-neighbor expansion
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            sv = np.roll(valid, shift=(dy, dx), axis=(0, 1))
            sc = np.roll(bled, shift=(dy, dx), axis=(0, 1))
            fill = (~valid) & sv
            bled[fill] = sc[fill]
            valid |= fill

    return bled, arr_mask, (paste_y, paste_y + new_h)


def compute_edt_2d(mask: np.ndarray) -> np.ndarray:
    """Fast 2-pass Chamfer/Euclidean distance transform inside boolean foreground mask."""
    h, w = mask.shape
    inf = 1e6
    d = np.where(mask, inf, 0.0).astype(np.float32)
    # Forward pass
    for y in range(1, h - 1):
        row = d[y]
        prev = d[y - 1]
        for x in range(1, w - 1):
            if row[x] > 0:
                m = min(prev[x] + 1.0, row[x - 1] + 1.0, prev[x - 1] + 1.414, prev[x + 1] + 1.414)
                if m < row[x]:
                    row[x] = m
    # Backward pass
    for y in range(h - 2, 0, -1):
        row = d[y]
        nxt = d[y + 1]
        for x in range(w - 2, 0, -1):
            if row[x] > 0:
                m = min(nxt[x] + 1.0, row[x + 1] + 1.0, nxt[x - 1] + 1.414, nxt[x + 1] + 1.414)
                if m < row[x]:
                    row[x] = m
    return d


def bake_character_pbr_maps(front_rgb: np.ndarray, back_rgb: np.ndarray, mask_f: np.ndarray, out_dir: Path):
    from PIL import Image, ImageFilter
    """Build combined 2048x1536 atlas: left=front, right=back + normal + glTF metallicRoughness (G=rough, B=metal)."""
    # Flip back horizontally so orthographic back projection aligns directly with front X coordinates!
    back_aligned = back_rgb[:, ::-1, :].copy()
    atlas_rgb = np.concatenate([front_rgb, back_aligned], axis=1)
    albedo_path = out_dir / "vela_atlas_albedo.jpg"
    Image.fromarray(atlas_rgb).save(albedo_path, quality=93)

    # Tangent-space micro-detail normal map (cloth folds, stitching, leather grain)
    lum = (0.299 * atlas_rgb[:, :, 0] + 0.587 * atlas_rgb[:, :, 1] + 0.114 * atlas_rgb[:, :, 2]).astype(np.float32) / 255.0
    lum_blur = np.asarray(Image.fromarray((lum * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5)), dtype=np.float32) / 255.0
    hfield = lum * 0.55 + lum_blur * 0.45
    dx = (np.roll(hfield, -1, axis=1) - np.roll(hfield, 1, axis=1)) * 2.2
    dy = (np.roll(hfield, -1, axis=0) - np.roll(hfield, 1, axis=0)) * 2.2
    nx, ny, nz = -dx, -dy, np.ones_like(hfield)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    norm_rgb = np.stack([
        np.clip((nx * inv * 0.5 + 0.5) * 255, 0, 255),
        np.clip((ny * inv * 0.5 + 0.5) * 255, 0, 255),
        np.clip((nz * inv * 0.5 + 0.5) * 255, 0, 255),
    ], axis=2).astype(np.uint8)
    normal_path = out_dir / "vela_atlas_normal.jpg"
    Image.fromarray(norm_rgb).save(normal_path, quality=90)

    # Physically calibrated Metallic-Roughness map (R=AO, G=Roughness, B=Metalness)
    h, w, _ = atlas_rgb.shape
    r = atlas_rgb[:, :, 0].astype(np.float32) / 255.0
    g = atlas_rgb[:, :, 1].astype(np.float32) / 255.0
    b = atlas_rgb[:, :, 2].astype(np.float32) / 255.0
    sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
    val = np.maximum(np.maximum(r, g), b)
    y_norm = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]

    # Metallic silver/titanium hardware & rain shell (bright neutral-grey panels)
    is_silver_metal = (y_norm > 0.04) & (y_norm < 0.56) & (sat < 0.13) & (val > 0.42)
    # Dark leather / dry-suit / waxed foul-weather trousers & boots
    is_leather = (y_norm > 0.36) & (val < 0.30)
    # Glossy eyewear / visor lenses (red shades or cyan radar visor in head band)
    is_visor = (y_norm > 0.07) & (y_norm < 0.17) & (((r - g) > 0.18) | (((b - r) > 0.14) & (val > 0.35)))

    rough = np.full((h, w), 0.54, dtype=np.float32)
    metal = np.full((h, w), 0.05, dtype=np.float32)

    rough = np.where(is_silver_metal, 0.24 + (1.0 - val) * 0.14, rough)
    metal = np.where(is_silver_metal, 0.72, metal)

    rough = np.where(is_leather, 0.36 + (0.26 - np.minimum(val, 0.26)) * 0.45, rough)
    metal = np.where(is_leather, 0.08, metal)

    rough = np.where(is_visor, 0.08, rough)
    metal = np.where(is_visor, 0.26, metal)

    mr = np.zeros((h, w, 3), dtype=np.uint8)
    mr[:, :, 0] = 255
    mr[:, :, 1] = np.clip(rough * 255, 16, 245).astype(np.uint8)
    mr[:, :, 2] = np.clip(metal * 255, 0, 235).astype(np.uint8)
    mr_path = out_dir / "vela_atlas_mr.png"
    Image.fromarray(mr).save(mr_path)

    return albedo_path, normal_path, mr_path


def prepare_data(front_path: Path, back_path: Path, tmp_dir: Path, portrait_out: Path | None = None):
    from PIL import Image, ImageFilter, ImageEnhance
    tmp_dir.mkdir(parents=True, exist_ok=True)
    front_rgb, mask_f, y_bounds = crop_and_align(front_path)
    back_rgb, _, _ = crop_and_align(back_path)
    bake_character_pbr_maps(front_rgb, back_rgb, mask_f, tmp_dir)

    if portrait_out is not None:
        # Tight studio head-and-shoulders headshot over dark coastal slate vignette (for Shift Register + Radio UI!)
        h_f, w_f, _ = front_rgb.shape
        y0_b, y1_b = y_bounds
        char_h = y1_b - y0_b
        # Head + collar window: top = y0_b - 2%..y0_b + 25% of character height, centered on head X
        py0 = max(0, int(y0_b - char_h * 0.025))
        py1 = min(h_f, int(y0_b + char_h * 0.245))
        box_h = py1 - py0
        # Find head horizontal center from upper foreground mask
        head_ys, head_xs = np.where(mask_f[py0:py1, :])
        cx = int(np.median(head_xs)) if len(head_xs) else w_f // 2
        px0 = max(0, cx - box_h // 2)
        px1 = min(w_f, px0 + box_h)
        px0 = max(0, px1 - box_h)
        # Composite foreground over moody dark harbor studio backdrop (#2b333c -> #1c2229)
        sub_rgb = front_rgb[py0:py1, px0:px1].astype(np.float32)
        sub_m = mask_f[py0:py1, px0:px1].astype(np.float32)
        sub_m = np.asarray(
            Image.fromarray((sub_m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)),
            dtype=np.float32,
        ) / 255.0
        gh_p, gw_p = sub_m.shape
        gy_p = np.linspace(0.0, 1.0, gh_p, dtype=np.float32)[:, None]
        gx_p = (np.linspace(-1.0, 1.0, gw_p, dtype=np.float32)[None, :]) ** 2
        bg_r = 58.0 - gy_p * 24.0 - gx_p * 12.0
        bg_g = 67.0 - gy_p * 26.0 - gx_p * 14.0
        bg_b = 76.0 - gy_p * 27.0 - gx_p * 14.0
        bg_p = np.stack([bg_r, bg_g, bg_b], axis=2)
        comp = np.clip(sub_rgb * sub_m[:, :, None] + bg_p * (1.0 - sub_m[:, :, None]), 0, 255).astype(np.uint8)
        im_p = Image.fromarray(comp).resize((192, 192), Image.Resampling.LANCZOS)
        im_p = ImageEnhance.Contrast(im_p).enhance(1.08)
        portrait_out.parent.mkdir(parents=True, exist_ok=True)
        im_p.save(portrait_out, quality=92)
        print(f"Saved studio portrait {portrait_out}")

    gw, gh = 128, 192
    mask_small = np.asarray(
        Image.fromarray((mask_f * 255).astype(np.uint8)).resize((gw, gh), Image.Resampling.BILINEAR)
    ) > 110
    edt = compute_edt_2d(mask_small)
    edt_img = Image.fromarray(np.clip(edt * 6.0, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.4))
    edt_smooth = (np.asarray(edt_img, dtype=np.float32) / 6.0) * mask_small.astype(np.float32)

    lum_small = np.asarray(
        Image.fromarray(front_rgb).convert("L").resize((gw, gh), Image.Resampling.LANCZOS),
        dtype=np.float32,
    ) / 255.0
    lum_lp = np.asarray(
        Image.fromarray((lum_small * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3.0)),
        dtype=np.float32,
    ) / 255.0
    cloth_relief = (lum_small - lum_lp) * 0.018

    np.savez(
        tmp_dir / "mesh_data.npz",
        mask_small=mask_small,
        edt_smooth=edt_smooth,
        cloth_relief=cloth_relief,
        y_bounds=np.array(y_bounds, dtype=np.int32),
        orig_shape=np.array(mask_f.shape, dtype=np.int32),
    )
    Image.fromarray((mask_f * 255).astype(np.uint8), mode="L").save(tmp_dir / "vela_mask.png")
    print(f"Prepared character volumetric data & 2K PBR atlas in {tmp_dir}")


def build_volumetric_mesh_in_blender(tmp_dir: Path, out_glb: Path, target_height: float = 1.72):
    import bpy
    import bmesh
    """Construct a smooth watertight high-poly volumetric 3D mesh from the silhouette EDT + anatomical thickness."""
    bpy.ops.wm.read_factory_settings(use_empty=True)

    data = np.load(tmp_dir / "mesh_data.npz")
    mask_small = data["mask_small"]
    edt_smooth = data["edt_smooth"]
    cloth_relief = data["cloth_relief"]
    y0_px, y1_px = int(data["y_bounds"][0]), int(data["y_bounds"][1])
    orig_h, orig_w = int(data["orig_shape"][0]), int(data["orig_shape"][1])
    gh, gw = mask_small.shape

    albedo_path = tmp_dir / "vela_atlas_albedo.jpg"
    normal_path = tmp_dir / "vela_atlas_normal.jpg"
    mr_path = tmp_dir / "vela_atlas_mr.png"

    # World dimensions: total character height = target_height, sole strictly at y = 0!
    char_h_frac = (y1_px - y0_px) / orig_h
    total_h = target_height / char_h_frac
    total_w = total_h * (orig_w / orig_h)
    sole_v = y1_px / orig_h

    # Anatomical Z-thickness profile by normalized height (0=top of head, 1=sole)
    def depth_at(gx: int, gy: int) -> tuple[float, float]:
        d = float(edt_smooth[gy, gx])
        if d <= 0.0:
            return 0.0, 0.0
        v = gy / (gh - 1)
        h_body = float(np.clip((v - y0_px / orig_h) / max(0.01, char_h_frac), 0.0, 1.0))

        # Base cylindrical half-thickness from sqrt(EDT) -> smooth elliptical cross-sections!
        # Clamp max half-thickness so torso doesn't puff like a balloon
        half_z = min(0.115, 0.022 * math.sqrt(d) + 0.0022 * d)

        # Anatomical modulation:
        # Head (0..0.18): round cranium
        # Chest/Jacket (0.20..0.44): realistic draped jacket volume
        # Legs/Pants (0.45..0.88): natural leg thickness
        # Boots (0.88..1.0): boots project forward (+Z) with flat heel!
        front_bias = 0.0
        if h_body < 0.18:
            half_z *= 1.08
            front_bias = 0.008
        elif h_body < 0.44:
            half_z *= 1.12
            front_bias = 0.014
        elif h_body > 0.88:
            t_boot = (h_body - 0.88) / 0.12
            half_z *= (0.95 + 0.25 * t_boot)
            front_bias = 0.055 * (t_boot ** 1.2)

        relief = cloth_relief[gy, gx] if d > 2.0 else 0.0
        zf = half_z + front_bias + relief
        zb = -(half_z - front_bias * 0.35) + relief * 0.4
        return zf, zb

    mesh = bpy.data.meshes.new("VelaHeroMesh")
    obj = bpy.data.objects.new("VelaHero", mesh)
    bpy.context.scene.collection.objects.link(obj)

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # Create front and back vertex grids for active foreground cells
    v_front = [[None] * gw for _ in range(gh)]
    v_back = [[None] * gw for _ in range(gh)]

    for gy in range(gh):
        v_img = gy / (gh - 1)
        wy = (sole_v - v_img) * total_h
        for gx in range(gw):
            if not mask_small[gy, gx]:
                continue
            u_img = gx / (gw - 1)
            wx = (u_img - 0.5) * total_w
            zf, zb = depth_at(gx, gy)
            # Check if boundary pixel -> pinch front & back smoothly to meet at Z seam!
            is_edge = (
                gx == 0 or gx == gw - 1 or gy == 0 or gy == gh - 1
                or not (mask_small[gy - 1, gx] and mask_small[gy + 1, gx] and mask_small[gy, gx - 1] and mask_small[gy, gx + 1])
            )
            if is_edge:
                zm = 0.5 * (zf + zb)
                vf = bm.verts.new((wx, -zm, wy))  # Blender Z-up -> glTF Y-up (-Y in Blender = +Z in glTF!)
                v_front[gy][gx] = vf
                v_back[gy][gx] = vf
            else:
                v_front[gy][gx] = bm.verts.new((wx, -zf, wy))
                v_back[gy][gx] = bm.verts.new((wx, -zb, wy))

    bm.verts.ensure_lookup_table()

    # Build front faces (UV in left half [0..0.5]) and back faces (UV in right half [0.5..1.0])
    def add_quad_uv(verts, uvs):
        try:
            f = bm.faces.new(verts)
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv
        except ValueError:
            pass

    for gy in range(gh - 1):
        v0 = 1.0 - gy / (gh - 1)
        v1 = 1.0 - (gy + 1) / (gh - 1)
        for gx in range(gw - 1):
            u0 = gx / (gw - 1)
            u1 = (gx + 1) / (gw - 1)

            a, b, c, d = v_front[gy][gx], v_front[gy][gx + 1], v_front[gy + 1][gx + 1], v_front[gy + 1][gx]
            if a and b and c and d:
                # Front face (+Z in glTF, -Y in Blender)
                add_quad_uv(
                    (a, d, c, b),
                    ((u0 * 0.5, v0), (u0 * 0.5, v1), (u1 * 0.5, v1), (u1 * 0.5, v0)),
                )

            ba, bb, bc, bd = v_back[gy][gx], v_back[gy][gx + 1], v_back[gy + 1][gx + 1], v_back[gy + 1][gx]
            if ba and bb and bc and bd:
                # Back face (-Z in glTF, +Y in Blender) -> reversed winding, right half UV [0.5..1.0]
                add_quad_uv(
                    (ba, bb, bc, bd),
                    ((0.5 + u0 * 0.5, v0), (0.5 + u1 * 0.5, v0), (0.5 + u1 * 0.5, v1), (0.5 + u0 * 0.5, v1)),
                )

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    # Smooth organic curvature gently (2 passes) so slender ankles, boots, and hands stay solid & full!
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    sm = obj.modifiers.new("Smooth", "SMOOTH")
    sm.factor = 0.36
    sm.iterations = 2
    bpy.ops.object.shade_smooth()

    # Assign Principled BSDF PBR material with Albedo + Normal + MetallicRoughness!
    mat = bpy.data.materials.new("VelaPhotorealMat")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")

    tex_alb = nt.nodes.new("ShaderNodeTexImage")
    tex_alb.image = bpy.data.images.load(str(albedo_path))
    tex_alb.image.colorspace_settings.name = "sRGB"
    nt.links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])

    tex_mr = nt.nodes.new("ShaderNodeTexImage")
    tex_mr.image = bpy.data.images.load(str(mr_path))
    tex_mr.image.colorspace_settings.name = "Non-Color"
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(tex_mr.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    tex_nrm = nt.nodes.new("ShaderNodeTexImage")
    tex_nrm.image = bpy.data.images.load(str(normal_path))
    tex_nrm.image.colorspace_settings.name = "Non-Color"
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = 0.65
    nt.links.new(tex_nrm.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    mesh.materials.append(mat)

    out_glb.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_glb),
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_jpeg_quality=92,
    )
    print(f"Exported photoreal volumetric {out_glb} ({out_glb.stat().st_size} bytes)")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    mode = argv[0]
    if mode == "prep":
        portrait_out = Path(argv[4]) if len(argv) > 4 else None
        prepare_data(Path(argv[1]), Path(argv[2]), Path(argv[3]), portrait_out)
    elif mode == "mesh":
        target_h = float(argv[3]) if len(argv) > 3 else 1.72
        build_volumetric_mesh_in_blender(Path(argv[1]), Path(argv[2]), target_h)
    else:
        raise SystemExit(f"Unknown mode: {mode}")


if __name__ == "__main__":
    main()
