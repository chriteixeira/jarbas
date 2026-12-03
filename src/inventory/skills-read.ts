import path from "node:path";
import type { Provider } from "../catalog/catalog.js";
import { absoluteDirectory } from "../storage/paths.js";
import { byCodeUnit, fit, printable } from "../text.js";

/** The providers whose skill folders Mirante can list. */
export type SkillsProvider = Extract<Provider, "claude-code" | "codex">;

/** The providers whose skill folders Mirante can list, in the order of the screen. */
export const SKILLS_PROVIDERS: readonly SkillsProvider[] = ["claude-code", "codex"];

/** The longest skill name that is kept, in terminal cells. A longer one is cut and ends in an ellipsis. */
export const SKILL_NAME_MAX = 40;
/** How deep below a Codex root a skill folder may be (the root's own entries are depth 1), as Codex scans. */
export const MAX_WALK_DEPTH = 6;
/** The most folders of one Codex root that are looked at. The walk stops there, with no message. */
export const MAX_FOLDERS_PER_ROOT = 2000;

/** The most entries (files and folders alike) of one Codex root that are looked at, so one folder with very many files cannot keep the walk running until the deadline. The walk then stops with no message. */
export const MAX_ENTRIES_PER_ROOT = 20_000;

/** Where a skill comes from: a folder the user keeps (`own`), claude.ai's sync folder (`synced`, Claude Code), or Codex's bundled skills (`built-in`). */
export type SkillSource = "own" | "synced" | "built-in";

/** The one fact kept about a skill: which CLI has it, its cleaned name, and where it comes from. Built from scratch, never from anything inside a skill. */
export interface Skill {
  provider: Provider;
  name: string;
  source: SkillSource;
}

/** What the folders of one CLI came to: its skills (maybe none), and whether a folder that exists could not be listed. Or `off`: nothing was listed, because the CLI is not checked in the setup. Never an error text. */
export type SkillsOfCli = { state: "read"; skills: Skill[]; unreadable: boolean } | { state: "off" };

/** The two CLIs' folders, listed, by CLI. */
export type SkillsRead = Record<SkillsProvider, SkillsOfCli>;

/** What the probe reports for the Skills area. `not-checked` is no CLI being allowed (the feature or every CLI is unchecked in the setup): nothing was listed. */
export type SkillsResult = { state: "not-checked" } | ({ state: "read" } & SkillsRead);

/** The result for a probe that failed when it does not know which CLIs were allowed (it only fails that way if it rejects, which the probe never does): both CLIs count as unreadable. */
export const SKILLS_UNREADABLE: SkillsResult = { state: "read", "claude-code": { state: "read", skills: [], unreadable: true }, codex: { state: "read", skills: [], unreadable: true } };

/**
 * The result for a listing that failed or ran out of time: a CLI that was allowed is `unreadable`, and one that was not allowed is still `off`
 * (it was never touched, and the area keeps saying `CLI not checked in Settings` for it).
 */
export function skillsFailed(allowed: ReadonlySet<Provider>): SkillsResult {
  const cli = (provider: Provider): SkillsOfCli => (allowed.has(provider) ? { state: "read", skills: [], unreadable: true } : { state: "off" });
  return { state: "read", "claude-code": cli("claude-code"), codex: cli("codex") };
}

/** What listing one folder came to. `missing` is a folder that does not exist (or vanished); every other failure is `unreadable`. */
export type ListOutcome = { state: "names"; names: readonly string[] } | { state: "missing" } | { state: "unreadable" };

/** What a path is. `link` is only ever answered when links are not followed. `missing` and `error` are fixed states, never an error text. */
export type PathKind = "dir" | "file" | "link" | "other" | "missing" | "error";

/**
 * The only file access the skills reader has: the names in a folder, and the type of a path. There is no function that reads a file,
 * so the reader cannot open a skill file by construction.
 */
export interface SkillFiles {
  list(dir: string): Promise<ListOutcome>;
  /** The type of `target`. With `follow` a link answers with the type of what it points at (`missing` when it points nowhere), otherwise `link`. */
  kind(target: string, follow: boolean): Promise<PathKind>;
}

interface SkillsLocations {
  /** `CLAUDE_CONFIG_DIR` when it is an absolute path, else `<home>/.claude`. */
  claude: string;
  /** `CODEX_HOME` when it is an absolute path, else `<home>/.codex`. */
  codex: string;
  /** `<home>/.agents`: Codex's documented user skills folder lives in it. */
  agents: string;
}

