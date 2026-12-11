# EV3D — Herhangi Bir Ev Planından 3D Gezilebilir, Eşya Düzenlenebilir Web Uygulaması

> **Bu doküman Claude Code için yazılmıştır.** Projenin tek doğruluk kaynağıdır. Claude Code: işe başlamadan önce bu dosyanın tamamını oku, sonra §14'teki fazları **sırayla** uygula. Her fazın sonunda "Kabul Kriterleri"ni kontrol et, sağlanmadan sonraki faza geçme.

---

## 0. Özet

Kullanıcı bir ev planı yükler. Bu bir **fotoğraf/resim (PNG/JPG/WEBP/HEIC), PDF, DXF, DWG, IFC, SVG veya hazır 3D model (GLB/OBJ)** olabilir. Uygulama:

1. Planı **ortak bir ara formata (PlanJSON)** çevirir (duvarlar, kapılar, pencereler, odalar).
2. Kullanıcıya bir **2D düzeltme ekranı** gösterir: algılanan duvarlar planın üstüne bindirilir, kullanıcı ölçeği kalibre eder ve hataları düzeltir.
3. PlanJSON'dan **3D evi otomatik üretir** (duvarlar, kapı/pencere boşlukları, zemin, tavan).
4. Kullanıcı evde **birinci şahıs gezer** (WASD + fare / mobilde joystick), **kuşbakışı/maket (dollhouse)** görünümüne geçer.
5. **Eşya kataloğundan** mobilya ekler; eşyayı taşır, döndürür, duvara/zemine yaslar (snap), rengini/malzemesini değiştirir, siler ve çoğaltır.
6. Projeyi kaydeder/açar, ekran görüntüsü alır, GLB olarak dışa aktarır, "fotoğraf modu"nda fotogerçekçi kare üretir.

**Temel tasarım ilkesi:** Hiçbir import yöntemi %100 doğru değildir, özellikle resimden okuma. Bu yüzden her format **PlanJSON → 2D düzeltme ekranı → 3D** hattından geçer. Otomatik algılama işi hızlandırır, son sözü kullanıcı söyler.

---

## 1. Teknoloji Yığını

| Katman | Seçim | Not |
|---|---|---|
| Dil | **TypeScript (strict)** | Her yerde |
| Paket yöneticisi | **pnpm** | Monorepo workspace |
| Frontend | **Vite + React 19** | SPA |
| 3D | **three** (güncel r18x), **@react-three/fiber**, **@react-three/drei** | WebGLRenderer varsayılan; WebGPU opsiyonel (Faz 9) |
| Post-process | **@react-three/postprocessing** + **n8ao** (SSAO) | AgX tone mapping |
| Fizik/çarpışma | **@react-three/rapier** | Oyuncu kapsülü ve duvar çarpışması |
| Raycast hızlandırma | **three-mesh-bvh** | Seçim ve snap için |
| Duvar boşlukları | **three-bvh-csg** *veya* parçalı duvar üretimi (§7.2) | Parçalı üretim tercih edilir (daha hızlı) |
| Fotoğraf modu | **three-gpu-pathtracer** | Fotogerçekçi tek kare |
| State | **zustand** + **zundo** (undo/redo) + **immer** | |
| 2D editör | **react-konva** (Konva) | Plan düzeltme ekranı |
| UI | **Tailwind CSS** + **shadcn/ui** | Türkçe arayüz |
| Görüntü işleme | **@techstark/opencv-js** (Web Worker içinde) | Resimden duvar algılama (klasik CV) |
| Duvar segmentasyonu (ML) | **onnxruntime-web** (WebGPU, yoksa WASM) + CubiCasa5K ile eğitilmiş açık model | Tamamen ücretsiz, tarayıcıda, Web Worker içinde |
| Yazı okuma (OCR) | **tesseract.js** (`tur` + `eng` dil paketleri) | Oda isimleri ve ölçü yazıları; ücretsiz, tarayıcıda |
| Opsiyonel yerel VLM | **Ollama** + `qwen3-vl:8b` (kullanıcının kendi bilgisayarında) | Ücretsiz; varsa oda/kapı etiketlemeyi iyileştirir, yoksa atlanır |
| Ücretli API | **YOK** | Hiçbir dış ücretli servise bağımlılık yok |
| PDF | **pdfjs-dist** | Sayfayı resme çevir + vektör çizgileri oku |
| DXF | **dxf-parser** | |
| DWG | Sunucuda **LibreDWG** (`dwg2dxf`) veya ODA File Converter → DXF | |
| IFC | **web-ifc** + **@thatopen/components** | `web-ifc-three` KULLANMA (deprecated) |
| Yerel yardımcı sunucu | **Hono** (Node 22), *opsiyonel* | Sadece kendi bilgisayarında çalışır: DWG çevirme, Blender bake. Plan analizi bu sunucuya ihtiyaç duymaz |
| Kalıcılık | MVP: **IndexedDB** (`idb-keyval`). Sonra: Supabase | |
| Asset hattı | **Blender 4.x (headless)** + **@gltf-transform/cli** | Draco/Meshopt + KTX2 |
| Test | **Vitest** (birim), **Playwright** (E2E + ekran görüntüsü) | |
| Lint/format | ESLint + Prettier | |

---

## 2. Klasör Yapısı

