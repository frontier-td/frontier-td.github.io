import { useCallback, useState } from 'react';
import type { GameRules, SaveGame } from '../sim/types';
import {
  ARCADE_TYPES,
  MULTIPLAYER_MODES,
  SERVER_TYPES,
  UPCOMING_ARCADE,
  arcadeType,
  buildArcadeRules,
  lobbyScene,
  lobbySelectionSummary,
  multiplayerMode,
  serverType,
  type LobbyState,
} from '../lobby';
import { formatCredits, formatNumber } from '../format';
import { LOBBY_ART } from './lobbyArt';
import { dismissProgressionNotice } from '../Game/Progression/profileService';
import { useProgression } from '../Game/Progression/useProgression';
import { useCareer } from '../Game/Career/careerService';
import { ModePopout } from './ModePopout';
import { IconCheck, IconChevronDown, IconLock, IconPlay, IconTrash, IconUsers } from './icons';

interface LobbyPlayProps {
  state: LobbyState;
  save: SaveGame | null;
  saveLoading: boolean;
  onChange: (patch: Partial<LobbyState>) => void;
  onStartCareer: () => void;
  onNewCareer: () => void;
  onContinue: (save: SaveGame) => void;
  onDiscardSave: () => void;
  onDeployArcade: (rules: GameRules) => void;
  onOpenResearch: () => void;
  onOpenCareer: () => void;
}

