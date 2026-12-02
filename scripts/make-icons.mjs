// Renders the app icon (SVG) to PNGs using the preinstalled Playwright Chromium.
import { createRequire } from 'node:module';
// Use the project's Playwright if installed, else the one preinstalled in the dev container.
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require('/opt/node-tools/node_modules/playwright'); }
const { chromium } = pw;
import { mkdirSync } from 'node:fs';

const svg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="bg" cx="40%" cy="35%" r="80%">
      <stop offset="0" stop-color="#6f7f47"/><stop offset="0.55" stop-color="#4b5a33"/><stop offset="1" stop-color="#23281a"/>
    </radialGradient>
    <linearGradient id="river" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#6d8a80"/><stop offset="1" stop-color="#3c5a5e"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" fill="url(#bg)"/>
  <path d="M300 -10 C 230 120, 360 210, 270 300 S 190 430, 250 530 L 300 530 C 250 430, 330 360, 320 300 S 290 120, 350 -10 Z" fill="url(#river)" opacity="0.95"/>
  <g fill="#2f4128">
    <circle cx="110" cy="120" r="46"/><circle cx="160" cy="80" r="38"/><circle cx="70" cy="190" r="40"/>
    <circle cx="420" cy="400" r="48"/><circle cx="450" cy="330" r="36"/><circle cx="380" cy="460" r="40"/>
  </g>
  <g fill="#8fa05a" opacity="0.5">
    <circle cx="96" cy="104" r="18"/><circle cx="150" cy="66" r="14"/><circle cx="408" cy="384" r="18"/>
  </g>
  <g transform="translate(150 250)">
    <polygon points="0,40 50,0 100,40" fill="#b59a5e"/><rect x="10" y="40" width="80" height="56" fill="#d9c9a3"/>
    <rect x="40" y="62" width="20" height="34" fill="#4a3624"/>
  </g>
  <circle cx="256" cy="256" r="236" fill="none" stroke="#e9d9ad" stroke-opacity="0.35" stroke-width="6"/>
</svg>`;

mkdirSync('public/icons', { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.screenshot({ path: `public/icons/${name}` });
}
await browser.close();
console.log('icons written');
