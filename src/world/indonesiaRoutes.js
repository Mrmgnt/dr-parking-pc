import * as THREE from 'three';
import { buildTropicalTree, createWheelStopper } from '../engine/visualUpgrade.js';
import { buildIndonesianVehicle, pickIndonesianType } from '../vehicles/indonesiaFleet.js';

function makeSignTexture(lines, bg = '#0f4c9a', fg = '#ffffff', w = 512, h = 160) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = fg;
  g.lineWidth = 8;
  g.strokeRect(10, 10, w - 20, h - 20);
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const step = (h - 24) / lines.length;
  lines.forEach((line, i) => {
    g.font = i === 0 ? '900 42px Arial' : '700 26px Arial';
    g.fillText(line, w / 2, 16 + step * (i + 0.5));
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeBuilding(w, h, d, color, label, x, z, ry = 0) {
  const grp = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.78 })
  );
  body.position.y = h / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  grp.add(body);

  // Simple window strip bands for Indonesian ruko/mall feel
  const winMat = new THREE.MeshStandardMaterial({ color: 0x263848, roughness: 0.25, metalness: 0.45 });
  const floors = Math.max(1, Math.floor((h - 2.2) / 3.1));
  for (let f = 0; f < floors; f++) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 1.35, d * 0.78), winMat);
    band.position.y = 3.2 + f * 3.1;
    grp.add(band);
  }
  if (label) {
    const sMat = new THREE.MeshStandardMaterial({
      map: makeSignTexture(label, '#123e7a', '#ffffff', 512, 140),
      roughness: 0.5,
    });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(Math.min(w * 0.85, 8.5), 1.8, 0.2), sMat);
    sign.position.set(0, Math.min(h - 1.2, 5.8), d / 2 + 0.14);
    grp.add(sign);
  }
  grp.position.set(x, 0, z);
  grp.rotation.y = ry;
  return grp;
}

function addRoadSign(grp, lines, bg, fg, x, z, ry = 0) {
  const g = new THREE.Group();
  const post = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.09, 3.8, 8),
    new THREE.MeshStandardMaterial({ color: 0x454a52, roughness: 0.6, metalness: 0.5 })
  );
  post.position.y = 1.9;
  post.castShadow = true;
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(3.8, 1.4, 0.1),
    new THREE.MeshStandardMaterial({ map: makeSignTexture(lines, bg, fg), roughness: 0.45 })
  );
  board.position.y = 4.0;
  board.castShadow = true;
  g.add(post, board);
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  grp.add(g);
}

function addStreetLamp(grp, x, z, side = 1) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.5, metalness: 0.6 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 6.2, 6), mat);
  pole.position.y = 3.1;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.6), mat);
  arm.position.set(0, 6.1, side * 0.7);
  const lamp = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.1, 0.65),
    new THREE.MeshStandardMaterial({ color: 0xfff3cc, emissive: 0xffd780, emissiveIntensity: 0.7 })
  );
  lamp.position.set(0, 6.02, side * 1.35);
  g.add(pole, arm, lamp);
  g.position.set(x, 0, z);
  grp.add(g);
}

/**
 * Route definitions (heading: a=0 nose -Z, a=-PI/2 nose +X east).
 * Both routes compress real Google Maps distances into fun ~260-340 m drives.
 */
