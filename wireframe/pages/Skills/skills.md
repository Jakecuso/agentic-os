Now we're at the extensibility hub. Skills is where you manage capabilities, toggle them, install them, and build your own. Since Skills, MCPs, and slash-commands are all "things that extend what Claude Code can do," it makes sense to house them together with clear sub-sections. Here's the plan.
Purpose in one line: the place to turn capabilities on and off, install new ones, and author your own skills and commands, your control panel for what Claude Code can do.
Structure: three sub-tabs across the top
Skills · MCPs · Commands. Same interaction pattern in each (a list of things with toggles + an install path + a create path), so it feels consistent. A secondary row for "Installed / Browse / Create" within each.

1. Skills sub-tab
Installed list — every skill you have, each row with: name, short description, an on/off toggle, and an edit button. Toggling off keeps it installed but inactive, so Claude isn't loading it into context when you don't need it. Group or tag them (robotics, CareSource, general) since your list will sprawl.
Browse / download — a gallery of available skills (Anthropic's public ones plus anything from a repo you point it at). Each with a description and an install button. Show what's already installed so you don't double-add.
Create — the authoring space. A skill is basically a SKILL.md with a name, a description (the trigger text that decides when it fires), and the body/instructions, plus optional bundled files. Give it: a form for name + description, a markdown editor for the body, a file attach for supporting assets, and a "test" button that runs a sample prompt to see if the skill triggers and behaves. Save writes the SKILL.md to the right folder and it appears in your installed list, toggled on.

2. MCPs sub-tab
Installed servers — each MCP server you've connected (you've got a few, Obsidian, etc.) with: name, connection status (connected / error / off), an on/off toggle, and the tools it exposes listed underneath. A re-auth button for when credentials expire, which they do.
Add / browse — add a server by URL/config, or pick from a directory of known ones. Fields for the server URL, type, and any auth. Given your Obsidian MCP history, a clear "test connection" here saves headaches.
Config — expand a server to see/edit its raw config (the JSON that lives in your settings), plus which tools within it are enabled, sometimes you want the server but only two of its five tools.

3. Commands sub-tab
Installed slash-commands — your custom /commands, each a named prompt template. Row shows the command name, what it does, toggle, edit.
Create — the simplest authoring flow: name the command (/summarize-notes), write the prompt template with placeholders for arguments, save. It becomes available as a slash-command in your prompt box. This is your "saved prompts / snippets" idea from earlier, living here as executable commands.

Shared across all three: the toggle philosophy
Everything installs independently of being active. Toggling is about what's loaded right now, download once, switch on when relevant, off when not, so you're not bloating context with fifteen skills when you need three. Consider a "profiles" idea down the line: a saved set of toggles ("Robotics mode" turns on the arm skills + relevant MCPs, "Work mode" swaps to CareSource ones). Not v1, but the toggle architecture sets it up.
Layout, roughly
Top: three sub-tabs (Skills / MCPs / Commands) + within each a Browse ↔ Installed ↔ Create switch. Main area: the list of items with toggles, or the gallery, or the editor depending on mode. Right panel or modal: item detail / the create-edit form / test runner.
The through-line: one hub for everything that extends Claude Code, install and toggle capabilities, manage your MCP connections, and author your own skills and commands, with a test step so you know a thing works before you rely on it.
Two things worth deciding early, since they shape the create flows:
The skill test runner is the highest-value and trickiest piece, actually executing a skill to verify it triggers means the app needs to run Claude Code with just that skill loaded. Worth it, but it's the part to prototype first.
And where authored skills/commands get written on disk (the Claude Code skills/commands folders) determines whether they show up for your regular terminal Claude Code too, which you probably want, one source of truth, editable from either the GUI or by hand.