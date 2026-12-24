import {useState} from 'react';
import {offlineFile, promptFor, type Challenge} from '../shared/challenge';
export function ChallengePanel({initial, error}: {initial: Challenge; error: (e: Error) => void}) {
  const [c, set] = useState(initial),
    [show, preview] = useState(false),
    [copied, copy] = useState(false);
  const update = (part: Partial<Challenge>) => {
    set({...c, ...part});
    preview(false);
    copy(false);
  };
  const save = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([offlineFile(c)], {type: 'text/html'}));
    a.download = 'muster-challenge.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  return (
    <>
      <h2>Share a challenge</h2>
      <p>Let someone test a handoff offline. Start with a synthetic version of your review and adjust the facts.</p>
      <label>
        Scenario
        <select value={c.kind} onChange={(e) => update({kind: e.target.value as Challenge['kind']})}>
          <option value="release">Returning to a release</option>
          <option value="constraint">A missing decision</option>
        </select>
      </label>
      {c.kind === 'release' ? (
        <>
          <label>
            Open pull requests
            <input
              type="number"
              min="0"
              max="10"
              disabled={c.offline}
              value={c.open}
              onChange={(e) => update({open: Math.min(10, Math.max(0, Math.floor(Number(e.target.value))))})}
            />
          </label>
          <label>
            <input type="checkbox" checked={c.offline} onChange={(e) => update({offline: e.target.checked})} />
            Code host unavailable
          </label>
        </>
      ) : (
        <label>
          <input type="checkbox" checked={c.approved} onChange={(e) => update({approved: e.target.checked})} />
          Owner approved the change
        </label>
      )}
      <h3>Recipient view</h3>
      <div className="cw-quote">{promptFor(c)}</div>
      <p>No project names, paths, messages or links. Only these facts and a fixed offline quiz leave the app.</p>
      {show ? (
        <>
          <pre>{JSON.stringify(c, null, 2)}</pre>
          <div className="cw-actions">
            <button className="primary" onClick={save}>
              Save offline file
            </button>
            <button
              onClick={() =>
                navigator.clipboard
                  .writeText(promptFor(c))
                  .then(() => copy(true))
                  .catch(error)
              }
            >
              {copied ? 'Copied' : 'Copy question'}
            </button>
            <button onClick={() => preview(false)}>Cancel</button>
          </div>
        </>
      ) : (
        <button className="primary" onClick={() => preview(true)}>
          Review export
        </button>
      )}
    </>
  );
}
