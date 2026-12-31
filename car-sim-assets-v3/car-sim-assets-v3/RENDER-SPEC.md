# RENDER SPEC — untuk agent dev (Three.js)

Asset di paket ini sudah mendukung: **PBR texture** (basecolor/normal tangent-space OpenGL/
roughness GGX via MeshStandardMaterial/ao/height/emissive), **UV tileable checked** (edge crossfade),
**emissive map** fasad untuk bloom. Sisanya teknik engine — spesifikasinya di bawah.

## Material (GGX roughness, tangent-space normals)
- `MeshStandardMaterial` = GGX. `roughnessMap` + `roughness` dari `material.json`, `normalMap` OpenGL Y+ (`normalScale` 1), `aoMap` (channel/uv3 lihat README), `emissiveMap` + `emissive: 0xffffff`, `emissiveIntensity` dari material.json (0.8 fasad, 1.2 mall).
- basecolor/emissive `colorSpace = SRGBColorSpace`; map lain linear. `anisotropy = renderer.capabilities.getMaxAnisotropy()`.

## Emissive bloom
- `EffectComposer` + `RenderPass` + `UnrealBloomPass(res, strength 0.35, radius 0.6, threshold 0.85)` + `OutputPass`.
- Hanya emissive/signage/lampu yang melewati threshold; naikkan emissiveIntensity malam hari.

## Planar reflection
- Lantai basah/kaca mall: `Reflector` (three/addons) plane dengan `textureWidth/Height` 1024, `color 0x889999`, blend di bawah aspal semi-transparan (opacity 0.55) untuk jalan basah; atau `MeshStandardMaterial` envMap untuk kaca gedung (lebih murah).

## Volumetric light
- Fog `THREE.FogExp2(0xcfe4f2, 0.0016)` + god-ray shaft: cone/plane additive shader sederhana dari lampu jalan/matahari, atau `VolumetricLight` postprocess; jaga opacity ≤0.15 agar tidak washout.

## Color grading
- `renderer.toneMapping = ACESFilmicToneMapping`, `toneMappingExposure 1.05`, `outputColorSpace = SRGBColorSpace`.
- Grade akhir: LUT pass / `ShaderPass` saturasi 1.08, kontras 1.04, white balance hangat sore hari.

## PCF shadow mapping
- `renderer.shadowMap.type = PCFSoftShadowMap`; directional light shadow camera mengikuti pemain (snap texel), mapSize 2048, bias -0.0004, normalBias 0.02.

## Depth of field
- `BokehPass` (focus = jarak kamera ke mobil, aperture 0.0008, maxblur 0.006) hanya mode foto/POV; matikan saat gameplay cepat demi FPS.

## Three-point lighting
- Key: DirectionalLight matahari (castShadow). Fill: HemisphereLight langit/tanah 0.5. Rim/back: DirectionalLight berlawanan tanpa shadow 0.35, warna hangat.
- Malam: key turun, lampu jalan PointLight terbatas + emissive bloom yang bekerja.

## Wireframe overlay (debug)
- Toggle tombol: traverse scene, simpan material asli, ganti `MeshBasicMaterial({wireframe:true})` atau set `material.wireframe=true` untuk cek topology/UV stretching; tampilkan juga FPS + draw calls.

## Karakter (bukan gedung — bila nanti ada pejalan kaki)
- **Linear blend skinning**: mesh skinned 4 bone influence/vertex, normalisasi weight.
- **Two-bone IK**: kaki/tangan (CCD/FABRIK sederhana atau analytic two-bone) untuk foot planting di trotoar/tangga.
- **Facial blendshapes**: morph target (blink, smile, talk viseme) — hanya perlu bila kamera dekat wajah; untuk NPC jauh cukup tekstur wajah.
- Asset gedung/tekstur di paket ini tidak membutuhkan ketiganya.

## Update v3 — 5 poin utama user (hemat web)
1. PBR texture: semua material v3 (lihat README), aspal fix roughness 0.96 anti specular band.
2. Planar reflection: Reflector 512 (768 desktop), satu plane lantai basah saja, mati di low tier; kaca gedung envMap sky.
3. Emissive bloom: threshold 0.85, strength 0.35; emissive map fasad baru ikut.
4. Volumetric light: FogExp2 + shaft additive opacity ≤0.12, tanpa ray-marching.
5. Color grading: ACES exposure 1.05, saturasi 1.08, kontras 1.04.
Optimasi: pixelRatio cap 1.5/1.25, instancing gedung/pohon/pagar, anisotropy max, mipmap, KTX2/WebP bila bisa.


## v3 photorealistic facades
4 fasad (azko_facade, rs_budi_asih_facade, astra_motor_facade, binawan_facade) di-redo photorealistic dari referensi user, bukan cartoon, bukan foto asli. Pakai repeat [1,1] per tampak depan gedung, emissive untuk bloom.