```
ev3d/
├─ CLAUDE.md
├─ pnpm-workspace.yaml
├─ package.json
├─ .claude/
│  ├─ skills/ev-gorsellestirme/SKILL.md (+ scripts/)
│  └─ agents/ (plan-importer.md, asset-pipeline.md, visual-qa.md)
├─ docs/
│  └─ PROJE_DOKUMANI.md   ← bu dosya
├─ packages/
│  ├─ plan-core/           # PlanJSON tipleri, zod şeması, geometri yardımcıları (saf TS, test edilir)
│  │  ├─ src/schema.ts
│  │  ├─ src/geometry.ts   # duvar birleştirme, oda poligonu bulma, snap, kesişim
│  │  └─ src/normalize.ts  # import çıktısını temizleme (birleştirme, düzleştirme, dik açıya oturtma)
│  └─ importers/           # her format için PlanJSON üreticileri
│     ├─ src/image/        # opencv/onnx/tesseract worker'ları, vektörleştirme, birleştirici
│     ├─ src/image/ollama.ts # opsiyonel yerel VLM kanalı
│     ├─ src/pdf/
│     ├─ src/dxf/
│     ├─ src/ifc/
│     ├─ src/svg/
│     └─ src/index.ts      # detectFormat(file) → importer seçimi
├─ apps/
│  ├─ web/                 # Vite + React
│  │  ├─ src/
│  │  │  ├─ app/           # routing, layout
│  │  │  ├─ features/
│  │  │  │  ├─ upload/     # dosya yükleme + format algılama
│  │  │  │  ├─ plan-editor/# 2D Konva editörü (düzeltme + kalibrasyon)
│  │  │  │  ├─ viewer/     # R3F sahnesi
│  │  │  │  │  ├─ house/   # PlanJSON → mesh üretimi
│  │  │  │  │  ├─ controls/# FirstPerson, Orbit, TopDown
│  │  │  │  │  ├─ furniture/# yerleştirme, gizmo, snap
│  │  │  │  │  ├─ lighting/# ışık presetleri, gün saati
│  │  │  │  │  └─ effects/ # postprocessing
│  │  │  │  ├─ catalog/    # eşya kataloğu paneli
│  │  │  │  └─ photo-mode/ # pathtracer
│  │  │  ├─ store/         # zustand store'ları
│  │  │  └─ lib/
│  │  └─ public/assets/
│  │     ├─ furniture/     # optimize edilmiş GLB'ler
│  │     ├─ textures/      # KTX2 zemin/duvar dokuları
│  │     ├─ hdri/          # .hdr ortam haritaları (1k/2k)
│  │     ├─ models/        # duvar segmentasyon ONNX modeli (lazy)
│  │     └─ catalog.json
│  └─ api/                 # opsiyonel yerel yardımcı sunucu (DWG, bake)
│     └─ src/
│        ├─ routes/convert-dwg.ts
│        └─ routes/bake.ts           # (Faz 9) Blender headless bake
└─ tools/
   ├─ ml/
   │  └─ export_onnx.py      # segmentasyon modelini int8 ONNX'e çevirir
   ├─ blender/
   │  ├─ normalize_asset.py   # pivot tabana, metre, isimlendirme
   │  └─ bake_lightmaps.py    # (Faz 9)
   └─ assets/
      └─ optimize.sh          # gltf-transform hattı
```

---

## 3. PlanJSON: Ortak Ara Format (EN ÖNEMLİ BÖLÜM)

Tüm importer'lar **bunu** üretir. Tüm 3D üretimi **bunu** tüketir. Birimler **metre**. Koordinat sistemi: plan düzlemi **X (sağ) – Z (aşağı/güney)**, yukarı ekseni **Y**. 2D'deki (x, y) noktası 3D'de (x, 0, y) olur.

```ts
// packages/plan-core/src/schema.ts
import { z } from "zod";

export const Vec2 = z.object({ x: z.number(), y: z.number() });

export const Wall = z.object({
  id: z.string(),
  a: Vec2,                         // başlangıç (m)
  b: Vec2,                         // bitiş (m)
  thickness: z.number().default(0.2),   // iç duvar 0.1–0.15, dış duvar 0.2–0.3
  height: z.number().default(2.7),
  kind: z.enum(["exterior", "interior"]).default("interior"),
  confidence: z.number().min(0).max(1).optional(), // importer'ın güveni
});

export const Opening = z.object({
  id: z.string(),
  wallId: z.string(),
  type: z.enum(["door", "window", "passage", "sliding_door", "balcony_door"]),
  offset: z.number(),     // duvarın a noktasından boşluğun merkezine mesafe (m)
  width: z.number(),      // kapı ~0.8–0.9, pencere ~1.0–1.6
  height: z.number(),     // kapı ~2.1, pencere ~1.2–1.4
  sill: z.number().default(0),       // pencere için zeminden yükseklik (~0.9)
  swing: z.enum(["left", "right", "none"]).default("none"),
  swingSide: z.enum(["front", "back"]).default("front"),
  confidence: z.number().min(0).max(1).optional(),
});

export const Room = z.object({
  id: z.string(),
  name: z.string(),                 // "Salon", "Mutfak", "Yatak Odası 1"...
  type: z.enum(["living","kitchen","bedroom","bathroom","wc","hall","balcony","storage","other"]),
  polygon: z.array(Vec2),           // saat yönünün tersi, kapalı
  floorMaterial: z.string().default("parquet_oak"),
  wallMaterial: z.string().default("paint_white"),
  ceilingHeight: z.number().optional(),
});

export const FurnitureInstance = z.object({
  id: z.string(),
  catalogId: z.string(),
  position: z.object({ x: z.number(), y: z.number(), z: z.number() }),
  rotationY: z.number(),            // radyan
  scale: z.number().default(1),
  materialOverrides: z.record(z.string(), z.string()).default({}),
  roomId: z.string().optional(),
});

export const PlanSource = z.object({
  format: z.enum(["image","pdf","dxf","dwg","ifc","svg","glb","manual"]),
  fileName: z.string(),
  backgroundImage: z.string().optional(), // dataURL / blob key: 2D editörde altlık
  pixelsPerMeter: z.number().optional(),   // kalibrasyon sonucu
  imageTransform: z.object({ x: z.number(), y: z.number(), rotation: z.number() }).optional(),
});

export const Plan = z.object({
  version: z.literal(1),
  id: z.string(),
  name: z.string(),
  source: PlanSource,
  floors: z.array(z.object({
    id: z.string(),
    name: z.string(),               // "Zemin Kat"
    elevation: z.number().default(0),
    walls: z.array(Wall),
    openings: z.array(Opening),
    rooms: z.array(Room),
    furniture: z.array(FurnitureInstance),
  })).min(1),
  settings: z.object({
    defaultWallHeight: z.number().default(2.7),
    northAngle: z.number().default(0),   // güneş yönü için
    timeOfDay: z.number().default(14),   // 0–24
  }),
});
export type Plan = z.infer<typeof Plan>;
```

**Kural:** Importer'lar ham sonucu `normalize.ts`'ten geçirir:
- Uç noktaları 5 cm içinde olan duvarları **birleştir** (köşe kaynağı).
- Neredeyse yatay/dikey (±3°) duvarları **tam eksene oturt**.
- Aynı doğru üzerindeki çakışan duvarları **tek duvara indir**.
- Duvar çizgilerinden **kapalı oda poligonlarını bul** (planar graph'ta en küçük döngüler / half-edge yüz bulma).
- Boşlukları (opening) en yakın duvara bağla, `offset`'i hesapla.

---

## 4. Import Hattı: Format Bazında

`importers/src/index.ts` içindeki `detectFormat(file)` önce uzantıya, sonra **magic byte**'lara bakar (`%PDF`, `AC10xx` = DWG, `ISO-10303-21` = IFC, `glTF`, PNG/JPEG imzaları, `<svg`).

### 4.1 Resim (PNG / JPG / WEBP / HEIC, telefonla çekilmiş fotoğraf dahil) ★ Öncelikli

İki yöntem **birlikte** çalışır ve sonuçları birleştirilir:

**A) Ön işleme (tarayıcı, OpenCV.js, Web Worker):**
1. HEIC ise `heic2any` ile JPEG'e çevir. EXIF yönünü düzelt.
2. **Perspektif düzeltme:** Fotoğraf eğik çekildiyse kâğıdın 4 köşesini bul (Canny + `findContours` + `approxPolyDP`) ve `warpPerspective` uygula. Otomatik bulunamazsa kullanıcı 4 köşeyi elle işaretler.
3. Gri ton → `adaptiveThreshold` → gölge/kâğıt dokusunu temizle.
4. En uzun kenar 2000 px olacak şekilde ölçekle.

