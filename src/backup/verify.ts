import fs from "node:fs/promises";
import { readArchive } from "./archive.js";
import type { ReadFailure } from "./archive.js";
import type { BackupSummary } from "./create.js";
import type { Manifest, Totals } from "./records.js";

export type VerifyResult = { ok: true; summary: BackupSummary } | { ok: false; failure: ReadFailure };

function summaryOf(manifest: Manifest, totals: Totals, archiveBytes: number): BackupSummary {
  const labels = new Map(manifest.sources.map((source) => [source.id, source.label]));
  return {
    sources: totals.sources.map((source) => ({ label: labels.get(source.id) ?? source.id, files: source.files, bytes: source.bytes, skipped: source.skipped })),
    archiveBytes,
  };
}

/** Reads the whole backup, checking every chunk and every file, and summarises it from its own totals. */
export async function verifyBackup(file: string, password: string): Promise<VerifyResult> {
  let manifest: Manifest | undefined;
  for await (const event of readArchive(file, password)) {
    if (event.kind === "failed") return { ok: false, failure: event.failure };
    if (event.kind === "manifest") manifest = event.manifest;
    if (event.kind === "end" && manifest !== undefined) return { ok: true, summary: summaryOf(manifest, event.totals, (await fs.stat(file)).size) };
  }
  return { ok: false, failure: { code: "invalid" } };
}
