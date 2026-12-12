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

## 2026-12-12 — Faz 3
- **Asset'ler:** Poly Haven (CC0) — HDRI `kloofendal_48d_partly_cloudy_puresky` (1k/2k) ve 6 doku seti (meşe/ceviz parke, beyaz fayans, gri seramik, mermer, sıva). İndirme `tools/assets/download_polyhaven.mjs` (yalnızca polyhaven alan adları, boyut doğrulamalı), kodlama `tools/assets/encode_textures.mjs` (`pnpm assets:textures`). Kaynak JPG'ler `tools/assets/.cache/` altında, repoya girmez. Lisans/kaynak/yazar `materials.json` içinde.
- **KTX2:** `ktx2-encoder` (basis_universal, MIT) + `jpeg-js` ile Node'da kodlanır; KTX-Software CLI kurulumu gerekmez. Renk: ETC1S sRGB; normal: UASTC + RDO + zstd (linear); pürüzlülük: ETC1S linear. Dokular 1k, mipmap'li, `anisotropy = 8`. Toplam 5.7 MB; yalnızca kullanılan setler yüklenir.
- **Basis transcoder:** CDN yerine three'nin kendi `basis_transcoder.{js,wasm}` dosyası Vite eklentisiyle (`apps/web/vite-plugin-basis.ts`) `/basis/` altında sunulur ve build'e kopyalanır; sürüm her zaman kurulu three ile eşleşir, çevrimdışı çalışır.
- **Doku ölçeği:** UV'ler metre cinsinden; `repeat = 1 / Poly Haven gerçek boyutu` (manifestten). Malzemeler önce düz renkle oluşur, dokular gelince yerinde güncellenir (Suspense yok, ev beklemeden görünür).
- **Ceviz parke:** `dark_wooden_planks` kaynağı gri-kahve eskimiş tahta; ceviz tonuna `tint` ile çekildi. Daha uygun bir doku Faz 6 asset hattında değiştirilebilir.
- **Tone mapping:** EffectComposer render hedeflerinde tone mapping'i kapatır; AgX, zincirde `ToneMapping` efektiyle uygulanır. Sıra: N8AO → Bloom → ToneMapping(AgX) → SMAA → Vignette. MSAA kapalı (`multisampling = 0`), SMAA kullanılıyor.
- **Pozlama:** Işık birimleri gün ışığına göre (güneş ≈ 4). Kamera tavan altındayken (göz hizası) "iç mekân pozlaması" ×1.8 uygulanır; HDRI duvarlarca örtülmediği için içeride HDRI payı yarıya iner, sıcak yarım küre dolgu ışığı sekmeyi temsil eder. Lamba kandelası sahne pozlamasına göre ×0.06 ölçeklenir.
- **Güneş:** Basit model (gün doğumu 06, batımı 19, öğlen yükseklik 58°); kuzey = −Z, `northAngle` saat yönünde döndürür. Gölge kamerası evin sınır küresine oturur. Gece güneş kapalı, lambalar açık; akşam lambalar yarı güçte.
- **Kalite profilleri:** §8.5 tablosu (`quality/qualityProfiles.ts`). Masaüstü orta, dokunmatik cihaz düşük başlar. `PerformanceMonitor` 45 FPS altında bir kademe düşürür; kullanıcı elle seçerse otomatik kapanır. Lamba gölgesi yalnızca yüksek profilde ve en büyük odada.
- **QA modları:** `?qa=1` (13:00, orta profil sabit, otomatik kalite ve arayüz kaplamaları kapalı), `?stats=1` (sürekli çizim + FPS, `window.__ev3dStats()`), `?time=` ve `?quality=`.
- **Playwright GPU:** Headless Chromium varsayılan olarak yazılımsal WebGL kullanıyor (post-process ile ≈2 FPS). `--use-angle=default --enable-gpu --ignore-gpu-blocklist` ile donanım GPU'su kullanılıyor (60 FPS); GPU'suz makinede SwiftShader'a düşer.
- **Lazy chunk'lar:** Post-process (postprocessing + n8ao, 185 KB gzip) ayrı chunk; ana bundle 425 KB gzip.
- **visual-qa izni:** Kullanıcı onayıyla `.claude/settings.json` içinden yalnızca `Read(./tests/visual/**/*.png)` yasağı kaldırıldı.
- **Kamera düzeltmesi:** Kamera efekti boyut değişiminde yeniden çalışınca `?cam=salon` gibi başlangıç pozlarını maket pozuna geri götürüyordu; mod değişmediyse (kuşbakışı hariç) kamera artık yerinde kalır.
- **Görsel QA bulguları (3 tur):** Güneş hedefi sahne ağacında değildi (gölge kamerası orijine bakıyordu) → hedef sahnede `Object3D`. Göz hizasında tavan görünür ve gölge verir. Orta/yüksek profilde MSAA ×4 (süpürgelik ince kenarı SMAA ile toparlanmıyordu). N8AO yarıçapı 0.35 m. Lamba menzili oda boyutuyla sınırlı, gece dış zemin koyu. Örnekte hol mermer, mutfak beyaz seramik (`large_grey_tiles` dış mekân taşı gibi duruyordu).
- **Ertelenenler:** Oda bazlı duvar boyası (yüz → oda eşlemesi), boya renk seçici arayüzü, halı ve duvar doku seçenekleri (tuğla, lambri) Faz 6 malzeme slotlarıyla birlikte.

