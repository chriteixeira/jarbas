import { describe, expect, it } from "vitest";
import { NOTHING_TO_SYNC, NOT_SET_UP, SYNC_ERROR_TEXTS, statusWarningText } from "./cli/sync.js";
import { providerSchema } from "./catalog/catalog.js";
import { MCP_TEXTS } from "./inventory/mcp/mcp-view.js";
import type { McpRowType } from "./inventory/mcp/mcp-view.js";
import { SKILLS_PROVIDERS } from "./inventory/skills/skills-read.js";
import type { Skill, SkillSource } from "./inventory/skills/skills-read.js";
import type { SkillRow } from "./inventory/skills/skills-view.js";
import { SKILLS_TEXTS, mergeSkills } from "./inventory/skills/skills-view.js";
import { TUI_HINT } from "./cli/tui.js";
import { STATUS } from "./tui/app.js";
import { AREAS } from "./tui/lib/areas.js";
import { visibleText } from "./tui/components/code-spans.js";
import { DETAILS_MAX_WIDTH, TEXT_MAX_WIDTH } from "./tui/components/description.js";
import { CARD_TEXT_MAX, NO_CLI_TEXT, TURN_ON_TEXTS } from "./tui/components/turn-on-texts.js";
import { ALREADY_RUNNING_OPTIONS, ALREADY_RUNNING_TEXT } from "./tui/screens/sessions/running-texts.js";
import { JUMP_LABEL } from "./tui/screens/sessions/open-targets.js";
import { EMPTY_TEXTS } from "./tui/screens/sessions/empty-texts.js";
import { CREATE_ROW, RESTORE_ROW, SETUP_ITEMS, SETUP_TEXTS } from "./tui/screens/setup/setup-items.js";
import { TYPE_TEXTS, mcpTexts } from "./tui/screens/areas/mcp/mcp-texts.js";
import { skillTexts } from "./tui/screens/areas/skills/skills-texts.js";
import { SYNC_TEXTS } from "./tui/screens/home/sync-line.js";
import { UPDATE_TEXTS, newOptionsLine } from "./tui/screens/home/home-lines.js";
import { DEFAULT_WHEN_NOT_OFFERED, OPTIONS } from "./config/setup.js";
import { UPDATE_COMMANDS } from "./update/install-method.js";
import { agentLabel } from "./tui/lib/row.js";
import { CLI_NAMES, REFUSALS } from "./launch/command.js";
import { ITERM_TEXTS } from "./launch/iterm.js";
import { UPGRADE_NOTICE } from "./providers/opencode/version.js";
import { OPEN_TEXTS, describeOutcome } from "./launch/open.js";
import { TMUX_TEXTS } from "./launch/tmux.js";
import { OVERVIEW_TEXTS } from "./tui/screens/agent/agent-texts.js";
import { BAR_CELLS } from "./tui/screens/agent/agent-layout.js";
import { AGENTS, agentTexts } from "./tui/lib/agents.js";
import { cliName } from "./tui/lib/row.js";
import { SPINNER_FRAMES } from "./tui/hooks/use-spinner.js";
import { ACCOUNT_PROVIDERS } from "./providers/account.js";
import type { AccountProvider } from "./providers/account.js";
import { LIMIT_LINE_TEXTS, limitWarning } from "./tui/lib/limits.js";
import { rowSegments, tableShape } from "./tui/screens/home/cli-table.js";
import { BACKUP_TEXTS } from "./backup/texts.js";
import { RESTORE_TEXTS } from "./tui/screens/areas/restore/restore-texts.js";
import { CREATE_TEXTS } from "./tui/screens/areas/create/create-texts.js";

/**
 * The status line is one line of the terminal, and the screen is meant to work at 80 columns. A longer
 * fixed text is cut or wrapped there and loses its meaning (the iTerm2 permission text was 112
 * characters). Every fixed text that can appear on the status line has to fit in 78.
 */
const MAX_STATUS_WIDTH = 78;

const providerNames = Object.values(CLI_NAMES);
const signals = ["SIGHUP", "SIGINT", "SIGQUIT", "SIGTERM", "SIGKILL", "SIGWINCH", "SIGVTALRM", "SIGPROF"] as const;

/** An overview line as it is drawn: the label column (as wide as the widest label) and two spaces, then the value. */
const overviewWidth = Math.max(...Object.values(OVERVIEW_TEXTS.labels).map((label) => label.length));
const overviewValue = (value: string): string => `${"MCP servers".padEnd(overviewWidth)}  ${value}`;
/** Every string of the overview table, by its path, each as it is drawn: a value with the label column before it. */
const overviewStrings = (prefix: string, value: unknown): [string, string][] => {
  if (typeof value === "string") return [[prefix, prefix.startsWith("OVERVIEW_TEXTS.labels.") ? value : overviewValue(value)]];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) => overviewStrings(`${prefix}.${key}`, inner));
};

