import * as THREE from 'three';
import type { Role } from '../sim/economy/defs';
import type { Settlement, Villager } from '../sim/settlement';
import { type Terrain, groundHeight } from '../sim/world/terrain';

/**
 * Villagers as small articulated figures (≈1.75 m = 0.44 tiles tall) animated procedurally
 * from the simulation's animation state. The model faces +x; hips/shoulders pivot around z.
 */

const SKIN = '#c99b7a';
const TUNIC: Record<Role, string> = {
  woodcutter: '#4f5a35',
  sawyer: '#566070',
  builder: '#8a6a3c',
  hauler: '#6d4f3e',
};

interface Rig {
  root: THREE.Group;
  body: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  tool: THREE.Object3D | null;
  load: THREE.Group;
  log: THREE.Mesh;
  rope: THREE.Mesh;
}

const mats = new Map<string, THREE.MeshStandardMaterial>();
const mat = (c: string) => {
  let m = mats.get(c);
  if (!m) mats.set(c, (m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 })));
  return m;
};

function box(w: number, h: number, d: number, color: string, y = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.y = y;
  m.castShadow = true;
  return m;
}

function limb(len: number, thick: number, color: string, footColor?: string) {
  const g = new THREE.Group();
  const m = box(thick, len, thick, color, -len / 2);
  g.add(m);
  if (footColor) {
    const f = box(thick * 1.6, thick * 0.6, thick * 1.1, footColor, -len + thick * 0.3);
    f.position.x = thick * 0.3;
    g.add(f);
  }
  return g;
}

function makeTool(role: Role): THREE.Object3D | null {
  const g = new THREE.Group();
  if (role === 'woodcutter') {
    const handle = box(0.014, 0.17, 0.014, '#7a5a3a', -0.085);
    const head = box(0.05, 0.025, 0.012, '#6f6f72', -0.165);
    head.position.x = 0.02;
    g.add(handle, head);
  } else if (role === 'builder') {
    const handle = box(0.012, 0.1, 0.012, '#7a5a3a', -0.05);
    const head = box(0.035, 0.022, 0.022, '#55555a', -0.1);
    g.add(handle, head);
  } else if (role === 'sawyer') {
    const blade = box(0.2, 0.035, 0.004, '#8a8a90', -0.02);
    blade.position.x = 0.1;
    g.add(blade);
  } else return null;
  return g;
}

function makeRig(v: Villager, barkMat: THREE.Material, cutMat: THREE.Material, logGeo: THREE.BufferGeometry): Rig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.22;
  root.add(body);
  const tunic = TUNIC[v.role];
  const hue = (v.id * 37) % 3;
  const trousers = ['#3e3a33', '#4a4236', '#36393a'][hue];
  // Torso (tunic flares a little), belt, head, hair/cap.
  const torso = box(0.1, 0.17, 0.12, tunic, 0.085);
  const skirt = box(0.12, 0.06, 0.13, tunic, 0.005);
  const belt = box(0.105, 0.015, 0.125, '#3a2c20', 0.03);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), mat(SKIN));
  head.position.y = 0.215;
  head.castShadow = true;
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.046, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    mat(['#5b4a36', '#7a6a50', '#3d3a30'][(v.id * 7) % 3]),
  );
  cap.position.y = 0.222;
  body.add(torso, skirt, belt, head, cap);

  const legL = limb(0.22, 0.04, trousers, '#2e241a');
  const legR = limb(0.22, 0.04, trousers, '#2e241a');
  legL.position.set(0, 0.22, 0.03);
  legR.position.set(0, 0.22, -0.03);
  root.add(legL, legR);

  const armL = limb(0.16, 0.032, tunic);
  const armR = limb(0.16, 0.032, tunic);
  armL.position.set(0, 0.155, 0.075);
  armR.position.set(0, 0.155, -0.075);
  const handL = box(0.03, 0.03, 0.03, SKIN, -0.17);
  const handR = box(0.03, 0.03, 0.03, SKIN, -0.17);
  armL.add(handL);
  armR.add(handR);
  body.add(armL, armR);

  const tool = makeTool(v.role);
  if (tool) {
    tool.position.y = -0.17;
    armR.add(tool);
  }

  // Load carried on the shoulder (planks etc.).
  const load = new THREE.Group();
  load.position.set(0, 0.2, -0.06);
  body.add(load);

  // A dragged log and its rope (positioned in world space each frame).
  const log = new THREE.Mesh(logGeo, [barkMat, cutMat, cutMat]);
  log.castShadow = true;
  log.visible = false;
  const rope = box(1, 0.008, 0.008, '#8b7a58');
  rope.visible = false;
  return { root, body, legL, legR, armL, armR, tool, load, log, rope };
}

