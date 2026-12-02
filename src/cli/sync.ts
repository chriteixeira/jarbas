import type { Command } from "commander";
import type { Provider } from "../catalog/catalog.js";
import { consentOf, inventoryConsentOf, setConsent, setInventoryConsent } from "../config/config.js";
import type { DiscoveryConfig } from "../config/config.js";
import { INVENTORY_QUESTION, consentQuestion, consentText, inventoryConsentText, isYes } from "../discovery/consent.js";
import { NO_COUNTS, syncCatalog } from "../discovery/sync.js";
import type { SyncCounts, SyncFailure, SyncOutcome, SyncWarning } from "../discovery/sync.js";
import { DETECT_TIMEOUT_MS, detectWithTimeout } from "../launch/open.js";
import type { CliDetection, SessionLister } from "../providers/types.js";
import { LockedError } from "../storage/lock-file.js";
import type { CliContext } from "./context.js";
import { terminalSafe } from "./context.js";

const NON_INTERACTIVE = "Discovery needs your consent and this is not a terminal. Run `mirante sync` in a terminal, or pass --yes to grant it.";
const NO_ENABLED_PROVIDER = "No provider has consent, so nothing was read. Run `mirante config consent grant <provider>` to enable one.";
const LIST_HINT = "discovery is off until you consent. Run `mirante sync` to review and enable it, or pass --no-sync to hide this hint.";

/**
 * What the TUI's status line says when the sync itself could not run (the config or the catalog). Fixed texts of at most 78
 * characters: the error's own message can carry a file path (the lock error does) and is only for stderr.
 */
export const SYNC_ERROR_TEXTS = {
  locked: "Sync skipped: the catalog or config is locked. Run mirante sync to see why.",
  failed: "Sync skipped: the catalog or config could not be used. Run mirante sync.",
} as const;

/**
 * A sync warning as the TUI's status line says it: the provider and one fixed sentence, at most 78 characters (the warning's own
 * message, which `list` prints on stderr, is up to 100). Pinned for every provider and kind in `src/launch/status-texts.test.ts`.
 */
export function statusWarningText(warning: SyncWarning): string {
  return warning.kind === "empty"
    ? `Sync warning: ${warning.provider} listed no sessions; existing entries were kept.`
    : `Sync warning: ${warning.provider} listing incomplete; missing ones were not checked.`;
}

export type ProviderStatus = "synced" | "not-installed" | "unsupported" | "declined" | "no-consent" | "failed";
/** One provider's line in the `sync` report. `detail` is fixed text, set only for a failed or unsupported provider. */
export interface ProviderReport {
  provider: Provider;
  cli: CliDetection["cli"];
  status: ProviderStatus;
  sessions?: number;
  detail?: string;
}
interface Detected {
  lister: SessionLister;
  cli: CliDetection["cli"];
}
type Decision = { status: "sync" } | { status: Exclude<ProviderStatus, "synced" | "failed" | "unsupported"> };

function formatCounts(counts: SyncCounts): string {
  return `Synced: ${counts.added} added, ${counts.updated} updated, ${counts.markedMissing} marked missing, ${counts.skipped} skipped, ${counts.filteredOut} filtered out.`;
}

// Failure and warning messages are fixed text built by the sync module, never a provider's own message.
function formatFailure(failure: SyncFailure): string {
  return terminalSafe(failure.message);
}

function formatWarning(warning: SyncWarning): string {
  return terminalSafe(warning.message);
}

function reportDetail(report: ProviderReport): string {
  switch (report.status) {
    case "synced": return `${report.sessions ?? 0} session${report.sessions === 1 ? "" : "s"}`;
    case "not-installed": return "skipped";
    case "unsupported": return `skipped (${terminalSafe(report.detail ?? "this version is not supported")})`;
    case "declined": return `consent declined, skipped (enable with: mirante config consent grant ${report.provider})`;
    case "no-consent": return "no consent yet, skipped";
    case "failed": return `listing failed (${terminalSafe(report.detail ?? "unknown error")})`;
  }
}

