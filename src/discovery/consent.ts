export interface ConsentLocations {
  catalogFile: string;
  configFile: string;
}

export const CONSENT_QUESTION = "Allow Mirante to read Claude Code session metadata? [y/N] ";

/** What the user is told before discovery runs for the first time. */
export function consentText(locations: ConsentLocations): string {
  return [
    "Mirante can find your existing sessions so that you do not have to add them by hand.",
    "",
    "Provider read: Claude Code. Mirante calls the official Claude Agent SDK listing function (listSessions).",
    "To build its metadata, that function may read the beginning and end of your Claude Code conversation files.",
    "",
    "Mirante saves metadata only: session ID, project path, title, times, and git branch.",
    "The saved title is the session's title as Claude Code reports it. It is either the one you set with /rename",
    "or one that Claude generated from the conversation. Mirante does not save prompts or other conversation content.",
    "",
    `Metadata is saved in ${locations.catalogFile}`,
    `Your choice and your project filters are saved in ${locations.configFile}`,
    "",
  ].join("\n");
}

export function isYes(answer: string): boolean {
  return /^\s*y(es)?\s*$/i.test(answer);
}
