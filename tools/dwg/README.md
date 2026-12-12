# DWG dönüştürücü (LibreDWG)

`POST /api/convert-dwg` (apps/api) DWG dosyasını LibreDWG'nin `dwg2dxf` aracıyla DXF'e çevirir.
Araç repoya girmez (GPL-3.0, ayrı bir program olarak çalıştırılır); her makinede bir kez kurulur.

## Windows

1. https://github.com/LibreDWG/libredwg/releases/tag/0.15 adresinden `libredwg-0.15-win64.zip`
   ve `dist.sha256` dosyalarını indir.
2. SHA-256'yı kontrol et: `d1470a554df855d6adc6423e6e6dc564ff1ac64506d552c34816ce6b454e23da`.
3. Zip'i `tools/dwg/libredwg/` içine aç (`tools/dwg/libredwg/dwg2dxf.exe` oluşmalı).

## Linux / macOS

Paket yöneticisinden `libredwg` kur (ör. `apt install libredwg-tools`) ve sunucuya yolunu ver:
`DWG2DXF_PATH=/usr/bin/dwg2dxf`.

## Sunucu ayarları

- `DWG2DXF_PATH`: dwg2dxf'in tam yolu (verilmezse `tools/dwg/libredwg/dwg2dxf[.exe]`).
- `MAX_UPLOAD_MB`: yükleme sınırı (varsayılan 20).
- `API_PORT`: API portu (varsayılan 8787).

Araç yoksa uç nokta 501 döner ve arayüz "DWG'yi DXF veya PDF olarak dışa aktarıp yükleyin"
mesajını gösterir. Test DWG'leri `dxf2dwg` ile test DXF'lerinden üretilir
(`pnpm fixtures:formats`).
