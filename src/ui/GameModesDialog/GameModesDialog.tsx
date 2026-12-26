import { createPortal } from 'react-dom';
import { GAME_MODES_GUIDE } from '../../gameModes';
import { useDialog } from '../common/useDialog';
import { IconClose, IconUsers } from '../common/icons';

export function GameModesDialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useDialog<HTMLDivElement>(true, onClose);

  return createPortal(
    <div className="gm-layer" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="gm-panel" role="dialog" aria-modal="true" aria-labelledby="gm-title" ref={dialogRef} tabIndex={-1}>
        <header className="gm-head">
          <div>
            <p className="overline">Field manual</p>
            <h2 id="gm-title">Game modes</h2>
            <p>What each mode is, who you play with, and what is available today.</p>
          </div>
          <button type="button" className="gm-close" onClick={onClose} aria-label="Close game modes" data-autofocus>
            <IconClose size={20} />
          </button>
        </header>

        <div className="gm-body">
          <ul className="gm-list">
            {GAME_MODES_GUIDE.map((mode) => (
              <li key={mode.id} className={`gm-row gm-${mode.status}`}>
                <div className="gm-row-head">
                  <b>{mode.name}</b>
                  <span className={`gm-status gm-status-${mode.status}`}>{mode.statusLabel}</span>
                </div>
                <div className="gm-meta">
                  <span><IconUsers size={13} aria-hidden="true" />{mode.players}</span>
                  <span>Goal: {mode.goal}</span>
                </div>
                <p className="gm-summary">{mode.summary}</p>
                <p className="gm-detail">{mode.detail}</p>
              </li>
            ))}
          </ul>
        </div>

        <footer className="gm-foot">
          <p><b>Playable today:</b> Local Play is solo; Direct Connection rooms are shared-base co-op (Team Survival).</p>
          <button type="button" className="btn primary gm-done" onClick={onClose}>Got it</button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
