# Kararlar ve Sapmalar

## 2026-12-12 — Faz 0
- **TypeScript 6.0 (7.0 değil):** typescript-eslint 8.75 yalnızca `<6.1` destekliyor. TS 7'ye typescript-eslint desteği gelince geçilecek. `baseUrl` TS 6'da deprecated olduğu için kaldırıldı; `paths` tek başına kullanılıyor.
- **Vite 8 / Vitest 5 / ESLint 10 / Tailwind 4:** Dokümanda sürüm belirtilmediği için güncel kararlı sürümler seçildi.
- **shadcn:** `new-york` stili, Radix tabanı. shadcn sınıf birleştirme için kendi `cn` paketini (clsx + tailwind-merge yerine) ekliyor; bu shadcn'in resmi paketi.
- **Vitest projeleri:** Kökteki `vitest.config.ts` `packages/*` ve `apps/*` projelerini tek komutla çalıştırır.
- **Skill kurulumu:** `npx skills add` yerine incelenen commit'ler doğrudan `.claude/skills/` altına kopyalandı (incelenen içerikle kurulan içerik birebir aynı olsun diye). Kaynaklar: enzed/r3f-skills@4a11805, cloudai-x/threejs-skills@0e18186, openaec-foundation/three.js-claude-skill-package@6c190f0 (yalnızca `threejs-impl-ifc-viewer`).
- **Playwright MCP:** Ayrıca eklenmedi; Claude Code'da `playwright` eklentisi olarak zaten bağlı.
- **Serena:** `uv tool install -p 3.13 serena-agent`, `--context claude-code --project <repo>` ile yerel kapsamda eklendi.

## 2026-12-12 — Faz 1
- **Poligon yönü:** "Saat yönünün tersi" matematik konvansiyonuyla tanımlandı (x sağ, y yukarı; shoelace alanı pozitif). Plan y ekseni ekranda aşağı baktığı için bu poligonlar 2D editörde saat yönünde görünür.
- **Miter join:** Her düğümde duvarlar açıya göre sıralanır; her duvarın sol kenarı saat yönü tersindeki komşunun sağ kenarıyla kesiştirilir. Birleşimdeki duvarlarda düğüm noktası da tabana eklenir (T ve + çekirdeği boşluksuz dolar). Çok dar açılarda (köşe > 6 × kalınlık) miter kesilir.
- **Parçalı boşluk:** Duvar tabanı, boşluk aralıklarına göre duvar ekseni boyunca kırpılır (Sutherland–Hodgman şerit kırpma); uçtaki parçalar miter şeklini korur. CSG kullanılmadı.
- **Birleştirme:** `mergeGeometries` yerine kendi üçgen tamponumuz kullanıldı: tüm duvarlar tek geometri, iki malzeme grubu (duvarın sol/sağ yüzü). İleride oda bazlı boya için yüz → oda eşlemesi bu gruplara eklenecek.
- **Zemin/tavan:** Oda poligonu her kenarı kendi duvarının yarı kalınlığı kadar içeri kaydırılarak duvar iç yüzüne oturtulur (z-fighting yok).
- **Normalize sırası:** eksene oturtma → uç kaynağı (yatay duvar y'yi, dikey duvar x'i belirler) → gövdeye yakın uçları gövdeye taşıma → kısa duvarları atma → çakışan doğrudaş duvarları birleştirme → T/+ kesişimlerde bölme. Boşluklar dünya konumlarına göre yeni duvarlara yeniden bağlanır. Bölünen duvarın ilk parçası eski id'yi korur, diğerleri `id_2`, `id_3`… olur.
- **Oda eşleme:** Bulunan yüzler, girişteki odaların etiket noktası (centroid, dışındaysa içeride bir yoklama noktası) ile eşleştirilir; isim, tür ve malzemeler korunur. Eşleşmeyenler "Oda N" olur.
- **Örnek ev:** `apps/web/public/samples/daire-2-1.json` (11 × 9 m, 6 oda, 14 boşluk). Örnek PNG Faz 5'te (resim import fixture'ı ile) eklenecek.
- **QA kameraları:** `?cam=maket-kd|kusbakisi|salon|mutfak`. `qa=1` ve `stats=1` modları henüz yok (Faz 3).
- **Kapı/pencere modelleri (§7.5)** Faz 1 kapsamında değil; boşluklar şimdilik açık.
- **Gölge tipi:** three r187 `PCFSoftShadowMap`'i kaldırdı (uyarı verip PCF'ye düşüyordu). Şimdilik açıkça `PCFShadowMap` (`shadows="percentage"`); yumuşak gölge yöntemi Faz 3'te seçilecek.

## 2026-12-12 — Faz 2
- **Kuşbakışı = dar açılı perspektif (8°), gerçek ortografik değil:** Perspektif ↔ ortografik kamera geçişi animasyonlu yapılamıyor ve `CameraControls` kamera değişince yeniden kuruluyor. 8° lens planı neredeyse düz gösteriyor; geçiş sırasında lens yumuşakça daralıyor. Yakın düzlem mesafeyle orantılı ayarlanıyor (derinlik hassasiyeti). Gerçek ortografik gerekirse Faz 4'teki 2D editörle birlikte yeniden değerlendirilecek.
- **Kamera:** drei `OrbitControls` yerine drei `CameraControls` (camera-controls) — `setLookAt(..., true)` ile modlar arası animasyon. Kuşbakışında polar/azimut kilitli (kuzey yukarı), sol tık kaydırır.
- **Yürüme:** Rapier `KinematicCharacterController` + kinematik kapsül (r 0.25 m, boy 1.8 m, göz 1.65 m, yürüme 1.6 m/s, Shift 3.2 m/s). Duvarlar parça başına tek kutu collider (`wallColliderBoxes`); kapı/geçit boşlukları serbest, pencere denizlikleri engel. Rapier yalnızca Gez moduna girilince yüklenir (lazy chunk).
- **Geçiş → oyuncu devri:** camera-controls'un "rest" sözü sönümlemenin uzun kuyruğunu beklediği için (3–4 sn) devir, kamera göz noktasına 8 cm yaklaşınca yapılır.
- **Giriş:** Klavye/joystick/dokunmatik bakış ortak, React dışı bir `walkInput` nesnesine yazar (60 Hz güncellemeyi state'e taşımamak için). Masaüstü: "Gez" tıklaması işaretçi kilidini ister, ESC (kilit bırakılınca) Maket'e döner. Mobil: sol yarı nipplejs joystick, sağ yarı sürükleyerek bakış, "Çık" düğmesi.
- **E2E:** Geliştirme modunda `window.__ev3d` (oyuncu konumu, ışınlama) test kancası. Playwright tek worker ile çalışır (headless yazılımsal WebGL paralelde CPU için yarışıyor).
- **Mini harita / odaya ışınlanma (§6)** Faz 2 listesinde yok; sonraya bırakıldı.
