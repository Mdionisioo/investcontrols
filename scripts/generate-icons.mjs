// Gera os ícones PNG do PWA a partir de public/favicon.svg usando o Chromium do Playwright.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const svg = readFileSync(new URL('../public/favicon.svg', import.meta.url), 'utf8');
const out = (p) => new URL(`../public/${p}`, import.meta.url).pathname;
const targets = [
  { file: 'icons/icon-192.png', size: 192, pad: 0, bg: 'transparent', radius: true },
  { file: 'icons/icon-512.png', size: 512, pad: 0, bg: 'transparent', radius: true },
  { file: 'icons/maskable-512.png', size: 512, pad: 0, bg: '#0a1024', radius: false },
  { file: 'apple-touch-icon.png', size: 180, pad: 0, bg: '#0a1024', radius: false },
  { file: 'favicon-32.png', size: 32, pad: 0, bg: 'transparent', radius: true },
];
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const t of targets) {
  // ícones "maskable"/Apple: sem cantos arredondados (o sistema aplica a máscara) e com área segura
  const body = t.radius ? svg : svg.replace('rx="112"', 'rx="0"').replace('<g fill', '<g transform="translate(51 51) scale(0.8)"><g fill').replace('</svg>', '</g></svg>')
    .replace('<path d="M104', '<path transform="translate(51 51) scale(0.8)" d="M104').replace('<circle cx="408"', '<circle transform="translate(51 51) scale(0.8)" cx="408"');
  await page.setViewportSize({ width: t.size, height: t.size });
  await page.setContent(`<html><body style="margin:0;background:${t.bg}">${body.replace('<svg ', `<svg width="${t.size}" height="${t.size}" `)}</body></html>`);
  await page.screenshot({ path: out(t.file), omitBackground: t.bg === 'transparent', clip: { x: 0, y: 0, width: t.size, height: t.size } });
  console.log('✔', t.file);
}
await browser.close();
