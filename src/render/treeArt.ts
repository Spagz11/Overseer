import { createRng, hash2 } from '../sim/rng';
import type { Species, Tree } from '../sim/world/trees';

/**
 * Procedurally painted top-down tree crowns, generated once into a texture atlas.
 *
 * Each broadleaf crown is a dome built from many overlapping leaf clumps, each clump
 * bumpy with leaf-scale noise. A height field is computed per pixel, then lit from the
 * upper-left with cavity darkening between clumps, so crowns read as volumetric foliage
 * rather than flat discs. Conifers use a radial branch/tier structure instead.
 */

/** Art pixels per world pixel: crowns stay crisp when zoomed in. */
export const ART_SCALE = 4;

/** Crown radius in world pixels for a size-1 tree (16 world px = 1 tile ≈ 4 m). */
export const CROWN_RADIUS: Record<Species, number> = {
  oak: 19,
  beech: 17,
  birch: 11,
  spruce: 11,
  pine: 13,
  shrub: 6,
};

const VARIANTS: Record<Species, number> = { oak: 6, beech: 5, birch: 4, spruce: 6, pine: 4, shrub: 4 };

type RGB = [number, number, number];
interface Palette {
  deep: RGB;
  dark: RGB;
  mid: RGB;
  light: RGB;
}

const PALETTES: Record<Species, Palette[]> = {
  oak: [
    { deep: [16, 26, 14], dark: [34, 52, 24], mid: [70, 94, 40], light: [138, 156, 76] },
    { deep: [18, 26, 12], dark: [40, 54, 24], mid: [80, 96, 42], light: [150, 160, 80] },
  ],
  beech: [
    { deep: [16, 28, 14], dark: [36, 58, 26], mid: [78, 106, 44], light: [156, 176, 88] },
    { deep: [18, 28, 14], dark: [42, 60, 26], mid: [88, 110, 46], light: [168, 180, 92] },
  ],
  birch: [
    { deep: [22, 32, 16], dark: [52, 70, 30], mid: [108, 132, 58], light: [184, 194, 110] },
  ],
  spruce: [
    { deep: [10, 20, 16], dark: [22, 40, 30], mid: [44, 68, 48], light: [96, 122, 86] },
    { deep: [12, 22, 16], dark: [26, 44, 30], mid: [50, 72, 46], light: [104, 126, 84] },
  ],
  pine: [{ deep: [14, 24, 18], dark: [30, 48, 34], mid: [58, 82, 56], light: [120, 140, 96] }],
  shrub: [
    { deep: [18, 26, 14], dark: [40, 56, 26], mid: [80, 100, 44], light: [146, 160, 82] },
    { deep: [20, 26, 14], dark: [48, 56, 28], mid: [92, 100, 50], light: [156, 160, 90] },
  ],
};

export interface TreeVariant {
  species: Species;
  /** Frame in the atlas. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Soft silhouette (world scale) used to bake cast shadows into the ground. */
  shadow: HTMLCanvasElement;
}