/** The three base folders. Nothing else of the environment is read. */
export function skillsLocations(home: string, env: NodeJS.ProcessEnv): SkillsLocations {
  return {
    claude: absoluteDirectory(env["CLAUDE_CONFIG_DIR"]) ?? path.join(home, ".claude"),
    codex: absoluteDirectory(env["CODEX_HOME"]) ?? path.join(home, ".codex"),
    agents: path.join(home, ".agents"),
  };
}

/** The skills found in some folders, and whether a folder that exists could not be listed. */
interface Found {
  skills: Skill[];
  unreadable: boolean;
}

/** What every step shares: the file access, and the signal that stops the walk (a timeout or the user leaving). */
interface Scan {
  files: SkillFiles;
  signal: AbortSignal;
  provider: Provider;
}

const SKILL_FILE = "SKILL.md";
const hidden = (name: string): boolean => name.startsWith(".");

/** The name a skill is shown under: the folder name, made printable and cut. Empty only when the name was empty. */
export function skillName(folder: string): string {
  return fit(printable(folder), SKILL_NAME_MAX, false);
}

/** Lists a folder, or says it is `missing` once the run was stopped, so a walk that nobody waits for lists nothing more. */
async function names(scan: Scan, dir: string): Promise<ListOutcome> {
  if (scan.signal.aborted) return { state: "missing" };
  try {
    return await scan.files.list(dir);
  } catch {
    return { state: "unreadable" };
  }
}

async function kindOf(scan: Scan, target: string, follow: boolean): Promise<PathKind> {
  if (scan.signal.aborted) return "missing";
  try {
    return await scan.files.kind(target, follow);
  } catch {
    return "error";
  }
}

const isDirectory = async (scan: Scan, target: string, follow: boolean): Promise<boolean> => (await kindOf(scan, target, follow)) === "dir";

/** A folder is a skill when it holds a regular file `SKILL.md`. Only its type is looked at. */
const holdsSkillFile = async (scan: Scan, dir: string, follow: boolean): Promise<boolean> => (await kindOf(scan, path.join(dir, SKILL_FILE), follow)) === "file";

/** A folder that holds `.claude-plugin/plugin.json` is a whole plugin, not a skill. */
const isPlugin = async (scan: Scan, dir: string): Promise<boolean> => (await kindOf(scan, path.join(dir, ".claude-plugin", "plugin.json"), true)) === "file";

const skillOf = (scan: Scan, folder: string, source: SkillSource): Skill[] => {
  const name = skillName(folder);
  return name === "" ? [] : [{ provider: scan.provider, name, source }];
};

/** The names a folder holds that can be skills: sorted, with the hidden ones left out. A folder that cannot be listed is flagged only when it exists. */
async function candidates(scan: Scan, dir: string, found: Found): Promise<string[]> {
  const listing = await names(scan, dir);
  if (listing.state === "unreadable") found.unreadable = true;
  return listing.state === "names" ? listing.names.filter((name) => !hidden(name)).sort(byCodeUnit) : [];
}

/**
 * Claude Code's own skills: each direct entry of `<claude dir>/skills` that is a folder, or a link to a folder, with a `SKILL.md`. `synced`
 * and the hidden names are left out, and so is an entry that is a plugin.
 */
async function claudeOwn(scan: Scan, root: string, found: Found): Promise<void> {
  for (const name of await candidates(scan, root, found)) {
    const dir = path.join(root, name);
    if (name !== "synced" && await isDirectory(scan, dir, true) && await holdsSkillFile(scan, dir, true) && !await isPlugin(scan, dir)) found.skills.push(...skillOf(scan, name, "own"));
  }
}

/**
 * The skills claude.ai syncs: `<root>/synced/<any>/<skill>/SKILL.md`, two levels. The middle folder's name is never kept, and no link is
 * followed. The folder changes while Claude Code syncs, so a level that cannot be listed any more is skipped.
 */
async function claudeSynced(scan: Scan, root: string, found: Found): Promise<void> {
  const synced = path.join(root, "synced");
  if (!await isDirectory(scan, synced, false)) return; // A link in its place is not followed.
  for (const middle of await candidates(scan, synced, found)) {
    const folder = path.join(synced, middle);
    if (!await isDirectory(scan, folder, false)) continue;
    const listing = await names(scan, folder);
    if (listing.state !== "names") continue;
    for (const name of [...listing.names].filter((entry) => !hidden(entry)).sort(byCodeUnit)) {
      const dir = path.join(folder, name);
      if (await isDirectory(scan, dir, false) && await holdsSkillFile(scan, dir, false)) found.skills.push(...skillOf(scan, name, "synced"));
    }
  }
}

