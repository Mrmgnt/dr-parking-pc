# Master Plan v9.0 — Progress & Quota-Safe Checkpoint Tracker

> **Status Akhir**: **100% SELESAI (`[x] All Phases Completed & Verified`)**
> Seluruh 12 poin permintaan user beserta integrasi paket aset Google Drive (`MagnetDrive simulator` / `car-sim-assets-tangerang-photoreal.zip`) telah selesai diimplementasikan, dikompilasi, dan lolos verifikasi otomatis & WebGL runtime check.

---

## Ringkasan Status Fase

| Fase | Deskripsi Target | Status | Catatan / File Terkait |
| :--- | :--- | :---: | :--- |
| **Fase 0** | Setup `PLAN_V9_PROGRESS.md` & Integrasi Aset Google Drive (`17 SFX MP3/WAV` + `19 set PBR Photoreal 4,69 MB`) | `[x] Done` | `public/sfx/*`, `public/textures/tangerang/*` |
| **Fase 1** | Anti-Stuck Spawn (`clearSpawnZone`), Free Roam `"SPAWN LAGI"` di Tempat yang Sama, Jalan Raya Ramai (64 Kendaraan) & 37 Mobil Parkir Permanen di Semua Parkiran (Poin 1, 2, 3, 6) | `[x] Done` | `src/world/unifiedCity.js`, `src/game/core.js` |
| **Fase 2** | Fisika & Animasi Mobil Crash / Terpental Berbasis Kecepatan × RPM + Nama Jalan/Kawasan Live di Kiri Atas `#stageLabel` (Poin 4, 5) | `[x] Done` | `src/physics/crashPhysics.js`, `src/game/core.js` |
| **Fase 3** | Tombol `SPACE` Klakson Pemain, Klakson Otomatis Motor/Mobil NPC & 13 Voice SFX Dialog Pengendara Indonesia (Poin 9, 10, 11) | `[x] Done` | `src/audio/streetAudio.js`, `public/sfx/`, `index.html`, `src/styles.css`, `src/game/core.js` |
| **Fase 4** | Rute Google Maps (`Mall PGC → Dewi Sartika → SDD 262 → Sambung Cipondoh Makmur → Cikokol → Tangcity Mall`), Gedung SDD Non-Blocky (`sdd-office.glb`) & Upgrade Detail Mobil/Motor (Poin 7, 8, 12) | `[x] Done` | `scripts/generate-sculpted-glbs.mjs`, `public/models/sdd-office.glb`, `src/vehicles/indonesiaFleet.js`, `src/world/indonesianArchitecture.js`, `src/world/unifiedCity.js` |
| **Fase 5** | Verifikasi Otomatis, Build Produksi (`npm run build`), WebGL Zero-Error Check & Dokumentasi Akhir | `[x] Done` | `PLAN_V9_PROGRESS.md`, `ROADMAP.md`, `walkthrough.md` |

---

