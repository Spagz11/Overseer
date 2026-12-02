import * as THREE from 'three';
import { registerSW } from 'virtual:pwa-register';
import './style.css';
import { attachGestures } from './input/gestures';
import { BUILDINGS, ITEMS } from './sim/economy/defs';
import { type Settlement, type Villager, createDemoSettlement } from './sim/settlement';
import { generateTerrain, groundHeight } from './sim/world/terrain';
import { placeTrees } from './sim/world/trees';
import { Buildings3D } from './three/buildings3d';
import { CameraRig } from './three/cameraRig';
import { People3D } from './three/people3d';
import { buildScene3D, createRenderer, followSun } from './three/scene3d';
import { Trees3D } from './three/trees3d';
import { loading } from './ui/hud';

registerSW({ immediate: true });

const ROLE_NAME = { woodcutter: 'Woodcutter', sawyer: 'Sawyer', builder: 'Builder', hauler: 'Hauler' } as const;

function describeActivity(s: Settlement, v: Villager): string {
  const step = v.steps[0];
  const nextReal = v.steps.find((x) => x.t !== 'goto');
  const bname = (id: number) => {
    const b = s.building(id);
    return b ? BUILDINGS[b.kind].name.toLowerCase() : 'site';
  };
  if (!step) return 'Thinking';
  switch (step.t) {
    case 'goto':
      if (v.carrying?.type === 'log') return `Dragging a log to the ${nextReal && 'b' in nextReal ? bname(nextReal.b) : 'yard'}`;
      if (v.carrying) return `Carrying ${ITEMS[v.carrying.type].name.toLowerCase()} to the ${nextReal && 'b' in nextReal ? bname(nextReal.b) : 'store'}`;
      if (nextReal?.t === 'chop') return `Going to fell a ${s.treeList[nextReal.tree].species}`;
      if (nextReal?.t === 'take') return `Fetching ${ITEMS[nextReal.type].name.toLowerCase()} from the ${bname(nextReal.b)}`;
      if (nextReal?.t === 'build') return `Heading to the ${bname(nextReal.b)} site`;
      if (nextReal?.t === 'work') return 'Going to the saw pit';
      if (nextReal?.t === 'limb' || nextReal?.t === 'takeLog') return 'Going to collect a log';
      return 'Walking';
    case 'chop':
      return `Felling a ${s.treeList[step.tree].species} (${Math.round(v.actionT * 100)}%)`;
    case 'watchFall':
      return 'Timber! Watching it fall';
    case 'limb':
      return 'Limbing the trunk';
    case 'takeLog':
      return 'Hitching the log';
    case 'take':
      return `Picking up ${ITEMS[step.type].name.toLowerCase()}`;
    case 'deliver':
      return `Unloading at the ${bname(step.b)}`;
    case 'build': {
      const b = s.building(step.b);
      return b ? `Building the ${BUILDINGS[b.kind].name.toLowerCase()} (${Math.round(s.progress(b) * 100)}%)` : 'Building';
    }
    case 'work':
      return `Sawing planks (${Math.round(v.actionT * 100)}%)`;
    case 'wait':
      return v.role === 'woodcutter' ? 'Resting — no timber needed right now' : 'Waiting for work';
  }
}

function describeBuilding(s: Settlement, id: number): { title: string; rows: [string, string][] } {
  const b = s.building(id)!;
  const def = BUILDINGS[b.kind];
  const rows: [string, string][] = [];
  if (!b.built) {
    rows.push(['Construction', `${Math.round(s.progress(b) * 100)}%`]);
    for (const [k, n] of Object.entries(def.cost)) rows.push([ITEMS[k as keyof typeof ITEMS].name, `${b.delivered[k as keyof typeof ITEMS] ?? 0} / ${n} delivered`]);
  } else {
    for (const [k, n] of Object.entries(b.stock)) if (n) rows.push([ITEMS[k as keyof typeof ITEMS].name, `${n} stored`]);
    for (const [k, n] of Object.entries(b.output)) if (n) rows.push([ITEMS[k as keyof typeof ITEMS].name, `${n} ready`]);
    if (rows.length === 0) rows.push(['Status', 'In use']);
  }
  return { title: def.name, rows };
}

