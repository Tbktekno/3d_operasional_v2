/**
 * gudang_srg_pemda.ts
 * ---------------------------------------------------------------------------
 * Standalone, zero-external-asset 3D Rice Warehouse Compound module for Three.js.
 * This is the dedicated SRG Pemda Konawe complex used by
 * `WarehouseComplexScene` on the warehouse detail page.
 * Only requires `three` (`npm install three @types/three`).
 *
 * Cara pakai di aplikasi lain:
 * ```ts
 * import * as THREE from 'three';
 * import { createKompleks3D } from './gudang_srg_pemda';
 *
 * const kompleks = createKompleks3D({
 *   maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
 * });
 * scene.add(kompleks.group);
 *
 * // Di dalam animation loop:
 * kompleks.update(clock.getElapsedTime(), clock.getDelta());
 *
 * // Kontrol opsional:
 * kompleks.setDoorsOpen(true);
 * kompleks.setGateOpen(true);
 * kompleks.setRoofLift(0.8);
 * kompleks.setNightFactor(0.0); // 0 = siang, 1 = malam
 *
 * // Bersihkan memori GPU saat unmount:
 * kompleks.dispose();
 * ```
 */
import * as THREE from 'three';

export type KompleksZoneId =
  | 'warehouse'
  | 'drying_court'
  | 'pavilion'
  | 'house_north'
  | 'house_mid'
  | 'house_south'
  | 'main_gate'
  | 'truck';

export interface Kompleks3DOptions {
  /** Maksimum anisotropy GPU (biasanya `renderer.capabilities.getMaxAnisotropy()`). Default: 4 */
  maxAnisotropy?: number;
  /** Aktifkan fallback ringan untuk software WebGL. Default: false */
  isSoftwareGl?: boolean;
  /** Sertakan bidang latar luar kompleks. Default: true */
  includeOuterGround?: boolean;
  /** Kondisi awal gerbang utama terbuka. Default: true */
  initialGateOpen?: boolean;
  /** Kondisi awal pintu gulung gudang terbuka. Default: false */
  initialDoorsOpen?: boolean;
  /** Kondisi awal hamparan gabah di lantai jemur terlihat. Default: true */
  initialPaddyVisible?: boolean;
}

export interface Kompleks3DInstance {
  /** Root THREE.Group untuk ditambahkan ke `scene.add(kompleks.group)` */
  group: THREE.Group;
  /** Daftar objek yang memiliki `userData.zoneId` untuk raycasting klik */
  interactiveTargets: THREE.Object3D[];
  /** Update animasi kendaraan, angin pohon, pintu, gerbang, dan atap secara mulus */
  update: (elapsedSeconds: number, deltaSeconds: number) => void;
  /** Buka/tutup pintu gulung gudang utama */
  setDoorsOpen: (open: boolean) => void;
  /** Buka/tutup gerbang depan kompleks */
  setGateOpen: (open: boolean) => void;
  /** Angkat atap bangunan (0 = tertutup, 1 = terangkat penuh untuk inspeksi interior) */
  setRoofLift: (amount: number) => void;
  /** Tampilkan/sembunyikan hamparan gabah padi di lantai jemur */
  setPaddyVisible: (visible: boolean) => void;
  /** Aktifkan/jedakan animasi truk, forklift, dan angin pepohonan */
  setAnimationsEnabled: (enabled: boolean) => void;
  /** Atur intensitas lampu malam, jendela, dan lampu depan truk (0 = siang, 1 = malam) */
  setNightFactor: (factor: number) => void;
  /** Hapus seluruh geometri, material, dan tekstur dari memori GPU */
  dispose: () => void;
}

interface AnimatedRollDoor {
  mesh: THREE.Mesh;
  closedY: number;
  openY: number;
  closedScaleY: number;
}

interface TreeInstanceData {
  basePos: THREE.Vector3;
  scale: number;
  phase: number;
  rotY: number;
}

