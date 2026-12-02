import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash2 } from '../sim/rng';
import {
  type Settlement,
  TREE_CHOPPING,
  TREE_CLEARED,
  TREE_FALLING,
  TREE_STUMP,
} from '../sim/settlement';
import { type Terrain, groundHeight } from '../sim/world/terrain';
import type { Species, Tree } from '../sim/world/trees';

/**
 * Procedural 3D trees. Crowns are clusters of noise-displaced, vertex-coloured leaf masses
 * (darker underneath and inside, sunlit on top) over tapered trunks. Standing trees are
 * instanced per map chunk; a tree being felled is swapped for its own mesh so it can
 * shake under the axe, fall around its hinge and lie on the ground until limbed.
 */

const CHUNK = 32;
const VARIANTS = 3;

type RGB = [number, number, number];

function colorize(geo: THREE.BufferGeometry, fn: (p: THREE.Vector3, i: number) => RGB) {
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const c = fn(p, i);
    // Vertex colours are linear in three.js: convert from the sRGB values we author in.
    col[i * 3] = Math.pow(Math.min(1, c[0] / 255), 2.2);
    col[i * 3 + 1] = Math.pow(Math.min(1, c[1] / 255), 2.2);
    col[i * 3 + 2] = Math.pow(Math.min(1, c[2] / 255), 2.2);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** 3D value noise from position (consistent for shared vertices, so no cracks). */
function n3(x: number, y: number, z: number, seed: number) {
  return (hash2(Math.floor(x * 7) + Math.floor(z * 13) * 31, Math.floor(y * 7), seed) +
    hash2(Math.floor(x * 3), Math.floor(y * 3) + Math.floor(z * 3) * 17, seed + 1)) / 2;
}

function trunk(h: number, r0: number, r1: number, color: RGB, lean = 0): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, h, 6, 2, true);
  g.translate(0, h / 2, 0);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) + (pos.getY(i) / h) ** 2 * lean);
  colorize(g, (p) => {
    const k = 0.75 + 0.35 * hash2(Math.round(p.x * 50), Math.round(p.y * 20), 5);
    return [color[0] * k, color[1] * k, color[2] * k];
  });
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  return g;
}

interface CrownOpts {
  blobs: number;
  radius: [number, number];
  spreadXZ: number;
  spreadY: number;
  centerY: number;
  dark: RGB;
  mid: RGB;
  light: RGB;
  bump: number;
}

function crown(o: CrownOpts, seed: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  let rnd = seed;
  const r = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < o.blobs; k++) {
    const rad = lerp(o.radius[0], o.radius[1], r());
    const a = r() * Math.PI * 2;
    const d = k === 0 ? 0 : o.spreadXZ * Math.sqrt(r());
    const cy = o.centerY + (k === 0 ? 0 : (r() - 0.4) * o.spreadY);
    let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(rad, 1);
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    g = mergeVertices(g);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const len = Math.hypot(x, y, z);
      // Lumpy leaf masses; flattened underside.
      const bump = 1 + (n3(x + k, y, z, seed) - 0.5) * o.bump;
      const flat = y < 0 ? 0.75 : 1;
      pos.setXYZ(i, (x / len) * rad * bump, (y / len) * rad * bump * flat, (z / len) * rad * bump);
    }
    g.translate(Math.cos(a) * d, cy, Math.sin(a) * d);
    parts.push(g);
  }
  const g = mergeGeometries(parts)!;
  const top = o.centerY + o.spreadY + o.radius[1];
  const bottom = o.centerY - o.radius[1];
  colorize(g, (p) => {
    const h = (p.y - bottom) / (top - bottom);
    const out = Math.min(1, Math.hypot(p.x, p.z) / (o.spreadXZ + o.radius[1]));
    let c = h < 0.5 ? mix(o.dark, o.mid, h * 2) : mix(o.mid, o.light, (h - 0.5) * 2);
    c = mix(c, o.dark, (1 - out) * 0.25 * (1 - h)); // inner shade
    const speck = 0.85 + 0.3 * hash2(Math.round(p.x * 40), Math.round(p.y * 40) + Math.round(p.z * 40) * 7, seed);
    return [c[0] * speck, c[1] * speck, c[2] * speck];
  });
  return g;
}

