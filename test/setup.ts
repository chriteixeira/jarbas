import { afterEach, expect, vi } from "vitest";
import { readConfigFile } from "../src/inventory/mcp/config-file.js";
import { realSkillFiles } from "../src/inventory/skills/skills-files.js";
import { listFolder } from "../src/backup/folder-names.js";
import { spawnVersion } from "../src/inventory/spawn.js";
import { spawnOsascript, spawnOsascriptSelect } from "../src/launch/osascript-spawn.js";
import { spawnNative } from "../src/launch/spawn.js";
import { spawnTmux, spawnTmuxPanes } from "../src/launch/tmux-spawn.js";
import { spawnPs } from "../src/launch/ps-spawn.js";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { spawnClaude } from "../src/providers/claude/spawn.js";
import { spawnClaudeAgents } from "../src/providers/claude/agents-spawn.js";
import { spawnCodex } from "../src/providers/codex/spawn.js";
import { spawnOpencode } from "../src/providers/opencode/spawn.js";
import { fetchLatest } from "../src/update/registry-fetch.js";

// Automated tests never call providers. Strip credentials so a test that forgets
// to inject a fake cannot reach a real provider with the developer's login.
const stripped = [
  "CLAUDE_CODE_OAUTH_TOKEN",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "OPENAI_API_KEY",
  "CODEX_API_KEY",
  "CODEX_HOME",
  // A test run from inside tmux must not see it: the tmux targets read these from an injected environment only.
  "TMUX",
  "TMUX_PANE",
  // And from inside iTerm2: the iTerm2 targets read these from an injected environment only.
  "LC_TERMINAL",
  "TERM_PROGRAM",
  "ITERM_SESSION_ID",
  // And from an ssh session: iTerm2 targets are refused over ssh, and that too is read from an injected environment only.
  "SSH_CONNECTION",
  "SSH_TTY",
];

for (const key of stripped) {
  delete process.env[key];
}

// A test that forgets to inject a lister must fail loudly instead of reading the real
// ~/.claude through the SDK. Tests that exercise the default lister use this mock. The same for `query`,
// which the account read of Claude Code's overview uses: a test that forgets to inject a fake fails before any `claude` can start.
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  listSessions: vi.fn(async () => {
    throw new Error("Tests must inject a fake lister: the real Claude SDK listing is never called.");
  }),
  getSessionInfo: vi.fn(async () => {
    throw new Error("Tests must inject a fake lookup: the real Claude SDK lookup is never called.");
  }),
  query: vi.fn(() => {
    throw new Error("Tests must inject a fake query: the real Claude SDK query is never called.");
  }),
}));

// And for the account read of Claude Code's overview: the one module that starts `claude` for it is replaced.
vi.mock("../src/providers/claude/spawn.js", () => ({
  spawnClaude: vi.fn(() => {
    throw new Error("Tests must inject a fake spawn: a real claude process is never started.");
  }),
}));

// Same for Codex: the one module that starts a real process is replaced. A test that forgets to
// inject a fake spawn fails here, before any `codex` can start.
vi.mock("../src/providers/codex/spawn.js", () => ({
  spawnCodex: vi.fn(() => {
    throw new Error("Tests must inject a fake spawn: a real codex process is never started.");
  }),
}));

// And for OpenCode: the one module that starts `opencode` for listing or the exists check is replaced.
vi.mock("../src/providers/opencode/spawn.js", () => ({
  spawnOpencode: vi.fn(() => {
    throw new Error("Tests must inject a fake spawn: a real opencode process is never started.");
  }),
}));

// And for opening a session: the one module that starts a native CLI is replaced, so a test that
// forgets to inject a fake launch spawn fails before any `claude`, `codex`, or `opencode` can start.
vi.mock("../src/launch/spawn.js", () => ({
  spawnNative: vi.fn(() => {
    throw new Error("Tests must inject a fake launch spawn: a real native CLI is never started.");
  }),
}));

// And for tmux: the one module that starts tmux is replaced, so a test that forgets to inject a fake
// tmux spawn fails before the user's tmux server can be touched.
// Its `list-panes` read (the pane of a running session) is replaced too.
vi.mock("../src/launch/tmux-spawn.js", () => ({
  spawnTmux: vi.fn(() => {
    throw new Error("Tests must inject a fake tmux spawn: a real tmux is never started.");
  }),
  spawnTmuxPanes: vi.fn(() => {
    throw new Error("Tests must inject a fake tmux panes spawn: a real tmux list-panes is never started.");
  }),
}));

// And for `ps`, which finds the terminal of a running session: the one module that starts it is replaced, so a test that forgets to inject a
// fake ps spawn fails before a real `ps` can look at a process.
vi.mock("../src/launch/ps-spawn.js", () => ({
  spawnPs: vi.fn(() => {
    throw new Error("Tests must inject a fake ps spawn: a real ps is never started.");
  }),
}));

// And for osascript: the one module that starts it is replaced, so a test that forgets to inject a
// fake osascript spawn fails before any Apple Event can reach iTerm2 or ask for a macOS permission.
// Its select read (bringing the iTerm2 session of a running session to the front) is replaced too.
vi.mock("../src/launch/osascript-spawn.js", () => ({
  spawnOsascript: vi.fn(() => {
    throw new Error("Tests must inject a fake osascript spawn: a real osascript is never started.");
  }),
  spawnOsascriptSelect: vi.fn(() => {
    throw new Error("Tests must inject a fake osascript select spawn: a real osascript is never started.");
  }),
}));

// And for the version checks on Home: the one module that starts `<program> --version` is replaced, so a test
// that forgets to inject a fake version spawn fails before any `claude`, `codex`, or `opencode` can start.
vi.mock("../src/inventory/spawn.js", () => ({
  spawnVersion: vi.fn(() => {
    throw new Error("Tests must inject a fake version spawn: a real --version check is never started.");
  }),
}));

