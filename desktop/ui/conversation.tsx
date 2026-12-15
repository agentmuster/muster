import {QueuePanel} from '../../web/queue';
import {threadChannel} from '../../web/thread-channel';
import {createThreadDrafts} from '../../web/thread-drafts';
import {encodeImage} from './images';
import {memo, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowUp,
  CircleSlash,
  Maximize2,
  Minimize2,
  ChevronRight,
  FileText,
  Files,
  Paperclip,
  Square,
  X,
} from 'lucide-react';
import {marked} from 'marked';
import DOMPurify from 'dompurify';
import {QuestionCard} from '../../web/question';
import {BackgroundPanel, BackgroundStrip, BackgroundButton} from '../../web/background';
import PullRequestsPanel from '../../web/pull-requests';
import Patch from './patch';
import {active, api, type Message, type Thread} from './state';
import {ModelPicker, type Picker} from './sources';

const Markdown = memo(({text}: {text: string}) => {
  const html = DOMPurify.sanitize(String(marked.parse(text, {async: false})), {
    ALLOWED_TAGS: [
      'a',
      'blockquote',
      'br',
      'code',
      'del',
      'em',
      'h1',
      'h2',
      'h3',
      'h4',
      'hr',
      'li',
      'ol',
      'p',
      'pre',
      'strong',
      'table',
      'tbody',
      'td',
      'th',
      'thead',
      'tr',
      'ul',
    ],
    ALLOWED_ATTR: ['href', 'title', 'align'],
    ADD_URI_SAFE_ATTR: ['align'],
    ALLOWED_URI_REGEXP: /^https?:\/\//i,
  });
  return <div className="mac-markdown" dangerouslySetInnerHTML={{__html: html}} />;
});
function Bubble({message: m}: {message: Message}) {
  const text = typeof m.content === 'string' ? m.content : m.content?.map((part) => part.text).join('') || '';
  if (m.role === 'user')
    return (
      <div className="mac-user">
        {text}
        {Array.isArray(m.content) &&
          m.content.map(
            (part, i) =>
              part.type === 'image' &&
              part.source?.value.startsWith('/api/uploads/') && (
                <a key={i} href={part.source.value} target="_blank" rel="noopener">
                  <img className="attachment" src={part.source.value} alt="Attachment" />
                </a>
              ),
          )}
      </div>
    );
  if (!text || m.role !== 'assistant') return null;
  const author = m.id.startsWith('coach-') ? 'Coach' : m.id.startsWith('learned-') ? 'Learning' : 'Pi';
  return (
    <div className="mac-reply">
      <strong>
        <img src="/__muster/icon.png" alt="" />
        {author}
      </strong>
      <Markdown text={text} />
    </div>
  );
}

