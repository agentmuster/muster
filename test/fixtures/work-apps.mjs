// A real child process with the pinned CLI's stdout contract. No network or credentials.
import {existsSync, writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const [action, arg, ...flags] = process.argv.slice(2);
const print = value => console.log(JSON.stringify(value));
if (action === 'login') {
  assert(flags.includes('--no-skill-install'));
  if (arg === '--poll') {
    writeFileSync('login-ok', 'fixture');
    print({current_org: {id: 'test'}});
  } else if (!existsSync('login-ok')) {
    console.log(
      'Open this URL in your browser to log in:\n  https://dashboard.composio.dev/?cliKey=fixture\nConfirmation code: 123456',
    );
  }
} else if (action === 'connections') {
  const app = flags[1];
  print({[app]: existsSync(app) ? [{id: 'ca_' + app, status: 'ACTIVE'}] : []});
} else if (action === 'link') {
  writeFileSync(arg, 'fixture');
  print({
    status: 'pending',
    toolkit: arg,
    connected_account_id: 'ca_' + arg,
    redirect_url: 'https://connect.composio.dev/link/fixture',
  });
} else if (action === 'proxy') {
  const app = flags[flags.indexOf('--toolkit') + 1];
  assert.equal(flags[flags.indexOf('--account') + 1], 'ca_' + app);
  assert.equal(flags[flags.indexOf('--method') + 1], 'GET');
  const route = new URL(arg).pathname;
  if (route.endsWith('/auth.test')) print({ok: true, user: 'Rae', team: 'Example workspace', team_id: 'T1', user_id: 'U1'});
  else if (route.endsWith('/search.messages'))
    print({
      ok: true,
      messages: {
        matches: [
          {
            channel: {name: 'payments'},
            text: 'PAY-42 Can you check the duplicate invoice?',
            permalink: 'https://example.slack.com/archives/C1/p1',
          },
          {channel: {name: 'ops'}, text: 'OTHER-PRIVATE'},
        ],
      },
    });
  else if (route.endsWith('/me')) print({id: 'U2', userPrincipalName: 'rae@example.test'});
  else if (route.endsWith('/chats'))
    print({value: [{topic: 'Launch', lastMessagePreview: {body: {content: '<p>Review our launch checklist</p>'}}}]});
  else if (route.endsWith('/messages')) print({value: [{subject: 'Code review', bodyPreview: 'Please review the fix'}]});
  else if (route.endsWith('/accessible-resources')) print([{id: 'site-1', url: 'https://example.atlassian.net'}]);
  else if (route.endsWith('/wiki/rest/api/search'))
    print({results: [{title: 'Release notes', excerpt: 'Deploy the API', content: {id: '42'}}]});
  else throw Error('Unexpected request');
} else throw Error('Unexpected command');
