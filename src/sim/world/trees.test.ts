import { describe, expect, it } from 'vitest';
import { generateTerrain } from './terrain';
import { placeTrees } from './trees';

describe('placeTrees', () => {
  it('is deterministic and never puts trees in the river', () => {
    const t = generateTerrain(1234);
    const a = placeTrees(t);
    const b = placeTrees(t);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(1000);
    for (const tree of a) {
      const i = Math.floor(tree.y) * t.size + Math.floor(tree.x);
      expect(t.riverDist[i]).toBeGreaterThan(t.riverHalfWidth[i]);
    }
  });

  it('grows a mix of species', () => {
    const species = new Set(placeTrees(generateTerrain(99)).map((t) => t.species));
    expect(species.size).toBeGreaterThanOrEqual(4);
  });
});
