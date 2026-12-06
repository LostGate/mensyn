"""Workspace rapor yapı taşları: koyu gri tema, içerik başına seçilen grafik ve düzen.

Kullanım:
    import sys; sys.path.insert(0, r"<kök>\\sistem\\packages\\belge\\rapor")
    import rapor as R
    html = R.document("Başlık", [R.page(...), ...], palette="deniz", font="sade")
    Path("rapor.html").write_text(html, encoding="utf-8")
    # sonra: belge pdf rapor.html rapor.pdf   (yazdırma için: --tema acik)

Grafikler SVG'dir ve renklerini tema.css'teki sınıflardan alır; böylece koyu/açık tema
aynı dosyadan çıkar. Her grafik tek soruya cevap verir: başlık bulgu cümlesidir,
seriler doğrudan etiketlenir, altına kaynak ve tarih yazılır.
"""
from __future__ import annotations

import functools
import html as _html
from dataclasses import dataclass
from pathlib import Path

HERE = Path(__file__).parent
PALETTES = ("deniz", "kehribar", "adacayi")
FONTS = ("sade", "editoryal")



def _old_kwargs(renames: dict[str, str]):
    """Eski Türkçe anahtar sözcük adlarını yeni İngilizce adlara çevirir (rapor betikleri bozulmasın)."""
    def deco(fn):
        @functools.wraps(fn)
        def wrapper(*args, **kwargs):
            for old, new in renames.items():
                if old in kwargs:
                    if new in kwargs:
                        raise TypeError(f"{fn.__name__}() got both {old!r} and {new!r}")
                    kwargs[new] = kwargs.pop(old)
            return fn(*args, **kwargs)
        return wrapper
    return deco


def e(s) -> str:
    return _html.escape(str(s), quote=True)


@_old_kwargs({"ondalik": "decimals"})
def fmt_number(x, decimals: int = 0) -> str:
    """Türkçe sayı biçimi: 1.234,5"""
    s = f"{x:,.{decimals}f}"
    return s.replace(",", "\0").replace(".", ",").replace("\0", ".")


# ---------------------------------------------------------------- belge ve sayfa

@_old_kwargs({"baslik": "title", "sayfalar": "pages", "palet": "palette", "yazi": "font", "tema": "theme", "ek_css": "extra_css"})
def document(title: str, pages: list[str], palette: str = "deniz", font: str = "sade",
          theme: str = "koyu", extra_css: str = "") -> str:
    assert palette in PALETTES, palette
    assert font in FONTS, font
    css = (HERE / "tema.css").read_text(encoding="utf-8")
    return (f'<!doctype html>\n<html lang="tr" data-tema="{e(theme)}" data-palet="{e(palette)}" data-yazi="{e(font)}">\n'
            f'<head><meta charset="utf-8"><title>{e(title)}</title>\n<style>\n{css}\n{extra_css}\n</style></head>\n'
            f'<body>\n' + "\n".join(pages) + "\n</body></html>\n")


@_old_kwargs({"icerik": "content", "ust": "header", "alt": "footer", "sinif": "css_class"})
def page(content: str, header: tuple[str, str] = ("", ""), footer: tuple[str, str] = ("", ""), css_class: str = "") -> str:
    return (f'<section class="page {e(css_class)}">\n  <div class="ust"><span>{header[0]}</span><span>{header[1]}</span></div>\n'
            f'{content}\n  <div class="alt"><span>{footer[0]}</span><span>{footer[1]}</span></div>\n</section>')


@_old_kwargs({"bulgu": "finding", "giris": "intro", "seviye": "level"})
def heading(finding: str, intro: str = "", level: int = 2) -> str:
    """Başlık bulgu cümlesidir (konu adı değil)."""
    g = f'\n  <p class="giris">{intro}</p>' if intro else ""
    return f"  <h{level}>{finding}</h{level}>{g}"


