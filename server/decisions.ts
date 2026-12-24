import {triage} from './triage.js';
import {modules} from './modules.js';
import {git, readRecord, storeRecord, fingerprint, messages} from './continuity.js';
import type {Thread} from './jobs.js';
type Decision = {id: string; at: number; source: string; text: string; accepted: boolean};
export function timeline(t: Thread) {
  const req = triage.view().requests.find((r) => r.id === t.request?.id || r.thread === t.id);
  const feed = modules.allItems();
  const records = (req?.items || []).map((key) => {
    const item = feed.find((x) => x.key === key);
    return {
      source: req?.states?.[key] || 'Inbox',
      text: item?.text.slice(0, 600) || 'Source no longer available',
      id: fingerprint(key),
      missing: !item,
    };
  });
  const turns = messages(t)
    .filter((m) => m.role === 'user')
    .slice(-12)
    .map((m) => ({source: 'You', text: m.text.slice(0, 600), id: m.id, missing: false}));
  const held = (t.queue || [])
    .filter((q) => q.held)
    .map((q) => ({source: q.held || 'Pending', text: q.text.slice(0, 600), id: q.id, missing: false}));
  return [...records, ...turns, ...held];
}
export async function decisions(t: Thread, body: any) {
  const key = 'decisions:' + t.id;
  const history = readRecord<Decision[]>(key, []);
  const items = timeline(t);
  const version = () => fingerprint([history, items]);
  if (body.mode === 'save') {
    const source = items.find((m) => !m.missing && m.id === body.source);
    const text =
      source?.text ||
      String(body.text || '')
        .trim()
        .slice(0, 600);
    if (!text || (body.source && !source)) throw Error('Select an available source or add a decision.');
    if (body.version !== version()) throw Error('Decisions changed. Refresh first.');
    history.push({
      text,
      accepted: body.accept === true,
      id: source?.id || fingerprint(text),
      source: source?.source || 'Owner note',
      at: Date.now(),
    });
    storeRecord(key, history);
  }
  const active = history.filter((x) => x.accepted).at(-1);
  const visible = (d: Decision) => d.source === 'Owner note' || items.some((x) => !x.missing && x.id === d.id && x.text === d.text);
  const approved = active && visible(active) ? active.text : '';
  const diff = await git(t.cwd, 'diff', '--no-ext-diff', '--no-textconv', '-U0', 'HEAD', '--', '.').catch(() => null);
  const terms =
    approved
      .toLowerCase()
      .match(/[a-z]{4,}/g)
      ?.filter((w) => !['should', 'keep', 'leave', 'with', 'from', 'this', 'that', 'before', 'unchanged'].includes(w)) || [];
  const changes: {file: string; location: string; line: string}[] = [];
  let file = '',
    location = '';
  for (const line of (diff || '').split('\n')) {
    if (line.startsWith('+++ ')) file = line.slice(4).replace(/^b\//, '');
    else if (line.startsWith('@@')) location = line.split('@@')[1]?.trim() || '';
    else if (file && /^[+-]/.test(line) && terms.some((word) => line.toLowerCase().includes(word)) && changes.length < 20)
      changes.push({file, location, line: line.slice(0, 240)});
  }
  return {
    items,
    history: history.map((x) => (visible(x) ? x : {...x, text: 'Source no longer available'})),
    version: version(),
    approved,
    changes,
    diffAvailable: diff !== null,
  };
}
