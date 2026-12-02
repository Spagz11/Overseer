import { Application } from 'pixi.js';
import { registerSW } from 'virtual:pwa-register';
import './style.css';
import { attachGestures } from './input/gestures';
import { Camera } from './render/camera';
import { TILE_PX } from './render/terrainPainter';
import { WorldView } from './render/worldView';
import { elevationMetres, generateTerrain, tileKind, type Terrain } from './sim/world/terrain';
import { placeTrees } from './sim/world/trees';
import { Hud, loading } from './ui/hud';

registerSW({ immediate: true });

const SEED_KEY = 'overseer.seed';

function storedSeed(): number | null {
  try {
    const v = localStorage.getItem(SEED_KEY);
    return v ? Number(v) >>> 0 : null;
  } catch {
    return null;
  }
}

function storeSeed(seed: number) {
  try {
    localStorage.setItem(SEED_KEY, String(seed));
  } catch {
    /* private mode: fine, just not remembered */
  }
}

const randomSeed = () => (Math.random() * 2 ** 32) >>> 0;

const describe = {
  kind: { water: 'River', shore: 'Riverbank', meadow: 'Meadow', forest: 'Woodland', rock: 'Rocky ground' } as const,
  level(v: number, words: [string, string, string, string]) {
    return v < 0.25 ? words[0] : v < 0.5 ? words[1] : v < 0.75 ? words[2] : words[3];
  },
};

async function main() {
  const app = new Application();
  await app.init({
    resizeTo: window,
    background: '#1d1a14',
    antialias: false,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoDensity: true,
    powerPreference: 'high-performance',
  });
  document.getElementById('game')!.appendChild(app.canvas);

  let terrain: Terrain;
  let world: WorldView | null = null;
  const camera = new Camera(1, 1, app.screen.width, app.screen.height);

  const hud = new Hud(document.getElementById('hud')!, {
    onNewLand: () => void loadLand(randomSeed()),
    onRecentre: () => {
      camera.stop();
      camera.setScale(1.2);
      camera.centerOn((terrain.start.x + 0.5) * TILE_PX, (terrain.start.y + 0.5) * TILE_PX);
    },
  });

  let busy = false;
  async function loadLand(seed: number) {
    if (busy) return;
    busy = true;
    loading.show('Surveying the land…');
    await new Promise((r) => setTimeout(r, 30));
    world?.destroy();
    world = null;
    hud.hideInspect();
    terrain = generateTerrain(seed);
    loading.show('Painting the countryside…');
    const trees = placeTrees(terrain);
    world = await WorldView.build(terrain, trees, (p) => loading.progress(p));
    app.stage.addChild(world.root);
    camera.worldW = world.widthPx;
    camera.worldH = world.heightPx;
    camera.resize(app.screen.width, app.screen.height);
    camera.stop();
    camera.setScale(1.2);
    camera.centerOn((terrain.start.x + 0.5) * TILE_PX, (terrain.start.y + 0.5) * TILE_PX);
    hud.setSeed(seed);
    storeSeed(seed);
    loading.hide();
    busy = false;
  }

  function inspect(sx: number, sy: number) {
    if (!world) return;
    const p = camera.screenToWorld(sx, sy);
    const tx = Math.floor(p.x / TILE_PX);
    const ty = Math.floor(p.y / TILE_PX);
    if (tx < 0 || ty < 0 || tx >= terrain.size || ty >= terrain.size) return;
    const i = ty * terrain.size + tx;
    const kind = tileKind(terrain, tx, ty);
    world.select(tx, ty);
    const rows: [string, string][] = [['Elevation', `${elevationMetres(terrain, tx, ty).toFixed(0)} m above river`]];
    if (kind !== 'water') {
      rows.push(['Soil', describe.level(terrain.fertility[i], ['Poor', 'Fair', 'Good', 'Rich'])]);
      rows.push(['Ground', describe.level(terrain.moisture[i], ['Dry', 'Firm', 'Damp', 'Wet'])]);
      rows.push(['Trees', describe.level(terrain.forest[i], ['None', 'Scattered', 'Woodland', 'Dense forest'])]);
    }
    hud.showInspect({ title: describe.kind[kind], rows });
  }

  attachGestures(app.canvas, {
    onPan: (dx, dy) => camera.panBy(dx, dy),
    onZoom: (f, cx, cy) => camera.zoomAt(f, cx, cy),
    onFling: (vx, vy) => camera.fling(vx, vy),
    onTouchStart: () => camera.stop(),
    onTap: (x, y) => inspect(x, y),
    onLongPress: (x, y) => inspect(x, y),
  });

  window.addEventListener('resize', () => camera.resize(app.screen.width, app.screen.height));

  app.ticker.add((t) => {
    const dt = Math.min(0.05, t.deltaMS / 1000);
    camera.update(dt);
    if (world) {
      const s = camera.scale;
      world.update(dt, {
        x: camera.x - app.screen.width / (2 * s),
        y: camera.y - app.screen.height / (2 * s),
        w: app.screen.width / s,
        h: app.screen.height / s,
      });
      world.root.scale.set(s);
      world.root.position.set(
        Math.round(app.screen.width / 2 - camera.x * s),
        Math.round(app.screen.height / 2 - camera.y * s),
      );
    }
  });

  await loadLand(storedSeed() ?? randomSeed());

  // Expose a tiny hook for automated screenshot tests.
  (window as unknown as { __overseer: object }).__overseer = { camera, get terrain() { return terrain; }, ready: true };
}

main().catch((err) => {
  console.error(err);
  loading.show('Something went wrong. Please reload.');
});