@_old_kwargs({"sonuc": "result", "bulgular": "findings", "karar": "decision", "bulgu_basligi": "findings_title"})
def summary(result: str, findings: list[str], decision: str = "", findings_title: str = "En önemli bulgular") -> str:
    """İlk sayfa: Sonuç (2-3 cümle), varsa Kararınız, en çok üç bulgu."""
    assert len(findings) <= 3, "ilk sayfada en çok üç bulgu"
    k = f'<h3>Kararınız</h3><div class="karar">{decision}</div>' if decision else ""
    li = "".join(f"<li>{b}</li>" for b in findings)
    return (f'  <div class="ozet"><h3>Sonuç</h3><p class="sonuc">{result}</p>{k}'
            f'<h3>{e(findings_title)}</h3><ol class="liste">{li}</ol></div>')


@_old_kwargs({"metin": "text"})
def source(text: str) -> str:
    return f'  <p class="kaynak">{text}</p>'


@_old_kwargs({"icerik": "content"})
def box(content: str) -> str:
    return f'  <div class="kutu">{content}</div>'


@_old_kwargs({"durum": "status", "metin": "text"})
def chip(status: str, text: str | None = None) -> str:
    """durum: var | kismen | yok. Anlamı yazı taşır."""
    label = text or {"var": "Var", "kismen": "Kısmen", "yok": "Yok"}[status]
    return f'<span class="cip {e(status)}">{e(label)}</span>'


# ---------------------------------------------------------------- büyük sayı, kolon, matris

@dataclass
class Stat:
    value: str
    caption: str
    highlight: bool = False


Stat.__init__ = _old_kwargs({"deger": "value", "aciklama": "caption", "vurgu": "highlight"})(Stat.__init__)


@_old_kwargs({"kartlar": "cards"})
def stat_cards(cards: list[Stat]) -> str:
    inner = "".join(f'<div class="sayi{" vurgu" if k.highlight else ""}"><b>{e(k.value)}</b><span>{k.caption}</span></div>'
                 for k in cards)
    return f'  <div class="sayilar" style="--n:{len(cards)}">{inner}</div>'


@_old_kwargs({"deger": "value", "alt_metin": "sub_text"})
def cover_number(value: str, sub_text: str) -> str:
    """Kapağı tek büyük sayıyla açan düzen (sayı raporun cevabıysa)."""
    return f'  <div class="kapak-sayi"><div class="dev">{e(value)}</div><div class="dev-alt">{sub_text}</div></div>'


@_old_kwargs({"kolonlar_": "cols"})
def columns(cols: list[tuple[str, str, bool]]) -> str:
    """[(başlık, gövde html, vurgu)] yan yana karşılaştırma."""
    inner = "".join(f'<div class="kolon{" vurgu" if v else ""}"><h4>{b}</h4>{g}</div>' for b, g, v in cols)
    return f'  <div class="kolonlar" style="--n:{len(cols)}">{inner}</div>'


@_old_kwargs({"sutunlar": "column_labels", "satirlar": "rows"})
def matrix(column_labels: list[str], rows: list[tuple[str, list[str | tuple[str, str]]]]) -> str:
    """Karşılaştırma matrisi. Hücre: düz metin ya da (sinif, metin); sinif 'vurgu' ya da 'bos'."""
    head = "<tr><th></th>" + "".join(f"<th>{s}</th>" for s in column_labels) + "</tr>"
    body = ""
    for name, cells in rows:
        tds = ""
        for h in cells:
            if isinstance(h, tuple):
                tds += f'<td class="{e(h[0])}">{h[1]}</td>'
            else:
                tds += f"<td>{h}</td>"
        body += f"<tr><td>{name}</td>{tds}</tr>"
    return f'  <table class="matris">{head}{body}</table>'


@_old_kwargs({"basliklar": "headers", "satirlar": "rows", "sinif": "css_class", "genislikler": "widths", "sayisal": "numeric"})
def table(headers: list[str], rows: list[list[str]], css_class: str = "", widths: list[str] | None = None,
          numeric: set[int] | None = None) -> str:
    numeric = numeric or set()
    w = widths or [""] * len(headers)
    th = "".join(f'<th{f" style=\"width:{g}\"" if g else ""}{" class=\"num\"" if i in numeric else ""}>{b}</th>'
                 for i, (b, g) in enumerate(zip(headers, w)))
    tr = "".join("<tr>" + "".join(f'<td{" class=\"num\"" if i in numeric else ""}>{c}</td>' for i, c in enumerate(s)) + "</tr>"
                 for s in rows)
    return f'  <table class="{e(css_class)}"><tr>{th}</tr>{tr}</table>'


