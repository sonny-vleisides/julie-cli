# Julie CLI

Julie CLI is Julie's terminal agent: Julie is the model, and your Julie tools come with it. It runs in your terminal, works on the files and shell commands in a folder, and talks to your own Julie box.

## Install

Open **Settings → Connectors → Julie CLI** on your Julie box and run the install line shown on the card.

Linux and macOS:

```bash
curl -fsSL https://<your-julie>/cli/install.sh | bash
```

Windows (PowerShell):

```powershell
irm https://<your-julie>/cli/install.ps1 | iex
```

`<your-julie>` is your Julie box's address (for example `https://julie.example.com`).

## Sign in

```bash
julie login
```

Your browser opens the **Connect Julie CLI** page. Sign in to Julie, click **Connect**, and the terminal is ready. `julie login` creates an install key called "Julie CLI" on your account.

Then start `julie` in a folder and ask it something, or send one message:

```bash
julie run "Say hello"
```

## Scripts: `--auto`

Shell commands and file edits ask you first. In scripts, add `--auto` so they run without asking:

```bash
julie run --auto "Fix the failing test"
```

## What the key can do

The install key `julie login` creates carries two scopes:

- **llm** — use Julie as your model: chat and code turns in your terminal.
- **mcp** — use your Julie tools: memory, web search, skills and files.

The key does not expire. To disconnect Julie CLI, open **Settings → Connectors → Julie CLI** on your Julie box and revoke the key (the key is also listed with your other keys under the same page). After that the next CLI request is refused; run `julie login` again to reconnect. To clear the saved credential on this computer, run `julie auth logout julie`.

## Build from source

Requires Bun 1.4.4:

```bash
bun install
cd packages/cli && bun run script/build.ts --single --skip-web-ui
```

The binary is written to `packages/cli/dist/cli-<os>-<arch>/bin/julie`. `./e2e/login-and-run.sh` builds it and runs `julie login` and `julie run` against a local fake Julie box.

## Licence and attribution

Julie CLI is a fork of [OpenCode](https://github.com/anomalyco/opencode) (tag v2.7.0), released under the MIT licence. Julie CLI is not affiliated with or endorsed by the OpenCode project.

The original OpenCode copyright notice and the full MIT licence text are in [LICENSE](LICENSE); see [NOTICE](NOTICE) for attribution.
