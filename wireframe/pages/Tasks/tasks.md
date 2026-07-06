The core: a task board
Kanban-style columns are the natural fit and match how you think: Scheduled → Queued → Running → Done (plus a Failed/Needs-attention lane, because scheduled jobs will fail and you need to see it). Each task is a card you can drag between lanes.
A card holds: title, the actual prompt/instruction, target project or folder, assigned model, subagent toggle, and its schedule. Running cards show live progress, token spend, and a peek at output. Done cards link to the session and the diff of what changed.
The scheduling layer, your main ask
This is what makes it more than a to-do list. Three scheduling modes to support:
Run now — fire immediately, standard queue.
Run at a time — one-shot, "do this at 6am." A datetime picker on the card.
Recurring — the powerful one. "Every morning at 7, summarize new Obsidian notes." "Every Friday, review the week's commits." Cron-style under the hood but expose it as friendly presets (hourly / daily / weekly / custom) so you're not hand-writing cron unless you want to. Given your background you'll probably want a raw cron field available as an escape hatch.
Triggered (stretch goal) — run when something happens, not just on a clock. New file in a watched folder, a git push, vault change. This ties straight into your file-watcher and turns the app into a little automation engine.
A calendar/timeline view
Toggle the board into a calendar so you can see your scheduled and recurring jobs laid out across the week, when things fire, what overlaps, what's coming up next. The board is for managing, the calendar is for seeing the rhythm.
Per-task config panel
Click a card to open the detail: full prompt (editable), schedule settings, which model, subagent on/off and which agent, target directory, retry-on-failure toggle, timeout, and a notify-me option (crab guy pings you, or a real notification when a scheduled job finishes or fails).
Run history
Each recurring task keeps a log of past runs, when it fired, success/fail, tokens used, output. So "every morning summary" isn't a black box, you can scroll back through every execution.
Layout, roughly
Top bar: view toggle (Board / Calendar / List) + a "new task" button + a filter (by project, by status, by schedule type). Main area: the kanban lanes or the calendar. Right side or modal: the task detail/config panel. A small "up next" strip somewhere showing the very next scheduled fire so it's always glanceable.
The through-line: Tasks is your automation cockpit, schedule work once and let it run on a clock or a trigger, watch it execute live, and review every run afterward. The board manages, the calendar visualizes, the scheduler is the engine.
One decision that shapes the backend more than the UI: recurring jobs mean something has to be running even when the app is closed to fire them. That points at a small always-on background service (a daemon on the Pi 5 fits perfectly, it's already on) rather than logic living in the front end. Worth knowing now because it nudges the whole architecture toward "background scheduler + UI that views it," which is the right shape anyway.