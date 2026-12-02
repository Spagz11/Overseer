import { CanvasSource, Container, Graphics, Sprite, Texture, TilingSprite } from 'pixi.js';
import type { Terrain } from '../sim/world/terrain';
import { CHUNK_PX, CHUNK_TILES, TILE_PX, createPaintContext, paintChunk, paintCloudShadows } from './terrainPainter';

/** Pixi scene for one region: painted terrain chunks, drifting cloud shadows, selection marker. */
export class WorldView {
  readonly root = new Container();
  readonly widthPx: number;
  readonly heightPx: number;
  private ground = new Container();
  private clouds: TilingSprite;
  private marker = new Graphics();
  private textures: Texture[] = [];

  private constructor(readonly terrain: Terrain) {
    this.widthPx = terrain.size * TILE_PX;
    this.heightPx = terrain.size * TILE_PX;
    const cloudTex = Texture.from(paintCloudShadows(terrain.seed));
    cloudTex.source.addressMode = 'repeat';
    this.textures.push(cloudTex);
    this.clouds = new TilingSprite({ texture: cloudTex, width: this.widthPx, height: this.heightPx });
    this.clouds.tileScale.set(10);
    this.clouds.alpha = 0.13;
    this.marker.visible = false;
    this.root.addChild(this.ground, this.marker, this.clouds);
  }

  /** Paint all chunks, yielding between them so the loading bar can update. */
  static async build(terrain: Terrain, onProgress: (p: number) => void): Promise<WorldView> {
    const view = new WorldView(terrain);
    const pc = createPaintContext(terrain);
    const chunks = Math.ceil(terrain.size / CHUNK_TILES);
    const total = chunks * chunks;
    let done = 0;
    for (let cy = 0; cy < chunks; cy++) {
      for (let cx = 0; cx < chunks; cx++) {
        const canvas = paintChunk(pc, cx, cy);
        const source = new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear' });
        const tex = new Texture({ source });
        view.textures.push(tex);
        const sprite = new Sprite(tex);
        sprite.position.set(cx * CHUNK_PX, cy * CHUNK_PX);
        view.ground.addChild(sprite);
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

  update(dt: number) {
    // Cloud shadows drift slowly with the wind.
    this.clouds.tilePosition.x += dt * 9;
    this.clouds.tilePosition.y += dt * 4;
  }

  destroy() {
    this.root.destroy({ children: true });
    for (const t of this.textures) t.destroy(true);
  }
}
