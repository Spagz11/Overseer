import { describe, expect, it } from 'vitest';
import { generateTerrain, tileKind } from './terrain';

describe('generateTerrain', () => {
  it('is deterministic for a given seed', () => {
    const a = generateTerrain(42, 64);
    const b = generateTerrain(42, 64);
    expect(Array.from(a.height)).toEqual(Array.from(b.height));
    expect(a.start).toEqual(b.start);
  });

  it('differs between seeds', () => {
    const a = generateTerrain(1, 64);
    const b = generateTerrain(2, 64);
    expect(Array.from(a.height)).not.toEqual(Array.from(b.height));
  });

  it('keeps every field in 0..1', () => {
    const t = generateTerrain(7);
    for (const f of [t.height, t.moisture, t.forest, t.rock, t.fertility]) {
      for (const v of f) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });

  it('has a river, meadows and woodland', () => {
    for (const seed of [3, 99, 2024, 777777]) {
      const t = generateTerrain(seed);
      const counts = { water: 0, shore: 0, meadow: 0, forest: 0, rock: 0 };
      for (let y = 0; y < t.size; y++) for (let x = 0; x < t.size; x++) counts[tileKind(t, x, y)]++;
      expect(counts.water).toBeGreaterThan(t.size * 2);
      expect(counts.meadow).toBeGreaterThan(t.size * t.size * 0.15);
      expect(counts.forest).toBeGreaterThan(t.size * t.size * 0.1);
    }
  });

  it('starts on dry, mostly clear land near the river', () => {
    for (const seed of [3, 99, 2024, 777777]) {
      const t = generateTerrain(seed);
      const { x, y } = t.start;
      expect(tileKind(t, x, y)).not.toBe('water');
      expect(t.forest[y * t.size + x]).toBeLessThan(0.3);
      expect(t.riverDist[y * t.size + x]).toBeLessThan(40);
    }
  });
});
