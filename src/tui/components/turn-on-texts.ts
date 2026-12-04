import type { Feature } from "../../config/setup.js";

/** One page's turn-on prompt: its title line, as the page draws it, and the lines under it. */
interface TurnOnText {
  title: string;
  lines: readonly string[];
}

/**
 * The words of the turn-on prompts, by feature. Each line is at most 78 characters (`status-texts.test.ts`). Each says what is read and what is
 * kept, and must stay true to the code: the MCP reader returns names and types only, the skills reader folder names only, and the catalog keeps
 * session metadata only (titles included, which can reflect a conversation), never a transcript.
 */
export const TURN_ON_TEXTS: Record<Feature, TurnOnText> = {
  mcp: {
    title: "MCP servers",
    lines: [
      "Reading MCP servers is off.",
      "Turn it on? Jarbas reads the MCP config files of your checked CLIs:",
      "server names and types only.",
    ],
  },
  skills: {
    title: "Skills",
    lines: [
      "Reading skills is off.",
      "Turn it on? Jarbas lists the skill folders of your checked CLIs:",
      "skill names only.",
    ],
  },
  sync: {
    title: "Sessions",
    lines: [
      "Syncing sessions is off.",
      "Turn it on? Jarbas asks your checked CLIs for their session lists",
      "and keeps session metadata only (titles included), never transcripts.",
    ],
  },
};

/** The line of a page when no CLI is checked. */
export const NO_CLI_LINE = "No CLI is checked.";
