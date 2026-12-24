import {api, sample, storagePrefix} from './client';
import {ChatMessage, MessageContext} from './messages';
import {ago, providerName} from './labels';
import type {Source, Thread, Notice, ModelList} from './contracts';
import {FilesPanel} from './files';
import {matchFile} from './file-links';
import {FinderOptions, FinderPanel, SourceCard, Preview, sessionThread, type SessionAction} from './history';
import {QueuePanel} from './queue';
import {threadChannel} from './thread-channel';
import {ChatInput, chatDrafts, fillDraft, QueueContext, type SlashCommand} from './composer';

import type {QueueImage} from '../shared/queue';
import {lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState} from 'react';

import {Activity} from 'react';
import {Continuity} from './continuity';
import {Inspector, useIsModal} from './inspector';
import {groupThreads, fromInbox} from './navigation';
import {Setup} from './setup';
import {SampleChat} from './sample';
import {CopilotKit} from '@copilotkit/react-core';
import {CopilotChat} from '@copilotkit/react-ui';
import '@copilotkit/react-ui/styles.css';
import './style.css';

import {ActionsPanel, ModulesSettings, type ModuleInfo} from './modules';
import {McpConnections} from './mcp-panel';
import {InboxList, fillInbox, newRequests, requestImages, requestPrefill, type InboxData, type InboxItem, type InboxRequest} from './inbox';
import {matchPrLink, sessionPrLinks, type PrProvider} from '../shared/pr-links';

import {QuestionCard} from './question';
import {LearnOffer, LearningsPanel} from './lessons';
import {AutomationsPanel} from './automations';
import {ActivityStrip, BackgroundButton, BackgroundPanel, BackgroundStrip, backgroundLabel} from './background';
// xterm.js loads only when the terminal is opened.
const TerminalPanel = lazy(() => import('./terminal').then((module) => ({default: module.TerminalPanel})));
/** A setting saved in this browser, so each device keeps its own choices. */
function usePref<T>(key: string, initial: T) {
  const storageKey = storagePrefix + key;
  const [value, setValue] = useState<T>(() => {
    try {
      // Settings saved before the rename to Muster are carried over once.
      const raw = localStorage.getItem(storageKey) ?? (sample ? null : localStorage.getItem('sessionDesk.' + key));
      return raw === null ? initial : (JSON.parse(raw) as T);
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      // Private browsing can refuse storage; the setting then lasts for this page only.
    }
  }, [storageKey, value]);
  return [value, setValue] as const;
}