# ---------------------------------------------------------------- görseller

@_old_kwargs({"resimler": "images", "sutun": "columns"})
def gallery(images: list[tuple[str, str]], columns: int = 2) -> str:
    """[(yol, altyazı html)]"""
    inner = "".join(f'<figure><img src="{e(y)}" alt=""><figcaption>{a}</figcaption></figure>' for y, a in images)
    return f'  <div class="galeri" style="--n:{columns}">{inner}</div>'


@_old_kwargs({"yol": "path", "isaretler": "marks", "alt_alta": "stacked"})
def annotated_image(path: str, marks: list[tuple[float, float, str, str]], stacked: bool = False) -> str:
    """Görüntü üzerine numaralı işaret + yanında açıklama listesi.
    isaretler: [(x yüzde, y yüzde, başlık, açıklama)]"""
    dots = "".join(f'<span class="isaret" style="left:{x}%;top:{y}%">{i}</span>'
                       for i, (x, y, _, _) in enumerate(marks, 1))
    items = "".join(f"<li><i>{i}</i><span><b>{b}</b>{a}</span></li>" for i, (_, _, b, a) in enumerate(marks, 1))
    return (f'  <div class="aciklamali{" alt-alta" if stacked else ""}"><div class="resim"><img src="{e(path)}" alt="">{dots}</div>'
            f"<ol>{items}</ol></div>")


# ---------------------------------------------------------------- grafikler (SVG)

def _chart(svg: str, title: str = "", subtitle: str = "", source_note: str = "") -> str:
    b = f'<p class="grafik-baslik">{title}</p>' if title else ""
    a = f'<p class="grafik-alt">{subtitle}</p>' if subtitle else ""
    k = f'<p class="kaynak">{source_note}</p>' if source_note else ""
    return f'  <figure class="grafik">{b}{a}{svg}{k}</figure>'


def _text_width(s: str, pt: float) -> float:
    # Segoe UI ortalama karakter genişliği ≈ 0,56 em; pt → SVG birimi (px) 1,333
    return len(s) * pt * 1.333 * 0.56


def _nice_division(mx: float) -> int:
    """Eksen kaç eşit parçaya bölünürse adım yuvarlak sayı olur (150 → 3 × 50)."""
    import math
    for n in (5, 4, 3, 2):
        step = mx / n
        k = 10 ** math.floor(math.log10(step)) if step > 0 else 1
        if any(abs(step - c * k) < 1e-9 for c in (1, 2, 2.5, 5)):
            return n
    return 4


def _nice_max(x: float) -> float:
    """Eksen üst sınırını 1-2-2,5-5-10 basamağına yuvarlar."""
    import math
    if x <= 0:
        return 1
    k = 10 ** math.floor(math.log10(x))
    for c in (1, 1.5, 2, 2.5, 5, 10):
        if x <= c * k:
            return c * k
    return 10 * k


@_old_kwargs({"baslik_": "title", "alt": "subtitle", "kaynak_": "source_note", "veri": "data", "ondalik": "decimals", "birim": "unit", "genislik": "width", "satir": "row_height", "sirala": "sort_desc", "not_": "notes"})
def bar(data: list[tuple[str, float, bool]], title: str = "", subtitle: str = "", source_note: str = "",
          decimals: int = 0, unit: str = "", width: int = 640, row_height: int = 24, sort_desc: bool = True,
          notes: dict[str, str] | None = None) -> str:
    """Yatay çubuk (büyüklük/sıralama). 0'dan başlar, değer doğrudan etiketli, vurgulu çubuk tek renk.
    veri: [(etiket, değer, vurgu)]; not_: {etiket: sağdaki kısa not}"""
    if sort_desc:
        data = sorted(data, key=lambda v: -v[1])
    notes = notes or {}
    label_w = max(_text_width(v[0], 8.4) for v in data) + 10
    value_w = 54
    w = width - label_w - value_w
    mx = max(v[1] for v in data) or 1
    h = len(data) * row_height + 6
    parts = []
    for i, (lab, d, hl) in enumerate(data):
        y = i * row_height + 4
        bw = max(1.5, w * d / mx)
        css_class = "m-vurgu" if hl else "m-gri"
        text_css = "t1" if hl else "t2"
        parts.append(f'<text x="{label_w - 8:.1f}" y="{y + row_height / 2 + 1:.1f}" text-anchor="end" font-size="8.4pt" '
                     f'class="{text_css}" dominant-baseline="middle"{" font-weight=\"600\"" if hl else ""}>{e(lab)}</text>')
        # sol kenar düz (taban), sağ uç 2px yuvarlak
        parts.append(f'<path class="{css_class}" d="M{label_w},{y + 5} h{bw - 2:.1f} q2,0 2,2 v{row_height - 14} q0,2 -2,2 h-{bw - 2:.1f} z"/>')
        parts.append(f'<text x="{label_w + bw + 5:.1f}" y="{y + row_height / 2 + 1:.1f}" font-size="8.2pt" class="{text_css}" '
                     f'dominant-baseline="middle">{fmt_number(d, decimals)}{e(unit)}'
                     + (f' <tspan class="t3" font-size="7.4pt">{e(notes[lab])}</tspan>' if lab in notes else "") + "</text>")
    parts.append(f'<line class="eksen" x1="{label_w}" x2="{label_w}" y1="2" y2="{h - 2}"/>')
    svg = (f'<svg width="100%" viewBox="0 0 {width} {h}" role="img" aria-label="{e(title)}">' + "".join(parts) + "</svg>")
    return _chart(svg, title, subtitle, source_note)