/**
 * The widest row of Home's CLI table for `provider` in its framed Agents panel at 80 columns (76 inside the borders, less the rows' two mark columns):
 * both windows full with their resets, a failed refresh, and a long version.
 */
function widestHomeRow(provider: AccountProvider): string {
  const full = { label: "", percent: 100, level: "critical" as const, reset: "30/12" };
  const limit = { provider, failed: "23:59", windows: [{ ...full, label: LIMIT_LINE_TEXTS.windows.fiveHours }, { ...full, label: LIMIT_LINE_TEXTS.windows.week }] };
  const { agent, status, rest } = rowSegments({ provider, installed: "yes", version: "0.168.0-alpha.12", sessions: 99999 }, limit, tableShape(74, [limit]));
  return agent + status + rest.map((segment) => segment.text).join("");
}

/** The widest piece of the Sessions usage warning for `provider`: its weekly window full, with a reset date. */
function widestWarningPiece(provider: AccountProvider): string {
  const week = { label: LIMIT_LINE_TEXTS.windows.week, percent: 100, level: "critical" as const, reset: "30/12" };
  return limitWarning([{ provider, windows: [week] }], 200).map((segment) => segment.text).join("");
}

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
  ["NOT_SET_UP", NOT_SET_UP],
  ["NOTHING_TO_SYNC", NOTHING_TO_SYNC],
  ...Object.entries(SETUP_TEXTS).map(([name, text]): [string, string] => [`SETUP_TEXTS.${name}`, text]),
  // The sync line on Home: the fixed texts, and the finished one with the longest time and a count no catalog reaches.
  ...Object.entries(SYNC_TEXTS).filter(([, text]) => typeof text === "string").map(([name, text]): [string, string] => [`SYNC_TEXTS.${name}`, String(text)]),
  ["SYNC_TEXTS.finished(23:59, 1 notice)", SYNC_TEXTS.finished("23:59", 1)],
  ["SYNC_TEXTS.finished(23:59, 999999 notices)", SYNC_TEXTS.finished("23:59", 999_999)],
  ...Object.entries(STATUS).map(([name, text]): [string, string] => [`STATUS.${name}`, text]),
  // The line of an empty Sessions box. It is drawn as plain text, so it carries no backtick.
  ...Object.entries(EMPTY_TEXTS).map(([name, text]): [string, string] => [`EMPTY_TEXTS.${name}`, text]),
  // The update line on Home, with a version longer than any Jarbas will reach soon, alone and with each command.
  ["UPDATE_TEXTS.available(999.999.999)", UPDATE_TEXTS.available("999.999.999")],
  ...Object.values(UPDATE_COMMANDS).map((command): [string, string] => [`UPDATE_TEXTS.withCommand(999.999.999, ${command})`, UPDATE_TEXTS.withCommand("999.999.999", command)]),
  // The new options line on Home with every option that can be named (an update added it and it starts checked), the longest it gets.
  ["newOptionsLine(every option on by default)", newOptionsLine(OPTIONS.filter((option) => DEFAULT_WHEN_NOT_OFFERED[option]))],
  // The turn-on dialogs: the title, heading, each line, and question of every page, and the same words of the no-CLI page.
  ...Object.entries(TURN_ON_TEXTS).flatMap(([feature, { title, heading, lines, question }]): [string, string][] => [
    [`TURN_ON_TEXTS.${feature}.title`, title],
    [`TURN_ON_TEXTS.${feature}.heading`, heading],
    ...lines.map((line, index): [string, string] => [`TURN_ON_TEXTS.${feature}.lines.${index}`, line]),
    [`TURN_ON_TEXTS.${feature}.question`, question],
  ]),
  ["NO_CLI_TEXT.heading", NO_CLI_TEXT.heading],
  ...NO_CLI_TEXT.lines.map((line, index): [string, string] => [`NO_CLI_TEXT.lines.${index}`, line]),
  ["NO_CLI_TEXT.question", NO_CLI_TEXT.question],
  // The question before a second copy of a running session opens: the title, heading, each line, and question.
  ["JUMP_LABEL", JUMP_LABEL],
  ["ALREADY_RUNNING_TEXT.title", ALREADY_RUNNING_TEXT.title],
  ["ALREADY_RUNNING_TEXT.heading", ALREADY_RUNNING_TEXT.heading],
  ...ALREADY_RUNNING_TEXT.lines.map((line, index): [string, string] => [`ALREADY_RUNNING_TEXT.lines.${index}`, line]),
  ["ALREADY_RUNNING_TEXT.question", ALREADY_RUNNING_TEXT.question],
  ...Object.entries(MCP_TEXTS).map(([name, text]): [string, string] => [`MCP_TEXTS.${name}`, text]),
  // The per-CLI lines of the MCP block: the agent label, a colon, and the fixed state.
  ...providerSchema.options.flatMap((provider): [string, string][] => (["noFile", "unreadable", "off"] as const).map((state): [string, string] => [`MCP state line (${provider}, ${state})`, `${agentLabel(provider)}: ${MCP_TEXTS[state]}`])),
  ...Object.entries(SKILLS_TEXTS).map(([name, text]): [string, string] => [`SKILLS_TEXTS.${name}`, text]),
  // The per-CLI lines of the Skills area: the agent label, a colon, and the fixed state.
  ...SKILLS_PROVIDERS.flatMap((provider): [string, string][] => (["unreadable", "off"] as const).map((state): [string, string] => [`Skills state line (${provider}, ${state})`, `${agentLabel(provider)}: ${SKILLS_TEXTS[state]}`])),
  // An agent's overview: every fixed value with the label column before it, the counts no machine reaches, and the note of each CLI.
  ...overviewStrings("OVERVIEW_TEXTS", OVERVIEW_TEXTS),
  ["OVERVIEW_TEXTS.skillsPartly(999999)", overviewValue(OVERVIEW_TEXTS.skillsPartly(999_999))],
  ["OVERVIEW_TEXTS.sessions(999999, 31/12/26 23:59)", overviewValue(OVERVIEW_TEXTS.sessions(999_999, "31/12/26 23:59"))],
  ...AGENTS.map((provider): [string, string] => [`OVERVIEW_TEXTS.notChecked(${provider})`, OVERVIEW_TEXTS.notChecked(cliName(provider))]),
  // The overview's status line: the spinner and a space before each text that runs, and the failure on its own.
  ...Object.entries(OVERVIEW_TEXTS.status).filter(([, text]) => typeof text === "string").map(([name, text]): [string, string] => [`OVERVIEW_TEXTS.status.${name} with its spinner`, `${SPINNER_FRAMES[0]} ${String(text)}`]),
  ...ACCOUNT_PROVIDERS.map((provider): [string, string] => [`OVERVIEW_TEXTS.status.account(${provider}) with its spinner`, `${SPINNER_FRAMES[0]} ${OVERVIEW_TEXTS.status.account(cliName(provider))}`]),
  ["OVERVIEW_TEXTS.accountFailed on the status line", OVERVIEW_TEXTS.accountFailed],
  ["OVERVIEW_TEXTS.refreshFailed(23:59, 23:59) on the status line", OVERVIEW_TEXTS.refreshFailed("23:59", "23:59")],
  // The usage limit cells of Home's CLI table and the Sessions warning: each fixed word, and the widest Home row as drawn at 80 columns (both windows full with their resets, a failed refresh).
  ["LIMIT_LINE_TEXTS.windows.fiveHours", LIMIT_LINE_TEXTS.windows.fiveHours],
  ["LIMIT_LINE_TEXTS.windows.week", LIMIT_LINE_TEXTS.windows.week],
  ["LIMIT_LINE_TEXTS.share(100)", LIMIT_LINE_TEXTS.share(100)],
  ["LIMIT_LINE_TEXTS.reset(30/12)", LIMIT_LINE_TEXTS.reset("30/12")],
  ["LIMIT_LINE_TEXTS.shortReset(30/12)", LIMIT_LINE_TEXTS.shortReset("30/12")],
  ["LIMIT_LINE_TEXTS.failed", LIMIT_LINE_TEXTS.failed],
  ["LIMIT_LINE_TEXTS.separator", LIMIT_LINE_TEXTS.separator],
  ...ACCOUNT_PROVIDERS.map((provider): [string, string] => [`Home CLI table row (${provider}) at 80 columns`, widestHomeRow(provider)]),
  // The Sessions usage warning: one piece, a full window with its reset date (several are joined and fitted to the width when drawn).
  ...ACCOUNT_PROVIDERS.map((provider): [string, string] => [`Sessions limit warning (${provider}), one window`, widestWarningPiece(provider)]),
  // The account (Claude Code, Codex): the identity is data (cut to the width when drawn), measured here with a common size; a limit line with its bar is the widest fixed part.
  ["OVERVIEW_TEXTS.identity(email, workspace)", overviewValue(OVERVIEW_TEXTS.identity("first.last@example.com", "Example workspace"))],
  ["OVERVIEW_TEXTS.windows.hours(23)", OVERVIEW_TEXTS.windows.hours(23)],
  ["OVERVIEW_TEXTS.windows.days(366)", OVERVIEW_TEXTS.windows.days(366)],
  ["OVERVIEW_TEXTS.windows.position(2)", OVERVIEW_TEXTS.windows.position(2)],
  ["OVERVIEW_TEXTS.usage(100, 23:59) with its bar", overviewValue(`${"█".repeat(BAR_CELLS)}  ${OVERVIEW_TEXTS.usage(100, "23:59")}`)],
  // Claude Code's per-model window: its label is wider than the fixed labels, so the label column is that wide when it shows.
  ["OVERVIEW_TEXTS.windows.model(Weekly, sonnet) with its bar", `${OVERVIEW_TEXTS.windows.model(OVERVIEW_TEXTS.windows.weekly, "sonnet")}  ${"█".repeat(BAR_CELLS)}  ${OVERVIEW_TEXTS.usage(100, "23:59")}`],
  // `jarbas backup`: every fixed line, each with a system error code where it has a place for one, and the last summary lines with a size and a common file name.
  ...Object.entries(BACKUP_TEXTS).filter(([, text]) => typeof text === "string").map(([name, text]): [string, string] => [`BACKUP_TEXTS.${name}`, String(text)]),
  ...(["create", "read"] as const).flatMap((group) => Object.entries(BACKUP_TEXTS[group]).map(([name, text]): [string, string] => [`BACKUP_TEXTS.${group}.${name}`, typeof text === "string" ? text : text(" (EACCES)")])),
  ["BACKUP_TEXTS.written(999.9 MB, jarbas-backup-2026-12-16.jbk)", BACKUP_TEXTS.written("999.9 MB", "jarbas-backup-2026-12-16.jbk")],
  ["BACKUP_TEXTS.verified(999.9 MB, jarbas-backup-2026-12-16.jbk)", BACKUP_TEXTS.verified("999.9 MB", "jarbas-backup-2026-12-16.jbk")],
  // `backup list` and `restore`: the fixed lines, and each line with a folder measured with a one-character folder (a folder is data, as long as it is).
  ...(["list", "restore"] as const).flatMap((group) => Object.entries(BACKUP_TEXTS[group]).filter(([, text]) => typeof text === "string").map(([name, text]): [string, string] => [`BACKUP_TEXTS.${group}.${name}`, String(text)])),
  ["BACKUP_TEXTS.list.project(x, 99999, 999.9 MB)", BACKUP_TEXTS.list.project("x", 99999, "999.9 MB")],
  ["BACKUP_TEXTS.list.noFolder(99999)", BACKUP_TEXTS.list.noFolder(99999)],
  // The disclaimer: each sentence is a line of the Restore area (the CLI prints them as one line), measured with the longest names the stores have.
  ["BACKUP_TEXTS.disclaimer.holds(Codex, OpenCode and Jarbas)", BACKUP_TEXTS.disclaimer.holds("Codex, OpenCode and Jarbas")],
  ["BACKUP_TEXTS.disclaimer.only(Claude Code)", BACKUP_TEXTS.disclaimer.only("Claude Code")],
  // The short form on the Restore area's status line: each sentence alone (the line is cut at the width; `texts.test.ts` pins what stays whole at 80).
  ["BACKUP_TEXTS.status.only(Claude Code)", BACKUP_TEXTS.status.only("Claude Code")],
  ["BACKUP_TEXTS.status.also(Codex, OpenCode, Jarbas)", BACKUP_TEXTS.status.also("Codex, OpenCode, Jarbas")],
  ["BACKUP_TEXTS.status.none(Codex, OpenCode, Jarbas)", BACKUP_TEXTS.status.none("Codex, OpenCode, Jarbas")],
  ["BACKUP_TEXTS.status.noFolder(99999)", BACKUP_TEXTS.status.noFolder(99999)],
  ["BACKUP_TEXTS.restore.moved(x, y)", BACKUP_TEXTS.restore.moved("x", "y")],
  ["BACKUP_TEXTS.restore.project(x, 99999, 999.9 MB, 99999) with skipped(99999)", BACKUP_TEXTS.restore.project("x", 99999, "999.9 MB", 99999) + BACKUP_TEXTS.restore.skipped(99999)],
  ["BACKUP_TEXTS.restore.skipped(99999)", BACKUP_TEXTS.restore.skipped(99999)],
  ["BACKUP_TEXTS.restore.total(99999, 999.9 MB, 99999) with skipped(99999)", BACKUP_TEXTS.restore.total(99999, "999.9 MB", 99999) + BACKUP_TEXTS.restore.skipped(99999)],
  ["BACKUP_TEXTS.restore.write-failed( (EACCES))", BACKUP_TEXTS.restore["write-failed"](" (EACCES)")],
  // The Restore area: every fixed line, the lines with a number measured with a count no backup reaches, and the confirm dialog's card lines (checked below at 66).
  ...Object.entries(RESTORE_TEXTS).filter(([, text]) => typeof text === "string").map(([name, text]): [string, string] => [`RESTORE_TEXTS.${name}`, String(text)]),
  ...Object.entries(RESTORE_TEXTS.enter).map(([name, text]): [string, string] => [`RESTORE_TEXTS.enter.${name}`, text]),
  ["RESTORE_TEXTS.button(99999)", RESTORE_TEXTS.button(99999)],
  ["RESTORE_TEXTS.foldersFound(20)", RESTORE_TEXTS.foldersFound(20)],
  ["RESTORE_TEXTS.search.heading(1)", RESTORE_TEXTS.search.heading(1)],
  ["RESTORE_TEXTS.search.heading(99999)", RESTORE_TEXTS.search.heading(99999)],
  ...RESTORE_TEXTS.search.lines.map((line, index): [string, string] => [`RESTORE_TEXTS.search.lines.${index}`, line]),
  ["RESTORE_TEXTS.search.question", RESTORE_TEXTS.search.question],
  ["RESTORE_TEXTS.checked(99999, 99999)", RESTORE_TEXTS.checked(99999, 99999)],
  ["RESTORE_TEXTS.confirm.heading(99999)", RESTORE_TEXTS.confirm.heading(99999)],
  ...RESTORE_TEXTS.confirm.lines.map((line, index): [string, string] => [`RESTORE_TEXTS.confirm.lines.${index}`, line]),
  ["RESTORE_TEXTS.confirm.question", RESTORE_TEXTS.confirm.question],
  // The Create page: every fixed line, and the confirm dialog's card lines (checked below at 66).
  ...Object.entries(CREATE_TEXTS).filter(([, text]) => typeof text === "string").map(([name, text]): [string, string] => [`CREATE_TEXTS.${name}`, String(text)]),
  ...Object.entries(CREATE_TEXTS.enter).map(([name, text]): [string, string] => [`CREATE_TEXTS.enter.${name}`, text]),
  ["CREATE_TEXTS.confirm.heading", CREATE_TEXTS.confirm.heading],
  ...CREATE_TEXTS.confirm.lines.map((line, index): [string, string] => [`CREATE_TEXTS.confirm.lines.${index}`, line]),
  ["CREATE_TEXTS.confirm.question", CREATE_TEXTS.confirm.question],
];

