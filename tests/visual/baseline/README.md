# Görsel QA baseline

2026-12-23'te kullanıcı onayıyla yenilendi (doğramalar, koyu duvar kesiti, yeni ton; commit `bf4dec8`). İlk sürüm: Faz 3 sonu, 2026-12-12.

- Adres: `/?sample=2+1&qa=1&cam=<preset>` (gece: `&time=22`), 1600×900, DPR 1
- Headless Chromium, donanım GPU'su (`--use-angle=default --enable-gpu --ignore-gpu-blocklist`)
- Dosyalar: `maket-kd`, `kusbakisi`, `salon`, `mutfak`, `maket-kd-gece`

Baseline yalnızca kullanıcı onayıyla güncellenir. Farklı GPU/sürücüde küçük piksel farkları beklenir.
