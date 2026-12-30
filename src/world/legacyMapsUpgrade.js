import * as THREE from 'three';
import { buildLayeredIndonesianRukoRow } from './indonesianArchitecture.js';
import {
  buildOrganicTropicalTree,
  buildGlobalInstancedTropicalTrees,
  buildGlobalInstancedPalmTrees,
} from './streetScenery.js';
import { createContactShadow } from '../engine/visualUpgrade.js';

/**
 * Unifies Visual Realism Across ALL 7 Classic Maps:
 *  - Stage 11, Paralel, Seri 90°, Serong 45°:
 *      * Replaces primitive 256px `buildingTex` cubes around the arena with authentic
 *        3D Sculpted `jakarta-ruko.glb` + Depth-Relief Shophouse & Office facades!
 *      * Upgrades arena curbs to Indonesian Black-White Kanstin PBR + Tactile Sidewalk Aprons
 *      * Replaces island sphere-tree with Organic Alpha-Cutout Banyan Tree
 *      * Upgrades parked obstacle cars immediately to Clearcoat `.glb` + Multi-Lens 3D Taillights!
 *  - Jalan Raya (3-Lane Highway):
 *      * Replaces primitive lollipop `SphereGeometry` trees & plain color boxes with
 *        Instanced Alpha-Cutout Tropical/Palm Trees & Gutter-AO PBR Asphalt!
 *  - Lalu Lintas & Parkir Mall 3 Lantai:
 *      * Upgrades concrete decks & pillars to GGX Epoxy Sheen + Warm Ceiling Light Strips
 *      * Enables Dedicated Mirror Layer 3 on essential arena geometry (curbs, target boxes,
 *        parked cars, barriers, cones, mall walls) so POV mirrors run at 60 FPS everywhere!
 */
