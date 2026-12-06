# Belgeden sayfa sayfa düz metin çıkarır, JSON dizisi olarak yazar. Kullanım: python metin_cikar.py <dosya.pdf|docx>
import json
import re
import sys
import zipfile

path = sys.argv[1]
if path.lower().endswith(".pdf"):
    import pypdfium2 as pdfium

    pdf = pdfium.PdfDocument(path)
    pages = [pdf[i].get_textpage().get_text_range() for i in range(len(pdf))]
elif path.lower().endswith(".docx"):
    xml = zipfile.ZipFile(path).read("word/document.xml").decode("utf-8")
    # Sayfa sonu yoksa tek sayfa; paragrafları satıra çevir.
    chunks = re.split(r'<w:br w:type="page"/>|<w:lastRenderedPageBreak/>', xml)
    pages = [re.sub(r"<[^>]+>", "", re.sub(r"</w:p>", "\n", p)) for p in chunks]
else:
    sys.exit("yalnız pdf/docx")
sys.stdout.reconfigure(encoding="utf-8")
print(json.dumps([s.replace("\r", "") for s in pages], ensure_ascii=False))
