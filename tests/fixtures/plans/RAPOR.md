# Resim içe aktarma isabet raporu

Üretildi: 2026-12-23 · `node tools/fixtures/score_browser.mjs`

Kanallar: klasik CV + ONNX duvar modeli + Tesseract OCR (tur+eng), tamamı tarayıcıda yerel.

| Plan                 | Tür       | Duvar doğru | Fazla duvar | Kapı/pencere | Tür doğru | Oda | Oda adı | Eşya  | Fazla eşya | Ölçek hatası | Ölçek kaynağı | ML  | Süre    |
| -------------------- | --------- | ----------- | ----------- | ------------ | --------- | --- | ------- | ----- | ---------- | ------------ | ------------- | --- | ------- |
| 01-temiz-2-1         | clean     | 10/10       | 0           | 14/14        | 14        | 6/6 | 6/6     | -     | -          | -0.0%        | areas         | ok  | 25.3 sn |
| 02-temiz-l           | clean     | 10/10       | 0           | 11/11        | 11        | 5/5 | 5/5     | -     | -          | -0.0%        | dimensions    | ok  | 30.4 sn |
| 03-ilan-3-1          | listing   | 10/10       | 0           | 14/14        | 14        | 7/7 | 7/7     | -     | -          | -0.0%        | dimensions    | ok  | 23.9 sn |
| 04-egik-foto-2-1     | photo     | 9/10        | 0           | 13/14        | 13        | 6/6 | 6/6     | -     | -          | 0.5%         | dimensions    | ok  | 23.8 sn |
| 05-el-cizimi-1-1     | hand      | 7/7         | 0           | 7/7          | 7         | 3/3 | 3/3     | -     | -          | -0.6%        | dimensions    | ok  | 21.9 sn |
| 06-taranmis-3-1      | scan      | 10/10       | 0           | 14/14        | 14        | 7/7 | 5/7     | -     | -          | 0.0%         | dimensions    | ok  | 23.9 sn |
| 07-renkli-l          | color     | 10/10       | 0           | 11/11        | 11        | 5/5 | 5/5     | -     | -          | -0.0%        | dimensions    | ok  | 23.3 sn |
| 08-mobilyali-2-1     | furnished | 10/10       | 0           | 14/14        | 14        | 6/6 | 6/6     | -     | -          | -0.0%        | dimensions    | ok  | 23.6 sn |
| 09-olcusuz-1-1       | clean     | 7/7         | 0           | 7/7          | 7         | 3/3 | 0/3     | -     | -          | -0.0%        | doors         | ok  | 21.5 sn |
| 10-brosur-3-1        | brochure  | 13/13       | 0           | 13/13        | 13        | 8/8 | 8/8     | 39/39 | 0          | 1.0%         | areas         | ok  | 24.7 sn |
| 11-esyali-ilan-3-1   | listing   | 10/10       | 0           | 14/14        | 14        | 7/7 | 7/7     | 40/40 | 0          | -0.0%        | dimensions    | ok  | 24.4 sn |
| 12-esyali-el-1-1     | hand      | 7/7         | 0           | 7/7          | 7         | 3/3 | 3/3     | 19/19 | 0          | 0.3%         | dimensions    | ok  | 22.5 sn |
| 13-esyali-tarama-2-1 | scan      | 10/10       | 0           | 14/14        | 14        | 6/6 | 6/6     | 35/36 | 0          | 0.0%         | dimensions    | ok  | 23.6 sn |

**Temiz planlarda duvar isabeti:** 63/63 (100%), kabul eşiği %90.

Duvar "doğru": gerçek duvarın kapı/pencere dışı uzunluğunun ≥%80'i tahmin edilen duvarlarla örtülüyor. Ölçek hatası: bulunan piksel/metre ile gerçeği arasındaki fark.