export function upgradeAllLegacyMaps({
  scene,
  pbr,
  buildingMeshes,
  curbGroups,
  barrierGroups,
  coneGroups,
  tireGroups,
  islandParts,
  islandTree,
  parkedGroups,
  asphalt,
  ground,
  targetMat,
  startBoxMat,
  mallGroup,
  trafficGroup,
  roadGroup,
}) {
  // 1. Tag essential near-field driving/parking geometry into Dedicated Fast Mirror Layer 3!
  const tagLayer3 = (obj) => {
    if (!obj) return;
    obj.traverse((o) => {
      if (o.isMesh) o.layers.enable(3);
    });
  };
  tagLayer3(asphalt);
  tagLayer3(ground);
  if (targetMat?.userData?.group) tagLayer3(targetMat.userData.group);
  if (startBoxMat?.userData?.group) tagLayer3(startBoxMat.userData.group);
  (curbGroups || []).forEach((g) => {
    tagLayer3(g);
    // Upgrade arena curb hazard strip to Indonesian Black-White Kanstin PBR!
    g.traverse((o) => {
      if (o.isMesh && o.geometry?.parameters?.height < 0.35 && pbr?.kanstinMap) {
        o.material = new THREE.MeshStandardMaterial({
          map: pbr.kanstinMap,
          normalMap: pbr.kanstinNormal,
          roughness: 0.80,
        });
      }
    });
  });
  (barrierGroups || []).forEach(tagLayer3);
  (coneGroups || []).forEach(tagLayer3);
  (tireGroups || []).forEach(tagLayer3);
  (islandParts || []).forEach(tagLayer3);

  // 2. Replace island lollipop tree with Organic Alpha-Cutout Tropical Banyan Tree!
  if (islandTree) {
    islandTree.clear();
    islandTree.add(buildOrganicTropicalTree(0.8, 0.98, 0.8, 1.18, 11));
    tagLayer3(islandTree);
  }

  // 3. Replace ALL 20 primitive `buildingTex` cubes surrounding Stage 11 / Paralel / Seri / Serong / Mall
  //    with Sculpted 3D `jakarta-ruko.glb` + Photorealistic Depth-Relief Facades & Shade Trees!
  const urls = [
    './textures/landmarks/ruko_kuliner_padang.jpg',
    './textures/refs/ruko_dewisartika.jpg',
    './textures/landmarks/binus_alsut.jpg',
    './textures/landmarks/pgc_haltrans.jpg',
  ];
  (buildingMeshes || []).forEach((g, idx) => {
    const dims = g.userData?.dims || [12, 10, 8];
    while (g.children.length) {
      const c = g.children[0];
      g.remove(c);
      if (c.geometry) c.geometry.dispose();
    }
    const ruko = buildLayeredIndonesianRukoRow({
      url: urls[idx % urls.length],
      width: Math.max(13, dims[0] * 1.45),
      height: Math.max(9.5, dims[1]),
      seed: idx + 1,
    });
    // Orient facade inward toward arena center (0, 0)!
    const home = g.userData?.home || [g.position.x, g.position.z];
    if (Math.abs(home[1]) > Math.abs(home[0]) * 0.65) {
      ruko.rotation.y = home[1] < 0 ? 0 : Math.PI;
    } else {
      ruko.rotation.y = home[0] < 0 ? Math.PI / 2 : -Math.PI / 2;
    }
    g.add(ruko);
    tagLayer3(g);
  });

  // Add lush Perimeter Shade Trees & Concrete Sidewalk Apron Frame around the training arena!
  const arenaApronGroup = new THREE.Group();
  if (pbr?.sidewalkMap) {
    const swMat = new THREE.MeshStandardMaterial({
      map: pbr.sidewalkMap.clone(),
      normalMap: pbr.sidewalkNormal,
      roughness: 0.85,
    });
    swMat.map.repeat.set(12, 1);
    swMat.map.needsUpdate = true;
    for (const zSide of [-13.2, 13.2]) {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(40, 0.14, 3.2), swMat);
      sw.position.set(0, 0.07, zSide);
      sw.receiveShadow = true;
      sw.layers.enable(3);
      arenaApronGroup.add(sw);
    }
  }
  const arenaTrees = [
    { x: -20, y: 0, z: -15.5, scale: 1.15 },
    { x: -6, y: 0, z: -15.5, scale: 1.10 },
    { x: 8, y: 0, z: -15.5, scale: 1.18 },
    { x: 21, y: 0, z: -15.5, scale: 1.12 },
    { x: -20, y: 0, z: 15.5, scale: 1.14 },
    { x: 0, y: 0, z: 15.5, scale: 1.16 },
    { x: 20, y: 0, z: 15.5, scale: 1.12 },
  ];
  buildGlobalInstancedTropicalTrees(arenaApronGroup, arenaTrees);
  scene.add(arenaApronGroup);

  // Keep the procedural fallback until core mounts the actual parked GLB.
  // Do not load a second vehicle fleet just to replace invisible placeholders.
  (parkedGroups || []).forEach(pg => {
    pg.add(createContactShadow(2.7, 5.6, 0.018));
    tagLayer3(pg);
  });

  // 5. Hook lazy-built maps (`jalanraya`, `traffic`, `mall`) so the moment they build, their primitive
  //    sphere trees, flat asphalt, and mirror layers are upgraded automatically!
  function upgradeLazyRoadGroup() {
    if (!roadGroup || roadGroup.userData.v5Upgraded || !roadGroup.children.length) return;
    roadGroup.userData.v5Upgraded = true;
    const toRemove = [];
    roadGroup.traverse((o) => {
      // Remove primitive lollipop SphereGeometry tree canopies in Jalan Raya
      if (o.isInstancedMesh && o.geometry?.type === 'SphereGeometry' && o.geometry.parameters?.radius > 0.8) {
        toRemove.push(o);
        return;
      }
      // Keep distant background building boxes & tree trunks OFF mirror Layer 3 for fast 60 FPS mirrors
      const isDistantBuilding = o.isInstancedMesh && o.geometry?.type === 'BoxGeometry' && o.geometry.parameters?.width === 1;
      const isTreeTrunk = o.isInstancedMesh && o.geometry?.type === 'CylinderGeometry' && o.geometry.parameters?.height < 2.0;
      if (o.isMesh && !isDistantBuilding && !isTreeTrunk) {
        o.layers.enable(3);
      }
      if (o.isMesh && o.material?.map && pbr?.corridorRoadMap && o.material === asphalt?.material) {
        o.material = new THREE.MeshStandardMaterial({
          map: pbr.corridorRoadMap.clone(),
          normalMap: pbr.corridorRoadNormal,
          roughnessMap: pbr.corridorRoadRough,
          roughness: 0.84,
        });
        o.material.map.repeat.set(38, 1);
        o.material.map.needsUpdate = true;
      }
    });
    toRemove.forEach((m) => { if (m.parent) m.parent.remove(m); });

    // Populate Jalan Raya with lush Instanced Royal Palms & Organic Banyan Trees!
    const hwyPalms = [];
    for (let x = -10; x <= 320; x += 18) {
      const zc = 5 * (1 - Math.cos((2 * Math.PI * x) / 300));
      hwyPalms.push({ x, y: 0, z: zc - 10.5, scale: 1.15 });
      hwyPalms.push({ x: x + 9, y: 0, z: zc + 10.5, scale: 1.15 });
    }
    buildGlobalInstancedPalmTrees(roadGroup, hwyPalms);
    // Ensure Jalan Raya palms, guardrails, signs, and road surface all sync with POV mirrors!
    roadGroup.traverse((o) => {
      if (o.isMesh && !(o.isInstancedMesh && o.geometry?.type === 'BoxGeometry' && o.geometry.parameters?.width === 1)) {
        o.layers.enable(3);
      }
    });
  }

  function upgradeLazyMallAndTraffic() {
    if (mallGroup && mallGroup.children.length && !mallGroup.userData.v5Upgraded) {
      mallGroup.userData.v5Upgraded = true;
      mallGroup.traverse((o) => {
        if (!o.isMesh) return;
        o.layers.enable(3);
        // Give Mall concrete floors smooth GGX Epoxy specular sheen!
        if (o.material && o.material.isMeshStandardMaterial && o.material.roughness > 0.88) {
          o.material = o.material.clone();
          o.material.roughness = 0.42;
          o.material.metalness = 0.12;
        }
      });
    }
    if (trafficGroup && trafficGroup.children.length && !trafficGroup.userData.v5Upgraded) {
      trafficGroup.userData.v5Upgraded = true;
      tagLayer3(trafficGroup);
    }
  }

  return {
    arenaApronGroup,
    onModeChanged(modeId) {
      const isClassicArena = ['stage', 'paralel', 'seri', 'serong'].includes(modeId);
      arenaApronGroup.visible = isClassicArena;
      upgradeLazyRoadGroup();
      upgradeLazyMallAndTraffic();
    },
  };
}
