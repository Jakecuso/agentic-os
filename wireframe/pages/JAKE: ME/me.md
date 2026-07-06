the JAKE/ME tab is the personal profile page, part identity, part "what does Claude actually know about me," part personalization. Here's how it comes together.
The rename mechanic
Tab defaults to "ME." On first open, a name bar sits up top, empty with a placeholder like "what should I call you?" You type your name, hit enter, and it writes through to the tab label live. Store it so it persists. Small nice touch: after it's named, the bar becomes an editable field (click to rename again) rather than disappearing, so you're never locked in.
The core of the page, "what the AI thinks about you"
This is the interesting part and it mirrors something real: Claude Code / Claude already builds up context about you (CLAUDE.md, memory, your Obsidian notes). This page surfaces that back to you in a friendly way instead of it being invisible.
Profile summary — a written blurb Claude generates about who you are, pulled from your accumulated context. "Jake is a hands-on builder working on a PAROL6 arm, AI Lead at CareSource, prefers concise outputs..." Regenerate button to refresh it as your context grows.
Fun facts / things it noticed — a card grid of bite-sized observations. "You've mentioned the crab guy in 4 sessions." "Your most-used language is Python." "You prefer Tauri over Electron." Some serious, some playful. This is where the personality lives.
Personal details it's tracking — the structured stuff: name, role, current projects, tools, stated preferences (no em dashes, concise, Commander over ROS 2). Shown as editable fields so you can correct or delete anything wrong, this doubles as a memory-management panel, which is genuinely useful, not just fun.
Likes / interests — robotics, 3D printing, hardware, tagged and displayed. Feeds better personalization elsewhere in the app.
Personalization / theming
Color change — an accent-color picker that retints the app (the orange in your mockup becomes whatever you pick). Let it drive the crab guy and the graph colors too so it feels cohesive. Optionally a few preset themes plus a custom picker.
Room to grow here: crab costume/mood selection, font choice, layout density.
One important design call: read-only vs. editable
The "what AI thinks about you" stuff is way more valuable if it's a two-way mirror. Don't just show what Claude believes, let you edit it, and have those edits write back into the actual context/memory Claude uses. Wrong fact? Delete it. Want it to always know something? Add it. That turns a fun vanity page into your real memory-control panel, and it pairs naturally with the Memory tab idea from earlier (this could even absorb it).
Layout, roughly
Name bar across the top → profile summary blurb below it → a grid of fun-fact cards → structured details/preferences as an editable list → likes/interests tags → theming controls (color picker + crab options) at the bottom or in a side panel.
The through-line: this tab answers "who does my AI think I am, and let me shape that." Fun on the surface, memory management underneath.
One question that shapes the build, where does the "what AI thinks about you" content come from? Pulled live from your CLAUDE.md / memory files, generated on demand by asking Claude to summarize your context, or a mix? That decides whether this page reads from files or makes a model call each time you open it.