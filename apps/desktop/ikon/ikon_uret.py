"""Mensyn logosu: uygulama simge seti üretici (2026-12-06, #184 M3 Açık halka).
Fikir: m'yi çizen iki ajan omuz omuza; koordinatör tepede, öteki ajanlar m'nin çevresinde nokta.
Renk canlı kil turuncusu #EF6535 (2026-12-08, önce #D97757); simgede kil zemin üstünde koyu işaret (#0E0E12, 6,2:1). Flat, gradyan yok.
Kaynak: bu klasördeki SVG'ler (ana çizim deliverables/mensyn-logo-v2/kaynak/final.py'den gelir):
  mensyn-ikon.svg (64 px ve üstü), mensyn-ikon-32/40/48.svg (kalın çizim, saplar tam piksele oturur), 16/20/24 px aşağıdaki PIXEL16/PIXEL24 ızgaraları.
Kullanım: python apps/desktop/ikon/ikon_uret.py   → simge dosyaları + marka/ altındaki SVG'lerin PDF ve PNG'leri
"""
import math, os, re
from PIL import Image, ImageDraw

BRAND, MARK = "#EF6535", "#0E0E12"  # simgede koyu işaret (6,2:1)
SS, CORNER = 4, 224  # süpersample, Windows 11 simge köşesi (1024'te ~%22)
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", ".."))
MARKA = os.path.join(HERE, "marka")

# 16 ve 24 px: kil zemin üstünde piksele oturtulmuş koyu işaret (x, y = sol üst piksel).
# Noktalar 2×2, m gövdesi 2 px çizgi; zeminle ve birbirleriyle aralarında en az 1 px. Ölçekli vektör bu boyda bulanıklaşır.
def _dot(x, y):
    return [(x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1)]

PIXEL16 = sorted(set(
    _dot(7, 2) + _dot(5, 5) + _dot(9, 5) + _dot(1, 6) + _dot(13, 6)        # koordinatör, iki baş, iki yan ajan
    + [(x, 8) for x in (3, 4, 6, 7, 10, 11)] + [(x, 9) for x in range(3, 13)]  # sol sap tepesi, çentik (x=5), sağa kayık kemer tepeleri
    + [(x, y) for y in range(10, 14) for x in (3, 4, 7, 8, 11, 12)]          # üç sap
))
PIXEL24 = sorted(set(
    _dot(11, 4) + _dot(8, 7) + _dot(14, 7) + _dot(2, 9) + _dot(20, 9)
    + [(x, 10) for x in (5, 6, 8, 9, 10, 14, 15, 16)] + [(x, 11) for x in range(5, 18)]  # sol sap tepesi, çentikler, yumuşak omuz
    + [(x, y) for y in range(12, 20) for x in (5, 6, 11, 12, 17, 18)]
))


# ---- SVG okuma (bu klasördeki SVG'ler yalnız <rect> ve <path> taşır)
def svg_shapes(svg):
    attrs = lambda tag: dict(re.findall(r'([\w-]+)="([^"]*)"', tag))
    root = attrs(re.search(r"<svg[^>]*>", svg).group(0))
    vb = [float(v) for v in root["viewBox"].split()]
    w, h = float(root.get("width", vb[2])), float(root.get("height", vb[3]))
    shapes = []
    for tag in re.findall(r"<(?:rect|path)\b[^>]*>", svg):
        a = attrs(tag)
        if tag.startswith("<rect"):
            shapes.append(("rect", a["fill"], tuple(float(a.get(k, 0)) for k in ("x", "y", "width", "height", "rx"))))
        else:
            shapes.append(("path", a["fill"], a["d"]))
    return w, h, vb, shapes


def path_segments(d):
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
            cur = start = (v[0], v[1])
            out.append(("M", cur))
            cmd = "L"  # SVG: M'den sonraki çiftler L sayılır
        elif cmd in "LHV":
            cur = (v[0], v[1]) if cmd == "L" else ((v[0], cur[1]) if cmd == "H" else (cur[0], v[0]))
            out.append(("L", cur))
        elif cmd == "Q":  # ikinci derece → kübik
            q, e = (v[0], v[1]), (v[2], v[3])
            c1 = (cur[0] + 2 / 3 * (q[0] - cur[0]), cur[1] + 2 / 3 * (q[1] - cur[1]))
            c2 = (e[0] + 2 / 3 * (q[0] - e[0]), e[1] + 2 / 3 * (q[1] - e[1]))
            out.append(("C", c1, c2, e))
            cur = e
        else:
            out.append(("C", (v[0], v[1]), (v[2], v[3]), (v[4], v[5])))
            cur = (v[4], v[5])
    return out


def rect_segments(x, y, w, h, r):
    r = min(r, w / 2, h / 2)
    if r <= 0:
        return [("M", (x, y)), ("L", (x + w, y)), ("L", (x + w, y + h)), ("L", (x, y + h)), ("Z",)]
    k = 0.5522847498 * r  # köşe çeyrek daireleri kübik Bézier
    return [("M", (x + r, y)), ("L", (x + w - r, y)), ("C", (x + w - r + k, y), (x + w, y + r - k), (x + w, y + r)),
            ("L", (x + w, y + h - r)), ("C", (x + w, y + h - r + k), (x + w - r + k, y + h), (x + w - r, y + h)),
            ("L", (x + r, y + h)), ("C", (x + r - k, y + h), (x, y + h - r + k), (x, y + h - r)),
            ("L", (x, y + r)), ("C", (x, y + r - k), (x + r - k, y), (x + r, y)), ("Z",)]


