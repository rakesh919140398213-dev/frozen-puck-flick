import bpy
import bmesh
import math
import os

OUTPUT_DIR = "/workspace/assets/models"
os.makedirs(OUTPUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_smooth_with_bevel(obj):
    for poly in obj.data.polygons:
        poly.use_smooth = True


def make_material(name, base_color, metallic=0.0, roughness=0.4, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission is not None and emission_strength > 0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
        elif "Emission" in bsdf.inputs:
            bsdf.inputs["Emission"].default_value = (*emission, 1.0)
    return mat


def add_uv_projection(obj):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
    bpy.ops.object.mode_set(mode='OBJECT')
    obj.select_set(False)


def ground_objects(objs):
    min_z = float('inf')
    for o in objs:
        bpy.context.view_layer.update()
        for v in o.bound_box:
            wz = (o.matrix_world @ mathutils.Vector(v)).z
            if wz < min_z:
                min_z = wz
    if min_z != float('inf') and abs(min_z) > 1e-6:
        for o in objs:
            if o.parent is None:
                o.location.z -= min_z


def export_glb(filename):
    path = os.path.join(OUTPUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        export_lights=False,
        export_cameras=False,
        export_apply=True,
        export_yup=True,
    )
    print(f"Exported {path}")


import mathutils


# 1. Championship 3D Hockey Puck (radius ~0.40, height ~0.24)
def build_puck():
    clear_scene()
    mat_rubber = make_material("PuckRubber", (0.04, 0.05, 0.07), metallic=0.1, roughness=0.42)
    mat_rim = make_material("PuckRim", (0.35, 0.72, 0.96), metallic=0.65, roughness=0.22,
                            emission=(0.22, 0.74, 0.98), emission_strength=0.6)
    mat_cap = make_material("PuckTopCap", (0.12, 0.16, 0.24), metallic=0.2, roughness=0.28)

    # Main beveled puck body
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.40, depth=0.22, location=(0, 0, 0.11))
    body = bpy.context.active_object
    body.name = "PuckBody"
    bev = body.modifiers.new("Bevel", 'BEVEL')
    bev.width = 0.025
    bev.segments = 3
    bpy.ops.object.modifier_apply(modifier="Bevel")
    body.data.materials.append(mat_rubber)
    set_smooth_with_bevel(body)
    add_uv_projection(body)

    # Subtle glowing rim accent ring around mid-sidewall
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.398, minor_radius=0.014,
        major_segments=48, minor_segments=12,
        location=(0, 0, 0.115)
    )
    ring = bpy.context.active_object
    ring.name = "PuckRimRing"
    ring.data.materials.append(mat_rim)
    set_smooth_with_bevel(ring)
    add_uv_projection(ring)

    # Flat top emblem disc with planar top-down UVs for crisp skin textures
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.365, depth=0.012, location=(0, 0, 0.222))
    cap = bpy.context.active_object
    cap.name = "PuckTopCap"
    cap.data.materials.append(mat_cap)
    # Assign exact planar UVs so 2D canvas puck skin textures map 1:1 to top face
    me = cap.data
    uv_layer = me.uv_layers.new(name="UVMap")
    for poly in me.polygons:
        for loop_idx in poly.loop_indices:
            v = me.vertices[me.loops[loop_idx].vertex_index].co
            u = (v.x / 0.73) + 0.5
            w = (v.y / 0.73) + 0.5
            uv_layer.data[loop_idx].uv = (u, w)

    ground_objects([body, ring, cap])
    export_glb("puck.glb")


