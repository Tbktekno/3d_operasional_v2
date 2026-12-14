import * as THREE from 'three';

export interface GridCellCoord {
  x: number;
  z: number;
  row: number;
  col: number;
}

/**
 * Computes the world XZ center of a 1-based cell number in a row-major divisions x divisions grid
 * (cell 1 at top-left [-half, -half], cell divisions*divisions at bottom-right [+half, +half]).
 */
export function getGridCellCenterXZ(
  cellNumber: number,
  terrainSize: number,
  divisions: number
): GridCellCoord {
  const clamped = Math.max(1, Math.min(divisions * divisions, Math.round(cellNumber)));
  const index = clamped - 1;
  const row = Math.floor(index / divisions);
  const col = index % divisions;
  const half = terrainSize / 2;
  const cellStep = terrainSize / divisions;

  return {
    x: -half + (col + 0.5) * cellStep,
    z: -half + (row + 0.5) * cellStep,
    row,
    col,
  };
}

function createPosSatpamSignTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 112;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Deep security navy background with crisp safety yellow frame
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(6, 6, w - 12, h - 12);

  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  // Yellow grid badge on right side
  ctx.fillStyle = '#facc15';
  ctx.fillRect(w - 118, 16, 98, h - 32);
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 34px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('352', w - 69, h / 2 + 1);

  // Bold white POS SATPAM title
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 42px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('POS SATPAM', (w - 118) / 2 + 4, h / 2 + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createHazardStripeTexture(
  colorA: string,
  colorB: string,
  repeatX: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = colorA;
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = colorB;
  for (let offset = -size; offset < size * 2; offset += 64) {
    ctx.beginPath();
    ctx.moveTo(offset, 0);
    ctx.lineTo(offset + 32, 0);
    ctx.lineTo(offset - 32, size);
    ctx.lineTo(offset - 64, size);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, 1);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createPadShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.14,
    size / 2,
    size / 2,
    size * 0.5
  );
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.48)');
  grad.addColorStop(0.65, 'rgba(15, 23, 42, 0.22)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a composite cartoon 3D Pos Satpam (Security Post) with concrete yard pad,
 * cream cabin walls, wrap-around glossy observation windows, terracotta pitched roof,
 * POS SATPAM signboard, roof beacon, striped boom barrier gate, and traffic cones.
 * Bottom-center pivot sits flush at y = 0 inside a single 14x14 grid cell.
 */
export function buildCartoonPosSatpam(
  maxAnisotropy: number,
  toonGradient: THREE.DataTexture
): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  group.name = 'PosSatpam352';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  // Materials
  const padShadowTex = trackTex(createPadShadowTexture());
  const padShadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: padShadowTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  const concreteMat = trackMat(
    new THREE.MeshToonMaterial({ color: 0xf1f5f9, gradientMap: toonGradient })
  );
  const curbSlateMat = trackMat(
    new THREE.MeshToonMaterial({ color: 0x334155, gradientMap: toonGradient })
  );
  const wallWhiteMat = trackMat(
    new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: toonGradient })
  );
  const plinthWhiteMat = trackMat(
    new THREE.MeshToonMaterial({ color: 0xf8fafc, gradientMap: toonGradient })
  );
  const roofBlueMat = trackMat(
    new THREE.MeshToonMaterial({ color: 0x2563eb, gradientMap: toonGradient })
  );
  const roofCapBlueMat = trackMat(
    new THREE.MeshToonMaterial({ color: 0x1d4ed8, gradientMap: toonGradient })
  );
  const darkFrameMat = trackMat(
    new THREE.MeshToonMaterial({ color: 0x1e293b, gradientMap: toonGradient })
  );
  const whiteFasciaMat = trackMat(
    new THREE.MeshToonMaterial({ color: 0xffffff, gradientMap: toonGradient })
  );
  const glassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.14,
      metalness: 0.22,
    })
  );
  const yellowSafetyMat = trackMat(
    new THREE.MeshToonMaterial({ color: 0xfacc15, gradientMap: toonGradient })
  );
  const coneOrangeMat = trackMat(
    new THREE.MeshToonMaterial({ color: 0xf97316, gradientMap: toonGradient })
  );
  const beaconRedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 0.55,
      roughness: 0.25,
      metalness: 0.1,
    })
  );

  const signTex = trackTex(createPosSatpamSignTexture(maxAnisotropy));
  const signMat = trackMat(new THREE.MeshBasicMaterial({ map: signTex }));

  const hazardCurbTex = trackTex(createHazardStripeTexture('#facc15', '#1e293b', 6, maxAnisotropy));
  const hazardCurbMat = trackMat(
    new THREE.MeshToonMaterial({ map: hazardCurbTex, gradientMap: toonGradient })
  );

  const boomStripeTex = trackTex(createHazardStripeTexture('#ef4444', '#ffffff', 5, maxAnisotropy));
  const boomStripeMat = trackMat(
    new THREE.MeshToonMaterial({ map: boomStripeTex, gradientMap: toonGradient })
  );

  // 1. Soft grounding shadow under pad (avoids Z-fighting with flat terrain)
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(12.6, 11.2));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMesh = new THREE.Mesh(shadowGeo, padShadowMat);
  shadowMesh.position.set(0, 0.06, 0);
  shadowMesh.renderOrder = 4;
  group.add(shadowMesh);

  // 2. Concrete yard pad + perimeter curb + hazard driveway border
  const curbGeo = trackGeo(new THREE.BoxGeometry(11.0, 0.16, 9.6));
  const curbMesh = new THREE.Mesh(curbGeo, curbSlateMat);
  curbMesh.position.set(0, 0.08, 0);
  curbMesh.receiveShadow = true;
  group.add(curbMesh);

  const padTopGeo = trackGeo(new THREE.BoxGeometry(10.5, 0.14, 9.1));
  const padTopMesh = new THREE.Mesh(padTopGeo, concreteMat);
  padTopMesh.position.set(0, 0.11, 0);
  padTopMesh.receiveShadow = true;
  group.add(padTopMesh);

  const hazardStripGeo = trackGeo(new THREE.BoxGeometry(10.8, 0.12, 0.36));
  const hazardStripMesh = new THREE.Mesh(hazardStripGeo, hazardCurbMat);
  hazardStripMesh.position.set(0, 0.13, 4.68);
  hazardStripMesh.receiveShadow = true;
  group.add(hazardStripMesh);

  // 3. Guardhouse Cabin Sub-Group positioned on left-back area of the pad
  const cabinGroup = new THREE.Group();
  cabinGroup.position.set(-1.95, 0.18, -0.85);
  group.add(cabinGroup);

  // Lower white wainscot plinth
  const plinthGeo = trackGeo(new THREE.BoxGeometry(4.7, 0.72, 4.1));
  const plinthMesh = new THREE.Mesh(plinthGeo, plinthWhiteMat);
  plinthMesh.position.set(0, 0.36, 0);
  plinthMesh.castShadow = true;
  plinthMesh.receiveShadow = true;
  cabinGroup.add(plinthMesh);

  // Main full-white upper walls
  const cabinWallsGeo = trackGeo(new THREE.BoxGeometry(4.56, 2.5, 3.96));
  const cabinWallsMesh = new THREE.Mesh(cabinWallsGeo, wallWhiteMat);
  cabinWallsMesh.position.set(0, 1.95, 0);
  cabinWallsMesh.castShadow = true;
  cabinWallsMesh.receiveShadow = true;
  cabinGroup.add(cabinWallsMesh);

  // Four crisp white corner columns
  const cornerGeo = trackGeo(new THREE.BoxGeometry(0.38, 3.24, 0.38));
  const cornerOffsets: [number, number][] = [
    [-2.24, -1.94],
    [2.24, -1.94],
    [-2.24, 1.94],
    [2.24, 1.94],
  ];
  for (const [cx, cz] of cornerOffsets) {
    const col = new THREE.Mesh(cornerGeo, plinthWhiteMat);
    col.position.set(cx, 1.62, cz);
    col.castShadow = true;
    cabinGroup.add(col);
  }

  // Wrap-around glossy blue observation windows (front, left, and back-right lookouts)
  const frontFrameGeo = trackGeo(new THREE.BoxGeometry(3.45, 1.38, 0.12));
  const frontFrame = new THREE.Mesh(frontFrameGeo, darkFrameMat);
  frontFrame.position.set(0, 2.04, 1.98);
  cabinGroup.add(frontFrame);

  const frontGlassGeo = trackGeo(new THREE.BoxGeometry(3.2, 1.14, 0.16));
  const frontGlass = new THREE.Mesh(frontGlassGeo, glassMat);
  frontGlass.position.set(0, 2.04, 1.98);
  cabinGroup.add(frontGlass);

  // Center vertical window mullion
  const mullionGeo = trackGeo(new THREE.BoxGeometry(0.1, 1.18, 0.18));
  const frontMullion = new THREE.Mesh(mullionGeo, darkFrameMat);
  frontMullion.position.set(0, 2.04, 1.99);
  cabinGroup.add(frontMullion);

  // Front service counter sill projecting out
  const counterGeo = trackGeo(new THREE.BoxGeometry(3.6, 0.14, 0.56));
  const counterMesh = new THREE.Mesh(counterGeo, concreteMat);
  counterMesh.position.set(0, 1.32, 2.18);
  counterMesh.castShadow = true;
  cabinGroup.add(counterMesh);

  // Left observation window
  const sideFrameGeo = trackGeo(new THREE.BoxGeometry(0.12, 1.36, 2.75));
  const leftFrame = new THREE.Mesh(sideFrameGeo, darkFrameMat);
  leftFrame.position.set(-2.28, 2.04, 0);
  cabinGroup.add(leftFrame);

  const sideGlassGeo = trackGeo(new THREE.BoxGeometry(0.16, 1.12, 2.5));
  const leftGlass = new THREE.Mesh(sideGlassGeo, glassMat);
  leftGlass.position.set(-2.28, 2.04, 0);
  cabinGroup.add(leftGlass);

  // Right-side security entrance door + entry step + small side lookout window
  const doorFrameGeo = trackGeo(new THREE.BoxGeometry(0.14, 2.48, 1.32));
  const doorFrame = new THREE.Mesh(doorFrameGeo, darkFrameMat);
  doorFrame.position.set(2.28, 1.24, 0.75);
  cabinGroup.add(doorFrame);

  const doorLeafGeo = trackGeo(new THREE.BoxGeometry(0.18, 2.34, 1.14));
  const doorLeaf = new THREE.Mesh(doorLeafGeo, wallWhiteMat);
  doorLeaf.position.set(2.28, 1.19, 0.75);
  cabinGroup.add(doorLeaf);

  const doorGlassGeo = trackGeo(new THREE.BoxGeometry(0.21, 0.68, 0.54));
  const doorGlass = new THREE.Mesh(doorGlassGeo, glassMat);
  doorGlass.position.set(2.28, 1.75, 0.75);
  cabinGroup.add(doorGlass);

  const knobGeo = trackGeo(new THREE.SphereGeometry(0.08, 10, 10));
  const doorKnob = new THREE.Mesh(knobGeo, yellowSafetyMat);
  doorKnob.position.set(2.41, 1.12, 0.34);
  cabinGroup.add(doorKnob);

  const stepGeo = trackGeo(new THREE.BoxGeometry(0.7, 0.14, 1.45));
  const entryStep = new THREE.Mesh(stepGeo, concreteMat);
  entryStep.position.set(2.65, 0.07, 0.75);
  entryStep.receiveShadow = true;
  cabinGroup.add(entryStep);

  // Right-back small window beside door
  const smallFrameGeo = trackGeo(new THREE.BoxGeometry(0.12, 1.1, 1.15));
  const rightSmallFrame = new THREE.Mesh(smallFrameGeo, darkFrameMat);
  rightSmallFrame.position.set(2.28, 2.04, -0.92);
  cabinGroup.add(rightSmallFrame);

  const smallGlassGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.88, 0.94));
  const rightSmallGlass = new THREE.Mesh(smallGlassGeo, glassMat);
  rightSmallGlass.position.set(2.28, 2.04, -0.92);
  cabinGroup.add(rightSmallGlass);

  // 4. White roof fascia eaves + bright cartoon blue pitched roof & matching blue front awning
  const eaveGeo = trackGeo(new THREE.BoxGeometry(5.65, 0.24, 5.05));
  const eaveMesh = new THREE.Mesh(eaveGeo, whiteFasciaMat);
  eaveMesh.position.set(0, 3.3, 0);
  eaveMesh.castShadow = true;
  cabinGroup.add(eaveMesh);

  const roofPyramidGeo = trackGeo(new THREE.ConeGeometry(4.15, 1.65, 4));
  roofPyramidGeo.rotateY(Math.PI / 4);
  roofPyramidGeo.scale(1.06, 1, 0.94);
  const roofMesh = new THREE.Mesh(roofPyramidGeo, roofBlueMat);
  roofMesh.position.set(0, 4.22, 0);
  roofMesh.castShadow = true;
  cabinGroup.add(roofMesh);

  const roofCapGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.36, 0.26, 4));
  roofCapGeo.rotateY(Math.PI / 4);
  const roofCap = new THREE.Mesh(roofCapGeo, roofCapBlueMat);
  roofCap.position.set(0, 5.05, 0);
  roofCap.castShadow = true;
  cabinGroup.add(roofCap);

  // Front blue canopy awning above service window
  const awningGeo = trackGeo(new THREE.BoxGeometry(4.2, 0.14, 0.95));
  const awningMesh = new THREE.Mesh(awningGeo, roofBlueMat);
  awningMesh.position.set(0, 2.86, 2.42);
  awningMesh.rotation.x = 0.22;
  awningMesh.castShadow = true;
  cabinGroup.add(awningMesh);

  // 5. Crisp "POS SATPAM | 352" fascia signboard on front eaves
  const signBackGeo = trackGeo(new THREE.BoxGeometry(4.35, 0.92, 0.14));
  const signBack = new THREE.Mesh(signBackGeo, darkFrameMat);
  signBack.position.set(0, 3.65, 2.52);
  signBack.castShadow = true;
  cabinGroup.add(signBack);

  const signFaceGeo = trackGeo(new THREE.PlaneGeometry(4.16, 0.82));
  const signFace = new THREE.Mesh(signFaceGeo, signMat);
  signFace.position.set(0, 3.65, 2.6);
  cabinGroup.add(signFace);

  // 6. Roof Security Beacon Siren on front corner of eaves
  const beaconBaseGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 0.16, 12));
  const beaconBase = new THREE.Mesh(beaconBaseGeo, darkFrameMat);
  beaconBase.position.set(-2.1, 3.5, 2.15);
  cabinGroup.add(beaconBase);

  const beaconDomeGeo = trackGeo(new THREE.SphereGeometry(0.17, 14, 10));
  const beaconDome = new THREE.Mesh(beaconDomeGeo, beaconRedMat);
  beaconDome.position.set(-2.1, 3.64, 2.15);
  cabinGroup.add(beaconDome);

  // 7. Security Boom Barrier Gate (Palang Pintu) on the right side of the yard pad
  const barrierGroup = new THREE.Group();
  barrierGroup.position.set(1.45, 0.18, 2.15);
  group.add(barrierGroup);

  const postBaseGeo = trackGeo(new THREE.BoxGeometry(0.92, 0.22, 0.92));
  const postBase = new THREE.Mesh(postBaseGeo, darkFrameMat);
  postBase.position.set(0, 0.11, 0);
  postBase.castShadow = true;
  barrierGroup.add(postBase);

  const postBodyGeo = trackGeo(new THREE.BoxGeometry(0.64, 1.38, 0.64));
  const postBody = new THREE.Mesh(postBodyGeo, yellowSafetyMat);
  postBody.position.set(0, 0.91, 0);
  postBody.castShadow = true;
  barrierGroup.add(postBody);

  const postCapGeo = trackGeo(new THREE.BoxGeometry(0.72, 0.16, 0.72));
  const postCap = new THREE.Mesh(postCapGeo, darkFrameMat);
  postCap.position.set(0, 1.66, 0);
  barrierGroup.add(postCap);

  const pivotHubGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.16, 0.34, 12));
  pivotHubGeo.rotateX(Math.PI / 2);
  const pivotHub = new THREE.Mesh(pivotHubGeo, darkFrameMat);
  pivotHub.position.set(0.1, 1.36, 0.34);
  barrierGroup.add(pivotHub);

  // Red & white striped barrier boom arm extending cleanly inside cell 352
  const boomArmGeo = trackGeo(new THREE.BoxGeometry(3.45, 0.16, 0.12));
  const boomArm = new THREE.Mesh(boomArmGeo, boomStripeMat);
  boomArm.position.set(1.75, 1.36, 0.34);
  boomArm.castShadow = true;
  barrierGroup.add(boomArm);

  // Catch fork post at the end of the barrier arm
  const catchPostGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.11, 1.36, 10));
  const catchPost = new THREE.Mesh(catchPostGeo, curbSlateMat);
  catchPost.position.set(3.38, 0.68, 0.34);
  catchPost.castShadow = true;
  barrierGroup.add(catchPost);

  const catchTopGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.16, 0.28));
  const catchTop = new THREE.Mesh(catchTopGeo, yellowSafetyMat);
  catchTop.position.set(3.38, 1.36, 0.34);
  barrierGroup.add(catchTop);

  // 8. Two Cartoon Traffic Cones flanking the front entrance inside cell 352
  const coneBaseGeo = trackGeo(new THREE.BoxGeometry(0.62, 0.08, 0.62));
  const coneBodyGeo = trackGeo(new THREE.ConeGeometry(0.24, 0.72, 12));
  const coneBandGeo = trackGeo(new THREE.CylinderGeometry(0.13, 0.18, 0.18, 12));

  const coneCoords: [number, number][] = [
    [-4.35, 3.65],
    [4.45, 3.65],
  ];
  for (const [cx, cz] of coneCoords) {
    const coneGrp = new THREE.Group();
    coneGrp.position.set(cx, 0.18, cz);

    const cBase = new THREE.Mesh(coneBaseGeo, darkFrameMat);
    cBase.position.y = 0.04;
    cBase.castShadow = true;

    const cBody = new THREE.Mesh(coneBodyGeo, coneOrangeMat);
    cBody.position.y = 0.42;
    cBody.castShadow = true;

    const cBand = new THREE.Mesh(coneBandGeo, whiteFasciaMat);
    cBand.position.y = 0.44;

    coneGrp.add(cBase, cBody, cBand);
    group.add(coneGrp);
  }

  return {
    group,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}
