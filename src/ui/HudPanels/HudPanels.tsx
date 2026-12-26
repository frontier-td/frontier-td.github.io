import { useState, type ReactNode } from 'react';
import type { TrapKind, TurretConfig, WeaponFamily } from '../../sim/types';
import { AIRBASE_COST, ENEMIES, MINER_COST, RUNWAY_COST, TRAP_DEFS, TRAP_ORDER, WEAPONS, turretCost, waveBonus } from '../../sim/content';
import { DEFENSE_DEFS, DEFENSE_ORDER, TERRAIN_DEFS, type DefenseType, type EngineeredTerrain } from '../../sim/arsenal';
import { enemyIntelligence, intelligenceSummaryText } from '../../sim/intelligence';
import {
  defenseFeature,
  structureFeature,
  terrainFeature,
  trapFeature,
  weaponFeature,
  type FeatureLockStatus,
} from '../../Game/Progression/researchUnlocks';
import type { Snapshot } from '../../session';
import { formatCredits, formatNumber } from '../../engine/format';
import { InfoButton } from '../InfoButton/InfoButton';
import {
  IconAirbase,
  IconClose,
  IconInfo,
  IconLock,
  IconPlay,
  IconSave,
  IconSettings,
  IconSoundOff,
  IconSoundOn,
  IconSurvey,
  IconTurret,
  IconWall,
} from '../common/icons';

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------

function PanelHeader({ id, title, subtitle, onClose, infoTopic }: { id: string; title: string; subtitle?: string; onClose: () => void; infoTopic?: string }) {
  return (
    <header className="pop-head">
      <div>
        <h2 id={id}>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="pop-head-actions">
        {infoTopic && <InfoButton topic={infoTopic} label={`About ${title}`} />}
        <button type="button" className="icon-btn" onClick={onClose} aria-label={`Close ${title}`}>
          <IconClose size={18} />
        </button>
      </div>
    </header>
  );
}

function PanelShell({
  kind,
  labelId,
  title,
  subtitle,
  infoTopic,
  onClose,
  children,
}: {
  kind: string;
  labelId: string;
  title: string;
  subtitle?: string;
  infoTopic?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <section className={`popover-panel panel-frame panel-${kind}`} role="dialog" aria-modal="false" aria-labelledby={labelId}>
      <div className="sheet-grabber" aria-hidden="true" />
      <PanelHeader id={labelId} title={title} subtitle={subtitle} infoTopic={infoTopic} onClose={onClose} />
      <div className="pop-body">{children}</div>
    </section>
  );
}

function SectionLabel({ children, topic }: { children: ReactNode; topic?: string }) {
  return (
    <div className="section-label-row">
      <h3 className="section-label">{children}</h3>
      {topic && <InfoButton topic={topic} label={`About ${String(children).toLowerCase()}`} />}
    </div>
  );
}

function MiniBar({ value, max, tone = 'cyan' }: { value: number; max: number; tone?: 'green' | 'amber' | 'red' | 'cyan' }) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <div className="health-bar" role="presentation">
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
// Build panel
// ---------------------------------------------------------------------------

export interface TurretPreset {
  id: string;
  name: string;
  config: TurretConfig;
  description: string;
  tags: string[];
  family: WeaponFamily;
}

