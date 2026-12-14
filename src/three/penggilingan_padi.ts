import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

interface MillingSack {
  mesh: THREE.Mesh;
  offset: number;
}

export interface PabrikPadiOptions {
  title?: string;
  subtitle?: string;
  rotationY?: number;
  phaseOffset?: number;
  baseY?: number;
  roofColor?: number;
  roofCss?: string;
  wallSkirtCss?: string;
  accentCss?: string;
  accentColor?: number;
  signBgCss?: string;
  signBorderCss?: string;
  machineColor?: number;
  siloColor?: number;
  siloCapColor?: number;
  truckCabColor?: number;
}

export interface PabrikPadiRig {
  group: THREE.Group;
  update: (rawElapsed: number) => void;
  dispose: () => void;
}

function createRiceMillFloorTexture(
  maxAniso: number,
  bayAccentCss: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 896;
  const ctx = canvas.getContext('2d')!;

  // Concrete industrial base slab
  ctx.fillStyle = '#475569';
  ctx.fillRect(0, 0, 768, 896);

  // Expansion joint grid
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= 768; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 896);
    ctx.stroke();
  }
  for (let y = 0; y <= 896; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(768, y);
    ctx.stroke();
  }

  // Rear Milling Hall epoxy floor
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(36, 36, 696, 420);

  // Machine & silo floor zones
  ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
  ctx.fillRect(52, 52, 230, 388);
  ctx.fillStyle = 'rgba(16, 185, 129, 0.12)';
  ctx.fillRect(298, 52, 418, 388);

  // Safety border around mill floor
  ctx.strokeStyle = bayAccentCss;
  ctx.lineWidth = 5;
  ctx.strokeRect(46, 46, 676, 400);

  // Front-left Sun-Drying Paddy Yard (Lantai Jemur Gabah)
  ctx.fillStyle = '#92400e';
  ctx.fillRect(36, 476, 336, 376);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 4;
  ctx.strokeRect(46, 486, 316, 356);

  // Golden paddy raked windrow stripes inside drying court
  ctx.fillStyle = '#eab308';
  for (let row = 0; row < 6; row++) {
    const py = 510 + row * 52;
    ctx.fillRect(66, py, 276, 34);
    ctx.fillStyle = '#ca8a04';
    ctx.fillRect(66, py + 16, 276, 8);
    ctx.fillStyle = '#eab308';
  }

  // Front-right Loading Apron (Pengiriman Beras)
  ctx.fillStyle = '#334155';
  ctx.fillRect(390, 476, 342, 376);

  ctx.strokeStyle = bayAccentCss;
  ctx.lineWidth = 4;
  ctx.strokeRect(416, 512, 130, 260);
  ctx.strokeRect(574, 512, 130, 260);

  ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
  ctx.fillRect(430, 522, 102, 28);
  ctx.fillRect(588, 522, 102, 28);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 16px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('GABAH IN', 481, 536);
  ctx.fillText('BERAS OUT', 639, 536);

  // Front pedestrian & truck threshold zebra crossing
  ctx.fillStyle = '#e2e8f0';
  for (let x = 402; x < 720; x += 28) {
    ctx.fillRect(x, 818, 15, 18);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createMillWallTex(
  maxAniso: number,
  wallSkirtCss: string,
  accentCss: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, 256, 256);

  for (let x = 0; x < 256; x += 8) {
    ctx.fillStyle = x % 16 === 0 ? 'rgba(15, 23, 42, 0.06)' : 'rgba(255, 255, 255, 0.38)';
    ctx.fillRect(x, 0, 4, 256);
  }

  ctx.fillStyle = wallSkirtCss;
  ctx.fillRect(0, 204, 256, 52);
  ctx.fillStyle = accentCss;
  ctx.fillRect(0, 192, 256, 12);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3, 1);
  tex.anisotropy = maxAniso;
  return tex;
}

