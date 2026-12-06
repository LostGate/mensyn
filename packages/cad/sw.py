"""SolidWorks köprüsü (COM, pywin32). `cad sw <komut> ...` ile çağrılır; sonuç tek satır
`CAD_SONUC {...}` JSON olarak yazılır.

Güvenlik:
  - Kaynak dosyalar her zaman SALT OKUNUR açılır; değişiklik yalnızca kopyada yapılır.
  - Çıktı yolları çalışma dizininin (cwd) içinde olmalıdır.
  - SolidWorks zaten açıksa (Direktör kullanıyor olabilir) `--izinli` olmadan çalışmaz; izinle
    bağlanır ve yalnızca kendi açtığı belgeleri kapatır. Kendisi başlattıysa işi bitince kapatır.

Komutlar:
  bilgi <dosya>                                   ölçü kutusu (mm), kütle/hacim, malzeme, özellikler,
                                                  global değişkenler, montajda bileşenler
  disa <dosya> <cikti.(step|stp|stl|pdf|x_t|igs|png|jpg)> [<cikti2> ...]
  gorunum <dosya> <klasor>                        izometrik/ön/üst/sağ PNG
  degistir <kaynak.sldprt> <hedef.sldprt> [--boyut "D1@Çizim1=5"] [--degisken "kalinlik=5"]
                                                  (mm/derece) değiştir, yeniden oluştur, kopyaya kaydet
  girisim <montaj.sldasm>                         girişim (çakışma) denetimi
"""

import json
import os
import shutil
import subprocess
import sys
import time

import pythoncom
import win32com.client
from win32com.client import VARIANT

DOC_TYPES = {".sldprt": 1, ".sldasm": 2, ".slddrw": 3}
OPEN_SILENT, OPEN_READONLY = 1, 2
SAVE_SILENT, SAVE_COPY = 1, 2


def print_json(data):
    print("CAD_SONUC " + json.dumps(data, ensure_ascii=False))


class BridgeError(Exception):
    def __init__(self, message, code=1):
        super().__init__(message)
        self.code = code


def fail(message, code=1):
    raise BridgeError(message, code)


def output_path(path):
    full = os.path.abspath(path)
    root = os.path.abspath(os.getcwd())
    if os.path.commonpath([full.lower(), root.lower()]) != root.lower():
        fail(f"Çıktı çalışma dizini dışında olamaz: {path}")
    os.makedirs(os.path.dirname(full), exist_ok=True)
    return full


def sw_running():
    out = subprocess.run(
        ["tasklist", "/FI", "IMAGENAME eq SLDWORKS.exe", "/NH"], capture_output=True, text=True
    ).stdout
    return "SLDWORKS.exe" in out


def call(obj, name, *args):
    """Üyeyi 'yöntem ya da özellik' olarak çağırır (VB gibi); geç bağlamada argümansız
    yöntemlerle özellikler ayırt edilemediği için karar SolidWorks'e bırakılır."""
    ole = obj._oleobj_
    dispid = ole.GetIDsOfNames(name)
    r = ole.Invoke(dispid, 0, pythoncom.DISPATCH_METHOD | pythoncom.DISPATCH_PROPERTYGET, True, *args)
    return win32com.client.Dispatch(r) if type(r).__name__ == "PyIDispatch" else r


def sw_pids():
    out = subprocess.run(
        ["tasklist", "/FI", "IMAGENAME eq SLDWORKS.exe", "/FO", "CSV", "/NH"],
        capture_output=True,
        text=True,
    ).stdout
    return {int(l.split('","')[1]) for l in out.splitlines() if l.startswith('"SLDWORKS')}


def byref_int():
    return VARIANT(pythoncom.VT_BYREF | pythoncom.VT_I4, 0)


class Session:
    def __init__(self, allowed):
        self.started = False
        self.pids = set()
        self.opened = []
        if sw_running():
            if not allowed:
                fail(
                    "SolidWorks şu an açık (Direktör kullanıyor olabilir). soru_sor ile Direktör'e "
                    "'SolidWorks'ü kullanıyor musunuz, başlayayım mı?' diye sor; izin gelirse komutu "
                    "--izinli ile tekrarla.",
                    code=3,
                )
            self.sw = win32com.client.GetActiveObject("SldWorks.Application")
        else:
            before = sw_pids()
            self.sw = win32com.client.DispatchEx("SldWorks.Application")
            self.started = True
            self.pids = sw_pids() - before
            # Başlangıç iletişim kutuları beklemesin.
            for _ in range(60):
                try:
                    if self.sw.StartupProcessCompleted:
                        break
                except Exception:
                    pass
                time.sleep(1)
        self.sw.Visible = False
        self.sw.UserControl = False
        self.sw.CommandInProgress = True

    def open(self, path, read_only=True):
        full = os.path.abspath(path)
        if not os.path.exists(full):
            fail(f"Dosya yok: {path}")
        kind = DOC_TYPES.get(os.path.splitext(full)[1].lower())
        if not kind:
            fail(f"SolidWorks dosyası değil: {path}")
        e, w = byref_int(), byref_int()
        options = OPEN_SILENT | (OPEN_READONLY if read_only else 0)
        doc = self.sw.OpenDoc6(full, kind, options, "", e, w)
        if doc is None:
            fail(f"Açılamadı ({e.value}): {path}")
        self.opened.append(call(doc, "GetTitle"))
        return doc

    def close(self):
        for t in self.opened:
            try:
                self.sw.CloseDoc(t)
            except Exception:
                pass
        try:
            self.sw.CommandInProgress = False
        except Exception:
            pass
        if not self.started:
            return  # Direktör'ün oturumu: yalnızca kendi belgelerimizi kapattık
        try:
            call(self.sw, "ExitApp")
        except Exception:
            pass
        self.sw = None
        # Kendi başlattığımız süreç kapanmadıysa zorla kapat (Direktör'ün süreçlerine dokunulmaz).
        for _ in range(20):
            if not (self.pids & sw_pids()):
                return
            time.sleep(1)
        for pid in self.pids & sw_pids():
            subprocess.run(["taskkill", "/PID", str(pid), "/F"], capture_output=True)


