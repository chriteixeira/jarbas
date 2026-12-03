import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Provider } from "../../catalog/catalog.js";
import { MAX_ENTRIES_PER_ROOT, MAX_FOLDERS_PER_ROOT, MAX_WALK_DEPTH, SKILL_NAME_MAX, readSkillFolders, skillName, skillsFailed, skillsLocations } from "./skills-read.js";
import type { PathKind, Skill, SkillFiles, SkillsOfCli } from "./skills-read.js";

const HOME = "/fake/home";
const BOTH = new Set<Provider>(["claude-code", "codex"]);
const NEVER_STOPPED = new AbortController().signal;

describe("skillsFailed", () => {
  it("marks only the CLIs that were allowed as unreadable: one that was not allowed stays off, and none allowed is all off", () => {
    const unreadable = { state: "read", skills: [], unreadable: true };
    expect(skillsFailed(new Set<Provider>(["codex"]))).toEqual({ "claude-code": { state: "off" }, codex: unreadable });
    expect(skillsFailed(BOTH)).toEqual({ "claude-code": unreadable, codex: unreadable });
    expect(skillsFailed(new Set<Provider>())).toEqual({ "claude-code": { state: "off" }, codex: { state: "off" } });
  });
});

/** What a path of the fake tree is. A link to a folder is listable, and answers `link` when links are not followed. */
type Node = "dir" | "file" | "link-to-dir" | "link-to-file" | "broken-link" | "other";

/**
 * A fake file system over a flat map of path to node. A path's ancestors are folders unless the map says otherwise. A path in `unreadable` can
 * be looked at but not listed. Every call is recorded, so a test can pin which folders were listed. The access has `list` and `kind` and nothing
 * else: any other property that the reader touched would throw.
 */
function fakeFiles(nodes: Record<string, Node>, unreadable: readonly string[] = []) {
  const all = new Map<string, Node>(Object.entries(nodes));
  for (const key of Object.keys(nodes)) {
    for (let parent = path.dirname(key); parent !== "/" && !all.has(parent); parent = path.dirname(parent)) all.set(parent, "dir");
  }
  const listed: string[] = [];
  const looked: string[] = [];
  const access: SkillFiles = {
    async list(dir) {
      listed.push(dir);
      if (unreadable.includes(dir)) return { state: "unreadable" };
      const node = all.get(dir);
      if (node !== "dir" && node !== "link-to-dir") return { state: "missing" };
      const names = [...all.keys()].filter((key) => path.dirname(key) === dir).map((key) => path.basename(key));
      return { state: "names", names };
    },
    async kind(target, follow): Promise<PathKind> {
      looked.push(target);
      const node = all.get(target);
      if (node === undefined) return "missing";
      if (node === "link-to-dir") return follow ? "dir" : "link";
      if (node === "link-to-file") return follow ? "file" : "link";
      if (node === "broken-link") return follow ? "missing" : "link";
      return node;
    },
  };
  const files = new Proxy(access, { get: (target, property) => { if (property === "list" || property === "kind") return target[property]; throw new Error(`the reader touched ${String(property)}`); } });
  return { files, listed, looked };
}

const SKILL = (folder: string): Record<string, Node> => ({ [folder]: "dir", [`${folder}/SKILL.md`]: "file" });
const ONLY_CLAUDE = new Set<Provider>(["claude-code"]);
const ONLY_CODEX = new Set<Provider>(["codex"]);

async function read(nodes: Record<string, Node>, options: { allowed?: ReadonlySet<Provider>; env?: NodeJS.ProcessEnv; unreadable?: string[]; signal?: AbortSignal } = {}) {
  const fake = fakeFiles(nodes, options.unreadable);
  const result = await readSkillFolders({ home: HOME, env: options.env ?? {}, files: fake.files, allowed: options.allowed ?? BOTH, signal: options.signal ?? NEVER_STOPPED });
  const found = (cli: SkillsOfCli): Skill[] => (cli.state === "read" ? cli.skills : []);
  return { ...fake, result, claude: found(result["claude-code"]), codex: found(result.codex) };
}

const names = (skills: readonly Skill[]): string[] => skills.map((skill) => `${skill.name}:${skill.source}`).sort();
const CLAUDE = `${HOME}/.claude/skills`;
const CODEX = `${HOME}/.codex/skills`;
const AGENTS = `${HOME}/.agents/skills`;

