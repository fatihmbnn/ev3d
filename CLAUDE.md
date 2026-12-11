# EV3D — Claude Code Proje Talimatları

Bu repo: her formattaki (resim, PDF, DXF, DWG, IFC, SVG, GLB) ev planını 3D gezilebilir ve eşya düzenlenebilir hale getiren web uygulaması.

## Önce oku
- **Tek doğruluk kaynağı:** `docs/PROJE_DOKUMANI.md`. İşe başlamadan önce tamamını oku. Fazları (§14) sırayla uygula.
- 3D, asset veya plan geometrisi işi yaparken `ev-gorsellestirme` skill'ini kullan.

## Değişmez kurallar
- Birim **metre**, yukarı ekseni **+Y**. 2D plan (x, y) → 3D (x, 0, y).
- Tüm importer'lar **PlanJSON** üretir (`packages/plan-core/src/schema.ts`). 3D üretim yalnızca PlanJSON'dan beslenir.
- Her import sonucu **2D düzeltme ekranından** geçer. Otomatik sonuç doğrudan 3D'ye gitmez.
- Geometri ve importer mantığı saf fonksiyon olarak yazılır ve Vitest ile test edilir.
- `web-ifc-three` kullanma (deprecated). `web-ifc` / `@thatopen/components` kullan.
- **Ücretli API yok.** Plan analizi tarayıcıda yerel çalışır (OpenCV.js + onnxruntime-web + tesseract.js, opsiyonel yerel Ollama). Ücretli bir servise bağımlılık ekleme.
- Arayüz metinleri Türkçe. Kod, değişken ve commit mesajları İngilizce.

## Komutlar
- `pnpm dev`: web + api birlikte
- `pnpm test`: Vitest
- `pnpm e2e`: Playwright
- `pnpm lint`
- `pnpm assets:optimize <dosya.glb>`: asset hattı

## Subagent'lar
- `plan-importer`: importer yazma ve fixture isabet raporu
- `asset-pipeline`: eşya modeli hazırlama ve kataloğa ekleme
- `visual-qa`: görsel değişiklikten sonra ekran görüntüsü kontrolü

## Bağlamı küçük tut
- Oturum başında `docs/ILERLEME.md`'yi oku; dokümanın sadece mevcut fazla ilgili bölümlerini oku.
- Kod ararken Serena'nın sembol araçlarını kullan, büyük dosyaları baştan sona okuma.
- Kütüphane API'si için tahmin etme, Context7'den güncel dokümanı al.
- `node_modules`, `public/models`, `public/assets` ikili dosyaları, `dist` okunmaz.
- Faz bitince ILERLEME.md'yi güncelle ve kullanıcıya `/clear` öner.

## Git / GitHub
- GitHub hesabı: **fatihmbnn**. Repo: **fatihmbnn/ev3d** (özel / private).
- Repo yoksa: `git init` → ilk commit → `gh repo create fatihmbnn/ev3d --private --source=. --remote=origin --push`
- `gh auth status` başarısızsa dur ve kullanıcıdan `gh auth login` yapmasını iste. Giriş bilgisi isteme veya girme.

## Çalışma şekli
- Her faz sonunda commit + push (`feat(faz-N): ...`). `.env` ve büyük model dosyalarını asla commit'leme.
- Her fazda görev listesi tut. Faz sonunda kabul kriterlerini raporla.
- Önemli kararları ve sapmaları `docs/KARARLAR.md`'ye ekle.
