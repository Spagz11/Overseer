// Screenshots the 3D preview on an emulated iPhone, catching key logistics moments.
// Usage: npm run build && node scripts/screenshot3d.mjs [outDir]
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const { chromium, devices } = pw;

const outDir = process.argv[2] ?? 'screenshots3d';
mkdirSync(outDir, { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--port', '4174', '--strictPort'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'], serviceWorkers: 'block' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.addInitScript(() => localStorage.setItem('overseer.seed', '20261202'));
const t0 = Date.now();
await page.goto('http://localhost:4174/Overseer/3d.html');
await page.waitForFunction(() => window.__overseer3d?.ready, null, { timeout: 180000 });
console.log(`ready in ${Date.now() - t0} ms`);

const shot = async (name) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${outDir}/${name}.png` });
  const tris = await page.evaluate(() => window.__overseer3d.renderer.info.render.triangles);
  console.log(name, 'triangles', tris);
};
// Advance the sim until a villager matches, then frame the camera on them.
const focus = async (pred, dist, maxSeconds = 600) => {
  const found = await page.evaluate(([predSrc, dist, maxSeconds]) => {
    const o = window.__overseer3d;
    const pred = new Function(`return (${predSrc})`)();
    for (let t = 0; t < maxSeconds; t += 0.1) {
      const v = o.sim.villagers.find((v) => pred(v, o.sim));
      if (v) {
        o.rig.stop();
        o.rig.tx = v.x; o.rig.tz = v.y; o.rig.dist = dist;
        o.rig.yaw = v.facing + Math.PI / 2 + 0.6;
        return `${v.name} ${v.anim} t=${o.sim.time.toFixed(0)}`;
      }
      o.tick(0.1);
    }
    return null;
  }, [pred.toString(), dist, maxSeconds]);
  console.log('focus', found);
  return found;
};

await shot('1-start');
await focus((v) => v.anim === 'chop' && v.steps[0]?.t === 'chop' && v.actionT > 0.5, 10);
await shot('2-chopping');
await focus((v) => v.anim === 'watch' && v.actionT > 0.55, 13);
await shot('3-falling');
await focus((v) => v.anim === 'drag', 9);
await shot('4-dragging');
await focus((v, s) => v.anim === 'build' && s.progress(s.building(v.steps[0].b)) > 0.5, 10, 1200);
await shot('5-building');
await page.evaluate(() => { const o = window.__overseer3d; o.tick(900); o.rig.tx = o.sim.terrain.start.x; o.rig.tz = o.sim.terrain.start.y; o.rig.dist = 30; });
await shot('6-settlement');
await page.evaluate(() => { const o = window.__overseer3d; o.rig.dist = 90; });
await shot('7-overview');

await browser.close();
server.kill();
if (errors.length) { console.error('Page errors:\n' + errors.join('\n')); process.exit(1); }
console.log('done');
process.exit(0);
