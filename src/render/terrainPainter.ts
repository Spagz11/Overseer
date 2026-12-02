import { hash2 } from '../sim/rng';
import type { Terrain } from '../sim/world/terrain';
import type { Tree } from '../sim/world/trees';
import { CROWN_RADIUS, type TreeAtlas, variantFor } from './treeArt';

/**
 * Paints the ground into chunk canvases: natural, muted, lit from the upper-left
 * (see docs/ART_DIRECTION.md). Tree crowns are separate sprites; only their soft cast
 * shadows are baked in here.
 */

export const TILE_PX = 16;
export const CHUNK_TILES = 32;
export const CHUNK_PX = TILE_PX * CHUNK_TILES;

type RGB = [number, number, number];

const C = {
  meadowDry: [134, 136, 84] as RGB,
  meadowLush: [86, 112, 54] as RGB,
  straw: [150, 142, 92] as RGB,
  deepGrass: [62, 86, 44] as RGB,
  forestFloor: [52, 60, 36] as RGB,
  leafLitter: [78, 66, 42] as RGB,
  rock: [128, 124, 112] as RGB,
  rockDark: [92, 90, 82] as RGB,
  mud: [104, 90, 64] as RGB,
  wetEarth: [74, 66, 48] as RGB,
  riverBed: [92, 94, 70] as RGB,
  waterMid: [58, 80, 74] as RGB,
  waterDeep: [36, 56, 60] as RGB,
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Wrapping value-noise table, sampled bilinearly. Much cheaper per pixel than simplex. */
export class NoiseTable {
  readonly data: Float32Array;
  constructor(readonly size: number, cell: number, seed: number, octaves = 3) {
    this.data = new Float32Array(size * size);
    let amp = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      const c = Math.max(1, Math.round(cell / 2 ** o));
      const g = Math.ceil(size / c);
      const s = seed + o * 7919;
      for (let y = 0; y < size; y++) {
        const fy = y / c;
        const y0 = Math.floor(fy);
        let ty = fy - y0;
        ty = ty * ty * (3 - 2 * ty);
        for (let x = 0; x < size; x++) {
          const fx = x / c;
          const x0 = Math.floor(fx);
          let tx = fx - x0;
          tx = tx * tx * (3 - 2 * tx);
          const a = hash2(x0 % g, y0 % g, s);
          const b = hash2((x0 + 1) % g, y0 % g, s);
          const cc = hash2(x0 % g, (y0 + 1) % g, s);
          const d = hash2((x0 + 1) % g, (y0 + 1) % g, s);
          this.data[y * size + x] += amp * lerp(lerp(a, b, tx), lerp(cc, d, tx), ty);
        }
      }
      norm += amp;
      amp *= 0.5;
    }
    for (let i = 0; i < this.data.length; i++) this.data[i] /= norm;
  }
  at(x: number, y: number): number {
    const s = this.size;
    return this.data[(((y | 0) % s) + s) % s * s + ((((x | 0) % s) + s) % s)];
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
  return lerp(
    lerp(field[y0 * size + x0], field[y0 * size + x1], tx),
    lerp(field[y1 * size + x0], field[y1 * size + x1], tx),
    ty,
  );
}

export interface PaintContext {
  terrain: Terrain;
  /** Bake hillshade and tree shadows (2D). The 3D view lights the ground itself. */
  lit: boolean;
  trees: Tree[];
  atlas: TreeAtlas | null;
  /** Trees bucketed by chunk index for fast lookup. */
  treesByChunk: Map<number, Tree[]>;
  waterSigned: Float32Array;
  gradX: Float32Array;
  gradY: Float32Array;
  patches: NoiseTable;
  mottle: NoiseTable;
  clumps: NoiseTable;
  flow: NoiseTable;
}

export function chunkKey(cx: number, cy: number) {
  return cy * 1024 + cx;
}

export function createPaintContext(terrain: Terrain, trees: Tree[], atlas: TreeAtlas | null, lit = true): PaintContext {
  const { size, height, riverDist, riverHalfWidth, seed } = terrain;
  const n = size * size;
  const waterSigned = new Float32Array(n);
  const gradX = new Float32Array(n);
  const gradY = new Float32Array(n);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      waterSigned[i] = riverDist[i] - riverHalfWidth[i];
      gradX[i] = (height[y * size + Math.min(size - 1, x + 1)] - height[y * size + Math.max(0, x - 1)]) / 2;
      gradY[i] = (height[Math.min(size - 1, y + 1) * size + x] - height[Math.max(0, y - 1) * size + x]) / 2;
    }
  }
  const treesByChunk = new Map<number, Tree[]>();
  for (const t of trees) {
    const k = chunkKey(Math.floor(t.x / CHUNK_TILES), Math.floor(t.y / CHUNK_TILES));
    let list = treesByChunk.get(k);
    if (!list) treesByChunk.set(k, (list = []));
    list.push(t);
  }
  return {
    terrain,
    lit,
    trees,
    atlas,
    treesByChunk,
    waterSigned,
    gradX,
    gradY,
    patches: new NoiseTable(256, 64, seed ^ 0x1234, 4),
    mottle: new NoiseTable(256, 10, seed ^ 0x2345, 3),
    clumps: new NoiseTable(256, 3, seed ^ 0x5678, 2),
    flow: new NoiseTable(256, 40, seed ^ 0x9abc, 3),
  };
}

