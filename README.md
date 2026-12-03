# Muster

Your agents' history and your work queue, in one place. Muster indexes every Claude Code, Codex and Pi session on your computer, so you and your agents can find what was decided last week and carry on from there. The Teams requests and pull requests waiting on you sit beside them. New work runs through Pi, and all of it works from your phone.

[agentmuster.io](https://agentmuster.io) · [Modules](https://github.com/agentmuster/muster-modules) · MIT

![Muster on a desktop: past sessions from Claude Code, Codex and Pi on the left, a Pi thread on the right](docs/images/hero.webp)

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

## What it does

<table>
<tr>
<td width="25%" valign="top"><img src="docs/images/history.webp" alt="History search"><br><b>Every session, searchable.</b> Claude Code, Codex and Pi history in one local index. Continue, split or start fresh with context.</td>
<td width="25%" valign="top"><img src="docs/images/inbox.webp" alt="Inbox"><br><b>Teams requests.</b> Messages meant for you, grouped into requests. Start a session from any of them.</td>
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

Muster also learns from how you steer agents: your corrections become lessons you can review and edit, shown to the agent when they apply. Automations start work on a schedule or when a request or ticket arrives. Your agents can search those sessions too: `pi install ~/.muster/pi-session-memory` gives Pi tools to search and read them, in Muster or in any terminal. When an agent needs a sign-in, you can take over its [BrowserOS](https://www.browseros.com) browser from your phone and hand it back. Everything runs on your computer; model requests go to the provider your Pi uses. [Full guide](docs/guide.md).

## Modules

Modules connect Muster to other services: Bitbucket pull requests and pipelines and Microsoft Teams so far. Install them from **⋮ → Modules → Browse** in the app, or write your own from the template in [muster-modules](https://github.com/agentmuster/muster-modules). [How modules work](docs/modules.md).

## Docs

- [Install options and the `agentmuster` command](docs/install.md)
- [Remote access](docs/remote-access.md)
- [Guide](docs/guide.md): finding sessions, threads, files, terminal, browser takeover
- [Modules](docs/modules.md)
- [Desktop app](docs/desktop.md): a menu-bar icon with notifications when an agent needs you (macOS)
- [Files, limits and development](docs/reference.md)
- [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

## License

MIT. See `LICENSE`. To report a security problem, see `SECURITY.md`.
