# Görsel QA baseline

Faz 3 sonunda (2026-12-12) kullanıcı onayıyla kaydedildi. Kaynak: `visual-qa` ajanının 3. turu.

- Adres: `/?sample=2+1&qa=1&cam=<preset>` (gece: `&time=22`), 1600×900, DPR 1
- Headless Chromium, donanım GPU'su (`--use-angle=default --enable-gpu --ignore-gpu-blocklist`)
- Dosyalar: `maket-kd`, `kusbakisi`, `salon`, `mutfak`, `maket-kd-gece`

Baseline yalnızca kullanıcı onayıyla güncellenir. Farklı GPU/sürücüde küçük piksel farkları beklenir.
