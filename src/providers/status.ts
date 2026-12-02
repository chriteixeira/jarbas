import type { Provider } from "../catalog/catalog.js";

/** How far Mirante's support of a provider has been checked. `experimental` is built and tested with fakes only, never run for real. */
export type SupportStatus = "stable" | "experimental";

/** The status of every provider. A new provider without one does not compile. OpenCode has not been run by Mirante for real yet (see AGENTS.md). */
const STATUS: Record<Provider, SupportStatus> = { "claude-code": "stable", codex: "stable", opencode: "experimental" };

export function providerStatus(provider: Provider): SupportStatus {
  return STATUS[provider];
}

/** The label that the screens show next to an experimental provider, or "" for a stable one. */
export const EXPERIMENTAL_LABEL = "experimental";

export function statusLabel(provider: Provider): string {
  return providerStatus(provider) === "experimental" ? EXPERIMENTAL_LABEL : "";
}
