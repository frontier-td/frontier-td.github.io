// Browser smoke test for the world/biome/combat-feedback iteration.
// Requires playwright locally: npm i --no-save playwright && npx playwright install chromium
// Usage: node scripts/smoke.mjs [baseUrl]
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
const logs = [];

function wire(page, tag) {
  page.on('console', (msg) => {
    const text = `[${tag}] ${msg.type()}: ${msg.text()}`;
    logs.push(text);
    if (msg.type() === 'error') errors.push(text);
  });
  page.on('pageerror', (err) => {
    const text = `[${tag}] pageerror: ${err.message}`;
    logs.push(text);
    errors.push(text);
  });
}

const result = { desktop: {}, mobile: {} };

/** Finds a valid deployment cell whose screen point is on the canvas (not under the deploy card/header). */
async function deployPick(page) {
  return page.evaluate(() => {
    const s = window.__FRONTIER__;
    const sim = s.sim;
    const r = s.renderer;
    const list = [];
    for (let ay = -13; ay <= 10; ay++) {
      for (let ax = -13; ax <= 10; ax++) {
        if (!sim.canFoundBase(ax, ay).ok) continue;
        const p = r.worldToClient(ax + 2.03, ay + 2.03);
        const el = document.elementFromPoint(p.x, p.y);
        if (el && el.tagName === 'CANVAS') list.push({ ax, ay, x: p.x, y: p.y, d: Math.hypot(ax + 2, ay + 2) });
      }
    }
    list.sort((a, b) => a.d - b.d);
    return list[0] ?? null;
  });
}

async function inGamePoint(page, wx, wy) {
  return page.evaluate(([x, y]) => {
    const p = window.__FRONTIER__.renderer.worldToClient(x, y);
    return { x: p.x, y: p.y };
  }, [wx, wy]);
}

// ---------------------------------------------------------------------------
// Desktop flow
// ---------------------------------------------------------------------------
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
wire(page, 'desktop');
await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(500);
await page.screenshot({ path: `${outDir}/v2-menu-desktop.png` });
await page.getByRole('button', { name: /Start Career/i }).click();
await page.waitForTimeout(300);
await page.getByRole('radio', { name: /Custom/ }).click();
await page.waitForTimeout(200);
await page.screenshot({ path: `${outDir}/v2-menu-custom.png` });
await page.getByRole('radio', { name: /Commander/ }).click();
await page.getByRole('button', { name: 'Deploy', exact: true }).click();
await page.waitForTimeout(1200);
await page.screenshot({ path: `${outDir}/v2-deploy.png` });
result.desktop.deployCard = (await page.locator('.deploy-card').innerText().catch(() => '')).replace(/\n+/g, ' | ').slice(0, 520);

