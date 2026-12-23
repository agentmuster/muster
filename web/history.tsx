import {useIsModal} from './inspector';
import {useEffect, useRef, useState} from 'react';
import {Markdown} from '@copilotkit/react-ui';
import {api, sample, storagePrefix} from './client';
import {threadChannel} from './thread-channel';
import {Attachment, fillDraft, validateImages} from './composer';
import {encodeImage} from './images';
import type {Source, Thread} from './contracts';
import {date, providerName} from './labels';
type FinderMatch = {
  id: string;
  why: string;
  state: string;
  action: 'continue' | 'split' | 'new';
  engine: string;
  title: string;
  cwd: string;
  path: string;
  modified: number;
  canContinue: boolean;
  recentlyActive: boolean;
};
type FinderState = {
  id: string;
  query: string;
  status: 'running' | 'done' | 'failed';
  steps: {at: number; text: string}[];
  summary?: string;
  matches?: FinderMatch[];
  error?: string;
};

const CONTINUE_UNAVAILABLE = 'Only complete Pi sessions can be resumed in place. Continue in Muster uses approved excerpts.';
const ACTIONS: {key: FinderMatch['action']; label: string; help: string}[] = [
  {key: 'continue', label: 'Resume original', help: 'Keep working inside this Pi session. New messages are added to the original file.'},
  {key: 'split', label: 'Continue in Muster', help: 'Branch a copy and work there. The original session stays as it is.'},
  {key: 'new', label: 'Start related task', help: 'Start a fresh thread that receives cited excerpts from this session.'},
];

/** The start screen: describe the work, let the LLM find earlier sessions, then pick how to resume. */
/** The thread here that already writes this session file, if any. Continue opens that thread. */
export function sessionThread(threads: Thread[], file: string) {
  return threads.find((t) => (t.piSession?.path && t.piSession.path === file) || file.endsWith('/threads/' + t.id + '.jsonl'));
}

type FinderProps = {
  openOptions?: () => void;
  controls: React.ReactNode;
  history: boolean;
  context: Source[];
  remove: (id: string) => void;
  model: string;
  thinking: string;
  cwd: string;
  setCwd: (value: string) => void;
  selected: string[];
  clearSelected: () => void;
  inspect: (id: string) => void;
  report: (error: any) => void;
  open: (thread: Thread, prefill?: string) => void;
  threads: Thread[];
  /** Opened with the + button: start empty and ready to type. */
  fresh?: boolean;
  /** Shown above the search, such as the first-run question about learning. */
  notice?: React.ReactNode;
};

export function FinderOptions(
  props: Pick<FinderProps, 'cwd' | 'setCwd' | 'model' | 'selected' | 'context' | 'inspect' | 'remove' | 'controls'> & {docked?: boolean},
) {
  return (
    <details className="finder-options" open={props.docked || !!props.selected.length}>
      <summary>
        Project, model and context · {props.cwd.split('/').pop() || props.cwd} · {props.model || 'Pi default'}
      </summary>
      <label htmlFor="cwd">Working directory for new and Claude/Codex threads</label>
      {window.musterMac && location.hostname !== 'muster.invalid' && (
        <button
          type="button"
          onClick={async () => {
            const path = await window.musterMac!.chooseDirectory();
            if (path) props.setCwd(path);
          }}
        >
          Choose folder…
        </button>
      )}
      <input id="cwd" value={props.cwd} onChange={(e) => props.setCwd(e.target.value)} spellCheck={false} />
      <small className="muted">Resuming or continuing uses the original working folder when available.</small>
      {props.controls}
      {props.context.map((item) => (
        <div key={item.id} className="source-choice">
          <button onClick={() => props.inspect(item.id)}>
            {providerName(item.engine)} · {item.title}
          </button>
          <button aria-label={'Remove ' + item.title} onClick={() => props.remove(item.id)}>
            ×
          </button>
        </div>
      ))}
    </details>
  );
}

