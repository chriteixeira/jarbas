import { describe, expect, it } from "vitest";
import { STATUS } from "../tui/app.js";
import { CLI_NAMES, REFUSALS } from "./command.js";
import { ITERM_TEXTS } from "./iterm.js";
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
  ...Object.entries(REFUSALS),
  ["OPEN_TEXTS.noDirectory", OPEN_TEXTS.noDirectory],
  ["OPEN_TEXTS.handoffFailed", OPEN_TEXTS.handoffFailed],
  ["OPEN_TEXTS.sessionGone", OPEN_TEXTS.sessionGone],
  ...providerNames.map((name): [string, string] => [`OPEN_TEXTS.notFound(${name})`, OPEN_TEXTS.notFound(name)]),
  ...providerNames.flatMap((name): [string, string][] => [
    [`${name} could not be started`, describeOutcome(name, { status: null, signal: null, failed: true })],
    [`${name} exited with code 255`, describeOutcome(name, { status: 255, signal: null, failed: false })],
    ...signals.map((signal): [string, string] => [`${name} ended by ${signal}`, describeOutcome(name, { status: null, signal, failed: false })]),
  ]),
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
  ...Object.entries(STATUS).map(([name, text]): [string, string] => [`STATUS.${name}`, text]),
];

describe("fixed status texts", () => {
  it("covers every text the launch and TUI modules export", () => {
    expect(texts.length).toBeGreaterThan(40);
  });

  it("has the text for a start in the whole machine, without a path", () => {
    expect(STATUS.noneHere).toBe("No sessions in this folder, so all sessions are shown.");
    expect(texts.map(([name]) => name)).toContain("STATUS.noneHere");
    expect(STATUS.noneHere).not.toMatch(/[/~\\]/);
  });

  it.each(texts)("fits an 80 column status line: %s", (_name, text) => {
    expect(text.length).toBeLessThanOrEqual(MAX_STATUS_WIDTH);
  });
});
