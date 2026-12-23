import type { ItemTexts } from "../components/description.js";

/** The ids of the areas Home opens. `settings` is also the screen Jarbas starts on, the first time, before anything is saved. */
export type AreaId = "sessions" | "mcp" | "skills" | "settings" | "restore";

/** The screen the app shows: Home, the screen of one area, or the overview of one agent (`agent`: which one `useNavigation` keeps beside it). */
export type Screen = "home" | AreaId | "agent";

/** One area of Home: a screen the user can open, with the number that opens it directly, and its texts for the description bar and the details view. */
export interface Area {
  id: AreaId;
  label: string;
  number: number;
  texts: ItemTexts;
}

/**
 * The areas, in the order Home lists them. A new area is one more item with the next number, plus its screen in
 * `App`; Home draws whatever this returns, the way the "Open in" menu draws `openTargets()`. Numbers `1` to `9` are keys, so there are at most nine.
 */
export const AREAS: readonly Area[] = [
  {
    id: "sessions", label: "Sessions", number: 1,
    texts: {
      short: "Browse your catalog's sessions and open one in its native CLI.",
      details: [
        "The sessions in your catalog, for this folder and everything below it. Press",
        "s to show the whole machine.",
        "",
        "Enter opens the session in its native CLI in this terminal. o picks another",
        "way: a new tmux window or split, or a new iTerm2 tab or window. / searches",
        "the title, the folder, the branch, and the agent. a shows or hides archived",
        "sessions. r syncs again.",
        "",
        "Opening a session only starts the CLI that owns it. Jarbas keeps metadata",
        "only and never copies a conversation.",
      ],
    },
  },
  {
    id: "mcp", label: "MCP servers", number: 2,
    texts: {
      short: "The MCP servers of Claude Code and Codex: name and type only.",
      details: [
        "The user-level MCP servers of Claude Code and Codex, merged by name, with",
        "their type and the CLIs that have them.",
        "",
        "Jarbas reads ~/.claude.json and ~/.codex/config.toml each time this screen",
        "opens, only for a CLI that is checked in Settings, and only when Read MCP",
        "servers is checked. It never shows or stores commands, URLs, or secrets, and",
        "never changes those files.",
        "",
        "Up, Down, j, and k move. ? explains the type of the selected server.",
      ],
    },
  },
  {
    id: "skills", label: "Skills", number: 3,
    texts: {
      short: "The skills of Claude Code and Codex: folder names, and where each one is.",
      details: [
        "The user-level skills of Claude Code and Codex, merged by name, with the",
        "CLIs that have them and where each one comes from: your own skills folder,",
        "the skills that claude.ai syncs, or the ones Codex bundles.",
        "",
        "Jarbas lists skill folders each time this screen opens, only for a CLI",
        "that is checked in Settings, and only when Read skills is checked. It",
        "checks that a SKILL.md is there and never opens it, so it shows no",
        "description. It never changes a skill.",
        "",
        "Up, Down, j, and k move. ? explains where the selected skill comes from.",
      ],
    },
  },
  {
    id: "settings", label: "Settings", number: 4,
    texts: {
      short: "Choose which CLIs and features Jarbas may use.",
      details: [
        "The CLIs Jarbas may start and the features it may use. Nothing runs for a",
        "CLI or a feature that is not checked, except that opening a session always",
        "starts its CLI.",
        "",
        "Space checks or unchecks. Enter saves, and Home then refreshes under the new",
        "choices. Escape leaves without saving. A CLI that is not found can still be",
        "checked: it works once it is installed.",
        "",
        "Unchecking stops future runs. It does not delete anything from the catalog.",
      ],
    },
  },
  {
    id: "restore", label: "Restore", number: 5,
    texts: {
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
      ],
    },
  },
];

/** The area a typed key opens: a single digit that is an area's number. Anything else (a paste of two digits, `0`, a letter) is none. */
export function areaForDigit(input: string): Area | undefined {
  return /^[1-9]$/.test(input) ? AREAS.find((area) => area.number === Number(input)) : undefined;
}
