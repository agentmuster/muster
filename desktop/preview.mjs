// In-memory data for the offline design walkthrough. No filesystem, credentials or network.
export function createPreview() {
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
      mtime: now,
      linesAdded: i ? 12 : 6,
      linesRemoved: i ? 1 : 2,
    })),
  });
  // A running sample that stays put until the owner stops it or sends a follow-up now.
  threads[2].queue = [{id: 'initial', text: 'Check the retry count for duplicate charges.', parts: [], created: ago(1)}];
  const uploads = new Map();
  let serial = 0;
  const deliver = (thread, item) => {
    thread.queue = thread.queue.filter(entry => entry !== item);
    thread.messages.push({id: item.id, role: 'user', content: item.parts.length ? item.parts : item.text});
    thread.messages.push({id: 'reply-' + item.id, role: 'assistant', content: 'Preview only. No action was taken.'});
  };
  const drain = thread => {
    if (thread.run?.status === 'running' || thread.queueHeld) return;
    for (const item of thread.queue || []) if (!item.held) deliver(thread, item);
  };
  const sources = [
    'Map billing regions for exports',
    'Plan the region migration',
    'Trace export timeouts',
    'Regional checkout rules',
  ].map((title, i) => ({
    id: 's' + i,
    title,
    engine: ['codex', 'claude', 'pi', 'pi'][i],
    modified: ago([1440, 5760, 7200, 23040][i]) / 1000,
    cwd: i === 3 ? '/work/storefront' : cwd,
    path: '/example/' + i + '.jsonl',
    excerpt: i
      ? 'Review region handling in ' + title
      : 'What happens if a migrated account has no region when the export runs?',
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
  }));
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
  const requests = ['Investigate duplicate charges', 'Review the release notes', 'Document the export flow'].map(
    (title, i) => ({
      id: 'r' + i,
      title,
      people: [items[i + 1].author],
      items: i ? ['m' + (i + 1)] : ['m0', 'm1'],
      unread: true,
      status: 'open',
      latest: Date.parse(items[i + 1].time),
      priority: i ? 'normal' : 'high',
      summary: i
        ? items[i + 1].text
        : 'Dana needs to know whether webhook retries caused two duplicate charges. She asked for an update by 2 PM.',
    }),
  );
  const reply = Response.json.bind(Response);
  return {
    threads,
    async respond(request) {
      const url = new URL(request.url);
      const path = url.pathname;
      const post = request.method === 'POST';
      const body = post ? await request.json() : {};
      if (!post && uploads.has(path)) {
        const {value, mimeType} = uploads.get(path);
        return new Response(Buffer.from(value, 'base64'), {headers: {'Content-Type': mimeType}});
      }
      if (path === '/api/status')
        return reply({preview: true, defaultCwd: cwd, workspaceRoots: [cwd, '/work/billing'], index: {sessions: 248}});
      if (path === '/api/models')
        return reply({
          defaults: {model: 'Opus 5.5', thinking: 'High'},
          models: [{id: 'Opus 5.5', thinking: true}],
          thinkingLevels: ['Low', 'Medium', 'High'],
        });
      if (path === '/api/modules') return reply({modules: []});
      if (path === '/api/inbox') return reply({feeds: [{}], requests, items, triage: {running: false, lastAt: now}});
      if (path === '/api/index' || path === '/api/inbox/refresh') return reply({});
      if (path.startsWith('/api/inbox/requests/') && post) {
        const row = requests.find((r) => r.id === path.split('/').pop());
        if (row) {
          Object.assign(row, {status: body.status || row.status, thread: body.thread || row.thread, unread: false});
          return reply({});
        }
      }
      if (path === '/api/search') {
        const q = (url.searchParams.get('q') || '').toLowerCase();
        return reply({results: sources.filter((s) => (s.title + ' ' + s.excerpt).toLowerCase().includes(q))});
      }
      if (path === '/api/finder')
        return reply({status: 'done', summary: 'Sample matches', steps: [], matches: sources});
      const source = sources.find((s) => path === '/api/sources/' + s.id);
      if (source) return reply(source);
      if (path === '/api/threads' && !post) return reply(threads);
      if (post && (path === '/api/threads' || path === '/api/threads/from-session')) {
        const thread = {
          id: String(threads.length + 1),
          title: 'Preview thread',
          cwd: body.cwd || cwd,
          updated: Date.now(),
          messages: [],
        };
        threads.unshift(thread);
        return reply(thread);
      }
      const t = threads.find((t) => path.split('/')[3] === t.id);
      if (t && path.startsWith('/api/threads/')) {
        const sub = path.split('/').slice(4).join('/');
        if (!sub) return reply(t);
        if (sub === 'events') return new Response(null, {status: 204});
        if (sub === 'seen') return reply({});
        if (sub === 'files/0/diff') return reply({patch});
        if (sub === 'files/1/diff')
          return reply({
            patch:
              '@@ -1 +1,2 @@\n-test.skip("export", run);\n+test("billing region fallback", run);\n+test("missing region", reject);',
          });
        if (sub === 'pull-requests')
          return reply({
            providers: [{module: 'git', name: 'Git', configured: true}],
            prs:
              t.id === '1'
                ? [
                    {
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
        if (sub === 'pull-requests/123/diff')
          return reply({
            title: 'Fix missing regions in the nightly export',
            description: 'Preview only',
            state: 'OPEN',
            sourceBranch: 'fix/export-region',
            target: 'main',
            approvals: 0,
            statuses: [],
            blockers: [],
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
            const value = '/api/uploads/' + ++serial + '.' + source.mimeType.slice(6).replace('jpeg', 'jpg');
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
          const item = t.queue?.find(entry => entry.id === action[1]);
          if (!item) return reply({error: 'That message is no longer queued.'}, {status: 404});
          t.updated = Date.now();
          if (action[2] === 'remove') {
            t.queue = t.queue.filter(entry => entry !== item);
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
          if (sub === 'stop') t.queueHeld = !!t.queue?.some(item => !item.held);
          if (sub === 'question') t.messages.push({
            id: 'answer-' + ++serial, role: 'assistant', content: 'Preview only. No action was taken.',
          });
          delete t.question;
          delete t.attention;
          delete t.run;
          drain(t);
          t.updated = Date.now();
          return reply({ok: true});
        }
      }
      return reply({error: 'This action requires a connected workspace.'}, {status: 404});
    },
  };
}
