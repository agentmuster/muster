import {useEffect, useState} from 'react';
import {chatDrafts} from './composer';
import type {Tools} from './continuity';
type Conflict = {
  id: string;
  file: string;
  line: number;
  before: string;
  sameBase: boolean;
  sides: {id: string; title: string; branch: string; edit: string; background?: string[]}[];
};
type Scan = {active: boolean; others: number; unavailable: number; alerts: Conflict[]};
export function Coordination({thread, call, transfer, error}: Tools) {
  const [scan, set] = useState<Scan>(),
    [busy, wait] = useState(false);
  const [target, pick] = useState<{worker: string; review: string}>(),
    [text, edit] = useState('');
  async function check(dismiss?: string) {
    wait(true);
    pick(undefined);
    try {
      set(await call({op: 'coordination', dismiss}));
    } catch (e) {
      error(e as Error);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void check();
  }, [thread.run?.id]);
  async function open() {
    if (!target) return;
    wait(true);
    try {
      await call({op: 'coordination', ...target});
      const d = chatDrafts.get(target.worker);
      if (!d.text.includes(text.trim()))
        chatDrafts.set(target.worker, {...d, text: [d.text, text.trim()].filter(Boolean).join('\n\n')});
      transfer('pi', target.worker, '');
    } catch (e) {
      error(e as Error);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <h2>Concurrent work</h2>
      <p>Compares tracked edits in separate worktrees. A shared line needs review. It doesn’t tell us who wrote it.</p>
      <button disabled={busy} onClick={() => void check()}>
        Check active work
      </button>
      {scan && !scan.active && <p>This task is idle. Start a run to compare live work.</p>}
      {scan?.active && !scan.alerts.length && <p>No new overlapping edits found.</p>}
      {!!scan?.unavailable && <p>{scan.unavailable} workers could not be compared independently.</p>}
      {scan?.alerts.map((a) => (
        <div key={a.id}>
          <h3>
            {a.file} · line {a.line}
          </h3>
          <p>{a.sameBase ? 'Same base revision · different replacements' : 'Matching original text · revisions differ'}</p>
          <div className="cw-quote">− {a.before}</div>
          {a.sides.map((s, i) => (
            <div className="cw-row" key={s.id}>
              <i className="changed">{i + 1}</i>
              <div>
                <strong>{s.title}</strong>
                <p>
                  {s.branch} {s.background?.join(' · ')}
                </p>
                <code>{s.edit || 'Line removed'}</code>
                <div>
                  <button
                    className="quiet"
                    onClick={() => {
                      pick({worker: s.id, review: a.id});
                      edit(
                        'Compare ' +
                          a.file +
                          ' at line ' +
                          a.line +
                          ' with ' +
                          a.sides[1 - i].branch +
                          '. Agree on the expected behavior before continuing.',
                      );
                    }}
                  >
                    Draft for {s.branch}
                  </button>
                </div>
              </div>
            </div>
          ))}
          {target?.review === a.id && (
            <>
              <label>
                Note for {a.sides.find((s) => s.id === target.worker)?.title}
                <textarea rows={3} value={text} onChange={(e) => edit(e.target.value)} />
              </label>
              <button disabled={busy || !text.trim()} className="primary" onClick={open}>
                Open unsent note
              </button>
            </>
          )}
          <button disabled={busy} onClick={() => void check(a.id)}>
            Dismiss these edits
          </button>
        </div>
      ))}
      <p>Workers continue until you intervene. Notes open as drafts.</p>
    </>
  );
}
