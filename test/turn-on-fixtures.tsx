import { expect, vi } from "vitest";
import type { Provider } from "../src/catalog/catalog.js";
import type { SetupChoice } from "../src/config/setup.js";
import type { TuiProps } from "../src/tui/app.js";
import { drawApp, onMcp, onSkills } from "./home-app-fixtures.js";
import { enterArea } from "./tui-fixtures.js";

export const CLIS: Provider[] = ["claude-code", "codex"];
export const HINTS = " ←→ choose · enter confirm · esc home";
const blanks = (count: number): string[] => Array.from({ length: count }, () => "");
const TOP = " ╭──────────────────────────────────────────────────────────────────────╮";
const BOTTOM = " ╰──────────────────────────────────────────────────────────────────────╯";
const EMPTY = " │                                                                      │";
const OPTIONS_ROW = " │   ❯ Yes      Not now                                                 │";
/** The fixed failure text of a save that did not work, as a line of the card. */
const FAILED_ROW = " │  The setup could not be saved: the config file could not be used.    │";

/** One page that can ask to turn its feature on: how it is opened, its setup with the feature off, and the whole 80 by 24 frame its prompt draws. */
export interface Page {
  name: string;
  key: string;
  feature: "sync" | "mcp" | "skills";
  off: SetupChoice;
  /** What the saved choice becomes on Yes: the CLIs as they were, the feature added at the end. */
  turnedOn: SetupChoice;
  /** The heading of the card: on a frame, it says the prompt is the screen. */
  heading: string;
  /** The whole frame of the prompt at 80 by 24, line by line. */
  frame: string[];
  isShown: (view: { lines: () => string[] }) => boolean;
}

export const PAGES: Page[] = [
  {
    name: "MCP servers", key: "2", feature: "mcp", off: { clis: CLIS, features: ["sync", "skills"] }, turnedOn: { clis: CLIS, features: ["sync", "skills", "mcp"] },
    heading: "Reading MCP servers is off",
    frame: [
      " MCP servers",
      "",
      TOP,
      " │  Reading MCP servers is off                                          │",
      EMPTY,
      " │  To see your servers, Jarbas needs to read the MCP config files      │",
      " │  of your checked CLIs. It keeps server names and types only.         │",
      EMPTY,
      " │  Turn it on now?                                                     │",
      EMPTY,
      OPTIONS_ROW,
      BOTTOM,
      ...blanks(11),
      HINTS,
    ],
    isShown: onMcp,
  },
  {
    name: "Skills", key: "3", feature: "skills", off: { clis: CLIS, features: ["sync", "mcp"] }, turnedOn: { clis: CLIS, features: ["sync", "mcp", "skills"] },
    heading: "Reading skills is off",
    frame: [
      " Skills",
      "",
      TOP,
      " │  Reading skills is off                                               │",
      EMPTY,
      " │  To see your skills, Jarbas needs to list the skill folders          │",
      " │  of your checked CLIs. It keeps skill names only.                    │",
      EMPTY,
      " │  Turn it on now?                                                     │",
      EMPTY,
      OPTIONS_ROW,
      BOTTOM,
      ...blanks(11),
      HINTS,
    ],
    isShown: onSkills,
  },
  {
    name: "Sessions", key: "1", feature: "sync", off: { clis: CLIS, features: ["mcp", "skills"] }, turnedOn: { clis: CLIS, features: ["mcp", "skills", "sync"] },
    heading: "Reading sessions is off",
    frame: [
      " Sessions",
      "",
      TOP,
      " │  Reading sessions is off                                             │",
      EMPTY,
      " │  To see your sessions, Jarbas needs to ask your checked CLIs for     │",
      " │  their session lists. It keeps metadata only (titles included),      │",
      " │  never transcripts.                                                  │",
      EMPTY,
      " │  Turn it on now?                                                     │",
      EMPTY,
      OPTIONS_ROW,
      BOTTOM,
      ...blanks(10),
      HINTS,
    ],
    isShown: (view) => view.lines()[0] === " Sessions",
  },
];

/** The frame of a page's prompt after a failed save: the failure text under the options, inside the card, one blank line fewer under it. */
export function withFailure(frame: string[]): string[] {
  const at = frame.indexOf(OPTIONS_ROW);
  const trailing = frame.lastIndexOf("", frame.length - 2);
  return [...frame.slice(0, at + 1), FAILED_ROW, ...frame.slice(at + 1, trailing), ...frame.slice(trailing + 1)];
}

/** The frame of any page's prompt when no CLI is checked: its own title, and the card of the no-CLI words. */
export function noCliFrame(page: Page): string[] {
  return [
    page.frame[0] ?? "",
    "",
    TOP,
    " │  No CLI is checked                                                   │",
    EMPTY,
    " │  Jarbas needs at least one CLI to show anything here.                │",
    EMPTY,
    " │  Open Settings now?                                                  │",
    EMPTY,
    OPTIONS_ROW,
    BOTTOM,
    ...blanks(12),
    HINTS,
  ];
}

/** True when the prompt of `page` is on screen: the heading of its card is drawn. */
export const promptShown = (page: Page, view: { lines: () => string[] }): boolean => view.lines().some((line) => line.includes(page.heading));

/** A save that stays pending until the test settles it. */
export function pendingSave() {
  let settle: { done: () => void; fail: () => void } = { done: () => undefined, fail: () => undefined };
  const saveSetup = vi.fn<(choice: SetupChoice) => Promise<void>>(() => new Promise<void>((resolve, reject) => {
    settle = { done: resolve, fail: () => { reject(new Error("Config is locked: /Users/someone/.jarbas/config.json")); } };
  }));
  return { saveSetup, done: () => { settle.done(); }, fail: () => { settle.fail(); } };
}

/** The app on Home with `page`'s feature off, then the real digit key into the page: the prompt, ready for keys. */
export async function openPrompt(page: Page, props: Partial<TuiProps> = {}) {
  const saveSetup = vi.fn<(choice: SetupChoice) => Promise<void>>(async () => undefined);
  const view = drawApp({ setup: page.off, saveSetup, ...props });
  await view.homeLive();
  await enterArea(view, view.tree, page.key);
  await vi.waitFor(() => { expect(promptShown(page, view)).toBe(true); });
  return { ...view, saveSetup };
}

