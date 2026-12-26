import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { MissionBriefingContent } from '../../missionBriefing';
import { IconChevronRight } from '../common/icons';

export const MISSION_BRIEFING_DURATION_MS = 5200;

interface MissionBriefingProps {
  content: MissionBriefingContent;
  roomName?: string | null;
  durationMs?: number;
  onContinue: () => void;
}

/**
 * Pre-deployment loading screen: a concise rule briefing that closes itself
 * after a short load, or stays open while the player moves the pointer or
 * presses a key so they can read the mode guide at their own pace.
 */
export function MissionBriefing({ content, roomName, durationMs = MISSION_BRIEFING_DURATION_MS, onContinue }: MissionBriefingProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const onContinueRef = useRef(onContinue);
  onContinueRef.current = onContinue;
  const [held, setHeld] = useState(false);

  const holdAuto = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
      setHeld(true);
    }
  }, []);

  useEffect(() => {
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      onContinueRef.current();
    }, durationMs);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [durationMs]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => rootRef.current?.focus({ preventScroll: true }));
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onContinueRef.current();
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
  }, [holdAuto]);

  return createPortal(
    <div
      className={`mission-briefing ${held ? 'is-held' : ''}`}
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
          {held ? 'Briefing held — take your time' : 'Preparing deployment…'}
        </span>
        <span className="briefing-progress" aria-hidden="true">
          <i style={{ animationDuration: `${durationMs}ms` }} />
        </span>
        <button type="button" className="briefing-continue" onClick={onContinue}>
          <span>Continue to deployment</span>
          <IconChevronRight size={16} aria-hidden="true" />
        </button>
      </footer>
    </div>,
    document.body,
  );
}