@_old_kwargs({"baslik_": "title", "alt": "subtitle", "kaynak_": "source_note", "veri": "data", "ondalik": "decimals", "birim": "unit", "genislik": "width", "satir": "row_height", "eksen_max": "axis_max"})
def dot(data: list[tuple[str, float, bool]], title: str = "", subtitle: str = "", source_note: str = "",
          decimals: int = 0, unit: str = "", width: int = 640, row_height: int = 22, axis_max: float | None = None) -> str:
    """Nokta grafiği (sıralama, aralık geniş ya da sıfır anlamsızsa). Çubuktan daha hafif görünür."""
    data = sorted(data, key=lambda v: -v[1])
    label_w = max(_text_width(v[0], 8.4) for v in data) + 10
    w = width - label_w - 60
    mx = axis_max or _nice_max(max(v[1] for v in data))
    h = len(data) * row_height + 18
    p = []
    divisions = _nice_division(mx)
    for k in range(divisions + 1):
        x = label_w + w * k / divisions
        p.append(f'<line class="izgara" x1="{x:.1f}" x2="{x:.1f}" y1="2" y2="{h - 16}"/>')
        p.append(f'<text x="{x:.1f}" y="{h - 4}" text-anchor="middle" font-size="7.2pt" class="t3">{fmt_number(mx * k / divisions, decimals)}</text>')
    for i, (lab, d, hl) in enumerate(data):
        y = i * row_height + row_height / 2 + 2
        x = label_w + w * d / mx
        p.append(f'<line class="c-gri" stroke-width="1" x1="{label_w}" x2="{x:.1f}" y1="{y}" y2="{y}"/>')
        p.append(f'<circle class="{"m-vurgu" if hl else "m-gri"} zemin-halka" stroke-width="2" cx="{x:.1f}" cy="{y}" r="{5 if hl else 4}"/>')
        p.append(f'<text x="{label_w - 8:.1f}" y="{y + 1}" text-anchor="end" dominant-baseline="middle" font-size="8.4pt" '
                 f'class="{"t1" if hl else "t2"}">{e(lab)}</text>')
        p.append(f'<text x="{x + 9:.1f}" y="{y + 1}" dominant-baseline="middle" font-size="8pt" class="{"t1" if hl else "t2"}">'
                 f"{fmt_number(d, decimals)}{e(unit)}</text>")
    svg = f'<svg width="100%" viewBox="0 0 {width} {h}" role="img" aria-label="{e(title)}">' + "".join(p) + "</svg>"
    return _chart(svg, title, subtitle, source_note)


