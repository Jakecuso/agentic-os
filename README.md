# Agentic OS 🦀

A desktop cockpit for [Claude Code](https://claude.com/claude-code) — drive real Claude sessions from a friendly control panel, watch your Obsidian vault light up as Claude reads it, schedule recurring agent jobs, and let a pixel crab keep you company (he dresses up for holidays).

Runs entirely on **your** machine and **your** Claude subscription. No API keys, no cloud middleman — the app drives the `claude` CLI you're already logged into.

![Main page](docs/screens/main.png)

## What's inside

| Tab | What it does |
|---|---|
| **Main** | Prompt box → real streaming Claude Code session. Live token / context / model readouts, subagent slots that light up when Claude delegates, desktop folder cards that set the agent's working directory, and a scrolling Anthropic news ticker. |
| **RAG** | Your Obsidian vault as a live force-directed graph — notes, wikilinks, tag links. Search lights up the retrieved notes; when a session reads a vault file, that node pulses. First visit runs a one-time vault wizard that scaffolds memory folders and teaches Claude (via `~/CLAUDE.md`) to file what it learns into your vault. |
| **ME** | What Claude thinks about you — a generated profile from your real context, editable facts that write back into memory, plus accent color / crab costume / density theming for the whole app. |
| **Tasks** | A kanban scheduler that actually executes: run now, run at a time, or recurring (hourly / daily / weekly / custom). Each run is a real headless Claude Code session with live token counts, run history, and macOS notifications. |
| **Skills** | Your real `~/.claude` extensions — skills, slash-commands, MCP servers. Toggles physically enable/disable them (terminal Claude Code respects it too); create new skills/commands from the app. |
| **Visibility** | Observability: live activity stream, token/context/cost tiles, spend by day/week/month and by model, files touched, rate-limit window. |
| **Settings** | Defaults (model, permission mode, working dir), vault path, notifications, data locations. Auth stays a hand-off to Anthropic — the app never touches your credentials. |

![RAG retrieval](docs/screens/rag-retrieval.png)
![Tasks](docs/screens/tasks.png)
![Visibility](docs/screens/visibility.png)

## Requirements

- **macOS** (built and tested on Apple Silicon; uses native traffic lights, dock, notifications)
- **Node.js 20+**
- **[Claude Code](https://claude.com/claude-code)** installed and logged in (`npm install -g @anthropic-ai/claude-code`, then `claude` once to sign in with your Claude subscription)
- An **Obsidian vault** (or any folder of markdown notes) is optional but unlocks the RAG tab

## Run it

```bash
git clone https://github.com/Jakecuso/agentic-os.git
cd agentic-os
npm install
npm start
```

First launch tips:
- The **RAG tab** opens a one-time vault wizard — point it at your Obsidian vault (or an empty folder) and it scaffolds the memory folders. The "Teach Claude" step writes a clearly-marked, removable block into your `~/CLAUDE.md` (it makes a backup first) — that's what makes every future Claude session file its findings into your vault.
- Model button on the Main tab cycles Auto → Opus → Sonnet → Haiku.
- Drop any folder onto the prompt bar to make it the agent's working directory.

## Good to know

- Sessions run headless with `--permission-mode acceptEdits` by default — Claude can edit files in whatever working directory you point it at. Change this under **Settings → Claude Code** if you want stricter behavior.
- Everything the app stores (config, task list, usage history) lives locally in `~/Library/Application Support/agentic-os/`.
- Scheduled tasks fire only while the app is open.
- Token/cost numbers come straight from the Claude Code stream; "cost" is informational when you're on a subscription.

## Architecture (for the curious)

Plain Electron, zero frontend frameworks. The main process spawns `claude -p … --output-format stream-json` per turn and resumes sessions with `--resume`; the renderer is vanilla JS with one module per tab. See [CLAUDE.md](CLAUDE.md) for the full map.

---

Built by [Jake Mancuso](https://github.com/Jakecuso) with Claude Code — the crab says hi. 🦀