/** The exported text tables, by name: the check below walks every string and function in them. */
const TABLES = { REFUSALS, OPEN_TEXTS, ITERM_TEXTS, TMUX_TEXTS, STATUS, EMPTY_TEXTS, SYNC_ERROR_TEXTS, MCP_TEXTS, SKILLS_TEXTS, SYNC_TEXTS, SETUP_TEXTS, TURN_ON_TEXTS, NO_CLI_TEXT, ALREADY_RUNNING_TEXT, UPDATE_TEXTS, OVERVIEW_TEXTS, LIMIT_LINE_TEXTS, BACKUP_TEXTS, RESTORE_TEXTS, CREATE_TEXTS };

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

  it("names no path in an agent's overview but the two config files the MCP servers texts already name", () => {
    const allowed = new Set(["~/.claude.json", "~/.codex/config.toml"]);
    const overview = texts.filter(([name]) => name.startsWith("OVERVIEW_TEXTS"));
    expect(overview.length).toBeGreaterThan(20);
    for (const [name, text] of overview) {
      for (const found of text.match(/~\/[^\s,;)]*/g) ?? []) expect(allowed.has(found), `${name}: ${found}`).toBe(true);
      expect(text.replace(/~\/\S+/g, ""), name).not.toMatch(/\/[A-Za-z._]|\\/);
    }
    expect(Object.values(OVERVIEW_TEXTS.config)).toEqual(["~/.claude.json", "~/.codex/config.toml"]);
  });

  it("has the fixed texts of Enter on a running session: the two results of the switch, and the question in the card at 80 columns", () => {
    expect(STATUS.switched).toBe("Switched to the running session.");
    expect(STATUS.switchFailed).toBe("Cannot switch to the running session.");
    expect(STATUS.notRunning).toBe("This session is no longer running.");
    expect(STATUS.cannotSwitch).toBe("Jarbas cannot switch to the terminal where it runs.");
    expect(STATUS.cannotSwitch).toBe(ALREADY_RUNNING_TEXT.lines[0]);
    expect(JUMP_LABEL).toBe("Session already running. Jump to it");
    expect(ALREADY_RUNNING_TEXT.question).toBe("This session is already running. Open another copy?");
    expect(ALREADY_RUNNING_OPTIONS.map((option) => option.label)).toEqual(["Yes", "No"]);
    for (const line of [ALREADY_RUNNING_TEXT.heading, ...ALREADY_RUNNING_TEXT.lines, ALREADY_RUNNING_TEXT.question]) {
      expect(line.length, line).toBeLessThanOrEqual(CARD_TEXT_MAX);
      expect(line, line).not.toContain("\u2014");
    }
  });

  it("fits the Restore confirm dialog's and search question's, and the Create confirm dialog's, heading, lines, and question in the card at 80 columns, with no em dash", () => {
    const search = RESTORE_TEXTS.search;
    const create = CREATE_TEXTS.confirm;
    for (const line of [
      RESTORE_TEXTS.confirm.heading(99999), ...RESTORE_TEXTS.confirm.lines, RESTORE_TEXTS.confirm.question, search.heading(1), search.heading(99999), ...search.lines, search.question,
      create.heading, ...create.lines, create.question,
    ]) {
      expect(line.length, line).toBeLessThanOrEqual(CARD_TEXT_MAX);
      expect(line, line).not.toContain("\u2014");
    }
  });

  it("draws the empty Sessions texts as plain text, so none carries a backtick, and points to r for a sync", () => {
    for (const [name, text] of Object.entries(EMPTY_TEXTS)) expect(text, name).not.toContain("`");
    expect(EMPTY_TEXTS.noSessions).toBe("No sessions. Press r to sync.");
  });

  it("fits an 80 column status line, for every text", () => {
    for (const [name, text] of texts) expect(text.length, name).toBeLessThanOrEqual(MAX_STATUS_WIDTH);
  });

  describe("the short and details texts of the CLIs, the features, and the areas", () => {
    /** Every row a Skills area can have: each CLI has none or a set of its own sources (Claude Code own and synced, Codex own and built-in), and at least one has some. */
    const claudeSets: SkillSource[][] = [[], ["own"], ["synced"], ["own", "synced"]];
    const codexSets: SkillSource[][] = [[], ["own"], ["built-in"], ["own", "built-in"]];
    const rowOf = (skills: Skill[]): SkillRow => {
      const [row] = mergeSkills(skills);
      if (row === undefined) throw new Error("no row");
      return row;
    };
    const rows = claudeSets.flatMap((own) => codexSets.map((bundled) => ({ own, bundled }))).filter(({ own, bundled }) => own.length + bundled.length > 0).map(({ own, bundled }) => ({
      name: `skill row claude=${own.join("+") || "-"} codex=${bundled.join("+") || "-"}`,
      row: rowOf([...own.map((source): Skill => ({ provider: "claude-code", name: "x", source })), ...bundled.map((source): Skill => ({ provider: "codex", name: "x", source }))]),
    }));

    /** Every row an MCP servers area can have: each type, with Codex's switch off and not. */
    const mcpRows = (Object.keys(TYPE_TEXTS) as McpRowType[]).flatMap((type) => [false, true].map((off) => ({
      name: `mcp row ${type}${off ? " switched off in codex" : ""}`,
      texts: mcpTexts({ name: "x", type, agents: [{ provider: "claude-code", disabled: false }, { provider: "codex", disabled: off }] }),
    })));

    /** Every item with a text: its name, and its short and details lines. */
    const items = [
      ...SETUP_ITEMS.map((item) => ({ name: item.kind === "cli" ? `cli ${item.provider}` : item.kind === "feature" ? `feature ${item.feature}` : item.kind, texts: item.texts })),
      { name: "settings create", texts: CREATE_ROW.texts },
      { name: "settings restore", texts: RESTORE_ROW.texts },
      ...AREAS.map((area) => ({ name: `area ${area.id}`, texts: area.texts })),
      ...AGENTS.map((provider) => ({ name: `agent ${provider}`, texts: agentTexts(provider) })),
      ...rows.map(({ name, row }) => ({ name, texts: skillTexts(row) })),
      ...mcpRows,
    ];

    it("has a text for every CLI of the catalog, the five features, Sync on start, Check for updates, Settings' Create and Restore rows, every area, and every set of skill sources, and every MCP type with and without the switch, in the order the screens draw them", () => {
      expect(items.map((item) => item.name)).toEqual([
        "cli claude-code", "cli codex", "cli opencode", "feature sync", "feature mcp", "feature skills", "feature running", "feature limits", "sync-on-start", "check-updates", "settings create", "settings restore", "area sessions", "area mcp", "area skills", "area settings",
        "agent claude-code", "agent codex", "agent opencode",
        ...rows.map(({ name }) => name),
        ...mcpRows.map(({ name }) => name),
      ]);
      expect(rows).toHaveLength(15); // Four sets for Claude Code and four for Codex, less the one with neither.
      expect(mcpRows).toHaveLength(14); // Seven types, with the switch off and not.
    });

    it("gives every item exactly one short line, which is not empty, and a details text that is not empty", () => {
      for (const { name, texts } of items) {
        expect(typeof texts.short, name).toBe("string");
        expect(texts.short, name).not.toBe("");
        expect(texts.short, name).not.toContain("\n");
        expect(texts.details.length, name).toBeGreaterThan(0);
      }
    });

    it("fits every short line in 78 characters (whole at 80 columns with the indent), and every details line in 76 (whole inside the popup's frame), counting the visible text: the backticks of a code span are not drawn", () => {
      expect(TEXT_MAX_WIDTH).toBe(MAX_STATUS_WIDTH);
      expect(DETAILS_MAX_WIDTH).toBe(76);
      for (const { name, texts } of items) {
        expect(visibleText(texts.short).length, `${name}: ${texts.short}`).toBeLessThanOrEqual(TEXT_MAX_WIDTH);
        for (const line of texts.details) expect(visibleText(line).length, `${name}: ${line}`).toBeLessThanOrEqual(DETAILS_MAX_WIDTH);
      }
    });

    it("pairs every backtick of a text, so none is drawn and none is left over", () => {
      for (const { name, texts } of items) {
        for (const line of [texts.short, ...texts.details]) {
          expect((line.match(/`/g) ?? []).length % 2, `${name}: ${line}`).toBe(0);
          expect(visibleText(line), `${name}: ${line}`).not.toContain("`");
        }
      }
    });

    it("never carries a path other than the fixed names of the files Jarbas reads or writes, and never a user name", () => {
      const allowed = new Set([
        "~/.codex", "~/.claude.json", "~/.codex/config.toml", "~/.jarbas/catalog.json", "~/.jarbas/config.json",
        "~/.claude/skills", "~/.claude/skills/synced", "~/.agents/skills", "~/.codex/skills", "~/.codex/skills/.system",
      ]);
      for (const { name, texts } of items) {
        for (const line of [texts.short, ...texts.details].map(visibleText)) {
          for (const found of line.match(/~\/[^\s,;)]*/g) ?? []) expect(allowed.has(found.replace(/[.:]$/, "")), `${name}: ${found}`).toBe(true);
          expect(line, name).not.toMatch(/\/Users\/|\/home\/|[A-Za-z]:\\/);
        }
      }
    });

    it("keeps the one risky fact of Codex and of OpenCode in the short text, and the facts of the old consent texts in the details", () => {
      const codex = SETUP_ITEMS.find((item) => item.kind === "cli" && item.provider === "codex")?.texts;
      const opencode = SETUP_ITEMS.find((item) => item.kind === "cli" && item.provider === "opencode")?.texts;
      const settings = AREAS.find((area) => area.id === "settings")?.texts.details.join(" ");
      expect(settings).toContain("except that opening a session always starts its CLI");
      expect(codex?.short).toContain("may update its own files in ~/.codex");
      expect(opencode?.short).toContain("may upgrade its database to 2.x");
      const claude = SETUP_ITEMS.find((item) => item.kind === "cli" && item.provider === "claude-code")?.texts;
      const has = (texts: { details: readonly string[] } | undefined, phrases: string[]): void => {
        const text = (texts?.details ?? []).join(" ");
        for (const phrase of phrases) expect(text, phrase).toContain(phrase);
      };
      has(claude, ["listSessions", "beginning and end", "metadata only", "/rename", "does not copy transcripts", "starts the local `claude` program once with --version", "when you press r"]);
      has(codex, ["app-server mode with plugins", "does not read", "housekeeping files in ~/.codex", "No prompt is sent and no model is called", "never saves the preview", "Archived Codex sessions are not", "starts `codex` once with --version"]);
      has(opencode, ["first once with --version", "any `opencode` found on your PATH", "--standalone", "private server", "opens no port", "upgrade its database to", "No prompt is sent and no model is called", "cannot compare it with the first", "ACP, SDK", "child (subagent) sessions", "starts `opencode` once with --version"]);
      const mcp = SETUP_ITEMS.find((item) => item.kind === "feature" && item.feature === "mcp")?.texts;
      has(mcp, ["~/.claude.json", "~/.codex/config.toml", "server names and types", "never shows or stores commands, URLs, or secrets", "never changes those files"]);
      const skills = SETUP_ITEMS.find((item) => item.kind === "feature" && item.feature === "skills")?.texts;
      has(skills, ["~/.claude/skills", "~/.claude/skills/synced", "~/.agents/skills", "~/.codex/skills", "~/.codex/skills/.system", "CLAUDE_CONFIG_DIR", "CODEX_HOME", "only lists folders", "SKILL.md", "never opens a skill file", "never changes anything"]);
      expect(skills?.short).toContain("opens no skill file");
      const running = SETUP_ITEMS.find((item) => item.kind === "feature" && item.feature === "running")?.texts;
      expect(running?.short).toBe("Starts `claude agents --json` to mark the Claude Code sessions running now.");
      has(running, [
        "Claude Code only for now", "starts the local `claude` program with `agents --json`", "when the terminal UI starts", "each time you open Sessions from Home",
        "when you press r", "No prompt is sent and no model is called", "uses only the session ID, the process ID, and the status", "Nothing is stored", "`jarbas list` never ask",
        "when you press Enter on a running session", "asks the system which terminal it uses", "(`ps`), then tmux for its panes or iTerm2 for its tabs, to switch to it",
      ]);
      const limits = SETUP_ITEMS.find((item) => item.kind === "feature" && item.feature === "limits")?.texts;
      expect(limits?.short).toBe("Starts Claude Code and Codex to ask for your plan and usage limits.");
      has(limits, [
        "starts the local `claude` program, then `codex` in its app-server", "one after the other", "when the terminal UI starts (after the sync)",
        "when you press r on Home or in Sessions", "when you come back from a session opened in this terminal", "Never on a timer",
        "Claude Code contacts Anthropic and Codex contacts OpenAI", "No prompt is sent and no model is called",
        "your email and organisation included, stays in memory until you quit Jarbas", "never written to disk", "Only a CLI's overview shows the email and organisation",
        "still asks when you open it before anything was read, and when you press r there", "`jarbas list` never ask", "It needs the CLI checked",
      ]);
      for (const texts of [claude, codex]) {
        has(texts, ["stays in memory until you quit Jarbas and is never written to disk", "Show usage limits is checked", "press r"]);
        expect((texts?.details ?? []).join(" ")).not.toContain("keeps nothing");
      }
      const syncOnStart = SETUP_ITEMS.find((item) => item.kind === "sync-on-start")?.texts;
      expect(syncOnStart?.short).toBe("Syncs your sessions every time Jarbas starts. Off: sync only when you press r.");
      has(syncOnStart, [
        "asks every CLI that is checked for its session list each time it starts", "starts with the sessions it has stored", "syncs only when you press r",
        "no effect while Read sessions is unchecked", "MCP servers and skills are not part of it", "read each time their", "page or an agent's overview opens", "`jarbas config sync-mode auto|manual`", "`jarbas list` syncs first",
      ]);
      has(RESTORE_ROW.texts, [
        "`jarbas backup create` wrote", "asks before it looks for it", "4 levels deep", "It keeps nothing", "never changed or replaced",
        "Codex, OpenCode, and Jarbas's own files are not restored yet", "Nothing is written before you confirm", "never stored or shown",
        "`jarbas backup list`", "`jarbas backup restore`",
      ]);
      const updates = SETUP_ITEMS.find((item) => item.kind === "check-updates")?.texts;
      expect(updates?.short).toBe("Asks the npm registry, at most once an hour, if a newer Jarbas is out.");
      has(updates, [
        "asks the npm registry for the version number", "each time you return to", "at most once an hour", "npm sees your IP address", "Nothing about your sessions, your projects, or your machine is sent",
        "Only the version number is used", "update.json", "nothing is shown", "`jarbas list` never check", "CI or NO_UPDATE_NOTIFIER", "never updates itself", "`jarbas config update-check on|off`",
      ]);
    });
  });
});