@_old_kwargs({"baslik_": "title", "alt": "subtitle", "kaynak_": "source_note", "veri": "data", "ondalik": "decimals", "birim": "unit", "genislik": "width"})
def part_whole(data: list[tuple[str, float, bool]], title: str = "", subtitle: str = "", source_note: str = "",
                width: int = 640, unit: str = "") -> str:
    """Tek yatay %100 çubuk (parça-bütün, ≤5 parça). Parçalar arasında 2px zemin boşluğu, etiketler altta."""
    assert len(data) <= 5, "parça-bütün en çok 5 parça; fazlası için çubuk"
    top = sum(v[1] for v in data)
    x, p = 0.0, []
    for i, (lab, d, hl) in enumerate(data):
        w = width * d / top
        css_class = "m-vurgu" if hl else ("m-gri" if i % 2 == 0 else "m-gri2")
        p.append(f'<rect class="{css_class}" x="{x + (1 if i else 0):.1f}" y="0" width="{max(1, w - (2 if 0 < i < len(data) - 1 else 1)):.1f}" height="22" rx="2"/>')
        tx = x + 2
        p.append(f'<text x="{tx:.1f}" y="38" font-size="8.4pt" class="{"t1" if hl else "t2"}"{" font-weight=\"600\"" if hl else ""}>'
                 f'{fmt_number(d)}{e(unit)}</text>')
        p.append(f'<text x="{tx:.1f}" y="52" font-size="7.8pt" class="t3">{e(lab)}</text>')
        x += w
    svg = f'<svg width="100%" viewBox="0 0 {width} 58" role="img" aria-label="{e(title)}">' + "".join(p) + "</svg>"
    return _chart(svg, title, subtitle, source_note)


@_old_kwargs({"baslik_": "title", "alt": "subtitle", "kaynak_": "source_note", "veri": "data", "ondalik": "decimals", "birim": "unit", "genislik": "width", "gruplar": "groups"})
def unit_chart(groups: list[tuple[str, int, bool]], title: str = "", subtitle: str = "", source_note: str = "",
                  width: int = 640) -> str:
    """Birim (waffle) satırları: küçük sayıları tek tek kare olarak gösterir (ör. 21 yorumun türleri)."""
    square, gap = 13, 3
    label_w = max(_text_width(g[0], 8.4) for g in groups) + 12
    row_height = 22
    p = []
    for i, (lab, n, hl) in enumerate(sorted(groups, key=lambda g: -g[1])):
        y = i * row_height + 2
        p.append(f'<text x="{label_w - 8:.1f}" y="{y + square / 2 + 1}" text-anchor="end" dominant-baseline="middle" font-size="8.4pt" '
                 f'class="{"t1" if hl else "t2"}"{" font-weight=\"600\"" if hl else ""}>{e(lab)}</text>')
        for k in range(n):
            p.append(f'<rect class="{"m-vurgu" if hl else "m-gri"}" x="{label_w + k * (square + gap)}" y="{y}" width="{square}" height="{square}" rx="2"/>')
        p.append(f'<text x="{label_w + n * (square + gap) + 4}" y="{y + square / 2 + 1}" dominant-baseline="middle" font-size="8.2pt" '
                 f'class="{"t1" if hl else "t2"}">{n}</text>')
    h = len(groups) * row_height
    svg = f'<svg width="100%" viewBox="0 0 {width} {h}" role="img" aria-label="{e(title)}">' + "".join(p) + "</svg>"
    return _chart(svg, title, subtitle, source_note)


