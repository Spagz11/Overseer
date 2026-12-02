import { CanvasSource, Container, Graphics, Rectangle, Sprite, Texture, TilingSprite } from 'pixi.js';
import type { Terrain } from '../sim/world/terrain';
import type { Tree } from '../sim/world/trees';
import { CHUNK_PX, CHUNK_TILES, TILE_PX, createPaintContext, paintChunk, paintCloudShadows } from './terrainPainter';
import { ART_SCALE, type TreeVariant, buildTreeAtlas, variantFor } from './treeArt';

/** How far a crown can poke outside its chunk, in world px (for culling). */
const CULL_MARGIN = 48;

interface Chunk {
  ground: Sprite;
  trees: Container;
  x: number;
  y: number;
}

/**
 * Pixi scene for one region: painted ground chunks (with baked tree shadows), tree crown
 * sprites from a procedurally painted atlas, drifting cloud shadows and a selection marker.
 */
export class WorldView {
  readonly root = new Container();
  readonly widthPx: number;
  readonly heightPx: number;
  private groundLayer = new Container();
  private treeLayer = new Container();
  private clouds: TilingSprite;
  private marker = new Graphics();
  private textures: Texture[] = [];
  private chunks: Chunk[] = [];

  private constructor(readonly terrain: Terrain) {
    this.widthPx = terrain.size * TILE_PX;
    this.heightPx = terrain.size * TILE_PX;
    const cloudTex = Texture.from(paintCloudShadows(terrain.seed));
    cloudTex.source.addressMode = 'repeat';
    this.textures.push(cloudTex);
    this.clouds = new TilingSprite({ texture: cloudTex, width: this.widthPx, height: this.heightPx });
    this.clouds.tileScale.set(10);
    this.clouds.alpha = 0.08;
    this.marker.visible = false;
    this.root.addChild(this.groundLayer, this.marker, this.treeLayer, this.clouds);
  }

  /** Paint everything, yielding between chunks so the loading bar can update. */
  static async build(terrain: Terrain, trees: Tree[], onProgress: (p: number) => void): Promise<WorldView> {
    const view = new WorldView(terrain);
    const atlas = buildTreeAtlas(terrain.seed);
    const atlasSource = new CanvasSource({ resource: atlas.canvas, autoGenerateMipmaps: true, scaleMode: 'linear' });
    const frameTex = new Map<TreeVariant, Texture>();
    const texFor = (v: TreeVariant) => {
      let t = frameTex.get(v);
      if (!t) {
        t = new Texture({ source: atlasSource, frame: new Rectangle(v.x, v.y, v.w, v.h) });
        frameTex.set(v, t);
        view.textures.push(t);
      }
      return t;
    };

    const pc = createPaintContext(terrain, trees, atlas);
    const n = Math.ceil(terrain.size / CHUNK_TILES);
    const total = n * n;
    let done = 0;
    await new Promise((r) => setTimeout(r, 0));
    for (let cy = 0; cy < n; cy++) {
      for (let cx = 0; cx < n; cx++) {
        const canvas = paintChunk(pc, cx, cy);
        const source = new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear' });
        const tex = new Texture({ source });
        view.textures.push(tex);
        const ground = new Sprite(tex);
        ground.position.set(cx * CHUNK_PX, cy * CHUNK_PX);
        view.groundLayer.addChild(ground);

        const treeC = new Container();
        const list = (pc.treesByChunk.get(cy * 1024 + cx) ?? []).slice().sort((a, b) => a.y - b.y);
        for (const t of list) {
          const v = variantFor(atlas, t);
          const sp = new Sprite(texFor(v));
          sp.anchor.set(0.5);
          sp.position.set(t.x * TILE_PX, t.y * TILE_PX);
          sp.scale.set(t.size / ART_SCALE);
          // Subtle individual colour variation.
          const k = 235 + Math.floor(t.rand * 20);
          const kr = Math.min(255, k + Math.floor((t.rand * 7919) % 12) - 4);
          sp.tint = (kr << 16) | (k << 8) | Math.max(0, k - 8);
          treeC.addChild(sp);
        }
        view.treeLayer.addChild(treeC);
        view.chunks.push({ ground, trees: treeC, x: cx * CHUNK_PX, y: cy * CHUNK_PX });
        onProgress(++done / total);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    return view;
  }

  /** Highlight one tile with a soft outline. */
  select(tx: number, ty: number) {
    const g = this.marker;
    g.clear();
    g.rect(tx * TILE_PX, ty * TILE_PX, TILE_PX, TILE_PX).stroke({ width: 1.5, color: 0xf3e6c4, alpha: 0.9 });
    g.visible = true;
  }

  clearSelection() {
    this.marker.visible = false;
  }

  /** dt in seconds; view = visible world rectangle (for culling off-screen chunks). */
  update(dt: number, view: { x: number; y: number; w: number; h: number }) {
    this.clouds.tilePosition.x += dt * 9;
    this.clouds.tilePosition.y += dt * 4;
    for (const c of this.chunks) {
      const vis =
        c.x - CULL_MARGIN < view.x + view.w &&
        c.x + CHUNK_PX + CULL_MARGIN > view.x &&
        c.y - CULL_MARGIN < view.y + view.h &&
        c.y + CHUNK_PX + CULL_MARGIN > view.y;
      c.ground.visible = vis;
      c.trees.visible = vis;
    }
  }

  destroy() {
    this.root.destroy({ children: true });
    for (const t of this.textures) t.destroy(true);
  }
}
