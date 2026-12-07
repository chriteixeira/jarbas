// Builds the fake home for the README demo. Everything here is invented. Run: node demo/setup.mjs
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOME = path.join(path.dirname(fileURLToPath(import.meta.url)), ".home");
const NOW = Date.now();
const HOUR = 3_600_000;

fs.rmSync(HOME, { recursive: true, force: true });

const at = (...parts) => path.join(HOME, ...parts);
const write = (file, text, mode) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, mode ? { mode } : undefined);
};
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
/** A stable UUID (version 4 shape) from a seed, so every run makes the same IDs. */
function uuid(seed) {
  const h = createHash("sha1").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
const iso = (hoursAgo) => new Date(NOW - hoursAgo * HOUR).toISOString();

// Config: Claude Code and Codex checked, all features on, manual sync.
write(at(".jarbas", "config.json"), json({
  version: 3,
  discovery: { syncMode: "manual", include: [], exclude: [] },
  setup: { saved: true, clis: ["claude-code", "codex"], features: ["sync", "mcp", "skills"], savedAt: iso(24 * 21) },
}));

// Catalog: [provider, project folder (under the fake home), title, hours since last activity, branch, extras]
const SESSIONS = [
  ["claude-code", "code/shop-api", "Fix flaky checkout test", 2, "fix/checkout-flaky-test"],
  ["codex", "code/mobile-app", "Add dark mode to settings", 5, "feat/dark-mode"],
  ["claude-code", "work/billing-service", "Migrate CI to pnpm 10", 20, "chore/pnpm-10", { title: "CI: move to pnpm 10", purpose: "Cut install time on the build agents" }],
  ["codex", "code/docs-site", "Rewrite the getting started page", 30, "docs/getting-started"],
  ["claude-code", "oss/markdown-lint", "Add rule for duplicate headings", 52, "feat/duplicate-headings"],
  ["claude-code", "code/shop-api", "Paginate the orders endpoint", 76, "feat/orders-pagination", { purpose: "Needed before the mobile release" }],
  ["codex", "work/billing-service", "Retry failed invoice webhooks", 100, "fix/webhook-retries"],
  ["claude-code", "code/mobile-app", "Speed up cold start on Android", 130, "perf/cold-start"],
  ["codex", "oss/markdown-lint", "Fix false positive in table check", 170, "fix/table-false-positive", { title: "Table check false positive", purpose: "Reported in issue 214" }],
  ["claude-code", "code/docs-site", "Add search to the sidebar", 210, "feat/sidebar-search"],
  ["codex", "code/shop-api", "Add checkout retry tests", 260, "test/checkout-retries"],
  ["claude-code", "work/billing-service", "Explain the proration logic", 330, "main"],
  ["codex", "code/mobile-app", "Upgrade navigation library", 400, "chore/navigation-upgrade", { archived: true }],
  ["claude-code", "oss/markdown-lint", "Set up release automation", 490, "chore/release-automation"],
];

const entries = SESSIONS.map(([provider, project, title, hoursAgo, branch, extra = {}], index) => {
  const updated = iso(hoursAgo);
  const created = iso(hoursAgo + 6 + (index % 5) * 3);
  const projectPath = at(project);
  fs.mkdirSync(projectPath, { recursive: true });
  return {
    id: uuid(`catalog-${index}`),
    provider,
    nativeSessionId: uuid(`native-${provider}-${index}`),
    projectPath,
    ...(extra.title ? { title: extra.title } : {}),
    ...(extra.purpose ? { purpose: extra.purpose } : {}),
    source: "discovered",
    native: { title, createdAt: created, updatedAt: updated, gitBranch: branch, sizeBytes: 40_000 + index * 23_117 },
    missing: false,
    firstSeenAt: created,
    createdAt: created,
    updatedAt: updated,
    archived: extra.archived === true,
  };
});
write(at(".jarbas", "catalog.json"), json({ version: 2, entries }));

// Claude Code MCP servers.
write(at(".claude.json"), json({
  mcpServers: {
    github: { type: "http", url: "https://mcp.example.com/github" },
    filesystem: { type: "stdio", command: "demo-mcp-files", args: ["--root", "."] },
    "docs-search": { type: "sse", url: "https://mcp.example.com/docs/sse" },
    postgres: { type: "stdio", command: "demo-mcp-postgres", args: [] },
  },
}));

// Codex MCP servers, one disabled.
write(at(".codex", "config.toml"), [
  "[mcp_servers.linear]",
  'url = "https://mcp.example.com/linear"',
  "",
  "[mcp_servers.playwright]",
  'command = "demo-mcp-browser"',
  "args = []",
  "",
  "[mcp_servers.sentry]",
  'url = "https://mcp.example.com/sentry"',
  "enabled = false",
  "",
].join("\n"));

// Skills: folders with a one-line SKILL.md (only the folder name is ever shown).
const skills = {
  ".claude/skills": ["code-review", "commit-helper", "release-notes", "sql-explainer", "test-writer"],
  ".claude/skills/synced/demo-org": ["brand-voice", "meeting-notes"],
  ".agents/skills": ["pr-summary", "changelog-writer"],
  ".codex/skills": ["refactor-plan", "api-docs"],
  ".codex/skills/.system": ["skill-installer"],
};
for (const [root, names] of Object.entries(skills)) {
  for (const name of names) write(at(root, name, "SKILL.md"), `Demo skill: ${name}\n`);
}

// Fake CLIs. They print the version line the real ones print, and never start anything.
const fakeCli = (name, version) => `#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "${version}"
else
  echo "demo: ${name} would start here"
fi
exit 0
`;
write(at("bin", "claude"), fakeCli("claude", "2.1.150 (Claude Code)"), 0o755);
write(at("bin", "codex"), fakeCli("codex", "codex-cli 0.167.2"), 0o755);
fs.chmodSync(at("bin", "claude"), 0o755);
fs.chmodSync(at("bin", "codex"), 0o755);

console.log(`Demo home ready: ${entries.length} sessions.`);
