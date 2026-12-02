import * as THREE from 'three';
import { BUILDINGS } from '../sim/economy/defs';
import type { Building, Settlement } from '../sim/settlement';
import { type Terrain, groundHeight } from '../sim/world/terrain';

/**
 * Timber-framed medieval buildings built from simple shapes, with visible construction
 * stages driven by the simulation: staked outline → stone footing → posts → beams →
 * wattle-and-daub walls → rafters → thatch. Material piles at the site show what has been
 * delivered but not yet used; stores and workshops show their actual stock.
 */

const M = (color: string, rough = 0.9) => new THREE.MeshStandardMaterial({ color, roughness: rough });
const MAT = {
  timber: M('#4a3626'),
  timberLight: M('#7a5a3a'),
  daub: M('#d8cdb4'),
  stone: M('#8d8a80'),
  thatch: M('#a8915c'),
  thatchDark: M('#8a744a'),
  shingle: M('#7a6650'),
  rope: M('#c9b58a'),
  plank: M('#b8915e'),
  bark: M('#5b4632'),
  cut: M('#c9a878'),
  mud: M('#6e5a40'),
  door: M('#3a2a1c'),
};

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
const boxG = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

const logGeo = new THREE.CylinderGeometry(0.1, 0.11, 1, 8).rotateZ(Math.PI / 2);

function logPile(g: THREE.Group, n: number, len: number, x: number, z: number, rotY = 0) {
  // Pyramid stack: 4 on the bottom, then 3, 2, 1, repeat.
  const pile = new THREE.Group();
  let placed = 0;
  let layer = 0;
  while (placed < n) {
    const row = Math.max(1, 4 - (layer % 4));
    for (let i = 0; i < row && placed < n; i++, placed++) {
      const m = mesh(logGeo, [MAT.bark, MAT.cut, MAT.cut]);
      m.scale.set(len, 1, 1);
      m.position.set(0, 0.1 + layer * 0.18, (i - (row - 1) / 2) * 0.22 + (Math.floor(layer / 4) * 0.9));
      pile.add(m);
    }
    layer++;
  }
  pile.position.set(x, 0, z);
  pile.rotation.y = rotY;
  g.add(pile);
}

function plankPile(g: THREE.Group, n: number, x: number, z: number) {
  for (let i = 0; i < n; i++) {
    const col = i % 2;
    const m = mesh(boxG(1.2, 0.04, 0.16), MAT.plank, x, 0.03 + Math.floor(i / 2) * 0.045, z + col * 0.18);
    g.add(m);
  }
}

