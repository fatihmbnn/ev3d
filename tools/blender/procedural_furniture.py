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


# Grain colours (sRGB) of the generated veneers: light tone, dark tone.
VENEERS = {
    "oak": ((0.80, 0.65, 0.48), (0.64, 0.48, 0.32)),
    "walnut": ((0.46, 0.32, 0.22), (0.29, 0.19, 0.12)),
}


def veneer(kind: str) -> bpy.types.Image:
    """Tileable wood veneer, 1 m × 1 m, grain along V: stretched noise plus fine pores."""
    import numpy as np

    n = 512
    rng = np.random.default_rng(7 if kind == "oak" else 11)

    def noise(fu: int, fv: int) -> "np.ndarray":
        g = rng.random((fv, fu))
        u = np.arange(n) / n * fu
        v = np.arange(n) / n * fv
        u0, v0 = u.astype(int), v.astype(int)
        su = (u - u0) ** 2 * (3 - 2 * (u - u0))
        sv = ((v - v0) ** 2 * (3 - 2 * (v - v0)))[:, None]
        a = g[v0 % fv][:, u0 % fu] * (1 - su) + g[v0 % fv][:, (u0 + 1) % fu] * su
        b = g[(v0 + 1) % fv][:, u0 % fu] * (1 - su) + g[(v0 + 1) % fv][:, (u0 + 1) % fu] * su
        return a * (1 - sv) + b * sv

    t = 0.45 * noise(9, 2) + 0.3 * noise(38, 3) + 0.25 * noise(120, 5)
    t = np.clip((t - 0.25) / 0.5, 0, 1)
    pores = (noise(256, 14) > 0.9) * 0.07
    light, dark = (np.array(c) for c in VENEERS[kind])
    rgb = light * (1 - t[..., None]) + dark * t[..., None]
    rgb = np.clip(rgb * (1 - pores[..., None]), 0, 1)
    img = bpy.data.images.new(f"veneer_{kind}", n, n)
    px = np.ones((n, n, 4), dtype=np.float32)
    px[..., :3] = rgb
    img.pixels.foreach_set(px.ravel())
    img.pack()
    return img


def wood(name: str, kind: str = "oak", rough: float = 0.55) -> bpy.types.Material:
    if name in MATS:
        return MATS[name]
    m = mat(name, (1, 1, 1), rough)
    nodes = m.node_tree.nodes
    tex = nodes.new("ShaderNodeTexImage")
    tex.image = veneer(kind)
    bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    m.node_tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    GRAINED.add(name)
    return m


GRAINED: set[str] = set()


def grain_uv(o: bpy.types.Object) -> None:
    """Box-projected UVs in metres, the grain (V) along the part's longest side."""
    me = o.data
    dims = [max(v.co[a] for v in me.vertices) - min(v.co[a] for v in me.vertices) for a in range(3)]
    order = sorted(range(3), key=lambda a: -dims[a])
    uv = me.uv_layers.active or me.uv_layers.new()
    shift = (sum(o.location) * 0.37 + dims[0] * 0.61) % 1.0
    for poly in me.polygons:
        n = max(range(3), key=lambda a: abs(poly.normal[a]))
        along, across = [a for a in order if a != n]
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = (co[across] + shift, co[along])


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
        if o.data.materials and o.data.materials[0].name in GRAINED:
            grain_uv(o)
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
    GRAINED.clear()


# Palette (linear RGB).
WHITE = (0.85, 0.85, 0.83)
OAK = (0.45, 0.30, 0.17)
WALNUT = (0.22, 0.13, 0.07)
STEEL = (0.75, 0.75, 0.75)
FABRIC_GREY = (0.35, 0.35, 0.36)
LINEN = (0.80, 0.78, 0.72)
CERAMIC = (0.92, 0.92, 0.90)
BLACK = (0.02, 0.02, 0.02)
SAGE = (0.205, 0.262, 0.178)
SAND = (0.60, 0.55, 0.47)
CREAM = (0.78, 0.74, 0.66)
OLIVE = (0.16, 0.19, 0.11)
RUST = (0.42, 0.19, 0.10)
LEAF = (0.06, 0.16, 0.04)


# --------------------------------------------------------------------------------- pieces


