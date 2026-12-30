# Dr Parking PC — Roadmap Pengembangan

Dokumen acuan roadmap proyek `Mrmgnt/dr-parking-pc` (Web & HP, Three.js + Vite).

## v6 — Koridor ringkas dan anggaran render browser

Bagian versi lama di bawah adalah riwayat, bukan jaminan FPS atau daftar rute aktif.

- PGC–Dewi Sartika–SDD: fasad prosedural, pos, pagar, kanopi, paving dan bayangan kontak.
- Cipondoh Makmur–KH Hasyim Ashari–Cikokol–Tangcity Mall menggantikan Alam Sutera. Pilihan lama `cipondoh_alsut` dibaca sebagai `cipondoh_tangcity`. Kedua koridor bukan rekonstruksi geografis 1:1.
- Tier 0: pantulan planar maksimal 512 px, bloom ambang HDR (bukan mask objek), grading dan sorot PJU sore/malam. Tier 1 tanpa pantulan dan sorot PJU. Tier 2 render langsung, tanpa shadow map atau post-processing, satu spion per frame.
- Kendaraan bergerak memakai GLB dekat, mesh menengah dan atlas delapan sudut jauh. Batas nominal High 35/80/180 m, dengan hysteresis. Jalankan `node scripts/check-traffic-lod.mjs` dan `npm run build`.

### Pengukuran lokal

[Perbandingan parkiran](docs/visual-v6/comparison.jpg): kiri baseline `8afcca5`, kanan v6. Atas SDD, bawah tujuan mall lama vs Tangcity. Kamera tetap, siang, High, Chrome headless 800×480. Hitungan satu render termasuk pass tambahan, bukan rerata perjalanan.

| Area | Draw calls awal / v6 | Segitiga awal / v6 |
| --- | ---: | ---: |
| SDD | 172 / 166 | 155.173 / 126.485 |
| Mall | 115 / 110 | 106.277 / 79.765 |

POV awal rute, Low dipaksa, DPR 0,85, Intel Iris Xe, setelah 6,5 detik, 120 interval animasi: Dewi Sartika **34,2 FPS** (29,2 ms), Cipondoh **45,8 FPS** (21,8 ms). Sampel pendek sebelumnya sempat 21,3 FPS di Dewi Sartika. Target desktop 60 FPS belum tercapai. Aset public tetap 8.964.037 byte; JS gzip naik sekitar 1,7 kB. Gambar dokumentasi tidak termasuk build.

Uji kedua pusat target: tanpa tabrakan dan lolos pemeriksaan posisi parkir. Spion POV dan pergantian preset waktu diuji. Belum diuji: berkendara penuh hingga menang, HP fisik, dan stabilitas jangka panjang.

---

## Status Selesai — v2.0 (Fondasi Modular & Tema Indonesia)
- [x] Migrasi arsitektur dari single-file `index.html` (10,6 MB) ke **Vite + Three.js modular** (`index.html` ~29 kB / 6,14 kB gzip).
- [x] Ekstrak seluruh **10 model `.glb`** ke `public/models/` (lazy-load + browser cache).
- [x] **Transmisi Matic Realistis** default: *Safety Interlock* (pindah dari `P` wajib injak rem `S`) + Rem Tangan / **EPB** (`Space` atau tombol HUD).

---

## Status Selesai — v3.0 (Visual Sinematik, Spion 60 FPS, Foto-ke-3D, LOD & IDM Traffic)

### Fase 0 — Optimasi Spion POV Tanpa Lag (60 FPS)
- [x] Resolusi native pas kaca: kiri/kanan **`256×160`**, tengah **`384×128`** (~4× lebih hemat fragment).
- [x] Matikan mipmap (`generateMipmaps = false`, `LinearFilter`, `stencilBuffer: false`) & potong `cam.far` ke `95 m`.
- [x] Sembunyikan `playerModelGroup`, `Reflector`, dan *volumetric cones* selama pass spion.
- [x] Jadwal update adaptif cerdas: **60 FPS penuh** untuk ke-3 spion di Tier 0 Desktop, dan prioritas spion tengah + sisi sein/belok aktif di Tier 1–2 HP.