// ============================================================================
// PROCEDURAL TEXTURE GENERATOR (ZERO EXTERNAL ASSETS)
// ============================================================================

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function createCloneTextures(maxAnisotropy: number) {
  const created: THREE.CanvasTexture[] = [];
  const track = (t: THREE.CanvasTexture) => {
    created.push(t);
    return t;
  };

  const aniso = Math.min(8, Math.max(1, maxAnisotropy));

  // 1. Corrugated Roof
  const [roofColCanvas, roofColCtx] = makeCanvas(512, 512);
  const [roofBumpCanvas, roofBumpCtx] = makeCanvas(512, 512);
  const ribs = 32;
  const ribW = 512 / ribs;
  for (let i = 0; i < ribs; i++) {
    const x = i * ribW;
    const grad = roofColCtx.createLinearGradient(x, 0, x + ribW, 0);
    grad.addColorStop(0, '#cfd6df');
    grad.addColorStop(0.28, '#eef2f7');
    grad.addColorStop(0.55, '#ffffff');
    grad.addColorStop(0.85, '#d6dde6');
    grad.addColorStop(1, '#c3ccd6');
    roofColCtx.fillStyle = grad;
    roofColCtx.fillRect(x, 0, ribW + 0.5, 512);

    const bGrad = roofBumpCtx.createLinearGradient(x, 0, x + ribW, 0);
    bGrad.addColorStop(0, '#404040');
    bGrad.addColorStop(0.3, '#c8c8c8');
    bGrad.addColorStop(0.5, '#ffffff');
    bGrad.addColorStop(0.7, '#c8c8c8');
    bGrad.addColorStop(1, '#404040');
    roofBumpCtx.fillStyle = bGrad;
    roofBumpCtx.fillRect(x, 0, ribW + 0.5, 512);
  }
  roofColCtx.strokeStyle = 'rgba(100, 116, 139, 0.22)';
  roofColCtx.lineWidth = 2;
  for (let y = 128; y < 512; y += 128) {
    roofColCtx.beginPath();
    roofColCtx.moveTo(0, y);
    roofColCtx.lineTo(512, y);
    roofColCtx.stroke();
  }
  const corrugatedRoofMap = track(finalizeTexture(roofColCanvas, true, aniso, 4, 4));
  const corrugatedRoofBump = track(finalizeTexture(roofBumpCanvas, false, aniso, 4, 4));

  // 2. Corrugated Wall
  const [wallColCanvas, wallColCtx] = makeCanvas(512, 512);
  const [wallBumpCanvas, wallBumpCtx] = makeCanvas(512, 512);
  const wallRibs = 28;
  const wRibW = 512 / wallRibs;
  for (let i = 0; i < wallRibs; i++) {
    const x = i * wRibW;
    const grad = wallColCtx.createLinearGradient(x, 0, x + wRibW, 0);
    grad.addColorStop(0, '#c6cdd7');
    grad.addColorStop(0.3, '#e2e7ee');
    grad.addColorStop(0.55, '#edf1f6');
    grad.addColorStop(0.85, '#cfd6e0');
    grad.addColorStop(1, '#bcc4cf');
    wallColCtx.fillStyle = grad;
    wallColCtx.fillRect(x, 0, wRibW + 0.5, 512);

    const bGrad = wallBumpCtx.createLinearGradient(x, 0, x + wRibW, 0);
    bGrad.addColorStop(0, '#505050');
    bGrad.addColorStop(0.35, '#d4d4d4');
    bGrad.addColorStop(0.5, '#ffffff');
    bGrad.addColorStop(0.65, '#d4d4d4');
    bGrad.addColorStop(1, '#505050');
    wallBumpCtx.fillStyle = bGrad;
    wallBumpCtx.fillRect(x, 0, wRibW + 0.5, 512);
  }
  const corrugatedWallMap = track(finalizeTexture(wallColCanvas, true, aniso, 3, 1));
  const corrugatedWallBump = track(finalizeTexture(wallBumpCanvas, false, aniso, 3, 1));

  // 3. Terracotta / Burgundy Genteng Roof Tiles
  const [tileCanvas, tileCtx] = makeCanvas(512, 512);
  const [tileBumpCanvas, tileBumpCtx] = makeCanvas(512, 512);
  const randTile = seededRandom(42);
  const cols = 16;
  const rows = 14;
  const cw = 512 / cols;
  const rh = 512 / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cw;
      const y = r * rh;
      const shade = Math.floor((randTile() - 0.5) * 14);
      const baseR = 112 + shade;
      const baseG = 42 + Math.floor(shade * 0.4);
      const baseB = 39 + Math.floor(shade * 0.4);
      const g = tileCtx.createLinearGradient(x, y, x + cw, y);
      g.addColorStop(0, `rgb(${baseR - 22},${baseG - 10},${baseB - 10})`);
      g.addColorStop(0.42, `rgb(${baseR + 12},${baseG + 6},${baseB + 6})`);
      g.addColorStop(0.75, `rgb(${baseR},${baseG},${baseB})`);
      g.addColorStop(1, `rgb(${baseR - 28},${baseG - 12},${baseB - 12})`);
      tileCtx.fillStyle = g;
      tileCtx.fillRect(x, y, cw + 0.5, rh + 0.5);

      tileCtx.fillStyle = 'rgba(28, 10, 10, 0.35)';
      tileCtx.fillRect(x, y + rh - 3, cw, 3);

      const bg = tileBumpCtx.createLinearGradient(x, y, x + cw, y);
      bg.addColorStop(0, '#555555');
      bg.addColorStop(0.45, '#f0f0f0');
      bg.addColorStop(1, '#444444');
      tileBumpCtx.fillStyle = bg;
      tileBumpCtx.fillRect(x, y, cw + 0.5, rh + 0.5);
      tileBumpCtx.fillStyle = '#222222';
      tileBumpCtx.fillRect(x, y + rh - 3, cw, 3);
    }
  }
  const terracottaTileMap = track(finalizeTexture(tileCanvas, true, aniso, 2.5, 2.5));
  const terracottaTileBump = track(finalizeTexture(tileBumpCanvas, false, aniso, 2.5, 2.5));

  // 4. Concrete Courtyard Paver (fallback reference for house interiors)
  const [paverCanvas, paverCtx] = makeCanvas(512, 512);
  paverCtx.fillStyle = '#ddd3c4';
  paverCtx.fillRect(0, 0, 512, 512);
  paverCtx.strokeStyle = 'rgba(130, 118, 102, 0.42)';
  paverCtx.lineWidth = 2;
  for (let i = 0; i <= 4; i++) {
    const p = i * 128;
    paverCtx.beginPath();
    paverCtx.moveTo(p, 0);
    paverCtx.lineTo(p, 512);
    paverCtx.moveTo(0, p);
    paverCtx.lineTo(512, p);
    paverCtx.stroke();
  }
  const interiorPaverMap = track(finalizeTexture(paverCanvas, true, aniso, 4, 4));

  // 5. Drying Court Segmented Concrete Bays
  const [dryCanvas, dryCtx] = makeCanvas(1024, 1024);
  const [dryBumpCanvas, dryBumpCtx] = makeCanvas(1024, 1024);
  dryCtx.fillStyle = '#dfd5c6';
  dryCtx.fillRect(0, 0, 1024, 1024);
  dryBumpCtx.fillStyle = '#dcdcdc';
  dryBumpCtx.fillRect(0, 0, 1024, 1024);

  const randDry = seededRandom(307);
  for (let i = 0; i < 12000; i++) {
    const px = randDry() * 1024;
    const py = randDry() * 1024;
    const sz = 1 + randDry() * 3.5;
    const v = 200 + Math.floor(randDry() * 35);
    dryCtx.fillStyle = `rgba(${v}, ${v - 10}, ${v - 22}, 0.25)`;
    dryCtx.fillRect(px, py, sz, sz);
  }
  const drawGroove = (x1: number, y1: number, x2: number, y2: number) => {
    dryCtx.strokeStyle = '#8b775f';
    dryCtx.lineWidth = 7;
    dryCtx.beginPath();
    dryCtx.moveTo(x1 * 1024, y1 * 1024);
    dryCtx.lineTo(x2 * 1024, y2 * 1024);
    dryCtx.stroke();

    dryBumpCtx.strokeStyle = '#383838';
    dryBumpCtx.lineWidth = 9;
    dryBumpCtx.beginPath();
    dryBumpCtx.moveTo(x1 * 1024, y1 * 1024);
    dryBumpCtx.lineTo(x2 * 1024, y2 * 1024);
    dryBumpCtx.stroke();
  };
  for (const vx of [0.22, 0.52, 0.8]) {
    drawGroove(vx, 0, vx, 1);
  }
  drawGroove(0, 0.34, 0.22, 0.34);
  drawGroove(0, 0.67, 0.22, 0.67);
  drawGroove(0.22, 0.24, 0.52, 0.24);
  drawGroove(0.22, 0.48, 0.52, 0.48);
  drawGroove(0.52, 0.16, 0.8, 0.16);
  drawGroove(0.52, 0.42, 0.8, 0.42);
  drawGroove(0.8, 0.3, 1.0, 0.3);
  drawGroove(0.8, 0.65, 1.0, 0.65);

  const dryingCourtMap = track(finalizeTexture(dryCanvas, true, aniso, 1, 1));
  const dryingCourtBump = track(finalizeTexture(dryBumpCanvas, false, aniso, 1, 1));

  // 6. Hazard Stripe
  const [hazCanvas, hazCtx] = makeCanvas(256, 256);
  hazCtx.fillStyle = '#eab308';
  hazCtx.fillRect(0, 0, 256, 256);
  hazCtx.fillStyle = '#18181b';
  for (let i = -256; i < 512; i += 64) {
    hazCtx.beginPath();
    hazCtx.moveTo(i, 0);
    hazCtx.lineTo(i + 32, 0);
    hazCtx.lineTo(i - 224, 256);
    hazCtx.lineTo(i - 256, 256);
    hazCtx.closePath();
    hazCtx.fill();
  }
  const hazardStripeMap = track(finalizeTexture(hazCanvas, true, aniso, 4, 1));

  // 7. Lawn Grass
  const [lawnCanvas, lawnCtx] = makeCanvas(512, 512);
  lawnCtx.fillStyle = '#4e7329';
  lawnCtx.fillRect(0, 0, 512, 512);
  const randLawn = seededRandom(777);
  for (let i = 0; i < 18000; i++) {
    const gx = randLawn() * 512;
    const gy = randLawn() * 512;
    const tone = randLawn();
    lawnCtx.fillStyle =
      tone < 0.33
        ? 'rgba(104, 146, 48, 0.45)'
        : tone < 0.66
          ? 'rgba(65, 102, 30, 0.45)'
          : 'rgba(132, 168, 56, 0.35)';
    lawnCtx.fillRect(gx, gy, 2 + randLawn() * 3, 2 + randLawn() * 3);
  }
  const lawnMap = track(finalizeTexture(lawnCanvas, true, aniso, 6, 6));

  // 8. Golden Paddy Grain
  const [paddyCanvas, paddyCtx] = makeCanvas(256, 256);
  paddyCtx.fillStyle = '#d4a338';
  paddyCtx.fillRect(0, 0, 256, 256);
  const randPaddy = seededRandom(888);
  for (let i = 0; i < 5500; i++) {
    const px = randPaddy() * 256;
    const py = randPaddy() * 256;
    paddyCtx.fillStyle =
      randPaddy() > 0.5 ? 'rgba(245, 206, 94, 0.65)' : 'rgba(168, 118, 28, 0.55)';
    paddyCtx.save();
    paddyCtx.translate(px, py);
    paddyCtx.rotate(randPaddy() * Math.PI);
    paddyCtx.fillRect(-2, -0.8, 4, 1.6);
    paddyCtx.restore();
  }
  const paddyGrainMap = track(finalizeTexture(paddyCanvas, true, aniso, 3, 3));

  // 9. Burlap Rice Sack
  const [sackCanvas, sackCtx] = makeCanvas(128, 128);
  sackCtx.fillStyle = '#d9c49e';
  sackCtx.fillRect(0, 0, 128, 128);
  sackCtx.strokeStyle = 'rgba(135, 108, 68, 0.28)';
  sackCtx.lineWidth = 1;
  for (let i = 0; i < 128; i += 4) {
    sackCtx.beginPath();
    sackCtx.moveTo(i, 0);
    sackCtx.lineTo(i, 128);
    sackCtx.moveTo(0, i);
    sackCtx.lineTo(128, i);
    sackCtx.stroke();
  }
  sackCtx.fillStyle = '#15803d';
  sackCtx.fillRect(18, 46, 92, 12);
  sackCtx.fillStyle = '#b91c1c';
  sackCtx.fillRect(18, 66, 92, 6);
  const burlapSackMap = track(finalizeTexture(sackCanvas, true, aniso, 1, 1));

  // 10. Radial Contact Shadow
  const [shadCanvas, shadCtx] = makeCanvas(256, 256);
  const radGrad = shadCtx.createRadialGradient(128, 128, 12, 128, 128, 126);
  radGrad.addColorStop(0, 'rgba(10, 15, 25, 0.55)');
  radGrad.addColorStop(0.55, 'rgba(10, 15, 25, 0.22)');
  radGrad.addColorStop(1, 'rgba(10, 15, 25, 0)');
  shadCtx.fillStyle = radGrad;
  shadCtx.fillRect(0, 0, 256, 256);
  const radialShadowMap = new THREE.CanvasTexture(shadCanvas);
  radialShadowMap.colorSpace = THREE.SRGBColorSpace;
  radialShadowMap.needsUpdate = true;
  created.push(radialShadowMap);

  // 11. Compacted Earth / Soil Texture (for inner compound courtyard)
  const [soilCanvas, soilCtx] = makeCanvas(512, 512);
  const [soilBumpCanvas, soilBumpCtx] = makeCanvas(512, 512);
  soilCtx.fillStyle = '#846447';
  soilCtx.fillRect(0, 0, 512, 512);
  soilBumpCtx.fillStyle = '#808080';
  soilBumpCtx.fillRect(0, 0, 512, 512);

  const randSoil = seededRandom(991);
  for (let i = 0; i < 24000; i++) {
    const sx = randSoil() * 512;
    const sy = randSoil() * 512;
    const sz = 1 + randSoil() * 3.0;
    const t = randSoil();
    soilCtx.fillStyle =
      t < 0.35
        ? 'rgba(104, 75, 50, 0.45)'
        : t < 0.72
          ? 'rgba(146, 113, 82, 0.42)'
          : 'rgba(166, 132, 98, 0.32)';
    soilCtx.fillRect(sx, sy, sz, sz);

    const bv = 95 + Math.floor(randSoil() * 110);
    soilBumpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    soilBumpCtx.fillRect(sx, sy, sz, sz);
  }
  const earthSoilMap = track(finalizeTexture(soilCanvas, true, aniso, 6, 6));
  const earthSoilBump = track(finalizeTexture(soilBumpCanvas, false, aniso, 6, 6));

  return {
    corrugatedRoofMap,
    corrugatedRoofBump,
    corrugatedWallMap,
    corrugatedWallBump,
    terracottaTileMap,
    terracottaTileBump,
    interiorPaverMap,
    dryingCourtMap,
    dryingCourtBump,
    hazardStripeMap,
    lawnMap,
    paddyGrainMap,
    burlapSackMap,
    radialShadowMap,
    earthSoilMap,
    earthSoilBump,
    dispose: () => {
      created.forEach((t) => t.dispose());
    },
  };
}

// ============================================================================
// PBR MATERIAL LIBRARY
// ============================================================================

