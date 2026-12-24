import type { Provider } from "../../../catalog/catalog.js";
import { providerSchema } from "../../../catalog/catalog.js";
import { FEATURES } from "../../../config/setup.js";
import type { Feature } from "../../../config/setup.js";
import type { ItemTexts } from "../../components/description.js";
import { CLI_DISPLAY_NAMES } from "../../lib/row.js";
import { OPTION_LABELS } from "../../lib/option-labels.js";

/**
 * One line of the Setup screen's two lists: a CLI to use, a feature to turn on, or one of the two options that are not features (`sync-on-start`,
 * the sync mode of the discovery settings, and `check-updates`, the config's `checkUpdates`). The texts are data next to the item.
 */
export type SetupItem =
  | { kind: "cli"; provider: Provider; label: string; texts: ItemTexts }
  | { kind: "feature"; feature: Feature; label: string; texts: ItemTexts }
  | { kind: "sync-on-start"; label: string; texts: ItemTexts }
  | { kind: "check-updates"; label: string; texts: ItemTexts };

/** A row of Settings that opens a page instead of holding a choice: the Create or the Restore page of a backup. It has no checkbox and is never saved. */
export interface SettingsAction {
  kind: "create" | "restore";
  label: string;
  texts: ItemTexts;
}

/** One row of the Setup screen: an option with its checkbox, or a row that opens a page. */
export type SettingsRow = SetupItem | SettingsAction;

/**
 * The welcome block of the first start: the title line, then three lines about what Jarbas keeps. Each claim is true to the code: the catalog keeps
 * session metadata only (ID, project path, title, times, branch, file size), the MCP reader returns only names, types, and the Codex disabled flag and
 * the skills reader only folder names and sources (nothing of either is stored, and no skill file is opened), and the titles come from the CLIs (they
 * can reflect what was discussed), so the text says so instead of claiming no conversation text.
 */
export function welcomeLines(): readonly string[] {
  return [SETUP_TEXTS.welcomeTitle, SETUP_TEXTS.welcomeChoose, SETUP_TEXTS.welcomeKeeps, SETUP_TEXTS.welcomeNever];
}

/** The fixed words of the Setup screen. Each is at most 78 characters (`status-texts.test.ts`). */
export const SETUP_TEXTS = {
  titleFirst: "Set up Jarbas",
  titleSettings: "Settings",
  welcomeTitle: "Welcome to Jarbas.",
  welcomeChoose: "Before you start, choose what Jarbas may do.",
  welcomeKeeps: "It keeps only session metadata, and shows MCP and skill names, never contents.",
  welcomeNever: "It never copies conversations, secrets, or tokens. Titles come from each CLI.",
  clis: "CLIs",
  options: "Options",
  notFound: "(not found)",
  /** The part under the options, on Settings only, and its two rows: they open the Create and the Restore pages, so they have no checkbox. */
  backup: "Backup",
  create: "Create a backup",
  restore: "Restore from a backup",
  /** After the label of a row that opens a page. */
  opens: "›",
  saveFailed: "The setup could not be saved: the config file could not be used.",
} as const;

