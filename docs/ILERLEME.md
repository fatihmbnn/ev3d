# İlerleme

| Faz | Durum | Not |
|---|---|---|
| 0 | tamamlandı (2026-12-12) | pnpm monorepo, Vite 8 + React 19 + R3F, Tailwind 4 + shadcn, ESLint/Prettier, Vitest, Playwright, Hono API, skill'ler ve MCP'ler |
| 1 | tamamlandı (2026-12-12) | PlanJSON şeması, normalize, miter join, oda bulma, parçalı boşluk, zemin/tavan/süpürgelik, maket kamera |
| 2 | tamamlandı (2026-12-12) | Rapier yürüme, WASD + işaretçi kilidi, mobil joystick, kuşbakışı, animasyonlu mod geçişleri |
| 3 | tamamlandı (2026-12-12) | HDRI, gün saati güneşi + gölge, oda lambaları, N8AO/Bloom/AgX/SMAA/Vignette, KTX2 PBR malzemeler, kalite profilleri, PerformanceMonitor |
| 4 | tamamlandı (2026-12-12) | Konva 2D editör, tüm araçlar, snap, undo/redo, ana sayfa, "3D'ye Geç" |
| 5 | tamamlandı (2026-12-12) | Resim import: klasik CV + ONNX duvar modeli + Tesseract OCR, kanal birleştirme, güven puanı, ölçek, yükleme ekranı |
| 6 | tamamlandı (2026-12-12) | 43 eşyalık katalog (Poly Haven CC0 + Blender prosedürel), sürükle-bırak, duvar/köşe snap, döndürme halkası, çakışma, mesafe çizgileri, malzeme slotları, özellik paneli, instancing, geri al/yinele |
| 7 | tamamlandı (2026-12-12) | PDF (vektör + taranmış + sayfa seçici), DXF (katman eşleştirme + birim), DWG (yerel sunucu, LibreDWG), SVG, IFC (plan ve model modu), GLB/OBJ (doğrudan 3D); format algılama (magic byte) |
| 8 | tamamlandı (2026-12-12) | Projeler IndexedDB'de (otomatik kayıt 2 sn), Projelerim, `.ev3d.json` indir/aç, GLB dışa aktarma, 2× ekran görüntüsü, path tracing fotoğraf modu (500 örnek) |

## Faz 0 özeti
- Paketler: `apps/web` (Vite, boş R3F sahnesi), `apps/api` (Hono, `GET /api/health`, port 8787), `packages/plan-core` (şimdilik `planToWorld` koordinat yardımcısı + test).
- `pnpm dev` web (5173) + api (8787) birlikte; Vite `/api` isteklerini api'ye yönlendirir.
- Kurulan skill'ler (`.claude/skills/`): enzed/r3f-skills (11), cloudai-x/threejs-skills (13), openaec `threejs-impl-ifc-viewer`. Hepsinin SKILL.md'si incelendi; yalnızca doküman, betik/hook yok.
- MCP'ler (yerel kapsam, `~/.claude.json`): serena, blender, context7, playwright (eklenti olarak zaten vardı).

## Faz 1 özeti
- `packages/plan-core`: `schema.ts` (zod 4), `normalize.ts` (eksen, kaynak, birleştirme, T/+ bölme, boşluk yeniden bağlama, oda eşleme, uyarılar), `geometry.ts` (miter join, şerit kırpma, duvar parçaları, oda yüzleri, iç kenar poligonu, süpürgelik).
- `apps/web/src/features/viewer/house/`: `buildGeometry.ts` (tek duvar geometrisi + 2 malzeme grubu, zemin/tavan, süpürgelik), `House.tsx`, `materials.ts` (geçici renkler).
- `Viewer.tsx`: maket (Orbit), `frameloop="demand"`, AgX, güneş + gökyüzü ışığı, PCF gölge. QA kameraları: `?cam=maket-kd|kusbakisi|salon|mutfak`.
- Örnek: `apps/web/public/samples/daire-2-1.json` (varsayılan açılır, `?sample=2+1`).
- Testler: 46 birim testi (L, T, ince gövdeli T, +, çerçeve, boşluklu duvar hacmi, oda bulma, iç kenar, süpürgelik, örnek plan), 1 E2E.

## Faz 2 özeti
- `plan-core/colliders.ts`: duvar parçalarından kutu collider'lar.
- `viewer/controls/`: `playerPhysics.ts` (hareket, karakter adımı), `walkInput.ts`, `CameraRig.tsx` (CameraControls, mod geçişleri, lens/near), `WalkMode.tsx` (oyuncu, ESC/işaretçi kilidi, dev kancaları; çizilmiş evde çarpışma plan-core `slideCircle`), `ModelBody.tsx` (3D model planlarında Rapier kapsülü), `TouchControls.tsx` (nipplejs + dokunmatik bakış).
- `store/viewerStore.ts` (zustand): mod, spawn, walkReady, canvas.
- Üst bar: Maket / Kuşbakışı / Gez. Gez HUD'u: nişangah + "ESC: çık" (mobilde "Çık").
- Testler: 66 birim (Rapier ile duvar/kapı/pencere senaryoları dahil), 4 E2E (masaüstü duvar-kapı-ESC, kuşbakışı, Pixel 7 emülasyonunda joystick ile kapıdan geçiş).

