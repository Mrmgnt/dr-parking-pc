# GLB Mobil + Motor Fixed (Blender 5.2.6 LTS)

Fix ulang dari `public/models/` repo dr-parking-pc. Code repo tidak diubah. Gedung (cipondoh-house, jakarta-ruko, sdd-office) tidak diproses.

## Perubahan tiap GLB
- Merge vertices (0,5 mm), hapus loose vertices, recalc normals, smooth shading + weighted normal dibake.
- Material PBR dirapikan: cat roughness 0,35/metallic 0,1; kaca alpha 0,35 roughness 0,08 blended; lampu emissive 0,6; ban roughness 0,95; rim/alloy metallic 0,85.
- Tekstur maks 1024. Origin di tengah bodi, lantai kendaraan di Y=0 (glTF Y-up). Skala meter, panjang mobil ±4,5 m (angkot 4,05, LCGC 3,84), scooter+rider panjang 1,83 m.
- Arah hadap dipertahankan persis dari file asal supaya code yang sudah jalan tidak perlu diubah rotasinya.
- Tanpa Draco (kompatibilitas web/loader lama aman), mesh sudah teroptimasi.
- Decimate hanya yang melebihi target: angkot, LCGC, scooter. Morph target rider dipertahankan.

## Roda
- Terpisah dan bisa diputar code: angkot-low + lcgc-low `wheel_FL/FR/RL/RR`, scooter-rider `wheel_F/wheel_R`.
- Model lain rodanya menyatu per material dengan bodi (rim/tyre satu object keliling mobil); tidak dipaksa pisah karena riskan merusak bodi. Putaran roda visual untuk model itu tetap dari code lama / ganti pakai versi low bila perlu roda berputar.

## Tabel (tris / MB sebelum -> sesudah, dimensi LxPxT meter)
| File | Tris | MB | Dimensi |
|---|---|---|---|
| alphard-low | 6000 -> 5995 | 0,30 -> 0,27 | 1,97x4,51x1,77 |
| alphard-player | 20000 -> 20000 | 0,81 -> 0,64 | 1,98x4,50x1,79 |
| angkot-low | 16756 -> 14996 | 0,27 -> 0,36 | 1,97x4,05x1,83 |
| civic2015-low | 4999 -> 4999 | 0,27 -> 0,26 | 2,13x4,51x1,51 |
| civic2015-player | 13993 -> 13987 | 0,66 -> 0,53 | 2,11x4,50x1,51 |
| civic2023-low | 5994 -> 5988 | 0,40 -> 0,44 | 2,05x4,50x1,37 |
| civic2023-player | 30052 -> 30041 | 1,75 -> 1,64 | 2,06x4,50x1,38 |
| lcgc-low | 16024 -> 14994 | 0,26 -> 0,36 | 1,99x3,84x1,49 |
| mclaren-low | 4014 -> 4009 | 0,27 -> 0,25 | 2,13x4,50x1,20 |
| mclaren-player | 4747 -> 4742 | 0,49 -> 0,46 | 2,13x4,50x1,18 |
| prius-low | 5013 -> 5013 | 0,41 -> 0,35 | 2,02x4,50x1,54 |
| prius-player | 14055 -> 14055 | 1,40 -> 0,98 | 2,02x4,51x1,64 |
| scooter-rider | 17400 -> 13584 | 0,41 -> 0,40 | 0,89x1,83x1,87 (termasuk rider) |

Verifikasi: 13/13 GLB berhasil diimport ulang Blender, tris dan roda terbaca. Belum diuji render di game.
Generator: `tools/fix_glb.py`.
