import * as THREE from 'three';
import { CHUNK_PX, CHUNK_TILES, createPaintContext, paintChunk } from '../render/terrainPainter';
import { RIVER_SURFACE, type Terrain, groundHeight, sampleField } from '../sim/world/terrain';
import type { Tree } from '../sim/world/trees';

/**
 * World axes: x = tile x, z = tile y, y = up. 1 unit = 1 tile ≈ 4 m.
 * Sun comes from the upper-left of the map (matching the 2D art direction).
 */
export interface Scene3D {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  terrainMeshes: THREE.Mesh[];
  water: THREE.Mesh[];
}

export function createRenderer(container: HTMLElement): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);
  return renderer;
}

/** A soft summer sky used both as background and as image-based lighting. */
function skyEnvironment(renderer: THREE.WebGLRenderer): { env: THREE.Texture; bg: THREE.Texture } {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#6f93b8');
  g.addColorStop(0.45, '#b9c9d3');
  g.addColorStop(0.5, '#d8d6c4');
  g.addColorStop(0.55, '#8a8a68');
  g.addColorStop(1, '#4a4a34');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 2, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(tex).texture;
  pmrem.dispose();
  return { env, bg: tex };
}

export async function buildScene3D(
  renderer: THREE.WebGLRenderer,
  terrain: Terrain,
  trees: Tree[],
  onProgress: (p: number) => void,
): Promise<Scene3D> {
  const scene = new THREE.Scene();
  const sky = skyEnvironment(renderer);
  scene.environment = sky.env;
  scene.background = new THREE.Color('#b7c3c4');
  // Atmospheric haze: distant land fades into the sky colour, as in Manor Lords.
  scene.fog = new THREE.Fog('#b7c3c4', 60, 190);

  const hemi = new THREE.HemisphereLight('#cfd9e0', '#4b4a32', 0.55);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#ffe6c2', 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  const sc = sun.shadow.camera;
  sc.left = -45;
  sc.right = 45;
  sc.top = 45;
  sc.bottom = -45;
  sc.near = 1;
  sc.far = 200;
  scene.add(sun, sun.target);

  // Terrain: one mesh per painted chunk so off-screen chunks are culled.
  const pc = createPaintContext(terrain, trees, null, false);
  const n = Math.ceil(terrain.size / CHUNK_TILES);
  const terrainMeshes: THREE.Mesh[] = [];
  const water: THREE.Mesh[] = [];
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#2f4c4e',
    roughness: 0.12,
    metalness: 0.0,
    transparent: true,
    opacity: 0.78,
    envMapIntensity: 1.2,
  });
  const seg = CHUNK_TILES; // one vertex per tile corner
  for (let cy = 0; cy < n; cy++) {
    for (let cx = 0; cx < n; cx++) {
      const canvas = paintChunk(pc, cx, cy);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;

      const geo = new THREE.PlaneGeometry(CHUNK_TILES, CHUNK_TILES, seg * 2, seg * 2);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const ox = cx * CHUNK_TILES + CHUNK_TILES / 2;
      const oz = cy * CHUNK_TILES + CHUNK_TILES / 2;
      const normals = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) + ox;
        const z = pos.getZ(i) + oz;
        pos.setY(i, groundHeight(terrain, x, z));
        // Analytic normals so chunk seams match exactly.
        const e = 0.5;
        const dx = groundHeight(terrain, x + e, z) - groundHeight(terrain, x - e, z);
        const dz = groundHeight(terrain, x, z + e) - groundHeight(terrain, x, z - e);
        const nv = new THREE.Vector3(-dx, 2 * e, -dz).normalize();
        normals.set([nv.x, nv.y, nv.z], i * 3);
      }
      geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(ox, 0, oz);
      mesh.receiveShadow = true;
      scene.add(mesh);
      terrainMeshes.push(mesh);

      // River surface: vertices outside the river sink under the bank, so only the channel shows.
      let hasWater = false;
      for (let ty = cy * CHUNK_TILES; ty < (cy + 1) * CHUNK_TILES && !hasWater; ty++)
        for (let tx = cx * CHUNK_TILES; tx < (cx + 1) * CHUNK_TILES; tx++) {
          const i = ty * terrain.size + tx;
          if (terrain.riverDist[i] < terrain.riverHalfWidth[i] + 1) {
            hasWater = true;
            break;
          }
        }
      if (hasWater) {
        const wg = new THREE.PlaneGeometry(CHUNK_TILES, CHUNK_TILES, seg, seg);
        wg.rotateX(-Math.PI / 2);
        const wp = wg.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < wp.count; i++) {
          const x = wp.getX(i) + ox;
          const z = wp.getZ(i) + oz;
          const ws = sampleField(terrain, terrain.riverDist, x, z) - sampleField(terrain, terrain.riverHalfWidth, x, z);
          wp.setY(i, ws < 1.5 ? RIVER_SURFACE : RIVER_SURFACE - 3);
        }
        wg.computeVertexNormals();
        const wm = new THREE.Mesh(wg, waterMat);
        wm.position.set(ox, 0, oz);
        wm.receiveShadow = true;
        scene.add(wm);
        water.push(wm);
      }

      onProgress((cy * n + cx + 1) / (n * n));
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  void CHUNK_PX;
  return { renderer, scene, sun, terrainMeshes, water };
}

/** Keep the sun's shadow box centred on what the camera is looking at. */
export function followSun(s: Scene3D, tx: number, tz: number, radius: number) {
  const dir = new THREE.Vector3(-0.55, 0.62, -0.5).normalize();
  s.sun.position.set(tx + dir.x * 90, dir.y * 90, tz + dir.z * 90);
  s.sun.target.position.set(tx, 0, tz);
  const r = Math.min(70, Math.max(18, radius));
  const c = s.sun.shadow.camera;
  if (c.right !== r) {
    c.left = -r;
    c.right = r;
    c.top = r;
    c.bottom = -r;
    c.updateProjectionMatrix();
  }
}
