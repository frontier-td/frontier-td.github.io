// Offline local profile management and versioned save export/import. Everything
// here works without a network connection; account linking is a placeholder.

import { useRef, useState, type ChangeEvent } from 'react';
import { useProgression } from '../Game/Progression/useProgression';
import { renamePlayerProfile } from '../Game/Progression/profileService';
import { loadGameFromDb } from '../save/db';
import { applyImportedSave, exportSaveJson, validateSaveImport, type SaveImportResult } from '../Game/Career/saveData';
import { getCareerState } from '../Game/Career/careerService';
import { formatNumber } from '../format';
import { IconCheck, IconDownload, IconUpload, IconWarning, IconUser } from './icons';
import '../styles.css';

interface ProfileSavePanelProps {
  onApplied?: () => void;
  compact?: boolean;
}

function downloadJson(filename: string, text: string): void {
  try {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    // Download may be blocked; the textarea still exposes the full JSON for manual copy.
  }
}

export function ProfileSavePanel({ onApplied, compact = false }: ProfileSavePanelProps) {
  const progression = useProgression();
  const profile = progression.profile;
  const [name, setName] = useState(profile.username);
  const [nameMsg, setNameMsg] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const [linkMsg, setLinkMsg] = useState(false);
  const [exportText, setExportText] = useState('');
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [importText, setImportText] = useState('');
  const [importResult, setImportResult] = useState<SaveImportResult | null>(null);
  const [importMsg, setImportMsg] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const [applying, setApplying] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const tutorialDone = getCareerState().tutorial.completed;
  const career = getCareerState();

  const saveName = (): void => {
    const res = renamePlayerProfile(name);
    if (res.ok) {
      setName(res.username ?? name);
      setNameMsg({ tone: 'good', text: `Profile renamed to ${res.username}.` });
    } else {
      setNameMsg({ tone: 'bad', text: res.reason ?? 'Could not rename profile.' });
    }
  };

  const doExport = async (): Promise<void> => {
    try {
      const match = await loadGameFromDb().catch(() => null);
      const text = exportSaveJson({ match });
      setExportText(text);
      setExportMsg('Save exported. A download should start; if it is blocked, copy the JSON from the box below.');
      downloadJson(`frontier-save-${new Date().toISOString().slice(0, 10)}.json`, text);
    } catch (err) {
      setExportMsg(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const doValidate = (raw: string): void => {
    setImportResult(validateSaveImport(raw));
    setImportMsg(null);
  };

  const onFile = (e: ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      setImportText(text);
      doValidate(text);
    };
    reader.onerror = () => setImportMsg({ tone: 'bad', text: 'Could not read the selected file.' });
    reader.readAsText(file);
    e.target.value = '';
  };

  const confirmImport = async (): Promise<void> => {
    if (!importResult?.ok || !importResult.save) return;
    setApplying(true);
    try {
      const res = await applyImportedSave(importResult);
      if (!res.ok) {
        setImportMsg({ tone: 'bad', text: res.reason ?? 'Import failed.' });
        setApplying(false);
        return;
      }
      setImportMsg({ tone: 'good', text: 'Save imported. Reloading your profile and colony…' });
      setImportResult(null);
      onApplied?.();
      setTimeout(() => {
        if (typeof window !== 'undefined') window.location.reload();
      }, 250);
    } catch (err) {
      setImportMsg({ tone: 'bad', text: `Import failed: ${err instanceof Error ? err.message : String(err)}` });
      setApplying(false);
    }
  };

  return (
    <div className={`profile-save-panel ${compact ? 'compact' : ''}`}>
      <section className="ps-card" aria-labelledby="ps-profile-title">
        <h3 id="ps-profile-title"><IconUser size={16} /> Local profile</h3>
        <p className="field-help">This profile is stored only on this device and works fully offline.</p>
        <div className="ps-profile-summary">
          <div><span>Player</span><b>{profile.username}</b></div>
          <div><span>Level</span><b>{profile.level}</b></div>
          <div><span>Experience</span><b>{formatNumber(profile.experience)} / {formatNumber(profile.experienceToNextLevel)}</b></div>
          <div><span>Research points</span><b>{profile.researchPoints} <em>({profile.totalResearchPointsEarned} earned)</em></b></div>
          <div><span>Research unlocked</span><b>{profile.unlockedResearch.length}</b></div>
          <div><span>Tutorial</span><b>{tutorialDone ? 'Completed' : 'Not completed yet'}</b></div>
          <div><span>Colony</span><b>{career.base.deployed ? `${career.columns.length} column${career.columns.length === 1 ? '' : 's'} · ${career.stats.floorsBuilt} floor${career.stats.floorsBuilt === 1 ? '' : 's'}` : 'Not established'}</b></div>
          <div><span>Challenges</span><b>{Object.keys(career.challenges.completed).length} completed</b></div>
          <div><span>Career funds</span><b>£{formatNumber(Math.round(career.currency))}</b></div>
        </div>
        <div className="ps-name-row">
          <label>
            <span>Profile name</span>
            <input type="text" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} placeholder="DemoPlayer" aria-label="Profile name" />
          </label>
          <button type="button" className="btn primary small" onClick={saveName} disabled={name.trim() === profile.username}>
            Rename profile
          </button>
        </div>
        {nameMsg && (
          <p className={`ps-msg ${nameMsg.tone}`} role="status">
            {nameMsg.tone === 'bad' ? <IconWarning size={14} /> : <IconCheck size={14} />} {nameMsg.text}
          </p>
        )}
        <div className="ps-link-row">
          <button type="button" className="btn secondary small" onClick={() => setLinkMsg((v) => !v)}>
            Link account
          </button>
          <span className="mini-tag">Not yet available</span>
        </div>
        {linkMsg && (
          <p className="field-help" role="note">
            Account linking is not available in this build. No sign-in is required and no internet connection is used. When online accounts arrive, your local profile can be associated with one without losing offline progress.
          </p>
        )}
      </section>

      <section className="ps-card" aria-labelledby="ps-export-title">
        <h3 id="ps-export-title"><IconDownload size={16} /> Export save</h3>
        <p className="field-help">
          Exports a versioned JSON save containing your local profile, tutorial completion, Career colony, resources, finances, research, weapon stock, challenges, settings and any suspended match. Keep it private if you share your device.
        </p>
        <div className="career-actions-row">
          <button type="button" className="btn primary small" onClick={() => void doExport()}>
            <IconDownload size={14} /> Export &amp; download save
          </button>
          {exportText && (
            <button type="button" className="btn ghost small" onClick={() => { void navigator.clipboard?.writeText(exportText).catch(() => undefined); }}>
              Copy JSON
            </button>
          )}
        </div>
        {exportMsg && <p className="ps-msg good" role="status">{exportMsg}</p>}
        {exportText && (
          <textarea className="ps-json" readOnly value={exportText} rows={4} aria-label="Exported save JSON" onFocus={(e) => e.currentTarget.select()} />
        )}
      </section>

      <section className="ps-card" aria-labelledby="ps-import-title">
        <h3 id="ps-import-title"><IconUpload size={16} /> Import save</h3>
        <p className="field-help">
          Importing a save is validated first and always asks for confirmation. It will replace your current local profile, colony, settings and suspended match only after you confirm.
        </p>
        <div className="career-actions-row">
          <label className="btn secondary small ps-file-btn">
            <IconUpload size={14} /> Choose save file
            <input ref={fileRef} type="file" accept="application/json,.json" onChange={onFile} />
          </label>
          <button type="button" className="btn ghost small" disabled={!importText.trim()} onClick={() => doValidate(importText)}>
            Validate pasted JSON
          </button>
        </div>
        <textarea
          className="ps-json"
          value={importText}
          rows={4}
          placeholder="Paste exported save JSON here…"
          aria-label="Save JSON to import"
          onChange={(e) => {
            setImportText(e.target.value);
            setImportResult(null);
            setImportMsg(null);
          }}
        />
        {importResult && !importResult.ok && (
          <div className="ps-result bad" role="alert">
            <b><IconWarning size={14} /> Save cannot be imported</b>
            <ul>
              {importResult.errors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
            {importResult.warnings.length > 0 && (
              <ul className="ps-warn-list">
                {importResult.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        {importResult?.ok && importResult.save && (
          <div className="ps-result good" role="status">
            <b><IconCheck size={14} /> Save validated — confirmation required</b>
            <ul>
              <li>Profile: <b>{importResult.save.profile.profile.username}</b> · level {importResult.save.profile.profile.level} · {importResult.save.profile.profile.researchPoints} RP</li>
              <li>Tutorial: {importResult.save.career.tutorial.completed ? 'completed' : 'not completed'} · Challenges completed: {Object.keys(importResult.save.career.challenges.completed).length}</li>
              <li>Colony: {importResult.save.career.base.deployed ? `${importResult.save.career.columns.length} columns · £${Math.round(importResult.save.career.currency)}` : 'base not yet deployed'}</li>
              <li>World: {importResult.save.match ? 'includes a suspended match' : 'no suspended match'}</li>
              <li>Settings: included and will be applied</li>
              {importResult.migratedFrom !== undefined && <li>Migrated from save format v{importResult.migratedFrom}.</li>}
            </ul>
            {importResult.warnings.length > 0 && (
              <ul className="ps-warn-list">
                {importResult.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
            <div className="career-actions-row">
              <button type="button" className="btn primary small" onClick={() => void confirmImport()} disabled={applying}>
                {applying ? 'Importing…' : 'Replace current progress with this save'}
              </button>
              <button type="button" className="btn ghost small" onClick={() => setImportResult(null)} disabled={applying}>
                Cancel — keep my progress
              </button>
            </div>
          </div>
        )}
        {importMsg && (
          <p className={`ps-msg ${importMsg.tone}`} role="status">
            {importMsg.tone === 'bad' ? <IconWarning size={14} /> : <IconCheck size={14} />} {importMsg.text}
          </p>
        )}
      </section>
    </div>
  );
}
