# Duvar segmentasyon modeli (ONNX)

Resim içe aktarmanın ML kanalı `apps/web/public/models/wall-seg-int8.onnx` dosyasını kullanır.
Dosya git'e girmez (~44 MB); yoksa analiz klasik CV + OCR ile devam eder.

- Model: [phungpx/RMBG-1.4-wall-segmentation-cubicassa](https://huggingface.co/phungpx/RMBG-1.4-wall-segmentation-cubicassa)
  (RMBG-1.4 / IS-Net, CubiCasa5K ile duvar maskesi için eğitilmiş).
- **Lisans: ticari olmayan kullanım** (BRIA RMBG-1.4 + CubiCasa5K CC BY-NC 4.0). Ticari
  kullanımdan önce lisans alınmalı ya da model değiştirilmeli.
- Nicemleme: yalnızca Conv ağırlıkları int8 (kanal başına, simetrik), aktivasyonlar float.
  Dinamik int8 nicemleme bazı planlarda maskeyi bozduğu için kullanılmadı.

## Kurulum (Windows)

```powershell
python -m venv tools/ml/.venv
tools/ml/.venv/Scripts/python.exe -m pip install torch --index-url https://download.pytorch.org/whl/cpu
tools/ml/.venv/Scripts/python.exe -m pip install safetensors onnx onnxruntime numpy pillow onnxscript
```

Model dosyalarını (`briarmbg.py`, `MyConfig.py`, `model.safetensors`) Hugging Face'ten
`tools/ml/.cache/rmbg-wall/` içine indir, sonra:

```powershell
pnpm ml:export
tools/ml/.venv/Scripts/python.exe -I tools/ml/eval_fixtures.py apps/web/public/models/wall-seg-int8.onnx
```

`eval_fixtures.py`, test planlarındaki gerçek duvarlara göre maske IoU'sunu verir (Faz 5: 0.82).
