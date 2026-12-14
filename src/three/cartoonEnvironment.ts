import * as THREE from 'three';

/**
 * Shared cartoon environment helpers used by the warehouse detail scenes.
 * Extracted from `EmptyLandscapeScene` so every warehouse page renders the
 * same bright Konawe sky, lawn and toon shading.
 */

export function detectSoftwareGl(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

export function createCartoonToonGradient(): THREE.DataTexture {
  const bands = new Uint8Array([135, 185, 228, 255]);
  const tex = new THREE.DataTexture(bands, 4, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export function createCartoonSkyTexture(maxAnisotropy: number): THREE.CanvasTexture {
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

export function createCartoonGrassTexture(maxAnisotropy: number): THREE.CanvasTexture {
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
