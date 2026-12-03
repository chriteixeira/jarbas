import type { Provider } from "../catalog/catalog.js";

/** The words the MCP servers area and the Skills area say the same way. The area-specific texts stay in `MCP_TEXTS` and `SKILLS_TEXTS`. */
export const STATE_TEXTS = {
  checking: "checking",
  unreadable: "unreadable",
  off: "CLI not checked in Settings",
} as const;

/** A fixed line under the rows of an area: the state of one CLI's files or folders, or a note with no agent. */
export type StateLine = { kind: "state"; provider: Provider; text: string } | { kind: "note"; text: string };