### Fase 1 — Pipeline Foto-ke-3D Ringan (Cutout + Multi-View + Depth-Relief Shader)
- [x] Optimasi 10 tekstur referensi nyata di `public/textures/refs/` (total hanya ~480 KB!).
- [x] **Flood-fill Asphalt Background Cutout** + **Depth Field $d(u,v)$** + **3×3 Sobel Tangent-Space Normal Map** + **Night Emissive Extraction** (`src/engine/depthReliefMaterial.js`).
- [x] **Displaced Vertex Grid Mesh** + **Parallax Relief Shader** (`onBeforeCompile` pada `MeshStandardMaterial`) sehingga fasad ruko/warung & motor/mobil tampak timbul secara 3D.
- [x] **Multi-View Orthographic Synthesizer** (`src/vehicles/assetAtlas.js`) untuk motor (**Vario merah, Scoopy, Ojol Grab**) & mobil (**Yaris abu velg putih, Bluebird, EV Taxi, Angkot M16/T07, LCGC, MPV**).

### Fase 2 — 5 Pilar Rendering Three.js
- [x] **PBR Tekstur Penuh** (`src/engine/visualUpgrade.js`): Sobel tangent-space `normalMap` + `roughnessMap` untuk aspal lembap, **jalur sepeda hijau Jl. Dewi Sartika**, **paving herringbone gerbang PT SDD**, kanstin hitam-putih, beton, & rumput.
- [x] **Planar Reflection** (`src/engine/planarReflection.js`): `Reflector` half-res dengan shader masker genangan aspal + riak halus + Fresnel (otomatis mati di pass spion & Tier rendah).
- [x] **Emissive Bloom** (`src/engine/postProcess.js`): `UnrealBloomPass` selektif pada lampu rem/headlamp HDR, mahkota taksi, rambu menyala, & jendela malam.
- [x] **Volumetric Light** (`src/engine/volumetricLights.js`): GLSL additive Fresnel light-cone untuk headlamp mobil pemain & `InstancedMesh` lampu jalan PJU.
- [x] **Color Grading + Preset Waktu** (`src/engine/postProcess.js`): split-toning, kontras, saturasi, vignette + tombol HUD `☀ SIANG / 🌇 SORE / 🌙 MALAM` (shortcut `T`).

### Fase 3 — Instancing, Road Chunking & 3-Tier Level of Detail (LOD)
- [x] **3-Tier Vehicle & Scooter LOD** (`src/vehicles/indonesiaFleet.js`): LOD 0 (<38 m full 3D/cross-relief), LOD 1 (38–96 m single projected mesh), LOD 2 (96–195 m fast distant proxy), >195 m culled.
- [x] **Spatial Chunk Streamer (`140 m` per chunk)** + **`InstancedMesh`** untuk marka jalan, tiang listrik + kabel fiber melengkung, & kerucut cahaya PJU (`src/engine/lodSystem.js`).

### Fase 4 — Lalu Lintas & Kemacetan Intelligent Driver Model (IDM)
- [x] Rumus peneliti **IDM (Treiber et al.)**: $a_{\text{IDM}} = a\bigl[1 - (v/v_0)^4 - (s^*/s)^2\bigr]$ (`src/physics/idmTraffic.js`).
- [x] Kecepatan & karakter unik tiap kelas kendaraan ($\pm 13\%$ variasi individu), motor *lane-filtering* di jalur sepeda hijau, **angkot ngetem** memicu gelombang macet *stop-and-go*, serta deteksi mobil pemain di depan.

### Fase 5 — Rekonstruksi Semi-Realistis ~800 m Jl. Dewi Sartika & Cipondoh–Alam Sutera
- [x] **Rute 1 (`pgc_dewi`)**: Lajur kiri Indonesia, jalur sepeda hijau di kedua sisi, median kanstin hitam-putih ber-U-turn, **PGC Cililitan** → **SPBU Pertamina + PKL payung merah + Plang Hijau Dishub** → **Ruko MyLintas/PaninBank/Indomaret** → **RSUD Budhi Asih + selter angkot ngetem** → pohon beringin rimbun, bollard, plang **`← SDD`**, & **paving herringbone PT Swadharma Duta Data No. 262**.
- [x] **Rute 2 (`cipondoh_alsut`)**: Gang beton **Cipondoh Makmur** (**Warung AHA Agen Kelapa Muda & Ijo + keranjang kelapa 3D**, polisi tidur, kabel udara, mobil warga) → Boulevard **Jl. Jalur Sutera Barat** (median palem, arus cepat IDM) → **Mall @ Alam Sutera**.

---

## Ide Pengembangan Lanjutan (Opsional v3.1+)
- [ ] Tambah rute baru Indonesia (mis. Sudirman–Thamrin / Kemang / Malioboro / Tol Dalam Kota).
- [ ] Tambah suara klakson khas motor/angkot & ambience jalan raya Jakarta.
- [ ] Bungkus sebagai **PWA** offline-installable atau APK Android via **Capacitor**.

