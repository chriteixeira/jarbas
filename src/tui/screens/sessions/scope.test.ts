import { describe, expect, it } from "vitest";
import { entry } from "../../../../test/tui-fixtures.js";
import { GLOBAL_LABEL, hasSessionsIn, isInScope, scopeLabel, startingView } from "./scope.js";

describe("isInScope", () => {
  it.each([
    ["the exact folder", "/a/proj", "/a/proj", true],
    ["a nested folder", "/a/proj/src/deep", "/a/proj", true],
    ["a folder right below", "/a/proj/src", "/a/proj", true],
    ["a sibling with a common name prefix", "/a/proj-2", "/a/proj", false],
    ["a sibling with a common name prefix, below", "/a/proj-2/src", "/a/proj", false],
    ["a folder whose name starts with two dots", "/a/proj/..cache", "/a/proj", true],
    ["a sibling with another name", "/a/other", "/a/proj", false],
    ["the parent folder", "/a", "/a/proj", false],
    ["the grandparent folder", "/", "/a/proj", false],
    ["a stored path with a trailing slash", "/a/proj/", "/a/proj", true],
    ["a scope folder with a trailing slash", "/a/proj", "/a/proj/", true],
    ["a nested stored path with a trailing slash", "/a/proj/src/", "/a/proj/", true],
    ["a path with a dot segment", "/a/proj/./src", "/a/proj", true],
    ["a path that climbs out of the folder", "/a/proj/../other", "/a/proj", false],
    ["the root folder as scope, any folder", "/a/proj", "/", true],
    ["the root folder as scope, the root itself", "/", "/", true],
    ["the home folder as scope, itself", "/home/me", "/home/me", true],
    ["the home folder as scope, a project in it", "/home/me/work/app", "/home/me", true],
    ["the home folder as scope, a sibling of home", "/home/me2/work", "/home/me", false],
    ["the home folder as scope, a path outside it", "/work/app", "/home/me", false],
    ["a case difference", "/a/Proj", "/a/proj", false],
  ])("%s", (_name, projectPath, folder, expected) => {
    expect(isInScope(projectPath, folder)).toBe(expected);
  });

  it("never matches a relative stored path or a relative scope folder", () => {
    expect(isInScope("proj", "/a/proj")).toBe(false);
    expect(isInScope("/a/proj", "proj")).toBe(false);
    expect(isInScope("", "/")).toBe(false);
  });
});

describe("hasSessionsIn", () => {
  it("is true for a session in the folder or below, archived ones included", () => {
    expect(hasSessionsIn([entry({ projectPath: "/a/proj/src" })], "/a/proj")).toBe(true);
    expect(hasSessionsIn([entry({ projectPath: "/a/proj", archived: true })], "/a/proj")).toBe(true);
  });

  it("ignores missing sessions and sessions elsewhere", () => {
    expect(hasSessionsIn([entry({ projectPath: "/a/proj", missing: true })], "/a/proj")).toBe(false);
    expect(hasSessionsIn([entry({ projectPath: "/a/proj-2" }), entry({ projectPath: "/a" })], "/a/proj")).toBe(false);
    expect(hasSessionsIn([], "/a/proj")).toBe(false);
  });
});

describe("startingView", () => {
  const here = [entry({ projectPath: "/a/proj" })];
  const elsewhere = [entry({ projectPath: "/b/other" })];

  it("starts scoped in the default scope when the folder has sessions", () => {
    expect(startingView(here, { folder: "/a/proj", mode: "here" })).toEqual({ global: false, fellBack: false });
  });

  it("counts a folder with only archived sessions as having sessions: it starts scoped, without a fall back", () => {
    expect(startingView([...elsewhere, entry({ projectPath: "/a/proj", archived: true })], { folder: "/a/proj", mode: "here" })).toEqual({ global: false, fellBack: false });
  });

  it("falls back to the whole machine, and says so, when the default scope has nothing to show", () => {
    expect(startingView(elsewhere, { folder: "/a/proj", mode: "here" })).toEqual({ global: true, fellBack: true });
    expect(startingView([...elsewhere, entry({ projectPath: "/a/proj", missing: true })], { folder: "/a/proj", mode: "here" })).toEqual({ global: true, fellBack: true });
  });

  it("starts on the whole machine without saying so when there is nothing to show anywhere", () => {
    expect(startingView([], { folder: "/a/proj", mode: "here" })).toEqual({ global: true, fellBack: false });
    expect(startingView([entry({ projectPath: "/a/proj", missing: true })], { folder: "/a/proj", mode: "here" })).toEqual({ global: true, fellBack: false });
  });

  it("does not fall back for --path: an empty folder stays scoped", () => {
    expect(startingView(elsewhere, { folder: "/a/proj", mode: "path" })).toEqual({ global: false, fellBack: false });
  });

  it("starts global for --global, without a fall back, whatever the folder holds", () => {
    expect(startingView(here, { folder: "/a/proj", mode: "global" })).toEqual({ global: true, fellBack: false });
    expect(startingView(elsewhere, { folder: "/a/proj", mode: "global" })).toEqual({ global: true, fellBack: false });
  });
});

describe("scopeLabel", () => {
  it("says all for the whole machine", () => {
    expect(scopeLabel("/home/me/work", true, "/home/me")).toBe(GLOBAL_LABEL);
    expect(GLOBAL_LABEL).toBe("all");
  });

  it("shortens the home folder to ~", () => {
    expect(scopeLabel("/home/me/project/jarbas", false, "/home/me")).toBe("~/project/jarbas");
    expect(scopeLabel("/home/me", false, "/home/me")).toBe("~");
    expect(scopeLabel("/home/me2/work", false, "/home/me")).toBe("/home/me2/work");
    expect(scopeLabel("/", false, "/home/me")).toBe("/");
  });

  it("neutralises control characters in the folder name", () => {
    expect(scopeLabel("/home/me/a\u001b[31mb\nc", false, "/home/me")).toBe("~/a�[31mb�c");
  });
});
