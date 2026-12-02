import { hash2 } from '../rng';
import type { Terrain } from './terrain';

/**
 * Individual trees. Pure data: positions and species live in the simulation because
 * woodcutters will later fell specific trees and forests will regrow.
 */
export type Species = 'oak' | 'beech' | 'birch' | 'spruce' | 'pine' | 'shrub';

export interface Tree {
  /** Position in tile units (fractional). */
  x: number;
  y: number;
  species: Species;
  /** Maturity / size multiplier, ~0.55 (young) .. 1.25 (old). */
  size: number;
  /** Stable per-tree random value for visual variation. */
  rand: number;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function placeTrees(t: Terrain): Tree[] {
  const { size, forest, height, moisture, riverDist, riverHalfWidth, seed } = t;
  const trees: Tree[] = [];
  for (let ty = 0; ty < size; ty++) {
    for (let tx = 0; tx < size; tx++) {
      const i = ty * size + tx;
      const bankDist = riverDist[i] - riverHalfWidth[i];
      if (bankDist < 1.0) continue;
      const f = forest[i];
      const h0 = hash2(tx, ty, seed ^ 0x7ee);

      let count = 0;
      if (f > 0.08) count = Math.floor(f * 1.35 + h0 * 0.9);
      else if (h0 < 0.006) count = 1; // lone meadow tree
      // Shrubs along forest edges and riverbanks.
      const edge = f > 0.05 && f < 0.35;
      const shrubChance = edge ? 0.12 : bankDist < 3 ? 0.08 : 0.012;

      // Species mix: conifers on high ground and in cool pockets, birch near water.
      const conifer = smooth(0.45, 0.6, height[i]) + smooth(0.6, 0.75, hash2(tx >> 3, ty >> 3, seed ^ 0xc0f)) * 0.6;
      for (let k = 0; k < count; k++) {
        const r1 = hash2(tx * 7 + k, ty * 13 - k, seed + 101);
        const r2 = hash2(tx * 11 - k, ty * 3 + k, seed + 202);
        const r3 = hash2(tx + 17 * k, ty + 29 * k, seed + 303);
        const r4 = hash2(tx - 5 * k, ty + 3 * k, seed + 404);
        let species: Species;
        if (r3 < conifer * 0.85) species = r4 < 0.7 ? 'spruce' : 'pine';
        else if (bankDist < 6 || (moisture[i] > 0.7 && r4 < 0.35)) species = r4 < 0.6 ? 'birch' : 'oak';
        else species = r4 < 0.5 ? 'oak' : r4 < 0.85 ? 'beech' : 'birch';
        // Denser forest → older, larger trees; edges have younger growth.
        const size = 0.55 + 0.45 * smooth(0.1, 0.7, f) * (0.6 + r1 * 0.4) + r2 * 0.3;
        trees.push({ x: tx + r1, y: ty + r2, species, size, rand: r4 });
      }
      if (hash2(ty, tx, seed ^ 0x5b) < shrubChance) {
        trees.push({
          x: tx + hash2(tx, ty, seed + 505),
          y: ty + hash2(tx, ty, seed + 606),
          species: 'shrub',
          size: 0.6 + hash2(tx, ty, seed + 707) * 0.6,
          rand: hash2(tx, ty, seed + 808),
        });
      }
    }
  }
  return trees;
}
