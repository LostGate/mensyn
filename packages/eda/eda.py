"""KiCad yardımcıları (Elektronik Tasarım rolü). KiCad'in kendi Python'u ile çalışır (pcbnew).
`eda <komut>` ile çağrılır; sonuç tek satır `EDA_SONUC {...}` JSON olarak yazılır.

  bilgi <dosya.(kicad_pro|kicad_sch|kicad_pcb)>   kart ve şematik özeti
  ozet-erc <erc.json>                             ERC raporunu türe/önem derecesine göre özetler
  ozet-drc <drc.json>                             DRC raporunu (ihlal, bağlanmamış, şematik uyumu) özetler
  zip <klasor> <cikti.zip>                        üretim dosyalarını paketler
"""

import collections
import json
import os
import re
import sys
import zipfile


def print_json(data):
    print("EDA_SONUC " + json.dumps(data, ensure_ascii=False))


def pcb_info(path):
    import pcbnew

    b = pcbnew.LoadBoard(path)
    bbox = b.GetBoardEdgesBoundingBox()
    footprints = list(b.GetFootprints())
    tracks = [t for t in b.GetTracks() if t.GetClass() == "PCB_TRACK"]
    vias = [t for t in b.GetTracks() if t.GetClass() == "PCB_VIA"]
    widths = collections.Counter(round(pcbnew.ToMM(t.GetWidth()), 3) for t in tracks)
    return {
        "kart_mm": [round(pcbnew.ToMM(bbox.GetWidth()), 2), round(pcbnew.ToMM(bbox.GetHeight()), 2)],
        "bakir_katman": b.GetCopperLayerCount(),
        "bilesen": len(footprints),
        "smd": sum(1 for f in footprints if f.GetAttributes() & pcbnew.FP_SMD),
        "tht": sum(1 for f in footprints if f.GetAttributes() & pcbnew.FP_THROUGH_HOLE),
        "net": b.GetNetCount(),
        "iz": len(tracks),
        "via": len(vias),
        "iz_genislikleri_mm": dict(sorted(widths.items())),
        "bolge": len(list(b.Zones())),
    }


def sch_info(path):
    text = open(path, encoding="utf-8").read()
    # Yerleştirilmiş semboller (kütüphane tanımları hariç): üst düzey "(symbol (lib_id ...".
    symbols = re.findall(r'\(symbol\s+\(lib_id "([^"]+)"', text)
    power = [s for s in symbols if s.startswith("power:")]
    references = re.findall(r'\(property "Reference" "([^"#][^"]*)"', text)
    sub_sheets = len(re.findall(r"\(sheet\s", text))
    libs = collections.Counter(s.split(":")[0] for s in symbols if not s.startswith("power:"))
    return {
        "sembol": len(symbols) - len(power),
        "guc_sembolu": len(power),
        "referans_ornek": sorted({r for r in references if re.fullmatch(r"[A-Z]+\d+", r)})[:40],
        "alt_sayfa": sub_sheets,
        "kutuphaneler": dict(libs.most_common(15)),
        "etiket": len(re.findall(r"\((global_label|hierarchical_label|label)\s", text)),
    }


def info(path):
    root, ext = os.path.splitext(path)
    data = {"dosya": os.path.basename(path)}
    if ext == ".kicad_pro":
        if os.path.exists(root + ".kicad_sch"):
            data["sematik"] = sch_info(root + ".kicad_sch")
        if os.path.exists(root + ".kicad_pcb"):
            data["kart"] = pcb_info(root + ".kicad_pcb")
    elif ext == ".kicad_sch":
        data["sematik"] = sch_info(path)
    elif ext == ".kicad_pcb":
        data["kart"] = pcb_info(path)
    else:
        raise SystemExit(f"KiCad dosyası değil: {path}")
    return data


def _violations(violations, limit=30):
    kinds = collections.Counter((v.get("type"), v.get("severity")) for v in violations)
    examples = []
    for v in violations[:limit]:
        examples.append(
            {
                "tur": v.get("type"),
                "onem": v.get("severity"),
                "aciklama": v.get("description"),
                "ogeler": [i.get("description") for i in v.get("items", [])][:4],
            }
        )
    return {
        "toplam": len(violations),
        "turler": [{"tur": t, "onem": s, "adet": n} for (t, s), n in kinds.most_common()],
        "ornekler": examples,
    }


def erc_summary(path):
    report = json.load(open(path, encoding="utf-8"))
    violations = [v for sheet in report.get("sheets", []) for v in sheet.get("violations", [])]
    return {"erc": _violations(violations)}


def drc_summary(path):
    report = json.load(open(path, encoding="utf-8"))
    return {
        "drc": _violations(report.get("violations", [])),
        "baglanmamis": _violations(report.get("unconnected_items", []), 15),
        "sematik_uyumu": _violations(report.get("schematic_parity", []), 30),
    }


def zip_folder(folder, output):
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as z:
        for name in sorted(os.listdir(folder)):
            full = os.path.join(folder, name)
            if os.path.isfile(full):
                z.write(full, name)
    return {"zip": output, "dosya": len(z.namelist())}


def main():
    if len(sys.argv) < 3:
        raise SystemExit("Kullanım: eda.py <bilgi|ozet-erc|ozet-drc|zip> <dosya> [cikti]")
    command, path = sys.argv[1], sys.argv[2]
    if command == "bilgi":
        print_json(info(path))
    elif command == "ozet-erc":
        print_json(erc_summary(path))
    elif command == "ozet-drc":
        print_json(drc_summary(path))
    elif command == "zip":
        print_json(zip_folder(path, sys.argv[3]))
    else:
        raise SystemExit(f"Bilinmeyen komut: {command}")


if __name__ == "__main__":
    main()