export const INDONESIA_ROUTE_MODES = {
  pgc_dewi: {
    label: 'PGC → DEWI SARTIKA',
    title: 'PGC Cililitan → PT Swadharma Duta Data',
    start: { x: -130, z: 3.6, a: -Math.PI / 2 },
    target: { x: 132, z: -8.6, w: 3.4, l: 5.8, a: 0, angleTol: 7, allowReverse: true },
    parked: [
      { x: 124, z: -8.6, a: 0 },
      { x: 128, z: -8.6, a: Math.PI },
      { x: 136, z: -8.6, a: 0 },
    ],
    rects: [
      // Trotoar utara & selatan Jl. Dewi Sartika (terbuka di area parkir tujuan)
      { x: -10, z: -9.5, hw: 125, hd: 1.0, a: 0, label: 'trotoar utara' },
      { x: 0, z: 9.5, hw: 145, hd: 1.0, a: 0, label: 'trotoar selatan' },
      // Median pemisah pendek (U-turn di x=15)
      { x: -52, z: 0, hw: 55, hd: 0.45, a: 0, label: 'median jalan' },
      { x: 68, z: 0, hw: 44, hd: 0.45, a: 0, label: 'median jalan' },
      // Dinding belakang parkir PT Swadharma
      { x: 132, z: -13.2, hw: 16, hd: 0.6, a: 0, label: 'pagar kantor' },
    ],
    lines: [
      { x: 130, z: -8.6, len: 5.8, a: 0 },
      { x: 134, z: -8.6, len: 5.8, a: 0 },
    ],
    objective: 'Keluar PGC Cililitan, susuri Jl. Dewi Sartika ke timur (lewati arus taksi & angkot), lalu parkir di PT Swadharma Duta Data.',
  },
  cipondoh_alsut: {
    label: 'CIPONDOH → ALSUT',
    title: 'Cipondoh Makmur → Mall @ Alam Sutera',
    start: { x: -148, z: 0, a: -Math.PI / 2 },
    target: { x: 142, z: -10.2, w: 3.4, l: 5.8, a: 0, angleTol: 7, allowReverse: true },
    parked: [
      // Mobil warga parkir di pinggir gang sempit Cipondoh Makmur
      { x: -124, z: -2.4, a: -Math.PI / 2 },
      { x: -96, z: 2.4, a: -Math.PI / 2 },
      // Mobil terparkir di Mall @ Alam Sutera
      { x: 134, z: -10.2, a: 0 },
      { x: 138, z: -10.2, a: Math.PI },
      { x: 146, z: -10.2, a: 0 },
    ],
    rects: [
      // Dinding gang sempit Cipondoh Makmur (x: -160 .. -72, lebar total ~7.8 m)
      { x: -116, z: -4.8, hw: 44, hd: 0.6, a: 0, label: 'pagar rumah gang' },
      { x: -116, z: 4.8, hw: 44, hd: 0.6, a: 0, label: 'pagar rumah gang' },
      // Boulevard Jalur Sutera Barat (x: -72 .. 160)
      { x: 25, z: -10.5, hw: 98, hd: 0.9, a: 0, label: 'trotoar boulevard' },
      { x: 45, z: 10.5, hw: 118, hd: 0.9, a: 0, label: 'trotoar boulevard' },
      { x: 142, z: -14.8, hw: 18, hd: 0.6, a: 0, label: 'dinding mall' },
    ],
    lines: [
      { x: 140, z: -10.2, len: 5.8, a: 0 },
      { x: 144, z: -10.2, len: 5.8, a: 0 },
    ],
    objective: 'Keluar gang sempit Cipondoh Makmur, masuk boulevard Jalur Sutera Barat, lalu parkir di Mall @ Alam Sutera.',
  },
};