## Faz 3 özeti
- Asset hattı: `pnpm assets:textures` (Poly Haven CC0 indir → KTX2 kodla → `apps/web/public/assets/`), `materials.json` manifesti (gerçek boyut, lisans, yazar).
- `viewer/lighting/`: `sun.ts` (gün saati modeli), `lamps.ts` (oda başına tavan lambası), `Lighting.tsx` (HDRI, güneş + oturtulmuş gölge kamerası, lambalar, iç mekân pozlaması).
- `viewer/Effects.tsx` (lazy): N8AO → Bloom → AgX → SMAA → Vignette. `viewer/quality/qualityProfiles.ts` (§8.5), PerformanceMonitor ile otomatik düşürme.
- `house/textureLibrary.ts` + `materials.ts`: KTX2 dokulu PBR, zeminde clearcoat, sıva normal haritalı boya.
- Arayüz: sağ altta Gün saati (kaydırıcı + Sabah/Öğle/Akşam/Gece) ve Kalite (Otomatik/Düşük/Orta/Yüksek).
- URL: `?time=`, `?quality=`, `?qa=1`, `?stats=1`. Playwright headless'ta donanım GPU'su kullanıyor.
- Görsel QA (3. tur): 4 kamera + gece ✅; orta profil 1600×900 DPR 1.5'te maket ve Gez 60 FPS (tavan). Bu görüntüler kullanıcı onayıyla `tests/visual/baseline/` olarak kaydedildi.
- Testler: 82 birim, 4 E2E.

## Faz 4 özeti
- Akış (§13): ana sayfa (`/`) → "Boş plan çiz" / "Örnek ev ile dene" → 2D düzeltme (`?edit`, `?edit=new`, `?edit=sample`) → "3D'ye Geç" (`?view=draft`) → "2D'de düzenle" ile geri. `?sample=2+1` doğrudan 3D açmaya devam eder (testler ve QA).
- `features/plan-editor/model/` (saf, Vitest): `commands.ts` (duvar ekle/taşı/böl/sil, köşe taşı, kapı/pencere ekle/kaydır/güncelle/sil, oda güncelle, ölçek kalibrasyonu; her komut `normalizeFloor` çalıştırır), `snap.ts` (uç nokta > açı ışını × duvar > 45° açı > 5 cm ızgara), `hit.ts`, `history.ts` (geri al/yinele, sürükleme tek adım), `view.ts`, `symbols.ts` (kapı yayı, pencere camı), `draft.ts` (localStorage taslak), `exportCheck.ts`.
- Arayüz: `PlanCanvas.tsx` (react-konva; ızgara, altlık görüntüsü, odalar + alan, duvar ayak izleri, kapı/pencere sembolleri, kırmızı açık uçlar, düşük güven sarı, canlı uzunluk/kalınlık, snap göstergesi), `Toolbar.tsx`, `PropertiesPanel.tsx` (duvar/kapı/pencere/oda özellikleri, kalibrasyon, altlık görüntüsü opaklık/döndür/kaydır), `EditorScreen.tsx` (kısayollar, otomatik kayıt, "3D'ye Geç" uyarı diyaloğu), `app/HomeScreen.tsx`, `app/route.ts`.
- Kısayollar: V seç, W duvar, B böl, X sil, D kapı, P pencere, R oda, K kalibre; Del; Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y; Boşluk + sürükle kaydır; çizerken rakam + Enter uzunluk, Esc / çift tık / sağ tık bitir, Alt snap kapalı.
- Kabul: E2E boş tuvalden 8×6 m, 3 odalı, 2 kapı + 1 pencereli evi çizip 3D'ye aktarıyor ve geri dönüyor (~2 sn; insan için ~20 tıklama + 4 uzunluk).
- Testler: 118 birim, 6 E2E. Ana bundle 428 KB gzip; editör (Konva dahil) ayrı 113 KB chunk.

