// In-memory data for the offline design walkthrough. No filesystem, credentials or network.
export function sampleFile(id) {
  return id === '0'
    ? `export function exportAccounts(accounts) {
  const rows = [];
  for (const a of accounts) {
    const region = a.region ?? a.billingRegion;
    if (!region) {
      throw missingRegion(a.id);
    }
    rows.push(toRow(a, region));
  }
  return rows;
}`
    : 'test("billing region fallback", run);';
}

export function createPreview() {
  let current = fixture();
  return {
    get threads() {
      return current.threads;
    },
    async respond(request) {
      if (new URL(request.url).pathname === '/api/demo' && request.method === 'POST') {
        const {action} = await request.json();
        if (action === 'reset') current = fixture();
        else if (action === 'pause' || action === 'resume') current.pause(action === 'pause');
        else return Response.json({error: 'Unknown scenario action'}, {status: 400});
        return Response.json({ok: true});
      }
      return current.respond(request);
    },
  };
}
function fixture() {
  let paused = false;
  const now = Date.now();
  const ago = (minutes) => now - minutes * 60000;
  const cwd = '/work/acme-api';
  const threads = [
    ['Recover missing accounts', 'acme-api', 0, 'Question'],
    ['Verify checkout redirect', 'storefront', 4, 'Browser sign-in'],
    ['Check webhook retries', 'billing', 7, 'Running tests'],
    ['Update the module SDK', 'muster', 12, 'Editing files'],
    ['Fix search ranking', 'muster', 60],
    ['Review pricing changes', 'billing', 120],
    ['Trace export timeouts', 'acme-api', 180],
  ].map(([title, name, minutes, label], i) => ({
    id: String(i + 1),
    title,
    cwd: '/work/' + name,
    updated: ago(minutes),
    projects: [{name, key: name}],
    attention: i < 2 ? {label, at: ago(minutes), kind: i === 1 ? 'browser' : 'question'} : undefined,
    run: {status: label ? 'running' : 'Completed', activity: label},
    context: [],
    sources: [],
    automatic: false,
    messages: [],
  }));
  const patch =
    '@@ -8,5 +8,9 @@ exportAccounts()\n for (const a of accounts) {\n-  if (!a.region) continue;\n-  rows.push(toRow(a, a.region));\n+  const region =\n+    a.region ?? a.billingRegion;\n+  if (!region) {\n+    throw missingRegion(a.id);\n+  }\n+  rows.push(toRow(a, region));\n }\n return rows;';
  Object.assign(threads[0], {
    contextUsage: {percent: 18},
    messages: [
      {id: 'user', role: 'user', content: 'The nightly export missed 64 accounts. Find the cause and prepare a fix.'},
      {
        id: 'pi',
        role: 'assistant',
        content:
          'The export skipped accounts without a region. All 64 accounts migrated last night have a billing region we can use. I added that fallback and reran the export locally.\n\n| Nightly export | Before | After |\n|---|---:|---:|\n| Accounts exported | 12,354 | **12,418** |\n| Missing accounts | 64 | **0** |\n\n✓ **12 tests passed** · 2.4s',
      },
    ],
    question: {
      id: 'q',
      method: 'select',
      title: 'Should I run the backfill on staging?',
      options: ['Run on staging', 'Hold off'],
      at: now,
    },
    files: ['src/export/accounts.ts', 'test/accounts.test.ts'].map((name, i) => ({
      id: String(i),
      name: name.split('/').pop(),
      path: cwd + '/' + name,
      kind: 'change',
      size: 398,
      added: now,
      via: 'pi',
      mtime: now,
      linesAdded: i ? 12 : 6,
      linesRemoved: i ? 1 : 2,
    })),
  });
  const result = structuredClone(threads[0]);
  const lessons = [];
  let learning = 'ask';
  const coach = {enabled: false, active: 'Simulated Pi', model: '', models: ['Simulated Pi']};
  const automations = [];
  const summary = () => ({
    lessons,
    learning,
    model: 'Simulated Pi',
    fresh: lessons.filter((l) => l.status === 'new').length,
    running: false,
  });
  const suggestion = 'Confirm before running a staging backfill. Review the missing-region test first.';
  const addLesson = (rule, owner = false) =>
    lessons.push({
      id: 'lesson-' + ++serial,
      rule,
      owner,
      scope: cwd,
      status: owner ? 'kept' : 'new',
      updated: Date.now(),
      why: 'The export fix was tested locally. Staging needs explicit approval.',
      how: 'Before an export backfill',
      evidence: [{session: 's0', engine: 'pi', title: result.title, quote: 'Hold off on staging', at: Math.floor(now / 1000)}],
    });
  function suggest() {
    if (!lessons.length) addLesson(suggestion);
    if (!automations.length)
      automations.push({
        id: 'review',
        name: 'Weekday export review',
        prompt: 'Summarize unfinished export work and missing accounts. Draft a report without changing staging.',
        enabled: false,
        cwd,
        trigger: {kind: 'daily', at: '09:00', weekdays: true},
        autonomy: 'prepare',
        maxRuns: 1,
      });
  }
  // A running sample that stays put until the owner stops it or sends a follow-up now.
  threads[2].queue = [{id: 'initial', text: 'Check the retry count for duplicate charges.', parts: [], created: ago(1)}];
  const uploads = new Map();
  let serial = 0;
  const deliver = (thread, item) => {
    thread.queue = thread.queue.filter((entry) => entry !== item);
    thread.messages.push({id: item.id, role: 'user', content: item.parts.length ? item.parts : item.text});
    if (thread.sources.length >= 2 && !thread.files) {
      thread.title = result.title;
      thread.files = structuredClone(result.files);
      thread.question = structuredClone(result.question);
      thread.run = structuredClone(result.run);
      thread.attention = structuredClone(result.attention);
      thread.messages.push({...result.messages[1], id: 'reply-' + item.id});
    } else {
      const learned = lessons.find((l) => l.status === 'kept');
      thread.messages.push({
        id: 'reply-' + item.id,
        role: 'assistant',
        content: learned
          ? 'Applying your reviewed lesson · ' + learned.rule + ' No staging action taken.'
          : /export|region|accounts/i.test(item.text)
            ? 'Without the mapping decision, I need the earlier migration context. Which region should be used?'
            : 'Preview only. No action was taken.',
      });
    }
  };
  const drain = (thread) => {
    if (thread.run?.status === 'running' || thread.queueHeld) return;
    for (const item of thread.queue || []) if (!item.held) deliver(thread, item);
  };
  const sources = ['Map billing regions for exports', 'Plan the region migration', 'Trace export timeouts', 'Regional checkout rules'].map(
    (title, i) => ({
      id: 's' + i,
      title,
      engine: ['codex', 'claude', 'pi', 'pi'][i],
      modified: ago([1440, 5760, 7200, 23040][i]) / 1000,
      cwd: i === 3 ? '/work/storefront' : cwd,
      path: '/example/' + i + '.jsonl',
      excerpt: i ? 'Review region handling in ' + title : 'What happens if a migrated account has no region when the export runs?',
      chunks: i
        ? [{role: 'user', text: 'Review region handling in ' + title, line: 1}]
        : [
            {role: 'user', text: 'What happens if a migrated account has no region when the export runs?', line: 7},
            {
              role: 'assistant',
              text: 'The export skips it. Billing still has a region for each of the 64 migrated accounts.',
              line: 8,
            },
            {role: 'assistant', text: 'src/export/accounts.ts\n9    if (!a.region) continue;', line: 9},
          ],
    }),
  );
  const items = [
    ['Dana Lee', 'Teams', 'Two customers got charged twice after checkout. Can you check the retry logs?', 10],
    ['Dana Lee', 'Teams', 'Please send me your findings by 2 PM. Hold off on code changes for now.', 8],
    ['Sam Ortiz', 'Outlook', 'Please check the changes to the API before we publish.', 24],
    ['Alex Park', 'Fathom', 'Capture the migration steps from today’s engineering sync.', 60],
  ].map(([author, source, text, minutes], i) => ({
    key: 'm' + i,
    author,
    source,
    text,
    time: new Date(ago(minutes)).toISOString(),
    place: i < 2 ? 'Payments' : '',
  }));
  const requests = ['Investigate duplicate charges', 'Review the release notes', 'Document the export flow'].map((title, i) => ({
    id: 'r' + i,
    title,
    people: [items[i + 1].author],
    items: i ? ['m' + (i + 1)] : ['m0', 'm1'],
    unread: true,
    status: 'open',
    latest: Date.parse(items[i + 1].time),
    priority: i ? 'normal' : 'high',
    reason: i ? 'Single message' : 'Both messages are from Dana in Payments about the same checkout incident.',
    summary: i
      ? items[i + 1].text
      : 'Dana needs to know whether webhook retries caused two duplicate charges. She asked for an update by 2 PM.',
  }));
  const reply = Response.json.bind(Response);
  return {
    threads,
    pause(value) {
      paused = value;
    },
    async respond(request) {
      const url = new URL(request.url);
      const path = url.pathname;
      const post = request.method === 'POST';
      const body = post ? await request.json() : {};
      if (paused && post) return reply({error: 'Sample paused. Resume to continue.'}, {status: 409});
      const inbox = () => ({
        feeds: [{key: 'sample', title: 'Sample messages', every: 30, lastAt: now}],
        requests,
        items,
        triage: {running: false, lastAt: now},
      });
      if (path === '/api/coach') {
        if (post) Object.assign(coach, {enabled: body.enabled ?? coach.enabled, model: body.model ?? coach.model});
        return reply(coach);
      }
      if (path === '/api/skills/proposals') return reply({proposals: [], improving: [], watching: false, checking: false});
      if (path === '/api/lessons' || path.startsWith('/api/lessons/')) {
        if (path.endsWith('/history')) return reply({history: []});
        if (post) {
          if (path === '/api/lessons') addLesson(body.rule, true);
          else if (path.endsWith('/learning')) learning = body.on ? 'on' : 'off';
          else if (path.endsWith('/run')) {
            learning = 'on';
            suggest();
          } else {
            const lesson = lessons.find((l) => l.id === path.split('/').pop());
            if (!lesson) return reply({error: 'Unknown sample lesson'}, {status: 404});
            if (body.action === 'delete') lessons.splice(lessons.indexOf(lesson), 1);
            else if (body.action === 'edit') Object.assign(lesson, {rule: body.rule, why: body.why, how: body.how, scope: body.scope});
            else lesson.status = body.action === 'retire' ? 'retired' : 'kept';
          }
        }
        return reply(summary());
      }
      if (path === '/api/automations' || path.startsWith('/api/automations/')) {
        let thread;
        if (post) {
          const id = body.id || path.split('/')[3];
          const index = automations.findIndex((a) => a.id === id);
          if (path === '/api/automations') {
            if (index < 0) automations.push({...body, id: 'a' + ++serial, enabled: false});
            else Object.assign(automations[index], body);
          } else if (index < 0) return reply({error: 'Unknown sample automation'}, {status: 404});
          else if (path.endsWith('/delete')) automations.splice(index, 1);
          else if (path.endsWith('/run')) {
            const a = automations[index];
            thread = String(threads.length + 1);
            a.lastRun = Date.now();
            a.lastThread = thread;
            threads.unshift({
              id: thread,
              title: a.name,
              cwd,
              context: [],
              sources: [],
              automatic: false,
              updated: a.lastRun,
              automation: {id: a.id, name: a.name},
              messages: [
                {role: 'user', id: 'task', content: a.prompt},
                {role: 'assistant', id: 'report', content: 'Sample report · 0 missing accounts. Staging is unchanged.'},
              ],
            });
          }
        }
        return reply({automations, defaultCwd: cwd, thread});
      }
      if (!post && uploads.has(path)) {
        const {value, mimeType} = uploads.get(path);
        return new Response(Buffer.from(value, 'base64'), {headers: {'Content-Type': mimeType}});
      }
      if (path === '/api/status')
        return reply({
          paused,
          preview: true,
          defaultCwd: cwd,
          workspaceRoots: [cwd, '/work/billing'],
          index: {phase: 'sample', sessions: sources.length, finished: now},
        });
      if (path === '/api/models')
        return reply({
          defaults: {model: 'Opus 5.5', thinking: 'High'},
          models: [{id: 'Opus 5.5', model: 'Opus 5.5', provider: 'Simulated', thinking: true}],
          thinkingLevels: ['Low', 'Medium', 'High'],
        });
      if (path === '/api/modules') return reply({modules: []});
      if (path === '/api/reload') return reply({ok: true});
      if (path === '/api/terminal' && !post) return reply({enabled: false, locked: true, sessions: [], defaultCwd: cwd});
      if (['/api/inbox', '/api/inbox/refresh', '/api/inbox/regroup'].includes(path)) return reply(inbox());
      if (path === '/api/index') return reply({});
      if (path.startsWith('/api/inbox/requests/') && post) {
        const row = requests.find((r) => r.id === path.split('/').pop());
        if (row) {
          Object.assign(row, {status: body.status || row.status, thread: body.thread || row.thread, unread: false});
          return reply(inbox());
        }
      }
      if (path === '/api/search') {
        const q = (url.searchParams.get('q') || '').toLowerCase();
        return reply({results: sources.filter((s) => (s.title + ' ' + s.excerpt).toLowerCase().includes(q))});
      }
      if (path === '/api/finder' || path === '/api/finder/example')
        return reply({
          id: 'example',
          query: body.query || 'region',
          status: 'done',
          summary: 'The region mapping changed during migration.',
          steps: [],
          matches: sources.map((s) => ({...s, why: s.excerpt, state: s.title, action: 'new', canContinue: s.engine === 'pi'})),
        });
      const source = sources.find((s) => path === '/api/sources/' + s.id);
      if (source) return reply(source);
      if (path === '/api/threads' && !post) return reply(threads);
      if (post && (path === '/api/threads' || path === '/api/threads/from-session')) {
        const thread = {
          id: String(threads.length + 1),
          title: 'Preview thread',
          cwd: body.cwd || cwd,
          updated: Date.now(),
          context: [],
          sources: [],
          automatic: false,
          messages: [],
        };
        thread.sources = body.sources || [body.sessionId].filter(Boolean);
        thread.context = sources.filter((s) => thread.sources.includes(s.id)).map((s) => ({...s, session: s.id, text: s.excerpt, line: 1}));
        threads.unshift(thread);
        return reply(thread);
      }
      const t = threads.find((t) => path.split('/')[3] === t.id);
      if (t && path.startsWith('/api/threads/')) {
        const sub = path.split('/').slice(4).join('/');
        if (sub==='continuity' && body.op==='review')return reply({at:Date.now(),links:[],checkout:{files:[]},facts:[{label:'Region mapping restored',state:'confirmed',detail:'Sample patch · 64 accounts recovered'},{label:'Retries unchanged',state:'confirmed',detail:'Matches the latest decision'},{label:'Staging approval',state:'unknown',detail:'Waiting for the owner'}],version:'sample',next:'Review the mapping fix. Wait for approval before staging.'});
        if (!sub) return reply(t);
        if (sub === 'events') return new Response(null, {status: 204});
        if (sub === 'seen') {
          if (!t.question) delete t.attention;
          return reply({});
        }
        if (sub === 'commands')
          return reply({
            commands: [
              {name: 'review', description: 'Review the sample export', source: 'prompt'},
              {name: 'summary', description: 'Summarize this sample', source: 'prompt'},
            ],
          });
        if (sub === 'files/0' || sub === 'files/1') return new Response(sampleFile(sub.slice(-1)));
        if (sub === 'background') return reply({active: 0, items: [], at: now});
        if (sub === 'files/0/diff')
          return reply({patch: '--- a/accounts.ts\n+++ b/accounts.ts\n' + patch, added: 6, removed: 2, created: false});
        if (sub === 'files/1/diff')
          return reply({
            added: 2,
            removed: 1,
            created: false,
            patch:
              '--- a/export.test.ts\n+++ b/export.test.ts\n@@ -1 +1,2 @@\n-test.skip("export", run);\n+test("billing region fallback", run);\n+test("missing region", reject);',
          });
        if (sub === 'pull-requests')
          return reply({
            providers: [{module: 'git', name: 'Git', configured: true}],
            prs: t.files?.length
              ? [
                  {
                    simulated: true,
                    key: '123',
                    number: '123',
                    url: 'https://example.invalid/123',
                    module: 'git',
                    moduleName: 'Git',
                    configured: true,
                    repository: 'acme-api',
                  },
                ]
              : [],
          });
        if (post && sub === 'pull-requests/123/reviewed') {
          t.review = {source: 'a123456', destination: 'b654321', fingerprint: 'sample', at: Date.now()};
          return reply({ok: true});
        }
        if (sub === 'pull-requests/123/diff')
          return reply({
            title: 'Fix missing regions in the nightly export',
            description: 'Preview only',
            source: 'a123456',
            destination: 'b654321',
            fingerprint: 'sample',
            review: t.review,
            state: 'OPEN',
            sourceBranch: 'fix/export-region',
            target: 'main',
            approvals: 0,
            statuses: [],
            blockers: ['This is a sample. No code host is connected.'],
            diff: 'diff --git a/accounts.ts b/accounts.ts\n' + patch,
          });
        if (post && sub === 'queue') {
          const images = body.images || [];
          if (!body.text?.trim() && !images.length) return reply({error: 'Nothing to queue.'}, {status: 400});
          if (t.queue?.length >= 20) return reply({error: 'The queue is full.'}, {status: 400});
          const parts = [];
          for (const {source} of images) {
            if (source?.type !== 'data' || !/^image\/(png|jpeg|gif|webp)$/.test(source.mimeType))
              return reply({error: 'Invalid preview attachment.'}, {status: 400});
            const value =
              url.hostname === 'muster.invalid'
                ? '/api/uploads/' + ++serial + '.' + source.mimeType.slice(6).replace('jpeg', 'jpg')
                : 'data:' + source.mimeType + ';base64,' + source.value;
            uploads.set(value, source);
            parts.push({type: 'image', source: {type: 'url', value, mimeType: source.mimeType}});
          }
          if (parts.length && body.text) parts.unshift({type: 'text', text: body.text});
          const item = {id: 'q' + ++serial, text: body.text || '', parts, created: Date.now()};
          (t.queue ??= []).push(item);
          t.updated = Date.now();
          drain(t);
          return reply(item);
        }
        const action = /^queue\/([^/]+)\/(send|remove)$/.exec(sub);
        if (post && action) {
          const item = t.queue?.find((entry) => entry.id === action[1]);
          if (!item) return reply({error: 'That message is no longer queued.'}, {status: 404});
          t.updated = Date.now();
          if (action[2] === 'remove') {
            t.queue = t.queue.filter((entry) => entry !== item);
            if (!t.queue.length) t.queueHeld = false;
            return reply({ok: true});
          }
          deliver(t, item);
          if (t.run?.status === 'running') return reply({steered: true});
          t.queueHeld = false;
          drain(t);
          return reply({started: true});
        }
        if (post && sub === 'queue/release') {
          t.queueHeld = false;
          drain(t);
          t.updated = Date.now();
          return reply({ok: true});
        }
        if (post && ['stop', 'question'].includes(sub)) {
          if (sub === 'stop') t.queueHeld = !!t.queue?.some((item) => !item.held);
          const hold = sub === 'question' && body.value === 'Hold off';
          if (hold) suggest();
          if (sub === 'question')
            t.messages.push({
              id: 'answer-' + ++serial,
              role: 'assistant',
              content: hold
                ? 'Staging is unchanged. I drafted a lesson and a disabled weekday review for you.'
                : 'Simulation only. No staging action was taken.',
            });
          delete t.question;
          delete t.attention;
          if (hold) t.run = {status: 'reviewed'};
          else delete t.run;
          drain(t);
          t.updated = Date.now();
          return reply({ok: true});
        }
      }
      return reply({error: 'This action requires a connected workspace.'}, {status: 404});
    },
  };
}
