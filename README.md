# Muster

The work hub for developers who work through agents. Muster reads your Teams chats, email, meetings and tickets, and runs your coding agents with a crew around them. The Dispatcher turns messages into work threads, the Coach keeps each run on your rules, and the Toolsmith fixes the skills and scripts agents keep tripping over. All three learn from the Claude Code, Codex and Pi sessions already on your computer. You answer the agent's questions and merge its pull requests, from your phone.

[agentmuster.io](https://agentmuster.io) · [See how it works](https://agentmuster.io/story) · [Modules](https://github.com/agentmuster/muster-modules) · [Source available](#license)

<picture>
  <source srcset="docs/images/overview.webp" media="(prefers-reduced-motion: reduce)">
  <img src="docs/images/overview.svg" alt="Muster at the center of four parts. History and learnings: search every Pi, Claude Code and Codex session, and your corrections become lessons. Event Inbox and autonomous work: Teams messages, tickets and pull requests become requests that automations work on their own. Remote control and modules: drive the browser and merge pull requests from your phone, and add modules. Coach and learning loop: a dedicated model feeds skills and lessons to the working model at the right step, then scores whether they were followed.">
</picture>

## The crew

The Dispatcher decides what the work is. The Coach keeps the agent on track while it works. The Toolsmith makes the next run cheaper. [Watch one request go from ticket to merge](https://agentmuster.io/story).

### Dispatcher: before the job

Modules bring in Teams chats, Outlook email, Fathom meeting action items and tickets. The Dispatcher reads each message as part of its conversation, so a "yes" or "Correct" is read as the answer to what came before it, including your own replies.

- **Requests, with the reason.** Conversations become requests: who's asking, what they need and the messages behind it. Each message says why it joined that request. Thanks and FYIs start nothing.
- **Decisions go through, discussion waits.** Every message is marked decided, detail or discussion. A follow-up that's still being discussed is held until someone decides, so the agent keeps working on what was agreed. One that changes the scope waits for you.
- **Follow-ups find their thread.** A reply about work already under way goes into the thread doing it, whether the automation started that thread or you did. Screenshots in a message or ticket come along as images.
- **Starts work within limits.** With the Inbox automation on, a new request starts a thread straight away. **Act** lets the agent change code on a branch, commit and open a pull request. **Prepare** limits it to investigating and drafting. Either way it's told never to merge, deploy, push to shared branches or message people. These limits are instructions to the agent, not a sandbox.

### Coach: during the job

Agents load skills, memory and rules files at the start of a session, then lose track of them deep in a long one. Muster runs a second, dedicated model beside each agent it runs. It knows your lessons, every skill on your computer grouped by project, and the `AGENTS.md` and `CLAUDE.md` rules of the projects the agent is working in.

![The coach watching an agent's session: a note suggesting a ticket CLI skill lands between two steps, and a push to main is paused once](docs/images/coach.webp)

It reviews the session in the background after a few steps and right after compaction. A note is one suggestion with its reason, it reaches the agent between steps, and the agent decides; each topic comes up once per session. Before a push, a deploy, an `rm -rf` or opening a page, the coach gets up to six seconds to look, and can pause the call once if a lesson, rule or skill shows the way you want it done. Repeating the call lets it run.

The coach also learns. Corrections you send in Muster, and the ones in your Claude Code, Codex and Pi sessions, can become lessons, as long as they're about how agents work rather than what to build. Every note is recorded as followed, ignored or overridden, and the daily learning run sharpens or retires lessons from that record. It never changes lessons you wrote. Review everything under **⋮ → Learnings**.

![The learning loop: you correct the agent, it becomes a lesson, the coach uses it, and every note is scored](docs/images/learning-loop.webp)

The coach runs on `gpt-6.2-astra` when your Pi has it, otherwise `gpt-5.6-terra`; pick another or turn it off in Learnings. It covers agents Muster runs, not yet their subagents. [The coach and lessons in detail](docs/guide.md).

### Toolsmith: between jobs

Agents repeat the same work and trip over the same gaps in your skills. The Toolsmith reads finished runs and proposes fixes. It never installs anything on its own.

- **Finds where a skill fell short.** After a run where the agent hit errors, worked on a skill or took many steps, a second model notes where a skill was missing a step or a command. Notes on the same skill collect into one proposal, with links to the runs behind it.
- **You approve, an agent does the fix.** Approving a proposal starts an agent thread in the skill's folder. It improves the skill on a new branch, keeps `SKILL.md` short and moves repeatable steps into a CLI with `--help`. It commits and never pushes, so you review it like any other change.
- **Shows what repeats.** `python3 ~/.muster/engine/toolsmith.py report` reads the last 90 days of sessions and lists the tool-call chains your agents repeat across sessions, with the steps, tokens and time each one costs.
- **Coming next: tested commands.** The Toolsmith will turn those repeated chains into commands, test each one by replaying the sessions it came from, and offer it for your approval before agents use it. The coach will then point an agent to the command when it starts doing the work by hand.

Proposals are under **⋮ → Learnings**, and the Toolsmith reads runs only while daily learning is on.

## Install

```sh
curl -fsSL https://agentmuster.io/install.sh | bash
```

You need macOS (Linux is untested), git, Node 22.23+, Python 3.9+ and [Pi](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) signed in to a model provider. The installer checks for them and tells you what's missing; it doesn't install them itself. It sets Muster up in `~/.muster`, starts it at login and prints the address and where your password is. Run it again to update. [More install options](docs/install.md).

## Use it from your phone

Muster only listens on `127.0.0.1`, so another device reaches it through a tunnel. Don't open the port to the internet. Both options below use Cloudflare's free `cloudflared` (`brew install cloudflared`).

**No domain? Use a quick tunnel.** It needs no Cloudflare account.

1. Run `cloudflared tunnel --url http://127.0.0.1:47831`. It prints an address like `https://some-random-words.trycloudflare.com`.
2. Allow that hostname: `echo some-random-words.trycloudflare.com >> ~/.local/share/muster/allowed-hosts`
3. Open the address on your phone and sign in with your Muster password.

The address changes every time `cloudflared` restarts, so you repeat step 2 and open the new one. Nothing but your Muster password stands in front of it, so keep the terminal off. Cloudflare offers quick tunnels for trying things out, without an uptime guarantee. If you have a `~/.cloudflared/config.yml`, move it aside first, or `cloudflared` runs that tunnel instead.

**Have a domain on Cloudflare? Use a named tunnel with Access.** This is the setup for everyday use: a fixed address, and Cloudflare checks your email before anyone reaches Muster.

1. Create a named tunnel with `cloudflared` that sends a hostname, say `muster.example.com`, to `http://127.0.0.1:47831`.
2. In Cloudflare Zero Trust, add an Access application for that hostname that allows only your email.
3. Allow the hostname: `echo muster.example.com >> ~/.local/share/muster/allowed-hosts`
4. Open it on your phone and add it to the Home Screen. It runs full screen like an app.

Either way, also set `MUSTER_TRUST_CF_CONNECTING_IP=1` in `~/.muster/.env` and run `agentmuster restart`, so failed sign-ins are counted per visitor instead of locking everyone out. **Tailscale** or another private network should work too: allow the address you'll use. [Remote access in detail](docs/remote-access.md), including signing in with your Cloudflare identity instead of the password.

## What else it does

![Muster on a desktop: past sessions from Claude Code, Codex and Pi on the left, a Pi thread on the right](docs/images/hero.webp)

<table>
<tr>
<td width="25%" valign="top"><img src="docs/images/history.webp" alt="History search"><br><b>Every session, searchable.</b> Claude Code, Codex and Pi history in one local index. Continue, split or start fresh with context.</td>
<td width="25%" valign="top"><img src="docs/images/inbox.webp" alt="The Inbox"><br><b>The Inbox.</b> Requests from Teams, email, meetings and tickets, sorted by the Dispatcher. Start a session from any of them.</td>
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

Modules connect Muster to other services: Microsoft Teams, Outlook mail, Fathom meetings, Servis.ai tickets, and Bitbucket pull requests and pipelines so far. Install them from **⋮ → Modules → Browse** in the app, or write your own from the template in [muster-modules](https://github.com/agentmuster/muster-modules). [How modules work](docs/modules.md).

## Docs

- [Install options and the `agentmuster` command](docs/install.md)
- [Remote access](docs/remote-access.md)
- [Guide](docs/guide.md): finding sessions, threads, the coach and lessons, files, terminal, browser takeover
- [Modules](docs/modules.md)
- [Desktop app](docs/desktop.md): a menu-bar icon with notifications when an agent needs you (macOS)
- [Files, limits and development](docs/reference.md)
- [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

## License

Muster is source available under the [Functional Source License, MIT Future License](LICENSE) (FSL-1.1-MIT). You can use it, change it and run it at work for free, but you can't offer it, or something with the same features, as a commercial product or service. Each version becomes MIT two years after its release.

Code published up to commit `9ac9c65` stays under MIT. The module SDK in `packages/module-sdk` and the modules in [muster-modules](https://github.com/agentmuster/muster-modules) stay MIT, so you can license your own modules however you like.

To report a security problem, see `SECURITY.md`.