@_old_kwargs({"baslik_": "title", "alt": "subtitle", "kaynak_": "source_note", "veri": "data", "ondalik": "decimals", "birim": "unit", "genislik": "width", "olaylar": "events", "baslangic": "start", "bitis": "end", "eksen": "ticks"})
def timeline(events: list[tuple[float, str, str, bool]], start: float, end: float,
                    ticks: list[tuple[float, str]], title: str = "", subtitle: str = "", source_note: str = "",
                    width: int = 640) -> str:
    """Yatay zaman çizelgesi. olaylar: [(konum (gün, ay...), tarih etiketi, olay, vurgu)].
    Her etiket, çakışmayan ilk şeride yerleşir: üst-iç, alt-iç, üst-dış, alt-dış."""
    left, right, mid = 8, width - 8, 0
    def X(t):
        return left + (right - left) * (t - start) / (end - start)
    # şerit: (tarih satırının y'si, çizginin bittiği y)
    lanes = [(-30, -16), (34, 22), (-58, -44), (62, 50)]
    taken: list[list[tuple[float, float]]] = [[] for _ in lanes]
    p = [f'<line class="eksen" x1="{left}" x2="{right}" y1="{mid}" y2="{mid}"/>']
    for t, lab in ticks:
        p.append(f'<line class="izgara" x1="{X(t):.1f}" x2="{X(t):.1f}" y1="{mid - 3}" y2="{mid + 3}"/>')
        p.append(f'<text x="{X(t):.1f}" y="{mid + 13}" text-anchor="middle" font-size="7.2pt" class="t3">{e(lab)}</text>')
    ys = [mid - 6, mid + 16]
    for t, date, event, hl in events:
        x = X(t)
        w = max(_text_width(date, 7.4), _text_width(event, 8.2) * (1.06 if hl else 1)) + 6
        anchor = "start" if x + w <= right else "end"
        x0, x1 = (x, x + w) if anchor == "start" else (x - w, x)
        k = next((i for i, d in enumerate(taken) if all(x1 + 6 < a or x0 - 6 > b for a, b in d)), len(lanes) - 1)
        taken[k].append((x0, x1))
        ty, uc = lanes[k]
        dx = 4 if anchor == "start" else -4
        p.append(f'<line class="c-gri" stroke-width=".8" x1="{x:.1f}" x2="{x:.1f}" y1="{mid + (-6 if ty < 0 else 6)}" y2="{uc}"/>')
        p.append(f'<circle class="{"m-vurgu" if hl else "m-gri"} zemin-halka" stroke-width="2" cx="{x:.1f}" cy="{mid}" r="{5 if hl else 4}"/>')
        p.append(f'<text x="{x + dx:.1f}" y="{ty}" text-anchor="{anchor}" font-size="7.4pt" class="t3">{e(date)}</text>')
        p.append(f'<text x="{x + dx:.1f}" y="{ty + 12}" text-anchor="{anchor}" font-size="8.2pt" class="{"t1" if hl else "t2"}"'
                 f'{" font-weight=\"600\"" if hl else ""}>{e(event)}</text>')
        ys += [ty - 10, ty + 16]
    y0, y1 = min(ys) - 2, max(ys) + 2
    svg = (f'<svg width="100%" viewBox="0 {y0} {width} {y1 - y0}" role="img" aria-label="{e(title)}">'
           + "".join(p) + "</svg>")
    return _chart(svg, title, subtitle, source_note)


@_old_kwargs({"baslik_": "title", "alt": "subtitle", "kaynak_": "source_note", "veri": "data", "ondalik": "decimals", "birim": "unit", "genislik": "width", "paneller": "panels", "sutun": "columns", "ortak_olcek": "shared_scale", "x_etiket": "x_labels"})
def small_multiples(panels: list[tuple[str, list[float], str, bool]], columns: int = 3, title: str = "",
                subtitle: str = "", source_note: str = "", shared_scale: bool = True, x_labels: tuple[str, str] = ("", "")) -> str:
    """Küçük çoklular: aynı ölçekli mini çubuk serileri. paneller: [(başlık, değerler, son değer metni, vurgu)]"""
    mx = max(max(v) for _, v, _, _ in panels) if shared_scale else None
    inner = []
    for name, deg, last_value, hl in panels:
        m = mx or max(deg) or 1
        n = len(deg)
        # SVG genişliği panelin gerçek genişliğine yakın: yazı ölçeği sayfadaki öteki grafiklerle aynı kalır
        W = int((640 - 22 * (columns - 1)) / columns)
        H = 46 if columns > 2 else 64
        bw = W / n
        bars = "".join(
            f'<rect class="{"m-vurgu" if hl else "m-gri"}" x="{j * bw + 1:.1f}" '
            f'y="{H - H * d / m:.1f}" width="{bw - 2:.1f}" height="{max(.8, H * d / m):.1f}" rx="1"/>'
            for j, d in enumerate(deg))
        xe = (f'<text x="0" y="{H + 11}" font-size="7.4pt" class="t3">{e(x_labels[0])}</text>'
              f'<text x="{W}" y="{H + 11}" text-anchor="end" font-size="7.4pt" class="t3">{e(x_labels[1])}</text>') if x_labels[0] else ""
        inner.append(f'<div><div class="kc-baslik">{e(name)}</div><div class="kc-deger{" vurgu" if hl else ""}">{e(last_value)}</div>'
                  f'<svg width="100%" viewBox="0 0 {W} {H + 14}"><line class="eksen" x1="0" x2="{W}" y1="{H}" y2="{H}"/>{bars}{xe}</svg></div>')
    block = f'<div class="kucuk-coklu" style="--n:{columns}">' + "".join(inner) + "</div>"
    return _chart(block, title, subtitle, source_note)


