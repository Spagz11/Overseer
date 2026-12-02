import { createNoise2D, type NoiseFunction2D } from 'simplex-noise';
import { createRng, hash2 } from '../rng';

/**
 * Terrain for one region. Pure data: no rendering, no DOM.
 * All per-tile fields are row-major Float32Arrays of length size*size, index = y*size + x.
 *
 * Scale: one tile is roughly 4 m × 4 m, so a 160-tile region is about 640 m across.
 */
export interface Terrain {
  seed: number;
  size: number;
  /** 0..1 elevation (water surface sits at WATER_LEVEL inside the river). */
  height: Float32Array;
  /** 0..1 ground wetness. */
  moisture: Float32Array;
  /** 0..1 tree cover. */
  forest: Float32Array;
  /** 0..1 exposed rock. */
  rock: Float32Array;
  /** 0..1 how good the soil is for crops. */
  fertility: Float32Array;
  /** Distance to the river centre line, in tiles. */
  riverDist: Float32Array;
  /** Half-width of the river at each tile's row, in tiles. */
  riverHalfWidth: Float32Array;
  /** Suggested starting clearing (tile coordinates). */
  start: { x: number; y: number };
}

export type TileKind = 'water' | 'shore' | 'meadow' | 'forest' | 'rock';

export const DEFAULT_SIZE = 160;

/** Height of the river surface. */
export const WATER_LEVEL = 0.22;

function fbm(noise: NoiseFunction2D, x: number, y: number, octaves: number, lacunarity = 2, gain = 0.5): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(x * freq, y * freq);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm; // -1..1
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function generateTerrain(seed: number, size = DEFAULT_SIZE): Terrain {
  const rng = createRng(seed);
  const nHeight = createNoise2D(rng);
  const nMoist = createNoise2D(rng);
  const nForest = createNoise2D(rng);
  const nRiver = createNoise2D(rng);
  const nRock = createNoise2D(rng);

  const n = size * size;
  const height = new Float32Array(n);
  const moisture = new Float32Array(n);
  const forest = new Float32Array(n);
  const rock = new Float32Array(n);
  const fertility = new Float32Array(n);
  const riverDist = new Float32Array(n);
  const riverHalfWidth = new Float32Array(n);

  // River: meanders top → bottom. Its centre x for each row comes from 1D noise.
  const riverBase = size * (0.3 + rng() * 0.4);
  const riverCx = new Float32Array(size);
  const riverW = new Float32Array(size);
  for (let y = 0; y < size; y++) {
    riverCx[y] = riverBase + fbm(nRiver, y * 0.012, 0.5, 3) * size * 0.22;
    // Widens slightly downstream.
    riverW[y] = 1.6 + (y / size) * 1.4 + fbm(nRiver, y * 0.05, 7.3, 2) * 0.5;
  }

  // Tilt: land generally rises away from the river so it sits in a valley.
  const slopeDir = rng() < 0.5 ? -1 : 1;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const nx = x / size;
      const ny = y / size;

      // Horizontal distance to the river is a good approximation for a mostly vertical river,
      // but correct it for local river angle so bends don't get thin.
      const cx = riverCx[y];
      const dxdy = (riverCx[Math.min(size - 1, y + 1)] - riverCx[Math.max(0, y - 1)]) / 2;
      const dist = Math.abs(x - cx) / Math.sqrt(1 + dxdy * dxdy);
      riverDist[i] = dist;
      riverHalfWidth[i] = riverW[y];

      let h = fbm(nHeight, nx * 3.2, ny * 3.2, 5) * 0.5 + 0.5; // 0..1
      h = h * 0.75 + 0.25 * smoothstep(0, size * 0.6, dist); // valley shape
      h += slopeDir * (nx - 0.5) * 0.08;
      // Carve river channel and soft banks.
      const valley = smoothstep(riverW[y], riverW[y] + 10, dist);
      h = WATER_LEVEL - 0.04 + (h - (WATER_LEVEL - 0.04)) * valley;
      if (dist < riverW[y]) h = Math.min(h, WATER_LEVEL - 0.02 - 0.05 * (1 - dist / riverW[y]));
      h = Math.min(1, Math.max(0, h));
      height[i] = h;

      // Moisture: noise plus river proximity.
      let m = fbm(nMoist, nx * 4, ny * 4, 4) * 0.5 + 0.5;
      m = m * 0.65 + 0.45 * (1 - smoothstep(0, 14, dist));
      m = Math.min(1, Math.max(0, m));
      moisture[i] = m;

      // Rock: high ground with rocky noise.
      const r = fbm(nRock, nx * 9, ny * 9, 3) * 0.5 + 0.5;
      rock[i] = smoothstep(0.62, 0.82, h * 0.7 + r * 0.45);

      // Forest: large patches, likes moisture, avoids water and bare rock.
      const f = fbm(nForest, nx * 5, ny * 5, 5) * 0.5 + 0.5;
      let fc = smoothstep(0.48, 0.62, f + (m - 0.5) * 0.25);
      fc *= 1 - rock[i] * 0.9;
      fc *= smoothstep(riverW[y] + 0.5, riverW[y] + 3, dist);
      forest[i] = fc;
    }
  }

  // Pick a starting clearing: flat, near (not in) the river, low forest, not rocky.
  let best = { x: size >> 1, y: size >> 1 };
  let bestScore = -Infinity;
  const margin = Math.floor(size * 0.2);
  for (let y = margin; y < size - margin; y += 2) {
    for (let x = margin; x < size - margin; x += 2) {
      const i = y * size + x;
      const d = riverDist[i];
      if (d < riverHalfWidth[i] + 4) continue;
      const nearRiver = 1 - smoothstep(6, 30, d);
      const centred = 1 - Math.hypot(x / size - 0.5, y / size - 0.5) * 1.6;
      const slope = Math.abs(height[i] - height[Math.min(n - 1, i + 1)]) + Math.abs(height[i] - height[Math.min(n - 1, i + size)]);
      const score = nearRiver * 2 + centred - forest[i] * 1.5 - rock[i] * 2 - slope * 40;
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
  }

  // Thin the forest around the start into a natural clearing.
  const clearR = 14;
  for (let y = Math.max(0, best.y - clearR - 4); y < Math.min(size, best.y + clearR + 4); y++) {
    for (let x = Math.max(0, best.x - clearR - 4); x < Math.min(size, best.x + clearR + 4); x++) {
      const i = y * size + x;
      const d = Math.hypot(x - best.x, y - best.y) + (hash2(x, y, seed) - 0.5) * 5;
      forest[i] *= smoothstep(clearR * 0.6, clearR + 3, d);
    }
  }

  for (let i = 0; i < n; i++) {
    const water = riverDist[i] < riverHalfWidth[i];
    fertility[i] = water ? 0 : Math.max(0, moisture[i] * 0.7 + 0.3 - rock[i] - Math.max(0, height[i] - 0.7));
  }

  return { seed, size, height, moisture, forest, rock, fertility, riverDist, riverHalfWidth, start: best };
}

