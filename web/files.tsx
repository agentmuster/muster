import {useIsModal} from './inspector';
import {lazy, Suspense, useEffect, useState} from 'react';
import {Markdown} from '@copilotkit/react-ui';
import type {Thread, SharedFile, FileDiff} from './contracts';
import {sessionPrLinks, type PrProvider} from '../shared/pr-links';
import {sizeLabel} from './composer';
import {api, sample, sampleFile} from './client';
import {ago} from './labels';
const PullRequestsPanel = lazy(() => import('./pull-requests'));

// diff2html and highlight.js load only when a diff is opened.
const DiffView = lazy(() => import('./diff-view'));
const IMAGE = /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;
const VIDEO = /\.(mp4|webm|mov|m4v)$/i;
const AUDIO = /\.(mp3|wav|m4a|ogg|oga|flac|aac|opus)$/i;
const TEXT =
  /(\.(txt|log|csv|tsv|json|jsonl|ya?ml|toml|ini|cfg|conf|xml|sh|bash|zsh|py|js|mjs|cjs|ts|tsx|jsx|css|scss|sql|go|rs|java|kt|rb|php|c|h|cc|cpp|hpp|swift|diff|patch|lock|gitignore)|\/(Dockerfile|Makefile|Procfile|README|LICENSE)[^/]*)$/i;
const MAX_TEXT_PREVIEW = 2 * 1024 * 1024;

function fileKind(file: SharedFile) {
  if (IMAGE.test(file.name)) return 'image';
  if (VIDEO.test(file.name)) return 'video';
  if (AUDIO.test(file.name)) return 'audio';
  if (/\.pdf$/i.test(file.name)) return 'pdf';
  if (/\.html?$/i.test(file.name)) return 'html';
  if (/\.(md|markdown)$/i.test(file.name)) return 'markdown';
  if (TEXT.test('/' + file.name) || !file.name.includes('.')) return 'text';
  return 'other';
}
const fileUrl = (thread: Thread, file: SharedFile) =>
  sample
    ? 'data:text/plain;charset=UTF-8,' + encodeURIComponent(sampleFile(file.id))
    : `/api/threads/${thread.id}/files/${file.id}?v=${Math.round(file.mtime)}`;
/** Folder shown under a file name: relative to the thread's folder when inside it. */
function fileFolder(thread: Thread, file: SharedFile) {
  const dir = file.path.slice(0, file.path.length - file.name.length - 1);
  if (dir === thread.cwd) return './';
  return dir.startsWith(thread.cwd + '/') ? './' + dir.slice(thread.cwd.length + 1) : dir;
}

/** Finds the shared file a path in a chat message refers to: absolute, ~/, relative to the folder, or a unique name. */
export function matchFile(thread: Thread, raw: string) {
  const files = thread.files ?? [];
  const text = raw
    .trim()
    .replace(/^file:\/\//, '')
    .replace(/[),.;:]+$/, '');
  if (!text || text.length > 1000 || /\s/.test(text)) return undefined;
  const exact = files.find((file) => file.path === text);
  if (exact) return exact;
  const tail = text.replace(/^~\//, '/').replace(/^\.\//, '/');
  if (tail.includes('/')) return files.find((file) => file.path.endsWith(tail.startsWith('/') ? tail : '/' + tail));
  const named = files.filter((file) => file.name === text);
  return named.length === 1 ? named[0] : undefined;
}

function FileView({thread, file}: {thread: Thread; file: SharedFile}) {
  const url = fileUrl(thread, file);
  const kind = fileKind(file);
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState('');
  const readable = (kind === 'text' || kind === 'markdown') && file.size <= MAX_TEXT_PREVIEW;
  useEffect(() => {
    if (!readable) return;
    setText(null);
    setFailed('');
    if (sample) {
      setText(sampleFile(file.id));
      return;
    }
    fetch(url, {credentials: 'same-origin'})
      .then(async (response) => {
        if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'Could not open the file');
        setText(await response.text());
      })
      .catch((error) => setFailed(error.message));
  }, [url, readable, file.id]);
  if (failed) return <p className="file-note">{failed}</p>;
  switch (kind) {
    case 'image':
      return <img className="file-image" src={url} alt={file.name} />;
    case 'video':
      return <video className="file-media" src={url} controls playsInline />;
    case 'audio':
      return <audio className="file-audio" src={url} controls />;
    case 'pdf':
      return <iframe className="file-frame" src={url} title={file.name} />;
    case 'html':
      return (
        <iframe className="file-frame light" src={url} title={file.name} sandbox="allow-scripts allow-popups allow-downloads allow-forms" />
      );
  }
  if (!readable) return <p className="file-note">No preview for this file. Download it or open it in a new tab.</p>;
  if (text === null) return <p className="file-note">Loading…</p>;
  return kind === 'markdown' ? (
    <div className="file-markdown">
      <Markdown content={text} />
    </div>
  ) : (
    <pre className="file-text">{text}</pre>
  );
}