const LOAD_COLORS: Record<string, string> = {
  plank: '#b8915e',
  firewood: '#8a6a48',
  stone: '#8d8a82',
  clay: '#8a5a3c',
  berries: '#5a2a3a',
  grain: '#c9b478',
  meat: '#8a3a2a',
  hide: '#8a6a4a',
};

export class People3D {
  readonly group = new THREE.Group();
  private rigs = new Map<number, Rig>();
  private loadKey = new Map<number, string>();

  constructor(
    private terrain: Terrain,
    private barkMat: THREE.Material,
    private cutMat: THREE.Material,
    private logGeo: THREE.BufferGeometry,
  ) {}

  private setLoad(r: Rig, v: Villager) {
    const key = v.carrying && v.carrying.type !== 'log' ? `${v.carrying.type}${v.carrying.count}` : '';
    if (this.loadKey.get(v.id) === key) return;
    this.loadKey.set(v.id, key);
    r.load.clear();
    if (!key || !v.carrying) return;
    const c = LOAD_COLORS[v.carrying.type] ?? '#888';
    if (v.carrying.type === 'plank') {
      for (let i = 0; i < v.carrying.count; i++) {
        const p = box(0.62, 0.018, 0.07, c, i * 0.02);
        p.position.x = 0.05;
        r.load.add(p);
      }
    } else {
      r.load.add(box(0.12, 0.08, 0.12, c, 0));
    }
  }

  update(s: Settlement) {
    for (const v of s.villagers) {
      let r = this.rigs.get(v.id);
      if (!r) {
        r = makeRig(v, this.barkMat, this.cutMat, this.logGeo);
        this.rigs.set(v.id, r);
        this.group.add(r.root, r.log, r.rope);
      }
      this.pose(r, v);
    }
  }

