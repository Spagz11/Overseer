// Serves the production build and screenshots it on an emulated iPhone in landscape.
// Usage: npm run build && node scripts/screenshot.mjs [outDir]
import { createRequire } from 'node:module';
// Use the project's Playwright if installed, else the one preinstalled in the dev container.
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const { chromium, devices } = pw;
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const outDir = process.argv[2] ?? 'screenshots';
mkdirSync(outDir, { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], { stdio: 'pipe' });
await new Promise((r) => setTimeout(r, 2500));

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const iphone = devices['iPhone 14 Pro landscape'] ?? devices['iPhone 13 landscape'];
const ctx = await browser.newContext({ ...iphone, serviceWorkers: 'block' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.addInitScript(() => localStorage.setItem('overseer.seed', '20261202'));
const t0 = Date.now();
await page.goto('http://localhost:4173/Overseer/');
await page.waitForFunction(() => window.__overseer?.ready, null, { timeout: 120000 });
console.log(`ready in ${Date.now() - t0} ms`);
await page.waitForTimeout(800);
await page.screenshot({ path: `${outDir}/1-start.png` });

const vp = page.viewportSize();
await page.evaluate(() => window.__overseer.camera.setScale(0));
await page.waitForTimeout(300);
await page.screenshot({ path: `${outDir}/2-overview.png` });
await page.evaluate(() => window.__overseer.camera.setScale(2));
await page.waitForTimeout(300);
await page.screenshot({ path: `${outDir}/3-close.png` });
await page.touchscreen.tap(vp.width / 2, vp.height / 2);
await page.waitForTimeout(400);
await page.screenshot({ path: `${outDir}/4-inspect.png` });

await browser.close();
server.kill();
if (errors.length) {
  console.error('Page errors:\n' + errors.join('\n'));
  process.exit(1);
}
console.log('screenshots written to', outDir);
process.exit(0);
