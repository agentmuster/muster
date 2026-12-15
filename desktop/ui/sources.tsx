import {threadChannel} from '../../web/thread-channel';
import {encodeImage} from './images';
import {useEffect, useRef, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Folder,
  GitFork,
  Paperclip,
  Plus,
  Search,
  X,
  SlidersHorizontal,
} from 'lucide-react';
import {requestImages, requestPrefill, type InboxData} from '../../web/inbox';
import {api, fromInbox, sourceName, shortTime, type Models, type Session, type Settings, type Thread} from './state';

declare global {
  interface Window {
    musterMac?: {chooseDirectory: () => Promise<string | undefined>};
  }
}

type Actions = {open: (id: string, text?: string, images?: (File | string)[]) => void; report: (e: Error) => void};
type ListProps = Actions & {id: string; select: (id: string) => void};
type FolderProps = {cwd: string; roots: string[]; setCwd: (dir: string) => void};
export type Picker = {models?: Models; settings: Settings; choose: (model: string, thinking: string) => void};
export function ModelPicker({models, settings, choose}: Picker) {
  const model = models?.models.find((m) => m.id === (settings.model || models.defaults.model));
  return (
    <>
      <select aria-label="Model" title={model?.id} value={settings.model} onChange={(e) => choose(e.target.value, '')}>
        <option value="">{models?.defaults.model.split('/').pop() || 'Pi default'}</option>
        {models?.models.map((m) => (
          <option value={m.id} key={m.id}>
            {m.id}
          </option>
        ))}
      </select>
      {model?.thinking && (
        <select
          aria-label="Thinking level"
          value={settings.thinking}
          onChange={(e) => choose(settings.model, e.target.value)}
        >
          <option value="">{models?.defaults.thinking || 'Default'}</option>
          {models?.thinkingLevels.map((level) => (
            <option key={level}>{level}</option>
          ))}
        </select>
      )}
    </>
  );
}
function Directory({cwd, roots, setCwd}: FolderProps) {
  const pick = async () => {
    const selected = await window.musterMac?.chooseDirectory();
    if (selected) setCwd(selected);
  };
  return (
    <div className="mac-dir">
      {window.musterMac ? (
        <button title="Choose a folder" className="quiet" onClick={() => void pick()}>
          <Folder />
        </button>
      ) : (
        <Folder />
      )}
      <input
        spellCheck={false}
        aria-label="Working directory"
        title={cwd}
        list="roots"
        value={cwd}
        onChange={(e) => setCwd(e.target.value)}
      />
      <datalist id="roots">
        {roots.map((dir) => (
          <option key={dir} value={dir} />
        ))}
      </datalist>
    </div>
  );
}
function Sidebar({children}: {children: ReactNode}) {
  const node = document.getElementById('mac-list');
  return node && createPortal(children, node);
}
function Badge({engine}: {engine: string}) {
  return <span className={'provider ' + engine}>{sourceName(engine)}</span>;
}
export function History(
  p: ListProps & {
    setResultCount: (n: number) => void;
    query: string;
    threads: Thread[];
    addSource: (s: Session) => void;
    cwd: string;
  },
) {
  const [engine, setEngine] = useState('');
  const [results, setResults] = useState<Session[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [preview, setPreview] = useState<Session>();
  const [busy, setBusy] = useState(false);
  const [searching, setSearching] = useState(true);
  useEffect(() => {
    let live = true;
    setSearching(true);
    const timer = setTimeout(
      () =>
        api('/search?q=' + encodeURIComponent(p.query))
          .then((data) => {
            if (live) {
              setResults(data.results);
              setWarnings(data.warnings || []);
            }
          })
          .catch((e) => {
            if (live) {
              setResults([]);
              p.report(e);
            }
          })
          .finally(() => {
            if (live) setSearching(false);
          }),
      250,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [p.query]);
  const rows = results.filter((s) => !engine || s.engine === engine);
  const selected = rows.find((s) => s.id === p.id) || rows[0];
  useEffect(() => {
    if (!selected) return;
    let live = true;
    api('/sources/' + selected.id)
      .then((data) => {
        if (live) setPreview(data);
      })
      .catch((e) => {
        if (live) p.report(e);
      });
    return () => {
      live = false;
    };
  }, [selected?.id]);
  useEffect(() => p.setResultCount(rows.length), [rows.length, p.setResultCount]);
  const [matchIndex, setMatchIndex] = useState(0);
  useEffect(() => setMatchIndex(0), [selected?.id, p.query]);
  const term = p.query.toLowerCase().trim();
  const chunks = selected && preview?.id === selected.id ? preview.chunks || [] : [];
  const matches = term ? chunks.filter((c) => c.text.toLowerCase().includes(term)) : [];
  const activeMatch = matches[matchIndex] || matches[0];
  const position = chunks.indexOf(activeMatch);
  const excerpt =
    position < 0
      ? []
      : chunks.slice(
          position > 0 && activeMatch.role === 'assistant' && chunks[position - 1].role === 'user'
            ? position - 1
            : position,
          position + (activeMatch.role === 'user' && chunks[position + 1]?.role === 'assistant' ? 2 : 1),
        );
  const pi = selected?.engine === 'pi' && !selected.sidechain;
  const start = async (action: 'continue' | 'split') => {
    const exists = p.threads.some(
      (t) => t.piSession?.path === selected.path || selected.path.endsWith('/threads/' + t.id + '.jsonl'),
    );
    if (
      action === 'continue' &&
      !exists &&
      Date.now() / 1000 - selected.modified < 300 &&
      !confirm('This Pi session changed recently and may be open in a terminal. Continue in place?')
    )
      return;
    setBusy(true);
    try {
      const thread = await api('/threads/from-session', {action, sessionId: selected.id, cwd: p.cwd});
      p.open(thread.id);
    } catch (e) {
      p.report(e as Error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Sidebar>
        <label className="mac-filter">
          <SlidersHorizontal />
          <select aria-label="Agent" value={engine} onChange={(e) => setEngine(e.target.value)}>
            <option value="">All agents</option>
            <option value="pi">Pi</option>
            <option value="claude">Claude Code</option>
            <option value="codex">Codex</option>
          </select>
        </label>
        {warnings.map((w) => (
          <p key={w} className="hint">
            {w}
          </p>
        ))}
        {rows.map((s) => (
          <button key={s.id} className="mac-source" aria-current={s === selected} onClick={() => p.select(s.id)}>
            <div>
              <Badge engine={s.engine} />
              <time>{shortTime(s.modified * 1000)}</time>
            </div>
            <strong>{s.title}</strong>
            <small>
              <Folder />
              {s.cwd.split('/').pop() || 'No working directory'}
            </small>
          </button>
        ))}
      </Sidebar>
      {searching || !selected ? (
        <div className="mac-empty">
          {searching ? 'Searching locally…' : 'No matches. Try a project or ticket number.'}
        </div>
      ) : (
        <article className="mac-detail" key={selected.id}>
          <Badge engine={selected.engine} />{' '}
          <span className="hint">{new Date(selected.modified * 1000).toLocaleString()}</span>
          <h1>{selected.title}</h1>
          <code>{selected.cwd}</code>
          <hr />
          {matches.length ? (
            <>
              <div className="context-title">
                <h3>Matching excerpts</h3>
                <div className="mac-controls">
                  <button
                    className="quiet"
                    aria-label="Previous match"
                    disabled={matchIndex === 0}
                    onClick={() => setMatchIndex(matchIndex - 1)}
                  >
                    <ChevronUp />
                  </button>
                  <small aria-live="polite">
                    {matchIndex + 1} of {matches.length}
                  </small>
                  <button
                    className="quiet"
                    aria-label="Next match"
                    disabled={matchIndex >= matches.length - 1}
                    onClick={() => setMatchIndex(matchIndex + 1)}
                  >
                    <ChevronDown />
                  </button>
                </div>
              </div>
              {excerpt.map((chunk) => (
                <div key={chunk.line} className={chunk === activeMatch ? 'selected-excerpt' : ''}>
                  <h4>
                    {chunk.role === 'user'
                      ? 'You'
                      : chunk.role === 'assistant'
                        ? sourceName(selected.engine)
                        : chunk.role}
                    <small>Line {chunk.line}</small>
                  </h4>
                  <p className="verbatim">{chunk.text}</p>
                </div>
              ))}
            </>
          ) : (
            selected.excerpt && (
              <>
                <h3>Matching excerpt</h3>
                <p className="verbatim">{selected.excerpt}</p>
              </>
            )
          )}
          {preview?.id === selected.id ? (
            <details open={!matches.length && !selected.excerpt}>
              <summary>Recent indexed messages ({preview.chunks?.length || 0})</summary>
              {preview.chunks?.map((chunk, i) => (
                <div key={i}>
                  <h4>
                    {chunk.role} · line {chunk.line}
                  </h4>
                  <p className="verbatim">{chunk.text}</p>
                </div>
              ))}
            </details>
          ) : (
            <p className="hint">Loading conversation…</p>
          )}
          <div className="mac-bottom">
            <h3>Start a Pi thread</h3>
            <p className="hint">
              {pi
                ? 'Continue appends to the original session. Split creates a branch.'
                : 'Split brings this conversation into Pi. New with context uses relevant excerpts.'}
            </p>
            <div className="mac-controls">
              {pi && (
                <button className="primary" disabled={busy} onClick={() => void start('continue')}>
                  Continue
                </button>
              )}
              <button className={!pi ? 'primary' : ''} disabled={busy} onClick={() => void start('split')}>
                <GitFork />
                {pi ? 'Split' : 'Split into Pi'}
              </button>
              <button disabled={busy} onClick={() => p.addSource(selected)}>
                New with context
              </button>
            </div>
          </div>
        </article>
      )}
    </>
  );
}
type Finder = {
  id: string;
  status: string;
  summary?: string;
  error?: string;
  steps: {text: string}[];
  matches?: (Session & {why: string})[];
};
export function Draft(
  p: Actions & {
    draft: string;
    images: File[];
    setImages: (files: File[]) => void;
    setDraft: (value: string) => void;
    folder: FolderProps;
    picker: Picker;
    sources: Session[];
    find: () => void;
    remove: (id: string) => void;
    clear: () => void;
    addSource: (s: Session) => void;
  },
) {
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [finder, setFinder] = useState<Finder>();
  useEffect(() => {
    if (finder?.status !== 'running') return;
    let live = true;
    const timer = setTimeout(
      () =>
        api('/finder/' + finder.id)
          .then((data) => {
            if (live) setFinder(data);
          })
          .catch((e) => {
            if (live) {
              setFinder(undefined);
              p.report(e);
            }
          }),
      900,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [finder]);
  const act = async (find: boolean) => {
    if (busy) return;
    const text = p.draft.trim();
    setBusy(true);
    try {
      if (find) {
        setFinder(await api('/finder', {query: text, ...p.picker.settings}));
        return;
      }
      const images = await Promise.all(p.images.map(encodeImage));
      const {id} = await api('/threads', {cwd: p.folder.cwd, sources: p.sources.map((s) => s.id), automatic: false});
      localStorage.macFolder = p.folder.cwd;
      try {
        if (text || images.length) await threadChannel(id, api).enqueue({text, images, ...p.picker.settings});
      } catch (e) {
        p.open(id, text, p.images);
        p.report(e as Error);
        return;
      }
      p.clear();
      p.open(id);
    } catch (e) {
      p.report(e as Error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mac-detail draft">
      <img src="/__muster/icon.png" alt="" />
      <h1>What are you working on?</h1>
      <p>Search earlier sessions or start a new thread in this folder.</p>
      <div className="composer">
        {p.images.map((f, i) => (
          <button
            key={i}
            className="quiet"
            disabled={busy}
            onClick={() => p.setImages(p.images.filter((_, j) => i !== j))}
          >
            {f.name}
            <X />
          </button>
        ))}
        <textarea
          readOnly={busy}
          id="draft"
          autoFocus
          rows={4}
          placeholder="Describe the task, project or ticket…"
          value={p.draft}
          onChange={(e) => p.setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.metaKey && e.key === 'Enter' && !e.nativeEvent.isComposing) void act(false);
          }}
        />
        <div className="mac-controls">
          <input
            type="file"
            hidden
            multiple
            ref={fileInput}
            accept="image/png,image/jpeg,image/gif,image/webp"
            onChange={(e) => {
              const files = [...p.images, ...Array.from(e.target.files || [])];
              e.target.value = '';
              if (files.length > 8) return p.report(new Error('Attach up to eight images.'));
              p.setImages(files);
            }}
          />
          <button title="Attach images" className="quiet" disabled={busy} onClick={() => fileInput.current?.click()}>
            <Paperclip />
          </button>
          <Directory {...p.folder} />
          <ModelPicker {...p.picker} />
          {finder?.status === 'running' ? (
            <button
              onClick={() =>
                api('/finder/' + finder.id + '/cancel', {})
                  .then(() => setFinder(undefined))
                  .catch(p.report)
              }
            >
              Cancel search
            </button>
          ) : (
            <button disabled={busy || !p.draft.trim()} onClick={() => void act(true)}>
              <Search />
              Find sessions
            </button>
          )}
          <button
            title="Start thread (⌘Enter)"
            className="primary"
            disabled={busy || !p.folder.cwd}
            onClick={() => void act(false)}
          >
            <ArrowUp />
            Start thread
          </button>
        </div>
      </div>
      {finder && (
        <section>
          <p>{finder.error || finder.summary || finder.steps.at(-1)?.text || 'Searching…'}</p>
          {finder.matches?.map((match) => (
            <button className="mac-source" key={match.id} onClick={() => p.addSource(match)}>
              <strong>
                <Plus /> {match.title}
              </strong>
              <span>{match.why}</span>
            </button>
          ))}
        </section>
      )}
      <div className="context-title">
        <h3>Selected context</h3>
        <button className="quiet" onClick={p.find}>
          Add session
        </button>
      </div>
      {p.sources.map((s) => (
        <div key={s.id} className="source-line">
          <Badge engine={s.engine} />
          <div className="source-info">
            <strong>{s.title}</strong>
            <small>
              {s.cwd.split('/').pop()} · {new Date(s.modified * 1000).toLocaleString()}
            </small>
          </div>
          <button className="quiet" aria-label="Remove source" onClick={() => p.remove(s.id)}>
            <X />
          </button>
        </div>
      ))}
      <p className="hint">
        {p.sources.length
          ? 'Pi receives relevant excerpts with your first message.'
          : 'Choose up to six sessions from Pi, Claude Code or Codex. Find sessions sends excerpts to your model provider.'}
      </p>
    </div>
  );
}
export function Inbox(
  p: ListProps & {inbox?: InboxData; folder: FolderProps; modules: () => void; reload: () => void},
) {
  const [done, setDone] = useState(false);
  const [actFor, setActFor] = useState('');
  const [busy, setBusy] = useState(false);
  const data = p.inbox;
  const rows = data?.requests.filter((r) => r.status === (done ? 'done' : 'open')) || [];
  const request = rows.find((r) => r.id === p.id) || rows[0];
  const mode = actFor === request?.id ? 'act' : 'prepare';
  const messages =
    data?.items
      .filter((item) => request?.items.includes(item.key))
      .sort((a, b) => Date.parse(a.time) - Date.parse(b.time)) || [];
  const post = (url: string, body = {}) =>
    api('/inbox/' + url, body)
      .then(p.reload)
      .catch(p.report);
  const start = async () => {
    setBusy(true);
    try {
      const text = fromInbox(mode, requestPrefill(request, messages));
      const thread = await api('/threads', {cwd: p.folder.cwd, sources: [], automatic: false});
      await api('/inbox/requests/' + request.id, {thread: thread.id});
      localStorage.macFolder = p.folder.cwd;
      p.open(thread.id, text, requestImages(messages));
    } catch (e) {
      p.report(e as Error);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => setActFor(''), [request?.id]);
  return (
    <>
      <Sidebar>
        <div className="mac-filter">
          <button className="quiet" onClick={() => void post('refresh')}>
            Refresh
          </button>
          <button className="quiet" onClick={() => setDone(!done)}>
            {done ? 'Show open' : 'Show handled requests'}
          </button>
        </div>
        {rows.map((r) => (
          <button className="mac-source" key={r.id} aria-current={r === request} onClick={() => p.select(r.id)}>
            <div>
              {r.unread && <i className="dot" />}
              {[r.people.join(', '), data?.items.find((m) => r.items.includes(m.key))?.source]
                .filter(Boolean)
                .join(' · ')}
              <time>{shortTime(r.latest)}</time>
            </div>
            <strong>{r.title}</strong>
            <small>{r.summary}</small>
          </button>
        ))}
      </Sidebar>
      {!request ? (
        <div className="mac-empty">
          {!data ? (
            'Loading requests…'
          ) : !data.feeds.length ? (
            <>
              <h2>Connect your inbox</h2>
              <button className="primary" onClick={p.modules}>
                Browse modules
              </button>
            </>
          ) : (
            data.triage.error || 'No requests here yet.'
          )}
        </div>
      ) : (
        <article className="mac-detail" key={request.id}>
          <span className="hint">
            {request.priority === 'high' && <b className="ask">Urgent · </b>}
            {[messages[0]?.source, messages[0]?.place].filter(Boolean).join(' / ')} · {messages.length}{' '}
            {messages.length === 1 ? 'message' : 'messages'}
          </span>
          <h1>{request.title}</h1>
          <p>{request.summary}</p>
          {request.reason && <p className="hint">{request.reason}</p>}
          <hr />
          <h3>Source messages</h3>
          {messages.map((m) => (
            <section className="source-message" key={m.key}>
              <span aria-hidden="true">
                {m.author
                  ?.split(' ')
                  .map((s) => s[0])
                  .join('')
                  .slice(0, 2)}
              </span>
              <h4>
                {m.author}{' '}
                <small>
                  {[new Date(m.time).toLocaleString(), request.states?.[m.key]].filter(Boolean).join(' · ')}
                </small>
              </h4>
              <p className="verbatim">{m.text}</p>
              {m.images?.map((src) => (
                <img className="attachment" key={src} src={src} alt="Source attachment" />
              ))}
              {m.url && /^https?:\/\//.test(m.url) && (
                <a href={m.url} target="_blank" rel="noopener noreferrer">
                  Open in {m.source} ↗
                </a>
              )}
            </section>
          ))}
          <hr />
          {!request.thread && (
            <>
              <h3>Start a thread</h3>
              <div className="mac-controls">
                <Directory {...p.folder} />
                {['prepare', 'act'].map((value) => (
                  <button
                    aria-pressed={mode === value}
                    key={value}
                    onClick={() => setActFor(value === 'act' ? request.id : '')}
                  >
                    {value === 'prepare' ? 'Prepare' : 'Act'}
                  </button>
                ))}
              </div>
              <p className="hint">
                {mode === 'prepare' ? 'Investigate and draft only.' : 'Allow a branch, commits and a pull request.'}{' '}
                Review these instructions in the composer before sending. They are advisory.
              </p>
            </>
          )}
          <div className="mac-controls">
            {request.thread ? (
              <button
                className="primary"
                onClick={() =>
                  p.open(
                    request.thread!,
                    request.threadState?.empty ? fromInbox('prepare', requestPrefill(request, messages)) : '',
                    requestImages(messages),
                  )
                }
              >
                Open thread
              </button>
            ) : (
              <button disabled={busy} className="primary" onClick={() => void start()}>
                Start thread
              </button>
            )}
            <button onClick={() => void post('requests/' + request.id, {status: done ? 'open' : 'done'})}>
              {done ? 'Reopen' : 'Mark as handled'}
            </button>
          </div>
        </article>
      )}
    </>
  );
}