---

## Status Selesai — v3.5 (Blender-Grade GLB Clearcoat Fleet & Curved Authentic Corridors)
- [x] **Semua Mobil & Motor NPC `LOD 0` Naik Kelas ke `.glb` Lengkung + Automotive Clearcoat PBR (`MeshPhysicalMaterial`)**:
  - Re-skin `prius-low.glb`, `civic2023-low.glb`, `civic2015-low.glb`, dan `alphard-low.glb` dengan cat `clearcoat: 1.0` untuk **Bluebird Taxi, EV Taxi, Yaris Gunmetal Velg Putih, dan Luxury MPV**.
  - Kompilasi 3 model `.glb` lengkung baru (`scripts/generate-sculpted-glbs.mjs`): **`angkot-low.glb`** (M16, B02, Si Benteng), **`lcgc-low.glb`**, dan **`scooter-rider.glb`** (Motor Matic 3D utuh + Pengendara & Helm 3D + roda berputar real-time).
- [x] **Geometri Jalan Berkelok (Spline Curved Road Ribbon — `src/world/roadRibbon.js`)**: pita aspal PBR, jalur sepeda hijau, marka putus-putus, dan kanstin hitam-putih melengkung mulus mengikuti rute.
- [x] **Ekspansi Landmark Nyata & Tekstur Fotorealistis (`public/textures/landmarks/`)**:
  - **PGC → Dewi Sartika**: Fasad PGC Cililitan + Skybridge Halte TransJakarta, SPBU Pertamina + Plang Dishub, **JPO Dewi Sartika 3D + Pelican Crossing**, Ruko Kuliner Padang/Apotek/Bengkel + Ruko PaninBank/Indomaret, RSUD Budhi Asih, Gerbang **`← SDD` No. 262**.
  - **Cipondoh → Alam Sutera**: Gang Cipondoh Makmur + Gapura + Warung Agen Kelapa Muda → **Jl. KH Hasyim Ashari (Pinang + Angkot B02)** → **Overpass Beton Tol Jakarta–Tangerang (Kunciran)** → **IKEA Alam Sutera, BINUS @ Alam Sutera, Menara Kaca 30 Lantai The Prominence** → **Atrium Kaca Lengkung 3D Mall @ Alam Sutera**.

---

## Status Selesai — v4.0 (Anti-Blocky Streetscape, Gaze-Aware 225m GLB LOD & Full Urban Cross-Section)
- [x] **Gaze-Aware Far LOD (`225 m` di Depan Pandangan · Zero Box Pop-In)**:
  - `updateVehicleLOD` kini menggunakan vektor arah pandang kamera `(fx, fz)`: kendaraan di depan pandangan pemain **tetap berwujud 3D `.glb` lengkung (`LOD 0`) sampai `225 m`** (tanpa pernah berubah jadi kotak!), sementara kendaraan di belakang kamera (*saat tidak dilihat*) otomatis disederhanakan pada `26 m` & di-*cull* pada `56 m` (atau tetap `.glb` `88 m` saat mode `POV + spion` aktif!).
  - **Directional Chunk Streaming**: mengaktifkan chunk `360 m` ke depan arah pandang kamera dan `130 m` di belakang kamera agar gedung tinggi tidak pernah muncul mendadak (*pop-in*).
- [x] **Penampang Jalan & Trotoar Kota Realistis (`visualUpgrade.js` + `roadRibbon.js`)**:
  - Perbaikan skala UV meter nyata pada `bikeLaneMap` (`6,0 m` per tile) & aspal koridor (`8,0 m` per tile).
  - Tekstur aspal ber-**Gutter AO** (kotoran gelap tepi kanstin & median), kilau jejak ban, kisi besi drainase (*storm-drain grates*), & panah arah lajur.
  - **Pita Trotoar Paving Merah-Abu Bertingkat (`+14 cm`) + Ubin Pemandu Kuning (*Tactile Guiding Block*) + Halaman Beton Ruko (`15 m`)** menutup habis seluruh celah rumput kosong di bawah bangunan.
