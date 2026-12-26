import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Snapshot } from '../../session';
import { AMMUNITION, ammoTrialCost } from '../../sim/arsenal';
import { getFeatureStage } from '../../Game/Progression/researchUnlocks';
import { researchManager } from '../../Game/Progression/ResearchService';
import { useProgression } from '../../Game/Progression/useProgression';
import { ResearchTreeView, useResearchIconUrls, type ResearchTreeAction, type ResearchTreeTab } from '../ResearchTree/ResearchTreeView';
import { buildFieldResearchData, buildPermanentResearchData } from '../ResearchTree/researchData';
import './ResearchModal.css';

interface ResearchModalProps {
  snap: Snapshot;
  onClose: () => void;
  onUnlockPermanent: (stageId: string) => boolean;
  onUnlockField: (nodeId: string) => boolean;
  onTrialAmmo: (ammoId: string) => boolean;
}

/**
 * In-game Research modal. Two trees share the skill-tree view:
 * - Field Research: temporary run upgrades bought with Field RP (1 per boss wave), reset next game.
 * - Permanent Unlocks: the same profile tree as the main menu, bought with Research Points.
 */
export function ResearchModal({ snap, onClose, onUnlockPermanent, onUnlockField, onTrialAmmo }: ResearchModalProps) {
  const progression = useProgression();
  const profile = progression.profile;
  const [tab, setTab] = useState<'field' | 'permanent'>('field');
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [selectedPermanentId, setSelectedPermanentId] = useState<string | null>(null);
  const [fieldFeedback, setFieldFeedback] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const [permanentFeedback, setPermanentFeedback] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const fieldData = useMemo(() => buildFieldResearchData(snap.fieldResearch), [snap.fieldResearch.points, snap.fieldResearch.nodes.join('|')]);
  const fieldSelectedId = selectedFieldId && fieldData.nodes.some((n) => n.id === selectedFieldId)
    ? selectedFieldId
    : (fieldData.nodes.find((n) => n.state === 'available') ?? fieldData.nodes[0])?.id ?? null;
  const selectedField = fieldSelectedId ? fieldData.nodes.find((n) => n.id === fieldSelectedId) ?? null : null;

  const unlockedKey = profile.unlockedResearch.join('|');
  const permanentData = useMemo(() => buildPermanentResearchData(profile.unlockedResearch), [profile.level, unlockedKey]);
  const iconUrls = useResearchIconUrls(permanentData.stages);
  const permanentNodes = useMemo(
    () => permanentData.nodes.map((n) => ({ ...n, ...(iconUrls[n.id] ? { iconUrl: iconUrls[n.id] } : {}) })),
    [permanentData.nodes, iconUrls],
  );
  const permanentSelectedId = selectedPermanentId && permanentData.nodes.some((n) => n.id === selectedPermanentId)
    ? selectedPermanentId
    : (() => {
        const roots = permanentData.nodes.filter((n) => (n.branchId ?? n.id) === n.id);
        return (roots.find((n) => n.state === 'available')
          ?? roots.find((n) => n.state === 'unlocked')
          ?? permanentData.nodes.find((n) => n.state === 'available')
          ?? permanentData.nodes[0])?.id ?? null;
      })();
  const selectedPermanent = permanentSelectedId ? permanentData.nodes.find((n) => n.id === permanentSelectedId) ?? null : null;

  const fieldAction: ResearchTreeAction | null = selectedField && selectedField.state !== 'unlocked'
    ? (() => {
        const prereqMissing = selectedField.prerequisites.some((p) => !p.unlocked);
        const insufficient = snap.fieldResearch.points < selectedField.cost;
        return {
          label: `Unlock · ${selectedField.cost} Field RP`,
          disabled: prereqMissing || insufficient,
          title: prereqMissing
            ? 'Unlock its prerequisite nodes first'
            : insufficient
              ? `Need ${selectedField.cost} Field RP — clear boss waves to earn more (1 per boss wave)`
              : `Unlock ${selectedField.name} for this game only`,
          onClick: () => {
            const ok = onUnlockField(selectedField.id);
            setFieldFeedback(ok
              ? { tone: 'good', text: `${selectedField.name} unlocked for this game.` }
              : { tone: 'bad', text: 'Could not unlock — check prerequisites and Field RP.' });
          },
        };
      })()
    : null;

  const permanentCheck = selectedPermanent ? researchManager.canUnlock(selectedPermanent.id) : { ok: false, reason: undefined as string | undefined };
  const permanentAction: ResearchTreeAction | null = selectedPermanent && selectedPermanent.state !== 'unlocked'
    ? {
        label: selectedPermanent.state === 'unavailable' ? 'Unavailable' : `Acquire for ${selectedPermanent.cost} RP`,
        disabled: !permanentCheck.ok,
        title: permanentCheck.ok
          ? `Permanently unlock ${selectedPermanent.name}`
          : permanentCheck.reason ?? 'Prerequisites must be researched first',
        onClick: () => {
          const ok = onUnlockPermanent(selectedPermanent.id);
          setPermanentFeedback(ok
            ? { tone: 'good', text: `Permanently researched ${selectedPermanent.name}.` }
            : { tone: 'bad', text: 'Could not research — check Research Points and prerequisites.' });
        },
      }
    : null;

  // Ammunition nodes can be trialed for this game only with credits (resets next game).
  const trialAction: ResearchTreeAction | null = (() => {
    if (!selectedPermanent || selectedPermanent.state === 'unlocked') return null;
    const stage = researchManager.getStage(selectedPermanent.id);
    const ammoUnlock = stage?.unlocks?.find((u) => u.startsWith('ammo:'));
    if (!ammoUnlock) return null;
    const ammoId = ammoUnlock.slice('ammo:'.length);
    const ammo = AMMUNITION[ammoId];
    if (!ammo) return null;
    if (snap.trialAmmo.includes(ammoId)) {
      return { label: 'Trial active this game', disabled: true, title: `${ammo.name} is already trialed for this game`, onClick: () => undefined };
    }
    const cost = ammoTrialCost(ammoId);
    const insufficient = snap.credits < cost;
    return {
      label: `Trial this game · £${cost}`,
      disabled: insufficient,
      title: insufficient
        ? `Need £${cost - snap.credits} more credits`
        : `Buy ${ammo.name} for this game only — resets next game; research it permanently with RP to keep it`,
      onClick: () => {
        const ok = onTrialAmmo(ammoId);
        setPermanentFeedback(ok
          ? { tone: 'good', text: `${ammo.name} trialed for this game only.` }
          : { tone: 'bad', text: `Could not start the ${ammo.name} trial — check your credits.` });
      },
    };
  })();

  const tabs: ResearchTreeTab[] = [
    { id: 'field', label: 'Field Research', badge: `${snap.fieldResearch.points}`, active: tab === 'field', onClick: () => setTab('field') },
    { id: 'permanent', label: 'Permanent Unlocks', badge: `${profile.researchPoints} RP`, active: tab === 'permanent', onClick: () => setTab('permanent') },
  ];

  const modal = (
    <div className="research-modal-layer" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="research-modal-frame" role="dialog" aria-modal="true" aria-label="Research skill tree">
        {tab === 'field' ? (
          <ResearchTreeView
            key="battle-field"
            treeKey="battle-field"
            title="Field Research"
            subtitle="This game only — spend Field Research Points earned by clearing boss waves (1 per boss wave; boss waves arrive every 5th wave, with multi-boss milestones every 25th). Every upgrade costs at least 2 Field RP, and the whole field tree resets when you start a new game."
            points={snap.fieldResearch.points}
            pointsLabel="Field RP"
            pointsHint="Earned only from boss waves: +1 Field Research Point per boss wave cleared (every 5th wave; 25th-wave milestones are multi-boss)"
            nodes={fieldData.nodes}
            edges={fieldData.edges}
            selectedId={fieldSelectedId}
            onSelect={(id) => {
              setSelectedFieldId(id);
              setFieldFeedback(null);
            }}
            primaryAction={fieldAction}
            feedback={fieldFeedback}
            tabs={tabs}
            onClose={onClose}
            banner={<p className="rtv-banner"><b>Temporary run upgrades.</b> Field Research resets every game. Permanent unlocks are on the other tab and use profile Research Points.</p>}
            footerExtra={<span className="rtv-footer-note">Boss waves (every 5th wave; 25-wave multi-boss milestones) award +1 Field RP each · 2+ Field RP per upgrade</span>}
          />
        ) : (
          <ResearchTreeView
            key="battle-permanent"
            treeKey="battle-permanent"
            title="Permanent Unlocks"
            subtitle="Spend Research Points earned from levelling (1 per level, +2 bonus at every 10th level). Unlocks made here or in the menu are saved to your profile forever. Field RP from boss waves is spent on the Field Research tab."
            points={profile.researchPoints}
            pointsLabel="Research Points"
            pointsHint="Research Points: 1 per level and +2 bonus every 10th level. Boss waves award 1 Field Research Point each for temporary in-game upgrades."
            nodes={permanentNodes}
            edges={permanentData.edges}
            selectedId={permanentSelectedId}
            onSelect={(id) => {
              setSelectedPermanentId(id);
              setPermanentFeedback(null);
            }}
            primaryAction={permanentAction}
            secondaryAction={trialAction}
            feedback={permanentFeedback}
            tabs={tabs}
            level={profile.level}
            xp={profile.experience}
            xpNext={profile.experienceToNextLevel}
            onClose={onClose}
            banner={<p className="rtv-banner"><b>Permanent research.</b> Ammunition branches from tower unlocks: every tower uses Standard ammo, and research nodes add more rounds. Trial ammo for this game with credits or unlock it permanently with Research Points.</p>}
          />
        )}
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}

/** Helper for other panels: the permanent stage that grants the given ammunition. */
export function ammoResearchStage(ammoId: string) {
  return getFeatureStage(`ammo:${ammoId}`);
}
