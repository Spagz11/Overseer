import type { Terrain } from './terrain';

/**
 * Grid A* over terrain tiles. Water is impassable; woods and rock are slower.
 * Returns waypoints in tile units (tile centres), smoothed by line-of-sight.
 */
export class PathGrid {
  readonly size: number;
  /** Movement cost multiplier per tile; Infinity = impassable. */
  readonly cost: Float32Array;

  constructor(t: Terrain) {
    this.size = t.size;
    this.cost = new Float32Array(t.size * t.size);
    for (let i = 0; i < this.cost.length; i++) {
      if (t.riverDist[i] < t.riverHalfWidth[i] + 0.2) this.cost[i] = Infinity;
      else this.cost[i] = 1 + t.forest[i] * 0.8 + t.rock[i] * 0.6;
    }
  }

  passable(x: number, y: number): boolean {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    if (xi < 0 || yi < 0 || xi >= this.size || yi >= this.size) return false;
    return this.cost[yi * this.size + xi] !== Infinity;
  }

  /** Nearest passable point to (x, y), searching outward. */
  nearestPassable(x: number, y: number): { x: number; y: number } {
    if (this.passable(x, y)) return { x, y };
    for (let r = 1; r < 12; r++) {
      for (let a = 0; a < 16; a++) {
        const px = x + Math.cos((a / 16) * Math.PI * 2) * r;
        const py = y + Math.sin((a / 16) * Math.PI * 2) * r;
        if (this.passable(px, py)) return { x: px, y: py };
      }
    }
    return { x, y };
  }

  private lineClear(x0: number, y0: number, x1: number, y1: number): boolean {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.ceil(d * 3);
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      if (!this.passable(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)) return false;
    }
    return true;
  }

  find(sx: number, sy: number, tx: number, ty: number): { x: number; y: number }[] | null {
    const n = this.size;
    const start = Math.floor(sy) * n + Math.floor(sx);
    const goalP = this.nearestPassable(tx, ty);
    const goal = Math.floor(goalP.y) * n + Math.floor(goalP.x);
    if (start === goal || this.lineClear(sx, sy, goalP.x, goalP.y)) return [{ x: goalP.x, y: goalP.y }];

    const g = new Float32Array(n * n).fill(Infinity);
    const came = new Int32Array(n * n).fill(-1);
    const closed = new Uint8Array(n * n);
    const heap = new MinHeap();
    const gx = goal % n;
    const gy = (goal / n) | 0;
    const h = (i: number) => {
      const dx = Math.abs((i % n) - gx);
      const dy = Math.abs(((i / n) | 0) - gy);
      return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
    };
    g[start] = 0;
    heap.push(start, h(start));
    const DIRS = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
    ];
    let found = false;
    let iterations = 0;
    while (heap.size > 0 && iterations++ < 40000) {
      const cur = heap.pop();
      if (cur === goal) {
        found = true;
        break;
      }
      if (closed[cur]) continue;
      closed[cur] = 1;
      const cx = cur % n;
      const cy = (cur / n) | 0;
      for (const [dx, dy, dl] of DIRS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
        const ni = ny * n + nx;
        const c = this.cost[ni];
        if (c === Infinity || closed[ni]) continue;
        // No corner cutting past water.
        if (dx && dy && (this.cost[cy * n + nx] === Infinity || this.cost[ny * n + cx] === Infinity)) continue;
        const ng = g[cur] + dl * c;
        if (ng < g[ni]) {
          g[ni] = ng;
          came[ni] = cur;
          heap.push(ni, ng + h(ni));
        }
      }
    }
    if (!found) return null;

    const raw: { x: number; y: number }[] = [];
    for (let i = goal; i !== -1 && i !== start; i = came[i]) raw.push({ x: (i % n) + 0.5, y: ((i / n) | 0) + 0.5 });
    raw.reverse();
    raw[raw.length - 1] = { x: goalP.x, y: goalP.y };

    // String-pull: skip waypoints we can see past.
    const out: { x: number; y: number }[] = [];
    let ax = sx;
    let ay = sy;
    let i = 0;
    while (i < raw.length) {
      let j = raw.length - 1;
      while (j > i && !this.lineClear(ax, ay, raw[j].x, raw[j].y)) j--;
      out.push(raw[j]);
      ax = raw[j].x;
      ay = raw[j].y;
      i = j + 1;
    }
    return out;
  }
}

class MinHeap {
  private items: number[] = [];
  private prio: number[] = [];
  get size() {
    return this.items.length;
  }
  push(item: number, p: number) {
    const a = this.items;
    const pr = this.prio;
    a.push(item);
    pr.push(p);
    let i = a.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (pr[parent] <= pr[i]) break;
      [a[i], a[parent]] = [a[parent], a[i]];
      [pr[i], pr[parent]] = [pr[parent], pr[i]];
      i = parent;
    }
  }
  pop(): number {
    const a = this.items;
    const pr = this.prio;
    const top = a[0];
    const lastI = a.pop()!;
    const lastP = pr.pop()!;
    if (a.length > 0) {
      a[0] = lastI;
      pr[0] = lastP;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && pr[l] < pr[m]) m = l;
        if (r < a.length && pr[r] < pr[m]) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        [pr[i], pr[m]] = [pr[m], pr[i]];
        i = m;
      }
    }
    return top;
  }
}
