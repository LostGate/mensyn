"""Mensyn logosu ve simge seti üretici (2026-12-10: eski Workspace işaretine dönüş, yazı "Mensyn").
Fikir: koordinatörün çevresinde altı çalışan. Ortada kil turuncusu daire (koordinatör), çevresinde
sivri tepeli altıgen düzende altı krem nokta (altı çalışan). Flat, gradyan yok.
İşaret geometrisi ve renkleri 2026-10-22 Workspace işaretiyle aynı (2fae8f49~1); yalnız yazı değişti.
Renkler uygulamanın koyu paletinden (apps/web/src/app/globals.css .dark): zemin #151515, krem #f0efec, kil #da7250.
Her boyut aynı geometriden: 1024 ana çizim, 24–48 px için kalın küçük çizim, 16–20 px için piksele oturtulmuş çizim.
Kullanım: python apps/desktop/ikon/ikon_uret.py   → simge dosyaları + marka/ altındaki logo seti + README logoları
"""
import math, os, re, shutil
from PIL import Image, ImageDraw

BACKGROUND, CREAM, CLAY = "#151515", "#f0efec", "#da7250"  # .dark --background, --foreground, --brand
DARK_TEXT, CLAY_STRONG = "#141413", "#c35834"  # açık zeminde: --foreground (açık), --brand-strong
EDGE = (255, 255, 255, 34)  # koyu görev çubuğunda simgeyi ayıran ince açık kenar
SS, N, CORNER = 4, 1024, 224  # süpersample, tuval, Windows 11 simge köşesi (~%22)
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
BRAND = os.path.join(HERE, "marka")
WORDMARK = "Mensyn"

# (merkez yarıçapı, nokta yarıçapı, halka yarıçapı) 1024 birimde
MAIN = (108, 66, 284)
SMALL = (124, 80, 296)  # 24–48 px: boşluklar en az 2 piksel kalsın


def mark(sizes=MAIN, cx=512, cy=512, scale=1.0, cream=CREAM, clay=CLAY):
    """İşaretin daireleri: [(cx, cy, r, renk)]; ilk eleman koordinatör."""
    rm, rn, R = (v * scale for v in sizes)
    out = [(cx, cy, rm, clay)]
    for k in range(6):
        a = math.radians(-90 + 60 * k)  # tepeden başlayarak: sivri tepeli altıgen
        out.append((cx + R * math.cos(a), cy + R * math.sin(a), rn, cream))
    return out


# 16 px: her nokta 2×2 piksele, merkez 4×4 piksele oturur (piksel koordinatı, sol üst köşe).
# Aynı ızgara: apps/web/src/components/workspace-mark.tsx ve mensyn-mark.tsx (px=16).
PIXEL16 = {"merkez": (6, 6, 4), "noktalar": [(7, 2), (11, 5), (11, 9), (7, 12), (3, 9), (3, 5)], "nokta": 2}


def f(v):
    return f"{v:.2f}".rstrip("0").rstrip(".")


def svg_circles(circles):
    return "".join(f'<circle cx="{f(x)}" cy="{f(y)}" r="{f(r)}" fill="{c}"/>' for x, y, r, c in circles)


def icon_svg(sizes=MAIN, square=False):
    corner = 0 if square else CORNER
    s = f'<svg xmlns="http://www.w3.org/2000/svg" width="{N}" height="{N}" viewBox="0 0 {N} {N}">'
    s += f'<rect width="{N}" height="{N}" rx="{corner}" fill="{BACKGROUND}"/>'
    if not square:
        s += f'<rect x="4" y="4" width="{N - 8}" height="{N - 8}" rx="{CORNER - 4}" fill="none" stroke="#ffffff" stroke-opacity="0.13" stroke-width="8"/>'
    return s + svg_circles(mark(sizes)) + "</svg>\n"


def add_edge(im, size):
    """Her boyutta tam bir piksellik kenar (çizimle birlikte küçülüp silinmesin diye son boyutta çizilir)."""
    overlay = Image.new("RGBA", (size * SS, size * SS), (0, 0, 0, 0))
    k = SS * max(1, round(size / 128))
    ImageDraw.Draw(overlay).rounded_rectangle([0, 0, size * SS - 1, size * SS - 1], radius=CORNER * size / N * SS, outline=EDGE, width=k)
    return Image.alpha_composite(im, overlay.resize((size, size), Image.LANCZOS))