// Dragging pans the map in deployment and must NOT place the base.
const c0 = await page.evaluate(() => {
  const p = window.__FRONTIER__.renderer.worldToClient(0, 0);
  return { x: p.x, y: p.y };
});
await page.mouse.move(c0.x, c0.y);
await page.mouse.down();
await page.mouse.move(c0.x - 70, c0.y + 30, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(300);
result.desktop.deployingAfterPan = await page.evaluate(() => window.__FRONTIER__.sim.deploying);
await page.getByRole('button', { name: /Recentre view/i }).click();
await page.waitForTimeout(350);

const pick = await deployPick(page);
result.desktop.deployPick = pick;
if (pick) {
  await page.mouse.move(pick.x, pick.y);
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${outDir}/v2-deploy-hover.png` });
  await page.mouse.click(pick.x, pick.y);
  await page.waitForTimeout(700);
}
result.desktop.baseAfterClick = await page.evaluate(() => {
  const s = window.__FRONTIER__;
  return { deploying: s.sim.deploying, base: s.sim.hasBase() ? { x: s.sim.getBase().x, y: s.sim.getBase().y } : null };
});
await page.waitForTimeout(600);
await page.screenshot({ path: `${outDir}/v2-game-start.png` });
result.desktop.hasCanvas = await page.locator('.battlefield canvas').count();
result.desktop.bootError = await page.locator('.webgl-error').count();
result.desktop.startHud = (await page.locator('.hud-top').innerText().catch(() => '')).replace(/\n+/g, ' | ');
result.desktop.tutorial1 = (await page.locator('.tutorial-prompt').innerText().catch(() => '')).split('\n')[0];

// Build an Autocannon turret from the tutorial tip.
await page.locator('.tutorial-prompt').getByRole('button', { name: /Open Build/i }).click();
await page.waitForTimeout(300);
await page.screenshot({ path: `${outDir}/v2-build-panel.png` });
result.desktop.buildNames = await page.locator('.panel-build .build-item-title b').allInnerTexts();
result.desktop.trapItems = await page.locator('.panel-build .build-item.trap').count();
result.desktop.buildHelp = (await page.locator('.panel-build .panel-section', { hasText: 'Traps' }).innerText().catch(() => '')).replace(/\n+/g, ' | ').slice(0, 420);
await page.locator('.panel-build .build-item', { hasText: 'Autocannon' }).click();
await page.waitForTimeout(150);
const turretPos = await inGamePoint(page, 2.5, 0.5);
await page.mouse.move(turretPos.x, turretPos.y);
await page.waitForTimeout(250);
await page.screenshot({ path: `${outDir}/v2-placement-preview.png` });
await page.mouse.click(turretPos.x, turretPos.y);
await page.waitForTimeout(500);
await page.screenshot({ path: `${outDir}/v2-game-turret.png` });

// Upgrade markers: place a Saw Blade tower via the dev hook, fit Diamond-Tipped Blades (Damage 3) and select it.
const sawId = await page.evaluate(() => {
  const s = window.__FRONTIER__;
  s.cancelBuild();
  s.sim.credits += 1000;
  const b = s.sim.getBase();
  const r = s.sim.placeStructure('turret', b.x + 2, b.y + 4, { frameId: 'sentry', weaponId: 'saw_blades', modifierId: 'none', policy: 'closest' });
  if (!r.ok) return null;
  s.sim.upgradeTurret(r.id, 'damage');
  s.sim.upgradeTurret(r.id, 'damage');
  s.sim.upgradeTurret(r.id, 'damage');
  return r.id;
});
result.desktop.sawId = sawId;
await page.waitForTimeout(450);
result.desktop.upgradeMarkers = await page.evaluate((id) => {
  const s = window.__FRONTIER__;
  const v = id ? s.renderer.structureViews.get(id) : null;
  const t = id ? s.sim.structures.get(id) : null;
  return {
    hasView: !!v,
    pipGroupVisible: !!v?.pipGroup?.visible,
    filledPips: v?.pips ? v.pips.filter((p) => p.filled).length : 0,
    pipRows: t?.upgrades ? [t.upgrades.damage, t.upgrades.rate, t.upgrades.range] : null,
  };
}, sawId);
await page.screenshot({ path: `${outDir}/v2-upgrade-markers.png` });
if (sawId) {
  await page.evaluate((id) => window.__FRONTIER__.selectStructureById(id), sawId);
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${outDir}/v2-saw-panel.png` });
  result.desktop.sawPanel = (await page.locator('.context-panel').innerText().catch(() => '')).replace(/\n+/g, ' | ').slice(0, 520);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
}

// Walls below the base via drag (paint).
const wallsTip = page.locator('.tutorial-prompt').getByRole('button', { name: /Select Walls/i });
if (await wallsTip.count()) await wallsTip.click();
else await page.keyboard.press('KeyQ');
await page.waitForTimeout(200);
const wA = await inGamePoint(page, -2.5, -3.5);
const wB = await inGamePoint(page, 1.5, -3.5);
await page.mouse.move(wA.x, wA.y);
await page.mouse.down();
await page.mouse.move(wB.x, wB.y, { steps: 30 });
await page.mouse.up();
await page.waitForTimeout(350);
await page.screenshot({ path: `${outDir}/v2-game-walls.png` });
result.desktop.wallViews = await page.evaluate(() => {
  const s = window.__FRONTIER__;
  const walls = [...s.sim.structures.values()].filter((x) => x.kind === 'wall');
  return { walls: walls.length, renderedWalls: walls.filter((w) => s.renderer.structureViews.get(w.id)?.group?.parent).length };
});
await page.keyboard.press('Escape');
await page.waitForTimeout(200);

// Start wave 1 through the real UI (must be free).
const creditsBeforeWave = await page.evaluate(() => window.__FRONTIER__.sim.credits);
const startTip = page.locator('.tutorial-prompt').getByRole('button', { name: /Start Wave/i });
if (await startTip.count()) await startTip.click();
else await page.locator('.wave-dock .btn.launch').click();
await page.waitForTimeout(500);
result.desktop.waveCostDelta = creditsBeforeWave - (await page.evaluate(() => window.__FRONTIER__.sim.credits));
await page.locator('.speed-btn', { hasText: '3×' }).click();
await page.waitForTimeout(2000);
await page.screenshot({ path: `${outDir}/v2-game-wave.png` });
result.desktop.waveHud = (await page.locator('.hud-top').innerText().catch(() => '')).replace(/\n+/g, ' | ');
await page.waitForTimeout(3500);