function cones(seed: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tiers = 5;
  for (let k = 0; k < tiers; k++) {
    const t = k / (tiers - 1);
    const radius = lerp(1.05, 0.22, t) * (0.9 + 0.2 * hash2(k, 1, seed));
    const h = lerp(1.5, 1.0, t);
    let g: THREE.BufferGeometry = new THREE.ConeGeometry(radius, h, 9, 2, true);
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    g = mergeVertices(g);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      // Jagged, drooping branch tips.
      const j = 1 + (n3(x * 2, y + k, z * 2, seed) - 0.5) * 0.55;
      const droop = y < -h * 0.4 ? -0.12 * Math.hypot(x, z) : 0;
      pos.setXYZ(i, x * j, y + droop, z * j);
    }
    g.translate(0, 0.9 + t * 3.4, 0);
    parts.push(g);
  }
  const g = mergeGeometries(parts)!;
  colorize(g, (p, i) => {
    const h = p.y / 5.4;
    const edge = Math.min(1, Math.hypot(p.x, p.z) / 1.0);
    let c = mix([16, 30, 22], [40, 64, 44], h);
    c = mix(c, [64, 90, 60], edge * 0.6 * h + 0.1);
    const speck = 0.85 + 0.3 * hash2(i, 3, seed);
    return [c[0] * speck, c[1] * speck, c[2] * speck];
  });
  return g;
}

const BARK: RGB = [74, 58, 44];
const BIRCH_BARK: RGB = [200, 196, 184];

function modelFor(species: Species, v: number): THREE.BufferGeometry {
  const seed = 1000 + v * 97 + species.length * 13;
  const g = (() => {
    switch (species) {
      case 'oak':
        return [
          trunk(2.1, 0.17, 0.11, BARK, 0.1),
          crown({ blobs: 6, radius: [0.65, 0.95], spreadXZ: 0.85, spreadY: 0.7, centerY: 3.0, dark: [24, 38, 18], mid: [58, 84, 36], light: [120, 142, 66], bump: 0.35 }, seed),
        ];
      case 'beech':
        return [
          trunk(2.5, 0.14, 0.09, [96, 92, 84]),
          crown({ blobs: 5, radius: [0.6, 0.9], spreadXZ: 0.7, spreadY: 0.9, centerY: 3.4, dark: [26, 42, 20], mid: [66, 94, 40], light: [136, 158, 74], bump: 0.3 }, seed),
        ];
      case 'birch':
        return [
          trunk(2.8, 0.07, 0.04, BIRCH_BARK, 0.15),
          crown({ blobs: 4, radius: [0.38, 0.58], spreadXZ: 0.5, spreadY: 0.9, centerY: 3.3, dark: [40, 58, 26], mid: [92, 120, 50], light: [168, 184, 96], bump: 0.4 }, seed),
        ];
      case 'pine':
        return [
          trunk(3.6, 0.12, 0.07, [104, 70, 50], 0.2),
          crown({ blobs: 4, radius: [0.48, 0.72], spreadXZ: 0.6, spreadY: 0.35, centerY: 4.0, dark: [18, 32, 24], mid: [44, 66, 46], light: [96, 116, 80], bump: 0.45 }, seed),
        ];
      case 'shrub':
        return [crown({ blobs: 3, radius: [0.28, 0.42], spreadXZ: 0.3, spreadY: 0.15, centerY: 0.25, dark: [30, 44, 20], mid: [70, 92, 40], light: [130, 148, 70], bump: 0.4 }, seed)];
      case 'spruce':
      default:
        return [trunk(1.2, 0.13, 0.08, BARK), cones(seed)];
    }
  })();
  const merged = mergeGeometries(g.map((x) => (x.index ? x : mergeVertices(x))))!;
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

/** Cheap distant version: one leaf mass (and a trunk where it shows), no shadows. */
function farModelFor(species: Species): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const blob = (r: number, y: number, sy: number, dark: RGB, light: RGB) => {
    let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(r, 1);
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    g = mergeVertices(g);
    g.scale(1, sy, 1);
    g.translate(0, y, 0);
    colorize(g, (p) => mix(dark, light, Math.min(1, Math.max(0, (p.y - (y - r * sy)) / (2 * r * sy)))));
    parts.push(g);
  };
  switch (species) {
    case 'oak':
      blob(1.35, 3.1, 0.8, [30, 46, 22], [104, 128, 58]);
      break;
    case 'beech':
      blob(1.2, 3.5, 0.95, [32, 50, 24], [116, 142, 64]);
      break;
    case 'birch':
      blob(0.85, 3.4, 1.1, [46, 64, 30], [150, 170, 86]);
      parts.push(trunk(2.6, 0.06, 0.04, BIRCH_BARK));
      break;
    case 'pine':
      blob(0.95, 4.0, 0.6, [20, 34, 26], [84, 104, 72]);
      parts.push(trunk(3.4, 0.11, 0.07, [104, 70, 50]));
      break;
    case 'shrub':
      blob(0.5, 0.3, 0.7, [32, 46, 22], [116, 134, 62]);
      break;
    case 'spruce':
    default: {
      let g: THREE.BufferGeometry = new THREE.ConeGeometry(1.0, 5.0, 7, 1, true);
      g.deleteAttribute('uv');
      g.deleteAttribute('normal');
      g = mergeVertices(g);
      g.translate(0, 3.0, 0);
      colorize(g, (p) => mix([16, 30, 22], [58, 84, 56], p.y / 5.5));
      parts.push(g);
    }
  }
  const merged = mergeGeometries(parts.map((x) => (x.index ? x : mergeVertices(x))))!;
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
}