function createCloneMaterials(
  tex: ReturnType<typeof createCloneTextures>,
  isSoftwareGl: boolean,
) {
  const all: THREE.Material[] = [];
  const reg = <T extends THREE.Material>(m: T): T => {
    all.push(m);
    return m;
  };

  const plinthWhite = reg(new THREE.MeshStandardMaterial({ color: 0xf4f5f7, roughness: 0.78, metalness: 0.04 }));
  const concreteDark = reg(new THREE.MeshStandardMaterial({ color: 0x7a8088, roughness: 0.88, metalness: 0.05 }));
  const concreteCurb = reg(new THREE.MeshStandardMaterial({ color: 0xd5d8dd, roughness: 0.82, metalness: 0.04 }));
  const courtyardSoil = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.earthSoilMap,
      bumpMap: tex.earthSoilBump,
      bumpScale: 0.06,
      roughness: 0.94,
      metalness: 0.0,
    }),
  );
  const houseFloor = reg(
    new THREE.MeshStandardMaterial({
      map: tex.interiorPaverMap,
      roughness: 0.85,
      metalness: 0.02,
    }),
  );
  const dryingCourt = reg(
    new THREE.MeshStandardMaterial({
      map: tex.dryingCourtMap,
      bumpMap: tex.dryingCourtBump,
      bumpScale: 0.06,
      roughness: 0.88,
      metalness: 0.02,
    }),
  );
  const drainGrate = reg(new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.42, metalness: 0.75 }));
  const lawn = reg(new THREE.MeshStandardMaterial({ map: tex.lawnMap, roughness: 0.94, metalness: 0.0 }));
  const outerGroundMat = reg(new THREE.MeshStandardMaterial({ color: 0xd7dde4, roughness: 0.96, metalness: 0.0 }));
  const wroughtIron = reg(new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.3, metalness: 0.85 }));
  const blackFenceWall = reg(new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.8, metalness: 0.04 }));
  const warehouseRoof = reg(
    new THREE.MeshStandardMaterial({
      map: tex.corrugatedRoofMap,
      bumpMap: tex.corrugatedRoofBump,
      bumpScale: 0.08,
      roughness: 0.34,
      metalness: 0.48,
    }),
  );
  const warehouseWall = reg(
    new THREE.MeshStandardMaterial({
      map: tex.corrugatedWallMap,
      bumpMap: tex.corrugatedWallBump,
      bumpScale: 0.06,
      roughness: 0.42,
      metalness: 0.42,
    }),
  );
  const warehouseBlueTrim = reg(new THREE.MeshStandardMaterial({ color: 0x1d4e89, roughness: 0.28, metalness: 0.62 }));
  const rollShutter = reg(
    new THREE.MeshStandardMaterial({
      color: 0x262b33,
      bumpMap: tex.corrugatedWallBump,
      bumpScale: 0.07,
      roughness: 0.34,
      metalness: 0.68,
    }),
  );
  const hazardBumper = reg(new THREE.MeshStandardMaterial({ map: tex.hazardStripeMap, roughness: 0.45, metalness: 0.12 }));
  const houseWall = reg(new THREE.MeshStandardMaterial({ color: 0xf0ead8, roughness: 0.86, metalness: 0.02 }));
  const houseRoof = reg(
    new THREE.MeshStandardMaterial({
      map: tex.terracottaTileMap,
      bumpMap: tex.terracottaTileBump,
      bumpScale: 0.09,
      roughness: 0.54,
      metalness: 0.08,
    }),
  );
  const houseFascia = reg(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.72, metalness: 0.05 }));
  const darkWoodDoor = reg(new THREE.MeshStandardMaterial({ color: 0x3b281d, roughness: 0.52, metalness: 0.08 }));
  const windowFrame = reg(new THREE.MeshStandardMaterial({ color: 0x272d36, roughness: 0.35, metalness: 0.65 }));
  const windowGlass = reg(
    new THREE.MeshPhysicalMaterial({
      color: 0x1f2f3f,
      roughness: 0.08,
      metalness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      reflectivity: 0.9,
      emissive: new THREE.Color(0xffb85c),
      emissiveIntensity: 0.0,
    }),
  );
  const pavilionRoof = reg(
    new THREE.MeshStandardMaterial({
      color: 0x3b82f6,
      bumpMap: tex.corrugatedRoofBump,
      bumpScale: 0.07,
      roughness: 0.36,
      metalness: 0.42,
    }),
  );
  const pavilionBeam = reg(new THREE.MeshStandardMaterial({ color: 0xeae5d5, roughness: 0.75, metalness: 0.1 }));
  const treeTrunk = reg(new THREE.MeshStandardMaterial({ color: 0x5c422c, roughness: 0.92, metalness: 0.0 }));
  const treeCanopy = reg(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0.0 }));
  const shrubFoliage = reg(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.0 }));
  const hedgeFoliage = reg(new THREE.MeshStandardMaterial({ color: 0x6f942d, roughness: 0.88, metalness: 0.0 }));
  const paddyGrain = reg(new THREE.MeshStandardMaterial({ map: tex.paddyGrainMap, roughness: 0.9, metalness: 0.0 }));
  const riceSack = reg(new THREE.MeshStandardMaterial({ map: tex.burlapSackMap, roughness: 0.9, metalness: 0.0 }));
  const woodPallet = reg(new THREE.MeshStandardMaterial({ color: 0x9c7344, roughness: 0.85, metalness: 0.0 }));
  const truckBody = reg(new THREE.MeshStandardMaterial({ color: 0x1e5c42, roughness: 0.42, metalness: 0.25 }));
  const truckCab = reg(
    new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: isSoftwareGl ? 0.35 : 0.25,
      metalness: 0.55,
    }),
  );
  const tireRubber = reg(new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.85, metalness: 0.05 }));
  const chromeRim = reg(new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.2, metalness: 0.92 }));
  const lampBulb = reg(
    new THREE.MeshStandardMaterial({
      color: 0xfff3d1,
      emissive: new THREE.Color(0xffc966),
      emissiveIntensity: 0.15,
      roughness: 0.2,
      metalness: 0.1,
    }),
  );
  const headlightBulb = reg(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color(0xfff1c4),
      emissiveIntensity: 0.2,
      roughness: 0.15,
      metalness: 0.1,
    }),
  );
  const warehouseFloor = reg(new THREE.MeshStandardMaterial({ color: 0x525a65, roughness: 0.72, metalness: 0.12 }));
  const contactShadow = reg(
    new THREE.MeshBasicMaterial({
      map: tex.radialShadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.45,
    }),
  );

  return {
    plinthWhite,
    concreteDark,
    concreteCurb,
    courtyardSoil,
    houseFloor,
    dryingCourt,
    drainGrate,
    lawn,
    outerGroundMat,
    wroughtIron,
    blackFenceWall,
    warehouseRoof,
    warehouseWall,
    warehouseBlueTrim,
    rollShutter,
    hazardBumper,
    houseWall,
    houseRoof,
    houseFascia,
    darkWoodDoor,
    windowFrame,
    windowGlass,
    pavilionRoof,
    pavilionBeam,
    treeTrunk,
    treeCanopy,
    shrubFoliage,
    hedgeFoliage,
    paddyGrain,
    riceSack,
    woodPallet,
    truckBody,
    truckCab,
    tireRubber,
    chromeRim,
    lampBulb,
    headlightBulb,
    warehouseFloor,
    contactShadow,
    dispose: () => {
      all.forEach((m) => m.dispose());
    },
  };
}

// ============================================================================
// GEOMETRY HELPERS
// ============================================================================

function tagZone(obj: THREE.Object3D, zoneId: KompleksZoneId) {
  obj.userData.zoneId = zoneId;
  obj.traverse((child) => {
    child.userData.zoneId = zoneId;
  });
}

