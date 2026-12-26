import { createContext, useContext } from 'react';
import { IconInfo } from '../common/icons';

/** Opens the field guide at a specific topic. Provided by GameScreen. */
export const InfoContext = createContext<(topic: string) => void>(() => {});

export function InfoButton({ topic, label = 'More information' }: { topic: string; label?: string }) {
  const open = useContext(InfoContext);
  return (
    <button
      type="button"
      className="info-btn"
      aria-label={label}
      title="Open the field guide"
      onClick={(e) => {
        e.stopPropagation();
        open(topic);
      }}
    >
      <IconInfo size={15} />
    </button>
  );
}