describe("skillsLocations", () => {
  it.each([
    ["no variable", {}, "/fake/home/.claude", "/fake/home/.codex"],
    ["absolute variables", { CLAUDE_CONFIG_DIR: "/c/claude", CODEX_HOME: "/c/codex" }, "/c/claude", "/c/codex"],
    ["empty and relative variables, which are ignored", { CLAUDE_CONFIG_DIR: "", CODEX_HOME: "rel/codex" }, "/fake/home/.claude", "/fake/home/.codex"],
    ["variables that do not belong: HOME, XDG_CONFIG_HOME", { HOME: "/other", XDG_CONFIG_HOME: "/x" }, "/fake/home/.claude", "/fake/home/.codex"],
  ])("with %s", (_name, env, claude, codex) => {
    expect(skillsLocations(HOME, env)).toEqual({ claude, codex, agents: "/fake/home/.agents" });
  });
});

describe("skillName", () => {
  it("keeps the folder name, made printable and cut to 40 cells with an ellipsis", () => {
    expect(SKILL_NAME_MAX).toBe(40);
    expect(skillName("pdf")).toBe("pdf");
    expect(skillName("a\u001B[31mb")).toBe("a�[31mb");
    expect(skillName("x".repeat(40))).toBe("x".repeat(40));
    expect(skillName("x".repeat(41))).toBe(`${"x".repeat(39)}…`);
  });
});

describe("readSkillFolders, Claude Code", () => {
  it("lists the own skills: a folder, or a link to a folder, with a SKILL.md that is a file", async () => {
    const { claude } = await read({
      ...SKILL(`${CLAUDE}/alpha`),
      [`${CLAUDE}/linked`]: "link-to-dir", [`${CLAUDE}/linked/SKILL.md`]: "file",
      [`${CLAUDE}/no-skill-file`]: "dir", [`${CLAUDE}/no-skill-file/README.md`]: "file",
      [`${CLAUDE}/skill-md-is-a-folder/SKILL.md`]: "dir",
      [`${CLAUDE}/just-a-file`]: "file",
      [`${CLAUDE}/broken`]: "broken-link",
      [`${CLAUDE}/linked-file`]: "link-to-file",
    });
    expect(names(claude)).toEqual(["alpha:own", "linked:own"]);
  });

  it("skips `synced`, every hidden name (`.trash` too), and a folder that is a plugin, even when it holds a SKILL.md", async () => {
    const { claude } = await read({
      ...SKILL(`${CLAUDE}/kept`), ...SKILL(`${CLAUDE}/.trash`), ...SKILL(`${CLAUDE}/.hidden`),
      [`${CLAUDE}/synced/SKILL.md`]: "file",
      ...SKILL(`${CLAUDE}/a-plugin`), [`${CLAUDE}/a-plugin/.claude-plugin/plugin.json`]: "file",
      [`${CLAUDE}/not-a-plugin/SKILL.md`]: "file", [`${CLAUDE}/not-a-plugin/.claude-plugin/plugin.json`]: "dir",
    });
    expect(names(claude)).toEqual(["kept:own", "not-a-plugin:own"]);
  });

  it("lists the synced skills two levels down, never keeps the name of the middle folder, and follows no link there", async () => {
    const middle = `${CLAUDE}/synced/opaque-account-folder`;
    const { claude, result } = await read({
      ...SKILL(`${middle}/pdf`), ...SKILL(`${middle}/docx`), ...SKILL(`${middle}/.hidden-skill`),
      [`${middle}/linked-skill`]: "link-to-dir", [`${middle}/linked-skill/SKILL.md`]: "file",
      [`${middle}/linked-md/SKILL.md`]: "link-to-file",
      [`${middle}/manifest.json`]: "file",
      [`${CLAUDE}/synced/linked-middle`]: "link-to-dir", [`${CLAUDE}/synced/linked-middle/found/SKILL.md`]: "file",
      ...SKILL(`${CLAUDE}/synced/.hidden-middle/skill`),
      [`${middle}/deeper/inner/SKILL.md`]: "file",
      [`${CLAUDE}/synced/loose-skill/SKILL.md`]: "file",
    });
    expect(names(claude)).toEqual(["docx:synced", "pdf:synced"]);
    expect(JSON.stringify(result)).not.toContain("opaque");
  });

  it("gives one skill both labels when the same name is in the own folder and in the synced one", async () => {
    const { claude } = await read({ ...SKILL(`${CLAUDE}/pdf`), ...SKILL(`${CLAUDE}/synced/x/pdf`) });
    expect(names(claude)).toEqual(["pdf:own", "pdf:synced"]);
  });

  it("uses CLAUDE_CONFIG_DIR when it is absolute, and reads nothing of the home folder's .claude then", async () => {
    const { claude, listed } = await read({ ...SKILL("/c/claude/skills/moved"), ...SKILL("/c/claude/skills/synced/acct/moved-synced"), ...SKILL(`${CLAUDE}/stays`) }, { env: { CLAUDE_CONFIG_DIR: "/c/claude" }, allowed: ONLY_CLAUDE });
    expect(names(claude)).toEqual(["moved-synced:synced", "moved:own"]);
    expect(listed).toEqual(["/c/claude/skills", "/c/claude/skills/synced", "/c/claude/skills/synced/acct"]);
  });
});

