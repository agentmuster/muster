import {Decisions} from './decisions';
import {Verification} from './verification';
import {Handoff} from './handoff';
import {Repeated} from './repeated';
import {Memory} from './memory';
import {Coordination} from './coordination';
import {ChallengePanel} from './challenge';
import type {Challenge} from '../shared/challenge';
import {Practice} from './practice';
import {Recovery} from './recovery';
import {useState, useEffect, useRef} from 'react';
import type {Thread} from './contracts';
import {api} from './client';
import {chatDrafts} from './composer';
import type {Review} from '../shared/continuity';
import './continuity.css';

type Transfer = (target: string, id: string, text: string) => void;
export type Tools = {
  transfer: Transfer;
  thread: Thread;
  call: (body: Record<string, unknown>) => Promise<any>;
  draft: (text: string) => void;
  error: (e: Error) => void;
  preview: boolean;
};
const views = [
  'Resume',
  'Context recovery',
  'Toolsmith',
  'Share challenge',
  'Decisions',
  'Completion',
  'Handoff',
  'Repeated failures',
  'Memory',
  'Coordination',
] as const;
export function Continuity({
  thread,
  close,
  desktop,
  preview,
  transfer,
}: {
  transfer: Transfer;
  thread: Thread;
  close: () => void;
  desktop: boolean;
  preview: boolean;
}) {
  const [tab, setTab] = useState<string>('Resume'),
    [error, setError] = useState('');
  const [example, seed] = useState<Challenge>({kind: 'release', open: 0, approved: false, offline: true});
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const tools: Tools = {
    thread,
    preview,
    transfer,
    call: (body) => {
      setError('');
      return api('/threads/' + thread.id + '/continuity', body);
    },
    error: (e) => setError(e.message),
    draft: (text) => {
      if (!live.current || !text.trim()) return;
      const d = chatDrafts.get(thread.id);
      if (!d.text.includes(text.trim())) chatDrafts.set(thread.id, {...d, text: [d.text, text.trim()].filter(Boolean).join('\n\n')});
      close();
    },
  };
  return (
    <section className={'continuity' + (desktop ? '' : ' floating')} role="dialog" aria-label="Task review">
      {!desktop && (
        <button className="quiet" onClick={close}>
          Close
        </button>
      )}
      <div className="cw-top">
        <span>{preview ? 'Sample workspace' : thread.cwd.split('/').pop()}</span>
        <label className="cw-switch">
          Review tools
          <select
            aria-label="Review tool"
            value={tab}
            onChange={(e) => {
              setError('');
              setTab(e.target.value);
            }}
          >
            {views
              .filter((v) => !preview || ['Resume', 'Context recovery', 'Share challenge'].includes(v))
              .map((v) => (
                <option key={v}>{v}</option>
              ))}
          </select>
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      {tab === 'Context recovery' && <Recovery {...tools} />}
      {tab === 'Toolsmith' && <Practice {...tools} />}
      {tab === 'Share challenge' && <ChallengePanel initial={example} error={tools.error} />}
      {tab === 'Decisions' && <Decisions {...tools} />}
      {tab === 'Completion' && <Verification {...tools} />}
      {tab === 'Handoff' && <Handoff {...tools} />}
      {tab === 'Repeated failures' && <Repeated {...tools} />}
      {tab === 'Memory' && <Memory {...tools} />}
      {tab === 'Coordination' && <Coordination {...tools} />}
      {tab === 'Resume' && <Resume {...tools} seed={seed} />}
    </section>
  );
}
function Resume({call, draft, error, thread, preview, seed}: Tools & {seed: (c: Challenge) => void}) {
  const [data, set] = useState<Review>(),
    [busy, wait] = useState(false),
    [links, pick] = useState(''),
    [target, branch] = useState('main');
  const [text, edit] = useState(''),
    [remote, checked] = useState(false);
  const seq = useRef(0);
  async function run(check = false, accept?: string) {
    const id = ++seq.current;
    wait(true);
    try {
      const v: Review = await call({op: 'review', links: check ? links.trim().split(/\s+/).filter(Boolean) : [], target, accept});
      if (seq.current !== id) return;
      if (accept) {
        draft(text);
        return;
      }
      const prs = v.facts.filter((f) => f.url);
      if (check)
        seed({
          kind: 'release',
          approved: false,
          open: prs.filter((f) => f.state === 'changed').length,
          offline: !prs.length || prs.some((f) => f.state === 'unknown'),
        });
      set(v);
      checked(check);
      if (!check) pick(v.links.join('\n'));
      edit((current) => (current && data && current !== data.next ? current : v.next));
    } catch (e) {
      if (seq.current === id) error(e as Error);
    } finally {
      if (seq.current === id) wait(false);
    }
  }
  useEffect(() => {
    void run();
    return () => {
      seq.current++;
    };
  }, []);
  return (
    <>
      <h2>What changed?</h2>
      <p className="cw-caption" title={thread.cwd}>
        {thread.title} ·{' '}
        {data ? new Date(data.at).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}) : 'Checking local files…'}
      </p>
      {data && (
        <>
          <div className="cw-list">
            {data.facts.map((f, i) => (
              <div className="cw-row" key={i}>
                <i className={f.state}>{f.state === 'confirmed' ? '✓' : f.state === 'changed' ? '↗' : '?'}</i>
                <div>
                  <strong>
                    {f.url ? (
                      <a href={f.url} target="_blank" rel="noreferrer">
                        {f.label} ↗
                      </a>
                    ) : (
                      f.label
                    )}
                  </strong>
                  <p>{f.detail}</p>
                </div>
              </div>
            ))}
          </div>
          {!preview && (
            <details open={!!data.links.length && !remote}>
              <summary>Check GitHub · read only</summary>
              {data.reader ? (
                <>
                  <label>
                    Pull request links for {data.checkout.repo || 'this checkout'}
                    <textarea value={links} onChange={(e) => pick(e.target.value)} />
                  </label>
                  <label>
                    Target branch
                    <input value={target} onChange={(e) => branch(e.target.value)} />
                  </label>
                  <button disabled={busy || !links.trim()} onClick={() => void run(true)}>
                    Check selected links
                  </button>
                </>
              ) : (
                <p>Enable GitHub evidence in Modules to verify linked pull requests.</p>
              )}
            </details>
          )}
          <label>
            Suggested next step
            <textarea rows={3} value={text} onChange={(e) => edit(e.target.value)} />
          </label>
          <div className="cw-actions">
            <button disabled={busy || !text.trim()} className="primary" onClick={() => void run(remote, data.version)}>
              Open draft
            </button>
            <button disabled={busy} onClick={() => void run(remote)}>
              Refresh
            </button>
          </div>
          <p>Review in the composer before sending. Your existing draft stays intact.</p>
          <details>
            <summary>More ways to continue</summary>
            <p>
              Use the review tools above to recover instructions, check decisions and test results, or move this task to another agent.
            </p>
            <p>Toolsmith looks for repeated work in your local history. Coordination compares edits across live worktrees.</p>
            <p title={thread.cwd}>Working folder · {thread.cwd}</p>
          </details>
        </>
      )}
      {busy && (
        <button
          onClick={() => {
            seq.current++;
            wait(false);
          }}
        >
          Cancel check
        </button>
      )}
    </>
  );
}
