import * as THREE from 'three';
import { Noise2D } from '../world/rng';

/**
 * Procedural placeholder textures generated on canvas at load time. They can be replaced by
 * authored textures (see docs/ARQUITECTURA.md → "Sustitución de recursos gráficos").
 */
function canvasTex(size: number, draw: (ctx: CanvasRenderingContext2D, img: ImageData) => void, repeat = true): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  draw(ctx, img);
  const t = new THREE.CanvasTexture(c);
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 4;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Fine ground detail (soil grains, grass blades), greyscale multiplied over vertex colours. */
export function groundDetail(): THREE.CanvasTexture {
  const n = new Noise2D(11);
  return canvasTex(256, (ctx, img) => {
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const tile = (fx: number, fy: number, f: number) => {
        // tileable noise by blending 4 shifted samples
        const u = fx / 256, v = fy / 256;
        const a = n.fbm(fx * f, fy * f, 3), b = n.fbm((fx - 256) * f, fy * f, 3), c = n.fbm(fx * f, (fy - 256) * f, 3), d = n.fbm((fx - 256) * f, (fy - 256) * f, 3);
        return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
      };
      const v = 0.82 + tile(x, y, 0.05) * 0.22 + tile(x, y, 0.3) * 0.12 + (Math.random() - 0.5) * 0.08;
      const k = (y * 256 + x) * 4;
      const g = Math.max(0, Math.min(255, v * 255));
      img.data[k] = g; img.data[k + 1] = g; img.data[k + 2] = g; img.data[k + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  });
}

/** Tileable water normal map. */
export function waterNormals(): THREE.CanvasTexture {
  const n = new Noise2D(5);
  const S = 256;
  const h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const a = (x / S) * Math.PI * 2, b = (y / S) * Math.PI * 2;
    // sample noise on a torus → seamless
    h[y * S + x] = n.fbm(Math.cos(a) * 2 + 5, Math.sin(a) * 2 + Math.cos(b) * 2, 4) + n.noise(Math.sin(b) * 3, Math.cos(a) * 3) * 0.5;
  }
  const t = canvasTex(S, (ctx, img) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const l = h[y * S + ((x - 1 + S) % S)], r = h[y * S + ((x + 1) % S)], u = h[((y - 1 + S) % S) * S + x], d = h[((y + 1) % S) * S + x];
      const nx = (l - r) * 2.5, ny = (u - d) * 2.5, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      const k = (y * S + x) * 4;
      img.data[k] = ((nx / len) * 0.5 + 0.5) * 255; img.data[k + 1] = ((ny / len) * 0.5 + 0.5) * 255; img.data[k + 2] = ((nz / len) * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  });
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Thatch / straw texture for roofs. */
export function thatchTexture(): THREE.CanvasTexture {
  return canvasTex(128, ctx => {
    ctx.fillStyle = '#8a7346'; ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 900; i++) {
      const x = Math.random() * 128, y = Math.random() * 128, l = 6 + Math.random() * 14;
      const c = 90 + Math.random() * 70;
      ctx.strokeStyle = `rgba(${c + 30},${c + 10},${c * 0.55},0.55)`;
      ctx.lineWidth = 0.6 + Math.random();
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (Math.random() - 0.5) * 2, y + l); ctx.stroke();
    }
    for (let y = 0; y < 128; y += 16) { ctx.fillStyle = 'rgba(40,30,15,0.25)'; ctx.fillRect(0, y, 128, 2); }
  });
}

/** Wood / bark grain. */
export function woodTexture(): THREE.CanvasTexture {
  return canvasTex(64, ctx => {
    ctx.fillStyle = '#6b4a2e'; ctx.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 120; i++) {
      const x = Math.random() * 64; const c = 60 + Math.random() * 50;
      ctx.strokeStyle = `rgba(${c + 40},${c + 15},${c * 0.6},0.45)`; ctx.lineWidth = Math.random() * 1.5;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.bezierCurveTo(x + 3, 20, x - 3, 40, x + 1, 64); ctx.stroke();
    }
  });
}

/** Soft round sprite for smoke, dust and fire particles. */
export function softSprite(): THREE.CanvasTexture {
  const t = canvasTex(64, ctx => {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  }, false);
  return t;
}
