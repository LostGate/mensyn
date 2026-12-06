# Ekip kartı karakteri v2: yumuşak silikon oyuncak. Yastık gibi bombeli yuvarlak kutular,
# ortak UV atlası, Cycles'ta yüzey altı saçılmalı ışık pişirme (ışık + AO + zemin gölgesi/yansıması).
# Oran kaynağı: referanslar\arayuz\claude-ajan-simgesi (gövde 12u×8u, kol 2u×2u, bacak 1u×2u, göz 1u×2u).
# Çalıştırma: cad calistir build.py -- <çıktı klasörü>; ardından python dikis.py <çıktı klasörü>
# (ada kenarındaki dikiş izini giderir), sonra dosyalar apps/web/public/yuz3b altına kopyalanır.
import bpy, bmesh, sys, os, math
import numpy as np
from mathutils import Vector, Matrix

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else os.path.dirname(__file__)
os.makedirs(OUT, exist_ok=True)
FAST = "--hizli" in sys.argv

U = 0.1
BODY_W, BODY_H, BODY_D = 12 * U, 8 * U, 7 * U
LEG_H = 2 * U
BODY_Z0 = LEG_H
BODY_R = 1.15 * U
BODY_BULGE = (0.16 * U, 0.26 * U, 0.14 * U)  # x (yan), y (ön/arka), z (üst/alt)
EYE_X, EYE_Z = 3.5 * U, BODY_Z0 + 5 * U
EMBED = 0.5 * U

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def axis_coords(h, r, n_round, n_flat):
    inner = h - r
    t = r * np.tan(np.linspace(0, math.pi / 4, n_round + 1))[1:]
    flat = np.linspace(-inner, inner, n_flat + 1)
    return np.concatenate([(-inner - t)[::-1], flat, inner + t])


def rbox(name, size, center, r, bulge=(0, 0, 0), n_round=5, n_flat=(8, 8, 8), origin=None):
    """Yuvarlak köşeli, yüzleri hafif bombeli kutu (yastık)."""
    half = np.array(size, float) / 2
    inner_h = half - r
    coords = [axis_coords(half[a], r, n_round, n_flat[a]) for a in range(3)]
    bm = bmesh.new()
    index = {}

    def vert(p):
        key = tuple(np.round(p, 6))
        v = index.get(key)
        if v is None:
            inner = np.clip(p, -inner_h, inner_h)
            d = p - inner
            d /= np.linalg.norm(d)
            base = inner.copy()
            for a in range(3):
                if abs(abs(p[a]) - half[a]) < 1e-9:
                    f = 1.0
                    for o in range(3):
                        if o != a:
                            f *= 1 - (inner[o] / inner_h[o]) ** 2
                    base[a] += math.copysign(bulge[a] * f, p[a])
            v = bm.verts.new(Vector(base + r * d) + Vector(center))
            index[key] = v
        return v

    for a in range(3):
        b, c = [o for o in range(3) if o != a]
        for s in (-1, 1):
            cb, cc = coords[b], coords[c]
            for i in range(len(cb) - 1):
                for j in range(len(cc) - 1):
                    quad = []
                    for (ii, jj) in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)):
                        p = np.zeros(3)
                        p[a] = s * half[a]
                        p[b] = cb[ii]
                        p[c] = cc[jj]
                        quad.append(vert(p))
                    try:
                        bm.faces.new(quad)
                    except ValueError:
                        pass
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    if origin is not None:
        o = Vector(origin)
        me.transform(Matrix.Translation(-o))
        ob.location = o
    for p in me.polygons:
        p.use_smooth = True
    return ob


# --- Gövde, kollar, bacaklar ---
body = rbox("body", (BODY_W, BODY_D, BODY_H), (0, 0, BODY_Z0 + BODY_H / 2), BODY_R, BODY_BULGE, 6, (12, 8, 8),
            origin=(0, 0, BODY_Z0))
parts = [body]
ARM_L, ARM_D, ARM_H = 2.1 * U, 3.6 * U, 2.3 * U
for sx, nm in ((-1, "armL"), (1, "armR")):
    cx = sx * (BODY_W / 2 + (ARM_L - EMBED) / 2)
    parts.append(rbox(nm, (ARM_L + EMBED, ARM_D, ARM_H), (cx, 0, BODY_Z0 + 3 * U), 0.62 * U,
                      (0.1 * U, 0.1 * U, 0.08 * U), 5, (4, 6, 4), origin=(sx * BODY_W / 2, 0, BODY_Z0 + 3 * U)))