async function main() {
  const seed = (() => {
    try {
      const v = localStorage.getItem('overseer.seed');
      if (v) return Number(v) >>> 0;
    } catch {
      /* ignore */
    }
    return 20261202;
  })();

  const renderer = createRenderer(document.getElementById('game')!);
  loading.show('Surveying the land…');
  await new Promise((r) => setTimeout(r, 30));
  const terrain = generateTerrain(seed);
  const trees = placeTrees(terrain);
  const sim = createDemoSettlement(terrain, trees);
  loading.show('Shaping the valley…');
  const world = await buildScene3D(renderer, terrain, trees, (p) => loading.progress(p * 0.9));
  loading.show('Growing the forest…');
  await new Promise((r) => setTimeout(r, 30));
  const trees3d = new Trees3D(terrain, trees);
  const people = new People3D(terrain, trees3d.barkMat, trees3d.cutMat, trees3d.logGeo);
  const buildings = new Buildings3D(terrain);
  world.scene.add(trees3d.group, people.group, buildings.group);

  const rig = new CameraRig(terrain, window.innerWidth / window.innerHeight, terrain.start.x + 2, terrain.start.y + 2);

  // ---- HUD ----
  const hud = document.getElementById('hud')!;
  hud.innerHTML = `
    <div class="hud-top">
      <div class="brand">OVERSEER</div>
      <div class="hud-top-right">
        <button class="btn" data-speed="0">❚❚</button>
        <button class="btn active" data-speed="1">1×</button>
        <button class="btn" data-speed="3">3×</button>
        <button class="btn" data-speed="8">8×</button>
        <button class="btn" data-act="centre">⌖</button>
        <a class="btn" href="./">2D</a>
      </div>
    </div>
    <div class="inspect hidden"></div>
    <div class="build-tag">3D preview · tap a villager or building</div>`;
  let speed = 1;
  hud.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) =>
    b.addEventListener('click', () => {
      speed = Number(b.dataset.speed);
      hud.querySelectorAll('[data-speed]').forEach((o) => o.classList.toggle('active', o === b));
    }),
  );
  hud.querySelector('[data-act="centre"]')!.addEventListener('click', () => {
    rig.stop();
    rig.tx = terrain.start.x + 2;
    rig.tz = terrain.start.y + 2;
    rig.dist = 22;
  });
  const inspectEl = hud.querySelector<HTMLDivElement>('.inspect')!;
  let selected: { kind: 'villager' | 'building'; id: number } | null = null;
  inspectEl.addEventListener('click', () => {
    selected = null;
    inspectEl.classList.add('hidden');
  });
  const showInspect = () => {
    if (!selected) return;
    let title = '';
    let rows: [string, string][] = [];
    if (selected.kind === 'villager') {
      const v = sim.villagers.find((x) => x.id === selected!.id)!;
      title = `${v.name} · ${ROLE_NAME[v.role]}`;
      rows = [['Doing', describeActivity(sim, v)]];
      if (v.carrying) rows.push(['Carrying', `${v.carrying.count} ${ITEMS[v.carrying.type].name.toLowerCase()}`]);
    } else {
      ({ title, rows } = describeBuilding(sim, selected.id));
    }
    inspectEl.innerHTML =
      `<div class="inspect-title">${title}</div>` +
      rows.map(([k, val]) => `<div class="inspect-row"><span>${k}</span><span>${val}</span></div>`).join('');
    inspectEl.classList.remove('hidden');
  };

  const project = (x: number, y: number, z: number) => {
    const p = new THREE.Vector3(x, y, z).project(rig.camera);
    return { x: (p.x * 0.5 + 0.5) * window.innerWidth, y: (-p.y * 0.5 + 0.5) * window.innerHeight, front: p.z < 1 };
  };
  const pick = (sx: number, sy: number) => {
    let best: { kind: 'villager' | 'building'; id: number } | null = null;
    let bd = 44;
    for (const v of sim.villagers) {
      const p = project(v.x, groundHeight(terrain, v.x, v.y) + 0.25, v.y);
      const d = Math.hypot(p.x - sx, p.y - sy);
      if (p.front && d < bd) {
        bd = d;
        best = { kind: 'villager', id: v.id };
      }
    }
    if (!best) {
      bd = 70;
      for (const b of sim.buildings) {
        const p = project(b.x, groundHeight(terrain, b.x, b.y) + 0.4, b.y);
        const d = Math.hypot(p.x - sx, p.y - sy);
        if (p.front && d < bd) {
          bd = d;
          best = { kind: 'building', id: b.id };
        }
      }
    }
    selected = best;
    if (best) showInspect();
    else inspectEl.classList.add('hidden');
  };

  attachGestures(renderer.domElement, {
    onPan: (dx, dy) => rig.panBy(dx, dy, window.innerHeight),
    onZoom: (f) => rig.zoom(f),
    onRotate: (da) => rig.rotate(da),
    onFling: (vx, vy) => rig.fling(vx, vy, window.innerHeight),
    onTouchStart: () => rig.stop(),
    onTap: pick,
    onLongPress: pick,
  });

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    rig.camera.aspect = window.innerWidth / window.innerHeight;
    rig.camera.updateProjectionMatrix();
  });

  // ---- loop ----
  let acc = 0;
  let last = performance.now();
  let animTime = 0;
  let inspectTimer = 0;
  const STEP = 0.1;
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    acc += dt * speed;
    let n = 0;
    while (acc >= STEP && n++ < 40) {
      sim.tick(STEP);
      acc -= STEP;
    }
    animTime += dt * speed;
    rig.update(dt, window.innerHeight);
    followSun(world, rig.tx, rig.tz, rig.dist * 1.1);
    trees3d.updateLod(rig.tx, rig.tz, rig.dist);
    trees3d.update(sim, animTime);
    people.update(sim);
    buildings.update(sim);
    inspectTimer += dt;
    if (selected && inspectTimer > 0.4) {
      inspectTimer = 0;
      showInspect();
    }
    renderer.render(world.scene, rig.camera);
    requestAnimationFrame(frame);
  };
  loading.hide();
  requestAnimationFrame(frame);

  (window as unknown as { __overseer3d: object }).__overseer3d = { rig, sim, renderer, ready: true, tick: (s: number) => { for (let t = 0; t < s; t += STEP) sim.tick(STEP); } };
}

main().catch((err) => {
  console.error(err);
  loading.show('Something went wrong. Please reload.');
});
