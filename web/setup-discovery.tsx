import {useEffect, useState} from 'react';
import {engines, type Discovery, type Engine, type SourceCheck} from '../shared/setup';
import {providerName} from './labels';

export function useDiscovery(active: boolean, api: (url: string) => Promise<Discovery>) {
  const [result, setResult] = useState<Discovery>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!active) return;
    let live = true;
    setResult(undefined);
    setFailed(false);
    void api('/setup/discovery')
      .then(data => {
        if (live) setResult(data);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [active, revision]);
  return {result, failed, recheck: () => setRevision(n => n + 1)};
}

function countText(info: SourceCheck) {
  if (info.state === 'partial' && !info.files) return 'Could not check all folders';
  if (info.state === 'missing') return 'No folder found';
  if (!info.files) return 'No session files';
  return (info.state === 'partial' ? 'At least ' : '') + info.files.toLocaleString() + (info.files === 1 ? ' file' : ' files');
}

export function SourceList({
  scan,
  selected,
  toggle,
}: {
  scan: ReturnType<typeof useDiscovery>;
  selected?: Engine[];
  toggle?: (engine: Engine) => void;
}) {
  const {result, failed, recheck} = scan;
  const partial = result && Object.values(result).some(item => item.state === 'partial');
  return (
    <div className="setup-box discovery">
      <div className="setup-row">
        <strong>Local session files</strong>
        <button type="button" disabled={!result && !failed} onClick={recheck}>
          Check again
        </button>
      </div>
      {!result && (
        <p role="status">
          {failed ? 'Could not check history. Retry or choose sources manually.' : 'Checking folders on the computer running Muster…'}
        </p>
      )}
      {(result || toggle) &&
        engines.map(e => {
          const content = (
            <>
              {toggle && <input type="checkbox" checked={selected?.includes(e) ?? false} onChange={() => toggle(e)} />}
              {providerName(e)}
              <span className="setup-help">{result ? countText(result[e]) : failed ? 'Unknown' : 'Checking…'}</span>
            </>
          );
          return toggle ? (
            <label className="setup-row" key={e}>
              {content}
            </label>
          ) : (
            <div className="setup-row" key={e}>
              {content}
            </div>
          );
        })}
      {!!result?.muster.files && <p className="setup-help">Pi also includes {countText(result.muster)} from My work.</p>}
      {partial && <p className="setup-help">The check was incomplete. Large, linked or inaccessible folders may have been skipped.</p>}
      {result && !partial && engines.every(e => !result[e].files) && (
        <p className="setup-help">
          No prior tool sessions found in this profile. Signing in connects a model. It doesn’t download chat history.
        </p>
      )}
    </div>
  );
}