LEG_W = 1.3 * U
for i, (x, y) in enumerate(((-4.4, -1.3), (-2.3, 1.3), (2.3, 1.3), (4.4, -1.3))):
    h = LEG_H + EMBED
    parts.append(rbox(f"leg{i}", (LEG_W, LEG_W, h), (x * U, y * U, h / 2), 0.42 * U, (0.04 * U, 0.04 * U, 0.05 * U),
                      4, (3, 3, 5), origin=(x * U, y * U, LEG_H)))

# --- Göz biçimleri (orijinde; motor yüze yerleştirir): dikdörtgen, mutlu yay, çarpı ---
def flatten(ob, k=0.5):
    ob.data.transform(Matrix.Diagonal((1, k, 1, 1)))


eye = rbox("eye", (1.2 * U, 0.9 * U, 2.2 * U), (0, 0, 0), 0.42 * U, (0, 0.05 * U, 0), 4, (2, 1, 4))
flatten(eye)
bars = []
for ang in (-1, 1):
    b = rbox("bar", (0.62 * U, 0.9 * U, 2.5 * U), (0, 0, 0), 0.29 * U, (0, 0, 0), 3, (1, 1, 4))
    b.data.transform(Matrix.Rotation(ang * math.radians(45), 4, 'Y'))
    bars.append(b)
for o in bpy.context.selected_objects:
    o.select_set(False)
for b in bars:
    b.select_set(True)
bpy.context.view_layer.objects.active = bars[0]
bpy.ops.object.join()
xx = bpy.context.view_layer.objects.active
xx.name = "xx"
flatten(xx)
cu = bpy.data.curves.new("arc", 'CURVE')
cu.dimensions = '3D'
sp = cu.splines.new('POLY')
N_ARC = 24
sp.points.add(N_ARC)
AR = 0.78 * U
for i in range(N_ARC + 1):
    a = math.radians(8 + (164 * i) / N_ARC)
    sp.points[i].co = (AR * math.cos(a), 0, AR * math.sin(a) - AR * 0.55, 1)
cu.bevel_depth = 0.3 * U
cu.bevel_resolution = 5
cu.use_fill_caps = True
arc_c = bpy.data.objects.new("arc", cu)
scene.collection.objects.link(arc_c)
for o in bpy.context.selected_objects:
    o.select_set(False)
arc_c.select_set(True)
bpy.context.view_layer.objects.active = arc_c
bpy.ops.object.convert(target='MESH')
arc = bpy.context.view_layer.objects.active
for p in arc.data.polygons:
    p.use_smooth = True
flatten(arc)
eyes = [eye, xx, arc]
for o in eyes:
    o.hide_render = True

# --- Kapalı geometri denetimi ---
for ob in parts:
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bad = sum(1 for e in bm.edges if len(e.link_faces) != 2)
    bm.free()
    print("KAPALI", ob.name, "açık kenar:", bad)

# --- UV: ortak atlas ---
def bbox_center(ob):
    pts = [ob.matrix_world @ Vector(c) for c in ob.bound_box]
    return sum(pts, Vector()) / 8


bpy.context.view_layer.update()
meta = [(ob.name, ob.location.copy(), bbox_center(ob)) for ob in parts]
for o in bpy.context.selected_objects:
    o.select_set(False)
for ob in parts:
    ob.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0, scale_to_bounds=False)
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.average_islands_scale()
bpy.ops.uv.pack_islands(margin=0.022, rotate=True)
bpy.ops.mesh.separate(type='LOOSE')
bpy.ops.object.mode_set(mode='OBJECT')
bpy.context.view_layer.update()
pieces = list(bpy.context.selected_objects)
assert len(pieces) == len(meta), (len(pieces), len(meta))
parts = []
for ob in pieces:
    c = bbox_center(ob)
    name, origin, _ = min(meta, key=lambda m: (m[2] - c).length)
    ob.name = name
    d = origin - ob.location
    ob.data.transform(Matrix.Translation(-d))
    ob.location = origin
    parts.append(ob)
assert len({o.name for o in parts}) == len(meta)
body = bpy.data.objects["body"]
for ob in parts:
    ob.data.name = ob.name
    for p in ob.data.polygons:
        p.use_smooth = True

# --- Dışa aktarım (malzemesiz) ---
for o in bpy.context.selected_objects:
    o.select_set(False)
for ob in parts + eyes:
    ob.data.materials.clear()
    ob.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, "claude-bot.glb"), export_format='GLB',
                          use_selection=True, export_apply=True, export_normals=True,
                          export_texcoords=True, export_materials='NONE', export_yup=True)