export function LobbyPlay({ state, save, saveLoading, onChange, onStartCareer, onNewCareer, onContinue, onDiscardSave, onDeployArcade, onOpenResearch, onOpenCareer }: LobbyPlayProps) {
  const progression = useProgression();
  const { state: colony } = useCareer();
  const profile = progression.profile;
  const latestLevelUp = progression.notices[progression.notices.length - 1];
  const xpRatio = Math.min(1, profile.experience / Math.max(1, profile.experienceToNextLevel));
  const [modeOpen, setModeOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const closeMode = useCallback(() => setModeOpen(false), []);

  const summary = lobbySelectionSummary(state, Boolean(save));
  const art = LOBBY_ART[lobbyScene(state)];
  const arcade = arcadeType(state.arcadeType);
  const server = serverType(state.multiplayerServerType);
  const multiMode = multiplayerMode(state.multiplayerMode);

  const career = state.mode === 'solo' && state.soloMode === 'career';
  const arcadeSelected = state.mode === 'solo' && state.soloMode === 'arcade';
  const multiplayer = state.mode === 'multiplayer';

  const savedBase = save?.sim.structures.find((structure) => structure.kind === 'base');
  const savedBaseHp = savedBase?.hp ?? save?.rules.baseHealth ?? 0;

  let actionLabel = 'Start Career';
  let actionNote = 'Opens a short briefing to choose difficulty and rules before you deploy.';
  let actionDisabled = false;
  let actionUnavailable = false;
  let action: () => void = onStartCareer;
  let ActionIcon = IconPlay;

  if (career) {
    if (colony.gameOver.active) {
      actionLabel = 'Colony Collapsed';
      actionNote = colony.gameOver.reason ?? 'The colony has failed. Review the collapse or import a save.';
      action = onOpenCareer;
    } else if (save && save.rules.mode === 'career') {
      actionLabel = 'Continue Colony';
      actionNote = `${save.rules.presetName} · ${colony.base.deployed ? `Command base · ${formatCredits(colony.currency)}` : 'Base deployment pending'} · ${colony.stats.attacksSurvived} attacks survived · ${formatNumber(Math.ceil(savedBaseHp))} base HP`;
      action = () => onContinue(save);
    } else if (save) {
      actionLabel = 'Continue Career';
      actionNote = `${save.rules.presetName} · Wave ${save.sim.wave}${save.rules.totalWaves > 0 ? ` of ${save.rules.totalWaves}` : ' · Endless'} · ${formatNumber(Math.ceil(savedBaseHp))} base HP · ${formatCredits(save.sim.credits)}`;
      action = () => onContinue(save);
    } else if (saveLoading) {
      actionLabel = 'Checking career…';
      actionNote = 'Looking for a saved campaign on this device.';
      actionDisabled = true;
      action = () => undefined;
    } else if (colony.base.deployed) {
      actionLabel = 'Resume Colony';
      actionNote = `Command base established · ${formatCredits(colony.currency)} funds · ${colony.columns.length} column${colony.columns.length === 1 ? '' : 's'} · ${colony.stats.attacksSurvived} attacks survived`;
      action = onStartCareer;
    } else {
      actionLabel = 'Start Colony';
      actionNote = 'Choose a base site, place your first turret, then grow an industrial colony.';
      action = onStartCareer;
    }
  } else if (arcadeSelected) {
    actionLabel = 'Play Arcade';
    actionNote = `${arcade.meta} · Starts immediately with ${arcade.name} rules.`;
    action = () => onDeployArcade(buildArcadeRules(state.arcadeType));
  } else if (multiplayer) {
    actionLabel = 'Find Match';
    actionNote = `${server.name}: ${server.availability}`;
    actionDisabled = true;
    actionUnavailable = true;
    action = () => undefined;
    ActionIcon = IconUsers;
  }

  const waveTotal = save && save.rules.totalWaves > 0 ? ` of ${save.rules.totalWaves}` : save ? ' · Endless' : '';

  return (
    <section className="lobby-play" aria-label="Play lobby">
      <div className="lobby-play-main">
        {latestLevelUp && (
          <div className="levelup-banner" role="status" aria-live="polite">
            <span className="levelup-mark" aria-hidden="true">★</span>
            <div className="levelup-copy">
              <b>LEVEL UP!</b>
              <span>
                Level {latestLevelUp.fromLevel} → Level {latestLevelUp.toLevel} · +{latestLevelUp.researchPoints} Research Point{latestLevelUp.researchPoints === 1 ? '' : 's'} earned
              </span>
            </div>
            <div className="levelup-actions">
              <button type="button" className="levelup-open" onClick={onOpenResearch}>Open Research</button>
              <button type="button" className="levelup-dismiss" onClick={() => dismissProgressionNotice(latestLevelUp.id)}>Dismiss</button>
            </div>
          </div>
        )}

        <div className="lobby-progress" aria-label="Player progression">
          <div className="lp-level">
            <span>Level</span>
            <b>{profile.level}</b>
          </div>
          <div className="lp-xp">
            <div className="lp-xp-row">
              <span>Progress to level {profile.level + 1}</span>
              <b>{formatNumber(profile.experience)} / {formatNumber(profile.experienceToNextLevel)} XP</b>
            </div>
            <span className="lp-bar" aria-hidden="true"><i style={{ width: `${Math.round(xpRatio * 100)}%` }} /></span>
          </div>
          <button type="button" className="lp-rp" onClick={onOpenResearch} title="Open the research tree">
            <b>{profile.researchPoints}</b>
            <span>Research Point{profile.researchPoints === 1 ? '' : 's'}</span>
          </button>
        </div>

        <div className="lobby-mode-block">
          <p className="lobby-mode-meta">
            <span className="lobby-mode-pill">{summary.modeLabel}</span>
            <span className="lobby-mode-context">
              {multiplayer ? `${server.name} · ${multiMode.name}` : state.soloMode === 'arcade' ? `Arcade · ${arcade.name}` : 'Selected mode'}
            </span>
          </p>
          <h1 className="lobby-title">
            <button type="button" className="lobby-title-btn" onClick={() => setModeOpen(true)} aria-haspopup="dialog" aria-expanded={modeOpen}>
              <span>{summary.title}</span>
              <span className="lobby-title-change">
                Change <IconChevronDown size={18} />
              </span>
            </button>
          </h1>
          <p className="lobby-mode-kicker">{summary.kicker}</p>
          <p className="lobby-mode-desc">{summary.description}</p>
        </div>

        {arcadeSelected && (
          <div className="lobby-inline-block lobby-arcade-block" aria-labelledby="lobby-arcade-label">
            <div className="lobby-inline-head">
              <span className="lobby-inline-label" id="lobby-arcade-label">
                Arcade format
              </span>
              <span className="lobby-inline-hint">Choose a short-session format</span>
            </div>
            <div className="lobby-choice-row" role="radiogroup" aria-label="Arcade format">
              {ARCADE_TYPES.map((type) => {
                const selected = state.arcadeType === type.id;
                return (
                  <button
                    key={type.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    title={type.blurb}
                    className={`lobby-choice ${selected ? 'selected' : ''}`}
                    onClick={() => onChange({ arcadeType: type.id, mode: 'solo', soloMode: 'arcade' })}
                  >
                    {selected && <IconCheck size={13} />}
                    {type.name}
                  </button>
                );
              })}
            </div>
            <p className="lobby-inline-note">
              {arcade.blurb} <span className="lobby-inline-muted">In development: {UPCOMING_ARCADE.map((u) => u.name).join(', ')}.</span>
            </p>
          </div>
        )}

        {multiplayer && (
          <div className="lobby-inline-block lobby-multi-block" aria-label="Multiplayer options">
            <div className="lobby-inline-head">
              <span className="lobby-inline-label">Server category</span>
              <span className="lobby-inline-hint">Community servers are open to everyone</span>
            </div>
            <div className="lobby-choice-row" role="radiogroup" aria-label="Server category">
              {SERVER_TYPES.map((option) => {
                const selected = state.multiplayerServerType === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`lobby-choice ${selected ? 'selected' : ''}`}
                    onClick={() => onChange({ multiplayerServerType: option.id, mode: 'multiplayer' })}
                  >
                    {selected && <IconCheck size={13} />}
                    {option.name.replace(' Servers', '')}
                  </button>
                );
              })}
            </div>
            <div className="lobby-inline-head lobby-inline-head-second">
              <span className="lobby-inline-label">Game type</span>
              <span className="lobby-inline-hint">{multiMode.blurb}</span>
            </div>
            <div className="lobby-choice-row" role="radiogroup" aria-label="Multiplayer game type">
              {MULTIPLAYER_MODES.map((option) => {
                const selected = state.multiplayerMode === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    title={option.blurb}
                    className={`lobby-choice ${selected ? 'selected' : ''}`}
                    onClick={() => onChange({ multiplayerMode: option.id, mode: 'multiplayer' })}
                  >
                    {selected && <IconCheck size={13} />}
                    {option.name}
                  </button>
                );
              })}
            </div>
            <div className="lobby-unavailable" role="status">
              <IconLock size={15} aria-hidden="true" />
              <span>
                <b>{server.name}</b> — {server.availability}
              </span>
            </div>
          </div>
        )}

        <div className="lobby-action-zone">
          <button
            type="button"
            className={`lobby-primary ${actionUnavailable ? 'is-unavailable' : ''}`}
            onClick={action}
            disabled={actionDisabled}
            aria-describedby="lobby-action-note"
          >
            <ActionIcon size={20} />
            <span>{actionLabel}</span>
            {actionUnavailable && <em>Not yet available</em>}
          </button>
          <p id="lobby-action-note" className="lobby-action-note" role="status">
            {actionNote}
          </p>

          {career && (
            <div className="lobby-save-row lobby-colony-row">
              <div className="lobby-save-copy">
                <span className="lobby-save-label">Colony Command</span>
                <b>
                  {colony.base.deployed
                    ? `${colony.columns.length} column${colony.columns.length === 1 ? '' : 's'} · ${colony.stats.floorsBuilt} floor${colony.stats.floorsBuilt === 1 ? '' : 's'} · ${formatCredits(colony.currency)} · ${colony.power.deficit ? 'power deficit' : 'power stable'}`
                    : colony.tutorial.completed
                      ? 'Tutorial complete — no colony established yet'
                      : 'Tutorial pending — deploy a colony from Play'}
                </b>
              </div>
              <div className="lobby-save-actions">
                <button type="button" className="lobby-text-btn" onClick={onOpenCareer}>
                  Open Colony Command
                </button>
              </div>
            </div>
          )}

          {career && save && (
            <div className="lobby-save-row">
              <div className="lobby-save-copy">
                <span className="lobby-save-label">Saved career</span>
                <b>
                  {save.rules.mode === 'career'
                    ? `${save.rules.presetName} · Colony session · ${formatNumber(Math.ceil(savedBaseHp))} base HP`
                    : `${save.rules.presetName} · Wave ${save.sim.wave}${waveTotal}`}
                </b>
              </div>
              <div className="lobby-save-actions">
                <button type="button" className="lobby-text-btn" onClick={onNewCareer}>
                  New career
                </button>
                <span className="lobby-save-divider" aria-hidden="true" />
                <button
                  type="button"
                  className={`lobby-text-btn danger ${confirmDiscard ? 'confirming' : ''}`}
                  onClick={() => {
                    if (confirmDiscard) {
                      onDiscardSave();
                      setConfirmDiscard(false);
                    } else {
                      setConfirmDiscard(true);
                    }
                  }}
                  onBlur={() => setConfirmDiscard(false)}
                >
                  <IconTrash size={13} aria-hidden="true" />
                  {confirmDiscard ? 'Confirm discard' : 'Discard'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <p className="lobby-scene-caption" aria-hidden="true">
        <span>{art.sector}</span>
        <span>{art.caption}</span>
      </p>

      {modeOpen && (
        <ModePopout state={state} hasSave={Boolean(save)} saveLoading={saveLoading} onChange={onChange} onClose={closeMode} />
      )}
    </section>
  );
}