function createMillSignTex(
  maxAniso: number,
  title: string,
  subtitle: string,
  signBgCss: string,
  signBorderCss: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 140;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = signBgCss;
  ctx.fillRect(0, 0, 640, 140);
  ctx.strokeStyle = signBorderCss;
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 628, 128);

  ctx.fillStyle = '#fefce8';
  ctx.font = 'bold 38px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 320, 52);

  ctx.fillStyle = signBorderCss;
  ctx.font = '600 19px "DM Sans", sans-serif';
  ctx.fillText(subtitle, 320, 100);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function buildRiceHaulTruck(cabColor: number, bedColor: number): THREE.Group {
  const group = new THREE.Group();

  const cabMat = new THREE.MeshPhysicalMaterial({
    color: cabColor,
    roughness: 0.3,
    metalness: 0.45,
    clearcoat: 0.75,
  });
  const bedMat = new THREE.MeshStandardMaterial({
    color: bedColor,
    roughness: 0.65,
    metalness: 0.15,
  });
  const sackMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.85,
    metalness: 0.02,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.8, metalness: 0.2 });

  const bed = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.56, 2.15), bedMat);
  bed.position.set(0, 0.55, -0.35);
  bed.castShadow = true;
  bed.receiveShadow = true;
  group.add(bed);

  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const sack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.56), sackMat);
      sack.position.set(row === 0 ? -0.23 : 0.23, 0.92, -0.98 + col * 0.62);
      sack.castShadow = true;
      group.add(sack);
    }
  }

  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.82, 0.78), cabMat);
  cab.position.set(0, 0.65, 1.15);
  cab.castShadow = true;
  group.add(cab);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.3, 0.06), darkMat);
  windshield.position.set(0, 0.78, 1.54);
  group.add(windshield);

  const wGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.14, 12);
  wGeo.rotateZ(Math.PI / 2);
  for (const wz of [-1.05, -0.45, 0.95]) {
    for (const wx of [-0.5, 0.5]) {
      const w = new THREE.Mesh(wGeo, darkMat);
      w.position.set(wx, 0.17, wz);
      group.add(w);
    }
  }

  return group;
}