function formatReport(report: ProviderReport): string {
  return `${report.provider}: ${report.cli === "found" ? "CLI found" : "CLI not found"}, ${reportDetail(report)}`;
}

/** The detected `cli` of one lister. A detection that throws or takes longer than `timeoutMs` counts as not found. */
async function detectOne(lister: SessionLister, timeoutMs: number): Promise<Detected> {
  const detection = await detectWithTimeout(() => lister.detect(), timeoutMs);
  return { lister, cli: detection.cli };
}

function detectAll(context: CliContext, listers: SessionLister[]): Promise<Detected[]> {
  const timeoutMs = context.deps.detectTimeoutMs ?? DETECT_TIMEOUT_MS;
  return Promise.all(listers.map((lister) => detectOne(lister, timeoutMs)));
}

async function runDiscovery(context: CliContext, command: Command, discovery: DiscoveryConfig, listers: SessionLister[]): Promise<SyncOutcome> {
  return syncCatalog(context.catalog(command), listers, {
    include: discovery.include, exclude: discovery.exclude,
    tempRoots: context.deps.tempRoots, timeoutMs: context.deps.syncTimeoutMs,
  });
}

/** Shows one provider's consent text, asks unless `yes`, and stores the answer. Returns true when granted. */
async function askConsent(context: CliContext, command: Command, provider: Provider, yes: boolean | undefined): Promise<boolean> {
  const locations = { catalogFile: terminalSafe(context.catalog(command).file), configFile: terminalSafe(context.config(command).file) };
  context.writeError(`${consentText(provider, locations)}\n`);
  const granted = yes === true || isYes(await context.prompt(consentQuestion(provider)));
  await context.config(command).update((discovery, now) => setConsent(discovery, provider, granted ? "granted" : "declined", now));
  return granted;
}

/**
 * A provider that needs its CLI and has none is skipped before any question. A stored answer is
 * never overridden, not even by `--yes`, and a stored decline is not asked again.
 */
async function decide(context: CliContext, command: Command, found: Detected, discovery: DiscoveryConfig, yes: boolean | undefined): Promise<Decision> {
  const { provider, needsCli } = found.lister;
  if (needsCli && found.cli === "not-found") return { status: "not-installed" };
  const stored = consentOf(discovery, provider);
  if (stored === "granted") return { status: "sync" };
  if (stored === "declined") return { status: "declined" };
  if (!yes && !context.isInteractive()) return { status: "no-consent" };
  return (await askConsent(context, command, provider, yes)) ? { status: "sync" } : { status: "declined" };
}

async function decideAll(context: CliContext, command: Command, detected: Detected[], yes: boolean | undefined): Promise<{ reports: ProviderReport[]; toSync: SessionLister[] }> {
  const { discovery } = await context.config(command).read();
  const reports: ProviderReport[] = [];
  const toSync: SessionLister[] = [];
  for (const found of detected) { // One at a time: each may ask a question.
    const decision = await decide(context, command, found, discovery, yes);
    if (decision.status === "sync") { toSync.push(found.lister); continue; }
    reports.push({ provider: found.lister.provider, cli: found.cli, status: decision.status });
  }
  return { reports, toSync };
}

function applyOutcome(reports: ProviderReport[], detected: Detected[], outcome: SyncOutcome): void {
  const cliOf = (provider: Provider): CliDetection["cli"] => detected.find((found) => found.lister.provider === provider)?.cli ?? "not-found";
  for (const item of outcome.listed) reports.push({ provider: item.provider, cli: cliOf(item.provider), status: "synced", sessions: item.sessions });
  for (const failure of outcome.failures) reports.push({ provider: failure.provider, cli: cliOf(failure.provider), status: "failed", detail: failure.detail });
  for (const item of outcome.unsupported) reports.push({ provider: item.provider, cli: cliOf(item.provider), status: "unsupported", detail: item.message });
  for (const provider of outcome.unavailable) reports.push({ provider, cli: "not-found", status: "not-installed" });
}

