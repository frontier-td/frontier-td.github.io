import type { Policy, TurretConfig } from '../../sim/types';
import { FRAMES, MODIFIERS, POLICY_OPTIONS, WEAPONS } from '../../sim/content';
import type { Snapshot, SummaryInfo } from '../../session';
import { formatCredits, formatDuration, formatNumber, formatPercent } from '../../engine/format';
import { IconClose, IconCrosshair, IconLock, IconPlay, IconSave, IconSkull, IconSoundOff, IconSoundOn, IconTurret } from '../common/icons';

// ---------------------------------------------------------------------------
// Turret Workshop (advanced modular configuration)
// ---------------------------------------------------------------------------

interface TowerCreatorProps {
  snap: Snapshot;
  onClose: () => void;
  onDraft: (patch: Partial<TurretConfig>) => void;
  onConfirm: () => void;
}

const FRAME_IDS = Object.keys(FRAMES) as (keyof typeof FRAMES)[];
const WEAPON_IDS = Object.keys(WEAPONS) as (keyof typeof WEAPONS)[];
const MODIFIER_IDS = Object.keys(MODIFIERS) as (keyof typeof MODIFIERS)[];

export function TowerCreatorModal({ snap, onClose, onDraft, onConfirm }: TowerCreatorProps) {
  const draft = snap.towerDraft;
  const stats = snap.towerDraftStats;
  const cost = snap.towerDraftCost;
  const frame = FRAMES[draft.frameId];
  const weapon = WEAPONS[draft.weaponId];
  const modifier = MODIFIERS[draft.modifierId];
  const affordable = snap.credits >= cost;
  const weaponLockStatus = (id: string) => snap.features?.[`weapon:${id}`];
  const weaponLocked = (id: string) => {
    const status = weaponLockStatus(id);
    return Boolean(status && !status.unlocked);
  };
  const canDeploy = affordable && snap.status === 'playing' && !weaponLocked(draft.weaponId);
  // Hide air-capable weapons while the aircraft system is off; only ground weapons are offered.
  const visibleWeaponIds = WEAPON_IDS.filter((id) => snap.aircraftEnabled || !WEAPONS[id].airSpecialist);

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal tower-modal panel-frame" role="dialog" aria-modal="true" aria-labelledby="tower-modal-title">
        <header className="modal-head">
          <div>
            <p className="overline">Advanced configuration</p>
            <h2 id="tower-modal-title">Turret Workshop</h2>
            <p className="modal-sub">Design a specialised turret from a chassis, weapon system and payload, then place it on any valid grid cell.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close Turret Workshop">
            <IconClose size={19} />
          </button>
        </header>

        <div className="tower-body">
          <div className="tower-columns">
            <section className="component-col" aria-label="Chassis">
              <div className="col-head">
                <span className="step-num">1</span>
                <h3>Chassis</h3>
              </div>
              <div className="option-list">
                {FRAME_IDS.map((id) => {
                  const f = FRAMES[id];
                  const active = draft.frameId === id;
                  return (
                    <button key={id} type="button" className={`option-card ${active ? 'active' : ''}`} aria-pressed={active} onClick={() => onDraft({ frameId: id })}>
                      <span className="option-top">
                        <b>{f.name}</b>
                        <em>{formatCredits(f.cost)}</em>
                      </span>
                      <span className="option-meta">Damage ×{f.damageMult.toFixed(2)} · Fire rate ×{f.rateMult.toFixed(2)} · Range ×{f.rangeMult.toFixed(2)} · {f.hp} HP</span>
                      <span className="option-desc">{f.description}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="component-col" aria-label="Weapon system">
              <div className="col-head">
                <span className="step-num">2</span>
                <h3>Weapon</h3>
              </div>
              <div className="option-list">
                {visibleWeaponIds.map((id) => {
                  const w = WEAPONS[id];
                  const active = draft.weaponId === id;
                  const lockStatus = weaponLockStatus(id);
                  const locked = weaponLocked(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`option-card weapon-${w.family} ${active ? 'active' : ''} ${locked ? 'locked' : ''}`}
                      aria-pressed={active}
                      disabled={locked}
                      title={locked ? `Locked — research ${lockStatus?.stageName ?? w.name} in Research${lockStatus ? ` (${formatCredits(lockStatus.creditCost)})` : ''}` : undefined}
                      onClick={() => onDraft({ weaponId: id })}
                    >
                      <span className="option-top">
                        <b>{w.name}</b>
                        <em>{locked ? 'Locked' : formatCredits(w.cost)}</em>
                      </span>
                      {locked && <span className="mini-tag locked-tag"><IconLock size={10} aria-hidden="true" /> Research {lockStatus?.stageName ?? w.name} to unlock</span>}
                      <span className="option-meta">
                        <span className={`tag tag-${w.family}`}>{w.family}</span> {w.techBand} · Damage {w.damage} · Rate {w.fireRate}/s · Range {w.range}
                        {w.splash > 0 ? ` · Blast ${w.splash}` : ''}
                      </span>
                      <span className="option-tags">
                        {w.canHitAir ? <span className="mini-tag good">Anti-air</span> : <span className="mini-tag warn">Ground only</span>}
                        {!w.requiresLos && <span className="mini-tag">Arcs over walls</span>}
                        {w.armorPen >= 0.3 && <span className="mini-tag">Armour pierce {Math.round(w.armorPen * 100)}%</span>}
                        {w.innateModifier && <span className="mini-tag good">Built-in {MODIFIERS[w.innateModifier].name.toLowerCase()}</span>}
                      </span>
                      <span className="option-desc">{w.description}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="component-col" aria-label="Payload and targeting">
              <div className="col-head">
                <span className="step-num">3</span>
                <h3>Payload &amp; targeting</h3>
              </div>
              <div className="option-list">
                {MODIFIER_IDS.map((id) => {
                  const m = MODIFIERS[id];
                  const active = draft.modifierId === id;
                  return (
                    <button key={id} type="button" className={`option-card mod-${id} ${active ? 'active' : ''}`} aria-pressed={active} onClick={() => onDraft({ modifierId: id })}>
                      <span className="option-top">
                        <b>{m.name}</b>
                        <em>{m.cost === 0 ? 'Included' : formatCredits(m.cost)}</em>
                      </span>
                      <span className="option-desc">{m.description}</span>
                    </button>
                  );
                })}
                <div className="field compact policy-field">
                  <label htmlFor="draft-policy">Default targeting</label>
                  <select id="draft-policy" value={draft.policy} onChange={(e) => onDraft({ policy: e.target.value as Policy })}>
                    {POLICY_OPTIONS.map((p) => (
                      <option key={p.id} value={p.id}>{p.name} — {p.description}</option>
                    ))}
                  </select>
                </div>
              </div>
            </section>
          </div>

          <section className="tower-preview" aria-label="Turret preview">
            <div className="preview-head">
              <div>
                <p className="overline">Loadout</p>
                <h3>{weapon.name} <span>on {frame.name}</span></h3>
              </div>
              <div className="preview-cost">
                <span>Total cost</span>
                <b className={affordable ? '' : 'short'}>{formatCredits(cost)}</b>
                <em>No running costs</em>
              </div>
            </div>
            <div className="stat-row four preview-stats">
              <div><span>Damage</span><b>{stats.damage.toFixed(1)}</b></div>
              <div><span>Fire rate</span><b>{stats.fireRate.toFixed(2)} <em>/s</em></b></div>
              <div><span>Sustained DPS</span><b className="accent">{stats.dps.toFixed(1)}</b></div>
              <div><span>Range</span><b>{stats.range.toFixed(1)} <em>cells</em></b></div>
              <div><span>Armour penetration</span><b>{formatPercent(stats.armorPen)}</b></div>
              <div><span>Critical hit</span><b>{formatPercent(stats.critChance)} <em>×{stats.critMult.toFixed(1)}</em></b></div>
              {stats.splash > 0 && <div><span>Blast radius</span><b>{stats.splash.toFixed(1)} <em>cells</em></b></div>}
              <div><span>Anti-air</span><b className={stats.canHitAir ? 'on' : 'off'}>{stats.canHitAir ? 'Capable' : 'Ground only'}</b></div>
            </div>
            <p className="preview-desc"><b>{weapon.name}:</b> {weapon.description} <b>{modifier.name}:</b> {modifier.description}</p>
          </section>
        </div>

        <footer className="modal-foot">
          <p className="modal-note">
            {!affordable ? (
              <span className="warn-text">You need {formatCredits(cost - snap.credits)} more credits for this loadout.</span>
            ) : (
              'Placed turrets can then be upgraded individually. Starting waves is always free — no wave fees or upkeep charges.'
            )}
          </p>
          <div className="btn-row">
            <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
            <button type="button" className="btn primary" onClick={onConfirm} disabled={!canDeploy}>
              <IconTurret size={16} /> Place turret · {formatCredits(cost)}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Pause / command menu
// ---------------------------------------------------------------------------

interface PauseMenuProps {
  snap: Snapshot;
  onResume: () => void;
  onSave: () => void;
  onToggleAudio: () => void;
  onQuit: () => void;
  onOpenMods: () => void;
  onOpenStudio: () => void;
}

export function PauseMenu({ snap, onResume, onSave, onToggleAudio, onQuit, onOpenMods, onOpenStudio }: PauseMenuProps) {
  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onResume()}>
      <div className="modal pause-modal panel-frame" role="dialog" aria-modal="true" aria-labelledby="pause-modal-title">
        <header className="modal-head">
          <div>
            <p className="overline">Simulation paused</p>
            <h2 id="pause-modal-title">Command Menu</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onResume} aria-label="Close menu and resume">
            <IconClose size={19} />
          </button>
        </header>

        <div className="pause-summary">
          <div><span>Difficulty</span><b>{snap.rules.presetName}</b></div>
          <div><span>Wave</span><b>{snap.wave}{snap.totalWaves > 0 ? ` / ${snap.totalWaves}` : ' · Endless'}</b></div>
          <div><span>Credits</span><b className="credit">{formatCredits(snap.credits)}</b></div>
          <div><span>Base health</span><b>{formatNumber(Math.ceil(snap.baseHp))} / {formatNumber(snap.baseMaxHp)}</b></div>
          <div><span>Aircraft</span><b>{snap.rules.aircraftEnabled ? `Enabled · ${snap.aircraftCount} airborne` : 'Off (opt-in)'}</b></div>
          <div><span>Wave start cost</span><b>Free</b></div>
        </div>

        <div className="pause-actions">
          <button type="button" className="btn primary" onClick={onResume} autoFocus>
            <IconPlay size={16} /> Resume
          </button>
          <button type="button" className="btn secondary" onClick={onSave}>
            <IconSave size={16} /> Save game
          </button>
          <button type="button" className="btn ghost" onClick={onToggleAudio}>
            {snap.audioEnabled ? <IconSoundOn size={16} /> : <IconSoundOff size={16} />} Sound: {snap.audioEnabled ? 'On' : 'Off'}
          </button>
          <button type="button" className="btn ghost" onClick={onQuit}>
            Save &amp; quit to menu
          </button>
          <button type="button" className="btn ghost" onClick={onOpenMods}>
            Mod Manager
          </button>
          <button type="button" className="btn ghost" onClick={onOpenStudio}>
            Mod Studio
          </button>
        </div>

        <div className="pause-controls">
          <h3>Field manual</h3>
          <div className="controls-grid">
            <span className="touch-row"><kbd>Click / tap</kbd> Select or place</span>
            <span className="touch-row"><kbd>Drag</kbd> Pan the battlefield</span>
            <span className="touch-row"><kbd>Wheel / pinch</kbd> Zoom</span>
            <span className="key-row"><kbd>B</kbd> Build</span>
            <span className="key-row"><kbd>Q</kbd> Walls</span>
            <span className="key-row"><kbd>R</kbd> Research</span>
            <span className="key-row"><kbd>C</kbd> Base</span>
            <span className="key-row"><kbd>E</kbd> Turret Workshop</span>
            <span className="key-row"><kbd>F</kbd> Focus Target</span>
            <span className="key-row"><kbd>X</kbd> Cancel focus order</span>
            <span className="key-row"><kbd>Space</kbd> Pause or resume</span>
            <span className="key-row"><kbd>Enter</kbd> Start next wave</span>
            <span className="key-row"><kbd>WASD</kbd> Pan camera</span>
            <span className="key-row"><kbd>Esc</kbd> Cancel or close</span>
            <span className="key-row"><kbd>Right-click</kbd> Cancel or deselect</span>
          </div>
          <p className="panel-note">
            The simulation pauses while this menu is open. Starting or advancing a wave never costs credits, and there are no upkeep charges. Saves are stored locally on this device; the game autosaves after every cleared wave.
          </p>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Victory / defeat summary
// ---------------------------------------------------------------------------

interface SummaryProps {
  summary: SummaryInfo;
  onRestart: () => void;
  onExit: () => void;
  /** Multiplayer summary: rematch/return-to-lobby are host-permission actions. */
  multiplayer?: boolean;
  canRematch?: boolean;
  canReturnToLobby?: boolean;
  onReturnToLobby?: () => void;
}

const ENEMY_LABELS: Record<string, string> = {
  scout: 'Jackal Scout',
  swarm: 'Mite Drone',
  tank: 'Bulwark Tank',
  siege: 'Manticore Siege',
  saboteur: 'Null Saboteur',
  bomber: 'Vulture Bomber',
  colossus: 'Siege Colossus',
  frost_warden: 'Glacier Warden',
  dune_tyrant: 'Dune Tyrant',
  skybreaker: 'Skybreaker Carrier',
};

export function SummaryModal({ summary, onRestart, onExit, multiplayer = false, canRematch = true, canReturnToLobby = false, onReturnToLobby }: SummaryProps) {
  const st = summary.stats;
  const victory = summary.victory;
  const sources = Object.entries(st.damageBySource)
    .filter(([, v]) => v > 0.5)
    .sort((a, b) => b[1] - a[1]);
  const maxSource = sources.length > 0 ? sources[0][1] : 1;
  const kills = Object.entries(st.killsByType).sort((a, b) => b[1] - a[1]);
  const reached = st.enemiesReachedBase;
  const diagnosis: string[] = [];
  if (victory) {
    diagnosis.push(`The installation held for ${summary.totalWaves} waves. The base finished with ${formatNumber(summary.baseHp)} health.`);
  } else {
    diagnosis.push(`The base fell on wave ${summary.wavesCleared + 1}. ${formatNumber(reached)} ${reached === 1 ? 'enemy' : 'enemies'} reached the base and dealt ${formatNumber(st.baseDamageTaken)} total damage.`);
  }
  if (st.wallsLost > 0) {
    diagnosis.push(`${st.wallsLost} ${st.wallsLost === 1 ? 'wall was' : 'walls were'} breached — ${st.wallsLostToSaboteur} by Null Saboteurs and ${st.wallsLostToAircraft} by aircraft. Extra wall layers or focused fire on breachers would preserve the maze.`);
  } else if (st.wallsBuilt > 0) {
    diagnosis.push(`${st.wallsBuilt} wall ${st.wallsBuilt === 1 ? 'segment was' : 'segments were'} built and none were breached. The maze held.`);
  }
  if (sources.length > 0) {
    diagnosis.push(`${sources[0][0]} delivered the most damage (${formatNumber(sources[0][1])}).`);
  }
  if (st.componentKills > 0) {
    diagnosis.push(`${st.componentKills} boss ${st.componentKills === 1 ? 'component was' : 'components were'} destroyed with Focus Target.`);
  } else if (kills.some(([t]) => t === 'colossus')) {
    diagnosis.push('Siege Colossi were destroyed, but no components were stripped first.');
  }

  return (
    <div className="modal-overlay summary-overlay">
      <div className={`modal summary-modal panel-frame ${victory ? 'victory' : 'defeat'}`} role="dialog" aria-modal="true" aria-labelledby="summary-title">
        <header className={`summary-head ${victory ? 'victory' : 'defeat'}`}>
          <div className="summary-emblem" aria-hidden="true">
            {victory ? <IconCrosshair size={32} /> : <IconSkull size={32} />}
          </div>
          <div>
            <p className="overline">Mission report · {summary.rules.presetName}</p>
            <h2 id="summary-title">{victory ? 'Installation Held' : 'Base Lost'}</h2>
            <p className="summary-sub">
              {victory
                ? summary.totalWaves > 0
                  ? `All ${summary.totalWaves} assault waves repelled. The frontier is secure — for now.`
                  : 'Assault waves repelled. The frontier endures.'
                : `The command base was destroyed on wave ${summary.wavesCleared + 1}. Review the engagement data and try again.`}
            </p>
          </div>
        </header>

        <div className="summary-body">
          <div className="summary-stats">
            <div><span>Waves cleared</span><b>{st.wavesCleared}</b></div>
            <div><span>Enemies destroyed</span><b>{formatNumber(st.kills)}</b></div>
            <div><span>Bounty credits</span><b className="credit">{formatCredits(st.killCredits)}</b></div>
            <div><span>Total credits earned</span><b className="credit">{formatCredits(st.creditsEarned)}</b></div>
            <div><span>Base health left</span><b>{formatNumber(summary.baseHp)} / {formatNumber(summary.rules.baseHealth)}</b></div>
            <div><span>Base damage taken</span><b>{formatNumber(st.baseDamageTaken)}</b></div>
            <div><span>Enemies reached base</span><b>{formatNumber(st.enemiesReachedBase)}</b></div>
            <div><span>Walls built / breached</span><b>{st.wallsBuilt} / {st.wallsLost}</b></div>
            <div><span>Walls lost to saboteurs</span><b>{st.wallsLostToSaboteur}</b></div>
            <div><span>Walls lost to aircraft</span><b>{st.wallsLostToAircraft}</b></div>
            <div><span>Boss components destroyed</span><b>{st.componentKills}</b></div>
            <div><span>Mission time</span><b>{formatDuration(st.timePlayed)}</b></div>
          </div>

          <div className="summary-cols">
            <section className="summary-card" aria-label="Damage by weapon system">
              <h3>Damage by source</h3>
              {sources.length === 0 ? (
                <p className="panel-empty">No damage was recorded.</p>
              ) : (
                <div className="source-list">
                  {sources.slice(0, 8).map(([name, value]) => (
                    <div className="source-row" key={name}>
                      <span className="source-name">{name}</span>
                      <span className="source-bar"><i style={{ width: `${Math.max(4, (value / maxSource) * 100)}%` }} /></span>
                      <b>{formatNumber(value)}</b>
                    </div>
                  ))}
                </div>
              )}
              {kills.length > 0 && (
                <p className="kill-list">
                  <b>Kills:</b> {kills.map(([type, count]) => `${ENEMY_LABELS[type] ?? type} ×${count}`).join(' · ')}
                </p>
              )}
            </section>

            <section className="summary-card diagnosis" aria-label="Engagement analysis">
              <h3>What happened</h3>
              <ul>
                {diagnosis.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <p className="panel-note">
                Tip: {victory
                  ? 'Try a harder difficulty, enable aircraft in Custom rules, or push an endless run.'
                  : 'Walls shape the fight. Add depth behind the first line, layer kill zones for Saboteurs, and use Focus Target on siege units and boss components.'}
              </p>
            </section>
          </div>

          {summary.waveHistory.length > 0 && (
            <section className="summary-card history" aria-label="Wave history">
              <h3>Wave log</h3>
              <div className="history-scroll">
                <table>
                  <thead>
                    <tr><th>Wave</th><th>Time</th><th>Kills</th><th>Base damage</th><th>Credits</th></tr>
                  </thead>
                  <tbody>
                    {summary.waveHistory.map((w) => (
                      <tr key={w.wave}>
                        <td>{w.wave}</td>
                        <td>{w.duration.toFixed(1)}s</td>
                        <td>{w.kills}</td>
                        <td>{Math.round(w.baseDamage)}</td>
                        <td className="credit">{formatCredits(w.creditsEarned)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>

        <footer className="modal-foot summary-foot">
          <p className="modal-note">
            {multiplayer
              ? canRematch || canReturnToLobby
                ? 'Multiplayer room: Rematch starts a fresh shared match for everyone with the same rules; Return to lobby lets the host adjust settings with the same players.'
                : 'Waiting for the host to start a rematch or return the room to the lobby.'
              : victory
                ? 'Start another run with a fresh map to test a different layout.'
                : 'The failed run was cleared from the save slot. Your rules are kept for the next attempt.'}
          </p>
          <div className="btn-row">
            <button type="button" className="btn ghost" onClick={onExit}>
              {multiplayer ? 'Leave match' : 'Change rules'}
            </button>
            {multiplayer && canReturnToLobby && onReturnToLobby && (
              <button type="button" className="btn secondary" onClick={onReturnToLobby}>
                Return to lobby
              </button>
            )}
            {(!multiplayer || canRematch) && (
              <button type="button" className="btn primary" onClick={onRestart} autoFocus>
                <IconPlay size={16} /> {multiplayer ? 'Rematch' : 'Play again'} · {summary.rules.presetName}
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
