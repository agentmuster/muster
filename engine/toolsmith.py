"""Toolsmith's report: work agents repeat across sessions.

Reads the tool calls of Pi, Claude Code and Codex sessions, reduces each to a signature (`git push`, `ssh db-box
query.sh`, `teams_search`), and finds runs of signatures that recur in several sessions. Each pattern comes with what
it cost every time: agent steps, tokens and minutes. Exploration (ls, cat, grep, reading and editing files) is not a
pattern on its own, but it counts toward the cost of the pattern it happens inside.

Nothing here writes or runs commands; the report only shows where a command would pay off.
"""
import argparse
import datetime
import hashlib
import json
import os
import pathlib
import re
import shlex
import sys
import time

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import indexer  # noqa: E402

CACHE_VERSION = 3
MIN_SESSIONS = 3
MAX_LENGTH = 6
EXAMPLE_LIMIT = 200
IDLE_MS = 120_000

# Programs agents use to look around and change files. They are part of most work, so a pattern needs other steps.
GENERIC = set(
    'ls cat head tail grep rg egrep sed awk find fd echo printf sleep wc pwd cd which true false test [ export '
    'mkdir rm cp mv touch chmod date jq sort uniq cut tr xargs tee diff stat file basename dirname realpath '
    'read write edit multiedit apply_patch glob grep_files list_dir view_image todowrite todo_write update_plan '
    'seq yes set unset source . exit kill pkill pgrep lsof ps open du df env nl column less more time'.split()
)
# Commands that only look: reading history and state is part of most work.
LOOKING = set(
    'git status|git diff|git log|git show|git grep|git blame|git branch|git rev-parse|git remote|git ls-files|'
    'git fetch|git stash|git config|npm ls|npm view|gh pr view|gh api|brew list|python (inline)|node (inline)|'
    'tsx (inline)|bash (inline)|sh (inline)|osascript (inline)|curl'.split('|')
)
# Agent plumbing: delegating, waiting and searching for tools are not the work itself.
PLUMBING = {
    'ask_user_question', 'askuserquestion', 'todowrite', 'complete_task', 'update_task_status', 'propose_task_list',
    'mempalace_diary_write', 'mempalace_add_drawer', 'share_file', 'subagent', 'subagent_wait', 'workflow',
    'workflow_control', 'intercom', 'subagent_supervisor', 'mcp', 'toolsearch', 'tool_search', 'task', 'agent',
    'exitplanmode', 'enterplanmode', 'web_search', 'websearch', 'webfetch', 'skill', 'run',
}
# Programs whose first word or two name what they do: `git push`, `npm run build`, `gh pr create`.
SUBCOMMANDS = {
    'git': 1, 'npm': 2, 'pnpm': 2, 'yarn': 2, 'npx': 2, 'gh': 2, 'docker': 2, 'kubectl': 2, 'aws': 2, 'gcloud': 2,
    'az': 2, 'terraform': 1, 'brew': 1, 'pip': 1, 'pip3': 1, 'uv': 2, 'cargo': 1, 'go': 1, 'make': 1, 'composio': 2,
    'pi': 1, 'claude': 1, 'codex': 1, 'launchctl': 1, 'systemctl': 1, 'heroku': 2, 'vercel': 1,
    'fly': 1, 'wrangler': 2, 'cmux': 2, 'gitleaks': 1, 'psql': 0, 'redis-cli': 0, 'tsx': 1, 'node': 1,
}
INTERPRETERS = {'python', 'python3', 'node', 'bash', 'sh', 'zsh', 'tsx', 'deno', 'bun', 'ruby', 'perl', 'osascript'}
WRAPPERS = {'sudo', 'nohup', 'time', 'exec', 'command', 'caffeinate'}
WORD = re.compile(r'^[a-z][a-z0-9_.:-]*$')
SEPARATORS = set(';&|()\n')
# Shell keywords start a part without being its program: `do lsof …` runs lsof; a `for` line runs nothing.
KEYWORDS = {'then', 'do', 'else', 'elif', '{', '}', '!', 'if', 'while', 'until'}
SKIP_PARTS = {'for', 'done', 'fi', 'esac', 'case', 'break', 'continue', 'function', 'return', 'local', 'declare', 'trap', 'wait', 'shift'}
REDIRECT = re.compile(r'\d*>&\d*-?|&>>?')
HEREDOC = re.compile(r"<<-?\s*['\"]?(\w+)['\"]?[^\n]*\n[\s\S]*?\n\s*\1\b")


