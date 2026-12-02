import { BUILDINGS, type BuildingKind, ITEMS, type ItemType, type Role, costTotal } from './economy/defs';
import { createRng, hash2 } from './rng';
import { PathGrid } from './world/path';
import type { Terrain } from './world/terrain';
import type { Tree } from './world/trees';

/**
 * The living settlement: villagers, buildings and every physical good in transit.
 *
 * Core rule (see docs/GAME_DESIGN.md §6): nothing teleports. A tree is chopped and falls,
 * the log is limbed where it lies, dragged to wherever it is needed (a construction site,
 * a workshop, or a store), and a craftsman there turns it into something else, which in
 * turn is carried on. The renderer only draws what this state describes.
 *
 * Units: positions in tiles (1 tile ≈ 4 m), time in seconds of game time.
 */

export const TREE_STANDING = 0;
export const TREE_RESERVED = 1;
export const TREE_CHOPPING = 2;
export const TREE_FALLING = 3;
export const TREE_STUMP = 4;
export const TREE_CLEARED = 5;

export const T = {
  walk: 1.1, // tiles per second
  chop: 9,
  fall: 2.8,
  limb: 5,
  pickup: 1.2,
  drop: 1.0,
};

export type Anim = 'idle' | 'walk' | 'chop' | 'drag' | 'carry' | 'build' | 'saw' | 'pickup' | 'drop' | 'watch';

export interface Log {
  id: number;
  x: number;
  y: number;
  angle: number;
  length: number;
  limbed: boolean;
  reservedBy: number;
  /** Index of the tree this log came from (-1 if unknown), so renderers can draw the fallen tree. */
  tree: number;
}

export interface Building {
  id: number;
  kind: BuildingKind;
  x: number;
  y: number;
  /** Facing angle in radians (for rendering). */
  rot: number;
  built: boolean;
  /** Materials delivered to the construction site (not yet necessarily installed). */
  delivered: Partial<Record<ItemType, number>>;
  /** Materials already built into the structure (fractional while a builder works). */
  installed: Partial<Record<ItemType, number>>;
  /** Stored goods / workshop input. */
  stock: Partial<Record<ItemType, number>>;
  /** Workshop output waiting for collection. */
  output: Partial<Record<ItemType, number>>;
  /** Deliveries on their way here (reserved). */
  incoming: Partial<Record<ItemType, number>>;
  /** Pickups promised to someone (reserved). */
  outgoing: Partial<Record<ItemType, number>>;
  /** Seconds into the current workshop batch. */
  workT: number;
}

export type Step =
  | { t: 'goto'; x: number; y: number }
  | { t: 'chop'; tree: number }
  | { t: 'watchFall'; tree: number }
  | { t: 'limb' }
  | { t: 'takeLog' }
  | { t: 'take'; b: number; type: ItemType; count: number; from: 'stock' | 'output' }
  | { t: 'deliver'; b: number }
  | { t: 'build'; b: number }
  | { t: 'work'; b: number }
  | { t: 'wait'; time: number };

export interface Villager {
  id: number;
  name: string;
  role: Role;
  x: number;
  y: number;
  facing: number;
  anim: Anim;
  /** Seconds spent in the current animation (renderers use it for cycles). */
  animT: number;
  /** Progress 0..1 of the current timed action (chop, limb, build…). */
  actionT: number;
  steps: Step[];
  path: { x: number; y: number }[] | null;
  carrying: { type: ItemType; count: number; length?: number } | null;
  /** Log this villager is currently working on (just felled / limbing / dragging). */
  logId: number;
  /** Workplace building id (lodge / sawpit), or -1. */
  workplace: number;
}

export interface TreeRuntime {
  state: Uint8Array;
  /** Chop progress 0..1, or fall progress 0..1 while falling. */
  progress: Float32Array;
  /** Direction the tree falls (radians). */
  fallDir: Float32Array;
}

type Res = { b: number; type: ItemType; n: number; dir: 'in' | 'out' };

const add = (r: Partial<Record<ItemType, number>>, k: ItemType, n: number) => {
  r[k] = (r[k] ?? 0) + n;
};
const get = (r: Partial<Record<ItemType, number>>, k: ItemType) => r[k] ?? 0;