## Detail Checklist 12 Poin User
- [x] **1.** Fix bug spawn/respawn menumpuk dengan mobil/motor NPC (`unifiedCity.clearSpawnZone(x, z, 34)` menggeser seluruh NPC dalam radius 34 m setiap spawn/respawn)
- [x] **2.** Buat arus kendaraan lebih ramai saat di jalan raya / arteri utama (`64` kendaraan aktif: 40 maju + 24 arah lawan; 2/3 armada khusus bersirkulasi meramaikan Jalan Raya/Dewi Sartika/Cikokol dengan U-turn mulus sebelum/sesudah gang sempit Cipondoh)
- [x] **3.** Jangan hilangkan mobil-mobil di semua area parkiran (`37` mobil parkir 3D Clearcoat `.glb` permanen selalu hidup di PT SDD No. 262, Mall PGC L1–L3, Plaza Tangcity, Cikokol Paralel, Stage 11, SPBU, & Teluk Jalan Raya di semua mode termasuk Free Roam)
- [x] **4.** Animasi & fisika mobil nabrak/terpental proporsional kecepatan × RPM (`src/physics/crashPhysics.js`: rebound fisik, putaran yaw, guncangan suspensi pitch/roll/heave, kamera shake, percikan api & asap ban 3D, lampu hazard otomatis, serta efek mental ke mobil/motor NPC yang ditabrak)
- [x] **5.** Nama kawasan/jalan di pojok kiri atas (`#stageLabel`) otomatis berubah real-time mengikuti lokasi (`SIMPANG MALL PGC`, `PARKIR MALL PGC · L1/L2/L3`, `JL. DEWI SARTIKA`, `PT SWADHARMA DUTA DATA`, `GANG CIPONDOH MAKMUR`, `JL. KH HASYIM ASHARI`, `PARKIR TANGCITY MALL`, `JALAN RAYA ARTERI`, `BUNDARAN TAMAN KOTA`)
- [x] **6.** Di Free Roam saat crash muncul tombol **`↻ SPAWN LAGI`** dan langsung respawn di lokasi jalan yang sama (bukan kembali ke titik awal) + `clearSpawnZone`
- [x] **7.** Gedung **PT Swadharma Duta Data** (`sdd-office.glb` sesuai foto `sdd_ref.jpeg`: curtain-wall kaca biru reflektif 4,5 lantai, pilaster aluminium charcoal, logo `SDD)` di mahkota atas, kanopi kaca tie-rod, pos satpam 262, plang `◄ SDD )`, paving herringbone, MPV hitam parkir kiri-kanan, gedung tetangga kiri/kanan & seberang) + urutan rute sesuai Google Maps (`Mall PGC → Jl. Dewi Sartika → SDD No. 262` langsung nyambung `Gang Cipondoh Makmur → Cikokol → Tangcity Mall → Jalan Raya → kembali ke PGC`)
- [x] **8.** Kurangi gaya blocky pada gedung & jalan: model 3D sculpted `.glb` (`sdd-office.glb`, `jakarta-ruko.glb`, `cipondoh-house.glb`), atrium rotunda lengkung Tangcity Mall, pita trotoar spline kontinu tanpa patahan kotak, & UV kanstin hitam-putih 1:1 tajam + 19 material PBR photoreal (`normalMap`, `roughnessMap`, `aoMap`, `emissiveMap`)
- [x] **9.** SFX klakson motor/mobil otomatis (`klakson_motor_01/02.wav`, `klakson_mobil_01/02.wav`) saat pemain mengerem mendadak, memotong jalur tanpa sein, atau berhenti menghalangi jalan
- [x] **10.** 13 Voice SFX dialog emosi pengendara jalanan Indonesia dari paket Google Drive (`dialog_01` s/d `dialog_13`: *"Woi! Yang bener kalau nyetir!"*, *"Mau ke mana sih lu, goblok!"*, *"Macet! Jalan buruan!"*, *"Bisa bawa mobil nggak sih!"*, *"Sein dong! Main belok aja lu!"*, *"Jangan ngerem mendadak, kaget gw!"*, dll.) + subtitle toast di atas layar
- [x] **11.** Tombol **`SPACE`** (dan tombol **`📯`** di HUD) untuk klakson pemain + balasan klakson & voice pengendara sekitar (*"Sabar! Buru-buru banget lu ah!"* / *"Klakson terus! Emang jalan punya lu?"*); rem tangan EPB dipindah ke **`KeyB`**
- [x] **12.** Perbagus aset 3D mobil & motor di jalanan (`scooter-rider.glb` dengan spion daun, tas ransel, visor helm gelap, sepatu, jaket realistis non-putih polos + pelat nomor Indonesia `B xxxx XXX` depan-belakang & aksen grille krom pada mobil jalanan)


---