# 2. Stadium Bumper Post (radius ~1.0 normalized, scaled per bumper)
def build_bumper():
    clear_scene()
    mat_chrome = make_material("BumperChrome", (0.76, 0.84, 0.92), metallic=0.92, roughness=0.18)
    mat_dark = make_material("BumperBase", (0.06, 0.11, 0.20), metallic=0.55, roughness=0.35)
    mat_glow = make_material("BumperNeon", (0.98, 0.48, 0.12), metallic=0.1, roughness=0.2,
                             emission=(1.0, 0.52, 0.14), emission_strength=1.6)

    # Heavy beveled base plinth
    bpy.ops.mesh.primitive_cylinder_add(vertices=36, radius=1.0, depth=0.38, location=(0, 0, 0.19))
    base = bpy.context.active_object
    base.name = "BumperBase"
    bev = base.modifiers.new("Bevel", 'BEVEL')
    bev.width = 0.06
    bev.segments = 3
    bpy.ops.object.modifier_apply(modifier="Bevel")
    base.data.materials.append(mat_dark)
    set_smooth_with_bevel(base)
    add_uv_projection(base)

    # Illuminated energy bumper ring
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.94, minor_radius=0.12,
        major_segments=36, minor_segments=16,
        location=(0, 0, 0.42)
    )
    neon = bpy.context.active_object
    neon.name = "BumperNeonRing"
    neon.data.materials.append(mat_glow)
    set_smooth_with_bevel(neon)
    add_uv_projection(neon)

    # Brushed chrome cap cylinder + dome
    bpy.ops.mesh.primitive_cylinder_add(vertices=36, radius=0.82, depth=0.32, location=(0, 0, 0.64))
    cap = bpy.context.active_object
    cap.name = "BumperCap"
    bev2 = cap.modifiers.new("Bevel", 'BEVEL')
    bev2.width = 0.08
    bev2.segments = 4
    bpy.ops.object.modifier_apply(modifier="Bevel")
    cap.data.materials.append(mat_chrome)
    set_smooth_with_bevel(cap)
    add_uv_projection(cap)

    # Top glowing core button
    bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=0.38, depth=0.08, location=(0, 0, 0.82))
    core = bpy.context.active_object
    core.name = "BumperCore"
    core.data.materials.append(mat_glow)
    set_smooth_with_bevel(core)
    add_uv_projection(core)

    ground_objects([base, neon, cap, core])
    export_glb("bumper.glb")