// Light from the upper-left, fairly low in the sky.
const LIGHT = (() => {
  const v = [-0.62, -0.62, 0.48];
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
})();
const RELIEF = 46;

const land: RGB = [0, 0, 0];
const water: RGB = [0, 0, 0];

function landColor(pc: PaintContext, gx: number, gy: number, tx: number, ty: number, ws: number, out: RGB) {
  const { size, height, moisture, forest, rock } = pc.terrain;
  const h = bil(height, size, tx, ty);
  const m = bil(moisture, size, tx, ty);
  const f = bil(forest, size, tx, ty);
  const rk = bil(rock, size, tx, ty);
  const patch = pc.patches.at(gx, gy);
  const mottle = pc.mottle.at(gx, gy);
  const clump = pc.clumps.at(gx, gy);
  const grain = hash2(gx, gy, pc.terrain.seed);

  // Grass: dry ↔ lush by moisture, broken into natural patches.
  const lush = clamp01(m * 1.15 - 0.1 - Math.max(0, h - 0.6) * 0.8);
  let r = lerp(C.meadowDry[0], C.meadowLush[0], lush);
  let g = lerp(C.meadowDry[1], C.meadowLush[1], lush);
  let b = lerp(C.meadowDry[2], C.meadowLush[2], lush);
  const pStraw = smooth(0.6, 0.82, patch) * 0.35;
  const pDeep = (1 - smooth(0.22, 0.45, patch)) * 0.4;
  r = lerp(lerp(r, C.straw[0], pStraw), C.deepGrass[0], pDeep);
  g = lerp(lerp(g, C.straw[1], pStraw), C.deepGrass[1], pDeep);
  b = lerp(lerp(b, C.straw[2], pStraw), C.deepGrass[2], pDeep);

  // Grass clumps and tussocks: small darker tufts.
  const tuft = smooth(0.55, 0.8, clump) * 0.14;
  r *= 1 - tuft;
  g *= 1 - tuft * 0.8;
  b *= 1 - tuft;

  // Forest floor: dark, with patches of leaf litter.
  const ff = smooth(0.12, 0.6, f) * 0.9;
  const litter = smooth(0.45, 0.7, mottle) * 0.5;
  r = lerp(r, lerp(C.forestFloor[0], C.leafLitter[0], litter), ff);
  g = lerp(g, lerp(C.forestFloor[1], C.leafLitter[1], litter), ff);
  b = lerp(b, lerp(C.forestFloor[2], C.leafLitter[2], litter), ff);

  // Exposed rock on high ground.
  const rr = smooth(0.35, 0.75, rk + (mottle - 0.5) * 0.35);
  const rc = clump > 0.5 ? C.rock : C.rockDark;
  r = lerp(r, rc[0], rr);
  g = lerp(g, rc[1], rr);
  b = lerp(b, rc[2], rr);

  // Banks: wet dark earth at the waterline, drier mud above it.
  const mud = (1 - smooth(0.1, 1.2 + patch, ws)) * 0.85;
  const wet = 1 - smooth(0, 0.45, ws);
  r = lerp(lerp(r, C.mud[0], mud), C.wetEarth[0], wet);
  g = lerp(lerp(g, C.mud[1], mud), C.wetEarth[1], wet);
  b = lerp(lerp(b, C.mud[2], mud), C.wetEarth[2], wet);

  // Hillshade with warm lights and cool shadows.
  const gxv = bil(pc.gradX, size, tx, ty) * RELIEF;
  const gyv = bil(pc.gradY, size, tx, ty) * RELIEF;
  const nl = Math.hypot(gxv, gyv, 1);
  const lam = (-gxv * LIGHT[0] - gyv * LIGHT[1] + LIGHT[2]) / nl;
  const shade = pc.lit ? 0.76 + lam * 0.42 : 1;
  r *= shade;
  g *= shade;
  b *= shade;
  const warm = pc.lit ? Math.max(0, lam - 0.55) * 36 : 0;
  const cool = pc.lit ? Math.max(0, 0.45 - lam) * 26 : 0;
  r += warm - cool * 0.4;
  g += warm * 0.7 - cool * 0.1;
  b += cool * 0.6;

  // Fine natural variation (no directional strokes).
  const k = 0.95 + mottle * 0.08 + (grain - 0.5) * 0.07;
  r *= k;
  g *= k;
  b *= k;

  // A few wildflowers in lush open meadow.
  if (f < 0.1 && lush > 0.35 && rr < 0.2 && ws > 2 && grain > 0.9996) {
    const c = hash2(gy, gx, 77) < 0.5 ? [196, 186, 120] : [150, 120, 140];
    r = lerp(r, c[0], 0.3);
    g = lerp(g, c[1], 0.3);
    b = lerp(b, c[2], 0.3);
  }
  out[0] = r;
  out[1] = g;
  out[2] = b;
}

