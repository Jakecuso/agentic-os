Purpose in one line: where you connect your account, configure defaults, and control how the whole app behaves, the config backbone everything else reads from.
Structure: grouped sections down a left sub-nav (Settings pages get long, so break them into a side list rather than one endless scroll): Account · Models · Claude Code · Integrations · Appearance · Notifications · Data & Privacy · Advanced.

Account (the anchor)
Log into your Claude/Anthropic account, connection status (connected / expired), which plan you're on, and usage against your plan limits. Sign out / switch account. If you're driving Claude Code, this is also where the auth lives, either your Claude subscription login or an API key field, with a clear toggle for which you're using. Show key status without showing the key. A re-auth button, since sessions expire.
One important note given the login ask: logging in, entering an API key, or authenticating is the kind of thing you'll want to do yourself in the real auth flow rather than have automated, this section should launch the official login, not capture your password directly. Worth designing it as "connect" buttons that hand off to Anthropic's real login, not a raw password field.
Models
Default model for new sessions (Opus / Sonnet / Haiku / Fable). Per-task-type overrides if you want (cheap model for summaries, Opus for hard builds). Default max tokens, temperature if exposed, and a fallback model for when the primary is rate-limited or routed. This is where your main-page model-switcher gets its default.
Claude Code
The behavior config: default project/working directory, permission mode (auto-approve edits vs. ask every time), which folders Claude may touch, tool-use approval defaults, timeout lengths, retry behavior. Where your CLAUDE.md / memory files live and a quick-edit link. Subagent defaults, how many can run at once, default on/off.
Integrations
MCP servers and connectors overview (links to the deeper Skills → MCPs page), plus app-level connections: your Obsidian vault path, git config, any external services. The Pi 5 / background-scheduler connection settings live here too, where the always-on service runs, its address, health status.
Appearance
Accent color (shared with the ME/JAKE tab's color picker), light/dark/system theme, crab guy toggle and costume/mood defaults, font, layout density (compact vs. roomy), and which panels show on the main page. Basically the personalization surface.
Notifications
What pings you and how: scheduled-task done/failed, cost threshold hit ("warn me at $X this week"), context near full, MCP disconnected, long-run finished. Delivery, in-app, desktop notification, or crab-guy-only. Given your recurring tasks, "tell me when the 7am job finishes or breaks" is the key one.
Data & Privacy
Where data is stored (local / Pi), session history retention (keep forever / auto-purge after N days), export your data, clear history, and what gets sent where. Toggle for whether sessions are logged at all. Manage what's in memory (or link to the ME tab if that's the memory-control home).
Advanced
The escape hatches: raw config-file editor (the underlying JSON/settings), custom cron for schedulers, environment variables, API endpoint override, dev/debug mode, verbose logging toggle, and a "reset to defaults." The place your systems-brain will actually live once the friendly UI isn't enough.

A few cross-cutting options worth having somewhere in here:

Keyboard shortcuts — view and remap, a cockpit lives or dies on hotkeys.
Backup / restore — export your whole config (skills toggles, MCPs, tasks, theme) so a reinstall or a second machine is one import. Pairs with the "profiles" idea from Skills.
Update / version — app version, changelog, check for updates, plus the Claude Code version it's driving.
About / credits — small, but it's your build, sign it.


The through-line: Settings is the backbone, connect your account, set the defaults every other tab inherits, wire up your integrations and the background scheduler, and control storage, notifications, and appearance. Account/login anchors it; everything else is the knobs.
The one thing to design carefully: the login/auth flow. Keep it as a hand-off to Anthropic's real sign-in rather than anything that handles your password or key directly, that's both safer and the way the official auth actually works. The app connects; it doesn't hold your credentials.