function ModelPicker(props: {
  models: ModelList | null;
  refreshing: boolean;
  refresh: () => void;
  model: string;
  thinking: string;
  setModel: (value: string) => void;
  setThinking: (value: string) => void;
}) {
  const {models} = props;
  const groups = new Map<string, ModelList['models']>();
  for (const item of models?.models ?? []) {
    if (!groups.has(item.provider)) groups.set(item.provider, []);
    groups.get(item.provider)!.push(item);
  }
  // Large catalogs such as OpenRouter go last so direct providers stay near the top.
  const providers = [...groups.keys()].sort((a, b) => groups.get(a)!.length - groups.get(b)!.length || a.localeCompare(b));
  const known = !props.model || models?.models.some((item) => item.id === props.model);
  return (
    <div className="model-picker">
      <label>
        <span>Model</span>
        <select value={props.model} onChange={(e) => props.setModel(e.target.value)} disabled={!models}>
          <option value="">{models ? `Pi default · ${models.defaults.model || 'not set'}` : 'Loading models…'}</option>
          {!known && <option value={props.model}>{props.model} (unavailable)</option>}
          {providers.map((provider) => (
            <optgroup key={provider} label={provider}>
              {groups.get(provider)!.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.model}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <label>
        <span>Thinking</span>
        <select value={props.thinking} onChange={(e) => props.setThinking(e.target.value)}>
          <option value="">Pi default{models?.defaults.thinking ? ` · ${models.defaults.thinking}` : ''}</option>
          {(models?.thinkingLevels ?? ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']).map((level) => (
            <option key={level} value={level}>
              {level}
            </option>
          ))}
        </select>
      </label>
      <button className="quiet" disabled={props.refreshing} onClick={props.refresh}>
        {props.refreshing ? 'Checking models…' : 'Refresh models'}
      </button>
      <small>Applies to the next message on this device.</small>
    </div>
  );
}

function RequestBanner(props: {
  request: NonNullable<Thread['request']>;
  status?: 'open' | 'done';
  mark: (status: 'open' | 'done') => void;
}) {
  const {request} = props;
  return (
    <div className={'request-banner' + (props.status === 'done' ? ' done' : '')}>
      <span>
        <small>
          From {request.source}
          {request.people.length ? ' · ' + request.people.slice(0, 2).join(', ') : ''}
        </small>
        <strong>{request.title}</strong>
      </span>
      {props.status === 'done' ? (
        <button className="quiet" onClick={() => props.mark('open')} title="Open the request again">
          ✓ Done
        </button>
      ) : (
        <button className="quiet" onClick={() => props.mark('done')} title="Mark the request done in the Inbox">
          Mark done
        </button>
      )}
    </div>
  );
}

/** claude-bridge/claude-opus-5-5 → opus-5-5; the full id is in the chip's tooltip. */
const shortModel = (id: string) =>
  id
    ? id
        .split('/')
        .pop()!
        .replace(/^claude-/, '')
    : 'model';
const tokensLabel = (n: number) => (n >= 1_000_000 ? (n / 1_000_000).toFixed(1) + 'M' : n >= 1000 ? Math.round(n / 1000) + 'k' : String(n));

type CompactionInfo = {reserveTokens: number; source: 'default' | 'pi' | 'model' | 'folder'; enabled: boolean; defaultReserve: number};

/** Slider for where Pi auto-compacts this model, saved to Pi's settings.json. */
function AutoCompact(props: {model: string; contextWindow: number; cwd: string; onPoint: (tokens: number | null) => void}) {
  const {model, contextWindow, cwd} = props;
  const [info, setInfo] = useState<CompactionInfo | null>(null);
  const [value, setValue] = useState(0);
  const [status, setStatus] = useState('');
  const timer = useRef<number | undefined>(undefined);
  const step = contextWindow >= 400_000 ? 10_000 : contextWindow >= 100_000 ? 5_000 : 1_000;
  const fullAt = info ? contextWindow - info.defaultReserve : contextWindow;
  const min = Math.max(step * 2, Math.ceil((contextWindow * 0.1) / step) * step);
  useEffect(() => {
    let live = true;
    api(`/compaction?model=${encodeURIComponent(model)}&cwd=${encodeURIComponent(cwd)}`)
      .then((data: CompactionInfo) => {
        if (!live) return;
        setInfo(data);
        setValue(contextWindow - data.reserveTokens);
        props.onPoint(contextWindow - data.reserveTokens);
      })
      .catch((error) => live && setStatus(error.message));
    return () => {
      live = false;
      window.clearTimeout(timer.current);
    };
  }, [model, contextWindow, cwd]);
  if (!info) return status ? <small>{status}</small> : null;
  const locked = info.source === 'folder';
  const save = (next: number) => {
    window.clearTimeout(timer.current);
    setStatus('');
    timer.current = window.setTimeout(async () => {
      try {
        // At the far right the override is removed and Pi's own setting applies again.
        const data: CompactionInfo = await api('/compaction', {model, contextWindow, cwd, threshold: next >= fullAt ? null : next});
        setInfo(data);
        setStatus('Saved. Applies from the next message.');
      } catch (error: any) {
        setStatus(error.message);
      }
    }, 600);
  };
  const atDefault = value >= fullAt;
  return (
    <div className="auto-compact">
      <label htmlFor="auto-compact-range">
        <span>Auto-compact at</span>
        <strong>
          {tokensLabel(value)} ({Math.round((value / contextWindow) * 100)}%)
        </strong>
      </label>
      <input
        id="auto-compact-range"
        type="range"
        min={min}
        max={fullAt}
        step={step}
        value={Math.min(Math.max(value, min), fullAt)}
        disabled={locked}
        onChange={(event) => {
          const next = Number(event.target.value);
          setValue(next);
          props.onPoint(next);
          save(next);
        }}
      />
      <small>
        {locked
          ? "Set by this folder's .pi/settings.json."
          : status ||
            (atDefault
              ? `Pi's default: just before the window is full. Applies to every ${shortModel(model)} thread.`
              : `Applies to every ${shortModel(model)} thread, in Muster and in Pi.`)}
      </small>
      {!info.enabled && <small>Auto-compaction is turned off in Pi's settings.</small>}
      {!locked && !atDefault && (
        <button
          className="quiet auto-compact-reset"
          onClick={() => {
            setValue(fullAt);
            props.onPoint(fullAt);
            save(fullAt);
          }}
        >
          Reset to Pi default
        </button>
      )}
    </div>
  );
}

/** How full the model's context window is, as a ring with the percentage. */
function ContextMeter(props: {
  usage?: Thread['contextUsage'];
  cwd: string;
  model: string;
  canCompact: boolean;
  compact: () => void;
  compacting?: boolean;
}) {
  const {usage} = props;
  const [open, setOpen] = useState(false);
  const [point, setPoint] = useState<number | null>(null);
  if (!usage || !usage.contextWindow) return null;
  const known = usage.percent !== null && usage.tokens !== null;
  const percent = known ? Math.min(100, Math.max(0, usage.percent!)) : 0;
  const level = percent >= 90 ? 'full' : percent >= 70 ? 'high' : 'ok';
  const summary = known
    ? `${tokensLabel(usage.tokens!)} / ${tokensLabel(usage.contextWindow)} tokens`
    : `– / ${tokensLabel(usage.contextWindow)} tokens`;
  const circumference = 2 * Math.PI * 9;
  return (
    <div className="menu-wrap">
      <button
        className={'context-meter ' + level + (props.compacting ? ' compacting' : '')}
        title={`Context: ${summary}${known ? ` (${percent}%)` : ''}. Tap for details.`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <circle cx="12" cy="12" r="9" className="track" />
          <circle
            cx="12"
            cy="12"
            r="9"
            className="fill"
            strokeDasharray={`${(percent / 100) * circumference} ${circumference}`}
            transform="rotate(-90 12 12)"
          />
        </svg>
        <span>{known ? percent + '%' : '–'}</span>
      </button>
      {open && (
        <>
          <div className="menu-backdrop" onClick={() => setOpen(false)} />
          <div className="thread-menu context-details" role="dialog" aria-label="Context usage">
            <strong className={level}>{summary}</strong>
            <div className="context-bar">
              <span className={level} style={{width: percent + '%'}} />
              {point !== null && <i className="context-mark" style={{left: Math.min(100, (point / usage.contextWindow) * 100) + '%'}} />}
            </div>
            <small>
              {known ? `${percent}% of the context window used` : 'Measured after the next reply (just compacted or not run yet)'}
            </small>
            <small>
              {shortModel(props.model)} · {tokensLabel(usage.contextWindow)} window
            </small>
            <small>Updated {ago(usage.at / 1000)}</small>
            {props.model.includes('/') && (
              <AutoCompact model={props.model} contextWindow={usage.contextWindow} cwd={props.cwd} onPoint={setPoint} />
            )}
            <button
              className="menu-item"
              disabled={!props.canCompact}
              onClick={() => {
                setOpen(false);
                props.compact();
              }}
            >
              Compact now: summarise earlier turns
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Lightbox({src, close}: {src: string; close: () => void}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);
  return (
    <div className="lightbox" role="dialog" aria-label="Image" onClick={close}>
      <img src={src} alt="" />
      <button className="lightbox-close" aria-label="Close image" onClick={close}>
        ×
      </button>
    </div>
  );
}

const ACTIVE = ['running', 'preparing', 'paused'];

/** A thread's title without the "Automation name: " that older Inbox threads start with; the Inbox icon says it instead. */
const threadTitle = (t: Pick<Thread, 'title' | 'automation' | 'request'>) =>
  t.request && t.automation && t.title.startsWith(t.automation.name + ': ') ? t.title.slice(t.automation.name.length + 2) : t.title;

/** The icon for each kind of Inbox source; anything else gets the Inbox tray. */
const SOURCE_ICONS: Record<string, React.ReactNode> = {
  chat: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
  email: (
    <>
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="m22 7-10 6L2 7" />
    </>
  ),
  meeting: (
    <>
      <path d="m16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 11" />
      <rect x="2" y="6" width="14" height="12" rx="2" />
    </>
  ),
  ticket: (
    <>
      <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
      <path d="M13 5v2M13 11v2M13 17v2" />
    </>
  ),
  inbox: (
    <>
      <path d="M22 12h-6l-2 3h-4l-2-3H2" />
      <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
    </>
  ),
};
/** Threads linked before requests recorded their kind: tell it from the source's name. */
const SOURCE_KINDS: Record<string, string> = {
  teams: 'chat',
  outlook: 'email',
  gmail: 'email',
  email: 'email',
  fathom: 'meeting',
  tickets: 'ticket',
};

/** Marks a thread that works on an Inbox request, with an icon for where the request came from. */
function InboxMark(props: {thread: Pick<Thread, 'automation' | 'request'>}) {
  const {request, automation} = props.thread;
  if (!request) return null;
  const kind = request.kind ?? SOURCE_KINDS[request.source.toLowerCase()];
  const icon = (kind && SOURCE_ICONS[kind]) || SOURCE_ICONS.inbox;
  const label = `From ${request.source}${request.people.length ? ': ' + request.people.join(', ') : ''}${automation ? ` · started by ${automation.name}` : ''}`;
  return (
    <svg
      className="inbox-mark"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      role="img"
      aria-label={label}
    >
      <title>{label}</title>
      {icon}
    </svg>
  );
}

function Login({done}: {done: () => void}) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api('/login', {password});
      setPassword('');
      done();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="login">
      <div className="login-card">
        <img className="mark" src="/icons/icon-192.png" alt="" />
        <span className="eyebrow">ALL YOUR AGENTS, ONE PLACE</span>
        <h1>Muster</h1>
        <p>
          Search earlier work. Start the next thread.
          <br />
          Take over BrowserOS when it needs you.
        </p>
        <form onSubmit={submit}>
          <label htmlFor="password">Owner password</label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
            required
          />
          <button className="primary" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <small>
          The initial password is saved on your desktop in <code>initial-password.txt</code> in Muster's data folder (
          <code>~/.local/share/muster</code> unless you set <code>MUSTER_DATA_DIR</code>). Muster prints the path when it starts.
        </small>
      </div>
    </main>
  );
}

function helpRequest(threads: Thread[]) {
  return threads.filter((t) => t.help && t.attention?.kind === 'help').sort((a, b) => b.help!.at - a.help!.at)[0];
}

function BrowserPanel(props: {hide: () => void; release: () => void; request?: Thread}) {
  const modal = useIsModal();
  const request = props.request;
  return (
    <section className="browser-panel" role="dialog" aria-modal={modal} aria-label="Remote BrowserOS">
      <header>
        {request ? (
          <div className="browser-ask">
            <small>The agent is waiting for you to</small>
            <strong>{request.help!.text.trim() || 'help on this page. It didn’t say what; check the thread.'}</strong>
            <small>{request.title}</small>
          </div>
        ) : (
          <div>
            <strong>BrowserOS · your desktop session</strong>
            <small>The agent is paused while you have the browser.</small>
          </div>
        )}
        <button onClick={props.hide}>Hide</button>
        <button className="primary" onClick={props.release}>
          {request ? 'Done, hand back' : 'Return control to agent'}
        </button>
      </header>
      <iframe title="Live BrowserOS remote view" src="/viewer" sandbox="allow-scripts allow-same-origin" />
      <footer>
        Credentials you type here go to the page, not the chat. Native OS dialogs, Touch ID and security keys may need physical access.
        Other agents outside Muster are not paused.
      </footer>
    </section>
  );
}

/** The Muster icon with a spinning ring, for anything that is loading. Matches the splash in index.html. */
function LoadingMark({label}: {label: string}) {
  return (
    <div className="boot" role="status" aria-live="polite">
      <div className="boot-mark">
        <img src="/icons/icon-192.png" alt="" />
      </div>
      <span>{label}</span>
    </div>
  );
}

/**
 * Covers the chat with the loading mark until a thread's saved messages arrive, instead of an empty chat.
 * Gives up after 15 seconds so a slow or failed load still leaves the chat usable.
 */
function ChatLoading({expected}: {expected: boolean}) {
  const [done, setDone] = useState(!expected);
  useEffect(() => {
    if (done) return;
    // Watches the rendered chat, which works whatever CopilotKit's hooks expose in this version.
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (document.querySelector('.copilotKitMessages .copilotKitMessage') || Date.now() - started > 15_000) setDone(true);
    }, 80);
    return () => window.clearInterval(timer);
  }, [done]);
  if (done) return null;
  return (
    <div className="chat-loading">
      <LoadingMark label="Loading messages…" />
    </div>
  );
}

/** The open thread lives in the URL, so a reload, the back button or a saved link reopens it. */
const threadInUrl = () => new URLSearchParams(location.search).get('thread') || '';
function urlWith(changes: Record<string, string>) {
  const params = new URLSearchParams(location.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  const query = params.toString();
  return location.pathname + (query ? '?' + query : '');
}

export function Workspace({desktop = false}: {desktop?: boolean}) {
  const [configure, setConfigure] = useState<false | 'provider' | 'sources' | 'apps'>(false);
  const [showWorkspaceGuide, setShowWorkspaceGuide] = useState(false);
  const [sidebar, setSidebar] = usePref('sidebar', true);
  const [review, setReview] = useState(false);
  const [signed, setSigned] = useState<boolean | undefined>();
  const [unreachable, setUnreachable] = useState(false);
  useEffect(() => {
    if (signed === false) {
      chatDrafts.clear();
      sessionStorage.removeItem(storagePrefix + 'finderQuery');
      sessionStorage.removeItem(storagePrefix + 'finderId');
    }
  }, [signed]);
  const [status, setStatus] = useState<any>();
  const [threads, setThreads] = useState<Thread[]>([]);
  const [thread, setThread] = useState<Thread | null>(null);
  // Slash commands for the open thread's folder; the server caches them, so switching threads is cheap.
  const [commands, setCommands] = useState<SlashCommand[] | undefined>(undefined);
  useEffect(() => {
    setCommands(undefined);
    if (!thread?.id) return;
    let live = true;
    api(`/threads/${thread.id}/commands`)
      .then((data) => live && setCommands(data.commands))
      .catch(() => live && setCommands([]));
    return () => {
      live = false;
    };
  }, [thread?.id]);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<Source[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [picked, setPicked] = useState<Map<string, Source>>(new Map());
  const previewRequest = useRef(0);
  const [preview, setPreview] = useState<Source | null>(null);
  const [cwd, setCwd] = usePref('workingDirectory', '');

  const [showThinking, setShowThinking] = usePref('showThinking', false);
  const [showTools, setShowTools] = usePref('showToolCalls', false);
  const [menu, setMenu] = useState(false);
  const [modelMenu, setModelMenu] = useState(false);
  const [appMenu, setAppMenu] = useState(false);
  // Modules: integrations with actions such as deploys (Settings → Modules, the ⚡ Actions panel).
  const [moduleList, setModuleList] = useState<ModuleInfo[]>([]);
  const [handoff,setHandoff]=useState<{id:string;text:string}>();
  const [requestId, setRequestId] = useState('');
  const [panel, changePanel] = useState<
    '' | 'Task review' | 'actions' | 'modules' | 'mcp' | 'terminal' | 'Inbox' | 'Context' | 'learnings' | 'automations'
  >(() => (navigator.userAgent.includes('Electron/') && location.search === '?panel=terminal' ? 'terminal' : ''));
  // A module to open straight to in Module settings; the menu opens the picker.
  const [moduleFocus, setModuleFocus] = useState('');
  const [notices, setNotices] = useState<Notice[]>([]);
  const [notificationsEnabled, setNotify] = usePref('notifications', true);
  const [permission, setPermission] = useState(() => typeof Notification === 'undefined' ? 'denied' : Notification.permission);
  const notify = notificationsEnabled && permission === 'granted';

  const [lightbox, setLightbox] = useState('');
  // null: Files panel closed; '' : the list; an id: that file's preview.
  const [filesOpen, setFilesOpen] = useState<string | null>(null);
  const [backgroundOpen, setBackgroundOpen] = useState(false);
  const [visited, setVisited] = useState<Set<string>>(new Set());
  const setPanel = (value: React.SetStateAction<typeof panel>) => {
    const next = typeof value === 'function' ? value(panel) : value;
    changePanel(next);
    if (next) setVisited((previous) => new Set([...previous, next]));
    if (desktop && next) {
      setFilesOpen(null);
      setBackgroundOpen(false);
      setPreview(null);
      setBrowser(false);
      setReview(false);
    }
  };
  const openId = useRef('');

  // Any image in the chat, thinking or the queue of images to send opens full screen.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (target.tagName !== 'IMG') return;
      if (!target.closest('.copilotKitMessage, .thinking, .copilotKitAttachmentQueue, .finder-summary, .tool-images')) return;
      event.preventDefault();
      event.stopPropagation();
      setLightbox((target as HTMLImageElement).currentSrc || (target as HTMLImageElement).src);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);
  // Table cells stay on one line so rows are compact; cells with long text are marked so they can wrap.
  useEffect(() => {
    const mark = () => {
      // Rechecked on every change: a streamed cell can start short and grow.
      document.querySelectorAll<HTMLTableCellElement>('.copilotKitMessage td, .thinking-body td, .file-markdown td').forEach((cell) => {
        const long = (cell.textContent ?? '').trim().length > 48;
        if (cell.classList.contains('long-cell') !== long) cell.classList.toggle('long-cell', long);
      });
    };
    let pending = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(mark);
    });
    observer.observe(document.body, {childList: true, subtree: true, characterData: true});
    mark();
    return () => observer.disconnect();
  }, []);
  // Markdown links render with the message. Also mark shared paths in inline code once the file is listed.
  // Links to pull requests open them in the PR panel when a module for the code host is installed;
  // Cmd- or Ctrl-click still goes to the code host.
  const openThread_ = useRef<Thread | null>(null);
  const prProviders_ = useRef<PrProvider[]>([]);
  useEffect(() => {
    const mark = () => {
      const open = openThread_.current;
      if (!open) return;
      const prs = new Set(sessionPrLinks(open.messages, prProviders_.current).map((link) => link.url));
      document.querySelectorAll<HTMLElement>('.copilotKitMessage code, .copilotKitMessage a').forEach((element) => {
        if (element.closest('pre') || (element.tagName === 'CODE' && element.closest('a'))) return;
        // The message renderer owns file links; only inline code is marked here.
        if (element.tagName === 'A' && element.dataset.file) return;
        const target = element.tagName === 'A' ? element.getAttribute('href') || '' : element.textContent || '';
        const file =
          element.tagName === 'CODE' && open.files?.length
            ? matchFile(open, target.trim().replace(/^(?:file:\/\/|sandbox:)/, '').replace(/[),.;:]+$/, ''))
            : undefined;
        // React can reuse a text node after its attachment is unlisted or a provider is removed.
        if (element.dataset.file && !file) {
          element.classList.remove('file-link');
          delete element.dataset.file;
          if (element.tagName === 'CODE') {
            element.removeAttribute('tabindex');
            element.removeAttribute('role');
          }
        }
        if (file) {
          element.classList.add('file-link');
          element.dataset.file = file.id;
          if (element.tagName === 'CODE') {
            element.setAttribute('role', 'button');
            element.tabIndex = 0;
          }
          return;
        }
        const pr = element.tagName === 'A' && prs.size ? matchPrLink(target, prProviders_.current) : undefined;
        if (element.dataset.pr && (!pr || !prs.has(pr.url))) {
          element.classList.remove('file-link', 'pr-link');
          delete element.dataset.pr;
          element.removeAttribute('title');
        }
        if (pr && prs.has(pr.url)) {
          element.classList.add('file-link', 'pr-link');
          element.dataset.pr = pr.url;
          element.title = `Open #${pr.number} in Pull requests. Cmd- or Ctrl-click for the code host.`;
        }
      });
    };
    const onClick = (event: MouseEvent) => {
      const link = (event.target as HTMLElement).closest<HTMLElement>('.file-link[data-file], .file-link[data-pr]');
      if (!link) return;
      if (link.dataset.pr && (event.metaKey || event.ctrlKey || event.shiftKey)) return;
      event.preventDefault();
      event.stopPropagation();
      setFilesOpen(link.dataset.pr ? 'pr:' + link.dataset.pr : link.dataset.file!);
    };
    const onFileKey = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      const element = event.target;
      if (!(element instanceof HTMLElement) || !element.matches('code.file-link[data-file]')) return;
      event.preventDefault();
      element.click();
    };
    let pending = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(mark);
    });
    observer.observe(document.body, {childList: true, subtree: true, characterData: true});
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onFileKey, true);
    const interval = setInterval(mark, 2000);
    return () => {
      observer.disconnect();
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onFileKey, true);
      clearInterval(interval);
    };
  }, []);
  // Set while a compaction started from the header runs, so the chat reloads to show its note.
  const compacting = useRef('');
  const channel = useMemo(() => (thread ? threadChannel<Thread>(thread.id, api, !!sample) : null), [thread?.id]);
  const selectedChannel = useRef(channel);
  selectedChannel.current = channel;
  // Bumping this remounts the chat, which reconnects and reloads the thread's latest messages.
  // A new scope invalidates in-flight history requests and preselected sources in every connected window.
  const lastScope = useRef<string | undefined>(undefined);
  useEffect(() => {
    const scope = status?.setup?.scope;
    if (!scope) return;
    if (lastScope.current && lastScope.current !== scope) {
      previewRequest.current++;
      setPreview(null);
      setSelected([]);
      setResults([]);
      setPicked(new Map());
      sessionStorage.removeItem(storagePrefix + 'finderId');
      sessionStorage.removeItem(storagePrefix + 'finderQuery');
      setFreshStart((value) => value + 1);
    }
    lastScope.current = scope;
  }, [status?.setup?.scope]);
  const [chatVersion, setChatVersion] = useState(0);
  const [model, setModel] = usePref('model', '');
  const [thinking, setThinking] = usePref('thinking', '');
  const [models, setModels] = useState<ModelList | null>(null);
  // A stable object, so CopilotKit sees new properties only when the choice changes.
  const runProperties = useMemo(() => ({model, thinking}), [model, thinking]);
  const [showContext, setShowContext] = useState(false);
  const [browser, setBrowser] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'history' | 'threads' | 'inbox'>('threads');
  // Inbox from module feeds such as Teams; checked on the server, fetched here every 30 seconds.
  const [inbox, setInbox] = useState<InboxData | null>(null);
  const loadInbox = () =>
    api('/inbox')
      .then((data) => setInbox(fillInbox(data)))
      .catch(() => {});
  const [mobile, setMobile] = useState(false);
  const [activity, setActivity] = useState('');
  const [searching, setSearching] = useState(false);
  const current = useRef<Thread | null>(null);
  current.current = thread;
  openThread_.current = thread;
  // A different thread closes the Files panel.
  if (openId.current !== (thread?.id ?? '')) {
    openId.current = thread?.id ?? '';
    if (filesOpen !== null) setFilesOpen(null);
    if (review) setReview(false);
  }

  // Open the thread named in the URL once signed in, and again when the back or forward button changes it.
  const restoring = useRef(!!threadInUrl());
  const navigation = useRef(0);
  const [opening, setOpening] = useState('');
  const invalidateSelection = () => {
    previewRequest.current++;
    setPreview(null);
    setOpening('');
    setLoadingThread(false);
    restoring.current = false;
    return ++navigation.current;
  };
  // While a thread named in the URL loads, show a loading mark rather than flashing the start screen.
  const [loadingThread, setLoadingThread] = useState(() => !!threadInUrl());
  useEffect(() => {
    if (!signed) return;
    const open = async () => {
      const id = threadInUrl();
      const revision = invalidateSelection();
      restoring.current = true;
      try {
        if (id === (current.current?.id ?? '')) return;
        if (!id) {
          setThread(null);
          return;
        }
        setLoadingThread(true);
        const next = await api('/threads/' + encodeURIComponent(id));
        if (revision !== navigation.current || threadInUrl() !== id) return;
        setThread(next);
        setTab('threads');
      } catch {
        if (revision !== navigation.current) return;
        setThread(null);
        // Deleted or unknown thread: fall back to the start screen.
        history.replaceState(null, '', urlWith({thread: ''}));
      } finally {
        if (revision !== navigation.current) return;
        restoring.current = false;
        setLoadingThread(false);
      }
    };
    const last = localStorage.getItem(storagePrefix + 'lastThread');
    if (!threadInUrl() && !sample && last && /^[a-f0-9-]{36}$/.test(last)) history.replaceState(null, '', urlWith({thread: last}));
    void open();
    window.addEventListener('popstate', open);
    return () => {
      navigation.current++;
      window.removeEventListener('popstate', open);
    };
  }, [signed]);
  useEffect(() => {
    if (restoring.current) return;
    const id = thread?.id ?? '';
    if (id && !sample) localStorage.setItem(storagePrefix + 'lastThread', id);
    if (threadInUrl() !== id) history.pushState(null, '', urlWith({thread: id}));
  }, [thread?.id]);

  const refresh = async () => {
    try {
      const nextStatus = await api('/status');
      setSigned(true);
      setUnreachable(false);
      setStatus(nextStatus);
      setCwd((value) => value || nextStatus.defaultCwd);
      setThreads(await api('/threads'));
      // A reply that comes back after the owner opened another thread must not switch the view back.
      const active = selectedChannel.current;
      if (active) {
        const next = await active.read();
        if (next && selectedChannel.current === active) setThread(next);
      }
    } catch (e: any) {
      setUnreachable(true);
    }
  };

  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const chatBusy = useRef(false);
  // CopilotChat calls this after every render, not only when the run state changes. Refreshing on
  // every call re-rendered the chat and looped, so refresh only when a run actually finishes.
  // The open thread, while this page is on screen, counts as seen; its reply is not "unread".
  const viewing = (id: string) => current.current?.id === id && document.visibilityState === 'visible';
  const openAttention = threads.find((t) => t.id === thread?.id)?.attention;
  useEffect(() => {
    if (!thread || !openAttention || openAttention.kind === 'help' || openAttention.kind === 'queue') return;
    if (document.visibilityState !== 'visible') return;
    void api('/threads/' + thread.id + '/seen', {}).catch(() => {});
    setThreads((list) => list.map((t) => (t.id === thread.id ? {...t, attention: undefined} : t)));
  }, [thread?.id, openAttention?.at]);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') setThreads((list) => [...list]);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // A thread that starts waiting on you while you look elsewhere raises a notice, and a system
  // notification if they are switched on. The first list load only records what is already waiting.
  const lastAttention = useRef<Map<string, number> | null>(null);
  useEffect(() => {
    const previous = lastAttention.current;
    const next = new Map<string, number>();
    for (const t of threads) if (t.attention) next.set(t.id, t.attention.at);
    lastAttention.current = next;
    if (!previous) return;
    for (const t of threads) {
      const attention = t.attention;
      if (!attention || previous.get(t.id) === attention.at || viewing(t.id)) continue;
      setNotices((list) =>
        [{id: t.id + attention.at, thread: t.id, title: threadTitle(t), attention}, ...list.filter((n) => n.thread !== t.id)].slice(0, 3),
      );
      if (
        !desktop &&
        !sample &&
        !status?.preview &&
        notify &&
        document.visibilityState !== 'visible' &&
        typeof Notification !== 'undefined' && Notification.permission === 'granted'
      ) {
        const shown = new Notification(threadTitle(t).slice(0, 80), {body: attention.label, tag: t.id});
        shown.onclick = () => {
          window.focus();
          void openById(t.id);
          shown.close();
        };
      }
    }
    setNotices((list) => list.filter((n) => next.get(n.thread) === n.attention.at));
  }, [threads]);

  useEffect(() => {
    if (!signed) return;
    void loadInbox();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadInbox();
    }, 30_000);
    const onVisible = () => document.visibilityState === 'visible' && void loadInbox();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [signed]);
  // While a check or the grouping runs, look again soon for its results.
  useEffect(() => {
    if (!inbox?.feeds.some((feed) => feed.running) && !inbox?.triage.running && !inbox?.pending) return;
    const timer = window.setTimeout(() => void loadInbox(), 3000);
    return () => window.clearTimeout(timer);
  }, [inbox]);
  const markRequest = (id: string, change: {status?: 'open' | 'done'}) =>
    void api('/inbox/requests/' + id, change)
      .then((data) => setInbox(fillInbox(data)))
      .catch(report);
  /** Starts a session from a request, with the ask and its messages ready in the box for the owner's instruction. */
  const startFromInbox = async (request: InboxRequest, messages: InboxItem[], mode = 'prepare') => {
    try {
      const created = await api('/threads', {cwd, sources: [], automatic: false});
      setInbox(fillInbox(await api('/inbox/requests/' + request.id, {thread: created.id})));
      setPanel('');
      openThread(created, fromInbox(mode, requestPrefill(request, messages)), requestImages(messages));
    } catch (e) {
      report(e);
    }
  };
  const inboxUnread = newRequests(inbox);

  const waiting = threads.filter((t) => t.attention && !viewing(t.id)).length;
  // Threads by project. The choice is remembered on this device; a project with no threads left falls back to all.
  const [projectFilter, setProjectFilter] = useState(() => localStorage.getItem(storagePrefix + 'projectFilter') ?? '');
  useEffect(() => localStorage.setItem(storagePrefix + 'projectFilter', projectFilter), [projectFilter]);
  const projectOptions = useMemo(() => {
    const counts = new Map<string, {key: string; name: string; count: number}>();
    for (const t of threads) {
      for (const p of t.projects ?? []) {
        const entry = counts.get(p.key) ?? {...p, count: 0};
        entry.count++;
        counts.set(p.key, entry);
      }
    }
    return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [threads]);
  const unprojected = threads.filter((t) => !t.projects?.length).length;
  const activeFilter =
    projectFilter === '-' ? (unprojected ? '-' : '') : projectOptions.some((p) => p.key === projectFilter) ? projectFilter : '';
  const shownThreads = !activeFilter
    ? threads
    : activeFilter === '-'
      ? threads.filter((t) => !t.projects?.length)
      : threads.filter((t) => t.projects?.some((p) => p.key === activeFilter));
  useEffect(() => {
    document.title = (waiting ? `(${waiting}) ` : '') + 'Muster';
  }, [waiting]);

  // The thread being opened from the list or a notice; the workspace shows a loading mark until it arrives.
  const openById = async (id: string, prefill = '', images: string[] = []) => {
    if (prefill) fillDraft(id, prefill, images);
    const revision = invalidateSelection();
    if (id === current.current?.id) {
      if (threadInUrl() !== id) history.pushState(null, '', urlWith({thread: id}));
      setMobile(false);
      return;
    }
    setOpening(id);
    setMobile(false);
    try {
      const next = await api('/threads/' + id);
      // A later tap on another thread wins.
      if (revision !== navigation.current) return;
      setThread(next);
      setTab('threads');
    } catch (e) {
      if (revision === navigation.current) report(e);
    } finally {
      if (revision === navigation.current) {
        setOpening('');
      }
    }
  };

  useEffect(() => {
    if (!signed) return;
    void api('/modules')
      .then((data) => setModuleList(data.modules))
      .catch(() => {});
  }, [signed]);

  useEffect(() => {
    if (!desktop) return;
    const navigate = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (id) void openById(id);
      else newSession();
    };
    const key = (e: KeyboardEvent) => {
      if (!e.metaKey || e.altKey || e.shiftKey) return;
      if (e.key === 'b') setSidebar((v) => !v);
      else if (e.key === 'k') {
        setSidebar(true);
        setTab('history');
        requestAnimationFrame(() => document.getElementById('search')?.focus());
      } else if (e.key === 'n') newSession();
      else return;
      e.preventDefault();
    };
    window.addEventListener('muster:navigate', navigate);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('muster:navigate', navigate);
      window.removeEventListener('keydown', key);
    };
  });

  // Ctrl+` opens or hides the terminal, as in code editors.
  useEffect(() => {
    if (!signed) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.key === '`') {
        event.preventDefault();
        setPanel((open) => (open === 'terminal' ? '' : 'terminal'));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [signed, panel]);

  const toggleNotify = async () => {
    setAppMenu(false);
    if (typeof Notification === 'undefined') {
      setError('This browser cannot show notifications. On iPhone, add Muster to the Home Screen first.');
      return;
    }
    if (notify) {
      setNotify(false);
      return;
    }
    const result = await Notification.requestPermission();
    setPermission(result);
    setNotify(result === 'granted');
    if (result !== 'granted') setError('Notifications are blocked for this site in your browser settings.');
  };

  const onChatProgress = useCallback((busy: boolean) => {
    if (chatBusy.current && !busy) void refreshRef.current();
    chatBusy.current = busy;
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 4000);
    const signedOut = () => (desktop ? setUnreachable(true) : setSigned(false));
    window.addEventListener('signed-out', signedOut);
    return () => {
      clearInterval(timer);
      window.removeEventListener('signed-out', signedOut);
    };
  }, []);

  // Setup has its own scoped search. Always fetch the sidebar again on returning,
  // even if indexing finished while the wizard was open and the scope did not change.
  const workspaceReady = !configure && (!status?.setup || status.setup.step === 'ready');
  useEffect(() => {
    if (!signed || !workspaceReady || (status?.setup && !status.setup.history?.sources.length)) {
      setResults([]);
      setWarnings([]);
      setSearching(false);
      return;
    }
    let live = true;
    setSearching(true);
    const timer = setTimeout(() => {
      api('/search?q=' + encodeURIComponent(search))
        .then((found) => {
          if (!live) return;
          setResults(found.results);
          setWarnings(found.warnings || []);
        })
        .catch((e) => live && setError(e.message))
        .finally(() => live && setSearching(false));
    }, 450);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [search, signed, workspaceReady, status?.setup?.scope, status?.index?.finished]);

  const [checkingModels, setCheckingModels] = useState(false);
  const modelRequest = useRef(false);
  const loadModels = useCallback(async (recheck = false) => {
    if (modelRequest.current) return;
    modelRequest.current = true;
    setCheckingModels(true);
    try {
      setModels(await api(recheck ? '/models?recheck=1' : '/models'));
    } catch (e: any) {
      setError(e.message);
    } finally {
      modelRequest.current = false;
      setCheckingModels(false);
    }
  }, []);
  // The model list feeds the header chip, so load it after signing in, and again when the picker opens.
  useEffect(() => {
    if (!signed || models || (status?.setup && ['welcome', 'sources'].includes(status.setup.step))) return;
    void loadModels();
  }, [signed, status?.setup?.step]);
  useEffect(() => {
    if (signed && modelMenu) void loadModels();
  }, [signed, modelMenu, loadModels]);

  // One stream per open thread. It follows every run on the thread, including runs started later.
  useEffect(() => {
    setMenu(false);
    setShowContext(false);
    setBackgroundOpen(false);
    if (!channel || !signed) return;
    setActivity('');
    let steered = false;
    return channel.subscribe(
      (state) => setThread((open) => (open?.id === channel.id ? {...open, ...state} : open)),
      (event) => {
        if (selectedChannel.current !== channel) return;
        if (event.type === 'snapshot') setActivity(event.output || '');
        if (event.type === 'FILES') setThread((open) => (open ? {...open, files: event.files} : open));
        if (event.type === 'ACTIVITY' && typeof event.activity === 'string') {
          setThread((open) => (open?.run ? {...open, run: {...open.run, activity: event.activity}} : open));
        }
        if (event.type === 'QUESTION') {
          setThread((open) => (open ? {...open, question: event.question ?? undefined} : open));
          void refresh();
        }
        if (event.type === 'BACKGROUND') {
          setThread((open) => (open ? {...open, background: event.background} : open));
          void refresh();
        }
        if (event.type === 'QUEUE') {
          // The chat showed a message that the server queued instead; reload to show the real state.
          if (event.fallback) reloadRef.current();
          if (event.steered) steered = true;
          if (event.error) setError(event.error);
        }
        // The server started a queued message; reconnect the chat so it streams that reply.
        if (event.type === 'SERVER_RUN') reloadRef.current();
        // Muster added a note after the reply, such as a lesson learned from the owner's message.
        if (event.type === 'NOTE') reloadRef.current();
        // A message sent into the running reply carried images, which the stream does not: fetch the saved thread,
        // whose copy of the message has them.
        if (event.type === 'MESSAGES') void refresh();
        if (event.type === 'RUN_STARTED') {
          setActivity('');
          void refresh();
        }
        if (event.type === 'TEXT_MESSAGE_CONTENT') setActivity((text) => (text + event.delta).slice(-50_000));
        if (event.type === 'RUN_FINISHED' || event.type === 'RUN_ERROR') {
          // A steered message is saved in the thread but was never part of the chat's own stream.
          if (steered) {
            steered = false;
            reloadRef.current();
          } else if (compacting.current === current.current?.id) {
            compacting.current = '';
            reloadRef.current();
          } else {
            void refresh();
          }
        }
      },
      () => void refreshRef.current(),
    );
  }, [channel, signed]);

  const report = (e: any) => setError(e.message);
  const compact = async () => {
    if (!thread) return;
    try {
      compacting.current = thread.id;
      await api('/threads/' + thread.id + '/context', {model: model || undefined});
      void refresh();
    } catch (e) {
      compacting.current = '';
      report(e);
    }
  };

  // Threads opened from an earlier session have no measurement yet; take one quietly.
  const measured = useRef(new Set<string>());
  // A context measurement is quiet and gives way to a new message, so it does not count as busy.
  const threadBusy = !!thread?.run && ACTIVE.includes(thread.run.status) && thread.run.task !== 'stats';
  const queueing = useMemo(
    () => ({
      id: thread?.id ?? '',
      busy: threadBusy || !!status?.takeover,
      retry: async () => {
        if (!thread) return;
        const ok = confirm(
          'Retry your last message?\n\nThe agent starts again from just before it, without this reply. ' +
            'Commands it ran and files it changed are not undone.',
        );
        if (!ok) return;
        try {
          await api('/threads/' + thread.id + '/retry', {model: model || undefined, thinking: thinking || undefined});
        } catch (e) {
          report(e);
        }
      },
      enqueue: async (text: string, images: QueueImage[]) => {
        if (!channel) throw new Error('Open a thread to queue a message.');
        await channel.enqueue({text, images, model: model || undefined, thinking: thinking || undefined});
      },
    }),
    [channel, threadBusy, status?.takeover, model, thinking],
  );
  // Pull-request links count only when an installed module provides them, such as Bitbucket pull requests.
  const prProviders: PrProvider[] = moduleList
    .filter((m) => m.providers?.pullRequests)
    .map((m) => ({module: m.id, links: m.providers!.pullRequests!.links}));
  prProviders_.current = prProviders;
  const prCount = thread ? sessionPrLinks(thread.messages, prProviders).length : 0;
  const savedImages = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const message of thread?.messages ?? []) {
      if (message.role === 'user' && Array.isArray(message.content) && message.content.some((part: any) => part?.type === 'image')) {
        map.set(message.id, message.content);
      }
    }
    return map;
  }, [thread?.messages]);
  const chipModel = model || models?.defaults.model || 'Pi default';
  const chipTitle = `Model: ${chipModel} · thinking ${thinking || models?.defaults.thinking || 'default'}. Click to change.`;
  useEffect(() => {
    if (status?.preview || !thread || thread.contextUsage || threadBusy || measured.current.has(thread.id)) return;
    if (!thread.messages.length) return;
    measured.current.add(thread.id);
    void api('/threads/' + thread.id + '/context?measure=1', {model: model || undefined}).catch(() => {});
  }, [thread?.id, threadBusy]);

  /** Opens a history session as a thread: continue it in place, split a copy, or start new with its context. */
  const openFromSession = async (source: Source, action: SessionAction) => {
    // A session that already has a thread here opens it, so the "open in another Pi" warning doesn't apply.
    const recent = Date.now() / 1000 - source.modified < 300 && !sessionThread(threads, source.path);
    if (
      action === 'continue' &&
      recent &&
      !confirm('This session changed in the last few minutes and may be open in another Pi. Continue anyway?')
    ) {
      return;
    }
    try {
      const created = await api('/threads/from-session', {sessionId: source.id, action, cwd});
      setPreview(null);
      openThread(created);
    } catch (e) {
      report(e);
    }
  };

  /** Full reload: the server forgets cached model lists and the page loads the newest build. */
  const reloadApp = async () => {
    setAppMenu(false);
    try {
      await api('/reload', {});
    } catch {
      // Reload the page regardless; a stale model list refreshes within ten minutes.
    }
    // A fresh URL makes mobile browsers fetch the page instead of reusing a cached copy.
    location.replace(urlWith({r: String(Date.now())}));
  };

  /** Reloads the open chat from the server, keeping any draft in the message box. */
  const reloadChat = () => {
    setChatVersion((version) => version + 1);
    void refresh();
  };
  const reloadRef = useRef(reloadChat);
  reloadRef.current = reloadChat;

  // Mobile browsers pause background tabs, so a chat can miss messages while the app is switched away.
  useEffect(() => {
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
      } else if (hiddenAt && Date.now() - hiddenAt > 3000 && current.current) {
        reloadRef.current();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // The + button: back to an empty start screen, from anywhere.
  const [freshStart, setFreshStart] = useState(0);
  const newSession = () => {
    localStorage.removeItem(storagePrefix + 'lastThread');
    invalidateSelection();
    sessionStorage.removeItem(storagePrefix + 'finderQuery');
    sessionStorage.removeItem(storagePrefix + 'finderId');
    setSelected([]);
    setPicked(new Map());
    setThread(null);
    setActivity('');
    setMobile(false);
    setPanel(desktop ? 'Context' : '');
    setFreshStart((value) => value + 1);
  };

  /** Opens a thread and puts the finder's request in the chat box, ready to send. */
  const openThread = (created: Thread, prefill = '', images: string[] = []) => {
    invalidateSelection();
    if (panel === 'Context') setPanel('');
    if (prefill) fillDraft(created.id, prefill, images);
    setThread(created);
    setMobile(false);
    setTab('threads');
    void refresh();
  };
  const inspect = (id: string) => {
    const revision = ++previewRequest.current;
    return api('/sources/' + id)
      .then((source) => {
        if (previewRequest.current === revision) setPreview(source);
      })
      .catch(report);
  };
  const toggleSource = (id: string) => {
    const source = results.find((item) => item.id === id) || preview;
    if (source) setPicked((current) => new Map(current).set(id, source));
    setSelected((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list.slice(-5), id]));
  };
  const takeControl = async () => {
    try {
      await api('/browser/takeover', {});
      setBrowser(true);
      void refresh();
    } catch (e) {
      report(e);
    }
  };
  const release = async () => {
    try {
      setBrowser(false);
      await api('/browser/release', {});
      void refresh();
    } catch (e) {
      report(e);
    }
  };
  const signOut = async () => {
    // Signed in through Cloudflare Access: end that session, or the next page load signs straight back in.
    if (status?.signIn?.method === 'access') {
      location.href = '/cdn-cgi/access/logout';
      return;
    }
    await api('/logout', {});
    setSigned(false);
    setBrowser(false);
  };
  const reindex = () =>
    api('/index', {})
      .then(() => refresh())
      .catch(report);

  if ((signed === undefined && unreachable) || (desktop && signed === false))
    return (
      <main className="setup-flow">
        <section>
          <h1>Waiting for Muster</h1>
          <p>
            The local service or desktop sign-in is unavailable. Check the service and port, then retry. Your data stays on this computer.
          </p>
          <button onClick={() => void refresh()}>Retry</button>
          {desktop && <button onClick={() => void window.musterMac?.switchMode(true)}>Open offline sample</button>}
        </section>
      </main>
    );
  if (signed === undefined) {
    return (
      <main className="loading">
        <LoadingMark label="Connecting to your desktop…" />
      </main>
    );
  }
  if (!signed) return <Login done={() => void refresh()} />;

  if (status?.setup && (configure || status.setup.step !== 'ready'))
    return (
      <Setup
        status={status}
        api={api}
        editing={configure}
        cancel={() => setConfigure(false)}
        reviewModule={id => {
          setModuleFocus(id);
          setPanel('modules');
        }}
        done={async (next, folder, chosen, created, draft) => {
          if (!configure || created) {
            setSidebar(true);
            setTab('threads');
            setShowWorkspaceGuide(true);
          } else if (configure === 'sources') {
            setTab(next.history?.sources.length ? 'history' : 'threads');
          }
          if (chosen) setModel(chosen);
          if (created) {
            setProjectFilter('');
            openThread(created, draft);
          }
          setStatus({...status, setup: next});
          if (folder) setCwd(folder);
          setSelected([]);
          setPicked(new Map());
          setSearch('');
          sessionStorage.removeItem(storagePrefix + 'finderQuery');
          sessionStorage.removeItem(storagePrefix + 'finderId');
          setPreview(null);
          setConfigure(false);
          setModels(null);
          await refresh();
        }}
      />
    );
  const running = threadBusy;
  const compactingNow = running && thread?.run?.task === 'compact';
  const index = status?.index;
  const indexLabel = index?.running
    ? `${index.phase} · ${index.processed}/${index.total}`
    : index?.phase === 'failed' || index?.phase === 'interrupted'
      ? `Index ${index.phase}: ${index.error || 'refresh to retry'}`
      : `${index?.sessions || 0} sessions · updated ${index?.finished ? ago(index.finished) : 'never'}`;

  const options = {
    cwd,
    setCwd,
    model,
    selected,
    inspect,
    remove: toggleSource,
    context: selected.flatMap((id) => (picked.has(id) ? [picked.get(id)!] : [])),
    controls: <ModelPicker models={models} refreshing={checkingModels} refresh={() => void loadModels(true)} model={model} thinking={thinking} setModel={setModel} setThinking={setThinking} />,
  };
  const destination = preview
    ? 'History'
    : browser
      ? 'BrowserOS'
      : backgroundOpen && thread
        ? 'Background'
        : filesOpen !== null && thread
          ? 'Review'
          : review && thread
            ? 'Activity'
            : panel === 'Context' && thread
              ? ''
              : panel;
  const visiblePanel = desktop && destination !== panel ? '' : panel;
  const closeInspector = () => {
    if (preview) setPreview(null);
    else if (browser) setBrowser(false);
    else if (backgroundOpen) setBackgroundOpen(false);
    else if (filesOpen !== null) setFilesOpen(null);
    else if (review) setReview(false);
    else setPanel('');
  };
  const inboxView = (detail?: string) => (
    <InboxList
      data={inbox}
      sample={status?.preview}
      detail={detail}
      inspect={
        desktop && !detail
          ? (id) => {
              setRequestId(id);
              setPanel('Inbox');
            }
          : undefined
      }
      refresh={() =>
        void api('/inbox/refresh', {})
          .then((data) => setInbox(fillInbox(data)))
          .catch(report)
      }
      regroup={() =>
        void api('/inbox/regroup', {})
          .then((data) => setInbox(fillInbox(data)))
          .catch(report)
      }
      promote={(key) =>
        void api('/inbox/promote', {key})
          .then((data) => setInbox(fillInbox(data)))
          .catch(report)
      }
      markRequest={(id, change) => {
        markRequest(id, change);
        if (detail) setPanel('');
      }}
      start={startFromInbox}
      automate={(request) =>
        api(`/inbox/requests/${request.id}/automate`, {})
          .then((data) => setInbox(fillInbox(data)))
          .catch(report)
      }
      openThread={(id, prefill, images) => {
        if (detail) setPanel('');
        void openById(id, prefill, images);
      }}
      openLearnings={() => setPanel('learnings')}
    />
  );
  const contents = (
    <>
      {visiblePanel==='Task review' && thread && <Continuity transfer={(target,id,text)=>{if(target==='pi'){setPanel('');void openById(id,text)}else{setHandoff({id,text});setPanel('terminal')}}} key={thread.id} thread={thread} desktop={!!desktop} preview={!!status?.preview} close={()=>setPanel('')}/>}
      {desktop && destination === 'Context' && (
        <section className="inspector-request">
          <FinderOptions {...options} docked />
          <p className="muted">Choose sources from History. Review the first message before sending it with the selected excerpts.</p>
        </section>
      )}
      {visiblePanel === 'Inbox' && <div className="inspector-request">{inboxView(requestId)}</div>}
      {desktop && thread && ['Activity', 'Review'].includes(destination) && (
        <nav className="sample-tools">
          <button
            onClick={() => {
              setReview(false);
              setFilesOpen('');
            }}
          >
            Files &amp; PRs
          </button>
          <button
            onClick={() => {
              setFilesOpen(null);
              setReview(true);
            }}
          >
            Activity
          </button>
          <button onClick={() => setBackgroundOpen(true)}>Background jobs</button>
        </nav>
      )}
      {desktop && thread && destination === 'Activity' && (
        <div className="review-log">
          <strong>{thread.run?.activity || thread.run?.status || 'No active run'}</strong>
          <p>{thread.cwd}</p>
          <p>
            {chipModel} · {thinking || models?.defaults.thinking}
          </p>
          {thread.run?.error && <p role="alert">{thread.run.error}</p>}
          {thread.messages
            .filter((m) => m.role === 'tool' || m.toolCalls?.length)
            .map((m) => (
              <pre key={m.id}>{(typeof m.content === 'string' && m.content) || JSON.stringify(m.toolCalls || m.content, null, 2)}</pre>
            ))}
          <pre>{activity || 'No saved output yet.'}</pre>
        </div>
      )}
      {preview && (!desktop || destination === 'History') && (
        <Preview
          source={preview}
          close={() => setPreview(null)}
          use={() => {
            if (!selected.includes(preview.id)) toggleSource(preview.id);
            setPreview(null);
          }}
          open={(action) => void openFromSession(preview, action)}
        />
      )}
      {browser && (!desktop || destination === 'BrowserOS') && (
        <BrowserPanel hide={() => setBrowser(false)} release={() => void release()} request={helpRequest(threads)} />
      )}

      {(visiblePanel === 'automations' || (desktop && visited.has('automations'))) && (
        <Activity mode={visiblePanel === 'automations' ? 'visible' : 'hidden'}>
          {
            <AutomationsPanel
              api={api}
              close={() => setPanel('')}
              openThread={(id) => {
                setPanel('');
                void openById(id);
              }}
            />
          }
        </Activity>
      )}

      {(visiblePanel === 'learnings' || (desktop && visited.has('learnings'))) && (
        <Activity mode={visiblePanel === 'learnings' ? 'visible' : 'hidden'}>
          {
            <LearningsPanel
              api={api}
              close={() => setPanel('')}
              changed={(data) => setInbox((current) => (current ? {...current, lessonsFresh: data.fresh} : current))}
              openThread={(id) => {
                setPanel('');
                void openById(id);
              }}
            />
          }
        </Activity>
      )}

      {(visiblePanel === 'mcp' || (desktop && visited.has('mcp'))) && (
        <Activity mode={visiblePanel === 'mcp' ? 'visible' : 'hidden'}>{<McpConnections api={api} close={() => setPanel('')} />}</Activity>
      )}

      {(visiblePanel === 'modules' || (desktop && visited.has('modules'))) && (
        <Activity mode={visiblePanel === 'modules' ? 'visible' : 'hidden'}>
          {<ModulesSettings api={api} close={() => setPanel('')} changed={setModuleList} initial={moduleFocus} />}
        </Activity>
      )}

      {visiblePanel === 'terminal' && (
        <Suspense fallback={null}>
          <TerminalPanel handoff={handoff} consumed={()=>setHandoff(undefined)} api={api} close={() => setPanel('')} />
        </Suspense>
      )}
      {(visiblePanel === 'actions' || (desktop && visited.has('actions'))) && (
        <Activity mode={visiblePanel === 'actions' ? 'visible' : 'hidden'}>
          {
            <ActionsPanel
              api={api}
              modules={moduleList}
              close={() => setPanel('')}
              openSettings={() => {
                setModuleFocus('');
                setPanel('modules');
              }}
              openTerminal={() => setPanel('terminal')}
            />
          }
        </Activity>
      )}

      {backgroundOpen && thread && (!desktop || destination === 'Background') && (
        <BackgroundPanel threadId={thread.id} api={api} close={() => setBackgroundOpen(false)} report={report} />
      )}
      {thread && filesOpen !== null && (!desktop || destination === 'Review') && (
        <FilesPanel
          thread={thread}
          open={filesOpen}
          setOpen={setFilesOpen}
          close={() => setFilesOpen(null)}
          openSettings={(module) => {
            setFilesOpen(null);
            setModuleFocus(module ?? '');
            setPanel('modules');
          }}
          providers={prProviders}
          report={(e: any) => setError(e.message)}
        />
      )}
    </>
  );
  return (
    <div className={'app-shell' + (desktop ? ' mac-shell' + (sidebar ? '' : ' no-sidebar') : '')}>
      <header className="topbar">
        <button
          className="mobile-toggle"
          onClick={() => setMobile(!mobile)}
          aria-label={waiting ? `Toggle sessions, ${waiting} waiting for you` : 'Toggle sessions'}
        >
          ☰{waiting + inboxUnread > 0 && <i className="attention-badge">{waiting + inboxUnread}</i>}
        </button>
        {desktop && (
          <button aria-label="Toggle sidebar" title="Toggle sidebar (⌘B)" onClick={() => setSidebar((value) => !value)}>
            ☰
          </button>
        )}
        <a
          className="brand"
          href={desktop ? '/__muster/' : '/'}
          onClick={(e) => {
            e.preventDefault();
            newSession();
          }}
        >
          <img className="mark small" src={desktop ? '/__muster/icon.png' : '/icons/icon-192.png'} alt="" />
          <strong>Muster</strong>
        </a>
        <span className="connection">
          <i className={status?.browser ? 'dot' : 'dot warn'} />
          {status?.preview ? <strong>Offline preview</strong> : 'Desktop connected'}
        </span>
        <div className="top-actions">
          {desktop && (
            <>
              <button className="icon-button" aria-label="Back" onClick={() => history.back()}>
                ‹
              </button>
              <button className="icon-button" aria-label="Forward" onClick={() => history.forward()}>
                ›
              </button>
            </>
          )}
          <button className="icon-button new-button" onClick={newSession} aria-label="New session" title="New session">
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
          <button
            className="icon-button terminal-button"
            onClick={() => setPanel((open) => (open === 'terminal' ? '' : 'terminal'))}
            aria-label="Terminal"
            title="Terminal on the desktop (Ctrl+`)"
          >
            <span aria-hidden="true">&gt;_</span>
          </button>
          <button
            className="icon-button"
            onClick={() => setPanel('actions')}
            aria-label="Actions"
            title="Actions: terminal and module actions, such as deploys"
          >
            <span aria-hidden="true">⚡</span>
          </button>
          <button
            className={'icon-button browser-button' + (status?.takeover ? ' paused' : '')}
            onClick={() => void takeControl()}
            aria-label={status?.takeover ? 'Browser paused: you have control' : 'Open BrowserOS'}
            title={status?.takeover ? 'Browser paused: you have control. Tap to open it.' : 'Open BrowserOS'}
          >
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
            </svg>
          </button>
          <div className="menu-wrap">
            <button className="icon-button" aria-label="App menu" aria-expanded={appMenu} onClick={() => setAppMenu((v) => !v)}>
              ⋮
            </button>
            {appMenu && (
              <>
                <div className="menu-backdrop" onClick={() => setAppMenu(false)} />
                <div className="thread-menu app-menu" role="menu">
                  {status?.setup && !status.preview && (
                    <button className="menu-item" onClick={() => {
                      setAppMenu(false);
                      setConfigure('apps');
                    }}>Work apps<small>Connect accounts or start from a message or page</small></button>
                  )}
                  {status?.setup && (
                    <button
                      className="menu-item"
                      onClick={() => {
                        setAppMenu(false);
                        setConfigure('provider');
                      }}
                    >
                      Workspace setup<small>History, projects and provider</small>
                    </button>
                  )}
                  <button
                    className="menu-item"
                    onClick={() =>
                      desktop
                        ? void window.musterMac?.switchMode(!status?.preview)
                        : location.assign(status?.preview ? '/' : '/?sample=1&thread=1')
                    }
                  >
                    {status?.preview ? 'Exit sample workspace' : 'Sample workspace · privacy mode'}
                    <small>
                      {status?.preview
                        ? 'Return to your local workspace'
                        : 'Use fictional data for recording. Anything you type or attach remains visible.'}
                    </small>
                  </button>
                  <button className="menu-item" onClick={() => void reloadApp()}>
                    Reload app
                    <small>Newest page, model list and session index</small>
                  </button>
                  <button
                    className="menu-item"
                    onClick={() => {
                      setAppMenu(false);
                      setModuleFocus('');
                      setPanel('modules');
                    }}
                  >
                    Modules
                    <small>Integrations and their settings, such as Bitbucket deploys</small>
                  </button>
                  <button
                    className="menu-item"
                    onClick={() => {
                      setAppMenu(false);
                      setPanel('mcp');
                    }}
                  >
                    MCP connections
                    <small>Check servers, sign in, or add a connection</small>
                  </button>
                  <button
                    className="menu-item"
                    onClick={() => {
                      setAppMenu(false);
                      setPanel('learnings');
                    }}
                  >
                    Learnings{inbox?.lessonsFresh ? ` · ${inbox.lessonsFresh} new` : ''}
                    <small>What agents learned from how you work; review and edit</small>
                  </button>
                  <button
                    className="menu-item"
                    onClick={() => {
                      setAppMenu(false);
                      setPanel('automations');
                    }}
                  >
                    Automations
                    <small>Work that starts on a schedule, or when new work arrives in the Inbox</small>
                  </button>
                  {!status?.preview && !desktop && (
                    <>
                      {' '}
                      <button className="menu-item" onClick={() => void toggleNotify()}>
                        {notify ? 'Turn off notifications' : 'Turn on notifications'}
                        <small>When a thread finishes or needs you while this tab is in the background</small>
                      </button>
                      <button className="menu-item" onClick={() => void signOut()}>
                        Sign out
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {error && (
        <div className="toast" role="alert">
          {error}
          <button onClick={() => setError('')} aria-label="Dismiss error">
            ×
          </button>
        </div>
      )}
      {/* Notices never cover the browser viewer or repeat what the open thread already shows. */}
      {!desktop && !status?.preview && !browser && !panel && notices.some((notice) => notice.thread !== thread?.id) && (
        <div className="notices" role="status" aria-live="polite">
          {notices
            .filter((notice) => notice.thread !== thread?.id)
            .map((notice) => (
              <div key={notice.id} className={'notice ' + notice.attention.kind}>
                <button
                  className="notice-open"
                  onClick={() => {
                    setNotices((list) => list.filter((n) => n.id !== notice.id));
                    void openById(notice.thread);
                  }}
                >
                  <i className="attention-dot" />
                  <span>
                    <strong>{notice.attention.label}</strong>
                    <small>{notice.title}</small>
                  </span>
                </button>
                <button
                  className="notice-close"
                  aria-label="Dismiss"
                  onClick={() => setNotices((list) => list.filter((n) => n.id !== notice.id))}
                >
                  ×
                </button>
              </div>
            ))}
        </div>
      )}

      <aside className={'sidebar ' + (mobile ? 'visible' : '')}>
        <input
          id="search"
          className="search"
          aria-label="Search Pi, Claude Code and Codex history"
          placeholder="Search history…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setTab('history');
          }}
        />
        <div className="tabs">
          <button className={tab === 'threads' ? 'active' : ''} onClick={() => setTab('threads')}>
            My work <span>{shownThreads.length}</span>
            {waiting > 0 && <i className="attention-badge">{waiting}</i>}
          </button>
          {!!inbox?.feeds.length && (
            <button className={tab === 'inbox' ? 'active' : ''} onClick={() => setTab('inbox')}>
              Inbox
              {inboxUnread > 0 ? (
                <i className="attention-badge inbox-badge">{inboxUnread}</i>
              ) : (
                <span>{inbox.requests.filter((request) => request.status === 'open').length}</span>
              )}
            </button>
          )}
          <button className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>
            History{' '}
            <span>
              {status?.setup && !status.setup.history?.sources.length
                ? 'Off'
                : search.trim()
                  ? searching ? '…' : results.length
                  : index?.sessions ?? results.length}
            </span>
          </button>
        </div>
        <div className="session-list">
          {tab === 'inbox' ? (
            inboxView()
          ) : tab === 'history' ? (
            <>
              {!!selected.length && (
                <button
                  className="primary"
                  onClick={() => {
                    invalidateSelection();
                    setThread(null);
                    setMobile(false);
                    setPanel(desktop ? 'Context' : '');
                    setFreshStart((state) => state + 1);
                  }}
                >
                  Review {selected.length} selected source{selected.length === 1 ? '' : 's'}
                </button>
              )}
              {searching && <small className="muted">Searching locally…</small>}
              {warnings.map((warning) => (
                <p className="muted warning" key={warning}>
                  {warning}
                </p>
              ))}
              {results.map((source) => (
                <SourceCard
                  key={source.id}
                  source={source}
                  query={search}
                  selected={selected.includes(source.id)}
                  inspect={() => void inspect(source.id)}
                  toggle={() => toggleSource(source.id)}
                  open={(action) => void openFromSession(source, action)}
                />
              ))}
              {status?.setup && !status.setup.history?.sources.length ? (
                <div className="history-empty">
                  <strong>History is off</strong>
                  <p>Your Muster conversations are in My work. Add local Codex, Claude Code or Pi sessions to search them here.</p>
                  <button onClick={() => setConfigure('sources')}>Add history</button>
                </div>
              ) : !searching && !results.length && (
                <div className="history-empty">
                  <p>{index?.running ? 'Reading local sessions…' : search ? 'No matches. Try another term or clear the search.' : 'No sessions in your current selection.'}</p>
                  {status?.setup && !index?.running && <button onClick={() => setConfigure('sources')}>Review history choices</button>}
                </div>
              )}
            </>
          ) : (
            <>
              {projectOptions.length > 0 && (
                <label className="project-filter">
                  <span>Project</span>
                  <select value={activeFilter} onChange={(e) => setProjectFilter(e.target.value)} aria-label="Show threads for a project">
                    <option value="">All projects · {threads.length}</option>
                    {projectOptions.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.name} · {p.count}
                      </option>
                    ))}
                    {unprojected > 0 && <option value="-">No project · {unprojected}</option>}
                  </select>
                </label>
              )}
              {(desktop ? groupThreads(shownThreads) : ([['', shownThreads]] as [string, Thread[]][])).map(([group, rows]) => (
                <div key={group}>
                  {group && (
                    <h3 className="mac-group">
                      {group} · {rows.length}
                    </h3>
                  )}
                  {rows.map((t) => {
                    const running = !!t.run && ACTIVE.includes(t.run.status) && t.run.task !== 'stats';
                    const background = backgroundLabel(t.background);
                    const live = running || !!background;
                    const attention = viewing(t.id) ? undefined : t.attention;
                    return (
                      <button
                        key={t.id}
                        className={
                          'thread-card mac-row ' + (thread?.id === t.id ? 'active ' : '') + (attention ? 'waiting ' + attention.kind : '')
                        }
                        onClick={() => void openById(t.id)}
                      >
                        <strong>
                          {attention ? (
                            <i className="attention-dot" title={attention.label} />
                          ) : (
                            live && <i className="live-dot" title="Running" />
                          )}
                          <InboxMark thread={t} />
                          {threadTitle(t)}
                        </strong>
                        <span>
                          {t.tickets?.length ? (
                            <i className="ticket-tag" title={t.tickets.join(', ')}>
                              {t.tickets[0]}
                              {t.tickets.length > 1 ? ` +${t.tickets.length - 1}` : ''}
                            </i>
                          ) : null}
                          {attention ? (
                            <b className="attention-label">{attention.label}</b>
                          ) : running ? (
                            t.run?.activity || 'Running'
                          ) : background ? (
                            background
                          ) : (
                            t.run?.status || 'Ready'
                          )}{' '}
                          {t.projects?.length ? (
                            <i className="project-tag" title={t.projects.map((p) => p.name).join(', ')}>
                              {t.projects[0].name}
                              {t.projects.length > 1 ? ` +${t.projects.length - 1}` : ''}
                            </i>
                          ) : (
                            <>· {t.cwd.split('/').pop()}</>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </>
          )}
        </div>
        <nav className="destinations" aria-label="Workspace">
          <button onClick={() => setPanel('automations')}>Automations</button>
          <button onClick={() => setPanel('learnings')}>Learnings</button>
        </nav>
        <div className="index-status">
          <i className={'dot ' + (index?.running ? 'warn' : '')} />
          <span>{status?.setup && !status.setup.history?.sources.length ? 'History off' : indexLabel}</span>
          <button
            className="quiet"
            onClick={() => (status?.setup && !status.setup.history?.sources.length ? setConfigure('sources') : void reindex())}
          >
            {status?.setup && !status.setup.history?.sources.length ? 'Set up' : 'Refresh'}
          </button>
        </div>
      </aside>

      <div className="workspace-panes">
        <main className="workspace">
          {showWorkspaceGuide && (
            <div className="workspace-guide" role="region" aria-label="Your workspace">
              <span>Return to your conversations in <b>My work</b>.</span>
              <button onClick={() => {
                setSidebar(true);
                setMobile(true);
                setTab('history');
                setShowWorkspaceGuide(false);
              }}>{status?.setup?.history?.sources.length ? 'Browse history' : 'Find local sessions'}</button>
              {status?.setup && !status.preview && <button onClick={() => setConfigure('apps')}>Work apps</button>}
              <button aria-label="Dismiss workspace guide" onClick={() => setShowWorkspaceGuide(false)}>×</button>
            </div>
          )}
          {unreachable && (
            <div role="status" className="sample-tools">
              Connection interrupted. Retrying… <button onClick={() => void refresh()}>Reconnect</button>
            </div>
          )}
          {status?.preview && (
            <div className="sample-tools">
              <strong>Sample data</strong>
              <button
                onClick={() => {
                  newSession();
                  setTab('history');
                  setSearch('region');
                  setMobile(true);
                }}
              >
                Find region
              </button>
              <button
                onClick={() =>
                  void api('/demo', {action: status.paused ? 'resume' : 'pause'})
                    .then(refresh)
                    .catch(report)
                }
              >
                {status.paused ? 'Resume' : 'Pause'}
              </button>
              <button
                onClick={() =>
                  void api('/demo', {action: 'reset'})
                    .then(() => location.replace(desktop ? '/__muster/?thread=1' : '/?sample=1&thread=1'))
                    .catch(report)
                }
              >
                Reset &amp; replay
              </button>
              <button onClick={() => (desktop ? void window.musterMac?.switchMode(false) : location.assign('/'))}>Exit demo</button>
            </div>
          )}
          {opening || loadingThread ? (
            <LoadingMark label="Opening thread…" />
          ) : !thread ? (
            <FinderPanel
              key={freshStart}
              fresh={freshStart > 0}
              {...options}
              openOptions={desktop ? () => setPanel('Context') : undefined}
              thinking={thinking}
              history={!status?.setup || !!status.setup.history?.sources.length}
              clearSelected={() => setSelected([])}
              report={report}
              open={openThread}
              threads={threads}
              notice={
                // Asked once the first index is done, so the count is real and learning sees every session.
                threads.some((t) => t.run?.status === 'completed') && status?.index?.phase === 'ready' && status.index.sessions > 0 ? (
                  <LearnOffer api={api} sessions={status.index.sessions} openLearnings={() => setPanel('learnings')} />
                ) : undefined
              }
            />
          ) : (
            <>
              <header className="thread-bar">
                <i
                  className={'dot ' + (status?.takeover ? 'warn' : running ? 'busy' : '')}
                  title={thread.run?.activity || thread.run?.status || 'Ready'}
                />
                <h2 title={threadTitle(thread)}>
                  <InboxMark thread={thread} />
                  {threadTitle(thread)}
                </h2>
                {running && (
                  <span className={'thread-activity' + (compactingNow ? ' compacting' : '')}>
                    {compactingNow ? 'Compacting…' : thread.run?.activity}
                  </span>
                )}
                {running && (
                  <button
                    className="icon-button danger"
                    title={desktop ? 'Stop' : 'Stop job'}
                    aria-label="Stop job"
                    onClick={() => void api('/threads/' + thread.id + '/stop', {}).then(refresh)}
                  >
                    ■
                  </button>
                )}
                <button className="cw-open" aria-label="Check what changed" onClick={()=>setPanel('Task review')}>Check what changed</button>
                <div className="menu-wrap model-wrap">
                  <button className="model-chip" title={chipTitle} aria-expanded={modelMenu} onClick={() => setModelMenu((open) => !open)}>
                    <span className="model-name">{shortModel(model || models?.defaults.model || '')}</span>
                    <span className="model-thinking">{thinking || models?.defaults.thinking || ''}</span>
                  </button>
                  {modelMenu && (
                    <>
                      <div className="menu-backdrop" onClick={() => setModelMenu(false)} />
                      <div className="thread-menu model-menu" role="dialog" aria-label="Model and thinking level">
                        <ModelPicker models={models} refreshing={checkingModels} refresh={() => void loadModels(true)} model={model} thinking={thinking} setModel={setModel} setThinking={setThinking} />
                      </div>
                    </>
                  )}
                </div>
                {desktop && (
                  <button
                    className="review"
                    title="Changes and activity"
                    onClick={() => {
                      if (thread.files?.length) setFilesOpen('');
                      else setReview(true);
                    }}
                  >
                    {thread.files?.length ? 'Review changes · ' + thread.files.length : 'Activity'}
                  </button>
                )}
                <BackgroundButton background={thread.background} open={() => setBackgroundOpen(true)} />
                {(!!thread.files?.length || prCount > 0) && (
                  <button
                    className="icon-button files-button"
                    title={`Files and pull requests from this thread (${thread.files?.length ?? 0} files, ${prCount} PRs)`}
                    aria-label={`Files, ${thread.files?.length ?? 0}, pull requests, ${prCount}`}
                    onClick={() => setFilesOpen('')}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="17"
                      height="17"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
                      <path d="M14 3v6h6" />
                    </svg>
                    <span className="files-count">{(thread.files?.length ?? 0) + prCount}</span>
                  </button>
                )}
                <ContextMeter
                  compacting={compactingNow}
                  usage={thread.contextUsage}
                  cwd={thread.cwd}
                  model={chipModel}
                  canCompact={!running && !!thread.messages.length}
                  compact={() => void compact()}
                />
                <button
                  className={'icon-button' + (compactingNow ? ' compacting' : '')}
                  title={
                    compactingNow ? 'Compacting: summarising earlier turns…' : 'Compact context: summarise earlier turns to free space'
                  }
                  aria-label={compactingNow ? 'Compacting' : 'Compact context'}
                  aria-busy={compactingNow}
                  disabled={running || !thread.messages.length}
                  onClick={() => void compact()}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="17"
                    height="17"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" />
                  </svg>
                </button>
                <button className="icon-button" title="Reload latest messages" aria-label="Reload latest messages" onClick={reloadChat}>
                  ↻
                </button>
                <div className="menu-wrap">
                  <button className="icon-button" aria-label="Thread options" aria-expanded={menu} onClick={() => setMenu((open) => !open)}>
                    ⋯
                  </button>
                  {menu && (
                    <>
                      <div className="menu-backdrop" onClick={() => setMenu(false)} />
                      <div className="thread-menu" role="menu">
                        <label className="check">
                          <input type="checkbox" checked={showThinking} onChange={(e) => setShowThinking(e.target.checked)} />
                          Show thinking
                        </label>
                        <label className="check">
                          <input type="checkbox" checked={showTools} onChange={(e) => setShowTools(e.target.checked)} />
                          Show tool calls
                        </label>
                        <button
                          className="menu-item"
                          disabled={!thread.context.length&&!thread.appliedLessons?.length}
                          onClick={() => {
                            setShowContext(true);
                            setMenu(false);
                          }}
                        >
                          {thread.context.length||thread.appliedLessons?.length
                            ? `Sources and lessons · ${thread.sources.length} sessions, ${thread.context.length} excerpts`
                            : 'Sources appear after the first message'}
                        </button>
                        <button
                          className="menu-item"
                          onClick={() => {
                            setMenu(false);
                            newSession();
                          }}
                        >
                          New thread
                        </button>
                        {thread.origin && (
                          <small className="menu-meta" title={thread.origin.path}>
                            {thread.origin.action === 'continue'
                              ? 'Continuing the original Pi session'
                              : thread.origin.action === 'split'
                                ? `Continued in Muster from ${providerName(thread.origin.engine)}`
                                : `Related task with excerpts from a ${providerName(thread.origin.engine)} session`}
                          </small>
                        )}
                        <small className="menu-meta" title={thread.cwd}>
                          {thread.cwd}
                        </small>
                        <small className="menu-meta">
                          Last run: {thread.model || 'Pi default'}
                          {thread.thinking ? ' · ' + thread.thinking : ''}
                        </small>
                        <small className="menu-meta">
                          {thread.run?.status || 'ready'}
                          {thread.run?.activity ? ' · ' + thread.run.activity : ''}
                        </small>
                      </div>
                    </>
                  )}
                </div>
              </header>
              {thread.run?.error && (
                <p className="run-error" role="alert">
                  {thread.run.error}
                </p>
              )}
              {showContext && (thread.context.length > 0||!!thread.appliedLessons?.length) && (
                <div className="context-box">
                  <div className="context-head">
                    <span>
                      {thread.sources.length} source sessions · {thread.context.length} cited excerpts
                    </span>
                    <button className="quiet" onClick={() => setShowContext(false)}>
                      Close
                    </button>
                  </div>
                  {!!thread.appliedLessons?.length&&<div className="context-entry"><strong>Lessons supplied to Pi</strong>{thread.appliedLessons.map(l=><p key={l.id}>{l.rule}</p>)}</div>}
                  {thread.context.map((c: any, i: number) => (
                    <div className="context-entry" key={i}>
                      <button className="quiet" onClick={() => void inspect(c.session)}>
                        {c.engine} · {c.title}
                      </button>
                      <code>
                        {c.path}:{c.line}
                      </code>
                      <p>{c.text}</p>
                    </div>
                  ))}
                </div>
              )}
              {thread.automation && !thread.request && (
                <div className="request-banner automation">
                  <span>
                    <small>Started by an automation</small>
                    <strong>{thread.automation.name}</strong>
                  </span>
                </div>
              )}
              {thread.request && (
                <RequestBanner
                  request={thread.request}
                  status={inbox?.requests.find((entry) => entry.id === thread.request!.id)?.status}
                  mark={(status) => markRequest(thread.request!.id, {status})}
                />
              )}
              {status?.takeover && (
                <div className="takeover-banner">
                  <span>
                    {thread.help?.text.trim()
                      ? 'The agent is waiting for you to: ' + thread.help.text.trim()
                      : 'Browser control is paused for you. Closing the viewer does not resume the agent.'}
                  </span>
                  <button onClick={() => void takeControl()}>Open viewer</button>
                  <button className="primary" onClick={() => void release()}>
                    Return control to agent
                  </button>
                </div>
              )}
              <div className={'chat ' + (status?.takeover ? 'paused' : '') + (running ? ' busy' : '')}>
                <QueueContext.Provider
                  value={{
                    ...queueing,
                    report,
                    savedImages,
                    commands,
                    panel: (
                      <>
                        {thread.question && (
                          <QuestionCard
                            key={thread.id + ':' + thread.question.id}
                            threadId={thread.id}
                            question={thread.question}
                            api={async (url, body) => {
                              const value = await api(url, body);
                              await refresh();
                              return value;
                            }}
                            report={report}
                          />
                        )}
                        <ActivityStrip running={running && !thread.question} activity={thread.run?.activity} />
                        <BackgroundStrip background={thread.background} open={() => setBackgroundOpen(true)} />
                        {channel && <QueuePanel thread={thread} running={running} act={channel.act} report={report} />}
                      </>
                    ),
                  }}
                >
                  {status?.preview ? (
                    <SampleChat
                      key={thread.id}
                      messages={thread.messages}
                      running={running}
                      stop={() => void api('/threads/' + thread.id + '/stop', {}).then(refresh)}
                      suggestions={thread.run?.status === 'reviewed'}
                      open={setPanel}
                    />
                  ) : (
                    <CopilotKit
                      key={thread.id + ':' + chatVersion}
                      runtimeUrl="/api/copilotkit"
                      agent="pi"
                      threadId={thread.id}
                      credentials="same-origin"
                      showDevConsole={false}
                      properties={runProperties}
                      enableInspector={false}
                    >
                      <ChatLoading expected={thread.messages.length > 0} />
                      <MessageContext.Provider value={{thinking: showThinking, tools: showTools, thread}}>
                        <CopilotChat
                          RenderMessage={ChatMessage}
                          Input={ChatInput}
                          suggestions={[]}
                          labels={{
                            title: 'Pi',
                            // No greeting bubble: it showed in every thread while its messages were loading.
                            initial: '',
                            placeholder: 'Describe a task or paste a ticket number…',
                            regenerateResponse: 'Retry: run your last message again without this reply',
                          }}
                          onStopGeneration={() => void api('/threads/' + thread.id + '/stop', {})}
                          onInProgress={onChatProgress}
                        />
                      </MessageContext.Provider>
                    </CopilotKit>
                  )}
                </QueueContext.Provider>
              </div>
              {activity && (
                <details className="live-output">
                  <summary>Saved run output · reconnect-safe</summary>
                  <pre>{activity}</pre>
                </details>
              )}
            </>
          )}
        </main>

        {desktop ? (
          <Activity mode={destination ? 'visible' : 'hidden'}>
            <Inspector title={destination || 'Workspace'} close={closeInspector}>
              {contents}
            </Inspector>
          </Activity>
        ) : (
          contents
        )}
      </div>
      {lightbox && <Lightbox src={lightbox} close={() => setLightbox('')} />}
    </div>
  );
}

// Drop the cache-busting parameter that Reload app adds.
if (new URLSearchParams(location.search).has('r')) history.replaceState(null, '', urlWith({r: ''}));

// Copying selected text puts plain text on the clipboard. Otherwise the browser adds the page's styling, and apps
// such as Teams paste it with dark backgrounds and colors. Text fields and the terminal copy as they normally do.
document.addEventListener('copy', (event) => {
  const target = event.target as HTMLElement | null;
  if (target?.closest?.('input, textarea, [contenteditable="true"], .xterm')) return;
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !event.clipboardData) return;
  event.clipboardData.setData('text/plain', plainSelection(selection));
  event.preventDefault();
});

/** The selection as plain text laid out like the page: paragraphs apart, list items marked "• " or "1. ". */
function plainSelection(selection: Selection) {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;white-space:normal';
  for (let i = 0; i < selection.rangeCount; i++) box.append(selection.getRangeAt(i).cloneContents());
  for (const item of box.querySelectorAll('li')) {
    const list = item.parentElement;
    const number = list?.tagName === 'OL' ? [...list.children].indexOf(item) + Number(list.getAttribute('start') || 1) : 0;
    item.prepend(number ? `${number}. ` : '• ');
  }
  // A blank line after each paragraph, list, table and code block, as they look on the page.
  for (const block of box.querySelectorAll('p, .copilotKitParagraph, ul, ol, table, pre, h1, h2, h3, h4, blockquote')) {
    if (!block.parentElement?.closest('li')) block.after(document.createElement('br'));
  }
  document.body.append(box);
  const text = box.innerText.replace(/\n{3,}/g, '\n\n').trim();
  box.remove();
  return text || selection.toString();
}

// Installable app: the service worker only adds an offline page; everything else goes to the network.
if (!window.musterMac && !sample && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
