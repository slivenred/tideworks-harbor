#!/usr/bin/env python3
"""
Blender 5.3.0 headless script: builds high-poly photorealistic harbor hero props
and exports them as public/assets/models/harbor_props.glb:
  - LockLantern: heavy green-enamel cylindrical pressure-tank bulkhead lantern (frame_03.jpg!)
  - CableDrum: industrial steel-flange & wound copper-orange cable reel (frame_12 & frame_16!)
  - Bollard: cast-iron double-bitt coastal harbor mooring bollard (frame_02.jpg!)
  - BreakwaterRockA / BreakwaterRockB: fractured multi-scale displaced coastal basalt boulders!
"""
import math
import sys
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector, Matrix, noise


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, base_color, metallic=0.0, roughness=0.5, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_bevel_smooth(obj, width=0.015, segments=2):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(32)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.shade_smooth()


def build_lock_lantern(parent_col):
    """Iconic green-enamel industrial lock tank + glowing bulkhead lantern (frame_03 right!)."""
    root = bpy.data.objects.new("LockLantern", None)
    parent_col.objects.link(root)

    enamel = make_mat("LockEnamel", (0.16, 0.24, 0.14), metallic=0.35, roughness=0.32)
    steel = make_mat("LockSteel", (0.22, 0.24, 0.26), metallic=0.82, roughness=0.38)
    brass = make_mat("LockBrass", (0.58, 0.48, 0.30), metallic=0.85, roughness=0.28)
    lamp = make_mat("LockLampGlow", (1.0, 0.92, 0.72), roughness=0.1, emission=(1.0, 0.86, 0.56), emission_strength=6.5)

    # Main domed pressure tank cylinder
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.46, depth=1.18, location=(0, 0.74, 0))
    tank = bpy.context.active_object
    tank.name = "LockLantern_Tank"
    tank.data.materials.append(enamel)
    add_bevel_smooth(tank, 0.04, 3)
    tank.parent = root

    # Domed cap
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=0.455, location=(0, 1.32, 0))
    dome = bpy.context.active_object
    dome.scale = (1.0, 0.36, 1.0)
    dome.data.materials.append(enamel)
    bpy.ops.object.shade_smooth()
    dome.parent = root

    # Steel clamp bands & brass valve top
    for y in (0.34, 1.12):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.47, minor_radius=0.025, major_segments=32, minor_segments=12, location=(0, y, 0))
        band = bpy.context.active_object
        band.rotation_euler = (math.pi / 2, 0, 0)
        band.data.materials.append(steel)
        bpy.ops.object.shade_smooth()
        band.parent = root

    bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.10, depth=0.14, location=(0, 1.52, 0))
    cap = bpy.context.active_object
    cap.data.materials.append(brass)
    add_bevel_smooth(cap, 0.015, 2)
    cap.parent = root

    # Pedestal base plinth
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0.09, 0))
    base = bpy.context.active_object
    base.scale = (1.12, 0.18, 1.12)
    base.data.materials.append(steel)
    add_bevel_smooth(base, 0.02, 2)
    base.parent = root

    # Glowing horizontal marine bulkhead glass box mounted on front
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0.56, 0.51))
    hood = bpy.context.active_object
    hood.scale = (0.58, 0.24, 0.14)
    hood.data.materials.append(steel)
    add_bevel_smooth(hood, 0.015, 2)
    hood.parent = root

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0, 0.56, 0.56))
    glow = bpy.context.active_object
    glow.scale = (0.50, 0.16, 0.06)
    glow.data.materials.append(lamp)
    glow.parent = root


def build_cable_drum(parent_col):
    """High-detail steel-flange cable-winding reel for Berth 06 / Cable Winding garage bays."""
    root = bpy.data.objects.new("CableDrum", None)
    parent_col.objects.link(root)

    flange_mat = make_mat("DrumSteel", (0.16, 0.18, 0.20), metallic=0.76, roughness=0.42)
    cable_mat = make_mat("DrumCable", (0.48, 0.20, 0.11), metallic=0.22, roughness=0.52)
    cradle_mat = make_mat("DrumCradle", (0.24, 0.26, 0.28), metallic=0.68, roughness=0.46)

    # Wound multi-ring copper-orange cable core
    for i in range(11):
        x = -0.65 + i * 0.13
        bpy.ops.mesh.primitive_torus_add(major_radius=0.64, minor_radius=0.068, major_segments=32, minor_segments=12, location=(x, 1.05, 0))
        coil = bpy.context.active_object
        coil.rotation_euler = (0, math.pi / 2, 0)
        coil.data.materials.append(cable_mat)
        bpy.ops.object.shade_smooth()
        coil.parent = root

    # Heavy circular ribbed steel side flanges
    for sx in (-0.82, 0.82):
        bpy.ops.mesh.primitive_cylinder_add(vertices=36, radius=1.02, depth=0.11, location=(sx, 1.05, 0))
        fl = bpy.context.active_object
        fl.rotation_euler = (0, 0, math.pi / 2)
        fl.data.materials.append(flange_mat)
        add_bevel_smooth(fl, 0.018, 2)
        fl.parent = root

        # Stiffener ribs
        for k in range(6):
            ang = k * math.pi / 3
            bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx + math.copysign(0.065, sx), 1.05 + math.sin(ang) * 0.52, math.cos(ang) * 0.52))
            rib = bpy.context.active_object
            rib.scale = (0.04, 0.07, 0.82)
            rib.rotation_euler = (-ang, 0, 0)
            rib.data.materials.append(cradle_mat)
            rib.parent = root

    # Central axle shaft & A-frame steel stand
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.14, depth=2.15, location=(0, 1.05, 0))
    axle = bpy.context.active_object
    axle.rotation_euler = (0, 0, math.pi / 2)
    axle.data.materials.append(cradle_mat)
    axle.parent = root

    for sx in (-0.98, 0.98):
        for sz in (-0.52, 0.52):
            bpy.ops.mesh.primitive_cube_add(size=1.0, location=(sx, 0.52, sz * 0.5))
            leg = bpy.context.active_object
            leg.scale = (0.10, 1.12, 0.10)
            leg.rotation_euler = (math.copysign(0.32, sz), 0, 0)
            leg.data.materials.append(cradle_mat)
            leg.parent = root