function waterColor(pc: PaintContext, gx: number, gy: number, ws: number, out: RGB) {
  // Shallow margins show a murky bed; the channel deepens to dark green-teal.
  const depth = -ws;
  const t1 = smooth(0, 0.7, depth);
  const t2 = smooth(0.5, 1.8, depth);
  let r = lerp(lerp(C.riverBed[0], C.waterMid[0], t1), C.waterDeep[0], t2);
  let g = lerp(lerp(C.riverBed[1], C.waterMid[1], t1), C.waterDeep[1], t2);
  let b = lerp(lerp(C.riverBed[2], C.waterMid[2], t1), C.waterDeep[2], t2);
  // Broad, soft variation from current and sky reflection; isotropic, no streaks.
  const flow = pc.flow.at(gx, gy);
  const k = 0.95 + flow * 0.1 + (hash2(gx, gy, 3) - 0.5) * 0.02;
  r *= k;
  g *= k;
  b *= k;
  const sky = smooth(0.62, 0.85, flow) * 0.12 * t1;
  r += (176 - r) * sky;
  g += (190 - g) * sky;
  b += (186 - b) * sky;
  out[0] = r;
  out[1] = g;
  out[2] = b;
}

/** Paint one chunk (cx, cy in chunk units) into a new canvas. */
export function paintChunk(pc: PaintContext, cx: number, cy: number): HTMLCanvasElement {
  const { size } = pc.terrain;
  const canvas = document.createElement('canvas');
  canvas.width = CHUNK_PX;
  canvas.height = CHUNK_PX;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(CHUNK_PX, CHUNK_PX);
  const data = img.data;
  const ox = cx * CHUNK_PX;
  const oy = cy * CHUNK_PX;

  for (let py = 0; py < CHUNK_PX; py++) {
    const gy = oy + py;
    const ty = (gy + 0.5) / TILE_PX;
    for (let px = 0; px < CHUNK_PX; px++) {
      const gx = ox + px;
      const tx = (gx + 0.5) / TILE_PX;
      const ws = bil(pc.waterSigned, size, tx, ty);
      let r: number, g: number, b: number;
      // Blend across the waterline for a smooth, anti-aliased shore.
      const wl = smooth(-0.12, 0.12, ws);
      if (wl >= 1) {
        landColor(pc, gx, gy, tx, ty, ws, land);
        [r, g, b] = land;
      } else if (wl <= 0) {
        waterColor(pc, gx, gy, ws, water);
        [r, g, b] = water;
      } else {
        landColor(pc, gx, gy, tx, ty, ws, land);
        waterColor(pc, gx, gy, ws, water);
        r = lerp(water[0], land[0], wl);
        g = lerp(water[1], land[1], wl);
        b = lerp(water[2], land[2], wl);
      }
      const o = (py * CHUNK_PX + px) * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  if (pc.lit && pc.atlas) paintTreeShadows(ctx, pc, cx, cy);
  return canvas;
}

/** Soft shadows cast to the lower-right by every tree that can reach this chunk. */
function paintTreeShadows(ctx: CanvasRenderingContext2D, pc: PaintContext, cx: number, cy: number) {
  const ox = cx * CHUNK_PX;
  const oy = cy * CHUNK_PX;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.globalAlpha = 0.5;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const list = pc.treesByChunk.get(chunkKey(cx + dx, cy + dy));
      if (!list) continue;
      for (const t of list) {
        const v = variantFor(pc.atlas!, t);
        const s = t.size;
        const w = v.shadow.width * s;
        const r = CROWN_RADIUS[t.species] * s;
        // Shadow falls away from the light; elongated a little along its direction.
        const x = t.x * TILE_PX - ox + r * 0.75;
        const y = t.y * TILE_PX - oy + r * 0.6;
        if (x + w < 0 || y + w < 0 || x - w > CHUNK_PX || y - w > CHUNK_PX) continue;
        ctx.drawImage(v.shadow, x - w * 0.58, y - w * 0.55, w * 1.16, w * 1.1);
      }
    }
  }
  ctx.restore();
}

/** Soft, tileable cloud-shadow texture (dark with noise-driven alpha). */
export function paintCloudShadows(seed: number): HTMLCanvasElement {
  const size = 256;
  const table = new NoiseTable(size, 64, seed ^ 0xc10d, 4);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    img.data[i * 4] = 20;
    img.data[i * 4 + 1] = 26;
    img.data[i * 4 + 2] = 34;
    img.data[i * 4 + 3] = smooth(0.5, 0.72, table.data[i]) * 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}
