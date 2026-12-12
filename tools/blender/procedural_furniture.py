"""Builds the furniture pieces Poly Haven does not have, as clean metric GLBs.

Usage (headless):
    blender -b --factory-startup -P tools/blender/procedural_furniture.py -- <out_dir> [id ...]

Conventions (doc §11): metres, applied scale, pivot at the centre of the base, front facing
glTF +Z (Blender -Y), material names = catalog material slots. Shapes are bevelled boxes and
simple solids: realistic proportions, few triangles.
"""

from __future__ import annotations

import math
import os
import sys

import bpy
import bmesh

# --------------------------------------------------------------------------------- helpers


def reset() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


MATS: dict[str, bpy.types.Material] = {}


def mat(name: str, color: tuple[float, float, float], rough: float = 0.6, metal: float = 0.0,
        transmission: float = 0.0, alpha: float = 1.0) -> bpy.types.Material:
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if transmission:
        bsdf.inputs["Transmission Weight"].default_value = transmission
    if alpha < 1:
        bsdf.inputs["Alpha"].default_value = alpha
        m.blend_method = "BLEND"
    MATS[name] = m
    return m


PARTS: list[bpy.types.Object] = []


def box(x: float, y: float, z: float, w: float, d: float, h: float, m: bpy.types.Material,
        bevel: float = 0.01, segments: int = 2) -> bpy.types.Object:
    """Box with min corner centred: (x, y) is the centre of its footprint, z its bottom."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z + h / 2))
    o = bpy.context.active_object
    o.scale = (w, d, h)
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        mod = o.modifiers.new("bevel", "BEVEL")
        mod.width = min(bevel, w / 2.1, d / 2.1, h / 2.1)
        mod.segments = segments
        mod.limit_method = "ANGLE"
        bpy.ops.object.modifier_apply(modifier=mod.name)
    o.data.materials.append(m)
    PARTS.append(o)
    return o


def cyl(x: float, y: float, z: float, r: float, h: float, m: bpy.types.Material,
        verts: int = 24, rx: float = 0.0) -> bpy.types.Object:
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=(x, y, z + h / 2))
    o = bpy.context.active_object
    if rx:
        o.rotation_euler = (rx, 0, 0)
        bpy.ops.object.transform_apply(rotation=True)
    o.data.materials.append(m)
    PARTS.append(o)
    return o


def ellipsoid(x: float, y: float, z: float, sx: float, sy: float, sz: float,
              m: bpy.types.Material) -> bpy.types.Object:
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=1, location=(x, y, z))
    o = bpy.context.active_object
    o.scale = (sx, sy, sz)
    bpy.ops.object.transform_apply(scale=True)
    o.data.materials.append(m)
    PARTS.append(o)
    return o


def hollow(outer: bpy.types.Object, inner: bpy.types.Object) -> None:
    """Boolean difference, inner removed."""
    mod = outer.modifiers.new("cut", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.object = inner
    bpy.context.view_layer.objects.active = outer
    bpy.ops.object.modifier_apply(modifier=mod.name)
    PARTS.remove(inner)
    bpy.data.objects.remove(inner, do_unlink=True)


def finish(path: str) -> None:
    """Join, shade, pivot at base centre, export GLB."""
    bpy.ops.object.select_all(action="DESELECT")
    for o in PARTS:
        o.select_set(True)
    bpy.context.view_layer.objects.active = PARTS[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    bpy.ops.object.shade_auto_smooth(angle=math.radians(35))
    # Pivot: bounding-box base centre.
    xs = [v.co.x for v in o.data.vertices]
    ys = [v.co.y for v in o.data.vertices]
    zs = [v.co.z for v in o.data.vertices]
    off = ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, min(zs))
    for v in o.data.vertices:
        v.co.x -= off[0]
        v.co.y -= off[1]
        v.co.z -= off[2]
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True,
                              export_apply=True, export_yup=True)
    PARTS.clear()
    MATS.clear()


# Palette (linear RGB).
WHITE = (0.85, 0.85, 0.83)
OAK = (0.45, 0.30, 0.17)
WALNUT = (0.22, 0.13, 0.07)
STEEL = (0.75, 0.75, 0.75)
FABRIC_GREY = (0.35, 0.35, 0.36)
LINEN = (0.80, 0.78, 0.72)
CERAMIC = (0.92, 0.92, 0.90)
BLACK = (0.02, 0.02, 0.02)


# --------------------------------------------------------------------------------- pieces


def bed(w: float) -> None:
    L = 2.0
    frame = mat("govde", WALNUT, 0.55)
    mattress = mat("yatak", LINEN, 0.9)
    linen = mat("nevresim", FABRIC_GREY, 0.95)
    # Frame (side rails), headboard at the back (+Y), legs.
    box(0, 0, 0.12, w + 0.06, L + 0.06, 0.2, frame, 0.015)
    box(0, L / 2 + 0.04, 0.12, w + 0.06, 0.06, 0.83, frame, 0.02)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(sx * (w / 2 - 0.02), sy * (L / 2 - 0.02), 0, 0.06, 0.06, 0.13, frame, 0.005)
    box(0, 0, 0.32, w, L, 0.22, mattress, 0.06, 3)
    # Duvet over the front 2/3, pillows near the headboard.
    box(0, -0.25, 0.52, w + 0.02, L * 0.72, 0.06, linen, 0.03, 3)
    pw = 0.62 if w > 1.2 else w - 0.2
    for i in ([-1, 1] if w > 1.2 else [0]):
        box(i * (w / 4 + 0.02) if w > 1.2 else 0, L / 2 - 0.25, 0.54, pw, 0.38, 0.13, mattress, 0.05, 3)


def wardrobe() -> None:
    w, d, h = 1.2, 0.6, 2.2
    body = mat("govde", WHITE, 0.45)
    handle = mat("kulp", STEEL, 0.3, 1.0)
    box(0, 0, 0.05, w, d, h - 0.05, body, 0.008)
    box(0, 0.01, 0, w - 0.04, d - 0.06, 0.05, mat("baza", BLACK, 0.6), 0.003)
    for sx in (-1, 1):
        box(sx * w / 4, -d / 2 - 0.009, 0.07, w / 2 - 0.006, 0.018, h - 0.09, body, 0.004)
        box(sx * 0.035, -d / 2 - 0.03, 1.0, 0.012, 0.02, 0.3, handle, 0.003)


def kitchen_base(w: float, sink: bool = False) -> None:
    d, h = 0.6, 0.9
    body = mat("govde", WHITE, 0.4)
    top = mat("tezgah", (0.12, 0.12, 0.12), 0.3)
    handle = mat("kulp", STEEL, 0.3, 1.0)
    box(0, 0.01, 0.1, w - 0.004, d - 0.02, 0.76, body, 0.003)
    box(0, 0.03, 0, w - 0.004, d - 0.08, 0.1, mat("baza", BLACK, 0.6), 0.002)
    doors = 2 if w > 0.8 else 1
    dw = (w - 0.006 * (doors + 1)) / doors
    for i in range(doors):
        x = -w / 2 + 0.006 + dw / 2 + i * (dw + 0.006)
        box(x, -d / 2 + 0.01, 0.102, dw, 0.018, 0.716, body, 0.003)
        box(x + (dw / 2 - 0.06) * (1 if i == doors - 1 else -1) * (0 if doors == 1 else 1), -d / 2 - 0.005, 0.72,
            0.012, 0.02, 0.12, handle, 0.003)
    counter = box(0, 0, 0.86, w + 0.01, d + 0.02, 0.04, top, 0.004)
    if sink:
        steel = mat("eviye", STEEL, 0.25, 1.0)
        basin = box(0.0, 0.03, 0.70, 0.5, 0.4, 0.21, steel, 0.02)
        cut = box(0.0, 0.03, 0.72, 0.46, 0.36, 0.3, steel, 0.0)
        hollow(basin, cut)
        cut2 = box(0.0, 0.03, 0.85, 0.5, 0.4, 0.1, top, 0.0)
        hollow(counter, cut2)
        cyl(0.0, 0.27, 0.9, 0.018, 0.28, steel, 16)
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.012, depth=0.2,
                                            location=(0.0, 0.18, 1.17), rotation=(math.pi / 2, 0, 0))
        o = bpy.context.active_object
        o.data.materials.append(steel)
        PARTS.append(o)


def kitchen_wall() -> None:
    w, d, h = 0.6, 0.35, 0.7
    body = mat("govde", WHITE, 0.4)
    handle = mat("kulp", STEEL, 0.3, 1.0)
    box(0, 0.01, 0, w - 0.004, d - 0.02, h, body, 0.003)
    box(0, -d / 2 + 0.01, 0.004, w - 0.008, 0.018, h - 0.008, body, 0.003)
    box(w / 2 - 0.06, -d / 2 - 0.005, 0.03, 0.012, 0.02, 0.12, handle, 0.003)


def fridge() -> None:
    w, d, h = 0.7, 0.68, 1.85
    body = mat("govde", STEEL, 0.35, 0.8)
    handle = mat("kulp", (0.1, 0.1, 0.1), 0.4)
    box(0, 0.02, 0.0, w, d - 0.04, h, body, 0.03, 3)
    box(0, -d / 2 + 0.03, 0.02, w - 0.01, 0.04, 1.12, body, 0.02, 3)
    box(0, -d / 2 + 0.03, 1.16, w - 0.01, 0.04, 0.67, body, 0.02, 3)
    box(-w / 2 + 0.06, -d / 2 - 0.02, 0.75, 0.02, 0.03, 0.4, handle, 0.005)
    box(-w / 2 + 0.06, -d / 2 - 0.02, 1.2, 0.02, 0.03, 0.3, handle, 0.005)


def toilet() -> None:
    ceramic = mat("seramik", CERAMIC, 0.15)
    seat = mat("kapak", WHITE, 0.3)
    # Bowl: ellipsoid cut flat, on a pedestal; tank at the back.
    cyl(0, -0.05, 0, 0.13, 0.25, ceramic, 24)
    bowl = ellipsoid(0, -0.09, 0.3, 0.19, 0.26, 0.13, ceramic)
    cut = box(0, -0.09, 0.4, 0.6, 0.7, 0.3, ceramic, 0.0)
    hollow(bowl, cut)
    inner = ellipsoid(0, -0.11, 0.4, 0.14, 0.2, 0.11, ceramic)
    hollow(bowl, inner)
    box(0, -0.1, 0.4, 0.37, 0.48, 0.025, seat, 0.012, 3)
    box(0, 0.22, 0.38, 0.38, 0.17, 0.42, ceramic, 0.03, 3)
    box(0, 0.22, 0.795, 0.4, 0.19, 0.03, ceramic, 0.012, 2)


def bathroom_sink() -> None:
    w, d = 0.6, 0.45
    body = mat("govde", OAK, 0.5)
    ceramic = mat("seramik", CERAMIC, 0.15)
    steel = mat("batarya", STEEL, 0.25, 1.0)
    box(0, 0.01, 0.0, w - 0.01, d - 0.03, 0.72, body, 0.006)
    top = box(0, 0, 0.72, w, d, 0.13, ceramic, 0.02, 3)
    cut = box(0, -0.02, 0.76, w - 0.1, d - 0.15, 0.2, ceramic, 0.04)
    hollow(top, cut)
    cyl(0, d / 2 - 0.06, 0.85, 0.015, 0.16, steel, 16)
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.01, depth=0.12,
                                        location=(0, d / 2 - 0.12, 0.99), rotation=(math.pi / 2, 0, 0))
    o = bpy.context.active_object
    o.data.materials.append(steel)
    PARTS.append(o)


def bathtub() -> None:
    w, d, h = 1.7, 0.75, 0.58
    ceramic = mat("seramik", CERAMIC, 0.12)
    steel = mat("batarya", STEEL, 0.25, 1.0)
    outer = box(0, 0, 0, w, d, h, ceramic, 0.04, 3)
    inner = box(0, 0, 0.1, w - 0.14, d - 0.14, h, ceramic, 0.12, 4)
    hollow(outer, inner)
    cyl(-w / 2 + 0.12, 0, h, 0.02, 0.12, steel, 16)


def shower() -> None:
    s = 0.9
    ceramic = mat("seramik", CERAMIC, 0.15)
    glass = mat("cam", (0.8, 0.9, 0.9), 0.05, 0.0, 1.0, 0.25)
    steel = mat("batarya", STEEL, 0.25, 1.0)
    tray = box(0, 0, 0, s, s, 0.06, ceramic, 0.01)
    cut = box(0, 0, 0.03, s - 0.08, s - 0.08, 0.1, ceramic, 0.01)
    hollow(tray, cut)
    box(0, -s / 2 + 0.01, 0.06, s, 0.008, 1.9, glass, 0.0)
    box(-s / 2 + 0.01, 0, 0.06, 0.008, s, 1.9, glass, 0.0)
    box(s / 2 - 0.02, s / 2 - 0.02, 0.06, 0.02, 0.02, 1.94, steel, 0.004)
    cyl(s / 2 - 0.15, s / 2 - 0.15, 1.88, 0.1, 0.015, steel, 32)
    box(s / 2 - 0.08, s / 2 - 0.08, 1.9, 0.18, 0.015, 0.015, steel, 0.003)


def rug() -> None:
    m = mat("hali", (0.45, 0.32, 0.25), 0.95)
    box(0, 0, 0, 2.0, 1.4, 0.012, m, 0.004)


def tv_flat() -> None:
    w, h = 1.23, 0.71
    body = mat("govde", BLACK, 0.35)
    screen = mat("ekran", (0.01, 0.01, 0.012), 0.08)
    box(0, 0, 0, 0.35, 0.22, 0.02, body, 0.005)
    box(0, 0.02, 0.02, 0.06, 0.03, 0.06, body, 0.005)
    box(0, 0.02, 0.07, w, 0.045, h, body, 0.006)
    box(0, -0.0035, 0.08, w - 0.02, 0.002, h - 0.02, screen, 0.0)


BUILDERS = {
    "bed_double": lambda: bed(1.6),
    "bed_single": lambda: bed(0.9),
    "wardrobe": wardrobe,
    "kitchen_base": lambda: kitchen_base(0.6),
    "kitchen_sink": lambda: kitchen_base(1.2, sink=True),
    "kitchen_wall": kitchen_wall,
    "fridge": fridge,
    "toilet": toilet,
    "bathroom_sink": bathroom_sink,
    "bathtub": bathtub,
    "shower": shower,
    "rug": rug,
    "tv_flat": tv_flat,
}


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = argv[0] if argv else os.path.join(os.getcwd(), "tools", "assets", ".cache", "procedural")
    ids = argv[1:] or list(BUILDERS)
    os.makedirs(out, exist_ok=True)
    for i in ids:
        reset()
        BUILDERS[i]()
        path = os.path.join(out, f"{i}.glb")
        finish(path)
        print(f"built {i} -> {path}")


main()