def _parts(command):
    """A shell command as lists of words, one per simple command; quoted text stays one word."""
    lexer = shlex.shlex(command, posix=True, punctuation_chars=';&|()\n')
    lexer.whitespace = ' \t\r'
    lexer.whitespace_split = True
    lexer.commenters = '#'
    parts, words, piped = [], [], False
    try:
        for token in lexer:
            if token and set(token) <= SEPARATORS:
                if words and not piped:
                    parts.append(words)
                words = []
                # After a pipe the next command only filters the output.
                piped = token == '|'
                continue
            words.append(token)
    except ValueError:
        return [line.split() for line in command.split('\n') if line.strip()]
    if words and not piped:
        parts.append(words)
    return parts


def _program(words):
    """Drops environment assignments and wrappers in front of the program."""
    while words:
        head = words[0]
        if re.match(r'^[A-Za-z_][A-Za-z0-9_]*=', head):
            words = words[1:]
        elif head == 'env':
            words = [w for w in words[1:] if not w.startswith('-')]
        elif head in WRAPPERS or head in KEYWORDS or head == 'timeout' or re.match(r'^-', head):
            words = words[2:] if head == 'timeout' else words[1:]
        else:
            break
    return words


def command_signatures(command):
    """The signatures of a shell command, one per command in it; pipes keep only their first command."""
    command = REDIRECT.sub(' ', HEREDOC.sub(' ', command))
    out = []
    for words in _parts(command):
        words = _program(words)
        if not words or words[0] in SKIP_PARTS or words[0].startswith(('$', '`', '"', "'")) or words[0] in ('[[', ']]', '}', '{'):
            continue
        name = os.path.basename(words[0]).lower()
        if not re.match(r'^[a-z0-9][\w.+-]*$', name):
            continue
        rest = words[1:]
        if name in INTERPRETERS or name.startswith('python'):
            if name.startswith('python'):
                name = 'python'
            flags = [w for w in rest if w.startswith('-')]
            script = next((w for w in rest if not w.startswith('-')), '')
            if '-c' in flags or '-e' in flags or script in ('', '-'):
                out.append((name + ' (inline)', True))
            elif name == 'python' and '-m' in flags:
                out.append(('python -m ' + script.split('.')[0], False))
            else:
                out.append((name + ' ' + os.path.basename(script), False))
            continue
        if name == 'ssh':
            index, target = 0, ''
            while index < len(rest):
                word = rest[index]
                if word.startswith('-'):
                    # Options that take a value: -o Option, -i key, -p port and so on.
                    index += 2 if word in ('-o', '-i', '-p', '-l', '-L', '-R', '-D', '-J', '-F', '-E', '-S', '-W', '-b', '-c', '-m') else 1
                    continue
                target = word
                break
            remote = rest[index + 1:] if target else []
            inner = command_signatures(' '.join(remote)) if remote else []
            inner = [sig for sig in inner if not sig[1]] or inner
            host = re.sub(r'^[^@]+@', '', target)
            if not re.match(r'^[A-Za-z][\w.-]*$', host) or re.match(r'^\d', host):
                host = '<host>'
            out.append(('ssh ' + host + (' ' + inner[0][0] if inner else ''), False))
            continue
        if name in ('curl', 'wget', 'http'):
            url = next((w for w in rest if re.match(r'^https?://', w)), '')
            host = re.sub(r'^https?://([^/:]+).*$', r'\1', url) if url else ''
            if re.match(r'^(127\.0\.0\.1|localhost)$', host):
                host = 'localhost'
            out.append((name + (' ' + host if host else ''), not host))
            continue
        if name.endswith(('.sh', '.py', '.mjs', '.js', '.ts')) or '/' in words[0]:
            out.append((os.path.basename(words[0]), False))
            continue
        depth = SUBCOMMANDS.get(name, 1)
        subs = []
        for word in rest:
            if len(subs) >= depth:
                break
            if word.startswith('-'):
                if name == 'git' and word == '-C':
                    continue
                if subs or name not in ('git',):
                    break
                continue
            if not WORD.match(word) or len(word) > 30:
                if name == 'git' and not subs:
                    continue
                break
            subs.append(word)
        signature = ' '.join([name] + subs)
        out.append((signature, name in GENERIC or signature in LOOKING))
    return out