def mm(v):
    return round(v * 1000, 3)


def global_variables(doc):
    result = []
    try:
        eqm = call(doc, "GetEquationMgr")
        for i in range(call(eqm, "GetCount")):
            result.append({"denklem": eqm.Equation(i), "deger": eqm.Value(i)})
    except Exception:
        pass
    return result


def features(doc, limit=80):
    items = []
    f = call(doc, "FirstFeature")
    while f is not None and len(items) < limit:
        kind = call(f, "GetTypeName2")
        # Sistem klasörleri ve referanslar değil, modelleme özellikleri.
        if not (kind.endswith("Folder") or kind in ("DetailCabinet", "RefPlane", "OriginProfileFeature")):
            items.append({"ad": f.Name, "tur": kind})
        f = call(f, "GetNextFeature")
    return items


def info(session, path):
    doc = session.open(path)
    kind = call(doc, "GetType")
    data = {"dosya": os.path.basename(path), "tur": {1: "parca", 2: "montaj", 3: "teknik_resim"}.get(kind)}
    if kind == 1:
        box = doc.GetPartBox(True)
        if box:
            data["boyut_mm"] = [mm(abs(box[3] - box[0])), mm(abs(box[4] - box[1])), mm(abs(box[5] - box[2]))]
        try:
            data["malzeme"] = doc.MaterialIdName.split("|")[1] or None
        except Exception:
            data["malzeme"] = None
    if kind in (1, 2):
        try:
            mp = call(doc.Extension, "CreateMassProperty")
            data["kutle_g"] = round(mp.Mass * 1000, 2)
            if kind == 1 and not data.get("malzeme"):
                data["kutle_notu"] = "Malzeme atanmamış: kütle 1 g/cm³ yoğunlukla hesaplandı"
            data["hacim_mm3"] = round(mp.Volume * 1e9, 1)
            data["agirlik_merkezi_mm"] = [mm(v) for v in mp.CenterOfMass]
        except Exception as exc:
            data["kutle_hatasi"] = str(exc)[:120]
        data["global_degiskenler"] = global_variables(doc)
    if kind == 2:
        components = doc.GetComponents(True) or []
        data["bilesenler"] = sorted(
            {call(win32com.client.Dispatch(b), "Name2").rsplit("-", 1)[0] for b in components}
        )
    else:
        data["ozellikler"] = features(doc)
    return data


def save_copy(doc, target):
    e, w = byref_int(), byref_int()
    empty = VARIANT(pythoncom.VT_DISPATCH, None)
    ok = doc.Extension.SaveAs(target, 0, SAVE_SILENT | SAVE_COPY, empty, e, w)
    if not ok or not os.path.exists(target):
        fail(f"Kaydedilemedi ({e.value}): {os.path.basename(target)}")
    return target


def export_files(session, path, outputs):
    doc = session.open(path)
    written = []
    for out in outputs:
        target = output_path(out)
        ext = os.path.splitext(target)[1].lower()
        if ext in (".png", ".jpg"):
            doc.ShowNamedView2("*Isometric", 7)
            call(doc, "ViewZoomtofit2")
        written.append(save_copy(doc, target))
    return {"ciktilar": written}


def render_views(session, path, folder):
    doc = session.open(path)
    name = os.path.splitext(os.path.basename(path))[0]
    written = []
    for view_name, file in (("*Isometric", "izometrik"), ("*Front", "on"), ("*Top", "ust"), ("*Right", "sag")):
        doc.ShowNamedView2(view_name, -1)
        call(doc, "ViewZoomtofit2")
        target = output_path(os.path.join(folder, f"{name}-{file}.png"))
        written.append(save_copy(doc, target))
    return {"goruntuler": written}