const CLI_TEXTS: Record<Provider, ItemTexts> = {
  "claude-code": {
    short: "Lists your Claude Code sessions and runs `claude --version` at start.",
    details: [
      "Jarbas calls the official Claude Agent SDK listing function (listSessions).",
      "To build its metadata, that function may read the beginning and end of your",
      "Claude Code conversation files.",
      "",
      "Jarbas saves metadata only: session ID, project path, title, times, git",
      "branch, and session file size. The title comes from Claude Code. It is the",
      "one you set with /rename or one that Claude generated from the conversation,",
      "so it can reflect what was discussed. A title that repeats the first prompt",
      "is dropped. Jarbas does not copy transcripts or other conversation content.",
      "",
      "The Home screen starts the local `claude` program once with --version each",
      "time Jarbas starts and when you press r, to show its version. Opening a",
      "session in this CLI always starts it, whatever this box says.",
      "",
      "Jarbas starts the `claude` program to ask for your account, plan, and",
      "usage limits: when Show usage limits is checked (see that option), and",
      "when you open Claude Code's overview before they were read, or press r",
      "there. Claude Code contacts Anthropic over the network for this. No",
      "prompt is sent and no model is called. Your own settings, hooks, and MCP",
      "servers are not loaded for it. Claude Code may update its own files when",
      "it starts; Jarbas has not checked this. The answer stays in memory until",
      "you quit Jarbas and is never written to disk.",
      "",
      "With Show running sessions checked, Jarbas also starts `claude` with",
      "`agents --json` to see which sessions run (see that option).",
    ],
  },
  codex: {
    short: "Lists Codex sessions. Starting Codex may update its own files in ~/.codex.",
    details: [
      "Jarbas starts the local `codex` program in its app-server mode with plugins",
      "switched off. It asks Codex for its session index and does not read",
      "conversation files itself. No prompt is sent and no model is called. Codex",
      "may update its own housekeeping files in ~/.codex when it is started.",
      "",
      "Jarbas saves metadata only: session ID, project path, title, times, and git",
      "branch. It never saves the preview. The title comes from Codex, and a title",
      "that repeats the first prompt is dropped. Archived Codex sessions are not",
      "imported.",
      "",
      "The Home screen starts `codex` once with --version each time Jarbas starts",
      "and when you press r, to show its version. Opening a session in this CLI",
      "always starts it, whatever this box says.",
      "",
      "Jarbas asks Codex for your account, plan, and usage limits: when Show",
      "usage limits is checked (see that option), and when you open Codex's",
      "overview before they were read, or press r there. Codex contacts OpenAI",
      "over the network for this. No prompt is sent and no model is called. The",
      "answer stays in memory until you quit Jarbas and is never written to disk.",
    ],
  },
  opencode: {
    short: "Lists OpenCode sessions. Starting it may upgrade its database to 2.x.",
    details: [
      "Experimental: Jarbas has only been tested against a fake OpenCode, not a",
      "real one yet.",
      "",
      "Jarbas starts the local `opencode` program, first once with --version to",
      "check that it is version 2 or newer (any `opencode` found on your PATH is",
      "started for this check). If it is, Jarbas starts it again with",
      "--standalone, so OpenCode does not start its background service. OpenCode's",
      "documentation says it then uses a private server on a local port, behind a",
      "password, that ends with the command. Jarbas has not checked this. Jarbas",
      "itself opens no port. It asks OpenCode for its session list and does not",
      "read conversation files itself. No prompt is sent and no model is called.",
      "OpenCode may create or update its own database and log files when it",
      "starts. If you have only used OpenCode 1.x before, this can upgrade its",
      "database to the 2.x format.",
      "",
      "Jarbas saves metadata only: session ID, project path, title, and times. The",
      "title comes from OpenCode. It can be generated from the conversation, so it",
      "can reflect what was discussed. Jarbas cannot compare it with the first",
      "prompt, so it cannot drop a title that repeats it. Sessions from every",
      "OpenCode client (the terminal, run, ACP, SDK) are included. Archived",
      "sessions and child (subagent) sessions are not imported.",
      "",
      "The Home screen starts `opencode` once with --version each time Jarbas",
      "starts and when you press r, to show its version. Opening an OpenCode",
      "session runs the same two steps first, to check that OpenCode still has it,",
      "whatever this box says.",
    ],
  },
};

