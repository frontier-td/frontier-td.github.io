// Focused UI validation: defeat summary flow, replay, and tutorial settings toggle.
// Requires playwright locally. Usage: node scripts/summary-check.mjs [baseUrl]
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

await page.goto(baseUrl, { waitUntil: 'networkidle' });
await page.waitForTimeout(400);
await page.getByRole('button', { name: /Start Career/i }).click();
await page.waitForTimeout(300);
await page.getByRole('radio', { name: /Custom/ }).click();
await page.waitForTimeout(250);
// Lower base health to 500 via the custom-rules slider.
await page.locator('#career-basehp').evaluate((el) => {
  const input = el;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, '500');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
});
await page.waitForTimeout(250);
const summaryBefore = await page.locator('.brief-summary').innerText();
await page.screenshot({ path: `${outDir}/menu-custom-lowbase.png` });

await page.getByRole('button', { name: 'Deploy', exact: true }).click();
await page.waitForTimeout(1200);
await page.getByRole('button', { name: /Establish base/i }).click();
await page.waitForTimeout(1000);
await page.locator('.wave-dock .btn.launch').click();
await page.waitForTimeout(300);
await page.locator('.speed-btn', { hasText: '3×' }).click();
await page.waitForSelector('.summary-modal', { timeout: 30000 });
await page.waitForTimeout(400);
await page.screenshot({ path: `${outDir}/summary-defeat.png` });
const summaryText = await page.locator('.summary-modal').innerText();

await page.locator('.summary-modal').getByRole('button', { name: /Play again/i }).click();
await page.waitForTimeout(1200);
// A replay starts in the deployment phase; establish the base again.
const replayDeploy = await page.locator('.deploy-card').count();
if (replayDeploy) {
  await page.getByRole('button', { name: /Establish base/i }).click();
  await page.waitForTimeout(1000);
}
await page.screenshot({ path: `${outDir}/game-replay.png` });
const replayHud = await page.locator('.hud-top').innerText().catch(() => '');
const replayTipBefore = await page.locator('.tutorial-prompt').count();

// Settings: toggle tutorial hints off/on.
await page.locator('.hud-right button[aria-label="Settings"]').click();
await page.waitForTimeout(300);
await page.locator('.panel-settings button[aria-label="Tutorial tips"]').click();
await page.waitForTimeout(300);
await page.screenshot({ path: `${outDir}/game-settings-tutorial-off.png` });
const tipWhileOff = await page.locator('.tutorial-prompt').count();
await page.locator('.panel-settings button[aria-label="Tutorial tips"]').click();
await page.waitForTimeout(300);
await page.keyboard.press('Escape');
await page.waitForTimeout(250);
const tipAfterOn = await page.locator('.tutorial-prompt').count();

await ctx.close();
await browser.close();
console.log(
  JSON.stringify(
    {
      summaryHasBaseHealth: summaryBefore.includes('500'),
      summaryBefore: summaryBefore.replace(/\n+/g, ' | '),
      summaryText: summaryText.slice(0, 900),
      replayHud: replayHud.replace(/\n+/g, ' | '),
      replayTipBefore,
      tipWhileOff,
      tipAfterOn,
      errors,
    },
    null,
    2,
  ),
);
