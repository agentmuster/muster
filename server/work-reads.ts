import type {AppId, WorkItem} from '../shared/work-apps.js';
import {AppProblem} from './composio-cli.js';

// This is a fixed, on-demand reader. The renderer never supplies an endpoint or method.
type Read = (url: string) => Promise<any>;
const graph = 'https://graph.microsoft.com/v1.0/me';
const atlas = 'https://api.atlassian.com';
const slack = 'https://slack.com/api/';
const plain = (s: unknown, max = 900) =>
  typeof s === 'string'
    ? s
        .replace(/<[^>]*>/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max)
    : '';
function link(value: unknown, suffixes: string[]) {
  try {
    const url = new URL(String(value));
    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      suffixes.some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain))
    )
      return url.href;
  } catch {}
}
export const noRead = () => new AppProblem('Could not verify access. Check the account and its read permissions, then retry.');
function rows(input: unknown) {
  if (!Array.isArray(input)) throw noRead();
  return input.filter(r => r && typeof r === 'object');
}
export type Identity = {key: string; label: string; site?: string};

export async function identities(app: AppId, read: Read): Promise<Identity[]> {
  if (app === 'slack') {
    const r = await read(slack + 'auth.test');
    if (!r?.ok || !r.user_id || !r.team_id) throw noRead();
    return [{key: r.team_id + '/' + r.user_id, label: plain(r.team || r.team_id, 80) + ' · ' + plain(r.user || r.user_id, 80)}];
  }
  if (app === 'confluence') {
    const sites = rows(await read(atlas + '/oauth/token/accessible-resources')).filter(
      r =>
        /^[a-z\d-]{1,100}$/i.test(r.id) &&
        link(r.url, ['atlassian.net']) &&
        (!Array.isArray(r.scopes) || r.scopes.some((scope: string) => /confluence/i.test(scope))),
    );
    if (!sites.length) throw noRead();
    return sites.map(r => ({key: r.id, site: r.id, label: new URL(r.url).hostname}));
  }
  const r = await read(graph + '?$select=id,displayName,userPrincipalName,mail');
  if (!r?.id || !(r.userPrincipalName || r.mail || r.displayName)) throw noRead();
  return [{key: r.id, label: plain(r.userPrincipalName || r.mail || r.displayName, 150)}];
}

export async function preview(app: AppId, account: Identity, read: Read): Promise<WorkItem[]> {
  let items: WorkItem[];
  if (app === 'slack') {
    const query = encodeURIComponent('<@' + account.key.split('/')[1] + '>');
    const r = await read(slack + 'search.messages?query=' + query + '&sort=timestamp&sort_dir=desc&count=5');
    if (!r?.ok) throw noRead();
    items = rows(r.messages?.matches).map(m => ({
      title: plain(m.channel?.name || m.username || 'Mention', 130),
      text: plain(
        String(m.text || '')
          .replace(/<([^>|]+)\|([^>]+)>/g, '$2')
          .replace(/<(@[A-Z0-9]+)>/g, '$1'),
      ),
      link: link(m.permalink, ['slack.com']),
    }));
  } else if (app === 'microsoft_teams') {
    const r = await read(graph + '/chats?$expand=lastMessagePreview&$orderby=lastMessagePreview/createdDateTime%20desc&$top=5');
    const chats = rows(r?.value);
    if (chats.length && chats.every(c => !('lastMessagePreview' in c))) throw noRead();
    items = chats.map(c => ({
      title: plain(c.topic || c.lastMessagePreview?.from?.user?.displayName || 'Teams chat', 130),
      text: plain(c.lastMessagePreview?.body?.content),
      link: link(c.webUrl, ['teams.microsoft.com', 'teams.cloud.microsoft']),
    }));
  } else if (app === 'outlook') {
    const r = await read(
      graph + '/mailFolders/inbox/messages?$select=subject,bodyPreview,webLink&$orderby=receivedDateTime%20desc&$top=5',
    );
    items = rows(r?.value).map(m => ({
      title: plain(m.subject || 'Email', 130),
      text: plain(m.bodyPreview),
      link: link(m.webLink, ['outlook.office.com', 'outlook.office365.com', 'outlook.live.com']),
    }));
  } else {
    const r = await read(
      atlas +
        '/ex/confluence/' +
        encodeURIComponent(account.site!) +
        '/wiki/rest/api/search?cql=type%3Dpage%20ORDER%20BY%20lastmodified%20DESC&limit=5',
    );
    items = rows(r?.results).map(p => ({
      title: plain(p.title || p.content?.title, 130),
      text: plain(p.excerpt),
      link: /^\d+$/.test(p.content?.id)
        ? link('https://' + account.label + '/wiki/pages/viewpage.action?pageId=' + p.content.id, ['atlassian.net'])
        : undefined,
    }));
  }
  return items.filter(i => i.text || (app === 'confluence' && i.title)).slice(0, 5);
}
