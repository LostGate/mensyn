"""Pişmiş dokularda atlas adalarının kenarındaki dikiş izini giderir (Blender gerekmez).

Gürültü giderici ada kenarındaki dokuları dışarıdaki boş dokularla karıştırır; yakından bakınca
ada sınırı ince bir çizgi olarak görünür. Bu betik GLB'deki UV'lerden adaların kapladığı dokuları
bulur, kenarın birkaç doku içinden başlayarak değerleri içeriden dışarı yeniden yayar.

Kullanım: python dikis.py <klasör>   (claude-bot.glb, isik.png, ao.png aynı klasörde; üzerine yazar)
"""
import json, struct, sys, os
import numpy as np
from PIL import Image

FOLDER = sys.argv[1]
INNER, OUTER = 3, 20


def glb_uv_triangles(path):
    b = open(path, "rb").read()
    n = struct.unpack_from("<I", b, 12)[0]
    j = json.loads(b[20:20 + n])
    bin0 = 20 + n + 8
    def read_accessor(i):
        a = j["accessors"][i]; v = j["bufferViews"][a["bufferView"]]
        dtype = {5126: "<f4", 5123: "<u2", 5125: "<u4", 5121: "u1"}[a["componentType"]]
        width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        assert "byteStride" not in v or v["byteStride"] == np.dtype(dtype).itemsize * width
        start = bin0 + v.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.frombuffer(b, dtype, a["count"] * width, start).reshape(a["count"], width)
    for m in j["meshes"]:
        for p in m["primitives"]:
            if "TEXCOORD_0" not in p["attributes"]:
                continue
            uv = read_accessor(p["attributes"]["TEXCOORD_0"]).astype(np.float64)
            ix = read_accessor(p["indices"]).reshape(-1, 3).astype(np.int64)
            yield m["name"], uv[ix]


def island_mask(n):
    m = np.zeros((n, n), bool)
    for name, tris in glb_uv_triangles(os.path.join(FOLDER, "claude-bot.glb")):
        if name.startswith(("eye", "arc", "xx")):
            continue  # gözler pişmiş dokuyu kullanmaz
        for p in tris * n - 0.5:  # glTF: v yukarıdan aşağı = PNG satırı
            x0, y0 = np.maximum(np.floor(p.min(0)).astype(int), 0)
            x1, y1 = np.minimum(np.ceil(p.max(0)).astype(int), n - 1)
            if x1 < x0 or y1 < y0:
                continue
            X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
            a, b, c = p
            d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
            if abs(d) < 1e-12:
                continue
            w0 = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / d
            w1 = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / d
            m[y0:y1 + 1, x0:x1 + 1] |= (w0 >= 0) & (w1 >= 0) & (w0 + w1 <= 1)
    return m


def repair(L, m):
    e = m.copy()
    for _ in range(INNER):
        e = e & np.roll(e, 1, 0) & np.roll(e, -1, 0) & np.roll(e, 1, 1) & np.roll(e, -1, 1)
    out = L.copy(); out[~e] = 0
    f = e.copy()
    for _ in range(INNER + OUTER):
        top = np.zeros_like(out); count = np.zeros(f.shape)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dx or dy:
                    top += np.roll(np.roll(out, dy, 0), dx, 1)
                    count += np.roll(np.roll(f, dy, 0), dx, 1)
        fresh = (~f) & (count > 0)
        out[fresh] = top[fresh] / count[fresh][:, None]
        f |= fresh
    out[~f] = L[~f]
    return out


M = None
for name in ("isik", "ao"):
    path = os.path.join(FOLDER, name + ".png")
    im = Image.open(path).convert("RGB")
    a = np.asarray(im, np.float64)
    if M is None:
        M = island_mask(a.shape[0])
        print("ATLAS_DOLULUK", round(float(M.mean()), 3))
    y = repair(a, M)
    print(name, "değişen doku payı", round(float((np.abs(y - a).max(-1) > 2).mean()), 4), "en büyük fark", float(np.abs(y - a)[M].max()))
    Image.fromarray(np.clip(y + 0.5, 0, 255).astype(np.uint8)).save(path, optimize=True)
