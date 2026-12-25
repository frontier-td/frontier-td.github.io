import { it } from 'vitest';
import { Simulation, FIXED_DT } from './sim/simulation';
import { FRAMES, WEAPONS } from './sim/content';
import type { GameRules, TurretStructure } from './sim/types';

it('debug splash', () => {
  const rules: GameRules = { presetId: 't', presetName: 'T', startingCredits: 100000, baseHealth: 50000, totalWaves: 0, aircraftEnabled: false, enemyScaling: 1, seed: 424242 };
  const sim = new Simulation(rules);
  sim.foundBase(-2, -2);
  const res = sim.placeStructure('turret', 2, 0, { frameId: 'sentry', weaponId: 'flamethrower', modifierId: 'none', policy: 'closest' });
  console.log('placed', res);
  sim.startWave(); sim.spawnQueue = []; sim.waveTotal = 0; sim.spawnCursor = 0; sim.waveClock = 0;
  const a = sim.spawnEnemyAt('scout', 4, 0)!;
  const b = sim.spawnEnemyAt('scout', 4, 1)!;
  const t = sim.structures.get(res.id!) as TurretStructure;
  console.log('stats', { splash: t.metrics, w: WEAPONS.flamethrower.splash, weapon: WEAPONS.flamethrower });
  for (let i = 0; i < 24; i++) {
    sim.update(FIXED_DT);
    const proj = sim.projectiles.map(p => ({ x: p.x.toFixed(2), y: p.y.toFixed(2), tx: p.tx.toFixed(2), ty: p.ty.toFixed(2), splash: p.splash, life: p.life.toFixed(2) }));
    if (i < 14) console.log(i, 'a', a.x.toFixed(2), a.y.toFixed(2), a.hp.toFixed(1), 'b', b.x.toFixed(2), b.y.toFixed(2), b.hp.toFixed(1), 'proj', JSON.stringify(proj), 'shots', t.shotsFired);
  }
});
