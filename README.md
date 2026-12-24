# Muster

Muster is a self-hosted workspace for coding agents. Search your Claude Code, Codex and Pi sessions, or connect modules to bring in Slack and Microsoft Teams chats, email, meetings and tickets. Start a Pi thread from a request and review the changes on your Mac or phone. Closing the app leaves running jobs on your computer.

[Website](https://agentmuster.io) · [Mac app](docs/desktop.md) · [User guide](docs/guide.md) · [Modules](https://github.com/agentmuster/muster-modules) · [License](#license)

## Review a task on the Wave 3 branch

Open a thread in **My work** and choose **Check what changed**. Compare the saved conversation with the current Git checkout. Use **Review tools** to inspect decisions, recover instructions, test a local change or draft a handoff. [Walk through the ten tools](docs/guide.md#review-a-task) or [open a disposable demo](docs/MUSTER_WAVE_3_HANDOFF.md#try-the-desktop-demo).

## Try Wave 2

[Watch the sample review](docs/images/muster-sample.mp4) · [Try the interactive Mac preview](docs/desktop.md#try-the-offline-preview) · [Build the Mac test image](docs/install.md#managed-mac-test-build) · [Developer installer](#install-the-local-service)

Find the mapping decision that explains 64 missing accounts, inspect the fix and decide whether to touch staging. The walkthrough uses fictional data, simulated tests and a disabled automation. No provider account is needed for the preview. The managed Mac build is unsigned and available to build locally. There is no signed Wave 2 download yet.

With this branch running locally, [open the browser sample](http://127.0.0.1:47831/?sample=1&thread=1) without signing in. Use **Reset & replay** to start over. For a recording, use a fresh offline preview and leave your own files and identifying text out of the demo.

## Start your first task

[Watch Mac onboarding](docs/images/muster-onboarding.mp4) (2 min 26 sec, silent with on-screen instructions). Follow a Slack request back to a Codex session, or skip to 2:08 to see setup without past sessions. The walkthrough uses sample data, simulated approvals and a local test model.

Open the [managed Mac build](docs/install.md#managed-mac-test-build) and choose **Set up my workspace**. The app includes Node, Python, the terminal, Pi and its extensions. No existing Pi account or Terminal setup is needed to browse history. You can also **Explore a sample workspace** offline.

Choose **Set up workspace**. Muster checks for local Pi, Codex and Claude Code session files. An empty profile skips import. If files are available, you can review them or continue without history. Add sessions later through **History → Add history**. Use **⌘B** to show the Mac sidebar.

1. Connect ChatGPT for Codex, Claude Code, OpenRouter or another Pi provider. Pick a model and optionally send a short test. You can skip this for local search.
2. If importing, choose history sources and a date range. The default is 90 days. Confirm the repository if you opened its parent folder.
3. Choose **Build local search only** or expand **Learn from corrections · optional** and choose **Build search and learn**. Learning can send selected content to your model and use quota.
4. Optionally [connect work apps](docs/work-apps.md). Preview a Slack mention, Teams chat, Confluence page or Outlook email. Skip this step to stay local.
5. Choose a work item, a recent session or a new task. Check the folder and model, then **Open draft in Muster**. Review it before you send. Find it again in **My work**.

See [how to pick up earlier work](docs/guide.md#choose-what-to-share) for what each action sends, and how to change your choices.

## Install the local service

The web and Mac apps share one service. The developer source installer requires Git, Node.js 22.23 or later with npm, and Python 3.9 or later with venv. This branch installs its own Pi. Linux is untested. The hosted command follows the released branch. For the changes in this checkout, use the [local build instructions](docs/install.md).

```sh
curl -fsSL https://agentmuster.io/install.sh | bash
```

The installer checks prerequisites, installs Muster in `~/.muster` and starts the service at login. Open [Muster in your browser](http://127.0.0.1:47831) and sign in with the password from the file shown by the installer. Run the installer again to update.

To run the service from a checkout, follow the [manual setup instructions](docs/install.md).

## Run the Mac app

From the repository root, install both sets of dependencies once. If you used the installer, the repository root is `~/.muster`.

```sh
npm ci
cd desktop
npm ci
./node_modules/.bin/install-electron
```

Choose a command from the same `desktop/` directory.

| Command | What opens | Local service |
| --- | --- | --- |
| `npm run preview` | An offline workspace with sample threads that reset when you quit | Optional |
| `npm start` | Your threads, session history and inbox | Required |

Press **⌘K** to search sessions or open **Review changes** to see the diff beside a conversation. Drag the divider to resize the inspector. While a reply runs, queue follow-ups, send one immediately or remove it. The menu bar shows how many threads need your input. See the [Mac guide](docs/desktop.md) for packaging, shortcuts and connection settings.

<picture>
  <source srcset="docs/images/overview.webp" media="(prefers-reduced-motion: reduce)">
  <img src="docs/images/overview.svg" alt="Muster at the center of four parts. History and learnings: search every Pi, Claude Code and Codex session, and your corrections become lessons. Event Inbox and autonomous work: Teams messages, tickets and pull requests become requests that automations work on their own. Remote control and modules: drive the browser and merge pull requests from your phone, and add modules. Coach and learning loop: a dedicated model feeds skills and lessons to the working model at the right step, then scores whether they were followed.">
</picture>

## How Muster handles work

| Component | Role |
| --- | --- |
| Dispatcher | Groups messages into requests and connects follow-ups to existing threads. |
| Coach | Reviews active runs against your project rules and lessons. |
| Toolsmith | Finds repeated problems in completed runs and proposes fixes for your approval. |

<details>
<summary>How the three components work together</summary>


### Dispatcher

Modules bring in Teams and Slack chats, Outlook email, Fathom meeting action items and tickets. The Dispatcher reads each message as part of its conversation, so a "yes" or "Correct" is read as the answer to what came before it, including your own replies.

- **Requests, with the reason.** Conversations become requests: who's asking, what they need and the messages behind it. Each message says why it joined that request. Thanks and FYIs start nothing.
- **Decisions go through, discussion waits.** Every message is marked decided, detail or discussion. A follow-up that's still being discussed is held until someone decides, so the agent keeps working on what was agreed. One that changes the scope waits for you.
- **Follow-ups find their thread.** A reply about work already under way goes into the thread doing it, whether the automation started that thread or you did. Screenshots in a message or ticket come along as images.
- **Starts work within limits.** With the Inbox automation on, a new request starts a thread straight away. **Act** lets the agent change code on a branch, commit and open a pull request. **Prepare** limits it to investigating and drafting. Either way it's told never to merge, deploy, push to shared branches or message people. These limits are instructions to the agent, not a sandbox.

### Coach

Agents load skills, memory and rules files at the start of a session, then lose track of them deep in a long one. Muster runs a second, dedicated model beside each agent it runs. It knows your lessons, every skill on your computer grouped by project, and the `AGENTS.md` and `CLAUDE.md` rules of the projects the agent is working in.

![The coach watching an agent's session: a note suggesting a ticket CLI skill lands between two steps, and a push to main is paused once](docs/images/coach.webp)

It reviews the session in the background after a few steps and right after compaction. A note is one suggestion with its reason, it reaches the agent between steps, and the agent decides; each topic comes up once per session. Before a push, a deploy, an `rm -rf` or opening a page, the coach gets up to six seconds to look, and can pause the call once if a lesson, rule or skill shows the way you want it done. Repeating the call lets it run.

The coach also learns. Corrections you send in Muster, and the ones in your Claude Code, Codex and Pi sessions, can become lessons, as long as they're about how agents work rather than what to build. Every note is recorded as followed, ignored or overridden, and the daily learning run sharpens or retires lessons from that record. It never changes lessons you wrote. Review everything under **⋮ → Learnings**.

![The learning loop: you correct the agent, it becomes a lesson, the coach uses it, and every note is scored](docs/images/learning-loop.webp)

The coach runs on `gpt-6.3-astra` when your Pi has it, then `gpt-6.2-astra`, then `gpt-5.6-terra`; pick another or turn it off in Learnings. It covers agents Muster runs, not yet their subagents. [The coach and lessons in detail](docs/guide.md).

### Toolsmith

Agents repeat the same work and trip over the same gaps in your skills. The Toolsmith reads finished runs and proposes fixes. It never installs anything on its own.

- **Finds where a skill fell short.** After a run where the agent hit errors, worked on a skill or took many steps, a second model notes where a skill was missing a step or a command. Notes on the same skill collect into one proposal, with links to the runs behind it.
- **You approve, an agent does the fix.** Approving a proposal starts an agent thread in the skill's folder. It improves the skill on a new branch, keeps `SKILL.md` short and moves repeatable steps into a CLI with `--help`. It commits and never pushes, so you review it like any other change.
- **Shows what repeats.** `python3 ~/.muster/engine/toolsmith.py report` reads the last 90 days of sessions and lists the tool-call chains your agents repeat across sessions, with the steps, tokens and time each one costs.
- **Coming next: tested commands.** The Toolsmith will turn those repeated chains into commands, test each one by replaying the sessions it came from, and offer it for your approval before agents use it. The coach will then point an agent to the command when it starts doing the work by hand.

Proposals are under **⋮ → Learnings**, and the Toolsmith reads runs only while daily learning is on.

</details>

## Use Muster from your phone

The service listens on `127.0.0.1`. Keep the port private. Follow the [remote access guide](docs/remote-access.md) to set up a tunnel, allow its hostname and sign in from your phone.

## Workspace tour

![Muster on a desktop: past sessions from Claude Code, Codex and Pi on the left, a Pi thread on the right](docs/images/hero.webp)

<table>
<tr>
<td width="25%" valign="top"><img src="docs/images/history.webp" alt="History search"><br><b>Every session, searchable.</b> Claude Code, Codex and Pi history in one local index. Resume Pi, continue in Muster or start a related task.</td>
<td width="25%" valign="top"><img src="docs/images/inbox.webp" alt="The Inbox"><br><b>The Inbox.</b> Requests from Teams, Slack, email, meetings and tickets, sorted by the Dispatcher. Start a session from any of them.</td>
<td width="25%" valign="top"><img src="docs/images/review.webp" alt="Pull request review"><br><b>Review and merge PRs.</b> Read the agent's diff, sign off and merge without leaving the thread.</td>
<td width="25%" valign="top"><img src="docs/images/thread.webp" alt="A Pi thread"><br><b>Pi threads on any screen.</b> Runs keep going when you close the tab. Queue the next message while it works.</td>
</tr>
<tr>
<td valign="top"><img src="docs/images/question.webp" alt="A question from the agent"><br><b>Answer the agent.</b> Its questions show up as cards you tap.</td>
<td valign="top"><img src="docs/images/background.webp" alt="Background subagents"><br><b>Background agents.</b> Subagents and workflows keep running, and report back to the thread.</td>
<td valign="top"><img src="docs/images/changes.webp" alt="Code changes"><br><b>See what changed.</b> Every file the agent edited, as a diff.</td>
<td valign="top"><img src="docs/images/terminal.webp" alt="Terminal"><br><b>Terminal.</b> A shell on your computer, from the browser. Off until you turn it on.</td>
</tr>
</table>

Automations start work on a schedule or when a request or ticket arrives, and either do it or prepare it for you. Your agents can search those sessions too: `pi install ~/.muster/pi-session-memory` gives Pi tools to search and read them, in Muster or in any terminal. When an agent needs a sign-in, you can take over its [BrowserOS](https://www.browseros.com) browser from your phone and hand it back. Everything runs on your computer; model requests go to the provider your Pi uses. [Full guide](docs/guide.md).

## Modules

Modules connect Muster to other services: Microsoft Teams, Slack, Outlook mail, Fathom meetings, Servis.ai tickets, and Bitbucket pull requests and pipelines so far. Install them from **⋮ → Modules → Browse** in the app, or write your own from the template in [muster-modules](https://github.com/agentmuster/muster-modules). [How modules work](docs/modules.md).

## Docs

- [Install options and the `agentmuster` command](docs/install.md)
- [Remote access](docs/remote-access.md)
- [Guide](docs/guide.md): finding sessions, threads, the coach and lessons, files, terminal, browser takeover
- [Modules](docs/modules.md)
- [Desktop app](docs/desktop.md): Mac workspace with prioritized threads, session search, side-by-side diffs and menu-bar notifications
- [Files, limits and development](docs/reference.md)
- [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

## License

Muster is source available under the [Functional Source License, MIT Future License](LICENSE) (FSL-1.1-MIT). You can use it, change it and run it at work for free, but you can't offer it, or something with the same features, as a commercial product or service. Each version becomes MIT two years after its release.

Code published up to commit `9ac9c65` stays under MIT. The module SDK in `packages/module-sdk` and the modules in [muster-modules](https://github.com/agentmuster/muster-modules) stay MIT, so you can license your own modules however you like.

To report a security problem, see the [security policy](SECURITY.md).
