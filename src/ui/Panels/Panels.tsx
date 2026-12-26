import { useState } from 'react';
import type { UpgradeStat } from '../../sim/types';
import { POLICY_OPTIONS, TRAP_DEFS, WEAPONS, turretCost } from '../../sim/content';
import { AMMUNITION, DEFENSE_DEFS, UPGRADE_DEFS, UPGRADE_ORDER, WALL_MOUNTABLE_WEAPONS, ammoTrialCost, safeUpgradeLevel } from '../../sim/arsenal';
import type { FocusReport } from '../../sim/simulation';
import type { DepositPanelInfo, EnemyPanelInfo, ObstaclePanelInfo, Snapshot, StructurePanelInfo, TurretPanelInfo } from '../../session';
import { formatCredits, formatNumber, formatPercent } from '../../engine/format';
import { InfoButton } from '../InfoButton/InfoButton';
import { IconClose, IconCrosshair, IconWarning } from '../common/icons';

type FocusInfo = Snapshot['focus'];

function HealthBar({ value, max, tone = 'cyan', height = 8 }: { value: number; max: number; tone?: 'cyan' | 'green' | 'amber' | 'red'; height?: number }) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <div className="health-bar" role="presentation" style={{ height }}>
      <span className={`tone-${tone}`} style={{ width: `${pct * 100}%` }} />
    </div>
  );
}

function healthTone(ratio: number): 'green' | 'amber' | 'red' {
  if (ratio > 0.55) return 'green';
  if (ratio > 0.28) return 'amber';
  return 'red';
}

// ---------------------------------------------------------------------------
// Focus Target report
// ---------------------------------------------------------------------------