describe("readSkillFolders, Codex", () => {
  it("walks both user folders, merges the same name of the two into one, and counts a nested skill by its folder name only", async () => {
    const { codex } = await read({ ...SKILL(`${AGENTS}/shared`), ...SKILL(`${CODEX}/shared`), ...SKILL(`${AGENTS}/group/inner/nested`), ...SKILL(`${CODEX}/mine`) });
    expect(names(codex)).toEqual(["mine:own", "nested:own", "shared:own"]);
  });

  it("does not walk into a skill, skips hidden folders, and follows links to folders", async () => {
    const { codex } = await read({
      ...SKILL(`${AGENTS}/outer`), ...SKILL(`${AGENTS}/outer/inner-skill`),
      ...SKILL(`${AGENTS}/.hidden`), ...SKILL(`${AGENTS}/group/.hidden-too`),
      [`${AGENTS}/linked`]: "link-to-dir", [`${AGENTS}/linked/SKILL.md`]: "file",
      [`${AGENTS}/linked-group`]: "link-to-dir", [`${AGENTS}/linked-group/deep/SKILL.md`]: "file",
      [`${AGENTS}/broken`]: "broken-link",
    });
    expect(names(codex)).toEqual(["deep:own", "linked:own", "outer:own"]);
  });

  it("finds a skill at depth 6 below the root and not one at depth 7", async () => {
    expect(MAX_WALK_DEPTH).toBe(6);
    const down = (levels: number): string => [AGENTS, ...Array.from({ length: levels - 1 }, (_, index) => `d${String(index + 1)}`), "leaf"].join("/");
    const { codex } = await read({ ...SKILL(down(6)), ...SKILL(`${down(7)}-too-deep`) });
    expect(names(codex)).toEqual(["leaf:own"]);
  });

  it("looks at 2000 folders of a root and then stops with no message: plain folders count too, and the other root has its own 2000", async () => {
    expect(MAX_FOLDERS_PER_ROOT).toBe(2000);
    const plain = Object.fromEntries(Array.from({ length: 1000 }, (_, index) => [`${AGENTS}/a${String(index).padStart(4, "0")}`, "dir" as const]));
    const skills = Object.fromEntries(Array.from({ length: 1001 }, (_, index) => Object.entries(SKILL(`${AGENTS}/b${String(index).padStart(4, "0")}`))).flat());
    const { codex, result } = await read({ ...plain, ...skills, ...SKILL(`${CODEX}/other-root`) });
    expect(codex.filter((skill) => skill.name.startsWith("b"))).toHaveLength(1000);
    expect(codex.map((skill) => skill.name)).toContain("b0999");
    expect(codex.map((skill) => skill.name)).not.toContain("b1000");
    expect(codex.map((skill) => skill.name)).toContain("other-root");
    expect(result.codex).toMatchObject({ unreadable: false });
  });

  it("looks at 20000 entries of a root, files included, and then stops with no message: one folder with very many files is not walked to the end", async () => {
    expect(MAX_ENTRIES_PER_ROOT).toBe(20_000);
    const files = (count: number): Record<string, Node> => Object.fromEntries(Array.from({ length: count }, (_, index) => [`${AGENTS}/a${String(index).padStart(5, "0")}`, "file" as const]));
    const within = await read({ ...files(MAX_ENTRIES_PER_ROOT - 1), ...SKILL(`${AGENTS}/b-skill`) }); // The skill is the 20000th entry.
    expect(names(within.codex)).toEqual(["b-skill:own"]);
    const beyond = await read({ ...files(MAX_ENTRIES_PER_ROOT), ...SKILL(`${AGENTS}/b-skill`) }); // It would be the 20001st.
    expect(beyond.codex).toEqual([]);
    expect(beyond.looked.filter((target) => target.startsWith(`${AGENTS}/a`))).toHaveLength(MAX_ENTRIES_PER_ROOT);
    expect(beyond.result.codex).toMatchObject({ unreadable: false });
  });

  it("lists the bundled skills as built-in and never as own: direct entries of .system with a SKILL.md, no link followed, the marker file ignored", async () => {
    const system = `${CODEX}/.system`;
    const { codex } = await read({
      ...SKILL(`${system}/imagegen`), ...SKILL(`${system}/openai-docs`),
      [`${system}/.codex-system-skills.marker`]: "file",
      [`${system}/linked`]: "link-to-dir", [`${system}/linked/SKILL.md`]: "file",
      [`${system}/group/nested/SKILL.md`]: "file",
      [`${system}/md-link/SKILL.md`]: "link-to-file",
    });
    expect(names(codex)).toEqual(["imagegen:built-in", "openai-docs:built-in"]);
  });

  it("uses CODEX_HOME when it is absolute for both the own and the bundled folder, and ~/.agents/skills stays where it is", async () => {
    const { codex, listed } = await read({ ...SKILL("/c/codex/skills/moved"), ...SKILL("/c/codex/skills/.system/bundled"), ...SKILL(`${AGENTS}/agents-one`) }, { env: { CODEX_HOME: "/c/codex" }, allowed: ONLY_CODEX });
    expect(names(codex)).toEqual(["agents-one:own", "bundled:built-in", "moved:own"]);
    expect(listed.every((dir) => dir.startsWith("/c/codex/skills") || dir.startsWith(AGENTS))).toBe(true);
  });
});

