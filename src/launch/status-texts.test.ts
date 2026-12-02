import { describe, expect, it } from "vitest";
import { SYNC_ERROR_TEXTS, statusWarningText } from "../cli/sync.js";
import { providerSchema } from "../catalog/catalog.js";
import { MCP_TEXTS } from "../inventory/mcp-view.js";
import { TUI_HINT } from "../cli/tui.js";
import { STATUS } from "../tui/app.js";
import { SYNC_TEXTS } from "../tui/sync-line.js";
import { agentLabel } from "../tui/row.js";
import { CLI_NAMES, REFUSALS } from "./command.js";
import { ITERM_TEXTS } from "./iterm.js";
import { UPGRADE_NOTICE } from "../providers/opencode/version.js";
import { OPEN_TEXTS, describeOutcome } from "./open.js";
import { TMUX_TEXTS } from "./tmux.js";

/**
 * The status line is one line of the terminal, and the screen is meant to work at 80 columns. A longer
 * fixed text is cut or wrapped there and loses its meaning (the iTerm2 permission text was 112
 * characters). Every fixed text that can appear on the status line has to fit in 78.
 */
const MAX_STATUS_WIDTH = 78;

const providerNames = Object.values(CLI_NAMES);
const signals = ["SIGHUP", "SIGINT", "SIGQUIT", "SIGTERM", "SIGKILL", "SIGWINCH", "SIGVTALRM", "SIGPROF"] as const;

const texts: [string, string][] = [
  ...Object.entries(REFUSALS).map(([name, text]): [string, string] => [`REFUSALS.${name}`, text]),
  ["OPEN_TEXTS.noDirectory", OPEN_TEXTS.noDirectory],
  ["OPEN_TEXTS.handoffFailed", OPEN_TEXTS.handoffFailed],
  ...Object.entries(OPEN_TEXTS.sessionGone).map(([provider, text]): [string, string] => [`OPEN_TEXTS.sessionGone.${provider}`, text]),
  ...providerNames.map((name): [string, string] => [`OPEN_TEXTS.notFound(${name})`, OPEN_TEXTS.notFound(name)]),
  ...providerNames.flatMap((name): [string, string][] => [
    [`${name} could not be started`, describeOutcome(name, { status: null, signal: null, failed: true })],
    [`${name} exited with code 255`, describeOutcome(name, { status: 255, signal: null, failed: false })],
    ...signals.map((signal): [string, string] => [`${name} ended by ${signal}`, describeOutcome(name, { status: null, signal, failed: false })]),
  ]),
  ...Object.entries(OPEN_TEXTS.unsupported).map(([provider, text]): [string, string] => [`OPEN_TEXTS.unsupported.${provider}`, text]),
  ["UPGRADE_NOTICE (OpenCode)", UPGRADE_NOTICE],
  ["ITERM_TEXTS.notInIterm", ITERM_TEXTS.notInIterm],
  ["ITERM_TEXTS.permission", ITERM_TEXTS.permission],
  ["ITERM_TEXTS.unsupportedPath", ITERM_TEXTS.unsupportedPath],
  ...(["tab", "window"] as const).flatMap((mode): [string, string][] => [
    [`ITERM_TEXTS.opened(${mode})`, ITERM_TEXTS.opened(mode)],
    [`ITERM_TEXTS.failed(${mode})`, ITERM_TEXTS.failed(mode)],
  ]),
  ["TMUX_TEXTS.notInside", TMUX_TEXTS.notInside],
  ["TMUX_TEXTS.notFound", TMUX_TEXTS.notFound],
  ...(["window", "split"] as const).flatMap((mode): [string, string][] => [
    [`TMUX_TEXTS.opened(${mode})`, TMUX_TEXTS.opened(mode)],
    [`TMUX_TEXTS.failed(${mode})`, TMUX_TEXTS.failed(mode)],
  ]),
  ...Object.entries(SYNC_ERROR_TEXTS).map(([name, text]): [string, string] => [`SYNC_ERROR_TEXTS.${name}`, text]),
  ...providerSchema.options.flatMap((provider): [string, string][] => (["empty", "incomplete"] as const).map((kind): [string, string] => [`statusWarningText(${provider}, ${kind})`, statusWarningText({ provider, kind, message: "" })])),
  ["TUI_HINT", TUI_HINT],
  // The sync line on Home: the fixed texts, and the finished one with the longest time and a count no catalog reaches.
  ...Object.entries(SYNC_TEXTS).filter(([, text]) => typeof text === "string").map(([name, text]): [string, string] => [`SYNC_TEXTS.${name}`, String(text)]),
  ["SYNC_TEXTS.finished(23:59, 1 notice)", SYNC_TEXTS.finished("23:59", 1)],
  ["SYNC_TEXTS.finished(23:59, 999999 notices)", SYNC_TEXTS.finished("23:59", 999_999)],
  ...Object.entries(STATUS).map(([name, text]): [string, string] => [`STATUS.${name}`, text]),
  ...Object.entries(MCP_TEXTS).map(([name, text]): [string, string] => [`MCP_TEXTS.${name}`, text]),
  // The per-CLI lines of the MCP block: the agent label, a colon, and the fixed state.
  ...providerSchema.options.flatMap((provider): [string, string][] => (["noFile", "unreadable"] as const).map((state): [string, string] => [`MCP state line (${provider}, ${state})`, `${agentLabel(provider)}: ${MCP_TEXTS[state]}`])),
];