def tool_signatures(name, args):
    """Signatures of one tool call: shell commands are split up, other tools are named by what they do."""
    name = str(name or 'tool')
    short = re.sub(r'^mcp__[\w-]+?__', '', name)
    short = re.sub(r'^mcp__', '', short)
    lower = short.lower()
    if not isinstance(args, dict):
        try:
            args = json.loads(args) if isinstance(args, str) and args.strip().startswith('{') else {'input': args}
        except ValueError:
            args = {'input': args}
    if lower in ('bash', 'shell', 'exec_command', 'local_shell', 'run_shell_command', 'terminal'):
        command = args.get('command') or args.get('cmd') or args.get('input') or ''
        if isinstance(command, list):
            command = ' '.join(command[2:]) if command[:2] in (['bash', '-lc'], ['bash', '-c'], ['zsh', '-lc']) else ' '.join(map(str, command))
        signatures = command_signatures(str(command))
        return signatures or [('bash', True)], str(command)
    action = args.get('action') or args.get('tool') or args.get('operation')
    if lower in GENERIC or lower in ('read', 'write', 'edit', 'apply_patch', 'glob', 'grep', 'ls', 'find'):
        return [(lower, True)], json.dumps(args)[:EXAMPLE_LIMIT]
    label = lower + (' ' + str(action) if isinstance(action, str) and WORD.match(action) else '')
    return [(label, lower in PLUMBING)], json.dumps(args)[:EXAMPLE_LIMIT]


def _ms(value):
    if isinstance(value, (int, float)):
        return int(value if value > 1e11 else value * 1000)
    if isinstance(value, str):
        try:
            return int(datetime.datetime.fromisoformat(value.replace('Z', '+00:00')).timestamp() * 1000)
        except ValueError:
            return 0
    return 0


def _failed(text):
    tail = text[-600:]
    return bool(re.search(r'Command exited with code [1-9]|Exit code [1-9]|exit status [1-9]|command not found|'
                          r'Traceback \(most recent|No such file or directory', tail))