/** Files the agent made or shared in this thread, with previews that work on a phone. */
/** Code the agent changed vs. outputs it produced. Files listed before sections existed are sorted by type. */
function fileSection(file: SharedFile) {
  if (file.kind) return file.kind;
  if (file.via === 'share') return 'artifact';
  return file.via === 'edit' || /\.(sh|py|rb|js|mjs|cjs|ts|tsx|jsx|css|go|rs|java|kt|swift|c|h|cpp|sql|ya?ml|toml|json)$/i.test(file.name)
    ? 'change'
    : 'artifact';
}

/** The diff of a changed file, or the file itself. Falls back to the file when no earlier version was saved. */
function ChangeView({thread, file}: {thread: Thread; file: SharedFile}) {
  const [mode, setMode] = useState<'diff' | 'file'>('diff');
  const [whole, setWhole] = useState(false);
  const [diff, setDiff] = useState<FileDiff | null>(null);
  const [failed, setFailed] = useState('');
  useEffect(() => {
    if (mode !== 'diff') return;
    let current = true;
    setFailed('');
    api(`/threads/${thread.id}/files/${file.id}/diff${whole ? '?context=all' : ''}`)
      .then((value) => {
        if (current) setDiff(value);
      })
      .catch((error: any) => {
        if (current) setFailed(error.message);
      });
    return () => {
      current = false;
    };
  }, [thread.id, file.id, file.mtime, mode, whole]);
  return (
    <>
      <div className="diff-tabs" role="tablist">
        <button role="tab" aria-selected={mode === 'diff'} className={mode === 'diff' ? 'active' : ''} onClick={() => setMode('diff')}>
          Changes
        </button>
        <button role="tab" aria-selected={mode === 'file'} className={mode === 'file' ? 'active' : ''} onClick={() => setMode('file')}>
          File
        </button>
        {mode === 'diff' && diff && !diff.created && (
          <label className="check diff-whole">
            <input type="checkbox" checked={whole} onChange={(event) => setWhole(event.target.checked)} />
            Whole file
          </label>
        )}
      </div>
      {mode === 'file' ? (
        <FileView key={file.id + file.mtime} thread={thread} file={file} />
      ) : failed ? (
        <>
          <p className="file-note">{failed} Showing the file instead.</p>
          <FileView key={file.id + file.mtime} thread={thread} file={file} />
        </>
      ) : !diff ? (
        <p className="file-note">Loading…</p>
      ) : !diff.added && !diff.removed ? (
        <p className="file-note">The file is back to how it was before this thread changed it.</p>
      ) : (
        <Suspense fallback={<p className="file-note">Loading…</p>}>
          <DiffView patch={diff.patch} />
        </Suspense>
      )}
    </>
  );
}

function FileRow(props: {thread: Thread; entry: SharedFile; open: () => void; report: (e: any) => void}) {
  const {thread, entry} = props;
  // Line counts matter for code; a new report is all additions anyway.
  const counted = entry.linesAdded !== undefined && fileSection(entry) === 'change';
  return (
    <li>
      <button className="file-row" onClick={props.open}>
        <span className={'file-kind ' + fileKind(entry)}>
          {(entry.name.includes('.') ? entry.name.split('.').pop()! : 'file').slice(0, 4)}
        </span>
        <span className="file-meta">
          <strong>
            {entry.name}
            {entry.created && <em className="file-new">new</em>}
          </strong>
          <small>
            {counted && (
              <>
                <b className="plus">+{entry.linesAdded}</b> <b className="minus">−{entry.linesRemoved}</b> ·{' '}
              </>
            )}
            {fileFolder(thread, entry)} · {sizeLabel(entry.size)} · {ago(entry.mtime / 1000)}
          </small>
        </span>
      </button>
      <a
        className="icon-button"
        href={fileUrl(thread, entry) + (sample ? '' : '&download=1')}
        download={entry.name}
        title="Download"
        aria-label={'Download ' + entry.name}
      >
        ⤓
      </a>
      <button
        className="icon-button"
        title="Remove from this list (the file stays on the desktop)"
        aria-label={'Remove ' + entry.name + ' from the list'}
        onClick={() => void api(`/threads/${thread.id}/files/${entry.id}/remove`, {}).catch(props.report)}
      >
        ×
      </button>
    </li>
  );
}