function inListerOrder(reports: ProviderReport[], listers: SessionLister[]): ProviderReport[] {
  const order = listers.map((lister) => lister.provider);
  return [...reports].sort((a, b) => order.indexOf(a.provider) - order.indexOf(b.provider));
}

function printReport(context: CliContext, reports: ProviderReport[], counts: SyncCounts, warnings: string[], listedAny: boolean, json: boolean | undefined): void {
  if (json) {
    const providers = reports.map(({ provider, cli, status, sessions, detail }) => ({
      provider, cli, status, ...(sessions !== undefined ? { sessions } : {}), ...((status === "failed" || status === "unsupported") && detail !== undefined ? { detail } : {}),
    }));
    context.write(`${JSON.stringify({ providers, counts, warnings }, null, 2)}\n`);
    return;
  }
  for (const report of reports) context.write(`${formatReport(report)}\n`);
  if (listedAny) context.write(`${formatCounts(counts)}\n`);
}

/** Nothing could be asked and nothing is enabled: that is an error, as before. */
function refusal(reports: ProviderReport[], yes: boolean | undefined, interactive: boolean): string | undefined {
  if (yes || interactive) return undefined;
  if (reports.some((report) => report.status === "no-consent")) return NON_INTERACTIVE;
  return reports.some((report) => report.status === "declined") ? NO_ENABLED_PROVIDER : undefined;
}

/**
 * The one overall question about reading the MCP config files, asked after the provider questions. Only on a terminal and
 * only when there is no answer yet: a stored answer (either one) is never asked again, a script gets no question, and `--yes` does
 * not answer it (that flag grants provider discovery; this is a new permission to read files that can hold secrets).
 */
async function askInventoryConsent(context: CliContext, command: Command): Promise<void> {
  if (!context.isInteractive()) return;
  const store = context.config(command);
  if (inventoryConsentOf(await store.read()) !== undefined) return;
  context.writeError(`${inventoryConsentText()}\n`);
  const granted = isYes(await context.prompt(INVENTORY_QUESTION));
  await store.updateConfig((config, now) => setInventoryConsent(config, granted ? "granted" : "declined", now));
}

async function syncCommand(context: CliContext, command: Command, opts: { yes?: boolean; json?: boolean }): Promise<void> {
  const detected = await detectAll(context, context.listers);
  const { reports, toSync } = await decideAll(context, command, detected, opts.yes);
  await askInventoryConsent(context, command);
  const none = toSync.length === 0;
  const refused = none ? refusal(reports, opts.yes, context.isInteractive()) : undefined;
  const outcome = none ? undefined : await runDiscovery(context, command, (await context.config(command).read()).discovery, toSync);
  if (outcome) applyOutcome(reports, detected, outcome);
  const warnings = (outcome?.warnings ?? []).map(formatWarning);
  printReport(context, inListerOrder(reports, context.listers), outcome?.counts ?? NO_COUNTS, warnings, (outcome?.listed.length ?? 0) > 0, opts.json);
  for (const warning of warnings) context.writeError(`mirante: ${warning}\n`);
  if (refused) throw new Error(refused);
  if (outcome && outcome.failures.length > 0) throw new Error(outcome.failures.map(formatFailure).join("; "));
}

function hasAnyAnswer(discovery: DiscoveryConfig): boolean {
  return Object.keys(discovery.providers).length > 0;
}

/**
 * Granted providers that can be listed. Only a provider that needs its CLI is checked for it, and
 * one without the CLI is left out silently. The others are not detected at all.
 */
async function listable(context: CliContext, discovery: DiscoveryConfig): Promise<SessionLister[]> {
  const granted = context.listers.filter((lister) => consentOf(discovery, lister.provider) === "granted");
  const missing = new Set<SessionLister>();
  const detected = await detectAll(context, granted.filter((lister) => lister.needsCli));
  for (const found of detected) if (found.cli === "not-found") missing.add(found.lister);
  return granted.filter((lister) => !missing.has(lister));
}