def modify(session, source, target, dimensions, variables):
    target = output_path(target)
    shutil.copy2(source, target)  # kaynağa dokunulmaz; kopya açılır
    os.chmod(target, 0o666)
    doc = session.open(target, read_only=False)
    changes = []
    for b in dimensions:
        name, value = b.split("=", 1)
        p = doc.Parameter(name.strip())
        if p is None:
            fail(f"Boyut bulunamadı: {name}")
        p.SystemValue = float(value) / 1000.0
        changes.append(f"{name.strip()} = {value} mm")
    if variables:
        eqm = call(doc, "GetEquationMgr")
        for d in variables:
            name, value = d.split("=", 1)
            name = name.strip().strip('"')
            found = False
            for i in range(call(eqm, "GetCount")):
                equation = eqm.Equation(i)
                if equation.split("=")[0].strip().strip('"') == name:
                    eqm.SetEquationAndConfigurationOption(i, f'"{name}" = {value.strip()}', 0, None)
                    found = True
                    changes.append(f"{name} = {value.strip()}")
            if not found:
                fail(f"Global değişken bulunamadı: {name}")
    doc.ForceRebuild3(False)
    try:
        errors = call(doc.Extension, "GetWhatsWrongCount")
    except Exception:
        errors = None
    e, w = byref_int(), byref_int()
    doc.Save3(SAVE_SILENT, e, w)
    return {"hedef": target, "degisiklikler": changes, "yeniden_olusturma_hatasi": errors, "bilgi": info(session, target)}


def interference_check(session, path):
    doc = session.open(path)
    if call(doc, "GetType") != 2:
        fail("Girişim denetimi yalnızca montajda yapılır")
    idm = doc.InterferenceDetectionManager
    idm.TreatCoincidenceAsInterference = False
    result = call(idm, "GetInterferences") or []
    items = []
    for raw in result:
        item = win32com.client.Dispatch(raw)
        components = [win32com.client.Dispatch(b) for b in (call(item, "Components") or [])]
        names = sorted({call(b, "Name2") for b in components})
        items.append({"bilesenler": names, "hacim_mm3": round(call(item, "Volume") * 1e9, 2)})
    call(idm, "Done")
    # Çift başına topla; aynı alt montajın kendi içindeki çakışmalar (hazır motor modelleri gibi)
    # ayrı sayılır, asıl bakılacaklar en büyük hacimden sıralanır.
    pairs = {}
    for item in items:
        key = " ↔ ".join(item["bilesenler"])
        entry = pairs.setdefault(key, {"bilesenler": item["bilesenler"], "adet": 0, "hacim_mm3": 0.0})
        entry["adet"] += 1
        entry["hacim_mm3"] = round(entry["hacim_mm3"] + item["hacim_mm3"], 2)

    def is_internal(b):
        roots = {x.split("/")[0] for x in b}
        return len(roots) == 1 and all("/" in x for x in b)

    external = sorted((v for v in pairs.values() if not is_internal(v["bilesenler"])), key=lambda v: -v["hacim_mm3"])
    internal = [v for v in pairs.values() if is_internal(v["bilesenler"])]
    return {
        "girisim_sayisi": len(items),
        "parca_ciftleri": external[:25],
        "alt_montaj_ici": {"cift": len(internal), "girisim": sum(v["adet"] for v in internal)},
    }


def main():
    args = sys.argv[1:]
    allowed = "--izinli" in args
    args = [a for a in args if a != "--izinli"]

    def take(flag):
        values = []
        while flag in args:
            i = args.index(flag)
            values.append(args[i + 1])
            del args[i : i + 2]
        return values

    dimensions, variables = take("--boyut"), take("--degisken")
    if not args:
        print_json({"hata": "Komut yok. Komutlar: bilgi, disa, gorunum, degistir, girisim"})
        sys.exit(1)
    command, rest = args[0], args[1:]
    required = {"bilgi": 1, "disa": 2, "gorunum": 2, "degistir": 2, "girisim": 1}
    if command not in required or len(rest) < required[command]:
        print_json({"hata": f"Kullanım hatası: {command}"})
        sys.exit(1)
    pythoncom.CoInitialize()
    session = None
    try:
        session = Session(allowed)
        if command == "bilgi":
            print_json(info(session, rest[0]))
        elif command == "disa":
            print_json(export_files(session, rest[0], rest[1:]))
        elif command == "gorunum":
            print_json(render_views(session, rest[0], rest[1]))
        elif command == "degistir":
            print_json(modify(session, rest[0], rest[1], dimensions, variables))
        elif command == "girisim":
            print_json(interference_check(session, rest[0]))
    except BridgeError as err:
        print_json({"hata": str(err)})
        sys.exit(err.code)
    except Exception as exc:  # COM hataları dahil
        import traceback

        frame = [f for f in traceback.extract_tb(exc.__traceback__) if f.filename.endswith("sw.py")][-1]
        print_json({"hata": f"SolidWorks hatası: {exc} (satır {frame.lineno}: {frame.line})"[:500]})
        sys.exit(1)
    finally:
        if session is not None:
            session.close()


if __name__ == "__main__":
    main()