function variantOf(t: Tree) {
  return Math.floor(t.rand * VARIANTS) % VARIANTS;
}

export class Trees3D {
  readonly group = new THREE.Group();
  private material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, envMapIntensity: 0.6 });
  private geos = new Map<string, THREE.BufferGeometry>();
  /** tree index → where its instance lives */
  private slot: { meshes: THREE.InstancedMesh[]; i: number }[] = [];
  private lods: { near: THREE.InstancedMesh; far: THREE.InstancedMesh; x: number; z: number }[] = [];
  private hidden = new Uint8Array(0);
  private animated = new Map<number, THREE.Mesh>();
  private stumps = new Map<number, THREE.Mesh>();
  private lying = new Map<number, THREE.Mesh>();
  private logMeshes = new Map<number, THREE.Mesh>();
  private stumpGeo = new THREE.CylinderGeometry(0.13, 0.17, 0.22, 8).translate(0, 0.11, 0);
  readonly logGeo = new THREE.CylinderGeometry(0.11, 0.12, 1, 9).rotateZ(Math.PI / 2);
  readonly barkMat = new THREE.MeshStandardMaterial({ color: '#5b4632', roughness: 0.95 });
  readonly cutMat = new THREE.MeshStandardMaterial({ color: '#c9a878', roughness: 0.9 });
  private stumpMats = [this.barkMat, this.cutMat, this.cutMat];

  constructor(
    private terrain: Terrain,
    private trees: Tree[],
  ) {
    this.hidden = new Uint8Array(trees.length);
    const buckets = new Map<string, number[]>();
    trees.forEach((t, i) => {
      const key = `${Math.floor(t.x / CHUNK)},${Math.floor(t.y / CHUNK)},${t.species},${variantOf(t)}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = []));
      b.push(i);
    });
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const color = new THREE.Color();
    for (const [key, list] of buckets) {
      const [cx, cy, species, v] = key.split(',');
      const near = new THREE.InstancedMesh(this.geo(species as Species, Number(v)), this.material, list.length);
      near.castShadow = true;
      near.receiveShadow = true;
      const far = new THREE.InstancedMesh(this.farGeo(species as Species), this.material, list.length);
      far.receiveShadow = true;
      list.forEach((ti, i) => {
        const t = trees[ti];
        m.compose(this.basePos(t), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t.rand * 40), new THREE.Vector3().setScalar(t.size));
        near.setMatrixAt(i, m);
        far.setMatrixAt(i, m);
        const k = 0.9 + ((t.rand * 7919) % 1) * 0.2;
        color.setRGB(k, k, k * 0.96);
        near.setColorAt(i, color);
        far.setColorAt(i, color);
        this.slot[ti] = { meshes: [near, far], i };
      });
      near.computeBoundingSphere();
      far.computeBoundingSphere();
      far.visible = false;
      this.group.add(near, far);
      this.lods.push({ near, far, x: (Number(cx) + 0.5) * CHUNK, z: (Number(cy) + 0.5) * CHUNK });
    }
  }

  private farGeos = new Map<Species, THREE.BufferGeometry>();
  private farGeo(species: Species) {
    let g = this.farGeos.get(species);
    if (!g) this.farGeos.set(species, (g = farModelFor(species)));
    return g;
  }

  /** Detailed, shadow-casting trees near the camera target; simple ones farther out. */
  updateLod(tx: number, tz: number, camDist: number) {
    const nearR = Math.min(48, Math.max(22, camDist * 1.1));
    for (const l of this.lods) {
      // Distance from the target to the chunk's nearest edge.
      const dx = Math.max(0, Math.abs(tx - l.x) - CHUNK / 2);
      const dz = Math.max(0, Math.abs(tz - l.z) - CHUNK / 2);
      const isNear = camDist < 70 && Math.hypot(dx, dz) < nearR;
      l.near.visible = isNear;
      l.far.visible = !isNear;
    }
  }

  geo(species: Species, v: number) {
    const key = `${species}${v}`;
    let g = this.geos.get(key);
    if (!g) this.geos.set(key, (g = modelFor(species, v)));
    return g;
  }

  private basePos(t: Tree) {
    return new THREE.Vector3(t.x, groundHeight(this.terrain, t.x, t.y) - 0.05, t.y);
  }

  private hide(ti: number) {
    if (this.hidden[ti]) return;
    this.hidden[ti] = 1;
    const s = this.slot[ti];
    if (!s) return;
    const m = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const mesh of s.meshes) {
      mesh.setMatrixAt(s.i, m);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** A standalone copy of a tree, for felling animations and fallen trunks. */
  private single(ti: number): THREE.Mesh {
    const t = this.trees[ti];
    const mesh = new THREE.Mesh(this.geo(t.species, variantOf(t)), this.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.scale.setScalar(t.size);
    return mesh;
  }

  /** Orient a tree mesh hinged at its base, tipped `angle` radians toward direction `dir`. */
  private tip(mesh: THREE.Mesh, base: THREE.Vector3, t: Tree, dir: number, angle: number) {
    const axis = new THREE.Vector3(Math.sin(dir), 0, -Math.cos(dir));
    const qa = new THREE.Quaternion().setFromAxisAngle(axis, angle);
    const qs = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t.rand * 40);
    mesh.quaternion.copy(qa.multiply(qs));
    mesh.position.copy(base);
  }

  update(s: Settlement, time: number) {
    const st = s.trees.state;
    // Felling animations.
    for (let ti = 0; ti < st.length; ti++) {
      const state = st[ti];
      if (state === TREE_CHOPPING || state === TREE_FALLING) {
        this.hide(ti);
        let mesh = this.animated.get(ti);
        if (!mesh) {
          mesh = this.single(ti);
          this.animated.set(ti, mesh);
          this.group.add(mesh);
        }
        const t = this.trees[ti];
        const base = this.basePos(t);
        if (state === TREE_CHOPPING) {
          // Shudders with each axe blow.
          const blow = Math.pow(Math.max(0, Math.sin(time * 1.6 * Math.PI * 2)), 8);
          this.tip(mesh, base, t, s.trees.fallDir[ti] || t.rand * 6, blow * 0.025 + s.trees.progress[ti] * 0.03);
        } else {
          const p = s.trees.progress[ti];
          // Slow lean, then accelerating fall, then a small bounce on impact.
          let a: number;
          if (p < 0.85) a = (Math.PI / 2) * Math.pow(p / 0.85, 2.4);
          else a = Math.PI / 2 - Math.sin(((p - 0.85) / 0.15) * Math.PI) * 0.07;
          this.tip(mesh, base, t, s.trees.fallDir[ti], Math.min(Math.PI / 2 - 0.02, a));
        }
      } else if (state === TREE_STUMP || state === TREE_CLEARED) {
        this.hide(ti);
        const a = this.animated.get(ti);
        if (a) {
          this.group.remove(a);
          this.animated.delete(ti);
        }
        if (state === TREE_STUMP && !this.stumps.has(ti)) {
          const t = this.trees[ti];
          const stump = new THREE.Mesh(this.stumpGeo, this.stumpMats);
          stump.position.copy(this.basePos(t));
          stump.scale.setScalar(t.size);
          stump.castShadow = true;
          this.stumps.set(ti, stump);
          this.group.add(stump);
        }
      }
    }

    // Logs on the ground: a fallen, unlimbed tree lies where it fell; limbed logs are bare trunks.
    const alive = new Set<number>();
    for (const log of s.logs) {
      alive.add(log.id);
      if (!log.limbed && log.tree >= 0) {
        let mesh = this.lying.get(log.id);
        if (!mesh) {
          mesh = this.single(log.tree);
          this.lying.set(log.id, mesh);
          this.group.add(mesh);
        }
        const t = this.trees[log.tree];
        const base = this.basePos(t);
        this.tip(mesh, base, t, log.angle, Math.PI / 2 - 0.02);
      } else {
        const old = this.lying.get(log.id);
        if (old) {
          this.group.remove(old);
          this.lying.delete(log.id);
        }
        let mesh = this.logMeshes.get(log.id);
        if (!mesh) {
          mesh = new THREE.Mesh(this.logGeo, [this.barkMat, this.cutMat, this.cutMat]);
          mesh.castShadow = true;
          this.logMeshes.set(log.id, mesh);
          this.group.add(mesh);
        }
        mesh.scale.set(log.length, 1, 1);
        mesh.position.set(log.x, groundHeight(this.terrain, log.x, log.y) + 0.1, log.y);
        mesh.rotation.set(0, -log.angle, 0);
      }
    }
    for (const [id, mesh] of [...this.lying, ...this.logMeshes]) {
      if (!alive.has(id)) {
        this.group.remove(mesh);
        this.lying.delete(id);
        this.logMeshes.delete(id);
      }
    }
  }
}