**B) Duvar ve eleman algılama: üç ücretsiz kanal, hepsi yerel**

Hiçbir ücretli API kullanılmaz. Ağır işler **Web Worker** içinde çalışır, böylece arayüz donmaz. Kullanıcıya adım adım ilerleme çubuğu gösterilir. Toplam süre orta bir bilgisayarda 10–60 saniye sürebilir; bu kabul edilebilir.

- **Kanal 1: ML duvar segmentasyonu (ana yöntem).**
  - CubiCasa5K veri setiyle eğitilmiş açık bir segmentasyon modeli **ONNX**'e çevrilip `onnxruntime-web` ile tarayıcıda çalıştırılır. WebGPU varsa onunla, yoksa WASM ile.
  - Aday modeller:
    - (1) Hugging Face `phungpx/RMBG-1.4-wall-segmentation-cubicassa`: duvar/arka plan ikili maskesi, 1024 px girdi.
    - (2) CubiCasa5K multi-task modeli: duvar, kapı ve pencere sınıfları ile köşe (junction) haritaları üretir.
  - Faz 5'in ilk işi: iki modeli fixture setinde dene, daha iyisini seç ve `tools/ml/export_onnx.py` ile ONNX'e çevir. Model dosyası `public/models/` altına konur, ilk kullanımda indirilir ve tarayıcı cache'inde (Cache Storage) saklanır.
  - **Lisans uyarısı:** Bu modellerin ve CubiCasa5K veri setinin lisansları ticari kullanımı kısıtlayabilir. Kişisel/öğrenci projesi için sorun yok; ticari hale gelirse lisans yeniden kontrol edilmeli veya kendi modelimiz eğitilmeli. Bu bilgi `docs/KARARLAR.md`'ye yazılır.
  - Büyük planlar 1024 px'lik **örtüşen karolara** bölünüp işlenir, sonra birleştirilir.
- **Kanal 2: Klasik CV (her zaman çalışır, model yüklenemezse tek başına yeter).**
  - Kalın siyah çizgiler duvardır. Morfolojik açma ile ince çizgiler (mobilya, yazı, ölçü çizgileri) atılır → `HoughLinesP` → paralel çizgi çiftlerinden duvar merkez çizgisi ve kalınlığı çıkarılır.
  - **Kapı:** Duvar maskesindeki boşluk + yanında çeyrek daire yayı (`HoughCircles` / kontur eğriliği).
  - **Pencere:** Duvar içinde ince paralel 2–3 çizgi.
- **Kanal 3: OCR (tesseract.js, `tur+eng`).**
  - Oda isimleri: "SALON", "Y.ODASI", "MUTFAK", "BANYO", "WC", "ANTRE", "BALKON" vb. Kısaltma sözlüğü tutulur. Yazının konumu hangi oda poligonunun içindeyse o odaya atanır.
  - Ölçü yazıları: "4.20", "420", "3,50 m", "350 cm" gibi kalıplar regex ile ayıklanır. En yakın paralel duvarla eşleştirilip ölçek hesabında kullanılır.
  - Alan yazıları ("18,5 m²") oda alanını doğrulamak için kullanılır.

**Vektörleştirme (maske → duvar segmentleri):**
1. ML maskesi eşiklenir → morfolojik kapama → **iskelet** (Zhang-Suen thinning, OpenCV `ximgproc` yoksa kendi implementasyonumuz).
2. İskelet grafiği çıkarılır (düğüm: uç/kavşak, kenar: piksel yolu).
3. Her kenar Douglas-Peucker ile düz segmentlere indirgenir.
4. Duvar kalınlığı, maskede segmente dik **mesafe dönüşümü** (`distanceTransform`) ile ölçülür.
5. Sonuç §3'teki `normalize()`'a girer (eksene oturtma, uç birleştirme).

**Birleştirme ve güven puanı:** ML ve CV sonuçları konum ve açıya göre eşleştirilir. İkisinin de bulduğu duvar `confidence ≥ 0.8` alır. Tek kanalın bulduğu `0.5` alır ve editörde **sarı** gösterilir. Kullanıcı sarıları tek tıkla onaylar ya da siler.

**Opsiyonel Kanal 4: yerel VLM (Ollama).** Kullanıcının bilgisayarında Ollama ve `qwen3-vl:8b` (~6 GB) kuruluysa, ayarlardan "Gelişmiş algılama" açılabilir:
- Tarayıcı doğrudan `http://localhost:11434` adresine istek atar. Bunun için kullanıcının `OLLAMA_ORIGINS` ayarına uygulama adresini eklemesi gerekir; nasıl yapılacağı arayüzde anlatılır.
- Model yalnızca **etiketleme** yapar: oda türleri, kapı yönleri, "bu çizgi duvar mı" doğrulaması. Koordinatların ana kaynağı yine Kanal 1 ve 2'dir, çünkü küçük VLM'ler piksel koordinatında zayıftır.
- Ollama yoksa bu kanal sessizce atlanır.

**C) Ölçek kalibrasyonu:**
- OCR ölçü yazılarını okuyup duvarlarla eşleştirdiyse `pixelsPerMeter` **otomatik** önerilir. Birden fazla eşleşme varsa medyan alınır, aykırı değerler atılır.
- Okuyamadıysa kullanıcıya şu sorulur: "Bilinen bir duvara iki kez tıklayın ve gerçek uzunluğunu girin." Varsayılan olarak algılanan kapıların genişliği 0.9 m kabul edilip ölçek tahmin edilir.
- Piksel → metre dönüşümü yalnızca kalibrasyondan sonra yapılır.

**D) Performans notları:**
- OpenCV.js (~8 MB), ONNX modeli (~40–180 MB) ve Tesseract dil paketleri (~10 MB) **yalnızca resim/PDF yüklendiğinde** lazy indirilir ve cache'lenir. İkinci kullanımda anında açılır.
- Model **int8 quantize** edilmiş ONNX olarak tutulur (boyut ~4 kat küçülür).
- WebGPU yoksa WASM + çoklu thread (`SharedArrayBuffer` için COOP/COEP header'ları Vite config'e eklenir).