const FEATURE_TEXTS: Record<Feature, ItemTexts> = {
  sync: {
    short: "Finds the sessions of the checked CLIs and saves their metadata only.",
    details: [
      "Jarbas finds your existing sessions so that you do not have to add them by",
      "hand. It lists the sessions of every checked CLI at start (when Sync on",
      "start is checked) and when you press r, and adds them to its catalog. A CLI",
      "that is not checked is never started or read for this. Codex and OpenCode",
      "are skipped until their program is installed. Claude Code sessions are read",
      "without it.",
      "",
      "Jarbas saves metadata only (see each CLI for the fields). It never copies",
      "transcripts or other conversation content. Unchecking this stops future",
      "syncs. It does not delete catalog entries.",
      "",
      "By default the catalog is ~/.jarbas/catalog.json and your choices are in",
      "~/.jarbas/config.json.",
    ],
  },
  mcp: {
    short: "Reads ~/.claude.json and ~/.codex/config.toml: names and types only.",
    details: [
      "Shows the MCP servers of Claude Code and Codex on the MCP servers screen,",
      "and how many each has on its overview. Jarbas reads ~/.claude.json and",
      "~/.codex/config.toml each time one of those pages opens, and only for a CLI",
      "that is checked. CLAUDE_CONFIG_DIR and CODEX_HOME move those files.",
      "",
      "It takes only server names and types. It never shows or stores commands,",
      "URLs, or secrets, and never changes those files.",
    ],
  },
  skills: {
    short: "Lists the names of your skill folders. It opens no skill file.",
    details: [
      "Shows the skills of Claude Code and Codex on the Skills screen, and how",
      "many each has on its overview. Jarbas lists skill folders each time one of",
      "those pages opens, and only for a CLI that is checked.",
      "",
      "Claude Code: ~/.claude/skills, and ~/.claude/skills/synced for the skills",
      "that claude.ai syncs. CLAUDE_CONFIG_DIR moves them.",
      "",
      "Codex: ~/.agents/skills, ~/.codex/skills, and ~/.codex/skills/.system for",
      "the bundled ones. CODEX_HOME moves the last two.",
      "",
      "It only lists folders and checks that a SKILL.md is there. It never opens a",
      "skill file, so it shows no description, and it never changes anything.",
    ],
  },
  running: {
    short: "Starts `claude agents --json` to mark the Claude Code sessions running now.",
    details: [
      "Marks the Claude Code sessions that are running right now in the Sessions",
      "list, with their status: idle, busy, or waiting. Claude Code only for now.",
      "",
      "To ask which sessions run, Jarbas starts the local `claude` program with",
      "`agents --json` when the terminal UI starts, each time you open Sessions",
      "from Home, when you press r, and when you press Enter on a running session.",
      "No prompt is sent and no model is called.",
      "",
      "Jarbas uses only the session ID, the process ID, and the status from the",
      "answer, and drops the rest, such as the folder and the session name.",
      "Nothing is stored: the marks live in memory while Jarbas runs.",
      "",
      "Enter on a running session also asks the system which terminal it uses",
      "(`ps`), then tmux for its panes or iTerm2 for its tabs, to switch to it.",
      "Nothing is stored.",
      "",
      "Commands such as `jarbas list` never ask. It needs Claude Code checked.",
    ],
  },
  limits: {
    short: "Starts Claude Code and Codex to ask for your plan and usage limits.",
    details: [
      "Asks Claude Code and Codex for your account, plan, and usage limits, so",
      "Jarbas can show them.",
      "",
      "Jarbas starts the local `claude` program, then `codex` in its app-server",
      "mode, one after the other: when the terminal UI starts (after the sync),",
      "when you press r on Home or in Sessions, after you save Settings, and when",
      "you come back from a session opened in this terminal. Never on a timer.",
      "Claude Code contacts Anthropic and Codex contacts OpenAI over the network",
      "for this. No prompt is sent and no model is called.",
      "",
      "The answer, your email and organisation included, stays in memory until",
      "you quit Jarbas. It is never written to disk. Home shows only the share",
      "used of the 5-hour and weekly limits and when they reset, in each CLI's",
      "row. Sessions shows a limit at 80% or more and when it resets, on its",
      "status line, beside any message. Only a CLI's overview shows the email",
      "and organisation.",
      "",
      "When this is off, a CLI's overview still asks when you open it before",
      "anything was read, and when you press r there.",
      "",
      "Commands such as `jarbas list` never ask. It needs the CLI checked.",
    ],
  },
};

const SYNC_ON_START_TEXTS: ItemTexts = {
  short: "Syncs your sessions every time Jarbas starts. Off: sync only when you press r.",
  details: [
    "When this is checked, Jarbas asks every CLI that is checked for its session",
    "list each time it starts, and adds the sessions to its catalog.",
    "",
    "When it is not checked, Jarbas starts with the sessions it has stored, and",
    "syncs only when you press r.",
    "",
    "It has no effect while Read sessions is unchecked, because then no CLI is",
    "asked for its sessions.",
    "",
    "MCP servers and skills are not part of it: they are read each time their",
    "page or an agent's overview opens.",
    "",
    "It is the same setting as `jarbas config sync-mode auto|manual`, which also",
    "decides whether `jarbas list` syncs first.",
  ],
};

const CHECK_UPDATES_TEXTS: ItemTexts = {
  short: "Asks the npm registry, at most once an hour, if a newer Jarbas is out.",
  details: [
    "When this is checked, Jarbas asks the npm registry for the version number of",
    "its newest release when the terminal UI starts and each time you return to",
    "Home, at most once an hour. If it is newer than the one you run, Home shows",
    "it with the command to update.",
    "",
    "npm sees your IP address, as any website you visit does. Nothing about your",
    "sessions, your projects, or your machine is sent. Only the version number is",
    "used from the answer. Jarbas keeps it, with the time of the check, in",
    "update.json next to your config.",
    "",
    "If the check fails (offline, a timeout, a bad answer), nothing is shown.",
    "Commands such as `jarbas list` never check. It is off while CI or",
    "NO_UPDATE_NOTIFIER is set. It only tells you: Jarbas never updates itself.",
    "",
    "It is the same setting as `jarbas config update-check on|off`.",
  ],
};

