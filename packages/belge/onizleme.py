# PDF sayfalarını PNG'ye çevirir (pypdfium2). Kullanım: python onizleme.py <girdi.pdf> <klasor> [dpi]
import os
import sys

import pypdfium2 as pdfium

src, out_dir = sys.argv[1], sys.argv[2]
dpi = int(sys.argv[3]) if len(sys.argv) > 3 else 70
os.makedirs(out_dir, exist_ok=True)
pdf = pdfium.PdfDocument(src)
base = os.path.splitext(os.path.basename(src))[0]
for i in range(len(pdf)):
    image = pdf[i].render(scale=dpi / 72).to_pil()
    path = os.path.join(out_dir, f"{base}-s{i + 1:02d}.png")
    image.save(path)
    print(path)
print(f"{len(pdf)} sayfa")