# 3. Sculpted 3D Hockey Goalie (normalized to fit height ~1.9, width ~0.85, depth ~1.85)
def build_goalie(is_boss=False):
    clear_scene()
    if is_boss:
        mat_armor = make_material("BossArmor", (0.12, 0.14, 0.22), metallic=0.82, roughness=0.24)
        mat_pad = make_material("BossPads", (0.45, 0.06, 0.12), metallic=0.45, roughness=0.28)
        mat_trim = make_material("BossNeon", (0.98, 0.18, 0.28), metallic=0.2, roughness=0.2,
                                 emission=(1.0, 0.20, 0.30), emission_strength=1.8)
        mat_visor = make_material("BossVisor", (0.98, 0.72, 0.12), metallic=0.4, roughness=0.15,
                                  emission=(1.0, 0.65, 0.10), emission_strength=1.9)
        mat_stick = make_material("BossStick", (0.18, 0.20, 0.28), metallic=0.85, roughness=0.22)
        scale_mul = 1.15
    else:
        mat_armor = make_material("GoalieJersey", (0.08, 0.28, 0.56), metallic=0.25, roughness=0.42)
        mat_pad = make_material("GoaliePads", (0.90, 0.94, 0.98), metallic=0.12, roughness=0.32)
        mat_trim = make_material("GoalieTrim", (0.18, 0.72, 0.98), metallic=0.3, roughness=0.28,
                                 emission=(0.18, 0.72, 0.98), emission_strength=0.6)
        mat_visor = make_material("GoalieMask", (0.85, 0.90, 0.96), metallic=0.65, roughness=0.22)
        mat_stick = make_material("GoalieStick", (0.76, 0.56, 0.32), metallic=0.1, roughness=0.45)
        scale_mul = 1.0

    objs = []

    # Left and Right Heavy Leg Pads (along Y axis in Blender -> Z axis in Three.js, facing -X)
    for side in (-1, 1):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, side * 0.42 * scale_mul, 0.46 * scale_mul))
        pad = bpy.context.active_object
        pad.name = f"LegPad_{'L' if side < 0 else 'R'}"
        pad.scale = (0.48 * scale_mul, 0.36 * scale_mul, 0.90 * scale_mul)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        bev = pad.modifiers.new("Bevel", 'BEVEL')
        bev.width = 0.06
        bev.segments = 3
        bpy.ops.object.modifier_apply(modifier="Bevel")
        pad.data.materials.append(mat_pad)
        set_smooth_with_bevel(pad)
        add_uv_projection(pad)
        objs.append(pad)

    # Torso / Chest Protector
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.02, 0.0, 1.15 * scale_mul))
    torso = bpy.context.active_object
    torso.name = "Torso"
    torso.scale = (0.58 * scale_mul, 1.06 * scale_mul, 0.72 * scale_mul)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bev = torso.modifiers.new("Bevel", 'BEVEL')
    bev.width = 0.09
    bev.segments = 3
    bpy.ops.object.modifier_apply(modifier="Bevel")
    torso.data.materials.append(mat_armor)
    set_smooth_with_bevel(torso)
    add_uv_projection(torso)
    objs.append(torso)

    # Glowing chest/shoulder stripe
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.27 * scale_mul, 0.0, 1.18 * scale_mul))
    stripe = bpy.context.active_object
    stripe.name = "ChestStripe"
    stripe.scale = (0.08 * scale_mul, 0.88 * scale_mul, 0.16 * scale_mul)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    stripe.data.materials.append(mat_trim)
    add_uv_projection(stripe)
    objs.append(stripe)

    # Shoulder pads
    for side in (-1, 1):
        bpy.ops.mesh.primitive_uv_sphere_add(
            segments=18, ring_count=12, radius=0.26 * scale_mul,
            location=(0.0, side * 0.58 * scale_mul, 1.40 * scale_mul)
        )
        sh = bpy.context.active_object
        sh.name = f"Shoulder_{'L' if side < 0 else 'R'}"
        sh.data.materials.append(mat_armor if not is_boss else mat_pad)
        set_smooth_with_bevel(sh)
        add_uv_projection(sh)
        objs.append(sh)

    # Helmet + Mask
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=24, ring_count=16, radius=0.28 * scale_mul,
        location=(0.0, 0.0, 1.72 * scale_mul)
    )
    head = bpy.context.active_object
    head.name = "Helmet"
    head.scale = (1.12, 0.94, 1.05)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    head.data.materials.append(mat_armor)
    set_smooth_with_bevel(head)
    add_uv_projection(head)
    objs.append(head)

    # Visor / Cage facing -X (toward shooter)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.25 * scale_mul, 0.0, 1.72 * scale_mul))
    visor = bpy.context.active_object
    visor.name = "Visor"
    visor.scale = (0.14 * scale_mul, 0.34 * scale_mul, 0.18 * scale_mul)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bev_v = visor.modifiers.new("Bevel", 'BEVEL')
    bev_v.width = 0.03
    bev_v.segments = 2
    bpy.ops.object.modifier_apply(modifier="Bevel")
    visor.data.materials.append(mat_visor)
    set_smooth_with_bevel(visor)
    add_uv_projection(visor)
    objs.append(visor)

    # Blocker glove (right) & Catcher mitt (left)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.28 * scale_mul, -0.66 * scale_mul, 0.95 * scale_mul))
    catcher = bpy.context.active_object
    catcher.name = "CatcherGlove"
    catcher.scale = (0.28 * scale_mul, 0.24 * scale_mul, 0.38 * scale_mul)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    catcher.data.materials.append(mat_pad)
    add_uv_projection(catcher)
    objs.append(catcher)

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.28 * scale_mul, 0.66 * scale_mul, 0.95 * scale_mul))
    blocker = bpy.context.active_object
    blocker.name = "BlockerGlove"
    blocker.scale = (0.30 * scale_mul, 0.24 * scale_mul, 0.34 * scale_mul)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    blocker.data.materials.append(mat_pad)
    add_uv_projection(blocker)
    objs.append(blocker)

    # Hockey Stick (paddle + shaft + blade resting on ice)
    # Pivot empty for boss stick swipe animation
    stick_pivot = bpy.data.objects.new("StickPivot", None)
    bpy.context.collection.objects.link(stick_pivot)
    stick_pivot.location = (-0.28 * scale_mul, 0.66 * scale_mul, 0.92 * scale_mul)

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.18 * scale_mul, 0.0, -0.40 * scale_mul))
    shaft = bpy.context.active_object
    shaft.name = "StickShaft"
    shaft.scale = (0.09 * scale_mul, 0.08 * scale_mul, 1.12 * scale_mul)
    shaft.rotation_euler = (0.0, math.radians(-18), 0.0)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    shaft.data.materials.append(mat_stick)
    add_uv_projection(shaft)
    shaft.parent = stick_pivot

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(-0.44 * scale_mul, -0.34 * scale_mul, -0.82 * scale_mul))
    blade = bpy.context.active_object
    blade.name = "StickBlade"
    blade.scale = (0.12 * scale_mul, 0.86 * scale_mul, 0.16 * scale_mul)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    blade.data.materials.append(mat_trim if is_boss else mat_stick)
    add_uv_projection(blade)
    blade.parent = stick_pivot

    objs.append(stick_pivot)
    ground_objects([o for o in objs if o.type == 'MESH'])
    export_glb("boss_goalie.glb" if is_boss else "goalie.glb")


if __name__ == "__main__":
    build_puck()
    build_bumper()
    build_goalie(is_boss=False)
    build_goalie(is_boss=True)
    print("All 3D models built successfully!")