function Inspector({thread, close, settings}: {thread: Thread; close: () => void; settings: () => void}) {
  const [expanded, setExpanded] = useState(false);
  const pane = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(() => Number(localStorage.macInspectorWidth) || 0);
  const [available, setAvailable] = useState(0);
  useLayoutEffect(() => {
    const container = pane.current!.parentElement!;
    setAvailable(container.clientWidth);
    const observer = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.width));
    observer.observe(container);
    return () => observer.disconnect();
  }, []);
  const max = Math.max(360, available - 420);
  const size = Math.min(max, Math.max(360, width || Math.min(525, Math.max(400, innerWidth * 0.355))));
  const resize = (value: number) => {
    const next = Math.round(Math.min(max, Math.max(360, value)));
    setWidth(next);
    localStorage.macInspectorWidth = String(next);
  };
  const [tab, setTab] = useState('Changes');
  const [links, setLinks] = useState<{number: string; url: string; repository: string}[]>([]);
  const [focus, setFocus] = useState<string>();
  useEffect(() => {
    let live = true;
    api('/threads/' + thread.id + '/pull-requests')
      .then((data) => {
        if (live) setLinks(data.prs || []);
      })
      .catch(() => {
        if (live) setLinks([]);
      });
    return () => {
      live = false;
    };
  }, [thread.id, thread.updated]);
  const [file, setFile] = useState('');
  const [diff, setDiff] = useState('');
  const [failure, setFailure] = useState('');
  const files = thread.files || [];
  const selected = files.find((f) => f.id === file) || files.find((f) => f.kind === 'change') || files[0];
  const url = selected ? '/threads/' + thread.id + '/files/' + selected.id : '';
  useEffect(() => {
    let live = true;
    setDiff('');
    setFailure('');
    if (url && selected?.kind !== 'artifact' && tab === 'Changes')
      api(url + '/diff')
        .then((data) => {
          if (live) setDiff(data.patch || 'No changes.');
        })
        .catch((e) => {
          if (live) setFailure(e.message);
        });
    return () => {
      live = false;
    };
  }, [url, selected?.mtime, tab]);
  return (
    <aside ref={pane} className={'mac-inspector' + (expanded ? ' expanded' : '')} style={{flexBasis: size}}>
      <div
        className="inspector-resize"
        role="separator"
        tabIndex={0}
        aria-label="Resize inspector"
        aria-orientation="vertical"
        aria-valuemin={360}
        aria-valuemax={max}
        aria-valuenow={Math.round(size)}
        onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={e => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(pane.current!.getBoundingClientRect().right - e.clientX);
        }}
        onKeyDown={e => {
          if (e.key === 'ArrowLeft') resize(size + 24);
          else if (e.key === 'ArrowRight') resize(size - 24);
          else if (e.key === 'Home') resize(360);
          else if (e.key === 'End') resize(max);
          else return;
          e.preventDefault();
        }}
      />
      <nav>
        {(tab === 'Pull requests' ? ['Changes', 'Activity', 'Pull requests'] : ['Changes', 'Activity']).map((label) => (
          <button aria-current={tab === label} key={label} onClick={() => setTab(label)}>
            {label}
          </button>
        ))}
        <button aria-label={expanded ? 'Restore inspector' : 'Expand inspector'} onClick={() => setExpanded(!expanded)}>
          {expanded ? <Minimize2 /> : <Maximize2 />}
        </button>
        <button aria-label="Close inspector" onClick={close}>
          <X />
        </button>
      </nav>
      <div className="mac-scroll">
        {tab === 'Pull requests' ? (
          <PullRequestsPanel focus={focus} threadId={thread.id} api={api} openSettings={settings} />
        ) : tab === 'Activity' ? (
          <>
            <h3>{thread.run?.activity || thread.run?.status || 'Ready'}</h3>
            {thread.messages
              ?.filter((m) => m.role === 'tool')
              .map((m, i) => (
                <details key={m.id}>
                  <summary>Tool result {i + 1}</summary>
                  <pre className="verbatim">{String(m.content)}</pre>
                </details>
              ))}
            {thread.background?.items.map((item) => (
              <p key={item.id}>
                {item.title} · {item.state}
              </p>
            ))}
          </>
        ) : (
          <>
            <p className="hint">{files.length ? files.length + ' files in this thread' : 'No files changed yet.'}</p>
            {files.map((f) => (
              <button
                key={f.id}
                aria-current={f === selected}
                className="mac-file"
                title={f.path}
                onClick={() => setFile(f.id)}
              >
                <FileText />
                <code>{f.path.startsWith(thread.cwd + '/') ? f.path.slice(thread.cwd.length + 1) : f.name}</code>
                {f.linesAdded !== undefined && <span className="added">+{f.linesAdded}</span>}
                {f.linesRemoved !== undefined && <span className="removed">−{f.linesRemoved}</span>}
              </button>
            ))}
            {selected && (
              <>
                <hr />
                <div className="mac-controls file-actions">
                  <strong>{selected.name}</strong>
                  <a href={'/api' + url} target="_blank" rel="noopener">
                    Open file ↗
                  </a>{' '}
                  ·{' '}
                  <a href={'/api' + url + '?download=1'} download={selected.name}>
                    Download
                  </a>
                </div>
                {selected.kind !== 'artifact' &&
                  (failure ? <p className="hint">{failure}</p> : <Patch patch={diff || 'Loading changes…'} />)}
              </>
            )}
            <hr />
            {links.length ? (
              links.map((link) => (
                <div className="pr-summary" key={link.url}>
                  <strong>Pull request #{link.number}</strong>
                  <small>{link.repository}</small>
                  <button
                    className="quiet"
                    onClick={() => {
                      setFocus(link.url);
                      setTab('Pull requests');
                    }}
                  >
                    Review pull request <ChevronRight />
                  </button>
                </div>
              ))
            ) : (
              <button className="quiet" onClick={() => setTab('Pull requests')}>
                Review pull requests <ChevronRight />
              </button>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
export type DraftMessage = {text: string; images: (File | string)[]};
const drafts = createThreadDrafts<DraftMessage>({text: '', images: []}, d => !d.text && !d.images.length);
export function Conversation(p: {
  id: string;
  picker: Picker;
  inspector: boolean;
  setInspector: (v: boolean) => void;
  report: (e: Error) => void;
  reload: () => void;
  paused: boolean;
  settings: () => void;
  prefill?: DraftMessage;
  consumed: () => void;
}) {
  const url = '/threads/' + p.id;
  const [thread, setThread] = useState<Thread>();
  const channel = useMemo(() => threadChannel<Thread>(p.id, api), [p.id]);
  const {draft: message, setDraft: setMessage, saving: busy, submit} = drafts.useDraft(p.id);
  const [stream, setStream] = useState({id: '', text: ''});
  const [background, setBackground] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const refresh = useRef(() => {});
  const [failed, setFailed] = useState('');
  useEffect(() => {
    if (p.prefill) setMessage(p.prefill);
    p.consumed();
  }, []);
  useEffect(() => {
    let live = true;
    let seen = 0;
    let userMessageId: string | undefined;
    const load = async () => {
      try {
        const data = await channel.read();
        if (!live || !data) return;
        setThread(data);
        setFailed('');
        if (!active(data)) setStream({id: '', text: ''});
        if (document.visibilityState === 'visible' && data.updated > seen && !active(data)) {
          seen = data.updated;
          void api(url + '/seen', {})
            .then(p.reload)
            .catch(p.report);
        }
      } catch (e) {
        if (live) setFailed((e as Error).message);
      }
    };
    refresh.current = () => void load();
    void load();
    const timer = setInterval(load, 5000);
    const unsubscribe = channel.subscribe(
      state => setThread(open => open ? {...open, ...state} : open),
      event => {
        if (!live) return;
        if (event.type === 'QUEUE' && event.error) p.report(new Error(event.error));
        if (event.type === 'TEXT_MESSAGE_START' && event.role === 'user') userMessageId = event.messageId;
        if (event.type === 'RUN_STARTED') setStream({id: '', text: ''});
        if (event.type === 'TEXT_MESSAGE_CONTENT' && userMessageId && event.messageId === userMessageId) return;
        if (event.type === 'snapshot' && event.output && event.run?.status === 'running') {
          const saved = (event.messages || [])
            .filter((m: Message) => m.role === 'assistant' && typeof m.content === 'string')
            .map((m: Message) => m.content);
          let text = String(event.output);
          for (const content of saved) if (content && text.startsWith(content)) text = text.slice(content.length);
          setStream({id: '', text});
        }
        if (event.type === 'TEXT_MESSAGE_CONTENT') {
          setStream((last) => ({
            id: event.messageId,
            text: (!last.id || last.id === event.messageId ? last.text : '') + event.delta,
          }));
        } else if (
          [
            'RUN_STARTED',
            'RUN_FINISHED',
            'RUN_ERROR',
            'SERVER_RUN',
            'QUEUE',
            'MESSAGES',
            'QUESTION',
            'FILES',
            'BACKGROUND',
            'NOTE',
            'snapshot',
          ].includes(event.type)
        ) {
          void load();
        }
      },
      refresh.current,
    );
    return () => {
      live = false;
      clearInterval(timer);
      unsubscribe();
      refresh.current = () => {};
    };
  }, [channel]);
  useEffect(() => {
    const box = scroll.current;
    if (box && pinned.current) box.scrollTop = box.scrollHeight;
  }, [thread?.messages?.length, stream.text, thread?.question]);
  const update = (path: string) =>
    api(url + path, {})
      .then(() => refresh.current())
      .catch(p.report);
  const send = async () => {
    if (busy || p.paused || (!message.text.trim() && !message.images.length)) return;
    try {
      await submit(async () => {
        const images = await Promise.all(message.images.map(encodeImage));
        await channel.enqueue({text: message.text, images, ...p.picker.settings});
        pinned.current = true;
      });
    } catch (e) {
      if (editor.current) p.report(e as Error);
    }
  };
  const attach = (files: FileList) => {
    if (message.images.length + files.length > 8) return p.report(new Error('Attach up to eight images.'));
    setMessage({...message, images: [...message.images, ...files]});
  };
  if (!thread) return <p className="mac-empty">{failed || 'Opening thread…'}</p>;
  const running = active(thread);
  const changes = thread.files?.filter((f) => f.kind !== 'artifact') || [];
  const context = thread.contextUsage?.percent;
  return (
    <div className="mac-thread">
      <section className="conversation">
        <div
          className="mac-scroll"
          ref={scroll}
          onScroll={(e) => {
            const b = e.currentTarget;
            pinned.current = b.scrollHeight - b.scrollTop - b.clientHeight < 72;
          }}
        >
          <div className="transcript">
            {!thread.messages?.length && !running && <p className="hint">Ready in {thread.cwd}</p>}
            {thread.messages?.map((m) => (
              <Bubble key={m.id} message={m} />
            ))}
            {stream.text && !thread.messages?.some((m) => m.id === stream.id) && (
              <div className="mac-reply">
                <Markdown text={stream.text} />
              </div>
            )}
            {running && !thread.question && <p className="hint">{thread.run?.activity || 'Working…'}</p>}
            {(failed || thread.run?.error) && (
              <p role="alert" className="run-error">
                {failed || thread.run?.error}
              </p>
            )}
            {!!changes.length && (
              <button className="review" onClick={() => p.setInspector(!p.inspector)} aria-expanded={p.inspector}>
                <Files /> {changes.length} {changes.length === 1 ? 'file' : 'files'} changed
                <span className="added">+{changes.reduce((n, f) => n + (f.linesAdded || 0), 0)}</span>
                <span className="removed">−{changes.reduce((n, f) => n + (f.linesRemoved || 0), 0)}</span>
                <b>{p.inspector ? 'Hide' : 'Review'} changes</b>
                <ChevronRight />
              </button>
            )}
          </div>
        </div>
        <div className="compose-area">
          {thread.question && (
            <QuestionCard
              desktop
              key={thread.question.id}
              threadId={p.id}
              question={thread.question}
              api={async (path, data) => {
                const result = await api(path, data);
                refresh.current();
                p.reload();
                return result;
              }}
              report={p.report}
            />
          )}
          <BackgroundStrip background={thread.background} open={() => setBackground(true)} />
          <QueuePanel thread={thread} running={running} act={channel.act} report={p.report} />
          <div className="composer">
            {message.images.map((f, i) => (
              <button
                className="quiet"
                disabled={busy}
                key={i}
                onClick={() => setMessage({...message, images: message.images.filter((_, j) => j !== i)})}
              >
                {typeof f === 'string' ? 'Screenshot ' + (i + 1) : f.name}
                <X />
              </button>
            ))}
            <textarea
              ref={editor}
              rows={2}
              value={message.text}
              readOnly={busy}
              placeholder={running ? 'Queue a follow-up…' : 'Message Pi…'}
              aria-label="Message Pi"
              onPaste={(e) => {
                if (!busy && e.clipboardData.files.length) {
                  e.preventDefault();
                  attach(e.clipboardData.files);
                }
              }}
              onChange={(e) => setMessage({...message, text: e.target.value})}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <div className="mac-controls">
              <input
                ref={input}
                hidden
                type="file"
                multiple
                accept="image/png,image/jpeg,image/gif,image/webp"
                onChange={(e) => {
                  if (e.target.files) attach(e.target.files);
                  e.target.value = '';
                }}
              />
              <button className="quiet" title="Attach images" disabled={busy} onClick={() => input.current?.click()}>
                <Paperclip />
              </button>
              <button
                className="quiet"
                title="Insert slash command"
                disabled={busy}
                onClick={() => {
                  if (!message.text.startsWith('/')) setMessage({...message, text: '/' + message.text});
                  editor.current?.focus();
                }}
              >
                <CircleSlash />
              </button>
              <ModelPicker {...p.picker} />
              <span className="spacer" />
              <BackgroundButton background={thread.background} open={() => setBackground(true)} />
              {context != null && (
                <small className="context-used" title="Context used">
                  <i
                    style={{
                      background:
                        'conic-gradient(var(--green) ' + Math.max(0, Math.min(100, context)) + '%, #434950 0)',
                    }}
                  />
                  {Math.round(context)}%
                </small>
              )}
              {running && (
                <button className="quiet removed" title="Stop" onClick={() => void update('/stop')}>
                  <Square />
                </button>
              )}
              <button
                className="primary send"
                aria-label={running ? 'Queue message' : 'Send'}
                disabled={busy || p.paused || (!message.text.trim() && !message.images.length)}
                onClick={() => void send()}
              >
                <ArrowUp />
              </button>
            </div>
          </div>
        </div>
      </section>
      {p.inspector && <Inspector thread={thread} close={() => p.setInspector(false)} settings={p.settings} />}
      {background && <BackgroundPanel threadId={p.id} api={api} close={() => setBackground(false)} report={p.report} />}
    </div>
  );
}
