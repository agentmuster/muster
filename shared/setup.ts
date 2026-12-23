export const engines = ['pi', 'claude', 'codex'] as const;
export type Engine = (typeof engines)[number];
export type SourceCheck = {files: number; state: 'checked' | 'missing' | 'partial'};
export type Discovery = Record<Engine | 'muster', SourceCheck>;
// since is fixed at import time. Background refreshes keep newer work without shifting the boundary.
export type HistoryChoice = {sources: Engine[]; projects: string[]; since?: number; aliases?: Record<string, string>};
export type SetupState = {
  version: 1;
  revision: number;
  step: 'welcome' | 'install' | 'sources' | 'provider' | 'processing' | 'apps' | 'tasks' | 'ready';
  history: HistoryChoice | null;
  scope: string;
  migrated?: boolean;
  // Preselection only. Never authorize an import based on discovery or a welcome choice.
  startFresh?: boolean;
  error?: string;
  analysis?: {
    state: 'pending' | 'running' | 'complete' | 'failed' | 'skipped';
    model?: string;
    started: number;
    error?: string;
    count?: number;
  };
};
