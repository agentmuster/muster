import {createContext, useContext, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {createThreadDrafts} from './thread-drafts';
import {encodeImage} from './images';
import {appendDictation, Dictation, recognitionConstructor, type DictationState} from './dictation';
import {fencePasted, MAX_MESSAGE_CHARS, MESSAGE_TOO_LONG} from '../shared/pasted';
import type {QueueImage} from '../shared/queue';

// Keys only identify chips in the current renderer. Offline Electron does not expose crypto.randomUUID.
let nextSnippetId = 0;

/** A paste this long becomes a snippet in the message box instead of filling it. */
const isLargePaste = (text: string) => text.length > 2000 || text.split('\n').length > 30;
export const sizeLabel = (n: number) =>
  n < 1024 ? n + ' B' : n < 1024 * 1024 ? Math.round(n / 1024) + ' KB' : (n / 1024 / 1024).toFixed(1) + ' MB';
export function snippetSize(text: string) {
  const lines = text.split('\n').length;
  return `${lines.toLocaleString()} line${lines === 1 ? '' : 's'} · ${sizeLabel(new Blob([text]).size)}`;
}

/** The whole snippet, readable and copyable, over the chat. */
export function SnippetModal(props: {label: string; text: string; close: () => void}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') props.close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props.close]);
  const copy = () =>
    void navigator.clipboard?.writeText(props.text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  return createPortal(
    <div className="snippet-backdrop" onClick={props.close}>
      <section className="snippet-modal" role="dialog" aria-modal="true" aria-label={props.label} onClick={(e) => e.stopPropagation()}>
        <header>
          <div>
            <strong>{props.label}</strong>
            <small>{snippetSize(props.text)}</small>
          </div>
          <button onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
          <button className="icon-button" aria-label="Close" onClick={props.close}>
            ×
          </button>
        </header>
        <pre>{props.text}</pre>
      </section>
    </div>,
    document.body,
  );
}

/** A long paste in a message: its first lines and size; tap for the whole text. */
/**
 * The chat box. It keeps CopilotKit's structure and class names (its paste handler looks for a textarea
 * directly inside .copilotKitInput) but also allows sending images without any text.
 */
/** What the chat box needs to queue messages while the thread is busy. */
export const QueueContext = createContext<{
  busy: boolean;
  id: string;
  enqueue: (text: string, images: QueueImage[]) => Promise<void>;
  /** Runs the last message again on a branch without the reply it got. */
  retry?: () => void;
  /** The thread's queued messages, shown just above the box. */
  panel?: React.ReactNode;
  /** Slash commands this thread's Pi accepts, for the / menu. */
  commands?: SlashCommand[];
  /** Shows an error above the chat. */
  report?: (error: unknown) => void;
  /** Saved content of user messages with images, by id. A message sent into a running reply streams as text only. */
  savedImages?: Map<string, any[]>;
}>({
  busy: false,
  id: '',
  enqueue: async () => {},
});

export type SlashCommand = {name: string; description: string; source: string};
const COMMAND_KIND: Record<string, string> = {skill: 'Skill', prompt: 'Prompt', extension: 'Command'};

/** Commands matching what follows the /, names that start with it first. */
export function matchCommands(commands: SlashCommand[], query: string) {
  const q = query.toLowerCase();
  const score = (c: SlashCommand) => {
    const name = c.name.toLowerCase();
    const bare = name.replace(/^skill:/, '');
    if (!q) return 0;
    if (name.startsWith(q) || bare.startsWith(q)) return 0;
    if (name.includes(q)) return 1;
    if (c.description.toLowerCase().includes(q)) return 2;
    return -1;
  };
  return commands
    .map((c) => ({c, s: score(c)}))
    .filter((entry) => entry.s >= 0)
    .sort((a, b) => a.s - b.s || a.c.name.localeCompare(b.c.name))
    .map((entry) => entry.c)
    .slice(0, 60);
}

/** The / menu above the message box. */
function SlashMenu(props: {items: SlashCommand[]; active: number; pick: (c: SlashCommand) => void; hover: (i: number) => void}) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${props.active}"]`)?.scrollIntoView({block: 'nearest'});
  }, [props.active]);
  return (
    <ul className="slash-menu" role="listbox" aria-label="Commands" ref={list}>
      {props.items.length ? (
        props.items.map((command, index) => (
          <li
            key={command.name}
            data-index={index}
            role="option"
            aria-selected={index === props.active}
            className={index === props.active ? 'active' : ''}
            onMouseEnter={() => props.hover(index)}
            onMouseDown={(event) => {
              // Keep focus in the box.
              event.preventDefault();
              props.pick(command);
            }}
          >
            <span className="slash-name">/{command.name}</span>
            <span className="slash-kind">{COMMAND_KIND[command.source] ?? command.source}</span>
            {command.description && <small>{command.description}</small>}
          </li>
        ))
      ) : (
        <li className="slash-empty">No matching commands</li>
      )}
    </ul>
  );
}