describe("readSkillFolders, what is listed and what is not", () => {
  const DECOYS: Record<string, Node> = {
    ...SKILL(`${HOME}/.claude/plugins/cache/market/plugin/1.0.0/skills/plugin-skill`),
    ...SKILL(`${HOME}/.claude/plugins/marketplaces/market/plugins/p/skills/catalog-skill`),
    ...SKILL(`${HOME}/.codex/plugins/cache/market/plugin/1.0.0/skills/codex-plugin-skill`),
    ...SKILL(`${HOME}/.claude/skills/.trash/old`),
    ...SKILL(`${HOME}/work/project/.claude/skills/project-skill`), ...SKILL(`${HOME}/work/project/.agents/skills/project-agent-skill`),
    ...SKILL("/etc/codex/skills/admin-skill"), ...SKILL(`${HOME}/.opencode/skills/opencode-skill`), ...SKILL(`${HOME}/.config/opencode/skills/opencode-skill-two`),
    [`${HOME}/.claude/settings.json`]: "file", [`${HOME}/.codex/config.toml`]: "file", [`${HOME}/.claude/skills/synced/manifest.json`]: "file",
    ...SKILL(`${HOME}/.claude/skills/real`), ...SKILL(`${HOME}/.claude/skills/synced/acct/synced-one`), ...SKILL(`${HOME}/.agents/skills/agent-one`), ...SKILL(`${HOME}/.codex/skills/codex-one`), ...SKILL(`${HOME}/.codex/skills/.system/builtin-one`),
  };

  it("lists only the folders of the spec, whatever else is on the machine, and no skill of a plugin, a project, the admin folder, or OpenCode appears", async () => {
    const { listed, claude, codex } = await read(DECOYS);
    expect(new Set(listed)).toEqual(new Set([
      `${HOME}/.claude/skills`, `${HOME}/.claude/skills/synced`, `${HOME}/.claude/skills/synced/acct`,
      `${HOME}/.agents/skills`, `${HOME}/.codex/skills`, `${HOME}/.codex/skills/.system`,
    ]));
    expect(names([...claude, ...codex])).toEqual(["agent-one:own", "builtin-one:built-in", "codex-one:own", "real:own", "synced-one:synced"]);
  });

  it("looks at the type of a SKILL.md and of a plugin.json by path, and of nothing else that is inside a skill folder", async () => {
    const { looked } = await read(DECOYS);
    const inside = looked.filter((target) => /\/(real|synced-one|agent-one|codex-one|builtin-one)\/./.test(target));
    expect(inside.every((target) => /\/SKILL\.md$|\/\.claude-plugin\/plugin\.json$/.test(target))).toBe(true);
  });

  it("lists nothing through `synced` or `.system` when either is itself a link to a folder full of skills: links are not followed there", async () => {
    const { listed, claude, codex } = await read({
      [`${CLAUDE}/synced`]: "link-to-dir", ...SKILL(`${CLAUDE}/synced/acct/pdf`),
      [`${CODEX}/.system`]: "link-to-dir", ...SKILL(`${CODEX}/.system/imagegen`),
    });
    expect(listed).not.toContain(`${CLAUDE}/synced`);
    expect(listed).not.toContain(`${CODEX}/.system`);
    expect([claude, codex]).toEqual([[], []]);
  });

  it("lists nothing of a CLI that is not allowed, and calls it `off`", async () => {
    for (const [allowed, off, on, listed] of [[ONLY_CLAUDE, "codex", "claude-code", [`${HOME}/.claude/skills`, `${HOME}/.claude/skills/synced`, `${HOME}/.claude/skills/synced/acct`]], [ONLY_CODEX, "claude-code", "codex", [`${HOME}/.agents/skills`, `${HOME}/.codex/skills`, `${HOME}/.codex/skills/.system`]]] as const) {
      const run = await read(DECOYS, { allowed });
      expect(run.result[off], off).toEqual({ state: "off" });
      expect(run.result[on].state, on).toBe("read");
      expect(new Set(run.listed), on).toEqual(new Set(listed));
    }
    const none = await read(DECOYS, { allowed: new Set<Provider>(["opencode"]) });
    expect(none.result).toEqual({ "claude-code": { state: "off" }, codex: { state: "off" } });
    expect(none.listed).toEqual([]);
    expect(none.looked).toEqual([]);
  });
});

