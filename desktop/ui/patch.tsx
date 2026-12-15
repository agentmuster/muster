import {numberPatch} from './number-patch';

/** Patch text is untrusted. CSS renders the gutter separately so copy preserves the patch. */
export default function Patch({patch}: {patch: string; files?: boolean}) {
  return (
    <pre className="mac-patch">
      {numberPatch(patch).map(({text, kind, number}, i) => (
        <span key={i} className={kind} data-line={number}>
          {text || ' '}
        </span>
      ))}
    </pre>
  );
}
