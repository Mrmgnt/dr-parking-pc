# Car Sim Assets v3

Fix jalan putih-putih + 4 gedung baru + langit/rumput/blending. Prompt siap pakai: `PROMPT-UNTUK-AGENT.md`. Spesifikasi render: `RENDER-SPEC.md`.

## Material baru (12 PBR + 2 sky)
- Jalan FIX: `road_asphalt_fixed`, `road_raya_tangerang` (fix), `road_komplek_fixed` — aspal gelap merata, tanpa band putih melintang, marka hanya searah jalan. Repeat hanya memanjang [1,N].
- Fasad: `azko_facade`, `rs_budi_asih_facade`, `astra_motor_facade`, `binawan_facade` — recreate dari ilustrasi referensi user di `reference/`, teks nama polos tanpa logo persis, ada emissive.
- Alam: `grass_ground`, `tree_canopy`; langit equirect 2048x1024 `sky_day`, `sky_sunset`.
- Blending: `sidewalk_curb`, `building_edge_trim`, `wall_fence`.

Format sama paket v1: basecolor/normal 1024, roughness/ao/height/emissive 512, PNG quantized, material.json per folder, tangent-space normal OpenGL, roughness GGX, UV tileable. Total tekstur ~8,6 MB, ringan web; KTX2/WebP disarankan saat build.

Penyebab dugaan putih-putih jalan: band terang/markah tepi tekstur lama ter-repeat melintang + specular band roughness. Detail fix di PROMPT-UNTUK-AGENT.md bagian 1.


## v3 photorealistic facades
4 fasad (azko_facade, rs_budi_asih_facade, astra_motor_facade, binawan_facade) di-redo photorealistic dari referensi user, bukan cartoon, bukan foto asli. Pakai repeat [1,1] per tampak depan gedung, emissive untuk bloom.