// Combat panel (wave 1 data).
await page.locator('.combat-btn').click();
await page.waitForTimeout(350);
await page.screenshot({ path: `${outDir}/v2-combat-panel.png` });
result.desktop.combatPanel = (await page.locator('.panel-combat').innerText().catch(() => '')).replace(/\n+/g, ' | ').slice(0, 300);
await page.locator('.panel-combat details summary').click().catch(() => {});
await page.waitForTimeout(250);
await page.screenshot({ path: `${outDir}/v2-combat-details.png` });
await page.keyboard.press('Escape');
await page.waitForTimeout(250);

// Controlled wave via dev session hook: finish wave 1 cleanly, then start a fresh wave with one Siege vehicle
// so the Autocannon visibly struggles against its armour and raises an underperformance warning.
await page.locator('.speed-btn', { hasText: '1×' }).click();
await page.waitForTimeout(150);
await page.evaluate(() => {
  const sim = window.__FRONTIER__.sim;
  sim.spawnQueue = [];
  sim.waveTotal = 0;
  sim.spawnCursor = 0;
  sim.waveClock = 0;
  for (const e of [...sim.enemies.values()]) sim.applyDamage(e, 999999, { armorPen: 1, modifierId: 'none', sourceName: 'Test' });
});
await page.waitForTimeout(600);
const waveState = await page.evaluate(() => {
  const s = window.__FRONTIER__;
  const sim = s.sim;
  if (sim.waveActive) return { ok: false, reason: 'previous wave still active', wave: sim.wave };
  const started = sim.startWave();
  sim.spawnQueue = [];
  sim.waveTotal = 0;
  sim.spawnCursor = 0;
  sim.waveClock = 0;
  const e = sim.spawnEnemyAt('siege', 6, 0);
  return { ok: !!e && started.ok, wave: sim.wave, enemies: sim.enemies.size };
});
result.desktop.controlledWave = waveState;
await page.waitForTimeout(1000);
const sawDamageNumber = await page
  .waitForSelector('.damage-layer .damage-number', { state: 'visible', timeout: 4000 })
  .then(() => true)
  .catch(() => false);
result.desktop.sawDamageNumber = sawDamageNumber;
await page.waitForTimeout(5200);
await page.screenshot({ path: `${outDir}/v2-warning-indicator.png` });
const warningInfo = await page.evaluate(() => {
  const s = window.__FRONTIER__;
  const sim = s.sim;
  const t = [...sim.structures.values()].find((x) => x.kind === 'turret');
  if (!t) return null;
  const w = sim.getTurretWarning(t);
  return { found: !!w, code: w?.code ?? null, title: w?.title ?? null, detail: w?.detail ?? null, eligible: t.metrics.eligibleTime, hits: t.metrics.hits, shots: t.shotsFired, warningMeshVisible: !!s.renderer.structureViews.get(t.id)?.warning?.visible };
});
result.desktop.warningInfo = warningInfo;

// Hover the warning triangle above the turret and open its panel.
const marker = await page.evaluate(() => {
  const s = window.__FRONTIER__;
  const t = [...s.sim.structures.values()].find((x) => x.kind === 'turret');
  if (!t) return null;
  return s.renderer.worldToClient(t.x + 0.5, t.y + 0.5 + 0.68);
});
result.desktop.marker = marker;
if (marker) {
  await page.mouse.move(marker.x, marker.y);
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${outDir}/v2-warning-tooltip.png` });
  result.desktop.tooltip = (await page.locator('.indicator-tip').innerText().catch(() => '')).replace(/\n+/g, ' | ').slice(0, 320);
  result.desktop.tooltipVisible = await page.locator('.indicator-tip').evaluate((el) => getComputedStyle(el).display !== 'none').catch(() => false);
  await page.mouse.click(marker.x, marker.y);
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${outDir}/v2-warning-panel.png` });
  result.desktop.warningPanel = (await page.locator('.context-panel').innerText().catch(() => '')).replace(/\n+/g, ' | ').slice(0, 400);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
}