const NAMES = ['Aldric', 'Bertha', 'Conrad', 'Dietlind', 'Ebbo', 'Frieda', 'Gunther', 'Hilda', 'Ingo', 'Jutta', 'Kuno', 'Liesl', 'Matthis', 'Notburga', 'Otto', 'Petra'];

export class Settlement {
  time = 0;
  readonly grid: PathGrid;
  readonly trees: TreeRuntime;
  buildings: Building[] = [];
  villagers: Villager[] = [];
  logs: Log[] = [];
  private nextId = 1;
  private reservations = new Map<number, Res[]>();
  private rng: () => number;

  constructor(
    readonly terrain: Terrain,
    readonly treeList: Tree[],
  ) {
    this.grid = new PathGrid(terrain);
    this.trees = {
      state: new Uint8Array(treeList.length),
      progress: new Float32Array(treeList.length),
      fallDir: new Float32Array(treeList.length),
    };
    this.rng = createRng(terrain.seed ^ 0xbeef);
  }

  // ---------- setup ----------

  addBuilding(kind: BuildingKind, x: number, y: number, built: boolean, rot = 0): Building {
    const b: Building = {
      id: this.nextId++,
      kind,
      x,
      y,
      rot,
      built,
      delivered: {},
      installed: {},
      stock: {},
      output: {},
      incoming: {},
      outgoing: {},
      workT: 0,
    };
    if (built) {
      for (const [k, n] of Object.entries(BUILDINGS[kind].cost)) {
        b.delivered[k as ItemType] = n;
        b.installed[k as ItemType] = n;
      }
    }
    // Clear trees standing on the footprint.
    const def = BUILDINGS[kind];
    const rx = def.w / 2 + 0.8;
    const ry = def.h / 2 + 0.8;
    this.treeList.forEach((t, i) => {
      if (Math.abs(t.x - x) < rx && Math.abs(t.y - y) < ry) this.trees.state[i] = TREE_CLEARED;
    });
    this.buildings.push(b);
    return b;
  }

  addVillager(role: Role, x: number, y: number, workplace = -1): Villager {
    const v: Villager = {
      id: this.nextId++,
      name: NAMES[(this.villagers.length + Math.floor(this.rng() * 3)) % NAMES.length],
      role,
      x,
      y,
      facing: this.rng() * Math.PI * 2,
      anim: 'idle',
      animT: 0,
      actionT: 0,
      steps: [],
      path: null,
      carrying: null,
      logId: -1,
      workplace,
    };
    this.villagers.push(v);
    return v;
  }

  building(id: number) {
    return this.buildings.find((b) => b.id === id);
  }

  log(id: number) {
    return this.logs.find((l) => l.id === id);
  }

  // ---------- reservations ----------

  private reserve(v: Villager, b: Building, type: ItemType, n: number, dir: 'in' | 'out') {
    add(dir === 'in' ? b.incoming : b.outgoing, type, n);
    const list = this.reservations.get(v.id) ?? [];
    list.push({ b: b.id, type, n, dir });
    this.reservations.set(v.id, list);
  }

  private settle(v: Villager, b: Building, dir: 'in' | 'out') {
    const list = this.reservations.get(v.id);
    if (!list) return;
    const i = list.findIndex((r) => r.b === b.id && r.dir === dir);
    if (i < 0) return;
    const r = list[i];
    add(dir === 'in' ? b.incoming : b.outgoing, r.type, -r.n);
    list.splice(i, 1);
  }

  /** Give up the current plan and release everything it had claimed. */
  private abort(v: Villager) {
    for (const r of this.reservations.get(v.id) ?? []) {
      const b = this.building(r.b);
      if (b) add(r.dir === 'in' ? b.incoming : b.outgoing, r.type, -r.n);
    }
    this.reservations.delete(v.id);
    this.treeList.forEach((_, i) => {
      if (this.trees.state[i] === TREE_RESERVED && this.treeOwner.get(i) === v.id) this.trees.state[i] = TREE_STANDING;
    });
    for (const l of this.logs) if (l.reservedBy === v.id) l.reservedBy = -1;
    // Drop whatever is being carried where we stand (a dragged log stays a log on the ground).
    if (v.carrying) {
      if (v.carrying.type === 'log') this.spawnLog(v.x, v.y, v.facing + Math.PI, v.carrying.length ?? 3.5, true);
      v.carrying = null;
    }
    v.steps = [];
    v.path = null;
  }

  private treeOwner = new Map<number, number>();

