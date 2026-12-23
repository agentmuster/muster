import {existsSync, mkdirSync, readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {writePrivate} from './account.js';
import {engines, type HistoryChoice, type SetupState} from '../shared/setup.js';

const initial = (): SetupState => ({version: 1, revision: 0, step: 'welcome', history: null, scope: 'pending'});

export function setupStore(data: string, validateFolder: (value: string) => string) {
  const file = path.join(data, 'setup.json');
  const save = (next: SetupState) => {
    writePrivate(file, JSON.stringify(next, null, 2));
    return next;
  };
  function read(): SetupState {
    if (!existsSync(file)) {
      // Merely visiting Search on older releases could create an empty SQLite file.
      const legacy = existsSync(path.join(data, 'index-status.json')) && existsSync(path.join(data, 'index.sqlite'));
      return save(
        legacy
          ? {...initial(), step: 'ready', history: {sources: [...engines], projects: []}, scope: 'legacy', migrated: true}
          : initial(),
      );
    }
    try {
      const value = JSON.parse(readFileSync(file, 'utf8'));
      if (
        value.version !== 1 ||
        !['welcome', 'install', 'sources', 'provider', 'processing', 'apps', 'tasks', 'ready'].includes(value.step) ||
        !Number.isSafeInteger(value.revision) ||
        !/^(pending|legacy|[a-f0-9-]{36})$/.test(value.scope) ||
        (value.history !== null &&
          (!Array.isArray(value.history.sources) ||
            !Array.isArray(value.history.projects) ||
            (value.history.since !== undefined && (!Number.isSafeInteger(value.history.since) || value.history.since < 0)) ||
            (value.history.aliases !== undefined &&
              (!value.history.aliases ||
                Array.isArray(value.history.aliases) ||
                typeof value.history.aliases !== 'object' ||
                Object.entries(value.history.aliases).some(
                  ([parent, child]) =>
                    typeof child !== 'string' || !value.history.projects.includes(child) || path.dirname(child) !== parent,
                ))) ||
            !value.history.sources.every((s: any) => engines.includes(s)) ||
            !value.history.projects.every((p: unknown) => typeof p === 'string' && path.isAbsolute(p))))
      )
        throw Error();
      return value;
    } catch {
      return {...initial(), error: 'Cannot read this setup version. History is paused. Restore setup.json or update Muster.'};
    }
  }
  const folder = (s: SetupState) => (s.scope === 'legacy' ? data : path.join(data, 'indexes', s.scope));
  function update(request: any, running: boolean) {
    const current = read();
    if (current.error) throw Error(current.error);
    if (request?.revision !== current.revision) throw Error('Setup changed in another window. Refresh to see the latest choices.');
    const next = {...current, revision: current.revision + 1};
    switch (request.action) {
      case 'begin':
        next.startFresh = request.startFresh === true && !current.history;
        next.step = 'install';
        break;
      case 'step':
        if (!['install', 'provider', 'sources'].includes(request.step)) throw Error('Invalid setup step.');
        next.step = request.step;
        break;
      case 'apps':
      case 'tasks':
        if (!current.history) throw Error('Choose history first.');
        next.step = request.action;
        break;
      case 'choose': {
        const {sources, projects} = request;
        if (
          !Array.isArray(sources) ||
          sources.some(s => !engines.includes(s)) ||
          !Array.isArray(projects) ||
          projects.length > 50 ||
          projects.some(p => typeof p !== 'string' || !path.isAbsolute(p))
        )
          throw Error('Choose supported history sources and available project folders.');
        const choice: HistoryChoice = {
          sources: engines.filter(s => sources.includes(s)),
          projects: [...new Set(projects.map(validateFolder))].sort(),
        };
        if (request.since !== undefined) {
          if (!Number.isSafeInteger(request.since) || request.since < 0 || request.since > Math.ceil(Date.now() / 1000))
            throw Error('Choose a valid start date.');
          if (request.since) choice.since = request.since;
        }
        if (request.aliases) {
          const aliases: Record<string, string> = {};
          for (const [from, to] of Object.entries(request.aliases)) {
            if (typeof to !== 'string' || !path.isAbsolute(from) || !path.isAbsolute(to)) throw Error('Invalid project mapping.');
            const parent = validateFolder(from),
              child = validateFolder(to);
            if (!choice.projects.includes(child) || path.dirname(child) !== parent)
              throw Error('Choose a repository inside this folder.');
            aliases[parent] = child;
          }
          if (Object.keys(aliases).length) choice.aliases = aliases;
        }
        if (JSON.stringify(choice) !== JSON.stringify(current.history)) {
          if (running) throw Error('An index is running. Wait for it to finish before changing sources.');
          // Never expose stale search, context or semantic results after removing a source.
          next.scope = randomUUID();
          mkdirSync(folder(next), {recursive: true, mode: 0o700});
        }
        delete next.startFresh;
        next.history = choice;
        next.step = choice.sources.length ? 'processing' : request.reviewApps === true ? 'apps' : 'tasks';
        next.analysis = {
          state: request.learn && choice.sources.length ? 'pending' : 'skipped',
          started: Date.now(),
          model: request.learn ? request.model : undefined,
        };
        next.migrated = false;
        break;
      }
      case 'finish':
        if (!current.history) throw Error('Choose history sources or continue without history.');
        next.step = 'ready';
        break;
      default:
        throw Error('Unknown setup action.');
    }
    return save(next);
  }
  function analysis(scope: string, patch: Partial<NonNullable<SetupState['analysis']>>) {
    const state = read();
    if (state.scope !== scope || !state.analysis) return;
    return save({...state, analysis: {...state.analysis, ...patch}});
  }
  return {read, update, folder, analysis};
}