// And for the running sessions: the one module that starts `claude agents --json` is replaced, so a test that forgets to inject a fake running
// spawn fails before any real `claude` can start.
vi.mock("../src/providers/claude/agents-spawn.js", () => ({
  spawnClaudeAgents: vi.fn(() => {
    throw new Error("Tests must inject a fake running spawn: a real claude agents --json is never started.");
  }),
}));

// And for the MCP servers screen: the one module that opens the native CLIs' config files (`~/.claude.json`, `~/.codex/config.toml`,
// which hold secrets and account data) is replaced, so a test that forgets to inject a fake read fails before any real file is opened.
vi.mock("../src/inventory/mcp/config-file.js", () => ({
  readConfigFile: vi.fn(() => {
    throw new Error("Tests must inject a fake config read: a real config file is never opened.");
  }),
}));

// And for the Skills area: the one module that lists the native CLIs' skill folders (`~/.claude/skills`, `~/.agents/skills`, `~/.codex/skills`) is
// replaced, so a test that forgets to inject a fake file access fails before any real folder is listed or looked at.
vi.mock("../src/inventory/skills/skills-files.js", () => ({
  realSkillFiles: {
    list: vi.fn(() => {
      throw new Error("Tests must inject a fake skill file access: a real skill folder is never listed.");
    }),
    kind: vi.fn(() => {
      throw new Error("Tests must inject a fake skill file access: a real skill path is never looked at.");
    }),
  },
}));

// And for the Restore area's folder search and folder completion: the one module that lists a folder for them is replaced, so a test that forgets
// to inject a fake listing fails before any real folder (the home folder above all) is listed.
vi.mock("../src/backup/folder-names.js", () => ({
  listFolder: vi.fn(() => {
    throw new Error("Tests must inject a fake folder listing: a real folder is never listed.");
  }),
}));

// And for the update check: the one module that makes a network request (the npm registry) is replaced, so a test that forgets to inject a
// fake registry fails before any request leaves the machine.
vi.mock("../src/update/registry-fetch.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../src/update/registry-fetch.js")>(),
  fetchLatest: vi.fn(() => {
    throw new Error("Tests must inject a fake registry: the real npm registry is never asked.");
  }),
}));

// Behind it, the global `fetch` itself: no test may reach the network, through that module or any other way. The module's own test stubs it.
// Only a request that leaves the process is refused: Ink's layout engine loads its WebAssembly through `fetch` of a `data:` URL.
const realFetch = globalThis.fetch.bind(globalThis);
const leavesProcess = (input: Parameters<typeof fetch>[0]): boolean => {
  const url = input instanceof Request ? input.url : String(input);
  return !url.startsWith("data:") && !url.startsWith("blob:");
};
const networkFetches = vi.fn();
globalThis.fetch = (input, init) => {
  if (!leavesProcess(input)) return realFetch(input, init);
  networkFetches();
  throw new Error("Tests must not use the network: a real request is never made.");
};

// `vi.waitFor` gives up after 1 second unless told otherwise. A screen with several renders can need longer on a busy or slow
// machine (CI), and a wait that times out there is a flaky failure, not a finding. A call that passes its own timeout keeps it.
// It stays below the 5 second test limit, so a wait that really fails reports its own error and not the test timeout.
const WAIT_FOR_TIMEOUT_MS = 3000;
const waitFor = vi.waitFor.bind(vi);
vi.waitFor = ((callback, options) => waitFor(callback, typeof options === "number" ? options : { timeout: WAIT_FOR_TIMEOUT_MS, ...options })) as typeof vi.waitFor;

afterEach(() => {
  expect(vi.mocked(query), "a test reached the real Claude SDK query").not.toHaveBeenCalled();
  expect(vi.mocked(spawnClaude), "a test reached the real claude spawn").not.toHaveBeenCalled();
  expect(vi.mocked(spawnCodex), "a test reached the real codex spawn").not.toHaveBeenCalled();
  expect(vi.mocked(spawnOpencode), "a test reached the real opencode spawn").not.toHaveBeenCalled();
  expect(vi.mocked(spawnNative), "a test reached the real launch spawn").not.toHaveBeenCalled();
  expect(vi.mocked(spawnTmux), "a test reached the real tmux spawn").not.toHaveBeenCalled();
  expect(vi.mocked(spawnTmuxPanes), "a test reached the real tmux list-panes spawn").not.toHaveBeenCalled();
  expect(vi.mocked(spawnPs), "a test reached the real ps spawn").not.toHaveBeenCalled();
  expect(vi.mocked(spawnOsascript), "a test reached the real osascript spawn").not.toHaveBeenCalled();
  expect(vi.mocked(spawnOsascriptSelect), "a test reached the real osascript select spawn").not.toHaveBeenCalled();
  expect(vi.mocked(spawnVersion), "a test reached the real version spawn").not.toHaveBeenCalled();
  expect(vi.mocked(spawnClaudeAgents), "a test reached the real claude agents spawn").not.toHaveBeenCalled();
  expect(vi.mocked(readConfigFile), "a test reached the real config file read").not.toHaveBeenCalled();
  expect(vi.mocked(realSkillFiles.list), "a test reached the real skill folder listing").not.toHaveBeenCalled();
  expect(vi.mocked(realSkillFiles.kind), "a test reached the real skill path check").not.toHaveBeenCalled();
  expect(vi.mocked(listFolder), "a test reached the real folder listing").not.toHaveBeenCalled();
  expect(vi.mocked(fetchLatest), "a test reached the real npm registry request").not.toHaveBeenCalled();
  expect(networkFetches, "a test reached the network through the real fetch").not.toHaveBeenCalled();
});
