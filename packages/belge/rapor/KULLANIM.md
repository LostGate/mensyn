# Rapor yapı taşları (koyu tema)

Raporlar `rapor.py` ile HTML olarak kurulur, `belge pdf` ile PDF'e basılır. Tema varsayılan koyu gri; renkler yalnız `tema.css` değişkenlerinden gelir.

```python
import os, sys; sys.path.insert(0, os.path.join(os.environ["WORKSPACE_ROOT"], "system", "packages", "belge", "rapor"))
import rapor as R
s1 = R.page(R.heading("Bulgu cümlesi olan başlık", "Giriş", 1) + R.summary("Sonuç…", ["bulgu 1", "bulgu 2"]),
             header=("Konu · <b>Rapor türü</b>", "30 Kasım 2026"), footer=("Rapor adı", "1"))
Path("rapor.html").write_text(R.document("Rapor adı", [s1], palette="deniz", font="sade"), encoding="utf-8")
```

```
belge pdf rapor.html rapor.pdf                # koyu (varsayılan)
belge pdf rapor.html rapor-baski.pdf --tema acik   # yazdırma için açık tema
belge kontrast rapor.html                     # metin/zemin kontrastı (gövde ≥ 7:1, diğerleri ≥ 4,5:1)
belge metin denetle rapor.html                # yapay dil, iç ayrıntı, ilk sayfa denetimi (çıkış kodu 1 = kaldı)
belge metin karsilastir eski.html yeni.html   # işaret sayıları yan yana
belge onizleme rapor.pdf on                   # sayfalara bak
```

## Seçimler: her rapor kendi görünüşünü seçer

- **Palet** (`palette=`): `deniz` (mavi; teknik, ürün, rakip), `kehribar` (sıcak; para, zaman, tempo), `adacayi` (yeşil; sağlık, çevre, süreç). Tek vurgu rengi, gerisi gri. Üçü de dataviz doğrulayıcısından koyu ve açık temada geçti.
- **Yazı** (`font=`): `sade` (Segoe UI başlık) ya da `editoryal` (Georgia başlık; anlatı, kısa rapor).
- **Kapak**: başlık + sayı kartları (`stat_cards`) ya da raporun cevabı tek sayıysa `cover_number`.

## Yapı taşları: içerik neyse onu seç (FT görsel sözlüğü)

| Ne göstermek istiyorsun   | Yapı taşı                                                         |
| ------------------------- | ----------------------------------------------------------------- |
| Sıralama, büyüklük        | `bar` (yatay, 0'dan), `dot` (hafif, çok kalem)                    |
| Zaman içinde büyüklük     | `column` (dikey), `small_multiples` (birkaç seri, ortak ölçek)    |
| Olaylar sırası            | `timeline` (etiketler çakışmayan şeride yerleşir)                 |
| Parça-bütün (≤ 5 parça)   | `part_whole`; küçük sayılar tek tek: `unit_chart`                 |
| İki eksenli karşılaştırma | `matrix` (önem × büyüklük gibi), `columns`                        |
| Tek manşet sayı           | `stat_cards`, `cover_number`                                      |
| Ekran görüntüsü anlatımı  | `annotated_image` (numaralı işaret + liste), `gallery`            |
| Var / kısmen / yok        | `chip("var")`, `chip("kismen")`, `chip("yok")`; anlamı yazı taşır |

Kurallar: grafik başlığı bulgu cümlesi; seri doğrudan etiketli; altında `source_note=` (kaynak, tarih, grafik türü). Okurun alıntısı (yorum, kaynak metni) `class="alinti"` ile işaretlenir, metin denetimi onu saymaz.

Eski Türkçe adlar (`R.belge`, `R.sayfa`, `R.cubuk`, `palet=`, `baslik_=`, `kaynak_=` ...) takma ad olarak çalışmaya devam eder.
