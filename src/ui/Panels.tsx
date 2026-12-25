import type { UpgradeStat } from '../sim/types';
import { POLICY_OPTIONS, TRAP_DEFS, upgradeDisplayEffect, upgradeDisplayName } from '../sim/content';
import type { FocusReport } from '../sim/simulation';
import type { DepositPanelInfo, EnemyPanelInfo, ObstaclePanelInfo, Snapshot, StructurePanelInfo, TurretPanelInfo } from '../session';
import { formatCredits, formatNumber, formatPercent } from '../format';
import { InfoButton } from './InfoButton';
import { IconClose, IconCrosshair, IconWarning } from './icons';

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
  waveActive: boolean;
  onClose: () => void;
  onSetPolicy: (id: number, policy: TurretPanelInfo['policy']) => void;
  onUpgrade: (id: number, stat: UpgradeStat) => void;
  onUpgradeTrap: (id: number) => void;
  onSell: (id: number) => void;
  onRepair: (id: number) => void;
  onBuildAircraft: () => void;
  onOpenWorkshop: () => void;
  onOpenMenu: () => void;
}

const UPGRADE_KEYS: UpgradeStat[] = ['damage', 'rate', 'range'];

function TurretDetails({
  t,
  credits,
  waveActive,
  onSetPolicy,
  onUpgrade,
  onSell,
  onRepair,
  onOpenWorkshop,
}: {
  t: TurretPanelInfo;
  credits: number;
  waveActive: boolean;
  onSetPolicy: StructurePanelProps['onSetPolicy'];
  onUpgrade: StructurePanelProps['onUpgrade'];
  onSell: StructurePanelProps['onSell'];
  onRepair: StructurePanelProps['onRepair'];
  onOpenWorkshop: () => void;
}) {
  const st = t.stats;
  const selectedPolicy = POLICY_OPTIONS.find((p) => p.id === t.policy) ?? POLICY_OPTIONS[0];
  const statusTone = t.status.code === 'engaging' ? 'good' : t.status.code === 'preparing' ? 'cyan' : t.status.code === 'waiting' ? 'amber' : 'muted';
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

      <div className="stat-row four">
        <div><span>Damage</span><b>{st.damage.toFixed(1)} <em>/ shot</em></b></div>
        <div><span>Range</span><b>{st.range.toFixed(1)} <em>cells</em></b></div>
        <div><span>Fire rate</span><b>{st.fireRate.toFixed(2)} <em>/s</em></b></div>
        <div><span>DPS</span><b className="accent">{st.dps.toFixed(1)}</b></div>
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

      <section className="upgrade-section" aria-label="Upgrades">
        <div className="section-line">
          <h3>Upgrades <InfoButton topic="upgrades" label="About upgrades" /></h3>
          <span className="helper">Level 3 max</span>
        </div>
        <div className="upgrade-list">
          {UPGRADE_KEYS.map((key) => {
            const level = t.upgrades[key];
            const cost = t.upgradeCosts[key];
            const maxed = cost === null;
            const cannotAfford = !maxed && credits < cost;
            const upgradeTitle = upgradeDisplayName(t.config.weaponId, key, level);
            const upgradeEffect = upgradeDisplayEffect(t.config.weaponId, key, level);
            return (
              <div className="upgrade-row" key={key}>
                <div className="upgrade-name">
                  <b>{upgradeTitle}</b>
                  <span className="pips" aria-label={`Level ${level} of 3`}>
                    {[0, 1, 2].map((i) => (
                      <i key={i} className={i < level ? 'on' : ''} />
                    ))}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn secondary small upgrade-btn"
                  disabled={maxed || cannotAfford}
                  title={maxed ? `${upgradeTitle} — maximum level reached` : cannotAfford ? `Need ${formatCredits(cost - credits)} more` : `${upgradeEffect}. Click to upgrade.`}
                  onClick={() => onUpgrade(t.id, key)}
                >
                  {maxed ? 'Max' : `Upgrade · ${formatCredits(cost)}`}
                </button>
              </div>
            );
          })}
        </div>
        <p className="field-help upgrade-marker-help">On the battlefield, pips under each upgraded tower show its levels: Damage (amber), Fire Rate (cyan) and Range (green).</p>
      </section>

      <div className="panel-actions">
        {t.repairCost > 0 && (
          <button type="button" className="btn secondary small" onClick={() => onRepair(t.id)} disabled={credits < t.repairCost}>
            Repair · {formatCredits(t.repairCost)}
          </button>
        )}
        <button type="button" className="btn danger small" onClick={() => onSell(t.id)}>
          Sell turret · +{formatCredits(t.sellValue)}
        </button>
      </div>

      <details className="more-details">
        <summary>Turret details</summary>
        <p><b>{t.weaponName}</b> — {t.weaponDescription}</p>
        <p><b>{t.modifierName}</b> — {t.modifierDescription}</p>
        <dl>
          <div><dt>Chassis</dt><dd>{t.frameName}</dd></div>
          <div><dt>Technology</dt><dd>{t.techBand}</dd></div>
          <div><dt>Armour penetration</dt><dd>{formatPercent(st.armorPen)}</dd></div>
          <div><dt>Critical hit</dt><dd>{formatPercent(st.critChance)} chance, ×{st.critMult.toFixed(1)} damage</dd></div>
          {st.splash > 0 && <div><dt>Blast radius</dt><dd>{st.splash.toFixed(1)} cells</dd></div>}
          <div><dt>Anti-air</dt><dd>{st.canHitAir ? 'Can engage aircraft' : 'Ground targets only'}</dd></div>
          <div><dt>Shots fired / hit</dt><dd>{t.shotsFired} / {t.shotsHit}</dd></div>
        </dl>
        <button type="button" className="btn ghost small full" onClick={onOpenWorkshop}>
          Open Turret Workshop
        </button>
        <p className="field-help">Design a different turret loadout. Existing turrets keep their current configuration.</p>
      </details>
    </>
  );
}