def cushion(x: float, y: float, z: float, w: float, d: float, h: float,
            m: bpy.types.Material, tilt: float = 0.0) -> bpy.types.Object:
    """Soft pillow: a subdivided box puffed up in the middle; tilt leans it back (radians)."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
    o = bpy.context.active_object
    o.scale = (w, d, h)
    bpy.ops.object.transform_apply(scale=True)
    mod = o.modifiers.new("soft", "SUBSURF")
    mod.levels = 3
    mod.subdivision_type = "SIMPLE"
    bpy.ops.object.modifier_apply(modifier=mod.name)
    for v in o.data.vertices:
        u, t = 2 * v.co.x / w, 2 * v.co.y / d
        # Thin at the seams, full in the middle; the corners pull in a little.
        puff = (1 - min(1, abs(u)) ** 4) * (1 - min(1, abs(t)) ** 4)
        v.co.z *= 0.35 + 0.65 * puff ** 0.5
        pull = 1 - 0.06 * (abs(u) * abs(t)) ** 2
        v.co.x *= pull
        v.co.y *= pull
    o.rotation_euler = (tilt, 0, 0)
    o.location = (x, y, z + h / 2)
    bpy.ops.object.transform_apply(location=True, rotation=True)
    o.data.materials.append(m)
    PARTS.append(o)
    return o


def bed(w: float) -> None:
    """Upholstered bed: oak base, soft headboard, white duvet folded back, throw at the foot."""
    L = 2.0
    base = wood("ahsap")
    frame = mat("baslik", SAND, 0.95)
    mattress = mat("yatak", (0.86, 0.85, 0.82), 0.95)
    linen = mat("nevresim", (0.84, 0.82, 0.78), 0.95)
    throw = mat("ortu", SAGE, 0.95)
    box(0, 0, 0.1, w + 0.06, L + 0.04, 0.18, base, 0.015)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(sx * (w / 2 - 0.06), sy * (L / 2 - 0.08), 0, 0.05, 0.05, 0.11, base, 0.005)
    # Headboard in vertical panels.
    panels = max(2, round(w / 0.4))
    pw = (w + 0.06) / panels
    for i in range(panels):
        box(-(w + 0.06) / 2 + pw * (i + 0.5), L / 2 + 0.05, 0.12, pw - 0.004, 0.09, 0.9, frame, 0.025, 3)
    box(0, 0, 0.28, w, L, 0.24, mattress, 0.06, 3)
    # Duvet: hangs over the sides, its fold turned back below the pillows.
    box(0, -0.24, 0.40, w + 0.09, L * 0.755, 0.17, linen, 0.05, 3)
    box(0, 0.42, 0.555, w + 0.092, 0.26, 0.045, linen, 0.02, 3)
    box(0, -0.62, 0.41, w + 0.10, 0.5, 0.175, throw, 0.05, 3)
    double = w > 1.2
    big = (w - 0.12) / 2 if double else w - 0.2
    for i in ([-1, 1] if double else [0]):
        cushion(i * (big / 2 + 0.02), L / 2 - 0.2, 0.55, big, 0.42, 0.17, mattress, 0.5)
    small = mat("yastik", OLIVE, 0.95)
    for i in ([-1, 1] if double else [0]):
        cushion(i * 0.26, L / 2 - 0.42, 0.545, 0.42, 0.34, 0.14, small, 0.75)


def wardrobe() -> None:
    w, d, h = 1.2, 0.6, 2.2
    body = mat("govde", WHITE, 0.45)
    handle = mat("kulp", STEEL, 0.3, 1.0)
    box(0, 0, 0.05, w, d, h - 0.05, body, 0.008)
    box(0, 0.01, 0, w - 0.04, d - 0.06, 0.05, mat("baza", BLACK, 0.6), 0.003)
    for sx in (-1, 1):
        box(sx * w / 4, -d / 2 - 0.009, 0.07, w / 2 - 0.006, 0.018, h - 0.09, body, 0.004)
        box(sx * 0.035, -d / 2 - 0.03, 1.0, 0.012, 0.02, 0.3, handle, 0.003)


def tap(x: float, y: float, z: float, m: bpy.types.Material) -> None:
    """Swan-neck mixer: post, arc and spout from thin boxes, lever at the side."""
    cyl(x, y, z, 0.022, 0.03, m, 16)
    cyl(x, y, z, 0.011, 0.26, m, 12)
    r = 0.075
    for k in range(8):
        a0 = math.pi * k / 8
        a = a0 + math.pi / 16
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=10, radius=0.011, depth=r * math.pi / 8 * 1.12,
            location=(x, y - r + r * math.cos(a), z + 0.26 + r * math.sin(a)),
            rotation=(a, 0, 0))
        o = bpy.context.active_object
        o.data.materials.append(m)
        PARTS.append(o)
    cyl(x, y - 2 * r, z + 0.2, 0.011, 0.06, m, 12)
    box(x + 0.035, y, z + 0.05, 0.05, 0.012, 0.012, m, 0.003)


def kitchen_base(w: float, kind: str = "doors") -> None:
    """Base unit 60 cm deep: coloured fronts, oak worktop. kind: doors, sink or hob."""
    d = 0.6
    body = mat("govde", SAGE, 0.55)
    top = wood("tezgah", "oak", 0.45)
    handle = mat("kulp", BLACK, 0.4, 0.6)
    carcass = box(0, 0.01, 0.1, w - 0.002, d - 0.02, 0.76, body, 0.002)
    box(0, 0.04, 0, w - 0.002, d - 0.1, 0.1, mat("baza", BLACK, 0.6), 0.002)
    front = -d / 2 + 0.01
    if kind == "hob":
        dark = mat("firin", (0.012, 0.012, 0.014), 0.12)
        box(0, front, 0.22, w - 0.008, 0.02, 0.59, mat("kulp", BLACK, 0.4, 0.6), 0.004)
        box(0, front - 0.011, 0.27, w - 0.07, 0.004, 0.38, dark, 0.0)
        box(0, front - 0.035, 0.69, w - 0.12, 0.014, 0.014, mat("eviye", STEEL, 0.25, 1.0), 0.004)
        for k in range(4):
            bpy.ops.mesh.primitive_cylinder_add(
                vertices=16, radius=0.017, depth=0.02,
                location=(-0.18 + k * 0.12, front - 0.018, 0.765), rotation=(math.pi / 2, 0, 0))
            o = bpy.context.active_object
            o.data.materials.append(mat("eviye", STEEL, 0.25, 1.0))
            PARTS.append(o)
        box(0, front, 0.102, w - 0.008, 0.018, 0.112, body, 0.003)
    else:
        doors = 2 if w > 0.7 else 1
        dw = (w - 0.004 * (doors + 1)) / doors
        for i in range(doors):
            x = -w / 2 + 0.004 + dw / 2 + i * (dw + 0.004)
            box(x, front, 0.102, dw, 0.018, 0.752, body, 0.003)
            box(x, front - 0.018, 0.80, min(0.16, dw * 0.5), 0.018, 0.01, handle, 0.003)
    counter = box(0, -0.005, 0.86, w, d + 0.01, 0.04, top, 0.003)
    if kind == "sink":
        steel = mat("eviye", (0.32, 0.32, 0.33), 0.3, 1.0)
        bw = min(0.5, w - 0.16)
        basin = box(0.0, -0.01, 0.69, bw, 0.4, 0.212, steel, 0.02)
        hollow(basin, box(0.0, -0.01, 0.71, bw - 0.03, 0.37, 0.3, steel, 0.0))
        hollow(carcass, box(0.0, -0.01, 0.68, bw + 0.01, 0.41, 0.3, body, 0.0))
        hollow(counter, box(0.0, -0.01, 0.85, bw - 0.002, 0.398, 0.1, top, 0.0))
        tap(0.0, 0.235, 0.9, mat("batarya", BLACK, 0.35, 0.6))
    if kind == "hob":
        glass = mat("ocak", (0.008, 0.008, 0.01), 0.08)
        ring = mat("halka", (0.09, 0.09, 0.10), 0.3)
        box(0, -0.01, 0.9, 0.56, 0.5, 0.006, glass, 0.002)
        for x, y, r in ((-0.14, -0.13, 0.085), (0.14, -0.13, 0.065), (-0.14, 0.11, 0.065), (0.14, 0.11, 0.085)):
            cyl(x, y, 0.9055, r, 0.001, ring, 32)
            cyl(x, y, 0.9062, r - 0.006, 0.001, glass, 32)


def kitchen_tall() -> None:
    """Tall oak larder unit, two doors above each other."""
    w, d, h = 0.6, 0.6, 2.2
    body = wood("govde_ahsap")
    box(0, 0.01, 0.1, w - 0.002, d - 0.02, h - 0.1, body, 0.002)
    box(0, 0.04, 0, w - 0.002, d - 0.1, 0.1, mat("baza", BLACK, 0.6), 0.002)
    box(0, -d / 2 + 0.01, 0.102, w - 0.008, 0.018, 1.25, body, 0.003)
    box(0, -d / 2 + 0.01, 1.356, w - 0.008, 0.018, h - 1.36, body, 0.003)
    handle = mat("kulp", BLACK, 0.4, 0.6)
    for z in (1.0, 1.42):
        box(w / 2 - 0.05, -d / 2 - 0.008, z, 0.01, 0.018, 0.2, handle, 0.003)


def extractor() -> None:
    """Slim built-in hood in a white wall unit."""
    w, d, h = 0.6, 0.35, 0.7
    body = mat("govde", WHITE, 0.4)
    box(0, 0.01, 0.06, w - 0.002, d - 0.02, h - 0.06, body, 0.003)
    box(0, -d / 2 + 0.01, 0.064, w - 0.006, 0.018, h - 0.068, body, 0.003)
    box(0, -0.02, 0, w - 0.01, d + 0.04, 0.055, mat("kulp", BLACK, 0.4, 0.5), 0.006)


def sofa_modern() -> None:
    """Three-seat sofa with loose cushions on black feet."""
    w, d = 2.2, 0.92
    fabric = mat("kumas", CREAM, 0.95)
    accent = mat("yastik", OLIVE, 0.95)
    foot = mat("ayak", BLACK, 0.5, 0.4)
    box(0, 0, 0.12, w, d, 0.2, fabric, 0.03, 3)
    for sx in (-1, 1):
        box(sx * (w / 2 - 0.09), 0, 0.13, 0.18, d, 0.48, fabric, 0.05, 4)
        for sy in (-1, 1):
            box(sx * (w / 2 - 0.12), sy * (d / 2 - 0.1), 0, 0.04, 0.04, 0.13, foot, 0.004)
    box(0, d / 2 - 0.1, 0.13, w - 0.3, 0.2, 0.64, fabric, 0.06, 4)
    seat = (w - 0.37) / 2
    for sx in (-1, 1):
        box(sx * (seat / 2 + 0.003), -0.09, 0.31, seat, d - 0.2, 0.16, fabric, 0.05, 4)
        cushion(sx * (seat / 2 + 0.003), 0.19, 0.45, seat - 0.04, 0.44, 0.2, fabric, 1.2)
    cushion(-w / 2 + 0.36, 0.02, 0.46, 0.44, 0.42, 0.15, accent, 1.05)
    cushion(w / 2 - 0.36, 0.02, 0.46, 0.44, 0.42, 0.15, accent, 1.05)


def table_oak(w: float, d: float, h: float = 0.75) -> None:
    """Oak top on slim black legs."""
    top = wood("ana")
    leg = mat("ayak", BLACK, 0.5, 0.5)
    box(0, 0, h - 0.035, w, d, 0.035, top, 0.006)
    box(0, 0, h - 0.085, w - 0.24, d - 0.2, 0.05, leg, 0.003)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(sx * (w / 2 - 0.09), sy * (d / 2 - 0.08), 0, 0.045, 0.045, h - 0.035, leg, 0.004)


def desk_oak() -> None:
    w, d, h = 1.2, 0.6, 0.75
    table_oak(w, d, h)
    white = mat("cekmece", WHITE, 0.45)
    box(w / 2 - 0.27, 0.02, h - 0.2, 0.36, d - 0.12, 0.16, white, 0.004)
    # Closed laptop and a stack of books: a desk in use.
    box(-0.12, -0.02, h, 0.32, 0.22, 0.016, mat("metal_gri", (0.35, 0.35, 0.36), 0.35, 0.8), 0.005)
    box(0.42, 0.12, h, 0.17, 0.24, 0.03, mat("kitap1", RUST, 0.8), 0.003)
    box(0.42, 0.12, h + 0.03, 0.15, 0.21, 0.025, mat("kitap2", CREAM, 0.8), 0.003)


def coffee_table_oak() -> None:
    top = wood("ana")
    leg = mat("ayak", BLACK, 0.5, 0.5)
    cyl(0, 0, 0.34, 0.4, 0.035, top, 48)
    cyl(0, 0, 0.3, 0.3, 0.04, leg, 32)
    for k in range(3):
        a = 2 * math.pi * k / 3 + 0.5
        cyl(0.27 * math.cos(a), 0.27 * math.sin(a), 0, 0.016, 0.31, leg, 12)


def bistro_table() -> None:
    top = wood("ana")
    leg = mat("ayak", BLACK, 0.5, 0.5)
    cyl(0, 0, 0.71, 0.35, 0.025, top, 48)
    cyl(0, 0, 0.02, 0.025, 0.69, leg, 16)
    cyl(0, 0, 0, 0.21, 0.02, leg, 32)


def chair_oak() -> None:
    """Dining chair: upholstered seat and curved back on black legs."""
    fabric = mat("kumas", SAND, 0.95)
    leg = mat("ayak", BLACK, 0.5, 0.5)
    w, d = 0.46, 0.5
    box(0, -0.02, 0.43, w, 0.44, 0.06, fabric, 0.028, 4)
    for sx in (-1, 1):
        box(sx * (w / 2 - 0.05), -d / 2 + 0.07, 0, 0.024, 0.024, 0.44, leg, 0.004)
        box(sx * (w / 2 - 0.05), d / 2 - 0.05, 0, 0.024, 0.024, 0.62, leg, 0.004)
    # Back: five slabs along an arc.
    for k in range(-2, 3):
        a = k * 0.2
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0.47 * math.sin(a), d / 2 - 0.05 + 0.47 * (math.cos(a) - 1), 0.69))
        o = bpy.context.active_object
        o.scale = (0.105, 0.045, 0.27)
        o.rotation_euler = (0, 0, -a)
        bpy.ops.object.transform_apply(rotation=True, scale=True)
        mod = o.modifiers.new("bevel", "BEVEL")
        mod.width = 0.018
        mod.segments = 3
        bpy.ops.object.modifier_apply(modifier=mod.name)
        o.data.materials.append(fabric)
        PARTS.append(o)


def washer() -> None:
    w, d, h = 0.6, 0.58, 0.85
    white = mat("govde", (0.88, 0.88, 0.88), 0.3)
    dark = mat("cam_koyu", (0.02, 0.022, 0.026), 0.08)
    chrome = mat("kulp", STEEL, 0.25, 1.0)
    box(0, 0.01, 0.01, w, d - 0.02, h - 0.01, white, 0.015, 3)
    box(0, -d / 2 + 0.012, 0.715, w - 0.02, 0.012, 0.115, mat("panel", (0.55, 0.55, 0.56), 0.35), 0.003)
    for r, m, t in ((0.2, chrome, 0.03), (0.165, dark, 0.042)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=r, depth=t,
                                            location=(0, -d / 2 + 0.015, 0.4), rotation=(math.pi / 2, 0, 0))
        o = bpy.context.active_object
        o.data.materials.append(m)
        PARTS.append(o)
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.032, depth=0.03,
                                        location=(0.05, -d / 2, 0.772), rotation=(math.pi / 2, 0, 0))
    o = bpy.context.active_object
    o.data.materials.append(chrome)
    PARTS.append(o)


def wardrobe_oak() -> None:
    """Two-door wardrobe, 1 m: oak carcass, white fronts with a finger groove."""
    w, d, h = 1.0, 0.6, 2.3
    body = wood("govde_ahsap")
    front = mat("kapi", (0.80, 0.79, 0.76), 0.5)
    box(0, 0.012, 0.0, w, d - 0.024, h, body, 0.003)
    dw = (w - 0.05) / 2
    for sx in (-1, 1):
        box(sx * (dw / 2 + 0.004), -d / 2 + 0.014, 0.07, dw, 0.02, h - 0.1, front, 0.004)
    box(0, -d / 2 + 0.012, 0.95, 0.03, 0.026, 0.42, mat("kulp", BLACK, 0.5, 0.4), 0.004)


def tv_unit() -> None:
    w, d, h = 1.8, 0.4, 0.42
    body = wood("govde_ahsap")
    front = mat("kapi", (0.80, 0.79, 0.76), 0.5)
    box(0, 0.01, 0.12, w, d - 0.02, h - 0.12, body, 0.006)
    for k in range(3):
        box(-w / 3 + k * w / 3, -d / 2 + 0.012, 0.14, w / 3 - 0.012, 0.016, h - 0.16, front, 0.004)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(sx * (w / 2 - 0.12), sy * (d / 2 - 0.07), 0, 0.03, 0.03, 0.12, mat("ayak", BLACK, 0.5, 0.4), 0.003)


def nightstand_oak() -> None:
    w, d, h = 0.45, 0.4, 0.5
    body = wood("govde_ahsap")
    front = mat("kapi", (0.80, 0.79, 0.76), 0.5)
    box(0, 0.008, 0.12, w, d - 0.016, h - 0.12, body, 0.006)
    for z in (0.135, 0.315):
        box(0, -d / 2 + 0.01, z, w - 0.03, 0.016, 0.17, front, 0.004)
    for sx in (-1, 1):
        for sy in (-1, 1):
            box(sx * (w / 2 - 0.05), sy * (d / 2 - 0.05), 0, 0.025, 0.025, 0.12, mat("ayak", BLACK, 0.5, 0.4), 0.003)


def curtain() -> None:
    """One drawn-open curtain panel, 2.5 m high, hanging in folds."""
    w, h = 0.5, 2.5
    m = mat("perde", (0.80, 0.77, 0.70), 0.95)
    m.use_backface_culling = False
    n = 72
    verts, faces = [], []
    for k in range(n + 1):
        t = k / n
        fold = math.sin(t * math.pi * 11)
        for z, amp in ((0.0, 0.042), (h * 0.5, 0.036), (h, 0.022)):
            verts.append(((t - 0.5) * w * (1.0 if z < h else 0.94), amp * fold, z))
    for k in range(n):
        for r in range(2):
            a = k * 3 + r
            faces.append((a, a + 3, a + 4, a + 1))
    me = bpy.data.meshes.new("curtain")
    me.from_pydata(verts, [], faces)
    o = bpy.data.objects.new("curtain", me)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    me.materials.append(m)
    PARTS.append(o)


def plant_floor() -> None:
    """Leafy floor plant in a clay pot: arched stems, each with folded, tapering leaves."""
    import random

    rnd = random.Random(5)
    pot = mat("saksi", (0.55, 0.52, 0.47), 0.85)
    soil = mat("toprak", (0.035, 0.022, 0.014), 1.0)
    leaf = mat("yaprak", LEAF, 0.55)
    stem = mat("govde_yesil", (0.10, 0.15, 0.05), 0.8)
    leaf.use_backface_culling = False
    bpy.ops.mesh.primitive_cone_add(vertices=32, radius1=0.14, radius2=0.19, depth=0.34, location=(0, 0, 0.17))
    o = bpy.context.active_object
    o.data.materials.append(pot)
    PARTS.append(o)
    cyl(0, 0, 0.325, 0.172, 0.02, soil, 24)
    verts, faces = [], []

    def blade(base, yaw, pitch, length, width):
        """A leaf of five cross sections with a crease along the middle, drooping to the tip."""
        first = len(verts)
        x, y, z = base
        p = pitch
        steps = 5
        for k in range(steps + 1):
            t = k / steps
            half = width / 2 * math.sin(math.pi * min(1, t * 0.86 + 0.1)) ** 0.8
            if k == steps:
                half = 0.002
            side = (-math.sin(yaw), math.cos(yaw))
            for s, lift in ((-1, half * 0.35), (0, 0.0), (1, half * 0.35)):
                verts.append((x + side[0] * half * s, y + side[1] * half * s, z + lift))
            step = length / steps
            x += math.cos(yaw) * math.cos(p) * step
            y += math.sin(yaw) * math.cos(p) * step
            z += math.sin(p) * step
            p -= 0.33
        for k in range(steps):
            a = first + k * 3
            faces.append((a, a + 3, a + 4, a + 1))
            faces.append((a + 1, a + 4, a + 5, a + 2))

    for i in range(9):
        yaw = i * 2.4 + rnd.uniform(-0.2, 0.2)
        height = rnd.uniform(0.35, 0.8)
        lean = rnd.uniform(0.05, 0.16)
        seg = 5
        for k in range(seg):
            t0, t1 = k / seg, (k + 1) / seg
            a = (lean * t0 ** 2 * math.cos(yaw), lean * t0 ** 2 * math.sin(yaw), 0.33 + height * t0)
            b = (lean * t1 ** 2 * math.cos(yaw), lean * t1 ** 2 * math.sin(yaw), 0.33 + height * t1)
            mid = [(p + q) / 2 for p, q in zip(a, b)]
            dx, dy, dz = (q - p for p, q in zip(a, b))
            L = math.sqrt(dx * dx + dy * dy + dz * dz)
            bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.007, depth=L * 1.05, location=mid,
                                                rotation=(0, math.acos(dz / L), math.atan2(dy, dx)))
            c = bpy.context.active_object
            c.data.materials.append(stem)
            PARTS.append(c)
        for k in range(6):
            t = 0.42 + 0.58 * k / 5
            base = (lean * t ** 2 * math.cos(yaw), lean * t ** 2 * math.sin(yaw), 0.33 + height * t)
            blade(base, yaw + k * 2.2 + rnd.uniform(-0.4, 0.4), rnd.uniform(0.5, 1.0),
                  rnd.uniform(0.2, 0.32), rnd.uniform(0.075, 0.12))
    me = bpy.data.meshes.new("leaves")
    me.from_pydata(verts, [], faces)
    o = bpy.data.objects.new("leaves", me)
    bpy.context.collection.objects.link(o)
    me.materials.append(leaf)
    PARTS.append(o)


def lamp_table() -> None:
    base = mat("ayak", BLACK, 0.5, 0.4)
    shade = mat("abajur", (0.90, 0.82, 0.66), 0.9)
    cyl(0, 0, 0, 0.07, 0.015, base, 24)
    cyl(0, 0, 0.01, 0.009, 0.25, base, 12)
    bpy.ops.mesh.primitive_cone_add(vertices=32, radius1=0.13, radius2=0.095, depth=0.18, location=(0, 0, 0.33))
    o = bpy.context.active_object
    o.data.materials.append(shade)
    PARTS.append(o)


def mirror_round() -> None:
    rim = mat("kulp", BLACK, 0.4, 0.5)
    # Not a perfect mirror: the viewer only reflects the sky, which would look navy indoors.
    glass = mat("ayna", (0.78, 0.82, 0.83), 0.12, 0.6)
    for r, y, t, m in ((0.32, 0.0, 0.024, rim), (0.305, -0.004, 0.024, glass)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=r, depth=t, location=(0, y, 0.32),
                                            rotation=(math.pi / 2, 0, 0))
        o = bpy.context.active_object
        o.data.materials.append(m)
        PARTS.append(o)


def picture_modern() -> None:
    """Framed abstract print: soft shapes on a cream mount."""
    w, h = 0.9, 0.65
    frame, mount = wood("cerceve"), mat("paspartu", CREAM, 0.9)
    box(0, 0.0, 0.0, w, 0.025, h, frame, 0.002)
    box(0, -0.003, 0.02, w - 0.04, 0.025, h - 0.04, mount, 0.0)
    shapes = ((-0.16, 0.36, 0.13, RUST), (0.13, 0.26, 0.17, SAGE), (0.05, 0.44, 0.07, SAND))
    for k, (x, z, r, color) in enumerate(shapes):
        bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=r, depth=0.004,
                                            location=(x, -0.0165 - 0.001 * k, z),
                                            rotation=(math.pi / 2, 0, 0))
        o = bpy.context.active_object
        o.data.materials.append(mat(f"baski{k}", color, 0.9))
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
    "kitchen_sink": lambda: kitchen_base(0.8, "sink"),
    "kitchen_hob": lambda: kitchen_base(0.6, "hob"),
    "kitchen_tall": kitchen_tall,
    "extractor": extractor,
    "sofa_modern": sofa_modern,
    "dining_table_oak": lambda: table_oak(1.8, 0.9),
    "desk_oak": desk_oak,
    "coffee_table_oak": coffee_table_oak,
    "bistro_table": bistro_table,
    "chair_oak": chair_oak,
    "washer": washer,
    "wardrobe_oak": wardrobe_oak,
    "tv_unit": tv_unit,
    "nightstand_oak": nightstand_oak,
    "curtain": curtain,
    "plant_floor": plant_floor,
    "lamp_table": lamp_table,
    "mirror_round": mirror_round,
    "picture_modern": picture_modern,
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
