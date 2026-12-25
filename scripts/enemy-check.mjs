// Focused UI validation: establish the base, start a wave, select a moving enemy and issue Focus Target.
// Requires playwright locally. Usage: node scripts/enemy-check.mjs [baseUrl]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const baseUrl = process.argv[2] ?? 'http://localhost:5199';
const outDir = 'shots';
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (e) => errors.push(e.message));

await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(400);
await page.getByRole('button', { name: /Start Career/i }).click();
await page.waitForTimeout(300);
await page.getByRole('radio', { name: /Recruit/ }).click();
await page.getByRole('button', { name: 'Deploy', exact: true }).click();
await page.waitForTimeout(1200);
await page.getByRole('button', { name: /Establish base/i }).click();
await page.waitForTimeout(1000);
// Build a turret below the base via dev session so combat is active, then start the wave through the UI.
await page.evaluate(() => {
  const s = window.__FRONTIER__;
  s.sim.credits = 5000;
  const b = s.sim.getBase();
  s.sim.placeStructure('turret', b.x + 4, b.y, { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' });
});
const dismiss = page.locator('.tutorial-prompt .icon-btn');
if (await dismiss.count()) await dismiss.click();
await page.waitForTimeout(150);
await page.locator('.speed-btn', { hasText: '3×' }).click();
await page.locator('.wave-dock .btn.launch').click();
await page.waitForTimeout(2600);
await page.locator('.hud-right button[aria-label="Pause simulation"]').click();
await page.waitForTimeout(300);
await page.screenshot({ path: `${outDir}/enemy-paused.png` });

const target = await page.evaluate(() => {
  const s = window.__FRONTIER__;
  const list = [...s.sim.enemies.values()].filter((e) => e.alive);
  if (!list.length) return null;
  const e = list[0];
  const p = s.renderer.worldToClient(e.x, e.y);
  return { x: p.x, y: p.y, type: e.type };
});
let selected = false;
let panelText = '';
let reportText = '';
if (target) {
  await page.mouse.click(target.x, target.y);
  await page.waitForTimeout(350);
  selected = (await page.locator('.context-panel .focus-section').count()) > 0;
}
if (selected) {
  await page.screenshot({ path: `${outDir}/game-enemy-panel.png` });
  panelText = (await page.locator('.context-panel').innerText()).replace(/\n+/g, ' | ').slice(0, 500);
  await page.locator('.context-panel .focus-actions .btn').first().click();
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${outDir}/game-focus-report.png` });
  reportText = (await page.locator('.context-panel .focus-report').innerText().catch(() => '')).replace(/\n+/g, ' | ');
  await page.locator('.context-panel .focus-actions .btn').nth(1).click();
  await page.waitForTimeout(300);
  const chip = await page.locator('.context-panel .order-tag').innerText().catch(() => '');
  panelText += ' || chip=' + chip;
}
await ctx.close();
await browser.close();
console.log(JSON.stringify({ target, selected, panelText, reportText, errors }, null, 2));
