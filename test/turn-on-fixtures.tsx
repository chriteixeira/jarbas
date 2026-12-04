import { expect, vi } from "vitest";
import type { Provider } from "../src/catalog/catalog.js";
import type { SetupChoice } from "../src/config/setup.js";
import type { TuiProps } from "../src/tui/app.js";
import { drawApp, onMcp, onSkills } from "./home-app-fixtures.js";
import { enterArea } from "./tui-fixtures.js";

export const CLIS: Provider[] = ["claude-code", "codex"];
export const blanks = (count: number): string[] => Array.from({ length: count }, () => "");
export const HINTS = " enter turn on · esc home";

/** One page that can ask to turn its feature on: how it is opened, its setup with the feature off, what the prompt draws at 80 by 24, and how to tell the page is the screen. */
export interface Page {
  name: string;
  key: string;
  feature: "sync" | "mcp" | "skills";
  off: SetupChoice;
  /** What the saved choice becomes on Enter: the CLIs as they were, the feature added at the end. */
  turnedOn: SetupChoice;
  prompt: string[];
  isShown: (view: { lines: () => string[] }) => boolean;
}

export const PAGES: Page[] = [
  {
    name: "MCP servers", key: "2", feature: "mcp", off: { clis: CLIS, features: ["sync", "skills"] }, turnedOn: { clis: CLIS, features: ["sync", "skills", "mcp"] },
    prompt: [" MCP servers", "", " Reading MCP servers is off.", " Turn it on? Jarbas reads the MCP config files of your checked CLIs:", " server names and types only."],
    isShown: onMcp,
  },
  {
    name: "Skills", key: "3", feature: "skills", off: { clis: CLIS, features: ["sync", "mcp"] }, turnedOn: { clis: CLIS, features: ["sync", "mcp", "skills"] },
    prompt: [" Skills", "", " Reading skills is off.", " Turn it on? Jarbas lists the skill folders of your checked CLIs:", " skill names only."],
    isShown: onSkills,
  },
  {
    name: "Sessions", key: "1", feature: "sync", off: { clis: CLIS, features: ["mcp", "skills"] }, turnedOn: { clis: CLIS, features: ["mcp", "skills", "sync"] },
    prompt: [" Sessions", "", " Syncing sessions is off.", " Turn it on? Jarbas asks your checked CLIs for their session lists", " and keeps session metadata only (titles included), never transcripts."],
    isShown: (view) => view.lines()[0] === " Sessions",
  },
];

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
  await vi.waitFor(() => { expect(view.lines()[2]).toBe(page.prompt[2]); });
  return { ...view, saveSetup };
}

