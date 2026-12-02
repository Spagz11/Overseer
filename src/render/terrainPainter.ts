import { hash2 } from '../sim/rng';
import type { Terrain } from '../sim/world/terrain';

/**
 * Paints the terrain into chunk canvases with a painterly, muted, naturally lit look.
 * Light comes from the upper-left (see docs/ART_DIRECTION.md).
 */

export const TILE_PX = 16;
export const CHUNK_TILES = 32;
export const CHUNK_PX = TILE_PX * CHUNK_TILES;

type RGB = [number, number, number];

const C = {
  meadowDry: [136, 138, 86] as RGB,
  meadowLush: [84, 110, 56] as RGB,
  straw: [150, 142, 92] as RGB,
  deepGrass: [66, 88, 46] as RGB,
  forestFloor: [56, 68, 42] as RGB,
  rock: [132, 126, 112] as RGB,
  rockDark: [96, 92, 84] as RGB,
  mud: [118, 100, 72] as RGB,
  waterShallow: [92, 114, 102] as RGB,
  waterDeep: [46, 70, 74] as RGB,
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Wrapping value-noise table, sampled bilinearly. Much cheaper per pixel than simplex. */
class NoiseTable {
  readonly data: Float32Array;
  constructor(readonly size: number, cellX: number, cellY: number, seed: number, octaves = 3) {
    this.data = new Float32Array(size * size);
    let amp = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      const cx = Math.max(1, Math.round(cellX / 2 ** o));
      const cy = Math.max(1, Math.round(cellY / 2 ** o));
      const gx = Math.ceil(size / cx);
      const gy = Math.ceil(size / cy);
      for (let y = 0; y < size; y++) {
        const fy = y / cy;
        const y0 = Math.floor(fy);
        let ty = fy - y0;
        ty = ty * ty * (3 - 2 * ty);
        for (let x = 0; x < size; x++) {
          const fx = x / cx;
          const x0 = Math.floor(fx);
          let tx = fx - x0;
          tx = tx * tx * (3 - 2 * tx);
          const s = seed + o * 7919;
          const a = hash2(x0 % gx, y0 % gy, s);
          const b = hash2((x0 + 1) % gx, y0 % gy, s);
          const c = hash2(x0 % gx, (y0 + 1) % gy, s);
          const d = hash2((x0 + 1) % gx, (y0 + 1) % gy, s);
          this.data[y * size + x] += amp * lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
        }
      }
      norm += amp;
      amp *= 0.5;
    }
    for (let i = 0; i < this.data.length; i++) this.data[i] /= norm;
  }
  at(x: number, y: number): number {
    const s = this.size;
    const xi = ((x | 0) % s + s) % s;
    const yi = ((y | 0) % s + s) % s;
    return this.data[yi * s + xi];
  }
}

/** Bilinear sample of a per-tile field at fractional tile coords. */
function bil(field: Float32Array, size: number, x: number, y: number): number {
  x -= 0.5;
  y -= 0.5;
  const x0 = Math.max(0, Math.min(size - 1, Math.floor(x)));
  const y0 = Math.max(0, Math.min(size - 1, Math.floor(y)));
  const x1 = Math.min(size - 1, x0 + 1);
  const y1 = Math.min(size - 1, y0 + 1);
  const tx = clamp01(x - x0);
  const ty = clamp01(y - y0);
  const a = field[y0 * size + x0];
  const b = field[y0 * size + x1];
  const c = field[y1 * size + x0];
  const d = field[y1 * size + x1];
  return lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
}

export interface PaintContext {
  terrain: Terrain;
  waterSigned: Float32Array;
  gradX: Float32Array;
  gradY: Float32Array;
  patches: NoiseTable;
  grain: NoiseTable;
  strokes: NoiseTable;
  ripples: NoiseTable;
}

export function createPaintContext(terrain: Terrain): PaintContext {
  const { size, height, riverDist, riverHalfWidth, seed } = terrain;
  const n = size * size;
  const waterSigned = new Float32Array(n);
  const gradX = new Float32Array(n);
  const gradY = new Float32Array(n);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      waterSigned[i] = riverDist[i] - riverHalfWidth[i];
      const xl = height[y * size + Math.max(0, x - 1)];
      const xr = height[y * size + Math.min(size - 1, x + 1)];
      const yu = height[Math.max(0, y - 1) * size + x];
      const yd = height[Math.min(size - 1, y + 1) * size + x];
      gradX[i] = (xr - xl) / 2;
      gradY[i] = (yd - yu) / 2;
    }
  }
  return {
    terrain,
    waterSigned,
    gradX,
    gradY,
    patches: new NoiseTable(256, 64, 64, seed ^ 0x1234, 4),
    grain: new NoiseTable(256, 4, 4, seed ^ 0x5678, 2),
    strokes: new NoiseTable(256, 2, 14, seed ^ 0x9abc, 2),
    ripples: new NoiseTable(256, 3, 24, seed ^ 0xdef0, 2),
  };
}

