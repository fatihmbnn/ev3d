# İlerleme

| Faz | Durum | Not |
|---|---|---|
| 0 | tamamlandı (2026-12-12) | pnpm monorepo, Vite 8 + React 19 + R3F, Tailwind 4 + shadcn, ESLint/Prettier, Vitest, Playwright, Hono API, skill'ler ve MCP'ler |
| 1 | tamamlandı (2026-12-12) | PlanJSON şeması, normalize, miter join, oda bulma, parçalı boşluk, zemin/tavan/süpürgelik, maket kamera |
| 2 | tamamlandı (2026-12-12) | Rapier yürüme, WASD + işaretçi kilidi, mobil joystick, kuşbakışı, animasyonlu mod geçişleri |
| 3 | tamamlandı (2026-12-12) | HDRI, gün saati güneşi + gölge, oda lambaları, N8AO/Bloom/AgX/SMAA/Vignette, KTX2 PBR malzemeler, kalite profilleri, PerformanceMonitor |
| 4 | başlamadı | 2D editör + manuel çizim |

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
- `viewer/controls/`: `playerPhysics.ts` (hareket, karakter adımı), `walkInput.ts`, `CameraRig.tsx` (CameraControls, mod geçişleri, lens/near), `WalkMode.tsx` (Rapier dünyası, oyuncu, ESC/işaretçi kilidi, dev kancaları), `TouchControls.tsx` (nipplejs + dokunmatik bakış).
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
- Görsel QA (3. tur): 4 kamera + gece ✅; orta profil 1600×900 DPR 1.5'te maket ve Gez 60 FPS (tavan). Görüntüler `tests/visual/current/` (git dışı); baseline kullanıcı onayı bekliyor.
- Testler: 82 birim, 4 E2E.

## Açık sorunlar
- Blender MCP için Blender içinde `blender-mcp` eklentisinin (addon.py) kurulup "Connect" edilmesi gerekiyor (kullanıcı adımı).
- Ana bundle 425 KB gzip; lazy: Rapier 851 KB (Gez), post-process 185 KB.
- `tests/visual/baseline/` yok; mevcut QA görüntüleri baseline yapılacaksa kullanıcı onayı gerekir.
- Vite, basis transcoder'ı `assets/` altına da hash'li kopyalıyor (dist'te ~585 KB fazlalık); `/basis/` kopyası kullanılıyor.
- Küçük: süpürgelik üst kenarında DPR 1'de hafif kesiklik; gece dış görünüm çok karanlık (ay ışığı denenebilir); `THREE.Clock` uyarısı r3f'ten, D3D X3595 shader uyarısı (N8AO).
- Mod geçişi Gez'e ~2 sn sürüyor (ilk seferde Rapier yüklemesi dahil); istenirse kısaltılabilir.
- Eski not: ana bundle 330 KB gzip (bütçe < 600 KB); three şimdilik ana chunk'ta. Faz 3/5'te lazy chunk'lara bölünecek.
- Kapı/pencere modelleri (§7.5) ve maket modunda kameraya bakan duvarların kesilmesi henüz yok.
- COOP/COEP header'ları (onnxruntime çoklu thread) Faz 5'te eklenecek.
- Context7 eklenti sürümü (`plugin:context7`) kimlik doğrulama istiyor; proje kapsamındaki `context7` MCP'si ve `ctx7` CLI çalışıyor.
