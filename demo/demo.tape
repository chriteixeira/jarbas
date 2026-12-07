# Jarbas README demo. Every session, server and skill shown here is invented.
# Regenerate: corepack pnpm build && vhs demo/demo.tape
Output docs/demo.gif

Set Shell bash
Set FontSize 16
Set Width 1100
Set Height 650
Set Padding 16
Set TypingSpeed 110ms
Set Theme "Catppuccin Mocha"

# Hidden setup: build the fake home and define a `jarbas` shell function.
Hide
Type@10ms "node demo/setup.mjs && jarbas() { ./demo/run.sh; } && clear"
Enter
Sleep 1s
Show

Sleep 600ms
Type "jarbas"
Sleep 500ms
Enter

# Home: look, then walk down the areas and back up.
Sleep 2.2s
Down
Sleep 350ms
Down
Sleep 900ms
Up
Sleep 300ms
Up
Sleep 700ms

# Sessions, opened with Enter. Browse with uneven steps, as a person does.
Enter
Sleep 1.6s
Down
Sleep 280ms
Down
Sleep 420ms
Down
Sleep 1.1s
Down
Sleep 300ms
Down
Sleep 1.4s
Up
Sleep 900ms

# Search. Enter keeps it, Escape clears it.
Type "/"
Sleep 700ms
Type@140ms "chec"
Sleep 350ms
Type@90ms "kout"
Sleep 1.3s
Enter
Sleep 600ms
Down
Sleep 1.8s

# The "Open in" menu for the found session.
Type "o"
Sleep 1.4s
Down
Sleep 1.5s
Escape
Sleep 700ms
Escape
Sleep 1.2s

# Back to Home, then MCP servers.
Escape
Sleep 1.1s
Type "2"
Sleep 1.5s
Down
Sleep 400ms
Down
Sleep 1.6s
Escape
Sleep 900ms

# Skills.
Type "3"
Sleep 1.3s
Down
Sleep 250ms
Down
Sleep 320ms
Down
Sleep 800ms
Down
Sleep 1.5s
Escape
Sleep 1s

# q quits, only on Home.
Type "q"
Sleep 1.2s