export function buildPabrikPadiComplex(
  x: number,
  z: number,
  maxAniso: number,
  options: PabrikPadiOptions = {}
): PabrikPadiRig {
  const {
    title = 'PABRIK PENGOLAHAN PADI',
    subtitle = 'PENGGILINGAN GABAH & SILO BERAS · GRID 15',
    rotationY = -Math.PI / 2,
    phaseOffset = 0,
    baseY = 0,
    roofColor = 0x15803d,
    wallSkirtCss = '#14532d',
    accentCss = '#eab308',
    accentColor = 0xd97706,
    signBgCss = '#052e16',
    signBorderCss = '#eab308',
    machineColor = 0x059669,
    siloColor = 0xcbd5e1,
    siloCapColor = 0x64748b,
    truckCabColor = 0x16a34a,
  } = options;

  const group = new THREE.Group();
  group.position.set(x, baseY, z);
  group.rotation.y = rotationY;

  // 1. Compound Foundation Pad sized cleanly inside 12m x 9.5m Grid Cell (9.2m x 11.2m local)
  const floorTex = createRiceMillFloorTexture(maxAniso, accentCss);
  const padMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.85,
    metalness: 0.06,
  });
  padMat.userData.isGroundPad = true;
  const pad = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.24, 11.2), padMat);
  pad.position.y = 0.12;
  pad.receiveShadow = true;
  pad.castShadow = true;
  group.add(pad);

  // Shared PBR Materials
  const wallTex = createMillWallTex(maxAniso, wallSkirtCss, accentCss);
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.52, metalness: 0.2 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.75 });
  const roofMat = new THREE.MeshStandardMaterial({ color: roofColor, roughness: 0.48, metalness: 0.35 });
  const siloMetalMat = new THREE.MeshStandardMaterial({ color: siloColor, roughness: 0.28, metalness: 0.78 });
  const siloCapMat = new THREE.MeshStandardMaterial({ color: siloCapColor, roughness: 0.35, metalness: 0.72 });
  const machineMat = new THREE.MeshStandardMaterial({ color: machineColor, roughness: 0.4, metalness: 0.45 });
  const machineAccentMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.38, metalness: 0.4 });
  const conveyorMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.55 });
  const gableMat = new THREE.MeshStandardMaterial({ color: 0xe8edf3, roughness: 0.55, metalness: 0.16 });
  const paddyGoldMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.92, metalness: 0.02 });
  const riceSackMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.82, metalness: 0.05 });
  const signTex = createMillSignTex(maxAniso, title, subtitle, signBgCss, signBorderCss);
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.35, metalness: 0.12 });

  // 2. Main Rice Milling Hall
  const hallW = 5.2;
  const hallD = 4.9;
  const hallCX = 1.65;
  const hallCZ = -2.5;

  const rearWall = new THREE.Mesh(new THREE.BoxGeometry(hallW, 2.9, 0.16), wallMat);
  rearWall.position.set(hallCX, 1.69, hallCZ - hallD * 0.5);
  rearWall.castShadow = true;
  rearWall.receiveShadow = true;
  group.add(rearWall);

  for (const sx of [hallCX - hallW * 0.5, hallCX + hallW * 0.5]) {
    const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.9, hallD), wallMat);
    sideWall.position.set(sx, 1.69, hallCZ);
    sideWall.castShadow = true;
    sideWall.receiveShadow = true;
    group.add(sideWall);
  }

  const frontHeader = new THREE.Mesh(new THREE.BoxGeometry(hallW, 1.15, 0.16), wallMat);
  frontHeader.position.set(hallCX, 2.56, hallCZ + hallD * 0.5);
  frontHeader.castShadow = true;
  group.add(frontHeader);

  for (const tx of [hallCX - 2.4, hallCX, hallCX + 2.4]) {
    const colF = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.75, 0.16), frameMat);
    colF.position.set(tx, 1.61, hallCZ + hallD * 0.5);
    colF.castShadow = true;
    group.add(colF);

    const colB = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.75, 0.16), frameMat);
    colB.position.set(tx, 1.61, hallCZ - hallD * 0.5);
    colB.castShadow = true;
    group.add(colB);
  }

  // Pitching (gable) roof: two sloped panels meeting at a ridge, closed with
  // wall-coloured gable ends so it reads as a normal triangular factory roof.
  const wallTopY = 3.14;
  const roofRise = 1.45;
  const roofSlopeAngle = Math.atan(roofRise / (hallD / 2));
  const ridgeY = wallTopY + roofRise;

  for (const dir of [-1, 1]) {
    // Minimal eave on the facade side so the roof never shades the signboard,
    // deeper overhang on the rear side.
    const roofHalfDepth = hallD / 2 + (dir > 0 ? 0.1 : 0.45);
    const eaveY = ridgeY - roofHalfDepth * Math.tan(roofSlopeAngle);
    const roofSlopeLen = Math.hypot(roofHalfDepth, ridgeY - eaveY);

    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(hallW + 0.8, 0.14, roofSlopeLen + 0.12),
      roofMat
    );
    panel.position.set(hallCX, (ridgeY + eaveY) / 2, hallCZ + (dir * roofHalfDepth) / 2);
    panel.rotation.x = dir * roofSlopeAngle;
    panel.castShadow = true;
    panel.receiveShadow = true;
    group.add(panel);
  }

  const ridgeCap = new THREE.Mesh(new THREE.BoxGeometry(hallW + 0.84, 0.16, 0.4), siloCapMat);
  ridgeCap.position.set(hallCX, ridgeY + 0.05, hallCZ);
  ridgeCap.castShadow = true;
  group.add(ridgeCap);

  const gableShape = new THREE.Shape();
  gableShape.moveTo(-hallD / 2, 0);
  gableShape.lineTo(hallD / 2, 0);
  gableShape.lineTo(0, roofRise);
  gableShape.closePath();
  const gableGeo = new THREE.ShapeGeometry(gableShape);
  for (const dir of [-1, 1]) {
    const gable = new THREE.Mesh(gableGeo, gableMat);
    gable.position.set(hallCX + dir * (hallW / 2 + 0.076), wallTopY, hallCZ);
    gable.rotation.y = dir * Math.PI * 0.5;
    gable.castShadow = true;
    gable.receiveShadow = true;
    group.add(gable);
  }

  // Rooftop Husk Cyclone Dust Collector + Exhaust Stack
  const cycloneGroup = new THREE.Group();
  cycloneGroup.position.set(hallCX + 1.4, 4.08, hallCZ - 0.9);
  const cycloneBody = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.0, 14), siloMetalMat);
  cycloneBody.position.y = 0.5;
  cycloneBody.castShadow = true;
  cycloneGroup.add(cycloneBody);

  const cycloneCone = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.65, 14), siloCapMat);
  cycloneCone.rotation.x = Math.PI;
  cycloneCone.position.y = -0.32;
  cycloneGroup.add(cycloneCone);

  const cycloneExhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.95, 10), frameMat);
  cycloneExhaust.position.y = 1.35;
  cycloneGroup.add(cycloneExhaust);

  const cycloneSpinner = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.16, 8), machineAccentMat);
  cycloneSpinner.position.y = 1.88;
  cycloneGroup.add(cycloneSpinner);
  group.add(cycloneGroup);

  const ductPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.6, 8), siloMetalMat);
  ductPipe.rotation.z = Math.PI / 2;
  ductPipe.position.set(hallCX + 0.55, 4.18, hallCZ - 0.9);
  group.add(ductPipe);

  // 3. Twin Galvanized Paddy Storage Silos + Bucket Elevator Tower
  for (const sz of [-3.65, -1.65]) {
    const siloX = -2.75;
    const silo = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.88, 3.7, 18), siloMetalMat);
    silo.position.set(siloX, 2.09, sz);
    silo.castShadow = true;
    silo.receiveShadow = true;
    group.add(silo);

    for (const ry of [1.2, 2.1, 3.0, 3.75]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.89, 0.035, 6, 20), siloCapMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(siloX, ry, sz);
      group.add(ring);
    }

    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.94, 0.85, 18), roofMat);
    cone.position.set(siloX, 4.36, sz);
    cone.castShadow = true;
    group.add(cone);
  }

  const elevatorShaft = new THREE.Mesh(new THREE.BoxGeometry(0.42, 5.2, 0.42), frameMat);
  elevatorShaft.position.set(-1.45, 2.84, -2.65);
  elevatorShaft.castShadow = true;
  group.add(elevatorShaft);

  const elevatorHead = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.55, 0.58), machineAccentMat);
  elevatorHead.position.set(-1.45, 5.42, -2.65);
  elevatorHead.castShadow = true;
  group.add(elevatorHead);

  const chuteLeft = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.16, 0.22), siloMetalMat);
  chuteLeft.position.set(-2.15, 4.88, -2.65);
  chuteLeft.rotation.z = 0.34;
  group.add(chuteLeft);

  // 4. Visible Interior Rice Milling Machinery & Animated Vibrating Sieve
  const hopper = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.25, 1.0, 4), machineAccentMat);
  hopper.rotation.y = Math.PI / 4;
  hopper.position.set(0.15, 1.45, -3.2);
  hopper.castShadow = true;
  group.add(hopper);

  const husker = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.35, 0.95), machineMat);
  husker.position.set(1.35, 0.92, -3.2);
  husker.castShadow = true;
  group.add(husker);

  const polisher = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.2, 0.95), machineMat);
  polisher.position.set(2.8, 0.84, -3.2);
  polisher.castShadow = true;
  group.add(polisher);

  const sieveGroup = new THREE.Group();
  sieveGroup.position.set(2.05, 0.95, -1.75);
  const sieveDeck = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.32, 0.85), machineAccentMat);
  sieveDeck.castShadow = true;
  sieveGroup.add(sieveDeck);
  group.add(sieveGroup);

  const convRun = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.42, 3.0), conveyorMat);
  convRun.position.set(2.95, 0.45, -0.5);
  convRun.castShadow = true;
  group.add(convRun);

  const millingSacks: MillingSack[] = [];
  for (let i = 0; i < 4; i++) {
    const sack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.44), riceSackMat);
    const offset = i / 4;
    sack.position.set(2.95, 0.72, -1.85 + offset * 2.65);
    sack.castShadow = true;
    group.add(sack);
    millingSacks.push({ mesh: sack, offset });
  }

  for (const [px, pz] of [
    [0.45, 0.4],
    [1.15, 0.4],
    [3.6, 0.4],
  ]) {
    for (let tier = 0; tier < 3; tier++) {
      const stack = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.22, 0.65), riceSackMat);
      stack.position.set(px, 0.35 + tier * 0.23, pz);
      stack.castShadow = true;
      group.add(stack);
    }
  }

  // 5. Sun-Drying Paddy Mounds (Lantai Jemur Gabah)
  for (let row = 0; row < 4; row++) {
    const mound = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.14, 0.68), paddyGoldMat);
    mound.position.set(-2.15, 0.31, 1.2 + row * 1.05);
    mound.castShadow = true;
    mound.receiveShadow = true;
    group.add(mound);
  }

  // 6. West-Facing Facade Signboard & Front Loading Canopy
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.12, 1.3), roofMat);
  canopy.position.set(hallCX, 2.02, 0.5);
  canopy.rotation.x = 0.08;
  canopy.castShadow = true;
  group.add(canopy);

  // Frame box + a separate sign face plane (single material per mesh so the
  // whole complex can be merged per material for the map landmark clone).
  const signBoard = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.88, 0.12), frameMat);
  signBoard.position.set(hallCX, 2.52, 0.04);
  signBoard.castShadow = true;
  group.add(signBoard);

  const signFace = new THREE.Mesh(new THREE.PlaneGeometry(4.18, 0.78), signMat);
  signFace.position.set(hallCX, 2.52, 0.103);
  group.add(signFace);

  // 7. Outbound Rice Haul Truck parked on front-right loading bay
  const riceTruck = buildRiceHaulTruck(truckCabColor, 0x78350f);
  riceTruck.position.set(2.9, 0.24, 2.8);
  group.add(riceTruck);

  const gateHouse = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.15, 0.9), wallMat);
  gateHouse.position.set(3.95, 0.82, 4.75);
  gateHouse.castShadow = true;
  group.add(gateHouse);

  const gateRoof = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.14, 1.12), roofMat);
  gateRoof.position.set(3.95, 1.44, 4.75);
  group.add(gateRoof);

  const bayBeaconMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 0.9,
  });
  const bayBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.1), bayBeaconMat);
  bayBeacon.position.set(2.9, 1.98, 0.12);
  group.add(bayBeacon);

  const update = (rawElapsed: number) => {
    const elapsed = rawElapsed + phaseOffset;

    cycloneSpinner.rotation.y = elapsed * 4.5;

    sieveGroup.position.x = 2.05 + Math.sin(elapsed * 22.0) * 0.035;
    sieveGroup.position.z = -1.75 + Math.cos(elapsed * 18.0) * 0.025;

    for (const ms of millingSacks) {
      const p = (elapsed * 0.26 + ms.offset) % 1;
      ms.mesh.position.set(2.95, 0.72, -1.85 + p * 2.65);
    }

    bayBeaconMat.emissiveIntensity = 0.55 + 0.45 * Math.sin(elapsed * 3.5);
  };

  const dispose = () => {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();

    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      geometries.add(mesh.geometry);
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((m) => materials.add(m));
    });

    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => {
      for (const value of Object.values(m)) {
        if (value instanceof THREE.Texture) value.dispose();
      }
      m.dispose();
    });
  };

  return { group, update, dispose };
}