## Update v9.2 — Integrasi `sfx-part2.zip` (`37` Total SFX), POV Stereo Pengendara Melintas, Free Roam Crash Tanpa Game Over & Fix Tikungan Jalan Raya Arteri
- [x] **Fix Tikungan Lipat & Anti-Spam Mobil di Jalan Raya Arteri (`src/world/unifiedCity.js`)**:
  - Melebarkan radius putar minimum seluruh loop (`R_min = 31,1 m`, jarak pisah antar-segmen jalan `>= 99,0 m`) sehingga tidak ada lagi gedung ruko, trotoar, maupun mobil teluk parkir yang terlipat masuk ke badan jalan.
  - Menambahkan *Global Road-Lane Clearance Guard* pada setiap gedung & mobil parkir permanen, mengganti U-turn mendadak dengan *out-of-sight bypass* (`> 68 m`) serta *hard bumper headway guard* (`gap >= 1,6 m`) agar mobil NPC tidak pernah menumpuk/macet total.
- [x] **Integrasi Penuh `sfx-part2.zip` (`20` File Baru -> Total `37` File Audio Asli di `public/sfx/`)**:
  - **6 WAV Variasi Tabrakan**: `01_crash_pelan.wav`, `02_crash_sedang.wav`, `03_crash_kenceng.wav`, `04_crash_kenceng_banget.wav`, `05_crash_gesek_bodi.wav`, `06_crash_kaca_pecah.wav`.
  - **3 WAV Decit Rem Mobil**: `07_rem_cit_pelan.wav`, `08_rem_cit_kenceng.wav`, `09_rem_mendadak_panjang.wav` (otomatis berbunyi sesuai kecepatan saat mengerem & *fade-out* halus ketika rem dilepas).
  - **11 MP3 Dialog Baru** (total **24 dialog pengendara Indonesia**): termasuk *"Woi goblok, ditabrak gua!"*, *"Aduh, mobil gua penyok nih!"*, *"Mata lu di mana sih?!"*, *"Rem woi, rem!"*, *"Jangan motong jalan sembarangan!"*, *"Pelan-pelan woi, ini komplek!"* (saat ngebut di Gang Cipondoh), *"Klakson mulu, sabar napa!"*, *"Gas terus, remnya mana?!"*.
- [x] **POV Suara Stereo dari Pengendara Lain yang Melintas (`StereoPannerNode` + Attenuasi Jarak)**:
  - Suara dialog & klakson NPC hanya muncul saat benar-benar ada pengendara lain melintas/mengikuti di dekat kita (`< 14,5–22 m`), diputar dari arah kiri/kanan sesuai posisi mereka terhadap mobil pemain (`◀ 🛵 Pemotor Vario (kiri): "Sein dong! Main belok aja lu!"`).
- [x] **Free Roam Live Crash Tanpa Game Over (4 Variasi Speed: `light`, `medium`, `heavy`, `extreme`)**:
  - Di *Free Roam*, menabrak trotoar, kanstin, pembatas, tiang, mobil parkir, maupun kendaraan NPC memicu efek fisik & suara crash sesuai kecepatan (`<18`, `18–42`, `42–68`, `>68 km/jam`), lalu **tidak game over** — mobil langsung bisa digas & dikemudikan lagi dari posisi akhir setelah terpental!


---

## Update v9.3 — Integrasi `sfx-watermark.zip` (`43` Total File Audio Asli di `public/sfx/`)
- [x] **Deteksi & Dialog Lawan Arah (`01_lawan_arah_a.mp3`, `02_lawan_arah_b.mp3`)**:
  - Ketika pemain masuk jalur berlawanan arah (*lawan arah*) dan berpapasan dengan kendaraan lawan (`< 20 m`), pengendara di depan membunyikan klakson panjang + meneriakkan *"Woi! Lawan arah lu, tolol!"* dari posisi stereo arah datangnya kendaraan.
- [x] **Watermark Easter Egg "Bang Razki" (`03_watermark_razki_a/b/c.mp3`, `06_watermark_razki_pelan.mp3`)**:
  - Sesuai aturan `manifest_watermark.json`: terputar secara acak sekitar **10%** pada momen dialog jalanan atau serempet/crash ringan di dekat pengendara lain, dengan **cooldown ketat minimal 60 detik** antar watermark (*"Woi Bang Razki, hati-hati!"* / *"Bang Razki, pelan-pelan dong!"*).


---

