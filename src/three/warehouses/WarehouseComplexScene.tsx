import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  DoorClosed,
  DoorOpen,
  Fence,
  Layers,
  MapPin,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Ruler,
  Sun,
  Warehouse,
  Wheat,
} from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { KonaweBuildingLandmark } from '../../data/konaweLandmarks';
import {
  createCartoonGrassTexture,
  createCartoonSkyTexture,
  createCartoonToonGradient,
  detectSoftwareGl,
} from '../cartoonEnvironment';
import type { Kompleks3DInstance, KompleksZoneId } from './gudang_srg_pemda';
import {
  formatMeters,
  getWarehousePlotAreaM2,
  type WarehouseSceneDefinition,
} from './warehouseComplexRegistry';

interface WarehouseComplexSceneProps {
  landmark: KonaweBuildingLandmark;
  definition: WarehouseSceneDefinition;
  onBackToMap: () => void;
}

interface ComplexFitInfo {
  widthM: number;
  depthM: number;
  scale: number;
}

const PLOT_TOP_Y = 0.12;

const ZONE_META: Record<KompleksZoneId, { title: string; description: string }> = {
  warehouse: {
    title: 'Gudang Utama',
    description: 'Gudang penyimpanan gabah/beras dengan pintu gulung dan dermaga bongkar muat.',
  },
  drying_court: {
    title: 'Lantai Jemur Padi',
    description: 'Hamparan gabah di atas lantai jemur beton di dalam kompleks.',
  },
  pavilion: {
    title: 'Paviliun Timbang',
    description: 'Pos penimbangan, pengawasan muatan, dan operasional kendaraan.',
  },
  house_north: {
    title: 'Rumah Dinas Utara',
    description: 'Rumah/ruang operasional di sisi timur kompleks.',
  },
  house_mid: {
    title: 'Rumah Dinas Tengah',
    description: 'Rumah/ruang operasional di sisi timur kompleks.',
  },
  house_south: {
    title: 'Rumah Dinas Selatan',
    description: 'Rumah/ruang operasional di sisi timur kompleks.',
  },
  main_gate: {
    title: 'Gerbang Utama',
    description: 'Jalur keluar-masuk truk dan kendaraan operasional kompleks.',
  },
  truck: {
    title: 'Truk Pengangkut',
    description: 'Truk pengangkut beras yang berkeliling area kompleks.',
  },
};

function createPaddyFieldTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#7f9f32';
  ctx.fillRect(0, 0, size, size);

  for (let row = 0; row < 16; row++) {
    ctx.fillStyle = row % 2 === 0 ? 'rgba(132, 204, 22, 0.55)' : 'rgba(77, 124, 15, 0.5)';
    ctx.fillRect(0, row * 16, size, 8);
  }
  ctx.strokeStyle = 'rgba(61, 84, 13, 0.55)';
  ctx.lineWidth = 3;
  for (let x = 0; x <= size; x += 42) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createRoadTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const width = 512;
  const height = 128;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, width, height);

  // Edge lines
  ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
  ctx.fillRect(0, 8, width, 4);
  ctx.fillRect(0, height - 12, width, 4);

  // Dashed centre line
  ctx.fillStyle = '#facc15';
  for (let x = 16; x < width; x += 96) {
    ctx.fillRect(x, height / 2 - 4, 48, 8);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(10, 1);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createSignTexture(
  maxAnisotropy: number,
  title: string,
  subtitle: string,
): THREE.CanvasTexture {
  const width = 1024;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#fffdf7';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 0, width, 26);
  ctx.fillStyle = '#0ea5e9';
  ctx.fillRect(0, height - 14, width, 14);

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, width - 12, height - 12);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 68px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(title, width / 2, height / 2 - 24, width - 90);
  ctx.fillStyle = '#475569';
  ctx.font = '700 30px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(subtitle, width / 2, height / 2 + 52, width - 90);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Dedicated 3D warehouse page. Each registered warehouse gets its own complex
 * fitted to the existing landmark footprint, plus inspection controls for the
 * doors, gate, roof cutaway, paddy court and night lighting.
 */
export const WarehouseComplexScene: React.FC<WarehouseComplexSceneProps> = ({
  landmark,
  definition,
  onBackToMap,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<Kompleks3DInstance | null>(null);
  const resetCameraRef = useRef<(() => void) | null>(null);
  const nightTargetRef = useRef(0);

  const [ready, setReady] = useState(false);
  const [doorsOpen, setDoorsOpen] = useState(false);
  const [gateOpen, setGateOpen] = useState(true);
  const [roofLift, setRoofLift] = useState(false);
  const [paddyVisible, setPaddyVisible] = useState(true);
  const [nightMode, setNightMode] = useState(false);
  const [animationsEnabled, setAnimationsEnabled] = useState(true);
  const [fitInfo, setFitInfo] = useState<ComplexFitInfo | null>(null);
  const [selectedZone, setSelectedZone] = useState<KompleksZoneId | null>(null);

  const plotAreaM2 = useMemo(() => getWarehousePlotAreaM2(definition.area), [definition.area]);
  const selectedZoneMeta = selectedZone ? ZONE_META[selectedZone] : null;

  // Keep the scene loop's night target in sync without rebuilding the scene.
  useEffect(() => {
    nightTargetRef.current = nightMode ? 1 : 0;
  }, [nightMode]);

  useEffect(() => {
    instanceRef.current?.setDoorsOpen(doorsOpen);
  }, [doorsOpen, ready]);

  useEffect(() => {
    instanceRef.current?.setGateOpen(gateOpen);
  }, [gateOpen, ready]);

  useEffect(() => {
    instanceRef.current?.setRoofLift(roofLift ? 1 : 0);
  }, [roofLift, ready]);

  useEffect(() => {
    instanceRef.current?.setPaddyVisible(paddyVisible);
  }, [paddyVisible, ready]);

  useEffect(() => {
    instanceRef.current?.setAnimationsEnabled(animationsEnabled);
  }, [animationsEnabled, ready]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const isSoftwareGl = detectSoftwareGl();
    const { widthM: plotW, depthM: plotD } = definition.area;
    const plotSpan = Math.max(plotW, plotD);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x38bdf8);
    scene.fog = new THREE.Fog(0x7dd3fc, 220, 480);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const defaultTarget = new THREE.Vector3(0, 4, 4);
    const defaultCameraPos = new THREE.Vector3(
      plotSpan * 0.56,
      plotSpan * 0.6,
      plotSpan * 0.84,
    );

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1200);
    camera.position.copy(defaultCameraPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(defaultTarget);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minDistance = 20;
    controls.maxDistance = plotSpan * 4;
    controls.panSpeed = 0.9;
    controls.rotateSpeed = 0.75;
    controls.update();

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    // ---------------------------------------------------------------------
    // Render-owned resources (disposed on unmount)
    // ---------------------------------------------------------------------
    const ownedGeometries: THREE.BufferGeometry[] = [];
    const ownedMaterials: THREE.Material[] = [];
    const ownedTextures: THREE.Texture[] = [];

    const trackGeo = <T extends THREE.BufferGeometry>(geometry: T): T => {
      ownedGeometries.push(geometry);
      return geometry;
    };
    const trackMat = <T extends THREE.Material>(material: T): T => {
      ownedMaterials.push(material);
      return material;
    };
    const trackTex = <T extends THREE.Texture>(texture: T): T => {
      ownedTextures.push(texture);
      return texture;
    };

    const toonGradient = trackTex(createCartoonToonGradient());

    // ---------------------------------------------------------------------
    // Sky + lighting
    // ---------------------------------------------------------------------
    const skyGeo = trackGeo(new THREE.SphereGeometry(560, 32, 20));
    const skyTex = trackTex(createCartoonSkyTexture(maxAniso));
    const skyMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: skyTex,
        side: THREE.BackSide,
        fog: false,
        depthWrite: false,
      }),
    );
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    scene.add(skyDome);

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
    scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x22c55e, 1.05);
    hemiLight.position.set(0, 120, 0);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfffbeb, 1.35);
    sunLight.position.set(plotW * 0.7, 120, plotD * 1.15);
    sunLight.target.position.set(0, 0, 0);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 20;
    sunLight.shadow.camera.far = 320;
    sunLight.shadow.camera.left = -plotSpan * 0.9;
    sunLight.shadow.camera.right = plotSpan * 0.9;
    sunLight.shadow.camera.top = plotSpan * 0.9;
    sunLight.shadow.camera.bottom = -plotSpan * 0.9;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.03;
    scene.add(sunLight, sunLight.target);

    const moonLight = new THREE.DirectionalLight(0x9db8ff, 0);
    moonLight.position.set(-plotW * 0.8, 140, -plotD * 0.9);
    scene.add(moonLight);

    // ---------------------------------------------------------------------
    // Ground, ledged plot and surrounding rice fields
    // ---------------------------------------------------------------------
    const grassTex = trackTex(createCartoonGrassTexture(maxAniso));
    grassTex.repeat.set(20, 20);
    const grassMat = trackMat(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        map: grassTex,
        gradientMap: toonGradient,
      }),
    );
    const terrainGeo = trackGeo(new THREE.PlaneGeometry(420, 420));
    terrainGeo.rotateX(-Math.PI / 2);
    const terrain = new THREE.Mesh(terrainGeo, grassMat);
    terrain.position.y = 0;
    terrain.receiveShadow = true;
    scene.add(terrain);

    const paddyTex = trackTex(createPaddyFieldTexture(maxAniso));
    const paddyMat = trackMat(
      new THREE.MeshToonMaterial({
        color: 0xffffff,
        map: paddyTex,
        gradientMap: toonGradient,
      }),
    );
    const paddyFields: [number, number, number, number, number][] = [
      [-112, 108, 96, 46, 0.06],
      [102, 118, 92, 50, -0.08],
      [-124, 8, 72, 64, -0.04],
      [128, -6, 80, 72, 0.04],
      [-68, -114, 118, 52, 0.09],
      [52, -132, 126, 50, -0.05],
    ];
    for (const [px, pz, pw, pd, rot] of paddyFields) {
      const geo = trackGeo(new THREE.PlaneGeometry(pw, pd));
      geo.rotateX(-Math.PI / 2);
      const field = new THREE.Mesh(geo, paddyMat);
      field.position.set(px, 0.02, pz);
      field.rotation.y = rot;
      field.receiveShadow = true;
      scene.add(field);
    }

    const plotSlabGeo = trackGeo(new THREE.BoxGeometry(plotW, PLOT_TOP_Y, plotD));
    const plotSlabMat = trackMat(
      new THREE.MeshToonMaterial({ color: 0xe9e2d0, gradientMap: toonGradient }),
    );
    const plotSlab = new THREE.Mesh(plotSlabGeo, plotSlabMat);
    plotSlab.position.y = PLOT_TOP_Y / 2;
    plotSlab.receiveShadow = true;
    scene.add(plotSlab);

    // Expansion joints across the plot slab
    const jointPositions: number[] = [];
    for (let gx = -plotW / 2 + 10; gx < plotW / 2; gx += 10) {
      jointPositions.push(gx, PLOT_TOP_Y + 0.01, -plotD / 2, gx, PLOT_TOP_Y + 0.01, plotD / 2);
    }
    for (let gz = -plotD / 2 + 10; gz < plotD / 2; gz += 10) {
      jointPositions.push(-plotW / 2, PLOT_TOP_Y + 0.01, gz, plotW / 2, PLOT_TOP_Y + 0.01, gz);
    }
    const jointGeo = trackGeo(new THREE.BufferGeometry());
    jointGeo.setAttribute('position', new THREE.Float32BufferAttribute(jointPositions, 3));
    const jointMat = trackMat(
      new THREE.LineBasicMaterial({ color: 0x9a8f78, transparent: true, opacity: 0.35 }),
    );
    const jointLines = new THREE.LineSegments(jointGeo, jointMat);
    scene.add(jointLines);

    // White boundary paint around the real landmark footprint
    const boundaryMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf8fafc,
        transparent: true,
        opacity: 0.9,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    const addBoundaryStrip = (bw: number, bd: number, bx: number, bz: number) => {
      const geo = trackGeo(new THREE.BoxGeometry(bw, 0.02, bd));
      const strip = new THREE.Mesh(geo, boundaryMat);
      strip.position.set(bx, PLOT_TOP_Y + 0.012, bz);
      scene.add(strip);
    };
    addBoundaryStrip(plotW, 0.34, 0, -plotD / 2);
    addBoundaryStrip(plotW, 0.34, 0, plotD / 2);
    addBoundaryStrip(0.34, plotD, -plotW / 2, 0);
    addBoundaryStrip(0.34, plotD, plotW / 2, 0);

    // Corner survey posts
    const cornerPostMat = trackMat(
      new THREE.MeshToonMaterial({ color: 0xfffbeb, gradientMap: toonGradient }),
    );
    const cornerCapMat = trackMat(
      new THREE.MeshToonMaterial({ color: 0xf59e0b, gradientMap: toonGradient }),
    );
    const cornerPostGeo = trackGeo(new THREE.BoxGeometry(0.4, 1.3, 0.4));
    const cornerCapGeo = trackGeo(new THREE.BoxGeometry(0.52, 0.16, 0.52));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(cornerPostGeo, cornerPostMat);
        post.position.set((sx * plotW) / 2, 0.65, (sz * plotD) / 2);
        post.castShadow = true;
        const cap = new THREE.Mesh(cornerCapGeo, cornerCapMat);
        cap.position.set((sx * plotW) / 2, 1.38, (sz * plotD) / 2);
        cap.castShadow = true;
        scene.add(post, cap);
      }
    }

    // ---------------------------------------------------------------------
    // Registered warehouse complex, fitted to the landmark footprint
    // ---------------------------------------------------------------------
    const instance = definition.build({ maxAnisotropy: maxAniso, isSoftwareGl });
    instanceRef.current = instance;
    const complex = instance.group;
    complex.rotation.y = definition.rotationY;
    scene.add(complex);

    // Decorative ground decals (contact shadow, studio ground) are wider than
    // the compound itself. Skip them while measuring so the visible buildings
    // determine the scale instead of the oversized helper planes.
    const excludedFromFit: { object: THREE.Object3D; parent: THREE.Object3D | null }[] = [];
    complex.traverse((object) => {
      if (object.userData.excludeFromFit) {
        excludedFromFit.push({ object, parent: object.parent });
      }
    });
    for (const { object } of excludedFromFit) object.removeFromParent();
    complex.updateMatrixWorld(true);

    const rawBox = new THREE.Box3().setFromObject(complex);
    const rawSize = rawBox.getSize(new THREE.Vector3());
    const fitScale = Math.min(
      (plotW * definition.plotFill) / Math.max(0.001, rawSize.x),
      (plotD * definition.plotFill) / Math.max(0.001, rawSize.z),
    );
    complex.scale.setScalar(fitScale);
    complex.updateMatrixWorld(true);

    const fittedBox = new THREE.Box3().setFromObject(complex);
    const fittedSize = fittedBox.getSize(new THREE.Vector3());
    const fittedCenter = fittedBox.getCenter(new THREE.Vector3());
    const complexOffsetX = definition.offsetX ?? 0;
    const complexOffsetZ = definition.offsetZ ?? 0;
    complex.position.set(
      complexOffsetX - fittedCenter.x,
      PLOT_TOP_Y - fittedBox.min.y,
      complexOffsetZ - fittedCenter.z,
    );
    complex.updateMatrixWorld(true);

    for (const { object, parent } of excludedFromFit) {
      parent?.add(object);
      object.visible = false;
    }
    complex.updateMatrixWorld(true);

    const complexEastX = complexOffsetX + fittedSize.x / 2;
    const entranceWorld = definition.entrance
      ? complex.localToWorld(
          new THREE.Vector3(definition.entrance.x, 0, definition.entrance.z),
        )
      : null;
    const entranceWorldX = entranceWorld ? entranceWorld.x : complexOffsetX;

    setFitInfo({
      widthM: fittedSize.x,
      depthM: fittedSize.z,
      scale: fitScale,
    });

    // Concrete ramp from the plot edge up to the raised compound plinth, so
    // the driveway actually reaches the main gate instead of dead-ending at
    // the plinth wall.
    const plinthTopY = complex.position.y;
    const plinthFrontZ = complexOffsetZ + fittedSize.z / 2;
    const rampStartZ = Math.min(plotD / 2, plinthFrontZ + 3.8);
    const rampRun = Math.max(0.5, rampStartZ - plinthFrontZ);
    const rampRise = Math.max(0, plinthTopY - PLOT_TOP_Y);
    const rampAngle = Math.atan2(rampRise, rampRun);
    const rampLength = Math.hypot(rampRun, rampRise);
    const rampGeo = trackGeo(new THREE.BoxGeometry(9, 0.14, rampLength));
    const rampMat = trackMat(
      new THREE.MeshToonMaterial({ color: 0xd5d8dd, gradientMap: toonGradient }),
    );
    const ramp = new THREE.Mesh(rampGeo, rampMat);
    ramp.position.set(
      entranceWorldX,
      (PLOT_TOP_Y + plinthTopY) / 2 - 0.05,
      (plinthFrontZ + rampStartZ) / 2,
    );
    ramp.rotation.x = -rampAngle;
    ramp.receiveShadow = true;
    scene.add(ramp);

    // Loading yard + painted parking bays beside the compound, on the east side
    const loadingPadWidth = Math.min(16, Math.max(8, plotW / 2 - complexEastX - 3));
    const loadingPadDepth = Math.min(30, plotD - 8);
    const loadingPadCenterX = complexEastX + 1.5 + loadingPadWidth / 2;
    const loadingPadGeo = trackGeo(
      new THREE.BoxGeometry(loadingPadWidth, 0.04, loadingPadDepth),
    );
    const loadingPadMat = trackMat(
      new THREE.MeshToonMaterial({ color: 0x64748b, gradientMap: toonGradient }),
    );
    const loadingPad = new THREE.Mesh(loadingPadGeo, loadingPadMat);
    loadingPad.position.set(loadingPadCenterX, PLOT_TOP_Y + 0.02, 0);
    loadingPad.receiveShadow = true;
    scene.add(loadingPad);

    const parkingLineGeo = trackGeo(
      new THREE.BoxGeometry(loadingPadWidth - 2, 0.02, 0.16),
    );
    for (let i = -2; i <= 2; i++) {
      const line = new THREE.Mesh(parkingLineGeo, boundaryMat);
      line.position.set(loadingPadCenterX, PLOT_TOP_Y + 0.05, i * 4.4);
      scene.add(line);
    }

    // ---------------------------------------------------------------------
    // Access road and main road
    // ---------------------------------------------------------------------
    const roadMat = trackMat(
      new THREE.MeshToonMaterial({ color: 0x334155, gradientMap: toonGradient }),
    );
    const drivewayLength = 38;
    const drivewayGeo = trackGeo(new THREE.BoxGeometry(9, 0.05, drivewayLength));
    const driveway = new THREE.Mesh(drivewayGeo, roadMat);
    const drivewayCenterZ = plotD / 2 + drivewayLength / 2 - 1;
    driveway.position.set(entranceWorldX, 0.025, drivewayCenterZ);
    driveway.receiveShadow = true;
    scene.add(driveway);

    const dashesCenterMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
    const dashGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.02, 2.6));
    for (let i = 0; i < 5; i++) {
      const dash = new THREE.Mesh(dashGeo, dashesCenterMat);
      dash.position.set(entranceWorldX, 0.055, plotD / 2 + 4 + i * 6);
      scene.add(dash);
    }

    const mainRoadZ = drivewayCenterZ + drivewayLength / 2 + 4;
    const mainRoadTex = trackTex(createRoadTexture(maxAniso));
    const mainRoadMat = trackMat(
      new THREE.MeshToonMaterial({ color: 0xffffff, map: mainRoadTex, gradientMap: toonGradient }),
    );
    const mainRoadGeo = trackGeo(new THREE.PlaneGeometry(300, 9));
    mainRoadGeo.rotateX(-Math.PI / 2);
    const mainRoad = new THREE.Mesh(mainRoadGeo, mainRoadMat);
    mainRoad.position.set(0, 0.03, mainRoadZ);
    mainRoad.receiveShadow = true;
    scene.add(mainRoad);

    const curbMat = trackMat(
      new THREE.MeshToonMaterial({ color: 0xe2e8f0, gradientMap: toonGradient }),
    );
    for (const side of [-1, 1]) {
      const curbGeo = trackGeo(new THREE.BoxGeometry(300, 0.16, 0.4));
      const curb = new THREE.Mesh(curbGeo, curbMat);
      curb.position.set(0, 0.08, mainRoadZ + side * 4.7);
      curb.receiveShadow = true;
      scene.add(curb);
    }

    // ---------------------------------------------------------------------
    // Entrance sign
    // ---------------------------------------------------------------------
    const signTexture = trackTex(
      createSignTexture(maxAniso, landmark.label, 'KOMPLEKS GUDANG GABAH · KONAWE'),
    );
    const signMat = trackMat(new THREE.MeshBasicMaterial({ map: signTexture, toneMapped: false }));
    const signBoardGeo = trackGeo(new THREE.PlaneGeometry(13, 3.25));
    const signBoard = new THREE.Mesh(signBoardGeo, signMat);
    const signZ = plotD / 2 + 8;
    const signCenterX = entranceWorldX - 11.5;
    signBoard.position.set(signCenterX, 2.9, signZ);
    signBoard.castShadow = true;
    scene.add(signBoard);

    const signBackMat = trackMat(
      new THREE.MeshToonMaterial({ color: 0x0f172a, gradientMap: toonGradient }),
    );
    const signBackGeo = trackGeo(new THREE.BoxGeometry(13.2, 3.45, 0.18));
    const signBack = new THREE.Mesh(signBackGeo, signBackMat);
    signBack.position.set(signCenterX, 2.9, signZ - 0.12);
    signBack.castShadow = true;
    scene.add(signBack);

    const signPostGeo = trackGeo(new THREE.BoxGeometry(0.28, 2.9, 0.28));
    for (const px of [signCenterX - 5.7, signCenterX + 5.7]) {
      const post = new THREE.Mesh(signPostGeo, signBackMat);
      post.position.set(px, 1.45, signZ - 0.1);
      post.castShadow = true;
      scene.add(post);
    }

    // ---------------------------------------------------------------------
    // Low-poly trees framing the plot
    // ---------------------------------------------------------------------
    const treeSpots: [number, number, number][] = [
      [-plotW * 0.62, plotD * 0.82, 1.05],
      [-plotW * 0.71, plotD * 0.12, 1.2],
      [-plotW * 0.64, -plotD * 0.68, 0.95],
      [-plotW * 0.35, -plotD * 0.82, 1.1],
      [plotW * 0.1, -plotD * 0.95, 1.0],
      [plotW * 0.46, -plotD * 0.86, 1.15],
      [plotW * 0.65, -plotD * 0.38, 1.0],
      [plotW * 0.74, plotD * 0.18, 1.1],
      [plotW * 0.58, plotD * 0.72, 0.95],
      [plotW * 0.3, plotD * 0.94, 1.15],
      [-plotW * 0.12, plotD * 0.98, 1.0],
    ];
    const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.24, 0.36, 2.4, 6));
    trunkGeo.translate(0, 1.2, 0);
    const canopyGeo = trackGeo(new THREE.IcosahedronGeometry(1.85, 0));
    const trunkMat = trackMat(
      new THREE.MeshToonMaterial({ color: 0x6b4f2a, gradientMap: toonGradient }),
    );
    const canopyMat = trackMat(
      new THREE.MeshToonMaterial({ color: 0x3f7d24, gradientMap: toonGradient }),
    );
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
    const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, treeSpots.length);
    trunkInst.castShadow = true;
    trunkInst.receiveShadow = true;
    canopyInst.castShadow = true;
    canopyInst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    const canopyColor = new THREE.Color();
    const canopyPalette = [0x4d7c0f, 0x3f7d24, 0x5c8c2c, 0x6e9c33];
    treeSpots.forEach(([tx, tz, scale], index) => {
      dummy.position.set(tx, 0, tz);
      dummy.rotation.set(0, index * 1.31, 0);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(index, dummy.matrix);

      const canopyScale = scale * (0.9 + (index % 3) * 0.08);
      dummy.position.set(tx, 2.4 * scale + 1.1 * canopyScale, tz);
      dummy.rotation.set(index * 0.4, index * 1.31, 0);
      dummy.scale.set(canopyScale, canopyScale * 1.15, canopyScale);
      dummy.updateMatrix();
      canopyInst.setMatrixAt(index, dummy.matrix);
      canopyColor.setHex(canopyPalette[index % canopyPalette.length]);
      canopyInst.setColorAt(index, canopyColor);
    });
    trunkInst.instanceMatrix.needsUpdate = true;
    canopyInst.instanceMatrix.needsUpdate = true;
    if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    canopyInst.computeBoundingSphere();
    scene.add(trunkInst, canopyInst);

    // ---------------------------------------------------------------------
    // Night lighting blend
    // ---------------------------------------------------------------------
    const daySkyTint = new THREE.Color(0xffffff);
    const nightSkyTint = new THREE.Color(0x25325f);
    const dayFog = new THREE.Color(0x7dd3fc);
    const nightFog = new THREE.Color(0x0b1e3a);

    const applyNight = (factor: number) => {
      ambientLight.intensity = THREE.MathUtils.lerp(0.4, 0.1, factor);
      hemiLight.intensity = THREE.MathUtils.lerp(1.05, 0.3, factor);
      sunLight.intensity = THREE.MathUtils.lerp(1.35, 0.02, factor);
      moonLight.intensity = THREE.MathUtils.lerp(0, 0.55, factor);
      skyMat.color.copy(daySkyTint).lerp(nightSkyTint, factor);
      (scene.fog as THREE.Fog).color.copy(dayFog).lerp(nightFog, factor);
      instance.setNightFactor(factor);
    };
    applyNight(0);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // ---------------------------------------------------------------------
    // Camera reset + procedural loop
    // ---------------------------------------------------------------------
    let resettingCamera = false;
    resetCameraRef.current = () => {
      resettingCamera = true;
    };

    const onControlsStart = () => {
      resettingCamera = false;
    };
    controls.addEventListener('start', onControlsStart);

    const clock = new THREE.Clock();
    let elapsed = 0;
    let nightFactor = 0;
    let frameId = 0;
    let disposed = false;
    let firstFrame = true;

    const animate = (now: number) => {
      if (disposed) return;
      frameId = requestAnimationFrame(animate);

      const rawDt = Math.min(0.08, Math.max(0.001, clock.getDelta()));
      elapsed += rawDt;

      const targetNight = nightTargetRef.current;
      nightFactor += (targetNight - nightFactor) * Math.min(1, rawDt * 4.5);
      if (Math.abs(targetNight - nightFactor) < 0.002) nightFactor = targetNight;
      applyNight(nightFactor);

      if (resettingCamera) {
        const lambda = 1 - Math.exp(-6 * rawDt);
        camera.position.lerp(defaultCameraPos, lambda);
        controls.target.lerp(defaultTarget, lambda);
        if (
          camera.position.distanceTo(defaultCameraPos) < 0.05 &&
          controls.target.distanceTo(defaultTarget) < 0.05
        ) {
          camera.position.copy(defaultCameraPos);
          controls.target.copy(defaultTarget);
          resettingCamera = false;
        }
      }

      controls.update();
      instance.update(elapsed, rawDt);
      renderer.render(scene, camera);

      if (firstFrame) {
        firstFrame = false;
        setReady(true);
      }
      void now;
    };

    frameId = requestAnimationFrame(animate);

    // ---------------------------------------------------------------------
    // Zone picking
    // ---------------------------------------------------------------------
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const pointerDown = new THREE.Vector2();
    let pointerDragged = false;

    const onPointerDown = (event: PointerEvent) => {
      pointerDown.set(event.clientX, event.clientY);
      pointerDragged = false;
    };
    const onPointerMove = (event: PointerEvent) => {
      if (pointerDown.distanceTo(new THREE.Vector2(event.clientX, event.clientY)) > 7) {
        pointerDragged = true;
      }
    };
    const onPointerUp = (event: PointerEvent) => {
      if (pointerDragged) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(instance.interactiveTargets, true);
      const zone = hits.find((hit) => typeof hit.object.userData.zoneId === 'string');
      setSelectedZone((zone?.object.userData.zoneId as KompleksZoneId | undefined) ?? null);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.removeEventListener('start', onControlsStart);
      controls.dispose();
      ownedGeometries.forEach((geometry) => geometry.dispose());
      ownedMaterials.forEach((material) => material.dispose());
      ownedTextures.forEach((texture) => texture.dispose());
      instance.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      if (instanceRef.current === instance) instanceRef.current = null;
      resetCameraRef.current = null;
    };
  }, [definition, landmark.label]);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#38bdf8]">
      <div ref={mountRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

      {!ready && (
        <div className="pointer-events-none fixed inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-[#7dd3fc]">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-900 border-t-transparent" />
          <div className="rounded-xl border-2 border-slate-900 bg-[#fffdf7] px-4 py-2 text-xs font-extrabold text-slate-900 shadow-[3px_3px_0_#0f172a]">
            Menyiapkan {definition.displayName}...
          </div>
        </div>
      )}

      {/* Top-left return navigation & active warehouse title */}
      <div className="pointer-events-none fixed top-4 left-4 z-20 flex max-w-[calc(100vw-2rem)] flex-wrap items-start gap-2.5">
        <button
          type="button"
          onClick={onBackToMap}
          className="pointer-events-auto flex items-center gap-2 rounded-xl border-2 border-slate-900 bg-[#fffdf7] px-3.5 py-2 text-xs font-extrabold text-slate-900 shadow-[3px_3px_0_#0f172a] transition-colors hover:bg-amber-200"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Kembali ke Peta Konawe</span>
        </button>

        <div className="rounded-xl border-2 border-slate-900 bg-[#fffdf7] px-3.5 py-2 shadow-[3px_3px_0_#0f172a]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-extrabold text-slate-900">{landmark.label}</span>
            <span className="rounded-md border border-slate-900 bg-amber-300 px-1.5 py-0.5 text-[9px] font-black tracking-wide text-slate-950">
              KOMPLEKS KHUSUS
            </span>
          </div>
          <div className="font-mono-tabular text-[10px] font-semibold text-slate-600">
            {definition.category} · {landmark.lat.toFixed(6)}, {landmark.lon.toFixed(6)}
          </div>
        </div>
      </div>

      {/* Selected zone callout */}
      {selectedZoneMeta && (
        <div className="pointer-events-none fixed top-[6.5rem] left-4 z-20 w-[min(320px,calc(100vw-2rem))] rounded-xl border-2 border-slate-900 bg-[#fffdf7] px-3.5 py-2.5 shadow-[3px_3px_0_#0f172a]">
          <div className="flex items-center gap-1.5 text-[9px] font-black tracking-widest text-amber-700 uppercase">
            <MapPin className="h-3 w-3" />
            Zona terpilih
          </div>
          <div className="text-xs font-extrabold text-slate-900">{selectedZoneMeta.title}</div>
          <p className="text-[11px] leading-snug font-medium text-slate-600">
            {selectedZoneMeta.description}
          </p>
        </div>
      )}

      {/* Landmark area info card */}
      <aside className="pointer-events-none fixed top-4 right-4 z-20 hidden w-72 rounded-2xl border-2 border-slate-900 bg-[#fffdf7] p-4 shadow-[4px_4px_0_#0f172a] md:block">
        <div className="flex items-center gap-2 text-[10px] font-black tracking-widest text-slate-500 uppercase">
          <Ruler className="h-3.5 w-3.5" />
          Luas landmark
        </div>
        <div className="mt-1 font-mono-tabular text-2xl font-black text-slate-950">
          {formatMeters(definition.area.widthM)} × {formatMeters(definition.area.depthM)} m
        </div>
        <div className="font-mono-tabular text-xs font-bold text-amber-700">
          ± {formatMeters(plotAreaM2)} m²
        </div>

        <div className="my-2.5 h-px bg-slate-300" />

        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600">
          <span className="flex items-center gap-1">
            <Warehouse className="h-3.5 w-3.5" /> Jejak kompleks
          </span>
          <span className="font-mono-tabular font-bold text-slate-900">
            {fitInfo
              ? `${formatMeters(fitInfo.widthM)} × ${formatMeters(fitInfo.depthM)} m`
              : '—'}
          </span>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-600">
          <span>Skala model</span>
          <span className="font-mono-tabular font-bold text-slate-900">
            {fitInfo ? `${fitInfo.scale.toFixed(2)}×` : '—'}
          </span>
        </div>

        <p className="mt-2.5 text-[9.5px] leading-snug font-medium text-slate-500">
          {definition.area.reference}. Klik bangunan untuk melihat zona interaktif.
        </p>
      </aside>

      {/* Bottom control dock */}
      <div className="pointer-events-none fixed bottom-4 left-1/2 z-30 w-[min(1000px,95vw)] -translate-x-1/2">
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-2xl border-2 border-slate-900 bg-[#fffdf7] px-3 py-2 shadow-[4px_4px_0_#0f172a]">
          <span className="hidden px-1 text-[11px] font-semibold text-slate-600 lg:inline">
            Seret kiri: Putar · Seret kanan: Geser · Scroll: Zoom
          </span>

          <button
            type="button"
            onClick={() => setDoorsOpen((prev) => !prev)}
            className={`flex items-center gap-1.5 rounded-xl border-2 border-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 transition-colors ${
              doorsOpen ? 'bg-emerald-300 hover:bg-emerald-200' : 'bg-white hover:bg-slate-100'
            }`}
            title="Buka/tutup pintu gulung gudang utama"
          >
            {doorsOpen ? <DoorOpen className="h-3.5 w-3.5" /> : <DoorClosed className="h-3.5 w-3.5" />}
            <span>Pintu Gudang</span>
          </button>

          <button
            type="button"
            onClick={() => setGateOpen((prev) => !prev)}
            className={`flex items-center gap-1.5 rounded-xl border-2 border-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 transition-colors ${
              gateOpen ? 'bg-sky-300 hover:bg-sky-200' : 'bg-white hover:bg-slate-100'
            }`}
            title="Buka/tutup gerbang utama kompleks"
          >
            <Fence className="h-3.5 w-3.5" />
            <span>Gerbang</span>
          </button>

          <button
            type="button"
            onClick={() => setRoofLift((prev) => !prev)}
            className={`flex items-center gap-1.5 rounded-xl border-2 border-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 transition-colors ${
              roofLift ? 'bg-amber-300 hover:bg-amber-200' : 'bg-white hover:bg-slate-100'
            }`}
            title="Angkat atap untuk inspeksi interior gudang"
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Angkat Atap</span>
          </button>

          <button
            type="button"
            onClick={() => setPaddyVisible((prev) => !prev)}
            className={`flex items-center gap-1.5 rounded-xl border-2 border-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 transition-colors ${
              paddyVisible ? 'bg-lime-300 hover:bg-lime-200' : 'bg-white hover:bg-slate-100'
            }`}
            title="Tampilkan/sembunyikan hamparan gabah di lantai jemur"
          >
            <Wheat className="h-3.5 w-3.5" />
            <span>Hamparan Gabah</span>
          </button>

          <button
            type="button"
            onClick={() => setNightMode((prev) => !prev)}
            className={`flex items-center gap-1.5 rounded-xl border-2 border-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 transition-colors ${
              nightMode ? 'bg-indigo-300 hover:bg-indigo-200' : 'bg-white hover:bg-slate-100'
            }`}
            title="Ubah pencahayaan siang/malam"
          >
            {nightMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            <span>{nightMode ? 'Mode Siang' : 'Mode Malam'}</span>
          </button>

          <button
            type="button"
            onClick={() => setAnimationsEnabled((prev) => !prev)}
            className={`flex items-center gap-1.5 rounded-xl border-2 border-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 transition-colors ${
              animationsEnabled ? 'bg-white hover:bg-slate-100' : 'bg-slate-300 hover:bg-slate-200'
            }`}
            title="Jeda/lanjutkan animasi truk, forklift, dan pepohonan"
          >
            {animationsEnabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{animationsEnabled ? 'Jeda Animasi' : 'Lanjut Animasi'}</span>
          </button>

          <button
            type="button"
            onClick={() => resetCameraRef.current?.()}
            className="flex items-center gap-1.5 rounded-xl border-2 border-slate-900 bg-amber-300 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 transition-colors hover:bg-amber-200"
            title="Kembalikan kamera ke tampilan awal kompleks"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Kamera</span>
          </button>
        </div>
      </div>
    </main>
  );
};
