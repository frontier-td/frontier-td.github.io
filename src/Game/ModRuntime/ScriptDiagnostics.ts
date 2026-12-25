// Helpers for turning script failures into structured content diagnostics.

import type { ContentDiagnostic, ContentDiagnostics, DiagnosticCode } from '../Content/ContentDiagnostics';
import type { ScriptPermission } from '../Mods/ModManifest';

export interface ScriptLoadInput {
  path: string;
  name?: string;
  code: string;
  permissions: ScriptPermission[];
}

export interface ScriptErrorReport {
  modId: string;
  scriptPath: string | null;
  phase: 'load' | 'event' | 'rpc' | 'worker';
  message: string;
  stack?: string;
}

export function originForModId(modId: string): 'community' | 'custom' {
  return modId.startsWith('custom:') ? 'custom' : 'community';
}

export function reportScriptError(diagnostics: ContentDiagnostics | undefined, report: ScriptErrorReport): ContentDiagnostic | undefined {
  if (!diagnostics) return undefined;
  const permissionError = /^Permission "[^"]+" is required/.test(report.message);
  const code: DiagnosticCode = report.phase === 'load' ? 'script_load' : permissionError ? 'permission_denied' : 'script_runtime';
  const label = report.scriptPath ? `${report.scriptPath}: ` : '';
  return diagnostics.error(code, `${label}${report.message}`, {
    modId: report.modId,
    origin: originForModId(report.modId),
    file: report.scriptPath ?? undefined,
    detail: { phase: report.phase, stack: report.stack },
  });
}

export function reportScriptWarning(diagnostics: ContentDiagnostics | undefined, code: DiagnosticCode, message: string, modId?: string, scriptPath?: string): void {
  diagnostics?.warn(code, message, {
    modId,
    origin: modId ? originForModId(modId) : undefined,
    file: scriptPath,
  });
}

export interface ScriptLogEntry {
  at: number;
  modId: string;
  scriptPath: string | null;
  args: string[];
}