## Update v9.4 — Integrasi `sfx-part3.zip` (`53` Total File Audio Asli) & Contextual Road-Condition Dialog Engine
- [x] **Integrasi `sfx-part3.zip` (`10` MP3 Teriakan Kecelakaan & Near-Miss -> Total `53` File Audio di `public/sfx/`)**:
  - `01/02_astagfirullah_kecelakaan_a/b.mp3` (*"Astagfirullah! Kecelakaan!"*), `03_goblok_lu.mp3`, `04_tolol.mp3`, `05_woi_goblok.mp3`, `06_bego_lu_nabrak_orang.mp3`, `07_awas_awas_awas.mp3`, `08_ya_allah_mobilnya_hancur.mp3`, `09_tolong_ada_kecelakaan.mp3`, `10_woi_tanggung_jawab_lu.mp3`.
- [x] **Contextual Street Dialog Selector (`selectContextualDialog` di `src/audio/streetAudio.js`)**:
  - Menghilangkan pemilihan suara acak lintas-situasi; setiap kalimat kini terikat ketat ke kondisi fisik di jalan & tidak pernah bertumpuk bersamaan (`activeVoiceUntil` single-voice lock):
    1. **Lawan Arah** → *"Woi! Lawan arah lu, tolol!"* (`01/02_lawan_arah`)
    2. **Hampir Nabrak Kecepatan Tinggi (`TTC < 1,0 dtk`)** → *"Awas! Awas! Awas!"* (`07`) / *"Rem woi, rem!"* (`14`)
    3. **Tancap Gas Penuh `> 58 km/jam` Mepet Kendaraan** → *"Gas terus, remnya mana?!"* (`20`)
    4. **Ngebut di Gang Perumahan Cipondoh (`> 35 km/jam`)** → *"Pelan-pelan woi, ini komplek!"* (`17`)
    5. **Belok Patah Tanpa Sein (`> 125°`)** → *"Sein dong! Main belok aja lu!"* (`dialog_07`)
    6. **Potong Lajur Kendaraan Sebelah Tanpa Sein** → *"Jangan motong jalan sembarangan!"* (`15`) / *"Mau ke mana sih lu, goblok!"* (`dialog_02`)
    7. **Motor Nyelip Rapat di Samping Pintu** → *"Motor nyelip terus, hati-hati woi!"* (`dialog_11`)
    8. **Rem Mendadak di Depan Kendaraan Belakang** → *"Jangan ngerem mendadak, kaget gw!"* (`dialog_12`)
    9. **Berhenti / Masuk `P` di Tengah Jalan vs Merayap Lambat** → Antre awal: *"Macet! Jalan buruan!"* / *"Minggir woi!"*; diam lama/masuk `P`: *"Parkir yang bener dong, jangan di tengah jalan!"*; merayap lambat: *"Pelan amat, naik becak aja lu!"*
    10. **Balasan Klakson Pemain Bertingkat (`SPACE`)** → `1×`: *"Sabar! Buru-buru banget lu ah!"* → `2×`: *"Klakson mulu, sabar napa!"* → `3×+`: *"Klakson terus! Emang jalan punya lu?"*
    11. **Matriks Tabrakan (`Target × Kecepatan`)**:
        - **Sangat Kencang (`> 68 km/jam`)**: *"Astagfirullah! Kecelakaan!"* lalu disusul setelah jeda selesai oleh *"Ya Allah, mobilnya hancur!"* / *"Tolong! Ada kecelakaan!"* (tanpa bertumpuk).
        - **Nabrak Mobil**: *"Aduh, mobil gua penyok nih!"* / *"Woi goblok, ditabrak gua!"* / *"Woi, tanggung jawab lu!"*.
        - **Nabrak Motor/Ojol**: *"Bego lu, nabrak orang!"* / *"Mata lu di mana sih?!"* / *"Woi, tanggung jawab lu!"*.
        - **Nyenggol di Area Parkir**: *"Parkir yang bener dong!"* (dan hening tanpa suara hantu bila menyenggol kanstin sendirian jauh dari orang lain).