// Clear the controlled wave, then check guide, deposits, obstacles and exploration panel.
await page.evaluate(() => {
  const s = window.__FRONTIER__;
  for (const e of [...s.sim.enemies.values()]) s.sim.applyDamage(e, 999999, { armorPen: 1, modifierId: 'none', sourceName: 'Test' });
});
await page.waitForTimeout(500);

// Field guide via top HUD info icon.
await page.locator('.hud-right button[aria-label="Open field guide"]').click();
await page.waitForTimeout(350);
await page.screenshot({ path: `${outDir}/v2-guide-panel.png` });
result.desktop.guideOpen = await page.locator('.panel-guide').count();
await page.locator('.panel-guide .guide-tab', { hasText: 'Terrain' }).click();
await page.waitForTimeout(250);
await page.screenshot({ path: `${outDir}/v2-guide-terrain.png` });
await page.locator('.panel-guide .guide-tab', { hasText: 'Resources' }).click();
await page.waitForTimeout(250);
await page.screenshot({ path: `${outDir}/v2-guide-resources.png` });
result.desktop.legendRows = await page.locator('.resource-legend .legend-row').count();
result.desktop.guideScroll = await page.locator('.guide-body').evaluate((el) => {
  const cs = getComputedStyle(el);
  const before = el.scrollTop;
  el.scrollTop = 80;
  const moved = el.scrollTop;
  el.scrollTop = before;
  return { overflowY: cs.overflowY, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, canScroll: el.scrollHeight > el.clientHeight, scrollMoved: moved > 0 };
});
await page.locator('.panel-guide .guide-tab', { hasText: 'Construction' }).click();
await page.waitForTimeout(250);
await page.screenshot({ path: `${outDir}/v2-guide-construction.png` });
await page.keyboard.press('Escape');
await page.waitForTimeout(250);

// Explore free from Build panel.
await page.keyboard.press('KeyB');
await page.waitForTimeout(250);
const exploreBtn = page.locator('.panel-build .build-item.explore');
await exploreBtn.click();
await page.waitForTimeout(350);
await page.screenshot({ path: `${outDir}/v2-build-panel-explore.png` });
result.desktop.explorePanel = (await exploreBtn.innerText().catch(() => '')).replace(/\n+/g, ' | ');
await page.keyboard.press('Escape');
await page.waitForTimeout(250);

// Select the starter Iron deposit near (10, 4).
const ironPos = await page.evaluate(() => {
  const s = window.__FRONTIER__;
  const dep = [...s.sim.world.deposits.values()].find((d) => d.starter && d.resource === 'iron');
  if (!dep) return null;
  const c = dep.cells[0];
  return s.renderer.worldToClient(c.x + 0.5, c.y + 0.5);
});
// Lay one of each trap below the base and inspect the Vanishing Roadway panel.
const trapInfo = await page.evaluate(() => {
  const s = window.__FRONTIER__;
  const b = s.sim.getBase();
  s.sim.credits += 500;
  const ids = [];
  for (const [trap, dx] of [['tar_pit', -2], ['caltrops', -1], ['magnet_mine', 0], ['roadway', 1]]) {
    const r = s.sim.placeStructure('trap', b.x + 2 + dx, b.y + 5, undefined, trap);
    if (r.ok) ids.push({ trap, id: r.id, x: r.x, y: r.y });
  }
  return ids;
});
result.desktop.trapPlacement = trapInfo;
await page.waitForTimeout(450);
result.desktop.trapViews = await page.evaluate((ids) => {
  const s = window.__FRONTIER__;
  return ids.map((t) => {
    const v = s.renderer.structureViews.get(t.id);
    return { trap: t.trap, rendered: !!v?.group?.parent, textured: !!v?.baseMat?.map };
  });
}, trapInfo);
const roadwayTrap = trapInfo.find((t) => t.trap === 'roadway');
if (roadwayTrap) {
  await page.evaluate((id) => window.__FRONTIER__.selectStructureById(id), roadwayTrap.id);
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${outDir}/v2-trap-panel.png` });
  result.desktop.trapPanel = (await page.locator('.context-panel').innerText().catch(() => '')).replace(/\n+/g, ' | ').slice(0, 520);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
}

if (ironPos) {
  await page.mouse.click(ironPos.x, ironPos.y);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${outDir}/v2-deposit-panel.png` });
  result.desktop.depositPanel = (await page.locator('.context-panel').innerText().catch(() => '')).replace(/\n+/g, ' | ').slice(0, 300);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
}