/** The exported text tables, by name: the check below walks every string and function in them. */
const TABLES = { REFUSALS, OPEN_TEXTS, ITERM_TEXTS, TMUX_TEXTS, STATUS, SYNC_ERROR_TEXTS, MCP_TEXTS, SYNC_TEXTS };

/** The path of every string and function in a table, such as `OPEN_TEXTS.sessionGone.codex` or `TMUX_TEXTS.opened`. */
function textPaths(prefix: string, value: unknown): string[] {
  if (typeof value === "string" || typeof value === "function") return [prefix];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) => textPaths(`${prefix}.${key}`, inner));
}

describe("fixed status texts", () => {
  it("covers every text the launch and TUI modules export: each string and function of the tables is in the list that is measured", () => {
    const names = texts.map(([name]) => name);
    const missing = Object.entries(TABLES).flatMap(([table, value]) => textPaths(table, value))
      .filter((path) => !names.some((name) => name === path || name.startsWith(`${path}(`)));
    expect(missing).toEqual([]);
  });

  it("names OpenCode in its refusal and in the upgrade notice, with no ID and no path", () => {
    expect(providerNames).toContain("opencode");
    expect(OPEN_TEXTS.sessionGone.opencode).toBe("Cannot open: this session no longer exists in OpenCode.");
    expect(UPGRADE_NOTICE).toBe("OpenCode 2.0 or newer is needed");
    for (const text of [OPEN_TEXTS.sessionGone.opencode, UPGRADE_NOTICE]) expect(text).not.toMatch(/[/~\\]|ses_/);
  });

  it("has the text for a start in the whole machine, without a path", () => {
    expect(STATUS.noneHere).toBe("No sessions in this folder, so all sessions are shown.");
    expect(texts.map(([name]) => name)).toContain("STATUS.noneHere");
    expect(STATUS.noneHere).not.toMatch(/[/~\\]/);
  });

  it("has a fixed status line text, with only the provider name in it, for every sync warning", () => {
    expect(statusWarningText({ provider: "codex", kind: "empty", message: "the long text for stderr" })).toBe("Sync warning: codex listed no sessions; existing entries were kept.");
    expect(statusWarningText({ provider: "opencode", kind: "incomplete", message: "the long text for stderr" })).toBe("Sync warning: opencode listing incomplete; missing ones were not checked.");
  });

  it("has fixed sync error texts for the status line, without a path", () => {
    expect(Object.keys(SYNC_ERROR_TEXTS)).toEqual(["locked", "failed"]);
    for (const text of Object.values(SYNC_ERROR_TEXTS)) expect(text).not.toMatch(/[/~\\]/);
  });

  it("fits an 80 column status line, for every text", () => {
    for (const [name, text] of texts) expect(text.length, name).toBeLessThanOrEqual(MAX_STATUS_WIDTH);
  });
});