---

## Update v9.5 — Minimap Kiri Atas, Zona Macet Dinamis + SFX Anti-Spam, Fix Motor Mulut Gang, UI Menu + BGM, Fail Switcher & Stir Kanan POV
- [x] **Minimap Live di Kiri Atas (`src/ui/minimap.js`, `#minimapWrap`)**:
  - Radar GPS 2D ringan (`0` WebGL draw call) tepat di bawah header kiri atas: menampilkan jalur kota & gang Cipondoh, gedung parkir Mall PGC, **overlay kemacetan warna merah/kuning (`MACET` / `PADAT` / `LANCAR`)**, titik mobil & motor NPC aktif, pin parkir target `P`, panah mobil pemain, kompas `U`, serta klik untuk ganti mode `HEAD-UP` / `UTARA`.
- [x] **3 Zona Kemacetan (`Macet`) Dinamis + Filter SFX Anti-Spam (`unifiedCity.js`, `streetAudio.js`)**:
  - Siklus kepadatan *stop-and-go* realistis di **JPO Dewi Sartika**, **Gerbang PT SDD 262**, dan **Lobby Tangcity Mall**.
  - Saat sedang di tengah kemacetan (`inTrafficJam`), pengendara belakang tidak *spam* klakson/teriakan *"Macet! Jalan buruan!"* selama lajur di depan pemain juga padat, tetapi tetap bereaksi tegas bila pemain nyetir tidak benar (motong lajur tanpa sein, lawan arah, atau menabrak).
- [x] **Fix Tuntas Bug Motor Pindah Arah / Menabrak Belakang di Mulut Gang Cipondoh (`unifiedCity.js`)**:
  - Kendaraan yang masuk Gang Cipondoh dikunci sejak awal di lajur `±2,35 m` (`0 m` perpindahan lajur mendadak di mulut gang), kendaraan multi-lajur arteri tertahan rapi bila pemain berada di mulut gang (`<= 135 m`), ditambah *2D World-Space Nose-to-Player Bumper Shield* sehingga ojol/mobil belakang selalu berhenti aman di belakang bumper kita.
- [x] **SFX Part 3 Aktif Penuh pada Tabrakan Murni (*Pure Crash*) (`streetAudio.js`)**:
  - Menabrak dinding, pembatas, trotoar, tiang, ruko, maupun mobil parkir pada kecepatan `medium` / `heavy` / `extreme` kini **selalu** memicu teriakan `sfx-part3` (*"Astagfirullah! Kecelakaan!"*, *"Ya Allah, mobilnya hancur!"*, *"Tolong! Ada kecelakaan!"*, *"Woi, goblok!"*, *"Goblok lu!"*).
- [x] **Layar `MISSION FAILED` Bisa Tekan `ESC`, Pindah Map/Level, & Ganti Mobil (`index.html`, `core.js`)**:
  - Menekan `Escape` saat `MISSION FAILED` membuka menu lengkap ganti level & ganti mobil; tersedia juga tombol langsung **`Pilih Map / Level`** (`#failLevelBtn`) dan **`Ganti Mobil`** (`#failCarBtn`) di layar gagal.
- [x] **Redesign UI Menu Mulai + Background Music (`src/audio/menuBgm.js`) + Watermark `"Car simulator by MagnetDev"`**:
  - Masthead **`DR PARKING ID · Car simulator by MagnetDev`**, kartu mobil dengan spek performa nyata (`km/jam` & `RPM`), watermark bawah `Car simulator by MagnetDev`, serta musik latar *sunset-drive* Web Audio (`Musik: ON/OFF` & tombol HUD `BGM: ON/OFF` / shortcut `M`) yang otomatis meredup halus saat mulai mengemudi.
