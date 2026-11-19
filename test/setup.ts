import { vi } from "vitest";

// Automated tests never call providers. Strip credentials so a test that forgets
// to inject a fake cannot reach a real provider with the developer's login.
const stripped = [
  "CLAUDE_CODE_OAUTH_TOKEN",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "OPENAI_API_KEY",
  "CODEX_API_KEY",
  "CODEX_HOME",
];

for (const key of stripped) {
  delete process.env[key];
}

// A test that forgets to inject a lister must fail loudly instead of reading the real
// ~/.claude through the SDK. Tests that exercise the default lister use this mock.
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  listSessions: vi.fn(async () => {
    throw new Error("Tests must inject a fake lister: the real Claude SDK listing is never called.");
  }),
}));
