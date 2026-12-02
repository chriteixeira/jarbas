import type { Provider } from "../catalog/catalog.js";

export interface ConsentLocations {
  catalogFile: string;
  configFile: string;
}

const QUESTIONS: Record<Provider, string> = {
  "claude-code": "Allow Mirante to read Claude Code session metadata? [y/N] ",
  codex: "Allow Mirante to start the local codex program to list session metadata? [y/N] ",
  opencode: "Allow Mirante to start the local opencode program to list session metadata? [y/N] ",
};

export function consentQuestion(provider: Provider): string {
  return QUESTIONS[provider];
}

const INTRO = "Mirante can find your existing sessions so that you do not have to add them by hand.";

const CLAUDE_READ = [
  "Provider read: Claude Code. Mirante calls the official Claude Agent SDK listing function (listSessions).",
  "To build its metadata, that function may read the beginning and end of your Claude Code conversation files.",
  "",
  "Mirante saves metadata only: session ID, project path, title, times, git branch, and session file size.",
  "The title comes from Claude Code. It is the one you set with /rename or one that Claude",
  "generated from the conversation, so it can reflect what was discussed.",
  "A title that repeats the first prompt is dropped. Mirante does not copy transcripts or other conversation content.",
  "",
  "The Home screen also starts the local `claude` program once with --version each time Mirante starts and when you press r,",
  "to show its version. It does that only for a provider you gave consent to.",
];

const CODEX_READ = [
  "Provider read: Codex. Mirante starts the local `codex` program in its app-server mode with plugins switched off.",
  "It asks Codex for its session index and does not read conversation files itself.",
  "Codex may update its own housekeeping files in ~/.codex when it is started.",
  "No prompt is sent and no model is called.",
  "",
  "Mirante saves metadata only: session ID, project path, title, times, and git branch.",
  "It never saves the preview. The title comes from Codex, and a title that repeats the first prompt is dropped.",
  "Archived Codex sessions are not imported.",
  "",
  "The Home screen also starts the local `codex` program once with --version each time Mirante starts and when you press r,",
  "to show its version. It does that only for a provider you gave consent to.",
];

const OPENCODE_READ = [
  "Provider read: OpenCode. Mirante starts the local `opencode` program, first once with --version to check that it is",
  "version 2 or newer (any `opencode` found on your PATH is started for this check). If it is, Mirante starts it again with --standalone,",
  "so OpenCode uses a private server that ends with the command and never starts its background service.",
  "That server listens on a local port behind a password for the length of one command. Mirante itself opens no port.",
  "It asks OpenCode for its session list and does not read conversation files itself.",
  "The same two steps run before Mirante opens an OpenCode session, to check that OpenCode still has it.",
  "The Home screen also starts the local `opencode` program once with --version each time Mirante starts and when you press r,",
  "to show its version. It does that only for a provider you gave consent to.",
  "OpenCode may create or update its own database and log files when it starts.",
  "If you have only used OpenCode 1.x before, this can upgrade its database to the 2.x format.",
  "No prompt is sent and no model is called.",
  "",
  "Mirante saves metadata only: session ID, project path, title, and times.",
  "The title comes from OpenCode. It can be generated from the conversation, so it can reflect what was discussed.",
  "Mirante cannot compare it with the first prompt, so it cannot drop a title that repeats it.",
  "Sessions from every OpenCode client (the terminal, run, ACP, SDK) are included.",
  "Archived sessions and child (subagent) sessions are not imported.",
];

const READS: Record<Provider, string[]> = { "claude-code": CLAUDE_READ, codex: CODEX_READ, opencode: OPENCODE_READ };

/** What the user is told, for one provider, before discovery runs for the first time. */
export function consentText(provider: Provider, locations: ConsentLocations): string {
  return [
    INTRO,
    "",
    ...READS[provider],
    "",
    `Metadata is saved in ${locations.catalogFile}`,
    `Your choice and your project filters are saved in ${locations.configFile}`,
    "",
  ].join("\n");
}

export const INVENTORY_QUESTION = "Allow? [y/N] ";

/**
 * What the user is told before the MCP servers screen may read the MCP config files, ahead of `INVENTORY_QUESTION`. It names the default
 * places; `CLAUDE_CONFIG_DIR` and `CODEX_HOME` move them (the README says so).
 */
export function inventoryConsentText(): string {
  return [
    "Show the MCP servers of Claude Code and Codex?",
    "Mirante will read ~/.claude.json and ~/.codex/config.toml each time the MCP servers screen opens.",
    "It takes only server names and types. It never shows or stores commands, URLs, or secrets, and never changes those files.",
    "Change later with: mirante config inventory-consent grant | revoke",
    "",
  ].join("\n");
}

export function isYes(answer: string): boolean {
  return /^\s*y(es)?\s*$/i.test(answer);
}
