import type { Command } from "commander";
import { CONSENT_QUESTION, consentText, isYes } from "../discovery/consent.js";
import { syncCatalog } from "../discovery/sync.js";
import type { SyncCounts, SyncFailure, SyncOutcome, SyncWarning } from "../discovery/sync.js";
import type { DiscoveryConfig } from "../config/config.js";
import type { CliContext } from "./context.js";
import { terminalSafe } from "./context.js";

const NON_INTERACTIVE = "Discovery needs your consent and this is not a terminal. Run `mirante sync` in a terminal, or pass --yes to grant it.";
const HINT = "mirante: discovery is off until you consent. Run `mirante sync` to review and enable it, or pass --no-sync to hide this hint.";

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

async function runDiscovery(context: CliContext, command: Command, discovery: DiscoveryConfig): Promise<SyncOutcome> {
  return syncCatalog(context.catalog(command), context.listers, {
    include: discovery.include, exclude: discovery.exclude,
    tempRoots: context.deps.tempRoots, timeoutMs: context.deps.syncTimeoutMs,
  });
}

async function storeConsent(context: CliContext, command: Command, consent: "granted" | "declined"): Promise<void> {
  await context.config(command).update((discovery, now) => {
    discovery.consent = consent;
    discovery.consentAt = now;
    return true;
  });
}

/** Returns true when discovery may run. Stores the answer. Throws when it cannot ask. */
async function ensureConsent(context: CliContext, command: Command, yes: boolean | undefined): Promise<boolean> {
  if ((await context.config(command).read()).discovery.consent === "granted") return true;
  if (!yes && !context.isInteractive()) throw new Error(NON_INTERACTIVE);
  const locations = { catalogFile: terminalSafe(context.catalog(command).file), configFile: terminalSafe(context.config(command).file) };
  context.writeError(`${consentText(locations)}\n`);
  const granted = yes === true || isYes(await context.prompt(CONSENT_QUESTION));
  await storeConsent(context, command, granted ? "granted" : "declined");
  return granted;
}

async function syncCommand(context: CliContext, command: Command, yes: boolean | undefined): Promise<void> {
  if (!(await ensureConsent(context, command, yes))) {
    context.write("Discovery declined. Nothing was read. Run `mirante config consent grant` to change your mind.\n");
    return;
  }
  const { counts, failures, warnings } = await runDiscovery(context, command, (await context.config(command).read()).discovery);
  if (failures.length < context.listers.length) context.write(`${formatCounts(counts)}\n`);
  for (const warning of warnings) context.writeError(`mirante: ${formatWarning(warning)}\n`);
  if (failures.length > 0) throw new Error(failures.map(formatFailure).join("; "));
}

/**
 * Runs before `list`. Never prompts and never throws: any problem becomes a one-line warning
 * on stderr, so the cached catalog is still listed.
 */
export async function syncBeforeList(context: CliContext, command: Command): Promise<void> {
  const store = context.config(command); // A bad --config is a usage error, not a sync problem.
  try {
    const { discovery } = await store.read();
    if (discovery.consent === undefined) { context.writeError(`${HINT}\n`); return; }
    if (discovery.consent !== "granted" || discovery.syncMode !== "auto") return;
    const { failures, warnings } = await runDiscovery(context, command, discovery);
    for (const failure of failures) context.writeError(`mirante: sync skipped, ${formatFailure(failure)}\n`);
    for (const warning of warnings) context.writeError(`mirante: sync warning, ${formatWarning(warning)}\n`);
  } catch (error) {
    context.writeError(`mirante: sync skipped, ${terminalSafe(error instanceof Error ? error.message : String(error))}\n`);
  }
}

export function registerSync(program: Command, context: CliContext): void {
  program.command("sync")
    .description("Find native Claude Code sessions and add them to the catalog. Asks for consent the first time.")
    .option("--yes", "grant consent without asking")
    .action(context.action(async (opts: { yes?: boolean }, command: Command) => {
      await syncCommand(context, command, opts.yes);
    }));
}