export interface PabrikPadiLandmarkRig {
  group: THREE.Group;
  topY: number;
  dispose: () => void;
}

/**
 * Footprint width (world units) used by every building landmark on the map.
 * The detailed mill complex is fitted to it so all landmarks share one scale.
 */
const LANDMARK_FOOTPRINT = 1.25;

/**
 * Builds the full rice-mill complex once and flattens it into one mesh per
 * material. The result can be cloned per landmark (geometry & materials are
 * shared by THREE.Object3D.clone) so 20+ mills cost ~18 draw calls each
 * instead of ~80.
 */
export function buildPabrikPadiLandmark(maxAniso: number): PabrikPadiLandmarkRig {
  const rig = buildPabrikPadiComplex(0, 0, maxAniso, {
    rotationY: 0,
    title: 'PENGGILINGAN PADI',
    subtitle: 'GABAH & BERAS · KONAWE',
  });

  const source = rig.group;
  source.updateMatrixWorld(true);

  const buckets = new Map<
    THREE.Material,
    { geometries: THREE.BufferGeometry[]; castShadow: boolean; receiveShadow: boolean }
  >();

  source.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;

    const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as
      | THREE.Material
      | undefined;
    if (!material) return;

    const geometry = mesh.geometry.clone();
    geometry.applyMatrix4(mesh.matrixWorld);

    const bucket = buckets.get(material);
    if (bucket) {
      bucket.geometries.push(geometry);
      bucket.castShadow = bucket.castShadow || mesh.castShadow;
      bucket.receiveShadow = bucket.receiveShadow || mesh.receiveShadow;
    } else {
      buckets.set(material, {
        geometries: [geometry],
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
      });
    }
  });

  const group = new THREE.Group();
  const mergedGeometries: THREE.BufferGeometry[] = [];

  buckets.forEach((bucket, material) => {
    const merged =
      bucket.geometries.length === 1
        ? bucket.geometries[0]
        : mergeGeometries(bucket.geometries, false);
    if (!merged) return;
    if (merged !== bucket.geometries[0]) {
      bucket.geometries.forEach((g) => g.dispose());
    }

    mergedGeometries.push(merged);
    const mesh = new THREE.Mesh(merged, material);

    // The 3D viewport paints the zoomed Leaflet tile patch at y = 0.001.
    // Bias the mill's ground pad towards the camera so its floor texture is
    // never swallowed by that transparent land overlay.
    if (material.userData.isGroundPad) {
      material.polygonOffset = true;
      material.polygonOffsetFactor = -4;
      material.polygonOffsetUnits = -4;
    }

    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = bucket.receiveShadow;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  });

  // The un-merged source meshes are temporary: their merged copies own the
  // rendered geometry. Materials/textures are still shared and disposed below.
  const sourceGeometries = new Set<THREE.BufferGeometry>();
  source.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) sourceGeometries.add(mesh.geometry);
  });
  sourceGeometries.forEach((g) => g.dispose());

  const bounds = new THREE.Box3().setFromObject(group);
  const size = bounds.getSize(new THREE.Vector3());
  const scale = LANDMARK_FOOTPRINT / Math.max(size.x, size.z);

  group.scale.setScalar(scale);
  // Lift the compound so the pad's walking surface clears the Leaflet detail
  // patch (y = 0.001) at every landmark zoom scale. 0.03 local units is
  // ≈ 8–10 px at the closest zoom, while the pad underside still sits on the
  // terrain plane so no floating gap is visible.
  group.position.y = 0.03;

  return {
    group,
    topY: bounds.max.y * scale + 0.08,
    dispose: () => {
      mergedGeometries.forEach((g) => g.dispose());
      buckets.forEach((_bucket, material) => {
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) value.dispose();
        }
        material.dispose();
      });
    },
  };
}