export const TURRET_PRESETS: TurretPreset[] = [
  {
    id: 'autocannon',
    name: 'Autocannon',
    config: { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' },
    description: 'Rapid tracer fire — reliable against swarms, scouts and aircraft.',
    tags: ['Anti-air'],
    family: 'kinetic',
  },
  {
    id: 'flame',
    name: 'Flamethrower',
    config: { frameId: 'sentry', weaponId: 'flamethrower', modifierId: 'none', policy: 'closest' },
    description: 'Short-range cone of burning fuel. Sets groups alight and leaves them burning; ground only.',
    tags: ['Burn', 'Splash', 'Ground only'],
    family: 'flame',
  },
  {
    id: 'cryo',
    name: 'Ice Tower',
    config: { frameId: 'sentry', weaponId: 'cryo_emitter', modifierId: 'none', policy: 'closest' },
    description: 'Freezing beam that chills enemies to 55% speed so walls and guns can finish them. Tracks aircraft.',
    tags: ['Slows', 'Anti-air'],
    family: 'cryo',
  },
  {
    id: 'laser',
    name: 'Laser Tower',
    config: { frameId: 'sentry', weaponId: 'pulse_laser', modifierId: 'none', policy: 'closest' },
    description: 'Pulse laser beam that cuts through armour and tracks aircraft.',
    tags: ['Beam', 'Anti-air'],
    family: 'laser',
  },
  {
    id: 'saw',
    name: 'Saw Blade Tower',
    config: { frameId: 'sentry', weaponId: 'saw_blades', modifierId: 'none', policy: 'closest' },
    description: 'Spins out a serrated blade that slices through every enemy in its lane. Damage upgrades fit hardened and diamond-tipped teeth.',
    tags: ['Pierces lanes', 'Ground only'],
    family: 'saw',
  },
  {
    id: 'lava',
    name: 'Lava Coater',
    config: { frameId: 'sentry', weaponId: 'lava_coater', modifierId: 'none', policy: 'closest' },
    description: 'Lobs molten rock that coats the target and nearby vehicles in lava, burning them hard over time. Ground only.',
    tags: ['Lava coating', 'Splash'],
    family: 'flame',
  },
  {
    id: 'tesla',
    name: 'Tesla Coil',
    config: { frameId: 'sentry', weaponId: 'tesla_coil', modifierId: 'none', policy: 'closest' },
    description: 'Chain lightning arcs between up to four enemies with falling damage. Tracks aircraft.',
    tags: ['Chain', 'Anti-air'],
    family: 'laser',
  },
  {
    id: 'rocket',
    name: 'Rocket Battery',
    config: { frameId: 'sentry', weaponId: 'rocket_battery', modifierId: 'none', policy: 'closest' },
    description: 'Homing rockets that arc over walls and burst in a small blast. Ground only.',
    tags: ['Splash', 'Arcs over walls'],
    family: 'plasma',
  },
  {
    id: 'raygun',
    name: 'Ray Gun',
    config: { frameId: 'sentry', weaponId: 'ray_gun', modifierId: 'none', policy: 'closest' },
    description: 'Piercing green ray that scorches every enemy along a line. Sweeps aircraft too.',
    tags: ['Piercing beam', 'Anti-air'],
    family: 'laser',
  },
  {
    id: 'tornado',
    name: 'Tornado Tower',
    config: { frameId: 'sentry', weaponId: 'tornado_tower', modifierId: 'none', policy: 'closest' },
    description: 'Whirlwind that lifts nearby ground vehicles and pushes them back away from the base. Repeated pushes have diminishing returns, so enemies can still close in; Colossi resist.',
    tags: ['Pushes back', 'Splash'],
    family: 'wind',
  },
  {
    id: 'rail',
    name: 'Rail Cannon',
    config: { frameId: 'sentry', weaponId: 'railcannon', modifierId: 'none', policy: 'closest' },
    description: 'Long-range armour piercing rounds for siege units. Ground targets only.',
    tags: ['Ground only', 'Long range'],
    family: 'kinetic',
  },
  {
    id: 'mortar',
    name: 'Plasma Mortar',
    config: { frameId: 'sentry', weaponId: 'plasma_mortar', modifierId: 'none', policy: 'closest' },
    description: 'Lobs an explosive shell over walls. Strong against groups; ground only.',
    tags: ['Splash', 'Arcs over walls'],
    family: 'plasma',
  },
];

interface BuildPanelProps {
  snap: Snapshot;
  onClose: () => void;
  onPickTurret: (config: TurretConfig) => void;
  onPickAirbase: () => void;
  onPickRunway: () => void;
  onPickMiner: () => void;
  onPickTeleporter: () => void;
  onPickReceiver: () => void;
  onPickTrap: (trap: TrapKind) => void;
  onPickDefense: (defenseType: DefenseType) => void;
  onPickTerrain: (terrain: EngineeredTerrain) => void;
  onOpenWorkshop: () => void;
  onOpenResearch: (stageId?: string | null) => void;
  onExplore: () => void;
}

function BuildLockBadge({ status }: { status?: FeatureLockStatus }) {
  if (!status || status.unlocked) return null;
  return (
    <span className="mini-tag locked-tag" title={`Unlock ${status.stageName ?? 'this item'} in Research`}>
      <IconLock size={10} aria-hidden="true" /> Locked · {status.stageName ?? 'Research required'}
    </span>
  );
}

export function BuildPanel({ snap, onClose, onPickTurret, onPickAirbase, onPickRunway, onPickMiner, onPickTeleporter, onPickReceiver, onPickTrap, onPickDefense, onPickTerrain, onOpenWorkshop, onOpenResearch, onExplore }: BuildPanelProps) {
  const credits = snap.credits;
  const airbaseAffordable = credits >= AIRBASE_COST;
  const runwayAffordable = credits >= RUNWAY_COST;
  const minerAffordable = credits >= MINER_COST;
  const teleporterMaxed = snap.teleporterCount >= snap.teleporterMax;
  const teleporterAffordable = !teleporterMaxed && credits >= snap.nextTeleporterCost;
  const receiverAffordable = credits >= snap.receiverCost;
  const lockOf = (feature: string): FeatureLockStatus | undefined => snap.features?.[feature];
  const locked = (feature: string): boolean => {
    const status = lockOf(feature);
    return Boolean(status && !status.unlocked);
  };
  const lockTitle = (feature: string): string => {
    const status = lockOf(feature);
    return status && !status.unlocked
      ? `Locked — research ${status.stageName ?? 'this item'} in Research (${status.rpCost} RP)`
      : '';
  };
  const [hideLocked, setHideLocked] = useState<boolean>(() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem('frontier-hide-locked-v1') === '1';
    } catch {
      return false;
    }
  });
  const toggleHideLocked = (next: boolean): void => {
    setHideLocked(next);
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem('frontier-hide-locked-v1', next ? '1' : '0');
    } catch {
      // storage unavailable — preference applies for this panel only
    }
  };
  // Air-capable turrets are only offered when the optional aircraft system is enabled; locked entries can be hidden.
  const visiblePresets = TURRET_PRESETS.filter((preset) => (snap.aircraftEnabled || !WEAPONS[preset.config.weaponId].airSpecialist)
    && (!hideLocked || !locked(weaponFeature(preset.config.weaponId))));
  const visibleTraps = TRAP_ORDER.filter((trapId) => !hideLocked || !locked(trapFeature(trapId)));
  const visibleDefenses = DEFENSE_ORDER.filter((type) => !hideLocked || !locked(defenseFeature(type)));
  const showMiner = !hideLocked || !locked(structureFeature('miner'));
  const showTeleporter = !hideLocked || !locked(structureFeature('teleporter'));
  const showReceiver = !hideLocked || !locked(structureFeature('receiver'));
  const showRunway = !hideLocked || !locked(structureFeature('runway'));
  const showAirbase = !hideLocked || !locked(structureFeature('airbase'));
  const showTeleportSection = showTeleporter || showReceiver;
  const showSupportSection = showRunway || (snap.aircraftEnabled ? (snap.hasAirbase || showAirbase) : !hideLocked);
  const lockedCount = Object.values(snap.features ?? {}).filter((f) => f.gated && !f.unlocked).length;

  return (
    <PanelShell kind="build" labelId="panel-build-title" title="Build" subtitle="Pick something to place on the grid." infoTopic="build" onClose={onClose}>
      <div className="build-lock-toggle">
        <label>
          <input type="checkbox" checked={hideLocked} onChange={(e) => toggleHideLocked(e.target.checked)} />
          <span>Hide locked</span>
        </label>
        <em>{lockedCount === 0 ? 'Everything unlocked' : `${lockedCount} locked in research tree`}</em>
      </div>
      <div className="panel-section">
        <SectionLabel topic="workshop">Defence</SectionLabel>
        {snap.towerCostMult > 1.001 && (
          <p className="field-help tower-demand-note" role="note">
            Tower demand surcharge: <b>+{Math.round((snap.towerCostMult - 1) * 100)}%</b> on new turrets and defensive towers (each built tower adds 3%).
          </p>
        )}
        <div className="build-list">
          {visiblePresets.length === 0 && (
            <p className="panel-empty">No unlocked towers match the current filters. Turn off Hide locked or research more towers.</p>
          )}
          {visiblePresets.map((preset) => {
            const cost = Math.round(turretCost(preset.config) * snap.towerCostMult);
            const affordable = credits >= cost;
            const feature = weaponFeature(preset.config.weaponId);
            const featureStatus = lockOf(feature);
            const isLocked = locked(feature);
            return (
              <button
                key={preset.id}
                type="button"
                className={`build-item family-${preset.family} ${isLocked ? 'locked' : affordable ? '' : 'unaffordable'}`}
                onClick={() => (isLocked ? onOpenResearch(featureStatus?.stageId) : onPickTurret(preset.config))}
                title={isLocked ? lockTitle(feature) : affordable ? `Place ${preset.name} (${formatCredits(cost)})` : `Need ${formatCredits(cost - credits)} more`}
              >
                <span className="build-item-icon">
                  {isLocked ? <IconLock size={18} /> : <IconTurret size={20} />}
                </span>
                <span className="build-item-text">
                  <span className="build-item-title">
                    <b>{preset.name}</b>
                    <em>{isLocked ? 'Locked' : formatCredits(cost)}</em>
                  </span>
                  <span className="build-item-desc">{preset.description}</span>
                  <span className="build-item-tags">
                    {isLocked ? (
                      <BuildLockBadge status={featureStatus} />
                    ) : (
                      preset.tags.map((t) => (
                        <span className="mini-tag" key={t}>
                          {t}
                        </span>
                      ))
                    )}
                  </span>
                </span>
              </button>
            );
          })}

          <button type="button" className="build-item workshop" onClick={onOpenWorkshop}>
            <span className="build-item-icon violet">
              <IconTurret size={20} />
            </span>
            <span className="build-item-text">
              <span className="build-item-title">
                <b>Custom turret</b>
                <em>Turret Workshop</em>
              </span>
              <span className="build-item-desc">Combine a chassis, weapon and payload for a specialised role.</span>
            </span>
          </button>
        </div>
      </div>

      {snap.modTowers.length > 0 && (
        <div className="panel-section">
          <SectionLabel topic="workshop">Mod towers</SectionLabel>
          <p className="field-help">Community and custom towers registered through the content managers. Their definitions, stats, abilities and assets come from the installed mod packages.</p>
          <div className="build-list">
            {snap.modTowers.map((mt) => {
              const affordable = credits >= mt.cost;
              return (
                <button
                  key={mt.id}
                  type="button"
                  className={`build-item mod-tower family-${mt.family} origin-${mt.origin} ${affordable ? '' : 'unaffordable'}`}
                  onClick={() => onPickTurret(mt.config)}
                  title={affordable ? `Place ${mt.name} (${formatCredits(mt.cost)})` : `Need ${formatCredits(mt.cost - credits)} more`}
                >
                  <span className="build-item-icon violet">
                    <IconTurret size={20} />
                  </span>
                  <span className="build-item-text">
                    <span className="build-item-title">
                      <b>{mt.name}</b>
                      <em>{formatCredits(mt.cost)}</em>
                    </span>
                    <span className="build-item-desc">{mt.description || 'Registered mod tower.'}</span>
                    <span className="build-item-tags">
                      {mt.tags.map((t) => (
                        <span className="mini-tag" key={t}>
                          {t}
                        </span>
                      ))}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {visibleTraps.length > 0 && (
      <div className="panel-section">
        <SectionLabel topic="traps">Traps</SectionLabel>
        <p className="field-help">Traps can be placed on any open cell. Line narrow paths with them to catch the biggest columns of enemies.</p>
        <div className="build-list">
          {visibleTraps.map((trapId) => {
            const trap = TRAP_DEFS[trapId];
            const affordable = credits >= trap.cost;
            const feature = trapFeature(trapId);
            const featureStatus = lockOf(feature);
            const isLocked = locked(feature);
            return (
              <button
                key={trapId}
                type="button"
                className={`build-item trap trap-${trapId} ${isLocked ? 'locked' : affordable ? '' : 'unaffordable'}`}
                onClick={() => (isLocked ? onOpenResearch(featureStatus?.stageId) : onPickTrap(trapId))}
                title={isLocked ? lockTitle(feature) : affordable ? `Lay a ${trap.name} (${formatCredits(trap.cost)})` : `Need ${formatCredits(trap.cost - credits)} more`}
              >
                <span className="build-item-icon wind">
                  {isLocked ? <IconLock size={18} /> : <IconWall size={20} />}
                </span>
                <span className="build-item-text">
                  <span className="build-item-title">
                    <b>{trap.name}</b>
                    <em>{isLocked ? 'Locked' : formatCredits(trap.cost)}</em>
                  </span>
                  <span className="build-item-desc">{trap.description}</span>
                  <span className="build-item-tags">
                    {isLocked ? <BuildLockBadge status={featureStatus} /> : trap.tags.map((tag) => (
                      <span className="mini-tag" key={tag}>
                        {tag}
                      </span>
                    ))}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      )}

      {showMiner && (
      <div className="panel-section">
        <SectionLabel>Economy</SectionLabel>
        <p className="field-help">Passive income you have to defend: enemies within 5 grid squares of a miner divert to destroy it. Yield scales with the current wave.</p>
        <div className="build-list">
          {(() => {
            const feature = structureFeature('miner');
            const featureStatus = lockOf(feature);
            const isLocked = locked(feature);
            return (
              <button
                type="button"
                className={`build-item miner ${isLocked ? 'locked' : minerAffordable ? '' : 'unaffordable'}`}
                onClick={() => (isLocked ? onOpenResearch(featureStatus?.stageId) : onPickMiner())}
                title={isLocked ? lockTitle(feature) : minerAffordable ? `Place a Resource Miner (${formatCredits(MINER_COST)})` : `Need ${formatCredits(MINER_COST - credits)} more`}
              >
                <span className="build-item-icon amber" aria-hidden="true">{isLocked ? <IconLock size={18} /> : '⛏'}</span>
                <span className="build-item-text">
                  <span className="build-item-title">
                    <b>Resource Miner</b>
                    <em>{isLocked ? 'Locked' : formatCredits(MINER_COST)}</em>
                  </span>
                  <span className="build-item-desc">Built on a resource deposit. Extracts £2.0/s at level 0 (scaled by wave); upgrade and prestige to extract far more. Enemies within 5 cells target it.</span>
                  <span className="build-item-tags">
                    {isLocked ? (
                      <BuildLockBadge status={featureStatus} />
                    ) : (
                      <>
                        <span className="mini-tag">Passive income</span>
                        <span className="mini-tag">Prestige tiers</span>
                        <span className="mini-tag">Enemy target</span>
                      </>
                    )}
                  </span>
                </span>
              </button>
            );
          })()}
        </div>
      </div>
      )}

      {showTeleportSection && (
      <div className="panel-section">
        <SectionLabel>Teleport network</SectionLabel>
        <p className="field-help">Warp gates pull any ground vehicle that crosses the pad and drop it at a receiver. Gates are stackable up to {snap.teleporterMax}; each costs 1.5× the previous.</p>
        <div className="build-list">
          {showTeleporter && (() => {
            const feature = structureFeature('teleporter');
            const featureStatus = lockOf(feature);
            const isLocked = locked(feature);
            return (
              <button
                type="button"
                className={`build-item teleporter ${isLocked ? 'locked' : teleporterMaxed ? 'locked' : teleporterAffordable ? '' : 'unaffordable'}`}
                onClick={() => (isLocked ? onOpenResearch(featureStatus?.stageId) : onPickTeleporter())}
                disabled={!isLocked && teleporterMaxed}
                title={
                  isLocked
                    ? lockTitle(feature)
                    : teleporterMaxed
                      ? `Teleporter network limit reached (${snap.teleporterMax} gates max)`
                      : teleporterAffordable
                        ? `Place a Teleporter Gate (${formatCredits(snap.nextTeleporterCost)})`
                        : `Need ${formatCredits(snap.nextTeleporterCost - credits)} more`
                }
              >
                <span className="build-item-icon violet" aria-hidden="true">{isLocked ? <IconLock size={18} /> : '◈'}</span>
                <span className="build-item-text">
                  <span className="build-item-title">
                    <b>Teleporter Gate</b>
                    <em>{isLocked ? 'Locked' : teleporterMaxed ? `Max ${snap.teleporterMax}` : formatCredits(snap.nextTeleporterCost)}</em>
                  </span>
                  <span className="build-item-desc">Drivable warp pad. Any ground vehicle that travels over it is teleported to the gate's linked receiver. Select a gate to choose its receiver.</span>
                  <span className="build-item-tags">
                    {isLocked ? (
                      <BuildLockBadge status={featureStatus} />
                    ) : (
                      <>
                        <span className="mini-tag">{snap.teleporterCount}/{snap.teleporterMax} gates built</span>
                        <span className="mini-tag">+50% each</span>
                      </>
                    )}
                  </span>
                </span>
              </button>
            );
          })()}
          {showReceiver && (() => {
            const feature = structureFeature('receiver');
            const featureStatus = lockOf(feature);
            const isLocked = locked(feature);
            return (
              <button
                type="button"
                className={`build-item receiver ${isLocked ? 'locked' : receiverAffordable ? '' : 'unaffordable'}`}
                onClick={() => (isLocked ? onOpenResearch(featureStatus?.stageId) : onPickReceiver())}
                title={isLocked ? lockTitle(feature) : receiverAffordable ? `Place a Receiver (${formatCredits(snap.receiverCost)})` : `Need ${formatCredits(snap.receiverCost - credits)} more`}
              >
                <span className="build-item-icon amber" aria-hidden="true">{isLocked ? <IconLock size={18} /> : '◎'}</span>
                <span className="build-item-text">
                  <span className="build-item-title">
                    <b>Receiver</b>
                    <em>{isLocked ? 'Locked' : formatCredits(snap.receiverCost)}</em>
                  </span>
                  <span className="build-item-desc">Exit pad for the warp network. It must keep an open route to the base; vehicles emerge here and resume their assault. New unlinked gates attach automatically.</span>
                  <span className="build-item-tags">
                    {isLocked ? (
                      <BuildLockBadge status={featureStatus} />
                    ) : (
                      <>
                        <span className="mini-tag">{snap.receiverCount} built</span>
                        <span className="mini-tag">Base access required</span>
                      </>
                    )}
                  </span>
                </span>
              </button>
            );
          })()}
        </div>
      </div>
      )}

      {showSupportSection && (
      <div className="panel-section">
        <SectionLabel topic="aircraft">Support</SectionLabel>
        {showRunway && (() => {
          const feature = structureFeature('runway');
          const featureStatus = lockOf(feature);
          const isLocked = locked(feature);
          return (
            <button
              type="button"
              className={`build-item air runway ${isLocked ? 'locked' : runwayAffordable ? '' : 'unaffordable'}`}
              onClick={() => (isLocked ? onOpenResearch(featureStatus?.stageId) : onPickRunway())}
              title={isLocked ? lockTitle(feature) : runwayAffordable ? `Lay a Runway (${formatCredits(RUNWAY_COST)}) — launches 2 jets, stackable` : `Need ${formatCredits(RUNWAY_COST - credits)} more`}
            >
              <span className="build-item-icon amber">
                {isLocked ? <IconLock size={18} /> : <IconAirbase size={20} />}
              </span>
              <span className="build-item-text">
                <span className="build-item-title">
                  <b>Runway</b>
                  <em>{isLocked ? 'Locked' : formatCredits(RUNWAY_COST)}</em>
                </span>
                <span className="build-item-desc">4×2 airstrip. Launches 2 autonomous jets that patrol and engage ground or air targets. Stackable — build multiple runways for a larger airforce.</span>
                <span className="build-item-tags">
                  {isLocked ? (
                    <BuildLockBadge status={featureStatus} />
                  ) : (
                    <>
                      <span className="mini-tag">Aircraft support</span>
                      <span className="mini-tag">Stackable</span>
                    </>
                  )}
                </span>
              </span>
            </button>
          );
        })()}
        {snap.aircraftEnabled ? (
          snap.hasAirbase ? (
            <div className="build-item static done">
              <span className="build-item-icon amber">
                <IconAirbase size={20} />
              </span>
              <span className="build-item-text">
                <span className="build-item-title">
                  <b>Airbase</b>
                  <em>Operational</em>
                </span>
                <span className="build-item-desc">{snap.aircraftCount} of {snap.aircraftCapacity} interceptors airborne. Select the Airbase on the grid to build more.</span>
              </span>
            </div>
          ) : showAirbase ? (() => {
            const feature = structureFeature('airbase');
            const featureStatus = lockOf(feature);
            const isLocked = locked(feature);
            return (
              <button
                type="button"
                className={`build-item air ${isLocked ? 'locked' : airbaseAffordable ? '' : 'unaffordable'}`}
                onClick={() => (isLocked ? onOpenResearch(featureStatus?.stageId) : onPickAirbase())}
                title={isLocked ? lockTitle(feature) : airbaseAffordable ? `Place an Airbase (${formatCredits(AIRBASE_COST)})` : `Need ${formatCredits(AIRBASE_COST - credits)} more`}
              >
                <span className="build-item-icon amber">
                  {isLocked ? <IconLock size={18} /> : <IconAirbase size={20} />}
                </span>
                <span className="build-item-text">
                  <span className="build-item-title">
                    <b>Airbase</b>
                    <em>{isLocked ? 'Locked' : formatCredits(AIRBASE_COST)}</em>
                  </span>
                  <span className="build-item-desc">Launches autonomous interceptors that defend the installation. One per base.</span>
                  <span className="build-item-tags">
                    {isLocked ? <BuildLockBadge status={featureStatus} /> : <span className="mini-tag">Aircraft enabled</span>}
                  </span>
                </span>
              </button>
            );
          })() : null
        ) : (
          <div className="build-item static locked">
            <span className="build-item-icon">
              <IconLock size={18} />
            </span>
            <span className="build-item-text">
              <span className="build-item-title">
                <b>Aircraft</b>
                <em>Off</em>
              </span>
              <span className="build-item-desc">Optional system. Enable aircraft in Custom rules when starting a new game.</span>
            </span>
          </div>
        )}
      </div>
      )}

      {visibleDefenses.length > 0 && (
      <div className="panel-section">
        <SectionLabel>Engineering structures</SectionLabel>
        <p className="field-help">Non-projectile defences that shape the battlefield. Select one for interactive placement and range preview.</p>
        <div className="build-list engineering-list">
          {visibleDefenses.map((type) => {
            const def = DEFENSE_DEFS[type];
            const cost = Math.round(def.cost * snap.towerCostMult);
            const affordable = credits >= cost;
            const feature = defenseFeature(type);
            const featureStatus = lockOf(feature);
            const isLocked = locked(feature);
            return (
              <button
                key={type}
                type="button"
                className={`build-item engineering-item def-${type} ${isLocked ? 'locked' : affordable ? '' : 'unaffordable'}`}
                onClick={() => (isLocked ? onOpenResearch(featureStatus?.stageId) : onPickDefense(type))}
                title={isLocked ? lockTitle(feature) : affordable ? `Place ${def.name} (${formatCredits(cost)})` : `Need ${formatCredits(cost - credits)} more`}
              >
                <span className={`build-item-icon eng-${type}`} aria-hidden="true">{isLocked ? <IconLock size={18} /> : type === 'radiation' ? '☢' : type === 'blades' ? '✹' : type === 'push' ? '➤' : type === 'gate' ? 'ϟ' : '◉'}</span>
                <span className="build-item-text">
                  <span className="build-item-title">
                    <b>{def.name}</b>
                    <em>{isLocked ? 'Locked' : formatCredits(cost)}</em>
                  </span>
                  <span className="build-item-desc">{def.description}</span>
                  <span className="build-item-tags">
                    {isLocked ? (
                      <BuildLockBadge status={featureStatus} />
                    ) : (
                      <>
                        {def.tags.map((t) => <span className="mini-tag" key={t}>{t}</span>)}
                        {type === 'blackhole' && <span className="mini-tag warn-tag">Interference warning</span>}
                      </>
                    )}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      )}

      <div className="panel-section">
        <SectionLabel>Terrain engineering</SectionLabel>
        <p className="field-help">Place connected water or lava channels. Channels are impassable to normal routing and cannot seal the last route to the base. Push enemies into them to destroy them. <b>Select water or lava, then click an existing channel to remove it (no refund).</b></p>
        <div className="build-list terrain-list">
          {(Object.keys(TERRAIN_DEFS) as EngineeredTerrain[]).map((terrain) => {
            const def = TERRAIN_DEFS[terrain];
            const affordable = credits >= def.cost;
            const feature = terrainFeature(terrain);
            const featureStatus = lockOf(feature);
            const isLocked = locked(feature);
            return (
              <button
                key={terrain}
                type="button"
                className={`build-item terrain-item terrain-${terrain} ${isLocked ? 'locked' : affordable ? '' : 'unaffordable'}`}
                onClick={() => (isLocked ? onOpenResearch(featureStatus?.stageId) : onPickTerrain(terrain))}
                title={isLocked ? lockTitle(feature) : affordable ? `Place ${def.name} (${formatCredits(def.cost)} per cell)` : `Need ${formatCredits(def.cost - credits)} more`}
              >
                <span className={`build-item-icon terrain-swatch terrain-${terrain}`} aria-hidden="true" />
                <span className="build-item-text">
                  <span className="build-item-title">
                    <b>{def.name}</b>
                    <em>{isLocked ? 'Locked' : `${formatCredits(def.cost)} / cell`}</em>
                  </span>
                  <span className="build-item-desc">{def.description} Natural terrain — always unlocked.</span>
                  {isLocked && <BuildLockBadge status={featureStatus} />}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="panel-section">
        <SectionLabel topic="waves">Infrastructure</SectionLabel>
        <button
          type="button"
          className={`build-item explore ${snap.exploration.affordable ? '' : 'unaffordable'}`}
          onClick={onExplore}
          disabled={!snap.exploration.affordable}
          title={
            snap.exploration.affordable
              ? `Purchase the next survey ring for ${formatCredits(snap.exploration.cost)} — reveals territory in every direction`
              : `Need ${formatCredits(Math.max(0, snap.exploration.cost - snap.credits))} more to purchase the next survey ring`
          }
        >
          <span className="build-item-icon cyan">
            <IconSurvey size={20} />
          </span>
          <span className="build-item-text">
            <span className="build-item-title">
              <b>Explore surroundings</b>
              <em>{formatCredits(snap.exploration.cost)}</em>
            </span>
            <span className="build-item-desc">Purchase the next survey ring to reveal more territory in every direction. {snap.exploration.label} explored so far. Price rises with each ring.</span>
          </span>
        </button>
      </div>
    </PanelShell>
  );
}

// ---------------------------------------------------------------------------
// Base panel
// ---------------------------------------------------------------------------

interface BasePanelProps {
  snap: Snapshot;
  onClose: () => void;
  onRepairBase: () => void;
  onOpenCredits: () => void;
  onOpenMenu: () => void;
  onUpgradeMissileSilo: () => void;
  onUpgradeSam: () => void;
}

export function BasePanel({ snap, onClose, onRepairBase, onOpenCredits, onOpenMenu, onUpgradeMissileSilo, onUpgradeSam }: BasePanelProps) {
  const ratio = snap.baseMaxHp > 0 ? snap.baseHp / snap.baseMaxHp : 0;
  const canRepair = snap.repairBaseCost > 0 && snap.credits >= snap.repairBaseCost;
  return (
    <PanelShell kind="base" labelId="panel-base-title" title="Base" subtitle="Keep the command base standing." infoTopic="base" onClose={onClose}>
      <div className="base-health-card">
        <div className="base-health-top">
          <div>
            <span className="metric-label">Base health</span>
            <b className="metric-big">
              {formatNumber(Math.ceil(snap.baseHp))} <em>/ {formatNumber(snap.baseMaxHp)}</em>
            </b>
          </div>
          <button
            type="button"
            className="btn cyan small"
            onClick={onRepairBase}
            disabled={!canRepair}
            title={snap.repairBaseCost <= 0 ? 'The base is at full health' : !canRepair ? 'Not enough credits' : 'Restore the base to full health'}
          >
            {snap.repairBaseCost <= 0 ? 'Fully repaired' : `Repair · ${formatCredits(snap.repairBaseCost)}`}
          </button>
        </div>
        <MiniBar value={snap.baseHp} max={snap.baseMaxHp} tone={healthTone(ratio)} />
        <p className="field-help">Repairs restore the base to full health. If its health reaches zero, the mission ends.</p>
      </div>

      <div className="panel-section">
        <SectionLabel>Installation</SectionLabel>
        <div className="overview-grid">
          <div>
            <span>Credits</span>
            <b>{formatCredits(snap.credits)}</b>
          </div>
          <div>
            <span>Explored area</span>
            <b>{snap.exploration.span} × {snap.exploration.span}</b>
          </div>
          <div>
            <span>Turrets</span>
            <b>{snap.turretCount}</b>
          </div>
          <div>
            <span>Walls</span>
            <b>{snap.wallCount}</b>
          </div>
          {snap.aircraftEnabled && (
            <div>
              <span>Aircraft</span>
              <b>{snap.aircraftCount} <em>/ {snap.aircraftCapacity}</em></b>
            </div>
          )}
          <div>
            <span>Wave starting cost</span>
            <b>Free</b>
          </div>
        </div>
        <p className="field-help">
          Starting a wave is always free — there are no wave fees or upkeep charges. Buy survey rings from <b>Build → Explore surroundings</b> to expand territory. Manage upgrades from <b>Research</b>.
        </p>
      </div>

      {snap.missileCommand.enabled && (() => {
        const mc = snap.missileCommand;
        const siloMaxed = mc.siloUpgradeCost === null;
        const samMaxed = mc.samUpgradeCost === null;
        return (
          <div className="panel-section missile-command" aria-label="Missile command">
            <SectionLabel>Missile Command</SectionLabel>
            <p className="field-help">
              PvP and Team vs Team only. Missiles strike enemy <b>Resource Miners</b> — never bases. Enemy surface-to-air missiles intercept a salvo one-for-one; your missile gets through only when your silo level is <b>higher</b> than the defender’s SAM level, otherwise the defender wins the exchange.
            </p>
            <div className="missile-command-grid">
              <div className="missile-card">
                <div className="missile-card-head">
                  <b>Offensive Missile Silo</b>
                  <span>Lv {mc.siloLevel} / {mc.siloMaxLevel}</span>
                </div>
                <div className="stat-row three">
                  <div><span>Missiles ready</span><b>{mc.missiles} / {mc.missileCap}</b></div>
                  <div><span>Damage per hit</span><b>{formatNumber(mc.damagePerHit)}</b></div>
                  <div><span>Reload</span><b>{mc.siloLevel > 0 ? `${mc.missileRegenSeconds}s` : '—'}</b></div>
                </div>
                {siloMaxed ? (
                  <p className="field-help">Maximum silo level reached.</p>
                ) : (
                  <button
                    type="button"
                    className="btn secondary small full"
                    disabled={snap.credits < (mc.siloUpgradeCost ?? Infinity)}
                    title={snap.credits < (mc.siloUpgradeCost ?? Infinity) ? `Need ${formatCredits((mc.siloUpgradeCost ?? 0) - snap.credits)} more` : mc.siloLevel === 0 ? 'Build a missile silo to launch strikes at enemy miners' : 'Upgrade silo level, refilling missiles'}
                    onClick={onUpgradeMissileSilo}
                  >
                    {mc.siloLevel === 0 ? `Build silo · ${formatCredits(mc.siloUpgradeCost ?? 0)}` : `Upgrade silo Lv ${mc.siloLevel + 1} · ${formatCredits(mc.siloUpgradeCost ?? 0)}`}
                  </button>
                )}
              </div>
              <div className="missile-card">
                <div className="missile-card-head">
                  <b>Surface-to-Air Missiles</b>
                  <span>Lv {mc.samLevel} / {mc.samMaxLevel}</span>
                </div>
                <div className="stat-row three">
                  <div><span>Interceptors ready</span><b>{mc.interceptors} / {mc.interceptorCap}</b></div>
                  <div><span>Team SAM level</span><b>{mc.samLevel}</b></div>
                  <div><span>Reload</span><b>{mc.samLevel > 0 ? `${mc.samRegenSeconds}s` : '—'}</b></div>
                </div>
                {samMaxed ? (
                  <p className="field-help">Maximum SAM level reached.</p>
                ) : (
                  <button
                    type="button"
                    className="btn secondary small full"
                    disabled={snap.credits < (mc.samUpgradeCost ?? Infinity)}
                    title={snap.credits < (mc.samUpgradeCost ?? Infinity) ? `Need ${formatCredits((mc.samUpgradeCost ?? 0) - snap.credits)} more` : mc.samLevel === 0 ? 'Build surface-to-air missiles to intercept attacks on your team’s miners' : 'Upgrade SAM level, refilling interceptors'}
                    onClick={onUpgradeSam}
                  >
                    {mc.samLevel === 0 ? `Build SAM · ${formatCredits(mc.samUpgradeCost ?? 0)}` : `Upgrade SAM Lv ${mc.samLevel + 1} · ${formatCredits(mc.samUpgradeCost ?? 0)}`}
                  </button>
                )}
              </div>
            </div>
            <p className="field-help">
              Interceptors are shared by your team in Team vs Team. Select an enemy Resource Miner on the battlefield to launch a salvo at it.
            </p>
          </div>
        );
      })()}

      <div className="panel-actions">
        <button type="button" className="btn secondary small" onClick={onOpenCredits}>
          View credits
        </button>
        <button type="button" className="btn ghost small" onClick={onOpenMenu}>
          Command menu
        </button>
      </div>
    </PanelShell>
  );
}

// ---------------------------------------------------------------------------
// Credits panel
// ---------------------------------------------------------------------------

export function CreditsPanel({ snap, onClose }: { snap: Snapshot; onClose: () => void }) {
  const otherEarned = Math.max(0, snap.stats.creditsEarned - snap.stats.killCredits);
  return (
    <PanelShell kind="credits" labelId="panel-credits-title" title="Credits" subtitle="Your primary resource." infoTopic="waves" onClose={onClose}>
      <div className="credits-hero">
        <span className="credit-badge">£</span>
        <div>
          <b>{formatCredits(snap.credits)}</b>
          <em>available now</em>
        </div>
      </div>
      <p className="field-help">
        Destroy enemies to earn bounties — tougher models pay more. Clearing a wave pays a bonus. Starting a wave is always free: there are no wave fees and no upkeep charges. Credits pay only for construction, upgrades and repairs.
      </p>
      <dl className="ledger">
        <div>
          <dt>Starting credits</dt>
          <dd>{formatCredits(snap.startingCredits)}</dd>
        </div>
        <div>
          <dt>Enemy bounties</dt>
          <dd className="positive">+{formatCredits(snap.stats.killCredits)}</dd>
        </div>
        <div>
          <dt>Wave bonuses &amp; refunds</dt>
          <dd className="positive">+{formatCredits(otherEarned)}</dd>
        </div>
        <div>
          <dt>Spent on construction &amp; upgrades</dt>
          <dd className="negative">−{formatCredits(snap.stats.creditsSpent)}</dd>
        </div>
      </dl>
      <div className="ledger-next single">
        <div>
          <span>Next wave clear bonus</span>
          <b className="positive">+{formatCredits(waveBonus(snap.wave))}</b>
        </div>
      </div>
      <p className="field-help">Wave start cost: <b>£0</b>. Wave upkeep: <b>£0</b>.</p>
    </PanelShell>
  );
}

// ---------------------------------------------------------------------------
// Wave panel
// ---------------------------------------------------------------------------

interface WavePanelProps {
  snap: Snapshot;
  onClose: () => void;
  onStartWave: () => void;
}

export function WavePanel({ snap, onClose, onStartWave }: WavePanelProps) {
  const endless = snap.totalWaves === 0;
  const bonus = waveBonus(snap.wave);
  const bossEntries = snap.preview.entries.filter((e) => Boolean(ENEMIES[e.type]?.boss));
  const bossTotal = bossEntries.reduce((sum, e) => sum + e.count, 0);
  const bossLabel = bossEntries.map((e) => `${e.count}× ${e.name}`).join(', ');
  const milestone = bossTotal > 1;
  const intel = enemyIntelligence(snap.wave);
  const placementHints = [
    { id: 'terrain', label: 'Hazards', value: 'Connected placement', detail: 'Water and lava must attach to a matching natural pool — up, down, left, right or diagonal.' },
    { id: 'spring', label: 'Spring Trap', value: 'Choose N/E/S/W sides', detail: '40% launch chance per vehicle, guaranteed by the 5th crossing. Aim into hazards or away from your base.' },
    { id: 'barricade', label: 'Enemy Barricade', value: 'Air or missile only', detail: 'Enemy cover blocks LOS and Black Hole pulls. Clear it with Runway jets / interceptors or Rocket Battery / Plasma Mortar.' },
    { id: 'mutations', label: 'Mutation Glows', value: 'Counter the glow', detail: 'Every 10 waves adds a guaranteed enemy immunity glow, up to 5. Check tower counterpart glows in the Tower Guide.' },
    { id: 'bosses', label: 'Milestone waves', value: 'Every 25 waves', detail: 'Multiple high-end bosses arrive together: Colossus, Glacier Warden, Dune Tyrant and Skybreaker Carrier.' },
    { id: 'intelligence', label: 'Enemy intelligence', value: 'Scales with wave', detail: 'Higher waves adapt more often, overtake and use cover sooner, reload rockets faster and deploy barricades more frequently.' },
  ];
  return (
    <PanelShell
      kind="wave"
      labelId="panel-wave-title"
      title={`Wave ${snap.wave}`}
      subtitle={endless ? 'Endless campaign' : `Wave ${snap.wave} of ${snap.totalWaves}`}
      infoTopic="waves"
      onClose={onClose}
    >
      <details className="wave-tips">
        <summary>Quick tips — placement &amp; enemy counterplay</summary>
        <ul>
          {placementHints.map((hint) => (
            <li key={hint.id}><b>{hint.label}:</b> {hint.value} — {hint.detail}</li>
          ))}
        </ul>
      </details>
      <div className={`wave-status-line ${snap.waveActive ? 'active' : ''}`}>
        <span className="status-dot" aria-hidden="true" />
        <b>{snap.waveActive ? 'In progress' : 'Waiting to launch'}</b>
        {snap.preview.boss && <span className="boss-tag">{milestone ? `High-end assault · ${bossTotal} bosses` : 'Boss wave'}</span>}
      </div>
      <div className="intel-line" title={intel.summary}>
        <b>Enemy intelligence · Tier {intel.tier} {intel.label}</b>
        <span>{intel.summary}</span>
        <em>{intelligenceSummaryText(intel)}</em>
      </div>
      {snap.waveActive ? (
        <p className="field-help">
          {snap.waveRemaining} {snap.waveRemaining === 1 ? 'enemy remains' : 'enemies remain'}. The next wave begins once the field is clear. Clearing it pays a bonus.
        </p>
      ) : (
        <p className="field-help">
          {milestone
            ? `Milestone assault: ${bossLabel} lead this wave. Multiple high-end enemies arrive together — strip shields and use Focus Target.`
            : snap.preview.boss
              ? 'A Siege Colossus leads this assault. Select its components and use Focus Target to strip its systems.'
              : snap.preview.entries.some((e) => ENEMIES[e.type]?.boss)
                ? `${bossLabel} join this assault. Focus their components to survive.`
                : 'Launch when your defences are ready. Enemies emerge beyond the explored frontier in every direction and choose their own routes.'}
        </p>
      )}
      <div className="panel-section">
        <h3 className="section-label">{snap.waveActive ? 'Current wave' : 'Next wave'}</h3>
        <div className="roster-list">
          {snap.preview.entries.map((e) => (
            <div className={`roster-row ${ENEMIES[e.type]?.boss ? 'boss' : ''}`} key={e.type}>
              <span className="roster-count">{e.count}×</span>
              <span className="roster-name">{e.name}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="ledger-next single">
        <div>
          <span>Wave clear bonus</span>
          <b className="positive">+{formatCredits(bonus)}</b>
        </div>
      </div>
      {!snap.waveActive && (
        <button type="button" className="btn primary full" onClick={onStartWave} disabled={snap.status !== 'playing'}>
          <IconPlay size={16} /> Start wave {snap.wave}
        </button>
      )}
    </PanelShell>
  );
}

// ---------------------------------------------------------------------------
// Settings panel
// ---------------------------------------------------------------------------

interface SettingsPanelProps {
  snap: Snapshot;
  tutorialEnabled: boolean;
  onToggleTutorial: (enabled: boolean) => void;
  onToggleSound: () => void;
  onToggleDamageNumbers: () => void;
  onOpenGuide: () => void;
  onClose: () => void;
  onOpenMenu: () => void;
  onSave: () => void;
}

const TOUCH_MANUAL_KEYS = new Set(['Click / tap', 'Drag', 'Wheel / pinch']);

const MANUAL_ROWS: [string, string][] = [
  ['Click / tap', 'Select an enemy, structure, deposit or obstacle, or place a structure'],
  ['Drag', 'Pan the battlefield'],
  ['Wheel / pinch', 'Zoom in and out'],
  ['B', 'Open or close Build'],
  ['Q', 'Walls — click or drag to place'],
  ['R', 'Open or close Research'],
  ['C', 'Open or close Base'],
  ['E', 'Open the Turret Workshop'],
  ['F', 'Focus Target on the selected enemy'],
  ['X', 'Cancel the global focus order'],
  ['Space', 'Pause or resume'],
  ['Enter', 'Start the next wave'],
  ['Esc / right-click', 'Cancel placement or close a panel'],
];

export function SettingsPanel({ snap, tutorialEnabled, onToggleTutorial, onToggleSound, onToggleDamageNumbers, onOpenGuide, onClose, onOpenMenu, onSave }: SettingsPanelProps) {
  return (
    <PanelShell kind="settings" labelId="panel-settings-title" title="Settings" infoTopic="getting-started" onClose={onClose}>
      <div className="panel-section">
        <h3 className="section-label">Preferences</h3>
        <div className="setting-row">
          <div className="setting-copy">
            <b>Sound</b>
            <span>Weapon fire, impacts, alarms and interface cues.</span>
          </div>
          <div className="setting-control">
            {snap.audioEnabled ? <IconSoundOn size={16} /> : <IconSoundOff size={16} />}
            <button type="button" role="switch" aria-checked={snap.audioEnabled} aria-label="Sound" className={`switch ${snap.audioEnabled ? 'on' : ''}`} onClick={onToggleSound}>
              <span />
            </button>
          </div>
        </div>
        <div className="setting-row">
          <div className="setting-copy">
            <b>Damage numbers</b>
            <span>Floating numbers over enemies hit by your turrets.</span>
          </div>
          <div className="setting-control">
            <button
              type="button"
              role="switch"
              aria-checked={snap.damageNumbersEnabled}
              aria-label="Damage numbers"
              className={`switch ${snap.damageNumbersEnabled ? 'on' : ''}`}
              onClick={onToggleDamageNumbers}
            >
              <span />
            </button>
          </div>
        </div>
        <div className="setting-row">
          <div className="setting-copy">
            <b>Tutorial tips</b>
            <span>Short contextual hints for new players. Completed tips stay remembered.</span>
          </div>
          <div className="setting-control">
            <button type="button" role="switch" aria-checked={tutorialEnabled} aria-label="Tutorial tips" className={`switch ${tutorialEnabled ? 'on' : ''}`} onClick={() => onToggleTutorial(!tutorialEnabled)}>
              <span />
            </button>
          </div>
        </div>
      </div>

      <div className="panel-section">
        <h3 className="section-label">Field manual</h3>
        <div className="manual-list">
          {MANUAL_ROWS.map(([keys, text]) => (
            <div className={`manual-row ${TOUCH_MANUAL_KEYS.has(keys) ? 'touch-row' : 'key-row'}`} key={keys}>
              <kbd>{keys}</kbd>
              <span>{text}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="panel-section">
        <h3 className="section-label">This game</h3>
        <div className="setting-actions">
          <button type="button" className="btn secondary" onClick={onOpenGuide}>
            <IconInfo size={16} /> Field guide
          </button>
          <button type="button" className="btn secondary" onClick={onSave} disabled={snap.deploy.active}>
            <IconSave size={16} /> Save game
          </button>
          <button type="button" className="btn ghost" onClick={onOpenMenu}>
            <IconSettings size={16} /> Command menu
          </button>
        </div>
        <p className="field-help">
          {snap.rules.presetName} · Wave {snap.wave}
          {snap.totalWaves > 0 ? ` of ${snap.totalWaves}` : ' · Endless'}. Saves stay on this device. Autosave runs after each cleared wave.
        </p>
      </div>
    </PanelShell>
  );
}
