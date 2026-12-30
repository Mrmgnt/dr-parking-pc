import assert from 'node:assert/strict';
import { updateVehicleLOD } from '../src/vehicles/indonesiaFleet.js';

const frames = Array.from({ length: 8 }, (_, index) => index);
const data = {
  lod0: { userData: { ready: false } },
  lod1: {},
  lod2: { rotation: {}, userData: { frames } },
  shadow: {},
};
const car = { position: { x: 0, z: 0 }, rotation: { y: 0 }, visible: true, userData: data };
function check(x, expected, tier = 0, mirrors = false) {
  car.position.x = x;
  updateVehicleLOD(car, { keepRearForMirrors: mirrors }, tier);
  assert.equal(car.visible, expected !== -1, 'visibility at ' + x);
  if (!car.visible) return;
  const levels = [data.lod0, data.lod1, data.lod2];
  assert.deepEqual(levels.map(mesh => mesh.visible), levels.map((_, i) => i === expected));
  assert.equal(data.shadow.visible, expected !== 2);
}

check(12, 1); // No invisible traffic while loading a GLB.
data.lod0.userData.ready = true;
for (const [x, level] of [[20, 0], [37, 0], [40, 1], [81, 2], [78, 2], [74, 1],
  [181, -1], [177, -1], [175, 2], [-92, -1]]) check(x, level);
check(-92, 2, 2, true);
check(30, 1, 2);
check(56, 2, 2);
const seen = new Set();
for (let i = 0; i < 8; i++) {
  car.rotation.y = i * Math.PI / 4;
  check(100, 2);
  seen.add(data.lod2.geometry);
}
assert.deepEqual(seen, new Set(frames));
console.log('Traffic fallback, LOD, hysteresis, mirrors and 8 views: OK');