export function buildPgcDewiSartika(pbr) {
  const grp = new THREE.Group();
  grp.visible = false;

  const aspMat = new THREE.MeshStandardMaterial({
    map: pbr?.asphaltMap || null,
    bumpMap: pbr?.asphaltBump || null,
    bumpScale: 0.03,
    roughnessMap: pbr?.asphaltRough || null,
    color: pbr?.asphaltMap ? 0xffffff : 0x383b40,
    roughness: 0.92,
  });
  if (aspMat.map) {
    aspMat.map = aspMat.map.clone();
    aspMat.map.repeat.set(36, 4);
    aspMat.map.needsUpdate = true;
  }
  const kanstinMat = new THREE.MeshStandardMaterial({
    map: pbr?.kanstinMap || null,
    color: pbr?.kanstinMap ? 0xffffff : 0xdadada,
    roughness: 0.85,
  });
  const walkMat = new THREE.MeshStandardMaterial({
    map: pbr?.concreteMap || null,
    color: pbr?.concreteMap ? 0xffffff : 0x99958c,
    roughness: 0.92,
  });

  // Jalan arteri Jl. Dewi Sartika
  const road = new THREE.Mesh(new THREE.PlaneGeometry(310, 18), aspMat);
  road.rotation.x = -Math.PI / 2;
  road.position.y = 0.005;
  road.receiveShadow = true;
  grp.add(road);

  // Kantong parkir tujuan PT Swadharma Duta Data
  const lot = new THREE.Mesh(new THREE.PlaneGeometry(36, 10), aspMat);
  lot.rotation.x = -Math.PI / 2;
  lot.position.set(132, 0.006, -9);
  lot.receiveShadow = true;
  grp.add(lot);
  grp.add(createWheelStopper(132, 0, -11.4, 0));

  // Marka putus-putus
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf0f2f4 });
  for (let x = -140; x <= 140; x += 9) {
    const d1 = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.16), dashMat);
    d1.rotation.x = -Math.PI / 2; d1.position.set(x, 0.02, 4.4);
    const d2 = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.16), dashMat);
    d2.rotation.x = -Math.PI / 2; d2.position.set(x, 0.02, -4.4);
    grp.add(d1, d2);
  }

  // Trotoar & kanstin hitam-putih
  const curN = new THREE.Mesh(new THREE.BoxGeometry(250, 0.35, 1.8), kanstinMat);
  curN.position.set(-10, 0.175, -9.5); curN.receiveShadow = true; curN.castShadow = true;
  const curS = new THREE.Mesh(new THREE.BoxGeometry(290, 0.35, 1.8), kanstinMat);
  curS.position.set(0, 0.175, 9.5); curS.receiveShadow = true; curS.castShadow = true;
  const med1 = new THREE.Mesh(new THREE.BoxGeometry(110, 0.32, 0.9), kanstinMat);
  med1.position.set(-52, 0.16, 0); med1.receiveShadow = true;
  const med2 = new THREE.Mesh(new THREE.BoxGeometry(88, 0.32, 0.9), kanstinMat);
  med2.position.set(68, 0.16, 0); med2.receiveShadow = true;
  grp.add(curN, curS, med1, med2);

  // Ruko & Landmark PGC Cililitan -> PT Swadharma Duta Data
  grp.add(makeBuilding(24, 15, 12, 0xd8cbb8, ['PGC CILILITAN', 'JL. MAYJEN SUTOYO'], -138, -17.5));
  grp.add(makeBuilding(22, 12, 12, 0xc8d2da, ['PT SWADHARMA DUTA DATA', 'JL. DEWI SARTIKA 262'], 132, -20));
  for (let x = -105; x <= 95; x += 26) {
    const colA = x % 52 === 0 ? 0xc8bfa8 : 0xbec7cc;
    const colB = x % 52 === 0 ? 0xd2c4b4 : 0xaeb6be;
    grp.add(makeBuilding(16, 7.5 + (Math.abs(x) % 5), 10, colA, null, x, -16.8));
    grp.add(makeBuilding(16, 7.0 + (Math.abs(x) % 6), 10, colB, null, x + 8, 16.8));
    grp.add(buildTropicalTree(x + 11, 0, 10.6, 0.95, x + 100));
    addStreetLamp(grp, x, -8.8, 1);
    addStreetLamp(grp, x, 8.8, -1);
  }

  // Rambu Dishub Indonesia
  addRoadSign(grp, ['JL. DEWI SARTIKA', 'CAWANG · 40 km/j'], '#0f54a3', '#ffffff', -96, 8.2, Math.PI / 2);
  addRoadSign(grp, ['U-TURN', 'DEPAN'], '#f2b705', '#17191d', 5, -0.1, Math.PI / 2);
  addRoadSign(grp, ['P  PARKIR', 'SWADHARMA'], '#0f54a3', '#ffffff', 118, -8.5, Math.PI / 2);

  // Trotoar lebar luar
  const walkS = new THREE.Mesh(new THREE.PlaneGeometry(310, 8), walkMat);
  walkS.rotation.x = -Math.PI / 2; walkS.position.set(0, 0.012, 13.5);
  grp.add(walkS);

  // NPC lalu lintas khas Jakarta Timur (Bluebird, EV Taxi, Angkot, LCGC, MPV)
  const npcs = [];
  for (let i = 0; i < 8; i++) {
    const lane = i % 2 === 0 ? -3.6 : 6.2;
    const dir = lane < 0 ? -1 : 1; // westbound utara, eastbound selatan
    const x = -110 + i * 32;
    const mesh = buildIndonesianVehicle(pickIndonesianType(i), i);
    mesh.position.set(x, 0, lane);
    mesh.rotation.y = dir > 0 ? -Math.PI / 2 : Math.PI / 2;
    grp.add(mesh);
    npcs.push({ mesh, x, z: lane, dir, speed: 5.5 + (i % 3) * 1.4 });
  }

  return {
    group: grp,
    step(dt) {
      for (const n of npcs) {
        n.x += n.dir * n.speed * dt;
        if (n.x > 142) n.x = -142;
        if (n.x < -142) n.x = 142;
        n.mesh.position.x = n.x;
      }
    },
  };
}