### 4.2 PDF
- `pdfjs-dist` ile sayfa seç (çok sayfalıysa küçük önizlemelerden seçtir).
- **Vektör PDF** ise `getOperatorList()` ile çizgi segmentlerini oku. Kalın çizgiler duvar adayıdır (DXF hattına benzer işlenir). Metinleri `getTextContent()` ile al (ölçüler ve oda isimleri).
- **Taranmış PDF** ise sayfayı 2000 px PNG'ye render et ve §4.1 hattına gönder.

### 4.3 DXF
- `dxf-parser` ile `LINE`, `LWPOLYLINE`, `POLYLINE`, `ARC`, `INSERT` (blok: kapı/pencere), `TEXT/MTEXT` ve `DIMENSION` öğelerini oku.
- **Katman (layer) adlarına göre sınıflandır:** `DUVAR|WALL|A-WALL` → duvar; `KAPI|DOOR|A-DOOR` → kapı; `PENCERE|WINDOW|A-GLAZ` → pencere. Bilinmeyen katmanlar için kullanıcıya "Bu katman nedir?" eşleştirme ekranı göster.
- Duvarlar genelde **iki paralel çizgi** olarak çizilir: paralel çift bul → merkez çizgi + kalınlık.
- Birim: `$INSUNITS` (4 = mm, 5 = cm, 6 = m). Yoksa koordinat büyüklüğünden tahmin et ve kullanıcıya onaylat.

### 4.4 DWG
- Tarayıcıda okunmaz. `POST /api/convert-dwg` sunucuda `dwg2dxf` (LibreDWG) çalıştırır, çıkan DXF §4.3'e gider.
- Sunucu yoksa kullanıcıya şu mesaj gösterilir: "DWG'yi DXF veya PDF olarak dışa aktarıp yükleyin."

### 4.5 IFC
- `@thatopen/components` / `web-ifc` ile `IfcWall`, `IfcWallStandardCase`, `IfcDoor`, `IfcWindow`, `IfcSpace` ve `IfcBuildingStorey` öğelerini oku.
- İki mod:
  - (a) **Doğrudan geometri:** IFC mesh'leri olduğu gibi gösterilir. En sadık sonuç budur.
  - (b) **PlanJSON'a indirgeme:** Düzenlenebilirlik için duvar eksenleri çıkarılır.
- Varsayılan (b), ayarlardan (a) seçilebilir.

### 4.6 SVG
- `path`/`line`/`polyline`/`rect` öğelerini segmentlere çevir, kalın stroke'lar duvar adayıdır. Gerisi DXF mantığıyla aynı.

### 4.7 GLB / OBJ (hazır 3D model)
- Doğrudan sahneye yükle. Duvar düzenleme yoktur, ama eşya ekleme ve gezme çalışır.
- Zemin yüksekliğini en büyük yatay yüzeyden tahmin et.

### 4.8 Manuel çizim
- Boş tuvalde duvar çizme aracı (tıkla–tıkla, 90° ve 45° snap, uzunluğu klavyeden girme). Tüm importer'lar başarısız olsa bile kullanıcı bu yolla devam edebilir.

---

## 5. 2D Plan Editörü (Düzeltme Ekranı)

`features/plan-editor/`: react-konva.

