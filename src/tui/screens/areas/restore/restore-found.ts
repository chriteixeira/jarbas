import path from "node:path";
import type { FoundFolders } from "../../../../backup/find-folders.js";
import { byCodeUnit } from "../../../../text.js";
import type { ProjectPick, ProjectsStep } from "./restore-steps.js";

/**
 * What the Restore list makes of the folders the search found and of the folders the user gives: ranked candidates per project, a suggested folder
 * when one is plainly the best, and the parent folder change one match shows, applied to the other projects. Only a project whose folder is not on
 * this machine and that has no folder yet (`needsFolder`) ever gets a candidate or a suggestion, so nothing here changes a folder the user chose.
 */

/** A folder found for a project, or learned from another one, and the project it is for. */
export interface FolderCheck {
  index: number;
  folder: string;
}

const segments = (folder: string): string[] => folder.split("/").filter((segment) => segment !== "");

/** How many trailing segments two folders share: `/a/x/app` and `/b/x/app` share 2. */
export function commonTrailing(a: string, b: string): number {
  const left = segments(a);
  const right = segments(b);
  let count = 0;
  while (count < left.length && count < right.length && left[left.length - 1 - count] === right[right.length - 1 - count]) count += 1;
  return count;
}

/** The candidates of a project, best first: more trailing segments in common with its old folder, then fewer levels, then code unit order. */
export function rankFolders(old: string, folders: readonly string[]): string[] {
  return [...new Set(folders)].sort((a, b) => commonTrailing(old, b) - commonTrailing(old, a) || segments(a).length - segments(b).length || byCodeUnit(a, b));
}

/** The one best of ranked candidates: the only one, or one that shares strictly more trailing segments than the next. Undefined on a tie or none. */
export function bestFolder(old: string, ranked: readonly string[]): string | undefined {
  const [first, second] = ranked;
  if (second === undefined) return first;
  return first !== undefined && commonTrailing(old, first) > commonTrailing(old, second) ? first : undefined;
}

/** True for a row that still needs a folder: its own is not on this machine and it has none other. */
export const needsFolder = (step: ProjectsStep, index: number): boolean => step.missing[index] === true && step.picks[index]?.target === undefined;

/** The folder names the search looks for: the last segment of each folder that still needs one, once each. */
export function wantedNames(step: ProjectsStep): string[] {
  return [...new Set(step.scan.projects.flatMap((project, index) => (needsFolder(step, index) ? [path.basename(project.folder)] : [])))];
}

/** The step with a project's candidates replaced, and its folder suggested when `suggest` is one. */
function withCandidates(step: ProjectsStep, index: number, candidates: readonly string[], suggest: string | undefined): ProjectsStep {
  const found = step.found.map((list, at) => (at === index ? candidates : list));
  const pick: ProjectPick | undefined = step.picks[index];
  if (suggest === undefined || pick === undefined) return { ...step, found };
  return { ...step, found, picks: step.picks.map((item, at) => (at === index ? { ...pick, target: suggest, found: true } : item)) };
}

/** What the search found, on the list: each project that needs a folder gets its ranked candidates, and the best one as its folder when there is one. */
export function withFound(step: ProjectsStep, found: FoundFolders): ProjectsStep {
  return step.scan.projects.reduce<ProjectsStep>((next, project, index) => {
    if (!needsFolder(next, index)) return next;
    const ranked = rankFolders(project.folder, [...(next.found[index] ?? []), ...(found.get(path.basename(project.folder)) ?? [])]);
    return withCandidates(next, index, ranked, bestFolder(project.folder, ranked));
  }, { ...step, searched: true });
}

/** A parent folder that moved: everything at or below `from` is now at the same place below `to`. */
interface ParentChange {
  from: string;
  to: string;
}

/**
 * The parent change a project's folder and its new folder show: both without the trailing segments they share. With the most shared segments `from`
 * is where the two paths part, the widest parent that still maps cleanly; a narrower one gives the same folder for every project it covers. None when
 * either side would be the root, which would map every folder.
 */
function parentChange(folder: string, target: string): ParentChange | undefined {
  const shared = commonTrailing(folder, target);
  const from = segments(folder).slice(0, segments(folder).length - shared);
  const to = segments(target).slice(0, segments(target).length - shared);
  return from.length === 0 || to.length === 0 ? undefined : { from: `/${from.join("/")}`, to: `/${to.join("/")}` };
}

/** A folder with a parent change applied, or undefined when it is not at or below the changed parent. */
function moved(folder: string, change: ParentChange): string | undefined {
  if (folder === change.from) return change.to;
  return folder.startsWith(`${change.from}/`) ? `${change.to}${folder.slice(change.from.length)}` : undefined;
}

/** The folders to check on disk: for each project that needs a folder, every parent change of a project with a folder (found or given) applied to its own. */
export function learnedChecks(step: ProjectsStep): FolderCheck[] {
  const changes = step.scan.projects.flatMap((project, index) => {
    const target = step.picks[index]?.target;
    const change = target === undefined ? undefined : parentChange(project.folder, target);
    return change === undefined ? [] : [change];
  });
  return step.scan.projects.flatMap((project, index) => {
    if (!needsFolder(step, index)) return [];
    const folders = new Set(changes.flatMap((change) => moved(project.folder, change) ?? []));
    return [...folders].map((folder) => ({ index, folder }));
  });
}

/**
 * The learned folders that exist, on the list: each joins its project's candidates, and becomes its folder when it is the only one learned for it.
 * A project that got a folder meanwhile is left as it is.
 */
export function withLearned(step: ProjectsStep, existing: readonly FolderCheck[]): ProjectsStep {
  return step.scan.projects.reduce<ProjectsStep>((next, project, index) => {
    const learned = [...new Set(existing.filter((check) => check.index === index).map((check) => check.folder))];
    if (learned.length === 0 || !needsFolder(next, index)) return next;
    const ranked = rankFolders(project.folder, [...learned, ...(next.found[index] ?? [])]);
    return withCandidates(next, index, ranked, learned.length === 1 ? learned[0] : undefined);
  }, step);
}
