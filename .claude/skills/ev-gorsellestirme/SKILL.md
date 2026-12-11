---
name: ev-gorsellestirme
description: EV3D projesinde 3D ev üretimi, Three.js/R3F sahne, görsel kalite, eşya (GLB) asset hattı, PlanJSON geometrisi veya plan import'u üzerinde çalışırken kullan. Birim/eksen kuralları, performans bütçesi, ışık ve post-process ayarları, asset doğrulama ve görsel QA adımlarını içerir.
---

# EV3D Görselleştirme Kuralları

Ayrıntılı spesifikasyon `docs/PROJE_DOKUMANI.md` dosyasındadır. Bu skill, her 3D işte akılda tutulacak kısa kurallardır.

## 1. Koordinat ve birim
- 1 birim = 1 metre. Yukarı ekseni +Y. Plan düzlemi XZ.
- PlanJSON 2D (x, y) → 3D `new Vector3(x, 0, y)`.
- Varsayılan duvar yüksekliği 2.7 m. Kalınlık: dış 0.25, iç 0.12. Göz yüksekliği 1.65 m.
- Kapı 0.9 × 2.1 m. Pencere 1.2 × 1.3 m, denizlik (sill) 0.9 m.

## 2. Geometri
- Duvar köşelerinde **miter join** kullan. Uçları üst üste bindirme.
- Kapı ve pencere boşluklarını **parçalı duvar** ile üret. CSG yalnızca yedek.
- UV'ler dünya ölçekli olsun (1 m = 1 UV).
- Duvar parçalarını malzeme gruplarıyla tek geometride birleştir (`mergeGeometries`).
- Collider'lar basit kutu olsun, mesh collider değil.

## 3. Görsel kalite reçetesi
- `toneMapping = AgXToneMapping`, `outputColorSpace = SRGBColorSpace`.
- Ortam ışığı: HDRI (`/assets/hdri/*.hdr`, 1k/2k).
- Güneş: DirectionalLight + PCFSoft gölge. Gölge kamerası evin sınır kutusuna oturtulur. `bias = -0.0005`, `normalBias = 0.02`.
- Post-process sırası: N8AO → Bloom (yüksek eşik) → SMAA → hafif Vignette.
- Malzemeler PBR, dokular KTX2, `anisotropy = 8`. Zeminde hafif clearcoat.
- Süpürgelik ekle (8 cm). Küçük detay, büyük gerçekçilik.

## 4. Performans bütçesi
- Draw call < 150 (50 eşyalı sahne). Masaüstü orta profilde 60 FPS, mobil düşük profilde 30+.
- Eşya GLB < 1.5 MB, < 30k üçgen. Doku ≤ 2048 (çoğunlukla 1024).
- Aynı eşyadan 3'ten fazla varsa InstancedMesh kullan.
- Düzenleme modunda `frameloop="demand"`.
- three, opencv, pdfjs ve web-ifc **lazy import** edilir.

## 5. Asset hattı (yeni eşya eklerken)
1. Blender'da normalize et: metre, Apply Scale, pivot tabanın ortasında, ön yüz +Z, malzeme slot isimleri katalogla aynı. (`tools/blender/normalize_asset.py`, Blender MCP bağlıysa doğrudan Blender'da da yapılabilir.)
2. GLB olarak dışa aktar.
3. Optimize et: `bash .claude/skills/ev-gorsellestirme/scripts/optimize_asset.sh girdi.glb cikti.glb`
4. Doğrula: `node .claude/skills/ev-gorsellestirme/scripts/validate_asset.mjs cikti.glb --w 2.1 --d 0.9 --h 0.85`
5. 256×256 WebP küçük resim üret ve `catalog.json`'a lisans ve kaynak bilgisiyle ekle.
Doğrulamayı geçmeyen asset kataloğa girmez.

## 6. Görsel QA (her görsel değişiklikten sonra)
- Playwright ile örnek evi aç (`/?sample=2+1`). Sabit 4 kamerada ekran görüntüsü al: maket kuzeydoğu, kuşbakışı, salon göz hizası, mutfak göz hizası.
- Kontrol listesi:
  - Köşelerde boşluk veya z-fighting yok
  - Gölge acne yok
  - Pencereden giren güneş gölgesi görünüyor
  - Eşyalar zemine oturuyor (havada değil, zemine gömülü değil)
  - Dokular doğru ölçekte (parke tahtası ~15–20 cm genişlikte)
  - Aşırı pozlama yok
- `tests/visual/baseline/` ile karşılaştır. Fark büyükse nedenini raporla.

## 7. Import kuralları
- Her importer PlanJSON döndürür ve `normalize()`'dan geçirir.
- Düşük güvenli elemanlar `confidence < 0.6` alır ve editörde sarı görünür.
- Resim analizi **tamamen yerel ve ücretsizdir**: ML duvar maskesi (onnxruntime-web) + OpenCV + tesseract.js OCR, opsiyonel yerel Ollama. Ağır işler Web Worker'da yapılır. Koordinatlar pikseldir, metreye dönüşüm kalibrasyondan sonra yapılır.
