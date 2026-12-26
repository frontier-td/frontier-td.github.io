import { useMemo, useSyncExternalStore } from 'react';
import {
  getChallengeSnapshot,
  getChallengesRevision,
  subscribeChallenges,
  buildChallengeRules,
  type ChallengeCategory,
  type ChallengeView,
} from '../../challenges';
import type { GameRules } from '../../sim/types';
import { IconArrowLeft, IconCheck, IconPlay, IconTrophy } from '../common/icons';

interface ChallengesScreenProps {
  onBackToPlay: () => void;
  onDeploy: (rules: GameRules) => void;
}

const CATEGORY_GLYPHS: Record<ChallengeCategory, string> = {
  Tactics: '◎',
  Defence: '⬢',
  Engineering: '⛰',
  Energy: 'ϟ',
  Control: '✹',
  Gravity: '◉',
  Logistics: '◆',
  Mastery: '★',
};

function formatSeasonDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return iso.slice(0, 10);
  }
}

function ChallengeCard({
  challenge,
  index,
  active,
  onAttempt,
}: {
  challenge: ChallengeView;
  index: number;
  active: boolean;
  onAttempt: (challenge: ChallengeView) => void;
}) {
  const pct = Math.round(challenge.ratio * 100);
  const completedLabel = challenge.completedAt
    ? new Date(challenge.completedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
    : null;
  return (
    <article
      className={`ch-card cat-${challenge.category.toLowerCase()} ${challenge.completed ? 'completed' : ''}`}
      aria-label={`${challenge.title} challenge`}
    >
      <header className="ch-card-head">
        <span className="ch-cat">
          <span className="ch-cat-glyph" aria-hidden="true">
            {CATEGORY_GLYPHS[challenge.category] ?? '◆'}
          </span>
          {challenge.category}
        </span>
        <span className="ch-reward" title={`Reward: ${challenge.rewardXp} XP on completion`}>
          <b>+{challenge.rewardXp}</b> XP
        </span>
      </header>
      <div className="ch-card-title">
        <span className="ch-index" aria-hidden="true">
          {String(index + 1).padStart(2, '0')}
        </span>
        <h3>{challenge.title}</h3>
        {challenge.completed && (
          <span className="ch-done-badge">
            <IconCheck size={13} /> Complete
          </span>
        )}
      </div>
      <p className="ch-brief">{challenge.brief}</p>
      <p className="ch-hint">
        <span aria-hidden="true">▸</span> {challenge.hint}
      </p>
      <div className="ch-progress">
        <div className="ch-progress-row">
          <span>{challenge.metricLabel}</span>
          <b>
            {challenge.value} / {challenge.target}
          </b>
        </div>
        <div
          className="ch-bar"
          role="progressbar"
          aria-label={`${challenge.title} progress`}
          aria-valuemin={0}
          aria-valuemax={challenge.target}
          aria-valuenow={challenge.value}
        >
          <i style={{ width: `${challenge.completed ? 100 : pct}%` }} />
        </div>
      </div>
      <footer className="ch-card-foot">
        <span className="ch-status">
          {challenge.completed
            ? completedLabel
              ? `Awarded · ${completedLabel}`
              : 'Awarded'
            : `Season progress ${pct}%`}
        </span>
        {challenge.completed ? (
          <span className="ch-complete-mark" aria-hidden="true">
            <IconCheck size={15} /> Done
          </span>
        ) : (
          <button
            type="button"
            className="ch-attempt-btn"
            onClick={() => onAttempt(challenge)}
            disabled={!active}
            title={
              active
                ? `Attempt ${challenge.title} with a curated ruleset (you can also complete it in any run)`
                : 'This season has ended'
            }
          >
            <IconPlay size={13} /> Attempt
          </button>
        )}
      </footer>
    </article>
  );
}

export function ChallengesScreen({ onBackToPlay, onDeploy }: ChallengesScreenProps) {
  const revision = useSyncExternalStore(subscribeChallenges, getChallengesRevision, getChallengesRevision);
  // Recompute on store revision; the date-derived fields (days left) refresh whenever the page opens.
  const snapshot = useMemo(() => getChallengeSnapshot(), [revision]);
  const { season, active, dateLabel, challenges, completedCount, totalCount, xpEarned, xpAvailable } = snapshot;
  const allXp = xpEarned + xpAvailable;
  const overallPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const seasonDone = active && totalCount > 0 && completedCount === totalCount;

  const attempt = (challenge: ChallengeView) => {
    if (!active) return;
    onDeploy(buildChallengeRules(challenge));
  };

  return (
    <section className="scr scr-challenges challenges-screen" aria-label="Seasonal challenges">
      <header className="ch-hero">
        <div className="ch-hero-copy">
          <p className="ch-eyebrow">
            <button type="button" className="ch-back-btn" onClick={onBackToPlay}>
              <IconArrowLeft size={15} /> Lobby
            </button>
            <span className="ch-eyebrow-sep" aria-hidden="true" />
            <IconTrophy size={15} />
            <span>
              {season.label} · {active ? 'Live season' : dateLabel}
            </span>
          </p>
          <h1>
            {season.name}
            <span className="ch-tagline">{season.tagline}</span>
          </h1>
          <p className="ch-desc">{season.description}</p>
          <p className="ch-meta-line">
            <span className="ch-meta-chip">
              {formatSeasonDate(season.startsAt)} → {formatSeasonDate(season.endsAt)}
            </span>
            <span className={`ch-meta-chip ${active ? 'live' : ''}`}>{dateLabel}</span>
            <span className="ch-meta-chip">{totalCount} challenges</span>
          </p>
        </div>
        <div className="ch-season-panel" aria-label="Season progress summary">
          <div className="ch-season-ring" style={{ ['--ch-pct' as string]: `${overallPct}%` }}>
            <div className="ch-season-ring-inner">
              <b>{completedCount}</b>
              <span>of {totalCount}</span>
            </div>
          </div>
          <div className="ch-season-stats">
            <span className="ch-season-label">Season standing</span>
            <b className="ch-season-title">{seasonDone ? 'Season mastered' : completedCount === 0 ? 'Fresh deployment' : `${overallPct}% complete`}</b>
            <div className="ch-season-xp">
              <span>XP earned</span>
              <b>
                {xpEarned} <em>/ {allXp}</em>
              </b>
            </div>
            <div className="ch-bar ch-bar-season" role="progressbar" aria-label="Season completion" aria-valuemin={0} aria-valuemax={totalCount} aria-valuenow={completedCount}>
              <i style={{ width: `${overallPct}%` }} />
            </div>
            {!active && <p className="ch-ended-note">This season has closed. Completed challenges stay recorded in your profile.</p>}
          </div>
        </div>
      </header>

      <div className="ch-rule-strip" role="note">
        <span className="ch-rule-mark" aria-hidden="true">
          i
        </span>
        <p>
          Challenges track automatically in <b>every run</b> — Arcade, Endless, Daily or challenge attempts. Each pays its XP once per season. Use{' '}
          <b>Attempt</b> to launch a curated ruleset for that goal.
        </p>
      </div>

      <div className="ch-grid">
        {challenges.map((challenge, index) => (
          <ChallengeCard key={challenge.id} challenge={challenge} index={index} active={active} onAttempt={attempt} />
        ))}
      </div>
    </section>
  );
}
