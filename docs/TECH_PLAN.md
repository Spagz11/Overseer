# Technical Plan

## Platform decision

**Installable web app (PWA) for iPhone, played in landscape from the Home Screen.**

Why not a native iOS app: that needs a Mac with Xcode, an Apple Developer account
($99/yr) for long-term installs, and App Store/TestFlight steps. A PWA:
- runs full-screen from the Home Screen icon (Safari → Share → *Add to Home Screen*)
- works offline once loaded
- updates instantly when we push
- can later be wrapped as a native app with Capacitor if ever wanted

## Stack

| Concern | Choice | Reason |
|---|---|---|
| Language | **TypeScript** | Safer for a large simulation codebase |
| Build tool | **Vite** | Fast dev server, simple static output |
| Rendering | **PixiJS v8** (WebGL) | Fast 2D sprites on mobile Safari, thousands of objects; custom shaders for lighting, shadows, mist, wind and seasonal tint to get a Manor Lords-like mood |
| Simulation | Plain TS, data-oriented (ECS-style) | Deterministic, testable, separate from rendering |
| Off-main-thread | **Web Worker** for the sim (when needed) | Keeps touch input and rendering smooth |
| Map generation | `simplex-noise` + seeded RNG | Reproducible worlds from a seed |
| Saves | **IndexedDB** (via `idb-keyval`) | Larger capacity than localStorage |
| Offline/install | `vite-plugin-pwa` | Manifest + service worker |
| Tests | **Vitest** (sim logic), **Playwright** (iPhone viewport smoke tests) | |
| Hosting | **GitHub Pages** via GitHub Actions | Free, deploys on every push to `main` |

## Architecture

```
src/
  main.ts            app bootstrap, PWA registration
  sim/               pure game simulation (no rendering, no DOM)
    world/           terrain gen, tiles, resources
    agents/          villagers: needs, jobs, pathfinding
    economy/         stockpiles, production chains, hauling
    military/        levies, units, formations, morale, battles
    events/          raids, wars, disasters, migrants, merchants
    time/            ticks, day/night, seasons, eras
  render/            PixiJS views reading sim state
  input/             touch gestures: pan, pinch, tap, long-press
  ui/                HUD, radial menus, panels (DOM overlay)
  save/              serialize/deserialize, IndexedDB slots
  assets/            sprites, audio
```

Key rule: **`sim/` never imports `render/` or `ui/`.** The simulation runs at
fixed ticks and can be tested headless. Rendering only reads from it.

## iPhone-specific concerns

- Safe areas: `viewport-fit=cover` + CSS `env(safe-area-inset-*)`
- Prevent Safari pinch-zoom/bounce: `touch-action: none`, handle gestures ourselves
- Lock to landscape via manifest `orientation: landscape` (and show a "rotate" hint in portrait)
- Save on `visibilitychange` (iOS may kill backgrounded tabs)
- Keep memory modest: texture atlases, cap villager count, pool sprites
- Target 60 fps on recent iPhones and a 30 fps floor on older ones

## Testing on the phone

1. Every push to `main` deploys to `https://<user>.github.io/<repo>/`.
2. Open that URL in Safari on iPhone → Share → Add to Home Screen.
3. In this cloud session I also test with Playwright using an emulated iPhone
   (landscape) and screenshots, so obvious breakage is caught before you play.

## Environment (cloud session) — verified available

- Node 22, npm 10, git
- Chromium + Playwright preinstalled (iPhone emulation for screenshots)
- Dependencies get installed when coding begins (`npm install`), not yet.

## Milestones

0. **Setup** — repo, docs, this plan *(now)*
1. **Skeleton** — Vite + Pixi + PWA, blank map with pan/zoom on iPhone, deployed to Pages
2. **World** — seeded terrain, forests, water, rendered as tiles
3. **People** — villagers spawn, wander, basic needs, pathfinding
4. **Economy** — gather → haul → store; build huts & storehouse
5. **Time & survival** — seasons, winter firewood/food, births/deaths, migration
6. **Combat MVP** — wolves + bandit raid, raise levies, move/attack/retreat; save/load → **MVP playable**
7. Iterate: art/lighting pass, regions, rival lords & wars, walls, trade, more chains, sound

Art style is decided: painterly 2.5D with PixiJS (see ART_DIRECTION.md). If it is
ever switched to 3D, only `render/` is replaced (e.g. with Three.js); `sim/` is unaffected.


## 2D vs tilted 3D (under evaluation)

Two playable views share the same simulation (`src/sim/` is renderer-independent):

| | 2D painterly (`/`) | Tilted 3D (`/3d.html`) |
|---|---|---|
| Renderer | PixiJS v8 | Three.js r187 (WebGL2) |
| Look | Painted aerial map | Real terrain relief, sun shadows, haze, rotating camera |
| Felling / hauling | Hard to read top-down | Natural: trees fall on a hinge, logs dragged by rope |
| Construction stages | Needs many sprites | Assembled from parts per stage |
| Phone cost | Light | Heavier: LOD trees, shadows only near camera (~0.6–2M triangles) |
| Art pipeline | Painted sprites (procedural/AI) | Procedural meshes now; CC0 models later (e.g. Quaternius, Poly Haven) |

3D performance measures: per-chunk instanced trees, near/far tree LOD, only near trees cast
shadows, shadow box follows the camera, fog limits draw distance, camera stays above canopy.