export function tileKind(t: Terrain, x: number, y: number): TileKind {
  const i = y * t.size + x;
  if (t.riverDist[i] < t.riverHalfWidth[i]) return 'water';
  if (t.riverDist[i] < t.riverHalfWidth[i] + 1.2) return 'shore';
  if (t.rock[i] > 0.5) return 'rock';
  if (t.forest[i] > 0.45) return 'forest';
  return 'meadow';
}

/** Elevation in metres for display (0..~60 m above the river). */
export function elevationMetres(t: Terrain, x: number, y: number): number {
  return Math.max(0, (t.height[y * t.size + x] - WATER_LEVEL) * 80);
}

/** Bilinear sample of a per-tile field at fractional tile coordinates. */
export function sampleField(t: Terrain, field: Float32Array, x: number, y: number): number {
  const size = t.size;
  x -= 0.5;
  y -= 0.5;
  const x0 = Math.max(0, Math.min(size - 1, Math.floor(x)));
  const y0 = Math.max(0, Math.min(size - 1, Math.floor(y)));
  const x1 = Math.min(size - 1, x0 + 1);
  const y1 = Math.min(size - 1, y0 + 1);
  const tx = Math.min(1, Math.max(0, x - x0));
  const ty = Math.min(1, Math.max(0, y - y0));
  const a = field[y0 * size + x0] + (field[y0 * size + x1] - field[y0 * size + x0]) * tx;
  const b = field[y1 * size + x0] + (field[y1 * size + x1] - field[y1 * size + x0]) * tx;
  return a + (b - a) * ty;
}

/** Ground elevation in tile units (1 tile ≈ 4 m) for 3D: river carved below the bank. */
export function groundHeight(t: Terrain, x: number, y: number): number {
  const h = (sampleField(t, t.height, x, y) - WATER_LEVEL) * 20;
  const ws = sampleField(t, t.riverDist, x, y) - sampleField(t, t.riverHalfWidth, x, y);
  const carve = ws < 0.6 ? Math.min(1, (0.6 - ws) / 1.4) : 0;
  return h - carve * carve * (3 - 2 * carve) * 0.9;
}

/** Height of the river surface in tile units. */
export const RIVER_SURFACE = (-0.04 * 20) - 0.18;
