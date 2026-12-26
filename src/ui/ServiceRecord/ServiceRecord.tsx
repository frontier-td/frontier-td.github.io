import { useEffect, useState } from 'react';
import {
  ACHIEVEMENTS,
  ENEMY_TYPE_LABELS,
  ENEMY_TYPE_ORDER,
  achievementStatuses,
  formatPlayTime,
  loadLifetimeStats,
  subscribeLifetime,
  type LifetimeStats,
} from '../../achievements';
import { formatCredits, formatNumber } from '../../engine/format';

/** Live lifelong profile. Updates whenever a run folds new kills, waves or totals into storage. */
export function useLifetimeStats(): LifetimeStats {
  const [stats, setStats] = useState<LifetimeStats>(() => loadLifetimeStats());
  useEffect(() => {
    setStats(loadLifetimeStats());
    return subscribeLifetime(() => setStats(loadLifetimeStats()));
  }, []);
  return stats;
}

/** Lifelong service record: totals, kills by enemy type and achievement progress. */
export function ServiceRecord({ compact = false }: { compact?: boolean }) {
  const stats = useLifetimeStats();
  const statuses = achievementStatuses(stats);
  const unlocked = statuses.filter((a) => a.unlocked).length;
  return (
    <section className={`service-record panel-frame ${compact ? 'compact' : ''}`} aria-labelledby="service-record-title">
      <div className="section-heading compact service-record-head">
        <div>
          <p className="overline">Lifelong progress</p>
          <h2 id="service-record-title">Service record</h2>
        </div>
        <span className="record-medal" title={`${unlocked} of ${ACHIEVEMENTS.length} achievements unlocked`}>
          ★ {unlocked}/{ACHIEVEMENTS.length}
        </span>
      </div>

      <div className="record-stats">
        <div>
          <span>Enemies destroyed</span>
          <b>{formatNumber(stats.totalKills)}</b>
        </div>
        <div>
          <span>Highest wave</span>
          <b>{stats.maxWave > 0 ? stats.maxWave : '—'}</b>
        </div>
        <div>
          <span>Waves cleared</span>
          <b>{formatNumber(stats.wavesCleared)}</b>
        </div>
        <div>
          <span>Colossi destroyed</span>
          <b>{formatNumber(stats.bossKills)}</b>
        </div>
        <div>
          <span>Campaigns won</span>
          <b>{formatNumber(stats.victories)}</b>
        </div>
        <div>
          <span>Total earned</span>
          <b>{formatCredits(stats.creditsEarned)}</b>
        </div>
        <div>
          <span>Damage dealt</span>
          <b>{formatNumber(Math.round(stats.damageDealt))}</b>
        </div>
        <div>
          <span>Time played</span>
          <b>{formatPlayTime(stats.playTimeSec)}</b>
        </div>
      </div>

      <div className="record-types">
        <h3>Enemies destroyed by type</h3>
        <div className="record-type-grid">
          {ENEMY_TYPE_ORDER.map((type) => (
            <div className="record-type" key={type}>
              <span>{ENEMY_TYPE_LABELS[type]}</span>
              <b>{formatNumber(stats.killsByType[type])}</b>
            </div>
          ))}
        </div>
      </div>

      <div className="record-achievements">
        <div className="record-section-head">
          <h3>Achievements</h3>
          <span>{unlocked} of {statuses.length} unlocked</span>
        </div>
        <div className="achievement-list">
          {statuses.map((a) => (
            <div className={`achievement ${a.unlocked ? 'unlocked' : ''}`} key={a.id}>
              <span className="achievement-icon" aria-hidden="true">
                {a.unlocked ? '★' : '☆'}
              </span>
              <div className="achievement-text">
                <b>{a.title}</b>
                <em>{a.description}</em>
                <span className="achievement-bar" aria-hidden="true">
                  <i style={{ width: `${Math.round(a.ratio * 100)}%` }} />
                </span>
              </div>
              <span className="achievement-progress">{a.unlocked ? 'Unlocked' : `${formatNumber(Math.floor(a.value))} / ${formatNumber(a.goal)}`}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
