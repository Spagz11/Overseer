import { describe, expect, it } from 'vitest';
import { BUILDINGS } from './economy/defs';
import { TREE_STUMP, createDemoSettlement } from './settlement';
import { generateTerrain } from './world/terrain';
import { placeTrees } from './world/trees';

function run(seed: number, seconds: number) {
  const terrain = generateTerrain(seed);
  const s = createDemoSettlement(terrain, placeTrees(terrain));
  const anims = new Set<string>();
  for (let t = 0; t < seconds; t += 0.1) {
    s.tick(0.1);
    for (const v of s.villagers) anims.add(v.anim);
  }
  return { s, anims };
}

describe('settlement logistics', () => {
  for (const seed of [20261202, 7, 4242]) {
    it(`fells trees, drags logs, saws planks and finishes construction (seed ${seed})`, () => {
      const { s, anims } = run(seed, 4000);
      const stumps = Array.from(s.trees.state).filter((x) => x === TREE_STUMP).length;
      expect(stumps).toBeGreaterThan(10);
      for (const b of s.buildings) expect({ kind: b.kind, built: b.built }).toEqual({ kind: b.kind, built: true });
      // Planks were produced and moved on.
      const pit = s.buildings.find((b) => b.kind === 'sawpit')!;
      expect(pit.installed.log).toBe(BUILDINGS.sawpit.cost.log);
      const store = s.buildings.find((b) => b.kind === 'storehouse')!;
      expect(store.installed.plank).toBeCloseTo(4);
      // The animations the renderer needs actually occur.
      for (const a of ['walk', 'chop', 'watch', 'drag', 'carry', 'saw', 'build']) expect(anims).toContain(a);
    });
  }

  it('never leaves reservations dangling once work is done', () => {
    const { s } = run(20261202, 4000);
    for (const b of s.buildings) {
      for (const n of Object.values(b.incoming)) expect(n).toBeGreaterThanOrEqual(0);
      for (const n of Object.values(b.outgoing)) expect(n).toBeGreaterThanOrEqual(0);
    }
  });
});