- [x] **Kit Arsitektur 3D Anti-Blok (`src/world/indonesianArchitecture.js`)**:
  - **Ruko 3D Berlapis**: kolong kaki lima *recessed* + deretan pilar beton, kanopi spandek miring, lis beton & parapet atap, plang **Neon-Box 3D menjorok tegak lurus jalan** (*Indomaret, RM Padang, Apotek, ATM, Bengkel*), unit AC, **toren air oranye/biru** di atap, serta **barisan motor parkir** di halaman ruko.
  - **Rumah Tinggal 3D Cipondoh Makmur**: atap genteng limas/perisai miring 3D + lisplang putih, teras depan bertiang, pintu kayu + jendela kaca, kanopi carport, dan pagar besi/tembok rumah.
- [x] **Pohon Daun Alpha-Cutout Organik & Detail Pinggir Jalan (`src/world/streetScenery.js`)**:
  - Menggantikan pohon bola poligon dengan cabang kayu bercabang + rumpun daun *alpha-cutout* berlapis, pohon palem berpelepah menyirip melengkung, rambu *Dilarang Stop* Dishub, gardu PLN, & tanaman semak median boulevard.

---

## Status Selesai — v4.5 (Eliminasi Stutter "Ngadet", Fix 5 Bug Sisi Map & Baked Vertex-AO)
- [x] **Eliminasi Total Stutter "Ngadet-Ngadet"**:
  - Memangkas ~3.000 mesh statis menjadi **~110 mesh per koridor (~25× lebih ringan!)**: seluruh pilar/kanopi/lis/AC/toren ruko & seluruh elemen rumah Cipondoh digabung (`mergeGeometries`) + **Vertex Ambient Occlusion** ke 1 mesh per bangunan; ratusan pohon, palem, & motor parkir dijadikan **global `InstancedMesh` (total 5 draw call)**.
  - Memindahkan `stepIndonesianRoute` keluar dari substep fisika `120 Hz` (kini tereksekusi tepat `1×/frame`).
  - Menambahkan **interpolasi pose fisika sub-frame (`prevCarPose`)** + **frame-rate-independent exponential camera damping (`1 - exp(-rate * dt)`)** + *jerk-limiter* percepatan IDM.
- [x] **Fix 5 Bug Geometri Sisi Map**:
  1. Trotoar (`+14 cm`) & apron beton kini terbelah rapi di bukaan gerbang **SPBU Pertamina**, **Gerbang `← SDD` No. 262**, dan **Mall @ Alam Sutera** (kotak target parkir `y=0.025` tidak lagi tertimbun!).
  2. Tiang listrik & bentangan kabel hitam kini mengikuti vektor normal tegak lurus kurva jalan `(nx, nz)` dan melewati bukaan gerbang.
  3. Ruko 2-pintu (`18,8 m`) & rumah Cipondoh ditempatkan dengan **`sampleCurvatureSafeXs`** berbasis jarak busur nyata sehingga **0% bertumpuk di tikungan dalam**.
  4. `Reflector` genangan air kini menggunakan **`buildCurvedReflectorXYGeometry`** yang 100% terkunci di dalam pita aspal berkelok.
  5. Mulut gang **Cipondoh Makmur → Jl. KH Hasyim Ashari** kini memiliki **pelebaran *bellmouth intersection* mulus** + garis henti + latar horizon kota (*distant urban skyline*).

---

## Status Selesai — v5.0 (10-Point 3D Graphics Pipeline, Zero Wrong-Way Bug, Layer-3 60 FPS Dynamic Mirrors, Two-Bone IK Cockpit & All-Map Realism)

### Progress Checklist v5.0
- [x] **1. Fix Total Bug Mobil Lawan Arah (`src/physics/idmTraffic.js`)**:
  - Setiap agen menyimpan `homeLat` terkunci sesuai arah (`dir = +1` selalu di jalur kiri `latOffset <= -1.2`, `dir = -1` selalu di jalur kanan `latOffset >= +1.2`) termasuk setelah *respawn* ujung koridor & *filtering* motor.
  - Posisi 3D kendaraan dihitung presisi di atas normal tegak lurus kurva jalan `(nx, nz)` dengan orientasi tangen mulus.
- [x] **2. Spion POV Ultra-Cepat (`Dedicated Layer 3 + Layer 2`) & Dinamis (`src/game/core.js`)**:
  - Kamera spion kini eksklusif merender **`Layer 3` (jalan, marka, kotak parkir, kanstin, barrier, mobil parkir/NPC) + `Layer 2` (tepi bodi mobil pemain)** — melewati ribuan gedung/pohon/kabel kota sehingga **>5× lebih ringan & terkunci 60 FPS** di semua 9 map.
  - **Auto-Reverse Curb Tilt & Dynamic Steering Pan**: spion samping otomatis sedikit menunduk (`-0,34 m`) menampilkan garis parkir saat masuk gigi `R`, dan membuka sudut pandang mengikuti belokan stir/sein.