export type ChatDraft = {text: string; snippets: {id: string; text: string}[]; images: (File | string)[]};
export const chatDrafts = createThreadDrafts<ChatDraft>(
  {text: '', snippets: [], images: []},
  (d) => !d.text && !d.snippets.length && !d.images.length,
);

export function fillDraft(id: string, text: string, images: (File | string)[] = []) {
  const existing = chatDrafts.get(id);
  if (existing.text || existing.images.length || existing.snippets.length) return false;
  chatDrafts.set(id, {text, images, snippets: []});
  return true;
}

export function Attachment({file, remove}: {file: File | string; remove: () => void}) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    if (typeof file === 'string') {
      if (/^\/api\/uploads\/[a-f0-9-]+\.(png|jpg|gif|webp)$/.test(file)) setSrc(file);
      return;
    }
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return (
    <span className="draft-file copilotKitAttachmentQueueItem">
      {src && <img src={src} alt={typeof file === 'string' ? 'Screenshot' : file.name} />}
      <button type="button" title="Remove image" aria-label="Remove image" onClick={remove}>
        ×
      </button>
    </span>
  );
}

export function validateImages(files: File[], total: number) {
  if (total > 8) throw Error('Attach up to eight images.');
  if (files.some((f) => !/^image\/(png|jpeg|gif|webp)$/.test(f.type) || f.size > 10 * 1024 * 1024))
    throw Error('Choose PNG, JPEG, GIF or WebP files up to 10 MB each.');
}

