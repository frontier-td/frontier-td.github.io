import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BRIEFING_LOAD_MS, type MissionBriefingContent } from '../../missionBriefing';
import { IconChevronRight } from '../common/icons';

export const MISSION_BRIEFING_DURATION_MS = BRIEFING_LOAD_MS.local;
/** Brief readable beat after 100% before auto-continue (local ≈5.35s, multiplayer ≈8.35s). */
const COMPLETION_HOLD_MS = 350;

interface MissionBriefingProps {
  content: MissionBriefingContent;
  roomName?: string | null;
  durationMs?: number;
  onContinue: () => void;
}

/**
 * Pre-deployment loading screen: progress always advances over the load duration
 * (5s local / 8s multiplayer), Continue stays disabled/grey until 100%, and
 * moving the pointer or pressing a key keeps the briefing open after load so
 * the player can read it at their own pace.
 */
export function MissionBriefing({ content, roomName, durationMs = MISSION_BRIEFING_DURATION_MS, onContinue }: MissionBriefingProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const autoCloseRef = useRef<number | null>(null);
  const heldRef = useRef(false);
  const finishedRef = useRef(false);
  const onContinueRef = useRef(onContinue);
  onContinueRef.current = onContinue;
  const [progress, setProgress] = useState(0);
  const [complete, setComplete] = useState(false);
  const [held, setHeld] = useState(false);

  const clearAutoClose = useCallback(() => {
    if (autoCloseRef.current !== null) {
      window.clearTimeout(autoCloseRef.current);
      autoCloseRef.current = null;
    }
  }, []);

  const holdAuto = useCallback(() => {
    if (heldRef.current) return;
    heldRef.current = true;
    setHeld(true);
    clearAutoClose();
  }, [clearAutoClose]);

  const continueNow = useCallback(() => {
    if (!finishedRef.current) return;
    clearAutoClose();
    onContinueRef.current();
  }, [clearAutoClose]);

  useEffect(() => {
    finishedRef.current = false;
    heldRef.current = false;
    setHeld(false);
    setComplete(false);
    setProgress(0);
    let raf = 0;
    const startedAt = performance.now();
    const duration = Math.max(1, durationMs);
    const tick = (now: number): void => {
      const ratio = Math.max(0, Math.min(1, (now - startedAt) / duration));
      setProgress(ratio);
      if (ratio >= 1) {
        finishedRef.current = true;
        setComplete(true);
        if (!heldRef.current) {
          autoCloseRef.current = window.setTimeout(() => {
            autoCloseRef.current = null;
            if (!heldRef.current) onContinueRef.current();
          }, COMPLETION_HOLD_MS);
        }
        return;
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(raf);
      clearAutoClose();
    };
  }, [durationMs, clearAutoClose]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => rootRef.current?.focus({ preventScroll: true }));
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        continueNow();
        return;
      }
      holdAuto();
      const target = event.target as Element | null;
      const onButton = Boolean(target && typeof target.closest === 'function' && target.closest('.mission-briefing button'));
      if (onButton && (event.key === 'Enter' || event.key === ' ')) return;
      // Keep gameplay hotkeys (including Enter confirming base deployment) from leaking through the loading screen.
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [holdAuto, continueNow]);

  const percent = Math.round(progress * 100);
  const statusText = complete
    ? held
      ? 'Load complete — continue when ready'
      : 'Load complete — continuing shortly'
    : held
      ? `Loading battlefield… ${percent}%`
      : `Preparing deployment… ${percent}%`;

  return createPortal(
    <div
      className={`mission-briefing ${held ? 'is-held' : ''} ${complete ? 'is-complete' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="mission-briefing-title"
      aria-describedby="mission-briefing-headline"
      ref={rootRef}
      tabIndex={-1}
      onPointerMove={holdAuto}
      onPointerDown={holdAuto}
    >
      <div className="briefing-atmosphere" aria-hidden="true" />

      <header className="briefing-top">
        <div className="briefing-brand">
          <span className="briefing-brand-mark" aria-hidden="true" />
          <b>FRONTIER</b>
          <span>Mission briefing</span>
        </div>
        <span className="briefing-context">{roomName || content.eyebrow}</span>
      </header>

      <main className="briefing-main">
        <section className="briefing-hero">
          <p className="briefing-eyebrow">{content.eyebrow}</p>
          <div className="briefing-title-row">
            <h1 id="mission-briefing-title">{content.title}</h1>
            <span className="briefing-tag">{content.tag}</span>
          </div>
          <p id="mission-briefing-headline" className="briefing-headline">{content.headline}</p>

          <div className="briefing-cards">
            {content.cards.map((card, index) => (
              <article className="briefing-card" key={card.id}>
                <span className="briefing-card-index" aria-hidden="true">0{index + 1}</span>
                <span className="briefing-card-label">{card.label}</span>
                <b>{card.value}</b>
                <p>{card.detail}</p>
              </article>
            ))}
          </div>
        </section>

        <aside className="briefing-side" aria-label="Current mode and match conditions">
          <section className="briefing-block">
            <h2 className="briefing-side-title">Current mode</h2>
            <div className="briefing-current-mode">
              <b>{content.mode.label}</b>
              <p>{content.mode.summary}</p>
              <p>{content.mode.detail}</p>
            </div>
          </section>

          <section className="briefing-block">
            <h2 className="briefing-side-title">Match conditions</h2>
            <dl className="briefing-conditions">
              {content.conditions.map((condition) => (
                <div key={condition.label}>
                  <dt>{condition.label}</dt>
                  <dd>{condition.value}</dd>
                </div>
              ))}
            </dl>
            <p className="briefing-outcome">{content.outcome}</p>
          </section>
        </aside>
      </main>

      <footer className="briefing-foot">
        <span className="briefing-status" role="status" aria-live="polite">
          <i aria-hidden="true" />
          {statusText}
        </span>
        <span
          className="briefing-progress"
          role="progressbar"
          aria-label="Loading battlefield"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <i style={{ width: `${percent}%` }} />
        </span>
        <button
          type="button"
          className="briefing-continue"
          onClick={continueNow}
          disabled={!complete}
          aria-disabled={!complete}
        >
          <span>{complete ? 'Continue to deployment' : `Loading ${percent}%`}</span>
          <IconChevronRight size={16} aria-hidden="true" />
        </button>
      </footer>
    </div>,
    document.body,
  );
}
