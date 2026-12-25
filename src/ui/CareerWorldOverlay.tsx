// Screen-space overlay for Career world markers (resource nodes, extraction
// teams) and the base deployment cinematic. Positions are updated directly via
// refs in a single requestAnimationFrame loop so React re-renders never drive
// camera-following UI.

import { useEffect, useRef, type RefObject } from 'react';
import type { GameSession, CareerHudInfo } from '../session';
import { useCareer } from '../Game/Career/careerService';
import { CAREER_RESOURCES } from '../Game/Career/config';

interface CareerWorldOverlayProps {
  sessionRef: RefObject<GameSession | null>;
  career: CareerHudInfo | null;
  active: boolean;
  onSkipConstruction: () => void;
}

const NODE_PHASE_LABEL: Record<string, string> = {
  idle: 'Idle',
  outbound: 'Outbound',
  extracting: 'Extracting',
  returning: 'Returning',
};

export function CareerWorldOverlay({ sessionRef, career, active, onSkipConstruction }: CareerWorldOverlayProps) {
  const { state } = useCareer();
  const nodeEls = useRef(new Map<string, HTMLDivElement>());
  const teamEls = useRef(new Map<number, HTMLDivElement>());
  const shipRef = useRef<HTMLDivElement>(null);
  const blueprintRef = useRef<HTMLDivElement>(null);
  const revealRef = useRef<HTMLDivElement>(null);
  const scanRef = useRef<HTMLDivElement>(null);
  const phaseLabelRef = useRef<HTMLSpanElement>(null);
  const deployAnim = career?.deployAnim ?? null;
  const deployAnimRef = useRef(deployAnim);
  deployAnimRef.current = deployAnim;

  useEffect(() => {
    let raf = 0;
    const tick = (): void => {
      raf = requestAnimationFrame(tick);
      const session = sessionRef.current;
      if (!session) return;
      const renderer = session.renderer;
      const st = session.getCareerStateForOverlay();
      if (!active || !st) return;

      for (const node of st.nodes) {
        const el = nodeEls.current.get(node.id);
        if (!el) continue;
        if (st.base.x === null) {
          el.style.display = 'none';
          continue;
        }
        const pt = renderer.worldToClient(node.x + 0.5, node.y + 0.5);
        el.style.transform = `translate(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px) translate(-50%, -50%)`;
        el.style.display = node.remaining > 0 ? '' : 'none';
      }
      for (const team of st.teams) {
        const el = teamEls.current.get(team.id);
        if (!el) continue;
        const pt = renderer.worldToClient(team.x, team.y);
        el.style.transform = `translate(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px) translate(-50%, -145%)`;
        el.dataset.phase = team.phase;
        el.style.display = team.phase === 'idle' && team.carryAmount <= 0 ? 'none' : '';
      }

      const anim = deployAnimRef.current;
      if (anim) {
        const elapsed = performance.now() - anim.startedAt;
        const p = Math.max(0, Math.min(1, elapsed / anim.durationMs));
        const tl = renderer.worldToClient(anim.baseX - 0.15, anim.baseY - 0.15);
        const br = renderer.worldToClient(anim.baseX + 4.15, anim.baseY + 4.15);
        const left = Math.min(tl.x, br.x);
        const top = Math.min(tl.y, br.y);
        const width = Math.max(24, Math.abs(br.x - tl.x));
        const height = Math.max(24, Math.abs(br.y - tl.y));
        const build = p < 0.42 ? 0 : Math.min(1, (p - 0.42) / 0.48);
        if (shipRef.current) {
          const shipP = Math.min(1, p / 0.44);
          const ease = 1 - Math.pow(1 - shipP, 3);
          const startX = left + width * 0.5 - width * 2.4;
          const startY = top - height * 2.2;
          const endX = left + width * 0.5;
          const endY = top - height * 0.35;
          const x = startX + (endX - startX) * ease;
          const y = startY + (endY - startY) * ease;
          shipRef.current.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${(0.72 + 0.28 * ease).toFixed(3)})`;
          shipRef.current.style.opacity = `${Math.max(0, Math.min(1, p < 0.06 ? p / 0.06 : p > 0.4 ? 1 - (p - 0.4) / 0.1 : 1)).toFixed(2)}`;
        }
        if (blueprintRef.current) {
          blueprintRef.current.style.left = `${left.toFixed(1)}px`;
          blueprintRef.current.style.top = `${top.toFixed(1)}px`;
          blueprintRef.current.style.width = `${width.toFixed(1)}px`;
          blueprintRef.current.style.height = `${height.toFixed(1)}px`;
          blueprintRef.current.style.opacity = `${(p < 0.16 ? p / 0.16 : 1 - build * 0.36).toFixed(2)}`;
        }
        if (revealRef.current) {
          revealRef.current.style.left = `${left.toFixed(1)}px`;
          revealRef.current.style.top = `${top.toFixed(1)}px`;
          revealRef.current.style.width = `${(width * build).toFixed(1)}px`;
          revealRef.current.style.height = `${height.toFixed(1)}px`;
          revealRef.current.style.opacity = `${build > 0 ? 0.88 : 0}`;
        }
        if (scanRef.current) {
          scanRef.current.style.left = `${(left + width * build).toFixed(1)}px`;
          scanRef.current.style.top = `${top.toFixed(1)}px`;
          scanRef.current.style.height = `${height.toFixed(1)}px`;
          scanRef.current.style.opacity = `${build > 0 && build < 1 ? 1 : 0}`;
        }
        if (phaseLabelRef.current) {
          phaseLabelRef.current.textContent = p < 0.16 ? 'Command ship approaching selected site' : p < 0.42 ? 'Holographic construction projection' : p < 0.9 ? 'Materialising command base' : 'Base systems online';
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, sessionRef]);

  if (!active || !state.base.deployed) return null;
  const deploy = Boolean(deployAnim);

  return (
    <div className={`career-world-layer ${deploy ? 'is-deploying' : ''}`} aria-hidden={deploy ? undefined : true}>
      <div className="cwl-nodes">
        {state.nodes.map((node) => {
          const def = CAREER_RESOURCES[node.resource];
          if (!def) return null;
          return (
            <div
              key={node.id}
              ref={(el) => {
                if (el) nodeEls.current.set(node.id, el);
                else nodeEls.current.delete(node.id);
              }}
              className={`cwl-node ${node.remaining <= 0 ? 'depleted' : ''}`}
              style={{ ['--res-color' as string]: def.color }}
            >
              <i aria-hidden="true" />
              <span>
                <b>{def.name}</b>
                <em>{Math.max(0, Math.round(node.remaining))}</em>
              </span>
            </div>
          );
        })}
      </div>
      <div className="cwl-teams">
        {state.teams.map((team) => {
          const label = team.phase === 'idle' ? 'Idle' : NODE_PHASE_LABEL[team.phase] ?? team.phase;
          return (
            <div
              key={team.id}
              ref={(el) => {
                if (el) teamEls.current.set(team.id, el);
                else teamEls.current.delete(team.id);
              }}
              className="cwl-team"
              data-phase={team.phase}
            >
              <i aria-hidden="true" />
              <span>
                <b>Team {team.id}</b>
                <em>
                  {label}
                  {team.carryAmount > 0.5 ? ` · ${Math.round(team.carryAmount)}/${Math.round(team.carryCapacity)}` : ''}
                </em>
              </span>
            </div>
          );
        })}
      </div>

      {deploy && deployAnim && (
        <>
          <div className="cwl-blueprint" ref={blueprintRef}>
            <span className="cwl-corner tl" />
            <span className="cwl-corner tr" />
            <span className="cwl-corner bl" />
            <span className="cwl-corner br" />
            <span className="cwl-blueprint-label">BLUEPRINT · COMMAND BASE</span>
          </div>
          <div className="cwl-reveal" ref={revealRef} />
          <div className="cwl-scan" ref={scanRef} />
          <div className="cwl-ship" ref={shipRef}>
            <svg viewBox="0 0 96 64" width="96" height="64" aria-hidden="true">
              <path d="M48 4L92 58H62L48 42L34 58H4Z" fill="#222a20" stroke="#a4bd70" strokeWidth="2.4" />
              <path d="M48 16v26" stroke="#dce8c2" strokeWidth="3" strokeLinecap="round" />
              <path d="M26 44l10 12M70 44L60 56" stroke="#a4bd70" strokeWidth="2" />
              <circle cx="48" cy="34" r="5" fill="#e6ffb0" />
            </svg>
            <span className="cwl-ship-thrust" aria-hidden="true" />
          </div>
          <div className="cwl-deploy-caption" role="status" aria-live="polite">
            <span className="cwl-deploy-dot" aria-hidden="true" />
            <span ref={phaseLabelRef}>Command ship approaching selected site</span>
            <button type="button" className="cwl-skip" onClick={onSkipConstruction}>
              Skip construction
            </button>
          </div>
        </>
      )}
    </div>
  );
}