  private spawnLog(x: number, y: number, angle: number, length: number, limbed: boolean, tree = -1): Log {
    const l: Log = { id: this.nextId++, x, y, angle, length, limbed, reservedBy: -1, tree };
    this.logs.push(l);
    return l;
  }

  // ---------- planning ----------

  /** Where should a unit of `type` go? Sites first, then workshops, then storage. */
  private dropoffFor(type: ItemType, x: number, y: number): Building | null {
    let best: Building | null = null;
    let bestScore = Infinity;
    for (const b of this.buildings) {
      const def = BUILDINGS[b.kind];
      let priority = -1;
      if (!b.built) {
        if (get(def.cost, type) - get(b.delivered, type) - get(b.incoming, type) > 0) priority = 0;
      } else if (def.recipe && def.recipe.input === type) {
        if (get(b.stock, type) + get(b.incoming, type) < def.recipe.inputBuffer) priority = 1;
      } else if (def.stores && get(def.stores, type) > 0) {
        if (get(b.stock, type) + get(b.incoming, type) < get(def.stores, type)) priority = 2;
      }
      if (priority < 0) continue;
      const score = priority * 1000 + Math.hypot(b.x - x, b.y - y);
      if (score < bestScore) {
        bestScore = score;
        best = b;
      }
    }
    return best;
  }

  /** A building with `type` available to collect (store stock or workshop output). */
  private sourceFor(type: ItemType, x: number, y: number, exclude?: Building): { b: Building; from: 'stock' | 'output'; avail: number } | null {
    let best: { b: Building; from: 'stock' | 'output'; avail: number } | null = null;
    let bestD = Infinity;
    for (const b of this.buildings) {
      if (!b.built || b === exclude) continue;
      const def = BUILDINGS[b.kind];
      let from: 'stock' | 'output' | null = null;
      let avail = 0;
      if (def.recipe && def.recipe.output === type) {
        from = 'output';
        avail = get(b.output, type) - get(b.outgoing, type);
      } else if (def.stores && get(def.stores, type) > 0) {
        from = 'stock';
        avail = get(b.stock, type) - get(b.outgoing, type);
      }
      if (!from || avail <= 0) continue;
      const d = Math.hypot(b.x - x, b.y - y);
      if (d < bestD) {
        bestD = d;
        best = { b, from, avail };
      }
    }
    return best;
  }

  /** How many more logs the settlement wants felled right now. */
  logDemand(): number {
    let want = 0;
    for (const b of this.buildings) {
      const def = BUILDINGS[b.kind];
      if (!b.built) want += Math.max(0, get(def.cost, 'log') - get(b.delivered, 'log') - get(b.incoming, 'log'));
      else if (def.recipe?.input === 'log') want += Math.max(0, def.recipe.inputBuffer - get(b.stock, 'log') - get(b.incoming, 'log'));
      else if (def.stores?.log) want += Math.max(0, Math.min(6, def.stores.log) - get(b.stock, 'log') - get(b.incoming, 'log'));
    }
    let supply = this.logs.filter((l) => l.reservedBy === -1).length;
    for (let i = 0; i < this.treeList.length; i++) {
      const s = this.trees.state[i];
      if (s === TREE_RESERVED || s === TREE_CHOPPING || s === TREE_FALLING) supply++;
    }
    // Logs already being dragged somewhere without a destination booked don't exist: all drags book one.
    return want - supply;
  }

