# Installing Muster

The [Mac preview](desktop.md#try-the-offline-preview) runs with sample data and no service. For a developer checkout, install the root and desktop dependencies. The standard source installer below has a separate set of prerequisites.

## Managed Mac test build

This branch includes a local, unsigned Apple silicon build. No public download has been published. Test on a disposable Mac account. Public distribution still requires a review of redistribution terms, signing of bundled executables, notarization and clean-machine checks.

On a build Mac with Node, npm, Git, uv and Xcode command line tools installed, run these commands from the repository root.

```sh
npm ci
npm --prefix desktop ci
./desktop/node_modules/.bin/install-electron
npm run build
bash scripts/prepare-runtime.sh
npm run package:service
npm run smoke:install
npm --prefix desktop run build:managed
```

The first runtime preparation creates a private Node, CPython, indexer and Pi toolchain under `.data/release-runtime`. Reuse that folder for subsequent builds or move it aside to rebuild it. Packaging checks runtime architecture, native shell launch, Python imports, Pi version and symlink boundaries. The installer smoke test registers a temporary per-user login agent with a unique label and data directory, then removes it. The app and disk image go in `desktop/release/wave-2/`.

To check migration from the first iteration, make sure the local Git history includes `5aae161`. Install the indexer test environment with `python3 -m venv .data/test-venv` and `.data/test-venv/bin/python -m pip install -r requirements.txt`. After packaging the service, run `npm run smoke:install -- --migrate`. This uses a temporary checkout and login agent. It checks both refusal to replace a running older service and explicit migration after stopping it.

Open the app and choose the offline sample or local setup. A compatible running service can be reused. For a new managed service, choose bundled Pi or an existing installation. **Open Pi sign-in** opens Pi for provider authentication. Use `/login` there, then recheck models in Muster. Never paste credentials into a thread.

The **Local service** menu offers diagnostics, update or repair, rollback and removal. These commands use the release bundled with the app. The CLI uses the same lifecycle. From a checkout with dependencies installed, supply a release directory containing `release.json` and `service.tgz` and an independently trusted SHA-256 for the archive.

```sh
node bin/agentmuster.mjs managed status
node bin/agentmuster.mjs managed install --release="$RELEASE_DIR" --sha256="$TRUSTED_DIGEST" --managed-pi
node bin/agentmuster.mjs managed update --release="$RELEASE_DIR" --sha256="$TRUSTED_DIGEST"
node bin/agentmuster.mjs managed repair --release="$RELEASE_DIR" --sha256="$TRUSTED_DIGEST"
node bin/agentmuster.mjs managed rollback
node bin/agentmuster.mjs managed uninstall
```

Use `--migrate` only for a recognized, stopped source service. A busy port or an unverified service blocks replacement. Allow active jobs to finish or explicitly confirm interruption with `--interrupt-jobs`. The managed service installs into versioned directories in `~/Library/Application Support/Muster Service`. It checks identity and sign-in after activation and tries the previous service if activation fails. Removal keeps data, projects, source checkouts and independent tools. If you migrated a source service, removal restores its original login configuration.

## Source installer

```sh
curl -fsSL https://agentmuster.io/install.sh | bash
```

Muster needs macOS (Linux is untested), git, Node 22.23 or later, Python 3.9 or later and the [Pi](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) CLI signed in to a model provider. The installer checks for each of them first and installs none of them: if any is missing it lists what to install, with the command, and stops. [BrowserOS](https://www.browseros.com) is optional: without it, browser takeover and the agent's browser tool are unavailable, and everything else works.

The installer clones Muster into `~/.muster`, installs its Node packages, builds the web app, puts NumPy and scikit-learn in a virtual environment at `~/.muster/.venv`, and links the `agentmuster` command into `~/.local/bin`. It then starts Muster as a login service (launchd on macOS, a systemd user service on Linux) and waits until it answers. Running it again, or `agentmuster update`, updates the install and restarts it; a reply that was running stops and can be resumed. Settings for the installer, all optional: `MUSTER_DIR`, `MUSTER_PORT` (first install only), `MUSTER_BIN_DIR`, and `MUSTER_SERVICE=0` to skip the service.

`agentmuster start` runs Muster in the terminal instead of as a service. `stop`, `restart`, `status` and `logs` manage the service, and `uninstall` removes the service and the command but keeps the app folder and your data.

To run from a checkout instead:

```sh
npm ci
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
npm run build
npm start
```

Open `http://127.0.0.1:47831`. The server binds only to loopback and initially waits for your history choice. Select sources and optional project folders in **Workspace setup**, or continue without history. A previous installation with a populated index keeps its existing scope. Learning and Coach have separate controls. On first startup it creates a random owner password and saves it in a private local file:

```sh
cat ~/.local/share/muster/initial-password.txt
```

Enter that password in the app's sign-in form. Do not put it in a URL, chat message, tunnel command, or source control. The file is kept so you can sign in from another device; the account itself stores only a scrypt hash. Once you have saved the password somewhere safer, you can delete the file.

After an approved index and a completed thread, the home screen offers to learn from your selected sources and projects. A yes reads the messages you sent agents in the last 30 days and turns your corrections into lessons, then reads new messages once a day. Those messages go to your default Pi model's provider, which the question names. Until you answer, nothing is sent. You can turn daily learning on or off later in **⋮ → Learnings**. The coach is on from the start; it reviews agents you run in Muster with a model of its own, and you can turn it off in the same place.

To replace the password, run `npm run rotate-password`, then restart the app. The script writes a new hash and a new `initial-password.txt` (mode 600). Sign-ins live in server memory, so the restart signs out every device.

`MUSTER_WORKSPACE_ROOTS` limits which working directories a new thread can select. Its default is the owner's home directory. Narrow it to your project directories before enabling remote access. This controls directory selection, not the agent's filesystem permissions.
