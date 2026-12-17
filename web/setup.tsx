import {useEffect, useRef, useState} from 'react';
import {engines, type Engine, type SetupState} from '../shared/setup';
import type {Source, Thread} from './contracts';
import {providerName} from './labels';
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
    onboarding?: {daily: boolean; coach: boolean};
  };
  api: (url: string, body?: unknown) => Promise<any>;
  editing: boolean;
  cancel: () => void;
  done: (state: SetupState, folder?: string, model?: string, thread?: Thread, draft?: string) => Promise<void>;
};
type Account = {id: string; name: string; oauth: boolean; key: boolean; configured: boolean};
type AuthPrompt = {id: string; type: string; message: string; options?: {id: string; label: string}[]};
type Runtime = {
  external?: boolean;
  node: string;
  python: string;
  terminal: boolean;
  versions?: Record<string, string>;
  installing: boolean;
  progress: string;
  failure: string;
  fallback: boolean;
  remote?: boolean;
  verified: string[];
  model: string;
  claude: boolean;
  login?: {id: string; provider: string; state: string; url?: string; message?: string; code?: string; prompt?: AuthPrompt};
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
const steps: Step[] = ['install', 'provider', 'sources', 'processing', 'tasks'];
const names = ['Install', 'Accounts', 'History', 'Prepare', 'Start'];
const labels: Record<Step, string> = {
  welcome: 'Welcome to Muster',
  install: 'Set up this computer',
  provider: 'Connect your AI accounts',
  sources: 'Choose your history',
  processing: 'Preparing your workspace',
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
export function Setup({status, api, editing, cancel, done}: Props) {
  const [state, setState] = useState(status.setup);
  const [stage, setStage] = useState<Step>(editing ? 'provider' : state.step);
  const [live, setLive] = useState<Progress>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [sources, setSources] = useState<Engine[]>(state.history?.sources ?? engines.filter(e => status.tools?.[e]));
  const [projects, setProjects] = useState(state.history?.projects ?? []);
  const [aliases, setAliases] = useState(state.history?.aliases ?? {});
  const [folder, setFolder] = useState('');
  const [suggest, setSuggest] = useState<{folder: string; children: string[]}>();
  const [range, setRange] = useState(state.history ? 'saved' : '90');
  const [days, setDays] = useState(120);
  const [daily, setDaily] = useState(status.onboarding?.daily ?? false);
  const [coach, setCoach] = useState(status.onboarding?.coach ?? false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [provider, setProvider] = useState('openai-codex');
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState('');
  const [tasks, setTasks] = useState<(Source & {project: string})[]>([]);
  const [source, setSource] = useState<Source>();
  const [draft, setDraft] = useState('');
  const [taskFolder, setTaskFolder] = useState(state.history?.projects[0] || status.defaultCwd);
  const [choice, setChoice] = useState<'continue' | 'new' | 'split'>('split');
  const [query, setQuery] = useState('');
  const [lessons, setLessons] = useState<any[]>([]);
  const [showLocal, setShowLocal] = useState(false);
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
  function accountStatus(id: string) {
    if (runtime?.verified?.some(m => m.startsWith(id + '/'))) return 'Test passed';
    if ((auth?.provider === id && auth.state === 'done') || accounts.some(a => a.id === id && a.configured)) return 'Sign-in saved';
    if (id === 'claude-bridge' && runtime?.claude) return 'Client installed';
    return '';
  }
  const currentStep = steps.indexOf(stage);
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
    const r = await api('/setup/connection', {action, ...extra});
    setLive(prev => (prev ? {...prev, runtime: r} : prev));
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
        const data: Progress = await api('/setup/progress');
        if (closed) return;
        setLive(data);
        if (data.setup.revision > state.revision) {
          setState(data.setup);
          setStage(data.setup.step);
          if (data.setup.step === 'ready') await done(data.setup);
          setProjects(data.setup.history?.projects ?? []);
          setSources(data.setup.history?.sources ?? engines.filter(e => status.tools?.[e]));
          setAliases(data.setup.history?.aliases ?? {});
          setRange(data.setup.history ? 'saved' : '90');
        }
        if (data.runtime.login?.state === 'done' && signed.current !== data.runtime.login.id) {
          signed.current = data.runtime.login.id;
          void api('/setup/providers').then(setAccounts).catch(problem);
          void refreshModels().catch(problem);
        }
      } catch (e) {
        if (!closed) problem(e);
      }
      if (!closed) timer = window.setTimeout(poll, stage === 'processing' || stage === 'install' || stage === 'provider' ? 1100 : 3500);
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
    const timer = setTimeout(() => {
      void api('/setup/tasks?q=' + encodeURIComponent(query))
        .then(rows => {
          if (alive) setTasks(rows);
        })
        .catch(problem);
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
  }, [stage, query, learning?.state, live?.progress?.done, idx?.phase, idx?.processed]);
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
        sources: none ? [] : sources,
        projects,
        aliases,
        since,
        model,
        learn,
        daily: none ? false : daily,
        coach,
      });
      setTasks([]);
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
    await done(next, taskFolder, model, thread, draft);
  }
  const selectModel = (
    <label className="setup-field">
      Default model
      <select value={model} onChange={e => setModel(e.target.value)}>
        <option value="">Choose a model</option>
        {models.map(x => (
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
              <b>{runtime?.python || (!runtime ? 'Checking…' : 'Needs attention')}</b>
            </div>
            <div className="setup-row">
              <span>Native terminal</span>
              <b>{runtime?.terminal ? 'Verified' : !runtime ? 'Checking…' : 'Needs attention'}</b>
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
              runtime?.progress ||
              (runtime?.fallback
                ? 'Using a previously verified or bundled version. Check for updates when you are online.'
                : runtime?.versions
                  ? 'Installed and verified.'
                  : 'Checking dependencies…')}
      </p>
      {runtime?.installing && <progress aria-label="Installing dependencies" />}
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
      <p>Connect as many accounts as you use. The model you choose will handle new tasks and approved learning.</p>
      {runtime?.remote ? (
        <p>Manage accounts on the computer running Muster.</p>
      ) : !runtime?.versions ? (
        <>
          <p>Guided sign-in requires managed Pi. You can keep using any models you already configured.</p>
          <button onClick={() => step('install')}>Set up managed Pi</button>
        </>
      ) : (
        <>
          <div className="setup-choices">
            {[
              ['openai-codex', 'Codex', 'ChatGPT plan'],
              ['claude-bridge', 'Claude Code', 'Claude subscription'],
              ['openrouter', 'OpenRouter', 'API balance'],
            ].map(([id, title, detail]) => (
              <button key={id} aria-pressed={provider === id} disabled={waiting} onClick={() => setProvider(id)}>
                <strong>{title}</strong>
                <span>{detail}</span>
                {accountStatus(id) && <span>{accountStatus(id)}</span>}
              </button>
            ))}
          </div>
          <label className="setup-field">
            Other Pi providers
            <select value={provider} disabled={waiting} onChange={e => setProvider(e.target.value)}>
              <option value="claude-bridge">Claude Code via Claude Bridge</option>
              {accounts.map(a => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.id}
                  {accountStatus(a.id) ? ' · ' + accountStatus(a.id) : ''}
                </option>
              ))}
            </select>
          </label>
          {waiting ? (
            <div className="setup-box">
              <p>{auth?.message || 'Complete the provider sign-in, then return here.'}</p>
              {auth?.url && (
                <a href={auth.url} rel="noreferrer" target="_blank">
                  Open provider sign-in ↗
                </a>
              )}
              {auth?.code && (
                <p>
                  Device code <code>{auth.code}</code>
                </p>
              )}
              {auth?.prompt && (
                <form
                  key={auth.prompt.id}
                  onSubmit={e => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    const value = new FormData(form).get('answer');
                    form.reset();
                    void run(() => connection('answer', {id: auth.id, prompt: auth.prompt?.id, value}));
                  }}
                >
                  <label className="setup-field">
                    {auth.prompt.message}
                    {auth.prompt.options ? (
                      <select name="answer">
                        {auth.prompt.options.map(o => (
                          <option value={o.id} key={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input autoComplete="off" name="answer" type="password" required />
                    )}
                  </label>
                  <button className="primary" disabled={busy}>
                    Submit to Pi
                  </button>
                </form>
              )}
              <button onClick={() => void run(() => connection('cancel', {id: auth?.id}))}>Cancel sign-in</button>
            </div>
          ) : (
            <>
              {provider === 'claude-bridge' && (
                <>
                  <p>The bridge uses the official Claude Code login. An Anthropic API key bills separately.</p>
                  <button
                    disabled={busy}
                    onClick={() => void run(() => connection('connect', {provider, installClaude: !runtime?.claude}))}
                  >
                    {runtime?.claude ? 'Sign in to Claude Code' : 'Install Claude Code and sign in'}
                  </button>
                </>
              )}
              {selected?.oauth && (
                <button disabled={busy} onClick={() => void run(() => connection('connect', {provider, method: 'oauth'}))}>
                  {provider === 'openai-codex' ? 'Sign in with ChatGPT' : 'Sign in with ' + selected.name}
                </button>
              )}
              {selected?.key && (
                <button disabled={busy} onClick={() => void run(() => connection('connect', {provider, method: 'api_key'}))}>
                  Use an API key
                </button>
              )}
              {auth?.message && auth.provider === provider && <p role="status">{auth.message}</p>}
            </>
          )}
          <p className="setup-help">Credentials stay with Pi or Claude Code. Never paste them into a conversation.</p>
        </>
      )}
      <button disabled={busy} onClick={() => void run(refreshModels)}>
        Recheck models
      </button>
      {!!models.length && (
        <>
          {selectModel}
          {model && (
            <>
              <button disabled={busy || waiting || runtime?.remote} onClick={() => void run(() => connection('test', {model}))}>
                Send test request
              </button>
              <span>{runtime?.verified?.includes(model) ? '✓ Verified' : 'Model listed · untested'}</span>
              <p className="setup-help">Testing sends a short, history-free request. It may use subscription quota or API credit.</p>
            </>
          )}
        </>
      )}
      <div>
        <button
          className="primary"
          disabled={busy || waiting}
          onClick={() =>
            void run(async () => {
              if (model && !runtime?.remote) await connection('default', {model});
              await update('step', {step: 'sources'});
            })
          }
        >
          {model ? 'Use this model' : 'Continue without a provider'}
        </button>
        <button onClick={() => step('install')} disabled={waiting || busy}>
          Installation
        </button>
      </div>
    </>
  );
  const history = (
    <>
      <p>Select the sessions to search on this computer. You can change these choices later.</p>
      <div className="setup-box">
        {engines.map(e => (
          <label key={e}>
            <input
              type="checkbox"
              checked={sources.includes(e)}
              onChange={event => setSources(event.target.checked ? [...sources, e] : sources.filter(v => v !== e))}
            />
            {providerName(e)}
            <span className="setup-help">{status.tools?.[e] ? 'History folder found' : 'No history detected yet'}</span>
          </label>
        ))}
      </div>
      <label className="setup-field">
        Import messages from
        <select value={range} onChange={e => setRange(e.target.value)}>
          {state.history && <option value="saved">Keep current range</option>}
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
        {since ? 'From ' + date(since) + ' through today. Older and undated messages will be excluded.' : 'All available dates.'} New
        sessions will be added automatically.
      </p>
      <h2>Project folders</h2>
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
        <input value={folder} placeholder="Absolute project path" aria-label="Project path" onChange={e => setFolder(e.target.value)} />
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
            These repositories are inside {suggest.folder}. Choose one to include it and assign sessions started in the parent folder to
            it.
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
      <h2>Learn from corrections</h2>
      <p>
        {model
          ? 'Learning sends redacted corrections, short preceding replies, project paths and related lessons to ' +
            model +
            '. It can use your quota. Example: “Run the desktop tests before release.”'
          : 'Connect a model to learn from past corrections. Local search works without one.'}
      </p>
      <label>
        <input type="checkbox" disabled={!model || !sources.length} checked={daily} onChange={e => setDaily(e.target.checked)} />
        Learn daily from new corrections
      </label>
      <label>
        <input type="checkbox" disabled={!model} checked={coach} onChange={e => setCoach(e.target.checked)} />
        Enable Coach to review live work with a model
      </label>
      <div className="setup-footer">
        {model && (
          <button className="primary" disabled={busy || !sources.length || !!suggest} onClick={() => choose(true)}>
            Build search and learn
          </button>
        )}
        <button
          className={model ? '' : 'primary'}
          disabled={busy || !sources.length || !!suggest}
          onClick={() => {
            setDaily(false);
            void run(() => update('choose', {sources, projects, aliases, since, learn: false, daily: false, coach}));
          }}
        >
          Build local search only
        </button>
        <button disabled={busy} onClick={() => choose(false, true)}>
          Continue without history
        </button>
        <button disabled={busy} onClick={() => step('provider')}>
          Back to accounts
        </button>
      </div>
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
                <input value={selectedLesson.scope} onChange={e => setSelectedLesson({...selectedLesson, scope: e.target.value})} />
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
              {lessons.filter(l => l.scope === 'global' && !l.reviewScope).length} global · {lessons.filter(l => l.reviewScope).length}{' '}
              to review
            </b>
          </div>
        )}
      </div>
      {ready && (
        <p>
          {idx?.sessions || 0} searchable sessions · {idx?.mirrors || 0} duplicate conversations excluded · {idx?.outside || 0} outside
          the date range · {idx?.undated || 0} undated records · {(idx?.errors || 0) + (idx?.skipped || 0)} files skipped or unreadable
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
      <p>Closing the window keeps setup running. You can start a task as soon as results appear.</p>
      <button
        className="primary"
        disabled={busy || (!ready && !tasks.length && !paused)}
        onClick={() => void run(() => update('tasks'))}
      >
        {ready ? 'Choose your first task' : 'View available tasks'}
      </button>
      <button disabled={busy} onClick={() => step('sources')}>
        Review history choices
      </button>
    </>
  );
  const firstTask = (
    <>
      {learning && ['running', 'pending'].includes(learning.state) && (
        <p aria-live="polite">Learning in the background. Review the results in Learnings.</p>
      )}
      {review}
      {!!state.history?.sources.length && (
        <>
          <p>
            Find a task across your tools. Open the same thread from <b>My work</b> on your next visit.
          </p>
          <input
            type="search"
            placeholder="Filter by project or task"
            aria-label="Filter recent tasks"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <div className="recent-tasks">
            {tasks.map(t => (
              <button
                className="setup-task"
                key={t.id}
                aria-pressed={source?.id === t.id}
                onClick={() => {
                  setSource(t);
                  setTaskFolder(t.cwd || projects[0] || status.defaultCwd);
                  setChoice(t.engine === 'pi' && !t.limited ? 'continue' : 'split');
                  setDraft('Summarize where we left off and check the current repository before making changes.');
                }}
              >
                <span>
                  {t.project} · {providerName(t.engine)} · {date(t.modified)}
                </span>
                <strong>{t.title}</strong>
                <span>{t.excerpt}</span>
              </button>
            ))}
          </div>
          {!tasks.length && <p>No matching sessions. You can start a new task in your project.</p>}
        </>
      )}
      <button
        onClick={() => {
          setSource(undefined);
          setDraft('');
          setTaskFolder(projects[0] || status.defaultCwd);
          setShowLocal(true);
        }}
      >
        Start a new task
      </button>
      {(source || showLocal || !state.history?.sources.length) && (
        <div className="setup-box">
          {source && (
            <>
              <strong>{source.title}</strong>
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
          {!!models.length && selectModel}
          <label className="setup-field">
            First message
            <textarea
              rows={3}
              value={draft}
              onChange={e => setDraft(e.target.value)}
              placeholder="Describe what you want to work on."
            />
          </label>
          <p className="setup-help">
            Review the draft in your workspace before sending it. Your selected model will receive the attached context.
          </p>
          <button className="primary" disabled={busy || !taskFolder} onClick={() => void run(() => finish(true))}>
            Open draft in Muster
          </button>
        </div>
      )}
      <button disabled={busy} onClick={() => void run(() => finish())}>
        Open workspace
      </button>
      <button onClick={() => step('sources')}>Change history</button>
    </>
  );
  return (
    <main ref={scroll} className="setup-flow onboarding">
      <section>
        <div className="setup-brand">
          <span aria-hidden="true">✳</span> MUSTER <span> / Workspace setup</span>
        </div>
        {currentStep >= 0 && (
          <ol aria-label="Setup steps">
            {names.map((name, i) => (
              <li key={name} aria-current={i === currentStep ? 'step' : undefined} className={i < currentStep ? 'done' : ''}>
                {i < currentStep ? '✓' : i + 1} {name}
              </li>
            ))}
          </ol>
        )}
        <h1>{labels[stage]}</h1>
        {stage === 'welcome' && (
          <>
            <p>Find unfinished work across Codex, Claude Code and Pi. Start a thread in the right project and keep it here.</p>
            <p>We’ll check this computer, connect your AI accounts and let you choose which history to import.</p>
            <button className="primary" disabled={busy} onClick={() => void run(() => update('begin'))}>
              Set up my workspace
            </button>
            <button onClick={enterSample}>Explore a sample workspace</button>
          </>
        )}
        {stage === 'install' && install}
        {stage === 'provider' && providers}
        {stage === 'sources' && history}
        {stage === 'processing' && processing}
        {stage === 'tasks' && firstTask}
        {(error || state.error) && (
          <p role="alert">
            {error || state.error} <button onClick={() => location.reload()}>Reload setup</button>
          </p>
        )}
        {editing && (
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
