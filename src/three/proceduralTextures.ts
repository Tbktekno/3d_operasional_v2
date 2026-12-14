import * as THREE from 'three';
import { KONAWE_DEM_GRID } from '../data/konaweGeoData';
import { isPointInKonawe, sampleDemElevation } from '../utils/geoProjection';

export type TerrainVisualMode = 'map' | 'cad';

/**
 * Generates a flat 768x768 cartographic map CanvasTexture at true 1:1 geographic projection
 * without elevation contour lines or height shading.
 * Distinguishes Banda Sea water, Kabupaten Konawe administrative territory, and surrounding land.
 */
export function createTerrainTexture(
  mode: TerrainVisualMode,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const size = 768;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;

  const { minLon, maxLon, minLat, maxLat } = KONAWE_DEM_GRID;

  for (let py = 0; py < size; py++) {
    const vNorm = 1 - py / (size - 1);
    const lat = minLat + vNorm * (maxLat - minLat);

    for (let px = 0; px < size; px++) {
      const uNorm = px / (size - 1);
      const lon = minLon + uNorm * (maxLon - minLon);

      // Use sea-level mask only (<= 1.2m = Banda Sea / Kendari Bay water)
      const ele = sampleDemElevation(lat, lon);
      const isWater = ele <= 1.2;
      const inside = isPointInKonawe(lon, lat);

      let r = 18;
      let g = 27;
      let b = 36;

      if (isWater) {
        if (mode === 'cad') {
          r = 10;
          g = 17;
          b = 26;
        } else {
          r = 12;
          g = 31;
          b = 48;
        }
      } else if (mode === 'cad') {
        if (inside) {
          r = 22;
          g = 52;
          b = 64;
        } else {
          r = 16;
          g = 24;
          b = 34;
        }
      } else {
        // Flat cartographic map surface (no contour rings, no height relief shading)
        if (inside) {
          r = 28;
          g = 76;
          b = 62;
        } else {
          r = 24;
          g = 34;
          b = 43;
        }
      }

      // Subtle 0.25° WGS84 coordinate graticule lines
      const latGrid = Math.abs(((lat * 4) % 1 + 1) % 1);
      const lonGrid = Math.abs(((lon * 4) % 1 + 1) % 1);
      if (latGrid < 0.008 || lonGrid < 0.008) {
        r = Math.min(255, r + (mode === 'cad' ? 34 : 16));
        g = Math.min(255, g + (mode === 'cad' ? 54 : 22));
        b = Math.min(255, b + (mode === 'cad' ? 62 : 24));
      }

      const idx = (py * size + px) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates a soft radial contact shadow texture for grounding the 3D map board.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.1, size / 2, size / 2, size * 0.5);
  grad.addColorStop(0, 'rgba(2, 6, 12, 0.72)');
  grad.addColorStop(0.55, 'rgba(2, 6, 12, 0.36)');
  grad.addColorStop(1, 'rgba(2, 6, 12, 0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a crisp architectural survey compass dial texture for the Google Earth anchor beacon.
 */
export function createCompassRingTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 224, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 186, 0, Math.PI * 2);
  ctx.stroke();

  for (let deg = 0; deg < 360; deg += 15) {
    const rad = (deg * Math.PI) / 180;
    const isMajor = deg % 90 === 0;
    const r0 = isMajor ? 186 : 204;
    const r1 = 224;
    ctx.strokeStyle = isMajor ? 'rgba(251, 191, 36, 0.95)' : 'rgba(245, 158, 11, 0.55)';
    ctx.lineWidth = isMajor ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * r0, cy + Math.sin(rad) * r0);
    ctx.lineTo(cx + Math.cos(rad) * r1, cy + Math.sin(rad) * r1);
    ctx.stroke();
  }

  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 28px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('U', cx, cy - 156);
  ctx.fillText('S', cx, cy + 156);
  ctx.fillText('T', cx + 156, cy);
  ctx.fillText('B', cx - 156, cy);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates a crisp 4-band NearestFilter toon gradient texture for MeshToonMaterial cel shading.
 */
export function createCartoonToonGradient(): THREE.DataTexture {
  const bands = new Uint8Array([115, 175, 220, 255]);
  const tex = new THREE.DataTexture(bands, 4, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a crisp signboard texture for the orange Bulog rice warehouse facade.
 */
export function createBulogSignTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Navy header backing with vibrant Bulog orange & gold accent stripes
  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#f97316';
  ctx.fillRect(0, 0, w, 10);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, h - 10, w, 10);

  // Stylized golden rice grain emblem on left
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.ellipse(34, 32, 12, 7, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(42, 36, 10, 6, 0.35, 0, Math.PI * 2);
  ctx.fill();

  // Crisp white/gold BULOG lettering
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 32px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BULOG', 148, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a crisp signboard texture for the rice mill factory (Pabrik Penggilingan Padi) facade.
 */
export function createRiceMillSignTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Rich forest green factory sign backing with golden amber paddy stripes
  ctx.fillStyle = '#15803d';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 0, w, 9);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, h - 9, w, 9);

  // Stylized golden rice stalk emblem on the left
  ctx.strokeStyle = '#fef08a';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(30, 50);
  ctx.quadraticCurveTo(34, 32, 42, 16);
  ctx.stroke();

  ctx.fillStyle = '#facc15';
  for (let i = 0; i < 4; i++) {
    const gy = 40 - i * 7;
    const gx = 32 + i * 2.5;
    ctx.beginPath();
    ctx.ellipse(gx - 5, gy, 5, 2.8, -0.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(gx + 5, gy - 2, 5, 2.8, 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp white factory label
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 25px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PABRIK PADI', 152, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
