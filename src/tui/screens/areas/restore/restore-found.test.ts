import { describe, expect, it } from "vitest";
import { project, scanOf } from "../../../../../test/restore-fixtures.js";
import { bestFolder, commonTrailing, learnedChecks, needsFolder, rankFolders, wantedNames, withFound, withLearned } from "./restore-found.js";
import { projectsStep } from "./restore-steps.js";
import type { PasswordStep, ProjectsStep } from "./restore-steps.js";

const PASSWORD_STEP: PasswordStep = { kind: "password", typed: "b.jbk", file: "/work/b.jbk", value: "typed-password" };

/** The list over these folders, `missing` by index, the question closed. */
function list(folders: string[], missing: boolean[]): ProjectsStep {
  return { ...projectsStep(PASSWORD_STEP, scanOf(folders.map((folder) => project(folder))), missing), dialog: undefined };
}

describe("ranking the folders found", () => {
  it("counts the trailing segments two folders share", () => {
    expect(commonTrailing("/u/x/project/owner/bga", "/u/x/Projects/personal/bga")).toBe(1);
    expect(commonTrailing("/a/x/app", "/b/x/app")).toBe(2);
    expect(commonTrailing("/a/app", "/a/app")).toBe(2);
    expect(commonTrailing("/a/app", "/b/other")).toBe(0);
  });

  it("puts more trailing segments in common first, then fewer levels, then code unit order, once each", () => {
    const old = "/old/work/app";
    expect(rankFolders(old, ["/h/z/deep/app", "/h/b/app", "/h/a/app", "/h/q/work/app", "/h/b/app"])).toEqual(["/h/q/work/app", "/h/a/app", "/h/b/app", "/h/z/deep/app"]);
  });

  it("has one best folder only when it is the only one or shares strictly more segments than the next; a tie has none", () => {
    expect(bestFolder("/old/app", ["/h/app"])).toBe("/h/app");
    expect(bestFolder("/old/work/app", ["/h/work/app", "/h/app"])).toBe("/h/work/app");
    expect(bestFolder("/old/app", ["/h/app", "/h/x/app"])).toBeUndefined();
    expect(bestFolder("/old/app", [])).toBeUndefined();
  });
});

describe("the folders the search found, on the list", () => {
  it("looks only for the last name of each folder that still needs one, once each", () => {
    const step = list(["/here/app", "/old/a/app", "/old/b/app", "/old/lib", "/old/set"], [false, true, true, true, true]);
    const set = { ...step, picks: step.picks.map((pick, index) => (index === 4 ? { ...pick, target: "/new/set" } : pick)) };
    expect(wantedNames(set)).toEqual(["app", "lib"]);
  });

  it("suggests the one best folder as the row's folder, marked as found and not checked; a tie gets the folders and no suggestion", () => {
    const step = list(["/here/app", "/old/bga", "/old/lib"], [false, true, true]);
    const found = new Map([["bga", ["/h/Projects/personal/bga"]], ["lib", ["/h/a/lib", "/h/b/lib", "/h/c/x/lib"]], ["app", ["/h/x/app"]]]);
    const next = withFound(step, found);
    expect(next.searched).toBe(true);
    expect(next.picks).toEqual([{ checked: false }, { checked: false, target: "/h/Projects/personal/bga", found: true }, { checked: false }]);
    expect(next.found).toEqual([[], ["/h/Projects/personal/bga"], ["/h/a/lib", "/h/b/lib", "/h/c/x/lib"]]);
    expect(next.scan).toBe(step.scan);
  });

  it("never touches a row whose folder is here, one the user gave a folder, or one whose suggestion he checked", () => {
    const step = list(["/here/app", "/old/given", "/old/kept"], [false, true, true]);
    const picked = { ...step, picks: [{ checked: false }, { checked: false, target: "/mine/given" }, { checked: true, target: "/h/a/kept", found: true }] };
    const found = new Map([["app", ["/h/app"]], ["given", ["/h/given"]], ["kept", ["/h/b/kept"]]]);
    const next = withFound(picked, found);
    expect(next.picks).toEqual(picked.picks);
    expect(next.found).toEqual([[], [], []]);
  });
});

