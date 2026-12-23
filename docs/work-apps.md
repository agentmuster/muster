# Start work from an app

Choose **Set up workspace** on first launch, or **App menu → Work apps** later. You can skip work apps, skip model sign-in, or leave history off independently. Local session search requires no Composio account.

## One task from start to finish

1. Choose **Connect** beside an app. If Composio is missing, **Install and connect** downloads the connector from GitHub into this Muster profile and verifies it. No shell changes are needed.
2. Sign in with your own Composio account when prompted. Check that the browser code matches Muster. Your [Composio plan](https://composio.dev/pricing/for-you) applies and you don't need to enter an API key. Return to Muster to authorize the app or choose an existing account. Review the permissions before approving. Teams requires a work or school account and may require admin approval. Additional apps reuse the active Composio sign-in.
3. Check the workspace, email address or site. A linked identity means the provider recognized that account. Choose **Preview** to test content access separately. A successful preview can have zero results.
4. Select a result to prepare an editable draft. A ticket such as `PAY-42` filters your selected local sessions. Choose a matching session to add context and check its working folder, or keep just the work item. If you skipped history, choose a project folder directly.
5. Optionally ask the selected model for a short brief. Review the text before clicking **Send text for a brief**. That call sends the draft for a proposed goal, first check and verification step. It does not attach the selected session, files or other preview results. It can use subscription quota or API credit.
6. Choose **Open draft in Muster**. Check the reference, folder, model and any attached context before sending. The conversation lives in **My work**. Work apps do not post a reply to the source.

| App | Account check | On-demand preview |
| --- | --- | --- |
| Slack | User and workspace | Up to five recent mentions. [Slack search](https://docs.slack.dev/reference/methods/search.messages/) needs user search access and can reflect search filters. |
| Microsoft Teams | Microsoft identity | Latest messages in up to five [recent chats](https://learn.microsoft.com/en-us/graph/api/chat-list?view=graph-rest-1.0). Use a work or school account. |
| Confluence Cloud | [Accessible sites](https://developer.atlassian.com/cloud/confluence/oauth-2-3lo-apps/). Choose a site if several are available. | Up to five recently edited pages with [search excerpts](https://developer.atlassian.com/cloud/confluence/rest/v1/api-group-search/). |
| Outlook | Microsoft identity | Subject and preview for up to five [inbox messages](https://learn.microsoft.com/en-us/graph/api/user-list-messages?view=graph-rest-1.0). |

## What is shared

- Muster checks local session directories separately from signing in. The history window, 90 days by default, applies to local session import. It has no effect on app previews.
- Work apps use the [Composio CLI](https://docs.composio.dev/docs/cli/workflows). Composio handles [provider credentials](https://docs.composio.dev/docs/security/token-custody) and processes requests and responses. The provider may ask for broader scopes than the reads this wizard uses. Review those scopes before approving.
- Muster keeps a separate CLI profile under its private data directory. Treat that directory as sensitive. The CLI may store its own login there. The connection record stores account references, labels, last check times and binding IDs. Preview text stays out of the record and the search index. An item you include in a draft becomes part of the work you choose to keep or send.
- The CLI runs on the computer hosting Muster. An administrator can supply an absolute `MUSTER_COMPOSIO_BIN` in the service environment instead of the default [pinned release](https://github.com/ComposioHQ/composio/releases/tag/%40composio%2Fcli%400.6.9). The bundled download path supports macOS and Linux on arm64 or x64 with `/usr/bin/unzip`.
- Muster uses no shared project key. It checks the exact connected account for the chosen toolkit before reading, and passes that ID on proxy requests. An account change requires a new selection.

## Ongoing Inbox checks

For Slack, Teams or Outlook, expand **Bring new requests into Inbox** and review the corresponding [module](modules.md). Approval to install code is separate from linking an account. Review the repository, permissions and settings. With the module off, choose **Use** beside the verified account. Turn it on only if you want its feed and agent tools. Existing modules configured for the default CLI keep using it until you explicitly change them.

Enabling a feed allows background reads, including messages and potentially attachments. Inbox grouping can send content to the default model. Enabled automations can start work. Check **App menu → Automations** first. Confluence offers on-demand page previews only.

## Recover or disconnect

- Muster checks automatically after you open the browser. If you closed it, choose **Reopen browser**. If you already approved, expand **Already approved in the browser?** and choose **Check approval**. Start again if the link expired. A service restart ends pending prompts. You can select a completed connection after signing back in.
- If you picked the wrong account or a preview fails, open **Work apps → Manage**. Check the account and its permissions. Use **Disconnect** and then **Connect** to select another account. Provider approval can be denied even when identity verification succeeds.
- **Disconnect** removes the local binding and pauses modules that used it. It preserves prior work and does not revoke a shared upstream authorization. Remove obsolete grants in Composio or the provider's connected-app settings. To resume a paused module, turn it off and explicitly select a new account before enabling it.
- An older local service can still open its workspace. For work apps, update the companion service from **Muster menu bar → Local service → Update or repair** after finishing active jobs.

## Release checks

Run [the post-build checks](install.md#managed-mac-test-build). The [existing-history test](../scripts/smoke-onboarding.mjs) uses real Pi with a local model fixture. The [empty-profile Mac test](../scripts/smoke-work-apps.mjs) uses a fixture CLI. Both use synthetic work items. To separately test the real CLI download and start an unapproved login, run `node scripts/smoke-work-apps.mjs --check-cli` on a Mac with network access.

For live acceptance, use a disposable workspace and a known test item. Check the provider's consent screen, the exact identity, a positive preview and a denied permission. Try a second account and confirm the previous account's results stay hidden. Test an empty Mac and a Mac with ongoing Pi, Claude Code and Codex work. Confirm that skipping an app produces no provider request, that a single draft is unsent and that sharing starts only with the requested action.