def build_bollard(parent_col):
    """Weathered cast-iron maritime mooring bollard."""
    root = bpy.data.objects.new("Bollard", None)
    parent_col.objects.link(root)
    iron = make_mat("CastIron", (0.19, 0.18, 0.17), metallic=0.62, roughness=0.48)

    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.34, depth=0.12, location=(0, 0.06, 0))
    plate = bpy.context.active_object
    plate.data.materials.append(iron)
    add_bevel_smooth(plate, 0.02, 2)
    plate.parent = root

    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.19, depth=0.58, location=(0, 0.36, 0))
    post = bpy.context.active_object
    post.data.materials.append(iron)
    add_bevel_smooth(post, 0.02, 2)
    post.parent = root

    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.28, depth=0.13, location=(0, 0.66, 0))
    cap = bpy.context.active_object
    cap.data.materials.append(iron)
    add_bevel_smooth(cap, 0.03, 3)
    cap.parent = root


def build_breakwater_rock(parent_col, name: str, seed: int):
    """High-detail eroded wet coastal basalt boulder with procedural rock strata & photographic stone texture!"""
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    parent_col.objects.link(obj)

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0)
    uv_layer = bm.loops.layers.uv.new("UVMap")
    seed_vec = Vector((seed * 3.17, seed * 1.91, seed * 2.53))
    for v in bm.verts:
        p = v.co
        sp = p * 1.15 + seed_vec
        # Broad natural boulder lobes + horizontal wave-eroded ledges + fine surface pitting
        n_broad = noise.noise(sp * 0.85) * 0.24
        n_strata = noise.turbulence(Vector((sp.x * 1.35, sp.y * 2.8, sp.z * 1.35)), 3, False) * 0.14
        n_fine = noise.noise(sp * 3.8) * 0.035
        scale = 0.86 + n_broad + n_strata - n_fine
        p.x *= scale * 1.54
        p.y *= scale * 0.44
        p.z *= scale * 1.18
        # Flat coastal seabed footing
        if p.y < -0.28:
            p.y = -0.28 + (p.y + 0.28) * 0.22

    # Clean box/spherical UV unwrap so photographic weathered concrete/stone texture wraps with zero seams!
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if ay >= ax and ay >= az:
                loop[uv_layer].uv = (co.x * 0.45 + 0.5, co.z * 0.45 + 0.5)
            elif ax >= az:
                loop[uv_layer].uv = (co.z * 0.45 + 0.5, co.y * 0.55 + 0.5)
            else:
                loop[uv_layer].uv = (co.x * 0.45 + 0.5, co.y * 0.55 + 0.5)

    bm.to_mesh(mesh)
    bm.free()

    # Bind weathered coastal stone texture from public/assets/textures/concrete_{albedo,normal}.jpg
    mat = bpy.data.materials.new(name=name + "_Mat")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex_dir = Path("/Users/sliven/Documents/test/tideworks-harbor/public/assets/textures")
    alb_p = tex_dir / "rock_albedo.jpg"
    nrm_p = tex_dir / "concrete_normal.jpg"
    if alb_p.exists():
        t_alb = nt.nodes.new("ShaderNodeTexImage")
        t_alb.image = bpy.data.images.load(str(alb_p))
        t_alb.image.colorspace_settings.name = "sRGB"
        nt.links.new(t_alb.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        bsdf.inputs["Base Color"].default_value = (0.09, 0.11, 0.12, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.02
    bsdf.inputs["Roughness"].default_value = 0.56
    if nrm_p.exists():
        t_nrm = nt.nodes.new("ShaderNodeTexImage")
        t_nrm.image = bpy.data.images.load(str(nrm_p))
        t_nrm.image.colorspace_settings.name = "Non-Color"
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = 0.85
        nt.links.new(t_nrm.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    mesh.materials.append(mat)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    sm = obj.modifiers.new("Smooth", "SMOOTH")
    sm.factor = 0.38
    sm.iterations = 2
    bpy.ops.object.shade_smooth()


def main():
    out_path = Path(sys.argv[sys.argv.index("--") + 1]) if "--" in sys.argv else Path("public/assets/models/harbor_props.glb")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    clear_scene()
    col = bpy.context.scene.collection

    build_lock_lantern(col)
    build_cable_drum(col)
    build_bollard(col)
    build_breakwater_rock(col, "BreakwaterRockA", 11)
    build_breakwater_rock(col, "BreakwaterRockB", 37)

    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_materials="EXPORT",
    )
    print(f"Exported {out_path} ({out_path.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
