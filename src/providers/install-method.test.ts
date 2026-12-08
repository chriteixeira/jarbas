import { describe, expect, it } from "vitest";
import type { Provider } from "../catalog/catalog.js";
import { installMethod } from "./install-method.js";
import type { InstallMethod } from "./install-method.js";

const HOME = "/Users/someone";

describe("installMethod", () => {
  const table: [string, Provider, string, InstallMethod][] = [
    ["Homebrew cask on Apple silicon", "claude-code", "/opt/homebrew/Caskroom/claude-code/2.1.150/claude", "homebrew"],
    ["Homebrew cask on Intel", "codex", "/usr/local/Caskroom/codex/0.167.2/codex-x86_64-apple-darwin", "homebrew"],
    ["Homebrew formula on Intel", "opencode", "/usr/local/Cellar/opencode/2.4.2/bin/opencode", "homebrew"],
    ["Homebrew's own folder on Intel", "codex", "/usr/local/Homebrew/Library/bin/codex", "homebrew"],
    ["Homebrew on Linux", "opencode", "/home/linuxbrew/.linuxbrew/bin/opencode", "homebrew"],
    ["a Node package inside a Homebrew formula", "claude-code", "/opt/homebrew/Cellar/claude-code/2.1.150/libexec/lib/node_modules/@anthropic-ai/claude-code/cli.js", "homebrew"],
    ["npm global with Homebrew's Node", "claude-code", "/opt/homebrew/lib/node_modules/@anthropic-ai/claude-code/cli.js", "npm"],
    ["npm global with the system Node", "codex", "/usr/local/lib/node_modules/@openai/codex/bin/codex.js", "npm"],
    ["npm global in a user prefix", "opencode", `${HOME}/.npm-global/lib/node_modules/opencode-ai/bin/opencode`, "npm"],
    ["a node_modules folder anywhere", "codex", `${HOME}/Library/pnpm/global/5/node_modules/@openai/codex/bin/codex.js`, "npm"],
    ["nvm", "claude-code", `${HOME}/.nvm/versions/node/v22.13.0/lib/node_modules/@anthropic-ai/claude-code/cli.js`, "nvm"],
    ["nvm on Linux", "codex", "/home/someone/.nvm/versions/node/v24.1.0/lib/node_modules/@openai/codex/bin/codex.js", "nvm"],
    ["Claude Code's native installer", "claude-code", `${HOME}/.local/share/claude/versions/2.1.150`, "native"],
    ["OpenCode's install script", "opencode", `${HOME}/.opencode/bin/opencode`, "native"],
    ["Codex's install script (a plain file that says nothing)", "codex", `${HOME}/.local/bin/codex`, "unknown"],
    ["another CLI's native folder", "codex", `${HOME}/.local/share/claude/versions/2.1.150`, "unknown"],
    ["OpenCode's folder for Claude Code", "claude-code", `${HOME}/.opencode/bin/claude`, "unknown"],
    ["a system folder", "claude-code", "/usr/bin/claude", "unknown"],
    ["a name that only looks like a prefix", "codex", "/opt/homebrewish/bin/codex", "unknown"],
    ["a folder named like nvm without the dot", "opencode", `${HOME}/nvm/bin/opencode`, "unknown"],
    ["empty", "claude-code", "", "unknown"],
  ];

  it.each(table)("%s", (_name, provider, realPath, method) => {
    expect(installMethod(provider, realPath)).toBe(method);
  });
});
