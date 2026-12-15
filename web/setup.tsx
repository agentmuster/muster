import {useState} from 'react';
import {engines, type Engine, type SetupState} from '../shared/setup';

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
    index: {phase: string; sessions?: number; processed?: number; total?: number; error?: string};
    tools?: Record<string, boolean>;
  };
  api: (url: string, body?: unknown) => Promise<any>;
  models: {models: {id: string}[]} | null;
  editing: boolean;
  cancel: () => void;
  done: (state: SetupState, folder?: string) => Promise<void>;
};
export function enterSample() {
  if (window.musterMac) void window.musterMac.switchMode(true);
  else location.assign('/?sample=1&thread=1');
}
export function Setup({status, api, models, editing, cancel, done}: Props) {
  const [state, setState] = useState(status.setup);
  const [stage, setStage] = useState(editing ? 'sources' : state.step);
  const [sources, setSources] = useState<Engine[]>(state.history?.sources ?? []);
  const [projects, setProjects] = useState(state.history?.projects ?? []);
  const [folder, setFolder] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [checked, setChecked] = useState<string[]>();
  const available = checked ?? models?.models.map((model) => model.id) ?? [];
  const index = status.setup.scope === state.scope ? status.index : {phase: 'starting'};
  async function act(action: 'begin' | 'choose' | 'finish' | 'check' | 'retry', none = false) {
    setBusy(true);
    setError('');
    try {
      if (action === 'retry') {
        await api('/index', {});
        return;
      }
      if (action === 'check') {
        setChecked((await api('/models?recheck=1')).models.map((model: {id: string}) => model.id));
        return;
      }
      const next: SetupState = await api('/setup', {action, revision: state.revision, sources: none ? [] : sources, projects});
      setState(next);
      if (next.step === 'ready') await done(next, projects[0]);
      else setStage(next.step);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function add(path?: string) {
    if (path) {
      setProjects([...new Set([...projects, path])]);
      setFolder('');
    }
  }
  return (
    <main className="setup-flow">
      <section>
        <small>MUSTER · LOCAL WORKSPACE</small>
        <h1>{stage === 'welcome' ? 'Welcome to Muster' : stage === 'sources' ? 'Choose what to index' : 'Connect Pi'}</h1>
        {stage === 'welcome' ? (
          <>
            <p>Find where you left off across coding tools, bring the right context into a new thread and review the result here.</p>
            <button className="primary" onClick={enterSample}>
              Explore a sample workspace
            </button>
            <button disabled={busy} onClick={() => void act('begin')}>
              Set up my workspace
            </button>
          </>
        ) : stage === 'sources' ? (
          <>
            <p>
              Local service connected. We check for tools and history folders without opening transcripts. Select the sources Muster may
              index on this computer.
            </p>
            {state.migrated && (
              <p>We kept the history settings from your earlier install. Changing scope creates a separate local index.</p>
            )}
            {engines.map((engine) => (
              <label key={engine}>
                <input
                  type="checkbox"
                  checked={sources.includes(engine)}
                  onChange={(event) => setSources(event.target.checked ? [...sources, engine] : sources.filter((s) => s !== engine))}
                />
                {{pi: 'Pi', claude: 'Claude Code', codex: 'Codex'}[engine]} ·{' '}
                {status.tools?.[engine] ? 'history folder found' : 'no history folder detected'}
              </label>
            ))}
            <h3>Project folders</h3>
            <p>
              Leave empty to include all projects in the selected sources. A project also includes its subfolders. Removing a source hides
              its index. Saved threads and older index files stay on disk.
            </p>
            {[...new Set([...projects, ...status.workspaceRoots])].map((path) => (
              <label key={path}>
                <input
                  type="checkbox"
                  checked={projects.includes(path)}
                  onChange={(e) => (e.target.checked ? add(path) : setProjects(projects.filter((p) => p !== path)))}
                />
                {path}
              </label>
            ))}
            <input
              aria-label="Project path"
              placeholder="Absolute project path"
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
            />
            <button disabled={!folder.trim()} onClick={() => add(folder.trim())}>
              Add folder
            </button>
            {window.musterMac && <button onClick={async () => add(await window.musterMac!.chooseDirectory())}>Choose folder…</button>}
            <p>
              Local search stays on this computer. Finding sessions with Pi and sending a thread can share excerpts with your provider.
              Learning is a separate choice.
            </p>
            <button className="primary" disabled={busy || !sources.length || !!folder} onClick={() => void act('choose')}>
              Index selected sources
            </button>
            <button disabled={busy} onClick={() => void act('choose', true)}>
              Continue without history
            </button>
            {editing && <button onClick={cancel}>Cancel</button>}
          </>
        ) : (
          <>
            <p>
              {available.length
                ? 'Pi reports these available models. A live request uses your provider account.'
                : 'No available models detected. Open Pi and use /login to sign in with your provider, then recheck here. Keep credentials out of chat.'}
            </p>
            <ul>
              {available.map((id) => (
                <li key={id}>{id}</li>
              ))}
            </ul>
            {window.musterMac && (
              <button
                onClick={async () => {
                  if (!(await window.musterMac!.openPi()))
                    setError('Use /login inside your existing Pi installation, then recheck models.');
                }}
              >
                Open Pi sign-in
              </button>
            )}
            <button disabled={busy} onClick={() => void act('check')}>
              Recheck models
            </button>
            <button onClick={() => setStage('sources')}>Change history</button>
            <p>
              {state.history?.sources.length
                ? 'Local index · ' +
                  index.phase +
                  (index.total ? ' · ' + (index.processed ?? 0) + '/' + index.total : '') +
                  (index.sessions !== undefined ? ' · ' + index.sessions + ' sessions' : '')
                : 'History is off.'}{' '}
              Local browsing works without a provider.
            </p>
            {!!state.history?.sources.length && ['failed', 'interrupted'].includes(index.phase) && (
              <div role="alert">
                <p>
                  {index.error || 'The local scan stopped.'} Check folder access or repair the installation. You can continue while history
                  is unavailable.
                </p>
                <button disabled={busy} onClick={() => void act('retry')}>
                  Retry indexing
                </button>
              </div>
            )}
            {!!state.history?.sources.length && index.phase === 'ready' && index.sessions === 0 && (
              <p>No previous sessions were found. Start a task in your project or change history sources.</p>
            )}
            <button className="primary" disabled={busy} onClick={() => void act('finish')}>
              {available.length ? 'Open workspace' : 'Continue without a provider'}
            </button>
          </>
        )}
        {(error || state.error) && (
          <p role="alert">
            {error || state.error} <button onClick={() => location.reload()}>Retry setup</button>
          </p>
        )}
        {stage !== 'welcome' && <button onClick={enterSample}>Try sample data</button>}
      </section>
    </main>
  );
}