export function FinderPanel(props: FinderProps) {
  const [query, setQuery] = useState(() => sessionStorage.getItem(storagePrefix + 'finderQuery') || '');
  const [finder, setFinder] = useState<FinderState | null>(null);
  const [busy, setBusy] = useState('');
  const finderId = useRef(sessionStorage.getItem(storagePrefix + 'finderId') || '');
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (props.fresh) box.current?.focus();
  }, []);

  // Polls the running search; a reload picks the latest search back up.
  useEffect(() => {
    let stopped = false;
    const poll = async () => {
      if (!finderId.current || stopped) return;
      try {
        const next = await api('/finder/' + finderId.current);
        if (stopped) return;
        setFinder(next);
        if (next.status === 'running') setTimeout(() => void poll(), 900);
      } catch {
        finderId.current = '';
        sessionStorage.removeItem(storagePrefix + 'finderId');
        setFinder(null);
      }
    };
    void poll();
    return () => {
      stopped = true;
    };
  }, [finder?.id]);

  const find = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const text = query.trim();
    if (!text || !props.history) return;
    try {
      sessionStorage.setItem(storagePrefix + 'finderQuery', text);
      if (
        location.hostname !== 'muster.invalid' &&
        !sample &&
        !confirm('Send this query and matching history excerpts to your Pi model provider to find related sessions?')
      )
        return;
      const started = await api('/finder', {query: text, model: props.model || undefined});
      finderId.current = started.id;
      sessionStorage.setItem(storagePrefix + 'finderId', started.id);
      setFinder(started);
    } catch (e) {
      props.report(e);
    }
  };

  const act = async (match: FinderMatch, action: FinderMatch['action']) => {
    const risky = action === 'continue' && match.recentlyActive && !sessionThread(props.threads, match.path);
    if (risky && !confirm('This session changed in the last few minutes and may be open in another Pi. Continue anyway?')) {
      return;
    }
    setBusy(match.id + action);
    try {
      const created = await api('/threads/from-session', {sessionId: match.id, action, cwd: props.cwd});
      props.open(created, finder?.query || query);
    } catch (e) {
      props.report(e);
    } finally {
      setBusy('');
    }
  };

  // Starts a thread and, when something is typed, sends it straight away as the first message.
  const [starting, setStarting] = useState(false);
  const [images, setImages] = useState<File[]>([]);
  const attach = useRef<HTMLInputElement>(null);
  const addFiles = (files: FileList) => {
    try {
      const next = Array.from(files);
      validateImages(next, images.length + next.length);
      setImages([...images, ...next]);
    } catch (e) {
      props.report(e);
    }
  };
  const creating = useRef(false);
  const startBlank = async () => {
    if (creating.current) return;
    creating.current = true;
    const text = query.trim();
    setStarting(true);
    try {
      const created = await api('/threads', {
        cwd: props.cwd,
        sources: props.selected,
        automatic: false,
      });
      if (props.selected.length) {
        sessionStorage.removeItem(storagePrefix + 'finderQuery');
        sessionStorage.removeItem(storagePrefix + 'finderId');
        props.clearSelected();
        fillDraft(created.id, text, images);
        props.open(created);
        return;
      }
      if (text || images.length) {
        try {
          await threadChannel(created.id, api).enqueue({
            text,
            images: await Promise.all(images.map(encodeImage)),
            model: props.model || undefined,
            thinking: props.thinking || undefined,
          });
        } catch (error) {
          fillDraft(created.id, text, images);
          props.open(created);
          props.report(error);
          return;
        }
        sessionStorage.removeItem(storagePrefix + 'finderQuery');
        sessionStorage.removeItem(storagePrefix + 'finderId');
      }
      props.clearSelected();
      props.open(created);
    } catch (e) {
      props.report(e);
    } finally {
      creating.current = false;
      setStarting(false);
    }
  };

  const running = finder?.status === 'running';
  return (
    <div className="finder">
      {props.notice}
      <h1>What are you working on?</h1>
      <p className="muted">
        {sample || location.hostname === 'muster.invalid'
          ? 'This offline simulation uses fictional history and replies. Select two region sources to see why 64 accounts were skipped.'
          : 'Search history locally in the sidebar. Find sessions sends your question and matching excerpts to your Pi provider. Start now sends your task directly. Review selected sources before sharing them.'}
      </p>
      {props.openOptions ? (
        <button className="new-context" onClick={props.openOptions}>
          Project, model and context · {props.cwd.split('/').pop() || props.cwd} · {props.model || 'Pi default'} · {props.selected.length}{' '}
          sources
        </button>
      ) : (
        <FinderOptions {...props} />
      )}
      {!props.history && <p>History is off. You can still start a thread in this project or change Workspace setup.</p>}
      <form onSubmit={(event) => void find(event)}>
        <textarea
          ref={box}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            sessionStorage.setItem(storagePrefix + 'finderQuery', e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void find();
          }}
          rows={3}
          placeholder="e.g. what last happened on the myteammate project, or PROJ-1482 login redirect"
        />
        <input
          hidden
          type="file"
          ref={attach}
          multiple
          accept="image/png,image/jpeg,image/gif,image/webp"
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        {!!images.length && (
          <div className="draft-files">
            {images.map((file, i) => (
              <Attachment key={i} file={file} remove={() => setImages(images.filter((_, j) => i !== j))} />
            ))}
          </div>
        )}
        <div className="finder-buttons">
          <button type="button" onClick={() => attach.current?.click()}>
            Attach image
          </button>
          <button className="primary" disabled={!props.history || !query.trim() || running}>
            {running ? 'Searching…' : 'Find sessions'}
          </button>
          <button
            type="button"
            className={query.trim() ? 'start-now' : 'quiet'}
            disabled={starting}
            title="Start a fresh session and send this message, without searching earlier sessions"
            onClick={() => void startBlank()}
          >
            {starting
              ? 'Starting…'
              : props.selected.length
                ? `Start with ${props.selected.length} selected source${props.selected.length === 1 ? '' : 's'}`
                : query.trim()
                  ? 'Start now'
                  : 'Start without history'}
          </button>
        </div>
      </form>

      {finder && (
        <section className="finder-result" aria-live="polite">
          {running && (
            <div className="finder-progress">
              <i className="dot busy" />
              <div>
                {finder.steps.slice(-5).map((s, i, list) => (
                  <p key={s.at + s.text} className={i === list.length - 1 ? 'current' : ''}>
                    {s.text}
                  </p>
                ))}
              </div>
              <button
                className="quiet"
                onClick={() =>
                  void api('/finder/' + finder.id + '/cancel', {}).then(() => setFinder({...finder, status: 'failed', error: 'Cancelled'}))
                }
              >
                Cancel
              </button>
            </div>
          )}
          {finder.status === 'failed' && (
            <p className="run-error">
              {finder.error}{' '}
              <button className="quiet" onClick={() => void find()}>
                Try again
              </button>
            </p>
          )}
          {finder.status === 'done' && (
            <>
              {finder.summary && (
                <div className="finder-summary">
                  <Markdown content={finder.summary} />
                </div>
              )}
              {(finder.matches ?? []).map((match) => (
                <article key={match.id} className="match">
                  <div className="card-meta">
                    <span className={'provider ' + match.engine}>{providerName(match.engine)}</span>
                    <span>
                      {date(match.modified)} · {match.cwd.split('/').slice(-2).join('/') || 'no directory'}
                    </span>
                  </div>
                  <h3>{match.title}</h3>
                  <p className="why">{match.why}</p>
                  <p className="state">
                    <strong>Left off:</strong> {match.state}
                  </p>
                  {match.recentlyActive && match.canContinue && (
                    <p className="warn">Changed in the last few minutes. It may be open in another Pi, so a separate thread is safer.</p>
                  )}
                  <div className="match-actions">
                    {ACTIONS.map(({key, label, help}) => {
                      const disabled = key === 'continue' && !match.canContinue;
                      return (
                        <button
                          key={key}
                          className={match.action === key ? 'primary' : ''}
                          disabled={disabled || !!busy}
                          title={disabled ? CONTINUE_UNAVAILABLE : help}
                          onClick={() => void act(match, key)}
                        >
                          {busy === match.id + key ? 'Opening…' : label}
                          {match.action === key && <span className="recommended">Recommended</span>}
                        </button>
                      );
                    })}
                    <button className="quiet" onClick={() => props.inspect(match.id)}>
                      Preview
                    </button>
                  </div>
                </article>
              ))}
              <small className="muted">
                Session excerpts are sent to your model provider to rank them. The index itself stays on this desktop.
              </small>
            </>
          )}
        </section>
      )}
    </div>
  );
}

