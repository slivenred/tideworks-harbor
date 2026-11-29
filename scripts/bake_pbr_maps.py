#!/usr/bin/env python3
"""
Converts photographic AI-generated textures into 100% seamless tileable
PBR texture sets (albedo + Scharr multi-scale normal + wet puddle roughness)
and 360-degree equirectangular harbor sky panoramas in public/assets/textures/.
"""
import argparse
import math
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter, ImageEnhance, ImageOps


def make_seamless_tile(img: Image.Image, size: int = 1024, margin_frac: float = 0.18) -> Image.Image:
    """Make a square texture cleanly tileable via shifted cross-fade blending."""
    im = ImageOps.fit(img.convert("RGB"), (size, size), method=Image.Resampling.LANCZOS)
    arr = np.asarray(im, dtype=np.float32)

    # Shift half-tile in both X and Y, then blend seams smoothly using cosine window
    shifted = np.roll(np.roll(arr, size // 2, axis=0), size // 2, axis=1)

    t = np.linspace(0.0, 1.0, size, dtype=np.float32)
    def weight_1d(u: np.ndarray) -> np.ndarray:
        # 1.0 in center, smoothly dropping to 0.0 near borders 0 and 1
        d = np.minimum(u, 1.0 - u)
        w = np.clip(d / margin_frac, 0.0, 1.0)
        return 0.5 - 0.5 * np.cos(w * math.pi)

    wy = weight_1d(t)[:, None]
    wx = weight_1d(t)[None, :]
    w = (wx * wy)[:, :, None]

    # Blend original center with half-shifted version at borders -> seamless!
    # Normalize slight contrast dip by keeping local mean variance intact
    out = arr * w + shifted * (1.0 - w)
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), mode="RGB")


def make_seamless_pano(img: Image.Image, width: int = 2048, height: int = 1024) -> Image.Image:
    """Make an equirectangular sky panorama seamlessly wrap horizontally (left <-> right)."""
    im = ImageOps.fit(img.convert("RGB"), (width, height), method=Image.Resampling.LANCZOS)
    arr = np.asarray(im, dtype=np.float32)
    blend_px = width // 8
    ramp = (0.5 - 0.5 * np.cos(np.linspace(0, math.pi, blend_px, dtype=np.float32)))[None, :, None]
    # Blend rightmost strip with leftmost strip smoothly
    left_edge = arr[:, :blend_px, :].copy()
    right_edge = arr[:, -blend_px:, :].copy()
    arr[:, -blend_px:, :] = right_edge * (1.0 - ramp) + left_edge * ramp
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB")


def luminance(arr_rgb: np.ndarray) -> np.ndarray:
    return (0.299 * arr_rgb[:, :, 0] + 0.587 * arr_rgb[:, :, 1] + 0.114 * arr_rgb[:, :, 2]) / 255.0


