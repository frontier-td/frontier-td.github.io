import { ServiceRecord } from '../ServiceRecord/ServiceRecord';
import { IconClose } from '../common/icons';
import { useDialog } from '../common/useDialog';

/** Profile dialog opened from the lobby player badge; keeps the lifelong service record reachable. */
export function ServiceRecordDialog({ displayName, onClose }: { displayName: string; onClose: () => void }) {
  const dialogRef = useDialog<HTMLDivElement>(true, onClose);
  return (
    <div className="record-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="record-dialog" role="dialog" aria-modal="true" aria-labelledby="service-record-dialog-title" ref={dialogRef} tabIndex={-1}>
        <header className="mp-head">
          <div>
            <p className="overline">{displayName}</p>
            <h2 id="service-record-dialog-title">Service record</h2>
            <p className="record-dialog-sub">Lifelong totals, kills by enemy type and achievement progress. Stored locally on this device.</p>
          </div>
          <button type="button" className="mp-close" onClick={onClose} aria-label="Close service record" data-autofocus>
            <IconClose size={20} />
          </button>
        </header>
        <div className="record-dialog-body">
          <ServiceRecord />
        </div>
      </div>
    </div>
  );
}
