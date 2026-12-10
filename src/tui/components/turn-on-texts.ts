import type { PageFeature } from "../lib/turn-on.js";

/** The words of one dialog: its heading, the explanation lines (hand-broken), and the question under them. */
interface DialogText {
  heading: string;
  lines: readonly string[];
  question: string;
}

/** One page's turn-on dialog: the page's title line, as the page draws it, and the words of the card. */
interface TurnOnText extends DialogText {
  title: string;
}

/** The most characters a line of the card holds at 80 columns (a card of 72, less its border and two columns of padding each side). `turn-on-texts.test.ts` pins it. */
export const CARD_TEXT_MAX = 66;

/**
 * The words of the turn-on dialogs, by feature. Each says what is read and what is kept, and must stay true to the code: the MCP reader returns
 * names and types only, the skills reader folder names only, and the catalog keeps session metadata only (titles included, which can reflect a
 * conversation), never a transcript. Every line is at most `CARD_TEXT_MAX` characters, so it is never cut at 80 columns.
 */
export const TURN_ON_TEXTS: Record<PageFeature, TurnOnText> = {
  mcp: {
    title: "MCP servers",
    heading: "Reading MCP servers is off",
    lines: [
      "To see your servers, Jarbas needs to read the MCP config files",
      "of your checked CLIs. It keeps server names and types only.",
    ],
    question: "Turn it on now?",
  },
  skills: {
    title: "Skills",
    heading: "Reading skills is off",
    lines: [
      "To see your skills, Jarbas needs to list the skill folders",
      "of your checked CLIs. It keeps skill names only.",
    ],
    question: "Turn it on now?",
  },
  sync: {
    title: "Sessions",
    heading: "Reading sessions is off",
    lines: [
      "To see your sessions, Jarbas needs to ask your checked CLIs for",
      "their session lists. It keeps metadata only (titles included),",
      "never transcripts.",
    ],
    question: "Turn it on now?",
  },
};

/** The words of a page when no CLI is checked. Yes opens Settings. */
export const NO_CLI_TEXT: DialogText = {
  heading: "No CLI is checked",
  lines: ["Jarbas needs at least one CLI to show anything here."],
  question: "Open Settings now?",
};
