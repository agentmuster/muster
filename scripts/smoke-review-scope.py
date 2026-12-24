"""Check the packaged Toolsmith report against old, copied and out-of-scope runs."""

import json
import os
from pathlib import Path
import subprocess
import tempfile
import time

release = Path(os.environ['MUSTER_TEST_RELEASE']).resolve()
python = release / 'python/bin/python3'
analyzer = release / 'service/engine/repeated.py'
now = int(time.time())


def trace(home, name, project, days, command='pnpm test'):
    file = home / '.pi/agent/sessions' / (name + '.jsonl')
    file.parent.mkdir(parents=True, exist_ok=True)
    lines = [{'type': 'session', 'id': name, 'cwd': str(project), 'version': 3}]
    for i, cmd in enumerate(['npm test', command]):
        timestamp = (now - 86400 * days) * 1000 + i * 2000
        call = {'type': 'toolCall', 'id': f'tool{i}', 'name': 'bash', 'arguments': {'command': cmd}}
        request = {'role': 'assistant', 'timestamp': timestamp, 'content': [call]}
        result = {
            'role': 'toolResult', 'timestamp': timestamp + 500, 'toolCallId': call['id'],
            'isError': i == 0, 'content': [{'type': 'text', 'text': 'ok' if i else 'failed'}],
        }
        lines.append({'type': 'message', 'id': f'm{i}', 'message': request})
        lines.append({'type': 'message', 'id': f'r{i}', 'message': result})
    file.write_text(''.join(json.dumps(line) + '\n' for line in lines))


with tempfile.TemporaryDirectory() as temp:
    home = Path(temp).resolve()
    data = home / 'data'
    repo = home / 'release'
    other = home / 'billing'
    for directory in [data, repo, other]:
        directory.mkdir()
    history = {'sources': ['pi'], 'projects': [str(repo)], 'since': now - 86400 * 7}
    setup = {'version': 1, 'scope': 'legacy', 'history': history}
    env = {'HOME': str(home), 'MUSTER_DATA_DIR': str(data), 'PATH': os.environ['PATH']}

    def scan(project):
        (data / 'setup.json').write_text(json.dumps(setup))
        return json.loads(subprocess.check_output([python, analyzer, str(project)], env=env, timeout=30))

    for day in [1, 2, 3]:
        trace(home, str(day), repo, day)
    trace(home, 'fork', repo, 1)
    trace(home, 'too-old', repo, 25, 'npm run build')
    trace(home, 'wrong', other, 4, 'npm run typecheck')
    result = scan(repo)
    assert result['sessions'] == 3
    assert len(result['candidates']) == 1 and len(result['candidates'][0]) == 3
    assert scan(other)['sessions'] == 0
    history['sources'] = ['codex']
    assert scan(repo)['sessions'] == 0
    history['sources'] = ['pi']
    history['since'] = now - 86400 * 2 - 200
    assert scan(repo)['candidates'] == []
    print('Passed Toolsmith history scope, duplicate detection and three-session threshold.')
