import React, { useEffect, useRef } from 'react';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { KonaweBuildingLandmark } from '../data/konaweLandmarks';
import { buildCartoonPosSatpam, getGridCellCenterXZ } from './cartoonPosSatpam';

interface EmptyLandscapeSceneProps {
  warehouseLandmark: KonaweBuildingLandmark | null;
  onBackToMap: () => void;
}

const DEFAULT_CAM_POS = new THREE.Vector3(-2, 18, 126);
const DEFAULT_TARGET = new THREE.Vector3(17, 1.5, 105);

function createCartoonToonGradient(): THREE.DataTexture {
  const bands = new Uint8Array([135, 185, 228, 255]);
  const tex = new THREE.DataTexture(bands, 4, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function createCartoonSkyTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const width = 512;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Vibrant sunny cartoon blue sky gradient (rich azure zenith -> bright sky blue -> crisp horizon glow)
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
  skyGrad.addColorStop(0.0, '#0284c7');
  skyGrad.addColorStop(0.28, '#0ea5e9');
  skyGrad.addColorStop(0.5, '#38bdf8');
  skyGrad.addColorStop(0.64, '#7dd3fc');
  skyGrad.addColorStop(0.82, '#bae6fd');
  skyGrad.addColorStop(1.0, '#7dd3fc');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  // Stylized cartoon sun halo in upper sky
  const sunX = width * 0.72;
  const sunY = height * 0.24;
  const sunGlow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 64);
  sunGlow.addColorStop(0.0, 'rgba(255, 253, 224, 0.95)');
  sunGlow.addColorStop(0.25, 'rgba(254, 240, 138, 0.55)');
  sunGlow.addColorStop(0.6, 'rgba(186, 230, 253, 0.18)');
  sunGlow.addColorStop(1.0, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = sunGlow;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 64, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createCartoonGrassTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Bright, cheerful cartoon meadow green base
  ctx.fillStyle = '#4ade80';
  ctx.fillRect(0, 0, size, size);

  // Subtle Clash-of-Clans style soft alternating lawn tiles for clean cartoon scale readability
  const tile = size / 4;
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) {
      if ((row + col) % 2 === 0) {
        ctx.fillStyle = 'rgba(34, 197, 94, 0.16)';
        ctx.fillRect(col * tile, row * tile, tile, tile);
      } else {
        ctx.fillStyle = 'rgba(134, 239, 172, 0.14)';
        ctx.fillRect(col * tile, row * tile, tile, tile);
      }
    }
  }

  // Deterministic rounded cartoon meadow patches
  let seed = 2026;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 6 + rand() * 18;
    const pick = rand();
    ctx.fillStyle =
      pick < 0.45
        ? 'rgba(134, 239, 172, 0.28)'
        : pick < 0.8
        ? 'rgba(34, 197, 94, 0.24)'
        : 'rgba(163, 230, 53, 0.22)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Tiny crisp cartoon grass blade clusters & clover dots painted flat onto the ground texture
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < 240; i++) {
    const gx = 8 + rand() * (size - 16);
    const gy = 10 + rand() * (size - 16);
    const h = 4 + rand() * 5;
    ctx.strokeStyle = rand() < 0.55 ? 'rgba(22, 163, 74, 0.48)' : 'rgba(21, 128, 61, 0.35)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(gx - 3, gy - h * 0.7);
    ctx.lineTo(gx, gy);
    ctx.lineTo(gx + 3, gy - h * 0.85);
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + 0.5, gy - h);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createGridNumbersTexture(
  divisions: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const size = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cellPx = size / divisions;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  let cellNumber = 1;
  for (let row = 0; row < divisions; row++) {
    for (let col = 0; col < divisions; col++) {
      const cx = (col + 0.5) * cellPx;
      const cy = (row + 0.5) * cellPx;
      const label = String(cellNumber++);
      const fontSize = label.length >= 3 ? 32 : label.length === 2 ? 38 : 42;

      ctx.font = `800 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.lineWidth = 6;
      ctx.strokeText(label, cx, cy);

      ctx.fillStyle = '#0f172a';
      ctx.fillText(label, cx, cy);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Empty 3D Cartoon Landscape / Ground Scene (Three.js)
 * Features a bright sunny cartoon blue sky and cel-shaded cartoon green ground
 * without any extra objects on top, paired with basic daylight lighting and OrbitControls.
 */
export const EmptyLandscapeScene: React.FC<EmptyLandscapeSceneProps> = ({
  warehouseLandmark,
  onBackToMap,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const resetCameraRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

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
    const horizonBlue = 0x7dd3fc;
    scene.background = new THREE.Color(0x38bdf8);
    scene.fog = new THREE.Fog(horizonBlue, 130, 275);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 700);
    camera.position.copy(DEFAULT_CAM_POS);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(DEFAULT_TARGET);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.475;
    controls.minDistance = 4;
    controls.maxDistance = 240;
    controls.panSpeed = 0.9;
    controls.rotateSpeed = 0.8;
    controls.update();

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    // Bright cartoon blue sky dome
    const skyGeo = new THREE.SphereGeometry(360, 32, 20);
    const skyTex = createCartoonSkyTexture(maxAniso);
    const skyMat = new THREE.MeshBasicMaterial({
      map: skyTex,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    scene.add(skyDome);

    // Basic cheerful cartoon daylight lighting (Hemisphere sky/grass + Directional sunlight + Ambient fill)
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.35);
    scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x22c55e, 1.15);
    hemiLight.position.set(0, 60, 0);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfffbeb, 1.35);
    sunLight.position.set(48, 56, 132);
    sunLight.target.position.set(21, 0, 105);
    scene.add(sunLight.target);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 160;
    sunLight.shadow.camera.left = -32;
    sunLight.shadow.camera.right = 32;
    sunLight.shadow.camera.top = 32;
    sunLight.shadow.camera.bottom = -32;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);

    // Completely flat bare 3D cartoon green landscape terrain (zero objects on top)
    const terrainSize = 280;
    const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, 20, 20);
    terrainGeo.rotateX(-Math.PI / 2);

    const toonGradient = createCartoonToonGradient();
    const terrainTex = createCartoonGrassTexture(maxAniso);
    const terrainMat = new THREE.MeshToonMaterial({
      color: 0xffffff,
      map: terrainTex,
      gradientMap: toonGradient,
    });

    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    scene.add(terrainMesh);

    // Full-landscape flat 20x20 Black Grid across the entire 280x280 ground
    const gridDivisions = 20;
    const halfTerrain = terrainSize / 2;
    const cellStep = terrainSize / gridDivisions;
    const gridY = 0.04;
    const gridPositions: number[] = [];

    for (let i = 0; i <= gridDivisions; i++) {
      const fixedCoord = -halfTerrain + i * cellStep;
      // Straight line parallel to Z axis
      gridPositions.push(fixedCoord, gridY, -halfTerrain, fixedCoord, gridY, halfTerrain);
      // Straight line parallel to X axis
      gridPositions.push(-halfTerrain, gridY, fixedCoord, halfTerrain, gridY, fixedCoord);
    }

    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPositions, 3));
    const gridMat = new THREE.LineBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const gridLines = new THREE.LineSegments(gridGeo, gridMat);
    gridLines.renderOrder = 2;
    scene.add(gridLines);

    // Numbered labels (1 - 400) centered inside each 20x20 grid cell
    const gridNumGeo = new THREE.PlaneGeometry(terrainSize, terrainSize);
    gridNumGeo.rotateX(-Math.PI / 2);
    const gridNumTex = createGridNumbersTexture(gridDivisions, maxAniso);
    const gridNumMat = new THREE.MeshBasicMaterial({
      map: gridNumTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const gridNumMesh = new THREE.Mesh(gridNumGeo, gridNumMat);
    gridNumMesh.position.y = 0.05;
    gridNumMesh.renderOrder = 3;
    scene.add(gridNumMesh);

    // Build & place Pos Satpam building inside Grid Cell #352, facing Grid Cell #351 (-X)
    const cell352 = getGridCellCenterXZ(352, terrainSize, gridDivisions);
    const posSatpam = buildCartoonPosSatpam(maxAniso, toonGradient);
    posSatpam.group.position.set(cell352.x, 0, cell352.z);
    posSatpam.group.rotation.y = -Math.PI / 2;
    scene.add(posSatpam.group);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // On-demand render scheduler (with software-WebGL pacing & smooth camera reset damping)
    let frameId = 0;
    let pollTimerId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let resettingCamera = false;
    let lastTs = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          pollTimerId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          pollTimerId = window.setTimeout(cb, 80);
        }
      };
      pollTimerId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        if (disposed) return;
        renderDirty = false;
        const dt = Math.min(0.08, Math.max(0.001, (now - lastTs) / 1000));
        lastTs = now;

        if (resettingCamera) {
          const lambda = 6.5;
          camera.position.x = THREE.MathUtils.damp(camera.position.x, DEFAULT_CAM_POS.x, lambda, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, DEFAULT_CAM_POS.y, lambda, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, DEFAULT_CAM_POS.z, lambda, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, DEFAULT_TARGET.x, lambda, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, DEFAULT_TARGET.y, lambda, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, DEFAULT_TARGET.z, lambda, dt);
          if (
            camera.position.distanceTo(DEFAULT_CAM_POS) < 0.05 &&
            controls.target.distanceTo(DEFAULT_TARGET) < 0.05
          ) {
            resettingCamera = false;
          } else {
            renderDirty = true;
          }
        }

        const moved = controls.update();
        if (moved) {
          renderDirty = true;
        }
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!disposed && renderDirty) {
            requestRender();
          }
        };
        if (isSoftwareGl) {
          afterDraw(done);
        } else {
          done();
        }
      });
    }

    resetCameraRef.current = () => {
      resettingCamera = true;
      requestRender();
    };

    const onControlsStart = () => {
      resettingCamera = false;
    };
    const onControlsChange = () => {
      requestRender();
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    requestRender();

    return () => {
      disposed = true;
      resetCameraRef.current = null;
      cancelAnimationFrame(frameId);
      window.clearTimeout(pollTimerId);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      skyGeo.dispose();
      skyTex.dispose();
      skyMat.dispose();
      terrainGeo.dispose();
      terrainTex.dispose();
      toonGradient.dispose();
      terrainMat.dispose();
      gridGeo.dispose();
      gridMat.dispose();
      gridNumGeo.dispose();
      gridNumTex.dispose();
      gridNumMat.dispose();
      posSatpam.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#38bdf8]">
      <div ref={mountRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

      {/* Top-left Return Navigation & Active Warehouse Title */}
      <div className="pointer-events-none fixed top-4 left-4 z-20 flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={onBackToMap}
          className="pointer-events-auto flex items-center gap-2 rounded-xl border-2 border-slate-900 bg-[#fffdf7] px-3.5 py-2 text-xs font-extrabold text-slate-900 shadow-[3px_3px_0_#0f172a] hover:bg-amber-200 transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Kembali ke Peta Konawe</span>
        </button>

        {warehouseLandmark && (
          <div className="rounded-xl border-2 border-slate-900 bg-[#fffdf7] px-3.5 py-2 shadow-[3px_3px_0_#0f172a]">
            <div className="text-xs font-extrabold text-slate-900">{warehouseLandmark.label}</div>
            <div className="font-mono-tabular text-[10px] font-semibold text-slate-600">
              Lanskap 3D Kosong · {warehouseLandmark.lat.toFixed(6)}, {warehouseLandmark.lon.toFixed(6)}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Camera Control Dock */}
      <div className="pointer-events-none fixed bottom-4 left-1/2 z-20 -translate-x-1/2">
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-3 rounded-2xl border-2 border-slate-900 bg-[#fffdf7] px-4 py-2 text-xs shadow-[4px_4px_0_#0f172a]">
          <span className="font-semibold text-slate-700">
            Seret kiri: Putar · Seret kanan: Geser · Scroll: Zoom
          </span>
          <button
            type="button"
            onClick={() => resetCameraRef.current?.()}
            className="flex items-center gap-1.5 rounded-xl border-2 border-slate-900 bg-amber-300 px-3 py-1 text-xs font-bold text-slate-950 hover:bg-amber-200 transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Kamera</span>
          </button>
        </div>
      </div>
    </main>
  );
};