- [x] **Upgrade Aset 3D Three.js & Stir Kanan Tetap Tampil di Mode POV**:
  - Proyeksi **Triplanar Box UV** menghilangkan garis tekstur melar pada dinding rumah Cipondoh & ruko; tambahan detail kusen/topi jendela beton, AC outdoor, planter, serta detail bahu/siku/helm aero/ransel/CVT/cakram pada `scooter-rider.glb` & spion/sirip hiu/knalpot pada mobil jalanan.
  - Stir kanan (`#wheelWrap`) kini **selalu tampil** dan dapat di-drag di mode kamera `POV + spion` untuk pengguna mobile maupun desktop.


---

## Update v9.6 — Perbaikan NPC Pasca-Tabrakan, Default Sore + Langit Equirect v3, & Sistem Lampu Merah APILL Acak (SELESAI ✅)
- **Pemulihan Posisi NPC Setelah Tertabrak (`src/world/unifiedCity.js`)**:
  - Memperbaiki bug di mana `knockX`, `knockZ`, dan `knockYaw` macet setelah `stunTimer` habis sehingga mobil/motor NPC berjalan miring/menyamping.
  - Kini sudut `knockYaw` dinormalisasi ke `[-π, π]`, meluruh halus (`exp(-4.6 * dt)`), dan terkunci kembali ke `0` tepat setelah jeda tabrakan singkat (`1.05s`) sehingga kendaraan NPC otomatis lurus kembali menghadap jalur default-nya.
- **Default Cuaca/Waktu = Sore (`src/engine/postProcess.js`, `index.html`, `src/game/core.js`)**:
  - Preset awal saat game dibuka diubah ke **`🌇 SORE`** (`sore`), dengan urutan tombol `T` / `#timeBtn`: `SORE -> MALAM -> SIANG`.
  - Arah matahari `sore` (`sunOffset: [12, 16, 40]`) diselaraskan dengan azimuth matahari (`x = 1536/2048`) pada langit sore v3.
- **Integrasi Penuh 14/14 Aset v3 (`public/textures/v3/`, `src/engine/visualUpgrade.js`, `src/world/streetScenery.js`)**:
  - Menyalin `sky_sunset/sky_equirect.png` & `sky_day/sky_equirect.png` ke `public/textures/v3/` dan memasangnya sebagai `THREE.EquirectangularReflectionMapping` untuk `scene.background` sekaligus `PMREMGenerator.fromEquirectangular()` untuk `scene.environment` (refleksi bodi/kaca realistis + sinkron di spion POV; malam tetap memakai kubah langit malam prosedural).
  - Meng-upgrade kanopi pohon tropis instancing (`streetScenery.js`) dari kartu datar menjadi klaster kanopi 3D bertekstur PBR `tree_canopy` (`basecolor`, `normal` dengan `normalScale 1.4`, `roughness`, `ao`).
- **Sistem Lampu Merah APILL Acak & Antrean NPC (`src/world/unifiedCity.js`, `src/audio/streetAudio.js`)**:
  - Memasang **4 persimpangan lampu lalu lintas APILL 3D** (tiang kantilever overhead + kepala lampu samping, lensa HDR Merah/Kuning/Hijau dengan bloom, garis henti putih, dan zebra cross di kedua arah): Simpang JPO Dewi Sartika, Simpang RSUD Budhi Asih, Simpang Cikokol Hasyim Ashari, dan Simpang Jalan Raya Arteri.
  - Setiap kali pemain mendekati persimpangan (55–105 m), status lampu diacak (Merah / Hijau) dengan siklus alami Hijau → Kuning → Merah → Hijau.
  - Saat **Merah**, mobil & motor NPC di kedua arah mengerem halus dan mengantre rapi di belakang garis henti (lampu rem menyala); saat **Hijau**, seluruh antrean melaju normal.
  - Menambahkan guard `waitingAtRedLight` di `streetAudio.js` agar NPC tidak membunyikan klakson marah saat sama-sama berhenti di lampu merah, sementara menerobos lampu merah tetap memicu dialog `lampu_merah` (*"Lampu merah itu berhenti, bukan gas!"*).
- **Verifikasi**: `npm run build` sukses bersih (`7.55s`), seluruh 14 folder v3 terverifikasi, simulasi pemulihan `knockX/Z/Yaw` kembali tepat ke `0`.