  private pose(r: Rig, v: Villager) {
    const t = v.animT;
    const gy = groundHeight(this.terrain, v.x, v.y);
    r.root.position.set(v.x, gy, v.y);
    r.root.rotation.y = -v.facing;
    // Reset.
    r.body.rotation.set(0, 0, 0);
    r.body.position.y = 0.22;
    r.legL.rotation.z = r.legR.rotation.z = 0;
    r.armL.rotation.set(0, 0, 0);
    r.armR.rotation.set(0, 0, 0);
    if (r.tool) r.tool.visible = true;
    this.setLoad(r, v);
    const dragging = v.carrying?.type === 'log';
    r.log.visible = dragging;
    r.rope.visible = dragging;

    const walkCycle = (speed: number, amp: number) => {
      const s = Math.sin(t * speed);
      r.legL.rotation.z = s * amp;
      r.legR.rotation.z = -s * amp;
      r.body.position.y = 0.22 + Math.abs(Math.cos(t * speed)) * 0.008;
      return s;
    };

    switch (v.anim) {
      case 'walk': {
        const s = walkCycle(9, 0.55);
        r.armL.rotation.z = -s * 0.45;
        r.armR.rotation.z = s * 0.45;
        break;
      }
      case 'carry': {
        walkCycle(8, 0.45);
        // One hand steadies the load on the shoulder.
        r.armR.rotation.z = 2.7;
        r.armR.rotation.x = -0.3;
        r.armL.rotation.z = Math.sin(t * 8) * 0.3;
        if (r.tool) r.tool.visible = false;
        break;
      }
      case 'drag': {
        // Leaning into a rope over the shoulder, short heavy steps.
        walkCycle(5.5, 0.4);
        r.body.rotation.z = -0.35;
        r.armL.rotation.z = 2.2;
        r.armR.rotation.z = 2.2;
        if (r.tool) r.tool.visible = false;
        break;
      }
      case 'chop': {
        // Raise overhead, then strike low and to the side (≈1.6 blows/s).
        const ph = (t * 1.6) % 1;
        const a = ph < 0.6 ? 0.9 + (ph / 0.6) * 2.0 : 2.9 - ((ph - 0.6) / 0.4) ** 0.5 * 2.2;
        r.armL.rotation.z = a;
        r.armR.rotation.z = a;
        r.body.rotation.z = ph < 0.6 ? 0.08 : -0.22;
        r.legL.rotation.z = 0.25;
        r.legR.rotation.z = -0.15;
        break;
      }
      case 'saw': {
        const s = Math.sin(t * 5);
        r.armL.rotation.z = 1.1 + s * 0.35;
        r.armR.rotation.z = 1.1 + s * 0.35;
        r.body.rotation.z = -0.25 + s * 0.05;
        r.legL.rotation.z = 0.3;
        r.legR.rotation.z = -0.2;
        break;
      }
      case 'build': {
        const ph = (t * 2.2) % 1;
        r.armR.rotation.z = ph < 0.65 ? 0.6 + ph * 2.6 : 2.3 - ((ph - 0.65) / 0.35) * 1.7;
        r.armL.rotation.z = 0.9;
        r.body.rotation.z = -0.25;
        break;
      }
      case 'pickup':
      case 'drop': {
        const bend = Math.sin(Math.min(1, t / 0.6) * Math.PI) * 0.8;
        r.body.rotation.z = -bend;
        r.armL.rotation.z = bend * 0.9;
        r.armR.rotation.z = bend * 0.9;
        break;
      }
      case 'watch':
      case 'idle':
      default: {
        r.body.position.y = 0.22 + Math.sin(t * 1.5) * 0.003;
        r.armL.rotation.z = Math.sin(t * 0.7) * 0.05;
        r.armR.rotation.z = -Math.sin(t * 0.7) * 0.05;
      }
    }

    if (dragging && v.carrying) {
      // Log trails behind on the ground, front end lifted by the rope.
      const len = v.carrying.length ?? 3.4;
      const back = v.facing + Math.PI;
      const fx = v.x + Math.cos(back) * 0.35;
      const fz = v.y + Math.sin(back) * 0.35;
      const bx = v.x + Math.cos(back) * (0.35 + len);
      const bz = v.y + Math.sin(back) * (0.35 + len);
      const fy = groundHeight(this.terrain, fx, fz) + 0.2;
      const by = groundHeight(this.terrain, bx, bz) + 0.1;
      r.log.position.set((fx + bx) / 2, (fy + by) / 2, (fz + bz) / 2);
      r.log.scale.set(len, 1, 1);
      r.log.rotation.set(0, -v.facing, Math.atan2(fy - by, len));
      // Rope from the shoulder to the log's front end.
      const sx = v.x;
      const sz = v.y;
      const sy = gy + 0.36;
      const dx = fx - sx;
      const dy = fy - sy;
      const dz = fz - sz;
      const rl = Math.hypot(dx, dy, dz);
      r.rope.position.set((sx + fx) / 2, (sy + fy) / 2, (sz + fz) / 2);
      r.rope.scale.set(rl, 1, 1);
      r.rope.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(dx, dy, dz).normalize());
    }
  }
}
