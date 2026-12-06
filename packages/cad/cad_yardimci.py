"""Blender yardımcıları (Mekanik Tasarım rolü). `cad calistir` ile çalışan betiklerde
`import cad_yardimci as cy` şeklinde kullanılır. Birim: milimetre (sahne ölçeği 0.001).

Başlıca işlevler (eski Türkçe adlar dosyanın sonunda takma ad olarak durur):
  cy.reset()                           -> boş sahne, mm birimi
  cy.report(objects=None)              -> ölçüler (mm), üçgen sayısı, katılık (manifold) denetimi
  cy.preview(folder, name="model")     -> 4 açıdan PNG (izometrik, ön, üst, sağ)
  cy.export_stl(path), cy.export_glb(path) -> dışa aktarma
  cy.save(path)                        -> .blend kaydet
  cy.import_model(path)                -> .stl/.obj/.glb/.gltf/.ply/.fbx/.blend içe alma
  cy.emit(data)                        -> tek satır JSON sonuç
"""

import functools
import json
import os

import bmesh
import bpy
from mathutils import Vector

MM = 0.001


def _old_kwargs(mapping):
    """Eski (Türkçe) anahtar sözcük adlarını yeni adlara çevirir; ikisi birlikte verilirse TypeError."""

    def deco(fn):
        @functools.wraps(fn)
        def wrapper(*args, **kwargs):
            for old, new in mapping.items():
                if old in kwargs:
                    if new in kwargs:
                        raise TypeError(f"{fn.__name__}() got both '{old}' and '{new}'")
                    kwargs[new] = kwargs.pop(old)
            return fn(*args, **kwargs)

        return wrapper

    return deco


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = MM
    scene.unit_settings.length_unit = "MILLIMETERS"


def _meshes(objects=None):
    return [o for o in (objects or bpy.context.scene.objects) if o.type == "MESH"]


def _bounds(objects):
    pts = [o.matrix_world @ Vector(c) for o in objects for c in o.bound_box]
    if not pts:
        return Vector((0, 0, 0)), Vector((0, 0, 0))
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


@_old_kwargs({"nesneler": "objects"})
def report(objects=None):
    """Sahne birimi mm kabul edilir (reset() ile). Katı değilse 3B baskı sorun çıkarır."""
    ms = _meshes(objects)
    lo, hi = _bounds(ms)
    parts = []
    for o in ms:
        bm = bmesh.new()
        bm.from_object(o, bpy.context.evaluated_depsgraph_get())
        bm.transform(o.matrix_world)
        # STL üçgenleri çoğu zaman paylaşılmayan köşelerle gelir (SolidWorks dahil): denetimden
        # önce çakışan köşeler birleştirilir (yalnızca bu kopyada; model değişmez).
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
        open_edges = sum(1 for e in bm.edges if not e.is_manifold)
        volume = abs(bm.calc_volume(signed=True)) if open_edges == 0 else None
        parts.append(
            {
                "ad": o.name,
                "ucgen": sum(len(f.verts) - 2 for f in bm.faces),
                "kati": open_edges == 0,
                "acik_kenar": open_edges,
                "hacim_mm3": round(volume, 2) if volume is not None else None,
            }
        )
        bm.free()
    size = hi - lo
    return {
        "boyut_mm": [round(size.x, 3), round(size.y, 3), round(size.z, 3)],
        "min_mm": [round(v, 3) for v in lo],
        "max_mm": [round(v, 3) for v in hi],
        "parca_sayisi": len(ms),
        "parcalar": parts,
    }


def _camera_and_light(ms):
    scene = bpy.context.scene
    lo, hi = _bounds(ms)
    center = (lo + hi) / 2
    diameter = max((hi - lo).length, 1.0)
    cam = bpy.data.objects.get("_cy_kamera")
    if cam is None:
        cam = bpy.data.objects.new("_cy_kamera", bpy.data.cameras.new("_cy_kamera"))
        scene.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = diameter * 1.15
    cam.data.clip_start = diameter * 0.01
    cam.data.clip_end = diameter * 20
    scene.camera = cam
    return cam, center, diameter


@_old_kwargs({"klasor": "folder", "ad": "name", "nesneler": "objects", "cozunurluk": "resolution"})
def preview(folder, name="model", objects=None, resolution=1024):
    """Workbench ile hızlı önizleme. Dönen liste: PNG yolları (Read aracıyla bakılır)."""
    os.makedirs(folder, exist_ok=True)
    scene = bpy.context.scene
    ms = _meshes(objects)
    if not ms:
        raise RuntimeError("Sahnede mesh yok")
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.show_cavity = True
    scene.display.shading.show_object_outline = True
    # Render arka planı sahnenin world rengidir (viewport ayarı değil): tüm görünümlerde açık gri.
    if scene.world is None:
        scene.world = bpy.data.worlds.new("_cy_dunya")
    scene.world.color = (0.94, 0.94, 0.95)
    scene.view_settings.view_transform = "Standard"
    scene.display.shading.single_color = (0.62, 0.66, 0.72)
    scene.display.shading.color_type = "SINGLE"
    scene.render.resolution_x = resolution
    scene.render.resolution_y = resolution
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    cam, center, diameter = _camera_and_light(ms)
    directions = {
        "izometrik": Vector((1, -1, 0.8)),
        "on": Vector((0, -1, 0)),
        "ust": Vector((0, -0.0001, 1)),
        "sag": Vector((1, 0, 0)),
    }
    paths = []
    for view, direction in directions.items():
        direction = direction.normalized()
        cam.location = center + direction * diameter * 3
        # Kameranın yerel Y ekseni yukarı bakar; üst görünümde dünya Y'si yukarıdır.
        cam.rotation_euler = (-direction).to_track_quat("-Z", "Y").to_euler()
        path = os.path.join(folder, f"{name}-{view}.png")
        scene.render.filepath = path
        bpy.ops.render.render(write_still=True)
        paths.append(path)
    return paths


@_old_kwargs({"yol": "path", "nesneler": "objects"})
def export_stl(path, objects=None):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in _meshes(objects):
        o.select_set(True)
    # Sahne birimi mm: STL'e mm olarak yazılır (dilimleyiciler mm bekler).
    bpy.ops.wm.stl_export(filepath=path, export_selected_objects=True, global_scale=1.0)
    return path


@_old_kwargs({"yol": "path"})
def export_glb(path):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB")
    return path


@_old_kwargs({"yol": "path"})
def save(path):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))
    return path


@_old_kwargs({"yol": "path"})
def import_model(path):
    ext = os.path.splitext(path)[1].lower()
    if ext == ".blend":
        bpy.ops.wm.open_mainfile(filepath=os.path.abspath(path))
    elif ext == ".stl":
        bpy.ops.wm.stl_import(filepath=path)
    elif ext == ".obj":
        bpy.ops.wm.obj_import(filepath=path)
    elif ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=path)
    elif ext == ".ply":
        bpy.ops.wm.ply_import(filepath=path)
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=path)
    else:
        raise RuntimeError(f"Desteklenmeyen biçim: {ext}")


@_old_kwargs({"veri": "data"})
def emit(data):
    """Sonucu tek satır JSON olarak yazar (komut çıktısında aranabilir)."""
    print("CAD_SONUC " + json.dumps(data, ensure_ascii=False))


# Eski Türkçe genel adlar (mevcut betikler ve istemler için geriye uyumluluk).
sifirla = reset
rapor = report
onizleme = preview
stl_disa = export_stl
glb_disa = export_glb
kaydet = save
ice_al = import_model
yazdir = emit
