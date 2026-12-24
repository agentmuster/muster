"""Read scoped work without caching excluded history or running historical commands."""
import json
import pathlib
import re
import sys
import time
import indexer
import toolsmith

def inspect(project):
    since = max(indexer.SINCE, int(time.time()) - 90 * 86400)
    sessions = []
    for engine, path, _ in toolsmith.session_files(indexer.ROOTS, since):
        if not indexer.project_allowed(path, engine, [project]):
            continue
        try:
            entry = toolsmith.extract(path, engine)
        except (ValueError, OSError, KeyError, TypeError):
            continue
        steps = [s for s in entry['steps'] if s[0] >= since * 1000]
        if steps and not entry['mirror']:
            sessions.append({**entry, 'steps': steps, 'id': path.stem, 'path': str(path),
                             'title': 'Run on ' + time.strftime('%d %b',time.localtime(steps[0][0]/1000)),
                             'engine': engine})
    sessions = toolsmith.unique_steps(sessions)
    pairs = {}
    for run in sessions:
        steps = run['steps']
        for a,b in zip(steps,steps[1:]):
            if a[3] or not b[3] or not a[6] or not b[6] or a[6] == b[6]:
                continue
            key = (a[6], b[6])
            if all(re.fullmatch(r'(?:npm|pnpm|yarn|bun) (?:run )?(?:test|build|lint|typecheck)(?::[\w-]+)?', x) for x in key):
                pairs.setdefault(a[6],{})[run['path']] = {'at': a[0], 'engine': run['engine'], 'failed':a[6], 'then':b[6]}
    return {'sessions':len(sessions), 'since':since, 'patterns':toolsmith.mine(sessions,limit=12),
            'candidates':[sorted(values.values(), key=lambda case: case['at'])[-20:] for values in pairs.values() if len(values)>=3][:10]}

if __name__=='__main__':
    print(json.dumps(inspect(pathlib.Path(sys.argv[1]).resolve())))
