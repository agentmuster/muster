import type {QueueState} from '../shared/queue';
import type {PendingQuestion} from './question';
import type {ThreadBackground} from './background';

export type Chunk = {line: number; role: string; text: string; branch: string};
export type Source = {
  limited?: boolean;
  id: string;
  engine: string;
  title: string;
  cwd: string;
  path: string;
  modified: number;
  lastMessageAt?: number | null;
  excerpt: string;
  sidechain: number;
  ticket?: boolean;
  chunks?: Chunk[];
};
export type ModelList = {
  defaults: {model: string; thinking: string};
  thinkingLevels: string[];
  models: {id: string; provider: string; model: string; thinking: boolean}[];
};
export type SharedFile = {
  id: string;
  path: string;
  name: string;
  size: number;
  mtime: number;
  added: number;
  via: string;
  kind?: 'change' | 'artifact';
  created?: boolean;
  linesAdded?: number;
  linesRemoved?: number;
};
export type FileDiff = {patch: string; added: number; removed: number; created: boolean};
export type Attention = {kind: 'help' | 'question' | 'queue' | 'reply' | 'stopped'; label: string; at: number};
export type Notice = {id: string; thread: string; title: string; attention: Attention};
export type Run = {id: string; status: string; activity: string; error?: string; truncated?: boolean; task?: 'compact' | 'stats'};
export type Thread = QueueState & {
  appliedLessons?: {id:string;rule:string}[];
  /** The automation that started the thread. */
  automation?: {id: string; name: string};
  /** The Inbox request the thread works on. */
  request?: {id: string; title: string; people: string[]; source: string; kind?: string};
  background?: ThreadBackground;
  question?: PendingQuestion;
  id: string;
  title: string;
  cwd: string;
  messages: any[];
  sources: string[];
  context: any[];
  automatic: boolean;
  run?: Run;
  model?: string;
  thinking?: string;
  origin?: {action: string; engine: string; title: string; path: string};
  contextUsage?: {tokens: number | null; contextWindow: number | null; percent: number | null; at: number};
  /** What the agent asked the owner to do in the browser, while it waits. */
  help?: {at: number; text: string};
  /** The Pi session file the thread writes, when it continues or forked one. */
  piSession?: {mode: 'continue' | 'fork'; path?: string};
  /** Set in the thread list when the thread is waiting on you. */
  attention?: Attention;
  /** The projects the thread works in, its folder's first. */
  projects?: {key: string; name: string}[];
  /** Ticket numbers it is about, such as TIC400123. */
  tickets?: string[];
  seenAt?: number;
  files?: SharedFile[];
};