# --- Cycles: silikon malzeme + stüdyo ışıkları ---
N = 512 if FAST else 1024
scene.render.engine = 'CYCLES'
scene.cycles.samples = 96 if FAST else 768
scene.cycles.use_denoising = True
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX', 'CUDA'):
        try:
            prefs.compute_device_type = t
            prefs.get_devices()
            for d in prefs.devices:
                d.use = True
            scene.cycles.device = 'GPU'
            break
        except Exception:
            continue
except Exception as e:
    print("GPU yok", e)
world = bpy.data.worlds.new("w")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.008, 0.008, 0.008, 1)
scene.world = world


def srgb_lin(h):
    c = np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


SKIN = srgb_lin(0xc96b4f)
light_img = bpy.data.images.new("isik", N, N, alpha=False, float_buffer=True)
mat = bpy.data.materials.new("silikon")
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes["Principled BSDF"]
bsdf.inputs["Base Color"].default_value = (*SKIN, 1)
bsdf.inputs["Roughness"].default_value = 0.5
bsdf.inputs["Subsurface Weight"].default_value = 1.0
bsdf.inputs["Subsurface Radius"].default_value = (1.0, 0.36, 0.2)
bsdf.inputs["Subsurface Scale"].default_value = 0.085
tex = nt.nodes.new("ShaderNodeTexImage")
tex.image = light_img
nt.nodes.active = tex
for ob in parts:
    ob.data.materials.append(mat)


def area(name, loc, power, size, color=(1, 1, 1), target=(0, 0, 0.6)):
    l = bpy.data.lights.new(name, 'AREA')
    l.shape = 'DISK'
    l.size = size
    l.energy = power
    l.color = color
    ob = bpy.data.objects.new(name, l)
    ob.location = loc
    d = Vector(target) - Vector(loc)
    ob.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(ob)
    return ob


# Blender: ön = -Y, yukarı = +Z, bakanın solu = -X
area("anahtar", (-1.9, -1.5, 2.3), 460, 1.5, (1.0, 0.97, 0.93))
area("dolgu", (2.4, -2.6, 0.7), 16, 2.4, (0.9, 0.94, 1.0))
area("kenarSag", (1.9, 2.3, 2.1), 520, 1.2, (1.0, 0.96, 0.92))
area("kenarSol", (-2.3, 2.0, 1.2), 210, 1.0, (1.0, 0.9, 0.8))
area("ust", (0.2, 0.3, 3.2), 30, 2.2)

# zemin (pişirmede sekme ışığı verir; kendi gölge/yansıma haritası ayrıca pişer)
FLOOR_W, FLOOR_D = 3.2, 2.4
bpy.ops.mesh.primitive_plane_add(size=1)
floor = bpy.context.view_layer.objects.active
floor.name = "floor"
floor.scale = (FLOOR_W, FLOOR_D, 1)
bpy.ops.object.transform_apply(scale=True)
fmat = bpy.data.materials.new("zemin")
fmat.use_nodes = True
fb = fmat.node_tree.nodes["Principled BSDF"]
fb.inputs["Base Color"].default_value = (0.42, 0.4, 0.38, 1)
fb.inputs["Roughness"].default_value = 0.6
floor_img = bpy.data.images.new("zemin", 512, 512, alpha=False, float_buffer=True)
ftex = fmat.node_tree.nodes.new("ShaderNodeTexImage")
ftex.image = floor_img
fmat.node_tree.nodes.active = ftex
floor.data.materials.append(fmat)

bk = scene.render.bake
for k, v in (("use_pass_direct", True), ("use_pass_indirect", True), ("use_pass_diffuse", True),
             ("use_pass_glossy", False), ("use_pass_transmission", True), ("use_pass_emit", False)):
    if hasattr(bk, k):
        setattr(bk, k, v)
print("BAKE_PROPS", [p for p in dir(bk) if p.startswith("use_pass")])
bk.margin = 16


def select_only(obs, active):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active


def pixels(img):
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)[..., :3].astype(np.float64)


def enc(lin):
    lin = np.clip(lin, 0, 1)
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055)


def save8(name, rgb, alpha=None):
    h, w = rgb.shape[:2]
    img = bpy.data.images.new(name + "_8", w, h, alpha=alpha is not None)
    img.colorspace_settings.name = 'Non-Color'
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = np.clip(rgb, 0, 1)
    if alpha is not None:
        px[..., 3] = np.clip(alpha, 0, 1)
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = os.path.join(OUT, name + ".png")
    img.file_format = 'PNG'
    img.save()


