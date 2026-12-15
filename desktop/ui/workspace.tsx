import {useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Folder,
  Globe,
  PanelLeft,
  PanelRight,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SquareTerminal,
  X,
  Zap,
  CircleHelp,
  CircleCheck,
  LoaderCircle,
} from 'lucide-react';
import '../../web/style.css';
import {fillInbox, newRequests, type InboxData} from '../../web/inbox';
import {ActionsPanel, ModulesSettings, type ModuleInfo} from '../../web/modules';
import {McpConnections} from '../../web/mcp-panel';
import {LearningsPanel} from '../../web/lessons';
import {AutomationsPanel} from '../../web/automations';
import {
  api,
  groupThreads,
  readRoute,
  routeURL,
  shortTime,
  type Models,
  type Route,
  type Session,
  type Tab,
  type Thread,
} from './state';
import {Draft, History, Inbox} from './sources';
import {Conversation} from './conversation';
import './workspace.css';

type Status = {
  preview?: boolean;
  takeover: boolean;
  defaultCwd: string;
  workspaceRoots: string[];
  index?: {sessions: number; running: boolean; error?: string};
};
type Panel = '' | 'actions' | 'modules' | 'automations' | 'learnings' | 'mcp' | 'browser';
function ThreadList({threads, id, open}: {threads: Thread[]; id: string; open: (id: string) => void}) {
  const [project, setProject] = useState<string>(() => localStorage.macProject || '');
  useEffect(() => {
    localStorage.macProject = project;
  }, [project]);
  const options = new Map(threads.flatMap((t) => (t.projects || []).map((p) => [p.key, p.name] as const)));
  const filter = options.has(project) ? project : '';
  const groups = groupThreads(threads.filter((t) => !filter || t.projects?.some((p) => p.key === filter)));
  return (
    <>
      <label className="mac-filter">
        <Folder />
        <select aria-label="Project" value={filter} onChange={(e) => setProject(e.target.value)}>
          <option value="">All projects</option>
          {[...options].map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {!threads.length && <p className="hint">Start a thread or find a past session in History.</p>}
      {groups.map(([label, list]) => (
        <details className="group" key={label} open>
          <summary>{label}</summary>
          {list.map((t) => (
            <button
              className="mac-row"
              key={t.id}
              aria-current={id === t.id}
              onClick={() => open(t.id)}
              title={t.title}
            >
              {label === 'Needs you' ? (
                t.attention?.kind === 'browser' ? (
                  <Globe className="ask" />
                ) : (
                  <CircleHelp className="ask" />
                )
              ) : label === 'Running' ? (
                <LoaderCircle className="live" />
              ) : (
                <CircleCheck />
              )}
              <strong>{t.request?.title || t.title}</strong>
              <time>{shortTime(t.updated)}</time>
              <small>
                {t.projects?.[0]?.name || t.cwd.split('/').pop()} ·{' '}
                {t.attention?.label ||
                  t.run?.activity ||
                  (t.background?.active ? 'Background work' : t.run?.status || 'Ready')}
              </small>
            </button>
          ))}
        </details>
      ))}
    </>
  );
}

function Workspace() {
  const [route, setRoute] = useState(() => readRoute(location.search));
  const [status, setStatus] = useState<Status>();
  const [offline, setOffline] = useState('');
  const [error, setError] = useState('');
  const [threads, setThreads] = useState<Thread[]>([]);
  const [modules, setModules] = useState<ModuleInfo[]>([]);
  const [models, setModels] = useState<Models>();
  const [settings, setSettings] = useState({
    model: localStorage.macModel || '',
    thinking: localStorage.macThinking || '',
  });
  const [inbox, setInbox] = useState<InboxData>();
  const [panel, setPanel] = useState<Panel>('');
  const [menu, setMenu] = useState(false);
  const [sidebar, setSidebar] = useState(() => innerWidth > 810 || !route.id || route.tab !== 'threads');
  const [inspector, setInspector] = useState(false);
  const [resultCount, setResultCount] = useState(0);
  const [query, setQuery] = useState('');
  const [cwd, setCwd] = useState<string>();
  const [sources, setSources] = useState<Session[]>([]);
  const [images, setImages] = useState<File[]>([]);
  const [draft, setDraft] = useState('');
  const [revision, refresh] = useState(0);
  const [prefill, setPrefill] = useState<{id: string; text: string; images: (File | string)[]}>();
  const search = useRef<HTMLInputElement>(null);
  const threadId = route.tab === 'threads' ? route.id : '';
  const lastThread = useRef(threadId);
  useEffect(() => {
    if (route.tab === 'threads') lastThread.current = threadId;
  }, [route.tab, threadId]);
  const current = threads.find((t) => t.id === threadId);
  const report = (e: Error) => setError(e.message);
  const reload = () => refresh((r) => r + 1);
  const close = () => setPanel('');
  const tool = (p: Panel) => {
    setMenu(false);
    setPanel(p);
  };
  const change = (next: Route) => {
    if (next.tab !== 'history') search.current?.blur();
    setRoute(next);
    setInspector(false);
    setMenu(false);
    close();
    setError('');
  };
  const go = (tab: Tab, id = '') => {
    const next = {tab, id};
    if (location.pathname + location.search !== routeURL(next)) history.pushState(null, '', routeURL(next));
    change(next);
  };
  const open = (id: string, text = '', images: (File | string)[] = []) => {
    if (text || images.length) setPrefill({id, text, images});
    if (innerWidth <= 810) setSidebar(false);
    go('threads', id);
    reload();
  };
  const find = () => {
    setSidebar(true);
    go('history');
    requestAnimationFrame(() => {
      search.current?.focus();
      search.current?.select();
    });
  };
  const fresh = () => {
    if (innerWidth <= 810) setSidebar(false);
    go('threads');
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('#draft')?.focus());
  };
  const terminal = () => window.open('/?panel=terminal', '_blank', 'noopener');
  useEffect(() => {
    const pop = () => change(readRoute(location.search));
    const navigate = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (id) open(id);
      else fresh();
    };
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.metaKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        find();
      }
      if (e.metaKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebar((s) => !s);
      }
      if (e.ctrlKey && e.key === '\u0060') {
        e.preventDefault();
        terminal();
      }
      if (e.key === 'Escape') {
        if (menu) setMenu(false);
        else if (panel) close();
        else if (inspector) setInspector(false);
        else if (route.tab !== 'threads') go('threads', lastThread.current);
      }
    };
    window.addEventListener('popstate', pop);
    window.addEventListener('muster:navigate', navigate);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('popstate', pop);
      window.removeEventListener('muster:navigate', navigate);
      window.removeEventListener('keydown', key);
    };
  }, [menu, panel, inspector, route.tab]);

  useEffect(() => {
    let disposed = false,
      timer = 0;
    async function poll() {
      try {
        const [state, rows] = await Promise.all([api('/status'), api('/threads')]);
        if (disposed) return;
        setThreads(rows);
        setStatus(state);
        setOffline('');
        setCwd((dir) => dir ?? (localStorage.macFolder || state.defaultCwd));
      } catch (e) {
        if (!disposed) setOffline((e as Error).message);
      }
      if (!disposed) timer = window.setTimeout(poll, 4000);
    }
    void poll();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [revision]);

  useEffect(() => {
    if (!status || offline) return;
    let live = true;
    api('/models')
      .then((data) => {
        if (!live) return;
        setModels(data);
        setSettings((current) =>
          current.model && !data.models.some((m: {id: string}) => m.id === current.model)
            ? {model: '', thinking: ''}
            : current,
        );
      })
      .catch(report);
    api('/modules')
      .then((data) => {
        if (live) setModules(data.modules);
      })
      .catch(report);
    return () => {
      live = false;
    };
  }, [!!status, !!offline]);
  useEffect(() => {
    if (!status || offline) return;
    let live = true;
    const load = () =>
      api('/inbox')
        .then((data) => {
          if (live) setInbox(fillInbox(data));
        })
        .catch(report);
    void load();
    const timer = setInterval(load, route.tab === 'inbox' ? 6000 : 30000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [!!status, !!offline, route.tab, revision]);
  const waiting = threads.filter((t) => t.attention || t.question).length;
  const title =
    route.tab === 'inbox'
      ? 'Inbox'
      : route.tab === 'history'
        ? 'Session history'
        : threadId
          ? current?.request?.title || current?.title || 'Thread'
          : 'New thread';
  const sub =
    route.tab === 'inbox'
      ? newRequests(inbox || null) +
        ' unread' +
        (inbox?.triage.lastAt ? '  /  Last checked ' + shortTime(inbox.triage.lastAt) : '')
      : route.tab === 'history'
        ? query
          ? resultCount + ' results for “' + query + '”  /  All projects'
          : 'Pi, Claude Code and Codex'
        : current?.cwd || 'Local workspace  /  Pi';
  const picker = {
    models,
    settings,
    choose: (model: string, thinking: string) => {
      setSettings({model, thinking});
      localStorage.macModel = model;
      localStorage.macThinking = thinking;
    },
  };
  const folder = {cwd: cwd ?? '', setCwd: (dir: string) => setCwd(dir), roots: status?.workspaceRoots || []};
  const addSource = (source: Session) => {
    if (!sources.some((s) => s.id === source.id)) {
      if (sources.length >= 6) {
        setError('Remove one of the six selected sessions first.');
        return;
      }
      setSources([...sources, source]);
    }
    go('threads');
  };
  const browser = async (take: boolean) => {
    try {
      await api(take ? '/browser/takeover' : '/browser/release', {});
      tool(take ? 'browser' : '');
      reload();
    } catch (e) {
      report(e as Error);
    }
  };
  return (
    <div className={'mac ' + (sidebar ? '' : 'collapsed ') + (inspector ? 'inspecting' : '')}>
      <header className="mac-title">
        <div className="mac-brand">
          {sidebar && (
            <>
              <img src="/__muster/icon.png" alt="" />
              Muster
            </>
          )}
          <button title="Toggle sidebar (⌘B)" aria-label="Toggle sidebar" onClick={() => setSidebar(!sidebar)}>
            <PanelLeft />
          </button>
        </div>
        <button title="Back" onClick={() => history.back()}>
          <ChevronLeft />
        </button>
        <button title="Forward" onClick={() => history.forward()}>
          <ChevronRight />
        </button>
        <div className="headline">
          <strong title={title}>{title}</strong>
          <small title={sub}>{sub}</small>
        </div>
        {status?.preview && <span className="preview-label">Offline preview</span>}
        <button disabled={status?.preview} title="Terminal" onClick={terminal}>
          <SquareTerminal />
        </button>
        <button title="Actions" onClick={() => tool('actions')}>
          <Zap />
        </button>
        <button
          disabled={status?.preview}
          title="Open BrowserOS"
          className={status?.takeover ? 'ask' : ''}
          onClick={() => void browser(true)}
        >
          <Globe />
        </button>
        {threadId && (
          <button title="Changes and activity" aria-pressed={inspector} onClick={() => setInspector(!inspector)}>
            <PanelRight />
          </button>
        )}
        <button title="Workspace menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <Ellipsis />
        </button>
      </header>
      {menu && (
        <>
          <div className="menu-backdrop" onClick={() => setMenu(false)} />
          <div className="mac-menu">
            <button onClick={fresh}>
              New thread <kbd>⌘N</kbd>
            </button>
            <button onClick={find}>
              Search sessions <kbd>⌘K</kbd>
            </button>
            <button onClick={() => tool('learnings')}>Learnings</button>
            <button onClick={() => tool('automations')}>Automations</button>
            <button onClick={() => tool('modules')}>Modules</button>
            <button onClick={() => tool('mcp')}>MCP connections</button>
            <a href={'/' + (threadId ? '?thread=' + encodeURIComponent(threadId) : '')} target="_blank" rel="noopener">
              Open original workspace ↗
            </a>
          </div>
        </>
      )}
      {error && (
        <div className="toast" role="alert">
          {error}
          <button onClick={() => setError('')}>
            <X />
          </button>
        </div>
      )}
      {!status ? (
        <main className="mac-empty">
          <img src="/__muster/icon.png" alt="" />
          <h2>{offline ? 'Waiting for local Muster' : 'Connecting to Muster…'}</h2>
          {offline && (
            <>
              <p>
                Start the service from the menu bar or finish your workspace setup. This window reconnects
                automatically.
              </p>
              <p className="hint">{offline}</p>
              <button onClick={reload}>Retry connection</button>
            </>
          )}
        </main>
      ) : (
        <>
          <aside className="mac-nav">
            <button className="primary create" onClick={fresh}>
              <Plus />
              New thread<kbd>⌘N</kbd>
            </button>
            <label className="mac-search">
              <Search />
              <input
                ref={search}
                type="search"
                placeholder="Search sessions"
                aria-label="Search sessions"
                maxLength={500}
                value={query}
                onFocus={() => {
                  if (route.tab !== 'history') go('history');
                }}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (route.tab !== 'history' || route.id) go('history');
                }}
              />
              <kbd>⌘K</kbd>
            </label>
            <nav>
              {(['threads', 'inbox', 'history'] as const).map((tab) => {
                const count = tab === 'threads' ? waiting : tab === 'inbox' ? newRequests(inbox || null) : 0;
                return (
                  <button
                    key={tab}
                    aria-current={route.tab === tab}
                    onClick={() => go(tab, tab === 'threads' ? lastThread.current : '')}
                  >
                    {tab}
                    {count > 0 && <b>{count}</b>}
                  </button>
                );
              })}
            </nav>
            <div className="mac-list" id="mac-list">
              {route.tab === 'threads' && <ThreadList threads={threads} id={threadId} open={open} />}
            </div>
            <footer>
              <i className={'dot ' + (offline ? 'warn' : '')} />
              <span title={status.index?.error}>
                {offline
                  ? 'Reconnecting…'
                  : status.index?.running
                    ? 'Indexing sessions…'
                    : status.index?.error
                      ? 'Index failed'
                      : 'Local index · ' + (status.index?.sessions || 0) + ' sessions'}
              </span>
              <button title="Refresh index" onClick={() => api('/index', {}).then(reload).catch(report)}>
                <RefreshCw />
              </button>
              <button title="Module settings" onClick={() => tool('modules')}>
                <Settings />
              </button>
            </footer>
          </aside>
          <main className="mac-main">
            {offline && <div className="mac-warning">Connection lost. Reconnecting…</div>}
            {status.takeover && (
              <div className="mac-warning">
                Browser paused <button onClick={() => tool('browser')}>Open viewer</button>{' '}
                <button onClick={() => void browser(false)}>Return control to Pi</button>
              </div>
            )}
            {route.tab === 'history' ? (
              <History
                {...{query, threads, open, report, addSource, setResultCount}}
                cwd={folder.cwd}
                id={route.id}
                select={(id) => go('history', id)}
              />
            ) : route.tab === 'inbox' ? (
              <Inbox
                {...{inbox, open, report, folder, reload}}
                id={route.id}
                select={(id) => go('inbox', id)}
                modules={() => tool('modules')}
              />
            ) : threadId ? (
              <Conversation
                key={threadId}
                {...{picker, inspector, setInspector, report, reload}}
                consumed={() => setPrefill(undefined)}
                id={threadId}
                prefill={prefill?.id === threadId ? prefill : undefined}
                paused={status.takeover}
                settings={() => tool('modules')}
              />
            ) : (
              <Draft
                {...{draft, setDraft, images, setImages, sources, folder, picker, find, open, report, addSource}}
                remove={(id) => setSources(sources.filter((s) => s.id !== id))}
                clear={() => {
                  setSources([]);
                  setDraft('');
                  setImages([]);
                }}
              />
            )}
          </main>
        </>
      )}
      {panel === 'actions' && (
        <ActionsPanel
          api={api}
          modules={modules}
          close={close}
          openSettings={() => tool('modules')}
          openTerminal={() => {
            close();
            terminal();
          }}
        />
      )}
      {panel === 'modules' && <ModulesSettings api={api} close={close} changed={setModules} />}
      {panel === 'mcp' && <McpConnections api={api} close={close} />}
      {panel === 'automations' && <AutomationsPanel api={api} close={close} openThread={open} />}
      {panel === 'learnings' && <LearningsPanel api={api} close={close} changed={reload} openThread={open} />}
      {panel === 'browser' && (
        <div className="browser-panel">
          <header>
            <strong>BrowserOS</strong>
            <button onClick={close}>Hide</button>
            <button className="primary" onClick={() => void browser(false)}>
              Return control to Pi
            </button>
          </header>
          <iframe title="BrowserOS" sandbox="allow-scripts allow-same-origin" src="/viewer" />
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<Workspace />);
