import fs from "node:fs/promises";
import type { Stats } from "node:fs";
import path from "node:path";
import { byCodeUnit } from "../text.js";
import { takesEntry } from "./source.js";
import type { BackupSource } from "./source.js";

/**
 * A regular file to copy or a folder to record (paths relative to the source root, with `/`), or something left out: a link, a
 * special file, a folder that cannot be listed.
 */
export type WalkEntry =
  | { kind: "file"; absolute: string; relative: string }
  | { kind: "folder"; relative: string; mode: number; mtimeMs: number }
  | { kind: "skipped" };

/** The entry's own type, never what a link points to. Undefined when it is gone. */
async function ownStat(absolute: string): Promise<Stats | "unreadable" | undefined> {
  try {
    return await fs.lstat(absolute);
  } catch (error) {
    return error instanceof Error && "code" in error && (error.code === "ENOENT" || error.code === "ENOTDIR") ? undefined : "unreadable";
  }
}

async function names(folder: string): Promise<string[] | undefined> {
  try {
    return (await fs.readdir(folder)).sort(byCodeUnit);
  } catch {
    return undefined;
  }
}

async function* walkEntry(root: string, relative: string): AsyncGenerator<WalkEntry> {
  const absolute = path.join(root, ...relative.split("/"));
  const stat = await ownStat(absolute);
  if (stat === undefined) return;
  if (stat !== "unreadable" && stat.isFile()) {
    yield { kind: "file", absolute, relative };
    return;
  }
  const children = stat !== "unreadable" && stat.isDirectory() ? await names(absolute) : undefined;
  if (children === undefined) {
    yield { kind: "skipped" };
    return;
  }
  if (stat !== "unreadable") yield { kind: "folder", relative, mode: stat.mode & 0o7777, mtimeMs: stat.mtimeMs };
  for (const name of children) yield* walkEntry(root, `${relative}/${name}`);
}

/**
 * Every regular file the source's rules take, in a stable order. Links are never followed (a linked root is skipped too), a missing
 * root or entry is passed over silently, and only regular files and folders are walked.
 */
export async function* walkSource(source: BackupSource): AsyncGenerator<WalkEntry> {
  const root = await ownStat(source.root);
  if (root === undefined) return;
  const top = root !== "unreadable" && root.isDirectory() ? await names(source.root) : undefined;
  if (top === undefined) {
    yield { kind: "skipped" };
    return;
  }
  for (const name of top) {
    if (takesEntry(source.entries, name)) yield* walkEntry(source.root, name);
  }
}
