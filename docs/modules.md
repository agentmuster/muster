# Modules

Modules connect Muster to other services. A module can add:

- **actions** you run from **⚡ Actions**, such as a deploy, always with a preview and your confirmation first;
- **Inbox feeds**, such as Teams messages meant for you;
- **tools** the agent can call while it works, such as searching Teams;
- **providers** for Muster features, such as reviewing and merging pull requests.

Muster ships with no modules. Install them from **⋮ → Modules → Browse**, which lists the modules in [muster-modules](https://github.com/agentmuster/muster-modules): Bitbucket Pipelines and pull requests, Microsoft Teams, Slack, Outlook mail, Fathom and Servis.ai tickets so far. Muster fetches that repository with git, using the git credentials on the desktop, so a private repository works too. To list other module repositories, set `MUSTER_MODULE_REGISTRIES` to their git URLs, separated by commas.

**Install** fetches the module and shows what it can reach before anything is installed:

- the websites it can contact;
- accounts on this desktop it can use, such as the Composio CLI;
- the secrets it asks for;
- the agent tools, Inbox feeds, actions and Muster features it adds;
- any npm packages it installs.

Modules from the official repository are marked **Official**; anything else is marked **Not reviewed**. After you confirm, Muster checks that the staged files haven't changed since you saw them, then installs the module's npm dependencies with install scripts switched off, so no third-party code runs during install. It moves the module into `~/.config/muster/modules/<id>` (or `MUSTER_MODULES_DIR`), switched off, and records its source, commit and a hash of its files in `modules/modules.lock.json` in the data folder.

An update is shown in Browse when the repository has a newer version, and it asks only for what's new. Your settings and on/off state are kept, and the previous version stays for **Roll back**. **Remove** deletes the module with its settings and saved secrets. **Install from a link** takes a git URL (https, with an optional folder and branch or tag) or a folder on the desktop. Setting `MUSTER_MODULE_INSTALL_DISABLED=1` turns installing, updating and removing off. Installing from the app runs new code as you, the same trust as the terminal, so keep remote access behind strong sign-in.

The same works from a terminal:

```sh
node bin/agentmuster.mjs module browse
node bin/agentmuster.mjs module add microsoft-teams
node bin/agentmuster.mjs module update microsoft-teams
node bin/agentmuster.mjs module rollback microsoft-teams
node bin/agentmuster.mjs module remove microsoft-teams
node bin/agentmuster.mjs module add --git https://github.com/you/your-module --ref v1.0.0
```

A running Muster picks up those changes the next time the module list is read.

## How modules run

Each call runs in its own process with a small environment: no Muster credentials, Pi settings or tokens. A module reads its settings from a context object and may contact only the hosts in its manifest's `network` list and in URLs in its own settings, over https (http only on loopback). Secret settings are write-only in the form, stored in `modules/secrets.json` (mode 600, not encrypted at rest) and never sent to the page or the agent. Modules are code you choose to run on your desktop, like Pi extensions: these limits prevent accidents, not a module written to do harm.

**Actions** take three steps: fill in the form, read the preview, confirm. An action runs only with the token of a preview of exactly those inputs, shown in the last ten minutes, and each token works once. Muster enforces this, not the module. Every run is logged in `modules/activity.jsonl`.

**Inbox feeds** are checked on their own schedule; Muster keeps the latest 500 items in `modules/inbox.json`. New messages go to your default Pi model by conversation, with the earlier messages around them, the open requests and the agent threads at work, and come back grouped into **requests**: what someone needs you to do or answer, with a title, a short summary, who's asking and a priority. A follow-up joins the request or thread it continues. Messages that ask nothing of you (thanks, updates, FYIs, small talk) are kept under **Other messages**. **Start session** on a request opens a thread with the ask and its messages in the message box; **✓** marks it done. A feed can say what its items are with `"kind"` (`chat`, `email`, `meeting` or `ticket`); threads working on its requests then show a matching icon beside their title instead of the Inbox tray.

**Agent tools** of enabled modules are offered to every managed thread from its next message. Each call goes through Muster's loopback-only internal API with the thread's capability token, and long output is trimmed to 40,000 characters. Calls are logged with their inputs, not their results. Tools should only read; anything that changes something belongs in an action.

**Pull-request providers** declare link templates, such as `bitbucket.org` and `/{owner}/{repo}/pull-requests/{number}`. Links the assistant posts that match one appear in the session's **Files → Pull requests** tab. Tapping such a link in the chat opens that PR there with its diff loading; Cmd- or Ctrl-click goes to the code host instead, and each PR card has an **Open on bitbucket.org** link (or whichever host it lives on). Muster owns the review: **Review diff** shows the provider's snapshot file by file, and **I've reviewed this diff** records your sign-off against the exact source commit, target commit and diff, which Muster fingerprints itself. The provider's merge action must carry the `reviewed-pr` policy, so Muster refuses its preview and its run, from any screen, unless you reviewed that exact revision and the PR belongs to that module. A push after your review means reviewing again.

For Slack, Microsoft Teams and Outlook mail, you can [connect a work account](work-apps.md) from setup. This allows on-demand previews. In the module settings, turn the module off, choose **Use** beside the verified account, then enable the module if you want regular Inbox checks and agent tools. A disconnected binding pauses its feeds and tools until you select an account again. **Use default CLI** returns to the separately configured desktop CLI.

A module that lists `"connectors": ["composio"]` gets `ctx.composio(url, {toolkit})`, which calls an app's API through the Composio CLI signed in on this desktop, so no token passes through Muster. The URL's host must still be in the module's `network` list. With `binary: true` the answer is a file, such as an image Graph serves, returned as `{contentType, size, data}` with `data` in base64; Muster fetches Composio's download link itself, so its storage host needs no `network` entry.

A module whose service uses OAuth 2 sign-in declares `"oauth"` in its manifest: a `label`, the `authorizeUrl` and `tokenUrl`, optional `scopes` and `clientId`, and the `apiHosts` that should get the token. Its settings page then shows **Connect**, which sends you to the service's sign-in page and back to `/api/module-oauth/callback` on the Muster address you're using. Muster swaps the code for tokens, keeps them with the module's secrets, refreshes them before they expire and adds `Authorization: Bearer …` to the module's requests to `apiHosts`. The module's code never sees them; `ctx.account` tells it who connected, when the service's token answer includes a `user_id`. A `clientId` setting overrides the manifest's, and a `clientSecret` secret setting is sent to the token endpoint with HTTP Basic auth. Until you connect, the module's feeds and tools stay off.

A feed item can carry `images: [{data}]` (base64), such as screenshots pasted into a message. Muster keeps up to six PNG, JPEG, GIF or WebP images of at most 10 MB each, shows them in the Inbox, and gives them to the agent with the request.

## Writing a module

Start from `templates/hello-world` in the modules repository. A module is a folder with `muster-module.json` and an entry file that imports `@agentmuster/module-sdk`:

```ts
import {defineModule} from '@agentmuster/module-sdk';

export default defineModule({
  actions: {
    'my-action': {
      fields: ctx => [/* optional form fields, possibly from live data */],
      preview: async (ctx, input) => ({summary: 'What will happen', details: ['…'], danger: false}),
      run: async (ctx, input, progress) => ({text: 'Done'}),
    },
  },
});
```

The SDK lives in `packages/module-sdk`: types, `defineModule`, `prFingerprint`, a JSON Schema for the manifest, and `@agentmuster/module-sdk/testing`, a fake context for tests. Muster links its own copy into the modules folder, so a module never bundles it. Entry files can be TypeScript.
