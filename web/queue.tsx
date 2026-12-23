import {useRef, useState} from 'react';
import type {QueueState} from '../shared/queue';
import type {QueueAction} from './thread-channel';

const HELD_LABEL = {discussion: 'Being discussed', scope: 'Changes the scope', owner: 'Waiting for you'};

export function QueuePanel(props: {
  thread: QueueState;
  running: boolean;
  act: (action: QueueAction) => Promise<void>;
  report: (error: Error) => void;
}) {
  const queue = props.thread.queue ?? [];
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState('');
  const pending = useRef(false);
  const panel = useRef<HTMLDivElement>(null);
  if (!queue.length) return null;
  const run = async (action: QueueAction) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(action.type === 'release' ? 'release' : action.id + action.type);
    try {
      await props.act(action);
    } catch (error) {
      if (panel.current) props.report(error as Error);
    } finally {
      pending.current = false;
      setBusy('');
    }
  };
  const held = queue.filter(item => item.held);
  const allHeld = held.length === queue.length;
  return (
    <div ref={panel} className={'queue-panel' + (props.thread.queueHeld || allHeld ? ' held' : '')}>
      <button className="queue-summary" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <span className="queue-count">{queue.length}</span>
        <span>
          {allHeld
            ? held.every(item => item.held === 'discussion')
              ? `Being discussed · held back from the agent. Send with ⚡ once it's decided, or remove`
              : 'Waiting for you · send to the agent with ⚡, or remove'
            : props.thread.queueHeld && queue[0]?.from
            ? `New message from ${queue[0].from} · send it to the agent with ⚡, or remove it`
            : props.thread.queueHeld
            ? 'Queued messages are on hold after an interrupted or failed run'
            : props.running
              ? `queued · sent in order after the current reply`
              : 'queued · starting shortly'}
        </span>
        <span className="queue-caret">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <ol>
          {queue.map((item, index) => {
            const images = item.parts.flatMap(part =>
              part.type === 'image' && /^\/api\/uploads\/[a-f0-9-]+\.(png|jpg|gif|webp)$/.test(part.source?.value)
                ? [part.source.value] : [],
            );
            return (
              <li key={item.id} className={item.held ? 'held ' + item.held : undefined}>
                <span className="queue-text" title={item.text}>
                  {item.held && <small className={'queue-held ' + item.held}>{HELD_LABEL[item.held]} · </small>}
                  {item.from && <small className="queue-from">From {item.from} · </small>}
                  {item.held ? (
                    <span className="queue-message">{item.text.replace(/\s+/g, ' ')}</span>
                  ) : (
                    item.text.replace(/\s+/g, ' ') || (images.length ? '' : 'Image only')
                  )}
                  {item.note && <small className="queue-note">{item.note}</small>}
                </span>
                {images.length > 0 && (
                  <span className="queue-images">
                    {images.map(src => (
                      <a key={src} href={src} target="_blank" rel="noopener" title="Open the image">
                        <img src={src} alt="Queued image" loading="lazy" />
                      </a>
                    ))}
                  </span>
                )}
                {item.steering ? (
                  <small className="queue-steering">Sent · the agent reads it after its current step</small>
                ) : (
                  <>
                    <button
                      className="icon-button"
                      disabled={!!busy}
                      title={props.running ? 'Send now: the agent reads it after its current step' : 'Send now'}
                      aria-label="Send now"
                      onClick={() => void run({type: 'send', id: item.id})}
                    >
                      {busy === item.id + 'send' ? '…' : '⚡'}
                    </button>
                    <button
                      className="icon-button"
                      disabled={!!busy}
                      title="Remove from the queue"
                      aria-label="Remove from the queue"
                      onClick={() => void run({type: 'remove', id: item.id})}
                    >
                      ×
                    </button>
                  </>
                )}
                {index === 0 && props.thread.queueHeld && !allHeld && (
                  <button className="quiet" disabled={!!busy} onClick={() => void run({type: 'release'})}>
                    Resume queue
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
