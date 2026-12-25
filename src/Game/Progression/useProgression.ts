import { useMemo, useSyncExternalStore } from 'react';
import {
  getProgressionRevision,
  getProgressionSnapshot,
  subscribeProgression,
  type ProgressionSnapshot,
} from './profileService';

/** React binding for the central persistent progression store. */
export function useProgression(): ProgressionSnapshot {
  const revision = useSyncExternalStore(subscribeProgression, getProgressionRevision, getProgressionRevision);
  return useMemo(() => getProgressionSnapshot(), [revision]);
}