export interface TreeAtlas {
  canvas: HTMLCanvasElement;
  variants: Record<Species, TreeVariant[]>;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// Light from the upper-left and fairly low (matches terrain hillshade).
const L = (() => {
  const v = [-0.58, -0.58, 0.57];
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
})();

/** Smooth value noise at a given cell size, seeded. */
function vnoise(x: number, y: number, cell: number, seed: number): number {
  const fx = x / cell;
  const fy = y / cell;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  let tx = fx - x0;
  let ty = fy - y0;
  tx = tx * tx * (3 - 2 * tx);
  ty = ty * ty * (3 - 2 * ty);
  const a = hash2(x0, y0, seed);
  const b = hash2(x0 + 1, y0, seed);
  const c = hash2(x0, y0 + 1, seed);
  const d = hash2(x0 + 1, y0 + 1, seed);
  return lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
}

function ramp(p: Palette, v: number): RGB {
  // v: 0 (deep shadow) .. 1 (sunlit)
  if (v < 0.33) {
    const t = v / 0.33;
    return [lerp(p.deep[0], p.dark[0], t), lerp(p.deep[1], p.dark[1], t), lerp(p.deep[2], p.dark[2], t)];
  }
  if (v < 0.7) {
    const t = (v - 0.33) / 0.37;
    return [lerp(p.dark[0], p.mid[0], t), lerp(p.dark[1], p.mid[1], t), lerp(p.dark[2], p.mid[2], t)];
  }
  const t = (v - 0.7) / 0.3;
  return [lerp(p.mid[0], p.light[0], t), lerp(p.mid[1], p.light[1], t), lerp(p.mid[2], p.light[2], t)];
}

interface Shape {
  /** Height field (0 = transparent). */
  h: Float32Array;
  /** Coverage 0..1. */
  a: Float32Array;
}

/** Broadleaf / clumpy crowns (oak, beech, birch, pine, shrub). */
function broadleafShape(S: number, R: number, seed: number, opts: { clumps: number; clumpR: [number, number]; spread: number; holes: number; leaf: number }): Shape {
  const rng = createRng(seed);
  const c = S / 2;
  const clumps: { x: number; y: number; r: number; base: number }[] = [];
  clumps.push({ x: c, y: c, r: R * 0.5, base: R * 0.35 });
  for (let k = 0; k < opts.clumps; k++) {
    const ang = rng() * Math.PI * 2;
    const d = R * opts.spread * Math.sqrt(rng());
    const r = R * lerp(opts.clumpR[0], opts.clumpR[1], rng());
    const x = c + Math.cos(ang) * d;
    const y = c + Math.sin(ang) * d;
    // Clumps near the centre sit higher: the crown is a dome.
    const base = (1 - d / R) * R * 0.35;
    clumps.push({ x, y, r, base });
  }
  const h = new Float32Array(S * S);
  const a = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let best = -Infinity;
      let sd = -Infinity; // signed distance inside the union of clumps
      for (const k of clumps) {
        const dx = x - k.x;
        const dy = y - k.y;
        const d2 = dx * dx + dy * dy;
        const inside = k.r - Math.sqrt(d2);
        if (inside > sd) sd = inside;
        if (d2 < k.r * k.r) {
          const cap = k.base + Math.sqrt(k.r * k.r - d2);
          if (cap > best) best = cap;
        }
      }
      const leafFine = vnoise(x, y, opts.leaf, seed + 1);
      const leafMid = vnoise(x, y, opts.leaf * 2.6, seed + 2);
      // Ragged leafy edge and the odd gap in the canopy.
      const edge = sd + (leafFine - 0.5) * opts.leaf * 2.2 + (leafMid - 0.5) * opts.leaf * 3;
      let cov = smooth(-0.8, 1.2, edge);
      const hole = vnoise(x, y, opts.leaf * 1.7, seed + 3);
      if (hole < opts.holes && sd < R * 0.6) cov *= smooth(opts.holes - 0.06, opts.holes, hole);
      const i = y * S + x;
      a[i] = cov;
      h[i] = cov > 0 ? Math.max(0, best) + (leafFine - 0.5) * opts.leaf * 1.0 + (leafMid - 0.5) * opts.leaf * 2.6 : 0;
    }
  }
  return { h, a };
}

/** Conifer seen from above: a cone of drooping branch tiers radiating from the top. */
function coniferShape(S: number, R: number, seed: number): Shape {
  const rng = createRng(seed);
  const c = S / 2;
  const branches = 13 + Math.floor(rng() * 6);
  const twist = rng() * Math.PI * 2;
  const tiers = 4 + Math.floor(rng() * 2);
  const h = new Float32Array(S * S);
  const a = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = x - c;
      const dy = y - c;
      const d = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx) + twist;
      const tierPos = (d / R) * tiers + (vnoise(x, y, 9, seed + 4) - 0.5) * 0.8;
      const tier = Math.floor(tierPos);
      // Branches wander and vary in length so the crown doesn't look machine-made.
      const wobble = (vnoise(d * 0.6, ang * 6, 5, seed + 5) - 0.5) * 0.9;
      const phase = (ang / (Math.PI * 2)) * branches + tier * 0.5 + hash2(tier, 0, seed) * 0.3 + wobble;
      const ridge = 0.5 + 0.5 * Math.cos(phase * Math.PI * 2);
      const needle = vnoise(x, y, 2.4, seed + 1);
      const clump = vnoise(x, y, 7, seed + 6);
      const len = 0.85 + 0.3 * hash2(Math.floor(phase), tier, seed + 7);
      const outline = R * (0.7 + 0.3 * Math.pow(ridge, 0.8)) * Math.min(1, len) * (0.9 + 0.12 * clump);
      const edge = outline - d + (needle - 0.5) * 5 + (clump - 0.5) * 6;
      const cov = smooth(-0.8, 1.4, edge);
      const droop = smooth(0.2, 1, tierPos - tier) * R * 0.06; // each tier droops outward
      const i = y * S + x;
      a[i] = cov;
      h[i] = cov > 0 ? (1 - d / R) * R * 1.1 + ridge * R * 0.05 - droop + (needle - 0.5) * 3 + (clump - 0.5) * R * 0.12 : 0;
    }
  }
  return { h, a };
}

