import {lessons} from './lessons.js';
import {scopeCovers} from './projects.js';
import {jobs, type Thread} from './jobs.js';
import {fingerprint, readRecord, storeRecord} from './continuity.js';
import type {SourceTurn} from '../shared/recovery.js';

type Draft = {text: string; version: string; id?: string};
type Patch = {id: string; before: Draft; after: Draft};
type Revision = {before: string; after: string; updated: number; patches: Patch[]};
const draft = (id: string) => readRecord<Draft | undefined>('handoff:' + id, undefined);
const inScope = (scope: string, t: Thread) => scopeCovers(scope, [t.cwd]);

// A historical checkpoint remains immutable. Never offer retired guidance as fresh input.
export function currentItems(t: Thread, items: SourceTurn[]) {
  const used = t.appliedLessons || [];
  if (!used.length) return items;
  const active = lessons.list().lessons;
  const removed = used.filter(
    (a) => !active.some((l) => l.id === a.id && l.rule === a.rule && l.status !== 'retired' && !l.reviewScope && inScope(l.scope, t)),
  );
  return items.filter((m) => !removed.some((a) => m.text.includes(a.rule)));
}
export async function memory(t: Thread, body: any): Promise<any> {
  const rules = lessons
    .list()
    .lessons.filter((l) => l.status !== 'retired' && !l.reviewScope && inScope(l.scope, t))
    .map(({id, rule, scope, scopeName, updated}) => ({id, rule, scope, scopeName, updated}));
  const item = rules.find((l) => l.id === body.id) ?? (!body.id ? rules[0] : undefined);
  if (!item) {
    if (body.mode) throw Error('Guidance no longer active. Refresh.');
    return {rules};
  }
  const key = 'correction:' + item.id;
  const undo = readRecord<Revision | undefined>(key, undefined);
  const related = Array.from(jobs.threads.values()).filter((s) => inScope(item.scope, s));
  const updates = new Map<string, Draft>();
  const links = related.flatMap((s) => {
    const d = draft(s.id);
    const history = s.appliedLessons?.some((l) => l.id === item.id && l.rule === item.rule);
    const checkpoint = s.recovery?.items.some((i) => i.text.includes(item.rule));
    if (d?.text.includes(item.rule) && !d.id) updates.set(s.id, d);
    if (!history && !checkpoint && !d?.text.includes(item.rule)) return [];
    return [
      {id: s.id, title: s.title, history, checkpoint, editable: updates.has(s.id), opened: !!d?.id && d.text.includes(item.rule)},
    ];
  });
  const valid =
    undo &&
    undo.updated === item.updated &&
    undo.after === item.rule &&
    undo.patches.every((p) => related.some((r) => r.id === p.id) && fingerprint(draft(p.id) ?? null) === fingerprint(p.after));
  const version = fingerprint([item, links, [...updates], undo]);
  if (body.mode) {
    if (body.version !== version) throw Error('Guidance or drafts changed. Review the impact again.');
    if (body.mode === 'undo') {
      if (!undo || !valid) throw Error('A later edit must be reconciled manually.');
      lessons.update(item.id, {action: 'edit', rule: undo.before});
      for (const p of undo.patches) storeRecord('handoff:' + p.id, p.before);
      storeRecord(key, null);
    } else if (body.mode === 'change') {
      const next = String(body.rule || '')
        .trim()
        .replace(/\s+/g, ' ');
      if (!next || next.length > 300 || next === item.rule) throw Error('Enter a different rule of up to 300 characters.');
      const patches: Patch[] = [];
      for (const id of new Set<string>(body.selected || [])) {
        const before = updates.get(id);
        if (!before) throw Error('Recheck the selected drafts.');
        const after = {...before, text: before.text.replaceAll(item.rule, () => next)};
        if (after.text.length > 4000) throw Error('Edit the long handoff manually first.');
        patches.push({id, before, after});
      }
      const updated = lessons.update(item.id, {action: 'edit', rule: next})!.updated;
      storeRecord(key, {before: item.rule, after: next, updated, patches});
      for (const p of patches) storeRecord('handoff:' + p.id, p.after);
    } else throw Error('Unsupported edit.');
    return memory(t, {id: item.id});
  }
  return {rules, item, links, version, undo: !!valid, conflict: !!undo && !valid};
}