/** A timber-framed house at construction progress p (0..1). */
function timberHouse(w: number, d: number, wallH: number, p: number, roof: 'thatch' | 'shingle'): THREE.Group {
  const g = new THREE.Group();
  const hw = w / 2;
  const hd = d / 2;

  if (p < 1) {
    // Staked outline with string.
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.add(mesh(boxG(0.04, 0.3, 0.04), MAT.timberLight, sx * (hw + 0.2), 0.15, sz * (hd + 0.2)));
    g.add(mesh(boxG(w + 0.4, 0.01, 0.01), MAT.rope, 0, 0.25, hd + 0.2), mesh(boxG(w + 0.4, 0.01, 0.01), MAT.rope, 0, 0.25, -hd - 0.2));
    g.add(mesh(boxG(0.01, 0.01, d + 0.4), MAT.rope, hw + 0.2, 0.25, 0), mesh(boxG(0.01, 0.01, d + 0.4), MAT.rope, -hw - 0.2, 0.25, 0));
    // Trampled ground.
    const mud = mesh(new THREE.CircleGeometry(Math.max(w, d) * 0.85, 20).rotateX(-Math.PI / 2), MAT.mud, 0, 0.02, 0);
    mud.castShadow = false;
    g.add(mud);
  }

  // 1. Stone footing.
  const f = clamp01(p / 0.08);
  if (f > 0) {
    const foot = mesh(boxG(w, 0.12, d), MAT.stone, 0, 0.06 * f, 0);
    foot.scale.y = f;
    g.add(foot);
  }

  // 2. Posts go up one by one, then sill and top beams.
  const fr = clamp01((p - 0.08) / 0.32);
  const posts: [number, number][] = [
    [-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd],
    [0, -hd], [0, hd], [-hw, 0], [hw, 0],
  ];
  const shown = Math.floor(fr * posts.length + 0.001);
  for (let i = 0; i < shown; i++) g.add(mesh(boxG(0.1, wallH, 0.1), MAT.timber, posts[i][0], 0.12 + wallH / 2, posts[i][1]));
  if (fr >= 1) {
    const top = 0.12 + wallH;
    g.add(
      mesh(boxG(w + 0.1, 0.1, 0.1), MAT.timber, 0, top, -hd),
      mesh(boxG(w + 0.1, 0.1, 0.1), MAT.timber, 0, top, hd),
      mesh(boxG(0.1, 0.1, d + 0.1), MAT.timber, -hw, top, 0),
      mesh(boxG(0.1, 0.1, d + 0.1), MAT.timber, hw, top, 0),
    );
  }

  // 3. Wattle-and-daub walls rise between the posts.
  const wl = clamp01((p - 0.42) / 0.3);
  if (wl > 0) {
    const h = wallH * wl;
    const y = 0.12 + h / 2;
    const t = 0.05;
    g.add(
      mesh(boxG(w - 0.06, h, t), MAT.daub, 0, y, -hd),
      mesh(boxG(w - 0.06, h, t), MAT.daub, 0, y, hd),
      mesh(boxG(t, h, d - 0.06), MAT.daub, -hw, y, 0),
      mesh(boxG(t, h, d - 0.06), MAT.daub, hw, y, 0),
    );
    // Diagonal braces in the frame, visible over the daub.
    if (wl > 0.6) {
      for (const sx of [-1, 1]) {
        const brace = mesh(boxG(0.06, Math.hypot(hw, wallH * 0.8), 0.07), MAT.timber, sx * hw * 0.5, 0.12 + wallH / 2, hd + 0.01);
        brace.rotation.z = sx * Math.atan2(hw, wallH * 0.8);
        g.add(brace);
      }
    }
    if (wl >= 1) g.add(mesh(boxG(0.32, 0.5, 0.06), MAT.door, w * 0.18, 0.12 + 0.25, hd + 0.02));
  }

  // 4. Roof: rafters, then thatch laid from one gable to the other.
  const rf = clamp01((p - 0.72) / 0.28);
  if (rf > 0) {
    const top = 0.12 + wallH;
    const ridge = d * 0.75; // steep medieval pitch
    const slope = Math.hypot(hd + 0.25, ridge);
    const ang = Math.atan2(ridge, hd + 0.25);
    const rafters = Math.ceil(clamp01(rf / 0.4) * 6);
    for (let i = 0; i < rafters; i++) {
      const x = -hw + (i / 5) * w;
      for (const sz of [-1, 1]) {
        const r = mesh(boxG(0.05, 0.05, slope), MAT.timber, x, top + ridge / 2, sz * (hd + 0.25) / 2);
        r.rotation.x = sz * ang;
        g.add(r);
      }
    }
    const cover = clamp01((rf - 0.3) / 0.7);
    if (cover > 0) {
      const len = (w + 0.5) * cover;
      const mat = roof === 'thatch' ? MAT.thatch : MAT.shingle;
      for (const sz of [-1, 1]) {
        const slab = mesh(boxG(len, 0.14, slope + 0.1), mat, -hw - 0.25 + len / 2, top + ridge / 2 + 0.06, sz * (hd + 0.25) / 2);
        slab.rotation.x = sz * ang;
        g.add(slab);
      }
      if (cover >= 1) g.add(mesh(boxG(w + 0.55, 0.12, 0.2), roof === 'thatch' ? MAT.thatchDark : MAT.timber, 0, top + ridge + 0.04, 0));
      // Gable ends closed with boards.
      if (cover >= 1) {
        const tri = new THREE.Shape();
        tri.moveTo(-hd, 0);
        tri.lineTo(hd, 0);
        tri.lineTo(0, ridge);
        const geo = new THREE.ExtrudeGeometry(tri, { depth: 0.04, bevelEnabled: false });
        for (const sx of [-1, 1]) {
          const gable = mesh(geo, MAT.timberLight, sx * hw, top, 0);
          gable.rotation.y = Math.PI / 2;
          g.add(gable);
        }
      }
    }
  }
  return g;
}

function fence(g: THREE.Group, w: number, d: number) {
  const hw = w / 2;
  const hd = d / 2;
  for (let x = -hw; x <= hw + 0.01; x += w / 4)
    for (const z of [-hd, hd]) g.add(mesh(boxG(0.06, 0.4, 0.06), MAT.timberLight, x, 0.2, z));
  for (let z = -hd; z <= hd + 0.01; z += d / 3) g.add(mesh(boxG(0.06, 0.4, 0.06), MAT.timberLight, -hw, 0.2, z));
  for (const z of [-hd, hd]) for (const y of [0.18, 0.34]) g.add(mesh(boxG(w, 0.04, 0.04), MAT.timberLight, 0, y, z));
  for (const y of [0.18, 0.34]) g.add(mesh(boxG(0.04, 0.04, d), MAT.timberLight, -hw, y, 0));
}