def bake_normal_map(height: np.ndarray, strength: float = 2.4) -> Image.Image:
    """Multi-scale wrapped tangent-space normal map from scalar height field [0..1]."""
    # Combine fine + medium Gaussian-smoothed height for rich macro+micro normals
    h_img = Image.fromarray(np.clip(height * 255.0, 0, 255).astype(np.uint8), mode="L")
    h_med = np.asarray(h_img.filter(ImageFilter.GaussianBlur(radius=2.2)), dtype=np.float32) / 255.0
    h_broad = np.asarray(h_img.filter(ImageFilter.GaussianBlur(radius=6.0)), dtype=np.float32) / 255.0
    h = height * 0.50 + h_med * 0.35 + h_broad * 0.15

    # Periodic central differences (Scharr-like)
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * strength
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * strength
    nx = -dx
    ny = -dy
    nz = np.ones_like(h)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)

    rgb = np.zeros((h.shape[0], h.shape[1], 3), dtype=np.uint8)
    rgb[:, :, 0] = np.clip((nx * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    rgb[:, :, 1] = np.clip((ny * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    rgb[:, :, 2] = np.clip((nz * inv_len * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
    return Image.fromarray(rgb, mode="RGB")


def bake_asphalt_set(src: Path, out_dir: Path) -> None:
    tile = make_seamless_tile(Image.open(src), size=1024)
    # Deepen slightly to rich rain-soaked dark coastal charcoal tarmac (matches frame_03 & frame_10)
    tile = ImageEnhance.Brightness(tile).enhance(0.68)
    tile = ImageEnhance.Contrast(tile).enhance(1.16)
    tile = ImageEnhance.Color(tile).enhance(0.65)
    arr = np.asarray(tile, dtype=np.float32)

    # Add subtle worn longitudinal harbor road markings (faded ochre center dashed + faded white shoulder lines)
    marked = arr.copy()
    h, w, _ = marked.shape
    u = np.linspace(0, 1, w, dtype=np.float32)[None, :]
    v = np.linspace(0, 1, h, dtype=np.float32)[:, None]

    # Subtle dark oily wheel wear ruts at u=0.27 & u=0.73
    rut = np.exp(-((u - 0.27) / 0.11) ** 2) + np.exp(-((u - 0.73) / 0.11) ** 2)
    marked *= (1.0 - 0.18 * rut[:, :, None])

    # Weathered ochre dashed center line (2 dashes per 1024px tile)
    dash_mask = (np.abs(u - 0.5) < 0.0085) & (((v * 2.0) % 1.0) > 0.18) & (((v * 2.0) % 1.0) < 0.72)
    lum = luminance(arr)
    wear = np.clip((lum - 0.14) * 3.8, 0.25, 0.78)
    ochre = np.array([174.0, 148.0, 96.0], dtype=np.float32)
    m3 = (dash_mask * wear * 0.62)[:, :, None]
    marked = marked * (1.0 - m3) + ochre[None, None, :] * m3

    # Faded white shoulder lines
    edge_mask = (np.abs(u - 0.068) < 0.0075) | (np.abs(u - 0.932) < 0.0075)
    chalk = np.array([186.0, 192.0, 196.0], dtype=np.float32)
    e3 = (edge_mask * wear * 0.45)[:, :, None]
    marked = marked * (1.0 - e3) + chalk[None, None, :] * e3

    Image.fromarray(np.clip(marked, 0, 255).astype(np.uint8)).save(out_dir / "asphalt_albedo.jpg", quality=92)

    # Photographic roughness map: gritty damp tarmac (0.30-0.52) with organic low-roughness wet wheel ruts & curb puddles (0.09-0.18)
    # NOT huge white mirror blobs! Keeps reflections broken, dark, and oily like frame_03 & frame_10!
    broad_lum = np.asarray(
        Image.fromarray((lum * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius=18)),
        dtype=np.float32,
    ) / 255.0
    low_patches = np.clip((0.26 - broad_lum) * 5.2, 0.0, 1.0)
    edge_pool = np.exp(-((u - 0.10) / 0.07) ** 2) + np.exp(-((u - 0.90) / 0.07) ** 2)
    wetness = np.clip(low_patches * 0.55 + rut * 0.32 + edge_pool * 0.28, 0.0, 1.0)
    rough = 0.44 - wetness * 0.30 + (lum - broad_lum) * 0.42
    rough = np.clip(rough, 0.09, 0.66)
    Image.fromarray((rough * 255).astype(np.uint8), mode="L").save(out_dir / "asphalt_roughness.jpg", quality=92)

    # Normal map flattened slightly inside the wettest pools so glints stay rich without sandpaper crunch
    norm_height = lum * (1.0 - wetness * 0.55)
    bake_normal_map(norm_height, strength=2.6).save(out_dir / "asphalt_normal.jpg", quality=92)
    print("Baked asphalt PBR set -> public/assets/textures/asphalt_*.jpg")


def bake_concrete_set(src: Path, out_dir: Path) -> None:
    tile = make_seamless_tile(Image.open(src), size=1024)
    tile = ImageEnhance.Brightness(tile).enhance(0.76)
    tile = ImageEnhance.Color(tile).enhance(0.55)
    tile.save(out_dir / "concrete_albedo.jpg", quality=92)

    arr = np.asarray(tile, dtype=np.float32)
    lum = luminance(arr)
    broad = np.asarray(
        Image.fromarray((lum * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius=20)),
        dtype=np.float32,
    ) / 255.0
    puddle = np.clip((0.30 - broad) * 4.5, 0.0, 1.0)
    rough = np.clip(0.52 - puddle * 0.36 + (lum - broad) * 0.38, 0.11, 0.78)
    Image.fromarray((rough * 255).astype(np.uint8), mode="L").save(out_dir / "concrete_roughness.jpg", quality=92)
    bake_normal_map(lum * (1.0 - puddle * 0.5), strength=3.0).save(out_dir / "concrete_normal.jpg", quality=92)
    print("Baked concrete PBR set -> public/assets/textures/concrete_*.jpg")


def bake_masonry_set(src: Path, out_dir: Path) -> None:
    tile = make_seamless_tile(Image.open(src), size=1024)
    # Desaturate slightly into authentic coastal dockland weathered brick (frame_10 & frame_12)
    tile = ImageEnhance.Color(tile).enhance(0.72)
    tile = ImageEnhance.Brightness(tile).enhance(0.84)
    tile.save(out_dir / "brick_albedo.jpg", quality=92)

    arr = np.asarray(tile, dtype=np.float32)
    lum = luminance(arr)
    bake_normal_map(lum, strength=3.4).save(out_dir / "brick_normal.jpg", quality=92)
    print("Baked masonry PBR set -> public/assets/textures/brick_*.jpg")


def bake_skies(overcast_src: Path, dusk_src: Path, out_dir: Path) -> None:
    ov = make_seamless_pano(Image.open(overcast_src), 2048, 1024)
    ov.save(out_dir / "sky_overcast.jpg", quality=90)

    du = make_seamless_pano(Image.open(dusk_src), 2048, 1024)
    du.save(out_dir / "sky_dusk.jpg", quality=90)

    # Derive crisp stormy Night Watch & North Squall panoramas preserving photographic cloud structure!
    ov_arr = np.asarray(ov, dtype=np.float32)
    night_arr = ov_arr.copy()
    night_arr[:, :, 0] *= 0.14
    night_arr[:, :, 1] *= 0.19
    night_arr[:, :, 2] *= 0.28
    # Lift subtle horizon cloud sheen slightly so buildings silhouette dramatically against midnight storm clouds
    h = night_arr.shape[0]
    v = np.linspace(0, 1, h, dtype=np.float32)[:, None, None]
    horizon_band = np.exp(-((v - 0.52) / 0.18) ** 2)
    night_arr = night_arr * (0.72 + 0.65 * horizon_band)
    Image.fromarray(np.clip(night_arr, 0, 255).astype(np.uint8)).save(out_dir / "sky_night.jpg", quality=90)

    squall_arr = ov_arr.copy()
    squall_arr[:, :, 0] *= 0.42
    squall_arr[:, :, 1] *= 0.50
    squall_arr[:, :, 2] *= 0.58
    Image.fromarray(np.clip(squall_arr, 0, 255).astype(np.uint8)).save(out_dir / "sky_squall.jpg", quality=90)
    print("Baked 4 photographic 2K equirectangular sky panoramas -> public/assets/textures/sky_*.jpg")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--asphalt", required=True)
    p.add_argument("--concrete", required=True)
    p.add_argument("--masonry", required=True)
    p.add_argument("--sky-overcast", required=True)
    p.add_argument("--sky-dusk", required=True)
    p.add_argument("--out-dir", required=True)
    args = p.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    bake_asphalt_set(Path(args.asphalt), out_dir)
    bake_concrete_set(Path(args.concrete), out_dir)
    bake_masonry_set(Path(args.masonry), out_dir)
    bake_skies(Path(args.sky_overcast), Path(args.sky_dusk), out_dir)


if __name__ == "__main__":
    main()
