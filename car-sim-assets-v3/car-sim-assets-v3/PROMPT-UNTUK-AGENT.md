# PROMPT UNTUK AGENT CODE — copy-paste dari garis di bawah

---

Pasang asset v3 dari zip `car-sim-assets-v3.zip` ke game car simulator Three.js ini. Jangan ubah gameplay, kontrol, fisika, atau SFX yang sudah jalan. Fokus: fix jalan putih-putih, gedung baru, langit, rumput, blending, render 5 poin, tetap enteng di web.

## 1. Fix putih-putih di jalan raya (prioritas)
Penyebab dugaan: tekstur aspal lama punya band terang/markah tepi yang ikut ter-repeat melintang saat repeat X > 1, ditambah specular band dari roughness tidak merata, sehingga muncul pita putih berulang melintang jalan.
- Ganti material jalan dengan `textures/road_asphalt_fixed/` (2 lajur) dan `textures/road_raya_tangerang/` (3 lajur, versi fix), jalan komplek pakai `road_komplek_fixed/`.
- Repeat HANYA memanjang jalan: `repeat.set(1, panjangJalan/12)`, jangan repeat X. Lebar jalan sesuaikan skala mesh ke `world_size_m_per_tile` di material.json.
- `wrapS/wrapT = RepeatWrapping`, `anisotropy = renderer.capabilities.getMaxAnisotropy()`, generateMipmaps true, minFilter LinearMipmapLinear.
- roughness 0.96 merata dari material.json, metalness 0. Jangan pakai envMapIntensity tinggi di aspal (maks 0.25) biar tidak ada specular band.

## 2. Gedung baru koridor SDD–PGC
Tambahkan 4 gedung dari `textures/`: `azko_facade` (panel merah kaca grid), `rs_budi_asih_facade` (putih garis biru, menara kaca tengah), `astra_motor_facade` (silver aksen merah, kaca teal), `binawan_facade` (putih strip jendela biru). Referensi bentuk ada di `reference/*_small.jpg`.
- 1 tile = 1 fasad utuh (repeat [1,1]), dimensi dari `world_size_m_per_tile`. Sisi/belakang gedung pakai material lama (concrete_wall/glass_curtain) atau fasad yang sama di-mirror.
- Blending antar gedung: parapet + sambungan blok pakai `building_edge_trim`, tepi jalan `sidewalk_curb` (curb hitam-putih menghadap aspal), pagar depan RS/kampus/komplek `wall_fence`. Samakan tinggi trotoar dan garis parapet antar blok supaya komplek nyambung rapi, variasikan tinggi gedung ±20% dan offset mundur 0–2 m.

## 3. Langit + rumput + pohon
- `textures/sky_day/sky_equirect.png` (2048×1024): `mapping = EquirectangularReflectionMapping`, jadikan `scene.background` dan `scene.environment` (PMREMGenerator). `sky_sunset` untuk mode sore. Sejajarkan DirectionalLight matahari ke azimuth matahari di tekstur (x=1536/2048).
- Tanah hijau ganti `grass_ground` (repeat [8,8] per 6 m, anisotropy max), kanopi pohon `tree_canopy` dengan InstancedMesh (satu geometry, ratusan instance), batang silinder coklat instanced juga.

## 4. Render 5 poin (hemat performa web)
1. **PBR texture**: MeshStandardMaterial, map+normalMap (tangent-space OpenGL)+roughnessMap (GGX)+aoMap+emissiveMap dari tiap folder; basecolor/emissive SRGB, map lain linear.
2. **Planar reflection**: hanya untuk lantai basah/kaca mall, Reflector resolusi 512 (768 desktop), satu plane saja; kaca gedung cukup envMap dari sky. Matikan di HP/low tier.
3. **Emissive bloom**: UnrealBloomPass strength 0.35, radius 0.6, threshold 0.85; emissiveIntensity dari material.json (0.8–1.2), naikkan malam hari.
4. **Volumetric light**: cara murah — FogExp2 tipis + cone/plane additive shaft dari lampu jalan/matahari opacity ≤0.12; jangan ray-marching penuh di web.
5. **Color grading**: ACESFilmicToneMapping exposure 1.05, outputColorSpace SRGB, ShaderPass akhir saturasi 1.08 kontras 1.04.

## 5. Optimasi enteng web
- pixelRatio cap 1.5 desktop / 1.25 HP, kualitas adaptif turunkan bloom/reflection dulu saat FPS < 45.
- Instancing gedung berulang, pohon, pagar, lampu; gabung material sejenis; frustum culling bawaan jangan dimatikan.
- Tekstur sudah ringan (basecolor/normal 1024, map lain 512, PNG quantized); bila build mendukung, konversi ke KTX2 (Basis) atau WebP, jangan naikkan resolusi.
- Shadow PCFSoft 2048 mengikuti pemain, bias -0.0004, normalBias 0.02; DOF hanya mode foto.
- Verifikasi akhir: jalan tidak ada lagi pita putih melintang, 4 gedung baru tampil, langit+rumput bertekstur, FPS stabil, tidak ada console error. Laporkan sebelum/sesudah + FPS.

---


## v3 photorealistic facades
4 fasad (azko_facade, rs_budi_asih_facade, astra_motor_facade, binawan_facade) di-redo photorealistic dari referensi user, bukan cartoon, bukan foto asli. Pakai repeat [1,1] per tampak depan gedung, emissive untuk bloom.