export interface SyncNoticeOptions {
  /** The user asked for this sync (`r` in the TUI): it runs in manual mode too. */
  explicit?: boolean;
  /** The notices go to the TUI's status line, so an error that stops the sync is reported as a fixed text, never with its message (see `SYNC_ERROR_TEXTS`). */
  statusLine?: boolean;
}

function errorNotice(error: unknown, statusLine: boolean): string {
  if (!statusLine) return `sync skipped, ${terminalSafe(error instanceof Error ? error.message : String(error))}`;
  return error instanceof LockedError ? SYNC_ERROR_TEXTS.locked : SYNC_ERROR_TEXTS.failed;
}

/** What `runSync` did: it `ran`, it did nothing in manual mode (`manual`), no provider could be listed (`nothing`), or it could not run (`skipped`: no consent answer yet, or an error; the one notice is the fixed text). */
export type SyncKind = "ran" | "manual" | "nothing" | "skipped";

export interface SyncRun {
  notices: string[];
  kind: SyncKind;
}

/**
 * Syncs the way `list` does and returns its notices instead of writing them, and what happened (`SyncKind`): `hint` when no provider
 * has an answer yet, one line per failure and warning otherwise. Never prompts and never throws, so
 * the cached catalog can still be shown. It says nothing about detection, and detection runs only for
 * providers that need their CLI. The TUI shows these lines on its status line (`statusLine`). Sync mode `manual` makes
 * it do nothing, unless `explicit` is set: the user asked for this sync (`r` in the TUI). An explicit
 * sync still lists only providers with granted consent and never asks the consent question.
 */
export async function runSync(context: CliContext, command: Command, hint: string, options: SyncNoticeOptions = {}): Promise<SyncRun> {
  const store = context.config(command); // A bad --config is a usage error, not a sync problem.
  try {
    const { discovery } = await store.read();
    if (!hasAnyAnswer(discovery)) return { notices: [hint], kind: "skipped" };
    if (discovery.syncMode !== "auto" && !options.explicit) return { notices: [], kind: "manual" };
    const listers = await listable(context, discovery);
    if (listers.length === 0) return { notices: [], kind: "nothing" };
    const { failures, warnings, unsupported } = await runDiscovery(context, command, discovery, listers);
    return {
      kind: "ran",
      notices: [
        ...unsupported.map((item) => terminalSafe(item.message)),
        ...failures.map((failure) => `sync skipped, ${formatFailure(failure)}`),
        ...warnings.map((warning) => (options.statusLine ? statusWarningText(warning) : `sync warning, ${formatWarning(warning)}`)),
      ],
    };
  } catch (error) {
    return { notices: [errorNotice(error, options.statusLine === true)], kind: "skipped" };
  }
}

/** `runSync`, keeping only the notices: what `list` prints. */
export async function syncNotices(context: CliContext, command: Command, hint: string, options: SyncNoticeOptions = {}): Promise<string[]> {
  return (await runSync(context, command, hint, options)).notices;
}

/** Runs before `list`: `syncNotices` with the `list` hint, each notice as one `mirante:` line on stderr. */
export async function syncBeforeList(context: CliContext, command: Command): Promise<void> {
  for (const notice of await syncNotices(context, command, LIST_HINT)) context.writeError(`mirante: ${notice}\n`);
}

export function registerSync(program: Command, context: CliContext): void {
  program.command("sync")
    .description("Find native Claude Code, Codex, and OpenCode sessions and add them to the catalog. Reports each provider. Asks for consent per provider the first time, and on a terminal once more for the MCP servers screen's config file reads.")
    .option("--yes", "grant consent to every provider that has no stored answer, without asking (the MCP servers question is separate: on a terminal it is still asked, and --yes never answers it)")
    .option("--json", "print the provider report, counts, and warnings as one JSON object")
    .action(context.action(async (opts: { yes?: boolean; json?: boolean }, command: Command) => {
      await syncCommand(context, command, opts);
    }));
}