## Faz 5 özeti
- Akış: ana sayfada "Planını yükle" (sürükle bırak / tıkla; PNG, JPG, WebP, HEIC) → "Plan analiz ediliyor" ekranı (adım + % ilerleme) → özet (duvar/kapı/oda sayısı, ölçek kaynağı, kanal durumları, uyarılar) → "Düzeltmeye geç" ile 2D editör (altlık görüntüsü, sarı = düşük güven) → 3D.
- `packages/importers` (saf TS, Vitest): `image/raster.ts` (gri, Bradley + Otsu eşik, mesafe dönüşümü, morfoloji), `paper.ts` (kâğıt köşesi + homografi), `wallMask.ts`, `skeleton.ts` (Zhang-Suen), `graph.ts` (iskelet grafiği, RDP), `regularize.ts` (eğim düzeltme, eksene oturtma, hat birleştirme, uç yakalama), `openings.ts` (kapı yayı + kanat, pencere çizgileri, geçit), `toPlan.ts` (PlanJSON + normalize), `ml.ts` (model girdisi/çıktısı), `ocr/parse.ts` (oda adı sözlüğü, ölçü kalıpları, alan yazısı eleme, ölçü zincirinden ölçek), `pipeline.ts` (kanal birleştirme, güven, ölçek seçimi), `score.ts` (isabet ölçümü).
- `apps/web/src/features/import/`: `decode.ts` (HEIC → JPEG, en çok 4000 px), `analysis.worker.ts` (CV + ML Web Worker'da), `wallModel.ts` (onnxruntime-web WASM, model Cache Storage'da), `ocr.ts` (tesseract.js, tur+eng yerel), `importImage.ts`, `ImportScreen.tsx`. Editörde sarı duvar için "Doğru" ve "Hepsi doğru" onayı.
- Yerel dosyalar (git dışı): `apps/web/public/models/wall-seg-int8.onnx` (44 MB, `pnpm ml:export`), `apps/web/public/tessdata/{tur,eng}.traineddata` (8.7 MB, `pnpm ocr:data`). ORT ve Tesseract WASM/worker dosyaları `vite-plugin-vendor.ts` ile paketlerden yerelden sunuluyor; COOP/COEP header'ları eklendi.
- Test seti: `tests/fixtures/plans/` altında 9 sentetik plan (`pnpm fixtures:generate`): temiz ×2, ilan, eğik telefon fotoğrafı, el çizimi, taranmış, renkli, mobilyalı, ölçüsüz. İsabet raporu: `tests/fixtures/plans/RAPOR.md` (`pnpm importers:score`, `pnpm dev` açıkken).
- Sonuç: temiz planlarda 40/40 duvar doğru; tüm sette 83/84 duvar, 105/106 kapı/pencere, fazla duvar yok; ölçek hatası ≤ %1.2. Analiz ~18 sn (ML açık, tek thread), ML kapalı ~1–2 sn.
- Testler: 142 birim, 8 E2E (yeni: yerel import → editör → 3D, hiç dış istek yok; model 404 iken CV + OCR ile devam).

## Faz 6 özeti
- Asset hattı (`pnpm assets:furniture`, `pnpm assets:thumbs`): Poly Haven'dan 30 model (1k glTF, `tools/assets/.cache`, git dışı) + Blender'da üretilen 13 eşya (`tools/blender/procedural_furniture.py`: yatak ×2, gardırop, mutfak alt/üst/eviye dolabı, buzdolabı, klozet, lavabo, küvet, duş, halı, TV). `build_furniture.mjs` (gltf-transform): pivot taban ortası, ön +Z, birleştirme, üçgen bütçesi (küçük 5k / orta 15k / büyük 30k), ana malzeme slotu `ana`, prosedürel eşyalarda detay malzemeleri palete katlanıyor, KTX2 + meshopt, ≤1.5 MB; ölçüler config'e göre ±%5 doğrulanıyor. 43/43 `validate_asset` geçti; toplam 28 MB, en büyük 1.50 MB, en çok 26k üçgen. Küçük resimler 256×256 WebP, uygulamanın kendi yükleyicisiyle (`thumbs.html`, yalnızca dev).
- `apps/web/public/assets/catalog.json`: 9 kategori, 43 eşya (ölçü, yerleşim tipi, duvar snap, montaj yüksekliği, malzeme slotları ve seçenekleri, lisans, kaynak, yazar).
- `plan-core/furniture.ts` (saf, 21 test): ayak izi, SAT çakışma (eşya-eşya ve eşya-duvar; halılar çakışmaz), duvar ve köşe snap (köşede eşyanın zaten sırtını verdiği duvar öncelikli), 15° açı snap, taban yüksekliği (zemin / yüzey üstü / duvar / tavan), en yakın duvara mesafe (kapı boşluğundan geçer), boş yer arama, ekle/güncelle/sil/çoğalt komutları, kilit. Şemaya `FurnitureInstance.locked` eklendi.
- `apps/web/src/features/furniture/`: `CatalogPanel` (arama, kategori, sürükle-bırak veya tıkla-ekle, Lisanslar), `FurnitureLayer` (aynı eşyadan 2+ kopya InstancedMesh, seçili eşya ayrı; ayak izi + kutu çizgisi, döndürme halkası, mesafe çizgileri ve cm etiketleri; çakışmada kırmızı, bırakınca geri döner), `FurniturePanel` (malzeme seçenekleri, X/Z/açı, Çoğalt, Kilitle, Sil), `furnitureStore` (geri al/yinele, sürükleme tek adım, taslağa kayıt), kısayollar (Ctrl+Z, Ctrl+Shift+Z/Ctrl+Y, Del, Ctrl+D, R = 90°, Shift = serbest döndürme, Alt = snap kapalı, Esc).
- Örnek: `?sample=2+1-esyali` (50 eşya, `tools/fixtures/furnished_layout.json` → `EV3D_WRITE_SAMPLE=1` ile üretiliyor); ana sayfadaki "Örnek evi doğrudan 3D'de aç" artık eşyalı örneği açıyor.
- Kabul: 50 eşyalı sahne orta profil 1280×720'de 60.0 FPS (10 sn ortalama), 142 draw call/kare (tüm geçişler, gölge dahil), 555k üçgen/kare. Tüm işlemler (ekle, taşı, döndür, malzeme, çoğalt, kilit, sil) E2E'de tek tek geri alınıp yineleniyor.
- Görsel QA: eşyasız baseline regresyonu temiz (5 kamera, fark yalnızca araç çubuğundaki "2D'de düzenle" düğmesinde, %0.19). Eşyalı örnekte 5 kamera geçti; bulunan tablo camı, mutfak üst dolabı ve kısa eşya gölgesi sorunları düzeltildi. Mutfak güney penceresinin denizliği (0.9 m) tezgâh hizasında olduğu için tezgâh devamı gibi görünüyor.
- Testler: 170 birim, 11 E2E. Ana bundle 468 KB gzip.

