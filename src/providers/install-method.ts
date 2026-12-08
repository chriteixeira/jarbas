import type { Provider } from "../catalog/catalog.js";

/**
 * How a CLI was installed, as a fixed label: the only thing that leaves the lookup (`resolveInstallMethod` in `cli-detect.ts`). The resolved
 * path it is read from is never stored, logged, printed, or passed on.
 */
export type InstallMethod = "homebrew" | "npm" | "nvm" | "native" | "unknown";

/** Homebrew's own package folders: a formula (`Cellar`) or a cask (`Caskroom`). A program in them is Homebrew's, even when it is a Node package inside. */
const HOMEBREW_PACKAGES = ["/opt/homebrew/Cellar/", "/opt/homebrew/Caskroom/", "/usr/local/Cellar/", "/usr/local/Caskroom/", "/home/linuxbrew/.linuxbrew/Cellar/", "/home/linuxbrew/.linuxbrew/Caskroom/"];
/** Homebrew's prefixes. Checked after the npm segment: `/opt/homebrew/lib/node_modules/` is an npm global install with Homebrew's Node. */
const HOMEBREW_PREFIXES = ["/opt/homebrew/", "/usr/local/Homebrew/", "/home/linuxbrew/"];
/** Where the native installers put the program, as their documentation says. Codex's script leaves a plain file in `~/.local/bin`, which says nothing, so Codex has none. */
const NATIVE_SEGMENTS: Record<Provider, readonly string[]> = {
  "claude-code": ["/.local/share/claude/"],
  codex: [],
  opencode: ["/.opencode/"],
};

const startsWithAny = (text: string, prefixes: readonly string[]): boolean => prefixes.some((prefix) => text.startsWith(prefix));
const containsAny = (text: string, segments: readonly string[]): boolean => segments.some((segment) => text.includes(segment));

/**
 * The install method of `provider`'s program from its resolved (real) path, by fixed prefixes and folder names, in this order: nvm (`/.nvm/`),
 * Homebrew's package folders, an npm global install (a `/node_modules/` folder, `/lib/node_modules/` included), Homebrew's other prefixes, the
 * provider's native installer, and otherwise `unknown`. A pnpm or Bun global install also has a `node_modules` folder and reads as npm. Pure.
 */
export function installMethod(provider: Provider, realPath: string): InstallMethod {
  if (realPath.includes("/.nvm/")) return "nvm";
  if (startsWithAny(realPath, HOMEBREW_PACKAGES)) return "homebrew";
  if (realPath.includes("/node_modules/")) return "npm";
  if (startsWithAny(realPath, HOMEBREW_PREFIXES)) return "homebrew";
  if (containsAny(realPath, NATIVE_SEGMENTS[provider])) return "native";
  return "unknown";
}