**Katmanlar:** Altta yarı saydam orijinal plan görüntüsü (opaklık slider'ı), üstte duvarlar, boşluklar, oda etiketleri ve ölçüler.

**Araçlar:**
- Seç/taşı
- Duvar çiz
- Duvarı böl
- Duvarı sil
- Kapı ekle, pencere ekle (duvara tıklayınca yerleşir, sürüklenince duvar boyunca kayar)
- Oda isimlendir
- Ölçek kalibre et
- Görüntüyü döndür/hizala

**Görsel geri bildirim:**
- Düşük güvenli elemanlar sarı, kapanmamış duvar uçları kırmızı nokta, açılmış ama kapanmamış oda uyarı ikonu ile gösterilir.
- Seçili duvarın uzunluğu ve kalınlığı canlı yazılır.

**Snap:** Uç noktalara, diğer duvarların gövdesine, 90°/45° açılara ve ızgaraya (5 cm).

**Klavye:**
- `W` duvar, `D` kapı, `P` pencere, `Del` sil
- `Ctrl+Z` / `Ctrl+Shift+Z` geri al / yinele
- `Space` + sürükle ile kaydır

**"3D'ye Geç" butonu:** `normalize` çalışır, uyarılar varsa listelenir ("2 oda kapanmıyor, yine de devam?").

---

## 6. 3D Sahne Mimarisi

```tsx
<Canvas shadows dpr={[1, 2]} gl={{ antialias: false, powerPreference: "high-performance" }}
        camera={{ fov: 70, near: 0.05, far: 200 }}>
  <PerformanceMonitor onDecline={...} onIncline={...} />   {/* adaptif DPR/kalite */}
  <Physics>                                                {/* rapier */}
    <House plan={plan} />                                  {/* §7 */}
    <FurnitureLayer />                                     {/* §9 */}
    <Player />                                             {/* yürüme modunda */}
  </Physics>
  <Lighting />                                             {/* §8 */}
  <Effects />                                              {/* §8.3 */}
  <CameraModes />                                          {/* orbit / top / walk */}
</Canvas>
```

**Kamera modları:**
- **Maket (Orbit):** Tavan gizli, duvarlar kesik (kamera tarafındaki duvarlar otomatik yarı saydam veya kısaltılmış). Eşya düzenleme için varsayılan moddur.
- **Kuşbakışı (Top):** Ortografik kamera, 2D plan gibi görünür.
- **Gezinme (Walk):** Birinci şahıs, göz yüksekliği 1.65 m.
  - Masaüstü: `PointerLockControls` + WASD (Shift koşma).
  - Mobil: sol yarıda sanal joystick (nipplejs), sağ yarıda bakış.
  - Çarpışma Rapier kapsülüyle (r = 0.25 m). Kapılardan geçilebilir.
  - Odaya tıklayınca oraya ışınlanma (mini harita).
- Modlar arası geçiş kamera animasyonuyla (`CameraControls` + lerp) yapılır.

`frameloop="demand"`: Düzenleme modunda yalnızca bir şey değişince render alınır (pil ve fan için). Gezinme modunda `always`.

---

## 7. PlanJSON → 3D Ev Üretimi

`features/viewer/house/`. Tümü saf fonksiyonlar; `plan-core/geometry.ts` testlerle desteklenir.

### 7.1 Duvar köşeleri
Duvarlar segment + kalınlık şeklindedir. Her duvar uç noktasında, o noktada birleşen duvarlar açıya göre sıralanır ve komşu duvarların kenar çizgilerinin kesişimi hesaplanır (**miter join**). Sonuç her duvar için temiz bir taban poligonu (4–6 köşe) olur. Böylece köşelerde boşluk veya taşma kalmaz.

### 7.2 Boşluklar (kapı/pencere): parçalı üretim
CSG yerine, duvarı boşluklara göre **dikdörtgen parçalara** böl:
- Boşluğun solu ve sağı: tam yükseklik
- Boşluğun altı: `sill` yüksekliğinde
- Boşluğun üstü: lento

Bu yöntem CSG'den çok daha hızlıdır ve UV'leri temizdir. CSG (`three-bvh-csg`) yalnızca eğri duvar gibi özel durumlar için yedek olarak kalır.

### 7.3 UV ve malzeme
- **Dünya ölçekli UV:** 1 m = 1 UV birimi, böylece doku her duvarda aynı ölçekte görünür.
- Duvarın iki yüzü ayrı malzeme grubu alır, çünkü iki taraf farklı odalara bakar ve farklı boya olabilir. Hangi yüzün hangi odaya baktığı oda poligonu testiyle bulunur.

### 7.4 Zemin ve tavan
- Her oda poligonu `THREE.ShapeGeometry` ile üçgenlenir (earcut), sonra odaya özel zemin malzemesi uygulanır.
- Tavan aynı poligonla oluşturulur. Maket modunda gizlenir.
- Süpürgelik: oda kenarları boyunca ince bir ekstrüzyon (8 cm). Küçük bir detay ama gerçekçiliği ciddi artırır.

### 7.5 Kapı ve pencere modelleri
Katalogdaki parametrik GLB'ler (kasa + kanat) boşluk genişliğine göre X ekseninde ölçeklenir. Kasa profili ölçeklenmesin diye 9-slice benzeri bir yöntem kullanılır: kasa parçaları ayrı mesh, yalnızca orta kısım uzar. Kapı kanadı tıklanınca açılıp kapanır (animasyon).

### 7.6 Performans
- Aynı malzemeyi kullanan tüm duvar parçaları kat başına **tek geometride birleştirilir** (`mergeGeometries`, malzeme grupları ile).
- Fizik için duvarlara basitleştirilmiş kutu collider'ları verilir, mesh collider kullanılmaz.
- Plan değişince yalnızca değişen kat yeniden üretilir.

---

## 8. Görsel Kalite: "En Güzel Görüntü" Ayarları

### 8.1 Renderer
```ts
gl.toneMapping = THREE.AgXToneMapping;   // (ACES yerine; daha doğal renkler)
gl.toneMappingExposure = 1.0;
gl.outputColorSpace = THREE.SRGBColorSpace;
gl.shadowMap.type = THREE.PCFSoftShadowMap; // veya VSM
```

### 8.2 Işık
- **HDRI ortam ışığı:** `<Environment files="/assets/hdri/interior_1k.hdr" />` (Poly Haven, CC0). Kalite ayarına göre 1k/2k. Bu tek başına görüntüyü en çok güzelleştiren adımdır.
- **Güneş:** `DirectionalLight` (`settings.timeOfDay` ve `northAngle`'dan yön hesaplanır), pencerelerden içeri giren gölgeler için 2048 shadow map, gölge kamerası evin sınır kutusuna sıkıca oturtulur.
- **Oda lambaları:** Tavan merkezine `PointLight`. Gölgesiz, çünkü performans pahalı; en fazla 1–2 tanesi gölgeli olabilir.
- **Gün saati slider'ı:** Sabah, öğle, akşam ve gece presetleri. Gece modunda lambalar açılır, HDRI kararır.

### 8.3 Post-process zinciri (sıra önemli)
1. **N8AO** (SSAO): köşelerde ve eşya diplerinde temas gölgesi. En büyük gerçekçilik kazancı burada.
2. **Bloom** (düşük, sadece lambalar ve parlak pencereler için, `luminanceThreshold` yüksek)
3. **SMAA** (MSAA kapalı olduğu için)
4. Hafif **vignette**

Düşük kalite profilinde: N8AO yarım çözünürlükte, Bloom kapalı.

### 8.4 Malzemeler
- PBR `MeshStandardMaterial` / zemin için `MeshPhysicalMaterial` (parke ve seramikte hafif clearcoat).
- Dokular **KTX2 (Basis)** formatında, 1k–2k, mipmap'li, `anisotropy = 8`.
- Hazır malzeme kütüphanesi (`assets/textures/`, Poly Haven / ambientCG CC0):
  - Zemin: meşe parke, ceviz parke, gri seramik, mermer, beyaz fayans, halı
  - Duvar: beyaz boya, kırık beyaz, bej, gri, tuğla, ahşap lambri
  - Banyo: fayans 30×60
- Boya renkleri için bir renk seçici: malzemenin `color`'ını değiştirir, doku aynı kalır.

### 8.5 Kalite profilleri
| Profil | DPR | Gölge | AO | Bloom | HDRI |
|---|---|---|---|---|---|
| Düşük (mobil) | 1 | 1024, sadece güneş | yarım çöz. | kapalı | 1k |
| Orta | 1.5 | 2048 | tam | açık | 1k |
| Yüksek | 2 | 4096 | tam + yüksek örnek | açık | 2k |

`PerformanceMonitor` FPS 45'in altına düşerse profili otomatik bir kademe düşürür.

### 8.6 Fotoğraf modu (fotogerçekçi kare)
`three-gpu-pathtracer` ile mevcut sahnenin aynısı path-trace edilir. Kullanıcı kamerayı ayarlar, "Fotoğraf Çek"e basar. İlerleyen örnek sayısı gösterilir (ör. 500 örnek), sonuç PNG olarak indirilir. Gezinme sırasında kullanılmaz, yalnızca durağan kare içindir.

### 8.7 (Faz 9) Pişmiş ışık: Blender headless bake
Kullanıcı "Yüksek kalite ışık hesapla" der. Sunucu evin GLB'sini (eşyalar dahil) `blender -b -P tools/blender/bake_lightmaps.py` ile işler:
1. İkinci UV kanalı (lightmap UV) oluşturulur.
2. Cycles ile diffuse ve indirect ışık pişirilir.
3. Sonuç lightmap'li GLB olarak döner.

İstemci duvar, zemin ve tavana `lightMap` uygular. Eşya taşınınca o eşyanın gölgesi lightmap'te eski yerinde kalır; bu yüzden kullanıcıya "Işığı yeniden hesapla" butonu gösterilir.

---

## 9. Eşya Sistemi

### 9.1 Katalog (`public/assets/catalog.json`)
```json
{
  "id": "sofa_3seat_grey",
  "name": "Üçlü Kanepe (Gri)",
  "category": "oturma",
  "tags": ["salon", "kanepe"],
  "model": "/assets/furniture/sofa_3seat_grey.glb",
  "thumbnail": "/assets/furniture/thumbs/sofa_3seat_grey.webp",
  "dimensions": { "w": 2.1, "d": 0.9, "h": 0.85 },
  "placement": "floor",
  "snapToWall": true,
  "materialSlots": { "kumas": ["fabric_grey", "fabric_beige", "fabric_navy"], "ayak": ["wood_oak", "metal_black"] },
  "license": "CC0",
  "source": "Poly Haven"
}
```
`placement` değerleri: `"floor" | "wall" | "ceiling" | "on_surface"`. Son değer masa üstü lamba gibi bir yüzeyin üstüne konan eşyalar içindir.

**Kategoriler:** Oturma, Yatak, Masa ve Sandalye, Depolama/Dolap, Mutfak, Banyo, Aydınlatma, Dekorasyon (halı, bitki, tablo, perde), Elektronik.

**Başlangıç seti (MVP için ~40 model):** Kaynaklar Poly Haven Models (CC0), Kenney Furniture Kit (CC0) ve Sketchfab'daki CC-BY lisanslı modeller. CC-BY modellerin atıfları uygulamadaki "Lisanslar" sayfasında listelenir. Her model §11'deki hattan geçmeden kataloğa **giremez**.

### 9.2 Katalog paneli
Sol panelde kategori sekmeleri, arama ve küçük resimler. Eşya ya **sahneye sürükle-bırak** ile eklenir (fare altındaki zemin noktasına raycast), ya da tıklanıp kameranın baktığı yere konur.

### 9.3 Düzenleme etkileşimleri
- **Seçme:** Tıkla. Seçili eşyanın etrafında ince bir outline ve alt kutusu (zemin izdüşümü) görünür.
- **Taşıma:**
  - Varsayılan olarak **zemin düzleminde sürükleme**. TransformControls'un 3 okunu kullanmıyoruz; bu yaklaşım kullanıcı için daha kolay.
  - `placement: wall` olan eşyalar duvar yüzeyinde kayar.
  - Eşyalar birbirinin içine girmez: AABB/OBB çakışma testi yapılır, çakışınca kırmızı gösterilir ve bırakılırsa eski yerine döner.
- **Döndürme:** Eşyanın üstünde dairesel bir tutamaç var, 15°'lik adımlarla döner (`Shift` ile serbest). Klavyede `R` ile 90° döner.
- **Duvar snap:**
  - `snapToWall` eşyalar duvara 20 cm'den yakınsa arka yüzü duvara yaslanır ve otomatik olarak duvara paralel döner.
  - Köşeye yaklaşınca iki duvara birden yaslanır.
- **Ölçü yardımcıları:** Taşırken eşyadan en yakın duvarlara canlı mesafe çizgileri gösterilir (ör. "45 cm").
- **Özellik paneli (sağ):** İsim, boyut, malzeme slotları (renk/kumaş), pozisyon/rotasyon sayısal girişi, Çoğalt (`Ctrl+D`), Sil (`Del`), Kilitle.
- **Undo/Redo:** Tüm eşya ve plan işlemleri `zundo` ile.

### 9.4 Performans
Aynı `catalogId`'den 3'ten fazla varsa (sandalye gibi) `InstancedMesh`'e geçilir. GLB'ler `useGLTF.preload` + Draco/Meshopt decoder ile yüklenir, sahneye eklenince lazy yüklenir.

---

## 10. Kayıt, Paylaşım, Dışa Aktarma

- **Otomatik kayıt:** IndexedDB, 2 saniye debounce. "Projelerim" sayfasında küçük resimli liste.
- **Dosya olarak:** `.ev3d.json` (Plan + kullanılan katalog referansları) indir/yükle.
- **GLB dışa aktar:** `GLTFExporter` ile tüm ev ve eşyalar.
- **Ekran görüntüsü:** `gl.domElement.toBlob`, kalite profilinden bağımsız 2× çözünürlükte render alınır.
- (Sonra) Supabase ile hesap ve paylaşılabilir salt-okunur link.

---

## 11. Asset Hattı (Mobilya ve Dokular)

Her yeni eşya şu adımlardan geçer:

1. **Blender'da normalize et** (`tools/blender/normalize_asset.py`, headless):
   - Birim metre, ölçek uygulanmış (Apply Scale)
   - **Pivot tabanın merkezinde** (min Y = 0)
   - Ön yüz **+Z**'ye bakıyor
   - Mesh isimleri temiz, malzeme slot isimleri katalogdaki `materialSlots` ile aynı
   - Gereksiz iç yüzler silinmiş
   - **Poligon bütçesi:** küçük eşya < 5k, orta < 15k, büyük < 30k üçgen. Aşarsa Decimate uygulanır.
2. **glTF olarak dışa aktar**: GLB.
3. **Optimize et** (`tools/assets/optimize.sh`):
   ```bash
   npx @gltf-transform/cli optimize in.glb out.glb \
     --compress meshopt --texture-compress ktx2 --texture-size 1024
   ```
4. **Doğrula:** Script dosya boyutunu (< 1.5 MB), üçgen sayısını, pivot konumunu ve boyutların katalogla uyumunu (±%5) kontrol eder.
5. **Küçük resim üret:** Headless Playwright veya Blender ile 256×256 WebP, nötr arka plan, 3/4 açı.

Bu hat `.claude/skills/ev-gorsellestirme` skill'inde ve `asset-pipeline` subagent'ında tanımlıdır. Blender MCP bağlıysa Claude Code bu adımları Blender içinde de yürütebilir.

---

## 12. Yerel Yardımcı Sunucu (Hono, opsiyonel)

Plan analizi tamamen tarayıcıda yapılır, bu sunucu yalnızca tarayıcının yapamadığı iki iş içindir. İkisi de ücretsiz, açık kaynak araçlarla kullanıcının kendi bilgisayarında çalışır.

| Endpoint | Görev |
|---|---|
| `POST /api/convert-dwg` | DWG → `dwg2dxf` → DXF döner. 20 MB sınırı. |
| `POST /api/bake` (Faz 9) | GLB → Blender headless bake → iş kimliği döner. `GET /api/bake/:id` ile durum sorgulanır. |
| `GET /api/health` | |

**Ortam değişkenleri:** `BLENDER_PATH`, `DWG2DXF_PATH`, `MAX_UPLOAD_MB=20`.

**Güvenlik:** Dosya türü magic byte ile doğrulanır. Yüklenen dosyalar geçici dizinde tutulur ve işlem bitince silinir. Blender ve dwg2dxf zaman aşımlı (60 sn / 10 dk) alt süreçte çalışır.

---

## 13. Arayüz (Türkçe)

**Akış:** Ana sayfa ("Planını yükle" büyük bırakma alanı + "Boş plan çiz" + "Örnek ev ile dene") → Yükleniyor (adım adım ilerleme: "Görüntü düzeltiliyor… Duvarlar algılanıyor… Odalar bulunuyor…") → **2D Düzeltme** → **3D Editör**.

**3D Editör yerleşimi:**
- Üst bar: proje adı, mod seçici (Maket / Kuşbakışı / Gez), gün saati, kalite, Fotoğraf, Kaydet, Dışa aktar
- Sol: Eşya kataloğu
- Sağ: Seçili öğenin özellikleri (eşya, duvar veya oda; oda seçilince zemin ve duvar malzemesi değiştirilebilir)
- Alt: mini harita + kısayol ipuçları

**Gez modu:** Ekranda yalnızca nişangah ve "ESC: çık" ipucu kalır.

**Mobil:** Paneller alt çekmece (bottom sheet) olarak açılır. Hedef: yeni bir Android telefonda 30+ FPS (Düşük profil).

**"Örnek ev":** Repoda `apps/web/public/samples/` altında 2+1 bir daire planı (PNG) ve hazır PlanJSON. Demo ve E2E testleri için.

---

## 14. Geliştirme Fazları (Sırayla Uygula)

### Faz 0: Kurulum
- Git: `gh auth status` ile girişi kontrol et → `git init` → ilk commit → `gh repo create fatihmbnn/ev3d --private --source=. --remote=origin --push`.
- pnpm monorepo, Vite + React + TS, Tailwind + shadcn, ESLint/Prettier, Vitest, Playwright.
- §15'teki skill'leri ve MCP'leri kur.
- **Kabul:** `pnpm dev` boş bir R3F sahnesi açar. `pnpm test` ve `pnpm lint` geçer.

### Faz 1: PlanJSON + 3D ev üretimi (import yok, örnek JSON ile)
- `plan-core`: şema, normalize, miter join, oda poligonu bulma ve **birim testleri** (L köşe, T birleşim, + birleşim, boşluklu duvar).
- `House` bileşeni: duvarlar (parçalı boşluk), zemin, tavan, süpürgelik.
- Maket kamera (Orbit) + temel ışık.
- **Kabul:** Örnek 2+1 PlanJSON 3D'de köşe hatası olmadan görünür. Kapı ve pencere boşlukları doğru yükseklikte. Testler geçer.

### Faz 2: Gezinme
- Rapier fizik, oyuncu kapsülü, PointerLock + WASD, mobil joystick, kuşbakışı mod, mod geçiş animasyonu.
- **Kabul:** Duvarlardan geçilmez, kapılardan geçilir. Mobil emülasyonda joystick çalışır.

### Faz 3: Görsel kalite
- HDRI, güneş + gölge, AgX, N8AO, SMAA, Bloom, KTX2 malzeme kütüphanesi, kalite profilleri, PerformanceMonitor, gün saati.
- **Kabul:** Görsel QA subagent'ı (§16) belirlenen 4 kamera açısından ekran görüntüsü alır ve kontrol listesini geçer. Orta profilde masaüstünde 60 FPS.

### Faz 4: 2D editör + manuel çizim
- Konva editörü, tüm araçlar, snap, undo/redo, "3D'ye geç".
- **Kabul:** Boş tuvalden 3 odalı bir ev 2 dakikada çizilip 3D'ye aktarılabilir.

### Faz 5: Resim import ★
- Önce ML modeli seçimi: iki aday modeli fixture setinde karşılaştır, kazananı int8 ONNX'e çevir (`tools/ml/export_onnx.py`).
- Worker'lar: OpenCV (perspektif, eşikleme, Hough, kapı yayı), onnxruntime-web (duvar maskesi, karo karo), tesseract.js (oda isimleri ve ölçüler).
- Vektörleştirme (iskelet → grafik → segment), kanal birleştirme, güven puanı, kalibrasyon akışı, düşük güven vurgusu, opsiyonel Ollama kanalı.
- **Test seti:** `tests/fixtures/plans/` altında en az 8 farklı plan:
  - temiz dijital plan
  - emlak ilanı görseli
  - telefonla çekilmiş kâğıt (eğik)
  - el çizimi
  - siyah-beyaz taranmış
  - renkli plan
  - mobilyalı plan
  - ölçüsüz plan
- **Kabul:** Temiz planlarda duvarların ≥%90'ı otomatik doğru gelir. Her test planı en fazla 5 dakikalık manuel düzeltmeyle 3D'ye aktarılabilir. Analiz internet bağlantısı olmadan (modeller cache'lendikten sonra) ve hiçbir ücretli servis olmadan çalışır. ML modeli yüklenemezse yalnızca CV + OCR ile çalışmaya devam eder.

### Faz 6: Eşya sistemi
- Katalog, sürükle-bırak, zemin ve duvar snap, döndürme tutamacı, çakışma, mesafe çizgileri, malzeme slotları, özellik paneli, instancing. İlk 40 model asset hattından geçirilir.
- **Kabul:** 50 eşyalı bir sahnede orta profilde 60 FPS. Tüm işlemler geri alınabilir.

### Faz 7: Diğer formatlar
- PDF (vektör + raster), DXF (katman eşleştirme), DWG (sunucu), SVG, IFC, GLB.
- **Kabul:** Her format için en az 2 fixture dosyasıyla E2E testi.

### Faz 8: Kayıt, dışa aktarma, fotoğraf modu
- IndexedDB, `.ev3d.json`, GLB export, ekran görüntüsü, pathtracer fotoğraf modu.
- **Kabul:** Sayfa yenilenince proje kaldığı yerden açılır. Fotoğraf modu 500 örnekte gürültüsüz PNG üretir.

### Faz 9: İleri seviye (opsiyonel)
- Blender headless lightmap bake, WebGPU renderer seçeneği, çok katlı ev (merdiven), Supabase hesap ve paylaşım, AI ile "bu odayı İskandinav tarzında döşe" (katalogdan otomatik yerleşim önerisi, kural tabanlı veya yerel Ollama modeli ile).

---

## 15. Kullanılacak Skill'ler ve MCP'ler (Claude Code)

> Topluluk skill'leri üçüncü taraf talimatlardır. Kurmadan önce her birinin `SKILL.md` dosyasını oku, şüpheli komut içerenleri kurma.

**Topluluk skill'leri:**
```bash
npx -y skills add enzed/r3f-skills --agent claude-code          # R3F: fundamentals, postprocessing, loaders, interaction, physics…
# Three.js çekirdek bilgisi (birini seç):
#   https://github.com/cloudai-x/threejs-skills  → .claude/skills altına kopyala
# IFC importer (Faz 7) için:
#   openaec-foundation/three.js-claude-skill-package → threejs-impl-ifc-viewer
```

**MCP sunucuları:**
```bash
claude mcp add blender uvx blender-mcp     # Blender'ı Claude'dan kontrol: asset normalize, bake, thumbnail
# Playwright MCP (görsel QA için tarayıcı kontrolü)
claude mcp add playwright npx @playwright/mcp@latest
```

**Bağlam (context) tasarrufu için:**
```bash
# Context7: kütüphanelerin GÜNCEL dokümanını ilgili parçası kadar getirir.
# Three.js / R3F / drei sık değişiyor; eski API ile kod yazıp düzeltmeye uğraşmayı önler.
claude mcp add --transport http context7 https://mcp.context7.com/mcp

# Serena: kodu dosya dosya baştan sona okumak yerine sembol (fonksiyon/sınıf) düzeyinde okur ve düzenler.
# Proje büyüdükçe (Faz 4+) en çok token'ı bu kurtarır. Kurulum komutu için Serena'nın GitHub README'sindeki
# "Claude Code" bölümünü kullan (oraios/serena). Ücretsiz ve yerel çalışır.
```

**Yerleşik alışkanlıklar (ek araç gerektirmez):**
- MCP araç tanımları Claude Code'da varsayılan olarak ertelenir (tool search), yani her MCP bağlamı doldurmaz. Yine de kullanılmayan MCP'leri kapat.
- **Her fazdan sonra `/clear`.** Bu doküman tek doğruluk kaynağı olduğu için yeni oturum dokümanı okuyup kaldığı yerden devam eder. Faz içinde bağlam dolarsa `/compact`.
- Ağır keşif işlerini (fixture taraması, görsel QA, asset işleme) **subagent'lara** ver. Onların okuduğu dosyalar ana bağlama girmez, sadece özet döner.
- `.claude/settings.json`'daki `permissions.deny` kuralları `node_modules`, model dosyaları, dokular, GLB'ler ve build çıktılarının okunmasını engeller.
- Faz ilerlemesini `docs/ILERLEME.md`'ye kısa yaz (hangi faz bitti, açık sorunlar). Yeni oturum önce bunu okur.

**Proje skill'i (bu repoda hazır):** `.claude/skills/ev-gorsellestirme/SKILL.md`. Birim, eksen, performans bütçesi, asset hattı ve görsel QA kurallarını içerir. Claude Code bu repoda 3D, asset veya plan işi yaparken bunu otomatik yükler.

---

## 16. Subagent'lar (`.claude/agents/`)

| Agent | Ne zaman | Görev |
|---|---|---|
| `plan-importer` | Faz 5 ve 7 | Importer'ları yazar, fixture setinde çalıştırır, isabet raporu çıkarır (doğru, eksik ve fazla duvar sayısı) |
| `asset-pipeline` | Faz 6 ve yeni eşya eklerken | Blender normalize, gltf-transform, doğrulama, thumbnail, katalog kaydı |
| `visual-qa` | Her görsel değişiklikten sonra | Playwright ile sabit 4 kameradan ekran görüntüsü alır, kontrol listesine göre değerlendirir, regresyon varsa önceki görüntüyle karşılaştırır |

---

## 17. Kalite ve Performans Bütçesi (Özet Tablo)

| Ölçü | Hedef |
|---|---|
| İlk yükleme (gzip JS) | < 600 KB ana bundle; three/opencv/pdfjs/web-ifc **lazy** chunk |
| Örnek ev açılışı | < 3 sn (orta cihaz) |
| FPS | Masaüstü orta profil 60, mobil düşük profil 30+ |
| Draw call | < 150 (50 eşyalı sahne) |
| Eşya GLB | < 1.5 MB, < 30k üçgen |
| Doku | KTX2, en fazla 2048, çoğu 1024 |
| Resim analizi | < 20 sn (AI + CV birlikte) |

---

## 18. Bilinen Zorluklar ve Çözümleri

| Sorun | Çözüm |
|---|---|
| El çizimi ve eğik fotoğraflarda duvarlar kırık çıkıyor | normalize (eksene oturtma, uç birleştirme) + düşük güven vurgusu + hızlı düzeltme araçları |
| Ölçek bilinmiyor | AI'ın okuduğu ölçü yazıları → otomatik öneri; yoksa kapı genişliği tahmini; her durumda kullanıcı onayı |
| Mobilya çizimleri duvar sanılıyor | Prompt'ta açık kural + CV'de kalınlık filtresi + kullanıcıya "bu duvar değil" tek tık silme |
| Köşelerde z-fighting veya boşluk | Miter join + zemin/tavanı duvar iç kenarına göre kesme + `polygonOffset` |
| Gölge "acne" / peter-panning | `shadow.bias = -0.0005`, `normalBias = 0.02`, gölge kamerasını eve sıkı oturtma |
| Mobilde ağır | Kalite profilleri, PerformanceMonitor, `frameloop="demand"`, HDRI 1k, AO yarım çözünürlük |
| Yerel analiz yavaş (özellikle zayıf bilgisayarda) | Web Worker + ilerleme çubuğu, int8 model, WebGPU, karo boyutunu cihaza göre ayarlama; sonuç plan dosyasıyla birlikte saklanır, tekrar analiz gerekmez |
| Model dosyaları büyük | Yalnızca resim/PDF yüklenince lazy indirme + Cache Storage |

---

## 19. Claude Code'a Çalışma Talimatı

0. Oturum başında önce `docs/ILERLEME.md`'yi oku, sonra yalnızca o anki fazla ilgili bölümleri oku. Faz bitince ILERLEME.md'yi güncelle ve kullanıcıya `/clear` önerisinde bulun.
1. Her fazın başında bir **görev listesi** oluştur. Fazın sonunda kabul kriterlerini tek tek kontrol edip raporla.
2. Geometri ve importer mantığını **saf fonksiyon + birim testi** olarak yaz, bileşenlere gömme.
3. Görsel değişikliklerden sonra `visual-qa` agent'ını çalıştır.
4. Yeni bağımlılık eklemeden önce bu dokümandaki yığını kontrol et. Dokümanda olmayan büyük bir bağımlılık gerekiyorsa gerekçesini yaz.
4b. **Git:** Her faz sonunda kabul kriterleri geçince `feat(faz-N): ...` mesajıyla commit at ve `git push` yap. Faz içinde mantıklı ara noktalarda küçük commit'ler at. `.env`, API anahtarı, ONNX model dosyası veya 50 MB üstü dosya commit'leme. Büyük asset'ler (GLB/HDR) gerekirse Git LFS ile tutulur. ONNX modelleri `tools/ml/download_models.mjs` ile indirilir.
5. Arayüz metinleri **Türkçe**. Kod, değişken ve commit mesajları İngilizce.
6. Kararları ve sapmaları `docs/KARARLAR.md`'ye kısa notlarla ekle.