## Faz 7 özeti
- Akış: ana sayfa artık resim, PDF, DXF, DWG, SVG, IFC, GLB/glTF, OBJ kabul ediyor. Tür dosyanın ilk baytlarından algılanıyor (`importers/detect.ts`, uzantı yalnızca OBJ için). Yükleme ekranı yalnızca kullanıcının cevaplayabileceğini soruyor: PDF sayfası (çok sayfalıysa küçük resimlerle), DXF katman anlamları ("Bu katman nedir?": Duvar/Kapı/Pencere/Yazı/Yoksay) ve çizim birimi, IFC modu (Plana çevir / Modeli olduğu gibi göster). Planlar 2D düzeltme ekranına, modeller doğrudan 3D'ye gidiyor.
- `packages/importers/src/vector/` (saf, ortak vektör hattı): `drawing.ts` (çizim tipleri, katman adı sınıflandırma, `$INSUNITS`, birim tahmini), `analyze.ts` (duvar yüzü çiftleri → merkez çizgisi, kalın çizgiler → duvar, ölçek: dosya birimi > kapı yayı (0.9 m) > dış duvar kalınlığı (0.25 m), eğim düzeltme, boşluk sınıflandırma: yay → kapı, 2+ cam çizgisi → pencere, serbest uçlu boşluk → geçit; `buildPlan` ile PlanJSON), `dxf.ts` (dxf-parser, blok INSERT'leri dönüşümleriyle açılıyor, MTEXT temizleme), `svg.ts` (bağımlılıksız SVG okuyucu: transform, path komutları, yaylar, metin; dolgulu koyu şekil kenarları = duvar yüzü), `pdf.ts` (pdf.js operatör listesi: CTM, çizgi kalınlığı, dolgu rengi, Bézier → yay; metin; taranmış sayfa tespiti).
- `packages/importers/src/ifc/`: `read.ts` (web-ifc: duvar, kapı, pencere, dolgusuz boşluk, IfcSpace ayak izleri; kat yükseklikleri birim tahminiyle), `toPlan.ts` (en küçük alanlı dikdörtgen → duvar ekseni + kalınlık, uçları kesişen duvara oturtma, kapı/pencereyi en yakın duvara bağlama, IfcSpace adları → oda adları, kat başına floor). `model/analyze.ts`: birim (yükseklikten), zemin yüksekliği (taban alanının ≥ ¼'ü ve en büyüğün ≥ ½'si olan en alçak yatay yüzey), sınırlar.
- `apps/api`: `POST /api/convert-dwg` (magic byte `AC10xx`, 20 MB, geçici klasör + her durumda silme, 60 sn zaman aşımı, `DWG2DXF_PATH`). Araç yoksa 501 + "DXF veya PDF olarak dışa aktarın". Kurulum: `tools/dwg/README.md`. API portu artık `API_PORT` (PORT'u araçlar web sunucusu için veriyor).
- `apps/web`: `features/import/formats.ts` (format başına içe aktarma; pdf.js worker ve web-ifc WASM yerelden, tek thread), `ImportScreen.tsx` (adım makinesi), `features/model/` (IndexedDB model deposu, GLB/OBJ içe aktarma, IFC geometrisi → GLB, `ModelHouse`, Gez'de model üçgenlerinden trimesh collider). Şema: `PlanSource.model` (anahtar, birim ölçeği, öteleme, boyut); model planlarında duvar yok, ayak izi tek oda ("Model") olarak eşya ve gezinme için kullanılıyor; `floorBounds` duvarsız katlarda oda sınırını kullanıyor.
- Test seti: `tests/fixtures/formats/` (`pnpm fixtures:formats`), 13 dosya, hepsi 4 temel plandan üretilmiş ve `expected.json`'lu: DXF ×2 (mm + adlı katmanlar + blok kapılar; cm + birim yok + bilinmeyen katman + patlatılmış kapılar), DWG ×2 (aynıları `dxf2dwg` ile), SVG ×2 (kalın çizgi; dolgulu poligon + grup dönüşümü), PDF ×3 (vektör, taranmış, kapak + plan 2 sayfa), IFC ×2 (IFC4 m; IFC2X3 mm), GLB ×2 (m; cm + 1.2 m yükseltilmiş).
- Kabul: her format en az 2 fixture ile E2E'de (15 test). Vektör formatlarında tüm fixture'larda duvarlar 10/10, kapı/pencereler tam, oda sayısı ve adları tam; DWG gidiş-dönüşü DXF ile aynı sonuç. Hiçbir testte dış istek yok.
- Testler: 208 birim (+1 koşullu), 27 E2E. Ana bundle 469 KB gzip; pdf.js (134 KB + worker), web-ifc (424 KB + 1.7 MB WASM), dxf-parser ve içe aktarma ekranı ayrı, yalnızca dosya seçilince yükleniyor.

## Faz 8 özeti
- Kayıt (`features/projects/`): her plan bir proje. `idb-keyval` deposu `ev3d-projects`; anahtarlar `meta:<id>` (ad, tarih, küçük resim, oda/eşya sayısı, model anahtarı), `plan:<id>`, `view:<id>` (kamera modu, konum, hedef, gün saati). Açık proje localStorage `ev3d.currentProject` ve adreste `p=<id>`; sayfa yenilenince proje, eşyalar, kamera ve saat geri geliyor. Eski `ev3d.draft.v1` taslağı bir kez projeye taşınıyor. Otomatik kayıt 2 sn debounce; ekrandan çıkarken, sekme gizlenince/kapanırken hemen yazıyor. Plan ve görünüm önce, küçük resim ardından ayrı yazılıyor (kapanan sekme resmi beklemiyor). Üst barda "Kaydedilecek… / Kaydediliyor… / Kaydedildi".
- Ana sayfa: "Son projeye devam et (ad)" ve "Projelerim". Projelerim: küçük resimli liste; 3D, 2D, Adlandır, Kopyala, İndir, Sil (onaylı; kullanılmayan model dosyaları da siliniyor), "Dosyadan aç (.ev3d.json)". Örnekler kendiliğinden proje olmuyor: "Kaydet" "(kopya)" adıyla proje oluşturuyor. Editör "Yeni plan"/"Örnek" ile açılınca hemen proje oluşturup adresi ona bağlıyor.
- `.ev3d.json` (`fileFormat.ts`, zod): `format`, `version: 1`, plan, görünüm, kullanılan katalog eşyaları (ad, kaynak, lisans), model planlarında model dosyası (base64). Açarken katalogda olmayan eşyalar bildiriliyor; başka dosyalar Türkçe hatayla reddediliyor.
- Dışa aktar menüsü: proje dosyası, GLB (GLTFExporter; ev + eşyalar, InstancedMesh tek tek nesnelere açılıyor, KTX2 dokular `WebGLTextureUtils` ile PNG'ye çevriliyor, en çok 2048 px; yardımcı çizgiler/seçim dışarıda), ekran görüntüsü (kalite profilinden bağımsız 2× DPR ile birkaç kare, post-process sonrası okunuyor, PNG).
- Fotoğraf modu (`features/photo/`, §8.6): three-gpu-pathtracer 0.0.28 `WebGLPathTracer`. Kamera dondurulup arayüz gizleniyor; sahnenin kopyası hazırlanıyor: instancing açılıyor, çok malzemeli mesh'ler grup başına mesh'e bölünüyor, nicemlenmiş (meshopt) özellikler float'a çevriliyor ve her mesh kendi geometrisini alıyor (tracer birleştirmede bunlar olmadan ev ±1 m'ye eziliyor ve malzemeler kayıyordu), yanmayan lambalar gizleniyor. 6 sekme, `filterGlossyFactor` 0.5, ardından kenar koruyan yumuşatma (`DenoiseMaterial`). Panel: "n / 500 örnek · s sn", ilk açılışta "Işık hesaplayıcı hazırlanıyor…", bitince "PNG indir".
- Küçük resim: görüntüleyicinin post-process'ten çıkan bir sonraki karesi kopyalanıyor (`captureFrame`), editörde planın SVG çizimi. İlk sürümde sahne AgX ile yeniden çiziliyordu; bu tüm malzemeleri yeniden derletip ilk kayıtta ana thread'i ~6 sn donduruyordu (E2E yakaladı).
- Kabul: (1) E2E: kanepe taşınıyor, kamera ve saat değiştiriliyor, 2 sn içinde "Kaydedildi"; düz yenilemede 50 eşya, kanepe konumu, kamera (14, 6, 2) ve 18:30 geri geliyor; editör planı da yenilemede kalıyor. (2) E2E: fotoğraf 500/500 örnek, PNG iniyor; gürültü (250 ve 500 örnek görüntülerinin farkının RMS'i, 8 bit) 2.14 < 2.5 (maket). Salon iç görünümünde aynı ölçü 3.1.
- Süre (RTX 4060 Laptop, ANGLE/D3D11): shader derlemesi ilk seferde ~110–120 sn (tarayıcı önbelleğe alıyor; aynı profilde sonraki fotoğraflarda ~0 sn), sonra ~15 örnek/sn: 500 örnek maket 960×640'ta ~30 sn, salon ~70 sn.
- Testler: 224 birim (+1 koşullu), 32 E2E (5 yeni: yenileme, editör yenileme, Projelerim, dışa aktarma + dosyadan açma, fotoğraf). Görsel QA: 5 baseline kamerasında 3D sahne birebir aynı (üst bar altında %0.00 fark); fark yalnızca yeni üst bar düğmeleri (%0.19). Ana bundle 477 KB gzip; Projelerim, fotoğraf modu (path tracer) ve GLTFExporter ayrı ve lazy.

## Gerçek plan çalışması (2026-12-13 – 2026-12-23)
- Hedef: kullanıcının renkli CAD ekran görüntüsü (`tests/fixtures/real/daire-3-1-cad.png`, 554×711, 3+1 daire) tüm duvarları, odaları, adları, alanları, kaplamaları ve kapı/pencere ölçüleriyle doğru okunsun. Doğru cevap `daire-3-1-cad.expected.json`; ölçüm `node tools/fixtures/score_real.mjs` (`pnpm dev` ve Ollama açıkken), rapor `tests/fixtures/real/RAPOR.md`. Görsel 2026-12-23'te kullanıcının isteğiyle repodan silindi (git geçmişinde duruyor); yeniden ölçmek için aynı adla bu klasöre kopyalanır, `.gitignore` onu dışarıda tutar.
- Eklenenler: renkli kontur duvar maskesi ve küçük görüntüyü büyütme; yerel görsel dil modeli kanalı (Ollama `qwen3-vl:4b-instruct`, API üzerinden); oda yazı blokları (ad + alan + kaplama), kapı/pencere ölçü etiketleri; alan yazılarından ölçek (net alan); adsız odalar için ikinci tur; açık köşe/uç kapatma, paralel ince çizgi temizliği; etiketten boşluk ekleme; etiket uygunluk kuralları.
- Sonuç (2026-12-23, uygulama yolu, model açık): 14 odanın **13'ü** ad + net alan ±%10 + kaplama ile doğru, yazılı alanlı 11 odanın hepsi ±%5 içinde. **Kapı 15/15, pencere 4/4**. Başlangıçta 0/14 (2026-12-13'te 11/14).
- Kalanlar: "Lv." yazısı bu çözünürlükte okunamıyor, oda "Oda N" kalıyor (alanı doğru: 2.25 m²). Daire dışındaki merdiven holünden iki fazla oda geliyor (Oda 5, Oda 12), 2D ekranda silinebilir. Kapı/pencere ölçü etiketlerinin çoğu yanlış okunduğu için genişlikler çizimden alınıyor, yükseklikler çoğunlukla varsayılan (2.1 m). İçe aktarma model açıkken ~4–10 dk sürüyor (bilgisayarın yüküne göre).
- Modelin okuması çalıştırmadan çalıştırmaya biraz değişiyor; aynı kodla bir koşu, yük altında bir parça kaybolduğu için 11/14 verdi. Kaybolan parça artık yeniden deneniyor.
- Sentetik set gerilemedi: temiz duvarlar 40/40, eğik fotoğraf planında odalar 4/6 → 6/6, el çizimi 3/7 → 7/7 duvar (kontur yolu yalnızca ince çizgili CAD çizimlerine açılıyor).

## Çizimden eşyalı maket (2026-12-23)
- Hedef: broşür tarzı bir kat planı yüklenince, örnek gösterilen gönderideki gibi eşyalı ve bitmiş görünen maket çıkması.
- Okuma: balkon ve korkuluk, sürgülü cam kapı, çizilmiş eşya sembolleri (yatak, dolap, koltuk, masa, mutfak, banyo, bitki, halı), adsız odaların eşyadan adlandırılması, renkli CAD çizimlerinde komşu duvar kalıntılarının atılması.
- 3D: gerçek kapı/pencere/korkuluk doğraması, koyu duvar kesiti, balıksırtı parke, çizim modelin altında kâğıt olarak, daha canlı ton. Katalog 43 → 61 eşya (18 yeni Blender modeli; hepsi `validate_asset.mjs`'den geçti).
- "Boş odaları döşe" düğmesi (Eşyalar paneli) eşyası çizilmemiş odaları türüne göre döşüyor.
- Broşür planı (`10-brosur-3-1`, sentetik): 13/13 duvar, 13/13 kapı/pencere, 8/8 oda, 39/39 eşya; tarayıcıda uçtan uca test ediliyor (`e2e/import.spec.ts`).
- Kullanıcının gerçek planı (uygulama yolu, yerel model açık, ~3 dk): **14/14 oda** (ad + alan + kaplama), **15/15 kapı, 4/4 pencere**, 14 eşya sembolü. Rapor `tests/fixtures/real/RAPOR.md`.
- Sentetik set: temiz planlarda 53/53 duvar, fazla duvar yok. 50 eşyalı sahne orta profilde 60 FPS, 144 çizim çağrısı.
- Görsel QA: 4 kamera + gece incelendi, hata yok. Görünüm bilerek değişti (%8–30 piksel farkı); `tests/visual/baseline/` 2026-12-23'te kullanıcı onayıyla yenilendi.

## Hareketli maket ve gece işleri (2026-12-23)
Her özellik ayrı commit, tek başına geri alınabilir.
- **Kurulma animasyonu** (`4a1afc5`): zemin, duvar, doğrama ve eşyalar çizimin üstünde sırayla beliriyor. İçe aktarmadan sonra bir kez, sonra "Kurulumu izle" ile.
- **Kapılar** (`2599e34`): Gez modunda yaklaşınca açılıp arkadan kapanıyor; E, tıklama ya da dokunmatik düğme elle açıp kapatıyor. Maket modunda da tıklanabiliyor.
- **Yürüme** (`9bfaa8b`): hızlanma ve yavaşlama yumuşak, hafif adım salınımı var, eşyaların içinden geçilmiyor.
- **Ev turu ve video** (`8d702e0`): "Evi gezdir" odaları kendisi dolaşıyor. Tur ve kurulma videosu indirilebiliyor (Chrome'da MP4, H.264 kodlayıcı yoksa WebM).
- **Alçalan ön duvarlar** (`c43fb87`): makette kameraya bakan dış duvarlar denizlik boyuna iniyor; GLB dışa aktarmada tam boy.
- **2D editörde eşya** (`efeaf4f`): sembol olarak görünüyor; taşıma, döndürme, silme ve geri alma var. Yeni eşya hâlâ 3D'de ekleniyor.
- **Dekor stilleri** (`e2f3131`): "Stil" tüm evi tek adımda giydiriyor, Ctrl+Z ile geri alınıyor.
- **Başka çizim tarzlarında eşya tanıma:** ilan görseli, el çizimi ve tarama (`97492ce`). Uygulamada broşürle birlikte dört eşyalı planda 134 çizilmiş eşyanın 133'ü tanınıyor, fazladan eşya yok. Ayrıntı `tests/fixtures/plans/RAPOR.md`.
- **Kullanıcının gerçek planı** gece sonundaki kodla yeniden ölçüldü (uygulama yolu, yerel model açık, 197 sn): 14/14 oda, 15/15 kapı, 4/4 pencere.
- **Telefon düzeni:** 3D ekranın bütün düğmeleri dik ve yatay telefonda erişilebilir.
- **Görsel QA:** 4 kamera + gece, onaylı baseline ile aynı (en fazla %0,01 fark).

## Açık sorunlar
- Eşya tanıma 12 sentetik planda (broşür, ilan, el çizimi, tarama, temiz, renkli) ve bir gerçek CAD planında ölçüldü. Gerçek ilan görsellerinde bazı semboller kaçabilir; kaçan oda "Boş odaları döşe" ile doldurulur ama eşyalar çizimdeki yerinde olmaz.
- Merdiven ve asansör 3D'de modellenmiyor; renkli CAD çiziminde dairenin dışında kalan merdiven holü plana alınmıyor.
- "50 eşya, 60 FPS" E2E testi başka ağır iş çalışırken eşiğin (58) altına düşebiliyor; tek başına 60.0.
- Blender MCP için Blender içinde `blender-mcp` eklentisinin (addon.py) kurulup "Connect" edilmesi gerekiyor (kullanıcı adımı).
- Ana bundle 469 KB gzip; lazy: Rapier 851 KB (Gez), web-ifc 424 KB, pdf.js 134 KB, post-process 185 KB, editör 113 KB.
- Vite, basis transcoder'ı `assets/` altına da hash'li kopyalıyor (dist'te ~585 KB fazlalık); `/basis/` kopyası kullanılıyor.
- Küçük: süpürgelik üst kenarında DPR 1'de hafif kesiklik; gece dış görünüm çok karanlık (ay ışığı denenebilir); `THREE.Clock` uyarısı r3f'ten, D3D X3595 shader uyarısı (N8AO).
- Mod geçişi Gez'e ~2 sn sürüyor (ilk seferde Rapier yüklemesi dahil); istenirse kısaltılabilir.
- COOP/COEP header'ları eklendi ama ORT bir worker içinde çalışınca WASM thread'leri takılıyor (onnxruntime-web 1.31, `proxy: true` ile de); analiz worker'ında tek thread (~15 sn/çıkarım, ana thread'de 4 thread ~4 sn). WebGPU bu modelde çalışmıyor (`ceil_mode` MaxPool desteklenmiyor). Production barındırmada da COOP/COEP gerekli.
- Resim import: ML modeli sentetik sette isabeti artırmıyor (CV zaten tam); katkısı güven puanında. Gerçek ilan/foto planlarıyla ölçülmeli (kullanıcı planları eklenebilir). Fotoğraf fixture'ında hol saplama duvarı ve küçük odaların adları kaçıyor; küçük yazılı oda adları (Banyo, WC, Hol) OCR'da sık kaçıyor.
- Resim import kapsam dışı kalanlar: kâğıt köşesi bulunamazsa elle 4 köşe işaretleme. Model lisansı ticari olmayan kullanım (KARARLAR).
- Yerel görsel dil modeli (Ollama `qwen3-vl:4b-instruct`) yalnızca `pnpm dev` (API) çalışırken ve Ollama kuruluyken kullanılıyor; parça başına ~20 sn, küçük ekran görüntüsünde ~4–6 dk. Model yoksa Tesseract'a dönülüyor (küçük CAD yazılarını okuyamıyor).
- Context7 eklenti sürümü (`plugin:context7`) kimlik doğrulama istiyor; proje kapsamındaki `context7` MCP'si ve `ctx7` CLI çalışıyor.
- Editör: tek kat düzenleniyor (çok katlı planlarda ilk kat). Altlık görüntüsü data URL olarak planın içinde (artık IndexedDB'de, localStorage kotası sorunu kalktı); `.ev3d.json` dosyasını büyütüyor.
- Editör: duvar silinince kapanmayan odanın adı kaybolur (oda yeniden kapanınca "Oda N" olur). Dokunmatik çizim ve mobil düzen sınırlı.
- Görsel QA baseline'ı yalnızca 3D sahneyi kapsıyor; Faz 4'te 3D kodu değişmedi, 2D editör için baseline yok.
- 2D editörde yeni eşya eklenemiyor (yalnız düzenleme). Örneklerde (`?sample=`) yapılan değişiklikler "Kaydet"e basılmadan saklanmıyor.
- Eşya: ölçek tutamacı yok (yalnızca döndürme), dokunmatik sürüklemede iki parmak döndürme yok, çoklu seçim yok. Kumaş seçenekleri ana malzemenin rengini değiştiriyor (ayrı kumaş dokusu yok).
- Görsel QA baseline'ı eşyasız örneği kapsıyor; eşyalı görünümler için baseline yok.
- Vektör import (DXF/SVG/PDF) yalnızca eksene paralel duvarlarda kapı/pencere arıyor; eğik duvarlar korunuyor ama üstlerindeki boşluklar bulunmuyor. Eğri duvarlar (ARC duvar katmanında) desteklenmiyor. DIMENSION varlıkları okunmuyor (ölçek dosya biriminden).
- DXF içe aktarma raporundaki duvar sayısı birleşim noktalarında bölünmüş parçaları sayıyor (ör. 10 gerçek duvar için 21).
- IFC: IfcDoor menteşe yönü yalnızca IFC4 `OperationType`'tan; IFC2X3'te sol varsayılıyor. Çok katlı IFC'de editör ilk katı düzenliyor. Eğri/çokgen duvarlar (min. alan dikdörtgeni uymayanlar) atlanıp uyarı veriliyor. Model modunda IFC stil renkleri kullanılıyor; renk tanımı olmayan dosyalarda kapı/pencere opak.
- GLB/IFC model modu 2D düzeltme ekranından geçmiyor (duvar yok); eşya duvar snap'i yok, eşyalar model içinde serbest. KTX2 dokulu GLB'ler içe aktarma ekranında okunamıyor (uyarı veriliyor). Harici dosyalı `.gltf` desteklenmiyor.
- DWG yalnızca `pnpm dev`/API çalışırken; LibreDWG her makinede elle kurulmalı (`tools/dwg/README.md`).
- Gerçek dünya dosyalarıyla (mimari ofis DXF/DWG'leri, ilan PDF'leri, Revit IFC'leri) henüz denenmedi; test seti sentetik.
- Fotoğraf modu: Windows'ta (ANGLE/D3D) ilk fotoğrafta path tracing shader'ının derlenmesi 1–2 dk sürüyor (panel bunu söylüyor; tarayıcı önbelleğe alıyor). BVH ana thread'de kuruluyor (büyük sahnede birkaç yüz ms takılma; `setBVHWorker` ile worker'a alınabilir). three-gpu-pathtracer 0.0.28'e sabitlendi: sonraki sürümler yalnızca WebGPU (KARARLAR). İç mekân görünümlerinde 500 örnekte hafif tanecik kalabiliyor (salon RMS 3.1); hemisphere ışığı tracer'da yok sayılıyor.
- Projeler: aynı projeyi iki sekmede düzenlemek son yazanın kazandığı bir durum (kilit yok). `.ev3d.json` model planlarında model dosyasını base64 taşıdığı için büyük olabiliyor. Bulut eşitleme/paylaşım yok (§10 dışı).
- `furniture.spec` FPS ölçümü tam E2E koşusunda bir kez 56 FPS verdi (eşik 58; GLB içe aktarma testlerinden hemen sonra); tek başına tekrarlarda 60.0. Gözlem altında.
