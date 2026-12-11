# İlerleme

| Faz | Durum | Not |
|---|---|---|
| 0 | tamamlandı (2026-12-12) | pnpm monorepo, Vite 8 + React 19 + R3F, Tailwind 4 + shadcn, ESLint/Prettier, Vitest, Playwright, Hono API, skill'ler ve MCP'ler |
| 1 | tamamlandı (2026-12-12) | PlanJSON şeması, normalize, miter join, oda bulma, parçalı boşluk, zemin/tavan/süpürgelik, maket kamera |
| 2 | tamamlandı (2026-12-12) | Rapier yürüme, WASD + işaretçi kilidi, mobil joystick, kuşbakışı, animasyonlu mod geçişleri |
| 3 | başlamadı | Görsel kalite |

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

## Açık sorunlar
- Blender MCP için Blender içinde `blender-mcp` eklentisinin (addon.py) kurulup "Connect" edilmesi gerekiyor (kullanıcı adımı).
- Ana bundle 377 KB gzip; Rapier ayrı lazy chunk (851 KB gzip, yalnızca Gez'de).
- Mod geçişi Gez'e ~2 sn sürüyor (ilk seferde Rapier yüklemesi dahil); istenirse kısaltılabilir.
- İç mekân aydınlatması zayıf (tavan altı karanlık) — Faz 3 (HDRI, lambalar).
- Eski not: ana bundle 330 KB gzip (bütçe < 600 KB); three şimdilik ana chunk'ta. Faz 3/5'te lazy chunk'lara bölünecek.
- `visual-qa` ajanı `tests/visual/**/*.png` okuma yasağı yüzünden görüntüleri değerlendiremiyor; Faz 1 görsel kontrolü tarayıcı panelinden elle yapıldı. Ajan için ya izin ya da farklı bir çıktı yolu kararı gerekiyor.
- Kapı/pencere modelleri (§7.5) ve maket modunda kameraya bakan duvarların kesilmesi henüz yok.
- COOP/COEP header'ları (onnxruntime çoklu thread) Faz 5'te eklenecek.
- Context7 eklenti sürümü (`plugin:context7`) kimlik doğrulama istiyor; proje kapsamındaki `context7` MCP'si ve `ctx7` CLI çalışıyor.