// Light from the upper-left, fairly low in the sky (long, soft shadows).
const LIGHT = (() => {
  const v = [-0.62, -0.62, 0.48];
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
})();
const RELIEF = 46; // vertical exaggeration for hillshading

/** Paint one chunk (cx, cy in chunk units) into a new canvas. */
export function paintChunk(pc: PaintContext, cx: number, cy: number): HTMLCanvasElement {
  const { terrain } = pc;
  const { size, height, moisture, forest, rock, seed } = terrain;
  const canvas = document.createElement('canvas');
  canvas.width = CHUNK_PX;
  canvas.height = CHUNK_PX;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(CHUNK_PX, CHUNK_PX);
  const data = img.data;

  const ox = cx * CHUNK_PX;
  const oy = cy * CHUNK_PX;
  // Brush strokes run diagonally (down-right), like a painter's hatching.
  const ca = Math.cos(0.6);
  const sa = Math.sin(0.6);

  for (let py = 0; py < CHUNK_PX; py++) {
    const gy = oy + py;
    const ty = (gy + 0.5) / TILE_PX;
    for (let px = 0; px < CHUNK_PX; px++) {
      const gx = ox + px;
      const tx = (gx + 0.5) / TILE_PX;

      const h = bil(height, size, tx, ty);
      const m = bil(moisture, size, tx, ty);
      const f = bil(forest, size, tx, ty);
      const rk = bil(rock, size, tx, ty);
      const ws = bil(pc.waterSigned, size, tx, ty);

      const patch = pc.patches.at(gx, gy);
      const grain = pc.grain.at(gx, gy);
      const stroke = pc.strokes.at(gx * ca - gy * sa, gx * sa + gy * ca);

      let r: number, g: number, b: number;

      if (ws < 0) {
        // Water: deeper towards the centre, long ripples along the flow.
        const depth = smooth(0, 1.4, -ws);
        const rip = pc.ripples.at(gx, gy);
        r = lerp(C.waterShallow[0], C.waterDeep[0], depth);
        g = lerp(C.waterShallow[1], C.waterDeep[1], depth);
        b = lerp(C.waterShallow[2], C.waterDeep[2], depth);
        const k = 0.94 + rip * 0.12;
        r *= k;
        g *= k;
        b *= k;
        // Sky glint and a soft bright edge along the bank.
        const glint = smooth(0.72, 0.9, rip) * 0.35;
        const edge = 1 - smooth(0, 0.25, -ws);
        r += (205 - r) * (glint * 0.4 + edge * 0.35);
        g += (210 - g) * (glint * 0.4 + edge * 0.35);
        b += (196 - b) * (glint * 0.4 + edge * 0.35);
      } else {
        // Grass: dry ↔ lush by moisture, broken into painterly patches.
        const lush = clamp01(m * 1.15 - 0.1 - Math.max(0, h - 0.6) * 0.8);
        r = lerp(C.meadowDry[0], C.meadowLush[0], lush);
        g = lerp(C.meadowDry[1], C.meadowLush[1], lush);
        b = lerp(C.meadowDry[2], C.meadowLush[2], lush);
        const pStraw = smooth(0.6, 0.82, patch) * 0.35;
        const pDeep = (1 - smooth(0.22, 0.45, patch)) * 0.4;
        r = lerp(lerp(r, C.straw[0], pStraw), C.deepGrass[0], pDeep);
        g = lerp(lerp(g, C.straw[1], pStraw), C.deepGrass[1], pDeep);
        b = lerp(lerp(b, C.straw[2], pStraw), C.deepGrass[2], pDeep);

        // Forest floor under tree cover.
        const ff = smooth(0.15, 0.7, f) * 0.85;
        r = lerp(r, C.forestFloor[0], ff);
        g = lerp(g, C.forestFloor[1], ff);
        b = lerp(b, C.forestFloor[2], ff);

        // Exposed rock on high ground.
        const rr = smooth(0.35, 0.75, rk + (grain - 0.5) * 0.3);
        const rc = grain > 0.55 ? C.rock : C.rockDark;
        r = lerp(r, rc[0], rr);
        g = lerp(g, rc[1], rr);
        b = lerp(b, rc[2], rr);

        // Muddy banks.
        const mud = (1 - smooth(0, 1.3 + patch * 0.8, ws)) * 0.9;
        r = lerp(r, C.mud[0], mud);
        g = lerp(g, C.mud[1], mud);
        b = lerp(b, C.mud[2], mud);

        // Hillshade (lambert) with warm lights and cool shadows.
        const gxv = bil(pc.gradX, size, tx, ty) * RELIEF;
        const gyv = bil(pc.gradY, size, tx, ty) * RELIEF;
        const nl = Math.hypot(gxv, gyv, 1);
        const lam = (-gxv * LIGHT[0] - gyv * LIGHT[1] + LIGHT[2]) / nl;
        const shade = 0.7 + lam * 0.5;
        r *= shade;
        g *= shade;
        b *= shade;
        const warm = Math.max(0, lam - 0.55) * 40;
        const cool = Math.max(0, 0.45 - lam) * 30;
        r += warm - cool * 0.4;
        g += warm * 0.7 - cool * 0.1;
        b += cool * 0.6;

        // Brush strokes and fine grain.
        const k = 0.975 + stroke * 0.05 + (grain - 0.5) * 0.07;
        r *= k;
        g *= k;
        b *= k;
      }

      const o = (py * CHUNK_PX + px) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  paintDabs(ctx, data, seed, cx, cy);
  paintVegetation(ctx, pc, cx, cy);
  return canvas;
}

/** Scatter soft, angled brush dabs sampled from the underlying colour for a hand-painted feel. */
function paintDabs(ctx: CanvasRenderingContext2D, data: Uint8ClampedArray, seed: number, cx: number, cy: number) {
  const count = 3500;
  const s = seed ^ (cx * 73856093) ^ (cy * 19349663);
  ctx.save();
  for (let k = 0; k < count; k++) {
    const x = hash2(k, 1, s) * CHUNK_PX;
    const y = hash2(k, 2, s) * CHUNK_PX;
    const o = ((y | 0) * CHUNK_PX + (x | 0)) * 4;
    const j = (hash2(k, 3, s) - 0.5) * 16;
    ctx.fillStyle = `rgba(${data[o] + j | 0},${data[o + 1] + j | 0},${data[o + 2] + j * 0.6 | 0},0.22)`;
    ctx.beginPath();
    ctx.ellipse(x, y, 1.5 + hash2(k, 4, s) * 2.5, 1 + hash2(k, 5, s) * 1.2, 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

interface TreeSpec {
  x: number;
  y: number;
  r: number;
  conifer: boolean;
  bush: boolean;
  hue: number;
  id: number;
}

/** Collect trees whose crowns could overlap this chunk (deterministic per tile). */
function treesForChunk(pc: PaintContext, cx: number, cy: number): TreeSpec[] {
  const { size, forest, height, seed } = pc.terrain;
  const out: TreeSpec[] = [];
  const t0x = cx * CHUNK_TILES - 2;
  const t0y = cy * CHUNK_TILES - 2;
  for (let ty = t0y; ty < t0y + CHUNK_TILES + 4; ty++) {
    for (let tx = t0x; tx < t0x + CHUNK_TILES + 4; tx++) {
      if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
      const i = ty * size + tx;
      if (pc.waterSigned[i] < 1.2) continue;
      const f = forest[i];
      const h0 = hash2(tx, ty, seed ^ 0x7ee);
      let count = 0;
      let bush = false;
      if (f > 0.12) count = Math.floor(f * 3.6 + h0);
      else if (h0 < 0.008) count = 1; // lone meadow tree
      else if (h0 > 0.975) {
        count = 1;
        bush = true;
      }
      const coniferZone = height[i] > 0.52 || pc.patches.at(tx * 7, ty * 7) > 0.62;
      for (let k = 0; k < count; k++) {
        const hx = hash2(tx, ty, seed + 31 * (k + 1));
        const hy = hash2(ty, tx, seed + 57 * (k + 1));
        const hs = hash2(tx + k, ty - k, seed + 97);
        const conifer = !bush && (coniferZone ? hs > 0.25 : hs > 0.85);
        const r = bush ? 3 + hs * 2 : conifer ? 6 + hs * 4 : 8 + hs * 5;
        out.push({
          x: (tx + hx) * TILE_PX - cx * CHUNK_PX,
          y: (ty + hy) * TILE_PX - cy * CHUNK_PX,
          r,
          conifer,
          bush,
          hue: hash2(tx * 3 + k, ty * 5, seed + 11),
          id: i * 4 + k,
        });
      }
    }
  }
  out.sort((a, b) => a.y - b.y);
  return out;
}

function paintVegetation(ctx: CanvasRenderingContext2D, pc: PaintContext, cx: number, cy: number) {
  const trees = treesForChunk(pc, cx, cy);
  const seed = pc.terrain.seed;

  // Shadows first, cast to the lower-right.
  ctx.fillStyle = 'rgba(18, 24, 14, 0.30)';
  for (const t of trees) {
    ctx.beginPath();
    ctx.ellipse(t.x + t.r * 0.75, t.y + t.r * 0.6, t.r * 1.1, t.r * 0.8, 0.6, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const t of trees) {
    if (t.conifer) drawConifer(ctx, t, seed);
    else drawBroadleaf(ctx, t, seed);
  }
}

function rgb(c: RGB, k = 1, a = 1) {
  return `rgba(${(c[0] * k) | 0},${(c[1] * k) | 0},${(c[2] * k) | 0},${a})`;
}

function drawBroadleaf(ctx: CanvasRenderingContext2D, t: TreeSpec, seed: number) {
  // Oak/beech greens, with occasional yellower or redder individuals.
  const base: RGB = t.hue < 0.15 ? [92, 100, 46] : t.hue > 0.9 ? [84, 82, 44] : [58, 82, 40];
  const { x, y, r } = t;
  ctx.fillStyle = rgb(base, 0.62);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  // Lumpy crown built from overlapping blobs.
  const blobs = t.bush ? 3 : 6;
  for (let k = 0; k < blobs; k++) {
    const a = hash2(t.id, k, seed) * Math.PI * 2;
    const d = r * 0.45 * hash2(k, t.id, seed);
    ctx.fillStyle = rgb(base, 0.85 + hash2(t.id, k + 9, seed) * 0.2);
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, r * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }
  // Sunlit side (upper-left).
  for (let k = 0; k < 3; k++) {
    const jx = (hash2(t.id, k + 20, seed) - 0.5) * r * 0.5;
    const jy = (hash2(t.id, k + 30, seed) - 0.5) * r * 0.5;
    ctx.fillStyle = rgb([base[0] + 50, base[1] + 48, base[2] + 18], 1, 0.55);
    ctx.beginPath();
    ctx.arc(x - r * 0.32 + jx, y - r * 0.34 + jy, r * 0.32, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawConifer(ctx: CanvasRenderingContext2D, t: TreeSpec, seed: number) {
  const { x, y, r } = t;
  const base: RGB = t.hue > 0.5 ? [40, 62, 46] : [46, 66, 40];
  const points = 10;
  ctx.fillStyle = rgb(base, 0.8);
  ctx.beginPath();
  for (let k = 0; k < points * 2; k++) {
    const a = (k / (points * 2)) * Math.PI * 2;
    const rr = k % 2 === 0 ? r : r * (0.62 + hash2(t.id, k, seed) * 0.15);
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    if (k === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = rgb(base, 1.05);
  ctx.beginPath();
  ctx.arc(x, y, r * 0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = rgb([base[0] + 40, base[1] + 44, base[2] + 22], 1, 0.6);
  ctx.beginPath();
  ctx.arc(x - r * 0.28, y - r * 0.3, r * 0.3, 0, Math.PI * 2);
  ctx.fill();
  // Tip of the tree.
  ctx.fillStyle = rgb(base, 0.6, 0.8);
  ctx.beginPath();
  ctx.arc(x + r * 0.05, y + r * 0.05, r * 0.12, 0, Math.PI * 2);
  ctx.fill();
}

/** Soft, tileable cloud-shadow texture (dark with noise-driven alpha). */
export function paintCloudShadows(seed: number): HTMLCanvasElement {
  const size = 256;
  const table = new NoiseTable(size, 64, 64, seed ^ 0xc10d, 4);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = table.data[i];
    const a = smooth(0.5, 0.72, v);
    img.data[i * 4] = 20;
    img.data[i * 4 + 1] = 26;
    img.data[i * 4 + 2] = 34;
    img.data[i * 4 + 3] = a * 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