def icon_png(size, sizes=MAIN, square=False):
    im = Image.new("RGBA", (N * SS, N * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, N * SS - 1, N * SS - 1], radius=(0 if square else CORNER) * SS, fill=BACKGROUND)
    for x, y, r, c in mark(sizes):
        d.ellipse([(x - r) * SS, (y - r) * SS, (x + r) * SS, (y + r) * SS], fill=c)
    im = im.resize((size, size), Image.LANCZOS)
    return im if square else add_edge(im, size)


def icon16(size=16):
    """16–20 px: piksele oturtulmuş çizim (20 px'te 16'lık ızgara ortalanır)."""
    im = Image.new("RGBA", (size * SS, size * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, size * SS - 1, size * SS - 1], radius=CORNER * size / N * SS, fill=BACKGROUND)
    o = (size - 16) // 2
    x, y, w = PIXEL16["merkez"]
    d.ellipse([(x + o) * SS, (y + o) * SS, (x + o + w) * SS - 1, (y + o + w) * SS - 1], fill=CLAY)
    n = PIXEL16["nokta"]
    for x, y in PIXEL16["noktalar"]:
        # 2 px nokta: köşeleri hafif yuvarlatılmış kare, daireden daha net okunur
        d.rounded_rectangle([(x + o) * SS, (y + o) * SS, (x + o + n) * SS - 1, (y + o + n) * SS - 1], radius=SS * 0.6, fill=CREAM)
    return add_edge(im.resize((size, size), Image.LANCZOS), size)


