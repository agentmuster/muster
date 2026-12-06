import importlib.util
import json
import pathlib
import sys
import tempfile
import unittest

ENGINE = pathlib.Path(__file__).parents[1] / 'engine'
sys.path.insert(0, str(ENGINE))
spec = importlib.util.spec_from_file_location('toolsmith', ENGINE / 'toolsmith.py')
ts = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ts)

DEPLOY = ['npm run build', 'acme-deploy.sh staging', 'curl https://staging.acme.test/health']


def pi_session(name, commands, start=1_000_000, fail=()):
    rows = [{'type': 'session', 'id': name, 'cwd': '/work/acme'},
            {'type': 'message', 'id': 'u', 'message': {'role': 'user', 'timestamp': start, 'content': [{'type': 'text', 'text': 'Deploy Acme to staging'}]}}]
    for i, command in enumerate(commands):
        at = start + (i + 1) * 10_000
        rows.append({'type': 'message', 'id': f'a{i}', 'message': {
            'role': 'assistant', 'timestamp': at,
            'usage': {'input': 100, 'output': 50, 'cacheRead': 5000, 'cacheWrite': 0, 'totalTokens': 5150},
            'content': [{'type': 'toolCall', 'id': f'c{i}', 'name': 'bash', 'arguments': {'command': command}}]}})
        rows.append({'type': 'message', 'id': f'r{i}', 'message': {
            'role': 'toolResult', 'toolCallId': f'c{i}', 'toolName': 'bash', 'isError': i in fail, 'timestamp': at + 1000,
            'content': [{'type': 'text', 'text': 'ok'}]}})
    return rows


def claude_session(name, commands, start='2026-11-24T10:00:00Z'):
    rows = [{'type': 'user', 'sessionId': name, 'cwd': '/work/acme', 'timestamp': start, 'message': {'role': 'user', 'content': 'Ship the Acme deploy'}}]
    for i, command in enumerate(commands):
        at = f'2026-11-24T10:{i + 1:02d}:00Z'
        usage = {'input_tokens': 10, 'output_tokens': 40, 'cache_creation_input_tokens': 200, 'cache_read_input_tokens': 9000}
        rows.append({'type': 'assistant', 'timestamp': at, 'message': {'id': f'm{i}', 'role': 'assistant', 'usage': usage,
                     'content': [{'type': 'tool_use', 'id': f't{i}', 'name': 'Bash', 'input': {'command': command}}]}})
        rows.append({'type': 'user', 'timestamp': at, 'message': {'role': 'user', 'content': [
            {'type': 'tool_result', 'tool_use_id': f't{i}', 'content': [{'type': 'text', 'text': 'done'}]}]}})
    return rows


def codex_session(name, commands):
    rows = [{'type': 'session_meta', 'timestamp': '2026-11-25T09:00:00Z', 'payload': {'id': name, 'cwd': '/work/acme'}},
            {'type': 'event_msg', 'timestamp': '2026-11-25T09:00:01Z', 'payload': {'type': 'user_message', 'message': 'deploy acme'}}]
    for i, command in enumerate(commands):
        at = f'2026-11-25T09:{i + 1:02d}:00Z'
        rows.append({'type': 'response_item', 'timestamp': at, 'payload': {
            'type': 'function_call', 'name': 'exec_command', 'call_id': f'k{i}', 'arguments': json.dumps({'cmd': command})}})
        rows.append({'type': 'response_item', 'timestamp': at, 'payload': {'type': 'function_call_output', 'call_id': f'k{i}', 'output': 'Process exited with code 0'}})
        rows.append({'type': 'event_msg', 'timestamp': at, 'payload': {'type': 'token_count', 'info': {'last_token_usage': {'total_tokens': 4000, 'cached_input_tokens': 3500}}}})
    return rows


