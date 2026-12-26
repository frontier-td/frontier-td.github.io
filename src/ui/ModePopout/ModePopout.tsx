import { createPortal } from 'react-dom';
import {
  ARCADE_TYPES,
  MULTIPLAYER_MODES,
  SERVER_TYPES,
  SOLO_MODES,
  UPCOMING_ARCADE,
  type ArcadeGameType,
  type LobbyMode,
  type LobbyState,
  type MultiplayerMode,
  type MultiplayerServerType,
  type SoloMode,
} from '../../lobby';
import { IconCheck, IconClose, IconCrosshair, IconGlobe, IconLock, IconShield, IconUsers } from '../common/icons';
import { useDialog } from '../common/useDialog';

interface ModePopoutProps {
  state: LobbyState;
  hasSave: boolean;
  saveLoading: boolean;
  onChange: (patch: Partial<LobbyState>) => void;
  onClose: () => void;
}

function RadioMark({ selected }: { selected: boolean }) {
  return (
    <span className={`mp-radio ${selected ? 'selected' : ''}`} aria-hidden="true">
      {selected && <IconCheck size={13} />}
    </span>
  );
}

export function ModePopout({ state, hasSave, saveLoading, onChange, onClose }: ModePopoutProps) {
  const dialogRef = useDialog<HTMLDivElement>(true, onClose);

  const setMode = (mode: LobbyMode): void => onChange({ mode });
  const setSoloMode = (soloMode: SoloMode): void => onChange({ mode: 'solo', soloMode });
  const setArcade = (arcadeType: ArcadeGameType): void => onChange({ mode: 'solo', soloMode: 'arcade', arcadeType });
  const setServer = (multiplayerServerType: MultiplayerServerType): void => onChange({ mode: 'multiplayer', multiplayerServerType });
  const setMultiplayerMode = (multiplayerMode: MultiplayerMode): void => onChange({ mode: 'multiplayer', multiplayerMode });

  return createPortal(
    <div className="mp-layer" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="mp-panel" role="dialog" aria-modal="true" aria-labelledby="mp-title" ref={dialogRef} tabIndex={-1}>
        <header className="mp-head">
          <div>
            <p className="overline">Deployment</p>
            <h2 id="mp-title">Choose how you want to play</h2>
          </div>
          <button type="button" className="mp-close" onClick={onClose} aria-label="Close mode selection" data-autofocus>
            <IconClose size={20} />
          </button>
        </header>

        <div className="mp-body">
          <div className="mp-category" role="radiogroup" aria-label="Mode category">
            <button type="button" role="radio" aria-checked={state.mode === 'solo'} className={`mp-cat ${state.mode === 'solo' ? 'selected' : ''}`} onClick={() => setMode('solo')}>
              <span className="mp-cat-icon" aria-hidden="true">
                <IconShield size={20} />
              </span>
              <span className="mp-cat-copy">
                <b>Solo</b>
                <em>Focused Arcade battles with clear rules and a fresh battlefield.</em>
              </span>
              <RadioMark selected={state.mode === 'solo'} />
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={state.mode === 'multiplayer'}
              className={`mp-cat ${state.mode === 'multiplayer' ? 'selected' : ''}`}
              onClick={() => setMode('multiplayer')}
            >
              <span className="mp-cat-icon" aria-hidden="true">
                <IconUsers size={20} />
              </span>
              <span className="mp-cat-copy">
                <b>Multiplayer</b>
                <em>Host or join a shared-command room on a community server. Official matchmaking is still in development.</em>
              </span>
              <RadioMark selected={state.mode === 'multiplayer'} />
            </button>
          </div>

          {state.mode === 'solo' ? (
            <div className="mp-detail">
              <div className="mp-detail-head">
                <h3>Solo experience</h3>
                <span>{hasSave ? 'Saved run found' : saveLoading ? 'Checking saved run…' : 'Ready to deploy'}</span>
              </div>
              <div className="mp-options" role="radiogroup" aria-label="Solo mode">
                {SOLO_MODES.map((option) => {
                  const selected = state.soloMode === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`mp-option ${selected ? 'selected' : ''}`}
                      onClick={() => setSoloMode(option.id)}
                    >
                      <RadioMark selected={selected} />
                      <span className="mp-option-copy">
                        <span className="mp-option-title">
                          <b>{option.name}</b>
                          <em>{option.kicker}</em>
                        </span>
                        <span className="mp-option-desc">{option.blurb}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {state.soloMode === 'arcade' && (
                <div className="mp-subsection" aria-labelledby="mp-arcade-title">
                  <div className="mp-subhead">
                    <h4 id="mp-arcade-title">Arcade format</h4>
                    <span>Playable now</span>
                  </div>
                  <div className="mp-chips" role="radiogroup" aria-label="Arcade format">
                    {ARCADE_TYPES.map((type) => {
                      const selected = state.arcadeType === type.id;
                      return (
                        <button
                          key={type.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          title={type.blurb}
                          className={`mp-chip ${selected ? 'selected' : ''}`}
                          onClick={() => setArcade(type.id)}
                        >
                          {selected && <IconCheck size={12} />}
                          {type.name}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mp-note">{ARCADE_TYPES.find((t) => t.id === state.arcadeType)?.detail}</p>
                  <div className="mp-upcoming" aria-label="Arcade formats in development">
                    <span>In development</span>
                    {UPCOMING_ARCADE.map((item) => (
                      <em key={item.name} title={item.note}>
                        {item.name}
                      </em>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="mp-detail">
              <div className="mp-detail-head">
                <h3>Multiplayer</h3>
                <span>Networking is not yet available</span>
              </div>

              <div className="mp-subsection" aria-labelledby="mp-server-title">
                <div className="mp-subhead">
                  <h4 id="mp-server-title">Server category</h4>
                  <span>Community is the default</span>
                </div>
                <div className="mp-server-grid" role="radiogroup" aria-label="Server category">
                  {SERVER_TYPES.map((server) => {
                    const selected = state.multiplayerServerType === server.id;
                    return (
                      <button
                        key={server.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`mp-server ${selected ? 'selected' : ''}`}
                        onClick={() => setServer(server.id)}
                      >
                        <span className="mp-server-top">
                          <RadioMark selected={selected} />
                          <span className="mp-server-name">
                            <b>{server.name}</b>
                            <em>{server.kicker}</em>
                          </span>
                        </span>
                        <span className="mp-server-blurb">{server.blurb}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="mp-notice" role="status">
                  {state.multiplayerServerType === 'official' ? <IconLock size={16} /> : <IconGlobe size={16} />}
                  <span>{SERVER_TYPES.find((s) => s.id === state.multiplayerServerType)?.availability}</span>
                </div>
              </div>

              <div className="mp-subsection" aria-labelledby="mp-type-title">
                <div className="mp-subhead">
                  <h4 id="mp-type-title">Game type</h4>
                  <span>Preview selection</span>
                </div>
                <div className="mp-type-grid" role="radiogroup" aria-label="Multiplayer game type">
                  {MULTIPLAYER_MODES.map((mode) => {
                    const selected = state.multiplayerMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        title={mode.blurb}
                        className={`mp-type ${selected ? 'selected' : ''}`}
                        onClick={() => setMultiplayerMode(mode.id)}
                      >
                        <span className="mp-type-icon" aria-hidden="true">
                          <IconCrosshair size={15} />
                        </span>
                        <span>
                          <b>{mode.name}</b>
                          <em>{mode.blurb}</em>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        <footer className="mp-foot">
          <p>Your choices stay set while you visit other destinations.</p>
          <button type="button" className="btn secondary" onClick={onClose}>
            Done
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