export type SessionAction = 'continue' | 'split' | 'new';

/** Continue, Split and New for an earlier session, the same choices the finder offers. */
function SessionActions(props: {source: Source; open: (action: SessionAction) => void; compact?: boolean}) {
  const canContinue = props.source.engine === 'pi' && !props.source.sidechain && !props.source.limited;
  return (
    <span className={'session-actions' + (props.compact ? ' compact' : '')}>
      <button
        className="quiet"
        hidden={!canContinue}
        disabled={!canContinue}
        title={canContinue ? ACTIONS[0].help : CONTINUE_UNAVAILABLE}
        onClick={() => props.open('continue')}
      >
        Resume original
      </button>
      <button className="quiet" title={ACTIONS[1].help} onClick={() => props.open('split')}>
        Continue in Muster
      </button>
      <button className="quiet" title={ACTIONS[2].help} onClick={() => props.open('new')}>
        Start related task
      </button>
    </span>
  );
}

export function SourceCard(props: {
  source: Source;
  selected: boolean;
  query: string;
  inspect: () => void;
  toggle: () => void;
  open: (action: SessionAction) => void;
}) {
  const {source, selected} = props;
  const match = props.query.trim();
  const offset = match && source.excerpt ? source.excerpt.toLocaleLowerCase().indexOf(match.toLocaleLowerCase()) : -1;
  return (
    <article className={'source-card ' + (selected ? 'selected' : '')}>
      <div className="card-meta">
        <span className={'provider ' + source.engine}>{providerName(source.engine)}</span>
        <span>
          {source.ticket ? 'Ticket match · ' : ''}
          {source.lastMessageAt ? date(source.lastMessageAt) : 'File updated ' + date(source.modified)}
          {source.sidechain ? ' · subagent' : ''}
        </span>
      </div>
      <button className="source-title" onClick={props.inspect}>
        {source.title}
      </button>
      <p className="source-excerpt">
        {offset < 0 ? (
          source.excerpt
        ) : (
          <>
            {source.excerpt.slice(0, offset)}
            <mark>{source.excerpt.slice(offset, offset + match.length)}</mark>
            {source.excerpt.slice(offset + match.length)}
          </>
        )}
      </p>
      <small className="path" title={source.cwd}>
        {source.cwd || 'No working directory'}
      </small>
      <div className="card-actions">
        <button className="quiet" onClick={props.inspect}>
          Preview
        </button>
        <SessionActions source={source} open={props.open} compact />
        {!selected && (
          <button className="quiet" onClick={props.toggle}>
            Add source
          </button>
        )}
        {selected && (
          <button className="quiet" onClick={props.toggle} title="Remove from the sources for the next new thread">
            ✓ Selected
          </button>
        )}
      </div>
    </article>
  );
}