export function buildCipondohAlamSutera(pbr) {
  const grp = new THREE.Group();
  grp.visible = false;

  const aspMat = new THREE.MeshStandardMaterial({
    map: pbr?.asphaltMap || null,
    bumpMap: pbr?.asphaltBump || null,
    bumpScale: 0.03,
    roughnessMap: pbr?.asphaltRough || null,
    color: pbr?.asphaltMap ? 0xffffff : 0x3b3e42,
    roughness: 0.92,
  });
  if (aspMat.map) {
    aspMat.map = aspMat.map.clone();
    aspMat.map.repeat.set(38, 4);
    aspMat.map.needsUpdate = true;
  }
  const kanstinMat = new THREE.MeshStandardMaterial({
    map: pbr?.kanstinMap || null,
    color: pbr?.kanstinMap ? 0xffffff : 0xdadada,
    roughness: 0.85,
  });

  // Gang sempit Cipondoh Makmur (x: -162 .. -72)
  const alley = new THREE.Mesh(new THREE.PlaneGeometry(92, 9.2), aspMat);
  alley.rotation.x = -Math.PI / 2; alley.position.set(-116, 0.006, 0); alley.receiveShadow = true;
  grp.add(alley);

  // Polisi tidur khas gang Indonesia
  const bumpMat = new THREE.MeshStandardMaterial({ color: 0xf2b705, roughness: 0.8 });
  [-136, -108, -84].forEach((bx) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 7.2), bumpMat);
    b.position.set(bx, 0.04, 0); b.receiveShadow = true;
    grp.add(b);
  });

  // Pagar rumah gang
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xbbb4a6, roughness: 0.92 });
  const wallN = new THREE.Mesh(new THREE.BoxGeometry(88, 1.8, 1.0), wallMat);
  wallN.position.set(-116, 0.9, -4.8); wallN.castShadow = true; wallN.receiveShadow = true;
  const wallS = new THREE.Mesh(new THREE.BoxGeometry(88, 1.8, 1.0), wallMat);
  wallS.position.set(-116, 0.9, 4.8); wallS.castShadow = true; wallS.receiveShadow = true;
  grp.add(wallN, wallS);

  // Rumah-rumah perumahan
  for (let x = -148; x <= -82; x += 16) {
    grp.add(makeBuilding(11, 6.2, 8, x % 32 === 0 ? 0xd9cbb5 : 0xc8d0cc, null, x, -10.5));
    grp.add(makeBuilding(11, 5.8, 8, x % 32 === 0 ? 0xc8c0b4 : 0xd4cfc0, null, x, 10.5));
  }

  // Boulevard Jalur Sutera Barat (x: -72 .. 166)
  const blvd = new THREE.Mesh(new THREE.PlaneGeometry(240, 20), aspMat);
  blvd.rotation.x = -Math.PI / 2; blvd.position.set(48, 0.005, 0); blvd.receiveShadow = true;
  grp.add(blvd);

  // Area parkir Mall @ Alam Sutera
  const mallLot = new THREE.Mesh(new THREE.PlaneGeometry(36, 12), aspMat);
  mallLot.rotation.x = -Math.PI / 2; mallLot.position.set(142, 0.006, -10.2); mallLot.receiveShadow = true;
  grp.add(mallLot);
  grp.add(createWheelStopper(142, 0, -13.0, 0));

  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf4f6f8 });
  for (let x = -64; x <= 148; x += 10) {
    const d1 = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.16), dashMat);
    d1.rotation.x = -Math.PI / 2; d1.position.set(x, 0.02, -3.5);
    const d2 = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.16), dashMat);
    d2.rotation.x = -Math.PI / 2; d2.position.set(x, 0.02, 3.5);
    grp.add(d1, d2);
  }

  const curbN = new THREE.Mesh(new THREE.BoxGeometry(196, 0.35, 1.6), kanstinMat);
  curbN.position.set(25, 0.175, -10.5); curbN.receiveShadow = true;
  const curbS = new THREE.Mesh(new THREE.BoxGeometry(236, 0.35, 1.6), kanstinMat);
  curbS.position.set(45, 0.175, 10.5); curbS.receiveShadow = true;
  grp.add(curbN, curbS);

  // Pohon & lampu di sepanjang Jalur Sutera Barat
  for (let x = -56; x <= 118; x += 22) {
    grp.add(buildTropicalTree(x, 0, -12.6, 1.15, x + 500));
    grp.add(buildTropicalTree(x + 8, 0, 12.6, 1.15, x + 700));
    addStreetLamp(grp, x, -9.8, 1);
    addStreetLamp(grp, x, 9.8, -1);
  }

  // Bangunan Mall @ Alam Sutera
  grp.add(makeBuilding(34, 18, 14, 0xdbe3e8, ['MALL @ ALAM SUTERA', 'JALUR SUTERA BARAT'], 142, -23));
  addRoadSign(grp, ['GANG CIPONDOH', 'PELAN 20 km/j'], '#f2b705', '#17191d', -75, 4.1, Math.PI / 2);
  addRoadSign(grp, ['JL. JALUR SUTERA', 'ALAM SUTERA →'], '#0f54a3', '#ffffff', -58, -9.0, Math.PI / 2);
  addRoadSign(grp, ['P  MALL @ ALSUT', 'PARKIR MASUK'], '#0f54a3', '#ffffff', 124, -10.5, Math.PI / 2);

  // NPC boulevard
  const npcs = [];
  for (let i = 0; i < 8; i++) {
    const lane = i % 2 === 0 ? -4.2 : 5.4;
    const dir = lane < 0 ? -1 : 1;
    const x = -56 + i * 26;
    const mesh = buildIndonesianVehicle(pickIndonesianType(i + 2), i + 1);
    mesh.position.set(x, 0, lane);
    mesh.rotation.y = dir > 0 ? -Math.PI / 2 : Math.PI / 2;
    grp.add(mesh);
    npcs.push({ mesh, x, z: lane, dir, speed: 6.2 + (i % 3) * 1.5 });
  }

  return {
    group: grp,
    step(dt) {
      for (const n of npcs) {
        n.x += n.dir * n.speed * dt;
        if (n.x > 142) n.x = -66;
        if (n.x < -66) n.x = 142;
        n.mesh.position.x = n.x;
      }
    },
  };
}