- [x] **3. Next-Gen 3D POV Cockpit (`src/vehicles/povCockpitUpgrade.js`)**:
  - Dashboard & rim stir berlapis **Tangent-Space Normal-Mapped Pebble-Grain Leather + Jahitan Benang**.
  - **Lengan & Tangan Pengemudi 3D (`THREE.SkinnedMesh` Linear Blend Skinning + Analytical `Two-Bone IK`)** memegang & memutar stir real-time (`-540°..+540°`).
  - **Tuas Transmisi Matic 3D Hidup** bergerak mulus di rel `P → R → N → D` + *Natural G-Force Head Physics* nyaman.
- [x] **4. Generasi Khusus 6 Model `.glb` High-Subdivision Halus, Deduplikasi Buffer Ringan & Lampu Belakang Multi-Lensa (`scripts/generate-sculpted-glbs.mjs`)**:
  - *Indexed Smooth Vertex Normals* (`mergeVertices` + `computeVertexNormals`) + deduplikasi buffer glTF 2.0 untuk roda/komponen kembar (memangkas ukuran binary >50% tanpa mengurangi kehalusan permukaan!).
  - **`car-taillight.glb` (`108,8 KB`)**: rakitan lampu belakang 3D multi-elemen (housing bezel kapsul gelap, *L-shaped LED ruby light-bar*, kristal lampu mundur putih, permata sein *amber*) + proyektor headlamp ganda & DRL; dipasang pada mobil pemain, armada Indonesia, & mobil parkir/NPC semua map.
  - **`angkot-low.glb` (`274,4 KB`)**, **`lcgc-low.glb` (`244,0 KB`)**, **`scooter-rider.glb` (`315,2 KB` dengan 2 *glTF Blendshape MorphTargets*)**, **`cipondoh-house.glb` (`153,1 KB` — genteng gelombang 3D sinusoidal, pilar teras bulat, kanopi lengkung, pagar besi tempa)**, dan **`jakarta-ruko.glb` (`36,5 KB` — pilar oktagonal halus, kanopi polikarbonat lengkung, toren kubah 22-segmen)**. Total payload 6 `.glb` baru hanya **1,13 MB**!
- [x] **5. Sinkronisasi Grafik Seluruh 9 Map (`src/world/legacyMapsUpgrade.js`)**:
  - Mengganti seluruh gedung kotak primitif, pohon bola `SphereGeometry`, kanstin lama, dan mobil parkir kotak di **Stage 11, Paralel, Seri 90°, Serong 45°, Lalu Lintas, Jalan Raya, dan Parkir Mall 3 Lantai** agar 100% setara dengan **Dewi Sartika** & **Cipondoh–Alam Sutera** (termasuk GGX Epoxy sheen di Mall & cat Clearcoat pada semua mobil parkir/NPC).
- [x] **6. Implementasi Lengkap 10-Point Graphics Spec + Panel `⚙ GFX` (`F3` — `src/engine/graphicsInspector.js`)**:
  1. `Wireframe overlay` (toggle live)
  2. `Linear blend skinning` (`THREE.SkinnedMesh` lengan pengemudi)
  3. `Two-bone IK` (`solveTwoBoneIK` real-time ke rim stir)
  4. `UV checked` (clean UV unwrap + toggle UV Checkerboard live)
  5. `Tangent-Space Normals` (Sobel PBR + kulit dashboard)
  6. `GGX Roughness` (`MeshPhysicalMaterial` Trowbridge-Reitz/GGX + Clearcoat 1.0)
  7. `Facial / Rider Blendshapes` (glTF `morphTargets` anggukan/condong pengendara motor)
  8. `Three-point lighting` (Key Sun + Fill Hemi + Dedicated Rim DirectionalLight)
  9. `PCF Shadow Mapping` (`THREE.PCFSoftShadowMap`)
  10. `Depth of Field` (Single-pass optical horizon DoF di `postProcess.js`)
- [x] **7. Verifikasi Runtime & Optimasi Web/Mobile**:
  - Stress-test 3.000 step simulasi IDM (termasuk *respawn* koridor & zona ngetem): **0 pelanggaran lawan arah**.
  - Audit presisi solver `solveTwoBoneIK` (`-540°..+540°`): error panjang tulang `< 0,0001 m`.
  - Production bundle `npm run build` sukses bersih (`core.js` 48,08 KB gzip, `index.js` 42,08 KB gzip, `three.js` 177,31 KB gzip).
