import {useEffect, useRef, useState} from 'react';
import {engines, type Engine, type SetupState} from '../shared/setup';
import type {Source, Thread} from './contracts';
import {providerName} from './labels';
import {SetupSignIn, type Account, type Login} from './setup-sign-in';
import {SourceList, useDiscovery} from './setup-discovery';
import {WorkApps} from './work-apps';
import {issueKey, workDraft, workApps, type AppId} from '../shared/work-apps';
import './setup.css';

declare global {
  interface Window {
    musterMac?: {
      openPi: () => Promise<boolean>;
      chooseDirectory: () => Promise<string | undefined>;
      switchMode: (sample: boolean) => Promise<void>;
    };
  }
}
type Props = {
  status: {
    setup: SetupState;
    workspaceRoots: string[];
    defaultCwd: string;
    tools?: Record<string, boolean>;
    workApps?: boolean;
    onboarding?: {daily: boolean; coach: boolean};
  };
  api: (url: string, body?: unknown) => Promise<any>;
  editing: false | 'provider' | 'sources' | 'apps';
  cancel: () => void;
  reviewModule: (module: string) => void;
  done: (state: SetupState, folder?: string, model?: string, thread?: Thread, draft?: string) => Promise<void>;
};
type Runtime = {
  external?: boolean;
  node: string;
  python: string;
  terminal: boolean;
  checking?: boolean;
  versions?: Record<string, string>;
  installing: boolean;
  progress: string;
  failure: string;
  fallback: boolean;
  remote?: boolean;
  verified: string[];
  model: string;
  claude: boolean;
  login?: Login;
  otherLoginSeconds?: number;
};
type Progress = {
  setup: SetupState;
  runtime: Runtime;
  progress?: {done: number; total: number; messages: number; processed: number};
  running: boolean;
  index: {
    running: boolean;
    phase: string;
    total: number;
    processed: number;
    keyword: boolean;
    semantic?: string;
    errors: number;
    skipped: number;
    outside: number;
    undated: number;
    sessions: number;
    mirrors: number;
    error?: string;
  };
};
type Step = SetupState['step'];
const steps: Step[] = ['install', 'provider', 'sources', 'processing', 'apps', 'tasks'];
const accountChoices = [
  ['openai-codex', 'Codex', 'ChatGPT plan'],
  ['claude-bridge', 'Claude Code', 'Claude subscription'],
  ['openrouter', 'OpenRouter', 'API balance'],
];
const names = ['Install', 'Models', 'History', 'Prepare', 'Apps', 'Start'];
const labels: Record<Step, string> = {
  welcome: 'Welcome to Muster',
  install: 'Set up this computer',
  provider: 'Connect your AI accounts',
  sources: 'Choose your history',
  processing: 'Preparing your workspace',
  apps: 'Connect work apps',
  tasks: 'Pick up where you left off',
  ready: 'Workspace setup',
};
const tools: Record<string, string> = {
  '@earendil-works/pi-coding-agent': 'Pi coding agent',
  'pi-subagents': 'Subagents',
  '@quintinshaw/pi-dynamic-workflows': 'Dynamic Workflows',
  'pi-claude-bridge': 'Claude Bridge',
};
const date = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'});
const sinceDays = (days: number) => Math.max(0, Math.floor(Date.now() / 1000) - days * 86400);
export function enterSample() {
  if (window.musterMac) void window.musterMac.switchMode(true);
  else location.assign('/?sample=1&thread=1');
}
export function Setup({status, api, editing, cancel, done, reviewModule}: Props) {
  const [state, setState] = useState(status.setup);
  const [stage, setStage] = useState<Step>(editing || state.step);
  const [live, setLive] = useState<Progress>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sources, setSources] = useState<Engine[]>(state.history?.sources ?? engines.filter(e => status.tools?.[e]));
  const scan = useDiscovery(stage === 'welcome' || stage === 'sources', api);
  const detected = engines.filter(e => scan.result?.[e].files || (e === 'pi' && scan.result?.muster.files));
  const empty = !!scan.result && !detected.length && Object.values(scan.result).every(item => item.state !== 'partial');
  const touched = useRef(false);
  useEffect(() => {
    if (scan.result && !state.history && !touched.current) setSources(detected);
  }, [scan.result, state.history]);
  const [projects, setProjects] = useState(state.history?.projects ?? []);
  const [aliases, setAliases] = useState(state.history?.aliases ?? {});
  const [folder, setFolder] = useState('');
  const [suggest, setSuggest] = useState<{folder: string; children: string[]}>();
  const [range, setRange] = useState(state.history?.sources.length ? 'saved' : '90');
  const [days, setDays] = useState(120);
  const [daily, setDaily] = useState(status.onboarding?.daily ?? false);
  const [coach, setCoach] = useState(status.onboarding?.coach ?? false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [provider, setProvider] = useState('openai-codex');
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState('');
  const [tasks, setTasks] = useState<(Source & {project: string; projectRoot: string; folder: string})[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(true);
  const [projectRoot, setProjectRoot] = useState('');
  const [source, setSource] = useState<(typeof tasks)[number]>();
  const [repositories, setRepositories] = useState<string[]>([]);
  const [brief, setBrief] = useState('');
  useEffect(() => setBrief(''), [model, stage, source]);
  const [fromApp, setFromApp] = useState<AppId>();
  const [draft, setDraft] = useState('');
  const [taskFolder, setTaskFolder] = useState(state.history?.projects[0] || status.defaultCwd);
  const [choice, setChoice] = useState<'continue' | 'new' | 'split'>('split');
  const [query, setQuery] = useState('');
  const [lessons, setLessons] = useState<any[]>([]);
  const [showLocal, setShowLocal] = useState(false);
  const draftBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (stage === 'tasks' && (source || (showLocal && !fromApp))) draftBox.current?.scrollIntoView({block: 'nearest'});
  }, [stage, source, showLocal]);
  const [selectedLesson, setSelectedLesson] = useState<any>();
  const scroll = useRef<HTMLElement>(null);
  const started = useRef(false);
  const since =
    range === 'saved' ? state.history?.since || 0 : range === 'all' ? 0 : sinceDays(range === 'custom' ? days : Number(range));
  const runtime = live?.runtime,
    idx = live?.index,
    auth = runtime?.login;
  const learning = live?.setup.revision === state.revision ? live.setup.analysis : state.analysis;
  const waiting = auth?.state === 'waiting';
  const signed = useRef('');
  const selected = accounts.find(a => a.id === provider);
  const otherAccounts = accounts.filter(account => !accountChoices.some(([id]) => id === account.id));
  const other = otherAccounts.some(account => account.id === provider);
  const connectionRevision = useRef(0);
  function accountStatus(id: string) {
    if (runtime?.verified?.some(m => m.startsWith(id + '/'))) return 'Test passed';
    if ((auth?.provider === id && auth.state === 'done') || accounts.some(a => a.id === id && a.configured))
      return 'Sign-in saved';
    if (id === 'claude-bridge' && runtime?.claude) return 'Client installed';
    return '';
  }
  const fresh = state.startFresh || (state.history && !state.history.sources.length && (stage === 'tasks' || stage === 'apps'));
  const offerApps = !!status.workApps && !editing;
  const visibleSteps = steps.filter(s => {
    if (s === 'apps') return offerApps || stage === 'apps';
    return !fresh || stage === 'sources' || (s !== 'sources' && s !== 'processing');
  });
  const currentStep = visibleSteps.indexOf(stage);
  const paused = idx?.phase === 'failed' || idx?.phase === 'interrupted';
  const ready = idx?.phase === 'ready' && !idx.running;
  const problem = (e: unknown) => setError(e instanceof Error ? e.message : 'Unable to finish. Please retry.');
  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      problem(e);
    } finally {
      setBusy(false);
    }
  }
  async function update(action: string, extra: Record<string, unknown> = {}) {
    const next: SetupState = await api('/setup', {revision: state.revision, action, ...extra});
    setState(next);
    setStage(next.step);
    return next;
  }
  function step(step: Step) {
    void run(() => update('step', {step}));
  }
  async function connection(action: string, extra: Record<string, unknown> = {}) {
    const r: Runtime = await api('/setup/connection', {action, ...extra});
    connectionRevision.current++;
    setLive(prev => (prev ? {...prev, runtime: r} : prev));
    return r;
  }
  async function refreshModels() {
    const data = await api('/models?recheck=1');
    const list: string[] = data.models.map((m: {id: string}) => m.id);
    setModels(list);
    setModel(previous =>
      previous && list.includes(previous) ? previous : list.includes(data.defaults.model) ? data.defaults.model : '',
    );
  }
  useEffect(() => {
    scroll.current?.scrollTo(0, 0);

    let closed = false,
      timer: number;
    async function poll() {
      try {
        const revision = connectionRevision.current;
        const data: Progress = await api('/setup/progress');
        if (closed) return;
        // A poll started before a sign-in action must not restore its old link or prompt.
        if (revision !== connectionRevision.current) {
          timer = window.setTimeout(poll, 250);
          return;
        }
        setLive(data);
        if (data.runtime.login?.state === 'waiting') setProvider(data.runtime.login.provider);
        if (data.setup.revision > state.revision) {
          setState(data.setup);
          setStage(data.setup.step);
          if (data.setup.step === 'ready') await done(data.setup);
          setProjects(data.setup.history?.projects ?? []);
          setSources(data.setup.history?.sources ?? engines.filter(e => status.tools?.[e]));
          setAliases(data.setup.history?.aliases ?? {});
          setRange(data.setup.history?.sources.length ? 'saved' : '90');
        }
        if (data.runtime.login?.state === 'done' && signed.current !== data.runtime.login.id) {
          signed.current = data.runtime.login.id;
          void api('/setup/providers').then(setAccounts).catch(problem);
          void refreshModels().catch(problem);
        }
      } catch (e) {
        if (!closed) problem(e);
      }
      if (!closed)
        timer = window.setTimeout(poll, stage === 'processing' || stage === 'install' || stage === 'provider' ? 1100 : 3500);
    }
    void poll();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, [stage, state.revision]);
  useEffect(() => {
    if (
      stage !== 'install' ||
      !runtime ||
      runtime.remote ||
      runtime.external ||
      runtime.installing ||
      runtime.versions ||
      runtime.failure ||
      started.current
    )
      return;
    started.current = true;
    void connection('install').catch(problem);
  }, [stage, runtime]);
  useEffect(() => {
    if (stage === 'provider') {
      if (runtime?.versions && !runtime.remote) void api('/setup/providers').then(setAccounts).catch(problem);
      void refreshModels().catch(() => setModels([]));
    }
    if (stage === 'sources' || stage === 'tasks') void refreshModels().catch(() => setModels([]));
  }, [stage, !!runtime?.versions]);
  useEffect(() => {
    if (stage !== 'tasks' && stage !== 'processing') return;
    let alive = true;
    if (stage === 'tasks') setLoadingTasks(true);
    const timer = setTimeout(() => {
      if (state.history?.sources.length)
        void api('/setup/tasks?q=' + encodeURIComponent(query))
          .then(rows => {
            if (alive) setTasks(rows);
          })
          .catch(e => {
            if (alive) problem(e);
          })
          .finally(() => {
            if (alive) setLoadingTasks(false);
          });
      if (learning && learning.state !== 'skipped')
        void api('/lessons')
          .then(data => {
            if (alive) setLessons(data.lessons.filter((l: any) => l.updated >= learning.started && l.status !== 'retired'));
          })
          .catch(problem);
    }, 180);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [stage, state.scope, query, learning?.state, live?.progress?.done, idx?.phase, idx?.processed]);
  useEffect(() => {
    setRepositories([]);
    if (stage !== 'tasks' || !source?.folder || source.project || source.folder === status.defaultCwd) return;
    let live = true;
    void api('/setup/folder', {folder: source.folder})
      .then(result => {
        if (live) setRepositories(result.children);
      })
      .catch(() => {
        /* The user can always choose a working folder manually. */
      });
    return () => {
      live = false;
    };
  }, [stage, source]);
  function addProject(p: string, parent?: string) {
    setProjects(list => [...new Set([...list, p])]);
    setTaskFolder(p);
    setFolder('');
    setSuggest(undefined);
    if (parent) setAliases(a => ({...a, [parent]: p}));
  }
  async function checkFolder(path?: string) {
    if (!path) return;
    const result = await api('/setup/folder', {folder: path});
    if (result.children.length) setSuggest(result);
    else addProject(result.folder);
  }
  function choose(learn: boolean, none = false) {
    void run(async () => {
      if (!none && range === 'custom' && (!Number.isSafeInteger(days) || days < 1))
        throw Error('Enter a positive whole number of days.');
      await update('choose', {
        reviewApps: offerApps,
        sources: none ? [] : sources,
        projects: none ? [] : projects,
        aliases: none ? {} : aliases,
        since: none ? 0 : since,
        model,
        learn,
        daily: learn && daily,
        coach: learn && coach,
      });
      if (!learn) {
        setDaily(false);
        setCoach(false);
      }
      setTasks([]);
      setSource(undefined);
      setFromApp(undefined);
      setDraft('');
      setShowLocal(false);
      setQuery('');
      setProjectRoot('');
      setLessons([]);
      setSelectedLesson(undefined);
      if (none) {
        setTaskFolder(status.defaultCwd);
        setSources([]);
        setRange('90');
        setFolder('');
        setSuggest(undefined);
        setProjects([]);
        setAliases({});
      }
    });
  }
  async function finish(start = false) {
    let thread: Thread | undefined;
    if (start) {
      if (!taskFolder) throw Error('Choose a working folder.');
      if (
        source &&
        choice === 'continue' &&
        Date.now() / 1000 - source.modified < 300 &&
        !confirm('This Pi session changed recently. Resume the original and append new messages?')
      )
        return;
      thread = await api('/setup/open', {
        revision: state.revision,
        cwd: taskFolder,
        sessionId: source?.id,
        action: source ? choice : 'blank',
      });
    }
    const next = await update('finish');
    await done(next, start ? taskFolder : undefined, model, thread, start ? draft : undefined);
  }
  // The bridge advertises its catalog even when the Claude client is absent.
  const availableModels = models.filter(
    id =>
      !id.startsWith('claude-bridge/') ||
      !runtime?.versions ||
      runtime.claude ||
      runtime.model === id ||
      runtime.verified?.includes(id),
  );
  const selectModel = (
    <label className="setup-field">
      Default model
      <select value={model} onChange={e => setModel(e.target.value)}>
        <option value="">Choose a model</option>
        {availableModels.map(x => (
          <option key={x} value={x}>
            {x}
          </option>
        ))}
      </select>
    </label>
  );
  const install = (
    <>
      <p>Muster runs on this computer. We check each component before using it and keep your existing Pi settings.</p>
      <div className="setup-box">
        <div className="setup-row">
          <span>Local service {runtime?.node && '· Node ' + runtime.node}</span>
          <b>Connected</b>
        </div>
        {!runtime?.remote && (
          <>
            <div className="setup-row">
              <span>Python and local search</span>
              <b>{runtime?.python || (!runtime || runtime.checking ? 'Checking…' : 'Needs attention')}</b>
            </div>
            <div className="setup-row">
              <span>Native terminal</span>
              <b>{runtime?.terminal ? 'Verified' : !runtime || runtime.checking ? 'Checking…' : 'Needs attention'}</b>
            </div>
            {Object.entries(tools).map(([key, name]) => (
              <div className="setup-row" key={key}>
                <span>{name}</span>
                <b>
                  {runtime?.versions?.[key] ||
                    (runtime?.external ? 'Managed install optional' : runtime?.failure ? 'Needs attention' : 'Preparing…')}
                </b>
              </div>
            ))}
          </>
        )}
      </div>
      <p role="status">
        {runtime?.external
          ? 'Using your existing Pi. Install managed Pi to add all three extensions and guided sign-in.'
          : runtime?.remote
            ? 'Finish installation on the computer running Muster.'
            : runtime?.failure ||
              (runtime?.checking && !runtime.installing ? 'Checking Python, local search and the terminal…' : '') ||
              (!runtime?.checking && runtime?.versions && (!runtime.python || !runtime.terminal)
                ? 'Some local tools need attention. Check for updates to try again.'
                : '') ||
              runtime?.progress ||
              (runtime?.fallback
                ? 'Using a previously verified or bundled version. Check for updates when you are online.'
                : runtime?.versions
                  ? 'Installed and verified.'
                  : 'Checking dependencies…')}
      </p>
      {(runtime?.checking || runtime?.installing) && <progress aria-label="Checking and installing dependencies" />}
      {runtime?.external && <button onClick={() => void run(() => connection('install'))}>Install managed Pi</button>}
      {(runtime?.versions || runtime?.external) && (
        <button className="primary" disabled={busy || runtime.installing} onClick={() => step('provider')}>
          Connect accounts
        </button>
      )}
      {(runtime?.failure || runtime?.versions) && !runtime?.remote && (
        <button disabled={busy || runtime.installing} onClick={() => void run(() => connection('install'))}>
          {runtime.failure ? 'Retry installation' : 'Check for updates'}
        </button>
      )}
      {(runtime?.remote || runtime?.failure) && <button onClick={() => step('sources')}>Browse local history</button>}
      {runtime?.installing && <button onClick={() => step('sources')}>Set up local search while Pi installs</button>}
    </>
  );
  const providers = (
    <>
      {!waiting && (
        <p>
          Choose an account for new tasks. You can add more later.{' '}
          {state.startFresh ? 'History will stay off.' : 'Local search works without an account.'}
        </p>
      )}
      {runtime?.remote ? (
        <p>Manage accounts on the computer running Muster.</p>
      ) : runtime?.otherLoginSeconds ? (
        <div className="setup-box">
          <strong>Sign-in is open in another Muster window</strong>
          <p>
            Finish or cancel it in that window. If you closed it, you can start again here in at most{' '}
            {Math.ceil(runtime.otherLoginSeconds / 60)} {runtime.otherLoginSeconds <= 60 ? 'minute' : 'minutes'}.
          </p>
          <p className="setup-help">This page updates automatically. Your history stays on this computer.</p>
        </div>
      ) : !runtime?.versions ? (
        <>
          <p>Guided sign-in requires managed Pi. You can keep using any models you already configured.</p>
          <button onClick={() => step('install')}>Set up managed Pi</button>
        </>
      ) : (
        <>
          {!waiting && (
            <>
              <div className="setup-choices">
                {accountChoices.map(([id, title, detail]) => (
                  <button key={id} aria-pressed={provider === id} disabled={busy} onClick={() => setProvider(id)}>
                    <strong>{title}</strong>
                    <span>{detail}</span>
                    {accountStatus(id) && <span>{accountStatus(id)}</span>}
                  </button>
                ))}
              </div>
              {!!otherAccounts.length && (
                <details className="setup-other" key={other ? provider : 'more'} open={other}>
                  <summary>Other providers</summary>
                  <select
                    aria-label="Other providers"
                    disabled={busy}
                    value={other ? provider : ''}
                    onChange={e => setProvider(e.target.value)}
                  >
                    <option value="" disabled>
                      Choose another provider
                    </option>
                    {otherAccounts.map(a => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                        {accountStatus(a.id) ? ' · ' + accountStatus(a.id) : ''}
                      </option>
                    ))}
                  </select>
                </details>
              )}
            </>
          )}
          <SetupSignIn
            provider={provider}
            account={selected}
            busy={busy}
            auth={auth}
            claude={runtime.claude}
            connection={connection}
            run={run}
          />
          {!waiting && (
            <p className="setup-help">Pi or Claude Code stores your credentials on this computer. Never paste them into chat.</p>
          )}
        </>
      )}
      {!waiting && (
        <>
          {!!availableModels.length && (
            <>
              <h2>Choose a model</h2>
              {selectModel}
              {model && (
                <>
                  <button disabled={busy || runtime?.remote} onClick={() => void run(() => connection('test', {model}))}>
                    Send test request
                  </button>
                  <span role="status">{runtime?.verified?.includes(model) ? '✓ Verified' : 'Not tested yet'}</span>
                  <p className="setup-help">
                    Optional. A test sends one short message without your history. It may use subscription quota or API credit.
                  </p>
                </>
              )}
            </>
          )}
          <div className="setup-footer">
            <button
              className={model || runtime?.remote || !runtime?.versions ? 'primary' : ''}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  if (model && !runtime?.remote) await connection('default', {model});
                  if (state.startFresh && !state.history) {
                    await update('choose', {
                      reviewApps: offerApps,
                      sources: [],
                      projects: [],
                      learn: false,
                      daily: false,
                      coach: false,
                    });
                  } else await update('step', {step: 'sources'});
                })
              }
            >
              {model ? 'Use this model' : 'Continue without a provider'}
            </button>
            <details className="setup-other">
              <summary>Setup options</summary>
              <button disabled={busy} onClick={() => void run(refreshModels)}>
                Recheck models
              </button>
              <button onClick={() => step('install')} disabled={busy}>
                Installation
              </button>
            </details>
          </div>
        </>
      )}
    </>
  );
  const history = (
    <>
      <p>
        Choose which tools to include in local search. Counts cover all dates. Some files may be duplicates or contain no messages
        in your range.
      </p>
      <SourceList
        scan={scan}
        selected={sources}
        toggle={engine => {
          touched.current = true;
          setSources(list => (list.includes(engine) ? list.filter(e => e !== engine) : [...list, engine]));
        }}
      />
      {empty && <p>You can start fresh, or select a tool to index future sessions as they appear.</p>}
      <label className="setup-field">
        Import messages from
        <select value={range} onChange={e => setRange(e.target.value)}>
          {!!state.history?.sources.length && <option value="saved">Keep current range</option>}
          {['30', '90', '180', '365'].map(n => (
            <option value={n} key={n}>
              Last {n} days
            </option>
          ))}
          <option value="custom">Custom number of days</option>
          <option value="all">All history</option>
        </select>
      </label>
      {range === 'custom' && (
        <label>
          Days
          <input type="number" min="1" value={days || ''} onChange={e => setDays(Number(e.target.value))} />
        </label>
      )}
      <p className="setup-help">
        {since ? 'From ' + date(since) + ' through today. Older and undated messages will be excluded.' : 'All available dates.'}{' '}
        New sessions will be added automatically.
      </p>
      <details className="setup-other" open={!!state.history?.projects.length || undefined}>
        <summary>
          {projects.length ? 'Project folders · ' + projects.length + ' selected' : 'All projects · choose folders'}
        </summary>
        <p className="setup-help">Leave this empty to include all projects from the selected tools.</p>
        {projects.map(p => (
          <div className="setup-row" key={p}>
            <div>
              {p}
              {Object.keys(aliases)
                .filter(k => aliases[k] === p)
                .map(k => (
                  <p key={k}>Includes sessions started in {k}</p>
                ))}
            </div>
            <button
              aria-label={'Remove ' + p}
              onClick={() => {
                setProjects(projects.filter(v => v !== p));
                setAliases(Object.fromEntries(Object.entries(aliases).filter(([, v]) => v !== p)));
                if (taskFolder === p) setTaskFolder(projects.find(x => x !== p) || status.defaultCwd);
              }}
            >
              Remove
            </button>
          </div>
        ))}
        <form
          onSubmit={e => {
            e.preventDefault();
            void run(() => checkFolder(folder.trim()));
          }}
        >
          <input
            value={folder}
            placeholder="Absolute project path"
            aria-label="Project path"
            onChange={e => setFolder(e.target.value)}
          />
          <button disabled={busy || !folder.trim()}>Add folder</button>
          {window.musterMac && (
            <button type="button" onClick={() => void run(async () => checkFolder(await window.musterMac!.chooseDirectory()))}>
              Choose folder…
            </button>
          )}
        </form>
        {suggest && (
          <div className="setup-box">
            <strong>Which repository is this work for?</strong>
            <p>
              These repositories are inside {suggest.folder}. Choose one to include it and assign sessions started in the parent
              folder to it.
            </p>
            {suggest.children.map(child => (
              <button key={child} onClick={() => addProject(child, suggest.folder)}>
                {child}
              </button>
            ))}
            <button onClick={() => addProject(suggest.folder)}>Include the whole folder</button>
            <button onClick={() => setSuggest(undefined)}>Cancel</button>
          </div>
        )}
      </details>
      <div className="setup-footer">
        <button
          className="primary"
          disabled={busy || !sources.length || !!suggest || !!folder.trim()}
          onClick={() => choose(false)}
        >
          Build local search only
        </button>
        <button disabled={busy} onClick={() => choose(false, true)}>
          Continue without history
        </button>
        <p className="setup-help">Local search keeps your messages on this computer. Daily learning and Coach will be off.</p>
      </div>
      <details className="setup-other" open={!!(status.onboarding?.daily || status.onboarding?.coach) || undefined}>
        <summary>Learn from corrections · optional</summary>
        <p>
          {model
            ? 'Learning sends redacted corrections, short preceding replies, project paths and related lessons to ' +
              model +
              '. It can use your quota. Example: “Run the desktop tests before release.”'
            : 'Connect a model to learn from past corrections. Local search works without one.'}
        </p>
        <label>
          <input
            type="checkbox"
            disabled={!model || !sources.length}
            checked={daily}
            onChange={e => setDaily(e.target.checked)}
          />
          Learn daily from new corrections
        </label>
        <label>
          <input type="checkbox" disabled={!model} checked={coach} onChange={e => setCoach(e.target.checked)} />
          Enable Coach to review live work with a model
        </label>
        {model && (
          <button disabled={busy || !sources.length || !!suggest || !!folder.trim()} onClick={() => choose(true)}>
            Build search and learn
          </button>
        )}
      </details>
      <button disabled={busy} onClick={() => step('provider')}>
        {editing === 'sources' ? 'Manage accounts' : 'Back to accounts'}
      </button>
    </>
  );
  const review = lessons.length > 0 && (
    <details className="setup-box">
      <summary>Review {lessons.length} lessons</summary>
      {lessons.map(l => (
        <article key={l.id}>
          <b>{l.reviewScope ? 'Needs review' : l.scopeName || 'Global'}</b>
          <p>{l.rule}</p>
          {l.evidence.map((e: any, i: number) => (
            <p className="setup-help" key={i}>
              {e.engine} · {e.title} — “{e.quote}”
            </p>
          ))}
          {selectedLesson?.id === l.id ? (
            <form
              onSubmit={e => {
                e.preventDefault();
                void run(async () => {
                  await api('/lessons/' + l.id, {action: 'edit', rule: selectedLesson.rule, scope: selectedLesson.scope});
                  setLessons(list => list.filter(v => v.id !== l.id));
                  setSelectedLesson(undefined);
                });
              }}
            >
              <label className="setup-field">
                Rule
                <input value={selectedLesson.rule} onChange={e => setSelectedLesson({...selectedLesson, rule: e.target.value})} />
              </label>
              <label className="setup-field">
                Project name or path, blank for global
                <input
                  value={selectedLesson.scope}
                  onChange={e => setSelectedLesson({...selectedLesson, scope: e.target.value})}
                />
              </label>
              <button disabled={busy}>Save lesson</button>
            </form>
          ) : (
            <>
              <button disabled={busy} onClick={() => setSelectedLesson({...l, scope: l.scope === 'global' ? '' : l.scopeName})}>
                Edit or move
              </button>
              {['keep', 'retire'].map(action => (
                <button
                  key={action}
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await api('/lessons/' + l.id, {action});
                      setLessons(list => list.filter(v => v.id !== l.id));
                    })
                  }
                >
                  {action === 'keep' ? 'Keep' : 'Dismiss'}
                </button>
              ))}
            </>
          )}
        </article>
      ))}
    </details>
  );
  const processing = (
    <>
      <p>
        {state.history?.sources.map(providerName).join(', ')} ·{' '}
        {state.history?.since ? 'Since ' + date(state.history.since) : 'All dates'}
      </p>
      <div className="setup-box" aria-live="polite">
        <div className="setup-row">
          Read sessions<b>{idx?.total != null ? idx.processed + ' / ' + idx.total + ' files' : 'Preparing…'}</b>
        </div>
        {idx?.running && <progress value={idx.processed} max={idx.total || 1} />}
        <div className="setup-row">
          Keyword search<b>{idx?.keyword ? 'Verified' : idx?.phase === 'reading' ? 'Indexing' : 'Waiting'}</b>
        </div>
        <div className="setup-row">
          Related topics
          <b>
            {idx?.phase === 'local semantic model'
              ? 'Building'
              : idx?.semantic
                ? String(idx.semantic).startsWith('skipped')
                  ? String(idx.semantic)
                  : idx.semantic === 'pending'
                    ? 'Pending'
                    : 'Ready'
                : 'Waiting'}
          </b>
        </div>
        <div className="setup-row">
          Learn from corrections
          <b>
            {learning?.state === 'skipped'
              ? 'Skipped'
              : live?.progress
                ? live.progress.done + ' / ' + live.progress.total + ' batches'
                : learning?.state}
          </b>
        </div>
        {live?.progress && (
          <>
            <progress max={live.progress.total || 1} value={live.progress.done} />
            <p>
              {live.progress.processed} messages processed · {live.progress.messages - live.progress.processed} remaining
            </p>
          </>
        )}
        {learning?.state !== 'skipped' && (
          <div className="setup-row">
            Classify lessons
            <b>
              {lessons.filter(l => l.scope !== 'global').length} project ·{' '}
              {lessons.filter(l => l.scope === 'global' && !l.reviewScope).length} global ·{' '}
              {lessons.filter(l => l.reviewScope).length} to review
            </b>
          </div>
        )}
      </div>
      {ready && !idx?.sessions && (
        <div className="setup-box" role="status">
          <strong>No sessions matched these choices</strong>
          <p>
            {idx?.outside || idx?.undated
              ? 'Try a wider date range or All history to include older or undated messages.'
              : 'Check your tools and project folders, or start a new task. Muster will check for future sessions.'}
          </p>
          {state.history?.since && (
            <button
              disabled={busy}
              onClick={() => {
                setRange('all');
                step('sources');
              }}
            >
              Review all dates
            </button>
          )}
        </div>
      )}
      {ready && (
        <p>
          {idx?.sessions || 0} searchable sessions · {idx?.mirrors || 0} duplicate conversations excluded · {idx?.outside || 0}{' '}
          outside the date range · {idx?.undated || 0} undated records · {(idx?.errors || 0) + (idx?.skipped || 0)} files skipped
          or unreadable
        </p>
      )}
      {(paused || !!idx?.errors) && (
        <p role="alert">
          {idx?.error || 'Some files could not be indexed.'}{' '}
          <button onClick={() => void run(() => api('/index', {}))}>Retry indexing</button>
        </p>
      )}
      {learning?.state === 'failed' && (
        <p role="alert">
          {learning.error}
          <button onClick={() => void run(() => update('retryLearn'))}>Retry learning</button>
        </p>
      )}
      {['running', 'pending'].includes(learning?.state || '') && (
        <button onClick={() => void run(() => update('stopLearn'))}>Stop learning after this batch</button>
      )}
      {review}
      {(!ready || learning?.state === 'running') && (
        <p>Setup continues if you close this window. You can start a task as soon as results appear.</p>
      )}
      <button
        className="primary"
        disabled={busy || (!ready && !tasks.length && !paused)}
        onClick={() => void run(() => update(offerApps ? 'apps' : 'tasks'))}
      >
        {!offerApps ? (ready ? 'Choose your first task' : 'View available tasks') : 'Continue to work apps'}
      </button>
      <button disabled={busy} onClick={() => step('sources')}>
        Review history choices
      </button>
    </>
  );
  const projectOptions = new Map(tasks.filter(t => t.projectRoot).map(t => [t.projectRoot, t.project]));
  const filtered = projectRoot && projectOptions.has(projectRoot) ? tasks.filter(t => t.projectRoot === projectRoot) : tasks;
  const firstTask = (
    <>
      {learning && ['running', 'pending'].includes(learning.state) && (
        <p aria-live="polite">Learning in the background. Review the results in Learnings.</p>
      )}
      {review}
      <p>
        Your workspace keeps Muster conversations in <b>My work</b>. <b>History</b>{' '}
        {state.history?.sources.length ? 'searches the original sessions.' : 'is off. You can add sessions there later.'} Review
        saved guidance in <b>Learnings</b>.
      </p>
      {fromApp && (
        <p className="setup-help" role="status">
          Your {workApps[fromApp].name} draft is ready below.{' '}
          {!!state.history?.sources.length &&
            (query
              ? 'Choose a matching session to add project context, or use just the draft.'
              : 'Optionally choose a local session for project context.')}
        </p>
      )}
      {!!state.history?.sources.length && (
        <>
          <h2>{query.trim() ? 'Matching sessions' : 'Recent sessions'}</h2>
          {projectOptions.size > 1 && (
            <label className="setup-field">
              Project in these results
              <select
                value={projectOptions.has(projectRoot) ? projectRoot : ''}
                onChange={e => {
                  setProjectRoot(e.target.value);
                  setSource(undefined);
                }}
              >
                <option value="">All projects</option>
                {[...projectOptions].map(([root, name]) => (
                  <option key={root} value={root}>
                    {[...projectOptions.values()].filter(n => n === name).length > 1 ? root : name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <input
            type="search"
            placeholder="Search messages, projects or tickets"
            aria-label="Filter recent tasks"
            value={query}
            onChange={e => {
              setLoadingTasks(true);
              setQuery(e.target.value);
              setProjectRoot('');
              setSource(undefined);
              setTasks([]);
            }}
          />
          <div className="recent-tasks">
            {filtered.map(t => (
              <button
                className="setup-task"
                key={t.id}
                aria-pressed={source?.id === t.id}
                onClick={() => {
                  setSource(t);
                  setShowLocal(false);
                  setTaskFolder(t.folder || '');
                  setChoice('split');
                  if (!fromApp) setDraft('Summarize where we left off and check the current repository before making changes.');
                }}
              >
                <span>
                  {t.project || t.cwd?.split('/').pop() || 'No project'} · {providerName(t.engine)} ·{' '}
                  {t.lastMessageAt ? date(t.lastMessageAt) : 'File updated ' + date(t.modified)}
                </span>
                <strong>{t.title}</strong>
                {t.excerpt && t.excerpt.trim() !== t.title.trim() && <span>{t.excerpt}</span>}
              </button>
            ))}
          </div>
          {!tasks.length && (
            <p role="status">
              {loadingTasks
                ? 'Looking for sessions…'
                : query
                  ? 'No matches. Try another term or clear the search.'
                  : 'No sessions in this range. Change history below or start a new task.'}
            </p>
          )}
        </>
      )}
      {!!state.history?.sources.length && (
        <button
          onClick={() => {
            setSource(undefined);
            if (!fromApp) setDraft('');
            else draftBox.current?.scrollIntoView({block: 'nearest'});
            setTaskFolder(projects[0] || status.defaultCwd);
            setShowLocal(true);
          }}
        >
          {fromApp ? 'Use only the work item' : 'Start a new task'}
        </button>
      )}
      {(fromApp || source || showLocal || !state.history?.sources.length) && (
        <div className="setup-box" ref={draftBox}>
          {source && (
            <>
              <strong>{source.title}</strong>
              {!source.folder && (
                <p role="status">
                  The original folder is unavailable in this workspace. Choose a working folder before continuing.
                </p>
              )}
              {source.engine === 'pi' && !source.limited && (
                <label>
                  <input type="radio" checked={choice === 'continue'} onChange={() => setChoice('continue')} />
                  Resume original · append to this Pi session
                </label>
              )}
              <label>
                <input type="radio" checked={choice === 'split'} onChange={() => setChoice('split')} />
                Continue in Muster · bring recent context
              </label>
              <label>
                <input type="radio" checked={choice === 'new'} onChange={() => setChoice('new')} />
                Start related task · retrieve matching excerpts
              </label>
              <p className="setup-help">
                {choice === 'continue'
                  ? 'New messages go into the original Pi history.'
                  : 'New replies stay in Muster. The original conversation stays unchanged.'}
              </p>
            </>
          )}
          {!!repositories.length && source && (
            <div className="setup-other">
              <p>
                This session started above a Git repository. Choose the project for your new thread or keep the original folder.
              </p>
              {repositories.map(repo => (
                <button key={repo} aria-pressed={taskFolder === repo} onClick={() => setTaskFolder(repo)}>
                  {repo.split('/').pop()}
                </button>
              ))}
              <button aria-pressed={taskFolder === source.folder} onClick={() => setTaskFolder(source.folder)}>
                Keep original folder
              </button>
            </div>
          )}
          <label className="setup-field">
            Working folder
            <input value={taskFolder} onChange={e => setTaskFolder(e.target.value)} />
          </label>
          {window.musterMac && (
            <button
              onClick={async () => {
                const p = await window.musterMac!.chooseDirectory();
                if (p) setTaskFolder(p);
              }}
            >
              Choose folder…
            </button>
          )}
          {!!availableModels.length && selectModel}
          <label className="setup-field">
            First message
            <textarea
              rows={fromApp ? 8 : 3}
              value={draft}
              disabled={busy}
              onChange={e => {
                setDraft(e.target.value);
                setBrief('');
              }}
              placeholder="Describe what you want to work on."
            />
          </label>
          {model && status.workApps && !runtime?.remote && (
            <details className="setup-other" open={brief ? true : undefined}>
              <summary>Turn this into a task brief with AI</summary>
              <p className="setup-help">
                Send just the text above to {model} for a goal, a first check and a way to verify the result. This may use your
                quota. No session or project files are attached.
              </p>
              <button
                disabled={busy || !draft.trim() || draft.length > 5000}
                onClick={() =>
                  void run(async () => {
                    setBrief((await api('/setup/brief', {model, draft})).brief);
                  })
                }
              >
                {busy ? 'Preparing…' : 'Send text for a brief'}
              </button>
              {brief && (
                <>
                  <p style={{whiteSpace: 'pre-wrap'}}>{brief}</p>
                  <button
                    onClick={() => {
                      setDraft(brief + '\n\n' + draft);
                      setBrief('');
                    }}
                  >
                    Add brief to draft
                  </button>
                  <button onClick={() => setBrief('')}>Keep original</button>
                </>
              )}
            </details>
          )}
          <p className="setup-help">
            Opening a draft starts no work. Review it in My work and press Send when ready.
            {source && ' Your model will receive the attached context.'}
          </p>
          <button className="primary" disabled={busy || !taskFolder} onClick={() => void run(() => finish(true))}>
            Open draft in Muster
          </button>
        </div>
      )}
      <button disabled={busy} onClick={() => void run(() => finish())}>
        Open workspace
      </button>
      {status.workApps && (
        <button disabled={busy} onClick={() => void run(() => update('apps'))}>
          Work apps
        </button>
      )}
      <button onClick={() => step('sources')}>{state.history?.sources.length ? 'Change history' : 'Add history'}</button>
    </>
  );
  return (
    <main ref={scroll} className="setup-flow onboarding">
      <section>
        <div className="setup-brand">
          <span aria-hidden="true">✳</span> MUSTER <span> / Workspace setup</span>
        </div>
        {currentStep >= 0 && !(editing && stage === 'apps') && (
          <ol aria-label="Setup steps" style={{gridTemplateColumns: 'repeat(' + visibleSteps.length + ', 1fr)'}}>
            {visibleSteps
              .map(s => names[steps.indexOf(s)])
              .map((name, i) => (
                <li key={name} aria-current={i === currentStep ? 'step' : undefined} className={i < currentStep ? 'done' : ''}>
                  {i < currentStep ? '✓' : i + 1} {name}
                </li>
              ))}
          </ol>
        )}
        <h1>
          {stage === 'tasks' && fromApp
            ? 'Review your task'
            : stage === 'tasks' && !state.history?.sources.length
              ? 'Start your first task'
              : labels[stage]}
        </h1>
        {stage === 'welcome' && (
          <>
            <p>Set up your coding tools, choose a model and bring in the work you want to continue.</p>
            <SourceList scan={scan} />
            <p className="setup-help">
              {empty
                ? 'We’ll skip history for now. You can add sessions later in History.'
                : 'Only file names are checked. You can choose what to include or skip history entirely.'}
              {status.workApps && ' Slack, Teams, Confluence and Outlook are optional.'}
            </p>
            <button
              className="primary"
              disabled={busy || (!scan.result && !scan.failed)}
              onClick={() => void run(() => update('begin', {startFresh: empty}))}
            >
              Set up workspace
            </button>
            <button onClick={enterSample}>Explore a sample workspace</button>
          </>
        )}
        {stage === 'install' && install}
        {stage === 'provider' && providers}
        {stage === 'sources' && history}
        {stage === 'processing' && processing}
        {stage === 'apps' && !status.workApps && (
          <>
            <p>
              {status.workApps === false
                ? 'Manage work apps on the computer running Muster.'
                : 'This service predates Work apps. On a managed Mac, use the menu bar icon → Local service → Update or repair. For a source install, update the service and restart it.'}
            </p>
            <button onClick={() => (state.step === 'ready' ? cancel() : void run(() => update('tasks')))}>
              {state.step === 'ready' ? 'Return to workspace' : 'Skip for now'}
            </button>
          </>
        )}
        {stage === 'apps' && status.workApps && (
          <WorkApps
            api={api}
            busy={busy}
            editing={!!editing && state.step === 'ready'}
            reviewModule={id =>
              void run(async () => {
                if (state.step === 'ready') cancel();
                else await finish();
                reviewModule(id);
              })
            }
            next={picked => {
              if (!picked && editing && state.step === 'ready') return cancel();
              void run(async () => {
                await update('tasks');
                if (!picked) return;
                setFromApp(picked.app);
                setSource(undefined);
                setTasks([]);
                setProjectRoot('');
                setTaskFolder(state.history?.projects[0] || status.defaultCwd);
                setQuery(issueKey(picked.item) || '');
                setDraft(workDraft(picked.app, picked.item));
                setShowLocal(true);
              });
            }}
          />
        )}
        {stage === 'tasks' && firstTask}
        {(error || state.error) && (
          <p role="alert">
            {error || state.error} <button onClick={() => location.reload()}>Reload setup</button>
          </p>
        )}
        {editing && stage !== 'apps' && !waiting && (
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (state.step !== 'ready') await update('finish');
                cancel();
              })
            }
          >
            Return to workspace
          </button>
        )}
      </section>
    </main>
  );
}
