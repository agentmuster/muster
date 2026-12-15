export const engines = ['pi', 'claude', 'codex'] as const;
export type Engine = (typeof engines)[number];
export type HistoryChoice = {sources: Engine[]; projects: string[]};
export type SetupState = {
  version: 1;
  revision: number;
  step: 'welcome' | 'sources' | 'provider' | 'ready';
  history: HistoryChoice | null;
  scope: string;
  migrated?: boolean;
  error?: string;
};