function shade(S: number, shape: Shape, pal: Palette, R: number, seed: number, glints: number): ImageData {
  const { h, a } = shape;
  const img = new ImageData(S, S);
  const c = S / 2;
  const at = (x: number, y: number) => h[Math.min(S - 1, Math.max(0, y)) * S + Math.min(S - 1, Math.max(0, x))];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const cov = a[i];
      if (cov <= 0.002) continue;
      const gx = (at(x + 1, y) - at(x - 1, y)) / 2;
      const gy = (at(x, y + 1) - at(x, y - 1)) / 2;
      const nl = Math.hypot(gx, gy, 1);
      const lam = (-gx * L[0] - gy * L[1] + L[2]) / nl;
      // Cavity: darker where this pixel sits below its neighbourhood (gaps between clumps).
      const r = 5;
      const avg = (at(x - r, y) + at(x + r, y) + at(x, y - r) + at(x, y + r)) / 4;
      const cav = Math.max(-1, Math.min(1, (h[i] - avg) / (R * 0.12)));
      // Whole-crown self-shadow towards the lower-right.
      const side = ((x - c) + (y - c)) / (R * 1.6);
      let v = lam * 0.85 + cav * 0.18 - side * 0.18 + 0.02;
      // Lower canopy (near the edge, low height) is in deeper shade.
      v -= (1 - clamp01(h[i] / (R * 0.5))) * 0.12;
      v = clamp01(v);
      const col = ramp(pal, v);
      const speck = (hash2(x, y, seed + 9) - 0.5) * 14;
      const glint = v > 0.72 && hash2(y, x, seed + 10) < glints ? 26 : 0;
      const o = i * 4;
      img.data[o] = col[0] + speck + glint;
      img.data[o + 1] = col[1] + speck + glint;
      img.data[o + 2] = col[2] + speck * 0.6 + glint * 0.6;
      img.data[o + 3] = cov * 255;
    }
  }
  return img;
}

function makeShadow(art: HTMLCanvasElement): HTMLCanvasElement {
  // Silhouette at world scale, softened by down/up-sampling (portable blur, works on iOS).
  const w = Math.ceil(art.width / ART_SCALE);
  const small = document.createElement('canvas');
  small.width = Math.max(2, Math.ceil(w / 2));
  small.height = small.width;
  const sctx = small.getContext('2d')!;
  sctx.imageSmoothingEnabled = true;
  sctx.drawImage(art, 0, 0, small.width, small.height);
  sctx.globalCompositeOperation = 'source-in';
  sctx.fillStyle = 'rgb(14, 20, 10)';
  sctx.fillRect(0, 0, small.width, small.height);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = w;
  const octx = out.getContext('2d')!;
  octx.imageSmoothingEnabled = true;
  octx.drawImage(small, 0, 0, w, w);
  return out;
}

function paintVariant(species: Species, index: number, seed: number): HTMLCanvasElement {
  const R = CROWN_RADIUS[species] * ART_SCALE * (0.92 + hash2(index, 3, seed) * 0.16);
  const S = Math.ceil(R * 2.3 + 8);
  const pals = PALETTES[species];
  const pal = pals[index % pals.length];
  const s = seed + index * 977 + species.length * 131;
  let shape: Shape;
  let glints = 0.02;
  switch (species) {
    case 'oak':
      shape = broadleafShape(S, R, s, { clumps: 22, clumpR: [0.26, 0.42], spread: 0.66, holes: 0.12, leaf: 3.2 });
      break;
    case 'beech':
      shape = broadleafShape(S, R, s, { clumps: 18, clumpR: [0.3, 0.46], spread: 0.6, holes: 0.08, leaf: 2.8 });
      break;
    case 'birch':
      shape = broadleafShape(S, R, s, { clumps: 14, clumpR: [0.24, 0.38], spread: 0.66, holes: 0.2, leaf: 2.2 });
      glints = 0.05;
      break;
    case 'pine':
      shape = broadleafShape(S, R, s, { clumps: 9, clumpR: [0.3, 0.42], spread: 0.6, holes: 0.24, leaf: 2.4 });
      glints = 0.01;
      break;
    case 'shrub':
      shape = broadleafShape(S, R, s, { clumps: 7, clumpR: [0.36, 0.52], spread: 0.55, holes: 0.06, leaf: 2.2 });
      break;
    case 'spruce':
    default:
      shape = coniferShape(S, R, s);
      glints = 0.005;
  }
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  canvas.getContext('2d')!.putImageData(shade(S, shape, pal, R, s, glints), 0, 0);
  return canvas;
}

export function buildTreeAtlas(seed: number): TreeAtlas {
  const SIZE = 2048;
  const HEIGHT = 1024;
  const PAD = 4;
  const atlas = document.createElement('canvas');
  atlas.width = SIZE;
  atlas.height = HEIGHT;
  const ctx = atlas.getContext('2d')!;
  const variants = {} as Record<Species, TreeVariant[]>;
  let x = PAD;
  let y = PAD;
  let rowH = 0;
  for (const species of Object.keys(VARIANTS) as Species[]) {
    variants[species] = [];
    for (let i = 0; i < VARIANTS[species]; i++) {
      const art = paintVariant(species, i, seed);
      if (x + art.width + PAD > SIZE) {
        x = PAD;
        y += rowH + PAD;
        rowH = 0;
      }
      if (y + art.height + PAD > HEIGHT) throw new Error('Tree atlas overflow');
      ctx.drawImage(art, x, y);
      variants[species].push({ species, x, y, w: art.width, h: art.height, shadow: makeShadow(art) });
      x += art.width + PAD;
      rowH = Math.max(rowH, art.height);
    }
  }
  return { canvas: atlas, variants };
}

export function variantFor(atlas: TreeAtlas, t: Tree): TreeVariant {
  const list = atlas.variants[t.species];
  return list[Math.floor(t.rand * list.length) % list.length];
}
