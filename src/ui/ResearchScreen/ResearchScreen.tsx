import { useEffect, useMemo, useState } from 'react';
import { researchManager } from '../../Game/Progression/ResearchService';
import { useProgression } from '../../Game/Progression/useProgression';
import { buildPermanentResearchData } from '../ResearchTree/researchData';
import { ResearchTreeView, useResearchIconUrls, type ResearchTreeAction } from '../ResearchTree/ResearchTreeView';

interface ResearchScreenProps {
  onBackToPlay: () => void;
}

/**
 * Main-menu Research screen. Uses the same skill-tree view as the in-game
 * research modal and unlocks permanent profile research with Research Points.
 */
export function ResearchScreen({ onBackToPlay }: ResearchScreenProps) {
  const progression = useProgression();
  const profile = progression.profile;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);

  const unlockedKey = profile.unlockedResearch.join('|');
  const data = useMemo(() => buildPermanentResearchData(profile.unlockedResearch), [profile.level, unlockedKey]);
  const iconUrls = useResearchIconUrls(data.stages);
  const nodes = useMemo(
    () => data.nodes.map((n) => ({ ...n, ...(iconUrls[n.id] ? { iconUrl: iconUrls[n.id] } : {}) })),
    [data.nodes, iconUrls],
  );

  // Keep a valid selection; prefer an available node on the initial research ring.
  useEffect(() => {
    if (selectedId && data.nodes.some((n) => n.id === selectedId)) return;
    const roots = data.nodes.filter((n) => (n.branchId ?? n.id) === n.id);
    const preferred = roots.find((n) => n.state === 'available')
      ?? roots.find((n) => n.state === 'unlocked')
      ?? data.nodes.find((n) => n.state === 'available')
      ?? data.nodes.find((n) => n.state === 'unlocked')
      ?? data.nodes[0];
    setSelectedId(preferred?.id ?? null);
  }, [data, selectedId]);

  const selected = selectedId ? data.nodes.find((n) => n.id === selectedId) ?? null : null;
  const check = selected ? researchManager.canUnlock(selected.id) : { ok: false, reason: undefined as string | undefined };

  const primaryAction: ResearchTreeAction | null = selected && selected.state !== 'unlocked'
    ? {
        label: selected.state === 'unavailable' ? 'Unavailable' : `Acquire for ${selected.cost} RP`,
        disabled: !check.ok,
        title: check.ok
          ? `Permanently unlock ${selected.name}`
          : check.reason ?? (selected.state === 'locked' ? 'Prerequisites must be researched first' : 'Cannot unlock yet'),
        onClick: () => {
          const res = researchManager.unlock(selected.id);
          setFeedback(res.ok
            ? { tone: 'good', text: `Permanently unlocked ${selected.name}.` }
            : { tone: 'bad', text: res.reason ?? 'Research could not be unlocked.' });
        },
      }
    : null;

  return (
    <div className="research-screen-wrap">
      <ResearchTreeView
        treeKey="menu-permanent"
        title="Research"
        subtitle="Permanent unlocks — spend Research Points from levelling (1 per level, +2 bonus every 10th level). Boss waves (every 5th wave; multi-boss milestones every 25th) award 1 Field RP each for temporary in-game Field Research."
        points={profile.researchPoints}
        pointsLabel="Research Points"
        pointsHint="Research Points: 1 per level and +2 bonus every 10th level. Boss waves award 1 Field Research Point each for temporary in-game Field Research."
        nodes={nodes}
        edges={data.edges}
        selectedId={selectedId}
        onSelect={(id) => {
          setSelectedId(id);
          setFeedback(null);
        }}
        primaryAction={primaryAction}
        feedback={feedback}
        level={profile.level}
        xp={profile.experience}
        xpNext={profile.experienceToNextLevel}
        footerExtra={(
          <button type="button" className="rtv-back-btn" onClick={onBackToPlay}>
            ← Return to Play
          </button>
        )}
      />
    </div>
  );
}