# 1) Işık: dağınık + yüzey altı saçılma (parlama canlı çizimde eklenir)
select_only(parts, body)
bpy.ops.object.bake(type='COMBINED', use_clear=True, margin=16)
L = pixels(light_img)
lum = L @ np.array([0.2126, 0.7152, 0.0722])
light_scale = 0.82 / np.percentile(lum[lum > 1e-4], 99.5)
print("ISIK_OLCEK", light_scale, "p50", np.percentile(lum[lum > 1e-4], 50) * light_scale)
L *= light_scale
# gövdeye gömülü yüzler kapkara çıkar; kol kalkınca görünmesin diye koyu doygun taban
floor_tint = SKIN * np.array([0.085, 0.05, 0.04]) / SKIN.max()
L = np.maximum(L, floor_tint)
save8("isik", enc(L))

# 2) AO (parlama perdelemesi için)
ao_img = bpy.data.images.new("ao", N, N, alpha=False, float_buffer=True)
tex.image = ao_img
scene.cycles.samples = 64 if FAST else 256
select_only(parts, body)
bpy.ops.object.bake(type='AO', use_clear=True, margin=16)
save8("ao", pixels(ao_img))

# 3) Zemin: karakterli / karaktersiz → gölge oranı + renk yansıması
scene.cycles.samples = 96 if FAST else 512
select_only([floor], floor)
bpy.ops.object.bake(type='COMBINED', use_clear=True, margin=0)
with_body = pixels(floor_img)
for ob in parts:
    ob.hide_render = True
bpy.ops.object.bake(type='COMBINED', use_clear=True, margin=0)
empty_floor = pixels(floor_img)
for ob in parts:
    ob.hide_render = False
w = np.array([0.2126, 0.7152, 0.0722])
ratio = np.clip((with_body @ w) / np.maximum(empty_floor @ w, 1e-5), 0, 1.5)
shadow = np.clip(1 - ratio, 0, 1)
# renk yansıması: gölgenin gri karşılığından sıcak sapma
# renk yansıması: karakter varken zeminin renk tonundaki sıcak kayma (parlaklıktan bağımsız)
kd = with_body / np.maximum((with_body @ w)[..., None], 1e-5)
kb = empty_floor / np.maximum((empty_floor @ w)[..., None], 1e-5)
tint = np.clip(kd - kb, 0, None) * np.clip(ratio, 0, 1)[..., None]
print("ZEMIN golge max", shadow.max(), "sapma max", tint.max())
# kenarlara doğru söner: zemin düzleminin sınırı görünmez
yy, xx_ = np.mgrid[0:shadow.shape[0], 0:shadow.shape[1]]
rr = np.hypot((xx_ / shadow.shape[1] - 0.5) * 2, (yy / shadow.shape[0] - 0.5) * 2)
falloff = np.clip((1 - rr) / 0.45, 0, 1) ** 1.5
save8("zemin", enc(np.clip(tint * 2.5, 0, 1) * falloff[..., None]), shadow * falloff)

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "claude-bot.blend"))

# --- Silikon ayrıntı dokuları (döşenebilir) ---
M = 512


def band(f0, bw, seed):
    rng = np.random.default_rng(seed)
    f = np.fft.fft2(rng.standard_normal((M, M)))
    fx = np.fft.fftfreq(M) * M
    r = np.hypot(*np.meshgrid(fx, fx))
    g = np.fft.ifft2(f * np.exp(-((r - f0) / bw) ** 2)).real
    return g / g.std()


def normal_from(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.stack([-dx, -dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def gray(a, lo, hi):
    a = (a - a.min()) / (a.max() - a.min())
    return np.repeat((lo + a * (hi - lo))[..., None], 3, -1)


h = band(150, 45, 5) * 0.5 + band(18, 9, 6) * 0.25
save8("normal", normal_from(h, 0.22))
save8("puruz", gray(band(10, 6, 7), 0.5, 0.66))

# göz yerleşimi için ön yüz derinliği
ix, iz = BODY_W / 2 - BODY_R, BODY_H / 2 - BODY_R
f = (1 - (EYE_X / ix) ** 2) * (1 - ((EYE_Z - BODY_Z0 - BODY_H / 2) / iz) ** 2)
print("GOZ", {"x": EYE_X, "y": EYE_Z, "z_on": BODY_D / 2 + BODY_BULGE[1] * f, "zemin": [FLOOR_W, FLOOR_D]})
print("CAD_SONUC", {o.name: len(o.data.polygons) for o in parts + eyes})