export function StructurePanel({
  info,
  credits,
  waveActive,
  onClose,
  onSetPolicy,
  onUpgrade,
  onUpgradeTrap,
  onSell,
  onRepair,
  onBuildAircraft,
  onOpenWorkshop,
  onOpenMenu,
}: StructurePanelProps) {
  const ratio = info.maxHp > 0 ? info.hp / info.maxHp : 0;
  const roadway = info.roadway;
  let kicker = 'Structure';
  let title = 'Structure';
  let infoTopic: string | undefined;
  if (info.kind === 'base') {
    kicker = 'Command base';
    title = 'FRONTIER Base';
    infoTopic = 'base';
  } else if (info.kind === 'wall') {
    kicker = 'Defence';
    title = 'Wall';
    infoTopic = 'walls';
  } else if (info.kind === 'airbase') {
    kicker = 'Support';
    title = 'Airbase';
    infoTopic = 'aircraft';
  } else if (info.kind === 'roadway') {
    const trap = TRAP_DEFS[roadway?.trapType ?? 'roadway'];
    kicker = trap.id === 'roadway' ? 'Trap · Upgradable' : 'Trap';
    title = trap.name;
    infoTopic = trap.id === 'roadway' ? 'roadway' : 'traps';
  } else if (info.kind === 'turret' && info.turret) {
    kicker = `${info.turret.frameName} · ${info.turret.techBand}`;
    title = info.turret.weaponName;
    infoTopic = 'tower-performance';
  }

  return (
    <aside className="context-panel panel-frame" aria-label={`Selected ${info.kind}: ${title}`}>
      <div className="sheet-grabber" aria-hidden="true" />
      <header className="context-head">
        <div className="context-title">
          <p className="context-kicker">{kicker}</p>
          <h2>{title}</h2>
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
          <div className="stat-row three">
            <div><span>Vehicles</span><b>{roadway.passes} <em>/ {roadway.trapType === 'roadway' ? roadway.threshold : '—'}</em></b></div>
            <div><span>{roadway.trapType === 'roadway' ? 'Snapped' : 'Triggers'}</span><b>{roadway.snaps}</b></div>
            <div><span>Neighbours</span><b>{roadway.chain}</b></div>
          </div>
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
          onSell={onSell}
          onRepair={onRepair}
          onOpenWorkshop={onOpenWorkshop}
        />
      )}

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

      {info.kind === 'wall' && (
        <>
          <p className="field-help">
            A reinforced barricade that shapes how ground enemies move. Conventional forces cannot damage walls — only Null Saboteurs and, when aircraft are enabled, enemy bombers can breach them.
          </p>
          <p className="field-help">A wall cannot be placed if it would block every route from the frontier to the base.</p>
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