export function Preview(props: {source: Source; close: () => void; use: () => void; open: (action: SessionAction) => void}) {
  const modal = useIsModal();
  const {source} = props;
  return (
    <div className="modal-backdrop" onClick={props.close}>
      <section className="preview" role="dialog" aria-modal={modal} aria-label="Source preview" onClick={(e) => e.stopPropagation()}>
        <header>
          <span className="eyebrow">{source.engine} · READ-ONLY SOURCE</span>
          <button onClick={props.close} aria-label="Close preview">
            ×
          </button>
        </header>
        <h2>{source.title}</h2>
        <p>{source.cwd || "Unassigned"} · {source.lastMessageAt ? date(source.lastMessageAt) : 'File updated ' + date(source.modified)}</p><details><summary>Original session file</summary><code className="source-path">{source.path}</code></details>
        <div className="preview-actions">
          <SessionActions source={source} open={props.open} />
        </div>
        <p className="muted">Continue in Muster brings recent context into a separate thread. Start related task uses matching excerpts. Replies stay in Muster.</p>
        {source.chunks?.map((chunk, i) => (
          <article className="excerpt" key={i}>
            <small>
              {chunk.role} · line {chunk.line}
              {chunk.branch ? ' · branch ' + chunk.branch.slice(0, 10) : ''}
            </small>
            <pre>{chunk.text}</pre>
          </article>
        ))}
        <div className="preview-actions">
          <SessionActions source={source} open={props.open} />
          <button className="quiet" onClick={props.use}>
            + Add as context for a new thread
          </button>
        </div>
      </section>
    </div>
  );
}

/** The newest request for browser help from a thread that is waiting on it. */