export function ChatInput(props: {
  inProgress: boolean;
  onSend: (text: string) => Promise<unknown>;
  onStop?: () => void;
  onUpload?: () => void;
  hideStopButton?: boolean;
  chatReady?: boolean;
  sample?: boolean;
}) {
  const queueing = useContext(QueueContext);
  const {id} = queueing;
  const {draft, setDraft, saving, submit} = chatDrafts.useDraft(id);
  const {text, snippets} = draft;
  const setText = (text: string) => setDraft({...chatDrafts.get(id), text});
  const [viewing, setViewing] = useState<{id: string; text: string} | null>(null);
  const attached = draft.images.length;
  const upload = useRef<HTMLInputElement>(null);
  const attach = (files: FileList) => {
    try {
      const list = Array.from(files);
      const current = chatDrafts.get(id);
      validateImages(list, current.images.length + list.length);
      setDraft({...current, images: [...current.images, ...list]});
    } catch (e) {
      queueing.report?.(e);
    }
  };
  const box = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const voice = useRef<Dictation | null>(null);
  const [dictation, setDictation] = useState<DictationState>({phase: 'idle', interim: '', error: ''});
  const recording = dictation.phase !== 'idle';

  // The / menu: open while the box holds only "/word", until a command is picked or Escape closes it.
  const slash = /^\/(\S*)$/.exec(text);
  const [menuClosed, setMenuClosed] = useState('');
  const [menuActive, setMenuActive] = useState(0);
  const menuItems = slash && queueing.commands && menuClosed !== text ? matchCommands(queueing.commands, slash[1]) : null;
  useEffect(() => setMenuActive(0), [slash?.[1]]);
  const pickCommand = (command: SlashCommand) => {
    setText('/' + command.name + ' ');
    setMenuClosed('');
    box.current?.focus();
  };

  useEffect(() => {
    if (props.sample) return;
    const session = new Dictation(
      recognitionConstructor(),
      (words) => setText(appendDictation(chatDrafts.get(id).text, words)),
      setDictation,
      navigator.language || 'en-US',
    );
    voice.current = session;
    const hide = () => {
      if (document.visibilityState === 'hidden') session.cancel();
    };
    const leave = () => session.cancel();
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', leave);
    return () => {
      session.dispose();
      voice.current = null;
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', leave);
    };
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 200) + 'px';
  }, [text]);

  // Busy when this chat is streaming, or the server is running the thread (a queued message, another device).
  const busy = props.inProgress || queueing.busy;
  const hasContent = text.trim().length > 0 || attached > 0 || snippets.length > 0;
  const canSend = props.chatReady !== false && hasContent && !saving && !recording;
  const message = () => [text.trim(), ...snippets.map((snippet) => fencePasted(snippet.text))].filter(Boolean).join('\n\n');
  const send = async () => {
    if (!canSend) return;
    const prompt = message();
    if (prompt.length > MAX_MESSAGE_CHARS) return void queueing.report?.(new Error(MESSAGE_TOO_LONG));
    try {
      await submit(async () => {
        const images = await Promise.all(draft.images.map(encodeImage));
        // The service acknowledges storage independently of how long a reply streams.
        await queueing.enqueue(prompt, images);
      });
    } catch (error) {
      if (box.current) queueing.report?.(error);
    } finally {
      box.current?.focus();
    }
  };
  const showStop = busy && !props.hideStopButton && !!props.onStop && props.inProgress;

  return (
    <div
      className="copilotKitInputContainer composer"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault();
          attach(e.dataTransfer.files);
        }
      }}
    >
      {queueing.panel}
      <div
        className="copilotKitInput"
        onClick={(event) => {
          const target = event.target as HTMLElement;
          if (!target.closest('button') && target.tagName !== 'TEXTAREA') box.current?.focus();
        }}
      >
        <input
          hidden
          type="file"
          multiple
          ref={upload}
          accept="image/png,image/jpeg,image/gif,image/webp"
          onChange={(event) => {
            if (event.target.files) attach(event.target.files);
            event.target.value = '';
          }}
        />
        {attached > 0 && (
          <div className="draft-files copilotKitAttachmentQueue">
            {draft.images.map((file, i) => (
              <Attachment key={i} file={file} remove={() => setDraft({...draft, images: draft.images.filter((_, index) => index !== i)})} />
            ))}
          </div>
        )}
        {snippets.length > 0 && (
          <div className="snippet-chips">
            {snippets.map((snippet) => (
              <span key={snippet.id} className="snippet-chip">
                <button className="snippet-chip-open" onClick={() => setViewing(snippet)} title="Preview the pasted text">
                  <b>Pasted text</b>
                  <small>{snippetSize(snippet.text)}</small>
                </button>
                <button
                  className="snippet-chip-remove"
                  aria-label="Remove pasted text"
                  onClick={() => setDraft({...draft, snippets: snippets.filter((item) => item.id !== snippet.id)})}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        {viewing && <SnippetModal label="Pasted text" text={viewing.text} close={() => setViewing(null)} />}
        {menuItems && <SlashMenu items={menuItems} active={menuActive} pick={pickCommand} hover={setMenuActive} />}
        <textarea
          ref={box}
          aria-label="Message Pi"
          readOnly={saving}
          rows={1}
          value={text}
          onPaste={(event) => {
            if (event.clipboardData.files.length) {
              event.preventDefault();
              attach(event.clipboardData.files);
              return;
            }
            const pasted = event.clipboardData.getData('text/plain');
            if (!isLargePaste(pasted)) return;
            event.preventDefault();
            setDraft({...draft, snippets: [...snippets, {id: String(++nextSnippetId), text: pasted}]});
          }}
          placeholder={busy ? 'Queue a message for after this reply…' : 'Message, ticket or image… (/ for commands)'}
          onChange={(event) => setText(event.target.value)}
          onCompositionStart={() => (composing.current = true)}
          onCompositionEnd={() => (composing.current = false)}
          onKeyDown={(event) => {
            if (menuItems && !composing.current && !event.nativeEvent.isComposing) {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const step = event.key === 'ArrowDown' ? 1 : -1;
                setMenuActive((i) => (i + step + Math.max(menuItems.length, 1)) % Math.max(menuItems.length, 1));
                return;
              }
              if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && menuItems[menuActive]) {
                event.preventDefault();
                pickCommand(menuItems[menuActive]);
                return;
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                setMenuClosed(text);
                return;
              }
            }
            if (event.key === 'Enter' && !event.shiftKey && !composing.current && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <div className="dictation-status" role="status" aria-live="polite">
          {recording ? (
            <>
              <strong>
                {dictation.phase === 'starting' ? 'Starting microphone…' : dictation.phase === 'stopping' ? 'Finishing…' : 'Listening…'}
              </strong>
              {dictation.interim && <span className="dictation-interim">{dictation.interim}</span>}
              <span>Tap the microphone to stop. Review the text before sending.</span>
            </>
          ) : dictation.error ? (
            <span className="dictation-error">{dictation.error}</span>
          ) : null}
        </div>
        <div className="copilotKitInputControls">
          {
            <button
              className="copilotKitInputControlButton copilotKitAttachButton"
              aria-label="Attach image"
              title="Attach image (or paste / drop one)"
              onClick={() => upload.current?.click()}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21.4 11.1l-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8l8.5-8.5a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6l7.8-7.8" />
              </svg>
            </button>
          }
          {!props.sample && (
            <button
              type="button"
              className={'copilotKitInputControlButton dictation-button' + (recording ? ' recording' : '')}
              aria-label={recording ? 'Stop voice typing' : 'Start voice typing'}
              aria-pressed={recording}
              aria-describedby="dictation-privacy"
              title="Voice typing uses your browser's speech service, which may process audio online. No API key needed."
              onClick={() => {
                if (dictation.phase === 'starting' || dictation.phase === 'stopping') voice.current?.cancel();
                else if (recording) voice.current?.stop();
                else voice.current?.start();
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="9" y="2" width="6" height="12" rx="3" />
                <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8" />
              </svg>
            </button>
          )}
          <div style={{flexGrow: 1}} />
          {showStop && (
            <button
              className="copilotKitInputControlButton copilotKitStopButton"
              aria-label="Stop"
              title="Stop the reply"
              onClick={props.onStop}
            >
              <svg viewBox="0 0 24 24" fill="currentColor">
                <rect x="7" y="7" width="10" height="10" rx="2" />
              </svg>
            </button>
          )}
          <button
            className="copilotKitInputControlButton"
            aria-label={busy ? 'Queue message' : 'Send'}
            title={busy ? 'Queue: sent when the current reply finishes' : 'Send'}
            disabled={!canSend}
            onClick={() => void send()}
          >
            {busy ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 6h11M4 12h11M4 18h7M18 14v6M15 17h6" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            )}
          </button>
        </div>
        {props.sample ? (
          <small className="dictation-privacy">Simulated replies. Use sample text and images only.</small>
        ) : (
          <small id="dictation-privacy" className="dictation-privacy">
            Voice typing uses your browser's speech service and may send audio to its provider. Muster does not record audio.
          </small>
        )}
      </div>
    </div>
  );
}

/** The Inbox request a thread works on, with Done to close it. */