// Select a revealed natural formation via dev hook coordinates; click it on the canvas.
const obstaclePos = await page.evaluate(() => {
  const s = window.__FRONTIER__;
  const world = s.sim.world;
  for (const obs of world.obstacles.values()) {
    for (const c of obs.cells) {
      if (!world.isExplored(c.x, c.y)) continue;
      const p = s.renderer.worldToClient(c.x + 0.5, c.y + 0.5);
      const el = document.elementFromPoint(p.x, p.y);
      if (el && el.tagName === 'CANVAS' && p.x > 20 && p.x < 1420 && p.y > 100 && p.y < 790) {
        return { x: p.x, y: p.y, label: obs.name };
      }
    }
  }
  return null;
});
result.desktop.obstaclePos = obstaclePos;
if (obstaclePos) {
  await page.mouse.click(obstaclePos.x, obstaclePos.y);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${outDir}/v2-obstacle-panel.png` });
  result.desktop.obstaclePanel = (await page.locator('.context-panel').innerText().catch(() => '')).replace(/\n+/g, ' | ').slice(0, 300);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
}

// Enemy selection + Focus Target UI.
await page.evaluate(() => {
  const s = window.__FRONTIER__;
  const sim = s.sim;
  if (!sim.waveActive) sim.startWave();
  sim.spawnQueue = [];
  sim.waveTotal = 0;
  sim.spawnCursor = 0;
  sim.spawnEnemyAt('scout', 7, 3);
  s.paused = true;
});
await page.waitForTimeout(350);
const enemyPos = await page.evaluate(() => {
  const s = window.__FRONTIER__;
  const e = [...s.sim.enemies.values()][0];
  return e ? s.renderer.worldToClient(e.x, e.y) : null;
});
if (enemyPos) {
  await page.mouse.click(enemyPos.x, enemyPos.y);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${outDir}/v2-enemy-panel.png` });
  result.desktop.enemyPanel = (await page.locator('.context-panel').innerText().catch(() => '')).replace(/\n+/g, ' | ').slice(0, 240);
  const focusBtn = page.locator('.context-panel .focus-actions .btn').first();
  if (await focusBtn.count()) {
    await focusBtn.click();
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${outDir}/v2-focus-order.png` });
    result.desktop.focusOrder = (await page.locator('.context-panel .order-tag').innerText().catch(() => '')) || 'none';
  }
}
await page.evaluate(() => {
  const s = window.__FRONTIER__;
  s.paused = false;
  for (const e of [...s.sim.enemies.values()]) s.sim.applyDamage(e, 999999, { armorPen: 1, modifierId: 'none', sourceName: 'Test' });
});
await page.waitForTimeout(300);

// Base panel and settings.
await page.locator('.base-metric').click();
await page.waitForTimeout(300);
await page.screenshot({ path: `${outDir}/v2-base-panel.png` });
await page.keyboard.press('Escape');
await page.waitForTimeout(150);
await page.locator('.hud-right button[aria-label="Settings"]').click();
await page.waitForTimeout(300);
await page.screenshot({ path: `${outDir}/v2-settings-panel.png` });
result.desktop.settingsRows = await page.locator('.panel-settings .setting-row').count();
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
await ctx.close();

// Air-enabled rules check: anti-air specialist towers and Airbase become available in Build.
const airCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const airPage = await airCtx.newPage();
wire(airPage, 'air');
await airPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
await airPage.waitForTimeout(450);
await airPage.getByRole('button', { name: /Start Career/i }).click();
await airPage.waitForTimeout(300);
await airPage.getByRole('radio', { name: /Custom/ }).click();
await airPage.waitForTimeout(200);
await airPage.locator('label.brief-toggle', { hasText: 'Aircraft system' }).click();
await airPage.waitForTimeout(200);
await airPage.getByRole('button', { name: 'Deploy', exact: true }).click();
await airPage.waitForTimeout(1100);
await airPage.getByRole('button', { name: /Establish base/i }).click();
await airPage.waitForTimeout(900);
await airPage.keyboard.press('Escape');
await airPage.keyboard.press('KeyB');
await airPage.waitForTimeout(350);
await airPage.screenshot({ path: `${outDir}/v2-build-air-enabled.png` });
result.desktop.airOnBuildNames = await airPage.locator('.panel-build .build-item-title b').allInnerTexts();
await airPage.keyboard.press('Escape');
await airCtx.close();

// ---------------------------------------------------------------------------
// Mobile flow
// ---------------------------------------------------------------------------
const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const mpage = await mctx.newPage();
wire(mpage, 'mobile');
await mpage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
await mpage.waitForTimeout(500);
await mpage.screenshot({ path: `${outDir}/v2-menu-mobile.png` });
await mpage.getByRole('button', { name: /Start Career/i }).click();
await mpage.waitForTimeout(300);
await mpage.getByRole('button', { name: 'Deploy', exact: true }).click();
await mpage.waitForTimeout(1200);
await mpage.screenshot({ path: `${outDir}/v2-deploy-mobile.png` });
result.mobile.deployCard = await mpage.locator('.deploy-card').count();
const mpick = await deployPick(mpage);
result.mobile.deployPick = mpick;
if (mpick) {
  await mpage.touchscreen.tap(mpick.x, mpick.y);
  await mpage.waitForTimeout(1000);
}
result.mobile.afterTap = await mpage.evaluate(() => {
  const s = window.__FRONTIER__;
  return { deploying: s.sim.deploying, base: s.sim.hasBase() ? { x: s.sim.getBase().x, y: s.sim.getBase().y } : null };
});
await mpage.waitForTimeout(500);
await mpage.screenshot({ path: `${outDir}/v2-game-mobile.png` });
result.mobile.hasCanvas = await mpage.locator('.battlefield canvas').count();
result.mobile.bootError = await mpage.locator('.webgl-error').count();
result.mobile.hud = (await mpage.locator('.hud-top').innerText().catch(() => '')).replace(/\n+/g, ' | ');

// Build a turret on mobile via tutorial -> Build sheet -> tap cell (2,0).
const mTip = mpage.locator('.tutorial-prompt').getByRole('button', { name: /Open Build/i });
if (await mTip.count()) await mTip.click();
await mpage.waitForTimeout(350);
await mpage.screenshot({ path: `${outDir}/v2-build-mobile.png` });
const mAuto = mpage.locator('.panel-build .build-item', { hasText: 'Autocannon' });
if (await mAuto.count()) {
  await mAuto.click();
  await mpage.waitForTimeout(250);
  const cell = await mpage.evaluate(() => {
    const s = window.__FRONTIER__;
    const base = s.sim.getBase();
    const p = s.renderer.worldToClient(base.x + 4.5, base.y + 2.5);
    const bt = s.buildTool;
    const ok = bt && bt.kind === 'turret' ? s.sim.canPlace('turret', base.x + 4, base.y + 2, bt.config).ok : false;
    return { x: p.x, y: p.y, ok, tool: bt?.kind ?? null };
  });
  result.mobile.turretCell = cell;
  if (cell.ok) await mpage.touchscreen.tap(cell.x, cell.y);
  await mpage.waitForTimeout(550);
}
await mpage.screenshot({ path: `${outDir}/v2-game-mobile-turret.png` });
result.mobile.turrets = await mpage.evaluate(() => [...window.__FRONTIER__.sim.structures.values()].filter((x) => x.kind === 'turret').length);

// Combat panel on mobile via top icon.
await mpage.locator('.combat-btn').tap();
await mpage.waitForTimeout(350);
await mpage.screenshot({ path: `${outDir}/v2-combat-mobile.png` });
result.mobile.combatOpen = await mpage.locator('.panel-combat').count();
await mpage.keyboard.press('Escape');
await mpage.waitForTimeout(250);

// Guide via settings on mobile.
await mpage.locator('.hud-right button[aria-label="Settings"]').tap();
await mpage.waitForTimeout(300);
await mpage.locator('.panel-settings').getByRole('button', { name: /Field guide/i }).tap();
await mpage.waitForTimeout(350);
await mpage.screenshot({ path: `${outDir}/v2-guide-mobile.png` });
result.mobile.guideOpen = await mpage.locator('.panel-guide').count();
await mpage.keyboard.press('Escape');
await mpage.waitForTimeout(250);

// Start wave from the bottom wave dock.
await mpage.locator('.wave-dock .btn.launch').tap();
await mpage.waitForTimeout(3600);
await mpage.screenshot({ path: `${outDir}/v2-game-mobile-wave.png` });
result.mobile.waveHud = (await mpage.locator('.hud-top').innerText().catch(() => '')).replace(/\n+/g, ' | ');
await mctx.close();
await browser.close();

result.errors = errors;
result.logs = logs.slice(0, 20);
console.log(JSON.stringify(result, null, 2));
