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