def extract(path, engine):
    """A session's steps in order: [time ms, signature, generic, ok, tokens, new tokens, example] plus its title."""
    calls = {}
    order = []
    title = ''
    cwd = ''
    mirror = engine == 'claude' and path.stem in indexer.bridge_sessions()
    turn_usage = {}
    codex_pending = []

    def add_call(call_id, name, args, at, turn):
        signatures, example = tool_signatures(name, args)
        example = indexer.redact(re.sub(r'\s+', ' ', example).strip())[:EXAMPLE_LIMIT]
        for index, (signature, generic) in enumerate(signatures):
            step = {'at': at, 'sig': signature, 'generic': generic, 'ok': True, 'turn': turn, 'example': example if index == 0 else ''}
            order.append(step)
            calls.setdefault(call_id, []).append(step)

    for _line, d in indexer.records(path):
        kind = d.get('type')
        if engine == 'pi':
            if kind == 'session':
                cwd = str(d.get('cwd') or '')
            if kind != 'message':
                continue
            m = d.get('message') or {}
            role = m.get('role')
            content = m.get('content')
            at = _ms(m.get('timestamp') or d.get('timestamp'))
            if role == 'user' and not title:
                title = indexer.clean_user_text(indexer.text_content(content))
            elif role == 'assistant' and isinstance(content, list):
                usage = m.get('usage') or {}
                turn = d.get('id') or str(at)
                total = int(usage.get('totalTokens') or 0) or sum(int(usage.get(k) or 0) for k in ('input', 'output', 'cacheRead', 'cacheWrite'))
                turn_usage[turn] = (total, int(usage.get('input') or 0) + int(usage.get('output') or 0) + int(usage.get('cacheWrite') or 0))
                for block in content:
                    if isinstance(block, dict) and block.get('type') == 'toolCall':
                        add_call(block.get('id'), block.get('name'), block.get('arguments') or {}, at, turn)
            elif role == 'toolResult':
                text = indexer.text_content(content)
                if m.get('isError') or _failed(text):
                    for step in calls.get(m.get('toolCallId'), []):
                        step['ok'] = False
        elif engine == 'claude':
            if d.get('cwd'):
                cwd = str(d['cwd'])
            m = d.get('message') or {}
            content = m.get('content')
            at = _ms(d.get('timestamp'))
            if kind == 'user':
                if isinstance(content, str) or (isinstance(content, list) and not any(isinstance(b, dict) and b.get('type') == 'tool_result' for b in content)):
                    if not title:
                        title = indexer.clean_user_text(indexer.text_content(content))
                    continue
                for block in content:
                    if isinstance(block, dict) and block.get('type') == 'tool_result':
                        text = indexer.text_content(block.get('content')) if isinstance(block.get('content'), list) else str(block.get('content') or '')
                        if block.get('is_error') or _failed(text):
                            for step in calls.get(block.get('tool_use_id'), []):
                                step['ok'] = False
            elif kind == 'assistant' and isinstance(content, list):
                usage = m.get('usage') or {}
                turn = m.get('id') or d.get('requestId') or str(at)
                fresh = int(usage.get('input_tokens') or 0) + int(usage.get('output_tokens') or 0) + int(usage.get('cache_creation_input_tokens') or 0)
                # One response is written as several records; the last one carries the full usage.
                turn_usage[turn] = (fresh + int(usage.get('cache_read_input_tokens') or 0), fresh)
                for block in content:
                    if isinstance(block, dict) and block.get('type') == 'tool_use':
                        if str(block.get('name', '')).startswith(indexer.BRIDGE_TOOL_PREFIX):
                            mirror = True
                        add_call(block.get('id'), block.get('name'), block.get('input') or {}, at, turn)
        else:
            p = d.get('payload') or {}
            at = _ms(d.get('timestamp'))
            ptype = p.get('type')
            if kind == 'session_meta':
                cwd = str(p.get('cwd') or '')
            elif kind == 'event_msg' and ptype == 'user_message' and not title:
                title = indexer.clean_user_text(str(p.get('message') or ''))
            elif kind == 'response_item' and ptype in ('function_call', 'custom_tool_call', 'local_shell_call'):
                turn = 'pending'
                args = p.get('arguments') if ptype == 'function_call' else (p.get('input') or p.get('action') or {})
                add_call(p.get('call_id') or p.get('id'), p.get('name') or ('shell' if ptype == 'local_shell_call' else 'tool'), args, at, turn)
                codex_pending.extend(calls.get(p.get('call_id') or p.get('id'), []))
            elif kind == 'response_item' and ptype in ('function_call_output', 'custom_tool_call_output'):
                output = p.get('output')
                text = output if isinstance(output, str) else indexer.text_content(output)
                if _failed(text) or re.search(r'"exit_code":\s*[1-9]|Process exited with code [1-9]', text[:400]):
                    for step in calls.get(p.get('call_id'), []):
                        step['ok'] = False
            elif kind == 'event_msg' and ptype == 'token_count':
                last = ((p.get('info') or {}).get('last_token_usage')) or {}
                total = int(last.get('total_tokens') or 0)
                fresh = total - int(last.get('cached_input_tokens') or 0)
                turn = 'codex-%d' % len(turn_usage)
                turn_usage[turn] = (total, fresh)
                for step in codex_pending:
                    step['turn'] = turn
                codex_pending = []

    # A turn's tokens are shared by the calls it made.
    per_turn = {}
    for step in order:
        per_turn[step['turn']] = per_turn.get(step['turn'], 0) + 1
    steps = []
    for step in order:
        total, fresh = turn_usage.get(step['turn'], (0, 0))
        share = per_turn[step['turn']]
        steps.append([step['at'], step['sig'], step['generic'], step['ok'], total // share, fresh // share, step['example']])
    title = indexer.redact(indexer.pasted_title(title))[:120]
    return {'title': title, 'cwd': indexer.redact(cwd), 'mirror': mirror, 'steps': steps}


def session_files(roots=indexer.ROOTS, since=0.0):
    for engine, root in roots:
        if not root.exists() or root.is_symlink():
            continue
        for path in root.rglob('*.jsonl'):
            if path.is_symlink() or (roots is indexer.ROOTS and not indexer.project_allowed(path, engine, indexer.PROJECTS)):
                continue
            try:
                st = path.stat()
            except OSError:
                continue
            if st.st_mtime >= since:
                yield engine, path, st


def load_sessions(data=indexer.DATA, roots=indexer.ROOTS, days=90, progress=None):
    """Steps of every session touched in the last `days`, parsed once per file version and cached."""
    folder = pathlib.Path(data) / 'toolsmith'
    folder.mkdir(parents=True, exist_ok=True)
    cache_file = folder / 'steps.json'
    try:
        cache = json.loads(cache_file.read_text())
        if cache.get('version') != CACHE_VERSION:
            cache = {}
    except (OSError, ValueError):
        cache = {}
    entries = cache.get('files', {})
    since = time.time() - days * 86400
    files = list(session_files(roots, since))
    sessions = []
    keep = {}
    changed = False
    for number, (engine, path, st) in enumerate(files):
        key = str(path)
        stamp = [st.st_mtime, st.st_size]
        entry = entries.get(key)
        if not entry or entry.get('stamp') != stamp:
            try:
                entry = {'stamp': stamp, 'engine': engine, **extract(path, engine)}
            except OSError:
                continue
            changed = True
            if progress:
                progress(number + 1, len(files))
        keep[key] = entry
        if not entry.get('mirror') and entry['steps']:
            sessions.append({'id': path.stem, 'path': key, **entry})
    sessions = unique_steps(sessions)
    if changed or len(keep) != len(entries):
        tmp = cache_file.with_suffix('.tmp')
        tmp.write_text(json.dumps({'version': CACHE_VERSION, 'files': keep}))
        os.chmod(tmp, 0o600)
        tmp.replace(cache_file)
    return sessions


def unique_steps(sessions):
    """Forked and resumed sessions copy their parent's history; each step counts once, in the session it ran in."""
    seen = set()
    out = []
    for session in sorted(sessions, key=lambda s: (s['steps'][0][0], s['path'])):
        steps = []
        for step in session['steps']:
            key = (step[0], step[1], step[6][:80])
            if step[0] and key in seen:
                continue
            seen.add(key)
            steps.append(step)
        if steps:
            out.append({**session, 'steps': steps})
    return out


def active_ms(span):
    """Time spent on a run of steps; a long gap is the session sitting idle, so it counts as two minutes at most."""
    return sum(min(max(0, later[0] - earlier[0]), IDLE_MS) for earlier, later in zip(span, span[1:]))


def _specific(steps):
    """Indexes of the steps that do work, with repeats of the same step in a row collapsed into the first."""
    out = []
    for index, step in enumerate(steps):
        if step[2]:
            continue
        if out and steps[out[-1]][1] == step[1]:
            continue
        out.append(index)
    return out


def mine(sessions, min_sessions=MIN_SESSIONS, max_length=MAX_LENGTH, limit=25):
    """Runs of two or more work steps that recur in at least `min_sessions` sessions, costliest first."""
    def grams(sigs):
        for length in range(2, max_length + 1):
            for start in range(0, len(sigs) - length + 1):
                gram = tuple(sigs[start:start + length])
                if len(set(gram)) >= 2:
                    yield start, length, gram

    # First count sessions per run, then collect the details of the common ones only.
    counts = {}
    works = []
    for session in sessions:
        work = _specific(session['steps'])
        sigs = [session['steps'][i][1] for i in work]
        works.append((work, sigs))
        for gram in {gram for _s, _l, gram in grams(sigs)}:
            counts[gram] = counts.get(gram, 0) + 1
    found = {}
    for number, session in enumerate(sessions):
        steps = session['steps']
        work, sigs = works[number]
        seen_here = set()
        for start, length, gram in grams(sigs):
            if counts[gram] < min_sessions:
                continue
            first, last = work[start], work[start + length - 1]
            # The run's cost: every step from its first work step to its last, exploration included.
            span = steps[first:last + 1]
            occurrence = {
                'session': number,
                'steps': len(span),
                'tokens': sum(s[4] for s in span),
                'fresh': sum(s[5] for s in span),
                'ms': active_ms(span),
                'failed': sum(1 for s in span if not s[3]),
                'examples': [s[6] for s in span if not s[2] and s[6]][:length],
                'at': span[0][0],
            }
            bucket = found.setdefault(gram, {'sessions': set(), 'occurrences': []})
            # Count a pattern once per session (its first run there) so one long session can't make it common.
            if gram in seen_here:
                last = bucket['occurrences'][-1]
                last['repeats'] = last.get('repeats', 1) + 1
                last['all_tokens'] = last.get('all_tokens', last['tokens']) + occurrence['tokens']
                last['all_fresh'] = last.get('all_fresh', last['fresh']) + occurrence['fresh']
                continue
            seen_here.add(gram)
            bucket['sessions'].add(number)
            bucket['occurrences'].append(occurrence)
    common = {gram: value for gram, value in found.items() if len(value['sessions']) >= min_sessions}
    # Keep the longest form: a pattern inside a longer one seen in nearly as many sessions adds nothing.
    kept = {}
    for gram, value in common.items():
        count = len(value['sessions'])
        covered = any(
            len(other) > len(gram) and _contains(other, gram) and len(common[other]['sessions']) >= 0.8 * count
            for other in common
        )
        if not covered:
            kept[gram] = value
    patterns = []
    for gram, value in kept.items():
        occ = value['occurrences']
        n = len(occ)
        mid = lambda key: sorted(o[key] for o in occ)[n // 2]
        patterns.append({
            'signature': list(gram),
            'sessions': len(value['sessions']),
            'runs': sum(o.get('repeats', 1) for o in occ),
            'median_steps': mid('steps'),
            'median_tokens': mid('tokens'),
            'median_fresh': mid('fresh'),
            'median_minutes': round(mid('ms') / 60000, 1),
            'total_tokens': sum(o.get('all_tokens', o['tokens']) for o in occ),
            'total_fresh': sum(o.get('all_fresh', o['fresh']) for o in occ),
            '_sessions': sorted(value['sessions']),
            'failed_steps': sum(o['failed'] for o in occ),
            'last': max(o['at'] for o in occ),
            'where': sorted({sessions[o['session']]['cwd'] for o in occ if sessions[o['session']]['cwd']})[:4],
            'examples': [
                {'title': sessions[o['session']]['title'], 'engine': sessions[o['session']]['engine'],
                 'id': sessions[o['session']]['id'], 'at': o['at'], 'steps': o['steps'], 'commands': o['examples']}
                for o in sorted(occ, key=lambda o: -o['at'])[:3]
            ],
        })
    patterns.sort(key=lambda p: (-p['total_fresh'], -p['sessions']))
    # Windows of one longer chain share their sessions and most steps; show the chain once, by its costliest window.
    chosen = []
    for pattern in patterns:
        mine_ = set(pattern['_sessions'])
        if any(
            len(mine_ & set(other['_sessions'])) >= 0.8 * min(len(mine_), len(other['_sessions']))
            and len(set(pattern['signature']) & set(other['signature'])) >= 0.5 * min(len(set(pattern['signature'])), len(set(other['signature'])))
            for other in chosen
        ):
            continue
        chosen.append(pattern)
        if len(chosen) >= limit:
            break
    for pattern in chosen:
        del pattern['_sessions']
    return chosen


def _contains(longer, shorter):
    n = len(shorter)
    return any(longer[i:i + n] == shorter for i in range(len(longer) - n + 1))


def report(data=indexer.DATA, roots=indexer.ROOTS, days=90, progress=None, **options):
    sessions = load_sessions(data, roots, days, progress)
    patterns = mine(sessions, **options)
    steps = sum(len(s['steps']) for s in sessions)
    result = {
        'generated': int(time.time() * 1000),
        'days': days,
        'sessions': len(sessions),
        'steps': steps,
        'tokens': sum(step[4] for s in sessions for step in s['steps']),
        'fresh': sum(step[5] for s in sessions for step in s['steps']),
        'patterns': patterns,
    }
    out = pathlib.Path(data) / 'toolsmith' / 'report.json'
    out.write_text(json.dumps(result))
    os.chmod(out, 0o600)
    return result


def _tokens(n):
    return f'{n / 1e6:.1f}M' if n >= 1e6 else f'{n / 1e3:.0f}k' if n >= 1e3 else str(n)


def markdown(result):
    lines = [
        f"# Repeated work in the last {result['days']} days",
        '',
        f"{result['sessions']} sessions and {result['steps']} tool calls. A pattern is two or more work steps in a row "
        f"that recur in at least {MIN_SESSIONS} sessions. Steps, tokens and minutes count everything from its first "
        'step to its last, including looking around in between. New tokens are the model input and output those '
        'steps added; processed tokens also count the cached conversation the model reread at each step.',
        '',
        '| # | Pattern | Sessions | Runs | Steps | New tokens | Minutes | New tokens, all runs | Processed, all runs |',
        '|---|---|---|---|---|---|---|---|---|',
    ]
    for number, p in enumerate(result['patterns'], 1):
        sig = ' → '.join(f'`{s}`' for s in p['signature'])
        lines.append(f"| {number} | {sig} | {p['sessions']} | {p['runs']} | {p['median_steps']} | {_tokens(p['median_fresh'])} | "
                     f"{p['median_minutes']} | {_tokens(p['total_fresh'])} | {_tokens(p['total_tokens'])} |")
    lines += ['', 'Steps, new tokens and minutes are medians per run.']
    for number, p in enumerate(result['patterns'], 1):
        lines += ['', f"## {number}. " + ' → '.join(p['signature']), '']
        if p['where']:
            lines.append('Folders: ' + ', '.join(f'`{w}`' for w in p['where']))
        if p['failed_steps']:
            lines.append(f"{p['failed_steps']} steps failed across its runs.")
        for example in p['examples']:
            when = datetime.datetime.fromtimestamp(example['at'] / 1000).strftime('%b %d') if example['at'] else ''
            lines.append(f"- {example['title'] or example['id']} ({example['engine']}, {when}, {example['steps']} steps)")
            for command in example['commands'][:4]:
                lines.append(f"    - `{command[:160].replace('`', '')}`")
    return '\n'.join(lines) + '\n'


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('command', choices=['report'])
    parser.add_argument('--days', type=int, default=90)
    parser.add_argument('--json', action='store_true', help='print the report as JSON instead of Markdown')
    args = parser.parse_args()
    progress = (lambda done, total: sys.stderr.write(f'\rReading sessions: {done}/{total}')) if sys.stderr.isatty() else None
    result = report(days=args.days, progress=progress)
    if progress:
        sys.stderr.write('\n')
    print(json.dumps(result) if args.json else markdown(result))


if __name__ == '__main__':
    main()