function sitePiles(g: THREE.Group, b: Building, w: number, d: number) {
  const logs = Math.round((b.delivered.log ?? 0) - (b.installed.log ?? 0));
  const planks = Math.round((b.delivered.plank ?? 0) - (b.installed.plank ?? 0));
  if (logs > 0) logPile(g, logs, 2.6, w / 2 + 0.9, 0, Math.PI / 2);
  if (planks > 0) plankPile(g, planks, 0, d / 2 + 0.8);
}

function buildModel(b: Building, s: Settlement): THREE.Group {
  const g = new THREE.Group();
  const p = s.progress(b);
  const def = BUILDINGS[b.kind];
  const w = def.w * 0.85;
  const d = def.h * 0.7;
  switch (b.kind) {
    case 'house':
      g.add(timberHouse(1.7, 1.25, 0.62, p, 'thatch'));
      if (!b.built) sitePiles(g, b, 1.7, 1.25);
      break;
    case 'storehouse':
      g.add(timberHouse(2.5, 1.5, 0.75, p, 'shingle'));
      if (!b.built) sitePiles(g, b, 2.5, 1.5);
      else plankPile(g, Math.min(12, Math.ceil((b.stock.plank ?? 0) / 4)), 0, 1.25);
      break;
    case 'woodcutter': {
      g.add(timberHouse(1.3, 1.0, 0.5, p, 'shingle'));
      const block = mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.2, 10), [MAT.bark, MAT.cut, MAT.cut], 1.2, 0.1, 0.3);
      g.add(block);
      break;
    }
    case 'logYard': {
      fence(g, w * 1.2, d * 1.6);
      const n = Math.round(b.stock.log ?? 0);
      if (n > 0) logPile(g, n, 2.4, 0, -0.45, 0);
      break;
    }
    case 'sawpit': {
      // Two trestles with a log across them, sawdust below, planks stacked beside.
      for (const x of [-0.5, 0.5]) {
        for (const z of [-0.18, 0.18]) {
          const leg = mesh(boxG(0.05, 0.55, 0.05), MAT.timberLight, x, 0.26, z);
          leg.rotation.x = z > 0 ? -0.3 : 0.3;
          g.add(leg);
        }
        g.add(mesh(boxG(0.08, 0.06, 0.08), MAT.timberLight, x, 0.52, 0));
      }
      if ((b.stock.log ?? 0) > 0) {
        const lg = mesh(logGeo, [MAT.bark, MAT.cut, MAT.cut], 0, 0.62, 0);
        lg.scale.set(2.2, 1, 1);
        g.add(lg);
      }
      if ((b.stock.log ?? 0) > 1) logPile(g, Math.round(b.stock.log! - 1), 2.2, 0, -0.8, 0);
      const dust = mesh(new THREE.CircleGeometry(0.6, 16).rotateX(-Math.PI / 2), M('#c8ad7c'), 0, 0.02, 0);
      dust.castShadow = false;
      g.add(dust);
      plankPile(g, Math.round(b.output.plank ?? 0), 0, 0.75);
      break;
    }
  }
  return g;
}

export class Buildings3D {
  readonly group = new THREE.Group();
  private models = new Map<number, { g: THREE.Group; key: string }>();

  constructor(private terrain: Terrain) {}

  update(s: Settlement) {
    for (const b of s.buildings) {
      const key = [
        b.built ? 1 : 0,
        Math.floor(s.progress(b) * 60),
        JSON.stringify(b.delivered),
        JSON.stringify(b.stock),
        JSON.stringify(b.output),
      ].join('|');
      const cur = this.models.get(b.id);
      if (cur && cur.key === key) continue;
      if (cur) {
        this.group.remove(cur.g);
        cur.g.traverse((o) => {
          if (o instanceof THREE.Mesh && o.geometry !== logGeo) o.geometry.dispose();
        });
      }
      const g = buildModel(b, s);
      g.position.set(b.x, groundHeight(this.terrain, b.x, b.y), b.y);
      g.rotation.y = -b.rot + Math.PI / 2;
      this.group.add(g);
      this.models.set(b.id, { g, key });
    }
  }
}