def notification_badge(size):
    """Android bildirim rozeti: sistem yalnız saydamlığı kullanır; zeminsiz beyaz işaret (kalın çizim)."""
    im = Image.new("RGBA", (N * SS, N * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for x, y, r, _ in mark(SMALL, scale=1.2):
        d.ellipse([(x - r) * SS, (y - r) * SS, (x + r) * SS, (y + r) * SS], fill="#ffffff")
    return im.resize((size, size), Image.LANCZOS)


def icon_layers():
    return {b: icon16(b) if b <= 20 else icon_png(b, SMALL if b <= 48 else MAIN) for b in (16, 20, 24, 32, 40, 48, 64, 128, 256)}


# ---- logo seti (zeminsiz işaret + yatay/dikey yazı logosu)
def gpos_kerning(font):
    """GPOS çift ayarları (PairPos biçim 1 ve 2) → {(sol glif, sağ glif): x ayarı}. Değişken font önce örneklenir."""
    out = {}
    if "GPOS" not in font:
        return out
    gpos = font["GPOS"].table
    for lookup in gpos.LookupList.Lookup:
        subs = lookup.SubTable
        if lookup.LookupType == 9:  # uzantı
            subs = [s.ExtSubTable for s in subs]
        for st in subs:
            if getattr(st, "LookupType", 2) != 2 and lookup.LookupType not in (2, 9):
                continue
            if not hasattr(st, "Format") or not hasattr(st, "Coverage"):
                continue
            cov = st.Coverage.glyphs
            if st.Format == 1:
                for g1, ps in zip(cov, st.PairSet):
                    for r in ps.PairValueRecord:
                        v = getattr(r.Value1, "XAdvance", 0) if r.Value1 else 0
                        out.setdefault((g1, r.SecondGlyph), v)
            elif st.Format == 2:
                c1, c2 = st.ClassDef1.classDefs, st.ClassDef2.classDefs
                for g1 in cov:
                    rec = st.Class1Record[c1.get(g1, 0)]
                    for g2 in font.getGlyphOrder():
                        v = rec.Class2Record[c2.get(g2, 0)].Value1
                        x = getattr(v, "XAdvance", 0) if v else 0
                        if x:
                            out.setdefault((g1, g2), x)
    return out


_FONT = {}


def font600(weight=600):
    if weight not in _FONT:
        from fontTools.ttLib import TTFont
        from fontTools.varLib.instancer import instantiateVariableFont
        _FONT[weight] = instantiateVariableFont(TTFont(os.path.join(HERE, "Geist-Variable.woff2")), {"wght": weight})
    return _FONT[weight]


# Geist'in kendi kerning'i (GPOS) üstüne optik düzeltme (em'in binde biri): GPOS s-y ve y-n'yi büyük boyda fazla
# sıkıyor (y'nin kolu s'nin ucuna değecek gibi), biraz açılır; M-e azıcık sıkılır. 2048 px'te gözle ayarlandı.
OPTICAL = {("M", "e"): -4, ("e", "n"): 0, ("n", "s"): 0, ("s", "y"): 6, ("y", "n"): 6}


def text_path(text=WORDMARK, weight=600, cap_height=100.0):
    """Geist (OFL 1.1) glifleri SVG yolu olarak: yazı tipi gömülmez, her yerde aynı görünür."""
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.pens.transformPen import TransformPen

    font = font600(weight)
    gs, cmap, hmtx = font.getGlyphSet(), font.getBestCmap(), font["hmtx"]
    upm, cap = font["head"].unitsPerEm, font["OS/2"].sCapHeight
    kern = gpos_kerning(font)
    k = cap_height / cap  # boy = büyük harf yüksekliği
    tracking = -0.012 * upm  # büyük boyda harfler biraz sıkılır (eski Workspace yazısıyla aynı)
    x, parts = 0.0, []
    for i, ch in enumerate(text):
        g = cmap[ord(ch)]
        pen = SVGPathPen(gs)
        gs[g].draw(TransformPen(pen, (k, 0, 0, -k, x * k, cap * k)))
        parts.append(pen.getCommands())
        x += hmtx[g][0] + tracking
        if i + 1 < len(text):
            x += kern.get((g, cmap[ord(text[i + 1])]), 0) + OPTICAL.get((ch, text[i + 1]), 0) * upm / 1000
    # derinlik: y'nin kuyruğu taban çizgisinin altına iner (dikey logoda yer ayrılır)
    from fontTools.pens.boundsPen import BoundsPen
    lows = []
    for c in text:
        bp = BoundsPen(gs)
        gs[cmap[ord(c)]].draw(bp)
        lows.append(bp.bounds[1] if bp.bounds else 0)
    return " ".join(parts), (x - tracking) * k, max(0, -min(lows)) * k


def write(name, s):
    open(os.path.join(BRAND, name), "w", encoding="utf-8", newline="\n").write(s + "</svg>\n")


def mark_svg(cream, clay, name):
    """Zeminsiz işaret; çevresinde bir nokta yarıçapı kadar koruma boşluğu."""
    m, p = MAIN[1] + MAIN[2], MAIN[1]
    v = 2 * (m + p)
    s = f'<svg xmlns="http://www.w3.org/2000/svg" width="{f(v)}" height="{f(v)}" viewBox="{f(512 - m - p)} {f(512 - m - p)} {f(v)} {f(v)}">'
    write(name, s + svg_circles(mark(cream=cream, clay=clay)))


def rrect_d(x, y, w, h, r):
    """Köşesi yuvarlatılmış dikdörtgen yolu (mutlak M L C Z)."""
    k = 0.5522847498 * r
    return (f"M{f(x + r)} {f(y)}L{f(x + w - r)} {f(y)}C{f(x + w - r + k)} {f(y)} {f(x + w)} {f(y + r - k)} {f(x + w)} {f(y + r)}"
            f"L{f(x + w)} {f(y + h - r)}C{f(x + w)} {f(y + h - r + k)} {f(x + w - r + k)} {f(y + h)} {f(x + w - r)} {f(y + h)}"
            f"L{f(x + r)} {f(y + h)}C{f(x + r - k)} {f(y + h)} {f(x)} {f(y + h - r + k)} {f(x)} {f(y + h - r)}"
            f"L{f(x)} {f(y + r)}C{f(x)} {f(y + r - k)} {f(x + r - k)} {f(y)} {f(x + r)} {f(y)}Z")


def mark16_svg(cream, clay, name, tile=False):
    """16 px işaret, piksel ızgarası (PIXEL16): noktalar 2×2, merkez 4×4. `tile`: koyu simge karosuyla."""
    s = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">'
    if tile:
        s += f'<path fill="{BACKGROUND}" d="{rrect_d(0, 0, 16, 16, CORNER * 16 / N)}"/>'
    x, y, w = PIXEL16["merkez"]
    s += f'<circle cx="{f(x + w / 2)}" cy="{f(y + w / 2)}" r="{f(w / 2)}" fill="{clay}"/>'
    n = PIXEL16["nokta"]
    s += "".join(f'<path fill="{cream}" d="{rrect_d(x, y, n, n, 0.6)}"/>' for x, y in PIXEL16["noktalar"])
    write(name, s)


def horizontal_svg(cream, clay, text_color, name):
    """Yatay logo: işaretin dış çapı büyük harfin 2 katı, işaret–yazı aralığı bir nokta çapının 1,35 katı."""
    cap = 100.0
    m = MAIN[1] + MAIN[2]
    scale = cap / m
    r_outer = m * scale
    path, width, _ = text_path(cap_height=cap)
    pad = MAIN[1] * scale * 2  # koruma boşluğu: bir nokta çapı
    gap = 2 * MAIN[1] * scale * 1.35
    W = pad + 2 * r_outer + gap + width + pad
    H = pad + 2 * r_outer + pad
    cy = H / 2
    s = f'<svg xmlns="http://www.w3.org/2000/svg" width="{f(W)}" height="{f(H)}" viewBox="0 0 {f(W)} {f(H)}">'
    s += svg_circles(mark(cx=pad + r_outer, cy=cy, scale=scale, cream=cream, clay=clay))
    s += f'<path transform="translate({f(pad + 2 * r_outer + gap)} {f(cy - cap / 2)})" fill="{text_color}" d="{path}"/>'
    write(name, s)


def vertical_svg(cream, clay, text_color, name):
    """Dikey logo: işaret üstte (dış çap büyük harfin 3 katı), yazı altta, aralık bir nokta çapının 1,2 katı."""
    cap = 100.0
    m = MAIN[1] + MAIN[2]
    scale = 1.5 * cap / m
    r_outer = m * scale
    path, width, descent = text_path(cap_height=cap)
    pad = MAIN[1] * scale * 2
    gap = 2 * MAIN[1] * scale * 1.2
    W = pad + max(width, 2 * r_outer) + pad
    H = pad + 2 * r_outer + gap + cap + descent + pad * 0.75
    s = f'<svg xmlns="http://www.w3.org/2000/svg" width="{f(W)}" height="{f(H)}" viewBox="0 0 {f(W)} {f(H)}">'
    s += svg_circles(mark(cx=W / 2, cy=pad + r_outer, scale=scale, cream=cream, clay=clay))
    s += f'<path transform="translate({f((W - width) / 2)} {f(pad + 2 * r_outer + gap)})" fill="{text_color}" d="{path}"/>'
    write(name, s)


def svg_shapes(svg):
    """Bu dosyanın yazdığı SVG'leri okur (yalnız circle ve path; path'te isteğe bağlı translate)."""
    attrs = lambda tag: dict(re.findall(r'([\w-]+)="([^"]*)"', tag))
    root = attrs(re.search(r"<svg[^>]*>", svg).group(0))
    vb = [float(v) for v in root["viewBox"].split()]
    shapes = []
    for tag in re.findall(r"<(?:circle|path)\b[^>]*>", svg):
        a = attrs(tag)
        if tag.startswith("<circle"):
            shapes.append(("circle", a["fill"], (float(a["cx"]), float(a["cy"]), float(a["r"]))))
        else:
            tx, ty = (float(v) for v in re.match(r"translate\(([-\d.e]+) ([-\d.e]+)\)", a.get("transform", "translate(0 0)")).groups())
            shapes.append(("path", a["fill"], (tx, ty, a["d"])))
    return float(root["width"]), float(root["height"]), vb, shapes


def path_segments(d, tx=0.0, ty=0.0):
    """SVGPathPen çıktısı (mutlak M L H V Q C Z, tekrarlanan komut harfi atlanabilir) → kübik parçalar."""
    tokens = re.findall(r"[MLHVQCZ]|-?\d*\.?\d+(?:e[-+]?\d+)?", d)
    out, i, cmd, cur, start = [], 0, None, (0.0, 0.0), (0.0, 0.0)
    while i < len(tokens):
        if tokens[i].isalpha():
            cmd = tokens[i]
            i += 1
            if cmd == "Z":
                out.append(("Z",))
                cur = start
                continue
        n = {"M": 2, "L": 2, "H": 1, "V": 1, "Q": 4, "C": 6}[cmd]
        v = [float(t) for t in tokens[i:i + n]]
        i += n
        if cmd == "M":
            cur = start = (v[0] + tx, v[1] + ty)
            out.append(("M", cur))
            cmd = "L"  # SVG: M'den sonraki çiftler L sayılır
        elif cmd in "LHV":
            cur = (v[0] + tx, v[1] + ty) if cmd == "L" else ((v[0] + tx, cur[1]) if cmd == "H" else (cur[0], v[0] + ty))
            out.append(("L", cur))
        elif cmd == "Q":  # ikinci derece → kübik
            q, e = (v[0] + tx, v[1] + ty), (v[2] + tx, v[3] + ty)
            c1 = (cur[0] + 2 / 3 * (q[0] - cur[0]), cur[1] + 2 / 3 * (q[1] - cur[1]))
            c2 = (e[0] + 2 / 3 * (q[0] - e[0]), e[1] + 2 / 3 * (q[1] - e[1]))
            out.append(("C", c1, c2, e))
            cur = e
        else:
            c1, c2, e = (v[0] + tx, v[1] + ty), (v[2] + tx, v[3] + ty), (v[4] + tx, v[5] + ty)
            out.append(("C", c1, c2, e))
            cur = e
    return out


def circle_segments(cx, cy, r):
    k = 0.5522847498 * r  # dört kübik Bézier ile daire
    return [("M", (cx + r, cy)),
            ("C", (cx + r, cy + k), (cx + k, cy + r), (cx, cy + r)),
            ("C", (cx - k, cy + r), (cx - r, cy + k), (cx - r, cy)),
            ("C", (cx - r, cy - k), (cx - k, cy - r), (cx, cy - r)),
            ("C", (cx + k, cy - r), (cx + r, cy - k), (cx + r, cy)), ("Z",)]


def svg_to_pdf(svg_path, pdf_path, width=None):
    """Vektör PDF'i pdfium ile doğrudan yazar (SVG ayrıştırıcısı gerekmez). `width`: sayfa genişliği (pt)."""
    import pypdfium2 as pdfium
    import pypdfium2.raw as raw
    w, h, (vx, vy, vw, vh), shapes = svg_shapes(open(svg_path, encoding="utf-8").read())
    if width:
        w, h = width, h * width / w
    sx, sy = w / vw, h / vh
    pt = lambda p: ((p[0] - vx) * sx, h - (p[1] - vy) * sy)  # SVG aşağı, PDF yukarı büyür
    pdf = pdfium.PdfDocument.new()
    page = pdf.new_page(w, h)
    for kind, fill, data in shapes:
        segs = circle_segments(*data) if kind == "circle" else path_segments(data[2], data[0], data[1])
        obj = None
        for s in segs:
            if s[0] == "M":
                x, y = pt(s[1])
                if obj is None:
                    obj = raw.FPDFPageObj_CreateNewPath(x, y)
                else:
                    raw.FPDFPath_MoveTo(obj, x, y)
            elif s[0] == "L":
                raw.FPDFPath_LineTo(obj, *pt(s[1]))
            elif s[0] == "C":
                raw.FPDFPath_BezierTo(obj, *pt(s[1]), *pt(s[2]), *pt(s[3]))
            else:
                raw.FPDFPath_Close(obj)
        rgb = [int(fill[i:i + 2], 16) for i in (1, 3, 5)]
        raw.FPDFPageObj_SetFillColor(obj, *rgb, 255)
        raw.FPDFPath_SetDrawMode(obj, raw.FPDF_FILLMODE_WINDING, False)
        raw.FPDFPage_InsertObject(page.raw, obj)
    page.gen_content()
    pdf.save(pdf_path)
    return w, h


def export_brand():
    """Her marka SVG'sinden vektör PDF ve saydam PNG: 16 px çizimler 8× (64→128 px, keskin), öbürleri 2048 px geniş."""
    import pypdfium2 as pdfium
    for name in sorted(os.listdir(BRAND)):
        if not name.endswith(".svg"):
            continue
        path = os.path.join(BRAND, name)
        w0 = svg_shapes(open(path, encoding="utf-8").read())[0]
        w, h = svg_to_pdf(path, path[:-4] + ".pdf", width=None if w0 <= 32 else min(w0, 800))
        scale = 8 if w0 <= 32 else 2048 / w
        im = pdfium.PdfDocument(path[:-4] + ".pdf")[0].render(scale=scale, fill_color=(0, 0, 0, 0)).to_pil().convert("RGBA")
        im.save(path[:-4] + ".png")


def main():
    # eski çıktılar (başka adlarla) kalmasın: marka/ her seferinde baştan yazılır
    shutil.rmtree(BRAND, ignore_errors=True)
    os.makedirs(BRAND)
    layers = icon_layers()
    ico = os.path.join(ROOT, "apps", "desktop", "workspace.ico")
    layers[256].save(ico, format="ICO", sizes=[(b, b) for b in layers], append_images=[layers[b] for b in layers if b != 256])
    layers[256].save(os.path.join(ROOT, "apps", "web", "src", "app", "favicon.ico"), format="ICO",
                     sizes=[(16, 16), (32, 32), (48, 48)], append_images=[layers[16], layers[32], layers[48]])
    # simge kaynağı (yükleyici görselleri de bunu kullanır: scripts/installer/art.mjs)
    open(os.path.join(HERE, "mensyn-ikon.svg"), "w", encoding="utf-8", newline="\n").write(icon_svg())
    open(os.path.join(HERE, "mensyn-ikon-kucuk.svg"), "w", encoding="utf-8", newline="\n").write(icon_svg(SMALL))
    pub = os.path.join(ROOT, "apps", "web", "public")
    # telefon/PWA: köşesiz tam zemin (köşeyi işletim sistemi yuvarlar); işaret maskable güvenli alanın (%80) içinde
    icon_png(512, square=True).save(os.path.join(pub, "ikon-512.png"))
    icon_png(192, square=True).save(os.path.join(pub, "ikon-192.png"))
    icon_png(180, square=True).convert("RGB").save(os.path.join(pub, "apple-touch-icon.png"))
    notification_badge(96).save(os.path.join(pub, "bildirim-rozeti.png"))
    variants = [  # (ad eki, nokta, koordinatör, yazı)
        ("koyu-zemin", CREAM, CLAY, CREAM),
        ("acik-zemin", DARK_TEXT, CLAY_STRONG, DARK_TEXT),
        ("tek-renk-siyah", "#000000", "#000000", "#000000"),
        ("tek-renk-beyaz", "#ffffff", "#ffffff", "#ffffff"),
    ]
    for suffix, cream, clay, text in variants:
        mark_svg(cream, clay, f"isaret-{suffix}.svg")
        mark16_svg(cream, clay, f"isaret-16px-{suffix}.svg")
        horizontal_svg(cream, clay, text, f"yatay-{suffix}.svg")
        vertical_svg(cream, clay, text, f"dikey-{suffix}.svg")
    mark16_svg(CREAM, CLAY, "isaret-16px-simge.svg", tile=True)
    export_brand()
    icon_png(1024).save(os.path.join(BRAND, "simge-1024.png"))
    for b in (16, 32):
        layers[b].save(os.path.join(BRAND, f"simge-{b}.png"))
    # README: koyu temada krem, açık temada mürekkep yazılı yatay logo
    docs = os.path.join(ROOT, "docs", "images")
    shutil.copyfile(os.path.join(BRAND, "yatay-koyu-zemin.svg"), os.path.join(docs, "mensyn-logo-dark.svg"))
    shutil.copyfile(os.path.join(BRAND, "yatay-acik-zemin.svg"), os.path.join(docs, "mensyn-logo-light.svg"))
    print("ico:", ico)


if __name__ == "__main__":
    main()
