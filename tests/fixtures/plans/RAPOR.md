# Resim içe aktarma isabet raporu

Üretildi: 2026-12-12 · `node tools/fixtures/score_browser.mjs`

Kanallar: klasik CV + ONNX duvar modeli + Tesseract OCR (tur+eng), tamamı tarayıcıda yerel.

| Plan             | Tür       | Duvar doğru | Fazla duvar | Kapı/pencere | Tür doğru | Oda | Oda adı | Ölçek hatası | Ölçek kaynağı | ML  | Süre    |
| ---------------- | --------- | ----------- | ----------- | ------------ | --------- | --- | ------- | ------------ | ------------- | --- | ------- |
| 01-temiz-2-1     | clean     | 10/10       | 0           | 14/14        | 14        | 6/6 | 5/6     | -0.0%        | doors         | ok  | 18.5 sn |
| 02-temiz-l       | clean     | 10/10       | 0           | 11/11        | 11        | 5/5 | 5/5     | -0.0%        | dimensions    | ok  | 18.4 sn |
| 03-ilan-3-1      | listing   | 10/10       | 0           | 14/14        | 14        | 7/7 | 5/7     | -0.0%        | dimensions    | ok  | 18.0 sn |
| 04-egik-foto-2-1 | photo     | 9/10        | 0           | 13/14        | 13        | 4/6 | 1/6     | 1.2%         | doors         | ok  | 18.2 sn |
| 05-el-cizimi-1-1 | hand      | 7/7         | 0           | 7/7          | 7         | 3/3 | 3/3     | -0.6%        | dimensions    | ok  | 17.5 sn |
| 06-taranmis-3-1  | scan      | 10/10       | 0           | 14/14        | 14        | 7/7 | 5/7     | -0.8%        | doors         | ok  | 18.6 sn |
| 07-renkli-l      | color     | 10/10       | 0           | 11/11        | 11        | 5/5 | 5/5     | -0.0%        | dimensions    | ok  | 18.1 sn |
| 08-mobilyali-2-1 | furnished | 10/10       | 0           | 14/14        | 14        | 6/6 | 5/6     | -0.0%        | dimensions    | ok  | 18.0 sn |
| 09-olcusuz-1-1   | clean     | 7/7         | 0           | 7/7          | 7         | 3/3 | 0/3     | -0.0%        | doors         | ok  | 17.2 sn |

**Temiz planlarda duvar isabeti:** 40/40 (100%), kabul eşiği %90.

Duvar "doğru": gerçek duvarın kapı/pencere dışı uzunluğunun ≥%80'i tahmin edilen duvarlarla örtülüyor. Ölçek hatası: bulunan piksel/metre ile gerçeği arasındaki fark.