/** The Setup screen's items: first the CLIs in the order of the CLI table, then the features, then Sync on start and Check for updates. Focus moves through all of them as one list. */
export const SETUP_ITEMS: readonly SetupItem[] = [
  ...providerSchema.options.map((provider): SetupItem => ({ kind: "cli", provider, label: CLI_DISPLAY_NAMES[provider], texts: CLI_TEXTS[provider] })),
  ...FEATURES.map((feature): SetupItem => ({ kind: "feature", feature, label: OPTION_LABELS[feature], texts: FEATURE_TEXTS[feature] })),
  { kind: "sync-on-start", label: OPTION_LABELS.syncOnStart, texts: SYNC_ON_START_TEXTS },
  { kind: "check-updates", label: OPTION_LABELS.checkUpdates, texts: CHECK_UPDATES_TEXTS },
];

const CREATE_ROW_TEXTS: ItemTexts = {
  short: "Write your CLI sessions into one new file encrypted with a password.",
  details: [
    "Writes a new backup file: the session folders of the coding agent CLIs",
    "(Claude Code, Codex, OpenCode) and Jarbas's catalog and config, in one file",
    "encrypted with a password you type twice. Never credentials, settings,",
    "plugins, caches, or logs. For now only Claude Code sessions can be restored",
    "from it.",
    "",
    "Type the path of the new file (it starts with a name for today in your",
    "home folder). It must not exist yet, and it cannot go inside a folder that",
    "is backed up. Close the CLIs first: their databases may be mid-write.",
    "",
    "A lost password cannot be recovered: nobody can open the backup without",
    "it. The password is never stored or shown, and is forgotten when you leave",
    "this page. Escape stops the write, and then nothing is written.",
    "",
    "The same is available from the command line: `jarbas backup create`.",
  ],
};

const RESTORE_ROW_TEXTS: ItemTexts = {
  short: "Put back Claude Code projects from a backup file. Never replaces a file.",
  details: [
    "Restores the projects you pick from a file that `jarbas backup create` wrote.",
    "Type the path of the backup file and its password: Jarbas reads the whole",
    "file and lists its Claude Code projects by folder. Space or Enter checks a",
    "project, e picks another folder for it, and the Restore button under the",
    "list restores the checked ones after you confirm.",
    "",
    "When a project's folder is not here, it asks before it looks for it. On Yes",
    "it reads folder names under your home, 4 levels deep, and never hidden",
    "folders, Library, node_modules, Desktop, Documents, Downloads, Pictures,",
    "Music, or Movies. It keeps nothing. f asks again. Tab in a typed folder",
    "lists that one folder's names, only when you press it.",
    "",
    "It writes only new files into the session folders of Claude Code. A file",
    "that is already there is kept, never changed or replaced. Codex, OpenCode,",
    "and Jarbas's own files are not restored yet. Nothing is written before you",
    "confirm.",
    "",
    "The password is never stored or shown, and is forgotten when you leave this",
    "page. After a restore, press r on Home to sync: the restored sessions then",
    "show in Sessions when Claude Code and Read sessions are checked.",
    "",
    "The same is available from the command line: `jarbas backup list` shows",
    "the projects of a backup, and `jarbas backup restore` puts them back.",
  ],
};

/** The row under Backup that opens the Create page. */
export const CREATE_ROW: SettingsAction = { kind: "create", label: SETUP_TEXTS.create, texts: CREATE_ROW_TEXTS };

/** The row under Backup that opens the Restore page. */
export const RESTORE_ROW: SettingsAction = { kind: "restore", label: SETUP_TEXTS.restore, texts: RESTORE_ROW_TEXTS };

const SETTINGS_ROWS: readonly SettingsRow[] = [...SETUP_ITEMS, CREATE_ROW, RESTORE_ROW];

/** True for a row that opens a page (it has no checkbox). */
export const isAction = (row: SettingsRow): row is SettingsAction => row.kind === "create" || row.kind === "restore";

/**
 * The rows of the Setup screen, in the order the selection moves through them: the options, then, on Settings only, the Backup part's rows. On the
 * first start nothing may run before the save, so the rows that open the Create and Restore pages are not there.
 */
export function settingsRows(first: boolean): readonly SettingsRow[] {
  return first ? SETUP_ITEMS : SETTINGS_ROWS;
}