  private planWoodcutter(v: Villager) {
    const lodge = this.building(v.workplace);
    if (!lodge || !lodge.built) return this.planBuilder(v);
    const radius = BUILDINGS.woodcutter.workRadius ?? 20;

    // Finish any loose log lying around first.
    const loose = this.logs.find((l) => l.reservedBy === -1 && Math.hypot(l.x - lodge.x, l.y - lodge.y) < radius + 4);
    if (loose && this.dropoffFor('log', loose.x, loose.y)) {
      loose.reservedBy = v.id;
      v.logId = loose.id;
      v.steps = [{ t: 'goto', x: loose.x, y: loose.y }, ...(loose.limbed ? [] : [{ t: 'limb' } as Step]), { t: 'takeLog' }];
      return;
    }

    if (this.logDemand() <= 0) {
      v.steps = [{ t: 'goto', x: lodge.x + 1.4, y: lodge.y + 0.6 }, { t: 'wait', time: 4 }];
      return;
    }

    // Choose a mature tree near the lodge, preferring ones close to where we stand.
    let best = -1;
    let bestScore = Infinity;
    for (let i = 0; i < this.treeList.length; i++) {
      if (this.trees.state[i] !== TREE_STANDING) continue;
      const t = this.treeList[i];
      if (t.species === 'shrub' || t.size < 0.75) continue;
      const dl = Math.hypot(t.x - lodge.x, t.y - lodge.y);
      if (dl > radius) continue;
      const score = dl + Math.hypot(t.x - v.x, t.y - v.y) * 0.5;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (best < 0) {
      v.steps = [{ t: 'wait', time: 5 }];
      return;
    }
    const tree = this.treeList[best];
    this.trees.state[best] = TREE_RESERVED;
    this.treeOwner.set(best, v.id);
    // Stand on the lodge side of the trunk so the tree falls away from the clearing.
    const a = Math.atan2(lodge.y - tree.y, lodge.x - tree.x) + (this.rng() - 0.5) * 0.8;
    const stand = this.grid.nearestPassable(tree.x + Math.cos(a) * 0.55, tree.y + Math.sin(a) * 0.55);
    v.steps = [{ t: 'goto', x: stand.x, y: stand.y }, { t: 'chop', tree: best }, { t: 'watchFall', tree: best }, { t: 'limb' }, { t: 'takeLog' }];
  }

  private planSawyer(v: Villager) {
    const pit = this.building(v.workplace);
    if (!pit || !pit.built) return this.planBuilder(v);
    const r = BUILDINGS[pit.kind].recipe!;
    const atPit = { t: 'goto' as const, x: pit.x + 1.3, y: pit.y + 0.2 };
    if (get(pit.stock, r.input) >= r.inputQty && get(pit.output, r.output) < r.outputCap) {
      v.steps = [atPit, { t: 'work', b: pit.id }];
    } else {
      v.steps = [atPit, { t: 'wait', time: 3 }];
    }
  }

  private planBuilder(v: Villager) {
    // 1. Build where materials are waiting.
    for (const b of this.buildings) {
      if (b.built) continue;
      if (this.installable(b) > 0.01 && this.villagers.filter((o) => o !== v && o.steps.some((s) => s.t === 'build' && s.b === b.id)).length < 2) {
        v.steps = [{ t: 'goto', x: b.x + 1.2, y: b.y + 1.2 }, { t: 'build', b: b.id }];
        return;
      }
    }
    if (this.planHaul(v)) return;
    v.steps = [{ t: 'wait', time: 3 }];
  }

  /** Fetch something that is needed somewhere from where it is available. */
  private planHaul(v: Villager): boolean {
    // Supply construction sites first.
    for (const site of this.buildings) {
      if (site.built) continue;
      for (const [k, need] of Object.entries(BUILDINGS[site.kind].cost)) {
        const type = k as ItemType;
        const missing = (need ?? 0) - get(site.delivered, type) - get(site.incoming, type);
        if (missing <= 0) continue;
        const src = this.sourceFor(type, v.x, v.y);
        if (!src) continue;
        const n = Math.min(ITEMS[type].perTrip, missing, src.avail);
        this.queueHaul(v, src.b, src.from, site, type, n);
        return true;
      }
    }
    // Then empty workshop outputs into stores (or straight to anyone who needs them).
    for (const b of this.buildings) {
      const r = BUILDINGS[b.kind].recipe;
      if (!b.built || !r) continue;
      const avail = get(b.output, r.output) - get(b.outgoing, r.output);
      if (avail <= 0) continue;
      const dest = this.dropoffFor(r.output, b.x, b.y);
      if (!dest || dest === b) continue;
      this.queueHaul(v, b, 'output', dest, r.output, Math.min(ITEMS[r.output].perTrip, avail));
      return true;
    }
    // Then feed workshops from stores.
    for (const b of this.buildings) {
      const r = BUILDINGS[b.kind].recipe;
      if (!b.built || !r) continue;
      const missing = r.inputBuffer - get(b.stock, r.input) - get(b.incoming, r.input);
      if (missing <= 0) continue;
      const src = this.sourceFor(r.input, v.x, v.y, b);
      if (!src) continue;
      this.queueHaul(v, src.b, src.from, b, r.input, Math.min(ITEMS[r.input].perTrip, missing, src.avail));
      return true;
    }
    return false;
  }

  private queueHaul(v: Villager, from: Building, slot: 'stock' | 'output', to: Building, type: ItemType, n: number) {
    this.reserve(v, from, type, n, 'out');
    this.reserve(v, to, type, n, 'in');
    v.steps = [
      { t: 'goto', x: from.x + 1, y: from.y + 1 },
      { t: 'take', b: from.id, type, count: n, from: slot },
      { t: 'goto', x: to.x + 1, y: to.y + 1 },
      { t: 'deliver', b: to.id },
    ];
  }

  private installable(b: Building): number {
    let n = 0;
    for (const k of Object.keys(b.delivered) as ItemType[]) n += get(b.delivered, k) - get(b.installed, k);
    return n;
  }

  /** Construction progress 0..1. */
  progress(b: Building): number {
    let n = 0;
    for (const k of Object.keys(b.installed) as ItemType[]) n += get(b.installed, k);
    return Math.min(1, n / costTotal(b.kind));
  }

  // ---------- simulation ----------

  tick(dt: number) {
    this.time += dt;
    for (const v of this.villagers) this.tickVillager(v, dt);
  }

  private tickVillager(v: Villager, dt: number) {
    v.animT += dt;
    if (v.steps.length === 0) {
      v.actionT = 0;
      switch (v.role) {
        case 'woodcutter':
          this.planWoodcutter(v);
          break;
        case 'sawyer':
          this.planSawyer(v);
          break;
        case 'builder':
          this.planBuilder(v);
          break;
        case 'hauler':
          if (!this.planHaul(v)) v.steps = [{ t: 'wait', time: 3 }];
          break;
      }
    }
    const step = v.steps[0];
    if (!step) return;
    const done = this.runStep(v, step, dt);
    if (done === 'abort') this.abort(v);
    else if (done) {
      v.steps.shift();
      v.actionT = 0;
    }
  }

  private setAnim(v: Villager, a: Anim) {
    if (v.anim !== a) {
      v.anim = a;
      v.animT = 0;
    }
  }

  private face(v: Villager, x: number, y: number) {
    if (Math.hypot(x - v.x, y - v.y) > 0.01) v.facing = Math.atan2(y - v.y, x - v.x);
  }

  /** Returns true when the step is finished, 'abort' if it can't be done. */
  private runStep(v: Villager, s: Step, dt: number): boolean | 'abort' {
    switch (s.t) {
      case 'goto': {
        if (!v.path) {
          v.path = this.grid.find(v.x, v.y, s.x, s.y);
          if (!v.path) return 'abort';
        }
        const carry = v.carrying ? ITEMS[v.carrying.type] : null;
        this.setAnim(v, carry ? (carry.carry === 'drag' ? 'drag' : 'carry') : 'walk');
        const ti = Math.floor(v.y) * this.grid.size + Math.floor(v.x);
        const terrainSlow = 1 / Math.sqrt(this.grid.cost[ti] === Infinity ? 1 : this.grid.cost[ti]);
        let budget = T.walk * (carry ? carry.speed : 1) * terrainSlow * dt;
        while (budget > 0 && v.path.length > 0) {
          const wp = v.path[0];
          const d = Math.hypot(wp.x - v.x, wp.y - v.y);
          this.face(v, wp.x, wp.y);
          if (d <= budget) {
            v.x = wp.x;
            v.y = wp.y;
            budget -= d;
            v.path.shift();
          } else {
            v.x += ((wp.x - v.x) / d) * budget;
            v.y += ((wp.y - v.y) / d) * budget;
            budget = 0;
          }
        }
        if (v.path.length === 0) {
          v.path = null;
          this.setAnim(v, 'idle');
          return true;
        }
        return false;
      }
      case 'chop': {
        const t = this.treeList[s.tree];
        this.face(v, t.x, t.y);
        this.setAnim(v, 'chop');
        this.trees.state[s.tree] = TREE_CHOPPING;
        v.actionT += dt / (T.chop * (0.7 + t.size * 0.5));
        this.trees.progress[s.tree] = Math.min(1, v.actionT);
        if (v.actionT >= 1) {
          this.trees.state[s.tree] = TREE_FALLING;
          this.trees.progress[s.tree] = 0;
          // Falls away from the woodcutter.
          this.trees.fallDir[s.tree] = Math.atan2(t.y - v.y, t.x - v.x) + (hash2(s.tree, 1, 9) - 0.5) * 0.5;
          return true;
        }
        return false;
      }
      case 'watchFall': {
        const t = this.treeList[s.tree];
        this.setAnim(v, 'watch');
        v.actionT += dt / T.fall;
        this.trees.progress[s.tree] = Math.min(1, v.actionT);
        if (v.actionT >= 1) {
          this.trees.state[s.tree] = TREE_STUMP;
          this.treeOwner.delete(s.tree);
          const dir = this.trees.fallDir[s.tree];
          const len = 2.4 + t.size * 2.2; // tiles: ~10–20 m trunks
          const log = this.spawnLog(t.x + Math.cos(dir) * len * 0.5, t.y + Math.sin(dir) * len * 0.5, dir, len, false, s.tree);
          log.reservedBy = v.id;
          v.logId = log.id;
          return true;
        }
        return false;
      }
      case 'limb': {
        // Walk along the trunk, axe off the branches and trim the top.
        const log = this.log(v.logId);
        if (!log) return 'abort';
        this.setAnim(v, 'chop');
        v.actionT += dt / T.limb;
        const along = (v.actionT - 0.5) * log.length * 0.8;
        const side = 0.45;
        const tx = log.x + Math.cos(log.angle) * along - Math.sin(log.angle) * side;
        const ty = log.y + Math.sin(log.angle) * along + Math.cos(log.angle) * side;
        v.x += (tx - v.x) * Math.min(1, dt * 2);
        v.y += (ty - v.y) * Math.min(1, dt * 2);
        this.face(v, log.x + Math.cos(log.angle) * along, log.y + Math.sin(log.angle) * along);
        if (v.actionT >= 1) {
          log.limbed = true;
          // Trimmed to a hauling length.
          log.length = Math.min(log.length, 3.6);
          return true;
        }
        return false;
      }
      case 'takeLog': {
        const log = this.log(v.logId);
        if (!log) return 'abort';
        const dest = this.dropoffFor('log', log.x, log.y);
        if (!dest) {
          // Nowhere needs it yet: leave it lying, it will be collected later.
          log.reservedBy = -1;
          v.logId = -1;
          v.steps = [{ t: 'wait', time: 2 }];
          v.actionT = 0;
          return false;
        }
        // Grab the front end of the log and turn to drag it.
        const end = { x: log.x + Math.cos(log.angle) * log.length * 0.5, y: log.y + Math.sin(log.angle) * log.length * 0.5 };
        v.x = end.x;
        v.y = end.y;
        this.logs = this.logs.filter((l) => l !== log);
        v.carrying = { type: 'log', count: 1, length: log.length };
        v.logId = -1;
        this.reserve(v, dest, 'log', 1, 'in');
        v.steps = [{ t: 'goto', x: dest.x + 1, y: dest.y + 1 }, { t: 'deliver', b: dest.id }];
        v.path = null;
        v.actionT = 0;
        return false; // steps replaced; continue with the new head next tick
      }
      case 'take': {
        const b = this.building(s.b);
        if (!b) return 'abort';
        this.setAnim(v, 'pickup');
        v.actionT += dt / T.pickup;
        if (v.actionT < 1) return false;
        const slot = s.from === 'stock' ? b.stock : b.output;
        const n = Math.min(s.count, get(slot, s.type));
        this.settle(v, b, 'out');
        if (n <= 0) return 'abort';
        add(slot, s.type, -n);
        v.carrying = { type: s.type, count: n, length: s.type === 'log' ? 3.4 : undefined };
        return true;
      }
      case 'deliver': {
        const b = this.building(s.b);
        if (!b || !v.carrying) return 'abort';
        this.setAnim(v, 'drop');
        v.actionT += dt / T.drop;
        if (v.actionT < 1) return false;
        const { type, count } = v.carrying;
        if (!b.built) add(b.delivered, type, count);
        else add(b.stock, type, count);
        this.settle(v, b, 'in');
        v.carrying = null;
        return true;
      }
      case 'build': {
        const b = this.building(s.b);
        if (!b || b.built) return true;
        this.face(v, b.x, b.y);
        const avail = this.installable(b);
        if (avail <= 0.001) {
          this.setAnim(v, 'idle');
          return true;
        }
        this.setAnim(v, 'build');
        // Install materials in order: logs (frame) before planks (walls, roof).
        const def = BUILDINGS[b.kind];
        let amount = dt / def.buildTimePerUnit;
        for (const k of Object.keys(def.cost) as ItemType[]) {
          const can = get(b.delivered, k) - get(b.installed, k);
          if (can <= 0) continue;
          const use = Math.min(can, amount);
          add(b.installed, k, use);
          amount -= use;
          if (amount <= 0) break;
        }
        if (this.progress(b) >= 0.9999) {
          b.built = true;
          return true;
        }
        return false;
      }
      case 'work': {
        const b = this.building(s.b);
        const r = b && BUILDINGS[b.kind].recipe;
        if (!b || !r) return 'abort';
        if (get(b.stock, r.input) < r.inputQty) return true;
        this.face(v, b.x, b.y);
        this.setAnim(v, 'saw');
        b.workT += dt;
        v.actionT = b.workT / r.time;
        if (b.workT >= r.time) {
          b.workT = 0;
          add(b.stock, r.input, -r.inputQty);
          add(b.output, r.output, r.outputQty);
          return true;
        }
        return false;
      }
      case 'wait': {
        this.setAnim(v, 'idle');
        v.actionT += dt;
        return v.actionT >= s.time;
      }
    }
  }
}

/** Find spots near the start clearing and set up a small working settlement for the demo. */
export function createDemoSettlement(terrain: Terrain, trees: Tree[]): Settlement {
  const s = new Settlement(terrain, trees);
  const { x: sx, y: sy } = terrain.start;
  const taken: { x: number; y: number; r: number }[] = [];
  const free = (x: number, y: number, r: number) => {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (!s.grid.passable(x + dx, y + dy)) return false;
        const i = Math.floor(y + dy) * terrain.size + Math.floor(x + dx);
        if (terrain.forest[i] > 0.35 || terrain.rock[i] > 0.4) return false;
      }
    return taken.every((t) => Math.hypot(t.x - x, t.y - y) > t.r + r + 1);
  };
  const place = (kind: BuildingKind, prefer: (x: number, y: number) => number, built: boolean) => {
    let best: { x: number; y: number } | null = null;
    let bestScore = Infinity;
    for (let y = sy - 16; y <= sy + 16; y++)
      for (let x = sx - 16; x <= sx + 16; x++) {
        if (!free(x, y, 2)) continue;
        const sc = prefer(x, y);
        if (sc < bestScore) {
          bestScore = sc;
          best = { x, y };
        }
      }
    const p = best ?? { x: sx, y: sy };
    taken.push({ x: p.x, y: p.y, r: 2 });
    return s.addBuilding(kind, p.x + 0.5, p.y + 0.5, built, Math.atan2(sy - p.y, sx - p.x));
  };
  const forestNear = (x: number, y: number) => {
    let f = 0;
    for (let dy = -8; dy <= 8; dy += 2)
      for (let dx = -8; dx <= 8; dx += 2) {
        const xx = Math.min(terrain.size - 1, Math.max(0, x + dx));
        const yy = Math.min(terrain.size - 1, Math.max(0, y + dy));
        f += terrain.forest[yy * terrain.size + xx];
      }
    return f;
  };
  const dist = (x: number, y: number) => Math.hypot(x - sx, y - sy);

  const lodge = place('woodcutter', (x, y) => dist(x, y) * 0.6 - forestNear(x, y) * 1.5, true);
  const yard = place('logYard', (x, y) => Math.abs(dist(x, y) - 5), true);
  const pit = place('sawpit', (x, y) => Math.abs(dist(x, y) - 6) + Math.hypot(x - yard.x, y - yard.y) * 0.2, true);
  place('house', (x, y) => Math.abs(dist(x, y) - 3), false);
  place('house', (x, y) => Math.abs(dist(x, y) - 6) + (y < sy ? 0 : 3), false);
  place('storehouse', (x, y) => Math.abs(dist(x, y) - 8), false);
  yard.stock.log = 2;

  s.addVillager('woodcutter', lodge.x + 1, lodge.y + 1, lodge.id);
  s.addVillager('woodcutter', lodge.x - 1, lodge.y + 1, lodge.id);
  s.addVillager('sawyer', pit.x + 1, pit.y, pit.id);
  s.addVillager('builder', sx + 0.5, sy + 1.5);
  s.addVillager('builder', sx - 0.5, sy + 1.5);
  return s;
}
