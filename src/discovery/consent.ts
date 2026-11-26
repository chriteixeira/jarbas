import type { Provider } from "../catalog/catalog.js";

export interface ConsentLocations {
  catalogFile: string;
  configFile: string;
}

const QUESTIONS: Record<Provider, string> = {
  "claude-code": "Allow Mirante to read Claude Code session metadata? [y/N] ",
  codex: "Allow Mirante to start the local codex program to list session metadata? [y/N] ",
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
];

const READS: Record<Provider, string[]> = { "claude-code": CLAUDE_READ, codex: CODEX_READ };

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

export function isYes(answer: string): boolean {
  return /^\s*y(es)?\s*$/i.test(answer);
}