function createHippedRoofGeometry(
  width: number,
  depth: number,
  height: number,
  overhang = 0.55,
): THREE.BufferGeometry {
  const hw = width / 2 + overhang;
  const hd = depth / 2 + overhang;
  const ridgeHalf = Math.max(0.4, Math.abs(width - depth) * 0.5 + 0.6);
  const rx = width >= depth ? ridgeHalf : 0;
  const rz = width >= depth ? 0 : ridgeHalf;

  const fl = [-hw, 0, hd];
  const fr = [hw, 0, hd];
  const br = [hw, 0, -hd];
  const bl = [-hw, 0, -hd];

  const r1 = width >= depth ? [-rx, height, 0] : [0, height, -rz];
  const r2 = width >= depth ? [rx, height, 0] : [0, height, rz];

  const positions: number[] = [];
  const uvs: number[] = [];

  const addTri = (a: number[], b: number[], c: number[]) => {
    positions.push(...a, ...b, ...c);
    uvs.push(a[0] * 0.25, a[2] * 0.25, b[0] * 0.25, b[2] * 0.25, c[0] * 0.25, c[2] * 0.25);
  };

  if (width >= depth) {
    addTri(fl, fr, r2);
    addTri(fl, r2, r1);
    addTri(br, bl, r1);
    addTri(br, r1, r2);
    addTri(bl, fl, r1);
    addTri(fr, br, r2);
  } else {
    addTri(fr, br, r1);
    addTri(fr, r1, r2);
    addTri(bl, fl, r2);
    addTri(bl, r2, r1);
    addTri(br, bl, r1);
    addTri(fl, fr, r2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

function createGablePrismGeometry(width: number, ridgeHeight: number, length: number): THREE.BufferGeometry {
  const hw = width / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(0, ridgeHeight);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: false,
  });
  geo.translate(0, 0, -length / 2);
  return geo;
}

// ============================================================================
// MAIN CLONE FACTORY
// ============================================================================

export function createKompleks3D(options: Kompleks3DOptions = {}): Kompleks3DInstance {
  const {
    maxAnisotropy = 4,
    isSoftwareGl = false,
    includeOuterGround = true,
    initialGateOpen = true,
    initialDoorsOpen = false,
    initialPaddyVisible = true,
  } = options;

  const textures = createCloneTextures(maxAnisotropy);
  const mats = createCloneMaterials(textures, isSoftwareGl);

  const geometries: THREE.BufferGeometry[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  const group = new THREE.Group();
  group.name = 'KompleksGudangPadi3D';

  const rollDoors: AnimatedRollDoor[] = [];
  const roofLiftGroups: { group: THREE.Object3D; baseY: number; liftAmount: number }[] = [];
  const nightPointLights: THREE.PointLight[] = [];
  const headlights: THREE.SpotLight[] = [];
  const interactiveTargets: THREE.Object3D[] = [];

  const addShadowMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, cast = true, receive = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = receive;
    return m;
  };

  // 1. Outer Studio Ground & Compound Plinth
  if (includeOuterGround) {
    const outerGround = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(155, 64)),
      mats.outerGroundMat,
    );
    outerGround.userData.excludeFromFit = true;
    outerGround.rotation.x = -Math.PI / 2;
    outerGround.position.y = -0.82;
    outerGround.receiveShadow = true;
    group.add(outerGround);
  }

  const plinthShadow = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(58, 60)),
    mats.contactShadow,
  );
  plinthShadow.userData.excludeFromFit = true;
  plinthShadow.rotation.x = -Math.PI / 2;
  plinthShadow.position.set(0, -0.8, 1);
  group.add(plinthShadow);

  const plinthMesh = addShadowMesh(
    trackGeo(new THREE.BoxGeometry(48.4, 0.82, 50.4)),
    mats.plinthWhite,
    false,
    true,
  );
  plinthMesh.position.set(0, -0.41, 1);
  group.add(plinthMesh);

  const innerLawn = addShadowMesh(
    trackGeo(new THREE.BoxGeometry(45.8, 0.04, 45.8)),
    mats.lawn,
    false,
    true,
  );
  innerLawn.position.set(0, 0.02, 0);
  group.add(innerLawn);

  // 2. Inner Compound Compacted Earth / Soil Courtyard Floor
  const soilGroup = new THREE.Group();
  const addSoilArea = (x: number, z: number, w: number, d: number) => {
    const mesh = addShadowMesh(
      trackGeo(new THREE.BoxGeometry(w, 0.03, d)),
      mats.courtyardSoil,
      false,
      true,
    );
    mesh.position.set(x, 0.055, z);
    soilGroup.add(mesh);
  };
  addSoilArea(8.0, 0.0, 21.0, 41.2);
  addSoilArea(2.25, 23.3, 6.6, 5.6);
  addSoilArea(-10.2, -1.2, 16.6, 4.6);
  addSoilArea(-1.5, -10.5, 3.0, 19.0);
  group.add(soilGroup);

  const addCurb = (x: number, z: number, w: number, d: number, h = 0.08) => {
    const m = addShadowMesh(trackGeo(new THREE.BoxGeometry(w, h, d)), mats.concreteCurb, true, true);
    m.position.set(x, h / 2 + 0.03, z);
    group.add(m);
  };
  addCurb(8.0, -20.6, 21.2, 0.25);
  addCurb(18.6, 0.0, 0.25, 41.2);

  // 3. Rice Drying Court (Lantai Jemur Padi)
  const dryingGroup = new THREE.Group();
  const dryCenterX = -10.2;
  const dryCenterZ = 9.0;
  const dryW = 16.4;
  const dryD = 15.6;

  const grateFrame = addShadowMesh(
    trackGeo(new THREE.BoxGeometry(dryW + 0.9, 0.05, dryD + 0.9)),
    mats.drainGrate,
    false,
    true,
  );
  grateFrame.position.set(dryCenterX, 0.055, dryCenterZ);
  dryingGroup.add(grateFrame);

  const rimOuter = addShadowMesh(
    trackGeo(new THREE.BoxGeometry(dryW + 1.25, 0.04, dryD + 1.25)),
    mats.concreteCurb,
    false,
    true,
  );
  rimOuter.position.set(dryCenterX, 0.04, dryCenterZ);
  dryingGroup.add(rimOuter);

  const dryingSlab = addShadowMesh(
    trackGeo(new THREE.BoxGeometry(dryW, 0.06, dryD)),
    mats.dryingCourt,
    false,
    true,
  );
  dryingSlab.position.set(dryCenterX, 0.075, dryCenterZ);
  dryingGroup.add(dryingSlab);

  const paddyGroup = new THREE.Group();
  const paddyPatches: [number, number, number, number][] = [
    [-16.4, 4.2, 3.0, 4.2],
    [-16.4, 9.2, 3.0, 4.2],
    [-12.1, 13.0, 4.2, 6.8],
    [-7.3, 6.2, 3.9, 3.5],
    [-3.7, 11.4, 2.6, 4.4],
  ];
  for (const [px, pz, pw, pd] of paddyPatches) {
    const patch = addShadowMesh(trackGeo(new THREE.BoxGeometry(pw, 0.06, pd)), mats.paddyGrain, true, true);
    patch.position.set(px, 0.13, pz);
    const ridge = addShadowMesh(
      trackGeo(new THREE.BoxGeometry(pw * 0.72, 0.05, pd * 0.72)),
      mats.paddyGrain,
      true,
      true,
    );
    ridge.position.set(px, 0.16, pz);
    paddyGroup.add(patch, ridge);
  }
  dryingGroup.add(paddyGroup);
  tagZone(dryingGroup, 'drying_court');
  interactiveTargets.push(dryingGroup);
  group.add(dryingGroup);

  // 4. Main Rice Warehouse
  const warehouseGroup = new THREE.Group();
  const whX = -10.2;
  const whZ = -12.1;
  const whW = 14.8;
  const whD = 16.0;
  const whWallH = 5.0;
  const whRidgeH = 2.4;

  const whPlinth = addShadowMesh(
    trackGeo(new THREE.BoxGeometry(whW + 0.6, 0.45, whD + 0.6)),
    mats.concreteDark,
    true,
    true,
  );
  whPlinth.position.set(whX, 0.225, whZ);
  warehouseGroup.add(whPlinth);

  const whFloor = addShadowMesh(
    trackGeo(new THREE.BoxGeometry(whW - 0.3, 0.08, whD - 0.3)),
    mats.warehouseFloor,
    false,
    true,
  );
  whFloor.position.set(whX, 0.47, whZ);
  warehouseGroup.add(whFloor);

  const wallT = 0.28;
  const whWestWall = addShadowMesh(trackGeo(new THREE.BoxGeometry(wallT, whWallH, whD)), mats.warehouseWall);
  whWestWall.position.set(whX - whW / 2 + wallT / 2, 0.45 + whWallH / 2, whZ);
  warehouseGroup.add(whWestWall);

  const whNorthWall = addShadowMesh(trackGeo(new THREE.BoxGeometry(whW, whWallH, wallT)), mats.warehouseWall);
  whNorthWall.position.set(whX, 0.45 + whWallH / 2, whZ - whD / 2 + wallT / 2);
  warehouseGroup.add(whNorthWall);

  const eastWallX = whX + whW / 2 - wallT / 2;
  for (const [sz, sd] of [
    [-19.2, 2.0],
    [-12.2, 3.6],
    [-5.0, 1.8],
  ]) {
    const seg = addShadowMesh(trackGeo(new THREE.BoxGeometry(wallT, whWallH, sd)), mats.warehouseWall);
    seg.position.set(eastWallX, 0.45 + whWallH / 2, sz);
    warehouseGroup.add(seg);
  }
  for (const dz of [-16.1, -8.15]) {
    const lintel = addShadowMesh(trackGeo(new THREE.BoxGeometry(wallT, 1.8, 4.4)), mats.warehouseWall);
    lintel.position.set(eastWallX, 0.45 + whWallH - 0.9, dz);
    warehouseGroup.add(lintel);
  }

  const southWallZ = whZ + whD / 2 - wallT / 2;
  const whSouthLeft = addShadowMesh(trackGeo(new THREE.BoxGeometry(8.2, whWallH, wallT)), mats.warehouseWall);
  whSouthLeft.position.set(whX - 3.3, 0.45 + whWallH / 2, southWallZ);
  const whSouthRightPillar = addShadowMesh(trackGeo(new THREE.BoxGeometry(1.6, whWallH, wallT)), mats.warehouseWall);
  whSouthRightPillar.position.set(whX + whW / 2 - 0.8, 0.45 + whWallH / 2, southWallZ);
  const whSouthLintel = addShadowMesh(trackGeo(new THREE.BoxGeometry(5.2, 1.7, wallT)), mats.warehouseWall);
  whSouthLintel.position.set(whX + 3.4, 0.45 + whWallH - 0.85, southWallZ);
  warehouseGroup.add(whSouthLeft, whSouthRightPillar, whSouthLintel);

  for (const px of [whX - whW / 2, whX + whW / 2]) {
    for (let pz = whZ - whD / 2; pz <= whZ + whD / 2 + 0.1; pz += whD / 4) {
      const pilaster = addShadowMesh(
        trackGeo(new THREE.BoxGeometry(0.24, whWallH + 0.1, 0.24)),
        mats.warehouseBlueTrim,
      );
      pilaster.position.set(px, 0.45 + whWallH / 2, pz);
      warehouseGroup.add(pilaster);
    }
  }

  const sackGeo = trackGeo(new THREE.BoxGeometry(0.95, 0.36, 0.62));
  const palletGeo = trackGeo(new THREE.BoxGeometry(2.3, 0.14, 2.2));
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 2; col++) {
      const px = whX - 3.2 + col * 5.2;
      const pz = whZ - 4.8 + row * 4.6;
      const pallet = addShadowMesh(palletGeo, mats.woodPallet, true, true);
      pallet.position.set(px, 0.58, pz);
      warehouseGroup.add(pallet);

      for (let layer = 0; layer < 4; layer++) {
        for (let sx = -1; sx <= 1; sx += 2) {
          for (let sz = -1; sz <= 1; sz += 2) {
            const sack = addShadowMesh(sackGeo, mats.riceSack, true, true);
            sack.position.set(px + sx * 0.54, 0.82 + layer * 0.36, pz + sz * 0.42);
            sack.rotation.y = (layer % 2) * 0.12;
            warehouseGroup.add(sack);
          }
        }
      }
    }
  }

  const whInteriorLight = new THREE.PointLight(0xffd28e, 0, 22, 1.5);
  whInteriorLight.position.set(whX, 4.4, whZ);
  warehouseGroup.add(whInteriorLight);
  nightPointLights.push(whInteriorLight);

  const whRoofGroup = new THREE.Group();
  whRoofGroup.position.set(whX, 0.45 + whWallH, whZ);
  const gableInfill = addShadowMesh(trackGeo(createGablePrismGeometry(whW, whRidgeH, whD - 0.1)), mats.warehouseWall);
  whRoofGroup.add(gableInfill);

  const slopeLen = Math.hypot(whW / 2 + 0.55, whRidgeH);
  const slopeAngle = Math.atan2(whRidgeH, whW / 2 + 0.55);
  const roofPanelGeo = trackGeo(new THREE.BoxGeometry(slopeLen, 0.16, whD + 0.9));

  const leftSlope = addShadowMesh(roofPanelGeo, mats.warehouseRoof);
  leftSlope.position.set(-(whW / 2 + 0.55) / 2, whRidgeH / 2 + 0.08, 0);
  leftSlope.rotation.z = slopeAngle;
  const rightSlope = addShadowMesh(roofPanelGeo, mats.warehouseRoof);
  rightSlope.position.set((whW / 2 + 0.55) / 2, whRidgeH / 2 + 0.08, 0);
  rightSlope.rotation.z = -slopeAngle;
  whRoofGroup.add(leftSlope, rightSlope);

  const ridgeCap = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.45, 0.18, whD + 0.95)), mats.warehouseBlueTrim);
  ridgeCap.position.set(0, whRidgeH + 0.14, 0);
  whRoofGroup.add(ridgeCap);

  const eaveTrimGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.26, whD + 0.95));
  const leftEave = addShadowMesh(eaveTrimGeo, mats.warehouseBlueTrim);
  leftEave.position.set(-whW / 2 - 0.52, -0.02, 0);
  const rightEave = addShadowMesh(eaveTrimGeo, mats.warehouseBlueTrim);
  rightEave.position.set(whW / 2 + 0.52, -0.02, 0);
  whRoofGroup.add(leftEave, rightEave);

  for (const rz of [-(whD / 2 + 0.45), whD / 2 + 0.45]) {
    const rakeL = addShadowMesh(trackGeo(new THREE.BoxGeometry(slopeLen + 0.1, 0.22, 0.12)), mats.warehouseBlueTrim);
    rakeL.position.set(-(whW / 2 + 0.55) / 2, whRidgeH / 2 + 0.08, rz);
    rakeL.rotation.z = slopeAngle;
    const rakeR = addShadowMesh(trackGeo(new THREE.BoxGeometry(slopeLen + 0.1, 0.22, 0.12)), mats.warehouseBlueTrim);
    rakeR.position.set((whW / 2 + 0.55) / 2, whRidgeH / 2 + 0.08, rz);
    rakeR.rotation.z = -slopeAngle;
    whRoofGroup.add(rakeL, rakeR);
  }

  warehouseGroup.add(whRoofGroup);
  roofLiftGroups.push({ group: whRoofGroup, baseY: 0.45 + whWallH, liftAmount: 5.5 });

  // Front-Left Vestibule
  const vestX = -13.6;
  const vestZ = -2.2;
  const vestW = 7.4;
  const vestD = 3.8;
  const vestH = 3.2;

  const vestPlinth = addShadowMesh(trackGeo(new THREE.BoxGeometry(vestW + 0.6, 0.45, vestD + 0.5)), mats.concreteDark);
  vestPlinth.position.set(vestX, 0.225, vestZ);
  const vestHazardFront = addShadowMesh(trackGeo(new THREE.BoxGeometry(vestW + 0.68, 0.26, 0.14)), mats.hazardBumper);
  vestHazardFront.position.set(vestX, 0.22, vestZ + vestD / 2 + 0.26);
  const vestHazardLeft = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.14, 0.26, vestD + 0.58)), mats.hazardBumper);
  vestHazardLeft.position.set(vestX - vestW / 2 - 0.3, 0.22, vestZ);
  const vestBody = addShadowMesh(trackGeo(new THREE.BoxGeometry(vestW, vestH, vestD)), mats.warehouseWall);
  vestBody.position.set(vestX, 0.45 + vestH / 2, vestZ);
  const vestWinFrame = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.95, 0.85, 0.12)), mats.windowFrame);
  vestWinFrame.position.set(vestX, 1.85, vestZ + vestD / 2 + 0.04);
  const vestWinGlass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.75, 0.65, 0.14)), mats.windowGlass);
  vestWinGlass.position.set(vestX, 1.85, vestZ + vestD / 2 + 0.05);
  warehouseGroup.add(vestPlinth, vestHazardFront, vestHazardLeft, vestBody, vestWinFrame, vestWinGlass);

  const vestRoofGroup = new THREE.Group();
  vestRoofGroup.position.set(vestX, 0.45 + vestH, vestZ);
  const vRidgeH = 1.25;
  const vSlopeLen = Math.hypot(vestW / 2 + 0.4, vRidgeH);
  const vSlopeAng = Math.atan2(vRidgeH, vestW / 2 + 0.4);
  const vGable = addShadowMesh(trackGeo(createGablePrismGeometry(vestW, vRidgeH, vestD)), mats.warehouseWall);
  const vLeft = addShadowMesh(trackGeo(new THREE.BoxGeometry(vSlopeLen, 0.12, vestD + 0.6)), mats.warehouseRoof);
  vLeft.position.set(-(vestW / 2 + 0.4) / 2, vRidgeH / 2 + 0.05, 0);
  vLeft.rotation.z = vSlopeAng;
  const vRight = addShadowMesh(trackGeo(new THREE.BoxGeometry(vSlopeLen, 0.12, vestD + 0.6)), mats.warehouseRoof);
  vRight.position.set((vestW / 2 + 0.4) / 2, vRidgeH / 2 + 0.05, 0);
  vRight.rotation.z = -vSlopeAng;
  const vBlueEdge = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.24, 0.14, vestD + 0.65)), mats.warehouseBlueTrim);
  vBlueEdge.position.set(0, vRidgeH + 0.09, 0);
  vestRoofGroup.add(vGable, vLeft, vRight, vBlueEdge);
  warehouseGroup.add(vestRoofGroup);
  roofLiftGroups.push({ group: vestRoofGroup, baseY: 0.45 + vestH, liftAmount: 4.5 });

  // Front-Right Loading Porch
  const fBayX = -6.2;
  const fBayZ = -2.4;
  const fBayDeck = addShadowMesh(trackGeo(new THREE.BoxGeometry(6.8, 0.45, 3.6)), mats.concreteDark);
  fBayDeck.position.set(fBayX, 0.225, fBayZ);
  const fBayHaz = addShadowMesh(trackGeo(new THREE.BoxGeometry(6.85, 0.24, 0.12)), mats.hazardBumper);
  fBayHaz.position.set(fBayX, 0.22, fBayZ + 1.82);
  const fCanopy = addShadowMesh(trackGeo(new THREE.BoxGeometry(6.8, 0.14, 3.6)), mats.warehouseRoof);
  fCanopy.position.set(fBayX, 3.9, fBayZ);
  fCanopy.rotation.x = 0.14;
  warehouseGroup.add(fBayDeck, fBayHaz, fCanopy);

  const fDoorH = 3.1;
  const fDoorMesh = addShadowMesh(trackGeo(new THREE.BoxGeometry(2.9, fDoorH, 0.14)), mats.rollShutter);
  fDoorMesh.position.set(-6.4, 0.45 + fDoorH / 2, southWallZ + 0.04);
  warehouseGroup.add(fDoorMesh);
  rollDoors.push({
    mesh: fDoorMesh,
    closedY: 0.45 + fDoorH / 2,
    openY: 0.45 + fDoorH - 0.18,
    closedScaleY: 1,
  });

  const pedDoor = addShadowMesh(trackGeo(new THREE.BoxGeometry(1.0, 2.2, 0.12)), mats.darkWoodDoor);
  pedDoor.position.set(-8.7, 0.45 + 1.1, southWallZ + 0.04);
  warehouseGroup.add(pedDoor);

  // East Loading Docks
  for (const dockZ of [-16.1, -8.15]) {
    const dockX = -1.6;
    const dockPlat = addShadowMesh(trackGeo(new THREE.BoxGeometry(2.5, 0.65, 5.2)), mats.concreteDark);
    dockPlat.position.set(dockX, 0.325, dockZ);
    const dockHaz = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.12, 0.28, 5.25)), mats.hazardBumper);
    dockHaz.position.set(dockX + 1.26, 0.45, dockZ);
    warehouseGroup.add(dockPlat, dockHaz);

    for (let st = 0; st < 3; st++) {
      const step = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.95, 0.22, 0.38)), mats.concreteCurb);
      step.position.set(dockX + 0.65, 0.11 + st * 0.2, dockZ + 2.8 + (2 - st) * 0.36);
      warehouseGroup.add(step);
    }

    const dockCanopy = addShadowMesh(trackGeo(new THREE.BoxGeometry(2.7, 0.14, 5.4)), mats.warehouseRoof);
    dockCanopy.position.set(dockX, 4.35, dockZ);
    dockCanopy.rotation.z = -0.16;
    warehouseGroup.add(dockCanopy);

    for (const cz of [dockZ - 2.3, dockZ + 2.3]) {
      const col = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.18, 3.6, 0.18)), mats.warehouseBlueTrim);
      col.position.set(dockX + 1.1, 2.4, cz);
      warehouseGroup.add(col);
    }

    const eDoorH = 3.1;
    const eDoor = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.14, eDoorH, 3.2)), mats.rollShutter);
    eDoor.position.set(eastWallX + 0.04, 0.65 + eDoorH / 2, dockZ);
    warehouseGroup.add(eDoor);
    rollDoors.push({
      mesh: eDoor,
      closedY: 0.65 + eDoorH / 2,
      openY: 0.65 + eDoorH - 0.18,
      closedScaleY: 1,
    });
  }

  tagZone(warehouseGroup, 'warehouse');
  interactiveTargets.push(warehouseGroup);
  group.add(warehouseGroup);

  // 5. Three Residential / Office Houses
  const buildHouse = (
    zoneId: KompleksZoneId,
    cx: number,
    cz: number,
    w: number,
    d: number,
    wallH: number,
  ) => {
    const houseGroup = new THREE.Group();
    const islandW = w + 3.2;
    const islandD = d + 3.0;
    const curbBox = addShadowMesh(
      trackGeo(new THREE.BoxGeometry(islandW + 0.35, 0.08, islandD + 0.35)),
      mats.concreteCurb,
      false,
      true,
    );
    curbBox.position.set(cx, 0.06, cz);
    const islandLawn = addShadowMesh(
      trackGeo(new THREE.BoxGeometry(islandW, 0.09, islandD)),
      mats.lawn,
      false,
      true,
    );
    islandLawn.position.set(cx, 0.07, cz);
    houseGroup.add(curbBox, islandLawn);

    const hPlinth = addShadowMesh(trackGeo(new THREE.BoxGeometry(w + 0.3, 0.32, d + 0.3)), mats.concreteDark);
    hPlinth.position.set(cx, 0.22, cz);
    const hBody = addShadowMesh(trackGeo(new THREE.BoxGeometry(w, wallH, d)), mats.houseWall);
    hBody.position.set(cx, 0.38 + wallH / 2, cz);
    const hInterior = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(w - 0.6, 0.1, d - 0.6)),
      mats.houseFloor,
    );
    hInterior.position.set(cx, 0.42, cz);
    houseGroup.add(hPlinth, hBody, hInterior);

    const porchZ = cz + d / 2 + 0.55;
    const porchFloor = addShadowMesh(trackGeo(new THREE.BoxGeometry(3.0, 0.32, 1.3)), mats.concreteCurb);
    porchFloor.position.set(cx, 0.22, porchZ);
    const porchStep = addShadowMesh(trackGeo(new THREE.BoxGeometry(2.6, 0.16, 0.6)), mats.concreteCurb);
    porchStep.position.set(cx, 0.12, porchZ + 0.82);
    const porchCanopy = addShadowMesh(trackGeo(new THREE.BoxGeometry(3.2, 0.22, 1.45)), mats.houseFascia);
    porchCanopy.position.set(cx, 0.38 + wallH - 0.35, porchZ);
    houseGroup.add(porchFloor, porchStep, porchCanopy);

    for (const colOffset of [-1.25, 1.25]) {
      const pCol = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.24, wallH - 0.45, 0.24)), mats.houseFascia);
      pCol.position.set(cx + colOffset, 0.38 + (wallH - 0.45) / 2, porchZ + 0.45);
      houseGroup.add(pCol);
    }

    const frontDoor = addShadowMesh(trackGeo(new THREE.BoxGeometry(1.5, 2.0, 0.12)), mats.darkWoodDoor);
    frontDoor.position.set(cx, 0.38 + 1.0, cz + d / 2 + 0.02);
    houseGroup.add(frontDoor);

    for (const wx of [-w * 0.3, w * 0.3]) {
      const wFrame = addShadowMesh(trackGeo(new THREE.BoxGeometry(1.45, 1.15, 0.1)), mats.windowFrame);
      wFrame.position.set(cx + wx, 0.38 + 1.35, cz + d / 2 + 0.02);
      const wGlass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.25, 0.95, 0.12)), mats.windowGlass);
      wGlass.position.set(cx + wx, 0.38 + 1.35, cz + d / 2 + 0.03);
      const mullion = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.98, 0.13)), mats.windowFrame);
      mullion.position.set(cx + wx, 0.38 + 1.35, cz + d / 2 + 0.03);
      houseGroup.add(wFrame, wGlass, mullion);
    }

    const sideWFrame = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.1, 1.1, 1.5)), mats.windowFrame);
    sideWFrame.position.set(cx - w / 2 - 0.02, 0.38 + 1.35, cz);
    const sideWGlass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.12, 0.9, 1.3)), mats.windowGlass);
    sideWGlass.position.set(cx - w / 2 - 0.03, 0.38 + 1.35, cz);
    houseGroup.add(sideWFrame, sideWGlass);

    const hRoofGroup = new THREE.Group();
    hRoofGroup.position.set(cx, 0.38 + wallH, cz);
    const fasciaBox = addShadowMesh(trackGeo(new THREE.BoxGeometry(w + 1.12, 0.16, d + 1.12)), mats.houseFascia);
    fasciaBox.position.y = 0.02;
    const hipMesh = addShadowMesh(trackGeo(createHippedRoofGeometry(w, d, 2.25, 0.58)), mats.houseRoof);
    hipMesh.position.y = 0.08;
    const ridgeLen = Math.max(0.8, Math.abs(w - d) + 1.25);
    const ridgeBar = addShadowMesh(
      trackGeo(new THREE.BoxGeometry(w >= d ? ridgeLen : 0.22, 0.16, w >= d ? 0.22 : ridgeLen)),
      mats.houseRoof,
    );
    ridgeBar.position.y = 2.34;
    hRoofGroup.add(fasciaBox, hipMesh, ridgeBar);

    houseGroup.add(hRoofGroup);
    roofLiftGroups.push({ group: hRoofGroup, baseY: 0.38 + wallH, liftAmount: 3.4 });

    const porchLight = new THREE.PointLight(0xffcb7d, 0, 10, 1.8);
    porchLight.position.set(cx, 0.38 + wallH - 0.55, porchZ + 0.1);
    houseGroup.add(porchLight);
    nightPointLights.push(porchLight);

    tagZone(houseGroup, zoneId);
    interactiveTargets.push(houseGroup);
    group.add(houseGroup);
  };

  buildHouse('house_north', 13.6, -16.4, 7.6, 5.2, 2.55);
  buildHouse('house_mid', 13.6, 4.8, 8.2, 5.6, 2.7);
  buildHouse('house_south', 13.6, 16.4, 8.0, 5.4, 2.65);

  // 6. Blue-Roofed Utility Pavilion / Weighbridge
  const pavGroup = new THREE.Group();
  const pavX = 15.2;
  const pavZ = -4.8;

  const pavCurb = addShadowMesh(trackGeo(new THREE.BoxGeometry(6.6, 0.08, 6.2)), mats.concreteCurb, false, true);
  pavCurb.position.set(pavX - 0.5, 0.06, pavZ);
  const pavLawn = addShadowMesh(trackGeo(new THREE.BoxGeometry(6.2, 0.09, 5.8)), mats.lawn, false, true);
  pavLawn.position.set(pavX - 0.5, 0.07, pavZ);
  const pavPad = addShadowMesh(trackGeo(new THREE.BoxGeometry(4.4, 0.22, 4.2)), mats.concreteDark);
  pavPad.position.set(pavX, 0.18, pavZ);
  pavGroup.add(pavCurb, pavLawn, pavPad);

  for (const [px, pz] of [
    [-1.85, -1.75],
    [1.85, -1.75],
    [-1.85, 1.75],
    [1.85, 1.75],
  ]) {
    const post = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.24, 2.5, 0.24)), mats.pavilionBeam);
    post.position.set(pavX + px, 0.29 + 1.25, pavZ + pz);
    pavGroup.add(post);
  }
  const pavBackWall = addShadowMesh(trackGeo(new THREE.BoxGeometry(1.5, 2.4, 3.5)), mats.houseWall);
  pavBackWall.position.set(pavX + 1.1, 0.29 + 1.2, pavZ);
  const pavDoor = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.1, 1.9, 0.9)), mats.darkWoodDoor);
  pavDoor.position.set(pavX + 0.34, 0.29 + 0.95, pavZ);
  pavGroup.add(pavBackWall, pavDoor);

  const pavRoofGroup = new THREE.Group();
  pavRoofGroup.position.set(pavX, 2.79, pavZ);
  const pRidgeH = 0.85;
  const pSlopeLen = Math.hypot(2.5, pRidgeH);
  const pSlopeAng = Math.atan2(pRidgeH, 2.5);
  const pLeft = addShadowMesh(trackGeo(new THREE.BoxGeometry(pSlopeLen, 0.12, 4.9)), mats.pavilionRoof);
  pLeft.position.set(-1.25, pRidgeH / 2, 0);
  pLeft.rotation.z = pSlopeAng;
  const pRight = addShadowMesh(trackGeo(new THREE.BoxGeometry(pSlopeLen, 0.12, 4.9)), mats.pavilionRoof);
  pRight.position.set(1.25, pRidgeH / 2, 0);
  pRight.rotation.z = -pSlopeAng;
  pavRoofGroup.add(pLeft, pRight);
  pavGroup.add(pavRoofGroup);
  roofLiftGroups.push({ group: pavRoofGroup, baseY: 2.79, liftAmount: 2.8 });

  const scalePlate = addShadowMesh(trackGeo(new THREE.BoxGeometry(3.2, 0.06, 6.2)), mats.drainGrate, false, true);
  scalePlate.position.set(9.2, 0.085, pavZ);
  pavGroup.add(scalePlate);

  const pavLight = new THREE.PointLight(0xffe19c, 0, 11, 1.8);
  pavLight.position.set(pavX - 0.5, 2.6, pavZ);
  pavGroup.add(pavLight);
  nightPointLights.push(pavLight);

  tagZone(pavGroup, 'pavilion');
  interactiveTargets.push(pavGroup);
  group.add(pavGroup);

  // 7. Full-Masonry Perimeter Wall, White Pillars, Black Left-Gate Wall Bay & Animated Gate
  const fenceGroup = new THREE.Group();
  const fBound = 22.9;
  const gateMinX = -0.9;
  const gateMaxX = 5.4;

  const pillarGeo = trackGeo(new THREE.BoxGeometry(0.46, 2.05, 0.46));
  const pillarCapGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.12, 0.56));
  const lampHeadGeo = trackGeo(new THREE.BoxGeometry(0.26, 0.24, 0.26));

  const addPillar = (x: number, z: number, taller = false) => {
    const h = taller ? 2.55 : 2.05;
    const p = addShadowMesh(
      taller ? trackGeo(new THREE.BoxGeometry(0.62, h, 0.62)) : pillarGeo,
      mats.plinthWhite,
    );
    p.position.set(x, h / 2, z);
    const cap = addShadowMesh(
      taller ? trackGeo(new THREE.BoxGeometry(0.74, 0.14, 0.74)) : pillarCapGeo,
      mats.concreteCurb,
    );
    cap.position.set(x, h + 0.06, z);
    fenceGroup.add(p, cap);

    if (taller) {
      const lamp = new THREE.Mesh(lampHeadGeo, mats.lampBulb);
      lamp.position.set(x, h + 0.24, z);
      fenceGroup.add(lamp);
      const glight = new THREE.PointLight(0xffcf78, 0, 14, 1.7);
      glight.position.set(x, h + 0.45, z);
      fenceGroup.add(glight);
      nightPointLights.push(glight);
    }
  };

  const addFenceSpan = (x1: number, z1: number, x2: number, z2: number, isBlack = false) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz);
    const cx = (x1 + x2) / 2;
    const cz = (z1 + z2) / 2;

    const wall = addShadowMesh(
      trackGeo(new THREE.BoxGeometry(0.28, 1.82, len)),
      isBlack ? mats.blackFenceWall : mats.plinthWhite,
    );
    wall.position.set(cx, 0.91, cz);
    wall.rotation.y = angle;
    fenceGroup.add(wall);

    const coping = addShadowMesh(
      trackGeo(new THREE.BoxGeometry(0.34, 0.08, len)),
      isBlack ? mats.blackFenceWall : mats.concreteCurb,
    );
    coping.position.set(cx, 1.86, cz);
    coping.rotation.y = angle;
    fenceGroup.add(coping);
  };

  const segmentsPerSide = 10;
  for (let i = 0; i <= segmentsPerSide; i++) {
    const pos = -fBound + (i / segmentsPerSide) * (fBound * 2);
    addPillar(pos, -fBound);
    if (i > 0 && i < segmentsPerSide) {
      addPillar(-fBound, pos);
      addPillar(fBound, pos);
    }
    if (i < segmentsPerSide) {
      const nextPos = -fBound + ((i + 1) / segmentsPerSide) * (fBound * 2);
      addFenceSpan(pos, -fBound, nextPos, -fBound);
      addFenceSpan(-fBound, pos, -fBound, nextPos);
      addFenceSpan(fBound, pos, fBound, nextPos);
    }
  }

  const leftSpans = 5;
  for (let i = 0; i <= leftSpans; i++) {
    const x = -fBound + (i / leftSpans) * (gateMinX - -fBound);
    addPillar(x, fBound, i === leftSpans);
    if (i < leftSpans) {
      const nx = -fBound + ((i + 1) / leftSpans) * (gateMinX - -fBound);
      addFenceSpan(x, fBound, nx, fBound, i === leftSpans - 1);
    }
  }

  const rightSpans = 4;
  for (let i = 0; i <= rightSpans; i++) {
    const x = gateMaxX + (i / rightSpans) * (fBound - gateMaxX);
    addPillar(x, fBound, i === 0);
    if (i < rightSpans) {
      const nx = gateMaxX + ((i + 1) / rightSpans) * (fBound - gateMaxX);
      addFenceSpan(x, fBound, nx, fBound);
    }
  }

  const leftHedge = addShadowMesh(trackGeo(new THREE.BoxGeometry(20.6, 0.72, 0.95)), mats.hedgeFoliage);
  leftHedge.position.set(-12.0, 0.36, fBound + 1.05);
  const rightHedge = addShadowMesh(trackGeo(new THREE.BoxGeometry(16.4, 0.72, 0.95)), mats.hedgeFoliage);
  rightHedge.position.set(14.3, 0.36, fBound + 1.05);
  fenceGroup.add(leftHedge, rightHedge);

  const gateGroup = new THREE.Group();
  const leafW = (gateMaxX - gateMinX) / 2 - 0.18;
  const buildGateLeaf = (dir: number) => {
    const leaf = new THREE.Group();
    const frameTop = addShadowMesh(trackGeo(new THREE.BoxGeometry(leafW, 0.08, 0.08)), mats.wroughtIron);
    frameTop.position.set(dir * (leafW / 2), 1.95, 0);
    const frameBot = addShadowMesh(trackGeo(new THREE.BoxGeometry(leafW, 0.1, 0.08)), mats.wroughtIron);
    frameBot.position.set(dir * (leafW / 2), 0.25, 0);
    const frameMid = addShadowMesh(trackGeo(new THREE.BoxGeometry(leafW, 0.06, 0.06)), mats.wroughtIron);
    frameMid.position.set(dir * (leafW / 2), 1.1, 0);
    leaf.add(frameTop, frameBot, frameMid);

    const bars = 10;
    for (let b = 0; b <= bars; b++) {
      const bar = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.05, 1.85, 0.05)), mats.wroughtIron);
      bar.position.set(dir * (0.08 + (b / bars) * (leafW - 0.16)), 1.12, 0);
      leaf.add(bar);
    }
    return leaf;
  };

  const leftGatePivot = new THREE.Group();
  leftGatePivot.position.set(gateMinX + 0.16, 0, fBound);
  leftGatePivot.add(buildGateLeaf(1));

  const rightGatePivot = new THREE.Group();
  rightGatePivot.position.set(gateMaxX - 0.16, 0, fBound);
  rightGatePivot.add(buildGateLeaf(-1));

  gateGroup.add(leftGatePivot, rightGatePivot);
  tagZone(gateGroup, 'main_gate');
  interactiveTargets.push(gateGroup);
  fenceGroup.add(gateGroup);
  group.add(fenceGroup);

  // 8. Instanced Procedural Trees & Shrubs
  const treeCoords: [number, number, number][] = [
    [-20.6, -20.5, 1.05],
    [-20.8, -16.8, 0.95],
    [-20.6, -12.6, 1.12],
    [-20.9, -8.4, 0.98],
    [-20.7, -4.0, 1.08],
    [-20.9, 0.5, 0.96],
    [-20.7, 5.2, 1.1],
    [-20.8, 9.8, 1.0],
    [-20.7, 14.5, 1.04],
    [-20.6, 19.6, 1.15],
    [-16.4, 20.2, 1.02],
    [-12.2, 20.4, 0.92],
    [-8.0, 20.0, 1.08],
    [-4.0, 20.3, 0.96],
    [-16.8, -21.2, 0.94],
    [-12.4, -21.1, 1.05],
    [-8.0, -21.3, 0.98],
    [-3.5, -21.1, 1.04],
    [1.8, -21.2, 0.9],
    [6.5, -21.0, 1.06],
    [11.2, -21.2, 0.95],
    [16.0, -21.0, 1.08],
    [20.4, -20.8, 1.12],
    [20.5, -16.5, 1.02],
    [20.6, -12.2, 0.96],
    [20.4, -7.8, 1.05],
    [20.6, -2.5, 0.94],
    [20.4, 2.2, 1.08],
    [20.6, 7.2, 0.98],
    [20.5, 12.2, 1.04],
    [20.5, 17.6, 1.1],
    [11.2, -10.4, 0.95],
    [10.8, -5.2, 0.88],
    [9.2, 0.5, 0.92],
    [12.8, 0.2, 0.86],
    [17.6, 0.4, 0.98],
    [9.4, 19.8, 0.95],
    [19.2, 20.0, 1.02],
  ];

  const treeCount = treeCoords.length;
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.24, 1.65, 7));
  trunkGeo.translate(0, 0.82, 0);
  const canopyGeo = trackGeo(new THREE.IcosahedronGeometry(0.95, 1));

  const trunkInst = new THREE.InstancedMesh(trunkGeo, mats.treeTrunk, treeCount);
  trunkInst.castShadow = true;
  trunkInst.receiveShadow = true;

  const puffsPerTree = 4;
  const canopyInst = new THREE.InstancedMesh(canopyGeo, mats.treeCanopy, treeCount * puffsPerTree);
  canopyInst.castShadow = true;
  canopyInst.receiveShadow = true;
  canopyInst.frustumCulled = false;

  const treeData: TreeInstanceData[] = [];
  const paletteGreens = [0x4c7a28, 0x5c8c2c, 0x3e6922, 0x6e9c33, 0x487225];
  const colorTmp = new THREE.Color();
  const dummy = new THREE.Object3D();

  const puffOffsets: [number, number, number, number][] = [
    [0, 2.35, 0, 1.0],
    [0.42, 2.05, 0.28, 0.74],
    [-0.4, 2.1, 0.22, 0.72],
    [0.05, 2.12, -0.42, 0.76],
  ];

  for (let i = 0; i < treeCount; i++) {
    const [tx, tz, sc] = treeCoords[i];
    const rotY = (i * 1.618) % (Math.PI * 2);
    treeData.push({ basePos: new THREE.Vector3(tx, 0.04, tz), scale: sc, phase: i * 0.73, rotY });

    dummy.position.set(tx, 0.04, tz);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.setScalar(sc);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);

    for (let p = 0; p < puffsPerTree; p++) {
      const [ox, oy, oz, pScale] = puffOffsets[p];
      const cos = Math.cos(rotY);
      const sin = Math.sin(rotY);
      dummy.position.set(tx + (ox * cos - oz * sin) * sc, 0.04 + oy * sc, tz + (ox * sin + oz * cos) * sc);
      dummy.rotation.set(p * 0.5, rotY + p, 0);
      dummy.scale.set(sc * pScale, sc * pScale * 0.92, sc * pScale);
      dummy.updateMatrix();
      const idx = i * puffsPerTree + p;
      canopyInst.setMatrixAt(idx, dummy.matrix);
      colorTmp.setHex(paletteGreens[(i + p) % paletteGreens.length]);
      canopyInst.setColorAt(idx, colorTmp);
    }
  }
  trunkInst.instanceMatrix.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  canopyInst.instanceMatrix.needsUpdate = true;
  if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
  canopyInst.computeBoundingSphere();
  group.add(trunkInst, canopyInst);

  const shrubCoords: [number, number, number][] = [
    [9.4, -13.6, 0.48],
    [10.8, -13.6, 0.42],
    [16.4, -13.6, 0.45],
    [17.6, -13.6, 0.5],
    [9.1, 7.8, 0.52],
    [10.4, 7.8, 0.44],
    [16.8, 7.8, 0.46],
    [18.0, 7.8, 0.5],
    [9.2, 19.3, 0.48],
    [10.6, 19.3, 0.42],
    [16.6, 19.3, 0.44],
    [17.9, 19.3, 0.5],
    [12.2, -2.5, 0.46],
    [12.2, -6.9, 0.48],
    [-19.2, 19.2, 0.5],
    [-6.0, 19.8, 0.46],
  ];
  const shrubGeo = trackGeo(new THREE.DodecahedronGeometry(0.85, 1));
  const shrubInst = new THREE.InstancedMesh(shrubGeo, mats.shrubFoliage, shrubCoords.length);
  shrubInst.castShadow = true;
  shrubInst.receiveShadow = true;
  for (let i = 0; i < shrubCoords.length; i++) {
    const [sx, sz, ss] = shrubCoords[i];
    dummy.position.set(sx, 0.08 + ss * 0.45, sz);
    dummy.rotation.set(0, i * 0.9, 0);
    dummy.scale.set(ss, ss * 0.78, ss);
    dummy.updateMatrix();
    shrubInst.setMatrixAt(i, dummy.matrix);
    colorTmp.setHex(i % 2 === 0 ? 0x7ca632 : 0x628c27);
    shrubInst.setColorAt(i, colorTmp);
  }
  shrubInst.instanceMatrix.needsUpdate = true;
  if (shrubInst.instanceColor) shrubInst.instanceColor.needsUpdate = true;
  shrubInst.computeBoundingSphere();
  group.add(shrubInst);

  // 9. Delivery Rice Truck & Forklift
  const truckGroup = new THREE.Group();
  const truckWheels: THREE.Object3D[] = [];
  const truckShadow = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.2, 6.2)), mats.contactShadow);
  truckShadow.rotation.x = -Math.PI / 2;
  truckShadow.position.y = 0.03;
  truckGroup.add(truckShadow);

  const chassis = addShadowMesh(trackGeo(new THREE.BoxGeometry(1.7, 0.25, 4.9)), mats.wroughtIron);
  chassis.position.set(0, 0.52, 0);
  const cab = addShadowMesh(trackGeo(new THREE.BoxGeometry(1.85, 1.35, 1.5)), mats.truckCab);
  cab.position.set(0, 1.25, 1.65);
  const windshield = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.62, 0.62, 0.1)), mats.windowGlass);
  windshield.position.set(0, 1.48, 2.38);
  const grill = addShadowMesh(trackGeo(new THREE.BoxGeometry(1.3, 0.35, 0.08)), mats.chromeRim);
  grill.position.set(0, 0.92, 2.41);
  truckGroup.add(chassis, cab, windshield, grill);

  for (const hx of [-0.66, 0.66]) {
    const bulb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.16, 0.08)), mats.headlightBulb);
    bulb.position.set(hx, 0.88, 2.41);
    const spot = new THREE.SpotLight(0xfff1c4, 0, 18, Math.PI / 5, 0.55, 1.5);
    spot.position.set(hx, 0.9, 2.45);
    spot.target.position.set(hx, 0.2, 9.5);
    truckGroup.add(bulb, spot, spot.target);
    headlights.push(spot);
  }

  const bedFloor = addShadowMesh(trackGeo(new THREE.BoxGeometry(1.98, 0.18, 3.2)), mats.truckBody);
  bedFloor.position.set(0, 0.72, -0.82);
  const bedWallL = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.1, 0.95, 3.2)), mats.truckBody);
  bedWallL.position.set(-0.94, 1.28, -0.82);
  const bedWallR = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.1, 0.95, 3.2)), mats.truckBody);
  bedWallR.position.set(0.94, 1.28, -0.82);
  const bedWallF = addShadowMesh(trackGeo(new THREE.BoxGeometry(1.98, 0.95, 0.1)), mats.truckBody);
  bedWallF.position.set(0, 1.28, 0.73);
  const bedWallB = addShadowMesh(trackGeo(new THREE.BoxGeometry(1.98, 0.85, 0.1)), mats.truckBody);
  bedWallB.position.set(0, 1.23, -2.37);
  truckGroup.add(bedFloor, bedWallL, bedWallR, bedWallF, bedWallB);

  const cargoSackGeo = trackGeo(new THREE.BoxGeometry(0.75, 0.34, 0.58));
  for (let cz = 0; cz < 3; cz++) {
    for (let cx = -1; cx <= 1; cx += 2) {
      for (let cy = 0; cy < 2; cy++) {
        const cs = addShadowMesh(cargoSackGeo, mats.riceSack);
        cs.position.set(cx * 0.42, 0.98 + cy * 0.34, -0.15 - cz * 0.75);
        truckGroup.add(cs);
      }
    }
  }

  const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.4, 0.4, 0.28, 16));
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.3, 12));
  rimGeo.rotateZ(Math.PI / 2);
  for (const [wx, wz] of [
    [-0.92, 1.55],
    [0.92, 1.55],
    [-0.92, -1.45],
    [0.92, -1.45],
  ]) {
    const wPivot = new THREE.Group();
    wPivot.position.set(wx, 0.4, wz);
    wPivot.add(addShadowMesh(wheelGeo, mats.tireRubber), new THREE.Mesh(rimGeo, mats.chromeRim));
    truckGroup.add(wPivot);
    truckWheels.push(wPivot);
  }
  truckGroup.position.set(2.2, 0.07, 4.0);
  tagZone(truckGroup, 'truck');
  interactiveTargets.push(truckGroup);
  group.add(truckGroup);

  const forkliftGroup = new THREE.Group();
  const forkliftWheels: THREE.Object3D[] = [];
  const flBody = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.95, 0.72, 1.45)), mats.truckCab);
  flBody.position.set(0, 0.55, 0);
  const flRollCage = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.86, 0.85, 0.9)), mats.wroughtIron);
  flRollCage.position.set(0, 1.32, -0.12);
  const flMastL = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.1, 1.75, 0.12)), mats.wroughtIron);
  flMastL.position.set(-0.3, 1.08, 0.8);
  const flMastR = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.1, 1.75, 0.12)), mats.wroughtIron);
  flMastR.position.set(0.3, 1.08, 0.8);
  const flForkL = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.12, 0.06, 0.95)), mats.chromeRim);
  flForkL.position.set(-0.26, 0.25, 1.25);
  const flForkR = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.12, 0.06, 0.95)), mats.chromeRim);
  flForkR.position.set(0.26, 0.25, 1.25);
  const flPallet = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.95, 0.12, 0.9)), mats.woodPallet);
  flPallet.position.set(0, 0.34, 1.25);
  const flSack = addShadowMesh(trackGeo(new THREE.BoxGeometry(0.75, 0.36, 0.7)), mats.riceSack);
  flSack.position.set(0, 0.58, 1.25);
  forkliftGroup.add(flBody, flRollCage, flMastL, flMastR, flForkL, flForkR, flPallet, flSack);

  const flWheelGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.18, 12));
  flWheelGeo.rotateZ(Math.PI / 2);
  for (const [fx, fz] of [
    [-0.5, 0.48],
    [0.5, 0.48],
    [-0.5, -0.48],
    [0.5, -0.48],
  ]) {
    const fw = addShadowMesh(flWheelGeo, mats.tireRubber);
    fw.position.set(fx, 0.22, fz);
    forkliftGroup.add(fw);
    forkliftWheels.push(fw);
  }
  forkliftGroup.position.set(-4.6, 0.07, 0.5);
  forkliftGroup.rotation.y = -Math.PI / 2;
  tagZone(forkliftGroup, 'warehouse');
  group.add(forkliftGroup);

  // ============================================================================
  // INTERNAL ANIMATION STATE & LOOP
  // ============================================================================

  let targetGateOpen = initialGateOpen;
  let targetDoorsOpen = initialDoorsOpen;
  let targetRoofLift = 0;
  let targetPaddyVisible = initialPaddyVisible;
  let animationsEnabled = true;

  let gateAngle = initialGateOpen ? Math.PI * 0.48 : 0;
  let doorOpenAmt = initialDoorsOpen ? 1 : 0;
  let roofLiftAmt = 0;
  let paddyScale = initialPaddyVisible ? 1 : 0.001;

  leftGatePivot.rotation.y = gateAngle;
  rightGatePivot.rotation.y = -gateAngle;

  const _windDummy = new THREE.Object3D();
  const _cosCache = { c: 1, s: 0 };
  const truckCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(1.6, 0.07, 13.0),
      new THREE.Vector3(1.4, 0.07, 2.0),
      new THREE.Vector3(1.2, 0.07, -14.0),
      new THREE.Vector3(4.5, 0.07, -17.5),
      new THREE.Vector3(7.6, 0.07, -12.5),
      new THREE.Vector3(8.5, 0.07, -4.8),
      new THREE.Vector3(7.6, 0.07, 5.5),
      new THREE.Vector3(5.6, 0.07, 13.5),
    ],
    true,
    'catmullrom',
    0.4,
  );
  const _truckPos = new THREE.Vector3();
  const _truckLook = new THREE.Vector3();
  let truckProgress = 0.05;
  let forkliftTime = 0;

  function update(elapsedSeconds: number, deltaSeconds: number) {
    const dt = Math.min(Math.max(deltaSeconds, 0), 0.08);

    // Damped Gate
    gateAngle = THREE.MathUtils.damp(gateAngle, targetGateOpen ? Math.PI * 0.48 : 0, 6.5, dt);
    leftGatePivot.rotation.y = gateAngle;
    rightGatePivot.rotation.y = -gateAngle;

    // Damped Warehouse Roll-up Doors
    doorOpenAmt = THREE.MathUtils.damp(doorOpenAmt, targetDoorsOpen ? 1 : 0, 6.0, dt);
    for (const rd of rollDoors) {
      rd.mesh.scale.y = THREE.MathUtils.lerp(rd.closedScaleY, 0.08, doorOpenAmt);
      rd.mesh.position.y = THREE.MathUtils.lerp(rd.closedY, rd.openY, doorOpenAmt);
    }

    // Damped Roof Cutaway Lift
    roofLiftAmt = THREE.MathUtils.damp(roofLiftAmt, targetRoofLift, 5.5, dt);
    for (const rl of roofLiftGroups) {
      rl.group.position.y = rl.baseY + roofLiftAmt * rl.liftAmount;
    }

    // Damped Paddy Drying Scale
    paddyScale = THREE.MathUtils.damp(paddyScale, targetPaddyVisible ? 1 : 0.001, 7.0, dt);
    paddyGroup.scale.y = paddyScale;
    paddyGroup.visible = paddyScale > 0.02;

    if (!animationsEnabled) return;

    // Wind Sway on Instanced Trees
    for (let i = 0; i < treeCount; i++) {
      const td = treeData[i];
      const swayX = Math.sin(elapsedSeconds * 1.35 + td.phase) * 0.035;
      const swayZ = Math.cos(elapsedSeconds * 1.1 + td.phase * 1.3) * 0.03;
      _cosCache.c = Math.cos(td.rotY);
      _cosCache.s = Math.sin(td.rotY);

      for (let p = 0; p < puffsPerTree; p++) {
        const [ox, oy, oz, pScale] = puffOffsets[p];
        const wx = td.basePos.x + (ox * _cosCache.c - oz * _cosCache.s) * td.scale + swayX * oy;
        const wz = td.basePos.z + (ox * _cosCache.s + oz * _cosCache.c) * td.scale + swayZ * oy;
        _windDummy.position.set(wx, td.basePos.y + oy * td.scale, wz);
        _windDummy.rotation.set(p * 0.5 + swayZ * 0.5, td.rotY + p, swayX * 0.5);
        _windDummy.scale.set(td.scale * pScale, td.scale * pScale * 0.92, td.scale * pScale);
        _windDummy.updateMatrix();
        canopyInst.setMatrixAt(i * puffsPerTree + p, _windDummy.matrix);
      }
    }
    canopyInst.instanceMatrix.needsUpdate = true;

    // Truck & Forklift Motion
    truckProgress = (truckProgress + dt * 0.032) % 1;
    truckCurve.getPointAt(truckProgress, _truckPos);
    truckCurve.getPointAt((truckProgress + 0.01) % 1, _truckLook);
    truckGroup.position.copy(_truckPos);
    truckGroup.lookAt(_truckLook);
    for (const w of truckWheels) {
      w.rotation.x += dt * 4.5;
    }

    forkliftTime += dt * 0.85;
    const fx = -5.5 + Math.sin(forkliftTime) * 2.4;
    const prevFx = -5.5 + Math.sin(forkliftTime - dt * 0.85) * 2.4;
    const dir = fx >= prevFx ? 1 : -1;
    forkliftGroup.position.x = fx;
    forkliftGroup.position.z = 0.35;
    forkliftGroup.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    for (const fw of forkliftWheels) {
      fw.rotation.x += dt * 5.0 * dir;
    }
  }

  return {
    group,
    interactiveTargets,
    update,
    setDoorsOpen: (open: boolean) => {
      targetDoorsOpen = open;
    },
    setGateOpen: (open: boolean) => {
      targetGateOpen = open;
    },
    setRoofLift: (amount: number) => {
      targetRoofLift = THREE.MathUtils.clamp(amount, 0, 1);
    },
    setPaddyVisible: (visible: boolean) => {
      targetPaddyVisible = visible;
    },
    setAnimationsEnabled: (enabled: boolean) => {
      animationsEnabled = enabled;
    },
    setNightFactor: (factor: number) => {
      const nf = THREE.MathUtils.clamp(factor, 0, 1);
      mats.windowGlass.emissiveIntensity = nf * 1.4;
      mats.lampBulb.emissiveIntensity = 0.15 + nf * 2.2;
      mats.headlightBulb.emissiveIntensity = 0.2 + nf * 2.4;
      for (const pl of nightPointLights) {
        pl.intensity = nf * 3.8;
      }
      for (const hl of headlights) {
        hl.intensity = nf * 7.5;
      }
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      mats.dispose();
      textures.dispose();
    },
  };
}