@_old_kwargs({"baslik_": "title", "alt": "subtitle", "kaynak_": "source_note", "veri": "data", "ondalik": "decimals", "birim": "unit", "genislik": "width", "yukseklik": "height", "etiket_hepsi": "label_all", "notlar": "notes"})
def column(data: list[tuple[str, float, bool]], title: str = "", subtitle: str = "", source_note: str = "",
          decimals: int = 0, unit: str = "", width: int = 640, height: int = 150, label_all: bool = False,
          notes: dict[int, str] | None = None) -> str:
    """Dikey sütun (zaman içinde büyüklük). 0'dan başlar; değer yalnız vurgulu sütunlarda yazılır
    (label_all=True ile hepsinde). notlar: {sıra: sütunun üstüne kısa açıklama}"""
    notes = notes or {}
    n = len(data)
    mx = _nice_max(max(v[1] for v in data))
    top_pad, bottom_pad, left = 26, 18, 30
    h = height - top_pad - bottom_pad
    step = (width - left) / n
    bw = min(34, step * 0.62)
    p = []
    for k in range(3):
        y = top_pad + h - h * k / 2
        p.append(f'<line class="izgara" x1="{left}" x2="{width}" y1="{y:.1f}" y2="{y:.1f}"/>')
        p.append(f'<text x="{left - 6}" y="{y + 3:.1f}" text-anchor="end" font-size="7pt" class="t3">{fmt_number(mx * k / 2, decimals)}</text>')
    for i, (lab, d, hl) in enumerate(data):
        cx = left + step * i + step / 2
        bh = max(1.0, h * d / mx)
        y = top_pad + h - bh
        # taban düz, üst köşeler 2px yuvarlak
        p.append(f'<path class="{"m-vurgu" if hl else "m-gri"}" d="M{cx - bw / 2:.1f},{top_pad + h} v-{bh - 2:.1f} q0,-2 2,-2 '
                 f'h{bw - 4:.1f} q2,0 2,2 v{bh - 2:.1f} z"/>')
        p.append(f'<text x="{cx:.1f}" y="{top_pad + h + 12}" text-anchor="middle" font-size="7.2pt" class="{"t1" if hl else "t3"}">{e(lab)}</text>')
        if hl or label_all:
            p.append(f'<text x="{cx:.1f}" y="{y - 4:.1f}" text-anchor="middle" font-size="8pt" class="{"t1" if hl else "t2"}"'
                     f'{" font-weight=\"600\"" if hl else ""}>{fmt_number(d, decimals)}{e(unit)}</text>')
        if i in notes:
            p.append(f'<text x="{cx:.1f}" y="{y - (16 if (hl or label_all) else 4):.1f}" text-anchor="middle" font-size="7pt" class="t3">{e(notes[i])}</text>')
    p.append(f'<line class="eksen" x1="{left}" x2="{width}" y1="{top_pad + h}" y2="{top_pad + h}"/>')
    svg = f'<svg width="100%" viewBox="0 0 {width} {height}" role="img" aria-label="{e(title)}">' + "".join(p) + "</svg>"
    return _chart(svg, title, subtitle, source_note)


# Eski Türkçe adlar takma ad olarak duruyor (rapor betikleri ve dış belgeler bunları kullanıyor).
sayi = fmt_number
belge = document
sayfa = page
baslik = heading
ozet = summary
kaynak = source
kutu = box
cip = chip
Sayi = Stat
sayi_kartlari = stat_cards
kapak_sayi = cover_number
kolonlar = columns
matris = matrix
tablo = table
galeri = gallery
aciklamali_gorsel = annotated_image
cubuk = bar
nokta = dot
parca_butun = part_whole
birim_grafigi = unit_chart
zaman_cizelgesi = timeline
kucuk_coklu = small_multiples
sutun = column
PALETLER = PALETTES
YAZILAR = FONTS
BURASI = HERE