/** Codex's bundled skills: the direct entries of `<codex dir>/skills/.system` with a `SKILL.md`. No link is followed. */
async function codexBuiltIn(scan: Scan, root: string, found: Found): Promise<void> {
  if (!await isDirectory(scan, root, false)) return; // A link in its place is not followed.
  for (const name of await candidates(scan, root, found)) {
    const dir = path.join(root, name);
    if (await isDirectory(scan, dir, false) && await holdsSkillFile(scan, dir, false)) found.skills.push(...skillOf(scan, name, "built-in"));
  }
}

/**
 * One Codex user root, walked breadth first like Codex scans it: folder links are followed, hidden folders are skipped (so `.system` is not
 * counted here), a folder with `SKILL.md` is a skill and is not walked further, the walk goes `MAX_WALK_DEPTH` levels down and
 * looks at `MAX_FOLDERS_PER_ROOT` folders and `MAX_ENTRIES_PER_ROOT` entries at most, and then stops with no message.
 */
async function codexWalk(scan: Scan, root: string, found: Found): Promise<void> {
  let looked = 0;
  let examined = 0;
  let level: string[] = [root];
  for (let depth = 1; depth <= MAX_WALK_DEPTH && level.length > 0; depth += 1) {
    const next: string[] = [];
    for (const dir of level) {
      const listing = await names(scan, dir);
      if (listing.state === "unreadable" && dir === root) found.unreadable = true;
      if (listing.state !== "names") continue;
      for (const name of listing.names.filter((entry) => !hidden(entry)).sort(byCodeUnit)) {
        if (examined >= MAX_ENTRIES_PER_ROOT) return;
        examined += 1;
        const child = path.join(dir, name);
        if (!await isDirectory(scan, child, true)) continue;
        if (looked >= MAX_FOLDERS_PER_ROOT) return;
        looked += 1;
        if (await holdsSkillFile(scan, child, true)) found.skills.push(...skillOf(scan, name, "own"));
        else next.push(child);
      }
    }
    level = next;
  }
}

/** The same skill from two folders of one CLI (`~/.agents/skills` and `~/.codex/skills`) is one. */
function unique(skills: readonly Skill[]): Skill[] {
  const seen = new Set<string>();
  return skills.filter((skill) => {
    const key = `${skill.source}\u0000${skill.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

async function readClaude(files: SkillFiles, signal: AbortSignal, base: string): Promise<SkillsOfCli> {
  const scan: Scan = { files, signal, provider: "claude-code" };
  const found: Found = { skills: [], unreadable: false };
  const root = path.join(base, "skills");
  await claudeOwn(scan, root, found);
  await claudeSynced(scan, root, found);
  return { state: "read", skills: unique(found.skills), unreadable: found.unreadable };
}

async function readCodex(files: SkillFiles, signal: AbortSignal, location: SkillsLocations): Promise<SkillsOfCli> {
  const scan: Scan = { files, signal, provider: "codex" };
  const found: Found = { skills: [], unreadable: false };
  const own = path.join(location.codex, "skills");
  await codexWalk(scan, path.join(location.agents, "skills"), found);
  await codexWalk(scan, own, found);
  await codexBuiltIn(scan, path.join(own, ".system"), found);
  return { state: "read", skills: unique(found.skills), unreadable: found.unreadable };
}

interface SkillsReadDeps {
  home: string;
  env: NodeJS.ProcessEnv;
  files: SkillFiles;
  /** The providers whose folders may be listed (the CLI and Read skills are both checked). A provider that is not allowed is `off` and none of its folders is touched. */
  allowed: ReadonlySet<Provider>;
  /** Stops the walk: once aborted, nothing more is listed or looked at. */
  signal: AbortSignal;
}

/**
 * Lists the skill folders of the allowed providers. Only folder listings and the type of a path are used, through `files`, which has no way to
 * read a file, so no skill file is ever opened. The two CLIs are read in parallel; nothing is kept but the cleaned folder name and its source.
 */
export async function readSkillFolders({ home, env, files, allowed, signal }: SkillsReadDeps): Promise<SkillsRead> {
  const location = skillsLocations(home, env);
  const [claude, codex] = await Promise.all([
    allowed.has("claude-code") ? readClaude(files, signal, location.claude) : { state: "off" as const },
    allowed.has("codex") ? readCodex(files, signal, location) : { state: "off" as const },
  ]);
  return { "claude-code": claude, codex };
}