export function FocusReportGrid({ report }: { report: FocusReport }) {
  const rows: { label: string; value: number; tone: string; hint: string }[] = [
    { label: 'Engaging', value: report.engaging, tone: 'good', hint: 'Turrets currently locked on and firing' },
    { label: 'Preparing', value: report.preparing, tone: 'cyan', hint: 'Eligible turrets turning or cycling to fire' },
    { label: 'Out of range', value: report.outOfRange, tone: 'amber', hint: 'Target is beyond weapon range' },
    { label: 'Blocked', value: report.blocked, tone: 'muted', hint: 'Walls, rock formations or structures block the shot' },
    { label: 'Incompatible', value: report.incompatible, tone: 'red', hint: 'Cannot engage this target type, such as ground-only weapons against aircraft' },
    { label: 'Component lost', value: report.destroyed, tone: 'muted', hint: 'The ordered component no longer exists' },
  ];
  return (
    <div className="focus-report" aria-label="Turret status for this order">
      <div className="report-head">
        <span>Turret status</span>
        <b>{report.total} {report.total === 1 ? 'system' : 'systems'}</b>
      </div>
      <div className="report-grid">
        {rows.map((r) => (
          <div className={`report-item tone-${r.tone} ${r.value === 0 ? 'zero' : ''}`} key={r.label} title={r.hint}>
            <i aria-hidden="true" />
            <span>{r.label}</span>
            <b>{r.value}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Enemy selection
// ---------------------------------------------------------------------------

interface EnemyPanelProps {
  info: EnemyPanelInfo;
  focus: FocusInfo;
  onClose: () => void;
  onFocus: (mode: 'priority' | 'exclusive') => void;
  onClearFocus: () => void;
  onSelectComponent: (componentId: string | null) => void;
}

export function EnemyPanel({ info, focus, onClose, onFocus, onClearFocus, onSelectComponent }: EnemyPanelProps) {
  const ratio = info.maxHp > 0 ? info.hp / info.maxHp : 0;
  const isFocusTarget = !!focus && focus.enemyId === info.id;
  const selectedComp = info.components.find((c) => c.id === info.selectedComponentId) ?? null;

  return (
    <aside className="context-panel panel-frame" aria-label={`Selected enemy: ${info.name}`}>
      <div className="sheet-grabber" aria-hidden="true" />
      <header className="context-head">
        <div className="context-title">
          <p className="context-kicker">{info.role}{info.air ? ' · Air' : ''}{info.boss ? ' · Boss' : ''}</p>
          <h2>{info.name}</h2>
        </div>
        <button type="button" className="icon-btn small" onClick={onClose} aria-label="Close enemy panel">
          <IconClose size={17} />
        </button>
      </header>

      <div className="health-block">
        <div className="health-labels">
          <span>Health</span>
          <b>{formatNumber(info.hp)} <em>/ {formatNumber(info.maxHp)}</em></b>
        </div>
        <HealthBar value={info.hp} max={info.maxHp} tone={healthTone(ratio)} height={9} />
      </div>

      <div className="stat-row three">
        <div><span>Threat</span><b>{info.threat}/10</b></div>
        <div><span>Armour</span><b>{formatPercent(info.armor)}</b></div>
        <div><span>Bounty</span><b className="credit">{formatCredits(info.reward)}</b></div>
      </div>

      {info.effects.length > 0 && (
        <div className="effect-chips" aria-label="Active effects">
          {info.effects.map((e) => (
            <span key={e} className={`effect-chip effect-${e.toLowerCase()}`}>{e}</span>
          ))}
        </div>
      )}

      {info.mutations.length > 0 && (
        <section className="mutation-section" aria-label="Mutation immunities">
          <div className="section-line">
            <h3>Mutation glows</h3>
            <span className="helper">Immune to matching tower types</span>
          </div>
          <div className="mutation-chips">
            {info.mutations.map((m) => (
              <span
                key={m.id}
                className="mutation-chip"
                style={{ borderColor: m.color, boxShadow: `0 0 12px ${m.color}66` }}
                title={m.description}
              >
                <i aria-hidden="true" style={{ background: m.color, boxShadow: `0 0 8px ${m.color}` }} />
                <b>{m.immunityLabel}</b>
              </span>
            ))}
          </div>
          {info.mutations.map((m) => (
            <p key={m.id} className="field-help">{m.name}: {m.description}</p>
          ))}
        </section>
      )}

      {info.components.length > 0 && (
        <section className="components-section" aria-label="Boss components">
          <div className="section-line">
            <h3>Components</h3>
            <span className="helper">Select one, then use Focus Target</span>
          </div>
          <div className="component-list">
            {info.components.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`component-row ${c.selected ? 'selected' : ''} ${c.destroyed ? 'destroyed' : ''}`}
                disabled={c.destroyed}
                aria-pressed={c.selected}
                onClick={() => onSelectComponent(c.selected ? null : c.id)}
              >
                <span className="component-top">
                  <b>{c.name}</b>
                  <em>{c.destroyed ? 'Destroyed' : `${formatNumber(Math.ceil(c.hp))} / ${formatNumber(c.maxHp)}`}</em>
                </span>
                <HealthBar value={c.destroyed ? 0 : c.hp} max={c.maxHp} tone={c.destroyed ? 'red' : c.selected ? 'amber' : 'cyan'} height={4} />
                <span className="component-effect">{c.effectLabel}</span>
              </button>
            ))}
          </div>
          {selectedComp && !selectedComp.destroyed && (
            <p className="component-note"><b>{selectedComp.name}:</b> {selectedComp.description}</p>
          )}
        </section>
      )}

      <section className={`focus-section ${isFocusTarget ? 'active' : ''}`} aria-label="Focus Target">
        <div className="section-line">
          <h3><IconCrosshair size={15} /> Focus Target <InfoButton topic="focus" label="About Focus Target" /></h3>
          {isFocusTarget && focus && (
            <span className={`order-tag ${focus.mode}`}>{focus.mode === 'priority' ? 'Priority order' : 'Exclusive order'}</span>
          )}
        </div>

        {isFocusTarget && focus && (
          <p className="focus-current">
            All compatible turrets are targeting <b>{info.name}</b>
            {focus.componentName ? <> — <b>{focus.componentName}</b></> : null}.
          </p>
        )}
        {!isFocusTarget && focus && (
          <p className="focus-note">
            Current order: <b>{focus.mode === 'priority' ? 'Priority' : 'Exclusive'}</b> on {focus.name}
            {focus.componentName ? ` — ${focus.componentName}` : ''}. A new order replaces it for every turret.
          </p>
        )}
        {!isFocusTarget && selectedComp && (
          <p className="focus-note">Component selected: <b>{selectedComp.name}</b>. Focus Target will aim at this component first.</p>
        )}
        {!isFocusTarget && !selectedComp && info.components.length > 0 && (
          <p className="focus-note muted">No component selected — Focus Target will hit the hull. Select a component above to disable its system.</p>
        )}

        <div className="focus-actions">
          <button
            type="button"
            className={`btn grow ${isFocusTarget && focus?.mode === 'priority' ? 'cyan' : 'secondary'}`}
            onClick={() => onFocus('priority')}
            title="All compatible turrets prefer this target but keep firing at others when it is unavailable"
          >
            Focus Target
          </button>
          <button
            type="button"
            className={`btn grow ${isFocusTarget && focus?.mode === 'exclusive' ? 'cyan' : 'secondary'}`}
            onClick={() => onFocus('exclusive')}
            title="All compatible turrets attack only this target and hold fire otherwise"
          >
            Only this target
          </button>
        </div>
        <p className="focus-help">
          Focus Target: turrets prefer this enemy. Only this target: they wait until it can be engaged. Turrets that cannot engage keep firing on their own.
        </p>
        {isFocusTarget && (
          <button type="button" className="link-btn" onClick={onClearFocus}>
            Cancel order
          </button>
        )}
        {info.report && <FocusReportGrid report={info.report} />}
      </section>

      <details className="more-details">
        <summary>Enemy details</summary>
        <p>{info.description}</p>
        <dl>
          <div><dt>Ability</dt><dd>{info.ability}</dd></div>
          <div><dt>Weaknesses</dt><dd>{info.vulnerabilities}</dd></div>
          <div><dt>Speed</dt><dd>{info.speed.toFixed(1)} cells per second</dd></div>
        </dl>
      </details>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Structure selection
// ---------------------------------------------------------------------------

interface StructurePanelProps {
  info: StructurePanelInfo;
  credits: number;
  towerCostMult: number;
  wave: number;
  waveActive: boolean;
  onClose: () => void;
  onSetPolicy: (id: number, policy: TurretPanelInfo['policy']) => void;
  onUpgrade: (id: number, stat: UpgradeStat) => void;
  onSetAmmo: (id: number, ammoId: string) => void;
  onTrialAmmo: (ammoId: string) => void;
  onUpgradeDefense: (id: number, stat: 'damage' | 'range' | 'frequency' | 'efficiency') => void;
  onUpgradeWall: (id: number) => void;
  onMountWall: (id: number, weaponId: string) => void;
  onUnmountWall: (id: number) => void;
  onUpgradeTrap: (id: number) => void;
  onUpgradeTeleporter: (id: number) => void;
  onUpgradeMiner: (id: number) => void;
  onPrestigeMiner: (id: number) => void;
  onLaunchMissileStrike: (targetId: number, count: number) => void;
  onSetTeleportReceiver: (id: number, receiverId: number | null) => void;
  onSetTeleportRule: (id: number, enemyType: string, receiverId: number | null) => void;
  onSell: (id: number) => void;
  onRepair: (id: number) => void;
  onBuildAircraft: () => void;
  onOpenWorkshop: () => void;
  onOpenMenu: () => void;
}

function ammoEffectsSummary(id: string): string {
  const a = AMMUNITION[id];
  if (!a) return '';
  const parts: string[] = [];
  if (a.damageMult !== 1) parts.push(`${Math.round(a.damageMult * 100)}% damage`);
  if (a.armorPenBonus) parts.push(`${a.armorPenBonus > 0 ? '+' : ''}${Math.round(a.armorPenBonus * 100)}% armour pen`);
  if (a.splashMult !== 1 || a.splashAdd > 0) parts.push(`blast ×${(a.splashMult + a.splashAdd).toFixed(2)}`);
  if (a.burnDps) parts.push(`burn ${a.burnDps}/s · ${a.burnDuration}s`);
  if (a.slowFactor !== undefined) parts.push(`slow to ${Math.round(a.slowFactor * 100)}%`);
  if (a.corrodeDps) parts.push(`corrosion ${a.corrodeDps}/s ×${a.corrodeMaxStacks ?? 3}`);
  if (a.empDuration) parts.push(`EMP ${a.empDuration}s`);
  if (a.chainCount) parts.push(`chain ×${a.chainCount} · ${a.chainRange} cells`);
  if (a.fragmentCount) parts.push(`${a.fragmentCount} fragments`);
  if (a.penetrateChance) parts.push(`pierce ${a.penetrateCount} targets at ${Math.round(a.penetrateChance * 100)}%`);
  if (a.pullStrength) parts.push(`gravity pull ${a.pullStrength} · r${a.pullRadius}`);
  if (a.captureRadius) parts.push(`capture r${a.captureRadius}`);
  if (a.critChanceBonus) parts.push(`+${Math.round(a.critChanceBonus * 100)}% crit`);
  if (a.freezeChance) parts.push(`freeze ${Math.round(a.freezeChance * 100)}%`);
  return parts.join(' · ');
}

function TurretDetails({
  t,
  credits,
  waveActive,
  onSetPolicy,
  onUpgrade,
  onSetAmmo,
  onTrialAmmo,
  onSell,
  onRepair,
  onOpenWorkshop,
  mounted = false,
}: {
  t: TurretPanelInfo;
  credits: number;
  waveActive: boolean;
  onSetPolicy: StructurePanelProps['onSetPolicy'];
  onUpgrade: StructurePanelProps['onUpgrade'];
  onSetAmmo: StructurePanelProps['onSetAmmo'];
  onTrialAmmo: StructurePanelProps['onTrialAmmo'];
  onSell: StructurePanelProps['onSell'];
  onRepair: StructurePanelProps['onRepair'];
  onOpenWorkshop: () => void;
  mounted?: boolean;
}) {
  const st = t.stats;
  const selectedPolicy = POLICY_OPTIONS.find((p) => p.id === t.policy) ?? POLICY_OPTIONS[0];
  const statusTone = t.status.code === 'engaging' ? 'good' : t.status.code === 'preparing' ? 'cyan' : t.status.code === 'waiting' ? 'amber' : 'muted';
  const equippedAmmo = AMMUNITION[t.ammo.equipped] ?? AMMUNITION.standard;
  const applicableUpgrades = UPGRADE_ORDER.filter((key) => UPGRADE_DEFS[key].applies(t.config.weaponId));
  return (
    <>
      <div className={`status-line tone-${statusTone}`}>
        <i aria-hidden="true" />
        <span>{t.status.label}</span>
      </div>

      {t.warning && (
        <div className={`warning-box ${t.warning.critical ? 'critical' : ''}`} role="status">
          <div className="warning-head">
            <IconWarning size={15} />
            <b>{t.warning.title}</b>
            <InfoButton topic="tower-performance" label="About tower warnings" />
          </div>
          <p>{t.warning.detail}</p>
          <p className="warning-suggestion"><b>Suggested action:</b> {t.warning.suggestion}</p>
        </div>
      )}

      {/* ---- Weapon overview: actual projected performance ---- */}
      <div className="stat-row four">
        <div><span>Damage / shot</span><b>{st.damage.toFixed(1)}</b></div>
        <div><span>DPS</span><b className="accent">{st.dps.toFixed(1)}</b></div>
        <div><span>Fire rate</span><b>{st.fireRate.toFixed(2)} <em>/s</em></b></div>
        <div><span>Range</span><b>{st.range.toFixed(1)} <em>cells</em></b></div>
        <div><span>Projectile speed</span><b>{st.projectileSpeed.toFixed(1)}</b></div>
        <div><span>Critical</span><b>{formatPercent(st.critChance)} <em>×{st.critMult.toFixed(1)}</em></b></div>
        <div><span>Armour pen</span><b>{formatPercent(st.armorPen)}</b></div>
        <div><span>Accuracy</span><b>{formatPercent((st.accuracyCritBonus ?? 0) + st.critChance)} <em>effective</em></b></div>
        <div><span>{st.magazineSize ? 'Magazine' : 'Reload'}</span><b>{st.magazineSize ? `${st.magazineSize} rds` : 'Continuous'}{st.reloadTime ? ` · ${st.reloadTime.toFixed(2)}s` : ''}</b></div>
        <div><span>Total investment</span><b>{formatCredits(t.totalCost)}</b></div>
      </div>

      <div className="ammo-equipped">
        <span className="ammo-swatch" style={{ background: equippedAmmo.color, boxShadow: `0 0 8px ${equippedAmmo.trailColor}` }} aria-hidden="true" />
        <div>
          <b>Equipped: {equippedAmmo.name}</b>
          <em>{equippedAmmo.category} · researched · no cost per shot</em>
        </div>
      </div>

      <div className="combat-strip" aria-label="Turret combat statistics">
        <div><span>{waveActive ? 'This wave' : 'Wave dmg'}</span><b>{formatNumber(waveActive ? t.waveDamage : t.lastWaveDamage)}</b></div>
        <div><span>Total dmg</span><b>{formatNumber(t.damageDealt)}</b></div>
        <div><span>Kills</span><b>{t.kills}</b></div>
        <div><span>Accuracy</span><b>{t.accuracy === null ? '—' : `${Math.round(t.accuracy * 100)}%`}</b></div>
      </div>

      <div className="field compact">
        <label htmlFor={`policy-${t.id}`}>Targeting</label>
        <select id={`policy-${t.id}`} value={t.policy} onChange={(e) => onSetPolicy(t.id, e.target.value as TurretPanelInfo['policy'])}>
          {POLICY_OPTIONS.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
        <p className="field-help">{selectedPolicy.description}</p>
      </div>

      {/* ---- Ammunition configuration (collapsed accordion by default) ---- */}
      <details className="upgrade-section upgrade-accordion ammo-section" aria-label="Ammunition">
        <summary className="section-line accordion-summary">
          <h3>Ammunition</h3>
          <span className="accordion-meta">
            <span className="helper">{equippedAmmo.name} · {t.ammo.unlocked.length}/{t.ammo.compatible.length} rounds</span>
            <i className="accordion-chevron" aria-hidden="true" />
          </span>
        </summary>
        <div className="accordion-body">
        <div className="ammo-list">
          {t.ammo.compatible.map((id) => {
            const a = AMMUNITION[id];
            if (!a) return null;
            const unlocked = t.ammo.unlocked.includes(id);
            const equipped = t.ammo.equipped === id;
            const locked = !unlocked;
            const trialed = t.ammo.trialed.includes(id);
            const trialCost = ammoTrialCost(id);
            const cannotAffordTrial = locked && !trialed && credits < trialCost;
            const effects = ammoEffectsSummary(id);
            return (
              <div className={`ammo-row cat-${a.category} ${equipped ? 'equipped' : ''} ${locked ? 'blocked' : ''}`} key={id}>
                <div className="ammo-visual" aria-hidden="true">
                  <span style={{ background: `linear-gradient(90deg, ${a.color}, ${a.altColor ?? a.trailColor})`, boxShadow: a.glow ? `0 0 10px ${a.trailColor}` : 'none' }} />
                </div>
                <div className="ammo-copy">
                  <b>{a.name} <em>{a.category}</em></b>
                  <p>{a.description}</p>
                  {effects && <small>{effects}</small>}
                  {trialed && unlocked && <small className="ammo-prereq">Trial active this game only</small>}
                  {locked && !trialed && <small className="ammo-prereq">Locked — research it permanently with RP or trial it for £{trialCost} this game</small>}
                </div>
                {locked && !trialed ? (
                  <button
                    type="button"
                    className="btn secondary small ammo-btn"
                    disabled={cannotAffordTrial}
                    title={cannotAffordTrial ? `Need £${trialCost - credits} more for a one-game ammo trial` : `Trial ${a.name} for this game only · £${trialCost} (resets next game)`}
                    onClick={() => onTrialAmmo(id)}
                  >
                    Trial · £{trialCost}
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`btn ${equipped ? 'ghost' : 'secondary'} small ammo-btn`}
                    disabled={equipped}
                    title={equipped ? 'Equipped' : 'Equip this ammunition'}
                    onClick={() => onSetAmmo(t.id, id)}
                  >
                    {equipped ? 'Equipped' : 'Equip'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <p className="field-help">Ammunition types are researched permanently with Research Points on the Research tree, shared by every weapon that can fire them and persisted across sessions. Prefer to test first? Trial a round for this game only with credits — trials and their equipped rounds reset next game. Switching between available rounds is free.</p>
        </div>
      </details>

      {/* ---- Unlimited progressive upgrades (collapsed accordion by default) ---- */}
      <details className="upgrade-section upgrade-accordion" aria-label="Upgrades">
        <summary className="section-line accordion-summary">
          <h3>Upgrades</h3>
          <span className="accordion-meta">
            <span className="helper">Unlimited · rising costs</span>
            <i className="accordion-chevron" aria-hidden="true" />
          </span>
        </summary>
        <div className="accordion-body">
        <div className="upgrade-list">
          {applicableUpgrades.map((key) => {
            const level = safeUpgradeLevel((t.upgrades as unknown as Record<string, number | undefined>)[key] ?? 0);
            const cost = t.upgradeCosts[key];
            const cannotAfford = cost !== null && credits < cost;
            const def = UPGRADE_DEFS[key];
            return (
              <div className="upgrade-row" key={key}>
                <div className="upgrade-name">
                  <b>{def.name} <em className="upgrade-level">Lv {level}</em></b>
                  <span className="upgrade-desc">{def.effectLabel(level)} · Now: {def.id === 'damage' ? `${st.damage.toFixed(1)} dmg` : def.id === 'rate' ? `${st.fireRate.toFixed(2)}/s` : def.id === 'range' ? `${st.range.toFixed(1)} cells` : def.id === 'velocity' ? `${st.projectileSpeed.toFixed(1)} speed` : def.id === 'crit' || def.id === 'accuracy' ? `${formatPercent(st.critChance)} crit` : def.id === 'reload' ? `${st.reloadTime?.toFixed(2) ?? '—'}s reload` : def.id === 'magazine' ? `${st.magazineSize ?? 0} rds` : 'boosts special ammo effects'}</span>
                </div>
                <button
                  type="button"
                  className="btn secondary small upgrade-btn"
                  disabled={cost === null || cannotAfford}
                  title={cost === null ? `${def.name} does not apply to this weapon` : cannotAfford ? `Need ${formatCredits(cost - credits)} more` : `${def.description} Next: ${def.effectLabel(level + 1)}`}
                  onClick={() => onUpgrade(t.id, key)}
                >
                  {cost === null ? 'N/A' : `Upgrade · ${formatCredits(cost)}`}
                </button>
              </div>
            );
          })}
        </div>
        <p className="field-help">Cost of each next upgrade = base cost × growth rate ^ current level. There is no maximum level.</p>
        </div>
      </details>

      <div className="panel-actions">
        {!mounted && t.repairCost > 0 && (
          <button type="button" className="btn secondary small" onClick={() => onRepair(t.id)} disabled={credits < t.repairCost}>
            Repair · {formatCredits(t.repairCost)}
          </button>
        )}
        {!mounted && (
          <button type="button" className="btn danger small" onClick={() => onSell(t.id)}>
            Sell turret · +{formatCredits(t.sellValue)}
          </button>
        )}
      </div>

      <details className="more-details">
        <summary>Weapon details</summary>
        <p><b>{t.weaponName}</b> — {t.weaponDescription}</p>
        <p><b>{t.modifierName}</b> — {t.modifierDescription}</p>
        <dl>
          <div><dt>Chassis</dt><dd>{t.frameName}</dd></div>
          <div><dt>Technology</dt><dd>{t.techBand}</dd></div>
          {st.splash > 0 && <div><dt>Blast radius</dt><dd>{st.splash.toFixed(1)} cells</dd></div>}
          <div><dt>Anti-air</dt><dd>{st.canHitAir ? 'Can engage aircraft' : 'Ground targets only'}</dd></div>
          <div><dt>Shots fired / hit</dt><dd>{t.shotsFired} / {t.shotsHit}</dd></div>
        </dl>
        {!mounted && (
          <>
            <button type="button" className="btn ghost small full" onClick={onOpenWorkshop}>
              Open Turret Workshop
            </button>
            <p className="field-help">Design a different turret loadout. Existing turrets keep their current configuration.</p>
          </>
        )}
      </details>
    </>
  );
}

function DefenseDetails({
  info,
  credits,
  onUpgradeDefense,
}: {
  info: StructurePanelInfo;
  credits: number;
  onUpgradeDefense: StructurePanelProps['onUpgradeDefense'];
}) {
  const d = info.defense;
  if (!d) return null;
  const def = DEFENSE_DEFS[d.defenseType];
  const statKeys: Array<{ key: keyof typeof def.upgrades; level: number; cost: number }> = (['damage', 'range', 'frequency', 'efficiency'] as const).map((key) => ({
    key, level: d.levels[key] ?? 0, cost: d.upgradeCosts[key],
  }));
  return (
    <>
      <p className="field-help">{d.description}</p>
      <div className="stat-row four">
        <div><span>Radius</span><b>{d.radius.toFixed(2)} <em>cells</em></b></div>
        <div><span>{d.defenseType === 'blackhole' ? 'Pull strength' : 'Effect strength'}</span><b>{d.pullStrength.toFixed(2)}</b></div>
        <div><span>Pulse / collision</span><b>{d.interval.toFixed(2)}s</b></div>
        <div><span>{d.defenseType === 'blackhole' ? 'Capture radius' : 'Armour pen'}</span><b>{d.defenseType === 'blackhole' ? `${d.captureRadius.toFixed(2)} cells` : formatPercent(d.armorPen)}</b></div>
      </div>
      <div className="combat-strip">
        <div><span>Damage / pulse</span><b>{d.damage.toFixed(1)}</b></div>
        <div><span>Kills</span><b>{d.kills}</b></div>
        <div><span>Radius</span><b>{d.radius.toFixed(1)}</b></div>
        {d.defenseType === 'blades' && <div><span>Blades</span><b>{d.bladeCount}</b></div>}
        {d.defenseType === 'blades' && <div><span>Rotation</span><b>{d.rotationSpeed.toFixed(1)} rad/s</b></div>}
        {d.defenseType === 'blackhole' && <div><span>Interference</span><b>−15% nearby</b></div>}
      </div>
      {d.tags.length > 0 && <div className="ammo-tags">{d.tags.map((t) => <span className="mini-tag" key={t}>{t}</span>)}</div>}
      <section className="upgrade-section" aria-label="Structure upgrades">
        <div className="section-line">
          <h3>Upgrades</h3>
          <span className="helper">Unlimited levels · rising costs</span>
        </div>
        <div className="upgrade-list">
          {statKeys.map(({ key, level, cost }) => {
            const up = def.upgrades[key];
            return (
              <div className="upgrade-row" key={key}>
                <div className="upgrade-name">
                  <b>{up.name} <em className="upgrade-level">Lv {level}</em></b>
                  <span className="upgrade-desc">{up.description}</span>
                </div>
                <button
                  type="button"
                  className="btn secondary small upgrade-btn"
                  disabled={credits < cost}
                  title={credits < cost ? `Need ${formatCredits(cost - credits)} more` : `${up.description}. Click to upgrade.`}
                  onClick={() => onUpgradeDefense(info.id, key)}
                >
                  Upgrade · {formatCredits(cost)}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}

export function StructurePanel({
  info,
  credits,
  towerCostMult,
  wave,
  waveActive,
  onClose,
  onSetPolicy,
  onUpgrade,
  onSetAmmo,
  onTrialAmmo,
  onUpgradeDefense,
  onUpgradeWall,
  onMountWall,
  onUnmountWall,
  onUpgradeTrap,
  onUpgradeTeleporter,
  onUpgradeMiner,
  onPrestigeMiner,
  onLaunchMissileStrike,
  onSetTeleportReceiver,
  onSetTeleportRule,
  onSell,
  onRepair,
  onBuildAircraft,
  onOpenWorkshop,
  onOpenMenu,
}: StructurePanelProps) {
  const [salvoCount, setSalvoCount] = useState(1);
  const ratio = info.maxHp > 0 ? info.hp / info.maxHp : 0;
  const roadway = info.roadway;
  let kicker = 'Structure';
  let title = 'Structure';
  let infoTopic: string | undefined;
  if (info.kind === 'base') {
    kicker = 'Command base';
    title = 'FRONTIER Base';
    infoTopic = 'base';
  } else if (info.kind === 'wall' && info.enemyBarricade) {
    kicker = 'Enemy cover';
    title = 'Enemy Barricade';
    infoTopic = 'enemy-barricade';
  } else if (info.kind === 'wall') {
    kicker = 'Defence';
    title = 'Wall';
    infoTopic = 'walls';
  } else if (info.kind === 'airbase') {
    kicker = 'Support';
    title = 'Airbase';
    infoTopic = 'aircraft';
  } else if (info.kind === 'runway') {
    kicker = 'Air support';
    title = 'Runway';
    infoTopic = 'aircraft';
  } else if (info.kind === 'teleporter') {
    kicker = 'Teleport network';
    title = 'Teleporter Gate';
  } else if (info.kind === 'receiver') {
    kicker = 'Teleport network';
    title = 'Receiver';
  } else if (info.kind === 'miner') {
    kicker = info.hostile ? 'Hostile economy' : 'Economy';
    title = 'Resource Miner';
    infoTopic = info.hostile ? 'missiles' : 'deposits';
  } else if (info.kind === 'roadway') {
    const trap = TRAP_DEFS[roadway?.trapType ?? 'roadway'];
    kicker = trap.id === 'roadway' ? 'Trap · Upgradable' : 'Trap';
    title = trap.name;
    infoTopic = trap.id === 'roadway' ? 'roadway' : 'traps';
  } else if (info.kind === 'turret' && info.turret) {
    kicker = `${info.turret.frameName} · ${info.turret.techBand}`;
    title = info.turret.weaponName;
    infoTopic = 'tower-performance';
  } else if (info.kind === 'defense' && info.defense) {
    kicker = `${info.defense.category} · ${info.defense.tags.join(' · ')}`;
    title = info.defense.name;
  }

  return (
    <aside className="context-panel panel-frame" aria-label={`Selected ${info.kind}: ${title}`}>
      <div className="sheet-grabber" aria-hidden="true" />
      <header className="context-head">
        <div className="context-title">
          <p className="context-kicker">{kicker}</p>
          <h2>{title}</h2>
          {info.ownerName && (
            <p className={`context-owner ${info.hostile ? 'hostile' : ''}`}>
              {info.hostile ? 'Enemy' : 'Owner'}: <b>{info.ownerName}</b>
              {info.teamName ? ` · ${info.teamName}` : ''}
            </p>
          )}
        </div>
        <div className="context-head-actions">
          {infoTopic && <InfoButton topic={infoTopic} label={`About ${title}`} />}
          <button type="button" className="icon-btn small" onClick={onClose} aria-label="Close structure panel">
            <IconClose size={17} />
          </button>
        </div>
      </header>

      {info.kind !== 'roadway' && (
        <div className="health-block">
          <div className="health-labels">
            <span>{info.kind === 'base' ? 'Base health' : 'Health'}</span>
            <b>{formatNumber(Math.ceil(info.hp))} <em>/ {formatNumber(info.maxHp)}</em></b>
          </div>
          <HealthBar value={info.hp} max={info.maxHp} tone={healthTone(ratio)} height={9} />
        </div>
      )}

      {info.kind === 'roadway' && roadway && (
        <>
          {roadway.trapType === 'spring_trap' ? (
            <div className="stat-row three">
              <div><span>Crossed</span><b>{roadway.passes}</b></div>
              <div><span>Sprung</span><b>{roadway.snaps}</b></div>
              <div><span>Next in</span><b>{Math.max(0, 5 - (roadway.springSinceLast ?? 0))}</b></div>
            </div>
          ) : (
            <>
              <div className="stat-row three">
                <div><span>Vehicles</span><b>{roadway.passes} <em>/ {roadway.trapType === 'roadway' ? roadway.threshold : '—'}</em></b></div>
                <div><span>{roadway.trapType === 'roadway' ? 'Snapped' : 'Triggers'}</span><b>{roadway.snaps}</b></div>
                <div><span>Stack penalty</span><b className={roadway.stackPenalty > 0 ? 'off' : ''}>+{roadway.stackPenalty}</b></div>
              </div>
              {roadway.trapType === 'roadway' && roadway.stackPenalty > 0 && (
                <p className="field-help roadway-stack-note">
                  <b>Stacked plates nerf:</b> {roadway.chain} adjacent + {roadway.proximity} nearby plate{roadway.proximity === 1 ? '' : 's'} add <b>+{roadway.stackPenalty}</b> to the vehicle threshold and <b>+{roadway.stackPenalty}s</b> to re-arm. Space roadways apart to avoid stacking penalties.
                </p>
              )}
            </>
          )}
          <div className="info-box">
            <span className="section-label">
              {roadway.cooldown > 0
                ? `Re-arming · ${roadway.cooldown.toFixed(1)}s`
                : roadway.trapType === 'roadway'
                  ? 'Armed and ready'
                  : 'Passive / ready'}
            </span>
            <p>{TRAP_DEFS[roadway.trapType].description}</p>
            {roadway.trapType === 'roadway' && (
              <p>
                Current rate: every <b>{roadway.threshold}</b>th vehicle. Line plates up along a narrow path to catch whole columns.
              </p>
            )}
            {roadway.trapType === 'spring_trap' && (
              <p>
                Spring sides: <b>{[
                  (roadway.springSides ?? 15) & 1 ? 'North' : '',
                  (roadway.springSides ?? 15) & 2 ? 'East' : '',
                  (roadway.springSides ?? 15) & 4 ? 'South' : '',
                  (roadway.springSides ?? 15) & 8 ? 'West' : '',
                ].filter(Boolean).join(' · ') || 'North'}</b>. 40% launch chance per vehicle; guaranteed by the 5th crossing since the last launch.
              </p>
            )}
          </div>
          {roadway.trapType === 'roadway' && (
            <div className="upgrade-section">
              <div className="section-line">
                <h3>Plate upgrades</h3>
                <span className="helper">Level {roadway.level} / 3</span>
              </div>
              <div className="upgrade-row">
                <div className="upgrade-name">
                  <b>{roadway.level >= 3 ? 'Slipstream Plating' : ['Reinforced Plate', 'Slipstream Plating', 'Phase-Shift Plate'][roadway.level]}</b>
                  <span className="pips" aria-label={`Level ${roadway.level} of 3`}>
                    {[0, 1, 2].map((i) => (
                      <i key={i} className={i < roadway.level ? 'on' : ''} />
                    ))}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn secondary small upgrade-btn"
                  disabled={roadway.upgradeCost === null || credits < roadway.upgradeCost}
                  title={roadway.upgradeCost === null ? 'Maximum level reached' : 'Offsets the late-wave slowdown by one vehicle. Click to upgrade.'}
                  onClick={() => onUpgradeTrap(info.id)}
                >
                  {roadway.upgradeCost === null ? 'Max' : `Upgrade · ${formatCredits(roadway.upgradeCost)}`}
                </button>
              </div>
              <p className="field-help">Each level keeps the snap rate higher for longer (max 3 levels).</p>
            </div>
          )}
          <div className="panel-actions">
            <button type="button" className="btn danger small" onClick={() => onSell(info.id)}>
              Remove trap · +{formatCredits(info.sellValue)}
            </button>
          </div>
        </>
      )}

      {info.kind === 'turret' && info.turret && (
        <TurretDetails
          t={info.turret}
          credits={credits}
          waveActive={waveActive}
          onSetPolicy={onSetPolicy}
          onUpgrade={onUpgrade}
          onSetAmmo={onSetAmmo}
          onTrialAmmo={onTrialAmmo}
          onSell={onSell}
          onRepair={onRepair}
          onOpenWorkshop={onOpenWorkshop}
        />
      )}

      {info.kind === 'teleporter' && info.teleporter && (() => {
        const tp = info.teleporter;
        return (
          <>
            <div className="stat-row three">
              <div><span>Warped</span><b>{tp.teleports}</b></div>
              <div><span>Routing</span><b className={tp.smartRouting ? 'on' : ''}>{tp.smartRouting ? 'Smart' : 'Basic'}</b></div>
              <div><span>Receivers</span><b>{tp.receivers.length}</b></div>
            </div>
            <p className="field-help">
              Any ground vehicle that travels over this pad is instantly warped to its destination receiver. Receivers must keep an open route to the base; construction that would cut one off is blocked. Aircraft fly over untouched.
            </p>
            <div className="teleport-config">
              <label>
                <span>Default receiver</span>
                <select
                  value={tp.receiverId !== null && tp.receivers.some((r) => r.id === tp.receiverId) ? tp.receiverId : ''}
                  disabled={tp.receivers.length === 0}
                  onChange={(e) => onSetTeleportReceiver(info.id, e.target.value === '' ? null : Number(e.target.value))}
                  aria-label="Default receiver"
                >
                  <option value="">{tp.receivers.length === 0 ? 'No receiver built' : 'Not linked'}</option>
                  {tp.receivers.map((r) => (
                    <option key={r.id} value={r.id}>{r.label}</option>
                  ))}
                </select>
              </label>
            </div>
            <section className="upgrade-section" aria-label="Smart Routing">
              <div className="section-line">
                <h3>Smart Routing</h3>
                <span className="helper">{tp.smartRouting ? 'Installed' : 'Per-vehicle rules'}</span>
              </div>
              {tp.smartRouting ? (
                <>
                  <p className="field-help">Send each vehicle type to its own receiver. Unassigned types use the default receiver.</p>
                  <div className="teleport-rules">
                    {tp.enemyTypes.map((et) => {
                      const raw = tp.rules[et.type];
                      const current = typeof raw === 'number' && tp.receivers.some((r) => r.id === raw) ? raw : '';
                      return (
                        <label className="teleport-rule" key={et.type}>
                          <span>{et.name}</span>
                          <select
                            value={current}
                            disabled={tp.receivers.length === 0}
                            onChange={(e) => onSetTeleportRule(info.id, et.type, e.target.value === '' ? null : Number(e.target.value))}
                            aria-label={`Receiver for ${et.name}`}
                          >
                            <option value="">
                              {tp.receivers.length === 0 ? 'No receiver built' : tp.receiverId !== null && tp.receivers.some((r) => r.id === tp.receiverId) ? `Default · Receiver #${tp.receiverId}` : 'Default (unlinked)'}
                            </option>
                            {tp.receivers.map((r) => (
                              <option key={r.id} value={r.id}>{r.label}</option>
                            ))}
                          </select>
                        </label>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  <p className="field-help">
                    A very expensive permanent upgrade for this gate: route different vehicle types to different receivers. Ground vehicles only; aircraft fly over pads untouched.
                  </p>
                  <div className="upgrade-row">
                    <div className="upgrade-name">
                      <b>Smart Routing <em className="upgrade-level">one-time</em></b>
                      <span className="upgrade-desc">Choose a destination receiver for every vehicle type.</span>
                    </div>
                    <button
                      type="button"
                      className="btn secondary small upgrade-btn"
                      disabled={credits < tp.smartCost}
                      title={credits < tp.smartCost ? `Need ${formatCredits(tp.smartCost - credits)} more` : 'Install Smart Routing on this gate'}
                      onClick={() => onUpgradeTeleporter(info.id)}
                    >
                      Install · {formatCredits(tp.smartCost)}
                    </button>
                  </div>
                </>
              )}
            </section>
            {tp.receivers.length === 0 && (
              <p className="field-help">Build a Receiver to give this gate a destination. New receivers link unlinked gates automatically.</p>
            )}
            <div className="panel-actions">
              {info.repairCost > 0 && (
                <button type="button" className="btn secondary small" onClick={() => onRepair(info.id)} disabled={credits < info.repairCost}>
                  Repair · {formatCredits(info.repairCost)}
                </button>
              )}
              <button type="button" className="btn danger small" onClick={() => onSell(info.id)}>
                Remove teleporter · +{formatCredits(info.sellValue)}
              </button>
            </div>
          </>
        );
      })()}

      {info.kind === 'receiver' && info.receiver && (
        <>
          <div className="stat-row three">
            <div><span>Gates delivering</span><b>{info.receiver.linkedTeleporters}</b></div>
            <div><span>Smart rules</span><b>{info.receiver.smartLinks}</b></div>
            <div><span>Base route</span><b className={info.receiver.accessible ? 'on' : 'off'}>{info.receiver.accessible ? 'Open' : 'Blocked'}</b></div>
          </div>
          <p className="field-help">
            Teleported ground vehicles emerge on this pad and resume their assault from here. A receiver must always be able to access the base along an open route — walls and hazards that would cut it off are rejected.
          </p>
          <div className="panel-actions">
            {info.repairCost > 0 && (
              <button type="button" className="btn secondary small" onClick={() => onRepair(info.id)} disabled={credits < info.repairCost}>
                Repair · {formatCredits(info.repairCost)}
              </button>
            )}
            <button type="button" className="btn danger small" onClick={() => onSell(info.id)}>
              Remove receiver · +{formatCredits(info.sellValue)}
            </button>
          </div>
          <p className="field-help">Removing a receiver re-links its gates to another receiver when one exists; smart rules pointing here are cleared.</p>
        </>
      )}

      {info.kind === 'miner' && info.miner && (() => {
        const m = info.miner;
        const mt = info.missileTarget;
        if (info.hostile) {
          const maxSalvo = Math.max(0, mt?.attackerMissiles ?? 0);
          const salvo = Math.max(1, Math.min(salvoCount, Math.max(1, maxSalvo)));
          const attackerWins = Boolean(mt && mt.attackerSiloLevel > mt.defenderSamLevel);
          return (
            <>
              <div className="stat-row three">
                <div><span>Income</span><b className="credit">{formatCredits(m.rate)}/s</b></div>
                <div><span>Level / prestige</span><b>{m.level}/{m.maxLevel} · P{m.prestige}</b></div>
                <div><span>Extracted</span><b>{formatCredits(m.extracted)}</b></div>
              </div>
              <p className="field-help">
                Enemy resource miner. Destroying it cuts the opposing {mt?.teamName ? 'team’s' : 'commander’s'} passive income. Missiles can only target miners — never bases.
              </p>
              {mt && (
                <section className="upgrade-section missile-target-section" aria-label="Missile strike">
                  <div className="section-line">
                    <h3>Missile strike</h3>
                    <span className="helper">Your silo Lv {mt.attackerSiloLevel} · Enemy SAM Lv {mt.defenderSamLevel}</span>
                  </div>
                  <div className="stat-row three">
                    <div><span>Your missiles ready</span><b>{mt.attackerMissiles}</b></div>
                    <div><span>Enemy interceptors</span><b>{mt.defenderInterceptors}</b></div>
                    <div><span>Damage per hit</span><b>{formatNumber(mt.damagePerHit)}</b></div>
                  </div>
                  <p className="field-help">
                    {mt.attackerSiloLevel < 1
                      ? 'You have no Missile Silo yet. Build one in the Base panel → Missile Command.'
                      : attackerWins
                        ? `Your silo level (${mt.attackerSiloLevel}) is higher than the enemy SAM level (${mt.defenderSamLevel}): enemy interceptors cannot stop your missiles, but each counter still consumes one incoming missile.`
                        : `Enemy SAM level (${mt.defenderSamLevel}) is equal to or higher than your silo level (${mt.attackerSiloLevel}): every enemy interceptor destroys one incoming missile.`}
                  </p>
                  {mt.canStrike ? (
                    <>
                      <div className="salvo-picker" role="group" aria-label="Salvo size">
                        <button type="button" className="btn ghost small" onClick={() => setSalvoCount(Math.max(1, salvo - 1))} disabled={salvo <= 1} aria-label="Decrease salvo size">−</button>
                        <span><b>{salvo}</b> missile{salvo === 1 ? '' : 's'}</span>
                        <button type="button" className="btn ghost small" onClick={() => setSalvoCount(Math.min(maxSalvo, salvo + 1))} disabled={salvo >= maxSalvo} aria-label="Increase salvo size">+</button>
                        <button type="button" className="btn danger small grow" onClick={() => onLaunchMissileStrike(info.id, salvo)}>Launch strike · {salvo}</button>
                      </div>
                      <p className="field-help">
                        Each interceptor is matched one-for-one against an incoming missile; any missiles left over hit this miner for {formatNumber(mt.damagePerHit)} each.
                      </p>
                    </>
                  ) : (
                    <p className="field-help">{mt.reason ?? 'No strike available.'}</p>
                  )}
                </section>
              )}
            </>
          );
        }
        return (
          <>
            <div className="stat-row three">
              <div><span>Income</span><b className="credit">{formatCredits(m.rate)}/s</b></div>
              <div><span>Level</span><b>{m.level} / {m.maxLevel}</b></div>
              <div><span>Prestige</span><b>Tier {m.prestige} / {m.maxPrestige}</b></div>
            </div>
            <p className="field-help">
              {m.depositName} deposit · Income is banked continuously while the mission runs. Base yield £{m.baseRate.toFixed(2)}/s × wave {m.waveMultiplier.toFixed(2)} = <b>£{m.rate.toFixed(2)}/s</b> at wave {wave}. Enemies within {m.aggroRange} grid squares divert from the base to attack this miner.
            </p>
            {m.threatsNear > 0 && (
              <div className="info-box miner-threat" role="status">
                <span className="section-label">Under threat</span>
                <p>
                  {m.threatsNear === 1 ? '1 enemy is' : `${m.threatsNear} enemies are`} within {m.aggroRange} cells. Intercept them or wall off the approach to keep this miner extracting.
                </p>
              </div>
            )}
            <section className="upgrade-section" aria-label="Miner upgrades">
              <div className="section-line">
                <h3>Extraction upgrade</h3>
                <span className="helper">Level {m.level} / {m.maxLevel} · prestige ×{m.prestigeMultiplier.toFixed(1)}</span>
              </div>
              {m.upgradeCost !== null && m.nextRate !== null ? (
                <div className="upgrade-row">
                  <div className="upgrade-name">
                    <b>Deeper Bore → Lv {m.level + 1}</b>
                    <span className="upgrade-desc">Next: {formatCredits(m.nextRate)}/s at wave {wave} (currently {formatCredits(m.rate)}/s) · +10% health</span>
                  </div>
                  <button
                    type="button"
                    className="btn secondary small upgrade-btn"
                    disabled={credits < m.upgradeCost}
                    title={credits < m.upgradeCost ? `Need ${formatCredits(m.upgradeCost - credits)} more` : 'Upgrade miner extraction rate'}
                    onClick={() => onUpgradeMiner(info.id)}
                  >
                    Upgrade · {formatCredits(m.upgradeCost)}
                  </button>
                </div>
              ) : m.prestigeCost !== null ? (
                <div className="upgrade-row prestige-row">
                  <div className="upgrade-name">
                    <b>Prestige promotion → Tier {m.prestige + 1}</b>
                    <span className="upgrade-desc">
                      Resets level to 0; raises the upgrade cap and multiplies base yield to ×{(m.prestigeMultiplier + 0.6).toFixed(1)} (starts at {formatCredits(m.nextPrestigeRate ?? 0)}/s at wave {wave}).
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn secondary small upgrade-btn"
                    disabled={credits < m.prestigeCost}
                    title={credits < m.prestigeCost ? `Need ${formatCredits(m.prestigeCost - credits)} more` : 'Promote this miner to the next prestige tier'}
                    onClick={() => onPrestigeMiner(info.id)}
                  >
                    Prestige · {formatCredits(m.prestigeCost)}
                  </button>
                </div>
              ) : (
                <p className="field-help">Maximum extraction level and prestige tier reached.</p>
              )}
              <p className="field-help">Yield scales with the current wave (×{m.waveMultiplier.toFixed(2)} now, capped at ×2.50 from wave 35) and your prestige tier, so a promoted miner keeps pace with late-wave costs without runaway income.</p>
            </section>
            <div className="panel-actions">
              {info.repairCost > 0 && (
                <button type="button" className="btn secondary small" onClick={() => onRepair(info.id)} disabled={credits < info.repairCost}>
                  Repair · {formatCredits(info.repairCost)}
                </button>
              )}
              <button type="button" className="btn danger small" onClick={() => onSell(info.id)}>
                Remove miner · +{formatCredits(info.sellValue)}
              </button>
            </div>
            <p className="field-help">Removing the miner leaves the deposit in place so a new miner can be built on this cell later.</p>
          </>
        );
      })()}

      {info.kind === 'base' && (
        <>
          <p className="field-help">
            The heart of the installation. Every assault is aimed here — if the base's health reaches zero, the mission ends.
          </p>
          <div className="panel-actions">
            <button type="button" className="btn cyan grow" onClick={() => onRepair(info.id)} disabled={info.repairCost <= 0 || credits < info.repairCost}>
              {info.repairCost <= 0 ? 'Fully repaired' : `Repair base · ${formatCredits(info.repairCost)}`}
            </button>
          </div>
          <button type="button" className="btn ghost small full" onClick={onOpenMenu}>
            Command menu
          </button>
        </>
      )}

      {info.kind === 'wall' && info.enemyBarricade && (
        <>
          <div className="stat-row three">
            <div><span>Fortification</span><b>Tier {info.enemyBarricade.tier}</b></div>
            <div><span>Damage resistance</span><b>{formatPercent(info.enemyBarricade.armor)}</b></div>
            <div><span>Cover</span><b>Blocks LOS &amp; Black Holes</b></div>
          </div>
          <div className="info-box">
            <span className="section-label">Enemy cover — keep it or break it</span>
            <p>{info.enemyBarricade.hint}</p>
          </div>
        </>
      )}

      {info.kind === 'wall' && info.wall && (
        <>
          <p className="field-help">
            Upgradable fortification that shapes ground routes. Saboteurs and aircraft can damage walls; fortification adds health and damage resistance. Mount a compatible weapon once the wall reaches level 1.
          </p>
          <div className="stat-row four">
            <div><span>Fortification</span><b>Lv {info.wall.level}</b></div>
            <div><span>Damage resistance</span><b>{formatPercent(info.wall.armor)}</b></div>
            <div><span>Health multiplier</span><b>×{info.wall.hpMult.toFixed(2)}</b></div>
            <div><span>Total investment</span><b>{formatCredits(info.wall.totalCost)}</b></div>
          </div>
          <section className="upgrade-section" aria-label="Wall upgrades">
            <div className="section-line">
              <h3>Fortify wall</h3>
              <span className="helper">Unlimited levels</span>
            </div>
            <div className="upgrade-row">
              <div className="upgrade-name">
                <b>Structural Reinforcement <em className="upgrade-level">→ Lv {info.wall.level + 1}</em></b>
                <span className="upgrade-desc">Next: ×{info.wall.nextHpMult.toFixed(2)} base health · {formatPercent(info.wall.nextArmor)} resistance</span>
              </div>
              <button
                type="button"
                className="btn secondary small upgrade-btn"
                disabled={credits < info.wall.upgradeCost}
                title={credits < info.wall.upgradeCost ? `Need ${formatCredits(info.wall.upgradeCost - credits)} more` : 'Reinforce health and damage resistance'}
                onClick={() => onUpgradeWall(info.id)}
              >
                Fortify · {formatCredits(info.wall.upgradeCost)}
              </button>
            </div>
          </section>

          {info.wall.mount ? (
            <section className="wall-mount-section">
              <div className="section-line">
                <h3>Wall-mounted weapon</h3>
                <button type="button" className="btn ghost small" onClick={() => onUnmountWall(info.id)}>Remove weapon</button>
              </div>
              <TurretDetails
                t={info.wall.mount}
                credits={credits}
                waveActive={waveActive}
                onSetPolicy={onSetPolicy}
                onUpgrade={onUpgrade}
                onSetAmmo={onSetAmmo}
                onTrialAmmo={onTrialAmmo}
                onSell={onSell}
                onRepair={onRepair}
                onOpenWorkshop={onOpenWorkshop}
                mounted
              />
            </section>
          ) : (
            <section className="wall-mount-section" aria-label="Mount wall weapon">
              <div className="section-line">
                <h3>Mount a weapon</h3>
                <span className="helper">{info.wall.level < 1 ? 'Requires wall level 1' : 'Compatible weapons'}</span>
              </div>
              {info.wall.level < 1 && <p className="field-help">Fortify this wall once to install a mounted weapon.</p>}
              <div className="wall-mount-options">
                {WALL_MOUNTABLE_WEAPONS.map((wid) => {
                  const cfg = { frameId: 'sentry', weaponId: wid, modifierId: 'none', policy: 'closest' as const, ammoId: 'standard' };
                  const cost = info.wall!.mountCosts[wid] ?? Math.round(turretCost(cfg) * towerCostMult);
                  const weapon = WEAPONS[wid];
                  const locked = info.wall!.level < 1;
                  return (
                    <button
                      key={wid}
                      type="button"
                      className="btn secondary small"
                      disabled={locked || credits < cost}
                      title={locked ? 'Fortify the wall to level 1 first' : credits < cost ? `Need ${formatCredits(cost - credits)} more` : `Install ${weapon?.name} on this wall`}
                      onClick={() => onMountWall(info.id, wid)}
                    >
                      {weapon?.name ?? wid} · {formatCredits(cost)}
                    </button>
                  );
                })}
              </div>
              <p className="field-help">Mounted weapons use the full weapon system: ammunition, upgrades, targeting and reload.</p>
            </section>
          )}

          <div className="panel-actions">
            {info.repairCost > 0 && (
              <button type="button" className="btn secondary small" onClick={() => onRepair(info.id)} disabled={credits < info.repairCost}>
                Repair · {formatCredits(info.repairCost)}
              </button>
            )}
            <button type="button" className="btn danger small" onClick={() => onSell(info.id)}>
              Remove wall · +{formatCredits(info.sellValue)}
            </button>
          </div>
        </>
      )}

      {info.kind === 'defense' && info.defense && (
        <>
          <DefenseDetails info={info} credits={credits} onUpgradeDefense={onUpgradeDefense} />
          <div className="panel-actions">
            {info.repairCost > 0 && (
              <button type="button" className="btn secondary small" onClick={() => onRepair(info.id)} disabled={credits < info.repairCost}>
                Repair · {formatCredits(info.repairCost)}
              </button>
            )}
            <button type="button" className="btn danger small" onClick={() => onSell(info.id)}>
              Sell structure · +{formatCredits(info.sellValue)}
            </button>
          </div>
        </>
      )}

      {info.kind === 'runway' && info.runway && (
        <>
          <div className="stat-row three">
            <div><span>Jets airborne</span><b>{info.runway.jets}</b></div>
            <div><span>Role</span><b>Air superiority</b></div>
            <div><span>Stackable</span><b>Yes</b></div>
          </div>
          <p className="field-help">
            Runway jets patrol their strip and hunt ground and air targets across a wide radius. Each runway launches two jets and works even when the optional aircraft rule is off.
          </p>
          <div className="panel-actions">
            {info.repairCost > 0 && (
              <button type="button" className="btn secondary small" onClick={() => onRepair(info.id)} disabled={credits < info.repairCost}>
                Repair · {formatCredits(info.repairCost)}
              </button>
            )}
            <button type="button" className="btn danger small" onClick={() => onSell(info.id)}>
              Decommission · +{formatCredits(info.sellValue)}
            </button>
          </div>
          <p className="field-help">Decommissioning the runway removes its jets. Build additional runways to stack more jets.</p>
        </>
      )}

      {info.kind === 'airbase' && info.airbase && (
        <>
          <div className="stat-row three">
            <div><span>Aircraft</span><b>{info.airbase.aircraftCount} <em>/ {info.airbase.capacity}</em></b></div>
            <div><span>Interceptor</span><b>{formatCredits(info.airbase.aircraftCost)}</b></div>
            <div><span>Status</span><b>{info.airbase.aircraftCount >= info.airbase.capacity ? 'Wing full' : 'Ready'}</b></div>
          </div>
          <p className="field-help">
            Interceptors launch automatically, hunting enemy aircraft first and then the nearest threat. They orbit the base when the sky is clear.
          </p>
          <div className="panel-actions">
            <button
              type="button"
              className="btn cyan grow"
              onClick={onBuildAircraft}
              disabled={info.airbase.aircraftCount >= info.airbase.capacity || credits < info.airbase.aircraftCost}
              title={info.airbase.aircraftCount >= info.airbase.capacity ? 'The wing is full' : credits < info.airbase.aircraftCost ? 'Not enough credits' : 'Build an interceptor'}
            >
              {info.airbase.aircraftCount >= info.airbase.capacity ? 'Wing full' : `Build Interceptor · ${formatCredits(info.airbase.aircraftCost)}`}
            </button>
            <button type="button" className="btn danger small" onClick={() => onSell(info.id)}>
              Decommission · +{formatCredits(info.sellValue)}
            </button>
          </div>
          <p className="field-help">Decommissioning the Airbase also removes its interceptors. Only one Airbase may be operational.</p>
        </>
      )}
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Resource deposits and natural obstacles
// ---------------------------------------------------------------------------

export function DepositPanel({ info, onClose }: { info: DepositPanelInfo; onClose: () => void }) {
  return (
    <aside className="context-panel panel-frame" aria-label={`Selected resource deposit: ${info.resourceName}`}>
      <div className="sheet-grabber" aria-hidden="true" />
      <header className="context-head">
        <div className="context-title">
          <p className="context-kicker">Resource deposit · {info.biomeName}</p>
          <h2>{info.resourceName}</h2>
        </div>
        <div className="context-head-actions">
          <InfoButton topic="deposits" label="About resource deposits" />
          <button type="button" className="icon-btn small" onClick={onClose} aria-label="Close deposit panel">
            <IconClose size={17} />
          </button>
        </div>
      </header>

      <div className="deposit-hero">
        <span className="deposit-swatch" style={{ background: info.colorCss, boxShadow: `0 0 20px ${info.colorCss}` }} aria-hidden="true" />
        <div>
          <b>{info.status}</b>
          <em>{info.starter ? 'Visible from the starting region' : 'Discovered while exploring'}</em>
        </div>
      </div>

      <div className="stat-row three">
        <div><span>Quantity</span><b>{formatNumber(info.quantity)}</b></div>
        <div><span>Deposit cells</span><b>{info.cells}</b></div>
        <div><span>Colour</span><b style={{ color: info.colorCss }}>{info.resourceName}</b></div>
      </div>

      <div className="info-box">
        <span className="section-label">Mining requirements</span>
        <p>{info.requirements}. {info.note}</p>
      </div>
      <button type="button" className="btn secondary full" disabled title="Mining facilities are not available in this build">
        Build Mining Facility — not available yet
      </button>
    </aside>
  );
}

export function ObstaclePanel({ info, onClose }: { info: ObstaclePanelInfo; onClose: () => void }) {
  const ratio = info.maxHp > 0 ? info.hp / info.maxHp : 0;
  return (
    <aside className="context-panel panel-frame" aria-label={`Selected natural formation: ${info.name}`}>
      <div className="sheet-grabber" aria-hidden="true" />
      <header className="context-head">
        <div className="context-title">
          <p className="context-kicker">Natural formation · {info.biomeName}</p>
          <h2>{info.name}</h2>
        </div>
        <div className="context-head-actions">
          <InfoButton topic="obstacles" label="About natural formations" />
          <button type="button" className="icon-btn small" onClick={onClose} aria-label="Close obstacle panel">
            <IconClose size={17} />
          </button>
        </div>
      </header>

      <div className="stat-row three">
        <div><span>Cells occupied</span><b>{info.cells}</b></div>
        <div><span>Type</span><b className={info.destructible ? 'accent' : ''}>{info.destructible ? 'Destructible' : 'Indestructible'}</b></div>
        <div><span>Armour</span><b>{formatPercent(info.armour)}</b></div>
      </div>

      {info.destructible && (
        <div className="health-block">
          <div className="health-labels">
            <span>Formation health</span>
            <b>{formatNumber(Math.ceil(info.hp))} <em>/ {formatNumber(info.maxHp)}</em></b>
          </div>
          <HealthBar value={info.hp} max={info.maxHp} tone={healthTone(ratio)} height={8} />
        </div>
      )}

      <p className="field-help">{info.description}</p>
      <div className="info-box">
        <span className="section-label">Tactical note</span>
        <p>{info.note}</p>
      </div>
    </aside>
  );
}