export function FilesPanel(props: {
  thread: Thread;
  open: string;
  setOpen: (id: string) => void;
  close: () => void;
  report: (e: any) => void;
  openSettings: (module?: string) => void;
  providers: PrProvider[];
}) {
  const modal = useIsModal();
  const {thread} = props;
  const files = [...(thread.files ?? [])].reverse();
  const file = files.find((candidate) => candidate.id === props.open);
  const changes = files.filter((entry) => fileSection(entry) === 'change');
  const artifacts = files.filter((entry) => fileSection(entry) === 'artifact');
  const prCount = sessionPrLinks(thread.messages, props.providers).length;
  // 'pr:<link>' opens the Pull requests tab at that PR.
  const focusPr = props.open.startsWith('pr:') ? props.open.slice(3) : '';
  const [tab, setTab] = useState<'change' | 'artifact' | 'prs'>(() =>
    focusPr || !files.length ? 'prs' : changes.length ? 'change' : 'artifact',
  );
  useEffect(() => {
    if (focusPr) setTab('prs');
  }, [focusPr]);
  const shown = tab === 'change' ? changes : artifacts;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') props.close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props.close]);
  return (
    <div className="modal-backdrop" onClick={props.close}>
      <section className="preview files-panel" role="dialog" aria-modal={modal} aria-label="Files" onClick={(e) => e.stopPropagation()}>
        <header>
          {file ? (
            <button className="quiet" onClick={() => props.setOpen('')}>
              ← Files
            </button>
          ) : (
            <span className="eyebrow">FILES · {files.length}</span>
          )}
          <button onClick={props.close} aria-label="Close files">
            ×
          </button>
        </header>
        {file ? (
          <>
            <div className="file-head">
              <div>
                <strong title={file.path}>{file.name}</strong>
                <small>
                  {fileFolder(thread, file)} · {sizeLabel(file.size)} · {ago(file.mtime / 1000)}
                </small>
              </div>
              <a className="button-link" href={fileUrl(thread, file)} target="_blank" rel="noopener">
                Open
              </a>
              <a className="button-link" href={fileUrl(thread, file) + (sample ? '' : '&download=1')} download={file.name}>
                Download
              </a>
            </div>
            {/* Only this part scrolls, so the header and the way back stay in reach on a phone. */}
            <div className="files-body">
              {fileSection(file) === 'change' ? (
                <ChangeView key={file.id} thread={thread} file={file} />
              ) : (
                <FileView key={file.id + file.mtime} thread={thread} file={file} />
              )}
            </div>
          </>
        ) : files.length || prCount ? (
          <>
            <div className="files-tabs" role="tablist">
              {(
                [
                  ['change', 'Code changes', changes.length],
                  ['artifact', 'Artifacts', artifacts.length],
                  ['prs', 'Pull requests', prCount],
                ] as const
              ).map(([id, title, count]) => (
                <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
                  {title} <span>{count}</span>
                </button>
              ))}
            </div>
            <div className="files-body">
              {tab === 'prs' ? (
                <Suspense fallback={<p className="file-note">Loading…</p>}>
                  <PullRequestsPanel threadId={thread.id} api={api} openSettings={props.openSettings} focus={focusPr} />
                </Suspense>
              ) : shown.length ? (
                <ul className="file-list">
                  {shown.map((entry) => (
                    <FileRow key={entry.id} thread={thread} entry={entry} open={() => props.setOpen(entry.id)} report={props.report} />
                  ))}
                </ul>
              ) : (
                <p className="file-note">
                  {tab === 'change'
                    ? 'No code changes in this thread yet.'
                    : 'No artifacts yet. Ask the agent to share a file, for example a report it generated with a script.'}
                </p>
              )}
            </div>
          </>
        ) : (
          <p className="file-note">
            Files the agent writes in this thread show up here. Ask it to share any other file, for example a report it generated with a
            script.
          </p>
        )}
      </section>
    </div>
  );
}

/** Full-screen view of an image from the chat. Tap anywhere or press Escape to close. */
