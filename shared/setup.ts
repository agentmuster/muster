export const engines = ['pi', 'claude', 'codex'] as const;
export type Engine = (typeof engines)[number];
// since is fixed at import time. Background refreshes keep newer work without shifting the boundary.
export type HistoryChoice = {sources: Engine[]; projects: string[]; since?: number; aliases?: Record<string, string>};
export type SetupState = {
  version: 1;
  revision: number;
  step: 'welcome' | 'install' | 'sources' | 'provider' | 'processing' | 'tasks' | 'ready';
  history: HistoryChoice | null;
  scope: string;
  migrated?: boolean;
  error?: string;
  analysis?: {
    state: 'pending' | 'running' | 'complete' | 'failed' | 'skipped';
    model?: string;
    started: number;
    error?: string;
    count?: number;
  };
};