## 2026-12-12 — Faz 4
- **Editör = react-konva (konva 10, react-konva 19).** Dünya katmanı tek `Group` içinde metre cinsinden çizilir (ölçek = piksel/metre); yazılar ve ölçü etiketleri ekran uzayında sabit boyutta. Konva yalnızca editör açılınca yüklenir (lazy chunk, 113 KB gzip).
- **Her komut normalize eder:** Editör komutları saf fonksiyonlardır ve sonuçta `normalizeFloor` çalıştırır (birleşim bölme, köşe kaynağı, oda bulma). Bunun için `normalizeFloor` plan-core'dan dışa açıldı. Uç uca değen eş doğrultulu duvarlar normalize'da birleşmediği için "Duvarı böl" kalıcıdır.
- **Otomatik oda adları benzersiz:** `detectRooms` yeni odalara mevcut id/adlarla çakışmayan `room_auto_N` / "Oda N" verir (editörde oda eklendikçe adlar karışmasın diye).
- **Snap önceliği:** uç nokta > (açı ışını ile) duvar gövdesi > 45° adımlı açı (uzunluk 5 cm'e yuvarlı) > 5 cm ızgara. Tolerans ekranda 10 px. Alt basılıyken snap kapalı.
- **Hızlı çizim:** Duvar aracında rakam yazıp Enter, imlecin yönünde (açıya oturtulmuş) o uzunlukta duvar çizer; zincir ilk noktaya veya mevcut bir köşeye kapanınca biter. Kabul hedefi (2 dk) bunun için.
- **Geri al:** Belge geçmişi (en çok 200 adım) zustand store'unda; sürükleme boyunca önizleme `replace`, bırakınca tek adım. Seçim/görünüm geçmişe girmez.
- **Yönlendirme:** Router kütüphanesi yok; ekranlar sorgu parametresinden okunur (`route.ts`), `pushState` + `popstate`. Editör planı localStorage'da taslak (`ev3d.draft.v1`), böylece `?view=draft` ve yenileme planı kaybetmez. Önceki "parametresiz açılınca örnek 3D" davranışı ana sayfayla değişti; `?sample=2+1` aynen çalışır.
- **"3D'ye Geç":** `normalizePlan` uyarıları ve "kapalı oda yok" uyarısı varsa onay diyaloğu ("Yine de devam" / "Düzenlemeye dön"); duvarsız planda geçilmez.
- **Kapı varsayılanları** 0.9×2.1 m, pencere 1.2×1.3 m denizlik 0.9; boşluklar duvar ucuna/birbirine 5 cm'den yaklaşamaz, sığmazsa eklenmez.
- **Kapsam dışı (sonraya):** "Görüntüyü döndür/hizala" etkileşimli tutamak yerine panelde sayısal döndür/kaydır; otomatik algılanan elemanların sarı gösterimi hazır (`confidence < 0.6`) ama Faz 5 importer'larıyla anlam kazanacak.