def svg_pdf(svg_path, width=None):
    """SVG → vektör PDF belgesi (pdfium; SVG ayrıştırıcısı gerekmez). width verilirse sayfa o genişlikte (pt)."""
    import pypdfium2 as pdfium
    import pypdfium2.raw as raw
    w, h, (vx, vy, vw, vh), shapes = svg_shapes(open(svg_path, encoding="utf-8").read())
    if width:
        w, h = width, width * vh / vw
    sx, sy = w / vw, h / vh
    pt = lambda p: ((p[0] - vx) * sx, h - (p[1] - vy) * sy)  # SVG aşağı, PDF yukarı büyür
    pdf = pdfium.PdfDocument.new()
    page = pdf.new_page(w, h)
    for kind, fill, data in shapes:
        segs = rect_segments(*data) if kind == "rect" else path_segments(data)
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
    return pdf, w, h


def render(svg_path, size):
    """SVG'yi size genişlikte saydam PNG'ye çizer (yükseklik orana göre)."""
    pdf, w, h = svg_pdf(svg_path, width=size)
    im = pdf[0].render(scale=1, fill_color=(0, 0, 0, 0)).to_pil().convert("RGBA")
    want = (size, math.ceil(h - 1e-6))
    if im.size != want:
        canvas = Image.new("RGBA", want, (0, 0, 0, 0))
        canvas.paste(im, (0, 0))
        im = canvas
    return im


def icon_px(size, grid=PIXEL16, n=16):
    """Piksele oturtulmuş çizim: 16 ve 24 px kendi ızgarası, 20 px'te 16'lık ızgara ortalanır."""
    im = Image.new("RGBA", (size * SS, size * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, size * SS - 1, size * SS - 1], radius=CORNER * size / 1024 * SS, fill=BRAND)
    o = (size - n) // 2
    for x, y in grid:
        d.rectangle([(x + o) * SS, (y + o) * SS, (x + o + 1) * SS - 1, (y + o + 1) * SS - 1], fill=MARK)
    return im.resize((size, size), Image.BOX)


def icon_layers():
    big = os.path.join(HERE, "mensyn-ikon.svg")
    def layer(b):
        if b <= 20:
            return icon_px(b)
        if b == 24:
            return icon_px(24, PIXEL24, 24)
        if b <= 48:  # kalın 32 px çizimi; saplar tam piksele oturacak ölçekte ayrı dosya
            return render(os.path.join(HERE, f"mensyn-ikon-{b}.svg"), b)
        return render(big, b)
    return {b: layer(b) for b in (16, 20, 24, 32, 40, 48, 64, 128, 256)}


def pixel_svg(grid, n):
    s = f'<svg xmlns="http://www.w3.org/2000/svg" width="{n}" height="{n}" viewBox="0 0 {n} {n}">'
    s += f'<rect x="0" y="0" width="{n}" height="{n}" rx="{CORNER * n / 1024:.2f}" fill="{BRAND}"/>'
    s += "".join(f'<rect x="{x}" y="{y}" width="1" height="1" fill="{MARK}"/>' for x, y in grid)
    return s + "</svg>\n"


def export_brand():
    """marka/*.svg → vektör PDF (en çok 800 pt geniş) + saydam PNG (16/32 px çizimler 8×, öbürleri 2048 px geniş)."""
    for name in sorted(os.listdir(MARKA)):
        if not name.endswith(".svg"):
            continue
        path = os.path.join(MARKA, name)
        w = svg_shapes(open(path, encoding="utf-8").read())[0]
        pdf, _, _ = svg_pdf(path, width=min(w, 800))
        pdf.save(path[:-4] + ".pdf")
        render(path, round(w * 8) if w <= 32 else 2048).save(path[:-4] + ".png")


def main():
    layers = icon_layers()
    ico = os.path.join(ROOT, "apps", "desktop", "workspace.ico")
    layers[256].save(ico, format="ICO", sizes=[(b, b) for b in layers], append_images=[layers[b] for b in layers if b != 256])
    layers[256].save(os.path.join(ROOT, "apps", "web", "src", "app", "favicon.ico"), format="ICO",
                     sizes=[(16, 16), (32, 32), (48, 48)], append_images=[layers[16], layers[32], layers[48]])
    for grid, n in ((PIXEL16, 16), (PIXEL24, 24)):
        open(os.path.join(HERE, f"mensyn-ikon-{n}.svg"), "w", encoding="utf-8").write(pixel_svg(grid, n))
    pub = os.path.join(ROOT, "apps", "web", "public")
    # telefon/PWA: köşesiz tam zemin (köşeyi işletim sistemi yuvarlar); işaret maskable güvenli alanın (%80) içinde
    square = os.path.join(HERE, "mensyn-ikon-kare.svg")
    render(square, 512).save(os.path.join(pub, "ikon-512.png"))
    render(square, 192).save(os.path.join(pub, "ikon-192.png"))
    render(square, 180).convert("RGB").save(os.path.join(pub, "apple-touch-icon.png"))
    # Android bildirim rozeti: sistem yalnız saydamlığı kullanır; zeminsiz beyaz işaret (kalın çizim)
    render(os.path.join(MARKA, "isaret-32px-beyaz.svg"), 96).save(os.path.join(pub, "bildirim-rozeti.png"))
    export_brand()
    render(os.path.join(HERE, "mensyn-ikon.svg"), 1024).save(os.path.join(MARKA, "simge-1024.png"))
    print("ico:", ico)


if __name__ == "__main__":
    main()