describe("readSkillFolders, folders that are missing, unreadable, or change", () => {
  it("says nothing for a folder that does not exist: no skills, and not unreadable", async () => {
    const { result } = await read({});
    expect(result).toEqual({ "claude-code": { state: "read", skills: [], unreadable: false }, codex: { state: "read", skills: [], unreadable: false } });
  });

  it("marks a CLI unreadable when one of its top folders exists and cannot be listed, and still lists what it could", async () => {
    const { result } = await read({ ...SKILL(`${CLAUDE}/alpha`), [`${CLAUDE}/synced`]: "dir", ...SKILL(`${CODEX}/codex-one`), ...SKILL(`${AGENTS}/agent-one`) }, { unreadable: [`${CLAUDE}/synced`, AGENTS] });
    expect(result["claude-code"]).toEqual({ state: "read", skills: [{ provider: "claude-code", name: "alpha", source: "own" }], unreadable: true });
    expect(result.codex).toMatchObject({ state: "read", unreadable: true });
    expect(names(result.codex.state === "read" ? result.codex.skills : [])).toEqual(["codex-one:own"]);
  });

  it("skips, with no message, a folder below the top that cannot be listed (it may have vanished while Claude Code syncs): it is not an unreadable CLI", async () => {
    const middle = `${CLAUDE}/synced/acct`;
    const { result } = await read({ ...SKILL(`${middle}/one`), ...SKILL(`${AGENTS}/locked/inner`), ...SKILL(`${AGENTS}/fine`) }, { unreadable: [middle, `${AGENTS}/locked`] });
    expect(result["claude-code"]).toEqual({ state: "read", skills: [], unreadable: false });
    expect(result.codex).toMatchObject({ unreadable: false });
    expect(names(result.codex.state === "read" ? result.codex.skills : [])).toEqual(["fine:own"]);
  });

  it("turns a listing or a type check that throws into `unreadable` and `not a skill`, never a rejection", async () => {
    const files: SkillFiles = { list: async () => { throw new Error("EACCES /Users/someone/secret"); }, kind: async () => { throw new Error("EACCES /Users/someone/secret"); } };
    const result = await readSkillFolders({ home: HOME, env: {}, files, allowed: BOTH, signal: NEVER_STOPPED });
    expect(result).toEqual({ "claude-code": { state: "read", skills: [], unreadable: true }, codex: { state: "read", skills: [], unreadable: true } });
    expect(JSON.stringify(result)).not.toContain("someone");
  });

  it("lists and looks at nothing more once the signal is aborted: the walk of a run nobody waits for stops", async () => {
    const controller = new AbortController();
    const fake = fakeFiles({ ...SKILL(`${CLAUDE}/a`), ...SKILL(`${CLAUDE}/b`), ...SKILL(`${CLAUDE}/synced/x/c`) });
    const files: SkillFiles = { list: async (dir) => { const outcome = await fake.files.list(dir); controller.abort(); return outcome; }, kind: fake.files.kind };
    const result = await readSkillFolders({ home: HOME, env: {}, files, allowed: ONLY_CLAUDE, signal: controller.signal });
    expect(fake.listed).toEqual([CLAUDE]);
    expect(fake.looked).toEqual([]);
    expect(result["claude-code"]).toEqual({ state: "read", skills: [], unreadable: false });
  });

  it("starts nothing when it was aborted before it began", async () => {
    const controller = new AbortController();
    controller.abort();
    const { listed, looked } = await read(SKILL(`${CLAUDE}/a`), { signal: controller.signal });
    expect([listed, looked]).toEqual([[], []]);
  });
});