class SignatureTests(unittest.TestCase):
    def test_commands_reduce_to_what_they_run(self):
        sig = ts.command_signatures
        self.assertEqual(sig('cd ~/acme && npm run typecheck >/tmp/x 2>&1; echo $?'), [('cd', True), ('npm run typecheck', False), ('echo', True)])
        self.assertEqual(sig('(npm test 2>&1 | tail -3) && git -C ~/acme push origin HEAD'), [('npm test', False), ('git push', False)])
        self.assertEqual(sig('for i in $(seq 1 30); do lsof -ti tcp:1 && break; sleep 1; done\nnpm test')[-1], ('npm test', False))
        self.assertEqual(sig('ssh -o ConnectTimeout=5 db-box "cd ~/x && ./query.sh prod \\"select id\nfrom users\\""'), [('ssh db-box query.sh', False)])
        self.assertEqual(sig("browser eval 'const a = 1;\nreturn a'"), [('browser eval', False)])
        self.assertEqual(sig('env -i HOME=/x PORT=1 nohup /srv/node_modules/.bin/tsx /srv/server/index.ts >log 2>&1 &'), [('tsx index.ts', False)])
        self.assertEqual(sig("python3 - <<'PY'\nprint(1)\nPY\ngh pr create --title x"), [('python (inline)', True), ('gh pr create', False)])
        self.assertEqual(sig('git diff --stat'), [('git diff', True)])

    def test_tools_are_named_by_what_they_do(self):
        self.assertEqual(ts.tool_signatures('mcp__custom-tools__browseros', {'action': 'read', 'tab': '1'})[0], [('browseros read', False)])
        self.assertEqual(ts.tool_signatures('Read', {'file_path': '/x'})[0], [('read', True)])
        self.assertEqual(ts.tool_signatures('subagent', {'agent': 'x'})[0], [('subagent', True)])
        self.assertEqual(ts.tool_signatures('exec_command', json.dumps({'cmd': ['bash', '-lc', 'npm test']}))[0], [('npm test', False)])


class ReportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.temp.name)
        self.roots = [('pi', self.root / 'pi'), ('claude', self.root / 'claude'), ('codex', self.root / 'codex')]

    def tearDown(self):
        self.temp.cleanup()

    def write(self, engine, name, rows):
        path = self.root / engine / f'{name}.jsonl'
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(''.join(json.dumps(r) + '\n' for r in rows))
        return path

    def test_each_engine_yields_steps_with_tokens_and_failures(self):
        pi = ts.extract(self.write('pi', 'p1', pi_session('p1', ['ls', *DEPLOY], fail={2})), 'pi')
        self.assertEqual(pi['title'], 'Deploy Acme to staging')
        self.assertEqual([s[1] for s in pi['steps']], ['ls', 'npm run build', 'acme-deploy.sh', 'curl staging.acme.test'])
        self.assertEqual([s[3] for s in pi['steps']], [True, True, False, True])
        self.assertEqual(pi['steps'][1][4:6], [5150, 150])
        claude = ts.extract(self.write('claude', 'c1', claude_session('c1', DEPLOY)), 'claude')
        self.assertEqual(claude['steps'][0][4:6], [9250, 250])
        codex = ts.extract(self.write('codex', 'x1', codex_session('x1', DEPLOY)), 'codex')
        self.assertEqual([s[1] for s in codex['steps']], ['npm run build', 'acme-deploy.sh', 'curl staging.acme.test'])
        self.assertEqual(codex['steps'][0][4:6], [4000, 500])

    def test_work_repeated_in_three_sessions_is_a_pattern_with_its_cost(self):
        self.write('pi', 'p1', pi_session('p1', ['ls', DEPLOY[0], 'cat log', DEPLOY[1], DEPLOY[2]]))
        self.write('claude', 'c1', claude_session('c1', DEPLOY))
        self.write('codex', 'x1', codex_session('x1', ['git status', *DEPLOY]))
        self.write('pi', 'p2', pi_session('p2', ['npm run build', 'npm test'], start=9_000_000))
        result = ts.report(data=self.root / 'data', roots=self.roots, days=36500)
        self.assertEqual(result['sessions'], 4)
        top = result['patterns'][0]
        self.assertEqual(top['signature'], ['npm run build', 'acme-deploy.sh', 'curl staging.acme.test'])
        self.assertEqual(top['sessions'], 3)
        # Its parts are not listed again, and work seen in fewer sessions is not a pattern.
        self.assertEqual(len(result['patterns']), 1)
        # The Pi run counts the look at the log in between: four steps.
        self.assertEqual(sorted(e['steps'] for e in top['examples']), [3, 3, 4])
        self.assertIn('acme-deploy.sh staging', top['examples'][0]['commands'][1])
        self.assertTrue((self.root / 'data/toolsmith/report.json').exists())
        self.assertIn('npm run build` → `acme-deploy.sh', ts.markdown(result))

    def test_forks_count_once_and_idle_time_is_capped(self):
        rows = pi_session('p1', DEPLOY)
        self.write('pi', 'p1', rows)
        self.write('pi', 'p1-fork', rows)
        self.write('pi', 'p1-fork2', rows)
        sessions = ts.load_sessions(self.root / 'data', self.roots, days=36500)
        self.assertEqual(sum(len(s['steps']) for s in sessions), 3)
        self.assertEqual(ts.mine(sessions), [])
        self.assertEqual(ts.active_ms([[0], [10_000], [3_600_000]]), 10_000 + ts.IDLE_MS)


if __name__ == '__main__':
    unittest.main()
