import { useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { getModManager } from '../../Game/bootstrap';
import { coreRegistry } from '../../Game/Content/coreContent';
import { mimeForFormat } from '../../Game/Assets/AssetValidator';
import { bytesToBase64 } from '../../Game/Security/Bytes';
import { SECURITY_NOTICE } from '../../Game/Mods/ModInspection';
import { customTowerTracker } from '../../Game/Achievements/CustomTowerTracker';
import { generateResearchLayout, HUB_ID, type LayoutStageInput } from '../../Game/Progression/researchLayout';
import {
  cloneDraft,
  createEmptyModDraft,
  createEnemyDraft,
  createResearchStageDraft,
  createResearchTechDraft,
  createResearchTreeDraft,
  createTowerDraft,
  exportStudioPackage,
  importStudioAsset,
  removeStudioAsset,
  researchStageDraftToDef,
  studioEntityId,
  validateStudioDraft,
  type ModDraft,
  type ResearchTreeDraft,
  type StudioAsset,
  type StudioAssetRole,
  type StudioIssue,
} from '../../Game/ModStudio/ModStudio';
import { formatCredits } from '../../engine/format';
import { IconCheck, IconClose, IconTrash, IconWarning } from '../common/icons';

type StudioTab = 'manifest' | 'towers' | 'enemies' | 'research' | 'assets' | 'export';

const TABS: Array<{ id: StudioTab; label: string }> = [
  { id: 'manifest', label: 'Mod details' },
  { id: 'towers', label: 'Towers' },
  { id: 'enemies', label: 'Enemies' },
  { id: 'research', label: 'Research tree' },
  { id: 'assets', label: 'Assets' },
  { id: 'export', label: 'Export & install' },
];

const POLICY_CHOICES = [
  ['closest', 'Closest'],
  ['strongest', 'Strongest'],
  ['weakest', 'Weakest'],
  ['fastest', 'Fastest'],
  ['siege_first', 'Siege first'],
] as const;

const FAMILY_CHOICES = ['kinetic', 'laser', 'plasma', 'flame', 'cryo', 'saw', 'wind'];

interface StudioFieldProps {
  label: string;
  children: ReactNode;
  hint?: string;
  wide?: boolean;
}

function StudioField({ label, children, hint, wide }: StudioFieldProps) {
  return (
    <label className={`studio-field ${wide ? 'wide' : ''}`}>
      <span>{label}</span>
      {children}
      {hint && <em>{hint}</em>}
    </label>
  );
}

function assetUrl(asset: StudioAsset | undefined | null): string | null {
  if (!asset) return null;
  return `data:${mimeForFormat(asset.format)};base64,${bytesToBase64(asset.bytes)}`;
}

function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function downloadTextFile(filename: string, text: string, mime = 'application/json'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

interface ModStudioProps {
  onClose: () => void;
}

export function ModStudio({ onClose }: ModStudioProps) {
  const manager = useMemo(() => getModManager(), []);
  const [draft, setDraft] = useState<ModDraft>(() => createEmptyModDraft());
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const [tab, setTab] = useState<StudioTab>('manifest');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad' | 'info'; text: string } | null>(null);
  const [assetIssues, setAssetIssues] = useState<string[]>([]);

  const [selectedTower, setSelectedTower] = useState(0);
  const [selectedEnemy, setSelectedEnemy] = useState(0);
  const [selectedTech, setSelectedTech] = useState(0);
  const [selectedTree, setSelectedTree] = useState(0);
  const [selectedStage, setSelectedStage] = useState(0);
  const [selectedNode, setSelectedNode] = useState(0);
  const [assetRole, setAssetRole] = useState<StudioAssetRole>('icon');
  const [studioAck, setStudioAck] = useState(false);
  const [installFeedback, setInstallFeedback] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);

  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ index: number; dx: number; dy: number } | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !dragRef.current) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const mutate = (fn: (d: ModDraft) => void): void => {
    setDraft((prev) => {
      const next = cloneDraft(prev);
      fn(next);
      return next;
    });
  };

  const issues = useMemo(() => validateStudioDraft(draft), [draft]);
  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  const assets = Object.values(draft.assets);

  const coreTechs = coreRegistry.research.techs();
  const coreProjectiles = coreRegistry.projectiles.all();
  const techOptions = useMemo(() => {
    const out: Array<{ id: string; name: string; source: string }> = [];
    const seen = new Set<string>();
    for (const t of draft.researchTechs) {
      const id = studioEntityId(t.id);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ id, name: t.name || id, source: 'Studio' });
    }
    for (const t of coreTechs) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      out.push({ id: t.id, name: t.name, source: 'Core' });
    }
    return out;
  }, [draft.researchTechs, coreTechs]);

  const stageOptions = useMemo(() => {
    const out: Array<{ id: string; name: string; source: string }> = [];
    const seen = new Set<string>();
    for (const s of draft.researchStages) {
      const id = studioEntityId(s.id);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ id, name: s.name || id, source: 'This mod' });
    }
    for (const rec of coreRegistry.research.allRecords()) {
      if (rec.kind !== 'stage' || seen.has(rec.id)) continue;
      seen.add(rec.id);
      out.push({ id: rec.id, name: rec.def.name, source: rec.origin === 'core' ? 'Core' : `Mod ${rec.modId ?? rec.sourceId}` });
    }
    return out;
  }, [draft.researchStages]);

  const stageLayout = useMemo(() => {
    const inputs: LayoutStageInput[] = [];
    for (const rec of coreRegistry.research.allRecords()) {
      if (rec.kind !== 'stage') continue;
      const def = rec.def as unknown as { category?: string; prerequisites?: string[]; positionHint?: LayoutStageInput['positionHint'] };
      inputs.push({ id: rec.id, category: def.category ?? 'general', origin: rec.origin, modId: rec.modId, sourceId: rec.sourceId, prerequisites: def.prerequisites, positionHint: def.positionHint });
    }
    for (const stage of draft.researchStages) {
      const def = researchStageDraftToDef(stage);
      inputs.push({
        id: String(def.id),
        category: String(def.category ?? 'general'),
        origin: 'custom',
        modId: studioEntityId(draft.manifest.id),
        sourceId: studioEntityId(draft.manifest.id),
        prerequisites: (def.prerequisites as string[] | undefined) ?? [],
        positionHint: def.positionHint as LayoutStageInput['positionHint'],
      });
    }
    return generateResearchLayout(inputs);
  }, [draft.researchStages, draft.manifest.id]);
  const stageLayoutNodes = useMemo(() => new Map(stageLayout.nodes.map((n) => [n.id, n])), [stageLayout]);

  // -------------------------------------------------------------------------
  // Draft operations
  // -------------------------------------------------------------------------

  const addTower = (): void => {
    const working = cloneDraft(draftRef.current);
    let n = working.towers.length + 1;
    const taken = new Set(working.towers.map((t) => studioEntityId(t.id)));
    while (taken.has(`custom:custom-tower-${n}`)) n++;
    const tower = createTowerDraft(n);
    working.towers.push(tower);
    setDraft(working);
    setSelectedTower(working.towers.length - 1);
    // Creating a tower in the local Mod Studio counts as a creation (not an install).
    customTowerTracker.recordStudioCreations([studioEntityId(tower.id)]);
    setNotice({ tone: 'info', text: `Created ${tower.name}. Edit its properties, then export or install when ready.` });
  };

  const addEnemy = (): void => {
    const working = cloneDraft(draftRef.current);
    let n = working.enemies.length + 1;
    const taken = new Set(working.enemies.map((e) => studioEntityId(e.id)));
    while (taken.has(`custom:custom-enemy-${n}`)) n++;
    working.enemies.push(createEnemyDraft(n));
    setDraft(working);
    setSelectedEnemy(working.enemies.length - 1);
  };

  const addTech = (): void => {
    const working = cloneDraft(draftRef.current);
    let n = working.researchTechs.length + 1;
    const taken = new Set(working.researchTechs.map((t) => studioEntityId(t.id)));
    while (taken.has(`custom:custom-tech-${n}`)) n++;
    working.researchTechs.push(createResearchTechDraft(n));
    setDraft(working);
    setSelectedTech(working.researchTechs.length - 1);
    setTab('research');
  };

  const addTree = (): void => {
    const working = cloneDraft(draftRef.current);
    let n = working.researchTrees.length + 1;
    const taken = new Set(working.researchTrees.map((t) => studioEntityId(t.id)));
    while (taken.has(`custom:custom-tree-${n}`)) n++;
    working.researchTrees.push(createResearchTreeDraft(n));
    setDraft(working);
    setSelectedTree(working.researchTrees.length - 1);
    setSelectedNode(0);
    setTab('research');
  };

  const addStage = (): void => {
    const working = cloneDraft(draftRef.current);
    let n = working.researchStages.length + 1;
    const taken = new Set(working.researchStages.map((t) => studioEntityId(t.id)));
    while (taken.has(`custom:custom-research-${n}`)) n++;
    working.researchStages.push(createResearchStageDraft(n));
    setDraft(working);
    setSelectedStage(working.researchStages.length - 1);
    setTab('research');
    setNotice({ tone: 'info', text: 'Created a research stage. Set its icon, prerequisites and effects, then check the procedural preview.' });
  };

  const importAsset = async (file: File | undefined, role: StudioAssetRole, apply?: (target: ModDraft, asset: StudioAsset) => void): Promise<void> => {
    if (!file) return;
    setAssetIssues([]);
    setBusy('asset');
    try {
      if (file.size > 2 * 1024 * 1024) {
        setAssetIssues([`${file.name}: file exceeds the 2 MB asset limit.`]);
        return;
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const working = cloneDraft(draftRef.current);
      const result = await importStudioAsset(working, { name: file.name, bytes }, role);
      if (!result.ok || !result.asset) {
        setAssetIssues(result.issues);
        return;
      }
      apply?.(working, result.asset);
      setDraft(working);
      setAssetIssues(result.warnings);
      setNotice({
        tone: 'good',
        text: `Imported ${result.asset.path} (${result.asset.format.toUpperCase()} · ${result.asset.width ?? '?'}×${result.asset.height ?? '?'}${result.asset.sanitized ? ' · sanitised' : ''}).`,
      });
    } catch (err) {
      setAssetIssues([err instanceof Error ? err.message : String(err)]);
    } finally {
      setBusy(null);
    }
  };

  const importLibraryFiles = async (files: FileList | null): Promise<void> => {
    if (!files || files.length === 0) return;
    setAssetIssues([]);
    setBusy('asset');
    const working = cloneDraft(draftRef.current);
    const problems: string[] = [];
    let imported = 0;
    for (const file of Array.from(files).slice(0, 20)) {
      if (file.size > 2 * 1024 * 1024) {
        problems.push(`${file.name}: file exceeds the 2 MB asset limit.`);
        continue;
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const result = await importStudioAsset(working, { name: file.name, bytes }, assetRole);
      if (result.ok) {
        imported++;
        for (const w of result.warnings) problems.push(`${file.name}: ${w}`);
      } else {
        for (const i of result.issues) problems.push(`${file.name}: ${i}`);
      }
    }
    setDraft(working);
    setAssetIssues(problems);
    setBusy(null);
    if (imported > 0) setNotice({ tone: 'good', text: `Imported ${imported} asset(s). Assign them to towers/enemies or use them as previews.` });
  };

  const selectFiles = (event: ChangeEvent<HTMLInputElement>): File[] => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    return files;
  };

  // -------------------------------------------------------------------------
  // Export & install
  // -------------------------------------------------------------------------

  const recordCreations = (): void => {
    const ids = draftRef.current.towers.map((t) => studioEntityId(t.id));
    if (ids.length > 0) customTowerTracker.recordStudioCreations(ids);
  };

  const downloadPackage = async (): Promise<void> => {
    setBusy('export');
    setInstallFeedback(null);
    try {
      const result = await exportStudioPackage(draftRef.current, Date.now());
      if (!result.ok || !result.json || !result.filename) {
        setInstallFeedback({ tone: 'bad', text: `Fix the validation errors before exporting: ${result.issues.filter((i) => i.severity === 'error').map((i) => i.message).slice(0, 3).join('; ')}` });
        return;
      }
      downloadTextFile(result.filename, result.json);
      recordCreations();
      setInstallFeedback({ tone: 'good', text: `Exported ${result.filename} (${(result.json.length / 1024).toFixed(1)} KB). Import it through Mod Manager → Add content → Import package file to install it again.` });
      setNotice({ tone: 'good', text: 'Package downloaded. Standard manifest.json, domain JSON files and assets are inside.' });
    } catch (err) {
      setInstallFeedback({ tone: 'bad', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  const installNow = async (): Promise<void> => {
    if (!studioAck) {
      setInstallFeedback({ tone: 'bad', text: 'Acknowledge the security notice before installing the package.' });
      return;
    }
    setBusy('install');
    setInstallFeedback(null);
    try {
      const exported = await exportStudioPackage(draftRef.current);
      if (!exported.ok || !exported.files) {
        setInstallFeedback({ tone: 'bad', text: `Fix the validation errors before installing: ${exported.issues.filter((i) => i.severity === 'error').map((i) => i.message).slice(0, 3).join('; ')}` });
        return;
      }
      const inspected = await manager.inspectLocalFiles(exported.files, { displaySource: exported.filename ?? 'Mod Studio package', sourceUrl: `studio://${studioEntityId(draftRef.current.manifest.id)}` });
      if (!inspected.ok) {
        setInstallFeedback({ tone: 'bad', text: inspected.issues.map((i) => i.message).join('; ') });
        return;
      }
      if (!inspected.inspection.canInstall) {
        setInstallFeedback({ tone: 'bad', text: inspected.inspection.issues.filter((i) => i.severity === 'error').map((i) => i.message).join('; ') || 'Package inspection failed.' });
        return;
      }
      const existing = manager.getMod(inspected.inspection.manifest.id);
      if (existing) {
        setInstallFeedback({ tone: 'bad', text: `"${inspected.inspection.manifest.name}" is already installed (v${existing.manifest.version}). Remove it in Mod Manager before reinstalling an updated package.` });
        return;
      }
      const installed = await manager.install(inspected.inspection, { acknowledgeSecurity: true });
      if (!installed.ok) {
        setInstallFeedback({ tone: 'bad', text: installed.issues[0]?.message ?? 'Installation failed.' });
        return;
      }
      recordCreations();
      setInstallFeedback({
        tone: 'good',
        text: `Installed ${inspected.inspection.manifest.name} v${inspected.inspection.manifest.version} as custom content. Fingerprint ${installed.fingerprint ?? inspected.inspection.fingerprint}. New custom towers appear in the Build panel → Mod towers.`,
      });
    } catch (err) {
      setInstallFeedback({ tone: 'bad', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  // -------------------------------------------------------------------------
  // Research tree helpers
  // -------------------------------------------------------------------------

  const tree: ResearchTreeDraft | undefined = draft.researchTrees[selectedTree];
  const nodeIndex = tree ? Math.max(0, Math.min(selectedNode, tree.nodes.length - 1)) : 0;
  const node = tree && tree.nodes.length > 0 ? tree.nodes[nodeIndex] : undefined;

  const nodeTechLabel = (techId: string): string => {
    const canonical = techId.includes(':') ? techId : `core:${techId}`;
    const local = draft.researchTechs.find((t) => studioEntityId(t.id) === canonical);
    if (local) return local.name || canonical;
    const core = coreTechs.find((t) => t.id === canonical);
    return core?.name ?? canonical;
  };

  const treeLines = (): Array<{ key: string; x1: number; y1: number; x2: number; y2: number }> => {
    if (!tree) return [];
    const lines: Array<{ key: string; x1: number; y1: number; x2: number; y2: number }> = [];
    const center = (x: number, y: number) => ({ x: x + 78, y: y + 26 });
    tree.nodes.forEach((n, ni) => {
      for (const prereq of n.prerequisites) {
        const fromIndex = tree.nodes.findIndex((p) => (p.techId.includes(':') ? p.techId : `core:${p.techId}`) === (prereq.includes(':') ? prereq : `core:${prereq}`));
        if (fromIndex < 0) continue;
        const from = center(tree.nodes[fromIndex].x, tree.nodes[fromIndex].y);
        const to = center(n.x, n.y);
        lines.push({ key: `${fromIndex}-${ni}-${prereq}`, x1: from.x, y1: from.y, x2: to.x, y2: to.y });
      }
    });
    return lines;
  };

  const onCanvasPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    if (!drag || !canvas || !tree) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.round(Math.max(0, Math.min(Math.max(0, canvas.clientWidth - 164), e.clientX - rect.left - drag.dx)));
    const y = Math.round(Math.max(0, Math.min(Math.max(0, canvas.clientHeight - 62), e.clientY - rect.top - drag.dy)));
    mutate((d) => {
      const target = d.researchTrees[selectedTree]?.nodes[drag.index];
      if (target) {
        target.x = x;
        target.y = y;
      }
    });
  };

  const stopDrag = (): void => {
    dragRef.current = null;
  };

  const addTreeNode = (): void => {
    if (!tree || !treeOptionsForNodes().length) {
      setNotice({ tone: 'bad', text: 'Add a research technology first, then add nodes to the tree.' });
      return;
    }
    const options = treeOptionsForNodes();
    const existing = new Set(tree.nodes.map((n) => n.techId));
    const preferredTech = options.find((o) => !existing.has(o.id))?.id ?? options[0].id;
    const parentTech = node?.techId;
    const count = tree.nodes.length;
    mutate((d) => {
      const target = d.researchTrees[selectedTree];
      if (!target) return;
      target.nodes.push({
        techId: preferredTech,
        prerequisites: parentTech && parentTech !== preferredTech ? [parentTech] : [],
        cost: 50,
        x: 28 + (count % 4) * 52,
        y: 28 + (count % 3) * 104,
      });
    });
    setSelectedNode(count);
  };

  const treeOptionsForNodes = (): Array<{ id: string; name: string }> =>
    techOptions.map((t) => ({ id: t.id, name: t.name }));

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  const tower = draft.towers[selectedTower];
  const enemy = draft.enemies[selectedEnemy];
  const tech = draft.researchTechs[selectedTech];

  const stage = draft.researchStages[Math.max(0, Math.min(selectedStage, draft.researchStages.length - 1))];

  const issueRow = (issue: StudioIssue, i: number) => (
    <li key={`${issue.message}-${i}`} className={`mm-issue ${issue.severity}`}>
      <span className="mm-issue-dot" aria-hidden="true" />
      <span>{issue.message}</span>
    </li>
  );

  return (
    <div className="modal-overlay community-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal studio-modal panel-frame" role="dialog" aria-modal="true" aria-labelledby="mod-studio-title">
        <header className="modal-head">
          <div>
            <p className="overline">Create custom content</p>
            <h2 id="mod-studio-title">Mod Studio</h2>
            <p className="modal-sub">
              Visually design towers, enemies, research trees and assets. Everything exports as standard mod JSON and installs through the normal Mod Loader as <code>custom:</code> content.
            </p>
          </div>
          <div className="modal-head-actions">
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close Mod Studio">
              <IconClose size={19} />
            </button>
          </div>
        </header>

        <div className="mm-tabs studio-tabs" role="tablist" aria-label="Mod Studio sections">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`mm-tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
              {t.label}
              {t.id === 'towers' && draft.towers.length > 0 && <span className="mm-count">{draft.towers.length}</span>}
              {t.id === 'enemies' && draft.enemies.length > 0 && <span className="mm-count">{draft.enemies.length}</span>}
              {t.id === 'research' && (draft.researchTrees.length + draft.researchStages.length) > 0 && <span className="mm-count">{draft.researchTrees.length + draft.researchStages.length}</span>}
              {t.id === 'assets' && assets.length > 0 && <span className="mm-count">{assets.length}</span>}
            </button>
          ))}
        </div>

        {notice && (
          <div className={`mm-notice ${notice.tone}`} role="status">
            {notice.text}
            <button type="button" className="icon-btn small" onClick={() => setNotice(null)} aria-label="Dismiss message">
              <IconClose size={14} />
            </button>
          </div>
        )}

        {(errors.length > 0 || warnings.length > 0) && (
          <div className="studio-issue-bar" role="status">
            {errors.length > 0 && (
              <span className="mm-badge bad">
                <IconWarning size={12} /> {errors.length} error{errors.length === 1 ? '' : 's'}
              </span>
            )}
            {warnings.length > 0 && <span className="mm-badge warn">{warnings.length} warning{warnings.length === 1 ? '' : 's'}</span>}
            <span className="mm-muted">
              {errors[0]?.message ?? warnings[0]?.message ?? 'Draft validates cleanly.'}
              {(errors.length > 1 || warnings.length > 1) && ' See Export & install for the full list.'}
            </span>
          </div>
        )}

        <div className="mm-body studio-body" role="tabpanel">
          {tab === 'manifest' && (
            <div className="mm-tab-panel">
              <h3 className="mm-section-title">Mod details</h3>
              <p className="mm-help">These fields become the package manifest. The mod id must stay in the <code>custom:</code> namespace for locally authored content; ids are stable across exports.</p>
              <div className="studio-grid">
                <StudioField label="Mod name" wide>
                  <input className="mm-input" value={draft.manifest.name} onChange={(e) => mutate((d) => void (d.manifest.name = e.target.value))} />
                </StudioField>
                <StudioField label="Mod id" hint="e.g. custom:my-mod">
                  <input className="mm-input" value={draft.manifest.id} onChange={(e) => mutate((d) => void (d.manifest.id = e.target.value))} />
                </StudioField>
                <StudioField label="Version" hint="Semantic version, e.g. 1.0.0">
                  <input className="mm-input" value={draft.manifest.version} onChange={(e) => mutate((d) => void (d.manifest.version = e.target.value))} />
                </StudioField>
                <StudioField label="Author">
                  <input className="mm-input" value={draft.manifest.author} onChange={(e) => mutate((d) => void (d.manifest.author = e.target.value))} />
                </StudioField>
                <StudioField label="License">
                  <input className="mm-input" value={draft.manifest.license} placeholder="e.g. CC BY 4.0" onChange={(e) => mutate((d) => void (d.manifest.license = e.target.value))} />
                </StudioField>
                <StudioField label="Game version">
                  <input className="mm-input" value={draft.manifest.gameVersion} onChange={(e) => mutate((d) => void (d.manifest.gameVersion = e.target.value))} />
                </StudioField>
                <StudioField label="Source repository (optional)" wide>
                  <input className="mm-input" value={draft.manifest.repository} placeholder="https://github.com/you/your-mod" onChange={(e) => mutate((d) => void (d.manifest.repository = e.target.value))} />
                </StudioField>
                <StudioField label="Description" wide>
                  <textarea className="mm-input" rows={3} value={draft.manifest.description} onChange={(e) => mutate((d) => void (d.manifest.description = e.target.value))} />
                </StudioField>
              </div>

              <div className="studio-summary-grid">
                <div className="studio-summary-card">
                  <b>{draft.towers.length}</b>
                  <span>Custom towers</span>
                </div>
                <div className="studio-summary-card">
                  <b>{draft.enemies.length}</b>
                  <span>Custom enemies</span>
                </div>
                <div className="studio-summary-card">
                  <b>{draft.researchTechs.length + draft.researchTrees.length + draft.researchStages.length}</b>
                  <span>Research definitions</span>
                </div>
                <div className="studio-summary-card">
                  <b>{assets.length}</b>
                  <span>Imported assets</span>
                </div>
              </div>
              <div className="btn-row">
                <button type="button" className="btn secondary" onClick={addTower}>
                  + New tower
                </button>
                <button type="button" className="btn secondary" onClick={addEnemy}>
                  + New enemy
                </button>
                <button type="button" className="btn secondary" onClick={addTech}>
                  + New research tech
                </button>
              </div>
            </div>
          )}

          {tab === 'towers' && (
            <div className="mm-tab-panel">
              <div className="studio-split">
                <aside className="studio-list" aria-label="Draft towers">
                  <button type="button" className="btn secondary small" onClick={addTower}>
                    + New tower
                  </button>
                  {draft.towers.map((t, i) => (
                    <button key={i} type="button" className={`studio-list-item ${i === selectedTower ? 'active' : ''}`} onClick={() => setSelectedTower(i)}>
                      <b>{t.name || 'Unnamed tower'}</b>
                      <code>{studioEntityId(t.id)}</code>
                    </button>
                  ))}
                  {draft.towers.length === 0 && <p className="mm-muted">No towers yet. Create one to configure its name, art, damage, range, attack speed, cost, targeting, projectile, upgrades, research requirement and special abilities.</p>}
                </aside>
                <div className="studio-editor">
                  {tower && (
                    <>
                      <div className="studio-editor-head">
                        <div>
                          <h3>{tower.name || 'Unnamed tower'}</h3>
                          <code>{studioEntityId(tower.id)}</code>
                        </div>
                        <button
                          type="button"
                          className="btn danger small"
                          onClick={() => {
                            mutate((d) => {
                              d.towers.splice(selectedTower, 1);
                            });
                            setSelectedTower(Math.max(0, selectedTower - 1));
                          }}
                        >
                          <IconTrash size={14} /> Delete tower
                        </button>
                      </div>

                      <h4>Identity & description</h4>
                      <div className="studio-grid">
                        <StudioField label="Name">
                          <input className="mm-input" value={tower.name} onChange={(e) => mutate((d) => void (d.towers[selectedTower].name = e.target.value))} />
                        </StudioField>
                        <StudioField label="Entity id" hint="Minted as custom:<id>">
                          <input className="mm-input" value={tower.id} onChange={(e) => mutate((d) => void (d.towers[selectedTower].id = e.target.value))} />
                        </StudioField>
                        <StudioField label="Description" wide>
                          <textarea className="mm-input" rows={2} value={tower.description} onChange={(e) => mutate((d) => void (d.towers[selectedTower].description = e.target.value))} />
                        </StudioField>
                      </div>

                      <h4>Combat stats</h4>
                      <div className="studio-grid four">
                        <StudioField label="Damage">
                          <input type="number" className="mm-input" min={0} step={0.5} value={tower.damage} onChange={(e) => mutate((d) => void (d.towers[selectedTower].damage = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Range (cells)">
                          <input type="number" className="mm-input" min={0.5} max={100} step={0.1} value={tower.range} onChange={(e) => mutate((d) => void (d.towers[selectedTower].range = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Fire rate (/s)">
                          <input type="number" className="mm-input" min={0.05} step={0.1} value={tower.fireRate} onChange={(e) => mutate((d) => void (d.towers[selectedTower].fireRate = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Cost (credits)">
                          <input type="number" className="mm-input" min={0} step={5} value={tower.cost} onChange={(e) => mutate((d) => void (d.towers[selectedTower].cost = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Armour penetration" hint="0–1">
                          <input type="number" className="mm-input" min={0} max={1} step={0.05} value={tower.armorPen} onChange={(e) => mutate((d) => void (d.towers[selectedTower].armorPen = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Weapon family">
                          <select className="mm-input" value={tower.family} onChange={(e) => mutate((d) => void (d.towers[selectedTower].family = e.target.value))}>
                            {FAMILY_CHOICES.map((f) => (
                              <option key={f} value={f}>
                                {f}
                              </option>
                            ))}
                          </select>
                        </StudioField>
                        <StudioField label="Targeting behaviour">
                          <select className="mm-input" value={tower.targeting} onChange={(e) => mutate((d) => void (d.towers[selectedTower].targeting = e.target.value))}>
                            {POLICY_CHOICES.map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </StudioField>
                        <StudioField label="Colour">
                          <input className="mm-input" value={tower.color} placeholder="#ffd166" onChange={(e) => mutate((d) => void (d.towers[selectedTower].color = e.target.value))} />
                        </StudioField>
                      </div>
                      <div className="studio-check-row">
                        <label className="mm-check">
                          <input type="checkbox" checked={tower.canHitAir} onChange={(e) => mutate((d) => void (d.towers[selectedTower].canHitAir = e.target.checked))} />
                          <span>Can target aircraft</span>
                        </label>
                        <label className="mm-check">
                          <input type="checkbox" checked={tower.requiresLos} onChange={(e) => mutate((d) => void (d.towers[selectedTower].requiresLos = e.target.checked))} />
                          <span>Requires line of sight</span>
                        </label>
                      </div>

                      <h4>Projectile, upgrades, research & abilities</h4>
                      <div className="studio-grid">
                        <StudioField label="Projectile">
                          <select className="mm-input" value={tower.projectileRef} onChange={(e) => mutate((d) => void (d.towers[selectedTower].projectileRef = e.target.value))}>
                            <option value="">None (instant / beam)</option>
                            {coreProjectiles.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.id})
                              </option>
                            ))}
                            {tower.projectileRef && !coreProjectiles.some((p) => p.id === tower.projectileRef) && <option value={tower.projectileRef}>{tower.projectileRef}</option>}
                          </select>
                        </StudioField>
                        <StudioField label="Research requirement">
                          <select className="mm-input" value={tower.researchRef} onChange={(e) => mutate((d) => void (d.towers[selectedTower].researchRef = e.target.value))}>
                            <option value="">None</option>
                            {techOptions.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name} ({t.source})
                              </option>
                            ))}
                            {tower.researchRef && !techOptions.some((t) => t.id === tower.researchRef) && <option value={tower.researchRef}>{tower.researchRef}</option>}
                          </select>
                        </StudioField>
                        <StudioField label="Upgrade path" hint="Comma-separated tier names (shown in the upgrade panel)" wide>
                          <input
                            className="mm-input"
                            value={tower.upgradePath}
                            placeholder="Mk I, Mk II, Mk III"
                            onChange={(e) => mutate((d) => void (d.towers[selectedTower].upgradePath = e.target.value))}
                          />
                        </StudioField>
                        <StudioField label="Special abilities" hint="Comma-separated ability ids, e.g. core:chill, core:splash, core:burn" wide>
                          <input
                            className="mm-input"
                            value={tower.abilities}
                            placeholder="core:splash"
                            onChange={(e) => mutate((d) => void (d.towers[selectedTower].abilities = e.target.value))}
                          />
                        </StudioField>
                      </div>

                      <h4>Custom images</h4>
                      <div className="studio-grid">
                        <StudioField label="Icon" hint="PNG, JPEG or SVG — imported assets are validated and SVG is sanitised">
                          <select className="mm-input" value={tower.iconAsset} onChange={(e) => mutate((d) => void (d.towers[selectedTower].iconAsset = e.target.value))}>
                            <option value="">No custom icon (procedural fallback)</option>
                            {assets.map((a) => (
                              <option key={a.path} value={a.path}>
                                {a.path}
                              </option>
                            ))}
                          </select>
                          <input
                            type="file"
                            className="studio-file"
                            accept="image/png,image/jpeg,image/svg+xml"
                            aria-label="Upload tower icon"
                            onChange={(e) => {
                              const [file] = selectFiles(e);
                              void importAsset(file, 'icon', (d, asset) => {
                                d.towers[selectedTower].iconAsset = asset.path;
                              });
                            }}
                          />
                        </StudioField>
                        <StudioField label="Texture">
                          <select className="mm-input" value={tower.textureAsset} onChange={(e) => mutate((d) => void (d.towers[selectedTower].textureAsset = e.target.value))}>
                            <option value="">No custom texture (uses icon / procedural art)</option>
                            {assets.map((a) => (
                              <option key={a.path} value={a.path}>
                                {a.path}
                              </option>
                            ))}
                          </select>
                          <input
                            type="file"
                            className="studio-file"
                            accept="image/png,image/jpeg,image/svg+xml"
                            aria-label="Upload tower texture"
                            onChange={(e) => {
                              const [file] = selectFiles(e);
                              void importAsset(file, 'texture', (d, asset) => {
                                d.towers[selectedTower].textureAsset = asset.path;
                              });
                            }}
                          />
                        </StudioField>
                      </div>
                      {(tower.iconAsset || tower.textureAsset) && (
                        <div className="studio-preview-row">
                          {tower.iconAsset && draft.assets[tower.iconAsset] && (
                            <div className="studio-preview">
                              <img src={assetUrl(draft.assets[tower.iconAsset]) ?? undefined} alt="Tower icon preview" />
                              <span>Icon · {tower.iconAsset}</span>
                            </div>
                          )}
                          {tower.textureAsset && draft.assets[tower.textureAsset] && (
                            <div className="studio-preview">
                              <img src={assetUrl(draft.assets[tower.textureAsset]) ?? undefined} alt="Tower texture preview" />
                              <span>Texture · {tower.textureAsset}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'enemies' && (
            <div className="mm-tab-panel">
              <div className="studio-split">
                <aside className="studio-list" aria-label="Draft enemies">
                  <button type="button" className="btn secondary small" onClick={addEnemy}>
                    + New enemy
                  </button>
                  {draft.enemies.map((e, i) => (
                    <button key={i} type="button" className={`studio-list-item ${i === selectedEnemy ? 'active' : ''}`} onClick={() => setSelectedEnemy(i)}>
                      <b>{e.name || 'Unnamed enemy'}</b>
                      <code>{studioEntityId(e.id)}</code>
                    </button>
                  ))}
                  {draft.enemies.length === 0 && <p className="mm-muted">No enemies yet. Create one to configure its health, speed, armour, bounty, attack, size, threat and art. Enemies without a wave spawn rule are available to scripts and custom game modes.</p>}
                </aside>
                <div className="studio-editor">
                  {enemy && (
                    <>
                      <div className="studio-editor-head">
                        <div>
                          <h3>{enemy.name || 'Unnamed enemy'}</h3>
                          <code>{studioEntityId(enemy.id)}</code>
                        </div>
                        <button
                          type="button"
                          className="btn danger small"
                          onClick={() => {
                            mutate((d) => {
                              d.enemies.splice(selectedEnemy, 1);
                            });
                            setSelectedEnemy(Math.max(0, selectedEnemy - 1));
                          }}
                        >
                          <IconTrash size={14} /> Delete enemy
                        </button>
                      </div>
                      <div className="studio-grid">
                        <StudioField label="Name">
                          <input className="mm-input" value={enemy.name} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].name = e.target.value))} />
                        </StudioField>
                        <StudioField label="Entity id">
                          <input className="mm-input" value={enemy.id} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].id = e.target.value))} />
                        </StudioField>
                        <StudioField label="Role">
                          <input className="mm-input" value={enemy.role} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].role = e.target.value))} />
                        </StudioField>
                        <StudioField label="Threat">
                          <input type="number" className="mm-input" min={0} step={1} value={enemy.threat} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].threat = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Description" wide>
                          <textarea className="mm-input" rows={2} value={enemy.description} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].description = e.target.value))} />
                        </StudioField>
                      </div>
                      <h4>Stats</h4>
                      <div className="studio-grid four">
                        <StudioField label="Health (HP)">
                          <input type="number" className="mm-input" min={1} step={10} value={enemy.hp} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].hp = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Speed (cells/s)">
                          <input type="number" className="mm-input" min={0.01} step={0.05} value={enemy.speed} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].speed = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Armour" hint="0–1">
                          <input type="number" className="mm-input" min={0} max={1} step={0.05} value={enemy.armor} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].armor = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Bounty (credits)">
                          <input type="number" className="mm-input" min={0} step={1} value={enemy.reward} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].reward = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Base damage">
                          <input type="number" className="mm-input" min={0} step={1} value={enemy.baseDamage} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].baseDamage = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Attack interval (s)">
                          <input type="number" className="mm-input" min={0.01} step={0.1} value={enemy.attackInterval} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].attackInterval = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Attack range (cells)">
                          <input type="number" className="mm-input" min={0} step={0.1} value={enemy.attackRange} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].attackRange = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Size">
                          <input type="number" className="mm-input" min={0.1} max={20} step={0.05} value={enemy.size} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].size = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Wall damage">
                          <input type="number" className="mm-input" min={0} step={1} value={enemy.wallDamage} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].wallDamage = Number(e.target.value)))} />
                        </StudioField>
                      </div>
                      <div className="studio-check-row">
                        <label className="mm-check">
                          <input type="checkbox" checked={enemy.air} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].air = e.target.checked))} />
                          <span>Air unit (ignores walls and terrain)</span>
                        </label>
                        <label className="mm-check">
                          <input type="checkbox" checked={enemy.saboteur} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].saboteur = e.target.checked))} />
                          <span>Saboteur (targets walls and emplacements)</span>
                        </label>
                      </div>
                      <h4>Custom images</h4>
                      <div className="studio-grid">
                        <StudioField label="Icon">
                          <select className="mm-input" value={enemy.iconAsset} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].iconAsset = e.target.value))}>
                            <option value="">No custom icon</option>
                            {assets.map((a) => (
                              <option key={a.path} value={a.path}>
                                {a.path}
                              </option>
                            ))}
                          </select>
                          <input
                            type="file"
                            className="studio-file"
                            accept="image/png,image/jpeg,image/svg+xml"
                            aria-label="Upload enemy icon"
                            onChange={(e) => {
                              const [file] = selectFiles(e);
                              void importAsset(file, 'icon', (d, asset) => {
                                d.enemies[selectedEnemy].iconAsset = asset.path;
                              });
                            }}
                          />
                        </StudioField>
                        <StudioField label="Texture">
                          <select className="mm-input" value={enemy.textureAsset} onChange={(e) => mutate((d) => void (d.enemies[selectedEnemy].textureAsset = e.target.value))}>
                            <option value="">No custom texture</option>
                            {assets.map((a) => (
                              <option key={a.path} value={a.path}>
                                {a.path}
                              </option>
                            ))}
                          </select>
                          <input
                            type="file"
                            className="studio-file"
                            accept="image/png,image/jpeg,image/svg+xml"
                            aria-label="Upload enemy texture"
                            onChange={(e) => {
                              const [file] = selectFiles(e);
                              void importAsset(file, 'texture', (d, asset) => {
                                d.enemies[selectedEnemy].textureAsset = asset.path;
                              });
                            }}
                          />
                        </StudioField>
                      </div>
                      {enemy.iconAsset && draft.assets[enemy.iconAsset] && (
                        <div className="studio-preview-row">
                          <div className="studio-preview">
                            <img src={assetUrl(draft.assets[enemy.iconAsset]) ?? undefined} alt="Enemy preview" />
                            <span>{enemy.iconAsset}</span>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'research' && (
            <div className="mm-tab-panel">
              <h3 className="mm-section-title">Research technologies</h3>
              <div className="studio-split">
                <aside className="studio-list" aria-label="Research technologies">
                  <button type="button" className="btn secondary small" onClick={addTech}>
                    + New research tech
                  </button>
                  {draft.researchTechs.map((t, i) => (
                    <button key={i} type="button" className={`studio-list-item ${i === selectedTech ? 'active' : ''}`} onClick={() => setSelectedTech(i)}>
                      <b>{t.name || 'Unnamed tech'}</b>
                      <code>{studioEntityId(t.id)}</code>
                    </button>
                  ))}
                  {draft.researchTechs.length === 0 && <p className="mm-muted">Create research technologies first; then connect them into a tree with prerequisites, costs and branches.</p>}
                </aside>
                <div className="studio-editor">
                  {tech && (
                    <>
                      <div className="studio-editor-head">
                        <div>
                          <h3>{tech.name || 'Unnamed tech'}</h3>
                          <code>{studioEntityId(tech.id)}</code>
                        </div>
                        <button
                          type="button"
                          className="btn danger small"
                          onClick={() => {
                            mutate((d) => {
                              d.researchTechs.splice(selectedTech, 1);
                            });
                            setSelectedTech(Math.max(0, selectedTech - 1));
                          }}
                        >
                          <IconTrash size={14} /> Delete tech
                        </button>
                      </div>
                      <div className="studio-grid">
                        <StudioField label="Name">
                          <input className="mm-input" value={tech.name} onChange={(e) => mutate((d) => void (d.researchTechs[selectedTech].name = e.target.value))} />
                        </StudioField>
                        <StudioField label="Entity id">
                          <input className="mm-input" value={tech.id} onChange={(e) => mutate((d) => void (d.researchTechs[selectedTech].id = e.target.value))} />
                        </StudioField>
                        <StudioField label="Max level">
                          <input type="number" className="mm-input" min={1} step={1} value={tech.maxLevel} onChange={(e) => mutate((d) => void (d.researchTechs[selectedTech].maxLevel = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Tier">
                          <input type="number" className="mm-input" min={0} step={1} value={tech.tier} onChange={(e) => mutate((d) => void (d.researchTechs[selectedTech].tier = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Effect stat" hint="e.g. damage, rate, range">
                          <input className="mm-input" value={tech.stat} onChange={(e) => mutate((d) => void (d.researchTechs[selectedTech].stat = e.target.value))} />
                        </StudioField>
                        <StudioField label="Bonus per level" hint="e.g. 0.12 for +12%">
                          <input type="number" className="mm-input" step={0.01} value={tech.perLevel} onChange={(e) => mutate((d) => void (d.researchTechs[selectedTech].perLevel = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Effect label" wide>
                          <input className="mm-input" value={tech.effectLabel} onChange={(e) => mutate((d) => void (d.researchTechs[selectedTech].effectLabel = e.target.value))} />
                        </StudioField>
                        <StudioField label="Prerequisites" hint="Comma-separated tech ids (custom:… or core:…)" wide>
                          <input className="mm-input" value={tech.prerequisites} onChange={(e) => mutate((d) => void (d.researchTechs[selectedTech].prerequisites = e.target.value))} />
                        </StudioField>
                        <StudioField label="Affected weapons" hint="Comma-separated weapon ids" wide>
                          <input className="mm-input" value={tech.weaponRefs} onChange={(e) => mutate((d) => void (d.researchTechs[selectedTech].weaponRefs = e.target.value))} />
                        </StudioField>
                        <StudioField label="Description" wide>
                          <textarea className="mm-input" rows={2} value={tech.description} onChange={(e) => mutate((d) => void (d.researchTechs[selectedTech].description = e.target.value))} />
                        </StudioField>
                      </div>
                    </>
                  )}
                </div>
              </div>

              <h3 className="mm-section-title studio-tree-heading">Visual research tree</h3>
              <div className="studio-split">
                <aside className="studio-list" aria-label="Research trees">
                  <button type="button" className="btn secondary small" onClick={addTree}>
                    + New research tree
                  </button>
                  {draft.researchTrees.map((t, i) => (
                    <button
                      key={i}
                      type="button"
                      className={`studio-list-item ${i === selectedTree ? 'active' : ''}`}
                      onClick={() => {
                        setSelectedTree(i);
                        setSelectedNode(0);
                      }}
                    >
                      <b>{t.name || 'Unnamed tree'}</b>
                      <code>{studioEntityId(t.id)}</code>
                      <span className="mm-muted">{t.nodes.length} nodes</span>
                    </button>
                  ))}
                  {draft.researchTrees.length === 0 && <p className="mm-muted">No research trees yet. Create one, add technology nodes and drag them to lay out branches; prerequisites are drawn as connecting lines.</p>}
                </aside>
                <div className="studio-editor">
                  {tree ? (
                    <>
                      <div className="studio-editor-head">
                        <div>
                          <h3>{tree.name || 'Unnamed tree'}</h3>
                          <code>{studioEntityId(tree.id)}</code>
                        </div>
                        <div className="btn-row">
                          <button type="button" className="btn secondary small" onClick={addTreeNode}>
                            + Add node
                          </button>
                          <button
                            type="button"
                            className="btn danger small"
                            onClick={() => {
                              mutate((d) => {
                                d.researchTrees.splice(selectedTree, 1);
                              });
                              setSelectedTree(Math.max(0, selectedTree - 1));
                              setSelectedNode(0);
                            }}
                          >
                            <IconTrash size={14} /> Delete tree
                          </button>
                        </div>
                      </div>
                      <div className="studio-grid">
                        <StudioField label="Tree name">
                          <input className="mm-input" value={tree.name} onChange={(e) => mutate((d) => void (d.researchTrees[selectedTree].name = e.target.value))} />
                        </StudioField>
                        <StudioField label="Tree entity id">
                          <input className="mm-input" value={tree.id} onChange={(e) => mutate((d) => void (d.researchTrees[selectedTree].id = e.target.value))} />
                        </StudioField>
                        <StudioField label="Description" wide>
                          <input className="mm-input" value={tree.description} onChange={(e) => mutate((d) => void (d.researchTrees[selectedTree].description = e.target.value))} />
                        </StudioField>
                      </div>

                      <div className="studio-tree-layout">
                        <div
                          ref={canvasRef}
                          className="studio-tree-canvas"
                          aria-label="Research tree preview. Drag nodes to reposition; select a node to edit its prerequisites."
                          onPointerMove={onCanvasPointerMove}
                          onPointerUp={stopDrag}
                          onPointerLeave={stopDrag}
                        >
                          <svg className="studio-tree-lines" aria-hidden="true">
                            {treeLines().map((l) => (
                              <line key={l.key} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} />
                            ))}
                          </svg>
                          {tree.nodes.map((n, ni) => (
                            <button
                              key={`${ni}-${n.techId}`}
                              type="button"
                              className={`studio-tree-node ${ni === nodeIndex ? 'active' : ''}`}
                              style={{ left: n.x, top: n.y }}
                              onPointerDown={(e) => {
                                setSelectedNode(ni);
                                const rect = canvasRef.current?.getBoundingClientRect();
                                if (!rect) return;
                                dragRef.current = { index: ni, dx: e.clientX - rect.left - n.x, dy: e.clientY - rect.top - n.y };
                                e.currentTarget.setPointerCapture?.(e.pointerId);
                              }}
                            >
                              <b>{nodeTechLabel(n.techId)}</b>
                              <span>
                                {n.cost > 0 ? formatCredits(n.cost) : 'Free'}
                                {n.prerequisites.length > 0 ? ` · ${n.prerequisites.length} prereq` : ' · root'}
                              </span>
                            </button>
                          ))}
                          {tree.nodes.length === 0 && <p className="mm-muted studio-tree-empty">Add a node to start building the tree.</p>}
                        </div>
                        <div className="studio-node-editor">
                          {node ? (
                            <>
                              <h4>Selected node</h4>
                              <StudioField label="Technology">
                                <select className="mm-input" value={node.techId} onChange={(e) => mutate((d) => void (d.researchTrees[selectedTree].nodes[nodeIndex].techId = e.target.value))}>
                                  {!techOptions.some((t) => t.id === node.techId) && <option value={node.techId}>{node.techId}</option>}
                                  {techOptions.map((t) => (
                                    <option key={t.id} value={t.id}>
                                      {t.name} ({t.source})
                                    </option>
                                  ))}
                                </select>
                              </StudioField>
                              <StudioField label="Research cost (credits)">
                                <input
                                  type="number"
                                  className="mm-input"
                                  min={0}
                                  step={10}
                                  value={node.cost}
                                  onChange={(e) => mutate((d) => void (d.researchTrees[selectedTree].nodes[nodeIndex].cost = Number(e.target.value)))}
                                />
                              </StudioField>
                              <div className="studio-node-coords">
                                <StudioField label="X">
                                  <input type="number" className="mm-input" value={node.x} onChange={(e) => mutate((d) => void (d.researchTrees[selectedTree].nodes[nodeIndex].x = Number(e.target.value)))} />
                                </StudioField>
                                <StudioField label="Y">
                                  <input type="number" className="mm-input" value={node.y} onChange={(e) => mutate((d) => void (d.researchTrees[selectedTree].nodes[nodeIndex].y = Number(e.target.value)))} />
                                </StudioField>
                              </div>
                              <div className="studio-field">
                                <span>Prerequisites (branch connections)</span>
                                <div className="studio-prereq-list">
                                  {techOptions
                                    .filter((t) => t.id !== node.techId)
                                    .map((t) => {
                                      const checked = node.prerequisites.includes(t.id);
                                      return (
                                        <label key={t.id} className="mm-check">
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={(e) =>
                                              mutate((d) => {
                                                const target = d.researchTrees[selectedTree].nodes[nodeIndex];
                                                if (e.target.checked) {
                                                  if (!target.prerequisites.includes(t.id)) target.prerequisites.push(t.id);
                                                } else {
                                                  target.prerequisites = target.prerequisites.filter((p) => p !== t.id);
                                                }
                                              })
                                            }
                                          />
                                          <span>
                                            {t.name} <em>({t.source})</em>
                                          </span>
                                        </label>
                                      );
                                    })}
                                </div>
                              </div>
                              <button
                                type="button"
                                className="btn danger small"
                                onClick={() => {
                                  mutate((d) => {
                                    d.researchTrees[selectedTree].nodes.splice(nodeIndex, 1);
                                  });
                                  setSelectedNode(Math.max(0, nodeIndex - 1));
                                }}
                              >
                                <IconTrash size={14} /> Remove node
                              </button>
                            </>
                          ) : (
                            <p className="mm-muted">Select a node on the canvas to edit its technology, cost and prerequisites.</p>
                          )}
                        </div>
                      </div>
                    </>
                  ) : (
                    <p className="mm-muted">Create a research tree to begin.</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'research' && (
            <div className="mm-tab-panel studio-stage-panel">
              <h3 className="mm-section-title studio-tree-heading">Persistent research stages</h3>
              <p className="mm-help">Research stages are permanent progression entries in the radial technology tree. They use the same schema as core stages and install through the normal Mod Loader with trusted <code>custom:</code> origin.</p>
              <div className="studio-split">
                <aside className="studio-list" aria-label="Research stages">
                  <button type="button" className="btn secondary small" onClick={addStage}>
                    + New research stage
                  </button>
                  {draft.researchStages.map((item, i) => (
                    <button key={i} type="button" className={`studio-list-item ${i === Math.min(selectedStage, draft.researchStages.length - 1) ? 'active' : ''}`} onClick={() => setSelectedStage(i)}>
                      <b>{item.name || 'Unnamed stage'}</b>
                      <code>{studioEntityId(item.id)}</code>
                      <span className="mm-muted">{item.cost} RP · {item.effects.length} effect{item.effects.length === 1 ? '' : 's'}</span>
                    </button>
                  ))}
                  {draft.researchStages.length === 0 && <p className="mm-muted">No persistent research stages yet. Create one to design a node for the radial research tree.</p>}
                </aside>
                <div className="studio-editor">
                  {stage && (
                    <>
                      <div className="studio-editor-head">
                        <div>
                          <h3>{stage.name || 'Unnamed stage'}</h3>
                          <code>{studioEntityId(stage.id)}</code>
                        </div>
                        <button
                          type="button"
                          className="btn danger small"
                          onClick={() => {
                            mutate((d) => {
                              d.researchStages.splice(selectedStage, 1);
                            });
                            setSelectedStage(Math.max(0, selectedStage - 1));
                          }}
                        >
                          <IconTrash size={14} /> Delete stage
                        </button>
                      </div>
                      <div className="studio-grid">
                        <StudioField label="Name *">
                          <input className="mm-input" value={stage.name} onChange={(e) => mutate((d) => void (d.researchStages[selectedStage].name = e.target.value))} />
                        </StudioField>
                        <StudioField label="Unique identifier *" hint="Minted as custom:<id>">
                          <input className="mm-input" value={stage.id} onChange={(e) => mutate((d) => void (d.researchStages[selectedStage].id = e.target.value))} />
                        </StudioField>
                        <StudioField label="Category *">
                          <select className="mm-input" value={['general', 'towers', 'walls', 'traps', 'weapons', 'resources', 'vehicles', 'terrain', 'environment', 'abilities'].includes(stage.category) ? stage.category : 'general'} onChange={(e) => mutate((d) => void (d.researchStages[selectedStage].category = e.target.value))}>
                            {['general', 'towers', 'walls', 'traps', 'weapons', 'resources', 'vehicles', 'terrain', 'environment', 'abilities'].map((c) => (
                              <option key={c} value={c}>{c}</option>
                            ))}
                          </select>
                        </StudioField>
                        <StudioField label="Research cost (RP) *" hint="Integer 0–1000">
                          <input type="number" className="mm-input" min={0} max={1000} step={1} value={stage.cost} onChange={(e) => mutate((d) => void (d.researchStages[selectedStage].cost = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Description *" wide>
                          <textarea className="mm-input" rows={2} value={stage.description} onChange={(e) => mutate((d) => void (d.researchStages[selectedStage].description = e.target.value))} />
                        </StudioField>
                      </div>

                      <h4>Icon *</h4>
                      <div className="studio-grid">
                        <StudioField label="Built-in glyph" hint="Fallback icon when no custom image is selected">
                          <select className="mm-input" value={stage.icon} onChange={(e) => mutate((d) => { d.researchStages[selectedStage].icon = e.target.value; d.researchStages[selectedStage].iconAsset = ''; })}>
                            {['flask', 'command', 'tower', 'crosshair', 'rate', 'pierce', 'projectile', 'wall', 'trap', 'crystal', 'aircraft', 'terrain', 'environment', 'flame', 'cryo', 'shield'].map((glyph) => (
                              <option key={glyph} value={glyph}>{glyph}</option>
                            ))}
                          </select>
                        </StudioField>
                        <StudioField label="Custom icon asset" hint="PNG, JPEG or SVG — imported and validated through the asset library">
                          <select className="mm-input" value={stage.iconAsset} onChange={(e) => mutate((d) => { d.researchStages[selectedStage].iconAsset = e.target.value; if (e.target.value) d.researchStages[selectedStage].icon = e.target.value; })}>
                            <option value="">Use built-in glyph</option>
                            {assets.map((a) => (
                              <option key={a.path} value={a.path}>{a.path}</option>
                            ))}
                          </select>
                          <input
                            type="file"
                            className="studio-file"
                            accept="image/png,image/jpeg,image/svg+xml"
                            aria-label="Upload research icon"
                            onChange={(e) => {
                              const [file] = selectFiles(e);
                              void importAsset(file, 'icon', (d, asset) => {
                                d.researchStages[selectedStage].iconAsset = asset.path;
                                d.researchStages[selectedStage].icon = asset.path;
                              });
                            }}
                          />
                        </StudioField>
                      </div>
                      {(stage.iconAsset || stage.icon) && (
                        <div className="studio-preview-row">
                          <div className="studio-preview">
                            {stage.iconAsset && draft.assets[stage.iconAsset] ? <img src={assetUrl(draft.assets[stage.iconAsset]) ?? undefined} alt="Research icon preview" /> : <span className="studio-glyph-preview" aria-hidden="true">{stage.icon.slice(0, 2)}</span>}
                            <span>{stage.iconAsset || `Built-in glyph: ${stage.icon}`}</span>
                          </div>
                        </div>
                      )}

                      <h4>Prerequisites *</h4>
                      <p className="mm-help">Available core research, this mod's stages and installed mod research appear here. Circular relationships are rejected by validation.</p>
                      <div className="studio-prereq-list">
                        {stageOptions
                          .filter((o) => o.id !== studioEntityId(stage.id))
                          .map((o) => {
                            const checked = stage.prerequisites.includes(o.id);
                            return (
                              <label key={o.id} className="mm-check">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    mutate((d) => {
                                      const target = d.researchStages[selectedStage];
                                      if (e.target.checked) {
                                        if (!target.prerequisites.includes(o.id)) target.prerequisites.push(o.id);
                                      } else {
                                        target.prerequisites = target.prerequisites.filter((p) => p !== o.id);
                                      }
                                    })
                                  }
                                />
                                <span>{o.name} <em>({o.source})</em></span>
                              </label>
                            );
                          })}
                      </div>

                      <h4>Declarative effects *</h4>
                      <div className="studio-effect-list">
                        {stage.effects.map((effect, ei) => (
                          <div className="studio-effect-row" key={ei}>
                            <StudioField label="Domain">
                              <select className="mm-input" value={effect.domain} onChange={(e) => mutate((d) => void (d.researchStages[selectedStage].effects[ei].domain = e.target.value))}>
                                {['towers', 'walls', 'traps', 'weapons', 'projectiles', 'resources', 'vehicles', 'terrain', 'environment', 'abilities', 'general'].map((v) => (
                                  <option key={v} value={v}>{v}</option>
                                ))}
                              </select>
                            </StudioField>
                            <StudioField label="Effect">
                              <select className="mm-input" value={effect.type} onChange={(e) => mutate((d) => void (d.researchStages[selectedStage].effects[ei].type = e.target.value))}>
                                {['damage', 'range', 'fireRate', 'cost', 'hp', 'armorPen', 'splash', 'projectileSpeed', 'burn', 'slow', 'movement', 'yield', 'capacity', 'ability'].map((v) => (
                                  <option key={v} value={v}>{v}</option>
                                ))}
                              </select>
                            </StudioField>
                            <StudioField label="Value">
                              <input type="number" className="mm-input" step={effect.unit === 'flat' ? 0.01 : 1} value={effect.value} onChange={(e) => mutate((d) => void (d.researchStages[selectedStage].effects[ei].value = Number(e.target.value)))} />
                            </StudioField>
                            <StudioField label="Unit">
                              <select className="mm-input" value={effect.unit} onChange={(e) => mutate((d) => void (d.researchStages[selectedStage].effects[ei].unit = e.target.value as 'percent' | 'flat' | 'multiplier'))}>
                                <option value="percent">percent</option>
                                <option value="flat">flat</option>
                                <option value="multiplier">multiplier</option>
                              </select>
                            </StudioField>
                            <StudioField label="Target" hint="Optional entity id; blank = all in domain">
                              <input className="mm-input" value={effect.target} placeholder="All" onChange={(e) => mutate((d) => void (d.researchStages[selectedStage].effects[ei].target = e.target.value))} />
                            </StudioField>
                            <button type="button" className="btn ghost small" onClick={() => mutate((d) => void d.researchStages[selectedStage].effects.splice(ei, 1))} aria-label="Remove effect">
                              <IconTrash size={13} />
                            </button>
                          </div>
                        ))}
                        <button type="button" className="btn secondary small" onClick={() => mutate((d) => void d.researchStages[selectedStage].effects.push({ type: 'damage', domain: 'towers', target: '', value: 5, unit: 'percent' }))}>
                          + Add effect
                        </button>
                      </div>

                      <h4>Layout hints (optional)</h4>
                      <div className="studio-grid four">
                        <StudioField label="Preferred direction" hint="-1 to 1 nudge">
                          <input type="number" className="mm-input" min={-1} max={1} step={0.1} value={stage.preferredDirection} onChange={(e) => mutate((d) => void (d.researchStages[selectedStage].preferredDirection = Number(e.target.value)))} />
                        </StudioField>
                        <StudioField label="Preferred branch">
                          <input className="mm-input" value={stage.preferredBranch} placeholder="e.g. defence" onChange={(e) => mutate((d) => void (d.researchStages[selectedStage].preferredBranch = e.target.value))} />
                        </StudioField>
                        <StudioField label="Priority">
                          <input type="number" className="mm-input" step={1} value={stage.priority} onChange={(e) => mutate((d) => void (d.researchStages[selectedStage].priority = Number(e.target.value)))} />
                        </StudioField>
                      </div>
                    </>
                  )}
                </div>
              </div>

              <h3 className="mm-section-title studio-tree-heading">Procedural tree preview</h3>
              <p className="mm-help">Rendered with the same radial layout generator as the live research tree. This mod's region is highlighted; core and other mods provide layout context.</p>
              <div className="studio-stage-preview">
                <svg viewBox={`${stageLayout.bounds.minX} ${stageLayout.bounds.minY} ${stageLayout.bounds.width} ${stageLayout.bounds.height}`} role="img" aria-label="Procedural preview of how this mod's research stages fit into the overall research tree">
                  {stageLayout.edges.map((edge) => {
                    const to = stageLayoutNodes.get(edge.to);
                    const from = edge.from === HUB_ID ? stageLayout.hub : stageLayoutNodes.get(edge.from);
                    if (!to || !from) return null;
                    return <line key={`${edge.from}-${edge.to}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} className={edge.crossGroup ? 'cross' : ''} />;
                  })}
                  {stageLayoutNodes.get(HUB_ID) === undefined && (
                    <g transform={`translate(${stageLayout.hub.x} ${stageLayout.hub.y})`} className="stage-preview-hub">
                      <circle r={30} />
                      <text y={5} textAnchor="middle">✦</text>
                    </g>
                  )}
                  {stageLayout.nodes.map((node) => {
                    const custom = node.origin !== 'core';
                    const selectedStageId = stage ? studioEntityId(stage.id) : '';
                    const option = stageOptions.find((o) => o.id === node.id);
                    return (
                      <g key={node.id} transform={`translate(${node.x} ${node.y})`} className={`stage-preview-node ${custom ? 'mod' : 'core'} ${node.id === selectedStageId ? 'selected' : ''} ${node.modId && node.modId === studioEntityId(draft.manifest.id) ? 'own' : ''}`}>
                        <circle r={custom ? 26 : 20} />
                        <text y={5} textAnchor="middle">{custom ? '★' : '•'}</text>
                        <title>{option?.name ?? node.id}</title>
                      </g>
                    );
                  })}
                </svg>
                <div className="studio-stage-preview-legend">
                  <span><i className="dot core" /> Core</span>
                  <span><i className="dot own" /> This mod</span>
                  <span><i className="dot other" /> Other mods</span>
                </div>
              </div>
            </div>
          )}

          {tab === 'assets' && (
            <div className="mm-tab-panel">
              <h3 className="mm-section-title">Asset library</h3>
              <p className="mm-help">
                Import PNG, JPEG or SVG images. Files are validated for size, format and dimensions; SVGs are sanitised (scripts, event handlers, embedded elements and external references are rejected or stripped). Identical files are stored once by content hash.
              </p>
              <div className="mm-add-form studio-asset-form">
                <div className="studio-grid">
                  <StudioField label="Import as">
                    <select className="mm-input" value={assetRole} onChange={(e) => setAssetRole(e.target.value as StudioAssetRole)}>
                      <option value="icon">Icon (Assets/Icons)</option>
                      <option value="texture">Texture (Assets/Textures)</option>
                      <option value="preview">Preview (Assets/Previews)</option>
                      <option value="other">Other (Assets/Icons)</option>
                    </select>
                  </StudioField>
                  <StudioField label="Image files" hint="PNG, JPEG or SVG · up to 2 MB each · max 20 at once" wide>
                    <input
                      type="file"
                      className="mm-input"
                      accept="image/png,image/jpeg,image/svg+xml"
                      multiple
                      aria-label="Import image files into the asset library"
                      onChange={(e) => void importLibraryFiles(e.target.files)}
                    />
                  </StudioField>
                </div>
                {busy === 'asset' && <p className="mm-muted">Validating and importing assets…</p>}
                {assetIssues.length > 0 && (
                  <ul className="mm-issues">
                    {assetIssues.map((message, i) => (
                      <li key={i} className="mm-issue warning">
                        <span className="mm-issue-dot" aria-hidden="true" />
                        <span>{message}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {assets.length === 0 ? (
                <p className="mm-muted studio-assets-empty">No assets imported yet. Upload artwork above, then assign it to towers and enemies in their editors.</p>
              ) : (
                <ul className="mm-asset-grid">
                  {assets.map((asset) => (
                    <li key={asset.path} className="mm-asset-card">
                      <div className="mm-asset-card-image">
                        <img src={assetUrl(asset) ?? undefined} alt="" />
                      </div>
                      <div className="mm-asset-info">
                        <b className="mm-mono">{asset.path}</b>
                        <span>
                          {asset.format.toUpperCase()} · {asset.width ?? '?'}×{asset.height ?? '?'} · {formatBytes(asset.size)} · {asset.role}
                        </span>
                        <span className="mm-mono mm-muted">sha256 {asset.sha256.replace(/^sha256:/, '').slice(0, 20)}…</span>
                        {asset.sanitized && (
                          <span className="mm-badge warn">
                            <IconCheck size={12} /> SVG sanitised
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => {
                          mutate((d) => removeStudioAsset(d, asset.path));
                          setNotice({ tone: 'info', text: `Removed ${asset.path} and cleared references to it.` });
                        }}
                      >
                        <IconTrash size={14} /> Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {tab === 'export' && (
            <div className="mm-tab-panel">
              <h3 className="mm-section-title">Export & install</h3>
              <p className="mm-help">
                The Mod Studio produces standard mod packages: <code>manifest.json</code> with SHA-256 checksums, domain JSON files under <code>Towers/</code>, <code>Enemies/</code> and <code>Research/</code>, and validated assets under <code>Assets/</code>. Exported files install through the normal Mod Loader.
              </p>
              <div className="studio-summary-grid">
                <div className="studio-summary-card">
                  <b>{draft.towers.length}</b>
                  <span>Towers</span>
                </div>
                <div className="studio-summary-card">
                  <b>{draft.enemies.length}</b>
                  <span>Enemies</span>
                </div>
                <div className="studio-summary-card">
                  <b>{draft.researchTechs.length + draft.researchTrees.length + draft.researchStages.length}</b>
                  <span>Research definitions</span>
                </div>
                <div className="studio-summary-card">
                  <b>{assets.length}</b>
                  <span>Assets</span>
                </div>
              </div>

              <section className="mm-section">
                <h4>Validation ({errors.length} errors, {warnings.length} warnings)</h4>
                {issues.length === 0 ? (
                  <p className="muted mm-muted">Draft is valid. Ready to export.</p>
                ) : (
                  <ul className="mm-issues">
                    {issues.map((issue, i) => (issue.severity === 'error' ? issueRow(issue, i) : null))}
                    {issues.map((issue, i) => (issue.severity === 'warning' ? issueRow(issue, i) : null))}
                  </ul>
                )}
              </section>

              <section className="mm-section">
                <h4>Package details</h4>
                <dl className="mm-dl">
                  <div>
                    <dt>Mod id</dt>
                    <dd className="mm-mono">{studioEntityId(draft.manifest.id)}</dd>
                  </div>
                  <div>
                    <dt>Name / version</dt>
                    <dd>
                      {draft.manifest.name || '(unnamed)'} · v{draft.manifest.version}
                    </dd>
                  </div>
                  <div>
                    <dt>Entities</dt>
                    <dd>
                      {draft.towers.map((t) => studioEntityId(t.id)).join(', ') || 'none'}
                    </dd>
                  </div>
                  <div>
                    <dt>Research</dt>
                    <dd>{(draft.researchTechs.length + draft.researchTrees.length + draft.researchStages.length) > 0 ? 'included' : 'none'}</dd>
                  </div>
                </dl>
                <div className="btn-row">
                  <button type="button" className="btn secondary" onClick={() => void downloadPackage()} disabled={busy !== null || errors.length > 0}>
                    {busy === 'export' ? 'Preparing package…' : 'Download package (.frontier-mod.json)'}
                  </button>
                </div>
                <p className="mm-help">Downloading records custom towers as created for achievements. Share the file with others or keep it as a backup; it can be imported through Mod Manager → Add content.</p>
              </section>

              <section className="mm-section">
                <h4>Install into this game</h4>
                <div className="mm-security" role="note">
                  <h4>
                    <IconWarning size={16} /> Local package notice
                  </h4>
                  {SECURITY_NOTICE.paragraphs.map((p) => (
                    <p key={p}>{p}</p>
                  ))}
                  <label className="mm-ack">
                    <input type="checkbox" checked={studioAck} onChange={(e) => setStudioAck(e.target.checked)} />
                    <span>I understand this package will be registered in my local game as custom content, and that custom content is installed at my own risk.</span>
                  </label>
                </div>
                <div className="btn-row">
                  <button type="button" className="btn primary" onClick={() => void installNow()} disabled={busy !== null || errors.length > 0 || !studioAck}>
                    {busy === 'install' ? 'Installing…' : 'Install now as custom content'}
                  </button>
                </div>
                {installFeedback && (
                  <div className={`mm-notice ${installFeedback.tone}`} role="status">
                    {installFeedback.text}
                  </div>
                )}
                <p className="mm-help">
                  Installed custom towers appear in the Build panel under <b>Mod towers</b> and in the Turret Workshop list. Custom assets are served from the local browser cache; removing the mod in Mod Manager clears its content.
                </p>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