describe("learning a parent folder change", () => {
  const OWNER = "/Users/x/project/owner";

  it("maps the other projects below the matched one's old parent, and that parent itself, to the same place below the new parent", () => {
    const step = list([`${OWNER}/bga`, `${OWNER}/vault`, OWNER, "/Users/x/elsewhere/app"], [true, true, true, true]);
    const matched = withFound(step, new Map([["bga", ["/Users/x/Projects/personal/bga"]]]));
    expect(learnedChecks(matched)).toEqual([
      { index: 1, folder: "/Users/x/Projects/personal/vault" },
      { index: 2, folder: "/Users/x/Projects/personal" },
    ]);
  });

  it("uses the parent where the two paths part, so a match that shares several segments maps the projects below that wider parent", () => {
    const step = list(["/old/work/x/app", "/old/work/lib", "/old/top"], [true, true, true]);
    const given = { ...step, picks: [{ checked: true, target: "/new/work/x/app" }, { checked: false }, { checked: false }] };
    expect(learnedChecks(given)).toEqual([{ index: 1, folder: "/new/work/lib" }, { index: 2, folder: "/new/top" }]);
  });

  it("learns from a folder the user gave by hand too, with no name in common: what lies below the old folder goes below the new one", () => {
    const step = list(["/old/owner", "/old/owner/app", "/old/other/app"], [true, true, true]);
    const given = { ...step, picks: [{ checked: true, target: "/new/personal" }, { checked: false }, { checked: false }] };
    expect(learnedChecks(given)).toEqual([{ index: 1, folder: "/new/personal/app" }]);
  });

  it("learns nothing from a change whose old or new parent would be the root, which would map every folder", () => {
    const step = list(["/app", "/work/lib", "/x/app"], [true, true, true]);
    const fromRoot = { ...step, picks: [{ checked: true, target: "/home/me/app" }, { checked: false }, { checked: false }] };
    expect(learnedChecks(fromRoot)).toEqual([]);
    const toRoot = { ...step, picks: [{ checked: false }, { checked: false }, { checked: true, target: "/app" }] };
    expect(learnedChecks(toRoot)).toEqual([]);
  });

  it("learns nothing from a tie, and checks nothing for a row whose folder is here or that has a folder", () => {
    const step = list([`${OWNER}/bga`, `${OWNER}/vault`, `${OWNER}/here`], [true, false, true]);
    const tie = withFound(step, new Map([["bga", ["/h/a/bga", "/h/b/bga"]]]));
    expect(learnedChecks(tie)).toEqual([]);
    const matched = withFound(step, new Map([["bga", ["/h/a/bga"]], ["here", ["/h/b/here"]]]));
    expect(learnedChecks(matched)).toEqual([]);
  });

  it("suggests a learned folder that exists when it is the only one learned, and only adds them to the folders found when there are several", () => {
    const step = list(["/o1/a/bga", "/o2/b/lib", "/o1/a/vault"], [true, true, true]);
    const given = { ...step, picks: [{ checked: true, target: "/n1/a/bga" }, { checked: true, target: "/n2/lib" }, { checked: false }], found: [[], [], ["/h/z/vault"]] };
    expect(withLearned(given, [{ index: 2, folder: "/n1/a/vault" }]).picks[2]).toEqual({ checked: false, target: "/n1/a/vault", found: true });
    expect(withLearned(given, [{ index: 2, folder: "/n1/a/vault" }]).found[2]).toEqual(["/n1/a/vault", "/h/z/vault"]);
    const two = withLearned(given, [{ index: 2, folder: "/n1/a/vault" }, { index: 2, folder: "/n3/vault" }]);
    expect(two.picks[2]).toEqual({ checked: false });
    expect(two.found[2]).toEqual(["/n1/a/vault", "/n3/vault", "/h/z/vault"]);
  });

  it("never overwrites a folder the user gave, or a suggestion he checked, while the existence checks ran", () => {
    const step = list(["/o/a/bga", "/o/a/vault"], [true, true]);
    const meanwhile = { ...step, picks: [{ checked: true, target: "/n/a/bga" }, { checked: true, target: "/mine/vault" }] };
    expect(withLearned(meanwhile, [{ index: 1, folder: "/n/a/vault" }])).toEqual(meanwhile);
    expect(needsFolder(meanwhile, 1)).toBe(false);
  });
});
